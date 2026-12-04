/**
 * MESA-VISUAL-REVIEW 1.1 · hoja de entrega
 *
 * Reúne en un único HTML autocontenido:
 *   - las seis composiciones comparativas (anterior | actual),
 *   - la selección prioritaria (tablero 1920, partida avanzada, mano extensa,
 *     reparto de daño, móvil vertical y horizontal, 4K),
 *   - el estado de entrega del paquete y de la caché de arte.
 *
 * No genera capturas: sólo reutiliza los PNG ya disponibles en `shots/` y las
 * composiciones de `compare/`.
 */
import sharp from 'sharp';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve('evidence/visual-review');
const OUT = path.join(ROOT, 'entrega-1.1.html');

async function inline(file, width = 1600) {
  if (!existsSync(file)) return null;
  const buffer = await sharp(file).resize({ width, withoutEnlargement: true }).webp({ quality: 76 }).toBuffer();
  return `data:image/webp;base64,${buffer.toString('base64')}`;
}

const COMPARISONS = [
  ['board-1440x900.png', 'Tablero real recién iniciada', 'La tira de fases visible arriba a la izquierda desaparece; el panel de decisión trunca el texto.'],
  ['attackers-1440x900.png', 'Declaración de atacantes', 'Gana lista de candidatas y contador; la ayuda se solapa con la lista.'],
  ['lab-damage-1440x900.png', 'Reparto de daño', 'De sugerencia de texto a editor con aritmética explícita y confirmación.'],
  ['stack-large-1440x900.png', 'Pila extensa', 'En el build actual el relevo de asiento se repite: la mesa no es alcanzable.'],
  ['inspect-1440x900.png', 'Visor de carta', 'El visor abre y ofrece acciones legales; sin arte, la carta es una caja vacía.'],
  ['lab-board-1440x900.png', 'Tablero de laboratorio', 'Misma escena de datos en los dos clientes: cambia la ventana de decisión, no la mesa.']
];

const PRIORITY = [
  ['now', 'board-1920x1080.png', 'Tablero completo · 1920×1080 · motor real', 'Escala de referencia de escritorio.'],
  ['now', 'lab-board-1440x900.png', 'Partida avanzada · laboratorio determinista', 'Tierra, planeswalker, criaturas, giradas y adjuntos en la misma mesa.'],
  ['now', 'stress-hand-large-1440x900.png', 'Mano extensa (15 cartas)', 'Fixture de estrés: el abanico se vuelve ilegible.'],
  ['now', 'lab-damage-1920x1080.png', 'Reparto de daño · 1920×1080', 'Editor de 1.1 con arrollar y contador de restante.'],
  ['now', 'board-390x844.png', 'Móvil vertical · 390×844', 'El panel de decisión ocupa el centro y tapa el campo.'],
  ['now', 'board-844x390.png', 'Móvil horizontal · 844×390', 'Sólo quedan paneles: la mesa no entra en el viewport.'],
  ['now', 'board-3840x2160.png', '4K · 3840×2160', 'Columna de ~1550 px, texto de 16 px y vacío central.'],
  ['before', 'board-1440x900.png', 'Referencia anterior · 1440×900', 'Checkpoint dd531f4 para comparar la mesa.']
];

const comparisonsHtml = [];
for (const [file, title, note] of COMPARISONS) {
  const data = await inline(path.join(ROOT, 'compare', file), 2000);
  comparisonsHtml.push(`<section class="comparison">
  <h3>${title}</h3>
  <p class="note">${note}</p>
  ${data ? `<img src="${data}" alt="${title}">` : '<p class="missing">composición no encontrada</p>'}
  <p class="small"><a href="compare/${file}">PNG 1× de la composición</a></p>
</section>`);
}

const priorityHtml = [];
for (const [client, file, title, note] of PRIORITY) {
  const data = await inline(path.join(ROOT, 'shots', client, file), 1500);
  priorityHtml.push(`<figure>
  <img src="${data ?? ''}" alt="${title}">
  <figcaption><strong>${title}</strong> · ${note} <a href="shots/${client}/${file}">PNG original</a></figcaption>
</figure>`);
}

