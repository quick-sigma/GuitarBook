'use strict'
// GuitarBook — render Canvas2D del mástil (capa de presentación desacoplada del motor).
// No conoce el DOM de la app ni el scheduler: recibe plan/enlaces/posición/política y pinta.
// Optimizado para tiempo real: sin shadowBlur, sin gradientes por frame, colores cacheados,
// capa fija (diapasón + leyenda) que se pinta una sola vez en otro canvas.

import {
  STR_COLORS, STR_NAMES, STR_WIDTHS, C_BEND, C_HARM, C_TAP, C_CROSS, C_SLIDE, C_HAND, C_CHORD, TAU, FRETS,
  rgba, clamp, easeOut, easeInOut, fmtTime, bendLabel, noteName, parsePlan, buildLinks, computeGeometry,
  computeHand, fingerOf, ghostTier, makeWindows, normalizeSettings, visualPolicy, techSummary,
  chordAt, chordForNoteStart, chordVoicing, handFromVoicing,
} from './fretboard-model.js'

export const HEADER_RIGHT = 104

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
  if (shape === 'diamond') { c.moveTo(x, y - r * 1.12); c.lineTo(x + r * 1.12, y); c.lineTo(x, y + r * 1.12); c.lineTo(x - r * 1.12, y); c.closePath() }
  else c.arc(x, y, r, 0, TAU)
}
function drawArrowHead(c, x, y, angle, size, color) {
  c.save(); c.translate(x, y); c.rotate(angle)
  c.beginPath(); c.moveTo(0, 0); c.lineTo(-size, -size * 0.58); c.lineTo(-size, size * 0.58); c.closePath()
  c.fillStyle = color; c.fill(); c.restore()
}
function drawPill(c, cx, cy, text, fg, bg, border, font) {
  c.save()
  c.font = font || '800 7.6px system-ui, sans-serif'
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
  const steps = Math.max(2, Math.ceil(14 * p))
  for (let k = 0; k <= steps; k++) {
    const q = qPoint(p0, cp, p1, (k / steps) * p)
    if (k === 0) c.moveTo(q.x, q.y); else c.lineTo(q.x, q.y)
  }
  c.stroke()
}
function strokeCubicPartial(c, p0, c1, c2, p1, p) {
  c.beginPath()
  const steps = Math.max(3, Math.ceil(20 * p))
  for (let k = 0; k <= steps; k++) {
    const q = cPoint(p0, c1, c2, p1, (k / steps) * p)
    if (k === 0) c.moveTo(q.x, q.y); else c.lineTo(q.x, q.y)
  }
  c.stroke()
}

// ————————————————————————————— capa fija —————————————————————————————

export function drawBoard(c, g) {
  const x0 = g.nutX, x1 = g.rightX, y0 = g.neckTop, y1 = g.neckBot
  const grad = c.createLinearGradient(0, y0, 0, y1)
  grad.addColorStop(0, '#111d33'); grad.addColorStop(0.5, '#0e192c'); grad.addColorStop(1, '#0b1424')
  roundRectPath(c, x0, y0, x1 - x0, y1 - y0, 7)
  c.fillStyle = grad; c.fill()
  c.strokeStyle = 'rgba(120,150,200,0.20)'; c.lineWidth = 1; c.stroke()
  // inlays: anclas espaciales (3,5,7,9, 12 doble, 15,17,19,21, 24 doble)
  c.fillStyle = 'rgba(160,190,240,0.22)'
  const cy = (g.yString(2) + g.yString(3)) / 2
  for (const f of [3, 5, 7, 9, 12, 15, 17, 19, 21, 24]) {
    const x = g.xFret(f)
    if (f === 12 || f === 24) { dot(c, x, (g.yString(1) + g.yString(2)) / 2, 2.7); dot(c, x, (g.yString(3) + g.yString(4)) / 2, 2.7) }
    else dot(c, x, cy, 2.7)
  }
  for (let n = 1; n <= FRETS; n++) {
    const x = g.edges[n]
    const key = n === 12 || n === 24
    c.strokeStyle = key ? 'rgba(180,208,250,0.38)' : 'rgba(150,180,230,0.20)'
    c.lineWidth = n === 24 ? 1.7 : (key ? 1.3 : 1)
    c.beginPath(); c.moveTo(x, y0 + 1); c.lineTo(x, y1 - 1); c.stroke()
  }
  c.strokeStyle = 'rgba(205,232,255,0.68)'; c.lineWidth = 3.2; c.lineCap = 'round'
  c.beginPath(); c.moveTo(g.nutX, y0 - 1); c.lineTo(g.nutX, y1 + 1); c.stroke()
  c.font = '600 8.6px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'
  c.fillStyle = 'rgba(138,160,200,0.88)'
  for (let n = 1; n <= FRETS; n++) c.fillText(String(n), g.xFret(n), g.numY)
  c.font = '600 8px system-ui, sans-serif'; c.fillStyle = 'rgba(138,160,200,0.7)'
  c.fillText('0', g.openX, g.numY)
  c.font = '700 9px system-ui, sans-serif'
  for (let s = 0; s < 6; s++) { c.fillStyle = rgba(STR_COLORS[s], 0.85); c.fillText(STR_NAMES[s], 14, g.yString(s)) }
  for (let s = 0; s < 6; s++) {
    const y = g.yString(s)
    c.strokeStyle = rgba(STR_COLORS[s], 0.30); c.lineWidth = STR_WIDTHS[s]; c.lineCap = 'round'
    c.beginPath(); c.moveTo(g.openX + 13, y); c.lineTo(g.rightX, y); c.stroke()
  }
}

