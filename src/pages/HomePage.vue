<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import InvoicePreview from "@/components/InvoicePreview.vue";
import LatestTickets from "@/components/LatestTickets.vue";
import { sampleEvent } from "@/config/sampleEvent";
import { INVOICES_CHANGED, on } from "@/lib/bus";
import {
  deletePrintedInvoices,
  listInvoices,
  listJobsForInvoice,
  type InvoiceStatus,
  type InvoiceSummary,
  type JobStatus,
  type PrintJob,
} from "@/lib/db";
import { ensureJobs, ingestEvent, releaseHeld } from "@/lib/ingest";
import { errorMessage } from "@/lib/log";
import { MAX_ATTEMPTS, reprintAll, reprintJob, retryFailed, sendInvoiceToPrinter } from "@/lib/printing/queue";
import { restartRealtime } from "@/lib/session";
import { formatTicketDate } from "@/lib/ticket/draw";
import { t } from "@/lib/i18n";
import { usePrintersStore } from "@/stores/printers";
import { useRealtimeStore } from "@/stores/realtime";

const rt = useRealtimeStore();
const printers = usePrintersStore();

const invoices = ref<InvoiceSummary[]>([]);
const openId = ref<number | null>(null);
const jobs = ref<PrintJob[]>([]);
const notice = ref("");
const loadError = ref("");
const preview = ref<{ id: number; title: string } | null>(null);
const targetPrinter = ref<number | null>(null);

// فلتر السجل
type Filter = "all" | InvoiceStatus;
const filter = ref<Filter>("all");
const FILTERS: Array<{ key: Filter; label: string }> = [
  { key: "all", label: t("الكل") },
  { key: "no_printer", label: t("بلا طابعة") },
  { key: "late", label: t("متأخرة") },
  { key: "failed", label: t("فشلت") },
  { key: "pending", label: t("بانتظار الطباعة") },
  { key: "printed", label: t("مطبوعة") },
];
const countOf = (key: Filter) =>
  key === "all" ? invoices.value.length : invoices.value.filter((i) => i.status === key || (key === "pending" && i.status === "printing")).length;
const shown = computed(() =>
  filter.value === "all"
    ? invoices.value
    : invoices.value.filter((i) => i.status === filter.value || (filter.value === "pending" && i.status === "printing")),
);

const link = computed(() => {
  if (rt.state === "connected") return { cls: "badge-success", text: t("متصل"), hint: t("اترك التطبيق يعمل ليطبع الفواتير تلقائياً.") };
  if (rt.state === "connecting") return { cls: "badge-warning", text: t("يعيد الاتصال"), hint: t("جارٍ محاولة الاتصال بالسيرفر…") };
  return { cls: "badge-danger", text: t("منقطع"), hint: t("لا يوجد اتصال؛ ستُعاد المحاولة تلقائياً.") };
});

const STATUS: Record<InvoiceStatus, { cls: string; text: string }> = {
  pending: { cls: "badge-warning", text: t("بانتظار الطباعة") },
  printing: { cls: "badge-warning", text: t("تُطبع الآن") },
  printed: { cls: "badge-success", text: t("مطبوعة") },
  failed: { cls: "badge-danger", text: t("فشلت") },
  no_printer: { cls: "", text: t("لا توجد طابعة مرتبطة") },
  late: { cls: "badge-warning", text: t("متأخرة") },
};
const jobStatus = (s: JobStatus) => STATUS[s];

async function refresh() {
  try {
    invoices.value = await listInvoices(300);
    if (openId.value != null) jobs.value = await listJobsForInvoice(openId.value);
    loadError.value = "";
  } catch (e) {
    loadError.value = t("تعذّر قراءة الفواتير: {0}", errorMessage(e));
  }
}

let debounce: ReturnType<typeof setTimeout> | null = null;
function scheduleRefresh() {
  if (debounce) return;
  debounce = setTimeout(() => {
    debounce = null;
    void refresh();
  }, 250);
}

let off: (() => void) | null = null;
let interval: ReturnType<typeof setInterval> | null = null;
onMounted(() => {
  void refresh();
  off = on(INVOICES_CHANGED, scheduleRefresh);
  interval = setInterval(() => void refresh(), 15_000);
});
onUnmounted(() => {
  off?.();
  if (interval) clearInterval(interval);
});

