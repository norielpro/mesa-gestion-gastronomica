# MESA — Etapa 6: Insumos e inventario

## Funciones
- Catálogo de insumos con código/SKU, nombre, categoría, unidad de medida, tipo, descripción y precio de venta.
- Unidades precargadas: unidad, kilogramo, gramo, litro, mililitro, paquete, caja y botella.
- Alta de insumos con existencia inicial y costo unitario inicial.
- Entradas por compras, ajustes de entrada y devoluciones.
- Salidas por ajustes, mermas/pérdidas y consumo/producción.
- Validación de cantidades según los decimales permitidos por cada unidad.
- Kardex cronológico con fecha, tipo, cantidad de entrada/salida, costo unitario y observaciones.
- Avisos de stock bajo y de insumos agotados.
- Cálculo de existencias desde saldo inicial más movimientos.
- Costo promedio ponderado móvil al registrar entradas.
- Valor total del inventario calculado como existencias por costo promedio.
- Vinculación opcional de productos del catálogo con las líneas de venta.

## Integración con ventas
Al completar una venta, SQLite genera automáticamente una salida de inventario para cada línea vinculada a un insumo. Las líneas manuales y los servicios siguen funcionando sin afectar inventario. Si no hay existencias suficientes, el trigger rechaza la finalización de la venta y no registra una salida parcial.

## Controles
- Datos almacenados en SQLite local.
- Moneda CUP; costos y precios se guardan como centavos enteros.
- Cantidades se almacenan como valores numéricos y respetan la precisión de la unidad.
- No se permite inventario negativo en los movimientos ordinarios.
- Los movimientos se conservan en el Kardex y no se eliminan.
- La migración 2 añade el costo promedio ponderado y la salida automática por venta sin sustituir la migración inicial.

## Archivos
- `src/inventory.js`: catálogo, cálculos, movimientos y Kardex.
- `src/inventory-ui.js`: interfaz de inventario.
- `inventory.css`: estilos responsive.
- `src-tauri/migrations/002_inventory.sql`: reglas de costo promedio y consumo automático por ventas.
- `src/sales.js` y `src/sales-ui.js`: selección opcional de insumos al vender.
- `src-tauri/src/lib.rs`: registro de migración versionada 2.

## Uso
1. En **Inventario**, crea cada insumo, selecciona unidad y categoría.
2. Si ya tienes existencias, introduce cantidad y costo unitario inicial.
3. Registra entradas y salidas posteriores desde **Movimiento**.
4. Revisa el estado de stock y el valor total del inventario.
5. Consulta el Kardex por insumo para ver su historial.
6. En **Ventas**, selecciona un insumo del catálogo cuando corresponda. Al completar la venta se descuentan las unidades vendidas automáticamente.
