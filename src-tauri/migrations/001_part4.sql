CREATE TRIGGER IF NOT EXISTS trg_expense_financial_update
AFTER UPDATE ON expenses
FOR EACH ROW
WHEN OLD.status <> NEW.status OR OLD.amount_cents <> NEW.amount_cents OR OLD.account_id <> NEW.account_id OR OLD.expense_date <> NEW.expense_date OR OLD.allow_negative <> NEW.allow_negative OR OLD.authorized_by IS NOT NEW.authorized_by
BEGIN
  UPDATE financial_movements SET status = 'VOIDED'
  WHERE origin_table = 'expenses' AND origin_id = OLD.id AND status = 'POSTED';
  INSERT INTO financial_movements(account_id,movement_type,direction,amount_cents,movement_date,origin_table,origin_id,description,reference_number,allow_negative,authorized_by,created_by)
  SELECT NEW.account_id,'EXPENSE','OUT',NEW.amount_cents,NEW.expense_date,'expenses',NEW.id,NEW.description,NEW.document_reference,NEW.allow_negative,NEW.authorized_by,NEW.created_by
  WHERE NEW.status = 'POSTED';
END;

CREATE TRIGGER IF NOT EXISTS trg_expense_no_delete
BEFORE DELETE ON expenses
BEGIN
  SELECT RAISE(ABORT, 'GASTO_NO_ELIMINABLE: cancele el gasto para conservar la auditoria');
END;

-- Una transferencia produce dos movimientos enlazados: salida y entrada.
CREATE TRIGGER IF NOT EXISTS trg_transfer_financial_movements
AFTER INSERT ON financial_transfers
FOR EACH ROW
BEGIN
  INSERT INTO financial_movements(account_id,movement_type,direction,amount_cents,movement_date,origin_table,origin_id,description,reference_number,allow_negative,authorized_by,created_by)
  VALUES(NEW.source_account_id,'TRANSFER_OUT','OUT',NEW.amount_cents,NEW.transferred_at,'financial_transfers',NEW.id,'Transferencia emitida',NEW.reference_number,NEW.allow_negative,NEW.authorized_by,NEW.created_by);
  INSERT INTO financial_movements(account_id,movement_type,direction,amount_cents,movement_date,origin_table,origin_id,description,reference_number,created_by)
  VALUES(NEW.destination_account_id,'TRANSFER_IN','IN',NEW.amount_cents,NEW.transferred_at,'financial_transfers',NEW.id,'Transferencia recibida',NEW.reference_number,NEW.created_by);
END;

-- Auditoría automática para operaciones y datos maestros relevantes.
CREATE TRIGGER IF NOT EXISTS audit_sales_insert AFTER INSERT ON sales BEGIN
  INSERT INTO audit_log(table_name,record_id,action,new_values, user_id) VALUES('sales',NEW.id,'INSERT',json_object('sale_number',NEW.sale_number,'total_cents',NEW.total_cents,'status',NEW.status),NEW.created_by);
END;
CREATE TRIGGER IF NOT EXISTS audit_sales_update AFTER UPDATE ON sales BEGIN
  INSERT INTO audit_log(table_name,record_id,action,old_values,new_values,user_id) VALUES('sales',OLD.id,'UPDATE',json_object('status',OLD.status,'total_cents',OLD.total_cents),json_object('status',NEW.status,'total_cents',NEW.total_cents),NEW.created_by);
END;
CREATE TRIGGER IF NOT EXISTS audit_expenses_insert AFTER INSERT ON expenses BEGIN
  INSERT INTO audit_log(table_name,record_id,action,new_values,user_id) VALUES('expenses',NEW.id,'INSERT',json_object('expense_number',NEW.expense_number,'amount_cents',NEW.amount_cents,'status',NEW.status),NEW.created_by);
END;
CREATE TRIGGER IF NOT EXISTS audit_expenses_update AFTER UPDATE ON expenses BEGIN
  INSERT INTO audit_log(table_name,record_id,action,old_values,new_values,user_id) VALUES('expenses',OLD.id,'UPDATE',json_object('status',OLD.status,'amount_cents',OLD.amount_cents),json_object('status',NEW.status,'amount_cents',NEW.amount_cents),NEW.created_by);
