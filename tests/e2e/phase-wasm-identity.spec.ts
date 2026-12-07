import { expect, test } from '@playwright/test';

test('el worker no inicia una partida con un WASM de otro pin', async ({page, context}) => {
  // Control negativo: no hace falta instalar ni ejecutar el motor anterior.
  await context.route('**/wasm/manifest.json', route => route.fulfill({json:{
    artifactKind:'wasm-prod', inputs:{phasePinCommit:'4aafdda3b33db2d34685cfcd9cb644b54f57f8d2'},
    outputs:[{path:'mtg_engine_wasm.wasm',sha256:'0'.repeat(64)}]
  }}));
  await context.route('**/wasm/mtg_engine_wasm.wasm', route => route.fulfill({body:Buffer.from([0,97,115,109,1,0,0,0]),contentType:'application/wasm'}));
  await page.goto('/?autostart');
  await expect(page.getByRole('alert').filter({hasText:'El motor WASM no corresponde al pin Phase actual'})).toBeVisible({timeout:30000});
  await expect(page.locator('section[aria-label^="Tu mano"]')).toHaveCount(0);
});
