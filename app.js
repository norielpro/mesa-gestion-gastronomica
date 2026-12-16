import { invoke } from '@tauri-apps/api/core';
import { initializeDatabase } from './src/database.js';
import QRCode from 'qrcode';
import { renderCommercialSettings } from './src/commercial-settings.js';
import { renderMenu } from './src/menu-ui.js';
import { firstLaunchSetup, applyBusinessMode } from './src/business-mode.js';

const routes = {
  dashboard: { title: 'Resumen', eyebrow: 'VISTA GENERAL', heading: 'Resumen general', description: 'Una visión clara del movimiento de tu negocio.', phase: 1 },
  ventas: { title: 'Ventas', heading: 'Ventas', description: 'Registro y seguimiento de las ventas del restaurante.', phase: 3, icon: '↗' },
  caja: { title: 'Caja y Transferencias', heading: 'Caja y Transferencias', description: 'Control de saldos, entradas, salidas y movimientos.', phase: 4, icon: '▣' },
  gastos: { title: 'Gastos', heading: 'Gastos', description: 'Clasificación y control de los gastos del negocio.', phase: 5, icon: '↘' },
  inventario: { title: 'Inventario', heading: 'Inventario e insumos', description: 'Existencias, costos, movimientos y niveles mínimos.', phase: 6, icon: '▤' },
  menu: { title: 'Menú', heading: 'Menú del restaurante', description: 'Carta visual de productos disponibles y pedidos rápidos.', phase: 6, icon: '☷' },
  produccion: { title: 'Recetas y producción', heading: 'Recetas y producción', description: 'Controla recetas, consumo de materias primas y alimentos elaborados.', phase: 7, icon: '♨' },
  utiles: { title: 'Útiles', heading: 'Útiles', description: 'Herramientas, materiales y equipamiento menor.', phase: 7, icon: '⌑' },
  patrimonio: { title: 'Patrimonio', heading: 'Patrimonio', description: 'Registro y valoración de los activos del negocio.', phase: 8, icon: '▧' },
  resultados: { title: 'Estado de resultados', heading: 'Estado de resultados', description: 'Ingresos, costos, gastos y utilidad del período.', phase: 9, icon: '◷' },
  balance: { title: 'Balance general', heading: 'Balance general', description: 'Activos, pasivos y patrimonio neto.', phase: 10, icon: '▥' },
  reportes: { title: 'Reportes', heading: 'Reportes', description: 'Informes diarios, semanales, mensuales y anuales.', phase: 11, icon: '▧' },
  configuracion: { title: 'Configuración', heading: 'Configuración', description: 'Información y preferencias generales de MenuCraft.', phase: 5, icon: '⚙' },
  comercial: { title: 'Configuración comercial', heading: 'Configuración comercial', description: 'Áreas, impuestos y descuentos.', phase: 7, icon: '％' },
  red: { title: 'Wi-Fi y vendedores', heading: 'Wi-Fi y vendedores', description: 'Conecta teléfonos, consulta la dirección de esta computadora y administra los códigos QR.', phase: 5, icon: '📶' },
  vendedores: { title: 'Vendedores', heading: 'Ventas por vendedor', description: 'Consulta el rendimiento, los comprobantes y los productos vendidos por cada vendedor.', phase: 12, icon: '♙' },
  administracion: { title: 'Administración', heading: 'Administración de datos', description: 'Control de cuentas, movimientos, gastos, inventario y jornadas de caja.', phase: 12, icon: '⚙' }
};
const page = document.getElementById('pageContent');
const crumb = document.getElementById('crumb');
const sidebar = document.getElementById('sidebar');
let menuCraftLicenseReady = !window.__TAURI_INTERNALS__;

