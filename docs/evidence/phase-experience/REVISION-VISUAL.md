# Revisión visual: Phase y Mesa Svelte

Este índice está preparado para abrir las imágenes directamente en GitHub. **No son comparaciones de estados equivalentes**: permiten juzgar la dirección visual, no certificar reglas ni paridad funcional. Phase upstream permanece intacto.

## UP-144.1: comparación pendiente

El pin provisional actual es `4aafdda3b33db2d34685cfcd9cb644b54f57f8d2` (Phase 0.140.0). El flujo de captura original compila ahora ese checkout intacto y verifica su identidad frente al pin de Mesa; los resultados aún no sustituyen al oráculo diferencial solicitado. El fixture importado procede de un motor anterior y necesita revalidación: sin cotejo de estados, ofertas, acciones y transiciones no debe tratarse como equivalente. Las campañas CI de tres partidas se ejecutan por separado contra el WASM de producción verificado del pin real. Sus resultados y los gates deben consultarse en sus ejecuciones, no deducirse de este índice.

## Phase original recuperado

Cliente Phase auténtico en el commit `48da1400ea8227b9412c7802c510a741d216e0f7`, capturado en Chromium tras importar un estado sintético mediante su propia interfaz. La base de cartas era mínima y no había ilustraciones remotas. No se ha demostrado que la partida restaurada corresponda a las escenas de Mesa. [Manifiesto y procedencia](original-reference/manifest.json).

| 1920 × 1080 | 1024 × 768 | 390 × 844 |
|---|---|---|
| [Abrir Phase](original-reference/phase-1920x1080.png) | [Abrir Phase](original-reference/phase-1024x768.png) | [Abrir Phase](original-reference/phase-390x844.png) |

## Mesa Svelte actual: ilustraciones reales

Chromium muestra la interfaz real y el motor Phase en funcionamiento. Las escenas **mesa poblada y combate** proceden de una partida de práctica jugada mediante la interfaz, semilla 19; **pila** y **objetivos** parten de escenarios E2E del motor (`target-counter-spell` y `target-arc-trail`) y la selección de objetivos se alcanza lanzando la carta en la interfaz. Las capturas son estados distintos y no sustituyen a una comparación equivalente con Phase.

Por la restricción de red del entorno, las solicitudes de Scryfall se respondieron durante la captura con imágenes reales de las impresiones enlazadas abajo; los recortes del campo se derivaron de esas imágenes. No se cambió el motor ni se modificó Phase, y la captura no demuestra disponibilidad de Scryfall en vivo. Los dos temas se seleccionaron mediante **Ajustes** y se verificó el atributo de tema efectivo antes de capturar. El tablero conserva el mismo fondo en ambos temas.

### Mesa poblada y mano

| Tamaño | Oscuro | Claro |
|---|---|---|
| 1920 × 1080 | [Abrir](visual-review/mesa-poblada-mano-1920x1080-dark.jpg) | [Abrir](visual-review/mesa-poblada-mano-1920x1080-light.jpg) |
| 1440 × 900 | [Abrir](visual-review/mesa-poblada-mano-1440x900-dark.jpg) | [Abrir](visual-review/mesa-poblada-mano-1440x900-light.jpg) |
| 390 × 844 | [Abrir](visual-review/mesa-poblada-mano-390x844-dark.jpg) | [Abrir](visual-review/mesa-poblada-mano-390x844-light.jpg) |

### Declaración de atacantes

| Tamaño | Oscuro | Claro |
|---|---|---|
| 1920 × 1080 | [Abrir](visual-review/combate-1920x1080-dark.jpg) | [Abrir](visual-review/combate-1920x1080-light.jpg) |
| 1440 × 900 | [Abrir](visual-review/combate-1440x900-dark.jpg) | [Abrir](visual-review/combate-1440x900-light.jpg) |
| 390 × 844 | [Abrir](visual-review/combate-390x844-dark.jpg) | [Abrir](visual-review/combate-390x844-light.jpg) |

### Pila con dos hechizos y respuesta

| Tamaño | Oscuro | Claro |
|---|---|---|
| 1920 × 1080 | [Abrir](visual-review/pila-1920x1080-dark.jpg) | [Abrir](visual-review/pila-1920x1080-light.jpg) |
| 1440 × 900 | [Abrir](visual-review/pila-1440x900-dark.jpg) | [Abrir](visual-review/pila-1440x900-light.jpg) |
| 390 × 844 | [Abrir](visual-review/pila-390x844-dark.jpg) | [Abrir](visual-review/pila-390x844-light.jpg) |

### Selección de objetivos de Arc Trail

| Tamaño | Oscuro | Claro |
|---|---|---|
| 1920 × 1080 | [Abrir](visual-review/seleccion-objetivos-1920x1080-dark.jpg) | [Abrir](visual-review/seleccion-objetivos-1920x1080-light.jpg) |
| 1440 × 900 | [Abrir](visual-review/seleccion-objetivos-1440x900-dark.jpg) | [Abrir](visual-review/seleccion-objetivos-1440x900-light.jpg) |
| 390 × 844 | [Abrir](visual-review/seleccion-objetivos-390x844-dark.jpg) | [Abrir](visual-review/seleccion-objetivos-390x844-light.jpg) |

