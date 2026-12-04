/**
 * Laboratorio · identidad visual de las cartas.
 *
 * Aquí no hay reglas: sólo se decide *cómo se ve* un objeto que Phase ya
 * describió. El color, el tipo y el coste salen del DTO del motor; la
 * ilustración sale de un catálogo curado en `static/lab/art`.
 */

export type Pip = { symbol: string; color: 'w' | 'u' | 'b' | 'r' | 'g' | 'c' | 'x' };

const SHARD_COLOR: Record<string, Pip['color']> = {
  White: 'w', Blue: 'u', Black: 'b', Red: 'r', Green: 'g', Colorless: 'c',
  WhiteBlue: 'w', WhiteBlack: 'w', BlueBlack: 'u', BlueRed: 'u',
  BlackRed: 'b', BlackGreen: 'b', RedWhite: 'r', RedGreen: 'r',
  GreenWhite: 'g', GreenBlue: 'g',
  PhyrexianWhite: 'w', PhyrexianBlue: 'u', PhyrexianBlack: 'b',
  PhyrexianRed: 'r', PhyrexianGreen: 'g',
  PhyrexianWhiteBlue: 'w', PhyrexianWhiteBlack: 'w', PhyrexianBlueBlack: 'u',
  PhyrexianBlueRed: 'u', PhyrexianBlackRed: 'b', PhyrexianBlackGreen: 'b',
  PhyrexianRedWhite: 'r', PhyrexianRedGreen: 'r', PhyrexianGreenWhite: 'g',
  PhyrexianGreenBlue: 'g',
  ColorlessWhite: 'c', ColorlessBlue: 'c', ColorlessBlack: 'c',
  ColorlessRed: 'c', ColorlessGreen: 'c',
  Snow: 'c', X: 'x', TwoOrMoreColorSource: 'x',
  TwoWhite: 'w', TwoBlue: 'u', TwoBlack: 'b', TwoRed: 'r', TwoGreen: 'g'
};

const SHARD_SYMBOL: Record<string, string> = {
  White: 'W', Blue: 'U', Black: 'B', Red: 'R', Green: 'G', Colorless: 'C',
  Snow: 'S', X: 'X', TwoOrMoreColorSource: 'Z',
  WhiteBlue: 'WU', WhiteBlack: 'WB', BlueBlack: 'UB', BlueRed: 'UR',
  BlackRed: 'BR', BlackGreen: 'BG', RedWhite: 'RW', RedGreen: 'RG',
  GreenWhite: 'GW', GreenBlue: 'GU',
  PhyrexianWhite: 'WP', PhyrexianBlue: 'UP', PhyrexianBlack: 'BP',
  PhyrexianRed: 'RP', PhyrexianGreen: 'GP',
  TwoWhite: '2W', TwoBlue: '2U', TwoBlack: '2B', TwoRed: '2R', TwoGreen: '2G',
  ColorlessWhite: 'CW', ColorlessBlue: 'CU', ColorlessBlack: 'CB',
  ColorlessRed: 'CR', ColorlessGreen: 'CG'
};

function nameOf(shard: unknown): string {
  if (typeof shard === 'string') return shard;
  if (shard && typeof shard === 'object' && typeof (shard as { type?: unknown }).type === 'string') return (shard as { type: string }).type;
  return '';
}

/** Coste impreso como pips. Sólo lee el DTO; nunca decide si es pagable. */
export function pipsOf(cost: unknown): Pip[] {
  if (!cost || typeof cost !== 'object') return [];
  const c = cost as { type?: string; generic?: number; shards?: unknown[]; mana?: unknown[] };
  if (typeof c.type === 'string' && c.type !== 'Cost') return [];
  if (Array.isArray(c.mana)) return c.mana.flatMap(pipsOf);
  const pips: Pip[] = [];
  if (typeof c.generic === 'number' && c.generic > 0) pips.push({ symbol: String(c.generic), color: 'c' });
  for (const raw of Array.isArray(c.shards) ? c.shards : []) {
    const name = nameOf(raw);
    if (!name) continue;
    pips.push({ symbol: SHARD_SYMBOL[name] ?? name, color: SHARD_COLOR[name] ?? 'c' });
  }
  return pips;
}

