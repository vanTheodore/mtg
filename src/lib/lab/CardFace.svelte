<script lang="ts">
  /**
   * Laboratorio · cara de carta.
   *
   * Una carta es *la* carta, no una tarjeta de datos: el arte ocupa el cromo
   * entero y sólo hay tres capas de lectura, de fuera hacia dentro:
   *
   *  1. el marco (filete de color, sombra de papel),
   *  2. la banda (nombre, tipo y P/T),
   *  3. las **marcas de estado**, que sólo aparecen cuando existen: vuelo,
   *     arrollar, prisa, toque mortal, vigilancia, daño marcado contra
   *     resistencia, contadores, girada, aura colgada.
   *
   * Regla de la ronda: nada de etiquetas permanentes. Un símbolo propio se lee
   * sin leer; si no hay estado, la carta no enseña nada más que su arte.
   */
  import { isLand, paletteOf, pipsOf, typeLine, typefaceOf } from './cards.ts';
  import { presentationOf, type ArtTreatment } from './art.ts';
  import { lab } from './lab.svelte.ts';

  let {
    object,
    variant = 'hand',
    showText = false,
    cost = true,
    band = true,
    scale = 1,
    treatment = 'traditional'
  }: {
    object: Record<string, unknown>;
    variant?: 'hand' | 'inspect' | 'thumb' | 'land';
    showText?: boolean;
    cost?: boolean;
    /** false = el arte va limpio (el inspector pone el texto a su lado). */
    band?: boolean;
    /** Ajuste tipográfico cuando la carta se dibuja muy pequeña. */
    scale?: number;
    /** `reimagined` = sólo arte y tipografía propia (tema opcional). */
    treatment?: ArtTreatment;
  } = $props();

  const name = $derived(String(object.name ?? 'Carta'));
  const fallback = $derived(lab.fallback);
  const face = $derived(typefaceOf(object));
  const pal = $derived(paletteOf(object));
  const art = $derived(presentationOf(name, lab.artPreference));
  const crop = $derived(art.crop);
  const pips = $derived(pipsOf(object.mana_cost));
  const line = $derived(typeLine(object));
  const text = $derived(String(object.oracle_text ?? ''));
  const power = $derived(numOf(object.power));
  const toughness = $derived(numOf(object.toughness));
  const loyalty = $derived(numOf(object.loyalty));
  const damage = $derived(Number(object.damage_marked ?? 0));
  const mv = $derived(pips.reduce<number>((sum, pip) => sum + (pip.color === 'x' ? 0 : Number(pip.symbol) || (pip.color === 'c' ? 0 : 1)), 0));

  function numOf(value: unknown): number | null {
    if (typeof value === 'number') return value;
    if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
    return null;
  }

  /** Palabras clave que la mesa dibuja con su propio signo. */
  const KEYWORD_MARK: Record<string, { glyph: string; label: string }> = {
    Flying: { glyph: 'air', label: 'Vuelo' },
    Reach: { glyph: 'web', label: 'Alcance' },
    Trample: { glyph: 'tread', label: 'Arrolla' },
    FirstStrike: { glyph: 'flash', label: 'Daña primero' },
    DoubleStrike: { glyph: 'double', label: 'Daña dos veces' },
    Deathtouch: { glyph: 'venom', label: 'Toque mortal' },
    Vigilance: { glyph: 'eye', label: 'Vigilancia' },
    Haste: { glyph: 'spur', label: 'Prisa' },
    Lifelink: { glyph: 'heart', label: 'Vínculo vital' },
    Menace: { glyph: 'mask', label: 'Amenaza' },
    Defender: { glyph: 'wall', label: 'Defensor' },
    Indestructible: { glyph: 'shield', label: 'Indestructible' },
    Hexproof: { glyph: 'ward', label: 'Antimaleficio' },
    Prowess: { glyph: 'spark', label: 'Destreza' }
  };

  const marks = $derived.by(() => {
    const raw = Array.isArray(object.keywords) ? (object.keywords as unknown[]) : [];
    const list: { key: string; glyph: string; label: string }[] = [];
    for (const entry of raw) {
      const key = typeof entry === 'string' ? entry : String((entry as { type?: unknown })?.type ?? '');
      const mark = KEYWORD_MARK[key];
      if (mark && !list.some((m) => m.key === key)) list.push({ key, ...mark });
    }
    return list;
  });

  /** Resistencia efectiva: la impresa menos el daño marcado. */
  /** Contadores: se dibujan sólo los que existen, y con su propio signo. */
  const counterList = $derived.by(() => {
    const raw = object.counters;
    if (!raw) return [] as [string, number][];
    const entries = Array.isArray(raw) ? (raw as [string, number][]) : Object.entries(raw as Record<string, number>);
    return entries.filter(([, value]) => Number(value) > 0).map(([kind, value]) => [String(kind), Number(value)] as [string, number]);
  });
  const COUNTER_NAME: Record<string, string> = {
    P1P1: '+1/+1', M1M1: '−1/−1', loyalty: 'lealtad', defense: 'defensa', charge: 'carga', stun: 'aturdimiento', lore: 'relato'
  };
  const counterName = (kind: string) => COUNTER_NAME[kind] ?? kind;

  const effectiveToughness = $derived(toughness !== null ? toughness - damage : null);
  const lethal = $derived(effectiveToughness !== null && effectiveToughness <= 0);
