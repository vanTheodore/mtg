import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

// Restored genuine Phase position: five identical creatures on each side. A
// group count is both information and the control that exposes individual IDs.
for (const viewport of [{width:390,height:844}, {width:844,height:390}, {width:1440,height:900}]) {
  test(`insignias completas y expansión real en ambos asientos ${viewport.width}×${viewport.height}`, async ({page}) => {
    const fixture = JSON.parse(await readFile('tests/e2e/fixtures/mirror-developed.json','utf8'));
    await page.setViewportSize(viewport);
    await page.addInitScript(() => { localStorage.setItem('mesa:autoPass','off'); localStorage.setItem('mesa:handoffMode','turn'); });
    await page.route('**/api.scryfall.com/**', route => route.abort());
    await page.route('**/e2e-scenarios/mirror-developed.json', route => route.fulfill({json:{...fixture,id:'mirror-developed'}}));
    await page.goto('/?e2e-scenario=mirror-developed');
    await expect(page.locator('.app')).toHaveAttribute('data-waiting','DeclareAttackers',{timeout:90_000});
    // Require all four inner corners and the center to land on the control.
    // A visible rectangle alone misses clipping by ancestor scrollports.
    const group = (side:string) => page.locator(`section.battlefield[data-side="${side}"] [data-zone="creatures"] [data-phase-group-mode]`).first();
    const button = (side:string) => group(side).getByRole('button',{name:/^Expandir grupo/});
    const hits = (side:string) => button(side).evaluate(el => {
      const r=el.getBoundingClientRect();
      return [[.15,.15],[.85,.15],[.15,.85],[.85,.85],[.5,.5]].map(([x,y]) => {
        const node=document.elementFromPoint(r.left+r.width*x,r.top+r.height*y);
        return node===el || Boolean(node && el.contains(node));
      });
    });
    for (const side of ['opponent','player']) {
      await expect(button(side)).toBeVisible();
      expect(await hits(side),`${side}: count badge clipped or occluded`).toEqual([true,true,true,true,true]);
    }
    // Controlled mutation: reinstate the old unconditional clipping. The same
    // hit-test must reject it, otherwise this property is not a useful oracle.
    const mutation = await page.addStyleTag({content:'section.battlefield .front-band { overflow: auto !important; }'});
    const mutated = [...await hits('opponent'), ...await hits('player')];
    expect(mutated).toContain(false);
    await mutation.evaluate(el => el.parentNode?.removeChild(el));
    for (const side of ['opponent','player']) {
      expect(await hits(side),`${side}: mutation cleanup`).toEqual([true,true,true,true,true]);
      await button(side).click();
      await expect(group(side)).toHaveAttribute('data-phase-group-mode','expanded');
    }
  });
}
