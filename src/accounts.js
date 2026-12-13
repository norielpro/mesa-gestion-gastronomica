import {initializeDatabase} from './database.js';
export const money=c=>new Intl.NumberFormat('es-CU',{style:'currency',currency:'CUP',minimumFractionDigits:2}).format((Number(c)||0)/100);
const cents=v=>Math.round((Number(v)||0)*100);
const today=()=>{const d=new Date(),p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());};
async function db(){const r=await initializeDatabase();if(!r.available)throw Error('Caja y Transferencias funcionan en la aplicación de escritorio, donde SQLite guarda los movimientos localmente.');return r.db;}
export async function listAccounts(){
 const x=await db();
 return x.select(`SELECT a.id,a.name,a.account_type,a.institution_name,a.account_reference,a.opening_balance_cents,
 a.opening_balance_cents+COALESCE(SUM(CASE WHEN m.status='POSTED' THEN CASE m.direction WHEN 'IN' THEN m.amount_cents ELSE -m.amount_cents END ELSE 0 END),0) balance_cents,
 COUNT(CASE WHEN m.status='POSTED' THEN 1 END) movement_count
 FROM financial_accounts a LEFT JOIN financial_movements m ON m.account_id=a.id
 WHERE a.is_active=1 GROUP BY a.id ORDER BY CASE a.account_type WHEN 'CASH' THEN 0 ELSE 1 END,a.id`);
}
export async function listMovements(accountId=null,limit=150){
 const x=await db();
 if(accountId)return x.select(`SELECT m.*,a.name account_name,a.account_type FROM financial_movements m JOIN financial_accounts a ON a.id=m.account_id WHERE m.account_id=$1 ORDER BY m.movement_date DESC,m.id DESC LIMIT $2`,[accountId,limit]);
 return x.select(`SELECT m.*,a.name account_name,a.account_type FROM financial_movements m JOIN financial_accounts a ON a.id=m.account_id ORDER BY m.movement_date DESC,m.id DESC LIMIT $1`,[limit]);
}
export async function createAccount({name,type,institution,reference}){
 const x=await db(),n=String(name||'').trim();
 if(n.length<2)throw Error('Escribe un nombre de cuenta.');
 if(!['CASH','BANK'].includes(type))throw Error('Selecciona Efectivo o Transferencias.');
 const r=await x.execute('INSERT INTO financial_accounts(name,account_type,institution_name,account_reference,opening_balance_cents,currency_code,is_active) VALUES($1,$2,$3,$4,0,\'CUP\',1)',[n,type,institution?.trim()||null,reference?.trim()||null]);
 return r.lastInsertId;
}
export async function updateAccount({id,name,institution,reference}){
 const x=await db(),n=String(name||'').trim();if(n.length<2)throw Error('Escribe un nombre de cuenta.');
 await x.execute('UPDATE financial_accounts SET name=$1,institution_name=$2,account_reference=$3,updated_at=CURRENT_TIMESTAMP WHERE id=$4 AND is_active=1',[n,institution?.trim()||null,reference?.trim()||null,id]);
}
export async function addMovement({accountId,direction,amount,date,description,reference}){
 const x=await db(),value=cents(amount),desc=String(description||'').trim();
 if(!accountId)throw Error('Selecciona una cuenta.');
 if(!['IN','OUT'].includes(direction))throw Error('Selecciona entrada o salida.');
 if(value<=0)throw Error('El importe debe ser mayor que cero.');
 if(!desc)throw Error('Describe el movimiento.');
 const account=await x.select('SELECT id FROM financial_accounts WHERE id=$1 AND is_active=1',[accountId]);if(!account.length)throw Error('La cuenta no está activa.');
 const r=await x.execute(`INSERT INTO financial_movements(account_id,movement_type,direction,amount_cents,movement_date,description,reference_number,status)
 VALUES($1,'OTHER',$2,$3,$4,$5,$6,'POSTED')`,[accountId,direction,value,date||today(),desc,reference?.trim()||null]);
 return r.lastInsertId;
}
export async function transferBetween({sourceId,destinationId,amount,date,reference,notes}){
 const x=await db(),value=cents(amount);
 if(!sourceId||!destinationId||Number(sourceId)===Number(destinationId))throw Error('Selecciona dos cuentas diferentes.');
 if(value<=0)throw Error('El importe debe ser mayor que cero.');
 const accounts=await x.select('SELECT id FROM financial_accounts WHERE id IN ($1,$2) AND is_active=1',[sourceId,destinationId]);if(accounts.length!==2)throw Error('Las dos cuentas deben estar activas.');
 const day=(date||today()).replaceAll('-',''),count=await x.select('SELECT COUNT(*) n FROM financial_transfers WHERE substr(transferred_at,1,10)=$1',[date||today()]);
 const number='TRF-'+day+'-'+String(Number(count[0]?.n||0)+1).padStart(4,'0');
 const r=await x.execute(`INSERT INTO financial_transfers(transfer_number,source_account_id,destination_account_id,amount_cents,transferred_at,reference_number,notes)
 VALUES($1,$2,$3,$4,$5,$6,$7)`,[number,sourceId,destinationId,value,(date||today())+'T12:00:00',reference?.trim()||null,notes?.trim()||null]);
 return {id:r.lastInsertId,number};
}
export async function accountSummary(){
 const a=await listAccounts(),m=await listMovements(null,8);
 return {accounts:a,movements:m};
}

