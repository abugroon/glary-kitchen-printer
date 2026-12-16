/**
 * طابور الطباعة: عامل مستقل لكل طابعة (توقف طابعة لا يؤخر غيرها)،
 * إعادة محاولة تلقائية مع backoff، وطابعة بديلة اختيارية.
 * الحالة كلها في SQLite (جدول print_jobs) فتنجو من إعادة التشغيل.
 */
import { PAPER_WIDTH_PX } from "@/config/defaults";
import { emit, INVOICES_CHANGED } from "@/lib/bus";
import { exec, getInvoicePayload, listPrinters, select, type PrintJob, type Printer } from "@/lib/db";
import { errorMessage, log } from "@/lib/log";
import { toMonoBitmap } from "@/lib/ticket/bitmap";
import { renderCategoryTicket } from "@/lib/ticket/draw";
import { buildRasterJob } from "@/lib/ticket/escpos";
import { renderTestTicket } from "@/lib/ticket/testTicket";
import { useSettingsStore } from "@/stores/settings";
import type { InvoiceEvent } from "@/types/payload";
import { printRaw } from "./native";
import { t } from "@/lib/i18n";

/** الانتظار قبل المحاولة التالية (بالثواني)؛ آخر قيمة تتكرر. */
const BACKOFF_S = [5, 15, 30, 60, 120, 300];
/** بعد هذا العدد تتوقف المحاولات التلقائية وتبقى "فشلت" حتى إعادة الطباعة يدوياً. */
export const MAX_ATTEMPTS = 12;

interface Worker {
  running: boolean;
  rerun: boolean;
  timer: ReturnType<typeof setTimeout> | null;
}

const workers = new Map<number, Worker>();
const locks = new Map<number, Promise<unknown>>();
const sending = new Set<number>();
let active = false;

/** قفل لكل طابعة: اتصال واحد فقط في المرة (يشمل الإرسال كبديلة والطباعة التجريبية). */
function withPrinterLock<T>(printerId: number, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(printerId) ?? Promise.resolve();
  const next = prev
    .catch(() => undefined)
    .then(async () => {
      sending.add(printerId);
      try {
        return await fn();
      } finally {
        sending.delete(printerId);
      }
    });
  locks.set(printerId, next);
  return next;
}

export function isPrinterBusy(printerId: number): boolean {
  return sending.has(printerId);
}

function widthOf(printer: Printer): number {
  return PAPER_WIDTH_PX[printer.paper_width];
}

async function sendJobTo(printer: Printer, event: InvoiceEvent, job: PrintJob): Promise<void> {
  // نقطة التوسعة: kind = 'invoice' للفاتورة الكاملة (QR/باركود) يُضاف هنا لاحقاً.
  if (job.kind !== "category") throw new Error(t("نوع مهمة غير مدعوم: {0}", job.kind));
  const settings = useSettingsStore();
  const merged = job.cat_id === "all";
  const cats = merged ? event.cats : event.cats.filter((c) => String(c.cat_id) === job.cat_id);
  if (!cats.length) throw new Error(t("بيانات هذه الفئة غير موجودة في الفاتورة"));
  const canvas = await renderCategoryTicket({ cats, widthPx: widthOf(printer), settings: settings.ticket, merged });
  const bytes = buildRasterJob(toMonoBitmap(canvas, settings.bitmapMode), { beep: printer.beep });
  await withPrinterLock(printer.id, () => printRaw(printer.ip, printer.port, bytes));
}

async function processJob(job: PrintJob, printer: Printer, all: Printer[]): Promise<void> {
  await exec("UPDATE print_jobs SET status='printing', updated_at=datetime('now') WHERE id=$1", [job.id]);
  emit(INVOICES_CHANGED);

  const markPrinted = (usedFallback: boolean) =>
    exec(
      `UPDATE print_jobs SET status='printed', used_fallback=$2, printed_at=datetime('now'),
       updated_at=datetime('now'), last_error = CASE WHEN $2 = 1 THEN last_error ELSE NULL END WHERE id=$1`,
      [job.id, usedFallback ? 1 : 0],
    );

  let error: string;
  try {
    const payload = await getInvoicePayload(job.invoice_id);
    if (!payload) throw new Error(t("الفاتورة غير موجودة في قاعدة البيانات"));
    const event = JSON.parse(payload) as InvoiceEvent;
    try {
      await sendJobTo(printer, event, job);
      await markPrinted(false);
      log.info(`printed job=${job.id} invoice=${job.invoice_id} cat=${job.cat_id} printer=${printer.name}`);
      return;
    } catch (e) {
      error = errorMessage(e);
    }

    // الطابعة البديلة (اختيارية).
    const fallback = all.find((p) => p.id === printer.fallback_printer_id && p.enabled && p.id !== printer.id);
    if (fallback) {
      try {
        await sendJobTo(fallback, event, job);
        await exec("UPDATE print_jobs SET last_error=$2 WHERE id=$1", [job.id, t("طُبعت على البديلة \"{0}\". {1}", fallback.name, error)]);
        await markPrinted(true);
        log.warn(`printed on fallback job=${job.id} printer=${printer.name} fallback=${fallback.name}: ${error}`);
        return;
      } catch (e) {
        error += t(" | البديلة \"{0}\": {1}", fallback.name, errorMessage(e));
      }
    }
  } catch (e) {
    error = errorMessage(e);
  }

  const attempts = job.attempts + 1;
  const delay = BACKOFF_S[Math.min(attempts - 1, BACKOFF_S.length - 1)] * 1000;
  await exec(
    `UPDATE print_jobs SET status='failed', attempts=$2, last_error=$3, next_attempt_at=$4, updated_at=datetime('now') WHERE id=$1`,
    [job.id, attempts, error, Date.now() + delay],
  );
  log.error(`print failed job=${job.id} invoice=${job.invoice_id} printer=${printer.name} attempt=${attempts}: ${error}`);
}

