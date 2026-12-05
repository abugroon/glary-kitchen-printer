import { defineStore } from "pinia";
import * as api from "@/lib/api";
import { kvDelete, kvGet, kvSet } from "@/lib/kv";
import { errorMessage, log } from "@/lib/log";
import { useSettingsStore } from "./settings";

export interface Session {
  token: string;
  siteId: number;
  storeId: number;
  employeeId: number;
  user: { name: string; email: string };
  store: Record<string, unknown> | null;
}

export const useAuthStore = defineStore("auth", {
  state: () => ({
    session: null as Session | null,
    /** رسالة تُعرض في شاشة الدخول (مثل "انتهت الجلسة"). */
    notice: "",
    loaded: false,
  }),
  getters: {
    isLoggedIn: (s) => s.session !== null,
    storeName: (s) => String(s.session?.store?.ar_name ?? s.session?.store?.name ?? ""),
  },
  actions: {
    async load() {
      this.session = (await kvGet<Session>("session")) ?? null;
      this.loaded = true;
    },
    /** يرمي ApiError برسالة عربية واضحة عند الفشل. */
    async login(email: string, password: string) {
      const apiUrl = useSettingsStore().connection.apiUrl;
      const res = await api.login(apiUrl, email, password);
      let store: Record<string, unknown> | null = null;
      try {
        store = await api.fetchStore(apiUrl, res.user.store_id, res.access_token);
      } catch (e) {
        // بيانات الفرع اختيارية (كما في القديم) — لا تُفشل الدخول.
        log.warn(`fetch store failed: ${errorMessage(e)}`);
      }
      this.session = {
        token: res.access_token,
        siteId: Number(res.user.site_id),
        storeId: Number(res.user.store_id),
        employeeId: Number(res.user.id),
        user: { name: res.user.name ?? "", email: res.user.email ?? email },
        store,
      };
      this.notice = "";
      await kvSet("session", this.session);
      log.info(`login ok: site=${this.session.siteId} store=${this.session.storeId} employee=${this.session.employeeId}`);
    },
    async logout(notice = "") {
      if (!this.session && !notice) return;
      this.session = null;
      this.notice = notice;
      await kvDelete("session");
      log.info(`logout${notice ? `: ${notice}` : ""}`);
    },
  },
});
