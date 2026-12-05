import type { CardMeta, GameObject } from '#lib/engine/types.ts';

class HoverPreviewState {
  object = $state<GameObject | null>(null);
  meta = $state<CardMeta | undefined>(undefined);
  side = $state<'left' | 'right'>('left');

  show(obj: GameObject, meta?: CardMeta, clientX?: number) {
    this.object = obj;
    this.meta = meta;
    if (typeof window !== 'undefined' && typeof clientX === 'number') {
      this.side = clientX > window.innerWidth * 0.52 ? 'left' : 'right';
    }
  }

  hide(id?: number) {
    if (id === undefined || this.object?.id === id) {
      this.object = null;
      this.meta = undefined;
    }
  }
}

export const hoverPreview = new HoverPreviewState();
