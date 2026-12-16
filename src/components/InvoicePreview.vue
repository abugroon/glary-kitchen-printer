<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from "vue";
import { PAPER_WIDTH_PX } from "@/config/defaults";
import { getInvoicePayload } from "@/lib/db";
import { errorMessage } from "@/lib/log";
import { monoToCanvas, toMonoBitmap } from "@/lib/ticket/bitmap";
import { renderCategoryTicket } from "@/lib/ticket/draw";
import { formatTicketDate } from "@/lib/ticket/draw";
import { usePrintersStore } from "@/stores/printers";
import { useSettingsStore } from "@/stores/settings";
import type { InvoiceEvent } from "@/types/payload";
import { t } from "@/lib/i18n";

/** تفاصيل الطلب + معاينة تذاكره كما ستخرج من الطابعة (1-bit) — لا تحتاج أي طابعة. */
const props = defineProps<{ invoiceId: number; title: string }>();
const emit = defineEmits<{ close: [] }>();

const settings = useSettingsStore();
const printers = usePrintersStore();

interface DetailGroup {
  id: string;
  name: string;
  printers: string[];
  products: Array<{ name: string; en: string; options: string[]; count: string; price: string }>;
}
const info = ref<Array<{ label: string; value: string; ltr?: boolean }>>([]);
const groups = ref<DetailGroup[]>([]);

const ORDER_TYPES: Record<string, string> = { pickUpOrder: t("سفري"), deliveryOrder: t("توصيل") };
const text = (v: unknown) => (v === null || v === undefined || v === "" ? "" : String(v));

function buildDetails(e: InvoiceEvent) {
  const inv = e.inv as Record<string, unknown>;
  const customer = (inv.customer ?? {}) as Record<string, unknown>;
  const first = e.cats[0];
  info.value = [
    { label: t("رقم الطلب"), value: `#${text(inv.invoice_no ?? inv.id)}`, ltr: true },
    { label: t("النوع"), value: text(inv.type) || "invoice", ltr: true },
    { label: t("نوع الطلب"), value: ORDER_TYPES[text(first?.order_type)] ?? t("محلي") },
    { label: t("العميل"), value: text(customer.name) || text(first?.customer_name) },
    { label: t("الجوال"), value: text(customer.phone), ltr: true },
    { label: t("الإجمالي"), value: text(inv.full_total ?? inv.total), ltr: true },
    { label: t("التاريخ"), value: formatTicketDate(text(inv.invoice_date) || first?.invoice_date), ltr: true },
    { label: t("ملاحظة"), value: text(inv.employee_note) },
  ].filter((r) => r.value);

  const ids = [...new Set(e.cats.map((c) => String(c.cat_id)))];
  groups.value = ids.map((id) => {
    const cats = e.cats.filter((c) => String(c.cat_id) === id);
    return {
      id,
      name: text(cats[0].ar_category ?? cats[0].category) || id,
      printers: printers.printers
        .filter((p) => p.enabled && (p.use_for_all || p.category_ids.includes(Number(id))))
        .map((p) => p.name),
      products: cats.flatMap((c) =>
        (c.products ?? []).map((p) => ({
          name: text(p.ar_name ?? p.name),
          en: text(p.en_name),
          options: (p.product_options ?? []).map((o) => text(o.ar_text || o.en_text)).filter(Boolean),
          count: text(p.count),
          price: text(p.price),
        })),
      ),
    };
  });
}
const paper = ref<58 | 80>(80);
const merged = ref(settings.ticket.onCat);
const tickets = ref<Array<{ label: string; url: string }>>([]);
const error = ref("");
const loading = ref(true);
let event: InvoiceEvent | null = null;

