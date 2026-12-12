import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';

const source = readFileSync('src-tauri/src/lan_server.rs', 'utf8');
const marker = 'const SELLER_PAGE: &str = r##"';
const start = source.indexOf(marker);
if (start < 0) throw new Error('No se encontró la página del punto de venta LAN.');
const contentStart = start + marker.length;
const end = source.indexOf('"##;', contentStart);
if (end < 0) throw new Error('No se encontró el cierre de SELLER_PAGE.');
const html = source.slice(contentStart, end);
const match = html.match(/<script>([\s\S]*?)<\/script>/);
if (!match) throw new Error('No se encontró el JavaScript del punto de venta LAN.');
new Script(match[1], { filename: 'seller-page-inline.js' });
console.log('OK: JavaScript embebido del punto de venta LAN sin errores de sintaxis.');