function dashboardView() {
  return `
    <div class="page-heading"><div><div class="eyebrow">${routes.dashboard.eyebrow}</div><h1>${routes.dashboard.heading}</h1><p>${routes.dashboard.description}</p></div><button class="primary-btn" type="button" disabled title="Disponible en la etapa 3">＋ Registrar venta <span>↗</span></button></div>
    <div class="overview-grid">
      <article class="metric-card"><div class="metric-top"><span>Ventas de hoy</span><span class="metric-icon">↗</span></div><div class="metric-value">—</div><div class="metric-note">Se habilitará en la etapa 3</div></article>
      <article class="metric-card"><div class="metric-top"><span>Saldo en caja</span><span class="metric-icon">▣</span></div><div class="metric-value">—</div><div class="metric-note">Se habilitará en la etapa 4</div></article>
      <article class="metric-card"><div class="metric-top"><span>Saldo en banco</span><span class="metric-icon">▤</span></div><div class="metric-value">—</div><div class="metric-note">Se habilitará en la etapa 4</div></article>
      <article class="metric-card"><div class="metric-top"><span>Gastos del período</span><span class="metric-icon">↘</span></div><div class="metric-value">—</div><div class="metric-note">Consulta el módulo de gastos</div></article>
    </div>
    <section class="panel dashboard-live-panel dashboard-daily-sales"><div class="panel-head"><div><h2>Ventas del día por productos</h2><div class="panel-sub">Resumen de hoy · cantidades, importe vendido y forma de cobro</div></div><span class="phase-tag">HOY</span></div><div id="dashboardDailyProducts"><div class="dashboard-loading">Consultando productos y cobros…</div></div></section>\n    <div class="dashboard-grid">
      <section class="panel dashboard-live-panel"><div class="panel-head"><div><h2>Movimiento del negocio</h2><div class="panel-sub">Ventas y gastos de los últimos 7 días · datos de SQLite</div></div><a href="#/reportes">Ver reportes →</a></div><div id="dashboardMovement" class="dashboard-movement-content"><div class="dashboard-loading">Consultando movimientos reales…</div></div></section>
      <section class="panel dashboard-live-panel"><div class="panel-head"><div><h2>Actividad reciente</h2><div class="panel-sub">Últimas operaciones registradas en el negocio</div></div><a href="#/caja">Ver movimientos →</a></div><div id="dashboardActivity"><div class="dashboard-loading">Consultando actividad…</div></div></section>
    </div>
    <section class="welcome-card"><div><h3>Tu espacio de trabajo está preparado</h3><p>La base local está preparada en CUP. Iremos activando cada módulo por etapas, conservando la trazabilidad de las operaciones.</p></div><span class="welcome-badge">● <span id="databaseStatus">SQLite local: verificando…</span></span></section>`;
}

