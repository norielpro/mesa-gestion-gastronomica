-- Migración 10: modalidades del negocio, recetas y producción con conversiones de unidades.
-- El inventario de peso puede mantenerse en gramos con precisión decimal.
UPDATE units_of_measure SET decimal_places=3 WHERE code='G';

CREATE TABLE IF NOT EXISTS recipes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  output_item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  yield_quantity REAL NOT NULL CHECK (yield_quantity > 0),
  yield_unit_id INTEGER NOT NULL REFERENCES units_of_measure(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  instructions TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now'))
);
CREATE INDEX IF NOT EXISTS idx_recipes_output_item ON recipes(output_item_id,is_active);

CREATE TABLE IF NOT EXISTS recipe_ingredients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON UPDATE CASCADE ON DELETE CASCADE,
  inventory_item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  quantity_per_batch REAL NOT NULL CHECK (quantity_per_batch > 0),
  unit_id INTEGER NOT NULL REFERENCES units_of_measure(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  notes TEXT,
  UNIQUE(recipe_id,inventory_item_id)
);
CREATE INDEX IF NOT EXISTS idx_recipe_ingredients_recipe ON recipe_ingredients(recipe_id);

CREATE TABLE IF NOT EXISTS production_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  multiplier REAL NOT NULL CHECK (multiplier > 0),
  output_quantity REAL NOT NULL CHECK (output_quantity > 0),
  production_date TEXT NOT NULL,
  total_cost_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_cost_cents >= 0),
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now'))
);
CREATE INDEX IF NOT EXISTS idx_production_batches_date ON production_batches(production_date,id);

CREATE TRIGGER IF NOT EXISTS trg_recipe_ingredient_validation
BEFORE INSERT ON recipe_ingredients
FOR EACH ROW
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM inventory_items i
    JOIN units_of_measure iu ON iu.id=i.unit_id
    JOIN units_of_measure ru ON ru.id=NEW.unit_id
    WHERE i.id=NEW.inventory_item_id AND i.item_type='INGREDIENT'
      AND i.is_active=1 AND iu.unit_type=ru.unit_type
  ) THEN RAISE(ABORT,'RECETA_INGREDIENTE_INVALIDO: selecciona un insumo activo y unidades compatibles') END;
  SELECT CASE WHEN ABS(NEW.quantity_per_batch-ROUND(NEW.quantity_per_batch,(SELECT decimal_places FROM units_of_measure WHERE id=NEW.unit_id)))>0.0000001
    THEN RAISE(ABORT,'RECETA_PRECISION_INVALIDA: la cantidad supera los decimales permitidos por la unidad') END;
END;

CREATE TRIGGER IF NOT EXISTS trg_production_batch_validate
BEFORE INSERT ON production_batches
FOR EACH ROW
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM recipes r
    JOIN inventory_items o ON o.id=r.output_item_id
    WHERE r.id=NEW.recipe_id AND r.is_active=1 AND o.is_active=1
      AND o.item_type<>'INGREDIENT'
  ) THEN RAISE(ABORT,'RECETA_NO_DISPONIBLE: la receta o el producto elaborado no está activo') END;
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM recipe_ingredients WHERE recipe_id=NEW.recipe_id)
    THEN RAISE(ABORT,'RECETA_SIN_INGREDIENTES: añade al menos un ingrediente antes de producir') END;
  SELECT CASE WHEN ABS(NEW.output_quantity-(SELECT yield_quantity*NEW.multiplier FROM recipes WHERE id=NEW.recipe_id))>0.000001
    THEN RAISE(ABORT,'PRODUCCION_CANTIDAD_INVALIDA: revisa el rendimiento de la receta') END;
  SELECT CASE WHEN ABS(NEW.output_quantity-ROUND(NEW.output_quantity,(SELECT u.decimal_places FROM recipes r JOIN inventory_items i ON i.id=r.output_item_id JOIN units_of_measure u ON u.id=i.unit_id WHERE r.id=NEW.recipe_id)))>0.0000001
    THEN RAISE(ABORT,'PRODUCCION_PRECISION_INVALIDA: la cantidad elaborada supera los decimales permitidos por el producto') END;
END;

-- Cada lote descuenta los ingredientes y agrega las porciones elaboradas.
-- Si falta un solo insumo, SQLite revierte la inserción completa del lote.
CREATE TRIGGER IF NOT EXISTS trg_production_batch_apply
AFTER INSERT ON production_batches
FOR EACH ROW
BEGIN
  UPDATE production_batches
  SET total_cost_cents=CAST(ROUND(COALESCE((
    SELECT SUM(ri.quantity_per_batch*NEW.multiplier
      * ru.factor_to_base / iu.factor_to_base * ing.current_cost_cents)
    FROM recipe_ingredients ri
    JOIN inventory_items ing ON ing.id=ri.inventory_item_id
    JOIN units_of_measure iu ON iu.id=ing.unit_id
    JOIN units_of_measure ru ON ru.id=ri.unit_id
    WHERE ri.recipe_id=NEW.recipe_id
  ),0)) AS INTEGER)
  WHERE id=NEW.id;

  INSERT INTO inventory_movements(
    inventory_item_id,movement_type,direction,quantity,unit_cost_cents,movement_date,
    origin_table,origin_id,notes,allow_negative
  )
  SELECT ri.inventory_item_id,'PRODUCTION_OUT','OUT',
    ri.quantity_per_batch*NEW.multiplier*ru.factor_to_base/iu.factor_to_base,
    ing.current_cost_cents,NEW.production_date,'production_batches',NEW.id,
    'Consumo por producción de '||(SELECT name FROM recipes WHERE id=NEW.recipe_id),0
  FROM recipe_ingredients ri
  JOIN inventory_items ing ON ing.id=ri.inventory_item_id
  JOIN units_of_measure iu ON iu.id=ing.unit_id
  JOIN units_of_measure ru ON ru.id=ri.unit_id
  WHERE ri.recipe_id=NEW.recipe_id;

  INSERT INTO inventory_movements(
    inventory_item_id,movement_type,direction,quantity,unit_cost_cents,movement_date,
    origin_table,origin_id,notes,allow_negative
  )
  SELECT r.output_item_id,'PRODUCTION_IN','IN',NEW.output_quantity,
    CASE WHEN NEW.output_quantity>0 THEN CAST(ROUND((SELECT total_cost_cents FROM production_batches WHERE id=NEW.id)/NEW.output_quantity) AS INTEGER) ELSE 0 END,
    NEW.production_date,'production_batches',NEW.id,
    'Producción terminada: '||r.name,0
  FROM recipes r WHERE r.id=NEW.recipe_id;
END;