const BOARD = [
  ['d1-rail', 'D1 · Mesa ancha con raíl de estado', 'Escritorio 1440–1920: filas por tipo en el campo, fases verticales, raíl derecho con decisión elástica, pila y progreso; mano como carril inferior.'],
  ['d2-columns', 'D2 · Dos columnas con informe de partida', 'Mesa 2/3 y columna redimensionable: fases en línea superior con paradas, historial y pila en la columna, mano fijable.'],
  ['d3-clean', 'D3 · Mesa limpia para 2560/4K', 'Mesa a sangre, cartas proporcionales, HUD en esquinas, pila flotante y decisión como banda inferior; sin raíles fijos.'],
  ['m1-portrait', 'M1 · Móvil vertical', 'Mesa 46 % de la altura, decisión como hoja, mano en bandeja con paginación, zonas en una línea y todo control ≥ 44 px.'],
  ['m2-landscape', 'M2 · Móvil horizontal', 'Dos bandas de mesa completas; fases, pila y ajustes como franjas; decisión en la franja inferior derecha.']
];
const boardHtml = [];
for (const [id, title, note] of BOARD) {
  const data = await inline(path.join(ROOT, 'board-2.0', `${id}.png`), 1500);
  boardHtml.push(`<section class="comparison">
  <h3>${title}</h3>
  <p class="note">${note}</p>
  ${data ? `<img src="${data}" alt="${title}">` : '<p class="missing">esquema no encontrado</p>'}
  <p class="small"><a href="board-2.0/${id}.png">PNG 2×</a> · <a href="board-2.0/${id}.svg">SVG</a></p>
</section>`);
}

const css = await readFile(path.join(ROOT, '../..', 'docs/visual-review/informe.css'), 'utf8');

const html = `<!doctype html>
<html lang="es-419">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Mesa · entrega visual 1.1</title>
<style>${css}
.hero { border: 1px solid var(--line); background: var(--panel); border-radius: 14px; padding: 20px 22px; margin: 22px 0 30px; }
.hero code { font-size: 0.85rem; }
.comparison { margin: 34px 0; }
.comparison h3 { margin: 0 0 4px; }
.comparison .note { color: var(--muted); margin: 0 0 10px; font-size: 0.92rem; }
.comparison img { width: 100%; border: 1px solid var(--line); border-radius: 10px; }
.grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 16px; }
</style>
</head>
<body>
<header class="top">
  <div class="meta">
    <span class="chip">MESA-VISUAL-REVIEW 1.1</span>
    <span class="chip">entrega visual</span>
    <span class="chip">sin recapturar: se reutilizan los 69 PNG existentes</span>
    <span class="chip">5 composiciones UX-BOARD 2.0</span>
  </div>
  <h1>Entrega visual 1.1</h1>
  <p class="lead">Seis composiciones comparativas y la selección prioritaria, tomadas de las capturas ya
  realizadas. No se ha regenerado ninguna captura: los originales 1× siguen en <code>shots/</code>.</p>
  <div class="hero">
    <h3 style="margin-top:0">Paquete descargable</h3>
    <p><code>evidence/visual-review/mesa-visual-review-1.0.zip</code> — informe autocontenido, galería,
    seis composiciones, miniaturas, metadatos y manifiesto SHA-256 de los 70 originales. Los PNG 1× viajan
    en <code>shots/</code> junto al paquete (75 MB) porque duplicarlos dentro del ZIP agotaría el límite de
    artefactos del repositorio.</p>
    <p class="small">Para abrir: descomprimir en cualquier carpeta y abrir <code>informe.html</code> o
    <code>galeria.html</code>. Las rutas internas son relativas.</p>
  </div>
</header>
<main>
<h2>1 · Las seis composiciones</h2>
${comparisonsHtml.join('\n')}
<h2>2 · Selección prioritaria</h2>
<div class="grid2">
${priorityHtml.join('\n')}
</div>
<h2>3 · UX-BOARD 2.0 · cinco composiciones propuestas</h2>
<p class="lead">Esquemas de composición, no capturas: sirven para elegir dirección antes de tocar producción.
El detalle del sistema —campo, mano, zonas, carta e inspección, pila, decisiones, fases, geometría y densidad—
está en <code>docs/UX-BOARD-2.0.md</code>.</p>
${boardHtml.join('\n')}
</main>
<footer><p>Mesa · revisión visual 1.1 · 30-nov-2026 · capturas reales de Chromium, composiciones al 80 % en
<code>compare/</code>, originales 1× en <code>shots/</code>.</p></footer>
</body>
</html>`;

await writeFile(OUT, html);
console.log(`entrega-1.1.html ${(html.length / 1024 / 1024).toFixed(2)} MB`);
