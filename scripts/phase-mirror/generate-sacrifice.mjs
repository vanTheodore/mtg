// Generate a real EffectZoneChoice via Phase's unmodified engine. No state or
// waiting window is forged. Output goes to test-results by default; review the
// deck and action trace before updating any checked-in synthetic fixture.
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const dir = resolve(process.env.PHASE_CHECKOUT ?? '../phase');
const url = process.env.PHASE_ORIGINAL_URL ?? 'http://127.0.0.1:4173';
const output = resolve(process.env.PHASE_MIRROR_OUTPUT ?? 'test-results/phase-mirror-sacrifice');
const pin = JSON.parse(await readFile('docs/PHASE-UPSTREAM-PIN.json', 'utf8')).commit;
if (execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() !== pin) throw new Error('Wrong Phase commit');
execFileSync('git', ['-C', dir, 'diff', '--exit-code'], { stdio: 'inherit' });
const provenance = JSON.parse(await readFile(join(dir, 'client/src/wasm/mirror-provenance.json'), 'utf8'));
if (provenance.phaseCommit !== pin || !provenance.referenceRun) throw new Error('Missing Phase WASM provenance');
const cards = { ...JSON.parse(await readFile('static/data/cards.json', 'utf8')), ...JSON.parse(await readFile('static/data/catalog/packs/10e.json', 'utf8')) };
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
try {
  const page = await browser.newPage();
  await page.route('**/card-data.json', r => r.fulfill({ json: cards }));
  await page.route('**/scryfall-data.json', r => r.fulfill({ json: {} }));
  await page.route('**/scryfall-sets.json', r => r.fulfill({ json: {} }));
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  const generated = await page.evaluate(async () => {
    const { WasmAdapter } = await import('/src/adapter/wasm-adapter.ts');
    const { FORMAT_DEFAULTS } = await import('/src/stores/multiplayerStore.ts');
    for (let attempt = 0; attempt < 8; attempt++) {
      const adapter = new WasmAdapter(); await adapter.initialize();
      const player = { main_deck: [...Array(24).fill('Swamp'), ...Array(16).fill('Gutterbones')] };
      const opponent = { main_deck: [...Array(24).fill('Swamp'), ...Array(16).fill('Cruel Edict')] };
      await adapter.initializeGame({ player, opponent, ai_decks: [], ai_difficulties: [] }, FORMAT_DEFAULTS.Limited, 2, undefined, 0);
      const control = { type: 'SetPriorityPassingMode', data: { mode: 'FullControl' } };
      await adapter.submitAction(control, 0);
      await adapter.submitAction(control, 1);
      const actionsTaken = [0, 1].map(actor => ({ actor, phase: 'Untap', waiting: 'MulliganDecision', action: control }));
      for (let i = 0; i < 140; i++) {
        const saved = JSON.parse(await adapter.exportPersistenceState());
        const state = saved.state, waiting = state.waiting_for;
        const actor = waiting.type === 'MulliganDecision' ? waiting.data.pending[0]?.player : waiting.data?.player ?? state.priority_player;
        if (!Number.isInteger(actor)) throw new Error('Genuine game has no actor');
        if (waiting.type === 'EffectZoneChoice') {
          if (waiting.data.player !== 0 || waiting.data.zone !== 'Battlefield' || waiting.data.effect_kind !== 'Sacrifice' || waiting.data.count !== 1 || waiting.data.cards.length < 2) throw new Error('Unexpected choice');
          adapter.dispose(); return { saved, actions: actionsTaken };
        }
        const legal = await adapter.getLegalActionsForViewer(actor);
        const actions = [...legal.actions, ...Object.values(legal.legalActionsByObject).flat()];
        const battlefield = state.battlefield.map(id => state.objects[id]);
        const creatures = battlefield.filter(o => o.name === 'Gutterbones' && o.controller === 0).length;
        const untapped = battlefield.filter(o => o.name === 'Swamp' && o.controller === actor && !o.tapped).length;
        let action = actions.find(x => x.type === 'MulliganDecision' && x.data.choice.type === 'Keep');
        if (!action && waiting.type === 'Priority') {
          action = actions.find(x => x.type === 'PlayLand')
            ?? (actor === 0 && creatures < 2 && untapped >= 1 ? actions.find(x => x.type === 'CastSpell' && state.objects[x.data.object_id]?.name === 'Gutterbones') : null)
            ?? (actor === 1 && creatures >= 2 && untapped >= 2 ? actions.find(x => x.type === 'CastSpell' && state.objects[x.data.object_id]?.name === 'Cruel Edict') : null)
            ?? actions.find(x => x.type === 'PassPriority');
        }
        if (!action && waiting.type === 'TargetSelection') action = actions.find(x => x.type === 'ChooseTarget' && x.data.target?.Player === 0);
        if (!action && waiting.type === 'DeclareAttackers') action = { type: 'DeclareAttackers', data: { attacks: [], bands: [] } };
        if (!action && waiting.type === 'DeclareBlockers') action = { type: 'DeclareBlockers', data: { assignments: [] } };
        if (!action) break; // This random opening cannot follow the policy; start a fresh game.
        await adapter.submitAction(action, actor); // abort rather than silently accepting a rejection
        actionsTaken.push({ actor, phase: state.phase, waiting: waiting.type, action });
      }
      adapter.dispose();
    }
    throw new Error('No suitable genuine opening after eight games');
  });
  await writeFile(join(output, 'genuine-sacrifice.json'), JSON.stringify({ id: 'genuine-sacrifice', seed: 42, state: generated.saved.state }));
  await writeFile(join(output, 'genuine-sacrifice-provenance.json'), JSON.stringify({ phaseCommit: pin, provenance, method: 'Phase WasmAdapter.initializeGame Limited and accepted engine actions; no hand, object, waiting window or battlefield was edited', decks: { player: '24 Swamp + 16 Gutterbones', opponent: '24 Swamp + 16 Cruel Edict' }, actions: generated.actions }, null, 2) + '\n');
  console.log(`Genuine choice after ${generated.actions.length} accepted actions; output ${output}`);
} finally { await browser.close(); }
