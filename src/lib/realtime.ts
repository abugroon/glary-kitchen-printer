/**
 * الاستقبال اللحظي عبر Reverb — docs/legacy-contracts.md §3 و§4.
 * الاتصال داخل WebView2 (TLS 1.3 الخاص بـ Chromium)، لا في Rust.
 */
import Echo from "laravel-echo";
import Pusher from "pusher-js";
import type { ConnectionSettings } from "@/config/defaults";
import { ingestEvent, ingestMany } from "@/lib/ingest";
import { log } from "@/lib/log";
import { useRealtimeStore } from "@/stores/realtime";
import type { Session } from "@/stores/auth";
import { t } from "@/lib/i18n";

type AnyEcho = InstanceType<typeof Echo<"reverb">>;

interface PusherConnection {
  state: string;
  bind(event: string, cb: (data: never) => void): void;
}
interface PusherClient {
  connection: PusherConnection;
  connect(): void;
}

let echo: AnyEcho | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let onlineHandler: (() => void) | null = null;

const RETRY_MS = 15_000;

export function channelNames(session: Session, forCurrentUserOnly: boolean) {
  // نفس منطق MainApp.vue: اللاحقة -{employee} تُضاف للقناة ولحدث الفاتورة معاً.
  const extra = forCurrentUserOnly ? `-${session.employeeId}` : "";
  return {
    channel: `local-invoice-${session.siteId}-${session.storeId}${extra}`,
    single: `.load-invoice-${session.storeId}${extra}`,
    multiple: `.multiple-invoices-${session.siteId}`,
  };
}

/** وصف خطأ بروتوكول Pusher/Reverb (4000–4099 لا يُعاد الاتصال معها تلقائياً). */
export function describePusherError(code: number | undefined, message?: string): string {
  switch (code) {
    case 4001:
      return t("خطأ 4001: مفتاح التطبيق (Reverb App Key) غير معروف لدى السيرفر. صحّح المفتاح من الإعدادات المتقدمة.");
    case 4009:
      return t("خطأ 4009: الاتصال غير مصرّح به.");
    case 4100:
      return t("خطأ 4100: السيرفر تجاوز الحد الأقصى للاتصالات.");
    default:
      return code ? t("خطأ {0}{1}", code, message ? `: ${message}` : "") : (message ?? t("خطأ في الاتصال اللحظي"));
  }
}

function client(): PusherClient | null {
  return (echo?.connector as unknown as { pusher?: PusherClient } | undefined)?.pusher ?? null;
}

function scheduleRetry() {
  if (retryTimer || !echo) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    const c = client();
    if (c && c.connection.state !== "connected" && c.connection.state !== "connecting") {
      log.info("realtime: manual reconnect");
      c.connect();
    }
  }, RETRY_MS);
}

export function connectRealtime(conn: ConnectionSettings, session: Session, forCurrentUserOnly: boolean) {
  disconnectRealtime();
  const rt = useRealtimeStore();
  const names = channelNames(session, forCurrentUserOnly);
  rt.channel = names.channel;
  rt.events = [names.single, names.multiple];
  rt.error = "";

  if (!conn.reverbKey.trim()) {
    rt.state = "disconnected";
    rt.error = t("لم يُضبط مفتاح Reverb. أدخله من الإعدادات ← الإعدادات المتقدمة.");
    log.warn("realtime: reverb key is empty");
    return;
  }

  rt.state = "connecting";
  const tls = conn.reverbScheme === "https";
  echo = new Echo({
    broadcaster: "reverb",
    Pusher,
    key: conn.reverbKey.trim(),
    wsHost: conn.reverbHost.trim(),
    wsPort: conn.reverbPort,
    wssPort: conn.reverbPort,
    forceTLS: tls,
    enabledTransports: ["ws", "wss"],
  });

  const c = client();
  if (c) {
    c.connection.bind("state_change", ((s: { previous: string; current: string }) => {
      log.info(`realtime: ${s.previous} -> ${s.current}`);
      if (s.current === "connected") {
        rt.state = "connected";
        rt.error = "";
      } else if (s.current === "connecting" || s.current === "unavailable") {
        // pusher-js يعيد المحاولة بنفسه في هاتين الحالتين.
        rt.state = "connecting";
      } else {
        // disconnected / failed: لا يعيد المحاولة بنفسه (مثلاً بعد خطأ 40xx) — نعيدها نحن.
        rt.state = "disconnected";
        scheduleRetry();
      }
    }) as (d: never) => void);

    c.connection.bind("error", ((err: { error?: { data?: { code?: number; message?: string } }; data?: { code?: number; message?: string } }) => {
      const data = err?.error?.data ?? err?.data;
      if (data?.code) {
        rt.error = describePusherError(data.code, data.message);
        log.error(`realtime: ${rt.error}`);
      } else {
        log.warn(`realtime: socket error ${JSON.stringify(err ?? {})}`);
      }
    }) as (d: never) => void);
  }

  const channel = echo.channel(names.channel); // قناة public — بلا auth
  channel.listen(names.single, (event: unknown) => {
    rt.lastEventAt = new Date();
    rt.received++;
    void ingestEvent(event);
  });
  channel.listen(names.multiple, (event: unknown) => {
    rt.lastEventAt = new Date();
    rt.received++;
    void ingestMany(event);
  });
  log.info(`realtime: subscribing ${names.channel} [${names.single}, ${names.multiple}] @ ${conn.reverbHost}:${conn.reverbPort}`);

  // عند عودة الشبكة نعيد الاتصال فوراً بدل انتظار مؤقّت pusher-js.
  onlineHandler = () => {
    const pc = client();
    if (pc && pc.connection.state !== "connected") pc.connect();
  };
  window.addEventListener("online", onlineHandler);
}

export function disconnectRealtime() {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  if (onlineHandler) window.removeEventListener("online", onlineHandler);
  onlineHandler = null;
  if (echo) {
    try {
      echo.disconnect();
    } catch {
      /* لا شيء */
    }
    echo = null;
  }
  const rt = useRealtimeStore();
  rt.state = "disconnected";
}
