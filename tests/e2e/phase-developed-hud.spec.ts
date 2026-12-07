import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

// This fixed synthetic game was originally generated through Phase actions and
// is restored by the E2E WASM, not built from fabricated component props.
for (const viewport of [{width:320,height:844}, {width:390,height:844}, {width:1440,height:900}]) {
  test(`el HUD propio permanece visible sobre la mano en la partida desarrollada (${viewport.width})`, async ({page}) => {
    const fixture = JSON.parse(await readFile('tests/e2e/fixtures/mirror-developed.json', 'utf8'));
    await page.setViewportSize(viewport);
    await page.addInitScript(() => { localStorage.setItem('mesa:autoPass','off'); localStorage.setItem('mesa:handoffMode','turn'); });
    await page.route('**/api.scryfall.com/**', route => route.abort());
    await page.route('**/e2e-scenarios/mirror-developed.json', route => route.fulfill({json:{...fixture,id:'mirror-developed'}}));
    await page.goto('/?e2e-scenario=mirror-developed');
    await expect(page.locator('.app')).toHaveAttribute('data-waiting','DeclareAttackers',{timeout:90_000});
    const life = page.locator('.seat-hud[data-player-id="0"] .life');
    await expect(life).toBeVisible();
    await expect(life).toBeInViewport();
    await expect.poll(() => life.evaluate(element => {
      const r=element.getBoundingClientRect();
      const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
      return Boolean(hit && (hit===element || element.contains(hit)));
    })).toBe(true);
  });
}
