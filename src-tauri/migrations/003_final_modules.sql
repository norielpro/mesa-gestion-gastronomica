-- MESA · Migración 3 · Útiles, patrimonio, obligaciones y optimización
CREATE TABLE IF NOT EXISTS useful_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  useful_item_id INTEGER NOT NULL REFERENCES useful_items(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('OPENING','PURCHASE','CONSUMPTION','ADJUSTMENT_IN','ADJUSTMENT_OUT','DAMAGE','RETIREMENT')),
  direction TEXT NOT NULL CHECK (direction IN ('IN','OUT')),
  quantity REAL NOT NULL CHECK (quantity > 0),
  movement_date TEXT NOT NULL,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now'))
);
CREATE INDEX IF NOT EXISTS idx_useful_movements_item_date ON useful_movements(useful_item_id,movement_date,id);

-- Inicializa el Kardex de útiles ya existentes, sin alterar sus cantidades actuales.
INSERT INTO useful_movements(useful_item_id,movement_type,direction,quantity,movement_date,notes)
SELECT id,'OPENING','IN',quantity,COALESCE(acquired_date,date('now')),'Saldo inicial migrado'
FROM useful_items WHERE quantity > 0
AND NOT EXISTS (SELECT 1 FROM useful_movements m WHERE m.useful_item_id=useful_items.id);

CREATE TRIGGER IF NOT EXISTS trg_useful_movement_no_negative
BEFORE INSERT ON useful_movements
FOR EACH ROW WHEN NEW.direction='OUT'
BEGIN
  SELECT CASE WHEN
    COALESCE((SELECT quantity FROM useful_items WHERE id=NEW.useful_item_id),0)
    < NEW.quantity
    THEN RAISE(ABORT,'EXISTENCIA_UTIL_INSUFICIENTE: no se permite saldo negativo') END;
END;
CREATE TRIGGER IF NOT EXISTS trg_useful_movement_apply
AFTER INSERT ON useful_movements
FOR EACH ROW
BEGIN
  UPDATE useful_items SET quantity=quantity + CASE NEW.direction WHEN 'IN' THEN NEW.quantity ELSE -NEW.quantity END,
    updated_at=CURRENT_TIMESTAMP WHERE id=NEW.useful_item_id;
END;
CREATE TRIGGER IF NOT EXISTS trg_useful_movement_no_update
BEFORE UPDATE ON useful_movements BEGIN
  SELECT RAISE(ABORT,'KARDEX_UTIL_INMUTABLE: registre un movimiento correctivo');
END;
CREATE TRIGGER IF NOT EXISTS trg_useful_movement_no_delete
BEFORE DELETE ON useful_movements BEGIN
  SELECT RAISE(ABORT,'KARDEX_UTIL_NO_ELIMINABLE: conserve la trazabilidad');
END;

INSERT OR IGNORE INTO asset_categories(name,useful_life_months) VALUES
 ('Mobiliario',120),('Equipos de cocina',84),('Electrodomésticos',84),
 ('Informática',48),('Instalaciones',120),('Otros activos',60);
CREATE INDEX IF NOT EXISTS idx_assets_category ON fixed_assets(category_id);
CREATE INDEX IF NOT EXISTS idx_assets_date ON fixed_assets(acquisition_date);

CREATE TABLE IF NOT EXISTS liabilities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  liability_number TEXT NOT NULL UNIQUE,
  creditor_name TEXT NOT NULL,
  description TEXT NOT NULL,
  liability_type TEXT NOT NULL DEFAULT 'OTHER' CHECK (liability_type IN ('SUPPLIER','LOAN','TAX','OTHER')),
  incurred_date TEXT NOT NULL,
  due_date TEXT,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','PAID','CANCELLED')),
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now'))
);
CREATE INDEX IF NOT EXISTS idx_liabilities_status_due ON liabilities(status,due_date);

