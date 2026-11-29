# UX-STACK 1.0 — auditoría y entrega

**Estado:** PR #81 Draft, gate no aprobado; seguimiento UX-STACK 1.0.2 en curso. El clic de inspección por ratón sigue sin causa raíz confirmada ni corrección funcional verificada.
**Base aprobada:** `1c4e6dcb7154a4f78a559b0b8c6248685675beac`.  
**Phase:** `0.136.0`, pin inmutable `35a7946e62996dfb3d10de8a61f7bbe4bca52191`.  
**Regla de arquitectura:** Phase sigue siendo la única autoridad. Mesa proyecta el DTO filtrado, envía sólo acciones legales y no predice resultados.

## Preflight

- #79 (`UX-PRIORITY`) está integrado en `77e5cc8933355cd43de79345d4f509ec9861dced`.
- #80 (`UP-136`) está integrado en la base aprobada `1c4e6dcb7154a4f78a559b0b8c6248685675beac`.
- La CI de la PR #80 pasó: `Mesa CI` y `Phase source regressions`, run `46187473044` / `46187473050`. Sus pruebas relevantes incluyeron WASM, regresiones originales Phase, Chromium, UX-PRIORITY y UX-DECISION.
- La corrida de push posterior al merge, `46192348587` (HEAD `1c4e6dc`), estaba **in_progress** al redactar esta auditoría; no se da por aprobada.
- `bun run engine:verify` verificó los cinco árboles vendor contra sus SHA-256 registrados y dio `ok: true`; el pin, origen, versión y digest del tarball se leen de `docs/PHASE-UPSTREAM-PIN.json`. No se actualizó Phase.
- No se encontró `AGENTS.md`. Se revisaron `docs/UX-PRIORITY.md`, `docs/PHASE-STUDY.md`, el contrato `client/src/adapter/types.ts`, `src/lib/engine/types.ts`, las proyecciones originales `crates/phase-engine/src/game/{stack,derived_views}.rs`, `src/lib/ui/board-lines.ts` y el puente/worker.
- El checkout de Arena ya era una rama independiente (`arena/eb90889f-mtg`) apuntada a la base aprobada. Se conserva esa rama de sesión; no se cambia ni se crea otra rama. No se despliega.

## Contratos observados en Phase 0.136.0

| Capacidad | Clasificación | Evidencia/uso en Mesa |
| --- | --- | --- |
| Hechizos | Disponible actualmente | `StackEntryKind::Spell`, identidad del objeto, detalles de presentación y etiquetas derivadas por Phase. |
| Habilidades activadas | Disponible actualmente | Variante `ActivatedAbility`, `ability_kind`, etiqueta y descripción derivadas. |
| Habilidades disparadas | Disponible actualmente | Variante `TriggeredAbility`, contexto de disparo público y procedencia opcional. |
| Identidad estable | Disponible actualmente | `StackEntry.id` es el `ObjectId` del objeto de pila. Se usa para keyed each, selección y relaciones. No se deriva de la posición del arreglo. |
| Controlador | Disponible actualmente | `StackEntry.controller` más `StackEntryDisplay.controller` (controlador vivo para presentación). Fallback únicamente al campo de contrato, nunca al asiento 0 por defecto. |
| Objetivos y origen | Disponible actualmente | `StackEntryDisplay.targets[]` publica un `TargetRef` (`Object`/`Player`) y una etiqueta Phase; entrada incluye `source_id`. `StackTargetArcs`/las anclas del tablero dibujan la relación. |
| Copias | Ambigua/insuficiente | El objeto fuente puede exponer `is_copy`, pero el DTO de pila no publica un discriminante general de copia/procedencia de hechizo. `provenance` cubre formas tipadas concretas (p. ej. Storm), no todas las copias. Mesa no infiere una copia a partir del nombre o el texto. |
| Orden de resolución | Disponible actualmente | La pila de Phase conserva el orden de motor; los objetos nuevos se añaden al final (`push_back`) y el superior es el último elemento. Mesa lo presenta al revés: próximo primero. |
| Contrarrestado | Disponible, pero sólo para la forma explícita | `SpellCountered { object_id, countered_by }` permite confirmar un contrahechizo de hechizo. No se interpreta una mera desaparición como contrarresto ni se generaliza a toda clase de objeto. |
| Prioridad/pases | Disponible actualmente | `waiting_for` discriminado (`Priority` con jugador), `priority_player`, acciones legales y `auto_pass_recommended` del snapshot. Mesa usa UX-PRIORITY existente; no añade política, automatización ni resolución local. |
| Decisiones pendientes | Disponible actualmente, relación a objeto variable | `WaitingFor` publicado determina quién debe contestar; algunas decisiones durante resolución traen su contexto propio. No hay un identificador universal que una cualquier prompt con el objeto que la causó. La pila sólo anuncia la decisión de Phase; no atribuye una decisión a un objeto por heurística. |
| Eventos/historial | Disponible actualmente | El puente publica eventos filtrados, entre ellos `StackPushed`, `StackResolved`, `SpellCast` y `SpellCountered`. `StackResolved` confirma salida de resolución, no que el efecto haya tenido un resultado previsto. |
| Historial de desapariciones | Disponible, causa no siempre explícita | Un cambio de snapshot puede confirmar que un id ya no está en `state.stack`; la causa sólo se etiqueta cuando Phase entrega el evento correspondiente. No se incorpora un temporizador de desaparición ni una causa inventada. |
| Persistencia/reconexión | Estado actual disponible; semántica de hidratación de UI no añadida | El snapshot re-sincronizado conserva ids, orden y detalles si Phase los devuelve. La selección visual se elimina si el id desaparece o al empezar/terminar una partida. |

