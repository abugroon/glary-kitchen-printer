/** بناء أوامر ESC/POS — docs/legacy-contracts.md §8. */
import type { MonoBitmap } from "./bitmap";

const ESC = 0x1b;
const GS = 0x1d;

/** عدد الصفوف في كل أمر GS v 0 (تقسيم الصورة حتى لا يمتلئ مخزن الطابعة). */
const BAND_ROWS = 128;

export interface EscPosOptions {
  /** صافرة قبل الطباعة: ESC B 3 5 (كما في القديم). */
  beep: boolean;
}

export function buildRasterJob(bmp: MonoBitmap, opts: EscPosOptions): Uint8Array {
  const parts: Uint8Array[] = [];
  parts.push(Uint8Array.of(ESC, 0x40)); // ESC @ — تهيئة
  if (opts.beep) parts.push(Uint8Array.of(ESC, 0x42, 3, 5));

  for (let row = 0; row < bmp.height; row += BAND_ROWS) {
    const rows = Math.min(BAND_ROWS, bmp.height - row);
    // GS v 0 m xL xH yL yH — m=0 (حجم عادي)
    parts.push(Uint8Array.of(GS, 0x76, 0x30, 0, bmp.widthBytes & 0xff, bmp.widthBytes >> 8, rows & 0xff, rows >> 8));
    parts.push(bmp.data.subarray(row * bmp.widthBytes, (row + rows) * bmp.widthBytes));
  }

  parts.push(Uint8Array.of(GS, 0x56, 65, 3)); // GS V 65 3 — تغذية 3 أسطر ثم قص كامل

  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}
