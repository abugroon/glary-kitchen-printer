import { load, type Store } from "@tauri-apps/plugin-store";

/** تخزين مفتاح/قيمة محلي (ملف في مجلد بيانات التطبيق) — بديل الكوكيز في القديم. */
let storePromise: Promise<Store> | null = null;

function store(): Promise<Store> {
  return (storePromise ??= load("glary.json", { autoSave: 200 }));
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
  return (await store()).get<T>(key);
}

export async function kvSet(key: string, value: unknown): Promise<void> {
  const s = await store();
  await s.set(key, value);
  await s.save();
}

export async function kvDelete(key: string): Promise<void> {
  const s = await store();
  await s.delete(key);
  await s.save();
}
