# ADR 0008 — Revisión crítica: estructura y mecanismos revisados

- **Estado:** aceptado
- **Fecha:** 2026-12-27
- **Reemplaza parcialmente:** ADR 0003 (eventos), ADR 0004 (dependencias de sheet),
  ADR 0005 (ui.web), ADR 0007 (paquetes)

## Contexto

Antes de escribir código se revisó la arquitectura contra el funcionamiento real de
`pkg/ui/web`, las limitaciones de `v.canvas`, la práctica de scheduling de audio en navegador
y el tamaño real de MusicXML. Detalle en `docs/CRITICA-ARQUITECTURA.md`.

## Decisiones revisadas

1. **Sin bus pub/sub de callbacks.** El transporte es una máquina de estados pura:
   `step(state, cmd, now) -> (state', events[])`. La app posee el único `TransportState` y una
   cola de `TransportEvent`; los componentes son vistas que leen esos datos. (Sustituye al
   Observer/Pub-Sub de ADR 0003.)
2. **PlaybackPlan separado del Song.** `unfold(song) -> PlaybackPlan` produce una línea de tiempo
   inmutable (tiempos por beat, eventos `NoteOn/NoteOff/Rest/PercussionHit/Tempo`, mapa de vuelta
   al compás escrito). El modelo canónico es solo la partitura escrita. (Ajusta ADR 0002/0003.)
3. **Tiempo inyectado, no consultado.** `now` entra desde el host en cada paso (`performance.now()`
   o tiempo de audio). El scheduling de audio, cuando exista, vive en JS/WebAudio con lookahead
   (~25 ms, ventana ~100 ms) y consume el `PlaybackPlan`; Wasm no llama a WebAudio.
4. **`sheet` depende solo de `core`.** El layout toma `Song + ViewOptions` y produce un
   **DisplayList por sistema** con referencias a `BeatId` y cajas de impacto. La UI une
   posición del transporte ↔ `BeatId` ↔ rectángulo. (Corrige ADR 0004.)
5. **Render cacheado y acotado.** La partitura se pinta por sistemas visibles; el frame de
   cursor no reconstruye glifos. El backend mapea el DisplayList a primitivas de `ui` respetando
   los límites de `v.canvas` (256 trazos / 128 triángulos por nodo) o rasteriza por sistema si
   el spike lo indica. Notación clásica completa queda para después de la tablatura.
6. **Host web propio en la app.** Copiar/adaptar `pkg/ui/web/js` (sin npm) en
   `guitarbook.app/web/`, fijado a la versión de Blood. Archivos y audio se manejan en JS; el
   Wasm no importa funciones. (Concreta ADR 0005.)
7. **Cuatro paquetes** (`core`, `formats`, `sheet`, `app`) en lugar de siete; dependencias:
   `core` aislado; `formats` y `sheet` solo hacia `core`; `app` los compone. (Sustituye ADR 0007.)
8. **Modelo dirigido por capacidades.** Solo se modela lo que el lector usa; cada formato declara
   su matriz de soporte; lo desconocido se descarta con diagnóstico. (Ajusta ADR 0002.)
9. **Verificación desde el inicio.** Corpus real + instantáneas semánticas por formato,
   fuzzing del parser binario, reloj determinista y `MemFs` en tests, pruebas de layout sin GPU
   (cajas), presupuesto de rendimiento para carga, layout y frame de cursor.

## Estructura resultante

```
guitarbook.core     score/ (Song, IDs, ticks, Rest, percusión)  playback/ (unfold, plan, step)
guitarbook.formats  detect  gp_binary  gp_archive  musicxml  registry
guitarbook.sheet    layout (Song + ViewOptions → DisplayList por sistema)
guitarbook.app      state, update, draw, transport wiring, web/ (host JS + esqueleto HTML)
```
