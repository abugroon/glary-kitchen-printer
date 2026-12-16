/** شكل البيانات الواردة من Reverb — انظر docs/legacy-contracts.md §5. */

export interface ProductOption {
  ar_text?: string | null;
  en_text?: string | null;
  option_name?: string | null;
}

export interface CatProduct {
  id?: number | string | null;
  ar_name?: string | null;
  en_name?: string | null;
  name?: string | null;
  count?: number | string | null;
  price?: number | string | null;
  product_options?: ProductOption[] | null;
}

export interface CatTicket {
  /** 0 = منتجات غير مصنفة: تُطبع على الطابعات المضبوطة على "لكل الفئات" فقط. */
  cat_id: number | string;
  category?: string | null;
  ar_category?: string | null;
  en_category?: string | null;
  customer_name?: string | null;
  /** "pickUpOrder" | "deliveryOrder" | غير ذلك = محلي */
  order_type?: string | null;
  invoice_no?: number | string | null;
  invoice_date?: string | null;
  products?: CatProduct[] | null;
}

export interface InvoicePayload {
  id: number | string;
  uuid?: string | null;
  type?: string | null;
  invoice_no?: number | string | null;
  total?: number | string | null;
  invoice_date?: string | null;
  /** دقائق بين وقت الطلب ووقت وصوله للسيرفر (طلب حُفظ بلا إنترنت ثم زامنه الكاشير). */
  late_minutes?: number | null;
  customer?: { name?: string | null } | null;
  [key: string]: unknown;
}

export interface InvoiceEvent {
  cats: CatTicket[];
  inv: InvoicePayload;
}
