import { relaunch } from "@tauri-apps/plugin-process";
import { check } from "@tauri-apps/plugin-updater";
import { select } from "@/lib/db";
import { errorMessage, log } from "@/lib/log";

export interface UpdateCheckResult {
  ok: boolean;
  message: string;
}

async function queueIsIdle(): Promise<boolean> {
  const [row] = await select<{ n: number }>("SELECT COUNT(*) AS n FROM print_jobs WHERE status IN ('pending', 'printing')");
  return !row || row.n === 0;
}

/**
 * يتحقق من وجود تحديث ويثبّته. الإعدادات (endpoint + pubkey) في src-tauri/tauri.conf.json.
 * التثبيت يُؤجَّل إن كانت هناك تذاكر قيد الطباعة.
 */
export async function checkForUpdate(): Promise<UpdateCheckResult> {
  try {
    const update = await check();
    if (!update) return { ok: true, message: "أنت على أحدث إصدار." };
    if (!(await queueIsIdle())) {
      return { ok: true, message: `يوجد إصدار ${update.version}؛ سيُثبَّت بعد انتهاء الطباعة الجارية.` };
    }
    log.info(`updater: installing ${update.version}`);
    await update.downloadAndInstall();
    await relaunch();
    return { ok: true, message: `جارٍ تثبيت الإصدار ${update.version}…` };
  } catch (e) {
    const message = errorMessage(e);
    log.warn(`updater: ${message}`);
    return { ok: false, message: `تعذّر التحقق من التحديثات: ${message}` };
  }
}
