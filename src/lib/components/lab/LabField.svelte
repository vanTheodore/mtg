<script lang="ts">
  /**
   * UX-BOARD 2.0 · campo de batalla adaptativo.
   *
   * Filas por clase (criaturas · otros · tierras), grupo de fichas idénticas y
   * desbordamiento agrupado: cuando una fila no cabe, se muestran las primeras
   * y una ficha «+N» **seleccionable** que despliega el resto. No se oculta
   * información: se agrupa y se abre.
   *
   * La densidad la decide el espacio disponible (`limit`), no una constante.
   */
  import LabCard from './LabCard.svelte';
  import type { GameObject } from '#lib/engine/types.ts';

  let {
    objects = [] as GameObject[],
    owner = 0,
    label = '',
    width = 96,
    limit = 8,
    onselect = () => {}
  }: {
    objects?: GameObject[];
    owner?: number;
    label?: string;
    width?: number;
    limit?: number;
    onselect?: (id: number) => void;
  } = $props();

  const mine = $derived(objects.filter((object) => object.controller === owner));
  const coreOf = (object: GameObject) => (object.card_types?.core_types ?? []) as string[];
  const isLand = (object: GameObject) => coreOf(object).includes('Land');
  const isCreature = (object: GameObject) => coreOf(object).includes('Creature') && !isLand(object);

  type Group = { key: string; items: GameObject[] };
  function groupTokens(list: GameObject[]): Group[] {
    const groups = new Map<string, GameObject[]>();
    const singles: Group[] = [];
    for (const object of list) {
      const token = object.display_source === 'Token' || (object.name ?? '').includes('Token');
      if (!token) { singles.push({ key: `o${object.id}`, items: [object] }); continue; }
      const key = `${object.name}|${object.power}/${object.toughness}`;
      groups.set(key, [...(groups.get(key) ?? []), object]);
    }
    const merged = [...groups.entries()].map(([key, items]) => ({ key, items }));
    return [...singles, ...merged];
  }

  const creatures = $derived(groupTokens(mine.filter(isCreature)));
  const others = $derived(groupTokens(mine.filter((o) => !isCreature(o) && !isLand(o))));
  const lands = $derived(groupTokens(mine.filter(isLand)));

  let openRow = $state<string | null>(null);
  function shown(groups: Group[], row: string): { groups: Group[]; hidden: number } {
    if (openRow === row || groups.length <= limit) return { groups, hidden: 0 };
    return { groups: groups.slice(0, Math.max(1, limit)), hidden: groups.length - Math.max(1, limit) };
  }
  const total = $derived(mine.length);
</script>

<section class="field" data-field-owner={owner} data-field-total={total} aria-label={label}>
  <header>
    <span class="seat">J{owner + 1}</span>
    <span class="label">{label}</span>
    <span class="count">{total}</span>
  </header>

  {#if total === 0}
    <p class="empty">Campo vacío</p>
  {:else}
    {@const rows = [
      { id: 'creatures', name: 'Criaturas', groups: creatures },
      { id: 'others', name: 'Otros', groups: others },
      { id: 'lands', name: 'Tierras', groups: lands }
    ].filter((row) => row.groups.length)}
    {#each rows as row (row.id)}
      {@const view = shown(row.groups, row.id)}
      <div class="row" data-row={row.id}>
        <span class="row-label">{row.name}<em>{row.groups.length}</em></span>
        <div class="lane">
          {#each view.groups as group (group.key)}
            <div class="group" class:many={group.items.length > 1}>
              <LabCard object={group.items[0]} {width} {onselect} />
              {#if group.items.length > 1}<span class="stack-badge">×{group.items.length}</span>{/if}
            </div>
          {/each}
          {#if view.hidden > 0}
            <button type="button" class="more" style="--w: {width}px; --h: {Math.round(width * 1.4)}px"
              onclick={() => (openRow = row.id)} aria-label={`Ver ${view.hidden} más en ${row.name}`}>
              <span>+{view.hidden}</span>
              <small>{row.name.toLowerCase()}</small>
            </button>
          {:else if openRow === row.id && row.groups.length > limit}
            <button type="button" class="more" style="--w: {width}px; --h: {Math.round(width * 1.4)}px"
              onclick={() => (openRow = null)} aria-label={`Plegar ${row.name}`}>
              <span>−</span><small>plegar</small>
            </button>
          {/if}
        </div>
      </div>
    {/each}
  {/if}
</section>

<style>
  .field { display: grid; gap: .35rem; align-content: start; min-width: 0; }
  header { display: flex; align-items: center; gap: .45rem; }
  .seat {
    font-size: 10px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase;
    color: #9ae6d8; border: 1px solid #24463f; background: #102a26; border-radius: 6px; padding: 1px 5px;
  }
  .label { font-size: 11px; color: #93a4bd; }
  .count { margin-left: auto; font-size: 11px; color: #b8c6dc; font-variant-numeric: tabular-nums; }
  .empty { margin: 0; font-size: 11px; color: #64748b; }
  .row { display: grid; grid-template-columns: 68px minmax(0, 1fr); gap: .4rem; align-items: start; }
  .row-label {
    font-size: 9.5px; color: #7f93b0; text-transform: uppercase; letter-spacing: .06em;
    padding-top: 4px; display: flex; gap: .25rem; align-items: baseline;
  }
  .row-label em { font-style: normal; color: #b8c6dc; }
  .lane { display: flex; gap: .3rem; flex-wrap: wrap; align-items: flex-start; }
  .group { position: relative; }
  .stack-badge {
    position: absolute; right: -4px; bottom: 16px; z-index: 2;
    background: #0b1220; border: 1px solid #2a3a55; border-radius: 999px;
    font-size: 9px; font-weight: 700; padding: 0 4px; color: #cfe0f7;
  }
  .more {
    width: var(--w); height: var(--h); border-radius: 9px;
    border: 1px dashed #2f425f; background: #101a2c; color: #b8c6dc;
    display: grid; place-items: center; align-content: center; gap: 2px; cursor: pointer;
  }
  .more span { font-size: 18px; font-weight: 700; }
  .more small { font-size: 9px; color: #7f93b0; }
</style>
