# UP-144 · Auditoría inicial del intervalo Phase 0.141.0

**Estado: pin provisional `4aafdda3b33db2d34685cfcd9cb644b54f57f8d2` (versión upstream 0.140.0), compilación y certificación pendientes. El release 0.141.0 sigue pendiente de corrección upstream.** Los WASM, fixtures y capturas publicados anteriormente corresponden a `48da1400ea8227b9412c7802c510a741d216e0f7`, no constituyen evidencia del destino UP-144.

## Procedencia y alcance

- Destino solicitado: `064a52081793ded906278ee51ffecb4c02e35818`, release `0.141.0`, fecha del commit `2026-12-05T18:01:49Z`, árbol Git `00cc0f97b5cf9bb5165facae7e5d5283d1b28695`.
- La API de comparación de GitHub informa `ahead`, 20 commits por delante, cero por detrás. Se consultó también el detalle de cada uno de los 20 commits: la lista de archivos de la API de comparación está limitada a 300 y no basta para un inventario exhaustivo.
- Tarball codeload del destino, SHA-256 `628786bead8cb13ca0193f6f7c7a56429d5dbe8e389b9908f94596ff3df78366`. El tarball es una copia de lectura; no se modificó Phase.
- Comparación directa entre ambos árboles extraídos: 67 rutas distintas bajo `crates/engine/src`, 31 bajo `crates/phase-parser/src`, una bajo `crates/phase-ast/src`, una bajo `crates/phase-ast/data`, y 127 bajo `client/src` (incluye pruebas, traducciones y un directorio generado local en la copia anterior). Estos recuentos no son una revisión semántica exhaustiva.

## Commits incluidos

