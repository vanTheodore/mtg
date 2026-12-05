// Fail closed on the built product: a successful Vite build alone does not
// prove the browser can import the bundled worker or initialize the real WASM.
import { chromium } from 'playwright-core';
import { mkdir } from 'node:fs/promises';
const base = process.env.MESA_PRODUCTION_URL ?? 'http://127.0.0.1:4176';
const out = process.env.MESA_PRODUCTION_EVIDENCE ?? 'test-results/production-smoke';
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('requestfailed', r => { if (r.url().startsWith(base)) errors.push(`${r.url()}: ${r.failure()?.errorText}`); });
try {
  await page.route('**/api.scryfall.com/**', route => route.abort());
  await page.goto(base);
  await page.getByRole('button', { name: 'Iniciar partida' }).click();
  await page.waitForFunction(() => document.querySelector('.app')?.getAttribute('data-waiting') === 'MulliganDecision', null, { timeout: 90000 });
  await page.locator('section[aria-label^="Tu mano"] [data-card-id]').first().waitFor({ state: 'visible', timeout: 30000 });
  const before = Number(await page.locator('.app').getAttribute('data-actions-applied'));
  await page.getByRole('button', { name: 'Conservar mano' }).first().click();
  await page.waitForFunction(n => Number(document.querySelector('.app')?.getAttribute('data-actions-applied')) > n, before, { timeout: 30000 });
  if (errors.length) throw new Error(`Errores del navegador: ${errors.join('; ')}`);
  console.log(`Production worker initialized real WASM and accepted a UI mulligan response (before=${before}).`);
} catch (error) {
  await page.screenshot({ path: `${out}/failure.png` }).catch(() => {});
  console.error(`Production smoke failed; alerts=${JSON.stringify(await page.locator('[role="alert"]').allTextContents().catch(() => []))}; errors=${JSON.stringify(errors)}`);
  throw error;
} finally { await browser.close(); }
