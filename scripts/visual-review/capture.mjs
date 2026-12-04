/**
 * MESA-VISUAL-REVIEW 1.0 · captura real de pantallas con Chromium.
 *
 * No toca componentes de producción: sólo abre la aplicación que ya se sirve en
 * dos puertos —`now` (PR #101, HEAD certificado) y `before` (checkpoint previo a
 * las iniciativas UX)— y guarda PNG a escala CSS 1×, sin recortes ni retoques.
 *
 * Cada escena declara su naturaleza:
 *   - `engine`  → estado producido por Phase (fixture `?e2e-scenario=`)
 *   - `fixture` → fixture de interfaz determinista (`/ux?scene=`, `/stress`)
 *   - `landing` → pantalla de entrada / constructor de mazos
 *
 * Uso: CLIENT=now|before node capture.mjs
 */
import { chromium } from 'playwright-core';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const CLIENT = process.env.CLIENT ?? 'now';
/**
 * `ART=1` sirve el arte desde `art-cache/` interceptando la red (mismas rutas
 * que usa la aplicación: JSON de api.scryfall.com e imagen de cards.scryfall.io).
 * Sin caché, las capturas siguen saliendo offline; no se inventa ninguna imagen.
 */
const ART = process.env.ART === '1';
const ART_CACHE = path.resolve('evidence/visual-review/art-cache');
const slugify = (name) => name.toLowerCase().replace(/['’,.]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const artStats = { json: 0, images: 0, misses: 0 };

async function installArtRoutes(page) {
  await page.route('**/api.scryfall.com/**', async (route) => {
    const url = new URL(route.request().url());
    const exact = url.searchParams.get('exact') ?? '';
    const slug = slugify(exact);
    const cardPath = path.join(ART_CACHE, slug, 'card.json');
    if (!existsSync(cardPath)) {
      artStats.misses += 1;
      return route.fulfill({ status: 404, contentType: 'application/json', body: '{"object":"error","code":"not_found"}' });
    }
    const card = JSON.parse(await readFile(cardPath, 'utf8'));
    artStats.json += 1;
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      name: card.name,
      set: card.set ?? 'unknown',
      collector_number: card.collector_number ?? '0',
      image_uris: { normal: `https://cards.scryfall.io/normal/front/${slug}.jpg` }
    }) });
  });
  // La URL de imagen lleva el slug, así que cada carta recibe su propio archivo.
  await page.route('**/cards.scryfall.io/**', async (route) => {
    const slug = (new URL(route.request().url()).pathname.match(/\/([a-z0-9-]+)\.jpg$/) ?? [])[1] ?? '';
    const file = path.join(ART_CACHE, slug, 'normal.jpg');
    if (!slug || !existsSync(file)) {
      artStats.misses += 1;
      return route.fulfill({ status: 404, body: '' });
    }
    artStats.images += 1;
    return route.fulfill({ status: 200, contentType: 'image/jpeg', body: await readFile(file) });
  });
}

const shots = [];
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--force-color-profile=srgb', '--font-render-hinting=none']
});

for (const theme of ['light', 'dark']) {
  const context = await browser.newContext({
    viewport: VIEWPORTS['1440x900'],
    deviceScaleFactor: 1,
    colorScheme: theme,
    reducedMotion: 'reduce',
    locale: 'es-419'
  });
  const page = await context.newPage();
  // Sin red a Scryfall: el mismo escenario en los dos clientes, sin arte remoto.
  if (ART) await installArtRoutes(page);
  else await page.route('**/api.scryfall.com/**', (route) => route.abort());
  await page.addInitScript(() => {
    for (const key of ['mesa:autoPass', 'mesa:handoffMode', 'mesa:theme']) localStorage.removeItem(key);
  });
  const only = (process.env.SCENES ?? '').split(',').filter(Boolean);
  for (const scene of SCENES) {
    if (only.length && !only.includes(scene.id)) continue;
    const groups = scene.groups ?? [];
    const viewportIds = [];
    if (theme === 'light') {
      if (groups.includes('main')) viewportIds.push(...PROFILE.main);
      if (groups.includes('pair')) viewportIds.push(...PROFILE.pair);
      if (groups.includes('single')) viewportIds.push(...PROFILE.single);
      if (groups.includes('complement')) {
        viewportIds.push(...PROFILE.complement.filter((v) => scene.id === 'board' || v !== '3840x2160'));
      }
    } else if (groups.includes('dark')) {
      viewportIds.push(...PROFILE.dark);
    }
    for (const viewportId of [...new Set(viewportIds)]) {
      try {
        const shot = await capture(page, scene, viewportId, theme);
        shots.push(shot);
        console.log(`${CLIENT} ${theme} ${scene.id} ${viewportId} → ${shot.file} [${shot.cards} cartas, waiting=${shot.waiting}]`);
      } catch (error) {
        console.log(`${CLIENT} ${theme} ${scene.id} ${viewportId} ERROR ${String(error).slice(0, 160)}`);
        shots.push({ client: CLIENT, scene: scene.id, label: scene.label, viewport: viewportId, theme, kind: scene.kind, error: String(error).slice(0, 200) });
      }
    }
  }
  await context.close();
}

await browser.close();
const metaPath = path.resolve('docs/visual-review', `capture-${CLIENT}.json`);
let previous = [];
try {
  previous = JSON.parse(await readFile(metaPath, 'utf8'));
} catch {}
const key = (shot) => `${shot.scene}|${shot.viewport}|${shot.theme}`;
const merged = new Map(previous.map((shot) => [key(shot), shot]));
for (const shot of shots) merged.set(key(shot), shot);
const ordered = [...merged.values()].sort((a, b) => `${a.scene}${a.viewport}${a.theme}`.localeCompare(`${b.scene}${b.viewport}${b.theme}`));
await writeFile(metaPath, JSON.stringify(ordered, null, 1));
console.log(`metadatos: ${ordered.length} entradas en capture-${CLIENT}.json`);
console.log(`\n${shots.length} capturas en docs/visual-review/shots/${CLIENT}`);
