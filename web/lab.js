'use strict'
// GuitarBook LAB — pruebas automáticas (modelo + píxeles), escenario interactivo (motor real
// con reloj/audio simulados) y galería visual de todas las técnicas y casos límite.

import {
  parsePlan, buildLinks, computeGeometry, computeHand, fingerOf, ghostTier, makeWindows,
  normalizeSettings, visualPolicy, measureAt, loopMarkA, loopMarkB, applyCalibration, nextAutoBpm,
  sceneActive, PROFILES, STR_COLORS, C_BEND, C_HARM, C_TAP, C_CROSS, C_HAND, C_CHORD, TAU,
  chordMask, chordLabel, degreeLabel, chordAt, chordForNoteStart, chordVoicing, handFromVoicing,
  F_HAMMER, F_PULL, F_SLIDE, F_BEND, F_HARMONIC, F_PALM, F_GHOST, F_ACCENT, F_VIBRATO, F_TREMOLO,
  F_TAP, F_SLAP, F_POP, F_STACCATO, F_LETRING, F_DEAD, F_TRILL,
} from './fretboard-model.js'
import { renderSnapshot } from './fretboard-render.js'
import { initFretboard } from './fretboard.js'

const TUNING = [64, 59, 55, 50, 45, 40]
const midiOf = (s, f) => TUNING[s] + f

function note(start, end, s, f, flags, extra) {
  return Object.assign({ start, end, s, f, flags: flags || 0, midi: midiOf(s, f), bend: 0, bendRel: 0, slide: 0, trem: 0, trill: 0, bpm: 100 }, extra || {})
}
function makePlan(notes, measures, chords) {
  const lines = ['H 0 ' + notes.length]
  for (const n of notes) {
    lines.push(['N', n.start, n.end, n.s, n.f, n.midi, n.flags, n.bend || 0, n.bendRel ? 1 : 0, n.slide || 0, n.trem || 0, n.trill || 0, n.bpm || 100].join(' '))
  }
  for (const m of measures) lines.push('P ' + m[0] + ' ' + m[1])
  for (const c of (chords || [])) {
    const mask = c.mask !== undefined ? c.mask : chordMask(c.root, c.quality)
    lines.push(['C', c.start, c.end, c.root, c.quality, c.bass, c.conf === undefined ? 96 : c.conf, c.source || 0, mask].join(' '))
  }
  return lines.join('\n')
}
function planFrom(notes, measures, chords) {
  let end = 0
  for (const n of notes) if (n.end > end) end = n.end
  if (!measures || !measures.length) measures = [[0, end]]
  if (measures[measures.length - 1][1] < end) measures = measures.concat([[measures[measures.length - 1][1], end]])
  return makePlan(notes, measures, chords)
}

// Arpegio de semicorcheas con let ring tipo Art of Life: Cmaj7 ↔ B7 (sin cifrado en la tab;
// las líneas C representan la salida del detector de acordes de Blood).
function buildArtArpeggio() {
  const step = 150
  const cS = [4, 3, 2, 1, 0], cF = [3, 2, 0, 0, 0], cM = [48, 52, 55, 59, 64]
  const bS = [4, 3, 2, 1, 0], bF = [2, 1, 2, 0, 2], bM = [47, 51, 57, 59, 66]
  const order = [0, 1, 2, 3, 4, 3, 2, 1]
  const notes = []
  const pushPat = (base, ss, ff, mm) => {
    for (let k = 0; k < 16; k++) {
      const i = order[k % 8]
      notes.push(note(base + k * step, base + k * step + step, ss[i], ff[i], F_LETRING, { midi: mm[i], bpm: 100 }))
    }
  }
  pushPat(0, cS, cF, cM)
  pushPat(2400, bS, bF, bM)
  pushPat(4800, cS, cF, cM)
  pushPat(7200, bS, bF, bM)
  const measures = [[0, 2400], [2400, 4800], [4800, 7200], [7200, 9600]]
  const chords = [
    { start: 0, end: 2400, root: 0, quality: 10, bass: 0, conf: 97 },
    { start: 2400, end: 4800, root: 11, quality: 9, bass: 11, conf: 97 },
    { start: 4800, end: 7200, root: 0, quality: 10, bass: 0, conf: 97 },
    { start: 7200, end: 9600, root: 11, quality: 9, bass: 11, conf: 97 },
  ]
  return { text: planFrom(notes, measures, chords), duration: 9600, measures, chords, notes }
}

// ————————————————————————————— casos (escenario + galería) —————————————————————————————

