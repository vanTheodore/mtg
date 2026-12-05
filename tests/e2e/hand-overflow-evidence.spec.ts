import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

type HandEvidence = {
  viewport: { width: number; height: number };
  scroll: { scrollWidth: number; clientWidth: number; scrollLeft: number; left: number; right: number };
  controls: boolean;
  hint: boolean;
  faces: Array<{ left: number; right: number; width: number; fullyVisible: boolean }>;
  layoutSaysOverflow: boolean;
  clippedFaceCount: number;
};

/**
 * Diagnostic evidence, not a proposed fix. CSS transforms/absolute card tools
 * can inflate scrollWidth even when every *face* is visible. Conversely a
 * rotated face might clip without changing the scroll metric as expected.
 * Record both signals before changing Hand.svelte's scroll controls.
 */
async function persistEvidence(page: Page, testInfo: TestInfo, label: string, evidence: unknown) {
  const dir = join(testInfo.project.outputDir, 'hand-evidence');
  await mkdir(dir, { recursive: true });
  const jsonPath = join(dir, label + '.json');
  const screenshotPath = join(dir, label + '.png');
  await writeFile(jsonPath, JSON.stringify(evidence, null, 2));
  await page.screenshot({ path: screenshotPath, fullPage: true });
  await testInfo.attach(label + '.json', { path: jsonPath, contentType: 'application/json' });
  await testInfo.attach(label + '.png', { path: screenshotPath, contentType: 'image/png' });
}

async function scrollerScrollLeft(zone: import('@playwright/test').Locator): Promise<number> {
  return zone.locator('.hand-scroll').evaluate((el) => el.scrollLeft);
}

/** Measure the inline fan or horizontal scroller actually rendered by Hand. */
async function measureHand(page: Page): Promise<HandEvidence> {
  return page.evaluate(() => {
    const zone = document.querySelector<HTMLElement>('.hand-zone');
    const scroll = zone?.querySelector<HTMLElement>('.hand-scroll');
    if (!zone || !scroll) throw new Error('Hand DOM was not mounted');
    const bounds = scroll.getBoundingClientRect();
    const faces = [...scroll.querySelectorAll<HTMLElement>('.hand-card .card')].map((face) => {
      const rect = face.getBoundingClientRect();
      return { left: rect.left, right: rect.right, width: rect.width,
        fullyVisible: rect.left >= bounds.left - 2 && rect.right <= bounds.right + 2 };
    });
    return {
      viewport: { width: innerWidth, height: innerHeight },
      scroll: { scrollWidth: scroll.scrollWidth, clientWidth: scroll.clientWidth,
        scrollLeft: scroll.scrollLeft, left: bounds.left, right: bounds.right },
      controls: zone.querySelectorAll('.scroll-controls button').length === 2,
      hint: !!zone.querySelector('.more-hint'),
      faces,
      layoutSaysOverflow: scroll.scrollWidth > scroll.clientWidth + 2,
      clippedFaceCount: faces.filter((face) => !face.fullyVisible).length
    };
  });
}

for (const [width, height] of [[1440, 900], [390, 844]] as const) {
  for (const count of [4, 30] as const) {
    test(`Hand overflow diagnostic: ${count} cards at ${width}×${height}`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height });
      await page.route('**/api.scryfall.com/**', (route) => route.abort());
      await page.goto(`/stress?hand=${count}&tokens=0&mirror=1`);
      const zone = page.locator('.hand-zone').first();
      const cards = zone.locator('.hand-card .card');
      const scroller = zone.locator('.hand-scroll');
      await expect(cards).toHaveCount(count);
      await scroller.scrollIntoViewIfNeeded();
      const initial = await measureHand(page);
      // Packed hands scroll rather than squeezing targets into unusable strips.
      if (count === 30) {
        const scrollable = await scroller.evaluate((el) => el.classList.contains('scrollable'));
        if (scrollable) expect(initial.layoutSaysOverflow).toBe(true);
        const last = cards.last();
        // Focus is a real keyboard navigation path; Chromium scrolls the card
        // into its scrollport. The final card must also receive a pointer hit.
        await last.focus();
        await expect(last).toBeFocused();
        if (scrollable) await expect.poll(() => scrollerScrollLeft(zone)).toBeGreaterThan(0);
        await last.scrollIntoViewIfNeeded();
        expect(await last.evaluate((face) => {
          const r = face.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return !!hit && face.contains(hit);
        }), 'la última carta no recibe el puntero').toBe(true);
      }
      const rightmost = await measureHand(page);
      await scroller.evaluate((el) => { el.scrollLeft = 0; });
      const restored = await measureHand(page);
      expect(restored.faces).toHaveLength(count);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
      const evidence = { initial, rightmost, restored };
      console.log('MESA_HAND_OVERFLOW_EVIDENCE ' + JSON.stringify({ width, height, count, ...evidence }));
      await persistEvidence(page, testInfo, `hand-overflow-${width}-${count}`, evidence);
    });
  }
}

