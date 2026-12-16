import { initializeDatabase, refreshLanCatalog } from './database.js';
export const money=c=>new Intl.NumberFormat('es-CU',{style:'currency',currency:'CUP',minimumFractionDigits:2}).format((Number(c)||0)/100);
const cents=v=>Math.round((Number(v)||0)*100);
const stamp=()=>{const d=new Date(),p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+'T'+p(d.getHours())+':'+p(d.getMinutes())+':'+p(d.getSeconds());};
async function db(){const x=await initializeDatabase();if(!x.available)throw Error('Para guardar ventas, abre Mesa en la aplicación de escritorio. El navegador no conecta con SQLite.');return x.db;}
export async function commercialOptions(){const x=await db();const [areas,taxes,discounts]=await Promise.all([
 x.select('SELECT id,name FROM sales_areas WHERE is_active=1 ORDER BY name COLLATE NOCASE'),
 x.select("SELECT id,name,rate_basis_points,calculation_mode,scope,scope_id FROM tax_rules WHERE is_active=1 ORDER BY id"),
 x.select("SELECT id,name,discount_type,value,scope,scope_id,max_discount_cents,requires_authorization FROM discount_rules WHERE is_active=1 AND (starts_at IS NULL OR starts_at<=strftime('%Y-%m-%dT%H:%M','now','localtime')) AND (ends_at IS NULL OR ends_at>=strftime('%Y-%m-%dT%H:%M','now','localtime')) ORDER BY name COLLATE NOCASE")
]);return {areas,taxes,discounts};}
export function calculateCommercialTotals(subtotal,manualDiscount,discountRule,taxes){
 let discount=cents(manualDiscount);
 if(discountRule){
  const ruleValue=Number(discountRule.value);
  const configured=discountRule.discount_type==='PERCENT'?Math.round(subtotal*ruleValue/10000):ruleValue;
  discount+=discountRule.max_discount_cents==null?configured:Math.min(configured,Number(discountRule.max_discount_cents));
 }
 if(discount<0||discount>subtotal)throw Error('El descuento no puede superar el subtotal.');
 const discounted=subtotal-discount, active=(taxes||[]).filter(t=>t.scope==='ALL'||!t.scope);
 const inclusive=active.filter(t=>t.calculation_mode==='INCLUSIVE'),exclusive=active.filter(t=>t.calculation_mode!=='INCLUSIVE');
 const inclusiveRate=inclusive.reduce((n,t)=>n+Number(t.rate_basis_points),0);
 const includedTotal=inclusiveRate>0?Math.round(discounted*inclusiveRate/(10000+inclusiveRate)):0;
 const taxableBase=discounted-includedTotal;
 let allocated=0;
 const taxLines=inclusive.map((t,i)=>{const amount=i===inclusive.length-1?includedTotal-allocated:(inclusiveRate>0?Math.round(includedTotal*Number(t.rate_basis_points)/inclusiveRate):0);allocated+=amount;return {tax_rule_id:t.id,name:t.name,rate_basis_points:Number(t.rate_basis_points),calculation_mode:'INCLUSIVE',taxable_base_cents:taxableBase,tax_cents:amount};});
 for(const t of exclusive){const amount=Math.round(taxableBase*Number(t.rate_basis_points)/10000);taxLines.push({tax_rule_id:t.id,name:t.name,rate_basis_points:Number(t.rate_basis_points),calculation_mode:'EXCLUSIVE',taxable_base_cents:taxableBase,tax_cents:amount});}
 const taxLinesTotal=Math.round(taxLines.reduce((n,t)=>n+t.tax_cents,0));
 const tax=Math.round(taxLines.filter(t=>t.calculation_mode==='EXCLUSIVE').reduce((n,t)=>n+t.tax_cents,0));
 return {discount,tax,taxLines,taxLinesTotal,total:discounted+tax};
}
export async function listSales(){const x=await db();return x.select("SELECT s.id,s.sale_number,s.sold_at,s.total_cents,s.status,COALESCE((SELECT SUM(p.amount_cents) FROM sale_payments p WHERE p.sale_id=s.id AND p.status='POSTED'),0) paid_cents,(SELECT COUNT(*) FROM sale_items i WHERE i.sale_id=s.id) lines,COALESCE(s.area_name_snapshot,'General') area_name FROM sales s WHERE s.status='COMPLETED' ORDER BY s.id DESC LIMIT 100");}
export async function listSellerSales(){
 const x=await db();
 return x.select("SELECT s.id,s.sale_number,s.sold_at,s.total_cents,COALESCE((SELECT SUM(p.amount_cents) FROM sale_payments p WHERE p.sale_id=s.id AND p.status='POSTED'),0) paid_cents,(SELECT COUNT(*) FROM sale_items i WHERE i.sale_id=s.id) lines,COALESCE(s.area_name_snapshot,'General') area_name,u.full_name seller_name FROM sales s JOIN users u ON u.id=s.created_by AND u.role='CASHIER' WHERE s.status='COMPLETED' ORDER BY s.id DESC LIMIT 200");
}
export async function salesToday(){const x=await db(),day=stamp().slice(0,10),r=await x.select("SELECT COUNT(*) count,COALESCE(SUM(total_cents),0) total FROM sales WHERE status='COMPLETED' AND substr(sold_at,1,10)=$1",[day]);return r[0]||{count:0,total:0};}
export async function saleDetail(id){const x=await db(),s=await x.select("SELECT s.*,COALESCE((SELECT SUM(amount_cents) FROM sale_payments WHERE sale_id=s.id AND status='POSTED'),0) paid_cents FROM sales s WHERE id=$1",[id]);if(!s.length)throw Error('No se encontró la venta.');const [items,payments,taxLines]=await Promise.all([x.select('SELECT * FROM sale_items WHERE sale_id=$1 ORDER BY id',[id]),x.select('SELECT p.*,a.name account_name FROM sale_payments p JOIN financial_accounts a ON a.id=p.account_id WHERE p.sale_id=$1 ORDER BY p.id',[id]),x.select('SELECT * FROM sale_tax_lines WHERE sale_id=$1 ORDER BY id',[id])]);return{sale:s[0],items,payments,taxLines};}
export async function activeSalesDay(){const x=await db();const rows=await x.select("SELECT s.id,s.session_number,s.opened_at,a.name account_name FROM cash_register_sessions s JOIN financial_accounts a ON a.id=s.account_id WHERE s.status='OPEN' AND date(s.opened_at,'localtime')=date('now','localtime') ORDER BY s.id DESC LIMIT 1");return rows[0]||null;}
export async function saveSale({items,discount,discountRuleId,areaId,paymentMethod,paidAmount,reference,notes}){
 const x=await db(),lines=items.map(i=>({name:String(i.name||'').trim(),qty:Number(i.qty),price:cents(i.price),inventoryItemId:i.inventoryItemId?Number(i.inventoryItemId):null}));
 if(!lines.length||lines.some(i=>!i.name||!Number.isFinite(i.qty)||i.qty<=0||i.price<0||(i.inventoryItemId!==null&&!Number.isInteger(i.inventoryItemId))))throw Error('Completa los productos, cantidades y precios.');
 for(const i of lines){if(i.inventoryItemId!==null){const linked=await x.select("SELECT id FROM inventory_items WHERE id=$1 AND is_active=1 AND item_type<>'INGREDIENT'",[i.inventoryItemId]);if(!linked.length)throw Error('Uno de los productos seleccionados no está activo o no se puede vender.');}}
 const daySession=await activeSalesDay();if(!daySession)throw Error('No se puede vender: primero debes abrir la caja e iniciar la jornada desde Caja y Banco.');
 const subtotal=lines.reduce((a,i)=>a+Math.round(i.qty*i.price),0),paid=cents(paidAmount),options=await commercialOptions();
 const area=options.areas.find(a=>Number(a.id)===Number(areaId));
 if(!area)throw Error('Selecciona un área de venta activa para registrar esta venta.');
 const rule=discountRuleId?options.discounts.find(d=>Number(d.id)===Number(discountRuleId)):null;
 if(discountRuleId&&!rule)throw Error('El descuento seleccionado ya no está activo.');
 if(rule&&rule.scope==='AREA'&&Number(rule.scope_id)!==Number(area.id))throw Error('Este descuento no corresponde al área seleccionada.');
 if(rule&&!['ALL','AREA'].includes(rule.scope))throw Error('Este tipo de descuento aún no está disponible.');
 const totals=calculateCommercialTotals(subtotal,discount,rule,options.taxes);
 if(!['CASH','BANK_TRANSFER'].includes(paymentMethod))throw Error('La forma de cobro debe ser Caja (efectivo) o Transferencia.');
 if(paid<=0||paid>totals.total)throw Error('El importe recibido debe ser mayor que cero y no superar el total.');
 const type=paymentMethod==='CASH'?'CASH':'BANK',accounts=await x.select('SELECT id FROM financial_accounts WHERE account_type=$1 AND is_active=1 ORDER BY id LIMIT 1',[type]);
 if(!accounts.length)throw Error(type==='CASH'?'No hay una Caja activa.':'No hay una cuenta de Banco activa.');
 const now=stamp(),day=now.slice(0,10).replaceAll('-',''),count=await x.select('SELECT COUNT(*) n FROM sales WHERE substr(sold_at,1,10)=$1',[now.slice(0,10)]),number='VTA-'+day+'-'+String(Number(count[0]?.n||0)+1).padStart(4,'0');let id;
 try{
 const ins=await x.execute("INSERT INTO sales(sale_number,sold_at,subtotal_cents,discount_cents,tax_cents,total_cents,status,notes,area_id,area_name_snapshot,discount_rule_id,discount_name_snapshot) VALUES($1,$2,$3,$4,$5,$6,'DRAFT',$7,$8,$9,$10,$11)",[number,now,subtotal,totals.discount,totals.tax,totals.total,notes?.trim()||null,area.id,area.name,rule?.id??null,rule?(cents(discount)>0?rule.name+' + descuento manual':rule.name):(totals.discount?'Descuento manual':null)]);id=ins.lastInsertId;
 for(const i of lines)await x.execute("INSERT INTO sale_items(sale_id,inventory_item_id,item_name_snapshot,quantity,unit_price_cents,cost_cents,line_discount_cents,line_total_cents) VALUES($1,$2,$3,$4,$5,0,0,$6)",[id,i.inventoryItemId,i.name,i.qty,i.price,Math.round(i.qty*i.price)]);
 for(const t of totals.taxLines)await x.execute("INSERT INTO sale_tax_lines(sale_id,tax_rule_id,tax_name_snapshot,rate_basis_points,calculation_mode,taxable_base_cents,tax_cents) VALUES($1,$2,$3,$4,$5,$6,$7)",[id,t.tax_rule_id,t.name,t.rate_basis_points,t.calculation_mode,t.taxable_base_cents,t.tax_cents]);
 await x.execute("UPDATE sales SET status='COMPLETED' WHERE id=$1",[id]);
 await x.execute("INSERT INTO sale_payments(sale_id,account_id,payment_method,amount_cents,reference_number,paid_at,status) VALUES($1,$2,$3,$4,$5,$6,'POSTED')",[id,accounts[0].id,paymentMethod,paid,reference?.trim()||null,now]);
 await refreshLanCatalog(x).catch(()=>{});
 return{id,number,total:totals.total,paid,balance:totals.total-paid,area:area.name,tax:totals.tax,discount:totals.discount};
 }catch(e){if(id)try{await x.execute("UPDATE sales SET status='CANCELLED' WHERE id=$1 AND status IN ('DRAFT','COMPLETED')",[id]);}catch{}throw e;}
}

