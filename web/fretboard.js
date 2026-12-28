'use strict'
// GuitarBook — mástil de guitarra animado (pestaña VER).
//
// Arquitectura desacoplada en capas (independiente del render MVU de la app y del scheduler):
//   1. DATOS      parsePlan(texto)      — consume el protocolo de Wasm (guitarbook.fretboard).
//   2. ENLACES    buildLinks(notas)     — cadenas por cuerda (misma cuerda) y saltos entre
//                                         cuerdas (siguiente ataque), sin importar el orden de
//                                         lectura de los acordes.
//   3. GEOMETRÍA  computeGeometry(w,h)  — 24 trastes (spacing físico + lineal), 6 cuerdas,
//                                         cejilla, inlays y números de traste.
//   4. RENDER     drawScene(...)        — Canvas2D: diapasón, anticipación (fantasmas con
//                                         cuenta atrás), notas activas, arcos y técnicas
//                                         (bend que deforma la cuerda, vibrato, armónicos,
//                                         tapping, slides, trill, trémolo, palm mute…).
//   5. ANIMACIÓN  bucle rAF propio      — lee la posición suavizada de __gbAudio.smooth();
//                                         solo repinta cuando VER está visible.
//
// Este archivo no conoce el DOM de la partitura ni el estado del reproductor: recibe todo por
// ui.fretboardPlan()/ui.audioState() y pinta en su propio canvas.

const STR_COLORS = ['#7ef0ff', '#6cc7ff', '#9aa8ff', '#c39bff', '#ffc36b', '#ff8fb8']
const STR_NAMES = ['e', 'B', 'G', 'D', 'A', 'E']
const STR_WIDTHS = [1.0, 1.2, 1.5, 1.9, 2.3, 2.8]
const F_HAMMER = 1, F_PULL = 2, F_SLIDE = 4, F_BEND = 8, F_HARMONIC = 16, F_PALM = 32, F_GHOST = 64
const F_ACCENT = 128, F_VIBRATO = 256, F_TREMOLO = 512, F_TAP = 1024, F_SLAP = 2048, F_POP = 4096
const F_STACCATO = 8192, F_LETRING = 16384, F_DEAD = 32768, F_TRILL = 65536

const LEAD_MS = 1900        // anticipación de notas futuras (ms de canción)
const TRAIL_MS = 300        // estela tras el fin de la nota
const FRETS = 24
const MAX_FRET_VISIBLE = 24
const SPAN_BLEND = 0.74     // 74 % spacing físico de guitarra + 26 % lineal (legibilidad)
const TAU = Math.PI * 2
const C_BEND = '#ffd166'
const C_HARM = '#c9a7ff'
const C_TAP = '#ff8fe0'
const C_CROSS = '#ff7ad9'
const C_SLIDE = '#ffd166'
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

// ————————————————————————————— utilidades —————————————————————————————

function clamp(v, a, b) { return v < a ? a : v > b ? b : v }
function easeOut(t) { t = clamp(t, 0, 1); return 1 - (1 - t) * (1 - t) }
function easeInOut(t) { t = clamp(t, 0, 1); return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2 }
function smooth(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t) }

function rgba(hex, a) {
  const h = hex.charAt(0) === '#' ? hex.slice(1) : hex
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16)
  return 'rgba(' + r + ',' + g + ',' + b + ',' + clamp(a, 0, 1).toFixed(3) + ')'
}

function noteName(midi) {
  const m = ((Math.round(midi) % 12) + 12) % 12
  return NOTE_NAMES[m] + (Math.floor(Math.round(midi) / 12) - 1)
}

function bendLabel(cents) {
  const q = Math.round(cents / 50)
  if (q <= 0) return ''
  const map = { 1: '¼', 2: '½', 3: '¾', 4: '1', 5: '1¼', 6: '1½', 7: '1¾', 8: '2', 9: '2¼', 10: '2½' }
  if (map[q]) return map[q]
  return String(Math.round((cents / 100) * 100) / 100)
}

function fmtTime(ms) {
  const total = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(total / 60), s = total % 60
  return m + ':' + (s < 10 ? '0' + s : s)
}

// ————————————————————————————— 1-2. datos y enlaces —————————————————————————————

// Parsea el plan exportado por Wasm:
//   H <pista> <nEventos>
//   N <iniMs> <finMs> <cuerda> <traste> <midi> <flags> <bendCents> <bendRel> <slide> <trem> <trillFret> <bpm>
export function parsePlan(text) {
  const notes = []
  let track = 0
  if (!text) return { track, notes }
  for (const line of String(text).split('\n')) {
    const p = line.split(' ')
    if (p[0] === 'H' && p.length >= 3) {
      track = Number(p[1]) || 0
    } else if (p[0] === 'N' && p.length >= 13) {
      const flags = Number(p[6]) || 0
      const fret = Number(p[4]) || 0
      const midi = Number(p[5]) || 0
      notes.push({
        start: Number(p[1]) || 0,
        end: Number(p[2]) || 0,
        s: clamp(Number(p[3]) || 0, 0, 5),
        f: fret,
        midi,
        flags,
        bend: Number(p[7]) || 0,
        bendRel: p[8] === '1',
        slide: Number(p[9]) || 0,
        trem: Number(p[10]) || 0,
        trillFret: Number(p[11]) || 0,
        bpm: Number(p[12]) || 120,
      })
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
  return { track, notes }
}

// Construye los enlaces visuales:
//  - nextSame[i]: siguiente nota de la MISMA cuerda (orden real de esa cuerda, no el orden de
//    lectura de los acordes).
//  - crossNext[i]: si el siguiente ataque no tiene nota en la misma cuerda, la nota más cercana
//    en el siguiente grupo de ataque (salto a otra cuerda).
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

// ————————————————————————————— 3. geometría —————————————————————————————

// Coordenadas lógicas (px CSS) del mástil. 6 cuerdas (0 = 1.ª Mi agudo arriba) y 24 trastes.
// El spacing de trastes mezcla la escala física real (2^(-n/12), dos octavas) con una parte
// lineal para que los trastes 18–24 sigan siendo legibles.
export function computeGeometry(w, h) {
  const headerH = 28
  const legendH = 24
  const boardTop = headerH + 4
  const boardBot = h - legendH - 4
  const neckTop = boardTop + 16
  const neckBot = boardBot - 2
  const sTop = neckTop + 15
  const sBot = neckBot - 8
  const gapY = (sBot - sTop) / 5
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
    w, h, headerH, legendH, boardTop, boardBot, neckTop, neckBot, sTop, sBot, gapY,
    nutX, rightX, openX, edges, xFret, yString, centerY: (sTop + sBot) / 2, neckW: rightX - nutX,
  }
}

// ————————————————————————————— 4. helpers de dibujo —————————————————————————————

function roundRectPath(c, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2)
  c.beginPath()
  c.moveTo(x + rr, y)
  c.lineTo(x + w - rr, y); c.quadraticCurveTo(x + w, y, x + w, y + rr)
  c.lineTo(x + w, y + h - rr); c.quadraticCurveTo(x + w, y + h, x + w - rr, y + h)
  c.lineTo(x + rr, y + h); c.quadraticCurveTo(x, y + h, x, y + h - rr)
  c.lineTo(x, y + rr); c.quadraticCurveTo(x, y, x + rr, y)
  c.closePath()
}

