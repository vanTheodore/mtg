import { expect, test } from '@playwright/test';

// Presentation fixtures here are synthetic: they exercise Phase's published
// projection and do not claim that these states arose from game actions.
test('la biblioteca sólo abre con la carta superior visible y el exilio oculta caras', async ({ page }) => {
  const requested: string[] = [];
  page.on('request', request => { if (request.url().includes('scryfall')) requested.push(request.url()); });
  await page.route('**/api.scryfall.com/**', route => route.abort());
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/?e2e-scenario=declare-blockers');
  await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'DeclareBlockers', { timeout: 30_000 });
  await page.evaluate(async () => {
    const path = '/src/lib/game/session.svelte.ts';
    const { session } = await import(/* @vite-ignore */ path);
    const s = JSON.parse(JSON.stringify(session.snapshot));
    s.state.players[0].library_count = 2;
    s.state.players[0].library = [9001, 9002];
    s.state.players[0].exile = [9003];
    s.state.objects['9001'] = { id:9001, card_id:9001, owner:0, controller:0, zone:'Library', name:'Hidden Library Secret', display_visible_to_viewer:false };
    s.state.objects['9002'] = { id:9002, card_id:9002, owner:0, controller:0, zone:'Library', name:'Visible lower card', display_visible_to_viewer:true };
    s.state.objects['9003'] = { id:9003, card_id:9003, owner:0, controller:0, zone:'Exile', name:'Hidden Exile Secret', face_down:true, display_visible_to_viewer:false };
    session.snapshot = s;
  });
  const library = page.locator('[data-zone-owner="0"][data-zone-pile="library"]');
  await expect(library).toHaveAttribute('data-count', '2');
  await expect(library).toBeDisabled();
  await expect(library).not.toContainText('Visible lower card');
  await expect(library).not.toHaveAttribute('aria-label', /Hidden Library Secret/);
  await expect(page.locator('body')).not.toContainText('Hidden Library Secret');
  const exile = page.locator('[data-zone-owner="0"][data-zone-pile="exile"]');
  await exile.click();
  const viewer = page.locator('[data-zone-viewer="exile"]');
  await expect(viewer.getByRole('button', {name:'Carta oculta'})).toBeVisible();
  await expect(viewer).not.toContainText('Hidden Exile Secret');
  await page.keyboard.press('Escape');
  await expect(exile).toBeFocused();
  await page.evaluate(async () => {
    const path = '/src/lib/game/session.svelte.ts';
    const { session } = await import(/* @vite-ignore */ path);
    const s = JSON.parse(JSON.stringify(session.snapshot));
    s.state.players[0].library = [9002, 9001];
    session.snapshot = s;
  });
  await expect(library).toBeEnabled();
  await expect(library).toContainText('Visible lower card');
  await library.click();
  const libraryViewer = page.locator('[data-zone-viewer="library"]');
  await expect(libraryViewer.locator('[data-card-id]')).toHaveCount(1);
  await expect(libraryViewer).toContainText('Visible lower card');
  await expect(libraryViewer).not.toContainText('Hidden Library Secret');
  expect(requested.some(url => /Hidden.Library.Secret|Hidden.Exile.Secret/i.test(url))).toBe(false);
});

test('las acciones de zona se originan en las ofertas publicadas, sin despachar una elección ambigua', async ({ page }) => {
  await page.route('**/api.scryfall.com/**', route => route.abort());
  await page.setViewportSize({width:1440, height:900});
  await page.goto('/?e2e-scenario=declare-blockers');
  await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'DeclareBlockers', {timeout:30_000});
  await page.evaluate(async () => {
    const path='/src/lib/game/session.svelte.ts';
    const {session}=await import(/* @vite-ignore */ path);
    const s=JSON.parse(JSON.stringify(session.snapshot));
    s.state.priority_player=s.viewer;
    s.state.waiting_for={type:'Priority'};
    s.state.players[s.viewer].graveyard=[9101];
    s.state.objects['9101']={id:9101,card_id:9101,owner:s.viewer,controller:s.viewer,zone:'Graveyard',name:'Zone Action',display_visible_to_viewer:true};
    s.legal.by_object['9101']=[{type:'PlayLand',data:{object_id:9101}}];
    (window as unknown as {zoneDispatches: unknown[]}).zoneDispatches=[];
    session.dispatch=(action: unknown)=>{ (window as unknown as {zoneDispatches: unknown[]}).zoneDispatches.push(action); return Promise.resolve({kind:'applied'}); };
    session.snapshot=s;
  });
  const pile=page.locator('[data-zone-owner="1"][data-zone-pile="graveyard"]');
  await pile.click();
  await page.locator('[data-zone-viewer="graveyard"] [data-card-id="9101"]').click();
  await expect(page.locator('[data-zone-viewer="graveyard"]')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window as unknown as {zoneDispatches: unknown[]}).zoneDispatches)).toEqual([{type:'PlayLand',data:{object_id:9101}}]);
  await page.evaluate(async () => {
    const path='/src/lib/game/session.svelte.ts'; const {session}=await import(/* @vite-ignore */path);
    const s=JSON.parse(JSON.stringify(session.snapshot));
    s.legal.by_object['9101']=[{type:'PlayLand',data:{object_id:9101}},{type:'ActivateAbility',data:{object_id:9101,ability_index:0}}];
    session.snapshot=s;
  });
  await pile.click();
  await page.locator('[data-zone-viewer="graveyard"] [data-card-id="9101"]').click();
  await expect(page.locator('[data-zone-viewer="graveyard"]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as {zoneDispatches: unknown[]}).zoneDispatches)).toHaveLength(1);
  expect(await page.evaluate(async () => {const path='/src/lib/game/session.svelte.ts'; return (await import(/* @vite-ignore */path)).session.selected;})).toBe(9101);
  const decision = page.locator('#decision-pendiente');
  await expect(decision.getByRole('button', {name: /Jugar tierra: Zone Action/})).toBeVisible();
  const activate = decision.getByRole('button', {name: /Activar habilidad: Zone Action/});
  await expect(activate).toBeVisible();
  await activate.click();
  await expect.poll(() => page.evaluate(() => (window as unknown as {zoneDispatches: unknown[]}).zoneDispatches)).toEqual([
    {type:'PlayLand',data:{object_id:9101}}, {type:'ActivateAbility',data:{object_id:9101,ability_index:0}}
  ]);
});
