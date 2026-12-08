import type { GameObject } from '#lib/engine/types.ts';
import { targetLabel } from './interaction.ts';
import { isHidden } from './cards.ts';

export interface HistoryEntry { id: number; revision: number; text: string; kind: 'damage' | 'life' | 'stack' | 'cast' | 'combat' }
/** Summarize public events already filtered by Phase; never infer a rules result. */
export function summarizeEvents(events: unknown[], objects: Record<string, GameObject>, revision: number, nextId: () => number): HistoryEntry[] {
  const result: HistoryEntry[] = [];
  const castObjects = new Set(events.flatMap((raw) => {
    const event = raw as { type?: string; data?: Record<string, unknown> };
    const id = event.data?.object_id;
    return event.type === 'SpellCast' && typeof id === 'number' ? [id] : [];
  }));
  const push = (entry: Omit<HistoryEntry, 'id' | 'revision'>) => result.push({ ...entry, id: nextId(), revision });
  for (const raw of events) {
    const e = raw as { type?: string; data?: Record<string, unknown> };
    const d = e.data ?? {};
    const name = objects[String(d.object_id)]?.name ?? objects[String(d.source_id)]?.name ?? 'La habilidad';
    if (e.type === 'DamageDealt') {
      push({ kind: 'damage', text: `${name} hace ${d.amount} de daño${d.is_combat ? ' de combate' : ''} a ${targetLabel(d.target, objects)}.` });
    } else if (e.type === 'LifeChanged' && typeof d.amount === 'number' && d.amount !== 0) {
      push({ kind: 'life', text: `Jugador ${Number(d.player_id) + 1} ${d.amount > 0 ? 'gana' : 'pierde'} ${Math.abs(d.amount)} vidas.` });
    } else if (e.type === 'StackPushed' && !castObjects.has(Number(d.object_id))) {
      // SpellCast already confirms that spell's entry; avoid a duplicate line.
      // Pushes without a matching cast (triggers/other stack objects) retain
      // their own engine-confirmed feedback.
      push({ kind: 'stack', text: `${name} entra en la pila.` });
    } else if (e.type === 'StackResolved') {
      push({ kind: 'stack', text: `Se resuelve: ${name}.` });
    } else if (e.type === 'SpellCast') {
      push({ kind: 'cast', text: `Jugador ${Number(d.controller) + 1} lanza ${name}.` });
    } else if (e.type === 'SpellCountered') {
      push({ kind: 'stack', text: `${name} fue contrarrestado.` });
    } else if (e.type === 'AttackersDeclared') {
      // CR 508: Phase publishes who attacks and whom. The log repeats it so the
      // player sees the declaration accepted, not only the board changing.
      const attackers = (Array.isArray(d.attacker_ids) ? d.attacker_ids : []) as unknown[];
      const names = attackers.map((id) => objects[String(id)]?.name ?? 'una criatura');
      if (names.length) push({ kind: 'combat', text: `Atacan ${names.join(', ')} (Jugador ${Number(d.defending_player) + 1}).` });
      // CR 508.1b: Phase publishes the destination chosen for each attacker. A
      // destination that is not the defending player is named on its own line:
      // that is what proves the attack went to a planeswalker and not to the
      // seat. Nothing is inferred — a line appears only for a published attack.
      const attacks = (Array.isArray(d.attacks) ? d.attacks : []) as unknown[];
      for (const entry of attacks) {
        if (!Array.isArray(entry) || entry.length < 2) continue;
        const [attackerId, target] = entry;
        const tagged = target as { type?: string; data?: unknown } | null;
        if (!tagged || tagged.type === 'Player' || tagged.type === undefined) continue;
        const destination = objects[String(tagged.data)]?.name;
        if (!destination) continue;
        const attacker = objects[String(attackerId)]?.name ?? 'Una criatura';
        push({ kind: 'combat', text: `${attacker} ataca a ${destination}.` });
      }
    } else if (e.type === 'BlockersDeclared') {
      // CR 509: `assignments` is (blocker, attacker) in Phase's order.
      const pairs = (Array.isArray(d.assignments) ? d.assignments : []) as unknown[];
      const incarnations = Array.isArray(d.blocker_incarnations) ? d.blocker_incarnations : [];
      for (const [index, pair] of pairs.entries()) {
        if (!Array.isArray(pair) || pair.length < 2) continue;
        const blockerObject = objects[String(pair[0])];
        const attackerObject = objects[String(pair[1])];
        const stamp = incarnations[index];
        // Phase serializes GameObject.incarnation with serde(default,
        // skip_serializing_if = "is_default"): an omitted field is epoch 0,
        // not an unknown epoch. A missing object or malformed value cannot be
        // matched. Null/absent event stamps are the legacy event format.
        const incarnation = blockerObject?.incarnation === undefined ? 0 : blockerObject.incarnation;
        const sameBlocker = stamp == null || (!!blockerObject && Number.isSafeInteger(stamp) &&
          stamp >= 0 && Number.isSafeInteger(incarnation) && incarnation >= 0 && stamp === incarnation);
        const blocker = sameBlocker && blockerObject && !isHidden(blockerObject) ? blockerObject.name : 'una criatura';
        const attacker = attackerObject && !isHidden(attackerObject) ? attackerObject.name : 'una criatura';
        push({ kind: 'combat', text: `${blocker} bloquea a ${attacker}.` });
      }
    }
  }
  return result;
}
