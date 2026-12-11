-- Idempotencia para ventas recibidas desde teléfonos por la red local.
CREATE TABLE IF NOT EXISTS lan_sale_requests (
  request_id TEXT PRIMARY KEY,
  seller_id INTEGER NOT NULL REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  sale_id INTEGER NOT NULL UNIQUE REFERENCES sales(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now'))
);
CREATE INDEX IF NOT EXISTS idx_lan_sale_requests_seller ON lan_sale_requests(seller_id, created_at);

-- Conserva el vendedor también en el movimiento de inventario generado por la venta.
DROP TRIGGER IF EXISTS trg_sale_inventory_out;
CREATE TRIGGER trg_sale_inventory_out
AFTER UPDATE OF status ON sales
FOR EACH ROW
WHEN OLD.status='DRAFT' AND NEW.status='COMPLETED'
BEGIN
  UPDATE sale_items
  SET cost_cents=COALESCE((SELECT current_cost_cents FROM inventory_items WHERE id=sale_items.inventory_item_id),0)
  WHERE sale_id=NEW.id AND inventory_item_id IS NOT NULL;

  INSERT INTO inventory_movements(
    inventory_item_id,movement_type,direction,quantity,unit_cost_cents,movement_date,
    origin_table,origin_id,notes,allow_negative,created_by
  )
  SELECT i.inventory_item_id,'SALE','OUT',i.quantity,
         COALESCE((SELECT current_cost_cents FROM inventory_items WHERE id=i.inventory_item_id),0),
         substr(NEW.sold_at,1,10),'sale_items',i.id,
         'Salida automática por venta '||NEW.sale_number,0,NEW.created_by
  FROM sale_items i
  WHERE i.sale_id=NEW.id AND i.inventory_item_id IS NOT NULL;
END;
