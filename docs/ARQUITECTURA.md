# GuitarBook — Arquitectura

Lector de partituras y tablaturas (solo lectura) multi-pista, multi-instrumento, con
reproducción sincronizada. Escrito en Blood, con interfaz web (Wasm).

## Resumen

- **Entrada (conectores):** un *adaptador* por formato (`.gp3`–`.gp5`, `.gpx`/`.gp`, `.musicxml`/`.mxl`).
  Cada uno traduce su archivo al **modelo canónico** `Song`. Hexagonal / Ports & Adapters.
- **Núcleo:** `Song` inmutable (partituras, pistas, compases, voces, tiempos, notas **y silencios**,
  percusión, letras, acordes, anotaciones). Sin dependencias de UI ni de E/S.
- **Reproducción:** un `Transport` es dueño único del estado. La UI envía **comandos**
  (`Play`, `Pause`, `Stop`, `Seek`, `SetSpeed`, `SetLoop`); el transporte publica **eventos**
  (`StateChanged`, `PositionChanged`, `MusicalEvent`) a los suscriptores (lector, audio, metrónomo…).
- **Lector (sheet):** pipeline `Song → Layout/Engraving → VisualTree → Render`. La vista solo se
  suscribe a la posición y resalta la nota/compás correspondiente. Nunca conduce la reproducción.
- **UI:** Blood `pkg/ui` con `ui.web` (Wasm en navegador), patrón MVU (`draw`/`on`).
- **Mástil (pestaña VER):** `guitarbook.fretboard` (Blood) exporta la línea de tiempo de notas y técnicas; `web/fretboard.js` la convierte en un mástil de 24 trastes animado con bucle `requestAnimationFrame` propio, desacoplado del render MVU y del scheduler de audio.

## Diagrama

```
 .gp3 .gp4 .gp5 ──► GpBinaryAdapter ─┐
 .gpx .gp       ──► GpArchiveAdapter ─┼──► Song (modelo canónico inmutable)
 .musicxml .mxl ──► MusicXmlAdapter  ─┘        │
                                             ├──► ScoreUnfold (orden de reproducción)
                                             │
   UI (MVU) ──comandos──► Transporte ◄────────┘
      ▲                      │
      │ eventos              ├──► AudioSink (puerto)      [opcional, futuro]
      └── PositionChanged    ├──► Metronome (puerto)       [opcional, futuro]
          StateChanged       └──► Lectores / vistas (suscriptores)
```

## Decisiones (ADR)

| # | Decisión |
|---|---|
| [0001](adr/0001-hexagonal-modelo-canonico.md) | Hexagonal + adaptadores por formato + modelo canónico |
| [0002](adr/0002-modelo-score.md) | Modelo de score: MusicXML como referencia, extensible, percusión y silencios |
| [0003](adr/0003-transporte-y-eventos.md) | Transporte, comandos vs eventos, reloj inyectable |
| [0004](adr/0004-render-partitura.md) | Pipeline de render de la partitura (layout + árbol visual) |
| [0005](adr/0005-ui-web-blood.md) | UI web con Blood + `ui.web`, MVU y riesgos |
| [0006](adr/0006-formatos.md) | Formatos soportados y detección |
| [0007](adr/0007-workspace-blood.md) | Paquetes del workspace y reglas de dependencia |
| [0008](adr/0008-revision-critica.md) | **Revisión crítica**: estructura y mecanismos revisados (prevalece sobre 0002–0005 y 0007) |
| [0009](adr/0009-menu-diccionario.md) | Menú diccionario recursivo en la barra de estado con hooks e inyección de dependencias |
| [0010](adr/0010-tecnicas.md) | Técnicas (modificadores): datos, audible y visual en tres capas |
| [0011](adr/0011-metronomo-y-tempo.md) | Metrónomo público y tempo configurable con slider ligado al BPM de la pista |
| [0012](adr/0012-mastil-animado.md) | Mástil de guitarra animado (pestaña VER): dominio en Blood + motor Canvas desacoplado |
| [0013](adr/0013-mastil-neuro-rendimiento.md) | Mástil neurocognitivo en tiempo real: 3 módulos, perfiles/modos/guía decreciente, ducking, loop A–B, LAB y tests |
| [0014](adr/0014-predictor-acordes.md) | Predictor de acordes sin cifrar (arpegios, sweeps, bloques): dominio en Blood, grip completo en el mástil y regla sin flechas dentro de acordes |
| [0015](adr/0015-seleccion-partitura-loop-countin.md) | Selección de rango en la partitura por arrastre, clic para buscar/deseleccionar y loop con cuenta atrás 3-2-1 visible y audible al empezar y en cada vuelta |

> Antes de implementar, leer [CRITICA-ARQUITECTURA.md](CRITICA-ARQUITECTURA.md): riesgos y orden de ataque recomendado.

## Investigación de referencia

- **alphaTab** (TypeScript): 4 módulos — modelo `Score` fuertemente tipado, importadores
  (GP3–8, MusicXML, CapXML, alphaTex), motor de render que arma un **árbol visual** de símbolos
  (fuente SMuFL/Bravura) y motor de audio (modelo → MIDI → sintetizador). Es *SDK, no widget*:
  el transporte y la UI los pone la aplicación. https://alphatab.net/docs/introduction
- **OpenSheetMusicDisplay** (TypeScript): MusicXML → modelo gráfico → VexFlow (SVG). Render
  incremental por sistemas, cursor, anotaciones ancladas a un beat, capa de layout separada del
  dibujo. https://github.com/opensheetmusicdisplay/opensheetmusicdisplay
- **MusicXML** es el estándar de intercambio *de facto*; **MEI** es más compacto pero orientado a
  investigación; **MNX** (W3C) es el formato sucesor en desarrollo. Para el modelo interno nos
  inspiramos en MusicXML, no lo usamos como almacenamiento literal.
- **Patrones usados por estos proyectos:** Adapter + Registry (importadores), modelo canónico,
  separación parseo/edición, motor de layout con árbol visual retenido, render incremental,
  backend de dibujo intercambiable, puente de audio como puerto, eventos de carga/estado.
