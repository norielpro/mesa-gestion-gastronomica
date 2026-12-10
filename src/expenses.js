import {initializeDatabase} from './database.js';

export const money=c=>new Intl.NumberFormat('es-CU',{style:'currency',currency:'CUP',minimumFractionDigits:2}).format((Number(c)||0)/100);
const cents=v=>Math.round((Number(v)||0)*100);
const today=()=>{const d=new Date(),p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());};
const DEFAULT_CATEGORIES=['Insumos','Útiles','Mantenimiento','Transporte','Servicios','Otros'];
async function db(){const r=await initializeDatabase();if(!r.available)throw Error('El módulo de gastos funciona en la aplicación de escritorio, donde SQLite guarda los datos localmente.');return r.db;}

export async function listExpenseCategories(){
 const x=await db();
 for(const name of DEFAULT_CATEGORIES) await x.execute('INSERT OR IGNORE INTO expense_categories(name,is_active) VALUES($1,1)',[name]);
 return x.select('SELECT id,name FROM expense_categories WHERE is_active=1 ORDER BY CASE name WHEN \'Insumos\' THEN 1 WHEN \'Útiles\' THEN 2 WHEN \'Mantenimiento\' THEN 3 WHEN \'Transporte\' THEN 4 WHEN \'Servicios\' THEN 5 WHEN \'Otros\' THEN 6 ELSE 7 END,name');
}
export async function listExpenses({from=null,to=null,categoryId=null,accountId=null,status='ALL'}={}){
 const x=await db(),where=[],args=[];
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
 const x=await db(),args=[],where=["status='POSTED'"];
 if(from){args.push(from);where.push('expense_date >= $'+args.length);}
 if(to){args.push(to);where.push('expense_date <= $'+args.length);}
 const totals=await x.select('SELECT COUNT(*) expense_count,COALESCE(SUM(amount_cents),0) total_cents FROM expenses WHERE '+where.join(' AND '),args);
 const categoryArgs=[],categoryWhere=["e.status='POSTED'"];
 if(from){categoryArgs.push(from);categoryWhere.push('e.expense_date >= 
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
 const day=date||today(),compact=day.replaceAll('-','');
 const seq=await x.select("SELECT COUNT(*) n FROM expenses WHERE expense_date=$1",[day]);
 const number='GAS-'+compact+'-'+String(Number(seq[0]?.n||0)+1).padStart(4,'0');
 const result=await x.execute(`INSERT INTO expenses(expense_number,category_id,account_id,description,amount_cents,expense_date,document_reference,status,allow_negative)
 VALUES($1,$2,$3,$4,$5,$6,$7,'POSTED',0)`,[number,categoryId,accountId,desc,value,day,String(reference||'').trim()||null]);
 return {id:result.lastInsertId,number};
}
export async function cancelExpense(id){
 const x=await db();
 const rows=await x.select("SELECT id,status FROM expenses WHERE id=$1",[id]);
 if(!rows.length)throw Error('No se encontró el gasto.');
 if(rows[0].status!=='POSTED')throw Error('Solo se pueden anular gastos contabilizados.');
 await x.execute("UPDATE expenses SET status='CANCELLED',updated_at=CURRENT_TIMESTAMP WHERE id=$1",[id]);
}
+categoryArgs.length);}
 if(to){categoryArgs.push(to);categoryWhere.push('e.expense_date <= 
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
 const day=date||today(),compact=day.replaceAll('-','');
 const seq=await x.select("SELECT COUNT(*) n FROM expenses WHERE expense_date=$1",[day]);
 const number='GAS-'+compact+'-'+String(Number(seq[0]?.n||0)+1).padStart(4,'0');
 const result=await x.execute(`INSERT INTO expenses(expense_number,category_id,account_id,description,amount_cents,expense_date,document_reference,status,allow_negative)
 VALUES($1,$2,$3,$4,$5,$6,$7,'POSTED',0)`,[number,categoryId,accountId,desc,value,day,String(reference||'').trim()||null]);
 return {id:result.lastInsertId,number};
}
export async function cancelExpense(id){
 const x=await db();
 const rows=await x.select("SELECT id,status FROM expenses WHERE id=$1",[id]);
 if(!rows.length)throw Error('No se encontró el gasto.');
 if(rows[0].status!=='POSTED')throw Error('Solo se pueden anular gastos contabilizados.');
 await x.execute("UPDATE expenses SET status='CANCELLED',updated_at=CURRENT_TIMESTAMP WHERE id=$1",[id]);
}
+categoryArgs.length);}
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
 const day=date||today(),compact=day.replaceAll('-','');
 const seq=await x.select("SELECT COUNT(*) n FROM expenses WHERE expense_date=$1",[day]);
 const number='GAS-'+compact+'-'+String(Number(seq[0]?.n||0)+1).padStart(4,'0');
 const result=await x.execute(`INSERT INTO expenses(expense_number,category_id,account_id,description,amount_cents,expense_date,document_reference,status,allow_negative)
 VALUES($1,$2,$3,$4,$5,$6,$7,'POSTED',0)`,[number,categoryId,accountId,desc,value,day,String(reference||'').trim()||null]);
 return {id:result.lastInsertId,number};
}
export async function cancelExpense(id){
 const x=await db();
 const rows=await x.select("SELECT id,status FROM expenses WHERE id=$1",[id]);
 if(!rows.length)throw Error('No se encontró el gasto.');
 if(rows[0].status!=='POSTED')throw Error('Solo se pueden anular gastos contabilizados.');
 await x.execute("UPDATE expenses SET status='CANCELLED',updated_at=CURRENT_TIMESTAMP WHERE id=$1",[id]);
}
