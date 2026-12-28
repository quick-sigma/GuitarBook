'use strict'
// GuitarBook — modelo puro del mástil (sin DOM, sin Canvas, testeable en Node).
// Capas: datos (parsePlan) → enlaces (buildLinks) → geometría (computeGeometry) →
// reglas neurocognitivas (perfiles, guía decreciente, ventanas en tiempo real, mano) →
// utilidades de loop A–B, calibración y auto-tempo.

export const STR_COLORS = ['#7ef0ff', '#6cc7ff', '#9aa8ff', '#c39bff', '#ffc36b', '#ff8fb8']
export const STR_NAMES = ['e', 'B', 'G', 'D', 'A', 'E']
export const STR_WIDTHS = [1.0, 1.2, 1.5, 1.9, 2.3, 2.8]

export const F_HAMMER = 1, F_PULL = 2, F_SLIDE = 4, F_BEND = 8, F_HARMONIC = 16, F_PALM = 32, F_GHOST = 64
export const F_ACCENT = 128, F_VIBRATO = 256, F_TREMOLO = 512, F_TAP = 1024, F_SLAP = 2048, F_POP = 4096
export const F_STACCATO = 8192, F_LETRING = 16384, F_DEAD = 32768, F_TRILL = 65536

export const FRETS = 24
export const SPAN_BLEND = 0.74
export const TAU = Math.PI * 2
export const HAND_REAL_MS = 650
export const REPEAT_REAL_MS = 950
export const TRAIL_REAL_MS = 300
export const C_BEND = '#ffd166'
export const C_HARM = '#c9a7ff'
export const C_TAP = '#ff8fe0'
export const C_CROSS = '#ff7ad9'
export const C_SLIDE = '#ffd166'
export const C_HAND = '#7ef0ff'
export const C_CHORD = '#7dffc4'
export const NOTE_PCS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
// Códigos de calidad estables con packages/fretboard/chords.blood (0..21).
export const CHORD_QUALITIES = [
  { suffix: '', intervals: [0, 4, 7] },          // 0 maj
  { suffix: 'm', intervals: [0, 3, 7] },         // 1 min
  { suffix: '5', intervals: [0, 7] },            // 2 power
  { suffix: 'sus2', intervals: [0, 2, 7] },      // 3
  { suffix: 'sus4', intervals: [0, 5, 7] },      // 4
  { suffix: 'dim', intervals: [0, 3, 6] },       // 5
  { suffix: 'aug', intervals: [0, 4, 8] },       // 6
  { suffix: '6', intervals: [0, 4, 7, 9] },      // 7
  { suffix: 'm6', intervals: [0, 3, 7, 9] },     // 8
  { suffix: '7', intervals: [0, 4, 7, 10] },     // 9
  { suffix: 'maj7', intervals: [0, 4, 7, 11] },  // 10
  { suffix: 'm7', intervals: [0, 3, 7, 10] },    // 11
  { suffix: 'm7b5', intervals: [0, 3, 6, 10] },  // 12
  { suffix: 'dim7', intervals: [0, 3, 6, 9] },   // 13
  { suffix: 'mMaj7', intervals: [0, 3, 7, 11] }, // 14
  { suffix: 'add9', intervals: [0, 2, 4, 7] },   // 15
  { suffix: 'madd9', intervals: [0, 2, 3, 7] },  // 16
  { suffix: '9', intervals: [0, 2, 4, 7, 10] },  // 17
  { suffix: 'm9', intervals: [0, 2, 3, 7, 10] }, // 18
  { suffix: 'maj9', intervals: [0, 2, 4, 7, 11] }, // 19
  { suffix: '7sus4', intervals: [0, 5, 7, 10] }, // 20
  { suffix: '13', intervals: [0, 4, 7, 9, 10] }, // 21
]
export const CHORD_MODES = { on: 'Mostrar', off: 'Ocultar' }
export const TUNING_MIDI = [64, 59, 55, 50, 45, 40]
const DEGREE_NAMES = { 0: 'R', 1: '♭2', 2: '2', 3: '♭3', 4: '3', 5: '4', 6: '♭5', 7: '5', 8: '♯5', 9: '6', 10: '♭7', 11: '7' }
export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
export const BPM_MIN = 30
export const BPM_MAX = 300
export const AUTO_STEPS = [0, 2, 5, 10]
export const CALIB_MAX = 150

