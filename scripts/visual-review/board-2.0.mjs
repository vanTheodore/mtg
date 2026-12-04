/**
 * MESA-VISUAL-REVIEW 1.1 · UX-BOARD 2.0
 *
 * Genera esquemas de composición (no capturas, no maquetas de la aplicación) y
 * la página `evidence/visual-review/board-2.0.html`. Cada esquema es un SVG
 * dibujado a mano con un vocabulario mínimo: mesa, asientos, raíl de estado,
 * mano, decisiones, pila, fases, zonas y fichas de tamaño táctil.
 *
 * Los PNG resultantes son diagramas para decidir una dirección; no sustituyen a
 * la aplicación ni pretenden parecerse a una captura.
 */
import sharp from 'sharp';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';

const OUT = path.resolve('evidence/visual-review/board-2.0');
const C = {
  bg: '#0a0f14',
  table: '#101a21',
  panel: '#16212b',
  panel2: '#1b2836',
  line: '#2a3a48',
  ink: '#e6edf3',
  muted: '#8ea3b5',
  dim: '#5f7484',
  accent: '#4fd1c5',
  warm: '#f6ad55',
  card: '#22303c',
  cardEdge: '#3f5466',
  decision: '#173f3c',
  hand: '#1a2530',
  phase: '#232f3b',
  zone: '#20303c',
  danger: '#7a3b3b'
};

const font = 'font-family="DejaVu Sans, sans-serif"';

function esc(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function rect(x, y, w, h, fill, stroke = C.line, r = 8, dash = '') {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}" stroke-width="1.5"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
}

function text(x, y, value, { size = 12, fill = C.ink, weight = 'normal', anchor = 'start', mono = false } = {}) {
  return `<text x="${x}" y="${y}" ${font} font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${mono ? ' font-family="DejaVu Sans Mono, monospace"' : ''}>${esc(value)}</text>`;
}

function card(x, y, w, h, name, note, { edge = C.cardEdge, fill = C.card, badge } = {}) {
  const parts = [
    rect(x, y, w, h, fill, edge, Math.max(4, Math.round(w * 0.05))),
    text(x + 6, y + 14, name, { size: Math.max(8, Math.round(w * 0.09)), weight: 'bold' }),
    text(x + 6, y + h - 8, note, { size: Math.max(7, Math.round(w * 0.075)), fill: C.muted })
  ];
  if (badge) parts.push(rect(x + w - 26, y + 4, 22, 14, C.accent, C.accent, 4), text(x + w - 15, y + 15, badge, { size: 9, fill: '#04110f', anchor: 'middle', weight: 'bold' }));
  return parts.join('');
}

function chip(x, y, w, label, { h = 26, fill = C.zone, stroke = C.line, color = C.ink, size = 11 } = {}) {
  return `${rect(x, y, w, h, fill, stroke, 6)}${text(x + w / 2, y + h / 2 + 4, label, { size, fill: color, anchor: 'middle' })}`;
}

function target44(x, y, label) {
  return `${rect(x, y, 44, 44, 'none', C.accent, 6, '4 3')}${text(x + 22, y + 27, label, { size: 9, fill: C.accent, anchor: 'middle' })}`;
}

function title(x, y, value, sub) {
  return `${text(x, y, value, { size: 19, weight: 'bold' })}${sub ? text(x, y + 20, sub, { size: 12, fill: C.muted }) : ''}`;
}

