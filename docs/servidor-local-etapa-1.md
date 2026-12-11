# Servidor local de Contabilidad MenuCraft

## Arquitectura

La computadora principal ejecuta Contabilidad MenuCraft y mantiene la única base de datos SQLite. Al abrirse la aplicación, inicia un servidor HTTP local en el puerto **8765**. Los teléfonos acceden desde el navegador mediante la misma red Wi-Fi; no instalan una aplicación y no necesitan Internet.

La base SQLite no se comparte como archivo ni se abre desde los teléfonos. El servidor valida cada solicitud y escribe las operaciones mediante el mismo pool SQLite que utiliza la aplicación de escritorio.

## Conexión desde un teléfono

1. Conecta la computadora y todos los teléfonos a la misma red Wi-Fi privada.
2. Abre Contabilidad MenuCraft en la computadora y mantenla abierta durante el horario de trabajo.
3. En Windows ejecuta `ipconfig` y localiza la dirección IPv4 del adaptador Wi-Fi (por ejemplo, `192.168.1.20`).
4. En el teléfono abre `http://DIRECCION-IP-DE-LA-PC:8765/vendedor`.
5. El vendedor inicia sesión con su usuario y contraseña personales.

La dirección exacta del servidor también aparece en **Configuración → Servidor de la red local**.

## Administración de vendedores

Desde Contabilidad MenuCraft en la computadora abre **Configuración**:
- Crea un acceso con nombre completo, nombre de usuario y contraseña inicial.
- Cada vendedor se guarda como usuario con rol `CASHIER`.
- Puedes desactivar o reactivar un acceso.
- Puedes restablecer su contraseña; al hacerlo se invalidan sus sesiones activas.
- Los usuarios y contraseñas se guardan en la tabla `users`; las contraseñas se protegen con Argon2 y no se almacenan en texto legible.

La administración de vendedores se realiza desde la computadora principal. No se ofrece una pantalla de administración contable en los teléfonos.

## Etapa 5: autenticación y ventas en tiempo real

El punto de venta móvil incorpora:
- Inicio y cierre de sesión individual.
- Sesiones de 12 horas, guardadas en memoria en la computadora.
- Catálogo de productos activos, con precio, categoría y unidad; se actualiza cada 5 segundos.
- Búsqueda, carrito y selección del medio de cobro.
- Registro de ventas en la base de datos central.
- Número de venta generado por la computadora, no por el teléfono.
- Validación en el servidor del precio vigente, producto activo, cantidad y existencia disponible.
- Cobro en Caja para efectivo y en Banco para transferencias, pagos móviles y tarjetas.
- Identificación del vendedor en la venta, el cobro y el movimiento de inventario.
- Auditoría de inicio/cierre de sesión y operaciones.
- Transacción SQLite con bloqueo de escritura para evitar que dos teléfonos consuman simultáneamente la misma existencia.
- Identificador idempotente por solicitud: si se pierde la respuesta de red y el teléfono reintenta, no se duplica la venta.

El teléfono envía identificadores de producto y cantidades; **no decide los precios**. La computadora vuelve a consultar los precios y existencias antes de confirmar. Si no hay stock, cuenta financiera activa o saldo suficiente para registrar el movimiento, la operación se rechaza y la transacción se revierte.

El carrito es temporal hasta pulsar **Confirmar venta**. La confirmación registra la venta y el cobro de forma atómica. El importe recibido puede ser parcial, y el sistema conserva el saldo pendiente.

## Seguridad y límites de la red

- Usa una red Wi-Fi privada con contraseña robusta (WPA2 o WPA3); no uses Wi-Fi público ni red de invitados.
- En el Firewall de Windows permite MenuCraft únicamente en redes **privadas**.
- No abras ni redirijas el puerto 8765 en el router hacia Internet.
- No actives el aislamiento de clientes/AP isolation si los teléfonos deben comunicarse con la PC.
- La conexión LAN usa HTTP sin cifrado TLS. Por ello, debe utilizarse únicamente en una red privada y de confianza; no es adecuada para redes compartidas con personas desconocidas.
- Las sesiones se guardan en memoria, vencen a las 12 horas y se invalidan al cerrar la aplicación o reiniciar la computadora. Se bloquean temporalmente los intentos de inicio de sesión después de ocho fallos en diez minutos por dirección IP.
- Si la PC se apaga, se cierra MenuCraft o se pierde el Wi-Fi, no se pueden registrar ventas desde los teléfonos.
- El servidor no sustituye las copias de seguridad de la base SQLite.

## Rutas de servicio

- `/`: estado general del servidor.
- `/vendedor`: punto de venta móvil.
- `GET /api/health`: diagnóstico del servidor.
- `POST /api/login`: autenticación.
- `GET /api/me`: sesión actual.
- `GET /api/catalog`: catálogo para vendedores autenticados.
- `POST /api/sales`: registro transaccional de venta.
- `POST /api/logout`: cierre de sesión.

Las rutas comerciales requieren sesión válida; el servidor no expone consultas contables generales ni acceso directo a SQLite.
