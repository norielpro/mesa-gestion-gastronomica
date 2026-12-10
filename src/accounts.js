import {initializeDatabase} from './database.js';
export const money=c=>new Intl.NumberFormat('es-CU',{style:'currency',currency:'CUP',minimumFractionDigits:2}).format((Number(c)||0)/100);
const cents=v=>Math.round((Number(v)||0)*100);
const today=()=>{const d=new Date(),p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());};
async function db(){const r=await initializeDatabase();if(!r.available)throw Error('Caja y Banco funcionan en la aplicación de escritorio, donde SQLite guarda los movimientos localmente.');return r.db;}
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
 if(!['CASH','BANK'].includes(type))throw Error('Selecciona Caja o Banco.');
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
