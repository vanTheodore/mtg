#!/usr/bin/env node
/**
 * Capturas del laboratorio (`/lab`) por escena y por tamaño.
 *
 * El laboratorio no depende del motor: las escenas de `src/lib/lab/scenes.ts` son
 * instantáneas con la forma del `Snapshot` de Phase, y `window.__lab.openScene(id, paso)`
 * las abre sin partida. Este guion recorre todas las escenas y deja, en el mismo pase
 * que la foto, las medidas del DOM: lo que dice el informe es lo que se ve en la imagen.
 *
 * Uso:
 *   npx vite dev --port 5173 --host 0.0.0.0     # en otra terminal
 *   node scripts/lab-shots.mjs                  # escribe docs/lab-ronda3 y docs/evidence/lab-ronda3.json
 *   node scripts/lab-shots.mjs --out /tmp/x --tag prueba
 *   node scripts/lab-shots.mjs --only stack-five,mobile
 *
 * Variables: `LAB_URL` (por defecto `http://127.0.0.1:5173`),
 * `LAB_CHROMIUM` (ejecutable; si falta se usa el de Playwright).
 */
import { chromium } from 'playwright-core';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

function argOf(flag) {
  const index = process.argv.indexOf(flag);
  return index === -1 ? undefined : process.argv[index + 1];
}

const base = process.env.LAB_URL ?? 'http://127.0.0.1:5173';
const outDir = resolve(argOf('--out') ?? 'docs/lab-ronda3');
const tag = argOf('--tag') ?? 'lab-ronda3';
const only = argOf('--only')?.split(',').map((value) => value.trim()).filter(Boolean);
// `--only` acepta nombres de archivo parciales (`--only movil,mano`) o ids de escena.
const evidenceFile = resolve('docs/evidence', `${tag}.json`);
const wait = Number(process.env.LAB_SHOT_WAIT ?? 900);

/**
 * Una toma = un estado de la mesa. `tap` es lo que haría una persona en el banco
 * además de abrir la escena (comparar, cambiar tratamiento, cambiar el arte).
 */
const SHOTS = [
  { file: '01-tablero-denso.jpg', scene: 'board-dense', step: 0, note: 'mesa densa: contadores, aura, equipo, giradas' },
  { file: '02-pila-cinco.jpg', scene: 'stack-five', step: 0, note: 'cuatro objetos, el de arriba entró el último' },
  { file: '03-pila-crece.jpg', scene: 'stack-five', step: 1, note: 'el rival responde: cinco objetos' },
  { file: '04-pila-resuelta.jpg', scene: 'stack-five', step: 3, note: 'la pila se vació' },
  { file: '05-combate-bloqueo.jpg', scene: 'combat-multi', step: 1, note: 'dos bloqueadoras sobre una atacante' },
  { file: '06-reparto-dano.jpg', scene: 'damage-assignment', step: 0, note: 'reparto de 5 entre dos atacantes' },
  { file: '07-mano-larga.jpg', scene: 'hand-large', step: 0, note: 'diez cartas en mano' },
  { file: '08-busqueda.jpg', scene: 'search-and-optional', step: 0, note: 'la biblioteca se enseña como cartas' },
  { file: '09-efecto-opcional.jpg', scene: 'search-and-optional', step: 1, note: 'el «puedes» se pregunta bajo la mesa' },
  { file: '10-comparacion-arte.jpg', scene: 'board-dense', step: 0, tap: (lab) => (lab.compare = true), note: 'dos mitades, dos tratamientos' },
  { file: '11-tratamiento-propio.jpg', scene: 'board-dense', step: 0, tap: (lab) => (lab.treatment = 'reimagined'), note: 'tratamiento propio en toda la mesa' },
  { file: '12-movil-mesa.jpg', size: [390, 844], scene: 'board-dense', step: 0, note: 'móvil: una columna, mano táctil' },
  { file: '13-movil-combate.jpg', size: [390, 844], scene: 'combat-multi', step: 1, note: 'móvil: combate' },
  { file: '14-movil-pila.jpg', size: [390, 844], scene: 'stack-five', step: 1, note: 'móvil: la pila ocupa la pantalla' },
  { file: '15-movil-mano.jpg', size: [390, 844], scene: 'hand-large', step: 0, note: 'móvil: mano larga en fila' },
  { file: '16-movil-dano.jpg', size: [390, 844], scene: 'damage-assignment', step: 0, note: 'móvil: reparto de daño' },
  { file: '17-portatil-mesa.jpg', size: [1280, 800], scene: 'board-dense', step: 0, note: '1280×800: cinco criaturas por mitad' },
  { file: '18-portatil-mano.jpg', size: [1280, 800], scene: 'hand-large', step: 0, note: '1280×800: mano larga' }
];

