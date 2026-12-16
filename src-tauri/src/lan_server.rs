use argon2::{
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::{Row, SqlitePool};
use std::{
    collections::{BTreeMap, HashMap},
    io::{Read, Write},
    net::{TcpListener, TcpStream, UdpSocket},
    sync::{Arc, Mutex, RwLock},
    thread,
    time::{Duration, Instant},
};
use uuid::Uuid;

const PORT: u16 = 8765;
const MAX_REQUEST_BYTES: usize = 64 * 1024;
const SESSION_HOURS: u64 = 12;

pub struct LanCatalogState(pub Arc<RwLock<Vec<Value>>>);

#[derive(Clone)]
pub struct LanAppState {
    pub(crate) pool: SqlitePool,
    sessions: Arc<Mutex<HashMap<String, SellerSession>>>,
    login_attempts: Arc<Mutex<HashMap<String, Vec<Instant>>>>,
}

#[derive(Clone)]
struct SellerSession {
    user_id: i64,
    username: String,
    full_name: String,
    expires_at: Instant,
}

#[derive(Debug, Serialize)]
pub struct SellerSummary {
    pub id: i64,
    pub username: String,
    pub full_name: String,
    pub is_active: bool,
    pub last_login_at: Option<String>,
}

#[derive(Clone)]
pub struct LanServerInfo {
    pub running: bool,
    pub host: String,
    pub port: u16,
    pub url: Option<String>,
    pub network_available: bool,
    pub message: String,
}

impl LanAppState {
    pub fn new(pool: SqlitePool) -> Self {
        Self {
            pool,
            sessions: Arc::new(Mutex::new(HashMap::new())),
            login_attempts: Arc::new(Mutex::new(HashMap::new())),
        }
    }
}

pub async fn create_seller(
    state: &LanAppState,
    username: String,
    full_name: String,
    password: String,
) -> Result<i64, String> {
    let username = username.trim().to_lowercase();
    let full_name = full_name.trim();
    if !(3..=32).contains(&username.len())
        || !username.bytes().all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
    {
        return Err("El usuario debe tener entre 3 y 32 caracteres: letras, números, punto, guion o guion bajo.".into());
    }
    if !(2..=80).contains(&full_name.chars().count()) {
        return Err("Escribe el nombre del vendedor (2 a 80 caracteres).".into());
    }
    if !(8..=72).contains(&password.len()) {
        return Err("La contraseña debe tener entre 8 y 72 caracteres.".into());
    }

    let salt = SaltString::encode_b64(Uuid::new_v4().as_bytes())
        .map_err(|_| "No se pudo generar la protección de la contraseña.".to_string())?;
    let password_hash = Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .map_err(|_| "No se pudo proteger la contraseña.".to_string())?
        .to_string();

    let result = sqlx::query(
        "INSERT INTO users(username,full_name,password_hash,role,is_active,must_change_password) VALUES(?,?,?,'CASHIER',1,0)"
    )
    .bind(username.as_str())
    .bind(full_name)
    .bind(password_hash)
    .execute(&state.pool)
    .await
    .map_err(|e| {
        if e.to_string().to_lowercase().contains("unique") {
            "Ese nombre de usuario ya existe.".to_string()
        } else {
            format!("No se pudo crear el vendedor: {e}")
        }
    })?;
    Ok(result.last_insert_rowid())
}

pub async fn list_sellers(state: &LanAppState) -> Result<Vec<SellerSummary>, String> {
    let rows = sqlx::query(
        "SELECT id,username,full_name,is_active,last_login_at FROM users WHERE role='CASHIER' ORDER BY full_name COLLATE NOCASE"
    )
    .fetch_all(&state.pool)
    .await
    .map_err(|e| format!("No se pudieron consultar los vendedores: {e}"))?;

    rows.into_iter()
        .map(|row| {
            Ok(SellerSummary {
                id: row.try_get("id").map_err(|e| e.to_string())?,
                username: row.try_get("username").map_err(|e| e.to_string())?,
                full_name: row.try_get("full_name").map_err(|e| e.to_string())?,
                is_active: row.try_get::<i64, _>("is_active").map_err(|e| e.to_string())? == 1,
                last_login_at: row.try_get("last_login_at").map_err(|e| e.to_string())?,
            })
        })
        .collect()
}

pub async fn set_seller_password(
    state: &LanAppState,
    user_id: i64,
    password: String,
) -> Result<(), String> {
    if !(8..=72).contains(&password.len()) {
        return Err("La contraseña debe tener entre 8 y 72 caracteres.".into());
    }
    let salt = SaltString::encode_b64(Uuid::new_v4().as_bytes())
        .map_err(|_| "No se pudo generar la protección de la contraseña.".to_string())?;
    let password_hash = Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .map_err(|_| "No se pudo proteger la contraseña.".to_string())?
        .to_string();
    let result = sqlx::query("UPDATE users SET password_hash=?,must_change_password=0,updated_at=strftime('%Y-%m-%dT%H:%M:%f','now') WHERE id=? AND role='CASHIER'")
        .bind(password_hash).bind(user_id).execute(&state.pool).await
        .map_err(|e| format!("No se pudo cambiar la contraseña: {e}"))?;
    if result.rows_affected() == 0 {
        return Err("No se encontró ese vendedor.".into());
    }
    if let Ok(mut sessions) = state.sessions.lock() {
        sessions.retain(|_, session| session.user_id != user_id);
    }
    Ok(())
}

pub async fn set_seller_active(
    state: &LanAppState,
    user_id: i64,
    active: bool,
) -> Result<(), String> {
    let result = sqlx::query("UPDATE users SET is_active=?,updated_at=strftime('%Y-%m-%dT%H:%M:%f','now') WHERE id=? AND role='CASHIER'")
        .bind(if active { 1_i64 } else { 0_i64 })
        .bind(user_id)
        .execute(&state.pool)
        .await
        .map_err(|e| format!("No se pudo actualizar el vendedor: {e}"))?;
    if result.rows_affected() == 0 {
        return Err("No se encontró ese vendedor.".into());
    }
    if !active {
        if let Ok(mut sessions) = state.sessions.lock() {
            sessions.retain(|_, session| session.user_id != user_id);
        }
    }
    Ok(())
}

pub fn start(state: LanAppState) -> LanServerInfo {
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
                                let state = state.clone();
                                let _ = thread::Builder::new()
                                    .name("menucraft-lan-client".to_string())
                                    .spawn(move || handle_connection(stream, state));
                            }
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
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("192.0.2.1:80").ok()?;
    let address = socket.local_addr().ok()?.ip();
    if address.is_ipv4() && !address.is_loopback() {
        Some(address.to_string())
    } else {
        None
    }
}

fn handle_connection(mut stream: TcpStream, state: LanAppState) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let remote_addr = stream.peer_addr().map(|addr| addr.ip().to_string()).unwrap_or_else(|_| "desconocido".to_string());
    let mut request = match read_http_request(&mut stream) {
        Ok(request) => request,
        Err((status, message)) => {
            let response = HttpResponse::json(status, json!({"ok":false,"error":message}));
            write_response(&mut stream, response);
            return;
        }
    };

    request.remote_addr = remote_addr;
    let response = tauri::async_runtime::block_on(route_request(request, state));
    write_response(&mut stream, response);
}

struct HttpRequest {
    method: String,
    path: String,
    headers: HashMap<String, String>,
    body: Vec<u8>,
    remote_addr: String,
}

fn read_http_request(stream: &mut TcpStream) -> Result<HttpRequest, (&'static str, &'static str)> {
    let mut bytes = Vec::new();
    let mut buffer = [0_u8; 4096];
    let mut header_end = None;
    let mut expected_total = None;

    loop {
        let read = stream.read(&mut buffer).map_err(|_| ("400 Bad Request", "No se pudo leer la solicitud."))?;
        if read == 0 {
            break;
        }
        bytes.extend_from_slice(&buffer[..read]);
        if bytes.len() > MAX_REQUEST_BYTES {
            return Err(("413 Payload Too Large", "La solicitud supera el tamaño permitido."));
        }

        if header_end.is_none() {
            header_end = bytes.windows(4).position(|window| window == b"\r\n\r\n");
            if let Some(end) = header_end {
                let headers_text = String::from_utf8_lossy(&bytes[..end]);
                let content_length = headers_text.lines().skip(1).find_map(|line| {
                    let (name, value) = line.split_once(':')?;
                    if name.eq_ignore_ascii_case("content-length") {
                        value.trim().parse::<usize>().ok()
                    } else {
                        None
                    }
                }).unwrap_or(0);
                if content_length > MAX_REQUEST_BYTES - end - 4 {
                    return Err(("413 Payload Too Large", "El cuerpo supera el tamaño permitido."));
                }
                expected_total = Some(end + 4 + content_length);
            }
        }

        if expected_total.is_some_and(|total| bytes.len() >= total) {
            break;
        }
    }

    let end = header_end.ok_or(("400 Bad Request", "Encabezado HTTP incompleto."))?;
    let total = expected_total.ok_or(("400 Bad Request", "Longitud HTTP inválida."))?;
    if bytes.len() < total {
        return Err(("400 Bad Request", "El cuerpo HTTP llegó incompleto."));
    }
    let header_text = String::from_utf8_lossy(&bytes[..end]);
    let mut lines = header_text.lines();
    let mut first = lines.next().unwrap_or_default().split_whitespace();
    let method = first.next().unwrap_or_default().to_string();
    let path = first.next().unwrap_or("/").split('?').next().unwrap_or("/").to_string();
    let mut headers = HashMap::new();
    for line in lines {
        if let Some((name, value)) = line.split_once(':') {
            headers.insert(name.trim().to_ascii_lowercase(), value.trim().to_string());
        }
    }
    Ok(HttpRequest {
        method,
        path,
        headers,
        body: bytes[end + 4..total].to_vec(),
        remote_addr: String::new(),
    })
}

struct HttpResponse {
    status: &'static str,
    content_type: &'static str,
    body: Vec<u8>,
}

impl HttpResponse {
    fn json(status: &'static str, value: Value) -> Self {
        Self {
            status,
            content_type: "application/json; charset=utf-8",
            body: serde_json::to_vec(&value).unwrap_or_else(|_| b"{\"ok\":false}".to_vec()),
        }
    }
    fn html(body: &'static str) -> Self {
        Self {
            status: "200 OK",
            content_type: "text/html; charset=utf-8",
            body: body.as_bytes().to_vec(),
        }
    }
    fn asset(body: &'static str, content_type: &'static str) -> Self {
        Self {
            status: "200 OK",
            content_type,
            body: body.as_bytes().to_vec(),
        }
    }
    fn image(body: Vec<u8>) -> Self {
        Self {
            status: "200 OK",
            content_type: "image/webp",
            body,
        }
    }
}

fn write_response(stream: &mut TcpStream, response: HttpResponse) {
    let headers = format!(
        "HTTP/1.1 {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\n\r\n",
        response.status,
        response.content_type,
        response.body.len()
    );
    let _ = stream.write_all(headers.as_bytes());
    let _ = stream.write_all(&response.body);
}

