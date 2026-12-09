import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

for (const viewport of [{width: 390, height: 844}, {width: 1440, height: 900}]) {
  test(`mano rival real: reversos, revelación autorizada y arco simétrico (${viewport.width})`, async ({page}) => {
    const fixture = JSON.parse(await readFile('tests/e2e/fixtures/mirror-developed.json', 'utf8'));
    await page.setViewportSize(viewport);
    await page.addInitScript(() => { localStorage.setItem('mesa:autoPass','off'); localStorage.setItem('mesa:handoffMode','turn'); });
    await page.route('**/api.scryfall.com/**', route => route.abort());
    await page.route('**/e2e-scenarios/mirror-developed.json', route => route.fulfill({json:{...fixture,id:'mirror-developed'}}));
    await page.goto('/?e2e-scenario=mirror-developed');
    await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'DeclareAttackers', {timeout:90_000});
    const hand = page.locator('.rival-hand');
    const cards = hand.locator('.mini-back');
    await expect(cards).toHaveCount(6);
    await expect(cards.filter({has: page.locator('.back-inner')})).toHaveCount(6);
    for (let i=0; i<6; i++) await expect(cards.nth(i)).toHaveAttribute('aria-label', 'Carta oculta');
    const fanCenter = await hand.locator('.fan').evaluate(el => { const r=el.getBoundingClientRect(); return r.x+r.width/2; });
    const geometry = await cards.evaluateAll(els => els.map(el => {
      const r=el.getBoundingClientRect();
      return { center: r.x+r.width/2, top: r.top };
    }));
    for (let i=0; i<3; i++) {
      expect(Math.abs((geometry[i].center+geometry[5-i].center)/2 - fanCenter)).toBeLessThan(2);
      expect(Math.abs(geometry[i].top-geometry[5-i].top)).toBeLessThan(2);
    }
    // Presentation-only adversarial projection: even if a hidden object arrives
    // with a name, the component must fail closed. This is not an engine reveal.
    await page.evaluate(async () => {
      const path='/src/lib/game/session.svelte.ts';
      const {session}=await import(/* @vite-ignore */ path);
      const s=JSON.parse(JSON.stringify(session.snapshot));
      const rival=s.state.players.find((p: {id: number}) => p.id !== s.viewer);
      const ids=rival.hand;
      Object.assign(s.state.objects[String(ids[0])], {name:'Secreto rival', display_visible_to_viewer:false});
      Object.assign(s.state.objects[String(ids[1])], {name:'Carta revelada', display_visible_to_viewer:true});
      Object.assign(s.state.objects[String(ids[2])], {name:'Sin autorización', display_visible_to_viewer:undefined});
      session.snapshot=s;
    });
    await expect(cards.nth(0)).toHaveAttribute('aria-label', 'Carta oculta');
    await expect(cards.nth(1)).toHaveAttribute('aria-label', 'Carta revelada');
    await expect(cards.nth(1)).toContainText('Carta revelada');
    await expect(cards.nth(2)).toHaveAttribute('aria-label', 'Carta oculta');
    await expect(hand).not.toContainText(/Secreto rival|Sin autorización/);
    await expect(hand.locator('[aria-label*="Secreto rival"], [aria-label*="Sin autorización"]')).toHaveCount(0);
  });
}
