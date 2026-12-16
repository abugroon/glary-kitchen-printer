import { relaunch } from "@tauri-apps/plugin-process";
import { check } from "@tauri-apps/plugin-updater";
import { select } from "@/lib/db";
import { errorMessage, log } from "@/lib/log";
import { t } from "@/lib/i18n";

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
    if (!update) return { ok: true, message: t("أنت على أحدث إصدار.") };
    if (!(await queueIsIdle())) {
      return { ok: true, message: t("يوجد إصدار {0}؛ سيُثبَّت بعد انتهاء الطباعة الجارية.", update.version) };
    }
    log.info(`updater: installing ${update.version}`);
    await update.downloadAndInstall();
    await relaunch();
    return { ok: true, message: t("جارٍ تثبيت الإصدار {0}…", update.version) };
  } catch (e) {
    const message = errorMessage(e);
    log.warn(`updater: ${message}`);
    return { ok: false, message: t("تعذّر التحقق من التحديثات: {0}", message) };
  }
}