/* ------------------------------------------------------------ D1 · raíl */
function desktopRail() {
  const W = 1600, H = 1000;
  const out = [];
  out.push(rect(0, 0, W, H, C.bg, C.bg, 0));
  out.push(target44(24, 22, 'A'));
  out.push(title(80, 40, 'D1 · Mesa ancha con raíl de estado', 'Escritorio 1440–1920 · mesa central, fases a la izquierda, decision/pila/log en un raíl fijo'));
  // opponent hud
  out.push(rect(24, 80, W - 48, 56, C.panel, C.line));
  out.push(text(40, 104, 'OPONENTE · 20', { size: 14, weight: 'bold' }));
  out.push(text(40, 122, 'mano 7 · biblioteca 33 · cementerio 2 · exilio 0 · maná 3', { size: 11, fill: C.muted }));
  out.push(chip(W - 300, 95, 80, 'Espejo'), chip(W - 212, 95, 80, 'Zonas'), chip(W - 124, 95, 84, 'Ajustes'));
  // phase rail
  out.push(rect(24, 152, 64, 560, C.panel, C.line));
  const phases = ['End', 'Man', 'Rob', 'Pri', 'Com', 'Ata', 'Blo', 'Dañ', 'Fin', 'Pri2', 'Final', 'Lim'];
  phases.forEach((label, i) => {
    const y = 170 + i * 44;
    const active = label === 'Pri';
    out.push(chip(32, y, 48, label, { h: 36, fill: active ? C.accent : C.phase, stroke: active ? C.accent : C.line, color: active ? '#04110f' : C.muted }));
  });
  out.push(text(32, 152 + 588, 'fases', { size: 10, fill: C.dim }));
  // table
  out.push(rect(104, 152, W - 104 - 380, 560, C.table, C.line));
  out.push(text(120, 174, 'CAMPO DE BATALLA · OPONENTE', { size: 11, fill: C.muted }));
  const rowY = [186, 290, 394];
  ['criaturas', 'otros', 'tierras'].forEach((row, i) => {
    out.push(rect(120, rowY[i], W - 104 - 380 - 32, 92, '#0d151c', C.line, 6));
    out.push(text(128, rowY[i] + 14, row, { size: 10, fill: C.dim }));
    for (let c = 0; c < (i === 2 ? 5 : 4); c += 1) {
      out.push(card(140 + c * 104, rowY[i] + 20, 92, 64, i === 0 ? 'Grizzly' : i === 1 ? 'Chandra' : 'Forest', i === 0 ? '2/2' : i === 1 ? 'lealtad 4' : 'tierra'));
    }
    if (i === 2) out.push(chip(140 + 5 * 104, rowY[i] + 20, 92, '+6 tierras', { h: 64, fill: C.panel2, color: C.muted }));
  });
  out.push(rect(120, 496, W - 104 - 380 - 32, 92, '#0d151c', C.line, 6));
  out.push(text(128, 510, 'criaturas', { size: 10, fill: C.dim }));
  for (let c = 0; c < 4; c += 1) out.push(card(140 + c * 104, 516, 92, 64, c === 3 ? 'Elvish' : 'Savannah', c === 3 ? '1/1' : '2/1', { badge: c === 3 ? 'T' : undefined }));
  out.push(text(120, 606, 'CAMPO DE BATALLA · TÚ', { size: 11, fill: C.muted }));
  out.push(rect(120, 616, W - 104 - 380 - 32, 84, '#0d151c', C.line, 6));
  out.push(text(128, 632, 'tierras giradas', { size: 10, fill: C.dim }));
  for (let c = 0; c < 3; c += 1) out.push(card(140 + c * 104, 640, 92, 54, 'Forest', 'girada', { badge: 'G' }));
  // right rail
  const RX = W - 368;
  out.push(rect(RX, 152, 344, 560, C.panel, C.line));
  out.push(rect(RX + 12, 164, 320, 250, C.decision, C.accent));
  out.push(text(RX + 24, 188, 'DECISIÓN', { size: 10, fill: C.accent, weight: 'bold' }));
  out.push(text(RX + 24, 210, 'Declarar atacantes', { size: 16, weight: 'bold' }));
  out.push(text(RX + 24, 232, 'Elige criaturas y destino. La explicación', { size: 11, fill: C.muted }));
  out.push(text(RX + 24, 247, 'ocupa dos líneas y nunca se recorta.', { size: 11, fill: C.muted }));
  out.push(chip(RX + 24, 262, 150, '2/2 Vanilla → J2', { h: 28 }));
  out.push(chip(RX + 24, 296, 150, '3/3 Vanilla → J2', { h: 28 }));
  out.push(chip(RX + 24, 344, 192, 'Atacar con 2', { h: 44, fill: C.accent, stroke: C.accent, color: '#04110f', size: 13 }));
  out.push(target44(RX + 228, 344, '···'));
  out.push(text(RX + 24, 402, 'Más opciones · pila · historial', { size: 10, fill: C.dim }));
  out.push(rect(RX + 12, 424, 320, 150, C.panel2, C.line));
  out.push(text(RX + 24, 446, 'PILA · 3 objetos', { size: 11, weight: 'bold' }));
  ['1 · Lightning Bolt → J2', '2 · Counterspell → pila', '3 · Go for the Throat → Grizzly'].forEach((line, i) => {
    out.push(rect(RX + 20, 456 + i * 34, 304, 28, C.table, C.line, 4));
    out.push(text(RX + 28, 474 + i * 34, line, { size: 10, fill: C.muted }));
  });
  out.push(rect(RX + 12, 586, 320, 112, C.panel2, C.line));
  out.push(text(RX + 24, 608, 'RESOLUCIONES · progreso', { size: 11, weight: 'bold' }));
  out.push(rect(RX + 24, 620, 296, 10, C.table, C.line, 5));
  out.push(rect(RX + 24, 620, 148, 10, C.accent, C.accent, 5));
  out.push(text(RX + 24, 652, '3 de 10 resueltos · sin relevo de asiento', { size: 10, fill: C.muted }));
  out.push(text(RX + 24, 674, 'Auto-paso activo · Control total apagado', { size: 10, fill: C.dim }));
  // hand
  out.push(rect(24, 728, W - 48, 176, C.hand, C.line));
  out.push(text(40, 750, 'TU MANO · 7', { size: 12, weight: 'bold' }));
  out.push(text(40, 766, 'carril con desplazamiento · nombres completos · sin etiquetas repetidas', { size: 10, fill: C.dim }));
  const names = ['Plains', 'Plains', 'Savannah Lions', 'Plains', 'Lightning Bolt', 'Grizzly Bears', 'Forest'];
  names.forEach((name, i) => out.push(card(40 + i * 132, 780, 120, 108, name, i === 2 ? '2/1 · criatura' : 'disponible', { fill: C.panel2 })));
  out.push(chip(W - 300, 780, 120, 'Zonas: 2 · 0', { h: 26 }));
  out.push(chip(W - 172, 780, 120, 'Mano 7 →', { h: 26 }));
  // zones drawer hint
  out.push(rect(24, 916, 340, 60, C.panel, C.line, 6, '5 4'));
  out.push(text(40, 940, 'CEMENTERIO · 2', { size: 11, weight: 'bold' }));
  out.push(text(40, 958, 'cajón lateral · ancho al contenido · velo suave', { size: 10, fill: C.dim }));
  out.push(target44(W - 92, 926, '±44'));
  out.push(text(W - 40, 984, '44 px · superficie táctil mínima en toda acción', { size: 10, fill: C.dim, anchor: 'end' }));
  return { W, H, svg: out.join('') };
}

