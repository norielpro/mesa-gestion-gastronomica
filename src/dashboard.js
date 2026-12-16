import { initializeDatabase } from './database.js';
import { salesToday, dailyProductSales } from './sales.js';
import { listAccounts } from './accounts.js';
import { expenseSummary } from './expenses.js';
import { inventorySummary } from './inventory.js';
import { resultData } from './final-modules.js';

const money=c=>new Intl.NumberFormat('es-CU',{style:'currency',currency:'CUP',minimumFractionDigits:2}).format((Number(c)||0)/100);
const escapeHtml=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const havanaToday=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Havana',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
const previousDays=(end,count)=>{const [y,m,d]=end.split('-').map(Number);return Array.from({length:count},(_,i)=>new Date(Date.UTC(y,m-1,d-(count-1-i))).toISOString().slice(0,10));};
const dateLabel=day=>new Intl.DateTimeFormat('es-CU',{day:'2-digit',month:'2-digit'}).format(new Date(day+'T12:00:00'));
const dateTimeLabel=value=>{if(!value)return 'Fecha no disponible';const d=new Date(String(value).replace(' ','T'));return Number.isNaN(d.getTime())?String(value):new Intl.DateTimeFormat('es-CU',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).format(d);};

async function dashboardData(day){
 const {db}=await initializeDatabase();
 const days=previousDays(day,7),from=days[0];
 const [sales,expenses,otherMovements,transfers,opened,closed]=await Promise.all([
  db.select("SELECT substr(sold_at,1,10) day,COALESCE(SUM(total_cents),0) total FROM sales WHERE status='COMPLETED' AND substr(sold_at,1,10) BETWEEN $1 AND $2 GROUP BY substr(sold_at,1,10)",[from,day]),
  db.select("SELECT expense_date day,COALESCE(SUM(amount_cents),0) total FROM expenses WHERE status='POSTED' AND expense_date BETWEEN $1 AND $2 GROUP BY expense_date",[from,day]),
  db.select("SELECT m.id,m.movement_type,m.direction,m.amount_cents,m.movement_date,m.created_at,m.description,a.name account_name FROM financial_movements m JOIN financial_accounts a ON a.id=m.account_id WHERE m.status='POSTED' AND m.movement_type IN ('OTHER','ADJUSTMENT','REFUND','OPENING') AND m.movement_date BETWEEN $1 AND $2 ORDER BY m.id DESC LIMIT 30",[from,day]),
  db.select("SELECT t.id,t.transfer_number,t.amount_cents,t.transferred_at,t.notes,s.name source_name,d.name destination_name FROM financial_transfers t JOIN financial_accounts s ON s.id=t.source_account_id JOIN financial_accounts d ON d.id=t.destination_account_id WHERE substr(t.transferred_at,1,10) BETWEEN $1 AND $2 ORDER BY t.id DESC LIMIT 30",[from,day]),
  db.select("SELECT s.id,s.session_number,s.opened_at,s.opening_cash_cents,a.name account_name FROM cash_register_sessions s JOIN financial_accounts a ON a.id=s.account_id WHERE substr(s.opened_at,1,10) BETWEEN $1 AND $2 ORDER BY s.id DESC LIMIT 20",[from,day]),
  db.select("SELECT s.id,s.session_number,s.closed_at,s.closing_cash_cents,a.name account_name FROM cash_register_sessions s JOIN financial_accounts a ON a.id=s.account_id WHERE s.closed_at IS NOT NULL AND substr(s.closed_at,1,10) BETWEEN $1 AND $2 ORDER BY s.id DESC LIMIT 20",[from,day])
 ]);
 const byDay=Object.fromEntries(days.map(d=>[d,{day:d,sales:0,expenses:0}]));
 for(const row of sales)if(byDay[row.day])byDay[row.day].sales=Number(row.total||0);
 for(const row of expenses)if(byDay[row.day])byDay[row.day].expenses=Number(row.total||0);
 const activities=[];
 const recentSales=await db.select("SELECT id,sale_number,sold_at,total_cents,COALESCE(area_name_snapshot,'Venta') area_name FROM sales WHERE status='COMPLETED' AND substr(sold_at,1,10) BETWEEN $1 AND $2 ORDER BY id DESC LIMIT 30",[from,day]);
 const recentExpenses=await db.select("SELECT e.id,e.expense_number,e.expense_date,e.description,e.amount_cents,COALESCE(c.name,'Gasto') category_name FROM expenses e LEFT JOIN expense_categories c ON c.id=e.category_id WHERE e.status='POSTED' AND e.expense_date BETWEEN $1 AND $2 ORDER BY e.id DESC LIMIT 30",[from,day]);
 for(const x of recentSales)activities.push({kind:'sale',label:'Venta',detail:x.sale_number+' · '+x.area_name,amount:Number(x.total_cents),date:x.sold_at,sort:x.sold_at});
 for(const x of recentExpenses)activities.push({kind:'expense',label:'Gasto',detail:x.expense_number+' · '+x.description,amount:-Number(x.amount_cents),date:x.expense_date+'T12:00:00',sort:x.expense_date+'T23:59:59'});
 for(const x of otherMovements)activities.push({kind:'movement',label:x.movement_type==='OPENING'?'Apertura / fondo':x.movement_type==='REFUND'?'Reembolso':x.movement_type==='ADJUSTMENT'?'Ajuste':'Movimiento de cuenta',detail:x.account_name+' · '+x.description,amount:x.direction==='IN'?Number(x.amount_cents):-Number(x.amount_cents),date:x.created_at||x.movement_date,sort:x.created_at||x.movement_date});
 for(const x of transfers)activities.push({kind:'transfer',label:'Transferencia',detail:x.transfer_number+' · '+x.source_name+' → '+x.destination_name+(x.notes?' · '+x.notes:''),amount:0,date:x.transferred_at,sort:x.transferred_at});
 for(const x of opened)activities.push({kind:'cash',label:'Apertura de caja',detail:x.session_number+' · '+x.account_name,amount:Number(x.opening_cash_cents),date:x.opened_at,sort:x.opened_at});
 for(const x of closed)activities.push({kind:'cash',label:'Cierre de caja',detail:x.session_number+' · '+x.account_name,amount:Number(x.closing_cash_cents),date:x.closed_at,sort:x.closed_at});
 activities.sort((a,b)=>String(b.sort).localeCompare(String(a.sort)));
 return {days:days.map(d=>byDay[d]),activities:activities.slice(0,8)};
}