## Capturas Svelte anteriores sin ilustraciones

Laboratorio anterior, con fixture sintético de bloqueo y sin acceso a arte. Los nombres de tema de estas capturas antiguas indican lo solicitado, **no una verificación del tema efectivo**.

| Tamaño | Mesa anterior | Mesa posterior |
|---|---|---|
| 1920 × 1080 | [Inicio](captures/before-1920x1080-dark-initial.jpg) | [Inicio](captures/after-1920x1080-dark-initial.jpg) · [Bloqueo elegido](captures/after-1920x1080-dark-draft.jpg) |
| 1024 × 768 | [Inicio](captures/before-1024x768-dark-initial.jpg) | [Inicio](captures/after-1024x768-dark-initial.jpg) · [Bloqueo elegido](captures/after-1024x768-dark-draft.jpg) |
| 390 × 844 | [Inicio](captures/before-390x844-dark-initial.jpg) | [Inicio](captures/after-390x844-dark-initial.jpg) · [Bloqueo elegido](captures/after-390x844-dark-draft.jpg) |

## Procedencia de las ilustraciones

Las imágenes de cartas son de Magic: The Gathering; se utilizaron imágenes de las siguientes impresiones de Scryfall, obtenidas mediante búsqueda de imágenes y servidas localmente a Chromium para esta revisión:

- [Savannah Lions, Unlimited #39](https://scryfall.com/card/2ed/39/savannah-lions)
- [Plains, Eighth Edition #331](https://scryfall.com/card/8ed/331/plains)
- [Lightning Bolt, Revised #162](https://scryfall.com/card/3ed/162/lightning-bolt)
- [Grizzly Bears, Tenth Edition #268](https://scryfall.com/card/10e/268/grizzly-bears)
- [Arc Trail, The List](https://scryfall.com/card/plst/PCA-39/arc-trail)
- [Counterspell, Revised #54](https://scryfall.com/card/3ed/54/counterspell)
- [Spectral Sailor, The List](https://scryfall.com/card/plst/M20-76/spectral-sailor)
- [Mountain, Sixth Edition #344](https://scryfall.com/card/6ed/344/mountain) y [Island, Magic 2014 #235](https://scryfall.com/card/m14/235/island)

Estas capturas son evidencia visual del producto, no una promesa de disponibilidad de imágenes ni de equivalencia de estados. La decisión de dirección visual queda pendiente de revisión.

### Phase Mirror · comparación de estados iniciales (en construcción)

El flujo exploratorio `Phase Mirror initial observations` construye ambos motores
con el pin provisional, importa exactamente el `state` de cada fixture en el
Phase original sin modificar y abre la misma fixture en Mesa. El índice navegable
`test-results/phase-mirror/index.html` y su manifiesto están en el artefacto
`phase-mirror-initial-observations` de cada ejecución. La galería marca errores
visibles y no llama equivalente a ninguna captura cuando la perspectiva, actor,
estado proyectado u ofertas comparadas difieren. Se registra el hash de ambos
WASM; el hash por sí solo no demuestra su procedencia: la ejecución CI los
construye explícitamente desde el pin.

**Alcance:** solo proyección inicial, modo AI de Phase con asiento 0, tema oscuro,
arte remoto desactivado y dos fixtures; no compara aún acciones, consecuencias,
semilla posterior a restauración, tema claro ni fidelidad visual. Cualquier fila
`initial-projection-matches` significa únicamente que los campos documentados
por el comparador coinciden, no equivalencia completa. Las capturas aún deben
examinarse visualmente. El flujo es exploratorio y su estado no sustituye los
gates de PR #103.

**Reproducción local:** seguir las etapas de compilación de
[phase-mirror.yml](../../../.github/workflows/phase-mirror.yml); se necesitan
el checkout original en `../phase`, ambos WASM recién compilados y los
GameScenario del mismo checkout de Mesa. Arrancar Vite de Phase en el puerto
4173 y Vite de Mesa en el 5173, y después ejecutar desde Mesa:

```sh
PHASE_CHECKOUT=../phase bun run phase:mirror
```

`PHASE_ORIGINAL_URL`, `MESA_MIRROR_URL`, `PHASE_CHECKOUT`,
`PHASE_MIRROR_OUTPUT` y `PHASE_MIRROR_SCENARIOS` permiten adaptar la ejecución.
El comparador exige Vite en modo desarrollo para leer las proyecciones reales
de cada sesión, sin alterar Phase; rechaza checkout ajeno al pin, actor o
perspectiva distintos y sale con error si cualquier fila falla o difiere. No
sustituye una comparación de las interacciones ni asegura que dos estados
completos sean idénticos por coincidir la proyección parcial.