</script>

<div
  class="face"
  data-pal={pal}
  data-variant={variant}
  data-face={face}
  data-art={art.source}
  data-treatment={treatment}
  data-damaged={damage > 0 ? 'true' : undefined}
  data-lethal={lethal ? 'true' : undefined}
  style="--s:{scale}"
>
  {#if art.url}
    <img
      class="art"
      src={art.url}
      alt=""
      draggable="false"
      style="object-position:{String(crop.x)}% {String(crop.y)}%;transform:scale({String(crop.zoom)})"
    />
    {#if treatment === 'reimagined'}
      <span class="plate-glow" aria-hidden="true"></span>
    {/if}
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
      <span class="sigil-kind">{face === 'creature' ? 'creature' : face === 'spell' ? 'spell' : 'permanent'}</span>
    </div>
  {:else}
    <div class="plate" data-pal={pal} aria-hidden="true"></div>
  {/if}

  <!-- valor de maná: el único número que va siempre sobre el arte -->
  {#if cost && mv > 0}
    <span class="mv" aria-label={`Valor de maná ${mv}`}>{mv}</span>
  {:else if cost && pips.length}
    <span class="mv" data-x="true">{pips.map((p) => p.symbol).join('')}</span>
  {/if}

  <!-- estado: sólo lo que existe -->
  {#if marks.length || damage > 0 || loyalty !== null}
    <span class="marks">
      {#if loyalty !== null}
        <span class="mark" data-kind="loyalty" title="Lealtad">{loyalty}</span>
      {/if}
      {#each marks as mark (mark.key)}
        <span class="mark" data-kind={mark.glyph} title={mark.label}>
          <span class="glyph" aria-hidden="true"></span>
        </span>
      {/each}
      {#if damage > 0}
        <span class="mark" data-kind="damage" title={`${damage} de daño marcado`}>{damage}</span>
      {/if}
    </span>
  {/if}

  {#if counterList.length}
    <span class="counters">
      {#each counterList as [kind, count] (kind)}
        <span class="counter" data-kind={kind} title={`${count} ${counterName(kind)}`}>
          {#if kind === 'P1P1' || kind === 'PlusOnePlusOne'}+{#if count > 1}{count}{/if}
          {:else if kind === 'M1M1' || kind === 'MinusOneMinusOne'}−{#if count > 1}{count}{/if}
          {:else}{count}{/if}
        </span>
      {/each}
    </span>
  {/if}

  {#if band}
    <div class="band">
      <div class="names">
        <span class="cname">{name}</span>
        {#if variant !== 'thumb' && variant !== 'land' && scale > 1.02}<span class="ctype">{line}</span>{/if}
      </div>
      {#if power !== null && toughness !== null}
        <span class="pt" class:hit={damage > 0} class:sick={object.summoning_sick === true}>
          {power}<span class="slash">/</span>{toughness}{#if damage > 0}<span class="eff">{effectiveToughness}</span>{/if}
        </span>
      {/if}
    </div>
  {/if}

  {#if showText && text}
    <p class="rules">{text}</p>
  {/if}
</div>

<style>
  .face {
    --s: 1;
    position: relative; width: 100%; height: 100%; overflow: hidden;
    container-type: size;
    border-radius: inherit;
    background: #0d1211;
    font-size: calc(12px * var(--s));
  }
  .face .art { width: 100%; height: 100%; object-fit: cover; display: block; }
  .face[data-variant='inspect'] { aspect-ratio: 4 / 3; }
  /* veladura inferior para que el nombre se lea sobre cualquier ilustración */
  .face::after {
    content: ''; position: absolute; inset: 0; pointer-events: none;
    background:
      linear-gradient(180deg, rgb(6 10 9 / 34%) 0%, transparent 22%, transparent 54%, rgb(4 8 7 / 92%) 100%);
  }
  /* el daño tiñe la carta, no la etiqueta */
  .face[data-damaged='true'] .art { filter: saturate(.82) brightness(.86); }
  .face[data-damaged='true']::before {
    content: ''; position: absolute; inset: 0; z-index: 1; pointer-events: none;
    background:
      radial-gradient(120% 80% at 50% 120%, rgb(196 60 40 / 34%), transparent 62%),
      linear-gradient(180deg, transparent 60%, rgb(150 40 26 / 26%) 100%);
  }
  .face[data-lethal='true'] .art { filter: grayscale(.72) brightness(.6); }
  .face[data-lethal='true']::before { background: radial-gradient(120% 90% at 50% 100%, rgb(0 0 0 / 62%), rgb(0 0 0 / 18%)); }

  .face[data-pal='paper'] { background: radial-gradient(circle at 40% 20%, #e6dcc2, #8f8467); }
  .face[data-pal='gold'] { background: radial-gradient(circle at 40% 20%, #e0c98c, #7d6a3f); }
  .face[data-pal='rose'] { background: radial-gradient(circle at 40% 20%, #c98a72, #5d2f28); }
  .face[data-pal='storm'] { background: radial-gradient(circle at 40% 20%, #7fa6c9, #24405a); }
  .face[data-pal='venom'] { background: radial-gradient(circle at 40% 20%, #86ab74, #2b3f28); }
  .face[data-pal='ash'] { background: radial-gradient(circle at 40% 20%, #8b8079, #2b2523); }

  /* ---- rellenos sin ilustración ---- */
  .landart { position: absolute; inset: 0; display: grid; place-items: center; overflow: hidden; }
  .landart::before {
    content: ''; position: absolute; inset: 0;
    background:
      radial-gradient(100% 62% at 34% 6%, rgb(255 255 255 / 34%), transparent 62%),
      radial-gradient(70% 54% at 50% 112%, rgb(0 0 0 / 48%), transparent 70%);
  }
  .landart .rings {
    position: absolute; inset: 18% 14%;
    border-radius: 50%; border: 1px solid rgb(255 255 255 / 16%);
    box-shadow: inset 0 0 0 8px rgb(255 255 255 / 5%), inset 0 0 0 18px rgb(0 0 0 / 8%);
    transform: rotate(-12deg) scaleY(.72);
  }
  .landart .monogram {
    position: relative; z-index: 2;
    font-family: 'Lab Display', serif; font-weight: 700; font-size: 26cqw;
    color: rgb(255 255 255 / 40%); text-shadow: 0 6px 20px rgb(0 0 0 / 45%);
  }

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
    font-family: 'Lab Display', serif; font-size: 26cqw; letter-spacing: .04em;
    color: rgb(255 255 255 / 30%); text-shadow: 0 8px 24px rgb(0 0 0 / 55%);
  }
  .sigil { display: grid; place-items: center; }
  .sigil::before {
    content: ''; position: absolute; inset: 0;
    background: radial-gradient(70% 70% at 50% 46%, rgb(255 255 255 / 22%), transparent 68%);
  }
  .sigil-ring {
    position: absolute; width: 52%; aspect-ratio: 1; border-radius: 50%;
    border: 1px solid rgb(255 255 255 / 38%);
    box-shadow: inset 0 0 0 5px rgb(0 0 0 / 20%), 0 0 24px rgb(0 0 0 / 35%);
  }
  .sigil-kind {
    position: relative; z-index: 2; font-family: 'Lab Text', serif; font-style: italic;
    font-size: 7cqw; letter-spacing: .16em; text-transform: uppercase;
    color: rgb(255 255 255 / 58%); text-shadow: 0 4px 14px rgb(0 0 0 / 60%);
  }
  .plate::before {
    content: ''; position: absolute; inset: 0;
    background: linear-gradient(168deg, rgb(255 255 255 / 14%), transparent 54%, rgb(0 0 0 / 34%));
  }

  /* ---- valor de maná ---- */
  .mv {
    position: absolute; z-index: 4; top: 5px; left: 5px;
    min-width: calc(17px * var(--s)); height: calc(17px * var(--s)); padding: 0 4px;
    display: grid; place-items: center; border-radius: 999px;
    font-family: 'Lab Ui', sans-serif; font-size: calc(9.5px * var(--s)); font-weight: 700;
    color: #10140f; background: linear-gradient(180deg, #f2e6c8, #d5bd93);
    box-shadow: 0 2px 6px rgb(0 0 0 / 55%), inset 0 1px 0 rgb(255 255 255 / 70%);
    font-variant-numeric: tabular-nums;
  }
  .mv[data-x='true'] { font-size: calc(8px * var(--s)); letter-spacing: .02em; }

  /* ---- marcas de estado ---- */
  .marks {
    position: absolute; z-index: 4; top: 5px; right: 5px;
    display: flex; align-items: center; gap: 3px; flex-wrap: wrap; justify-content: flex-end;
    max-width: 70%;
  }
  .mark {
    width: calc(17px * var(--s)); height: calc(17px * var(--s));
    display: grid; place-items: center; border-radius: 50%;
    font-family: 'Lab Ui', sans-serif; font-size: calc(9px * var(--s)); font-weight: 700;
    color: #f4ecdc; font-variant-numeric: tabular-nums;
    background: rgb(9 13 12 / 78%);
    box-shadow: inset 0 0 0 1px rgb(255 255 255 / 26%), 0 2px 6px rgb(0 0 0 / 55%);
    backdrop-filter: blur(2px);
  }
  .mark[data-kind='damage'] { color: #2a0f0a; background: linear-gradient(180deg, #ffcdb9, #d9785f); box-shadow: 0 2px 6px rgb(0 0 0 / 55%); }
  .mark[data-kind='loyalty'] { color: #2a1a05; background: linear-gradient(180deg, #f6e2b4, #cfa96a); }

  /* los glifos se dibujan con CSS: un trazo cada uno, sin fuente de iconos */
  .glyph { width: calc(10px * var(--s)); height: calc(10px * var(--s)); position: relative; display: block; box-sizing: border-box; }
  /* vuelo: una cuña ascendente */
  .glyph { border-top: 1.5px solid currentColor; transform: skewX(-18deg); }
  .mark[data-kind='web'] .glyph { border-top: 0; border: 0; background:
      linear-gradient(0deg, transparent 46%, currentColor 46%, currentColor 54%, transparent 54%),
      linear-gradient(90deg, transparent 46%, currentColor 46%, currentColor 54%, transparent 54%); opacity: .85; }
  .mark[data-kind='tread'] .glyph { border: 0; border-bottom: 1.5px solid currentColor; box-shadow: 0 3px 0 -1px currentColor; transform: none; }
  .mark[data-kind='flash'] .glyph { border: 0; background: linear-gradient(115deg, transparent 42%, currentColor 42%, currentColor 58%, transparent 58%); transform: none; }
  .mark[data-kind='double'] .glyph { border: 0; background:
      linear-gradient(115deg, transparent 42%, currentColor 42%, currentColor 52%, transparent 52%),
      linear-gradient(115deg, transparent 62%, currentColor 62%, currentColor 72%, transparent 72%); transform: none; }
  .mark[data-kind='venom'] .glyph { border: 0; border-radius: 50% 50% 50% 0; background: currentColor; transform: rotate(-45deg) scale(.8); }
  .mark[data-kind='eye'] .glyph { border: 0; border: 1.5px solid currentColor; border-radius: 50% / 60%; transform: none; }
  .mark[data-kind='eye'] .glyph::before { content: ''; position: absolute; inset: 30%; border-radius: 50%; background: currentColor; }
  .mark[data-kind='spur'] .glyph { border: 0; background: linear-gradient(90deg, currentColor 0 40%, transparent 40% 60%, currentColor 60%); transform: skewX(-24deg); }
  .mark[data-kind='heart'] .glyph { border: 0; background: currentColor; clip-path: polygon(50% 100%, 4% 46%, 4% 22%, 26% 6%, 50% 22%, 74% 6%, 96% 22%, 96% 46%); }
  .mark[data-kind='mask'] .glyph { border: 0; border-radius: 50% 50% 20% 20%; background: currentColor; transform: none; }
  .mark[data-kind='wall'] .glyph { border: 0; border: 1.5px solid currentColor; border-radius: 2px; }
  .mark[data-kind='shield'] .glyph { border: 0; background: currentColor; clip-path: polygon(50% 0, 100% 18%, 88% 78%, 50% 100%, 12% 78%, 0 18%); }
  .mark[data-kind='ward'] .glyph { border: 0; border: 1.5px solid currentColor; border-radius: 50%; }
  .mark[data-kind='spark'] .glyph { border: 0; background: currentColor; clip-path: polygon(50% 0, 62% 38%, 100% 50%, 62% 62%, 50% 100%, 38% 62%, 0 50%, 38% 38%); }

  /* ---- cromo tradicional: filete de color bajo el arte ---- */
  .face[data-treatment='traditional']::before {
    content: ''; position: absolute; inset: 0; z-index: 2; pointer-events: none; border-radius: inherit;
    box-shadow: inset 0 0 0 1px rgb(255 255 255 / 14%), inset 0 0 0 3px rgb(0 0 0 / 34%);
  }
  .face[data-treatment='traditional'][data-pal='paper'] { box-shadow: inset 0 0 0 3px #cfc0a0; }
  .face[data-treatment='traditional'][data-pal='gold'] { box-shadow: inset 0 0 0 3px #c3a86d; }
  .face[data-treatment='traditional'][data-pal='rose'] { box-shadow: inset 0 0 0 3px #b5715c; }
  .face[data-treatment='traditional'][data-pal='storm'] { box-shadow: inset 0 0 0 3px #6f95b8; }
  .face[data-treatment='traditional'][data-pal='venom'] { box-shadow: inset 0 0 0 3px #7fa06d; }
  .face[data-treatment='traditional'][data-pal='ash'] { box-shadow: inset 0 0 0 3px #6d625c; }
  /* en cromo tradicional el arte termina ANTES de la banda de nombre */
  .face[data-treatment='traditional'] .art { position: absolute; inset: 0 0 17% 0; height: 83%; }
  .face[data-treatment='traditional']::after {
    background: linear-gradient(180deg, rgb(6 10 9 / 26%) 0%, transparent 16%, transparent 52%, rgb(6 9 8 / 52%) 72%, rgb(4 8 7 / 99%) 84%, #050a09 100%);
  }
  .face[data-treatment='traditional'] .band {
    background: linear-gradient(180deg, rgb(9 14 13 / 96%), rgb(5 9 8 / 99%));
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 9%);
    align-items: center;
  }

  /* ---- contadores: una ficha por tipo, sobre el arte ---- */
  .counters {
    position: absolute; z-index: 4; left: 5px; bottom: calc(30% + 2px);
    display: flex; flex-direction: column; gap: 3px; align-items: flex-start;
  }
  .counter {
    min-width: calc(18px * var(--s)); height: calc(18px * var(--s)); padding: 0 3px;
    display: grid; place-items: center; border-radius: 5px;
    font-family: 'Lab Ui', sans-serif; font-weight: 700; font-size: calc(10px * var(--s));
    color: #0e1410; background: linear-gradient(180deg, #dcf7c4, #93cf78);
    box-shadow: 0 2px 7px rgb(0 0 0 / 62%), inset 0 1px 0 rgb(255 255 255 / 62%);
    font-variant-numeric: tabular-nums;
  }
  .counter[data-kind='M1M1'], .counter[data-kind='MinusOneMinusOne'] { background: linear-gradient(180deg, #ffd0c2, #d97f66); }
  .counter[data-kind='loyalty'], .counter[data-kind='Loyalty'] { background: linear-gradient(180deg, #f8e6bb, #d2ab6b); }

  /* ---- banda ---- */
  .band {
    position: absolute; left: 0; right: 0; bottom: 0; z-index: 3;
    padding: calc(6px * var(--s)) calc(7px * var(--s)) calc(7px * var(--s));
    display: flex; align-items: flex-end; justify-content: space-between; gap: 6px;
  }
  .names { display: flex; flex-direction: column; min-width: 0; gap: 1px; }
  .cname {
    font-family: 'Lab Display', serif; font-weight: 500; font-size: calc(11.5px * var(--s)); line-height: 1.12;
    letter-spacing: .02em; color: #f7f1e3; text-shadow: 0 1px 5px rgb(0 0 0 / 92%);
    overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
    overflow-wrap: anywhere;
  }
  .ctype { font-size: calc(7.4px * var(--s)); letter-spacing: .07em; text-transform: uppercase; color: rgb(233 226 210 / 62%); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pt {
    flex: 0 0 auto; min-width: calc(40px * var(--s)); padding: calc(2.5px * var(--s)) calc(6px * var(--s)) calc(3px * var(--s));
    border-radius: 4px; text-align: center;
    font-family: 'Lab Ui', sans-serif; font-weight: 700; font-size: calc(13px * var(--s)); font-variant-numeric: tabular-nums;
    color: #10140f; background: linear-gradient(180deg, #f4e6c4, #d9c296);
    box-shadow: 0 2px 6px rgb(0 0 0 / 60%), inset 0 1px 0 rgb(255 255 255 / 70%);
    display: flex; align-items: baseline; justify-content: center; gap: 2px;
  }
  .pt .slash { opacity: .5; font-weight: 500; }
  .pt.hit { background: linear-gradient(180deg, #ffd2c1, #dc8468); }
  .pt.sick { opacity: .82; }
  /* la resistencia efectiva se lee como corrección, no como segundo número grande */
  .pt .eff { font-size: calc(8.5px * var(--s)); font-weight: 700; opacity: .78; margin-left: 1px; }

  .rules {
    position: absolute; left: 0; right: 0; bottom: 0; margin: 0; z-index: 5;
    padding: 9px 10px 10px; font-family: 'Lab Text', serif; font-size: calc(10.5px * var(--s)); line-height: 1.35;
    color: #eae3d4; background: linear-gradient(180deg, rgb(6 10 9 / 0%), rgb(4 8 7 / 96%) 34%);
    white-space: pre-line;
  }
  .face[data-variant='inspect'] .cname { font-size: calc(15px * var(--s)); }
  .face[data-variant='inspect'] .ctype { font-size: calc(9px * var(--s)); }
  .face[data-variant='thumb'] .cname { display: none; }
  .face[data-variant='thumb'] .band { display: none; }
  .face[data-variant='thumb'] .marks { display: none; }

  /* ---- tratamiento propio: el arte es la carta, sin cromo ni banda ---- */
  .face[data-treatment='reimagined'] { border-radius: 0; }
  .face[data-treatment='reimagined']::after {
    background:
      radial-gradient(120% 100% at 50% 0%, transparent 44%, rgb(3 6 6 / 86%) 100%),
      linear-gradient(180deg, transparent 58%, rgb(3 6 6 / 94%) 100%);
  }
  .face[data-treatment='reimagined'] .band {
    padding: calc(9px * var(--s)) calc(10px * var(--s)) calc(10px * var(--s));
  }
  .face[data-treatment='reimagined'] .cname {
    font-family: 'Lab Text', serif; font-style: italic; font-weight: 400;
    letter-spacing: .01em; font-size: calc(12.5px * var(--s));
    text-shadow: 0 2px 10px rgb(0 0 0 / 95%);
  }
  .face[data-treatment='reimagined'] .ctype { display: none; }
  .face[data-treatment='reimagined'] .pt {
    background: none; box-shadow: none; color: #f6eeda;
    font-family: 'Lab Display', serif; font-weight: 500;
    text-shadow: 0 2px 8px rgb(0 0 0 / 90%);
    min-width: 0; padding: 0 2px;
  }
  .face[data-treatment='reimagined'] .mv {
    background: none; box-shadow: none; color: rgb(246 238 218 / 88%);
    font-family: 'Lab Text', serif; font-style: italic; font-weight: 400;
    text-shadow: 0 2px 8px rgb(0 0 0 / 90%);
  }
  .face[data-treatment='reimagined'] .mark {
    background: rgb(6 9 8 / 62%); box-shadow: inset 0 0 0 1px rgb(255 255 255 / 18%);
  }
  .plate-glow {
    position: absolute; inset: 0; pointer-events: none; mix-blend-mode: soft-light;
    background: radial-gradient(80% 60% at 50% 12%, rgb(255 246 214 / 26%), transparent 70%);
  }
</style>