/* ------------------------------------------------------- D2 · dos columnas */
function desktopColumns() {
  const W = 1600, H = 1000;
  const out = [];
  out.push(rect(0, 0, W, H, C.bg, C.bg, 0));
  out.push(title(24, 40, 'D2 · Dos columnas con informe de partida', 'Escritorio 1280–1680 · mesa 2/3, columna de estado redimensionable, fases como línea superior'));
  // top line phases
  out.push(rect(24, 66, 1000, 40, C.panel, C.line));
  const marks = ['Enderezar', 'Mantener', 'Robar', 'Principal', 'Combate', 'Atacar', 'Bloquear', 'Daño', 'Final', 'Limpieza'];
  marks.forEach((label, i) => {
    const active = label === 'Principal';
    out.push(chip(32 + i * 98, 74, 90, label, { h: 24, fill: active ? C.accent : C.phase, stroke: active ? C.accent : C.line, color: active ? '#04110f' : C.muted, size: 9 }));
  });
  out.push(chip(1032, 66, 120, 'Paradas 2'), chip(1160, 66, 160, 'Auto-paso: sí'), chip(1328, 66, 120, 'Control'));
  // table column
  out.push(rect(24, 118, 1250, 700, C.table, C.line));
  out.push(text(40, 142, 'OPONENTE', { size: 11, fill: C.muted }));
  out.push(chip(152, 126, 60, '20', { h: 22 }), chip(218, 126, 70, 'mano 7', { h: 22 }), chip(294, 126, 70, 'Bib 33', { h: 22 }), chip(370, 126, 74, 'GY 2', { h: 22 }));
  out.push(rect(40, 156, 1218, 250, '#0d151c', C.line, 6));
  for (let c = 0; c < 6; c += 1) out.push(card(56 + c * 150, 176, 140, 196, ['Grizzly Bears', 'Chandra', 'Forest', 'Island', 'Soldier', 'Elvish'][c], 'ficha de carta', { fill: C.card }));
  out.push(text(40, 430, 'TU CAMPO', { size: 11, fill: C.muted }));
  out.push(chip(130, 414, 60, '20', { h: 22 }), chip(196, 414, 70, 'mano 4', { h: 22 }), chip(272, 414, 70, 'Bib 30', { h: 22 }), chip(348, 414, 74, 'GY 0', { h: 22 }));
  out.push(rect(40, 444, 1218, 220, '#0d151c', C.line, 6));
  for (let c = 0; c < 5; c += 1) out.push(card(56 + c * 150, 462, 140, 186, ['Forest', 'Forest', 'Savannah Lions', 'Grizzly Bears', 'Lightning Bolt'][c], 'girada', { fill: C.card, badge: c < 2 ? 'G' : undefined }));
  // hand strip inside table column
  out.push(rect(40, 676, 1218, 126, C.hand, C.line));
  out.push(text(56, 698, 'MANO · 4 cartas · carril fijo', { size: 11, weight: 'bold' }));
  ['Savannah Lions', 'Plains', 'Lightning Bolt', 'Forest'].forEach((name, i) => out.push(card(56 + i * 140, 708, 126, 84, name, 'disponible', { fill: C.panel2 })));
  out.push(chip(1040, 748, 100, 'Fijar'), chip(1148, 748, 100, 'Plegar'));
  // rail column
  out.push(rect(1286, 118, 290, 700, C.panel, C.line));
  out.push(text(1300, 142, 'INFORME DE PARTIDA', { size: 11, fill: C.dim }));
  out.push(rect(1298, 152, 266, 196, C.decision, C.accent));
  out.push(text(1310, 176, 'DECISIÓN', { size: 10, fill: C.accent, weight: 'bold' }));
  out.push(text(1310, 198, 'Bloquear', { size: 15, weight: 'bold' }));
  out.push(text(1310, 220, 'Los bloques se eligen aquí o en la mesa', { size: 10, fill: C.muted }));
  out.push(text(1310, 234, 'y la ventana crece con su contenido.', { size: 10, fill: C.muted }));
  out.push(chip(1310, 250, 240, 'No bloquear', { h: 44, fill: C.accent, stroke: C.accent, color: '#04110f', size: 12 }));
  out.push(chip(1310, 302, 112, 'Mín. letal'), chip(1430, 302, 120, 'Resto a J2'));
  out.push(text(1310, 372, 'PILA', { size: 10, fill: C.dim }));
  out.push(rect(1298, 380, 266, 112, C.panel2, C.line));
  ['1 · Counterspell', '2 · Lightning Bolt', '3 · Go for the Throat'].forEach((line, i) => out.push(text(1310, 404 + i * 26, line, { size: 10, fill: C.muted })));
  out.push(text(1310, 518, 'HISTORIAL', { size: 10, fill: C.dim }));
  out.push(rect(1298, 526, 266, 276, C.panel2, C.line));
  ['Turno 1 · J1 juega Plains', 'J1 lanza Savannah Lions', 'J2 responde Counterspell', 'Se resuelve: criatura anulada', 'J1 ataca con 2 criaturas', 'J2 bloquea con Grizzly'].forEach((line, i) => {
    out.push(text(1310, 552 + i * 30, line, { size: 10, fill: C.muted }));
  });
  out.push(rect(1286, 830, 290, 88, C.panel, C.line));
  out.push(text(1300, 854, 'ZONAS', { size: 10, fill: C.dim }));
  out.push(chip(1298, 864, 80, 'GY 2'), chip(1386, 864, 80, 'Exilio 0'), chip(1474, 864, 90, 'Bib 33'));
  // resizer
  out.push(rect(1278, 118, 6, 700, C.accent, C.accent, 3));
  out.push(target44(1240, 540, '44'));
  return { W, H, svg: out.join('') };
}

