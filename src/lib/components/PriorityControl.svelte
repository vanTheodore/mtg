<script lang="ts">
  /** Phase controls/PriorityControl: preference, not a pass action. */
  import { session } from '#lib/game/session.svelte.ts';
  import type { PriorityMode } from '#lib/game/priority.ts';

  const options: { value: PriorityMode | 'FullControl'; label: string; description: string }[] = [
    { value: 'FullControl', label: 'Control total', description: 'Conserva todas tus ventanas de prioridad durante esta partida.' },
    { value: 'Standard', label: 'Normal', description: 'Phase recomienda las ventanas que se pueden pasar.' },
    { value: 'SkipLowUseWindows', label: 'Menos paradas', description: 'Phase puede omitir ventanas de poco uso.' },
    { value: 'AutoPass', label: 'Pase automático', description: 'Phase recomienda pasar automáticamente respetando tus paradas.' }
  ];
  let pinned = $state(false);
  let hovered = $state(false);
  let root = $state<HTMLElement>();
  const open = $derived(pinned || hovered);
  const infoId = $props.id();
  const selected = $derived(options.find(o => o.value === session.effectivePriorityMode)!);

  function select(value: PriorityMode | 'FullControl') {
    if (value === 'FullControl') session.setFullControl(true);
    else session.setPriorityMode(value);
  }
  function key(event: KeyboardEvent) {
    if (event.key === ' ' || event.key === 'Enter') event.stopPropagation();
  }
  $effect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root?.contains(event.target)) { pinned = false; hovered = false; }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.stopPropagation(); pinned = false; hovered = false; }
    };
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', escape, true);
    return () => { document.removeEventListener('pointerdown', outside, true); window.removeEventListener('keydown', escape, true); };
  });
</script>

<div class="priority-control" data-testid="priority-control" bind:this={root}>
  <div class="segments" role="group" aria-label="Modo de prioridad" aria-describedby={`${infoId}-selected`}>
    {#each options as option (option.value)}
      <button type="button" class:selected={session.effectivePriorityMode === option.value}
        class:full={option.value === 'FullControl'} aria-pressed={session.effectivePriorityMode === option.value}
        aria-label={option.label} title={option.label} onkeydown={key} onclick={() => select(option.value)}>
        <span class="label">{option.label}</span>
        <svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          {#if option.value === 'FullControl'}
            <path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V12 M11 11.5V4a1.5 1.5 0 0 1 3 0v7.5 M14 11V5.5a1.5 1.5 0 0 1 3 0V12 M17 11.5a1.5 1.5 0 0 1 3 0V16a6 6 0 0 1-6 6h-2a6 6 0 0 1-4.6-2.2L5 15.5a1.6 1.6 0 0 1 2.4-2.1L8 14" />
          {:else if option.value === 'Standard'}<path d="M7 5l12 7-12 7z" />
          {:else if option.value === 'SkipLowUseWindows'}<path d="M5 5l9 7-9 7z M18 5v14" />
          {:else}<path d="M6 6l6 6-6 6 M13 6l6 6-6 6" />{/if}
        </svg>
      </button>
    {/each}
  </div>
  <span class="sr-only" id={`${infoId}-selected`} aria-live="polite">{selected.description}</span>
  <div class="info" role="presentation" onpointerenter={(e) => { if (e.pointerType !== 'touch') hovered = true; }} onpointerleave={() => { hovered = false; }} onkeydown={key}>
    <button type="button" class="info-button" aria-label="Información sobre modos de prioridad" aria-expanded={open}
      aria-controls={open ? infoId : undefined} onclick={() => { pinned = !pinned; hovered = false; }}
      onfocus={(e) => { if (e.currentTarget.matches(':focus-visible')) hovered = true; }} onblur={() => { hovered = false; }}>i</button>
    {#if open}
      <div class="info-wrap" id={infoId}><dl>
        {#each options as option (option.value)}<div><dt class:current={option.value === session.effectivePriorityMode}>{option.label}</dt><dd>{option.description}</dd></div>{/each}
      </dl></div>
    {/if}
  </div>
</div>

<style>
  .priority-control { container-type: inline-size; position: relative; display: flex; align-items: center; width: 100%; padding: 6px; border: 1px solid rgb(255 255 255 / 10%); border-radius: 14px; background: rgb(2 6 23 / 82%); pointer-events: auto; }
  .segments { display: grid; flex: 1; min-width: 0; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 2px; padding: 3px; border: 1px solid rgb(255 255 255 / 10%); border-radius: 10px; background: rgb(0 0 0 / 30%); }
  .segments button { position: relative; min-width: 0; min-height: 32px; padding: 4px 2px; border: 0; border-radius: 7px; background: transparent; color: #cbd5e1; font: inherit; font-size: 11px; font-weight: 600; line-height: 1.15; cursor: pointer; }
  .segments button::after { content: ''; position: absolute; inset: -6px 0; }
  .segments button.selected { background: rgb(49 46 129 / 70%); color: white; box-shadow: inset 0 0 0 1px rgb(165 180 252 / 45%); }
  .segments button.selected.full { background: rgb(69 26 3 / 80%); color: #fef3c7; box-shadow: inset 0 0 0 1px rgb(252 211 77 / 45%); }
  .segments button:focus-visible, .info-button:focus-visible { outline: 2px solid #67e8f9; outline-offset: 2px; }
  .icon { display: none; width: 16px; height: 16px; margin: auto; }
  .info { display: contents; }
  .info-button { position: absolute; right: -6px; top: -6px; z-index: 1; width: 16px; height: 16px; padding: 0; border: 1px solid rgb(255 255 255 / 30%); border-radius: 50%; background: #020617; color: #cbd5e1; font: italic bold 10px Georgia,serif; cursor: pointer; }
  .info-button::after { content: ''; position: absolute; inset: -8px; }
  .info-wrap { position: absolute; left: 0; right: 0; bottom: 100%; z-index: 50; padding-bottom: 4px; }
  dl { display: grid; gap: 6px; margin: 0; padding: 12px; border: 1px solid rgb(255 255 255 / 15%); border-radius: 14px; background: #020617; color: #cbd5e1; font-size: 11px; line-height: 1.3; box-shadow: 0 15px 25px rgb(0 0 0 / 35%); }
  dt { color: white; font-weight: 700; } dt.current { color: #a5f3fc; } dd { margin: 0; }
  @container (max-width: 14rem) {
    .segments { grid-template-columns: repeat(2,minmax(0,1fr)); }
    .label { display: none; } .icon { display: block; }
    .segments button:nth-child(-n+2)::after { inset: -6px 0 0; }
    .segments button:nth-child(n+3)::after { inset: 0 0 -6px; }
  }
</style>