// Perfiles: cambian cuánta ayuda se muestra (efecto de reversión de la experticia).
// `lead`, `mid`, `near` están en SEGUNDOS REALES (se multiplican por la velocidad).
export const PROFILES = {
  aprender: {
    id: 'aprender', label: 'Aprender', lead: 1.9, mid: 1.0, near: 0.46,
    hand: 'full', legend: true, hint: 'full', far: true, ghostBadges: true, activeBadges: true,
    chordGrip: true, chordDegrees: true, chordName: true,
  },
  estudiar: {
    id: 'estudiar', label: 'Estudiar', lead: 1.4, mid: 0.75, near: 0.4,
    hand: 'subtle', legend: true, hint: 'compact', far: true, ghostBadges: true, activeBadges: true,
    chordGrip: true, chordDegrees: false, chordName: true,
  },
  pro: {
    id: 'pro', label: 'Pro', lead: 1.1, mid: 0.6, near: 0.34,
    hand: 'none', legend: false, hint: 'minimal', far: false, ghostBadges: false, activeBadges: true,
    chordGrip: false, chordDegrees: false, chordName: true,
  },
}
export const MODES = { ver: 'Ver', escuchar: 'Escuchar', tocar: 'Tocar' }
export const GUIDANCE = { full: 'Completas', media: 'Medias', minima: 'Mínimas', audio: 'Solo audio' }
export const TRACK_MODES = { full: 'Suena', duck: 'Atenuada', mute: 'Silencio' }
export const TRACK_DUCK_FACTORS = { full: 1, duck: 0.22, mute: 0 }
export const DEFAULT_SETTINGS = { profile: 'aprender', mode: 'ver', guidance: 'full', track: 'duck', autoStep: 0, calibMs: 0, chords: 'on' }
export const SETTINGS_KEY = 'gb:fretboard'

// ————————————————————————————— utilidades —————————————————————————————

export function clamp(v, a, b) { return v < a ? a : v > b ? b : v }
export function easeOut(t) { t = clamp(t, 0, 1); return 1 - (1 - t) * (1 - t) }
export function easeInOut(t) { t = clamp(t, 0, 1); return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2 }

