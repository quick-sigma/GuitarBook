# ADR 0012 — Mástil de guitarra animado (pestaña VER)

- **Estado:** aceptado (actualizado por [ADR 0013](0013-mastil-neuro-rendimiento.md): anticipación en 3 niveles, banda de mano, perfiles/modos/guía, loop A–B, doble canvas y LAB)
- **Fecha:** 2026-12-28

## Contexto

Siguiente paso como herramienta de estudio: una pestaña **VER** en la barra de estado que
muestre un **mástil de guitarra de 24 trastes** animado, con anticipación de las notas para
ver figuras y posiciones, arcos que conecten la nota actual con la siguiente (misma cuerda, o
un conector distinto si cambia de cuerda), y visualización clara de las técnicas (bends que
deforman la cuerda, tapping, armónicos, vibrato, slides, trill, trémolo…). Debe ocupar una
fila compacta y tener una **arquitectura desacoplada**.

## Decisión — cuatro capas desacopladas

### 1. Dominio puro — `packages/fretboard/timeline.blood` (`guitarbook.fretboard`)

- `FretEvent { start_ms, end_ms, string (0 = Mi agudo … 5 = Mi grave), fret, midi, mods, bpm }`.
- `timeline(song, plan, track)`: recorre `plan.track_ranges[track]` y `plan.beats`, ignora
  pistas de percusión y notas de percusión, y convierte ticks a ms con `tick_to_ms` (respeta
  cambios de tempo). No conoce píxeles, arcos ni animación.
- `trill_fret(fret, mods)`: traste alterno del trill (+2 si el formato no lo trae).
- `to_text(track, events)`: protocolo de texto versionado —
  `H <pista> <nEventos>` y
  `N <iniMs> <finMs> <cuerda> <traste> <midi> <flags> <bendCents> <bendRel> <slide> <trem> <trillFret> <bpm>`
  con `flags = Modifiers.to_bits` (mismos bits que el protocolo de audio). `fretboard_tests.blood`
  cubre tiempos, cambio de tempo, técnicas y serialización exacta.

### 2. Puente Wasm — `app.blood` + `frame.blood` + `patch_host.py`

- `Model.fretboard` (panel visible) y `Model.fretboard_rev` (se incrementa en `SelectTrack` y
  `gb_load` para que el frontend recargue la línea de tiempo).
- `viewer_height(view_h, fretboard)`: sin panel `view_h − 450` (230–560); con panel
  `view_h − 672` (110–338), reservando 212 px de panel + 10 de separación.
- Exports: `gb_fretboard`, `gb_fretboard_toggle`, `gb_fretboard_set` (actualizan `viewer_h`),
  `gb_fretboard_rev`, `gb_fretboard_plan` (texto; buffer de 4 MB en `window.js`).
- `gb_fretboard_plan` es el único contrato entre el dominio Blood y el mástil JS.

### 3. Motor de presentación — `web/fretboard.js` (independiente del MVU y del scheduler)

Subcapas dentro del módulo:

- **Datos**: `parsePlan(texto)` → notas con flags, nombre de nota y orden por (ataque, cuerda, traste).
- **Enlaces**: `buildLinks(notas)`:
  - `nextSame[i]` / `prevSame[i]`: cadena de cada cuerda en orden temporal real; resolver los
    acordes/arpégios por cuerda evita que el orden de lectura de las notas rompa los arcos.
  - `crossNext[i]`: si el siguiente grupo de ataque no tiene nota en la misma cuerda, enlaza con
    la nota más cercana (cuerda y traste) de ese grupo → conector de cambio de cuerda.
- **Geometría**: `computeGeometry(w, h)`: 6 cuerdas (0 arriba), 24 trastes con spacing mixto
  74 % físico de guitarra `(1 − 2^(−n/12)) / 0.75` + 26 % lineal (legibilidad en trastes 18–24),
  cejilla, columna de cuerda al aire, inlays (3,5,7,9,12 doble,15,17,19,21,24 doble), números
  de traste 1–24 y afinación estándar `e B G D A E`.