async fn route_request(request: HttpRequest, state: LanAppState) -> HttpResponse {
    if request.method == "GET" {
        if let Some(id) = request.path.strip_prefix("/images/").and_then(|value| value.parse::<i64>().ok()) {
            return api_product_image(id, &state).await;
        }
    }
    match (request.method.as_str(), request.path.as_str()) {
        ("GET", "/") => HttpResponse::html(STATUS_PAGE),
        ("GET", "/vendedor") => HttpResponse::html(SELLER_PAGE),
        ("GET", "/sw.js") => HttpResponse::asset(include_str!("../../public/sw.js"), "application/javascript; charset=utf-8"),
        ("GET", "/api/health") => HttpResponse::json("200 OK", json!({
            "ok":true,"service":"Contabilidad MenuCraft LAN","message":"Servidor local activo"
        })),
        ("POST", "/api/login") => api_login(&request.body, &state, &request.remote_addr).await,
        ("POST", "/api/logout") => {
            let session = bearer_token(&request.headers).and_then(|token| {
                state.sessions.lock().ok()?.remove(&token)
            });
            if let Some(session) = session {
                let _ = sqlx::query("INSERT INTO audit_log(table_name,record_id,action,user_id,detail) VALUES('users',?,'LOGOUT',?,'Salida desde punto de venta LAN')")
                    .bind(session.user_id.to_string()).bind(session.user_id).execute(&state.pool).await;
            }
            HttpResponse::json("200 OK", json!({"ok":true}))
        }
        ("GET", "/api/me") => match authenticated_session(&request.headers, &state) {
            Some(session) => HttpResponse::json("200 OK", json!({
                "ok":true,"seller":{"id":session.user_id,"username":session.username,"full_name":session.full_name}
            })),
            None => unauthorized(),
        },
        ("GET", "/api/catalog") => {
            if authenticated_session(&request.headers, &state).is_none() {
                return unauthorized();
            }
            api_catalog(&state).await
        },
        ("GET", "/api/commercial") => {
            if authenticated_session(&request.headers, &state).is_none() {
                return unauthorized();
            }
            api_commercial(&state).await
        },
        ("GET", "/api/cash/status") => {
            if authenticated_session(&request.headers, &state).is_none() { return unauthorized(); }
            api_cash_status(&state).await
        },
        ("GET", "/api/seller/summary") => {
            let Some(session) = authenticated_session(&request.headers, &state) else {
                return unauthorized();
            };
            api_seller_summary(&state, session).await
        },
        ("POST", "/api/sales") => {
            let Some(session) = authenticated_session(&request.headers, &state) else {
                return unauthorized();
            };
            api_create_sale(&request.body, &state, session).await
        }
        _ => HttpResponse::json("404 Not Found", json!({"ok":false,"error":"Ruta no disponible."})),
    }
}

fn bearer_token(headers: &HashMap<String, String>) -> Option<String> {
    headers.get("authorization")
        .and_then(|value| value.strip_prefix("Bearer "))
        .map(str::trim)
        .filter(|value| value.len() == 32 && value.bytes().all(|b| b.is_ascii_hexdigit()))
        .map(str::to_string)
}

fn authenticated_session(headers: &HashMap<String, String>, state: &LanAppState) -> Option<SellerSession> {
    let token = bearer_token(headers)?;
    let mut sessions = state.sessions.lock().ok()?;
    let session = sessions.get(&token)?.clone();
    if session.expires_at <= Instant::now() {
        sessions.remove(&token);
        None
    } else {
        Some(session)
    }
}