// rgba con caché acotada (alpha cuantizada a 0.01): menos asignaciones por frame en caliente.
const RGB_CACHE = new Map()
const RGBA_CACHE = new Map()
const RGBA_CACHE_MAX = 4096
export function rgba(hex, a) {
  const q = Math.round(clamp(a, 0, 1) * 100) / 100
  const key = hex + '|' + q
  const hit = RGBA_CACHE.get(key)
  if (hit !== undefined) return hit
  let rgb = RGB_CACHE.get(hex)
  if (!rgb) {
    const h = hex.charAt(0) === '#' ? hex.slice(1) : hex
    rgb = [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
    RGB_CACHE.set(hex, rgb)
  }
  const out = 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + q.toFixed(2) + ')'
  if (RGBA_CACHE.size >= RGBA_CACHE_MAX) RGBA_CACHE.clear()
  RGBA_CACHE.set(key, out)
  return out
}

export function noteName(midi) {
  const m = ((Math.round(midi) % 12) + 12) % 12
  return NOTE_NAMES[m] + (Math.floor(Math.round(midi) / 12) - 1)
}

export function bendLabel(cents) {
  const q = Math.round(cents / 50)
  if (q <= 0) return ''
  const map = { 1: '¼', 2: '½', 3: '¾', 4: '1', 5: '1¼', 6: '1½', 7: '1¾', 8: '2', 9: '2¼', 10: '2½' }
  if (map[q]) return map[q]
  return String(Math.round((cents / 100) * 100) / 100)
}

export function fmtTime(ms) {
  const total = Math.max(0, Math.floor((isFinite(ms) ? ms : 0) / 1000))
  const m = Math.floor(total / 60), s = total % 60
  return m + ':' + (s < 10 ? '0' + s : s)
}

// ————————————————————————————— datos y enlaces —————————————————————————————

// Protocolo de Wasm (guitarbook.fretboard.to_text):
//   H <pista> <nEventos>
//   N <iniMs> <finMs> <cuerda> <traste> <midi> <flags> <bendCents> <bendRel> <slide> <trem> <trillFret> <bpm>
//   P <iniMs> <finMs>   (compás desplegado)
// Línea C: C <iniMs> <finMs> <root> <quality> <bass> <confianza> <source> <tonesMask>
export function parsePlan(text) {
  const notes = []
  const measures = []
  const chords = []
  let track = 0
  if (!text) return { track, notes, measures, chords }
  for (const line of String(text).split('\n')) {
    const p = line.split(' ')
    if (p[0] === 'H' && p.length >= 3) {
      track = Number(p[1]) || 0
    } else if (p[0] === 'N' && p.length >= 13) {
      const flags = Number(p[6]) || 0
      notes.push({
        start: Number(p[1]) || 0,
        end: Number(p[2]) || 0,
        s: clamp(Number(p[3]) || 0, 0, 5),
        f: Number(p[4]) || 0,
        midi: Number(p[5]) || 0,
        flags,
        bend: Number(p[7]) || 0,
        bendRel: p[8] === '1',
        slide: Number(p[9]) || 0,
        trem: Number(p[10]) || 0,
        trillFret: Number(p[11]) || 0,
        bpm: Number(p[12]) || 120,
      })
    } else if (p[0] === 'P' && p.length >= 3) {
      const a = Number(p[1]) || 0, b = Number(p[2]) || 0
      if (b > a) measures.push({ start: a, end: b })
    } else if (p[0] === 'C' && p.length >= 9) {
      const a = Number(p[1]) || 0, b = Number(p[2]) || 0
      const quality = clamp(Number(p[4]) || 0, 0, CHORD_QUALITIES.length - 1)
      if (b > a) {
        chords.push({
          start: a, end: b,
          root: ((Math.round(Number(p[3]) || 0) % 12) + 12) % 12,
          quality,
          bass: ((Math.round(Number(p[5]) || 0) % 12) + 12) % 12,
          conf: clamp(Math.round(Number(p[6]) || 0), 0, 100),
          source: Number(p[7]) || 0,
          mask: (Number(p[8]) || 0) & 0xfff,
        })
      }
    }
  }
  notes.sort((a, b) => a.start - b.start || a.s - b.s || a.f - b.f)
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i]
    n.i = i
    n.name = noteName(n.midi)
    n.hammer = (n.flags & F_HAMMER) !== 0
    n.pull = (n.flags & F_PULL) !== 0
    n.harmonic = (n.flags & F_HARMONIC) !== 0
    n.palmMute = (n.flags & F_PALM) !== 0
    n.ghost = (n.flags & F_GHOST) !== 0
    n.accent = (n.flags & F_ACCENT) !== 0
    n.vibrato = (n.flags & F_VIBRATO) !== 0
    n.tremolo = (n.flags & F_TREMOLO) !== 0
    n.tap = (n.flags & F_TAP) !== 0
    n.slap = (n.flags & F_SLAP) !== 0
    n.pop = (n.flags & F_POP) !== 0
    n.staccato = (n.flags & F_STACCATO) !== 0
    n.letRing = (n.flags & F_LETRING) !== 0
    n.dead = (n.flags & F_DEAD) !== 0
    n.trill = (n.flags & F_TRILL) !== 0
  }
  chords.sort((a, b) => a.start - b.start || a.end - b.end)
  for (const c of chords) {
    if (!c.mask) c.mask = chordMask(c.root, c.quality)
    c.label = chordLabel(c)
  }
  return { track, notes, measures, chords }
}