/**
 * Todo lo que se mide sale del DOM, nunca de una constante del guion. Las cajas de
 * zona (`.hand-zone`, `.field`) son más grandes que su contenido a propósito, así que
 * la mano se mide por la unión de sus cartas y los choques se cuentan sólo cuando el
 * solape pasa de una cuarta parte de la caja menor.
 */
const MEASURE = () => {
  const rect = (element) => {
    if (!element) return null;
    const r = element.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  };
  const box = (selector) => {
    const element = document.querySelector(selector);
    if (!element || getComputedStyle(element).display === 'none') return null;
    const r = rect(element);
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
  };
  /** Unión de cajas, recortada por el contenedor con scroll que las contiene:
   *  lo que se puede desplazar no es lo que se desborda. */
  const union = (selector) => {
    const parts = [...document.querySelectorAll(selector)]
      .map((element) => {
        const r = rect(element);
        if (!r) return null;
        let clip = element.parentElement;
        while (clip) {
          const style = getComputedStyle(clip);
          if (/(auto|scroll|hidden)/.test(style.overflowX + style.overflowY)) {
            const c = rect(clip);
            const x = Math.max(r.x, c.x);
            const y = Math.max(r.y, c.y);
            const right = Math.min(r.x + r.w, c.x + c.w);
            const bottom = Math.min(r.y + r.h, c.y + c.h);
            return right > x && bottom > y ? { x, y, w: right - x, h: bottom - y } : null;
          }
          clip = clip.parentElement;
        }
        return r;
      })
      .filter(Boolean);
    if (!parts.length) return null;
    const x = Math.min(...parts.map((r) => r.x));
    const y = Math.min(...parts.map((r) => r.y));
    const right = Math.max(...parts.map((r) => r.x + r.w));
    const bottom = Math.max(...parts.map((r) => r.y + r.h));
    return { x, y, w: right - x, h: bottom - y };
  };
  const overlapArea = (a, b) => {
    if (!a || !b) return 0;
    const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    return w > 0 && h > 0 ? w * h : 0;
  };
  const clash = (a, b, share = 0.25) => {
    if (!a || !b) return false;
    const smaller = Math.min(a.w * a.h, b.w * b.h);
    return smaller > 0 && overlapArea(a, b) / smaller > share;
  };
  const lab = window.__lab;
  const handCards = union('.hand-card');
  const boxes = {
    field: box('.field'),
    selfLane: box('.half[data-side="self"] .lane[data-kind="creatures"]'),
    rivalLane: box('.half[data-side="rival"] .lane[data-kind="creatures"]'),
    hand: box('.hand-zone'),
    handCards: handCards && { x: Math.round(handCards.x), y: Math.round(handCards.y), w: Math.round(handCards.w), h: Math.round(handCards.h) },
    seatSelf: box('.seat[data-side="self"]'),
    seatRival: box('.seat[data-side="rival"]'),
    command: box('.command'),
    ask: box('.ask-tray'),
    gallery: box('.gallery'),
    distribute: box('.distribute'),
    stack: box('.stack'),
    bench: box('.bench')
  };
  const root = document.documentElement;
  return {
    viewport: { width: innerWidth, height: innerHeight },
    horizontalOverflow: Math.max(0, root.scrollWidth - innerWidth),
    verticalOverflow: Math.max(0, root.scrollHeight - innerHeight),
    scene: lab?.scene ?? null,
    step: lab?.sceneStep ?? null,
    waiting: lab?.snapshot?.state?.waiting_for?.type ?? null,
    source: lab?.source ?? null,
    error: lab?.error ?? null,
    permWidths: [...document.querySelectorAll('.half .perm')].map((element) => Math.round(element.getBoundingClientRect().width)),
    handCardsOverflow: handCards
      ? Math.max(0, Math.round(-handCards.x), Math.round(handCards.x + handCards.w - innerWidth), Math.round(handCards.y + handCards.h - innerHeight))
      : 0,
    boxes,
    collisions: {
      'cartas de la mano/asiento propio': clash(handCards, rect(document.querySelector('.seat[data-side="self"]'))),
      'cartas de la mano/mando': clash(handCards, rect(document.querySelector('.command'))),
      'pregunta/cartas de la mano': clash(rect(document.querySelector('.ask-tray')), handCards, 0.4),
      'galería/cartas de la mano': clash(rect(document.querySelector('.gallery')), handCards, 0.4),
      'reparto/cartas de la mano': clash(rect(document.querySelector('.distribute')), handCards, 0.4)
    }
  };
};

