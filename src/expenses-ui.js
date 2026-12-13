import {listExpenseCategories,listExpenses,expenseSummary,createExpense,createExpenseCategory,listCustomExpenseCategories,renameExpenseCategory,deleteExpenseCategory,cancelExpense,money} from './expenses.js';
import {listAccounts} from './accounts.js';
const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Havana',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
const monthStart=()=>today().slice(0,8)+'01';
let categories=[],accounts=[];
const modal=(title,body)=>'<div class="expense-modal" id="expenseModal"><section class="expense-modal-card" role="dialog" aria-modal="true" aria-labelledby="expenseModalTitle"><div class="expense-modal-head"><h2 id="expenseModalTitle">'+title+'</h2><button type="button" id="closeExpenseModal" aria-label="Cerrar">×</button></div>'+body+'</section></div>';
function page(){return `<div class="page-heading"><div><div class="eyebrow">OPERACIONES · ETAPA 5</div><h1>Gastos</h1><p>Registra y clasifica cada salida de dinero de tu negocio.</p></div><span class="currency-pill">Moneda única: CUP</span></div>
<div class="expense-metrics" id="expenseMetrics"><div class="expense-loading">Calculando gastos del mes…</div></div>
<section class="expense-report panel"><div class="expense-section-head"><div><h2>Gastos por categoría</h2><p>Distribución de los gastos contabilizados en el período.</p></div><span id="expensePeriodLabel"></span></div><div id="expenseCategoryReport" class="expense-category-report"></div></section>
<div class="expense-toolbar"><div><h2>Registro de gastos</h2><p>Los gastos contabilizados descuentan el saldo de Caja o Banco automáticamente.</p></div><div class="expense-toolbar-actions"><button class="secondary-btn" id="manageExpenseCategories">Administrar conceptos</button><button class="primary-btn" id="newExpense">＋ Registrar gasto</button></div></div>
<section class="panel expense-history"><div class="expense-filters">
<label><span>Desde</span><input id="expenseFrom" type="date" value="${monthStart()}"></label>
<label><span>Hasta</span><input id="expenseTo" type="date" value="${today()}"></label>
<label><span>Categoría</span><select id="expenseCategoryFilter"><option value="">Todas</option></select></label>
<label><span>Cuenta</span><select id="expenseAccountFilter"><option value="">Todas</option></select></label>
<label><span>Estado</span><select id="expenseStatusFilter"><option value="ALL">Todos</option><option value="POSTED">Contabilizados</option><option value="CANCELLED">Anulados</option></select></label>
<button class="secondary-btn" id="clearExpenseFilters">Limpiar</button></div>
<div id="expenseRows" class="expense-table-wrap">Cargando gastos…</div></section><div id="expenseModalHost"></div>`;}
function filters(){return {from:$('#expenseFrom')?.value||null,to:$('#expenseTo')?.value||null,categoryId:$('#expenseCategoryFilter')?.value||null,accountId:$('#expenseAccountFilter')?.value||null,status:$('#expenseStatusFilter')?.value||'ALL'};}
async function refresh(){
 try{
  const f=filters(),period={from:f.from,to:f.to};
  const [summary,rows]=await Promise.all([expenseSummary(period),listExpenses(f)]);
  const metric=$('#expenseMetrics');if(metric)metric.innerHTML='<article><span>Total de gastos del período</span><b>'+money(summary.total.total_cents)+'</b><small>'+summary.total.expense_count+' gasto(s) contabilizado(s)</small></article><article><span>Promedio por gasto</span><b>'+money(summary.total.expense_count?Math.round(summary.total.total_cents/summary.total.expense_count):0)+'</b><small>Solo operaciones contabilizadas</small></article>';
  const report=$('#expenseCategoryReport');if(report){const max=Math.max(1,...summary.categories.map(c=>Number(c.total_cents)));report.innerHTML=summary.categories.length?summary.categories.map(c=>'<div class="expense-category-row"><div><b>'+esc(c.name)+'</b><strong>'+money(c.total_cents)+'</strong></div><div class="expense-bar"><i style="width:'+Math.max(2,Number(c.total_cents)/max*100)+'%"></i></div><small>'+c.expense_count+' gasto(s)</small></div>').join(''):'<div class="expense-empty">No hay gastos contabilizados en este período.</div>';}
  const label=$('#expensePeriodLabel');if(label)label.textContent=(f.from||'Inicio')+' — '+(f.to||'Hoy');
  renderRows(rows);
 }catch(e){const m=$('#expenseMetrics');if(m)m.innerHTML='<div class="expense-error">'+esc(e.message)+'</div>';const r=$('#expenseRows');if(r)r.textContent=e.message;}
}
function renderRows(rows){const box=$('#expenseRows');if(!box)return;if(!rows.length){box.innerHTML='<div class="expense-empty">No hay gastos que coincidan con los filtros.</div>';return;}
 box.innerHTML='<table><thead><tr><th>Fecha</th><th>Número</th><th>Descripción</th><th>Categoría</th><th>Cuenta</th><th>Estado</th><th>Importe</th><th></th></tr></thead><tbody>'+rows.map(e=>'<tr><td>'+esc(e.expense_date)+'</td><td><b>'+esc(e.expense_number)+'</b><small class="expense-reference">'+esc(e.document_reference||'')+'</small></td><td>'+esc(e.description)+'</td><td>'+esc(e.category_name||'Sin categoría')+'</td><td>'+esc(e.account_name)+'</td><td><span class="expense-status '+(e.status==='POSTED'?'posted':'cancelled')+'">'+(e.status==='POSTED'?'Contabilizado':'Anulado')+'</span></td><td class="expense-amount">'+money(e.amount_cents)+'</td><td>'+(e.status==='POSTED'?'<button class="expense-cancel" data-cancel="'+e.id+'">Anular</button>':'—')+'</td></tr>').join('')+'</tbody></table>';}