test('Hand overflow diagnostic: react to viewport resize without remounting', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/api.scryfall.com/**', (route) => route.abort());
  await page.goto('/stress?hand=4&tokens=0&mirror=1');
  const zone = page.locator('.hand-zone');
  await expect(zone.locator('.hand-card')).toHaveCount(4);
  const initialNode = await zone.elementHandle();
  const desktop = await measureHand(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const mobile = await measureHand(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const restored = await measureHand(page);
  expect(await zone.evaluate((node, old) => node === old, initialNode)).toBe(true);
  for (const sample of [desktop, mobile, restored]) expect(sample.faces).toHaveLength(4);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  const evidence = { desktop, mobile, restored };
  console.log('MESA_HAND_RESIZE_EVIDENCE ' + JSON.stringify(evidence));
  await persistEvidence(page, testInfo, 'hand-resize-without-remount', evidence);
});

test('Hand contextual toolbar diagnostic: rendered pointer target inside scrollport', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/api.scryfall.com/**', (route) => route.abort());
  await page.goto('/stress?hand=4&tokens=0&mirror=1');

  const card = page.locator('.hand-zone .hand-card').first();
  const face = card.locator('.card');
  const toolbar = card.locator('.card-tools');
  await expect(face).toBeVisible();
  await face.focus();
  await expect(face).toBeFocused();
  await expect(toolbar).toBeVisible();
  // The toolbar fades in over 120ms (`transition: opacity .12s`). Measuring
  // during that fade recorded 0.16–0.85 and failed a test whose actual claim
  // is "the target is reachable and steady", not "the first animation frame
  // equals 1". Wait for the transition to finish before reading geometry.
  await expect(toolbar).toHaveCSS('opacity', '1');

  // Chromium's actual hit-test reveals clipping even when an element has a
  // nonzero bounding rect and Playwright considers it "visible".
  const evidence = await page.evaluate(() => {
    const scroll = document.querySelector<HTMLElement>('.hand-zone .hand-scroll');
    const tools = scroll?.querySelector<HTMLElement>('.hand-card .card-tools');
    const inspect = tools?.querySelector<HTMLButtonElement>('button.inspect');
    if (!scroll || !tools || !inspect) throw new Error('Card tools are missing');
    const scrollRect = scroll.getBoundingClientRect();
    const toolsRect = tools.getBoundingClientRect();
    const buttonRect = inspect.getBoundingClientRect();
    const x = buttonRect.left + buttonRect.width / 2;
    const y = buttonRect.top + buttonRect.height / 2;
    const hit = document.elementFromPoint(x, y);
    return {
      overflowX: getComputedStyle(scroll).overflowX,
      overflowY: getComputedStyle(scroll).overflowY,
      toolbarPosition: getComputedStyle(tools).position,
      toolbarOpacity: getComputedStyle(tools).opacity,
      scrollRect: scrollRect.toJSON(),
      toolsRect: toolsRect.toJSON(),
      buttonRect: buttonRect.toJSON(),
      buttonInsideScrollport: x >= scrollRect.left && x <= scrollRect.right
        && y >= scrollRect.top && y <= scrollRect.bottom,
      pointerHitsToolbar: !!hit && tools.contains(hit),
      hitTag: hit?.tagName ?? null
    };
  });
  console.log('MESA_HAND_TOOLBAR_EVIDENCE ' + JSON.stringify(evidence));
  await persistEvidence(page, testInfo, 'hand-toolbar-scrollport-1440', evidence);

  // A non-clipping fan may place the toolbar above its bounds. In a clipping
  // scrollport it must be inside; in either case hit testing and a real click
  // below prove the control is actually reachable.
  expect(evidence.toolbarOpacity).toBe('1');
  if (evidence.overflowY !== 'visible') expect(evidence.buttonInsideScrollport).toBe(true);
  expect(evidence.pointerHitsToolbar).toBe(true);
  // A real mouse click (not a forced dispatch) must open the inspect dialog.
  await page.mouse.click(
    evidence.buttonRect.x + evidence.buttonRect.width / 2,
    evidence.buttonRect.y + evidence.buttonRect.height / 2
  );
  await expect(page.getByRole('dialog', { name: 'Carta ampliada' })).toBeVisible();
});
