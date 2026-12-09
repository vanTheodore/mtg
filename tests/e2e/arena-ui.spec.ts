import { expect, test } from '@playwright/test';

// The old classic/arena switch described two implementations that no longer
// exist. Persisted values must not change the single Phase surface; appearance
// preferences must still work and persist.
test('la mesa única ignora la preferencia clásica antigua y conserva el tema', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('mesa:boardStyle', 'classic'));
  await page.goto('/');
  await expect(page.locator('.arena-surface')).toHaveCount(1);
  const painting = page.locator('.arena-surface .arena-art');
  await expect(painting).toHaveAttribute('src', '/phase/arenas/angelic-sky-topdown.webp');
  await expect.poll(() => painting.evaluate((e) => (e as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await expect(page.getByRole('combobox', { name: 'Estilo del tablero' })).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Tema' }).selectOption('light');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('.arena-surface')).toHaveCount(1);
});

test('el tutorial comparte el fondo de Phase sin desbordar cinco anchos', async ({ page }) => {
  await page.goto('/aprender');
  await expect(page.locator('.arena-surface')).toHaveAttribute('data-mana', 'white');
  await expect(page.getByRole('heading', { name: 'Mi primera partida' })).toBeVisible();
  for (const width of [320, 375, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: width < 500 ? 800 : 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  }
});

test('la banda de fases refleja el snapshot de Phase durante una partida', async ({ page }) => {
  // Freeze the restored window so automatic priority cannot raise a handoff
  // while the phase disclosure is being opened.
  await page.addInitScript(() => localStorage.setItem('mesa:autoPass', 'off'));
  await page.goto('/?e2e-scenario=priority-empty');
  const track = page.locator('.desktop-phase-track');
  await expect(track).toBeVisible({ timeout: 30_000 });
  await track.locator('summary').click();
  const phases = track.locator('.stop-bar');
  await expect(phases).toBeVisible();
  await expect(phases.locator('ol > li')).toHaveCount(12);
  await expect(phases).toContainText('Turno');
  await expect.poll(() => phases.getAttribute('data-current-phase')).not.toBe('');
  const current = await phases.getAttribute('data-current-phase');
  await expect(phases.locator(`[data-step="${current}"]`)).toHaveAttribute('aria-current', 'step');
  await expect(page.locator('.app')).toHaveAttribute('data-phase', current!);
});

test('las cinco pinturas de Phase están en el build y son WebP reales', async ({ request }) => {
  for (const painting of ['angelic-sky-topdown.webp', 'ocean-temple-topdown.webp', 'moon-coven-topdown.webp', 'molten-topdown.webp', 'elderwood-topdown.webp']) {
    const response = await request.get('/phase/arenas/' + painting);
    expect(response.ok(), painting).toBe(true);
    expect(response.headers()['content-type'], painting).toContain('image/webp');
    expect((await response.body()).length, painting).toBeGreaterThan(100_000);
  }
});

test('los dos campos y las decisiones permanecen disponibles en escritorio y móvil', async ({ page }) => {
  await page.route('**/api.scryfall.com/**', route => route.abort());
  await page.addInitScript(() => localStorage.setItem('mesa:autoPass', 'off'));
  await page.goto('/?e2e-scenario=priority-empty');
  await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'Priority', { timeout: 30_000 });
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 800 }]) {
    await page.setViewportSize(viewport);
    await expect(page.locator('section.battlefield[data-side="opponent"]')).toBeVisible();
    await expect(page.locator('section.battlefield[data-side="player"]')).toBeVisible();
    const decision = page.locator('section[aria-label="Decisión pendiente"]');
    await expect(decision).toBeVisible();
    const primary = decision.locator('[data-decision-primary]').first();
    await expect(primary).toBeVisible();
    const hit = await primary.evaluate(el => {
      const r = el.getBoundingClientRect();
      const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return !!e && (el === e || el.contains(e));
    });
    expect(hit, `la acción principal está tapada a ${viewport.width}px`).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  }
});
