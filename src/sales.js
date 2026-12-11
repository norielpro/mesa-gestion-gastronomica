import { initializeDatabase, refreshLanCatalog } from './database.js';
export const money=c=>new Intl.NumberFormat('es-CU',{style:'currency',currency:'CUP',minimumFractionDigits:2}).format((Number(c)||0)/100);
const cents=v=>Math.round((Number(v)||0)*100);
const stamp=()=>{const d=new Date(),p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+'T'+p(d.getHours())+':'+p(d.getMinutes())+':'+p(d.getSeconds());};
async function db(){const x=await initializeDatabase();if(!x.available)throw Error('Para guardar ventas, abre Mesa en la aplicación de escritorio. El navegador no conecta con SQLite.');return x.db;}
export async function listSales(){const x=await db();return x.select("SELECT s.id,s.sale_number,s.sold_at,s.total_cents,s.status,COALESCE((SELECT SUM(p.amount_cents) FROM sale_payments p WHERE p.sale_id=s.id AND p.status='POSTED'),0) paid_cents,(SELECT COUNT(*) FROM sale_items i WHERE i.sale_id=s.id) lines FROM sales s WHERE s.status='COMPLETED' ORDER BY s.id DESC LIMIT 100");}
export async function salesToday(){const x=await db(),day=stamp().slice(0,10),r=await x.select("SELECT COUNT(*) count,COALESCE(SUM(total_cents),0) total FROM sales WHERE status='COMPLETED' AND substr(sold_at,1,10)=$1",[day]);return r[0]||{count:0,total:0};}
export async function saleDetail(id){const x=await db(),s=await x.select("SELECT s.*,COALESCE((SELECT SUM(amount_cents) FROM sale_payments WHERE sale_id=s.id AND status='POSTED'),0) paid_cents FROM sales s WHERE id=$1",[id]);if(!s.length)throw Error('No se encontró la venta.');const items=await x.select('SELECT * FROM sale_items WHERE sale_id=$1 ORDER BY id',[id]),payments=await x.select('SELECT p.*,a.name account_name FROM sale_payments p JOIN financial_accounts a ON a.id=p.account_id WHERE p.sale_id=$1 ORDER BY p.id',[id]);return{sale:s[0],items,payments};}
export async function saveSale({items,discount,paymentMethod,paidAmount,reference,notes}){
 const x=await db(),lines=items.map(i=>({name:String(i.name||'').trim(),qty:Number(i.qty),price:cents(i.price),inventoryItemId:i.inventoryItemId?Number(i.inventoryItemId):null}));
 if(!lines.length||lines.some(i=>!i.name||!Number.isFinite(i.qty)||i.qty<=0||i.price<0||(i.inventoryItemId!==null&&!Number.isInteger(i.inventoryItemId))))throw Error('Completa los productos, cantidades y precios.');
 for(const i of lines){if(i.inventoryItemId!==null){const linked=await x.select('SELECT id FROM inventory_items WHERE id=$1 AND is_active=1',[i.inventoryItemId]);if(!linked.length)throw Error('Uno de los insumos seleccionados no está activo en el inventario.');}}
 const subtotal=lines.reduce((a,i)=>a+Math.round(i.qty*i.price),0),disc=cents(discount),total=subtotal-disc,paid=cents(paidAmount);
 if(disc<0||disc>subtotal)throw Error('El descuento no puede superar el subtotal.');
 if(paid<=0||paid>total)throw Error('El importe recibido debe ser mayor que cero y no superar el total.');
 const type=paymentMethod==='CASH'?'CASH':'BANK',accounts=await x.select('SELECT id FROM financial_accounts WHERE account_type=$1 AND is_active=1 ORDER BY id LIMIT 1',[type]);
 if(!accounts.length)throw Error(type==='CASH'?'No hay una Caja activa.':'No hay una cuenta de Banco activa.');
 const now=stamp(),day=now.slice(0,10).replaceAll('-',''),count=await x.select('SELECT COUNT(*) n FROM sales WHERE substr(sold_at,1,10)=$1',[now.slice(0,10)]),number='VTA-'+day+'-'+String(Number(count[0]?.n||0)+1).padStart(4,'0');let id;
 try{const ins=await x.execute("INSERT INTO sales(sale_number,sold_at,subtotal_cents,discount_cents,tax_cents,total_cents,status,notes) VALUES($1,$2,$3,$4,0,$5,'DRAFT',$6)",[number,now,subtotal,disc,total,notes?.trim()||null]);id=ins.lastInsertId;
 for(const i of lines)await x.execute("INSERT INTO sale_items(sale_id,inventory_item_id,item_name_snapshot,quantity,unit_price_cents,cost_cents,line_discount_cents,line_total_cents) VALUES($1,$2,$3,$4,$5,0,0,$6)",[id,i.inventoryItemId,i.name,i.qty,i.price,Math.round(i.qty*i.price)]);
 await x.execute("UPDATE sales SET status='COMPLETED' WHERE id=$1",[id]);
 await x.execute("INSERT INTO sale_payments(sale_id,account_id,payment_method,amount_cents,reference_number,paid_at,status) VALUES($1,$2,$3,$4,$5,$6,'POSTED')",[id,accounts[0].id,paymentMethod,paid,reference?.trim()||null,now]);
 await refreshLanCatalog(x).catch(()=>{});
 return{id,number,total,paid,balance:total-paid};
 }catch(e){if(id)try{await x.execute("UPDATE sales SET status='CANCELLED' WHERE id=$1 AND status IN ('DRAFT','COMPLETED')",[id]);}catch{}throw e;}
}
