PRAGMA foreign_keys = ON;

-- MESA · Esquema inicial para Cuba. Todos los importes se almacenan en centavos de CUP.
CREATE TABLE IF NOT EXISTS business_profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  business_name TEXT NOT NULL DEFAULT 'Mi restaurante',
  legal_name TEXT,
  tax_id TEXT,
  address TEXT,
  phone TEXT,
  email TEXT,
  province TEXT,
  municipality TEXT,
  country_code TEXT NOT NULL DEFAULT 'CU' CHECK (country_code = 'CU'),
  currency_code TEXT NOT NULL DEFAULT 'CUP' CHECK (currency_code = 'CUP'),
  language_code TEXT NOT NULL DEFAULT 'es' CHECK (language_code = 'es'),
  timezone TEXT NOT NULL DEFAULT 'America/Havana',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now'))
);
INSERT OR IGNORE INTO business_profile (id, business_name) VALUES (1, 'Mi restaurante');

CREATE TABLE IF NOT EXISTS app_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now'))
);
INSERT OR IGNORE INTO app_settings (setting_key, setting_value) VALUES
 ('country_code','CU'), ('currency_code','CUP'), ('language_code','es'),
 ('timezone','America/Havana'), ('date_format','DD/MM/YYYY'),
 ('money_storage','INTEGER_CENTAVOS_CUP'), ('negative_balance_requires_authorization','1'),
 ('decimal_separator',','), ('thousands_separator','.'), ('initial_country','Cuba');

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL COLLATE NOCASE UNIQUE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('ADMIN','MANAGER','CASHIER','INVENTORY','VIEWER')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  must_change_password INTEGER NOT NULL DEFAULT 1 CHECK (must_change_password IN (0,1)),
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now'))
);

CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  contact_person TEXT,
  tax_id TEXT,
  phone TEXT,
  email TEXT,
  address TEXT,
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now'))
);
CREATE INDEX IF NOT EXISTS idx_suppliers_name ON suppliers(name COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now'))
);
CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(full_name COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS units_of_measure (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  abbreviation TEXT NOT NULL,
  unit_type TEXT NOT NULL CHECK (unit_type IN ('COUNT','WEIGHT','VOLUME','LENGTH','OTHER')),
  decimal_places INTEGER NOT NULL DEFAULT 2 CHECK (decimal_places BETWEEN 0 AND 4),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1))
);
INSERT OR IGNORE INTO units_of_measure(code,name,abbreviation,unit_type,decimal_places) VALUES
 ('UND','Unidad','u','COUNT',0), ('KG','Kilogramo','kg','WEIGHT',3),
 ('G','Gramo','g','WEIGHT',0), ('L','Litro','L','VOLUME',3),
 ('ML','Mililitro','ml','VOLUME',0), ('PAQ','Paquete','paq','COUNT',0),
 ('CJ','Caja','caja','COUNT',0), ('BOT','Botella','bot','COUNT',0);

CREATE TABLE IF NOT EXISTS inventory_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1))
);

CREATE TABLE IF NOT EXISTS inventory_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sku TEXT UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  category_id INTEGER REFERENCES inventory_categories(id) ON UPDATE CASCADE ON DELETE SET NULL,
  unit_id INTEGER NOT NULL REFERENCES units_of_measure(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  item_type TEXT NOT NULL DEFAULT 'INGREDIENT' CHECK (item_type IN ('INGREDIENT','BEVERAGE','PACKAGING','RESALE','OTHER')),
  minimum_stock REAL NOT NULL DEFAULT 0 CHECK (minimum_stock >= 0),
  opening_quantity REAL NOT NULL DEFAULT 0 CHECK (opening_quantity >= 0),
  current_cost_cents INTEGER NOT NULL DEFAULT 0 CHECK (current_cost_cents >= 0),
  sale_price_cents INTEGER NOT NULL DEFAULT 0 CHECK (sale_price_cents >= 0),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now'))
);
CREATE INDEX IF NOT EXISTS idx_inventory_items_name ON inventory_items(name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_inventory_items_category ON inventory_items(category_id);

CREATE TABLE IF NOT EXISTS financial_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK (account_type IN ('CASH','BANK')),
  institution_name TEXT,
  account_reference TEXT,
  opening_balance_cents INTEGER NOT NULL DEFAULT 0 CHECK (opening_balance_cents >= 0),
  currency_code TEXT NOT NULL DEFAULT 'CUP' CHECK (currency_code = 'CUP'),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now'))
);
CREATE INDEX IF NOT EXISTS idx_financial_accounts_type ON financial_accounts(account_type);
INSERT INTO financial_accounts(name,account_type,opening_balance_cents) SELECT 'Caja principal','CASH',0 WHERE NOT EXISTS (SELECT 1 FROM financial_accounts WHERE account_type='CASH');
INSERT INTO financial_accounts(name,account_type,opening_balance_cents) SELECT 'Banco principal','BANK',0 WHERE NOT EXISTS (SELECT 1 FROM financial_accounts WHERE account_type='BANK');

CREATE TABLE IF NOT EXISTS accounting_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  account_class TEXT NOT NULL CHECK (account_class IN ('ASSET','LIABILITY','EQUITY','INCOME','EXPENSE','COST')),
  parent_id INTEGER REFERENCES accounting_accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  is_system INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0,1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1))
);

CREATE TABLE IF NOT EXISTS expense_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  accounting_account_id INTEGER REFERENCES accounting_accounts(id) ON UPDATE CASCADE ON DELETE SET NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1))
);

INSERT OR IGNORE INTO accounting_accounts(code,name,account_class,is_system) VALUES
 ('1','Activos','ASSET',1), ('2','Pasivos','LIABILITY',1),
 ('3','Patrimonio','EQUITY',1), ('4','Ingresos','INCOME',1),
 ('5','Costos','COST',1), ('6','Gastos','EXPENSE',1);
INSERT OR IGNORE INTO expense_categories(name) VALUES
 ('Compras y abastecimiento'), ('Servicios básicos'), ('Transporte'),
 ('Mantenimiento y reparación'), ('Salarios y pagos al personal'), ('Otros gastos');
INSERT OR IGNORE INTO inventory_categories(name) VALUES
 ('Alimentos'), ('Bebidas'), ('Envases y embalajes'), ('Otros insumos');

CREATE TABLE IF NOT EXISTS sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_number TEXT NOT NULL UNIQUE,
  customer_id INTEGER REFERENCES customers(id) ON UPDATE CASCADE ON DELETE SET NULL,
  sold_at TEXT NOT NULL,
  subtotal_cents INTEGER NOT NULL CHECK (subtotal_cents >= 0),
  discount_cents INTEGER NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  tax_cents INTEGER NOT NULL DEFAULT 0 CHECK (tax_cents >= 0),
  total_cents INTEGER NOT NULL CHECK (total_cents >= 0 AND total_cents = subtotal_cents - discount_cents + tax_cents),
  status TEXT NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('DRAFT','COMPLETED','CANCELLED','REFUNDED')),
  notes TEXT,
  created_by INTEGER REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now'))
);
CREATE INDEX IF NOT EXISTS idx_sales_sold_at ON sales(sold_at);
CREATE INDEX IF NOT EXISTS idx_sales_status ON sales(status);
