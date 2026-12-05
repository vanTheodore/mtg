<script lang="ts">
  import Hand from '#lib/components/Hand.svelte';
  import Battlefield from '#lib/components/Battlefield.svelte';
  import InspectDialog from '#lib/components/InspectDialog.svelte';
  import Settings from '#lib/components/Settings.svelte';
  import { session } from '#lib/game/session.svelte.ts';
  import type { CardMeta, GameObject } from '#lib/engine/types.ts';
  import { onMount } from 'svelte';
  import { EngineClient } from '#lib/engine/client.ts';
  import type { EngineSnapshot, GameAction } from '#lib/engine/types.ts';

  // This route is a deterministic UI fixture, not a rules simulation.
  // Gameplay fidelity is tested against the real WASM engine on /.
  const initialParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const initialHand = Number(initialParams.get('hand'));
  const initialTokens = Number(initialParams.get('tokens'));
  let handCount = $state(initialHand >= 0 && initialHand <= 60 ? initialHand : 15);
  let tokenCount = $state(initialTokens >= 0 && initialTokens <= 60 ? initialTokens : 12);
  let imageMode = $state<'fallback' | 'hidden'>(initialParams.get('images') === 'hidden' ? 'hidden' : 'fallback');
  let mirrorEnabled = $state(initialParams.get('mirror') === '1');
  /**
   * `?actions=1` publishes explicit legality for the hand cards through a
   * scripted engine client.
   *
   * HandSheet reads exactly one thing from the snapshot — `legal.by_object` —
   * and dispatches through `session`. This fixture therefore needs no rules: it
   * returns a fixed legal action set per card and answers dispatches with a new
   * revision. That is enough to test the sheet's own contracts (ambiguous
   * actions open the detail instead of guessing, an activation is never
   * invisible, a rejection keeps the sheet open) without pretending to be Phase.
   * Real gameplay guarantees stay in the WASM suites.
   */
  const actionsMode = $state(initialParams.get('actions') === '1');
  /** `?reject=1`: answer one stale dispatch so the sheet's rejection path runs. */
  const rejectMode = initialParams.get('reject') === '1';
  /**
   * How many actions the scripted client applied. `Board` publishes the same
   * attribute from its snapshot; this route has no Board, so it publishes the
   * counter itself — the test must never read a number it invented.
   */
  let scriptedApplied = $state(0);

  onMount(() => {
    const params = new URLSearchParams(location.search);
    const h = Number(params.get('hand'));
    const t = Number(params.get('tokens'));
    if (h >= 0 && h <= 60) handCount = h;
    if (t >= 0 && t <= 60) tokenCount = t;
    if (params.get('images') === 'hidden') imageMode = 'hidden';
    mirrorEnabled = params.get('mirror') === '1';
  });

  const metas: Record<string, CardMeta> = {
    'oracle-forest': { name: 'Forest', oracle_id: 'oracle-forest', card_type: { core_types: ['Basic', 'Land'], subtypes: ['Forest'] } },
    'oracle-bears': { name: 'Grizzly Bears', oracle_id: 'oracle-bears', mana_cost: '{1}{G}', card_type: { core_types: ['Creature'], subtypes: ['Bear'] }, power: 2, toughness: 2, oracle_text: 'Una criatura sencilla para probar la disposición.' },
    'oracle-delver': { name: 'Delver of Secrets', oracle_id: 'oracle-delver', card_type: { core_types: ['Creature'], subtypes: ['Human', 'Wizard'] }, power: 1, toughness: 1 },
    'oracle-token': { name: 'Soldier Token', oracle_id: 'oracle-token', card_type: { core_types: ['Token', 'Creature'], subtypes: ['Soldier'] }, power: 1, toughness: 1 }
  };

  function card(id: number, overrides: Partial<GameObject> = {}): GameObject {
    return {
      id, card_id: id, owner: 0, controller: 0, zone: 'Hand', name: `Carta de prueba ${id}`,
      display_visible_to_viewer: imageMode !== 'hidden',
      ...overrides
    };
  }

  /**
   * Ability definitions exactly as Phase serializes them on a hand card
   * (`GameObject.abilities`). `sheetActions` reads `ability_tag` and `cost` from
   * here to label each activation, so the fixture publishes them: two different
   * activations must never render as two identical "Activar" buttons.
   */
  const CYCLING = { kind: 'Activated', consumes_source: true, ability_tag: { type: 'Cycling' }, cost: { type: 'Composite', costs: [{ type: 'Mana', cost: { type: 'Cost', shards: [], generic: 2 } }, { type: 'Discard', count: { type: 'Fixed', value: 1 }, filter: null, random: false, self_ref: true }] } };
  const TAP_ABILITY = { kind: 'Activated', ability_tag: null, cost: { type: 'Tap' } };

  const hand = $derived(Array.from({ length: handCount }, (_, i) => {
    if (i === 0) return card(1000 + i, { name: 'Forest', zone: 'Hand', card_types: { core_types: ['Land'] }, printed_ref: { oracle_id: 'oracle-forest', face_name: 'Forest' } });
    if (i === 1) return card(1000 + i, { name: 'Grizzly Bears', card_types: { core_types: ['Creature'], subtypes: ['Bear'] }, power: 2, toughness: 2, printed_ref: { oracle_id: 'oracle-bears', face_name: 'Grizzly Bears' } });
    // Slot 2 publishes a cast plus TWO different activations. The card keeps
    // its identity (other suites pin `[data-card-id="1002"]`, its transform
    // state and its image); only the published `abilities` are added, which is
    // what `sheetActions` reads to label each activation.
    if (i === 2) return card(1000 + i, { name: 'Insectile Aberration', transformed: true, back_face: { name: 'Delver of Secrets' }, printed_ref: { oracle_id: 'oracle-delver', face_name: 'Insectile Aberration' }, card_types: { core_types: ['Creature'], subtypes: ['Insect'] }, power: 3, toughness: 2, abilities: [CYCLING, TAP_ABILITY] });
    if (i === 3) return card(1000 + i, { name: 'Lightning Bolt', mana_cost: '{R}', card_types: { core_types: ['Instant'] }, oracle_text: 'Lightning Bolt deals 3 damage to any target.' });
    if (i === 4) return card(1000 + i, { name: 'Insectile Aberration', transformed: true, back_face: { name: 'Delver of Secrets' }, card_types: { core_types: ['Creature'], subtypes: ['Insect'] }, power: 3, toughness: 2, abilities: [CYCLING, TAP_ABILITY] });
    return card(1000 + i, { name: `Hechizo ${i}`, mana_cost: '{2}{U}', oracle_text: 'Texto de prueba para verificar que la carta sigue siendo identificable sin ilustración.' });
  }));

  const battlefield = $derived([
    ...Array.from({ length: 6 }, (_, i) => card(2000 + i, { name: 'Forest', zone: 'Battlefield', card_types: { core_types: ['Land'] }, tapped: i % 2 === 0, printed_ref: { oracle_id: 'oracle-forest', face_name: 'Forest' } })),
    ...Array.from({ length: 4 }, (_, i) => card(2100 + i, { name: 'Grizzly Bears', zone: 'Battlefield', card_types: { core_types: ['Creature'], subtypes: ['Bear'] }, power: 2, toughness: 2, printed_ref: { oracle_id: 'oracle-bears', face_name: 'Grizzly Bears' }, attached_to: i === 0 ? 2101 : undefined, attachments: i === 1 ? [2100] : [] })),
    ...Array.from({ length: tokenCount }, (_, i) => card(3000 + i, { name: 'Soldier Token', zone: 'Battlefield', display_source: 'Token', card_types: { core_types: ['Creature'], subtypes: ['Soldier'] }, power: 1, toughness: 1, token_art: { power: 1, toughness: 1, colors: ['White'], subtypes: ['Soldier'], keywords: [], has_abilities: false } }))
  ]);

  // Optional second seat for deterministic *presentation* tests; no Phase rules or actions.
  const rivalBattlefield = $derived(battlefield.map((obj) => ({
    ...obj,
    id: obj.id + 5000,
    card_id: obj.card_id + 5000,
    owner: 1,
    controller: 1,
    attached_to: typeof obj.attached_to === 'number' ? obj.attached_to + 5000 : undefined,
    attachments: obj.attachments?.map((id) => id + 5000) ?? []
  })));
  /**
   * Scripted legality for `?actions=1`.
   *
   * Card ids are the fixture's own (1000+i). The shape is Phase's
   * `legal.by_object`; every entry is written out here rather than derived, so
   * a test can point at exactly which ambiguity it is exercising:
   *
   *   0 Forest        PlayLand
   *   1 Grizzly Bears CastSpell
   *   2 Insectile Aberration  CastSpell + two ActivateAbility (ambiguous on purpose)
   *   3 Lightning Bolt        CastSpell, two faces             (alternatives)
   *   4 Insectile Aberration  ActivateAbility outside a mana window (must stay visible)
   *   5 any           nothing                             (idle card)
   */
  const scriptedLegal = $derived.by(() => {
    const byObject: Record<string, GameAction[]> = {};
    if (!actionsMode) return byObject;
    for (const object of hand) {
      const id = object.id;
      const slot = (id - 1000) % 6;
      if (slot === 0) byObject[String(id)] = [{ type: 'PlayLand', data: { object_id: id, card_id: object.card_id } } as GameAction];
      else if (slot === 1) byObject[String(id)] = [{ type: 'CastSpell', data: { object_id: id, card_id: object.card_id, targets: [] } } as GameAction];
      else if (slot === 2) byObject[String(id)] = [
        { type: 'CastSpell', data: { object_id: id, card_id: object.card_id, targets: [] } } as GameAction,
        // Two activations of the *same* card: the pair this fixture exists for.
        // Phase publishes `ability_index` and the object publishes `abilities`,
        // and that is all the sheet may use to tell them apart.
        { type: 'ActivateAbility', data: { source_id: id, ability_index: 0 } } as GameAction,
        { type: 'ActivateAbility', data: { source_id: id, ability_index: 1 } } as GameAction
      ];
      else if (slot === 3) byObject[String(id)] = [
        { type: 'CastSpell', data: { object_id: id, card_id: object.card_id, targets: [] } } as GameAction,
        { type: 'CastSpell', data: { object_id: id, card_id: object.card_id, targets: [], face: 'Adventure' } } as GameAction
      ];
      else if (slot === 4) byObject[String(id)] = [
        { type: 'ActivateAbility', data: { source_id: id, ability_index: 0 } } as GameAction
      ];
    }
    return byObject;
  });

  /**
   * A scripted engine client: it answers `view` with the fixture's snapshot and
   * `action` with a new revision, so the sheet's dispatch path runs for real.
   * Nothing here evaluates a rule; it echoes what the test asked for.
   */
  onMount(() => {
    if (!actionsMode) return;
    const objects = Object.fromEntries([...hand, ...battlefield].map((object) => [String(object.id), object]));
    let revision = 1;
    const snapshot = (): EngineSnapshot => ({
      ok: true,
      revision,
      viewer: 0,
      state: {
        viewer: 0,
        turn_number: 1,
        active_player: 0,
        priority_player: 0,
        players: {},
        objects,
        waiting_for: { type: 'Priority' },
        battlefield: battlefield.map((object) => object.id),
        outcome: null
      },
      legal: { actions: [], by_object: scriptedLegal, spell_costs: {} },
      derived: { copied_permanents: [] },
      events: [],
      metrics: {}
    } as unknown as EngineSnapshot);
    session.snapshot = snapshot();
    session.status = 'ready';
    const client = (session as unknown as { client: EngineClient }).client;
    client.view = async () => snapshot();
    let receivedUserActions = 0;
    client.action = async (_viewer, action, _expectedRevision) => {
      // `apply()` synchronizes the seat's Phase-owned priority preferences
      // after the first response. Those two engine commands are not presses in
      // the hand sheet: keep them out of the scripted rejection sequence so
      // `?reject=1` refuses the second user action the test actually retries.
      const isPreferenceSync = action.type === 'SetPriorityPassingMode' || action.type === 'SetPhaseStops';
      if (!isPreferenceSync) receivedUserActions += 1;
      // UX-HAND 1.2 — rejection. The bridge answers a refused action with
      // `{ ok: false, rejected: true, code: 'invalid_action', error }`
      // (`crates/mtg-engine-wasm/src/lib.rs:submit`), and the sheet has to show
      // that sentence, stay open and let the player retry. The fixture is a
      // stub, so it cannot earn a real refusal; with `?reject=1` it answers the
      // second user action that way, on purpose and only there. That is
      // declared in the test: this proves the *presentation* of a rejection
      // with the production client code, not a rule.
      if (rejectMode && !isPreferenceSync && receivedUserActions === 2) {
        return {
          ok: false,
          rejected: true,
          code: 'invalid_action',
          error: 'La acción no es legal en este estado.',
          revision: revision - 1
        } as unknown as EngineSnapshot;
      }
      revision += 1;
      scriptedApplied = revision - 1;
      session.snapshot = snapshot();
      return snapshot();
    };
    session.error = null;
  });

  const allObjects = $derived(Object.fromEntries([...hand, ...battlefield, ...(mirrorEnabled ? rivalBattlefield : [])].map((o) => [String(o.id), o])));
  const cardWidth = $derived(Math.round(148 * session.cardScale));
