<script lang="ts">
  import 'mana-font/css/mana.css';
  import { cardImageLookup, isHidden, manaText, typeLine } from '#lib/game/cards.ts';
  import { actionsForObject } from '#lib/game/actions.ts';
  import { resolveCardImage, type ImageFailureReason } from '#lib/game/scryfall.ts';
  import type { CardMeta, GameObject } from '#lib/engine/types.ts';
  import { combatRole as roleLabel, keywordLabel, permanentStates } from '#lib/game/interaction.ts';
  import { impressions } from '#lib/game/impressions.svelte.ts';
  import { session } from '#lib/game/session.svelte.ts';
  import ManaCost from './ManaCost.svelte';
  import {
    extractCounterBadges,
    extractKeywordBadges,
    formatGameMagnitude,
    resolveFramePalette,
    phaseTileFrame
  } from '#lib/ui/card-frame.ts';
  import { hoverPreview } from '#lib/ui/hover-preview.svelte.ts';

  let {
    object,
    meta,
    selected = false,
    choiceActive = false,
    compact = false,
    variant = 'full',
    playable = false,
    chosenTarget = false,
    disablePreview = false,
    onselect,
    oninspect,
    combat,
    keywords = [],
    copy = false,
    targetable = false,
    selectLabel,
    attackOptions = 0,
    blockOptions = 0,
    highlight = false
  }: {
    object: GameObject;
    meta?: CardMeta;
    selected?: boolean;
    /** The source is in an explicit action chooser outside the fan. */
    choiceActive?: boolean;
    compact?: boolean;
    /** `'tile'` renders Phase's compact 4:3 battlefield ArtCropCard; `'full'` renders 5:7 full card. */
    variant?: 'tile' | 'full';
    playable?: boolean;
    chosenTarget?: boolean;
    disablePreview?: boolean;
    onselect?: (id: number) => void;
    oninspect?: (id: number) => void;
    combat?: string;
    keywords?: unknown[];
    copy?: boolean;
    targetable?: boolean;
    selectLabel?: string;
    attackOptions?: number;
    blockOptions?: number;
    highlight?: boolean;
  } = $props();

  // Phase's ability-choice ring identifies the source while an action
  // chooser is open (multiple offers, or a source-consuming ability). It is derived from the existing selection and the live
  // engine offers, so cancellation, handoff and stale-source removal clear it
  // without a second UI store. This is not a combat/target selection ring.
  const abilityChoice = $derived.by(() => {
    if (choiceActive) return true;
    const snapshot = session.snapshot;
    if (!snapshot || snapshot.state.waiting_for.type !== 'Priority' || session.selected !== object.id) return false;
    const actions = actionsForObject(snapshot.legal.by_object ?? {}, object.id);
    if (actions.length > 1) return true;
    const action = actions[0];
    if (action?.type === 'CastPreparedCopy') return true;
    if (action?.type !== 'ActivateAbility') return false;
    const index = action.data?.ability_index;
    const ability = typeof index === 'number' ? object.abilities?.[index] : undefined;
    return !!ability && typeof ability === 'object' && (ability as { consumes_source?: unknown }).consumes_source === true;
  });
  const hidden = $derived(isHidden(object));
  const palette = $derived(resolveFramePalette(object, meta));
  const counterBadges = $derived(extractCounterBadges(object));
  const keywordBadges = $derived(extractKeywordBadges(object, keywords));
  const tileFrame = $derived(phaseTileFrame(object));
  const isCreature = $derived(Boolean(object.card_types?.core_types?.includes('Creature') || meta?.card_type?.core_types?.includes('Creature')));
  const hasStats = $derived(object.power != null && object.toughness != null);
  const damageMarked = $derived(typeof object.damage_marked === 'number' ? object.damage_marked : 0);
  const ptTone = $derived.by((): 'buff' | 'damaged' | 'normal' => {
    if (!hasStats) return 'normal';
    if (damageMarked > 0) return 'damaged';
    const baseP = object.base_power ?? meta?.power;
    const baseT = object.base_toughness ?? meta?.toughness;
    if (typeof baseP === 'number' && typeof object.power === 'number' && object.power > baseP) return 'buff';
    if (typeof baseT === 'number' && typeof object.toughness === 'number' && object.toughness > baseT) return 'buff';
    return 'normal';
  });

  const rulesText = $derived(
    impressions.lookup.text(object.name)
      ?? object.oracle_text ?? object.token_rules_text ?? meta?.oracle_text ?? ''
  );
  const rulesLang = $derived(impressions.lookup.text(object.name) ? 'es' : 'en');
  const rulesDescriptionId = $props.id();
  const states = $derived([...permanentStates(object, combat), ...(copy ? ['Copia'] : []), ...keywords.map(keywordLabel)]);
  const actionHint = $derived(!hidden && selectLabel ? selectLabel : null);

  const lookup = $derived.by(() => {
    const base = cardImageLookup(object);
    if (hidden) return base;
    const crop = variant === 'tile' ? ('art_crop' as const) : ('normal' as const);
    if (base.kind === 'token') return { ...base, crop };
    return {
      ...base,
      crop,
      oracleId: base.oracleId ?? meta?.oracle_id ?? undefined,
      faceName: base.faceName ?? meta?.name,
      language: session.cardImageLanguage
    };
  });

  let imageUrl = $state<string | null>(null);
  let imageState = $state<'resolving' | 'loading-art' | 'ready' | 'error' | 'hidden'>('resolving');
  let failureReason = $state<ImageFailureReason | null>(null);
  let retryToken = $state(0);
  const failureLabels: Record<ImageFailureReason, string> = {
    'no-identity': 'Sin identificador de imagen',
    'not-found': 'Imagen no disponible',
    network: 'Sin conexión con el servicio de imágenes',
    'rate-limit': 'Límite de imágenes; reintenta más tarde',
    server: 'Servicio de imágenes no disponible',
    'invalid-response': 'Respuesta de imagen no válida',
    'image-download': 'No se pudo cargar la ilustración'
  };

  $effect(() => {
    const descriptor = lookup;
    const fresh = retryToken > 0;
    void retryToken;
    imageUrl = null;
    failureReason = null;
    if (hidden) { imageState = 'hidden'; return; }
    let cancelled = false;
    imageState = 'resolving';
    resolveCardImage(descriptor, fresh).then((result) => {
      if (cancelled) return;
      if (result.status === 'ready') { imageUrl = result.url; imageState = 'loading-art'; }
      else { failureReason = result.reason; imageState = 'error'; }
    });
    return () => { cancelled = true; };
  });

  function handleKey(event: KeyboardEvent) {
    if (event.key === 'Enter' && event.shiftKey) {
      event.preventDefault();
      oninspect?.(object.id);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onselect?.(object.id);
    }
  }

  // A touch immediately after opening a drawer can synthesize a dblclick at
  // the same screen coordinates, even though the first tap was on the drawer
  // trigger. Touch inspection has an explicit control/hold; do not let that
  // synthetic dblclick replace a legal card selection with inspection.
  let lastPointerWasTouch = false;

  function handlePointerEnter(e: PointerEvent) {
    if (disablePreview || hidden || e.pointerType === 'touch') return;
    hoverPreview.show(object, meta, e.clientX);
  }

  function handlePointerLeave() {
    if (disablePreview) return;
    hoverPreview.hide(object.id);
  }
