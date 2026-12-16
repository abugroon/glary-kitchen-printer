import Database from "@tauri-apps/plugin-sql";
import { t } from "@/lib/i18n";

/** اتصال SQLite واحد. المخطط في src-tauri/src/db.rs. */
let dbPromise: Promise<Database> | null = null;

function db(): Promise<Database> {
  return (dbPromise ??= Database.load("sqlite:glary.db"));
}

export async function select<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db()).select<T[]>(sql, params);
}

export async function exec(sql: string, params: unknown[] = []) {
  return (await db()).execute(sql, params);
}

// ───────────────────────── الفئات ─────────────────────────

export interface Category {
  id: number;
  name: string;
}

export function listCategories(): Promise<Category[]> {
  return select<Category>("SELECT id, name FROM categories ORDER BY name");
}

/** يستبدل الفئات المحلية بقائمة السيرفر (upsert ثم حذف ما لم يعد موجوداً). */
export async function replaceCategories(cats: Category[]): Promise<void> {
  const CHUNK = 200;
  for (let i = 0; i < cats.length; i += CHUNK) {
    const part = cats.slice(i, i + CHUNK);
    const placeholders = part.map((_, k) => `($${k * 2 + 1}, $${k * 2 + 2})`).join(", ");
    await exec(
      `INSERT INTO categories (id, name) VALUES ${placeholders}
       ON CONFLICT(id) DO UPDATE SET name = excluded.name`,
      part.flatMap((c) => [c.id, c.name]),
    );
  }
  const ids = cats.map((c) => c.id).filter(Number.isInteger);
  await exec(ids.length ? `DELETE FROM categories WHERE id NOT IN (${ids.join(",")})` : "DELETE FROM categories");
}

// ───────────────────────── الطابعات ─────────────────────────

export type PaperWidthMm = 58 | 80;

export interface Printer {
  id: number;
  name: string;
  ip: string;
  port: number;
  paper_width: PaperWidthMm;
  /** علامة دائمة: تطبع كل الفئات، بما فيها التي تُضاف لاحقاً. */
  use_for_all: boolean;
  beep: boolean;
  enabled: boolean;
  fallback_printer_id: number | null;
  category_ids: number[];
}

export type PrinterInput = Omit<Printer, "id"> & { id?: number };

interface PrinterRow {
  id: number;
  name: string;
  ip: string;
  port: number;
  paper_width: number;
  use_for_all: number;
  beep: number;
  enabled: number;
  fallback_printer_id: number | null;
}

export async function listPrinters(): Promise<Printer[]> {
  const rows = await select<PrinterRow>("SELECT * FROM printers ORDER BY id");
  const links = await select<{ printer_id: number; category_id: number }>(
    "SELECT printer_id, category_id FROM printer_categories",
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    ip: r.ip,
    port: r.port,
    paper_width: r.paper_width === 58 ? 58 : 80,
    use_for_all: !!r.use_for_all,
    beep: !!r.beep,
    enabled: !!r.enabled,
    fallback_printer_id: r.fallback_printer_id,
    category_ids: links.filter((l) => l.printer_id === r.id).map((l) => l.category_id),
  }));
}

