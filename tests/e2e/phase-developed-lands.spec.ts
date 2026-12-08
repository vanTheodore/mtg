import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

for(const viewport of [{width:390,height:844},{width:844,height:390},{width:1440,height:900}]) {
  test(`tierras genuinas de ambos asientos son alcanzables tras expandir (${viewport.width})`,async({page})=>{
    const fixture=JSON.parse(await readFile('tests/e2e/fixtures/mirror-developed.json','utf8'));
    await page.setViewportSize(viewport);
    await page.addInitScript(()=>{localStorage.setItem('mesa:autoPass','off');localStorage.setItem('mesa:handoffMode','turn');});
    await page.route('**/api.scryfall.com/**',route=>route.abort());
    await page.route('**/e2e-scenarios/mirror-developed.json',route=>route.fulfill({json:{...fixture,id:'mirror-developed'}}));
    await page.goto('/?e2e-scenario=mirror-developed');
    await expect(page.locator('.app')).toHaveAttribute('data-waiting','DeclareAttackers',{timeout:90_000});
    for(const side of ['opponent','player']) {
      const field=page.locator(`section.battlefield[data-side="${side}"]`);
      const groups=field.locator('[data-zone="lands"] [data-phase-group-mode]');
      const ids=await groups.evaluateAll(nodes=>nodes.flatMap(el=>(el.getAttribute('data-group-ids')??'').split(' ').filter(Boolean)));
      expect(ids.length).toBeGreaterThanOrEqual(10);
      for(const group of await groups.all()) {
        const mode=await group.getAttribute('data-phase-group-mode');
        if(mode==='staggered'||mode==='collapsed') {
          const expand=group.getByRole('button',{name:/^Expandir grupo/});
          await expand.scrollIntoViewIfNeeded(); await expand.click();
          await expect(group).toHaveAttribute('data-phase-group-mode','expanded');
        }
      }
      for(const id of ids) {
        const card=field.locator(`[data-card-id="${id}"]`);
        await expect(card).toHaveCount(1); await card.scrollIntoViewIfNeeded();
        const hit=await card.evaluate(el=>{const r=el.getBoundingClientRect(), n=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {x:r.x,y:r.y,w:r.width,h:r.height,hit:n===el||el.contains(n),obstruction:n?.className};});
        expect(hit.w,`${side} ${id}`).toBeGreaterThanOrEqual(70);
        expect(hit.hit,`${side} ${id}: ${JSON.stringify(hit)}`).toBe(true);
        await card.focus(); await expect(card).toBeFocused();
      }
    }
  });
}
