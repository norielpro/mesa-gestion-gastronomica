# MenuCraft License Manager

Herramienta privada para emitir licencias offline.

## Requisitos
- Windows 10/11
- Python 3.10 o superior
- Dependencia: `py -m pip install cryptography`

## Configuración de la clave privada
La clave privada no se guarda en este repositorio. Configura la variable de entorno `MENUCRAFT_LICENSE_PRIVATE_KEY` con el valor privado que se te entregó de forma separada. No la envíes a clientes ni la publiques en GitHub.

En PowerShell, para la sesión actual:
```powershell
$env:MENUCRAFT_LICENSE_PRIVATE_KEY = "TU_CLAVE_PRIVADA"
py license_manager.py
```

## Flujo
1. El cliente abre MenuCraft y copia el código de solicitud.
2. Pega el código en el generador.
3. Escribe el nombre del negocio y elige licencia permanente o suscripción de 30, 90, 180 o 365 días.
4. Guarda el archivo `.license` y envíaselo al cliente.
5. El cliente importa el archivo en MenuCraft y reinicia la aplicación.

La clave pública está integrada en MenuCraft. El generador firma los datos con Ed25519; la aplicación verifica la firma y el identificador de Windows antes de aceptar la licencia.
