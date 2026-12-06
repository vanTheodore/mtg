<script lang="ts">
  import CardView from './CardView.svelte';
  import { session } from '#lib/game/session.svelte.ts';
  import { actionsForObject } from '#lib/game/actions.ts';
  import { attackTargets, blockTargets, canSelectObject, combatRole, manaActions, objectSelectLabel } from '#lib/game/interaction.ts';
  import { boardChoiceVerb } from '#lib/game/board-choice.ts';
  import { attachmentGlyph } from '#lib/ui/card-frame.ts';
  import type { CardMeta, GameObject } from '#lib/engine/types.ts';

  let {
    object,
    meta,
    attachments = [],
    metas = {},
    variant = 'tile',
    compact = false,
    stackCount = 1,
    attachmentPeekPx = 20,
    highlight = false,
    onselect
  }: {
    object: GameObject;
    meta?: CardMeta;
    attachments?: GameObject[];
    metas?: Record<string, CardMeta>;
    variant?: 'tile' | 'full';
    compact?: boolean;
    stackCount?: number;
    attachmentPeekPx?: number;
    highlight?: boolean;
    onselect?: (id: number) => void;
  } = $props();

  const s = $derived(session.snapshot);
  const badges = $derived((s?.derived.battlefield_keyword_badges ?? {}) as Record<string, unknown[]>);
  const copies = $derived((s?.derived.copied_permanents ?? []) as number[]);
  const role = $derived(combatRole(s, object.id));
  const boardChoice = $derived(session.boardChoice);
  const choiceEligible = $derived(Boolean(boardChoice?.eligible.includes(object.id)));
  const choiceSelected = $derived(Boolean(boardChoice?.selected.includes(object.id)));
  const targetable = $derived(canSelectObject(s, object.id) || choiceEligible);
  const atkCount = $derived(attackTargets(s, object.id).length);
  const blkCount = $derived(blockTargets(s, object.id).length);
  const hasLegalAction = $derived.by(() => {
    if (!s) return false;
    if (actionsForObject(s.legal.by_object ?? {}, object.id).length > 0) return true;
    if (manaActions(s, object.id).length > 0) return true;
    if (s.state.waiting_for.type === 'DeclareAttackers' && atkCount > 0) return true;
    if (s.state.waiting_for.type === 'DeclareBlockers' && blkCount > 0) return true;
    return false;
  });
  const isAttackDraft = $derived(Boolean(s?.state.waiting_for.type === 'DeclareAttackers' && Object.prototype.hasOwnProperty.call(session.attacks, String(object.id))));
  const isBlockDraft = $derived(Boolean(s?.state.waiting_for.type === 'DeclareBlockers' && (session.blocks[String(object.id)]?.length ?? 0) > 0));

  function metaFor(att: GameObject): CardMeta | undefined {
    return metas[att.printed_ref?.oracle_id ?? ''] ?? metas[att.name.toLowerCase()];
  }
</script>

<div
  class="permanent-slot"
  class:tile-mode={variant === 'tile'}
  class:is-tapped={Boolean(variant === 'tile' && object.tapped)}
  class:has-attachments={attachments.length > 0}
  style:--att-extra={`${attachments.length * attachmentPeekPx}px`}
  style:--att-peek={`${attachmentPeekPx}px`}
