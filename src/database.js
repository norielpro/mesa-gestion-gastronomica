import Database from '@tauri-apps/plugin-sql';
import { invoke } from '@tauri-apps/api/core';

let databasePromise;
let catalogSyncTimer;

/** Publica únicamente nombre, categoría, unidad y precio de artículos vendibles.
 * No comparte costos, movimientos, existencias exactas ni datos contables. */
export async function refreshLanCatalog(db) {
  if (!window.__TAURI_INTERNALS__) return 0;
  if (!db) db = await getDatabase();
  const items = await db.select(`
    SELECT i.id, i.name, COALESCE(c.name,'Otros') AS category,
           u.abbreviation AS unit, i.sale_price_cents
    FROM inventory_items i
    JOIN units_of_measure u ON u.id=i.unit_id
    LEFT JOIN inventory_categories c ON c.id=i.category_id
    WHERE i.is_active=1 AND i.item_type<>'INGREDIENT' AND i.sale_price_cents>0
      AND (i.opening_quantity + COALESCE((
        SELECT SUM(CASE m.direction WHEN 'IN' THEN m.quantity ELSE -m.quantity END)
        FROM inventory_movements m WHERE m.inventory_item_id=i.id
      ),0))>0
    ORDER BY category COLLATE NOCASE, i.name COLLATE NOCASE
    LIMIT 5000
  `);
  try {
    return await invoke('set_lan_catalog', { items });
  } catch (error) {
    console.warn('No se pudo sincronizar el catálogo LAN:', error);
    return 0;
  }
}

/** Abre SQLite local. La migración se aplica al cargar sqlite:mesa.db. */
export async function initializeDatabase() {
  if (!window.__TAURI_INTERNALS__) return { available: false, reason: 'browser' };
  if (!databasePromise) databasePromise = Database.load('sqlite:mesa.db');
  const db = await databasePromise;
  const rows = await db.select(
    "SELECT setting_value FROM app_settings WHERE setting_key = $1",
    ['currency_code']
  );
  const currency = rows[0]?.setting_value;
  if (currency !== 'CUP') throw new Error('La configuración monetaria local no es CUP.');
  const profile = await db.select(
    'SELECT business_name, country_code, currency_code, language_code, timezone FROM business_profile WHERE id = 1'
  );
  await refreshLanCatalog(db);
  if (!catalogSyncTimer) {
    catalogSyncTimer = window.setInterval(() => {
      refreshLanCatalog(db).catch(error => console.warn('Error actualizando catálogo LAN:', error));
    }, 15000);
  }
  return { available: true, db, profile: profile[0] ?? null, currency };
}

export async function getDatabase() {
  if (!databasePromise) await initializeDatabase();
  return databasePromise;
}