**Cambios en el puente/Phase:** ninguno. `StackEntry`, `StackEntryDisplay`, `StackTargetDisplay`, grupos, eventos y decisiones están expuestos en el contrato existente; los espejos de contratos no se modifican.

## Decisiones de implementación

- `src/lib/game/stackView.ts` es una proyección pura del snapshot. Consume `stack_display_groups` de Phase (no reimplementa su regla), los detalles autorizados y los ids reales. La fila superior se identifica como «PRIMERO».
- `StackPanel.svelte` ocupa la zona central existente. Vacía se reduce a una cabecera y contador accesible. Con objetos, presenta tres filas superiores por defecto y expande la lista a demanda. Los botones de fila tienen foco nativo, teclado, click y áreas táctiles de al menos 40 px.
- La selección es presentación sólo; usa `selectedStackEntryId` (ObjectId Phase), no despacha acciones. El detalle muestra tipo, controlador, origen, descripción/modos/objetivos que Phase publicó. El acceso al objetivo sólo abre inspección y se omite para objetos que Phase marque no visibles.
- `BoardOverlay` filtra las líneas de pila al objeto seleccionado; el arco termina en el objetivo y añade un anillo. Al deseleccionar, se restauran las relaciones habituales. El SVG sigue siendo `pointer-events: none`.
- La cabecera distingue prioridad propia, prioridad rival y decisión obligatoria mediante `seatStatus` y el `WaitingFor` actual. La explicación recuerda que pasar da oportunidad de responder y Phase determina la resolución; no duplica el sistema UX-PRIORITY.
- El flag `StackEntryDisplay.is_pending` de Phase describe el anuncio del hechizo aún en curso, no una decisión durante resolución; por eso la interfaz lo etiqueta «Anuncio aún en curso».
- `StackPushed` agrega feedback confirmado para pushes que no tengan el `SpellCast` correlacionado en el mismo lote. Así se evita duplicar el historial de un hechizo. `StackResolved` y `SpellCountered` conservan sus eventos independientes.
- No se añadió dependencia ni animación. La ausencia de animaciones evita bloquear interacciones y respeta automáticamente `prefers-reduced-motion`.

## Antes / después