function dot(c, x, y, r) { c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill() }

function markerPath(c, x, y, r, shape) {
  c.beginPath()
  if (shape === 'diamond') {
    c.moveTo(x, y - r * 1.1); c.lineTo(x + r * 1.1, y); c.lineTo(x, y + r * 1.1); c.lineTo(x - r * 1.1, y); c.closePath()
  } else {
    c.arc(x, y, r, 0, TAU)
  }
}

function drawArrowHead(c, x, y, angle, size, color) {
  c.save(); c.translate(x, y); c.rotate(angle)
  c.beginPath(); c.moveTo(0, 0); c.lineTo(-size, -size * 0.58); c.lineTo(-size, size * 0.58); c.closePath()
  c.fillStyle = color; c.fill(); c.restore()
}

function drawPill(c, cx, cy, text, fg, bg, border, font) {
  c.save()
  c.font = font || '800 7.8px system-ui, sans-serif'
  const tw = c.measureText(text).width
  const pw = tw + 8, ph = 11.5
  roundRectPath(c, cx - pw / 2, cy - ph / 2, pw, ph, 4)
  c.fillStyle = bg || 'rgba(5,10,20,0.86)'; c.fill()
  if (border) { c.strokeStyle = border; c.lineWidth = 1; c.stroke() }
  c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, cx, cy + 0.4)
  c.restore()
}

function drawChip(c, x, cy, w, h, text, fg, bg, border, dotColor) {
  roundRectPath(c, x, cy - h / 2, w, h, h / 2)
  c.fillStyle = bg; c.fill()
  if (border) { c.strokeStyle = border; c.lineWidth = 1; c.stroke() }
  let tx = x + 10
  if (dotColor) { c.fillStyle = dotColor; dot(c, x + 11, cy, 2.6); tx = x + 18 }
  c.fillStyle = fg; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(text, tx, cy + 0.4)
}

function qPoint(p0, cp, p1, t) { const u = 1 - t; return { x: u * u * p0.x + 2 * u * t * cp.x + t * t * p1.x, y: u * u * p0.y + 2 * u * t * cp.y + t * t * p1.y } }
function qTangent(p0, cp, p1, t) { return { x: 2 * (1 - t) * (cp.x - p0.x) + 2 * t * (p1.x - cp.x), y: 2 * (1 - t) * (cp.y - p0.y) + 2 * t * (p1.y - cp.y) } }
function cPoint(p0, c1, c2, p1, t) { const u = 1 - t; return { x: u * u * u * p0.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p1.x, y: u * u * u * p0.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p1.y } }
function cTangent(p0, c1, c2, p1, t) { const u = 1 - t; return { x: 3 * u * u * (c1.x - p0.x) + 6 * u * t * (c2.x - c1.x) + 3 * t * t * (p1.x - c2.x), y: 3 * u * u * (c1.y - p0.y) + 6 * u * t * (c2.y - c1.y) + 3 * t * t * (p1.y - c2.y) } }

function strokeQuadPartial(c, p0, cp, p1, p) {
  c.beginPath()
  const steps = Math.max(2, Math.ceil(18 * p))
  for (let k = 0; k <= steps; k++) {
    const q = qPoint(p0, cp, p1, (k / steps) * p)
    if (k === 0) c.moveTo(q.x, q.y); else c.lineTo(q.x, q.y)
  }
  c.stroke()
}

function strokeCubicPartial(c, p0, c1, c2, p1, p) {
  c.beginPath()
  const steps = Math.max(3, Math.ceil(26 * p))
  for (let k = 0; k <= steps; k++) {
    const q = cPoint(p0, c1, c2, p1, (k / steps) * p)
    if (k === 0) c.moveTo(q.x, q.y); else c.lineTo(q.x, q.y)
  }
  c.stroke()
}

// ————————————————————————————— 4. escena —————————————————————————————

function drawBoard(c, g) {
  const x0 = g.nutX, x1 = g.rightX, y0 = g.neckTop, y1 = g.neckBot
  // fondo del diapasón
  const grad = c.createLinearGradient(0, y0, 0, y1)
  grad.addColorStop(0, '#111d33'); grad.addColorStop(0.5, '#0e192c'); grad.addColorStop(1, '#0b1424')
  roundRectPath(c, x0, y0, x1 - x0, y1 - y0, 7)
  c.fillStyle = grad; c.fill()
  c.strokeStyle = 'rgba(120,150,200,0.20)'; c.lineWidth = 1; c.stroke()
  // inlays (3,5,7,9,12 doble,15,17,19,21,24 doble)
  c.fillStyle = 'rgba(160,190,240,0.20)'
  const cy = (g.yString(2) + g.yString(3)) / 2
  for (const f of [3, 5, 7, 9, 12, 15, 17, 19, 21, 24]) {
    const x = g.xFret(f)
    if (f === 12 || f === 24) {
      dot(c, x, (g.yString(1) + g.yString(2)) / 2, 2.6)
      dot(c, x, (g.yString(3) + g.yString(4)) / 2, 2.6)
    } else {
      dot(c, x, cy, 2.6)
    }
  }
  // trastes
  for (let n = 1; n <= FRETS; n++) {
    const x = g.edges[n]
    const key = n === 12 || n === 24
    c.strokeStyle = key ? 'rgba(180,208,250,0.36)' : 'rgba(150,180,230,0.20)'
    c.lineWidth = n === 24 ? 1.7 : (key ? 1.3 : 1)
    c.beginPath(); c.moveTo(x, y0 + 1); c.lineTo(x, y1 - 1); c.stroke()
  }
  // cejilla
  c.strokeStyle = 'rgba(205,232,255,0.68)'; c.lineWidth = 3.2; c.lineCap = 'round'
  c.beginPath(); c.moveTo(g.nutX, y0 - 1); c.lineTo(g.nutX, y1 + 1); c.stroke()
  // números de traste
  c.font = '600 8.6px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'
  c.fillStyle = 'rgba(138,160,200,0.88)'
  for (let n = 1; n <= FRETS; n++) c.fillText(String(n), g.xFret(n), g.boardTop + 8.5)
  c.font = '600 8px system-ui, sans-serif'; c.fillStyle = 'rgba(138,160,200,0.7)'
  c.fillText('0', g.openX, g.boardTop + 8.5)
  // nombres de cuerda
  c.font = '700 9px system-ui, sans-serif'
  for (let s = 0; s < 6; s++) { c.fillStyle = rgba(STR_COLORS[s], 0.85); c.fillText(STR_NAMES[s], 14, g.yString(s)) }
  // cuerdas
  for (let s = 0; s < 6; s++) {
    const y = g.yString(s)
    c.strokeStyle = rgba(STR_COLORS[s], 0.30); c.lineWidth = STR_WIDTHS[s]; c.lineCap = 'round'
    c.beginPath(); c.moveTo(g.openX + 13, y); c.lineTo(g.rightX, y); c.stroke()
  }
}

