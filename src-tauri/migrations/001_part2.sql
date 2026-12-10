CREATE TABLE IF NOT EXISTS sale_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id INTEGER NOT NULL REFERENCES sales(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  inventory_item_id INTEGER REFERENCES inventory_items(id) ON UPDATE CASCADE ON DELETE SET NULL,
  item_name_snapshot TEXT NOT NULL,
  quantity REAL NOT NULL CHECK (quantity > 0),
  unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0),
  cost_cents INTEGER NOT NULL DEFAULT 0 CHECK (cost_cents >= 0),
  line_discount_cents INTEGER NOT NULL DEFAULT 0 CHECK (line_discount_cents >= 0),
  line_total_cents INTEGER NOT NULL CHECK (line_total_cents >= 0)
);
CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(sale_id);

CREATE TABLE IF NOT EXISTS sale_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id INTEGER NOT NULL REFERENCES sales(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  account_id INTEGER NOT NULL REFERENCES financial_accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('CASH','BANK_TRANSFER','CARD','MOBILE_PAYMENT','OTHER_BANK')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  reference_number TEXT,
  paid_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED','VOIDED')),
  created_by INTEGER REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now'))
);
CREATE INDEX IF NOT EXISTS idx_sale_payments_sale ON sale_payments(sale_id);
CREATE INDEX IF NOT EXISTS idx_sale_payments_account ON sale_payments(account_id);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  expense_number TEXT NOT NULL UNIQUE,
  category_id INTEGER REFERENCES expense_categories(id) ON UPDATE CASCADE ON DELETE SET NULL,
  account_id INTEGER NOT NULL REFERENCES financial_accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  supplier_id INTEGER REFERENCES suppliers(id) ON UPDATE CASCADE ON DELETE SET NULL,
  description TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  expense_date TEXT NOT NULL,
  document_reference TEXT,
  status TEXT NOT NULL DEFAULT 'POSTED' CHECK (status IN ('DRAFT','POSTED','CANCELLED')),
  allow_negative INTEGER NOT NULL DEFAULT 0 CHECK (allow_negative IN (0,1)),
  authorized_by INTEGER REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  created_by INTEGER REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now'))
);
CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date);
CREATE INDEX IF NOT EXISTS idx_expenses_category ON expenses(category_id);

CREATE TABLE IF NOT EXISTS financial_transfers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transfer_number TEXT NOT NULL UNIQUE,
  source_account_id INTEGER NOT NULL REFERENCES financial_accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  destination_account_id INTEGER NOT NULL REFERENCES financial_accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  transferred_at TEXT NOT NULL,
  reference_number TEXT,
  notes TEXT,
  allow_negative INTEGER NOT NULL DEFAULT 0 CHECK (allow_negative IN (0,1)),
  authorized_by INTEGER REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  created_by INTEGER REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now')),
  CHECK (source_account_id <> destination_account_id),
  CHECK (allow_negative = 0 OR authorized_by IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS financial_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES financial_accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('SALE','EXPENSE','TRANSFER_IN','TRANSFER_OUT','OPENING','ADJUSTMENT','REFUND','OTHER')),
  direction TEXT NOT NULL CHECK (direction IN ('IN','OUT')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  movement_date TEXT NOT NULL,
  origin_table TEXT,
  origin_id INTEGER,
  description TEXT NOT NULL,
  reference_number TEXT,
  status TEXT NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED','VOIDED')),
  allow_negative INTEGER NOT NULL DEFAULT 0 CHECK (allow_negative IN (0,1)),
  authorized_by INTEGER REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  created_by INTEGER REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now')),
  CHECK (allow_negative = 0 OR authorized_by IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_financial_movements_account_date ON financial_movements(account_id,movement_date);
CREATE INDEX IF NOT EXISTS idx_financial_movements_origin ON financial_movements(origin_table,origin_id);

CREATE TRIGGER IF NOT EXISTS trg_sale_payment_account_type
BEFORE INSERT ON sale_payments
FOR EACH ROW
BEGIN
  SELECT CASE
    WHEN (SELECT account_type FROM financial_accounts WHERE id = NEW.account_id) IS NULL
      THEN RAISE(ABORT, 'CUENTA_FINANCIERA_NO_EXISTE')
    WHEN NEW.payment_method = 'CASH' AND (SELECT account_type FROM financial_accounts WHERE id = NEW.account_id) <> 'CASH'
      THEN RAISE(ABORT, 'PAGO_EN_EFECTIVO_REQUIERE_CAJA')
    WHEN NEW.payment_method <> 'CASH' AND (SELECT account_type FROM financial_accounts WHERE id = NEW.account_id) <> 'BANK'
      THEN RAISE(ABORT, 'PAGO_BANCARIO_REQUIERE_BANCO')
  END;
END;

CREATE TRIGGER IF NOT EXISTS trg_financial_movement_no_negative
BEFORE INSERT ON financial_movements
FOR EACH ROW
WHEN NEW.direction = 'OUT' AND NEW.status = 'POSTED' AND NEW.allow_negative = 0
BEGIN
  SELECT CASE WHEN
    (SELECT opening_balance_cents FROM financial_accounts WHERE id = NEW.account_id)
    + COALESCE((SELECT SUM(CASE direction WHEN 'IN' THEN amount_cents ELSE -amount_cents END)
                FROM financial_movements WHERE account_id = NEW.account_id AND status = 'POSTED'),0)
    < NEW.amount_cents
    THEN RAISE(ABORT, 'SALDO_INSUFICIENTE: se requiere autorización para saldo negativo')
  END;
END;

CREATE TABLE IF NOT EXISTS inventory_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  inventory_item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('PURCHASE','SALE','PRODUCTION_IN','PRODUCTION_OUT','ADJUSTMENT_IN','ADJUSTMENT_OUT','WASTE','RETURN')),
  direction TEXT NOT NULL CHECK (direction IN ('IN','OUT')),
  quantity REAL NOT NULL CHECK (quantity > 0),
  unit_cost_cents INTEGER NOT NULL DEFAULT 0 CHECK (unit_cost_cents >= 0),
  movement_date TEXT NOT NULL,
  origin_table TEXT,
  origin_id INTEGER,
  notes TEXT,
  allow_negative INTEGER NOT NULL DEFAULT 0 CHECK (allow_negative IN (0,1)),
  authorized_by INTEGER REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  created_by INTEGER REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now')),
  CHECK (allow_negative = 0 OR authorized_by IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_inventory_movements_item_date ON inventory_movements(inventory_item_id,movement_date);
CREATE INDEX IF NOT EXISTS idx_inventory_movements_origin ON inventory_movements(origin_table,origin_id);

CREATE TRIGGER IF NOT EXISTS trg_inventory_movement_no_negative
BEFORE INSERT ON inventory_movements
FOR EACH ROW
WHEN NEW.direction = 'OUT' AND NEW.allow_negative = 0
BEGIN
  SELECT CASE WHEN
    (SELECT opening_quantity FROM inventory_items WHERE id = NEW.inventory_item_id)
    + COALESCE((SELECT SUM(CASE direction WHEN 'IN' THEN quantity ELSE -quantity END)
                FROM inventory_movements WHERE inventory_item_id = NEW.inventory_item_id),0)
    < NEW.quantity
    THEN RAISE(ABORT, 'EXISTENCIA_INSUFICIENTE: no se permite inventario negativo')
  END;
END;
