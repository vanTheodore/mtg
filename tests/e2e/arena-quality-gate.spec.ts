import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { captureViewportEvidence } from './support/viewport-evidence.ts';

/**
 * Arena 1.0 — puerta de calidad permanente (M3 del issue #42).
 *
 * Cinco anchos, un solo guion, todas las formas de entrada que el producto
 * promete:
 *
 *   320 / 375 / 390   teléfono (táctil real: `hasTouch`, `isMobile`)
 *   844               teléfono en horizontal (táctil)
 *   768 / 1024        tableta vertical y horizontal (táctil)
 *   1440              escritorio (ratón y teclado)
 *
 * En cada ancho se exige, en este orden:
 *
 *   1. navegación real a una ruta real (`/stress`, el fixture determinista);
 *   2. sin desbordamiento horizontal del documento;
 *   3. **ratón**: el `elementFromPoint` del centro de una carta cae en la carta
 *      (no en una herramienta encima ni en una capa invisible);
 *   4. **teclado**: se enfoca la carta, `Tab` llega a *su* `Ampliar`, `Enter`
 *      abre el diálogo y `Escape` lo cierra;
 *   5. **táctil** (anchos táctiles): `tap` sobre la herramienta abre el mismo
 *      diálogo;
 *   6. **axe-core**: cero violaciones `critical` o `serious`;
 *   7. evidencia: captura + JSON con `MESA_VIEWPORT_EVIDENCE`.
 *
 * Nada aquí simula reglas: el fixture es presentación y las acciones legales
 * siguen viniendo de Phase en `ui-deck-10e`.
 */

type Profile = {
  width: number;
  height: number;
  label: string;
  touch: boolean;
};

const PROFILES: Profile[] = [
  { width: 320, height: 800, label: 'teléfono 320×800', touch: true },
  { width: 375, height: 812, label: 'teléfono 375×812', touch: true },
  { width: 390, height: 844, label: 'teléfono 390×844', touch: true },
  { width: 768, height: 1024, label: 'tableta 768×1024', touch: true },
  // A phone on its side is a phone: this profile exercises the landscape HUD
  // (Phase decision first, board underneath) with a coarse pointer.
  { width: 844, height: 390, label: 'teléfono horizontal 844×390', touch: true },
  // Tablet/laptop band: the decision shares a row with the stack and the
  // hand is a drawer because the fan does not fit 768px of height.
  { width: 1024, height: 768, label: 'tableta horizontal 1024×768', touch: true },
  { width: 1440, height: 900, label: 'escritorio 1440×900', touch: false }
];

/** The phone hand is a drawer; open it with the real button so the cards are
 *  on screen and touchable, exactly like a player would. */
