import { describe, expect, test } from 'bun:test';
import { CardImageResolver, selectCardImage, retryAfterMs, type ScryfallCard } from '../scryfall';
import { cardImageLookup, manaText, type CardImageLookup } from '../cards';
import type { GameObject } from '../../engine/types';

const url = (name: string) => `https://cards.scryfall.io/normal/${name}.jpg`;
const card = (name: string, id = name.toLowerCase()): ScryfallCard => ({ id, oracle_id: `oracle-${id}`, name, image_uris: { normal: url(id) } });
const response = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });
const lookup = (overrides: Partial<CardImageLookup> = {}): CardImageLookup => ({ name: 'Forest', faceIndex: 0, kind: 'card', ...overrides });
const base: GameObject = { id: 1, card_id: 1, owner: 0, controller: 0, zone: 'Hand', name: 'Delver of Secrets', display_visible_to_viewer: true };

describe('image identity and faces', () => {
  test('resolves by name when oracle id is absent', async () => {
    const calls: string[] = [];
    const resolver = new CardImageResolver({ storage: null, requestGapMs: 0, fetcher: (async (input: string) => { calls.push(input); return response(card('Forest')); }) as unknown as typeof fetch });
    const result = await resolver.resolve(lookup());
    expect(result.status).toBe('ready');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('/cards/named?exact=Forest');
  });

  test('oracle miss falls back to exact name and selects the authoritative back face', async () => {
    const dfc: ScryfallCard = { id: 'delver', oracle_id: 'oracle-delver', name: 'Delver of Secrets // Insectile Aberration', card_faces: [
      { name: 'Delver of Secrets', image_uris: { normal: url('delver-front') } },
      { name: 'Insectile Aberration', image_uris: { normal: url('delver-back') } }
    ] };
    const calls: string[] = [];
    const resolver = new CardImageResolver({ storage: null, requestGapMs: 0, fetcher: (async (input: string) => { calls.push(input); return calls.length === 1 ? response({}, 404) : response(dfc); }) as unknown as typeof fetch });
    const result = await resolver.resolve(lookup({ name: 'Delver of Secrets', oracleId: 'oracle-delver', faceName: 'Insectile Aberration', faceIndex: 1 }));
    expect(result).toMatchObject({ status: 'ready', url: url('delver-back'), faceName: 'Insectile Aberration', source: 'name' });
    expect(calls).toHaveLength(2);
  });

  test('does not substitute the front face when the requested face is missing', () => {
    const dfc: ScryfallCard = { name: 'Front // Back', card_faces: [{ name: 'Front', image_uris: { normal: url('front') } }, { name: 'Back', image_uris: { normal: url('back') } }] };
    expect(selectCardImage(dfc, lookup({ faceName: 'Missing' }))).toBeNull();
    expect(selectCardImage(dfc, lookup({ faceName: 'Back', faceIndex: 1 }))?.url).toBe(url('back'));
    expect(selectCardImage(dfc, lookup({ faceName: 'Front // Back' }))?.url).toBeUndefined();
  });

  test('MDFC back face uses printed_ref, not the transformed flag', () => {
    const result = cardImageLookup({ ...base, name: 'Bala Ged Recovery', modal_back_face: true, transformed: false, printed_ref: { oracle_id: 'oracle-bala', face_name: 'Bala Ged Recovery' } });
    expect(result.faceIndex).toBe(1);
    expect(result.faceName).toBe('Bala Ged Recovery');
  });

  test('hidden objects never request an image', async () => {
    let calls = 0;
    const resolver = new CardImageResolver({ storage: null, fetcher: (async () => { calls++; return response(card('Forest')); }) as unknown as typeof fetch });
    const descriptor = cardImageLookup({ ...base, face_down: true, display_visible_to_viewer: false });
    expect(await resolver.resolve(descriptor)).toEqual({ status: 'unavailable', reason: 'no-identity' });
    expect(calls).toBe(0);
  });
});

