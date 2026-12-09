// A synthetic game created by unmodified Phase 7799 through accepted actions.
// Its historical origin is fixed even if the engine pin changes later.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const bytes = readFileSync('tests/e2e/fixtures/mirror-developed-four.json');
const fixture = JSON.parse(bytes);
const provenance = JSON.parse(readFileSync('tests/e2e/fixtures/mirror-developed-four-provenance.json', 'utf8'));
const origin = '7799bb6fca248b98a1ae7812edbf4e9d77c203aa';
const sha = createHash('sha256').update(bytes).digest('hex');
if (sha !== 'fa2e4e9969cd7484bcb1b50abe9815fa5a6916ce619a5368e4dcdd838f628abc' ||
    provenance.pin !== origin || provenance.provenance?.phaseCommit !== origin ||
    provenance.provenance?.referenceRun !== '48007995496' ||
    provenance.method !== 'Phase WASM engine, actions accepted, no state patched') {
  throw Error('Four-attacker fixture provenance mismatch');
}
const state = fixture.state;
const valid = state.waiting_for?.data?.valid_attacker_ids;
if (fixture.id !== 'developed' || !Number.isSafeInteger(fixture.seed) || fixture.seed !== state.rng_seed ||
    state.waiting_for?.type !== 'DeclareAttackers' || state.waiting_for.data.player !== 0 ||
    !Array.isArray(valid) || valid.length !== 4 || state.turn_number !== provenance.turn ||
    state.battlefield.length !== provenance.battlefield || provenance.trace?.length < 1) {
  throw Error('Unexpected four-attacker game');
}
const names = new Set(Object.values(state.objects).map(object => object.name));
if ([...names].some(name => !['Mountain', 'Raging Goblin', 'Lightning Bolt'].includes(name))) {
  throw Error('Unexpected non-synthetic card');
}
console.log(`Verified four-attacker fixture ${sha}, Phase ${origin}, ${provenance.trace.length} accepted actions`);
