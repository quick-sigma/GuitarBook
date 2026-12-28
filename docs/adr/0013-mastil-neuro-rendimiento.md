# ADR 0013 — Mástil neurocognitivo, tiempo real y laboratorio de pruebas

- **Estado:** aceptado (complementa y actualiza ADR 0012)
- **Fecha:** 2026-12-28

## Contexto

Tras la primera versión del mástil (ADR 0012) aparecieron tres necesidades:

1. **Rendimiento**: la animación debe ir en tiempo real sin competir con el scheduler de audio.
2. **Adecuación al cerebro del guitarrista**: cómo se percibe el instrumento, qué ocurre al escuchar
   sonidos de guitarra, cómo se organiza la mano izquierda y cómo reducir carga cognitiva.
3. **Probabilidad de probar todo**: tests unitarios de cada función, tests visuales y una pestaña
   de laboratorio para experimentar con todos los features.

La investigación está en [docs/INVESTIGACION-MASTIL-NEURO.md](../INVESTIGACION-MASTIL-NEURO.md).

## Decisión

### 1. División en tres módulos desacoplados

- **`web/fretboard-model.js`** (puro, sin DOM; testeado en Node): constantes, `parsePlan` (incluye
  líneas `P iniMs finMs` de compases), `buildLinks`, `computeGeometry`, `computeHand`, `fingerOf`,
  `ghostTier`, `makeWindows`, `normalizeSettings`, `visualPolicy`, `measureAt`, `loopMarkA/B`,
  `applyCalibration`, `nextAutoBpm`, `sceneActive`, `rgba` con caché acotada, perfiles/modos/guías.
- **`web/fretboard-render.js`** (Canvas2D, sin DOM de la app): capa fija (`drawBoard`,
  `drawLegend`, `paintStatic`, `makeStaticCanvas`) y capa dinámica (`drawDynamic`), más
  `renderSnapshot(canvas, planText, posMs, opts)` para LAB y pruebas visuales.
- **`web/fretboard.js`** (controlador/tiempo real): dos canvases, `ResizeObserver`, bucle rAF,
  ajustes persistidos, panel de ajustes, ducking de pista, loop A–B, cuenta atrás y auto-tempo.

### 2. Tiempo real (presupuesto estricto)

- **Dos canvases apilados** en `#gb-fret`: `#gb-fret-bg` (diapasón, trastes, números, inlays,
  cuerdas base y leyenda) se pinta sólo al cambiar tamaño/DPR/perfil; `#gb-fret-canvas` se limpia y
  dibuja por frame. Sin `shadowBlur` ni gradientes por frame; brillos por halo translúcido + núcleo.
- **DPR con presupuesto de ~1,5 MP**: `min(2, devicePixelRatio, sqrt(1.5e6 / (w*h)))`.
- **rAF con tope ~60 fps** (`minInterval = 15 ms` si el coste medio es bajo) y **modo adaptativo**:
  si la EMA del coste supera 6,5 ms se pasa a ~30 fps (`31 ms`) para proteger el tick de audio de 20 ms.
- **Cero lecturas de layout por frame**: `ResizeObserver` marca un tamaño pendiente que se aplica una
  vez; no se consulta `clientWidth` en caliente.
- **Sondeos Wasm throttled**: revisión de pista/canción cada 160 ms (y evento `gb-plan`);
  `audioState` cada 140 ms (refresco inmediato al cambiar play/pausa); `smooth()` es JS puro.
- **Saltar frames**: si no hay notas en la ventana visible (`sceneActive` falso: silencios,
  percusión) el bucle sólo actualiza la cabecera cuando cambia el segundo. En pausa sólo redibuja si
  cambia la clave (posición/estado/perfil/tamaño).
- **Métricas**: `window.__gbFretboard.state().perf` expone `avgMs`, `maxMs`, `slow`, `skipped`,
  `emaMs`, `targetFps`, `draws`.

### 3. Decisiones neurocognitivas integradas

- **Anticipación en 3 niveles** con ventanas en **segundos reales** multiplicadas por la velocidad:
  lejos (arco de cuenta atrás + punto), medio (número + forma), cerca (técnica completa, bend, slide,
  aterrizaje suave). `NEAR/MID` por perfil; `HAND = 650 ms`, `REPEAT = 950 ms`, `TRAIL = 300 ms`
  reales.
- **Banda de posición de mano** (4 trastes) + **dedos 1–4** alineados al traste, dedo activo
  resaltado; se oculta con sólo cuerdas al aire; `fingerOf` heurístico. En cabecera: `POS. n`,
  `AHORA … dN`, `SIGUE … (técnica)`.
- **Perfiles** (`PROFILES`): Aprender (1,9 s, mano completa, leyenda), Estudiar (1,4 s, mano sutil,
  pista compacta), Pro (1,1 s, sin mano/leyenda/dígitos, sin nivel lejano, pista mínima).
