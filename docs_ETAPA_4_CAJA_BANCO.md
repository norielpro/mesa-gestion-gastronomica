# MESA — Etapa 4: Caja y Banco

## Funciones implementadas
- Saldos actuales calculados desde el saldo inicial y todos los movimientos contabilizados.
- Cuentas de Caja y Banco; posibilidad de crear cuentas adicionales y editar sus datos descriptivos.
- Registro manual de entradas y salidas con fecha, descripción y referencia.
- Historial general y por cuenta.
- Transferencias entre cuentas: una salida de la cuenta de origen y una entrada en la cuenta destino.
- Los cobros de ventas ya registrados en la etapa 3 aparecen en el historial y actualizan el saldo automáticamente.

## Controles contables
- Moneda única CUP; importes persistidos como centavos enteros.
- Las salidas no pueden dejar saldo negativo sin autorización válida.
- Las transferencias usan la tabla financial_transfers y sus triggers crean los dos movimientos enlazados.
- No se borran movimientos financieros; se conserva la trazabilidad.
- Auditoría automática mediante triggers SQLite.

## Archivos
- src/accounts.js: consultas y persistencia.
- src/accounts-ui.js: interfaz de Caja y Banco.
- accounts.css: estilos adaptables.
