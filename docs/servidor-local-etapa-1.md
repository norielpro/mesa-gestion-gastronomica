# Servidor local de Contabilidad MenuCraft

## Etapa 1

Al iniciar la aplicación de escritorio, MenuCraft levanta un servidor HTTP local en el puerto **8765**, escuchando en las interfaces de red de la computadora.

Por ahora solo publica:
- `/`: página sencilla que confirma que el servidor está activo.
- `/api/health`: respuesta JSON de diagnóstico.

Esta etapa **no expone SQLite, ventas, inventario ni información privada**. Las operaciones comerciales y la autenticación se implementarán en etapas posteriores.

## Prueba desde un teléfono

1. Conecta la computadora y el teléfono a la misma red Wi-Fi.
2. Abre Contabilidad MenuCraft en la computadora y mantenla abierta.
3. Consulta la dirección local que informa la aplicación (la interfaz de administración se conectará a este dato en la siguiente etapa).
4. En el teléfono abre `http://DIRECCION-IP-DE-LA-PC:8765`.
5. Debe aparecer la página “Servidor local activo”.

También se puede probar el diagnóstico abriendo `http://DIRECCION-IP-DE-LA-PC:8765/api/health`.

## Windows y red

- Permite Contabilidad MenuCraft en el Firewall de Windows para redes **privadas**.
- No habilites el acceso en redes públicas.
- La PC y los teléfonos deben estar en la misma red y el router no debe tener activado el aislamiento de clientes/AP isolation.
- No se requiere Internet ni un servicio en la nube.
- El puerto TCP utilizado en esta etapa es 8765.

Si el puerto está ocupado, el servidor informa el error y la aplicación de escritorio continúa iniciando normalmente.
