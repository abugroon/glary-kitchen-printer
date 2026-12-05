import { defineStore } from "pinia";
import { fetchCategories } from "@/lib/api";
import { listCategories, listPrinters, replaceCategories, type Category, type Printer } from "@/lib/db";
import { errorMessage, log } from "@/lib/log";
import { printerStatus } from "@/lib/printing/native";
import { isPrinterBusy, wakePrinter } from "@/lib/printing/queue";
import { useAuthStore } from "./auth";
import { useSettingsStore } from "./settings";

export type PrinterHealth = "unknown" | "online" | "offline" | "paper_out" | "cover_open" | "error";

export interface PrinterHealthInfo {
  health: PrinterHealth;
  message: string;
  checkedAt: Date;
}

export const usePrintersStore = defineStore("printers", {
  state: () => ({
    printers: [] as Printer[],
    categories: [] as Category[],
    health: {} as Record<number, PrinterHealthInfo>,
    categoriesSyncedAt: null as Date | null,
    categoriesError: "",
    syncing: false,
  }),
  actions: {
    async reload() {
      [this.printers, this.categories] = await Promise.all([listPrinters(), listCategories()]);
    },

    /** مزامنة الفئات من الـ API (عند الدخول، كل ساعة، ويدوياً). */
    async syncCategories(): Promise<boolean> {
      const session = useAuthStore().session;
      if (!session || this.syncing) return false;
      this.syncing = true;
      try {
        const cats = await fetchCategories(useSettingsStore().connection.apiUrl, session.token);
        await replaceCategories(cats);
        this.categories = await listCategories();
        this.categoriesSyncedAt = new Date();
        this.categoriesError = "";
        log.info(`categories synced: ${cats.length}`);
        return true;
      } catch (e) {
        this.categoriesError = errorMessage(e);
        log.error(`categories sync failed: ${this.categoriesError}`);
        return false;
      } finally {
        this.syncing = false;
      }
    },

    async checkPrinter(p: Printer) {
      // الطابعة تقبل اتصالاً واحداً غالباً: لا نفحص أثناء الطباعة.
      if (isPrinterBusy(p.id)) return;
      const before = this.health[p.id]?.health;
      const st = await printerStatus(p.ip, p.port);
      let health: PrinterHealth = "online";
      if (!st.reachable) health = "offline";
      else if (st.paper_out) health = "paper_out";
      else if (st.cover_open) health = "cover_open";
      else if (st.error) health = "error";
      this.health[p.id] = { health, message: st.message ?? "", checkedAt: new Date() };
      if (before !== health) log.info(`printer ${p.name} (${p.ip}) status: ${before ?? "?"} -> ${health}`);
      // عادت الطابعة للعمل: نعيد محاولة تذاكرها الفاشلة فوراً بدل انتظار الـ backoff.
      if (health === "online" && before && before !== "online" && before !== "unknown") wakePrinter(p.id);
    },

    async checkAll() {
      await Promise.all(this.printers.map((p) => this.checkPrinter(p).catch(() => undefined)));
    },
  },
});
