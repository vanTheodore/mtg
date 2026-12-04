# Mesa reimaginada · laboratorio jugable

Un rediseño de producto y de composición para **Mesa**, ejecutándose sobre el motor **Phase**
real (WASM, `static/wasm/mtg_engine_wasm.wasm`). No hay maquetas ni estados simulados: cada
captura de este documento es una partida de Phase, con sus reglas, su prioridad, su pila y su
combate.

- Ruta: `/lab` (`src/routes/lab/`), aislada del cliente real (`/` no se ha tocado).
- Código: `src/lib/lab/` (`engine.ts`, `lab.svelte.ts`, `LabBoard.svelte`, `CardFace.svelte`,
  `cards.ts`, `decks.ts`, `policy.ts`, `lab.css`).
- Capturas 1920×1080: `docs/lab-reimagined/`.
- Ronda 3 (escenas de pila, combate, reparto, mano larga y móvil): `docs/LAB-MESA-RONDA3.md` y
  `docs/lab-ronda3/`.

## Qué se ha reinterpretado

| Pieza | Mesa actual | Laboratorio |
| --- | --- | --- |
| Tablero | paneles con cabeceras y etiquetas | un tapete único: dos mitades, gozne central, sin marcos |
| Cartas | cromo con caja de texto y barra de acciones | la ilustración es la carta; nombre, tipo y P/T van sobre un degradado bajo el arte |
| Fases | barra etiquetada de 12 pasos | brújula de 12 puntos con el paso activo encendido |
| Mano | fila de cartas con barra de herramientas | abanico curvo medido sobre el ancho real; el solape crece con la mano |
| Tierras | una carta por tierra | un montón por nombre: gema, nombre y `libres/total` |
| Auras | carta suelta en el campo | miniatura enganchada al borde de su huésped |
| Combate | selección + lista de confirmación | se levantan las cartas que marchan y **un solo trazo** rodea la mesa por el margen hasta el asiento atacado |
| Decisiones | botonera bajo la mesa | control de Phase a la derecha: máximo dos acciones, y sólo las legales |
| Registro | panel lateral con cromo de sistema | crónica tipográfica que se apaga durante el combate |
| Avisos | banners del cliente | nada: la mesa ya dice lo que pasa |

Tres variantes reales (riel A/V/N, persistidas en `localStorage`), no sólo un tinte: cambian
material, luz, filo de carta y tipografía de la banda.

- **Atelier** — la pintura manda; sin aro, sombra de papel, luz cálida de taller.
- **Vitral** — luz fría de ventana, filo de plomo y brillo alto sobre las cartas.
- **Nocturno** — vitrina: el fondo casi desaparece y cada carta emite su propia luz.

## Capturas

| Archivo | Qué muestra |
| --- | --- |
| `01-mano-inicial.jpg` | mano de 7 cartas, abanico completo, mesa vacía con medallón de prioridad |
| `02-mesa-densa.jpg` | tablero denso: 5 criaturas por asiento, tierras agrupadas, mano vacía |
| `03-variante-vitral.jpg` | la misma partida en Vitral |
| `04-variante-nocturno.jpg` | la misma partida en Nocturno |
| `05-inspector.jpg` | inspector: arte a gran tamaño, texto, pips y P/T; sin panel de sistema |
| `06-combate-declaracion.jpg` | DeclareAttackers: cartas levantadas, marcas «Ataca», trazo único hacia el asiento |
| `07-combate-bloqueo.jpg` | resolución de combate con el rival a 5 vidas y la mesa repuesta |
| `08-mano-llena.jpg` | ocho criaturas por lado: las cartas se estrechan solas, nunca se salen del tapete |
| `09-movil-mano.jpg`, `10-movil-mesa.jpg` | adaptación vertical (390×844): franjas de asiento, mano al pulgar, acción única |

## Decisiones que se sostienen

1. **Las cartas son el sujeto.** Ninguna carta vive dentro de un panel; el textil de la mesa es
   el fondo de todo. El HUD es tipografía sobre el tapete, no un marco.
2. **Densidad sin maraña.** El ancho de carta se deriva del número de criaturas, y las tierras
   son montones con contador: la fila de ocho nunca desborda.
