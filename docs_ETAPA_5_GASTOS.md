# MESA — Etapa 5: Gastos

## Funciones implementadas
- Registro de gastos con categoría, cuenta de pago, descripción, importe en CUP, fecha y comprobante/referencia opcional.
- Categorías iniciales: Insumos, Útiles, Mantenimiento, Transporte, Servicios y Otros.
- Selección de cualquier cuenta activa de Caja o Banco.
- Al guardar un gasto contabilizado, el trigger SQLite crea automáticamente una salida financiera enlazada al gasto.
- Resumen del período: total, cantidad, promedio y distribución por categoría.
- Historial con filtros por fecha, categoría, cuenta y estado.
- Anulación de gastos contabilizados. La operación conserva el registro y la auditoría, y el trigger revierte el movimiento financiero asociado.
- Los gastos anulados permanecen visibles en el historial y no se incluyen en los totales contabilizados.

## Controles contables
- Moneda única CUP; importes persistidos como centavos enteros.
- No se permite registrar un gasto que deje Caja o Banco con saldo negativo. La operación se rechaza dentro de SQLite y no queda un gasto parcial.
- No se permite borrar gastos; se anulan para conservar la trazabilidad.
- Las salidas financieras se generan desde los triggers existentes de la base de datos.
- El módulo funciona con SQLite local en la aplicación Tauri, sin conexión durante la operación normal.

## Archivos
- `src/expenses.js`: categorías, registro, consulta, resumen y anulación.
- `src/expenses-ui.js`: interfaz de gastos, filtros e historial.
- `expenses.css`: estilos adaptables.
- `src-tauri/migrations/001_part3.sql` y `001_part4.sql`: tabla, reglas y triggers existentes utilizados por el módulo.

## Uso
1. Abrir **Gastos** en el menú.
2. Pulsar **Registrar gasto**.
3. Elegir categoría y cuenta de Caja o Banco.
4. Introducir descripción, importe y fecha; añadir referencia si existe.
5. Guardar. El saldo de la cuenta se actualiza automáticamente.
6. Para revertir un registro, usar **Anular** en el historial. No se elimina el registro original.
