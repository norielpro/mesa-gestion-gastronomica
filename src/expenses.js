import {initializeDatabase} from './database.js';

export const money=c=>new Intl.NumberFormat('es-CU',{style:'currency',currency:'CUP',minimumFractionDigits:2}).format((Number(c)||0)/100);
const cents=v=>Math.round((Number(v)||0)*100);
const today=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Havana',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
const DEFAULT_CATEGORIES=['Insumos','Útiles','Mantenimiento','Transporte','Servicios','Otros'];
const PROTECTED_CATEGORIES=[...DEFAULT_CATEGORIES,'Compras y abastecimiento','Servicios básicos','Mantenimiento y reparación','Salarios y pagos al personal','Otros gastos'];
async function db(){const r=await initializeDatabase();if(!r.available)throw Error('El módulo de gastos funciona en la aplicación de escritorio, donde SQLite guarda los datos localmente.');return r.db;}

export async function listExpenseCategories(){
 const x=await db();
 for(const name of DEFAULT_CATEGORIES) await x.execute('INSERT OR IGNORE INTO expense_categories(name,is_active) VALUES($1,1)',[name]);
 return x.select('SELECT id,name FROM expense_categories WHERE is_active=1 ORDER BY name COLLATE NOCASE');

}
export async function createExpenseCategory(name){
 const clean=String(name||'').trim().replace(/\s+/g,' ');
 if(clean.length<2)throw Error('Escribe un concepto de al menos 2 caracteres.');
 if(clean.length>60)throw Error('El concepto no puede superar los 60 caracteres.');
 const x=await db();
 await x.execute('INSERT OR IGNORE INTO expense_categories(name,is_active) VALUES($1,1)',[clean]);
 const rows=await x.select('SELECT id,name FROM expense_categories WHERE name=$1 AND is_active=1',[clean]);
 if(!rows.length)throw Error('No se pudo crear el concepto de gasto.');
 return rows[0];
}

