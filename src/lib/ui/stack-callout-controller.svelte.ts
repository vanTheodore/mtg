import { calloutSelection, initialCalloutState, transitionCallout, type CalloutEvent } from './stack-callout-policy.ts';

/** Shared by the panel and its board-layer bubble; the reducer owns the policy. */
export class StackCalloutController {
  state = $state.raw(initialCalloutState());
  private pending: { kind: 'enter' | 'leave'; id: number; timer: ReturnType<typeof setTimeout> } | null = null;
  get selection() { return calloutSelection(this.state); }
  send(event: CalloutEvent) { this.state = transitionCallout(this.state, event); }
  private cancelHover() { if (this.pending) clearTimeout(this.pending.timer); this.pending = null; }
  enter(id: number, covered: boolean, ask = true) {
    this.cancelHover();
    if (ask) this.send({ type: 'ask', id });
    if (!covered) { this.send({ type: 'hover', id }); return; }
    const timer = setTimeout(() => { this.pending = null; this.send({ type: 'hover', id }); }, 150);
    this.pending = { kind: 'enter', id, timer };
  }
  leave(id: number) {
    if (this.pending?.kind === 'enter' && this.pending.id === id) { this.cancelHover(); return; }
    this.cancelHover();
    if (this.state.hovered !== id) return;
    if (this.selection.visible !== id) { this.send({ type: 'unhover', id }); return; }
    const timer = setTimeout(() => { this.pending = null; this.send({ type: 'unhover', id }); }, 250);
    this.pending = { kind: 'leave', id, timer };
  }
  dismiss(id: number) { this.cancelHover(); this.send({ type: 'dismiss', id }); }
  reset() { this.cancelHover(); this.send({ type: 'reset' }); }
}
