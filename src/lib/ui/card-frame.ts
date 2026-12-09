/**
 * Phase card frame, color-identity gradients, counter badges, and keyword icons.
 *
 * Ported in spirit from Phase upstream `client/src/components/card/cardFrame.ts`
 * and `components/board/KeywordStrip.tsx` (`48da1400`, MIT OR Apache-2.0),
 * rewritten cleanly for Svelte 5 + native CSS custom properties with es-419
 * labels. Presentation only: never infers or alters engine rules.
 */
import type { CardMeta, GameObject } from '#lib/engine/types.ts';
import { isHidden } from '#lib/game/cards.ts';

export type FrameColor = 'W' | 'U' | 'B' | 'R' | 'G' | 'M' | 'A' | 'L' | 'C';

export interface FramePalette {
  id: FrameColor;
  border: string;
  headerBg: string;
  bodyBg: string;
  glow: string;
  accent: string;
}

const PALETTES: Record<FrameColor, FramePalette> = {
  W: {
    id: 'W',
    border: 'linear-gradient(155deg, #f3ecda 0%, #cfc19d 52%, #9e8d66 100%)',
    headerBg: 'linear-gradient(180deg, rgb(52 47 36 / 92%), rgb(32 29 22 / 94%))',
    bodyBg: 'radial-gradient(circle at 50% 28%, #3c3627, #1d1a14 82%)',
    glow: 'rgb(245 232 190 / 45%)',
    accent: '#efe3be'
  },
  U: {
    id: 'U',
    border: 'linear-gradient(155deg, #74b8ec 0%, #2f74b5 52%, #1b4674 100%)',
    headerBg: 'linear-gradient(180deg, rgb(18 42 68 / 92%), rgb(11 26 44 / 94%))',
    bodyBg: 'radial-gradient(circle at 50% 28%, #183554, #0c1b2c 82%)',
    glow: 'rgb(88 176 246 / 48%)',
    accent: '#7cc4fa'
  },
  B: {
    id: 'B',
    border: 'linear-gradient(155deg, #9889ab 0%, #564a66 52%, #2c2437 100%)',
    headerBg: 'linear-gradient(180deg, rgb(36 30 46 / 93%), rgb(20 17 27 / 95%))',
    bodyBg: 'radial-gradient(circle at 50% 28%, #2d2438, #14101a 82%)',
    glow: 'rgb(165 138 205 / 44%)',
    accent: '#baa6d6'
  },
  R: {
    id: 'R',
    border: 'linear-gradient(155deg, #eb8668 0%, #b8422b 52%, #742316 100%)',
    headerBg: 'linear-gradient(180deg, rgb(66 24 18 / 92%), rgb(40 14 11 / 94%))',
    bodyBg: 'radial-gradient(circle at 50% 28%, #4d1f18, #220d0a 82%)',
    glow: 'rgb(242 114 82 / 48%)',
    accent: '#f5957a'
  },
  G: {
    id: 'G',
    border: 'linear-gradient(155deg, #7ec68e 0%, #347d49 52%, #1d4c2b 100%)',
    headerBg: 'linear-gradient(180deg, rgb(19 48 28 / 92%), rgb(12 30 18 / 94%))',
    bodyBg: 'radial-gradient(circle at 50% 28%, #1d4429, #0d2113 82%)',
    glow: 'rgb(96 206 128 / 46%)',
    accent: '#8ad89c'
  },
  M: {
    id: 'M',
    border: 'linear-gradient(155deg, #f0d27a 0%, #c4973b 50%, #7d5b1b 100%)',
    headerBg: 'linear-gradient(180deg, rgb(56 43 18 / 92%), rgb(34 26 11 / 94%))',
    bodyBg: 'radial-gradient(circle at 50% 28%, #433417, #1e170a 82%)',
    glow: 'rgb(238 197 92 / 48%)',
    accent: '#f0ce73'
  },
  A: {
    id: 'A',
    border: 'linear-gradient(155deg, #b8c6d4 0%, #6f8092 52%, #404c59 100%)',
    headerBg: 'linear-gradient(180deg, rgb(34 42 52 / 92%), rgb(20 26 33 / 94%))',
    bodyBg: 'radial-gradient(circle at 50% 28%, #2a3542, #131820 82%)',
    glow: 'rgb(176 196 218 / 42%)',
    accent: '#c5d3e0'
  },
  L: {
    id: 'L',
    border: 'linear-gradient(155deg, #b8a384 0%, #78664d 52%, #473b2c 100%)',
    headerBg: 'linear-gradient(180deg, rgb(42 35 27 / 92%), rgb(25 21 16 / 94%))',
    bodyBg: 'radial-gradient(circle at 50% 28%, #342b20, #17130e 82%)',
    glow: 'rgb(198 175 138 / 42%)',
    accent: '#ccb798'
  },
  C: {
    id: 'C',
    border: 'linear-gradient(155deg, #9aa4b2 0%, #596373 52%, #313844 100%)',
    headerBg: 'linear-gradient(180deg, rgb(30 35 44 / 92%), rgb(18 21 27 / 94%))',
    bodyBg: 'radial-gradient(circle at 50% 28%, #252b36, #11141a 82%)',
    glow: 'rgb(156 168 186 / 40%)',
    accent: '#b4becd'
  }
};

