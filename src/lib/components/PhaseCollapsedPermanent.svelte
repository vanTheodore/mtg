<script lang="ts">
  /** Svelte port of Phase GroupedPermanent's collapsed anchor and picker.
   * All candidates come from the current viewer's engine offer; a group never
   * turns its representative into an action for the other members. */
  import BoardCard from './BoardCard.svelte';
  import { session } from '#lib/game/session.svelte.ts';
  import { attackTargets, blockTargets, manaActions, objectTarget, targetAction, undoManaAction } from '#lib/game/interaction.ts';
  import { boardChoiceVerb } from '#lib/game/board-choice.ts';
  import { blockCapacity } from '#lib/game/combat.ts';
  import type { CardMeta, GameObject } from '#lib/engine/types.ts';
  import type { PhaseGroup } from '#lib/ui/phase-battlefield.ts';

  let { group, metas, meta, attachments, peekPx, highlight, onexpand, onselect }: {
    group: PhaseGroup; metas: Record<string, CardMeta>; meta?: CardMeta; attachments: GameObject[];
    peekPx: number; highlight: boolean; onexpand: () => void; onselect?: (id:number) => void;
  } = $props();
  let anchor = $state<HTMLElement>();
  let open = $state(false);
  let pos = $state<{left:number; top:number | null; bottom:number | null; width:number; maxHeight:number}>({ left: 8, top: 8, bottom: null, width: 208, maxHeight: 0 });
  const ids = $derived(group.members.map(o => o.id));
  const snapshot = $derived(session.snapshot);
  const choice = $derived(session.boardChoice);
  const waiting = $derived(snapshot?.state.waiting_for);
  const context = $derived.by(() => {
    if (!snapshot || session.needsHandoff || session.busy) return null;
    if (choice) {
      const eligible = ids.filter(id => choice.eligible.includes(id));
      return eligible.length ? {mode:'board' as const, eligible} : null;
    }
    if (waiting?.type === 'DeclareAttackers') {
      const eligible = ids.filter(id => attackTargets(snapshot,id).length > 0);
      return eligible.length ? {mode: eligible.every(id => attackTargets(snapshot,id).length === 1) ? 'attack' as const : 'attack-list' as const, eligible} : null;
    }
    if (waiting?.type === 'DeclareBlockers' && session.combatAuthority.canAct) {
      const blocker = session.selected;
      if (blocker !== null) {
        const targets = blockTargets(snapshot, blocker);
        const eligible = ids.filter(id => targets.includes(id));
        if (eligible.length) return {mode:'block-target' as const, eligible, blocker};
      }
      const eligible = ids.filter(id => blockTargets(snapshot,id).length > 0);
      if (eligible.length) return {mode:'blocker' as const, eligible};
    }
    if (session.canDecideFor(session.equipPrompt?.player)) {
      const eligible = ids.filter(id => session.equipPrompt?.targets.includes(id));
      if (eligible.length) return {mode:'equip' as const, eligible};
    }
    const targets = ids.filter(id => Boolean(targetAction(snapshot, objectTarget(id))));
    if (targets.length) return {mode:'target' as const, eligible:targets};
    const cost = session.payCostPrompt;
    if (cost && session.canDecideFor(cost.player) && cost.kind === 'tap-creatures') {
      const eligible = ids.filter(id => cost.choices.includes(id));
      if (eligible.length) return {mode:'tap' as const, eligible};
    }
    if (waiting?.type === 'OptionalEffectChoice') {
      const sources = ids.filter(id => manaActions(snapshot, id).length > 0 || Boolean(undoManaAction(snapshot, id)));
      if (sources.length) return {mode:'mana' as const, eligible:sources};
    }
    const undoable = ids.filter(id => Boolean(undoManaAction(snapshot, id)));
    if (undoable.length) return {mode:'undo' as const, eligible:undoable};
    return null;
  });
  const selectedIds = $derived(context?.mode === 'board' ? choice?.selected ?? []
    : context?.mode === 'attack' ? Object.keys(session.attacks).map(Number)
    : context?.mode === 'tap' ? session.payCostPick
    : context?.mode === 'block-target' ? session.blocks[String(context.blocker)] ?? [] : []);
  const selectedInGroup = $derived(context?.eligible.filter(id => selectedIds.includes(id)) ?? []);
  const committedCount = $derived((snapshot?.state.combat?.attackers ?? []).filter(a => ids.includes(a.object_id)).length);
  const assignedCount = $derived(ids.filter(id => (session.blocks[String(id)]?.length ?? 0) > 0).length);
  const directBlockTargetCount = $derived(ids.filter(id => Object.values(session.blocks).some(targets => targets.includes(id))).length);
  const aggregateSelected = $derived(selectedInGroup.length > 0 || assignedCount > 0 || committedCount > 0);
  const maximum = $derived.by(() => {
    if (!context) return 0;
    const outside = selectedIds.filter(id => !ids.includes(id)).length;
    if (context.mode === 'board' && choice?.selection.type === 'count') return Math.min(context.eligible.length, Math.max(0, choice.selection.max - outside));
    if (context.mode === 'tap') return Math.min(context.eligible.length, Math.max(0, (session.payCostPrompt?.count ?? 0) - outside));
    if (context.mode === 'block-target' && snapshot) return Math.min(context.eligible.length, Math.max(0, blockCapacity(snapshot,context.blocker)-outside));
    return context.eligible.length;
  });
  const ready = $derived(choice?.kind === 'keep-exact' ? session.keepExactReady
    : choice?.kind === 'keep-power' ? true : session.selectFromListReady);

  function reposition() {
    if (!anchor || typeof window === 'undefined') return;
    const rect=anchor.getBoundingClientRect(), padding=8, gap=8;
    const width=Math.min(208,Math.max(0,window.innerWidth-padding*2));
    const left=Math.max(padding,Math.min(rect.left+rect.width/2-width/2,window.innerWidth-width-padding));
    const below=window.innerHeight-rect.bottom-gap-padding, above=rect.top-gap-padding;
    const up=above>below, available=Math.max(0,up?above:below);
    pos={left,width,maxHeight:available,top:up ? null : rect.bottom+gap,
      bottom:up ? window.innerHeight-rect.top+gap : null};
  }
  function show() { if (!context) { (onselect ?? ((id:number)=>session.selectObject(id)))(group.primary.id); return; } reposition(); open=true; }
  function portal(node: HTMLElement) { document.body.appendChild(node); return {destroy:()=>node.remove()}; }
  $effect(() => { if (open && !context) open=false; });
  $effect(() => {
    if (!open || typeof window === 'undefined') return;
    window.addEventListener('scroll', reposition, true);
    return () => window.removeEventListener('scroll', reposition, true);
  });

  function setCount(n:number) {
    if (!context) return;
    const target=context.eligible.slice(0,Math.max(0,Math.min(n,maximum)));
    if (context.mode === 'attack') { session.setSingleTargetGroupAttackers(ids,context.eligible,target.length); return; }
    if (context.mode === 'board') {
      for (const id of selectedInGroup) if (!target.includes(id)) session.toggleBoardChoice(id);
      for (const id of target) if (!session.boardChoice?.selected.includes(id)) session.toggleBoardChoice(id);
    } else if (context.mode === 'tap') {
      for (const id of selectedInGroup) if (!target.includes(id)) session.togglePayCost(id);
      for (const id of target) if (!session.payCostPick.includes(id)) session.togglePayCost(id);
    } else if (context.mode === 'block-target') {
      for (const id of selectedInGroup) if (!target.includes(id)) session.unassignBlock(id,context.blocker);
      for (const id of target) if (!(session.blocks[String(context.blocker)] ?? []).includes(id)) session.assignBlock(id,context.blocker);
    }
  }
  function confirm() {
    if (choice?.kind==='keep-exact') session.confirmKeepExact();
    else if (choice?.kind==='keep-power') session.confirmKeepPower();
    else if (choice?.kind==='effect-zone') session.confirmSelectFromList();
    open=false;
  }
  function pick(id:number) {
    if (!context?.eligible.includes(id)) return;
    if (context.mode==='equip') session.equipTo(id);
    else session.selectObject(id);
    open=false;
  }
