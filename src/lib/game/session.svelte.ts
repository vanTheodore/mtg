import { boardChoiceView } from './board-choice.ts';
import { canDecideFor } from './authority.ts';
import { phasePaymentAction } from './phase-payment.ts';
import { clearImageCache } from './scryfall.ts';
import { tick } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';
import { EngineClient, isSnapshot } from '#lib/engine/client.ts';
import { ENGINE_PROTOCOL_VERSION, type AttackTarget, type EnginePhaseStop, type EnginePriorityPassingMode, type EngineReply, type EngineSnapshot, type GameAction, type ObjectId, type PlayerId, type StoredAutoPassMode, type TargetRef } from '#lib/engine/types.ts';
import {
  attackDeclaration, attackTargets, blockDeclaration, blockTargets, canSelectObject, cancelCastAction, chooseXAction,
  decideOptionalEffect, decideTribute, defaultOrder, defaultX, digPrompt as readDigPrompt, digReady as isDigReady,
  discardSelection,
  discardPrompt as readDiscardPrompt, manaActions, undoManaAction,
  modeChoicePrompt as readModeChoice, modeConfirmable, modeSelectAction, modeSingleChoice,
  modeToggle, moveInOrder, nextBlockAssignment, objectTarget, orderTriggersAction, parseX,
  optionalEffectPrompt as readOptionalEffect, playerTarget, rememberOptionalEffect,
  choosePair, chooseTokenHost, chooseUnlessCostBranch, pairPrompt as readPairPrompt,
  unlessBranchPrompt as readUnlessBranch,
  tokenHostPrompt as readTokenHost, tributePrompt as readTribute, payUnlessCost,
  wardSacrificePrompt as readWardSacrifice, wardSacrificeAction,
  startingPlayerPrompt as readStartingPlayer, chooseStartingPlayer,
  scryPrompt as readScry, scryAction,
  tapPowerPrompt as readTapPower, tapPowerAction, tapPowerTotal, equipPrompt as readEquip, equipAction, stationPrompt as readStation, stationAction, multiTargetPrompt as readMultiTarget, multiTargetAction, distributePrompt as readDistribute, distributeAction, moveCountersPrompt as readMoveCounters, moveCountersAction, removeCountersPrompt as readRemoveCounters, removeCountersAction, votePrompt as readVote, voteAction, voteCandidateAction, explorePrompt as readExplore, exploreAction, separatePilesPrompt as readSeparatePiles, choosePileOpponentAction, submitPilePartitionAction, choosePileAction, type PileSide, miraclePrompt as readMiracle, castAsMiracleAction, declineMiracleAction, castOfferPrompt as readCastOffer, adventureFaceAction, castAsMadnessAction, castParadigmCopyAction, passParadigmOfferAction, castOfferChoiceAction, castFreeCandidateAction, finishFreeCastWindowAction, type CastOfferShape, meldPrompt as readMeld, chooseMeldPairAction, meldAttackPrompt as readMeldAttack, entryAttackPrompt as readEntryAttack, chooseEntryAttackTargetAction, replacementPrompt as readReplacement, chooseReplacementAction, replacementOrderPrompt as readReplacementOrder, replacementOrderAction, copyTargetPrompt as readCopyTargetChoice, resolveAllPrompt as readResolveAll, untapPrompt as readUntap, chooseUntapAction, untapSubsetPrompt as readUntapSubset, untapSubsetAction, exertPrompt as readExert, chooseExertAction, enlistPrompt as readEnlist, chooseEnlistAction, payCostPrompt as readPayCost, payCostAction, comparatorHolds, phyrexianPaymentPrompt as readPhyrexian, phyrexianChoicesAction, combatTaxPrompt as readCombatTax, payCombatTaxAction, optionalCostPrompt as readOptionalCost, decideOptionalCostAction, defilerPaymentPrompt as readDefiler, zoneChoicePrompt as readZoneChoice, zoneChoiceReady as isZoneChoiceReady, modalFacePrompt as readModalFace, modalFaceOffers, alternativeCastPrompt as readAlternativeCast, alternativeCastOffers, castingVariantPrompt as readCastingVariant, castingVariantOffers, typeSlotPrompt as readTypeSlot, typeSlotOffers, splicePrompt as readSplice, spliceOffers, mutateMergePrompt as readMutateMerge, mutateMergeOffers, cipherPrompt as readCipher, cipherOffers, costOrderPrompt as readCostOrder, costOrderOffers, resolutionPaymentPrompt as readResolutionPayment, resolutionPaymentOffers, giftRecipientPrompt as readGiftRecipient, giftRecipientOffers, topOrBottomPrompt as readTopOrBottom, topOrBottomOffers, clashPrompt as readClash, clashOffers, exactCandidatePrompt as readExactCandidate, exactCandidateOffers, dungeonPrompt as readDungeon, dungeonOffers, pickOnePrompt as readPickOne, pickOneAction, specializePrompt as readSpecialize, specializeOffers, roomDoorPrompt as readRoomDoor, roomDoorOffers, pickExactlyOnePrompt as readPickExactlyOne, pickExactlyOneAction, selectFromListPrompt as readSelectFromList, selectFromListReady as isSelectFromListReady, selectFromListAction, clashPlacementPrompt as readClashPlacement, sideboardPrompt as readSideboard, sideboardOffers, playDrawPrompt as readPlayDraw, playDrawOffers, bottomOrderPrompt as readBottomOrder, bottomOrderPile, bottomOrderAction, isBottomOrderPermutation, grantResolveAllAction, declineResolveAllAction, revokeResolveAllAction, copyRetargetPrompt as readCopyRetarget, chooseCopyTargetAction, keepCopyTargetsAction, chooseCopyAnnouncerAction, type CounterRemovalSelection, retargetPrompt as readRetarget, retargetAction, chooseObjectsPrompt as readChooseObjects, chooseObjectsAction, proliferatePrompt as readProliferate, timeTravelPrompt as readTimeTravel, categoryPrompt as readCategory, categoryAction, copyChosenPrompt as readCopyChosen, copyChosenAction, keepPowerPrompt as readKeepPower, keepPowerAction, keepExactPrompt as readKeepExact, keepExactAction, selectTargetsAction, evenSplit, targetKey as splitKey, revealAction, revealCardsAction, revealPrompt as readRevealPrompt,
  unlessPrompt as readUnless,
  searchPrompt as readSearchPrompt, searchReady as isSearchReady, secondActivation,
  selectCardsAction, targetAction, togglePick, triggerOrderPrompt as readTriggerOrder,
  payAmountKey, parseAmount, payAmountPrompt as readPayAmountPrompt, submitPayAmount,
  xPrompt as readXPrompt,
  type BottomOrderPrompt
} from './interaction.ts';
import { summarizeEvents, type HistoryEntry } from './events.ts';
import { trace } from './dispatch-trace.ts';
import { classifyDispatch, dispatchExpectationMatches, type DispatchExpectation, type DispatchOutcome } from './dispatchOutcome.ts';
import {
  blockAssignmentCheck,
  blockCapacity,
  combatAuthority,
  combatBoundaryRefusal,
  combatDeclarationGuard,
  combatWindowAnchor,
  isCombatDeclarationAction,
  type BlockDraft,
  type CombatWindowAnchor
} from './combat.ts';
import {
  damageAssignmentGuard,
  damageBoundaryRefusal,
  damageWindowAnchor,
  type DamageWindowAnchor,
  projectDamageWindow,
  toGameAction,
  type DamageDraft,
  type DamageWindow
} from './resolution.ts';
import {
  autoPassUntilBoundaryAction, cancelAutoPassAction, endTurnAutoPassRefused, nextPhaseStopScope, phaseStopApplies, phaseStopsAction, PRIORITY_PHASES,
  passTurnOffer, samePassTurnOffer, priorityModeAction, priorityPassOffered, priorityWindowMatches, PriorityPassGate, readSeatPriorityPreferences,
  resolveAllOwnAction, type AutoPassResult, type PassTurnOffer, type PhaseStopScope, type PriorityMode,
  type PriorityWindowAnchor, type SeatPriorityPreferences, type TurnBoundary
} from './priority.ts';
export type Theme = 'light' | 'dark' | 'system';
export type CardImageLanguage = 'en' | 'es';

class GameSession {
  snapshot = $state.raw<EngineSnapshot | null>(null);
  status = $state<'idle' | 'loading' | 'ready' | 'error'>('idle');
  /** Human label of the deck/format in play, set by the start screen. */
  modeLabel = $state<string>('');
  busy = $state(false);
  error = $state<string | null>(null);
  /** A sent action may have applied without its reply reaching the client. */
  transportUncertain = $state(false);
  private recoveryHold = false;
  selected = $state<number | null>(null);
  /** Stable Phase stack-object id selected for read-only inspection. */
  selectedStackEntryId = $state<number | null>(null);
  /** Card whose action menu is open (context menu / Shift+F10). UI state only. */
  cardMenu = $state<number | null>(null);
  inspect = $state<number | null>(null);
  revealedViewer = $state<number | null>(null);
  revealedTurn = $state<number | null>(null);
  handoffMode = $state<'turn' | 'every'>('turn');
  theme = $state<Theme>('system');
  cardImageLanguage = $state<CardImageLanguage>('en');
  cardScale = $state(1);
  /** Phase's per-game Manual mana override; never persisted. */
  manualManaOverride = $state(false);
  lastMetrics = $state<EngineSnapshot['metrics'] | null>(null);
  attacks = $state<Record<string, AttackTarget>>({});
  /**
   * Anchored attack-target picker (`AttackTargetPicker`): which attacker, and
   * where its card was when the picker opened. The choices it offers are read
   * from the engine's `valid_attack_targets_by_attacker`; nothing is invented.
   */
  attackPicker = $state<{ id: ObjectId; anchor: DOMRect | null } | null>(null);
  /**
   * UX-COMBAT-DECLARATION: el borrador de bloqueos es una relación
   * bloqueadora → atacantes. Un mapa 1:1 no puede expresar a una bloqueadora que
   * bloquea a dos atacantes, y el motor sí lo acepta (`DeclareBlockers.assignments`
   * es una lista de pares).
   */
  blocks = $state<BlockDraft>({});
  /**
   * Ventana (partida, asiento, revisión, tipo) en la que nació el borrador de
   * combate. Vincula la declaración a **esa** ventana: si la mesa cambió, el
   * borrador no se envía. Se toma en la primera edición y se descarta con el
   * borrador.
   */
  combatDraftAnchor = $state<CombatWindowAnchor | null>(null);
  /**
   * UX-COMBAT-RESOLUTION: identidad de la ventana de daño en la que ya se
   * confirmó un reparto. Una segunda confirmación contra la misma identidad no
   * se manda a Phase —ni por doble clic, ni por un atajo de teclado repetido—,
   * y el borrador se descarta cuando el snapshot avanza.
   */
  damageConfirmedIdentity = $state<string | null>(null);
  /**
   * RESOLUTION 1.1 §C: el ancla del borrador de daño se captura **cuando el
   * borrador nace** —partida, asiento, actor publicado, revisión, tipo de
   * ventana e identidad—, no cuando se confirma. Un borrador que sobrevive a un
   * cambio de partida, asiento o revisión no se legitima con el snapshot del
   * momento de enviar, aunque `waiting_for_identity` coincida.
   */
  damageDraftAnchor = $state<DamageWindowAnchor | null>(null);
  /** Un reparto en vuelo por ventana: el segundo envío no duplica la acción. */
  damageSubmitting = $state(false);
  /** Último rechazo del editor de daño, listo para mostrarse (o `null`). */
  damageNotice = $state<string | null>(null);

  history = $state<HistoryEntry[]>([]);
  lifeChanges = $state<Record<string, { amount: number; revision: number }>>({});
  /** Persistent mode and scoped phase stops are saved separately for each local seat. */
  priorityPreferences = $state<Record<string, SeatPriorityPreferences>>({});
  /** Full Control is a temporary, in-game seat authorization; it is never persisted. */
  fullControlSeats = $state<number[]>([]);
  private fullControlOnNextStart = false;
  private legacyFullControlOnNextStart = false;
  /** A viewer reached by an automated pass must confirm before private UI is rendered. */
  private automaticHandoffViewer: number | null = null;
  /** A guided lesson owns every automatic decision while its session is active. */
  private tutorialAutomationActive = false;
  private readonly autoPassGate = new PriorityPassGate((pending) => {
    this.autoPassDispatchPending = pending;
  });
  private gameGeneration = 0;
  /** Presentation caches must not survive a restore or a new game. */
  get presentationGameId(): number { return this.gameGeneration; }
  /** Latest engine initialization request; rejects overlapping start replies. */
  private startRequestGeneration = 0;
  /** Generation already reset by Board.prepareStart(); start must not reset it twice. */
  private preparedStartGeneration: number | null = null;
  private preferencesVersion = 0;
  // These maps feed rendered sync status, so mutations must invalidate Svelte
  // readers even when the engine reply itself left `busy` false already.
  private readonly syncedPreferences = new SvelteMap<string, string>();
  private readonly failedPreferenceSync = new SvelteMap<string, string>();
  private preferenceSyncInFlight: string | null = null;
  autoPasses = $state(0);
  /** Reactive mirror used by the board driver while a recommended pass is queued or in flight. */
  autoPassDispatchPending = $state(false);
  /** An in-flight engine pass cannot be withdrawn; a cancel request queues behind it. */
  autoPassCancellationPending = $state(false);
  choosing = $state<number[]>([]);
  private historyId = 0;
  private client = new EngineClient();
  private queue: Promise<unknown> = Promise.resolve();

