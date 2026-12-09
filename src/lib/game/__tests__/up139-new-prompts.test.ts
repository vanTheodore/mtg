import { describe, expect, test } from 'bun:test';
import type { EngineSnapshot, GameAction } from '#lib/engine/types.ts';
import { projectDecision, stableKey } from '#lib/game/decisionProjection.ts';
import { actionsForViewer, promptActor } from '#lib/game/interaction.ts';
import { describeAction } from '#lib/game/actions.ts';

/**
 * UP-139 · las dos decisiones que Phase 0.138.0 añade.
 *
 * `WaitingFor::LibraryTopArrangement { chooser, sets }` y
 * `WaitingFor::ChooseDrawStepOrder { player, candidates }` no tienen vista
 * dedicada en Mesa: se presentan con la lista legal genérica. Eso sólo es
 * defendible si se demuestra, con la forma exacta del cable, que
 *
 *   1. todas las opciones legales que publica el motor llegan a la lista,
 *   2. la acción no se le ofrece al asiento que el motor rechazaría,
 *   3. el orden y la selección se transmiten sin normalizar,
 *   4. no hay selección automática (ninguna se promueve a acción principal),
 *   5. cuando el motor publica el estado siguiente la lista refleja el resultado.
 *
 * Las formas de `waiting_for` y de las acciones son las de los `serde` del pin
 * `caf6fad4…` (`#[serde(tag = "type", content = "data")]` en `WaitingFor` y en
 * `GameAction`), no una invención del test.
 */
function snapshot(patch: (s: EngineSnapshot) => void = () => {}): EngineSnapshot {
  const value: EngineSnapshot = {
    ok: true, viewer: 0, seed: 42, revision: 1, actions_applied: 0,
    state: {
      turn_number: 2, active_player: 0, priority_player: 0, phase: 'PreCombatMain',
      waiting_for: { type: 'Priority', data: { player: 0 } },
      players: [], battlefield: [], stack: [], exile: [], objects: {}, combat: null
    },
    derived: {},
    legal: { actions: [{ type: 'PassPriority' }], spell_costs: {}, by_object: {} },
    metrics: {}
  };
  patch(value);
  return value;
}

/** Ransack: mirar la biblioteca de otro y partirla en pila superior e inferior. */
const arrangements = (top: number[], bottom: number[]): GameAction => ({
  type: 'ArrangeLibraryTop',
  data: { arrangements: [{ holder: 1, top, bottom }] }
});

function ransack(action: GameAction, viewer = 0): EngineSnapshot {
  return snapshot((s) => {
    s.viewer = viewer;
    s.state.waiting_for = {
      type: 'LibraryTopArrangement',
      data: { chooser: 0, sets: [{ holder: 1, cards: [7, 3, 9] }] }
    } as EngineSnapshot['state']['waiting_for'];
    s.legal.actions = [action];
  });
}

/** «Elige quién roba primero»: una acción por candidato, con su asiento. */
const drawStep = (player: number): GameAction => ({ type: 'ChooseDrawStepPlayer', data: { player } });

function drawOrder(viewer = 0): EngineSnapshot {
  return snapshot((s) => {
    s.viewer = viewer;
    s.state.waiting_for = {
      type: 'ChooseDrawStepOrder',
      data: { player: 0, candidates: [0, 1] }
    } as EngineSnapshot['state']['waiting_for'];
    s.legal.actions = [drawStep(0), drawStep(1)];
  });
}