END;
CREATE TRIGGER IF NOT EXISTS audit_financial_movements_insert AFTER INSERT ON financial_movements BEGIN
  INSERT INTO audit_log(table_name,record_id,action,new_values,user_id) VALUES('financial_movements',NEW.id,'INSERT',json_object('account_id',NEW.account_id,'direction',NEW.direction,'amount_cents',NEW.amount_cents,'movement_type',NEW.movement_type,'allow_negative',NEW.allow_negative,'authorized_by',NEW.authorized_by),NEW.created_by);
END;
CREATE TRIGGER IF NOT EXISTS audit_inventory_movements_insert AFTER INSERT ON inventory_movements BEGIN
  INSERT INTO audit_log(table_name,record_id,action,new_values,user_id) VALUES('inventory_movements',NEW.id,'INSERT',json_object('inventory_item_id',NEW.inventory_item_id,'direction',NEW.direction,'quantity',NEW.quantity,'movement_type',NEW.movement_type),NEW.created_by);
END;
CREATE TRIGGER IF NOT EXISTS audit_users_update AFTER UPDATE ON users BEGIN
  INSERT INTO audit_log(table_name,record_id,action,old_values,new_values) VALUES('users',OLD.id,'UPDATE',json_object('username',OLD.username,'role',OLD.role,'is_active',OLD.is_active),json_object('username',NEW.username,'role',NEW.role,'is_active',NEW.is_active));
END;

CREATE TRIGGER IF NOT EXISTS audit_inventory_items_insert AFTER INSERT ON inventory_items BEGIN
  INSERT INTO audit_log(table_name,record_id,action,new_values) VALUES('inventory_items',NEW.id,'INSERT',json_object('name',NEW.name,'sku',NEW.sku,'item_type',NEW.item_type));
END;
CREATE TRIGGER IF NOT EXISTS audit_inventory_items_update AFTER UPDATE ON inventory_items BEGIN
  INSERT INTO audit_log(table_name,record_id,action,old_values,new_values) VALUES('inventory_items',OLD.id,'UPDATE',json_object('name',OLD.name,'is_active',OLD.is_active),json_object('name',NEW.name,'is_active',NEW.is_active));
END;
CREATE TRIGGER IF NOT EXISTS audit_suppliers_insert AFTER INSERT ON suppliers BEGIN
  INSERT INTO audit_log(table_name,record_id,action,new_values) VALUES('suppliers',NEW.id,'INSERT',json_object('name',NEW.name,'tax_id',NEW.tax_id));
END;
CREATE TRIGGER IF NOT EXISTS audit_suppliers_update AFTER UPDATE ON suppliers BEGIN
  INSERT INTO audit_log(table_name,record_id,action,old_values,new_values) VALUES('suppliers',OLD.id,'UPDATE',json_object('name',OLD.name,'is_active',OLD.is_active),json_object('name',NEW.name,'is_active',NEW.is_active));
END;
CREATE TRIGGER IF NOT EXISTS audit_financial_accounts_insert AFTER INSERT ON financial_accounts BEGIN
  INSERT INTO audit_log(table_name,record_id,action,new_values) VALUES('financial_accounts',NEW.id,'INSERT',json_object('name',NEW.name,'account_type',NEW.account_type,'opening_balance_cents',NEW.opening_balance_cents));
END;
CREATE TRIGGER IF NOT EXISTS audit_financial_accounts_update AFTER UPDATE ON financial_accounts BEGIN
  INSERT INTO audit_log(table_name,record_id,action,old_values,new_values) VALUES('financial_accounts',OLD.id,'UPDATE',json_object('name',OLD.name,'is_active',OLD.is_active),json_object('name',NEW.name,'is_active',NEW.is_active));
END;
CREATE TRIGGER IF NOT EXISTS audit_fixed_assets_insert AFTER INSERT ON fixed_assets BEGIN
  INSERT INTO audit_log(table_name,record_id,action,new_values,user_id) VALUES('fixed_assets',NEW.id,'INSERT',json_object('asset_code',NEW.asset_code,'name',NEW.name,'acquisition_cost_cents',NEW.acquisition_cost_cents),NEW.created_by);
END;
CREATE TRIGGER IF NOT EXISTS audit_useful_items_insert AFTER INSERT ON useful_items BEGIN
  INSERT INTO audit_log(table_name,record_id,action,new_values,user_id) VALUES('useful_items',NEW.id,'INSERT',json_object('name',NEW.name,'quantity',NEW.quantity,'unit_cost_cents',NEW.unit_cost_cents),NEW.created_by);
