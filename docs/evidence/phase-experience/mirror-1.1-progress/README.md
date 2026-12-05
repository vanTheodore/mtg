# PHASE MIRROR 1.1 — avances, no certificación final

Las imágenes PNG son originales de Playwright, sin recomprimir. La captura de código posterior se hizo con el árbol limpio en `5c67a9b1feff37027abdd79b50a8781f3a909d78`; este directorio se añade en un commit posterior que no cambia ese código. El Phase usado corresponde al pin `4aafdda3b33db2d34685cfcd9cb644b54f57f8d2`. Los manifiestos y SHA256SUMS permiten comprobar procedencia y archivos.

**Límites:** estas son comparaciones iniciales, no acreditan equivalencia visual ni interacción en todos los escenarios. «Antes de lanzar hacia cementerio» es la prioridad inicial, no la selección de objetivo. La captura de pila corresponde al estado publicado por la fixture. No cubren tableros densos, anexos, fichas ni peek. En el manifiesto de combate un caso inicial 320×720 falló por caída de Chromium durante ejecuciones concurrentes; las filas mostradas no son ese caso. Las siete sondas registradas incluyen inyecciones en proyección y una sustitución de frame, no una animación desactivada realmente.

Idioma español, fondo igual y conexión de arte bloqueada; las representaciones de fallback aún difieren. La coincidencia en los manifiestos es de proyección pública y relaciones de zonas, no similitud de píxeles.

| Estado | Phase | Svelte |
|---|---|---|
| Prioridad · 390x844 | ![Phase](priority-empty-390x844-phase.png) | ![Mesa](priority-empty-390x844-mesa.png) |
| Prioridad · 1440x900 | ![Phase](priority-empty-1440x900-phase.png) | ![Mesa](priority-empty-1440x900-mesa.png) |
| Atacantes · 390x844 | ![Phase](declare-attackers-390x844-phase.png) | ![Mesa](declare-attackers-390x844-mesa.png) |
| Atacantes · 1440x900 | ![Phase](declare-attackers-1440x900-phase.png) | ![Mesa](declare-attackers-1440x900-mesa.png) |
| Pila larga · 390x844 | ![Phase](priority-long-stack-390x844-phase.png) | ![Mesa](priority-long-stack-390x844-mesa.png) |
| Pila larga · 1440x900 | ![Phase](priority-long-stack-1440x900-phase.png) | ![Mesa](priority-long-stack-1440x900-mesa.png) |
| Antes de lanzar hacia cementerio · 390x844 | ![Phase](target-graveyard-390x844-phase.png) | ![Mesa](target-graveyard-390x844-mesa.png) |
| Antes de lanzar hacia cementerio · 1440x900 | ![Phase](target-graveyard-1440x900-phase.png) | ![Mesa](target-graveyard-1440x900-mesa.png) |
| Destinos de ataque · 390x844 | ![Phase](combat-planeswalker-390x844-phase.png) | ![Mesa](combat-planeswalker-390x844-mesa.png) |
| Destinos de ataque · 1440x900 | ![Phase](combat-planeswalker-1440x900-phase.png) | ![Mesa](combat-planeswalker-1440x900-mesa.png) |
| Decisión obligatoria · 390x844 | ![Phase](obligatory-decision-390x844-phase.png) | ![Mesa](obligatory-decision-390x844-mesa.png) |
| Decisión obligatoria · 1440x900 | ![Phase](obligatory-decision-1440x900-phase.png) | ![Mesa](obligatory-decision-1440x900-mesa.png) |

## Antes y después: atacante seleccionado

La captura anterior es del HEAD limpio `607d4ad` y el estado lógico es equivalente; se hizo con una configuración anterior del runner (idioma/registro), por lo que diferencias de chrome no son exclusivamente atribuibles al cambio de código.

| Pantalla | Mesa antes | Phase | Mesa después |
|---|---|---|---|
| 390x844 | ![Antes](before-declare-attackers-390x844-mesa-selected.png) | ![Phase](declare-attackers-390x844-phase-selected.png) | ![Después](declare-attackers-390x844-mesa-selected.png) |
| 1440x900 | ![Antes](before-declare-attackers-1440x900-mesa-selected.png) | ![Phase](declare-attackers-1440x900-phase-selected.png) | ![Después](declare-attackers-1440x900-mesa-selected.png) |
