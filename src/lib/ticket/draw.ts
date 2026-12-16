/**
 * رسم تذكرة الفئة مباشرة على Canvas بعرض الطابعة (بلا html2canvas ولا JPEG ولا resize).
 * القالب مطابق لـ MainApp.vue القديم — docs/legacy-contracts.md §7.أ.
 *
 * القديم كان يرسم بعرض 400px ثم يكبّر إلى 575px، لذلك تُضرب كل المقاسات
 * في (عرض الطابعة ÷ 400) ليخرج المطبوع بنفس النِّسب.
 */
import type { TicketSettings } from "@/config/defaults";
import type { CatProduct, CatTicket } from "@/types/payload";
import bagUrl from "@/assets/img/bag.png";
import dineInUrl from "@/assets/img/dinein.png";

const LEGACY_WIDTH = 400;
const FONT_AR = '"Tajawal", "Effra-Bold", "Inter", sans-serif';
const FONT_LTR = '"Inter", "Tajawal", sans-serif';

export interface TicketInput {
  cats: CatTicket[];
  /** عرض الورق بالنقاط: 576 أو 384. */
  widthPx: number;
  settings: TicketSettings;
  /** تذكرة مجمّعة لكل الفئات (onCat): رقم الطلب ونوعه والعميل/الطاولة والتاريخ مرة واحدة في الأعلى. */
  merged: boolean;
}

// ───────────────────────── تجهيز الخطوط والصور ─────────────────────────

let assetsPromise: Promise<{ bag: HTMLImageElement; dineIn: HTMLImageElement }> | null = null;

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`تعذّر تحميل الصورة ${url}`));
    img.src = url;
  });
}

/** يضمن تحميل الخطوط المحلية قبل الرسم (وإلا رُسم العربي بخط النظام). */
export function ensureTicketAssets() {
  return (assetsPromise ??= (async () => {
    await Promise.all(
      ['400 20px "Tajawal"', '500 20px "Tajawal"', '700 20px "Tajawal"', '400 20px "Inter"', '700 20px "Inter"'].map((f) =>
        document.fonts.load(f, "اختبار Test 123"),
      ),
    );
    const [bag, dineIn] = await Promise.all([loadImage(bagUrl), loadImage(dineInUrl)]);
    return { bag, dineIn };
  })().catch((e) => {
    assetsPromise = null;
    throw e;
  }));
}

// ───────────────────────── أدوات نصية ─────────────────────────

type Ctx = CanvasRenderingContext2D;

function font(weight: number, size: number, family = FONT_AR) {
  return `${weight} ${Math.round(size)}px ${family}`;
}

/** يقسّم النص إلى أسطر لا تتجاوز العرض، مع احترام \n. */
function wrap(ctx: Ctx, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    let line = "";
    for (let word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      // كلمة أطول من السطر: تُقسَّم حرفاً حرفاً.
      while (ctx.measureText(word).width > maxWidth && word.length > 1) {
        let cut = word.length - 1;
        while (cut > 1 && ctx.measureText(word.slice(0, cut)).width > maxWidth) cut--;
        lines.push(word.slice(0, cut));
        word = word.slice(cut);
      }
      line = word;
    }
    if (line) lines.push(line);
  }
  return lines;
}

function has(v: unknown): v is string | number {
  return v !== null && v !== undefined && v !== "" && v !== "null" && v !== "undefined";
}