/* ------------------------------------------------------------ D3 · 4K limpio */
function desktopClean() {
  const W = 1600, H = 1000;
  const out = [];
  out.push(rect(0, 0, W, H, C.bg, C.bg, 0));
  out.push(title(24, 40, 'D3 · Mesa limpia para 2560/4K'));
  out.push(rect(0, 56, W, H - 56, C.table, C.table, 0));
  // top line
  out.push(rect(24, 76, W - 48, 6, C.phase, C.line, 3));
  out.push(rect(24, 76, 520, 6, C.accent, C.accent, 3));
  out.push(text(24, 104, 'Turno 1 · Principal 1 · prioridad', { size: 11, fill: C.muted }));
  out.push(text(W - 24, 104, 'Auto-paso · Control · Espejo', { size: 11, fill: C.dim, anchor: 'end' }));
  // corner hud plates
  out.push(rect(24, 120, 250, 68, C.panel, C.line));
  out.push(text(40, 146, 'J2 · OPONENTE', { size: 11, weight: 'bold' }));
  out.push(text(40, 168, '20 vidas · mano 7 · GY 2', { size: 11, fill: C.muted }));
  out.push(rect(24, 498, 250, 68, C.panel, C.line));
  out.push(text(40, 524, 'J1 · TÚ', { size: 11, weight: 'bold' }));
  out.push(text(40, 546, '20 vidas · mano 4 · maná 3', { size: 11, fill: C.muted }));
  // table rows
  out.push(text(320, 150, 'CAMPO OPONENTE · 8 permanentes en 2 filas, tarjetas grandes', { size: 11, fill: C.dim }));
  for (let c = 0; c < 6; c += 1) out.push(card(320 + c * 170, 168, 156, 220, ['Grizzly Bears', 'Chandra', 'Forest', 'Island', 'Soldier', 'Elvish'][c], 'ficha de carta', { fill: C.card }));
  out.push(text(320, 470, 'TU CAMPO', { size: 11, fill: C.dim }));
  for (let c = 0; c < 5; c += 1) out.push(card(320 + c * 170, 488, 156, 220, ['Forest', 'Forest', 'Savannah', 'Grizzly', 'Bolt'][c], 'ficha de carta', { fill: C.card, badge: c < 2 ? 'G' : undefined }));
  // stack floating
  out.push(rect(W - 300, 208, 276, 150, C.panel, C.accent));
  out.push(text(W - 288, 232, 'PILA · 3', { size: 11, weight: 'bold', fill: C.accent }));
  ['Counterspell', 'Lightning Bolt', 'Go for the Throat'].forEach((line, i) => out.push(text(W - 288, 256 + i * 26, `${i + 1} · ${line}`, { size: 10, fill: C.muted })));
  // hand fan
  out.push(rect(0, 806, W, 194, '#0c141a', C.line, 0));
  out.push(text(24, 830, 'MANO · 4 · escala proporcional al viewport', { size: 11, weight: 'bold' }));
  ['Savannah Lions', 'Plains', 'Lightning Bolt', 'Forest'].forEach((name, i) => out.push(card(24 + i * 190, 844, 176, 140, name, 'describir aquí', { fill: C.panel2 })));
  // decision band
  out.push(rect(400, 714, 800, 84, C.decision, C.accent));
  out.push(text(420, 738, 'DECISIÓN · fase de combate', { size: 11, fill: C.accent, weight: 'bold' }));
  out.push(text(420, 762, 'Declarar atacantes · elige criaturas y destino', { size: 13 }));
  out.push(chip(1000, 728, 180, 'Atacar con 2', { h: 56, fill: C.accent, stroke: C.accent, color: '#04110f', size: 13 }));
  out.push(target44(920, 734, '44'));
  // zones chips
  out.push(chip(W - 330, 890, 90, 'GY 2'), chip(W - 232, 890, 100, 'Exilio 0'), chip(W - 124, 890, 100, 'Bib 33'));
  out.push(text(W - 24, 984, 'sin raíles fijos: el espacio es de la mesa', { size: 10, fill: C.dim, anchor: 'end' }));
  return { W, H, svg: out.join('') };
}