export function drawLegend(c, g) {
  const y = g.h - 12
  let x = 16
  c.save(); c.textBaseline = 'middle'; c.textAlign = 'left'
  const samples = [
    { kind: 'line', col: STR_COLORS[0], label: 'misma cuerda' },
    { kind: 'dash', col: C_CROSS, label: 'cambia de cuerda' },
    { kind: 'band', col: C_HAND, label: 'mano (dedos 1–4)' },
  ]
  c.font = '600 8.6px system-ui, sans-serif'
  for (const sm of samples) {
    const lw = c.measureText(sm.label).width
    if (x + 18 + 5 + lw > g.w - 12) break
    if (sm.kind === 'band') {
      roundRectPath(c, x, y - 4.5, 12, 9, 2.5); c.fillStyle = 'rgba(126,240,255,0.10)'; c.fill()
      c.strokeStyle = rgba(sm.col, 0.55); c.lineWidth = 1; c.stroke()
      c.fillStyle = rgba(sm.col, 0.95); c.font = '800 6.5px system-ui, sans-serif'; c.textAlign = 'center'; c.fillText('1', x + 6, y + 0.5)
      c.textAlign = 'left'; c.font = '600 8.6px system-ui, sans-serif'
    } else {
      c.strokeStyle = rgba(sm.col, 0.9); c.lineWidth = 2; c.lineCap = 'round'
      if (sm.kind === 'dash') c.setLineDash([4, 3])
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + 18, y); c.stroke(); c.setLineDash([])
    }
    c.fillStyle = 'rgba(150,172,210,0.9)'; c.fillText(sm.label, x + 23, y + 0.4)
    x += 23 + lw + 12
  }
  const items = [
    ['H / P', 'ligado', '#c8f6ff'], ['/', 'slide', C_SLIDE], ['↑½', 'bend', C_BEND], ['~', 'vibrato', '#bff4ff'],
    ['T', 'tap', C_TAP], ['◇', 'armónico', C_HARM], ['///', 'trémolo', '#9ec5ff'], ['tr', 'trill', '#7ef0ff'],
    ['P.M.', 'palm mute', '#c9d6ee'], ['>', 'acento', '#ffffff'], ['↑↓', 'release', C_BEND],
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
    x += total + 11
  }
  c.restore()
}

// Pinta la capa fija (diapasón + leyenda opcional) sobre un canvas ya dimensionado.
export function paintStatic(canvas, g, dpr, showLegend) {
  const c = canvas.getContext('2d')
  c.setTransform(dpr, 0, 0, dpr, 0, 0)
  c.clearRect(0, 0, g.w, g.h)
  drawBoard(c, g)
  if (showLegend) drawLegend(c, g)
  return canvas
}

export function makeStaticCanvas(g, dpr, showLegend) {
  const cv = document.createElement('canvas')
  cv.width = Math.max(1, Math.round(g.w * dpr))
  cv.height = Math.max(1, Math.round(g.h * dpr))
  return paintStatic(cv, g, dpr, showLegend)
}

// ————————————————————————————— capa dinámica —————————————————————————————

function drawHandBand(c, g, hand, mode) {
  const subtle = mode === 'subtle'
  const fa = subtle ? 0.032 : 0.055
  const sa = subtle ? 0.15 : 0.26
  const da = subtle ? 0.5 : 0.72
  const x0 = g.edges[hand.start - 1] - 1.5
  const x1 = g.edges[hand.end] + 1.5
  const y0 = g.neckTop + 1
  const y1 = g.neckBot - 1
  c.save()
  roundRectPath(c, x0, y0, x1 - x0, y1 - y0, 7)
  c.fillStyle = rgba(C_HAND, fa); c.fill()
  c.strokeStyle = rgba(C_HAND, sa); c.lineWidth = 1.1; c.setLineDash([5, 4]); c.stroke(); c.setLineDash([])
  c.textAlign = 'center'; c.textBaseline = 'middle'
  for (let k = 0; k < 4; k++) {
    const fret = hand.start + k
    if (fret > FRETS) break
    const cx = g.xFret(fret)
    const isAct = !!hand.activeFrets[fret]
    c.strokeStyle = rgba(C_HAND, isAct ? (subtle ? 0.42 : 0.62) : 0.2); c.lineWidth = 1
    c.beginPath(); c.moveTo(cx, g.digitY - 6.5); c.lineTo(cx, g.digitY - 9.5); c.stroke()
    if (isAct) {
      roundRectPath(c, cx - 6.6, g.digitY - 6.0, 13.2, 12.0, 6)
      c.fillStyle = rgba('#22e6ff', subtle ? 0.16 : 0.24); c.fill()
      c.strokeStyle = rgba('#22e6ff', subtle ? 0.55 : 0.85); c.lineWidth = 1; c.stroke()
    }
    c.font = (isAct ? '800 8.4px' : '700 8px') + ' system-ui, sans-serif'
    c.fillStyle = isAct ? '#eafdff' : rgba(C_HAND, da)
    c.fillText(String(k + 1), cx, g.digitY + 0.4)
  }
  c.restore()
}

function drawSameLink(c, g, a, b, pos, t, calm, win) {
  const x0 = g.xFret(a.f), y0 = g.yString(a.s), x1 = g.xFret(b.f)
  const dx = x1 - x0
  const peak = 8 + Math.min(3.0, Math.abs(dx) * 0.012)
  const p0 = { x: x0, y: y0 }, cp = { x: (x0 + x1) / 2, y: y0 - peak * 2 }, p1 = { x: x1, y: y0 }
  const startAt = a.start - 360 * win.speed
  const total = Math.max(130, b.start - startAt)
  const p = easeOut(clamp((pos - startAt) / total, 0, 1))
  const fade = pos > b.start ? clamp(1 - (pos - b.start) / (260 * win.speed), 0, 1) : 1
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
    c.strokeStyle = rgba(strokeCol, 0.14 * alpha); c.lineWidth = lineW + 4.2
    strokeQuadPartial(c, p0, cp, p1, p)
    c.strokeStyle = rgba(strokeCol, 0.92 * alpha); c.lineWidth = lineW
    strokeQuadPartial(c, p0, cp, p1, p)
    const tip = qPoint(p0, cp, p1, p), tg = qTangent(p0, cp, p1, p)
    if (Math.hypot(tg.x, tg.y) > 0.5) drawArrowHead(c, tip.x, tip.y, Math.atan2(tg.y, tg.x), 5.0, rgba(strokeCol, 0.95 * alpha))
    if (!calm && alpha > 0.35 && pos >= a.start && b.start > a.start) {
      const q = clamp((pos - a.start) / (b.start - a.start), 0, 1)
      if (q > 0.015 && q < 0.985) {
        const sp = qPoint(p0, cp, p1, q * p)
        c.fillStyle = rgba(strokeCol, 0.26); dot(c, sp.x, sp.y, 4.6)
        c.fillStyle = 'rgba(255,255,255,0.96)'; dot(c, sp.x, sp.y, 2.0)
      }
    }
    c.restore()
  }
  if (label && alpha > 0.25) {
    drawPill(c, (x0 + x1) / 2, y0 - 6.4, label, rgba(strokeCol, Math.min(1, alpha + 0.15)), 'rgba(5,10,20,0.88)', rgba(strokeCol, 0.45 * alpha), '800 7.6px system-ui, sans-serif')
  }
}

