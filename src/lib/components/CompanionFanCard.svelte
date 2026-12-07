<script lang="ts">
  import type { CompanionInfo } from '#lib/engine/types.ts';
  import { resolveCardImage } from '#lib/game/scryfall.ts';
  import { session } from '#lib/game/session.svelte.ts';

  let { companion }: { companion: CompanionInfo } = $props();
  const name = $derived(companion.card.card.name);
  const action = $derived(session.snapshot?.legal.actions.find(a => a.type === 'CompanionToHand'));
  const canActivate = $derived(Boolean(action && session.snapshot?.state.waiting_for.type === 'Priority' &&
    session.snapshot.state.priority_player === session.snapshot.viewer && !session.needsHandoff && !session.busy));
  let image = $state<string | null>(null);
  let start = $state<{ pointer: number; y: number } | null>(null);
  let suppressClick = false;
  $effect(() => {
    const face = companion.card.card;
    let cancelled = false;
    image = null;
    void resolveCardImage({ name: face.name, faceName: face.name, oracleId: face.scryfall_oracle_id ?? undefined,
      faceIndex: 0, kind: 'card', crop: 'normal', language: session.cardImageLanguage }).then(result => {
      if (!cancelled && result.status === 'ready') image = result.url;
    });
    return () => { cancelled = true; };
  });
  function activate() {
    // Re-read the global engine offer at activation time; never synthesize a
    // card/object action or derive legality from the printed card cost.
    const current = session.snapshot;
    const offer = current?.legal.actions.find(a => a.type === 'CompanionToHand');
    if (!current || !offer || current.state.waiting_for.type !== 'Priority' ||
      current.state.priority_player !== current.viewer || session.needsHandoff || session.busy) return;
    void session.dispatch(offer);
  }
  function pointerDown(e: PointerEvent) {
    if (!canActivate || e.button !== 0) return;
    start = { pointer: e.pointerId, y: e.clientY };
    e.currentTarget instanceof HTMLElement && e.currentTarget.setPointerCapture(e.pointerId);
  }
  function pointerUp(e: PointerEvent) {
    if (!start || start.pointer !== e.pointerId) return;
    const played = e.clientY - start.y < -20;
    start = null;
    if (played) { suppressClick = true; activate(); setTimeout(() => { suppressClick = false; }, 0); }
  }
  function click() {
    if (suppressClick) { suppressClick = false; return; }
    activate();
  }
</script>

<button type="button" class="companion" class:available={canActivate} aria-label={canActivate ? `Compañero ${name}, poner en la mano` : `Compañero ${name}`}
  aria-disabled={!canActivate} title={canActivate ? `Poner ${name} en la mano` : `Compañero: ${name}`}
  onclick={click} onpointerdown={pointerDown} onpointerup={pointerUp} onpointercancel={() => { start = null; }}>
  {#if image}<img src={image} alt="" draggable="false" onerror={() => { image = null; }} />{:else}<span class="fallback">{name}</span>{/if}
  <span class="badge">Compañero</span>
</button>

<style>
  .companion { display: block; position: relative; width: var(--card-w); aspect-ratio: 5 / 7; padding: 0; border-radius: 8px; border: 1px solid #a78bfa; background: #374151; color: #fff; overflow: visible; cursor: default; touch-action: none; }
  .companion.available { cursor: pointer; box-shadow: 0 0 0 2px #c084fc, 0 0 16px #a855f7; }
  img { width: 100%; height: 100%; object-fit: cover; border-radius: 7px; }
  .fallback { display: grid; height: 100%; place-items: center; padding: 6px; overflow-wrap: anywhere; font-size: .75rem; background: #493363; border-radius: 7px; }
  .badge { position: absolute; top: -5px; left: 50%; transform: translateX(-50%); border-radius: 3px; background: #7e22ce; padding: 2px 5px; font-size: .6rem; font-weight: 700; white-space: nowrap; }
</style>