/* ---------------------------------------------------------- M1 · portrait */
function mobilePortrait() {
  const W = 390, H = 844;
  const out = [];
  out.push(rect(0, 0, W, H, C.bg, C.bg, 0));
  out.push(title(16, 30, 'M1 · Vertical', 'Mesa 46 % · decisión como hoja · mano en bandeja'));
  out.push(rect(16, 52, W - 32, 40, C.panel, C.line));
  out.push(text(28, 78, 'J2 · 20 · mano 7', { size: 11 }));
  out.push(chip(W - 120, 60, 44, '☰'), chip(W - 70, 60, 46, '···'));
  // phases line
  out.push(rect(16, 100, W - 32, 22, C.phase, C.line, 5));
  out.push(rect(16, 100, 120, 22, C.accent, C.accent, 5));
  out.push(text(24, 115, 'Turno 1 · Principal', { size: 9, fill: '#04110f', weight: 'bold' }));
  // battlefield
  out.push(rect(16, 130, W - 32, 250, C.table, C.line));
  out.push(text(24, 148, 'CAMPO OPONENTE', { size: 9, fill: C.dim }));
  for (let c = 0; c < 3; c += 1) out.push(card(24 + c * 116, 156, 104, 92, ['Grizzly', 'Chandra', 'Forest'][c], 'ficha'));
  out.push(text(24, 282, 'TU CAMPO', { size: 9, fill: C.dim }));
  for (let c = 0; c < 3; c += 1) out.push(card(24 + c * 116, 290, 104, 78, ['Savannah', 'Grizzly', 'Forest'][c], '2/1', { badge: c === 2 ? 'G' : undefined }));
  // decision sheet
  out.push(rect(16, 388, W - 32, 210, C.decision, C.accent));
  out.push(text(28, 412, 'DECISIÓN · ATACAR', { size: 10, fill: C.accent, weight: 'bold' }));
  out.push(text(28, 434, 'Declarar atacantes', { size: 16, weight: 'bold' }));
  out.push(text(28, 456, 'Elige abajo o toca una criatura en la mesa.', { size: 10, fill: C.muted }));
  out.push(chip(28, 468, 330, '2/2 Vanilla · 1 destino', { h: 40 }));
  out.push(chip(28, 514, 330, '3/3 Vanilla · 1 destino', { h: 40 }));
  out.push(chip(28, 560, 250, 'Atacar con 2', { h: 44, fill: C.accent, stroke: C.accent, color: '#04110f', size: 12 }));
  out.push(target44(296, 560, '···'));
  // hand tray
  out.push(rect(0, 660, W, 184, C.hand, C.line, 0));
  out.push(text(16, 684, 'MANO · 7', { size: 11, weight: 'bold' }));
  out.push(text(90, 684, '● 1 · 2 · 3 · 4 · 5 · 6 · 7', { size: 10, fill: C.dim }));
  ['Plains', 'Savannah', 'Bolt'].forEach((name, i) => out.push(card(16 + i * 118, 694, 110, 100, name, 'disponible', { fill: C.panel2 })));
  out.push(text(370, 694, '›', { size: 16, fill: C.muted, anchor: 'end' }));
  out.push(text(16, 820, 'Zonas: GY 2 · Exilio 0 · Bib 33', { size: 9, fill: C.dim }));
  out.push(target44(330, 808, '44'));
  return { W, H, svg: out.join('') };
}

