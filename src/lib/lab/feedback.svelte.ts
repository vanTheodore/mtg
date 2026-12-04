/**
 * Laboratorio · feedback.
 *
 * El motor publica `events` en cada respuesta. Este módulo los convierte en
 * *gestos*: qué carta late, qué vida sube, qué permanente se va, qué sonido
 * suena. Nada aquí inventa un acontecimiento: si Phase no lo cuenta, no ocurre.
 *
 * El estado es efímero (`flash`), y el tablero lo consume con transiciones CSS
 * de 300–600 ms. Sin librerías de animación ni canvas.
 */
import type { Snapshot } from './engine.ts';
import { voices, type Cue } from './sound.ts';

export type Flash = {
  /** Permanentes con daño o destrucción reciente. */
  hit: Record<string, number>;
  /** Permanentes que llegan. */
  enter: Record<string, number>;
  /** Permanentes que se van (se dibuja su salida). */
  leave: Record<string, { name: string; until: number; at: { x: number; y: number; w: number } | null }>;
  /** Deltas de vida por asiento. */
  life: Record<string, { delta: number; at: number }>;
  /** Última carta robada, para la animación biblioteca → mano. */
  drew: { id: number; pending: boolean } | null;
  /** Hechizo que acaba de entrar o salir de la pila. */
  stack: { push: number | null; resolve: number | null; countered: number | null };
  /** Marca temporal del último acontecimiento, para reiniciar animaciones. */
  seq: number;
};

const empty = (): Flash => ({
  hit: {}, enter: {}, leave: {}, life: {},
  drew: null,
  stack: { push: null, resolve: null, countered: null },
  seq: 0
});

export const flash = $state<Flash>(empty());

/**
 * Última posición conocida de cada permanente en la mesa (medida sobre el DOM,
 * no inventada). La salida de una carta se dibuja donde estaba de verdad.
 */
const lastRects = new Map<string, { x: number; y: number; w: number }>();

export function rememberRect(id: number, rect: { x: number; y: number; w: number } | null): void {
  if (rect) lastRects.set(String(id), rect);
  else lastRects.delete(String(id));
}

let lifeTimer: ReturnType<typeof setTimeout> | null = null;
let drewTimer: ReturnType<typeof setTimeout> | null = null;

type EngineEvent = { type?: string; data?: Record<string, unknown> };

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const objectOf = (target: unknown): number | null => {
  if (typeof target === 'number') return target;
  const record = asRecord(target);
  if (typeof record.Object === 'number') return record.Object;
  if (typeof record.data === 'number') return record.data;
  return null;
};

/**
 * Consume los eventos nuevos de un snapshot. Se llama una vez por respuesta del
 * motor, desde el almacén, antes de pintar.
 */
