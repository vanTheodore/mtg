import { expect, test } from '@playwright/test';

test.describe('volver a la mesa durante decisiones', () => {
  test.use({ hasTouch: true });
  for (const viewport of [{ width: 320, height: 844 }, { width: 844, height: 390 }, { width: 1440, height: 900 }]) {
    for (const scenario of ['optional-decision', 'obligatory-decision']) {
      test(`${scenario}: control alcanzable a ${viewport.width}×${viewport.height}`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await page.addInitScript(() => localStorage.setItem('mesa:autoPass', 'off'));
        await page.route('**/api.scryfall.com/**', route => route.abort());
        await page.goto(`/?e2e-scenario=${scenario}`);
        await expect(page.locator('.app')).toHaveAttribute('data-waiting', scenario === 'optional-decision' ? 'OptionalEffectChoice' : 'KeepExactPermanentsChoice', { timeout: 30000 });
        const tracks = await page.locator('.phase-tabletop').evaluate(el => getComputedStyle(el).gridTemplateRows.split(' ').filter(Boolean));
        expect(tracks, 'el tablero conserva los tres tracks de Phase también en pantallas bajas').toHaveLength(3);
        if (scenario === 'obligatory-decision') {
          // Phase presents this choice directly on the field; there is no
          // obscuring modal to peek through. Verify the real candidates can be
          // reached and toggled without dispatching until confirmation.
          await expect(page.locator('[data-peek-toggle]')).toHaveCount(0);
          const cards = page.locator('section.battlefield [data-card-id][data-targetable="true"]');
          await expect(cards).toHaveCount(3);
          // As in Phase, a small group initially overlaps. Expand it through
          // its real group control before reaching each individual candidate.
          const group = cards.first().locator('xpath=ancestor::*[@data-group-ids][1]');
          if (await group.getAttribute('data-phase-group-mode') === 'staggered') {
            await group.getByRole('button', {name:/Expandir grupo/}).tap();
            await expect(group).toHaveAttribute('data-phase-group-mode', 'expanded');
          }
          const before = await page.locator('.app').getAttribute('data-actions-applied');
          for (const card of await cards.all()) {
            await card.scrollIntoViewIfNeeded();
            await expect(card).toBeVisible();
            await card.tap({timeout: 10000});
            await expect(card).toHaveAttribute('aria-pressed', 'true');
            await card.tap({timeout: 10000});
            await expect(card).toHaveAttribute('aria-pressed', 'false');
          }
          expect(await page.locator('.app').getAttribute('data-actions-applied')).toBe(before);
          await expect(page.locator('[data-board-choice] button.primary')).toBeDisabled();
          return;
        }
        const toggle = page.locator('[data-peek-toggle]');
        const box = await toggle.boundingBox();
        expect(box).not.toBeNull();
        expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(44);
        expect(await toggle.evaluate(el => {
          const r = el.getBoundingClientRect(), target = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return target === el || el.contains(target);
        })).toBe(true);
        await toggle.tap();
        await expect(toggle).toHaveAttribute('aria-pressed', 'true');
        await toggle.tap();
        await expect(toggle).toHaveAttribute('aria-pressed', 'false');
        await expect(page.locator('section[aria-label="Decisión pendiente"] .decision-inner')).toBeVisible();
      });
    }
  }
});
