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

// The exit is presentation-only; switching the OS motion preference mid-flight
// cancels its CSS animation and must not strand a retained face. DTO injection
// is deliberate here: the genuine resolution and handoff are tested separately.
for (const empty of [false, true]) {
  test(`cancelar movimiento reducido retira una salida ${empty ? 'del panel' : 'parcial'}`, async ({page}, testInfo) => {
    const checkpoint = (description: string) => testInfo.annotations.push({type:'e2e-checkpoint',description});
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.addInitScript(()=>localStorage.setItem('mesa:autoPass','off'));
    await page.goto('/?e2e-scenario=priority-long-stack');
    await expect(page.locator('.app')).toHaveAttribute('data-waiting','Priority',{timeout:90_000});
    await expect(page.locator('[data-advanced-surface]')).toHaveAttribute('data-engine-priority-mode','FullControl',{timeout:30_000});
    await expect(page.locator('[data-advanced-surface]')).toHaveAttribute('data-priority-sync','synced',{timeout:30_000});
    await expect(page.locator('.app')).toHaveAttribute('data-busy','false',{timeout:30_000});
    checkpoint('crear salida');
    const result=await page.evaluate(async empty=>{
      const path='/src/lib/game/session.svelte.ts'; const {session}=await import(/* @vite-ignore */path);
      const tick=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
      const s=session.snapshot!;
      session.snapshot={...s,derived:{...s.derived,stack_display_groups:[]}};await tick();
      const panel=document.querySelector<HTMLElement>('section.stack')!;
      // offset geometry excludes the intentional animated translate. A slow
      // frame must not mistake the spring's movement for a layout jump.
      const before={x:panel.offsetLeft,width:panel.offsetWidth};
      const top=s.state.stack.at(-1)!;
      session.snapshot={...session.snapshot!,state:{...session.snapshot!.state,stack:empty?[]:s.state.stack.filter((e:{id:number})=>e.id!==top.id)}};
      await tick();
      const after={x:panel.offsetLeft,width:panel.offsetWidth};
      return {before,after};
    },empty);
    checkpoint('salida visible');
    await expect(page.locator('[data-stack-departure]').first()).toBeVisible();
    if(empty) {
      checkpoint('geometría del panel sin salto de layout');
      expect(Math.abs(result.before.x-result.after.x)).toBeLessThan(2);
      expect(Math.abs(result.before.width-result.after.width)).toBeLessThan(2);
    }
    checkpoint('cancelación por movimiento reducido');
    await page.emulateMedia({reducedMotion:'reduce'});
    await expect(page.locator('[data-stack-departure]')).toHaveCount(0,{timeout:2000});
  });
}