| Antes | Después |
| --- | --- |
| Un panel genérico repetía nombre, controlador, tipo, pagos y objetivos de cada fila; pila vacía ocupaba panel y copy propio. | Vacía casi invisible; contador visible/legible; superior destacado y orden de resolución expresado. |
| Las filas no eran inspeccionables y no había selección retenida. | Selección con botón accesible y `aria-pressed`, con detalles bajo demanda y tecla Enter/Espacio. |
| Las relaciones objetivo estaban dibujadas, pero no enfocadas al elemento inspeccionado. | Arcos/ring limitados al id seleccionado y objetivos Phase; botón de inspección no despacha una acción. |
| Sin expansión específica para una pila larga. | Tres filas compactas y expansión/cierre nativos. Cada fila se keyed por el id estable Phase. |
| El historial registraba resolución/contrahechizo, pero no el push confirmado. | Push no redundante para triggers/otros objetos; cast confirmado no se repite como «entra a la pila». |

## Métricas y pruebas

### Ejecutadas en este entorno

- `bun test src/lib`: **878 aprobadas, 0 fallidas**, 4.736 expectativas, 117 archivos. Incluye proyección de 24 ids, orden, agrupación DTO, selección compacta/expandida, no identidad posicional, fuentes ocultas, privacidad de anclas y eventos sin causa inventada.
- Pruebas enfocadas de eventos + pila + líneas: **27 aprobadas, 0 fallidas**, 61 expectativas.
- `bun run check`: **0 errores**, 3 advertencias preexistentes en `Hand.svelte`, `DecisionTiers.svelte` e `HistoryPanel.svelte`.
- `bun run build`: **aprobado** (build estático SvelteKit, 397 módulos SSR / 446 de cliente); muestra la advertencia existente de `adapter_fallback_overwrites`. No se añadieron dependencias.
- Comparación de assets del build base `1c4e6dc` y HEAD de trabajo, con el mismo `node_modules`, contando la suma gzip por archivo emitido: JS **795.159 → 800.815 B** (+5.656 B raw; gzip **231.353 → 233.097 B**, +1.744 B); CSS **194.210 → 198.521 B** (+4.311 B raw; gzip **28.008 → 28.914 B**, +906 B). Incremento total gzip: **2.650 B**.
- `bun scripts/stack-projection-benchmark.ts`: siete medianas calentadas, sólo proyección (no browser/Svelte). Base reproduce la proyección inline original del panel en `1c4e6dc`; actual proyecta el DTO nuevo. Medianas por estado (ejecución aislada): 0 objetos **0,169 → 0,046 μs**; 1 **0,386 → 0,343 μs**; 8 **0,967 → 1,569 μs**; 24 **4,087 → 5,945 μs**; 100 **16,145 → 20,917 μs**; 500 **138,566 → 164,274 μs**. Para 24 objetos son +1,86 μs absolutos; para 500, +0,026 ms. El nuevo proyector añade campos/grupos de Phase; la medida no equivale a latencia de interacción ni a coste de render.
- `bun run engine:verify`: **aprobado**, todos los cinco hashes de árbol coinciden con el pin Phase `35a7946e`.
- `git diff --check`: aprobado.
- Chromium E2E, test de interacción, accesibilidad automatizada y regresiones de combate/decisión **no ejecutados localmente**: el entorno no tiene Rust/Cargo, fixture WASM E2E ni Chromium. CI de PR #81 sí construyó Phase WASM y ejecutó la regresión UX-PRIORITY con Chromium; falló en la sincronización de la respuesta Counterspell (detalle abajo), así que no se considera integración aceptada.

### Resultado CI y medición pendiente (no reportar como aprobada)

