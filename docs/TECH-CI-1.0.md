# TECH-CI 1.0 — Feedback Rápido, Artefactos del Motor Direccionados por Contenido y Chromium en Paralelo

Estado: **Implementado, medido y certificado en GitHub Actions (Draft PR #82, rama `arena/2432224c-mtg`)**  
Base: `main` @ `1c4e6dcb7154a4f78a559b0b8c6248685675beac`  
Pin productivo de Phase: `0.136.0` (`35a7946e62996dfb3d10de8a61f7bbe4bca52191` — intacto; sin actualización a UP-137)

---

## 1. Resumen ejecutivo y cumplimiento de objetivos

Antes de TECH-CI 1.0, cualquier cambio de CSS, Svelte o TypeScript en un PR de Mesa pagaba el costo íntegro de recompilar Phase + el puente Rust en modo WASM de producción, modo WASM E2E, binarios nativos (`parity`, `scenarios`, `e2e_scenarios`), seis suites parciales duplicadas de regresión Rust (`target_*`) y una ejecución monolítica de 317 pruebas Playwright en un solo proceso Chromium (`workers: 1`), alcanzando **55 min 41 s de tiempo real (wall time)** y **76,6 minutos de runner** en `main` (Run `46192348587`), y hasta **63 min 04 s** en PR #81 (`UX-STACK`, Runs `46211299625` / `46212568857`) pese a tener cero cambios en Rust.

TECH-CI 1.0 introduce cuatro pilares verificables y *fail-closed*:

1. **Artefactos del motor direccionados criptográficamente por contenido (`scripts/engine-cache.ts`)**: cuatro identidades independientes (`wasm-prod`, `wasm-e2e`, `native-bins`, `game-scenario-fixtures`) con manifiestos firmados por SHA-256, validación estructural (páginas de memoria lineal WASM `>= 256`, separación estricta de `opcode 5`, cabecera ELF ejecutable y esquema JSON de `GameScenario`) y fronteras de confianza explícitas.
2. **Validación nativa desacoplada de la compilación (`scripts/build-native-bins.ts`, `scripts/parity.ts`, `scripts/scenarios.ts`)**: en cambios sin impacto en Rust, `native-integration` restaura y verifica `parity` y `scenarios` en `< 1 s`, elimina cualquier informe previo versionado en disco (`rmSync`) y **ejecuta siempre en fresco** las semillas de paridad y los escenarios explícitos en **~23 s** (total del job: **42–44 s**, frente a **13 min 06 s** en `main`).
3. **Chromium paralelizado y balanceado por duración histórica (`scripts/e2e-shard-plan.ts`, `scripts/e2e-summary.ts`)**: partición biyectiva LPT (*Longest Processing Time*) sobre `--test-list` en **4 shards × 2 workers** (8 navegadores concurrentes, 2 vCPUs por par Chromium+WASM en runners de 4 vCPUs), consolidada por un job `browser-gate` *fail-closed* que detecta shards ausentes, pruebas descubiertas no ejecutadas, ejecuciones duplicadas, *skips* no autorizados, reintentos y las 28 transiciones obligatorias de `UX-HAND`, `UX-DECISION` y `UX-PRIORITY`.
4. **Workflow independiente de diagnóstico rápido (`.github/workflows/e2e-diagnose.yml`)**: ejecución focalizada por `workflow_dispatch` o etiqueta `diagnose:*`, reutilizando artefactos certificados del motor sin compilar Rust, con modo `single` antes de `repeat`, completamente aislada de `Required CI gate`.

### Metas cuantitativas vs. resultados reales medidos en GitHub Actions

| Métrica objetivo | Meta exigida | Baseline medido (`main` `46192348587`) | Resultado medido (PR #82) | Estado |
| --- | --- | --- | --- | --- |
| Diagnóstico focalizado en caliente (`e2e-diagnose.yml`) | **< 5 min** | No existía (PR #81 `46300659022` falló gate al intentar filtrar `ci.yml`) | **49 s** total job (`25,7 s` internos setup+Playwright, Run `46312501788`) | **Cumplido (-83,7 % bajo el presupuesto)** |
| CI completo de frontend en caliente (CSS-only) | **< 20 min** | **55 min 41 s** (`3 341 s`) | **7 min 52 s** (`472 s`, Run `46318701466`) | **Cumplido (-85,87 % / 7,08× más rápido)** |
| CI completo de frontend en caliente (TS-only) | **< 20 min** | **55 min 41 s** (`3 341 s`) | **8 min 16 s** (`496 s`, Run `46317735199`) | **Cumplido (-85,15 % / 6,74× más rápido)** |
| Reducción vs. baseline comparable | **>= 50 %** | `3 341 s` wall / `76,6` job-min | **-85,9 % wall time** / **-60,1 % job-min** (`30,6` job-min) | **Cumplido (supera ampliamente >= 50 %)** |
| Recompilaciones innecesarias de Rust en cambios CSS/TS | **0** | 8 jobs compilaban Rust en cada push de UI | **0 compilaciones Rust** (`4/4` hits exactos en `wasm-prod`, `wasm-e2e`, `native-bins`, `fixtures`) | **Cumplido (0 s de `rustc`/`cargo`)** |

---

## 2. Diagnóstico cuantitativo de la línea base (`main` y PR #81)

Todos los datos de esta sección provienen de telemetría real consultada mediante la API de GitHub Actions sobre `vanTheodore/mtg`.

### 2.1 Ejecución de referencia en `main` — Run `46192348587` (`1c4e6dcb7154`)

- **Wall time total**: **55 min 41 s** (`3 341 s`).
- **Minutos totales de runner**: **76,6 job-min** repartidos en 13 jobs:
  - `static`: **41 s** (subía `static-build` de `3 164 529 B` que ningún job posterior descargaba).
  - `wasm`: **15 min 31 s** (`931 s`; compilación secuencial en un mismo runner de `wasm-prod` + `wasm-e2e` = `14 min 38 s` + `e2e_scenarios`).
  - `native-integration`: **13 min 06 s** (`786 s`; compilaba `parity` y `scenarios` antes de ejecutarlos y bloqueaba el arranque de `browser`).
  - 6 jobs `target_*` (`phase-source-regressions.yml` invocado dentro de `ci.yml` en cada PR aunque ningún archivo de `crates/` cambiara): **9 min 23 s** acumulados y **5 min 55 s** de retardo adicional antes del gate.
  - `ux-priority-evidence`: **1 min 05 s** (`65 s`).
  - `ux-evidence`: **3 min 20 s** (`200 s`).
  - `browser`: **33 min 28 s** (`2 008 s`, con `1 974 s` = `32 min 54 s` en un único worker Chromium ejecutando 317 pruebas en serie; `playwright install --with-deps chromium` tardaba ~60 s adicionales aun con caché de binarios).
  - `required-ci`: **3 s**.
- **Artefactos publicados en `46192348587`**: `109 472 936 B` totales (`ux-decision-evidence`: `56 953 937 B`, `mtg-engine-wasm-e2e`: `15 421 068 B`, `mtg-engine-wasm`: `15 350 796 B`, `ux-priority-evidence`: `9 613 997 B`, `playwright-results`: `8 917 199 B`, `static-build`: `3 164 529 B`, `e2e-scenario-fixtures`: `50 224 B`, `engine-reports`: `1 186 B`).

### 2.2 Evidencia operativa en PR #81 (`UX-STACK`, 0 cambios en Rust)

En PR #81 (rama `arena/eb90889f-mtg`, sin ningún cambio en `crates/` ni `Cargo.lock`):
- Runs `46211299625` (**63 min 04 s** wall, **80,8 job-min**) y `46212568857` (**63 min 02 s** wall, **82,3 job-min**) se solaparon en paralelo consumiendo **163,1 job-min** porque `ci.yml` carecía de `concurrency.cancel-in-progress`.
- `Swatinem/rust-cache` compartía claves entre runners con distinto conjunto de features (`default` vs. `e2e-scenarios`), provocando misses parciales o recompilaciones de `phase-engine` de >14 min.
- El intento de diagnóstico focalizado en Run `46300659022` dentro del workflow principal dejó jobs requeridos en `skipped` y rompió `Required CI gate`.

---

## 3. Arquitectura de artefactos del motor direccionados por contenido

Implementada en `scripts/engine-cache.ts` y cubierta por pruebas unitarias y herméticas en `src/lib/game/ci-engine-cache.test.ts`.

### 3.1 Dominio exacto de entradas criptográficas (`inputKey`)

Cada identidad se calcula como un digest `SHA-256` sobre un objeto JSON canónico (`SCHEMA_VERSION = "mesa-engine-artifact-v1"`) libre de límites de truncamiento de `hashFiles()` y con verificación explícita de que ningún archivo de entrada esté vacío o ausente:

| Dimensión de entrada | Qué incluye exactamente |
| --- | --- |
| **Pin y procedencia Phase** | `docs/PHASE-UPSTREAM-PIN.json` íntegro (`origin`, `commit`, `version`, `sourceSha256`, `trees`). |
| **Árboles Rust vendoreados** | Digest recursivo determinista de todos los archivos regulares en `crates/phase-ast`, `crates/phase-engine` y `crates/phase-parser` (ruta relativa normalizada POSIX + tamaño + SHA-256 del contenido). |
| **Puente Rust de Mesa** | Digest recursivo de `crates/mtg-engine-wasm` (`Cargo.toml`, `src/lib.rs`, `src/bin/*.rs`). |
| **Manifiestos y configuración Cargo** | `Cargo.toml` de workspace, `Cargo.lock` exacto, `.cargo/config.toml` y versión/canal exacto de `RUST_TOOLCHAIN` (`nightly-2025-03-02`). |
| **Plataforma y compilación** | `process.platform`, `process.arch`, triple de destino (`wasm32-unknown-unknown` vs. host `x86_64-unknown-linux-gnu`), perfil Cargo (`release` vs. `tool`), lista ordenada de `--features` y variables/flags relevantes (`CARGO_PROFILE_*`, `RUSTFLAGS`, `CARGO_ENCODED_RUSTFLAGS`). |
| **Scripts de build y post-procesado** | `scripts/engine-cache.ts`, `scripts/verify-engine.ts`, `src/lib/engine/wasm-imports.ts` y el script constructor específico (`scripts/build-engine.ts` + `scripts/verify-wasm-op5.ts` + versión de `wasm-opt`/Binaryen si aplica; `scripts/build-native-bins.ts` o `scripts/e2e-scenarios.ts`). |
| **Contratos de fixtures E2E** | Exclusivo de `game-scenario-fixtures`: `crates/mtg-engine-wasm/src/bin/e2e_scenarios.rs`, `scripts/e2e-scenarios.ts` y la lista canónica de los 15 identificadores de escenario requeridos. |

### 3.2 Las cuatro identidades separadas (medidas sobre `35a7946e` en Linux x64)

| `artifactKind` | Target / Perfil / Features | Clave corta medida (`shortKey`) | Salidas certificadas | Tamaño medido en `manifest.json` |
| --- | --- | --- | --- | --- |
| `wasm-prod` | `wasm32-unknown-unknown` · `release` · `features=[]` | `23954d8dfbda1cdb` | `mtg_engine_wasm.wasm` | `64 391 404 B` (`15 352 882 B` comprimido en Actions Artifact `mtg-engine-wasm`) |
| `wasm-e2e` | `wasm32-unknown-unknown` · `release` · `features=["e2e-scenarios"]` | `b5ac392d49618061` | `mtg_engine_wasm_e2e.wasm` | `64 623 402 B` (`15 423 180 B` comprimido en `mtg-engine-wasm-e2e`) |
| `native-bins` | `x86_64-unknown-linux-gnu` · `tool` (`opt-level=1`) · `features=["test-support"]` | `40c870e24f77058c` | `parity`, `scenarios` | `248 036 944 B` (binarios ELF ejecutables listos para correr sin `cargo`) |
| `game-scenario-fixtures` | `x86_64-unknown-linux-gnu` · `tool` · `bin=e2e_scenarios` | `ffe5e2b441e79b91` | 15 archivos `*.json` en `static/e2e-scenarios/` | `278 450 B` (`53 266 B` comprimido en `e2e-scenario-fixtures`) |

Propiedades de invalidación selectiva demostradas:
- Un cambio en CSS (`src/lib/styles/*.css`, bloques `<style>` Svelte) o TypeScript de UI/tests (`src/**`, `tests/**`, `playwright.config.ts`) mantiene **idénticas las 4 claves** (`0` recompilaciones Rust).
- Un cambio exclusivo en el generador o lista de escenarios (`scripts/e2e-scenarios.ts`) invalida **únicamente** `game-scenario-fixtures`, preservando `wasm-prod`, `wasm-e2e` y `native-bins`.
- `wasm-prod` y `wasm-e2e` jamás comparten clave ni directorio de salida (`static/wasm/` vs. `static/wasm-e2e/`).

### 3.3 Manifiesto verificable, invariantes binarios y fronteras de confianza

Cada paquete en `.cache/mesa-artifacts/<kind>/` contiene `manifest.json` + `payload/`:
1. **Integridad criptográfica**: `restore-check` recalcula la identidad del árbol actual, exige coincidencia exacta con `manifest.inputKey` y `manifest.inputs.phasePinCommit`, verifica la existencia de cada archivo listado y comprueba su tamaño y `SHA-256` byte a byte.
2. **Invariantes estructurales por tipo**:
   - **WASM (`wasm-prod` y `wasm-e2e`)**: inspección de la sección binaria `Memory` exigiendo `initialPages >= 256` (`16 MiB` mínimos para cubrir la pila de Rust en `wasm32`), más instanciación real con `buildImports` (`src/lib/engine/wasm-imports.ts`) e invocación de `mtg_request(5, ptr, len)`:
     - `wasm-prod` **debe rechazar** la operación 5 con `{"ok":false,"error":"unknown operation"}` (además de mantener `bun run engine:verify-no-e2e-op`).
     - `wasm-e2e` **debe reconocer** la operación 5 (`scenario payload: ...` ante `{}`).
     - Si alguien intercambia los binarios prod y E2E aun ajustando hashes, la verificación falla en cerrado.
   - **Binarios nativos (`native-bins`)**: comprobación de magia ELF (`\x7fELF`) y permisos de ejecución (`0o755`) al instalar en `target-native/tool/`.
   - **Fixtures (`game-scenario-fixtures`)**: validación de presencia y parseo JSON (`id`, `seed`, `state.players.length === 2`) de los 15 escenarios canónicos.
3. **Fronteras de confianza (*Trust Boundaries*)**:
   - En eventos `pull_request` / `pull_request_target` donde `head.repo.full_name != github.repository` (forks externos), `evaluateTrustContext` marca `trustedContext = false`: `pack` se niega a certificar artefactos y `restore-check --require-ci` rechaza cualquier manifiesto sin procedencia `ci: true` y `trustedContext: true`.
   - El workflow `windows-install-smoke.yml` y `scripts/install-ci-wasm.ts` siguen descargando el artefacto `mtg-engine-wasm` publicado por `Mesa CI` con su contrato intacto (verificado en verde en Runs `46306356151`, `46308645664`, `46309792490`, `46311421395`, `46312439660`).
   - Ante ausencia o corrupción: en `Mesa CI` (`--on-corrupt rebuild`) se purga el directorio corrupto y se recompila desde código fuente; en `Mesa E2E Diagnostic` (`--on-corrupt fail` y `allow_rust_rebuild=false` por defecto) falla de inmediato con diagnóstico explícito en `< 25 s`.

---

## 4. Validación nativa sin recompilación y benchmark de caché Rust

### 4.1 Desacoplamiento compilación vs. ejecución fresca

- `scripts/build-native-bins.ts` compila únicamente los ejecutables `parity` y `scenarios` bajo el perfil `[profile.tool]` (`inherits = "dev"`, `opt-level = 1`, adoptado de `phase-rs/phase` upstream).
- `scripts/parity.ts` y `scripts/scenarios.ts` aceptan `--prebuilt-bin <path>`, eliminan previamente `docs/parity-report.json` y `docs/scenarios-report.json` (`rmSync`, evitando que los informes históricos versionados en Git puedan pasar jamás como ejecuciones recientes), ejecutan los binarios en vivo, parsean su salida JSON multilínea completa y escriben `executedAt` (timestamp ISO fresco), `executionWallMs` y `binarySha256`.
- El job `native-integration` en `.github/workflows/ci.yml` verifica con `jq` que `.executedAt` exista, que las 3 semillas (`42`, `7`, `123` × `80` pasos) tengan `0` discrepancias y que todos los escenarios explícitos tengan `passed == true`.

### 4.2 Benchmark experimental de estrategias de caché Rust (Run `46308861780`)

Ejecutado en runners reales `ubuntu-latest` de GitHub Actions comparando las tres estrategias bajo idénticas entradas (`key=40c870e24f77058c`):

| Estrategia medida (Run `46308861780`) | Restauración / verificación | Compilación incremental / warm | Ejecución fresca (`parity` + `scenarios`) | Tiempo cálido total | Tamaño en caché | Requiere instalar `rustup` + toolchain en hit |
| --- | --- | --- | --- | --- | --- | --- |
| **A. `ca-final-bins` (elegida en producción)** | **`0,74 s`** (`736 ms`) | **`0,0 s`** | `27,6 s` (`27 591 ms`) | **`28,3 s`** (`48 s` job completo) | **`248,0 MB`** (`248 042 339 B`) | **No (0 s)** |
| **B. `target-native-dir` (directorio Cargo completo)** | `1,50 s` (`1 498 ms` zstd) | `0,74 s` (`744 ms` cargo check) | `22,0 s` (`22 038 ms`) | `24,3 s` + **~12 s** setup Rust + `5,1 s` save | **`1 452,1 MB` bruto** (`399,4 MB` zstd) | **Sí (~1,5 GB descarga toolchain)** |
| **C. `sccache` (`CARGO_INCREMENTAL=0`, clean target)** | `0,4 s` | **`625,2 s` (`10 min 25 s`)** (`70 hits`, `3 misses`, `30` no cacheables) | `27,1 s` (`27 122 ms`) | **`652,4 s` (`10 min 52 s`)** | **`442,9 MB`** (`442 864 265 B`) | **Sí** |

**Conclusiones de ingeniería basadas en evidencia**:
1. **`sccache` fue descartado**: aunque registró un 96 % de aciertos en librerías intermedias (`70 hits`), en Rust `sccache` no cachea crates binarios (`bin`), proc-macros (`serde_derive`) ni el enlazado final de `phase-engine`, dejando un rebuild cálido de **10 min 25 s** y **442,9 MB** de caché. Apilar `sccache` sobre caché de artefactos añadiría complejidad y almacenamiento sin beneficio.
2. **`ca-final-bins` supera a `target-native-dir`**: ocupa **5,8× menos espacio en disco** (`248 MB` vs. `1,45 GB`), elimina por completo la descarga de `dtolnay/rust-toolchain` cuando hay hit exacto y reduce el job `native-integration` en producción de **786 s (13 min 06 s)** a **28–44 s (-94,4 % a -96,4 %)**.
3. **Uso acotado de `Swatinem/rust-cache@v2`**: se conserva exclusivamente dentro de la rama `cache-hit != 'true'` (cuando realmente cambian fuentes Rust), con `prefix-key` segregado por job (`v2-wasm-prod`, `v2-wasm-e2e`, `v2-scenario-fixtures`, `v2-native-bins`) y `cache-on-failure: true`, evitando la contaminación cruzada de features observada en PR #81.

---

## 5. Chromium en paralelo: aislamiento, benchmarks y puerta global *fail-closed*

### 5.1 Auditoría de aislamiento y paralelismo seguro de specs

Se auditaron los 26 archivos `tests/e2e/*.spec.ts` (**334 pruebas descubiertas** excluyendo los 2 specs de evidencia dedicada que corren en sus propios jobs paralelos):

- **Aislamiento garantizado por prueba**:
  - Playwright crea un `BrowserContext` limpio por cada `test(...)`, aislando `IndexedDB`, `localStorage`, cookies, `DedicatedWorkerGlobalScope` (instancia WASM de Phase) y rutas interceptadas (`page.route`).
  - `playwright.config.ts` parametriza `MESA_E2E_PORT` (default `5173`) y `MESA_E2E_WORKERS`.
  - `vite.config.ts` amplía `server.watch.ignored` (`test-results/**`, `playwright-report/**`, `evidence/**`, `.cache/**`, `target*/**`, `docs/*-report.json`) para que la escritura concurrente de trazas o reportes jamás dispare un reload HMR del servidor Vite compartido por los workers del shard.
  - Nota verificada sobre servidor E2E: `vite preview` sobre el build estático emite referencias a `engine.worker.*.ts` no resolubles directamente sin el pipeline dev de Vite; por ello cada shard levanta su propio `bun run dev` aislado con `watch.ignored` endurecido.
- **Specs serializados deliberadamente**:
  - `ux-decision-evidence.spec.ts` y `ux-priority-evidence.spec.ts` mantienen `test.describe.configure({ mode: 'serial' })` y corren en sus propios jobs paralelos (`ux-evidence` y `ux-priority-evidence`) porque escriben artefactos deterministas en `evidence/` y miden latencias sin interferencia.
- **Specs paralelizados y desagregados**:
  - `ux-themes.spec.ts` agrupaba 187 escenas en 2 macro-tests monolíticos (~190 s cada uno) que impedían balancear carga entre workers; se dividió determinísticamente en **8 lotes por tema** (`16` tests de lotes + `1` test de contraste = `17` tests independientes con slugs únicos verificados).
  - `ux-lab.spec.ts` habilitó `test.describe.configure({ mode: 'parallel' })` dado que sus 178 pruebas operan sobre `/ux` sin estado compartido entre contextos.
- **Condición de carrera bajo carga multi-worker detectada y corregida**:
  - En `arena-hand-sheet.spec.ts:788` (`privacy-handoff`), el worker E2E retenía el pase de prioridad solo `100 ms` mientras el test hacía 4 *roundtrips* CDP secuenciales desde Node; con >=3 workers compitiendo por CPU, los 4 *roundtrips* superaban `100 ms`. Se amplió la ventana dev-only de `privacy-handoff` a `500 ms` en `src/lib/engine/engine.worker.ts` y se consolidó la lectura `inFlight` en una sola evaluación atómica dentro de la página.

### 5.2 Benchmark experimental de configuraciones Chromium en GitHub Actions

Medido sobre el conjunto real de **334 pruebas** en runners `ubuntu-latest` (4 vCPUs, 16 GB RAM):

| Configuración | Run ID | Shards × Workers | Tiempo Playwright del shard más lento (`maxWallSec`) | Tiempo total de job(s) `browser` | Job-minutos consumidos | Balance entre shards | Estabilidad observada |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Baseline (`main`)** | `46192348587` | `1 × 1` (1 proc) | **1 974,0 s** (`32 min 54 s`) | `2 008 s` (`33 min 28 s`) | `33,5 min` | — | Estable (`316/316`), cuello de botella extremo |
| **1 shard × 2 workers** | `46312530270` | `1 × 2` (2 proc) | **1 314,8 s** (`21 min 55 s`) | `1 335 s` (`22 min 15 s`) | `22,3 min` | — | **100 % estable (`333/333` pass, `0` fallos, `0` retries)** |
| **1 shard × 4 workers** | `46312530270` | `1 × 4` (4 proc) | **767,4 s** (`12 min 47 s`) | `788 s` (`13 min 08 s`) | `13,1 min` | — | Saturación de 4 vCPUs (contención entre 4 Chromium + 4 workers WASM de 64 MB + Vite) |
| **2 shards naive (`--shard`) × 3w** | `46312530270` | `2 × 3` (6 proc) | **754,5 s** (`S1: 387,8 s`, `S2: 754,5 s`) | `772 s` (`12 min 52 s`) | `19,6 min` | **`1,95×` desbalanceado** | `--shard` reparte por archivo sin pesos históricos; S2 tarda casi el doble que S1 |
| **2 shards LPT (`e2e-shard-plan`) × 3w** | `46312530270` | `2 × 3` (6 proc) | **637,8 s** (`S1: 565,3 s`, `S2: 637,8 s`) | `676 s` (`11 min 16 s`) | `21,1 min` | **`1,13×` balanceado** | **-116,7 s (~2 min menos)** en el shard crítico frente a `--shard` naive |
| **4 shards LPT × 3 workers** | `46315805534` | `4 × 3` (12 proc) | **291,9 s** (`4 min 52 s`) | `319 s` (`5 min 19 s`) | `20,2 min` | `1,19×` | Sobresuscripción de CPU en 4 vCPUs provoca caída ocasional de frames en handoff táctil (`320×800`) |
| **4 shards LPT × 2 workers (elegida)** | `46318701466` / `46317735199` | **`4 × 2` (8 proc)** | **`359 s`–`388 s`** (`~6 min`) | **`383 s`–`411 s`** (`6 min 23 s`–`6 min 51 s`) | **`22,4 min`–`22,6 min`** | **`1,009×` estimado / `1,31×` real** | **100 % estable en corridas consecutivas (`333/333` pass, `0` fallos, `0` retries) y -33 % menos job-min que baseline** |

Por qué **4 shards LPT × 2 workers** es el óptimo técnico para `ubuntu-latest` (4 vCPUs):
- Cada par `(Chromium + DedicatedWorker Phase WASM 64 MB)` dispone de **2 vCPUs dedicadas**, eliminando la inanición durante la compilación V8 Liftoff/TurboFan de WebAssembly.
- Reduce el tiempo de pared de `browser` de **33 min 28 s** a **6 min 23 s (-80,9 %)** y, al compartir servidor Vite y arranque por shard entre 2 workers, **consume menos minutos totales de runner (`22,4 job-min`) que la ejecución secuencial original (`33,5 job-min`)**.
- Además, `scripts/install-playwright-ci.ts` sondea el ejecutable Chromium cacheado antes de invocar `playwright install`, reduciendo el paso de instalación de ~60 s a **1–4 s**.

### 5.3 Consolidación global *fail-closed* (`browser-gate` / `scripts/e2e-summary.ts`)

El job `browser-gate` (`if: always()`) descarga los reportes `playwright-shard-{1..4}`, regenera la lista completa de pruebas descubiertas (`playwright test --list --reporter=json`) y aplica siete compuertas estrictas:
1. Presencia obligatoria de los `N = 4` archivos `shard-k-of-4.json` (si falta un shard -> `exit 2`).
2. Cero errores globales de Playwright en cualquier shard.
3. Cobertura biyectiva de todas las pruebas descubiertas (`missingDiscovered == 0` y `duplicateAcrossShards == 0`).
4. Cero pruebas en estado `failed`, `timedOut` o `interrupted`.
5. Cero pruebas `flaky` (un reintento que termina en verde **no** se acepta como `passed` limpio).
6. Cero *skips* inesperados (solo se permite el skip condicional explícito de `scryfall-live.spec.ts` cuando `MESA_SCRYFALL_LIVE` no está activo).
7. Ejecución y aprobación de las **28 pruebas contractuales obligatorias** de `UX-HAND`, `UX-DECISION` y `UX-PRIORITY`.

---

## 6. Workflow independiente de diagnóstico rápido (`.github/workflows/e2e-diagnose.yml`)

Diseñado específicamente para iterar sobre un bug o evidencia E2E sin ejecutar la matriz completa ni interferir jamás con `Required CI gate`:

- **Disparadores**:
  - `workflow_dispatch` con parámetros `preset` (`ward`, `ux-priority`, `ux-decision`, `ux-hand`, `tutorial`, `gameplay`, `viewport`), `specs` (rutas arbitrarias), `grep`, `mode` (`single` por defecto o `repeat`), `repeat_count`, `workers` y `allow_rust_rebuild` (`false` por defecto).
  - Etiqueta `diagnose:<preset>` en PRs del mismo repositorio (`pull_request: types: [labeled]`).
- **Aislamiento de compuertas**: vive en un workflow separado (`Mesa E2E Diagnostic`); ningún branch protection ni `Required CI gate` depende de él, y un diagnóstico verde jamás aprueba un PR.
- **Reproducción única antes de repetición masiva**: `mode=single` (`repeat_count=1`) es el valor por defecto; `mode=repeat` acota `repeat_count` a `[2..20]` para cazar intermitencias solo cuando se solicita explícitamente.
- **Reutilización instantánea sin Rust**: restaura `wasm-prod`, `wasm-e2e` y `game-scenario-fixtures` por `inputKey` y los verifica con `engine-cache.ts restore-check --require-ci --on-corrupt fail`. Si hay hit exacto, **no instala `rustup` ni ejecuta `cargo`**.
- **Informe publicado (`scripts/e2e-diagnose-summary.ts`)**: publica en `$GITHUB_STEP_SUMMARY`, en `test-results/diagnose-summary.json` y en anotación `::notice title=E2E Diagnostic` el `HEAD` probado, las identidades SHA-256 de los 3 artefactos del motor y su origen (`cache-hit` vs. `rebuilt`), lista de pruebas descubiertas vs. ejecutadas, conteos, tiempos desglosados (`setupSec`, `playwrightSec`, `totalSec`) y diagnóstico textual de fallos.
- **Medición real certificada (Run `46312501788`, `diagnose:ward`)**: **49 s** de job completo (`15,8 s` setup + `9,9 s` Playwright = **`25,7 s` internos**, `0 s` Rust, `2/2` pruebas `up136-ward.spec.ts` aprobadas).

---

## 7. Nuevo grafo de CI y control de concurrencia

### 7.1 Diagrama del grafo Antes vs. Después

```mermaid
flowchart TD
  subgraph ANTES["ANTES (main @ 1c4e6dcb — 55m 41s wall / 76,6 job-min)"]
    A_SC[scope · 17s] --> A_ST[static · 41s]
    A_SC --> A_WA["wasm (prod + e2e + fixtures en serie) · 15m 31s"]
    A_SC --> A_NA["native-integration (build + run) · 13m 06s"]
    A_SC --> A_T6["6× target_* Rust suites duplicadas · 9m 23s"]
    A_ST & A_WA & A_NA --> A_BR["browser (1 shard × 1 worker) · 33m 28s"]
    A_ST & A_WA --> A_UXD["ux-evidence · 3m 20s"]
    A_ST & A_WA --> A_UXP["ux-priority-evidence · 1m 05s"]
    A_ST & A_WA & A_NA & A_T6 & A_BR & A_UXD & A_UXP --> A_GATE[Required CI gate]
  end

  subgraph DESPUES["DESPUÉS (TECH-CI 1.0 — 7m 52s cálido / ~15m frío)"]
    B_SC[scope + verify-engine · 16s]
    B_SC --> B_ST[static · 38s]
    B_SC --> B_WP["wasm-prod (CA) · 25s cálido / ~8m frío"]
    B_SC --> B_WE["wasm-e2e (CA) · 20s cálido / ~6m30s frío"]
    B_SC --> B_FX["scenario-fixtures (CA) · 22s cálido / ~6m frío"]
    B_SC --> B_NA["native-integration (CA bins + ejecución fresca) · 44s cálido"]

    B_ST & B_WP & B_WE & B_FX --> B_B1["browser (1/4 · 2w) · 5m 27s"]
    B_ST & B_WP & B_WE & B_FX --> B_B2["browser (2/4 · 2w) · 6m 23s"]
    B_ST & B_WP & B_WE & B_FX --> B_B3["browser (3/4 · 2w) · 5m 42s"]
    B_ST & B_WP & B_WE & B_FX --> B_B4["browser (4/4 · 2w) · 4m 53s"]
    B_ST & B_WP & B_WE & B_FX --> B_UXD["ux-evidence · 3m 59s"]
    B_ST & B_WP & B_WE & B_FX --> B_UXP["ux-priority-evidence · 1m 02s"]

    B_B1 & B_B2 & B_B3 & B_B4 --> B_BG["browser-gate (consolidación 4 shards) · 21s"]
    B_SC & B_ST & B_WP & B_WE & B_FX & B_NA & B_BG & B_UXD & B_UXP --> B_GATE[Required CI gate · 3s]
  end
```

### 7.2 Optimizaciones estructurales del grafo

1. **Fan-out inmediato en 5 vías tras `scope`**: `static`, `wasm` (prod), `wasm-e2e`, `scenario-fixtures` y `native-integration` arrancan simultáneamente en `t ≈ 16 s`. Incluso en caché fría (cambio real en Phase/Rust), compilar `wasm-prod` y `wasm-e2e` en runners paralelos con `MESA_CARGO_JOBS=4` reduce la etapa de motor en frío de **15 min 31 s** a **~8 min 00 s** (medido en Run `46308645666`: `wasm-prod` `8m 00s`, `wasm-e2e` `6m 29s`).
2. **Desacoplamiento de `native-integration` respecto a `browser`**: Chromium no consume la salida de `parity`/`scenarios`, por lo que `browser (1..4)` arranca en cuanto están listos `static`, `wasm`, `wasm-e2e` y `scenario-fixtures` (`t ≈ 55 s` en caliente), mientras `native-integration` corre en paralelo y sigue siendo obligatorio en `Required CI gate`.
3. **Eliminación de trabajo probadamente duplicado**:
   - Los 6 jobs `target_*` estaban definidos con `paths: crates/**` en `.github/workflows/phase-source-regressions.yml`, que **ya se dispara automáticamente** cuando un PR toca `crates/**`, `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml` o `docs/PHASE-UPSTREAM-PIN.json`. Invocarlos además incondicionalmente desde `ci.yml` en cada cambio de CSS/TS duplicaba 6 compilaciones de `phase-engine`. Al mantener `phase-source-regressions.yml` como su propio workflow por rutas, los cambios en Rust siguen ejecutando las 6 suites dirigidas y los cambios de UI no pagan trabajo redundante.
   - Se eliminó la subida del artefacto `static-build` (`3,16 MB`) en `static`, que no tenía ningún consumidor aguas abajo (`vite build` se sigue ejecutando y verificando en `static`).
4. **Cancelación de corridas obsoletas con protección de `main`**:
   ```yaml
   concurrency:
     group: mesa-ci-${{ github.workflow }}-${{ github.event_name == 'pull_request' && format('pr-{0}', github.event.pull_request.number) || format('{0}-{1}', github.ref, github.run_id) }}
     cancel-in-progress: ${{ github.event_name == 'pull_request' }}
   ```
   Los pushes sucesivos a un PR cancelan de inmediato la corrida obsoleta anterior, mientras que cada push a `main` o `workflow_dispatch` recibe un grupo único por `run_id` con `cancel-in-progress: false` para no abortar nunca la publicación de artefactos certificados (`mtg-engine-wasm` consumido por `windows-install-smoke.yml` e instaladores locales).
5. **`Required CI gate` estricto y *fail-closed***:
   - Cuando `heavy == 'false'` (solo documentación/instaladores permitidos por `ci-change-scope.ts`), exige `scope == success`, `static == success` y el resto exactamente en `skipped`.
   - Cuando `heavy == 'true'`, exige `result == 'success'` en **los 10 jobs aguas arriba** (`scope`, `static`, `wasm`, `wasm-e2e`, `scenario-fixtures`, `native-integration`, `browser`, `browser-gate`, `ux-evidence`, `ux-priority-evidence`); cualquier `skipped`, `cancelled` o `failure` hace fallar el gate con `exit 1` (demostrado en vivo en Run `46308645666`).

---

## 8. Resultados de los 14 experimentos obligatorios

> **Garantía sobre el pin productivo**: `docs/PHASE-UPSTREAM-PIN.json` (`35a7946e62996dfb3d10de8a61f7bbe4bca52191`, v`0.136.0`) no fue modificado en ningún momento en la rama. Las pruebas de mutación de fuentes Rust, `Cargo.lock`, pin de Phase y generador de `GameScenario` se ejecutan sobre árboles temporales aislados en `src/lib/game/ci-engine-cache.test.ts` verificando explícitamente que el archivo productivo del repositorio permanezca intacto antes y después.

| # | Experimento obligatorio | Evidencia medida (GitHub Actions Run ID y/o suite automatizada) | Resultado observado | Veredicto |
| --- | --- | --- | --- | --- |
| **1** | **Caché fría** | Runs `46306356137` y `46309792507` + `ci-engine-cache.test.ts` | Miss limpio detectado en los 4 artefactos; compilación desde fuente (`wasm-prod` `8m 00s`, `wasm-e2e` `6m 29s` en paralelo), generación de `manifest.json` v1 con SHA-256 y guardado en `actions/cache@v4`. | **PASS** |
| **2** | **Caché caliente** | Runs `46317735199` y `46318701466` + `ci-engine-cache.test.ts` | `4/4` hits exactos (`23954d8dfbda1cdb`, `b5ac392d49618061`, `40c870e24f77058c`, `ffe5e2b441e79b91`); `0 s` de `cargo`; verificación SHA-256 + invariantes WASM/ELF/JSON en `< 1 s`; `Required CI gate` verde en **7m 52s**. | **PASS** |
| **3** | **Cambio solo CSS** | **Run real `46318701466`** (commit `46bf5ee`: cambios exclusivos en `src/lib/styles/app.css` y `<style>` de `HistoryPanel.svelte`) + `ci-engine-cache.test.ts` | Las 4 claves criptográficas permanecieron idénticas; `wasm` (`25 s`), `wasm-e2e` (`20 s`), `scenario-fixtures` (`22 s`), `native-integration` (`44 s` con ejecución fresca), `browser (1..4)` (`333/333` pass) y `Required CI gate` verde en **`472 s` (`7 min 52 s`)** con `0` recompilaciones Rust. | **PASS** |
| **4** | **Cambio solo TypeScript** | **Run real `46317735199`** (commit `d72030f`: cambio exclusivo en `.ts`) + `ci-engine-cache.test.ts` | Las 4 claves permanecieron idénticas; `0` recompilaciones Rust; paridad/escenarios ejecutados en fresco (`23 285 ms`); `333/333` pruebas E2E aprobadas; `Required CI gate` verde en **`496 s` (`8 min 16 s`)**. | **PASS** |
| **5** | **Cambio en fuentes Rust** | `ci-engine-cache.test.ts` (`Exp 5, 6, 7 & 8`) | Mutar un archivo `.rs` en `crates/phase-engine/src/` o `crates/mtg-engine-wasm/src/` cambia el `inputKey` de `wasm-prod`, `wasm-e2e`, `native-bins` y `game-scenario-fixtures`, forzando miss e invalidación inmediata. | **PASS** |
| **6** | **Cambio en `Cargo.lock`** | `ci-engine-cache.test.ts` (`Exp 5, 6, 7 & 8`) | Alterar una revisión/checksum en `Cargo.lock` invalida las 4 identidades criptográficas del motor sin colisión. | **PASS** |
| **7** | **Cambio de pin (`PHASE-UPSTREAM-PIN.json`)** | `ci-engine-cache.test.ts` (`Exp 5, 6, 7 & 8`, sobre copia temporal aislada sin tocar el pin productivo `35a7946e`) | Cambiar `commit` o `sourceSha256` al candidato UP-137 (`93e91574...`) invalida las 4 identidades y rechaza cualquier manifiesto compilado con el pin anterior (`phasePinCommit mismatch`). | **PASS** |
| **8** | **Cambio en generador `GameScenario`** | `ci-engine-cache.test.ts` (`Exp 5, 6, 7 & 8`) | Modificar `scripts/e2e-scenarios.ts` invalida **únicamente** `game-scenario-fixtures`, manteniendo intactas `wasm-prod`, `wasm-e2e` y `native-bins`. | **PASS** |
| **9** | **Artefacto corrupto** | `ci-engine-cache.test.ts` (`Exp 1, 2, 9, 10 & 11`) | Un solo bit volteado en el payload WASM o un `manifest.json` truncado es detectado por `restore-check`: con `--on-corrupt fail` aborta con error explícito; con `--on-corrupt rebuild` elimina el paquete corrupto y recompila limpio. | **PASS** |
| **10** | **Artefacto faltante** | **Run real `46311417294`** (`e2e-diagnose.yml` sin caché en scope de rama) + `ci-engine-cache.test.ts` | Con `allow_rust_rebuild=false`, `e2e-diagnose.yml` detectó la ausencia en **20 s** y falló en cerrado con `Missing Content-Addressed Engine Cache`; en `ci.yml`, `restore-check` devuelve `MISS` y dispara el build limpio. | **PASS** |
| **11** | **Separación prod vs. E2E WASM** | **Run real `46308645666` / `46317735199`** + `scripts/verify-wasm-op5.ts` + `ci-engine-cache.test.ts` | `wasm-prod` (`23954d8dfbda1cdb`) rechaza `opcode 5` (`unknown operation`); `wasm-e2e` (`b5ac392d49618061`) expone `opcode 5`; cruzar binarios entre directorios hace fallar `verifyWasmBinaryContract` en cerrado. | **PASS** |
| **12** | **Detección de shard faltante** | **Run real `46311421338`** (reporte de shard ausente -> `exit 2`) + `ci-e2e-parallel.test.ts` (`Exp 12`) | Si falta cualquiera de `shard-{1..4}-of-4.json` o alguna prueba descubierta no aparece en la unión de shards, `browser-gate` falla con código `2` y `Required CI gate` bloquea el PR. | **PASS** |
| **13** | **Detección de test fallido / omitido** | **Run real `46312439659`** (`failed: 1` capturado en `Chromium global gate`) + `ci-e2e-parallel.test.ts` (`Exp 12b & 13`) + `ci-e2e-summary.test.ts` | Un fallo en un test ordinario o contractual, un `flaky` (retry a verde) o un `test.skip` no autorizado hace fallar `browser-gate` (`exit 1`) y `Required CI gate`. | **PASS** |
| **14** | **Diagnóstico manual focalizado funcional** | **Run real `46312501788`** (`Mesa E2E Diagnostic`, `diagnose:ward`) + `ci-e2e-parallel.test.ts` (`Exp 14`) | Ejecutó únicamente `tests/e2e/up136-ward.spec.ts` (`2/2` pass), reutilizó `wasm-prod`, `wasm-e2e` y `fixtures` por hit exacto (`0 s` Rust), publicó `HEAD`, hashes y tiempos en **49 s** totales (< 5 min) sin tocar `Required CI gate`. | **PASS** |

---

## 9. Comparación cuantitativa Antes vs. Después

*(Todos los valores marcados como **Medido** provienen de ejecuciones reales de GitHub Actions en `vanTheodore/mtg`; la única columna estimada se etiqueta explícitamente como tal).*

| Dimensión | Antes — `main` (`46192348587`, **Medido**) | Antes — PR #81 (`46212568857`, **Medido**) | Después — Cálido CSS (`46318701466`, **Medido**) | Después — Cálido TS (`46317735199`, **Medido**) | Después — Frío tras cambio Rust (**Estimado acotado** desde partes medidas en `46308645666` + `46318701466`) | Variación Cálido vs. `main` |
| --- | --- | --- | --- | --- | --- | --- |
| **Wall time total (`Mesa CI`)** | **55 min 41 s** (`3 341 s`) | **63 min 02 s** (`3 782 s`) | **7 min 52 s** (`472 s`) | **8 min 16 s** (`496 s`) | ~**15 min 15 s** (`scope` 16s + `wasm` frío 8m00s en paralelo + `browser` 4s×2w 6m23s + `gate` 24s) | **-85,87 % (-47 min 49 s)** |
| **Minutos totales de runner (job-min)** | **76,6 min** | **82,3 min** (sin cancelar solapados: `163,1 min`) | **30,6 min** (`1 835 s`) | **31,0 min** (`1 860 s`) | ~**58 min** (incl. 4 builds Rust paralelos + 6 `phase-source-regressions`) | **-60,05 % (-46,0 job-min)** |
| **Etapa WASM + Fixtures (wall)** | **15 min 31 s** (`931 s`) | ~**15 min** | **25 s** (`wasm` 25s, `wasm-e2e` 20s, `fixtures` 22s en paralelo) | **26 s** | **8 min 00 s** (medido en `46308645666`, 3 runners en paralelo) | **-97,31 %** |
| **Validación nativa (`native-integration`)** | **13 min 06 s** (`786 s`, bloqueaba `browser`) | ~**13 min** | **44 s** (no bloquea `browser`; ejecución fresca `parity`+`scenarios`) | **42 s** (`23,3 s` ejecución fresca) | ~**9 min 30 s** (en paralelo con WASM, sin bloquear `browser`) | **-94,40 %** |
| **Etapa `browser` (Playwright wall)** | **33 min 28 s** (`2 008 s`) | **35 min+** | **6 min 23 s** (máx de 4 shards: `327s`, `383s`, `342s`, `293s`) | **6 min 51 s** (máx de 4 shards: `411s`, `355s`, `338s`, `251s`) | **6 min 23 s** | **-80,93 %** |
| **Diagnóstico E2E de 1 spec** | No disponible (<55 min imposible en gate) | Fallaba gate (`46300659022`) | **49 s** (Run `46312501788`, **Medido**) | **49 s** | ~**8 min 50 s** (solo si `allow_rust_rebuild=true` en miss) | **De 55m 41s a 49s (-98,5 %)** |
| **Bytes subidos a Actions Artifacts por corrida** | **109 472 936 B** (`104,4 MiB`) | ~`109,5 MB` | ~**97,8 MB** | **97 766 697 B** (`93,2 MiB`) | ~`97,8 MB` | **-10,69 % (-11,7 MB)** |
| **Huella en `actions/cache@v4` (4 paquetes CA)** | `rust-cache` monolítico (~1,2–2,0 GB) | Contaminado entre features | **`377,3 MB` brutos** (`64,4` + `64,6` + `248,0` + `0,28 MB`, ~`125 MB` zstd en Actions Cache sobre límite de 10 GB) | Idéntico (reutilizado sin escritura) | Se regenera solo al cambiar entradas Rust | **< 1,3 % del cupo de 10 GB de GitHub Cache** |

---

## 10. Investigación upstream (`phase-rs/phase`) y preparación para UP-137

Se auditó el repositorio upstream `https://github.com/phase-rs/phase` en el pin actual `35a7946e62996dfb3d10de8a61f7bbe4bca52191` (`0.136.0`) y en el diff completo hacia el candidato futuro **UP-137** (`93e91574f4bd03974a0e90fdeb0724beb1cb3f9b`).

### 10.1 Auditoría de artefactos upstream vs. puente de Mesa

1. **Crates publicados y binarios de release**:
   - Todos los `Cargo.toml` de `phase-rs/phase` declaran `publish = false`; no existen crates en `crates.io`.
   - Las *GitHub Releases* de upstream publican únicamente binarios nativos de servidor (`phase-server-slim-{linux,macos,windows}`), sin artefactos `wasm32-unknown-unknown`.
2. **Incompatibilidad ABI del `engine-wasm` upstream**:
   - El crate `crates/engine-wasm` de upstream depende de `wasm-bindgen`, `phase-ai`, `phase-llm` y `seat-reducer`.
   - El puente propio de Mesa (`crates/mtg-engine-wasm`) expone una ABI C minimalista sobre JSON lineal (`mtg_alloc`, `mtg_free`, `mtg_request`), sin `wasm-bindgen`, sin IA/LLM y con aislamiento estricto de vistas por asiento (`viewer`) más el `opcode 5` condicional (`#[cfg(feature = "e2e-scenarios")]`) para `GameScenario`.
   - **Conclusión**: sustituir el WASM de Mesa por un binario upstream rompería el protocolo del worker, el contrato de privacidad por asiento y las garantías de `engine:verify-no-e2e-op`. La arquitectura vendoreada + puente propio de Mesa se mantiene íntegra y ahora queda amortizada por la caché direccionada por contenido (`20–25 s` en cambios de UI).

### 10.2 Técnicas de `phase-rs/phase` adoptadas en TECH-CI 1.0

- **Perfil `[profile.tool]`** (`inherits = "dev"`, `opt-level = 1` en `Cargo.toml`): acelera sustancialmente la ejecución de binarios de validación y generación (`parity`, `scenarios`, `e2e_scenarios`) sin pagar el costo de optimización LTO de `release`.
- **Hashes criptográficos por script con verificación de archivos no vacíos**: upstream documenta en `.github/actions/cardgen-cache-key/action.yml` cuelgues y truncamientos de `hashFiles()` sobre árboles grandes; `scripts/engine-cache.ts` implementa el cálculo determinista en Bun verificando explícitamente la existencia y no vacuidad de cada entrada.
- **Guardia de páginas iniciales de memoria lineal WASM (`>= 256` páginas = `16 MiB`)**: adoptada de `scripts/build-wasm.sh` upstream dentro de `verifyWasmBinaryContract` para impedir desbordamientos silenciosos de pila (`-z stack-size=16777216`) en `wasm32`.

### 10.3 Preparación concreta para UP-137 (`93e91574f4bd03974a0e90fdeb0724beb1cb3f9b`)

*(Nota: Phase NO ha sido actualizado en este PR).*  
La comparación `35a7946e...93e91574` muestra:
- **Volumen del salto**: **34 commits** y **300 archivos** modificados en upstream.
- **`Cargo.lock` sin nuevas dependencias de `crates.io`**: el diff de dependencias externas es nulo (0 crates nuevos añadidos), lo que significa que la caché por job de `Swatinem/rust-cache` (`v2-wasm-prod`, `v2-wasm-e2e`, `v2-native-bins`, `v2-scenario-fixtures`) reutilizará el 100 % de las dependencias externas compiladas (`serde`, `syn`, `regex`, `rayon`, etc.) y solo recompilará los 4 crates del workspace (`phase-ast`, `phase-parser`, `phase-engine`, `mtg-engine-wasm`).
- **Toolchain upstream**: upstream avanzó su `rust-toolchain.toml` a `nightly-2026-11-19` (mientras Mesa fija `nightly-2025-03-02` en `.github/workflows/*.yml`). Durante UP-137 debe verificarse primero si `93e91574` compila limpio bajo `nightly-2025-03-02` o si requiere alinear `RUST_TOOLCHAIN` en un commit dedicado; dado que `RUST_TOOLCHAIN` forma parte de `computeArtifactIdentity`, cualquier cambio de toolchain invalidará automáticamente las 4 cachés sin riesgo de mezclar artefactos entre toolchains.
- **Flujo operativo esperado en el PR de UP-137**:
  1. El primer push tras actualizar `docs/PHASE-UPSTREAM-PIN.json` y `crates/phase-*` producirá un **miss limpio y simultáneo** en los 4 jobs paralelos de motor (~8 min de compilación en paralelo en vez de ~29 min secuenciales) y disparará automáticamente las 6 suites de `phase-source-regressions.yml`.
  2. Todos los commits subsiguientes del PR de UP-137 que ajusten adaptadores TypeScript (`src/lib/game/**`), traducciones `es-419`, componentes Svelte o nuevos specs Playwright reutilizarán los binarios de UP-137 en **~20–25 s** (`0` recompilaciones adicionales de Rust) y podrán iterar con `e2e-diagnose.yml` en **< 1 min**.

---

## 11. Riesgos residuales y mitigaciones

| Riesgo residual | Impacto | Mitigación implementada / seguimiento |
| --- | --- | --- |
| **Alcance por `GITHUB_REF` de `actions/cache@v4`** | Una rama nueva cuya clave aún no exista en `main` tendrá 1 miss inicial en su primer `pull_request` o si se invoca `e2e-diagnose.yml` antes de que `Mesa CI` haya corrido con ese `inputKey`. | Al fusionarse a `main`, `Mesa CI` puebla la caché en `refs/heads/main`, que GitHub Actions expone automáticamente como fallback de lectura a todas las ramas, PRs y ejecuciones `workflow_dispatch`. En `e2e-diagnose.yml` existe además `allow_rust_rebuild=true` para ramas experimentales con cambios en Rust aún no compilados. |
| **Deriva futura de duraciones de tests E2E (`docs/ci-e2e-durations.json`)** | Si se añaden decenas de pruebas pesadas nuevas sin actualizar el mapa de pesos, el desbalance entre los 4 shards podría crecer gradualmente desde `~1,15×` hacia `~1,4×`. | `e2e-shard-plan.ts` asigna un peso conservador por defecto (`8,0 s`) a cualquier test nuevo desconocido (garantizando su inclusión biyectiva) y puede regenerarse periódicamente a partir de los artefactos `playwright-shard-*.json`. |
| **Tamaño sin `strip` de `native-bins` (`248 MB` brutos, ~`75 MB` zstd)** | Aunque cabe holgadamente en el límite de 10 GB de GitHub Cache, `parity` y `scenarios` en `[profile.tool]` incluyen símbolos de depuración. | Mejora opcional futura: evaluar `strip = "debuginfo"` (conservando nombres de funciones para *backtraces* en pánicos de Rust) para bajar `native-bins` a ~40 MB brutos sin perder trazabilidad. |
| **Descarga de artefactos desde entornos con egress restringido** | Redes corporativas o sandboxes que bloquean `*.blob.core.windows.net` no pueden ejecutar `gh run download`. | Todos los jobs (`engine-cache`, `native-integration`, `browser-gate`, `ux-evidence`, `ux-priority-evidence`, `e2e-diagnose`) publican resúmenes estructurados en `$GITHUB_STEP_SUMMARY` y anotaciones JSON acotadas legibles vía `gh api .../check-runs/<id>/annotations`. |

---

## 12. Runbook operativo: uso, diagnóstico, invalidación y recuperación

### 12.1 Ejecutar un diagnóstico E2E rápido (< 5 min, típicamente ~50 s)

**Opción A — Desde GitHub UI o `gh` CLI (una vez en `main`)**:
```sh
# Reproducción única rápida de un preset (sin tocar Required CI gate):
gh workflow run e2e-diagnose.yml -f preset=ward -f mode=single

# Ejecutar specs específicos con filtro grep:
gh workflow run e2e-diagnose.yml \
  -f specs="tests/e2e/ux-priority.spec.ts tests/e2e/ux-decision.spec.ts" \
  -f grep="Resolve All" \
  -f mode=single \
  -f workers=2

# Cazar intermitencia (solo después de verificar reproducción única):
gh workflow run e2e-diagnose.yml \
  -f specs="tests/e2e/arena-hand-sheet.spec.ts" \
  -f grep="cambio de asiento" \
  -f mode=repeat \
  -f repeat_count=5
```

**Opción B — Desde un PR abierto mediante etiqueta**:
Añadir la etiqueta `diagnose:ward` (o `diagnose:ux-priority`, `diagnose:ux-decision`, `diagnose:ux-hand`, `diagnose:tutorial`, `diagnose:gameplay`, `diagnose:viewport`) al PR dispara `Mesa E2E Diagnostic` sobre el `HEAD` del PR reutilizando la caché del PR.

### 12.2 Inspeccionar identidades y verificar paquetes localmente

```sh
# Consultar las 4 identidades criptográficas actuales:
bun run engine:cache:identity

# Empaquetar y verificar localmente un artefacto ya compilado:
bun scripts/engine-cache.ts pack --kind wasm-prod --bundle-dir .cache/mesa-artifacts/wasm-prod
bun scripts/engine-cache.ts restore-check \
  --kind wasm-prod \
  --bundle-dir .cache/mesa-artifacts/wasm-prod \
  --install-to static/wasm \
  --on-corrupt fail

# Verificar el plan de partición LPT de Playwright (4 shards):
bun run test:e2e:plan -- --shards 4 --verify-playwright
```

### 12.3 Procedimiento de invalidación manual y recuperación ante incidentes

1. **Sospecha de artefacto en caché corrupto o inconsistente**:
   - No es necesario editar código Rust: se puede eliminar la entrada específica con `gh cache delete <cacheKey>` (obtenida con `bun run engine:cache:identity`) o incrementar el prefijo de versión `SCHEMA_VERSION` en `scripts/engine-cache.ts` (p. ej. `mesa-engine-artifact-v2`), lo que invalida de forma atómica e inmediata las 4 familias de artefactos en todo el repositorio sin tocar `PHASE-UPSTREAM-PIN.json`.
2. **Fallo en `Chromium global gate` por shard faltante o prueba omitida**:
   - Consultar la anotación `Chromium` del job `Chromium global gate`:
     ```sh
     gh api repos/vanTheodore/mtg/check-runs/<job_id>/annotations
     ```
   - Si `missingDiscovered > 0` o falta un archivo `shard-k-of-4.json`, revisar el shard `browser (k)` correspondiente; nunca añadir `--no-gate` en CI.
3. **Fallo en `e2e-diagnose.yml` por `Missing Content-Addressed Engine Cache`**:
   - Ocurre cuando la rama modifica entradas Rust que aún no han sido compiladas por `Mesa CI`. Esperar a que los jobs `wasm` / `wasm-e2e` / `scenario-fixtures` de `Mesa CI` terminen (~8 min) o volver a lanzar `e2e-diagnose.yml` con `allow_rust_rebuild=true`.
