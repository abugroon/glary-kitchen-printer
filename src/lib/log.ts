import { error as logError, info as logInfo, warn as logWarn } from "@tauri-apps/plugin-log";

/** سجل محلي (ملف في مجلد السجلات). لا يرمي أخطاء أبداً. */
function write(fn: (m: string) => Promise<void>, fallback: (...a: unknown[]) => void, msg: string) {
  fn(msg).catch(() => fallback(msg));
}

export const log = {
  info: (msg: string) => write(logInfo, console.info, msg),
  warn: (msg: string) => write(logWarn, console.warn, msg),
  error: (msg: string) => write(logError, console.error, msg),
};

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  try {
    return JSON.stringify(e);
  } catch {
    return String(e);
  }
}