- CI Mesa `46193514106` (commit inicial `b978626`) y `46195353478` (`2ed1229`) pasó typecheck/unit/build, WASM y escenarios nativos, pero falló UX-PRIORITY evidence, el focused UX-PRIORITY y el gate obligatorio. En `46195353478`, UX-DECISION, UX-HAND y doble activación pasaron; otros jobs dependientes quedaron omitidos.
- CI `46196990189` (código en `5676d35`) repitió los fallos UX-PRIORITY; pasaron typecheck/unit/build, WASM, escenarios nativos, UX-DECISION, UX-HAND y doble activación. La anotación del focused test fue `Resolve All propio no solicita consentimiento compartido`, línea 181, con checkpoints hasta «seleccionada la carta del rival» pero sin que aparezca la acción de lanzar Counterspell. El objetivo causal exacto sigue sin determinarse.
- Se añadieron checkpoints de diagnóstico y se compactó el contexto del panel. CI `46197097906` (código de prueba `90e888c`) volvió a fallar UX-PRIORITY evidence y el focused UX-PRIORITY; typecheck/unit/build, WASM, escenarios nativos, UX-DECISION, UX-HAND y doble activación pasaron. Sus checkpoints llegan hasta la selección de Counterspell pero no a «Phase publica Lanzar Counterspell». La inferencia es que el timeout está antes de enviar la acción, pero no se obtuvo estado DOM/trace para conocer por qué. `gh run download` del artefacto `failed-ux-priority-regressions` devolvió EOF; no se debe presentar la causa como conocida.
- `46198664610`, sobre el mismo contenido de E2E que `90e888c` más documentación, estaba en curso al actualizar este informe; typecheck/unit/build pasó y WASM/native seguían en curso. No hay todavía resultado final para este SHA.
- La medición de render/acción, renders, toque y composición sigue pendiente; el bundle/projection benchmark no la sustituye. No se afirma evidencia visual de `stack-panel.spec.ts` ni se cuentan los jobs omitidos como aprobados.

## Escenarios cubiertos y límites

- **Fixture/proyección:** vacía, pila de 24 entradas, ids únicos, orden inverso, selección objetivo, etiquetas y grupo publicados por Phase, ausencia de arco sin ancla, evento de resolución no inferido por desaparición. Es cobertura de presentación, no partida real.
- **Contrato:** tipos/referencias del pin Phase, hashes vendor y pruebas frontend de DTO. Sin cambios del puente.
- **Integración Phase E2E en CI:** UX-PRIORITY se ejecutó con fixtures/WASM generados en el mismo run, pero falló antes de aceptar la respuesta Counterspell. `stack-panel.spec.ts` y matriz completa Chromium no figuran como evidencia aprobada; donde CI los omitió, se mantienen como no ejecutados.
- **Partida real / Chromium local:** no ejecutada.
- No hay escenario integrado de pila larga, copia explícita, habilidad activada/disparada, objetivo que pierde legalidad, decisión durante resolución, contrarresto real, resincronización pendiente ni toque real. No contar esos casos como aprobados.
- La pila no presenta resultados predictivos. La selección del objetivo no los modifica. El historial confirma sólo lo que Phase publica.

## Riesgos residuales y misión siguiente

1. Diagnosticar por qué el botón de acción legal de Counterspell no aparece tras el handoff y selección de la carta. Obtener trace/reporte Playwright del artifact o añadir una aserción diagnóstica acotada (estado `waiting`, `viewer`, etiqueta de superficie y conteo de acción), sin incluir datos rivales ocultos ni inferir legalidad desde la UI; después corregir y repetir el focused E2E.
2. Verificar el resultado final del run `46198664610` y del último SHA del Draft; todos los gates obligatorios deben pasar, sin tratar omisiones como aprobaciones.
3. Descargar y revisar capturas de los cuatro anchos; corregir clipping, overlap o tablero/mano desplazados si se demuestra en navegador.
4. Medir renders/latencias reales en Chromium contra `1c4e6dc`; el bundle incremental ya se midió localmente (2.650 B gzip agregado).
5. Añadir fixtures/integración real para contrahechizo, habilidad, copia, objetivo que deja de ser válido, decisión durante resolución, pila extensa y reconexión. Para cualquier semántica de copia genérica, abrir primero una misión de contrato: el dato actual es insuficiente para etiquetarla con certeza.
6. Riesgo actual: el inspector de objetivos usa la vista de inspección de carta ya existente (sólo abre la vista, nunca dispara la acción automáticamente); separar una vista de objetivo estrictamente read-only podría reducir confusión si las pruebas de usabilidad lo requieren.

**Recomendación:** misión `UX-STACK-QA` sobre este Draft: resolver y validar la respuesta Counterspell primero, después cerrar gates Chromium y métricas, revisar capturas reales a 320/390/768/1440, y ampliar fixtures Phase para los escenarios no cubiertos sin tocar el motor ni su pin.

## Seguimiento UX-STACK 1.0.2 — 2026-11-29

