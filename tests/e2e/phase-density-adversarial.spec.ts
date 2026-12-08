import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createBoardDriver } from './support/board-driver';

// Adversarial projection on a genuine restored game. These tokens, attachments,
// counters and modifications are explicitly synthetic: no rule or legal offer
// is claimed. Real accepted selections are covered by phase-expanded-genuine.
for (const viewport of [{width:390,height:844},{width:844,height:390},{width:1440,height:900}]) {
  test(`densidad heterogénea y anexos, ${viewport.width}×${viewport.height}`,async({page})=>{
    const fixture=JSON.parse(await readFile('tests/e2e/fixtures/mirror-developed.json','utf8'));
    await page.setViewportSize(viewport);
    await page.addInitScript(()=>{localStorage.setItem('mesa:autoPass','off');localStorage.setItem('mesa:handoffMode','turn');});
    await page.route('**/api.scryfall.com/**',route=>route.abort());
    await page.route('**/e2e-scenarios/mirror-developed.json',route=>route.fulfill({json:{...fixture,id:'mirror-developed'}}));
    await page.goto('/?e2e-scenario=mirror-developed');
    await expect(page.locator('.app')).toHaveAttribute('data-waiting','DeclareAttackers',{timeout:90_000});
    await createBoardDriver(page).waitForDecision(90_000);
    await page.evaluate(async()=>{const p='/src/lib/game/session.svelte.ts'; (window as any).__densityBase=JSON.parse(JSON.stringify((await import(/* @vite-ignore */p)).session.snapshot));});
    for(const count of [10,30,60,100]) {
      await page.evaluate(async count=>{
        const p='/src/lib/game/session.svelte.ts'; const {session}=await import(/* @vite-ignore */p);
        const s=JSON.parse(JSON.stringify((window as any).__densityBase));
        const existing=s.state.battlefield.find((id:number)=>s.state.objects[String(id)]?.name==='Raging Goblin' && s.state.objects[String(id)]?.controller===s.viewer);
        const seed=s.state.objects[String(existing)];
        s.state.battlefield=s.state.battlefield.filter((id:number)=>!(s.state.objects[String(id)]?.controller===s.viewer && s.state.objects[String(id)]?.name==='Raging Goblin'));
        for(let i=0;i<count;i++) {
          const id=10000+i;
          const obj={...seed,id,card_id:id,name:`Enjambre ${i%5}`,is_token:true,tapped:false,attachments:[],attached_to:null};
          if(i===0) { obj.attachments=[20000]; obj.power=4; obj.transformed=true; }
          s.state.objects[String(id)]=obj; s.state.battlefield.push(id);
        }
        s.state.objects['20000']={...seed,id:20000,card_id:20000,name:'Aura adversarial',is_token:false,attachments:[],attached_to:10000,card_types:{core_types:['Enchantment'],subtypes:['Aura']}};
        s.state.battlefield.push(20000);
        s.derived.counter_display={...(s.derived.counter_display ?? {}),'10000':{pills:[{counter:'+1/+1',count:2,magnitude:'Finite'}]}};
        session.snapshot=s;
      },count);
      const field=page.locator('section.battlefield[data-side="player"]');
      const groups=field.locator('[data-zone="creatures"] [data-phase-group-mode]');
      await expect.poll(()=>groups.evaluateAll(nodes=>nodes.flatMap(node=>(node.getAttribute('data-group-ids')??'').split(' ').filter(Boolean)).filter(id=>Number(id)>=10000 && Number(id)<20000).length)).toBe(count);
      const ids=await groups.evaluateAll(nodes=>nodes.flatMap(node=>(node.getAttribute('data-group-ids')??'').split(' ').filter(Boolean)).filter(id=>Number(id)>=10000 && Number(id)<20000));
      expect(new Set(ids).size).toBe(count);
      const host=field.locator('[data-card-id="10000"]');
      const aura=field.locator('[data-card-id="20000"]');
      await expect(host).toHaveCount(1); await expect(aura).toHaveCount(1);
      await expect(host.locator('..')).toBeVisible();
      const large=groups.filter({has:page.getByRole('button',{name:/^Expandir grupo/})}).first();
      if(await large.count()) {
        const key=(await large.getAttribute('data-group-ids'))!;
        const groupIds=key.split(' ');
        const group=field.locator(`[data-phase-group-mode][data-group-ids="${key}"]`);
        const expand=group.getByRole('button',{name:/^Expandir grupo/});
        await expand.scrollIntoViewIfNeeded(); await expand.click();
        await expect(group).toHaveAttribute('data-phase-group-mode','expanded');
        for(const id of groupIds) {
          const card=field.locator(`[data-card-id="${id}"]`);
          await card.scrollIntoViewIfNeeded();
          const hit=await card.evaluate(el=>{const r=el.getBoundingClientRect(), n=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2); return {width:r.width,height:r.height,hit:n===el||el.contains(n),obstruction:n?.className};});
          expect(hit.width,`${count}: ${id}`).toBeGreaterThanOrEqual(44);
          expect(hit.height,`${count}: ${id}`).toBeGreaterThanOrEqual(44);
          expect(hit.hit,`${count}: ${id} ${JSON.stringify(hit)}`).toBe(true);
          await card.focus(); await expect(card).toBeFocused();
        }
      }
      expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
    }
  });
}
