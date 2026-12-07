// Install the fixture using the same unmodified Phase admission and persistence
// APIs as MenuPage, but go straight to the local game. MenuPage always enters AI
// mode; immediately navigating away after the first paint races its controller
// and engine ownership. Never edit the original source or patch fixture state.
export async function openPhaseLocal(page, phaseUrl, state) {
  await page.goto(phaseUrl, {waitUntil:'domcontentloaded'});
  const id = await page.evaluate(async (state) => {
    const {getSharedAdapter} = await import('/src/adapter/wasm-adapter.ts');
    const {saveGame, saveActiveGame} = await import('/src/stores/gameStore.ts');
    const adapter = getSharedAdapter();
    await adapter.initialize();
    await adapter.restoreState(state, 'external');
    const id = crypto.randomUUID();
    await saveGame(id, state);
    saveActiveGame({id, mode:'local', difficulty:''});
    return id;
  }, state);
  await page.goto(new URL(`/game/${id}?mode=local`, phaseUrl).href, {waitUntil:'domcontentloaded'});
  await page.getByTestId('player-area-0').waitFor({timeout:60000});
  const observed = await page.evaluate(async () => {
    const s = (await import('/src/stores/gameStore.ts')).useGameStore.getState();
    return {mode:s.gameMode, phase:s.gameState?.phase, turn:s.gameState?.turn_number,
      waiting:s.gameState?.waiting_for?.type, battlefield:s.gameState?.battlefield};
  });
  const expected = {mode:'local',phase:state.phase,turn:state.turn_number,waiting:state.waiting_for.type,battlefield:state.battlefield};
  if (JSON.stringify(observed) !== JSON.stringify(expected)) throw new Error('Phase restored a different local position');
}
