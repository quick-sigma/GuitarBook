# ADR 0014 — Predictor de acordes sin cifrar (arpegios, sweeps y bloques)

- **Estado:** aceptado
- **Fecha:** 2026-12-28

## Contexto

Muchas tablaturas no traen cifrado de acordes (o sólo una parte): hay arpegios de semicorcheas
con cuerdas al aire y *let ring*, *sweep picking*, acordes en bloque sin etiqueta, etc. El caso
real que motivó esta decisión es *Art of Life* (Gtr3, compases 10–13): un patrón repetido
`A3–D2–G0–B0–e0` (Do–Mi–Sol–Si) y `A2–D1–G2–B0–e2` (Si–Re♯–Fa♯–La) que nadie cifró y que
son, sin ambigüedad, **Cmaj7** y **B7** alternados por compás.

Requisitos:

- Inferir el acorde a partir de las notas reales, sin depender de que esté escrito.
- **No inventar**: si no hay evidencia suficiente (riff de una nota, cromatismos, díadas
  ambiguas), no se muestra nada (ni siquiera «N.C.»).
- Mostrar el acorde **completo** sobre el mástil y las notas reales encendiéndose encima.
- **Sin flechas dentro de un acorde**: en pasajes con acorde no se dibujan conectores entre
  cuerdas ni arcos melódicos; sólo quedan las técnicas reales (slide, hammer-on, pull-off).
- Coste casi nulo en reproducción: la inferencia se hace una vez por pista/carga (Wasm) y el
  render sólo consulta el segmento activo y un voicing cacheado.

## Decisión

### 1. Dominio en Blood — `packages/fretboard/chords.blood` (namespace `guitarbook.fretboard`)

- **Unidad de análisis = compás desplegado** (`FretMeasure start_ms/end_ms`), alineado con las
  líneas `P` que ya exporta el mástil. Los compases repetidos contiguos con el mismo acorde se
  fusionan en un solo segmento; un silencio entre medio no los fusiona.
- **Pesos por nota**: duración del ataque acotada a [80, 1600] ms, `let ring` ×1.25, acento ×1.08.
  El *let ring* hace que las notas de un arpegio se acumulen en el histograma de clases de altura.
- **22 plantillas de calidad × 12 raíces** (mismas 22 que antes se estudiaron para MusicXML/GP):
  `maj, min, 5, sus2, sus4, dim, aug, 6, m6, 7, maj7, m7, m7b5, dim7, mMaj7, add9, madd9, 9, m9, maj9, 7sus4, 13`.
- **Puntuación** por raíz+calidad:
  `1.7·cobertura − 0.7 − 0.035·(tonos−3) − 0.10·(tonos_ausentes/tonos) + bonus_bajo`
  con `bonus_bajo = +0.05` si el bajo real es la raíz y `+0.015` si es otra nota del acorde.
  La complejidad y los tonos ausentes evitan que plantillas de 5 notas ganen por incluir
  todo el conjunto observado (p. ej. `Cmaj9` sobre `Cmaj7`).
- **Bajo real** = nota más grave del compás (clase de altura) → inversiones (`D/F#`, `C/E`…).
- **Aceptación estricta**: ≥ 3 clases de altura, cobertura ≥ 62 %, puntuación ≥ 0.58 y
  ≤ 34 % de tonos ausentes. Las díadas sólo se aceptan si son 5.ª justa → power chord (`5`,
  confianza 84/78 %); cualquier otra díada se descarta. Con menos evidencia **no se emite
  segmento**.
- **Dos acordes por compás**: se evalúan el compás completo y sus dos mitades. Si ambas mitades
  son válidas y distintas, se emiten dos segmentos; si una mitad es inválida pero el compás
  completo confirma el mismo acorde que la mitad válida, se emite el compás completo (arpegios
  dispersos); si no, sólo la mitad válida.
- **Confianza** = `(score + 0.15) / 1.2 × 100`, acotada a 99. Un Cmaj7/B7 completo da 97 %;
  una tríada completa con bajo en raíz da 99 %.
- **Salida**: `ChordSegment { start_ms, end_ms, root, quality, bass, confidence, source, tones_mask }`
  con `source = 0` (predicho; reservado `1` para cifrado explícito futuro).

### 2. Protocolo

`guitarbook.fretboard.to_text(track, events, measures, chords)` añade líneas:

```
C <iniMs> <finMs> <root> <quality> <bass> <confidence> <source> <tonesMask>
```

`gb_fretboard_plan` calcula `detect_chords(events, spans)` y lo incluye en el mismo texto del
plan (sin exports nuevos; el buffer de 4 MB existente sobra). `parsePlan` en JS devuelve
`{ track, notes, measures, chords }` con `label` y `mask`.

### 3. Modelo JS — `web/fretboard-model.js`

- `CHORD_QUALITIES` (sufijos + intervalos) y `chordMask` **idénticos** a Blood; un test Node
  comprueba las 22 máscaras contra la tabla de Blood para evitar desalineaciones.
