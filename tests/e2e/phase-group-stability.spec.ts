import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('la expansión sigue la identidad al cambiar características del grupo',async({page})=>{
  const fixture=JSON.parse(await readFile('tests/e2e/fixtures/mirror-developed.json','utf8'));
  await page.setViewportSize({width:1440,height:900});
  await page.addInitScript(()=>{localStorage.setItem('mesa:autoPass','off');localStorage.setItem('mesa:handoffMode','turn');});
  await page.route('**/api.scryfall.com/**',route=>route.abort());
  await page.route('**/e2e-scenarios/mirror-developed.json',route=>route.fulfill({json:{...fixture,id:'mirror-developed'}}));
  await page.goto('/?e2e-scenario=mirror-developed');
  await expect(page.locator('.app')).toHaveAttribute('data-waiting','DeclareAttackers',{timeout:90_000});
  const group=page.locator('section.battlefield[data-side="player"] [data-zone="creatures"] [data-phase-group-mode]');
  const ids=(await group.getAttribute('data-group-ids'))!.split(' ').map(Number);
  await group.getByRole('button',{name:/^Expandir grupo/}).click();
  await expect(group).toHaveAttribute('data-phase-group-mode','expanded');
  // Presentation-only update: a later snapshot changes all members' tap and
  // damage characteristics. The first object identity remains the same.
  await page.evaluate(async ids=>{
    const p='/src/lib/game/session.svelte.ts'; const {session}=await import(/* @vite-ignore */p);
    const s=JSON.parse(JSON.stringify(session.snapshot));
    for(const id of ids){s.state.objects[String(id)].tapped=true;s.state.objects[String(id)].damage_marked=1;}
    session.snapshot=s;
  },ids);
  await expect(group).toHaveAttribute('data-phase-group-mode','expanded');
  for(const id of ids) await expect(group.locator(`[data-card-id="${id}"]`)).toHaveCount(1);
  await group.getByRole('button',{name:/^Agrupar/}).click();
  await expect(group).toHaveAttribute('data-phase-group-mode','collapsed');
});

test('la medición de las filas no oscila mientras se expanden tierras en vertical', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.route('**/api.scryfall.com/**',r=>r.abort());
  await page.goto('/stress?hand=3&tokens=0&mirror=1');
  const group=page.locator('section.battlefield[data-side="player"] [data-zone="lands"] [data-phase-group-mode]').first();
  await expect(group.getByRole('button',{name:/^Expandir grupo/})).toBeVisible();
  await group.getByRole('button',{name:/^Expandir grupo/}).click({timeout:10_000});
  await expect(group).toHaveAttribute('data-phase-group-mode','expanded');
  const frames=await page.evaluate(async()=>{
    const row=document.querySelector('section.battlefield[data-side="player"] .front-row')!;
    const values:string[]=[];
    for(let i=0;i<30;i++) {
      await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
      const r=row.getBoundingClientRect(); values.push(`${r.x.toFixed(1)},${r.y.toFixed(1)},${r.width.toFixed(1)},${r.height.toFixed(1)}`);
    }
    return values;
  });
  expect(new Set(frames).size).toBe(1);
});
