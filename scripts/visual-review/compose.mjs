/**
 * MESA-VISUAL-REVIEW 1.0 · composiciones lado a lado y miniaturas.
 *
 * - `compare/<escena>-<viewport>.png`: anterior | actual, con cabecera y pie
 *   generados por SVG sobre el propio PNG (sin recortar ni reescalar el
 *   contenido: las dos capturas se muestran al 80 % para que quepan).
 * - `thumbs/<cliente>/<archivo>.webp`: 1200 px de ancho para la galería y el
 *   informe autocontenido. Los originales 1× viven en `shots/`.
 */
import sharp from 'sharp';
import { mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve('evidence/visual-review');
const SCALE = 0.8;
const GAP = 14;
const PAD = 18;

const TITLES = {
  board: 'Partida real recién iniciada',
  attackers: 'Declaración de atacantes',
  'lab-damage': 'Reparto de daño con arrollar',
  'stack-large': 'Pila extensa (bucle de relevo en la versión actual)',
  inspect: 'Visor de carta',
  'lab-board': 'Tablero de laboratorio'
};

const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');

async function dimensions(file) {
  const image = sharp(file);
  const { width, height } = await image.metadata();
  return { width, height };
}

async function compose(scene, viewport = '1440x900') {
  const before = path.join(ROOT, 'shots/before', `${scene}-${viewport}.png`);
  const now = path.join(ROOT, 'shots/now', `${scene}-${viewport}.png`);
  await stat(before);
  await stat(now);
  const { width: w, height: h } = await dimensions(now);
  const w2 = Math.round(w * SCALE);
  const h2 = Math.round(h * SCALE);

  const header = 92;
  const labels = 42;
  const footer = 36;
  const canvasW = w2 * 2 + GAP + PAD * 2;
  const canvasH = header + labels + h2 + footer;

  const left = await sharp(before).resize(w2, h2).png().toBuffer();
  const right = await sharp(now).resize(w2, h2).png().toBuffer();

  const svg = Buffer.from(`<svg width="${canvasW}" height="${canvasH}" xmlns="http://www.w3.org/2000/svg">
  <text x="${PAD}" y="38" font-family="DejaVu Sans" font-size="26" font-weight="bold" fill="#e6edf3">${escape(TITLES[scene] ?? scene)} · ${viewport} · tema claro · Chromium 1×</text>
  <text x="${PAD}" y="66" font-family="DejaVu Sans" font-size="15" fill="#8ea3b5">Comparación directa: mismo estado, misma fuente de datos (static/data actual), misma red (Scryfall bloqueado).</text>
  <text x="${PAD}" y="${header + 26}" font-family="DejaVu Sans" font-size="17" font-weight="bold" fill="#8ea3b5">MESA ANTERIOR · dd531f4 · 26-nov-2026</text>
  <text x="${PAD + w2 + GAP}" y="${header + 26}" font-family="DejaVu Sans" font-size="17" font-weight="bold" fill="#4fd1c5">MESA ACTUAL · bcb4ecc · PR #101</text>
  <text x="${PAD}" y="${canvasH - 12}" font-family="DejaVu Sans" font-size="14" fill="#6b7c8c">Origen 1× sin retoques en shots/before y shots/now · composición al ${Math.round(SCALE * 100)} %</text>
</svg>`);

  await sharp({ create: { width: canvasW, height: canvasH, channels: 3, background: '#0b1015' } })
    .composite([
      { input: left, left: PAD, top: header + labels },
      { input: right, left: PAD + w2 + GAP, top: header + labels },
      { input: svg, left: 0, top: 0 }
    ])
    .png({ compressionLevel: 9 })
    .toFile(path.join(ROOT, 'compare', `${scene}-${viewport}.png`));
  console.log(`compare/${scene}-${viewport}.png`);
}

await mkdir(path.join(ROOT, 'compare'), { recursive: true });
const only = (process.env.SCENES ?? '').split(',').filter(Boolean);
const scenes = only.length ? only : Object.keys(TITLES);
for (const scene of scenes) await compose(scene);

// Miniaturas de todas las capturas, 1200 px de ancho.
const metadata = JSON.parse(await readFile(path.join(ROOT, 'capture-now.json'), 'utf8'))
  .concat(JSON.parse(await readFile(path.join(ROOT, 'capture-before.json'), 'utf8')));
for (const shot of metadata) {
  if (shot.error) continue;
  const source = path.join(ROOT, 'shots', shot.client, shot.file);
  const target = path.join(ROOT, 'thumbs', shot.client, shot.file.replace(/\.png$/, '.webp'));
  await mkdir(path.dirname(target), { recursive: true });
  await sharp(source).resize({ width: 1200, withoutEnlargement: true }).webp({ quality: 78 }).toFile(target);
}
console.log(`${metadata.length} miniaturas`);
