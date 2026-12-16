import {initializeDatabase,refreshLanCatalog} from './database.js';

export const money=c=>new Intl.NumberFormat('es-CU',{style:'currency',currency:'CUP',minimumFractionDigits:2}).format((Number(c)||0)/100);
const today=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Havana',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
const num=v=>Number(v);
async function db(){const r=await initializeDatabase();if(!r.available)throw Error('El inventario funciona en la aplicación de escritorio, donde SQLite guarda los datos localmente.');return r.db;}
const STOCK_SQL="i.opening_quantity+COALESCE(SUM(CASE m.direction WHEN 'IN' THEN m.quantity ELSE -m.quantity END),0)";
export async function listInventoryCategories(){const x=await db();return x.select('SELECT id,name FROM inventory_categories WHERE is_active=1 ORDER BY name');}
export async function listUnits(){const x=await db();return x.select('SELECT id,code,name,abbreviation,unit_type,decimal_places,factor_to_base FROM units_of_measure WHERE is_active=1 ORDER BY name');}
export async function createCustomUnit({name,abbreviation,unitType,decimalPlaces=3,factorToBase=1}){
 const x=await db(),n=String(name||'').trim(),a=String(abbreviation||'').trim(),factor=Number(String(factorToBase).replace(',','.')),places=Number(decimalPlaces);
 if(n.length<2||!a)throw Error('Escribe el nombre y la abreviatura de la unidad.');
 if(!['COUNT','WEIGHT','VOLUME','LENGTH','OTHER'].includes(unitType))throw Error('Selecciona un tipo de unidad válido.');
 if(!Number.isFinite(factor)||factor<=0)throw Error('La equivalencia debe ser mayor que cero.');
 if(!Number.isInteger(places)||places<0||places>4)throw Error('Los decimales deben estar entre 0 y 4.');
 const code='CUSTOM_'+n.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,'_').replace(/^_|_$/g,'').slice(0,24)+'_'+Date.now().toString(36).toUpperCase();
 await x.execute('INSERT INTO units_of_measure(code,name,abbreviation,unit_type,decimal_places,factor_to_base) VALUES($1,$2,$3,$4,$5,$6)',[code,n,a,unitType,places,factor]);
 return (await x.select('SELECT id,code,name,abbreviation,unit_type,decimal_places,factor_to_base FROM units_of_measure WHERE code=$1',[code]))[0];
}
export async function listInventoryItems({activeOnly=true,categoryId=null,search=''}={}){
 const x=await db(),where=[],args=[];
 if(activeOnly)where.push('i.is_active=1');
 if(categoryId){args.push(categoryId);where.push('i.category_id=$'+args.length);}
 if(search.trim()){args.push('%'+search.trim()+'%');where.push("(i.name LIKE $"+args.length+" OR COALESCE(i.sku,'') LIKE $"+args.length+")");}
 return x.select(`SELECT i.id,i.sku,i.name,i.description,i.category_id,c.name category_name,i.unit_id,u.name unit_name,u.abbreviation unit_abbreviation,u.unit_type,u.factor_to_base,u.decimal_places,i.item_type,i.minimum_stock,i.current_cost_cents,i.sale_price_cents,i.is_active,i.notes,
 ${STOCK_SQL} current_stock,
 CAST(ROUND((${STOCK_SQL})*i.current_cost_cents) AS INTEGER) stock_value_cents
 FROM inventory_items i JOIN units_of_measure u ON u.id=i.unit_id LEFT JOIN inventory_categories c ON c.id=i.category_id
 LEFT JOIN inventory_movements m ON m.inventory_item_id=i.id
 ${where.length?'WHERE '+where.join(' AND '):''}
 GROUP BY i.id ORDER BY i.is_active DESC,i.name COLLATE NOCASE`,args);
}
export async function inventorySummary(){
 const x=await db();
 const r=await x.select(`SELECT COUNT(*) item_count,
 COALESCE(SUM(CASE WHEN q.current_stock<=0 THEN 1 ELSE 0 END),0) zero_stock_count,
 COALESCE(SUM(CASE WHEN q.current_stock>0 AND q.current_stock<=q.minimum_stock THEN 1 ELSE 0 END),0) low_stock_count,
 COALESCE(SUM(ROUND(q.current_stock*q.current_cost_cents)),0) total_value_cents
 FROM (SELECT i.id,i.minimum_stock,i.current_cost_cents,i.opening_quantity+COALESCE(SUM(CASE m.direction WHEN 'IN' THEN m.quantity ELSE -m.quantity END),0) current_stock
 FROM inventory_items i LEFT JOIN inventory_movements m ON m.inventory_item_id=i.id WHERE i.is_active=1 GROUP BY i.id) q`);
 return r[0]||{item_count:0,zero_stock_count:0,low_stock_count:0,total_value_cents:0};
}
export async function createInventoryItem({sku,name,description,categoryId,unitId,itemType='INGREDIENT',minimumStock=0,initialStock=0,unitCost=0,salePrice=0,notes=''}){
 const x=await db(),n=String(name||'').trim(),q=num(initialStock),min=num(minimumStock),cost=Math.round(num(unitCost)*100),price=Math.round(num(salePrice)*100);
 if(n.length<2)throw Error('El nombre del insumo debe tener al menos dos caracteres.');
 if(!unitId)throw Error('Selecciona una unidad de medida.');
 if(!['INGREDIENT','BEVERAGE','PACKAGING','RESALE','OTHER'].includes(itemType))throw Error('Tipo de insumo no válido.');
 if(!Number.isFinite(q)||q<0||!Number.isFinite(min)||min<0)throw Error('Las existencias y el stock mínimo no pueden ser negativos.');
 if(cost<0||price<0)throw Error('Los costos y precios no pueden ser negativos.');
 const units=await x.select('SELECT id,decimal_places FROM units_of_measure WHERE id=$1 AND is_active=1',[unitId]);
 if(!units.length)throw Error('La unidad seleccionada no está activa.');
 const precision=10**Number(units[0].decimal_places);
 if(Math.abs(q*precision-Math.round(q*precision))>1e-7||Math.abs(min*precision-Math.round(min*precision))>1e-7)throw Error('La cantidad supera los decimales permitidos por la unidad.');
 const r=await x.execute(`INSERT INTO inventory_items(sku,name,description,category_id,unit_id,item_type,minimum_stock,opening_quantity,current_cost_cents,sale_price_cents,is_active,notes)
 VALUES($1,$2,$3,$4,$5,$6,$7,0,$8,$9,1,$10)`,[String(sku||'').trim()||null,n,String(description||'').trim()||null,categoryId||null,unitId,itemType,min,cost,price,String(notes||'').trim()||null]);
 if(q>0)await x.execute(`INSERT INTO inventory_movements(inventory_item_id,movement_type,direction,quantity,unit_cost_cents,movement_date,notes)
 VALUES($1,'ADJUSTMENT_IN','IN',$2,$3,$4,'Existencia inicial')`,[r.lastInsertId,q,cost,today()]);
 await refreshLanCatalog(x).catch(()=>{});
 return r.lastInsertId;
}
export async function updateInventoryItem({id,sku,name,description,categoryId,unitId,itemType,minimumStock,salePrice,notes,isActive=true}){
 const x=await db(),n=String(name||'').trim(),min=num(minimumStock),price=Math.round(num(salePrice)*100);
 if(!id||n.length<2)throw Error('Completa el nombre del insumo.');
 if(min<0||price<0||!Number.isFinite(min)||!Number.isFinite(price))throw Error('Revisa el stock mínimo y el precio.');
 const existing=await x.select('SELECT unit_id FROM inventory_items WHERE id=$1',[id]);
 if(!existing.length)throw Error('No se encontró el insumo.');
 if(Number(existing[0].unit_id)!==Number(unitId)){const movements=await x.select('SELECT COUNT(*) n FROM inventory_movements WHERE inventory_item_id=$1',[id]);if(Number(movements[0]?.n||0)>0)throw Error('No se puede cambiar la unidad de un insumo que ya tiene movimientos en el Kardex.');const recipes=await x.select('SELECT (SELECT COUNT(*) FROM recipe_ingredients WHERE inventory_item_id=$1)+(SELECT COUNT(*) FROM recipes WHERE output_item_id=$1) n',[id]);if(Number(recipes[0]?.n||0)>0)throw Error('No se puede cambiar la unidad de un producto que ya forma parte de una receta. Crea un nuevo producto si necesitas otra unidad base.');}
 if(!['INGREDIENT','BEVERAGE','PACKAGING','RESALE','OTHER'].includes(itemType))throw Error('Tipo de insumo no válido.');
 const units=await x.select('SELECT decimal_places FROM units_of_measure WHERE id=$1 AND is_active=1',[unitId]);
 if(!units.length)throw Error('La unidad seleccionada no está activa.');
 const precision=10**Number(units[0].decimal_places);
 if(Math.abs(min*precision-Math.round(min*precision))>1e-7)throw Error('El stock mínimo supera los decimales permitidos.');
 await x.execute(`UPDATE inventory_items SET sku=$1,name=$2,description=$3,category_id=$4,unit_id=$5,item_type=$6,minimum_stock=$7,sale_price_cents=$8,notes=$9,is_active=$10,updated_at=CURRENT_TIMESTAMP WHERE id=$11`,
 [String(sku||'').trim()||null,n,String(description||'').trim()||null,categoryId||null,unitId,itemType,min,price,String(notes||'').trim()||null,isActive?1:0,id]);
 await refreshLanCatalog(x).catch(()=>{});
}
export async function addInventoryMovement({itemId,direction,movementType,quantity,unitId=null,unitCost=0,date,notes=''}){
 const x=await db(),q=num(quantity),cost=Math.round(num(unitCost)*100);
 if(!itemId||!Number.isFinite(q)||q<=0)throw Error('Selecciona un insumo e introduce una cantidad mayor que cero.');
 if(!['IN','OUT'].includes(direction))throw Error('Tipo de movimiento no válido.');
 const allowed=direction==='IN'?['PURCHASE','ADJUSTMENT_IN','RETURN']:['ADJUSTMENT_OUT','WASTE','PRODUCTION_OUT'];
 if(!allowed.includes(movementType))throw Error('El tipo de movimiento no corresponde a la entrada o salida.');
 if(cost<0||!Number.isFinite(cost))throw Error('El costo unitario no es válido.');
 const item=await x.select('SELECT i.id,u.id base_unit_id,u.unit_type base_unit_type,u.factor_to_base base_factor,u.decimal_places FROM inventory_items i JOIN units_of_measure u ON u.id=i.unit_id WHERE i.id=$1 AND i.is_active=1',[itemId]);
 if(!item.length)throw Error('El insumo no existe o está inactivo.');
 const inputUnit=unitId?await x.select('SELECT id,name,abbreviation,unit_type,factor_to_base,decimal_places FROM units_of_measure WHERE id=$1 AND is_active=1',[unitId]):[];
 if(unitId&&!inputUnit.length)throw Error('La unidad seleccionada no está activa.');
 const selected=inputUnit[0]||{id:item[0].base_unit_id,name:'',abbreviation:'',unit_type:item[0].base_unit_type,factor_to_base:item[0].base_factor,decimal_places:item[0].decimal_places};
 if(selected.unit_type!==item[0].base_unit_type)throw Error('La unidad de entrada debe pertenecer al mismo tipo de medida que la unidad base del producto.');
 const ratio=Number(selected.factor_to_base)/Number(item[0].base_factor),baseCost=ratio>0?cost/ratio:cost;
 const inputPrecision=10**Number(selected.decimal_places);
 if(Math.abs(q*inputPrecision-Math.round(q*inputPrecision))>1e-7)throw Error('La cantidad supera los decimales permitidos por la unidad de entrada.');
 const precision=10**Number(item[0].decimal_places),baseQuantity=Math.round(q*ratio*precision)/precision;
 if(baseQuantity<=0)throw Error('La cantidad es demasiado pequeña para la precisión de la unidad base.');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date||today()))throw Error('La fecha no es válida.');
 const r=await x.execute(`INSERT INTO inventory_movements(inventory_item_id,movement_type,direction,quantity,unit_cost_cents,movement_date,notes,allow_negative)
 VALUES($1,$2,$3,$4,$5,$6,$7,0)`,[itemId,movementType,direction,baseQuantity,Math.round(baseCost),date||today(),[String(notes||'').trim(),unitId&&Number(unitId)!==Number(item[0].base_unit_id)?('Cantidad introducida: '+q+' '+selected.abbreviation+'; convertida a '+baseQuantity.toFixed(4)+' '+(await x.select('SELECT abbreviation FROM units_of_measure WHERE id=$1',[item[0].base_unit_id]))[0].abbreviation):''].filter(Boolean).join(' · ')||null]);
 await refreshLanCatalog(x).catch(()=>{});
 return r.lastInsertId;
}
export async function listInventoryMovements({itemId=null,from=null,to=null,limit=300}={}){
 const x=await db(),where=[],args=[];
 if(itemId){args.push(itemId);where.push('m.inventory_item_id=$'+args.length);}
 if(from){args.push(from);where.push('m.movement_date >= $'+args.length);}
 if(to){args.push(to);where.push('m.movement_date <= $'+args.length);}
 args.push(Math.min(1000,Math.max(1,Number(limit)||300)));
 return x.select(`SELECT m.*,i.name item_name,i.sku,u.abbreviation unit_abbreviation FROM inventory_movements m
 JOIN inventory_items i ON i.id=m.inventory_item_id JOIN units_of_measure u ON u.id=i.unit_id
 ${where.length?'WHERE '+where.join(' AND '):''} ORDER BY m.movement_date DESC,m.id DESC LIMIT $${args.length}`,args);
}

/** Retira un insumo del catálogo sin destruir su historial contable. */
export async function deleteInventoryItem(id){
 const x=await db();
 if(!id||!Number.isInteger(Number(id)))throw Error('No se identificó el insumo que deseas borrar.');
 const found=await x.select('SELECT id,name FROM inventory_items WHERE id=$1',[Number(id)]);
 if(!found.length)throw Error('El insumo ya no existe o fue eliminado.');
 await x.execute("UPDATE inventory_items SET is_active=0,updated_at=CURRENT_TIMESTAMP WHERE id=$1",[Number(id)]);
 await refreshLanCatalog(x).catch(()=>{});
 return found[0].name;
}