const CASES = [
  {
    id: 'frase', label: 'Frase completa', bpm: 100, preview: 1500,
    desc: '12 tiempos con todas las técnicas: ligado, vibrato, bend-release, slide+trémolo, tap+acento, armónico, trill, palm mute, acorde, slide, let ring + ghost y salto de cuerda.',
    build() {
      const b = 600
      const notes = [
        note(0, 1 * b, 0, 0, F_HAMMER),
        note(1 * b, 2 * b, 0, 3, F_HAMMER | F_VIBRATO),
        note(2 * b, 3 * b, 0, 7, F_BEND, { bend: 150, bendRel: 1 }),
        note(3 * b, 4 * b, 1, 3, F_SLIDE | F_TREMOLO, { slide: 2, trem: 3 }),
        note(4 * b, 5 * b, 0, 12, F_TAP | F_ACCENT),
        note(5 * b, 6 * b, 0, 7, F_HARMONIC | F_STACCATO),
        note(6 * b, 7 * b, 0, 3, F_TRILL, { trill: 5 }),
        note(7 * b, 8 * b, 2, 5, F_PALM),
        note(8 * b, 9 * b, 2, 5, F_HAMMER),
        note(8 * b, 9 * b, 3, 7, 0),
        note(9 * b, 10 * b, 2, 8, F_SLIDE, { slide: 1 }),
        note(10 * b, 11 * b, 5, 0, F_LETRING | F_ACCENT),
        note(10 * b, 11 * b, 0, 0, F_GHOST),
        note(11 * b, 12 * b, 4, 2, 0),
      ]
      return { text: planFrom(notes, [[0, 2400], [2400, 4800], [4800, 7200]]), duration: 7200, measures: [[0, 2400], [2400, 4800], [4800, 7200]] }
    },
  },
  {
    id: 'bend', label: 'Bend + release', bpm: 100, preview: 520,
    desc: 'Bend de 1 tono con release: la cuerda se deforma, sube el punto de altura y regresa.',
    build() { return { text: planFrom([note(0, 1400, 1, 7, F_BEND, { bend: 200, bendRel: 1 })], [[0, 1400]]), duration: 1400 } },
  },
  {
    id: 'hammer', label: 'Hammer / pull-off', bpm: 120, preview: 650,
    desc: 'Ligado 0→3 (H) y 3→0 (P) sobre la 1.ª cuerda con arcos etiquetados.',
    build() { return { text: planFrom([note(0, 500, 0, 0, F_HAMMER), note(500, 1000, 0, 3, F_HAMMER), note(1000, 1500, 0, 0, F_PULL)], [[0, 1500]]), duration: 1500 } },
  },
  {
    id: 'slide', label: 'Slide', bpm: 100, preview: 320,
    desc: 'Slide shift 5→8 (arco ámbar “slide”) y slide legato 8→10.',
    build() { return { text: planFrom([note(0, 600, 2, 5, F_SLIDE, { slide: 1 }), note(600, 1200, 2, 8, F_SLIDE, { slide: 1 }), note(1200, 1800, 2, 10, F_SLIDE, { slide: 2 })], [[0, 1800]]), duration: 1800 } },
  },
  {
    id: 'armonico', label: 'Armónicos', bpm: 100, preview: 300,
    desc: 'Armónicos en rombo violeta (trastes 12 y 7).',
    build() { return { text: planFrom([note(0, 700, 0, 12, F_HARMONIC), note(700, 1400, 1, 7, F_HARMONIC)], [[0, 1400]]), duration: 1400 } },
  },
  {
    id: 'tap', label: 'Tap + acento', bpm: 100, preview: 260,
    desc: 'Tapping con doble anillo rosa, badge T y chevron de acento.',
    build() { return { text: planFrom([note(0, 600, 0, 12, F_TAP | F_ACCENT), note(600, 1200, 0, 7, F_TAP)], [[0, 1200]]), duration: 1200 } },
  },
  {
    id: 'trill', label: 'Trill', bpm: 120, preview: 900,
    desc: 'Trill 5↔7: el traste alterno pulsa cada corchea (250 ms a 120 BPM).',
    build() { return { text: planFrom([note(0, 1500, 0, 5, F_TRILL, { trill: 7 })], [[0, 1500]]), duration: 1500 } },
  },
  {
    id: 'palm', label: 'Palm · staccato · ghost · dead', bpm: 100, preview: 1300,
    desc: 'Palm mute (barra), staccato (punto), ghost (n) y dead (×).',
    build() {
      const notes = [note(0, 500, 2, 3, F_PALM), note(500, 1000, 2, 5, F_STACCATO), note(1000, 1500, 2, 7, F_GHOST), note(1500, 2000, 2, 8, F_DEAD)]
      return { text: planFrom(notes, [[0, 2000]]), duration: 2000 }
    },
  },
  {
    id: 'tremolo', label: 'Trémolo picking', bpm: 100, preview: 300,
    desc: 'Trémolo (badge ///) sobre la 3.ª cuerda.',
    build() { return { text: planFrom([note(0, 1000, 2, 7, F_TREMOLO, { trem: 2 })], [[0, 1000]]), duration: 1000 } },
  },
  {
    id: 'vibrato', label: 'Vibrato', bpm: 100, preview: 660,
    desc: 'Vibrato: onda de 5.5 Hz sobre la cuerda y badge ~.',
    build() { return { text: planFrom([note(0, 1300, 0, 8, F_VIBRATO)], [[0, 1300]]), duration: 1300 } },
  },
  {
    id: 'repeat', label: 'Repetición misma cuerda', bpm: 120, preview: 260,
    desc: 'Tres notas iguales (cuerda 1 al aire): la que viene se anuncia con anillo alrededor de la activa y etiqueta circular.',
    build() { return { text: planFrom([note(0, 500, 0, 0, 0), note(500, 1000, 0, 0, 0), note(1000, 1500, 0, 0, 0)], [[0, 1500]]), duration: 1500 } },
  },
  {
    id: 'cross', label: 'Salto de cuerda', bpm: 100, preview: 320,
    desc: 'Melodía que salta de la 1.ª a la 5.ª cuerda: conector discontinuo rosa.',
    build() { return { text: planFrom([note(0, 500, 0, 3, 0), note(500, 1000, 4, 2, 0), note(1000, 1500, 2, 5, 0)], [[0, 1500]]), duration: 1500 } },
  },
  {
    id: 'chord', label: 'Acorde + let ring', bpm: 100, preview: 420,
    desc: 'Acorde con cuerdas 2–4, let ring (halo discontinuo) y salto al siguiente acorde.',
    build() {
      const notes = [note(0, 1200, 1, 5, F_LETRING), note(0, 1200, 2, 7, F_LETRING), note(0, 1200, 3, 7, F_LETRING), note(1200, 2400, 0, 3, 0), note(1200, 2400, 1, 5, 0)]
      return { text: planFrom(notes, [[0, 2400]]), duration: 2400 }
    },
  },
  {
    id: 'rest', label: 'Silencio largo', bpm: 100, preview: 1700,
    desc: 'Nota, 2,6 s de silencio y otra nota: sin elementos en la ventana visible el bucle no repinta.',
    build() { return { text: planFrom([note(0, 400, 0, 3, 0), note(3000, 3400, 0, 5, 0)], [[0, 1700], [1700, 3400]]), duration: 3400 } },
  },
  {
    id: 'chord-arpeggio', label: 'Acorde: arpegio Cmaj7 ↔ B7', bpm: 100, preview: 520,
    desc: 'Arpegio de semicorcheas con let ring (tipo Art of Life) sin cifrar: el detector infiere Cmaj7 y B7; el mástil muestra el grip completo (R, 3, 5, 7) y las notas se encienden encima, sin flechas.',
    build() { return buildArtArpeggio() },
  },
  {
    id: 'chord-block', label: 'Acorde: bloque C → Am', bpm: 100, preview: 300,
    desc: 'Acordes en bloque sin cifrar (Do mayor x32010 → La menor x02210): grip completo y nombre del acorde.',
    build() {
      const notes = [
        note(0, 900, 4, 3, 0, { midi: 48 }), note(0, 900, 3, 2, 0, { midi: 52 }), note(0, 900, 2, 0, 0, { midi: 55 }), note(0, 900, 1, 1, 0, { midi: 60 }), note(0, 900, 0, 0, 0, { midi: 64 }),
        note(1000, 1900, 4, 0, 0, { midi: 45 }), note(1000, 1900, 3, 2, 0, { midi: 52 }), note(1000, 1900, 2, 2, 0, { midi: 57 }), note(1000, 1900, 1, 1, 0, { midi: 60 }), note(1000, 1900, 0, 0, 0, { midi: 64 }),
      ]
      const chords = [{ start: 0, end: 1000, root: 0, quality: 0, bass: 0, conf: 99 }, { start: 1000, end: 2000, root: 9, quality: 1, bass: 9, conf: 99 }]
      return { text: planFrom(notes, [[0, 1000], [1000, 2000]], chords), duration: 2000 }
    },
  },
  {
    id: 'chord-sweep', label: 'Acorde: sweep picking (D)', bpm: 100, preview: 230,
    desc: 'Sweep picking de Re mayor (D–F♯–A–D–A–F♯) sin cifrar: el acorde aparece completo mientras las notas caen una a una.',
    build() {
      const seq = [[4, 5, 50], [3, 4, 54], [2, 2, 57], [1, 3, 62], [2, 2, 57], [3, 4, 54]]
      const notes = seq.map((x, k) => note(k * 180, k * 180 + 180, x[0], x[1], 0, { midi: x[2] }))
      const chords = [{ start: 0, end: 1200, root: 2, quality: 0, bass: 2, conf: 98 }]
      return { text: planFrom(notes, [[0, 1200]], chords), duration: 1200 }
    },
  },
  {
    id: 'chord-power', label: 'Acorde: power chord G5', bpm: 100, preview: 220,
    desc: 'Sólo raíz + quinta (G–D–G): el detector lo etiqueta como G5 (calidad abierta, confianza menor) sin inventar mayor/menor.',
    build() {
      const notes = [note(0, 1000, 5, 3, 0, { midi: 43 }), note(0, 1000, 4, 5, 0, { midi: 50 }), note(0, 1000, 3, 5, 0, { midi: 55 })]
      const chords = [{ start: 0, end: 1000, root: 7, quality: 2, bass: 7, conf: 84 }]
      return { text: planFrom(notes, [[0, 1000]], chords), duration: 1000 }
    },
  },
  {
    id: 'chord-progression', label: 'Acorde: progresión C–G–Am–F', bpm: 100, preview: 1500,
    desc: 'Cuatro compases, un acorde por compás: Do, Sol, La menor y Fa. El chip y el grip cambian al cambiar de compás.',
    build() {
      const mk = (t0, list, mi) => list.map(x => note(t0, t0 + 800, x[0], x[1], 0, { midi: x[2] }))
      const notes = [
        ...mk(0, [[4, 3, 48], [3, 2, 52], [2, 0, 55]]),
        ...mk(1000, [[5, 3, 43], [4, 2, 47], [3, 0, 50]]),
        ...mk(2000, [[4, 0, 45], [1, 1, 60], [0, 0, 64]]),
        ...mk(3000, [[5, 1, 41], [4, 3, 48], [2, 2, 57]]),
      ]
      const chords = [
        { start: 0, end: 1000, root: 0, quality: 0, bass: 0, conf: 99 },
        { start: 1000, end: 2000, root: 7, quality: 0, bass: 7, conf: 99 },
        { start: 2000, end: 3000, root: 9, quality: 1, bass: 9, conf: 99 },
        { start: 3000, end: 4000, root: 5, quality: 0, bass: 5, conf: 99 },
      ]
      return { text: planFrom(notes, [[0, 1000], [1000, 2000], [2000, 3000], [3000, 4000]], chords), duration: 4000 }
    },
  },
  {
    id: 'chord-slash', label: 'Acorde: inversión D/F♯', bpm: 100, preview: 300,
    desc: 'Re mayor con Fa♯ en el bajo (F♯–D–A): se etiqueta D/F♯ y el grip respeta el bajo.',
    build() {
      const notes = [note(0, 900, 5, 2, 0, { midi: 42 }), note(0, 900, 3, 0, 0, { midi: 50 }), note(0, 900, 2, 2, 0, { midi: 57 })]
      const chords = [{ start: 0, end: 1000, root: 2, quality: 0, bass: 6, conf: 97 }]
      return { text: planFrom(notes, [[0, 1000]], chords), duration: 1000 }
    },
  },
  {
    id: 'chord-none', label: 'Melodía sin acorde (N.C.)', bpm: 100, preview: 330,
    desc: 'Melodía de tres notas sin acorde detectable: no se dibuja ningún overlay de acorde y se mantienen los arcos/conectores melódicos.',
    build() {
      const notes = [note(0, 400, 0, 3, 0, { midi: 67 }), note(400, 800, 4, 2, 0, { midi: 47 }), note(800, 1200, 2, 5, 0, { midi: 60 })]
      return { text: planFrom(notes, [[0, 1200]]), duration: 1200 }
    },
  },
]
const caseById = (id) => CASES.find(c => c.id === id) || CASES[0]

