// Differential presentation laboratory for the Mesa clients. The upstream
// Phase client has a different WASM adapter and is NOT simulated here.
// See docs/evidence/phase-experience/README.md for prerequisites and limits.
import { chromium } from 'playwright-core';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const before = process.env.MESA_BEFORE_URL ?? 'http://127.0.0.1:5174';
const after = process.env.MESA_AFTER_URL ?? 'http://127.0.0.1:5173';
const output = resolve(process.env.MESA_LAB_OUTPUT ?? '/tmp/mesa-experience-lab');
const profiles = [
  { width: 1920, height: 1080 }, { width: 1024, height: 768 }, { width: 390, height: 844 }
];
const requested = process.env.MESA_LAB_PROFILE;
const sizes = requested ? profiles.filter(p => `${p.width}x${p.height}` === requested) : profiles;
if (!sizes.length) throw new Error('Unknown MESA_LAB_PROFILE');
const fixture = resolve('static/e2e-scenarios/declare-blockers.json');
const wasm = resolve('static/wasm-e2e/mtg_engine_wasm_e2e.wasm');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const stable = value => value === null || typeof value !== 'object' ? JSON.stringify(value)
  : Array.isArray(value) ? `[${value.map(stable).join(',')}]`
  : `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
await mkdir(output, { recursive: true });
const report = {
  fixture: 'declare-blockers', seed: 42,
  wasmSha256: sha(await readFile(wasm)), fixtureSha256: sha(await readFile(fixture)),
  clients: { before, after }, browser: null, rows: [],
  scope: 'Same E2E WASM and fixture intercepted for both Mesa clients; Phase original not measured. Hashes compare full engine state, legal actions, derived views and viewer; different hashes are NOT equivalent.'
};
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
report.browser = browser.version();
try {
  for (const size of sizes) for (const theme of ['light', 'dark']) for (const [client, base] of Object.entries(report.clients)) {
    const row = { client, viewport: size, theme, checkpoint: 'initial', status: 'error' };
    report.rows.push(row);
    const touch = size.width <= 500;
    const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1, colorScheme: theme, reducedMotion: 'reduce', locale: 'es-419', hasTouch: touch, isMobile: touch });
    const page = await context.newPage();
    try {
      await page.addInitScript(({ theme }) => {
        localStorage.setItem('mesa:theme', theme);
        localStorage.setItem('mesa:autoPass', 'off');
        localStorage.setItem('mesa:handoffMode', 'turn');
        const OriginalWorker = window.Worker;
        window.Worker = class extends OriginalWorker {
          constructor(url, options) {
            super(url, options);
            this.addEventListener('message', event => {
              const reply = event.data?.reply;
              if (reply?.ok && reply.state && reply.legal) window.__labReply = reply;
            });
          }
        };
      }, { theme });
      await page.route('**/wasm-e2e/mtg_engine_wasm_e2e.wasm', route => route.fulfill({ path: wasm, contentType: 'application/wasm' }));
      await page.route('**/e2e-scenarios/declare-blockers.json', route => route.fulfill({ path: fixture, contentType: 'application/json' }));
      await page.route('**/api.scryfall.com/**', route => route.abort());
      await page.route('**/cards.scryfall.io/**', route => route.abort());
      await page.goto(`${base}/?e2e-scenario=declare-blockers`);
      await page.waitForFunction(() => {
        const a = document.querySelector('.app');
        return a?.getAttribute('data-waiting') === 'DeclareBlockers' && a.getAttribute('data-busy') === 'false' && a.getAttribute('data-priority-sync-pending') === 'false' && window.__labReply?.state?.waiting_for?.type === 'DeclareBlockers';
      }, null, { timeout: 45_000 });
      // A real privacy barrier is part of the UI, never bypass it.
      const handoff = page.locator('.handoff');
      if (await handoff.isVisible()) await handoff.getByRole('button').click();
      await page.waitForTimeout(300);
      const snapshot = await page.evaluate(() => {
        const r = window.__labReply;
        return { state: r.state, legal: r.legal, derived: r.derived, viewer: r.viewer };
      });
      row.snapshotSha256 = sha(stable(snapshot));
      row.viewer = snapshot.viewer;
      row.waiting = snapshot.state.waiting_for.type;
      row.revision = await page.locator('.app').getAttribute('data-revision');
      row.file = `${client}-${size.width}x${size.height}-${theme}-initial.jpg`;
      await page.screenshot({ path: resolve(output, row.file), type: 'jpeg', quality: 85 });
      row.status = 'captured';
      if (process.env.MESA_LAB_INTERACT === '1') {
        row.interaction = { status: 'error', steps: [] };
        const sequence = row.interaction;
        try {
          // A pointer click on each actual game card, followed by the exposed
          // confirmation control; no DOM click() and no direct engine calls.
          const blocker = page.locator('section.battlefield[data-side="player"] [data-card-id="2"]');
          const attacker = page.locator('section.battlefield[data-side="opponent"] [data-card-id="1"]');
          sequence.modality = touch ? 'touch' : 'mouse';
          if (touch) await blocker.tap({ timeout: 5000 }); else await blocker.click({ timeout: 5000 });
          sequence.steps.push('selected blocker 2');
          if (touch) await attacker.tap({ timeout: 5000 }); else await attacker.click({ timeout: 5000 });
          sequence.steps.push('selected attacker 1');
          const confirm = page.getByRole('button', { name: /Confirmar bloqueos/ }).first();
          await confirm.waitFor({ state: 'visible', timeout: 5000 });
          sequence.draftFile = `${client}-${size.width}x${size.height}-${theme}-draft.jpg`;
          await page.screenshot({ path: resolve(output, sequence.draftFile), type: 'jpeg', quality: 85 });
          const revision = Number(await page.locator('.app').getAttribute('data-actions-applied'));
          if (touch) await confirm.tap({ timeout: 5000 }); else await confirm.click({ timeout: 5000 });
          await page.waitForFunction(n => Number(document.querySelector('.app')?.getAttribute('data-actions-applied')) > n, revision, { timeout: 15000 });
          sequence.steps.push('confirmed; engine revision advanced');
          sequence.blockerTarget = await page.evaluate(() => window.__labReply?.state?.combat?.blocker_to_attacker?.['2'] ?? null);
          sequence.status = Array.isArray(sequence.blockerTarget) && sequence.blockerTarget.length === 1 && sequence.blockerTarget[0] === 1
            ? 'engine-assignment-confirmed' : 'engine-advanced-unverified-assignment';
          sequence.finalWaiting = await page.locator('.app').getAttribute('data-waiting');
          sequence.finalFile = `${client}-${size.width}x${size.height}-${theme}-after-confirm.jpg`;
          await page.screenshot({ path: resolve(output, sequence.finalFile), type: 'jpeg', quality: 85 });
        } catch (error) { sequence.error = String(error).slice(0, 500); }
      }
    } catch (error) {
      row.error = String(error).slice(0, 500);
    } finally { await context.close(); }
    console.log(JSON.stringify(row));
  }
} finally { await browser.close(); }
report.comparisons = sizes.flatMap(size => ['light', 'dark'].map(theme => {
  const rows = report.rows.filter(row => row.viewport.width === size.width && row.theme === theme);
  return { viewport: size, theme, comparable: rows.length === 2 && rows.every(r => r.status === 'captured') && rows[0].snapshotSha256 === rows[1].snapshotSha256 };
}));
await writeFile(resolve(output, 'manifest.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`Manifest: ${output}/manifest.json`);
if (report.rows.some(row => row.status !== 'captured' || (process.env.MESA_LAB_INTERACT === '1' && row.interaction?.status !== 'engine-assignment-confirmed')) || report.comparisons.some(pair => !pair.comparable)) process.exitCode = 1;
