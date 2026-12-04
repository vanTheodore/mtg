# UP-142 · Phase 0.140.0 (`37c8625b`)

Estado: **reconocimiento completo · importación no ejecutada · pin sin mover.**

El pin vigente sigue siendo `3a8a5db3df35ed06d8339bf37f77072c102cfa0b` (0.139.0).
Este documento deja listo el trabajo para cuando exista el toolchain; no cambia
código de motor, no cambia el manifiesto de procedencia y no fusiona nada.

## 1. Objetivo y commit exacto

| Dato | Valor |
| --- | --- |
| Repositorio | `https://github.com/phase-rs/phase` |
| Commit | `37c8625b6ef54413a9643d3a291708ad13b49fd8` |
| Versión | `0.140.0` |
| Descarga usada | `codeload.github.com/.../zip/37c8625…` (HTTP 200, 162 MB) |
| Pin actual | `3a8a5db3` · 0.139.0 |

## 2. Delta de motor frente a 0.139.0

Comparación directa `crates/engine/src` ↔ `crates/phase-engine/src`: **85
archivos** con diferencias. Los relevantes para la certificación de Mesa:

| Archivo | Líneas ± | Qué cambia |
| --- | --- | --- |
| `game/combat.rs` | 199 | Nuevo conjunto perezoso `cant_be_attacked`: una estática `CantBeAttacked` **retira planewalkers y batallas de los destinos legales de ataque** (CR 506.3 + 508.1b/c). Antes la comprobación no existía en este punto. |
| `game/combat_damage.rs` | 178 (20 hunks) | Reordenación de la cola de eventos de daño, redirección y propietario del evento superviviente; ajustes en el reparto por bloqueadoras. |
| `game/derived_views.rs` | 87 | Vistas derivadas (incluida la sugerencia de daño que Mesa pinta como «Sugerencia del motor»). |
| `game/effects/create_damage_replacement.rs` | 18 | Creación de reemplazos de daño. |
| `game/effects/change_targets.rs`, `copy_spell.rs`, `choose_card.rs` | varios | Efectos con selección de objetivo. |
| `ai_support/combat_withdrawal.rs`, `ai_support/mod.rs` | varios | Retirada de atacantes de la IA (no la usa Mesa). |
| `analysis/resource.rs`, `analysis/deck_signals/control.rs` | varios | Analítica de mazos (fuera de Mesa). |

Resto de los 85: `database/synthesis.rs`, `database/hideaway.rs`,
`casting*`, `dungeon.rs`, `boss.rs`, `coverage.rs` y otros sin superficie en el
cliente.

### 2.1 Lo que obliga a revisar la UI

- **Destinos de ataque**: `DeclareAttackers` puede devolver menos destinos
  legales que antes. `AttackTargetPicker` / el paso de declaración en Mesa
  asumen hoy un conjunto de destinos derivado del estado; hay que comprobar que
  un planeswalker con `CantBeAttacked` **no aparezca como destino** y que un
  asiento con todos sus planeswalkers protegidos siga mostrando el ataque al
  jugador.
- **Reparto de daño**: el orden de eventos cambió; la sugerencia
  (`derived.combat_damage_suggestion`) y el mínimo letal que Mesa lee deben
  seguir coincidiendo con el motor nuevo. Es el gate más importante: la hoja de
  reparto ya está certificada con 8/8 e2e y axe 0 graves en 1.2.
- **Redirección**: el propietario del evento superviviente cambia; verificarlo
  con un caso de daño redirigido (no basta el caso nominal).

## 3. Contrato de cliente

- `WaitingFor`: **152 variantes, sin cambios** entre 0.139.0 y 0.140.0.
- `PROTOCOL_VERSION`: 2 (sin cambio).
- Deltas de cliente detectados en `client/`: `attraction_deck`, `"FaceDilemma"`,
  `FaceDilemmaPlaced`, `departed_copy_order_details` y
  `keepActivationKeysLocal()` (atajos de teclado locales cuando el foco está en
  un diálogo, overlay de resolución o selector de ataque).
- Atajos globales: la contención de teclas pasa a ser explícita en tres
  superficies (`ResolutionProgressOverlay`, `AttackTargetPicker`, `DialogHost`).
  Mesa debe replicar esa contención: si un diálogo tiene el foco, las teclas de
  activación no deben disparar acciones de tablero. **Riesgo real** porque Mesa
  usa atajos globales propios.

## 4. Gates y resultado

| Gate | Estado | Motivo |
| --- | --- | --- |
| Procedencia (tarball + 5 árboles + sha256) | **no ejecutado** | Requiere regenerar los árboles vendorizados (`crates/phase-*`) desde el tarball 0.140.0. |
| Toolchain | **bloqueado** | `rust-toolchain.toml` exige nightly-2026-11-19 + `wasm32-unknown-unknown`; no hay `cargo`/`rustc` en este entorno. |
| `engine:verify` | **no ejecutado** | Depende del punto anterior. |
| Contrato `WaitingFor` | ✅ | 152/152 idénticas (verificado por censo de variantes). |
| Regresiones de daño/combate | **pendiente** | Casos escritos, no ejecutables sin motor. |
| Artefactos upstream (`phase-server-slim-*`) | **bloqueado** | Los artefactos de Actions no son descargables desde el entorno. |
| `bun test src/lib`, `bun run check`, `build` | ✅ (siguen verdes con el pin 0.139.0) | No se ha tocado el pin. |

Conclusión: **no se puede certificar 0.140.0 aquí**. Mover el pin sin
regenerar los árboles rompería la invariante del manifiesto (sha256 por árbol) y
`phase-pin-contract.test.ts` lo detectaría. El pin se queda en `3a8a5db3`.

## 5. Procedimiento preparado para ejecutar UP-142

1. Descargar el tarball del commit `37c8625b…` y verificar `tarballSha256`.
2. Reemplazar `crates/phase-engine/src`, `crates/phase-ast/src`,
   `crates/phase-ast/data`, `crates/phase-parser/src`,
   `crates/phase-engine/data` y recalcular `files` + `sha256` por árbol.
3. Actualizar versión de workspace en los tres `Cargo.toml` vendorizados y en
   `Cargo.lock` reducido a `0.140.0`.
4. Regenerar el contrato TypeScript del adaptador y verificar las 152 variantes
   de `WaitingFor` (debe dar el mismo censo).
5. `bun run engine:verify` (6/6) y `bun test src/lib` (1029+).
6. Revisión dirigida: destinos de ataque con `CantBeAttacked`, reparto de daño
   con bloqueadoras + arrollar, redirección, y contención de atajos con diálogo
   abierto.
7. Sólo entonces: manifiesto a `37c8625b…`, PR y certificación de `main`.

## 6. Riesgos declarados

- El cambio de `cant_be_attacked` **reduce** destinos legales: una UI que cachee
  destinos del estado anterior puede ofrecer un ataque ilegal.
- El reordenamiento de eventos de daño puede alterar el mínimo letal sugerido;
  Mesa lo muestra como recomendación del motor, así que la discrepancia sería
  visible.
- Los atajos globales con contención explícita son un cambio de comportamiento
  perceptible: hoy Mesa no distingue foco en diálogo.