async function toggle(inv: InvoiceSummary) {
  if (openId.value === inv.id) {
    openId.value = null;
    return;
  }
  openId.value = inv.id;
  jobs.value = await listJobsForInvoice(inv.id);
}

function flash(text: string) {
  notice.value = text;
  setTimeout(() => notice.value === text && (notice.value = ""), 6000);
}

async function doReprintAll(inv: InvoiceSummary) {
  // يلتقط أي ربط جديد للطابعات قبل الإعادة.
  await ensureJobs(inv.id);
  await reprintAll(inv.id);
  if (!(await listJobsForInvoice(inv.id)).length) {
    flash(
      printers.printers.length
        ? t("لا توجد طابعة مرتبطة بفئات هذا الطلب. افتح الصف واختر طابعة للإرسال إليها.")
        : t("لا توجد طابعات بعد. الطلب محفوظ وسيُطبع عند إضافة طابعة والضغط على «إعادة طباعة»."),
    );
  }
}

const late = computed(() => invoices.value.filter((i) => i.status === "late"));
const releasing = ref(false);
/** القائمة الأحدث أولاً؛ نطبع الأقدم أولاً. */
async function printLate(list: InvoiceSummary[]) {
  if (releasing.value) return;
  releasing.value = true;
  try {
    await releaseHeld(list.map((i) => i.id).reverse());
    await refresh();
  } finally {
    releasing.value = false;
  }
}

async function sendTo(inv: InvoiceSummary) {
  if (targetPrinter.value == null) return;
  await sendInvoiceToPrinter(inv.id, targetPrinter.value);
  jobs.value = await listJobsForInvoice(inv.id);
}

async function clearPrinted() {
  const n = await deletePrintedInvoices();
  flash(n ? t("تم حذف {0} فاتورة مطبوعة.", n) : t("لا توجد فواتير مطبوعة للحذف."));
  await refresh();
}

async function sendSample() {
  // نختار فئة مرتبطة فعلاً بطابعة حتى تُطبع التذكرة التجريبية.
  const linked = printers.printers.find((p) => p.enabled && p.category_ids.length)?.category_ids[0];
  const cat = printers.categories.find((c) => c.id === linked) ?? printers.categories[0];
  await ingestEvent(sampleEvent(cat?.id ?? 0, cat?.name ?? t("فئة تجريبية")), "sample");
}

const printerName = (id: number) => printers.printers.find((p) => p.id === id)?.name ?? t("#{0} (محذوفة)", id);
const categoryName = (catId: string) =>
  catId === "all" ? t("كل الفئات") : catId === "0" ? t("غير مصنف") : (printers.categories.find((c) => String(c.id) === catId)?.name ?? catId);
const time = (d: Date | null) => (d ? d.toLocaleTimeString("en-GB") : "—");
</script>

