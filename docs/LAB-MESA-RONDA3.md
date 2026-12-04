# Mesa · ronda 3: escenas, pila, reparto y pantallas estrechas

Continuación de [`LAB-MESA-REIMAGINADA.md`](./LAB-MESA-REIMAGINADA.md). Esta ronda no cambia
el contrato con Phase: cambia **cómo se lee la mesa** cuando la partida se pone difícil
(pila de cinco objetos, dos bloqueadoras, diez cartas en mano, una búsqueda abierta) y cuando la
pantalla no es 1920×1080.

- Ruta: `/lab` (`src/routes/lab/`). `/` sigue intacto.
- Código: `src/lib/lab/` (`LabBoard.svelte`, `CardFace.svelte`, `scenes.ts`, `lab.css`,
  `lab.svelte.ts`, `art.ts`).
- Capturas: `docs/lab-ronda3/` (`01`–`18`), 1920×1080 salvo las de móvil (`12`–`16`, 390×844) y
  las de portátil (`17`/`18`, 1280×800). Se regeneran con `node scripts/lab-shots.mjs`, que mide
  el DOM en el mismo pase que la foto y deja el informe en `docs/evidence/lab-ronda3.json`.

> Las escenas corren sobre instantáneas **construidas** con la forma del `Snapshot` de Phase
> (`scenes.ts`), no sobre el WASM: el artefacto `static/wasm/` no está en este checkout. Las
> formas del DTO son las reales; el estado es de guion. Cada escena tiene pasos nombrados por la
> ventana que representa (`Priority`, `DeclareBlockers`, `AssignCombatDamage`, `SearchChoice`…).

## Escenas

| id | Qué ventana fuerza | Pasos |
| --- | --- | --- |
| `stack-five` | pila de 4 objetos que crece a 5 y se resuelve | 4 |
| `combat-multi` | dos bloqueadoras sobre una atacante con arrollar | 4 |
| `damage-assignment` | una bloqueadora reparte 5 entre dos atacantes | 3 |
| `board-dense` | planeswalker, aura, contadores, giradas y maná abierto | 3 |
| `search-and-optional` | `SearchChoice` y luego `OptionalEffectChoice` | 2 |
| `hand-large` | diez cartas en mano sobre mesa poblada | 2 |
| `official-compare` | arte oficial frente a tratamiento propio | 3 |

## Decisiones de esta ronda

1. **La pila se lee como un abanico apoyado, no como una torre.** La carta que resuelve queda
   entera a la derecha (152 px) y las anteriores se ven por el canto, cada una 7 px más abajo y
   un 7 % más oscura. Antes el orden visual contradecía la regla: la de arriba parecía la última.
   Ahora el eje horizontal *es* el orden de resolución y «resuelve ahora» se ancla sobre esa carta.
2. **El reparto de daño se toca sobre la carta.** Cada destinatario lleva su propio `−/n/+`
   superpuesto al arte (`bottom: 30%`), y el total que Phase publica vive en una píldora abajo, con
   el contador de distribuciones legales (`1/7`). La barra ya no tapa el nombre ni el P/T.
3. **Un aura no ocupa sitio: se engancha.** `attach-stack` cuelga la miniatura del borde derecho de
   su huésped, con filo dorado y una guía fina. En `board-dense` se ven dos a la vez.
4. **Los contadores son fichas sobre el arte.** `+1/+1` verde, `−1/−1` rojo, lealtad dorada; sólo
   existen si el objeto los tiene.
5. **La búsqueda no es un panel.** La biblioteca sube como una fila de cartas sobre un velo; la
   mesa se aparta 40 px y la mano se atenúa, porque mientras eliges no vas a jugar. Al elegir, el
   velo y la fila desaparecen.
6. **La pregunta opcional se apoya abajo, no en medio.** Ya no cruza las cartas: vive en la franja
   libre bajo la mesa (y en móvil, encima del mando).
7. **La mano cede altura, no ancho.** El abanico mide 124×172 sobre una zona de 1620 px; el
   asiento propio es una esquina (retrato 62 px) para que la mano tenga suelo. Con diez cartas el
   solape se calcula para que ninguna quede fuera del tapete.
8. **El tamaño de las criaturas se mide, no se supone.** `myWidth`/`rivalWidth` salen del
   `getBoundingClientRect()` real del carril (ancho y alto), con tope de 214/198 px y suelo de
   escala 0,42: en 1280×800 las cartas caben cinco a lo ancho sin desbordar.
9. **Comparar es mirar dos mitades.** Con `compare` activo, la mitad propia y la del rival se
   dibujan con tratamientos opuestos y una leyenda de dos líneas dice cuál es cuál (`10`, `09`).

## Reproducir las capturas

```
npx vite dev --port 5173 --host 0.0.0.0     # terminal 1
node scripts/lab-shots.mjs --only movil,mano # terminal 2 (todas: sin --only)
```

Cada toma abre una escena con `window.__lab.openScene(id, paso)`, aplica el gesto del banco si la
toma lo necesita (comparar, tratamiento) y escribe la imagen junto a las medidas del DOM. El guion
falla (código 1) si una toma desborda la ventana, si la mano se sale del tapete o si dos piezas se
pisan más de un cuarto de su área: es el mismo criterio con el que se revisaron las 18 imágenes.

## Pantallas estrechas

- **Móvil (≤760 px).** Una columna: rival arriba, tu campo abajo, mano táctil de 92×128 con scroll
  y snap. La brújula desaparece (la fase es contexto, no cabecera), el banco del laboratorio se
  retira y el mando se recoge al rincón inferior derecho para no tapar la mano. Con la pila
  cargada, la pila ocupa la pantalla y la mesa se atenúa al 16 % (`12`).
- **1280×800.** Se apagan el riel de variantes y el de relleno; el banco baja de opacidad y la
  mano se estrecha a 200 px por lado. Cinco criaturas por mitad siguen cabiendo sin recortes
  (`15`, `16`).

## Lo que sigue abierto

- Los disparadores ordenables (`OrderTriggers`), planos y batallas no tienen escena: necesitan
  mazos armados o guiones `e2e-scenarios`, no otra captura de lo mismo.
- `official-compare` corre con arte de estudio: la caché oficial (`mesa:scryfall:v3`) sólo existe
  en el navegador de quien ya la descargó. El conmutador *Arte oficial / Estudio* del banco ya
  está, pero sin caché no hay nada que comparar.
- El relleno sin imagen (`veil` / `sigil` / `plate`) sigue siendo una comparación abierta.
- Nada de esto está congelado en el cliente real: `/` no se ha tocado.
