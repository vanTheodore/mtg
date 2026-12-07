<script lang="ts">
  /**
   * Zone browser — Phase's `zone/ZoneViewer.tsx` as a native `<dialog>`.
   *
   * What the port keeps: the zone is opened from its pile, shows the cards the
   * **engine** projected for this viewer, and a card still answers the current
   * Phase decision when it is selectable (otherwise it just opens large, never
   * a fabricated action).
   *
   * What it deliberately does not do: infer a hidden library order. Only cards
   * whose identity Phase marked visible appear in the library viewer.
   * The graveyard and exile are public zones and are listed in append order,
   * top last, exactly as the seat bar counts them.
   */
  import CardView from './CardView.svelte';
  import { session } from '#lib/game/session.svelte.ts';
  import { directZoneAction, revealedLibraryCards, zoneCards, zoneCount, zoneSurfaceActions, ZONE_LABELS, type TableZone } from '#lib/game/zones.ts';
  import { manaActions, objectTarget, objectSelectLabel, targetAction } from '#lib/game/interaction.ts';

  let { zone, playerId, onclose }: { zone: TableZone; playerId: number; onclose: () => void } = $props();

  let dialog = $state<HTMLDialogElement | null>(null);
  const titleId = $props.id();
  const snapshot = $derived(session.snapshot);
  const cards = $derived(zone === 'library'
    ? revealedLibraryCards(snapshot, playerId)
    : zoneCards(snapshot, playerId, zone));
  const count = $derived(zoneCount(snapshot, playerId, zone));
  const title = $derived(`${ZONE_LABELS[zone]} · Jugador ${playerId + 1}`);
  /**
   * UX-TARGETING 1.0 · CR 115.1: "target card in a graveyard/exile" is a real
   * target whose only representation is here. The card keeps the same contract
   * as the board (only a published `ChooseTarget` makes it selectable), and it
   * says so on its face and to a screen reader.
   */
  function isTarget(id: number) {
    return Boolean(targetAction(snapshot, objectTarget(id)) || session.boardChoice?.eligible.includes(id));
  }
  function canDelve(id: number) {
    const waiting = snapshot?.state.waiting_for;
    const data = waiting?.data as { convoke_mode?: unknown; player?: unknown } | undefined;
    return zone === 'graveyard' && waiting?.type === 'ManaPayment' && data?.convoke_mode === 'Delve'
      && (typeof data.player !== 'number' || data.player === snapshot?.viewer) && manaActions(snapshot, id).length > 0;
  }
  const targetables = $derived(cards.filter((card) => isTarget(card.id)).length);

  $effect(() => {
    const element = dialog;
    if (!element) return;
    if (!element.open) element.showModal();
    // Closing on unmount keeps the top layer in sync with the component: a
    // pile that disappears with the last card must not leave a modal behind.
    return () => {
      if (element.open) element.close();
    };
  });

  function choose(id: number) {
    // A card the engine accepts as the current answer dispatches exactly that
    // decision. Everything else opens the inspector; the viewer never guesses.
    if (isTarget(id) || canDelve(id)) { session.selectObject(id); return; }
    if (zoneSurfaceActions(session.snapshot, id).length) {
      const action = directZoneAction(session.snapshot, id);
      onclose();
      if (action) void session.dispatch(action);
      else session.selected = id;
      return;
    }
    session.inspect = id;
  }

  function backdrop(event: MouseEvent) {
    if (event.target === dialog) onclose();
  }
</script>

<dialog
  class="zone-viewer"
  bind:this={dialog}
  onclose={onclose}
  onclick={backdrop}
  aria-labelledby={titleId}
  data-zone-viewer={zone}
  data-zone-targets={targetables}
>
  <header>
    <h2 id={titleId}>{title} <span class="count">{count}</span></h2>
    <button type="button" class="close" onclick={onclose} aria-label={`Cerrar ${ZONE_LABELS[zone].toLowerCase()}`}>✕</button>
  </header>

  {#if zone === 'library'}
    <p class="note">
      {#if cards.length}
        El motor reveló {cards.length} de {count} carta(s) de esta biblioteca. Se muestran sólo esas; el orden del resto es información oculta.
      {:else}
        El orden oculto no está disponible: hay {count} carta(s), ninguna revelada a este asiento.
      {/if}
    </p>
  {/if}

  {#if cards.length}
    <div class="cards">
      {#each cards as card (card.id)}
        <CardView
          object={card}
          compact
          targetable={isTarget(card.id) || canDelve(card.id)}
          playable={zoneSurfaceActions(snapshot, card.id).length > 0}
          selectLabel={objectSelectLabel(snapshot, card.id)}
          onselect={choose}
          oninspect={(id) => { session.inspect = id; }}
        />
      {/each}
    </div>
  {:else}
    <p class="empty">
      {#if zone === 'library' && count > 0}No hay cartas reveladas en esta biblioteca.{:else if zone === 'library'}La biblioteca está vacía.{:else}No hay cartas en {ZONE_LABELS[zone].toLowerCase()}.{/if}
    </p>
  {/if}

  <p class="hint">
    {#if targetables}
      {targetables} carta(s) de esta zona son objetivos legales (◎): tócalas para elegirlas.
    {:else}
      Selecciona una carta para responder a Phase si es una opción legal; «Ampliar» la muestra en grande.
    {/if}
  </p>
</dialog>

<style>
  .zone-viewer {
    width: min(980px, 94vw);
    max-height: 84dvh;
    padding: 0;
    border: 1px solid var(--line);
    border-radius: 16px;
    background: var(--surface);
    color: var(--ink);
    box-shadow: 0 24px 80px rgb(0 0 0 / 45%);
    overflow: hidden;
  }
  .zone-viewer::backdrop { background: rgb(6 10 14 / 66%); }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: .8rem;
    padding: .8rem 1rem;
    border-bottom: 1px solid var(--line);
    background: var(--surface-2);
    position: sticky;
    top: 0;
    z-index: 1;
  }
  h2 { margin: 0; font-size: 1rem; }
  .count { color: var(--ink-muted); font-weight: 500; }
  .close {
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--ink);
    border-radius: 8px;
    width: 2rem;
    height: 2rem;
    cursor: pointer;
  }
  .note, .empty, .hint { margin: 0; padding: .7rem 1rem; font-size: .84rem; color: var(--ink-muted); }
  .empty { padding: 1.2rem 1rem 2rem; }
  .cards {
    --card-w: 118px;
    display: flex;
    flex-wrap: wrap;
    gap: .7rem;
    padding: .9rem 1rem;
    max-height: 62dvh;
    overflow: auto;
  }
  .hint { border-top: 1px solid var(--line); font-size: .76rem; }
  @media (max-width: 640px) {
    .cards { --card-w: 92px; gap: .45rem; }
    .zone-viewer { width: 96vw; max-height: 88dvh; }
  }
</style>
