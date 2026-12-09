import type { ObjectId } from '#lib/engine/types.ts';

/** The interaction facts Phase needs to choose one bubble. IDs only: no viewer data. */
export type CalloutEntry = { id: ObjectId; members: ObjectId[]; ability: boolean; top: boolean };
export type CalloutState = {
  entries: CalloutEntry[];
  hovered: ObjectId | null;
  focused: ObjectId | null;
  pinned: ObjectId | null;
  claimed: ObjectId | null;
  dismissed: ObjectId[];
  collapsed: boolean;
  fits: boolean;
};
export type CalloutEvent =
  | { type: 'sync'; entries: CalloutEntry[] }
  | { type: 'layout'; fits: boolean; collapsed: boolean }
  | { type: 'ask' | 'hover' | 'focus' | 'tap' | 'claim' | 'dismiss'; id: ObjectId }
  | { type: 'unhover' | 'blur'; id: ObjectId }
  | { type: 'outside' }
  | { type: 'reset' };

export function initialCalloutState(): CalloutState {
  return { entries: [], hovered: null, focused: null, pinned: null, claimed: null, dismissed: [], collapsed: false, fits: false };
}

/**
 * Phase's precedence is claim > focus > hover > tap > next-to-resolve. A
 * dismissal belongs to all engine members of a drawn group, not its temporary
 * representative. Leaving focus/hover or selecting another row never undoes it.
 */
export function calloutSelection(state: CalloutState): { active: ObjectId | null; visible: ObjectId | null } {
  const asked = state.claimed ?? state.focused ?? state.hovered ?? state.pinned;
  const active = asked ?? state.entries.find(entry => entry.top)?.id ?? null;
  const candidate = state.fits ? active : asked;
  const entry = state.entries.find(item => item.id === candidate);
  return { active, visible: !state.collapsed && entry?.ability && !entry.members.some(id => state.dismissed.includes(id)) ? entry.id : null };
}

export function transitionCallout(state: CalloutState, event: CalloutEvent): CalloutState {
  if (event.type === 'reset') return initialCalloutState();
  if (event.type === 'layout') return { ...state, fits: event.fits, collapsed: event.collapsed };
  if (event.type === 'outside') return { ...state, pinned: null, claimed: null };
  if (event.type === 'sync') {
    const drawn = new Set(event.entries.map(entry => entry.id));
    const members = new Set(event.entries.flatMap(entry => entry.members));
    const keep = (id: ObjectId | null) => id !== null && drawn.has(id) ? id : null;
    return { ...state, entries: event.entries, hovered: keep(state.hovered), focused: keep(state.focused),
      pinned: keep(state.pinned), claimed: keep(state.claimed), dismissed: state.dismissed.filter(id => members.has(id)) };
  }
  const entry = state.entries.find(item => item.id === event.id);
  // A departing or otherwise undrawn entry has no authority to change selection.
  if (!entry) return state;
  const clear = () => state.dismissed.filter(id => !entry.members.includes(id));
  const release = () => state.claimed === event.id ? state.claimed : null;
  switch (event.type) {
    case 'ask': return { ...state, dismissed: clear() };
    case 'hover': return { ...state, hovered: event.id, claimed: release() };
    case 'unhover': return state.hovered === event.id ? { ...state, hovered: null } : state;
    case 'focus': return { ...state, focused: event.id, claimed: release(), dismissed: state.focused === event.id ? state.dismissed : clear() };
    case 'blur': return state.focused === event.id ? { ...state, focused: null } : state;
    case 'tap': return { ...state, pinned: event.id, claimed: release(), dismissed: clear() };
    case 'claim': return { ...state, claimed: event.id, dismissed: clear() };
    case 'dismiss': return { ...state, dismissed: [...new Set([...state.dismissed, ...entry.members])],
      pinned: state.pinned === event.id ? null : state.pinned, claimed: state.claimed === event.id ? null : state.claimed };
  }
}
