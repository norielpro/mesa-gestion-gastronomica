import { invoke } from '@tauri-apps/api/core';
import { initializeDatabase } from './src/database.js';
import QRCode from 'qrcode';

const routes = {
  dashboard: { title: 'Resumen', eyebrow: 'VISTA GENERAL', heading: 'Resumen general', description: 'Una visión clara del movimiento de tu negocio.', phase: 1 },
  ventas: { title: 'Ventas', heading: 'Ventas', description: 'Registro y seguimiento de las ventas del restaurante.', phase: 3, icon: '↗' },
  caja: { title: 'Caja y banco', heading: 'Caja y banco', description: 'Control de saldos, entradas, salidas y movimientos.', phase: 4, icon: '▣' },
  gastos: { title: 'Gastos', heading: 'Gastos', description: 'Clasificación y control de los gastos del negocio.', phase: 5, icon: '↘' },
  inventario: { title: 'Inventario', heading: 'Inventario e insumos', description: 'Existencias, costos, movimientos y niveles mínimos.', phase: 6, icon: '▤' },
  utiles: { title: 'Útiles', heading: 'Útiles', description: 'Herramientas, materiales y equipamiento menor.', phase: 7, icon: '⌑' },
  patrimonio: { title: 'Patrimonio', heading: 'Patrimonio', description: 'Registro y valoración de los activos del negocio.', phase: 8, icon: '▧' },
  resultados: { title: 'Estado de resultados', heading: 'Estado de resultados', description: 'Ingresos, costos, gastos y utilidad del período.', phase: 9, icon: '◷' },
  balance: { title: 'Balance general', heading: 'Balance general', description: 'Activos, pasivos y patrimonio neto.', phase: 10, icon: '▥' },
  reportes: { title: 'Reportes', heading: 'Reportes', description: 'Informes diarios, semanales, mensuales y anuales.', phase: 11, icon: '▧' },
  configuracion: { title: 'Vendedores y Wi-Fi', heading: 'Vendedores y conexión Wi-Fi', description: 'Configura los accesos de cada vendedor y conecta sus teléfonos a la computadora principal.', phase: 5, icon: '📶' }
};
const page = document.getElementById('pageContent');
const crumb = document.getElementById('crumb');
const sidebar = document.getElementById('sidebar');

