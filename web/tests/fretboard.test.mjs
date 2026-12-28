import test from 'node:test'
import assert from 'node:assert/strict'
import {
  parsePlan, buildLinks, computeGeometry, computeHand, fingerOf, ghostTier, makeWindows,
  normalizeSettings, visualPolicy, measureAt, loopMarkA, loopMarkB, applyCalibration, nextAutoBpm,
  techSummary, sceneActive, rgba, noteName, bendLabel, fmtTime, PROFILES, F_HAMMER, F_BEND, F_TAP,
  F_HARMONIC, F_PALM, STR_COLORS,
} from '../fretboard-model.js'

function planText() {
  return [
    'H 1 2',
    'N 500 1000 2 5 60 9 100 1 1 2 0 120',
    'N 0 500 0 0 64 0 0 0 0 0 0 120',
    'basura que se ignora',
    'N malformada',
    'P 0 1000',
    'P 1000 2000',
    'P 2000 2000',
  ].join('\n')
}

test('parsePlan: cabecera, notas ordenadas, flags, técnicas y compases P', () => {
  const p = parsePlan(planText())
  assert.equal(p.track, 1)
  assert.equal(p.notes.length, 2)
  assert.equal(p.notes[0].start, 0)
  assert.equal(p.notes[1].start, 500)
  const n = p.notes[1]
  assert.equal(n.name, 'C4')
  assert.equal(n.hammer, true)
  assert.equal(n.pull, false)
  assert.equal(n.harmonic, false)
  assert.equal(n.bend, 100)
  assert.equal(n.bendRel, true)
  assert.equal(n.slide, 1)
  assert.equal(n.trem, 2)
  assert.equal(n.bpm, 120)
  assert.equal(p.measures.length, 2) // P 2000 2000 inválido se descarta
  assert.deepEqual(p.measures[1], { start: 1000, end: 2000 })
  // flags
  const flags = F_HAMMER | F_BEND | F_TAP | F_HARMONIC | F_PALM
  const q = parsePlan('N 0 100 0 3 60 ' + flags + ' 0 0 0 0 0 120')
  const m = q.notes[0]
  assert.equal(m.hammer, true); assert.equal(m.bend, 0); assert.equal(m.tap, true)
  assert.equal(m.harmonic, true); assert.equal(m.palmMute, true); assert.equal(m.dead, false)
  assert.deepEqual(parsePlan('').notes, [])
  assert.deepEqual(parsePlan(null), { track: 0, notes: [], measures: [], chords: [] })
})

test('buildLinks: cadenas por cuerda independientes del orden de lectura y saltos de cuerda', () => {
  // Acorde inicial escrito en orden raro de cuerdas (2, 0, 1) y siguiente grupo en cuerdas 0 y 2
  const notes = [
    { start: 0, s: 2, f: 5 }, { start: 0, s: 0, f: 3 }, { start: 0, s: 1, f: 1 },
    { start: 100, s: 0, f: 5 }, { start: 100, s: 2, f: 7 },
  ]
  const L = buildLinks(notes)
  assert.equal(L.nextSame[1], 3)   // s0: f3 -> f5
  assert.equal(L.nextSame[0], 4)   // s2: f5 -> f7
  assert.equal(L.nextSame[2], -1)  // s1 sin siguiente
  assert.equal(L.prevSame[3], 1)
  assert.equal(L.crossNext[0], -1) // el siguiente grupo tiene s2 -> arco normal
  assert.equal(L.crossNext[1], -1) // el siguiente grupo tiene s0 -> arco normal
  assert.equal(L.crossNext[2], 3) // grupo siguiente sin s1; más cercano: s0 (coste 100+4) vs s2 (100+6) -> índice 3
  assert.equal(L.groups.length, 2)
  assert.deepEqual(L.groups[0], [0, 3])
})

test('buildLinks: el salto entre cuerdas elige la nota más cercana del siguiente ataque', () => {
  const notes = [
    { start: 0, s: 4, f: 0 },
    { start: 200, s: 4, f: 2 }, { start: 200, s: 3, f: 9 },
  ]
  const L = buildLinks(notes)
  // s4 tiene siguiente en su cuerda -> sin salto
  assert.equal(L.crossNext[0], -1)
  // Para forzar salto: nota en s5 y siguiente grupo en s4 y s3
  const L2 = buildLinks([{ start: 0, s: 5, f: 3 }, { start: 100, s: 4, f: 0 }, { start: 100, s: 3, f: 2 }])
  assert.equal(L2.crossNext[0], 1) // |4-5|*100+3=103 vs |3-5|*100+1=201
})

