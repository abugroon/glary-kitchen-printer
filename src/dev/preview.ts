/**
 * أداة تطوير: ترسم التذكرة في المتصفح العادي (بلا Tauri) للفحص البصري.
 * شغّل `npm run dev` ثم افتح http://localhost:1420/dev-preview.html
 */
import { DEFAULT_TICKET } from "@/config/defaults";
import { sampleEvent } from "@/config/sampleEvent";
import { monoToCanvas, toMonoBitmap } from "@/lib/ticket/bitmap";
import { renderCategoryTicket } from "@/lib/ticket/draw";
import { renderTestTicket } from "@/lib/ticket/testTicket";
import "@/styles/fonts.css";

function show(title: string, canvas: HTMLCanvasElement) {
  const fig = document.createElement("figure");
  const cap = document.createElement("figcaption");
  cap.textContent = `${title} — ${canvas.width}×${canvas.height}`;
  fig.append(cap, canvas);
  document.body.append(fig);
}

async function main() {
  const event = sampleEvent(1);
  const wide = await renderCategoryTicket({ cats: event.cats, widthPx: 576, settings: DEFAULT_TICKET, merged: false });
  show("80mm threshold", monoToCanvas(toMonoBitmap(wide, "threshold")));
  show("80mm dither", monoToCanvas(toMonoBitmap(wide, "dither")));
  const narrow = await renderCategoryTicket({
    cats: event.cats,
    widthPx: 384,
    settings: { ...DEFAULT_TICKET, showPrice: true },
    merged: false,
  });
  show("58mm threshold + price", monoToCanvas(toMonoBitmap(narrow, "threshold")));
  show("test page 80mm", monoToCanvas(toMonoBitmap(await renderTestTicket("طابعة المطبخ", "192.168.1.50", 576), "threshold")));
  document.title = "ready";
}

main().catch((e) => {
  document.body.append(String(e?.stack ?? e));
});