async function openExpenseConceptManager(){
 const host=$('#expenseModalHost');
 const draw=async()=>{
  const items=await listCustomExpenseCategories();
  const body=items.length?'<div class="expense-concept-list">'+items.map(c=>'<div class="expense-concept-item"><span>'+esc(c.name)+'</span><div><button type="button" class="secondary-btn" data-concept-edit="'+c.id+'">Editar</button><button type="button" class="expense-concept-delete" data-concept-delete="'+c.id+'">Eliminar</button></div></div>').join('')+'</div>':'<div class="expense-empty">Todavía no has creado conceptos personalizados.</div>';
  host.innerHTML=modal('Administrar conceptos de gastos',body+'<p class="expense-hint">Al editar un concepto, los gastos anteriores conservarán el nombre original. Al eliminarlo, dejará de aparecer para nuevos gastos, pero permanecerá en el historial.</p>');
  bindModal();
  host.querySelectorAll('[data-concept-edit]').forEach(button=>button.onclick=async()=>{
   const item=items.find(c=>String(c.id)===button.dataset.conceptEdit);if(!item)return;
   const name=prompt('Nuevo nombre para «'+item.name+'»:',item.name);if(name===null)return;
   button.disabled=true;try{await renameExpenseCategory(item.id,name);categories=await listExpenseCategories();await draw();await refreshCategoryFilter();}catch(err){alert(err.message);button.disabled=false;}
  });
  host.querySelectorAll('[data-concept-delete]').forEach(button=>button.onclick=async()=>{
   const item=items.find(c=>String(c.id)===button.dataset.conceptDelete);if(!item)return;
   if(!confirm('¿Eliminar «'+item.name+'» de los conceptos disponibles? Los gastos anteriores se conservarán.'))return;
   button.disabled=true;try{await deleteExpenseCategory(item.id);categories=await listExpenseCategories();await draw();await refreshCategoryFilter();}catch(err){alert(err.message);button.disabled=false;}
  });
 };
 await draw();
}
async function refreshCategoryFilter(){
 const select=$('#expenseCategoryFilter');if(!select)return;
 const old=select.value;select.innerHTML='<option value="">Todas</option>'+categories.map(c=>'<option value="'+c.id+'">'+esc(c.name)+'</option>').join('');
 if(categories.some(c=>String(c.id)===old))select.value=old;
}
function openNewExpense(){
 const catOptions=categories.map(c=>'<option value="'+c.id+'">'+esc(c.name)+'</option>').join('');
 const accountOptions=accounts.map(a=>'<option value="'+a.id+'">'+esc(a.name)+' · '+(a.account_type==='CASH'?'Caja':'Banco')+' · '+money(a.balance_cents)+'</option>').join('');
 const body='<form id="expenseForm"><label class="expense-field"><span>Concepto del gasto</span><div class="expense-category-picker"><select name="category" required>'+catOptions+'</select><button type="button" class="secondary-btn" id="toggleNewExpenseCategory">＋ Nuevo concepto</button></div></label><div class="expense-new-category" id="newExpenseCategoryBox" hidden><input id="newExpenseCategoryName" maxlength="60" placeholder="Escribe tu concepto, por ejemplo: Gas para cocina"><button type="button" class="primary-btn" id="saveNewExpenseCategory">Guardar concepto</button></div><label class="expense-field"><span>Cuenta de pago</span><select name="account" required>'+accountOptions+'</select><small>El importe se descontará de esta cuenta.</small></label><label class="expense-field"><span>Descripción del gasto</span><input name="description" required maxlength="180" placeholder="Ej. Compra de alimentos"></label><div class="expense-form-grid"><label class="expense-field"><span>Importe (CUP)</span><input name="amount" type="number" min=".01" step=".01" required placeholder="0,00"></label><label class="expense-field"><span>Fecha</span><input name="date" type="date" value="'+today()+'" required></label></div><label class="expense-field"><span>Comprobante o referencia (opcional)</span><input name="reference" maxlength="100" placeholder="Número de recibo o factura"></label><p class="expense-hint">Al guardar, el gasto quedará contabilizado y se generará una salida automática en Caja o Banco. Si no hay saldo suficiente, el sistema rechazará la operación.</p><div id="expenseFormMessage" class="expense-form-message"></div><div class="expense-form-actions"><button type="button" class="secondary-btn" id="cancelExpenseModal">Cancelar</button><button type="submit" class="primary-btn">Guardar gasto</button></div></form>';
 $('#expenseModalHost').innerHTML=modal('Registrar nuevo gasto',body);bindModal();$('#cancelExpenseModal').onclick=closeModal;
 $('#toggleNewExpenseCategory').onclick=()=>{const box=$('#newExpenseCategoryBox');box.hidden=!box.hidden;if(!box.hidden)$('#newExpenseCategoryName').focus();};
 $('#saveNewExpenseCategory').onclick=async()=>{const input=$('#newExpenseCategoryName'),button=$('#saveNewExpenseCategory'),msg=$('#expenseFormMessage');button.disabled=true;try{const category=await createExpenseCategory(input.value);categories=await listExpenseCategories();const select=$('#expenseForm select[name="category"]');select.innerHTML=categories.map(c=>'<option value="'+c.id+'">'+esc(c.name)+'</option>').join('');select.value=String(category.id);$('#expenseCategoryFilter').innerHTML='<option value="">Todas</option>'+categories.map(c=>'<option value="'+c.id+'">'+esc(c.name)+'</option>').join('');$('#newExpenseCategoryBox').hidden=true;input.value='';msg.className='expense-form-message ok';msg.textContent='Concepto «'+category.name+'» agregado.';}catch(err){msg.textContent=err.message;}finally{button.disabled=false;}};
 $('#expenseForm').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.currentTarget),b=e.currentTarget.querySelector('[type=submit]'),msg=$('#expenseFormMessage');b.disabled=true;try{const result=await createExpense({categoryId:f.get('category'),accountId:f.get('account'),description:f.get('description'),amount:f.get('amount'),date:f.get('date'),reference:f.get('reference')});closeModal();await refresh();await loadAccounts();alert('Gasto '+result.number+' registrado correctamente.');}catch(err){msg.textContent=err.message;b.disabled=false;}};
}
async function loadAccounts(){accounts=await listAccounts();const sel=$('#expenseAccountFilter'),old=sel?.value;if(sel)sel.innerHTML='<option value="">Todas</option>'+accounts.map(a=>'<option value="'+a.id+'">'+esc(a.name)+'</option>').join('');if(sel)sel.value=old||'';}
function closeModal(){$('#expenseModalHost').innerHTML='';}
function bindModal(){$('#closeExpenseModal').onclick=closeModal;$('#expenseModal').addEventListener('click',e=>{if(e.target.id==='expenseModal')closeModal();});}
function bind(){
 $('#newExpense').onclick=openNewExpense;$('#manageExpenseCategories').onclick=()=>openExpenseConceptManager().catch(e=>alert(e.message));
 ['expenseFrom','expenseTo','expenseCategoryFilter','expenseAccountFilter','expenseStatusFilter'].forEach(id=>$('#'+id).addEventListener('change',refresh));
 $('#clearExpenseFilters').onclick=()=>{$('#expenseFrom').value='';$('#expenseTo').value='';$('#expenseCategoryFilter').value='';$('#expenseAccountFilter').value='';$('#expenseStatusFilter').value='ALL';refresh();};
 $('#expenseCategoryFilter').innerHTML='<option value="">Todas</option>'+categories.map(c=>'<option value="'+c.id+'">'+esc(c.name)+'</option>').join('');
 $('#expenseRows').addEventListener('click',async e=>{const b=e.target.closest('[data-cancel]');if(!b)return;if(!confirm('¿Anular este gasto? Se conservará en el historial y se revertirá su salida de Caja o Banco.'))return;b.disabled=true;try{await cancelExpense(Number(b.dataset.cancel));await refresh();await loadAccounts();}catch(err){alert(err.message);b.disabled=false;}});
 loadAccounts().then(refresh).catch(e=>{$('#expenseRows').textContent=e.message;});
}
async function render(){const key=(location.hash.replace(/^#\/?/,'').split('/')[0]||'dashboard');if(key!=='gastos')return;const host=$('#pageContent');if(!host)return;host.innerHTML=page();try{categories=await listExpenseCategories();bind();}catch(e){$('#expenseRows').textContent=e.message;}}
window.addEventListener('hashchange',render);if((location.hash.replace(/^#\/?/,'').split('/')[0]||'dashboard')==='gastos')render();
