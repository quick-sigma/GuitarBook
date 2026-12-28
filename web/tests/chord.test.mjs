import test from 'node:test'
import assert from 'node:assert/strict'
import {
  parsePlan, chordMask, chordLabel, degreeLabel, chordAt, chordForNoteStart, chordVoicing,
  handFromVoicing, visualPolicy, CHORD_QUALITIES, C_CHORD,
} from '../fretboard-model.js'

const ARP_C = [
  { start: 0, end: 150, s: 4, f: 3, midi: 48 }, { start: 150, end: 300, s: 3, f: 2, midi: 52 },
  { start: 300, end: 450, s: 2, f: 0, midi: 55 }, { start: 450, end: 600, s: 1, f: 0, midi: 59 },
  { start: 600, end: 750, s: 0, f: 0, midi: 64 }, { start: 750, end: 900, s: 1, f: 0, midi: 59 },
  { start: 900, end: 1050, s: 2, f: 0, midi: 55 }, { start: 1050, end: 1200, s: 3, f: 2, midi: 52 },
]
const ARP_B = [
  { start: 2400, end: 2550, s: 4, f: 2, midi: 47 }, { start: 2550, end: 2700, s: 3, f: 1, midi: 51 },
  { start: 2700, end: 2850, s: 2, f: 2, midi: 57 }, { start: 2850, end: 3000, s: 1, f: 0, midi: 59 },
  { start: 3000, end: 3150, s: 0, f: 2, midi: 66 },
]

test('parsePlan: líneas C (acordes predichos) con etiqueta y máscara', () => {
  const txt = [
    'H 0 0',
    'P 0 2400', 'P 2400 4800',
    'C 0 2400 0 10 0 97 0 2193',
    'C 2400 4800 11 9 11 96 0 2632',
    'C 4800 4000 0 0 0 99 0 145',   // fin <= inicio: se ignora
    'C 6000 8000 2 999 2 99 0 145', // calidad fuera de rango -> se limita
    'P 2000 1000',                  // compás inválido
  ].join('\n')
  const p = parsePlan(txt)
  assert.equal(p.chords.length, 3)
  assert.equal(p.chords[0].label, 'Cmaj7')
  assert.equal(p.chords[0].mask, 2193)
  assert.equal(p.chords[0].conf, 97)
  assert.equal(p.chords[1].label, 'B7')
  assert.equal(p.chords[1].root, 11); assert.equal(p.chords[1].bass, 11); assert.equal(p.chords[1].quality, 9)
  assert.equal(p.chords[2].quality, 21) // limitada a 13
  assert.deepEqual(parsePlan(null), { track: 0, notes: [], measures: [], chords: [] })
})

test('tabla de calidades JS == máscaras Blood (0..21)', () => {
  const expected = [145, 137, 129, 133, 161, 73, 273, 657, 649, 1169, 2193, 1161, 1097, 585, 2185, 149, 141, 1173, 1165, 2197, 1185, 1681]
  assert.equal(CHORD_QUALITIES.length, 22)
  for (let q = 0; q < 22; q++) assert.equal(chordMask(0, q), expected[q], 'calidad ' + q)
  assert.equal(chordMask(11, 9), 2632) // B7
  assert.equal(chordMask(7, 0), chordMask(0, 0) << 7 & 0xfff | (chordMask(0, 0) >> 5)) // rotación de bits
})

