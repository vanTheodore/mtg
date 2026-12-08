/**
 * Global tabletop keyboard shortcuts modeled after Phase `useKeyboardShortcuts.ts`.
 *
 * Never intercepts typing inside inputs, textareas, selects, contenteditable,
 * or native modal dialogs.
 */
export interface ShortcutCallbacks {
  onPrimaryAction: () => void;
  onPassTurn: () => void;
  onToggleFullControl: () => void;
  onToggleStops: () => void;
  onEscape: () => boolean;
  onToggleHelp: () => void;
  onToggleLog: () => void;
}

export const PHASE_SHORTCUTS_LIST: ReadonlyArray<{ keys: string; description: string }> = [
  { keys: 'Espacio', description: 'Ejecutar acción principal (Pasar / Resolver / Confirmar)' },
  { keys: 'Intro (⇧+Espacio)', description: 'Pasar hasta el final del turno o cancelar el pase propio' },
  { keys: 'F', description: 'Alternar Control total del asiento activo' },
  { keys: 'P', description: 'Mostrar u ocultar paradas de fase' },
  { keys: 'L', description: 'Abrir o cerrar el registro de la partida' },
  { keys: '⇧+Intro / Doble clic', description: 'Inspeccionar carta enfocada o bajo el puntero' },
  { keys: 'Esc', description: 'Cancelar pase automático, cerrar menú o alternar Ver mesa' },
  { keys: '?', description: 'Mostrar u ocultar esta guía de atajos' }
];

export function isEditableTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return false;
}

export function handleTabletopKeydown(event: KeyboardEvent, cb: ShortcutCallbacks): void {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
  if (isEditableTarget(event.target)) return;

  // Let native <dialog> handle its own keys unless it's Escape when no dialog is open.
  const inOpenDialog = event.target instanceof HTMLElement && Boolean(event.target.closest('dialog[open]'));
  if (inOpenDialog) return;

  if (event.key === 'Escape') {
    if (cb.onEscape()) event.preventDefault();
    return;
  }

  if (event.key === '?') {
    event.preventDefault();
    cb.onToggleHelp();
    return;
  }

  // Space on a focused <button> or <a> should activate that control naturally, not double-fire.
  const onInteractiveControl =
    event.target instanceof HTMLElement &&
    Boolean(event.target.closest('button, a[href], summary, [role="button"], [tabindex="0"]'));

  if (event.code === 'Space' && event.shiftKey) {
    event.preventDefault();
    cb.onPassTurn();
    return;
  }

  if (event.code === 'Space' && !onInteractiveControl) {
    event.preventDefault();
    cb.onPrimaryAction();
    return;
  }

  if (event.key === 'Enter' && !event.shiftKey && !onInteractiveControl) {
    event.preventDefault();
    cb.onPassTurn();
    return;
  }

  if ((event.key === 'f' || event.key === 'F') && !event.shiftKey) {
    event.preventDefault();
    cb.onToggleFullControl();
    return;
  }

  if ((event.key === 'p' || event.key === 'P') && !event.shiftKey) {
    event.preventDefault();
    cb.onToggleStops();
    return;
  }

  if ((event.key === 'l' || event.key === 'L') && !event.shiftKey) {
    event.preventDefault();
    cb.onToggleLog();
    return;
  }
}
