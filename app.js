import { initializeDatabase } from './src/database.js';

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
  configuracion: { title: 'Configuración', heading: 'Configuración', description: 'Preferencias generales y opciones del sistema.', phase: 12, icon: '⚙' }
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
function moduleView(key, item) {
  return `<div class="page-heading"><div><div class="eyebrow">MÓDULO DEL SISTEMA</div><h1>${item.heading}</h1><p>${item.description}</p></div></div><section class="panel module-placeholder"><div><div class="module-icon">${item.icon}</div><h2>Este módulo aún no está activado</h2><p>Estamos construyendo el sistema por etapas. Esta sección se implementará en la etapa ${item.phase}, respetando la arquitectura y las reglas contables definidas para el proyecto.</p><span class="phase-tag">Planificado · Etapa ${item.phase} de 12</span></div></section>`;
}
function render() {
  const key = (location.hash.replace(/^#\/?/, '') || 'dashboard').split('/')[0];
  const item = routes[key] || routes.dashboard;
  crumb.textContent = item.title;
  page.innerHTML = key === 'dashboard' || !routes[key] ? dashboardView() : moduleView(key, item);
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