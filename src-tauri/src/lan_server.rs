use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream, UdpSocket};
use std::thread;
use std::sync::{Arc, RwLock};
use serde_json::Value;
use std::time::Duration;

const PORT: u16 = 8765;

pub struct LanCatalogState(pub Arc<RwLock<Vec<Value>>>);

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
pub fn start(catalog: Arc<RwLock<Vec<Value>>>) -> LanServerInfo {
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
                                    .spawn({ let catalog = catalog.clone(); move || handle_connection(stream, catalog) });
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

fn handle_connection(mut stream: TcpStream, catalog: Arc<RwLock<Vec<Value>>>) {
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
    let path = parts.next().unwrap_or("/").split('?').next().unwrap_or("/");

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
        ("GET", "/api/catalog") => {
            let snapshot = catalog.read().map(|items| items.clone()).unwrap_or_default();
            let body = serde_json::to_vec(&snapshot).unwrap_or_else(|_| b"[]".to_vec());
            respond(
                &mut stream,
                "200 OK",
                "application/json; charset=utf-8",
                &body,
            );
        }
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
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#172b25"><title>Ventas · MenuCraft</title>
<style>
:root{font-family:system-ui,-apple-system,sans-serif;color:#172b25;background:#f4f7f4}*{box-sizing:border-box}body{margin:0;padding-bottom:30px}header{background:#172b25;color:white;padding:15px 17px;position:sticky;top:0;z-index:3}.top{max-width:900px;margin:auto;display:flex;justify-content:space-between;align-items:center}.brand{display:flex;align-items:center;gap:10px;font-weight:800}.mark{width:38px;height:38px;border-radius:12px;background:#dcebe1;color:#24664e;display:grid;place-items:center}.sub{font-size:10px;color:#c0d1c7;letter-spacing:1px}.pill{font-size:11px;border:1px solid #496458;border-radius:99px;padding:7px 10px;color:#d9e8de}main{max-width:900px;margin:auto;padding:20px 15px}h1{font-size:25px;margin:4px 0}.intro{font-size:13px;color:#718078;margin:5px 0 17px}.search{width:100%;border:1px solid #dfe7e1;border-radius:13px;background:white;padding:14px;font-size:15px;outline:none}.filters{display:flex;gap:8px;overflow:auto;padding:13px 0 17px}.filter{white-space:nowrap;border:1px solid #dfe7e1;background:white;border-radius:99px;padding:8px 13px;font-size:12px;color:#59685f}.filter.active{background:#e3eee7;border-color:#c8ddce;color:#24664e;font-weight:700}.layout{display:grid;grid-template-columns:1fr;gap:15px}.panel{background:white;border:1px solid #e3eae5;border-radius:17px;padding:16px}.panel-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:13px}.panel-head strong{font-size:14px}.muted{font-size:11px;color:#89968e}.products{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.product{border:1px solid #e7ede8;border-radius:13px;padding:12px;min-width:0}.product-name{font-size:13px;font-weight:700;line-height:1.3;min-height:34px;overflow-wrap:anywhere}.product-meta{font-size:10px;color:#89968e;margin:5px 0 10px}.product-bottom{display:flex;align-items:center;justify-content:space-between;gap:6px}.price{font-size:13px;font-weight:800;color:#24664e}.add{border:0;border-radius:9px;background:#e5f0e8;color:#24664e;font-weight:800;font-size:17px;width:34px;height:34px}.empty{border:1px dashed #d9e3dc;background:#fafcfb;border-radius:13px;padding:22px 15px;text-align:center;grid-column:1/-1}.empty b{display:block;font-size:14px;margin-bottom:6px}.empty p{font-size:12px;line-height:1.55;color:#7b8981;margin:0}.cart-line{display:grid;grid-template-columns:1fr auto;gap:6px;padding:12px 0;border-bottom:1px solid #edf1ee}.cart-name{font-size:12px;font-weight:700}.cart-price{font-size:11px;color:#7a887f;margin-top:3px}.qty{display:flex;align-items:center;gap:8px}.qty button{width:29px;height:29px;border:1px solid #e0e8e2;background:white;border-radius:8px;color:#28664f;font-weight:800}.qty span{font-size:12px;font-weight:700;min-width:12px;text-align:center}.total{display:flex;justify-content:space-between;align-items:center;padding-top:15px;font-size:13px}.total strong{font-size:21px}.action{width:100%;border:0;border-radius:12px;background:#dfe8e2;color:#819087;font-weight:700;padding:14px;margin-top:14px;font-size:13px}.notice{font-size:11px;color:#839087;line-height:1.5;text-align:center;margin:16px 5px}.state{font-size:11px;color:#829087;margin:10px 0 0;min-height:16px}
@media(min-width:650px){main{padding:25px 20px}.layout{grid-template-columns:minmax(0,1fr) 300px;align-items:start}.cart{position:sticky;top:90px}.products{grid-template-columns:repeat(3,minmax(0,1fr))}}
</style></head><body>
<header><div class="top"><div class="brand"><span class="mark">M.</span><span>MenuCraft<div class="sub">PUNTO DE VENTA</div></span></div><span class="pill">● Red local</span></div></header>
<main><h1>Nueva venta</h1><p class="intro">Elige los productos disponibles de tu establecimiento.</p>
<input class="search" id="search" type="search" placeholder="Buscar producto..." autocomplete="off" aria-label="Buscar producto">
<div class="filters" id="filters"><button class="filter active" data-category="Todos" type="button">Todos</button></div>
<div class="layout"><section class="panel"><div class="panel-head"><strong>Productos disponibles</strong><span class="muted" id="productCount">Cargando…</span></div><div class="products" id="products"><div class="empty"><b>Conectando con MenuCraft…</b><p>Estamos leyendo el catálogo de la computadora principal.</p></div></div><div class="state" id="catalogState" aria-live="polite"></div></section>
<aside class="panel cart"><div class="panel-head"><strong>Tu pedido</strong><span class="muted" id="itemCount">0 artículos</span></div><div id="cartLines"><div class="empty"><b>Carrito vacío</b><p>Añade productos para preparar el pedido.</p></div></div><div class="total"><span>Total estimado</span><strong id="cartTotal">0,00 CUP</strong></div><button class="action" type="button" disabled>Confirmar venta · Próxima etapa</button></aside></div>
<p class="notice">El pedido se prepara en este teléfono, pero aún no se guarda ni se cobra. El registro seguro de ventas se habilitará en la próxima etapa.</p></main>
<script>
const $=id=>document.getElementById(id),money=c=>new Intl.NumberFormat('es-CU',{style:'currency',currency:'CUP'}).format((Number(c)||0)/100),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let products=[],cart=new Map(),category='Todos';
function renderFilters(){const cats=['Todos',...new Set(products.map(p=>p.category||'Otros'))];$('filters').innerHTML=cats.map(c=>'<button class="filter '+(category===c?'active':'')+'" data-category="'+esc(c)+'" type="button">'+esc(c)+'</button>').join('');}
function renderProducts(){const q=$('search').value.trim().toLocaleLowerCase();const rows=products.filter(p=>(category==='Todos'||p.category===category)&&(!q||(p.name+' '+p.category).toLocaleLowerCase().includes(q)));$('productCount').textContent=products.length+' producto(s)';$('products').innerHTML=rows.length?rows.map(p=>'<article class="product"><div class="product-name">'+esc(p.name)+'</div><div class="product-meta">'+esc(p.category)+' · '+esc(p.unit)+'</div><div class="product-bottom"><span class="price">'+money(p.sale_price_cents)+'</span><button class="add" type="button" data-add="'+p.id+'" aria-label="Añadir '+esc(p.name)+'">+</button></div></article>').join(''):'<div class="empty"><b>'+(products.length?'No hay coincidencias':'Catálogo vacío')+'</b><p>'+(products.length?'Prueba otra búsqueda o categoría.':'Añade productos activos con precio y existencia en el inventario de la computadora.')+'</p></div>';}
function renderCart(){let count=0,total=0;for(const [id,q] of cart){const p=products.find(x=>x.id===id);if(!p)continue;count+=q;total+=p.sale_price_cents*q;}$('itemCount').textContent=count+' artículo(s)';$('cartTotal').textContent=money(total);$('cartLines').innerHTML=count?[...cart].map(([id,q])=>{const p=products.find(x=>x.id===id);return p?'<div class="cart-line"><div><div class="cart-name">'+esc(p.name)+'</div><div class="cart-price">'+money(p.sale_price_cents)+' c/u</div></div><div class="qty"><button data-dec="'+id+'" type="button" aria-label="Reducir">−</button><span>'+q+'</span><button data-inc="'+id+'" type="button" aria-label="Aumentar">+</button></div></div>':''}).join(''):'<div class="empty"><b>Carrito vacío</b><p>Añade productos para preparar el pedido.</p></div>';}
$('products').addEventListener('click',e=>{const b=e.target.closest('[data-add]');if(!b)return;const id=Number(b.dataset.add);cart.set(id,(cart.get(id)||0)+1);renderCart();});
$('cartLines').addEventListener('click',e=>{const inc=e.target.closest('[data-inc]'),dec=e.target.closest('[data-dec]');if(!inc&&!dec)return;const id=Number((inc||dec).dataset[inc?'inc':'dec']),n=(cart.get(id)||0)+(inc?1:-1);if(n<=0)cart.delete(id);else cart.set(id,n);renderCart();});
$('filters').addEventListener('click',e=>{const b=e.target.closest('[data-category]');if(!b)return;category=b.dataset.category;renderFilters();renderProducts();});
$('search').addEventListener('input',renderProducts);
async function loadCatalog(){try{const response=await fetch('/api/catalog',{cache:'no-store'});if(!response.ok)throw Error('No se pudo consultar el catálogo.');const data=await response.json();products=Array.isArray(data)?data:[];renderFilters();renderProducts();renderCart();$('catalogState').textContent='Catálogo sincronizado con la computadora principal.';}catch(error){$('products').innerHTML='<div class="empty"><b>No se pudo cargar el catálogo</b><p>Comprueba que MenuCraft esté abierto y conectado a la misma red Wi-Fi.</p></div>';$('catalogState').textContent=error.message;}}
loadCatalog();setInterval(loadCatalog,15000);
</script></body></html>"##;