async function bindLicenseSettings(){
 const statusNode=document.getElementById('licenseSettingsStatus');
 const badge=document.getElementById('licenseSettingsBadge');
 const input=document.getElementById('settingsLicenseFile');
 const paste=document.getElementById('settingsLicenseText');
 const button=document.getElementById('settingsActivateLicense');
 const message=document.getElementById('settingsLicenseMessage');
 const request=document.getElementById('licenseRequestSettings');
 const copy=document.getElementById('copyLicenseRequestSettings');
 if(!statusNode||!badge||!button||!message)return;
 if(!window.__TAURI_INTERNALS__){
  badge.textContent='Solo escritorio';
  statusNode.textContent='La activación de licencias se realiza desde la aplicación instalada en Windows.';
  return;
 }
 const showStatus=status=>{
  if(status.is_trial&&status.activated){
   badge.textContent='Prueba gratuita';
   statusNode.innerHTML='<strong>'+status.trial_days_remaining+' días restantes</strong><p class="panel-sub">Prueba automática de 30 días. Todas las funciones están disponibles durante este período.</p>';
  }else if(status.activated){
   badge.textContent='Activada';
   statusNode.innerHTML='<strong>Licencia comercial activa</strong><p class="panel-sub">Cliente: '+String(status.customer||'').replace(/[&<>"]/g,'')+'</p>';
  }else{
   badge.textContent='Requiere activación';
   statusNode.textContent=status.reason||'Activa una licencia comercial para continuar.';
  }
 };
 try{
  const status=await invoke('get_license_status');
  showStatus(status);
 }catch(error){
  badge.textContent='No disponible';
  statusNode.textContent='No se pudo consultar la licencia: '+String(error?.message||error);
 }
 if(request){
  try{request.value=await invoke('get_license_request');}
  catch(error){request.value='No se pudo generar el código de solicitud: '+String(error?.message||error);}
 }
 if(copy&&!copy.dataset.bound){
  copy.dataset.bound='1';
  copy.addEventListener('click',async()=>{
   if(!request?.value){message.textContent='No hay código de solicitud para copiar.';return;}
   try{await navigator.clipboard.writeText(request.value);}
   catch(error){request.focus();request.select();document.execCommand('copy');}
   copy.textContent='Código copiado';
  });
 }
 if(!button.dataset.bound){
  button.dataset.bound='1';
  button.addEventListener('click',async()=>{
   let licenseText=paste?.value?.trim()||'';
   if(!licenseText&&input?.files?.[0]){
    try{licenseText=await input.files[0].text();}
    catch(error){message.textContent='No se pudo leer el archivo seleccionado.';return;}
   }
   if(!licenseText){message.textContent='Selecciona el archivo .license o pega el contenido completo de la licencia.';return;}
   button.disabled=true;
   message.textContent='Verificando firma digital y computadora…';
   try{
    await invoke('activate_license',{licenseJson:licenseText});
    const updated=await invoke('get_license_status');
    showStatus(updated);
    message.textContent='Licencia guardada y verificada correctamente. Cierra MenuCraft y vuelve a abrirlo para iniciar todos los servicios con la licencia comercial.';
    if(paste)paste.value='';
    if(input)input.value='';
   }catch(error){
    message.textContent='No se pudo activar la licencia: '+String(error?.message||error);
   }finally{button.disabled=false;}
  });
 }
}

function configurationView() {
  return `
    <div class="page-heading"><div><div class="eyebrow">ADMINISTRACIÓN DEL SISTEMA</div><h1>Configuración general</h1><p>Información del entorno de trabajo y preferencias contables.</p></div></div>
    <section class="panel restaurant-profile-panel"><div class="panel-head"><div><h2>Datos del restaurante</h2><div class="panel-sub">El nombre guardado aparecerá en el encabezado del programa.</div></div></div><form id="restaurantProfileForm" class="restaurant-profile-form"><label class="field"><span>Nombre del restaurante *</span><input name="business_name" required maxlength="120" placeholder="Ej. Restaurante El Sabor"></label><label class="field"><span>Nombre legal (opcional)</span><input name="legal_name" maxlength="160"></label><label class="field"><span>Teléfono (opcional)</span><input name="phone" maxlength="40"></label><label class="field"><span>Dirección (opcional)</span><input name="address" maxlength="240"></label><div id="restaurantProfileMessage" class="seller-admin-note" role="status"></div><button class="primary-btn" type="submit">Guardar datos del restaurante</button></form></section>
    <section class="panel"><div class="panel-head"><div><h2>Modalidad del negocio</h2><div class="panel-sub">Esta modalidad se seleccionó durante la configuración inicial y queda fija para evitar cambios accidentales.</div></div></div><div class="settings-info-row"><span>Modalidad activa</span><strong id="businessModeCurrent">Consultando…</strong></div><p class="panel-sub">Si necesitas cambiar la estructura del negocio, realiza primero una copia de seguridad y solicita asistencia para evitar mezclar inventarios o movimientos.</p></section><section class="panel license-settings-panel"><div class="panel-head"><div><h2>Licencia de MenuCraft</h2><div class="panel-sub">Consulta tu prueba gratuita, solicita una licencia y actívala aquí mismo, sin Internet.</div></div><span class="phase-tag" id="licenseSettingsBadge">Consultando…</span></div><div id="licenseSettingsStatus" class="settings-note">Comprobando licencia…</div><div class="license-request-box"><h3>1. Código de solicitud de esta computadora</h3><p class="panel-sub">Copia este código y envíalo para recibir tu archivo de licencia comercial.</p><textarea id="licenseRequestSettings" readonly rows="4" class="license-request-code"></textarea><button class="secondary-btn" id="copyLicenseRequestSettings" type="button">Copiar código de solicitud</button></div><div class="license-activate-box"><h3>2. Introducir licencia comercial</h3><label class="field"><span>Seleccionar archivo (.license)</span><input id="settingsLicenseFile" type="file" accept=".license,.json,application/json"></label><div class="license-or">O pega aquí el contenido de la licencia</div><textarea id="settingsLicenseText" rows="5" placeholder="Pega aquí el contenido del archivo de licencia…"></textarea><button class="primary-btn" id="settingsActivateLicense" type="button">Validar y activar licencia</button><div id="settingsLicenseMessage" class="seller-admin-note" role="status"></div></div><style>.license-request-box,.license-activate-box{display:block;position:relative;box-sizing:border-box;width:100%;min-width:0;clear:both;border:1px solid var(--border,#e3eae5);border-radius:12px;padding:16px;margin:15px 0 0;overflow:hidden}.license-request-box h3,.license-activate-box h3{font-size:14px;margin:0 0 7px;color:var(--text,#34443b)}.license-request-box p,.license-activate-box p{margin:0 0 10px}.license-request-code,.license-activate-box textarea{display:block;position:relative;width:100%;max-width:100%;min-width:0;box-sizing:border-box;border:1px solid var(--border,#dce6df);border-radius:9px;padding:11px;background:var(--surface,#f7faf8);font:12px ui-monospace,monospace;resize:vertical;line-height:1.5}.license-activate-box .field{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;width:100%;min-width:0;margin:12px 0}.license-activate-box input[type=file]{display:block;width:100%;max-width:100%;min-width:0;box-sizing:border-box;padding:10px;border:1px solid var(--border,#dce6df);border-radius:9px;background:var(--surface,#f7faf8)}.license-or{font-size:11px;color:#7b8981;text-align:center;margin:12px 0}.license-activate-box .primary-btn{margin-top:12px}.license-request-box .secondary-btn{margin-top:9px}</style></section>
    <div class="settings-overview-grid">
      <article class="panel"><div class="panel-head"><div><h2>Datos de la aplicación</h2><div class="panel-sub">Información del entorno de trabajo.</div></div></div><div class="settings-info-row"><span>Aplicación</span><strong>Contabilidad MenuCraft</strong></div><div class="settings-info-row"><span>Versión</span><strong>0.9.8</strong></div><div class="settings-info-row"><span>Modalidad</span><strong>Local · Sin nube</strong></div></article>
      <article class="panel"><div class="panel-head"><div><h2>Preferencias contables</h2><div class="panel-sub">Configuración base del sistema.</div></div></div><div class="settings-info-row"><span>Moneda de trabajo</span><strong>CUP · Peso cubano</strong></div><div class="settings-info-row"><span>Base de datos</span><strong>SQLite local</strong></div><p class="panel-sub settings-note">Los datos se conservan en la computadora principal. Mantén copias de seguridad periódicas de la base de datos.</p></article>
    </div>`;
}
function sellerNetworkView() {
  return `
    <div class="page-heading"><div><div class="eyebrow">CONEXIÓN DE TELÉFONOS</div><h1>Wi-Fi y vendedores</h1><p>Esta es la pantalla para conectar los teléfonos y mostrar los códigos QR. No tienes que entrar en pestañas.</p></div></div>
    <section class="panel network-address-panel">
      <div class="panel-head"><div><h2>1. Dirección de conexión de MenuCraft</h2><div class="panel-sub">Comparte esta dirección con los teléfonos conectados al mismo Wi-Fi.</div></div><span class="phase-tag">RED LOCAL</span></div>
      <div id="lanServerStatus" class="seller-admin-note network-status">Consultando servidor y dirección IP…</div>
    </section>
    <section class="panel settings-guide-panel"><div class="panel-head"><div><h2>2. Cómo conectar los teléfonos</h2><div class="panel-sub">La computadora y los teléfonos deben estar conectados a la misma red Wi-Fi.</div></div></div><ol class="lan-steps"><li>Conecta la computadora y los teléfonos al Wi-Fi del establecimiento.</li><li>Mantén MenuCraft abierto en esta computadora.</li><li>Crea el vendedor en esta pantalla y entrega su QR o el enlace que aparece arriba.</li><li>Si Windows pregunta por el firewall, permite MenuCraft en redes privadas.</li></ol><p class="panel-sub">Si cambia el Wi-Fi o la dirección IP, vuelve a esta pantalla para consultar el enlace actualizado. No uses redes de invitados ni Wi-Fi públicas.</p></section>
    <section class="panel network-create-panel">
      <div class="panel-head"><div><h2>3. Crear acceso para un vendedor</h2><div class="panel-sub">Cada vendedor tendrá su propio usuario y contraseña.</div></div></div>
      <form id="sellerForm" class="network-seller-form">
        <label class="field"><span>Nombre completo</span><input name="full_name" required minlength="2" maxlength="80" autocomplete="name"></label>
        <label class="field"><span>Nombre de usuario</span><input name="username" required minlength="3" maxlength="32" pattern="[A-Za-z0-9._-]+" autocomplete="off"></label>
        <label class="field"><span>Contraseña inicial</span><input name="password" type="password" required minlength="8" maxlength="72" autocomplete="new-password"></label>
        <button class="primary-btn" type="submit" id="createSellerButton">＋ Crear vendedor</button>
        <div id="sellerAdminMessage" role="status" class="seller-admin-note"></div>
      </form>
    </section>
    <section class="panel network-qr-panel">
      <div class="panel-head"><div><h2>4. Vendedores y códigos QR</h2><div class="panel-sub">Cada QR abre el punto de venta con el usuario ya escrito. La contraseña se introduce en el teléfono.</div></div><button class="secondary-btn" id="reloadSellers" type="button">↻ Actualizar lista</button></div>
      <div id="sellerList" class="seller-list">Cargando vendedores y códigos QR…</div>
    </section>
    <section class="panel settings-security-panel"><h2>Seguridad de la red</h2><p class="panel-sub">Usa una Wi-Fi privada protegida con contraseña. No abras el puerto 8765 en el router y permite el acceso solo en redes privadas de Windows. Las sesiones vencen a las 12 horas y se invalidan al desactivar o cambiar la contraseña de un vendedor.</p></section>
    <style>
      .settings-overview-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;width:100%}
      .settings-info-row{display:flex;justify-content:space-between;gap:12px;padding:12px 0;border-bottom:1px solid var(--border,#e3eae5);font-size:13px;flex-wrap:wrap}
      .settings-info-row span{color:#75827a}.settings-info-row strong{text-align:right;overflow-wrap:anywhere}.settings-note{margin-top:14px;line-height:1.6}
      .network-address-panel,.settings-guide-panel,.network-create-panel,.network-qr-panel,.settings-security-panel{width:100%;min-width:0;margin:0 0 15px;overflow:visible}
      .network-status{font-size:14px;line-height:1.8;overflow-wrap:anywhere}
      .network-status strong{font-size:15px;color:var(--green)}
      .seller-admin-note{font-size:12px;color:#64736a;line-height:1.6;margin-top:10px;overflow-wrap:anywhere;word-break:break-word}
      .lan-steps{padding-left:22px;color:var(--text,#34443b);font-size:13px;line-height:1.8}.lan-steps li{padding-left:4px;margin:5px 0}
      #copySellerPhoneUrl{margin-top:12px;min-height:42px}
      .network-seller-form{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;align-items:end}
      .field{display:grid;gap:6px;margin:12px 0;min-width:0}.field span{font-size:12px;font-weight:650;color:#526259}.field input{width:100%;min-width:0;padding:12px;border:1px solid #dfe7e1;border-radius:10px;font:inherit}
      .network-seller-form .primary-btn{min-height:42px;justify-content:center;margin-bottom:12px}
      #sellerAdminMessage{grid-column:1/-1;margin:0 0 8px}
      .seller-list{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;width:100%;min-width:0;margin-top:16px}
      .seller-row{border:1px solid var(--line,#e3eae5);border-radius:12px;padding:14px;display:grid;grid-template-columns:minmax(0,1fr) 124px;align-items:start;gap:12px;width:100%;min-width:0}
      .seller-row>div:first-child{min-width:0;overflow-wrap:anywhere;word-break:break-word}
      .seller-qr-wrap{display:grid;justify-items:center;align-content:start;gap:6px;min-width:0}
      .seller-qr{display:block;width:124px;height:124px;max-width:100%;border:1px solid #e3eae5;border-radius:8px}
      .seller-qr-wrap small{font-size:10px;color:#7b8981;text-align:center;max-width:124px;line-height:1.4}
      .seller-row strong{font-size:13px}.seller-row small{font-size:11px;color:#7b8981}
      .seller-actions{grid-column:1/-1;display:flex;gap:8px;flex-wrap:wrap;align-items:center;width:100%;min-width:0}
      .seller-actions button{min-height:40px;border:1px solid #dce6df;background:#f7faf8;color:#315c48;border-radius:8px;padding:9px 12px;font-size:12px;white-space:normal}
      .seller-actions button.danger{color:#9b4038;border-color:#ecd9d6;background:#fffafa}
      @media(max-width:800px){.network-seller-form{grid-template-columns:minmax(0,1fr)}.network-seller-form .primary-btn{margin-top:8px}.seller-actions button{flex:1 1 100%}}
      @media(max-width:520px){.seller-row{grid-template-columns:minmax(0,1fr) 104px;padding:10px;gap:9px}.seller-qr{width:104px;height:104px}.settings-info-row{display:grid;grid-template-columns:1fr;gap:4px}.settings-info-row strong{text-align:left}.panel{padding:15px}}
      @media(max-width:350px){.seller-row{grid-template-columns:minmax(0,1fr)}.seller-qr-wrap{justify-items:start}}
    </style>`;
}
async function bindSellerSettings() {
  const list = document.getElementById('sellerList');
  const status = document.getElementById('lanServerStatus');
  if (!window.__TAURI_INTERNALS__) {
    status.textContent = 'La administración de vendedores está disponible desde la aplicación de escritorio.';
    list.textContent = 'Abre Contabilidad MenuCraft en la computadora principal.';
    return;
  }
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  async function refresh() {
    const info = await invoke('get_lan_server_info');
    status.innerHTML = info.running
      ? '<strong>' + escape(info.message) + '</strong><br><span>IP de esta computadora: </span><strong>' + escape(info.host) + '</strong><br><span>Enlace para los teléfonos: </span><strong id="sellerPhoneUrl">' + escape(info.url || 'No disponible') + '/vendedor</strong><br><button class="secondary-btn" type="button" id="copySellerPhoneUrl">Copiar enlace para vendedores</button><div class="seller-admin-note">El servidor escucha en el puerto ' + escape(info.port) + '. Todos los equipos deben estar en la misma Wi-Fi.</div>'
      : '<strong>' + escape(info.message || 'El servidor LAN no está disponible.') + '</strong><br><span>Comprueba que la computadora esté conectada al Wi-Fi del local y reinicia MenuCraft.</span>';
    const copyButton = document.getElementById('copySellerPhoneUrl');
    if (copyButton) copyButton.addEventListener('click', async () => {
      const phoneUrl = (info.url || '') + '/vendedor';
      try { await navigator.clipboard.writeText(phoneUrl); copyButton.textContent = 'Enlace copiado'; }
      catch (_) { window.prompt('Copia este enlace y envíalo a los vendedores:', phoneUrl); }
    });
    const sellers = await invoke('list_lan_sellers');
    list.innerHTML = sellers.length ? sellers.map(user => '<article class="seller-row"><div><strong>' + escape(user.full_name) + '</strong> ' + (user.is_active ? '<span class="phase-tag">Activo</span>' : '<span class="phase-tag">Inactivo</span>') + '<br><small>@' + escape(user.username) + ' · Último acceso: ' + escape(user.last_login_at || 'Nunca') + '</small></div><div class="seller-qr-wrap"><canvas class="seller-qr" data-username="' + escape(user.username) + '" aria-label="Código QR de acceso para ' + escape(user.full_name) + '"></canvas><small>Escanea para abrir el punto de venta</small></div><div class="seller-actions"><button type="button" data-reset="' + user.id + '">Cambiar contraseña</button><button type="button" class="' + (user.is_active ? 'danger' : '') + '" data-toggle="' + user.id + '" data-active="' + user.is_active + '">' + (user.is_active ? 'Desactivar' : 'Activar') + '</button></div></article>').join('') : '<div class="seller-admin-note">Todavía no has creado vendedores.</div>';
    list.querySelectorAll('canvas[data-username]').forEach(canvas => {
      const username = canvas.dataset.username;
      const target = new URL('/vendedor', info.url);
      target.searchParams.set('usuario', username);
      QRCode.toCanvas(canvas, target.toString(), { width: 156, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#172b25', light: '#ffffff' } })
        .catch(error => { canvas.insertAdjacentText('afterend', 'No se pudo generar el QR: ' + error.message); });
    });
  }
  document.getElementById('sellerForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget, button = document.getElementById('createSellerButton'), message = document.getElementById('sellerAdminMessage');
    const data = new FormData(form);
    button.disabled = true; message.textContent = 'Creando acceso…';
    try {
      await invoke('create_lan_seller', { username: data.get('username'), fullName: data.get('full_name'), password: data.get('password') });
      form.reset(); message.textContent = 'Vendedor creado. Entrégale su usuario y contraseña de forma privada.';
      await refresh();
    } catch (error) { message.textContent = String(error); }
    finally { button.disabled = false; }
  });
  document.getElementById('reloadSellers').addEventListener('click', () => refresh().catch(error => { list.textContent = String(error); }));
  list.addEventListener('click', async event => {
    const reset = event.target.closest('[data-reset]'), toggle = event.target.closest('[data-toggle]');
    try {
      if (reset) {
        const password = window.prompt('Escribe la nueva contraseña (mínimo 8 caracteres).');
        if (password === null) return;
        await invoke('set_lan_seller_password', { userId: Number(reset.dataset.reset), password });
      } else if (toggle) {
        const active = toggle.dataset.active !== 'true';
        if (!window.confirm(active ? '¿Activar este vendedor?' : '¿Desactivar este vendedor?')) return;
        await invoke('set_lan_seller_active', { userId: Number(toggle.dataset.toggle), active });
      } else return;
      await refresh();
    } catch (error) { window.alert(String(error)); }
  });
  refresh().catch(error => { status.textContent = String(error); list.textContent = 'No se pudieron cargar los vendedores.'; });
}

function moduleView(key, item) {
  return `<div class="page-heading"><div><div class="eyebrow">MÓDULO DEL SISTEMA</div><h1>${item.heading}</h1><p>${item.description}</p></div></div><section class="panel module-placeholder"><div><div class="module-icon">${item.icon}</div><h2>Este módulo aún no está activado</h2><p>Estamos construyendo el sistema por etapas. Esta sección se implementará en la etapa ${item.phase}, respetando la arquitectura y las reglas contables definidas para el proyecto.</p><span class="phase-tag">Planificado · Etapa ${item.phase} de 12</span></div></section>`;
}
function applyRestaurantName(name) { const value=String(name||'').trim()||'Mi restaurante'; const workspace=document.querySelector('.workspace strong'); if(workspace)workspace.textContent=value; const top=document.getElementById('topRestaurantName'); if(top)top.textContent=value; document.title=value+' · Contabilidad MenuCraft'; }
async function bindConfiguration(){const form=document.getElementById('restaurantProfileForm');if(!form)return;bindLicenseSettings();const message=document.getElementById('restaurantProfileMessage');try{const state=await initializeDatabase();if(!state.available){message.textContent='Abre la aplicación de escritorio para editar los datos del restaurante.';return;}const profile=state.profile||{};for(const key of ['business_name','legal_name','phone','address'])form.elements[key].value=profile[key]||'';applyRestaurantName(profile.business_name);const modeRows=await state.db.select("SELECT setting_value FROM app_settings WHERE setting_key='business_mode'");const modeLabel={SALES:"Solo ventas",INSUMOS:"Insumos y elaboración",BOTH:"Ventas e insumos"}[modeRows[0]?.setting_value||"BOTH"];const modeNode=document.getElementById("businessModeCurrent");if(modeNode)modeNode.textContent=modeLabel;}catch(error){message.textContent=error.message;return;}form.addEventListener('submit',async event=>{event.preventDefault();const button=form.querySelector('[type=submit]'),data=new FormData(form),name=String(data.get('business_name')||'').trim();if(!name){message.textContent='Escribe el nombre del restaurante.';return;}button.disabled=true;message.textContent='Guardando…';try{const state=await initializeDatabase();await state.db.execute("UPDATE business_profile SET business_name=$1,legal_name=$2,phone=$3,address=$4,updated_at=strftime('%Y-%m-%dT%H:%M:%f','now') WHERE id=1",[name,String(data.get('legal_name')||'').trim()||null,String(data.get('phone')||'').trim()||null,String(data.get('address')||'').trim()||null]);applyRestaurantName(name);message.textContent='Datos del restaurante guardados correctamente.';}catch(error){message.textContent=error.message||'No se pudieron guardar los datos.';}finally{button.disabled=false;}});}
function render() {
  if (!menuCraftLicenseReady) return;
  let key = (location.hash.replace(/^#\/?/, '') || 'dashboard').split('/')[0];
  const mode=window.menuCraftBusinessMode||'BOTH';
  if((mode==='SALES'&&key==='produccion')||(mode==='INSUMOS'&&['ventas','vendedores','menu','red'].includes(key))){location.hash='#/dashboard';return;}
  const item = routes[key] || routes.dashboard;
  // Cada cambio de módulo comienza arriba; el scroll vive en este único contenedor.
  page.scrollTop = 0;
  crumb.textContent = item.title;
  page.innerHTML = key === 'dashboard' || !routes[key] ? dashboardView() : (key === 'configuracion' ? configurationView() : (key === 'red' ? sellerNetworkView() : (key === 'comercial' ? '' : (key === 'administracion' || key === 'vendedores' ? '<div class="admin-loading">Cargando información de SQLite…</div>' : moduleView(key, item)))));
  if (key === 'comercial') renderCommercialSettings(page);
  if (key === 'menu') renderMenu(page);
  if (key === 'configuracion') bindConfiguration();
  if (key === 'red') bindSellerSettings();
  document.querySelectorAll('.nav-link[data-route]').forEach(link => link.classList.toggle('active', link.dataset.route === key));
  sidebar.classList.remove('open');
  window.dispatchEvent(new CustomEvent('app:route-rendered', { detail: { key } }));
}
window.addEventListener('hashchange', render);
document.getElementById('themeToggle').addEventListener('click', () => {
  document.body.classList.toggle('dark');
  const dark = document.body.classList.contains('dark');
  localStorage.setItem('mesa-theme', dark ? 'dark' : 'light');
  document.getElementById('themeToggle').textContent = dark ? '☾' : '☼';
});
document.getElementById('menuToggle').addEventListener('click', () => sidebar.classList.toggle('open'));
if (localStorage.getItem('mesa-theme') === 'dark') { document.body.classList.add('dark'); document.getElementById('themeToggle').textContent = '☾'; }
const now = new Date();
document.getElementById('today').textContent = new Intl.DateTimeFormat('es', { weekday: 'short', day: 'numeric', month: 'short' }).format(now);

function showLicenseGate(requestCode, errorMessage = '') {
  const style = document.createElement('style');
  style.textContent = `
    #menuCraftLicenseGate{position:fixed;inset:0;z-index:999999;background:#f3f6f4;display:grid;place-items:center;padding:22px;font-family:Inter,system-ui,sans-serif;color:#1c3028}
    #menuCraftLicenseGate .license-card{width:min(560px,100%);background:#fff;border:1px solid #e0e9e3;border-radius:22px;padding:30px;box-shadow:0 24px 70px #183b2a18}
    #menuCraftLicenseGate .license-brand{font-size:12px;letter-spacing:.16em;font-weight:800;color:#648071}
    #menuCraftLicenseGate h1{font-size:27px;line-height:1.2;margin:12px 0 8px;color:#193c2d}
    #menuCraftLicenseGate p{font-size:14px;line-height:1.65;color:#63736a}
    #menuCraftLicenseGate textarea{width:100%;min-height:104px;resize:vertical;border:1px solid #dce7df;border-radius:10px;padding:12px;font:12px ui-monospace,monospace;color:#34483d;background:#f8faf8;overflow-wrap:anywhere}
    #menuCraftLicenseGate input[type=file]{width:100%;padding:12px;border:1px dashed #b9cbbf;border-radius:10px;background:#f8faf8;font-size:13px}
    #menuCraftLicenseGate button{border:0;border-radius:10px;padding:12px 16px;font-weight:750;cursor:pointer}
    #menuCraftLicenseGate .license-primary{background:#1f674b;color:white;width:100%;margin-top:12px}
    #menuCraftLicenseGate .license-secondary{background:#eaf2ed;color:#24543e;margin:8px 0 18px}
    #menuCraftLicenseGate .license-error{color:#a33c32;font-size:12px;min-height:18px;margin-top:8px}
    #menuCraftLicenseGate .license-step{font-size:11px;font-weight:800;letter-spacing:.08em;color:#779083;margin:18px 0 7px}
    @media(max-width:480px){#menuCraftLicenseGate .license-card{padding:22px}#menuCraftLicenseGate h1{font-size:23px}}
  `;
  document.head.appendChild(style);
  document.querySelector('.app-shell')?.setAttribute('inert', '');
  const gate = document.createElement('div');
  gate.id = 'menuCraftLicenseGate';
  gate.innerHTML = `
    <section class="license-card">
      <div class="license-brand">MENUCRAFT · ACTIVACIÓN</div>
      <h1>Activa tu licencia</h1>
      <p>Esta instalación necesita una licencia autorizada para esta computadora. La activación es offline y no requiere conexión a Internet.</p>
      <div class="license-step">1 · ENVÍA ESTE CÓDIGO A MENUCRAFT</div>
      <textarea id="licenseRequestCode" readonly></textarea>
      <button class="license-secondary" id="copyLicenseRequest" type="button">Copiar código de solicitud</button>
      <div class="license-step">2 · CARGA EL ARCHIVO DE LICENCIA</div>
      <input id="licenseFileInput" type="file" accept=".license,.json,application/json">
      <div class="license-error" id="licenseGateMessage"></div>
      <button class="license-primary" id="activateLicenseButton" type="button">Activar MenuCraft</button>
      <p style="font-size:11px;margin:15px 0 0">La licencia queda vinculada a este equipo. Tus datos contables no se borran si una suscripción vence.</p>
    </section>`;
  document.body.appendChild(gate);
  gate.querySelector('#licenseRequestCode').value = requestCode || 'No se pudo generar el código. Reinicia la aplicación.';
  gate.querySelector('#licenseGateMessage').textContent = errorMessage;
  gate.querySelector('#copyLicenseRequest').addEventListener('click', async () => {
    const area = gate.querySelector('#licenseRequestCode');
    try { await navigator.clipboard.writeText(area.value); }
    catch (_) { area.focus(); area.select(); document.execCommand('copy'); }
    gate.querySelector('#copyLicenseRequest').textContent = 'Código copiado';
  });
  gate.querySelector('#activateLicenseButton').addEventListener('click', async () => {
    const input = gate.querySelector('#licenseFileInput'), message = gate.querySelector('#licenseGateMessage');
    const file = input.files?.[0];
    if (!file) { message.textContent = 'Selecciona el archivo .license que te entregamos.'; return; }
    const button = gate.querySelector('#activateLicenseButton');
    button.disabled = true; button.textContent = 'Verificando licencia…'; message.textContent = '';
    try {
      const contents = await file.text();
      await invoke('activate_license', { licenseJson: contents });
      message.textContent = 'Licencia guardada y verificada. Cierra MenuCraft y vuelve a abrirlo para completar la activación.';
    } catch (error) {
      message.textContent = String(error?.message || error);
      button.disabled = false; button.textContent = 'Activar MenuCraft';
    }
  });
}
async function bootMenuCraft() {
  if (window.__TAURI_INTERNALS__) {
    try {
      const status = await invoke('get_license_status');
      if (!status.activated) {
        let requestCode = '';
        try { requestCode = await invoke('get_license_request'); } catch (error) { console.error(error); }
        showLicenseGate(requestCode, status.reason || '');
        return;
      }
    } catch (error) {
      showLicenseGate('', 'No se pudo comprobar la licencia: ' + String(error));
      return;
    }
  }
  try {
    const result = await initializeDatabase();
    if (result.available) {
      if (result.profile) applyRestaurantName(result.profile.business_name);
      await firstLaunchSetup(result);
    } else applyBusinessMode('BOTH');
    menuCraftLicenseReady = true;
    render();
    const databaseStatus = document.getElementById('databaseStatus');
    if (databaseStatus) databaseStatus.textContent = result.available ? 'SQLite local conectada · CUP' : 'SQLite se activa en la aplicación de escritorio';
  } catch (error) {
    console.error('No se pudo inicializar la base de datos local:', error);
    menuCraftLicenseReady = true;
    applyBusinessMode('BOTH');
    render();
    const databaseStatus = document.getElementById('databaseStatus');
    if (databaseStatus) databaseStatus.textContent = 'No se pudo abrir la base de datos local';
  }
}
bootMenuCraft();

// El shell Tauri usa recursos locales y SQLite; evita cachés de Service Worker
// en escritorio para no servir una interfaz antigua en aperturas posteriores.
if ('serviceWorker' in navigator) {
  if (window.__TAURI_INTERNALS__) {
    navigator.serviceWorker.getRegistrations()
      .then(registrations => Promise.all(registrations.map(registration => registration.unregister())))
      .catch(error => console.warn('No se pudieron limpiar los Service Workers:', error));
    if ('caches' in window) {
      caches.keys()
        .then(keys => Promise.all(keys.filter(key => key.startsWith('mesa-shell-')).map(key => caches.delete(key))))
        .catch(error => console.warn('No se pudo limpiar la caché local:', error));
    }
  } else if (location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  }
}