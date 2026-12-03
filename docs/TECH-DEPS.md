# TECH-DEPS 1.0 · modernización de dependencias

> Misión independiente sobre el `main` certificado de UX-COMBAT-DECLARATION 1.2.
> No toca reglas, no toca Phase, no rediseña superficies: actualiza herramientas y
> demuestra que **todas** las garantías certificadas siguen en pie.

## 1 · Preflight

| Comprobación | Resultado |
| --- | --- |
| `main` de partida | `0e4f589` (merge de #96 sobre #95 `73d2753`) |
| Árbol de trabajo | limpio antes y después de cada checkpoint |
| CI de `main` | run `46969490102` → 15/15 `success` (docs-only #96) y `46957436458` → 15/15 (código de 1.2) |
| Windows smoke | run `46962755889` (`73d2753`) con descarga y verificación del WASM |
| Phase | 0.139.0 desde UP-141 (`3a8a5db3`, tras `a6c30f16` de UP-140), pin verificado por `bun scripts/verify-engine.ts` (procedencia 5/5); TECH-DEPS 1.0 se certificó sobre 0.138.0 |

## 2 · Versiones verificadas contra el registro (2026-12-02)

Cada versión se consultó en `registry.npmjs.org` (y los *releases* de Bun en
`api.github.com`) **antes** de instalar; no se copió ninguna cifra de memoria.

| Paquete | Antes | Objetivo de la misión | Publicado (consultado) | Decisión |
| --- | --- | --- | --- | --- |
| Bun (runtime) | 1.4.4 | 1.4.5 | `bun-v1.4.5`, 2026-11-19, estable | **1.4.5** |
| `@types/bun` | 1.4.4 | compatible real | 1.4.5 (2026-11-20) | **1.4.5** |
| `@sveltejs/kit` | 3.1.1 | 3.4.1 | 3.4.1 (2026-11-25) | **3.4.1** |
| `svelte` | 5.57.3 | 5.59.2 | 5.59.2 (2026-11-25) · **5.60.0 (2026-12-02T15:44Z)** | **5.59.2** (ver §2.1) |
| `vite` | 8.3.5 | 8.4.1 | 8.4.1 | **8.4.1** |
| `@playwright/test` | 1.64.1 | 1.65.2 | 1.65.2 (2026-12-01) | **1.65.2** |
| `@sveltejs/vite-plugin-svelte` | 7.3.1 | 7.3.2 | 7.3.2 | **7.3.2** |
| `svelte-check` | 4.7.8 | 4.7.9 | 4.7.9 (2026-11-30) | **4.7.9** |
| `@axe-core/playwright` | 4.14.0 | 4.14.1 | 4.14.1 | **4.14.1** |
| `@sveltejs/adapter-static` | 4.0.1 | conservar si es la última | 4.0.1 = `latest` | **4.0.1** |
| `typescript` | 6.0.3 | investigar 7 | 7.0.2 (2026-07-08) | **6.0.3** (ver §3) |

Todas las versiones quedan **exactas** en `package.json`; `bun.lock` se regeneró y
`bun install --frozen-lockfile` lo acepta sin cambios (8 ms en caliente).

### 2.1 · Por qué `svelte` 5.59.2 y no 5.60.0

5.60.0 se publicó el **2026-12-02 a las 15:44Z**, horas después de la lista de
versiones de esta misión y el mismo día de la entrega. Se fija 5.59.2 (la última
estable con cinco días de exposición) y 5.60.0 queda registrada como candidata
inmediata para la próxima pasada de dependencias: no se mezcla un cambio de horas
con la certificación de una modernización completa.

### 2.2 · Peer dependencies y cambios transitivos

| Paquete | Declara | Compatible con lo fijado |
| --- | --- | --- |
| `@sveltejs/kit@3.4.1` | `vite ^8.0.12`, `svelte ^5.57.1`, `typescript ^6.0.0`, `@sveltejs/vite-plugin-svelte ^7.0.0` | sí (vite 8.4.1, svelte 5.59.2, TS 6.0.3) |
| `@sveltejs/vite-plugin-svelte@7.3.2` | `vite ^8`, `svelte ^5.46.4` | sí |
| `svelte-check@4.7.9` | `svelte ^4 \|\| ^5`, `typescript ^5 \|\| ^6` | sí; **no** admite TS 7 |
| `@axe-core/playwright@4.14.1` | `playwright-core >= 1.0.0` | sí (Playwright 1.65.2) |
| `@sveltejs/adapter-static@4.0.1` | `@sveltejs/kit ^3` | sí |

Transitivas que se movieron con Vite 8.4.1: `rolldown` 1.2.16 → **1.3.4**,
`@oxc-project/types` 0.156.0 → **0.160.0**, `axe-core` ~4.14.1. `bun audit`:
**0 vulnerabilidades** (89 paquetes).

## 3 · TypeScript 7: investigado y **no** adoptado

La migración se probó de verdad (`bun add -d --no-save typescript@7.0.2`) y el
propio toolchain la rechaza:

```text
failed to load config from /home/user/mtg/vite.config.ts
> typescript_compiler_api_missing
TypeScript 7.0.2 does not provide the JavaScript compiler API required by SvelteKit.
Install `typescript@^6.0.0`. To use TypeScript 7 for type checking, install it
separately as `@typescript/native`.
```

Y `svelte-check@4.7.9` declara `typescript ^5.0.0 || ^6.0.0`. TS 7 (el compilador
nativo) exigiría **mantener TS 6** y añadir `@typescript/native` como segunda
herramienta: dos compiladores, una dependencia más y ninguna cobertura nueva de
componentes Svelte. Se conserva **TypeScript 6.0.3** y se documenta el resultado,
que es exactamente el supuesto previsto por la misión.

## 4 · Herramientas nativas de Bun: qué existe y qué cubre

| Herramienta | Disponibilidad (1.4.4/1.4.5) | Cobertura real en Mesa | Decisión |
| --- | --- | --- | --- |
| `bun install` | sí | lockfile de texto reproducible | se usa (sin cambios) |
| `bun test` | sí | 952 pruebas en 122 archivos | se usa (sin cambios) |
| `bun check` | sí | **en este repo resuelve al script `check`** (`svelte-kit sync && svelte-check`), que es el único que comprueba `.svelte`; el modo nativo sólo mira TypeScript | se conserva `svelte-check`; no se sustituye |
| `bun fmt` | sí | formatea también `.svelte`; con la configuración actual **274 archivos** cambiarían (el código no sigue el ancho por defecto) | **no** se adopta como gate: sería un reescrito masivo, no una modernización |
| `bun audit` | sí | 0 vulnerabilidades en 89 paquetes, 65 ms | **adoptado** como paso de CI |
| `bun outdated` | sí | detectó las nueve actualizaciones de esta misión | usado para verificar |

No se añadió ningún linter, formateador ni dependencia redundante.

## 5 · Playwright 1.65.2 con Bun y Chromium real

- `bun --bun playwright --version` → **1.65.2**; `--list` → 438 pruebas en 37
  archivos; `--shard=1/4` → 113 pruebas. Ejecución bajo Bun intacta.
- Chromium **personalizado** (`@sparticuz/chromium` 153 vía
  `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`): lanza y completa la declaración de
  combate (`ux-combat-declaration` A–G verdes en local).
- `MESA_BROWSER=msedge|chrome` y el *channel* nativo siguen en `playwright.config.ts`
  sin cambios: Windows con navegador instalado sigue siendo la vía recomendada.
- No se sustituye Playwright por `Bun.WebView` ni se relaja ninguna prueba: los
  cuatro shards de CI siguen ejecutando la matriz completa.

## 6 · TECH-CI: qué identidad cambia y cuál se conserva

Las cuatro identidades de artefactos del motor (`wasm-prod`, `wasm-e2e`,
`native-bins`, `game-scenario-fixtures`) se derivan de `Cargo.lock`, las fuentes
Rust, el pin de Phase y los scripts de build **Rust**. Ninguna incluye
`package.json`, `bun.lock` ni la versión de Bun: **ninguna cambia** en esta misión,
así que el motor no se recompila por modernizar el frontend (comprobado en CI: los
jobs de WASM y binarios nativos van por caché).

Para que «no entra en la identidad» no sea una promesa vacía, el job de fixtures
añade un verificador: `bun scripts/verify-derived-fixtures.ts` vuelve a ejecutar el
derivador con el Bun instalado sobre una copia de los fixtures restaurados y exige
que las seis `combat-decl-*` salgan **byte a byte** idénticas. Si un salto de
runtime cambiara la transformación, el gate lo dice en el job de fixtures.

Referencias actualizadas de forma coherente: `BUN_VERSION` en los ocho workflows,
`packageManager`/`engines`, `README.md`, `docs/DEPENDENCIES.md`,
`docs/ENGINE-ARTIFACT.md`, `docs/LOCAL-ASSETS-WINDOWS.md`, `docs/TECH-CI-1.0.md`,
`docs/REMOTE-WASM-BUILD-EVALUATION.md` y `docs/performance-catalog.json`. Los
documentos de verificación fechados se conservan tal cual: son historia, no pins.

## 7 · Medición antes/después (misma máquina, tres pasadas)

| Paso | Antes (Bun 1.4.4, deps de 1.1) | Después (deps nuevas) |
| --- | --- | --- |
| `bun run check` | 18.8 s | 18.4–18.7 s |
| `bun test src/lib` | 6.3 s (952 pass) | 6.1–7.4 s (952 pass) |
| `bun run build` | 7.8 s | 5.6 s |
| `bun install --frozen-lockfile` | n/a | 8 ms (sin cambios de lock) |
| `bun audit` | — | 65 ms, 0 vulnerabilidades |

La duración de CI se compara en el run de la PR (jobs de navegador con caché de
motor: los cuatro shards no recompilan Rust).

## 8 · Certificación preservada

- `bun run check`: **0 errores**, 2 avisos preexistentes (`Hand.svelte:347`,
  `DecisionTiers.svelte:40`).
- `bun test src/lib`: **952 pass / 0 fail**.
- `bun run build`: correcto.
- E2E local con Chromium real: `ux-combat-declaration` y `ux-priority` verdes
  (42 pruebas); `ux-targeting` falla **sólo** por fixtures ausentes en local
  (`target-counter-spell`, `target-graveyard`, `target-exile`, `target-optional`,
  `target-away-real`, `target-away-own`, `target-arc-trail`), que CI genera.
- En CI: matriz completa de cuatro shards, UX-PRIORITY, UX-DECISION, axe en ocho
  viewports, WASM de producción y E2E separados, paridad nativa y fixtures
  canónicos, todo sin cambios de contrato.

## 9 · Límites

- El runtime del sandbox sigue siendo Bun 1.4.4; CI usa **1.4.5** desde
  `BUN_VERSION`. La diferencia se cubre con el verificador de derivadas y con los
  gates completos, que corren con la versión fijada.
- `svelte` 5.60.0 queda pendiente a propósito (§2.1).
- No se adopta `bun fmt` como gate (§4): reformatearía 274 archivos.
- No se despliega nada.
