# GuitarBook

Lector de tablaturas y partituras (**solo lectura**) escrito en **[Blood](https://github.com/anomalyco/blood)** y compilado a **WebAssembly**. Interfaz web tipo reproductor de tablaturas: partitura por sistemas, cursor karaoke, mezclador por pista, menú tipo diccionario y audio con **SoundFonts reales**.

**Demo en vivo:** <https://quick-sigma.github.io/GuitarBook/>

> Versión inicial (alpha). Faltan adaptadores (GPX/GP, MXL) y varios detalles; ver [Limitaciones](#limitaciones-y-roadmap).

## Características

- **Formatos**: Guitar Pro **GP3, GP4 y GP5** (parser binario propio) y **MusicXML** (`.musicxml`/`.xml`). Detección por *magic bytes*.
- **Modelo canónico** (`packages/core`): canción → pistas → compases → voces → tiempos → notas **y silencios explícitos**; percusión por carriles; acordes, letras; tonalidad, tempo, repeticiones y cambios de tempo; **unfold** a un `PlaybackPlan` con búsqueda binaria del beat activo.
- **Técnicas de ejecución** en tres capas (datos / audible / visual): bend (con release), vibrato, hammer-on/pull-off (H/P según el siguiente traste), slides (shift/legato/out/in), tremolo picking, trill, palm mute, staccato, let ring, acentos, ghost/dead, tapping, slap/pop y armónicos — leídas de los bits reales de GP3–5 y de MusicXML (`technical`, `ornaments`, `articulations`).
- **Interfaz web** (`pkg/ui` + `pkg/ui.web`, MVU):
  - Partitura con scroll por **ventanas de 28 compases** (solo se maquetan y dibujan los sistemas visibles) y auto-seguimiento del cursor.
  - Redibujo **alineado al beat** (no malgasta CPU entre beats) y cursor karaoke; etiquetas de técnica sobre cada nota.
  - Barra de estado superior con menú **Archivo / Reproducción / Vista / Sonido** basado en diccionario anidado extensible, con *hooks* e inyección de dependencias.
  - **Mezclador de pistas**: volumen 0–150 % y mute por pista (un bus `GainNode` por pista en la mezcla).
- **Metrónomo público + tempo con slider** (en la barra de transporte):
  - Visible siempre en la pantalla principal: interruptor ON/OFF, luces de pulso del compás, lectura de BPM efectivo, BPM original, porcentaje de velocidad y botones −/+ (±1 BPM).
  - **Slider de 30 a 300 BPM (paso 1 BPM)**: fija el BPM exacto; está ligado al tempo de la pista, así que al acelerar la reproducción la canción avanza más rápido y al frenar avanza más lento en la misma proporción.
  - Al reproducir, el metrónomo hace clic en la rejilla de la canción (con acento en el pulso 1 y siguiendo cambios de tempo); en pausa o detenido funciona como metrónomo libre al BPM elegido.
- **Pestaña VER — mástil de guitarra animado de 24 trastes (neurocognitivo y en tiempo real)** (capa desacoplada del render de la partitura):
  - Se activa con la pestaña **VER** de la barra de estado (o tecla `V`) y ocupa una fila compacta sobre la barra de transporte.
  - **Anticipación en 3 niveles** (lejos = arco de cuenta atrás; medio = número y forma; cerca = técnica completa) con ventanas en **segundos reales** escaladas por velocidad, arcos que conectan la nota actual con la siguiente (H/P, slide, chispa viajera) y conectores discontinuos al cambiar de cuerda.
  - **Banda de posición de mano** de 4 trastes con dedos **1–4** alineados al traste (dedo activo resaltado), posición y digitación en la cabecera (`POS. 3 · AHORA 5·A3 d1 · SIGUE 7·B3 d3 (ligado)`).
  - Técnicas con codificación dual (color + forma + etiqueta): bend que deforma la cuerda (con release), vibrato ondulado, armónico en rombo, tap con doble anillo, slap/pop, trill alternando trastes, trémolo, slides con flechas, palm mute, let ring, staccato, acentos, ghost y dead.
  - **Ajustes del mástil** (`⚙ Ajustes` o panel `#gb-fret-opts-pop`): perfiles **Aprender / Estudiar / Pro** (reversión de experticia), modos **Ver / Escuchar / Tocar**, pista **Suena / Atenuada / Silencio** en modo Tocar (ducking no persistente de la pista seleccionada), **Ayudas** decrecientes (Completas → Medias → Mínimas → Solo audio), **Loop A–B** por compás con **auto-tempo** (+2/+5/+10 BPM por vuelta) y **cuenta atrás** de un compás, y **SYNC** (±150 ms). Respeta `prefers-reduced-motion`; atajos `V` (VER) y `M` (metrónomo).
  - **Rendimiento en tiempo real**: dos canvases (capa fija cacheada + capa dinámica sin `shadowBlur` ni gradientes por frame), DPR con presupuesto de ~1,5 MP, bucle rAF capado a ~60 fps con modo adaptativo ~30 fps, sondeos Wasm throttled, `ResizeObserver` sin lecturas de layout por frame y salto de repintados en silencios/percusión. Métricas en `window.__gbFretboard.state().perf`.
  - **Selección en la partitura y loop con cuenta 3-2-1** (ADR 0015): arrastra sobre la tablatura para seleccionar un rango (se resalta en cian/menta), que se repite en loop con una cuenta atrás visible y audible de metrónomo (3, 2, 1) al empezar y en cada vuelta; un clic simple en cualquier punto adelanta o atrasa la reproducción y deselecciona el loop. La cuenta se muestra en un overlay central con dígitos, puntos y etiqueta del rango.
  - **Predictor de acordes sin cifrar** (ADR 0014): infiere el acorde a partir de las notas reales por compás/patrón (arpegios con *let ring*, *sweep picking*, bloques, power chords, inversiones) con 22 calidades; si no hay evidencia suficiente no muestra nada. En el mástil dibuja el **grip completo** en menta con grados (`R, 3, 5, ♭7…`), las notas reales se encienden encima y **dentro de un acorde no se dibujan flechas ni conectores** (sólo técnicas reales). Chip `Cmaj7 · 97%` en cabecera; ajuste `ACORDE: Mostrar / Ocultar`; en Pro sólo el nombre y en Solo audio se oculta.
  - **Pestaña LAB** (`lab.html`, enlace `LAB` en la barra de estado): 25 pruebas automáticas en navegador (modelo + píxeles, incluidas las de acordes predichos), escenario interactivo con reloj/audio simulados y galería visual de 21 casos.
  - Investigación y decisiones: [docs/INVESTIGACION-MASTIL-NEURO.md](docs/INVESTIGACION-MASTIL-NEURO.md) · [ADR 0012](docs/adr/0012-mastil-animado.md) · [ADR 0013](docs/adr/0013-mastil-neuro-rendimiento.md).
- **Audio**:
  - Sampler propio de **SoundFont 2 (PCM 16-bit)** y **SF3 (Ogg Vorbis)** en `web/soundfont.js`, sin dependencias, con decodificación perezosa y precarga de las muestras de la canción.
  - **3 bancos** cargables desde *Sonido*: **Alta calidad** (SF2 32 MB, por defecto), **Equilibrado** (SF2 gzip 29 MB, sin pérdida) y **Ultra ligero** (SF3 4 MB).
  - Reloj de audio anclado a `AudioContext.currentTime` con lookahead y **ventanas de reproducción con doble buffer**; el transporte se avanza con tiempo real. Técnicas aplicadas en el sampler: bends y slides por rampa de `playbackRate`, vibrato con LFO, tremolo picking y trills repetidos según tempo, ataque ligado, palm mute/staccato/let ring/acentos/ghost/dead.
  - Sintetizador interno de respaldo si el banco aún no cargó.

## Demo incluida

Al abrir la app se carga la canción original **«Neon Horizon»** (3 pistas: Lead, Rhythm, Drums; 14 compases, letras, percusión, cambio de tempo). No se incluye ninguna tablatura con derechos de autor. En *Archivo → Recientes* hay archivos de prueba **sintéticos**:

- `prueba.musicxml`, `prueba_larga.musicxml` (40 compases, para probar scroll/ventanas), `prueba_tecnicas.musicxml` (bends, hammer, vibrato, tremolo, slide, tap, armónico, staccato, trill), `prueba_acordes.musicxml` (arpegios Cmaj7/B7 sin cifrar, dos acordes por compás y D/F♯ para el predictor) y `prueba.gp3` (GP3 generado para probar acordes, letra, percusión, hammer y armónico).

## Probar ahora

La app es estática (`web/`), pero debe servirse por HTTP (usa `fetch`, WebAssembly y un Web Worker de decodificación):

```sh
cd web
python3 -m http.server 8765
# abrir http://127.0.0.1:8765/
```

Controles: **Espacio** play/pausa · **V** pestaña VER · **M** metrónomo · botones de transporte (reiniciar, play, stop, loop, tempo con slider 30–300 BPM) · rueda del ratón sobre la partitura · barra de scroll · selector de pista · *Sonido* para cambiar banco/mezclador · **⚙ Ajustes** del mástil para perfiles/modos/loop A–B.

## Publicar en GitHub Pages

La app se sirve desde la rama `gh-pages` (carpeta raíz), que contiene una copia de `web/`.
Tras cambiar `web/` y hacer commit en `main`:

```sh
./scripts/deploy_pages.sh   # git subtree push --prefix=web origin gh-pages
```

GitHub Pages reconstruye el sitio automáticamente (Configuración → Pages → *Deploy from a branch*:
`gh-pages` / `/`). `web/.nojekyll` evita el procesado de Jekyll.

## Compilar desde fuente

Requisitos: **Blood 0.0.25** (`curl -fsSL https://blood-lang.org/install.sh | sh`), **Clang 19+** y `lld`/`wasm-ld`, y un checkout de Blood (`BLOOD_SRC`, por defecto `/tmp/opencode/blood`) con `std/`, `pkg/ui`, `pkg/ui/web`, `pkg/xml`, etc.

```sh
./scripts/blood_build.sh test guitarbook/core      # modelo, unfold, transporte (loop A–B)
./scripts/blood_build.sh test guitarbook/formats   # parsers GP3–5 y MusicXML
./scripts/blood_build.sh test guitarbook/sheet     # layout
./scripts/blood_build.sh test guitarbook/fretboard # dominio del mástil (línea de tiempo, compases, protocolo)
node --test web/tests/fretboard.test.mjs web/tests/chord.test.mjs   # 20 tests JS (mástil + predictor de acordes)
./scripts/blood_build.sh web                       # reconstruye web/surface.wasm + host JS
```

**Pruebas visuales**: abre `web/lab.html` (o la pestaña **LAB** de la barra de estado) para ejecutar
las 25 pruebas en navegador (modelo + píxeles), usar el escenario interactivo y ver la galería de
técnicas.

El script de build copia los paquetes de Blood desde el checkout y aplica `scripts/patch_host.py` para exponer el puente de audio/carga de archivos en el host web.

## Estructura

```
packages/core        dominio puro: score (Song, Note.mods, percusión), techniques (datos/audible/visual),
                     playback (unfold, PlaybackPlan, transporte) — sin E/S ni UI
packages/formats     detect + adaptadores GP3–5 (gp_binary) y MusicXML (musicxml) → core
packages/fretboard   dominio del mástil: timeline.blood (notas/técnicas/compases) + chords.blood (predictor de acordes) → protocolo de texto
packages/sheet       maquetación: Song + ventana → cajas por sistema/compás/tiempo (O(1) lookups)
packages/app         UI MVU: Model/Msg/on/draw, demo original, etiquetas de técnica, canvas
packages/web         exportaciones Wasm (open_surface/step_surface, gb_audio_slice, gb_advance, gb_load…)
web/                 app estática: index.html, host ui.web, audio.js, soundfont.js, menú (signals/DI), soundfonts/,
                     fretboard-model.js (datos/reglas puro + acordes/voicing), fretboard-render.js (Canvas2D), fretboard.js (motor),
                     lab.html + lab.js (laboratorio de pruebas visuales), tests/fretboard.test.mjs + tests/chord.test.mjs
scripts/             blood_build.sh (stage/test/web) y patch_host.py
docs/                arquitectura, crítica, sonido, investigación neurocognitiva y ADRs 0001–0015
```

Documentación: [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md) · [docs/CRITICA-ARQUITECTURA.md](docs/CRITICA-ARQUITECTURA.md) · [docs/SONIDO.md](docs/SONIDO.md) · [INVESTIGACIÓN-MASTIL-NEURO](docs/INVESTIGACION-MASTIL-NEURO.md) · [ADRs](docs/adr/) (metrónomo y tempo: [0011](docs/adr/0011-metronomo-y-tempo.md); mástil animado: [0012](docs/adr/0012-mastil-animado.md); neurocognitivo y tiempo real: [0013](docs/adr/0013-mastil-neuro-rendimiento.md); predictor de acordes: [0014](docs/adr/0014-predictor-acordes.md); selección y loop con cuenta 3-2-1: [0015](docs/adr/0015-seleccion-partitura-loop-countin.md)).

## Bancos de sonido y créditos

Los bancos incluidos son **GeneralUser GS 2.0.3** de *S. Christian Collins* (GeneralUser GS License v2.0, permite uso y redistribución en proyectos de software; textos en `web/soundfonts/*LICENSE.txt`):

- `web/soundfonts/GeneralUser-GS.sf2` — banco completo (287 presets + kits de percusión), 32 MB.
- `web/soundfonts/GeneralUser-GS.sf2.gz` — el mismo, comprimido sin pérdida con gzip (29 MB).
- `web/soundfonts/default-alpha.sf3` — subconjunto GM de 128 programas + batería preparado por alphaTab (SF3 Ogg Vorbis), 4,3 MB.

## Limitaciones y roadmap

- **GPX/GP (Guitar Pro 6–8, ZIP+XML) y MXL** aún no tienen adaptador (se detectan y devuelven error claro).
- Tablatura ASCII: fuera de alcance.
- Armónicos: suenan a la altura del traste pulsado (no se recalcula el armónico natural en todos los trastes).
- Palm mute no existe como elemento estándar en MusicXML (solo se lee de GP).
- Sin edición de partituras (lector de solo lectura), sin grabación/exportación de audio.
- `pkg/ui.web` se usa con su host Canvas 2D cuando no hay WebGPU; el redibujo se limita al cambio de beat para no cargar el hilo principal.