// ————————————————————————————— utilidades de píxeles —————————————————————————————

function hexRgb(hex) {
  const h = hex.charAt(0) === '#' ? hex.slice(1) : hex
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}
function regionOf(x0, y0, x1, y1, w, h) {
  return { x0: Math.max(0, Math.floor(x0)), y0: Math.max(0, Math.floor(y0)), x1: Math.min(w, Math.ceil(x1)), y1: Math.min(h, Math.ceil(y1)) }
}
function countColor(img, hex, tol, reg) {
  const [r0, g0, b0] = hexRgb(hex)
  let n = 0
  for (let y = reg.y0; y < reg.y1; y++) {
    for (let x = reg.x0; x < reg.x1; x++) {
      const i = (y * img.w + x) * 4
      if (img.data[i + 3] < 80) continue
      if (Math.abs(img.data[i] - r0) <= tol && Math.abs(img.data[i + 1] - g0) <= tol && Math.abs(img.data[i + 2] - b0) <= tol) n++
    }
  }
  return n
}
// "Menta" del acorde: verde claramente dominante sobre rojo y azul (excluye cian, ámbar, rosa y texto claro).
function countMint(img, reg) {
  let n = 0
  for (let y = reg.y0; y < reg.y1; y++) {
    for (let x = reg.x0; x < reg.x1; x++) {
      const i = (y * img.w + x) * 4
      const a = img.data[i + 3], r = img.data[i], g = img.data[i + 1], b = img.data[i + 2]
      if (a > 40 && g > 105 && r < g * 0.72 && g - b > 14) n++
    }
  }
  return n
}
// "Rosa" de conector entre cuerdas (C_CROSS): rojo y azul altos, verde bajo. Excluye morado (#c39bff) y ámbar.
function countPink(img, reg) {
  let n = 0
  for (let y = reg.y0; y < reg.y1; y++) {
    for (let x = reg.x0; x < reg.x1; x++) {
      const i = (y * img.w + x) * 4
      const a = img.data[i + 3], r = img.data[i], g = img.data[i + 1], b = img.data[i + 2]
      if (a > 150 && r > 170 && g < 175 && b > 135 && r - g > 65 && b - g > 30) n++
    }
  }
  return n
}
function countVisible(img, reg) {
  let n = 0
  for (let y = reg.y0; y < reg.y1; y++) for (let x = reg.x0; x < reg.x1; x++) { if (img.data[(y * img.w + x) * 4 + 3] > 30) n++ }
  return n
}
function diffPixels(a, b, reg) {
  let n = 0
  for (let y = reg.y0; y < reg.y1; y++) {
    for (let x = reg.x0; x < reg.x1; x++) {
      const i = (y * a.w + x) * 4
      const d = Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) + Math.abs(a.data[i + 3] - b.data[i + 3])
      if (d > 24) n++
    }
  }
  return n
}
const W = 900, H = 212
function shot(planText, pos, opts) {
  const cv = document.createElement('canvas')
  const o = Object.assign({ w: W, h: H, dpr: 1, profile: 'aprender', mode: 'ver', guidance: 'full', stateNum: 2, trackName: 'TEST', bpm: 120 }, opts || {})
  const res = renderSnapshot(cv, planText, pos, o)
  const c = cv.getContext('2d')
  const id = c.getImageData(0, 0, cv.width, cv.height)
  return { cv, res, img: { data: id.data, w: id.width, h: id.height }, g: res.geometry }
}
function check(cond, msg) { if (!cond) throw new Error(msg || 'condición falsa') }