fn unauthorized() -> HttpResponse {
    HttpResponse::json("401 Unauthorized", json!({"ok":false,"error":"La sesión no es válida. Inicia sesión nuevamente."}))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LoginInput {
    username: String,
    password: String,
}

async fn api_login(body: &[u8], state: &LanAppState, remote_addr: &str) -> HttpResponse {
    if login_is_blocked(state, remote_addr) {
        return HttpResponse::json("429 Too Many Requests", json!({"ok":false,"error":"Demasiados intentos. Espera 10 minutos antes de volver a intentarlo."}));
    }
    let input: LoginInput = match serde_json::from_slice(body) {
        Ok(input) => input,
        Err(_) => return HttpResponse::json("400 Bad Request", json!({"ok":false,"error":"Completa usuario y contraseña."})),
    };
    let row = match sqlx::query(
        "SELECT id,username,full_name,password_hash,is_active,role FROM users WHERE username=? COLLATE NOCASE"
    )
    .bind(input.username.trim())
    .fetch_optional(&state.pool)
    .await {
        Ok(row) => row,
        Err(_) => return HttpResponse::json("500 Internal Server Error", json!({"ok":false,"error":"No se pudo validar el acceso."})),
    };

    let Some(row) = row else {
        record_failed_login(state, remote_addr);
        return HttpResponse::json("401 Unauthorized", json!({"ok":false,"error":"Usuario o contraseña incorrectos."}));
    };
    let user_id: i64 = row.get("id");
    let username: String = row.get("username");
    let full_name: String = row.get("full_name");
    let password_hash: String = row.get("password_hash");
    let is_active: i64 = row.get("is_active");
    let role: String = row.get("role");

    let valid = PasswordHash::new(&password_hash)
        .ok()
        .is_some_and(|hash| Argon2::default().verify_password(input.password.as_bytes(), &hash).is_ok());
    if !valid || is_active != 1 || role != "CASHIER" {
        record_failed_login(state, remote_addr);
        return HttpResponse::json("401 Unauthorized", json!({"ok":false,"error":"Usuario o contraseña incorrectos."}));
    }

    let _ = sqlx::query("UPDATE users SET last_login_at=strftime('%Y-%m-%dT%H:%M:%f','now') WHERE id=?")
        .bind(user_id).execute(&state.pool).await;
    let _ = sqlx::query("INSERT INTO audit_log(table_name,record_id,action,user_id,detail) VALUES('users',?,'LOGIN',?,'Acceso desde punto de venta LAN')")
        .bind(user_id.to_string()).bind(user_id).execute(&state.pool).await;

    if let Ok(mut attempts) = state.login_attempts.lock() { attempts.remove(remote_addr); }
    let token = Uuid::new_v4().simple().to_string();
    let session = SellerSession {
        user_id,
        username: username.clone(),
        full_name: full_name.clone(),
        expires_at: Instant::now() + Duration::from_secs(SESSION_HOURS * 60 * 60),
    };
    if let Ok(mut sessions) = state.sessions.lock() {
        sessions.retain(|_, old| old.expires_at > Instant::now());
        sessions.insert(token.clone(), session);
    } else {
        return HttpResponse::json("500 Internal Server Error", json!({"ok":false,"error":"No se pudo iniciar la sesión."}));
    }

    HttpResponse::json("200 OK", json!({
        "ok":true,"token":token,"expires_in":SESSION_HOURS*60*60,
        "seller":{"id":user_id,"username":username,"full_name":full_name}
    }))
}

fn login_is_blocked(state: &LanAppState, remote_addr: &str) -> bool {
    let Ok(mut attempts) = state.login_attempts.lock() else { return true; };
    let now = Instant::now();
    let entries = attempts.entry(remote_addr.to_string()).or_default();
    entries.retain(|time| now.duration_since(*time) < Duration::from_secs(10 * 60));
    entries.len() >= 8
}

fn record_failed_login(state: &LanAppState, remote_addr: &str) {
    if let Ok(mut attempts) = state.login_attempts.lock() {
        let now = Instant::now();
        let entries = attempts.entry(remote_addr.to_string()).or_default();
        entries.retain(|time| now.duration_since(*time) < Duration::from_secs(10 * 60));
        entries.push(now);
    }
}

async fn api_seller_summary(state: &LanAppState, session: SellerSession) -> HttpResponse {
    let summary = sqlx::query(
        "SELECT COUNT(*) AS sales_count,COALESCE(SUM(s.total_cents),0) AS total_cents, \
         COALESCE(SUM((SELECT COALESCE(SUM(p.amount_cents),0) FROM sale_payments p WHERE p.sale_id=s.id AND p.status='POSTED')),0) AS collected_cents \
         FROM sales s WHERE s.created_by=? AND s.status='COMPLETED' AND date(s.sold_at)=date('now','localtime')"
    ).bind(session.user_id).fetch_one(&state.pool).await;
    let summary = match summary {
        Ok(row) => json!({
            "sales_count":row.get::<i64,_>("sales_count"),
            "total_cents":row.get::<i64,_>("total_cents"),
            "collected_cents":row.get::<i64,_>("collected_cents"),
            "pending_cents":row.get::<i64,_>("total_cents")-row.get::<i64,_>("collected_cents")
        }),
        Err(_) => return HttpResponse::json("500 Internal Server Error", json!({"ok":false,"error":"No se pudo consultar el resumen del vendedor."})),
    };
    let top = sqlx::query(
        "SELECT i.item_name_snapshot AS name,SUM(i.quantity) AS quantity,SUM(i.line_total_cents) AS total_cents \
         FROM sale_items i JOIN sales s ON s.id=i.sale_id \
         WHERE s.created_by=? AND s.status='COMPLETED' AND date(s.sold_at)=date('now','localtime') \
         GROUP BY i.item_name_snapshot ORDER BY total_cents DESC LIMIT 5"
    ).bind(session.user_id).fetch_all(&state.pool).await;
    let top_products: Vec<Value> = match top {
        Ok(rows) => rows.into_iter().map(|row| json!({
            "name":row.get::<String,_>("name"),
            "quantity":row.get::<f64,_>("quantity"),
            "total_cents":row.get::<i64,_>("total_cents")
        })).collect(),
        Err(_) => Vec::new(),
    };
    let recent = sqlx::query(
        "SELECT s.sale_number,s.sold_at,s.total_cents, \
         COALESCE((SELECT SUM(p.amount_cents) FROM sale_payments p WHERE p.sale_id=s.id AND p.status='POSTED'),0) AS paid_cents \
         FROM sales s WHERE s.created_by=? AND s.status='COMPLETED' AND date(s.sold_at)=date('now','localtime') ORDER BY s.id DESC LIMIT 5"
    ).bind(session.user_id).fetch_all(&state.pool).await;
    let recent_sales: Vec<Value> = match recent {
        Ok(rows) => rows.into_iter().map(|row| json!({
            "sale_number":row.get::<String,_>("sale_number"),
            "sold_at":row.get::<String,_>("sold_at"),
            "total_cents":row.get::<i64,_>("total_cents"),
            "paid_cents":row.get::<i64,_>("paid_cents")
        })).collect(),
        Err(_) => Vec::new(),
    };
    HttpResponse::json("200 OK", json!({
        "ok":true,
        "seller":{"id":session.user_id,"username":session.username,"full_name":session.full_name},
        "summary":summary,"top_products":top_products,"recent_sales":recent_sales
    }))
}

async fn api_product_image(id: i64, state: &LanAppState) -> HttpResponse {
    if id <= 0 {
        return HttpResponse::json("404 Not Found", json!({"ok":false,"error":"Imagen no encontrada."}));
    }
    match sqlx::query("SELECT image_data,image_mime FROM inventory_items WHERE id=? AND image_data IS NOT NULL")
        .bind(id).fetch_optional(&state.pool).await {
        Ok(Some(row)) => {
            let mime: Option<String> = row.get("image_mime");
            let data: Option<Vec<u8>> = row.get("image_data");
            if mime.as_deref() == Some("image/webp") {
                if let Some(bytes) = data { return HttpResponse::image(bytes); }
            }
            HttpResponse::json("404 Not Found", json!({"ok":false,"error":"Imagen no disponible."}))
        }
        _ => HttpResponse::json("404 Not Found", json!({"ok":false,"error":"Imagen no encontrada."})),
    }
}

async fn api_catalog(state: &LanAppState) -> HttpResponse {
    let rows = sqlx::query(
        "SELECT i.id,i.name,COALESCE(c.name,'Otros') AS category,u.abbreviation AS unit,u.decimal_places,i.sale_price_cents,i.image_updated_at, \
         (i.opening_quantity + COALESCE((SELECT SUM(CASE m.direction WHEN 'IN' THEN m.quantity ELSE -m.quantity END) FROM inventory_movements m WHERE m.inventory_item_id=i.id),0)) AS stock \
         FROM inventory_items i \
         JOIN units_of_measure u ON u.id=i.unit_id \
         LEFT JOIN inventory_categories c ON c.id=i.category_id \
         WHERE i.is_active=1 \
         ORDER BY category COLLATE NOCASE,i.name COLLATE NOCASE LIMIT 5000"
    )
    .fetch_all(&state.pool)
    .await;
    match rows {
        Ok(rows) => {
            let items: Vec<Value> = rows.into_iter().map(|row| json!({
                "id":row.get::<i64,_>("id"),
                "name":row.get::<String,_>("name"),
                "category":row.get::<String,_>("category"),
                "unit":row.get::<String,_>("unit"),
                "stock":row.get::<f64,_>("stock"),
                "decimal_places":row.get::<i64,_>("decimal_places"),
                "sale_price_cents":row.get::<i64,_>("sale_price_cents"),
                "image_url":row.get::<Option<String>,_>("image_updated_at").map(|stamp| format!("/images/{}?v={}", row.get::<i64,_>("id"), stamp))
            })).collect();
            HttpResponse::json("200 OK", json!({"ok":true,"items":items}))
        }
        Err(_) => HttpResponse::json("500 Internal Server Error", json!({"ok":false,"error":"No se pudo leer el catálogo del establecimiento."})),
    }
}

async fn api_commercial(state: &LanAppState) -> HttpResponse {
    let areas = match sqlx::query("SELECT id,name FROM sales_areas WHERE is_active=1 ORDER BY name COLLATE NOCASE")
        .fetch_all(&state.pool).await {
        Ok(rows) => rows.into_iter().map(|r| json!({"id":r.get::<i64,_>("id"),"name":r.get::<String,_>("name")})).collect::<Vec<_>>(),
        Err(_) => return HttpResponse::json("500 Internal Server Error", json!({"ok":false,"error":"No se pudieron consultar las áreas."})),
    };
    let discounts = match sqlx::query("SELECT id,name,discount_type,value,scope,scope_id,max_discount_cents,requires_authorization FROM discount_rules WHERE is_active=1 AND requires_authorization=0 AND scope IN ('ALL','AREA') AND (starts_at IS NULL OR starts_at<=strftime('%Y-%m-%dT%H:%M','now','localtime')) AND (ends_at IS NULL OR ends_at>=strftime('%Y-%m-%dT%H:%M','now','localtime')) ORDER BY name COLLATE NOCASE")
        .fetch_all(&state.pool).await {
        Ok(rows) => rows.into_iter().map(|r| json!({
            "id":r.get::<i64,_>("id"),"name":r.get::<String,_>("name"),
            "discount_type":r.get::<String,_>("discount_type"),"value":r.get::<i64,_>("value"),
            "scope":r.get::<String,_>("scope"),"scope_id":r.get::<Option<i64>,_>("scope_id"),
            "max_discount_cents":r.get::<Option<i64>,_>("max_discount_cents")
        })).collect::<Vec<_>>(),
        Err(_) => return HttpResponse::json("500 Internal Server Error", json!({"ok":false,"error":"No se pudieron consultar los descuentos."})),
    };
    let taxes = match sqlx::query("SELECT id,name,rate_basis_points,calculation_mode FROM tax_rules WHERE is_active=1 AND scope='ALL' ORDER BY id")
        .fetch_all(&state.pool).await {
        Ok(rows) => rows.into_iter().map(|r| json!({
            "id":r.get::<i64,_>("id"),"name":r.get::<String,_>("name"),
            "rate_basis_points":r.get::<i64,_>("rate_basis_points"),
            "calculation_mode":r.get::<String,_>("calculation_mode")
        })).collect::<Vec<_>>(),
        Err(_) => return HttpResponse::json("500 Internal Server Error", json!({"ok":false,"error":"No se pudieron consultar los impuestos."})),
    };
    HttpResponse::json("200 OK", json!({"ok":true,"areas":areas,"discounts":discounts,"taxes":taxes}))
}

async fn api_cash_status(state: &LanAppState) -> HttpResponse {
    match sqlx::query("SELECT s.session_number,s.opened_at,a.name AS account_name FROM cash_register_sessions s JOIN financial_accounts a ON a.id=s.account_id WHERE s.status='OPEN' AND date(s.opened_at,'localtime')=date('now','localtime') ORDER BY s.id DESC LIMIT 1").fetch_optional(&state.pool).await {
        Ok(Some(row)) => HttpResponse::json("200 OK", json!({"ok":true,"open":true,"session_number":row.get::<String,_>("session_number"),"opened_at":row.get::<String,_>("opened_at"),"account_name":row.get::<String,_>("account_name")})),
        Ok(None) => HttpResponse::json("200 OK", json!({"ok":true,"open":false})),
        Err(_) => HttpResponse::json("500 Internal Server Error", json!({"ok":false,"error":"No se pudo consultar la apertura de caja y jornada."})),
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SaleInput {
    request_id: String,
    items: Vec<SaleLineInput>,
    payment_method: String,
    paid_amount_cents: i64,
    reference: Option<String>,
    area_id: Option<i64>,
    discount_rule_id: Option<i64>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SaleLineInput {
    product_id: i64,
    quantity: f64,
}

async fn api_create_sale(body: &[u8], state: &LanAppState, session: SellerSession) -> HttpResponse {
    let input: SaleInput = match serde_json::from_slice(body) {
        Ok(input) => input,
        Err(_) => return HttpResponse::json("400 Bad Request", json!({"ok":false,"error":"Datos de venta incompletos o inválidos."})),
    };
    let request_id = match Uuid::parse_str(&input.request_id) {
        Ok(id) => id.to_string(),
        Err(_) => return HttpResponse::json("400 Bad Request", json!({"ok":false,"error":"Identificador de solicitud inválido."})),
    };
    if input.items.is_empty() || input.items.len() > 100 {
        return HttpResponse::json("400 Bad Request", json!({"ok":false,"error":"La venta debe contener entre 1 y 100 líneas."}));
    }
    if !matches!(input.payment_method.as_str(), "CASH" | "BANK_TRANSFER") {
        return HttpResponse::json("400 Bad Request", json!({"ok":false,"error":"Forma de cobro no válida."}));
    }
    if input.paid_amount_cents <= 0 {
        return HttpResponse::json("400 Bad Request", json!({"ok":false,"error":"El importe recibido debe ser mayor que cero."}));
    }

    let mut quantities = BTreeMap::<i64, f64>::new();
    for line in input.items {
        if line.product_id <= 0 || !line.quantity.is_finite() || line.quantity <= 0.0 || line.quantity > 1_000_000.0 {
            return HttpResponse::json("400 Bad Request", json!({"ok":false,"error":"Producto o cantidad no válidos."}));
        }
        *quantities.entry(line.product_id).or_insert(0.0) += line.quantity;
    }
    if quantities.values().any(|quantity| !quantity.is_finite() || *quantity <= 0.0) {
        return HttpResponse::json("400 Bad Request", json!({"ok":false,"error":"Cantidades no válidas."}));
    }

    let mut conn = match state.pool.acquire().await {
        Ok(conn) => conn,
        Err(_) => return HttpResponse::json("503 Service Unavailable", json!({"ok":false,"error":"La base de datos no está disponible."})),
    };
    if sqlx::query("BEGIN IMMEDIATE").execute(&mut *conn).await.is_err() {
        return HttpResponse::json("503 Service Unavailable", json!({"ok":false,"error":"No se pudo reservar la base de datos. Intenta nuevamente."}));
    }

    let result: Result<Value, String> = async {
        if let Some(row) = sqlx::query(
            "SELECT r.seller_id,s.id,s.sale_number,s.total_cents,s.area_name_snapshot,s.sold_at,COALESCE((SELECT SUM(amount_cents) FROM sale_payments p WHERE p.sale_id=s.id AND p.status='POSTED'),0) AS paid_cents \
             FROM lan_sale_requests r JOIN sales s ON s.id=r.sale_id WHERE r.request_id=?"
        ).bind(request_id.as_str()).fetch_optional(&mut *conn).await.map_err(|e| e.to_string())? {
            let owner: i64 = row.get("seller_id");
            if owner != session.user_id {
                return Err("Este identificador de solicitud ya fue utilizado.".into());
            }
            let sale_id: i64 = row.get("id");
            let item_rows = sqlx::query("SELECT item_name_snapshot,quantity,unit_price_cents,line_total_cents FROM sale_items WHERE sale_id=? ORDER BY id")
                .bind(sale_id).fetch_all(&mut *conn).await.map_err(|e| e.to_string())?;
            let items: Vec<Value> = item_rows.into_iter().map(|item| json!({
                "name":item.get::<String,_>("item_name_snapshot"),
                "quantity":item.get::<f64,_>("quantity"),
                "unit_price_cents":item.get::<i64,_>("unit_price_cents"),
                "line_total_cents":item.get::<i64,_>("line_total_cents")
            })).collect();
            let payment_method: Option<String> = sqlx::query_scalar("SELECT payment_method FROM sale_payments WHERE sale_id=? AND status='POSTED' ORDER BY id LIMIT 1")
                .bind(sale_id).fetch_optional(&mut *conn).await.map_err(|e| e.to_string())?;
            return Ok(json!({
                "ok":true,"duplicate":true,"sale_id":sale_id,"sale_number":row.get::<String,_>("sale_number"),
                "total_cents":row.get::<i64,_>("total_cents"),"paid_cents":row.get::<i64,_>("paid_cents"),
                "area_name":row.get::<String,_>("area_name_snapshot"),"sold_at":row.get::<String,_>("sold_at"),
                "payment_method":payment_method,"items":items,
                "seller":{"id":session.user_id,"full_name":session.full_name}
            }));
        }

        let day_open = sqlx::query("SELECT session_number FROM cash_register_sessions WHERE status='OPEN' AND date(opened_at,'localtime')=date('now','localtime') LIMIT 1").fetch_optional(&mut *conn).await.map_err(|e| e.to_string())?;
        if day_open.is_none() { return Err("No se puede vender: la caja está cerrada y la jornada no ha comenzado. Solicita al administrador que abra la caja y el día desde Caja y Banco.".into()); }

        let mut lines = Vec::new();
        let mut subtotal: i64 = 0;
        for (product_id, quantity) in quantities {
            let row = sqlx::query(
                "SELECT i.id,i.name,i.sale_price_cents,i.current_cost_cents,u.decimal_places, \
                 i.opening_quantity+COALESCE(SUM(CASE m.direction WHEN 'IN' THEN m.quantity ELSE -m.quantity END),0) AS stock \
                 FROM inventory_items i JOIN units_of_measure u ON u.id=i.unit_id \
                 LEFT JOIN inventory_movements m ON m.inventory_item_id=i.id \
                 WHERE i.id=? AND i.is_active=1 GROUP BY i.id"
            ).bind(product_id).fetch_optional(&mut *conn).await.map_err(|e| e.to_string())?;
            let Some(row) = row else { return Err("Uno de los productos ya no está disponible.".into()); };
            let name: String = row.get("name");
            let price: i64 = row.get("sale_price_cents");
            let cost: i64 = row.get("current_cost_cents");
            let decimal_places: i64 = row.get("decimal_places");
            let stock: f64 = row.get("stock");
            let scale = 10_f64.powi(decimal_places.clamp(0, 4) as i32);
            if price <= 0 || (quantity * scale - (quantity * scale).round()).abs() > 0.000001 {
                return Err(format!("La cantidad de {name} no respeta la unidad de medida."));
            }
            if stock + 0.0000001 < quantity {
                return Err(format!("Existencia insuficiente de {name}. Disponible: {stock}."));
            }
            let line_total_f = quantity * price as f64;
            if !line_total_f.is_finite() || line_total_f > i64::MAX as f64 {
                return Err("El importe de la venta supera el límite permitido.".into());
            }
            let line_total = line_total_f.round() as i64;
            subtotal = subtotal.checked_add(line_total).ok_or("El total de la venta es demasiado grande.")?;
            lines.push((product_id, name, quantity, price, cost, line_total));
        }
        let selected_area_id = input.area_id.ok_or_else(|| "Debes seleccionar el área donde se realizó la venta.".to_string())?;
        let area = sqlx::query("SELECT id,name FROM sales_areas WHERE id=? AND is_active=1")
            .bind(selected_area_id).fetch_optional(&mut *conn).await.map_err(|e| e.to_string())?
            .ok_or_else(|| "El área seleccionada no está activa. Actualiza la pantalla y vuelve a intentarlo.".to_string())?;
        let area_id: i64 = area.get("id");
        let area_name: String = area.get("name");

        let mut discount_cents: i64 = 0;
        let mut discount_rule_id: Option<i64> = None;
        let mut discount_name: Option<String> = None;
        if let Some(rule_id) = input.discount_rule_id {
            let rule = sqlx::query("SELECT id,name,discount_type,value,scope,scope_id,max_discount_cents,requires_authorization FROM discount_rules WHERE id=? AND is_active=1 AND (starts_at IS NULL OR starts_at<=strftime('%Y-%m-%dT%H:%M','now','localtime')) AND (ends_at IS NULL OR ends_at>=strftime('%Y-%m-%dT%H:%M','now','localtime'))")
                .bind(rule_id).fetch_optional(&mut *conn).await.map_err(|e| e.to_string())?
                .ok_or_else(|| "El descuento seleccionado ya no está activo.".to_string())?;
            let scope: String = rule.get("scope");
            let scope_id: Option<i64> = rule.get("scope_id");
            let requires_auth: i64 = rule.get("requires_authorization");
            if requires_auth != 0 { return Err("Este descuento requiere autorización del administrador.".into()); }
            if scope == "AREA" && scope_id != Some(area_id) { return Err("El descuento no corresponde al área seleccionada.".into()); }
            if scope != "ALL" && scope != "AREA" { return Err("Este tipo de descuento aún no está disponible en el punto de venta.".into()); }
            let kind: String = rule.get("discount_type");
            let value: i64 = rule.get("value");
            let calculated = if kind == "PERCENT" {
                ((subtotal as i128 * value as i128 + 5000) / 10000).min(i64::MAX as i128) as i64
            } else if kind == "FIXED" { value } else { return Err("Tipo de descuento no válido.".into()); };
            let cap: Option<i64> = rule.get("max_discount_cents");
            discount_cents = cap.map(|v| calculated.min(v)).unwrap_or(calculated);
            discount_rule_id = Some(rule_id);
            discount_name = Some(rule.get("name"));
        }
        if discount_cents > subtotal { return Err("El descuento no puede superar el subtotal.".into()); }
        let discounted = subtotal - discount_cents;

        let tax_rows = sqlx::query("SELECT id,name,rate_basis_points,calculation_mode FROM tax_rules WHERE is_active=1 AND scope='ALL' ORDER BY id")
            .fetch_all(&mut *conn).await.map_err(|e| e.to_string())?;
        let inclusive_rate: i64 = tax_rows.iter().filter(|r| r.get::<String,_>("calculation_mode") == "INCLUSIVE")
            .map(|r| r.get::<i64,_>("rate_basis_points")).sum();
        let included_total = if inclusive_rate > 0 {
            ((discounted as i128 * inclusive_rate as i128 + (10000 + inclusive_rate) as i128 / 2) / (10000 + inclusive_rate) as i128) as i64
        } else { 0 };
        let taxable_base = discounted - included_total;
        let mut tax_lines: Vec<(i64,String,i64,String,i64)> = Vec::new();
        let mut inclusive_allocated = 0_i64;
        let inclusive_count = tax_rows.iter().filter(|r| r.get::<String,_>("calculation_mode") == "INCLUSIVE").count();
        let mut inclusive_index = 0_usize;
        let mut exclusive_tax = 0_i64;
        for tax in &tax_rows {
            let tax_id: i64 = tax.get("id");
            let tax_name: String = tax.get("name");
            let rate: i64 = tax.get("rate_basis_points");
            let mode: String = tax.get("calculation_mode");
            let amount = if mode == "INCLUSIVE" {
                inclusive_index += 1;
                let part = if inclusive_rate <= 0 { 0 } else if inclusive_index == inclusive_count { included_total - inclusive_allocated }
                    else { ((included_total as i128 * rate as i128 + inclusive_rate as i128 / 2) / inclusive_rate as i128) as i64 };
                inclusive_allocated += part;
                part
            } else {
                let part = ((taxable_base as i128 * rate as i128 + 5000) / 10000) as i64;
                exclusive_tax = exclusive_tax.checked_add(part).ok_or("El impuesto supera el límite permitido.")?;
                part
            };
            tax_lines.push((tax_id,tax_name,rate,mode,amount));
        }
        let tax = exclusive_tax;
        let total = discounted.checked_add(exclusive_tax).ok_or("El total de la venta es demasiado grande.")?;
        if input.paid_amount_cents > total {
            return Err("El importe recibido no puede superar el total de la venta.".into());
        }
        if total <= 0 {
            return Err("El total de la venta debe ser mayor que cero.".into());
        }

        let account_type = if input.payment_method == "CASH" { "CASH" } else { "BANK" };
        let account = if account_type == "CASH" {
            sqlx::query("SELECT a.id FROM financial_accounts a JOIN cash_register_sessions s ON s.account_id=a.id AND s.status='OPEN' WHERE a.account_type='CASH' AND a.is_active=1 ORDER BY a.id LIMIT 1")
                .fetch_optional(&mut *conn).await.map_err(|e| e.to_string())?
                .ok_or_else(|| "La caja no está abierta. El administrador debe abrir un turno antes de registrar ventas en efectivo.".to_string())?
        } else {
            sqlx::query("SELECT id FROM financial_accounts WHERE account_type='BANK' AND is_active=1 ORDER BY id LIMIT 1")
                .fetch_optional(&mut *conn).await.map_err(|e| e.to_string())?
                .ok_or_else(|| "No hay una cuenta de Banco activa configurada.".to_string())?
        };
        let account_id: i64 = account.get("id");
        let sold_at: String = sqlx::query_scalar("SELECT strftime('%Y-%m-%dT%H:%M:%f','now','localtime')")
            .fetch_one(&mut *conn).await.map_err(|e| e.to_string())?;
        let sale_number = format!("VTA-LAN-{}", Uuid::new_v4().simple());

        let inserted = sqlx::query(
            "INSERT INTO sales(sale_number,sold_at,subtotal_cents,discount_cents,tax_cents,total_cents,status,notes,created_by,area_id,area_name_snapshot,discount_rule_id,discount_name_snapshot) \
             VALUES(?,?,?,?,? ,?,'DRAFT',NULL,?,?,?,?,?)"
        ).bind(sale_number.as_str()).bind(sold_at.as_str()).bind(subtotal).bind(discount_cents).bind(tax).bind(total)
         .bind(session.user_id).bind(area_id).bind(area_name.as_str()).bind(discount_rule_id).bind(discount_name.as_deref())
         .execute(&mut *conn).await.map_err(|e| e.to_string())?;
        let sale_id = inserted.last_insert_rowid();

        for (product_id, name, quantity, price, _cost, line_total) in &lines {
            sqlx::query(
                "INSERT INTO sale_items(sale_id,inventory_item_id,item_name_snapshot,quantity,unit_price_cents,cost_cents,line_discount_cents,line_total_cents) \
                 VALUES(?,?,?,?,?,0,0,?)"
            ).bind(sale_id).bind(*product_id).bind(name.as_str()).bind(*quantity).bind(*price).bind(*line_total)
             .execute(&mut *conn).await.map_err(|e| e.to_string())?;
        }

        for (tax_id, tax_name, rate, mode, amount) in &tax_lines {
            sqlx::query("INSERT INTO sale_tax_lines(sale_id,tax_rule_id,tax_name_snapshot,rate_basis_points,calculation_mode,taxable_base_cents,tax_cents) VALUES(?,?,?,?,?,?,?)")
                .bind(sale_id).bind(*tax_id).bind(tax_name.as_str()).bind(*rate).bind(mode.as_str()).bind(taxable_base).bind(*amount)
                .execute(&mut *conn).await.map_err(|e| e.to_string())?;
        }

        // El trigger de SQLite descuenta existencias y registra Kardex al completar.
        sqlx::query("UPDATE sales SET status='COMPLETED',updated_at=strftime('%Y-%m-%dT%H:%M:%f','now') WHERE id=?")
            .bind(sale_id).execute(&mut *conn).await.map_err(|e| e.to_string())?;
        sqlx::query(
            "INSERT INTO sale_payments(sale_id,account_id,payment_method,amount_cents,reference_number,paid_at,status,created_by) \
             VALUES(?,?,?,?,?,?,'POSTED',?)"
        ).bind(sale_id).bind(account_id).bind(input.payment_method.as_str()).bind(input.paid_amount_cents)
         .bind(input.reference.as_deref().map(|v| v.trim()).filter(|v| !v.is_empty()))
         .bind(sold_at.as_str()).bind(session.user_id)
         .execute(&mut *conn).await.map_err(|e| e.to_string())?;

        sqlx::query("INSERT INTO lan_sale_requests(request_id,seller_id,sale_id) VALUES(?,?,?)")
            .bind(request_id.as_str()).bind(session.user_id).bind(sale_id)
            .execute(&mut *conn).await.map_err(|e| e.to_string())?;

        let receipt_items: Vec<Value> = lines.iter().map(|(product_id,name,quantity,price,_cost,line_total)| json!({
            "product_id":product_id,"name":name,"quantity":quantity,
            "unit_price_cents":price,"line_total_cents":line_total
        })).collect();
        Ok(json!({
            "ok":true,"duplicate":false,"sale_id":sale_id,"sale_number":sale_number,
            "total_cents":total,"paid_cents":input.paid_amount_cents,
            "discount_cents":discount_cents,"tax_cents":tax,"area_name":area_name,
            "balance_cents":total-input.paid_amount_cents,"sold_at":sold_at,
            "payment_method":input.payment_method,"items":receipt_items,
            "seller":{"id":session.user_id,"full_name":session.full_name}
        }))
    }.await;

    match result {
        Ok(value) => {
            if sqlx::query("COMMIT").execute(&mut *conn).await.is_err() {
                let _ = sqlx::query("ROLLBACK").execute(&mut *conn).await;
                HttpResponse::json("500 Internal Server Error", json!({"ok":false,"error":"No se pudo confirmar la venta."}))
            } else {
                HttpResponse::json("201 Created", value)
            }
        }
        Err(error) => {
            let _ = sqlx::query("ROLLBACK").execute(&mut *conn).await;
            HttpResponse::json("422 Unprocessable Entity", json!({"ok":false,"error":error}))
        }
    }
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
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#172b25"><title>Punto de venta · MenuCraft</title>
<style>
[hidden]{display:none!important}
:root{font-family:system-ui,-apple-system,sans-serif;color:#172b25;background:#f4f7f4}*{box-sizing:border-box}body{margin:0;padding-bottom:32px}button,input,select{font:inherit}button{cursor:pointer}header{background:#172b25;color:white;padding:13px 16px;position:sticky;top:0;z-index:4}.top{max-width:960px;margin:auto;display:flex;justify-content:space-between;align-items:center;gap:12px}.brand{display:flex;align-items:center;gap:10px;font-weight:800}.mark{width:38px;height:38px;border-radius:12px;background:#dcebe1;color:#24664e;display:grid;place-items:center}.sub{font-size:10px;color:#c0d1c7;letter-spacing:1px}.pill{font-size:11px;border:1px solid #496458;border-radius:99px;padding:7px 10px;color:#d9e8de}main{max-width:960px;margin:auto;padding:20px 15px}h1{font-size:25px;margin:4px 0}.intro{font-size:13px;color:#718078;margin:5px 0 17px}.panel{background:white;border:1px solid #e3eae5;border-radius:17px;padding:16px}.login-wrap{max-width:420px;margin:8vh auto}.login-wrap h1{font-size:23px}.field{display:grid;gap:6px;margin:13px 0}.field label{font-size:12px;font-weight:700;color:#526259}.field input,.field select,.search{width:100%;border:1px solid #dfe7e1;border-radius:12px;background:white;padding:13px;font-size:15px;outline:none;min-height:46px}.primary{width:100%;border:0;border-radius:12px;background:#24664e;color:white;font-weight:750;padding:14px;margin-top:10px;min-height:48px}.primary:disabled{opacity:.55;cursor:wait}.error{font-size:12px;color:#a43b36;line-height:1.45;min-height:18px}.muted{font-size:11px;color:#89968e}.search{margin:4px 0 0}.filters{display:flex;gap:8px;overflow:auto;padding:13px 0 17px}.filter{white-space:nowrap;border:1px solid #dfe7e1;background:white;border-radius:99px;padding:9px 13px;font-size:12px;color:#59685f;min-height:38px}.filter.active{background:#e3eee7;border-color:#c8ddce;color:#24664e;font-weight:700}.layout{display:grid;grid-template-columns:1fr;gap:15px}.panel-head{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:13px}.panel-head strong{font-size:14px}.products{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.product{border:1px solid #e7ede8;border-radius:13px;padding:12px;min-width:0}.product-photo{height:112px;margin:-2px -2px 9px;border-radius:9px;overflow:hidden;background:#f2f6f2;display:grid;place-items:center}.product-photo img{width:100%;height:100%;object-fit:cover;display:block}.product-photo-empty{font-size:30px;color:#9baa9f}.product-name{font-size:13px;font-weight:700;line-height:1.3;min-height:34px;overflow-wrap:anywhere}.product-meta{font-size:10px;color:#89968e;margin:5px 0 10px}.product-bottom{display:flex;align-items:center;justify-content:space-between;gap:6px}.price{font-size:13px;font-weight:800;color:#24664e}.add{border:0;border-radius:9px;background:#e5f0e8;color:#24664e;font-weight:800;font-size:19px;width:42px;height:42px}.empty{border:1px dashed #d9e3dc;background:#fafcfb;border-radius:13px;padding:22px 15px;text-align:center;grid-column:1/-1}.empty b{display:block;font-size:14px;margin-bottom:6px}.empty p{font-size:12px;line-height:1.55;color:#7b8981;margin:0}.cart-line{display:grid;grid-template-columns:1fr auto;gap:6px;padding:12px 0;border-bottom:1px solid #edf1ee}.cart-name{font-size:12px;font-weight:700}.cart-price{font-size:11px;color:#7a887f;margin-top:3px}.qty{display:flex;align-items:center;gap:8px}.qty button{width:38px;height:38px;border:1px solid #e0e8e2;background:white;border-radius:9px;color:#28664f;font-weight:800}.qty span{font-size:12px;font-weight:700;min-width:16px;text-align:center}.total{display:flex;justify-content:space-between;align-items:center;padding-top:15px;font-size:13px}.total strong{font-size:22px}.checkout{margin-top:15px;border-top:1px solid #edf1ee;padding-top:12px}.checkout .field{margin:9px 0}.checkout .field input,.checkout .field select{font-size:14px;padding:11px}.commercial-breakdown{display:grid;gap:5px;padding:9px 0;color:#728077;font-size:11px}.commercial-breakdown div{display:flex;justify-content:space-between;gap:8px}.commercial-breakdown b{color:#30483b}.notice{font-size:11px;color:#839087;line-height:1.5;text-align:center;margin:16px 5px}.state{font-size:11px;color:#829087;margin:10px 0 0;min-height:16px}.success{background:#e8f5ec;color:#24633b;border-radius:12px;padding:12px;font-size:12px;line-height:1.5;margin:12px 0}.cash-modal-overlay{position:fixed;inset:0;z-index:20;background:rgba(15,29,23,.68);display:grid;place-items:center;padding:18px}.cash-modal-card{width:min(100%,430px);background:#fff;border-radius:18px;padding:22px;box-shadow:0 20px 70px rgba(0,0,0,.25)}.cash-modal-card h2{font-size:20px;margin:0 0 9px}.cash-modal-card p{font-size:13px;line-height:1.6;color:#68776e;margin:0 0 15px}.cash-modal-card .primary{margin-top:8px}.cash-modal-card .sale-success-total{font-size:23px;font-weight:850;color:#24664e;margin:10px 0}body.customer-menu .seller-summary,body.customer-menu .cart,body.customer-menu .seller-header{display:none!important}body.customer-menu .layout{display:block}body.customer-menu .products{grid-template-columns:repeat(3,minmax(0,1fr))}body.customer-menu .product{padding:14px}body.customer-menu .product-photo{height:190px}body.customer-menu .product-name{font-size:16px;min-height:auto}body.customer-menu .price{font-size:17px}body.customer-menu .add{display:none}.seller-menu-heading{display:flex;justify-content:space-between;align-items:center;gap:12px}.menu-mode-button{border:1px solid #cbdcd0;background:#e7f1e9;color:#24664e;border-radius:10px;padding:10px 13px;font-size:12px;font-weight:750;min-height:42px;white-space:nowrap}body.customer-menu .seller-menu-heading h1{color:#24664e}body.customer-menu .intro{font-size:14px}body.customer-menu .product-bottom{justify-content:flex-start}body.customer-menu .product-meta{font-size:11px}body.customer-menu .product-meta:nth-of-type(4){display:none}@media(max-width:560px){body.customer-menu .products{grid-template-columns:repeat(2,minmax(0,1fr))}body.customer-menu .product-photo{height:135px}.seller-menu-heading{align-items:flex-start;flex-direction:column}}.logout{background:transparent;border:1px solid #496458;color:#e5eee8;border-radius:10px;padding:8px 11px;font-size:11px}.seller-summary{background:#fff;border:1px solid #e3eae5;border-radius:15px;padding:13px;margin:12px 0 15px}.seller-summary-head{display:flex;justify-content:space-between;gap:8px;font-size:12px;margin-bottom:10px}.seller-summary-head span{font-size:10px;color:#89968e}.seller-summary-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}.seller-summary-metrics div{background:#f6f9f6;border-radius:10px;padding:9px}.seller-summary-metrics small{display:block;font-size:9px;color:#7a887f}.seller-summary-metrics b{display:block;font-size:13px;margin-top:4px}.seller-summary-detail{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px}.seller-summary-detail h3{font-size:10px;margin:0 0 6px}.seller-summary-detail p{font-size:10px;color:#6d7b72;margin:5px 0}.seller-summary-detail strong{color:#24664e}@media(max-width:560px){.seller-summary-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.seller-summary-detail{grid-template-columns:1fr}}.seller-name{font-size:11px;color:#dce9e1;text-align:right}.seller-name b{display:block;color:white;font-size:12px}.seller-header{display:flex;align-items:center;gap:12px;min-width:0}.logout{min-height:40px;font-weight:700}.logout:disabled{opacity:.55;cursor:wait}@media(max-width:420px){.top{gap:7px}.brand{font-size:14px}.seller-header{gap:7px}.seller-name{font-size:9px}.seller-name b{font-size:11px}.logout{padding:8px 9px}}
@media(min-width:680px){main{padding:25px 20px}.layout{grid-template-columns:minmax(0,1fr) 320px;align-items:start}.cart{position:sticky;top:88px}.products{grid-template-columns:repeat(3,minmax(0,1fr))}}
.product-select-overlay{position:fixed;inset:0;z-index:30;background:rgba(15,29,23,.72);display:grid;place-items:center;padding:16px}.product-select-card{width:min(100%,440px);max-height:92dvh;overflow:auto;background:#fff;border-radius:20px;padding:18px;box-shadow:0 24px 80px rgba(0,0,0,.3)}.product-select-head{display:flex;justify-content:space-between;align-items:center;gap:12px}.product-select-head h2{font-size:18px;margin:0}.product-select-close{width:40px;height:40px;border:0;border-radius:12px;background:#f0f4f1;font-size:24px;color:#31483b}.product-select-image{width:100%;height:210px;object-fit:cover;border-radius:14px;background:#f2f6f2;margin:12px 0}.product-select-image.empty{display:grid;place-items:center;font-size:48px}.product-select-price{font-size:19px;font-weight:850;color:#24664e}.product-select-stock{font-size:12px;color:#728077;margin:5px 0 12px}.product-select-qty{display:grid;grid-template-columns:52px minmax(0,1fr) 52px;gap:10px;align-items:center;margin:16px 0}.product-select-qty button{height:52px;border:1px solid #dfe7e1;border-radius:13px;background:#f7faf7;color:#24664e;font-size:25px;font-weight:800}.product-select-qty input{height:52px;width:100%;text-align:center;border:1px solid #dfe7e1;border-radius:13px;font-size:20px;font-weight:800}.product-select-subtotal{display:flex;justify-content:space-between;align-items:center;padding:12px 0;border-top:1px solid #edf1ee;font-size:13px}.product-select-subtotal strong{font-size:19px;color:#24664e}.product-select-error{font-size:12px;color:#a43b36;min-height:18px}.product-select-card .primary{margin-top:6px}</style></head><body>
<header><div class="top"><div class="brand"><span class="mark">M.</span><span>MenuCraft<div class="sub">PUNTO DE VENTA</div></span></div><div id="sellerHeader" hidden class="seller-header"><div class="seller-name"><b id="sellerName"></b>Vendedor conectado</div><button class="logout" id="logout" type="button">Salir</button></div><span class="pill" id="networkPill">● Red local</span></div></header>
<main id="loginView"><section class="panel login-wrap"><h1>Acceso de vendedor</h1><p class="intro">Inicia sesión con el usuario y la contraseña asignados por el administrador.</p><form id="loginForm"><div class="field"><label for="username">Usuario</label><input id="username" name="username" required autocomplete="username" maxlength="32" autocapitalize="none"></div><div class="field"><label for="password">Contraseña</label><input id="password" name="password" type="password" required autocomplete="current-password" maxlength="72"></div><button class="primary" id="loginButton" type="submit">Entrar al punto de venta</button><div class="error" id="loginError" role="alert"></div></form><p class="muted">El acceso funciona dentro de la red Wi-Fi del establecimiento.</p></section></main>
<main id="posView" hidden><div class="seller-menu-heading"><div><h1>Nueva venta</h1><p class="intro">Selecciona productos. El precio y las existencias se validan nuevamente al guardar.</p></div><button type="button" class="menu-mode-button" id="customerMenuMode">Mostrar menú al cliente</button></div>
 <section class="seller-summary" id="sellerSummary" aria-live="polite"><div class="seller-summary-head"><b>Mi jornada</b><span>Actualizando…</span></div></section>
<input class="search" id="search" type="search" placeholder="Buscar producto..." autocomplete="off" aria-label="Buscar producto">
<div class="filters" id="filters"></div>
<div class="layout"><section class="panel"><div class="panel-head"><strong>Productos disponibles</strong><span class="muted" id="productCount">Cargando…</span></div><div class="products" id="products"><div class="empty"><b>Conectando…</b><p>Consultando el catálogo de la computadora principal.</p></div></div><div class="state" id="catalogState" aria-live="polite"></div></section>
<aside class="panel cart"><div class="panel-head"><strong>Tu pedido</strong><span class="muted" id="itemCount">0 artículos</span></div><div id="cartLines"><div class="empty"><b>Carrito vacío</b><p>Añade productos para preparar la venta.</p></div></div><div class="total"><span>Total</span><strong id="cartTotal">0,00 CUP</strong></div>
<div class="checkout"><div class="field"><label for="saleArea">Área de venta</label><select id="saleArea" required><option value="">Selecciona el área de esta venta</option></select></div><div class="field"><label for="salePromotion">Promoción</label><select id="salePromotion"><option value="">Sin promoción</option></select></div><div class="commercial-breakdown" id="commercialBreakdown" aria-live="polite"></div><div class="field"><label for="paymentMethod">Forma de cobro</label><select id="paymentMethod" required><option value="CASH">Caja (efectivo)</option><option value="BANK_TRANSFER">Transferencia</option></select></div><div class="field"><label for="paidAmount">Importe recibido (CUP)</label><input id="paidAmount" type="number" min="0.01" step="0.01" inputmode="decimal"></div><div class="field"><label for="reference">Referencia (opcional)</label><input id="reference" maxlength="80" placeholder="Número de operación"></div><button class="primary" id="confirmSale" type="button" disabled>Confirmar venta</button><div id="saleMessage" aria-live="polite"></div></div></aside></div>
<p class="notice">Cada venta se registra en el área seleccionada y se cobra únicamente por Caja (efectivo) o Transferencia.</p></main>
<div class="cash-modal-overlay" id="cashGateModal" hidden><section class="cash-modal-card" role="dialog" aria-modal="true" aria-labelledby="cashGateTitle"><h2 id="cashGateTitle">Caja y jornada sin abrir</h2><p id="cashGateMessage">El administrador debe abrir la caja e iniciar el día desde la computadora principal. Hasta entonces no se pueden registrar ventas.</p><button class="primary" id="refreshCashGate" type="button">Comprobar nuevamente</button></section></div>
<div class="cash-modal-overlay" id="saleSuccessModal" hidden><section class="cash-modal-card" role="dialog" aria-modal="true" aria-labelledby="saleSuccessTitle"><h2 id="saleSuccessTitle">¡Venta realizada!</h2><div id="saleSuccessDetails"></div><button class="primary" id="closeSaleSuccess" type="button">Aceptar</button></section></div>
<div class="product-select-overlay" id="productSelectModal" hidden><section class="product-select-card" role="dialog" aria-modal="true" aria-labelledby="productSelectName"><div class="product-select-head"><h2 id="productSelectName">Seleccionar producto</h2><button class="product-select-close" id="closeProductSelect" type="button" aria-label="Cerrar">×</button></div><img id="productSelectImage" class="product-select-image" alt=""><div class="product-select-price" id="productSelectPrice"></div><div class="product-select-stock" id="productSelectStock"></div><label class="muted" for="productSelectQty">Cantidad</label><div class="product-select-qty"><button type="button" id="productQtyMinus" aria-label="Disminuir cantidad">−</button><input id="productSelectQty" type="number" min="0.001" step="1" value="1" inputmode="decimal"><button type="button" id="productQtyPlus" aria-label="Aumentar cantidad">+</button></div><div class="product-select-subtotal"><span>Subtotal</span><strong id="productSelectSubtotal">0,00 CUP</strong></div><div class="product-select-error" id="productSelectError" role="status"></div><button class="primary" id="addSelectedProduct" type="button">Añadir al carrito</button></section></div>
<script>
const $=id=>document.getElementById(id),money=c=>new Intl.NumberFormat('es-CU',{style:'currency',currency:'CUP'}).format((Number(c)||0)/100),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let token=sessionStorage.getItem('mc_lan_token')||'',seller=null,products=[],cart=new Map(),category='Todos',selectedProductId=null,pendingSale=null,pendingBlocked=false,submitting=false,cashStatus={open:false},commercial={areas:[],discounts:[],taxes:[]};
const invitedUsername=new URLSearchParams(location.search).get('usuario');
if(invitedUsername && invitedUsername.length<=32){$('username').value=invitedUsername;$('password').focus();}
const newRequestId=()=>{if(window.crypto&&typeof window.crypto.randomUUID==='function')return window.crypto.randomUUID();return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const r=Math.random()*16|0;return(c==='x'?r:(r&3|8)).toString(16);});};
function buildSaleRequest(sale){return {request_id:sale.request_id,items:(sale.items||[]).map(item=>({product_id:Number(item.product_id),quantity:Number(item.quantity)})),payment_method:sale.payment_method,paid_amount_cents:Number(sale.paid_amount_cents),reference:sale.reference??null,area_id:sale.area_id??null,discount_rule_id:sale.discount_rule_id??null};}
async function api(path,options={}){const headers={'Content-Type':'application/json',...(options.headers||{})};if(token)headers.Authorization='Bearer '+token;const response=await fetch(path,{...options,headers,cache:'no-store'});const data=await response.json().catch(()=>({}));if(response.status===401&&path!=='/api/login'){logout(false);throw Error(data.error||'La sesión terminó.');}if(!response.ok){const error=new Error(data.error||'No se pudo completar la operación.');error.status=response.status;throw error;}return data;}
function showPos(){ $('loginView').hidden=true;$('posView').hidden=false;$('sellerHeader').hidden=false;$('networkPill').hidden=true;$('sellerName').textContent=seller?.full_name||'Vendedor';$('loginError').textContent='';$('password').value='';}
async function refreshCashStatus(){try{cashStatus=await api('/api/cash/status');}catch(error){cashStatus={open:false};$('cashGateMessage').textContent='No se pudo comprobar la apertura de caja. Verifica la conexión con la computadora. '+error.message;}const blocked=!cashStatus.open;$('cashGateModal').hidden=!blocked;if(blocked){$('cashGateMessage').textContent='La caja está cerrada y el día no ha sido abierto. El administrador debe abrir la caja e iniciar la jornada desde Caja y Banco en la computadora principal. Hasta entonces no se pueden registrar ventas.';}if($('confirmSale'))renderCart();return cashStatus;}
function showLogin(){ $('cashGateModal').hidden=true;$('saleSuccessModal').hidden=true;cashStatus={open:false};$('loginView').hidden=false;$('posView').hidden=true;$('sellerHeader').hidden=true;$('networkPill').hidden=false;$('sellerName').textContent='';$('search').value='';$('products').innerHTML='';$('filters').innerHTML='';$('cartLines').innerHTML='<div class="empty"><b>Carrito vacío</b><p>Añade productos para preparar la venta.</p></div>';$('cartTotal').textContent=money(0);$('itemCount').textContent='0 artículos';}
async function restorePending(){let saved=null;try{saved=JSON.parse(localStorage.getItem('mc_pending_sale')||'null');}catch{localStorage.removeItem('mc_pending_sale');}pendingSale=null;pendingBlocked=false;cart.clear();if(saved&&Array.isArray(saved.items)){if(Number(saved.seller_id)===Number(seller?.id)){pendingSale=saved;cart=new Map(saved.items.map(i=>[Number(i.product_id),Number(i.quantity)]));}else{pendingBlocked=true;}}}
async function login(username,password){const result=await api('/api/login',{method:'POST',body:JSON.stringify({username,password})});token=result.token;seller=result.seller;sessionStorage.setItem('mc_lan_token',token);await restorePending();showPos();await loadCommercial();await refreshCashStatus();if(pendingSale){$('saleArea').value=String(pendingSale.area_id||commercial.areas[0]?.id||'');pendingSale.area_id=Number($('saleArea').value)||null;$('salePromotion').value=String(pendingSale.discount_rule_id||'');pendingSale.payment_method=pendingSale.payment_method==='CASH'?'CASH':'BANK_TRANSFER';$('paymentMethod').value=pendingSale.payment_method;$('paidAmount').value=(Number(pendingSale.paid_amount_cents||0)/100).toFixed(2);$('paidAmount').dataset.edited='1';$('reference').value=pendingSale.reference||'';renderPromotionOptions();localStorage.setItem('mc_pending_sale',JSON.stringify(pendingSale));}await loadCatalog();await loadSellerSummary();renderCart();if(pendingSale){$('saleArea').disabled=true;$('salePromotion').disabled=true;$('paymentMethod').disabled=true;$('paidAmount').disabled=true;$('reference').disabled=true;$('confirmSale').textContent='Reintentar registro';}if(pendingBlocked)showSaleMessage('Hay una venta pendiente de otro usuario en este teléfono. Cierra sesión e inicia con el vendedor que la comenzó.',false);else if(pendingSale)showSaleMessage('Hay una venta pendiente. Pulsa Reintentar registro para consultar el resultado sin duplicarla.',false);}
async function logout(callServer=true){const button=$('logout');if(button){button.disabled=true;button.textContent='Saliendo…';}const old=token;try{if(callServer&&old){await fetch('/api/logout',{method:'POST',headers:{Authorization:'Bearer '+old},cache:'no-store'});}}catch{}finally{token='';seller=null;sessionStorage.removeItem('mc_lan_token');cart.clear();products=[];category='Todos';pendingSale=null;pendingBlocked=false;submitting=false;$('saleArea').disabled=false;$('salePromotion').disabled=false;$('paymentMethod').disabled=false;$('paidAmount').disabled=false;$('reference').disabled=false;$('password').value='';$('loginError').textContent='';$('loginButton').disabled=false;showLogin();if(button){button.disabled=false;button.textContent='Salir';}}}
$('loginForm').addEventListener('submit',async e=>{e.preventDefault();const b=$('loginButton');b.disabled=true;b.textContent='Verificando…';$('loginError').textContent='';try{await login($('username').value.trim(),$('password').value);}catch(err){$('loginError').textContent=err.message;}finally{b.disabled=false;b.textContent='Entrar al punto de venta';$('password').value='';}});
$('logout').addEventListener('click',()=>logout());
$('customerMenuMode').addEventListener('click',()=>{const active=document.body.classList.toggle('customer-menu');$('customerMenuMode').textContent=active?'Volver al punto de venta':'Mostrar menú al cliente';$('posView').querySelector('h1').textContent=active?'Menú del restaurante':'Nueva venta';window.scrollTo({top:0,behavior:'smooth'});});
function renderFilters(){const cats=['Todos',...new Set(products.map(p=>p.category||'Otros'))];$('filters').innerHTML=cats.map(c=>'<button class="filter '+(category===c?'active':'')+'" data-category="'+esc(c)+'" type="button">'+esc(c)+'</button>').join('');}
function renderProducts(){const q=$('search').value.trim().toLocaleLowerCase();const rows=products.filter(p=>(category==='Todos'||p.category===category)&&(!q||(p.name+' '+p.category).toLocaleLowerCase().includes(q)));$('productCount').textContent=rows.length+' de '+products.length+' producto(s)';$('products').innerHTML=rows.length?rows.map(p=>{const qty=cart.get(p.id)||0,stock=Number(p.stock)||0,noPrice=Number(p.sale_price_cents)<=0,unavailable=stock<=0,disabled=unavailable||noPrice||qty>=stock;return '<article class="product" data-select-product="'+p.id+'" role="button" tabindex="'+(disabled||document.body.classList.contains('customer-menu')?'-1':'0')+'" aria-label="Seleccionar '+esc(p.name)+'">'+(p.image_url?'<div class="product-photo"><img src="'+esc(p.image_url)+'" alt="'+esc(p.name)+'" loading="lazy" decoding="async"></div>':'<div class="product-photo product-photo-empty">🍽️</div>')+'<div class="product-name">'+esc(p.name)+'</div><div class="product-meta">'+esc(p.category)+' · '+esc(p.unit)+'</div><div class="product-meta">'+(noPrice?'<b>Sin precio</b>':unavailable?'<b>Agotado</b>':'Disponible: <b>'+Number(stock.toFixed(Number(p.decimal_places)||0)).toLocaleString('es-CU')+' '+esc(p.unit)+'</b>')+'</div><div class="product-bottom"><span class="price">'+(noPrice?'Sin precio':money(p.sale_price_cents))+'</span><button class="add" type="button" data-add="'+p.id+'" '+(disabled||document.body.classList.contains('customer-menu')?'disabled':'')+' aria-label="Seleccionar '+esc(p.name)+'">'+(disabled?'—':'+')+'</button></div></article>';}).join(''):'<div class="empty"><b>'+(products.length?'No hay coincidencias':'No hay productos disponibles')+'</b><p>'+(products.length?'Prueba otra búsqueda o categoría.':'No existen productos activos con precio de venta y existencia disponible. El administrador debe revisar el inventario.')+'</p></div>';}
function calculateCart(){let subtotal=0;for(const [id,q] of cart){const p=products.find(x=>x.id===id);if(p)subtotal+=Math.round(p.sale_price_cents*q);}const areaId=Number($('saleArea').value)||0,rule=commercial.discounts.find(d=>String(d.id)===$('salePromotion').value),discount=rule?(rule.discount_type==='PERCENT'?Math.round(subtotal*Number(rule.value)/10000):Number(rule.value)):0,discountFinal=rule&&rule.max_discount_cents!=null?Math.min(discount,Number(rule.max_discount_cents)):discount,base=Math.max(0,subtotal-discountFinal),inclusive=commercial.taxes.filter(t=>t.calculation_mode==='INCLUSIVE'),exclusive=commercial.taxes.filter(t=>t.calculation_mode!=='INCLUSIVE'),rate=inclusive.reduce((n,t)=>n+Number(t.rate_basis_points),0),included=rate>0?Math.round(base*rate/(10000+rate)):0,taxable=base-included,exclusiveTax=exclusive.reduce((n,t)=>n+Math.round(taxable*Number(t.rate_basis_points)/10000),0),taxTotal=included+exclusiveTax;return {subtotal,discount:discountFinal,taxTotal,total:base+exclusiveTax,areaId,rule};}
function renderCart(){let count=0,totalUnits=0;for(const [id,q] of cart){if(products.find(x=>x.id===id)){count++;totalUnits+=q;}}const totals=calculateCart();$('itemCount').textContent=count+' producto(s) · '+Number(totalUnits).toLocaleString('es-CU',{maximumFractionDigits:4})+' unidades';$('cartTotal').textContent=money(totals.total);$('commercialBreakdown').innerHTML='<div><span>Subtotal</span><b>'+money(totals.subtotal)+'</b></div><div><span>Descuentos</span><b>'+money(totals.discount)+'</b></div><div><span>Impuestos</span><b>'+money(totals.taxTotal)+'</b></div>';if(!$('paidAmount').dataset.edited)$('paidAmount').value=(totals.total/100).toFixed(2);$('confirmSale').disabled=count===0||!totals.areaId||submitting||pendingBlocked||!cashStatus.open;$('cartLines').innerHTML=count?[...cart].map(([id,q])=>{const p=products.find(x=>x.id===id);return p?'<div class="cart-line"><div><div class="cart-name">'+esc(p.name)+'</div><div class="cart-price">'+money(p.sale_price_cents)+' c/u</div></div><div class="qty"><button data-dec="'+id+'" type="button" aria-label="Reducir">−</button><span>'+q+'</span><button data-inc="'+id+'" type="button" aria-label="Aumentar">+</button></div></div>':''}).join(''):'<div class="empty"><b>Carrito vacío</b><p>Añade productos para preparar la venta.</p></div>'; }
function renderPromotionOptions(){const areaId=Number($('saleArea').value)||0,selected=$('salePromotion').value,available=commercial.discounts.filter(d=>d.scope==='ALL'||(d.scope==='AREA'&&Number(d.scope_id)===areaId));$('salePromotion').innerHTML='<option value="">Sin promoción</option>'+available.map(d=>'<option value="'+d.id+'">'+esc(d.name)+'</option>').join('');if(available.some(d=>String(d.id)===selected))$('salePromotion').value=selected;}
async function loadCommercial(){try{commercial=await api('/api/commercial');$('saleArea').innerHTML='<option value="">Selecciona el área de esta venta</option>'+(commercial.areas||[]).map(a=>'<option value="'+a.id+'">'+esc(a.name)+'</option>').join('');if(!commercial.areas.length)throw Error('No hay áreas activas. El administrador debe configurar un área.');renderPromotionOptions();}catch(error){showSaleMessage(error.message,false);}}
$('saleArea').addEventListener('change',()=>{renderPromotionOptions();renderCart();});$('salePromotion').addEventListener('change',renderCart);
function productStep(p){return 1/Math.pow(10,Math.max(0,Math.min(4,Number(p?.decimal_places)||0)));}
function updateProductModal(){const p=products.find(x=>x.id===selectedProductId);if(!p)return;const q=Number($('productSelectQty').value)||0;const step=productStep(p);$('productSelectSubtotal').textContent=money(Math.round(q*Number(p.sale_price_cents||0)));$('productSelectError').textContent=q<=0?'Introduce una cantidad mayor que cero.':q>Math.max(0,Number(p.stock)-(cart.get(p.id)||0))?'La cantidad supera las existencias disponibles.':'';$('productQtyMinus').disabled=q<=step;$('productQtyPlus').disabled=q+step>Math.max(0,Number(p.stock)-(cart.get(p.id)||0))+1e-9;$('addSelectedProduct').disabled=q<=0||q>Math.max(0,Number(p.stock)-(cart.get(p.id)||0))+1e-9;}
function openProductModal(id){if(document.body.classList.contains('customer-menu'))return;const p=products.find(x=>x.id===Number(id));if(!p||Number(p.stock)<=0||Number(p.sale_price_cents)<=0)return;selectedProductId=p.id;const step=productStep(p),remaining=Math.max(0,Number(p.stock)-(cart.get(p.id)||0));if(remaining<=0)return;$('productSelectName').textContent=p.name;$('productSelectImage').hidden=!p.image_url;$('productSelectImage').src=p.image_url||'';$('productSelectImage').alt=p.name;$('productSelectPrice').textContent=money(p.sale_price_cents)+' / '+p.unit;$('productSelectStock').textContent='Disponible para añadir: '+Number(remaining).toLocaleString('es-CU',{maximumFractionDigits:4})+' '+p.unit;$('productSelectQty').step=String(step);$('productSelectQty').min=String(step);$('productSelectQty').value=String(Math.min(1,remaining));$('productSelectError').textContent='';$('productSelectModal').hidden=false;updateProductModal();$('productSelectQty').focus();}
function closeProductModal(){$('productSelectModal').hidden=true;selectedProductId=null;}
$('products').addEventListener('click',e=>{const card=e.target.closest('[data-select-product]');if(!card)return;const p=products.find(x=>x.id===Number(card.dataset.selectProduct));if(!p||Number(p.stock)<=0||Number(p.sale_price_cents)<=0)return;openProductModal(p.id);});
$('products').addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches('[data-select-product]')){e.preventDefault();openProductModal(Number(e.target.dataset.selectProduct));}});
$('closeProductSelect').addEventListener('click',closeProductModal);$('productSelectModal').addEventListener('click',e=>{if(e.target.id==='productSelectModal')closeProductModal();});$('productSelectQty').addEventListener('input',updateProductModal);
$('productQtyMinus').addEventListener('click',()=>{const p=products.find(x=>x.id===selectedProductId);if(!p)return;const step=productStep(p);$('productSelectQty').value=String(Math.max(step,(Number($('productSelectQty').value)||step)-step));updateProductModal();});
$('productQtyPlus').addEventListener('click',()=>{const p=products.find(x=>x.id===selectedProductId);if(!p)return;const step=productStep(p);$('productSelectQty').value=String(Math.min(Number(p.stock),(Number($('productSelectQty').value)||0)+step));updateProductModal();});
$('addSelectedProduct').addEventListener('click',()=>{const p=products.find(x=>x.id===selectedProductId),q=Number($('productSelectQty').value);if(!p||!Number.isFinite(q)||q<=0||q>Math.max(0,Number(p.stock)-(cart.get(p.id)||0))){updateProductModal();return;}const next=(cart.get(p.id)||0)+q;if(next>Number(p.stock)+1e-9){$('productSelectError').textContent='La cantidad total del carrito supera las existencias disponibles.';return;}cart.set(p.id,Number(next.toFixed(4)));closeProductModal();renderCart();renderProducts();});
$('cartLines').addEventListener('click',e=>{const inc=e.target.closest('[data-inc]'),dec=e.target.closest('[data-dec]');if(!inc&&!dec)return;const id=Number((inc||dec).dataset[inc?'inc':'dec']),p=products.find(x=>x.id===id),step=productStep(p),n=(cart.get(id)||0)+(inc?step:-step);if(n<=0)cart.delete(id);else if(p&&n<=Number(p.stock)+1e-9)cart.set(id,Number(n.toFixed(4)));else{showSaleMessage('La cantidad supera la existencia disponible.',false);return;}renderCart();renderProducts();});
$('filters').addEventListener('click',e=>{const b=e.target.closest('[data-category]');if(!b)return;category=b.dataset.category;renderFilters();renderProducts();});
$('search').addEventListener('input',renderProducts);
function renderSellerSummary(data){
 const box=$('sellerSummary');if(!box)return;
 const s=data.summary||{},moneyValue=n=>money(Number(n)||0);
 const top=(data.top_products||[]).map(p=>'<p>'+esc(p.name)+' · '+Number(p.quantity).toLocaleString('es-CU')+' <strong>'+moneyValue(p.total_cents)+'</strong></p>').join('')||'<p>Aún no hay productos vendidos hoy.</p>';
 const recent=(data.recent_sales||[]).map(v=>'<p>'+esc(v.sale_number)+' · '+moneyValue(v.total_cents)+'</p>').join('')||'<p>Sin ventas registradas.</p>';
 box.innerHTML='<div class="seller-summary-head"><b>Mi jornada · '+esc(data.seller?.full_name||'')+'</b><span>Solo tus operaciones de hoy</span></div><div class="seller-summary-metrics"><div><small>Ventas</small><b>'+Number(s.sales_count||0)+'</b></div><div><small>Importe vendido</small><b>'+moneyValue(s.total_cents)+'</b></div><div><small>Cobrado</small><b>'+moneyValue(s.collected_cents)+'</b></div><div><small>Pendiente</small><b>'+moneyValue(s.pending_cents)+'</b></div></div><div class="seller-summary-detail"><div><h3>Más vendidos hoy</h3>'+top+'</div><div><h3>Últimas operaciones</h3>'+recent+'</div></div>';
}
async function loadSellerSummary(){try{const data=await api('/api/seller/summary');renderSellerSummary(data);}catch(error){const box=$('sellerSummary');if(box)box.innerHTML='<div class="seller-summary-head"><b>Mi jornada</b><span>'+esc(error.message)+'</span></div>';}}
async function loadCatalog(){try{const data=await api('/api/catalog');products=data.items||[];for(const [id,qty] of [...cart]){const p=products.find(x=>x.id===id);if(!p||Number(p.stock)<=0)cart.delete(id);else if(qty>Number(p.stock))cart.set(id,Number(p.stock));}renderFilters();renderProducts();renderCart();$('catalogState').textContent='Catálogo sincronizado con la computadora. Las ventas se registran directamente en su base de datos.';}catch(error){$('catalogState').textContent='No se pudo actualizar el catálogo: '+error.message;}}
$('paidAmount').addEventListener('input',()=>{$('paidAmount').dataset.edited='1';});
function showSaleMessage(message,ok){$('saleMessage').innerHTML='<div class="'+(ok?'success':'error')+'">'+esc(message)+'</div>';}
function showSaleSuccess(result){
 const balance=Number(result.balance_cents??(result.total_cents-result.paid_cents));
 const items=(result.items||[]).map(item=>'<div class="cart-line"><div><div class="cart-name">'+esc(item.name)+' × '+Number(item.quantity).toLocaleString('es-CU')+'</div><div class="cart-price">'+money(item.unit_price_cents)+' por unidad</div></div><b>'+money(item.line_total_cents)+'</b></div>').join('');
 $('saleSuccessDetails').innerHTML='<p>Comprobante: <b>'+esc(result.sale_number)+'</b></p><p>Vendedor: <b>'+esc(result.seller?.full_name||seller?.full_name||'')+'</b><br>Área: <b>'+esc(result.area_name||'')+'</b></p>'+items+'<div class="sale-success-total">'+money(result.total_cents)+'</div><p>Cobrado: <b>'+money(result.paid_cents)+'</b><br>Pendiente: <b>'+money(balance)+'</b><br>Forma de cobro: <b>'+(result.payment_method==='CASH'?'Efectivo':'Transferencia')+'</b></p><div class="success">La venta quedó guardada en la base de datos de la computadora.</div>';
 $('saleSuccessModal').hidden=false;
}
$('confirmSale').addEventListener('click',async()=>{if(submitting||!cart.size||pendingBlocked)return;if(!cashStatus.open){await refreshCashStatus();return;}if(!pendingSale){const totals=calculateCart(),total=totals.total,paid=Math.round(Number($('paidAmount').value)*100);if(!totals.areaId){showSaleMessage('Selecciona el área donde se realizó esta venta.',false);return;}if(!Number.isSafeInteger(paid)||paid<=0||paid>total){showSaleMessage('El importe recibido debe ser mayor que cero y no superar el total.',false);return;}pendingSale={request_id:newRequestId(),seller_id:seller.id,items:[...cart].map(([product_id,quantity])=>({product_id,quantity})),payment_method:$('paymentMethod').value,paid_amount_cents:paid,reference:$('reference').value.trim()||null,area_id:totals.areaId,discount_rule_id:totals.rule?.id??null};localStorage.setItem('mc_pending_sale',JSON.stringify(pendingSale));$('saleArea').disabled=true;$('salePromotion').disabled=true;$('paymentMethod').disabled=true;$('paidAmount').disabled=true;$('reference').disabled=true;}submitting=true;$('confirmSale').disabled=true;$('confirmSale').textContent='Guardando venta…';try{const result=await api('/api/sales',{method:'POST',body:JSON.stringify(buildSaleRequest(pendingSale))});const balance=Number(result.balance_cents??(result.total_cents-result.paid_cents));showSaleMessage('Venta '+result.sale_number+' registrada correctamente.',true);showSaleSuccess(result);cart.clear();pendingSale=null;localStorage.removeItem('mc_pending_sale');$('saleArea').disabled=false;$('salePromotion').disabled=false;$('paymentMethod').disabled=false;$('paidAmount').disabled=false;$('reference').disabled=false;$('reference').value='';$('paidAmount').dataset.edited='';await loadCatalog();await loadSellerSummary();renderCart();}catch(error){if(/caja está cerrada|jornada no ha comenzado|abrir la caja/i.test(error.message||''))await refreshCashStatus();if(error.status===400||error.status===422){pendingSale=null;localStorage.removeItem('mc_pending_sale');$('saleArea').disabled=false;$('salePromotion').disabled=false;$('paymentMethod').disabled=false;$('paidAmount').disabled=false;$('reference').disabled=false;}showSaleMessage(error.message+(pendingSale?' Puedes volver a intentar sin duplicar la venta.':' Revisa el pedido y vuelve a confirmarlo.'),false);}finally{submitting=false;$('confirmSale').textContent=pendingSale?'Reintentar registro':'Confirmar venta';$('confirmSale').disabled=cart.size===0||!cashStatus.open||pendingBlocked; }});
async function boot(){if(!token){showLogin();return;}try{const data=await api('/api/me');seller=data.seller;await restorePending();showPos();await loadCommercial();await refreshCashStatus();if(pendingSale){$('saleArea').value=String(pendingSale.area_id||commercial.areas[0]?.id||'');pendingSale.area_id=Number($('saleArea').value)||null;$('salePromotion').value=String(pendingSale.discount_rule_id||'');pendingSale.payment_method=pendingSale.payment_method==='CASH'?'CASH':'BANK_TRANSFER';$('paymentMethod').value=pendingSale.payment_method;$('paidAmount').value=(Number(pendingSale.paid_amount_cents||0)/100).toFixed(2);$('paidAmount').dataset.edited='1';$('reference').value=pendingSale.reference||'';renderPromotionOptions();localStorage.setItem('mc_pending_sale',JSON.stringify(pendingSale));}await loadCatalog();await loadSellerSummary();renderCart();if(pendingSale){$('saleArea').disabled=true;$('salePromotion').disabled=true;$('paymentMethod').disabled=true;$('paidAmount').disabled=true;$('reference').disabled=true;$('confirmSale').textContent='Reintentar registro';}if(pendingBlocked)showSaleMessage('Hay una venta pendiente de otro usuario en este teléfono. Cierra sesión e inicia con el vendedor que la comenzó.',false);else if(pendingSale)showSaleMessage('Hay una venta pendiente de confirmación. Pulsa Reintentar registro para consultar su resultado sin duplicarla.',false);}catch{logout(false);}}
$('refreshCashGate').addEventListener('click',()=>refreshCashStatus());$('closeSaleSuccess').addEventListener('click',()=>$('saleSuccessModal').hidden=true);$('saleSuccessModal').addEventListener('click',e=>{if(e.target.id==='saleSuccessModal')e.currentTarget.hidden=true;});
if('serviceWorker' in navigator){window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}));}
boot();setInterval(()=>{if(token&&!document.hidden){loadCatalog();loadSellerSummary();refreshCashStatus();}},15000);
</script></body></html>"##;