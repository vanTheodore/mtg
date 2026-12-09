import { expect, test } from 'bun:test';
import pin from '../../../docs/PHASE-UPSTREAM-PIN.json';
import { verifyWasmIdentity } from './wasm-identity';

test('worker rejects stale pins, wrong kinds and changed WASM bytes', async () => {
  const bytes = new TextEncoder().encode('candidate wasm').buffer;
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
  const manifest = {artifactKind:'wasm-e2e', inputs:{phasePinCommit:pin.commit}, outputs:[{path:'candidate.wasm',sha256:hash}]};
  await expect(verifyWasmIdentity(manifest, 'wasm-e2e', 'candidate.wasm', bytes)).resolves.toBeUndefined();
  await expect(verifyWasmIdentity({...manifest, inputs:{phasePinCommit:'4aafdda3b33db2d34685cfcd9cb644b54f57f8d2'}}, 'wasm-e2e', 'candidate.wasm', bytes)).rejects.toThrow();
  await expect(verifyWasmIdentity(manifest, 'wasm-prod', 'candidate.wasm', bytes)).rejects.toThrow();
  await expect(verifyWasmIdentity(manifest, 'wasm-e2e', 'candidate.wasm', new TextEncoder().encode('different').buffer)).rejects.toThrow();
  await expect(verifyWasmIdentity({}, 'wasm-e2e', 'candidate.wasm', bytes)).rejects.toThrow();
});