3. **Una decisión, un gesto.** En prioridad hay como mucho dos botones; el resto del espacio lo
   ocupa la mesa. Las acciones disponibles vienen siempre de `snap.legal.actions` de Phase.
4. **El combate se lee de un vistazo.** Un único trazo por margen (no una madeja de flechas),
   las cartas atacantes se levantan y el resto se atenúa.
5. **Nada de diagnósticos.** El banco de pruebas (`Avanzar mesa`, `Preparar combate`,
   `Inspeccionar`) está al margen, en tipografía mínima, y no compite con el juego.
6. **Móvil con su propia composición.** No es la vista de escritorio encogida: asientos en
   franja, mano más grande al alcance del pulgar y una sola acción primaria.

## Cómo se juega / se evalúa

```bash
bun run dev            # http://127.0.0.1:5173/lab
```

- Clic en una carta jugable de la mano (o en una tierra resaltada) para lanzarla.
- Clic derecho en cualquier carta: inspector.
- Riel A/V/N: variantes. En escritorio, `Avanzar mesa` deja jugar a los dos asientos;
  `Preparar combate` avanza hasta una declaración de ataque con al menos tres atacantes.

## Contrato respetado

`LabEngine` habla con el worker por las mismas operaciones que el cliente real
(`initialize`, `submit`, `view`) y sólo envía acciones que Phase publica como legales. La
política (`policy.ts`) no implementa reglas: elige entre acciones legales para poder observar la
mesa. `LAB_DECKS` son listas de nombres que el catálogo ya contiene; Phase baraja y valida.

---

# Ronda 2 · complejidad y tacto

La ronda 1 acertó la composición, pero la mesa todavía se comportaba como un mirador: las
ventanas complejas de Phase se veían como botones y el peor defecto estaba escondido detrás de
la palabra «autojuego». Esta ronda se ocupa de lo que se decide y de lo que se siente, sin mover
la composición.

## Lo que se corrigió (y no era cosmético)

1. **La mesa no cambiaba de lado sola.** Phase publica `legal.actions` desde la perspectiva de
   quien mira. El piloto jugaba por el rival enviando con el asiento propio, y el motor devolvía
   la vista de *ese* asiento: la mesa daba la vuelta y la partida se quedaba atascada en la mano
   inicial. Ahora el asiento que mira es fijo (`seat`), la acción se firma con la silla que
   decide y, tras jugar por el rival, se vuelve a pedir la vista propia (`actAs`). El autojuego
   lee primero la perspectiva del asiento que tiene que decidir (`perspective`).
2. **Los atacantes no se podían declarar.** `DeclareAttackers` viajaba con claves de texto
   (`"44"`) y Phase espera enteros (`u64`). El error sólo se veía como un aviso pequeño arriba.
3. **Las candidatas del combate no se encendían.** No están en `legal.by_object`: viven en
   `valid_attack_targets_by_attacker` / `valid_block_targets`. Ahora se encienden igual que un
   objetivo.
4. **Toda animación nacía vencida.** `digest` sellaba con `performance.now()` y la mesa
   comparaba con `Date.now()`: 56 años de diferencia. Las marcas de daño, entrada, vida y salida
   no se veían nunca. Ahora comparten reloj y la mesa late a 180 ms.
5. **La salida de un permanente estaba inventada.** Se dibujaba en
   `left: 40 + (id % 20) * 1.4%`. Ahora la mesa mide dónde está cada carta y la salida aparece en
   ese punto (ver `35-salida-en-su-sitio.jpg`).

## Ventanas complejas, sobre la mesa

| Situación de Phase | Cómo se resuelve en la mesa | Captura |
| --- | --- | --- |
| `SearchChoice`, `DiscardToHandSize`, revelaciones, descarte | **galería**: la zona se abre como una tira de cartas sobre el tapete; se toca la carta | `16-busqueda-biblioteca.jpg` |
| `TargetSelection` / `TriggerTargetSelection` | la mesa se atenúa, las cartas legales respiran; se toca el objetivo | `18-objetivos-encendidos.jpg` |
| `OptionalEffectChoice`, `ModeChoice`, pagos opcionales | tira de decisión con las opciones reales, dibujando la carta cuando la opción es una carta | `17-decision-sobre-la-mesa.jpg` |
| `AssignCombatDamage` / `AssignBlockerDamage` | fichas con `−`/`+` y el total que Phase publica; no se puede repartir de más | *sin captura: la partida no ha forzado la ventana* |
| Cementerio y exilio | cajón de zona: las cartas siguen siendo objetos que se pueden leer | `14-cementerio-navegable.jpg` |
| Pila | torre en la esquina con «se resuelve ahora», botón `Resolver` y marca de contrarrestado | `19-pila-en-curso.jpg` |
| Todo lo demás legal | **registro de posibilidades** plegable a la derecha, agrupado por tipo (las seis tierras iguales no son seis decisiones) | `13-mesa-viva.jpg` |