function drawSameLink(c, g, a, b, pos, t) {
  const x0 = g.xFret(a.f), y0 = g.yString(a.s), x1 = g.xFret(b.f)
  const dx = x1 - x0
  const peak = 8 + Math.min(3.2, Math.abs(dx) * 0.012)
  const p0 = { x: x0, y: y0 }, cp = { x: (x0 + x1) / 2, y: y0 - peak * 2 }, p1 = { x: x1, y: y0 }
  const startAt = a.start - 360
  const total = Math.max(130, b.start - startAt)
  const prog = clamp((pos - startAt) / total, 0, 1)
  const p = easeOut(prog)
  const fade = pos > b.start ? clamp(1 - (pos - b.start) / 260, 0, 1) : 1
  const alpha = fade * (pos < a.start ? 0.58 : 1)
  if (alpha <= 0.02) return
  let strokeCol = STR_COLORS[a.s], lineW = 2.0, label = ''
  const slideLink = b.slide === 1 || b.slide === 2 || a.slide === 1 || a.slide === 2
  if (slideLink) {
    strokeCol = C_SLIDE; lineW = 2.5
    label = (b.slide === 2 || a.slide === 2) ? 'slide leg.' : 'slide'
  } else if (b.hammer || b.pull) {
    const isPull = b.pull || b.f < a.f
    label = isPull ? 'P' : 'H'
    strokeCol = '#c8f6ff'
  }
  if (p > 0.015) {
    c.save(); c.lineCap = 'round'; c.lineJoin = 'round'
    c.strokeStyle = rgba(strokeCol, 0.16 * alpha); c.lineWidth = lineW + 5
    strokeQuadPartial(c, p0, cp, p1, p)
    c.strokeStyle = rgba(strokeCol, 0.92 * alpha); c.lineWidth = lineW
    strokeQuadPartial(c, p0, cp, p1, p)
    const tip = qPoint(p0, cp, p1, p), tg = qTangent(p0, cp, p1, p)
    if (Math.hypot(tg.x, tg.y) > 0.5) drawArrowHead(c, tip.x, tip.y, Math.atan2(tg.y, tg.x), 5.2, rgba(strokeCol, 0.95 * alpha))
    // chispa que viaja de la nota actual a la siguiente durante el intervalo
    if (alpha > 0.35 && pos >= a.start && b.start > a.start) {
      const q = clamp((pos - a.start) / (b.start - a.start), 0, 1)
      if (q > 0.015 && q < 0.985) {
        const sp = qPoint(p0, cp, p1, q * p)
        c.save(); c.shadowColor = rgba(strokeCol, 0.9); c.shadowBlur = 8
        c.fillStyle = 'rgba(255,255,255,0.96)'; dot(c, sp.x, sp.y, 2.3); c.restore()
      }
    }
    c.restore()
  }
  if (label && alpha > 0.25) {
    drawPill(c, (x0 + x1) / 2, y0 - 6.4, label, rgba(strokeCol, Math.min(1, alpha + 0.15)), 'rgba(5,10,20,0.88)', rgba(strokeCol, 0.45 * alpha), '800 7.8px system-ui, sans-serif')
  }
}

function drawCrossLink(c, g, a, b, pos, t) {
  const x0 = g.xFret(a.f), y0 = g.yString(a.s), x1 = g.xFret(b.f), y1 = g.yString(b.s)
  const startAt = a.start - 280
  const total = Math.max(150, b.start - startAt)
  const p = easeInOut(clamp((pos - startAt) / total, 0, 1))
  const fade = pos > b.start ? clamp(1 - (pos - b.start) / 260, 0, 1) : 1
  const alpha = fade * (pos < a.start ? 0.52 : 0.90)
  if (alpha <= 0.02 || p <= 0.01) return
  const p0 = { x: x0, y: y0 }, p1 = { x: x1, y: y1 }
  const dx = x1 - x0, dy = y1 - y0
  const c1 = { x: x0 + dx * 0.40, y: y0 + dy * 0.03 }
  const c2 = { x: x0 + dx * 0.60, y: y1 - dy * 0.03 }
  c.save(); c.lineCap = 'round'; c.lineJoin = 'round'
  c.setLineDash([4.5, 4.5]); c.lineDashOffset = -(t * 26)
  c.strokeStyle = rgba(C_CROSS, 0.16 * alpha); c.lineWidth = 5.5
  strokeCubicPartial(c, p0, c1, c2, p1, p)
  c.strokeStyle = rgba(C_CROSS, 0.88 * alpha); c.lineWidth = 1.7
  strokeCubicPartial(c, p0, c1, c2, p1, p)
  c.setLineDash([])
  const tip = cPoint(p0, c1, c2, p1, p), tg = cTangent(p0, c1, c2, p1, p)
  if (Math.hypot(tg.x, tg.y) > 0.5) drawArrowHead(c, tip.x, tip.y, Math.atan2(tg.y, tg.x), 5, rgba(C_CROSS, 0.95 * alpha))
  c.restore()
}

function drawLinks(c, g, plan, links, pos, t) {
  const notes = plan.notes
  for (let i = 0; i < notes.length; i++) {
    const j = links.crossNext[i]
    if (j < 0) continue
    const a = notes[i], b = notes[j]
    if (pos < a.start - 290 || b.start - pos > LEAD_MS || pos > b.start + 270) continue
    drawCrossLink(c, g, a, b, pos, t)
  }
  for (let i = 0; i < notes.length; i++) {
    const j = links.nextSame[i]
    if (j < 0) continue
    const a = notes[i], b = notes[j]
    if (b.start - a.start <= 0) continue
    if (pos < a.start - 380 || b.start - pos > LEAD_MS || pos > b.start + 270) continue
    drawSameLink(c, g, a, b, pos, t)
  }
}