// ————————————————————————————— pruebas —————————————————————————————

const TESTS = [
  {
    name: 'modelo: parsePlan + buildLinks (acordes y saltos)', fn() {
      const p = parsePlan(planFrom([note(0, 100, 2, 5, F_HAMMER), note(0, 100, 0, 3, 0), note(100, 200, 0, 7, F_HAMMER), note(200, 300, 1, 8, 0)], [[0, 100], [100, 200], [200, 300]]))
      check(p.notes.length === 4 && p.measures.length === 3, 'parse')
      const L = buildLinks(p.notes)
      // Tras ordenar: [0]=s0 f3@0, [1]=s2 f5@0, [2]=s0 f7@100, [3]=s1 f8@200
      check(L.nextSame[0] === 2, 'cadena misma cuerda')
      check(L.crossNext[1] === 2 && L.crossNext[2] === 3, 'salto de cuerda')
      check(p.notes[1].hammer && p.notes[1].name === 'C4', 'flags/nota')
    },
  },
  {
    name: 'modelo: geometría de 24 trastes y spacing', fn() {
      const g = computeGeometry(1000, 212)
      check(g.edges.length === 25 && g.edges[0] === g.nutX, '24 trastes')
      for (let i = 1; i < 25; i++) check(g.edges[i] > g.edges[i - 1], 'creciente')
      check((g.edges[1] - g.edges[0]) > (g.edges[24] - g.edges[23]) && g.xFret(0) === g.openX, 'spacing')
      check(g.yString(0) < g.yString(5) && g.digitY > g.sBot, 'cuerdas/dedos')
    },
  },
  {
    name: 'modelo: perfiles, guía y orden de ventanas', fn() {
      const pro = visualPolicy({ profile: 'pro' })
      check(pro.hand === 'none' && pro.legend === false && pro.hint === 'minimal', 'pro')
      const audio = visualPolicy({ guidance: 'audio' })
      check(!audio.ghosts && !audio.links && !audio.activeBadges && audio.hint === 'none', 'audio')
      const esc = visualPolicy({ mode: 'escuchar' })
      check(esc.lead <= 0.95 && esc.far === false, 'escuchar')
      for (const pr of Object.keys(PROFILES)) for (const gd of ['full', 'media', 'minima', 'audio']) {
        const p = visualPolicy({ profile: pr, guidance: gd })
        check(p.near <= p.mid + 1e-9 && p.mid <= p.lead + 1e-9, 'orden ' + pr + '/' + gd)
      }
    },
  },
  {
    name: 'modelo: ventanas en tiempo real y ghosts por velocidad', fn() {
      const p = visualPolicy({ profile: 'aprender' })
      const w15 = makeWindows(p, 1.5)
      check(ghostTier(690, w15) === 2 && ghostTier(691, w15) === 1 && ghostTier(2850, w15) === 0 && ghostTier(2851, w15) === -1, 'tiers 1.5x')
      const w05 = makeWindows(p, 0.5)
      check(ghostTier(230, w05) === 2 && ghostTier(231, w05) === 1, 'tiers 0.5x')
    },
  },
  {
    name: 'modelo: mano izquierda (4 trastes) y digitación', fn() {
      const notes = parsePlan(planFrom([note(0, 400, 0, 5, 0), note(300, 700, 1, 8, 0)], [[0, 700]])).notes
      const hand = computeHand(notes, 100, 650)
      check(hand && hand.start === 5 && hand.end === 8 && hand.activeFrets[5], 'ventana')
      check(fingerOf(notes[0], hand) === 1 && fingerOf(notes[1], hand) === 4 && fingerOf({ f: 0 }, hand) === 0, 'dedos')
      check(computeHand(parsePlan(planFrom([note(0, 300, 0, 0, 0)])).notes, 100, 650) === null, 'solo al aire')
    },
  },
  {
    name: 'modelo: loop A–B, auto-tempo, sync y ajustes', fn() {
      const plan = { measures: [{ start: 0, end: 1000 }, { start: 1000, end: 2000 }, { start: 2000, end: 3000 }] }
      check(loopMarkA(plan, 1500) === 1000 && loopMarkB(plan, 1500, 1000) === 3000 && loopMarkB(plan, 2500, 1000) === 3000, 'marcas loop')
      check(measureAt(plan.measures, 2500).index === 2, 'measureAt')
      check(nextAutoBpm(120, 5) === 125 && nextAutoBpm(298, 5) === 300 && nextAutoBpm(50, 0) === 50, 'auto bpm')
      check(applyCalibration(1000, 25) === 975 && applyCalibration(1000, -25) === 1025, 'sync')
      check(normalizeSettings({ calibMs: 999 }).calibMs === 150 && normalizeSettings({ profile: 'x' }).profile === 'aprender', 'settings')
      check(sceneActive([{ start: 1000, end: 1500 }], 2000, { lead: 1900, trail: 300 }, false) === false, 'idle')
    },
  },
  {
    name: 'visual: nota activa visible en su traste', fn() {
      const s = shot(planFrom([note(0, 500, 0, 5, 0)]), 100)
      const x = s.g.xFret(5), y = s.g.yString(0)
      check(countColor(s.img, STR_COLORS[0], 30, regionOf(x - 8, y - 8, x + 8, y + 8, W, H)) > 40, 'marcador activo')
      check(countColor(s.img, STR_COLORS[0], 30, regionOf(s.g.xFret(15) - 8, y - 8, s.g.xFret(15) + 8, y + 8, W, H)) < 4, 'no hay nota en traste 15')
    },
  },
  {
    name: 'visual: bend deforma la cuerda con trayectoria ámbar', fn() {
      const bend = shot(planFrom([note(0, 1400, 1, 7, F_BEND, { bend: 150, bendRel: 1 })]), 450)
      const plain = shot(planFrom([note(0, 1400, 1, 7, 0)]), 450)
      const x = bend.g.xFret(7), y = bend.g.yString(1)
      const reg = regionOf(x - 24, y - 30, x + 38, y + 2, W, H)
      check(countColor(bend.img, C_BEND, 50, reg) > 10, 'ámbar de bend')
      check(countColor(plain.img, C_BEND, 50, reg) === 0, 'sin ámbar en nota normal')
    },
  },
  {
    name: 'visual: armónico en rombo violeta', fn() {
      const harm = shot(planFrom([note(0, 600, 0, 12, F_HARMONIC)]), 150)
      const plain = shot(planFrom([note(0, 600, 0, 12, 0)]), 150)
      const x = harm.g.xFret(12), y = harm.g.yString(0)
      const reg = regionOf(x - 11, y - 11, x + 11, y + 11, W, H)
      check(countColor(harm.img, C_HARM, 34, reg) > 40, 'rombo violeta')
      check(countColor(plain.img, C_HARM, 34, reg) < 3, 'nota normal sin violeta')
    },
  },
  {
    name: 'visual: tap con doble anillo rosa', fn() {
      const tap = shot(planFrom([note(0, 600, 0, 7, F_TAP)]), 150)
      const plain = shot(planFrom([note(0, 600, 0, 7, 0)]), 150)
      const x = tap.g.xFret(7), y = tap.g.yString(0)
      const reg = regionOf(x - 16, y - 16, x + 16, y + 16, W, H)
      check(countColor(tap.img, C_TAP, 50, reg) > 8, 'anillo rosa')
      check(countColor(plain.img, C_TAP, 50, reg) === 0, 'sin rosa normal')
    },
  },
  {
    name: 'visual: perfil Pro oculta leyenda; Aprender la muestra', fn() {
      const txt = planFrom([note(0, 1200, 0, 3, 0)], [[0, 1200]])
      const apr = shot(txt, 200, { profile: 'aprender' })
      const pro = shot(txt, 200, { profile: 'pro' })
      const reg = regionOf(10, H - 24, 430, H - 1, W, H)
      check(countVisible(apr.img, reg) > 200, 'leyenda en Aprender')
      check(countVisible(pro.img, reg) === 0, 'leyenda oculta en Pro')
    },
  },
  {
    name: 'visual: guía Solo audio oculta fantasmas y arcos', fn() {
      const txt = planFrom([note(0, 300, 0, 3, 0), note(300, 600, 2, 5, 0)], [[0, 600]])
      const full = shot(txt, 150, { guidance: 'full' })
      const aud = shot(txt, 150, { guidance: 'audio' })
      const only = shot(planFrom([note(0, 300, 0, 3, 0)], [[0, 300]]), 150, { guidance: 'audio' })
      const g = full.g, x = g.xFret(5), y = g.yString(2)
      const reg = regionOf(x - 16, y - 16, x + 16, y + 16, W, H)
      check(diffPixels(full.img, aud.img, reg) > 20, 'fantasma visible con ayuda completa')
      check(diffPixels(aud.img, only.img, reg) === 0, 'fantasma oculto en Solo audio')
    },
  },
  {
    name: 'visual: 3 niveles de anticipación (lejos < medio < cerca)', fn() {
      const mk = (start) => shot(planFrom([note(start, start + 300, 2, 5, 0)], [[0, 2500]]), 0)
      const base = shot(planFrom([note(5000, 5300, 2, 5, 0)], [[0, 2500]]), 0, { guidance: 'audio' })
      const far = mk(1500), mid = mk(750), near = mk(250)
      const x = far.g.xFret(5), y = far.g.yString(2)
      const reg = regionOf(x - 18, y - 18, x + 18, y + 18, W, H)
      const cf = diffPixels(far.img, base.img, reg), cm = diffPixels(mid.img, base.img, reg), cn = diffPixels(near.img, base.img, reg)
      check(cf > 0, 'lejano dibuja arco')
      check(cf < cm && cm < cn, 'lejos(' + cf + ') < medio(' + cm + ') < cerca(' + cn + ')')
    },
  },
  {
    name: 'visual: arco en misma cuerda y conector entre cuerdas', fn() {
      const same = shot(planFrom([note(0, 400, 0, 3, 0), note(400, 800, 0, 7, 0)], [[0, 800]]), 250)
      const g = same.g, y0 = g.yString(0)
      const mx = (g.xFret(3) + g.xFret(7)) / 2
      const regArc = regionOf(mx - 30, y0 - 14, mx + 30, y0 - 3, W, H)
      check(countVisible(same.img, regArc) > 3, 'arco misma cuerda visible')
      check(countColor(same.img, C_CROSS, 60, regionOf(mx - 30, y0 - 14, mx + 30, y0 - 3, W, H)) === 0, 'sin rosa en misma cuerda')
      const cross = shot(planFrom([note(0, 400, 0, 3, 0), note(400, 800, 4, 2, 0)], [[0, 800]]), 250)
      const gc = cross.g
      const regCross = regionOf(gc.xFret(2) - 12, gc.yString(0) + 14, gc.xFret(3) + 20, gc.yString(4) - 4, W, H)
      check(countColor(cross.img, C_CROSS, 70, regCross) > 3, 'conector rosa entre cuerdas')
    },
  },
  {
    name: 'visual: banda de mano y dedos 1–4 (Aprender sí, Pro no)', fn() {
      const txt = planFrom([note(0, 500, 1, 5, 0)], [[0, 500]])
      const apr = shot(txt, 100, { profile: 'aprender' })
      const pro = shot(txt, 100, { profile: 'pro' })
      const base = shot(txt, 100, { profile: 'pro', guidance: 'audio' })
      const g = apr.g
      const reg = regionOf(g.edges[4] - 2, g.digitY - 7, g.edges[8] + 2, g.digitY + 7, W, H)
      check(diffPixels(apr.img, base.img, reg) > 25, 'dedos/banda visibles en Aprender')
      check(diffPixels(pro.img, base.img, reg) === 0, 'sin dedos en Pro')
    },
  },
  {
    name: 'visual: trill marca el traste alterno', fn() {
      const tr = shot(planFrom([note(0, 1500, 0, 5, F_TRILL, { trill: 7, bpm: 120 })], [[0, 1500]]), 300, { bpm: 120 })
      const plain = shot(planFrom([note(0, 1500, 0, 5, 0)], [[0, 1500]]), 300, { bpm: 120 })
      const g = tr.g, x = g.xFret(7), y = g.yString(0)
      const reg = regionOf(x - 9, y - 9, x + 9, y + 9, W, H)
      check(countColor(tr.img, STR_COLORS[0], 34, reg) > 20, 'traste alterno iluminado')
      check(countColor(plain.img, STR_COLORS[0], 34, reg) < 4, 'sin traste alterno en nota normal')
    },
  },
  {
    name: 'visual: repetición misma cuerda anuncia la siguiente', fn() {
      const rep = shot(planFrom([note(0, 500, 0, 0, 0), note(500, 1000, 0, 0, 0)], [[0, 1000]]), 260, { bpm: 120 })
      const one = shot(planFrom([note(0, 500, 0, 0, 0)], [[0, 500]]), 260, { bpm: 120 })
      const g = rep.g, x = g.xFret(0), y = g.yString(0)
      const reg = regionOf(x - 27, y - 27, x + 27, y + 27, W, H)
      check(diffPixels(rep.img, one.img, reg) > 20, 'anillo/etiqueta de repetición')
    },
  },
  {
    name: 'modelo: acordes (etiquetas, grados, grip, mano estable)', fn() {
      check(chordLabel({ root: 0, quality: 10, bass: 0 }) === 'Cmaj7' && chordLabel({ root: 2, quality: 0, bass: 6 }) === 'D/F#' && chordLabel({ root: 11, quality: 9, bass: 11 }) === 'B7', 'etiquetas')
      check(degreeLabel(4, { root: 0, quality: 10 }) === '3' && degreeLabel(11, { root: 0, quality: 10 }) === '7' && degreeLabel(2, { root: 0, quality: 15 }) === '9', 'grados')
      check(chordMask(0, 10) === 2193 && chordMask(11, 9) === 2632, 'máscaras')
      const art = buildArtArpeggio()
      const plan = parsePlan(art.text)
      check(plan.chords.length === 4 && plan.chords[0].label === 'Cmaj7' && plan.chords[1].label === 'B7', 'parseo C')
      const c0 = plan.chords[0], c1 = plan.chords[1]
      const vC = chordVoicing(c0, plan.notes, { start: c0.start, end: c0.end })
      const vB = chordVoicing(c1, plan.notes, { start: c1.start, end: c1.end })
      check(JSON.stringify(vC.frets) === '[0,0,0,2,3,-1]' && vC.degrees[4] === 'R' && vC.degrees[1] === '7', 'grip Cmaj7')
      check(JSON.stringify(vB.frets) === '[2,0,2,1,2,-1]' && vB.degrees[0] === '5', 'grip B7')
      check(chordAt(plan.chords, 2700, 250).label === 'B7' && chordAt(plan.chords, 2000, 250).label === 'Cmaj7' && chordAt(plan.chords, 2300, 250).label === 'B7' && chordAt(plan.chords, 9650, 250) === null, 'chordAt con pre-roll')
      check(chordForNoteStart(plan.chords, 100).label === 'Cmaj7' && chordForNoteStart(plan.chords, 5000).label === 'Cmaj7', 'pertenencia')
      const h1 = handFromVoicing(vC, plan.notes, 100), h2 = handFromVoicing(vC, plan.notes, 1800)
      check(h1 && h2 && h1.start === 2 && h2.start === 2 && h1.end === 5, 'mano estable')
    },
  },
  {
    name: 'visual: acorde — grip completo y sin flechas en el arpegio', fn() {
      const art = buildArtArpeggio()
      const s = shot(art.text, 500)
      const g = s.g
      const neck = regionOf(0, 28, W, H - 24, W, H)
      const head = regionOf(0, 0, W, 28, W, H)
      const mintNeck = countMint(s.img, neck)
      const mintHead = countMint(s.img, head)
      const pink = countPink(s.img, regionOf(g.nutX, g.neckTop, g.rightX, g.neckBot, W, H))
      check(mintNeck > 80, 'grip menta en el mástil (' + mintNeck + ')')
      check(mintHead > 2, 'chip de acorde en cabecera (' + mintHead + ')')
      check(pink === 0, 'sin conectores rosas dentro del acorde (' + pink + ')')
    },
  },
  {
    name: 'visual: acorde — un salto de cuerda con acorde no dibuja flecha', fn() {
      const notes = [note(0, 400, 0, 3, 0, { midi: 67 }), note(400, 800, 4, 2, 0, { midi: 47 })]
      const plainTxt = planFrom(notes, [[0, 800]])
      const chordTxt = planFrom(notes, [[0, 800]], [{ start: 0, end: 800, root: 7, quality: 0, bass: 7, conf: 96 }])
      const a = shot(plainTxt, 250), b = shot(chordTxt, 250)
      const g = a.g
      const reg = regionOf(g.xFret(2) - 12, g.yString(0) + 14, g.xFret(3) + 20, g.yString(4) - 4, W, H)
      const pinkNo = countPink(a.img, reg), pinkYes = countPink(b.img, reg)
      check(pinkNo > 3, 'melodía sin acorde conserva conector rosa (' + pinkNo + ')')
      check(pinkYes === 0, 'acorde detectado suprime el conector rosa (' + pinkYes + ')')
      check(countMint(a.img, regionOf(0, 0, W, H - 24, W, H)) === 0, 'sin chip ni overlay si no hay acorde')
      check(countMint(b.img, regionOf(0, 28, W, H - 24, W, H)) > 20, 'grip menta presente con acorde')
    },
  },
  {
    name: 'visual: acorde — tonos predichos completan un arpegio parcial', fn() {
      const notes = [note(0, 600, 4, 3, 0, { midi: 48 }), note(150, 600, 3, 2, 0, { midi: 52 })]
      const txt = planFrom(notes, [[0, 1000]], [{ start: 0, end: 1000, root: 0, quality: 10, bass: 0, conf: 95 }])
      const s = shot(txt, 300)
      const plan = parsePlan(txt)
      const c = plan.chords[0]
      const v = chordVoicing(c, plan.notes, { start: c.start, end: c.end })
      check(v.frets[0] === 0 && v.frets[1] === 0 && v.frets[2] === 0 && v.frets[4] === 3, 'grip esperado ' + JSON.stringify(v.frets))
      for (const idx of [0, 1, 2]) {
        const x = s.g.xFret(v.frets[idx]), y = s.g.yString(idx)
        const cnt = countMint(s.img, regionOf(x - 8, y - 8, x + 8, y + 8, W, H))
        check(cnt > 6, 'marcador predicho en cuerda ' + idx + ' (' + cnt + ')')
      }
    },
  },
  {
    name: 'visual: acorde — Perfil Pro oculta grip pero no el nombre; Ocultar restaura arcos', fn() {
      const art = buildArtArpeggio()
      const pro = shot(art.text, 500, { profile: 'pro' })
      const apr = shot(art.text, 500, { profile: 'aprender' })
      const off = shot(art.text, 500, { profile: 'aprender', chords: 'off' })
      const panel = (s) => regionOf(0, 28, W, H - 24, W, H)
      const board = (s) => regionOf(35, s.g.neckTop, s.g.rightX, s.g.neckBot, W, H)
      const head = regionOf(0, 0, W, 28, W, H)
      check(countMint(pro.img, panel(pro)) === 0, 'Pro sin grip')
      check(countMint(pro.img, head) > 2, 'Pro conserva el chip de nombre')
      check(countMint(off.img, panel(off)) === 0 && countMint(off.img, head) === 0, 'Ocultar quita todo')
      check(countPink(apr.img, board(apr)) === 0, 'Mostrar: sin conectores rosas (' + countPink(apr.img, board(apr)) + ')')
      const pinkOff = countPink(off.img, board(off))
      check(pinkOff > 3, 'Ocultar restaura los conectores melódicos (' + pinkOff + ')')
    },
  },
  {
    name: 'visual: acorde — el segundo compás muestra B7 (cambio de acorde)', fn() {
      const art = buildArtArpeggio()
      const s = shot(art.text, 2700)
      const g = s.g
      const neck = regionOf(0, 28, W, H - 24, W, H)
      check(countMint(s.img, neck) > 60, 'grip de B7 presente')
      check(countMint(s.img, regionOf(0, 0, W, 28, W, H)) > 2, 'chip de B7 presente')
      check(countPink(s.img, regionOf(g.nutX, g.neckTop, g.rightX, g.neckBot, W, H)) === 0, 'sin conectores rosas en B7')
    },
  },
  {
    name: 'visual: melodía sin acorde — cero overlay y arcos intactos', fn() {
      const cs = caseById('chord-none')
      const b = cs.build()
      const s = shot(b.text, cs.preview)
      const g = s.g
      check(countMint(s.img, regionOf(0, 0, W, H - 24, W, H)) === 0, 'sin overlay de acorde')
      check(countPink(s.img, regionOf(g.nutX, g.neckTop, g.rightX, g.neckBot, W, H)) > 0, 'conector melódico presente')
    },
  },  {
    name: 'visual: todos los casos × perfiles × guías renderizan sin excepción', fn() {
      for (const cs of CASES) {
        const b = cs.build()
        for (const profile of ['aprender', 'estudiar', 'pro']) {
          for (const guidance of ['full', 'media', 'minima', 'audio']) {
            const s = shot(b.text, cs.preview, { profile, guidance, bpm: cs.bpm, playing: false })
            const reg = regionOf(s.g.nutX, s.g.neckTop, s.g.rightX, s.g.neckBot, W, H)
            check(countVisible(s.img, reg) > 400, cs.id + '/' + profile + '/' + guidance + ' vacío')
          }
        }
      }
    },
  },
]