// Enlaces: cadena por cuerda (nextSame/prevSame, orden real de esa cuerda) y salto de cuerda
// (crossNext: si el siguiente ataque no tiene nota en la misma cuerda, la más cercana de ese grupo).
export function buildLinks(notes) {
  const n = notes.length
  const nextSame = new Int32Array(n).fill(-1)
  const prevSame = new Int32Array(n).fill(-1)
  const lastOnString = [-1, -1, -1, -1, -1, -1]
  for (let i = 0; i < n; i++) {
    const s = notes[i].s
    const prev = lastOnString[s]
    if (prev >= 0) { nextSame[prev] = i; prevSame[i] = prev }
    lastOnString[s] = i
  }
  const groups = []
  for (let i = 0; i < n;) {
    let j = i + 1
    while (j < n && Math.abs(notes[j].start - notes[i].start) <= 6) j++
    groups.push([i, j])
    i = j
  }
  const crossNext = new Int32Array(n).fill(-1)
  for (let g = 0; g + 1 < groups.length; g++) {
    const a0 = groups[g][0], a1 = groups[g][1], b0 = groups[g + 1][0], b1 = groups[g + 1][1]
    for (let i = a0; i < a1; i++) {
      const ni = notes[i]
      let hasSame = false
      for (let j = b0; j < b1; j++) if (notes[j].s === ni.s) { hasSame = true; break }
      if (hasSame) continue
      let best = -1, bestCost = 1e9
      for (let j = b0; j < b1; j++) {
        const nj = notes[j]
        if (nj.s === ni.s) continue
        const cost = Math.abs(nj.s - ni.s) * 100 + Math.abs(nj.f - ni.f)
        if (cost < bestCost) { bestCost = cost; best = j }
      }
      if (best >= 0) crossNext[i] = best
    }
  }
  return { nextSame, prevSame, crossNext, groups }
}

// ————————————————————————————— geometría —————————————————————————————

// 6 cuerdas (0 = Mi agudo arriba = primera persona/tablatura), 24 trastes con spacing mixto
// (74 % físico de guitarra + 26 % lineal), fila de dedos 1–4 de la mano izquierda abajo.
export function computeGeometry(w, h) {
  const headerH = 28
  const legendH = 24
  const boardTop = headerH + 2
  const numY = boardTop + 8.5
  const neckTop = boardTop + 16
  const neckBot = h - legendH - 4
  const sTop = neckTop + 12
  const sBot = neckBot - 20
  const gapY = (sBot - sTop) / 5
  const digitY = sBot + 12.5
  const markerR = Math.min(10.0, gapY * 0.46)
  const nutX = 74
  const rightX = Math.max(nutX + 260, w - 46)
  const openX = 42
  const span = rightX - nutX
  const edges = new Array(FRETS + 1)
  edges[0] = nutX
  for (let n = 1; n <= FRETS; n++) {
    const k = n / FRETS
    const phys = (1 - Math.pow(2, -k * 2)) / (1 - Math.pow(2, -2))
    edges[n] = nutX + span * (SPAN_BLEND * phys + (1 - SPAN_BLEND) * k)
  }
  function xFret(f) {
    if (f <= 0) return openX
    const k = Math.min(f, FRETS)
    return (edges[k - 1] + edges[k]) / 2
  }
  function yString(s) { return sTop + clamp(s, 0, 5) * gapY }
  return {
    w, h, headerH, legendH, boardTop, numY, neckTop, neckBot, sTop, sBot, gapY, digitY, markerR,
    nutX, rightX, openX, edges, xFret, yString, centerY: (sTop + sBot) / 2, neckW: rightX - nutX,
  }
}

// ————————————————————————————— reglas neurocognitivas —————————————————————————————

// Ventana de mano izquierda: 4 trastes que abarcan las notas activas y las próximas dentro de
// `handMs` (ms de canción). Devuelve null si solo hay cuerdas al aire / ninguna nota.
export function computeHand(notes, pos, handMs) {
  const win = (typeof handMs === 'number' && handMs > 0) ? handMs : HAND_REAL_MS
  let lo = 99, hi = -1
  for (const n of notes) {
    if (n.start > pos + win) break
    const active = n.start <= pos + 0.5 && pos < n.end
    const soon = n.start > pos + 0.5 && n.start - pos <= win
    if (!active && !soon) continue
    if (n.f > 0) { if (n.f < lo) lo = n.f; if (n.f > hi) hi = n.f }
  }
  if (hi < 0) return null
  const start = clamp(lo, 1, 21)
  const end = Math.min(FRETS, start + 3)
  const activeFrets = {}
  for (const n of notes) {
    if (n.start > pos + 0.5) break
    if (pos >= n.start && pos < n.end && n.f >= start && n.f <= end) activeFrets[n.f] = true
  }
  return { start, end, activeFrets }
}