test('computeGeometry: 24 trastes, spacing decreciente, cuerdas y fila de dedos', () => {
  const g = computeGeometry(1000, 212)
  assert.equal(g.edges.length, 25)
  assert.equal(g.edges[0], g.nutX)
  for (let i = 1; i < 25; i++) assert.ok(g.edges[i] > g.edges[i - 1], 'trastes crecientes')
  const widths = []
  for (let i = 1; i <= 24; i++) widths.push(g.edges[i] - g.edges[i - 1])
  assert.ok(widths[0] > widths[11])
  assert.ok(widths[11] > widths[23])
  assert.ok(widths[23] > 8, 'traste 24 legible')
  assert.equal(g.xFret(0), g.openX)
  assert.equal(g.xFret(1), (g.edges[0] + g.edges[1]) / 2)
  assert.equal(g.xFret(99), g.xFret(24))
  assert.ok(g.yString(0) < g.yString(5))
  assert.ok(g.yString(0) > g.neckTop && g.yString(5) < g.neckBot)
  assert.ok(g.digitY > g.sBot && g.digitY < g.h - g.legendH)
  assert.ok(g.markerR <= 10 && g.markerR > 7)
  const narrow = computeGeometry(300, 212)
  assert.ok(narrow.edges[24] > narrow.edges[0] && narrow.xFret(12) > narrow.xFret(1))
})

test('computeHand: ventana de 4 trastes, solo cuerdas al aire y digitación', () => {
  const notes = [
    { start: 0, end: 400, s: 0, f: 5 },
    { start: 300, end: 700, s: 1, f: 8 },
    { start: 2500, end: 3000, s: 2, f: 2 },
  ]
  const hand = computeHand(notes, 100, 650)
  assert.equal(hand.start, 5)
  assert.equal(hand.end, 8)
  assert.deepEqual(Object.keys(hand.activeFrets), ['5'])
  assert.equal(fingerOf(notes[0], hand), 1)
  assert.equal(fingerOf(notes[1], hand), 4)
  assert.equal(fingerOf({ f: 0 }, hand), 0)
  assert.equal(fingerOf({ f: 9 }, hand), 4)
  assert.equal(computeHand([{ start: 0, end: 500, s: 0, f: 0 }], 100, 650), null)
  // Cuerdas altas: ventana se limita a 21..24
  const high = computeHand([{ start: 0, end: 500, s: 0, f: 24 }], 100, 650)
  assert.equal(high.start, 21); assert.equal(high.end, 24)
  // Nota futura fuera de la ventana no cuenta
  const later = computeHand([{ start: 1000, end: 1500, s: 0, f: 3 }], 0, 650)
  assert.equal(later, null)
})

test('ghostTier y makeWindows: anticipación en tiempo real escalada por velocidad', () => {
  const p = visualPolicy({ profile: 'aprender', mode: 'ver', guidance: 'full' })
  const w1 = makeWindows(p, 1)
  assert.equal(w1.lead, 1900); assert.equal(w1.mid, 1000); assert.equal(w1.near, 460)
  assert.equal(ghostTier(1900, w1), 0)
  assert.equal(ghostTier(1901, w1), -1)
  assert.equal(ghostTier(1000, w1), 1)
  assert.equal(ghostTier(460, w1), 2)
  assert.equal(ghostTier(0, w1), -1)
  // A 1.5x, 460 ms reales = 690 ms de canción
  const w15 = makeWindows(p, 1.5)
  assert.equal(ghostTier(690, w15), 2)
  assert.equal(ghostTier(691, w15), 1)
  assert.ok(Math.abs(w15.lead - 2850) < 1e-9)
  // A 0.5x, 460 ms reales = 230 ms de canción
  const w05 = makeWindows(p, 0.5)
  assert.equal(ghostTier(230, w05), 2)
  assert.equal(ghostTier(231, w05), 1)
  assert.ok(Math.abs(makeWindows(p, 0).speed - 1) < 1e-9)
})

test('normalizeSettings: valores por defecto, límites y calibración', () => {
  assert.deepEqual(normalizeSettings(undefined), { profile: 'aprender', mode: 'ver', guidance: 'full', track: 'duck', autoStep: 0, calibMs: 0, chords: 'on' })
  assert.equal(normalizeSettings({ profile: 'x', mode: 'y', guidance: 'z', track: 'w' }).profile, 'aprender')
  const s = normalizeSettings({ profile: 'pro', mode: 'tocar', guidance: 'media', track: 'mute', autoStep: 5, calibMs: 999 })
  assert.deepEqual(s, { profile: 'pro', mode: 'tocar', guidance: 'media', track: 'mute', autoStep: 5, calibMs: 150, chords: 'on' })
  assert.equal(normalizeSettings({ calibMs: -999 }).calibMs, -150)
  assert.equal(normalizeSettings({ calibMs: 7 }).calibMs, 5)
  assert.equal(normalizeSettings({ calibMs: 'x' }).calibMs, 0)
  assert.equal(normalizeSettings({ autoStep: 3 }).autoStep, 0)
})

