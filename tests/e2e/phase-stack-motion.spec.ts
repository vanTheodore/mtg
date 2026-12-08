import { expect, test } from '@playwright/test';

// Presentation stress: the DTO is deliberately mutated; this does not assert
// that the engine has resolved the spell. The genuine resolution is covered by
// phase-stack-reveal-genuine.spec.ts and phase-stack-temporal.spec.ts.
for (const reducedMotion of ['no-preference','reduce'] as const) {
  test(`salida y reordenación no recuperan controles (${reducedMotion})`, async ({page}) => {
    await page.emulateMedia({reducedMotion});
    await page.addInitScript(()=>localStorage.setItem('mesa:autoPass','off'));
    await page.goto('/?e2e-scenario=priority-long-stack');
    await expect(page.locator('.app')).toHaveAttribute('data-waiting','Priority',{timeout:90_000});
    const data=await page.evaluate(async()=>{
      const path='/src/lib/game/session.svelte.ts'; const {session}=await import(/* @vite-ignore */path);
      const tick=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
      const current=session.snapshot; const entry=current.state.stack.at(-1);
      session.snapshot={...current,derived:{...current.derived,stack_display_groups:[]}}; await tick();
      session.snapshot={...session.snapshot,state:{...session.snapshot.state,stack:session.snapshot.state.stack.filter((item:{id:number})=>item.id!==entry.id)}};
      await tick();
      const ghost=document.querySelector(`[data-stack-departure="${entry.id}"]`);
      return {id:entry.id,ghost:!!ghost,inert:ghost?.hasAttribute('inert'),button:!!ghost?.querySelector('button'),animation:ghost?getComputedStyle(ghost).animationName:null};
    });
    if(reducedMotion==='reduce') expect(data.ghost).toBe(false);
    else {
      expect(data).toMatchObject({ghost:true,inert:true,button:false});
      expect(data.animation).toMatch(/depart$/);
    }
    await expect(page.locator(`[data-stack-departure="${data.id}"]`)).toHaveCount(0,{timeout:2000});
    await expect(page.locator(`button[data-stack-entry-id="${data.id}"]`)).toHaveCount(0);
  });
}
