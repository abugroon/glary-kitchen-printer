<script setup lang="ts">
import { ref, watch } from "vue";
import { PAPER_WIDTH_PX } from "@/config/defaults";
import { getInvoicePayload, listJobsForInvoice, type InvoiceSummary, type JobStatus } from "@/lib/db";
import { errorMessage } from "@/lib/log";
import { monoToCanvas, toMonoBitmap } from "@/lib/ticket/bitmap";
import { renderCategoryTicket } from "@/lib/ticket/draw";
import { usePrintersStore } from "@/stores/printers";
import { useSettingsStore } from "@/stores/settings";
import type { InvoiceEvent } from "@/types/payload";

/**
 * آخر طلب: التذاكر كما أُرسلت فعلاً لكل طابعة (نفس عرض ورق الطابعة ونفس وضع الدمج
 * المستخدم في طابور الطباعة)، لمراجعة التصميم دون فتح أي نافذة.
 */
const props = defineProps<{ invoice: InvoiceSummary | undefined }>();
const emit = defineEmits<{ details: [] }>();

const settings = useSettingsStore();
const printers = usePrintersStore();

interface Ticket {
  key: string;
  label: string;
  printer: string;
  status: JobStatus | null;
  mm: 58 | 80;
  url: string;
}
const tickets = ref<Ticket[]>([]);
const error = ref("");
const loading = ref(false);

const STATUS: Record<JobStatus, { cls: string; text: string }> = {
  pending: { cls: "badge-warning", text: "بانتظار الطباعة" },
  printing: { cls: "badge-warning", text: "تُطبع الآن" },
  printed: { cls: "badge-success", text: "مطبوعة" },
  failed: { cls: "badge-danger", text: "فشلت" },
};

const catLabel = (e: InvoiceEvent, catId: string) => {
  if (catId === "all") return "كل الفئات";
  const c = e.cats.find((x) => String(x.cat_id) === catId);
  return String(c?.ar_category ?? c?.category ?? catId);
};

async function draw(e: InvoiceEvent, catId: string, mm: 58 | 80): Promise<string> {
  const merged = catId === "all";
  const cats = merged ? e.cats : e.cats.filter((c) => String(c.cat_id) === catId);
  const canvas = await renderCategoryTicket({ cats, widthPx: PAPER_WIDTH_PX[mm], settings: settings.ticket, merged });
  return monoToCanvas(toMonoBitmap(canvas, settings.bitmapMode)).toDataURL("image/png");
}

let seq = 0;
async function render() {
  const inv = props.invoice;
  const my = ++seq;
  if (!inv) {
    tickets.value = [];
    return;
  }
  loading.value = true;
  try {
    const payload = await getInvoicePayload(inv.id);
    if (!payload) throw new Error("الطلب غير موجود.");
    const e = JSON.parse(payload) as InvoiceEvent;
    const jobs = await listJobsForInvoice(inv.id);
    const out: Ticket[] = [];
    if (jobs.length) {
      for (const j of jobs) {
        const p = printers.printers.find((x) => x.id === j.printer_id);
        const mm = p?.paper_width ?? 80;
        out.push({
          key: `j${j.id}`,
          label: catLabel(e, j.cat_id),
          printer: p?.name ?? `#${j.printer_id} (محذوفة)`,
          status: j.status,
          mm,
          url: await draw(e, j.cat_id, mm),
        });
      }
    } else {
      // لا طابعة مرتبطة: نعرض الشكل المتوقع بعرض 80mm.
      const ids = settings.ticket.onCat ? ["all"] : [...new Set(e.cats.map((c) => String(c.cat_id)))];
      for (const id of ids) {
        out.push({ key: `c${id}`, label: catLabel(e, id), printer: "بلا طابعة", status: null, mm: 80, url: await draw(e, id, 80) });
      }
    }
    if (my !== seq) return;
    tickets.value = out;
    error.value = out.length ? "" : "هذا الطلب لا يحتوي أي فئة.";
  } catch (err) {
    if (my === seq) error.value = errorMessage(err);
  } finally {
    if (my === seq) loading.value = false;
  }
}

// يعاد الرسم عند وصول طلب جديد أو تغيّر حالة تذاكره أو إعدادات التصميم.
watch(
  () => {
    const i = props.invoice;
    return i ? `${i.id}|${i.jobs_total}|${i.printed}|${i.failed}|${i.pending}|${i.printing}` : "";
  },
  render,
  { immediate: true },
);
watch([() => settings.ticket, () => settings.bitmapMode, () => printers.printers], render, { deep: true });
</script>

<template>
  <div class="card latest">
    <header>
      <h2>آخر طلب <span v-if="invoice" class="ltr">#{{ invoice.invoice_no ?? invoice.order_id }}</span></h2>
      <span class="muted">شكل التذاكر كما أُرسلت للطابعات</span>
      <button v-if="invoice" class="btn btn-ghost push" type="button" @click="emit('details')">التفاصيل</button>
    </header>
    <div v-if="!invoice" class="empty">لا توجد طلبات حتى الآن.</div>
    <div v-else-if="error" class="alert alert-danger">{{ error }}</div>
    <div v-else-if="loading && !tickets.length" class="empty">جارٍ الرسم…</div>
    <div v-else class="tickets">
      <figure v-for="t in tickets" :key="t.key">
        <figcaption>
          <strong>{{ t.label }}</strong>
          <span class="muted">← {{ t.printer }} · <span class="ltr">{{ t.mm }}mm</span></span>
          <span v-if="t.status" class="badge" :class="STATUS[t.status].cls">{{ STATUS[t.status].text }}</span>
        </figcaption>
        <img :src="t.url" :alt="`تذكرة ${t.label}`" :style="{ width: t.mm === 80 ? '288px' : '192px' }" />
      </figure>
    </div>
  </div>
</template>

<style scoped>
.latest {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px 16px 16px;
}

header {
  display: flex;
  align-items: center;
  gap: 14px;
}

header h2 {
  font-size: 17px;
}

.push {
  margin-inline-start: auto;
}

.tickets {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 18px;
  padding: 14px;
  background: var(--bg);
  border-radius: var(--radius-sm);
}

figure {
  margin: 0;
}

figcaption {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  max-width: 288px;
  margin-bottom: 6px;
  font-size: 14px;
}

figure img {
  display: block;
  height: auto;
  background: #fff;
  box-shadow: var(--shadow);
}
</style>
