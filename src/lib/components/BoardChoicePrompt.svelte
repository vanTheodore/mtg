<script lang="ts">
  import { session } from '#lib/game/session.svelte.ts';
  import { boardChoiceVerb } from '#lib/game/board-choice.ts';
  import { counterLabel, distinctTargetLabels, objectTarget } from '#lib/game/interaction.ts';

  let { overlay = false }: { overlay?: boolean } = $props();
  const choice = $derived(session.boardChoice);
  const exact = $derived(session.keepExactPrompt);
  const power = $derived(session.keepPowerPrompt);
  const ids = $derived(choice?.eligible ?? []);
  const labels = $derived(distinctTargetLabels(ids.map(objectTarget), session.snapshot?.state.objects ?? {}));
  const count = $derived(choice?.selected.length ?? 0);
  const total = $derived(session.keepPowerTotal);
  const verb = $derived(choice ? boardChoiceVerb(choice.intent) : 'elegir');
  const selection = $derived(choice?.selection);
  const source = $derived(choice?.sourceId == null ? undefined : session.snapshot?.state.objects[String(choice.sourceId)]?.name);
  const immediate = $derived(selection?.type === 'count' && selection.immediate);
  const heading = $derived.by(() => {
    if (!choice || !selection) return '';
    if (selection.type === 'power-at-most') return `Conserva hasta ${selection.cap} de fuerza`;
    const action = choice.intent === 'keep' ? 'Conserva' : ({ sacrifice: 'Sacrifica', return: 'Devuelve a la mano', exile: 'Exilia', untap: 'Endereza' } as const)[choice.intent];
    return selection.min === selection.max ? `${action} ${selection.max}`
      : selection.min === 0 ? `${action} hasta ${selection.max}` : `${action} entre ${selection.min} y ${selection.max}`;
  });
  const ready = $derived(choice?.kind === 'keep-exact' ? session.keepExactReady
    : choice?.kind === 'keep-power' ? true : session.selectFromListReady);
  const status = $derived(selection?.type === 'power-at-most' ? `${total ?? '?'} / ${selection.cap}`
    : `${count} / ${selection?.max ?? 0}`);
  /** Preserve Phase's bottom anchor unless it would cover a collapsed-pile
   * disclosure. In that case slide only the confirmation, not the permanent,
   * to the nearest free horizontal position. Both controls remain operable. */
  function avoidPileDisclosure(node: HTMLElement) {
    let frame = 0, dx = 0;
    const calculate = () => {
      frame = 0;
      const button = node.querySelector<HTMLElement>('button.primary');
      if (!button) return;
      const r = button.getBoundingClientRect();
      const base = {left:r.left-dx, right:r.right-dx, top:r.top, bottom:r.bottom};
      const obstacles = [...document.querySelectorAll<HTMLElement>('[data-collapsed-pick]')]
        .map(el => el.getBoundingClientRect())
        .filter(q => q.width && q.height && q.bottom > base.top && q.top < base.bottom);
      const intersects = (shift:number) => obstacles.some(q => base.left+shift < q.right+4 && base.right+shift > q.left-4);
      const candidates = [0, ...obstacles.flatMap(q => [q.left-4-base.right, q.right+4-base.left])]
        .filter(n => base.left+n >= 8 && base.right+n <= window.innerWidth-8 && !intersects(n))
        .sort((a,b) => Math.abs(a)-Math.abs(b));
      const next = candidates[0] ?? 0;
      if (next !== dx) { dx=next; node.style.transform=dx ? `translateX(${dx}px)` : ''; }
    };
    const schedule = () => { if (!frame) frame=requestAnimationFrame(calculate); };
    const observer = new ResizeObserver(schedule);
    observer.observe(node);
    document.querySelectorAll<HTMLElement>('section.battlefield').forEach(el=>observer.observe(el));
    const mutation = new MutationObserver(schedule);
    mutation.observe(document.body,{childList:true,subtree:true});
    window.addEventListener('resize',schedule);
    window.addEventListener('scroll',schedule,true);
    schedule();
    return {destroy() {if(frame) cancelAnimationFrame(frame); observer.disconnect(); mutation.disconnect(); window.removeEventListener('resize',schedule); window.removeEventListener('scroll',schedule,true);}};
  }

  function confirm() {
    if (choice?.kind === 'keep-exact') session.confirmKeepExact();
    else if (choice?.kind === 'keep-power') session.confirmKeepPower();
    else if (choice?.kind === 'effect-zone' && !immediate) session.confirmSelectFromList();
  }
  function disabled(id: number) {
    if (!choice || choice.selected.includes(id)) return false;
    return selection?.type === 'count' ? count >= selection.max : !session.keepPowerFits(id);
  }

</script>

