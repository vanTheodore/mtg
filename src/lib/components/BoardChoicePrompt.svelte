<script lang="ts">
  import { session } from '#lib/game/session.svelte.ts';
  import { counterLabel, distinctTargetLabels, objectTarget } from '#lib/game/interaction.ts';

  const choice = $derived(session.boardChoice);
  const exact = $derived(session.keepExactPrompt);
  const power = $derived(session.keepPowerPrompt);
  const ids = $derived(choice?.eligible ?? []);
  const labels = $derived(distinctTargetLabels(ids.map(objectTarget), session.snapshot?.state.objects ?? {}));
  const count = $derived(choice?.selected.length ?? 0);
  const total = $derived(session.keepPowerTotal);
  const heading = $derived(exact
    ? exact.minimumCount === exact.requiredCount ? `Conserva ${exact.requiredCount}`
      : exact.minimumCount === 0 ? `Conserva hasta ${exact.requiredCount}`
      : `Conserva entre ${exact.minimumCount} y ${exact.requiredCount}`
    : `Conserva hasta ${power?.cap ?? 0} de fuerza`);
  const ready = $derived(exact ? session.keepExactReady : Boolean(power));
  const status = $derived(exact ? `${count} / ${exact.requiredCount}` : `${total ?? '?'} / ${power?.cap ?? 0}`);
  function confirm() {
    if (choice?.kind === 'keep-exact') session.confirmKeepExact();
    else if (choice?.kind === 'keep-power') session.confirmKeepPower();
  }
  function disabled(id: number) {
    if (!choice || choice.selected.includes(id)) return false;
    return choice.kind === 'keep-exact' ? count >= (exact?.requiredCount ?? 0) : !session.keepPowerFits(id);
  }
</script>

{#if choice}
  <div class="choice" data-board-choice={choice.kind} data-keep-exact={exact ? '' : undefined} data-keep-power={power ? '' : undefined}
    data-keep-exact-up-to={exact ? String(exact.minimumCount < exact.requiredCount) : undefined}>
    <strong>{heading}</strong>
    <span class="status" aria-live="polite">{status} · el resto se sacrifica</span>
    {#if exact?.keeperCounter}
      <span class="status">Cada permanente conservado recibe {exact.keeperCounter.count} contador(es) de {counterLabel(exact.keeperCounter.type)}.</span>
    {/if}
    {#if (exact?.chooserScope === 'forAll' || power?.chooserScope === 'forAll')}
      <span class="status">Eliges para el Jugador {(exact?.targetPlayer ?? power?.targetPlayer ?? 0) + 1}.</span>
    {/if}
    <button class="primary" type="button" disabled={session.busy || !ready} data-keep-exact-ready={exact ? ready : undefined} onclick={confirm}>
      {ready ? `Confirmar (${count})` : `Elige ${session.keepExactRemaining} más`}
    </button>
    <details>
      <summary>Elegir de una lista</summary>
      <ul>
        {#each ids as id, i (id)}
          <li><button type="button" class="candidate" aria-pressed={choice.selected.includes(id)}
            disabled={session.busy || disabled(id)} data-board-choice-object={id} onclick={() => session.toggleBoardChoice(id)}>{labels[i] ?? `Permanente ${id}`}</button></li>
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
