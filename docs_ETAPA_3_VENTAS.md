# MESA · Etapa 3 — Ventas

## Funcionalidad
- Registro de uno o varios productos/servicios por venta, cantidades decimales y precios en CUP.
- Descuento general, subtotal y total calculados en la interfaz.
- Cobro en efectivo (Caja) o por transferencia, pago móvil, tarjeta y otros medios bancarios (Banco).
- Cobro total o parcial, historial de operaciones y comprobante con detalle.
- Numeración diaria automática con formato `VTA-AAAAMMDD-0001`.
- Resumen de ventas del día.

## Reglas
- Los importes se guardan como enteros en centavos de CUP.
- El pago se registra en `sale_payments`; los triggers existentes crean la entrada `SALE / IN` en `financial_movements`.
- Los triggers de la etapa 2 validan la cuenta de Caja/Banco, evitan cobros superiores al total y auditan la operación.
- Si falla la escritura durante el registro, la venta se marca como cancelada; no se eliminan registros.

## Alcance pendiente
Los nombres y precios se introducen manualmente. El catálogo de productos y el descuento automático de existencias se implementarán en la etapa 6 (Inventario). La aplicación de escritorio Tauri es necesaria para acceder a SQLite; la vista web muestra un aviso y no guarda ventas en el navegador.
