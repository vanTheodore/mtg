// Presentation microbenchmark, not an engine/game benchmark. Run against an
// already running Vite server: PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=... node
// scripts/benchmark-tabletop.mjs [baseURL] [output.json]. No timing gate.
import { chromium } from 'playwright-core';
import { writeFile } from 'node:fs/promises';
const baseURL = process.argv[2] ?? 'http://127.0.0.1:5173';
const output = process.argv[3] ?? 'tabletop-benchmark.json';
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
const results = [];
try {
  for (const viewport of [{ width: 320, height: 800 }, { width: 1440, height: 900 }]) {
    const page = await browser.newPage({ viewport, reducedMotion: 'reduce' });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    await page.route('**/api.scryfall.com/**', route => route.abort());
    await page.goto(`${baseURL}/stress?hand=30&tokens=60&mirror=1`);
    await page.getByRole('button', { name: /Expandir grupo Soldier Token × 60/ }).first().waitFor();
    const dom = () => page.evaluate(() => ({ total: document.querySelectorAll('*').length, cards: document.querySelectorAll('[data-card-id]').length }));
    const collapsed = await dom();
    const samples = [];
    const mutationCounts = [];
    const rendering = [];
    const heapCollapsed = await cdp.send('Runtime.getHeapUsage');
    for (let i = 0; i < 12; i++) {
      const metricsBefore = await cdp.send('Performance.getMetrics');
      const sample = await page.evaluate(async () => {
        const button = [...document.querySelectorAll('button')].find(el => el.textContent?.includes('Expandir grupo Soldier Token'));
        if (!button) throw new Error('missing expand button');
        let added = 0, removed = 0;
        const observer = new MutationObserver(records => { for (const r of records) { added += r.addedNodes.length; removed += r.removedNodes.length; } });
        observer.observe(document.querySelector('[data-testid="stress-page"]'), { childList: true, subtree: true });
        const start = performance.now();
        button.click();
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const elapsed = performance.now() - start;
        observer.disconnect();
        return { elapsed, added, removed };
      });
      const metricsAfter = await cdp.send('Performance.getMetrics');
      const get = (m, name) => m.metrics.find(entry => entry.name === name)?.value ?? null;
      const delta = name => { const a = get(metricsAfter, name), b = get(metricsBefore, name); return a === null || b === null ? null : a - b; };
      rendering.push({ layoutSeconds: delta('LayoutDuration'), styleSeconds: delta('RecalcStyleDuration'), scriptSeconds: delta('ScriptDuration') });
      if (i === 0) results.push({ viewport, collapsed, expanded: await dom(), heapCollapsed, heapExpanded: await cdp.send('Runtime.getHeapUsage'), samples, mutationCounts, rendering });
      samples.push(sample.elapsed);
      mutationCounts.push({ added: sample.added, removed: sample.removed });
      await page.getByRole('button', { name: 'Agrupar Soldier Token' }).first().click();
      await page.getByRole('button', { name: /Expandir grupo Soldier Token × 60/ }).first().waitFor();
    }
    await page.close();
  }
  const report = { timestamp: new Date().toISOString(), browser: browser.version(), baseURL, environment: 'Vite development server; /stress synthetic fixture; no engine or Scryfall', method: 'Programmatic expand click to second animation frame, 12 iterations, includes frame scheduling; not input latency. DOM totals include both seats and hand. CDP Performance duration deltas are renderer-wide and seconds; heap is V8 used/total only, without forced GC and excludes WASM/GPU/browser memory.', results };
  await writeFile(output, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
} finally { await browser.close(); }
