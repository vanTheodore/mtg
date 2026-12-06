# Mirror 1.2 — avance: conservar permanentes

Comparación parcial capturada con el árbol de Mesa limpio en `c1fdbbafb3c7df68f93e94af48b4b1d6585ced04` y Phase `4aafdda3b33db2d34685cfcd9cb644b54f57f8d2`. Las procedencias y hashes de ambos WASM, el fixture y las condiciones están en `manifest.json`. `index.html` muestra los fotogramas originales sin recomprimir, antes y después de seleccionar.

En 390×844 y 1440×900, ambas interfaces seleccionaron los IDs 1 y 2, enviaron una sola respuesta `ChooseKeptPermanents`, y recibieron inmediatamente el mismo estado público: 1 y 2 en el campo, 3 en el cementerio. No se compara la continuación aleatoria, animación ni se certifica equivalencia visual: Phase agrupa y solapa los permanentes; Mesa todavía los muestra por separado. La privacidad no queda probada por este fixture (no hay secretos únicos). Este es un avance, no la certificación de 1.2.
