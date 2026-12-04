/**
 * Laboratorio · adaptador de presentación de arte.
 *
 * Una ilustración en la mesa no es «una imagen»: es una decisión de encuadre.
 * Este módulo no descarga nada por su cuenta ni inventa una obra; ordena las
 * fuentes que ya existen en el proyecto y devuelve, para cada carta, qué se
 * puede enseñar hoy:
 *
 *  1. **oficial** — el arte que la app ya resuelve con `#lib/game/scryfall`
 *     (`image_uris.normal`, cacheado en `localStorage`). Es la ruta de
 *     producción; aquí sólo se lee la caché para no golpear la API sin red.
 *  2. **estudio** — la pintura curada del laboratorio (`static/lab/art`), que
 *     sigue siendo un estudio: se declara como tal y se puede apagar.
 *  3. **sin imagen** — el relleno tipográfico, que nunca es un hueco gris.
 *
 * Y una segunda decisión, independiente de la fuente: el **tratamiento**.
 *  - `traditional`: cromo completo, banda de nombre, valor de maná.
 *  - `reimagined`: sólo arte, viñeteado, cromo recortado y tipografía propia.
 *  La comparación se hace en la misma mesa, no en un panel aparte.
 */
import { artFor, cropFor } from './cards.ts';

const CACHE_KEY = 'mesa:scryfall:v3';

export type ArtSource = 'official' | 'study' | 'none';
export type ArtTreatment = 'traditional' | 'reimagined';

export type ArtPresentation = {
  source: ArtSource;
  /** URL usable; `null` cuando hay que dibujar el relleno. */
  url: string | null;
  /** Encuadre: posición del punto de interés y ampliación. */
  crop: { x: number; y: number; zoom: number };
  /** Etiqueta honesta de procedencia, para el rótulo y las capturas. */
  label: string;
};

const normalize = (value: string) => value.normalize('NFKC').trim().toLocaleLowerCase('en-US');

/**
 * Caché de imágenes de la app: `{ [clave]: { url, at } }` (o lista, según la
 * versión que la escribió). Sólo se lee; si no está o está vencida, no hay
 * arte oficial disponible sin red.
 */
function readOfficialCache(): Map<string, string> {
  const map = new Map<string, string>();
  if (typeof localStorage === 'undefined') return map;
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return map;
    const parsed: unknown = JSON.parse(raw);
    const entries: unknown[] = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { entries?: unknown[] }).entries)
        ? ((parsed as { entries: unknown[] }).entries)
        : parsed && typeof parsed === 'object'
          ? Object.entries(parsed).map(([key, value]) => ({ key, ...(value as object) }))
          : [];
    for (const entry of entries) {
      if (!entry || typeof entry !== 'object') continue;
      const record = entry as Record<string, unknown>;
      const url = typeof record.url === 'string' ? record.url : null;
      const name = typeof record.name === 'string' ? record.name : typeof record.key === 'string' ? record.key : null;
      if (!url || !name || !/^https:\/\/cards\.scryfall\.io\//.test(url)) continue;
      map.set(normalize(name), url);
    }
  } catch {
    /* una caché corrupta no rompe la mesa */
  }
  return map;
}

let officialCache: Map<string, string> | null = null;

export function refreshOfficial(): Map<string, string> {
  officialCache = readOfficialCache();
  return officialCache;
}

/** ¿Hay arte oficial resuelto para esta carta? */
export function officialFor(name: string): string | null {
  if (officialCache === null) refreshOfficial();
  return officialCache?.get(normalize(name)) ?? null;
}

/**
 * Elige la presentación. `prefer` es la preferencia de la mesa: el arte oficial
 * manda cuando existe; el estudio es una alternativa explícita, nunca un
 * reemplazo silencioso.
 */
export function presentationOf(
  name: string,
  prefer: 'official' | 'study' = 'official'
): ArtPresentation {
  const official = prefer === 'official' ? officialFor(name) : null;
  if (official) {
    // El cromo completo oficial ya trae marco: el punto de interés es el centro
    // del arte, no un recorte arbitrario.
    return { source: 'official', url: official, crop: { x: 50, y: 50, zoom: 1 }, label: 'Arte oficial' };
  }
  const study = artFor(name);
  if (study) {
    return { source: 'study', url: study, crop: cropFor(name), label: 'Estudio · laboratorio' };
  }
  return { source: 'none', url: null, crop: { x: 50, y: 50, zoom: 1 }, label: 'Sin imagen' };
}

/** Cuántas cartas comparten la misma pintura de estudio (aviso de reutilización). */
export function studyShare(name: string, all: string[]): number {
  const key = artFor(name);
  if (!key) return 0;
  return all.filter((other) => artFor(other) === key).length;
}
