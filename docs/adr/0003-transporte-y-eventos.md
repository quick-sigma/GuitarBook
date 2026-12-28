# ADR 0003 — Transporte, comandos y eventos

- **Estado:** aceptado — revisado parcialmente por [ADR 0008](0008-revision-critica.md): ADR 0008 (mecanismo sin bus de callbacks, PlaybackPlan, now inyectado)
- **Fecha:** 2026-12-27

## Contexto

Reproducir, pausar, parar, buscar, silencios, notas, varias pistas y percusión deben poder
conectarse a distintos componentes (lector de tablatura, audio, metrónomo, consola MIDI) sin
acoplarlos.

## Decisión

**El transporte es la única fuente de verdad** del estado de reproducción:

```
enum TransportState { Stopped, Playing, Paused }
struct TransportSnapshot {
    state: TransportState
    position: MusicalPos   // ticks + orden de reproducción (unfold)
    speed: f32
    loop: Option<Range>
}
```

- **Comandos** (intenciones, UI → transporte): `Play`, `Pause`, `Toggle`, `Stop`, `Seek(pos)`,
  `SetSpeed`, `SetLoop`, `SelectTrack`…
- **Eventos** (hechos, transporte → suscriptores, patrón Observer/Pub-Sub):
  - `StateChanged(TransportSnapshot)` — instantánea completa, para que un suscriptor tardío
    quede correcto sin reproducir el historial.
  - `PositionChanged(MusicalPos)` — alta frecuencia; el lector mueve el cursor.
  - `MusicalEvent { pista, beat, tipo: NoteOn | NoteOff | Rest | PercussionHit | Tempo | … }`
    — generado al entrar/salir del beat; es lo que consumiría el audio/MIDI.
  - `ScoreEnded`.
- **Orden de reproducción separado**: `unfold` expande repeticiones, casas, D.S./coda y produce
  una secuencia de beats con un mapa de vuelta al compás **escrito**, para que el cursor y el
  resaltado sigan siendo correctos.
- **Reloj como puerto**: `ClockSource` (sistema, audio o determinista en tests). La posición
  maestra es musical; el reloj solo avanza el tiempo. Si hay audio, el reloj de audio manda.
- **Suscripción por canal/tema**: el lector solo escucha `PositionChanged`/`StateChanged`;
  el audio solo `MusicalEvent`; nadie necesita todos.
- La UI usa **MVU**: los eventos del transporte entran como mensajes al `update`; `draw` es puro.

## Consecuencias

- Se pueden añadir componentes (metrónomo, MIDI, grabadora, vista de notación) sin tocar el
  transporte ni el lector.
- Los tests del transporte se hacen con reloj determinista y sin audio.
- **El silencio es un evento musical**: los silencios se emiten como `Rest`/silencio de notas,
  así el audio corta las notas y el lector avanza correctamente.
