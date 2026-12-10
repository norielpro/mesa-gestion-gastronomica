# Etapa 2 — Base de datos SQLite de Mesa

## Configuración fija para Cuba
- País: Cuba (`CU`).
- Idioma: español (`es`).
- Zona horaria inicial: `America/Havana`.
- Moneda única: peso cubano (`CUP`). No se registran USD, EUR ni tasas de cambio.
- Todos los importes se guardan como **INTEGER en centavos de CUP**. Ejemplo: 125 CUP se almacena como `12500`.
- Fechas en ISO 8601; presentación `DD/MM/YYYY`.
- SQLite vive localmente en el perfil de la aplicación Tauri. No requiere servidor ni conexión a Internet para operar.

## Esquema incluido
La migración se compone de cuatro archivos SQL concatenados en orden por Tauri: `001_part1.sql` a `001_part4.sql`. En conjunto crean 25 tablas, índices, restricciones y disparadores.

| Área | Tablas principales |
|---|---|
| Configuración y acceso | `business_profile`, `app_settings`, `users` |
| Terceros | `suppliers`, `customers` |
| Unidades e inventario | `units_of_measure`, `inventory_categories`, `inventory_items`, `inventory_movements` |
| Finanzas | `financial_accounts`, `financial_movements`, `financial_transfers` |
| Contabilidad | `accounting_accounts`, `expense_categories` |
| Ventas | `sales`, `sale_items`, `sale_payments` |
| Gastos | `expenses` |
| Compras | `purchase_documents`, `purchase_items` |
| Útiles y patrimonio | `useful_items`, `asset_categories`, `fixed_assets` |
| Control | `audit_log` |

## Reglas protegidas por SQLite
1. Caja y banco son cuentas diferentes. Los cobros en efectivo solo entran en una cuenta `CASH`; transferencias, tarjetas y pagos bancarios solo entran en una cuenta `BANK`.
2. Cada pago confirmado crea automáticamente una entrada en la cuenta correspondiente.
3. Cada gasto confirmado crea automáticamente una salida de Caja o Banco.
4. Las transferencias crean una salida en origen y una entrada en destino.
5. No se permite saldo financiero negativo sin autorización de un usuario activo con rol de administrador o encargado.
6. No se permite existencia negativa de inventario sin autorización de administrador o encargado.
7. Los pagos acumulados de una venta no pueden superar el total de esa venta.
8. Pagos y gastos no se borran físicamente: deben anularse para conservar el historial.
9. Se registran eventos de auditoría para operaciones financieras y cambios relevantes de datos maestros.
10. Las relaciones usan claves foráneas y restricciones de borrado para preservar el historial.

## Inicialización
Tauri registra la migración versión 1 y precarga `sqlite:mesa.db`. Al abrir la aplicación, el plugin SQL aplica la migración. Se crean dos cuentas sin dinero: `Caja principal` y `Banco principal`, ambas con saldo inicial cero; no representan dinero real ni movimientos de apertura.

La interfaz abre la conexión mediante `src/database.js` y verifica que la moneda sea CUP. En navegador web normal se muestra que SQLite se activa en la versión de escritorio Tauri.

## Verificaciones realizadas
- Creación de las 25 tablas y disparadores.
- Configuración CU / CUP / español.
- Cuentas de Caja y Banco con saldo cero.
- Entrada automática al registrar un cobro en efectivo.
- Salida automática al registrar un gasto.
- Rechazo de gastos que dejarían Caja o Banco en negativo.
- Rechazo de pagos bancarios dirigidos a Caja.
- Rechazo de cobros que superan el total de la venta.
- Rechazo de salidas de inventario superiores a las existencias.
- Comprobación de claves foráneas.

## Alcance y siguiente etapa
Esta etapa deja creada la estructura persistente y sus reglas de integridad. No activa todavía las pantallas operativas para registrar ventas, cobros, gastos o compras; esas interfaces se implementarán en sus etapas correspondientes. La Etapa 3 utilizará `sales`, `sale_items` y `sale_payments`.