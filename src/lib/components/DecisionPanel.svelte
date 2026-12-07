<script lang="ts">
  import { session } from '#lib/game/session.svelte.ts';
  import { actionPriority, actionsForObject, decisionGuide, describeAction, isKeepHand } from '#lib/game/actions.ts';
  import { actionsForViewer } from '#lib/game/interaction.ts';
  import DamageAssignment from './DamageAssignment.svelte';
  import TargetPrompt from './TargetPrompt.svelte';
  import DiscardPrompt from './DiscardPrompt.svelte';
  import ChooseXPrompt from './ChooseXPrompt.svelte';
  import TriggerOrderPrompt from './TriggerOrderPrompt.svelte';
  import ModeChoicePrompt from './ModeChoicePrompt.svelte';
  import SearchPrompt from './SearchPrompt.svelte';
  import DigPrompt from './DigPrompt.svelte';
  import OptionalEffectPrompt from './OptionalEffectPrompt.svelte';
  import PayAmountPrompt from './PayAmountPrompt.svelte';
  import RevealPrompt from './RevealPrompt.svelte';
  import UnlessPrompt from './UnlessPrompt.svelte';
  import PairPrompt from './PairPrompt.svelte';
  import TokenHostPrompt from './TokenHostPrompt.svelte';
  import UnlessBranchPrompt from './UnlessBranchPrompt.svelte';
  import TributePrompt from './TributePrompt.svelte';
  import WardSacrificePrompt from './WardSacrificePrompt.svelte';
  import StartingPlayerPrompt from './StartingPlayerPrompt.svelte';
  import ScryPrompt from './ScryPrompt.svelte';
  import TapPowerPrompt from './TapPowerPrompt.svelte';
  import EquipPrompt from './EquipPrompt.svelte';
  import StationPrompt from './StationPrompt.svelte';
  import MultiTargetPrompt from './MultiTargetPrompt.svelte';
  import DistributePrompt from './DistributePrompt.svelte';
  import MoveCountersPrompt from './MoveCountersPrompt.svelte';
  import RetargetPrompt from './RetargetPrompt.svelte';
  import ChooseObjectsPrompt from './ChooseObjectsPrompt.svelte';
  import ProliferatePrompt from './ProliferatePrompt.svelte';
  import TimeTravelPrompt from './TimeTravelPrompt.svelte';
  import CategoryPrompt from './CategoryPrompt.svelte';
  import CopyChosenPrompt from './CopyChosenPrompt.svelte';
  import BoardChoicePrompt from './BoardChoicePrompt.svelte';
  import RemoveCountersPrompt from './RemoveCountersPrompt.svelte';
  import CopyRetargetPrompt from './CopyRetargetPrompt.svelte';
  import VotePrompt from './VotePrompt.svelte';
  import ExploreChoicePrompt from './ExploreChoicePrompt.svelte';
  import SeparatePilesPrompt from './SeparatePilesPrompt.svelte';
  import MiracleRevealPrompt from './MiracleRevealPrompt.svelte';
  import CastOfferPrompt from './CastOfferPrompt.svelte';
  import MeldPairPrompt from './MeldPairPrompt.svelte';
  import MeldAttackPrompt from './MeldAttackPrompt.svelte';
  import EntryAttackPrompt from './EntryAttackPrompt.svelte';
  import ReplacementPrompt from './ReplacementPrompt.svelte';
  import ReplacementOrderPrompt from './ReplacementOrderPrompt.svelte';
  import CopyTargetPrompt from './CopyTargetPrompt.svelte';
  import ResolveAllConsentPrompt from './ResolveAllConsentPrompt.svelte';
  import UntapChoicePrompt from './UntapChoicePrompt.svelte';
  import UntapSubsetPrompt from './UntapSubsetPrompt.svelte';
  import ExertChoicePrompt from './ExertChoicePrompt.svelte';
  import EnlistChoicePrompt from './EnlistChoicePrompt.svelte';
  import PayCostPrompt from './PayCostPrompt.svelte';
  import PhyrexianPaymentPrompt from './PhyrexianPaymentPrompt.svelte';
  import CombatTaxPrompt from './CombatTaxPrompt.svelte';
  import OptionalCostPrompt from './OptionalCostPrompt.svelte';
  import DefilerPaymentPrompt from './DefilerPaymentPrompt.svelte';
  import ChooseFromZonePrompt from './ChooseFromZonePrompt.svelte';
  import ModalFacePrompt from './ModalFacePrompt.svelte';
  import AlternativeCastPrompt from './AlternativeCastPrompt.svelte';
  import CastingVariantPrompt from './CastingVariantPrompt.svelte';
  import TypeSlotPrompt from './TypeSlotPrompt.svelte';
  import SplicePrompt from './SplicePrompt.svelte';
  import MutateMergePrompt from './MutateMergePrompt.svelte';
  import CipherPrompt from './CipherPrompt.svelte';
  import CostOrderPrompt from './CostOrderPrompt.svelte';
  import ResolutionPaymentPrompt from './ResolutionPaymentPrompt.svelte';
  import GiftRecipientPrompt from './GiftRecipientPrompt.svelte';
  import TopOrBottomPrompt from './TopOrBottomPrompt.svelte';
  import ClashOpponentPrompt from './ClashOpponentPrompt.svelte';
  import ExactCandidatePrompt from './ExactCandidatePrompt.svelte';
  import DungeonPrompt from './DungeonPrompt.svelte';
  import PickOnePrompt from './PickOnePrompt.svelte';
  import SpecializePrompt from './SpecializePrompt.svelte';
  import RoomDoorPrompt from './RoomDoorPrompt.svelte';
  import PickExactlyOnePrompt from './PickExactlyOnePrompt.svelte';
  import SelectFromListPrompt from './SelectFromListPrompt.svelte';
  import ClashPlacementPrompt from './ClashPlacementPrompt.svelte';
  import SideboardPrompt from './SideboardPrompt.svelte';
  import PlayDrawPrompt from './PlayDrawPrompt.svelte';
  import BottomOrderPrompt from './BottomOrderPrompt.svelte';
  import { manaText } from '#lib/game/cards.ts';
  import { actionObjectId, attackTargets, isManaActionInWindow, isManaPrompt, isTargetPrompt, manaActions, manualCast, targetLabel } from '#lib/game/interaction.ts';
  import CombatDeclaration from './CombatDeclaration.svelte';
  import { projectDecision } from '#lib/game/decisionProjection.ts';
  import { boardChoiceHasExtraActions, boardChoiceResponseType } from '#lib/game/board-choice.ts';
  import { combatAuthority } from '#lib/game/combat.ts';
  import type { GameAction } from '#lib/engine/types.ts';
  import DecisionContext from './DecisionContext.svelte';
  import PrimaryAction from './PrimaryAction.svelte';
  import DecisionTiers from './DecisionTiers.svelte';
  import { surfaceModeForWaiting } from '#lib/game/waiting-for-registry.ts';

  let { boardChoiceExternal = false }: { boardChoiceExternal?: boolean } = $props();
  const s = $derived(session.snapshot);

  /**
   * En el teléfono este panel se fija al borde de la pantalla (arena.css, «un
   * teléfono es una pantalla»), así que deja de ocupar su fila en el flujo. La
   * mesa que hay detrás necesita saber cuánto mide para reservar ese alto: si
   * no, lo último del campo quedaría siempre debajo del panel.
   *
   * Se publica como `--decision-h` en el elemento raíz, medido de verdad y no
   * estimado, y se recalcula con cada cambio de contenido (la guía de Phase
   * pasa de dos a tres líneas según lo que pregunte).
   */
  let root = $state<HTMLElement | null>(null);
  $effect(() => {
    const element = root;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const publish = () => {
      const height = Math.ceil(element.getBoundingClientRect().height);
      document.documentElement.style.setProperty('--decision-h', `${height}px`);
    };
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(element);
    return () => observer.disconnect();
  });
  const waiting = $derived(s?.state.waiting_for);
  const kind = $derived(waiting?.type);
  const surfaceMode = $derived(session.boardChoice ? 'floating-rail' : surfaceModeForWaiting(kind));
  const choiceHasExtras = $derived(session.boardChoice ? boardChoiceHasExtraActions(session.boardChoice, s?.legal.actions ?? []) : false);
  let peeking = $state(false);
  $effect(() => {
    void s?.revision;
    void kind;
    peeking = false;
  });

  /**
   * UX-DECISION: el orquestador sigue siendo este panel, pero la *decisión* de
   * qué superficie domina ya no vive aquí. `projectDecision` es una función
   * pura que clasifica las acciones legales de Phase; los componentes
   * especializados de la cadena de abajo siguen siendo la autoridad para las
   * ~100 ventanas complejas.
   *
   * Sólo seis ventanas tienen superficie genérica propia (prioridad, pago de
   * maná y declaración de combate). Todo lo demás se marca como especialista:
   * no se le superpone un botón principal engañoso y sus opciones legales
   * permanecen accesibles bajo demanda.
   */
  const GENERIC_KINDS = new Set([
    'Priority', 'ManaPayment', 'ManaAbilityManaPayment', 'ManaSourceSelection',
    'DeclareAttackers', 'DeclareBlockers'
  ]);
  const specialistActive = $derived(!GENERIC_KINDS.has(kind ?? ''));
  const stackCount = $derived(s?.state.stack?.length ?? 0);
  /** Sólo una carta con acciones legales propias compite con «Pasar». Una
   * selección abierta por privacidad hotseat (sin acciones en esta ventana)
   * no debe quitarle al jugador el botón principal. */
  const hasSelectedActions = $derived(
    session.selected !== null &&
    (s?.legal.by_object?.[String(session.selected)]?.length ?? 0) > 0
  );
  const projection = $derived(projectDecision({
    snapshot: s ?? null,
    selectedId: session.selected,
    attackDraft: session.attacks,
    blockDraft: session.blocks,
    specialistActive,
    // Sólo una carta seleccionada durante la prioridad compite con la acción
    // principal. En ventanas de pago o de combate el botón de confirmación
    // debe seguir dominando aunque el jugador haya tocado una fuente/criatura.
    // Con un hechizo en la pila la cesión/respuesta es dominante aunque
    // quede una carta seleccionada: la superficie de esa carta no debe
    // esconder «Pasar · permitir respuestas».
    suppressPrimary: kind === 'Priority' && stackCount === 0 && hasSelectedActions
  }));

  const objects = $derived(s?.state.objects ?? {});
  /**
   * La ventana de combate viva pertenece a otro asiento (o no tiene actor
   * conocido): el panel no debe monopolizar la ventana con opciones de mesa.
   */
  const inertCombat = $derived(
    (kind === 'DeclareAttackers' || kind === 'DeclareBlockers') && !combatAuthority(s ?? null).canAct
  );
  const actions = $derived.by(() => {
    const seen = new Set<string>();
    // UP-139: un prompt que sólo puede responder un asiento (ordenar la
    // biblioteca de otro, elegir quién roba primero) se publica a toda la mesa;
    // la acción no se le ofrece a quien el motor rechazaría por autoridad.
    return actionsForViewer(
      [...(s?.legal.actions ?? [])].sort((a, b) => actionPriority(a) - actionPriority(b)).filter((a) => {
        const key = JSON.stringify(a); if (seen.has(key)) return false; seen.add(key); return true;
      }),
      s ?? null,
      s?.viewer ?? 0
    );
  });
  const selected = $derived(session.selected !== null ? objects[String(session.selected)] : undefined);
  const selectedActions = $derived(selected ? actionsForObject(s?.legal.by_object ?? {}, selected.id) : []);
  const casts = $derived(selectedActions.filter((a) => a.type === 'CastSpell'));
  const selectedMana = $derived(selected ? manaActionsFor(selected.id) : []);
  const otherSelected = $derived(selectedActions.filter((a) => a.type !== 'CastSpell' && !isManaActionInWindow(s, a)));
  const targetPrompt = $derived(isTargetPrompt(s));
  const manaPrompt = $derived(isManaPrompt(s));
  const progress = $derived(waiting?.data?.selection);
  const pendingId = $derived(waiting?.data?.pending_cast?.object_id);
  const pending = $derived(pendingId !== undefined ? objects[String(pendingId)] : undefined);
  const pendingCost = $derived(waiting?.data?.pending_cast?.cost ?? (pendingId !== undefined ? s?.legal.spell_costs[String(pendingId)] : undefined));
  const sources = $derived(manaActionsFor());
  const REPRESENTED = new Set(['Priority', 'MulliganDecision', 'DiscardToHandSize', 'ConniveDiscard', 'TargetSelection', 'TriggerTargetSelection', 'ManaPayment', 'ManaAbilityManaPayment', 'ManaSourceSelection', 'DeclareAttackers', 'DeclareBlockers', 'AssignCombatDamage', 'AssignBlockerDamage', 'DiscardChoice', 'WardDiscardChoice', 'ChooseXValue', 'OrderTriggers', 'ModeChoice', 'AbilityModeChoice', 'SearchChoice', 'DigChoice', 'OptionalEffectChoice', 'OpponentMayChoice', 'PayAmountChoice', 'RevealChoice', 'PairChoice', 'ChooseTokenHost', 'GameOver', 'UnlessPayment', 'UnlessPaymentChooseCost', 'TributeChoice', 'WardSacrificeChoice', 'ChooseStartingPlayer', 'ScryChoice', 'SurveilChoice', 'CrewVehicle', 'SaddleMount', 'EquipTarget', 'StationTarget', 'MultiTargetSelection', 'DistributeAmong', 'MoveCountersDistribution', 'RetargetChoice', 'ChooseObjectsSelection', 'ProliferateChoice', 'TimeTravelChoice', 'CategoryChoice', 'EachPlayerCopyChosenSelection', 'KeepWithinTotalPowerChoice', 'KeepExactPermanentsChoice', 'RemoveCountersChoice', 'CopyRetarget', 'VoteChoice', 'ExploreChoice', 'SeparatePilesChooseOpponent', 'SeparatePilesPartition', 'SeparatePilesChoice', 'MiracleReveal', 'CastOffer', 'MeldPairChoice', 'MeldAttackTargetChoice', 'EntryAttackTargetChoice', 'ReplacementChoice', 'CopyTargetChoice', 'ResolveAllConsent', 'UntapChoice', 'ChooseUntapSubset', 'ExertChoice', 'EnlistChoice', 'PayCost', 'PhyrexianPayment', 'CombatTaxPayment', 'OptionalCostChoice', 'DefilerPayment', 'ChooseFromZoneChoice', 'ModalFaceChoice', 'AlternativeCastChoice', 'CastingVariantChoice', 'ChoosePermanentTypeSlot', 'SpliceOffer', 'MutateMergeChoice', 'CipherEncodeChoice', 'OrderCostReductions', 'ResolutionOptionalPaymentChoice', 'ChooseGiftRecipient', 'TopOrBottomChoice', 'ClashChooseOpponent', 'ClashCardPlacement', 'BetweenGamesSideboard', 'BetweenGamesChoosePlayDraw', 'RippleBottomOrder', 'RevealUntilBottomOrder', 'DigBottomOrder', 'ChooseRingBearer', 'ChooseLegend', 'BattleProtectorChoice', 'ChooseDungeon', 'ChooseDungeonRoom', 'BeholdChoice', 'PopulateChoice', 'SpecializeColor', 'ChooseRoomDoor', 'BlightChoice', 'UnlessBlightChoice', 'HarmonizeTapChoice', 'UnlessBounceChoice', 'EffectZoneChoice', 'HeroEventChoice', 'DrawnThisTurnTopdeckChoice', 'SearchPartitionChoice', 'ReplacementDecisionOrder']);
  const discard = $derived(session.discardPrompt);
  // CR 107.3a: only the spell's controller announces X.
  const chooseX = $derived(session.chooseXPrompt);
  // CR 603.3b: only the controller of the triggered abilities orders them.
  const triggerOrder = $derived(session.triggerOrderPrompt);
  // CR 700.2: the modal's controller chooses its modes.
  const modes = $derived(session.modeChoicePrompt);
  // CR 701.23: a search lists the cards Phase will accept.
  const search = $derived(session.searchPrompt);
  // CR 701.20e: a "look at the top N" shows the cards and where each pile goes.
  const dig = $derived(session.digPrompt);
  // CR 608.2d: "you may …" asks the controller.
  const optional = $derived(session.optionalEffectPrompt);
  // CR 107.1c: an amount inside an engine-owned window.
  const pay = $derived(session.payAmountPrompt);
  // CR 701.20a: which card is shown, if any.
  const reveal = $derived(session.revealPrompt);
  // CR 118.12: pay or let the effect happen. Ahead of the mana block, which
  // still owns the tapping needed to pay.
  const unless = $derived(session.unlessPrompt);
  // CR 702.95a: soulbond partner, optional.
  const pair = $derived(session.pairPrompt);
  // Alchemy batch entry: the host the token enters with.
  const host = $derived(session.tokenHostPrompt);
  // CR 118.12a: "unless they X or Y" — which cost, not whether to pay.
  const branches = $derived(session.unlessBranchPrompt);
  // CR 702.104a: an opponent pays the tribute or denies it.
  const tribute = $derived(session.tributePrompt);
  // CR 702.21b: which permanents pay the ward cost.
  const wardSacrifice = $derived(session.wardSacrificePrompt);
  // CR 103.1: the roll winner names who starts.
  const startingPlayer = $derived(session.startingPlayerPrompt);
  // CR 701.22a / CR 701.25a: look at the top and keep any of it on top.
  const scry = $derived(session.scryPrompt);
  // CR 702.122a / CR 702.171a: tap creatures for crew or saddle.
  const tapPower = $derived(session.tapPowerPrompt);
  // CR 702.6a: which permanent the equipment attaches to.
  const equip = $derived(session.equipPrompt);
  // CR 702.184a: which single creature pays the station cost.
  const station = $derived(session.stationPrompt);
  // CR 601.2c: the set of targets a multi-target spell or ability asks for.
  const multiTarget = $derived(session.multiTargetPrompt);
  // CR 601.2d / CR 608.2d: the division of an amount among recipients.
  const distribute = $derived(session.distributePrompt);
  // CR 122.5: which counters leave the source, and where they land.
  const moveCounters = $derived(session.moveCountersPrompt);
  // CR 115.7: repointing a spell that is already on the stack.
  const retarget = $derived(session.retargetPrompt);
  // CR 608.2c + CR 115.10a: the set the effect will call «esos», or a damage recipient.
  const chooseObjects = $derived(session.chooseObjectsPrompt);
  // CR 701.34a: which objects that already carry a counter get another one.
  const proliferate = $derived(session.proliferatePrompt);
  // CR 701.56a: the remove half, then the add half, over the same list.
  const timeTravel = $derived(session.timeTravelPrompt);
  // CR 101.4: one permanent kept per type category, the rest sacrificed.
  const category = $derived(session.categoryPrompt);
  // CR 707.2: an ordered pick — the first is copied, the second scales the copy.
  const copyChosen = $derived(session.copyChosenPrompt);
  // CR 107.1c: a keep window measured in combined power, not in count.
  // CR 609.3: the exact number the engine resolved and capped.
  // CR 107.1c + CR 608.2d: counters leaving the source, with the engine's budget.
  const removeCounters = $derived(session.removeCountersPrompt);
  // CR 707.10c: the copy target walk, one slot at a time.
  const copyRetarget = $derived(session.copyRetargetPrompt);
  // CR 701.38: the vote session; the engine decides which seat answers.
  const vote = $derived(session.votePrompt);
  // CR 701.44d: the explore order, one explorer per step.
  const explore = $derived(session.explorePrompt);
  // CR 700.3: the two-pile flow, in whichever of its three stages it is.
  const piles = $derived(session.separatePilesPrompt);
  // CR 702.94a: the first card drawn this turn carries miracle; reveal it or not.
  const miracle = $derived(session.miraclePrompt);
  // CR 608.2g: the umbrella cast offer, in whichever of its nine shapes it is.
  const castOffer = $derived(session.castOfferPrompt);
  // CR 701.42: which copy is the other half of the meld.
  const meld = $derived(session.meldPrompt);
  // CR 508.4: the melded creature enters attacking; a destination is chosen.
  const meldAttack = $derived(session.meldAttackPrompt);
  // CR 508.4: the generic window — any permanent that enters already attacking.
  const entryAttack = $derived(session.entryAttackPrompt);
  // CR 616.1: which replacement applies — order, optional branch or destination.
  const replacement = $derived(session.replacementPrompt);
  const replacementOrder = $derived(session.replacementOrderPrompt);
  // CR 707.2: which permanent a copy effect copies — three purposes, one variant.
  const copyTarget = $derived(session.copyTargetPrompt);
  // CR 117.3d: the table's «resolve all» consent, one representative at a time.
  const resolveAll = $derived(session.resolveAllPrompt);
  // CR 502.3: «may choose not to untap» and the MaxUntapPerType cap.
  const untap = $derived(session.untapPrompt);
  const untapSubset = $derived(session.untapSubsetPrompt);
  // CR 508.1g: the two optional attack costs, decided before the declaration closes.
  const exert = $derived(session.exertPrompt);
  const enlist = $derived(session.enlistPrompt);
  // CR 118.3 + CR 107.4f: paying a cost by choosing objects, or a Phyrexian shard by shard.
  const payCost = $derived(session.payCostPrompt);
  const phyrexian = $derived(session.phyrexianPrompt);
  const combatTax = $derived(session.combatTaxPrompt);
  const optionalCost = $derived(session.optionalCostPrompt);
  const defiler = $derived(session.defilerPrompt);
  const zoneChoice = $derived(session.zoneChoicePrompt);
  const modalFace = $derived(session.modalFacePrompt);
  const alternativeCast = $derived(session.alternativeCastPrompt);
  const castingVariant = $derived(session.castingVariantPrompt);
  const typeSlot = $derived(session.typeSlotPrompt);
  const splice = $derived(session.splicePrompt);
  const mutateMerge = $derived(session.mutateMergePrompt);
  const cipher = $derived(session.cipherPrompt);
  const costOrder = $derived(session.costOrderPrompt);
  const resolutionPayment = $derived(session.resolutionPaymentPrompt);
  const giftRecipient = $derived(session.giftRecipientPrompt);
  const topOrBottom = $derived(session.topOrBottomPrompt);
  // CR 608.2d: cuatro `Select` que publican conjunto y ventana.
  const selectFromList = $derived(session.selectFromListPrompt);
  function manaActionsFor(id?: number) { return manaActions(s, id); }
  function play(action: GameAction) { void session.dispatch(action); }
  function costFor(id: number) { return manaText(s?.legal.spell_costs[String(id)] ?? objects[String(id)]?.mana_cost) || 'Sin coste de maná'; }
  function manaLabel(a: GameAction) {
    const selection = a.data?.selection as { mana_type?: string; atomic_combination?: string[]; penalty?: { type?: string } } | undefined;
    const colors: Record<string, string> = { White: 'blanco', Blue: 'azul', Black: 'negro', Red: 'rojo', Green: 'verde', Colorless: 'incoloro' };
    const output = selection?.atomic_combination?.map((c) => colors[c] ?? c).join(' + ') ?? colors[selection?.mana_type ?? ''] ?? 'maná';
    const penalty = selection?.penalty?.type;
    const warning = penalty && penalty !== 'None' ? ' · tiene un coste adicional' : '';
    return `Producir ${output}${warning}`;
  }
  const combatRail = $derived(kind === 'DeclareAttackers' || kind === 'DeclareBlockers');
  const attackIds = $derived(kind === 'DeclareAttackers' ? (waiting?.data?.valid_attacker_ids ?? []) as number[] : []);
  const attackCount = $derived(Object.keys(session.attacks).length);
  const canAttackAll = $derived(attackIds.length > 0 && attackIds.every(id => attackTargets(s, id).length === 1));
  function selectAllAttackers() {
    if (!canAttackAll || !combatAuthority(s ?? null).canAct) return;
    for (const id of attackIds) session.chooseAttackDestination(id, attackTargets(s, id)[0]!);
  }
  let compactCombat = $state(typeof window !== 'undefined' && window.innerWidth <= 640);
