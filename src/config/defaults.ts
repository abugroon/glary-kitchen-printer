/**
 * القيم الافتراضية للإعدادات. المصدر: docs/legacy-contracts.md
 * كلها قابلة للتغيير من صفحة الإعدادات؛ ومتغيرات VITE_DEFAULT_* تغيّرها وقت البناء.
 */
const env = import.meta.env;

export interface ConnectionSettings {
  apiUrl: string;
  reverbHost: string;
  reverbPort: number;
  reverbScheme: "https" | "http";
  /** مفتاح تطبيق Reverb (ثابت). يمكن تغييره من الإعدادات المتقدمة عند الحاجة. */
  reverbKey: string;
}

export interface TicketSettings {
  /** تذكرة واحدة تجمع كل الفئات وتُرسل لكل الطابعات (onCat في القديم). */
  onCat: boolean;
  showOrderType: boolean;
  showPrice: boolean;
  /** كم رقماً يُطبع من آخر رقم الطلب. 0 = الرقم كاملاً. */
  orderDigits: number;
  /** الاشتراك في قناة الموظف الحالي فقط (forCurrentUserOnly في القديم). */
  forCurrentUserOnly: boolean;
  /** أحجام الخطوط بالبكسل على قالب 400px (styleSettings في القديم). */
  fontSizes: {
    order: number;
    category: number;
    customer: number;
    orderType: number;
    /** عرض صورة نوع الطلب (الكيس / الطاولة) وارتفاعها. */
    orderIcon: number;
    product: number;
    /** خيارات المنتج (الإضافات). */
    options: number;
    /** أرقام الكمية والسعر. */
    numbers: number;
  };
}

export const DEFAULT_CONNECTION: ConnectionSettings = {
  apiUrl: env.VITE_DEFAULT_API_URL || "https://a.glary.sa/api",
  reverbHost: env.VITE_DEFAULT_REVERB_HOST || "sokiets.glary.sa",
  reverbPort: Number(env.VITE_DEFAULT_REVERB_PORT || 443),
  reverbScheme: env.VITE_DEFAULT_REVERB_SCHEME === "http" ? "http" : "https",
  // تم التحقق منه مقابل sokiets.glary.sa: يعيد pusher:connection_established.
  reverbKey: env.VITE_DEFAULT_REVERB_KEY || "09bb5338f9cc114dd69a",
};

export const DEFAULT_TICKET: TicketSettings = {
  onCat: false,
  showOrderType: true,
  showPrice: false,
  orderDigits: 0,
  forCurrentUserOnly: false,
  fontSizes: { order: 70, category: 30, customer: 25, orderType: 30, orderIcon: 100, product: 20, options: 20, numbers: 30 },
};

export const DEFAULT_LATE_MINUTES = 30;

/** عرض الورق بالنقاط (dots) حسب نوع الورق. */
export const PAPER_WIDTH_PX = { 80: 576, 58: 384 } as const;
export type PaperWidth = keyof typeof PAPER_WIDTH_PX;

export const PRINTER_PORT = 9100;