{#if choice}
  <div class="choice" class:overlay data-board-choice={choice.kind} data-keep-exact={exact ? '' : undefined} data-keep-power={power ? '' : undefined}
    data-keep-exact-up-to={exact ? String(exact.minimumCount < exact.requiredCount) : undefined}>
    <div class="choice-banner">
      <strong>{heading}</strong>
      {#if source && overlay}<span class="source">{source}</span>{/if}
      <span class="status" class:immediate-status={immediate} aria-live="polite">{#if immediate}Elige un permanente en el campo{:else}{status}{#if choice.intent === 'keep'} · el resto se sacrifica{/if}{/if}</span>
    {#if exact?.keeperCounter}
      <span class="status">Cada permanente conservado recibe {exact.keeperCounter.count} contador(es) de {counterLabel(exact.keeperCounter.type)}.</span>
    {/if}
    {#if (exact?.chooserScope === 'forAll' || power?.chooserScope === 'forAll')}
      <span class="status">Eliges para el Jugador {(exact?.targetPlayer ?? power?.targetPlayer ?? 0) + 1}.</span>
    {/if}
    <details class="choice-list">
      <summary>Elegir de una lista</summary>
      <ul>
        {#each ids as id, i (id)}
          <li><button type="button" class="candidate" aria-pressed={choice.selected.includes(id)}
            disabled={session.busy || disabled(id)} data-board-choice-object={id} aria-label={`${verb}: ${labels[i] ?? `Permanente ${id}`}`} onclick={() => session.toggleBoardChoice(id)}>{labels[i] ?? `Permanente ${id}`}</button></li>
        {/each}
      </ul>
    </details>
    </div>
    <div class="choice-actions" use:avoidPileDisclosure>
    {#if !immediate}
      <button class="primary" type="button" disabled={session.busy || !ready} data-keep-exact-ready={exact ? ready : undefined} onclick={confirm}>
        {ready ? `Confirmar (${count})` : `Elige ${selection?.type === 'count' ? Math.max(0, selection.min - count) : 0} más`}
      </button>
    {/if}

    </div>
  </div>
{/if}

<style>
  .choice, .choice-banner, .choice-actions { display: grid; gap: 5px; }
  strong { font-size: .8rem; }
  /* TargetingOverlay.tsx: a click-through black/30 wash, with only the
     instruction and its actual controls receiving pointer events. */
  .overlay { position: fixed; inset: 0; z-index: var(--z-banner, 62); pointer-events: none; display: block; background: rgb(0 0 0 / 30%); }
  .overlay .choice-banner {
    position: absolute; top: 4px; left: 50%; transform: translateX(-50%);
    min-width: min(260px, calc(100vw - 100px)); max-width: calc(100vw - 100px);
    padding: 6px 16px; text-align: center; border-radius: 8px;
    background: rgb(17 24 39 / 90%); box-shadow: 0 0 0 1px rgb(255 255 255 / 10%), 0 8px 20px rgb(0 0 0 / 35%);
  }
  .overlay .choice-banner strong { font-size: 18px; line-height: 1.3; color: #22d3ee; }
  .overlay .choice-banner .source { color: #facc15; font-size: 12px; }
  .overlay .choice-banner .status { color: #cbd5e1; }
  .overlay .choice-banner .immediate-status { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  /* Phase's TargetingOverlay anchors confirmations above the hand row. The
     row height and portrait lifts below are the shared upstream CSS contract,
     not an independent per-viewport scale. */
  .overlay {
    --game-player-row-height: min(calc(.18 * (100dvh - var(--game-top-overlay-offset, 0px))), calc(150px * var(--screen-scale, 1)));
    --game-mobile-hand-lift: 0rem;
  }
  .overlay .choice-actions { position: absolute; left: 0; right: 0;
    bottom: calc(env(safe-area-inset-bottom) + var(--game-player-row-height) + var(--game-mobile-hand-lift) + .75rem);
    display: flex; flex-wrap: wrap; justify-content: center; gap: 1rem; padding: 0 .5rem; }
  .overlay .choice-actions > * { pointer-events: auto; }
  /* Accessible list is a disclosure attached to the instruction, never a
     floating card over the hand. The battlefield remains the primary surface. */
  .overlay .choice-list { pointer-events: auto; text-align: left; position: absolute;
    top: 100%; right: 0; width: min(260px, calc(100vw - 16px));
    background: rgb(17 24 39 / 96%); border-radius: 8px; }
  .overlay .choice-list:not([open]):not(:focus-within) {
    width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%);
  }
  .overlay .choice-list summary { justify-content: center; }
  .overlay .choice-list[open] { max-height: min(40dvh, 320px); overflow: auto; }
  @media (width < 64rem) and (orientation: portrait) {
    .overlay { --game-mobile-hand-lift: 1rem; --game-player-row-height: min(calc(.24 * (100dvh - var(--game-top-overlay-offset, 0px))), 190px); }
  }
  @media (width < 64rem) and (max-aspect-ratio: 10/11) { .overlay { --game-mobile-hand-lift: 3.25rem; } }
  @media (width < 64rem) and (orientation: portrait) and (max-height: 500px) { .overlay { --game-mobile-hand-lift: .75rem; } }
  .overlay .primary { padding: 6px 12px; }

  .status { font-size: .72rem; color: var(--ink-muted); }
  .primary, summary, .candidate { min-height: 44px; font: inherit; cursor: pointer; }
  .primary { border: 1px solid #14b8a6; border-radius: 8px; background: #07534c; color: #fff; font-weight: 700; }
  .primary:disabled { opacity: .55; cursor: not-allowed; }
  summary { display: flex; align-items: center; font-size: .72rem; }
  ul { list-style: none; display: grid; gap: 4px; padding: 0; margin: 0; }
  .candidate { width: 100%; color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 8px; text-align: left; }
  .candidate[aria-pressed='true'] { border-color: var(--accent); }
</style>
