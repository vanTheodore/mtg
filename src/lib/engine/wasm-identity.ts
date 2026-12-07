import pin from '../../../docs/PHASE-UPSTREAM-PIN.json';

/** A runtime stale-artifact guard, not a substitute for CI provenance checks. */
export async function verifyWasmIdentity(manifest: unknown, kind: 'wasm-prod' | 'wasm-e2e', filename: string, bytes: ArrayBuffer): Promise<void> {
  if (!manifest || typeof manifest !== 'object') throw new Error('Falta el manifiesto del motor WASM.');
  const data = manifest as { artifactKind?: unknown; inputs?: { phasePinCommit?: unknown }; outputs?: Array<{ path?: unknown; sha256?: unknown }> };
  if (data.artifactKind !== kind || data.inputs?.phasePinCommit !== pin.commit || !Array.isArray(data.outputs)) {
    throw new Error('El motor WASM no corresponde al pin Phase actual. Reconstruye el motor.');
  }
  const output = data.outputs.find(item => item.path === filename);
  if (!output || typeof output.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(output.sha256)) throw new Error('Falta el hash del motor WASM.');
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const actual = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  if (actual !== output.sha256) throw new Error('El motor WASM no coincide con su manifiesto.');
}
