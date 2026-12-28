# ADR 0011 — Metrónomo público y tempo configurable con slider

- **Estado:** aceptado
- **Fecha:** 2026-12-28

## Contexto

Primer paso para convertir GuitarBook en herramienta de estudio: se pide un **metrónomo
público** (visible en la interfaz principal, no escondido en un menú) y que **la velocidad
sea configurable con un slider** para fijarla exactamente en el BPM necesario. El requisito
clave: el metrónomo debe estar conectado al BPM de la pista; al acelerar, la canción avanza
más rápido; al frenar, avanza más lento, en la misma proporción.

## Decisión

### 1. Core puro (`packages/core/playback.blood`)

- `PlaybackPlan.measures: Vec<PlanMeasure>` guarda la línea de tiempo desplegada de compases
  (`measure`, `start_tick`, `dur_ticks`, `tempo`). Antes `unfold` descartaba los inicios de
  compás; ahora cualquier consumidor (metrónomo, UI, tests) los comparte.
- `metronome_at(plan, tick) -> MetroPos`: compás, pulso (negra) dentro del compás, número de
  pulsos (`quarter_beats = round(dur/480)`, mínimo 1), tempo nominal y límites del compás.
- `metronome_beats(plan, from_tick, to_tick) -> Vec<MetroBeat>`: rejilla de clics del tramo
  pedido; `accent = true` en el pulso 0 de cada compás.
- `Command.SetSpeedFine(milli)`: velocidad en milésimas (`1.025× = 1025`) para fijar BPM
  exactos sin depender de porcentajes enteros.
- `speed_milli_for_bpm(bpm, base_bpm)` = `round(bpm × 1000 / base_bpm)` y
  `bpm_at_speed(base_bpm, speed)` = `round(base_bpm × speed)`.

**Relación BPM ↔ pista ↔ metrónomo.** El tempo de la pista en la posición actual es
`base_bpm` (tempo del compás vigente según el mapa de tempo del plan). El slider fija el BPM
efectivo `B`: `speed = B / base_bpm`; el transporte avanza `dt_real × speed` (`advance`), de
modo que la pista y sus notas se recorren exactamente a `B` BPM; el metrónomo hace clic cada
`60 / B` segundos reales. En canciones con cambios de tempo, el mapa completo se escala por
`speed` y el slider/lectura muestra el BPM efectivo del compás actual.

### 2. App MVU (`packages/app/app.blood`)

- `Model.metronome`, `Model.clock_ms` (reloj real que avanza el host) y `Model.metro_t0`
  (inicio de la fase libre) permiten que la UI pinte el pulso también con el transporte
  detenido o en pausa.
- Mensajes nuevos: `ToggleMetronome`, `SetBpm(bpm)` (30–300, entero) y `NudgeBpm(±1)`.
- **Barra de transporte en dos filas** (alto 112 px; `viewer_height` pasa a `view_h - 450`):
  - Fila 1: reiniciar, play/pausa, stop, loop, tiempo + `BEAT n / m`, barra de progreso
    (ancho dinámico según la ventana).
  - Fila 2 (metrónomo público, siempre visible): botón `● METRÓNOMO ON` / `○ METRÓNOMO OFF`,
    luces de pulso del compás (hasta 8; la del pulso 1 más brillante), lectura
    `♩ = B BPM` con `ORIG. base BPM · NNN%`, botones `−` / `+` (±1 BPM) y **slider de tempo
    30–300 BPM** (paso 1 BPM) con `View.on_drag` + canvas propio (`draw_bpm_slider`).
- El pulso de UI usa `metronome_at(plan, tick).beat` mientras reproduce, y
  `(clock_ms - metro_t0) / (60000 / B)` en modo libre. El pump pasa a 40 ms cuando el
  metrónomo está activo en reposo; reproduciendo despierta en el mínimo entre el siguiente
  beat de la pista y el siguiente pulso del metrónomo.
- La fase libre (`metro_t0`) se reinicia en las mismas transiciones que el motor JS:
  encender el metrónomo, pausar/terminar, cambiar tempo/velocidad o compás en reposo, cargar
  canción.

### 3. Wasm (`packages/web/frame.blood`)

- `gb_advance` acumula `clock_ms` y reinicia la fase libre al terminar la reproducción;
  `gb_toggle_play` / `gb_set_speed` / `gb_load` hacen lo mismo en sus transiciones.
- Exports nuevos: `gb_metronome`, `gb_metro_beats`, `gb_bpm`, `gb_metronome_toggle`,
  `gb_metronome_set`, `gb_set_bpm`. `audioState()` del host devuelve
  `[posiciónMs, estado, velocidad, metroOn, bpmEfectivo, pulsosPorCompás]`.
- `gb_audio_slice` añade líneas `M iniMs bpm pulso pulsosPorCompás` (misma ventana de 20 s
  y doble buffer que las notas `N`), generadas con `metronome_beats` y `tick_to_ms`.

### 4. Audio JS (`web/audio.js`)

- `parseLines` devuelve `{ notes, beats }`; `events` y `clicks` se recargan/extienden/podan
  juntos.
- **Reproduciendo**: los clics se programan con el mismo ancla que las notas
  (`nowCtx + (click.start - songPos)/1000/anchorSpeed`), por lo que quedan sincronizados con
  la pista a cualquier velocidad y con cambios de tempo. Se programan siempre dentro del
  lookahead y un bus `metroBus` (gain 0/1) abre o cierra el sonido al instante: activar o
  desactivar el metrónomo no pierde el siguiente clic ni deja colas.
- **Detenido/en pausa**: metrónomo libre con lookahead (0.035–0.14 s) a `bpmEfectivo`; al
  cambiar BPM/velocidad/compás se cancelan los clics pendientes y se reinicia la fase en 0,
  en sincronía con `metro_t0` de Wasm. Al pulsar play se cancelan los clics libres
  pendientes para no solapar con la rejilla de la canción.
- Sonido del clic sintetizado: seno 1660 Hz (acento) / 1100 Hz (normal) + 2.º parcial y
  transitorio de ruido high-pass; duración 85/62 ms; pico 0.62/0.42 antes del bus.

### 5. Menú y documentación

- *Reproducción → Metrónomo (on/off)* usa el servicio `metronome` del contenedor DI
  (`ui.metronomeToggle()`); los presets de *Velocidad* siguen funcionando y el slider
  refleja el porcentaje resultante.

## Verificación

- Tests core (11): rejilla de pulsos y acentos, cambios de compás/tempo (4/4 120 → 3/4 60),
  BPM exacto con `SetSpeedFine` (123/150/90/300) y avance de la pista a 1.25×/0.75×.
- Navegador: metrónomo libre a 120 BPM (2 clics/s), slider 120→150 BPM → `speed = 1.25`
  (`bpmEfectivo = 150`), `−/+` ±1 BPM, 90 BPM → `speed = 0.75`; reproducción con clics
  programados en la rejilla y niveles de audio normales.

## Límites conocidos

- BPM entero en [30, 300]; no hay control de volumen del metrónomo ni persistencia de
  ON/OFF entre recargas.
- El pulso del metrónomo libre en la UI se calcula con el reloj de 20 ms del host; puede
  haber hasta ~1 tick de desfase visual respecto al clic de audio.
- La fase del slider no distingue compases de subdivisión ternaria (6/8, 9/8…): los clics
  son negras (`TICKS_PER_QUARTER`).