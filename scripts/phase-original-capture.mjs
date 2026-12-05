// Runs the pinned, unmodified Phase client and imports a Mesa-produced native
// GameState through Phase's own Load Game State UI. No fake adapter or action.
// Browser and upstream WASM must already be installed; BASE_URL is a Phase
// production preview, not Mesa. The result is exploratory until Phase's
// restored view and legal actions can be proven identical to Mesa's.
import { chromium } from 'playwright-core';
import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const url = process.env.PHASE_ORIGINAL_URL ?? 'http://127.0.0.1:4173';
const output = resolve(process.env.PHASE_ORIGINAL_OUTPUT ?? 'test-results/phase-original');
const raw = await readFile('tests/fixtures/phase-experience/declare-blockers.json');
const fixture = JSON.parse(raw);
const card = (name, toughness) => ({ name, mana_cost: { type: 'NoCost' }, card_type: { supertypes: [], core_types: ['Creature'], subtypes: [] }, power: '2', toughness: String(toughness), loyalty: null, defense: null, oracle_text: null, abilities: [], triggers: [], static_abilities: [], replacements: [], keywords: [] });
const database = { '2/2 vanilla': card('2/2 Vanilla', 2), '2/3 vanilla': card('2/3 Vanilla', 3) };
const results = [];
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
try {
  for (const viewport of [{ width: 1920, height: 1080 }, { width: 1024, height: 768 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport, locale: 'en-US', reducedMotion: 'reduce', serviceWorkers: 'block' });
    const page = await context.newPage();
    const row = { viewport, status: 'error', errors: [] };
    results.push(row);
    page.on('pageerror', e => row.errors.push(e.message));
    try {
      await page.route('**/card-data.json', r => r.fulfill({ json: database }));
      await page.route('**/scryfall-data.json', r => r.fulfill({ json: {} }));
      await page.route('**/scryfall-sets.json', r => r.fulfill({ json: {} }));
      await page.route('**/api.scryfall.com/**', r => r.abort());
      await page.route('**/cards.scryfall.io/**', r => r.abort());
      await page.addInitScript(() => localStorage.setItem('phase-preferences', JSON.stringify({ version: 41, state: { language: 'en', animationSpeedMultiplier: 0, nativeEngineEnabled: false, priorityPassingMode: 'FullControl' } })));
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: 'Load Game State', exact: true }).click({ timeout: 60000 });
      await page.getByRole('textbox').fill(JSON.stringify(fixture.state));
      await page.getByRole('button', { name: 'Load', exact: true }).click();
      await page.getByTestId('player-area-0').waitFor({ state: 'visible', timeout: 90000 });
      row.url = page.url();
      row.text = (await page.locator('body').innerText()).slice(0, 8000);
      row.screenshot = `phase-${viewport.width}x${viewport.height}.png`;
      await page.screenshot({ path: resolve(output, row.screenshot) });
      row.status = 'board-rendered';
      if (row.errors.length) throw new Error(`Browser errors: ${row.errors.join('; ')}`);
    } catch (error) {
      row.status = 'error';
      row.error = String(error);
      row.text = (await page.locator('body').innerText().catch(() => '')).slice(0, 8000);
      await page.screenshot({ path: resolve(output, `phase-${viewport.width}x${viewport.height}-failure.png`) }).catch(() => {});
    } finally { await context.close(); }
  }
} finally {
  await browser.close();
  await writeFile(resolve(output, 'manifest.json'), JSON.stringify({ fixtureSha256: createHash('sha256').update(raw).digest('hex'), browser: browser.version(), source: `Phase checkout ${process.env.PHASE_ORIGINAL_COMMIT ?? 'unverified'}`, limitation: 'Imported an older synthetic native state via the original client UI, with a minimal database and no remote art; restored equivalence and interaction are not yet verified.', results }, null, 2));
}
console.log(JSON.stringify(results, null, 2));
if (results.some(r => r.status !== 'board-rendered')) process.exitCode = 1;
