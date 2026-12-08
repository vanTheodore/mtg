/**
 * Phase normally anchors Manual/Undo just outside the HUD's right edge. Its
 * portrait action rail can cover that edge (including in the pinned upstream).
 * Choose the other edge only when it exposes more of the same control. Inputs
 * are the unchanged HUD and rail boxes, never the chosen control position: the
 * decision therefore cannot feed back into the geometry it measures.
 */
export interface Rect { left:number; top:number; right:number; bottom:number }
export function phaseHudControlSide(hud:Rect, control:{width:number;height:number}, rail:Rect | null, viewport:{width:number;height:number}): 'left'|'right' {
  const gap = 4; // PlayerHud's ml-1, not a viewport-specific offset.
  const top = (hud.top + hud.bottom - control.height) / 2;
  const candidate = (left:number):Rect => ({left, top, right:left + control.width, bottom:top + control.height});
  const intersection = (a:Rect,b:Rect) => Math.max(0,Math.min(a.right,b.right)-Math.max(a.left,b.left)) * Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top));
  const screen:Rect = {left:0,top:0,right:viewport.width,bottom:viewport.height};
  const area = control.width * control.height;
  const penalty = (box:Rect) => area - intersection(box,screen) + (rail ? intersection(box,rail) : 0);
  const right = candidate(hud.right + gap);
  const left = candidate(hud.left - gap - control.width);
  return penalty(left) < penalty(right) ? 'left' : 'right';
}
