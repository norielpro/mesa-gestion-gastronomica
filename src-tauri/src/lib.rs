use base64::{engine::general_purpose::STANDARD, Engine};
mod lan_server;
mod licensing;

use std::{fs, sync::{Arc, RwLock}, thread, time::{Duration, SystemTime, UNIX_EPOCH}};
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
        Migration {
            version: 6,
            description: "fotografías comprimidas de productos en SQLite",
            sql: include_str!("../migrations/006_product_images.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 7,
            description: "áreas de venta, impuestos y descuentos configurables",
            sql: include_str!("../migrations/007_commercial_settings.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 8,
            description: "desactiva Salón como cuenta financiera porque es un área de venta",
            sql: include_str!("../migrations/008_remove_salon_financial_account.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 9,
            description: "unidades convertibles y unidades personalizadas",
            sql: include_str!("../migrations/009_unit_conversions.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 10,
            description: "modalidades del negocio, recetas y producción",
            sql: include_str!("../migrations/010_business_modes_recipes_production.sql"),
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
            // Sin licencia válida no se inicia el servidor LAN ni los respaldos.
            if !licensing::is_licensed(&app.handle()) {
                return Ok(());
            }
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

            schedule_database_backups(app.handle().clone(), pool.clone());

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
            get_license_status,
            get_license_request,
            activate_license,
            get_lan_server_info,
            set_lan_catalog,
            create_lan_seller,
            list_lan_sellers,
            set_lan_seller_active,
            set_lan_seller_password,
            save_inventory_item_image
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar Contabilidad MenuCraft");
}

// Copia diaria consistente de SQLite. Se conserva un máximo de 30 respaldos.
fn schedule_database_backups(app: tauri::AppHandle, pool: sqlx::SqlitePool) {
    let _ = thread::Builder::new()
        .name("menucraft-database-backup".to_string())
        .spawn(move || {
            // Evita competir con la inicialización de la base de datos al arrancar.
            thread::sleep(Duration::from_secs(60));
            loop {
                let result = tauri::async_runtime::block_on(async {
                    let app_dir = app.path().app_data_dir()
                        .map_err(|e| format!("No se pudo localizar la carpeta de datos: {e}"))?;
                    let backup_dir = app_dir.join("Backups");
                    fs::create_dir_all(&backup_dir)
                        .map_err(|e| format!("No se pudo crear la carpeta de respaldos: {e}"))?;
                    let stamp = SystemTime::now().duration_since(UNIX_EPOCH)
                        .unwrap_or_default().as_secs();
                    let target = backup_dir.join(format!("mesa-{stamp}.sqlite"));
                    sqlx::query("VACUUM INTO ?")
                        .bind(target.to_string_lossy().to_string())
                        .execute(&pool).await
                        .map_err(|e| format!("No se pudo crear la copia SQLite: {e}"))?;
                    let size = fs::metadata(&target)
                        .map_err(|e| format!("No se pudo verificar la copia: {e}"))?.len();
                    if size == 0 {
                        let _ = fs::remove_file(&target);
                        return Err("El respaldo generado está vacío.".to_string());
                    }
                    let mut files: Vec<_> = fs::read_dir(&backup_dir)
                        .map_err(|e| format!("No se pudieron listar los respaldos: {e}"))?
                        .filter_map(Result::ok)
                        .filter(|entry| entry.path().extension().is_some_and(|ext| ext == "sqlite"))
                        .collect();
                    files.sort_by_key(|entry| entry.metadata().and_then(|m| m.modified()).ok());
                    while files.len() > 30 {
                        let oldest = files.remove(0);
                        let _ = fs::remove_file(oldest.path());
                    }
                    Ok::<String, String>(format!("Copia automática creada: {} ({} bytes)", target.display(), size))
                });
                let next_run = match result {
                    Ok(message) => {
                        println!("MenuCraft: {message}");
                        Duration::from_secs(24 * 60 * 60)
                    }
                    Err(error) => {
                        eprintln!("MenuCraft: respaldo automático: {error}");
                        Duration::from_secs(60 * 60)
                    }
                };
                thread::sleep(next_run);
            }
        });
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

#[tauri::command]
async fn save_inventory_item_image(
    product_id: i64,
    image_data: String,
    mime_type: String,
    state: tauri::State<'_, lan_server::LanAppState>,
) -> Result<(), String> {
    if product_id <= 0 || mime_type != "image/webp" {
        return Err("La imagen debe ser WebP y pertenecer a un producto válido.".into());
    }
    let bytes = STANDARD.decode(image_data.as_bytes())
        .map_err(|_| "No se pudo leer la imagen seleccionada.".to_string())?;
    if bytes.is_empty() || bytes.len() > 600_000 {
        return Err("La imagen optimizada supera el límite de 600 KB.".into());
    }
    if bytes.len() < 12 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WEBP" {
        return Err("El archivo recibido no es una imagen WebP válida.".into());
    }
    let result = sqlx::query("UPDATE inventory_items SET image_data=?,image_mime='image/webp',image_updated_at=strftime('%Y-%m-%dT%H:%M:%f','now'),updated_at=strftime('%Y-%m-%dT%H:%M:%f','now') WHERE id=?")
        .bind(bytes).bind(product_id).execute(&state.pool).await
        .map_err(|e| format!("No se pudo guardar la fotografía: {e}"))?;
    if result.rows_affected() == 0 {
        return Err("No se encontró el producto seleccionado.".into());
    }
    Ok(())
}


#[tauri::command]
fn get_license_status(app: tauri::AppHandle) -> licensing::LicenseStatus {
    licensing::license_status(&app)
}

#[tauri::command]
fn get_license_request() -> Result<String, String> {
    licensing::license_request()
}

#[tauri::command]
fn activate_license(license_json: String, app: tauri::AppHandle) -> Result<(), String> {
    // Se guarda la licencia sin cerrar la ventana antes de que la interfaz
    // pueda mostrar la confirmación. El usuario reinicia la app para que,
    // si estaba vencida la prueba, se inicien también LAN y los respaldos.
    licensing::activate_license(&app, &license_json)
}
