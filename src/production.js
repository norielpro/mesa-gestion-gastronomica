import { initializeDatabase, refreshLanCatalog } from './database.js';

async function db(){const state=await initializeDatabase();if(!state.available)throw Error('La producción está disponible en la aplicación de escritorio con SQLite.');return state.db;}
const number=v=>Number(String(v??'').replace(',','.'));
const today=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Havana',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};

export async function productionCatalog(){
 const x=await db();
 const [items,units]=await Promise.all([
  x.select(`SELECT i.id,i.name,i.item_type,i.sale_price_cents,i.current_cost_cents,u.id unit_id,u.name unit_name,u.abbreviation unit_abbreviation,u.unit_type,u.factor_to_base,u.decimal_places,
   i.opening_quantity+COALESCE((SELECT SUM(CASE m.direction WHEN 'IN' THEN m.quantity ELSE -m.quantity END) FROM inventory_movements m WHERE m.inventory_item_id=i.id),0) current_stock
   FROM inventory_items i JOIN units_of_measure u ON u.id=i.unit_id WHERE i.is_active=1 ORDER BY i.name`),
  x.select('SELECT id,code,name,abbreviation,unit_type,factor_to_base,decimal_places FROM units_of_measure WHERE is_active=1 ORDER BY name')
 ]);
 return {items,units};
}
export async function listRecipes(){
 const x=await db();
 return x.select(`SELECT r.id,r.name,r.yield_quantity,r.instructions,r.is_active,r.output_item_id,i.name output_name,i.sale_price_cents,u.abbreviation output_unit,
  COALESCE((SELECT ROUND(SUM(ri.quantity_per_batch*ru.factor_to_base/iu.factor_to_base*ing.current_cost_cents)) FROM recipe_ingredients ri JOIN inventory_items ing ON ing.id=ri.inventory_item_id JOIN units_of_measure iu ON iu.id=ing.unit_id JOIN units_of_measure ru ON ru.id=ri.unit_id WHERE ri.recipe_id=r.id),0) recipe_cost_cents,
  (SELECT COUNT(*) FROM recipe_ingredients ri WHERE ri.recipe_id=r.id) ingredient_count
  FROM recipes r JOIN inventory_items i ON i.id=r.output_item_id JOIN units_of_measure u ON u.id=r.yield_unit_id
  ORDER BY r.is_active DESC,r.name COLLATE NOCASE`);
}
export async function createRecipe({name,outputItemId,yieldQuantity,ingredients,instructions=''}){
 const x=await db(),n=String(name||'').trim(),yieldQty=number(yieldQuantity);
 if(n.length<2||!outputItemId||!Number.isFinite(yieldQty)||yieldQty<=0)throw Error('Completa el nombre, el producto elaborado y el rendimiento de la receta.');
 if(!Array.isArray(ingredients)||!ingredients.length)throw Error('Añade al menos un ingrediente a la receta.');
 if(new Set(ingredients.map(line=>Number(line.inventoryItemId))).size!==ingredients.length)throw Error('No repitas el mismo insumo en varias líneas de la receta; suma sus cantidades en una sola línea.');
 const output=(await x.select('SELECT i.id,i.item_type,i.sale_price_cents,u.decimal_places FROM inventory_items i JOIN units_of_measure u ON u.id=i.unit_id WHERE i.id=$1 AND i.is_active=1',[outputItemId]))[0];
 if(!output||output.item_type==='INGREDIENT')throw Error('El producto elaborado debe existir en el inventario y no puede ser un insumo.');
 const outputPrecision=10**Number(output.decimal_places||0);
 if(Math.abs(yieldQty*outputPrecision-Math.round(yieldQty*outputPrecision))>1e-7)throw Error('El rendimiento debe respetar los decimales permitidos por la unidad del producto elaborado.');
 for(const line of ingredients){
  const q=number(line.quantity);
  if(!line.inventoryItemId||!line.unitId||!Number.isFinite(q)||q<=0)throw Error('Revisa las cantidades y unidades de los ingredientes.');
  const ok=await x.select('SELECT ru.decimal_places FROM inventory_items i JOIN units_of_measure iu ON iu.id=i.unit_id JOIN units_of_measure ru ON ru.id=$2 WHERE i.id=$1 AND i.item_type=\'INGREDIENT\' AND i.is_active=1 AND iu.unit_type=ru.unit_type',[line.inventoryItemId,line.unitId]);
  if(!ok.length)throw Error('Cada ingrediente debe ser un insumo activo con una unidad compatible.');
  const precision=10**Number(ok[0].decimal_places||0);
  if(Math.abs(q*precision-Math.round(q*precision))>1e-7)throw Error('La cantidad de cada ingrediente debe respetar los decimales permitidos por su unidad.');
 }
 const result=await x.execute('INSERT INTO recipes(name,output_item_id,yield_quantity,yield_unit_id,instructions) VALUES($1,$2,$3,(SELECT unit_id FROM inventory_items WHERE id=$2),$4)',[n,outputItemId,yieldQty,String(instructions||'').trim()||null]);
 try{
  for(const line of ingredients)await x.execute('INSERT INTO recipe_ingredients(recipe_id,inventory_item_id,quantity_per_batch,unit_id) VALUES($1,$2,$3,$4)',[result.lastInsertId,line.inventoryItemId,number(line.quantity),line.unitId]);
 }catch(error){
  await x.execute('DELETE FROM recipes WHERE id=$1',[result.lastInsertId]).catch(()=>{});
  throw error;
 }
 return result.lastInsertId;
}
export async function getRecipeDetails(recipeId){
 const x=await db();
 const recipe=(await x.select('SELECT r.*,i.name output_name,u.abbreviation output_unit FROM recipes r JOIN inventory_items i ON i.id=r.output_item_id JOIN units_of_measure u ON u.id=r.yield_unit_id WHERE r.id=$1',[recipeId]))[0];
 if(!recipe)throw Error('No se encontró la receta.');
 recipe.ingredients=await x.select(`SELECT ri.*,i.name ingredient_name,iu.abbreviation inventory_unit,ru.abbreviation recipe_unit
  FROM recipe_ingredients ri JOIN inventory_items i ON i.id=ri.inventory_item_id
  JOIN units_of_measure iu ON iu.id=i.unit_id JOIN units_of_measure ru ON ru.id=ri.unit_id
  WHERE ri.recipe_id=$1 ORDER BY i.name`,[recipeId]);
 return recipe;
}
export async function recordProduction({recipeId,multiplier=1,date=today(),notes=''}){
 const x=await db(),factor=number(multiplier);
 if(!recipeId||!Number.isFinite(factor)||factor<=0)throw Error('Selecciona una receta y una cantidad de lotes válida.');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('La fecha de producción no es válida.');
 const recipe=(await x.select('SELECT r.id,r.yield_quantity,u.decimal_places FROM recipes r JOIN inventory_items i ON i.id=r.output_item_id JOIN units_of_measure u ON u.id=i.unit_id WHERE r.id=$1 AND r.is_active=1 AND i.is_active=1',[recipeId]))[0];
 if(!recipe)throw Error('La receta no existe o está inactiva, o su producto elaborado fue desactivado.');
 const outputQuantity=number(recipe.yield_quantity)*factor;
 const outputPrecision=10**Number(recipe.decimal_places||0);
 if(Math.abs(outputQuantity*outputPrecision-Math.round(outputQuantity*outputPrecision))>1e-7)throw Error('La cantidad elaborada no respeta la precisión de la unidad del producto. Ajusta el número de lotes.');
 const result=await x.execute('INSERT INTO production_batches(recipe_id,multiplier,output_quantity,production_date,notes) VALUES($1,$2,$3,$4,$5)',[recipeId,factor,outputQuantity,date,String(notes||'').trim()||null]);
 await refreshLanCatalog(x).catch(()=>{});
 return {id:result.lastInsertId,outputQuantity};
}
export async function listProductionHistory(limit=100){
 const x=await db();
 return x.select(`SELECT p.id,p.production_date,p.multiplier,p.output_quantity,p.total_cost_cents,p.notes,r.name recipe_name,i.name output_name,u.abbreviation output_unit
 FROM production_batches p JOIN recipes r ON r.id=p.recipe_id JOIN inventory_items i ON i.id=r.output_item_id
 JOIN units_of_measure u ON u.id=r.yield_unit_id ORDER BY p.production_date DESC,p.id DESC LIMIT $1`,[Math.min(500,Math.max(1,Number(limit)||100))]);
}
