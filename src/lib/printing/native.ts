import { invoke } from "@tauri-apps/api/core";

/** أغلفة أوامر Rust في src-tauri/src/printer.rs. */

export function printRaw(ip: string, port: number, bytes: Uint8Array): Promise<void> {
  return invoke("print_raw", { ip, port, bytes: Array.from(bytes) });
}

export interface NativePrinterStatus {
  reachable: boolean;
  responded: boolean;
  paper_out: boolean;
  cover_open: boolean;
  error: boolean;
  message: string | null;
}

export function printerStatus(ip: string, port: number): Promise<NativePrinterStatus> {
  return invoke("printer_status", { ip, port });
}

export interface LocalNetwork {
  name: string;
  /** عنوان هذا الجهاز في الشبكة. */
  ip: string;
  /** بداية الشبكة، مثل "192.168.1". */
  base: string;
}

export function localNetworks(): Promise<LocalNetwork[]> {
  return invoke("local_networks");
}

export interface ScanResult {
  bases: string[];
  found: string[];
}

export function scanPrinters(bases: string[], port: number): Promise<ScanResult> {
  return invoke("scan_printers", { bases, port });
}

export function openLogDir(): Promise<string> {
  return invoke("open_log_dir");
}

/** لغة رسائل Rust وقائمة الأيقونة بجانب الساعة. */
export function setNativeLocale(locale: string): Promise<void> {
  return invoke("set_locale", { locale });
}

export function quitApp(): Promise<void> {
  return invoke("quit_app");
}