- `chordLabel` (`Cmaj7`, `D/F#`, `Bdim7`…), `degreeLabel` (`R, ♭3, 3, 4, ♭5, 5, ♯5, 6, ♭7, 7, 9, 13`).
- `chordAt(chords, pos, preMs)` con pre-roll de 250 ms reales × velocidad; `chordForNoteStart`.
- `chordVoicing(chord, notes, {start, end})`: búsqueda exhaustiva con poda sobre 6 cuerdas
  (candidatos: cuerda muda, al aire, trastes tocados y trastes de la ventana `[minF−1, maxF+3]`
  que pertenecen al acorde). Coste: span × 2.2, tonos ausentes × 60 (se admiten como máximo 1,
  idealmente 0), bajo incorrecto × 90, no respetar una posición tocada × 4.5, cuerdas interiores
  mudas × 12, etc. Resultado cacheado (512 entradas) → `{ frets, degrees, cost, label }`.
  Para el arpegio de *Art of Life* devuelve exactamente `Cmaj7 = [0,0,0,2,3,-1]` (x32000) y
  `B7 = [2,0,2,1,2,-1]` (x21202); en un arpegio parcial rellena los tonos que faltan.
- `handFromVoicing(voicing, notes, pos)`: banda de mano estable de 4 trastes calculada desde el
  grip (no salta con cada nota del arpegio); el dedo activo se marca con las notas que suenan.

### 4. Visualización — `web/fretboard-render.js`

- Color propio de predicción **menta** `#7dffc4` (distinto del ámbar del bend y del rosa del tap).
- Capa `drawChordLayer` (bajo las notas reales, sobre el diapasón):
  - **Tono del grip aún no tocado en el segmento**: anillo hueco menta + grado centrado
    (`R`, `3`, `5`, `7`…). En *Estudiar* sin grados se muestra un punto central.
  - **Tono ya ejecutado** (no activo): marcador menta tenue relleno con grado.
  - **Tono sonando ahora**: halo + anillo menta alrededor de la nota real, que se dibuja encima
    con su color de cuerda, traste y técnicas.
  - Entrada con pre-roll (alpha 0.45 → 1 durante 250 ms reales antes del ataque).
- **Chip en cabecera**: `Cmaj7 · 97%` (menta); en cifrado explícito futuro no llevaría porcentaje.
- **Regla «modo acorde» en `drawLinks`**: si la predicción está visible
  (`policy.chordName || policy.chordGrip`) y una nota pertenece a un segmento de acorde, se
  suprimen los conectores entre cuerdas y los arcos normales; sólo se conservan los enlaces con
  técnica real (`slide`, `hammer`, `pull`). Fuera de acordes, o con `ACORDE: Ocultar`, los arcos
  y conectores vuelven tal cual. Si no hay acorde detectado no se dibuja ningún overlay.
- **Política por perfil/guía** (`visualPolicy`):
  - Aprender: nombre + grip + grados.
  - Estudiar: nombre + grip (sin grados).
  - Pro: sólo nombre (sin grip).
  - Medias: sin grados. Mínimas: sólo nombre. Solo audio: sin capa de acorde.
  - Ajuste `ACORDE: Mostrar / Ocultar` en `⚙ Ajustes` y `localStorage['gb:fretboard'].chords`.

### 5. Rendimiento

- Inferencia en Wasm una vez por carga de pista (`gb_fretboard_plan`): O(compases × plantillas)
  con eventos ya ordenados; sin trabajo por frame.
- En render: consulta O(nº segmentos) + voicing cacheado; los pasajes de acorde dibujan menos
  elementos (sin arcos ni chispas). Sin asignaciones pesadas por frame.

## Pruebas

- **Blood** (`fretboard_tests.blood`): arpegio Cmaj7/B7 con *let ring* (tipo Art of Life),
  fusión de compases repetidos sin cruzar silencios, dos acordes por compás, power chord,
  `D/F#`, `Bdim`, `Dsus4`, rechazo de nota suelta / díada ambigua / cromatismo / silencio y
  protocolo `C` en `to_text` (8/8 en `guitarbook/fretboard`).
- **Node**: `web/tests/chord.test.mjs` (9 tests: parseo `C`, tabla de máscaras JS↔Blood,
  etiquetas/grados, `chordAt`, voicings Cmaj7/B7/parcial/Sol abierto/D5, mano estable,
  política visual) + `fretboard.test.mjs` (11) → 20/20.
- **LAB**: casos nuevos `chord-arpeggio`, `chord-block`, `chord-sweep`, `chord-power`,
  `chord-progression`, `chord-slash`, `chord-none`; pruebas visuales por píxeles de grip
  completo, ausencia de conectores rosas dentro del acorde, salto de cuerda suprimido,
  tonos predichos en arpegio parcial, Pro/Ocultar y restauración de arcos, cambio Cmaj7→B7 y
  melodía sin overlay.
- **Extremo a extremo**: `web/prueba_acordes.musicxml` (sintético, sin cifrado): arpegios
  Cmaj7/B7, dos acordes por compás (C→G) y D/F♯; el detector de Wasm produce los segmentos y el
  mástil los muestra.

## Límites conocidos

- Ritmo armónico soportado: un acorde por compás o dos (mitades). Tres o más cambios por compás
  se resuelven con la evidencia global del compás.
- No se leen todavía cifrados explícitos de MusicXML (`<harmony>`) ni diagramas GP; `source`
  queda reservado para que tengan prioridad cuando se añadan.
- El voicing usa afinación estándar (las alturas del detector salen de `midi` real, por lo que
  la detección funciona con afinaciones alternativas, pero el grip dibujado asume estándar).
- Un riff cromático o una melodía con muchos tonos de paso puede no detectarse (no se emite
  nada) o, si cubre un acorde extendido, etiquetarse con la plantilla más simple que lo explique.
- La digitación es una comodidad generada automáticamente; no es la del autor.