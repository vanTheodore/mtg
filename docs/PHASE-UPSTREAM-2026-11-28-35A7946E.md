# UP-136 · Sincronización acumulativa de Phase

Base de Mesa: `main@77e5cc8933355cd43de79345d4f509ec9861dced` (incluye #79). El 28 de noviembre de 2026, antes de importar, se consultó `repos/phase-rs/phase/commits/HEAD`. Se congela **`35a7946e62996dfb3d10de8a61f7bbe4bca52191`** (19:28:25 UTC, workspace **0.136.0**). No se usa una rama o un tag móvil para la certificación.

## Delta adicional, decidido antes de la copia

[Del pin anterior al release solicitado](https://github.com/phase-rs/phase/compare/c551672cd7f262579a6cdcd25db128376b1fd9c7...7876ed73b521677a0da4f239645af6f569abbc64): +31/−0, incluye v0.135.0 (`3d5ecbf3`) y v0.136.0 (`7876ed73`). [Del release al pin definitivo](https://github.com/phase-rs/phase/compare/7876ed73b521677a0da4f239645af6f569abbc64...35a7946e62996dfb3d10de8a61f7bbe4bca52191): +4/−0. Total: **35 adelante, 0 detrás**.

| Commit adicional | Decisión |
| --- | --- |
| `7f7a7412` | Importar los operandos de Assimilate en AST/parser/motor y probar el vínculo con las cartas en exilio. |
| `a370cbff` | Torneos alojados y entrega del resultado al servidor: fuera del producto y de los árboles de reglas. No importar servicios ni habilitar red. |
| `7e4c58d9` | Importar contador de tentaciones y lectura del poder del portador del Anillo, con migración del estado y regresiones originales. |
| `35a7946e` | Cliente: rótulo de disparo y ataque según fuerza. Sólo referencia para UX-MOTION; no portar efectos. Sincronizar los espejos de contrato en sus rutas habituales. |

## Procedencia reproducible

Ambos archivos se descargaron de `https://codeload.github.com/phase-rs/phase/tar.gz/<SHA>` a un directorio temporal. Además de verificar gzip y las sumas, se reconstruyó recursivamente el OID de los *trees* Git a partir de los blobs, nombres, modos y enlaces extraídos. Coincidieron con `git/commits/<SHA>.tree.sha` de GitHub. No se incorporan tarballs al repositorio.

| Pin | SHA-256 del tarball | OID del árbol raíz |
| --- | --- | --- |
| `c551672cd7f262579a6cdcd25db128376b1fd9c7` | `bc51cbd205675430fc0c5dbc72b3815a652fb8edaa556bedab44df1c3fb7abe9` (UP-134) | `f1b1956f25efd7aa9729b668d567c4a92f044979` |
| `35a7946e62996dfb3d10de8a61f7bbe4bca52191` | `605f222cd5c544f34982d5e470381c288c39b6eb193ee47e0f6c60b9c6bdcf8b` | `c32f432f9cf6348bfd9777e4f3e26e5ff229a510` |

Antes de escribir se compararon las rutas y cada SHA-256 local con el tarball **anterior**, y cada digest agregado con el manifiesto de #79. **Cero diferencias en los cinco árboles**. Se verificó otra vez la igualdad de cada archivo y de las rutas contra el tarball **nuevo** tras la copia. Ningún parche de compilación, reglas ni tests dentro de esos árboles.

| Árbol local | Archivos antes → ahora | Cambiaron | SHA-256 agregado nuevo |
| --- | ---: | ---: | --- |
| `crates/phase-engine/src` | 504 → 504 | 96 | `20475abd2c2ece05caf1101e89ce3f51d775bec75ea50b5d6efc6c9e62374e5b` |
| `crates/phase-ast/src` | 34 → 34 | 6 | `64e584d366baf26b06bebade97780d57bb5a1d26fa7523136c0ec644d25c3160` |
| `crates/phase-ast/data` | 5 → 5 | 3 | `897a4ce5bfc9e046a5faef3699d41aa0b0c6c048828f979c1a265367c68ebc3c` |
| `crates/phase-parser/src` | 404 → 404 | 35 | `3af8759ac04b432b7a884478ba2cbcd1a6a97a999b6dabeba9d04093a927da87` |
| `crates/phase-engine/data` | 3 → 3 | 0 | `86b8a76846990d24538ebbfd51cac4a9cb65953feb882b9307415d4812703bd8` |

Para repetir la verificación de llegada desde Mesa, sin confiar en el digest local solamente:

```bash
set -euo pipefail
pin=docs/PHASE-UPSTREAM-PIN.json
sha=$(jq -r .commit "$pin"); d=$(mktemp -d)
curl -fLsS "https://codeload.github.com/phase-rs/phase/tar.gz/$sha" -o "$d/phase.tgz"
echo "$(jq -r .tarballSha256 "$pin")  $d/phase.tgz" | sha256sum -c -
tar xzf "$d/phase.tgz" -C "$d"
while read -r local upstream; do diff -qr "$local" "$d/phase-$sha/$upstream"; done < <(jq -r '.trees[] | [.local,.upstream] | @tsv' "$pin")
bun run engine:verify
```

Para el pre-vuelo se aplica la misma comparación a la base #79, usando la primera fila de tarballs. En Mesa `sourceSha256` es el primer digest de árbol, **no** el SHA-256 del archivo comprimido. Los tres `Cargo.toml` upstream no cambian entre tarballs; en Mesa cambia la versión literal de cada crate y sus tres entradas en el `Cargo.lock` reducido. Ninguna dependencia de terceros nueva. `phase-ast/build.rs` no cambió. Catálogo de reglas: `mtgjson-vintage` pasa de 2026-11-25 a 2026-11-27; `oracle-subtypes.json` y `confirmed-misparses.toml` cambian; `known-tokens*.toml` no. `data/mtgjson/test_fixture.json` sigue idéntico al upstream.

### Inventario y excepciones

- **Ningún archivo fuente nuevo o eliminado** en los cinco árboles; sí cambian módulos de pago, resolución, selección, filtros, disparos, reemplazos y parser. [Historial completo](https://github.com/phase-rs/phase/compare/c551672cd7f262579a6cdcd25db128376b1fd9c7...35a7946e62996dfb3d10de8a61f7bbe4bca52191).
- `tests/integration`: 2.350 → **2.367 archivos**. Se actualizaron **60** archivos originales retenidos fuera de las raíces. Las **16 altas upstream**, todas registradas también en `integration/main.rs`, son:

  | Tema | Módulos originales nuevos |
  | --- | --- |
  | Costes y objetivos | `blight_cost_payloads`, `replicate_non_mana_costs`, `cost_mod_cast_origin_not_hand`, `shared_quality_target_choice_768` |
  | Lotes y antecedentes | `plus_token_replacement_count`, `this_way_gate_reads_named_instruction`, `look_and_exile_anaphor_bindings`, `exile_until_cleanup`, `mill_cast_from_among_them` |
  | Disparos y elecciones | `a_girl_and_her_dogs`, `reflector_mage`, `teferi_who_slows_the_sunset`, `tenuous_truce_reciprocal_attack` |
  | Los cuatro commits extra | `assimilate_operand_forms`, `borg_queen_exile_until_assimilate`, `ring_tempt_count` |

- **Una recuperación necesaria**, no una reimplementación: `cost_mod_cast_origin_not_hand` importa `create_card_copy_with_chosen_name::garth_choose`. Se recuperó el módulo original entero (SHA-256 `9fa014472f80a946187add2b617e982b5c0b38578eca4fa622722d058c4dd375`), antes podado. Quedan **356 archivos upstream no importados** en integración, frente a 357 anteriormente. Las raíces de Mesa, el `support` compartido por target y `shorten_efficacy.rs` (local, no registrado) no se sustituyen por el registro upstream.
- `tests/fixtures`: 131 → **132**. Se actualizan 21 shards de `integration_cards`, `cr733/authority_matrix.json.gz` y `who_horde_cards.json`. Se añade `cost_mod_cast_origin_atomic.json` (SHA-256 `0090f60eb69c4d9c34dfda5925e2d1af94241cd1d1b2beac2a29647321f173bc`). No se importa `legacy_saves/v0_128_0/` (tres archivos del puente upstream que Mesa no usa).
- **Espejos comprobados por contenido:** `adapter/types.ts` en las dos copias (`5644bb93…8355`), `adapter/generated/interaction/index.ts` (`ba99dc57…dc2e`); `data/formatRegistry.ts` y su espejo siguen sin cambios (`4249eae5…c9a0`). No se importan los servicios de torneos, los feeds metagame, el cliente React ni el draft. Archenemy y los casos de más de dos jugadores de las regresiones son **del motor**, no modos de Mesa.
- **`include_*!` y carga auxiliar:** se revisaron también las macros multilínea, el `build.rs` y los archivos de test. La salida `OUT_DIR/known-tokens.json` proviene del catálogo de `phase-ast/build.rs`; las rutas literales de biblioteca/datos/fixtures/espejos resuelven. El único literal ausente en `src/` es el wrapper de `resolution_face_census`: CI baja `scripts/audit-resolution-face-casting.sh` **del pin congelado** y verifica el blob Git `39bd4a9d04bcdf4ca7ea81eb71dad6c21af5e069`; no lo ejecuta. `stack_entry_declared_targets` compila `f4_user_mode1_no_offer_4p.json.gz`, presente. `rules.rs` necesita los dos enlaces temporales de UP-134 para `attractions` y `battle`. Fuera de los targets seleccionados, los tests retenidos `dandan_shared_pile_storage` y `freeform_commander_deck_rules` leen `../../../engine-wasm/src/lib.rs`, crate upstream deliberadamente ausente; **no** se declara compilada ni ejecutada la suite completa.

## Auditoría de contrato: entre ambos tarballs

| Superficie | Diferencia estructural o semántica y consecuencia para Mesa |
| --- | --- |
| `GameAction` | **142 → 142**, archivo `types/actions.rs` byte-idéntico. No hay `GameAction::Suspend`. La acción publicada desde la mano sigue siendo `ActivateAbility {source_id, ability_index, payment_mode}` (`Auto` omitible). Phase retiene la encarnación de la carta durante `ManaPayment`, determina si los recursos son admisibles, confirma o revierte, y exilia con contadores; no es lanzar un hechizo ni crear una entrada de pila por activar una habilidad. Mesa distingue el pago `Manual` publicado en la hoja y la lista, sin sintetizar otra acción ni detectar Suspend a partir de texto. |
| `WaitingFor` | **149 → 150**, sin bajas. Alta `UnlessBlightChoice { player, counters, creatures, cost, pending_effect, trigger_event, effect_description, remaining, affected_object }`. En `UnlessPayment`, Ward presenta el coste; en la continuación, `SelectCards {cards:[id]}` o `PayUnlessCost {pay:false}` si se publicó. Ni el efecto `BlightChoice` ordinario ni una cancelación de lanzamiento equivalen a este rechazo. Se reutiliza el panel de una elección y se monta en su rama real (no debajo de `TopOrBottomChoice`). **111/150** especialistas; los demás conservan la lista legal. |
| Otro payload de `WaitingFor` | `ChooseTokenHost` gana `chosen_hosts: Vec<Option<TargetRef>>` (vacío omitido). Es el prefijo ya procesado, **no** nuevos candidatos; el botón sigue vinculado a `legal_targets` del miembro actual y responde `ChooseTarget`. Ya no se supone que «entraron varias criaturas» ni que siempre es un boon. |
| `GameEvent` | **150 → 150**, `types/events.rs` byte-idéntico. Sí cambia un DTO transitivo de `AttackersDeclared`: `AttackDeclarationRecord.ordinal_this_turn` opcional, por encarnación. Se distingue declarar de entrar atacando y al jugador atacado del controlador de un planeswalker. `TokenCreationMember` y `AdditionalTokenSpec {spec,count}` agrupan frases de un mismo verbo: «más una» se aplica una vez al evento, no una vez por ficha. No reconstruir lotes ni disparos contando eventos en TS. |
| `GameState` / persistencia | Nuevo `ring_tempt_count: HashMap<PlayerId,u32>` distinto de `ring_level` (nivel acotado del emblema); Phase migra su ausencia en datos anteriores, incluso con elección de portador pendiente. `this_way_antecedent_ledger` en el frame de robo conserva el antecedente correcto al reanudar tras un reemplazo; `resolution_state_version` **16 → 17** admite 16. No es la versión del ABI de Mesa. |
| DTO de pago | `ReplicateCost` conserva la forma de maná anterior y admite `TapOne` con filtro y `PayEnergy` de cantidad fija. En la ventana de coste se lee el `AbilityCost` (p. ej. `TapCreatures.tap_display` o `PayEnergy`), no se convierte energía/giro en maná. `DeferredSpellTap.replicate_ordinal`, `PendingCast.unpaid_replicate_energy` y `blight_in_flight: Option<ObjectIncarnationRef>` distinguen reservas, confirmación y reemplazos. El espejo publica también `activation_residual?`. `Blight.count` conserva el entero fijo y admite `{type:"AnnouncedX",maximum}`: la UI dice X, **no evalúa** el máximo. `AdditionalCostOrigin::Conspire` tiene su propio nombre. |
| Maná y reducciones | `AnyNonSpellPayment` y `SpecialAction::Suspend` entran en los DTO de restricciones y en los bindings generados. Phase distingue «sólo para activar» de «cualquier pago que no sea de hechizo». Las reducciones por procedencia se fijan a la zona de anuncio, incluida mano propia frente a ajena. `legal.spell_costs`, los recursos, los índices de coste y las acciones ofrecidas proceden de Phase: Mesa no calcula descuentos, asequibilidad ni rutas de pago. |
| Identidad de objetos, objetivos y exilio | `ObjectId`, `TargetRef` y `ObjectIncarnationRef` conservan sus formas. En `TargetSelection` los picks de una pareja deben poder completarse: leer `selection.current_legal_targets`/`ChooseTarget` **en la revisión actual**, sin hacer intersecciones locales de subtipos ni suponer que cualquier segunda criatura sirve. Las referencias de Ward, del combate y de permisos en exilio están ligadas a la fuente/encarnación o al lote individual; `RememberRetention::{Replace,Accumulate}` diferencia «última» de «todas». El permiso no pasa a otra carta con igual nombre. |
| `EngineSnapshot`, legales y prioridad | En el adaptador upstream permanecen `{state, legalResult, seq}`; en Mesa permanece el sobre del protocolo **2**, con estado proyectado desde `filter_state_for_viewer`, `derived`, eventos filtrados y `legal_actions_for_viewer` (`actions`, `spell_costs`, `by_object`). `DerivedViews` cambia un match interno de alcance, no la estructura publicada. La definición de `Priority`, modos, scopes, paradas, recomendaciones y revisión esperada no cambia. No se expone el journal de coste ni todo `GameState` para presentar la nueva decisión. **Sin cambios al ABI de producción ni a la automatización de prioridad.** |

## Qué valida esta PR

- Cinco targets originales: histórico, UP-131, UP-133, UP-134 y `mesa_phase_up136`. Se mantienen los chequeos de registro previos. UP-136 selecciona los 16 módulos nuevos, `suspend_begin_to_cast`, `issue_2355_fear_of_missing_out` y `lasting_play_from_exile_permission`. De `stack_entry_declared_targets` sólo selecciona sus dos casos nuevos de destinatario e identidad. `support`, `rules` y `create_card_copy_with_chosen_name` son dependencias del target, **no suites seleccionadas**.
- `scripts/phase-source-run.ts` enumera los nombres, rechaza cada filtro sin coincidencias y ejecuta la unión exacta en libtest. Publica **registradas / seleccionadas / ejecutadas / aprobadas / fallidas / ignoradas**, también por módulo; una ignorada no cuenta como ejecutada. Contrasta cada resultado final con la selección; abortar a mitad no da verde. `phase-source-results` guarda nombres y resultados, no estimaciones por `#[test]`.
- CI construye los dos WASM y comprueba que el de producción rechaza la operación 5. Paridad y escenarios nativos identifican el pin compilado (ya no una etiqueta histórica). Regenera todos los `GameScenario`, incluido `ward-blight`: un Bolt sobre la carta impresa se resuelve hasta el disparo real de Ward. Dos pruebas Chromium eligen o rechazan el pago desde la UI y comprueban la identidad de la respuesta aceptada por el Worker.
- Los grupos dirigidos mantienen los seis casos de prioridad, el doble despacho, handoffs privados, tutorial completo (puntero y teclado), accesibilidad y partidas hasta estado terminal. La suite Chromium completa mantiene el gate de **28 contratos**. La prueba opt-in de imágenes reales de Scryfall no se activa en CI ordinaria; no es una omisión de una prueba mecánica.
- Los jobs `ux-evidence` y `ux-priority-evidence` sólo consumen artefactos de **su misma corrida**. Las siete filas de prioridad se vuelven a medir desde los tres fixtures de ese pin. Productor y comparador leen `PHASE-UPSTREAM-PIN.json`; `inputs.sha256` identifica WASM y entradas medidas. Los conteos, capturas y resultado se publican en `ux-priority-evidence`; la comparación UX-DECISION usa las dos UI con el mismo WASM nuevo. **Los números de #79 son historia, no son resultados de UP-136.**

El veredicto de cada job, los recuentos reales y los enlaces a las ejecuciones del HEAD entregado se publican en el **cuerpo de la PR Draft**. Los binarios WASM, los estados de prueba y las capturas generados son artefactos de CI, no parte del vendor. Aquí no había Cargo ni Chromium. La verificación local cubrió el pre-vuelo, la igualdad final, `engine:verify`, Bun, typecheck y el build estático.

**Límites:** no se importa el cliente, no se habilitan Archenemy, draft, IA ni multijugador, ni se rediseña la pila. Los artefactos jugables `static/data/{cards.json,card-meta.json,catalog/}` y los informes históricos de packs no se reetiquetan ni se regeneran. El catálogo actualizado en esta sincronización es el de **reglas** (`phase-ast/data`); el producto conserva sus dos packs. En ejecuciones futuras `packcheck` y `coveragepack` también escribirán el SHA del manifiesto, no el literal histórico, sin atribuir al pin resultados de ejecuciones anteriores. **ENGINE-COVERAGE sigue siendo otra misión**: parsear una carta o pasar una regresión de su mecánica no certifica el pack. La propuesta [UX-MOTION](UX-MOTION.md) es únicamente arquitectónica.