- **Modos**: Ver, Escuchar (modelo auditivo: `lead ≤ 0,95 s`, sin fantasmas lejanos ni badges en
  fantasmas) y Tocar (play-along: ducking/silencio de la pista seleccionada).
- **Guía decreciente** (`GUIDANCE`): Completas → Medias (sin fantasmas lejanos ni badges en
  fantasmas, mano sutil) → Mínimas (sin banda de mano, sin nivel medio, sin leyenda, pista mínima) →
  Solo audio (sólo nota activa; sin fantasmas, arcos ni etiquetas).
- **Ducking no persistente** (`audio.js`): `trackDuck` se multiplica en `applyTrackGain`/`trackBus`
  sin tocar `trackVol/trackMute`; `setTrackDuck(id, factor)` y `clearTrackDuck()`. Se restaura al
  salir de Tocar, ocultar VER o recargar canción.
- **Loop A–B en el núcleo**: `TransportState.loop_start_ms/loop_end_ms`; `advance` envuelve en
  `[start, end)` si `looping` y el rango es válido; `ToggleLoop` y `Play` desde parado saltan al
  inicio del rango; sin `looping` el rango no corta la canción. Exports Wasm `gb_loop_set`,
  `gb_loop_clear`, `gb_looping`, `gb_loop_start/end`, `gb_seek_ms`; `audioState()` pasa a 9 valores
  (los 6 primeros no cambian). `guitarbook.fretboard` añade `measure_spans` y líneas `P` al plan.
- **Auto-tempo**: al detectar una vuelta de loop (`pos < prev - 400 ms`) con `autoStep ∈ {2,5,10}`
  se llama `ui.setBpm(nextAutoBpm(effBpm, step))` (tope 300 BPM).
- **Cuenta atrás**: `audio.js` `countIn(beats, bpm, done)` programa 4 clics por `metroBus` sin
  alterar el estado del metrónomo; el botón `▶ Cuenta` busca el inicio del loop/compás, ejecuta la
  cuenta y arranca la reproducción.
- **SYNC**: `calibMs` (±150 ms en pasos de 5) desplaza la posición visual (`pos − calibMs`).
- **`prefers-reduced-motion`**: modo calma sin chispa viajera, sin pop de impacto, sin guiones en
  movimiento, vibrato estático y trill por fases.
- **Atajos**: `V` alterna VER y `M` el metrónomo (ignorados al escribir en campos).

### 4. Panel de ajustes y pestaña LAB

- Botón `⚙ Ajustes` dentro del panel (reserva de 104 px en la cabecera) y popover
  `#gb-fret-opts-pop` con grupos: PERFIL, MODO, PISTA, AYUDAS, LOOP A–B (`A`, `B`, `✕`, `▶ Cuenta`),
  AUTO (+2/+5/+10 BPM) y SYNC (−/+), más «Restablecer». Ajustes en `localStorage['gb:fretboard']`.
- **LAB** (`web/lab.html` + `web/lab.js`): enlace `LAB` en la barra de estado (abre en pestaña
  nueva). Incluye:
  - 18 pruebas automáticas en navegador (7 estructurales del modelo + 11 visuales por píxeles);
  - escenario interactivo con el motor real y reloj/audio simulados (14 casos: frase completa,
    bend, hammer/pull, slide, armónicos, tap, trill, palm/staccato/ghost/dead, trémolo, vibrato,
    repetición, salto de cuerda, acorde, silencio), con controles de perfil/modo/ayudas/loop/sync;
  - galería visual de los 14 casos.
- Tests unitarios Node: `web/tests/fretboard.test.mjs` (11 pruebas) con `node --test`.

## Verificación

- Blood: core 12/12 (loop A–B incluido), formats 6/6, sheet 2/2, fretboard 2/2 (líneas `P`).
- Node: `web/tests/fretboard.test.mjs` 11/11.
- LAB en navegador integrado: **18/18**; escenario a **59,9 fps**, **1,95 ms/frame** de media
  (máx 3,6 ms, 0 lentos) durante 2 s; perfil Pro, ducking, loop 2400–7200 ms con +5 BPM tras la
  vuelta, cuenta atrás y SYNC comprobados.
- App real: VER + ajustes + loop 0–4000 ms + cuenta atrás + auto-tempo 240→250 BPM tras la vuelta,
  0 errores de consola; media ~2,8 ms/frame con picos aislados al reconstruir la capa fija.

## Límites

- Sin micrófono ni evaluación de lo que toca el usuario; digitación heurística por ventana de 4
  trastes. `prefers-reduced-motion` y `SYNC` son ayudas, no calibración médica ni de sistema.
- El auto-tempo sube BPM efectivo; en canciones con cambios de tempo el BPM efectivo se recalcula
  por compás (el escalado sigue siendo relativo al tempo del compás actual).
- La capa fija se reconstruye al cambiar leyenda (perfil/guía): un pico puntual de pocos ms.