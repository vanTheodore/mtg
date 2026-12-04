/**
 * MESA-VISUAL-REVIEW 1.1 · caché local de ilustraciones reales
 *
 * Objetivo: poder repetir las escenas de la revisión con arte real, de forma
 * reproducible y sin tocar componentes de producción. La aplicación resuelve el
 * arte con dos peticiones (JSON a `api.scryfall.com` e imagen en
 * `cards.scryfall.io`); la caché guarda ambas respuestas y la captura las sirve
 * interceptando la red con Playwright. Nada se inventa: cada archivo lleva su
 * URL de origen, su conjunto, su artista y su SHA-256.
 *
 * Modos:
 *   --collect        escribe art-cache/plan.json con las cartas de la revisión
 *   --fetch          descarga JSON + imagen normal (requiere salida a Scryfall)
 *   --ingest <dir>   importa imágenes propias nombradas <slug>.(jpg|png|webp)
 *   --report         cobertura por escena
 *   --selftest       comprueba que el interceptador sirve las dos rutas
 *
 * Aviso de uso: las ilustraciones son propiedad de Wizards of the Coast. Esta
 * caché es para revisión interna; no se redistribuye en el repositorio
 * (`evidence/visual-review/` está ignorado por Git) ni se publica.
 */
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve('evidence/visual-review');
const CACHE = path.join(ROOT, 'art-cache');
const PLAN = path.join(CACHE, 'plan.json');
const MANIFEST = path.join(CACHE, 'manifest.json');
const SCENARIOS = path.resolve('static/e2e-scenarios');
const CARDS = path.resolve('static/data/cards.json');
const GAP_MS = 110; // Scryfall pide ≤ 10 req/s para /cards/*
const USER_AGENT = 'Mesa-visual-review/1.1 (local review harness)';

const slugify = (name) => name.toLowerCase().replace(/['’,.]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function loadPlan() {
  if (!existsSync(PLAN)) throw new Error('falta plan.json: ejecuta primero --collect');
  return JSON.parse(await readFile(PLAN, 'utf8'));
}

async function loadManifest() {
  if (!existsSync(MANIFEST)) return { generated_at: new Date().toISOString(), entries: {}, notice: 'Uso interno de revisión; las ilustraciones son © Wizards of the Coast. No redistribuir.' };
  return JSON.parse(await readFile(MANIFEST, 'utf8'));
}

async function collect() {
  const cards = JSON.parse(await readFile(CARDS, 'utf8'));
  const names = new Map();
  for (const [key, meta] of Object.entries(cards)) names.set(meta.name ?? key, new Set(['catalog']));

  const scenarios = existsSync(SCENARIOS) ? await readdir(SCENARIOS) : [];
  for (const file of scenarios.filter((name) => name.endsWith('.json'))) {
    const text = await readFile(path.join(SCENARIOS, file), 'utf8');
    for (const match of text.matchAll(/"name"\s*:\s*"([^"]{2,48})"/g)) {
      const name = match[1];
      if (!names.has(name)) names.set(name, new Set());
      names.get(name).add(`scenario:${file.replace('.json', '')}`);
    }
  }

  const plan = [...names.entries()]
    .map(([name, used]) => ({ name, slug: slugify(name), used_by: [...used].sort() }))
    .sort((a, b) => a.slug.localeCompare(b.slug));
  await mkdir(CACHE, { recursive: true });
  await writeFile(PLAN, JSON.stringify({ generated_at: new Date().toISOString(), cards: plan }, null, 1));
  console.log(`plan.json: ${plan.length} cartas (${plan.filter((card) => card.used_by.some((u) => u.startsWith('scenario:'))).length} citadas por escenarios de motor)`);
  console.log(`sintéticas (no existen en Scryfall, se marcarán "not-found"): ${plan.filter((card) => /^[0-9]\/[0-9] Vanilla/.test(card.name)).length}`);
}

async function fetchOne(card) {
  const dir = path.join(CACHE, card.slug);
  const jsonPath = path.join(dir, 'card.json');
  const imagePath = path.join(dir, 'normal.jpg');
  if (existsSync(jsonPath) && existsSync(imagePath)) return { status: 'cached' };

  const response = await fetch(`https://api.scryfall.com/cards/named?exact=${encodeURIComponent(card.name)}`, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }
  });
  if (response.status === 404) return { status: 'not-found' };
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const json = await response.json();
  const url = json.image_uris?.normal ?? json.card_faces?.[0]?.image_uris?.normal;
  if (!url) return { status: 'no-image' };

  const image = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!image.ok) throw new Error(`imagen HTTP ${image.status}`);
  const bytes = Buffer.from(await image.arrayBuffer());
  await mkdir(dir, { recursive: true });
  await writeFile(imagePath, bytes);
  await writeFile(jsonPath, JSON.stringify({
    name: json.name,
    set: json.set,
    set_name: json.set_name,
    collector_number: json.collector_number,
    artist: json.artist,
    scryfall_uri: json.scryfall_uri,
    image_url: url,
    retrieved_at: new Date().toISOString(),
    sha256: sha256(bytes)
  }, null, 1));
  return { status: 'fetched', bytes: bytes.length, sha256: sha256(bytes) };
}

