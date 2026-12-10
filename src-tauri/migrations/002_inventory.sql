-- MESA · Migración 2 · Inventario y consumo por ventas
CREATE INDEX IF NOT EXISTS idx_sale_items_inventory_item ON sale_items(inventory_item_id);
CREATE INDEX IF NOT EXISTS idx_inventory_movements_item_date_id ON inventory_movements(inventory_item_id,movement_date,id);

-- Costo promedio ponderado móvil al recibir existencias.
CREATE TRIGGER IF NOT EXISTS trg_inventory_weighted_cost_in
AFTER INSERT ON inventory_movements
FOR EACH ROW WHEN NEW.direction='IN'
BEGIN
  UPDATE inventory_items
  SET current_cost_cents = CASE
    WHEN (
      COALESCE((SELECT opening_quantity FROM inventory_items WHERE id=NEW.inventory_item_id),0)
      + COALESCE((SELECT SUM(CASE direction WHEN 'IN' THEN quantity ELSE -quantity END) FROM inventory_movements WHERE inventory_item_id=NEW.inventory_item_id AND id<>NEW.id),0)
      + NEW.quantity
    ) <= 0 THEN current_cost_cents
    ELSE CAST(ROUND((
      (
        COALESCE((SELECT opening_quantity FROM inventory_items WHERE id=NEW.inventory_item_id),0)
        + COALESCE((SELECT SUM(CASE direction WHEN 'IN' THEN quantity ELSE -quantity END) FROM inventory_movements WHERE inventory_item_id=NEW.inventory_item_id AND id<>NEW.id),0)
      ) * current_cost_cents + NEW.quantity * NEW.unit_cost_cents
    ) / (
      COALESCE((SELECT opening_quantity FROM inventory_items WHERE id=NEW.inventory_item_id),0)
      + COALESCE((SELECT SUM(CASE direction WHEN 'IN' THEN quantity ELSE -quantity END) FROM inventory_movements WHERE inventory_item_id=NEW.inventory_item_id AND id<>NEW.id),0)
      + NEW.quantity
    )) AS INTEGER)
  END,
  updated_at=CURRENT_TIMESTAMP
  WHERE id=NEW.inventory_item_id;
END;

-- Una venta completada descuenta las existencias de cada artículo vinculado.
-- El trigger de inventario impide que la operación deje stock negativo.
CREATE TRIGGER IF NOT EXISTS trg_sale_inventory_out
AFTER UPDATE OF status ON sales
FOR EACH ROW
WHEN OLD.status='DRAFT' AND NEW.status='COMPLETED'
BEGIN
  UPDATE sale_items
  SET cost_cents=COALESCE((SELECT current_cost_cents FROM inventory_items WHERE id=sale_items.inventory_item_id),0)
  WHERE sale_id=NEW.id AND inventory_item_id IS NOT NULL;

  INSERT INTO inventory_movements(
    inventory_item_id,movement_type,direction,quantity,unit_cost_cents,movement_date,
    origin_table,origin_id,notes,allow_negative
  )
  SELECT i.inventory_item_id,'SALE','OUT',i.quantity,
         COALESCE((SELECT current_cost_cents FROM inventory_items WHERE id=i.inventory_item_id),0),
         substr(NEW.sold_at,1,10),'sale_items',i.id,
         'Salida automática por venta '||NEW.sale_number,0
  FROM sale_items i
  WHERE i.sale_id=NEW.id AND i.inventory_item_id IS NOT NULL;
END;
