/**
 * MESA-VISUAL-REVIEW 1.0 · generador del informe y la galería.
 *
 * Lee las capturas reales (`capture-now.json`, `capture-before.json`), las
 * miniaturas WebP y el cuerpo del informe (`docs/visual-review/informe-body.html`),
 * y escribe:
 *   - `evidence/visual-review/informe.html`  (autocontenido: imágenes en base64)
 *   - `evidence/visual-review/galeria.html`  (navegable, con enlaces a los PNG 1×)
 *   - `evidence/visual-review/README.md`     (índice y método)
 */
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve('evidence/visual-review');
const now = JSON.parse(await readFile(path.join(ROOT, 'capture-now.json'), 'utf8'));
const before = JSON.parse(await readFile(path.join(ROOT, 'capture-before.json'), 'utf8'));
const shots = [...now, ...before].filter((shot) => !shot.error);
const byKey = new Map(shots.map((shot) => [`${shot.scene}|${shot.viewport}|${shot.theme}|${shot.client}`, shot]));

const VIEWPORT_ORDER = ['3840x2160', '2560x1440', '1920x1080', '1440x900', '844x390', '768x1024', '390x844', '320x844'];
const KIND_LABEL = { engine: 'motor real (Phase)', fixture: 'fixture de interfaz', landing: 'entrada / mazos' };
const CLIENT_LABEL = { before: 'Mesa anterior · dd531f4', now: 'Mesa actual · bcb4ecc' };

const cache = new Map();
async function thumbB64(client, file) {
  const key = `${client}/${file}`;
  if (!cache.has(key)) {
    const webp = path.join(ROOT, 'thumbs', client, file.replace(/\.png$/, '.webp'));
    if (!existsSync(webp)) return null;
    cache.set(key, `data:image/webp;base64,${(await readFile(webp)).toString('base64')}`);
  }
  return cache.get(key);
}

const htmlEscape = (text) => String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const sortViewport = (a, b) => VIEWPORT_ORDER.indexOf(a) - VIEWPORT_ORDER.indexOf(b);

/* ---------------------------------------------------------------- informe */

let body = await readFile('docs/visual-review/informe-body.html', 'utf8');

// {{shot:escena|viewport|cliente}} → <img> con miniatura embebida
const shotPattern = /\{\{shot:([^}|]+)\|([^}|]+)\|([^}]+)\}\}/g;
const parseViewport = (token) => token.endsWith('-dark') ? { viewport: token.slice(0, -5), theme: 'dark' } : { viewport: token, theme: 'light' };
const replacements = [];
for (const match of body.matchAll(shotPattern)) {
  const [, scene, viewportToken, client] = match;
  const { viewport, theme } = parseViewport(viewportToken);
  const shot = byKey.get(`${scene}|${viewport}|${theme}|${client}`);
  if (!shot) {
    replacements.push([match[0], `<span class="missing">falta captura ${scene} ${viewport} ${client}</span>`]);
    continue;
  }
  const data = await thumbB64(client, shot.file);
  if (!data) {
    replacements.push([match[0], `<span class="missing">falta miniatura ${shot.file}</span>`]);
    continue;
  }
  replacements.push([
    match[0],
    `<img src="${data}" alt="${htmlEscape(shot.label)} · ${CLIENT_LABEL[client]} · ${viewport} · ${theme}" data-kind="${shot.kind}">`
  ]);
}
for (const [from, to] of replacements) body = body.split(from).join(to);

// Tabla de capturas
const matrixRows = [...new Set(shots.map((shot) => `${shot.scene}|${shot.label}|${shot.kind}`))]
  .map((row) => row.split('|'))
  .map(([scene, label, kind]) => {
    const have = shots.filter((shot) => shot.scene === scene);
    const viewports = [...new Set(have.map((shot) => shot.viewport))].sort(sortViewport);
    const clients = [...new Set(have.map((shot) => shot.client))].map((client) => CLIENT_LABEL[client]).join(' + ');
    const themes = [...new Set(have.map((shot) => shot.theme))].join(' / ');
    return `<tr><td><code>${htmlEscape(scene)}</code></td><td>${htmlEscape(label)}</td><td>${KIND_LABEL[kind] ?? kind}</td><td>${viewports.join(' · ')}</td><td>${themes}</td><td>${htmlEscape(clients)}</td></tr>`;
  })
  .join('\n');

