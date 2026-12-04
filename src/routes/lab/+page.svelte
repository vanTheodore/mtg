<script lang="ts">
  /**
   * `/lab` · UX-BOARD 2.0 — banco de composiciones ejecutables.
   *
   * Ruta **experimental**, no enlazada desde la aplicación: construye estados
   * con la forma exacta que publica Phase (`EngineSnapshot`), los publica en la
   * sesión real y deja que las superficies reales los pinten con cuatro
   * composiciones distintas. Nada de aquí se despliega ni sustituye a `/`.
   *
   *   ?variant=d1|d3|m1|m2   composición
   *   ?state=initial|dense|combat|damage|hand|stack   estado de la mesa
   */
  import { onMount } from 'svelte';
  import LabBoard from '#lib/components/lab/LabBoard.svelte';
  import { session } from '#lib/game/session.svelte.ts';
  import type { CardMeta, EngineSnapshot, GameObject } from '#lib/engine/types.ts';

  const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
  const variantParam = params.get('variant');
  const variant = (['d1', 'd3', 'm1', 'm2'].includes(variantParam ?? '') ? variantParam : 'd1') as 'd1' | 'd3' | 'm1' | 'm2';
  const stateParam = params.get('state');
  const state = (['initial', 'dense', 'combat', 'damage', 'hand', 'stack'].includes(stateParam ?? '') ? stateParam : 'dense') as
    | 'initial' | 'dense' | 'combat' | 'damage' | 'hand' | 'stack';

  let id = 4000;
  const nextId = () => (id += 1);

  type Overrides = Partial<GameObject>;
  function card(name: string, overrides: Overrides = {}): GameObject {
    const cardId = nextId();
    return {
      id: cardId,
      card_id: cardId,
      owner: 0,
      controller: 0,
      zone: 'Battlefield',
      name,
      ...overrides
    } as GameObject;
  }

  const LAND = (name: string, owner = 0) => card(name, { owner, controller: owner, card_types: { core_types: ['Land'] }, tapped: false });
  const CREATURE = (name: string, power: number, toughness: number, owner = 0, extra: Overrides = {}) =>
    card(name, { owner, controller: owner, card_types: { core_types: ['Creature'] }, power, toughness, ...extra });
  const TOKEN = (name: string, power: number, toughness: number, owner = 0) =>
    card(name, {
      owner, controller: owner, card_types: { core_types: ['Creature'] }, power, toughness,
      display_source: 'Token', token_art: { power, toughness, colors: ['White'], subtypes: ['Soldier'], keywords: [], has_abilities: false }
    } as Overrides);
  const SPELL = (name: string, overrides: Overrides = {}) =>
    card(name, { zone: 'Hand', card_types: { core_types: ['Instant'] }, mana_cost: '{1}{G}', oracle_text: 'Texto de la carta en la mano.', ...overrides });

  function build() {
    const mine: GameObject[] = [];
    const rival: GameObject[] = [];
    const hand: GameObject[] = [];
    let waiting: { type: string; data?: Record<string, unknown> } = { type: 'Priority' };
    let derived: Record<string, unknown> = {};
    let stack: unknown[] = [];
    let turn = 4;

    if (state === 'initial') {
      mine.push(LAND('Forest'), LAND('Plains'));
      rival.push(LAND('Island'));
      hand.push(SPELL('Forest', { card_types: { core_types: ['Land'] } }), SPELL('Grizzly Bears', { card_types: { core_types: ['Creature'] }, power: 2, toughness: 2 }),
        SPELL('Lightning Bolt', { mana_cost: '{R}' }), SPELL('Plains', { card_types: { core_types: ['Land'] } }),
        SPELL('Forest', { card_types: { core_types: ['Land'] } }), SPELL('Rampant Growth'), SPELL('Giant Growth'));
      turn = 2;
    } else if (state === 'dense') {
      mine.push(
        LAND('Forest'), LAND('Forest'), LAND('Plains'), LAND('Plains'), LAND('Forest', 0),
        CREATURE('Grizzly Bears', 2, 2), CREATURE('Savannah Lions', 2, 1), CREATURE('Elvish Mystic', 1, 1),
        CREATURE('Chandra, Novice Pyromancer', 3, 3, 0, { card_types: { core_types: ['Planeswalker'] }, loyalty: 4 } as Overrides),
        TOKEN('Soldier', 1, 1), TOKEN('Soldier', 1, 1)
      );
      rival.push(
        LAND('Island'), LAND('Island'), LAND('Swamp'), LAND('Swamp'),
        CREATURE('Air Elemental', 4, 4, 1), CREATURE('Grizzly Bears', 2, 2, 1), CREATURE('Merfolk Looter', 2, 2, 1),
        CREATURE('Chandra, Novice Pyromancer', 3, 3, 1, { card_types: { core_types: ['Planeswalker'] }, loyalty: 3 } as Overrides),
        TOKEN('Spirit', 1, 1, 1)
      );
      for (let i = 0; i < 9; i += 1) hand.push(SPELL(`Carta ${i + 1}`, { mana_cost: `{${i % 4}}{G}` }));
      turn = 7;
    } else if (state === 'combat') {
      const attackers = [
        CREATURE('Grizzly Bears', 2, 2), CREATURE('Savannah Lions', 2, 1),
        CREATURE('Air Elemental', 4, 4), TOKEN('Soldier', 1, 1)
      ];
      mine.push(LAND('Forest'), LAND('Plains'), LAND('Plains'), ...attackers);
      rival.push(LAND('Island'), LAND('Swamp'), CREATURE('Merfolk Looter', 2, 2, 1));
      for (let i = 0; i < 5; i += 1) hand.push(SPELL(`Carta ${i + 1}`));
      waiting = { type: 'DeclareAttackers', data: { player: 0, valid_attacker_ids: attackers.map((a) => a.id) } };
      turn = 5;
    } else if (state === 'damage') {
      const attacker = CREATURE('Air Elemental', 6, 6, 0, { has_trample: true } as Overrides);
      const b1 = CREATURE('Grizzly Bears', 2, 3, 1);
      const b2 = CREATURE('Savannah Lions', 2, 1, 1);
      mine.push(LAND('Forest'), LAND('Plains'), attacker);
      rival.push(LAND('Island'), LAND('Swamp'), b1, b2);
      for (let i = 0; i < 4; i += 1) hand.push(SPELL(`Carta ${i + 1}`));
      waiting = {
        type: 'AssignCombatDamage',
        data: {
          player: 0, attacker_id: attacker.id, total_damage: 6,
          blockers: [{ blocker_id: b1.id, lethal_minimum: 3 }, { blocker_id: b2.id, lethal_minimum: 1 }],
          trample: 'Standard', defending_player: 1,
          attack_target: { type: 'Player', data: 1 }, assignment_modes: ['Normal']
        }
      };
      derived = {
        waiting_for_identity: 'lab-damage',
        combat_damage_normal_total: 6,
        attack_targets: { [String(attacker.id)]: { type: 'Player', data: 1 } },
        combat_damage_suggestion: { assignments: [[b1.id, 3], [b2.id, 1]], trample_damage: 2, controller_damage: 0 }
      };
      turn = 6;
    } else if (state === 'hand') {
      mine.push(LAND('Forest'), LAND('Plains'), LAND('Island'), CREATURE('Grizzly Bears', 2, 2), TOKEN('Soldier', 1, 1));
      rival.push(LAND('Swamp'), CREATURE('Air Elemental', 4, 4, 1));
      for (let i = 0; i < 17; i += 1) {
        hand.push(i % 5 === 0
          ? SPELL('Forest', { card_types: { core_types: ['Land'] } })
          : SPELL(`Carta ${i + 1}`, { mana_cost: `{${i % 5}}{G}` }));
      }
      turn = 9;
    } else if (state === 'stack') {
      mine.push(LAND('Forest'), LAND('Island'), CREATURE('Grizzly Bears', 2, 2), CREATURE('Elvish Mystic', 1, 1));
      rival.push(LAND('Swamp'), CREATURE('Air Elemental', 4, 4, 1));
      for (let i = 0; i < 4; i += 1) hand.push(SPELL(`Carta ${i + 1}`));
      const spells = ['Lightning Bolt', 'Counterspell', 'Giant Growth', 'Doom Blade', 'Rampant Growth', 'Shock'];
      stack = spells.map((name, i) => {
        const source = card(name, { zone: 'Stack', owner: i % 2, controller: i % 2 });
        return { id: source.id, source_id: source.id, controller: i % 2, kind: { type: 'Spell' } };
      });
      derived = {
        stack_entry_details: Object.fromEntries(
          (stack as { id: number }[]).map((entry, i) => [String(entry.id), { source_name: spells[i], kind_label: 'Hechizo' }])
        )
      };
      turn = 8;
    }

    return { mine, rival, hand, waiting, derived, stack, turn };
  }

  const built = build();
  const battlefield = [...built.mine, ...built.rival];
  const objects: Record<string, GameObject> = {};
  for (const object of [...battlefield, ...built.hand]) objects[String(object.id)] = object;

  const snapshot = {
    ok: true,
    viewer: 0,
    seed: 42,
    revision: 7,
    actions_applied: 7,
    metrics: {},
    state: {
      viewer: 0,
      turn_number: built.turn,
      active_player: 0,
      priority_player: 0,
      phase: built.waiting.type === 'DeclareAttackers' ? 'Combat' : built.waiting.type === 'AssignCombatDamage' ? 'CombatDamage' : 'PrecombatMain',
      players: [
        { id: 0, name: 'Tú', life: 18, poison: 0, mana_pool: {}, lands_played: 0, hand: built.hand.map((c) => c.id), graveyard: [], library: [] },
        { id: 1, name: 'Rival', life: 14, poison: 0, mana_pool: {}, lands_played: 0, hand: Array.from({ length: 1 }, () => 0), graveyard: [], library: [] }
      ],
      battlefield: battlefield.map((object) => object.id),
      stack: built.stack,
      exile: [],
      objects,
      waiting_for: built.waiting,
      combat: { attackers: [], blocker_assignments: {}, blocker_to_attacker: {} },
      outcome: null
    },
    derived: built.derived,
    legal: { actions: [], spell_costs: {}, by_object: {} },
    events: []
  } as unknown as EngineSnapshot;

  const metas: Record<string, CardMeta> = {};

  onMount(() => {
    // La revisión visual se mide en oscuro: el tema es del dispositivo, no de
    // la composición, y aquí se fija para poder comparar las variantes.
    document.documentElement.dataset.theme = params.get('theme') === 'light' ? 'light' : 'dark';
    session.density = 'compact';
    session.snapshot = snapshot;
    session.status = 'ready';
    session.busy = false;
    session.error = null;
    session.revealedViewer = 0;
    session.revealedTurn = snapshot.state.turn_number;
    session.inspect = null;
    session.selected = null;
  });

  const caption = `UX-BOARD 2.0 · ${variant.toUpperCase()} · ${state}`;
</script>

<svelte:head><title>Mesa · laboratorio de composición</title></svelte:head>

<div class="lab-root" data-board-style="arena">
  {#if params.get('chrome') !== '0'}
    <p class="caption" data-lab-caption>{caption}</p>
  {/if}
  <div class="stage"><LabBoard {variant} objects={battlefield} {metas} viewer={0} /></div>
</div>

<style>
  .lab-root { height: 100dvh; display: grid; grid-template-rows: auto minmax(0, 1fr); background: #070d18; overflow: hidden; }
  .stage { position: relative; min-height: 0; overflow: hidden; }
  .caption {
    margin: 0; padding: .3rem .8rem; font: 600 11px/1.4 ui-monospace, monospace;
    color: #7f93b0; background: #05090f; border-bottom: 1px solid #121c2e;
    letter-spacing: .06em; text-transform: uppercase;
  }
</style>
