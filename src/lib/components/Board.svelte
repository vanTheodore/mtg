<script lang="ts">
  import { onMount } from 'svelte';
  import ArenaSurface from './ArenaSurface.svelte';
  import PhaseStopBar from './PhaseStopBar.svelte';
  import PriorityControl from './PriorityControl.svelte';
  import TurnStatusLine from './TurnStatusLine.svelte';
  import MobilePhaseChip from './MobilePhaseChip.svelte';
  import CardActionMenu from './CardActionMenu.svelte';
  import AttackTargetPicker from './AttackTargetPicker.svelte';
  import Hand from './Hand.svelte';
  import { decisionHandSeat } from '#lib/game/authority.ts';
  import OpponentHand from './OpponentHand.svelte';
  import HandBadge from './HandBadge.svelte';
  import ZonePile from './ZonePile.svelte';
  import Battlefield from './Battlefield.svelte';
  import DecisionPanel from './DecisionPanel.svelte';
  import BoardChoicePrompt from './BoardChoicePrompt.svelte';
  import StackPanel from './StackPanel.svelte';
  import StackCallout from './StackCallout.svelte';
  import { stackRows } from '#lib/game/stackView.ts';
  import { StackCalloutController } from '#lib/ui/stack-callout-controller.svelte.ts';
  import InspectDialog from './InspectDialog.svelte';
  import Settings from './Settings.svelte';
  import TransportRecovery from './TransportRecovery.svelte';
  import PlayerPanel from './PlayerPanel.svelte';
  import BoardOverlay from './BoardOverlay.svelte';
  import HistoryPanel from './HistoryPanel.svelte';
  import DeckBuilder from './DeckBuilder.svelte';
  import HoverPreview from './phase/HoverPreview.svelte';
  import { session } from '#lib/game/session.svelte.ts';
  import { attackTargets } from '#lib/game/interaction.ts';
  import { surfaceModeForWaiting } from '#lib/game/waiting-for-registry.ts';
  import { handleTabletopKeydown, PHASE_SHORTCUTS_LIST } from '#lib/ui/shortcuts.ts';
  import type { CardMeta, GameObject } from '#lib/engine/types.ts';
  import { loadCatalog, loadPack, type Catalog, type CatalogIndex } from '#lib/game/catalog.ts';
  import { mergeCatalogs } from '#lib/game/canonical.ts';
  import { assessDeck, describeAssessment, loadCoverage, type CardAssessment, type CoverageDocument } from '#lib/game/coverage.ts';
  import { toEngineDeck, deckSize, type DeckLine } from '#lib/game/decks.ts';
  import { impressions } from '#lib/game/impressions.svelte.ts';
  import { TUTORIAL_STORAGE_KEY } from '#lib/tutorial/lesson.ts';

  let catalog = $state<Catalog>({});
  let catalogIndex = $state<CatalogIndex | null>(null);
  let metas = $state<Record<string, CardMeta>>({});
  let decks = $state<unknown>(null);
  let loadError = $state<string | null>(null);
  let seed = $state(42);
  let mode = $state<'practice' | 'sparks' | 'standard' | 'custom'>('practice');
  let customLines = $state<DeckLine[]>([]);
  let customName = $state('');
  let unresolved = $state<string[]>([]);
  let uncertified = $state<string[]>([]);
  let catalogConflicts = $state<string[]>([]);
  let limitedCards = $state<CardAssessment[]>([]);
  let allowLimited = $state(false);
  let coverageNotice = $state<string | null>(null);
  let engineLoad = $state<{ requested: number; seats: number[] } | null>(null);
  let lessonDone = $state(false);
  let loadingPacks = $state(false);
  let shortcutsOpen = $state(false);
  let logOpen = $state(false);
  let handDrawerOpen = $state(false);
  let actionRail = $state<HTMLElement | undefined>();
  let stackHost = $state<HTMLElement | undefined>();
  let viewportWidth = $state(0);

  let coverage = $state<Map<string, CoverageDocument | null>>(new Map());
  const coveragePending = new Set<string>();
  const PRACTICE = {
    player: { main_deck: [...Array(18).fill('Plains'), ...Array(22).fill('Savannah Lions')] },
    opponent: { main_deck: [...Array(18).fill('Plains'), ...Array(22).fill('Savannah Lions')] }
  };
  const SPARKS = {
    player: { main_deck: [...Array(24).fill('Mountain'), ...Array(16).fill('Lightning Bolt')] },
    opponent: { main_deck: [...Array(40).fill('Island')] }
  };
  const deckFor = (value: typeof mode) => (value === 'practice' ? PRACTICE : value === 'sparks' ? SPARKS : decks);
  const deckNames = (deck: unknown): string[] => {
    const seats = deck as { player?: { main_deck?: string[] }; opponent?: { main_deck?: string[] } };
    return [...new Set([...(seats.player?.main_deck ?? []), ...(seats.opponent?.main_deck ?? [])])];
  };
  let handoffButton = $state<HTMLButtonElement | undefined>();

  const snapshot = $derived(session.snapshot);
  const stackCallouts = new StackCalloutController();
  const stackCalloutRow = $derived.by(() => {
    const rows = stackRows(snapshot);
    const ability = rows.find(row => row.id === stackCallouts.selection.visible);
    const inspected = rows.find(row => row.id === session.selectedStackEntryId && row.type === 'Spell');
    return ability ? { ...ability, isTop: stackCallouts.state.entries.find(entry => entry.id === ability.id)?.top ?? ability.isTop } : inspected ?? null;
  });
  // Ability bubbles use the board layer on phones too, as in Phase. Preserve
  // the existing compact spell inspection in the rail on narrow screens.
  const floatingCallout = $derived(viewportWidth >= 700 || (!!stackCalloutRow && stackCalloutRow.type !== 'Spell'));
  const objects = $derived(snapshot?.state.objects ?? {});
  const viewer = $derived(snapshot?.viewer ?? 0);
  const opponent = $derived(viewer === 0 ? 1 : 0);
  const player = $derived(snapshot?.state.players[viewer]);
  const rival = $derived(snapshot?.state.players[opponent]);
  const handSeat = $derived(decisionHandSeat(snapshot) ?? viewer);
  const handPlayer = $derived(snapshot?.state.players.find(p => p.id === handSeat));
  const handObjects = $derived((handPlayer?.hand ?? []).map((id) => objects[String(id)]).filter(Boolean) as GameObject[]);
  const rivalHand = $derived((rival?.hand ?? []).map((id) => objects[String(id)]).filter(Boolean) as GameObject[]);
  const battlefieldObjects = $derived((snapshot?.state.battlefield ?? []).map((id) => objects[String(id)]).filter(Boolean) as GameObject[]);
  const needsHandoff = $derived(session.needsHandoff);
  const waitingKind = $derived(snapshot?.state.waiting_for.type);
  const decisionMode = $derived(session.boardChoice ? 'floating-rail' : surfaceModeForWaiting(waitingKind));
  // The terminal result already has its own persistent banner and rematch
  // control. Do not present GameOver as another pending player decision.
  const showDecision = $derived(!needsHandoff && !(waitingKind === 'GameOver' && snapshot?.outcome));
  const arenaColor = $derived(mode === 'sparks' ? 'red' : mode === 'practice' ? 'white' : 'blue');
  const cardWidth = $derived(Math.round(148 * session.cardScale));

  let menuAnchor = $state<DOMRect | null>(null);
  function openMenuFrom(element: HTMLElement) {
    const id = Number(element.getAttribute('data-card-id'));
    if (!Number.isFinite(id)) return;
    menuAnchor = element.getBoundingClientRect();
    session.selected = id;
    session.openCardMenu(id);
  }

  $effect(() => {
    const id = session.selected;
    if (id === null || session.attackPicker !== null || session.cardMenu !== null) return;
    if (session.snapshot?.state.waiting_for.type !== 'DeclareAttackers') return;
    if (attackTargets(session.snapshot, id).length < 2) return;
    const card = document.querySelector<HTMLElement>(`[data-card-id="${id}"]`);
    if (card) session.openAttackPicker(id, card.getBoundingClientRect());
  });

  function cardFromEvent(event: Event): HTMLElement | null {
    const target = event.target as HTMLElement | null;
    return target?.closest?.('[data-card-id]') as HTMLElement | null;
  }

  $effect(() => {
    if (needsHandoff) {
      handDrawerOpen = false;
      handoffButton?.focus();
    }
  });

  onMount(async () => {
    try {
      lessonDone = localStorage.getItem(TUTORIAL_STORAGE_KEY) === '1';
      const [loaded, meta, deckData] = await Promise.all([
        loadCatalog(fetch, [], { corePacksOnly: true }),
        fetch('/data/card-meta.json').then((r) => (r.ok ? r.json() : {})),
        fetch('/data/decks.json').then((r) => (r.ok ? r.json() : Promise.reject(new Error('Falta static/data/decks.json')))),
        impressions.load(fetch)
      ]);
      catalog = loaded.catalog;
      catalogIndex = loaded.index;
      metas = meta as Record<string, CardMeta>;
      decks = deckData;
      const params = new URLSearchParams(location.search);
      const e2eScenario = import.meta.env.DEV ? params.get('e2e-scenario') : null;
      if (e2eScenario) {
        if (!/^[a-z0-9-]+$/.test(e2eScenario)) throw new Error('Identificador de GameScenario inválido.');
        const response = await fetch(`/e2e-scenarios/${e2eScenario}.json`);
        if (!response.ok) throw new Error(`No se pudo cargar el estado GameScenario (${response.status}).`);
        session.modeLabel = `E2E · ${e2eScenario}`;
        await session.startE2EScenario(await response.json());
        if (e2eScenario === 'privacy-handoff') {
          window.addEventListener('mesa:e2e-pass-priority', () => {
            void session.dispatch({ type: 'PassPriority' });
          });
        }
        return;
      }
      if (params.has('autostart')) await start();
    } catch (e) {
      loadError = e instanceof Error ? e.message : String(e);
    }
  });

  async function requestPack(id: string) {
    if (!catalogIndex || loadingPacks) return;
    const meta = catalogIndex.packs.find((entry) => entry.id === id);
    if (!meta) return;
    loadingPacks = true;
    try {
      const pack = await loadPack(fetch, catalogIndex, id);
      const merged = mergeCatalogs([{ id: 'loaded', catalog }, { id, catalog: pack }]);
      catalog = merged.catalog;
      if (merged.conflicts.length) {
        catalogConflicts = merged.conflicts.map(
          (entry) => `${entry.name} (${entry.kept} vs ${entry.dropped}${entry.conflict ? `, ${entry.conflict}` : ''})`
        );
      }
    } catch (e) {
      loadError = e instanceof Error ? e.message : String(e);
    } finally {
      loadingPacks = false;
    }
  }

  async function requestCoverage(ids: string[]): Promise<void> {
    if (!catalogIndex) return;
    const wanted = catalogIndex.packs.filter(
      (pack) => ids.includes(pack.id) && !coverage.has(pack.id) && !coveragePending.has(pack.id)
    );
    if (!wanted.length) return;
    for (const pack of wanted) coveragePending.add(pack.id);
    try {
      const loaded = await loadCoverage(fetch, wanted);
      const next = new Map(coverage);
      for (const [id, document] of loaded) next.set(id, document);
      coverage = next;
    } finally {
      for (const pack of wanted) coveragePending.delete(pack.id);
    }
  }

  async function startWith(deck: unknown, label: string): Promise<boolean> {
    const names = deckNames(deck);
    const loaded = await loadCatalog(fetch, names);
    unresolved = loaded.missing;
    uncertified = loaded.unverified;
    if (loaded.missing.length) {
      loadError = `El catálogo no contiene: ${loaded.missing.slice(0, 8).join(', ')}${loaded.missing.length > 8 ? '…' : ''}. El motor las omitiría; la partida no se inicia.`;
      return false;
    }
    if (loaded.conflicts.length) {
      const detail = loaded.conflicts.slice(0, 6).map((entry) => `${entry.name}: ${entry.kept} vs ${entry.dropped} (${entry.conflict ?? 'idénticas'})`);
      loadError = `Cartas definidas dos veces con reglas distintas: ${detail.join('; ')}. El motor usaría una sola versión en silencio.`;
      return false;
    }
    if (loaded.unverified.length) {
      const packs = loaded.unverifiedPacks.join(', ');
      loadError =
        `Cartas sin certificar (${loaded.unverified.length}): ${loaded.unverified.slice(0, 8).join(', ')}${loaded.unverified.length > 8 ? '…' : ''}. ` +
        `Están en ${loaded.unverifiedPacks.length === 1 ? 'el pack' : 'los packs'} ${packs}, que Phase todavía no validó. No inicio la partida con cartas sin admitir.`;
      return false;
    }
    await requestCoverage(loaded.packs);
    const assessment = assessDeck(names, loaded.index, new Map(coverage), loaded.catalog);
    limitedCards = assessment.limited;
    coverageNotice = describeAssessment(assessment);
    if (assessment.limited.length && !allowLimited) {
      const detail = assessment.limited.slice(0, 6).map((card) => `${card.name}: ${card.gaps[0] ?? 'sin detalle'}`);
      loadError =
        `Phase conoce limitaciones en ${assessment.limited.length} carta(s) del mazo: ${detail.join('; ')}${assessment.limited.length > 6 ? '…' : ''}. ` +
        'No inicio la partida con cartas que el motor declara incompletas. Marcá «Permitir limitaciones conocidas» si querés jugarla igual.';
      return false;
    }
    loadError = null;
    session.modeLabel = label;
    await session.start(loaded.catalog, deck, seed);
    return true;
  }

  async function start() {
    if (!decks) return;
    if (mode === 'custom' && !customLines.length) return;
    try {
      if (session.snapshot) session.prepareStart();
      const deck = mode === 'custom' ? toEngineDeck(customLines) : deckFor(mode);
      const label =
        mode === 'custom'
          ? customName || 'Mazo propio'
          : mode === 'practice'
            ? 'Duelo de práctica'
            : mode === 'sparks'
              ? 'Duelo de chispas'
              : 'Mazos de demostración';
      const requested = (deck as { player: { main_deck: string[] } }).player.main_deck.length;
      const started = await startWith(deck, label);
      engineLoad = started && session.snapshot ? { requested, seats: seatSizes(session.snapshot) } : null;
    } catch (e) {
      loadError = e instanceof Error ? e.message : String(e);
    }
  }

  function seatSizes(snap: typeof session.snapshot): number[] {
    if (!snap) return [];
    return snap.state.players.map((p) => (p.library_count ?? 0) + (p.hand?.length ?? 0));
  }

  function playCustom(lines: DeckLine[], name: string) {
    customLines = lines;
    customName = name;
    mode = 'custom';
    void start();
  }

  function triggerPrimaryShortcut() {
    if (!snapshot || needsHandoff || session.busy) return;
    const primary = document.querySelector<HTMLButtonElement>('section[aria-label="Decisión pendiente"] [data-decision-primary]');
    if (primary && !primary.disabled) primary.click();
  }

  function handleWindowKeydown(event: KeyboardEvent) {
    if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
      if (document.querySelector('dialog[open]')) return;
      const card = cardFromEvent(event);
      if (!card) return;
      event.preventDefault();
      openMenuFrom(card);
      return;
    }
    if (!snapshot || needsHandoff) return;
    handleTabletopKeydown(event, {
      onPrimaryAction: triggerPrimaryShortcut,
      onPassTurn: () => {
        if (session.busy) return;
        if (session.canCancelAutoPass) session.cancelAutoPass();
        else session.passUntilBoundary('EndOfCurrentTurn');
      },
      onToggleFullControl: () => session.setFullControl(!session.fullControl),
      onToggleStops: () => {
        const chip = document.querySelector<HTMLButtonElement>('.phase-chip .chip');
        if (chip && chip.getClientRects().length > 0) chip.click();
        else document.querySelector<HTMLButtonElement>('.stop-bar button[data-step]')?.focus();
      },
      onEscape: () => {
        if (shortcutsOpen) { shortcutsOpen = false; return true; }
        if (session.cardMenu !== null) { session.closeCardMenu(); return true; }
        if (session.attackPicker !== null) { session.closeAttackPicker(); return true; }
        const bubbleId = stackCallouts.selection.visible;
        if (bubbleId !== null && event.target instanceof Element &&
            (event.target.closest(`[data-stack-callout][data-stack-entry-id="${bubbleId}"]`) ||
             event.target.closest(`li:has(button[data-stack-entry-id="${bubbleId}"])`))) {
          if (event.target.closest('[data-stack-callout]')) stackHost?.querySelector<HTMLButtonElement>(`button[data-stack-entry-id="${bubbleId}"]`)?.focus({ preventScroll: true });
          stackCallouts.dismiss(bubbleId);
          return true;
        }
        if (session.selectedStackEntryId !== null && event.target instanceof Element && event.target.closest('.stack, [data-stack-callout]')) {
          const id = session.selectedStackEntryId;
          stackHost?.querySelector<HTMLButtonElement>(`button[data-stack-entry-id="${id}"]`)?.focus({ preventScroll: true });
          session.selectedStackEntryId = null;
          return true;
        }
        if (session.canCancelAutoPass) { session.cancelAutoPass(); return true; }
        const peekBtn = document.querySelector<HTMLButtonElement>('[data-peek-toggle]');
        if (peekBtn && peekBtn.getClientRects().length > 0) { peekBtn.click(); return true; }
        if (session.selected !== null) { session.selected = null; return true; }
        return false;
      },
      onToggleHelp: () => { shortcutsOpen = !shortcutsOpen; },
      onToggleLog: () => { logOpen = !logOpen; }
    });
  }