test('etiquetas, inversiones y grados', () => {
  assert.equal(chordLabel({ root: 0, quality: 10, bass: 0 }), 'Cmaj7')
  assert.equal(chordLabel({ root: 9, quality: 1, bass: 9 }), 'Am')
  assert.equal(chordLabel({ root: 2, quality: 0, bass: 6 }), 'D/F#')
  assert.equal(chordLabel({ root: 6, quality: 11, bass: 6 }), 'F#m7')
  assert.equal(chordLabel({ root: 0, quality: 15, bass: 4 }), 'Cadd9/E')
  assert.equal(chordLabel({ root: 11, quality: 13, bass: 11 }), 'Bdim7')
  assert.equal(chordLabel({ root: 2, quality: 2, bass: 2 }), 'D5')
  assert.equal(chordLabel({ root: 1, quality: 12, bass: 1 }), 'C#m7b5')
  assert.equal(chordLabel(null), '')
  const cmaj7 = { root: 0, quality: 10 }
  assert.equal(degreeLabel(0, cmaj7), 'R')
  assert.equal(degreeLabel(4, cmaj7), '3')
  assert.equal(degreeLabel(7, cmaj7), '5')
  assert.equal(degreeLabel(11, cmaj7), '7')
  assert.equal(degreeLabel(2, { root: 0, quality: 15 }), '9')
  assert.equal(degreeLabel(9, { root: 0, quality: 21 }), '13')
  assert.equal(degreeLabel(3, { root: 0, quality: 1 }), '♭3')
  assert.equal(C_CHORD, '#7dffc4')
})

test('chordAt (con pre-roll) y pertenencia de notas al segmento', () => {
  const chords = [
    { start: 1000, end: 2000, label: 'C' },
    { start: 3000, end: 4000, label: 'G' },
  ]
  assert.equal(chordAt(chords, 700, 250), null)
  assert.equal(chordAt(chords, 760, 250).label, 'C')
  assert.equal(chordAt(chords, 1500, 250).label, 'C')
  assert.equal(chordAt(chords, 2000, 250), null)
  assert.equal(chordAt(chords, 2800, 250).label, 'G')
  assert.equal(chordAt(chords, 4000, 250), null)
  assert.equal(chordAt([], 100, 250), null)
  assert.equal(chordForNoteStart(chords, 1000).label, 'C')
  assert.equal(chordForNoteStart(chords, 1999).label, 'C')
  assert.equal(chordForNoteStart(chords, 2000), null)
  assert.equal(chordForNoteStart(chords, 3000).label, 'G')
  assert.equal(chordForNoteStart(chords, 0), null)
})

test('chordVoicing: Cmaj7 y B7 reproducen el grip real del arpegio (tipo Art of Life)', () => {
  const vC = chordVoicing({ root: 0, quality: 10, bass: 0, start: 0, end: 2400 }, ARP_C)
  assert.deepEqual(vC.frets, [0, 0, 0, 2, 3, -1])
  assert.deepEqual(vC.degrees, ['3', '7', '5', '3', 'R', ''])
  assert.equal(vC.label, 'Cmaj7')
  const vB = chordVoicing({ root: 11, quality: 9, bass: 11, start: 2400, end: 4800 }, ARP_B)
  assert.deepEqual(vB.frets, [2, 0, 2, 1, 2, -1])
  assert.deepEqual(vB.degrees, ['5', 'R', '♭7', '3', 'R', ''])
  assert.equal(vB.label, 'B7')
  // caché: misma llamada devuelve el mismo objeto
  assert.equal(chordVoicing({ root: 0, quality: 10, bass: 0, start: 0, end: 2400 }, ARP_C), vC)
})

test('chordVoicing: arpegio parcial completa el acorde con tonos predichos', () => {
  // Sólo Do (A3) y Mi (D2): el grip debe completar Sol y Si (Cmaj7)
  const partial = [{ start: 0, end: 300, s: 4, f: 3, midi: 48 }, { start: 200, end: 500, s: 3, f: 2, midi: 52 }]
  const v = chordVoicing({ root: 0, quality: 10, bass: 0, start: 0, end: 1000 }, partial)
  assert.deepEqual(v.frets, [0, 0, 0, 2, 3, -1])
  let tones = 0
  for (const f of v.frets) if (f >= 0) tones |= 1 << (([64, 59, 55, 50, 45, 40][v.frets.indexOf(f)] + f) % 12)
  // comprobar cobertura real de la máscara
  const covered = new Set()
  const TUN = [64, 59, 55, 50, 45, 40]
  for (let i = 0; i < 6; i++) if (v.frets[i] >= 0) covered.add((TUN[i] + v.frets[i]) % 12)
  for (const pc of [0, 4, 7, 11]) assert.ok(covered.has(pc), 'tono ' + pc)
  assert.ok(tones !== 0)
})

