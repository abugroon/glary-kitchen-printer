<script setup lang="ts">
import { computed, onMounted, reactive, ref } from "vue";
import PrinterFinder from "@/components/PrinterFinder.vue";
import { PRINTER_PORT } from "@/config/defaults";
import { deletePrinter, savePrinter, type Printer, type PrinterInput } from "@/lib/db";
import { ensureJobs } from "@/lib/ingest";
import { isIpv4 } from "@/lib/ip";
import { errorMessage, log } from "@/lib/log";
import { kickAll, printTest } from "@/lib/printing/queue";
import { t } from "@/lib/i18n";
import { usePrintersStore, type PrinterHealth } from "@/stores/printers";

const store = usePrintersStore();

const HEALTH: Record<PrinterHealth, { cls: string; text: string }> = {
  unknown: { cls: "", text: t("جارٍ الفحص") },
  online: { cls: "badge-success", text: t("متصلة") },
  offline: { cls: "badge-danger", text: t("غير متصلة") },
  paper_out: { cls: "badge-warning", text: t("الورق خلص") },
  cover_open: { cls: "badge-warning", text: t("الغطاء مفتوح") },
  error: { cls: "badge-danger", text: t("خطأ في الطابعة") },
};
const healthOf = (p: Printer) => HEALTH[store.health[p.id]?.health ?? "unknown"];

const message = ref<{ ok: boolean; text: string } | null>(null);
function flash(ok: boolean, text: string) {
  message.value = { ok, text };
  setTimeout(() => message.value?.text === text && (message.value = null), 6000);
}

// ───────── النموذج ─────────
const blank = (): PrinterInput => ({
  name: "",
  ip: "",
  port: PRINTER_PORT,
  paper_width: 80,
  use_for_all: false,
  beep: true,
  enabled: true,
  fallback_printer_id: null,
  category_ids: [],
});
const form = reactive<{ open: boolean; data: PrinterInput; error: string; saving: boolean; testing: boolean; search: string; finder: boolean }>({
  open: false,
  data: blank(),
  error: "",
  saving: false,
  testing: false,
  search: "",
  /** البحث عن الطابعة داخل النموذج: للطابعة الجديدة بلا عنوان فقط. */
  finder: false,
});

function openForm(p?: Printer, ip?: string) {
  form.data = p ? { ...p, category_ids: [...p.category_ids] } : { ...blank(), ip: ip ?? "" };
  form.error = "";
  form.search = "";
  form.finder = !p && !ip;
  if (form.finder) scanOpen.value = false;
  form.open = true;
}

const filteredCategories = computed(() => {
  const q = form.search.trim().toLowerCase();
  return q ? store.categories.filter((c) => c.name.toLowerCase().includes(q)) : store.categories;
});
const fallbackOptions = computed(() => store.printers.filter((p) => p.id !== form.data.id));

function validate(): boolean {
  if (!form.data.name.trim()) form.error = t("اكتب اسم الطابعة.");
  else if (!isIpv4(form.data.ip)) form.error = t("عنوان IP غير صالح. مثال: 192.168.1.50");
  else if (!form.data.use_for_all && !form.data.category_ids.length) form.error = t("اختر فئة واحدة على الأقل، أو فعّل «لكل الفئات».");
  else form.error = "";
  return !form.error;
}

async function submit() {
  if (!validate() || form.saving) return;
  form.saving = true;
  try {
    await savePrinter(form.data);
    await store.reload();
    form.open = false;
    flash(true, t("تم حفظ الطابعة."));
    void store.checkAll();
    // فواتير تنتظر ربطاً بطابعة تُنشأ مهامها الآن.
    await ensureJobs();
    await kickAll();
  } catch (e) {
    form.error = errorMessage(e);
  } finally {
    form.saving = false;
  }
}

async function testFromForm() {
  if (!isIpv4(form.data.ip)) {
    form.error = t("اكتب عنوان IP صالحاً أولاً.");
    return;
  }
  form.testing = true;
  form.error = "";
  try {
    await printTest({ ...form.data, id: form.data.id ?? 0, name: form.data.name || t("طابعة جديدة") });
    flash(true, t("أُرسلت الصفحة التجريبية إلى {0}.", form.data.ip));
  } catch (e) {
    form.error = errorMessage(e);
  } finally {
    form.testing = false;
  }
}

const testingId = ref<number | null>(null);
async function test(p: Printer) {
  testingId.value = p.id;
  try {
    await printTest(p);
    flash(true, t("أُرسلت الصفحة التجريبية إلى «{0}».", p.name));
  } catch (e) {
    flash(false, errorMessage(e));
    log.warn(`test print failed ${p.ip}: ${errorMessage(e)}`);
  } finally {
    testingId.value = null;
    void store.checkPrinter(p);
  }
}

