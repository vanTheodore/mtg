/**
 * Traza de despacho (TECH-CI · RESOLUTION 1.3).
 *
 * Un fallo como `actionsApplied 2→2` sin rechazo visible no distingue «la acción
 * no llegó al motor» de «el motor la rechazó». Esta traza registra el recorrido
 * completo —confirmación → ancla del borrador → guarda de sesión → cola →
 * límite de envío → payload al worker → respuesta de Phase → aplicación del
 * snapshot— para poder leer el primer punto de divergencia desde la propia
 * prueba, sin depender de la consola del navegador.
 *
 * Está **apagada por defecto**: sólo escribe si el documento pidió `mesaTrace`
 * en `localStorage` (`localStorage.mesaTrace = '1'`), que es lo que hacen las
 * pruebas de Chromium. En producción no cuesta nada más que una comprobación.
 */
export interface DispatchTraceEvent {
  /** Milisegundos desde que se abrió el documento. */
  at: number;
  /** Etapa del recorrido. Los nombres son estables: la prueba los cita. */
  stage: string;
  data?: Record<string, unknown>;
}

const MAX_EVENTS = 240;
const buffer: DispatchTraceEvent[] = [];

function enabled(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem('mesaTrace') === '1';
  } catch {
    return false;
  }
}

/** Publica la traza en `window.__mesaTrace` para que la prueba la lea. */
function publish(): void {
  if (typeof window === 'undefined') return;
  (window as unknown as { __mesaTrace?: DispatchTraceEvent[] }).__mesaTrace = buffer.slice();
}

export function trace(stage: string, data?: Record<string, unknown>): void {
  if (!enabled()) return;
  buffer.push({ at: Math.round(performance.now()), stage, data });
  if (buffer.length > MAX_EVENTS) buffer.shift();
  publish();
}

export function readTrace(): DispatchTraceEvent[] {
  return buffer.slice();
}

export function clearTrace(): void {
  buffer.length = 0;
  publish();
}
