<script lang="ts">
  /**
   * Laboratorio · cara de carta.
   *
   * Un solo componente para la mano, el inspector y los pulsos de pila: la
   * ilustración es la superficie y el texto va *debajo* del arte, no encima de
   * un panel. Sin acciones: el padre decide qué significa un clic.
   */
  import { artFor, cropFor, isLand, paletteOf, pipsOf, typeLine, typefaceOf } from './cards.ts';
  import { lab } from './lab.svelte.ts';

  let {
    object,
    variant = 'hand',
    showText = false,
    cost = true,
    band = true
  }: {
    object: Record<string, unknown>;
    variant?: 'hand' | 'inspect' | 'thumb';
    showText?: boolean;
    cost?: boolean;
    /** false = el arte va limpio (el inspector pone el texto a su lado). */
    band?: boolean;
  } = $props();

  const name = $derived(String(object.name ?? 'Carta'));
  /**
   * Sin pintura propia hay tres formas de relleno, no una. Se comparan en la
   * propia mesa (variante) en vez de decidirlas de antemano:
   *  - `veil`: un velo mineral con la inicial, casi abstracto;
   *  - `sigil`: un sello heráldico con el color y el tipo de la carta;
   *  - `plate`: una lámina de color plano, la más sobria y la más rápida.
   */
  const fallback = $derived(lab.fallback);
  const face = $derived(typefaceOf(object));
  const pal = $derived(paletteOf(object));
  const art = $derived(artFor(name));
  const crop = $derived(cropFor(name));
  const pips = $derived(pipsOf(object.mana_cost));
  const line = $derived(typeLine(object));
  const text = $derived(String(object.oracle_text ?? ''));
  const power = $derived(object.power as number | string | null);
  const toughness = $derived(object.toughness as number | string | null);
</script>