export type Palette = 'paper' | 'gold' | 'rose' | 'storm' | 'venom' | 'ash';

const PIPS_TO_PALETTE: Record<string, Palette> = {
  W: 'paper', U: 'storm', B: 'ash', R: 'rose', G: 'venom'
};

export function paletteOf(object: Record<string, unknown>): Palette {
  const colors = (object.color as string[] | undefined) ?? [];
  const core = ((object.card_types as { core_types?: string[] } | undefined)?.core_types) ?? [];
  if (core.includes('Land')) {
    const subtype = ((object.card_types as { subtypes?: string[] } | undefined)?.subtypes?.[0]) ?? '';
    const byLand: Record<string, Palette> = { Plains: 'paper', Island: 'storm', Swamp: 'ash', Mountain: 'rose', Forest: 'venom' };
    return byLand[subtype] ?? 'gold';
  }
  if (colors.length === 1) return PIPS_TO_PALETTE[colors[0][0].toUpperCase()] ?? 'gold';
  if (colors.length > 1) return 'gold';
  return 'paper';
}

/**
 * Catálogo de ilustraciones curado. Las cartas sin obra propia caen a un
 * degradado del color de su marco: nunca se muestra un hueco gris.
 */
const ART: Record<string, string> = {
  'grizzly bears': 'grizzly-bears',
  'savannah lions': 'savannah-lions',
  'serra angel': 'serra-angel',
  'rancor': 'rancor',
  'lightning bolt': 'lightning-bolt',
  'goblin guide': 'goblin-guide',
  'monastery swiftspear': 'monastery-swiftspear',
  'blade splicer': 'blade-splicer',
  'kalonian tusker': 'kalonian-tusker',
  'leatherback baloth': 'leatherback-baloth',
  'fervent champion': 'fervent-champion',
  'viashino pyromancer': 'viashino-pyromancer',
  'goblin chainwhirler': 'goblin-chainwhirler',
  'charging paladin': 'charging-paladin',
  'phyrexian golem': 'phryexian-golem',
  'giant growth': 'giant-growth',
  'colossal might': 'giant-growth',
  'shock': 'lightning-bolt',
  'swords to plowshares': 'serra-angel',
  'path to exile': 'charging-paladin',
  'baneslayer angel': 'serra-angel',
  'soldier of the pantheon': 'savannah-lions',
  'elite vanguard': 'savannah-lions'
};

export function artFor(name: string): string | null {
  const key = ART[name.toLowerCase()];
  return key ? `/lab/art/${key}.jpg` : null;
}

export type Typeface = 'land' | 'creature' | 'spell';

export function typefaceOf(object: Record<string, unknown>): Typeface {
  const core = ((object.card_types as { core_types?: string[] } | undefined)?.core_types) ?? [];
  if (core.includes('Land')) return 'land';
  if (core.includes('Creature')) return 'creature';
  return 'spell';
}

export function typeLine(object: Record<string, unknown>): string {
  const ct = object.card_types as { core_types?: string[]; subtypes?: string[]; supertypes?: string[] } | undefined;
  if (!ct) return '';
  const parts = [...(ct.supertypes ?? []), ...(ct.core_types ?? [])];
  const subs = ct.subtypes ?? [];
  return subs.length ? `${parts.join(' ')} — ${subs.join(' ')}` : parts.join(' ');
}

export function isLand(object: Record<string, unknown>): boolean {
  return ((object.card_types as { core_types?: string[] } | undefined)?.core_types ?? []).includes('Land');
}

export function isCreature(object: Record<string, unknown>): boolean {
  return ((object.card_types as { core_types?: string[] } | undefined)?.core_types ?? []).includes('Creature');
}