export async function activeCashSession(){
 const x=await db();
 const rows=await x.select(`SELECT s.*,CASE WHEN date(s.opened_at,'localtime')=date('now','localtime') THEN 1 ELSE 0 END is_today,a.name account_name,
 s.opening_cash_cents+COALESCE((SELECT SUM(CASE m.direction WHEN 'IN' THEN m.amount_cents ELSE -m.amount_cents END)
 FROM financial_movements m WHERE m.account_id=s.account_id AND m.status='POSTED'
 AND julianday(m.created_at)>=julianday(s.opened_at)),0) expected_cash_cents
 FROM cash_register_sessions s JOIN financial_accounts a ON a.id=s.account_id
 WHERE s.status='OPEN' ORDER BY s.id DESC LIMIT 1`);
 return rows[0]||null;
}
export async function currentCashSession(){return activeCashSession();}
export async function openCashSession({accountId,openingCash,notes=null}){
 const x=await db(),value=cents(openingCash);
 if(!accountId||value<0||!Number.isSafeInteger(value))throw Error('Indica una caja y un fondo inicial válido.');
 const a=await x.select("SELECT id FROM financial_accounts WHERE id=$1 AND account_type='CASH' AND is_active=1",[accountId]);
 if(!a.length)throw Error('Selecciona una cuenta de efectivo activa.');
 const active=await x.select("SELECT session_number FROM cash_register_sessions WHERE status='OPEN' LIMIT 1");
 if(active.length)throw Error('Ya existe una caja y jornada abiertas ('+active[0].session_number+'). Cierra esa jornada antes de abrir otra.');
 const day=(await x.select("SELECT strftime('%Y%m%d','now','localtime') day"))[0].day;
 const n=await x.select("SELECT COUNT(*) n FROM cash_register_sessions WHERE date(opened_at,'localtime')=date('now','localtime')");
 const number='CJ-'+day+'-'+String(Number(n[0]?.n||0)+1).padStart(3,'0');
 const r=await x.execute("INSERT INTO cash_register_sessions(session_number,account_id,opening_cash_cents,opened_at,status,notes) VALUES($1,$2,$3,strftime('%Y-%m-%dT%H:%M:%f','now'),'OPEN',$4)",[number,accountId,value,notes]);
 return {id:r.lastInsertId,number};
}
/** Inicia la jornada de hoy. Si quedó una jornada anterior abierta, primero exige su arqueo y la cierra. */
export async function startCashDay({accountId,openingCash,previousSessionId=null,previousClosingCash=null}){
 const active=await activeCashSession();
 if(active){
  if(Number(active.is_today)===1)throw Error('La caja de hoy ya está abierta ('+active.session_number+'). Ya puedes registrar ventas.');
  if(!previousSessionId||Number(previousSessionId)!==Number(active.id))throw Error('Hay una jornada anterior pendiente. Actualiza la pantalla antes de iniciar la de hoy.');
  if(previousClosingCash===null||previousClosingCash===''||!Number.isFinite(Number(previousClosingCash))||Number(previousClosingCash)<0)throw Error('Indica el efectivo contado de la jornada anterior.');
  await closeCashSession({sessionId:active.id,closingCash:previousClosingCash,notes:'Cierre de jornada anterior al iniciar un nuevo día.'});
 }
 return openCashSession({accountId,openingCash,notes:'Apertura de la jornada de trabajo.'});
}
/** Inicia la jornada de hoy; si quedó una anterior abierta, exige su arqueo y la cierra primero. */
export async function startCashDay({accountId,openingCash,previousSessionId=null,previousClosingCash=null}){
 const active=await activeCashSession();
 if(active){
  if(Number(active.is_today)===1)throw Error('La caja de hoy ya está abierta ('+active.session_number+'). Ya puedes registrar ventas.');
  if(!previousSessionId||Number(previousSessionId)!==Number(active.id))throw Error('Hay una jornada anterior pendiente. Actualiza la pantalla antes de iniciar la de hoy.');
  if(previousClosingCash===null||previousClosingCash===''||!Number.isFinite(Number(previousClosingCash))||Number(previousClosingCash)<0)throw Error('Indica el efectivo contado de la jornada anterior.');
  await closeCashSession({sessionId:active.id,closingCash:previousClosingCash,notes:'Cierre de jornada anterior al iniciar un nuevo día.'});
 }
 return openCashSession({accountId,openingCash,notes:'Apertura de la jornada de trabajo.'});
}
export async function closeCashSession({sessionId,closingCash,notes='' }){
 const x=await db(),value=cents(closingCash);
 if(!sessionId||value<0||!Number.isSafeInteger(value))throw Error('Introduce el efectivo contado correctamente.');
 const r=await x.execute(`UPDATE cash_register_sessions
 SET closing_cash_cents=$1,
 expected_cash_cents=opening_cash_cents+COALESCE((SELECT SUM(CASE m.direction WHEN 'IN' THEN m.amount_cents ELSE -m.amount_cents END)
 FROM financial_movements m WHERE m.account_id=cash_register_sessions.account_id AND m.status='POSTED'
 AND julianday(m.created_at)>=julianday(cash_register_sessions.opened_at)),0),
 difference_cents=$1-(opening_cash_cents+COALESCE((SELECT SUM(CASE m.direction WHEN 'IN' THEN m.amount_cents ELSE -m.amount_cents END)
 FROM financial_movements m WHERE m.account_id=cash_register_sessions.account_id AND m.status='POSTED'
 AND julianday(m.created_at)>=julianday(cash_register_sessions.opened_at)),0)),
 closed_at=strftime('%Y-%m-%dT%H:%M:%f','now'),status='CLOSED',notes=$2
 WHERE id=$3 AND status='OPEN'`,[value,String(notes||'').trim()||null,sessionId]);
 if(!r.rowsAffected)throw Error('El turno ya está cerrado o no existe.');
 const rows=await x.select('SELECT expected_cash_cents,difference_cents FROM cash_register_sessions WHERE id=$1',[sessionId]);
 return rows[0];
}


