<script lang="ts">
  /** Mirrored Phase hand fan. Hidden faces never participate in presentation. */
  import { onMount } from 'svelte';
  import { computeOpponentHandFanGeometry } from '#lib/ui/fan-geometry.ts';
  import { session } from '#lib/game/session.svelte.ts';
  import type { GameObject } from '#lib/engine/types.ts';

  let { objects, player }: { objects: GameObject[]; player: number } = $props();
  let viewportWidth = $state(typeof window === 'undefined' ? 320 : window.innerWidth);
  let viewportHeight = $state(typeof window === 'undefined' ? 844 : window.innerHeight);
  onMount(() => {
    const sync = () => { viewportWidth = window.innerWidth; viewportHeight = window.innerHeight; };
    window.addEventListener('resize', sync);
    sync();
    return () => window.removeEventListener('resize', sync);
  });
  const layout = $derived(computeOpponentHandFanGeometry({count: objects.length, viewportWidth, viewportHeight, userScale: session.cardScale}));
</script>

{#if objects.length}
  <div class="rival-hand" role="group" aria-label={`Mano del Jugador ${player + 1} (${objects.length})`}>
    <div class="fan" style:width={`${layout.totalWidth}px`}>
      {#each objects as obj, i (obj.id)}
        {@const pose = layout.poses[i]}
        {@const revealed = obj.display_visible_to_viewer === true && Boolean(obj.name)}
        <div class="mini-back" class:revealed role="img" aria-label={revealed ? obj.name : 'Carta oculta'}
          style:width={`${layout.cardWidth}px`} style:height={`${layout.cardHeight}px`} style:--back-padding={`${layout.cardWidth * .06}px`}
          style:left={`${(layout.totalWidth - layout.cardWidth) / 2 + (pose?.xPx ?? 0)}px`}
          style:transform={`translateY(${pose?.yArcPx ?? 0}px) rotate(${pose?.angleDeg ?? 0}deg)`}
          style:z-index={i}>
          {#if revealed}<span class="mini-revealed-name">{obj.name}</span>{:else}<span class="back-inner" aria-hidden="true"></span>{/if}
        </div>
      {/each}
    </div>
    {#if objects.length > 5}<span class="fan-count" aria-hidden="true">{objects.length}</span>{/if}
  </div>
{/if}

<style>
  .rival-hand { display:flex; justify-content:center; align-items:flex-start; overflow:visible; }
  .fan { position:relative; flex:none; height:0; }
  .mini-back { position:absolute; top:0; box-sizing:border-box; display:grid; place-items:center; overflow:hidden;
    border-radius:8px; border:1px solid #4b5563; padding:var(--back-padding); background:#17191d; box-shadow:0 4px 6px rgb(0 0 0 / 35%); }
  .back-inner { display:block; width:100%; height:100%; border-radius:8%; border:1px solid rgb(100 116 139 / 40%);
    background:radial-gradient(circle at center,#344055 0%,#1e293b 38%,#080b12 75%); box-shadow:inset 0 0 0 2px rgb(255 255 255 / 4%); }
  .mini-back.revealed { padding:2px; background:#374151; color:#e5e7eb; }
  .mini-revealed-name { font-size:.55rem; line-height:1.05; text-align:center; overflow:hidden; }
  .fan-count { margin-left:8px; border-radius:4px; padding:2px 6px; background:#374151; color:#d1d5db; font-size:.75rem; font-weight:500; }
</style>
