import { expect, test } from '@playwright/test';

// Genuine restored engine state. The pinned Phase reference itself occludes
// Manual in portrait; this is a deliberate, documented accessibility deviation.
for (const viewport of [{width:320,height:844},{width:390,height:844},{width:844,height:390},{width:1440,height:900}]) {
  test(`controles del HUD alcanzables y estables ${viewport.width}×${viewport.height}`, async ({page}) => {
    await page.setViewportSize(viewport);
    await page.addInitScript(() => {localStorage.setItem('mesa:autoPass','off');localStorage.setItem('mesa:handoffMode','turn');});
    await page.route('**/api.scryfall.com/**', route => route.abort());
    await page.goto('/?e2e-scenario=manual-payment');
    await expect(page.locator('.app')).toHaveAttribute('data-waiting','Priority',{timeout:30_000});
    const controls = page.locator('[data-player-hud-side-controls]');
    const manual = controls.getByRole('button',{name:'Manual',exact:true});
    await expect(manual).toBeVisible();
    const centerHittable = () => manual.evaluate(el => { const r=el.getBoundingClientRect(); const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2); return hit === el || el.contains(hit); });
    await expect.poll(centerHittable).toBe(true);
    if (viewport.width === 390) {
      await expect(controls).toHaveAttribute('data-anchor-side','left');
      // Deliberately restore the occluded right anchor: the hit-test must detect it.
      await controls.evaluate(el => {el.style.left='calc(100% + 4px)';el.style.right='auto';});
      expect(await centerHittable()).toBe(false);
      await controls.evaluate(el => {el.style.left='';el.style.right='';});
      await expect.poll(centerHittable).toBe(true);
    }
    await manual.click();
    await expect(manual).toHaveAttribute('aria-pressed','true');
    await manual.focus();
    await page.keyboard.press('Space');
    await expect(manual).toHaveAttribute('aria-pressed','false');
    // Check the containing rail's interactive controls as well, not only Manual.
    const railButtons = page.locator('.right-floating-dock button:visible');
    for (let i=0;i<await railButtons.count();i++) {
      const button=railButtons.nth(i);
      expect(await button.evaluate(el=>{const r=el.getBoundingClientRect();const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return hit===el || el.contains(hit);})).toBe(true);
    }
    const sample = () => controls.evaluate(el => {const r=el.getBoundingClientRect();return [el.getAttribute('data-anchor-side'),r.x,r.y,r.width,r.height];});
    const before=await sample();
    await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    expect(await sample()).toEqual(before);
    // Force collision with the current edge by enlarging the actual rail. This
    // mutation must be observed and must not make the layout oscillate.
    await page.locator('.right-floating-dock').evaluate(el=>{el.style.width='70vw';});
    await page.waitForTimeout(150);
    const mutated=await sample();
    await page.waitForTimeout(150);
    expect(await sample()).toEqual(mutated);
    await page.locator('.right-floating-dock').evaluate(el=>{el.style.width='';});
    await expect.poll(sample).toEqual(before);
  });
}

test('el mismo HUD vuelve a su lado original al girar y recupera el lado libre al volver', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.addInitScript(() => {localStorage.setItem('mesa:autoPass','off');localStorage.setItem('mesa:handoffMode','turn');});
  await page.route('**/api.scryfall.com/**', route => route.abort());
  await page.goto('/?e2e-scenario=manual-payment');
  await expect(page.locator('.app')).toHaveAttribute('data-waiting','Priority',{timeout:30_000});
  const controls=page.locator('[data-player-hud-side-controls]');
  const manual=controls.getByRole('button',{name:'Manual',exact:true});
  await expect(controls).toHaveAttribute('data-anchor-side','left');
  await page.setViewportSize({width:844,height:390});
  await expect(controls).toHaveAttribute('data-anchor-side','right');
  await manual.click();
  await expect(manual).toHaveAttribute('aria-pressed','true');
  await page.setViewportSize({width:390,height:844});
  await expect(controls).toHaveAttribute('data-anchor-side','left');
  await manual.click();
  await expect(manual).toHaveAttribute('aria-pressed','false');
});
