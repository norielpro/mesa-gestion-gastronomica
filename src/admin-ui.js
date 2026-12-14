import { initializeDatabase } from './database.js';
import { updateAccount, closeCashSession, money as cashMoney } from './accounts.js';
import { listExpenseCategories, listExpenses, cancelExpense, updateExpense } from './expenses.js';
import { listInventoryCategories, listUnits, listInventoryItems, updateInventoryItem } from './inventory.js';

const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=c=>cashMoney(Number(c)||0);
const dateNow=()=>{const d=new Date(),p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());};
let tab='accounts',accounts=[],categories=[],inventoryCategories=[],units=[],items=[],expenseRows=[],movementRows=[],sessions=[];
async function database(){const r=await initializeDatabase();if(!r.available)throw Error('Abre MenuCraft como aplicación de escritorio para administrar los datos locales.');return r.db;}
async function audit(db,table,id,action,oldValues,newValues,detail){
 await db.execute("INSERT INTO audit_log(table_name,record_id,action,old_values,new_values,detail) VALUES($1,$2,$3,$4,$5,$6)",[table,String(id),action,oldValues?JSON.stringify(oldValues):null,newValues?JSON.stringify(newValues):null,detail||'Acción desde Administración']);
}
function heading(){return '<div class="page-heading"><div><div class="eyebrow">CONTROL DEL ADMINISTRADOR</div><h1>Administración de datos</h1><p>Edita y elimina registros sin historial; las operaciones vinculadas se anulan o archivan para conservar la trazabilidad.</p></div><button class="secondary-btn" id="adminRefresh">↻ Actualizar</button></div>';}
function tabs(){return '<div class="admin-tabs">'+[['accounts','Cuentas y cajas'],['movements','Movimientos'],['expenses','Gastos'],['inventory','Productos'],['sessions','Jornadas de caja']].map(([k,l])=>'<button type="button" data-admin-tab="'+k+'" class="'+(tab===k?'active':'')+'">'+l+'</button>').join('')+'</div>';}
function shell(){return heading()+tabs()+'<div id="adminContent"><div class="admin-loading">Cargando información de SQLite…</div></div><div id="adminModalHost"></div>';}
async function loadBase(){
 const db=await database();
 [accounts,categories,inventoryCategories,units,items,movementRows,sessions]=await Promise.all([
  db.select(`SELECT a.*,a.opening_balance_cents+COALESCE((SELECT SUM(CASE m.direction WHEN 'IN' THEN m.amount_cents ELSE -m.amount_cents END) FROM financial_movements m WHERE m.account_id=a.id AND m.status='POSTED'),0) balance_cents,(SELECT COUNT(*) FROM financial_movements m WHERE m.account_id=a.id) movement_count,
   ((SELECT COUNT(*) FROM financial_movements m WHERE m.account_id=a.id)+(SELECT COUNT(*) FROM sale_payments p WHERE p.account_id=a.id)+(SELECT COUNT(*) FROM expenses e WHERE e.account_id=a.id)+(SELECT COUNT(*) FROM financial_transfers t WHERE t.source_account_id=a.id OR t.destination_account_id=a.id)+(SELECT COUNT(*) FROM cash_register_sessions c WHERE c.account_id=a.id)+(SELECT COUNT(*) FROM liability_payments lp WHERE lp.account_id=a.id)) linked_count
   FROM financial_accounts a ORDER BY a.account_type,a.is_active DESC,a.name`),
  listExpenseCategories(),listInventoryCategories(),listUnits(),listInventoryItems({activeOnly:false}),
  db.select("SELECT m.*,a.name account_name,a.account_type FROM financial_movements m JOIN financial_accounts a ON a.id=m.account_id ORDER BY m.movement_date DESC,m.id DESC LIMIT 500"),
  db.select(`SELECT s.*,a.name account_name,
   (SELECT COUNT(*) FROM sales v WHERE v.status='COMPLETED' AND v.sold_at>=s.opened_at AND v.sold_at<=COALESCE(s.closed_at,'9999')) sales_count,
   (SELECT COUNT(*) FROM financial_movements m WHERE m.account_id=s.account_id AND m.created_at>=s.opened_at AND m.created_at<=COALESCE(s.closed_at,'9999')) movement_count
   FROM cash_register_sessions s JOIN financial_accounts a ON a.id=s.account_id ORDER BY s.id DESC LIMIT 250`)
 ]);
 expenseRows=await listExpenses({status:'ALL'});
}
function renderAccounts(){
 const rows=accounts.map(a=>{
  const activeCount=accounts.filter(x=>x.account_type===a.account_type&&x.is_active).length;
  const canDelete=Number(a.linked_count)===0&&(!a.is_active||activeCount>1);
  const actions='<button data-account-edit="'+a.id+'">Editar</button>'+
   (canDelete?'<button class="danger" data-account-delete="'+a.id+'">Eliminar</button>':
    (Number(a.linked_count)>0?'<button data-account-toggle="'+a.id+'">'+(a.is_active?'Archivar':'Reactivar')+'</button>':'<button disabled title="Debe quedar una cuenta activa de este tipo">Cuenta necesaria</button>'));
  return '<tr><td><b>'+esc(a.name)+'</b><small>'+(a.account_type==='CASH'?'Efectivo':'Transferencias')+(a.institution_name?' · '+esc(a.institution_name):'')+'</small></td><td class="admin-money">'+money(a.balance_cents)+'</td><td>'+a.movement_count+'</td><td><span class="admin-state '+(a.is_active?'on':'off')+'">'+(a.is_active?'Activa':'Archivada')+'</span></td><td><div class="admin-actions">'+actions+'</div></td></tr>';
 }).join('');
 $('#adminContent').innerHTML='<section class="panel admin-panel"><div class="admin-panel-head"><div><h2>Cuentas financieras y cajas</h2><p>Las cuentas sin operaciones pueden eliminarse. Las que tienen movimientos, pagos o jornadas se archivan para conservar la historia.</p></div></div><div class="admin-table-wrap"><table><thead><tr><th>Cuenta</th><th>Saldo actual</th><th>Movimientos</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>'+(rows||'<tr><td colspan="5" class="admin-empty">No hay cuentas.</td></tr>')+'</tbody></table></div></section>';
 $('#adminContent').querySelectorAll('[data-account-edit]').forEach(b=>b.onclick=()=>editAccount(Number(b.dataset.accountEdit)));
 $('#adminContent').querySelectorAll('[data-account-toggle]').forEach(b=>b.onclick=()=>toggleAccount(Number(b.dataset.accountToggle)));
 $('#adminContent').querySelectorAll('[data-account-delete]').forEach(b=>b.onclick=()=>deleteAccount(Number(b.dataset.accountDelete)));
}
function renderMovements(){
 const rows=movementRows.map(m=>{const manual=!m.origin_table&&m.movement_type==='OTHER'&&m.status==='POSTED';return '<tr><td>'+esc(m.movement_date)+'</td><td><b>'+esc(m.description)+'</b><small>'+esc(m.account_name)+' · '+esc(m.movement_type)+'</small></td><td>'+(m.direction==='IN'?'Entrada':'Salida')+'</td><td class="admin-money">'+(m.direction==='IN'?'+':'−')+money(m.amount_cents)+'</td><td><span class="admin-state '+(m.status==='POSTED'?'on':'off')+'">'+(m.status==='POSTED'?'Contabilizado':'Anulado')+'</span></td><td>'+(manual?'<div class="admin-actions">'+(m.status==='POSTED'?'<button data-movement-edit="'+m.id+'">Editar</button>':'')+'<button class="danger" data-movement-delete="'+m.id+'">Eliminar</button></div>':'<small class="admin-protected">Vinculado a '+esc(m.origin_table||m.movement_type)+' · se gestiona desde su origen</small>')+'</td></tr>';}).join('');
 $('#adminContent').innerHTML='<section class="panel admin-panel"><div class="admin-panel-head"><div><h2>Movimientos de Caja y Transferencias</h2><p>Los movimientos manuales se pueden editar o eliminar. Los vinculados se corrigen desde su operación de origen. Los generados por ventas, gastos y transferencias se corrigen desde su operación de origen.</p></div></div><div class="admin-table-wrap"><table><thead><tr><th>Fecha</th><th>Descripción / cuenta</th><th>Tipo</th><th>Importe</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>'+(rows||'<tr><td colspan="6" class="admin-empty">No hay movimientos.</td></tr>')+'</tbody></table></div></section>';
 $('#adminContent').querySelectorAll('[data-movement-edit]').forEach(b=>b.onclick=()=>editMovement(Number(b.dataset.movementEdit)));
 $('#adminContent').querySelectorAll('[data-movement-void]').forEach(b=>b.onclick=()=>voidMovement(Number(b.dataset.movementVoid)));
  $('#adminContent').querySelectorAll('[data-movement-delete]').forEach(b=>b.onclick=()=>deleteMovement(Number(b.dataset.movementDelete)));
}
function renderExpenses(){
 const rows=expenseRows.map(e=>'<tr><td>'+esc(e.expense_date)+'</td><td><b>'+esc(e.description)+'</b><small>'+esc(e.expense_number)+' · '+esc(e.category_name||'Sin categoría')+'</small></td><td>'+esc(e.account_name)+'</td><td class="admin-money">'+money(e.amount_cents)+'</td><td><span class="admin-state '+(e.status==='POSTED'?'on':'off')+'">'+(e.status==='POSTED'?'Contabilizado':e.status==='CANCELLED'?'Anulado':'Borrador')+'</span></td><td><div class="admin-actions">'+(e.status==='POSTED'?'<button data-expense-edit="'+e.id+'">Editar</button><button class="danger" data-expense-cancel="'+e.id+'">Eliminar</button>':'—')+'</div></td></tr>').join('');
 $('#adminContent').innerHTML='<section class="panel admin-panel"><div class="admin-panel-head"><div><h2>Gastos registrados</h2><p>Editar un gasto actualiza su movimiento asociado. Eliminarlo lo anula y revierte el egreso, conservando el comprobante.</p></div></div><div class="admin-table-wrap"><table><thead><tr><th>Fecha</th><th>Concepto</th><th>Cuenta</th><th>Importe</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>'+(rows||'<tr><td colspan="6" class="admin-empty">No hay gastos.</td></tr>')+'</tbody></table></div></section>';
 $('#adminContent').querySelectorAll('[data-expense-edit]').forEach(b=>b.onclick=()=>editExpense(Number(b.dataset.expenseEdit)));
 $('#adminContent').querySelectorAll('[data-expense-cancel]').forEach(b=>b.onclick=()=>cancelExpenseRow(Number(b.dataset.expenseCancel)));
}
function renderInventory(){
 const rows=items.map(i=>'<tr><td><b>'+esc(i.name)+'</b><small>'+esc(i.sku||'Sin código')+' · '+esc(i.item_type)+'</small></td><td class="admin-money">'+Number(i.current_stock).toLocaleString('es-CU',{maximumFractionDigits:Number(i.decimal_places||3)})+' '+esc(i.unit_abbreviation)+'</td><td>'+money(i.sale_price_cents)+'</td><td><span class="admin-state '+(i.is_active?'on':'off')+'">'+(i.is_active?'Activo':'Archivado')+'</span></td><td><div class="admin-actions"><button data-item-edit="'+i.id+'">Editar</button><button data-item-toggle="'+i.id+'">'+(i.is_active?'Archivar':'Reactivar')+'</button><button class="danger" data-item-delete="'+i.id+'">Eliminar</button></div></td></tr>').join('');
 $('#adminContent').innerHTML='<section class="panel admin-panel"><div class="admin-panel-head"><div><h2>Productos e insumos del inventario</h2><p>Editar conserva el Kardex. Eliminar solo se permite si el producto está vacío y nunca tuvo movimientos; si tiene historia, puedes archivarlo.</p></div></div><div class="admin-table-wrap"><table><thead><tr><th>Producto / insumo</th><th>Existencia</th><th>Precio venta</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>'+(rows||'<tr><td colspan="5" class="admin-empty">No hay productos.</td></tr>')+'</tbody></table></div></section>';
 $('#adminContent').querySelectorAll('[data-item-edit]').forEach(b=>b.onclick=()=>editItem(Number(b.dataset.itemEdit)));
 $('#adminContent').querySelectorAll('[data-item-toggle]').forEach(b=>b.onclick=()=>toggleItem(Number(b.dataset.itemToggle)));
  $('#adminContent').querySelectorAll('[data-item-delete]').forEach(b=>b.onclick=()=>deleteInventoryItem(Number(b.dataset.itemDelete)));
}
function renderSessions(){
 const rows=sessions.map(s=>'<tr><td><b>'+esc(s.session_number)+'</b><small>'+esc(s.account_name)+'</small></td><td>'+esc(s.opened_at)+'</td><td>'+(s.closed_at?esc(s.closed_at):'—')+'</td><td>'+money(s.opening_cash_cents)+'</td><td>'+(s.closing_cash_cents==null?'—':money(s.closing_cash_cents))+'</td><td><span class="admin-state '+(s.status==='OPEN'?'on':'off')+'">'+(s.status==='OPEN'?'Abierta':'Cerrada')+'</span></td><td>'+(s.status==='OPEN'?'<button data-session-close="'+s.id+'">Cerrar jornada</button>':'<div class="admin-actions"><button data-session-edit="'+s.id+'">Editar arqueo</button>'+(Number(s.sales_count)===0&&Number(s.movement_count)===0?'<button class="danger" data-session-delete="'+s.id+'">Eliminar caja vacía</button>':'<small class="admin-protected">Historial protegido · '+s.sales_count+' ventas · '+s.movement_count+' movimientos</small>')+'</div>')+'</td></tr>').join('');
 $('#adminContent').innerHTML='<section class="panel admin-panel"><div class="admin-panel-head"><div><h2>Jornadas y arqueos de caja</h2><p>Las jornadas cerradas con operaciones se conservan como evidencia contable. Las jornadas vacías pueden eliminarse; las abiertas se cierran con arqueo.</p></div></div><div class="admin-table-wrap"><table><thead><tr><th>Jornada</th><th>Apertura</th><th>Cierre</th><th>Fondo inicial</th><th>Efectivo contado</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>'+(rows||'<tr><td colspan="7" class="admin-empty">No hay jornadas.</td></tr>')+'</tbody></table></div></section>';
 $('#adminContent').querySelectorAll('[data-session-close]').forEach(b=>b.onclick=()=>closeSession(Number(b.dataset.sessionClose)));
  $('#adminContent').querySelectorAll('[data-session-edit]').forEach(b=>b.onclick=()=>editSession(Number(b.dataset.sessionEdit)));
  $('#adminContent').querySelectorAll('[data-session-delete]').forEach(b=>b.onclick=()=>deleteSession(Number(b.dataset.sessionDelete)));
}
function renderTab(){if(tab==='accounts')renderAccounts();else if(tab==='movements')renderMovements();else if(tab==='expenses')renderExpenses();else if(tab==='inventory')renderInventory();else renderSessions();}
function modal(title,body){$('#adminModalHost').innerHTML='<div class="admin-modal" id="adminModal"><section class="admin-modal-card" role="dialog" aria-modal="true"><header><h2>'+title+'</h2><button type="button" id="adminClose">×</button></header>'+body+'</section></div>';$('#adminClose').onclick=closeModal;$('#adminModal').onclick=e=>{if(e.target.id==='adminModal')closeModal();};}
function closeModal(){$('#adminModalHost').innerHTML='';}
async function refresh(){try{await loadBase();renderTab();}catch(e){$('#adminContent').innerHTML='<div class="admin-error">'+esc(e.message)+'</div>';}}
function editAccount(id){
 const a=accounts.find(x=>Number(x.id)===id);if(!a)return;
 modal('Editar cuenta','<form id="adminAccountForm"><label>Nombre<input name="name" required maxlength="80" value="'+esc(a.name)+'"></label><label>Banco / institución<input name="institution" maxlength="100" value="'+esc(a.institution_name||'')+'"></label><label>Referencia<input name="reference" maxlength="100" value="'+esc(a.account_reference||'')+'"></label><p class="admin-form-note">Tipo: '+(a.account_type==='CASH'?'Caja de efectivo':'Transferencias')+' · El saldo se calcula desde los movimientos.</p><div class="admin-form-message" id="adminFormMessage"></div><footer><button type="button" class="secondary-btn" id="adminCancel">Cancelar</button><button class="primary-btn">Guardar cambios</button></footer></form>');
 $('#adminCancel').onclick=closeModal;$('#adminAccountForm').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.currentTarget);try{await updateAccount({id,name:f.get('name'),institution:f.get('institution'),reference:f.get('reference')});const db=await database();await audit(db,'financial_accounts',id,'UPDATE',{name:a.name},{name:f.get('name'),institution:f.get('institution'),reference:f.get('reference')},'Edición administrativa');closeModal();await refresh();}catch(err){$('#adminFormMessage').textContent=err.message;}};
}
async function deleteAccount(id){
 const a=accounts.find(x=>Number(x.id)===id);if(!a)return;
 const db=await database();
 const refs=await db.select("SELECT (SELECT COUNT(*) FROM financial_movements WHERE account_id=$1)+(SELECT COUNT(*) FROM sale_payments WHERE account_id=$1)+(SELECT COUNT(*) FROM expenses WHERE account_id=$1)+(SELECT COUNT(*) FROM financial_transfers WHERE source_account_id=$1 OR destination_account_id=$1)+(SELECT COUNT(*) FROM cash_register_sessions WHERE account_id=$1)+(SELECT COUNT(*) FROM liability_payments WHERE account_id=$1) n",[id]);
 if(Number(refs[0]?.n||0)>0){alert('Esta cuenta tiene operaciones relacionadas. No se puede borrar sin romper el historial. Usa Archivar para retirarla de las operaciones.');return;}
 if(a.is_active&&accounts.filter(x=>x.account_type===a.account_type&&x.is_active).length<=1){alert('Debe quedar al menos una cuenta activa de este tipo.');return;}
 if(!confirm('¿Eliminar definitivamente la cuenta «'+a.name+'»? Esta acción solo está disponible porque no tiene movimientos, pagos ni jornadas asociados.'))return;
 await audit(db,'financial_accounts',id,'DELETE',{name:a.name,account_type:a.account_type,is_active:a.is_active},null,'Eliminación de cuenta sin operaciones');
 await db.execute('DELETE FROM financial_accounts WHERE id=$1',[id]);await refresh();
}
async function toggleAccount(id){
 const a=accounts.find(x=>Number(x.id)===id);if(!a)return;
 const db=await database();
 if(a.is_active){
  if(a.account_type==='CASH'){const open=await db.select("SELECT id FROM cash_register_sessions WHERE account_id=$1 AND status='OPEN'",[id]);if(open.length){alert('No puedes archivar una caja con una jornada abierta. Ciérrala primero.');return;}}
  const active=accounts.filter(x=>x.account_type===a.account_type&&x.is_active);if(active.length<=1){alert('Debe quedar al menos una cuenta activa de este tipo.');return;}
 }
 const next=a.is_active?0:1;if(!confirm((next?'¿Reactivar':'¿Archivar')+' la cuenta '+a.name+'? Los movimientos y saldos históricos se conservarán.'))return;
 await db.execute("UPDATE financial_accounts SET is_active=$1,updated_at=CURRENT_TIMESTAMP WHERE id=$2",[next,id]);
 await audit(db,'financial_accounts',id,'UPDATE',{is_active:a.is_active},{is_active:next},'Activación/archivo administrativo');await refresh();
}
function editMovement(id){
 const m=movementRows.find(x=>Number(x.id)===id);if(!m||m.origin_table||m.movement_type!=='OTHER'||m.status!=='POSTED')return;
 modal('Editar movimiento','<form id="adminMovementForm"><label>Cuenta<select name="account">'+accounts.filter(a=>a.is_active).map(a=>'<option value="'+a.id+'" '+(a.id===m.account_id?'selected':'')+'>'+esc(a.name)+'</option>').join('')+'</select></label><div class="admin-two"><label>Tipo<select name="direction"><option value="IN" '+(m.direction==='IN'?'selected':'')+'>Entrada</option><option value="OUT" '+(m.direction==='OUT'?'selected':'')+'>Salida</option></select></label><label>Importe (CUP)<input name="amount" type="number" min=".01" step=".01" value="'+(m.amount_cents/100).toFixed(2)+'" required></label></div><div class="admin-two"><label>Fecha<input name="date" type="date" value="'+esc(m.movement_date.slice(0,10))+'" required></label><label>Referencia<input name="reference" maxlength="80" value="'+esc(m.reference_number||'')+'"></label></div><label>Descripción<input name="description" maxlength="180" value="'+esc(m.description)+'" required></label><div id="adminFormMessage" class="admin-form-message"></div><footer><button type="button" class="secondary-btn" id="adminCancel">Cancelar</button><button class="primary-btn">Guardar cambios</button></footer></form>');
 $('#adminCancel').onclick=closeModal;$('#adminMovementForm').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.currentTarget),accountId=Number(f.get('account')),amount=Math.round(Number(f.get('amount'))*100),direction=f.get('direction');try{if(!Number.isSafeInteger(amount)||amount<=0)throw Error('El importe debe ser mayor que cero.');const db=await database();if(direction==='OUT'){const bal=await db.select("SELECT opening_balance_cents+COALESCE((SELECT SUM(CASE direction WHEN 'IN' THEN amount_cents ELSE -amount_cents END) FROM financial_movements WHERE account_id=$1 AND status='POSTED' AND id<>$2),0) balance FROM financial_accounts WHERE id=$1",[accountId,id]);if(!bal.length||Number(bal[0].balance)<amount)throw Error('El saldo disponible no alcanza para este movimiento.');}const old={account_id:m.account_id,direction:m.direction,amount_cents:m.amount_cents,movement_date:m.movement_date,description:m.description};const next={account_id:accountId,direction,amount_cents:amount,movement_date:f.get('date'),description:f.get('description')};await db.execute("UPDATE financial_movements SET account_id=$1,direction=$2,amount_cents=$3,movement_date=$4,description=$5,reference_number=$6 WHERE id=$7 AND status='POSTED' AND origin_table IS NULL",[accountId,direction,amount,next.movement_date,next.description,String(f.get('reference')||'').trim()||null,id]);await audit(db,'financial_movements',id,'UPDATE',old,next,'Edición administrativa');closeModal();await refresh();}catch(err){$('#adminFormMessage').textContent=err.message;}};
}
async function deleteMovement(id){
 const m=movementRows.find(x=>Number(x.id)===id);if(!m||m.origin_table||m.movement_type!=='OTHER')return;
 const db=await database();
 if(!confirm('¿Eliminar definitivamente este movimiento manual? '+(m.status==='POSTED'?'El saldo de la cuenta se recalculará al quitarlo.':'El registro anulado desaparecerá del historial.')+' Esta acción quedará anotada en auditoría.'))return;
 await audit(db,'financial_movements',id,'DELETE',{account_id:m.account_id,direction:m.direction,amount_cents:m.amount_cents,movement_date:m.movement_date,description:m.description,status:m.status},null,'Eliminación administrativa de movimiento manual');
 await db.execute("DELETE FROM financial_movements WHERE id=$1 AND origin_table IS NULL AND movement_type='OTHER'",[id]);await refresh();
}
async function voidMovement(id){
 const m=movementRows.find(x=>Number(x.id)===id);if(!m||m.origin_table||m.movement_type!=='OTHER'||m.status!=='POSTED')return;
 if(!confirm('¿Anular este movimiento? El saldo de la cuenta se recalculará y el registro quedará en el historial.'))return;
 const db=await database();await db.execute("UPDATE financial_movements SET status='VOIDED' WHERE id=$1 AND status='POSTED' AND origin_table IS NULL",[id]);await audit(db,'financial_movements',id,'UPDATE',{status:'POSTED'},{status:'VOIDED'},'Anulación administrativa');await refresh();
}
function editExpense(id){
 const e=expenseRows.find(x=>Number(x.id)===id);if(!e||e.status!=='POSTED')return;
 modal('Editar gasto','<form id="adminExpenseForm"><div class="admin-two"><label>Fecha<input name="date" type="date" value="'+esc(e.expense_date)+'" required></label><label>Importe (CUP)<input name="amount" type="number" min=".01" step=".01" value="'+(e.amount_cents/100).toFixed(2)+'" required></label></div><label>Descripción<input name="description" maxlength="180" value="'+esc(e.description)+'" required></label><div class="admin-two"><label>Concepto<select name="category">'+categories.map(c=>'<option value="'+c.id+'" '+(c.id===e.category_id?'selected':'')+'>'+esc(c.name)+'</option>').join('')+'</select></label><label>Cuenta<select name="account">'+accounts.filter(a=>a.is_active).map(a=>'<option value="'+a.id+'" '+(a.id===e.account_id?'selected':'')+'>'+esc(a.name)+'</option>').join('')+'</select></label></div><label>Referencia<input name="reference" maxlength="80" value="'+esc(e.document_reference||'')+'"></label><div id="adminFormMessage" class="admin-form-message"></div><footer><button type="button" class="secondary-btn" id="adminCancel">Cancelar</button><button class="primary-btn">Guardar cambios</button></footer></form>');
 $('#adminCancel').onclick=closeModal;$('#adminExpenseForm').onsubmit=async ev=>{ev.preventDefault();const f=new FormData(ev.currentTarget);try{await updateExpense({id,categoryId:f.get('category'),accountId:f.get('account'),description:f.get('description'),amount:f.get('amount'),date:f.get('date'),reference:f.get('reference')});closeModal();await refresh();}catch(err){$('#adminFormMessage').textContent=err.message;}};
}
async function cancelExpenseRow(id){if(!confirm('¿Anular el gasto? Se revertirá su movimiento financiero, pero se conservará el registro.'))return;try{await cancelExpense(id);await refresh();}catch(e){alert(e.message);}}
function editItem(id){
 const i=items.find(x=>Number(x.id)===id);if(!i)return;
 modal('Editar producto o insumo','<form id="adminItemForm"><label>Nombre<input name="name" maxlength="120" required value="'+esc(i.name)+'"></label><div class="admin-two"><label>Código<input name="sku" maxlength="60" value="'+esc(i.sku||'')+'"></label><label>Tipo<select name="type">'+[['INGREDIENT','Ingrediente'],['BEVERAGE','Bebida'],['PACKAGING','Envase'],['RESALE','Reventa'],['OTHER','Otro']].map(([v,l])=>'<option value="'+v+'" '+(i.item_type===v?'selected':'')+'>'+l+'</option>').join('')+'</select></label></div><div class="admin-two"><label>Categoría<select name="category"><option value="">Sin categoría</option>'+inventoryCategories.map(c=>'<option value="'+c.id+'" '+(c.id===i.category_id?'selected':'')+'>'+esc(c.name)+'</option>').join('')+'</select></label><label>Unidad<select name="unit">'+units.map(u=>'<option value="'+u.id+'" '+(u.id===i.unit_id?'selected':'')+'>'+esc(u.name)+' ('+esc(u.abbreviation)+')</option>').join('')+'</select></label></div><div class="admin-two"><label>Stock mínimo<input name="minimum" type="number" min="0" step=".001" value="'+i.minimum_stock+'"></label><label>Precio de venta (CUP)<input name="price" type="number" min="0" step=".01" value="'+(i.sale_price_cents/100).toFixed(2)+'"></label></div><label>Descripción<input name="description" maxlength="240" value="'+esc(i.description||'')+'"></label><label>Notas<input name="notes" maxlength="300" value="'+esc(i.notes||'')+'"></label><div id="adminFormMessage" class="admin-form-message"></div><footer><button type="button" class="secondary-btn" id="adminCancel">Cancelar</button><button class="primary-btn">Guardar cambios</button></footer></form>');
 $('#adminCancel').onclick=closeModal;$('#adminItemForm').onsubmit=async ev=>{ev.preventDefault();const f=new FormData(ev.currentTarget);try{await updateInventoryItem({id,sku:f.get('sku'),name:f.get('name'),description:f.get('description'),categoryId:f.get('category')||null,unitId:f.get('unit'),itemType:f.get('type'),minimumStock:f.get('minimum'),salePrice:f.get('price'),notes:f.get('notes'),isActive:!!i.is_active});closeModal();await refresh();}catch(err){$('#adminFormMessage').textContent=err.message;}};
}
async function deleteInventoryItem(id){
 const i=items.find(x=>Number(x.id)===id);if(!i)return;
 const db=await database();
 const refs=await db.select("SELECT (SELECT COUNT(*) FROM inventory_movements WHERE inventory_item_id=$1)+(SELECT COUNT(*) FROM purchase_items WHERE inventory_item_id=$1)+(SELECT COUNT(*) FROM sale_items WHERE inventory_item_id=$1) n FROM inventory_items WHERE id=$1",[id]);
 const count=Number(refs[0]?.n||0);
 if(count>0||Number(i.current_stock)>0){alert('No se puede borrar físicamente «'+i.name+'» porque tiene existencia o historial de compras, ventas o Kardex. Usa Archivar para conservar su historial.');return;}
 if(!confirm('¿Eliminar definitivamente «'+i.name+'»? También se eliminará su fotografía almacenada. Esta acción no se puede deshacer.'))return;
 await audit(db,'inventory_items',id,'DELETE',{name:i.name,sku:i.sku,is_active:i.is_active,current_stock:i.current_stock},null,'Eliminación de producto sin existencias ni movimientos');
 await db.execute('DELETE FROM inventory_items WHERE id=$1',[id]);await refresh();
}
async function toggleItem(id){
 const i=items.find(x=>Number(x.id)===id);if(!i)return;const next=i.is_active?false:true;
 if(!confirm((next?'¿Reactivar':'¿Archivar')+' "'+i.name+'"? El Kardex, las ventas y las fotografías se conservarán.'))return;
 try{await updateInventoryItem({id,sku:i.sku,name:i.name,description:i.description,categoryId:i.category_id,unitId:i.unit_id,itemType:i.item_type,minimumStock:i.minimum_stock,salePrice:i.sale_price_cents/100,notes:i.notes,isActive:next});await refresh();}catch(e){alert(e.message);}
}
function editSession(id){
 const session=sessions.find(x=>Number(x.id)===id);if(!session||session.status!=='CLOSED')return;
 modal('Editar arqueo de caja · '+esc(session.session_number),'<form id="adminSessionEditForm"><div class="admin-two"><label>Fondo inicial (CUP)<input name="opening" type="number" min="0" step=".01" value="'+(Number(session.opening_cash_cents)/100).toFixed(2)+'" required></label><label>Efectivo contado al cierre (CUP)<input name="closing" type="number" min="0" step=".01" value="'+(Number(session.closing_cash_cents||0)/100).toFixed(2)+'" required></label></div><label>Observaciones<input name="notes" maxlength="250" value="'+esc(session.notes||'')+'"></label><label>Motivo de la corrección (obligatorio)<input name="reason" minlength="5" maxlength="200" required placeholder="Explica por qué corriges el arqueo"></label><p class="admin-form-note">El efectivo esperado y la diferencia se recalcularán usando los movimientos reales de esta jornada. La corrección quedará en auditoría.</p><div id="adminFormMessage" class="admin-form-message"></div><footer><button type="button" class="secondary-btn" id="adminCancel">Cancelar</button><button class="primary-btn">Guardar corrección</button></footer></form>');
 $('#adminCancel').onclick=closeModal;
 $('#adminSessionEditForm').onsubmit=async e=>{
  e.preventDefault();const f=new FormData(e.currentTarget),opening=Math.round(Number(f.get('opening'))*100),closing=Math.round(Number(f.get('closing'))*100),reason=String(f.get('reason')||'').trim();
  try{
   if(!Number.isSafeInteger(opening)||opening<0||!Number.isSafeInteger(closing)||closing<0)throw Error('Introduce importes válidos, iguales o mayores que cero.');
   if(reason.length<5)throw Error('Explica el motivo de la corrección (mínimo 5 caracteres).');
   const db=await database();
   const net=await db.select("SELECT COALESCE(SUM(CASE direction WHEN 'IN' THEN amount_cents ELSE -amount_cents END),0) net_cents FROM financial_movements WHERE account_id=$1 AND status='POSTED' AND created_at>=$2 AND created_at<= $3",[session.account_id,session.opened_at,session.closed_at]);
   const expected=opening+Number(net[0]?.net_cents||0),difference=closing-expected,notes=String(f.get('notes')||'').trim()||null;
   const old={opening_cash_cents:session.opening_cash_cents,closing_cash_cents:session.closing_cash_cents,expected_cash_cents:session.expected_cash_cents,difference_cents:session.difference_cents,notes:session.notes};
   const next={opening_cash_cents:opening,closing_cash_cents:closing,expected_cash_cents:expected,difference_cents:difference,notes};
   await db.execute("UPDATE cash_register_sessions SET opening_cash_cents=$1,closing_cash_cents=$2,expected_cash_cents=$3,difference_cents=$4,notes=$5 WHERE id=$6 AND status='CLOSED'",[opening,closing,expected,difference,notes,id]);
   await audit(db,'cash_register_sessions',id,'UPDATE',old,next,'Corrección de arqueo por administrador: '+reason);
   closeModal();await refresh();
  }catch(err){$('#adminFormMessage').textContent=err.message;}
 };
}
async function deleteSession(id){
 const session=sessions.find(x=>Number(x.id)===id);if(!session||session.status!=='CLOSED')return;
 if(Number(session.sales_count)>0||Number(session.movement_count)>0){alert('Esta jornada tiene ventas o movimientos asociados. Se conserva para proteger el historial contable.');return;}
 if(!confirm('¿Eliminar la jornada vacía «'+session.session_number+'»? No tiene ventas ni movimientos asociados.'))return;
 const db=await database();
 await audit(db,'cash_register_sessions',id,'DELETE',{session_number:session.session_number,status:session.status,opening_cash_cents:session.opening_cash_cents,closing_cash_cents:session.closing_cash_cents},null,'Eliminación de jornada vacía');
 await db.execute("DELETE FROM cash_register_sessions WHERE id=$1 AND status='CLOSED'",[id]);await refresh();
}
async function closeSession(id){
 const s=sessions.find(x=>Number(x.id)===id);if(!s||s.status!=='OPEN')return;
 modal('Cerrar jornada '+esc(s.session_number),'<form id="adminCloseSessionForm"><label>Efectivo contado al cierre (CUP)<input name="cash" type="number" min="0" step=".01" required></label><label>Motivo / observación<input name="reason" minlength="5" maxlength="200" required placeholder="Explica por qué se cierra desde Administración"></label><div id="adminFormMessage" class="admin-form-message"></div><footer><button type="button" class="secondary-btn" id="adminCancel">Cancelar</button><button class="primary-btn">Cerrar jornada</button></footer></form>');
 $('#adminCancel').onclick=closeModal;$('#adminCloseSessionForm').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.currentTarget);try{await closeCashSession({sessionId:id,closingCash:f.get('cash'),notes:'CIERRE ADMINISTRATIVO: '+String(f.get('reason')).trim()});const db=await database();await audit(db,'cash_register_sessions',id,'UPDATE',{status:'OPEN'},{status:'CLOSED',closing_cash:f.get('cash')},'Cierre administrativo');closeModal();await refresh();}catch(err){$('#adminFormMessage').textContent=err.message;}};
}
function bind(){
 $('#adminRefresh').onclick=refresh;
 document.querySelectorAll('[data-admin-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.adminTab;document.querySelectorAll('[data-admin-tab]').forEach(x=>x.classList.toggle('active',x===b));renderTab();});
}
async function render(){
 if((location.hash.replace('#/','').split('/')[0]||'dashboard')!=='administracion')return;
 const host=$('#pageContent');if(!host)return;host.innerHTML=shell();bind();await refresh();
}
window.addEventListener('app:route-rendered',e=>{if(e.detail?.key==='administracion')render();});
if((location.hash.replace('#/','').split('/')[0]||'dashboard')==='administracion')render();
