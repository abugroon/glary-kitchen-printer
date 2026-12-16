import { fetch } from "@tauri-apps/plugin-http";
import { t } from "@/lib/i18n";

/**
 * طلبات الـ API الرئيسي (docs/legacy-contracts.md §1 و§2).
 * تمر عبر tauri-plugin-http لتفادي CORS داخل WebView.
 */

const REQUEST_TIMEOUT_MS = 20_000;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

let unauthorizedHandler: (() => void) | null = null;

/** يُستدعى عند أي 401 من طلب موثَّق (انتهاء الجلسة). */
export function onUnauthorized(handler: () => void) {
  unauthorizedHandler = handler;
}

function normalizeBase(apiUrl: string): string {
  return apiUrl.trim().replace(/\/+$/, "");
}

/** الرسالة من message ثم error ثم أول قيمة في errors{} ثم الافتراضية. */
export function extractMessage(data: unknown, fallback: string): string {
  if (data && typeof data === "object") {
    const d = data as Record<string, unknown>;
    if (typeof d.message === "string" && d.message.trim()) return d.message;
    if (typeof d.error === "string" && d.error.trim()) return d.error;
    if (d.errors && typeof d.errors === "object") {
      const first = Object.values(d.errors as Record<string, unknown>)[0];
      const value = Array.isArray(first) ? first[0] : first;
      if (typeof value === "string" && value.trim()) return value;
    }
  }
  return fallback;
}

interface RawResponse {
  status: number;
  ok: boolean;
  data: unknown;
}

async function request(url: string, init: RequestInit): Promise<RawResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal, connectTimeout: REQUEST_TIMEOUT_MS });
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null; // رد ليس JSON (صفحة خطأ HTML مثلاً)
    }
    return { status: res.status, ok: res.ok, data };
  } catch (e) {
    if (controller.signal.aborted) {
      throw new ApiError(t("انتهت مهلة الاتصال بالخادم. حاول مرة أخرى."), 0);
    }
    throw new ApiError(t("تعذّر الاتصال بالخادم. تحقق من الإنترنت ومن رابط الـ API. ({0})", String(e)), 0);
  } finally {
    clearTimeout(timer);
  }
}

export interface LoginUser {
  id: number;
  site_id: number;
  store_id: number;
  name?: string;
  email?: string;
}

export interface LoginResult {
  access_token: string;
  user: LoginUser;
}

export async function login(apiUrl: string, email: string, password: string): Promise<LoginResult> {
  const res = await request(`${normalizeBase(apiUrl)}/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const data = res.data as Partial<LoginResult> | null;
  if (!res.ok || !data || typeof data.access_token !== "string" || !data.access_token) {
    const fallback =
      res.status === 401 || res.status === 422
        ? t("البريد الإلكتروني أو كلمة المرور غير صحيحة.")
        : res.status >= 500
          ? t("الخادم غير متاح حالياً. حاول لاحقاً.")
          : t("تعذّر تسجيل الدخول.");
    throw new ApiError(extractMessage(res.data, fallback), res.status);
  }
  const user = data.user;
  if (!user || user.id == null || user.site_id == null || user.store_id == null) {
    throw new ApiError(t("رد الخادم ناقص: بيانات المستخدم (id / site_id / store_id) غير موجودة."), res.status);
  }
  return { access_token: data.access_token, user };
}

async function authedGet(apiUrl: string, path: string, token: string): Promise<unknown> {
  const res = await request(`${normalizeBase(apiUrl)}${path}`, {
    method: "GET",
    headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) {
    unauthorizedHandler?.();
    throw new ApiError(t("انتهت الجلسة."), 401);
  }
  if (!res.ok) {
    throw new ApiError(extractMessage(res.data, t("فشل الطلب ({0}).", res.status)), res.status);
  }
  return res.data;
}

/** GET /stores/{id}?token= — كما في القديم. */
export async function fetchStore(apiUrl: string, storeId: number, token: string): Promise<Record<string, unknown> | null> {
  const data = (await authedGet(apiUrl, `/stores/${storeId}?token=${encodeURIComponent(token)}`, token)) as {
    store?: Record<string, unknown>;
  } | null;
  const store = data?.store;
  if (!store || typeof store !== "object") return null;
  // نفس الحقول التي كان القديم يحذفها قبل الحفظ.
  for (const key of ["pos_settings", "accounts", "pos_slides", "updated_at", "deleted_at", "logo", "pos_logo", "cities"]) {
    delete store[key];
  }
  return store;
}

export interface RemoteCategory {
  id: number;
  name: string;
}

/** GET /categories-selection?type=product */
export async function fetchCategories(apiUrl: string, token: string): Promise<RemoteCategory[]> {
  const data = (await authedGet(apiUrl, "/categories-selection?type=product", token)) as {
    categories?: Array<{ id?: unknown; name?: unknown }>;
  } | null;
  if (!data || !Array.isArray(data.categories)) {
    throw new ApiError(t("رد الخادم لا يحتوي قائمة الفئات (categories)."), 200);
  }
  const out: RemoteCategory[] = [];
  for (const c of data.categories) {
    const id = Number(c.id);
    if (Number.isInteger(id)) out.push({ id, name: String(c.name ?? id) });
  }
  return out;
}
