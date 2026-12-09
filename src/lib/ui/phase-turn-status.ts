/** Phase usePlayerId.waitingPlayer / useTurnStatus: the semantic seat is not
 * necessarily priority_player (e.g. delegated voting or assist payment). */
export function phaseWaitingSeat(waiting: { type: string; data?: unknown } | null | undefined): number | null {
  if (!waiting || waiting.type === 'GameOver' || waiting.type === 'ResolveAllConsent') return null;
  const data = waiting.data && typeof waiting.data === 'object' ? waiting.data as Record<string, unknown> : {};
  let value: unknown;
  switch (waiting.type) {
    case 'LibraryTopArrangement': value = data.chooser; break;
    case 'AssistPayment': value = data.chosen; break;
    case 'LoopShortcut': case 'PrecastCopyShortcutOffer': value = data.proposer; break;
    case 'VoteChoice': {
      const actor = data.actor as { type?: string; data?: unknown } | undefined;
      value = actor?.type === 'Delegated' ? actor.data : data.player;
      break;
    }
    default: value = data.player;
  }
  return typeof value === 'number' ? value : null;
}

/** Phase's fallback authorization when the viewer-interaction projection is not
 * available on this bridge. The engine's unique authorized submitter takes
 * precedence; shared priority bindings and controlled turns remain additive. */
export function phaseCanActForStatus(input: {
  waiting: {type:string; data?:unknown} | null | undefined;
  viewer: number;
  activePlayer?: number | null;
  priorityPlayer?: number | null;
  turnController?: number | null;
  uniqueSubmitter?: number | null;
  priorityBindings?: readonly {authorized_actor: number}[];
}): boolean {
  const {waiting, viewer, uniqueSubmitter} = input;
  if (!waiting || waiting.type === 'ResolveAllConsent') return false;
  const seat = phaseWaitingSeat(waiting);
  if (seat === null) return false;
  if (waiting.type === 'LibraryTopArrangement') return (uniqueSubmitter ?? input.priorityPlayer) === viewer;
  if (uniqueSubmitter != null) return uniqueSubmitter === viewer;
  if (waiting.type === 'Priority' && input.priorityBindings?.some(binding => binding.authorized_actor === viewer)) return true;
  return seat === viewer || (input.turnController === viewer && seat === input.activePlayer);
}