/* --------------------------------------------------------- M2 · landscape */
function mobileLandscape() {
  const W = 844, H = 390;
  const out = [];
  out.push(rect(0, 0, W, H, C.bg, C.bg, 0));
  out.push(title(16, 28, 'M2 · Horizontal (max-height 500 px)'));
  out.push(rect(16, 40, W - 32, 30, C.panel, C.line));
  out.push(text(28, 60, 'J2 · 20 · mano 7 · GY 2', { size: 11 }));
  out.push(chip(W - 250, 44, 74, 'Fases'), chip(W - 168, 44, 74, 'Pila 3'), chip(W - 86, 44, 70, '···'));
  // table two bands
  out.push(rect(16, 76, W - 32, 110, C.table, C.line));
  for (let c = 0; c < 7; c += 1) out.push(card(24 + c * 112, 84, 100, 92, ['Grizzly', 'Chandra', 'Forest', 'Island', 'Soldier', 'Elvish', 'Bolt'][c], 'ficha'));
  out.push(rect(16, 192, W - 32, 110, C.table, C.line));
  for (let c = 0; c < 6; c += 1) out.push(card(24 + c * 112, 200, 100, 92, ['Forest', 'Forest', 'Savannah', 'Grizzly', 'Bolt', 'Plains'][c], 'ficha', { badge: c < 2 ? 'G' : undefined }));
  out.push(chip(16, 308, 120, '+3 tierras', { h: 44 }));
  // decision strip right
  out.push(rect(560, 308, W - 576, 68, C.decision, C.accent));
  out.push(text(572, 330, 'DECISIÓN · atacar', { size: 9, fill: C.accent, weight: 'bold' }));
  out.push(text(572, 350, 'Atacar con 2', { size: 12 }));
  out.push(chip(700, 320, 112, 'Confirmar', { h: 44, fill: C.accent, stroke: C.accent, color: '#04110f', size: 11 }));
  // hand strip collapsed
  out.push(rect(16, 356, 520, 24, C.hand, C.line, 5));
  out.push(text(24, 372, 'Mano 4 · toca para abrir la bandeja', { size: 9, fill: C.muted }));
  return { W, H, svg: out.join('') };
}

