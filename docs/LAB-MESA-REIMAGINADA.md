# Mesa reimaginada · laboratorio jugable

Un rediseño de producto y de composición para **Mesa**, ejecutándose sobre el motor **Phase**
real (WASM, `static/wasm/mtg_engine_wasm.wasm`). No hay maquetas ni estados simulados: cada
captura de este documento es una partida de Phase, con sus reglas, su prioridad, su pila y su
combate.

- Ruta: `/lab` (`src/routes/lab/`), aislada del cliente real (`/` no se ha tocado).
- Código: `src/lib/lab/` (`engine.ts`, `lab.svelte.ts`, `LabBoard.svelte`, `CardFace.svelte`,
  `cards.ts`, `decks.ts`, `policy.ts`, `lab.css`).
- Capturas 1920×1080: `docs/lab-reimagined/`.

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
