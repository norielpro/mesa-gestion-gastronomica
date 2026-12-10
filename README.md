# Contabilidad MenuCraft

Aplicación de contabilidad y gestión para restaurantes y cafeterías, construida para trabajar localmente en Cuba.

**Hecho por Noriel Morales.**

**Configuración:** interfaz en español, país Cuba, moneda única CUP, zona horaria `America/Havana` y almacenamiento SQLite local. Todos los importes se guardan como enteros en centavos de CUP. No requiere Internet durante la operación normal.

## Módulos incluidos — versión 0.7.2
- **Etapa 1:** arquitectura inicial, navegación y diseño adaptable.
- **Etapa 2:** esquema SQLite, reglas financieras, inventario y auditoría.
- **Etapa 3:** ventas con detalle, descuentos, cobros, historial y comprobantes.
- **Etapa 4:** Caja y Banco, saldos, entradas, salidas e historial.
- **Etapa 5:** gastos por categoría y salidas automáticas de Caja/Banco.
- **Etapa 6:** catálogo de insumos, movimientos, Kardex, stock mínimo, costo promedio y descuento automático por ventas.
- **Etapa 7:** útiles, existencias, compras, consumos y Kardex con bloqueo de saldo negativo.
- **Etapa 8:** patrimonio fijo, categorías, estado, ubicación y depreciación lineal estimada.
- **Etapa 9:** estado de resultados por período: ingresos, costo de ventas, utilidad bruta, gastos operativos y utilidad neta.
- **Etapa 10:** balance general estimado, con Caja, Banco, inventario, útiles, activos fijos y obligaciones pendientes.
- **Etapa 11:** reportes por período, exportación compatible con Excel e impresión/guardado como PDF.
- **Etapa 12:** configuración del negocio, diagnóstico de integridad SQLite, respaldo y restauración JSON, diagnóstico de SQLite y optimización del shell offline.

## Requisitos
- Node.js LTS y npm.
- Rust estable y dependencias de compilación de Tauri para Windows.
- WebView2 Runtime en Windows.

## Desarrollo
```bash
npm install
npm run tauri:dev
```
Interfaz web:
```bash
npm run dev
```
La interfaz en navegador no conecta a SQLite; la persistencia funciona dentro de la aplicación Tauri.

## Validación de base de datos
```bash
python scripts/validate-db.py
```
El script crea una base SQLite temporal, aplica las migraciones y verifica el Kardex de útiles, la protección contra existencias negativas, los pagos de obligaciones y la integridad de SQLite.

## Instaladores Windows
El workflow de GitHub Actions genera instaladores NSIS (`.exe`) y MSI (`.msi`) al actualizar `main`. Descarga la versión publicada en la sección Releases del repositorio.

## Datos y contabilidad
- Archivo SQLite local: `sqlite:mesa.db` en el directorio de datos de la aplicación.
- Se conserva el identificador interno de aplicación y el nombre de la base de datos para mantener los datos locales de instalaciones anteriores.
- Migraciones: `src-tauri/migrations/`.
- Ventas en efectivo → Caja; cobros bancarios → Banco.
- Gastos y pagos de obligaciones → salida de la cuenta seleccionada.
- Transferencias → salida en origen y entrada en destino.
- Los movimientos de Caja, Banco, inventario y útiles conservan trazabilidad.
- No se permite saldo negativo en Caja, Banco, inventario ni útiles.
- El estado de resultados excluye la categoría de gastos "Insumos" de los gastos operativos, pues el costo de los insumos consumidos ya se refleja en el costo de ventas. Así se evita duplicarlo.
- El balance es una vista operativa estimada; no sustituye estados financieros certificados ni contempla todos los ajustes contables de cierre.