export function fingerOf(n, hand) {
  if (!hand || n.f <= 0) return 0
  return clamp(n.f - hand.start + 1, 1, 4)
}

// Nivel de anticipación de un fantasma: -1 fuera de ventana, 0 lejos, 1 medio, 2 cerca.
export function ghostTier(dtSong, win) {
  if (!(dtSong > 0) || dtSong > win.lead) return -1
  if (dtSong <= win.near) return 2
  if (dtSong <= win.mid) return 1
  return 0
}

// Ventanas en ms de canción a partir de la política (segundos reales) y la velocidad actual.
export function makeWindows(policy, speed) {
  const sp = (typeof speed === 'number' && isFinite(speed) && speed > 0.05) ? speed : 1
  return {
    speed: sp,
    lead: policy.lead * 1000 * sp,
    mid: policy.mid * 1000 * sp,
    near: policy.near * 1000 * sp,
    hand: HAND_REAL_MS * sp,
    repeat: REPEAT_REAL_MS * sp,
    trail: TRAIL_REAL_MS * sp,
  }
}

export function normalizeSettings(raw) {
  const r = (raw && typeof raw === 'object') ? raw : {}
  const pick = (v, table, fb) => (typeof v === 'string' && Object.prototype.hasOwnProperty.call(table, v)) ? v : fb
  const autoStep = AUTO_STEPS.indexOf(Number(r.autoStep)) >= 0 ? Number(r.autoStep) : 0
  let calib = Number(r.calibMs)
  if (!isFinite(calib)) calib = 0
  calib = clamp(Math.round(calib / 5) * 5, -CALIB_MAX, CALIB_MAX)
  return {
    profile: pick(r.profile, PROFILES, DEFAULT_SETTINGS.profile),
    mode: pick(r.mode, MODES, DEFAULT_SETTINGS.mode),
    guidance: pick(r.guidance, GUIDANCE, DEFAULT_SETTINGS.guidance),
    track: pick(r.track, TRACK_MODES, DEFAULT_SETTINGS.track),
    autoStep,
    calibMs: calib,
    chords: pick(r.chords, CHORD_MODES, DEFAULT_SETTINGS.chords),
  }
}

// Política visual efectiva: perfil × modo × guía decreciente.
export function visualPolicy(settings) {
  const s = normalizeSettings(settings)
  const base = PROFILES[s.profile]
  const p = {
    profile: s.profile, mode: s.mode, guidance: s.guidance, autoStep: s.autoStep,
    lead: base.lead, mid: base.mid, near: base.near,
    hand: base.hand, legend: base.legend, hint: base.hint, far: base.far,
    midOn: true, ghosts: true, links: true, ghostBadges: base.ghostBadges, activeBadges: base.activeBadges,
    chordName: base.chordName, chordGrip: base.chordGrip, chordDegrees: base.chordDegrees,
  }
  if (s.mode === 'escuchar') {
    // Modelo auditivo: menos anticipación, sin nivel lejano, pocas etiquetas.
    p.lead = Math.min(p.lead, 0.95)
    p.mid = Math.min(p.mid, 0.72)
    p.near = Math.min(p.near, 0.46)
    p.far = false
    p.ghostBadges = false
  }
  if (s.guidance === 'media') {
    if (p.hand === 'full') p.hand = 'subtle'
    p.far = false
    p.ghostBadges = false
    p.chordDegrees = false
    if (p.hint === 'full') p.hint = 'compact'
  } else if (s.guidance === 'minima') {
    p.hand = 'none'; p.far = false; p.midOn = false; p.ghostBadges = false; p.legend = false; p.hint = 'minimal'
    p.chordGrip = false; p.chordDegrees = false
    p.near = Math.min(p.near, base.near * 0.85)
  } else if (s.guidance === 'audio') {
    p.hand = 'none'; p.far = false; p.midOn = false; p.ghosts = false; p.links = false
    p.ghostBadges = false; p.activeBadges = false; p.legend = false; p.hint = 'none'
    p.chordName = false; p.chordGrip = false; p.chordDegrees = false
  }
  if (s.chords === 'off') { p.chordName = false; p.chordGrip = false; p.chordDegrees = false }
  if (p.near > p.mid) p.near = p.mid * 0.7
  if (p.mid > p.lead) p.mid = p.lead * 0.65
  return p
}