CREATE TABLE IF NOT EXISTS liability_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  liability_id INTEGER NOT NULL REFERENCES liabilities(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  account_id INTEGER NOT NULL REFERENCES financial_accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  paid_at TEXT NOT NULL,
  reference_number TEXT,
  status TEXT NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED','VOIDED')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now'))
);
CREATE INDEX IF NOT EXISTS idx_liability_payments_liability ON liability_payments(liability_id,status);

CREATE TRIGGER IF NOT EXISTS trg_liability_payment_limit
BEFORE INSERT ON liability_payments
FOR EACH ROW WHEN NEW.status='POSTED'
BEGIN
  SELECT CASE WHEN
    COALESCE((SELECT SUM(amount_cents) FROM liability_payments WHERE liability_id=NEW.liability_id AND status='POSTED'),0)+NEW.amount_cents
    > (SELECT amount_cents FROM liabilities WHERE id=NEW.liability_id)
    THEN RAISE(ABORT,'PAGO_DEUDA_EXCEDE_SALDO: el pago supera la deuda pendiente') END;
END;
CREATE TRIGGER IF NOT EXISTS trg_liability_payment_account
BEFORE INSERT ON liability_payments
FOR EACH ROW
BEGIN
  SELECT CASE WHEN (SELECT is_active FROM financial_accounts WHERE id=NEW.account_id)<>1
    THEN RAISE(ABORT,'CUENTA_FINANCIERA_INACTIVA') END;
END;
CREATE TRIGGER IF NOT EXISTS trg_liability_payment_out
AFTER INSERT ON liability_payments
FOR EACH ROW WHEN NEW.status='POSTED'
BEGIN
  INSERT INTO financial_movements(account_id,movement_type,direction,amount_cents,movement_date,origin_table,origin_id,description,reference_number)
  VALUES(NEW.account_id,'OTHER','OUT',NEW.amount_cents,NEW.paid_at,'liability_payments',NEW.id,'Pago de obligación',NEW.reference_number);
  UPDATE liabilities SET status=CASE WHEN
    (SELECT COALESCE(SUM(amount_cents),0) FROM liability_payments WHERE liability_id=NEW.liability_id AND status='POSTED') >= amount_cents
    THEN 'PAID' ELSE 'OPEN' END WHERE id=NEW.liability_id;
END;
CREATE TRIGGER IF NOT EXISTS trg_liability_payment_no_delete
BEFORE DELETE ON liability_payments BEGIN
  SELECT RAISE(ABORT,'PAGO_DEUDA_NO_ELIMINABLE: conserve la trazabilidad');
END;

CREATE TRIGGER IF NOT EXISTS audit_useful_movements_insert
AFTER INSERT ON useful_movements BEGIN
  INSERT INTO audit_log(table_name,record_id,action,new_values)
  VALUES('useful_movements',NEW.id,'INSERT',json_object('useful_item_id',NEW.useful_item_id,'direction',NEW.direction,'quantity',NEW.quantity,'movement_type',NEW.movement_type));
END;
CREATE TRIGGER IF NOT EXISTS audit_fixed_assets_update
AFTER UPDATE ON fixed_assets BEGIN
  INSERT INTO audit_log(table_name,record_id,action,old_values,new_values)
  VALUES('fixed_assets',OLD.id,'UPDATE',json_object('status',OLD.status,'location',OLD.location),json_object('status',NEW.status,'location',NEW.location));
END;
CREATE TRIGGER IF NOT EXISTS audit_liabilities_insert
AFTER INSERT ON liabilities BEGIN
  INSERT INTO audit_log(table_name,record_id,action,new_values)
  VALUES('liabilities',NEW.id,'INSERT',json_object('liability_number',NEW.liability_number,'amount_cents',NEW.amount_cents,'status',NEW.status));
END;
CREATE TRIGGER IF NOT EXISTS audit_liability_payments_insert
AFTER INSERT ON liability_payments BEGIN
  INSERT INTO audit_log(table_name,record_id,action,new_values)
  VALUES('liability_payments',NEW.id,'INSERT',json_object('liability_id',NEW.liability_id,'amount_cents',NEW.amount_cents,'account_id',NEW.account_id));
END;