test('visualPolicy: perfiles, modo Escuchar y guía decreciente', () => {
  const apr = visualPolicy({ profile: 'aprender' })
  assert.equal(apr.hand, 'full'); assert.equal(apr.legend, true); assert.equal(apr.far, true)
  assert.equal(apr.ghostBadges, true); assert.equal(apr.activeBadges, true); assert.equal(apr.hint, 'full')
  const pro = visualPolicy({ profile: 'pro' })
  assert.equal(pro.hand, 'none'); assert.equal(pro.legend, false); assert.equal(pro.hint, 'minimal')
  assert.equal(pro.far, false); assert.equal(pro.ghostBadges, false); assert.equal(pro.activeBadges, true)
  const esc = visualPolicy({ profile: 'aprender', mode: 'escuchar' })
  assert.ok(esc.lead <= 0.95); assert.equal(esc.far, false); assert.equal(esc.ghostBadges, false)
  const media = visualPolicy({ profile: 'aprender', guidance: 'media' })
  assert.equal(media.hand, 'subtle'); assert.equal(media.far, false); assert.equal(media.ghostBadges, false); assert.equal(media.hint, 'compact')
  const min = visualPolicy({ profile: 'aprender', guidance: 'minima' })
  assert.equal(min.hand, 'none'); assert.equal(min.midOn, false); assert.equal(min.legend, false)
  assert.equal(min.ghostBadges, false); assert.equal(min.activeBadges, true); assert.equal(min.hint, 'minimal')
  const aud = visualPolicy({ profile: 'aprender', guidance: 'audio' })
  assert.equal(aud.ghosts, false); assert.equal(aud.links, false); assert.equal(aud.activeBadges, false)
  assert.equal(aud.legend, false); assert.equal(aud.hint, 'none'); assert.equal(aud.hand, 'none')
  for (const prof of Object.keys(PROFILES)) {
    for (const g of ['full', 'media', 'minima', 'audio']) {
      for (const m of ['ver', 'escuchar', 'tocar']) {
        const pol = visualPolicy({ profile: prof, mode: m, guidance: g })
        assert.ok(pol.near <= pol.mid + 1e-9 && pol.mid <= pol.lead + 1e-9, 'orden de ventanas ' + prof + '/' + g + '/' + m)
      }
    }
  }
})

test('loop A–B: marcas A/B por compás y extensión al siguiente compás', () => {
  const plan = { measures: [{ start: 0, end: 1000 }, { start: 1000, end: 2000 }, { start: 2000, end: 3000 }] }
  assert.equal(measureAt(plan.measures, 0).index, 0)
  assert.equal(measureAt(plan.measures, 1500).index, 1)
  assert.equal(measureAt(plan.measures, 9999).index, 2)
  assert.equal(measureAt(plan.measures, -5).index, 0)
  assert.equal(measureAt([], 100), null)
  assert.equal(loopMarkA(plan, 1500), 1000)
  assert.equal(loopMarkB(plan, 1500, 1000), 3000)   // mismo compás que A -> se extiende al siguiente compás
  assert.equal(loopMarkB(plan, 2500, 1000), 3000)   // otro compás -> fin del actual
  assert.equal(loopMarkB(plan, 2500, 2000), 3000)   // último compás no se pasa
  assert.equal(loopMarkB(plan, 500, null), 1000)
  assert.equal(loopMarkA({ measures: [] }, 100), 0)
  assert.equal(loopMarkB({ measures: [] }, 100, null), 0)
})

test('calibración, auto-tempo y utilidades de formato', () => {
  assert.equal(applyCalibration(1000, 25), 975)
  assert.equal(applyCalibration(1000, -25), 1025)
  assert.equal(applyCalibration(1000, undefined), 1000)
  assert.equal(nextAutoBpm(120, 5), 125)
  assert.equal(nextAutoBpm(298, 5), 300)
  assert.equal(nextAutoBpm(120, 0), 120)
  assert.equal(nextAutoBpm('x', 5), 125)
  assert.equal(rgba('#7ef0ff', 0.5), 'rgba(126,240,255,0.50)')
  assert.equal(rgba('#7ef0ff', 2), 'rgba(126,240,255,1.00)')
  assert.equal(noteName(64), 'E4'); assert.equal(noteName(61), 'C#4'); assert.equal(noteName(40), 'E2')
  assert.equal(bendLabel(100), '½'); assert.equal(bendLabel(150), '¾'); assert.equal(bendLabel(200), '1'); assert.equal(bendLabel(0), '')
  assert.equal(fmtTime(65000), '1:05'); assert.equal(fmtTime(-5), '0:00')
  assert.equal(techSummary({ bend: 200, bendRel: true, harmonic: true, tap: true, flags: 0 }), 'bend ↓1 armónico tap')
  assert.ok(STR_COLORS.length === 6)
})

test('sceneActive: ventana visible, silencios, estela y percusión', () => {
  const win = { lead: 1900, trail: 300 }
  const notes = [{ start: 1000, end: 1500 }, { start: 5000, end: 5500 }]
  assert.equal(sceneActive(notes, 0, win, false), true)      // fantasma dentro de lead
  assert.equal(sceneActive(notes, 2000, win, false), false)  // silencio largo
  assert.equal(sceneActive(notes, 1700, win, false), true)   // estela de liberación
  assert.equal(sceneActive(notes, 1801, win, false), false)  // fuera de estela
  assert.equal(sceneActive(notes, 3300, win, false), true)   // próxima nota a 1700 ms
  assert.equal(sceneActive(notes, 0, win, true), false)      // percusión no anima mástil
  assert.equal(sceneActive([], 0, win, false), false)
})