// ————————————————————————————— loop A–B, sync, auto-tempo —————————————————————————————

export function measureAt(measures, pos) {
  if (!measures || !measures.length) return null
  for (let i = 0; i < measures.length; i++) {
    const m = measures[i]
    if (pos >= m.start && pos < m.end) return { index: i, start: m.start, end: m.end }
  }
  const last = measures[measures.length - 1]
  return pos < measures[0].start ? { index: 0, start: measures[0].start, end: measures[0].end } : { index: measures.length - 1, start: last.start, end: last.end }
}

// Marca A: inicio del compás actual (o del primer compás).
export function loopMarkA(plan, pos) {
  const m = measureAt(plan && plan.measures, pos)
  return m ? m.start : 0
}

// Marca B: fin del compás actual; si el compás actual es el mismo de A, extiende al siguiente
// compás (para poder marcar un loop de 1 compás con dos clics en el mismo lugar).
export function loopMarkB(plan, pos, loopA) {
  const ms = plan && plan.measures
  if (!ms || !ms.length) return 0
  const m = measureAt(ms, pos)
  if (!m) return ms[ms.length - 1].end
  if (typeof loopA === 'number' && loopA >= m.start && loopA < m.end) {
    const idx = ms.findIndex(x => x.start === loopA)
    if (idx >= 0) return (idx + 1 < ms.length) ? ms[idx + 1].end : ms[idx].end
  }
  return m.end
}

export function applyCalibration(pos, calibMs) {
  const c = isFinite(Number(calibMs)) ? Number(calibMs) : 0
  return pos - c
}

export function nextAutoBpm(cur, step) {
  const base = isFinite(Number(cur)) ? Math.round(Number(cur)) : 120
  const inc = isFinite(Number(step)) ? Number(step) : 0
  if (inc <= 0) return clamp(base, BPM_MIN, BPM_MAX)
  return clamp(base + inc, BPM_MIN, BPM_MAX)
}

export function techSummary(n) {
  const out = []
  if (n.bend > 0) out.push('bend ' + (n.bendRel ? '↓' : '') + bendLabel(n.bend))
  if (n.harmonic) out.push('armónico')
  if (n.tap) out.push('tap')
  if (n.slap) out.push('slap')
  if (n.pop) out.push('pop')
  if (n.trill) out.push('trill')
  if (n.trem > 0 || n.tremolo) out.push('trémolo')
  if (n.hammer || n.pull) out.push('ligado')
  if (n.slide === 1 || n.slide === 2) out.push('slide')
  if (n.palmMute) out.push('palm mute')
  if (n.vibrato) out.push('vibrato')
  return out.join(' ')
}

// ¿Hay algo animado en la ventana visible? (para saltar repintados en silencios/percusión)
export function sceneActive(notes, pos, win, percussion) {
  if (percussion || !notes.length) return false
  for (const n of notes) {
    if (n.start > pos + win.lead) break
    if (n.end >= pos - win.trail) return true
  }
  return false
}

// ————————————————————————————— acordes (predicción) —————————————————————————————

// Máscara de 12 bits con las clases de altura del acorde (raíz rotada).
export function chordMask(root, quality) {
  const q = CHORD_QUALITIES[clamp(Math.round(quality), 0, CHORD_QUALITIES.length - 1)]
  let m = 0
  for (const iv of q.intervals) m |= 1 << (((root + iv) % 12 + 12) % 12)
  return m
}

export function chordLabel(chord) {
  if (!chord) return ''
  const q = CHORD_QUALITIES[clamp(Math.round(chord.quality) || 0, 0, CHORD_QUALITIES.length - 1)]
  const root = ((Math.round(chord.root) % 12) + 12) % 12
  const bass = ((Math.round(chord.bass) % 12) + 12) % 12
  return NOTE_PCS[root] + q.suffix + (bass !== root ? '/' + NOTE_PCS[bass] : '')
}