export async function savePrinter(p: PrinterInput): Promise<number> {
  const values = [
    p.name.trim(),
    p.ip.trim(),
    p.port,
    p.paper_width,
    p.use_for_all ? 1 : 0,
    p.beep ? 1 : 0,
    p.enabled ? 1 : 0,
    p.fallback_printer_id,
  ];
  let id = p.id;
  try {
    if (id == null) {
      const res = await exec(
        `INSERT INTO printers (name, ip, port, paper_width, use_for_all, beep, enabled, fallback_printer_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        values,
      );
      id = Number(res.lastInsertId);
    } else {
      await exec(
        `UPDATE printers SET name=$1, ip=$2, port=$3, paper_width=$4, use_for_all=$5, beep=$6, enabled=$7,
         fallback_printer_id=$8 WHERE id=$9`,
        [...values, id],
      );
    }
  } catch (e) {
    if (String(e).includes("UNIQUE")) throw new Error(t("يوجد طابعة أخرى بنفس العنوان {0}.", p.ip));
    throw e;
  }
  // الربط يُحفظ عند الإضافة والتعديل معاً (في القديم كان عند التعديل فقط).
  await exec("DELETE FROM printer_categories WHERE printer_id = $1", [id]);
  const ids = [...new Set(p.category_ids)].filter(Number.isInteger);
  if (ids.length) {
    await exec(
      `INSERT OR IGNORE INTO printer_categories (printer_id, category_id) VALUES ${ids.map((c) => `(${id}, ${c})`).join(", ")}`,
    );
  }
  return id;
}

export async function deletePrinter(id: number): Promise<void> {
  await exec("DELETE FROM printer_categories WHERE printer_id = $1", [id]);
  await exec("UPDATE printers SET fallback_printer_id = NULL WHERE fallback_printer_id = $1", [id]);
  await exec("DELETE FROM print_jobs WHERE printer_id = $1 AND status != 'printed'", [id]);
  await exec("DELETE FROM printers WHERE id = $1", [id]);
}

// ───────────────────────── الفواتير والمهام ─────────────────────────

export type JobStatus = "pending" | "printing" | "printed" | "failed";

export interface PrintJob {
  id: number;
  invoice_id: number;
  kind: string;
  cat_id: string;
  printer_id: number;
  status: JobStatus;
  attempts: number;
  last_error: string | null;
  next_attempt_at: number;
  used_fallback: number;
  printed_at: string | null;
}

/** late = وصل متأخراً وينتظر قرار المستخدم. */
export type InvoiceStatus = JobStatus | "no_printer" | "late";

export interface InvoiceSummary {
  id: number;
  type: string;
  order_id: string | null;
  invoice_no: string | null;
  customer_name: string | null;
  total: string | null;
  invoice_date: string | null;
  received_at: string;
  held: number;
  jobs_total: number;
  printed: number;
  failed: number;
  printing: number;
  pending: number;
  attempts: number;
  last_error: string | null;
  status: InvoiceStatus;
}

function deriveStatus(r: Omit<InvoiceSummary, "status">): InvoiceStatus {
  if (r.jobs_total === 0) return r.held ? "late" : "no_printer";
  if (r.printing > 0) return "printing";
  if (r.pending > 0) return "pending";
  if (r.failed > 0) return "failed";
  return "printed";
}

export async function listInvoices(limit: number): Promise<InvoiceSummary[]> {
  const rows = await select<Omit<InvoiceSummary, "status">>(
    `SELECT i.id, i.type, i.order_id, i.invoice_no, i.customer_name, i.total, i.invoice_date, i.received_at, i.held,
            COUNT(j.id)                                        AS jobs_total,
            COALESCE(SUM(j.status = 'printed'), 0)             AS printed,
            COALESCE(SUM(j.status = 'failed'), 0)              AS failed,
            COALESCE(SUM(j.status = 'printing'), 0)            AS printing,
            COALESCE(SUM(j.status = 'pending'), 0)             AS pending,
            COALESCE(MAX(j.attempts), 0)                       AS attempts,
            (SELECT last_error FROM print_jobs
              WHERE invoice_id = i.id AND status != 'printed' AND last_error IS NOT NULL
              ORDER BY updated_at DESC LIMIT 1)                AS last_error
       FROM invoices i
       LEFT JOIN print_jobs j ON j.invoice_id = i.id
      GROUP BY i.id
      ORDER BY i.id DESC
      LIMIT $1`,
    [limit],
  );
  return rows.map((r) => ({ ...r, status: deriveStatus(r) }));
}

export function listJobsForInvoice(invoiceId: number): Promise<PrintJob[]> {
  return select<PrintJob>("SELECT * FROM print_jobs WHERE invoice_id = $1 ORDER BY id", [invoiceId]);
}

export async function getInvoicePayload(invoiceId: number): Promise<string | null> {
  const rows = await select<{ payload: string }>("SELECT payload FROM invoices WHERE id = $1", [invoiceId]);
  return rows[0]?.payload ?? null;
}

/** يحذف الفواتير التي طُبعت كل تذاكرها (مثل "حذف الكل" في القديم: المطبوعة فقط). */
export async function deletePrintedInvoices(): Promise<number> {
  const rows = await select<{ id: number }>(
    `SELECT i.id FROM invoices i
      WHERE EXISTS (SELECT 1 FROM print_jobs j WHERE j.invoice_id = i.id)
        AND NOT EXISTS (SELECT 1 FROM print_jobs j WHERE j.invoice_id = i.id AND j.status != 'printed')`,
  );
  if (!rows.length) return 0;
  const ids = rows.map((r) => r.id).join(",");
  await exec(`DELETE FROM print_jobs WHERE invoice_id IN (${ids})`);
  await exec(`DELETE FROM invoices WHERE id IN (${ids})`);
  return rows.length;
}
