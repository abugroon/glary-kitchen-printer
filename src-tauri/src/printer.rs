//! أوامر الطابعات الشبكية (TCP خام على المنفذ 9100).

use crate::i18n::tr;
use serde::Serialize;
use std::io::{ErrorKind, Read, Write};
use std::net::{IpAddr, Ipv4Addr, Shutdown, SocketAddr, TcpStream};
use std::time::Duration;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(3);
const WRITE_TIMEOUT: Duration = Duration::from_secs(15);
const STATUS_READ_TIMEOUT: Duration = Duration::from_millis(1200);
const SCAN_TIMEOUT: Duration = Duration::from_millis(700);

fn parse_addr(ip: &str, port: u16) -> Result<SocketAddr, String> {
    let ip: IpAddr = ip
        .trim()
        .parse()
        .map_err(|_| format!("{}: {ip}", tr("عنوان IP غير صالح", "Invalid IP address")))?;
    Ok(SocketAddr::new(ip, port))
}

fn describe(err: &std::io::Error, addr: &SocketAddr, stage: &str) -> String {
    let reason = match err.kind() {
        ErrorKind::TimedOut | ErrorKind::WouldBlock => tr(
            "انتهت المهلة — الطابعة مطفأة أو غير موصولة بالشبكة",
            "Timed out — the printer is off or not connected to the network",
        ),
        ErrorKind::ConnectionRefused => tr(
            "الطابعة رفضت الاتصال — تأكد من المنفذ",
            "The printer refused the connection — check the port",
        ),
        ErrorKind::ConnectionReset | ErrorKind::ConnectionAborted | ErrorKind::BrokenPipe => {
            tr("انقطع الاتصال أثناء الإرسال", "The connection dropped while sending")
        }
        ErrorKind::NetworkUnreachable | ErrorKind::HostUnreachable => tr(
            "الشبكة أو الطابعة غير قابلة للوصول",
            "The network or printer is unreachable",
        ),
        _ => tr("خطأ في الشبكة", "Network error"),
    };
    format!("{stage} {addr}: {reason} ({err})")
}

fn connect(addr: &SocketAddr) -> Result<TcpStream, String> {
    let stream = TcpStream::connect_timeout(addr, CONNECT_TIMEOUT)
        .map_err(|e| describe(&e, addr, tr("تعذّر الاتصال بالطابعة", "Could not connect to the printer")))?;
    let _ = stream.set_nodelay(true);
    stream
        .set_write_timeout(Some(WRITE_TIMEOUT))
        .map_err(|e| e.to_string())?;
    Ok(stream)
}

fn print_raw_blocking(ip: String, port: u16, bytes: Vec<u8>) -> Result<(), String> {
    if bytes.is_empty() {
        return Err(tr("لا توجد بيانات للطباعة", "There is nothing to print").into());
    }
    let addr = parse_addr(&ip, port)?;
    let mut stream = connect(&addr)?;
    stream
        .write_all(&bytes)
        .and_then(|_| stream.flush())
        .map_err(|e| describe(&e, &addr, tr("فشل إرسال البيانات إلى", "Could not send the data to")))?;

    // إغلاق مرتّب: ننهي الكتابة وننتظر قليلاً حتى تفرغ الطابعة المخزن،
    // وإلا قد يقطع RST آخر جزء من التذكرة في بعض الطابعات.
    let _ = stream.shutdown(Shutdown::Write);
    let _ = stream.set_read_timeout(Some(Duration::from_millis(400)));
    let mut sink = [0u8; 64];
    let _ = stream.read(&mut sink);
    Ok(())
}

/// يرسل بايتات خام إلى طابعة شبكية. مهلة الاتصال 3 ثوانٍ ومهلة الكتابة 15 ثانية.
#[tauri::command]
pub async fn print_raw(ip: String, port: u16, bytes: Vec<u8>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || print_raw_blocking(ip, port, bytes))
        .await
        .map_err(|e| format!("{}: {e}", tr("خطأ داخلي في مهمة الطباعة", "Internal error in the print job")))?
}

