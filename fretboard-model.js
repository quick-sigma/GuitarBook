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
  },
  estudiar: {
    id: 'estudiar', label: 'Estudiar', lead: 1.4, mid: 0.75, near: 0.4,
    hand: 'subtle', legend: true, hint: 'compact', far: true, ghostBadges: true, activeBadges: true,
  },
  pro: {
    id: 'pro', label: 'Pro', lead: 1.1, mid: 0.6, near: 0.34,
    hand: 'none', legend: false, hint: 'minimal', far: false, ghostBadges: false, activeBadges: true,
  },
}
export const MODES = { ver: 'Ver', escuchar: 'Escuchar', tocar: 'Tocar' }
export const GUIDANCE = { full: 'Completas', media: 'Medias', minima: 'Mínimas', audio: 'Solo audio' }
export const TRACK_MODES = { full: 'Suena', duck: 'Atenuada', mute: 'Silencio' }
export const TRACK_DUCK_FACTORS = { full: 1, duck: 0.22, mute: 0 }
export const DEFAULT_SETTINGS = { profile: 'aprender', mode: 'ver', guidance: 'full', track: 'duck', autoStep: 0, calibMs: 0 }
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
export function parsePlan(text) {
  const notes = []
  const measures = []
  let track = 0
  if (!text) return { track, notes, measures }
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
  return { track, notes, measures }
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
    if (p.hint === 'full') p.hint = 'compact'
  } else if (s.guidance === 'minima') {
    p.hand = 'none'; p.far = false; p.midOn = false; p.ghostBadges = false; p.legend = false; p.hint = 'minimal'
    p.near = Math.min(p.near, base.near * 0.85)
  } else if (s.guidance === 'audio') {
    p.hand = 'none'; p.far = false; p.midOn = false; p.ghosts = false; p.links = false
    p.ghostBadges = false; p.activeBadges = false; p.legend = false; p.hint = 'none'
  }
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