La regla de «como mucho dos acciones» se conserva en el gesto principal (derecha), pero ya no
esconde nada: lo que Phase permite en cualquier objeto está a un toque en el registro.

## Tacto: qué se siente y con qué

Eventos reales del motor → gesto visual y sonido discreto (`feedback.svelte.ts`, `sound.ts`).
Nada se inventa: si Phase no lo publica, no ocurre.

| Evento | Gesto |
| --- | --- |
| `ZoneChanged → Battlefield` | la carta entra con un desplome corto y sombra propia |
| `CreatureDestroyed` / `→ Graveyard` | su nombre sale del punto exacto que ocupaba y se desvanece |
| `DamageDealt`, `CreatureDestroyed` | la carta golpeada se sacude, destella y queda con su marca de daño |
| `LifeChanged` | el retrato late y un delta flota (`−6`) |
| `StackPushed` / `StackResolved` / contrarrestado | entrada y salida de la pila, con marcas de estado |
| `PermanentTapped` / `Untapped` | giro y su tono |
| `AttackersDeclared` / `BlockersDeclared` | un único trazo por el margen, nunca sobre las ilustraciones |
| `CardDrawn` | vuelo breve desde la biblioteca |

Sin WebGL, sin librerías de animación, sin dependencias nuevas: transiciones CSS y estado de
Svelte. `prefers-reduced-motion` apaga todo salvo los cambios de estado.

## Ilustración: dejar de pintar una carta por carta

Dos experimentos, ambos separados del catálogo futuro:

1. **Relleno comparable** (`26`–`29`). Sin pintura propia la carta tiene tres rellenos posibles:
   **velo** (mineral, con la inicial), **sello** (heráldico, con el tipo) y **lámina** (color
   plano). Se cambian en vivo con el riel inferior izquierdo; la comparación está en
   `29-comparativa-relleno.jpg` — tres recortes del mismo momento, uno por relleno.
2. **Recorte compartido** (`30`–`33`). Cuando una sola pintura sirve a varias cartas, el encuadre
   es parte de la identidad: `cropFor(name)` deriva un encuadre determinista por nombre, así la
   misma lámina da un plano general para una carta y un primer plano para otra
   (`33-comparativa-recorte.jpg`).

## Móvil

La mano deja de ser un abanico recortado: en pantalla estrecha es una **fila táctil** con cada
carta legible (`25-movil-mano.jpg`), sin el banco del laboratorio encima. La brújula deja de
partirse en dos líneas sobre la vida.

## Evidencia

`11`–`33` y `35` en `docs/lab-reimagined/`, todas capturadas sobre partidas reales del WASM
servido en `/lab`.
Las comparaciones (`29`, `33`) son tres recortes del mismo estado, para poder juzgar sin cambiar
de archivo. No hay auditoría nueva ni certificación: el estado de las piezas y lo que falta se
cuenta abajo.

## Lo que sigue abierto

- Los disparadores ordenables (`OrderTriggers`), los planos y las batallas no aparecen en las
  partidas de demostración: hacen falta mazos armados a propósito (o guiones `e2e-scenarios`),
  no capturas nuevas de lo mismo.
- El reparto de daño está implementado contra el DTO, pero la partida no lo ha forzado todavía
  con un bloqueo de varias criaturas.
- Nada de esto se ha congelado: el relleno y el recorte son comparaciones, no decisiones.

## Contrato

`/` (Mesa real) no se ha tocado. El laboratorio sigue hablando el mismo ABI (`initialize`,
`submit`, `view`) y sólo envía acciones que Phase publica como legales; la política elige entre
esas acciones, no implementa reglas. Sin dependencias nuevas.
