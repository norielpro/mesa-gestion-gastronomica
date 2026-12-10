# Mesa — Gestión gastronómica

Sistema de gestión para restaurantes y cafeterías, construido por etapas para trabajar localmente en Cuba.

**Configuración del proyecto:** interfaz en español, país Cuba, moneda única CUP y almacenamiento local SQLite. No utiliza conversión de divisas ni requiere conexión a Internet durante la operación normal.

## Estado
- Etapa 1: arquitectura inicial, navegación y diseño adaptable.
- Etapa 2: esquema SQLite, migración inicial, reglas financieras, inventario y auditoría.
- Etapa 3: ventas con detalle, descuentos, cobros en CUP, historial y comprobantes.
- Etapa 4: Caja y Banco con saldos, entradas, salidas, historial y transferencias.
- Etapa 5: registro de gastos por categoría, salidas automáticas de Caja/Banco, filtros, resumen por período y anulación con trazabilidad.
- Etapa 6: catálogo de insumos, movimientos de inventario, Kardex, alertas de stock mínimo, valoración por costo promedio y descuento automático al completar ventas.
- Etapas 7–12: pendientes de implementación.

## Requisitos
- Node.js LTS y npm.
- Rust estable y las dependencias de compilación de Tauri para Windows.
- WebView2 Runtime en Windows.
- La primera instalación necesita descargar dependencias npm; después de instaladas, la aplicación y sus datos funcionan localmente sin conexión.

## Instalar y ejecutar
```bash
npm install
npm run tauri:dev
```
Para generar instaladores de Windows:
```bash
npm run tauri:build
```
Para revisar la interfaz web sin Tauri:
```bash
npm run dev
```
En navegador normal se muestra la interfaz, pero SQLite solo se conecta dentro de la aplicación de escritorio Tauri.

## Base de datos
- Archivo local: `sqlite:mesa.db` dentro del directorio de datos de la aplicación.
- Migraciones: `src-tauri/migrations/`.
- Conexión frontend: `src/database.js`.
- Esquema y reglas: `docs_ETAPA_2_BASE_DE_DATOS.md`.
- Ventas: `src/sales.js`, `src/sales-ui.js` y `docs_ETAPA_3_VENTAS.md`.
- Caja y Banco: `src/accounts.js`, `src/accounts-ui.js` y `docs_ETAPA_4_CAJA_BANCO.md`.
- Gastos: `src/expenses.js`, `src/expenses-ui.js`, `expenses.css` y `docs_ETAPA_5_GASTOS.md`.
- Inventario: `src/inventory.js`, `src/inventory-ui.js`, `inventory.css`, migración `src-tauri/migrations/002_inventory.sql` y `docs_ETAPA_6_INVENTARIO.md`.
- Todos los importes: enteros en centavos de CUP, no números decimales flotantes.

## Estructura
```text
restaurante-offline/
├── index.html
├── styles.css
├── app.js
├── src/database.js
├── vite.config.js
├── package.json
├── manifest.webmanifest
├── public/{manifest.webmanifest,sw.js}
├── docs_ETAPA_2_BASE_DE_DATOS.md
└── src-tauri/
    ├── Cargo.toml
    ├── build.rs
    ├── tauri.conf.json
    ├── capabilities/default.json
    ├── migrations/001_initial.sql
    └── src/{lib.rs,main.rs}
```

## Principios contables establecidos
- Ventas en efectivo → Caja.
- Ventas por transferencia, tarjeta o pago bancario → Banco.
- Gastos → salida de la cuenta de Caja o Banco seleccionada.
- Transferencias → salida de origen y entrada de destino.
- No se permite saldo negativo sin autorización de administrador o encargado.
- Los movimientos y anulaciones conservan trazabilidad en la auditoría.