# ADR 0002 — Modelo de score canónico

- **Estado:** aceptado — revisado parcialmente por [ADR 0008](0008-revision-critica.md): ADR 0008 (modelo dirigido por capacidades; PlaybackPlan fuera del modelo)
- **Fecha:** 2026-12-27

## Contexto

El sistema de score debe ser **extensible**, soportar **varios instrumentos**, **varias pistas**
y **percusión**, y conservar todo lo que rodea a una tablatura: letras, acordes, anotaciones,
notación clásica, dinámicas, técnicas.

## Decisión

Inspirarse en **MusicXML** (el formato de intercambio más universal) para la estructura, con
extensiones para guitarra:

```
Song
 ├─ metadata (título, artista, transcripción, copyright…)
 ├─ parts / tracks           (nombre, instrumento, canal MIDI, afinación, capo, programa)
 │   ├─ staves               (notación clásica, tablatura, percusión…)
 │   └─ measures
 │       ├─ attributes       (clave, armadura, compás, tempo, cambios de afinación)
 │       ├─ lyrics / chords  (anotaciones alineadas a un beat)
 │       └─ voices → beats → events
 │                          ├─ Note   (cuerda/traste o altura, duración, técnica, ligaduras, articulaciones)
 │                          └─ Rest   (silencios: evento de primera clase, con duración y voz)
 └─ tempo map, repeticiones/casas/codas, anotaciones generales
```

Reglas:

- **Silencios explícitos**: todo beat sin nota es un `Rest` con duración; los huecos no existen.
- **Percusión**: `Unpitched { instrumento, display_step, display_octave }` con un mapa de
  instrumentos por pista (igual que MusicXML), más `PercussionHit`.
- **Percusión y batería en tablatura**: se renderizan como `x`/figura sobre el instrumento.
- **Tiempo musical en ticks enteros** (división por negra, p. ej. 480) y racionales para tresillos.
  Nunca `f64` para posiciones. Los segundos se derivan del mapa de tempo.
- **Solo lectura**: el modelo se construye una vez y no se muta. En Blood basta mover el `Song`
  y prestar `view`.
- **Extensible por variantes**: enums + structs opcionales en lugar de campos genéricos; las
  técnicas desconocidas de un formato se ignoran sin romper el parseo (se registran como aviso).

## Consecuencias

- GP y MusicXML convergen en un único modelo comprobable.
- El render y la reproducción no dependen del formato de origen.