/** MM/D hh:mm A — نفس صيغة moment في القديم. */
export function formatTicketDate(value: string | null | undefined): string {
  if (!value) return "";
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})/.exec(value);
  const d = m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  const h24 = d.getHours();
  const h12 = h24 % 12 || 12;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}/${d.getDate()} ${pad(h12)}:${pad(d.getMinutes())} ${h24 < 12 ? "AM" : "PM"}`;
}

/** منزلتان عشريتان وتُحذف ".00" (فلتر priceFix في القديم للعملة SAR). */
function priceFix(value: unknown): string {
  if (!has(value)) return "0.00";
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return n.toFixed(2).replace(/\.00$/, "");
}

function orderTypeLabel(type: string | null | undefined): string {
  if (type === "pickUpOrder") return "سفري";
  if (type === "deliveryOrder") return "توصيل";
  return "محلي";
}

// ───────────────────────── التخطيط والرسم ─────────────────────────

interface Painter {
  ctx: Ctx;
  draw: boolean;
  W: number;
  /** معامل التكبير عن قالب القديم (400px). */
  s: number;
  pad: number;
  y: number;
  settings: TicketSettings;
  icons: { bag: HTMLImageElement; dineIn: HTMLImageElement };
}

interface TextOpts {
  weight: number;
  size: number;
  align: "right" | "left" | "center";
  ltr?: boolean;
  lineHeight?: number;
}

/** يرسم فقرة داخل [x0, x1] بدءاً من y ويعيد ارتفاعها. */
function paragraph(p: Painter, text: string, x0: number, x1: number, y: number, o: TextOpts): number {
  const { ctx } = p;
  ctx.font = font(o.weight, o.size, o.ltr ? FONT_LTR : FONT_AR);
  ctx.direction = o.ltr ? "ltr" : "rtl";
  const lineH = Math.round(o.size * (o.lineHeight ?? 1.35));
  const lines = wrap(ctx, text, x1 - x0);
  if (p.draw) {
    ctx.fillStyle = "#000";
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = o.align;
    const x = o.align === "right" ? x1 : o.align === "left" ? x0 : (x0 + x1) / 2;
    lines.forEach((line, i) => {
      const m = ctx.measureText(line);
      const asc = m.fontBoundingBoxAscent || o.size * 0.9;
      const desc = m.fontBoundingBoxDescent || o.size * 0.25;
      const baseline = y + i * lineH + (lineH - (asc + desc)) / 2 + asc;
      ctx.fillText(line, x, baseline);
    });
  }
  return lines.length * lineH;
}

function textWidth(p: Painter, text: string, weight: number, size: number, ltr = false): number {
  p.ctx.font = font(weight, size, ltr ? FONT_LTR : FONT_AR);
  p.ctx.direction = ltr ? "ltr" : "rtl";
  return p.ctx.measureText(text).width;
}

function strokeRect(p: Painter, x: number, y: number, w: number, h: number, lw: number) {
  if (!p.draw) return;
  p.ctx.fillStyle = "#000";
  p.ctx.fillRect(x, y, w, lw);
  p.ctx.fillRect(x, y + h - lw, w, lw);
  p.ctx.fillRect(x, y, lw, h);
  p.ctx.fillRect(x + w - lw, y, lw, h);
}

/** رقم الطلب كاملاً، أو آخر `digits` أرقام منه فقط. */
function shortOrderNumber(invoiceNo: string | number, digits: number): string {
  const full = String(invoiceNo);
  if (!(digits > 0)) return full;
  return full.replace(/\D/g, "").slice(-digits) || full;
}

function drawOrderNumber(p: Painter, invoiceNo: unknown) {
  if (!has(invoiceNo)) return;
  const size = p.settings.fontSizes.order * p.s;
  p.y += paragraph(p, `#${shortOrderNumber(invoiceNo, p.settings.orderDigits)}`, p.pad, p.W - p.pad, p.y, { weight: 400, size, align: "center", ltr: true, lineHeight: 1.2 });
}

/** أيقونة + نص نوع الطلب، محاذاة لليسار. يعيد الارتفاع. */
function drawOrderType(p: Painter, type: string | null | undefined, y: number): { width: number; height: number } {
  const icon = Math.round(p.settings.fontSizes.orderIcon * p.s);
  const size = p.settings.fontSizes.orderType * p.s;
  const label = orderTypeLabel(type);
  const gap = Math.round(8 * p.s);
  const labelW = textWidth(p, label, 500, size);
  const width = icon + gap + labelW;
  const textH = size * 1.35;
  const height = Math.ceil(Math.max(icon, textH));
  if (p.draw) {
    const img = type === "pickUpOrder" || type === "deliveryOrder" ? p.icons.bag : p.icons.dineIn;
    p.ctx.drawImage(img, p.pad, y + (height - icon) / 2, icon, icon);
    paragraph(p, label, p.pad + icon + gap, p.pad + width + 2, y + (height - textH) / 2, { weight: 500, size, align: "left" });
  }
  return { width, height };
}

