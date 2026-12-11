use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream, UdpSocket};
use std::thread;
use std::time::Duration;

const PORT: u16 = 8765;

#[derive(Clone)]
pub struct LanServerInfo {
    pub running: bool,
    pub host: String,
    pub port: u16,
    pub url: Option<String>,
    pub network_available: bool,
    pub message: String,
}

/// Starts a small HTTP server for the local establishment network.
/// This first stage deliberately exposes only a status page and health check.
pub fn start() -> LanServerInfo {
    let host = detect_lan_ipv4().unwrap_or_else(|| "127.0.0.1".to_string());
    let network_available = host != "127.0.0.1";

    match TcpListener::bind(("0.0.0.0", PORT)) {
        Ok(listener) => {
            let _ = thread::Builder::new()
                .name("menucraft-lan-server".to_string())
                .spawn(move || {
                    for incoming in listener.incoming() {
                        match incoming {
                            Ok(stream) => {
                                // Una conexión lenta de un teléfono no debe bloquear a los demás.
                                let _ = thread::Builder::new()
                                    .name("menucraft-lan-client".to_string())
                                    .spawn(move || handle_connection(stream));
                            },
                            Err(error) => eprintln!("MenuCraft LAN: error de conexión: {error}"),
                        }
                    }
                });

            LanServerInfo {
                running: true,
                host: host.clone(),
                port: PORT,
                url: Some(format!("http://{host}:{PORT}")),
                network_available,
                message: if network_available {
                    "Servidor local activo en la red Wi-Fi.".to_string()
                } else {
                    "Servidor activo, pero no se detectó una dirección de red local.".to_string()
                },
            }
        }
        Err(error) => LanServerInfo {
            running: false,
            host,
            port: PORT,
            url: None,
            network_available,
            message: format!("No se pudo iniciar el servidor local en el puerto {PORT}: {error}"),
        },
    }
}

fn detect_lan_ipv4() -> Option<String> {
    // UDP connect does not send data; it asks the OS which local interface
    // would be used to reach an external IPv4 address.
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("192.0.2.1:80").ok()?;
    let address = socket.local_addr().ok()?.ip();
    if address.is_ipv4() && !address.is_loopback() {
        Some(address.to_string())
    } else {
        None
    }
}

fn handle_connection(mut stream: TcpStream) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let mut buffer = [0_u8; 4096];
    let size = match stream.read(&mut buffer) {
        Ok(size) if size > 0 => size,
        _ => return,
    };

    let request = String::from_utf8_lossy(&buffer[..size]);
    let request_line = request.lines().next().unwrap_or_default();
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or_default();
    let path = parts.next().unwrap_or("/");

    match (method, path) {
        ("GET", "/") => respond(
            &mut stream,
            "200 OK",
            "text/html; charset=utf-8",
            STATUS_PAGE.as_bytes(),
        ),
        ("GET", "/vendedor") => respond(
            &mut stream,
            "200 OK",
            "text/html; charset=utf-8",
            SELLER_PAGE.as_bytes(),
        ),
        ("GET", "/api/health") => {
            let body = format!(
                "{{\"ok\":true,\"service\":\"Contabilidad MenuCraft LAN\",\"version\":\"0.7.2\",\"message\":\"Servidor local activo\"}}"
            );
            respond(
                &mut stream,
                "200 OK",
                "application/json; charset=utf-8",
                body.as_bytes(),
            );
        }
        ("OPTIONS", _) => respond(&mut stream, "204 No Content", "text/plain", b""),
        _ => respond(
            &mut stream,
            "404 Not Found",
            "application/json; charset=utf-8",
            br#"{"ok":false,"error":"Ruta no disponible en esta etapa"}"#,
        ),
    }
}

fn respond(stream: &mut TcpStream, status: &str, content_type: &str, body: &[u8]) {
    let headers = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(headers.as_bytes());
    let _ = stream.write_all(body);
}