const COLOR_MAP: Record<string, 'W' | 'U' | 'B' | 'R' | 'G'> = {
  White: 'W', W: 'W',
  Blue: 'U', U: 'U',
  Black: 'B', B: 'B',
  Red: 'R', R: 'R',
  Green: 'G', G: 'G'
};

const SUBTYPE_COLORS: Record<string, 'W' | 'U' | 'B' | 'R' | 'G'> = {
  Plains: 'W',
  Island: 'U',
  Swamp: 'B',
  Mountain: 'R',
  Forest: 'G'
};

function extractColors(obj: GameObject, meta?: CardMeta): Array<'W' | 'U' | 'B' | 'R' | 'G'> {
  const found = new Set<'W' | 'U' | 'B' | 'R' | 'G'>();
  const rawColors: unknown[] = Array.isArray(obj.color)
    ? obj.color
    : Array.isArray((obj as unknown as { colors?: unknown }).colors)
      ? ((obj as unknown as { colors: unknown[] }).colors)
      : (obj.token_art?.colors ?? []);
  for (const raw of rawColors) {
    const mapped = COLOR_MAP[String(raw)];
    if (mapped) found.add(mapped);
  }
  if (found.size > 0) return [...found];
  const cost = obj.mana_cost ?? meta?.mana_cost;
  if (typeof cost === 'string') {
    for (const code of ['W', 'U', 'B', 'R', 'G'] as const) {
      if (cost.includes(code)) found.add(code);
    }
  } else if (cost && typeof cost === 'object' && Array.isArray((cost as { shards?: unknown[] }).shards)) {
    for (const shard of (cost as { shards: unknown[] }).shards) {
      const text = typeof shard === 'string' ? shard : String((shard as { type?: unknown })?.type ?? '');
      for (const [key, val] of Object.entries(COLOR_MAP)) {
        if (text.includes(key)) found.add(val);
      }
    }
  }
  return [...found];
}