  constructor() {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem('mesa:theme') as Theme | null;
      if (saved) this.theme = saved;
      const imageLanguage = localStorage.getItem('mesa:cardImageLanguage');
      if (imageLanguage === 'es' || imageLanguage === 'en') this.cardImageLanguage = imageLanguage;
      const scale = Number(localStorage.getItem('mesa:cardScale'));
      if (scale >= 0.7 && scale <= 1.6) this.cardScale = scale;
      if (localStorage.getItem('mesa:handoffMode') === 'every') this.handoffMode = 'every';
      const savedPreferences = localStorage.getItem('mesa:priorityPreferences');
      try {
        this.priorityPreferences = readSeatPriorityPreferences(savedPreferences ? JSON.parse(savedPreferences) : null);
      } catch {
        this.priorityPreferences = {};
      }
      // One-way compatibility migration: old device-wide preferences become P0's
      // preference only. They never silently authorize P1 in a hotseat game.
      if (!savedPreferences) {
        try {
          const oldStops = JSON.parse(localStorage.getItem('mesa:stops') ?? '{}') as Record<string, unknown>;
          const migrated = readSeatPriorityPreferences({ 0: { mode: 'Standard', stops: oldStops } });
          if (migrated['0'] && Object.keys(migrated['0'].stops).length) {
            this.priorityPreferences = migrated;
          }
        } catch {
          // Ignore malformed legacy preferences; Phase starts from Standard.
        }
      }
      this.legacyFullControlOnNextStart = localStorage.getItem('mesa:autoPass') === 'off';
      try {
        localStorage.removeItem('mesa:autoPass');
        localStorage.removeItem('mesa:stops');
      } catch { /* private mode */ }
      if (!savedPreferences && Object.keys(this.priorityPreferences).length) {
        try { localStorage.setItem('mesa:priorityPreferences', JSON.stringify(this.priorityPreferences)); } catch { /* private mode */ }
      }
    }
  }
  setTheme(theme: Theme) {
    this.theme = theme; localStorage.setItem('mesa:theme', theme);
    const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }
  setCardImageLanguage(lang: CardImageLanguage) { this.cardImageLanguage = lang; localStorage.setItem('mesa:cardImageLanguage', lang); }
  setCardScale(scale: number) { this.cardScale = scale; localStorage.setItem('mesa:cardScale', String(scale)); }
  setHandoffMode(mode: 'turn' | 'every') {
    this.handoffMode = mode;
    localStorage.setItem('mesa:handoffMode', mode);
    this.revealedViewer = this.snapshot?.viewer ?? null;
    this.revealedTurn = this.snapshot?.state.turn_number ?? null;
    if (this.snapshot) this.revealedSeats.set(this.snapshot.viewer, this.snapshot.state.turn_number);
  }
  /**
   * Per-turn handoff is the normal hotseat boundary. A viewer reached by an
   * automated pass always gets a blocking handoff, even inside the same turn.
   * The hand is hidden before `apply()` publishes the new seat's snapshot.
   */
  get needsHandoff() {
    const s = this.snapshot;
    if (!s || s.outcome || this.revealedViewer === null) return false;
    if (s.viewer === this.revealedViewer) return false;
    if (this.handoffMode === 'every') return true;
    if (s.state.waiting_for.type === 'MulliganDecision') return true;
    if (s.state.turn_number !== this.revealedTurn) return true;
    // RESOLUTION 1.2 §6: un asiento que ya tomó el dispositivo en este turno no
    // lo vuelve a pedir en cada ventana automática. Antes, cada auto-paso que
    // cambiaba de asiento levantaba otra barrera y una pila de diez objetos
    // exigía una decena de confirmaciones (el «bucle de relevo»).
    if (this.automaticHandoffViewer === s.viewer) {
      return this.revealedSeats.get(s.viewer) !== s.state.turn_number;
    }
    return false;
  }

  /** Turno en el que cada asiento ya confirmó su relevo (privacidad por turno). */
  private readonly revealedSeats = new Map<number, number>();

  /** Phase's current actor can differ from the semantic owner under turn control. */
  canDecideFor(owner: PlayerId | null | undefined): boolean { return canDecideFor(this.snapshot, owner); }

  private get preferenceSeat(): number { return this.snapshot?.viewer ?? 0; }
  private preferencesFor(seat: number): SeatPriorityPreferences {
    return this.priorityPreferences[String(seat)] ?? { mode: 'Standard', stops: {} };
  }
  get priorityMode(): PriorityMode { return this.preferencesFor(this.preferenceSeat).mode; }
  get effectivePriorityMode(): PriorityMode | 'FullControl' {
    return this.fullControlSeats.includes(this.preferenceSeat)
      || (!this.snapshot && (this.fullControlOnNextStart || this.legacyFullControlOnNextStart))
      ? 'FullControl'
      : this.priorityMode;
  }
  get fullControl(): boolean { return this.effectivePriorityMode === 'FullControl'; }
  /** Compatibility for the tutorial and older controls; Full Control is temporary, not persisted. */
  get autoPass(): boolean { return !this.fullControl; }
  set autoPass(enabled: boolean) { this.setAutoPass(enabled); }
  get stops(): Record<string, PhaseStopScope> { return this.preferencesFor(this.preferenceSeat).stops; }
  get autoPassPaused(): boolean { return this.autoPassGate.paused; }
  get prioritySyncFailed(): boolean {
    if (!this.snapshot) return false;
    const seat = this.snapshot.viewer;
    return this.failedPreferenceSync.get(this.preferenceSyncKey(seat)) === this.preferenceFingerprint(seat);
  }
  get prioritySyncPending(): boolean {
    if (this.status !== 'ready' || !this.snapshot || this.prioritySyncFailed) return false;
    return !this.preferenceSyncIsCurrent(this.snapshot.viewer);
  }
  get enginePriorityMode(): EnginePriorityPassingMode {
    const seat = this.snapshot?.viewer ?? this.preferenceSeat;
    return this.snapshot?.state.priority_passing_modes?.[String(seat)] ?? 'Standard';
  }
  get enginePhaseStops(): EnginePhaseStop[] {
    const seat = this.snapshot?.viewer ?? this.preferenceSeat;
    return this.snapshot?.state.phase_stops?.[String(seat)] ?? [];
  }
  get currentAutoPass(): StoredAutoPassMode | null {
    return this.snapshot?.state.auto_pass?.[String(this.preferenceSeat)] ?? null;
  }
  get canRequestPassTurn(): boolean {
    const snapshot = this.snapshot;
    if (!snapshot || snapshot.outcome || this.needsHandoff || endTurnAutoPassRefused(snapshot)) return false;
    if (this.effectivePriorityMode === 'SkipLowUseWindows') return !!passTurnOffer(snapshot);
    const authority = snapshot.viewer_interaction;
    return !!authority?.canSubmit && authority.authorizedSubmitters.includes(snapshot.viewer);
  }
  get canCancelAutoPass(): boolean {
    // Turn-control can make the installer and semantic owner different. Only
    // Phase's actor-scoped projection says which turn requests this viewer may
    // cancel; its stack session remains visible in the existing filtered map.
    return this.currentAutoPass?.type === 'UntilStackEmpty'
      || (this.snapshot?.viewer_interaction?.passTurnCancelSeats?.length ?? 0) > 0;
  }

  private persistPreferences(): void {
    try { localStorage.setItem('mesa:priorityPreferences', JSON.stringify(this.priorityPreferences)); } catch { /* private mode */ }
  }
  private preferenceFingerprint(seat: number): string {
    const preferences = this.preferencesFor(seat);
    return JSON.stringify({
      mode: this.fullControlSeats.includes(seat) ? 'FullControl' : preferences.mode,
      stops: Object.entries(preferences.stops).sort(([a], [b]) => a.localeCompare(b))
    });
  }
  private preferenceSyncKey(seat: number): string { return `${this.gameGeneration}:${seat}`; }
  private preferenceSyncIsCurrent(seat: number): boolean {
    const key = this.preferenceSyncKey(seat);
    return this.syncedPreferences.get(key) === this.preferenceFingerprint(seat);
  }
  private preferencesChanged(): void {
    this.preferencesVersion += 1;
    // A preference change cancels an unsent recommendation, but it is not an
    // implicit retry after stale/rejected work. Only a game/manual action or
    // the explicit Resume control clears the gate's halted state.
    this.autoPassGate.invalidate();
    const seat = this.preferenceSeat;
    this.failedPreferenceSync.delete(this.preferenceSyncKey(seat));
    this.maybeAutoPass();
  }
  private updateSeatPreferences(seat: number, next: SeatPriorityPreferences): void {
    this.priorityPreferences = { ...this.priorityPreferences, [String(seat)]: next };
    this.persistPreferences();
  }

  setPriorityMode(mode: PriorityMode): void {
    const seat = this.preferenceSeat;
    const previous = this.preferencesFor(seat);
    this.updateSeatPreferences(seat, { ...previous, mode });
    this.fullControlSeats = this.fullControlSeats.filter((id) => id !== seat);
    if (!this.snapshot) this.fullControlOnNextStart = false;
    this.legacyFullControlOnNextStart = false;
    this.preferencesChanged();
  }
  setFullControl(enabled: boolean): void {
    const seat = this.preferenceSeat;
    if (!this.snapshot) this.fullControlOnNextStart = enabled;
    else this.fullControlOnNextStart = false;
    this.legacyFullControlOnNextStart = false;
    this.fullControlSeats = enabled
      ? [...new Set([...this.fullControlSeats, seat])]
      : this.fullControlSeats.filter((id) => id !== seat);
    this.preferencesChanged();
  }
  setAutoPass(enabled: boolean): void { this.setFullControl(!enabled); }
  /** Explicit lesson/start-flow override; consumed by the next game only. */
  setFullControlForNextStart(enabled: boolean): void {
    this.fullControlOnNextStart = enabled;
    this.legacyFullControlOnNextStart = false;
    this.fullControlSeats = enabled ? [0] : [];
    this.autoPassGate.invalidate();
  }

  /**
   * Give the guided lesson exclusive ownership of automatic decisions. This is
   * an in-memory session scope: it never edits saved preferences or forces a
   * temporary Phase mode. Normal synchronization still applies the player's
   * own saved settings; only the session's automatic pass dispatch is blocked.
   */
  setTutorialAutomationActive(active: boolean): void {
    this.tutorialAutomationActive = active;
    this.autoPassGate.invalidate();
  }

  /** Stop scopes use Phase's cycle and are synchronized to this seat in the engine. */
  isStop(step: string | null | undefined): boolean { return !!step && this.stops[step] !== undefined; }
  stopScope(step: string | null | undefined): PhaseStopScope | undefined {
    return step ? this.stops[step] : undefined;
  }
  stopApplies(step: string | null | undefined, owner = this.preferenceSeat, activePlayer = this.snapshot?.state.active_player ?? owner): boolean {
    const scope = this.stopScope(step);
    return !!scope && phaseStopApplies(scope, owner, activePlayer);
  }
  setStop(step: string, value: boolean | PhaseStopScope | null): void {
    if (!PRIORITY_PHASES.includes(step as (typeof PRIORITY_PHASES)[number])) return;
    const previous = this.preferencesFor(this.preferenceSeat);
    const stops = { ...previous.stops };
    if (value === false || value === null) delete stops[step];
    else stops[step] = value === true ? 'AllTurns' : value;
    const seat = this.preferenceSeat;
    this.updateSeatPreferences(seat, { ...previous, stops });
    this.preferencesChanged();
  }
  cycleStop(step: string): void {
    this.setStop(step, nextPhaseStopScope(this.stopScope(step)) ?? null);
  }
  /** Compatibility alias for older callers; taps now cycle all Phase scopes. */
  toggleStop(step: string): void { this.cycleStop(step); }
  get stopActive(): boolean {
    const snapshot = this.snapshot;
    return !!snapshot && this.stopApplies(snapshot.state.phase, snapshot.viewer, snapshot.state.active_player);
  }
  /** Compatibility labels only; the engine remains the only pass recommendation source. */
  get autoPassPending(): boolean {
    const snapshot = this.snapshot;
    return !!snapshot
      && !snapshot.outcome
      && !this.tutorialAutomationActive
      && !this.needsHandoff
      && !this.autoPassGate.paused
      && !this.autoPassGate.held
      && this.preferenceSyncIsCurrent(snapshot.viewer)
      && this.effectivePriorityMode !== 'FullControl'
      && snapshot.state.waiting_for.type === 'Priority'
      && priorityPassOffered(snapshot)
      && snapshot.auto_pass_recommended === true
      && snapshot.legal.actions.some((action) => action.type === 'PassPriority');
  }

  private currentPriorityAnchor(): PriorityWindowAnchor | null {
    const snapshot = this.snapshot;
    if (!snapshot) return null;
    return {
      game: this.gameGeneration,
      actor: snapshot.viewer,
      revision: snapshot.revision,
      activePlayer: snapshot.state.active_player,
      phase: snapshot.state.phase,
      preferencesVersion: this.preferencesVersion,
      waitingFor: snapshot.state.waiting_for.type,
      recommended: snapshot.auto_pass_recommended === true
        && priorityPassOffered(snapshot)
        && snapshot.legal.actions.some((action) => action.type === 'PassPriority'),
      outcome: !!snapshot.outcome
    };
  }

  private ensureEnginePreferences(snapshot: EngineSnapshot): boolean {
    // `/ux` uses hand-authored snapshots for presentation-only tests; they do
    // not own an engine worker. Real games become `ready` only after INIT or
    // GameScenario has returned, at which point this sync is deliberately
    // started from the caller.
    if (this.status !== 'ready') return false;
    const seat = snapshot.viewer;
    const syncKey = this.preferenceSyncKey(seat);
    const fingerprint = this.preferenceFingerprint(seat);
    if (this.syncedPreferences.get(syncKey) === fingerprint) return true;
    if (this.failedPreferenceSync.get(syncKey) === fingerprint) return false;
    const pendingKey = `${syncKey}:${fingerprint}`;
    if (this.preferenceSyncInFlight === pendingKey) return false;
    if (snapshot.state.waiting_for.type === 'LoopShortcut' || snapshot.state.waiting_for.type === 'RespondToShortcut') return false;

    const game = this.gameGeneration;
    const revision = snapshot.revision;
    const actions = [
      priorityModeAction(this.fullControlSeats.includes(seat) ? 'FullControl' : this.preferencesFor(seat).mode),
      phaseStopsAction(this.preferencesFor(seat).stops)
    ];
    this.preferenceSyncInFlight = pendingKey;
    const run = async () => {
      let failed = false;
      try {
        const initial = this.snapshot;
        if (!initial || this.gameGeneration !== game || initial.viewer !== seat || initial.revision !== revision) return;
        if (this.busy || this.needsHandoff || this.preferenceFingerprint(seat) !== fingerprint) return;
        this.busy = true;
        for (const action of actions) {
          const current = this.snapshot;
          if (!current || this.gameGeneration !== game || current.viewer !== seat || current.outcome) return;
          if (this.preferenceFingerprint(seat) !== fingerprint) return;
          const reply = await this.client.action(seat, action, current.revision);
          if (this.gameGeneration !== game) return;
          if (!reply.ok) {
            failed = true;
            if (reply.code === 'stale_action') {
              const refreshed = await this.client.view(seat);
              if (this.gameGeneration !== game) return;
              await this.apply(refreshed);
            } else {
              this.error = reply.error;
            }
            return;
          }
          if (reply.viewer !== seat) {
            failed = true;
            this.error = 'Phase cambió de asiento mientras se sincronizaban los controles; la automatización quedó en pausa.';
            await this.apply(reply);
            return;
          }
          await this.apply(reply);
        }
        if (this.gameGeneration === game && this.snapshot?.viewer === seat && this.preferenceFingerprint(seat) === fingerprint) {
          this.syncedPreferences.set(syncKey, fingerprint);
        }
      } catch (error) {
        if (this.gameGeneration === game) {
          failed = true;
          this.transportUncertain = true;
          this.error = error instanceof Error ? error.message : String(error);
        }
      } finally {
        if (this.gameGeneration === game) this.busy = false;
        if (this.preferenceSyncInFlight === pendingKey) this.preferenceSyncInFlight = null;
        if (failed && this.gameGeneration === game) {
          this.failedPreferenceSync.set(syncKey, fingerprint);
          this.autoPassGate.pause();
          this.error ??= 'Phase rechazó la sincronización de preferencias; no se reintentará automáticamente.';
        }
        if (this.gameGeneration === game) this.maybeAutoPass();
      }
    };
    this.queue = this.queue.then(run, run);
    return false;
  }

  confirmHandoff() {
    if (!this.snapshot) return;
    this.revealedViewer = this.snapshot.viewer;
    this.revealedTurn = this.snapshot.state.turn_number;
    this.revealedSeats.set(this.snapshot.viewer, this.snapshot.state.turn_number);
    if (this.automaticHandoffViewer === this.snapshot.viewer) this.automaticHandoffViewer = null;
    this.maybeAutoPass();
  }

  passUntilBoundary(until: TurnBoundary): void {
    const snapshot = this.snapshot;
    if (!snapshot || snapshot.outcome || this.needsHandoff
      || (until === 'EndOfCurrentTurn' && endTurnAutoPassRefused(snapshot))) return;
    const action = autoPassUntilBoundaryAction(until);
    if (until === 'EndOfCurrentTurn' && this.effectivePriorityMode === 'SkipLowUseWindows') {
      // Fewer stops answers the exact decision shown. Never reconstruct it,
      // substitute an ordinary pass, or fall back to an unconditional request.
      const offer = passTurnOffer(snapshot);
      if (!offer) return;
      void this.dispatchPlayerAction(action, { passTurn: { actor: snapshot.viewer, offer: structuredClone(offer) } });
      return;
    }
    if (until === 'EndOfCurrentTurn') {
      if (!this.canRequestPassTurn) return;
      void this.dispatch(action, {viewer:snapshot.viewer, revision:snapshot.revision,
        window:snapshot.state.waiting_for.type, game:this.gameGeneration});
      return;
    }
    if (snapshot.state.waiting_for.type !== 'Priority'
      || !snapshot.legal.actions.some((entry) => entry.type === 'PassPriority')) return;
    if (this.fullControl) this.setFullControl(false);
    void this.dispatch(action);
  }
  beginResolveAllOwn(): void {
    const snapshot = this.snapshot;
    if (!snapshot || snapshot.outcome || snapshot.state.waiting_for.type !== 'Priority' || snapshot.state.stack.length === 0) return;
    // Always Own + unlimited (0): only Phase may decide the actual pass order,
    // representative restrictions, responses and consent boundaries. Explicit
    // Resolve All supersedes this seat's Full Control preference; otherwise
    // Full Control would immediately suspend the requested own-seat session.
    if (this.fullControl) this.setFullControl(false);
    void this.dispatch(resolveAllOwnAction());
  }
  cancelAutoPass(): void {
    if (!this.canCancelAutoPass || this.autoPassCancellationPending) return;
    // Cancel the engine's turn/stack session and keep the local recommendation
    // gate paused until the player explicitly resumes it. Capture the requester:
    // if a PassPriority is already in the Worker, it must finish first and can
    // hand priority to the other seat before this queued cancellation is sent.
    const game = this.gameGeneration;
    const actor = this.preferenceSeat;
    this.autoPassCancellationPending = true;
    this.autoPassGate.pause();
    const settle = () => {
      if (game !== this.gameGeneration) return;
      this.autoPassCancellationPending = false;
      this.autoPassGate.pause();
    };
    void this.enqueueDispatch(cancelAutoPassAction(), { actor }).then(settle, settle);
  }
  /** Explicitly re-read the current actor, never replay the uncertain action.
   * Keep automatic passing paused even on success; the player may then resume
   * it separately after seeing the reconciled, privacy-filtered state. */
  async reconcileUncertainAction(): Promise<void> {
    if (!this.transportUncertain || !this.snapshot || this.busy) return;
    const game = this.gameGeneration;
    const previousViewer = this.snapshot.viewer;
    this.busy = true;
    try {
      const reply = await this.client.snapshot();
      if (game !== this.gameGeneration) return;
      if (!isSnapshot(reply)) {
        this.error = 'No se pudo recuperar el estado del motor; inicia una partida nueva.';
        return;
      }
      if (reply.viewer !== previousViewer) this.automaticHandoffViewer = reply.viewer;
      this.transportUncertain = false;
      this.recoveryHold = true;
      this.error = null;
      await this.apply(reply);
    } catch (error) {
      if (game === this.gameGeneration) this.error = error instanceof Error ? error.message : String(error);
    } finally {
      if (game === this.gameGeneration) this.busy = false;
    }
  }

  retryPrioritySync(): void {
    if (!this.snapshot || this.transportUncertain) return;
    this.recoveryHold = false;
    const seat = this.snapshot.viewer;
    this.failedPreferenceSync.delete(this.preferenceSyncKey(seat));
    this.autoPassGate.resume();
    this.error = null;
    this.maybeAutoPass();
  }
  resumeAutoPass(): void {
    if (this.transportUncertain) return;
    this.recoveryHold = false;
    this.autoPassGate.resume();
    this.error = null;
    this.maybeAutoPass();
  }

  private maybeAutoPass(): void {
    const snapshot = this.snapshot;
    if (!snapshot || snapshot.outcome || this.needsHandoff) {
      this.autoPassGate.invalidate();
      return;
    }
    // A transport failure makes the displayed revision uncertain. In contrast,
    // a normal paused auto-pass may still sync another seat's preferences.
    if (this.transportUncertain || this.recoveryHold) return;
    // Keep Phase's ordinary per-seat preference sync intact, but do not let the
    // session act on its auto-pass recommendation in a guided lesson. That
    // window belongs exclusively to TutorialController for both seats.
    const preferencesReady = this.ensureEnginePreferences(snapshot);
    if (this.tutorialAutomationActive) {
      this.autoPassGate.invalidate();
      return;
    }
    if (!preferencesReady) return;
    const anchor = this.currentPriorityAnchor();
    if (!anchor || this.effectivePriorityMode === 'FullControl' || !anchor.recommended
      || anchor.waitingFor !== 'Priority'
      || !snapshot.legal.actions.some((action) => action.type === 'PassPriority')) {
      this.autoPassGate.invalidate();
      return;
    }
    if (this.autoPasses >= 5000) {
      this.autoPassGate.pause();
      this.error = 'Se pausó el auto-paso tras 5000 ventanas; revisa la partida antes de reanudar.';
      return;
    }
    this.autoPassGate.schedule(
      anchor,
      () => this.currentPriorityAnchor(),
      (captured, stillCurrent) => this.enqueueDispatch({ type: 'PassPriority' }, {
        automaticAnchor: captured,
        autoGuard: stillCurrent
      }).then((outcome) => outcome.kind),
      (result) => {
        if (result === 'accepted') {
          this.autoPasses += 1;
          this.maybeAutoPass();
        } else if (result === 'unavailable') {
          // A manual decision may have invalidated an unsent automatic pass
          // while both were queued. Reconsider only the latest published view.
          if (!this.busy && !this.autoPassGate.held) this.maybeAutoPass();
        } else {
          this.error = result === 'stale'
            ? 'La prioridad cambió antes del pase automático. Phase actualizó la vista y pausó la automatización; no se reintentará.'
            : result === 'failed'
              ? 'No se pudo verificar el pase automático. La automatización quedó pausada; revisa la ventana y reanúdala explícitamente si corresponde.'
              : 'Phase no aceptó el pase automático. La automatización quedó pausada; revisa la ventana y reanúdala explícitamente si corresponde.';
        }
      }
    );
  }

  /** Advance the local game identity and clear actor-scoped engine sync state. */
  private resetPriorityAutomationForNewGame(): void {
    clearImageCache();
    // Object ids are scoped to a game. A menu from the old game must never
    // attach to a coincidentally reused id in the new one.
    this.cardMenu = null;
    this.transportUncertain = false;
    this.recoveryHold = false;
    const initialFullControl = this.fullControlOnNextStart || this.legacyFullControlOnNextStart;
    this.gameGeneration += 1;
    this.manualManaOverride = false;
    this.preferencesVersion += 1;
    this.autoPassGate.reset();
    this.fullControlSeats = initialFullControl ? [0] : [];
    this.fullControlOnNextStart = false;
    this.legacyFullControlOnNextStart = false;
    this.automaticHandoffViewer = null;
    this.revealedSeats.clear();
    this.syncedPreferences.clear();
    this.failedPreferenceSync.clear();
    this.preferenceSyncInFlight = null;
    this.autoPasses = 0;
    this.autoPassCancellationPending = false;
  }

  /**
   * The same reset {@link start} performs, without starting anything.
   *
   * `Board` calls it when it is about to start a *second* game on the same
   * page: every snapshot, prompt and seat flag from the previous game must be
   * gone before the new reply arrives. Duplicating that list here instead of
   * exporting it is how two resets drift apart.
   */
  prepareStart() {
    this.startRequestGeneration += 1;
    this.status = 'loading'; this.error = null; this.snapshot = null;
    this.revealedViewer = null; this.revealedTurn = null; this.selected = null; this.selectedStackEntryId = null; this.inspect = null;
    this.attacks = {}; this.blocks = {}; this.attackPicker = null; this.history = []; this.lifeChanges = {}; this.lastMetrics = null;
    this.choosing = []; this.historyId = 0;
    this.resetPriorityAutomationForNewGame();
    this.preparedStartGeneration = this.gameGeneration;
  }

  /** Load a browser-only state emitted by Phase's GameScenario fixture runner. */
  async startE2EScenario(fixture: unknown) {
    if (!import.meta.env.DEV) throw new Error('GameScenario fixtures are available only in the E2E development build.');
    this.prepareStart();
    const game = this.gameGeneration;
    const request = ++this.startRequestGeneration;
    await this.queue.catch(() => {});
    if (game !== this.gameGeneration || request !== this.startRequestGeneration) return;
    this.preparedStartGeneration = null;
    try {
      const reply = await this.client.e2eScenario(fixture);
      if (game !== this.gameGeneration || request !== this.startRequestGeneration) return;
      await this.apply(reply);
      if (game !== this.gameGeneration || request !== this.startRequestGeneration) return;
      if (reply.ok) {
        this.revealedViewer = reply.viewer;
        this.revealedTurn = reply.state.turn_number;
        this.revealedSeats.set(reply.viewer, reply.state.turn_number);
        this.status = 'ready';
        this.maybeAutoPass();
      } else this.status = 'error';
    } catch (error) {
      if (game !== this.gameGeneration || request !== this.startRequestGeneration) return;
      this.status = 'error';
      this.error = error instanceof Error ? error.message : String(error);
    }
  }

  async start(catalog: unknown, decks: unknown, seed = 42) {
    // A direct start invalidates queued recommendations immediately. Board may
    // already have called prepareStart(), whose generation and one-shot modes
    // must be preserved rather than reset a second time here.
    if (this.preparedStartGeneration !== this.gameGeneration) {
      this.resetPriorityAutomationForNewGame();
    }
    const game = this.gameGeneration;
    const request = ++this.startRequestGeneration;
    this.preparedStartGeneration = null;
    this.fullControlOnNextStart = false;
    this.legacyFullControlOnNextStart = false;
    this.status = 'loading'; this.error = null; this.snapshot = null;
    this.revealedViewer = null; this.revealedTurn = null; this.selected = null; this.selectedStackEntryId = null; this.inspect = null;
    this.attacks = {}; this.blocks = {}; this.attackPicker = null; this.history = []; this.lifeChanges = {}; this.lastMetrics = null;
    this.choosing = []; this.historyId = 0;
    await this.queue.catch(() => {});
    if (game !== this.gameGeneration || request !== this.startRequestGeneration) return;
    try {
      const reply = await this.client.init({ protocol_version: ENGINE_PROTOCOL_VERSION, catalog, decks, seed, first_player: 0 });
      if (game !== this.gameGeneration || request !== this.startRequestGeneration) return;
      await this.apply(reply);
      if (game !== this.gameGeneration || request !== this.startRequestGeneration) return;
      if (reply.ok) {
        this.revealedViewer = reply.viewer;
        this.revealedTurn = reply.state.turn_number;
        this.status = 'ready';
        this.maybeAutoPass();
      } else this.status = 'error';
    } catch (e) {
      if (game !== this.gameGeneration || request !== this.startRequestGeneration) return;
      this.status = 'error';
      this.error = e instanceof Error ? e.message : String(e);
    }
  }

  /**
   * Forget the current game and go back to the start screen.
   *
   * The engine keeps one session at a time, so leaving the tutorial (or
   * starting a different game) has to release it: the worker is terminated
   * and the next {@link start} builds a fresh one.
   */
  reset() {
    clearImageCache();
    this.client.terminate();
    this.manualManaOverride = false;
    this.gameGeneration += 1;
    this.startRequestGeneration += 1;
    this.preparedStartGeneration = null;
    this.preferencesVersion += 1;
    this.autoPassGate.reset();
    this.tutorialAutomationActive = false;
    this.fullControlSeats = [];
    this.fullControlOnNextStart = false;
    this.legacyFullControlOnNextStart = false;
    this.automaticHandoffViewer = null;
    this.revealedSeats.clear();
    this.syncedPreferences.clear();
    this.failedPreferenceSync.clear();
    this.preferenceSyncInFlight = null;
    this.autoPasses = 0;
    this.autoPassCancellationPending = false;
    this.snapshot = null;
    this.status = 'idle';
    this.error = null;
    this.transportUncertain = false;
    this.recoveryHold = false;
    this.modeLabel = '';
    this.selected = null;
    this.selectedStackEntryId = null;
    this.cardMenu = null;
    this.inspect = null;
    this.revealedViewer = null;
    this.revealedTurn = null;
    this.attacks = {};
    this.blocks = {};
    this.attackPicker = null;
    this.choosing = [];
    this.xEntry = null;
    this.payEntry = null;
    this.orderEntry = null;
    this.modeEntry = null;
    this.searched = [];
    this.selectFromList = [];
    this.dug = [];
    this.zonePick = [];
    this.revealPick = null;
    this.pairPick = null;
    this.hostPick = null;
    this.branchPick = null;
    this.scryKeep = [];
    this.tapPick = [];
    this.multiPick = [];
    this.splitAmount = {};
    this.movePick = {};
    this.removePick = {};
    this.pilePick = [];
    this.retargetPick = {};
    this.choosePick = [];
    this.proliferatePick = [];
    this.timeTravelPick = [];
    this.categoryPick = {};
    this.copyChosenPick = [];
    this.keepPowerPick = [];
    this.keepExactPick = [];
    this.optionalRemember = false;
    this.optionalSameCard = false;
    this.history = [];
    this.lifeChanges = {};
    this.lastMetrics = null;
    this.busy = false;
  }

  /**
   * Send one action to Phase and say what happened.
   *
   * The returned {@link DispatchOutcome} is the only honest summary: a revision
   * bump alone cannot tell an applied action from a silent re-view after
   * `stale_action`, and this method re-views on purpose. Callers that branched
   * on `snapshot.revision` were reading a number that can move for reasons
   * other than their action. The value used to be `void`; no consumer read it,
   * so returning a result changes nothing for them.
   */
  private enqueueDispatch(
    action: GameAction,
    options: {
      automaticAnchor?: PriorityWindowAnchor;
      autoGuard?: () => boolean;
      actor?: number;
      expectedSnapshot?: DispatchExpectation;
      passTurn?: { actor: number; offer: PassTurnOffer };
    } = {}
  ): Promise<DispatchOutcome> {
    const game = this.gameGeneration;
    let outcome: DispatchOutcome = { kind: 'unavailable', message: 'No hay una partida activa que pueda aceptar esa acción.' };
    const run = async () => {
      const current = this.snapshot;
      const anchor = options.automaticAnchor;
      trace('queue/entered', {
        game,
        gameNow: this.gameGeneration,
        hasSnapshot: !!current,
        outcome: current?.outcome ?? null,
        busy: this.busy,
        action: action.type
      });
      if (game !== this.gameGeneration || !current || current.outcome || this.busy || this.transportUncertain
        || (options.autoGuard && !options.autoGuard())
        || (anchor && !priorityWindowMatches(anchor, this.currentPriorityAnchor()))) {
        trace('queue/dropped', { busy: this.busy, game, gameNow: this.gameGeneration, hasSnapshot: !!current });
        return outcome;
      }
      if (options.passTurn && (current.viewer !== options.passTurn.actor
        || !samePassTurnOffer(options.passTurn.offer, passTurnOffer(current)))) {
        return { kind: 'stale', code: 'pass_turn_offer_changed', revision: current.revision };
      }
      if (action.type === 'PassPriority' && !priorityPassOffered(current)) {
        return { kind: 'unavailable', message: 'Phase no ofrece un pase en esta ventana.' };
      }
      const passMode = action.type === 'SetAutoPass' ? action.data?.mode : undefined;
      if (passMode && typeof passMode === 'object' && 'type' in passMode && 'until' in passMode
        && passMode.type === 'UntilTurnBoundary' && passMode.until === 'EndOfCurrentTurn'
        && endTurnAutoPassRefused(current)) {
        return { kind: 'unavailable', message: 'Phase no permite pasar hasta el final del turno en esta ventana.' };
      }
      const expected = options.expectedSnapshot;
      const boundary = combatBoundaryRefusal({
        snapshot: current,
        game: this.gameGeneration,
        action,
        expected
      }) ?? this.damageBoundary(action, current, expected);
      trace('queue/boundary', { refused: boundary ? { code: boundary.code, kind: boundary.kind } : null });
      if (boundary) {
        // Ni el asiento ni la ventana del borrador siguen siendo los mismos: la
        // acción no sale hacia Phase y el borrador muerto se descarta. El error
        // se publica **después** de descartar: limpiar el borrador no puede
        // llevarse por delante el motivo del rechazo.
        if (boundary.clearDraft) {
          this.clearCombatDraft();
          if (action.type === 'AssignCombatDamage' || action.type === 'AssignBlockerDamage') this.clearDamageDraft();
        }
        this.error = boundary.message;
        if (action.type === 'AssignCombatDamage' || action.type === 'AssignBlockerDamage') this.damageNotice = boundary.message;
        // La guarda del daño distingue `duplicate` de `rejected`; el resultado de
        // despacho sólo conoce las cinco clases de `dispatchOutcome.ts`, así que
        // una confirmación duplicada se informa como rechazo con su código.
        const kind = boundary.kind === 'stale' ? 'stale' : 'rejected';
        outcome = { kind, code: boundary.code, message: boundary.message, revision: current?.revision };
        return outcome;
      }
      if (expected && !dispatchExpectationMatches(expected, current ? {
        viewer: current.viewer,
        revision: current.revision,
        window: current.state.waiting_for.type,
        game: this.gameGeneration
      } : null)) {
        outcome = {
          kind: 'stale',
          code: 'snapshot_changed_before_dispatch',
          revision: current.revision
        };
        return outcome;
      }
      const actionRevision = anchor?.revision ?? current.revision;
      this.busy = true; this.error = null;
      let reply: EngineReply | null = null;
      let reViewed = false;
      let failure: unknown;
      try {
        trace('engine/send', { actor: options.actor ?? current.viewer, revision: actionRevision, action: action.type });
        const passSubmission = action.type === 'PassPriority' && current.state.waiting_for.type === 'Priority'
          ? current.derived?.pass_submission : undefined;
        reply = await this.client.action(options.actor ?? current.viewer, action, actionRevision, passSubmission, options.passTurn?.offer);
        trace('engine/reply', {
          ok: reply.ok,
          code: (reply as { code?: string }).code ?? null,
          revision: (reply as { revision?: number }).revision ?? null,
          waiting: (reply as { state?: { waiting_for?: { type?: string } } }).state?.waiting_for?.type ?? null,
          applied: (reply as { actions_applied?: number }).actions_applied ?? null
        });
        if (game !== this.gameGeneration) return outcome;
        const requiresHandoff = !!anchor || action.type === 'SetAutoPass'
          || action.type === 'BeginResolveAll' || action.type === 'RespondResolveAllConsent';
        if (requiresHandoff && isSnapshot(reply) && reply.viewer !== current.viewer) {
          // Set the privacy barrier before Svelte can render the new viewer.
          this.automaticHandoffViewer = reply.viewer;
        }
        await this.apply(reply);
        if (!reply.ok && reply.code === 'stale_action') {
          const refreshed = await this.client.view(current.viewer);
          if (game !== this.gameGeneration) return outcome;
          await this.apply(refreshed);
          reViewed = true;
        }
      } catch (e) {
        trace('engine/error', { message: e instanceof Error ? e.message : String(e) });
        if (game !== this.gameGeneration) return outcome;
        failure = e;
        this.error = e instanceof Error ? e.message : String(e);
      } finally { if (game === this.gameGeneration) this.busy = false; }
      if (game !== this.gameGeneration) return outcome;
      outcome = {
        ...classifyDispatch({ actionRevision, snapshotBefore: actionRevision, reply, reViewed, error: failure }),
        actionRevision
      };
      // A transport failure says nothing about whether Phase applied the
      // action. Do not act automatically on the now potentially stale view,
      // including when the failed action was manual rather than an auto-pass.
      if (outcome.kind === 'failed') {
        this.transportUncertain = true;
        this.autoPassGate.pause();
      } else if (anchor && outcome.kind === 'rejected') this.autoPassGate.pause();
      // A rejection or a stale re-view leaves a sentence on screen: the player
      // has to know the card did not resolve, and be able to try again.
      if (outcome.kind === 'stale' || outcome.kind === 'failed') this.error = outcome.message ?? this.error;
      return outcome;
    };
    this.queue = this.queue.then(run, run);
    return this.queue as Promise<DispatchOutcome>;
  }

  dispatch(action: GameAction, expectedSnapshot?: DispatchExpectation): Promise<DispatchOutcome> {
    // UX-COMBAT-DECLARATION · P0: una declaración de combate enviada desde el
    // asiento equivocado no se manda a Phase. El motor la rechazaría igual, pero
    // el jugador vería «Phase no acepta esa elección» sobre algo que nunca fue
    // suyo; aquí el mensaje dice la verdad y el borrador queda intacto.
    // Autoridad y obsolescencia se deciden en un solo sitio (`combat.ts`), tanto
    // para la declaración enviada desde el asiento equivocado como para la que
    // el asiento correcto confirma cuando la ventana ya cambió o desapareció.
    if (isCombatDeclarationAction(action)) {
      // El borrador se vincula a la ventana en la que nació; sin borrador (por
      // ejemplo «No atacar») el ancla es la ventana actual, que es exactamente
      // lo que se está confirmando.
      const anchor = this.combatDraftAnchor ?? combatWindowAnchor(this.snapshot, this.gameGeneration);
      const guard = combatDeclarationGuard({
        snapshot: this.snapshot,
        game: this.gameGeneration,
        action,
        anchor
      });
      if (guard) {
        this.error = guard.message;
        if (guard.clearDraft) this.clearCombatDraft();
        return Promise.resolve({ kind: guard.kind, code: guard.code, message: guard.message } as DispatchOutcome);
      }
      expectedSnapshot = expectedSnapshot ?? {
        viewer: anchor!.viewer,
        revision: anchor!.revision,
        window: anchor!.window,
        game: anchor!.game
      };
    }
    // A user action takes precedence over an unsent recommendation. The gate's
    // ticket is checked again at the queue's send boundary, not just when its
    // microtask is first scheduled. Tutorial actions also carry their source
    // snapshot through this same boundary so a changed viewer/revision is
    // rejected locally before Phase receives the old proposal.
    // Bind a manual pass to the snapshot the player actually saw. The queue
    // must never replay it against a newer priority window or another seat.
    if (action.type === 'PassPriority' && this.snapshot?.state.waiting_for.type === 'Priority') {
      const shown = this.snapshot;
      expectedSnapshot ??= { viewer: shown.viewer, revision: shown.revision,
        window: shown.state.waiting_for.type, game: this.gameGeneration };
    }
    return this.dispatchPlayerAction(phasePaymentAction(action, this.manualManaOverride), { expectedSnapshot });
  }

  private dispatchPlayerAction(action: GameAction, options: {
    expectedSnapshot?: DispatchExpectation;
    passTurn?: { actor: number; offer: PassTurnOffer };
  }): Promise<DispatchOutcome> {
    if (this.transportUncertain) return Promise.resolve({kind:'unavailable', message:'Actualiza el estado antes de tomar otra decisión.'});
    this.recoveryHold = false;
    this.autoPassGate.resume();
    const game = this.gameGeneration;
    const release = this.autoPassGate.hold();
    return this.enqueueDispatch(action, options)
      .finally(() => {
        release();
        // apply() can publish a new recommendation while this decision still
        // owns the gate. Re-evaluate after it settles, never against an old game.
        if (game === this.gameGeneration) this.maybeAutoPass();
      });
  }

  /**
   * UX-COMBAT-RESOLUTION: envía el reparto del editor.
   *
   * El reparto viaja con la identidad de la ventana en la que se construyó y se
   * comprueba tres veces —antes de encolar, en el límite de envío y cuando
   * Phase responde—. Un rechazo del motor **conserva** el borrador: el jugador
   * puede corregir el importe y volver a intentarlo. Una ventana muerta, un
   * asiento distinto o una confirmación duplicada no llegan a Phase.
   */
  /**
   * Captura el ancla de un borrador **al crearlo**. La hoja del editor la pide
   * cuando nace el borrador de una identidad de ventana; una identidad distinta
   * reemplaza el ancla (nunca se hereda la de la ventana anterior).
   */
  beginDamageDraft(): DamageWindowAnchor | null {
    const current = this.snapshot;
    const anchor = damageWindowAnchor(current, this.gameGeneration);
    if (!anchor) {
      trace('anchor/missing', { viewer: current?.viewer ?? null, waiting: current?.state.waiting_for.type ?? null });
      return null;
    }
    const live = this.damageDraftAnchor;
    if (live && live.identity === anchor.identity && live.game === anchor.game) {
      trace('anchor/reused', { identity: anchor.identity.slice(0, 12) });
      return live;
    }
    this.damageDraftAnchor = anchor;
    trace('anchor/created', { identity: anchor.identity.slice(0, 12), revision: anchor.revision, actor: anchor.actor, game: anchor.game });
    return anchor;
  }

  submitDamageAssignment(window: DamageWindow, draft: DamageDraft): Promise<DispatchOutcome> {
    const current = this.snapshot;
    // RESOLUTION 1.2 §1: el ancla la aporta **el borrador**. No se recalcula ni
    // se hereda la de la sesión: si un borrador llegó sin ancla (por ejemplo,
    // un objeto reconstruido fuera del editor) no se envía nada.
    const anchor = draft.anchor ?? null;
    trace('confirm/entered', {
      anchor: anchor ? anchor.identity.slice(0, 12) : null,
      revision: current?.revision ?? null,
      viewer: current?.viewer ?? null,
      window: current?.state.waiting_for.type ?? null,
      busy: this.busy,
      submitting: this.damageSubmitting,
      mode: draft.mode
    });
    if (!anchor) {
      trace('confirm/refused', { code: 'missing_anchor' });
      const message = 'El borrador no conserva el ancla de su ventana: no se envía. Vuelve a abrir el reparto.';
      this.damageNotice = message;
      return Promise.resolve({ kind: 'rejected', code: 'missing_anchor', message } as DispatchOutcome);
    }
    this.damageDraftAnchor = anchor;
    const guard = damageAssignmentGuard({
      snapshot: current,
      game: this.gameGeneration,
      anchor,
      confirmedIdentity: this.damageConfirmedIdentity,
      inFlight: this.damageSubmitting
    });
    if (guard) {
      trace('confirm/refused', { code: guard.code, kind: guard.kind, message: guard.message });
      // El orden importa: `clearDamageDraft()` borra el aviso, así que primero se
      // descarta el borrador muerto y después se publica el motivo. Al revés, la
      // negativa quedaba muda (`rejection: null` en la evidencia de 1.2).
      if (guard.clearDraft) this.clearDamageDraft();
      this.damageNotice = guard.message;
      return Promise.resolve({ kind: guard.kind === 'stale' ? 'stale' : 'rejected', code: guard.code, message: guard.message } as DispatchOutcome);
    }
    const action = toGameAction(window, draft);
    trace('confirm/action-built', { action: action ? action.type : null, data: action ? JSON.stringify(action.data).slice(0, 160) : null });
    if (!action) {
      const message = 'El reparto no está completo: revisa la suma y las condiciones de la ventana.';
      this.damageNotice = message;
      return Promise.resolve({ kind: 'rejected', code: 'incomplete_assignment', message } as DispatchOutcome);
    }
    const expected: DispatchExpectation = {
      viewer: current!.viewer,
      revision: current!.revision,
      window: current!.state.waiting_for.type,
      game: this.gameGeneration
    };
    this.damageNotice = null;
    this.damageSubmitting = true;
    const sent = this.enqueueDispatch(action, { expectedSnapshot: expected });
    return sent.then((outcome) => {
      trace('confirm/outcome', { kind: outcome.kind, code: (outcome as { code?: string }).code ?? null, message: (outcome as { message?: string }).message ?? null });
      this.damageSubmitting = false;
      if (outcome.kind === 'accepted') {
        this.damageConfirmedIdentity = window.identity;
        this.damageNotice = null;
      } else if (outcome.message) {
        // §F: un rechazo de Phase conserva el borrador y se muestra tal cual.
        this.damageNotice = outcome.message;
      }
      return outcome;
    });
  }

  /** El borrador de daño se descarta: ninguna fila sobrevive a su ventana. */
  clearDamageDraft() {
    this.damageConfirmedIdentity = null;
    this.damageDraftAnchor = null;
    this.damageNotice = null;
  }

  /** Rechazo de límite específico del daño (asiento, identidad, duplicado). */
  private damageBoundary(action: GameAction, current: EngineSnapshot | null, expected?: DispatchExpectation) {
    if (action.type !== 'AssignCombatDamage' && action.type !== 'AssignBlockerDamage') return null;
    return damageBoundaryRefusal({
      snapshot: current,
      game: this.gameGeneration,
      expected,
      confirmedIdentity: this.damageConfirmedIdentity,
      // El ancla del borrador viaja hasta el límite de envío: si la ventana, el
      // asiento o la revisión cambiaron desde que nació el borrador, no se manda.
      anchor: this.damageDraftAnchor
    });
  }

  /** Quién decide la ventana de combate viva, según Phase. */
  get combatAuthority() {
    return combatAuthority(this.snapshot);
  }

  /**
   * Asigna bloqueos desde el panel relacional: un par explícito, validado contra
   * el conjunto legal del propio Phase. Devuelve si el par entró en el borrador.
   */
  assignBlock(attacker: ObjectId, blocker: ObjectId): boolean {
    const s = this.snapshot;
    if (!s || s.state.waiting_for.type !== 'DeclareBlockers' || !combatAuthority(s).canAct) return false;
    // La legalidad y el cupo (CR 509.1a + `block_capacities`) los decide Phase y
    // se leen en un solo sitio; aquí sólo se aplica la respuesta.
    if (!blockAssignmentCheck(s, this.blocks, blocker, attacker).ok) return false;
    const current = this.blocks[String(blocker)] ?? [];
    if (current.includes(attacker)) return true;
    this.blocks = { ...this.blocks, [String(blocker)]: [...current, attacker] };
    this.noteCombatDraftAnchor();
    // Si a la bloqueadora le queda cupo se mantiene seleccionada: encadenar
    // varios atacantes no exige volver a elegirla, ni aquí ni en el campo.
    const used = (this.blocks[String(blocker)] ?? []).length;
    this.selected = used < blockCapacity(s, blocker) ? blocker : null;
    return true;
  }

  /** Quita un par concreto del borrador; la bloqueadora sigue disponible. */
  unassignBlock(attacker: ObjectId, blocker: ObjectId) {
    const current = this.blocks[String(blocker)] ?? [];
    if (!current.includes(attacker)) return;
    const next = current.filter((id) => id !== attacker);
    const draft = { ...this.blocks };
    if (next.length) draft[String(blocker)] = next;
    else delete draft[String(blocker)];
    this.blocks = draft;
  }

  /** Vacía el borrador de combate sin tocar nada que Phase haya aceptado. */
  clearCombatDraft() {
    this.attacks = {};
    this.blocks = {};
    this.selected = null;
    this.combatDraftAnchor = null;
  }

  /**
   * Fija el ancla de la ventana la primera vez que el jugador edita el borrador.
   * No se re-ancla al editar: la declaración pertenece a la ventana en la que
   * empezó, no a la última que se vio.
   */
  private noteCombatDraftAnchor() {
    if (this.combatDraftAnchor !== null) return;
    this.combatDraftAnchor = combatWindowAnchor(this.snapshot, this.gameGeneration);
  }

  openCardMenu(id: ObjectId) { this.cardMenu = id; }
  closeCardMenu() { this.cardMenu = null; }
  openAttackPicker(id: ObjectId, anchor: DOMRect | null) { this.attackPicker = { id, anchor }; }
  closeAttackPicker() {
    const id = this.attackPicker?.id;
    this.attackPicker = null;
    // Dropping the selection too is what stops the picker from reopening: the
    // table opens it when a multi-target attacker becomes the selection.
    if (id !== undefined && this.selected === id) this.selected = null;
  }

  /** Replace the selected members of one Phase pile; destination is only
   * assigned when the engine publishes exactly one valid target for each. */
  setSingleTargetGroupAttackers(groupIds: readonly ObjectId[], eligibleIds: readonly ObjectId[], count: number) {
    const s = this.snapshot;
    if (!s || s.state.waiting_for.type !== 'DeclareAttackers' || !combatAuthority(s).canAct || this.busy) return;
    const group = new Set(groupIds);
    const legal = eligibleIds.filter(id => group.has(id) && attackTargets(s, id).length === 1);
    const next = Object.fromEntries(Object.entries(this.attacks).filter(([id]) => !group.has(Number(id))));
    for (const id of legal.slice(0, Math.max(0, Math.min(count, legal.length)))) next[String(id)] = attackTargets(s, id)[0];
    this.attacks = next;
    if (legal.length && count > 0) this.noteCombatDraftAnchor();
  }

  selectObject(id: ObjectId) {
    const s = this.snapshot;
    if (!s || this.busy) return;
    if (this.discardPrompt) { this.toggleChoice(id); return; }
    // A board choice is a single projection of the engine's candidate IDs.
    // It owns the gesture for the whole window, including non-candidates.
    if (this.boardChoice) {
      this.toggleBoardChoice(id);
      return;
    }
    const target = targetAction(s, objectTarget(id));
    if (target) { void this.dispatch(target); return; }
    const w = s.state.waiting_for;
    if (w.type === 'DeclareBlockers') {
      const next = nextBlockAssignment(this.selected, id, (s.state.combat?.attackers ?? []).map((a) => a.object_id), (blocker) => blockTargets(s, blocker));
      this.selected = next.selected;
      if (next.assignment) {
        // Un par ya asignado se desasigna con el mismo gesto: la edición es
        // reversible antes de confirmar y nunca inventa un undo de Phase.
        const [blocker, attacker] = next.assignment;
        if ((this.blocks[String(blocker)] ?? []).includes(attacker)) this.unassignBlock(attacker, blocker);
        else this.assignBlock(attacker, blocker);
        // `assignBlock` conserva la bloqueadora si le queda cupo; el campo debe
        // reflejar lo mismo que la hoja, sin una segunda regla.
        if (this.selected === null && (this.blocks[String(blocker)] ?? []).length < blockCapacity(s, blocker) && combatAuthority(s).canAct) {
          this.selected = blocker;
        }
      }
      return;
    }
    if (w.type === 'DeclareAttackers' && attackTargets(s, id).length) {
      const destinations = attackTargets(s, id);
      const declared = Object.prototype.hasOwnProperty.call(this.attacks, String(id));
      // Phase alterna la declaración con cada toque. No consumir el segundo
      // toque sólo para cerrar la selección: eso deja el ataque activo.
      if (declared && destinations.length === 1) {
        this.removeAttack(id);
        if (this.selected === id) this.selected = null;
        return;
      }
      if (this.selected === id) { this.selected = null; return; }
      // Con varios destinos el gesto reabre la elección de destino.
      this.selected = id;
      if (destinations.length === 1 && !declared) {
        this.attacks = { ...this.attacks, [id]: destinations[0] };
        this.noteCombatDraftAnchor();
      }
      return;
    }
    const mana = manaActions(s, id);
    // At priority a source can offer both mana and non-mana actions. A single
    // mana option is not an unambiguous click when another option exists.
    const offers = s.legal.by_object[String(id)] ?? [];
    if (mana.length === 1 && (w.type !== 'Priority' || offers.length <= 1)) { void this.dispatch(mana[0]); return; }
    // Like Phase, a live object activation wins over undo. Only its derived,
    // viewer-filtered list authorizes an undo when no activation is offered.
    const undo = undoManaAction(s, id);
    if (undo && mana.length === 0 && !offers.some(action => action.type !== 'UntapLandForMana')) { void this.dispatch(undo); return; }
    // A second activation on the same card commits the single obvious action
    // (play the land, cast the only option). Ambiguity keeps it a selection.
    if (this.selected === id) {
      const commit = secondActivation(s, id);
      if (commit.action) { void this.dispatch(commit.action); return; }
    }
    this.selected = this.selected === id ? null : id;
  }

  selectPlayer(id: number) {
    const target = targetAction(this.snapshot, playerTarget(id));
    if (target) { void this.dispatch(target); return; }
    const selected = this.selected;
    if (selected !== null && this.snapshot?.state.waiting_for.type === 'DeclareAttackers') {
      const destination = attackTargets(this.snapshot, selected).find((t) => t.type === 'Player' && t.data === id);
      if (destination) {
        this.attacks = { ...this.attacks, [selected]: destination };
        this.noteCombatDraftAnchor();
        this.selected = null;
      }
    }
  }
  chooseAttackDestination(id: ObjectId, target: AttackTarget) {
    if (attackTargets(this.snapshot, id).some((t) => JSON.stringify(t) === JSON.stringify(target))) {
      this.attacks = { ...this.attacks, [id]: target };
      this.noteCombatDraftAnchor();
      this.selected = null;
    }
  }
  removeAttack(id: ObjectId) { const next = { ...this.attacks }; delete next[id]; this.attacks = next; }
  /** Quita la bloqueadora entera del borrador (todas sus asignaciones). */
  removeBlock(id: ObjectId) {
    const next = { ...this.blocks };
    delete next[String(id)];
    this.blocks = next;
  }
  confirmAttackers() {
    void this.dispatch(attackDeclaration(this.attacks));
  }
  confirmBlockers() {
    void this.dispatch(blockDeclaration(this.blocks));
  }
  /** Discard prompts publish the chooseable set and exact count; the UI only picks among them. */
  get discardPrompt() {
    return readDiscardPrompt(this.snapshot);
  }
  toggleChoice(id: number) {
    const prompt = this.discardPrompt;
    if (!prompt || !prompt.cards.includes(id)) return;
    const has = this.choosing.includes(id);
    if (has) this.choosing = this.choosing.filter((x) => x !== id);
    else if (this.choosing.length < prompt.count) this.choosing = [...this.choosing, id];
  }
  /** True while the current discard answer is one the engine will accept. */
  get discardReady() {
    const prompt = this.discardPrompt;
    if (!prompt) return false;
    return prompt.upTo ? this.choosing.length <= prompt.count : this.choosing.length === prompt.count;
  }
  confirmDiscard() {
    const prompt = this.discardPrompt;
    if (!prompt || !this.discardReady) return;
    const cards = [...this.choosing];
    this.choosing = [];
    void this.dispatch(discardSelection(cards));
  }

  /** CR 702.122a / CR 702.171a: tap creatures until their contribution adds up. */
  get tapPowerPrompt() {
    return readTapPower(this.snapshot);
  }
  tapPick = $state<ObjectId[]>([]);
  toggleTapPick(id: ObjectId) {
    const picked = this.tapPick;
    this.tapPick = picked.includes(id) ? picked.filter((card) => card !== id) : [...picked, id];
  }
  /** CR 702.122a: the sum of the engine's contributions for the picked creatures. */
  get tapTotal(): number | null {
    const prompt = this.tapPowerPrompt;
    return prompt ? tapPowerTotal(prompt, this.tapPick) : null;
  }
  get tapReady(): boolean {
    const prompt = this.tapPowerPrompt;
    if (!prompt) return false;
    const total = this.tapTotal;
    // Without a published contribution there is no sum to claim: Phase decides.
    if (total === null) return this.tapPick.length > 0;
    return total >= prompt.required;
  }
  confirmTapPick() {
    const prompt = this.tapPowerPrompt;
    if (!prompt || !this.tapPick.length) return;
    const ids = this.tapPick;
    this.tapPick = [];
    void this.dispatch(tapPowerAction(prompt, ids));
  }

  /** CR 122.5 + CR 608.2d: which counters leave the source and where they land. */
  get moveCountersPrompt() {
    return readMoveCounters(this.snapshot);
  }
  /** Amounts keyed by `type|destination`; the validator forbids repeated pairs. */
  movePick = $state<Record<string, number>>({});
  moveAmount(type: string, destination: ObjectId): number {
    return this.movePick[`${type}|${destination}`] ?? 0;
  }
  /** What is left of one counter type after the picks. */
  moveRemaining(type: string): number {
    const prompt = this.moveCountersPrompt;
    const offer = prompt?.available.find((entry) => entry.type === type);
    if (!prompt || !offer) return 0;
    const spent = prompt.destinations.reduce((sum, id) => sum + this.moveAmount(type, id), 0);
    return Math.max(0, offer.count - spent);
  }
  setMove(type: string, destination: ObjectId, amount: number) {
    const prompt = this.moveCountersPrompt;
    if (!prompt) return;
    const offer = prompt.available.find((entry) => entry.type === type);
    if (!offer) return;
    const others = prompt.destinations
      .filter((id) => id !== destination)
      .reduce((sum, id) => sum + this.moveAmount(type, id), 0);
    // The engine's ceiling is per counter type, not global.
    const clamped = Math.max(0, Math.min(Math.trunc(amount), offer.count - others));
    this.movePick = { ...this.movePick, [`${type}|${destination}`]: clamped };
  }
  get moveSelections(): { destinationId: ObjectId; counterType: string; count: number }[] {
    const prompt = this.moveCountersPrompt;
    if (!prompt) return [];
    return prompt.available.flatMap((offer) =>
      prompt.destinations
        .map((id) => ({ destinationId: id, counterType: offer.type, count: this.moveAmount(offer.type, id) }))
        .filter((entry) => entry.count > 0)
    );
  }
  /** Moving nothing is legal: the text says "may move any number". */
  confirmMoveCounters() {
    const prompt = this.moveCountersPrompt;
    if (!prompt) return;
    const selections = this.moveSelections;
    this.movePick = {};
    void this.dispatch(moveCountersAction(selections));
  }

  /** CR 107.1c + CR 608.2d: counters leaving the source, one amount per kind. */
  get removeCountersPrompt() {
    return readRemoveCounters(this.snapshot);
  }
  /** Amounts keyed by counter type; the validator forbids repeated kinds. */
  removePick = $state<Record<string, number>>({});
  removeAmount(type: string): number {
    return this.removePick[type] ?? 0;
  }
  get removeTotal(): number {
    return Object.values(this.removePick).reduce((sum, count) => sum + count, 0);
  }
  /** CR 608.2d: what is left of "up to N"; `null` is the uncapped "any number". */
  get removeBudget(): number | null {
    const prompt = this.removeCountersPrompt;
    if (!prompt || prompt.maxTotal === null) return null;
    return Math.max(0, prompt.maxTotal - this.removeTotal);
  }
  /** The per-kind ceiling the engine published: what is actually on the source. */
  removeAvailable(type: string): number {
    return this.removeCountersPrompt?.available.find((entry) => entry.type === type)?.count ?? 0;
  }
  setRemove(type: string, amount: number) {
    const prompt = this.removeCountersPrompt;
    if (!prompt) return;
    const offer = prompt.available.find((entry) => entry.type === type);
    if (!offer) return;
    const current = this.removeAmount(type);
    // Two ceilings, both the engine's: the counters of that kind, and — when the
    // text says "up to N" — the budget still free after the other kinds.
    const budget = this.removeBudget;
    const ceiling = budget === null ? offer.count : Math.min(offer.count, current + budget);
    const clamped = Math.max(0, Math.min(Math.trunc(amount), ceiling));
    this.removePick = { ...this.removePick, [type]: clamped };
  }
  /** Steps one kind by ±1 so the block never asks the player for a number. */
  stepRemove(type: string, delta: number) {
    this.setRemove(type, this.removeAmount(type) + delta);
  }
  get removeSelections(): CounterRemovalSelection[] {
    const prompt = this.removeCountersPrompt;
    if (!prompt) return [];
    return prompt.available
      .map((offer) => ({ counterType: offer.type, count: this.removeAmount(offer.type) }))
      .filter((entry) => entry.count > 0);
  }
  get removeReady(): boolean {
    // CR 107.1c: zero is a legal number of counters, so the empty set confirms.
    return this.removeCountersPrompt !== null;
  }
  confirmRemoveCounters() {
    const prompt = this.removeCountersPrompt;
    if (!prompt) return;
    const selections = this.removeSelections;
    this.removePick = {};
    void this.dispatch(removeCountersAction(selections));
  }

  /**
   * CR 707.10c: the copy target walk. The engine answers **one slot per action**
   * and re-prompts (or finishes), so there is no partial answer to cache here: the
   * decided prefix is `picks`, which arrives in the payload. Caching a local copy
   * would be a second bookkeeper for something the engine already narrates.
   */
  get copyRetargetPrompt() {
    return readCopyRetarget(this.snapshot);
  }
  /** `null` keeps the position's announced target (CR 707.10c). */
  answerCopySlot(target: TargetRef | null) {
    void this.dispatch(chooseCopyTargetAction(target));
  }
  /** CR 707.10c: legal only while the engine says `can_keep_rest`. */
  keepRemainingCopyTargets() {
    void this.dispatch(keepCopyTargetsAction());
  }
  /** CR 601.2c + CR 115.1: which opponent announces the next target group. */
  chooseCopyAnnouncer(player: PlayerId) {
    void this.dispatch(chooseCopyAnnouncerAction(player));
  }

  /**
   * CR 701.38: the vote session. Like the copy walk, the engine advances it — a
   * ballot is tallied, the next voter (or the same voter's next ballot) is asked —
   * so the answer goes out one ballot at a time and there is no draft to hold.
   */
  get votePrompt() {
    return readVote(this.snapshot);
  }
  /** CR 701.38a: named ballot, by the canonical option the engine matches. */
  castVote(option: string) {
    void this.dispatch(voteAction(option));
  }
  /** CR 701.38b: object-pool ballot, by index. */
  castVoteCandidate(index: number) {
    void this.dispatch(voteCandidateAction(index));
  }

  /**
   * CR 701.44d: several permanents explore at once and their controller orders
   * them, one per step. Like the copy walk, the engine asks again after each pick,
   * so the choice goes out immediately and there is no draft to keep.
   */
  get explorePrompt() {
    return readExplore(this.snapshot);
  }
  chooseExplorer(id: ObjectId) {
    void this.dispatch(exploreAction(id));
  }

  /**
   * CR 700.3: the two-pile flow. Stage 1 and 3 are one answer each, but stage 2 is
   * a **draft** — the subject builds pile A before submitting it — so this is the
   * one part of the family that needs local state, cleared with the others.
   */
  get separatePilesPrompt() {
    return readSeparatePiles(this.snapshot);
  }
  /** Pile A under construction; pile B is whatever stays out (CR 700.3a). */
  pilePick = $state<ObjectId[]>([]);
  pileIsPicked(id: ObjectId): boolean {
    return this.pilePick.includes(id);
  }
  togglePileCard(id: ObjectId) {
    const prompt = this.separatePilesPrompt;
    if (!prompt || prompt.stage !== 'partition' || !prompt.eligible.includes(id)) return;
    this.pilePick = this.pilePick.includes(id)
      ? this.pilePick.filter((entry) => entry !== id)
      : [...this.pilePick, id];
  }
  /** CR 700.3d: either pile may be empty, so an empty pile A is a legal answer. */
  get pileReady(): boolean {
    return this.separatePilesPrompt?.stage === 'partition';
  }
  confirmPilePartition() {
    if (!this.pileReady) return;
    const pileA = this.pilePick;
    this.pilePick = [];
    void this.dispatch(submitPilePartitionAction(pileA));
  }
  /** CR 700.3: the multi-player stage — who partitions. */
  choosePileOpponent(player: PlayerId) {
    void this.dispatch(choosePileOpponentAction(player));
  }
  /** CR 700.3: the chooser picks a side; the engine then asks for the next subject. */
  choosePile(side: PileSide) {
    void this.dispatch(choosePileAction(side));
  }

  /**
   * CR 702.94a: the first card drawn this turn carries miracle, and Phase offers
   * the reveal. Accepting only reveals it — the miracle trigger then goes on the
   * stack and the cast arrives later as its own offer (CR 608.2g), so there is no
   * draft state to keep between the two.
   */
  get miraclePrompt() {
    return readMiracle(this.snapshot);
  }
  revealMiracle() {
    const prompt = this.miraclePrompt;
    if (!prompt) return;
    const card = this.snapshot?.state.objects?.[String(prompt.objectId)];
    // The engine matches the action against the offered object by `card_id`; a
    // card the viewer cannot see is not a card they can offer, so nothing is sent.
    if (!card || typeof card.card_id !== 'number') return;
    void this.dispatch(castAsMiracleAction(prompt.objectId, card.card_id));
  }
  declineMiracle() {
    if (!this.miraclePrompt) return;
    void this.dispatch(declineMiracleAction());
  }

  /**
   * CR 608.2g: the umbrella cast offer — nine shapes, one question. Each shape
   * answers with its own action, so the block asks this getter which one it has
   * instead of guessing from the card alone.
   */
  get castOfferPrompt() {
    return readCastOffer(this.snapshot);
  }
  /** CR 715.3a: creature face (`true`) or Adventure half (`false`). */
  chooseAdventureFace(creature: boolean) {
    void this.dispatch(adventureFaceAction(creature));
  }
  /** The card the offer names, when it names exactly one. */
  private offeredCard(): { id: ObjectId; cardId: number } | null {
    const prompt = this.castOfferPrompt;
    if (!prompt || prompt.objectId === null) return null;
    const card = this.snapshot?.state.objects?.[String(prompt.objectId)];
    if (!card || typeof card.card_id !== 'number') return null;
    return { id: prompt.objectId, cardId: card.card_id };
  }
  /** CR 702.94a / CR 702.35a: cast the single offered card at its latched cost. */
  castOfferedCard() {
    const prompt = this.castOfferPrompt;
    const card = this.offeredCard();
    if (!prompt || !card) return;
    if (prompt.shape === 'miracle') void this.dispatch(castAsMiracleAction(card.id, card.cardId));
    else if (prompt.shape === 'madness') void this.dispatch(castAsMadnessAction(card.id, card.cardId));
  }
  /** CR 702.85a / CR 701.57a / CR 702.60a / CR 609.4b: cast or decline. */
  answerCastOffer(cast: boolean) {
    const prompt = this.castOfferPrompt;
    if (!prompt) return;
    const shapes: CastOfferShape[] = ['cascade', 'discover', 'ripple', 'graveyardPaid'];
    if (!shapes.includes(prompt.shape)) return;
    void this.dispatch(castOfferChoiceAction(prompt.shape, cast));
  }
  /** Paradigm: cast a copy of one of the offered exiled sources. */
  castParadigmCopy(source: ObjectId) {
    void this.dispatch(castParadigmCopyAction(source));
  }
  passParadigmOffer() {
    void this.dispatch(passParadigmOfferAction());
  }
  /** CR 608.2c: cast one candidate of the window, or close it with no cast. */
  castFreeCandidate(selection: ObjectId) {
    void this.dispatch(castFreeCandidateAction(selection));
  }
  finishFreeCastWindow() {
    void this.dispatch(finishFreeCastWindowAction());
  }

  /**
   * CR 701.42: the meld pair. The engine only asks when more than one permanent
   * could be the other half, and it freezes the referents, so the answer names both
   * objects — a card name would not say which copy.
   */
  get meldPrompt() {
    return readMeld(this.snapshot);
  }
  chooseMeldPair(choice: { sourceId: ObjectId; partnerId: ObjectId }) {
    void this.dispatch(chooseMeldPairAction(choice.sourceId, choice.partnerId));
  }

  /**
   * CR 508.4: the melded creature enters attacking, so one destination is chosen
   * out of the ones the engine published. With a single destination the engine
   * does not ask at all.
   */
  get meldAttackPrompt() {
    return readMeldAttack(this.snapshot);
  }
  chooseMeldAttackTarget(target: AttackTarget) {
    void this.dispatch(chooseEntryAttackTargetAction(target));
  }

  /** CR 508.4: any permanent that enters already attacking, not just a melded one. */
  get entryAttackPrompt() {
    return readEntryAttack(this.snapshot);
  }
  /**
   * Same action as the melded window — the engine shares `ChooseEntryAttackTarget`
   * between the two variants — so the button only has to say which target.
   */
  chooseEntryAttackTarget(target: AttackTarget) {
    void this.dispatch(chooseEntryAttackTargetAction(target));
  }

  /** CR 616.1: which replacement applies, or which branch of an optional one. */
  get replacementPrompt() {
    return readReplacement(this.snapshot);
  }
  chooseReplacement(index: number) {
    if (!this.replacementPrompt) return;
    void this.dispatch(chooseReplacementAction(index));
  }

  /** CR 707.2 + CR 707.9: which permanent a copy effect copies. */
  get copyTargetPrompt() {
    return readCopyTargetChoice(this.snapshot);
  }
  chooseCopySource(id: ObjectId) {
    if (!this.copyTargetPrompt) return;
    // CR 707.9: copying does not target, but the answer still travels as a `TargetRef`.
    void this.dispatch(chooseCopyTargetAction({ Object: id }));
  }

  /** CR 117.3d + CR 117.4: the table's «resolve all» consent prompt. */
  get resolveAllPrompt() {
    return readResolveAll(this.snapshot);
  }
  /**
   * The answer is the engine's own envelope: the epoch that arrives late must be
   * refused, so nothing here rebuilds it from the state on screen.
   */
  answerResolveAll(grant: boolean) {
    const action = grant ? grantResolveAllAction(this.snapshot) : declineResolveAllAction(this.snapshot);
    if (!action) return;
    void this.dispatch(action);
  }
  revokeResolveAll(representative: PlayerId) {
    const action = revokeResolveAllAction(this.snapshot, representative);
    if (!action) return;
    void this.dispatch(action);
  }

  /** CR 502.3: «you may choose not to untap», one permanent at a time. */
  get untapPrompt() {
    return readUntap(this.snapshot);
  }
  chooseUntap(id: ObjectId, untap: boolean) {
    if (!this.untapPrompt) return;
    void this.dispatch(chooseUntapAction(id, untap));
  }

  /** CR 502.3: which permanents untap under a MaxUntapPerType cap. */
  get untapSubsetPrompt() {
    return readUntapSubset(this.snapshot);
  }
  /** Marked permanents, at most the cap. Fewer are legal, and none are too. */
  untapSubsetPick = $state<ObjectId[]>([]);
  get untapSubsetReady() {
    const prompt = this.untapSubsetPrompt;
    if (!prompt) return false;
    return this.untapSubsetPick.length <= prompt.max && this.untapSubsetPick.every((id) => prompt.group.includes(id));
  }
  toggleUntapSubset(id: ObjectId) {
    const prompt = this.untapSubsetPrompt;
    if (!prompt) return;
    if (this.untapSubsetPick.includes(id)) {
      this.untapSubsetPick = this.untapSubsetPick.filter((entry) => entry !== id);
      return;
    }
    if (this.untapSubsetPick.length >= prompt.max) return;
    this.untapSubsetPick = [...this.untapSubsetPick, id];
  }
  confirmUntapSubset() {
    if (!this.untapSubsetReady) return;
    const cards = this.untapSubsetPick;
    this.untapSubsetPick = [];
    void this.dispatch(untapSubsetAction(cards));
  }

  /** CR 508.1g + CR 701.43d: exert this attacker, one at a time. */
  get exertPrompt() {
    return readExert(this.snapshot);
  }
  answerExert(exert: boolean) {
    if (!this.exertPrompt) return;
    void this.dispatch(chooseExertAction(exert));
  }

  /** CR 508.1g + CR 702.154a: tap a creature for the attacker, or decline. */
  get enlistPrompt() {
    return readEnlist(this.snapshot);
  }
  answerEnlist(target: ObjectId | null) {
    if (!this.enlistPrompt) return;
    void this.dispatch(chooseEnlistAction(target));
  }

  /** CR 118.3 + CR 601.2b: a cost paid by choosing objects. */
  get payCostPrompt() {
    return readPayCost(this.snapshot);
  }
  payCostPick = $state<ObjectId[]>([]);
  payCostIsPicked(id: ObjectId): boolean {
    return this.payCostPick.includes(id);
  }
  /**
   * CR 118.3 + CR 208.1: the answer is legal when it sits inside `[min_count,
   * count]` **and**, for an aggregate cost, when the published powers already reach
   * the threshold. Unpublished powers leave that half to the engine instead of
   * guessing (CR 208.1 needs a number the client may not have).
   */
  get payCostAggregateHolds(): boolean | null {
    const prompt = this.payCostPrompt;
    if (!prompt?.tapAggregate) return null;
    const total = this.payCostPower;
    if (total === null) return null;
    return comparatorHolds(prompt.tapAggregate.comparator, total, prompt.tapAggregate.value);
  }
  get payCostReady(): boolean {
    const prompt = this.payCostPrompt;
    if (!prompt) return false;
    if (!this.payCostPick.every((id) => prompt.choices.includes(id))) return false;
    if (this.payCostPick.length < prompt.minCount || this.payCostPick.length > prompt.count) return false;
    return this.payCostAggregateHolds !== false;
  }
  /** CR 208.1: total power of the picked creatures, `null` if any is unpublished. */
  get payCostPower(): number | null {
    let total = 0;
    for (const id of this.payCostPick) {
      const power = this.powerOf(id);
      if (power === undefined) return null;
      total += power;
    }
    return total;
  }
  togglePayCost(id: ObjectId) {
    const prompt = this.payCostPrompt;
    if (!prompt) return;
    if (this.payCostPick.includes(id)) {
      this.payCostPick = this.payCostPick.filter((entry) => entry !== id);
      return;
    }
    // CR 118.3: never past the ceiling; the floor is checked at confirm time.
    if (this.payCostPick.length >= prompt.count) return;
    this.payCostPick = [...this.payCostPick, id];
  }
  confirmPayCost() {
    if (!this.payCostReady) return;
    const cards = this.payCostPick;
    this.payCostPick = [];
    void this.dispatch(payCostAction(cards));
  }

  /**
   * CR 107.4f: one answer per Phyrexian shard, in the published order. There is no
   * partial state: the vector is complete or it is not an answer.
   */
  get phyrexianPrompt() {
    return readPhyrexian(this.snapshot);
  }
  phyrexianPick = $state<('mana' | 'life')[]>([]);
  /** The choice for one shard, or `null` while that shard has no answer yet. */
  phyrexianChoiceAt(index: number): 'mana' | 'life' | null {
    return this.phyrexianPick[index] ?? null;
  }
  setPhyrexianChoice(index: number, choice: 'mana' | 'life') {
    const prompt = this.phyrexianPrompt;
    if (!prompt || !prompt.shards.some((shard) => shard.index === index)) return;
    const next = [...this.phyrexianPick];
    next[index] = choice;
    this.phyrexianPick = next;
  }
  get phyrexianReady(): boolean {
    const prompt = this.phyrexianPrompt;
    if (!prompt) return false;
    // CR 107.4f: `shards.len()` entries, each one legal for its shard's options.
    return prompt.shards.every((shard, position) => {
      const choice = this.phyrexianPick[position];
      if (!choice) return false;
      if (shard.options === 'mana-only') return choice === 'mana';
      if (shard.options === 'life-only') return choice === 'life';
      return true;
    });
  }
  confirmPhyrexian() {
    const prompt = this.phyrexianPrompt;
    if (!prompt || !this.phyrexianReady) return;
    const choices = prompt.shards.map((_, position) => this.phyrexianPick[position]!);
    this.phyrexianPick = [];
    void this.dispatch(phyrexianChoicesAction(choices));
  }
  cancelPhyrexian() {
    if (!this.phyrexianPrompt) return;
    this.phyrexianPick = [];
    void this.dispatch(cancelCastAction());
  }

  /**
   * CR 508.1d + CR 508.1h + CR 509.1c + CR 509.1d: the locked-in combat tax.
   * The answer is a bare boolean, so there is no pick to hold: pay and the
   * declaration commits, decline and the whole proposal is rebuilt.
   */
  get combatTaxPrompt() {
    return readCombatTax(this.snapshot);
  }
  answerCombatTax(accept: boolean) {
    if (!this.combatTaxPrompt) return;
    void this.dispatch(payCombatTaxAction(accept));
  }

  /**
   * CR 601.2b: one published index. The session refuses an index the prompt
   * did not offer, so a stale click cannot pay a cost that is no longer there.
   */
  get optionalCostPrompt() {
    return readOptionalCost(this.snapshot);
  }
  answerOptionalCost(index: number) {
    const prompt = this.optionalCostPrompt;
    if (!prompt || !prompt.options.some((option) => option.index === index)) return;
    void this.dispatch(decideOptionalCostAction(index));
  }
  cancelOptionalCost() {
    if (!this.optionalCostPrompt) return;
    void this.dispatch(cancelCastAction());
  }

  /**
   * CR 601.2b: Defiler. Index 0 pays, index 1 declines — not the optional-cost
   * list. Any other index is not an answer this window publishes.
   */
  get defilerPrompt() {
    return readDefiler(this.snapshot);
  }
  answerDefiler(index: 0 | 1) {
    if (!this.defilerPrompt) return;
    void this.dispatch(decideOptionalCostAction(index));
  }
  cancelDefiler() {
    if (!this.defilerPrompt) return;
    void this.dispatch(cancelCastAction());
  }

  /**
   * CR 608.2d: the tracked-set pick. The session refuses an id the prompt did
   * not publish, and a hidden `0` is not a card.
   */
  get zoneChoicePrompt() {
    return readZoneChoice(this.snapshot);
  }
  zonePick = $state<ObjectId[]>([]);
  get zoneChoiceReady() {
    const prompt = this.zoneChoicePrompt;
    return prompt ? isZoneChoiceReady(prompt, this.zonePick, this.snapshot?.state.objects ?? {}) : false;
  }
  toggleZoneChoice(id: ObjectId) {
    const prompt = this.zoneChoicePrompt;
    if (!prompt || prompt.count === null || id === 0) return;
    const next = togglePick(prompt.cards.filter((card) => card !== 0), this.zonePick, id, prompt.count);
    if (next !== this.zonePick) this.zonePick = next;
  }
  confirmZoneChoice() {
    if (!this.zoneChoicePrompt || !this.zoneChoiceReady) return;
    const cards = [...this.zonePick];
    this.zonePick = [];
    void this.dispatch(selectCardsAction(cards));
  }

  /**
   * CR 712.12: the face buttons are the published actions. A rebuilt
   * `ChooseModalFace` is not dispatched, and cancel only when `CancelCast`
   * is itself legal.
   */
  get modalFacePrompt() {
    return readModalFace(this.snapshot);
  }
  answerModalFace(action: GameAction) {
    const published = modalFaceOffers(this.snapshot?.legal.actions ?? []);
    if (action !== published.front && action !== published.back) return;
    void this.dispatch(action);
  }
  cancelModalFace() {
    const cancel = modalFaceOffers(this.snapshot?.legal.actions ?? []).cancel;
    if (!cancel) return;
    void this.dispatch(cancel);
  }

  /**
   * CR 118.9: printed cost or the keyword alternative. Only a published
   * `ChooseAlternativeCast` is dispatched, and cancel only when `CancelCast`
   * is itself legal.
   */
  get alternativeCastPrompt() {
    return readAlternativeCast(this.snapshot);
  }
  answerAlternativeCast(action: GameAction) {
    const published = alternativeCastOffers(this.snapshot?.legal.actions ?? []);
    if (action !== published.normal && action !== published.alternative) return;
    void this.dispatch(action);
  }
  cancelAlternativeCast() {
    const cancel = alternativeCastOffers(this.snapshot?.legal.actions ?? []).cancel;
    if (!cancel) return;
    void this.dispatch(cancel);
  }

  /**
   * CR 601.2b: one published index. A rebuilt `ChooseCastingVariant` is not
   * dispatched, including an index the option list does not have.
   */
  get castingVariantPrompt() {
    return readCastingVariant(this.snapshot);
  }
  answerCastingVariant(action: GameAction) {
    const published = castingVariantOffers(this.snapshot?.legal.actions ?? []);
    if (![...published.byIndex.values()].includes(action)) return;
    void this.dispatch(action);
  }
  cancelCastingVariant() {
    const cancel = castingVariantOffers(this.snapshot?.legal.actions ?? []).cancel;
    if (!cancel) return;
    void this.dispatch(cancel);
  }

  /**
   * CR 110.4: one published slot. A type rebuilt from the card is not
   * dispatched, and the permission is not re-sent.
   */
  get typeSlotPrompt() {
    return readTypeSlot(this.snapshot);
  }
  answerTypeSlot(action: GameAction) {
    const published = typeSlotOffers(this.snapshot?.legal.actions ?? []);
    if (![...published.bySlot.values()].includes(action)) return;
    void this.dispatch(action);
  }

  /**
   * CR 702.47a: splice one published card, or decline only when `card: null`
   * is itself legal. A rebuilt id is not dispatched.
   */
  get splicePrompt() {
    return readSplice(this.snapshot);
  }
  answerSplice(action: GameAction) {
    const published = spliceOffers(this.snapshot?.legal.actions ?? []);
    if (![...published.byCard.values()].includes(action)) return;
    void this.dispatch(action);
  }
  declineSplice() {
    const decline = spliceOffers(this.snapshot?.legal.actions ?? []).decline;
    if (!decline) return;
    void this.dispatch(decline);
  }

  /**
   * CR 702.140c: one published side. A side rebuilt as the other half of the
   * pair is not dispatched.
   */
  get mutateMergePrompt() {
    return readMutateMerge(this.snapshot);
  }
  answerMutateMerge(action: GameAction) {
    const published = mutateMergeOffers(this.snapshot?.legal.actions ?? []);
    if (![...published.bySide.values()].includes(action)) return;
    void this.dispatch(action);
  }

  /**
   * CR 702.99a: encode on one published host, or decline only when
   * `creature: null` is itself legal. A rebuilt id is not dispatched.
   */
  get cipherPrompt() {
    return readCipher(this.snapshot);
  }
  answerCipher(action: GameAction) {
    const published = cipherOffers(this.snapshot?.legal.actions ?? []);
    if (![...published.byCreature.values()].includes(action)) return;
    void this.dispatch(action);
  }
  declineCipher() {
    const decline = cipherOffers(this.snapshot?.legal.actions ?? []).decline;
    if (!decline) return;
    void this.dispatch(decline);
  }

  /**
   * CR 601.2f: one published election. A reordered list, or a hybrid the
   * outcome did not carry, is not dispatched. Cancel exists only when published.
   */
  get costOrderPrompt() {
    return readCostOrder(this.snapshot);
  }
  answerCostOrder(action: GameAction) {
    const published = costOrderOffers(this.snapshot?.legal.actions ?? []);
    if (![...published.byKey.values()].includes(action)) return;
    void this.dispatch(action);
  }
  cancelCostOrder() {
    const cancel = costOrderOffers(this.snapshot?.legal.actions ?? []).cancel;
    if (!cancel) return;
    void this.dispatch(cancel);
  }

  /**
   * CR 118.12: pay one published index, or decline only when the tagged
   * `Decline` is itself legal. A renumbered index is not dispatched.
   */
  get resolutionPaymentPrompt() {
    return readResolutionPayment(this.snapshot);
  }
  answerResolutionPayment(action: GameAction) {
    const published = resolutionPaymentOffers(this.snapshot?.legal.actions ?? []);
    if (![...published.byIndex.values()].includes(action)) return;
    void this.dispatch(action);
  }
  declineResolutionPayment() {
    const decline = resolutionPaymentOffers(this.snapshot?.legal.actions ?? []).decline;
    if (!decline) return;
    void this.dispatch(decline);
  }

  /**
   * CR 115.10a: one published opponent. A seat the wire did not offer is not
   * dispatched. Cancel exists only when published.
   */
  get giftRecipientPrompt() {
    return readGiftRecipient(this.snapshot);
  }
  answerGiftRecipient(action: GameAction) {
    const published = giftRecipientOffers(this.snapshot?.legal.actions ?? []);
    if (![...published.byOpponent.values()].includes(action)) return;
    void this.dispatch(action);
  }
  cancelGiftRecipient() {
    const cancel = giftRecipientOffers(this.snapshot?.legal.actions ?? []).cancel;
    if (!cancel) return;
    void this.dispatch(cancel);
  }

  /**
   * CR 608.2d: the published boolean. A side the wire did not offer is not
   * dispatched, and a missing position is not rewritten into the top.
   */
  get topOrBottomPrompt() {
    return readTopOrBottom(this.snapshot);
  }
  answerTopOrBottom(action: GameAction) {
    const published = topOrBottomOffers(this.snapshot?.legal.actions ?? []);
    if (action !== published.top && action !== published.bottom) return;
    void this.dispatch(action);
  }

  /**
   * CR 701.30b: one published opponent. A seat the wire did not offer is not
   * dispatched, and this window has no cancel: the engine publishes none.
   */
  get clashPrompt() {
    return readClash(this.snapshot);
  }
  answerClashOpponent(action: GameAction) {
    const published = clashOffers(this.snapshot?.legal.actions ?? []).byOpponent;
    if (![...published.values()].includes(action)) return;
    void this.dispatch(action);
  }

  /**
   * CR 701.54a / CR 704.5j / CR 310.11: las tres preguntas «elige uno de estos»
   * comparten panel y respuesta. Sólo se despacha una acción que el motor haya
   * publicado: el objeto se envía tal cual, sin reconstruirlo.
   */
  get exactCandidatePrompt() {
    return readExactCandidate(this.snapshot);
  }
  answerExactCandidate(action: GameAction) {
    const offers = exactCandidateOffers(this.snapshot?.legal.actions ?? []);
    const published = [...offers.byObject.values(), ...offers.byLegend.values(), ...offers.byProtector.values()];
    if (!published.includes(action)) return;
    void this.dispatch(action);
  }

  /** CR 701.49a / CR 309.5a: dungeons y habitaciones, con los nombres del cable. */
  get dungeonPrompt() {
    return readDungeon(this.snapshot);
  }
  answerDungeon(action: GameAction) {
    const offers = dungeonOffers(this.snapshot?.legal.actions ?? []);
    const published = [...offers.byDungeon.values(), ...offers.byRoom.values()];
    if (!published.includes(action)) return;
    void this.dispatch(action);
  }

  /**
   * CR 701.4a + CR 701.47a: behold y populate ofrecen una lista de objetos y
   * eligen uno, pero responden distinto (`SelectCards` frente a `ChooseTarget`).
   * El panel recibe la acción ya emparejada con su candidato y aquí sólo se
   * comprueba que sea una de las publicadas para ESTA ventana.
   */
  get pickOnePrompt() {
    return readPickOne(this.snapshot);
  }
  answerPickOne(action: GameAction) {
    if (!pickOneAction(this.snapshot, action)) return;
    void this.dispatch(action);
  }

  /** CR 253.2: el color adicional, de las opciones publicadas. */
  get specializePrompt() {
    return readSpecialize(this.snapshot);
  }
  answerSpecialize(action: GameAction) {
    const published = [...specializeOffers(this.snapshot?.legal.actions ?? []).byColor.values()];
    if (!published.includes(action)) return;
    void this.dispatch(action);
  }

  /** CR 709.5f-g: sólo un par (op, door) que el motor publicó. */
  get roomDoorPrompt() {
    return readRoomDoor(this.snapshot);
  }
  answerRoomDoor(action: GameAction) {
    const published = [...roomDoorOffers(this.snapshot?.legal.actions ?? []).byPair.values()];
    if (!published.includes(action)) return;
    void this.dispatch(action);
  }

  /**
   * CR 701.68a / CR 702.180b / CR 118.12: tres ventanas de «exactamente uno».
   * Sólo se despacha lo que esta ventana publicó; el «no reducir» de harmonize
   * existe únicamente si el motor publicó el `HarmonizeTap` nulo.
   */
  get pickExactlyOnePrompt() {
    return readPickExactlyOne(this.snapshot);
  }
  answerPickExactlyOne(action: GameAction) {
    if (!pickExactlyOneAction(this.snapshot, action)) return;
    void this.dispatch(action);
  }

  /**
   * CR 101.4c + CR 616.1: cuál de las sustituciones simultáneas se hace antes.
   * La respuesta es `SelectCards` con el objeto elegido, y sólo se despacha si es
   * una de las que el motor publicó para esta ventana.
   */
  get replacementOrderPrompt() {
    return readReplacementOrder(this.snapshot);
  }
  answerReplacementOrder(action: GameAction) {
    if (!replacementOrderAction(this.snapshot, action)) return;
    void this.dispatch(action);
  }

  /**
   * CR 608.2d: `EffectZoneChoice`, `HeroEventChoice`,
   * `DrawnThisTurnTopdeckChoice` y `SearchPartitionChoice` publican un
   * conjunto y una **ventana** de tamaños. La ventana viene del cable y aquí
   * solo se compara; el panel no resta cantidades.
   */
  get selectFromListPrompt() {
    return readSelectFromList(this.snapshot);
  }
  selectFromList = $state<ObjectId[]>([]);
  get selectFromListReady() {
    const prompt = this.selectFromListPrompt;
    return prompt ? isSelectFromListReady(prompt, this.selectFromList) : false;
  }
  toggleSelectFromList(id: ObjectId) {
    const prompt = this.selectFromListPrompt;
    if (!prompt || !this.canDecideFor(prompt.player) || this.busy || !prompt.cards.includes(id)) return;
    if (this.selectFromList.includes(id)) {
      this.selectFromList = this.selectFromList.filter((value) => value !== id);
      return;
    }
    // Over the published maximum the click does nothing: the engine would
    // reject the answer, so the block never builds one.
    if (this.selectFromList.length >= prompt.max) return;
    this.selectFromList = [...this.selectFromList, id];
  }
  confirmSelectFromList() {
    const prompt = this.selectFromListPrompt;
    if (!prompt || !this.canDecideFor(prompt.player) || this.busy) return;
    const action = selectFromListAction(prompt, this.selectFromList);
    if (!action) return;
    const s = this.snapshot!;
    this.selectFromList = [];
    void this.dispatch(action, { viewer: s.viewer, revision: s.revision,
      window: s.state.waiting_for.type, game: this.gameGeneration });
  }

  /**
   * CR 701.30c: the same published `ChooseTopOrBottom` boolean as the library
   * position window; the engine's `ClashCardPlacement` arm accepts it.
   */
  get clashPlacementPrompt() {
    return readClashPlacement(this.snapshot);
  }
  answerClashPlacement(action: GameAction) {
    const published = topOrBottomOffers(this.snapshot?.legal.actions ?? []);
    if (action !== published.top && action !== published.bottom) return;
    void this.dispatch(action);
  }

  /**
   * CR 100.2b: the submission the engine published. The counts printed are that
   * action's own lists, not a deck this table builds.
   */
  get sideboardPrompt() {
    return readSideboard(this.snapshot);
  }
  submitSideboard() {
    const submit = sideboardOffers(this.snapshot?.legal.actions ?? []).submit;
    if (!submit) return;
    void this.dispatch(submit);
  }

  /** CR 103.1: the published boolean; a side the wire did not offer is not sent. */
  get playDrawPrompt() {
    return readPlayDraw(this.snapshot);
  }
  answerPlayDraw(action: GameAction) {
    const published = playDrawOffers(this.snapshot?.legal.actions ?? []);
    if (action !== published.play && action !== published.draw) return;
    void this.dispatch(action);
  }

  /**
   * CR 608.2d: the order is the answer. The pile starts as the published one and
   * only ever holds those ids, in some order; a card the wire did not publish
   * cannot be added because `moveBottomOrder` refuses it.
   */
  get bottomOrderPrompt() {
    return readBottomOrder(this.snapshot);
  }
  bottomOrder = $state<ObjectId[]>([]);
  /** Identifies the pause the working order belongs to. */
  bottomOrderKey = $state('');
  bottomOrderKeyFor(prompt: BottomOrderPrompt): string {
    return `${prompt.kind}:${prompt.player}:${prompt.sourceId ?? 0}:${prompt.cards.join(',')}`;
  }
  /**
   * Seeds the working order for a new pause. It is an `$effect` writer, never a
   * reader: a `$derived` that assigned here would be a state mutation during
   * derivation, which Svelte 5 rejects (`state_unsafe_mutation`).
   */
  seedBottomOrder(prompt: BottomOrderPrompt) {
    const key = this.bottomOrderKeyFor(prompt);
    if (key === this.bottomOrderKey) return;
    this.bottomOrderKey = key;
    this.bottomOrder = bottomOrderPile(prompt);
  }
  /**
   * Read-only: the working order while it still is a permutation of the
   * published pile, and the published pile itself otherwise. Nothing here writes
   * state, so it is safe inside a `$derived`.
   */
  bottomOrderFor(prompt: BottomOrderPrompt): ObjectId[] {
    if (this.bottomOrderKeyFor(prompt) !== this.bottomOrderKey) return bottomOrderPile(prompt);
    return isBottomOrderPermutation(prompt, this.bottomOrder) ? this.bottomOrder : bottomOrderPile(prompt);
  }
  /** `+1` moves the card later (towards the bottom); `-1` moves it earlier. */
  moveBottomOrder(id: ObjectId, delta: -1 | 1) {
    const prompt = this.bottomOrderPrompt;
    if (!prompt) return;
    const current = this.bottomOrderFor(prompt);
    const from = current.indexOf(id);
    if (from === -1) return;
    const to = from + delta;
    if (to < 0 || to >= current.length) return;
    const next = [...current];
    next.splice(from, 1);
    next.splice(to, 0, id);
    this.bottomOrder = next;
  }
  submitBottomOrder() {
    const prompt = this.bottomOrderPrompt;
    if (!prompt) return;
    const action = bottomOrderAction(prompt, this.bottomOrderFor(prompt));
    if (!action) return;
    void this.dispatch(action);
  }

  /** CR 115.7: repointing a spell (or ability) that is already on the stack. */
  get retargetPrompt() {
    return readRetarget(this.snapshot);
  }
  /** Position → replacement; a position absent from the map keeps its target. */
  retargetPick = $state<Record<number, TargetRef>>({});
  retargetPicked(index: number): TargetRef | undefined {
    return this.retargetPick[index];
  }
  /**
   * Only what that position admits is selectable — the per-position pool is the
   * engine's own admission set, so the UI cannot offer a target it would reject.
   */
  retargetCandidates(index: number): TargetRef[] {
    const prompt = this.retargetPrompt;
    if (!prompt) return [];
    const pool = prompt.pools[index] ?? prompt.union;
    const declared = prompt.current[index];
    // The declared target is its own alternative only where the announced object
    // is gone: naming that id elects the object that came back (CR 400.7).
    if (!declared || prompt.keepDistinct[index]) return pool;
    return pool.filter((ref) => splitKey(ref) !== splitKey(declared));
  }
  setRetarget(index: number, target: TargetRef | null) {
    const prompt = this.retargetPrompt;
    if (!prompt) return;
    if (!target) {
      const next = { ...this.retargetPick };
      delete next[index];
      this.retargetPick = next;
      return;
    }
    if (!this.retargetCandidates(index).some((ref) => splitKey(ref) === splitKey(target))) return;
    // "Change the target" names one new target: there is nothing else to keep.
    this.retargetPick = prompt.scope === 'single' ? { [index]: target } : { ...this.retargetPick, [index]: target };
  }
  /** One entry per position, in the prompt's order; `null` is the engine's keep. */
  get retargetSelections(): (TargetRef | null)[] {
    const prompt = this.retargetPrompt;
    if (!prompt) return [];
    return prompt.current.map((_, index) => this.retargetPick[index] ?? null);
  }
  get retargetReady(): boolean {
    const prompt = this.retargetPrompt;
    if (!prompt) return false;
    return prompt.scope === 'single' ? Object.keys(this.retargetPick).length === 1 : true;
  }
  get retargetChanged(): number {
    return Object.keys(this.retargetPick).length;
  }
  confirmRetarget() {
    if (!this.retargetReady) return;
    const newTargets = this.retargetSelections;
    this.retargetPick = {};
    void this.dispatch(retargetAction(newTargets));
  }

  /** CR 608.2c + CR 115.10a: a set of permanents (or a damage recipient). */
  get chooseObjectsPrompt() {
    return readChooseObjects(this.snapshot);
  }
  /** Picks by `targetKey`, in the order they were made. */
  choosePick = $state<string[]>([]);
  chooseIsPicked(target: TargetRef): boolean {
    return this.choosePick.includes(splitKey(target));
  }
  get chooseSelected(): TargetRef[] {
    const prompt = this.chooseObjectsPrompt;
    if (!prompt) return [];
    return this.choosePick
      .map((key) => prompt.eligible.find((target) => splitKey(target) === key))
      .filter((target): target is TargetRef => !!target);
  }
  toggleChooseObject(target: TargetRef) {
    const prompt = this.chooseObjectsPrompt;
    if (!prompt) return;
    const key = splitKey(target);
    if (this.choosePick.includes(key)) {
      this.choosePick = this.choosePick.filter((entry) => entry !== key);
      return;
    }
    // The ceiling is the engine's: never hold more than it will accept.
    if (this.choosePick.length >= prompt.max) return;
    if (!prompt.eligible.some((entry) => splitKey(entry) === key)) return;
    this.choosePick = [...this.choosePick, key];
  }
  get chooseReady(): boolean {
    const prompt = this.chooseObjectsPrompt;
    if (!prompt) return false;
    return this.choosePick.length >= prompt.min && this.choosePick.length <= prompt.max;
  }
  confirmChooseObjects() {
    if (!this.chooseReady) return;
    const targets = this.chooseSelected;
    this.choosePick = [];
    void this.dispatch(chooseObjectsAction(targets));
  }

  /** CR 701.34a: any number of the objects that already have a counter. */
  get proliferatePrompt() {
    return readProliferate(this.snapshot);
  }
  proliferatePick = $state<string[]>([]);
  proliferateIsPicked(target: TargetRef): boolean {
    return this.proliferatePick.includes(splitKey(target));
  }
  get proliferateSelected(): TargetRef[] {
    const prompt = this.proliferatePrompt;
    if (!prompt) return [];
    return this.proliferatePick
      .map((key) => prompt.eligible.find((target) => splitKey(target) === key))
      .filter((target): target is TargetRef => !!target);
  }
  toggleProliferate(target: TargetRef) {
    const prompt = this.proliferatePrompt;
    if (!prompt) return;
    const key = splitKey(target);
    if (this.proliferatePick.includes(key)) {
      this.proliferatePick = this.proliferatePick.filter((entry) => entry !== key);
      return;
    }
    if (!prompt.eligible.some((entry) => splitKey(entry) === key)) return;
    this.proliferatePick = [...this.proliferatePick, key];
  }
  confirmProliferate() {
    const prompt = this.proliferatePrompt;
    if (!prompt) return;
    const targets = this.proliferateSelected;
    this.proliferatePick = [];
    void this.dispatch(selectTargetsAction(targets));
  }

  /** CR 701.56a: the same list twice — first which to remove from, then which to add to. */
  get timeTravelPrompt() {
    return readTimeTravel(this.snapshot);
  }
  timeTravelPick = $state<string[]>([]);
  timeTravelIsPicked(target: TargetRef): boolean {
    return this.timeTravelPick.includes(splitKey(target));
  }
  get timeTravelSelected(): TargetRef[] {
    const prompt = this.timeTravelPrompt;
    if (!prompt) return [];
    return this.timeTravelPick
      .map((key) => prompt.eligible.find((target) => splitKey(target) === key))
      .filter((target): target is TargetRef => !!target);
  }
  toggleTimeTravel(target: TargetRef) {
    const prompt = this.timeTravelPrompt;
    if (!prompt) return;
    const key = splitKey(target);
    if (this.timeTravelPick.includes(key)) {
      this.timeTravelPick = this.timeTravelPick.filter((entry) => entry !== key);
      return;
    }
    if (!prompt.eligible.some((entry) => splitKey(entry) === key)) return;
    this.timeTravelPick = [...this.timeTravelPick, key];
  }
  confirmTimeTravel() {
    const prompt = this.timeTravelPrompt;
    if (!prompt) return;
    const targets = this.timeTravelSelected;
    // The next phase (or priority) arrives with the new snapshot, which clears the picks.
    this.timeTravelPick = [];
    void this.dispatch(selectTargetsAction(targets));
  }

  /** CR 101.4: one permanent per type category kept, the rest sacrificed. */
  get categoryPrompt() {
    return readCategory(this.snapshot);
  }
  /** Category index → the permanent kept for it; absent means "nothing to keep". */
  categoryPick = $state<Record<number, ObjectId>>({});
  categoryPicked(index: number): ObjectId | undefined {
    return this.categoryPick[index];
  }
  setCategoryPick(index: number, id: ObjectId | null) {
    const prompt = this.categoryPrompt;
    if (!prompt) return;
    const next = { ...this.categoryPick };
    if (id === null) {
      delete next[index];
      this.categoryPick = next;
      return;
    }
    // Each slot admits exactly what its own category published, and one pick.
    if (!prompt.categories[index]?.eligible.includes(id)) return;
    this.categoryPick = { ...next, [index]: id };
  }
  /** One slot per category, in the prompt's order; `null` where it offered none. */
  get categoryChoices(): (ObjectId | null)[] {
    const prompt = this.categoryPrompt;
    if (!prompt) return [];
    return prompt.categories.map((_, index) => this.categoryPick[index] ?? null);
  }
  /** Distinct permanents kept: two categories can name the same artifact creature. */
  get categoryKeptCount(): number {
    return new Set(Object.values(this.categoryPick)).size;
  }
  get categoryReady(): boolean {
    const prompt = this.categoryPrompt;
    if (!prompt) return false;
    return prompt.categories.every(({ eligible }, index) => !eligible.length || this.categoryPick[index] !== undefined);
  }
  confirmCategory() {
    if (!this.categoryReady) return;
    const choices = this.categoryChoices;
    this.categoryPick = {};
    void this.dispatch(categoryAction(choices));
  }

  /** CR 707.2: an ordered pick — the first is copied, the second scales the copy. */
  get copyChosenPrompt() {
    return readCopyChosen(this.snapshot);
  }
  /** Object ids in the order the player picked them; order is the rule. */
  copyChosenPick = $state<ObjectId[]>([]);
  copyChosenRank(id: ObjectId): number {
    return this.copyChosenPick.indexOf(id);
  }
  toggleCopyChosen(id: ObjectId) {
    const prompt = this.copyChosenPrompt;
    if (!prompt) return;
    if (this.copyChosenPick.includes(id)) {
      // Removing an earlier pick re-ranks the ones after it, which is the point.
      this.copyChosenPick = this.copyChosenPick.filter((entry) => entry !== id);
      return;
    }
    if (this.copyChosenPick.length >= prompt.max) return;
    if (!prompt.eligible.includes(id)) return;
    this.copyChosenPick = [...this.copyChosenPick, id];
  }
  get copyChosenReady(): boolean {
    const prompt = this.copyChosenPrompt;
    if (!prompt) return false;
    return this.copyChosenPick.length >= prompt.min && this.copyChosenPick.length <= prompt.max;
  }
  confirmCopyChosen() {
    if (!this.copyChosenReady) return;
    const ids = this.copyChosenPick;
    this.copyChosenPick = [];
    void this.dispatch(copyChosenAction(ids));
  }

  /** Candidates and selections for direct battlefield choices. The prompt,
   * count/power rules and draft remain authoritative in the existing session
   * methods; cards and the accessible fallback both use this same projection. */
  get boardChoice() {
    const view = boardChoiceView(this.snapshot);
    if (!view) return null;
    const selected = view.kind === 'keep-exact' ? this.keepExactPick
      : view.kind === 'keep-power' ? this.keepPowerPick : this.selectFromList;
    return { ...view, selected };
  }
  toggleBoardChoice(id: ObjectId) {
    const choice = this.boardChoice;
    if (!choice || this.busy || !choice.eligible.includes(id)) return;
    if (choice.kind === 'keep-exact') this.toggleKeepExact(id);
    else if (choice.kind === 'keep-power') this.toggleKeepPower(id);
    else if (choice.selection.type === 'count' && choice.selection.immediate) {
      const prompt = this.selectFromListPrompt;
      const action = prompt && selectFromListAction(prompt, [id]);
      const s = this.snapshot;
      if (action && s) void this.dispatch(action, { viewer: s.viewer, revision: s.revision,
        window: s.state.waiting_for.type, game: this.gameGeneration });
    } else this.toggleSelectFromList(id);
  }

  /** CR 107.1c: keep a subset whose combined power fits the cap. */
  get keepPowerPrompt() {
    return readKeepPower(this.snapshot);
  }
  /** CR 208.3: the power the engine publishes for that creature, if it does. */
  powerOf(id: ObjectId): number | undefined {
    const value = (this.snapshot?.state.objects[String(id)] as { power?: unknown } | undefined)?.power;
    return typeof value === 'number' ? value : undefined;
  }
  keepPowerPick = $state<ObjectId[]>([]);
  keepPowerIsPicked(id: ObjectId): boolean {
    return this.keepPowerPick.includes(id);
  }
  /** Sum of the picked powers; `null` when any of them is unpublished. */
  get keepPowerTotal(): number | null {
    let total = 0;
    for (const id of this.keepPowerPick) {
      const power = this.powerOf(id);
      if (power === undefined) return null;
      total += power;
    }
    return total;
  }
  /** True when that creature still fits under the cap (CR 208.3). */
  keepPowerFits(id: ObjectId): boolean {
    const prompt = this.keepPowerPrompt;
    if (!prompt) return false;
    const total = this.keepPowerTotal;
    const power = this.powerOf(id);
    // Without a published power the screen cannot promise it fits; it lets the
    // engine be the one to refuse.
    if (total === null || power === undefined) return true;
    return total + power <= prompt.cap;
  }
  toggleKeepPower(id: ObjectId) {
    const prompt = this.keepPowerPrompt;
    if (!prompt || !this.canDecideFor(prompt.player) || this.busy) return;
    if (this.keepPowerPick.includes(id)) {
      this.keepPowerPick = this.keepPowerPick.filter((entry) => entry !== id);
      return;
    }
    if (!prompt.eligible.includes(id) || !this.keepPowerFits(id)) return;
    this.keepPowerPick = [...this.keepPowerPick, id];
  }
  /** Zero is a legal answer, and it sacrifices everything: nothing blocks here. */
  confirmKeepPower() {
    const prompt = this.keepPowerPrompt;
    if (!prompt || !this.canDecideFor(prompt.player) || this.busy) return;
    const kept = this.keepPowerPick;
    this.keepPowerPick = [];
    void this.dispatch(keepPowerAction(kept));
  }

  /** CR 101.4 + CR 609.3: the engine's [minimum, maximum] keeper window. */
  get keepExactPrompt() {
    return readKeepExact(this.snapshot);
  }
  keepExactPick = $state<ObjectId[]>([]);
  keepExactIsPicked(id: ObjectId): boolean {
    return this.keepExactPick.includes(id);
  }
  /** v0.133.0: how many are still owed to reach the FLOOR ("up to" owes none). */
  get keepExactRemaining(): number {
    const prompt = this.keepExactPrompt;
    return prompt ? Math.max(0, prompt.minimumCount - this.keepExactPick.length) : 0;
  }
  toggleKeepExact(id: ObjectId) {
    const prompt = this.keepExactPrompt;
    if (!prompt || !this.canDecideFor(prompt.player) || this.busy) return;
    if (this.keepExactPick.includes(id)) {
      this.keepExactPick = this.keepExactPick.filter((entry) => entry !== id);
      return;
    }
    // The ceiling is the engine's own number; it is not derived from the pool.
    if (this.keepExactPick.length >= prompt.requiredCount) return;
    if (!prompt.eligible.includes(id)) return;
    this.keepExactPick = [...this.keepExactPick, id];
  }
  get keepExactReady(): boolean {
    const prompt = this.keepExactPrompt;
    if (!prompt) return false;
    const picked = this.keepExactPick.length;
    // An absent floor collapses to the exact keeper; `Some(0)` makes an empty
    // selection legal. The engine still owns the final legality decision.
    return picked >= prompt.minimumCount && picked <= prompt.requiredCount;
  }
  confirmKeepExact() {
    if (!this.keepExactReady || !this.canDecideFor(this.keepExactPrompt?.player) || this.busy) return;
    const kept = this.keepExactPick;
    this.keepExactPick = [];
    void this.dispatch(keepExactAction(kept));
  }

  /** CR 601.2d / CR 608.2d: how much of an amount each recipient gets. */
  get distributePrompt() {
    return readDistribute(this.snapshot);
  }
  /** Portions by `TargetRef` key; a recipient absent from the map gets zero. */
  splitAmount = $state<Record<string, number>>({});
  get splitEntries(): [TargetRef, number][] {
    const prompt = this.distributePrompt;
    if (!prompt) return [];
    return prompt.targets
      .filter((target) => (this.splitAmount[splitKey(target)] ?? 0) > 0)
      .map((target) => [target, this.splitAmount[splitKey(target)] ?? 0]);
  }
  get splitTotal(): number {
    return this.splitEntries.reduce((sum, [, amount]) => sum + amount, 0);
  }
  setSplit(target: TargetRef, amount: number) {
    const prompt = this.distributePrompt;
    if (!prompt) return;
    // The window is the engine's: never below zero, never above what is left —
    // the validator requires the portions to sum to exactly `total`.
    const clamped = Math.max(0, Math.min(Math.trunc(amount), prompt.total));
    this.splitAmount = { ...this.splitAmount, [splitKey(target)]: clamped };
  }
  get splitReady(): boolean {
    const prompt = this.distributePrompt;
    if (!prompt) return false;
    if (prompt.unit === 'even') return evenSplit(prompt.total, prompt.targets.length) !== null;
    if (this.splitTotal !== prompt.total) return false;
    // CR 601.2d: an announce-time division names every target with at least one.
    if (prompt.scope === 'announced') {
      return prompt.targets.every((target) => (this.splitAmount[splitKey(target)] ?? 0) >= 1);
    }
    return true;
  }
  confirmSplit() {
    const prompt = this.distributePrompt;
    if (!prompt || !this.splitReady) return;
    const entries: [TargetRef, number][] =
      prompt.unit === 'even'
        ? (evenSplit(prompt.total, prompt.targets.length) ?? []).map((amount, index) => [prompt.targets[index], amount])
        : this.splitEntries;
    this.splitAmount = {};
    void this.dispatch(distributeAction(entries));
  }

  /** CR 601.2c: the set of targets a multi-target spell or ability asks for. */
  get multiTargetPrompt() {
    return readMultiTarget(this.snapshot);
  }
  multiPick = $state<ObjectId[]>([]);
  toggleMultiPick(id: ObjectId) {
    const prompt = this.multiTargetPrompt;
    const picked = this.multiPick;
    if (!prompt) return;
    if (picked.includes(id)) {
      this.multiPick = picked.filter((card) => card !== id);
      return;
    }
    // CR 601.2c: the window is the engine's; above it the extra target is not a
    // choice the engine would take, so the row stops accepting one.
    if (picked.length >= prompt.max) return;
    this.multiPick = [...picked, id];
  }
  get multiReady(): boolean {
    const prompt = this.multiTargetPrompt;
    if (!prompt) return false;
    return this.multiPick.length >= prompt.min && this.multiPick.length <= prompt.max;
  }
  confirmMultiPick() {
    if (!this.multiReady) return;
    const ids = this.multiPick;
    this.multiPick = [];
    void this.dispatch(multiTargetAction(ids));
  }

  /** CR 702.184a: which single creature pays the station cost. */
  get stationPrompt() {
    return readStation(this.snapshot);
  }
  stationTo(creatureId: ObjectId) {
    const prompt = this.stationPrompt;
    if (!prompt) return;
    void this.dispatch(stationAction(prompt.spacecraftId, creatureId));
  }

  /** CR 702.6a: which permanent the equipment attaches to. */
  get equipPrompt() {
    return readEquip(this.snapshot);
  }
  equipTo(targetId: ObjectId) {
    const prompt = this.equipPrompt;
    if (!prompt) return;
    void this.dispatch(equipAction(prompt.equipmentId, targetId));
  }

  /** CR 701.22a / CR 701.25a: look at the top N and keep any of it on top. */
  get scryPrompt() {
    return readScry(this.snapshot);
  }
  /** The keep-on-top cards, in the order they will sit on the library. */
  scryKeep = $state<ObjectId[]>([]);
  toggleScryKeep(id: ObjectId) {
    const kept = this.scryKeep;
    this.scryKeep = kept.includes(id) ? kept.filter((card) => card !== id) : [...kept, id];
  }
  /** Order matters: the first kept card ends up on the very top. */
  moveScryKeep(id: ObjectId, direction: -1 | 1) {
    const kept = [...this.scryKeep];
    const at = kept.indexOf(id);
    const to = at + direction;
    if (at < 0 || to < 0 || to >= kept.length) return;
    [kept[at], kept[to]] = [kept[to]!, kept[at]!];
    this.scryKeep = kept;
  }
  confirmScry() {
    const cards = this.scryKeep;
    this.scryKeep = [];
    void this.dispatch(scryAction(cards));
  }

  /** CR 103.1: the roll winner names who takes the first turn. */
  get startingPlayerPrompt() {
    return readStartingPlayer(this.snapshot);
  }
  startWith(player: number) {
    void this.dispatch(chooseStartingPlayer(player));
  }

  /** CR 702.21b: which permanents pay the ward cost. */
  get wardSacrificePrompt() {
    return readWardSacrifice(this.snapshot);
  }
  payWard(cards: ObjectId[]) {
    void this.dispatch(wardSacrificeAction(cards));
  }

  /** CR 702.104a: an opponent decides whether the tribute is paid. */
  get tributePrompt() {
    return readTribute(this.snapshot);
  }
  decideTribute(pay: boolean) {
    void this.dispatch(decideTribute(pay));
  }

  /** CR 118.12a: which sub-cost of a disjunctive unless-cost to pay. */
  get unlessBranchPrompt() {
    return readUnlessBranch(this.snapshot);
  }
  /** Position in `costs`; the engine identifies a branch by index, not by shape. */
  branchPick = $state<number | null>(null);
  pickBranch(index: number) {
    this.branchPick = this.branchPick === index ? null : index;
  }
  confirmBranch() {
    const index = this.branchPick;
    if (index === null || !this.unlessBranchPrompt) return;
    this.branchPick = null;
    void this.dispatch(chooseUnlessCostBranch(index));
  }
  declineBranch() {
    this.branchPick = null;
    void this.dispatch(chooseUnlessCostBranch(null));
  }

  /** Alchemy batch entry: which of the stamped creatures receives the token. */
  get tokenHostPrompt() {
    return readTokenHost(this.snapshot);
  }
  /** Index into `hosts`, because a `TargetRef` is an object, not a key. */
  hostPick = $state<number | null>(null);
  toggleHost(index: number) {
    if (!this.tokenHostPrompt) return;
    this.hostPick = this.hostPick === index ? null : index;
  }
  get hostReady() {
    const prompt = this.tokenHostPrompt;
    return prompt !== null && this.hostPick !== null && prompt.hosts[this.hostPick] !== undefined;
  }
  confirmHost() {
    const prompt = this.tokenHostPrompt;
    const index = this.hostPick;
    if (!prompt || index === null) return;
    const host = prompt.hosts[index];
    if (!host) return;
    this.hostPick = null;
    void this.dispatch(chooseTokenHost(host));
  }

  /** CR 702.95a: which creature becomes the soulbond partner, or none. */
  get pairPrompt() {
    return readPairPrompt(this.snapshot);
  }
  pairPick = $state<ObjectId | null>(null);
  get pairReady() {
    const prompt = this.pairPrompt;
    return prompt !== null && prompt.choices.includes(this.pairPick ?? -1);
  }
  togglePair(id: ObjectId) {
    if (!this.pairPrompt) return;
    this.pairPick = this.pairPick === id ? null : id;
  }
  confirmPair() {
    if (!this.pairReady) return;
    const partner = this.pairPick;
    this.pairPick = null;
    void this.dispatch(choosePair(partner));
  }
  /** CR 608.2d: the pairing is optional, so declining is an answer. */
  declinePair() {
    if (!this.pairPrompt) return;
    this.pairPick = null;
    void this.dispatch(choosePair(null));
  }

  /** CR 118.12: pay the unless-cost, or let the effect happen. */
  get unlessPrompt() {
    return readUnless(this.snapshot);
  }
  decideUnless(pay: boolean) {
    if (!this.unlessPrompt) return;
    void this.dispatch(payUnlessCost(pay));
  }

  /** CR 701.20a: which card (or cards) the player shows, or none. */
  get revealPrompt() {
    return readRevealPrompt(this.snapshot);
  }
  /** The marked cards. One pick reads as a single id; "any number" reads as a set. */
  revealPick = $state<ObjectId | null>(null);
  revealPicks = $state<ObjectId[]>([]);
  get revealMax() {
    const prompt = this.revealPrompt;
    if (!prompt) return 0;
    return prompt.cardinality.kind === 'any' ? prompt.cards.length : prompt.cardinality.count;
  }
  get revealChosen(): ObjectId[] {
    const prompt = this.revealPrompt;
    if (!prompt) return [];
    if (prompt.cardinality.kind === 'any') return this.revealPicks;
    return this.revealPick === null ? [] : [this.revealPick];
  }
  get revealReady() {
    const prompt = this.revealPrompt;
    if (!prompt) return false;
    const chosen = this.revealChosen;
    // CR 107.1c: "any number" admits zero, so it is ready as soon as it is offered.
    if (prompt.cardinality.kind === 'any') return chosen.every((id) => prompt.cards.includes(id));
    return chosen.length === prompt.cardinality.count && chosen.every((id) => prompt.cards.includes(id));
  }
  toggleReveal(id: ObjectId) {
    const prompt = this.revealPrompt;
    if (!prompt) return;
    if (prompt.cardinality.kind === 'exactly' && prompt.cardinality.count === 1) {
      // One card: marking another replaces the first instead of adding to it.
      this.revealPick = this.revealPick === id ? null : id;
      return;
    }
    const marked = this.revealPicks.includes(id)
      ? this.revealPicks.filter((entry) => entry !== id)
      : this.revealPicks.length >= this.revealMax ? this.revealPicks : [...this.revealPicks, id];
    this.revealPicks = marked;
  }
  confirmReveal() {
    if (!this.revealReady) return;
    const chosen = this.revealChosen;
    this.revealPick = null;
    this.revealPicks = [];
    void this.dispatch(revealCardsAction(chosen));
  }
  /** CR 701.20a: revealing nothing — only when the engine offered the decline. */
  declineReveal() {
    const prompt = this.revealPrompt;
    if (!prompt?.optional) return;
    this.revealPick = null;
    this.revealPicks = [];
    void this.dispatch(revealAction(null));
  }

  /** CR 608.2d: an optional instruction the controller may decline. */
  get optionalEffectPrompt() {
    return readOptionalEffect(this.snapshot);
  }
  /** CR 603.5: the "do not ask again" boxes, reset with every new prompt. */
  optionalRemember = $state(false);
  optionalSameCard = $state(false);
  decideOptional(accept: boolean) {
    const prompt = this.optionalEffectPrompt;
    if (!prompt) return;
    // Read both boxes before clearing them: the dispatch below is what sends them.
    const remembered = prompt.rememberable && this.optionalRemember;
    const sameCard = prompt.sameCardAvailable && this.optionalSameCard;
    this.optionalRemember = false;
    this.optionalSameCard = false;
    void this.dispatch(remembered
      ? rememberOptionalEffect(accept, sameCard)
      : decideOptionalEffect(accept));
  }

  /** CR 701.20e: cards looked at, of which the player keeps some. */
  get digPrompt() {
    return readDigPrompt(this.snapshot);
  }
  dug = $state<ObjectId[]>([]);
  get digReady() {
    const prompt = this.digPrompt;
    return prompt ? isDigReady(prompt, this.dug) : false;
  }
  toggleDig(id: ObjectId) {
    const prompt = this.digPrompt;
    if (!prompt) return;
    const next = togglePick(prompt.selectable, this.dug, id, prompt.count);
    if (next !== this.dug) this.dug = next;
  }
  confirmDig() {
    if (!this.digPrompt || !this.digReady) return;
    const cards = [...this.dug];
    this.dug = [];
    void this.dispatch(selectCardsAction(cards));
  }

  /** CR 701.23: a search whose searcher must pick from the offered cards. */
  get searchPrompt() {
    return readSearchPrompt(this.snapshot);
  }
  /** The cards marked for the search. Cleared whenever the position moves on. */
  searched = $state<ObjectId[]>([]);
  get searchReady() {
    const prompt = this.searchPrompt;
    return prompt ? isSearchReady(prompt, this.searched) : false;
  }
  toggleSearch(id: ObjectId) {
    const prompt = this.searchPrompt;
    if (!prompt) return;
    const next = togglePick(prompt.cards, this.searched, id, prompt.count);
    if (next !== this.searched) this.searched = next;
  }
  confirmSearch() {
    if (!this.searchPrompt || !this.searchReady) return;
    const cards = [...this.searched];
    this.searched = [];
    void this.dispatch(selectCardsAction(cards));
  }

  /** CR 700.2: the modal spell or ability waiting for its modes. */
  get modeChoicePrompt() {
    return readModeChoice(this.snapshot);
  }
  /**
   * The modes being chosen, keyed to the prompt: two modal spells in a row (or
   * a mode prompt re-entering for the same card) start from an empty choice,
   * never from the previous spell's answer.
   */
  private modeEntry = $state<{ key: string; selected: number[] } | null>(null);
  private get modeKey() {
    const prompt = this.modeChoicePrompt;
    if (!prompt) return '';
    const revision = this.snapshot?.revision ?? 0;
    return `${revision}:${prompt.kind}:${prompt.objectId ?? ''}:${prompt.descriptions.length}`;
  }
  get modes() {
    if (!this.modeChoicePrompt) return [];
    return this.modeEntry?.key === this.modeKey ? this.modeEntry.selected : [];
  }
  get modesReady() {
    const prompt = this.modeChoicePrompt;
    return prompt ? modeConfirmable(prompt, this.modes) : false;
  }
  toggleMode(index: number) {
    const prompt = this.modeChoicePrompt;
    if (!prompt) return;
    // A one-of-one modal answers with the click itself, exactly like Phase's
    // single candidate; the row never waits for a confirmation.
    if (modeSingleChoice(prompt)) {
      void this.dispatch(modeSelectAction([index]));
      return;
    }
    const next = modeToggle(prompt, this.modes, index);
    if (next !== this.modes) this.modeEntry = { key: this.modeKey, selected: next };
  }
  clearModes() {
    if (this.modeChoicePrompt) this.modeEntry = { key: this.modeKey, selected: [] };
  }
  confirmModes() {
    const prompt = this.modeChoicePrompt;
    if (!prompt || !this.modesReady) return;
    const indices = [...this.modes];
    this.modeEntry = null;
    void this.dispatch(modeSelectAction(indices));
  }

  /** CR 603.3b: the player whose simultaneous triggers need an order. */
  get triggerOrderPrompt() {
    return readTriggerOrder(this.snapshot);
  }
  /**
   * The permutation being built, keyed to the prompt it belongs to: successive
   * CR 603.3b groups can have the same size, so a new prompt must start from
   * the engine's own order instead of inheriting the previous arrangement.
   */
  private orderEntry = $state<{ key: string; order: number[] } | null>(null);
  private get orderKey() {
    const prompt = this.triggerOrderPrompt;
    if (!prompt) return '';
    const revision = this.snapshot?.revision ?? 0;
    const ids = prompt.triggers.map((trigger) => trigger.sourceId).join(',');
    return `${revision}:${ids}`;
  }
  get triggerOrder() {
    const prompt = this.triggerOrderPrompt;
    if (!prompt) return [];
    return this.orderEntry?.key === this.orderKey ? this.orderEntry.order : defaultOrder(prompt.triggers.length);
  }
  moveTrigger(from: number, to: number) {
    const prompt = this.triggerOrderPrompt;
    if (!prompt) return;
    const next = moveInOrder(this.triggerOrder, from, to);
    if (next !== this.triggerOrder) this.orderEntry = { key: this.orderKey, order: next };
  }
  confirmTriggerOrder() {
    const prompt = this.triggerOrderPrompt;
    if (!prompt) return;
    void this.dispatch(orderTriggersAction(this.triggerOrder));
  }

  /** CR 107.3a: the value of X the caster is announcing, as Phase published it. */
  get chooseXPrompt() {
    return readXPrompt(this.snapshot);
  }
  /**
   * The typed entry, keyed to the prompt it belongs to. A successor prompt —
   * another spell, a narrower window — starts from the engine's minimum again
   * instead of inheriting a value chosen for someone else's X.
   */
  private xEntry = $state<{ key: string; raw: string } | null>(null);
  private get xKey() {
    const prompt = this.chooseXPrompt;
    if (!prompt) return '';
    const revision = this.snapshot?.revision ?? 0;
    return `${revision}:${prompt.objectId ?? ''}:${prompt.min}:${prompt.max}`;
  }
  get xRaw() {
    const prompt = this.chooseXPrompt;
    if (!prompt) return '0';
    return this.xEntry?.key === this.xKey ? this.xEntry.raw : String(defaultX(prompt));
  }
  setXRaw(raw: string) {
    const prompt = this.chooseXPrompt;
    if (prompt) this.xEntry = { key: this.xKey, raw };
  }
  /**
   * Steppers RECOVER an out-of-range entry towards the window; they never
   * clamp a submission. They step from the digits the player typed, so a
   * refused 99 does not throw away readable input.
   */
  stepX(delta: number) {
    const prompt = this.chooseXPrompt;
    if (!prompt) return;
    const digits = /^\d+$/.test(this.xRaw) ? Number(this.xRaw) : defaultX(prompt);
    this.setXRaw(String(Math.min(Math.max(digits + delta, prompt.min), prompt.max)));
  }
  /** The announced value, or `null` while the entry is not one Phase would take. */
  get xValue() {
    const prompt = this.chooseXPrompt;
    return prompt ? parseX(this.xRaw, prompt.min, prompt.max) : null;
  }
  confirmX() {
    const value = this.xValue;
    if (value === null) return;
    void this.dispatch(chooseXAction(value));
  }
  cancelCast() {
    void this.dispatch(cancelCastAction());
  }

  /**
   * CR 107.1c + CR 118.1: an amount the engine asks for, inside a window the
   * engine owns. The box starts at the engine's minimum and is reset per prompt
   * (`payAmountKey`), because the engine mints consecutive prompts that share a
   * `source_id` and differ only in `player`.
   */
  get payAmountPrompt() {
    return readPayAmountPrompt(this.snapshot);
  }
  private payEntry = $state<{ key: string; raw: string } | null>(null);
  private get payKey() {
    const prompt = this.payAmountPrompt;
    if (!prompt) return '';
    return `${this.snapshot?.revision ?? 0}:${payAmountKey(prompt)}`;
  }
  get payRaw() {
    const prompt = this.payAmountPrompt;
    if (!prompt) return '0';
    return this.payEntry?.key === this.payKey ? this.payEntry.raw : String(prompt.min);
  }
  setPayRaw(raw: string) {
    if (this.payAmountPrompt) this.payEntry = { key: this.payKey, raw };
  }
  /** Steppers recover an out-of-range entry; the submission is never clamped. */
  stepPay(delta: number) {
    const prompt = this.payAmountPrompt;
    if (!prompt) return;
    const digits = /^\d+$/.test(this.payRaw) ? Number(this.payRaw) : prompt.min;
    this.setPayRaw(String(Math.min(Math.max(digits + delta, prompt.min), prompt.max)));
  }
  /** The amount Phase would accept, or `null` while the entry is not one. */
  get payValue() {
    const prompt = this.payAmountPrompt;
    return prompt ? parseAmount(this.payRaw, prompt.min, prompt.max) : null;
  }
  confirmPay() {
    const value = this.payValue;
    if (value === null) return;
    void this.dispatch(submitPayAmount(value));
  }

  private async apply(reply: EngineReply) {
    if (!isSnapshot(reply)) {
      this.error = reply.code === 'stale_action'
        ? 'La partida cambió mientras elegías. La vista se actualizó; vuelve a seleccionar.'
        : reply.code === 'invalid_action' || reply.rejected
          ? 'Phase no acepta esa elección todavía. Revisa objetivos, fuentes de maná o criaturas seleccionadas y vuelve a confirmar.'
          : reply.error;
      return;
    }
    const start = performance.now();
    const game = this.gameGeneration;
    if (this.snapshot && this.snapshot.viewer !== reply.viewer) {
      // Seat-specific controls are private too: do not carry an old viewer's
      // selection, inspector, context menu or attack picker across a handoff.
      // The image cache contains name-based lookups from private zones too.
      clearImageCache();
      this.selected = null;
      this.selectedStackEntryId = null;
      this.inspect = null;
      this.cardMenu = null;
      this.attackPicker = null;
    }
    if (this.snapshot?.revision !== reply.revision) {
      // `selected` es la única selección intermedia de la mesa: si la ventana
      // cambió, o la carta ya no ofrece nada en la nueva, no puede sobrevivir.
      const windowChanged = this.snapshot?.state.waiting_for.type !== reply.state.waiting_for.type;
      if (this.selected !== null && (windowChanged || !canSelectObject(reply, this.selected))) this.selected = null;
      this.attacks = {}; this.blocks = {}; this.combatDraftAnchor = null;
      // La identidad de la ventana anterior no autoriza nada en la nueva.
      this.damageConfirmedIdentity = null;
      this.damageDraftAnchor = null;
      this.choosing = []; this.searched = []; this.dug = []; this.zonePick = []; this.selectFromList = [];
      this.optionalRemember = false; this.optionalSameCard = false; this.payEntry = null; this.revealPick = null; this.revealPicks = []; this.pairPick = null; this.untapSubsetPick = []; this.payCostPick = []; this.phyrexianPick = [];
      this.scryKeep = [];
      this.tapPick = [];
      this.multiPick = [];
      this.splitAmount = {};
      this.movePick = {};
      this.removePick = {};
      this.pilePick = [];
      this.retargetPick = {};
      this.choosePick = [];
      this.proliferatePick = [];
      this.timeTravelPick = [];
      this.categoryPick = {};
      this.copyChosenPick = [];
      this.keepPowerPick = [];
      this.keepExactPick = [];
      this.history = [...summarizeEvents(reply.events ?? [], reply.state.objects, reply.revision, () => ++this.historyId), ...this.history].slice(0, 40);
      for (const raw of reply.events ?? []) {
        const e = raw as { type?: string; data?: { player_id?: number; amount?: number } };
        if (e.type === 'LifeChanged' && e.data?.player_id !== undefined) this.lifeChanges[e.data.player_id] = { amount: e.data.amount ?? 0, revision: reply.revision };
      }
    }
    this.snapshot = reply;
    this.lastMetrics = { ...reply.metrics };
    if (this.selected !== null && !reply.state.objects[String(this.selected)]) this.selected = null;
    // Never hold the interaction lock on presentation frames: a throttled or
    // background tab would leave every control disabled forever.
    this.busy = false;
    await tick();
    if (game !== this.gameGeneration || this.snapshot !== reply) return;
    const commit = performance.now();
    this.lastMetrics = { ...this.lastMetrics, svelte_commit_ms: commit - start };
    // Two frames: the DOM commit happened, then the browser reached the next
    // presentation opportunity. This is a presentation-latency proxy, not a
    // measurement of the GPU's internal paint duration.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (game !== this.gameGeneration || this.snapshot !== reply) return;
      this.lastMetrics = { ...this.lastMetrics, presentation_ms: performance.now() - start };
    }));
    this.maybeAutoPass();
  }
}
export const session = new GameSession();