/** ارتفاع/رسم خلية المنتج: الاسم العربي، الإنجليزي، ثم صندوق الخيارات. */
function productCell(p: Painter, product: CatProduct, x0: number, x1: number, y: number): number {
  const size = p.settings.fontSizes.product * p.s;
  let h = 0;
  const arName = has(product.ar_name) ? String(product.ar_name) : has(product.name) ? String(product.name) : "";
  if (arName) h += paragraph(p, arName, x0, x1, y + h, { weight: 500, size, align: "right" });
  if (has(product.en_name)) {
    h += paragraph(p, String(product.en_name), x0, x1, y + h, { weight: 500, size, align: "right" });
  }

  const options = (product.product_options ?? [])
    .map((o) => ({ title: o.option_name, text: o.ar_text || o.en_text }))
    .filter((o) => has(o.text));
  if (options.length) {
    const optSize = p.settings.fontSizes.options * p.s;
    const inner = Math.round(5 * p.s);
    const boxY = y + h + Math.round(3 * p.s);
    let boxH = inner;
    for (const o of options) {
      // العنوان يظهر فقط إن كان أطول من 3 أحرف (كما في القديم).
      if (has(o.title) && String(o.title).length > 3) {
        boxH += paragraph(p, `${o.title}:`, x0 + inner, x1 - inner, boxY + boxH, { weight: 700, size: optSize, align: "right" });
      }
      boxH += paragraph(p, String(o.text), x0 + inner, x1 - inner, boxY + boxH, { weight: 400, size: optSize, align: "right" });
    }
    boxH += inner;
    strokeRect(p, x0, boxY, x1 - x0, boxH, Math.max(1, Math.round(p.s)));
    h += boxH + Math.round(6 * p.s);
  }
  return h;
}

function drawProductsTable(p: Painter, products: CatProduct[]) {
  const { settings } = p;
  const border = Math.max(2, Math.round(2 * p.s));
  const cellPad = Math.round(8 * p.s);
  const headSize = 20 * p.s;
  let numSize = settings.fontSizes.numbers * p.s;
  const tableX = p.pad;
  const tableW = p.W - 2 * p.pad;

  const qtyTexts = products.map((pr) => (has(pr.count) ? String(pr.count) : ""));
  const priceTexts = products.map((pr) => priceFix(pr.price));
  const colWidth = (header: string, values: string[]) =>
    Math.ceil(Math.max(textWidth(p, header, 700, headSize), ...values.map((v) => textWidth(p, v, 700, numSize, true)))) + 2 * cellPad;

  const measureQty = () => colWidth("الكمية", qtyTexts);
  const measurePrice = () => (settings.showPrice ? colWidth("السعر", priceTexts) : 0);
  // الأرقام الكبيرة لا تأخذ أكثر من 60% من الجدول حتى يبقى مكان لاسم المنتج.
  while (numSize > headSize && measureQty() + measurePrice() > tableW * 0.6) numSize = Math.max(headSize, numSize - p.s);
  const qtyW = measureQty();
  const priceW = measurePrice();
  const productW = tableW - qtyW - priceW;

  // RTL: عمود المنتج يميناً، ثم السعر، ثم الكمية في أقصى اليسار.
  const productX0 = tableX + qtyW + priceW;
  const priceX0 = tableX + qtyW;
  const qtyX0 = tableX;

  const row = (y: number, h: number) => {
    strokeRect(p, productX0, y, productW, h, border);
    if (settings.showPrice) strokeRect(p, priceX0, y, priceW + border, h, border);
    strokeRect(p, qtyX0, y, qtyW + border, h, border);
  };

  // رأس الجدول
  const headH = Math.round(headSize * 1.35) + 2 * cellPad;
  row(p.y, headH);
  paragraph(p, "Product", productX0, productX0 + productW, p.y + cellPad, { weight: 700, size: headSize, align: "center", ltr: true });
  if (settings.showPrice) paragraph(p, "السعر", priceX0, priceX0 + priceW, p.y + cellPad, { weight: 700, size: headSize, align: "center" });
  paragraph(p, "الكمية", qtyX0, qtyX0 + qtyW, p.y + cellPad, { weight: 700, size: headSize, align: "center" });
  p.y += headH - border;

  products.forEach((product, i) => {
    const numH = Math.round(numSize * 1.35);
    // القياس أولاً (بلا رسم) لمعرفة ارتفاع الصف.
    const wasDrawing = p.draw;
    p.draw = false;
    const contentH = productCell(p, product, productX0 + cellPad, productX0 + productW - cellPad, 0);
    p.draw = wasDrawing;
    const rowH = Math.max(contentH, numH) + 2 * cellPad;

    row(p.y, rowH);
    productCell(p, product, productX0 + cellPad, productX0 + productW - cellPad, p.y + cellPad);
    const numY = p.y + (rowH - numH) / 2;
    if (settings.showPrice) {
      paragraph(p, priceTexts[i], priceX0, priceX0 + priceW, numY, { weight: 700, size: numSize, align: "center", ltr: true });
    }
    paragraph(p, qtyTexts[i], qtyX0, qtyX0 + qtyW, numY, { weight: 700, size: numSize, align: "center", ltr: true });
    p.y += rowH - border;
  });
  p.y += border;
}