body = body.replace('{{matrix}}', matrixRows);
body = body.split('{{count-now}}').join(String(now.length));
body = body.split('{{count-before}}').join(String(before.length));
body = body.split('{{count-all}}').join(String(shots.length));

const style = await readFile('docs/visual-review/informe.css', 'utf8');
const informe = body.replace('{{style}}', style);
await writeFile(path.join(ROOT, 'informe.html'), informe);

/* ---------------------------------------------------------------- galería */

const scenes = [...new Set(shots.map((shot) => shot.scene))];
const sceneSections = scenes
  .map((scene) => {
    const have = shots.filter((shot) => shot.scene === scene).sort((a, b) => sortViewport(a.viewport, b.viewport) || a.client.localeCompare(b.client));
    const label = have[0].label;
    const cards = have
      .map((shot) => {
        const href = `shots/${shot.client}/${shot.file}`;
        const thumb = `thumbs/${shot.client}/${shot.file.replace(/\.png$/, '.webp')}`;
        return `<figure class="shot" data-client="${shot.client}" data-viewport="${shot.viewport}" data-theme="${shot.theme}" data-kind="${shot.kind}">
  <a href="${href}" target="_blank" rel="noopener"><img src="${thumb}" alt="${htmlEscape(label)} · ${shot.client} · ${shot.viewport}" loading="lazy"></a>
  <figcaption><strong>${shot.client === 'now' ? 'Actual' : 'Anterior'}</strong> · ${shot.viewport} · ${shot.theme} · ${KIND_LABEL[shot.kind] ?? shot.kind}
  <br><a href="${href}" target="_blank" rel="noopener">PNG 1×</a>${shot.waiting ? ` · esperando <code>${htmlEscape(shot.waiting)}</code>` : ''}</figcaption>
</figure>`;
      })
      .join('\n');
    return `<section class="scene" id="scene-${htmlEscape(scene)}">
  <h2>${htmlEscape(label)} <code>${htmlEscape(scene)}</code></h2>
  <div class="grid">${cards}</div>
</section>`;
  })
  .join('\n');

const compareLinks = ['board', 'attackers', 'lab-damage', 'stack-large', 'inspect', 'lab-board']
  .map((scene) => `<li><a href="compare/${scene}-1440x900.png" target="_blank" rel="noopener">compare/${scene}-1440x900.png</a></li>`)
  .join('');

const galeria = `<!doctype html>
<html lang="es-419">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Mesa · galería de la revisión visual 1.0</title>
<style>${style}</style>
</head>
<body class="galeria">
<header class="top">
  <h1>Galería de la revisión visual · Mesa 1.0</h1>
  <p>${shots.length} capturas reales de Chromium (${now.length} del build actual, ${before.length} del checkpoint anterior). Las miniaturas abren el PNG 1× original.</p>
  <p><a href="informe.html">← Informe</a> · <a href="compare/board-1440x900.png" target="_blank" rel="noopener">Comparativa del tablero</a></p>
  <ul class="compare">${compareLinks}</ul>
  <div class="filters">
    <label>Cliente <select id="f-client"><option value="">ambos</option><option value="now">actual</option><option value="before">anterior</option></select></label>
    <label>Viewport <select id="f-viewport"><option value="">todos</option>${VIEWPORT_ORDER.map((v) => `<option>${v}</option>`).join('')}</select></label>
    <label>Tema <select id="f-theme"><option value="">ambos</option><option>light</option><option>dark</option></select></label>
    <label>Fuente <select id="f-kind"><option value="">todas</option><option value="engine">motor real</option><option value="fixture">fixture</option><option value="landing">entrada</option></select></label>
  </div>
</header>
<main>${sceneSections}</main>
<script>
const filters = ['client', 'viewport', 'theme', 'kind'].map((name) => document.getElementById('f-' + name));
function apply() {
  const [client, viewport, theme, kind] = filters.map((f) => f.value);
  for (const figure of document.querySelectorAll('figure.shot')) {
    const visible = (!client || figure.dataset.client === client)
      && (!viewport || figure.dataset.viewport === viewport)
      && (!theme || figure.dataset.theme === theme)
      && (!kind || figure.dataset.kind === kind);
    figure.style.display = visible ? '' : 'none';
  }
  for (const section of document.querySelectorAll('section.scene')) {
    const any = [...section.querySelectorAll('figure.shot')].some((figure) => figure.style.display !== 'none');
    section.style.display = any ? '' : 'none';
  }
}
filters.forEach((f) => f.addEventListener('change', apply));
</script>
</body>
</html>`;
await writeFile(path.join(ROOT, 'galeria.html'), galeria);