const FIGURES = [
  { id: 'd1-rail', label: 'D1 · Mesa ancha con raíl de estado', build: desktopRail, note: 'Mesa al centro con filas por tipo; fases verticales con la activa resaltada; raíl derecho con decisión elástica, pila y progreso de resoluciones; mano como carril inferior.' },
  { id: 'd2-columns', label: 'D2 · Dos columnas con informe de partida', build: desktopColumns, note: 'Mesa 2/3 + columna de estado redimensionable; fases como línea superior con paradas; historial y pila en la columna; mano fijable.' },
  { id: 'd3-clean', label: 'D3 · Mesa limpia para 2560/4K', build: desktopClean, note: 'Mesa a sangre y cartas proporcionales al viewport; HUD en esquinas; pila flotante sólo cuando existe; decisión como banda inferior; sin raíles fijos.' },
  { id: 'm1-portrait', label: 'M1 · Móvil vertical', build: mobilePortrait, note: 'Mesa 46 % de la altura; decisión como hoja; mano en bandeja con paginación; zonas en una línea; todo control ≥ 44 px.' },
  { id: 'm2-landscape', label: 'M2 · Móvil horizontal', build: mobileLandscape, note: 'Dos bandas de mesa completas; fases, pila y ajustes como franjas; la decisión ocupa la franja inferior derecha.' }
];

await mkdir(OUT, { recursive: true });
const rendered = [];
for (const figure of FIGURES) {
  const { W, H, svg } = figure.build();
  const doc = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="${C.bg}"/>${svg}</svg>`;
  await writeFile(path.join(OUT, `${figure.id}.svg`), doc);
  const png = path.join(OUT, `${figure.id}.png`);
  await sharp(Buffer.from(doc), { density: 144 }).resize({ width: W * 2 }).png({ compressionLevel: 9 }).toFile(png);
  rendered.push({ ...figure, W, H, png });
  console.log(`${figure.id}: ${W}×${H} → ${path.relative(process.cwd(), png)}`);
}

const thumbs = [];
for (const figure of rendered) {
  const buffer = await sharp(figure.png).resize({ width: 1500, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
  thumbs.push(buffer.toString('base64'));
}

const css = await readFile(path.resolve('docs/visual-review/informe.css'), 'utf8');
const html = `<!doctype html>
<html lang="es-419">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Mesa · UX-BOARD 2.0 · composiciones</title>
<style>${css}
.scheme img { width: 100%; border: 1px solid var(--line); border-radius: 10px; background: #0a0f14; }
.scheme { margin: 30px 0; }
.spec { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 14px; margin: 20px 0; }
</style>
</head>
<body>
<header class="top">
  <div class="meta">
    <span class="chip">UX-BOARD 2.0</span>
    <span class="chip">propuesta, no implementación</span>
    <span class="chip warn">esquemas: no son capturas de la aplicación</span>
  </div>
  <h1>El tablero como sistema: cinco composiciones</h1>
  <p class="lead">Propuesta de dirección visual para Mesa. Ninguna composición conserva por obligación la
  disposición actual: lo que se conserva son los contratos del motor, la autoridad de Phase y las capacidades
  ya construidas (ventanas de decisión, reparto de daño, pila, zonas, mano móvil).</p>
</header>
<main>
${rendered.map((figure, index) => `<section class="scheme">
  <h2 style="border:0;padding:0;margin:0 0 6px">${figure.label}</h2>
  <p class="note" style="color:var(--muted)">${figure.note}</p>
  <img src="data:image/webp;base64,${thumbs[index]}" alt="${figure.label}">
  <p class="small"><a href="board-2.0/${figure.id}.png">PNG 2×</a> · <a href="board-2.0/${figure.id}.svg">SVG</a></p>
</section>`).join('\n')}
</main>
<footer><p>Esquemas de composición generados con <code>scripts/visual-review/board-2.0.mjs</code>. No representan la
aplicación: son diagramas de decisión para elegir dirección antes de tocar producción.</p></footer>
</body>
</html>`;
await writeFile(path.resolve('evidence/visual-review/board-2.0.html'), html);
console.log('board-2.0.html escrito');
