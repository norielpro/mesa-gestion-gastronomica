import { initializeDatabase } from './database.js';
import { listInventoryItems } from './inventory.js';
import { commercialOptions, saveSale, money, calculateCommercialTotals, activeSalesDay } from './sales.js';

const $ = (s, root=document) => root.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let items = [], commercial = {areas:[],taxes:[],discounts:[]}, cart = new Map(), images = new Map(), category = 'Todos', search = '';

function page() {
  return [
    '<div class="page-heading"><div><div class="eyebrow">CARTA DIGITAL · CUP</div><h1>Menú del restaurante</h1><p>Productos disponibles para vender. Selecciona los artículos y prepara una orden en pocos pasos.</p></div><span class="currency-pill">Carta de venta</span></div>',
    '<div class="menu-toolbar"><label class="menu-search"><span>Buscar en el menú</span><input id="menuSearch" type="search" placeholder="Buscar producto..." autocomplete="off"></label><div id="menuCategories" class="menu-categories"></div></div>',
    '<div class="menu-layout"><section class="menu-products-wrap"><div class="menu-section-head"><div><h2>La carta</h2><p id="menuCount">Cargando productos…</p></div><span class="menu-live">● Productos en venta</span></div><div id="menuProducts" class="menu-products"></div></section>',
    '<aside class="panel menu-order"><div class="menu-order-head"><div><h2>Tu orden</h2><p>Revisa los productos antes de confirmar.</p></div><span id="menuItemCount" class="menu-count">0 artículos</span></div><div id="menuOrderLines" class="menu-order-lines"><div class="menu-empty">Todavía no has añadido productos.</div></div><div class="menu-order-total"><span>Total estimado</span><b id="menuTotal">0,00 CUP</b></div><button id="menuReview" class="primary-btn menu-review" type="button" disabled>Revisar y confirmar orden</button><div id="menuMessage" class="menu-message" role="status"></div></aside></div><div id="menuConfirmHost"></div>'
  ].join('');
}
function subtotal() {
  return [...cart].reduce((n, [id, q]) => {
    const p = items.find(x => Number(x.id) === Number(id));
    return n + (p ? Math.round(Number(p.sale_price_cents) * q) : 0);
  }, 0);
}
function calculate(rule=null) { return calculateCommercialTotals(subtotal(), 0, rule, commercial.taxes); }
function renderCategories() {
  const cats = ['Todos', ...new Set(items.map(x => x.category_name || 'Otros'))];
  $('#menuCategories').innerHTML = cats.map(c => '<button type="button" class="menu-chip '+(c===category?'active':'')+'" data-category="'+esc(c)+'">'+esc(c)+'</button>').join('');
}
function renderProducts() {
  const q = search.toLocaleLowerCase();
  const rows = items.filter(p => p.item_type!=='INGREDIENT' && Number(p.current_stock)>0 && Number(p.sale_price_cents)>0 && (category==='Todos'||(p.category_name||'Otros')===category) && (!q||(p.name+' '+(p.category_name||'')).toLocaleLowerCase().includes(q)));
  $('#menuCount').textContent = rows.length+' producto(s) disponibles';
  $('#menuProducts').innerHTML = rows.length ? rows.map(p => {
    const count = cart.get(Number(p.id)) || 0, img = images.get(Number(p.id));
    return '<article class="menu-product-card"><div class="menu-product-image">'+(img?'<img src="'+img+'" alt="'+esc(p.name)+'" loading="lazy">':'<span>🍽️</span>')+'</div><div class="menu-product-info"><span class="menu-product-category">'+esc(p.category_name||'Otros')+'</span><h3>'+esc(p.name)+'</h3><p>'+esc(p.description||'')+'</p><div class="menu-product-bottom"><strong>'+money(p.sale_price_cents)+'</strong><button type="button" data-add="'+p.id+'">＋ Añadir</button></div><small class="menu-stock">Existencia: <b>'+Number(p.current_stock).toLocaleString('es-CU',{maximumFractionDigits:Number(p.decimal_places??3)})+' '+esc(p.unit_abbreviation||'')+'</b></small>'+(count?'<small class="menu-in-order">'+count+' en la orden</small>':'')+'</div></article>';
  }).join('') : '<div class="menu-empty menu-empty-wide"><b>No hay productos disponibles</b><p>Activa productos en inventario, establece su precio de venta y asegúrate de que tengan existencias.</p></div>';
}
function renderOrder() {
  const count = [...cart.values()].reduce((a,b)=>a+b,0), sum = calculate();
  $('#menuItemCount').textContent = count+' artículos';
  $('#menuTotal').textContent = money(sum.total);
  $('#menuReview').disabled = !count;
  $('#menuOrderLines').innerHTML = count ? [...cart].map(([id,q]) => {
    const p=items.find(x=>Number(x.id)===id); if(!p)return '';
    return '<div class="menu-order-line"><div><b>'+esc(p.name)+'</b><small>'+money(p.sale_price_cents)+' · '+q+' unidad(es)</small></div><div class="menu-qty"><button type="button" data-dec="'+id+'" aria-label="Reducir">−</button><b>'+q+'</b><button type="button" data-inc="'+id+'" aria-label="Aumentar">＋</button><button type="button" class="menu-remove" data-remove="'+id+'" aria-label="Quitar">×</button></div></div>';
  }).join('') : '<div class="menu-empty">Todavía no has añadido productos.</div>';
}
function showConfirm() {
  activeSalesDay().then(day => {
    if (!day) { $('#menuMessage').textContent='La caja está cerrada. Abre la caja e inicia la jornada antes de vender.'; return; }
    const total=calculate().total;
    const areaOptions=commercial.areas.map(a=>'<option value="'+a.id+'">'+esc(a.name)+'</option>').join('');
    const discountOptions=commercial.discounts.filter(d=>!d.requires_authorization&&d.scope==='ALL').map(d=>'<option value="'+d.id+'">'+esc(d.name)+'</option>').join('');
    const lines=[...cart].map(([id,q])=>{const p=items.find(x=>Number(x.id)===id);return p?'<div><span>'+esc(p.name)+' × '+q+'</span><b>'+money(Math.round(p.sale_price_cents*q))+'</b></div>':'';}).join('');
    $('#menuConfirmHost').innerHTML='<div class="menu-modal" id="menuModal"><section class="menu-modal-card" role="dialog" aria-modal="true" aria-labelledby="menuModalTitle"><div class="menu-modal-head"><div><span class="eyebrow">ÚLTIMO PASO</span><h2 id="menuModalTitle">Confirmar orden</h2><p>Comprueba el área y la forma de cobro.</p></div><button type="button" id="menuCloseModal" aria-label="Cerrar">×</button></div><div class="menu-confirm-lines">'+lines+'</div><label class="menu-field"><span>Origen de la venta (área)</span><select id="menuArea" required><option value="">Selecciona área</option>'+areaOptions+'</select></label><label class="menu-field"><span>Promoción (opcional)</span><select id="menuPromotion"><option value="">Sin promoción</option>'+discountOptions+'</select></label><label class="menu-field"><span>Forma de cobro</span><select id="menuPayment"><option value="CASH">Efectivo</option><option value="BANK_TRANSFER">Transferencias</option></select></label><label class="menu-field"><span>Importe recibido (CUP)</span><input id="menuPaid" type="number" min=".01" step=".01" value="'+(total/100).toFixed(2)+'"></label><label class="menu-field"><span>Referencia (opcional)</span><input id="menuReference" maxlength="80" placeholder="Número de operación"></label><div class="menu-confirm-total"><span>Total a cobrar</span><b id="menuConfirmTotal">'+money(total)+'</b></div><div id="menuConfirmMessage" class="menu-message" role="status"></div><button type="button" class="primary-btn menu-confirm-button" id="menuConfirm">Confirmar venta</button></section></div>';
    $('#menuCloseModal').onclick=()=>$('#menuConfirmHost').innerHTML='';
    const updateMenuPromotionOptions=()=>{const areaId=Number($('#menuArea').value)||0,selected=$('#menuPromotion').value,available=commercial.discounts.filter(d=>!d.requires_authorization&&(d.scope==='ALL'||(d.scope==='AREA'&&areaId>0&&Number(d.scope_id)===areaId)));$('#menuPromotion').innerHTML='<option value="">Sin promoción</option>'+available.map(d=>'<option value="'+d.id+'">'+esc(d.name)+'</option>').join('');if(available.some(d=>String(d.id)===selected))$('#menuPromotion').value=selected;else $('#menuPromotion').value='';const rule=available.find(d=>String(d.id)===$('#menuPromotion').value)||null;try{const t=calculate(rule);$('#menuConfirmTotal').textContent=money(t.total);$('#menuPaid').value=(t.total/100).toFixed(2);}catch(e){$('#menuConfirmMessage').textContent=e.message;}};
    $('#menuArea').onchange=updateMenuPromotionOptions;
    $('#menuPromotion').onchange=()=>{const rule=commercial.discounts.find(d=>String(d.id)===$('#menuPromotion').value)||null;try{const t=calculate(rule);$('#menuConfirmTotal').textContent=money(t.total);$('#menuPaid').value=(t.total/100).toFixed(2);}catch(e){$('#menuConfirmMessage').textContent=e.message;}};
    $('#menuConfirm').onclick=async()=>{const b=$('#menuConfirm'),msg=$('#menuConfirmMessage');b.disabled=true;b.textContent='Registrando…';try{if(!$('#menuArea').value)throw Error('Selecciona el área donde se realizó la venta.');const lines=[...cart].map(([id,q])=>{const p=items.find(x=>Number(x.id)===id);return {name:p.name,qty:q,price:(Number(p.sale_price_cents)/100).toFixed(2),inventoryItemId:id};});const result=await saveSale({items:lines,discount:0,discountRuleId:$('#menuPromotion').value||null,areaId:$('#menuArea').value,paymentMethod:$('#menuPayment').value,paidAmount:$('#menuPaid').value,reference:$('#menuReference').value,notes:'Venta registrada desde el Menú'});cart.clear();$('#menuConfirmHost').innerHTML='';$('#menuMessage').textContent='¡Orden confirmada! Venta '+result.number+' · '+money(result.total);await refresh();}catch(error){msg.textContent=error.message||'No se pudo confirmar la orden.';b.disabled=false;b.textContent='Confirmar venta';}};
  }).catch(e=>$('#menuMessage').textContent=e.message);
}
function imageBlobBytes(value) {
  if (!value) return null;
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (Array.isArray(value)) return new Uint8Array(value);
  if (typeof value === 'object') {
    if (Array.isArray(value.data)) return new Uint8Array(value.data);
    const numericKeys = Object.keys(value).filter(k => /^\d+$/.test(k)).sort((a,b)=>Number(a)-Number(b));
    if (numericKeys.length) return new Uint8Array(numericKeys.map(k=>value[k]));
    return null;
  }
  if (typeof value === 'string') {
    let encoded = value.trim();
    if (!encoded) return null;
    const comma = encoded.indexOf(',');
    if (encoded.startsWith('data:') && comma >= 0) encoded = encoded.slice(comma + 1);
    // SQLite/Tauri puede entregar el BLOB como base64 o como texto JSON de bytes.
    if (encoded.startsWith('[')) {
      try { const parsed = JSON.parse(encoded); if (Array.isArray(parsed)) return new Uint8Array(parsed); } catch {}
    }
    const binary = atob(encoded.replace(/\s/g, ''));
    const bytes = new Uint8Array(binary.length);
    for (let i=0;i<binary.length;i++) bytes[i]=binary.charCodeAt(i);
    return bytes;
  }
  return null;
}
async function refresh() {
  try {
    items=await listInventoryItems({activeOnly:true});
    commercial=await commercialOptions();
    // Evita conservar URLs antiguas si una fotografía fue sustituida en Inventario.
    for (const url of images.values()) URL.revokeObjectURL(url);
    images.clear();
    const state=await initializeDatabase();
    if(state.available){
      const rows=await state.db.select('SELECT id,image_data,image_mime FROM inventory_items WHERE is_active=1 AND image_data IS NOT NULL');
      for(const row of rows){
        if(!row.image_data) continue;
        try {
          const bytes=imageBlobBytes(row.image_data);
          if(!bytes?.length) continue;
          const mime=String(row.image_mime||'image/webp').toLowerCase();
          if(!/^image\/(webp|png|jpeg|jpg|gif|avif)$/.test(mime)) continue;
          const blob=new Blob([bytes],{type:mime==='image/jpg'?'image/jpeg':mime});
          const url=URL.createObjectURL(blob);
          images.set(Number(row.id),url);
        } catch(error) {
          console.warn('No se pudo cargar la fotografía del producto '+row.id+':',error);
        }
      }
    }
    renderCategories();renderProducts();renderOrder();
  } catch(error) {
    $('#menuProducts').innerHTML='<div class="menu-empty">'+esc(error.message)+'</div>';
  }
}
export async function renderMenu(host) {
  host.innerHTML=page();cart=new Map();category='Todos';search='';
  $('#menuSearch').addEventListener('input',e=>{search=e.target.value;renderProducts();});
  $('#menuCategories').addEventListener('click',e=>{const b=e.target.closest('[data-category]');if(!b)return;category=b.dataset.category;renderCategories();renderProducts();});
  $('#menuProducts').addEventListener('click',e=>{const b=e.target.closest('[data-add]');if(!b)return;const id=Number(b.dataset.add),p=items.find(x=>Number(x.id)===id);if(!p||Number(p.current_stock)<(cart.get(id)||0)+1)return;cart.set(id,(cart.get(id)||0)+1);renderProducts();renderOrder();});
  $('#menuOrderLines').addEventListener('click',e=>{const inc=e.target.closest('[data-inc]'),dec=e.target.closest('[data-dec]'),remove=e.target.closest('[data-remove]');if(remove)cart.delete(Number(remove.dataset.remove));else if(inc){const id=Number(inc.dataset.inc),p=items.find(x=>Number(x.id)===id);if(p&&Number(p.current_stock)>(cart.get(id)||0))cart.set(id,(cart.get(id)||0)+1);}else if(dec){const id=Number(dec.dataset.dec),q=(cart.get(id)||0)-1;if(q<=0)cart.delete(id);else cart.set(id,q);}renderProducts();renderOrder();});
  $('#menuReview').addEventListener('click',showConfirm);await refresh();
}
