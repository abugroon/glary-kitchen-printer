import type { InvoiceEvent } from "@/types/payload";

/** فاتورة تجريبية للمعاينة ولزر "فاتورة تجريبية" — بنفس شكل docs/samples. */
export function sampleEvent(catId: number | string = 0, catName = "المشويات"): InvoiceEvent {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  const no = Math.floor(1000 + Math.random() * 9000);
  return {
    cats: [
      {
        category: catName,
        ar_category: catName,
        en_category: null,
        cat_id: catId,
        customer_name: "عميل تجريبي",
        order_type: "pickUpOrder",
        invoice_no: no,
        invoice_date: date,
        products: [
          {
            id: 1,
            ar_name: "شاورما دجاج عربي",
            en_name: "Chicken Shawarma",
            count: 2,
            price: 18,
            product_options: [
              { option_name: "الإضافات", ar_text: "بدون بصل\nزيادة ثوم", en_text: null },
              { option_name: "حجم", ar_text: "كبير", en_text: null },
            ],
          },
          { id: 2, ar_name: "كباب لحم مع أرز بخاري", en_name: null, count: 1, price: 32.5, product_options: null },
        ],
      },
    ],
    inv: {
      id: no,
      uuid: `sample-${now.getTime()}`,
      type: "invoice",
      invoice_no: no,
      total: "68.50",
      invoice_date: date,
      customer: { name: "عميل تجريبي" },
    },
  };
}