// Grado de una clase de altura dentro del acorde (R, ♭3, 3, 5, ♭7, 9, 13…).
export function degreeLabel(pc, chord) {
  const q = clamp(Math.round(chord.quality) || 0, 0, CHORD_QUALITIES.length - 1)
  const iv = (((pc - chord.root) % 12) + 12) % 12
  if ((q === 15 || q === 16 || q === 17 || q === 18 || q === 19) && iv === 2) return '9'
  if (q === 21 && iv === 9) return '13'
  return DEGREE_NAMES[iv] || String(iv)
}

// Acorde activo en `pos` (con pre-roll opcional en ms para mostrarlo antes de su ataque).
export function chordAt(chords, pos, preMs) {
  if (!chords || !chords.length) return null
  const pre = preMs || 0
  let found = null
  for (let i = 0; i < chords.length; i++) {
    const c = chords[i]
    if (c.start - pre > pos) break
    if (pos < c.end) found = c
  }
  return found
}

// ¿El ataque en `startMs` cae dentro de un segmento de acorde detectado?
export function chordForNoteStart(chords, startMs) {
  if (!chords || !chords.length) return null
  for (let i = 0; i < chords.length; i++) {
    const c = chords[i]
    if (startMs < c.start - 1) break
    if (startMs >= c.start - 1 && startMs < c.end) return c
  }
  return null
}

const VOICING_CACHE = new Map()
const VOICING_CACHE_MAX = 512

