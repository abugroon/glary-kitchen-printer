import JsBarcode from "jsbarcode";
import { ensureTicketAssets } from "./draw";

/** صفحة اختبار: نص عربي وإنجليزي، مسطرة عرض، وباركود CODE128. */
export async function renderTestTicket(name: string, ip: string, widthPx: number): Promise<HTMLCanvasElement> {
  await ensureTicketAssets();
  const s = widthPx / 400;
  const canvas = document.createElement("canvas");
  canvas.width = widthPx;
  canvas.height = Math.round(600 * s);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#000";
  ctx.textBaseline = "top";

  let y = 10 * s;
  const line = (text: string, size: number, weight: number, ltr = false) => {
    ctx.font = `${weight} ${Math.round(size * s)}px ${ltr ? '"Inter"' : '"Tajawal"'}, sans-serif`;
    ctx.direction = ltr ? "ltr" : "rtl";
    ctx.textAlign = "center";
    ctx.fillText(text, widthPx / 2, y);
    y += size * s * 1.5;
  };
  line("طباعة تجريبية", 34, 700);
  line(name, 24, 500);
  line(ip, 20, 500, true);
  line("أبجد هوز حطي كلمن سعفص قرشت", 18, 400);
  line("Glary Printers — Test 0123456789", 16, 400, true);
  line(new Date().toLocaleString("en-GB"), 16, 400, true);

  // مسطرة: إطار بعرض الورق كاملاً — لو انقطع أحد طرفيه فعرض الورق المختار خاطئ.
  const lw = Math.max(2, Math.round(2 * s));
  ctx.fillRect(0, y, widthPx, lw);
  ctx.fillRect(0, y, lw, 16 * s);
  ctx.fillRect(widthPx - lw, y, lw, 16 * s);
  y += 26 * s;

  const barcode = document.createElement("canvas");
  JsBarcode(barcode, "GLARY-0123456789", {
    format: "CODE128",
    width: Math.max(2, Math.round(1.5 * s)),
    height: Math.round(70 * s),
    displayValue: true,
    fontSize: Math.round(16 * s),
    margin: 0,
    lineColor: "#000000",
    background: "#ffffff",
  });
  const bw = Math.min(barcode.width, widthPx - 16);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(barcode, Math.round((widthPx - bw) / 2), y, bw, barcode.height);

  // قص الفراغ الزائد أسفل الباركود.
  const out = document.createElement("canvas");
  out.width = widthPx;
  out.height = Math.min(canvas.height, Math.ceil(y + barcode.height + 16 * s));
  const octx = out.getContext("2d", { willReadFrequently: true })!;
  octx.drawImage(canvas, 0, 0);
  return out;
}
