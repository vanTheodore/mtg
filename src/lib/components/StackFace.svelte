<script lang="ts">
  import { cardImageLookup, type CardImageLookup } from '#lib/game/cards.ts';
  import { resolveCardImage } from '#lib/game/scryfall.ts';
  import { session } from '#lib/game/session.svelte.ts';
  import type { DisplayStackRow } from '#lib/game/stackView.ts';

  let { row }: { row: DisplayStackRow } = $props();
  let resolved = $state<{ key: string; url: string } | null>(null);
  // A stable descriptor avoids reloading art on every snapshot. The derived
  // URL stops matching immediately if the viewer loses visibility, even
  // before an asynchronous lookup or its cleanup runs.
  const imageKey = $derived(row.source ? JSON.stringify({ ...cardImageLookup(row.source), crop: 'normal', language: session.cardImageLanguage }) : null);
  const image = $derived(imageKey && resolved?.key === imageKey ? resolved.url : null);
  // Drop the previous presentation key as soon as the filtered identity or
  // visibility changes; hiding the <img> alone would retain its private name.
  $effect.pre(() => {
    const key = imageKey;
    if (resolved && resolved.key !== key) resolved = null;
  });
  $effect(() => {
    const key = imageKey;
    if (!key) return;
    let cancelled = false;
    void resolveCardImage(JSON.parse(key) as CardImageLookup).then((result) => {
      if (!cancelled && imageKey === key && result.status === 'ready') resolved = { key, url: result.url };
    });
    return () => { cancelled = true; };
  });
</script>

<span class="face" aria-hidden="true">
  {#if image}<img src={image} alt="" onerror={() => resolved = null} />{/if}
  <span class="face-title">{row.name}</span>
  {#if row.source || row.type}<span class="controller">♙ {row.controller === session.snapshot?.viewer ? 'Tú' : `Jugador ${row.controller + 1}`}</span>{/if}
  {#if row.type === 'Spell' && row.targets.length}<span class="targets">◎ {row.targets.map(t => t.label).join(', ')}</span>{/if}
  {#if row.type === 'Spell' && row.revealed.length}<span class="revealed" data-stack-revealed-chip>Reveladas: {row.revealed.join(', ')}</span>{/if}
</span>

<style>
  .face { display:block; position:absolute; inset:0; overflow:hidden; border:1px solid #475569; border-left:3px solid #22d3ee; border-radius:7px; background:#1e293b; color:#f1f5f9; text-align:left; box-shadow:0 5px 12px rgb(0 0 0 / 35%); }
  img { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; }
  .face-title { position:absolute; left:7px; right:7px; top:6px; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; font-size:var(--stack-name-font, 11px); line-height:1.2; font-weight:700; text-shadow:0 1px 3px #000; }
  .controller { position:absolute; top:25px; left:7px; max-width:65%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; border-radius:999px; padding:2px 6px; background:#22d3ee; color:#082f49; font-size:10px; font-weight:700; }
  .targets, .revealed { position:absolute; top:53px; right:5px; max-width:80%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; padding:3px 5px; border-radius:4px; border:1px solid #0891b2; background:#082f49; color:#cffafe; font-size:10px; font-weight:700; }
  .revealed { top:80px; left:6px; right:auto; background:#422006; border-color:#a16207; color:#fef3c7; }
</style>