function runTests() {
  const box = document.getElementById('lab-tests')
  const sum = document.getElementById('lab-summary')
  if (!box || !sum) return
  box.innerHTML = ''
  let ok = 0
  const t0 = performance.now()
  for (const t of TESTS) {
    const row = document.createElement('div')
    row.className = 'lab-test'
    let err = null
    try { t.fn() } catch (e) { err = String(e && e.message ? e.message : e) }
    if (!err) ok++
    row.innerHTML = '<span class="' + (err ? 'bad' : 'ok') + '">' + (err ? '✗' : '✓') + '</span><span>' + t.name + (err ? '<span class="err">' + err.replace(/</g, '&lt;') + '</span>' : '') + '</span>'
    box.appendChild(row)
  }
  const ms = Math.round(performance.now() - t0)
  sum.textContent = (ok === TESTS.length ? '✓ ' : '✗ ') + ok + ' / ' + TESTS.length + ' pruebas superadas · ' + ms + ' ms'
  sum.className = 'lab-summary ' + (ok === TESTS.length ? 'ok' : 'bad')
}

// ————————————————————————————— escenario interactivo (motor real + mocks) —————————————————————————————

const mock = {
  planText: '', rev: 0, pos: 0, playing: false, bpm: 100, speed: 1, baseBpm: 100,
  loopStart: 0, loopEnd: 0, looping: false, duration: 0, duck: { id: -1, f: 1 }, caseId: 'frase',
  countNote: '',
}
const labUi = {
  fretboardPlan: () => mock.planText,
  fretboardRev: () => mock.rev >>> 0,
  audioState: () => [mock.pos, mock.playing ? 1 : 2, mock.speed, 0, mock.bpm, 4, mock.looping ? 1 : 0, mock.loopStart, mock.loopEnd],
  togglePlay: () => { mock.playing = !mock.playing; mock.countNote = ''; return 1 },
  seekMs: (ms) => { mock.pos = Math.max(0, Math.min(mock.duration, Number(ms) || 0)); return 1 },
  setBpm: (bpm) => { mock.bpm = Math.max(30, Math.min(300, Number(bpm) || 100)); return 1 },
  setLoopRange: (a, b) => {
    if (!(b > a + 50)) return 0
    mock.loopStart = a; mock.loopEnd = b; mock.looping = true
    if (mock.pos < a - 0.001 || mock.pos >= b - 0.001) mock.pos = a
    return 1
  },
  clearLoopRange: () => { mock.looping = false; mock.loopStart = 0; mock.loopEnd = 0; return 1 },
}
window.__gbAudio = {
  smooth: () => ({ pos: mock.pos, playing: mock.playing, speed: mock.speed, state: mock.playing ? 1 : 0 }),
  tracks: () => [{ id: 0, name: 'LAB · Guitarra', program: 29, percussion: false, volume: 1, muted: false }],
  setTrackDuck: (id, f) => { mock.duck = { id: Number(id), f: Number(f) } },
  countIn: (beats, bpm, done) => { mock.countNote = 'Cuenta de 1 compás…'; setTimeout(() => { mock.countNote = ''; if (done) done() }, 380); return 380 },
  debug: () => ({ name: 'LAB (simulado)' }),
}