// Genera el grip completo (6 cuerdas) de un acorde a partir de su máscara y de las posiciones
// realmente tocadas en el segmento. Devuelve { frets: [s0..s5] (-1 = cuerda muda), degrees, cost }.
// Coste: tonos ausentes y bajo incorrecto son penalizaciones fuertes; se prefiere el menor
// estiramiento (span ≤ 4), las posiciones ya tocadas y no mutear cuerdas interiores.
export function chordVoicing(chord, notes, opts) {
  if (!chord) return null
  const q = clamp(Math.round(chord.quality) || 0, 0, CHORD_QUALITIES.length - 1)
  const root = ((Math.round(chord.root) % 12) + 12) % 12
  const bass = ((Math.round(chord.bass) % 12) + 12) % 12
  const mask = chord.mask || chordMask(root, q)
  const o = opts || {}
  const list = notes || []
  const segStart = typeof o.start === 'number' ? o.start : chord.start
  const segEnd = typeof o.end === 'number' ? o.end : chord.end
  const segNotes = list.filter(n => n.start >= segStart - 1 && n.start < segEnd)
  const played = [-1, -1, -1, -1, -1, -1]
  let minF = 99, maxF = -1
  for (const n of segNotes) {
    if (n.s < 0 || n.s > 5) continue
    if (played[n.s] < 0) played[n.s] = n.f
    if (n.f > 0) { if (n.f < minF) minF = n.f; if (n.f > maxF) maxF = n.f }
  }
  let winLo, winHi
  if (maxF < 0) { winLo = 1; winHi = 4 } else { winLo = Math.max(1, minF - 1); winHi = Math.min(24, maxF + 3) }
  const key = root + ':' + q + ':' + bass + ':' + played.join(',') + ':' + winLo + '-' + winHi
  const cached = VOICING_CACHE.get(key)
  if (cached !== undefined) return cached

  const cand = []
  for (let sIdx = 0; sIdx < 6; sIdx++) {
    const fs = [-1]
    const basePc = TUNING_MIDI[sIdx] % 12
    if ((mask & (1 << basePc)) !== 0) fs.push(0)
    const add = (f) => {
      if (f < 0 || f > 24 || fs.indexOf(f) >= 0) return
      if ((mask & (1 << ((TUNING_MIDI[sIdx] + f) % 12))) !== 0) fs.push(f)
    }
    if (played[sIdx] >= 0) add(played[sIdx])
    for (let f = winLo; f <= winHi; f++) add(f)
    cand.push(fs)
  }
  const pick = [-1, -1, -1, -1, -1, -1]
  let best = null, bestCost = 1e18
  const isPower = q === 2
  function evalLeaf() {
    let lowestS = -1, lowestPc = -1
    let nonMuted = 0, toneMask = 0
    let fMin = 99, fMax = -1
    for (let sIdx = 5; sIdx >= 0; sIdx--) {
      const f = pick[sIdx]
      if (f >= 0) {
        const pc = (TUNING_MIDI[sIdx] + f) % 12
        if (lowestS < 0) { lowestS = sIdx; lowestPc = pc }
        nonMuted++
        toneMask |= 1 << pc
        if (f > 0) { if (f < fMin) fMin = f; if (f > fMax) fMax = f }
      }
    }
    if (nonMuted < 2) return
    let missing = 0
    for (let pc = 0; pc < 12; pc++) if ((mask & (1 << pc)) !== 0 && (toneMask & (1 << pc)) === 0) missing++
    if (missing > 1) return // el grip debe contener el acorde completo (o casi)
    let span = 0
    let fretted = 0
    if (fMax >= 0) {
      for (let sIdx = 0; sIdx < 6; sIdx++) if (pick[sIdx] > 0) fretted++
      if (fretted >= 1) span = fMax - fMin
      if (span > 5) return
    }
    let cost = span * 2.2
    cost += missing * 60
    if (lowestPc !== bass) cost += 90
    let topS = -1
    for (let sIdx = 0; sIdx < 6; sIdx++) if (pick[sIdx] >= 0) { topS = sIdx; break } // menor índice = cuerda aguda
    // cuerdas mudas: interiores caras, exteriores baratas
    for (let sIdx = 0; sIdx < 6; sIdx++) {
      if (pick[sIdx] >= 0) continue
      if (topS >= 0 && lowestS >= 0 && sIdx > topS && sIdx < lowestS) cost += 12
      else cost += 1.2
    }
    for (let sIdx = 0; sIdx < 6; sIdx++) {
      if (played[sIdx] >= 0) {
        if (pick[sIdx] !== played[sIdx]) cost += 4.5
      } else if (pick[sIdx] >= 0) {
        cost += 0.9
      }
      if (pick[sIdx] === 0) cost -= 0.35
    }
    if (!isPower && nonMuted < 4) cost += 3.0
    if (isPower && nonMuted > 4) cost += 2.0
    if (cost < bestCost) { bestCost = cost; best = pick.slice() }
  }
  function rec(sIdx) {
    if (sIdx === 6) { evalLeaf(); return }
    const cs = cand[sIdx]
    for (let i = 0; i < cs.length; i++) { pick[sIdx] = cs[i]; rec(sIdx + 1) }
  }
  rec(0)
  let out = null
  if (best) {
    const degrees = []
    for (let sIdx = 0; sIdx < 6; sIdx++) {
      const f = best[sIdx]
      if (f < 0) { degrees.push(''); continue }
      const pc = (TUNING_MIDI[sIdx] + f) % 12
      degrees.push(degreeLabel(pc, { root, quality: q }))
    }
    out = { frets: best, degrees, cost: +bestCost.toFixed(2), label: chordLabel({ root, quality: q, bass }) }
  }
  if (VOICING_CACHE.size >= VOICING_CACHE_MAX) VOICING_CACHE.clear()
  VOICING_CACHE.set(key, out)
  return out
}

// Banda de mano estable a partir del grip del acorde (no salta con cada nota del arpegio).
export function handFromVoicing(voicing, notes, pos) {
  if (!voicing || !voicing.frets) return null
  let lo = 99, hi = -1
  for (const f of voicing.frets) if (f > 0) { if (f < lo) lo = f; if (f > hi) hi = f }
  if (hi < 0) return null
  const start = clamp(lo, 1, 21)
  const end = Math.min(FRETS, start + 3)
  const activeFrets = {}
  for (const n of notes) {
    if (n.start > pos + 0.5) break
    if (pos >= n.start && pos < n.end && n.f > 0 && n.f >= start && n.f <= end) activeFrets[n.f] = true
  }
  return { start, end, activeFrets, fromChord: true }
}