- **Render** (`drawScene`, Canvas2D):
  - Diapasón con gradiente, alambres, cejilla, inlays; cuerdas con color y grosor por cuerda.
  - **Anticipación**: `LEAD_MS = 1900` ms de canción. Las notas futuras aparecen como fantasmas
    que se deslizan 7 px hasta su cuerda, con un aro de cuenta atrás que se vacía y marcador
    discontinuo con el traste; si coinciden con una nota activa (repetición misma cuerda/traste)
    se dibuja un anillo exterior alrededor de la activa y una etiqueta circular con el traste que
    llega (solo para la más próxima).
  - **Notas activas**: disco con gradiente y glow, estela de impacto al ataque, número; halo
    discontinuo giratorio para let ring, barra para palm mute, `(n)` para ghost, `×` para dead,
    chevron para acento, punto para staccato; estela de liberación `TRAIL_MS = 300`.
  - **Arcos misma cuerda**: curva cuadrática que crece desde 360 ms antes del ataque actual hasta
    el siguiente (easeOut), con punta de flecha, chispa blanca que viaja de la nota actual a la
    siguiente durante el intervalo y etiqueta `H` / `P` (según dirección) o `slide` /
    `slide leg.`. Color de la cuerda; ámbar para slide.
  - **Cambio de cuerda**: curva cúbica discontinua rosa con guiones en movimiento y flecha, que
    crece 280 ms antes de la nota origen hasta el siguiente ataque y se desvanece al llegar.
  - **Técnicas**: bend (deforma la cuerda con una joroba `4 + cents/100·4.5` px que sube y, si es
    release, regresa; flecha, punto de altura, badge `↑½`/`↑↓1`; en fantasmas flecha discontinua),
    vibrato (onda senoidal 5.5 Hz sobre la cuerda), armónico (rombo violeta), tap (doble anillo
    rosa + `T`), slap/pop (`S`/`P`), trill (traste alterno que pulsa cada corchea según el BPM),
    trémolo (`///`), slide out/in (flechas curvas y badge), palm mute (`P.M.`), let ring (`L.R.`),
    acento (`>`), staccato, ghost note `(n)`, dead `×`.
  - **Cabecera**: título, pista, estado (`LISTO`/`REPRODUCIENDO`/`EN PAUSA`), `AHORA`/`SIGUE` con
    traste, nombre de nota y técnica, tiempo y BPM efectivo. **Leyenda** inferior con los símbolos.
  - Pista de percusión → mensaje «PISTA DE PERCUSIÓN»; pista sin notas → «SIN NOTAS EN ESTA PISTA».
- **Animación**: bucle `requestAnimationFrame` propio. Lee `window.__gbAudio.smooth()` (posición
  anclada a `AudioContext.currentTime` si el contexto está corriendo; si no, última posición de
  Wasm) y `ui.audioState()` para BPM/estado. Recarga el plan cuando cambia `ui.fretboardRev()` o
  llega el evento `gb-plan`. En reposo solo redibuja si cambió posición/estado/tamaño; se detiene
  al ocultar VER y el navegador lo pausa en pestañas en segundo plano. API de depuración:
  `window.__gbFretboard { setVisible, refresh, preview(ms), state() }`.

### 4. Integración UI — `index.html`, `fileopen.js`, `audio.js`

- Pestaña **VER** en `#statusbar` (botón con icono de mástil y `aria-pressed`) al lado de los menús.
  `fileopen.js`: `toggleFretboard`/`setFretboard`, servicio DI `fretboard` e ítem
  *Vista → Mástil de guitarra (pestaña VER)*; sincroniza `ui.fretboardToggle()/fretboardOn()` con
  `__gbFretboard.setVisible()`.
- Panel overlay `#gb-fret` dentro de `#stage` (`left/right: 40px`, `bottom: 164px`,
  `height: 212px`, `pointer-events: none`) con canvas propio `#gb-fret-canvas`. Wasm reduce
  `viewer_h` para reservar la fila; el panel queda anclado justo encima de la barra de transporte.
- `audio.js` expone `smooth()` (sin tocar el scheduler) y emite `gb-plan` en `reloadPlan()`.

## Verificación

- Tests Blood: core 11/11, formats 6/6, sheet 2/2, **fretboard 2/2**.
- Navegador integrado (1179×768): VER muestra/oculta el panel y actualiza `aria-pressed`; la demo
  carga 51 notas; durante la reproducción se midieron ~60 fps (78 → 153 → 209 frames en ~1,7 s);
  previews de técnicas en 1400/2550/3250/3950 ms (bend, trémolo+slide, tap+acento, armónico,
  trill 3↔5); pista Drums muestra el aviso de percusión; volver a Lead recarga 9 notas.

## Límites conocidos

- Afinación estándar para las etiquetas de cuerda y nombres de nota tomados de `midi` (no se
  recalcula la altura real de armónicos naturales).
- Se visualiza la pista seleccionada; las pistas de percusión no tienen mástil. No se calcula
  digitación (dedos 1–4).
- Trastes > 24 se dibujan en la posición del traste 24 conservando su número real.
- El espaciado de trastes no distingue compases ternarios (6/8, 9/8…): los trastes y arcos usan
  cuerdas y posiciones reales.