function dashboardView() {
  return `
    <div class="page-heading"><div><div class="eyebrow">${routes.dashboard.eyebrow}</div><h1>${routes.dashboard.heading}</h1><p>${routes.dashboard.description}</p></div><button class="primary-btn" type="button" disabled title="Disponible en la etapa 3">＋ Registrar venta <span>↗</span></button></div>
    <div class="overview-grid">
      <article class="metric-card"><div class="metric-top"><span>Ventas de hoy</span><span class="metric-icon">↗</span></div><div class="metric-value">—</div><div class="metric-note">Se habilitará en la etapa 3</div></article>
      <article class="metric-card"><div class="metric-top"><span>Saldo en caja</span><span class="metric-icon">▣</span></div><div class="metric-value">—</div><div class="metric-note">Se habilitará en la etapa 4</div></article>
      <article class="metric-card"><div class="metric-top"><span>Saldo en banco</span><span class="metric-icon">▤</span></div><div class="metric-value">—</div><div class="metric-note">Se habilitará en la etapa 4</div></article>
      <article class="metric-card"><div class="metric-top"><span>Gastos del período</span><span class="metric-icon">↘</span></div><div class="metric-value">—</div><div class="metric-note">Consulta el módulo de gastos</div></article>
    </div>
    <div class="dashboard-grid">
      <section class="panel"><div class="panel-head"><div><h2>Movimiento del negocio</h2><div class="panel-sub">Resumen de actividad</div></div><span class="phase-tag">Próximamente</span></div><div class="empty-chart"><div class="chart-placeholder"><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span></div><small>El gráfico estará disponible cuando se registren ventas.</small></div></section>
      <section class="panel"><div class="panel-head"><div><h2>Actividad reciente</h2><div class="panel-sub">Últimos movimientos registrados</div></div></div><div class="activity-empty"><div><div class="activity-icon">◷</div><strong>Todo está tranquilo por aquí</strong><br>Cuando registres operaciones, aparecerán en esta sección.</div></div></section>
    </div>
    <section class="welcome-card"><div><h3>Tu espacio de trabajo está preparado</h3><p>La base local está preparada en CUP. Iremos activando cada módulo por etapas, conservando la trazabilidad de las operaciones.</p></div><span class="welcome-badge">● <span id="databaseStatus">SQLite local: verificando…</span></span></section>`;
}
function configurationView() {
  return `
    <div class="page-heading"><div><div class="eyebrow">ADMINISTRACIÓN LOCAL</div><h1>Vendedores y conexión Wi-Fi</h1><p>Consulta la IP, comparte el acceso y administra los vendedores desde esta pantalla.</p></div></div>
    <section class="panel" style="margin-bottom:18px">
      <div class="panel-head"><div><h2>Servidor de la red local</h2><div class="panel-sub">La computadora debe permanecer encendida y MenuCraft abierto.</div></div><span class="phase-tag">LAN</span></div>
      <div id="lanServerStatus" class="seller-admin-note">Consultando servidor…</div>
    </section>
    <section class="panel" style="margin-bottom:18px"><div class="panel-head"><div><h2>Cómo conectar los teléfonos</h2><div class="panel-sub">No tienes que escribir una dirección IP ni configurar un router dentro de MenuCraft.</div></div></div><ol class="lan-steps"><li>Conecta la computadora y todos los teléfonos a la misma red Wi-Fi del establecimiento.</li><li>Mantén MenuCraft abierto en la computadora principal.</li><li>Comparte el enlace que aparece arriba con cada vendedor. Debe abrirlo en el navegador del teléfono.</li><li>Si Windows pregunta por el firewall, permite MenuCraft únicamente en redes privadas.</li></ol><p class="panel-sub">La dirección se detecta automáticamente. Si cambia la red Wi-Fi o la IP de la computadora, vuelve a esta pantalla y comparte el enlace actualizado. No uses redes de invitados ni Wi-Fi públicas.</p></section>
    <div class="dashboard-grid config-grid">
      <section class="panel">
        <div class="panel-head"><div><h2>Crear vendedor</h2><div class="panel-sub">Cada persona tendrá su propio usuario y contraseña.</div></div></div>
        <form id="sellerForm">
          <label class="field"><span>Nombre completo</span><input name="full_name" required minlength="2" maxlength="80" autocomplete="name"></label>
          <label class="field"><span>Nombre de usuario</span><input name="username" required minlength="3" maxlength="32" pattern="[A-Za-z0-9._-]+" autocomplete="off"></label>
          <label class="field"><span>Contraseña inicial</span><input name="password" type="password" required minlength="8" maxlength="72" autocomplete="new-password"></label>
          <button class="primary-btn" type="submit" id="createSellerButton">＋ Crear acceso</button>
          <div id="sellerAdminMessage" role="status" class="seller-admin-note"></div>
        </form>
      </section>
      <section class="panel">
        <div class="panel-head"><div><h2>Vendedores registrados</h2><div class="panel-sub">Activa, desactiva o restablece sus contraseñas.</div></div><button class="secondary-btn" id="reloadSellers" type="button">↻</button></div>
        <div id="sellerList" class="seller-list">Cargando vendedores…</div>
      </section>
    </div>
    <section class="panel" style="margin-top:18px"><h2>Seguridad de la red</h2><p class="panel-sub">Usa una Wi-Fi privada protegida con contraseña. No conectes esta función a una red pública o de invitados, no abras el puerto 8765 en el router y permite el acceso solo en redes privadas de Windows. Las sesiones vencen a las 12 horas y se invalidan al desactivar o cambiar la contraseña de un vendedor.</p></section>
    <style>
      .seller-admin-note{font-size:12px;color:#64736a;line-height:1.55;margin-top:10px;overflow-wrap:anywhere}
      .lan-steps{padding-left:22px;color:var(--text,#34443b);font-size:13px;line-height:1.8}.lan-steps li{padding-left:4px;margin:5px 0}#copySellerPhoneUrl{margin-top:10px}
      .seller-list{display:grid;gap:10px}.seller-row{border:1px solid var(--border,#e3eae5);border-radius:12px;padding:12px;display:grid;grid-template-columns:minmax(0,1fr) 156px auto;align-items:center;gap:12px;min-width:0}.seller-row>div:first-child{min-width:0;overflow-wrap:anywhere}.seller-qr-wrap{display:grid;justify-items:center;gap:5px}.seller-qr{display:block;width:156px;height:156px;max-width:100%;border:1px solid #e3eae5;border-radius:8px}.seller-qr-wrap small{font-size:10px;color:#7b8981;text-align:center;max-width:160px}.config-grid{grid-template-columns:repeat(2,minmax(0,1fr));align-items:start}.config-grid>.panel{min-width:0}.config-grid .seller-actions{grid-column:1/-1}@media(max-width:900px){.config-grid{grid-template-columns:1fr}.seller-row{grid-template-columns:minmax(0,1fr) 140px}.seller-qr{width:140px;height:140px}.seller-actions{grid-column:1/-1}}@media(max-width:520px){.seller-row{grid-template-columns:1fr}.seller-qr-wrap{justify-items:start}.seller-actions{grid-column:auto}}
      .seller-row strong{font-size:13px}.seller-row small{font-size:11px;color:#7b8981}.seller-actions{display:flex;gap:7px;flex-wrap:wrap}
      .seller-actions button{border:1px solid #dce6df;background:#f7faf8;color:#315c48;border-radius:8px;padding:8px 10px;font-size:11px}
      .seller-actions button.danger{color:#9b4038;border-color:#ecd9d6;background:#fffafa}
      .field{display:grid;gap:6px;margin:12px 0}.field span{font-size:12px;font-weight:650;color:#526259}.field input{width:100%;padding:12px;border:1px solid #dfe7e1;border-radius:10px;font:inherit}
      @media(max-width:720px){.config-grid{grid-template-columns:1fr}}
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
function render() {
  const key = (location.hash.replace(/^#\/?/, '') || 'dashboard').split('/')[0];
  const item = routes[key] || routes.dashboard;
  crumb.textContent = item.title;
  page.innerHTML = key === 'dashboard' || !routes[key] ? dashboardView() : (key === 'configuracion' ? configurationView() : moduleView(key, item));
  if (key === 'configuracion') bindSellerSettings();
  document.querySelectorAll('.nav-link[data-route]').forEach(link => link.classList.toggle('active', link.dataset.route === key));
  sidebar.classList.remove('open');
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
render();
const databaseStatus = document.getElementById('databaseStatus');
initializeDatabase().then(result => {
  if (!databaseStatus) return;
  databaseStatus.textContent = result.available
    ? 'SQLite local conectada · CUP'
    : 'SQLite se activa en la aplicación de escritorio';
}).catch(error => {
  console.error('No se pudo inicializar la base de datos local:', error);
  if (databaseStatus) databaseStatus.textContent = 'No se pudo abrir la base de datos local';
});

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