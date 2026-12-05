// Production-build presentation experiment. The caller supplies two production
// preview URLs; this does not start servers or access the engine. Unlike the
// earlier microbenchmark, the expand input is a trusted Playwright pointer.
import { chromium } from 'playwright-core';
import { writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
const urls = { before: process.env.MESA_BEFORE_URL ?? 'http://127.0.0.1:4175', after: process.env.MESA_AFTER_URL ?? 'http://127.0.0.1:4176' };
const output = process.argv[2] ?? 'test-results/production-input.json';
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
const results = [];
try {
  for (const [client, url] of Object.entries(urls)) for (const viewport of [{ width: 320, height: 800 }, { width: 1440, height: 900 }]) {
    const page = await browser.newPage({ viewport, reducedMotion: 'reduce', serviceWorkers: 'block' });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    await page.route('**/api.scryfall.com/**', r => r.abort());
    await page.goto(`${url}/stress?hand=30&tokens=60&mirror=1`);
    // Baseline names this control after the token; the new UI uses an
    // explicit Expandir/Agrupar accessible name. Both expose the same toggle.
    const toggle = page.locator('button.group-toggle').filter({ hasText: /Soldier Token/ }).first();
    const expand = toggle.locator('xpath=self::button[@aria-expanded="false"]');
    await expand.waitFor();
    const collapsed = await page.evaluate(() => ({ total: document.querySelectorAll('*').length, cards: document.querySelectorAll('[data-card-id]').length }));
    const heapCollapsed = await cdp.send('Runtime.getHeapUsage');
    const samples = [];
    let expanded, heapExpanded;
    for (let i = 0; i < 20; i++) {
      await expand.evaluate((button) => {
        const previous = [...document.querySelectorAll('[data-card-id]')];
        let added = 0, removed = 0;
        const observer = new MutationObserver(records => { for (const r of records) { added += r.addedNodes.length; removed += r.removedNodes.length; } });
        observer.observe(document.querySelector('[data-testid="stress-page"]'), { childList: true, subtree: true });
        window.__inputBench = new Promise(resolve => {
          button.addEventListener('click', e => {
            const eventTime = e.timeStamp;
            requestAnimationFrame(() => requestAnimationFrame(() => {
              observer.disconnect();
              resolve({ trusted: e.isTrusted, clickToSecondFrameMs: performance.now() - eventTime, added, removed, retainedCardElements: previous.filter(n => n.isConnected).length, previousCardElements: previous.length });
            }));
          }, { once: true });
        });
      });
      const before = await cdp.send('Performance.getMetrics');
      const start = performance.now();
      await expand.click();
      const sample = await page.evaluate(() => window.__inputBench);
      sample.driverElapsedMs = performance.now() - start;
      const after = await cdp.send('Performance.getMetrics');
      const value = (metrics, name) => metrics.metrics.find(x => x.name === name)?.value ?? null;
      const delta = name => { const a = value(after, name), b = value(before, name); return a === null || b === null ? null : a - b; };
      sample.layoutSeconds = delta('LayoutDuration'); sample.styleSeconds = delta('RecalcStyleDuration'); sample.scriptSeconds = delta('ScriptDuration');
      if (!sample.trusted) throw Error('El evento de entrada no era confiable');
      samples.push(sample);
      if (i === 0) {
        expanded = await page.evaluate(() => ({ total: document.querySelectorAll('*').length, cards: document.querySelectorAll('[data-card-id]').length }));
        heapExpanded = await cdp.send('Runtime.getHeapUsage');
      }
      await toggle.locator('xpath=self::button[@aria-expanded="true"]').click();
      await expand.waitFor();
    }
    results.push({ client, url, viewport, collapsed, expanded, heapCollapsed, heapExpanded, samples });
    await page.close();
  }
} finally { await browser.close(); }
await writeFile(output, JSON.stringify({ browser: browser.version(), timestamp: new Date().toISOString(), environment: 'Vite production preview, synthetic /stress, Scryfall disabled, no engine', method: '20 trusted Playwright pointer clicks per configuration; event timestamp to second animation frame; renderer-wide CDP deltas; retained pre-existing card nodes; V8 heap without GC, not total memory. No input-delay attribution and not end-to-end game performance.', results }, null, 2));
console.log(`Saved ${output}`);