#[derive(Serialize)]
pub struct PrinterStatus {
    /// نجح اتصال TCP.
    reachable: bool,
    /// ردّت الطابعة على DLE EOT (بعض الطابعات لا ترد عبر الشبكة).
    responded: bool,
    paper_out: bool,
    cover_open: bool,
    /// خطأ آخر تبلّغ عنه الطابعة (قاطع، خطأ غير قابل للاسترداد...).
    error: bool,
    message: Option<String>,
}

fn query(stream: &mut TcpStream, n: u8) -> Option<u8> {
    stream.write_all(&[0x10, 0x04, n]).ok()?;
    let mut buf = [0u8; 1];
    match stream.read(&mut buf) {
        Ok(1) => Some(buf[0]),
        _ => None,
    }
}

fn status_blocking(ip: String, port: u16) -> PrinterStatus {
    let mut status = PrinterStatus {
        reachable: false,
        responded: false,
        paper_out: false,
        cover_open: false,
        error: false,
        message: None,
    };
    let addr = match parse_addr(&ip, port) {
        Ok(a) => a,
        Err(e) => {
            status.message = Some(e);
            return status;
        }
    };
    let mut stream = match connect(&addr) {
        Ok(s) => s,
        Err(e) => {
            status.message = Some(e);
            return status;
        }
    };
    status.reachable = true;
    let _ = stream.set_read_timeout(Some(STATUS_READ_TIMEOUT));

    // DLE EOT 2: سبب عدم الجاهزية — bit2 الغطاء مفتوح، bit5 توقف لانتهاء الورق، bit6 خطأ.
    if let Some(b) = query(&mut stream, 2) {
        status.responded = true;
        status.cover_open = b & 0x04 != 0;
        status.paper_out |= b & 0x20 != 0;
        status.error = b & 0x40 != 0;
        // DLE EOT 4: حساس الورق — bit5/bit6 انتهى الورق.
        if let Some(p) = query(&mut stream, 4) {
            status.paper_out |= p & 0x60 == 0x60;
        }
    }
    let _ = stream.shutdown(Shutdown::Both);
    status
}

/// يفحص حالة الطابعة عبر DLE EOT.
#[tauri::command]
pub async fn printer_status(ip: String, port: u16) -> PrinterStatus {
    tauri::async_runtime::spawn_blocking(move || status_blocking(ip, port))
        .await
        .unwrap_or(PrinterStatus {
            reachable: false,
            responded: false,
            paper_out: false,
            cover_open: false,
            error: false,
            message: Some(tr("خطأ داخلي في فحص الحالة", "Internal error while checking the status").into()),
        })
}

#[derive(Serialize)]
pub struct LocalNetwork {
    /// اسم المحوّل كما يظهر في ويندوز، مثل "Wi-Fi".
    name: String,
    /// عنوان هذا الجهاز في الشبكة.
    ip: Ipv4Addr,
    /// بداية الشبكة، مثل "192.168.1".
    base: String,
}

fn format_base(o: [u8; 3]) -> String {
    format!("{}.{}.{}", o[0], o[1], o[2])
}

/// شبكات IPv4 المتصلة حالياً. المحوّلات التي لها بوابة (الشبكات الفعلية غالباً) أولاً.
fn networks() -> Result<Vec<LocalNetwork>, String> {
    let mut adapters: Vec<_> = ipconfig::get_adapters()
        .map_err(|e| format!("{}: {e}", tr("تعذّر قراءة شبكات الجهاز", "Could not read this computer's networks")))?
        .into_iter()
        .filter(|a| a.oper_status() == ipconfig::OperStatus::IfOperStatusUp)
        .collect();
    adapters.sort_by_key(|a| a.gateways().is_empty());
    Ok(adapters
        .iter()
        .flat_map(|a| a.ip_addresses().iter().map(move |ip| (a, ip)))
        .filter_map(|(a, ip)| match ip {
            IpAddr::V4(ip) if !ip.is_loopback() && !ip.is_link_local() && !ip.is_unspecified() => {
                let o = ip.octets();
                Some(LocalNetwork {
                    name: a.friendly_name().to_string(),
                    ip: *ip,
                    base: format_base([o[0], o[1], o[2]]),
                })
            }
            _ => None,
        })
        .collect())
}