function renderDailyProductSales(report){
 const host=document.getElementById('dashboardDailyProducts');if(!host)return;
 if(!report.rows.length){host.innerHTML='<div class="dashboard-loading">Todavía no hay productos vendidos hoy.</div>';return;}
 const fmtQty=n=>Number(n||0).toLocaleString('es-CU',{maximumFractionDigits:4});
 host.innerHTML='<div class="daily-sales-totals"><article><small>Dinero vendido</small><b>'+money(report.sold)+'</b></article><article><small>Recibido en efectivo</small><b>'+money(report.cash)+'</b></article><article><small>Recibido por transferencia</small><b>'+money(report.transfer)+'</b></article><article><small>Cantidades vendidas</small><b>'+fmtQty(report.quantity)+'</b></article></div><div class="daily-sales-table-wrap"><table class="daily-sales-table"><thead><tr><th>Producto</th><th>Cantidad</th><th>Importe vendido</th><th>Efectivo</th><th>Transferencia</th></tr></thead><tbody>'+report.rows.map(r=>'<tr><td><strong>'+escapeHtml(r.product_name)+'</strong></td><td>'+fmtQty(r.quantity_sold)+(r.unit?' '+escapeHtml(r.unit):'')+'</td><td>'+money(r.sold_cents)+'</td><td>'+money(r.cash_cents)+'</td><td>'+money(r.transfer_cents)+'</td></tr>').join('')+'</tbody><tfoot><tr><th>Total del día</th><th>'+fmtQty(report.quantity)+'</th><th>'+money(report.sold)+'</th><th>'+money(report.cash)+'</th><th>'+money(report.transfer)+'</th></tr></tfoot></table></div><p class="daily-sales-note">El dinero recibido se distribuye proporcionalmente entre los productos de cada venta. Los importes de efectivo y transferencia reflejan los cobros registrados.</p>';
}
function renderMovementChart(days){
 const max=Math.max(1,...days.flatMap(d=>[d.sales,d.expenses]));
 return '<div class="dashboard-chart-legend"><span><i class="sale-dot"></i>Ventas</span><span><i class="expense-dot"></i>Gastos</span></div><div class="dashboard-chart-columns">'+days.map(d=>'<div class="dashboard-chart-day"><div class="dashboard-bars"><span class="dashboard-bar sales-bar" title="Ventas: '+escapeHtml(money(d.sales))+'" style="height:'+Math.max(d.sales?3:0,d.sales/max*100)+'%"></span><span class="dashboard-bar expenses-bar" title="Gastos: '+escapeHtml(money(d.expenses))+'" style="height:'+Math.max(d.expenses?3:0,d.expenses/max*100)+'%"></span></div><small>'+dateLabel(d.day)+'</small></div>').join('')+'</div><div class="dashboard-chart-totals"><span>Ventas: <b>'+money(days.reduce((s,d)=>s+d.sales,0))+'</b></span><span>Gastos: <b>'+money(days.reduce((s,d)=>s+d.expenses,0))+'</b></span></div>';
}
function renderActivity(items){
 if(!items.length)return '<div class="activity-empty"><div><div class="activity-icon">◷</div><strong>Sin actividad registrada</strong><br>Las ventas, gastos y movimientos aparecerán aquí al registrarse.</div></div>';
 const icon={sale:'↗',expense:'↘',movement:'⇄',transfer:'⇄',cash:'▣'};
 return '<div class="dashboard-activity-list">'+items.map(x=>'<article class="dashboard-activity-item"><span class="dashboard-activity-icon '+x.kind+'">'+icon[x.kind]+'</span><div class="dashboard-activity-copy"><strong>'+escapeHtml(x.label)+'</strong><small>'+escapeHtml(x.detail)+'</small><time>'+escapeHtml(dateTimeLabel(x.date))+'</time></div><b class="dashboard-activity-amount '+(x.amount>0?'positive':x.amount<0?'negative':'neutral')+'">'+(x.amount?((x.amount<0?'−':'+')+money(Math.abs(x.amount))):'—')+'</b></article>').join('')+'</div>';
}
async function refresh(){
 const key=(location.hash.replace(/^#\/?/,'').split('/')[0]||'dashboard');if(key!=='dashboard')return;
 const cards=document.querySelectorAll('.overview-grid .metric-card');if(cards.length!==4)return;
 try{
  const day=havanaToday(),[sales,accounts,expenses,inventory,results,activity,dailyProducts]=await Promise.all([salesToday(),listAccounts(),expenseSummary({from:day,to:day}),inventorySummary(),resultData(day,day),dashboardData(day),dailyProductSales(day)]);
  const cash=accounts.filter(a=>a.account_type==='CASH').reduce((s,a)=>s+Number(a.balance_cents),0);
  const bank=accounts.filter(a=>a.account_type==='BANK').reduce((s,a)=>s+Number(a.balance_cents),0);
  const values=[money(sales.total),money(cash),money(bank),money(expenses.total.total_cents)];
  const notes=[Number(sales.count||0)+' ventas completadas','Cuentas activas de Caja','Cuentas activas de Transferencias','Gastos contabilizados hoy'];
  cards.forEach((card,i)=>{const v=card.querySelector('.metric-value'),n=card.querySelector('.metric-note');if(v)v.textContent=values[i];if(n)n.textContent=notes[i];});
  renderDailyProductSales(dailyProducts);\n  const chart=document.getElementById('dashboardMovement');if(chart)chart.innerHTML=renderMovementChart(activity.days);
  const recent=document.getElementById('dashboardActivity');if(recent)recent.innerHTML=renderActivity(activity.activities);
  const invMetrics=document.querySelector('#dashboardInventory .fm-metrics');
  if(invMetrics)invMetrics.innerHTML='<article class="fm-metric"><span>Valor estimado</span><b>'+money(inventory.total_value_cents)+'</b></article><article class="fm-metric"><span>Stock bajo</span><b>'+inventory.low_stock_count+'</b></article><article class="fm-metric"><span>Agotados</span><b>'+inventory.zero_stock_count+'</b></article>';
  const invAlert=document.querySelector('#dashboardInventory .inv-dashboard-alert');
  if(invAlert){const alertCount=Number(inventory.low_stock_count||0)+Number(inventory.zero_stock_count||0);invAlert.textContent=alertCount?'Hay '+alertCount+' insumo(s) que requieren revisión.':'No hay alertas de existencias.';invAlert.classList.toggle('has-alerts',alertCount>0);}
  const resultsMetrics=document.querySelector('#dashboardResults .fm-metrics');
  if(resultsMetrics)resultsMetrics.innerHTML='<article class="fm-metric"><span>Ingresos</span><b>'+money(results.revenue)+'</b></article><article class="fm-metric"><span>Costo de ventas</span><b>'+money(results.cost)+'</b></article><article class="fm-metric"><span>Gastos operativos</span><b>'+money(results.expenses)+'</b></article><article class="fm-metric"><span>Utilidad neta estimada</span><b>'+money(results.net)+'</b></article>';
  const status=document.getElementById('databaseStatus');if(status)status.textContent='SQLite local conectada · CUP';
  const button=document.querySelector('.page-heading .primary-btn');if(button){button.disabled=false;button.removeAttribute('title');button.onclick=()=>location.hash='#/ventas';}
 }catch(e){console.error('No se pudo actualizar el resumen de Mesa:',e);const status=document.getElementById('databaseStatus');if(status)status.textContent='No se pudo actualizar · revisa la consola';}
}
window.addEventListener('hashchange',refresh);
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',refresh);else refresh();
setInterval(refresh,15000);
