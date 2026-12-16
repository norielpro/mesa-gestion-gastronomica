# Contabilidad MenuCraft

Aplicación de contabilidad y gestión para restaurantes y cafeterías, construida para trabajar localmente en Cuba.

**Hecho por Noriel Morales.**

**Configuración:** interfaz en español, país Cuba, moneda única CUP, zona horaria `America/Havana` y almacenamiento SQLite local. Todos los importes se guardan como enteros en centavos de CUP. No requiere Internet durante la operación normal.

## Módulos incluidos — versión 0.9.8
- **Etapa 1:** arquitectura inicial, navegación y diseño adaptable.
- **Etapa 2:** esquema SQLite, reglas financieras, inventario y auditoría.
- **Etapa 3:** ventas con detalle, descuentos, cobros, historial y comprobantes.
- **Etapa 4:** Caja y Banco, saldos, entradas, salidas e historial.
- **Etapa 5:** gastos por categoría y salidas automáticas de Caja/Banco.
- **Etapa 6:** inventario de mercancía e insumos, movimientos, Kardex, stock mínimo, costo promedio y consumo automático por ventas o producción.
- **Etapa 7:** recetas y producción por lotes, con descuento automático de materias primas y entrada de platos elaborados al inventario.
- **Etapa 7:** útiles, existencias, compras, consumos y Kardex con bloqueo de saldo negativo.
- **Etapa 8:** patrimonio fijo, categorías, estado, ubicación y depreciación lineal estimada.
- **Etapa 9:** estado de resultados por período: ingresos, costo de ventas, utilidad bruta, gastos operativos y utilidad neta.
- **Etapa 10:** balance general estimado, con Caja, Banco, inventario, útiles, activos fijos y obligaciones pendientes.
- **Etapa 11:** reportes por período, exportación compatible con Excel e impresión/guardado como PDF.
- **Etapa 12:** configuración del negocio, diagnóstico de integridad SQLite, respaldo y restauración JSON, diagnóstico de SQLite y optimización del shell offline.

## Modalidades del negocio
- **Solo ventas:** productos para reventa, existencias y cobros; no activa insumos ni recetas.
- **Insumos y elaboración:** materias primas, recetas, producción y existencias de alimentos elaborados.
- **Ventas e insumos:** combina los dos flujos. La modalidad se selecciona en el primer inicio y puede cambiarse desde Configuración sin borrar registros.

## Unidades y producción
- Las compras pueden registrarse en libras y las recetas consumir ingredientes en gramos.
- Ejemplo: 100 lb de arroz equivalen a 45 359,237 g.
- Las recetas definen el rendimiento de cada lote y las cantidades de ingredientes. Al registrar producción, SQLite descuenta los insumos y agrega las porciones elaboradas. Si falta un ingrediente, se revierte el lote completo.
- Para usar gramos como unidad base de un insumo, selecciona `g`; las compras pueden introducirse en `lb`.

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
