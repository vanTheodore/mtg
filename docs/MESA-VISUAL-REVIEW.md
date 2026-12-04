# MESA-VISUAL-REVIEW 1.0 · Mesa antes, Mesa ahora y Phase como referencia

Revisión comparativa de producto. **No cambia componentes de producción.** Compara dos versiones de
Mesa con capturas reales de Chromium y, cuando ejecutar el cliente oficial de Phase no era posible,
declara la limitación en lugar de sustituirla.

| Lado | Commit | Servidor | Naturaleza |
| --- | --- | --- | --- |
| Mesa anterior | `dd531f4` (26-nov-2026, merge #75) | `:5176` | Último commit anterior a UX-DECISION 1.0 (`296ed8c`), la primera de las iniciativas UX recientes. |
| Mesa actual | `bcb4ecc` (PR #101, Draft; CI 15/15 en 47183939611) | `:5173` | Rama `arena/7fa86d3d-mtg`. |
| Phase (cliente oficial) | pin `c2fbb7a` = 0.119.0 | no ejecutado | Sin `cargo`/`rustc` ni toolchain `nightly-2026-04-19`; comparación estructural, no visual. |

Evidencia completa (ignorada por Git, como el resto de `evidence/`):

- `evidence/visual-review/informe.html` — informe autocontenido (imágenes embebidas).
- `evidence/visual-review/galeria.html` — 69 capturas con filtros por cliente, viewport, tema y fuente.
- `evidence/visual-review/compare/` — 6 composiciones lado a lado (anterior | actual).
- `evidence/visual-review/shots/{now,before}/` — PNG 1× sin retocar.
- `evidence/visual-review/mesa-visual-review-1.0.zip` — paquete navegable (informe, galería, comparativas,
  miniaturas, metadatos y manifiesto con SHA-256 de los 70 originales).
- `scripts/visual-review/{capture,compose,build}.mjs` — captura, composiciones y generación del informe.

## Condiciones de la comparación

Chromium propio del sandbox, `deviceScaleFactor: 1`, `reducedMotion: reduce`, locale `es-419`,
`prefers-color-scheme` claro y oscuro, `localStorage` limpio. **`api.scryfall.com` bloqueado en ambos
lados**: el arte de carta es remoto y no está disponible sin red, así que las capturas muestran el estado
«sin conexión». El cliente anterior se sirvió con el `static/data` actual (catálogo, `card-meta`, mazos,
impresiones en español) para que ambos rendericen las mismas cartas: sin eso, `dd531f4` intentaba resolver
«2/2 Vanilla» contra Scryfall y dejaba el campo vacío — una diferencia de datos, no de interfaz.

Escenas: 18. Estados de motor real (`?e2e-scenario=`), escenas de laboratorio (`/ux?scene=`) y la entrada
real de partida (Iniciar partida → dos mulligans → relevo). Viewports: 3840×2160, 2560×1440, 1920×1080,
1440×900, 844×390, 768×1024, 390×844, 320×844. Matriz completa en el §3 del informe.

## Tesis

**El Mesa actual ha ganado decisión y ha perdido mesa.** Las iniciativas UX construyeron un sistema de
decisiones reconocible; la superficie permanente (tablero, carta, mano) no se movió y es la mayor parte de
la pantalla.

## Lo que mejoró de verdad

1. **Reparto de daño: de sugerencia a editor (1.0 → 1.1).** Antes: un párrafo con la propuesta del motor y
   «Repartir como si no estuviera bloqueada». Ahora: una fila por criatura con −/+, arrollar separado,
   «Mínimo letal / Resto a Jugador 2 / Limpiar reparto», «Restante 3 de 3» y confirmación explícita.
2. **Declaración de atacantes con candidatas y contador** («Atacantes 0 de 2», «2/2 Vanilla · 1 destino»,
   «Más opciones 5»): la decisión se puede tomar sin recorrer la mesa.
3. **Un patrón de decisión consistente**: verbo + título + explicación + primaria + «Más opciones» +
   pila/resoluciones. Extensible sin inventar contenedores.
4. **Pila legible**: objetos con controlador, «Ver los N objetos», historial de resoluciones.
5. **Vocabulario de estado** honesto y útil («Tu prioridad», «Esperando al motor», «SIN PARADAS…»).

## Lo que empeoró

1. **P0 · Pila larga: relevo y auto-paso se turnan sin fin.** En `?e2e-scenario=priority-long-stack` cada
   confirmación del aviso «Pasa el dispositivo» incrementa la revisión y el contador de auto-pasos
   (3→6→7→8 y 1→2→3→4) y vuelve a pedir relevo. La causa está localizada: al despachar con ancla de prioridad,
   `session.svelte.ts` marca `automaticHandoffViewer = reply.viewer` para no enseñar la mano ajena, y el
   auto-paso sólo corre cuando `!needsHandoff`. En `dd531f4` no existía esa regla y había una salida por
   `autoPassPending`, así que el mismo escenario no pedía relevo. **Clasificación 1.1:** defecto de interacción
   entre política de privacidad y política de automatización, no escenario roto ni modal roto; no se ha
   observado en la partida real ni en los otros ocho fixtures.
2. **La tira de fases desapareció de la vista.** Antes: fila de fases con la activa resaltada. Ahora: una
   barra vacía rotulada «Controles avanzados · paradas de fase».
3. **El panel de decisión trunca** el contexto («…Jugador 1 · Priorid…») y el «por qué» («…no garantiza un…»).
4. **La ayuda se solapa con la lista nueva** de atacantes («Atacantes 0 de 2» encima de «Toca para elegir…»).

## Lo que no cambió (y es casi toda la pantalla)

- **La carta no es una carta.** Sin arte: rectángulo de ~110×165 con el nombre partido, el tipo y
  «Sin conexión con el servicio de imágenes» repetido en cada carta. Sin marco por color, sin texto de
  reglas, sin P/T legible. El visor dedica 320×440 px a una caja vacía.
- **La mano se pisa.** Etiquetas «Disponible para jugar» sobre las cartas vecinas, nombres cortados
  («Savan nah L ions»), mensaje de red dentro de cada carta. Idéntico en los dos lados.
- **La entrada no se tocó.** Formulario de 570 px, 60 % de pantalla como arte, «Semilla 42» al descubierto,
  dos CTA marrones compitiendo; el constructor de mazos vive bajo el pliegue (1229 px de alto a 1440×900).
- **Visores de zona sobredimensionados**: cementerio de una carta en un modal de ~970×250 px con velo casi
  opaco.

## Geometría

| Viewport | Qué ocurre |
| --- | --- |
| 3840×2160 | Columna de ~1550 px centrada, texto de 16 px sin escalar, vacío central y mano al pie. |
| 2560×1440 | Mismo patrón, menos acusado; las cartas no crecen. |
| 1920×1080 | Correcto. |
| 1440×900 | Correcto al límite; el laboratorio corta el campo del jugador 1 por abajo. |
| 844×390 | La mesa no se ve: sólo panel de decisión, pila y barra «Mano 7». |
| 768×1024 | Apilado tipo móvil; el panel ocupa la mitad inferior. |
| 390×844 | El panel de decisión tapa el campo del jugador 1; solapamientos en la ayuda. |
| 320×844 | Dos zonas detrás del panel; barras inferiores solapadas. |

Tema oscuro: el tablero es idéntico al claro (la mesa es oscura por diseño). No hay tema claro real; la
única superficie clara es la entrada.

## Interacción y accesibilidad

- El botón «Ampliar» de las cartas del campo mide **25×25 px**, tiene `pointer-events: none` en reposo
  (sólo responde tras `hover`) y su centro está **cubierto por el chip de coste**
  (`elementFromPoint` devuelve `SPAN.fallback-cost`). En táctil es inalcanzable.
- La misma acción se rotula distinto según el asiento («Conservar mano» / «Estoy listo»), y «Estoy listo»
  es también el texto del relevo de dispositivo: dos acciones distintas, un solo rótulo.
- En el build actual las cartas de la mano no publican `data-card-id` (7 nodos en `dd531f4`, 0 ahora en el
  mismo estado): pérdida de instrumentación, no de comportamiento.

## Mesa frente a Phase (lectura estructural)

Phase 0.119.0 es React 19 + Tailwind 4 + Zustand + framer-motion + three.js + i18next + peerjs + Tauri/PWA,
con `pages/` (Game, GameSetup, Menu, MyDecks, DeckBuilder, Draft, DraftPod, DraftSpectator, Tournament,
Replay, Multiplayer, Coverage), una capa `viewmodel/` explícita (`cardProps`, `castableAffordance`,
`zoneAffordance`, `blockerSorting`, `priorityAttention`) y motores de UX ya resueltos (`autoPass`,
`castPaymentMode`, `priorityAttention`, `waitingForRegistry`, `staleStateWatchdog`, `loopDetectionMode`).

Mesa es Svelte 5 + Vite, 4 rutas (`/`, `/aprender`, `/stress`, `/ux`), sin capa de viewmodel ni registro de
esperas, y con ambos asientos en local. No es «el cliente de Phase en español»: es un cliente hot-seat con
vocabulario propio. Copiar su arquitectura (viewmodel, registro de esperas) es útil; copiar su aspecto, no.

**Pendiente declarado:** la comparación visual con Phase requiere compilar su cliente (cargo + toolchain) y
no se hizo. Procedimiento propuesto en el §13.1 del informe.

## Ranking de las diez mejoras de mayor impacto

1. Arreglar el bucle de relevo en pila larga (P0, S/M).
2. Devolver la tira de fases con la fase activa (P1, S).
3. Panel de decisión sin truncar (P1, S).
4. Marco de carta legible sin arte: coste, tipo, texto, P/T (P1, M).
5. Mano por carriles, sin etiquetas solapadas (P1, M).
6. Herramientas de carta ≥32 px, sin hover obligatorio, hit-test libre (P1, S).
7. Composición «mesa primero» por debajo de 900 px de ancho (P1, L).
8. Escalado en 2560/3840 con densidad y cartas proporcionales (P2, M).
9. Visores de carta y zona ajustados al contenido, con la mesa aún legible (P2, S).
10. Entrada con jerarquía y constructor como pantalla propia (P2, M).

Criterios de aceptación medibles para cada una: §11 del informe.

## Roadmap revisado

- **Fase 0 · sanear (1–3 días):** bucle de relevo, tira de fases, panel sin truncar, herramientas ≥32 px,
  microcopy del reparto (un solo contador).
- **Fase 1 · carta y mano (1–2 semanas):** marco completo con o sin arte y texto en español, mano por
  carriles, visores ajustados.
- **Fase 2 · geometría real (2–4 semanas):** mesa primero en móvil, escalado 2560/4K, entrada y constructor
  como superficies propias.
- **Fase 3 · paridad declarada:** ejecutar Phase y cerrar la comparación visual; decidir si se adopta capa
  de viewmodel y registro de esperas antes de añadir draft/torneo/replay.

Riesgos: las suites actuales fijan geometría (`arena-quality-gate`, alcanzabilidad) y habrá que actualizarlas
con contrato primero; ninguna mejora puede inventar reglas ni ocultar estados legales; Phase se lee, no se
parchea.

## Reproducir

```bash
git archive dd531f4 | tar -x -C /home/user/before      # + static/wasm*, static/data actual
cd /home/user/before && bun install && bun --bun node_modules/vite/bin/vite.js dev --host 0.0.0.0 --port 5176
cd /home/user/mtg && bun run dev --port 5173
CLIENT=now bun run scripts/visual-review/capture.mjs
CLIENT=before PROFILE=control bun run scripts/visual-review/capture.mjs
bun run scripts/visual-review/compose.mjs
bun run scripts/visual-review/build.mjs
```

## Límites de esta revisión

Sin arte real de carta; sin capturas de Phase; un solo DPI y un solo motor de render; los estados de
arrollar/planeswalker vienen del laboratorio porque el escenario equivalente no existe en
`static/e2e-scenarios`. Nada de lo aquí afirmado se apoya en maquetas.


# Adenda 1.1 · evidencia y dirección

## A · Entrega visual

- Paquete: `evidence/visual-review/mesa-visual-review-1.0.zip` (informe, galería, seis composiciones,
  miniaturas, metadatos y manifiesto SHA-256). Los 69 PNG 1× siguen en `evidence/visual-review/shots/`.
- Hoja de entrega con las seis composiciones y la selección prioritaria: `evidence/visual-review/entrega-1.1.html`.
- No se regeneró ninguna captura.

## B · Caché de ilustraciones reales

Construida y verificada; vacía en este entorno.

- `scripts/visual-review/art-cache.mjs`: `--collect` (101 cartas: catálogo + escenarios del pin), `--fetch`
  (Scryfall a 110 ms por petición, con SHA-256, conjunto y artista), `--ingest <dir>` (imágenes propias),
  `--report` (cobertura por escenario), `--selftest` (cableado del interceptador).
- `capture.mjs` acepta `ART=1` y sirve el arte desde la caché interceptando `api.scryfall.com` y
  `cards.scryfall.io`; las capturas salen con sufijo `-art`. No se toca código de producción.
- **Estado medido:** `--collect` 101 cartas planificadas (18 citadas por escenarios, 8 sintéticas);
  `--fetch` 0 descargadas / 101 con error de red (`ECONNRESET`: sin salida a Scryfall); `--report` 0/101;
  `--selftest` 3 peticiones atendidas (2 de metadatos + 1 de imagen) → el cableado funciona, faltan los bytes.
- Ni Mesa ni Phase contienen ilustraciones de carta (Phase publica arte de arenas). Licencia: © Wizards of the
  Coast, uso interno, la caché vive en `evidence/visual-review/` (ignorado por Git) y no se redistribuye.

## C · Sanidad de los hallazgos

| Hallazgo | Verificación 1.1 | Estado |
| --- | --- | --- |
| Bucle de relevo | 4 confirmaciones medidas; causa en `automaticHandoffViewer` + auto-paso; sin la regla en `dd531f4` | reclasificado (interacción), no generalizado |
| Tira de fases | comparación directa de capturas | confirmado |
| Panel truncado | visible en tablero, atacantes, bloqueadores y decisiones | confirmado |
| Carta «caja vacía» | depende de la red; persiste la falta de marco, texto, P/T y ficha de degradación | reformulado |
| «Ampliar» | 25×25 px, `pointer-events: none` hasta hover, centro cubierto por `SPAN.fallback-cost` | confirmado · objetivo **44 px** y sin hover |
| Mano ilegible | etiquetas superpuestas y nombres partidos en ambos clientes | confirmado (independiente del arte) |

## D · Phase como referencia actual

- Referencia principal: **pin integrado `c2fbb7a` (0.119.0)**. Evolución estudiada: **`37c8625b` (0.140.0)**.
- Intentos de ejecutar el cliente oficial: releases (sólo `phase-server-slim-*`), artifacts de Actions
  (`github-pages`, `wasm`, `preview-*`; la descarga redirige a `*.blob.core.windows.net`, sin salida → `EOF`),
  npm (404 para cualquier paquete de cliente) y fuente vía codeload (162 MB; el cliente importa `@wasm/engine`
  generado con `nightly-2026-11-19` para `wasm32-unknown-unknown` → sin toolchain no compila).
- 0.140.0: 789 commits, 7.262 archivos (antes 5.760), +84 archivos nuevos en `client/src` centrados en
  `animation/choreography` (13), `adapter` (codec de estado, P2P, draft) y tablero (`ActionRailStatusRow`,
  `SleevePicker`, `StaringStage`).
- Lo que ya estaba en el pin y responde a los huecos de Mesa: `card/CardArtFallback` (ficha de degradación con
  variantes `artCrop`/`fullCard`/`preview`/`peek`), `board/BattlefieldRow` + `BattlefieldZoneOverflow` +
  `GroupedPermanent`, `SHORT_LANDSCAPE_QUERY` + `board/CompactStrip` + `hand/MobileHandDrawer`.
- Receta para cerrar la comparación visual cuando haya CI: compilar `client` en un workflow y publicar `dist`
  en una rama del repositorio; ese contenido sí se descarga por `codeload.github.com`.

## E · Dirección de producto

`docs/UX-BOARD-2.0.md` + `evidence/visual-review/board-2.0.html` (cinco composiciones D1/D2/D3/M1/M2).

- Diagnóstico en ocho sistemas, ocho principios y especificación de campo, mano, zonas, carta e inspección,
  pila, decisiones, fases y geometría/densidad.
- Cuatro cortes verticales de migración (host y fases · carta y mano · geometría · campo y zonas), cada uno con
  criterios medibles, escenas de captura y actualización de pruebas después del contrato.
- Cinco decisiones abiertas para el usuario (composición base, 4K, mano, relevo, orden de cortes).
