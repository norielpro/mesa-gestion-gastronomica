# Servidor local de Contabilidad MenuCraft

## Etapa 1 y 2: conexión LAN y acceso desde el teléfono

Al iniciar la aplicación de escritorio, MenuCraft levanta un servidor HTTP local en el puerto **8765**, escuchando en las interfaces de red de la computadora.

Rutas disponibles:
- `/`: confirma que el servidor está activo y enlaza con el acceso de vendedor.
- `/vendedor`: página móvil de bienvenida que confirma la conexión del teléfono con la computadora.
- `/api/health`: respuesta JSON de diagnóstico.

Esta etapa **no expone SQLite, ventas, inventario ni información privada**. La pantalla móvil confirma la conexión, pero todavía no permite registrar ventas. La autenticación y las operaciones comerciales se implementarán antes de habilitar escrituras en la base de datos.

## Prueba desde un teléfono

1. Conecta la computadora y el teléfono a la misma red Wi-Fi.
2. Abre Contabilidad MenuCraft en la computadora y mantenla abierta durante el horario de trabajo.
3. En Windows abre Símbolo del sistema, ejecuta `ipconfig` y busca la dirección IPv4 del adaptador Wi-Fi (por ejemplo, `192.168.1.20`).
4. En el teléfono abre `http://DIRECCION-IP-DE-LA-PC:8765/vendedor`.
5. Debe aparecer la pantalla **“Tu punto de venta, en el teléfono”** y el estado de conexión establecido.

También puedes abrir `http://DIRECCION-IP-DE-LA-PC:8765` para ver el estado general o `http://DIRECCION-IP-DE-LA-PC:8765/api/health` para el diagnóstico.

## Windows y red

- Permite Contabilidad MenuCraft en el Firewall de Windows para redes **privadas**.
- No habilites el acceso en redes públicas.
- La PC y los teléfonos deben estar en la misma red y el router no debe tener activado el aislamiento de clientes/AP isolation.
- No se requiere Internet ni un servicio en la nube.
- El puerto TCP utilizado es 8765.
- El servidor atiende las conexiones en hilos separados para que un teléfono lento no bloquee a los demás.

Si el puerto está ocupado, el servidor informa el error y la aplicación de escritorio continúa iniciando normalmente.

## Próxima etapa

Implementar la pantalla de venta móvil con catálogo y carrito, seguida de autenticación de vendedores y un endpoint seguro para guardar ventas en SQLite. La base de datos seguirá estando únicamente en la computadora principal.


## Etapa 3: interfaz móvil de ventas

La ruta `/vendedor` ahora muestra la estructura móvil de punto de venta: búsqueda, filtros visuales, área de productos y resumen del pedido en CUP. La interfaz es adaptable a teléfonos y pantallas mayores.

**Límite de esta entrega:** el catálogo real aún no se consulta desde SQLite y el botón de confirmar está deshabilitado. No se pueden crear ventas desde el teléfono en esta etapa. La siguiente tarea es conectar de forma segura los productos activos y sus precios desde la base de datos del equipo principal; después se implementarán sesión de vendedor y registro transaccional de ventas.


## Etapa 4: catálogo real sincronizado por LAN

La aplicación de escritorio consulta SQLite y publica en memoria, mediante un comando Tauri, únicamente los campos comerciales necesarios para el punto de venta:
- Identificador del producto.
- Nombre.
- Categoría.
- Unidad de medida.
- Precio de venta en centavos de CUP.

El endpoint `GET /api/catalog` entrega esa lista a los teléfonos. La pantalla `/vendedor` carga los productos, permite buscar y filtrar por categoría, añadirlos al carrito y cambiar cantidades. El total se calcula en el teléfono.

La lista se sincroniza al iniciar la base de datos, después de cambios de inventario y ventas en la computadora, y periódicamente cada 15 segundos. No se publican costos, movimientos contables ni cantidades exactas de existencias. Solo aparecen artículos activos con precio positivo y existencia mayor que cero.

**Límite de seguridad:** el carrito es temporal en el teléfono y todavía no guarda ventas ni cobros. El endpoint de catálogo es de solo lectura. La autenticación de vendedores, validación final de precios/stock en el servidor y escritura transaccional se implementarán antes de habilitar confirmaciones.
