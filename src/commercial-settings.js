import { initializeDatabase } from './database.js';

const $ = (selector, root=document) => root.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let editingArea = null, editingTax = null, editingDiscount = null;

async function getDb() {
  const state = await initializeDatabase();
  if (!state.available) throw new Error('Abre MenuCraft desde la aplicación de escritorio para administrar la configuración comercial.');
  return state.db;
}
const money = cents => new Intl.NumberFormat('es-CU',{style:'currency',currency:'CUP'}).format((Number(cents)||0)/100);
const percent = basis => (Number(basis||0)/100).toFixed(2).replace('.',',')+' %';

function shell() {
 return `<div class="page-heading"><div><div class="eyebrow">REGLAS DEL NEGOCIO</div><h1>Configuración comercial</h1><p>Organiza las áreas de venta y define las reglas de impuestos y descuentos.</p></div></div>
 <div class="commercial-note"><b>Regla inicial:</b> todas las áreas comparten los mismos precios e impuestos. Las ventas conservarán una copia de las reglas aplicadas para no alterar el historial cuando cambies la configuración.</div>
 <div class="commercial-grid">
  <section class="panel commercial-panel"><div class="panel-head"><div><h2>Áreas de venta</h2><div class="panel-sub">Salón, terraza, para llevar, domicilio, etc.</div></div><span class="phase-tag">ÁREAS</span></div>
   <form id="areaForm" class="commercial-form"><input type="hidden" name="id"><label><span>Nombre del área</span><input name="name" required maxlength="60" placeholder="Ej. Salón"></label><label><span>Descripción</span><input name="description" maxlength="160" placeholder="Opcional"></label><div class="commercial-actions"><button class="primary-btn" type="submit">Guardar área</button><button class="secondary-btn" type="button" data-reset="area">Limpiar</button></div></form><div id="areaRows" class="commercial-rows">Cargando…</div>
  </section>
  <section class="panel commercial-panel"><div class="panel-head"><div><h2>Impuestos e IVA</h2><div class="panel-sub">Configura porcentajes y cómo se calculan.</div></div><span class="phase-tag">IMPUESTOS</span></div>
   <form id="taxForm" class="commercial-form"><input type="hidden" name="id"><label><span>Nombre</span><input name="name" required maxlength="60" placeholder="Ej. IVA"></label><label><span>Porcentaje (%)</span><input name="rate" type="number" min="0" max="1000" step=".01" required placeholder="0,00"></label><label><span>Tratamiento</span><select name="mode"><option value="EXCLUSIVE">Añadir al precio</option><option value="INCLUSIVE">Incluido en el precio</option></select></label><label><span>Aplicación</span><select name="scope"><option value="ALL">Todos los productos</option></select></label><div class="commercial-actions"><button class="primary-btn" type="submit">Guardar impuesto</button><button class="secondary-btn" type="button" data-reset="tax">Limpiar</button></div></form><div id="taxRows" class="commercial-rows">Cargando…</div>
  </section>
  <section class="panel commercial-panel"><div class="panel-head"><div><h2>Descuentos y promociones</h2><div class="panel-sub">Descuentos porcentuales o por importe fijo.</div></div><span class="phase-tag">DESCUENTOS</span></div>
   <form id="discountForm" class="commercial-form"><input type="hidden" name="id"><label><span>Nombre</span><input name="name" required maxlength="60" placeholder="Ej. Promoción del día"></label><label><span>Tipo</span><select name="type"><option value="PERCENT">Porcentaje</option><option value="FIXED">Importe fijo (CUP)</option></select></label><label><span>Valor</span><input name="value" type="number" min=".01" step=".01" required placeholder="Ej. 10"></label><label><span>Aplicación</span><select name="scope"><option value="ALL">Toda la venta</option><option value="AREA">Área específica</option></select></label><label><span>Área</span><select name="scopeId" id="discountArea"><option value="">Selecciona área</option></select></label><label><span>Límite máximo (CUP, opcional)</span><input name="maxDiscount" type="number" min="0" step=".01" placeholder="Sin límite"></label><label><span>Inicio de promoción (opcional)</span><input name="startsAt" type="datetime-local"></label><label><span>Fin de promoción (opcional)</span><input name="endsAt" type="datetime-local"></label><label class="commercial-check"><input name="auth" type="checkbox"> Requiere autorización del administrador</label><div class="commercial-actions"><button class="primary-btn" type="submit">Guardar descuento</button><button class="secondary-btn" type="button" data-reset="discount">Limpiar</button></div></form><div id="discountRows" class="commercial-rows">Cargando…</div>
  </section>
 </div><p class="commercial-footnote">Los porcentajes que configures son parámetros del programa. Confirma con tu asesor o autoridad fiscal cuáles corresponden a tu establecimiento. No se activa ningún impuesto automáticamente.</p>`;
}