</script>

<svelte:head><title>Mesa · pruebas de visibilidad</title></svelte:head>

<div class="stress app" style="--stress-card-w: {cardWidth}px; --arena-base-card-w: {Math.round(cardWidth * 0.84)}px" data-testid="stress-page" data-busy={session.busy} data-actions-applied={scriptedApplied}>
  <header>
    <h1>Pruebas de visibilidad</h1>
    <p>Fixture de interfaz determinista. No ejecuta reglas; la partida real está en <a href="/">/</a>.</p>
    <Settings />
  </header>
  {#if session.error}<div role="alert">{session.error}</div>{/if}
  <div class="controls">
    <label>Mano <input type="number" min="0" max="60" bind:value={handCount} /></label>
    <label>Fichas <input type="number" min="0" max="60" bind:value={tokenCount} /></label>
    <label>Imágenes
      <select bind:value={imageMode}>
        <option value="fallback">Fallback identificable</option>
        <option value="hidden">Información oculta</option>
      </select>
    </label>
  </div>
  {#if mirrorEnabled}
    <Battlefield objects={rivalBattlefield} {metas} owner={1} side="opponent" label="Campo rival de prueba" />
  {/if}
  <Battlefield objects={battlefield} {metas} owner={0} label="Campo de prueba" />
  <Hand objects={hand} {metas} title="Mano de prueba" />
  <InspectDialog {metas} objects={allObjects} byObject={{}} />
</div>

<style>
  .stress { --card-w: min(var(--stress-card-w), calc((100vw - 6rem) / 2)); grid-template-columns: minmax(0, 1fr); max-width: 1600px; margin: 0 auto; padding: .8rem; display: grid; gap: .8rem; }
  /* Match Board.svelte's Arena short-viewport card cap: /stress is a
   * presentation-only comparison fixture, never the rules authority. */
  @media (min-width: 1100px) and (max-height: 1000px) {
    .stress {
      --card-w: min(var(--arena-base-card-w), 15dvh, calc((100vw - 6rem) / 2));
    }
  }
  .stress > * { min-width: 0; }
  /* Unlike the game board's viewport grid, this lab is an auto-sized grid.
   * Give each field an independent height budget: sizing a field from its own
   * intrinsic content otherwise feeds its shrinking tiles back into itself and
   * settles at the 112px minimum, regardless of available desktop space. */
  .stress :global(> .battlefield) { height: clamp(160px, 22dvh, 230px); min-height: clamp(160px, 22dvh, 230px); }
  header { display: flex; flex-wrap: wrap; align-items: center; gap: .8rem; }
  h1 { font-size: 1.2rem; margin: 0; }
  /* `flex: 1` (basis 0) lets the paragraph shrink under the heading and its
     text spills over it at 320 px. A real minimum basis makes it wrap instead. */
  header p { margin: 0; color: var(--ink-muted); font-size: .85rem; flex: 1 1 16rem; }
  .controls { display: flex; flex-wrap: wrap; gap: .8rem; background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: .6rem; }
  label { display: grid; gap: .25rem; font-size: .8rem; color: var(--ink-muted); }
  input, select { background: var(--surface-2); border: 1px solid var(--line); color: var(--ink); border-radius: 8px; padding: .35rem; }
</style>