| Commit | Tema | Archivos informados |
|---|---|---:|
| [`14b917f5`](https://github.com/phase-rs/phase/commit/14b917f59707abd82ffda00c2af31df983a9bbfb) | Fix Josu Vess and kicker-dependent triggers (#11783) | 15 |
| [`5497d15b`](https://github.com/phase-rs/phase/commit/5497d15b29c9934e534b47c3682a345696235e67) | fix(client): recover a lost engine from the trusted save and fence the old session (#11782) | 22 |
| [`440f6b37`](https://github.com/phase-rs/phase/commit/440f6b37556a89b0bd59586b9aac53c8e7a3c7f7) | feat(draft): foil in Draft and Sealed boosters, kept from the pack to solo games (#11777) | 52 |
| [`aacfa949`](https://github.com/phase-rs/phase/commit/aacfa949f0e4cffd62b14c0efad67cdb074516ba) | feat(client): ring the card whose ability chooser is open (#11800) | 17 |
| [`71fd75be`](https://github.com/phase-rs/phase/commit/71fd75be2ea5ecb2d1c518f3d708bb9d178b2e5b) | perf(client): stop paying 200 ms per invisible phase-change step (#11789) | 2 |
| [`c0f2baa6`](https://github.com/phase-rs/phase/commit/c0f2baa687632c068be8df56c5e0191c9ddd5a8b) | Respect entry replacements in the AI Oracle forecast (#11798) | 4 |
| [`497d9962`](https://github.com/phase-rs/phase/commit/497d9962b1b2e9fa7757a51c6c5c0cfa970cedb7) | fix(engine): cleanup progression, shared-team discards and exceptional priority (#11750) | 35 |
| [`7f4bd096`](https://github.com/phase-rs/phase/commit/7f4bd096593ec554441ef58a096046771e3c45c1) | fix(parser,engine,ai): type exile-any-number costs with EXILE_COST_ANY_NUMBER (#11352) | 30 |
| [`c86c7bf0`](https://github.com/phase-rs/phase/commit/c86c7bf0d762bf7d01ad5ced4d9d085afba12481) | fix(client): keep a P/T number through a stack split at commit (#11801) | 6 |
| [`828ca1c0`](https://github.com/phase-rs/phase/commit/828ca1c088dd2c75c61d724c0afccf3e19ee9f5a) | fix(parser,engine): bind Parapet Thrasher's "that opponent" to the damaged opponent and fire once per damaged opponent (#11786) | 20 |
| [`9afbeabd`](https://github.com/phase-rs/phase/commit/9afbeabdbb819761a01ea3b4b3267247befe4f8d) | fix(engine): Pako puts fetch counters on the cards it exiles (#11809) | 6 |
| [`0553f4cd`](https://github.com/phase-rs/phase/commit/0553f4cd29c73dc71da7b52262feca44b7232029) | feat(engine): support Retether and exclude co-entering Aura hosts (#11796) | 54 |
| [`090b6684`](https://github.com/phase-rs/phase/commit/090b66843aa09fe34a9ca950a73237cc782cdeac) | Parse destination-first mass returns with their history filter; Supper for Spiders' Food rider (#11799) | 16 |
| [`8e1691bc`](https://github.com/phase-rs/phase/commit/8e1691bc09673ba0b55e202bf60667f25a644873) | Keep local Undo within the active game of a match (#11784) | 56 |
| [`a863c9ca`](https://github.com/phase-rs/phase/commit/a863c9ca2b434a43df6efec0dfe6d340db26159e) | Fix cast-origin parsing for Wash Away (#11767) | 29 |
| [`f6f0a583`](https://github.com/phase-rs/phase/commit/f6f0a5838e712da92027a0019e42523e9431560b) | fix(parser): keep "any target that isn't a <Subtype>" (Wrathful Red Dragon, Wrathful Raptors) (#11807) | 8 |
| [`ced5e3c5`](https://github.com/phase-rs/phase/commit/ced5e3c5f98a57f0ba8fde6fad405fd00404d6d3) | feat(engine): engine-owned pass destinations, standing Auto-pass and bound pass admission (#11810) | 55 |
| [`f7f80643`](https://github.com/phase-rs/phase/commit/f7f80643822ea237355b0343990cc48c7043f7bc) | fix(parser): keep a free cast's "if that spell's mana value is N or less" on the cast (Breaching Dragonstorm) (#11779) | 14 |
| [`4aafdda3`](https://github.com/phase-rs/phase/commit/4aafdda3b33db2d34685cfcd9cb644b54f57f8d2) | chore: refresh metagame feeds (#11735) | 5 |
| [`064a5208`](https://github.com/phase-rs/phase/commit/064a52081793ded906278ee51ffecb4c02e35818) | release: v0.141.0 | 7 |

## Cambios observables relevantes y decisión pendiente

| Cambio upstream | Evidencia directa y diferencia en Mesa | Tratamiento pendiente |
|---|---|---|
| Prioridad y autopaso (#11810) | `client/src/components/board/ActionButton.tsx`, `viewmodel/passAdmission.ts`, `game/dispatch.ts`, `game/controllers/gameLoopController.ts`. Phase presenta el destino publicado por el motor; `pass_destination: null` retira el pase, `undefined` admite compatibilidad anterior, y el pase ligado a una interacción no debe reproducirse frente a una ventana posterior. Añade modo persistente `AutoPass` e interrupción por asiento. Mesa usa una proyección con etiqueta genérica y modos propios `Standard`/`SkipLowUseWindows`; su cola emite `PassPriority` por la interfaz actual. | Adaptar el transporte de interacción y la admisión vinculada antes de activar el nuevo contrato; respetar null/ausente y los límites de autoridad. No es suficiente añadir la etiqueta o el enum. Probar pases manuales y automáticos, cambios de ventana y aislamiento entre asientos con WASM 0.141.0. |
| Elección de habilidades (#11800) | `AbilityChoiceRing.tsx` dibuja un contorno cian no interactivo mientras el selector sigue pendiente, incluso en peek; cubre representantes agrupados y anexos. `PermanentCard`, `PlayerHand`, cajón móvil y zonas lo usan. Mesa marca selección en `CardView` y muestra acciones propias en mano y panel, pero eso no demuestra equivalencia con el estado de selector de Phase. | Definir estado de selector y su cierre/peek de forma explícita; destacar la fuente exacta o representante y probar selección, anexo, agrupación, cancelación y cambio de partida. |
| Recuperación y undo (#11782, #11784) | El cliente upstream cerca generaciones, vincula mutaciones a instalación/posición y recupera una partida perdida desde un guardado fiable; Undo queda dentro de la partida activa de un match. Mesa tiene cola, revisiones y errores en `session.svelte.ts`, pero no se ha demostrado el mismo contrato de recuperación o de partida/match. | Comparar capacidades realmente ofrecidas, no copiar mecánicamente el store. Si se implementan recuperación o undo, probar la exclusión de respuestas tardías, restauraciones fallidas y límites de partida. |
| Animación de fases y P/T (#11789, #11801) | `eventNormalizer.ts` evita la espera fija por cambios de fase invisibles. `powerToughnessChanged.ts` conserva el número visible al dividir una pila durante el commit. | Revisar si Mesa tiene transiciones equivalentes antes de decidir qué portar; no inventar eventos ni presentar una transición ausente como equivalente. |
| Coste de exiliar cualquier número (#11352) | El parser/motor introduce `EXILE_COST_ANY_NUMBER`; `client/src/viewmodel/costLabel.ts` presenta el coste tipado. | Verificar DTO y opciones publicadas en el puente, luego etiqueta y selección/cancelación en Svelte con el motor nuevo. |
| Draft/Sealed foil (#11777) | Tratamiento atraviesa pack, persistencia y juego; afecta adaptadores, imágenes y vista de draft. | Mesa no demuestra aquí una experiencia Draft/Sealed equivalente. No confundir ausencia de esa función con compatibilidad probada. |
| Cambios de reglas restantes | Kicker; cleanup/prioridad excepcional; forecast IA; costes de exilio; referente de daño; contadores de Pako; Auras al entrar; retornos masivos; origen del lanzamiento; exclusiones de objetivo; lanzamiento gratuito condicionado. | Importar árboles y corpus correspondientes sin editar upstream; ejecutar las regresiones originales seleccionadas y las pruebas del puente y escenarios. |

## Inventario inicial de deuda — no es inventario exhaustivo

- `tests/e2e/arena-hand-sheet.spec.ts`: depende de `.hand-trigger`, `.hand-sheet`, `.sheet-play` y `.sheet-detail`, ausentes de la mano actual; sus primeros cinco casos fallaron localmente. Contiene garantías adicionales de despacho único, pago, cancelación, rechazo y privacidad: migrarlas a la experiencia real sin borrar esos contratos ni resucitar la hoja.
- `src/lib/game/handSheetActions.ts` conserva nombre histórico, pero **se usa** en `Hand.svelte` para proyectar acciones; no se puede eliminar por nombre. Evaluar su simplificación junto con los controles de `DecisionPanel.svelte`, sin perder alternativas y habilidades.
- `session.svelte.ts` lee claves históricas `mesa:autoPass` y `mesa:stops` para migrar preferencias existentes. Su necesidad debe decidirse explícitamente; no confundirse con la política de prioridad del nuevo motor.
- `tests/e2e/arena-viewport-matrix.spec.ts`, `arena-quality-gate.spec.ts` y `visibility.spec.ts` aún mencionan selectores antiguos en ramas o comentarios. No implica por sí solo que sus pruebas fallen; revisar cada referencia en lugar de hacer sustituciones ciegas.
- `tests/e2e/hand-overflow-evidence.spec.ts` ya se migró a mano en línea en `dbba822`; 6/6 pasaron localmente. `arena-touch-play.spec.ts` comprueba acciones desde la mano real, pero no sustituye automáticamente todos los contratos de la suite histórica.
- `tests/campaign/campaign.spec.ts` conserva tres campañas; su configuración está separada del Playwright fragmentado. Sus resultados existentes corresponden al pin anterior, no a UP-144.

## Resultado de compilación del pin 0.141.0

El run [Mesa CI 47563352444](https://github.com/vanTheodore/mtg/actions/runs/47563352444) del commit `91f38c8` verificó los árboles vendorizados y ejecutó los builds desde fuente. **Los cuatro builds Rust fallaron**, antes de compilar el puente: WASM de producción, WASM E2E, generador de escenarios y binarios nativos. Las anotaciones indican `E0080` en `crates/phase-ast/src/types/ability.rs:14839` y `crates/phase-ast/src/types/statics.rs:954`.

Ambos archivos son copias literales del destino y contienen comprobaciones constantes que fallan cuando `CARGO_PKG_VERSION_MINOR > 140`; el mismo commit de Phase declara `0.141.0`. Por tanto, cambiar de compilador no corrige estas comprobaciones. No se han eliminado las guardas ni falsificado la versión del paquete; hacerlo ocultaría la incompatibilidad del release y no sería una compilación fiel del pin. Se ha instalado un compilador nightly local mediante paquetes npm; el proveedor local de crates vía GitHub quedó incompleto, de modo que el resultado Rust verificable disponible es el de CI.

La aplicación contiene una **adaptación parcial no certificada**: reconoce y persiste por asiento `AutoPass`, muestra el destino publicado por Phase cuando existe, deshabilita el pase retirado explícitamente, vincula pases manuales a la revisión visualizada y envía la oferta `pass_submission` a una ruta del puente que la coteja y entrega a `submit_interaction_with_rejection`. Hay pruebas unitarias para retiro, destino, persistencia y pase obsoleto, y una prueba E2E de la oferta vinculada preparada para el nuevo WASM. **El puente modificado y la prueba E2E no han podido compilarse ni ejecutarse contra el pin por el fallo anterior**; no se certifica la adaptación completa, recuperación del motor o equivalencia de prioridad.

## Bloqueantes antes de declarar UP-144 completado

1. Sincronizar literalmente los cinco árboles declarados en `PHASE-UPSTREAM-PIN.json`, versiones, espejo de tipos, bindings generados, fixtures y pruebas retenidas; revisar el delta del corpus sin eliminar las regresiones existentes.
2. Adaptar puente y comportamiento de prioridad; verificar que el WASM de producción, el WASM E2E y los escenarios se reconstruyen del nuevo pin. La compilación del nuevo pin y la regeneración de artefactos aún deben verificarse; los binarios antiguos no sirven como evidencia.
3. Migrar y ejecutar las pruebas históricas, los gates de CI y las tres campañas contra el nuevo pin, sin desactivar garantías. El CI del HEAD `dbba822` estaba en curso cuando se hizo esta auditoría.
4. Ejecutar el cliente original actualizado y obtener capturas con procedencia, tema y estado verificados; actualizar el índice existente. Las capturas actuales originales corresponden a `48da1400`, sin ilustraciones remotas y sin demostrar equivalencia de estado.
5. Terminar la revisión de interacción y visual, inventario y justificación de diferencias. Este documento no afirma que el intervalo o la UX estén auditados exhaustivamente.

## UP-144.1 · predecesor provisional

El diff exacto `4aafdda3..064a5208` consta de un único commit y siete archivos, todos cambios de versión `0.140.0` → `0.141.0` en Cargo workspace/locks, cliente y Tauri; no altera fuentes del motor ni del cliente. Los 19 commits funcionales anteriores permanecen presentes en el predecesor. El árbol Git del predecesor es `57741fb4794f5f6da189f866ef32c4cd6f784ddf`, y su tarball codeload SHA-256 es `2b431b38e944a76d02bd2b959aa417d5813aeab0863df467f22b1cec36b4d975`. Se conservaron las fuentes íntegras y sus tripwires y se declara su versión real `0.140.0`; no es la release 0.141.0. La identidad de caché incluye el commit. La compilación y las campañas deben referirse a este pin, no al release fallido.

## UP-144.2 · corrección oficial posterior al release

La investigación de la actualización se retomó consultando la API de Phase. [`f55f6277211ea556b359d83d97b883ad557bbc71`](https://github.com/phase-rs/phase/commit/f55f6277211ea556b359d83d97b883ad557bbc71) es **hijo directo** de `064a52081793ded906278ee51ffecb4c02e35818` (comparación API: uno por delante y cero por detrás), árbol `2d8a8e103edc6a0ff6f4c1a584449438e323e8e0`. El commit oficial se titula “fix(serde): remove the v0.140 legacy wire shims whose tripwires break the v0.141 build (#11831)”. Elimina los shims obsoletos que disparaban las guardas e incluye la migración de fixtures y pruebas upstream. **No es el commit del release solicitado** y modifica la compatibilidad de deserialización; no basta con sustituir dos archivos ni presentarlo como el release.

El tarball íntegro `https://codeload.github.com/phase-rs/phase/tar.gz/f55f6277211ea556b359d83d97b883ad557bbc71` descargado por separado tiene SHA-256 `1568a5c478c3d82172314d891a10aad580de54e168b4ccfbe8adfc5af7d53317`. La API confirma 27 archivos afectados, entre ellos los dos archivos AST y fixtures comprimidos upstream. Este sucesor es un candidato íntegro a evaluar, no una compilación demostrada: todavía hay que sincronizar sus árboles y fixtures sin editar Phase, compilar todos los artefactos, revisar la migración de partidas guardadas/DTO y ejecutar las regresiones de puente, campañas y oráculo visual con procedencia propia. Hasta entonces el pin efectivo sigue siendo `4aafdda3` / 0.140.0; las capturas de ese pin no prueban el sucesor. El release exacto `064a5208` sigue bloqueado tal como se documentó arriba.
