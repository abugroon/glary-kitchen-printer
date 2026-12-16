import { ref } from "vue";
import { en } from "@/locales/en";

export type Locale = "ar" | "en";
export type MessageKey = keyof typeof en;

/** اللغة الحالية. تُغيَّر من useUiStore().setLocale فقط حتى تُحفظ ويتغيّر اتجاه الصفحة. */
export const locale = ref<Locale>("ar");

/** النص بلغة الواجهة. المفتاح هو النص العربي، و{0} و{1}… تُستبدل بالقيم. */
export function t(key: MessageKey, ...params: Array<string | number>): string {
  const text: string = locale.value === "en" ? en[key] : key;
  return params.length ? text.replace(/\{(\d)\}/g, (m, i) => String(params[Number(i)] ?? m)) : text;
}