export function resolveFramePalette(obj: GameObject, meta?: CardMeta): FramePalette {
  if (isHidden(obj)) return PALETTES.C;
  const core = obj.card_types?.core_types ?? meta?.card_type?.core_types ?? [];
  const subtypes = obj.card_types?.subtypes ?? meta?.card_type?.subtypes ?? [];
  if (core.includes('Land')) {
    const landColors = new Set<'W' | 'U' | 'B' | 'R' | 'G'>();
    for (const sub of subtypes) {
      const c = SUBTYPE_COLORS[sub];
      if (c) landColors.add(c);
    }
    const nameLower = obj.name.toLowerCase();
    if (landColors.size === 0) {
      if (nameLower.includes('plains')) landColors.add('W');
      else if (nameLower.includes('island')) landColors.add('U');
      else if (nameLower.includes('swamp')) landColors.add('B');
      else if (nameLower.includes('mountain')) landColors.add('R');
      else if (nameLower.includes('forest')) landColors.add('G');
    }
    if (landColors.size === 1) return PALETTES[[...landColors][0]];
    if (landColors.size > 1) return PALETTES.M;
    return PALETTES.L;
  }
  const colors = extractColors(obj, meta);
  if (colors.length === 1) return PALETTES[colors[0]];
  if (colors.length > 1) return PALETTES.M;
  if (core.includes('Artifact')) return PALETTES.A;
  return PALETTES.C;
}

/** Phase represents unbounded loop quantities cleanly; format numbers or ∞. */
export function formatGameMagnitude(value: number | string | undefined | null): string {
  if (value === undefined || value === null) return '0';
  if (typeof value === 'string') return value === 'Infinity' || value === 'Unbounded' ? '∞' : value;
  if (!Number.isFinite(value)) return value === Infinity || value === -Infinity ? '∞' : String(value);
  return String(value);
}

export interface KeywordBadge {
  key: string;
  glyph: string;
  label: string;
  iconClass: string;
}

const KEYWORD_CATALOG: Record<string, { glyph: string; label: string }> = {
  Flying: { glyph: '🪽', label: 'Vuela' },
  FirstStrike: { glyph: '⚡', label: 'Daña primero' },
  DoubleStrike: { glyph: '⚔', label: 'Doble golpe' },
  Deathtouch: { glyph: '☠', label: 'Toque mortal' },
  Haste: { glyph: '💨', label: 'Prisa' },
  Hexproof: { glyph: '🛡', label: 'Antimaleficio' },
  Indestructible: { glyph: '❖', label: 'Indestructible' },
  Lifelink: { glyph: '♥', label: 'Vínculo vital' },
  Menace: { glyph: '👁', label: 'Amenaza' },
  Reach: { glyph: '🏹', label: 'Alcance' },
  Trample: { glyph: '🐾', label: 'Arrolla' },
  Vigilance: { glyph: '☀', label: 'Vigilancia' },
  Ward: { glyph: '◈', label: 'Guardia' },
  Defender: { glyph: '🧱', label: 'Defensor' },
  Flash: { glyph: '✦', label: 'Destello' }
};

export function extractKeywordBadges(obj: GameObject, published?: unknown[]): KeywordBadge[] {
  if (isHidden(obj)) return [];
  const raw = published ?? obj.keywords ?? obj.token_art?.keywords ?? [];
  const badges: KeywordBadge[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const name = typeof item === 'string'
      ? item
      : (item && typeof item === 'object' && 'type' in item ? String((item as { type: unknown }).type) : '');
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const known = KEYWORD_CATALOG[name];
    if (known) badges.push({ key: name, ...known, iconClass: `ms-ability-${name.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase()}` });
  }
  return badges.slice(0, 5);
}

export interface CounterBadge {
  key: string;
  label: string;
  tone: 'plus' | 'minus' | 'loyalty' | 'neutral';
}

const COUNTER_NAMES_ES: Record<string, { short: string; tone: CounterBadge['tone'] }> = {
  PlusOnePlusOne: { short: '+1/+1', tone: 'plus' },
  '+1/+1': { short: '+1/+1', tone: 'plus' },
  MinusOneMinusOne: { short: '-1/-1', tone: 'minus' },
  '-1/-1': { short: '-1/-1', tone: 'minus' },
  Loyalty: { short: 'Lealtad', tone: 'loyalty' },
  loyalty: { short: 'Lealtad', tone: 'loyalty' },
  Charge: { short: 'Carga', tone: 'neutral' },
  Shield: { short: 'Escudo', tone: 'plus' },
  Stun: { short: 'Aturdir', tone: 'minus' },
  Time: { short: 'Tiempo', tone: 'neutral' },
  Lore: { short: 'Saga', tone: 'neutral' },
  Finality: { short: 'Finalidad', tone: 'minus' },
  Oil: { short: 'Aceite', tone: 'neutral' },
  Energy: { short: 'Energía', tone: 'neutral' }
};

