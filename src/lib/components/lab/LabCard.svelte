<script lang="ts">
  /**
   * UX-BOARD 2.0 · carta de tablero a escala de mesa.
   *
   * Deliberadamente no reutiliza `BoardCard` (148 px, pensada para el tablero
   * legacy): aquí la carta es una **ficha de mesa** con la información que se
   * lee a distancia —color, nombre, P/T, estado— y nada más. El texto completo
   * vive en la inspección, no aquí.
   */
  import type { GameObject } from '#lib/engine/types.ts';

  let {
    object,
    width = 96,
    compact = false,
    onselect = () => {}
  }: {
    object: GameObject;
    width?: number;
    compact?: boolean;
    onselect?: (id: number) => void;
  } = $props();

  const core = $derived((object.card_types?.core_types ?? []) as string[]);
  const kind = $derived(
    core.includes('Planeswalker') ? 'pw'
      : core.includes('Creature') ? 'creature'
      : core.includes('Land') ? 'land'
      : core.includes('Battle') ? 'battle'
      : 'other'
  );
  const isToken = $derived(object.display_source === 'Token' || (object.name ?? '').includes('Token'));
  const tapped = $derived(!!object.tapped);
  const stats = $derived(
    typeof object.power === 'number' && typeof object.toughness === 'number' ? `${object.power}/${object.toughness}` : null
  );
  function readLoyalty(source: unknown): number | null {
    const raw = (source as { loyalty?: unknown } | null)?.loyalty;
    return typeof raw === 'number' ? raw : null;
  }
  const loyalty = $derived(readLoyalty(object));
  const height = $derived(Math.round(width * 1.4));

  function activate() {
    if (typeof object.id === 'number') onselect(object.id);
  }
</script>

<button
  type="button"
  class="tile"
  class:tapped
  class:compact
  data-kind={kind}
  data-object-id={object.id}
  data-tapped={tapped ? 'true' : 'false'}
  aria-label={`${object.name ?? 'Carta'}${stats ? ` ${stats}` : ''}${tapped ? ', girada' : ''}`}
  style="--w: {width}px; --h: {height}px"
  onclick={activate}
>
  <span class="frame">
    <span class="name">{object.name ?? 'Carta'}</span>
    {#if !compact}
      <span class="type">
        {kind === 'creature' ? 'Criatura' : kind === 'land' ? 'Tierra' : kind === 'pw' ? 'Planeswalker' : kind === 'battle' ? 'Batalla' : 'Permanente'}
        {#if isToken}<span class="badge">ficha</span>{/if}
      </span>
    {/if}
    <span class="art" aria-hidden="true"></span>
    <span class="bottom">
      {#if stats}<span class="pt">{stats}</span>{:else if loyalty !== null}<span class="pt">{loyalty}</span>{/if}
      {#if tapped}<span class="state">girada</span>{/if}
    </span>
  </span>
</button>

<style>
  .tile {
    width: var(--w); height: var(--h);
    padding: 0; border: 0; background: transparent; color: inherit;
    cursor: pointer; border-radius: 9px;
    transition: transform 120ms ease, box-shadow 120ms ease;
  }
  .tile:hover { transform: translateY(-2px); }
  .frame {
    display: grid; grid-template-rows: auto auto minmax(0, 1fr) auto;
    width: 100%; height: 100%; box-sizing: border-box;
    border: 1px solid #2a3a55; border-radius: 9px;
    background: linear-gradient(180deg, #16223a 0%, #101a2c 100%);
    box-shadow: 0 1px 0 rgb(255 255 255 / 4%) inset, 0 6px 14px rgb(0 0 0 / 28%);
    overflow: hidden; text-align: left;
  }
  .tile[data-kind='creature'] .frame { border-color: #3f6f4f; }
  .tile[data-kind='land'] .frame { border-color: #4a5a3a; }
  .tile[data-kind='pw'] .frame { border-color: #6b4f8f; }
  .tile[data-kind='battle'] .frame { border-color: #8f5a4f; }
  .name {
    display: block; padding: 3px 5px 1px;
    font-size: 10.5px; font-weight: 700; line-height: 1.15;
    color: #e8eefb; overflow: hidden; display: -webkit-box;
    line-clamp: 2; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
  }
  .type {
    padding: 0 5px 2px; font-size: 8.5px; color: #93a4bd;
    display: flex; gap: 3px; align-items: center;
  }
  .badge {
    border: 1px solid #2a3a55; border-radius: 999px; padding: 0 3px;
    font-size: 7.5px; color: #b8c6dc;
  }
  .art { background: radial-gradient(120% 80% at 30% 10%, #1e2d49 0%, #121d31 70%); }
  .bottom {
    display: flex; align-items: center; justify-content: flex-end; gap: 4px;
    padding: 2px 5px 3px; min-height: 14px;
  }
  .pt {
    margin-left: auto; font-size: 11px; font-weight: 800; font-variant-numeric: tabular-nums;
    color: #f4f8ff; background: rgb(8 14 24 / 70%); border-radius: 4px; padding: 0 4px;
  }
  .state { margin-left: auto; font-size: 8px; color: #93a4bd; }
  .tile.tapped .frame { transform: rotate(9deg); border-color: #55637d; }
  .tile.tapped { filter: saturate(.75); }
  .tile.compact .name { font-size: 9.5px; line-clamp: 1; -webkit-line-clamp: 1; }
</style>
