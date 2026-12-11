mod lan_server;

use tauri::Manager;
use tauri_plugin_sql::{Migration, MigrationKind};
use std::sync::{Arc, RwLock};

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
    ];

    tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:mesa.db", migrations)
                .build(),
        )
        .setup(|app| {
            // El servidor LAN publica únicamente un catálogo comercial reducido.
            // SQLite permanece en la computadora y nunca se expone por la red.
            let catalog = Arc::new(RwLock::new(Vec::<serde_json::Value>::new()));
            let info = lan_server::start(catalog.clone());
            app.manage(info);
            app.manage(lan_server::LanCatalogState(catalog));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![get_lan_server_info, set_lan_catalog])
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