END;
CREATE TRIGGER IF NOT EXISTS audit_purchase_documents_insert AFTER INSERT ON purchase_documents BEGIN
  INSERT INTO audit_log(table_name,record_id,action,new_values,user_id) VALUES('purchase_documents',NEW.id,'INSERT',json_object('document_number',NEW.document_number,'total_cents',NEW.total_cents,'status',NEW.status),NEW.created_by);
END;
CREATE TRIGGER IF NOT EXISTS audit_financial_transfers_insert AFTER INSERT ON financial_transfers BEGIN
  INSERT INTO audit_log(table_name,record_id,action,new_values,user_id) VALUES('financial_transfers',NEW.id,'INSERT',json_object('transfer_number',NEW.transfer_number,'amount_cents',NEW.amount_cents,'source_account_id',NEW.source_account_id,'destination_account_id',NEW.destination_account_id),NEW.created_by);
END;

CREATE TRIGGER IF NOT EXISTS trg_transfer_no_update
BEFORE UPDATE ON financial_transfers
BEGIN
  SELECT RAISE(ABORT, 'TRANSFERENCIA_INMUTABLE: registre una operación de reverso');
END;
CREATE TRIGGER IF NOT EXISTS trg_transfer_no_delete
BEFORE DELETE ON financial_transfers
BEGIN
  SELECT RAISE(ABORT, 'TRANSFERENCIA_NO_ELIMINABLE: conserve la trazabilidad');
END;
CREATE TRIGGER IF NOT EXISTS trg_financial_account_type_immutable
BEFORE UPDATE OF account_type ON financial_accounts
FOR EACH ROW WHEN EXISTS (SELECT 1 FROM financial_movements WHERE account_id = OLD.id)
BEGIN
  SELECT RAISE(ABORT, 'TIPO_CUENTA_INMUTABLE: la cuenta ya tiene movimientos');
END;
CREATE TRIGGER IF NOT EXISTS trg_opening_balance_immutable
BEFORE UPDATE OF opening_balance_cents ON financial_accounts
FOR EACH ROW WHEN EXISTS (SELECT 1 FROM financial_movements WHERE account_id = OLD.id)
BEGIN
  SELECT RAISE(ABORT, 'SALDO_INICIAL_INMUTABLE: ya existen movimientos');
END;

CREATE TRIGGER IF NOT EXISTS audit_sale_payments_insert AFTER INSERT ON sale_payments BEGIN
  INSERT INTO audit_log(table_name,record_id,action,new_values,user_id) VALUES('sale_payments',NEW.id,'INSERT',json_object('sale_id',NEW.sale_id,'account_id',NEW.account_id,'payment_method',NEW.payment_method,'amount_cents',NEW.amount_cents,'status',NEW.status),NEW.created_by);
END;
CREATE TRIGGER IF NOT EXISTS audit_sale_payments_update AFTER UPDATE ON sale_payments BEGIN
  INSERT INTO audit_log(table_name,record_id,action,old_values,new_values,user_id) VALUES('sale_payments',OLD.id,'UPDATE',json_object('status',OLD.status,'amount_cents',OLD.amount_cents),json_object('status',NEW.status,'amount_cents',NEW.amount_cents),NEW.created_by);
END;
CREATE TRIGGER IF NOT EXISTS audit_financial_movements_update AFTER UPDATE ON financial_movements BEGIN
  INSERT INTO audit_log(table_name,record_id,action,old_values,new_values,user_id) VALUES('financial_movements',OLD.id,'UPDATE',json_object('status',OLD.status),json_object('status',NEW.status),NEW.created_by);
END;
CREATE TRIGGER IF NOT EXISTS trg_financial_movement_no_delete BEFORE DELETE ON financial_movements BEGIN
  SELECT RAISE(ABORT, 'MOVIMIENTO_NO_ELIMINABLE: anule el movimiento para conservar la auditoria');
END;
CREATE TRIGGER IF NOT EXISTS trg_inventory_movement_no_delete BEFORE DELETE ON inventory_movements BEGIN
  SELECT RAISE(ABORT, 'MOVIMIENTO_INVENTARIO_NO_ELIMINABLE: conserve la trazabilidad');
END;
CREATE TRIGGER IF NOT EXISTS audit_inventory_movements_update AFTER UPDATE ON inventory_movements BEGIN
  INSERT INTO audit_log(table_name,record_id,action,old_values,new_values,user_id) VALUES('inventory_movements',OLD.id,'UPDATE',json_object('quantity',OLD.quantity,'movement_type',OLD.movement_type),json_object('quantity',NEW.quantity,'movement_type',NEW.movement_type),NEW.created_by);
END;
