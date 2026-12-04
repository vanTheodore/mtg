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

1. **P0 · Pila larga injugable.** En `?e2e-scenario=priority-long-stack` el aviso «Pasa el dispositivo»
   reaparece indefinidamente al confirmarlo; `data-viewer` alterna `1 → 0 → 1` y `.handoff` sigue presente
   tras tres confirmaciones. En `dd531f4` el mismo escenario no pide relevo. No ocurre en la partida real
   ni en los otros ocho fixtures probados.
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