/** Cierra una jornada abierta mediante confirmación explícita y motivo obligatorio. */
export async function forceCloseCashSession({sessionId,closingCash,reason}) {
 const note=String(reason||'').trim();
 if(note.length<5) throw Error('Explica el motivo del cierre forzoso (mínimo 5 caracteres).');
 const session=await activeCashSession();
 if(!session || Number(session.id)!==Number(sessionId)) throw Error('La caja cambió de estado. Actualiza la pantalla e inténtalo nuevamente.');
 return closeCashSession({sessionId,closingCash,notes:'CIERRE FORZOSO: '+note});
}

/** Abre una jornada incluso cuando hay una anterior abierta, cerrándola con arqueo antes. */
export async function forceOpenCashSession({accountId,openingCash,previousSessionId=null,previousClosingCash=null,reason}) {
 const note=String(reason||'').trim();
 if(note.length<5) throw Error('Explica el motivo de la apertura forzosa (mínimo 5 caracteres).');
 const active=await activeCashSession();
 if(active) {
  if(!previousSessionId || Number(active.id)!==Number(previousSessionId)) throw Error('Hay una jornada abierta ('+active.session_number+'). Actualiza la pantalla y revisa el cierre previo.');
  if(previousClosingCash===null || previousClosingCash==='') throw Error('Indica el efectivo contado para cerrar la jornada anterior.');
  await forceCloseCashSession({sessionId:active.id,closingCash:previousClosingCash,reason:'Cierre previo a apertura forzosa. '+note});
 }
 return openCashSession({accountId,openingCash,notes:'APERTURA FORZOSA: '+note});
}