/** Resumen del día por producto y forma de cobro.
 * El importe cobrado de cada venta se distribuye proporcionalmente entre sus líneas,
 * para que los subtotales por producto sumen exactamente el cobro real de la operación. */
export async function dailyProductSales(day=stamp().slice(0,10)){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(String(day)))throw Error('Selecciona una fecha válida.');
 const x=await db();
 const rows=await x.select(`
  SELECT si.item_name_snapshot product_name,
         COALESCE(u.abbreviation,'') unit,
         SUM(si.quantity) quantity_sold,
         SUM(si.line_total_cents) sold_cents,
         SUM(CASE WHEN p.payment_method='CASH' THEN ROUND(1.0*si.line_total_cents*p.amount_cents/NULLIF(s.total_cents,0)) ELSE 0 END) cash_cents,
         SUM(CASE WHEN p.payment_method='BANK_TRANSFER' THEN ROUND(1.0*si.line_total_cents*p.amount_cents/NULLIF(s.total_cents,0)) ELSE 0 END) transfer_cents,
         COUNT(DISTINCT s.id) sale_count
  FROM sales s
  JOIN sale_items si ON si.sale_id=s.id
  LEFT JOIN inventory_items i ON i.id=si.inventory_item_id
  LEFT JOIN units_of_measure u ON u.id=i.unit_id
  LEFT JOIN sale_payments p ON p.sale_id=s.id AND p.status='POSTED'
  WHERE s.status='COMPLETED' AND substr(s.sold_at,1,10)=$1
  GROUP BY si.item_name_snapshot,COALESCE(u.abbreviation,'')
  ORDER BY sold_cents DESC,product_name COLLATE NOCASE
 `,[day]);
 const paid=await x.select(`
  SELECT COALESCE(SUM(CASE WHEN payment_method='CASH' THEN amount_cents ELSE 0 END),0) cash_cents,
         COALESCE(SUM(CASE WHEN payment_method='BANK_TRANSFER' THEN amount_cents ELSE 0 END),0) transfer_cents,
         COALESCE(SUM(amount_cents),0) received_cents
  FROM sale_payments p JOIN sales s ON s.id=p.sale_id
  WHERE p.status='POSTED' AND s.status='COMPLETED' AND substr(s.sold_at,1,10)=$1
 `,[day]);
 const totals=rows.reduce((a,r)=>({quantity:a.quantity+Number(r.quantity_sold||0),sold:a.sold+Number(r.sold_cents||0),cash:a.cash+Number(r.cash_cents||0),transfer:a.transfer+Number(r.transfer_cents||0)}),{quantity:0,sold:0,cash:0,transfer:0});
 return {day,rows,productCount:rows.length,quantity:totals.quantity,sold:totals.sold,cash:totals.cash,transfer:totals.transfer,received:Number(paid[0]?.received_cents||0)};
}
