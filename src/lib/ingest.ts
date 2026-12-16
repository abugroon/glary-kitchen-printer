/** استقبال الفواتير: حفظ فوري في SQLite (مع منع التكرار) ثم إنشاء مهام الطباعة. */
import { emit, INVOICES_CHANGED } from "@/lib/bus";
import { exec, listPrinters, select } from "@/lib/db";
import { errorMessage, log } from "@/lib/log";
import { kick } from "@/lib/printing/queue";
import { useSettingsStore } from "@/stores/settings";
import type { InvoiceEvent } from "@/types/payload";

/** مفتاح منع التكرار: inv.uuid، وإن غاب "{type ?? 'invoice'}-{id}"، وللحدث بلا inv رقم الطلب + وقت البث. */
export function dedupKey(event: InvoiceEvent): string {
  const { inv } = event;
  if (typeof inv.uuid === "string" && inv.uuid.trim()) return inv.uuid.trim();
  // حدث بلا inv: لا يوجد معرّف، ورقم الطلب قد يتكرر يومياً، فنضيف وقت البث.
  if (inv.no_inv) return `cats-${inv.invoice_no}-${inv.invoice_date ?? ""}`;
  return `${inv.type ?? "invoice"}-${inv.id}`;
}

/**
 * يوحّد شكل الحدث. الأشكال التي يرسلها السيرفر (SendInvoiceToLocal في glary-theme-full):
 *  - { cats, inv }  الشكل القديم الكامل.
 *  - { cats }       الشكل الحالي منذ 2026-10-11 (حُذف inv ليبقى الحدث تحت حد Reverb 10KB).
 *  - [ ...cats ]    مصفوفة فئات مباشرة (المواقع غير newVs).
 *  - [] أو cats فارغة = لا شيء للطباعة (مثلاً طلب معلّق أُكمل) فيُتجاهل.
 * عند غياب inv نبني واحداً مختصراً من بيانات أول فئة.
 */
function normalizeEvent(value: unknown): InvoiceEvent | null {
  let v: any = value;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  if (!v || typeof v !== "object") return null;
  const rawCats = Array.isArray(v) ? v : v.cats && typeof v.cats === "object" ? v.cats : null;
  if (!rawCats) return null;
  const cats = (Array.isArray(rawCats) ? rawCats : Object.values(rawCats)).filter(
    (c: any) => c && typeof c === "object" && c.cat_id != null,
  ) as InvoiceEvent["cats"];
  if (!cats.length) return null;

  const inv = !Array.isArray(v) && v.inv && typeof v.inv === "object" ? v.inv : null;
  if (inv) {
    const hasUuid = typeof inv.uuid === "string" && inv.uuid.trim() !== "";
    if (inv.id != null) return { cats, inv };
    if (hasUuid) return { cats, inv: { ...inv, id: inv.uuid } };
  }
  const first = cats[0];
  if (first.invoice_no == null) return null;
  return {
    cats,
    inv: {
      id: first.invoice_no,
      invoice_no: first.invoice_no,
      invoice_date: first.invoice_date ?? null,
      customer: { name: first.customer_name ?? null },
      no_inv: true,
    },
  };
}

function describeRaw(value: unknown): string {
  try {
    const text = typeof value === "string" ? value : JSON.stringify(value);
    return (text ?? String(value)).slice(0, 3000);
  } catch {
    return String(value);
  }
}

/**
 * ينشئ مهمة لكل (فئة × طابعة مرتبطة). INSERT OR IGNORE يجعلها آمنة للتكرار:
 * لا تُنشأ مهمة مرتين لنفس (فاتورة × فئة × طابعة).
 */
export async function createJobs(invoiceId: number, event: InvoiceEvent): Promise<number[]> {
  const printers = (await listPrinters()).filter((p) => p.enabled);
  const pairs: Array<{ cat: string; printer: number }> = [];

  const settings = useSettingsStore();
  if (settings.ticket.onCat) {
    // وضع onCat: تذكرة واحدة تجمع كل الفئات وتذهب لكل الطابعات.
    printers.forEach((p) => pairs.push({ cat: "all", printer: p.id }));
  } else {
    // طابعة النسخة (من الإعدادات): تستقبل تذكرة واحدة مجمّعة بدل تذاكر الفئات.
    const copy = printers.find((p) => p.id === settings.copyPrinterId);
    if (copy) pairs.push({ cat: "all", printer: copy.id });
    const catIds = [...new Set(event.cats.map((c) => String(c.cat_id)))];
    for (const cat of catIds) {
      for (const p of printers) {
        if (p.id === copy?.id) continue;
        if (p.use_for_all || p.category_ids.includes(Number(cat))) pairs.push({ cat, printer: p.id });
      }
    }
  }

  for (const pair of pairs) {
    await exec(
      "INSERT OR IGNORE INTO print_jobs (invoice_id, kind, cat_id, printer_id) VALUES ($1, 'category', $2, $3)",
      [invoiceId, pair.cat, pair.printer],
    );
  }
  await exec("UPDATE invoices SET jobs_created = 1 WHERE id = $1", [invoiceId]);
  return [...new Set(pairs.map((p) => p.printer))];
}