La nueva auditoría del run `46206032597` sobre `77253a4adf4cb72e2c2a80cb7730b40f1e2dbcb8` confirma que el problema de lanzamiento investigado anteriormente ya no es el bloqueo: la respuesta Counterspell se ofrece, se despacha, Phase autoelige Lightning Bolt y publica dos objetos en la pila. No atribuir ese recorrido a un defecto de Phase.

- En el focused UX-PRIORITY, la repetición de respuesta real pasó; la inspección por teclado alcanzó `aria-pressed="true"` y falló por comparar texto visible con el antiguo nombre accesible «Objetivos publicados por Phase». La interfaz presenta «Objetivos: Lightning Bolt». Se cambió la comprobación a la región con ese `aria-label`, anidada bajo los detalles de Counterspell, y al control exacto de Lightning Bolt; no se busca el nombre en el panel entero.
- UX-PRIORITY evidence falló en el clic de la fila superior de Counterspell durante actionability en los tres modos. El clic normal no se sustituyó por Enter ni `force`. Se añadieron snapshots de rectángulo, estilos y ancestros, estabilidad de cuatro `requestAnimationFrame`, `elementFromPoint` y pila de hit-test; `click({ trial: true, timeout: 2500 })` deja su razón acotada en logs. El clic de producto continúa siendo normal y acotado.
- Revisión estática del repositorio: el único `MutationObserver` de la aplicación de prueba está en el harness E2E y apunta a `document.documentElement`; el resto de las observaciones UI encontradas son `ResizeObserver` sobre elementos. Eso hace plausible que el mensaje anterior perteneciera al harness, pero no demuestra todavía la excepción ni su relación causal con el hit-test. El harness ahora valida y captura cualquier excepción/error de observer; la causalidad queda pendiente del Chromium diagnosticado.
- Se adjuntó `data-target-object-id` al botón de inspección de objetivo (el id Phase ya visible para este jugador) para comparar el objeto señalado con `data-card-id` dentro del diálogo abierto. Los checks de fila y objetivo están restringidos a los detalles del mismo objeto Counterspell.
- El run `46209765838` sobre `2c1c7c4c5183d1a1a410858d94f01f849fbcc070` terminó **failure**. Typecheck/unit/build, WASM, native scenarios, UX-DECISION, UX-HAND y doble activación pasaron. UX-PRIORITY evidence falló en los tres modos tras despachar Counterspell; focused falló al hacer click en el botón de inspección del objetivo después de que la selección por teclado funcionara. La descarga de logs/artifact volvió a `EOF`, así que la medición anterior no publicó snapshots computados. La causa del hit-test sigue sin probarse; no se atribuye a Phase.
- La cobertura preparada para el siguiente SHA añade interacción de ratón, teclado y toque real (`hasTouch` en Chromium a 390×844), inspección del objetivo y cierre de ambos detalles sin alterar `actions-applied`/prioridad. Veinte pruebas independientes cubren cada una lanzamiento, inspección por ratón, cierre, resolución publicada por Phase y acción posterior; se añade inspección de pila activa en 320/390/768/1440 px. Discovery sólo confirma que Playwright encuentra las pruebas, no que se ejecutaron.
- Se actualizó el runner para repetir en el log un tail textual acotado de los resultados, además de conservar trazas/screenshots en artefactos. El acceso EOF a los ZIP deja de ser el único camino de diagnóstico.
- Validación local en este checkout posterior: `bun run check` (0 errores; 3 warnings preexistentes), `bun test src/lib` (878/0; 4.736 assertions), `bun run build`, `bun run engine:verify` y `git diff --check` pasaron. Playwright discovery enumeró 28 pruebas en `ux-priority.spec.ts` y 7 en evidence; no se ejecutó Chromium local. Pin `0.136.0` intacto.

**Pendiente obligatorio:** obtener la salida actionability del run, demostrar el elemento que intercepta/no permite click, aplicar corrección en la capa apropiada (si es Mesa) o dejar causa externa reproducible; ejecutar focussed/evidence/20 repeticiones/responsive y todo el gate en el SHA final. Esta actualización no aprueba UX-STACK ni autoriza salir de Draft.
