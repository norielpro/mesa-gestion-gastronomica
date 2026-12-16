import { invoke } from '@tauri-apps/api/core';
import {listInventoryCategories,listUnits,listInventoryItems,inventorySummary,createInventoryItem,createCustomUnit,updateInventoryItem,addInventoryMovement,listInventoryMovements,money} from './inventory.js';
const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Havana',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
const qty=(v,d=3)=>Number(v||0).toLocaleString('es-CU',{maximumFractionDigits:d});
const types={INGREDIENT:'Ingrediente',BEVERAGE:'Bebida',PACKAGING:'Envase',RESALE:'Reventa',OTHER:'Otro'};
const moveNames={PURCHASE:'Compra / entrada',ADJUSTMENT_IN:'Ajuste de entrada',RETURN:'Devolución',ADJUSTMENT_OUT:'Ajuste de salida',WASTE:'Merma / pérdida',PRODUCTION_OUT:'Consumo / producción',SALE:'Venta'};
let categories=[],units=[],items=[];
const modal=(title,body)=>'<div class="inv-modal" id="invModal"><section class="inv-modal-card" role="dialog" aria-modal="true"><div class="inv-modal-head"><h2>'+title+'</h2><button type="button" id="closeInvModal" aria-label="Cerrar">×</button></div>'+body+'</section></div>';
function page(){return `<div class="page-heading"><div><div class="eyebrow">RECURSOS · ETAPA 6</div><h1>Insumos e inventario</h1><p>Controla existencias, costos, entradas, salidas y movimientos de cada insumo.</p></div><span class="currency-pill">Moneda única: CUP</span></div>
<div class="inv-metrics" id="invMetrics"><div class="inv-loading">Calculando inventario…</div></div><section class="panel inv-alert-panel" id="invAlerts" aria-live="polite"><div class="inv-alert-head"><div><h2>Alertas de inventario</h2><p>Productos agotados o por debajo de su existencia mínima.</p></div><span class="inv-alert-count">Revisando…</span></div><div class="inv-alert-list">Consultando existencias…</div></section>
<div class="inv-toolbar"><div><h2>Catálogo de insumos</h2><p>Las existencias y el valor se calculan a partir del Kardex.</p></div><div class="inv-actions"><button class="secondary-btn" id="newInvMovement">＋ Movimiento</button><button class="primary-btn" id="newInvItem">＋ Nuevo insumo</button></div></div>
<section class="panel inv-stock-panel"><div class="inv-filters"><label class="inv-search"><span>Buscar insumo</span><input id="invSearch" type="search" placeholder="Nombre o código…"></label><label><span>Categoría</span><select id="invCategoryFilter"><option value="">Todas</option></select></label><label><span>Existencias</span><select id="invStockFilter"><option value="ALL">Todas</option><option value="LOW">Stock bajo</option><option value="ZERO">Sin existencia</option><option value="OK">Stock suficiente</option></select></label></div><div id="invRows" class="inv-table-wrap">Cargando catálogo…</div></section>
<section class="panel inv-kardex-panel"><div class="inv-kardex-head"><div><h2>Kardex · Historial de movimientos</h2><p>Entradas, salidas y ajustes registrados.</p></div><label><span>Filtrar por insumo</span><select id="invKardexFilter"><option value="">Todos los insumos</option></select></label></div><div id="invKardex" class="inv-table-wrap">Cargando movimientos…</div></section><div id="invModalHost"></div>`;}
function renderMetrics(s){$('#invMetrics').innerHTML='<article><span>Insumos activos</span><b>'+s.item_count+'</b><small>En el catálogo</small></article><article><span>Valor del inventario</span><b>'+money(s.total_value_cents)+'</b><small>Costo promedio × existencias</small></article><article class="'+(s.low_stock_count?'warning':'')+'"><span>Stock bajo</span><b>'+s.low_stock_count+'</b><small>En el mínimo o por debajo</small></article><article class="'+(s.zero_stock_count?'danger':'')+'"><span>Sin existencias</span><b>'+s.zero_stock_count+'</b><small>Insumos con saldo cero</small></article>';}
function renderRows(){
 const box=$('#invRows');if(!box)return;
 let rows=items.slice(),filter=$('#invStockFilter').value;
 rows=rows.filter(i=>filter==='LOW'?Number(i.current_stock)>0&&Number(i.current_stock)<=Number(i.minimum_stock):filter==='ZERO'?Number(i.current_stock)<=0:filter==='OK'?Number(i.current_stock)>Number(i.minimum_stock):true);
 if(!rows.length){box.innerHTML='<div class="inv-empty">No hay insumos que coincidan con los filtros.</div>';return;}
 box.innerHTML='<table><thead><tr><th>Insumo</th><th>Categoría</th><th>Existencia</th><th>Stock mínimo</th><th>Costo unitario</th><th>Valor total</th><th>Estado</th><th></th></tr></thead><tbody>'+rows.map(i=>{
 const stock=Number(i.current_stock),min=Number(i.minimum_stock),status=!i.is_active?'<span class="inv-status zero">Inactivo</span>':stock<=0?'<span class="inv-status zero">Agotado</span>':stock<=min?'<span class="inv-status low">Stock bajo</span>':'<span class="inv-status good">Disponible</span>';
 return '<tr><td><b>'+esc(i.name)+'</b><small>'+(i.sku?'Código: '+esc(i.sku):types[i.item_type]||'Insumo')+'</small></td><td>'+esc(i.category_name||'Sin categoría')+'</td><td class="inv-quantity"><span class="inv-stock-amount">'+qty(stock,Number(i.decimal_places||3))+'</span><span class="inv-stock-unit">'+esc(i.unit_abbreviation)+'</span></td><td><span class="inv-stock-min">'+qty(min,Number(i.decimal_places||3))+'</span> <small>'+esc(i.unit_abbreviation)+'</small></td><td>'+money(i.current_cost_cents)+'</td><td class="inv-value">'+money(i.stock_value_cents)+'</td><td>'+status+'</td><td><div class="inv-row-actions"><button data-move="'+i.id+'">Mover</button><button data-edit="'+i.id+'">Editar</button><button data-kardex="'+i.id+'">Kardex</button></div></td></tr>';
 }).join('')+'</tbody></table>';
}
function renderAlerts(){
 const box=$('#invAlerts');if(!box)return;
 const alerts=items.filter(i=>i.is_active && Number(i.current_stock)<=Number(i.minimum_stock));
 const count=box.querySelector('.inv-alert-count'),list=box.querySelector('.inv-alert-list');
 count.textContent=alerts.length+' aviso(s)';
 if(!alerts.length){list.innerHTML='<div class="inv-alert-ok">✓ Todos los insumos activos están por encima del stock mínimo.</div>';return;}
 list.innerHTML=alerts.sort((a,b)=>Number(a.current_stock)-Number(b.current_stock)).map(i=>{
  const empty=Number(i.current_stock)<=0;
  return '<article class="inv-alert-row '+(empty?'is-zero':'is-low')+'"><span class="inv-alert-symbol">'+(empty?'!':'↓')+'</span><div><b>'+esc(i.name)+'</b><small>'+(empty?'Producto agotado':'Existencia por debajo del mínimo')+'</small></div><strong>'+qty(i.current_stock,Number(i.decimal_places||3))+' / '+qty(i.minimum_stock,Number(i.decimal_places||3))+' '+esc(i.unit_abbreviation)+'</strong><button type="button" data-alert-move="'+i.id+'">Revisar</button></article>';
 }).join('');
}
function renderKardex(rows){const box=$('#invKardex');if(!box)return;if(!rows.length){box.innerHTML='<div class="inv-empty">Todavía no hay movimientos de inventario.</div>';return;}
 box.innerHTML='<table><thead><tr><th>Fecha</th><th>Insumo</th><th>Tipo</th><th>Entrada</th><th>Salida</th><th>Costo unitario</th><th>Observación</th></tr></thead><tbody>'+rows.map(m=>'<tr><td>'+esc(m.movement_date)+'</td><td><b>'+esc(m.item_name)+'</b></td><td>'+esc(moveNames[m.movement_type]||m.movement_type)+'</td><td class="inv-in">'+(m.direction==='IN'?qty(m.quantity)+' '+esc(m.unit_abbreviation):'—')+'</td><td class="inv-out">'+(m.direction==='OUT'?qty(m.quantity)+' '+esc(m.unit_abbreviation):'—')+'</td><td>'+money(m.unit_cost_cents)+'</td><td>'+esc(m.notes||'—')+'</td></tr>').join('')+'</tbody></table>';
}
async function refresh(){
 try{
  const search=$('#invSearch')?.value||'',categoryId=$('#invCategoryFilter')?.value||null;
  const [s,all,moves]=await Promise.all([inventorySummary(),listInventoryItems({activeOnly:false,search,categoryId}),listInventoryMovements({itemId:$('#invKardexFilter')?.value||null})]);
  items=all;renderMetrics(s);renderAlerts();renderRows();renderKardex(moves);
  const opts=all.map(i=>'<option value="'+i.id+'">'+esc(i.name)+'</option>').join('');
  const k=$('#invKardexFilter'),old=k.value;k.innerHTML='<option value="">Todos los insumos</option>'+opts;k.value=old;
 }catch(e){$('#invRows').innerHTML='<div class="inv-error">'+esc(e.message)+'</div>';}
}
function fillMeta(){
 $('#invCategoryFilter').innerHTML='<option value="">Todas</option>'+categories.map(c=>'<option value="'+c.id+'">'+esc(c.name)+'</option>').join('');
 $('#invKardexFilter').innerHTML='<option value="">Todos los insumos</option>'+items.map(i=>'<option value="'+i.id+'">'+esc(i.name)+'</option>').join('');
}
function closeModal(){$('#invModalHost').innerHTML='';}
function bindModal(){ $('#closeInvModal').onclick=closeModal;$('#invModal').addEventListener('click',e=>{if(e.target.id==='invModal')closeModal();}); }
function categoryOptions(selected=''){return categories.map(c=>'<option value="'+c.id+'" '+(String(selected)===String(c.id)?'selected':'')+'>'+esc(c.name)+'</option>').join('');}
function unitOptions(selected='',type=null){return units.filter(u=>!type||u.unit_type===type).map(u=>'<option value="'+u.id+'" '+(String(selected)===String(u.id)?'selected':'')+'>'+esc(u.name)+' ('+esc(u.abbreviation)+')</option>').join('');}
async function optimizeProductImage(file){
 if(!file||!file.type.startsWith('image/'))throw Error('Selecciona una imagen válida.');
 const bitmap=await createImageBitmap(file),scale=Math.min(1,400/Math.max(bitmap.width,bitmap.height));
 const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
 const ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close?.();
 const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',0.76));
 if(!blob||blob.size>600000)throw Error('No se pudo comprimir la imagen por debajo de 600 KB. Prueba con otra fotografía.');
 const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('No se pudo procesar la fotografía.'));reader.readAsDataURL(blob);});
 return {imageData:data,mimeType:'image/webp'};
}
function openItem(id=null){
 const item=id?items.find(i=>Number(i.id)===Number(id)):null;
 const body='<form id="invItemForm"><div class="inv-form-grid"><label><span>Nombre del insumo *</span><input name="name" required maxlength="120" value="'+esc(item?.name||'')+'" placeholder="Ej. Arroz"></label><label><span>Código / SKU</span><input name="sku" maxlength="50" value="'+esc(item?.sku||'')+'" placeholder="Opcional"></label><label><span>Categoría</span><select name="category"><option value="">Sin categoría</option>'+categoryOptions(item?.category_id||'')+'</select></label><label><span>Unidad base de inventario *</span><div class="inv-unit-select"><select name="unit" required>'+unitOptions(item?.unit_id||units[0]?.id)+'</select><button type="button" id="addCustomUnit" class="secondary-btn">＋ Crear unidad</button></div><small>Las existencias se guardan en esta unidad base. Puedes registrar entradas en unidades equivalentes.</small></label><label><span>Tipo</span><select name="type">'+Object.entries(types).map(([k,v])=>'<option value="'+k+'" '+(item?.item_type===k?'selected':'')+'>'+v+'</option>').join('')+'</select></label><label><span>Stock mínimo</span><input name="minimum" type="number" min="0" step="0.001" required value="'+(item?.minimum_stock??0)+'"></label><label><span>Precio de venta (CUP)</span><input name="salePrice" type="number" min="0" step="0.01" value="'+((item?.sale_price_cents||0)/100).toFixed(2)+'"></label>'+(item?'':'<label><span>Existencia inicial</span><input name="initial" type="number" min="0" step="0.001" value="0"></label><label><span>Costo unitario inicial (CUP)</span><input name="unitCost" type="number" min="0" step="0.01" value="0"></label>')+'</div><label class="inv-field-wide"><span>Descripción / notas</span><textarea name="notes" rows="2" maxlength="500">'+esc(item?.notes||item?.description||'')+'</textarea></label><label class="inv-field-wide"><span>Fotografía del producto</span><input name="image" type="file" accept="image/*"><small>Se reduce automáticamente a 400 px y formato WebP para enviarla por Wi-Fi.</small></label>'+(item?'<label class="inv-active-check"><input type="checkbox" name="active" '+(item.is_active?'checked':'')+'> Insumo activo</label>':'')+'<div id="invFormMessage" class="inv-form-message"></div><div class="inv-form-actions"><button type="button" class="secondary-btn" id="cancelInvModal">Cancelar</button><button type="submit" class="primary-btn">'+(item?'Guardar cambios':'Crear insumo')+'</button></div></form>';
 $('#invModalHost').innerHTML=modal(item?'Editar insumo':'Nuevo insumo',body);bindModal();$('#cancelInvModal').onclick=closeModal;
 $('#addCustomUnit').onclick=async()=>{const name=prompt('Nombre de la nueva unidad (ej. Saco de 50 kg):');if(!name)return;const abbreviation=prompt('Abreviatura (ej. saco):');if(!abbreviation)return;const typeChoice=prompt('Tipo de unidad: 1 = unidades, 2 = peso, 3 = volumen, 4 = longitud, 5 = otro','2');if(!typeChoice)return;const unitType=({1:'COUNT',2:'WEIGHT',3:'VOLUME',4:'LENGTH',5:'OTHER'})[typeChoice.trim()];if(!unitType){alert('Selecciona un tipo del 1 al 5.');return;}const pattern=({COUNT:'unidades',WEIGHT:'kg',VOLUME:'litros',LENGTH:'metros',OTHER:'unidad patrón'})[unitType];const factor=prompt('¿A cuántas '+pattern+' equivale 1 '+abbreviation+'?','1');if(factor===null)return;try{const created=await createCustomUnit({name,abbreviation,unitType,decimalPlaces:3,factorToBase:factor});units.push(created);const select=$('#invItemForm [name=unit]');select.insertAdjacentHTML('beforeend','<option value="'+created.id+'">'+esc(created.name)+' ('+esc(created.abbreviation)+')</option>');select.value=String(created.id);}catch(error){alert(error.message);}};
 $('#invItemForm').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.currentTarget),b=e.currentTarget.querySelector('[type=submit]'),msg=$('#invFormMessage');b.disabled=true;try{
 const data={sku:f.get('sku'),name:f.get('name'),description:f.get('notes'),categoryId:f.get('category'),unitId:f.get('unit'),itemType:f.get('type'),minimumStock:f.get('minimum'),salePrice:f.get('salePrice'),notes:f.get('notes')};
 let productId=item?.id;
 if(item)await updateInventoryItem({...data,id:item.id,isActive:f.get('active')==='on'});
 else productId=await createInventoryItem({...data,initialStock:f.get('initial'),unitCost:f.get('unitCost')});
 const imageFile=f.get('image');
 if(imageFile&&imageFile.size){const optimized=await optimizeProductImage(imageFile);await invoke('save_inventory_item_image',{productId:Number(productId),imageData:optimized.imageData,mimeType:optimized.mimeType});}
 closeModal();await refresh();
 }catch(err){msg.textContent=err.message;b.disabled=false;}};
}
function openMovement(itemId=null){
 const opts=items.filter(i=>i.is_active).map(i=>'<option value="'+i.id+'" '+(String(itemId)===String(i.id)?'selected':'')+'>'+esc(i.name)+' · '+qty(i.current_stock)+' '+esc(i.unit_abbreviation)+'</option>').join('');
 if(!items.length){alert('Primero crea un insumo en el catálogo.');return;}
 const body='<form id="invMovementForm"><label><span>Insumo *</span><select name="item" required>'+opts+'</select></label><div class="inv-form-grid"><label><span>Movimiento</span><select name="direction" id="invDirection"><option value="IN">Entrada</option><option value="OUT">Salida</option></select></label><label><span>Tipo</span><select name="type" id="invMovementType"><option value="PURCHASE">Compra / entrada</option><option value="ADJUSTMENT_IN">Ajuste de entrada</option><option value="RETURN">Devolución</option></select></label><label><span>Cantidad *</span><input name="quantity" type="number" min="0.001" step="0.001" required></label><label><span>Unidad de entrada / salida</span><select name="unit" id="invMovementUnit"></select></label><label id="invCostField"><span>Costo unitario (CUP)</span><input name="unitCost" type="number" min="0" step="0.01" value="0"></label><label><span>Fecha *</span><input name="date" type="date" value="'+today()+'" required></label></div><label class="inv-field-wide"><span>Observación</span><textarea name="notes" rows="2" maxlength="300"></textarea></label><p class="inv-hint">Las salidas no pueden superar las existencias disponibles. Las entradas recalculan el costo promedio ponderado.</p><div id="invFormMessage" class="inv-form-message"></div><div class="inv-form-actions"><button type="button" class="secondary-btn" id="cancelInvModal">Cancelar</button><button type="submit" class="primary-btn">Guardar movimiento</button></div></form>';
 $('#invModalHost').innerHTML=modal('Registrar movimiento',body);bindModal();$('#cancelInvModal').onclick=closeModal;
 const dir=$('#invDirection'),type=$('#invMovementType'),cost=$('#invCostField'),unitSelect=$('#invMovementUnit'),itemSelect=$('#invMovementForm [name=item]');
 function fillMovementUnits(){const item=items.find(i=>Number(i.id)===Number(itemSelect.value));const allowed=units.filter(u=>item&&u.unit_type===item.unit_type);unitSelect.innerHTML=allowed.map(u=>'<option value="'+u.id+'" '+(Number(u.id)===Number(item.unit_id)?'selected':'')+'>'+esc(u.name)+' ('+esc(u.abbreviation)+')</option>').join('');}
 itemSelect.addEventListener('change',fillMovementUnits);fillMovementUnits();
 function updateMovementOptions(){const incoming=dir.value==='IN';type.innerHTML=(incoming?[['PURCHASE','Compra / entrada'],['ADJUSTMENT_IN','Ajuste de entrada'],['RETURN','Devolución']]:[['ADJUSTMENT_OUT','Ajuste de salida'],['WASTE','Merma / pérdida'],['PRODUCTION_OUT','Consumo / producción']]).map(([v,l])=>'<option value="'+v+'">'+l+'</option>').join('');cost.style.display=incoming?'':'none';}
 dir.onchange=updateMovementOptions;updateMovementOptions();
 $('#invMovementForm').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.currentTarget),b=e.currentTarget.querySelector('[type=submit]'),msg=$('#invFormMessage');b.disabled=true;try{await addInventoryMovement({itemId:f.get('item'),direction:f.get('direction'),movementType:f.get('type'),quantity:f.get('quantity'),unitId:f.get('unit'),unitCost:f.get('unitCost')||0,date:f.get('date'),notes:f.get('notes')});closeModal();await refresh();}catch(err){msg.textContent=err.message;b.disabled=false;}};
}
function bind(){
 $('#newInvItem').onclick=()=>openItem();$('#newInvMovement').onclick=()=>openMovement();
 $('#invSearch').addEventListener('input',refresh);$('#invCategoryFilter').addEventListener('change',refresh);$('#invStockFilter').addEventListener('change',renderRows);$('#invKardexFilter').addEventListener('change',async()=>{try{renderKardex(await listInventoryMovements({itemId:$('#invKardexFilter').value||null}));}catch(e){$('#invKardex').textContent=e.message;}});
 $('#invAlerts').addEventListener('click',e=>{const b=e.target.closest('[data-alert-move]');if(b)openMovement(Number(b.dataset.alertMove));});
 $('#invRows').addEventListener('click',e=>{const m=e.target.closest('[data-move]'),ed=e.target.closest('[data-edit]'),k=e.target.closest('[data-kardex]');if(m)openMovement(Number(m.dataset.move));else if(ed)openItem(Number(ed.dataset.edit));else if(k){$('#invKardexFilter').value=k.dataset.kardex;$('#invKardexFilter').dispatchEvent(new Event('change'));$('#invKardex').scrollIntoView({behavior:'smooth',block:'start'});}});
 refresh();
}
async function render(){const key=(location.hash.replace('#/','').split('/')[0]||'dashboard');if(key!=='inventario')return;const host=$('#pageContent');if(!host)return;host.innerHTML=page();try{[categories,units]=await Promise.all([listInventoryCategories(),listUnits()]);fillMeta();bind();}catch(e){$('#invRows').innerHTML='<div class="inv-error">'+esc(e.message)+'</div>';}}
window.addEventListener('hashchange',render);if((location.hash.replace('#/','').split('/')[0]||'dashboard')==='inventario')render();
