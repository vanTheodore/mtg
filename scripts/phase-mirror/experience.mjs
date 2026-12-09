// Compare user-observable outcomes rather than engine transport encodings. A
// caller supplies only facts it actually measured; this does not infer that a
// submission was legal or that a synthetic gesture happened. Public position
// must already be filtered for the SAME seat before entering this function.
import { differences } from './compare.mjs';

/** @typedef {{ actor: number, gestures: Array<{kind:string, objectId:number}>, selected:number[], accepted:boolean, priority:number, position: {viewer:number, [key:string]:unknown}, [key:string]:unknown }} DecisionObservation */
/** @param {DecisionObservation} phase @param {DecisionObservation} mesa */
export function compareObservedDecision(phase, mesa) {
  /** @type {Array<[string, DecisionObservation]>} */
  const observations = [['phase', phase], ['mesa', mesa]];
  for (const [name, value] of observations) {
    if (!value || !Number.isInteger(value.actor) || !Array.isArray(value.gestures) ||
        !value.gestures.length || value.gestures.some(g => !g || g.kind !== 'select-object' || !Number.isInteger(g.objectId)) ||
        !Array.isArray(value.selected) || value.selected.some(id => !Number.isInteger(id)) ||
        typeof value.accepted !== 'boolean' || !Number.isInteger(value.priority) ||
        !value.position || !Number.isInteger(value.position.viewer)) {
      throw new Error(`incomplete ${name} decision observation`);
    }
  }
  if (phase.position.viewer !== mesa.position.viewer) throw new Error('decision positions have different perspectives');
  // Order of selections can matter in some effects, so preserve it; the caller
  // decides what one gesture means. Transport commands are deliberately absent.
  /** @param {DecisionObservation} value */
  const observable = ({actor, gestures, selected, accepted, priority, position}) =>
    ({actor, gestures, selected, accepted, priority, position});
  return differences(observable(phase), observable(mesa));
}