/* ----------------------------------------------------------------- README */

const readme = `# Evidencia · MESA-VISUAL-REVIEW 1.0

Capturas reales de Chromium (Playwright) de los dos clientes de Mesa, mismo
estado y misma fuente de datos, sin artefactos fabricados. Carpeta ignorada por
Git: el repositorio guarda el análisis en \`docs/MESA-VISUAL-REVIEW.md\` y los
scripts en \`scripts/visual-review/\`.

- \`informe.html\` — informe autocontenido (imágenes embebidas).
- \`entrega-1.1.html\` — hoja de entrega: seis composiciones, selección prioritaria y los cinco esquemas de UX-BOARD 2.0.
- \`board-2.0.html\` + \`board-2.0/\` — propuesta de composición (SVG y PNG 2×), no capturas.
- \`art-cache/\` — plan y manifiesto de la caché de arte real (vacía en este entorno; ver informe §14).
- \`galeria.html\` — ${shots.length} capturas con filtros; la miniatura abre el PNG 1×.
- \`compare/*.png\` — 6 composiciones lado a lado (anterior | actual).
- \`shots/now\` — ${now.length} PNG 1× del build actual (\`bcb4ecc\`, PR #101).
- \`shots/before\` — ${before.length} PNG 1× del checkpoint \`dd531f4\`.
- \`thumbs/\` — miniaturas WebP de 1200 px usadas por el informe y la galería.
- \`capture-now.json\`, \`capture-before.json\` — metadatos por captura
  (viewport, tema, esperando, número de cartas, texto visible, si se descartó el
  relevo de asiento).

## Cómo se generó

\`\`\`bash
# 1. Cliente anterior (checkpoint dd531f4) en el puerto 5176
git archive dd531f4 | tar -x -C /home/user/before
# (copiar static/wasm, static/wasm-e2e, static/e2e-scenarios y static/data actual)
cd /home/user/before && bun install && bun --bun node_modules/vite/bin/vite.js dev --host 0.0.0.0 --port 5176

# 2. Cliente actual (HEAD bcb4ecc) en el puerto 5173
bun run dev --port 5173

# 3. Capturas, composiciones e informe
CLIENT=now bun run scripts/visual-review/capture.mjs
CLIENT=before PROFILE=control bun run scripts/visual-review/capture.mjs
bun run scripts/visual-review/compose.mjs
bun run scripts/visual-review/build.mjs
\`\`\`

## Condiciones

- Chromium del sandbox (\`/home/user/.cache/mesa-chromium/chromium\`), \`deviceScaleFactor: 1\`,
  \`reducedMotion: reduce\`, locale \`es-419\`.
- \`prefers-color-scheme\` claro y oscuro.
- \`api.scryfall.com\` bloqueado: no hay arte remoto de cartas (ver limitaciones del informe).
- Datos de carta normalizados: el cliente anterior usa el \`static/data\` actual para
  que ambos rendericen las mismas cartas.
`;
await writeFile(path.join(ROOT, 'README.md'), readme);
console.log(`informe.html ${(informe.length / 1024).toFixed(0)} KB · galeria.html ${(galeria.length / 1024).toFixed(0)} KB · ${shots.length} capturas indexadas`);
