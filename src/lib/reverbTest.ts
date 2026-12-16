import type { ConnectionSettings } from "@/config/defaults";
import { describePusherError } from "./realtime";
import { t } from "@/lib/i18n";

export interface ReverbTestResult {
  ok: boolean;
  message: string;
}

/**
 * اختبار اتصال Reverb. النجاح = وصول pusher:connection_established
 * (فتح الـ WebSocket / رد 101 وحده لا يكفي: مفتاح خاطئ يفتح ثم يرسل خطأ 4001).
 */
export function testReverb(conn: ConnectionSettings, timeoutMs = 10_000): Promise<ReverbTestResult> {
  return new Promise((resolve) => {
    const key = conn.reverbKey.trim();
    if (!key) return resolve({ ok: false, message: t("مفتاح Reverb فارغ.") });
    const scheme = conn.reverbScheme === "https" ? "wss" : "ws";
    const url = `${scheme}://${conn.reverbHost.trim()}:${conn.reverbPort}/app/${encodeURIComponent(key)}?protocol=7&client=js&version=8.4.0&flash=false`;

    let ws: WebSocket;
    let opened = false;
    let done = false;
    const finish = (r: ReverbTestResult) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        ws?.close();
      } catch {
        /* لا شيء */
      }
      resolve(r);
    };
    const timer = setTimeout(
      () =>
        finish({
          ok: false,
          message: opened
            ? t("فُتح الاتصال لكن السيرفر لم يرسل pusher:connection_established خلال المهلة.")
            : t("انتهت المهلة دون فتح الاتصال. تحقق من الـ host والمنفذ والإنترنت."),
        }),
      timeoutMs,
    );

    try {
      ws = new WebSocket(url);
    } catch (e) {
      return finish({ ok: false, message: t("عنوان غير صالح: {0}", String(e)) });
    }
    ws.onopen = () => (opened = true);
    ws.onmessage = (m) => {
      try {
        const msg = JSON.parse(String(m.data)) as { event?: string; data?: unknown };
        const data = typeof msg.data === "string" ? JSON.parse(msg.data) : msg.data;
        if (msg.event === "pusher:connection_established") {
          finish({ ok: true, message: t("تم الاتصال بنجاح (pusher:connection_established).") });
        } else if (msg.event === "pusher:error") {
          const d = (data ?? {}) as { code?: number; message?: string };
          finish({ ok: false, message: describePusherError(d.code, d.message) });
        }
      } catch {
        /* رسالة غير JSON — نتجاهلها */
      }
    };
    ws.onerror = () => {
      if (!opened) finish({ ok: false, message: t("تعذّر فتح الاتصال. تحقق من الـ host والمنفذ والـ scheme ومن الإنترنت.") });
    };
    ws.onclose = (e) => {
      if (e.code >= 4000) finish({ ok: false, message: describePusherError(e.code, e.reason) });
      else finish({ ok: false, message: t("أُغلق الاتصال قبل اكتماله (code {0}).", e.code) });
    };
  });
}