const launch = () =>
  chromium.launch({
    executablePath: process.env.LAB_CHROMIUM,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process', '--no-zygote']
  });

mkdirSync(outDir, { recursive: true });
mkdirSync(resolve('docs/evidence'), { recursive: true });

const report = [];
let failures = 0;

for (const shot of only ? SHOTS.filter((shot) => only.some((key) => shot.file.includes(key) || shot.scene === key)) : SHOTS) {
  const [width, height] = shot.size ?? [1920, 1080];
  const browser = await launch();
  try {
    // Un navegador por toma: aisla el estado del banco (tratamiento, comparación) entre escenas.
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    const logs = [];
    page.on('pageerror', (error) => logs.push(String(error)));
    page.on('console', (message) => {
      if (message.type() === 'error') logs.push(message.text());
    });
    await page.goto(`${base}/lab`, { waitUntil: 'networkidle' });
    await page.waitForFunction('Boolean(window.__lab)', null, { timeout: 20_000 });
    await page.evaluate(async ([scene, step]) => window.__lab.openScene(scene, step), [shot.scene, shot.step]);
    if (shot.tap) {
      // La función viaja como texto: es del guion, no del navegador.
      await page.evaluate(`(${shot.tap.toString()})(window.__lab)`);
    }
    await page.waitForTimeout(wait);
    const path = join(outDir, shot.file);
    await page.screenshot({ path, type: 'jpeg', quality: 92 });
    const measured = await page.evaluate(MEASURE);
    const broken = Object.entries(measured.collisions).filter(([, hit]) => hit).map(([name]) => name);
    const bad = [
      measured.horizontalOverflow > 0 ? `desborda ${measured.horizontalOverflow}px a lo ancho` : null,
      measured.verticalOverflow > 0 ? `desborda ${measured.verticalOverflow}px a lo alto` : null,
      measured.handCardsOverflow > 0 ? `la mano se sale ${measured.handCardsOverflow}px` : null,
      broken.length ? `se pisan: ${broken.join(', ')}` : null,
      logs.length ? `errores: ${logs.slice(0, 2).join(' | ')}` : null
    ].filter(Boolean);
    if (bad.length) failures += 1;
    report.push({ file: shot.file, note: shot.note, scene: shot.scene, step: shot.step, size: [width, height], ...measured, problems: bad });
    const sizes = [...new Set(measured.permWidths)].sort((a, b) => a - b);
    console.log(
      `${shot.file.padEnd(26)} ${width}x${height}  ${String(measured.waiting ?? '—').padEnd(20)}` +
        ` cartas ${sizes.join('/') || '—'}  ${bad.length ? `✗ ${bad.join(' · ')}` : '✓'}  ${statSync(path).size} B`
    );
  } catch (error) {
    failures += 1;
    report.push({ file: shot.file, scene: shot.scene, step: shot.step, size: [width, height], fatal: String(error) });
    console.log(`${shot.file.padEnd(26)} ${width}x${height}  ✗ ${String(error).split('\n')[0]}`);
  } finally {
    await browser.close();
  }
}

writeFileSync(evidenceFile, JSON.stringify({ url: base, shots: report }, null, 2));
console.log(`\n${report.length} tomas · ${failures} con problemas · ${evidenceFile}`);
process.exitCode = failures ? 1 : 0;
