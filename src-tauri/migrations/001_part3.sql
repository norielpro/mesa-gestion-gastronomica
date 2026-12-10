CREATE TABLE IF NOT EXISTS purchase_documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  document_number TEXT NOT NULL,
  supplier_id INTEGER REFERENCES suppliers(id) ON UPDATE CASCADE ON DELETE SET NULL,
  document_date TEXT NOT NULL,
  subtotal_cents INTEGER NOT NULL DEFAULT 0 CHECK (subtotal_cents >= 0),
  discount_cents INTEGER NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','RECEIVED','CANCELLED')),
  notes TEXT,
  created_by INTEGER REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now')),
  UNIQUE(supplier_id,document_number)
);
CREATE TABLE IF NOT EXISTS purchase_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id INTEGER NOT NULL REFERENCES purchase_documents(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  inventory_item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  quantity REAL NOT NULL CHECK (quantity > 0),
  unit_cost_cents INTEGER NOT NULL CHECK (unit_cost_cents >= 0),
  line_total_cents INTEGER NOT NULL CHECK (line_total_cents >= 0)
);
CREATE INDEX IF NOT EXISTS idx_purchase_items_purchase ON purchase_items(purchase_id);

CREATE TABLE IF NOT EXISTS useful_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  category TEXT,
  unit_id INTEGER REFERENCES units_of_measure(id) ON UPDATE CASCADE ON DELETE SET NULL,
  quantity REAL NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  unit_cost_cents INTEGER NOT NULL DEFAULT 0 CHECK (unit_cost_cents >= 0),
  acquired_date TEXT,
  condition_status TEXT NOT NULL DEFAULT 'GOOD' CHECK (condition_status IN ('NEW','GOOD','FAIR','DAMAGED','RETIRED')),
  location TEXT,
  notes TEXT,
  created_by INTEGER REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now'))
);

CREATE TABLE IF NOT EXISTS asset_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  useful_life_months INTEGER CHECK (useful_life_months IS NULL OR useful_life_months > 0),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1))
);
CREATE TABLE IF NOT EXISTS fixed_assets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  asset_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category_id INTEGER REFERENCES asset_categories(id) ON UPDATE CASCADE ON DELETE SET NULL,
  acquisition_date TEXT NOT NULL,
  acquisition_cost_cents INTEGER NOT NULL CHECK (acquisition_cost_cents >= 0),
  residual_value_cents INTEGER NOT NULL DEFAULT 0 CHECK (residual_value_cents >= 0 AND residual_value_cents <= acquisition_cost_cents),
  useful_life_months INTEGER CHECK (useful_life_months IS NULL OR useful_life_months > 0),
  depreciation_method TEXT NOT NULL DEFAULT 'NONE' CHECK (depreciation_method IN ('NONE','STRAIGHT_LINE')),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','DAMAGED','DISPOSED')),
  location TEXT,
  notes TEXT,
  created_by INTEGER REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now'))
);
CREATE INDEX IF NOT EXISTS idx_fixed_assets_status ON fixed_assets(status);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  table_name TEXT NOT NULL,
  record_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('INSERT','UPDATE','DELETE','LOGIN','LOGOUT','AUTHORIZATION')),
  old_values TEXT,
  new_values TEXT,
  user_id INTEGER REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  event_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now')),
  detail TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_log_table_record ON audit_log(table_name,record_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_event_at ON audit_log(event_at);

CREATE TRIGGER IF NOT EXISTS trg_financial_negative_authorization_role
BEFORE INSERT ON financial_movements
FOR EACH ROW WHEN NEW.allow_negative = 1
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM users WHERE id = NEW.authorized_by AND role IN ('ADMIN','MANAGER') AND is_active = 1
  ) THEN RAISE(ABORT, 'AUTORIZACION_INVALIDA: solo administrador o encargado activo') END;
END;

CREATE TRIGGER IF NOT EXISTS trg_inventory_negative_authorization_role
BEFORE INSERT ON inventory_movements
FOR EACH ROW WHEN NEW.allow_negative = 1
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM users WHERE id = NEW.authorized_by AND role IN ('ADMIN','MANAGER') AND is_active = 1
  ) THEN RAISE(ABORT, 'AUTORIZACION_INVALIDA: solo administrador o encargado activo') END;