async function ingestOne(input: unknown, source: string): Promise<void> {
  const raw = normalizeEvent(input);
  if (!raw) {
    // نفس شرط القديم: يُتجاهل الحدث إن لم يحمل cats و inv. نسجّل الحمولة للتشخيص.
    log.warn(`${source}: ignored event (no printable cats); payload=${describeRaw(input)}`);
    return;
  }
  const key = dedupKey(raw);
  const { inv } = raw;
  const limit = useSettingsStore().lateMinutes;
  const held = limit > 0 && Number(inv.late_minutes ?? 0) >= limit;
  // المتأخر يُحفظ بلا مهام (jobs_created = 1 حتى لا ينشئها ensureJobs عند التشغيل).
  const res = await exec(
    `INSERT OR IGNORE INTO invoices (dedup_key, type, order_id, invoice_no, customer_name, total, invoice_date, payload, held, jobs_created)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)`,
    [
      key,
      String(inv.type ?? "invoice"),
      String(inv.id),
      inv.invoice_no != null ? String(inv.invoice_no) : null,
      // اسم التذكرة أولاً: لطلبات الطاولات يحمل القسم والطاولة.
      raw.cats[0]?.customer_name ?? inv.customer?.name ?? null,
      inv.total != null ? String(inv.total) : null,
      inv.invoice_date ?? raw.cats[0]?.invoice_date ?? null,
      JSON.stringify({ cats: raw.cats, inv: raw.inv }),
      held ? 1 : 0,
    ],
  );
  if (res.rowsAffected === 0) {
    log.info(`${source}: duplicate invoice ignored key=${key}`);
    return;
  }
  if (held) {
    log.info(`${source}: held late invoice key=${key} late=${inv.late_minutes}min`);
    emit(INVOICES_CHANGED);
    return;
  }
  const [row] = await select<{ id: number }>("SELECT id FROM invoices WHERE dedup_key = $1", [key]);
  const printerIds = await createJobs(row.id, raw);
  log.info(`${source}: saved invoice key=${key} id=${row.id} jobs for ${printerIds.length} printer(s)`);
  emit(INVOICES_CHANGED);
  printerIds.forEach(kick);
}

/** حدث فاتورة واحدة (.load-invoice-*). */
export async function ingestEvent(raw: unknown, source = "load-invoice") {
  try {
    await ingestOne(raw, source);
  } catch (e) {
    log.error(`${source}: failed to save invoice: ${errorMessage(e)}`);
  }
}

/** حدث عدة فواتير (.multiple-invoices-*): مصفوفة عناصرها { cats, inv }. */
export async function ingestMany(raw: unknown) {
  // Laravel قد يرسل المصفوفة ككائن بمفاتيح رقمية.
  const items = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? Object.values(raw) : [];
  if (!items.length) log.warn("multiple-invoices: empty or invalid event");
  for (const item of items) await ingestEvent(item, "multiple-invoices");
}

/** فواتير حُفظت ولم تُنشأ مهامها (انقطاع بين الخطوتين) + ربط جديد للطابعات عند إعادة الطباعة. */
export async function ensureJobs(invoiceId?: number) {
  const rows = await select<{ id: number; payload: string }>(
    invoiceId != null
      ? "SELECT id, payload FROM invoices WHERE id = $1"
      : "SELECT id, payload FROM invoices WHERE jobs_created = 0",
    invoiceId != null ? [invoiceId] : [],
  );
  for (const row of rows) {
    try {
      (await createJobs(row.id, JSON.parse(row.payload) as InvoiceEvent)).forEach(kick);
    } catch (e) {
      log.error(`ensureJobs invoice=${row.id}: ${errorMessage(e)}`);
    }
  }
  if (rows.length) emit(INVOICES_CHANGED);
}

/** طباعة طلبات متأخرة كانت محتجزة، بالترتيب المعطى. */
export async function releaseHeld(invoiceIds: number[]) {
  for (const id of invoiceIds) {
    await exec("UPDATE invoices SET held = 0 WHERE id = $1", [id]);
    await ensureJobs(id);
  }
}

/** تنظيف: حذف الفواتير الأقدم من عدد الأيام المحدد. */
export async function pruneOld(days = 14) {
  const cutoff = `-${days} days`;
  await exec("DELETE FROM print_jobs WHERE invoice_id IN (SELECT id FROM invoices WHERE received_at < datetime('now', $1))", [cutoff]);
  await exec("DELETE FROM invoices WHERE received_at < datetime('now', $1)", [cutoff]);
}