</script>

<div
  class="card-shell"
  class:compact
  class:tile-shell={variant === 'tile'}
  class:has-error={imageState === 'error'}
  style:--frame-border={palette.border}
  style:--frame-head={palette.headerBg}
  style:--frame-body={palette.bodyBg}
  style:--frame-accent={palette.accent}
  style:--phase-tile-frame={tileFrame.background}
>
  <div
    class="card"
    class:tile={variant === 'tile'}
    class:selected
    class:playable
    class:chosen-target={chosenTarget}
    class:tapped={object.tapped}
    class:targetable
    class:sick={Boolean(object.has_summoning_sickness && isCreature && object.zone === 'Battlefield')}
    data-combat-role={combat ?? 'none'}
    data-targetable={String(targetable)}
    data-attack-options={attackOptions}
    data-block-options={blockOptions}
    data-zone={object.zone}
    data-card-id={object.id}
    data-hidden={String(hidden)}
    data-tutorial-focus={String(highlight)}
    role="button"
    tabindex="0"
    data-image-state={imageState}
    aria-label={hidden ? (targetable ? 'Elegir carta oculta' : 'Carta oculta') : undefined}
    aria-describedby={!hidden && rulesText ? rulesDescriptionId : undefined}
    aria-pressed={selected}
    aria-current={highlight ? 'step' : undefined}
    onclick={() => onselect?.(object.id)}
    ondblclick={() => { if (!lastPointerWasTouch && !attackOptions && !blockOptions && !session.boardChoice?.eligible.includes(object.id)) oninspect?.(object.id); }}
    onpointerdown={(event) => { lastPointerWasTouch = event.pointerType === 'touch'; }}
    onkeydown={handleKey}
    onpointerenter={handlePointerEnter}
    onpointerleave={handlePointerLeave}
  >
    {#if abilityChoice}<span class="ability-choice-ring" data-ability-choice-ring aria-hidden="true"></span>{/if}
    {#if hidden}
      <div class="back" aria-hidden="true">
        <span class="back-crest">✦</span>
      </div>
    {:else if variant === 'tile'}
      <div class="tile-frame">
        <div class="tile-title-bar" class:light-text={tileFrame.lightText}>
          <span class="fallback-name tile-name">{object.name || meta?.name || 'Carta'}</span>
        </div>
        <div class="tile-art">
          {#if imageUrl}
            <img
              src={imageUrl}
              alt={object.name}
              loading="lazy"
              decoding="async"
              class:loaded={imageState === 'ready'}
              onload={() => { imageState = 'ready'; }}
              onerror={() => { imageState = 'error'; failureReason = 'image-download'; imageUrl = null; }}
            />
          {/if}
          <div class="tile-fallback" class:covered={imageState === 'ready'} aria-hidden={imageState === 'ready'}>
            <span class="tile-type">{object.name || meta?.name || 'Carta'}</span>
          </div>
        </div>

        {#if counterBadges.length > 0 || copy}
          <div class="counter-stack" aria-hidden="true">
            {#if copy}<span class="counter-pill neutral">Copia</span>{/if}
            {#each counterBadges as c (c.key)}
              <span class={`counter-pill ${c.tone}`}>{c.label}</span>
            {/each}
          </div>
        {/if}

        {#if keywordBadges.length > 0}
          <div class="keyword-strip" aria-hidden="true">
            {#each keywordBadges as kw (kw.key)}
              <span class="kw-chip" title={kw.label}><i class={`ms ${kw.iconClass}`} aria-hidden="true"></i></span>
            {/each}
          </div>
        {/if}

        {#if damageMarked > 0}
          <span class="damage-badge" title={`Daño marcado: ${damageMarked}`}>−{damageMarked}</span>
        {/if}

        {#if typeof object.loyalty === 'number' || typeof object.loyalty === 'string'}
          <span class="loyalty-box" title={`Lealtad ${object.loyalty}`}>✦ {formatGameMagnitude(object.loyalty)}</span>
        {/if}

        {#if hasStats}
          <span class={`pt-box ${ptTone}`}>
            {formatGameMagnitude(object.power)}/{formatGameMagnitude(object.toughness)}
          </span>
        {/if}

        {#if states.length}
          <span class="sr-only">{states.join(', ')}</span>
        {/if}
      </div>
    {:else}
      {#if imageUrl}
        <img
          class="full-scan"
          src={imageUrl}
          alt={object.name}
          loading="lazy"
          decoding="async"
          class:loaded={imageState === 'ready'}
          onload={() => { imageState = 'ready'; }}
          onerror={() => { imageState = 'error'; failureReason = 'image-download'; imageUrl = null; }}
        />
      {/if}
      <div class="full-art-fallback" class:covered={imageState === 'ready'} aria-hidden={imageState === 'ready'}>
        <span class="full-art-name">{object.name || meta?.name || 'Carta'}</span>
        <span class="sr-only">{typeLine(object, meta)} {failureReason ? failureLabels[failureReason] : ''} {#if hasStats}{formatGameMagnitude(object.power)}/{formatGameMagnitude(object.toughness)}{/if}</span>
        {#if rulesText}<span class="full-art-rules" lang={rulesLang}>{rulesText}</span>{/if}
      </div>

      {#if imageState === 'ready' && (counterBadges.length > 0 || (hasStats && ptTone !== 'normal'))}
        <div class="scan-overlays" aria-hidden="true">
          {#if counterBadges.length > 0}
            <div class="counter-stack">
              {#each counterBadges as c (c.key)}
                <span class={`counter-pill ${c.tone}`}>{c.label}</span>
              {/each}
            </div>
          {/if}
          {#if hasStats && ptTone !== 'normal'}
            <span class={`pt-box ${ptTone}`}>
              {formatGameMagnitude(object.power)}/{formatGameMagnitude(object.toughness)}
            </span>
          {/if}
        </div>
      {/if}

      {#if states.length}
        <span class="sr-only">{states.join(', ')}</span>
      {/if}
    {/if}

    {#if actionHint}<span class="action-hint">{actionHint}</span>{/if}
  </div>

  {#if !hidden && rulesText}
    <span id={rulesDescriptionId} class="rules-description">{rulesText}</span>
  {/if}

  {#if !hidden && (oninspect || imageState === 'error')}
    <div class="card-tools">
      {#if oninspect}
        <button class="inspect" type="button" aria-label={`Ampliar ${object.name}`} onclick={(e) => { e.stopPropagation(); oninspect?.(object.id); }}>🔍</button>
      {/if}
      {#if imageState === 'error'}
        <button class="retry" type="button" aria-label="Reintentar imagen" onclick={(e) => { e.stopPropagation(); retryToken++; }}>↻</button>
      {/if}
    </div>
  {/if}
</div>

<style>
  .card-shell {
    position: relative;
    width: var(--card-w, 118px);
    flex: 0 0 auto;
  }
  .card-shell.compact {
    width: calc(var(--card-w, 118px) * 0.82);
  }
  .card-shell.tile-shell {
    width: var(--tile-w, 108px);
    height: var(--tile-h, 96px);
  }
  .action-hint,
  .rules-description {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .card {
    position: relative;
    container-type: inline-size;
    width: 100%;
    aspect-ratio: 5 / 7;
    padding: 2px;
    border-radius: 9px;
    background: var(--frame-border);
    color: #f8fafc;
    box-shadow: 0 6px 16px rgb(0 0 0 / 54%), inset 0 1px 0 rgb(255 255 255 / 28%);
    cursor: pointer;
    user-select: none;
    transition: transform 130ms ease, box-shadow 130ms ease;
  }

  .card.tile {
    aspect-ratio: auto;
    height: 100%;
    border-radius: 6px;
    padding: 3px;
    border: 1px solid #000;
    background: #151515;
  }

  .ability-choice-ring {
    position: absolute;
    inset: 0;
    z-index: 30;
    border-radius: inherit;
    box-shadow: 0 0 0 2px #67e8f9, 0 0 14px 4px rgb(103 232 249 / 55%);
    pointer-events: none;
  }

  .card.playable {
    box-shadow: 0 0 0 2px #22d3ee, 0 0 14px rgb(34 211 238 / 52%), 0 6px 16px rgb(0 0 0 / 54%);
  }
  .card.selected {
    box-shadow: 0 0 0 2.5px #fbbf24, 0 0 16px rgb(251 191 36 / 58%), 0 8px 20px rgb(0 0 0 / 60%);
  }
  .card.targetable {
    box-shadow: 0 0 0 2.5px #38bdf8, 0 0 16px rgb(56 189 248 / 60%), 0 6px 16px rgb(0 0 0 / 54%);
  }
  .card.chosen-target {
    box-shadow: 0 0 0 2.5px #f59e0b, 0 0 18px rgb(245 158 11 / 65%);
  }
  .card.tile[data-attack-options]:not([data-attack-options='0']):not([aria-pressed='true']) {
    box-shadow: 0 5px 12px rgb(0 0 0 / 60%);
  }
  .card[data-combat-role='attacker'] {
    box-shadow: 0 0 0 2px #5eead4, 0 0 18px 3px rgb(45 212 191 / 60%);
  }
  .card[data-combat-role='blocker'] {
    box-shadow: 0 0 0 2.5px #22d3ee, 0 0 14px rgb(34 211 238 / 55%);
  }
  .card[data-tutorial-focus='true'] {
    box-shadow: 0 0 0 3px #fef08a, 0 0 0 6px #f59e0b, 0 8px 22px rgb(0 0 0 / 65%);
  }

  /* Hidden card back (Phase obsidian sleeve) */
  .back {
    width: 100%;
    height: 100%;
    border-radius: 7px;
    background:
      radial-gradient(circle at 50% 45%, rgb(56 76 112 / 42%), transparent 62%),
      repeating-linear-gradient(135deg, #141c2b 0 6px, #101724 6px 12px);
    border: 1px solid rgb(255 255 255 / 14%);
    display: grid;
    place-items: center;
  }
  .back-crest {
    width: 28px;
    height: 36px;
    border-radius: 999px;
    border: 1.5px solid rgb(216 180 106 / 58%);
    background: radial-gradient(circle, rgb(216 180 106 / 26%), rgb(15 23 36 / 90%));
    color: #e6c67c;
    display: grid;
    place-items: center;
    font-size: 0.9rem;
  }

  /* Phase 4:3 Battlefield ArtCropCard */
  .tile-frame {
    position: relative;
    width: 100%;
    height: 100%;
    border-radius: 3px;
    overflow: hidden;
    background: var(--phase-tile-frame);
    box-shadow: inset 0 1px 1px rgb(255 255 255 / 30%);
  }
  .tile-art {
    position: absolute;
    top: clamp(8px, calc(var(--tile-h, 96px) * .18), 20px);
    left: 2px; right: 2px; bottom: 2px;
    border: 1px solid rgb(0 0 0 / 80%);
    border-radius: 2px; overflow: hidden;
  }
  .tile-art img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center 22%;
    opacity: 0;
    transition: opacity 140ms ease;
  }
  .tile-art img.loaded {
    opacity: 1;
  }
  .card.sick .tile-art img,
  .card.sick .tile-fallback {
    filter: saturate(0.75) brightness(0.9);
  }
  .tile-fallback {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1px;
    padding: 12px 3px 9px;
    text-align: center;
    background: #1e293b;
    overflow: hidden;
  }
  .tile-art-note {
    font-size: 0.5rem;
    line-height: 1.1;
    color: #e2e8f0;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .tile-fallback.covered {
    opacity: 0;
    pointer-events: none;
  }
  .tile-type {
    font-size: 0.62rem;
    line-height: 1.15;
    color: #f8fafc;
    font-weight: 700;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .tile-title-bar {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: clamp(8px, calc(var(--tile-h, 96px) * .18), 20px);
    padding: 0 clamp(3px, calc(var(--tile-w, 108px) * .045), 6px);
    background: linear-gradient(to bottom, rgb(255 255 255 / 40%), transparent);
    border-bottom: 1px solid rgb(0 0 0 / 40%);
    display: flex;
    align-items: center;
  }
  .tile-title-bar .tile-name {
    font-size: clamp(6.5px, calc(var(--tile-h, 96px) * .105), 11.5px);
    font-weight: 800;
    line-height: 1;
    color: #111;
    text-shadow: none;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .tile-title-bar.light-text .tile-name { color: white; text-shadow: 0 1px 1px rgb(0 0 0 / 80%); }

  .counter-stack {
    position: absolute;
    top: 20px;
    right: 3px;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 2px;
    z-index: 3;
    pointer-events: none;
  }
  .counter-pill {
    padding: 1px 5px;
    border-radius: 999px;
    font-size: 0.58rem;
    font-weight: 800;
    line-height: 1.2;
    background: rgb(15 23 42 / 92%);
    border: 1px solid rgb(255 255 255 / 26%);
    color: #f8fafc;
    box-shadow: 0 2px 4px rgb(0 0 0 / 60%);
  }
  .counter-pill.plus { border-color: #34d399; color: #a7f3d0; }
  .counter-pill.minus { border-color: #f87171; color: #fecaca; }
  .counter-pill.loyalty { border-color: #c084fc; color: #f3e8ff; }

  .keyword-strip {
    position: absolute;
    left: 0;
    top: 25%;
    bottom: auto;
    display: inline-flex;
    gap: 2px;
    z-index: 3;
    pointer-events: none;
  }
  .kw-chip {
    width: 16px;
    height: 16px;
    border-radius: 4px;
    background: rgb(9 13 22 / 88%);
    border: 1px solid rgb(255 255 255 / 20%);
    display: grid;
    place-items: center;
    font-size: 0.6rem;
    line-height: 1;
  }

  .damage-badge {
    position: absolute;
    right: 4px;
    bottom: 22px;
    padding: 0 4px;
    border-radius: 4px;
    background: rgb(153 27 27 / 94%);
    border: 1px solid #fca5a5;
    color: #fff;
    font-size: 0.6rem;
    font-weight: 800;
    z-index: 3;
    pointer-events: none;
  }

  .loyalty-box {
    position: absolute;
    left: 3px;
    bottom: 3px;
    padding: 1px 5px;
    border-radius: 5px;
    background: rgb(24 20 38 / 94%);
    border: 1px solid #c084fc;
    color: #f5d0fe;
    font-size: 0.64rem;
    font-weight: 800;
    z-index: 4;
    pointer-events: none;
  }

  .pt-box {
    position: absolute;
    right: 3px;
    bottom: 3px;
    padding: 1px 6px;
    border-radius: 5px;
    background: linear-gradient(#fff, #cbd5e1);
    border: 1px solid #475569;
    color: #0f172a;
    font-size: 0.8rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    line-height: 1.2;
    box-shadow: 0 2px 5px rgb(0 0 0 / 65%);
    z-index: 4;
    pointer-events: none;
  }
  .pt-box.buff {
    border-color: #34d399;
    color: #6ee7b7;
  }
  .pt-box.damaged {
    border-color: #f87171;
    color: #fca5a5;
  }

  /* Full 5:7 Card (Hand, HoverPreview, Inspect, Modals) */
  .full-art-fallback { position: absolute; inset: 0; padding: 8px; display: flex; flex-direction: column;
    overflow: hidden; background: #1f2937; color: #f3f4f6; }
  .full-art-fallback.covered { visibility: hidden; }
  .full-art-name { font-size: 12px; font-weight: 600; line-height: 1rem; margin-bottom: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .full-art-rules { font-size: 10px; color: #d1d5db; line-height: 1.25; white-space: pre-wrap; overflow: hidden; }
  .full-scan {
    position: absolute;
    inset: 2px;
    width: calc(100% - 4px);
    height: calc(100% - 4px);
    border-radius: 7px;
    object-fit: cover;
    opacity: 0;
    transition: opacity 140ms ease;
    z-index: 2;
  }
  .full-scan.loaded {
    opacity: 1;
  }
  .fallback {
    position: relative;
    width: 100%;
    height: 100%;
    border-radius: 7px;
    background: var(--frame-body);
    display: grid;
    grid-template-rows: auto minmax(26%, 1fr) auto minmax(22%, auto);
    grid-template-areas:
      'head'
      'art'
      'type'
      'text';
    overflow: hidden;
    text-align: left;
  }
  .fallback.covered {
    opacity: 0;
    pointer-events: none;
  }
  .fallback-head {
    grid-area: head;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 3px;
    padding: 4px 6px;
    background: var(--frame-head);
    border-bottom: 1px solid rgb(255 255 255 / 14%);
  }
  .fallback-name {
    font-size: 0.68rem;
    font-weight: 700;
    color: #f8fafc;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .fallback-cost {
    font-size: 0.6rem;
    color: #cbd5e1;
    flex-shrink: 0;
  }
  .fallback-art {
    grid-area: art;
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    padding: 4px;
    background:
      radial-gradient(circle at 50% 42%, rgb(255 255 255 / 9%), transparent 68%),
      rgb(0 0 0 / 24%);
  }
  .art-emblem {
    font-size: 1rem;
    color: var(--frame-accent);
    opacity: 0.55;
  }
  .art-status {
    font-size: 0.56rem;
    line-height: 1.15;
    color: #cbd5e1;
    text-align: center;
  }
  .fallback-type {
    grid-area: type;
    padding: 2px 6px;
    font-size: 0.58rem;
    font-weight: 600;
    color: #e2e8f0;
    background: var(--frame-head);
    border-top: 1px solid rgb(255 255 255 / 12%);
    border-bottom: 1px solid rgb(255 255 255 / 12%);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .fallback-text {
    grid-area: text;
    margin: 0;
    padding: 4px 6px 14px;
    font-size: 0.58rem;
    line-height: 1.24;
    color: #e2e8f0;
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 4;
    line-clamp: 4;
    -webkit-box-orient: vertical;
  }
  .fallback-pt {
    position: absolute;
    right: 4px;
    bottom: 4px;
    padding: 1px 5px;
    border-radius: 5px;
    background: rgb(11 16 26 / 94%);
    border: 1px solid rgb(255 255 255 / 28%);
    color: #f8fafc;
    font-size: 0.66rem;
    font-weight: 800;
  }
  .fallback-pt.buff { border-color: #34d399; color: #6ee7b7; }
  .fallback-pt.damaged { border-color: #f87171; color: #fca5a5; }

  .scan-overlays {
    position: absolute;
    inset: 2px;
    z-index: 3;
    pointer-events: none;
  }

  @container (max-width: 118px) {
    .fallback-text { display: none; }
    .fallback { grid-template-rows: auto 1fr auto; }
  }

  /* Contextual tools: zero permanent visual clutter; reachable via focus or error hover */
  .card-tools {
    position: absolute;
    bottom: calc(100% + 2px);
    right: 0;
    z-index: 6;
    display: inline-flex;
    gap: 3px;
    opacity: 0;
    pointer-events: none;
    transition: opacity 120ms ease;
  }
  /* Pointer focus is not always :focus-visible. The control must remain
     reachable after a tap and after programmatic focus following a mouse click. */
  .card-shell:has(.card:focus) .card-tools,
  .card-tools:focus-within,
  .card-shell:hover .card-tools {
    opacity: 1;
    pointer-events: auto;
  }
  .card-tools button {
    width: 22px;
    height: 22px;
    padding: 0;
    border-radius: 6px;
    border: 1px solid rgb(255 255 255 / 28%);
    background: rgb(9 13 22 / 92%);
    color: #f8fafc;
    font-size: 0.68rem;
    display: grid;
    place-items: center;
  }
  /* The tools appear when a card receives focus on touch. They must be usable
     with a finger, not merely scaled-up versions of desktop hover icons. */
  @media (pointer: coarse) {
    /* Two 44px controls side by side exceed a narrow fanned card and push the
       first tool outside the viewport. Stack them within the card's width. */
    .card-tools { flex-direction: column; }
    .card-tools button { width: 44px; height: 44px; font-size: .9rem; }
  }
</style>