function bendAmount(n, age, dur) {
  const rise = clamp(dur * 0.35, 140, 420)
  let a = clamp(age / rise, 0, 1)
  if (n.bendRel) {
    const r0 = dur * 0.62
    if (age > r0) a *= clamp(1 - (age - r0) / Math.max(80, dur - r0), 0, 1)
  }
  return easeInOut(a)
}

// Deformación de la cuerda bajo notas activas: bend (joroba que sube y baja) y vibrato (onda).
function drawStringFx(c, g, notes, pos, t) {
  for (const n of notes) {
    if (n.start > pos) break
    if (pos >= n.end || pos < n.start) continue
    if (!(n.bend > 0) && !n.vibrato) continue
    const x = g.xFret(n.f), y = g.yString(n.s), col = STR_COLORS[n.s]
    const age = pos - n.start, dur = Math.max(1, n.end - n.start)
    c.save()
    // ocultar el tramo recto de la cuerda bajo la nota
    c.strokeStyle = '#0e192c'; c.lineWidth = STR_WIDTHS[n.s] + 3.2; c.lineCap = 'butt'
    c.beginPath(); c.moveTo(x - 22, y); c.lineTo(x + 22, y); c.stroke()
    if (n.bend > 0) {
      const amt = bendAmount(n, age, dur)
      const hh = Math.min(16, 4 + (n.bend / 100) * 4.5) * amt
      c.strokeStyle = rgba(col, 0.96); c.lineWidth = Math.max(1.9, STR_WIDTHS[n.s] + 0.6); c.lineCap = 'round'
      c.shadowColor = rgba(col, 0.75); c.shadowBlur = 7
      c.beginPath(); c.moveTo(x - 22, y); c.quadraticCurveTo(x, y - hh * 2, x + 22, y); c.stroke()
    } else {
      const amp = 2.4 * clamp(age / 130, 0.35, 1)
      const ph = t * TAU * 5.5
      c.strokeStyle = 'rgba(233,251,255,0.94)'; c.lineWidth = Math.max(1.6, STR_WIDTHS[n.s] + 0.3); c.lineCap = 'round'
      c.shadowColor = rgba(col, 0.85); c.shadowBlur = 5
      c.beginPath()
      for (let k = 0; k <= 30; k++) {
        const u = k / 30, xx = x - 20 + u * 40, env = Math.sin(u * Math.PI)
        const yy = y + Math.sin(u * Math.PI * 4 + ph) * amp * env
        if (k === 0) c.moveTo(xx, yy); else c.lineTo(xx, yy)
      }
      c.stroke()
    }
    c.restore()
  }
}