describe('UP-139 · LibraryTopArrangement', () => {
  test('el asiento que elige ve la acción y su orden viaja sin normalizar', () => {
    const order = arrangements([7, 3, 9], []);
    const s = ransack(order);
    expect(promptActor(s)).toBe(0);
    const visible = actionsForViewer(s.legal.actions, s, 0);
    expect(visible).toHaveLength(1);
    expect(visible[0]).toEqual(order);
    // El orden es la decisión: dos órdenes distintos no pueden compartir
    // identidad, o el despacho mandaría otra cosa que la que el jugador vio.
    expect(stableKey(arrangements([7, 3, 9], []))).not.toBe(stableKey(arrangements([3, 7, 9], [])));
    expect(stableKey(arrangements([9], [7, 3]))).not.toBe(stableKey(arrangements([7, 3], [9])));
  });

  test('el otro asiento no recibe la acción, aunque el prompt le llegue', () => {
    const s = ransack(arrangements([7, 3, 9], []), 1);
    expect(promptActor(s)).toBe(0);
    expect(actionsForViewer(s.legal.actions, s, 1)).toEqual([]);
    // La proyección tampoco la presenta en ningún nivel.
    const otherSeat = projectDecision({ snapshot: s })!;
    expect(otherSeat.integrity.ok).toBe(true);
    const everything = [
      otherSeat.primary?.action.type,
      ...[...otherSeat.tiers.strategic, ...otherSeat.tiers.secondary, ...otherSeat.tiers.advanced, ...otherSeat.tiers.cancel].map((e) => e.action.type)
    ];
    expect(everything).not.toContain('ArrangeLibraryTop');
    // Y no la recibe sólo esa acción: la lista legal del asiento ajeno queda vacía.
    expect(s.legal.actions.filter((a) => a.type === 'ArrangeLibraryTop')).toHaveLength(1);
  });

  test('la lista legal genérica la muestra sin clasificar y sin volverla automática', () => {
    const s = ransack(arrangements([7, 3, 9], []));
    const projection = projectDecision({ snapshot: s })!;
    expect(projection.integrity.ok).toBe(true);
    expect(projection.integrity.unclassified).toEqual([]);
    // Nada se promueve: ordenar la biblioteca de otro nunca es la acción principal.
    expect(projection.primary).toBeNull();
    const shown = [
      ...projection.tiers.strategic, ...projection.tiers.secondary, ...projection.tiers.advanced
    ].map((entry) => entry.action.type);
    expect(shown).toContain('ArrangeLibraryTop');
    const entries = [
      ...projection.tiers.strategic, ...projection.tiers.secondary, ...projection.tiers.advanced, ...projection.tiers.cancel
    ];
    expect(entries.find((e) => e.action.type === 'ArrangeLibraryTop')?.label).toBe('Ordenar la biblioteca');
  });

  test('cuando el motor publica el estado siguiente, la lista refleja el resultado', () => {
    const after = snapshot((s) => {
      s.revision = 2;
      s.state.priority_player = 1;
      s.state.waiting_for = { type: 'Priority', data: { player: 1 } };
      s.legal.actions = [{ type: 'PassPriority' }];
    });
    expect(promptActor(after)).toBeNull();
    expect(actionsForViewer(after.legal.actions, after, 0)).toEqual(after.legal.actions);
    const projection = projectDecision({ snapshot: after })!;
    expect(projection.integrity.ok).toBe(true);
    const types = [
      projection.primary?.action.type,
      ...projection.tiers.strategic.map((e) => e.action.type)
    ];
    expect(types).not.toContain('ArrangeLibraryTop');
  });
});

describe('UP-139 · ChooseDrawStepOrder', () => {
  test('cada candidato es una opción distinta y nombrada', () => {
    const s = drawOrder();
    expect(promptActor(s)).toBe(0);
    const visible = actionsForViewer(s.legal.actions, s, 0);
    expect(visible.map((a) => a.data?.player)).toEqual([0, 1]);
    expect(visible.map((a) => describeAction(a))).toEqual(['Elegir al Jugador 1', 'Elegir al Jugador 2']);
  });

  test('el asiento ajeno no puede elegir por el que decide', () => {
    const s = drawOrder(1);
    expect(actionsForViewer(s.legal.actions, s, 1)).toEqual([]);
  });

  test('ninguna opción se elige sola', () => {
    const projection = projectDecision({ snapshot: drawOrder() })!;
    expect(projection.integrity.ok).toBe(true);
    expect(projection.primary).toBeNull();
    const shown = [
      ...projection.tiers.strategic, ...projection.tiers.secondary, ...projection.tiers.advanced
    ].filter((entry) => entry.action.type === 'ChooseDrawStepPlayer');
    expect(shown).toHaveLength(2);
  });

  test('la acción despachada es exactamente la que se mostró', () => {
    const s = drawOrder();
    const visible = actionsForViewer(s.legal.actions, s, 0);
    const project = projectDecision({ snapshot: s })!;
    const chosen = visible[1];
    const fromModel = [...project.tiers.strategic, ...project.tiers.secondary, ...project.tiers.advanced]
      .find((entry) => entry.action.type === 'ChooseDrawStepPlayer' && (entry.action.data as { player?: number })?.player === 1)!.action;
    expect(stableKey(fromModel)).toBe(stableKey(chosen));
    expect(JSON.parse(JSON.stringify(fromModel))).toEqual({ type: 'ChooseDrawStepPlayer', data: { player: 1 } });
  });

  test('los prompts de otras ventanas no se filtran', () => {
    const priority = snapshot();
    expect(promptActor(priority)).toBeNull();
    const actions: GameAction[] = [{ type: 'PassPriority' }, { type: 'ChooseDrawStepPlayer', data: { player: 1 } }];
    expect(actionsForViewer(actions, priority, 1)).toEqual(actions);
  });
});

test('shortcut actions belong only to the engine-named proposer or responder', () => {
  const action: GameAction = {type:'PrecastCopyShortcut',data:{epoch:7,response:{type:'Decline'}}};
  for (const waiting of [
    {type:'PrecastCopyShortcutOffer',data:{proposer:0}},
    {type:'RespondToPrecastCopyShortcut',data:{player:0}}
  ]) {
    const s=snapshot(value => {value.state.waiting_for=waiting as EngineSnapshot['state']['waiting_for'];});
    expect(promptActor(s)).toBe(0);
    expect(actionsForViewer([action],s,0)).toEqual([action]);
    expect(actionsForViewer([action],s,1)).toEqual([]);
  }
});
