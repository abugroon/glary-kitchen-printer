//! أوامر الطابعات الشبكية (TCP خام على المنفذ 9100).

use serde::Serialize;
use std::io::{ErrorKind, Read, Write};
use std::net::{IpAddr, Ipv4Addr, Shutdown, SocketAddr, TcpStream, UdpSocket};
use std::time::Duration;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(3);
const WRITE_TIMEOUT: Duration = Duration::from_secs(15);
const STATUS_READ_TIMEOUT: Duration = Duration::from_millis(1200);
const SCAN_TIMEOUT: Duration = Duration::from_millis(700);

fn parse_addr(ip: &str, port: u16) -> Result<SocketAddr, String> {
    let ip: IpAddr = ip
        .trim()
        .parse()
        .map_err(|_| format!("عنوان IP غير صالح: {ip}"))?;
    Ok(SocketAddr::new(ip, port))
}

fn describe(err: &std::io::Error, addr: &SocketAddr, stage: &str) -> String {
    let reason = match err.kind() {
        ErrorKind::TimedOut | ErrorKind::WouldBlock => "انتهت المهلة — الطابعة مطفأة أو غير موصولة بالشبكة",
        ErrorKind::ConnectionRefused => "الطابعة رفضت الاتصال — تأكد من المنفذ",
        ErrorKind::ConnectionReset | ErrorKind::ConnectionAborted | ErrorKind::BrokenPipe => {
            "انقطع الاتصال أثناء الإرسال"
        }
        ErrorKind::NetworkUnreachable | ErrorKind::HostUnreachable => "الشبكة أو الطابعة غير قابلة للوصول",
        _ => "خطأ في الشبكة",
    };
    format!("{stage} {addr}: {reason} ({err})")
}

fn connect(addr: &SocketAddr) -> Result<TcpStream, String> {
    let stream = TcpStream::connect_timeout(addr, CONNECT_TIMEOUT)
        .map_err(|e| describe(&e, addr, "تعذّر الاتصال بالطابعة"))?;
    let _ = stream.set_nodelay(true);
    stream
        .set_write_timeout(Some(WRITE_TIMEOUT))
        .map_err(|e| e.to_string())?;
    Ok(stream)
}

fn print_raw_blocking(ip: String, port: u16, bytes: Vec<u8>) -> Result<(), String> {
    if bytes.is_empty() {
        return Err("لا توجد بيانات للطباعة".into());
    }
    let addr = parse_addr(&ip, port)?;
    let mut stream = connect(&addr)?;
    stream
        .write_all(&bytes)
        .and_then(|_| stream.flush())
        .map_err(|e| describe(&e, &addr, "فشل إرسال البيانات إلى"))?;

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
        .map_err(|e| format!("خطأ داخلي في مهمة الطباعة: {e}"))?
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
            message: Some("خطأ داخلي في فحص الحالة".into()),
        })
}

/// عنوان IPv4 المحلي للواجهة الافتراضية (لا يُرسل أي شيء فعلياً).
fn local_ipv4() -> Option<Ipv4Addr> {
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("192.0.2.1:9").ok()?;
    match socket.local_addr().ok()?.ip() {
        IpAddr::V4(ip) if !ip.is_loopback() && !ip.is_unspecified() => Some(ip),
        _ => None,
    }
}

fn parse_base(base: &str) -> Result<[u8; 3], String> {
    let parts: Vec<&str> = base.trim().trim_end_matches('.').split('.').collect();
    if parts.len() < 3 {
        return Err("اكتب بداية الشبكة بهذا الشكل: 192.168.1".into());
    }
    let mut out = [0u8; 3];
    for (i, p) in parts.iter().take(3).enumerate() {
        out[i] = p
            .parse()
            .map_err(|_| "بداية الشبكة غير صالحة، مثال صحيح: 192.168.1".to_string())?;
    }
    Ok(out)
}

#[derive(Serialize)]
pub struct ScanResult {
    /// الشبكة التي فُحصت، مثل "192.168.1".
    base: String,
    /// العناوين التي يقبل فيها المنفذ الاتصال.
    found: Vec<String>,
}

/// يفحص الشبكة المحلية (‎/24) بالتوازي بحثاً عن أجهزة تستمع على المنفذ.
#[tauri::command]
pub async fn scan_printers(base: Option<String>, port: u16) -> Result<ScanResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let octets = match base.as_deref().map(str::trim).filter(|b| !b.is_empty()) {
            Some(b) => parse_base(b)?,
            None => {
                let ip = local_ipv4().ok_or_else(|| {
                    "تعذّر تحديد الشبكة المحلية تلقائياً. اكتب بداية الشبكة يدوياً (مثل 192.168.1)."
                        .to_string()
                })?;
                let o = ip.octets();
                [o[0], o[1], o[2]]
            }
        };
        let handles: Vec<_> = (1u8..=254)
            .map(|host| {
                std::thread::spawn(move || {
                    let ip = Ipv4Addr::new(octets[0], octets[1], octets[2], host);
                    let addr = SocketAddr::new(IpAddr::V4(ip), port);
                    TcpStream::connect_timeout(&addr, SCAN_TIMEOUT)
                        .ok()
                        .map(|s| {
                            let _ = s.shutdown(Shutdown::Both);
                            ip
                        })
                })
            })
            .collect();
        let mut found: Vec<Ipv4Addr> = handles
            .into_iter()
            .filter_map(|h| h.join().ok().flatten())
            .collect();
        found.sort();
        Ok(ScanResult {
            base: format!("{}.{}.{}", octets[0], octets[1], octets[2]),
            found: found.iter().map(|ip| ip.to_string()).collect(),
        })
    })
    .await
    .map_err(|e| format!("خطأ داخلي في البحث: {e}"))?
}
