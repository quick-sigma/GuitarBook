# ADR 0004 — Pipeline de render de la partitura (sheet)

- **Estado:** aceptado — revisado parcialmente por [ADR 0008](0008-revision-critica.md): ADR 0008 (sheet solo depende de core; DisplayList por sistema; caché de pintado)
- **Fecha:** 2026-12-27
- **Referencias:** alphaTab render engine (modelo → árbol visual), OSMD (modelo gráfico → VexFlow)

## Contexto

La parte gráfica de la partitura (pautas, tablatura, cifrado, letras, notas, plicas, barras,
compases, cursor) es un problema de *engraving*: no se dibuja nota por nota desde la UI.

## Decisión

Separar tres etapas, patrón **Layout/Engraving engine + árbol visual retenido**:

1. **Layout** — `Song → LayoutSheet`: decide saltos de sistema, ancho de compases, posición de
   cada glifo (cabezas, plicas, números de traste, letras, acordes) en un espacio lógico.
   Reglas de grabado (música clásica + tablatura + percusión).
2. **Árbol visual** retenido e indexado por `(sistema, compás, beat, pista)` para que el cursor
   pueda consultar el rectángulo de un beat en O(1). Se reconstruye solo al cambiar tamaño,
   zoom, pistas visibles o diseño (no en cada frame).
3. **Backend de dibujo** — `Render` consume el árbol visual y pinta. Intercambiable: `ui.web`
   (canvas) hoy; SVG o GPU nativa mañana sin tocar layout.

Patrones:

- **Modelo–Vista–Vista-Modelo**: `Song` no conoce el layout; el layout no conoce el backend.
- **Render incremental / virtualización**: solo se maquetan y pintan los sistemas visibles
  (OSMD lo hace con `renderNext`); scroll largo sin congelar la UI.
- **Glifos musicales con fuente SMuFL (Bravura)** para notación clásica; números en la tablatura
  con fuente monoespaciada alineada a la pauta.
- **Cursor como superposición**: se dibuja encima (rectángulo/columna) usando el índice del
  árbol visual; el lector no altera el layout.
- **Letras y acordes** son anclas del beat en el layout, igual que OSMD.
- **Multi-pista**: cada sistema muestra la pista activa (o un grupo de pautas por pista);
  ocultar/mostrar pistas es un cambio de layout, no de modelo.

## Consecuencias

- Tests de layout sin GPU: comparar cajas/posiciones.
- Cambiar de backend no toca el núcleo.
- Riesgo: la tablatura + notación clásica simultánea exige un layout que alinee ambas pautas.
