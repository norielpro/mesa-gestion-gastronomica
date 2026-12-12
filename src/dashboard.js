import { salesToday } from './sales.js';
import { listAccounts } from './accounts.js';
import { expenseSummary } from './expenses.js';
import { inventorySummary } from './inventory.js';
import { resultData } from './final-modules.js';

const money=c=>new Intl.NumberFormat('es-CU',{style:'currency',currency:'CUP',minimumFractionDigits:2}).format((Number(c)||0)/100);
const havanaToday=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Havana',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
async function refresh(){
 const key=(location.hash.replace(/^#\/?/,'').split('/')[0]||'dashboard');if(key!=='dashboard')return;
 const cards=document.querySelectorAll('.overview-grid .metric-card');if(cards.length!==4)return;
 try{
  const day=havanaToday(),[sales,accounts,expenses,inventory]=await Promise.all([salesToday(),listAccounts(),expenseSummary({from:day,to:day}),inventorySummary()]);
  const cash=accounts.filter(a=>a.account_type==='CASH').reduce((s,a)=>s+Number(a.balance_cents),0);
  const bank=accounts.filter(a=>a.account_type==='BANK').reduce((s,a)=>s+Number(a.balance_cents),0);
  const values=[money(sales.total),money(cash),money(bank),money(expenses.total.total_cents)];
  const notes=[Number(sales.count||0)+' ventas completadas','Cuentas activas de Caja','Cuentas activas de Transferencias','Gastos contabilizados hoy'];
  cards.forEach((card,i)=>{const v=card.querySelector('.metric-value'),n=card.querySelector('.metric-note');if(v)v.textContent=values[i];if(n)n.textContent=notes[i];});
  const dashboard=document.querySelector('.dashboard-grid');
  if(dashboard&&!document.getElementById('dashboardInventory'))dashboard.insertAdjacentHTML('beforeend','<section class="panel" id="dashboardInventory"><div class="panel-head"><div><h2>Inventario y alertas</h2><div class="panel-sub">Existencias y valoración</div></div><a href="#/inventario">Revisar inventario →</a></div><div class="fm-metrics"><article class="fm-metric"><span>Valor estimado</span><b>'+money(inventory.total_value_cents)+'</b></article><article class="fm-metric"><span>Stock bajo</span><b>'+inventory.low_stock_count+'</b></article><article class="fm-metric"><span>Agotados</span><b>'+inventory.zero_stock_count+'</b></article></div><p class="inv-dashboard-alert '+(inventory.low_stock_count+inventory.zero_stock_count?'has-alerts':'')+'">'+(inventory.low_stock_count+inventory.zero_stock_count?('Hay '+(inventory.low_stock_count+inventory.zero_stock_count)+' insumo(s) que requieren revisión.'):'No hay alertas de existencias.')+'</p></section>');
  if(dashboard&&!document.getElementById('dashboardResults'))dashboard.insertAdjacentHTML('beforeend','<section class="panel" id="dashboardResults"><div class="panel-head"><div><h2>Resultados de hoy</h2><div class="panel-sub">Ingresos, costos y utilidad estimada</div></div><a href="#/resultados">Ver informe →</a></div><div class="fm-metrics"><article class="fm-metric"><span>Ingresos</span><b>'+money(results.revenue)+'</b></article><article class="fm-metric"><span>Costo de ventas</span><b>'+money(results.cost)+'</b></article><article class="fm-metric"><span>Gastos operativos</span><b>'+money(results.expenses)+'</b></article><article class="fm-metric"><span>Utilidad neta estimada</span><b>'+money(results.net)+'</b></article></div></section>');
  const invMetrics=document.querySelector('#dashboardInventory .fm-metrics');
  if(invMetrics)invMetrics.innerHTML='<article class="fm-metric"><span>Valor estimado</span><b>'+money(inventory.total_value_cents)+'</b></article><article class="fm-metric"><span>Stock bajo</span><b>'+inventory.low_stock_count+'</b></article><article class="fm-metric"><span>Agotados</span><b>'+inventory.zero_stock_count+'</b></article>';
  const invAlert=document.querySelector('#dashboardInventory .inv-dashboard-alert');
  if(invAlert){const alertCount=Number(inventory.low_stock_count||0)+Number(inventory.zero_stock_count||0);invAlert.textContent=alertCount?'Hay '+alertCount+' insumo(s) que requieren revisión.':'No hay alertas de existencias.';invAlert.classList.toggle('has-alerts',alertCount>0);}
  const resultsMetrics=document.querySelector('#dashboardResults .fm-metrics');
  if(resultsMetrics)resultsMetrics.innerHTML='<article class="fm-metric"><span>Ingresos</span><b>'+money(results.revenue)+'</b></article><article class="fm-metric"><span>Costo de ventas</span><b>'+money(results.cost)+'</b></article><article class="fm-metric"><span>Gastos operativos</span><b>'+money(results.expenses)+'</b></article><article class="fm-metric"><span>Utilidad neta estimada</span><b>'+money(results.net)+'</b></article>';
  const status=document.getElementById('databaseStatus');if(status)status.textContent='SQLite local conectada · CUP';
  const button=document.querySelector('.page-heading .primary-btn');if(button){button.disabled=false;button.removeAttribute('title');button.onclick=()=>location.hash='#/ventas';}
 }catch(e){console.error('No se pudo actualizar el resumen de Mesa:',e);}
}
window.addEventListener('hashchange',refresh);
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',refresh);else refresh();
setInterval(refresh,15000);