function techSummary(n) {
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

function drawTechBadges(c, g, n, x, y, r, alpha, state) {
  const badges = []
  if (n.bend > 0) badges.push({ t: (n.bendRel ? '↑↓' : '↑') + bendLabel(n.bend), c: C_BEND })
  if (n.tap) badges.push({ t: 'T', c: C_TAP })
  if (n.slap) badges.push({ t: 'S', c: '#ffb36b' })
  if (n.pop) badges.push({ t: 'P', c: '#ffb36b' })
  if (n.palmMute) badges.push({ t: 'P.M.', c: '#c9d6ee' })
  if (n.trem > 0 || n.tremolo) badges.push({ t: '///', c: '#9ec5ff' })
  if (n.trill) badges.push({ t: 'tr', c: '#7ef0ff' })
  if (n.vibrato) badges.push({ t: '~', c: '#bff4ff' })
  if (n.letRing) badges.push({ t: 'L.R.', c: '#9db2d6' })
  if (n.slide === 3 || n.slide === 5) badges.push({ t: '\\', c: C_SLIDE })
  else if (n.slide === 4 || n.slide === 6) badges.push({ t: '/', c: C_SLIDE })
  if (!badges.length) return
  const txt = badges.slice(0, 3).map(b => b.t).join(' · ')
  const col = badges[0].c
  c.save()
  c.font = '800 7.8px system-ui, sans-serif'
  const tw = c.measureText(txt).width + 10
  const cx = clamp(x + r + 4 + tw / 2, 8 + tw / 2, g.w - 12 - tw / 2)
  const cy = y - r - 3.4
  roundRectPath(c, cx - tw / 2, cy - 5.6, tw, 11.2, 4)
  c.fillStyle = 'rgba(5,10,20,0.84)'; c.fill()
  c.strokeStyle = rgba(col, 0.4 * Math.min(1, alpha + 0.15)); c.lineWidth = 1; c.stroke()
  // varios badges: cada uno con su color
  c.textAlign = 'left'; c.textBaseline = 'middle'
  let tx = cx - tw / 2 + 5
  let shown = 0
  for (const b of badges) {
    if (shown >= 3) break
    if (shown > 0) {
      c.fillStyle = rgba('#9db2d6', 0.55 * Math.min(1, alpha + 0.1)); c.fillText('·', tx, cy + 0.3)
      tx += c.measureText('·').width + 1.2
    }
    c.fillStyle = rgba(b.c, Math.min(1, alpha + 0.22)); c.fillText(b.t, tx, cy + 0.3)
    tx += c.measureText(b.t).width + 1.6
    shown++
  }
  c.restore()
}

function drawBendCurve(c, g, n, x, y, alpha, amt, ghost) {
  if (!(n.bend > 0)) return
  const cents = n.bend
  c.save()
  if (ghost) {
    const h = 7 + Math.min(10, (cents / 100) * 4)
    c.strokeStyle = rgba(C_BEND, 0.62 * alpha); c.lineWidth = 1.5; c.lineCap = 'round'; c.setLineDash([3, 3])
    c.beginPath(); c.moveTo(x + 3, y - 6); c.quadraticCurveTo(x + 12, y - 7, x + 15, y - 5 - h); c.stroke()
    c.setLineDash([])
    drawArrowHead(c, x + 15, y - 5 - h, Math.atan2(-h, 3), 4.4, rgba(C_BEND, 0.78 * alpha))
    c.restore(); return
  }
  const hh = Math.min(16, 5 + (cents / 100) * 4.5) * amt
  const tx = x + 18, ty = y - 6 - hh
  c.strokeStyle = rgba(C_BEND, 0.92); c.lineWidth = 2.0; c.lineCap = 'round'
  c.beginPath(); c.moveTo(x + 4, y - 3.5); c.quadraticCurveTo(x + 12, y - 6, tx, ty); c.stroke()
  drawArrowHead(c, tx, ty, Math.atan2(ty - (y - 6), tx - (x + 12)), 4.4, rgba(C_BEND, 0.96))
  if (hh > 0.4) {
    c.strokeStyle = rgba(C_BEND, 0.38); c.lineWidth = 1; c.setLineDash([2, 3])
    c.beginPath(); c.moveTo(x, y - hh); c.lineTo(tx, ty); c.stroke(); c.setLineDash([])
    c.fillStyle = rgba(C_BEND, 0.96); c.strokeStyle = 'rgba(255,255,255,0.85)'; c.lineWidth = 1
    dot(c, x, y - hh, 2.8); c.beginPath(); c.arc(x, y - hh, 2.8, 0, TAU); c.stroke()
  }
  c.restore()
}

function drawSlideArrows(c, n, x, y, alpha) {
  const sl = n.slide
  if (sl !== 3 && sl !== 4 && sl !== 5 && sl !== 6) return
  const col = rgba(C_SLIDE, Math.min(1, 0.85 * (alpha + 0.1)))
  c.save(); c.strokeStyle = col; c.lineWidth = 1.9; c.lineCap = 'round'
  if (sl === 3 || sl === 4) {
    const dir = sl === 3 ? 1 : -1
    const x1 = x + 25, y1 = y + dir * 15
    c.beginPath(); c.moveTo(x + 8, y + dir * 5); c.quadraticCurveTo(x + 18, y + dir * 8, x1, y1); c.stroke()
    drawArrowHead(c, x1, y1, Math.atan2(y1 - (y + dir * 8), x1 - (x + 18)), 4.2, col)
  } else {
    const dir = sl === 5 ? 1 : -1
    const x1 = x - 8, y1 = y + dir * 5
    c.beginPath(); c.moveTo(x - 25, y + dir * 15); c.quadraticCurveTo(x - 18, y + dir * 8, x1, y1); c.stroke()
    drawArrowHead(c, x1, y1, Math.atan2(y1 - (y + dir * 8), x1 - (x - 18)), 4.2, col)
  }
  c.restore()
}

function drawReleaseNote(c, g, n, pos) {
  const f = clamp(1 - (pos - n.end) / TRAIL_MS, 0, 1)
  const col = n.harmonic ? C_HARM : STR_COLORS[n.s]
  c.save(); c.strokeStyle = rgba(col, 0.5 * f); c.lineWidth = 1.6
  c.beginPath(); c.arc(g.xFret(n.f), g.yString(n.s), 10.4 + 7 * (1 - f), 0, TAU); c.stroke(); c.restore()
}

function drawGhostNote(c, g, n, pos, t, collide) {
  const dt = n.start - pos
  if (dt <= 0 || dt > LEAD_MS) return
  const x0 = g.xFret(n.f), y0 = g.yString(n.s)
  const col0 = n.harmonic ? C_HARM : (n.dead ? '#9db2d6' : STR_COLORS[n.s])
  // Nota repetida en la MISMA cuerda y traste que una nota activa: en vez de taparla, se dibuja
  // un anillo de cuenta atrás a su alrededor y una etiqueta con el traste que se aproxima.
  if (collide) {
    const e0 = easeOut(1 - dt / LEAD_MS)
    const a0 = 0.3 + 0.68 * e0
    const rr0 = 15.2 + 2.4 * (1 - e0)
    c.save()
    c.strokeStyle = rgba(col0, 0.26 + 0.2 * e0); c.lineWidth = 1.1; c.setLineDash([3, 3])
    c.beginPath(); c.arc(x0, y0, rr0, 0, TAU); c.stroke(); c.setLineDash([])
    c.strokeStyle = rgba(col0, 0.92 * Math.min(1, a0 + 0.08)); c.lineWidth = 2.1; c.lineCap = 'round'
    c.beginPath(); c.arc(x0, y0, rr0, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(dt / LEAD_MS, 0, 1)); c.stroke()
    // mini etiqueta circular a la derecha del anillo
    const tx = x0 + rr0 + 7.2, ty = y0 - 1
    c.fillStyle = 'rgba(5,10,20,0.9)'; c.strokeStyle = rgba(col0, 0.75 * Math.min(1, a0 + 0.1)); c.lineWidth = 1.2
    c.beginPath(); c.arc(tx, ty, 6.2, 0, TAU); c.fill(); c.stroke()
    c.fillStyle = rgba(col0, Math.min(1, a0 + 0.15)); c.textAlign = 'center'; c.textBaseline = 'middle'
    c.font = '800 7.4px system-ui, sans-serif'; c.fillText(n.dead ? '×' : String(n.f), tx, ty + 0.4)
    c.restore()
    return
  }
  const prog = 1 - dt / LEAD_MS, e = easeOut(prog)
  const a = 0.16 + 0.82 * e
  const x = g.xFret(n.f), y = g.yString(n.s) - 7 * (1 - e)
  const r = 12.2 - 2.0 * e
  const col = n.harmonic ? C_HARM : (n.dead ? '#9db2d6' : STR_COLORS[n.s])
  const shape = n.harmonic ? 'diamond' : 'circle'
  c.save()
  // anillo de cuenta atrás: se vacía a medida que llega el ataque
  const rr = r + 5.2
  c.strokeStyle = rgba(col, 0.18); c.lineWidth = 1.1; c.beginPath(); c.arc(x, y, rr, 0, TAU); c.stroke()
  c.strokeStyle = rgba(col, 0.86 * Math.min(1, a + 0.08)); c.lineWidth = 2.0; c.lineCap = 'round'
  c.beginPath(); c.arc(x, y, rr, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(dt / LEAD_MS, 0, 1)); c.stroke()
  // marcador fantasma
  markerPath(c, x, y, r, shape)
  c.fillStyle = rgba(col, (n.ghost ? 0.04 : 0.11) * a + 0.03); c.fill()
  c.save(); c.setLineDash([3.2, 3.2]); c.strokeStyle = rgba(col, Math.min(1, a + 0.12)); c.lineWidth = 1.6; c.stroke(); c.restore()
  c.textAlign = 'center'; c.textBaseline = 'middle'
  if (n.dead) {
    c.strokeStyle = rgba(col, Math.min(1, a + 0.12)); c.lineWidth = 1.9; c.lineCap = 'round'
    c.beginPath(); c.moveTo(x - 4, y - 4); c.lineTo(x + 4, y + 4); c.moveTo(x + 4, y - 4); c.lineTo(x - 4, y + 4); c.stroke()
  } else if (n.ghost) {
    c.font = '700 8px system-ui, sans-serif'; c.fillStyle = rgba(col, Math.min(1, a + 0.16)); c.fillText('(' + n.f + ')', x, y + 0.5)
  } else {
    c.font = '700 10px system-ui, sans-serif'; c.fillStyle = rgba(col, Math.min(1, a + 0.18)); c.fillText(String(n.f), x, y + 0.5)
  }
  drawTechBadges(c, g, n, x, y, r, a, 'ghost')
  drawBendCurve(c, g, n, x, y, a, 0, true)
  drawSlideArrows(c, n, x, y, a)
  c.restore()
}

function drawActiveNote(c, g, n, pos, t, playing) {
  const age = pos - n.start, dur = Math.max(1, n.end - n.start)
  const x = g.xFret(n.f), y = g.yString(n.s)
  const col = n.harmonic ? C_HARM : (n.dead ? '#9db2d6' : STR_COLORS[n.s])
  const shape = n.harmonic ? 'diamond' : 'circle'
  const r = n.ghost ? 11.0 : 10.4
  c.save()
  // estela de impacto
  if (playing && age < 230) {
    const k = age / 230
    c.save(); c.strokeStyle = rgba(col, (1 - k) * 0.75); c.lineWidth = 2.2
    c.beginPath(); c.arc(x, y, r + 2 + 14 * easeOut(k), 0, TAU); c.stroke(); c.restore()
  }
  // let ring: halo discontinuo giratorio
  if (n.letRing) {
    c.save(); c.strokeStyle = rgba(col, 0.6); c.lineWidth = 1.2; c.setLineDash([3, 4]); c.lineDashOffset = -t * 10
    c.beginPath(); c.arc(x, y, r + 5, 0, TAU); c.stroke(); c.restore()
  }
  // acento: chevron a la izquierda
  if (n.accent) {
    c.save(); c.strokeStyle = 'rgba(255,255,255,0.96)'; c.lineWidth = 2.0; c.lineJoin = 'miter'; c.lineCap = 'round'
    const cx = x - r - 4.6
    c.beginPath(); c.moveTo(cx - 3.4, y - 4.4); c.lineTo(cx + 1.4, y); c.lineTo(cx - 3.4, y + 4.4); c.stroke(); c.restore()
  }
  // tap: doble anillo rosa
  if (n.tap) { c.save(); c.strokeStyle = rgba(C_TAP, 0.92); c.lineWidth = 1.6; c.beginPath(); c.arc(x, y, r + 3.4, 0, TAU); c.stroke(); c.restore() }
  // marcador principal
  markerPath(c, x, y, r, shape)
  if (n.palmMute) {
    c.save(); c.fillStyle = rgba(col, n.ghost ? 0.5 : 0.8); c.fill()
    c.strokeStyle = 'rgba(230,242,255,0.75)'; c.lineWidth = 1.4; c.stroke()
    c.strokeStyle = 'rgba(219,231,255,0.86)'; c.lineWidth = 2; c.lineCap = 'round'
    c.beginPath(); c.moveTo(x - 6, y + r + 4.2); c.lineTo(x + 6, y + r + 4.2); c.stroke(); c.restore()
    c.save(); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#05101f'; c.font = (n.f > 9 ? '800 9.4px' : '800 11px') + ' system-ui, sans-serif'; c.fillText(String(n.f), x, y + 0.5); c.restore()
  } else if (n.dead) {
    c.save(); c.fillStyle = rgba(col, 0.35); c.fill(); c.strokeStyle = rgba(col, 0.95); c.lineWidth = 1.6; c.stroke()
    c.strokeStyle = '#eaf4ff'; c.lineWidth = 2.2; c.lineCap = 'round'
    c.beginPath(); c.moveTo(x - 4.2, y - 4.2); c.lineTo(x + 4.2, y + 4.2); c.moveTo(x + 4.2, y - 4.2); c.lineTo(x - 4.2, y + 4.2); c.stroke(); c.restore()
  } else {
    c.save()
    c.shadowColor = rgba(col, 0.9); c.shadowBlur = n.harmonic ? 16 : 12
    const grad = c.createLinearGradient(x - r, y - r, x + r, y + r)
    grad.addColorStop(0, n.harmonic ? '#efe4ff' : '#ffffff')
    grad.addColorStop(0.24, rgba(col, n.ghost ? 0.72 : 1))
    grad.addColorStop(1, rgba(col, n.ghost ? 0.5 : 0.84))
    c.fillStyle = grad; c.fill(); c.restore()
    c.save(); c.strokeStyle = 'rgba(255,255,255,0.58)'; c.lineWidth = 1.1; markerPath(c, x, y, r, shape); c.stroke(); c.restore()
    c.save(); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#05101f'
    if (n.ghost) { c.font = '800 8.2px system-ui, sans-serif'; c.fillText('(' + n.f + ')', x, y + 0.5) }
    else { c.font = (n.f > 9 ? '800 9.4px' : '800 11px') + ' system-ui, sans-serif'; c.fillText(String(n.f), x, y + 0.5) }
    c.restore()
  }
  // staccato: punto a la derecha
  if (n.staccato) { c.save(); c.fillStyle = 'rgba(235,244,255,0.95)'; dot(c, x + r + 2.4, y + 0.6, 1.9); c.restore() }
  // técnicas
  drawTechBadges(c, g, n, x, y, r, 1, 'active')
  drawBendCurve(c, g, n, x, y, 1, bendAmount(n, age, dur), false)
  drawSlideArrows(c, n, x, y, 1)
  // trill: traste alterno pulsante
  if (n.trill && n.trillFret > 0 && n.trillFret !== n.f) {
    const xt = g.xFret(n.trillFret)
    const step = 30000 / (n.bpm || 120) // corchea en ms (250 ms a 120 BPM)
    const alt = Math.floor(age / step) % 2 === 1
    c.save()
    c.strokeStyle = rgba(col, alt ? 0.7 : 0.3); c.lineWidth = 1.4; c.setLineDash([2.5, 3])
    c.beginPath(); c.moveTo(x + (xt > x ? r : -r), y); c.lineTo(xt + (xt > x ? -r : r), y); c.stroke(); c.setLineDash([])
    const rr = alt ? 9.2 : 7.6
    markerPath(c, xt, y, rr, shape)
    c.fillStyle = rgba(col, alt ? 0.92 : 0.2); c.fill()
    c.strokeStyle = rgba(col, alt ? 1 : 0.55); c.lineWidth = 1.5; c.stroke()
    c.fillStyle = alt ? '#05101f' : rgba(col, 0.9); c.font = '800 8.5px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'
    c.fillText(String(n.trillFret), xt, y + 0.5)
    c.restore()
  }
  c.restore()
}

function buildHint(notes, pos) {
  const act = []
  let next = null
  for (const n of notes) {
    if (n.start <= pos + 0.5 && pos < n.end) { if (act.length < 3) act.push(n) }
    if (n.start > pos + 0.5) { next = n; break }
  }
  const parts = []
  if (act.length) parts.push('AHORA ' + act.map(n => n.f + '·' + n.name).join(' + '))
  if (next) {
    const tech = techSummary(next)
    parts.push('SIGUE ' + next.f + '·' + next.name + (tech ? ' (' + tech + ')' : ''))
  }
  return parts.join('   ·   ')
}

function drawHeader(c, g, plan, info, notes, pos) {
  const y = 15
  c.save(); c.textBaseline = 'middle'
  c.textAlign = 'left'; c.font = '800 9.5px system-ui, sans-serif'; c.fillStyle = 'rgba(126,240,255,0.96)'
  const title = 'MÁSTIL · 24 TRASTES'
  c.fillText(title, 16, y)
  let lx = 16 + c.measureText(title).width + 10
  const tname = info.trackName || ('Pista ' + (plan.track + 1))
  c.font = '600 10px system-ui, sans-serif'
  let tw = c.measureText(tname).width + 26
  drawChip(c, lx, y, tw, 18, tname, '#c6e4ff', 'rgba(21,36,62,0.92)', 'rgba(95,135,198,0.55)', '#7ef0ff')
  lx += tw + 8
  let stText = '■ LISTO', stCol = '#9db2d6'
  if (info.stateNum === 1) { stText = '▶ REPRODUCIENDO'; stCol = '#7ef0ff' }
  else if (info.stateNum === 2) { stText = '❚❚ EN PAUSA'; stCol = '#ffd166' }
  c.font = '700 9px system-ui, sans-serif'
  tw = c.measureText(stText).width + 20
  drawChip(c, lx, y, tw, 18, stText, stCol, 'rgba(14,24,42,0.92)', rgba(stCol, 0.38), null)
  lx += tw + 12
  // derecha: BPM y tiempo
  let rx = g.w - 16
  c.textAlign = 'right'; c.font = '800 10.5px system-ui, sans-serif'; c.fillStyle = 'rgba(180,248,255,0.96)'
  const bpmTxt = '♩ = ' + info.effBpm + ' BPM'
  c.fillText(bpmTxt, rx, y); rx -= c.measureText(bpmTxt).width + 14
  c.font = '600 10px system-ui, sans-serif'; c.fillStyle = 'rgba(150,176,220,0.95)'
  const timeTxt = fmtTime(pos)
  c.fillText(timeTxt, rx, y); rx -= c.measureText(timeTxt).width + 14
  if (notes.length && rx > lx + 120) {
    c.font = '600 9.5px system-ui, sans-serif'; c.fillStyle = 'rgba(205,224,250,0.92)'
    c.fillText(buildHint(notes, pos), rx, y, rx - lx)
  }
  c.restore()
}

function drawLegend(c, g) {
  const y = g.h - 12
  let x = 16
  c.save(); c.textBaseline = 'middle'; c.textAlign = 'left'
  // muestras de líneas: misma cuerda (arco sólido) / otra cuerda (arco discontinuo rosa)
  const samples = [
    { kind: 'line', col: STR_COLORS[0], label: 'misma cuerda' },
    { kind: 'dash', col: C_CROSS, label: 'cambia de cuerda' },
  ]
  c.font = '600 8.6px system-ui, sans-serif'
  for (const sm of samples) {
    const lw = c.measureText(sm.label).width
    if (x + 18 + 5 + lw > g.w - 12) break
    c.strokeStyle = rgba(sm.col, 0.9); c.lineWidth = 2; c.lineCap = 'round'
    if (sm.kind === 'dash') c.setLineDash([4, 3])
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + 18, y); c.stroke(); c.setLineDash([])
    c.fillStyle = 'rgba(150,172,210,0.9)'; c.fillText(sm.label, x + 23, y + 0.4)
    x += 23 + lw + 14
  }
  const items = [
    ['H / P', 'ligado', '#c8f6ff'], ['/', 'slide', C_SLIDE], ['↑½', 'bend', C_BEND], ['~', 'vibrato', '#bff4ff'],
    ['T', 'tap', C_TAP], ['◇', 'armónico', C_HARM], ['///', 'trémolo', '#9ec5ff'], ['tr', 'trill', '#7ef0ff'],
    ['P.M.', 'palm mute', '#c9d6ee'], ['>', 'acento', '#ffffff'], ['↑↓', 'bend-release', C_BEND],
  ]
  for (const it of items) {
    c.font = '800 8.6px system-ui, sans-serif'
    const kw = c.measureText(it[0]).width
    c.font = '600 8.6px system-ui, sans-serif'
    const lw = c.measureText(it[1]).width
    const total = kw + 4 + lw
    if (x + total > g.w - 12) break
    c.font = '800 8.6px system-ui, sans-serif'; c.fillStyle = rgba(it[2], 0.95); c.fillText(it[0], x, y + 0.4)
    c.font = '600 8.6px system-ui, sans-serif'; c.fillStyle = 'rgba(150,172,210,0.9)'; c.fillText(it[1], x + kw + 4, y + 0.4)
    x += total + 12
  }
  c.restore()
}

