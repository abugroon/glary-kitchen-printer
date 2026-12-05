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

export interface ScanResult {
  base: string;
  found: string[];
}

export function scanPrinters(base: string | null, port: number): Promise<ScanResult> {
  return invoke("scan_printers", { base, port });
}

export function openLogDir(): Promise<string> {
  return invoke("open_log_dir");
}

export function quitApp(): Promise<void> {
  return invoke("quit_app");
}