async function showHand(page: Page) {
  const trigger = page.getByRole('button', {name: /ver toda la mano/});
  await expect(trigger).toBeVisible();
  await trigger.tap();
  await expect(page.getByRole('dialog', {name: /Mano \(/})).toBeVisible();
}

async function persist(testInfo: TestInfo, label: string, data: unknown) {
  const dir = join(testInfo.project.outputDir, 'quality-gate');
  await mkdir(dir, { recursive: true });
  const path = join(dir, `${label}.json`);
  await writeFile(path, JSON.stringify(data, null, 2));
  await testInfo.attach(`${label}.json`, { path, contentType: 'application/json' });
}

for (const profile of PROFILES) {
  test.describe(profile.label, () => {
    test.use({
      viewport: { width: profile.width, height: profile.height },
      hasTouch: profile.touch,
      isMobile: profile.touch
    });

    test('navegación, ratón, teclado, táctil, axe y evidencia', async ({ page }, testInfo) => {
      await page.route('**/api.scryfall.com/**', (route) => route.abort());
      await page.goto('/stress?hand=7&tokens=4&mirror=1&actions=1');
      await expect(page.getByTestId('stress-page')).toBeVisible();

      // 2) The document never scrolls sideways at any promised width.
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      expect(overflow, `desbordamiento horizontal a ${profile.width}px`).toBeLessThanOrEqual(1);

      // 3) A real pointer hit test: the centre of a battlefield card is the card.
      const fieldCard = page.locator('.battlefield [data-card-id]').first();
      const group = fieldCard.locator('xpath=ancestor::*[@data-phase-group-mode][1]');
      if (await group.count() && await group.getAttribute('data-phase-group-mode') === 'staggered') {
        await group.getByRole('button', {name:/Expandir grupo/}).click();
        await expect(group).toHaveAttribute('data-phase-group-mode', 'expanded');
      }
      await fieldCard.scrollIntoViewIfNeeded();
      const hit = await fieldCard.evaluate((card) => {
        const rect = card.getBoundingClientRect();
        const target = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return { tag: target?.tagName ?? null, inside: !!target && (target === card || card.contains(target)) };
      });
      expect(hit.inside, `el centro de la carta no es la carta (${hit.tag}) a ${profile.width}px`).toBe(true);

      // 4) Keyboard: card -> its own Ampliar -> dialog -> Escape.
      // Use the real drawer on touch profiles and the fan on desktop.
      if (profile.touch) await showHand(page);
      const handCard = page.locator(profile.touch ? '.hand-drawer .drawer-card' : '.hand-zone .hand-card').first();
      const face = handCard.locator('[data-card-id]').first();
      const inspect = handCard.getByRole('button', { name: /^Ampliar / });
      await face.focus();
      await expect(face).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(inspect).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('dialog', { name: 'Carta ampliada' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: 'Carta ampliada' })).toBeHidden();

      // 5) Touch: the same control answers a finger, without hover.
      if (profile.touch) {
        // Inspecting closes the drawer; reopen it and reveal the same tool.
        await showHand(page);
        await face.focus();
        await inspect.tap();
        await expect(page.getByRole('dialog', { name: 'Carta ampliada' })).toBeVisible();
        // Scoped to the dialog: the phone drawer also has a close control and
        // `getByRole` matches names by substring by default.
        await page.getByRole('dialog', { name: 'Carta ampliada' }).getByRole('button', { name: /^Cerrar/ }).tap();
        await expect(page.getByRole('dialog', { name: 'Carta ampliada' })).toBeHidden();
      }

      // 6) Accessibility: no serious or critical axe violation anywhere.
      const results = await new AxeBuilder({ page }).analyze();
      const serious = results.violations
        .filter((violation) => violation.impact === 'critical' || violation.impact === 'serious')
        .map((violation) => `${violation.id} (${violation.nodes.length})`);
      expect(serious, `violaciones axe a ${profile.width}px`).toEqual([]);

      // Inspecting from the drawer closes it; the inline fan must still retain
      // all seven identities after both keyboard and touch paths.
      await expect(page.locator('.hand-zone [data-card-id]')).toHaveCount(7);

      // 7) Evidence, with the same marker the rest of the suite uses.
      const evidence = await captureViewportEvidence(
        page,
        `arena-quality-${profile.width}x${profile.height}`,
        {
          fixture: '[data-testid="stress-page"]',
          opponentField: '.battlefield[data-side="opponent"]',
          battlefield: '.battlefield[data-side="player"]',
          hand: '.hand-zone',
          trigger: '.hand-badge'
        }
      );
      expect(evidence.horizontalOverflow).toBeLessThanOrEqual(1);
      if (profile.touch && profile.width <= 640) {
        // The inline fan must remain bounded instead of pushing the rest of the
        // table away; unlike the former closed drawer it displays the cards.
        expect(evidence.elements.hand!.height).toBeLessThan(profile.height * 0.25);
      }
      await page.screenshot({ path: join(testInfo.project.outputDir, 'quality-gate', `arena-${profile.width}.png`), fullPage: false });
      await persist(testInfo, `arena-${profile.width}`, {
        profile,
        overflow,
        hit,
        axe: { serious: serious.length, violations: results.violations.length },
        evidence
      });
    });
  });
}