export function extractCounterBadges(obj: GameObject): CounterBadge[] {
  if (isHidden(obj) || !obj.counters) return [];
  const list: CounterBadge[] = [];
  for (const [key, count] of Object.entries(obj.counters)) {
    if (!count) continue;
    // Planeswalker loyalty is already shown on the bottom-left shield when `obj.loyalty != null`.
    if ((key === 'Loyalty' || key === 'loyalty') && obj.loyalty != null) continue;
    const mapped = COUNTER_NAMES_ES[key];
    const mag = formatGameMagnitude(count);
    if (mapped) {
      list.push({
        key,
        label: mapped.short.startsWith('+') || mapped.short.startsWith('-') ? `${mag} ${mapped.short}` : `${mapped.short} ${mag}`,
        tone: mapped.tone
      });
    } else {
      list.push({ key, label: `${key} ${mag}`, tone: 'neutral' });
    }
  }
  return list;
}

export function attachmentGlyph(attachment: GameObject): { glyph: string; kindLabel: string } {
  const sub = attachment.card_types?.subtypes ?? [];
  if (sub.includes('Equipment')) return { glyph: '⚒', kindLabel: 'Equipo' };
  if (sub.includes('Fortification')) return { glyph: '▣', kindLabel: 'Fortificación' };
  return { glyph: '✧', kindLabel: 'Aura' };
}

/** Phase cardFrame.ts display-color algorithm (default art-crop presentation). */
export function phaseTileFrame(obj: GameObject, commanderIdentity: string[] = []): { background: string; lightText: boolean } {
  const hex: Record<string, string> = { White: '#F5E6C8', Blue: '#0E68AB', Black: '#2B2B2B', Red: '#D32029', Green: '#00733E', Colorless: '#A8A29E' };
  const landSubtypes: Record<string, string> = { Plains: 'White', Island: 'Blue', Swamp: 'Black', Mountain: 'Red', Forest: 'Green' };
  const land = obj.card_types?.core_types?.includes('Land') ?? false;
  const colors = [...(obj.color ?? [])];
  const pips = obj.available_mana_pips;
  if (land && Array.isArray(pips) && pips.length) {
    const fromPips: string[] = [];
    for (const raw of pips) {
      if (!raw || typeof raw !== 'object') continue;
      const pip = raw as { type?: string; data?: unknown };
      const values = pip.type === 'Color' ? [pip.data] : pip.type === 'Colorless' ? ['Colorless']
        : pip.type === 'OneOfColors' || pip.type === 'CombinationOfColors' ? (Array.isArray(pip.data) ? pip.data : [])
        : pip.type === 'AnyInCommandersIdentity' ? commanderIdentity : [];
      for (const value of values) if (typeof value === 'string' && !fromPips.includes(value)) fromPips.push(value);
    }
    if (fromPips.length) colors.splice(0, colors.length, ...fromPips);
  }
  if (land && !colors.length) colors.push(...(obj.card_types?.subtypes ?? []).flatMap(s => landSubtypes[s] ? [landSubtypes[s]] : []));
  const hexes = colors.map(c => hex[c] ?? '#8E8E8E');
  const background = !hexes.length ? '#8E8E8E' : hexes.length === 1 ? hexes[0]! : `linear-gradient(to right, ${hexes.join(', ')})`;
  let lightText = false;
  if (colors.length === 1 && hex[colors[0]!]) {
    const value = hex[colors[0]!]!.slice(1);
    const [r, g, b] = [0, 2, 4].map(i => {
      const s = parseInt(value.slice(i, i + 2), 16) / 255;
      return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4;
    });
    lightText = .2126 * r! + .7152 * g! + .0722 * b! < .35;
  }
  return { background, lightText };
}