/// يعيد الشبكات التي يتصل بها هذا الجهاز الآن.
#[tauri::command]
pub async fn local_networks() -> Result<Vec<LocalNetwork>, String> {
    tauri::async_runtime::spawn_blocking(networks)
        .await
        .map_err(|e| format!("{}: {e}", tr("خطأ داخلي في قراءة الشبكات", "Internal error while reading networks")))?
}

fn parse_base(base: &str) -> Result<[u8; 3], String> {
    let parts: Vec<&str> = base.trim().trim_end_matches('.').split('.').collect();
    if parts.len() < 3 {
        return Err(tr(
            "اكتب بداية الشبكة بهذا الشكل: 192.168.1",
            "Type the start of the network like this: 192.168.1",
        )
        .into());
    }
    let mut out = [0u8; 3];
    for (i, p) in parts.iter().take(3).enumerate() {
        out[i] = p
            .parse()
            .map_err(|_| {
            tr(
                "بداية الشبكة غير صالحة، مثال صحيح: 192.168.1",
                "Invalid network start. Correct example: 192.168.1",
            )
            .to_string()
        })?;
    }
    Ok(out)
}

#[derive(Serialize)]
pub struct ScanResult {
    /// الشبكات التي فُحصت، مثل "192.168.1".
    bases: Vec<String>,
    /// العناوين التي يقبل فيها المنفذ الاتصال.
    found: Vec<Ipv4Addr>,
}

/// عناوين الشبكة (‎/24) ما عدا عناوين هذا الجهاز نفسه.
fn scan_targets(base: [u8; 3], own: &[Ipv4Addr]) -> Vec<Ipv4Addr> {
    (1u8..=254)
        .map(|host| Ipv4Addr::new(base[0], base[1], base[2], host))
        .filter(|ip| !own.contains(ip))
        .collect()
}

fn scan_blocking(bases: Vec<String>, port: u16) -> Result<ScanResult, String> {
    let mut parsed = bases
        .iter()
        .map(|b| parse_base(b))
        .collect::<Result<Vec<_>, _>>()?;
    parsed.sort();
    parsed.dedup();
    // فشل قراءة المحوّلات لا يمنع البحث؛ فقط لا يُستثنى الجهاز نفسه.
    let own: Vec<Ipv4Addr> = networks()
        .unwrap_or_default()
        .iter()
        .map(|n| n.ip)
        .collect();

    let mut found = Vec::new();
    // الشبكات بالتتابع، وعناوين كل شبكة بالتوازي.
    for base in &parsed {
        let handles: Vec<_> = scan_targets(*base, &own)
            .into_iter()
            .map(|ip| {
                std::thread::spawn(move || {
                    let addr = SocketAddr::new(IpAddr::V4(ip), port);
                    let stream = TcpStream::connect_timeout(&addr, SCAN_TIMEOUT).ok()?;
                    let _ = stream.shutdown(Shutdown::Both);
                    Some(ip)
                })
            })
            .collect();
        found.extend(handles.into_iter().filter_map(|h| h.join().ok().flatten()));
    }
    Ok(ScanResult {
        bases: parsed.into_iter().map(format_base).collect(),
        found,
    })
}

/// يبحث في الشبكات المحددة عن أجهزة تستمع على المنفذ، ما عدا هذا الجهاز.
#[tauri::command]
pub async fn scan_printers(bases: Vec<String>, port: u16) -> Result<ScanResult, String> {
    tauri::async_runtime::spawn_blocking(move || scan_blocking(bases, port))
        .await
        .map_err(|e| format!("{}: {e}", tr("خطأ داخلي في البحث", "Internal error while searching")))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scan_skips_this_machine() {
        let own = Ipv4Addr::new(192, 168, 1, 20);
        let targets = scan_targets([192, 168, 1], &[own]);
        assert_eq!(targets.len(), 253);
        assert!(!targets.contains(&own));
    }

    /// منفذ مفتوح على كل عناوين هذا الجهاز يجب ألا يظهر في نتائج البحث.
    #[test]
    fn open_port_on_this_machine_is_not_reported() {
        let nets = networks().unwrap();
        let listener = std::net::TcpListener::bind("0.0.0.0:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let res = scan_blocking(nets.iter().map(|n| n.base.clone()).collect(), port).unwrap();
        assert!(nets.iter().all(|n| !res.found.contains(&n.ip)));
    }
}