<div class="face" data-pal={pal} data-variant={variant}>
  {#if art}
    <img
      src={art}
      alt=""
      draggable="false"
      style="object-position:{String(crop.x)}% {String(crop.y)}%;transform:scale({String(crop.zoom)})"
    />
  {:else if isLand(object)}
    <div class="landart" data-pal={pal} aria-hidden="true">
      <span class="monogram">{name.slice(0, 1)}</span>
      <span class="rings"></span>
    </div>
  {:else if fallback === 'veil'}
    <div class="veil" data-pal={pal} aria-hidden="true">
      <span class="veil-mark">{name.slice(0, 1)}</span>
      <span class="veil-grain"></span>
    </div>
  {:else if fallback === 'sigil'}
    <div class="sigil" data-pal={pal} aria-hidden="true">
      <span class="sigil-ring"></span>
      <span class="sigil-kind">{face === 'creature' ? '✦' : face === 'spell' ? '◈' : '◆'}</span>
    </div>
  {:else}
    <div class="plate" data-pal={pal} aria-hidden="true"></div>
  {/if}
  {#if cost && pips.length}
    <div class="costs">
      {#each pips as pip}<span class="pip" data-c={pip.color}>{pip.symbol}</span>{/each}
    </div>
  {/if}
  {#if band}
  <div class="band">
    <div class="names">
      <span class="cname">{name}</span>
      {#if variant !== 'thumb'}<span class="ctype">{line}</span>{/if}
    </div>
    {#if power != null && toughness != null}
      <span class="pt" class:boosted={Number(object.damage_marked ?? 0) > 0}>{power}/{toughness}</span>
    {/if}
  </div>
  {/if}
  {#if showText && text}
    <p class="rules">{text}</p>
  {/if}
</div>

<style>
  .face { position: relative; width: 100%; height: 100%; overflow: hidden; background: #0d1211; }
  .face img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .face[data-variant='inspect'] { aspect-ratio: 4 / 3; }
  .face::after {
    content: ''; position: absolute; inset: 0;
    background: linear-gradient(180deg, rgb(6 10 9 / 6%) 0%, transparent 38%, rgb(4 8 7 / 88%) 100%);
  }
  .face[data-pal='paper'] { background: radial-gradient(circle at 40% 20%, #e6dcc2, #8f8467); }
  .face[data-pal='gold'] { background: radial-gradient(circle at 40% 20%, #e0c98c, #7d6a3f); }
  .face[data-pal='rose'] { background: radial-gradient(circle at 40% 20%, #c98a72, #5d2f28); }
  .face[data-pal='storm'] { background: radial-gradient(circle at 40% 20%, #7fa6c9, #24405a); }
  .face[data-pal='venom'] { background: radial-gradient(circle at 40% 20%, #86ab74, #2b3f28); }
  .face[data-pal='ash'] { background: radial-gradient(circle at 40% 20%, #8b8079, #2b2523); }

  .landart { position: absolute; inset: 0; display: grid; place-items: center; overflow: hidden; }
  .landart::before {
    content: ''; position: absolute; inset: 0;
    background:
      radial-gradient(100% 62% at 34% 6%, rgb(255 255 255 / 34%), transparent 62%),
      radial-gradient(70% 54% at 50% 112%, rgb(0 0 0 / 48%), transparent 70%);
  }
  .landart .rings {
    position: absolute; inset: 16% 12%;
    border-radius: 50%; border: 1px solid rgb(255 255 255 / 16%);
    box-shadow: inset 0 0 0 10px rgb(255 255 255 / 5%), inset 0 0 0 22px rgb(0 0 0 / 8%);
    transform: rotate(-12deg) scaleY(.72);
  }
  .landart .monogram {
    position: relative; z-index: 2;
    font-family: 'Lab Display', serif; font-weight: 700; font-size: 46px;
    color: rgb(255 255 255 / 42%); text-shadow: 0 6px 20px rgb(0 0 0 / 45%);
  }
  .noart { position: absolute; inset: 0; display: grid; place-items: center; }
  .noart span {
    font-family: 'Lab Display', serif; font-size: 64px; color: rgb(255 255 255 / 22%);
    text-shadow: 0 6px 20px rgb(0 0 0 / 45%);
  }
  .costs { position: absolute; top: 6px; left: 6px; z-index: 3; display: flex; gap: 2px; }
  .band {
    position: absolute; left: 0; right: 0; bottom: 0; z-index: 2;
    padding: 7px 8px 8px; display: flex; align-items: flex-end; justify-content: space-between; gap: 6px;
  }
  .names { display: flex; flex-direction: column; min-width: 0; gap: 1px; }
  .cname {
    font-family: 'Lab Display', serif; font-weight: 500; font-size: 12px; line-height: 1.15;
    letter-spacing: .04em; color: #f6f0e2; text-shadow: 0 1px 4px rgb(0 0 0 / 90%);
    overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
  }
  .ctype { font-size: 7.8px; letter-spacing: .08em; text-transform: uppercase; color: rgb(233 226 210 / 58%); }
  .pt.boosted { background: linear-gradient(180deg, #ffd7c6, #dd9472); }
  .pt {
    flex: 0 0 auto; min-width: 40px; padding: 3px 8px 4px; border-radius: 5px; text-align: center;
    font-family: 'Lab Ui', sans-serif; font-weight: 700; font-size: 13.5px; font-variant-numeric: tabular-nums;
    color: #10140f; background: linear-gradient(180deg, #f4e6c4, #d9c296);
    box-shadow: 0 2px 6px rgb(0 0 0 / 60%), inset 0 1px 0 rgb(255 255 255 / 70%);
  }
  .rules {
    position: absolute; left: 0; right: 0; bottom: 0; margin: 0; z-index: 3;
    padding: 9px 10px 10px; font-family: 'Lab Text', serif; font-size: 10.5px; line-height: 1.35;
    color: #eae3d4; background: linear-gradient(180deg, rgb(6 10 9 / 0%), rgb(4 8 7 / 96%) 34%);
    white-space: pre-line;
  }
  .face[data-variant='inspect'] .cname { font-size: 15px; }
  .face[data-variant='inspect'] .ctype { font-size: 9px; }
  .face[data-variant='thumb'] .cname { display: none; }
  .face[data-variant='thumb'] .band { display: none; }
  .pip {
    width: 15px; height: 15px; border-radius: 50%; display: grid; place-items: center;
    font-size: 8.5px; font-weight: 700; line-height: 1; color: #10140f;
    box-shadow: inset 0 0 0 1px rgb(255 255 255 / 45%), 0 1px 3px rgb(0 0 0 / 50%);
    font-family: 'Lab Ui', sans-serif;
  }
  .pip[data-c='w'] { background: linear-gradient(180deg, #fffdf2, #e6d9b8); }
  .pip[data-c='u'] { background: linear-gradient(180deg, #cfe6ff, #86aed4); }
  .pip[data-c='b'] { background: linear-gradient(180deg, #bbaea7, #5e5450); }
  .pip[data-c='r'] { background: linear-gradient(180deg, #ffcdb4, #d97a5a); }
  .pip[data-c='g'] { background: linear-gradient(180deg, #cfeac0, #85af74); }
  .pip[data-c='c'] { background: linear-gradient(180deg, #e6e5e1, #a9a8a2); }
  .pip[data-c='x'] { background: linear-gradient(180deg, #e3d6ff, #a08ec9); }

  /* --- relleno comparado: tres formas de estar sin pintura --- */
  .veil, .sigil, .plate { position: absolute; inset: 0; overflow: hidden; }

  .veil::before {
    content: ''; position: absolute; inset: -10%;
    background:
      conic-gradient(from 210deg at 30% 20%, rgb(255 255 255 / 16%), transparent 40%),
      radial-gradient(80% 60% at 70% 90%, rgb(0 0 0 / 55%), transparent 70%);
  }
  .veil-grain {
    position: absolute; inset: 0; opacity: .35; mix-blend-mode: overlay;
    background-image: radial-gradient(rgb(255 255 255 / 45%) .5px, transparent .5px);
    background-size: 3px 3px;
  }
  .veil-mark {
    position: absolute; inset: 0; display: grid; place-items: center;
    font-family: 'Lab Display', serif; font-size: 54px; letter-spacing: .04em;
    color: rgb(255 255 255 / 34%); text-shadow: 0 8px 24px rgb(0 0 0 / 55%);
  }

  .sigil { display: grid; place-items: center; }
  .sigil::before {
    content: ''; position: absolute; inset: 0;
    background: radial-gradient(70% 70% at 50% 46%, rgb(255 255 255 / 22%), transparent 68%);
  }
  .sigil-ring {
    position: absolute; width: 56%; aspect-ratio: 1; border-radius: 50%;
    border: 1px solid rgb(255 255 255 / 40%);
    box-shadow: inset 0 0 0 6px rgb(0 0 0 / 18%), 0 0 24px rgb(0 0 0 / 35%);
  }
  .sigil-kind {
    position: relative; z-index: 2; font-size: 26px; color: rgb(255 255 255 / 62%);
    text-shadow: 0 4px 14px rgb(0 0 0 / 60%);
  }

  .plate::before {
    content: ''; position: absolute; inset: 0;
    background: linear-gradient(168deg, rgb(255 255 255 / 14%), transparent 54%, rgb(0 0 0 / 34%));
  }
</style>
