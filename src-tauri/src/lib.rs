mod lan_server;

use tauri::Manager;
use tauri_plugin_sql::{Migration, MigrationKind};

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
    ];

    tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:mesa.db", migrations)
                .build(),
        )
        .setup(|app| {
            // El servidor LAN solo publica una página de estado y un endpoint
            // de salud en esta etapa. No expone SQLite ni datos del negocio.
            let info = lan_server::start();
            app.manage(info);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![get_lan_server_info])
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