<template>
  <section class="home">
    <h1 class="page-title">{{ t("الرئيسية") }}</h1>

    <div class="card card-pad status">
      <div class="status-main">
        <span class="badge big" :class="link.cls">{{ link.text }}</span>
        <span class="muted">{{ link.hint }}</span>
        <button class="btn btn-ghost push" type="button" @click="restartRealtime">{{ t("إعادة الاتصال") }}</button>
      </div>
      <div v-if="rt.error" class="alert alert-danger" role="alert">{{ rt.error }}</div>
      <dl class="meta">
        <div><dt>{{ t("القناة") }}</dt><dd class="ltr selectable">{{ rt.channel || "—" }}</dd></div>
        <div><dt>{{ t("الأحداث") }}</dt><dd class="ltr selectable">{{ rt.events.join("  ") || "—" }}</dd></div>
        <div><dt>{{ t("آخر حدث") }}</dt><dd class="ltr">{{ time(rt.lastEventAt) }}</dd></div>
        <div><dt>{{ t("أحداث مستلمة") }}</dt><dd class="ltr">{{ rt.received }}</dd></div>
      </dl>
    </div>

    <div v-if="!printers.printers.length" class="alert alert-warning">
      {{ t("لم تُضف أي طابعة بعد. الطلبات تظهر هنا وتُحفظ، ويمكنك معاينة شكلها، وتُطبع بعد") }}
      <RouterLink to="/printers">{{ t("إضافة طابعة") }}</RouterLink> {{ t("والضغط على «إعادة طباعة».") }}
    </div>

    <div v-if="late.length" class="alert alert-warning late" role="status">
      <span>{{ t("طلبات وصلت متأخرة ولم تُطبع: {0}", late.length) }}</span>
      <button class="btn btn-ghost" type="button" @click="filter = 'late'">{{ t("عرضها") }}</button>
      <button class="btn" type="button" :disabled="releasing" @click="printLate(late)">{{ t("طباعة الكل") }}</button>
    </div>

    <div class="card">
      <header class="list-head">
        <h2>{{ t("سجل الطلبات") }}</h2>
        <span v-if="notice" class="muted">{{ notice }}</span>
        <div class="tools">
          <button class="btn btn-ghost" type="button" @click="sendSample">{{ t("فاتورة تجريبية") }}</button>
          <button class="btn btn-ghost" type="button" @click="refresh">{{ t("تحديث") }}</button>
          <button class="btn btn-ghost" type="button" @click="clearPrinted">{{ t("حذف المطبوعة") }}</button>
        </div>
      </header>
      <div v-if="loadError" class="alert alert-danger" style="margin: 0 16px 16px">{{ loadError }}</div>

      <div class="filters" role="tablist" :aria-label="t('فلترة السجل')">
        <button
          v-for="f in FILTERS"
          :key="f.key"
          class="chip"
          :class="{ on: filter === f.key }"
          type="button"
          role="tab"
          :aria-selected="filter === f.key"
          @click="filter = f.key"
        >
          {{ f.label }} <span class="ltr">{{ countOf(f.key) }}</span>
        </button>
      </div>

      <div v-if="!invoices.length" class="empty">{{ t("لا توجد طلبات حتى الآن.") }}</div>
      <div v-else-if="!shown.length" class="empty">{{ t("لا توجد طلبات بهذه الحالة.") }}</div>
      <table v-if="shown.length" class="table">
        <thead>
          <tr>
            <th>{{ t("رقم") }}</th>
            <th>{{ t("العميل") }}</th>
            <th>{{ t("الإجمالي") }}</th>
            <th>{{ t("التاريخ") }}</th>
            <th>{{ t("الحالة") }}</th>
            <th>{{ t("المحاولات") }}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <template v-for="inv in shown" :key="inv.id">
            <tr class="row" :class="{ open: openId === inv.id }" @click="toggle(inv)">
              <td class="ltr">#{{ inv.invoice_no ?? inv.order_id }}</td>
              <td>{{ inv.customer_name || "—" }}</td>
              <td class="ltr">{{ inv.total ?? "—" }}</td>
              <td class="ltr">{{ formatTicketDate(inv.invoice_date) || "—" }}</td>
              <td>
                <span class="badge" :class="STATUS[inv.status].cls">{{ STATUS[inv.status].text }}</span>
                <span v-if="inv.jobs_total > 1" class="muted count ltr">{{ inv.printed }}/{{ inv.jobs_total }}</span>
                <div v-if="inv.last_error && inv.status !== 'printed'" class="err">{{ inv.last_error }}</div>
              </td>
              <td class="ltr">{{ inv.attempts || "—" }}</td>
              <td class="acts" @click.stop>
                <button v-if="inv.failed > 0" class="btn" type="button" @click="retryFailed(inv.id)">{{ t("إعادة المحاولة") }}</button>
                <button class="btn btn-ghost" type="button" @click="preview = { id: inv.id, title: `#${inv.invoice_no ?? inv.order_id}` }">{{ t("التفاصيل") }}</button>
                <button v-if="inv.status === 'late'" class="btn" type="button" :disabled="releasing" @click="printLate([inv])">{{ t("طباعة") }}</button>
                <button v-else class="btn btn-ghost" type="button" @click="doReprintAll(inv)">{{ t("إعادة طباعة") }}</button>
              </td>
            </tr>
            <tr v-if="openId === inv.id" class="detail">
              <td colspan="7">
                <div v-if="printers.printers.length" class="send">
                  <label :for="`send-${inv.id}`">{{ t("إرسال الطلب كاملاً إلى طابعة محددة:") }}</label>
                  <select :id="`send-${inv.id}`" v-model="targetPrinter" class="input">
                    <option :value="null" disabled>{{ t("اختر طابعة") }}</option>
                    <option v-for="p in printers.printers" :key="p.id" :value="p.id">{{ p.name }} ({{ p.ip }})</option>
                  </select>
                  <button class="btn" type="button" :disabled="targetPrinter == null" @click="sendTo(inv)">{{ t("إرسال") }}</button>
                </div>
                <div v-if="!jobs.length" class="muted">
                  {{ inv.status === "late" ? t("وصل هذا الطلب متأخراً فلم يُطبع تلقائياً. اضغط «طباعة» لطباعته.") : t("لا توجد تذاكر بعد: لا طابعة مرتبطة بفئات هذا الطلب.") }}
                </div>
                <table v-else class="jobs">
                  <thead>
                    <tr><th>{{ t("الفئة") }}</th><th>{{ t("الطابعة") }}</th><th>{{ t("الحالة") }}</th><th>{{ t("المحاولات") }}</th><th>{{ t("آخر خطأ") }}</th><th></th></tr>
                  </thead>
                  <tbody>
                    <tr v-for="job in jobs" :key="job.id">
                      <td>{{ categoryName(job.cat_id) }}</td>
                      <td>{{ printerName(job.printer_id) }}</td>
                      <td>
                        <span class="badge" :class="jobStatus(job.status).cls">{{ jobStatus(job.status).text }}</span>
                        <span v-if="job.used_fallback" class="muted count">{{ t("عبر البديلة") }}</span>
                      </td>
                      <td class="ltr">
                        {{ job.attempts }}<template v-if="job.status === 'failed' && job.attempts >= MAX_ATTEMPTS"> {{ t("(توقفت)") }}</template>
                      </td>
                      <td class="err selectable">{{ job.last_error || "—" }}</td>
                      <td class="acts">
                        <button class="btn btn-ghost" type="button" :disabled="job.status === 'printing'" @click="reprintJob(job.id)">
                          {{ t("إعادة طباعة") }}
                        </button>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>

    <LatestTickets
      :invoice="invoices[0]"
      @details="invoices[0] && (preview = { id: invoices[0].id, title: `#${invoices[0].invoice_no ?? invoices[0].order_id}` })"
    />

    <InvoicePreview v-if="preview" :invoice-id="preview.id" :title="preview.title" @close="preview = null" />
  </section>
