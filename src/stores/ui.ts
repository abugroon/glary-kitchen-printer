import { getCurrentWindow } from "@tauri-apps/api/window";
import { defineStore } from "pinia";
import { locale, type Locale } from "@/lib/i18n";
import { kvGet, kvSet } from "@/lib/kv";
import { errorMessage, log } from "@/lib/log";
import { setNativeLocale } from "@/lib/printing/native";

export type Theme = "light" | "dark" | "system";

const systemDark = window.matchMedia("(prefers-color-scheme: dark)");

function applyLocale() {
  document.documentElement.lang = locale.value;
  document.documentElement.dir = locale.value === "ar" ? "rtl" : "ltr";
  setNativeLocale(locale.value).catch((e) => log.warn(`set native locale failed: ${errorMessage(e)}`));
}

/** لغة الواجهة ومظهرها. مستقلة عن إعدادات التذكرة لأنها تُحفظ فور تغييرها. */
export const useUiStore = defineStore("ui", {
  state: () => ({ theme: "light" as Theme }),
  actions: {
    async load() {
      try {
        const saved = await kvGet<{ locale?: Locale; theme?: Theme }>("ui");
        if (saved?.locale === "en") locale.value = "en";
        if (saved?.theme === "dark" || saved?.theme === "system") this.theme = saved.theme;
      } catch (e) {
        log.error(`ui settings load failed: ${errorMessage(e)}`);
      }
      applyLocale();
      this.applyTheme();
      systemDark.addEventListener("change", () => this.paint());
    },
    async setLocale(value: Locale) {
      locale.value = value;
      applyLocale();
      await this.persist();
    },
    async setTheme(value: Theme) {
      this.theme = value;
      this.applyTheme();
      await this.persist();
    },
    persist() {
      return kvSet("ui", { locale: locale.value, theme: this.theme });
    },
    applyTheme() {
      this.paint();
      // شريط عنوان النافذة نفسه. null = حسب ويندوز.
      getCurrentWindow()
        .setTheme(this.theme === "system" ? null : this.theme)
        .catch((e) => log.warn(`set window theme failed: ${errorMessage(e)}`));
    },
    paint() {
      const dark = this.theme === "dark" || (this.theme === "system" && systemDark.matches);
      document.documentElement.dataset.theme = dark ? "dark" : "light";
    },
  },
});