async function runWorker(printerId: number, w: Worker): Promise<void> {
  w.running = true;
  if (w.timer) clearTimeout(w.timer);
  w.timer = null;
  try {
    do {
      w.rerun = false;
      while (active) {
        const all = await listPrinters();
        const printer = all.find((p) => p.id === printerId);
        if (!printer || !printer.enabled) break;
        const [job] = await select<PrintJob>(
          `SELECT * FROM print_jobs
            WHERE printer_id = $1 AND (status = 'pending' OR (status = 'failed' AND attempts < $2))
            ORDER BY id LIMIT 1`,
          [printerId, MAX_ATTEMPTS],
        );
        if (!job) break;
        // رأس الطابور ينتظر الـ backoff: يبقى الترتيب محفوظاً لهذه الطابعة.
        const wait = job.status === "failed" ? job.next_attempt_at - Date.now() : 0;
        if (wait > 0) {
          w.timer = setTimeout(() => kick(printerId), wait + 50);
          break;
        }
        await processJob(job, printer, all);
        emit(INVOICES_CHANGED);
      }
    } while (w.rerun && active);
  } catch (e) {
    log.error(`queue worker printer=${printerId} crashed: ${errorMessage(e)}`);
    w.timer = setTimeout(() => kick(printerId), 10_000);
  } finally {
    w.running = false;
  }
}

/** يوقظ عامل الطابعة (آمن للاستدعاء في أي وقت). */
export function kick(printerId: number) {
  if (!active) return;
  let w = workers.get(printerId);
  if (!w) workers.set(printerId, (w = { running: false, rerun: false, timer: null }));
  if (w.running) {
    w.rerun = true;
    return;
  }
  void runWorker(printerId, w);
}

export async function kickAll() {
  const ids = await select<{ printer_id: number }>(
    "SELECT DISTINCT printer_id FROM print_jobs WHERE status IN ('pending', 'failed')",
  );
  ids.forEach((r) => kick(r.printer_id));
}

export async function startQueue() {
  active = true;
  // مهام بقيت "printing" من تشغيل سابق انقطع: تعود للانتظار.
  await exec("UPDATE print_jobs SET status='pending' WHERE status='printing'");
  await kickAll();
}

export function stopQueue() {
  active = false;
  workers.forEach((w) => w.timer && clearTimeout(w.timer));
  workers.clear();
}

/** الطابعة عادت للعمل: نلغي انتظار الـ backoff لتذاكرها. */
export function wakePrinter(printerId: number) {
  void exec(
    "UPDATE print_jobs SET next_attempt_at = 0 WHERE printer_id = $1 AND status = 'failed' AND attempts < $2",
    [printerId, MAX_ATTEMPTS],
  ).then(() => kick(printerId));
}

const RESET = "status='pending', attempts=0, last_error=NULL, next_attempt_at=0, used_fallback=0, updated_at=datetime('now')";

/** إعادة طباعة تذكرة واحدة. */
export async function reprintJob(jobId: number) {
  await exec(`UPDATE print_jobs SET ${RESET} WHERE id=$1 AND status != 'printing'`, [jobId]);
  emit(INVOICES_CHANGED);
  await kickAll();
}

/** إعادة محاولة التذاكر الفاشلة فقط لفاتورة (لا تعيد ما طُبع). */
export async function retryFailed(invoiceId: number) {
  await exec(`UPDATE print_jobs SET ${RESET} WHERE invoice_id=$1 AND status='failed'`, [invoiceId]);
  emit(INVOICES_CHANGED);
  await kickAll();
}

/** إعادة طباعة كل تذاكر الفاتورة. */
export async function reprintAll(invoiceId: number) {
  await exec(`UPDATE print_jobs SET ${RESET} WHERE invoice_id=$1 AND status != 'printing'`, [invoiceId]);
  emit(INVOICES_CHANGED);
  await kickAll();
}

/** إرسال الطلب كاملاً (كل الفئات في تذكرة واحدة) إلى طابعة يختارها المستخدم. */
export async function sendInvoiceToPrinter(invoiceId: number, printerId: number) {
  await exec(
    "INSERT OR IGNORE INTO print_jobs (invoice_id, kind, cat_id, printer_id) VALUES ($1, 'category', 'all', $2)",
    [invoiceId, printerId],
  );
  await exec(
    `UPDATE print_jobs SET ${RESET} WHERE invoice_id=$1 AND printer_id=$2 AND cat_id='all' AND status != 'printing'`,
    [invoiceId, printerId],
  );
  emit(INVOICES_CHANGED);
  kick(printerId);
}

/** طباعة تجريبية (عربي + باركود) بنفس مسار الطباعة الفعلي. */
export async function printTest(printer: Pick<Printer, "id" | "name" | "ip" | "port" | "paper_width" | "beep">) {
  const canvas = await renderTestTicket(printer.name, printer.ip, PAPER_WIDTH_PX[printer.paper_width]);
  const bytes = buildRasterJob(toMonoBitmap(canvas, useSettingsStore().bitmapMode), { beep: printer.beep });
  // طابعة لم تُحفظ بعد (id = 0) لا تحتاج قفلاً.
  if (!printer.id) return printRaw(printer.ip, printer.port, bytes);
  return withPrinterLock(printer.id, () => printRaw(printer.ip, printer.port, bytes));
}
