/** دورة حياة الجلسة: ما يبدأ بعد الدخول ويتوقف عند الخروج. */
import { ensureJobs, pruneOld } from "@/lib/ingest";
import { errorMessage, log } from "@/lib/log";
import { startQueue, stopQueue } from "@/lib/printing/queue";
import { connectRealtime, disconnectRealtime } from "@/lib/realtime";
import { checkForUpdate } from "@/lib/updater";
import { useAuthStore } from "@/stores/auth";
import { usePrintersStore } from "@/stores/printers";
import { useSettingsStore } from "@/stores/settings";

const CATEGORY_SYNC_MS = 60 * 60 * 1000; // كل ساعة
const STATUS_POLL_MS = 60 * 1000; // كل دقيقة
const UPDATE_CHECK_MS = 6 * 60 * 60 * 1000;

let timers: Array<ReturnType<typeof setInterval>> = [];
let running = false;

export function restartRealtime() {
  const session = useAuthStore().session;
  if (!session) return;
  const settings = useSettingsStore();
  connectRealtime(settings.connection, session, settings.ticket.forCurrentUserOnly);
}

export async function startSession() {
  if (running || !useAuthStore().session) return;
  running = true;
  const printers = usePrintersStore();
  try {
    await printers.reload();
    await pruneOld();
    await startQueue();
    await ensureJobs();
  } catch (e) {
    log.error(`startSession: ${errorMessage(e)}`);
  }
  restartRealtime();
  void printers.syncCategories();
  void printers.checkAll();
  timers = [
    setInterval(() => void printers.syncCategories(), CATEGORY_SYNC_MS),
    setInterval(() => void printers.checkAll(), STATUS_POLL_MS),
    setInterval(() => void checkForUpdate(), UPDATE_CHECK_MS),
  ];
  setTimeout(() => running && void checkForUpdate(), 30_000);
}

export function stopSession() {
  running = false;
  timers.forEach(clearInterval);
  timers = [];
  disconnectRealtime();
  stopQueue();
}