function drawCenterMessage(c, g, title, sub) {
  c.save()
  c.textAlign = 'center'; c.textBaseline = 'middle'
  const cy = (g.sTop + g.sBot) / 2
  const pw = Math.min(g.w - 60, 520)
  roundRectPath(c, g.w / 2 - pw / 2, cy - 25, pw, 50, 12)
  c.fillStyle = 'rgba(8,14,28,0.78)'; c.fill(); c.strokeStyle = 'rgba(90,125,185,0.35)'; c.lineWidth = 1; c.stroke()
  c.font = '800 11px system-ui, sans-serif'; c.fillStyle = 'rgba(190,235,255,0.96)'; c.fillText(title, g.w / 2, cy - 8)
  c.font = '600 9.5px system-ui, sans-serif'; c.fillStyle = 'rgba(150,172,210,0.9)'; c.fillText(sub, g.w / 2, cy + 9)
  c.restore()
}

function drawScene(c, g, plan, links, pos, playing, t, info) {
  c.clearRect(0, 0, g.w, g.h)
  drawBoard(c, g)
  const notes = plan.notes
  if (!info.percussion && notes.length) {
    drawStringFx(c, g, notes, pos, t)
    drawLinks(c, g, plan, links, pos, t)
    for (const n of notes) {
      if (n.start > pos) break
      if (n.end <= pos && pos - n.end <= TRAIL_MS) drawReleaseNote(c, g, n, pos)
    }
    const activeKeys = {}
    for (const n of notes) {
      if (n.start > pos) break
      if (pos >= n.start && pos < n.end) activeKeys[n.s + ':' + n.f] = true
    }
    const collideDrawn = {}
    for (const n of notes) {
      if (n.start <= pos) continue
      if (n.start - pos > LEAD_MS) break
      const ck = n.s + ':' + n.f
      const collide = !!activeKeys[ck]
      if (collide && collideDrawn[ck]) continue
      if (collide) collideDrawn[ck] = true
      drawGhostNote(c, g, n, pos, t, collide)
    }
    for (const n of notes) {
      if (n.start > pos) break
      if (pos >= n.start && pos < n.end) drawActiveNote(c, g, n, pos, t, playing)
    }
  }
  drawHeader(c, g, plan, info, info.percussion ? [] : notes, pos)
  drawLegend(c, g)
  if (info.percussion) drawCenterMessage(c, g, 'PISTA DE PERCUSIÓN', 'Elige una pista con cuerdas para ver el mástil animado')
  else if (!notes.length) drawCenterMessage(c, g, 'SIN NOTAS EN ESTA PISTA', 'Cambia a una pista melódica o carga otra canción')
}