function drawCrossLink(c, g, a, b, pos, t, calm, win) {
  const x0 = g.xFret(a.f), y0 = g.yString(a.s), x1 = g.xFret(b.f), y1 = g.yString(b.s)
  const startAt = a.start - 280 * win.speed
  const total = Math.max(150, b.start - startAt)
  const p = easeInOut(clamp((pos - startAt) / total, 0, 1))
  const fade = pos > b.start ? clamp(1 - (pos - b.start) / (260 * win.speed), 0, 1) : 1
  const alpha = fade * (pos < a.start ? 0.52 : 0.90)
  if (alpha <= 0.02 || p <= 0.01) return
  const p0 = { x: x0, y: y0 }, p1 = { x: x1, y: y1 }
  const dx = x1 - x0, dy = y1 - y0
  const c1 = { x: x0 + dx * 0.40, y: y0 + dy * 0.03 }
  const c2 = { x: x0 + dx * 0.60, y: y1 - dy * 0.03 }
  c.save(); c.lineCap = 'round'; c.lineJoin = 'round'
  c.setLineDash([4.5, 4.5]); c.lineDashOffset = calm ? 0 : -(t * 26)
  c.strokeStyle = rgba(C_CROSS, 0.14 * alpha); c.lineWidth = 5.0
  strokeCubicPartial(c, p0, c1, c2, p1, p)
  c.strokeStyle = rgba(C_CROSS, 0.88 * alpha); c.lineWidth = 1.7
  strokeCubicPartial(c, p0, c1, c2, p1, p)
  c.setLineDash([])
  const tip = cPoint(p0, c1, c2, p1, p), tg = cTangent(p0, c1, c2, p1, p)
  if (Math.hypot(tg.x, tg.y) > 0.5) drawArrowHead(c, tip.x, tip.y, Math.atan2(tg.y, tg.x), 5, rgba(C_CROSS, 0.95 * alpha))
  c.restore()
}

function isTechniqueLink(a, b) {
  const slideLink = b.slide === 1 || b.slide === 2 || a.slide === 1 || a.slide === 2
  return slideLink || b.hammer || b.pull
}

