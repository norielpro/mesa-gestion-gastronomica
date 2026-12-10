import Database from '@tauri-apps/plugin-sql';

let databasePromise;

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
  return { available: true, db, profile: profile[0] ?? null, currency };
}

export async function getDatabase() {
  if (!databasePromise) await initializeDatabase();
  return databasePromise;
}