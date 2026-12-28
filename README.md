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
- **Pestaña VER — mástil de guitarra animado de 24 trastes** (capa desacoplada del render de la partitura):
  - Se activa con la pestaña **VER** de la barra de estado y ocupa una fila compacta sobre la barra de transporte.
  - Las notas aparecen **con anticipación** (fantasma con aro de cuenta atrás), estallan al atacarse y se conectan con la **siguiente nota mediante un arco** que crece y lleva una chispa viajera; si la siguiente nota está en otra cuerda se dibuja un conector discontinuo de cambio de cuerda.
  - Técnicas visualizadas: bend que deforma la cuerda (con release), vibrato ondulado, armónico en rombo, tap con doble anillo, slap/pop, trill alternando trastes, trémolo, slides con flechas, palm mute, let ring, staccato, acentos, ghost y dead.
  - Guías: números de traste 1–24, inlays, afinación, colores por cuerda, leyenda de símbolos, cabecera con `AHORA`/`SIGUE` (traste, nota y técnica), BPM y estado; en pistas de percusión muestra un aviso.
- **Audio**:
  - Sampler propio de **SoundFont 2 (PCM 16-bit)** y **SF3 (Ogg Vorbis)** en `web/soundfont.js`, sin dependencias, con decodificación perezosa y precarga de las muestras de la canción.
  - **3 bancos** cargables desde *Sonido*: **Alta calidad** (SF2 32 MB, por defecto), **Equilibrado** (SF2 gzip 29 MB, sin pérdida) y **Ultra ligero** (SF3 4 MB).
  - Reloj de audio anclado a `AudioContext.currentTime` con lookahead y **ventanas de reproducción con doble buffer**; el transporte se avanza con tiempo real. Técnicas aplicadas en el sampler: bends y slides por rampa de `playbackRate`, vibrato con LFO, tremolo picking y trills repetidos según tempo, ataque ligado, palm mute/staccato/let ring/acentos/ghost/dead.
  - Sintetizador interno de respaldo si el banco aún no cargó.

## Demo incluida

Al abrir la app se carga la canción original **«Neon Horizon»** (3 pistas: Lead, Rhythm, Drums; 14 compases, letras, percusión, cambio de tempo). No se incluye ninguna tablatura con derechos de autor. En *Archivo → Recientes* hay archivos de prueba **sintéticos**:

- `prueba.musicxml`, `prueba_larga.musicxml` (40 compases, para probar scroll/ventanas), `prueba_tecnicas.musicxml` (bends, hammer, vibrato, tremolo, slide, tap, armónico, staccato, trill) y `prueba.gp3` (GP3 generado para probar acordes, letra, percusión, hammer y armónico).

## Probar ahora

La app es estática (`web/`), pero debe servirse por HTTP (usa `fetch`, WebAssembly y un Web Worker de decodificación):

```sh
cd web
python3 -m http.server 8765
# abrir http://127.0.0.1:8765/
```

Controles: **Espacio** play/pausa · botones de transporte (reiniciar, play, stop, loop, velocidad 0.5×–1.5×) · rueda del ratón sobre la partitura · barra de scroll · selector de pista · *Sonido* para cambiar banco/mezclador.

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
./scripts/blood_build.sh test guitarbook/core      # modelo, unfold, transporte
./scripts/blood_build.sh test guitarbook/formats   # parsers GP3–5 y MusicXML
./scripts/blood_build.sh test guitarbook/sheet     # layout
./scripts/blood_build.sh web                       # reconstruye web/surface.wasm + host JS
```

El script de build copia los paquetes de Blood desde el checkout y aplica `scripts/patch_host.py` para exponer el puente de audio/carga de archivos en el host web.

## Estructura

```
packages/core        dominio puro: score (Song, Note.mods, percusión), techniques (datos/audible/visual),
                     playback (unfold, PlaybackPlan, transporte) — sin E/S ni UI
packages/formats     detect + adaptadores GP3–5 (gp_binary) y MusicXML (musicxml) → core
packages/fretboard   dominio del mástil: Song + PlaybackPlan → línea de tiempo de notas/técnicas y protocolo de texto
packages/sheet       maquetación: Song + ventana → cajas por sistema/compás/tiempo (O(1) lookups)
packages/app         UI MVU: Model/Msg/on/draw, demo original, etiquetas de técnica, canvas
packages/web         exportaciones Wasm (open_surface/step_surface, gb_audio_slice, gb_advance, gb_load…)
web/                 app estática: index.html, host ui.web, audio.js, soundfont.js, fretboard.js (mástil animado en Canvas), menú (signals/DI), soundfonts/
scripts/             blood_build.sh (stage/test/web) y patch_host.py
docs/                arquitectura, crítica, sonido y ADRs 0001–0012
```

Documentación: [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md) · [docs/CRITICA-ARQUITECTURA.md](docs/CRITICA-ARQUITECTURA.md) · [docs/SONIDO.md](docs/SONIDO.md) · [ADRs](docs/adr/) (metrónomo y tempo: [ADR 0011](docs/adr/0011-metronomo-y-tempo.md); mástil animado: [ADR 0012](docs/adr/0012-mastil-animado.md)).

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