<script lang="ts">
  /** Phase's corner piles; the native dialog is a technology adaptation.
   * Only a face explicitly projected to the viewer may be resolved as art. */
  import { cardImageLookup, isHidden } from '#lib/game/cards.ts';
  import { resolveCardImage } from '#lib/game/scryfall.ts';
  import { directZoneAction, libraryTop, zoneSurfaceActions, zoneCount, zoneTop, ZONE_LABELS, type TableZone } from '#lib/game/zones.ts';
  import { session } from '#lib/game/session.svelte.ts';
  import ZoneViewer from './ZoneViewer.svelte';

  let { zone, playerId }: { zone: TableZone; playerId: number } = $props();
  let open = $state(false);
  const snapshot = $derived(session.snapshot);
  const count = $derived(zoneCount(snapshot, playerId, zone));
  const top = $derived.by(() => {
    if (zone === 'exile') return undefined; // Phase's exile pile is an abstract zone tile.
    if (zone === 'graveyard') {
      const object = zoneTop(snapshot, playerId, zone);
      return object && !isHidden(object) ? object : undefined;
    }
    // Phase's library top is index zero, never the first *revealed* card in an
    // otherwise hidden list. Do not infer or request a hidden card's image.
    const object = libraryTop(snapshot, playerId);
    return object?.display_visible_to_viewer === true ? object : undefined;
  });
  const libraryObject = $derived(zone === 'library' ? libraryTop(snapshot, playerId) : undefined);
  const libraryActions = $derived(libraryObject ? zoneSurfaceActions(snapshot, libraryObject.id) : []);
  const canOpen = $derived(zone !== 'library' || Boolean(top));
  const canInteract = $derived(canOpen || libraryActions.length > 0);
  const label = $derived(`${ZONE_LABELS[zone]} de Jugador ${playerId + 1}`);
  function activate() {
    if (canOpen) { open = true; return; }
    if (!libraryObject || !libraryActions.length) return;
    const action = directZoneAction(snapshot, libraryObject.id);
    if (action) void session.dispatch(action);
    else session.selected = libraryObject.id;
  }
  let imageUrl = $state<string | null>(null);
  $effect(() => {
    const object = top;
    imageUrl = null;
    if (!object) return;
    let cancelled = false;
    void resolveCardImage({ ...cardImageLookup(object), crop: 'normal' }).then(result => {
      if (!cancelled && result.status === 'ready') imageUrl = result.url;
    });
    return () => { cancelled = true; };
  });
</script>

{#if count > 0}
  <button
    type="button"
    class="pile" class:library={zone === 'library'} class:graveyard={zone === 'graveyard'} class:exile={zone === 'exile'}
    data-zone-owner={playerId}
    data-zone-pile={zone}
    data-count={count}
    disabled={!canInteract}
    aria-haspopup={canOpen ? 'dialog' : undefined}
    aria-expanded={canOpen ? open : undefined}
    aria-label={`${top ? `${top.name} ${count} · ` : ''}${ZONE_LABELS[zone]} ${count} · ${label}${canOpen ? '. Abrir' : ''}`}
    title={top ? `${label}: ${top.name}` : label}
    onclick={activate}
  >
    {#if zone !== 'exile'}
      {#each Array.from({ length: Math.min(count - 1, zone === 'library' ? 4 : 3) }) as _, i}
        <span class="layer" aria-hidden="true" style:bottom={`${(i + 1) * 3}px`} style:left={`${(i + 1) * (zone === 'library' ? 1 : -1)}px`}></span>
      {/each}
    {/if}
    <span class="face" aria-hidden="true">
      {#if zone === 'exile'}
        <span class="exile-label">Exilio</span>
      {:else if top}
        {#if imageUrl}<img src={imageUrl} alt="" onerror={() => {imageUrl=null;}} />
        {:else}<span class="fallback-name">{top.name}</span>{/if}
      {:else if zone === 'library'}
        <span class="card-back"><span></span></span>
      {/if}
    </span>
    <span class="pile-count" aria-hidden="true">{count}</span>
  </button>
{/if}

{#if open}
  <ZoneViewer {zone} {playerId} onclose={() => { open = false; }} />
{/if}

<style>
  .pile { position:relative; display:block; padding:0; flex:none; cursor:pointer; border:0; background:transparent;
    width:clamp(45px, 4.5vw, 70px); height:clamp(63px, 6.3vw, 98px); }
  .pile:disabled { cursor:default; }
  .layer { position:absolute; width:100%; height:100%; border-radius:8px; border:1px solid #374151; background:#1f2937; pointer-events:none; }
  .face { position:relative; display:block; width:100%; height:100%; overflow:hidden; border:1px solid #4b5563;
    border-radius:8px; background:#1f2937; box-shadow:0 4px 6px #0005; }
  .face img { width:100%; height:100%; display:block; object-fit:cover; }
  .fallback-name { display:block; padding:8px; color:#f3f4f6; font-size:12px; font-weight:600; line-height:1.25; text-align:left; overflow:hidden; }
  .card-back { display:block; width:100%; height:100%; padding:6%; background:#17191d; }
  .card-back span { display:block; width:100%; height:100%; border-radius:8%; border:1px solid rgb(100 116 139 / 40%);
    background:radial-gradient(circle at center,#344055 0%,#1e293b 38%,#080b12 75%); box-shadow:inset 0 0 0 2px rgb(255 255 255 / 4%); }
  .exile .face { display:grid; place-items:center; border-color:rgb(99 102 241 / 40%);
    background:radial-gradient(circle at 50% 50%, rgb(139 92 246 / 30%), transparent 50%), radial-gradient(ellipse at center, rgb(99 102 241 / 25%) 0%, rgb(15 10 30 / 95%) 70%); }
  .exile-label { color:rgb(165 180 252 / 80%); font-size:min(10px, 0.24 * 38px); font-weight:700; letter-spacing:.05em; text-transform:uppercase; }
  .pile-count { position:absolute; right:-4px; bottom:-4px; z-index:10; display:grid; place-items:center; width:20px; height:20px;
    border:1px solid #4b5563; border-radius:50%; background:#111827; color:#d1d5db; font-size:9px; font-weight:700; }
  .exile .pile-count { border-color:rgb(99 102 241 / 60%); background:#1e1b4b; color:#c7d2fe; }
  @media (width < 64rem) { .pile { width:38px; height:53px; } }
</style>