export async function listCustomExpenseCategories(){
 const rows=await listExpenseCategories();
 return rows.filter(c=>!PROTECTED_CATEGORIES.includes(c.name));
}
export async function renameExpenseCategory(id,name){
 const clean=String(name||'').trim().replace(/\\s+/g,' ');
 if(clean.length<2)throw Error('Escribe un concepto de al menos 2 caracteres.');
 if(clean.length>60)throw Error('El concepto no puede superar los 60 caracteres.');
 const x=await db();
 const current=await x.select('SELECT id,name FROM expense_categories WHERE id=$1 AND is_active=1',[id]);
 if(!current.length)throw Error('El concepto ya no está disponible.');
 if(PROTECTED_CATEGORIES.includes(current[0].name))throw Error('Los conceptos predeterminados no se pueden modificar.');
 if(current[0].name.toLocaleLowerCase()===clean.toLocaleLowerCase())return current[0];
 const duplicate=await x.select('SELECT id FROM expense_categories WHERE name=$1 AND is_active=1 AND id<>$2',[clean,id]);
 if(duplicate.length)throw Error('Ya existe un concepto con ese nombre.');
 // El concepto anterior queda inactivo y conserva su nombre para el historial.
 let target=await x.select('SELECT id FROM expense_categories WHERE name=$1 AND is_active=0',[clean]);
 let newId;
 if(target.length){newId=target[0].id;await x.execute('UPDATE expense_categories SET is_active=1 WHERE id=$1',[newId]);}
 else {const inserted=await x.execute('INSERT INTO expense_categories(name,is_active) VALUES($1,1)',[clean]);newId=inserted.lastInsertId;}
 await x.execute('UPDATE expense_categories SET is_active=0 WHERE id=$1',[id]);
 const rows=await x.select('SELECT id,name FROM expense_categories WHERE id=$1',[newId]);
 return rows[0];
}
export async function deleteExpenseCategory(id){
 const x=await db();
 const rows=await x.select('SELECT id,name FROM expense_categories WHERE id=$1 AND is_active=1',[id]);
 if(!rows.length)throw Error('El concepto ya no está disponible.');
 if(PROTECTED_CATEGORIES.includes(rows[0].name))throw Error('Los conceptos predeterminados no se pueden eliminar.');
 // Baja lógica: no se elimina la fila ni se modifican los gastos históricos.
 await x.execute('UPDATE expense_categories SET is_active=0 WHERE id=$1',[id]);
}
export async function listExpenses({from=null,to=null,categoryId=null,accountId=null,status='ALL'}={}){
 const x=await db(),where=[],args=[];
 if(!['ALL','POSTED','CANCELLED'].includes(status))throw Error('Filtro de estado no válido.');
 if(from){args.push(from);where.push('e.expense_date >= $'+args.length);}
 if(to){args.push(to);where.push('e.expense_date <= $'+args.length);}
 if(categoryId){args.push(categoryId);where.push('e.category_id = $'+args.length);}
 if(accountId){args.push(accountId);where.push('e.account_id = $'+args.length);}
 if(status!=='ALL'){args.push(status);where.push('e.status = $'+args.length);}
 args.push(300);
 return x.select(`SELECT e.id,e.expense_number,e.description,e.amount_cents,e.expense_date,e.document_reference,e.status,e.category_id,c.name category_name,e.account_id,a.name account_name,a.account_type
 FROM expenses e LEFT JOIN expense_categories c ON c.id=e.category_id JOIN financial_accounts a ON a.id=e.account_id
 ${where.length?'WHERE '+where.join(' AND '):''} ORDER BY e.expense_date DESC,e.id DESC LIMIT $${args.length}`,args);
}
export async function expenseSummary({from=null,to=null}={}){
 const x=await db(),totalArgs=[],totalWhere=["status='POSTED'"];
 if(from){totalArgs.push(from);totalWhere.push('expense_date >= $'+totalArgs.length);}
 if(to){totalArgs.push(to);totalWhere.push('expense_date <= $'+totalArgs.length);}
 const totals=await x.select('SELECT COUNT(*) expense_count,COALESCE(SUM(amount_cents),0) total_cents FROM expenses WHERE '+totalWhere.join(' AND '),totalArgs);
 const categoryArgs=[],categoryWhere=["e.status='POSTED'"];
 if(from){categoryArgs.push(from);categoryWhere.push('e.expense_date >= $'+categoryArgs.length);}
 if(to){categoryArgs.push(to);categoryWhere.push('e.expense_date <= $'+categoryArgs.length);}
 const categories=await x.select(`SELECT COALESCE(c.name,'Sin categoría') name,COUNT(*) expense_count,SUM(e.amount_cents) total_cents
 FROM expenses e LEFT JOIN expense_categories c ON c.id=e.category_id WHERE ${categoryWhere.join(' AND ')}
 GROUP BY e.category_id,c.name ORDER BY total_cents DESC`,categoryArgs);
 return {total:totals[0]||{expense_count:0,total_cents:0},categories};
}
export async function createExpense({categoryId,accountId,description,amount,date,reference}){
 const x=await db(),value=cents(amount),desc=String(description||'').trim();
 if(!categoryId)throw Error('Selecciona una categoría.');
 if(!accountId)throw Error('Selecciona la cuenta de pago.');
 if(value<=0)throw Error('El importe debe ser mayor que cero.');
 if(!desc)throw Error('Escribe la descripción del gasto.');
 const cats=await x.select('SELECT id FROM expense_categories WHERE id=$1 AND is_active=1',[categoryId]);
 if(!cats.length)throw Error('La categoría seleccionada no está activa.');
 const accounts=await x.select('SELECT id FROM financial_accounts WHERE id=$1 AND is_active=1',[accountId]);
 if(!accounts.length)throw Error('La cuenta seleccionada no está activa.');
 const day=date||today();
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||Number.isNaN(Date.parse(day+'T00:00:00Z'))||new Date(day+'T00:00:00Z').toISOString().slice(0,10)!==day)throw Error('La fecha del gasto no es válida. Selecciona una fecha real del calendario.');
 const compact=day.replaceAll('-','');
 const seq=await x.select('SELECT COUNT(*) n FROM expenses WHERE expense_date=$1',[day]);
 const number='GAS-'+compact+'-'+String(Number(seq[0]?.n||0)+1).padStart(4,'0');
 const result=await x.execute(`INSERT INTO expenses(expense_number,category_id,account_id,description,amount_cents,expense_date,document_reference,status,allow_negative)
 VALUES($1,$2,$3,$4,$5,$6,$7,'POSTED',0)`,[number,categoryId,accountId,desc,value,day,String(reference||'').trim()||null]);
 return {id:result.lastInsertId,number};
}
export async function updateExpense({id,categoryId,accountId,description,amount,date,reference}){
 const x=await db(),value=cents(amount),desc=String(description||'').trim(),day=String(date||'');
 if(!id)throw Error('No se identificó el gasto.');
 if(!categoryId)throw Error('Selecciona un concepto de gasto.');
 if(!accountId)throw Error('Selecciona la cuenta de pago.');
 if(value<=0||!Number.isSafeInteger(value))throw Error('El importe debe ser mayor que cero.');
 if(!desc)throw Error('Escribe la descripción del gasto.');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||Number.isNaN(Date.parse(day+'T00:00:00Z'))||new Date(day+'T00:00:00Z').toISOString().slice(0,10)!==day)throw Error('La fecha del gasto no es válida.');
 const current=await x.select("SELECT id,status FROM expenses WHERE id=$1",[id]);
 if(!current.length)throw Error('No se encontró el gasto.');
 if(current[0].status!=='POSTED')throw Error('Solo se pueden editar gastos contabilizados.');
 const cat=await x.select('SELECT id FROM expense_categories WHERE id=$1 AND is_active=1',[categoryId]);
 const account=await x.select('SELECT id FROM financial_accounts WHERE id=$1 AND is_active=1',[accountId]);
 if(!cat.length)throw Error('El concepto seleccionado no está activo.');
 if(!account.length)throw Error('La cuenta seleccionada no está activa.');
 await x.execute("UPDATE expenses SET category_id=$1,account_id=$2,description=$3,amount_cents=$4,expense_date=$5,document_reference=$6,updated_at=CURRENT_TIMESTAMP WHERE id=$7 AND status='POSTED'",[categoryId,accountId,desc,value,day,String(reference||'').trim()||null,id]);
 await x.execute("UPDATE financial_movements SET description=$1,reference_number=$2,movement_date=$3,account_id=$4,amount_cents=$5 WHERE origin_table='expenses' AND origin_id=$6 AND status='POSTED'",[desc,String(reference||'').trim()||null,day,accountId,value,id]);
}
export async function cancelExpense(id){
 const x=await db();
 const rows=await x.select("SELECT id,status FROM expenses WHERE id=$1",[id]);
 if(!rows.length)throw Error('No se encontró el gasto.');
 if(rows[0].status!=='POSTED')throw Error('Solo se pueden anular gastos contabilizados.');
 await x.execute("UPDATE expenses SET status='CANCELLED',updated_at=CURRENT_TIMESTAMP WHERE id=$1",[id]);
}
