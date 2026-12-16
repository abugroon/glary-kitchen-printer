import { t } from "@/lib/i18n";

/** تحويل Canvas إلى صورة 1-bit (أبيض/أسود) جاهزة لـ ESC/POS. */

export type BitmapMode = "threshold" | "dither";

export interface MonoBitmap {
  width: number;
  height: number;
  /** صفوف متتالية، كل صف widthBytes بايت، MSB = أقصى اليسار، 1 = أسود. */
  data: Uint8Array;
  widthBytes: number;
}

/** عتبة أعلى قليلاً من المنتصف: تُبقي حواف الحروف العربية الرفيعة سوداء. */
const THRESHOLD = 160;

function luminance(src: Uint8ClampedArray, count: number): Float32Array {
  const lum = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const a = src[i * 4 + 3] / 255;
    const y = 0.299 * src[i * 4] + 0.587 * src[i * 4 + 1] + 0.114 * src[i * 4 + 2];
    lum[i] = y * a + 255 * (1 - a); // الشفاف = أبيض
  }
  return lum;
}

export function toMonoBitmap(canvas: HTMLCanvasElement, mode: BitmapMode): MonoBitmap {
  const { width, height } = canvas;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error(t("تعذّر قراءة الصورة من Canvas"));
  const lum = luminance(ctx.getImageData(0, 0, width, height).data, width * height);
  const widthBytes = Math.ceil(width / 8);
  const data = new Uint8Array(widthBytes * height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const black = mode === "dither" ? lum[i] < 128 : lum[i] < THRESHOLD;
      if (black) data[y * widthBytes + (x >> 3)] |= 0x80 >> (x & 7);
      if (mode === "dither") {
        // Floyd–Steinberg
        const err = lum[i] - (black ? 0 : 255);
        if (x + 1 < width) lum[i + 1] += (err * 7) / 16;
        if (y + 1 < height) {
          if (x > 0) lum[i + width - 1] += (err * 3) / 16;
          lum[i + width] += (err * 5) / 16;
          if (x + 1 < width) lum[i + width + 1] += err / 16;
        }
      }
    }
  }
  return { width, height, data, widthBytes };
}

/** للمعاينة على الشاشة: يرسم الصورة 1-bit كما ستخرج من الطابعة. */
export function monoToCanvas(bmp: MonoBitmap): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(bmp.width, bmp.height);
  for (let y = 0; y < bmp.height; y++) {
    for (let x = 0; x < bmp.width; x++) {
      const black = bmp.data[y * bmp.widthBytes + (x >> 3)] & (0x80 >> (x & 7));
      const o = (y * bmp.width + x) * 4;
      img.data[o] = img.data[o + 1] = img.data[o + 2] = black ? 0 : 255;
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}
