import { defineStore } from "pinia";
import { DEFAULT_CONNECTION, DEFAULT_TICKET, type ConnectionSettings, type TicketSettings } from "@/config/defaults";
import type { BitmapMode } from "@/lib/ticket/bitmap";
import { kvGet, kvSet } from "@/lib/kv";

interface Persisted {
  connection?: Partial<ConnectionSettings>;
  ticket?: Partial<TicketSettings>;
  bitmapMode?: BitmapMode;
  copyPrinterId?: number | null;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

export const useSettingsStore = defineStore("settings", {
  state: () => ({
    connection: clone(DEFAULT_CONNECTION),
    ticket: clone(DEFAULT_TICKET),
    /** طريقة تحويل الصورة إلى 1-bit. العتبة أوضح للنص؛ dithering للصور الرمادية. */
    bitmapMode: "threshold" as BitmapMode,
    /** طابعة تستقبل نسخة مجمّعة (كل الفئات في تذكرة واحدة) من كل طلب. null = معطّل. */
    copyPrinterId: null as number | null,
    loaded: false,
  }),
  actions: {
    async load() {
      const saved = (await kvGet<Persisted>("settings")) ?? {};
      this.connection = { ...clone(DEFAULT_CONNECTION), ...saved.connection };
      // مفتاح محفوظ فارغ (من نسخة سابقة) لا يلغي المفتاح الثابت.
      if (!this.connection.reverbKey.trim()) this.connection.reverbKey = DEFAULT_CONNECTION.reverbKey;
      this.ticket = {
        ...clone(DEFAULT_TICKET),
        ...saved.ticket,
        fontSizes: { ...DEFAULT_TICKET.fontSizes, ...saved.ticket?.fontSizes },
      };
      this.bitmapMode = saved.bitmapMode === "dither" ? "dither" : "threshold";
      this.copyPrinterId = typeof saved.copyPrinterId === "number" ? saved.copyPrinterId : null;
      this.loaded = true;
    },
    async save() {
      await kvSet("settings", {
        connection: clone(this.connection),
        ticket: clone(this.ticket),
        bitmapMode: this.bitmapMode,
        copyPrinterId: this.copyPrinterId,
      } satisfies Persisted);
    },
    resetConnection() {
      this.connection = clone(DEFAULT_CONNECTION);
    },
    resetFontSizes() {
      this.ticket.fontSizes = { ...DEFAULT_TICKET.fontSizes };
    },
  },
});