function resetForm(kind) {
 const form = $('#'+kind+'Form'); form.reset(); form.elements.id.value='';
 if(kind==='discount') $('#discountArea').disabled=false;
 if(kind==='tax') form.elements.mode.value='EXCLUSIVE';
 if(kind==='area') editingArea=null;
 if(kind==='tax') editingTax=null;
 if(kind==='discount') editingDiscount=null;
}
async function refresh() {
 const db=await getDb();
 const [areas,taxes,discounts]=await Promise.all([
  db.select('SELECT * FROM sales_areas ORDER BY name COLLATE NOCASE'),
  db.select('SELECT * FROM tax_rules ORDER BY name COLLATE NOCASE'),
  db.select('SELECT d.*,a.name area_name FROM discount_rules d LEFT JOIN sales_areas a ON a.id=d.scope_id ORDER BY d.name COLLATE NOCASE')
 ]);
 $('#areaRows').innerHTML=areas.length?areas.map(a=>`<div class="commercial-row"><div><b>${esc(a.name)}</b><small>${esc(a.description||'Sin descripción')}</small></div><span class="commercial-state ${a.is_active?'on':'off'}">${a.is_active?'Activa':'Inactiva'}</span><div class="commercial-row-actions"><button data-edit-area="${a.id}">Editar</button><button data-toggle-area="${a.id}" data-active="${a.is_active}">${a.is_active?'Desactivar':'Activar'}</button></div></div>`).join(''):'<div class="commercial-empty">No hay áreas configuradas.</div>';
 $('#taxRows').innerHTML=taxes.length?taxes.map(t=>`<div class="commercial-row"><div><b>${esc(t.name)} · ${percent(t.rate_basis_points)}</b><small>${t.calculation_mode==='INCLUSIVE'?'Incluido en el precio':'Se añade al precio'} · Todos los productos</small></div><span class="commercial-state ${t.is_active?'on':'off'}">${t.is_active?'Activo':'Inactivo'}</span><div class="commercial-row-actions"><button data-edit-tax="${t.id}">Editar</button><button data-toggle-tax="${t.id}" data-active="${t.is_active}">${t.is_active?'Desactivar':'Activar'}</button></div></div>`).join(''):'<div class="commercial-empty">No hay impuestos activos ni configurados. No se aplicará ningún impuesto hasta que lo crees.</div>';
 $('#discountRows').innerHTML=discounts.length?discounts.map(d=>`<div class="commercial-row"><div><b>${esc(d.name)} · ${d.discount_type==='PERCENT'?percent(d.value):money(d.value)}</b><small>${d.scope==='AREA'?'Área: '+esc(d.area_name||'No asignada'):'Toda la venta'} · ${d.requires_authorization?'Requiere autorización':'Sin autorización adicional'}</small></div><span class="commercial-state ${d.is_active?'on':'off'}">${d.is_active?'Activo':'Inactivo'}</span><div class="commercial-row-actions"><button data-edit-discount="${d.id}">Editar</button><button data-toggle-discount="${d.id}" data-active="${d.is_active}">${d.is_active?'Desactivar':'Activar'}</button></div></div>`).join(''):'<div class="commercial-empty">No hay descuentos configurados.</div>';
 $('#discountArea').innerHTML='<option value="">Selecciona área</option>'+areas.map(a=>'<option value="'+a.id+'">'+esc(a.name)+'</option>').join('');
}
function bind() {
 const area=$('#areaForm'),tax=$('#taxForm'),discount=$('#discountForm');
 area.onsubmit=async e=>{e.preventDefault();const f=new FormData(area),db=await getDb(),id=f.get('id');const name=String(f.get('name')).trim();if(!name) return;try{if(id)await db.execute("UPDATE sales_areas SET name=$1,description=$2,updated_at=strftime('%Y-%m-%dT%H:%M:%f','now') WHERE id=$3",[name,String(f.get('description')).trim()||null,Number(id)]);else await db.execute('INSERT INTO sales_areas(name,description) VALUES($1,$2)',[name,String(f.get('description')).trim()||null]);resetForm('area');await refresh();}catch(err){alert(err.message||'No se pudo guardar el área.');}};
 tax.onsubmit=async e=>{e.preventDefault();const f=new FormData(tax),db=await getDb(),id=f.get('id'),rate=Math.round(Number(f.get('rate'))*100);if(!Number.isSafeInteger(rate)||rate<0||rate>100000)return alert('El porcentaje debe estar entre 0 y 1000.');try{if(id)await db.execute("UPDATE tax_rules SET name=$1,rate_basis_points=$2,calculation_mode=$3,scope=$4,updated_at=strftime('%Y-%m-%dT%H:%M:%f','now') WHERE id=$5",[String(f.get('name')).trim(),rate,f.get('mode'),f.get('scope'),Number(id)]);else await db.execute('INSERT INTO tax_rules(name,rate_basis_points,calculation_mode,scope) VALUES($1,$2,$3,$4)',[String(f.get('name')).trim(),rate,f.get('mode'),f.get('scope')]);resetForm('tax');await refresh();}catch(err){alert(err.message||'No se pudo guardar el impuesto.');}};
 discount.onsubmit=async e=>{e.preventDefault();const f=new FormData(discount),db=await getDb(),id=f.get('id'),type=f.get('type'),value=Math.round(Number(f.get('value'))*100),maxDiscount=f.get('maxDiscount')?Math.round(Number(f.get('maxDiscount'))*100):null,startsAt=f.get('startsAt')||null,endsAt=f.get('endsAt')||null;if(!Number.isSafeInteger(value)||value<=0||(type==='PERCENT'&&value>10000))return alert('El porcentaje debe estar entre 0,01 y 100.');if(maxDiscount!==null&&(!Number.isSafeInteger(maxDiscount)||maxDiscount<0))return alert('El límite máximo no es válido.');if(startsAt&&endsAt&&startsAt>=endsAt)return alert('La fecha final debe ser posterior a la inicial.');const scope=f.get('scope'),scopeId=scope==='AREA'&&f.get('scopeId')?Number(f.get('scopeId')):null;if(scope==='AREA'&&!scopeId)return alert('Selecciona el área para este descuento.');try{if(id)await db.execute("UPDATE discount_rules SET name=$1,discount_type=$2,value=$3,scope=$4,scope_id=$5,max_discount_cents=$6,requires_authorization=$7,starts_at=$8,ends_at=$9,updated_at=strftime('%Y-%m-%dT%H:%M:%f','now') WHERE id=$10",[String(f.get('name')).trim(),type,value,scope,scopeId,maxDiscount,f.get('auth')==='on'?1:0,startsAt,endsAt,Number(id)]);else await db.execute('INSERT INTO discount_rules(name,discount_type,value,scope,scope_id,max_discount_cents,requires_authorization,starts_at,ends_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[String(f.get('name')).trim(),type,value,scope,scopeId,maxDiscount,f.get('auth')==='on'?1:0,startsAt,endsAt]);resetForm('discount');await refresh();}catch(err){alert(err.message||'No se pudo guardar el descuento.');}};
 document.querySelectorAll('[data-reset]').forEach(b=>b.onclick=()=>resetForm(b.dataset.reset));
 document.querySelector('.commercial-grid').addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;const db=await getDb();
  if(b.dataset.editArea){const r=(await db.select('SELECT * FROM sales_areas WHERE id=$1',[Number(b.dataset.editArea)]))[0];if(r){area.elements.id.value=r.id;area.elements.name.value=r.name;area.elements.description.value=r.description||'';}}
  if(b.dataset.editTax){const r=(await db.select('SELECT * FROM tax_rules WHERE id=$1',[Number(b.dataset.editTax)]))[0];if(r){tax.elements.id.value=r.id;tax.elements.name.value=r.name;tax.elements.rate.value=(r.rate_basis_points/100).toFixed(2);tax.elements.mode.value=r.calculation_mode;tax.elements.scope.value=r.scope;}}
  if(b.dataset.editDiscount){const r=(await db.select('SELECT * FROM discount_rules WHERE id=$1',[Number(b.dataset.editDiscount)]))[0];if(r){discount.elements.id.value=r.id;discount.elements.name.value=r.name;discount.elements.type.value=r.discount_type;discount.elements.value.value=(r.value/100).toFixed(2);discount.elements.scope.value=r.scope;discount.elements.scopeId.value=r.scope_id||'';discount.elements.maxDiscount.value=r.max_discount_cents==null?'':(r.max_discount_cents/100).toFixed(2);discount.elements.startsAt.value=r.starts_at||'';discount.elements.endsAt.value=r.ends_at||'';discount.elements.auth.checked=!!r.requires_authorization;}}
  for(const [attr,table] of [['toggleArea','sales_areas'],['toggleTax','tax_rules'],['toggleDiscount','discount_rules']])if(b.dataset[attr]){const active=b.dataset.active!=='1';await db.execute("UPDATE "+table+" SET is_active=$1,updated_at=strftime('%Y-%m-%dT%H:%M:%f','now') WHERE id=$2",[active?1:0,Number(b.dataset[attr])]);await refresh();}
 });
}
export async function renderCommercialSettings(host) {
 host.innerHTML=shell();
 try{await refresh();bind();}catch(error){host.querySelector('.commercial-grid').innerHTML='<div class="commercial-empty">'+esc(error.message)+'</div>';}
}
