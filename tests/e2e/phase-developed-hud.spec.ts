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
    // The HUD itself and the Manual control must both remain usable after the
    // rail has settled, not just receive a favorable box for one frame.
    const hud=page.locator('.seat-hud[data-player-id="0"]');
    const manual=hud.getByRole('button',{name:'Manual',exact:true});
    await expect(manual).toBeVisible();
    await expect.poll(()=>manual.evaluate(element=>{
      const r=element.getBoundingClientRect();
      return [[.5,.5],[.15,.15],[.85,.15],[.15,.85],[.85,.85]].every(([x,y])=>{
        const hit=document.elementFromPoint(r.left+r.width*x,r.top+r.height*y);
        return Boolean(hit && (hit===element || element.contains(hit)));
      });
    })).toBe(true);
    const positions=await hud.evaluate(async element=>{
      const samples:number[]=[];
      for(let i=0;i<12;i++) { await new Promise(requestAnimationFrame); samples.push(element.getBoundingClientRect().left); }
      return samples;
    });
    expect(Math.max(...positions)-Math.min(...positions)).toBeLessThan(1);
    await manual.click();
    await expect(manual).toHaveAttribute('aria-pressed','true');
  });
}