</template>

<style scoped>
.home {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.status {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.late {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.late span {
  margin-inline-end: auto;
}

.status-main {
  display: flex;
  align-items: center;
  gap: 14px;
}

.push {
  margin-inline-start: auto;
}

.badge.big {
  padding: 6px 16px;
  font-size: 16px;
}

.meta {
  display: grid;
  grid-template-columns: repeat(4, auto);
  gap: 8px 28px;
  justify-content: start;
  margin: 0;
  font-size: 14px;
}

.meta dt {
  color: var(--text-muted);
}

.meta dd {
  margin: 0;
  font-weight: 500;
}

.list-head {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 14px 16px;
}

.list-head h2 {
  font-size: 17px;
}

.tools {
  display: flex;
  gap: 8px;
  margin-inline-start: auto;
}

.filters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 0 16px 14px;
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 4px 14px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--surface);
  font-size: 14px;
  cursor: pointer;
}

.chip:hover {
  background: var(--surface-2);
}

.chip.on {
  border-color: var(--primary);
  background: var(--primary-soft);
  color: var(--primary);
  font-weight: 500;
}

.chip .ltr {
  font-size: 13px;
  opacity: 0.8;
}

.table,
.jobs {
  width: 100%;
  border-collapse: collapse;
}

th {
  padding: 9px 12px;
  background: var(--surface-2);
  color: var(--text-muted);
  font-size: 13px;
  font-weight: 500;
  text-align: start;
}

td {
  padding: 10px 12px;
  border-top: 1px solid var(--border);
  vertical-align: middle;
}

.row {
  cursor: pointer;
}

.row:hover,
.row.open {
  background: var(--surface-2);
}

.detail > td {
  padding: 12px 16px 16px;
  background: var(--surface-2);
}

.jobs {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  font-size: 14px;
}

.acts {
  white-space: nowrap;
  text-align: end;
}

.acts .btn {
  min-height: 32px;
  padding: 3px 12px;
  font-size: 14px;
}

.acts .btn + .btn {
  margin-inline-start: 6px;
}

.send {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
  font-size: 14px;
}

.send .input {
  width: 260px;
  min-height: 34px;
  padding: 4px 10px;
}

.send .btn {
  min-height: 34px;
}

.count {
  margin-inline-start: 8px;
  font-size: 13px;
}

.err {
  max-width: 340px;
  color: var(--danger);
  font-size: 13px;
  overflow-wrap: anywhere;
}
</style>