</script>

<svelte:head><title>Mesa · Cliente MTG</title></svelte:head>

<svelte:window
  bind:innerWidth={viewportWidth}
  oncontextmenu={(event) => {
    if (document.querySelector('dialog[open]')) return;
    const card = cardFromEvent(event);
    if (!card) return;
    event.preventDefault();
    openMenuFrom(card);
  }}
  onkeydown={handleWindowKeydown}
/>

<div
  class="app"
  class:in-game={Boolean(snapshot)}
  class:phase-dark={session.theme !== 'light'}
  style="--card-w: min({cardWidth}px, calc((100vw - 4rem) / 2))"
  data-actions-applied={snapshot?.actions_applied ?? 0}
  data-revision={snapshot?.revision ?? 0}
  data-auto-passes={session.autoPasses}
  data-auto-pass-pending={String(session.autoPassPending)}
  data-priority-pass-pending={String(session.autoPassDispatchPending)}
  data-priority-sync-pending={String(session.prioritySyncPending)}
  data-priority-sync-failed={String(session.prioritySyncFailed)}
  data-viewer={viewer}
  data-active-player={snapshot?.state.active_player ?? ''}
  data-priority-player={snapshot?.state.priority_player ?? ''}
  data-busy={String(session.busy)}
  data-waiting={snapshot?.state.waiting_for.type ?? 'none'}
  data-phase={snapshot?.state.phase ?? 'none'}
  data-attacker-ids={JSON.stringify(
    (snapshot?.state.waiting_for?.data as { valid_attacker_ids?: number[] } | undefined)?.valid_attacker_ids ?? []
  )}
