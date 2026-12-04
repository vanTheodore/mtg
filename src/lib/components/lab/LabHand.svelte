<script lang="ts">
  /**
   * UX-BOARD 2.0 · mano que responde a su tamaño.
   *
   *  - `fan`   escritorio ancho: solape creciente, sin etiquetas repetidas;
   *  - `tray`  bandeja con desplazamiento horizontal y margen inicial;
   *  - `pager` móvil: tres cartas visibles y paginador.
   *
   * La carta es la misma ficha que en el tablero (`LabCard`), así que la mano y
   * la mesa hablan el mismo idioma visual.
   */
  import LabCard from './LabCard.svelte';
  import type { GameObject } from '#lib/engine/types.ts';

  let {
    objects = [] as GameObject[],
    title = 'Mano',
    mode = 'tray',
    width = 92,
    onselect = () => {}
  }: {
    objects?: GameObject[];
    title?: string;
    mode?: 'fan' | 'tray' | 'pager';
    width?: number;
    onselect?: (id: number) => void;
  } = $props();

  let page = $state(0);
  const perPage = 3;
  const pages = $derived(Math.max(1, Math.ceil(objects.length / perPage)));
  const visible = $derived(mode === 'pager'
    ? objects.slice(page * perPage, page * perPage + perPage)
    : objects);
  const overlap = $derived(mode === 'fan' ? Math.round(width * (objects.length > 7 ? 0.3 : 0.2)) : 0);

  function move(delta: number) {
    page = Math.min(pages - 1, Math.max(0, page + delta));
  }
</script>

<section class="hand" data-hand-mode={mode} data-hand-count={objects.length} aria-label={title}>
  <header>
    <span class="title">{title}</span>
    <span class="count">{objects.length}</span>
    {#if mode === 'pager' && objects.length > perPage}
      <span class="pager">
        <button type="button" aria-label="Cartas anteriores" disabled={page === 0} onclick={() => move(-1)}>‹</button>
        <span>{page + 1} / {pages}</span>
        <button type="button" aria-label="Cartas siguientes" disabled={page >= pages - 1} onclick={() => move(1)}>›</button>
      </span>
    {/if}
  </header>

  {#if !objects.length}
    <p class="empty">Mano vacía</p>
  {:else if mode === 'fan'}
    <div class="fan" style="--w: {width}px; --overlap: {overlap}px">
      {#each visible as object, i (object.id)}
        <span class="fan-card" style="--i: {i}; z-index: {i + 1}">
          <LabCard {object} {width} compact {onselect} />
        </span>
      {/each}
    </div>
  {:else}
    <div class="lane">
      {#each visible as object (object.id)}
        <LabCard {object} {width} {onselect} />
      {/each}
    </div>
  {/if}
</section>

<style>
  .hand { display: grid; gap: .25rem; min-width: 0; }
  header { display: flex; align-items: center; gap: .4rem; }
  .title { font-size: 9.5px; text-transform: uppercase; letter-spacing: .07em; color: #7f93b0; }
  .count { font-size: 10px; color: #b8c6dc; }
  .pager { margin-left: auto; display: flex; align-items: center; gap: .2rem; font-size: 10px; color: #b8c6dc; }
  .pager button {
    width: 44px; height: 44px; border-radius: 10px; border: 1px solid #2a3a55;
    background: #121c2e; color: #e6edf7; font-size: 14px; cursor: pointer;
  }
  .pager button:disabled { opacity: .4; }
  .empty { margin: 0; font-size: 11px; color: #64748b; }
  .lane {
    display: flex; gap: .25rem; overflow-x: auto; overflow-y: hidden;
    padding: .1rem .2rem .3rem; scrollbar-width: thin;
  }
  .fan {
    display: flex; justify-content: center; padding: .2rem .4rem .4rem;
    overflow: hidden;
  }
  .fan-card { margin-left: calc(var(--overlap) * -1); }
  .fan-card:first-child { margin-left: 0; }
  .fan-card :global(.tile) { transform: rotate(calc((var(--i) - 4) * 1.1deg)); }
</style>
