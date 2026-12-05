/** ناقل أحداث بسيط داخل الواجهة. */
type Handler = () => void;
const handlers = new Map<string, Set<Handler>>();

export function on(event: string, handler: Handler): () => void {
  if (!handlers.has(event)) handlers.set(event, new Set());
  handlers.get(event)!.add(handler);
  return () => handlers.get(event)?.delete(handler);
}

export function emit(event: string) {
  handlers.get(event)?.forEach((h) => h());
}

export const INVOICES_CHANGED = "invoices-changed";
