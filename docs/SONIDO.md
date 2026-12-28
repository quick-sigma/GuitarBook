# Sonido y bancos de sonido

## Bancos incluidos (menú **Sonido** de la barra de estado)

| Opción | Archivo | Tamaño | Formato | Presets | Notas |
|---|---|---|---|---|---|
| **Alta calidad** (por defecto) | `web/soundfonts/GeneralUser-GS.sf2` | 32 MB | SF2 PCM 16-bit (sin pérdida) | 287 + 13 kits | Máxima fidelidad, sin compresión |
| **Equilibrado** | `web/soundfonts/GeneralUser-GS.sf2.gz` | 29 MB | SF2 + gzip (sin pérdida) | idem | Se descomprime al vuelo con `DecompressionStream` (~9 % menos) |
| **Ultra ligero** | `web/soundfonts/default-alpha.sf3` | 4,3 MB | SF3 (Ogg Vorbis, con pérdida) | 129 (128 GM + batería) | Subconjunto GM de alphaTab, carga muy rápida |

La elección se guarda en `localStorage` (`gb:bank`); por defecto es **Alta calidad**.
Mientras el banco carga (o si falla) suena el sintetizador interno de respaldo; al estar listo
se sustituye sin cortar la reproducción.

## Cómo funciona el sampler (`web/soundfont.js`)
- Lector propio de SoundFont 2: RIFF `sfbk`, chunks `phdr/pbag/pgen/inst/ibag/igen/shdr/smpl`.
- Resuelve preset (banco 0 por programa GM; banco 128 preset 0 para percusión) → zona por
  rango de tecla/velocidad (la más específica) → instrumento → zona → muestra.
- SF2: PCM 16-bit → `AudioBuffer` (decodificación perezosa por muestra, caché).
- SF3: cada muestra es un Ogg Vorbis dentro de `smpl` → `decodeAudioData` asíncrono y perezoso.
- Envolvente ADSR real (delay/attack/hold/decay/sustain/release en timecents/centibels),
  loop points, afinación fina (coarseTune/fineTune/pitchCorrection/rootKey), paneo y atenuación.
- Percusión: carriles de GuitarBook → claves GM 36 bombo, 38 caja, 42 hi-hat cerrado,
  46 abierto, 45 tom, 49 plato.
- Reparto de ganancia por familia (melódicos/piano/órgano/batería) y compresor suave
  (−7 dB, 3:1) como limitador para que la batería no tape a las guitarras.

## Metrónomo y tempo (`web/audio.js` + Wasm)

- El slider de la barra de transporte fija el **BPM efectivo** (30–300, paso 1): la velocidad del
  transporte se calcula como `BPM / tempoDelCompas` y la canción avanza en proporción exacta
  (150 BPM sobre 120 = 1.25×; 90 BPM = 0.75×).
- **Reproduciendo**, Wasm exporta la rejilla de pulsos (`M iniMs bpm pulso pulsosPorCompás`) en las
  mismas ventanas de 20 s que las notas; el scheduler JS programa los clics con el mismo ancla de
  `AudioContext.currentTime` que las notas. El acento (pulso 1) suena a 1660 Hz y el pulso normal a
  1100 Hz, con un transitorio de ruido; ambos pasan por `metroBus`, cuya ganancia abre/cierra el
  interruptor ON/OFF al instante.
- **Detenido o en pausa**, si el metrónomo está ON suena libre al BPM efectivo con lookahead propio
  (0.035–0.14 s) y reinicia la fase al cambiar BPM, velocidad o compás. Al pulsar play se cancelan
  los clics libres pendientes para no solaparse con la rejilla de la canción.
- Ver [ADR 0011](adr/0011-metronomo-y-tempo.md) para el detalle de diseño.
## Créditos y licencias
- **GeneralUser GS 2.0.3** © S. Christian Collins — *GeneralUser GS License v2.0*
  (uso libre en música propia y en proyectos de software, modificación y redistribución).
  Texto en `web/soundfonts/GeneralUser-GS-LICENSE.txt`. Fuente:
  https://github.com/mrbumpy409/GeneralUser-GS
- **GeneralUser GS 2.0.3 (alphaTab GM subset)** — mismo autor y licencia; subconjunto de
  4,3 MB preparado por alphaTab (`default.sf3`). Texto en
  `web/soundfonts/alphaTab-subset-LICENSE.txt`. Fuente:
  https://github.com/CoderLine/alphaTab/tree/develop/packages/alphatab/font/generaluser
- Alternativas abiertas consideradas: **FluidR3_GM** (MIT, 148 MB SF2),
  **MuseScore_General** (MIT, 206 MB SF2 / 38 MB SF3), **TimGM6mb** (GPL-2, 6 MB).
  TuxGuitar usa por defecto *Magic Sound Font 2.0* (licencia poco clara); las distros
  Linux suelen sustituirlo por FluidR3_GM.
