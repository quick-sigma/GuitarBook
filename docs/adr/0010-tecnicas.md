# ADR 0010 — Técnicas (modificadores): datos, audible y visual

- **Estado:** aceptado
- **Fecha:** 2026-12-28

## Contexto

Había flags y campos sueltos en `Note` (`flags: u16`, `bend_cents`, `slide_type`…), cada parser
los rellenaba a su manera y la UI/audio conocían bits concretos. Se pide una estructura fácil
de extender, con la representación audible y visual como subestructuras.

## Decisión — tres capas alrededor de una única estructura de datos

Todo vive en `packages/core/techniques.blood` (namespace `guitarbook.core`):

1. **Datos — `Modifiers`** (Copy): única fuente de verdad, con tipos cerrados por técnica:
   `Bend { cents, release }`, `SlideKind`, `TremoloSpeed`, `Trill { fret, period }`,
   `Pluck { Normal, Tap, Slap, Pop }` y booleanos (hammer, pull, harmonic, palm_mute, ghost,
   dead, accent, vibrato, staccato, let_ring). `Note.mods: Modifiers`. Solo esto construyen
   los adaptadores de formato. `Modifiers.merged(base, over)` combina beat + nota.
2. **Audible — `Modifiers.audible() -> Audible`**: qué debe sonar (bend/slide/trill/tremolo,
   vibrato y profundidad, `legato`, `gain_scale`, `gate`, `attack_scale`). Lo consume el
   sampler (directamente y vía `Modifiers.to_bits()` como protocolo de la línea `N`).
3. **Visual — `Modifiers.visual() -> Visual`**: qué marca se dibuja (`Legato` H/P,
   `Emphasis`, `Hold` P.M./L.R., bend, slide, vibrato, tremolo, trill, pluck…). Lo consume la
   vista (`technique_label` en `app.blood`); nunca decide cómo suena.

Añadir una técnica = añadir su dato en `Modifiers` + su regla en `audible()` + su marca en
`visual()` (y, si suena distinto, un caso en `web/soundfont.js`). Ni parsers ni vista cambian.

## Codificación real usada (sin inventar)

- **GP3–5** (`formats/gp_binary.blood`):
  - Nota flags: 0x40 acento, 0x02 heavy accent (GP5), 0x04 ghost, tipo 3 = dead.
  - GP4/5 nota efectos flags1: 0x01 bend (puntos: valor/25 = cuartos de tono → cents = ×50;
    release si la curva baja del máximo), 0x02 hammer/pull, 0x08 let-ring, 0x10 grace.
  - GP4/5 nota efectos flags2: 0x01 staccato, 0x02 palm mute, 0x04 tremolo picking (+byte
    1/2/3 = corchea/semicorchea/fusa), 0x08 slide (+byte: GP5 bits 1/2/4/8/16/32 =
    shift/legato/out-down/out-up/into-below/into-above; GP4 1..4,-1,-2), 0x10 harmonic
    (GP5: tipos 2 y 3 leen bytes extra), 0x20 trill (traste + periodo 1/2/3), 0x40 vibrato.
  - GP3: {0x01 bend, 0x02 hammer/pull, 0x04 slide=shift, 0x08 let-ring, 0x10 grace}.
  - Beat: armónico (0x04/0x08 GP3), vibrato (GP3 0x01; GP4/5 0x02), tap/slap/pop (GP3 f2
    1/2/3; GP4/5 slapEffect 1/2/3) se fusionan en todas las notas del beat.
- **MusicXML** (`formats/musicxml.blood`): technical (`hammer-on`, `pull-off`, `slide`,
  `tap`, `harmonic`, `bend/bend-alter` + `release`), ornaments (`trill-mark`/`trill`,
  `tremolo` 1/2/3+ rayas, `wavy-line` start/continue → vibrato) y articulations
  (`staccato`, `accent`/`strong-accent`), `let-ring`.

## Render (vista)

`note.mods.visual()` → etiqueta compacta sobre la nota: bend `↑½`/`↑↓1` (¼=50 c, ½=100 c,
1=200 c…), vibrato `~`, slide `/` o `\` (dirección según el siguiente traste o el tipo),
H/P según la dirección al siguiente traste de la misma cuerda, tremolo `///`, trill `tr`,
tap/slap/pop `T/S/P`, `P.M.`, `L.R.`, `>`, `·`, armónico `◇`, ghost `(n)` y dead `x`.

## Audio (sampler)

`startVoice` + scheduler JS: bend = rampa de `playbackRate` (con regreso si release);
slide legato/shift = arranca en la altura de la nota anterior y desliza; slide out/in =
rampa final/inicial; vibrato = LFO 5.5 Hz ±28 cents sobre `detune`; H/P/tap = ataque ligado
(30 % del ataque, -8 % ganancia); palm mute = compuerta 0.13 s y -22 %; staccato = 40 % de
duración; let ring = ×1.5; acento ×1.25; ghost ×0.55; dead ×0.4 y 60 ms; tremolo picking se
expande en N ataques según subdivisión y tempo del beat; trill alterna el traste con
semicorcheas; trill/tremolo giran alrededor de la duración del beat.

## Pendiente / límites conocidos

- GPX (.gpx/.gp) y MXL aún no tienen adaptador; el modelo ya está listo para recibirlos.
- Armónicos: suenan con la altura del traste pulsado (no se recalcula la altura real del
  armónico natural en todos los trastes).
- Palm mute no es un elemento estándar de MusicXML (solo GP); se leerá cuando llegue GPX.
