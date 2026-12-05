import { createApp } from "vue";
import { createPinia } from "pinia";
import App from "./App.vue";
import { router } from "./router";
import { enable as enableAutostart } from "@tauri-apps/plugin-autostart";
import { onUnauthorized } from "./lib/api";
import { kvGet, kvSet } from "./lib/kv";
import { errorMessage, log } from "./lib/log";
import { startSession, stopSession } from "./lib/session";
import { useAuthStore } from "./stores/auth";
import { useSettingsStore } from "./stores/settings";
import "./styles/fonts.css";
import "./styles/base.css";

async function bootstrap() {
  const app = createApp(App);
  app.use(createPinia());

  window.addEventListener("error", (e) => log.error(`window error: ${e.message}`));
  window.addEventListener("unhandledrejection", (e) => log.error(`unhandled rejection: ${errorMessage(e.reason)}`));
  app.config.errorHandler = (err) => log.error(`vue error: ${errorMessage(err)}`);

  const settings = useSettingsStore();
  const auth = useAuthStore();
  try {
    await settings.load();
    await auth.load();
  } catch (e) {
    log.error(`bootstrap load failed: ${errorMessage(e)}`);
  }

  // أي 401 من أي طلب = خروج تلقائي لشاشة الدخول.
  onUnauthorized(() => {
    if (!auth.session) return;
    stopSession();
    void auth.logout("انتهت الجلسة. سجّل الدخول من جديد.");
    void router.replace({ name: "login" });
  });

  // أول تشغيل للنسخة المثبّتة: تفعيل البدء مع ويندوز (يمكن إيقافه من الإعدادات).
  if (import.meta.env.PROD && !(await kvGet<boolean>("autostartInitialized").catch(() => true))) {
    await enableAutostart().catch((e) => log.warn(`autostart enable failed: ${errorMessage(e)}`));
    await kvSet("autostartInitialized", true).catch(() => undefined);
  }

  app.use(router);
  app.mount("#app");
  if (auth.isLoggedIn) void startSession();
}

void bootstrap();
