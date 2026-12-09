<script lang="ts">
  import { session } from '#lib/game/session.svelte.ts';
</script>

{#if session.transportUncertain}
  <div class="recovery" data-transport-recovery role="status">
    <span>El resultado de la última acción es incierto. Actualiza el estado antes de continuar; no se reenviará la acción.</span>
    <button type="button" disabled={session.busy} onclick={() => session.reconcileUncertainAction()}>
      Actualizar estado
    </button>
  </div>
{/if}

<style>
  .recovery { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem; padding: 0.6rem 0.8rem; border: 1px solid #fbbf24; border-radius: 10px; background: #38230b; color: #fef3c7; font-size: 0.85rem; }
  button { padding: 0.4rem 0.7rem; border: 1px solid #fbbf24; border-radius: 6px; background: #fef3c7; color: #38230b; font-weight: 700; cursor: pointer; }
  button:disabled { opacity: 0.6; cursor: wait; }
</style>