function setCase(id) {
  const cs = caseById(id)
  const built = cs.build()
  mock.caseId = cs.id
  mock.planText = built.text
  mock.rev++
  mock.duration = built.duration
  mock.bpm = cs.bpm || 100
  mock.baseBpm = cs.bpm || 100
  mock.speed = 1
  mock.pos = 0
  mock.playing = false
  mock.looping = false; mock.loopStart = 0; mock.loopEnd = 0
  mock.duck = { id: -1, f: 1 }
  const slider = document.getElementById('lab-pos')
  const desc = document.getElementById('lab-desc')
  if (slider) { slider.max = String(built.duration); slider.value = '0' }
  if (desc) desc.textContent = cs.desc + ' (BPM base ' + (cs.bpm || 100) + ')'
  for (const b of document.querySelectorAll('.lab-casebtn')) b.classList.toggle('active', b.getAttribute('data-case') === cs.id)
  if (window.__gbFretboard) window.__gbFretboard.refresh()
  updateTransportLabel()
}

function updateTransportLabel() {
  const el = document.getElementById('lab-posval')
  const play = document.getElementById('lab-play')
  if (play) play.textContent = mock.playing ? '❚❚ Pausa' : '▶ Reproducir'
  if (el) el.textContent = Math.round(mock.pos) + ' ms · ' + (mock.playing ? '▶ ' + mock.bpm + ' BPM' : mock.countNote || 'pausa') + (mock.looping ? ' · LOOP ' + (mock.loopStart / 1000).toFixed(2) + '–' + (mock.loopEnd / 1000).toFixed(2) + ' s' : '')
}