async function remove(p: Printer) {
  if (!window.confirm(t("حذف الطابعة «{0}»؟ ستُحذف تذاكرها غير المطبوعة.", p.name))) return;
  await deletePrinter(p.id);
  await store.reload();
}

// ───────── البحث في الشبكة ─────────
const scanOpen = ref(false);
function toggleScan() {
  scanOpen.value = !scanOpen.value;
  if (scanOpen.value) form.finder = false; // بحث واحد ظاهر في كل مرة
}

async function sync() {
  const ok = await store.syncCategories();
  flash(ok, ok ? t("تمت مزامنة {0} فئة.", store.categories.length) : t("فشلت المزامنة: {0}", store.categoriesError));
}

const catSummary = (p: Printer) => {
  if (p.use_for_all) return t("كل الفئات");
  const names = p.category_ids.map((id) => store.categories.find((c) => c.id === id)?.name ?? `#${id}`);
  return names.length > 3 ? `${names.slice(0, 3).join(t("، "))} +${names.length - 3}` : names.join(t("، ")) || "—";
};
const fallbackName = (p: Printer) => store.printers.find((x) => x.id === p.fallback_printer_id)?.name;

onMounted(async () => {
  await store.reload();
  void store.checkAll();
});
</script>

<template>
  <section class="page">
    <header class="head">
      <h1 class="page-title">{{ t("الطابعات") }}</h1>
      <div class="tools">
        <button class="btn" type="button" @click="openForm()">{{ t("إضافة طابعة") }}</button>
        <button class="btn btn-ghost" type="button" @click="toggleScan">{{ t("بحث في الشبكة") }}</button>
        <button class="btn btn-ghost" type="button" @click="store.checkAll()">{{ t("فحص الحالة") }}</button>
      </div>
    </header>

    <div v-if="message" class="alert" :class="message.ok ? 'alert-success' : 'alert-danger'" role="status">{{ message.text }}</div>

    <div class="card card-pad cats">
      <div>
        <strong>{{ t("الفئات:") }}</strong> <span class="ltr">{{ store.categories.length }}</span>
        <span class="muted">
          {{ t("— آخر مزامنة:") }} <span class="ltr">{{ store.categoriesSyncedAt ? store.categoriesSyncedAt.toLocaleTimeString("en-GB") : "—" }}</span>
          {{ t("(تلقائياً كل ساعة)") }}
        </span>
        <div v-if="store.categoriesError" class="err">{{ store.categoriesError }}</div>
      </div>
      <button class="btn btn-ghost" type="button" :disabled="store.syncing" @click="sync">
        {{ store.syncing ? t("جارٍ المزامنة…") : t("مزامنة الفئات الآن") }}
      </button>
    </div>

    <!-- البحث في الشبكة -->
    <div v-if="scanOpen" class="card card-pad block">
      <h2>{{ t("بحث عن طابعات على المنفذ") }} <span class="ltr">9100</span></h2>
      <PrinterFinder :pick-label="t('إضافة')" @pick="(ip) => openForm(undefined, ip)" />
    </div>

    <!-- نموذج الإضافة / التعديل -->
    <form v-if="form.open" class="card card-pad block" @submit.prevent="submit">
      <h2>{{ form.data.id ? t("تعديل طابعة") : t("طابعة جديدة") }}</h2>
      <div v-if="form.error" class="alert alert-danger" role="alert">{{ form.error }}</div>
      <PrinterFinder v-if="form.finder" class="finder-box" :pick-label="t('اختيار')" @pick="(ip) => (form.data.ip = ip)" />
      <div class="grid">
        <div class="field">
          <label for="p-name">{{ t("الاسم") }}</label>
          <input id="p-name" v-model="form.data.name" class="input" :placeholder="t('مثال: طابعة المطبخ')" />
        </div>
        <div class="field">
          <label for="p-ip">{{ t("عنوان IP") }}</label>
          <input id="p-ip" v-model="form.data.ip" class="input ltr" placeholder="192.168.1.50" />
        </div>
        <div class="field">
          <label for="p-paper">{{ t("عرض الورق") }}</label>
          <select id="p-paper" v-model.number="form.data.paper_width" class="input">
            <option :value="80">80mm</option>
            <option :value="58">58mm</option>
          </select>
        </div>
        <div class="field">
          <label for="p-fallback">{{ t("طابعة بديلة عند الفشل (اختياري)") }}</label>
          <select id="p-fallback" v-model="form.data.fallback_printer_id" class="input">
            <option :value="null">{{ t("بدون") }}</option>
            <option v-for="p in fallbackOptions" :key="p.id" :value="p.id">{{ p.name }} ({{ p.ip }})</option>
          </select>
        </div>
      </div>
      <div class="checks">
        <label><input v-model="form.data.enabled" type="checkbox" /> {{ t("مفعّلة") }}</label>
        <label><input v-model="form.data.beep" type="checkbox" /> {{ t("صافرة قبل كل تذكرة") }}</label>
        <label><input v-model="form.data.use_for_all" type="checkbox" /> {{ t("لكل الفئات (تشمل الفئات التي تُضاف لاحقاً)") }}</label>
      </div>

      <div v-if="!form.data.use_for_all" class="field">
        <label for="p-search">{{ t("الفئات المرتبطة (") }}<span class="ltr">{{ form.data.category_ids.length }}</span>)</label>
        <p v-if="!store.categories.length" class="muted">{{ t("لا توجد فئات محلياً. اضغط «مزامنة الفئات الآن» أولاً.") }}</p>
        <template v-else>
          <input id="p-search" v-model="form.search" class="input" :placeholder="t('ابحث عن فئة…')" />
          <div class="cat-list">
            <label v-for="c in filteredCategories" :key="c.id">
              <input v-model="form.data.category_ids" type="checkbox" :value="c.id" /> {{ c.name }}
            </label>
          </div>
        </template>
      </div>

      <div class="tools">
        <button class="btn" type="submit" :disabled="form.saving">{{ form.saving ? t("جارٍ الحفظ…") : t("حفظ") }}</button>
        <button class="btn btn-ghost" type="button" :disabled="form.testing" @click="testFromForm">
          {{ form.testing ? t("جارٍ الإرسال…") : t("طباعة تجريبية") }}
        </button>
        <button class="btn btn-ghost" type="button" @click="form.open = false">{{ t("إلغاء") }}</button>
      </div>
    </form>

    <!-- القائمة -->
    <div class="card">
      <div v-if="!store.printers.length" class="empty">{{ t("لا توجد طابعات. أضف طابعة يدوياً أو ابحث في الشبكة.") }}</div>
      <table v-else class="table">
        <thead>
          <tr><th>{{ t("الاسم") }}</th><th>{{ t("العنوان") }}</th><th>{{ t("الورق") }}</th><th>{{ t("الفئات") }}</th><th>{{ t("البديلة") }}</th><th>{{ t("الحالة") }}</th><th></th></tr>
        </thead>
        <tbody>
          <tr v-for="p in store.printers" :key="p.id" :class="{ off: !p.enabled }">
            <td><strong>{{ p.name }}</strong><span v-if="!p.enabled" class="muted"> {{ t("(معطّلة)") }}</span></td>
            <td class="ltr selectable">{{ p.ip }}</td>
            <td class="ltr">{{ p.paper_width }}mm</td>
            <td>{{ catSummary(p) }}</td>
            <td>{{ fallbackName(p) || "—" }}</td>
            <td><span class="badge" :class="healthOf(p).cls" :title="store.health[p.id]?.message">{{ healthOf(p).text }}</span></td>
            <td class="acts">
              <button class="btn btn-ghost" type="button" :disabled="testingId === p.id" @click="test(p)">
                {{ testingId === p.id ? t("جارٍ الإرسال…") : t("طباعة تجريبية") }}
              </button>
              <button class="btn btn-ghost" type="button" @click="openForm(p)">{{ t("تعديل") }}</button>
              <button class="btn btn-danger" type="button" @click="remove(p)">{{ t("حذف") }}</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.head,
.tools,
.cats {
  display: flex;
  align-items: center;
  gap: 10px;
}

.head .tools,
.cats .btn {
  margin-inline-start: auto;
}

.block {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.block h2 {
  font-size: 17px;
}

.grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}

.finder-box {
  padding: 14px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface-2);
}

.checks {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 24px;
}

.checks label,
.cat-list label {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
}

.cat-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
  gap: 6px 14px;
  max-height: 220px;
  padding: 12px;
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}

.table {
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
}

tr.off td {
  opacity: 0.6;
}

.acts {
  white-space: nowrap;
  text-align: end;
}

.acts .btn {
  min-height: 32px;
  margin-inline-start: 6px;
  padding: 3px 12px;
  font-size: 14px;
}

.err {
  color: var(--danger);
  font-size: 13px;
}
</style>