</script>

<svelte:window onresize={reposition} onscroll={reposition} />
<div class="anchor" bind:this={anchor} data-collapsed-pile>
  <div class="aggregate-ring" class:eligible={Boolean(context) && !aggregateSelected} class:selected={aggregateSelected}>
    <BoardCard object={group.primary} {meta} {metas} {attachments} variant="tile" attachmentPeekPx={peekPx} {highlight} onselect={() => show()} />
  </div>
  <div class="badges" aria-hidden="true">
    {#if context}<span class="eligible-badge">{context.eligible.length} legales</span>{/if}
    {#if committedCount}<span class="attacking-badge">{committedCount} atacando</span>{/if}
    {#if directBlockTargetCount}<span class="blocking-badge">{directBlockTargetCount} bloqueados</span>{/if}
    {#if selectedInGroup.length || assignedCount}<span class="selected-badge">{selectedInGroup.length || assignedCount} elegidos</span>{/if}
  </div>
  <button type="button" class="expand" aria-expanded="false" aria-label={`Expandir grupo ${group.primary.name} ${group.unbounded ? '∞' : `×${ids.length}`}`} aria-describedby={`pile-size-${group.primary.id}`} onclick={onexpand}><span aria-hidden="true">{group.unbounded ? '∞' : `×${ids.length}`}</span><span class="sr-only" id={`pile-size-${group.primary.id}`}>{group.unbounded ? 'Cantidad ilimitada' : `${ids.length} permanentes`}</span></button>
  {#if context}
    <button type="button" class="pick" data-collapsed-pick aria-label={`Elegir ${group.primary.name}`} aria-expanded={open} onclick={() => { if(open) open=false; else show(); }}>Elegir</button>
  {/if}
</div>
{#if open && context}
  <div use:portal class="picker" data-phase-collapsed-picker role="group" aria-label={`Elegir ${group.primary.name}`} style:left={`${pos.left}px`} style:top={pos.top === null ? 'auto' : `${pos.top}px`} style:bottom={pos.bottom === null ? 'auto' : `${pos.bottom}px`} style:width={`${pos.width}px`} style:max-height={`${pos.maxHeight}px`}>
    <header><strong>{group.primary.name}</strong><button type="button" onclick={() => {open=false;}}>Cerrar</button></header>
    {#if context.mode === 'board' && choice?.selection.type === 'count' && choice.selection.immediate}
      <button type="button" class="primary" onclick={() => {session.toggleBoardChoice(context!.eligible[0]); open=false;}}>{boardChoiceVerb(choice.intent)}</button>
    {:else if context.mode === 'board' || context.mode === 'attack' || context.mode === 'tap' || context.mode === 'block-target'}
      <div class="count-controls">
        <button type="button" disabled={selectedInGroup.length<=0} onclick={() => setCount(selectedInGroup.length-1)}>-1</button>
        <button type="button" disabled={selectedInGroup.length>=maximum} onclick={() => setCount(selectedInGroup.length+1)}>+1</button>
        <button type="button" disabled={selectedInGroup.length>=maximum} onclick={() => setCount(maximum)}>Todos</button>
        <button type="button" disabled={selectedInGroup.length<=0} onclick={() => setCount(0)}>Ninguno</button>
        <span aria-live="polite">{selectedInGroup.length} / {maximum}</span>
      </div>
      {#if context.mode === 'board' && choice}
        <div class="status">{choice.selection.type === 'power-at-most' ? `${session.keepPowerTotal ?? '?'} / ${choice.selection.cap}` : `${choice.selected.length} / ${choice.selection.max}`}</div>
        <button type="button" class="primary" disabled={!ready || session.busy} onclick={confirm}>Confirmar</button>
      {/if}
    {:else}
      <div class="object-list">{#each context.eligible as id, index (id)}<button type="button" onclick={() => pick(id)}>#{index+1}</button>{/each}</div>
    {/if}
  </div>
{/if}

<style>
  .anchor { position: relative; line-height: 0; }
  .aggregate-ring { position:relative; border-radius:8px; }
  .aggregate-ring.eligible { outline:2px solid rgb(0 0 0 / 80%); box-shadow:0 0 0 4px #bef264, 0 0 18px 6px rgb(190 242 100 / 72%), inset 0 0 18px 4px rgb(190 242 100 / 22%); }
  .aggregate-ring.selected { box-shadow:0 0 0 2px #f97316, 0 0 12px 3px rgb(249 115 22 / 70%); }
  .badges { position:absolute; top:4px; right:-8px; z-index:40; display:flex; flex-direction:column; align-items:end; gap:4px; pointer-events:none; }
  .badges span { border-radius:4px; padding:2px 6px; font-size:10px; font-weight:700; line-height:1; box-shadow:0 1px 3px #0008; }
  .eligible-badge { background:#f59e0b; color:#000; } .attacking-badge { background:#ea580c; color:#fff; }
  .blocking-badge { background:#0284c7; color:#fff; } .selected-badge { background:#fff; color:#000; }
  .expand { position:absolute; left:-12px; top:-12px; z-index:40; min-width:32px; height:32px; border-radius:999px; border:2px solid rgb(255 255 255 / 80%); background:#000; color:#fff; font-weight:800; cursor:pointer; }
  .pick { position:absolute; left:50%; bottom:-8px; z-index:40; transform:translateX(-50%); border:1px solid #111; border-radius:999px; padding:2px 8px; background:#fbbf24; color:#000; font-size:10px; line-height:1; font-weight:800; text-transform:uppercase; cursor:pointer; }
  .picker { position:fixed; z-index:160; overflow-y:auto; overscroll-behavior:contain; box-sizing:border-box; padding:8px; border:1px solid #64748b; border-radius:4px; background:rgb(2 6 23 / 95%); color:#fff; font-size:12px; box-shadow:0 24px 50px rgb(0 0 0 / 45%); }
  header { display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px; }
  header strong { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  button { font:inherit; cursor:pointer; } .picker button { border:0; border-radius:4px; background:#1e293b; color:white; padding:5px 8px; font-weight:700; }
  .picker button:disabled { opacity:.4; cursor:default; }
  .count-controls { display:grid; grid-template-columns:repeat(4,1fr); gap:4px; }
  .count-controls span { grid-column:span 4; text-align:center; color:#cbd5e1; font-size:11px; }
  .status { text-align:center; color:#cbd5e1; margin:8px 0; }
  .picker .primary { width:100%; margin-top:8px; background:#0369a1; }
  .object-list { display:grid; grid-template-columns:repeat(2,1fr); gap:4px; max-height:192px; overflow:auto; }
</style>