describe('tokens', () => {
  test('exact engine token printing wins over name search', async () => {
    const calls: string[] = [];
    const resolver = new CardImageResolver({ storage: null, requestGapMs: 0, fetcher: (async (input: string) => { calls.push(input); return response(card('Soldier', 'token-exact')); }) as unknown as typeof fetch });
    const result = await resolver.resolve(lookup({ name: 'Soldier Token', kind: 'token', tokenRef: { scryfall_id: 'token-exact', preset_id: 'soldier' } }));
    expect(result).toMatchObject({ status: 'ready', source: 'token-id', url: url('token-exact') });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('/cards/token-exact');
  });

  test('shape search rejects a same-name token with different P/T', async () => {
    let requested = '';
    const wrong = { ...card('Soldier', 'wrong'), power: '2', toughness: '2', colors: ['W'], type_line: 'Token Creature — Soldier' };
    const right = { ...card('Soldier', 'right'), power: '1', toughness: '1', colors: ['W'], type_line: 'Token Creature — Soldier' };
    const resolver = new CardImageResolver({ storage: null, requestGapMs: 0, fetcher: (async (input: string) => { requested = input; return response({ data: [wrong, right] }); }) as unknown as typeof fetch });
    const result = await resolver.resolve(lookup({ name: 'Soldier Token', kind: 'token', tokenArt: { power: 1, toughness: 1, colors: ['White'], subtypes: ['Soldier'], keywords: [], has_abilities: false } }));
    expect(result).toMatchObject({ status: 'ready', url: url('right'), source: 'token-search' });
    const query = new URL(requested).searchParams.get('q') ?? '';
    expect(query).toContain('pow=1'); expect(query).toContain('tou=1'); expect(query).toContain('c=W'); expect(query).toContain('is:vanilla');
  });
});

