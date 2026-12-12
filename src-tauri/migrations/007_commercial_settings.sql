-- Configuración comercial: áreas, impuestos y descuentos configurables.
CREATE TABLE IF NOT EXISTS sales_areas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  description TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now'))
);
INSERT OR IGNORE INTO sales_areas(name,description) VALUES ('General','Área principal de ventas');

CREATE TABLE IF NOT EXISTS tax_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  rate_basis_points INTEGER NOT NULL CHECK (rate_basis_points BETWEEN 0 AND 100000),
  calculation_mode TEXT NOT NULL DEFAULT 'EXCLUSIVE' CHECK (calculation_mode IN ('EXCLUSIVE','INCLUSIVE')),
  scope TEXT NOT NULL DEFAULT 'ALL' CHECK (scope IN ('ALL','CATEGORY','PRODUCT')),
  scope_id INTEGER,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now'))
);
CREATE INDEX IF NOT EXISTS idx_tax_rules_active ON tax_rules(is_active);

CREATE TABLE IF NOT EXISTS discount_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  discount_type TEXT NOT NULL CHECK (discount_type IN ('PERCENT','FIXED')),
  value INTEGER NOT NULL CHECK (value > 0),
  scope TEXT NOT NULL DEFAULT 'ALL' CHECK (scope IN ('ALL','AREA','CATEGORY','PRODUCT')),
  scope_id INTEGER,
  max_discount_cents INTEGER CHECK (max_discount_cents IS NULL OR max_discount_cents >= 0),
  requires_authorization INTEGER NOT NULL DEFAULT 0 CHECK (requires_authorization IN (0,1)),
  starts_at TEXT,
  ends_at TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now'))
);
CREATE INDEX IF NOT EXISTS idx_discount_rules_active ON discount_rules(is_active);

-- Fotografía histórica de la configuración aplicada a cada venta.
ALTER TABLE sales ADD COLUMN area_id INTEGER REFERENCES sales_areas(id) ON UPDATE CASCADE ON DELETE SET NULL;
ALTER TABLE sales ADD COLUMN area_name_snapshot TEXT NOT NULL DEFAULT 'General';
ALTER TABLE sales ADD COLUMN discount_rule_id INTEGER REFERENCES discount_rules(id) ON UPDATE CASCADE ON DELETE SET NULL;
ALTER TABLE sales ADD COLUMN discount_name_snapshot TEXT;
CREATE TABLE IF NOT EXISTS sale_tax_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id INTEGER NOT NULL REFERENCES sales(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  tax_rule_id INTEGER REFERENCES tax_rules(id) ON UPDATE CASCADE ON DELETE SET NULL,
  tax_name_snapshot TEXT NOT NULL,
  rate_basis_points INTEGER NOT NULL,
  calculation_mode TEXT NOT NULL CHECK (calculation_mode IN ('EXCLUSIVE','INCLUSIVE')),
  taxable_base_cents INTEGER NOT NULL CHECK (taxable_base_cents >= 0),
  tax_cents INTEGER NOT NULL CHECK (tax_cents >= 0)
);
CREATE INDEX IF NOT EXISTS idx_sale_tax_lines_sale ON sale_tax_lines(sale_id);