const STATUS_PAGE: &str = r##"<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="theme-color" content="#172b25">
  <title>Contabilidad MenuCraft</title>
  <style>
    *{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#f3f6f3;color:#172b25;font:16px system-ui,sans-serif}
    main{width:min(100%,420px);padding:30px;border-radius:22px;background:white;box-shadow:0 12px 40px #172b2514;text-align:center}
    .mark{width:54px;height:54px;margin:0 auto 18px;border-radius:16px;background:#e3eee7;display:grid;place-items:center;font-size:26px}
    h1{font-size:23px;margin:0 0 8px}p{color:#617068;line-height:1.55}.status{display:inline-flex;align-items:center;gap:8px;margin-top:12px;padding:9px 14px;border-radius:99px;background:#e8f5ec;color:#24633b;font-weight:600;font-size:14px}
    .dot{width:8px;height:8px;border-radius:50%;background:#319b56}small{display:block;margin-top:22px;color:#8a968f}
  </style>
</head>
<body><main><div class="mark">✓</div><h1>Contabilidad MenuCraft</h1><p>La computadora está preparada para comunicarse con los teléfonos de este establecimiento.</p><div class="status"><span class="dot"></span> Servidor local activo</div><a class="link" href="/vendedor">Abrir acceso de vendedor ↗</a><small>Etapa 2 · Acceso desde el teléfono por Wi-Fi</small></main></body>
</html>"##;


const SELLER_PAGE: &str = r##"<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <meta name="theme-color" content="#172b25">
  <title>Acceso de vendedor · MenuCraft</title>
  <style>
    *{box-sizing:border-box}body{margin:0;min-height:100vh;background:#f3f6f3;color:#172b25;font:16px system-ui,sans-serif;padding:24px;display:grid;place-items:center}
    main{width:min(100%,440px);background:#fff;border:1px solid #e4ebe6;border-radius:22px;padding:26px;box-shadow:0 14px 42px #172b2512}
    .brand{display:flex;align-items:center;gap:10px;font-weight:800;font-size:17px}.mark{width:40px;height:40px;border-radius:13px;background:#e3eee7;display:grid;place-items:center;color:#23664f;font-size:21px}
    h1{font-size:25px;line-height:1.15;margin:28px 0 9px;letter-spacing:-.7px}p{color:#65736b;line-height:1.55;font-size:14px;margin:0}
    .connected{display:flex;align-items:center;gap:9px;margin:22px 0;padding:13px;border-radius:12px;background:#edf6ef;color:#28633d;font-size:13px;font-weight:700}
    .dot{width:9px;height:9px;border-radius:50%;background:#329b57}.notice{padding:15px;border:1px solid #e8ece9;border-radius:12px;background:#fafcfb;color:#65736b;font-size:13px;line-height:1.55}
    a{display:block;text-align:center;margin-top:20px;color:#276b53;text-decoration:none;font-size:13px;font-weight:700;padding:13px;border-radius:10px;background:#e9f3ed}
    small{display:block;text-align:center;color:#96a199;font-size:11px;margin-top:20px}
  </style>
</head>
<body><main>
  <div class="brand"><span class="mark">M.</span><span>MenuCraft <span style="font-weight:500;color:#8a968f">/ Vendedor</span></span></div>
  <h1>Tu punto de venta, en el teléfono.</h1>
  <p>Este teléfono está conectado con la computadora principal del establecimiento mediante la red Wi-Fi local.</p>
  <div class="connected"><span class="dot"></span> Conexión con la computadora establecida</div>
  <div class="notice"><b>Acceso preparado.</b><br>La pantalla para registrar ventas y seleccionar productos se habilitará en la siguiente etapa. Por ahora no se registran operaciones desde este teléfono.</div>
  <a href="/">Volver al estado del servidor</a>
  <small>Contabilidad MenuCraft · Red local del establecimiento</small>
</main></body>
</html>"##;