</script>

<svelte:window onresize={() => { compactCombat = window.innerWidth <= 640; }} />

<section
  class="decision phase-glass-plate"
  class:mode-rail={surfaceMode === 'floating-rail' && (session.selected === null || combatRail)}
  class:mode-mana={surfaceMode === 'mana-bar'}
  class:mode-banner={surfaceMode === 'board-banner'}
  class:mode-modal={surfaceMode === 'modal' || (surfaceMode === 'floating-rail' && session.selected !== null && !combatRail)}
  class:combat-rail={combatRail}
  class:priority-rail={kind === 'Priority' && session.selected === null}
  class:board-choice-panel={Boolean(session.boardChoice)}
  class:empty-board-choice={Boolean(session.boardChoice) && boardChoiceExternal && !choiceHasExtras}
  class:is-peeking={peeking}
  id="decision-pendiente"
  tabindex="-1"
  aria-label="Decisión pendiente"
  data-waiting={kind ?? 'none'}
  data-surface-mode={surfaceMode}
  data-peeking={peeking}
  bind:this={root}
>
  {#if surfaceMode !== 'floating-rail'}
    <div class="peek-bar">
      <button
        type="button"
        class="peek-btn"
        data-peek-toggle
        aria-pressed={peeking}
        onclick={() => { peeking = !peeking; }}
      >
        {peeking ? '↩ Volver a la decisión' : '👁 Ver mesa'}
      </button>
    </div>
  {/if}

  <div class="decision-inner" hidden={peeking}>
  <!-- UX-DECISION: la cabecera es información contextual pura (turno, fase,
       prioridad, datos necesarios y consecuencia). Conserva los aria-label que
       el HUD y las pruebas de accesibilidad ya conocen. -->
  {#if projection && (!combatRail || inertCombat) && !session.boardChoice}
    <DecisionContext {projection} guide={decisionGuide(kind, s?.state.phase, s?.state.priority_player)} />
  {:else if !projection}
    <div class="decision-head"><h2>Decisión</h2></div>
  {/if}
  {#if s}

    {#if tapPower && tapPower.player === s.viewer}
      <TapPowerPrompt />
    {:else if equip && equip.player === s.viewer}
      <EquipPrompt />
    {:else if station && station.player === s.viewer}
      <StationPrompt />
    {:else if multiTarget && multiTarget.player === s.viewer}
      <MultiTargetPrompt />
    {:else if distribute && distribute.player === s.viewer}
      <DistributePrompt />
    {:else if moveCounters && moveCounters.player === s.viewer}
      <MoveCountersPrompt />
    {:else if retarget && retarget.player === s.viewer}
      <RetargetPrompt />
    {:else if chooseObjects && chooseObjects.player === s.viewer}
      <ChooseObjectsPrompt />
    {:else if proliferate && proliferate.player === s.viewer}
      <ProliferatePrompt />
    {:else if timeTravel && timeTravel.player === s.viewer}
      <TimeTravelPrompt />
    {:else if category && category.player === s.viewer}
      <CategoryPrompt />
    {:else if copyChosen && copyChosen.player === s.viewer}
      <CopyChosenPrompt />
    {:else if session.boardChoice}
      {#if !boardChoiceExternal}<BoardChoicePrompt />{/if}
      {#if projection && (!boardChoiceExternal || choiceHasExtras)}
        <details class="board-choice-extra"><summary>Otras acciones</summary><DecisionTiers {projection} disabled={session.busy} excludeActionType={boardChoiceExternal ? boardChoiceResponseType(session.boardChoice) : undefined} onplay={play} /></details>
      {/if}
    {:else if removeCounters && removeCounters.player === s.viewer}
      <RemoveCountersPrompt />
    {:else if copyRetarget && copyRetarget.player === s.viewer}
      <CopyRetargetPrompt />
    {:else if vote && vote.voter === s.viewer}
      <VotePrompt />
    {:else if explore && explore.player === s.viewer}
      <ExploreChoicePrompt />
    {:else if piles && piles.player === s.viewer}
      <SeparatePilesPrompt />
    {:else if miracle && miracle.player === s.viewer}
      <MiracleRevealPrompt />
    {:else if castOffer && castOffer.player === s.viewer}
      <CastOfferPrompt />
    {:else if meld && meld.player === s.viewer}
      <MeldPairPrompt />
    {:else if meldAttack && meldAttack.player === s.viewer}
      <MeldAttackPrompt />
    {:else if entryAttack && entryAttack.player === s.viewer}
      <EntryAttackPrompt />
    {:else if replacementOrder && replacementOrder.player === s.viewer}
      <ReplacementOrderPrompt />
    {:else if replacement && replacement.player === s.viewer}
      <ReplacementPrompt />
    {:else if copyTarget && copyTarget.player === s.viewer}
      <CopyTargetPrompt />
    {:else if resolveAll && resolveAll.representative === s.viewer}
      <ResolveAllConsentPrompt />
    {:else if untap && untap.player === s.viewer}
      <UntapChoicePrompt />
    {:else if untapSubset && untapSubset.player === s.viewer}
      <UntapSubsetPrompt />
    {:else if exert && exert.player === s.viewer}
      <ExertChoicePrompt />
    {:else if enlist && enlist.player === s.viewer}
      <EnlistChoicePrompt />
    {:else if payCost}
      <PayCostPrompt />
    {:else if phyrexian && phyrexian.player === s.viewer}
      <PhyrexianPaymentPrompt />
    {:else if combatTax}
      <CombatTaxPrompt />
    {:else if optionalCost}
      <OptionalCostPrompt />
    {:else if defiler}
      <DefilerPaymentPrompt />
    {:else if zoneChoice}
      <ChooseFromZonePrompt />
    {:else if modalFace}
      <ModalFacePrompt />
    {:else if alternativeCast}
      <AlternativeCastPrompt />
    {:else if castingVariant}
      <CastingVariantPrompt />
    {:else if typeSlot}
      <TypeSlotPrompt />
    {:else if splice}
      <SplicePrompt />
    {:else if mutateMerge}
      <MutateMergePrompt />
    {:else if cipher}
      <CipherPrompt />
    {:else if costOrder}
      <CostOrderPrompt />
    {:else if resolutionPayment}
      <ResolutionPaymentPrompt />
    {:else if giftRecipient}
      <GiftRecipientPrompt />
    {:else if selectFromList}
      <SelectFromListPrompt />
    {:else if topOrBottom}
      <TopOrBottomPrompt />
      <ClashOpponentPrompt />
      <ClashPlacementPrompt />
      <SideboardPrompt />
      <PlayDrawPrompt />
      <BottomOrderPrompt />
      <ExactCandidatePrompt />
      <DungeonPrompt />
      <PickOnePrompt />
      <SpecializePrompt />
      <RoomDoorPrompt />
    {:else if session.pickExactlyOnePrompt}
      <PickExactlyOnePrompt />
    {:else if scry && scry.player === s.viewer}
      <ScryPrompt />
    {:else if startingPlayer && startingPlayer.player === s.viewer}
      <StartingPlayerPrompt />
    {:else if wardSacrifice && wardSacrifice.player === s.viewer}
      <WardSacrificePrompt />
    {:else if tribute && tribute.player === s.viewer}
      <TributePrompt />
    {:else if branches && branches.player === s.viewer}
      <UnlessBranchPrompt />
    {:else if host && host.player === s.viewer}
      <TokenHostPrompt />
    {:else if pair && pair.player === s.viewer}
      <PairPrompt />
    {:else if unless && unless.player === s.viewer}
      <UnlessPrompt />
    {:else if reveal && reveal.player === s.viewer}
      <RevealPrompt />
    {:else if pay && pay.player === s.viewer}
      <PayAmountPrompt />
    {:else if optional && optional.player === s.viewer}
      <OptionalEffectPrompt />
      {#if selected && selectedMana.length > 1}
        <div class="actions" aria-label={`Opciones de maná de ${selected.name}`}>
          {#each selectedMana as action, i (i)}<button type="button" disabled={session.busy} onclick={() => play(action)}>{manaLabel(action)}</button>{/each}
        </div>
      {/if}
    {:else if dig && dig.player === s.viewer}
      <DigPrompt />
    {:else if search && search.player === s.viewer}
      <SearchPrompt />
    {:else if modes && modes.player === s.viewer}
      <ModeChoicePrompt />
    {:else if triggerOrder && triggerOrder.player === s.viewer}
      <TriggerOrderPrompt />
    {:else if chooseX && chooseX.player === s.viewer}
      <ChooseXPrompt />
    {:else if discard && discard.player === s.viewer}
      <DiscardPrompt />
    {:else if targetPrompt}
      <!-- UX-TARGETING 1.0: the announcement is its own surface (semantics,
           optional skip, per-seat authority, always-visible candidate list). -->
      <TargetPrompt />
    {:else if manaPrompt}
      <div class="prompt" aria-label="Pago de maná">
        <strong>{pending?.name ?? 'Pago pendiente'}</strong>
        <span>Coste: {manaText(pendingCost) || 'sin coste de maná'}</span>
        <p class="board-hint" data-board-hint>Toca una fuente resaltada para producir maná; Phase comprueba el coste al confirmar. El pago manual está bajo demanda.</p>
        {#if selected}
          <span>Fuente seleccionada: {selected.name}</span>
          <div class="actions">{#each selectedMana as action, i (i)}<button type="button" disabled={session.busy} onclick={() => play(action)}>{manaLabel(action)}</button>{/each}</div>
        {:else if sources.length}
          <p class="muted">{new Set(sources.map(actionObjectId)).size} fuente(s) disponible(s). Puedes elegirlas en el campo de batalla.</p>
        {/if}
        <div class="actions">
          {#each actions.filter((a) => a.type === 'UntapLandForMana' || a.type === 'BackToManaPayment' || a.type === 'PayManaAbilityMana' || a.type === 'ChooseManaColor') as action, i (i)}
            <button type="button" disabled={session.busy} onclick={() => play(action)}>{describeAction(action, objects)}</button>
          {/each}
        </div>
      </div>
    {:else if kind === 'AssignCombatDamage' || kind === 'AssignBlockerDamage'}
      <!-- RESOLUTION 1.2 §3: la ventana de daño manda sobre la selección de
           carta. Antes, seleccionar la bloqueadora en el campo sustituía el
           editor por las acciones de esa carta y el reparto manual quedaba
           inaccesible. -->
      <DamageAssignment />
    {:else if kind === 'DeclareAttackers' || kind === 'DeclareBlockers'}
      <!-- UX-COMBAT-DECLARATION 1.0: una sola superficie para las dos ventanas,
           sobre el mismo borrador que el campo de batalla. -->
      {#if !inertCombat}
        <details class="combat-options">
          <summary>Asignaciones y destinos</summary>
          <CombatDeclaration />
          {#if projection}<DecisionTiers {projection} disabled={session.busy} onplay={play} />{/if}
        </details>
      {:else}
        <CombatDeclaration />
      {/if}
    {:else if selected}
      <div class="prompt" aria-label={`Carta seleccionada: ${selected.name}`}>
        <strong>{selected.name}</strong>
        {#if casts.length}<span>Coste actual: {costFor(selected.id)}</span>{/if}
        <div class="actions">
          {#each casts as action, i (i)}
            <button type="button" class="primary" disabled={session.busy} onclick={() => play(action)}>Lanzar {selected.name}{casts.length > 1 ? ` · opción ${i + 1}` : ''}</button>
            <button type="button" class="manual" data-tier="secondary" disabled={session.busy} onclick={() => play(manualCast(action))}>Lanzar eligiendo el maná manualmente</button>
          {/each}
          {#each otherSelected as action, i (i)}<button type="button" disabled={session.busy} onclick={() => play(action)}>{describeAction(action, objects)}</button>{/each}
          {#each selectedMana as action, i (i)}<button type="button" disabled={session.busy} onclick={() => play(action)}>{manaLabel(action)}</button>{/each}
        </div>
        {#if !selectedActions.length}<span class="muted">Esta carta no tiene una acción disponible ahora.</span>{/if}
        <button type="button" class="link" onclick={() => { session.inspect = selected.id; }}>Ampliar carta</button>
      </div>
    {:else if kind === 'MulliganDecision'}
      <div class="prompt" aria-label="Mulligan">
        <p>Puedes conservar esta mano de siete cartas o hacer mulligan. Phase aplicará la regla de Londres al robar de nuevo.</p>
        <div class="actions">{#each actions.filter((a) => a.type === 'MulliganDecision') as action, i (i)}<button type="button" class:primary={isKeepHand(action)} disabled={session.busy} onclick={() => play(action)}>{describeAction(action, objects)}</button>{/each}</div>
      </div>
    {:else if kind === 'Priority'}
      <p class="muted" data-decision-guidance>Toca una carta de tu mano para jugarla, o continúa con la acción principal.</p>
      {#if session.autoPassPending}<p class="muted">Phase no ofrece acciones en esta ventana: se pasará la prioridad automáticamente.</p>{/if}
    {:else if !REPRESENTED.has(kind ?? '') && kind !== 'GameOver'}
      <p class="muted">Esta decisión todavía no tiene una representación visual completa. Puedes elegir una de las opciones legales que ofrece Phase:</p>
      <div class="actions">{#each actions.filter((a) => a.type !== 'PassPriority' && actionObjectId(a) === undefined).slice(0, 12) as action, i (i)}<button type="button" disabled={session.busy} onclick={() => play(action)}>{describeAction(action, objects)}</button>{/each}</div>
    {/if}

    <!-- UX-DECISION · superficie de decisión.
         Una acción principal contextual con su consecuencia, la cancelación
         siempre a la vista y el resto de las acciones legales de Phase
         organizadas por niveles bajo demanda. Ninguna acción se elimina:
         `projection.integrity.ok` es la garantía y `DecisionTiers` la publica. -->
    {#if discard && discard.player === s.viewer && !session.discardReady}
      <p class="muted discard-count">{discard.upTo ? `Puedes descartar hasta ${discard.count} carta(s).` : `Elige exactamente ${discard.count} carta(s).`}</p>
    {/if}
    {#if projection && !session.boardChoice}
      {#if inertCombat}
        <!-- UX-COMBAT-DECLARATION 1.1 · G: en una ventana de combate que no es de
             este asiento no hay nada que confirmar. Antes el panel seguía
             publicando la lista de opciones de la mesa y ocupaba el 90 % de la
             altura de la ventana; ahora esa lista vive en un desplegable y la
             espera deja el tablero a la vista. Ninguna acción desaparece. -->
        <div class="decision-surface confirmations" data-decision-surface data-visible-controls={projection.counters.visible}>
          <details class="inert-controls" data-combat-inert-controls>
            <summary>Opciones de la mesa</summary>
            <div class="tiers-slot"><DecisionTiers {projection} disabled={session.busy} onplay={play} /></div>
          </details>
        </div>
      {:else}
        <div class="decision-surface confirmations" data-decision-surface data-visible-controls={projection.counters.visible}>
          {#if kind === 'DeclareAttackers'}
            <button type="button" class="combat-secondary" disabled={session.busy || (!attackCount && !canAttackAll)}
              onclick={() => attackCount ? session.clearCombatDraft() : selectAllAttackers()}>
              {attackCount ? 'Cancelar atacantes' : 'Atacar con todas'}
            </button>
          {:else if kind === 'DeclareBlockers' && Object.keys(session.blocks).length}
            <button type="button" class="combat-secondary" disabled={session.busy} onclick={() => session.clearCombatDraft()}>Retirar bloqueos</button>
          {/if}
          <div class="primary-slot"><PrimaryAction action={projection.primary} disabled={session.busy} onplay={play} /></div>
          {#if !combatRail}<div class="tiers-slot"><DecisionTiers {projection} disabled={session.busy} onplay={play} /></div>{/if}
        </div>
      {/if}
    {/if}
    {#if s.outcome}<p class="finished">{s.outcome.draw ? 'La partida terminó en empate.' : `Jugador ${s.outcome.winner! + 1} gana la partida.`}</p>{/if}
  {:else}<p class="muted">Inicia una partida para jugar.</p>{/if}
  </div>
</section>

<style>
  .decision {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 16px;
    padding: 0.65rem 0.75rem;
    min-width: 0;
    max-height: calc(100dvh - 1rem);
    overflow-y: auto;
    color: var(--ink);
    box-shadow: var(--phase-shadow-float, 0 12px 32px rgb(0 0 0 / 55%));
  }
  /* When the engine publishes only the choice already rendered on the field,
     do not create an empty floating control over the game. */
  .decision.empty-board-choice.mode-rail {
    width: 1px; height: 1px; min-height: 0; padding: 0; border: 0;
    background: transparent; box-shadow: none; overflow: hidden;
  }
  .decision.mode-rail {
    padding: 0.55rem 0.65rem;
    border-radius: 16px;
  }
  .decision.combat-rail.mode-rail {
    padding: 6px;
    border-radius: 10px;
    background: rgb(2 6 23 / 92%);
  }
  .priority-rail :global(.decision-context) {
    position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
    overflow: hidden; clip-path: inset(50%); white-space: nowrap;
  }
  .combat-rail .decision-inner { display: flex; flex-direction: column; }
  .combat-rail .decision-surface { order: -1; display: flex; flex-direction: column; margin: 0; gap: 4px; }
  .combat-rail .primary-slot { flex: none; width: 100%; }
  .combat-secondary { width: 100%; min-height: 44px; border-radius: 8px; border: 1px solid #a96016;
    background: #783b0d; color: white; font: inherit; font-size: .76rem; font-weight: 700; }
  .combat-secondary:disabled { opacity: .5; }
  .combat-rail .combat-options > summary { min-height: 44px; justify-content: center; font-size: .68rem; color: #cbd5e1; }
  @media (min-width: 821px) {
    .combat-rail .decision-surface { flex-direction: row; }
    .combat-rail .primary-slot, .combat-rail .combat-secondary { flex: 1 1 0; width: auto; }
  }
  .decision.mode-rail [data-decision-guidance] {
    display: none;
  }
  .decision.is-peeking {
    padding: 0.3rem 0.5rem;
    border-radius: 999px;
    overflow: hidden;
  }
  .decision-inner[hidden] {
    display: none;
  }
  .peek-bar {
    display: flex;
    justify-content: flex-end;
    margin-bottom: 0.25rem;
  }
  .decision.is-peeking .peek-bar {
    margin-bottom: 0;
    justify-content: center;
  }
  .peek-btn {
    padding: 0.2rem 0.6rem;
    min-height: 44px;
    border-radius: 999px;
    border: 1px solid var(--line);
    background: var(--surface-2);
    color: var(--ink);
    font-size: 0.72rem;
    font-weight: 700;
  }
  h2 { margin: 0 0 .35rem; font-size: .9rem; }
  .prompt { display: grid; gap: .4rem; border: 1px solid var(--line); border-radius: 10px; padding: .55rem .65rem; background: var(--surface-2); margin-top: .3rem; }
  .prompt strong { font-size: .88rem; }
  .prompt span, .prompt p { font-size: .8rem; margin: 0; }
  .actions { display: flex; flex-direction: column; gap: .35rem; }
  .actions button { text-align: left; border: 1px solid var(--line); background: var(--surface); color: var(--ink); border-radius: 9px; padding: .5rem .65rem; font-size: .82rem; min-height: 42px; }
  .actions button.primary { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); font-weight: 700; }
  .decision-surface {
    margin-top: .35rem; display: flex; flex-wrap: wrap;
    align-items: center; gap: .35rem;
  }
  .primary-slot { flex: 1 1 170px; min-width: 0; }
  .tiers-slot { flex: 1 1 140px; min-width: 0; }
  .board-choice-extra > summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; font-size: .72rem; color: var(--ink-muted); }
  .combat-options > summary {
    cursor: pointer;
    min-height: 44px;
    display: flex;
    align-items: center;
    color: var(--ink);
    font-weight: 650;
    font-size: .8rem;
  }
  .combat-options > summary::before { content: '▸'; margin-right: .45rem; }
  .combat-options[open] > summary::before { content: '▾'; }
  .inert-controls { flex: 1 1 100%; }
  .inert-controls > summary {
    cursor: pointer; font-size: .8rem; color: var(--ink-muted);
    min-height: 38px; display: flex; align-items: center;
  }
  .discard-count { margin: .3rem 0 0; }
  .link { background: none; border: none; color: var(--focus); font-size: .76rem; padding: .2rem; text-align: left; }
  .actions button.manual { font-size: .75rem; color: var(--ink-muted); min-height: 40px; }
  .board-hint { color: var(--ink-muted); }
  .muted { color: var(--ink-muted); font-size: .8rem; }
  .finished { font-weight: 700; color: var(--ok); }
  button:disabled { opacity: .55; cursor: wait; }
  @media (max-height: 540px) {
    /* The fixed rail has less room than the viewport. Keep the confirmation
       visible while the longer combat draft scrolls inside the panel. */
    .decision.mode-rail { max-height: calc(100dvh - 88px); }
    .decision.mode-rail .decision-surface {
      position: sticky;
      bottom: 0;
      z-index: 2;
      background: var(--surface);
      padding: .3rem 0;
    }
    /* The target specialist repeats these facts in its own heading and the
       phase track. Keep them available to assistive technology without
       forcing the actionable list below the fold on a landscape phone. */
    .decision:has(:global([data-target-prompt])) :global(.decision-context .phase),
    .decision:has(:global([data-target-prompt])) :global(.decision-context .consequence),
    .decision:has(:global([data-target-prompt])) :global(.decision-context .progress) {
      position: absolute;
      width: 1px; height: 1px; padding: 0; margin: -1px;
      overflow: hidden; clip-path: inset(50%); white-space: nowrap;
    }
    .decision:has(:global([data-target-prompt])) :global(.decision-context h2) {
      font-size: .75rem;
      white-space: nowrap;
    }
  }
  @media (max-width: 640px) {
    /* Keep the rail title on one line so it does not cover the active field. */
    .mode-rail :global(.decision-context .heading h2) { font-size: .72rem; white-space: nowrap; }
  }
</style>