>
  <a class="skip-to-decision" href="#decision-pendiente" data-skip-to-decision>Ir a la decisión pendiente</a>
  <ArenaSurface color={arenaColor} />

  {#if !snapshot}
    <div class="lobby-shell">
      <header class="lobby-header phase-glass-plate">
        <div class="brand">
          <span class="mark" aria-hidden="true">M</span>
          <div class="brand-text">
            <h1>Mesa</h1>
            <p>Phase-Svelte · Motor MTG Rust/WASM · fuentes Phase 0.142.0 (001873be)</p>
          </div>
        </div>
        <div class="top-actions">
          <label class="auto-pass chip">
            <input type="checkbox" checked={session.autoPass} onchange={(e) => session.setAutoPass(e.currentTarget.checked)} />
            <span aria-hidden="true">Auto-paso</span>
            <span class="sr-only">Pase recomendado por Phase (se desactiva con Control total)</span>
          </label>
          <label class="auto-pass chip">
            <input type="checkbox" checked={session.handoffMode === 'every'} onchange={(e) => session.setHandoffMode(e.currentTarget.checked ? 'every' : 'turn')} />
            <span aria-hidden="true">Asiento</span>
            <span class="sr-only">Confirmar cada cambio de asiento</span>
          </label>
          <Settings />
        </div>
      </header>

      {#if loadError}<div class="notice error" role="alert">{loadError}</div>{/if}
      {#if session.error}<div class="notice error" role="alert">{session.error}</div>{/if}

      <section class="start-panel phase-glass-plate">
        <div class="learn">
          <div>
            <h2>¿Primera vez con Magic?</h2>
            <p>
              Lección guiada sobre el motor Phase real: aprende a jugar tierra, producir maná, lanzar criaturas y atacar paso a paso.
            </p>
            {#if lessonDone}<span class="learn-done">✓ Lección completada en este navegador.</span>{/if}
          </div>
          <a class="learn-button" href="/aprender">Aprender a jugar</a>
        </div>

        <div class="setup-head">
          <h2>Configurar partida</h2>
          <p>Reglas y legalidad ejecutadas íntegramente por Phase en WebAssembly. Duelo local para dos asientos con privacidad por turno.</p>
        </div>

        <fieldset class="modes">
          <legend>Formato y mazos</legend>
          <label class="mode-card" class:chosen={mode === 'practice'}>
            <input type="radio" bind:group={mode} value="practice" />
            <strong>Duelo de práctica</strong>
            <span>Savannah Lions contra Savannah Lions (40 cartas por asiento). Combate directo y limpio.</span>
          </label>
          <label class="mode-card" class:chosen={mode === 'sparks'}>
            <input type="radio" bind:group={mode} value="sparks" />
            <strong>Duelo de chispas</strong>
            <span>Mountain + Lightning Bolt contra Island. Ideal para probar pila, respuesta y objetivos.</span>
          </label>
          <label class="mode-card" class:chosen={mode === 'standard'}>
            <input type="radio" bind:group={mode} value="standard" />
            <strong>Mazos de demostración</strong>
            <span>40 cartas variadas por asiento con criaturas, hechizos y decisiones tácticas.</span>
          </label>
          {#if customLines.length}
            <label class="mode-card" class:chosen={mode === 'custom'}>
              <input type="radio" bind:group={mode} value="custom" />
              <strong>Mazo propio: {customName}</strong>
              <span>{deckSize(customLines)} cartas ({customLines.length} únicas). Carga perezosa por pack certificado.</span>
            </label>
          {/if}
        </fieldset>

        {#if limitedCards.length}
          <label class="allow-limited">
            <input type="checkbox" bind:checked={allowLimited} />
            Permitir {limitedCards.length} carta(s) con limitaciones conocidas del parser
          </label>
        {/if}

        <DeckBuilder
          {catalog}
          index={catalogIndex}
          catalogMissing={unresolved}
          catalogUnverified={uncertified}
          loading={loadingPacks}
          {coverage}
          onrequestpack={requestPack}
          onrequestcoverage={requestCoverage}
          onplay={playCustom}
        />

        <div class="launch-row">
          <label class="seed-field">
            Semilla determinista
            <input type="number" bind:value={seed} min="0" step="1" />
          </label>
          <button
            type="button"
            class="primary launch-btn"
            disabled={!catalog || !decks || session.status === 'loading'}
            onclick={start}
          >
            {session.status === 'loading' ? 'Inicializando motor Phase…' : 'Iniciar partida'}
          </button>
        </div>
      </section>
    </div>
  {:else}
    <!-- The history menu is collapsed by default. Its live region must remain
         exposed independently, but never announce through a privacy handoff. -->
    {#if !session.needsHandoff}
      <p class="sr-only" role="status" aria-live="polite" aria-atomic="true" data-history-announcer>
        {session.history[0]?.text ?? 'Sin resoluciones todavía.'}
      </p>
    {/if}
    <!-- Floating Top-Left Chrome: compact identity, deck load badge & collapsible game log -->
    <header class="floating-topbar">
      <details class="game-menu">
        <summary aria-label="Menú de partida" title="Menú de partida">☰</summary>
        <div class="game-menu-body">
      <div class="corner-left">
        <div class="mini-brand phase-glass-plate">
          <span class="mark-sm" aria-hidden="true">M</span>
          <h1 class="sr-only">Mesa</h1>
          <span class="seat">J{viewer + 1}</span>
          {#if session.modeLabel}<span class="seat mode">{session.modeLabel}</span>{/if}
          {#if session.fullControl}<span class="fc-badge" title="Control total activo (F)">CONTROL</span>{/if}
        </div>
        {#if engineLoad}
          {@const short = engineLoad.seats.filter((size) => size !== engineLoad!.requested)}
          <p class="engine-status phase-glass-plate" role="status" data-state={short.length ? 'warn' : 'ok'}>
            <span class="dot" aria-hidden="true"></span>
            <span class="status-short">{engineLoad.seats.join('/')}</span>
            <span class="sr-only">
              Motor: {engineLoad.seats.join(' / ')} cartas cargadas por asiento ({engineLoad.requested} pedidas)
              {short.length ? ' · revisa el mazo antes de jugar.' : ' · El mazo se cargó completo'}
            </span>
          </p>
        {/if}
        <div class="log-pill" class:expanded={logOpen} class:targeting={decisionMode === 'board-banner'}>
          <HistoryPanel compact />
        </div>
      </div>

      <div class="corner-right phase-glass-plate">
        <label class="auto-pass chip" title="Pase recomendado por Phase">
          <input type="checkbox" checked={session.autoPass} onchange={(e) => session.setAutoPass(e.currentTarget.checked)} />
          <span aria-hidden="true">Auto</span>
          <span class="sr-only">Pase recomendado por Phase (se desactiva con Control total)</span>
        </label>
        <label class="auto-pass chip" title="Confirmar cada cambio de asiento">
          <input type="checkbox" checked={session.handoffMode === 'every'} onchange={(e) => session.setHandoffMode(e.currentTarget.checked ? 'every' : 'turn')} />
          <span aria-hidden="true">Asiento</span>
          <span class="sr-only">Confirmar cada cambio de asiento</span>
        </label>
        <button
          type="button"
          class="help-btn"
          aria-label="Atajos de teclado"
          aria-expanded={shortcutsOpen}
          onclick={() => { shortcutsOpen = !shortcutsOpen; }}
        >?</button>
        <Settings />
      </div>
    <div class="menu-metrics" aria-label="Métricas del motor">
      <details>
        <summary>
          Diagnóstico
        </summary>
        <div class="metric-items phase-glass-plate">
          {#if session.lastMetrics}
            <span>Reglas {session.lastMetrics.engine_ms?.toFixed(1) ?? '—'} ms</span>
            <span>Legales {session.lastMetrics.legal_ms?.toFixed(1) ?? '—'} ms</span>
            <span>Proyección {session.lastMetrics.projection_ms?.toFixed(1) ?? '—'} ms</span>
            <span>Serialización {session.lastMetrics.serialize_ms?.toFixed(1) ?? '—'} ms</span>
            <span>Commit Svelte {session.lastMetrics.svelte_commit_ms?.toFixed(1) ?? '—'} ms</span>
            <span>{session.lastMetrics.objects ?? '—'} objetos</span>
          {/if}
        </div>
      </details>
      {#if session.lastMetrics}
        <span class="sr-only">
          Reglas {session.lastMetrics.engine_ms?.toFixed(1) ?? '0'} ms · Proyección {session.lastMetrics.projection_ms?.toFixed(1) ?? '0'} ms · {session.lastMetrics.objects ?? 0} objetos
        </span>
      {/if}
    </div>
        </div>
      </details>
    </header>

    {#if loadError}<div class="floating-alert error" role="alert">{loadError}</div>{/if}
    {#if session.transportUncertain}<div class="recovery-host"><TransportRecovery /></div>{/if}
    {#if session.error}<div class="floating-alert error" role="alert">{session.error}</div>{/if}
    {#if snapshot.outcome}
      <div class="game-over phase-glass-plate" role="status">
        <strong>{snapshot.outcome.draw ? 'Empate' : `Jugador ${snapshot.outcome.winner! + 1} gana`}</strong>
        <span>Partida finalizada.</span>
        <button type="button" class="rematch-btn" onclick={start}>Revancha</button>
      </div>
    {/if}

    <svelte:boundary>
      <main
        class="layout phase-tabletop"
        data-board-region
        inert={needsHandoff}
        aria-hidden={needsHandoff}
      >
        <!-- Row 1: Opponent Top Edge (Fanned Opponent Hand Backs + Floating Opponent HUD) -->
        <div class="opponent-top-zone">
          {#if !needsHandoff}<OpponentHand objects={rivalHand} player={opponent} />{/if}
          <div class="opponent-piles">
            <ZonePile zone="exile" playerId={opponent} />
            <ZonePile zone="library" playerId={opponent} />
            <ZonePile zone="graveyard" playerId={opponent} />
          </div>
          <div class="mobile-phase-track">
            <MobilePhaseChip
              phase={snapshot.state.phase ?? ''}
              turn={snapshot.state.turn_number ?? 0}
              activePlayer={snapshot.state.active_player ?? 0}
            />
          </div>
        </div>

        <!-- Phase GameBoard: both PlayerAreas share one flexible battlefield track. -->
        <div class="phase-game-board" data-flex-zone="battlefield">
        <div class="lane opponent-lane">
          <Battlefield
            objects={battlefieldObjects}
            {metas}
            owner={opponent}
            side="opponent"
            label={`Campo de batalla · Jugador ${opponent + 1}`}
          >
            {#snippet hud()}<PlayerPanel player={rival!} showHand />{/snippet}
          </Battlefield>
        </div>

        <div class="lane player-lane">
          <Battlefield
            objects={battlefieldObjects}
            {metas}
            owner={viewer}
            side="player"
            label={`Tu campo de batalla · Jugador ${viewer + 1}`}
          >
            {#snippet hud()}<PlayerPanel player={player!} isViewer rail={actionRail} onopenhand={() => { handDrawerOpen = true; }} />{/snippet}
          </Battlefield>
        </div>

        </div>

        <!-- Phase player row is a fixed-height, bottom-aligned grid item. -->
        <div class="player-hand-row" data-flex-zone="player-row">
          <div class="player-piles">
            <div class="player-pile-row">
              <ZonePile zone="exile" playerId={viewer} />
              <ZonePile zone="graveyard" playerId={viewer} />
              <ZonePile zone="library" playerId={viewer} />
            </div>
          </div>
          {#if !needsHandoff}
            <div class="bottom-hand-dock" class:card-selected={session.selected !== null}>
              <Hand objects={handObjects} {metas} title={handSeat === viewer ? `Tu mano · Jugador ${viewer + 1}` : `Mano controlada · Jugador ${handSeat + 1}`} handOwner={handSeat} externalBadge bind:drawerOpen={handDrawerOpen} />
            </div>
          {/if}
        </div>

        <details class="desktop-phase-track">
          <summary>Fases</summary>
          <PhaseStopBar
            phase={snapshot.state.phase ?? ''}
            turn={snapshot.state.turn_number ?? 0}
            activePlayer={snapshot.state.active_player ?? 0}
          />
        </details>

      </main>

      <!-- Floating Right Stack + Decision Layers -->
      <div class="stack-host" bind:this={stackHost} inert={needsHandoff} aria-hidden={needsHandoff}>
        {#if !needsHandoff}
          {#key snapshot.viewer}
            <StackPanel {floatingCallout} rail={actionRail} callouts={stackCallouts} />
          {/key}
        {/if}
      </div>
      <div class="right-floating-dock" bind:this={actionRail} inert={needsHandoff} aria-hidden={needsHandoff}>
        {#if !needsHandoff && !snapshot.outcome}
          <div class="action-rail-status" data-testid="action-rail-status-row">
            <TurnStatusLine />
            {#if handPlayer}<div class="rail-hand-badge"><HandBadge count={handPlayer.hand.length} onclick={() => { handDrawerOpen = true; }} /></div>{/if}
          </div>
          <PriorityControl />
        {/if}
        {#if showDecision && decisionMode === 'floating-rail'}
          <DecisionPanel boardChoiceExternal={Boolean(session.boardChoice)} />
        {/if}
      </div>

      {#if floatingCallout && stackCalloutRow && !needsHandoff}
        <StackCallout row={stackCalloutRow} floating rail={stackHost} callouts={stackCallouts} />
      {/if}

      {#if showDecision && decisionMode !== 'floating-rail'}
        <div
          class="contextual-decision-host"
          class:host-banner={decisionMode === 'board-banner'}
          class:host-mana={decisionMode === 'mana-bar'}
          class:host-modal={decisionMode === 'modal'}
        >
          <DecisionPanel />
        </div>
      {/if}

      {#if showDecision && session.boardChoice}<BoardChoicePrompt overlay />{/if}
      {#if !needsHandoff && handPlayer}
        <div class="hand-badge-dock"><HandBadge count={handPlayer.hand.length} onclick={() => { handDrawerOpen = true; }} /></div>
      {/if}

      {#if !needsHandoff}
        <BoardOverlay activeStackId={stackCallouts.selection.active} {stackHost} />
        <HoverPreview />
      {/if}

      {#if session.cardMenu !== null}
        <CardActionMenu objectId={session.cardMenu} anchor={menuAnchor} onclose={() => session.closeCardMenu()} />
      {/if}
      {#if session.attackPicker !== null}
        <AttackTargetPicker objectId={session.attackPicker.id} anchor={session.attackPicker.anchor} onclose={() => session.closeAttackPicker()} />
      {/if}

      {#snippet failed(error, reset)}
        <div class="floating-alert error" role="alert">
          <strong>Error al dibujar el tablero:</strong>
          <span>{error instanceof Error ? error.message : String(error)}</span>
          <button type="button" onclick={reset}>Reintentar</button>
        </div>
      {/snippet}
    </svelte:boundary>


  {/if}

  {#if shortcutsOpen}
    <div class="shortcuts-backdrop" role="presentation" onclick={() => { shortcutsOpen = false; }}>
      <div class="shortcuts-modal phase-glass-plate" role="dialog" aria-modal="true" aria-label="Atajos de teclado" tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={(e) => { if (e.key === 'Escape') shortcutsOpen = false; }}>
        <div class="shortcuts-head">
          <h2>Atajos de teclado</h2>
          <button type="button" onclick={() => { shortcutsOpen = false; }}>Cerrar</button>
        </div>
        <dl class="shortcuts-list">
          {#each PHASE_SHORTCUTS_LIST as item (item.keys)}
            <div>
              <dt><kbd>{item.keys}</kbd></dt>
              <dd>{item.description}</dd>
            </div>
          {/each}
        </dl>
      </div>
    </div>
  {/if}

  {#if needsHandoff}
    <div class="handoff" role="dialog" aria-modal="true" aria-label="Paso de asiento">
      <div class="handoff-card phase-glass-plate">
        <h2>Pasa el dispositivo al Jugador {snapshot!.viewer + 1}</h2>
        <p>La mano y las opciones privadas del asiento anterior están ocultas. Confirma cuando estés frente a la pantalla.</p>
        <button type="button" class="primary" bind:this={handoffButton} onclick={() => session.confirmHandoff()}>
          Estoy listo
        </button>
      </div>
    </div>
  {/if}

  <InspectDialog {metas} />
</div>

<style>
  .app {
    position: relative;
    min-height: 100dvh;
    width: 100%;
    isolation: isolate;
  }

  /* Phase dark tabletop palette when not explicitly forced into light mode */
  .app.phase-dark {
    --bg: #0b1019;
    --surface: #121a28;
    --surface-2: #1b2538;
    --surface-3: #25324a;
    --ink: #f1f5f9;
    --ink-muted: #94a3b8;
    --line: rgb(255 255 255 / 15%);
    --accent: #38bdf8;
    --accent-ink: #082f49;
    --accent-soft: rgb(56 189 248 / 22%);
    --danger: #f87171;
    --ok: #34d399;
    --focus: #67e8f9;
    color: var(--ink);
  }

  /* Full-bleed viewport lock during gameplay: zero document scroll */
  .app.in-game {
    width: 100dvw;
    height: 100dvh;
    max-width: none;
    margin: 0;
    padding: 0;
    overflow: hidden;
  }

  .skip-to-decision {
    position: fixed;
    left: -9999px;
    top: 6px;
    z-index: 100;
    padding: 0.45rem 0.85rem;
    border-radius: 999px;
    background: #0f172a;
    color: #f8fafc;
    border: 1.5px solid #38bdf8;
    font-weight: 700;
    text-decoration: none;
  }
  .skip-to-decision:focus-visible,
  .skip-to-decision:focus {
    left: 8px;
  }

  /* ==================== LOBBY / MATCH SETUP ==================== */
  .lobby-shell {
    position: relative;
    z-index: 5;
    max-width: 760px;
    margin: 0 auto;
    padding: clamp(0.75rem, 2.5vw, 1.5rem);
    display: grid;
    gap: 0.9rem;
  }
  .lobby-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.65rem;
    padding: 0.65rem 0.95rem;
    border-radius: 16px;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 0.65rem;
  }
  .mark {
    width: 2.2rem;
    height: 2.2rem;
    border-radius: 10px;
    background: linear-gradient(145deg, #0284c7, #0369a1);
    border: 1px solid #7dd3fc;
    color: #f8fafc;
    display: grid;
    place-items: center;
    font-weight: 900;
    font-size: 1.1rem;
  }
  .brand h1 {
    margin: 0;
    font-size: 1.15rem;
    color: #f8fafc;
  }
  .brand p {
    margin: 0;
    font-size: 0.74rem;
    color: #94a3b8;
  }
  .top-actions {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    flex-wrap: wrap;
  }
  .start-panel {
    border-radius: 18px;
    padding: clamp(1rem, 2.5vw, 1.5rem);
    display: grid;
    gap: 0.9rem;
  }
  .learn {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 0.75rem;
    padding: 0.85rem 1rem;
    border-radius: 14px;
    background: linear-gradient(135deg, rgb(14 116 144 / 32%), rgb(15 23 42 / 70%));
    border: 1px solid rgb(56 189 248 / 40%);
  }
  .learn h2 { margin: 0 0 0.2rem; font-size: 1rem; }
  .learn p { margin: 0; font-size: 0.82rem; color: #cbd5e1; max-width: 52ch; }
  .learn-done { display: inline-block; margin-top: 0.25rem; font-size: 0.76rem; color: #34d399; font-weight: 700; }
  .learn-button {
    padding: 0.55rem 1rem;
    border-radius: 999px;
    background: linear-gradient(180deg, #0284c7, #0369a1);
    border: 1px solid #7dd3fc;
    color: #f8fafc;
    font-weight: 750;
    font-size: 0.84rem;
    text-decoration: none;
    white-space: nowrap;
  }
  .setup-head h2 { margin: 0 0 0.2rem; font-size: 1.1rem; }
  .setup-head p { margin: 0; font-size: 0.83rem; color: #94a3b8; }
  .modes {
    border: 1px solid var(--line);
    border-radius: 14px;
    padding: 0.65rem;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 0.5rem;
  }
  .modes legend {
    font-size: 0.76rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: #94a3b8;
    padding: 0 0.35rem;
  }
  .mode-card {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.15rem 0.45rem;
    align-items: baseline;
    padding: 0.55rem 0.65rem;
    border-radius: 10px;
    border: 1px solid var(--line);
    background: rgb(15 23 42 / 55%);
    cursor: pointer;
  }
  .mode-card.chosen {
    border-color: #38bdf8;
    background: rgb(14 116 144 / 26%);
  }
  .mode-card strong { font-size: 0.85rem; }
  .mode-card span { grid-column: 2; font-size: 0.74rem; color: #94a3b8; line-height: 1.3; }
  .allow-limited { display: flex; align-items: center; gap: 0.45rem; font-size: 0.82rem; color: #fde68a; }
  .launch-row {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 0.75rem;
  }
  .seed-field {
    display: grid;
    gap: 0.25rem;
    font-size: 0.76rem;
    color: #94a3b8;
  }
  .seed-field input {
    background: var(--surface-2);
    border: 1px solid var(--line);
    color: var(--ink);
    border-radius: 8px;
    padding: 0.4rem 0.55rem;
    width: 130px;
  }
  button.primary {
    background: linear-gradient(180deg, #0284c7, #0369a1);
    color: #f8fafc;
    border: 1px solid #7dd3fc;
    border-radius: 999px;
    padding: 0.65rem 1.35rem;
    font-weight: 800;
    font-size: 0.9rem;
    box-shadow: 0 6px 18px rgb(2 132 199 / 40%);
  }

  /* ==================== IN-GAME FLOATING TABLETOP ==================== */
  /* The settings popup must remain clickable over a targeting banner. Raise
     only the open toolbar, leaving modal/privacy layers above it. */
  .floating-topbar:has(:global(button[aria-controls='settings-panel'][aria-expanded='true'])) {
    z-index: 90;
  }
  .floating-topbar {
    position: fixed;
    top: 6px;
    left: 8px;
    right: 8px;
    /* The stack can grow upward on short viewports; it must not cover the
       settings and priority controls in the toolbar. Modal dialogs stay above. */
    z-index: calc(var(--z-banner, 62) + 1);
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    pointer-events: none;
  }
  .game-menu { pointer-events: auto; position: relative; }
  .game-menu > summary { list-style: none; display: grid; place-items: center; width: 44px; height: 44px;
    border-radius: 50%; border: 1px solid #475569; background: #0b1225; color: #e2e8f0; cursor: pointer; }
  .game-menu > summary::-webkit-details-marker { display: none; }
  .game-menu-body { position: absolute; top: 50px; left: 0; display: grid; gap: 8px; width: min(320px, calc(100vw - 16px));
    padding: 10px; background: #0b1225; border: 1px solid #475569; border-radius: 10px; color: #f1f5f9; }
  .menu-metrics summary { cursor: pointer; min-height: 44px; display: flex; align-items: center; }
  .menu-metrics .metric-items { display: grid; padding: 8px; font-size: .75rem; }
  .corner-left,
  .corner-right {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    pointer-events: auto;
  }
  .corner-right {
    padding: 3px 6px;
    border-radius: 999px;
  }
  .mini-brand {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 8px 3px 4px;
    border-radius: 999px;
    font-size: 0.72rem;
  }
  .mark-sm {
    width: 20px;
    height: 20px;
    border-radius: 999px;
    background: #0284c7;
    color: #fff;
    font-size: 0.66rem;
    font-weight: 900;
    display: grid;
    place-items: center;
  }
  .seat { font-weight: 700; color: #e2e8f0; }
  .seat.mode {
    font-size: 0.66rem;
    font-weight: 600;
    color: #94a3b8;
    max-width: 130px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .fc-badge {
    padding: 1px 5px;
    border-radius: 999px;
    background: #b45309;
    color: #fef3c7;
    font-size: 0.58rem;
    font-weight: 800;
  }
  .engine-status {
    margin: 0;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 8px;
    border-radius: 999px;
    font-size: 0.68rem;
  }
  .engine-status .dot { width: 6px; height: 6px; border-radius: 999px; background: #34d399; }
  .engine-status[data-state='warn'] .dot { background: #f87171; }

  /* Keep the rival HUD reachable during direct targeting. */
  .log-pill.targeting { display: none; }
  .log-pill :global(.history) {
    padding: 3px 9px;
    border-radius: 12px;
    background: rgb(10 15 24 / 82%);
    border: 1px solid rgb(255 255 255 / 14%);
    max-width: 250px;
    font-size: 0.68rem;
  }
  .log-pill :global(.history h2) {
    font-size: 0.68rem;
    margin: 0;
    display: inline;
    margin-right: 4px;
  }
  .log-pill :global(.history .latest) {
    display: inline;
    font-size: 0.66rem;
    color: #cbd5e1;
  }

  .auto-pass.chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 0.68rem;
    color: #cbd5e1;
    padding: 2px 6px;
    border-radius: 999px;
    cursor: pointer;
  }
  .auto-pass.chip input { margin: 0; }
  .help-btn {
    width: 24px;
    height: 24px;
    padding: 0;
    border-radius: 999px;
    border: 1px solid rgb(255 255 255 / 20%);
    background: rgb(15 23 42 / 80%);
    color: #e2e8f0;
    font-size: 0.72rem;
    font-weight: 800;
  }
  .corner-right :global(.settings > button) {
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 0.68rem;
    background: rgb(15 23 42 / 80%);
    border-color: rgb(255 255 255 / 20%);
    color: #f1f5f9;
  }

  /* GamePage's three tracks and GameBoard's two equal flex PlayerAreas.
     Unlike the old six-row Mesa grid the hand bands do not depend on their
     content, and both battlefields share exactly the remaining height. */
  .phase-tabletop {
    position: relative;
    z-index: var(--z-battlefield, 10);
    width: 100%; height: 100dvh;
    display: grid;
    grid-template-rows: minmax(0, min(12%, calc(100px * var(--screen-scale, 1)))) 1fr minmax(0, min(18%, calc(150px * var(--screen-scale, 1))));
    grid-template-columns: 1fr;
    overflow: hidden;
  }
  /* Do not create a board-wide stacking context: the seat HUD must rise
     above the hand while individual battlefield cards remain below it. */
  .phase-game-board { display: flex; flex-direction: column; min-width: 0; min-height: 0; position: relative; overflow: visible; }
  /* The row is a stacking context: the lifted hand must sit above the board's
     otherwise transparent surface, or it intercepts all pointer hits. */
  .player-hand-row { position: relative; z-index: 31; min-width: 0; height: var(--game-player-row-height, min(18dvh, 150px)); align-self: end; overflow: visible; pointer-events: none; }
  @media (max-height: 499px) {
    .phase-tabletop { grid-template-rows: minmax(0, 12%) 1fr minmax(0, 18%); }
  }
  @media (width < 64rem) and (orientation: portrait) {
    .player-hand-row { --game-player-row-height: min(24dvh, 190px); }
  }

  .opponent-top-zone {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    z-index: var(--z-hud, 24);
  }
  .opponent-piles { position:absolute; right:4px; top:4px; display:flex; align-items:flex-start; gap:6px; z-index:20; }
  .player-piles { position:absolute; left:0; top:0; bottom:0; z-index:10; width:max-content;
    display:flex; flex-direction:column; align-items:flex-start; justify-content:flex-end;
    gap:2px; padding:4px; pointer-events:none; }
  .player-pile-row { display:flex; align-items:flex-end; gap:8px; pointer-events:auto; }
  @media (min-width:64rem) { .player-piles { gap:4px; padding:12px; } }
  @media (width < 64rem) and (orientation: portrait) { .player-piles { bottom:16rem; } }
  @media (width < 64rem) and (max-aspect-ratio: 10/11) { .player-piles { bottom:18.5rem; } }
  @media (width < 64rem) and (orientation: portrait) and (max-height:500px) { .player-piles { bottom:12.5rem; } }
  .lane { position: relative; flex: 1 1 0%; min-height: 0; min-width: 0; overflow: visible; }

  .lane:has(:global(.battlefield.allow-overflow)),
  .lane:has(:global(.seat-zones[open])) { overflow: visible; }
  /* An open zone chooser must remain reachable above a selected hand card. */

  .desktop-phase-track { position: fixed; bottom: 8px; left: 8px; z-index: var(--z-hud, 24); }
  .desktop-phase-track summary { cursor: pointer; color: #e2e8f0; background: #0b1225; border-radius: 8px; padding: 8px; }
  .mobile-phase-track { display: none; }

  /* Bottom Parabolic Hand Dock */
  .bottom-hand-dock {
    position: absolute;
    left: 0;
    right: 0;
    top: 0;
    z-index: var(--z-hand, 30);
    display: flex;
    justify-content: center;
    pointer-events: none;
  }

  @media (width < 64rem) and (orientation: portrait) {
    .bottom-hand-dock { transform: translateY(-1rem); }
  }
  @media (width < 64rem) and (max-aspect-ratio: 10/11) {
    .bottom-hand-dock { transform: translateY(-3.25rem); }
  }
  @media (width < 64rem) and (orientation: landscape) {
    .bottom-hand-dock { transform: translateY(calc(-1 * max(env(safe-area-inset-bottom), 1.25rem))); }
  }
  @media (width < 64rem) and (orientation: portrait) and (max-height: 500px) {
    .bottom-hand-dock { transform: translateY(-.75rem); }
  }

  .hand-badge-dock { display:none; position: fixed; z-index: var(--z-action-rail, 56); }
  @media (width < 64rem) and (orientation: portrait) {
    .hand-badge-dock { display:block; left: 12px; right: auto; bottom: 40px; width: min(152px, 40vw); }
    .hand-badge-dock :global(.hand-badge) { width: 100%; min-height: 28px; }
  }

  .bottom-hand-dock.card-selected {
    z-index: calc(var(--z-action-rail, 56) + 1);
  }

  /* Phase GamePage: status, preference control and action button share the
     same right-hand rail; portrait keeps the hand/phase chips on the left. */
  .action-rail-status { display: flex; justify-content: flex-end; align-items: center; gap: 6px; }
  .action-rail-status :global(.hand-badge) { min-height: 28px; }
  @media (width < 64rem) and (orientation: portrait) {
    .rail-hand-badge { display: none; }
    .action-rail-status :global(.turn-status) { width: 100%; }
  }

  /* Right Floating Dock (Stack + Priority/Combat Action Pod) */
  .right-floating-dock {
    position: fixed;
    right: 12px;
    bottom: 14px;
    z-index: var(--z-action-rail, 56);
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 8px;
    width: min(272px, calc(100vw - 24px));
    max-height: calc(100dvh - 72px);
    pointer-events: none;
  }
  /* Board-choice alternatives belong by the top instruction, not on the hand. */
  .app:not(:has(:global(.stack[data-empty='false']))) .right-floating-dock:has(:global(.board-choice-panel)) {
    top: 72px; bottom: auto; right: 8px; width: min(190px, calc(100vw - 16px));
  }
  .right-floating-dock:has(:global(.combat-rail)) { width: min(384px, calc(100vw - 24px)); }
  .right-floating-dock > :global(*) {
    pointer-events: auto;
    width: 100%;
  }

  /* Contextual Specialist Decision Host (Banner / Mana Bar / Modal with Peek) */
  .contextual-decision-host {
    position: fixed;
    z-index: var(--z-modal, 70);
    pointer-events: auto;
  }
  .contextual-decision-host.host-banner {
    top: 88px;
    right: 8px;
    width: min(320px, calc(100vw - 16px));
    max-height: calc(100dvh - 176px);
    overflow: auto;
    z-index: var(--z-banner, 62);
  }
  .contextual-decision-host.host-mana {
    bottom: 122px;
    left: 50%;
    transform: translateX(-50%);
    width: min(520px, calc(100vw - 16px));
  }
  .contextual-decision-host.host-modal {
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: min(560px, calc(100vw - 16px));
  }
  .contextual-decision-host:has(:global([data-peeking='true'])) {
    top: 44px;
    bottom: auto;
    left: 50%;
    transform: translateX(-50%);
    width: auto;
  }

  .metric-items {
    margin-top: 4px;
    padding: 6px 10px;
    border-radius: 10px;
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    max-width: 360px;
  }

  .notice {
    padding: 0.65rem 0.85rem;
    border-radius: 12px;
    font-size: 0.84rem;
  }
  .notice.error,
  .floating-alert.error {
    background: rgb(69 10 10 / 92%);
    border: 1px solid #f87171;
    color: #fecaca;
  }
  .recovery-host { position: fixed; top: 90px; left: 50%; transform: translateX(-50%); z-index: 91; width: min(560px, calc(100vw - 20px)); }
  .floating-alert {
    position: fixed;
    top: 48px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 90;
    padding: 0.5rem 0.9rem;
    border-radius: 12px;
    font-size: 0.8rem;
    max-width: min(560px, calc(100vw - 20px));
  }

  .game-over {
    position: fixed;
    top: 52px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 75;
    padding: 0.55rem 1rem;
    border-radius: 999px;
    border-color: #fbbf24;
    display: inline-flex;
    align-items: center;
    gap: 0.65rem;
    font-size: 0.84rem;
  }
  .rematch-btn {
    padding: 0.25rem 0.7rem;
    border-radius: 999px;
    border: 1px solid #fbbf24;
    background: #d97706;
    color: #fff;
    font-size: 0.76rem;
    font-weight: 700;
  }

  .shortcuts-backdrop,
  .handoff {
    position: fixed;
    inset: 0;
    z-index: var(--z-handoff, 95);
    background: rgb(4 8 15 / 78%);
    backdrop-filter: blur(6px);
    display: grid;
    place-items: center;
    padding: 1rem;
  }
  .shortcuts-modal,
  .handoff-card {
    width: min(440px, 100%);
    border-radius: 18px;
    padding: 1.25rem;
    display: grid;
    gap: 0.75rem;
  }
  .handoff-card { text-align: center; }
  .handoff-card h2, .shortcuts-head h2 { margin: 0; font-size: 1.05rem; }
  .handoff-card p { margin: 0; font-size: 0.85rem; color: #cbd5e1; }
  .shortcuts-head { display: flex; justify-content: space-between; align-items: center; }
  .shortcuts-head button {
    padding: 0.25rem 0.65rem;
    border-radius: 8px;
    border: 1px solid var(--line);
    background: var(--surface-2);
    color: var(--ink);
  }
  .shortcuts-list { margin: 0; display: grid; gap: 0.45rem; font-size: 0.8rem; }
  .shortcuts-list div { display: flex; justify-content: space-between; gap: 0.75rem; align-items: baseline; }
  .shortcuts-list dt { font-weight: 700; }
  .shortcuts-list dd { margin: 0; color: #cbd5e1; text-align: right; }
  kbd {
    padding: 0.12rem 0.42rem;
    border-radius: 6px;
    border: 1px solid rgb(255 255 255 / 24%);
    background: rgb(15 23 42 / 90%);
    font-family: var(--mono);
    font-size: 0.72rem;
    color: #7dd3fc;
  }

  /* Compact / Mobile Viewport Adaptations (320px–820px & short landscape) */
  @media (max-width: 820px) {
    /* Reserve a separate row for the controls. Previously the fixed topbar
     * painted over the rival's life and zones on narrow phones. */
    .floating-topbar { gap: 4px; }
    .seat.mode { display: none; }
    .corner-right { flex-wrap: nowrap; gap: 2px; }
    .auto-pass.chip { min-height: 44px; padding-inline: 4px; }
    .help-btn { width: 44px; height: 44px; }
    .corner-right :global(.settings > button) { min-height: 44px; }
    .desktop-phase-track { display: none; }
    .mobile-phase-track { display: block; position: fixed; left: 12px; bottom: 72px; z-index: 55; width: min(38vw, 160px); }
    .mobile-phase-track :global(.chip) { overflow: hidden; white-space: nowrap; }
    .mobile-phase-track :global(.stops) { position: absolute; width: 1px; height: 1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
    /* The legacy fixed chip covered the seat's zone controls. In this HUD it
       belongs in the flex row, so both priority stops and zones remain tappable. */
    .mobile-phase-track :global(.phase-chip) { position: static; }
    .right-floating-dock {
      right: 6px;
      /* Phase docks the action rail at the viewport edge, overlapping the
         hand rather than covering the player HUD and its Manual control. */
      bottom: 6px;
      width: min(160px, calc(100vw - 12px));
      max-height: calc(100dvh - 64px);
    }
    /* Board-choice alternatives belong by the top instruction, not on the hand. */
  .app:not(:has(:global(.stack[data-empty='false']))) .right-floating-dock:has(:global(.board-choice-panel)) {
    top: 72px; bottom: auto; right: 8px; width: min(190px, calc(100vw - 16px));
  }
  .right-floating-dock:has(:global(.combat-rail)) { width: min(160px, calc(100vw - 12px)); }
    .right-floating-dock:has(:global(.combat-options[open])) { width: min(320px, calc(100vw - 12px)); }

  }

  @media (max-width: 640px) {
    /* During combat the cards in the front row are the primary controls.
       Lower the action rail so it does not cover their touch targets. */
    .app:is([data-waiting='DeclareAttackers'], [data-waiting='DeclareBlockers']) .right-floating-dock {
      bottom: 6px;
      max-height: calc(100dvh - 64px);
    }
    .app:has(:global([data-board-choice])) .right-floating-dock { bottom: 6px; }
    /* Keep the opponent HUD clear for direct targeting; long option lists
     * scroll within the banner rather than covering the entire table. */
    .contextual-decision-host.host-banner {
      top: auto;
      bottom: 84px;
      width: min(228px, calc(100vw - 12px));
      /* Leave room for both a legal target and the optional empty answer.
         The explicit peek control still uncovers the board when needed. */
      max-height: min(65dvh, 520px);
    }
  }

  @media (width < 64rem) and (max-height: 500px) and (orientation: landscape) {
    .right-floating-dock:has(:global(.combat-rail)) { width: min(272px, calc(100vw - 24px)); }
  }

  /* Peeking is an explicit request to uncover the table. Keep the return
     control away from both seat bars, and move a non-targetable stack out of
     the way; a stack that Phase offers as a target remains directly usable. */
  .contextual-decision-host.host-banner:has(:global([data-peeking='true'])) {
    top: 40%;
    bottom: auto;
    left: 50%;
    right: auto;
    transform: translate(-50%, -50%);
    width: auto;
  }
  .app:has(.contextual-decision-host.host-banner :global([data-peeking='true'])) .stack-host:not(:has(:global([data-stack-target-id]))),
  .app:has(.contextual-decision-host.host-banner :global([data-peeking='true'])):not(:has(.stack-host :global([data-stack-target-id]))) :global([data-stack-callout]),
  .app:has(.contextual-decision-host.host-banner :global([data-peeking='true'])) .right-floating-dock,
  .app:has(.contextual-decision-host.host-banner :global([data-peeking='true'])) .bottom-hand-dock {
    visibility: hidden;
  }

  @media (max-height: 540px) {
    /* Landscape phones need room for the target choices, not just the
       announcement header. The banner stays below the top controls. */
    .contextual-decision-host.host-banner {
      top: 52px;
      bottom: auto;
      max-height: calc(100dvh - 60px);
    }
  }
</style>
