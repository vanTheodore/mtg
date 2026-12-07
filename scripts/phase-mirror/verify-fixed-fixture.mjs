// Fixed, synthetic game captured from the original Phase engine. Validate its
// provenance and basic invariants before using it as a cross-run visual input.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const bytes=readFileSync('tests/e2e/fixtures/mirror-developed.json');
const provenance=JSON.parse(readFileSync('tests/e2e/fixtures/mirror-developed-provenance.json','utf8'));
const pin=JSON.parse(readFileSync('docs/PHASE-UPSTREAM-PIN.json','utf8')).commit;
const fixture=JSON.parse(bytes), state=fixture.state;
const sha=createHash('sha256').update(bytes).digest('hex');
if(sha!==provenance.fixtureSha256 || provenance.pin!==pin || provenance.provenance?.phaseCommit!==pin || !provenance.provenance?.referenceRun) throw Error('Fixed fixture provenance mismatch');
if(fixture.id!=='developed' || !Number.isSafeInteger(fixture.seed) || fixture.seed!==state.rng_seed || state.waiting_for?.type!=='DeclareAttackers' || state.waiting_for.data?.player!==0 || state.turn_number!==provenance.turn || state.battlefield.length!==provenance.battlefield || provenance.trace?.length<1) throw Error('Unexpected fixed game');
const names=new Set(Object.values(state.objects).map(o=>o.name));
if([...names].some(name=>!['Mountain','Raging Goblin','Lightning Bolt'].includes(name))) throw Error('Unexpected non-synthetic card');
console.log(`Fixed synthetic Phase fixture ${sha}: turn ${state.turn_number}, ${state.battlefield.length} permanents`);