// ————————————————————————————— 5. motor + bucle de animación —————————————————————————————

export function initFretboard(ui) {
  const panel = document.getElementById('gb-fret')
  const canvas = document.getElementById('gb-fret-canvas')
  if (!panel || !canvas) return null
  const ctx = canvas.getContext('2d')
  let visible = false, raf = 0, plan = null, links = null, rev = -1, lastKey = '', lastState = -1
  let trackMeta = { name: '', percussion: false }
  let geo = null, cssW = 0, cssH = 0, dpr = 1, frames = 0, lastError = null, previewPos = null

  function resize() {
    const cw = Math.max(1, Math.round(panel.clientWidth || 1))
    const ch = Math.max(1, Math.round(panel.clientHeight || 1))
    const nd = Math.min(2, Math.max(1, window.devicePixelRatio || 1))
    if (cw === cssW && ch === cssH && nd === dpr && geo) return false
    cssW = cw; cssH = ch; dpr = nd
    canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr)
    geo = computeGeometry(cw, ch)
    lastKey = ''
    return true
  }

  function loadPlan(force) {
    if (!force && plan) return
    let text = ''
    try { text = (ui && ui.fretboardPlan) ? (ui.fretboardPlan() || '') : '' } catch (e) { text = ''; lastError = String(e) }
    plan = parsePlan(text)
    links = buildLinks(plan.notes)
    let tracks = []
    try { const a = window.__gbAudio; if (a && a.tracks) tracks = a.tracks() } catch (e) { tracks = [] }
    const tr = tracks.find(t => t.id === plan.track)
    trackMeta = tr ? { name: tr.name, percussion: !!tr.percussion } : { name: '', percussion: false }
    lastKey = ''
  }

  function makeInfo(sm) {
    let st = null
    try { st = ui.audioState ? ui.audioState() : null } catch (e) { st = null }
    const stateNum = st ? (st[1] | 0) : (sm && sm.playing ? 1 : 0)
    const effBpm = st ? Math.round(st[4] || 120) : 120
    return { stateNum, effBpm, trackName: trackMeta.name, percussion: trackMeta.percussion }
  }

  function drawAt(pos, playing, sm, nowMs) {
    if (!geo || !plan || !links) return
    const info = makeInfo(sm)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    drawScene(ctx, geo, plan, links, pos, playing, nowMs / 1000, info)
    frames++
  }

  function frame(nowMs) {
    raf = 0
    if (!visible) return
    raf = requestAnimationFrame(frame)
    let sm = { pos: 0, playing: false, state: 0, speed: 1 }
    try { const a = window.__gbAudio; if (a && a.smooth) sm = a.smooth() || sm } catch (e) {}
    let r = rev
    try { if (ui && ui.fretboardRev) r = ui.fretboardRev() >>> 0 } catch (e) {}
    if (r !== rev || !plan) { rev = r; loadPlan(true) }
    if (resize()) lastKey = ''
    try {
      if (sm.playing) {
        lastState = 1
        previewPos = null
        drawAt(sm.pos, true, sm, nowMs)
      } else {
        if (lastState === 1) lastKey = ''
        lastState = sm.state
        if (previewPos !== null) {
          const key = 'preview|' + previewPos + '|' + cssW + 'x' + cssH + '|' + rev
          if (key !== lastKey) { drawAt(previewPos, false, sm, nowMs); lastKey = key }
        } else {
          const st = Math.round(sm.pos * 10) / 10
          const key = st + '|' + sm.state + '|' + cssW + 'x' + cssH + '|' + rev
          if (key !== lastKey) { drawAt(sm.pos, false, sm, nowMs); lastKey = key }
        }
      }
    } catch (e) {
      lastError = String(e && e.stack ? e.stack : e)
      console.warn('GuitarBook fretboard:', e)
    }
  }

  function setVisible(on) {
    visible = !!on
    panel.hidden = !visible
    if (visible) {
      resize()
      rev = -1
      loadPlan(true)
      lastKey = ''
      if (!raf) raf = requestAnimationFrame(frame)
    } else {
      if (raf) { cancelAnimationFrame(raf); raf = 0 }
    }
  }

  window.addEventListener('resize', () => { if (visible) { resize(); lastKey = '' } })
  window.addEventListener('gb-plan', () => { rev = -1; lastKey = '' })

  const api = {
    setVisible,
    refresh: () => { rev = -1; lastKey = ''; if (visible) loadPlan(true) },
    preview: (ms) => { previewPos = (typeof ms === 'number' && isFinite(ms)) ? ms : null; lastKey = '' },
    state: () => ({
      visible, frames, lastError, rev, css: [cssW, cssH], dpr,
      notes: plan ? plan.notes.length : 0, track: plan ? plan.track : -1,
      trackName: trackMeta.name, percussion: trackMeta.percussion, previewPos, lastKey,
    }),
  }
  window.__gbFretboard = api
  return api
}