describe('cache, deduplication and failures', () => {
  test.each(['ready', 'network'] as const)('memory cache remains bounded and retains recently used %s results', async (kind) => {
    let calls = 0;
    const resolver = new CardImageResolver({ storage: null, requestGapMs: 0, now: () => 0,
      fetcher: (async () => { calls++; if (kind === 'network') throw new Error('offline'); return response(card('Forest')); }) as unknown as typeof fetch });
    const item = (i: number) => lookup({ name: `Card ${i}` });
    for (let i = 0; i < 300; i++) await resolver.resolve(item(i));
    await resolver.resolve(item(0)); // recent even though it was inserted first
    await resolver.resolve(item(300));
    const internal = resolver as unknown as { memory: Map<string, unknown> };
    expect(internal.memory.size).toBeLessThanOrEqual(300);
    const afterFill = calls;
    await resolver.resolve(item(0));
    expect(calls).toBe(afterFill);
    await resolver.resolve(item(1));
    expect(calls).toBeGreaterThan(afterFill);
  });
  test('a privacy reset aborts old requests, drops queued work and cannot repopulate storage', async () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
      removeItem: (key: string) => { values.delete(key); }
    } as Storage;
    let calls = 0, signal: AbortSignal | undefined;
    let release!: (response: Response) => void;
    let notify!: () => void;
    const started = new Promise<void>(resolve => { notify = resolve; });
    const resolver = new CardImageResolver({ storage, requestGapMs: 0, fetcher: (async (_input: string, init?: RequestInit) => {
      calls++;
      if (calls > 1) return response(card('Forest'));
      signal = init?.signal ?? undefined;
      notify();
      return new Promise<Response>(resolve => { release = resolve; });
    }) as typeof fetch });
    const old = resolver.resolve(lookup({ name: 'Private Untold' }));
    await started;
    const queued = resolver.resolve(lookup({ name: 'Other Secret' }));
    resolver.clear();
    expect(signal?.aborted).toBe(true);
    // Even a transport that ignores AbortSignal cannot revive the old cache.
    release(response(card('Private Untold')));
    await Promise.all([old, queued]);
    expect(calls).toBe(1);
    expect([...values.values()].join('')).not.toContain('Private Untold');
    expect([...values.values()].join('')).not.toContain('Other Secret');
    expect((await resolver.resolve(lookup())).status).toBe('ready');
    expect(calls).toBe(2);
  });

  test('shares in-flight requests and caches successes; explicit retry bypasses cache', async () => {
    let calls = 0;
    const resolver = new CardImageResolver({ storage: null, requestGapMs: 0, fetcher: (async () => { calls++; return response(card('Forest')); }) as unknown as typeof fetch });
    const [a, b] = await Promise.all([resolver.resolve(lookup()), resolver.resolve(lookup())]);
    expect(a).toEqual(b); expect(calls).toBe(1);
    await resolver.resolve(lookup()); expect(calls).toBe(1);
    await resolver.resolve(lookup(), true); expect(calls).toBe(2);
  });

  test('429 respects Retry-After and does not hammer the next card', async () => {
    let now = 1000; let calls = 0;
    const resolver = new CardImageResolver({ storage: null, requestGapMs: 0, now: () => now, fetcher: (async () => { calls++; return response({}, 429, { 'Retry-After': '10' }); }) as unknown as typeof fetch });
    expect(await resolver.resolve(lookup())).toEqual({ status: 'unavailable', reason: 'rate-limit', retryAfterMs: 10_000 });
    resolver.clear(); // a seat boundary must not bypass Retry-After
    expect(await resolver.resolve(lookup({ name: 'Grizzly Bears' }))).toMatchObject({ status: 'unavailable', reason: 'rate-limit' });
    expect(calls).toBe(1);
    now += 10_001;
    await resolver.resolve(lookup({ name: 'Grizzly Bears' }));
    expect(calls).toBe(2);
  });

  test('network and missing art are explicit, not hidden-information states', async () => {
    const network = new CardImageResolver({ storage: null, requestGapMs: 0, fetcher: (async () => { throw new TypeError('offline'); }) as unknown as typeof fetch });
    expect(await network.resolve(lookup())).toEqual({ status: 'unavailable', reason: 'network' });
    const missing = new CardImageResolver({ storage: null, requestGapMs: 0, fetcher: (async () => response({}, 404)) as unknown as typeof fetch });
    expect(await missing.resolve(lookup())).toEqual({ status: 'unavailable', reason: 'not-found' });
  });

  test('rejects non-Scryfall image URLs and parses rate-limit headers', () => {
    expect(selectCardImage({ name: 'Forest', image_uris: { normal: 'javascript:alert(1)' } }, lookup())).toBeNull();
    expect(retryAfterMs('3', 0)).toBe(3000);
    expect(retryAfterMs('Thu, 01 Jan 1970 00:00:10 GMT', 0)).toBe(10_000);
  });
});

test('mana fallback includes colored shards', () => {
  expect(manaText({ type: 'Cost', generic: 1, shards: ['Green'] })).toBe('{1}{G}');
  expect(manaText({ type: 'NoCost' })).toBe('');
});


