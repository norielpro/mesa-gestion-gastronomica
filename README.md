# Mesa — Gestión gastronómica

Sistema de gestión para restaurante/cafetería, construido por etapas. Esta entrega implementa **únicamente la Etapa 1**.

## Etapa 1 incluida
- Arquitectura inicial HTML, CSS y JavaScript.
- Navegación por hash y menú lateral adaptable.
- Dashboard inicial sin datos financieros ficticios.
- Tema claro/oscuro guardado localmente.
- Base de proyecto Tauri 2 para escritorio Windows.
- Dependencia y plugin SQLite de Tauri preparados para la Etapa 2.
- Shell PWA con caché de los recursos principales.

## Requisitos
- Node.js LTS y npm.
- Rust estable y las dependencias de compilación de Tauri para Windows.
- WebView2 Runtime en Windows.

## Ejecutar como web local
Puedes abrir `index.html` directamente para revisar la interfaz. Para probar la caché offline, sirve la carpeta con un servidor local (por ejemplo `npx serve .`) y abre la dirección local.

## Ejecutar con Tauri
```bash
npm install
npm run tauri:dev
```

Para generar instaladores de Windows:
```bash
npm run tauri:build
```

> La configuración Tauri/SQLite está preparada, pero la conexión y el esquema de datos se implementarán en la Etapa 2. No hay todavía operaciones contables reales ni datos de negocio persistidos.

## Estructura
```text
restaurante-offline/
├── index.html
├── styles.css
├── app.js
├── manifest.webmanifest
├── sw.js
├── package.json
├── README.md
└── src-tauri/
    ├── Cargo.toml
    ├── build.rs
    ├── tauri.conf.json
    ├── capabilities/default.json
    └── src/{lib.rs,main.rs}
```

## Próximas etapas
1. Arquitectura inicial — entregada.
2. Esquema SQLite completo.
3. Ventas.
4. Caja y banco.
5. Gastos.
6. Insumos e inventario.
7. Útiles.
8. Patrimonio.
9. Estado de resultados.
10. Balance general.
11. Reportes.
12. Optimización, copias de seguridad y compilación final.