export function digest(snap: Snapshot, me: number): void {
  const events = (snap.events ?? []) as EngineEvent[];
  if (!events.length) return;
  // El mismo reloj que usa la mesa para caducar marcas (Date.now), no
  // performance.now: mezclarlos hacía que toda marca naciera ya vencida.
  const now = Date.now();
  const next: Flash = { ...flash, hit: { ...flash.hit }, enter: { ...flash.enter }, leave: { ...flash.leave }, life: { ...flash.life }, stack: { push: null, resolve: null, countered: null } };
  let dirty = false;

  for (const event of events) {
    const type = event.type ?? '';
    const data = asRecord(event.data);
    switch (type) {
      case 'DamageDealt': {
        const target = objectOf(data.target);
        if (target !== null) {
          next.hit[String(target)] = Math.max(next.hit[String(target)] ?? 0, Number(data.amount ?? 0));
          voices.play('damage', (target % 3) * 0.2 - 0.2);
          dirty = true;
        } else if (typeof asRecord(data.target).Player === 'number') {
          voices.play('damage', 0.1);
        }
        break;
      }
      case 'LifeChanged': {
        const player = Number(data.player_id ?? -1);
        const delta = Number(data.amount ?? 0);
        if (player >= 0 && delta !== 0) {
          next.life[String(player)] = { delta, at: now };
          voices.play(delta > 0 ? 'life' : 'damage', player === me ? 0.25 : -0.25);
          dirty = true;
        }
        break;
      }
      case 'CardDrawn':
      case 'CardsDrawn': {
        const id = Number(data.object_id ?? -1);
        if (Number(data.player_id ?? me) === me) {
          next.drew = { id, pending: true };
          voices.play('draw', 0.15);
          dirty = true;
        }
        break;
      }
      case 'PermanentTapped': {
        voices.play('tap', 0);
        break;
      }
      case 'PermanentUntapped': {
        voices.play('untap', 0);
        break;
      }
      case 'StackPushed': {
        next.stack.push = Number(data.object_id ?? -1);
        voices.play('cast', 0.05);
        dirty = true;
        break;
      }
      case 'StackResolved': {
        next.stack.resolve = Number(data.object_id ?? -1);
        voices.play('resolve', -0.05);
        dirty = true;
        break;
      }
      case 'ZoneChanged': {
        const to = String(data.to ?? '');
        const from = String(data.from ?? '');
        const id = Number(data.object_id ?? -1);
        if (from === 'Stack' && (to === 'Graveyard' || to === 'Exile')) {
          // Hechizo contrarrestado: sale de la pila sin resolver.
          if (next.stack.resolve === id) next.stack.resolve = null;
          next.stack.countered = id;
          voices.play('counter', 0);
        }
        if (to === 'Battlefield') {
          next.enter[String(id)] = now;
          dirty = true;
        }
        if (from === 'Battlefield' && (to === 'Graveyard' || to === 'Exile')) {
          const name = String(snap.state.objects[String(id)]?.name ?? 'Carta');
          next.leave[String(id)] = { name, until: now + 520, at: lastRects.get(String(id)) ?? null };
          voices.play(to === 'Exile' ? 'counter' : 'destroy', 0);
          dirty = true;
        }
        break;
      }
      case 'CreatureDestroyed': {
        // Phase lo publica aparte del cambio de zona: si no hay fantasma aún,
        // se dibuja igual en el sitio que la carta ocupaba.
        const id = Number(data.object_id ?? -1);
        if (id >= 0 && !next.leave[String(id)]) {
          const record = asRecord(data.record);
          next.leave[String(id)] = { name: String(record.name ?? 'Criatura'), until: now + 520, at: lastRects.get(String(id)) ?? null };
          voices.play('destroy', -0.1);
          dirty = true;
        }
        break;
      }
      case 'CombatDamageDealtToPlayer': {
        voices.play('damage', 0.2);
        break;
      }
      case 'TokenCreated': {
        const id = Number(data.object_id ?? -1);
        if (id >= 0) {
          next.enter[String(id)] = now;
          voices.play('land', -0.2);
          dirty = true;
        }
        break;
      }
      case 'AttackersDeclared': {
        voices.play('attack', -0.15);
        break;
      }
      case 'BlockersDeclared': {
        voices.play('block', 0.15);
        break;
      }
      case 'TurnStarted': {
        voices.play('turn', 0);
        break;
      }
      case 'LandPlayed': {
        voices.play('land', 0.1);
        break;
      }
      case 'SpellCast': {
        voices.play('cast', -0.1);
        break;
      }
      default:
        break;
    }
  }

  if (snap.outcome) voices.play(snap.outcome.winner === me ? 'win' : 'lose', 0);
  if (!dirty) return;

  // Las marcas de daño y de entrada caducan solas: el DOM vuelve a su sitio.
  next.seq += 1;
  flash.hit = next.hit;
  flash.enter = next.enter;
  flash.leave = next.leave;
  flash.life = next.life;
  flash.stack = next.stack;
  flash.drew = next.drew;
  flash.seq = next.seq;

  if (next.drew?.pending) {
    if (drewTimer) clearTimeout(drewTimer);
    drewTimer = setTimeout(() => { if (flash.drew) flash.drew = { ...flash.drew, pending: false }; }, 620);
  }
  if (lifeTimer) clearTimeout(lifeTimer);
  lifeTimer = setTimeout(() => { flash.life = {}; flash.hit = {}; }, 1500);
  setTimeout(() => {
    const now2 = Date.now();
    const leave: Flash['leave'] = {};
    for (const [id, entry] of Object.entries(flash.leave)) if (entry.until > now2) leave[id] = entry;
    flash.leave = leave;
  }, 560);
}

export function resetFlash(): void {
  flash.hit = {};
  flash.enter = {};
  flash.leave = {};
  flash.life = {};
  flash.drew = null;
  flash.stack = { push: null, resolve: null, countered: null };
  flash.seq = 0;
}

export type { Cue };