function startLab() {
  // 1) pruebas
  runTests()
  // 2) galería
  const gal = document.getElementById('lab-gallery')
  if (gal) {
    for (const cs of CASES) {
      const b = cs.build()
      const card = document.createElement('div')
      card.className = 'lab-gcard'
      const h = document.createElement('h3'); h.textContent = cs.label
      const p = document.createElement('p'); p.textContent = cs.desc + ' · posición de muestra: ' + b.duration * 0 + cs.preview + ' ms'
      const cv = document.createElement('canvas'); cv.setAttribute('aria-label', 'Muestra visual: ' + cs.label)
      card.appendChild(h); card.appendChild(p); card.appendChild(cv); gal.appendChild(card)
      renderSnapshot(cv, b.text, cs.preview, { dpr: Math.min(2, window.devicePixelRatio || 1), profile: 'aprender', mode: 'ver', guidance: 'full', stateNum: 2, bpm: cs.bpm, trackName: 'LAB', nowMs: 0 })
    }
  }
  // 3) escenario interactivo
  const caseBar = document.getElementById('lab-cases')
  if (caseBar) {
    for (const cs of CASES) {
      const btn = document.createElement('button')
      btn.type = 'button'; btn.className = 'lab-casebtn'; btn.textContent = cs.label; btn.setAttribute('data-case', cs.id)
      btn.addEventListener('click', () => { if (!mock.playing) setCase(cs.id) })
      caseBar.appendChild(btn)
    }
  }
  if (!window.__gbFretboard) {
    const api = initFretboard(labUi)
    if (api) api.setVisible(true)
  }
  setCase('frase')
  const slider = document.getElementById('lab-pos')
  if (slider) {
    slider.addEventListener('input', () => {
      mock.pos = Math.max(0, Math.min(mock.duration, Number(slider.value) || 0))
      mock.playing = false
      updateTransportLabel()
    })
  }
  const playBtn = document.getElementById('lab-play')
  if (playBtn) playBtn.addEventListener('click', () => {
    if (!mock.playing && mock.looping && (mock.pos < mock.loopStart || mock.pos >= mock.loopEnd - 1)) mock.pos = mock.loopStart
    mock.playing = !mock.playing
    updateTransportLabel()
  })
  const stopBtn = document.getElementById('lab-stop')
  if (stopBtn) stopBtn.addEventListener('click', () => { mock.playing = false; mock.pos = 0; mock.looping = false; mock.loopStart = 0; mock.loopEnd = 0; updateTransportLabel() })
  // reloj sintético (~60 Hz)
  let last = performance.now()
  setInterval(() => {
    const now = performance.now()
    const dt = Math.min(80, now - last); last = now
    if (mock.playing) {
      const len = mock.looping && mock.loopEnd > mock.loopStart + 50 ? mock.loopEnd - mock.loopStart : 0
      mock.pos += dt * (mock.bpm / mock.baseBpm)
      if (len > 0) {
        if (mock.pos >= mock.loopStart + len) mock.pos = mock.loopStart + ((mock.pos - mock.loopStart) % len)
      } else if (mock.pos >= mock.duration) {
        mock.pos = mock.duration; mock.playing = false
      }
      if (slider && Number(slider.value) !== Math.round(mock.pos)) slider.value = String(Math.round(mock.pos))
      updateTransportLabel()
    } else if (slider && document.activeElement !== slider && Number(slider.value) !== Math.round(mock.pos)) {
      slider.value = String(Math.round(mock.pos))
    }
  }, 16)
  window.__gbLab = {
    mock, cases: CASES, tests: TESTS,
    runTests: () => { runTests(); return { total: TESTS.length } },
    snapshot: (caseId, pos, opts) => { const b = caseById(caseId).build(); return shot(b.text, pos, opts) },
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startLab)
else startLab()