// Enlaces melódicos. Regla «modo acorde»: si los acordes están activos y una nota pertenece a un
// segmento de acorde (bloque, arpegio o sweep), NO se dibujan conectores entre cuerdas ni arcos
// normales entre notas del acorde; sólo quedan las técnicas reales (slide/H/P). Los acordes se
// muestran con su grip y las notas encendiéndose encima.
function drawLinks(c, g, plan, links, pos, t, calm, win, policy) {
  if (!policy.links) return
  const chords = ((policy.chordName || policy.chordGrip) && plan.chords && plan.chords.length) ? plan.chords : null
  const notes = plan.notes
  const lead = win.lead
  for (let i = 0; i < notes.length; i++) {
    const j = links.crossNext[i]
    if (j < 0) continue
    const a = notes[i], b = notes[j]
    if (chords && (chordForNoteStart(chords, a.start) || chordForNoteStart(chords, b.start))) continue
    if (pos < a.start - 290 * win.speed || b.start - pos > lead || pos > b.start + 270 * win.speed) continue
    drawCrossLink(c, g, a, b, pos, t, calm, win)
  }
  for (let i = 0; i < notes.length; i++) {
    const j = links.nextSame[i]
    if (j < 0) continue
    const a = notes[i], b = notes[j]
    if (b.start - a.start <= 0) continue
    if (chords && !isTechniqueLink(a, b) && (chordForNoteStart(chords, a.start) || chordForNoteStart(chords, b.start))) continue
    if (pos < a.start - 380 * win.speed || b.start - pos > lead || pos > b.start + 270 * win.speed) continue
    drawSameLink(c, g, a, b, pos, t, calm, win)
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

function drawStringFx(c, g, notes, pos, t, calm) {
  for (const n of notes) {
    if (n.start > pos) break
    if (pos < n.start || pos >= n.end) continue
    const x = g.xFret(n.f), y = g.yString(n.s), col = STR_COLORS[n.s]
    if (!(n.bend > 0) && !n.vibrato) {
      c.save(); c.lineCap = 'round'
      c.strokeStyle = rgba(col, 0.20); c.lineWidth = 6.4
      c.beginPath(); c.moveTo(x - 15, y); c.lineTo(x + 15, y); c.stroke()
      c.strokeStyle = rgba(col, 0.92); c.lineWidth = Math.max(1.9, STR_WIDTHS[n.s] + 0.6)
      c.beginPath(); c.moveTo(x - 13, y); c.lineTo(x + 13, y); c.stroke()
      c.restore()
      continue
    }
    const age = pos - n.start, dur = Math.max(1, n.end - n.start)
    c.save()
    c.strokeStyle = '#0e192c'; c.lineWidth = STR_WIDTHS[n.s] + 3.2; c.lineCap = 'butt'
    c.beginPath(); c.moveTo(x - 22, y); c.lineTo(x + 22, y); c.stroke()
    c.lineCap = 'round'
    if (n.bend > 0) {
      const amt = bendAmount(n, age, dur)
      const hh = Math.min(15, 4 + (n.bend / 100) * 4.5) * amt
      c.strokeStyle = rgba(col, 0.22); c.lineWidth = 8
      c.beginPath(); c.moveTo(x - 22, y); c.quadraticCurveTo(x, y - hh * 2, x + 22, y); c.stroke()
      c.strokeStyle = rgba(col, 0.97); c.lineWidth = Math.max(1.9, STR_WIDTHS[n.s] + 0.6)
      c.beginPath(); c.moveTo(x - 22, y); c.quadraticCurveTo(x, y - hh * 2, x + 22, y); c.stroke()
    } else {
      const amp = calm ? 2.0 : 2.4 * clamp(age / 130, 0.35, 1)
      const ph = calm ? 0 : t * TAU * 5.5
      c.beginPath()
      for (let k = 0; k <= 24; k++) {
        const u = k / 24, xx = x - 20 + u * 40, env = Math.sin(u * Math.PI)
        const yy = y + Math.sin(u * Math.PI * 4 + ph) * amp * env
        if (k === 0) c.moveTo(xx, yy); else c.lineTo(xx, yy)
      }
      c.strokeStyle = rgba(col, 0.22); c.lineWidth = 6.4; c.stroke()
      c.strokeStyle = 'rgba(233,251,255,0.95)'; c.lineWidth = Math.max(1.6, STR_WIDTHS[n.s] + 0.3); c.stroke()
    }
    c.restore()
  }
}

function drawTechBadges(c, g, n, x, y, r, alpha) {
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
  c.save()
  c.font = '800 7.5px system-ui, sans-serif'
  const tw = c.measureText(txt).width + 10
  const cx = clamp(x + r + 4 + tw / 2, 8 + tw / 2, g.w - 12 - tw / 2)
  const cy = y - r - 3.2
  roundRectPath(c, cx - tw / 2, cy - 5.4, tw, 10.8, 4)
  c.fillStyle = 'rgba(5,10,20,0.86)'; c.fill()
  c.strokeStyle = rgba(badges[0].c, 0.42 * Math.min(1, alpha + 0.15)); c.lineWidth = 1; c.stroke()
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
    const h = 7 + Math.min(9, (cents / 100) * 3.8)
    c.strokeStyle = rgba(C_BEND, 0.66 * alpha); c.lineWidth = 1.5; c.lineCap = 'round'; c.setLineDash([3, 3])
    c.beginPath(); c.moveTo(x + 3, y - 6); c.quadraticCurveTo(x + 12, y - 7, x + 15, y - 5 - h); c.stroke()
    c.setLineDash([])
    drawArrowHead(c, x + 15, y - 5 - h, Math.atan2(-h, 3), 4.2, rgba(C_BEND, 0.8 * alpha))
    c.restore(); return
  }
  const hh = Math.min(15, 5 + (cents / 100) * 4.4) * amt
  const tx = x + 17, ty = y - 6 - hh
  c.strokeStyle = rgba(C_BEND, 0.94); c.lineWidth = 2.0; c.lineCap = 'round'
  c.beginPath(); c.moveTo(x + 4, y - 3.5); c.quadraticCurveTo(x + 12, y - 6, tx, ty); c.stroke()
  drawArrowHead(c, tx, ty, Math.atan2(ty - (y - 6), tx - (x + 12)), 4.3, rgba(C_BEND, 0.96))
  if (hh > 0.4) {
    c.strokeStyle = rgba(C_BEND, 0.36); c.lineWidth = 1; c.setLineDash([2, 3])
    c.beginPath(); c.moveTo(x, y - hh); c.lineTo(tx, ty); c.stroke(); c.setLineDash([])
    c.fillStyle = rgba(C_BEND, 0.96); dot(c, x, y - hh, 2.7)
    c.strokeStyle = 'rgba(255,255,255,0.85)'; c.lineWidth = 1; c.beginPath(); c.arc(x, y - hh, 2.7, 0, TAU); c.stroke()
  }
  c.restore()
}

function drawSlideArrows(c, n, x, y, alpha) {
  const sl = n.slide
  if (sl !== 3 && sl !== 4 && sl !== 5 && sl !== 6) return
  const col = rgba(C_SLIDE, Math.min(1, 0.86 * (alpha + 0.1)))
  c.save(); c.strokeStyle = col; c.lineWidth = 1.9; c.lineCap = 'round'
  if (sl === 3 || sl === 4) {
    const dir = sl === 3 ? 1 : -1
    const x1 = x + 24, y1 = y + dir * 14
    c.beginPath(); c.moveTo(x + 8, y + dir * 5); c.quadraticCurveTo(x + 17, y + dir * 8, x1, y1); c.stroke()
    drawArrowHead(c, x1, y1, Math.atan2(y1 - (y + dir * 8), x1 - (x + 17)), 4.1, col)
  } else {
    const dir = sl === 5 ? 1 : -1
    const x1 = x - 8, y1 = y + dir * 5
    c.beginPath(); c.moveTo(x - 24, y + dir * 14); c.quadraticCurveTo(x - 17, y + dir * 8, x1, y1); c.stroke()
    drawArrowHead(c, x1, y1, Math.atan2(y1 - (y + dir * 8), x1 - (x - 17)), 4.1, col)
  }
  c.restore()
}

function drawReleaseNote(c, g, n, pos, win) {
  const f = clamp(1 - (pos - n.end) / win.trail, 0, 1)
  const col = n.harmonic ? C_HARM : STR_COLORS[n.s]
  c.save(); c.strokeStyle = rgba(col, 0.5 * f); c.lineWidth = 1.6
  c.beginPath(); c.arc(g.xFret(n.f), g.yString(n.s), g.markerR + 7 * (1 - f), 0, TAU); c.stroke(); c.restore()
}

// Fantasma en 3 niveles: lejos (solo arco+punto), medio (número+forma), cerca (técnica completa).
function drawGhostNote(c, g, n, pos, t, collide, policy, win) {
  const dt = n.start - pos
  const tier = ghostTier(dt, win)
  if (tier < 0) return
  const x0 = g.xFret(n.f), y0 = g.yString(n.s)
  const col0 = n.harmonic ? C_HARM : (n.dead ? '#9db2d6' : STR_COLORS[n.s])
  const shape = n.harmonic ? 'diamond' : 'circle'
  if (collide) {
    if (dt > win.repeat) return
    const e0 = easeOut(1 - dt / win.repeat)
    const a0 = 0.32 + 0.66 * e0
    const rr0 = g.markerR + 5.2 + 2.2 * (1 - e0)
    c.save()
    c.strokeStyle = rgba(col0, 0.26 + 0.2 * e0); c.lineWidth = 1.1; c.setLineDash([3, 3])
    c.beginPath(); c.arc(x0, y0, rr0, 0, TAU); c.stroke(); c.setLineDash([])
    c.strokeStyle = rgba(col0, 0.92 * Math.min(1, a0 + 0.08)); c.lineWidth = 2.1; c.lineCap = 'round'
    c.beginPath(); c.arc(x0, y0, rr0, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(dt / win.repeat, 0, 1)); c.stroke()
    const tx = x0 + rr0 + 7.2, ty = y0 - 1
    c.fillStyle = 'rgba(5,10,20,0.9)'; c.strokeStyle = rgba(col0, 0.75 * Math.min(1, a0 + 0.1)); c.lineWidth = 1.2
    c.beginPath(); c.arc(tx, ty, 6.0, 0, TAU); c.fill(); c.stroke()
    c.fillStyle = rgba(col0, Math.min(1, a0 + 0.15)); c.textAlign = 'center'; c.textBaseline = 'middle'
    c.font = '800 7.2px system-ui, sans-serif'; c.fillText(n.dead ? '×' : String(n.f), tx, ty + 0.4)
    c.restore()
    return
  }
  if (!policy.ghosts) return
  const prog = 1 - dt / win.lead
  const e = easeOut(prog)
  if (tier === 0) {
    if (!policy.far) return
    const rr = g.markerR + 0.6
    c.save()
    c.strokeStyle = rgba(col0, 0.16 + 0.26 * e); c.lineWidth = 1.3; c.lineCap = 'round'
    c.beginPath(); c.arc(x0, y0, rr, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(dt / win.lead, 0, 1)); c.stroke()
    c.fillStyle = rgba(col0, 0.10 + 0.16 * e); dot(c, x0, y0, 2.1)
    c.restore()
    return
  }
  const near = tier === 2
  if (tier === 1 && !policy.midOn) return
  const a = near ? 0.86 + 0.14 * ((win.near - dt) / Math.max(1, win.near)) : 0.48 + 0.32 * ((win.mid - dt) / Math.max(1, win.mid - win.near))
  const x = x0
  const y = y0 - (near ? 5.5 * (dt / Math.max(1, win.near)) : 0)
  const r = near ? (g.markerR + 1.5 - 1.9 * (1 - dt / Math.max(1, win.near))) : (g.markerR + 1.1)
  c.save()
  const rr = r + 4.4
  c.strokeStyle = rgba(col0, 0.16); c.lineWidth = 1.1; c.beginPath(); c.arc(x, y, rr, 0, TAU); c.stroke()
  c.strokeStyle = rgba(col0, 0.86 * Math.min(1, a + 0.06)); c.lineWidth = 2.0; c.lineCap = 'round'
  c.beginPath(); c.arc(x, y, rr, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(dt / win.lead, 0, 1)); c.stroke()
  markerPath(c, x, y, r, shape)
  c.fillStyle = rgba(col0, (n.ghost ? 0.04 : 0.10) * a + 0.02); c.fill()
  c.save(); c.setLineDash([3.2, 3.2]); c.strokeStyle = rgba(col0, Math.min(1, a + 0.12)); c.lineWidth = 1.5; c.stroke(); c.restore()
  c.textAlign = 'center'; c.textBaseline = 'middle'
  if (n.dead) {
    c.strokeStyle = rgba(col0, Math.min(1, a + 0.12)); c.lineWidth = 1.8; c.lineCap = 'round'
    c.beginPath(); c.moveTo(x - 3.8, y - 3.8); c.lineTo(x + 3.8, y + 3.8); c.moveTo(x + 3.8, y - 3.8); c.lineTo(x - 3.8, y + 3.8); c.stroke()
  } else if (n.ghost) {
    c.font = '700 7.6px system-ui, sans-serif'; c.fillStyle = rgba(col0, Math.min(1, a + 0.16)); c.fillText('(' + n.f + ')', x, y + 0.5)
  } else {
    c.font = '700 9.6px system-ui, sans-serif'; c.fillStyle = rgba(col0, Math.min(1, a + 0.18)); c.fillText(String(n.f), x, y + 0.5)
  }
  if (near && policy.ghostBadges) {
    drawTechBadges(c, g, n, x, y, r, 1)
    drawBendCurve(c, g, n, x, y, 1, 0, true)
    drawSlideArrows(c, n, x, y, 1)
  }
  c.restore()
}

function drawActiveNote(c, g, n, pos, t, playing, calm, policy) {
  const age = pos - n.start, dur = Math.max(1, n.end - n.start)
  const x = g.xFret(n.f), y = g.yString(n.s)
  const col = n.harmonic ? C_HARM : (n.dead ? '#9db2d6' : STR_COLORS[n.s])
  const shape = n.harmonic ? 'diamond' : 'circle'
  const r = n.ghost ? g.markerR + 0.5 : g.markerR
  c.save()
  if (playing && !calm && age < 230) {
    const k = age / 230
    c.save(); c.strokeStyle = rgba(col, (1 - k) * 0.72); c.lineWidth = 2.1
    c.beginPath(); c.arc(x, y, r + 2 + 13 * easeOut(k), 0, TAU); c.stroke(); c.restore()
  }
  if (n.letRing) {
    c.save(); c.strokeStyle = rgba(col, 0.58); c.lineWidth = 1.2; c.setLineDash([3, 4]); c.lineDashOffset = calm ? 0 : -t * 10
    c.beginPath(); c.arc(x, y, r + 4.8, 0, TAU); c.stroke(); c.restore()
  }
  if (n.accent) {
    c.save(); c.strokeStyle = 'rgba(255,255,255,0.96)'; c.lineWidth = 1.9; c.lineJoin = 'miter'; c.lineCap = 'round'
    const cx = x - r - 4.2
    c.beginPath(); c.moveTo(cx - 3.2, y - 4.2); c.lineTo(cx + 1.4, y); c.lineTo(cx - 3.2, y + 4.2); c.stroke(); c.restore()
  }
  if (n.tap) { c.save(); c.strokeStyle = rgba(C_TAP, 0.92); c.lineWidth = 1.5; c.beginPath(); c.arc(x, y, r + 3.2, 0, TAU); c.stroke(); c.restore() }
  c.save()
  c.fillStyle = rgba(col, n.harmonic ? 0.20 : 0.15); dot(c, x, y, r + (n.harmonic ? 6.2 : 5.2))
  markerPath(c, x, y, r, shape)
  if (n.palmMute) {
    c.fillStyle = rgba(col, 0.82); c.fill()
    c.strokeStyle = 'rgba(230,242,255,0.75)'; c.lineWidth = 1.3; c.stroke()
    c.strokeStyle = 'rgba(219,231,255,0.86)'; c.lineWidth = 2; c.lineCap = 'round'
    c.beginPath(); c.moveTo(x - 5.6, y + r + 4); c.lineTo(x + 5.6, y + r + 4); c.stroke()
    c.fillStyle = '#05101f'; c.textAlign = 'center'; c.textBaseline = 'middle'
    c.font = (n.f > 9 ? '800 8.8px' : '800 10.4px') + ' system-ui, sans-serif'; c.fillText(String(n.f), x, y + 0.5)
  } else if (n.dead) {
    c.fillStyle = rgba(col, 0.35); c.fill(); c.strokeStyle = rgba(col, 0.95); c.lineWidth = 1.5; c.stroke()
    c.strokeStyle = '#eaf4ff'; c.lineWidth = 2.1; c.lineCap = 'round'
    c.beginPath(); c.moveTo(x - 4, y - 4); c.lineTo(x + 4, y + 4); c.moveTo(x + 4, y - 4); c.lineTo(x - 4, y + 4); c.stroke()
  } else {
    c.fillStyle = rgba(col, n.ghost ? 0.62 : 1.0); c.fill()
    if (shape === 'circle') {
      c.strokeStyle = 'rgba(255,255,255,0.34)'; c.lineWidth = 1.4
      c.beginPath(); c.arc(x, y, r * 0.62, Math.PI * 1.08, Math.PI * 1.82); c.stroke()
    } else {
      c.strokeStyle = 'rgba(255,255,255,0.36)'; c.lineWidth = 1.2
      markerPath(c, x, y, r * 0.58, 'diamond'); c.stroke()
    }
    c.strokeStyle = 'rgba(255,255,255,0.62)'; c.lineWidth = 1.1; markerPath(c, x, y, r, shape); c.stroke()
    c.fillStyle = '#05101f'; c.textAlign = 'center'; c.textBaseline = 'middle'
    if (n.ghost) { c.font = '800 7.8px system-ui, sans-serif'; c.fillText('(' + n.f + ')', x, y + 0.5) }
    else { c.font = (n.f > 9 ? '800 8.8px' : '800 10.4px') + ' system-ui, sans-serif'; c.fillText(String(n.f), x, y + 0.5) }
  }
  c.restore()
  if (n.staccato) { c.fillStyle = 'rgba(235,244,255,0.95)'; dot(c, x + r + 2.2, y + 0.6, 1.8) }
  if (policy.activeBadges) {
    drawTechBadges(c, g, n, x, y, r, 1)
    drawBendCurve(c, g, n, x, y, 1, bendAmount(n, age, dur), false)
    drawSlideArrows(c, n, x, y, 1)
  }
  if (n.trill && n.trillFret > 0 && n.trillFret !== n.f) {
    const xt = g.xFret(n.trillFret)
    const step = 30000 / (n.bpm || 120)
    const alt = calm ? (age >= step * 0.5) : (Math.floor(age / step) % 2 === 1)
    c.save()
    c.strokeStyle = rgba(col, alt ? 0.7 : 0.3); c.lineWidth = 1.4; c.setLineDash([2.5, 3])
    c.beginPath(); c.moveTo(x + (xt > x ? r : -r), y); c.lineTo(xt + (xt > x ? -r : r), y); c.stroke(); c.setLineDash([])
    const rr = alt ? 8.8 : 7.4
    markerPath(c, xt, y, rr, shape)
    c.fillStyle = rgba(col, alt ? 0.92 : 0.2); c.fill()
    c.strokeStyle = rgba(col, alt ? 1 : 0.55); c.lineWidth = 1.4; c.stroke()
    c.fillStyle = alt ? '#05101f' : rgba(col, 0.9); c.font = '800 8.2px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'
    c.fillText(String(n.trillFret), xt, y + 0.5)
    c.restore()
  }
  c.restore()
}

export function buildHint(notes, pos, hand, policy) {
  if (policy.hint === 'none') return ''
  const act = []
  let next = null
  for (const n of notes) {
    if (n.start <= pos + 0.5 && pos < n.end) { if (act.length < 3) act.push(n) }
    if (n.start > pos + 0.5) { next = n; break }
  }
  const parts = []
  const full = policy.hint === 'full'
  if (full && hand) parts.push('POS. ' + hand.start)
  const withFinger = policy.hint !== 'minimal' && hand
  const tag = (n) => n.f + '·' + n.name + (withFinger && n.f > 0 ? ' d' + fingerOf(n, hand) : '')
  if (act.length) parts.push((policy.hint === 'minimal' ? '' : 'AHORA ') + act.map(tag).join(' + '))
  if (next) {
    const tech = full ? techSummary(next) : ''
    parts.push((policy.hint === 'minimal' ? '→ ' : 'SIGUE ') + tag(next) + (tech ? ' (' + tech + ')' : ''))
  }
  return parts.join(full ? '   ·   ' : '  ·  ')
}

function drawHeader(c, g, plan, info, notes, pos, hand, policy, chord) {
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
  const compact = g.w < 760
  let stText = '■ LISTO', stCol = '#9db2d6'
  if (info.stateNum === 1) { stText = compact ? '▶' : '▶ REPRODUCIENDO'; stCol = '#7ef0ff' }
  else if (info.stateNum === 2) { stText = compact ? '❚❚' : '❚❚ EN PAUSA'; stCol = '#ffd166' }
  else if (compact) { stText = '■' }
  c.font = '700 9px system-ui, sans-serif'
  tw = c.measureText(stText).width + 20
  drawChip(c, lx, y, tw, 18, stText, stCol, 'rgba(14,24,42,0.92)', rgba(stCol, 0.38), null)
  lx += tw + 10
  if (!compact && (policy.mode === 'escuchar' || policy.mode === 'tocar')) {
    const mt = policy.mode === 'escuchar' ? 'OÍDO' : 'TOCAR'
    const mc = policy.mode === 'escuchar' ? '#b9a7ff' : '#ffd166'
    c.font = '800 8px system-ui, sans-serif'
    const mw = c.measureText(mt).width + 16
    if (lx + mw < g.w - HEADER_RIGHT - 180) {
      drawChip(c, lx, y, mw, 18, mt, mc, 'rgba(14,24,42,0.92)', rgba(mc, 0.35), null)
      lx += mw + 8
    }
  }
  if (chord && policy.chordName) {
    const ct = chord.label + (chord.source === 0 && chord.conf > 0 ? ' · ' + chord.conf + '%' : '')
    c.font = '800 9.5px system-ui, sans-serif'
    const cw = c.measureText(ct).width + 24
    if (lx + cw < g.w - (compact ? 72 : HEADER_RIGHT) - (compact ? 62 : 150)) {
      drawChip(c, lx, y, cw, 18, ct, '#d6ffef', 'rgba(8,32,24,0.94)', rgba(C_CHORD, 0.62), C_CHORD)
      lx += cw + 8
    }
  }
  let rx = g.w - (compact ? 72 : HEADER_RIGHT)
  c.textAlign = 'right'; c.font = '800 10.5px system-ui, sans-serif'; c.fillStyle = 'rgba(180,248,255,0.96)'
  const bpmTxt = '♩ = ' + info.effBpm + ' BPM'
  c.fillText(bpmTxt, rx, y); rx -= c.measureText(bpmTxt).width + 14
  c.font = '600 10px system-ui, sans-serif'; c.fillStyle = 'rgba(150,176,220,0.95)'
  const timeTxt = fmtTime(pos)
  c.fillText(timeTxt, rx, y); rx -= c.measureText(timeTxt).width + 14
  if (notes.length && policy.hint !== 'none' && rx > lx + 120) {
    c.font = '600 9.5px system-ui, sans-serif'; c.fillStyle = 'rgba(205,224,250,0.92)'
    c.fillText(buildHint(notes, pos, hand, policy), rx, y, rx - lx)
  }
  c.restore()
}

function drawCenterMessage(c, g, title, sub) {
  c.save()
  c.textAlign = 'center'; c.textBaseline = 'middle'
  const cy = (g.sTop + g.sBot) / 2
  const pw = Math.min(g.w - 60, 520)
  roundRectPath(c, g.w / 2 - pw / 2, cy - 25, pw, 50, 12)
  c.fillStyle = 'rgba(8,14,28,0.80)'; c.fill(); c.strokeStyle = 'rgba(90,125,185,0.35)'; c.lineWidth = 1; c.stroke()
  c.font = '800 11px system-ui, sans-serif'; c.fillStyle = 'rgba(190,235,255,0.96)'; c.fillText(title, g.w / 2, cy - 8)
  c.font = '600 9.5px system-ui, sans-serif'; c.fillStyle = 'rgba(150,172,210,0.9)'; c.fillText(sub, g.w / 2, cy + 9)
  c.restore()
}

// Capa del acorde predicho: grip completo sobre el mástil.
//   - Tono aún no tocado en el segmento: anillo menta hueco + grado (R, 3, 5, ♭7…).
//   - Tono ya ejecutado (no activo): marcador tenue relleno con grado.
//   - Tono sonando ahora: halo + anillo menta alrededor de la nota real (que se dibuja encima).
function drawChordLayer(c, g, notes, chord, voicing, pos, win, policy) {
  const pre = 250 * win.speed
  const alpha = pos < chord.start ? 0.45 + 0.55 * clamp(1 - (chord.start - pos) / Math.max(1, pre), 0, 1) : 1
  c.save()
  for (let s = 0; s < 6; s++) {
    const f = voicing.frets[s]
    if (f < 0) continue
    const x = g.xFret(f), y = g.yString(s), deg = voicing.degrees[s]
    let active = false, played = false
    for (const n of notes) {
      if (n.start > pos) break
      if (n.s !== s || n.f !== f) continue
      if (n.start >= chord.start - 1) {
        if (pos >= n.start && pos < n.end) active = true
        if (n.start <= pos) played = true
      }
    }
    if (active) {
      c.fillStyle = rgba(C_CHORD, 0.13 * alpha); dot(c, x, y, g.markerR + 5.6)
      c.strokeStyle = rgba(C_CHORD, 0.92 * alpha); c.lineWidth = 1.7
      c.beginPath(); c.arc(x, y, g.markerR + 3.7, 0, TAU); c.stroke()
    } else if (played) {
      const r = g.markerR - 1.0
      c.fillStyle = rgba(C_CHORD, 0.16 * alpha); dot(c, x, y, r)
      c.strokeStyle = rgba(C_CHORD, 0.45 * alpha); c.lineWidth = 1.2
      c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke()
      if (policy.chordDegrees) {
        c.font = '800 7.8px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'
        c.fillStyle = rgba(C_CHORD, 0.82 * alpha); c.fillText(deg, x, y + 0.5)
      }
    } else {
      const r = g.markerR - 0.3
      c.fillStyle = rgba(C_CHORD, 0.07 * alpha); dot(c, x, y, r)
      c.strokeStyle = rgba(C_CHORD, 0.9 * alpha); c.lineWidth = 1.8
      c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke()
      c.textAlign = 'center'; c.textBaseline = 'middle'
      if (policy.chordDegrees) {
        c.font = '800 8.6px system-ui, sans-serif'
        c.fillStyle = rgba(C_CHORD, Math.min(1, 0.98 * alpha)); c.fillText(deg, x, y + 0.5)
      } else {
        c.fillStyle = rgba(C_CHORD, 0.85 * alpha); dot(c, x, y, 2.2)
      }
    }
  }
  c.restore()
}

// Dibuja la capa dinámica (cabecera, mano, acordes, arcos, notas y técnicas) sobre un canvas limpio.
// info = { stateNum, effBpm, trackName, percussion, calm, policy }; win = makeWindows(policy, speed).
export function drawDynamic(c, g, plan, links, pos, playing, t, info, win) {
  const notes = plan.notes
  const policy = info.policy
  const hasNotes = !info.percussion && notes.length > 0
  let hand = null
  let chord = null
  let voicing = null
  if (hasNotes) {
    if (policy.chordName || policy.chordGrip) {
      chord = chordAt(plan.chords, pos, 250 * win.speed)
      if (chord && policy.chordGrip) voicing = chordVoicing(chord, notes, { start: chord.start, end: chord.end })
    }
    if (policy.hand !== 'none') {
      hand = voicing ? handFromVoicing(voicing, notes, pos) : computeHand(notes, pos, win.hand)
      if (hand) drawHandBand(c, g, hand, policy.hand)
    }
    drawStringFx(c, g, notes, pos, t, info.calm)
    drawLinks(c, g, plan, links, pos, t, info.calm, win, policy)
    if (chord && policy.chordGrip && voicing) drawChordLayer(c, g, notes, chord, voicing, pos, win, policy)
    for (const n of notes) {
      if (n.start > pos) break
      if (n.end <= pos && pos - n.end <= win.trail) drawReleaseNote(c, g, n, pos, win)
    }
    if (policy.ghosts) {
      const activeKeys = {}
      for (const n of notes) {
        if (n.start > pos) break
        if (pos >= n.start && pos < n.end) activeKeys[n.s + ':' + n.f] = true
      }
      const collideDrawn = {}
      for (const n of notes) {
        if (n.start <= pos) continue
        if (n.start - pos > win.lead) break
        const ck = n.s + ':' + n.f
        const collide = !!activeKeys[ck]
        if (collide && collideDrawn[ck]) continue
        if (collide) collideDrawn[ck] = true
        drawGhostNote(c, g, n, pos, t, collide, policy, win)
      }
    }
    for (const n of notes) {
      if (n.start > pos) break
      if (pos >= n.start && pos < n.end) drawActiveNote(c, g, n, pos, t, playing, info.calm, policy)
    }
  }
  drawHeader(c, g, plan, info, hasNotes ? notes : [], pos, hand, policy, chord)
  if (info.percussion) drawCenterMessage(c, g, 'PISTA DE PERCUSIÓN', 'Elige una pista con cuerdas para ver el mástil animado')
  else if (!hasNotes) drawCenterMessage(c, g, 'SIN NOTAS EN ESTA PISTA', 'Cambia a una pista melódica o carga otra canción')
}

// Render de una instantánea completa (fondo + capa dinámica) sobre un canvas suelto.
// Lo usan la pestaña LAB (galería y pruebas visuales) y las pruebas automatizadas.
export function renderSnapshot(canvas, planText, posMs, opts) {
  opts = opts || {}
  const dpr = Math.min(2, Math.max(1, Number(opts.dpr) || 1))
  const w = Math.max(320, Math.round(opts.w || canvas.clientWidth || 900))
  const h = Math.max(140, Math.round(opts.h || canvas.clientHeight || 212))
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr)
  const c = canvas.getContext('2d')
  c.setTransform(dpr, 0, 0, dpr, 0, 0)
  c.clearRect(0, 0, w, h)
  const plan = parsePlan(planText)
  const links = buildLinks(plan.notes)
  const g = computeGeometry(w, h)
  const settings = normalizeSettings(opts)
  const policy = visualPolicy(settings)
  const win = makeWindows(policy, typeof opts.speed === 'number' ? opts.speed : 1)
  drawBoard(c, g)
  if (policy.legend) drawLegend(c, g)
  const info = {
    stateNum: typeof opts.stateNum === 'number' ? opts.stateNum : 2,
    effBpm: Math.round(Number(opts.bpm) || 120),
    trackName: opts.trackName || 'LAB',
    percussion: !!opts.percussion,
    calm: !!opts.calm,
    policy,
  }
  const t = (Number(opts.nowMs) || 0) / 1000
  drawDynamic(c, g, plan, links, posMs, !!opts.playing, t, info, win)
  return { geometry: g, plan, links, policy, win, info }
}