test('chordVoicing: Sol abierto, power chord y bajo correcto', () => {
  const gNotes = [
    { start: 0, end: 500, s: 0, f: 3, midi: 67 }, { start: 0, end: 500, s: 1, f: 0, midi: 59 },
    { start: 0, end: 500, s: 2, f: 0, midi: 55 }, { start: 0, end: 500, s: 3, f: 0, midi: 50 },
    { start: 0, end: 500, s: 4, f: 2, midi: 47 }, { start: 0, end: 500, s: 5, f: 3, midi: 43 },
  ]
  const vG = chordVoicing({ root: 7, quality: 0, bass: 7, start: 0, end: 500 }, gNotes)
  assert.deepEqual(vG.frets, [3, 0, 0, 0, 2, 3])
  assert.equal(vG.degrees[0], 'R'); assert.equal(vG.degrees[3], '5'); assert.equal(vG.degrees[1], '3')
  const d5 = chordVoicing({ root: 2, quality: 2, bass: 2, start: 0, end: 500 }, [{ start: 0, end: 300, s: 3, f: 0, midi: 50 }, { start: 100, end: 400, s: 2, f: 2, midi: 57 }])
  assert.deepEqual(d5.frets, [-1, -1, 2, 0, -1, -1])
  const covered = new Set()
  const TUN = [64, 59, 55, 50, 45, 40]
  for (let i = 0; i < 6; i++) if (d5.frets[i] >= 0) covered.add((TUN[i] + d5.frets[i]) % 12)
  assert.deepEqual([...covered].sort((a, b) => a - b), [2, 9])
  assert.equal(chordVoicing(null, []), null)
})

test('handFromVoicing: ventana estable de 4 trastes y dedo activo', () => {
  const v = { frets: [2, 0, 2, 1, 2, -1] }
  const notes = [{ start: 0, end: 300, s: 4, f: 2 }, { start: 100, end: 400, s: 3, f: 1 }]
  const h = handFromVoicing(v, notes, 150)
  assert.equal(h.start, 1); assert.equal(h.end, 4); assert.equal(h.fromChord, true)
  assert.deepEqual(Object.keys(h.activeFrets).sort(), ['1', '2'])
  assert.equal(handFromVoicing({ frets: [0, 0, 0, 0, 0, 0] }, [], 0), null)
  assert.equal(handFromVoicing(null, [], 0), null)
})

test('visualPolicy: campos de acorde por perfil, guía y ajuste', () => {
  const apr = visualPolicy({ profile: 'aprender' })
  assert.equal(apr.chordName, true); assert.equal(apr.chordGrip, true); assert.equal(apr.chordDegrees, true)
  const est = visualPolicy({ profile: 'estudiar' })
  assert.equal(est.chordGrip, true); assert.equal(est.chordDegrees, false); assert.equal(est.chordName, true)
  const pro = visualPolicy({ profile: 'pro' })
  assert.equal(pro.chordGrip, false); assert.equal(pro.chordName, true)
  const media = visualPolicy({ profile: 'aprender', guidance: 'media' })
  assert.equal(media.chordGrip, true); assert.equal(media.chordDegrees, false)
  const minima = visualPolicy({ profile: 'aprender', guidance: 'minima' })
  assert.equal(minima.chordGrip, false); assert.equal(minima.chordName, true)
  const audio = visualPolicy({ profile: 'aprender', guidance: 'audio' })
  assert.equal(audio.chordName, false); assert.equal(audio.chordGrip, false)
  const off = visualPolicy({ profile: 'aprender', chords: 'off' })
  assert.equal(off.chordName, false); assert.equal(off.chordGrip, false); assert.equal(off.chordDegrees, false)
  const esc = visualPolicy({ profile: 'aprender', mode: 'escuchar' })
  assert.equal(esc.chordName, true)
})