describe('Spanish card-image selection', () => {
  test('prefers scanned Spanish printing with matching Oracle identity', async () => {
    const calls: string[] = [];
    const esCard = { ...card('Forest','bosque'), oracle_id: 'oracle-forest', lang: 'es', image_status: 'highres_scan' as const };
    const resolver = new CardImageResolver({
      storage: null, requestGapMs: 0,
      fetcher: (async (input: string) => { calls.push(input); return response({ data: [esCard] }); }) as unknown as typeof fetch
    });
    const result = await resolver.resolve(lookup({ oracleId: 'oracle-forest', language: 'es' }));
    expect(result).toMatchObject({ status: 'ready', url: url('bosque'), source: 'spanish-print', language: 'es' });
    expect(calls).toHaveLength(1);
    expect(new URL(calls[0]!).searchParams.get('q')).toBe('!"Forest" lang:es');
  });

  test('rejects Spanish results with the wrong Oracle ID and falls back', async () => {
    let calls = 0;
    const wrong = { ...card('Forest','wrong'), oracle_id: 'wrong-oracle', lang: 'es', image_status: 'highres_scan' as const };
    const right = { ...card('Forest','right'), oracle_id: 'oracle-forest' };
    const resolver = new CardImageResolver({
      storage: null, requestGapMs: 0,
      fetcher: (async () => { calls++; return calls === 1 ? response({ data: [wrong] }) : response(right); }) as unknown as typeof fetch
    });
    expect(await resolver.resolve(lookup({ oracleId: 'oracle-forest', language: 'es' })))
      .toMatchObject({ status: 'ready', url: url('right'), source: 'oracle', language: 'en' });
    expect(calls).toBe(2);
  });

  test('Spanish catalog entries without a real scan never masquerade as Spanish artwork', async () => {
    for (const status of ['missing', 'placeholder'] as const) {
      let calls = 0;
      const badArt = { ...card('Forest', 'foreign-placeholder'), oracle_id: 'oracle-forest', lang: 'es', image_status: status };
      const english = { ...card('Forest', 'english-scan'), oracle_id: 'oracle-forest', lang: 'en' };
      const resolver = new CardImageResolver({
        storage: null, requestGapMs: 0,
        fetcher: (async () => { calls++; return calls === 1 ? response({ data: [badArt] }) : response(english); }) as unknown as typeof fetch
      });
      expect(await resolver.resolve(lookup({ oracleId: 'oracle-forest', language: 'es' })))
        .toMatchObject({ status: 'ready', url: url('english-scan'), source: 'oracle', language: 'en' });
      expect(calls).toBe(2);
    }
  });

  test('a genuine low-resolution Spanish scan is still accepted', async () => {
    const spanish = { ...card('Forest', 'spanish-lowres'), oracle_id: 'oracle-forest', lang: 'es', image_status: 'lowres' as const };
    const resolver = new CardImageResolver({
      storage: null, requestGapMs: 0,
      fetcher: (async () => response({ data: [spanish] })) as unknown as typeof fetch
    });
    expect(await resolver.resolve(lookup({ oracleId: 'oracle-forest', language: 'es' })))
      .toMatchObject({ status: 'ready', url: url('spanish-lowres'), language: 'es', source: 'spanish-print' });
  });

  test('unavailable Spanish printing falls back to English image', async () => {
    let calls = 0;
    const resolver = new CardImageResolver({
      storage: null, requestGapMs: 0,
      fetcher: (async () => { calls++; return calls === 1 ? response({},404) : response(card('Forest')); }) as unknown as typeof fetch
    });
    expect(await resolver.resolve(lookup({ language: 'es' })))
      .toMatchObject({ status: 'ready', source: 'name', language: 'en' });
    expect(calls).toBe(2);
  });

  test('English and Spanish use independent caches', async () => {
    let calls = 0;
    const resolver = new CardImageResolver({
      storage: null, requestGapMs: 0,
      fetcher: (async () => { calls++; return response({ data: [card('Forest')] }); }) as unknown as typeof fetch
    });
    expect(CardImageResolver.key(lookup({ language: 'es' }))).not.toBe(CardImageResolver.key(lookup({ language: 'en' })));
    await resolver.resolve(lookup());
    await resolver.resolve(lookup({ language: 'es' }));
    expect(calls).toBeGreaterThanOrEqual(2);
  });

  test('hidden card requests no image even when Spanish is chosen', async () => {
    let calls = 0;
    const resolver = new CardImageResolver({
      storage: null,
      fetcher: (async () => { calls++; return response(card('Forest')); }) as unknown as typeof fetch
    });
    const hidden = { ...cardImageLookup({ ...base, display_visible_to_viewer: false }), language: 'es' as const };
    expect(await resolver.resolve(hidden)).toEqual({ status: 'unavailable', reason: 'no-identity' });
    expect(calls).toBe(0);
  });
});
