<script lang="ts">
  import { session } from '#lib/game/session.svelte.ts';
  import { boardChoiceVerb } from '#lib/game/board-choice.ts';
  import { counterLabel, distinctTargetLabels, objectTarget } from '#lib/game/interaction.ts';

  const choice = $derived(session.boardChoice);
  const exact = $derived(session.keepExactPrompt);
  const power = $derived(session.keepPowerPrompt);
  const ids = $derived(choice?.eligible ?? []);
  const labels = $derived(distinctTargetLabels(ids.map(objectTarget), session.snapshot?.state.objects ?? {}));
  const count = $derived(choice?.selected.length ?? 0);
  const total = $derived(session.keepPowerTotal);
  const verb = $derived(choice ? boardChoiceVerb(choice.intent) : 'elegir');
  const selection = $derived(choice?.selection);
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
  <div class="choice" data-board-choice={choice.kind} data-keep-exact={exact ? '' : undefined} data-keep-power={power ? '' : undefined}
    data-keep-exact-up-to={exact ? String(exact.minimumCount < exact.requiredCount) : undefined}>
    <strong>{heading}</strong>
    <span class="status" aria-live="polite">{#if immediate}Elige un permanente en el campo{:else}{status}{#if choice.intent === 'keep'} · el resto se sacrifica{/if}{/if}</span>
    {#if exact?.keeperCounter}
      <span class="status">Cada permanente conservado recibe {exact.keeperCounter.count} contador(es) de {counterLabel(exact.keeperCounter.type)}.</span>
    {/if}
    {#if (exact?.chooserScope === 'forAll' || power?.chooserScope === 'forAll')}
      <span class="status">Eliges para el Jugador {(exact?.targetPlayer ?? power?.targetPlayer ?? 0) + 1}.</span>
    {/if}
    {#if !immediate}
      <button class="primary" type="button" disabled={session.busy || !ready} data-keep-exact-ready={exact ? ready : undefined} onclick={confirm}>
        {ready ? `Confirmar (${count})` : `Elige ${selection?.type === 'count' ? Math.max(0, selection.min - count) : 0} más`}
      </button>
    {/if}
    <details>
      <summary>Elegir de una lista</summary>
      <ul>
        {#each ids as id, i (id)}
          <li><button type="button" class="candidate" aria-pressed={choice.selected.includes(id)}
            disabled={session.busy || disabled(id)} data-board-choice-object={id} aria-label={`${verb}: ${labels[i] ?? `Permanente ${id}`}`} onclick={() => session.toggleBoardChoice(id)}>{labels[i] ?? `Permanente ${id}`}</button></li>
        {/each}
      </ul>
    </details>
  </div>
{/if}

<style>
  .choice { display: grid; gap: 5px; }
  strong { font-size: .8rem; }
  .status { font-size: .72rem; color: var(--ink-muted); }
  .primary, summary, .candidate { min-height: 44px; font: inherit; cursor: pointer; }
  .primary { border: 1px solid #14b8a6; border-radius: 8px; background: #07534c; color: #fff; font-weight: 700; }
  .primary:disabled { opacity: .55; cursor: not-allowed; }
  summary { display: flex; align-items: center; font-size: .72rem; }
  ul { list-style: none; display: grid; gap: 4px; padding: 0; margin: 0; }
  .candidate { width: 100%; color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 8px; text-align: left; }
  .candidate[aria-pressed='true'] { border-color: var(--accent); }
</style>