END;

CREATE TRIGGER IF NOT EXISTS trg_sale_payment_account_type_update
BEFORE UPDATE OF account_id,payment_method ON sale_payments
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

CREATE TRIGGER IF NOT EXISTS trg_sale_payment_limit_update
BEFORE UPDATE OF sale_id,amount_cents,status ON sale_payments
FOR EACH ROW WHEN NEW.status = 'POSTED'
BEGIN
  SELECT CASE WHEN
    COALESCE((SELECT SUM(amount_cents) FROM sale_payments WHERE sale_id = NEW.sale_id AND status = 'POSTED' AND id <> OLD.id),0) + NEW.amount_cents
    > (SELECT total_cents FROM sales WHERE id = NEW.sale_id)
    THEN RAISE(ABORT, 'PAGO_EXCEDE_TOTAL: el cobro supera el importe de la venta') END;
END;

CREATE TRIGGER IF NOT EXISTS trg_sale_payment_limit
BEFORE INSERT ON sale_payments
FOR EACH ROW WHEN NEW.status = 'POSTED'
BEGIN
  SELECT CASE WHEN
    COALESCE((SELECT SUM(amount_cents) FROM sale_payments WHERE sale_id = NEW.sale_id AND status = 'POSTED'),0) + NEW.amount_cents
    > (SELECT total_cents FROM sales WHERE id = NEW.sale_id)
    THEN RAISE(ABORT, 'PAGO_EXCEDE_TOTAL: el cobro supera el importe de la venta') END;
END;

-- Los pagos de ventas crean automáticamente entradas en Caja o Banco.
CREATE TRIGGER IF NOT EXISTS trg_sale_payment_financial_in
AFTER INSERT ON sale_payments
FOR EACH ROW WHEN NEW.status = 'POSTED'
BEGIN
  INSERT INTO financial_movements(account_id,movement_type,direction,amount_cents,movement_date,origin_table,origin_id,description,reference_number,created_by)
  VALUES(NEW.account_id,'SALE','IN',NEW.amount_cents,NEW.paid_at,'sale_payments',NEW.id,'Cobro de venta',NEW.reference_number,NEW.created_by);
END;

CREATE TRIGGER IF NOT EXISTS trg_sale_payment_financial_update
AFTER UPDATE ON sale_payments
FOR EACH ROW
WHEN OLD.status <> NEW.status OR OLD.amount_cents <> NEW.amount_cents OR OLD.account_id <> NEW.account_id OR OLD.paid_at <> NEW.paid_at
BEGIN
  UPDATE financial_movements SET status = 'VOIDED'
  WHERE origin_table = 'sale_payments' AND origin_id = OLD.id AND status = 'POSTED';
  INSERT INTO financial_movements(account_id,movement_type,direction,amount_cents,movement_date,origin_table,origin_id,description,reference_number,created_by)
  SELECT NEW.account_id,'SALE','IN',NEW.amount_cents,NEW.paid_at,'sale_payments',NEW.id,'Cobro de venta',NEW.reference_number,NEW.created_by
  WHERE NEW.status = 'POSTED';
END;

CREATE TRIGGER IF NOT EXISTS trg_sale_payment_no_delete
BEFORE DELETE ON sale_payments
BEGIN
  SELECT RAISE(ABORT, 'PAGO_NO_ELIMINABLE: anule el pago para conservar la auditoria');
END;

-- Los gastos generan salidas de Caja o Banco y respetan la autorización de saldo negativo.
CREATE TRIGGER IF NOT EXISTS trg_expense_financial_out
AFTER INSERT ON expenses
FOR EACH ROW WHEN NEW.status = 'POSTED'
BEGIN
  INSERT INTO financial_movements(account_id,movement_type,direction,amount_cents,movement_date,origin_table,origin_id,description,reference_number,allow_negative,authorized_by,created_by)
  VALUES(NEW.account_id,'EXPENSE','OUT',NEW.amount_cents,NEW.expense_date,'expenses',NEW.id,NEW.description,NEW.document_reference,NEW.allow_negative,NEW.authorized_by,NEW.created_by);
END;
