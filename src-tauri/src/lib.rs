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
        .run(tauri::generate_context!())
        .expect("error al iniciar Mesa — Gestión gastronómica");
}