/** صف: اسم العميل/الطاولة (يمين) ↔ نوع الطلب (يسار). `dateText` يُرسم تحت الاسم (التذكرة المجمّعة). */
function drawCustomerRow(p: Painter, cat: CatTicket, dateText = "") {
  const { settings } = p;
  const gap = Math.round(6 * p.s);
  const customer = has(cat.customer_name) ? String(cat.customer_name) : "";
  const type = settings.showOrderType ? drawOrderType(p, cat.order_type, p.y) : { width: 0, height: 0 };
  // صورة كبيرة لا تترك مكاناً للنص بجانبها: ينزل إلى سطر مستقل تحتها.
  let x0 = p.pad + type.width + (type.width ? gap * 2 : 0);
  const ownLine = Boolean(customer || dateText) && p.W - p.pad - x0 < p.W * (dateText ? 0.35 : 0.25);
  if (ownLine) {
    p.y += type.height + gap;
    x0 = p.pad;
  }
  let textH = customer
    ? paragraph(p, customer, x0, p.W - p.pad, p.y, { weight: 500, size: settings.fontSizes.customer * p.s, align: "right" })
    : 0;
  if (dateText) {
    textH += paragraph(p, dateText, x0, p.W - p.pad, p.y + textH, { weight: 500, size: 20 * p.s, align: "right", ltr: true });
  }
  const rowH = Math.max(ownLine ? 0 : type.height, textH);
  if (rowH) p.y += rowH + gap;
}

function drawCategoryBlock(p: Painter, cat: CatTicket, merged: boolean) {
  const { settings } = p;
  const gap = Math.round(6 * p.s);
  if (!merged) drawOrderNumber(p, cat.invoice_no);

  // صف: اسم الفئة (يمين) ↔ التاريخ (يسار). في المجمّعة التاريخ مرة واحدة في أعلى التذكرة.
  const dateText = merged ? "" : formatTicketDate(cat.invoice_date);
  const dateSize = 20 * p.s;
  const dateW = dateText ? textWidth(p, dateText, 500, dateSize, true) + gap * 2 : 0;
  const category = has(cat.ar_category) ? String(cat.ar_category) : has(cat.category) ? String(cat.category) : "";
  const catSize = settings.fontSizes.category * p.s;
  const catH = category
    ? paragraph(p, category, p.pad + dateW, p.W - p.pad, p.y, { weight: 700, size: catSize, align: "right" })
    : 0;
  const dateH = dateText
    ? paragraph(p, dateText, p.pad, p.pad + dateW, p.y + Math.max(0, (catSize - dateSize) * 0.6), { weight: 500, size: dateSize, align: "left", ltr: true })
    : 0;
  p.y += Math.max(catH, dateH) + gap;

  if (!merged) drawCustomerRow(p, cat);

  drawProductsTable(p, cat.products ?? []);
}

function paint(p: Painter, input: TicketInput) {
  p.y = Math.round(10 * p.s);
  const first = input.cats[0];
  if (input.merged && first) {
    drawOrderNumber(p, first.invoice_no);
    drawCustomerRow(p, first, formatTicketDate(first.invoice_date));
  }
  input.cats.forEach((cat, i) => {
    if (i > 0) p.y += Math.round(20 * p.s);
    drawCategoryBlock(p, cat, input.merged);
  });
  p.y += Math.round(16 * p.s);
}

/** يرسم التذكرة ويعيد Canvas بعرض الطابعة تماماً وخلفية بيضاء. */
export async function renderCategoryTicket(input: TicketInput): Promise<HTMLCanvasElement> {
  const icons = await ensureTicketAssets();
  const W = input.widthPx;
  const base = { W, s: W / LEGACY_WIDTH, pad: 2, settings: input.settings, icons };

  // المرور الأول: قياس الارتفاع فقط.
  const probe = document.createElement("canvas");
  probe.width = W;
  probe.height = 8;
  const measure: Painter = { ...base, ctx: probe.getContext("2d")!, draw: false, y: 0 };
  paint(measure, input);

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = Math.max(8, Math.ceil(measure.y));
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  paint({ ...base, ctx, draw: true, y: 0 }, input);
  return canvas;
}
