import { salesToday } from './sales.js';
import { listAccounts } from './accounts.js';
import { expenseSummary } from './expenses.js';
import { inventorySummary } from './inventory.js';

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
  const notes=[Number(sales.count||0)+' ventas completadas','Cuentas activas de Caja','Cuentas activas de Banco','Gastos contabilizados hoy'];
  cards.forEach((card,i)=>{const v=card.querySelector('.metric-value'),n=card.querySelector('.metric-note');if(v)v.textContent=values[i];if(n)n.textContent=notes[i];});
  const dashboard=document.querySelector('.dashboard-grid');
  if(dashboard&&!document.getElementById('dashboardInventory'))dashboard.insertAdjacentHTML('beforeend','<section class="panel" id="dashboardInventory"><div class="panel-head"><div><h2>Inventario y alertas</h2><div class="panel-sub">Existencias y valoración</div></div><a href="#/inventario">Revisar inventario →</a></div><div class="fm-metrics"><article class="fm-metric"><span>Valor estimado</span><b>'+money(inventory.total_value_cents)+'</b></article><article class="fm-metric"><span>Stock bajo</span><b>'+inventory.low_stock_count+'</b></article><article class="fm-metric"><span>Agotados</span><b>'+inventory.zero_stock_count+'</b></article></div><p class="inv-dashboard-alert '+(inventory.low_stock_count+inventory.zero_stock_count?'has-alerts':'')+'">'+(inventory.low_stock_count+inventory.zero_stock_count?('Hay '+(inventory.low_stock_count+inventory.zero_stock_count)+' insumo(s) que requieren revisión.'):'No hay alertas de existencias.')+'</p></section>');
  const status=document.getElementById('databaseStatus');if(status)status.textContent='SQLite local conectada · CUP';
  const button=document.querySelector('.page-heading .primary-btn');if(button){button.disabled=false;button.removeAttribute('title');button.onclick=()=>location.hash='#/ventas';}
 }catch(e){console.error('No se pudo actualizar el resumen de Mesa:',e);}
}
window.addEventListener('hashchange',refresh);
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',refresh);else refresh();
