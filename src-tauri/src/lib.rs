mod lan_server;

use std::sync::{Arc, RwLock};
use tauri::Manager;
use tauri_plugin_sql::{DbInstances, DbPool, Migration, MigrationKind};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let migrations = vec![
        Migration {
            version: 1,
            description: "esquema inicial de gestion gastronomica para Cuba en CUP",
            sql: concat!(
                include_str!("../migrations/001_part1.sql"),
                include_str!("../migrations/001_part2.sql"),
                include_str!("../migrations/001_part3.sql"),
                include_str!("../migrations/001_part4.sql"),
            ),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "inventario, costo promedio y consumo automatico por ventas",
            sql: include_str!("../migrations/002_inventory.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "utiles, patrimonio, obligaciones y optimizacion",
            sql: include_str!("../migrations/003_final_modules.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "idempotencia de ventas desde vendedores LAN",
            sql: include_str!("../migrations/004_lan_sales.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 5,
            description: "apertura y cierre de caja por turnos",
            sql: include_str!("../migrations/005_cash_register.sql"),
            kind: MigrationKind::Up,
        },
    ];

    tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:mesa.db", migrations)
                .build(),
        )
        .setup(|app| {
            // Reutiliza el mismo pool SQLite que administra tauri-plugin-sql.
            // No se crea una segunda base ni se adivina la ruta del archivo.
            let instances = app.state::<DbInstances>();
            let guard = instances.0.try_read().map_err(|_| {
                std::io::Error::new(
                    std::io::ErrorKind::WouldBlock,
                    "El pool SQLite principal todavía se está inicializando.",
                )
            })?;
            let pool = match guard.get("sqlite:mesa.db") {
                Some(DbPool::Sqlite(pool)) => pool.clone(),
                _ => return Err(Box::new(std::io::Error::new(
                    std::io::ErrorKind::NotFound,
                    "No se encontró el pool SQLite principal de MenuCraft.",
                ))),
            };
            drop(guard);

            let lan_state = lan_server::LanAppState::new(pool);
            let info = lan_server::start(lan_state.clone());
            app.manage(info);
            app.manage(lan_state);

            // Se conserva la sincronización en memoria usada por versiones
            // anteriores; el punto de venta nuevo consulta SQLite directamente.
            let catalog = Arc::new(RwLock::new(Vec::<serde_json::Value>::new()));
            app.manage(lan_server::LanCatalogState(catalog));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_lan_server_info,
            set_lan_catalog,
            create_lan_seller,
            list_lan_sellers,
            set_lan_seller_active,
            set_lan_seller_password
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar Contabilidad MenuCraft");
}

#[tauri::command]
fn get_lan_server_info(
    state: tauri::State<'_, lan_server::LanServerInfo>,
) -> serde_json::Value {
    serde_json::json!({
        "running": state.running,
        "host": state.host,
        "port": state.port,
        "url": state.url,
        "network_available": state.network_available,
        "message": state.message
    })
}

#[tauri::command]
fn set_lan_catalog(
    items: Vec<serde_json::Value>,
    state: tauri::State<'_, lan_server::LanCatalogState>,
) -> Result<usize, String> {
    if items.len() > 5000 {
        return Err("El catálogo supera el límite permitido.".to_string());
    }
    let count = items.len();
    let mut catalog = state.0.write().map_err(|_| "No se pudo actualizar el catálogo local.".to_string())?;
    *catalog = items;
    Ok(count)
}

#[tauri::command]
async fn create_lan_seller(
    username: String,
    full_name: String,
    password: String,
    state: tauri::State<'_, lan_server::LanAppState>,
) -> Result<i64, String> {
    lan_server::create_seller(&state, username, full_name, password).await
}

#[tauri::command]
async fn list_lan_sellers(
    state: tauri::State<'_, lan_server::LanAppState>,
) -> Result<Vec<lan_server::SellerSummary>, String> {
    lan_server::list_sellers(&state).await
}

#[tauri::command]
async fn set_lan_seller_active(
    user_id: i64,
    active: bool,
    state: tauri::State<'_, lan_server::LanAppState>,
) -> Result<(), String> {
    lan_server::set_seller_active(&state, user_id, active).await
}

#[tauri::command]
async fn set_lan_seller_password(
    user_id: i64,
    password: String,
    state: tauri::State<'_, lan_server::LanAppState>,
) -> Result<(), String> {
    lan_server::set_seller_password(&state, user_id, password).await
}
