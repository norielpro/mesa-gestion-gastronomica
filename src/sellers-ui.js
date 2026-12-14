import { initializeDatabase } from './database.js';
import { saleDetail, money } from './sales.js';
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today=()=>{const d=new Date(),p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());};
const monthStart=()=>today().slice(0,8)+'01';
let db=null,sellers=[],sales=[],summary=[];
async function connect(){const r=await initializeDatabase();if(!r.available)throw Error('Abre MenuCraft en la computadora principal para consultar las ventas de los vendedores.');db=r.db;}
function page(){return '<div class="page-heading"><div><div class="eyebrow">CONTROL DE VENTAS POR VENDEDOR</div><h1>Vendedores</h1><p>Consulta cuánto ha vendido cada persona, qué productos registró y cuánto dinero se ha cobrado.</p></div><button class="secondary-btn" id="sellerReportRefresh">↻ Actualizar</button></div><section class="panel seller-report-filters"><label>Desde<input id="sellerFrom" type="date" value="'+monthStart()+'"></label><label>Hasta<input id="sellerTo" type="date" value="'+today()+'"></label><label>Vendedor<select id="sellerFilter"><option value="">Todos los vendedores</option></select></label><button class="primary-btn" id="sellerApply">Consultar</button></section><div id="sellerReportContent"><div class="seller-report-loading">Consultando ventas en SQLite…</div></div><div id="sellerDetailHost"></div>';}
async function load(){
 if(!db)await connect();
 const [people]=await Promise.all([db.select("SELECT id,username,full_name,is_active,last_login_at FROM users WHERE role='CASHIER' ORDER BY full_name COLLATE NOCASE")]);
 sellers=people;
 const from=$('#sellerFrom').value,to=$('#sellerTo').value,sellerId=$('#sellerFilter').value;
 if(from&&to&&from>to)throw Error('La fecha inicial no puede ser posterior a la fecha final.');
 const args=[from||'0000-01-01',to||'9999-12-31'];
 let filter="s.status='COMPLETED' AND substr(s.sold_at,1,10)>=$1 AND substr(s.sold_at,1,10)<=$2";
 if(sellerId){args.push(Number(sellerId));filter+=' AND u.id=$3';}
 [summary,sales]=await Promise.all([
  db.select("SELECT u.id seller_id,u.full_name,u.username,u.is_active,COUNT(s.id) sale_count,COALESCE(SUM(s.total_cents),0) total_cents,COALESCE(SUM((SELECT COALESCE(SUM(p.amount_cents),0) FROM sale_payments p WHERE p.sale_id=s.id AND p.status='POSTED')),0) paid_cents FROM users u LEFT JOIN sales s ON s.created_by=u.id AND s.status='COMPLETED' AND substr(s.sold_at,1,10)>=$1 AND substr(s.sold_at,1,10)<=$2 WHERE u.role='CASHIER' "+(sellerId?"AND u.id=$3 ":"")+"GROUP BY u.id ORDER BY total_cents DESC,u.full_name COLLATE NOCASE",args),
  db.select("SELECT s.id,s.sale_number,s.sold_at,s.total_cents,COALESCE((SELECT SUM(p.amount_cents) FROM sale_payments p WHERE p.sale_id=s.id AND p.status='POSTED'),0) paid_cents,(SELECT COUNT(*) FROM sale_items i WHERE i.sale_id=s.id) lines,COALESCE(s.area_name_snapshot,'General') area_name,u.id seller_id,u.full_name seller_name FROM sales s JOIN users u ON u.id=s.created_by AND u.role='CASHIER' WHERE "+filter+" ORDER BY s.id DESC LIMIT 1000",args)
 ]);
 const sel=$('#sellerFilter'),old=sellerId;sel.innerHTML='<option value="">Todos los vendedores</option>'+sellers.map(s=>'<option value="'+s.id+'">'+esc(s.full_name)+(s.is_active?'':' · Inactivo')+'</option>').join('');sel.value=old;
 renderReport();
}
function renderReport(){
 const count=sales.length,total=sales.reduce((n,s)=>n+Number(s.total_cents),0),paid=sales.reduce((n,s)=>n+Number(s.paid_cents),0);
 const cards=summary.map(s=>'<article class="seller-performance-card"><div><b>'+esc(s.full_name)+'</b><small>@'+esc(s.username)+' · '+(s.is_active?'Activo':'Inactivo')+'</small></div><strong>'+money(s.total_cents)+'</strong><span>'+s.sale_count+' ventas · Cobrado '+money(s.paid_cents)+'</span><button type="button" data-seller-card="'+s.seller_id+'">Ver sus ventas →</button></article>').join('');
 const rows=sales.map(s=>'<tr><td><b>'+esc(s.sale_number)+'</b><small>'+esc(s.sold_at)+'</small></td><td>'+esc(s.seller_name)+'</td><td>'+esc(s.area_name)+'</td><td>'+s.lines+'</td><td class="seller-amount">'+money(s.total_cents)+'</td><td>'+money(s.paid_cents)+'</td><td><button class="seller-detail-btn" data-sale-detail="'+s.id+'">Ver detalle</button></td></tr>').join('');
 $('#sellerReportContent').innerHTML='<div class="seller-report-metrics"><article><span>Ventas registradas</span><b>'+count+'</b></article><article><span>Importe vendido</span><b>'+money(total)+'</b></article><article><span>Dinero cobrado</span><b>'+money(paid)+'</b></article><article><span>Pendiente</span><b>'+money(total-paid)+'</b></article></div><section class="panel seller-performance"><div class="seller-report-section-head"><div><h2>Rendimiento por vendedor</h2><p>Totales calculados según el período seleccionado.</p></div></div><div class="seller-performance-grid">'+(cards||'<p class="seller-report-empty">No hay vendedores registrados.</p>')+'</div></section><section class="panel seller-sales-list"><div class="seller-report-section-head"><div><h2>Detalle de ventas</h2><p>Selecciona una venta para consultar los productos, pagos y comprobante.</p></div><span>'+count+' registros</span></div><div class="seller-report-table"><table><thead><tr><th>Comprobante / fecha</th><th>Vendedor</th><th>Área</th><th>Artículos</th><th>Total</th><th>Cobrado</th><th></th></tr></thead><tbody>'+(rows||'<tr><td colspan="7" class="seller-report-empty">No hay ventas en este período.</td></tr>')+'</tbody></table></div></section>';
 $('#sellerReportContent').querySelectorAll('[data-sale-detail]').forEach(b=>b.onclick=()=>showSale(Number(b.dataset.saleDetail)));
 $('#sellerReportContent').querySelectorAll('[data-seller-card]').forEach(b=>{b.onclick=()=>{$('#sellerFilter').value=b.dataset.sellerCard;load().catch(showError);};});
}
async function showSale(id){
 try{
  const d=await saleDetail(id),s=d.sale;
  const lines=d.items.map(i=>'<tr><td>'+esc(i.item_name_snapshot)+'</td><td>'+Number(i.quantity).toLocaleString('es-CU')+'</td><td>'+money(i.unit_price_cents)+'</td><td>'+money(i.line_total_cents)+'</td></tr>').join('');
  const payments=d.payments.map(p=>'<div class="seller-payment-line"><span>'+esc(p.payment_method)+' · '+esc(p.account_name)+'</span><b>'+money(p.amount_cents)+'</b></div>').join('');
  $('#sellerDetailHost').innerHTML='<div class="seller-detail-backdrop" id="sellerDetailBackdrop"><section class="seller-detail-modal" role="dialog" aria-modal="true"><header><div><small>COMPROBANTE DE VENTA</small><h2>'+esc(s.sale_number)+'</h2></div><button id="sellerDetailClose" aria-label="Cerrar">×</button></header><div class="seller-detail-meta"><span>Fecha: '+esc(s.sold_at)+'</span><span>Área: '+esc(s.area_name_snapshot||'General')+'</span><span>Estado: '+esc(s.status)+'</span></div><div class="seller-detail-table"><table><thead><tr><th>Producto</th><th>Cant.</th><th>Precio</th><th>Importe</th></tr></thead><tbody>'+lines+'</tbody></table></div><div class="seller-detail-totals"><div><span>Subtotal</span><b>'+money(s.subtotal_cents)+'</b></div><div><span>Descuento</span><b>'+money(s.discount_cents)+'</b></div><div><span>Impuestos</span><b>'+money(s.tax_cents)+'</b></div><div class="total"><span>Total</span><b>'+money(s.total_cents)+'</b></div></div><h3>Pagos registrados</h3>'+(payments||'<p>No hay pagos registrados.</p>')+'<div class="seller-payment-line"><span>Total cobrado</span><b>'+money(s.paid_cents)+'</b></div><div class="seller-payment-line"><span>Pendiente</span><b>'+money(Number(s.total_cents)-Number(s.paid_cents))+'</b></div></section></div>';
  const close=()=>$('#sellerDetailHost').innerHTML='';$('#sellerDetailClose').onclick=close;$('#sellerDetailBackdrop').onclick=e=>{if(e.target.id==='sellerDetailBackdrop')close();};
 }catch(e){showError(e.message);}
}
function showError(e){$('#sellerReportContent').innerHTML='<div class="seller-report-error">'+esc(e?.message||e)+'</div>';}
async function render(){if((location.hash.replace('#/','').split('/')[0]||'dashboard')!=='vendedores')return;const host=$('#pageContent');if(!host)return;host.innerHTML=page();$('#sellerApply').onclick=()=>load().catch(showError);$('#sellerReportRefresh').onclick=()=>load().catch(showError);$('#sellerFrom').onchange=()=>load().catch(showError);$('#sellerTo').onchange=()=>load().catch(showError);await load().catch(showError);}
window.addEventListener('app:route-rendered',e=>{if(e.detail?.key==='vendedores')render();});
if((location.hash.replace('#/','').split('/')[0]||'dashboard')==='vendedores')render();