>
  {#if stackCount > 1}
    <div class="stack-ghost ghost-2" aria-hidden="true"></div>
    <div class="stack-ghost ghost-1" aria-hidden="true"></div>
  {/if}

  {#if attachments.length > 0 && variant === 'tile'}
    <div class="attachment-fan">
      {#each attachments as att, idx (att.id)}
        {@const info = attachmentGlyph(att)}
        <div
          class="attachment-peek"
          style:--att-idx={idx + 1}
          title={`${info.kindLabel}: ${att.name}`}
        >
          <CardView
            object={att}
            meta={metaFor(att)}
            variant="tile"
            selected={session.selected === att.id || session.choosing.includes(att.id) || Boolean(boardChoice?.selected.includes(att.id))}
            chosenTarget={Boolean(boardChoice?.selected.includes(att.id))}
            targetable={canSelectObject(s, att.id) || Boolean(boardChoice?.eligible.includes(att.id))}
            selectLabel={boardChoice?.eligible.includes(att.id) ? `Elegir para ${boardChoiceVerb(boardChoice.intent)}` : objectSelectLabel(s, att.id)}
            onselect={(id) => (onselect ? onselect(id) : session.selectObject(id))}
            oninspect={(id) => { session.inspect = id; }}
          />
          <span class="att-glyph" aria-hidden="true">{info.glyph}</span>
        </div>
      {/each}
    </div>
  {/if}

  <div class="host-wrap" class:attack-selected={isAttackDraft} class:tapped-tilt={Boolean(variant === 'tile' && object.tapped)}
    data-choice-intent={choiceEligible ? boardChoice?.intent : undefined} data-choice-selected={choiceSelected ? 'true' : undefined}>
    <CardView
      {object}
      {meta}
      {variant}
      {compact}
      playable={hasLegalAction}
      selected={session.selected === object.id || session.choosing.includes(object.id) || isAttackDraft || isBlockDraft || choiceSelected}
      chosenTarget={choiceSelected}
      combat={role ?? (isAttackDraft ? 'attacker' : isBlockDraft ? 'blocker' : undefined)}
      keywords={badges[String(object.id)] ?? []}
      copy={copies.includes(object.id)}
      {targetable}
      attackOptions={atkCount}
      blockOptions={blkCount}
      selectLabel={choiceEligible && boardChoice ? `Elegir para ${boardChoiceVerb(boardChoice.intent)}` : objectSelectLabel(s, object.id)}
      {highlight}
      onselect={(id) => (onselect ? onselect(id) : session.selectObject(id))}
      oninspect={(id) => { session.inspect = id; }}
    />

    {#if variant === 'tile' && object.tapped && !object.face_down}
      <span class="tap-wash" title="Girada" aria-hidden="true"><span>↷</span></span>
    {/if}
    {#if variant === 'tile' && choiceEligible && boardChoice}
      <span class="choice-badge" data-choice-badge={boardChoice.intent} aria-hidden="true">{choiceSelected ? '✓ ' : ''}{{ sacrifice: 'Sac', return: 'Return', exile: 'Exile', untap: 'Enderezar', keep: 'Mant.' }[boardChoice.intent]}</span>
    {/if}
    {#if role === 'attacker' && !isAttackDraft}
      <span class="combat-pill atk" aria-hidden="true">⚔</span>
    {:else if role === 'blocker' || isBlockDraft}
      <span class="combat-pill blk" class:draft={isBlockDraft} aria-hidden="true">🛡</span>
    {/if}
    {#if stackCount > 1}
      <span class="stack-count-badge" aria-hidden="true">×{stackCount}</span>
    {/if}
  </div>
</div>

<style>
  .permanent-slot {
    position: relative;
    display: inline-flex;
    align-items: center;
    flex: 0 0 auto;
  }
  .permanent-slot.tile-mode {
    width: calc(var(--tile-w, 108px) + var(--att-extra, 0px));
    height: var(--tile-h, 96px);
  }
  .permanent-slot.tile-mode.is-tapped {
    margin-inline: 5px;
  }
  .host-wrap {
    position: relative;
    z-index: 2;
    transition: transform 140ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  .host-wrap.attack-selected {
    transform: translateY(-20px);
    z-index: 12;
  }
  @media (prefers-reduced-motion: reduce) { .host-wrap { transition: none; } }
  .host-wrap.tapped-tilt {
    transform: rotate(17deg);
    opacity: .85;
  }
  .host-wrap.attack-selected.tapped-tilt { transform: translateY(-20px) rotate(17deg); }
  .permanent-slot.tile-mode:hover .host-wrap {
    z-index: 12;
    transform: translateY(-3px) scale(1.04);
  }
  .permanent-slot.tile-mode:hover .host-wrap.tapped-tilt {
    transform: translateY(-3px) scale(1.04) rotate(17deg);
  }

  /* Phase GroupedPermanent stack depth */
  .stack-ghost {
    position: absolute;
    left: 0;
    top: 0;
    width: var(--tile-w, 108px);
    height: var(--tile-h, 96px);
    border-radius: 8px;
    background: rgb(22 30 46 / 90%);
    border: 1.5px solid rgb(255 255 255 / 22%);
    pointer-events: none;
  }
  .ghost-1 { transform: translate(4px, -3px); z-index: 1; }
  .ghost-2 { transform: translate(8px, -6px); z-index: 0; opacity: 0.75; }

  .stack-count-badge {
    position: absolute;
    top: -5px;
    left: -5px;
    z-index: 8;
    padding: 1px 6px;
    border-radius: 999px;
    background: linear-gradient(135deg, #f59e0b, #d97706);
    border: 1px solid #fef3c7;
    color: #0f172a;
    font-size: 0.66rem;
    font-weight: 900;
    box-shadow: 0 2px 6px rgb(0 0 0 / 65%);
    pointer-events: none;
  }

  /* Phase AttachmentFan peeking rightward */
  .attachment-fan {
    position: absolute;
    inset: 0;
    z-index: 1;
    pointer-events: none;
  }
  .attachment-peek {
    position: absolute;
    top: -3px;
    left: calc(var(--att-idx, 1) * var(--att-peek, 20px));
    pointer-events: auto;
    transition: transform 130ms ease;
  }
  .attachment-peek:hover {
    z-index: 15;
    transform: translateX(6px) translateY(-4px);
  }
  .att-glyph {
    position: absolute;
    top: 3px;
    right: 3px;
    z-index: 5;
    width: 15px;
    height: 15px;
    border-radius: 999px;
    background: rgb(9 13 22 / 92%);
    border: 1px solid rgb(255 255 255 / 28%);
    color: #fbbf24;
    font-size: 0.56rem;
    display: grid;
    place-items: center;
    pointer-events: none;
  }

  .tap-wash {
    position: absolute; inset: 0; z-index: 5; border-radius: 8px;
    background: rgb(255 255 255 / 20%); pointer-events: none;
    display: grid; place-items: center; color: rgb(255 255 255 / 90%);
    text-shadow: 0 1px 4px #000; font-size: clamp(16px, calc(var(--tile-w, 108px) * .32), 40px);
  }
  .tap-wash span { transform: rotate(-17deg); }
  .choice-badge {
    position: absolute; top: 4px; right: 4px; z-index: 6; pointer-events: none;
    border-radius: 4px; padding: 2px 5px; background: #38bdf8; color: #082f49;
    box-shadow: 0 0 0 1px rgb(0 0 0 / 70%), 0 1px 4px rgb(0 0 0 / 75%);
    font-size: 9px; line-height: 1; font-weight: 900; text-transform: uppercase;
  }
  /* Preserve Phase's red sacrifice cue while meeting text contrast at 9px. */
  .choice-badge[data-choice-badge='sacrifice'] { background: #c52b2b; color: white; }
  .choice-badge[data-choice-badge='untap'] { background: #22d3ee; color: #083344; }
  .host-wrap[data-choice-intent='sacrifice'] :global(.card.targetable) {
    box-shadow: 0 0 0 2px rgb(252 165 165 / 80%), 0 0 10px 3px rgb(248 113 113 / 35%);
  }
  .host-wrap[data-choice-intent='sacrifice'][data-choice-selected='true'] :global(.card.targetable) {
    box-shadow: 0 0 0 2px #f87171, 0 0 14px 4px rgb(248 113 113 / 55%), inset 0 0 18px 5px rgb(248 113 113 / 30%);
  }

  .combat-pill {
    position: absolute;
    top: -6px;
    right: -4px;
    z-index: 7;
    width: 19px;
    height: 19px;
    border-radius: 999px;
    display: grid;
    place-items: center;
    font-size: 0.64rem;
    box-shadow: 0 2px 6px rgb(0 0 0 / 65%);
    pointer-events: none;
  }
  .combat-pill.atk {
    background: #dc2626;
    border: 1.5px solid #fecaca;
    color: #fff;
  }

  .combat-pill.blk {
    background: #0284c7;
    border: 1.5px solid #bae6fd;
    color: #fff;
  }
</style>