async function fetchAll() {
  const plan = await loadPlan();
  const manifest = await loadManifest();
  let fetched = 0, cached = 0, missing = 0, failed = 0;
  for (const card of plan.cards) {
    try {
      const result = await fetchOne(card);
      if (result.status === 'fetched') { fetched += 1; manifest.entries[card.slug] = { name: card.name, ...result }; }
      else if (result.status === 'cached') cached += 1;
      else { missing += 1; manifest.entries[card.slug] = { name: card.name, status: result.status }; }
    } catch (error) {
      failed += 1;
      manifest.entries[card.slug] = { name: card.name, status: 'error', error: String(error).slice(0, 160) };
      if (failed === 1) console.error(`primera falla en ${card.name}: ${String(error).slice(0, 160)}`);
    }
    await sleep(GAP_MS);
  }
  manifest.generated_at = new Date().toISOString();
  await writeFile(MANIFEST, JSON.stringify(manifest, null, 1));
  console.log(`fetch: ${fetched} descargadas, ${cached} en caché, ${missing} sin imagen en Scryfall, ${failed} con error de red`);
  if (failed > 0 && fetched === 0) {
    console.error('Scryfall no es alcanzable desde este entorno: la caché queda vacía y las capturas siguen sin arte.');
    process.exitCode = 2;
  }
}

async function ingest(dir) {
  const plan = await loadPlan();
  const manifest = await loadManifest();
  const files = await readdir(dir);
  let imported = 0;
  for (const card of plan.cards) {
    const found = files.find((file) => file.replace(/\.(jpg|jpeg|png|webp)$/i, '') === card.slug);
    if (!found) continue;
    const source = path.join(dir, found);
    const buffer = await sharp(source).jpeg({ quality: 88 }).toBuffer();
    const targetDir = path.join(CACHE, card.slug);
    await mkdir(targetDir, { recursive: true });
    await writeFile(path.join(targetDir, 'normal.jpg'), buffer);
    await writeFile(path.join(targetDir, 'card.json'), JSON.stringify({
      name: card.name,
      source: 'user-provided',
      original_file: found,
      retrieved_at: new Date().toISOString(),
      sha256: sha256(buffer)
    }, null, 1));
    manifest.entries[card.slug] = { name: card.name, status: 'imported', sha256: sha256(buffer) };
    imported += 1;
  }
  await writeFile(MANIFEST, JSON.stringify(manifest, null, 1));
  console.log(`ingest: ${imported} imágenes importadas desde ${dir}`);
}

async function report() {
  const plan = existsSync(PLAN) ? await loadPlan() : { cards: [] };
  const have = [];
  const missing = [];
  for (const card of plan.cards) {
    if (existsSync(path.join(CACHE, card.slug, 'normal.jpg'))) have.push(card);
    else missing.push(card);
  }
  console.log(`caché: ${have.length}/${plan.cards.length} cartas con imagen`);
  const byScenario = new Map();
  for (const card of plan.cards) {
    for (const used of card.used_by) {
      if (!used.startsWith('scenario:')) continue;
      const key = used.replace('scenario:', '');
      if (!byScenario.has(key)) byScenario.set(key, { total: 0, ready: 0 });
      const row = byScenario.get(key);
      row.total += 1;
      if (have.some((entry) => entry.slug === card.slug)) row.ready += 1;
    }
  }
  for (const [scenario, row] of [...byScenario.entries()].sort()) {
    console.log(`  ${scenario.padEnd(28)} ${row.ready}/${row.total}`);
  }
  if (have.length === 0) console.log('Sin imágenes: las capturas con arte no son reproducibles en este entorno (Scryfall bloqueado).');
}

async function selftest() {
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu']
  });
  const context = await browser.newContext({ viewport: { width: 900, height: 700 } });
  const page = await context.newPage();
  const seen = [];
  const pixel = await sharp({ create: { width: 2, height: 3, channels: 4, background: '#0f766e' } }).png().toBuffer();
  await page.route('**/api.scryfall.com/**', async (route) => {
    seen.push(`json ${route.request().url().slice(0, 80)}`);
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ name: 'Savannah Lions', set: 'lea', image_uris: { normal: 'https://cards.scryfall.io/normal/front/x.jpg' } }) });
  });
  await page.route('**/cards.scryfall.io/**', async (route) => {
    seen.push(`image ${route.request().url().slice(0, 80)}`);
    await route.fulfill({ status: 200, contentType: 'image/png', body: pixel });
  });
  await page.goto('http://127.0.0.1:5173/?e2e-scenario=declare-attackers', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
  await browser.close();
  console.log('interceptador:', seen.length ? `${seen.length} peticiones atendidas` : 'sin peticiones (¿servidor en 5173?)');
  for (const line of seen.slice(0, 4)) console.log('  ', line);
  if (!seen.length) process.exitCode = 1;
}

const mode = process.argv[2];
if (mode === '--collect') await collect();
else if (mode === '--fetch') await fetchAll();
else if (mode === '--ingest') await ingest(process.argv[3] ?? '');
else if (mode === '--report') await report();
else if (mode === '--selftest') await selftest();
else console.log('uso: --collect | --fetch | --ingest <dir> | --report | --selftest');