async function render() {
  if (!event) return;
  loading.value = true;
  try {
    const widthPx = PAPER_WIDTH_PX[paper.value];
    const groups = merged.value
      ? [{ label: t("كل الفئات في تذكرة واحدة"), cats: event.cats }]
      : [...new Set(event.cats.map((c) => String(c.cat_id)))].map((id) => {
          const cats = event!.cats.filter((c) => String(c.cat_id) === id);
          return { label: String(cats[0].ar_category ?? cats[0].category ?? id), cats };
        });
    const out = [];
    for (const g of groups) {
      const canvas = await renderCategoryTicket({ cats: g.cats, widthPx, settings: settings.ticket, merged: merged.value });
      out.push({ label: g.label, url: monoToCanvas(toMonoBitmap(canvas, settings.bitmapMode)).toDataURL("image/png") });
    }
    tickets.value = out;
    error.value = out.length ? "" : t("هذا الطلب لا يحتوي أي فئة.");
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}

function onKey(e: KeyboardEvent) {
  if (e.key === "Escape") emit("close");
}

onMounted(async () => {
  window.addEventListener("keydown", onKey);
  try {
    const payload = await getInvoicePayload(props.invoiceId);
    if (!payload) throw new Error(t("الطلب غير موجود."));
    event = JSON.parse(payload) as InvoiceEvent;
    buildDetails(event);
    await render();
  } catch (e) {
    error.value = errorMessage(e);
    loading.value = false;
  }
});
onUnmounted(() => window.removeEventListener("keydown", onKey));
watch([paper, merged], render);
</script>

<template>
  <div class="overlay" @click.self="emit('close')">
    <div class="card dialog" role="dialog" aria-modal="true" :aria-label="t('تفاصيل {0}', title)">
      <header>
        <h2>{{ t("تفاصيل الطلب") }} <span class="ltr">{{ title }}</span></h2>
        <button class="btn btn-ghost" type="button" @click="emit('close')">{{ t("إغلاق") }}</button>
      </header>
      <div class="scroll">
      <dl class="info">
        <div v-for="r in info" :key="r.label">
          <dt>{{ r.label }}</dt>
          <dd :class="{ ltr: r.ltr }" class="selectable">{{ r.value }}</dd>
        </div>
      </dl>

      <div v-for="g in groups" :key="g.id" class="group">
        <div class="group-head">
          <strong>{{ g.name }}</strong>
          <span v-if="g.printers.length" class="badge badge-success">{{ g.printers.join(t("، ")) }}</span>
          <span v-else class="badge badge-warning">{{ t("بلا طابعة") }}</span>
        </div>
        <table>
          <thead><tr><th>{{ t("المنتج") }}</th><th>{{ t("الكمية") }}</th><th>{{ t("السعر") }}</th></tr></thead>
          <tbody>
            <tr v-for="(p, i) in g.products" :key="i">
              <td>
                {{ p.name }}<span v-if="p.en" class="muted"> — {{ p.en }}</span>
                <div v-for="(o, k) in p.options" :key="k" class="opt muted">{{ o }}</div>
              </td>
              <td class="ltr">{{ p.count || "—" }}</td>
              <td class="ltr">{{ p.price || "—" }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h3>{{ t("شكل التذكرة المطبوعة") }}</h3>
      <div class="bar">
        <label>{{ t("عرض الورق") }}
          <select v-model.number="paper" class="input">
            <option :value="80">80mm</option>
            <option :value="58">58mm</option>
          </select>
        </label>
        <label class="check"><input v-model="merged" type="checkbox" /> {{ t("كل الفئات في تذكرة واحدة") }}</label>
        <span class="muted">{{ tickets.length }} {{ t("تذكرة") }}</span>
      </div>
      <div v-if="error" class="alert alert-danger">{{ error }}</div>
      <div v-else-if="loading && !tickets.length" class="empty">{{ t("جارٍ الرسم…") }}</div>
      <div class="tickets">
        <figure v-for="tk in tickets" :key="tk.label">
          <figcaption>{{ tk.label }}</figcaption>
          <img :src="tk.url" :alt="t('تذكرة {0}', tk.label)" :style="{ width: paper === 80 ? '288px' : '192px' }" />
        </figure>
      </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.overlay {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgb(15 23 32 / 45%);
}

/* ارتفاع ثابت بالنسبة للنافذة حتى يعمل التمرير داخل .scroll (100% داخل grid لا يحدّ الارتفاع). */
.dialog {
  display: flex;
  flex-direction: column;
  gap: 14px;
  width: min(900px, 100%);
  max-height: calc(100vh - 48px);
  min-height: 0;
  padding: 18px 20px;
}

header,
.bar {
  display: flex;
  align-items: center;
  gap: 16px;
}

header h2 {
  font-size: 18px;
}

header .btn {
  margin-inline-start: auto;
}

.bar label {
  display: flex;
  align-items: center;
  gap: 8px;
  white-space: nowrap;
}

.bar .input {
  width: 110px;
}

.scroll {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding-inline-end: 4px;
}

.scroll > * {
  flex-shrink: 0;
}

.info {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
  gap: 10px 20px;
  margin: 0;
}

.info dt {
  color: var(--text-muted);
  font-size: 13px;
}

.info dd {
  margin: 0;
  font-weight: 500;
  white-space: pre-line;
}

.group {
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}

.group-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  background: var(--surface-2);
}

.group table {
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
}

.group th {
  padding: 6px 12px;
  color: var(--text-muted);
  font-size: 13px;
  font-weight: 500;
  text-align: start;
}

.group td {
  padding: 7px 12px;
  border-top: 1px solid var(--border);
  vertical-align: top;
}

.group th:not(:first-child),
.group td:not(:first-child) {
  width: 90px;
}

.opt {
  font-size: 13px;
  white-space: pre-line;
}

h3 {
  font-size: 15px;
}

.tickets {
  flex-shrink: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 16px;
  padding: 14px;
  background: var(--bg);
  border-radius: var(--radius-sm);
}

figure {
  margin: 0;
}

figcaption {
  margin-bottom: 6px;
  font-size: 14px;
  font-weight: 500;
}

figure img {
  display: block;
  height: auto;
  background: #fff;
  box-shadow: var(--shadow);
}
</style>
