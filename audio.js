'use strict'
import { fetchSoundFont, SoundBank, GM_DRUM_KEYS } from './soundfont.js'
// GuitarBook audio: scheduler con lookahead sobre el PlaybackPlan exportado por Wasm.
// Sintetiza los 128 programas General MIDI por familia + batería (carriles 0..5).

let ctx = null
let master = null
let noiseBuf = null
let analyser = null
let events = []
let trackMeta = new Map()
let idx = 0
let lastPos = -1
let lastPerf = 0
let prevState = 0
let anchorCtx = 0
let anchorSong = 0
let anchorSpeed = 1
let bufStartMs = 0
let bufEndMs = 0
let lastScheduledStart = -1
let clicks = []
let clickIdx = 0
let lastClickStart = -1
let metroBus = null
let metroOpen = false
let totalClicks = 0
let freeClickTotal = 0
let lastWasmPos = 0
// Metrónomo libre (transporte detenido o en pausa): fase, tempo y clics pendientes.
let freeMetro = { active: false, nextTime: 0, beat: 0, bpm: 0, speed: 0, count: 4, pending: [] }
// Cuenta atrás 3-2-1 del loop (la controla el transporte de Blood; aquí solo se oyen clics y se pinta el overlay).
let loopCountin = { active: false, digit: 0 }
let ciLastDigit = 0
function fmtClockShort(ms) {
  const t = Math.max(0, Math.floor((Number(ms) || 0) / 1000))
  const m = Math.floor(t / 60), sec = t % 60
  return m + ':' + (sec < 10 ? '0' + sec : sec)
}
function setCountinUI(digit, startMs, endMs) {
  const el = document.getElementById('gb-countin')
  if (!el) return
  if (!(digit > 0)) {
    if (!el.hidden) el.hidden = true
    ciLastDigit = 0
    return
  }
  if (el.hidden) el.hidden = false
  const num = document.getElementById('gb-countin-num')
  const lab = document.getElementById('gb-countin-label')
  if (digit !== ciLastDigit) {
    ciLastDigit = digit
    if (num) {
      num.textContent = String(digit)
      num.classList.remove('pop')
      void num.offsetWidth
      num.classList.add('pop')
    }
  }
  const dots = el.querySelectorAll('.ci-dots i')
  for (let i = 0; i < dots.length; i++) dots[i].classList.toggle('on', i < digit)
  if (lab) lab.textContent = 'CUENTA ATRÁS · LOOP ' + fmtClockShort(startMs) + ' – ' + fmtClockShort(endMs)
}
const LOOKAHEAD_MS = 250
// Bits del protocolo de audio (guitarbook.core.Modifiers.to_bits)
const F_HAMMER = 1, F_PULL = 2, F_SLIDE = 4, F_BEND = 8, F_HARMONIC = 16, F_PALM = 32, F_GHOST = 64
const F_ACCENT = 128, F_VIBRATO = 256, F_TREMOLO = 512, F_TAP = 1024, F_SLAP = 2048, F_POP = 4096
const F_STACCATO = 8192, F_LETRING = 16384, F_DEAD = 32768, F_TRILL = 65536
// Última altura por (pista, cuerda) para los slides legato/shift
let lastPitch = new Map()
const TICK_MS = 20
const voices = new Set()
const TRACK_GAIN = 0.9
let trackBuses = new Map()
let trackVol = {}
let trackMute = {}
// Atenuación temporal no persistente por pista (modo Tocar / karaoke de guitarra): 1 = normal, 0.22 atenuada, 0 silencio.
let trackDuck = {}
let countingIn = false
try { trackVol = JSON.parse(window.localStorage.getItem('gb:trackvol') || '{}') || {} } catch (e) { trackVol = {} }
try { trackMute = JSON.parse(window.localStorage.getItem('gb:trackmute') || '{}') || {} } catch (e) { trackMute = {} }

// Un bus (GainNode) por pista: todas las pistas suenan en paralelo en el hilo de audio de
// WebAudio y se suman en master; cada una tiene su propio volumen y mute.
function trackBus(trackId) {
  if (!ctx) return null
  const id = Number(trackId) || 0
  let b = trackBuses.get(id)
  if (!b) {
    b = ctx.createGain()
    const v = typeof trackVol[id] === 'number' ? trackVol[id] : 1
    const d = typeof trackDuck[id] === 'number' ? trackDuck[id] : 1
    b.gain.value = (trackMute[id] ? 0 : v * d) * TRACK_GAIN
    b.connect(master)
    trackBuses.set(id, b)
  }
  return b
}

function applyTrackGain(id) {
  const b = trackBuses.get(id)
  if (!b || !ctx) return
  const v = typeof trackVol[id] === 'number' ? trackVol[id] : 1
  const d = typeof trackDuck[id] === 'number' ? trackDuck[id] : 1
  const target = trackMute[id] ? 0 : v * d * TRACK_GAIN
  try { b.gain.setTargetAtTime(target, ctx.currentTime, 0.015) } catch (e) { b.gain.value = target }
}

function setTrackVolume(id, v) {
  const key = Number(id) || 0
  trackVol[key] = Math.max(0, Math.min(1.6, Number(v) || 0))
  try { window.localStorage.setItem('gb:trackvol', JSON.stringify(trackVol)) } catch (e) {}
  applyTrackGain(key)
}

function setTrackMute(id, m) {
  const key = Number(id) || 0
  trackMute[key] = !!m
  try { window.localStorage.setItem('gb:trackmute', JSON.stringify(trackMute)) } catch (e) {}
  applyTrackGain(key)
}

// Fija la atenuación temporal de una pista sin tocar el volumen/mute guardados por el usuario.
function setTrackDuck(id, factor) {
  const key = Number(id) || 0
  const f = Math.max(0, Math.min(1, Number(factor)))
  if (!(f >= 0)) return
  if (f >= 0.999) delete trackDuck[key]; else trackDuck[key] = f
  applyTrackGain(key)
}

function clearTrackDuck() {
  const ids = Object.keys(trackDuck)
  trackDuck = {}
  for (const id of ids) applyTrackGain(id)
}

function resetTracks() {
  trackVol = {}
  trackMute = {}
  trackDuck = {}
  try { window.localStorage.removeItem('gb:trackvol'); window.localStorage.removeItem('gb:trackmute') } catch (e) {}
  for (const id of trackBuses.keys()) applyTrackGain(id)
}

function tracksInfo() {
  const out = []
  for (const [id, meta] of trackMeta.entries()) {
    out.push({
      id,
      name: meta.name || ('Pista ' + (id + 1)),
      program: meta.program,
      percussion: !!meta.percussion,
      volume: typeof trackVol[id] === 'number' ? trackVol[id] : 1,
      muted: !!trackMute[id],
    })
  }
  out.sort((a, b) => a.id - b.id)
  return out
}

// Bancos de sonido (todos GeneralUser GS 2.0.3). El de mayor calidad es el de por defecto.
export const SOUND_BANKS = {
  alta: { label: 'Alta calidad · SF2 32 MB', short: 'Alta calidad', url: 'soundfonts/GeneralUser-GS.sf2' },
  equilibrado: { label: 'Equilibrado · SF2 gzip 29 MB', short: 'Equilibrado', url: 'soundfonts/GeneralUser-GS.sf2.gz' },
  ligero: { label: 'Ultra ligero · SF3 4 MB', short: 'Ultra ligero', url: 'soundfonts/default-alpha.sf3' },
}
let bank = null
let bankId = 'alta'
let bankToken = 0

function setBankStatus(text) {
  const el = document.getElementById('gb-bank')
  if (el) el.textContent = text
}

async function loadBank(id) {
  const cfg = SOUND_BANKS[id]
  if (!cfg || !ctx) return
  bankId = id
  const token = ++bankToken
  setBankStatus('♪ ' + cfg.short + ' · cargando…')
  try {
    const buf = await fetchSoundFont(cfg.url)
    if (token !== bankToken) return
    const nb = new SoundBank(ctx, buf)
    if (token !== bankToken) return
    bank = nb
    console.log('GuitarBook soundfont: ' + nb.name + ' · ' + nb.presetCount + ' presets · ' + (nb.sf3 ? 'SF3 (Ogg)' : 'SF2 (PCM)') + ' · ' + cfg.label)
    setBankStatus('♪ ' + cfg.label)
    preloadBankSamples()
  } catch (e) {
    if (token !== bankToken) return
    console.warn('GuitarBook soundfont: fallo al cargar ' + id + '; se usa la síntesis', e)
    setBankStatus('♪ Síntesis (banco no disponible)')
  }
}

function selectBank(id) {
  if (!SOUND_BANKS[id]) return
  bankId = id
  try { window.localStorage.setItem('gb:bank', id) } catch (e) {}
  if (ctx) loadBank(id)
  else setBankStatus('♪ ' + SOUND_BANKS[id].short + ' (se cargará al reproducir)')
}

function audioLevel() {
  if (!analyser) return 0
  const arr = new Float32Array(analyser.fftSize)
  analyser.getFloatTimeDomainData(arr)
  let sum = 0
  for (let i = 0; i < arr.length; i++) sum += arr[i] * arr[i]
  return Math.sqrt(sum / arr.length)
}

function probeNote(program, midi, drum) {
  if (!ctx) ensureCtx()
  if (!bank || !ctx) return false
  try {
    const prog = program | 0
    const boost = drum ? 0.8 : programBoost(prog)
    return bank.noteOn({ program: prog, drum: !!drum, midi: midi | 0, velocity: 100, when: ctx.currentTime + 0.03, duration: 0.5, dest: master, voices, boost })
  } catch (e) { console.warn('probe', e); return false }
}

function bankInspect(program) {
  if (!bank) return null
  const sf = bank.sf
  const p = sf.presets.get('0:' + (program | 0))
  if (!p) return { error: 'sin preset', keys: [...sf.presets.keys()].slice(0, 8) }
  const out = []
  for (const z of p.zones) {
    if (z.instrument < 0) continue
    const inst = sf.instruments[z.instrument] || []
    const z2 = sf.findZone(inst, 64, 100, false)
    out.push({ pKey: [z.keyLo, z.keyHi], pVel: [z.velLo, z.velHi], inst: z.instrument, zones: inst.length,
      matched: z2 ? { sampleID: z2.sampleID, att: z2.attenuation, atk: z2.attack, dec: z2.decay, sus: z2.sustain, rel: z2.release, modes: z2.sampleModes, key: [z2.keyLo, z2.keyHi], vel: [z2.velLo, z2.velHi] } : null })
  }
  return out.slice(0, 4)
}

function ensureCtx() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return true }
  const AC = window.AudioContext || window.webkitAudioContext
  if (!AC) return false
  ctx = new AC()
  trackBuses = new Map()
  master = ctx.createGain(); master.gain.value = 0.66
  const comp = ctx.createDynamicsCompressor()
  comp.threshold.value = -4; comp.knee.value = 4; comp.ratio.value = 4
  comp.attack.value = 0.005; comp.release.value = 0.16
  analyser = ctx.createAnalyser(); analyser.fftSize = 2048
  master.connect(comp); comp.connect(analyser); analyser.connect(ctx.destination)
  metroBus = ctx.createGain(); metroBus.gain.value = 0; metroBus.connect(master)
  metroOpen = false
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
  const d = noiseBuf.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  try { const saved = window.localStorage.getItem('gb:bank'); if (saved && SOUND_BANKS[saved]) bankId = saved } catch (e) {}
  loadBank(bankId)
  return true
}

function freqOf(midi) { return 440 * Math.pow(2, (midi - 69) / 12) }

function adsr(g, t0, dur, peak, attack, decayTo) {
  const aEnd = t0 + Math.max(attack, 0.002)
  const rStart = Math.max(t0 + dur, aEnd)
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), aEnd)
  g.gain.exponentialRampToValueAtTime(Math.max(decayTo, 0.0002), rStart)
  g.gain.exponentialRampToValueAtTime(0.0001, rStart + 0.07)
  return rStart + 0.07
}

function osc(type, freq, dest, t0, t1, cents) {
  const o = ctx.createOscillator()
  o.type = type; o.frequency.value = freq
  if (cents) o.detune.value = cents
  o.connect(dest); o.start(t0); o.stop(t1 + 0.05)
  return o
}

function driveCurve(amount) {
  const n = 256, curve = new Float32Array(n)
  for (let i = 0; i < n; i++) { const x = (i * 2) / (n - 1) - 1; curve[i] = (3 + amount) * x * 20 * (Math.PI / 180) / (Math.PI + amount * Math.abs(x)) }
  return curve
}

function programBoost(program) {
  const p = program | 0
  if (p < 8) return p === 5 ? 12.0 : 6.0        // pianos (FM EP más bajo)
  if (p < 16) return 4.0                         // percusión cromática
  if (p < 24) return 3.2                         // órganos
  if (p >= 40 && p < 52) return 6.0              // cuerdas / ensemble
  if (p >= 52 && p < 56) return 4.5              // coro / voz
  if (p >= 88 && p < 96) return 5.0              // pads sintéticos
  return 2.6
}

function playTone(program, midi, vel, t0, dur, trackId, tech) {
  const dest = trackBus(trackId) || master
  if (bank) {
    try {
      const boost = programBoost(program)
      const t = tech || {}
      if (bank.noteOn({
        program, midi, velocity: vel, when: t0, duration: Math.max(0.08, dur), dest, voices, boost,
        flags: t.flags || 0, bendCents: t.bend || 0, bendRelease: !!t.bendRel,
        slideFromMidi: t.slideFrom !== undefined ? t.slideFrom : null,
        slideIn: t.slideIn || 0, slideOut: t.slideOut || 0, slideType: t.slide || 0,
      })) return
    } catch (e) { console.warn('GuitarBook banco:', e); bank = null }
  }
  const f = freqOf(midi)
  const peak = 0.04 + 0.22 * (vel / 127)
  const g = ctx.createGain(); g.connect(dest)
  const end = adsr(g, t0, dur, peak, 0.008, peak * 0.55)
  const alive = []
  const fam = (program >> 3) & 15
  const stopAll = (nodes) => { alive.push(...nodes) }
  if (fam === 0) { // Piano
    stopAll([osc('triangle', f, g, t0, end), osc('sine', f * 2, g, t0, end)])
    const g2 = g.gain; g2.setTargetAtTime(peak * 0.35, t0, 0.4)
  } else if (fam === 1) { // Percusión cromática
    stopAll([osc('sine', f, g, t0, end), osc('sine', f * 3, g, t0, Math.min(end, t0 + 0.25))])
  } else if (fam === 2) { // Órgano
    stopAll([osc('sine', f, g, t0, end), osc('sine', f * 2, g, t0, end), osc('sine', f * 3, g, t0, end)])
  } else if (fam === 3) { // Guitarra (24 acústica nylon .. 31 armónicos)
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = program <= 25 ? 1800 : 3600; lp.connect(g)
    if (program >= 28) { const ws = ctx.createWaveShaper(); ws.curve = driveCurve(program === 30 ? 60 : 28); ws.connect(lp); stopAll([osc(program === 26 ? 'square' : 'sawtooth', f, ws, t0, end)]) }
    else stopAll([osc(program === 24 ? 'triangle' : 'sawtooth', f, lp, t0, end)])
  } else if (fam === 4) { // Bajo
    if (program === 35) { // slap: golpe corto
      stopAll([osc('sine', f, g, t0, Math.min(end, t0 + 0.18)), osc('square', f * 2, g, t0, Math.min(end, t0 + 0.1))])
    } else {
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = program === 33 ? 500 : 900; lp.connect(g)
      stopAll([osc('sine', f, lp, t0, end), osc(program === 34 ? 'square' : 'sawtooth', f, lp, t0, end)])
    }
  } else if (fam === 5 || fam === 6 || fam === 11) { // Cuerdas / conjunto / pad
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2000; lp.connect(g)
    const atk = fam === 11 ? 0.25 : 0.06
    stopAll([osc('sawtooth', f, lp, t0, end, -6), osc('sawtooth', f, lp, t0, end, 6)])
    if (fam === 6) stopAll([osc('sawtooth', f, lp, t0, end, 0)])
    void atk
  } else if (fam === 7) { // Metales
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'
    lp.frequency.setValueAtTime(900, t0); lp.frequency.exponentialRampToValueAtTime(2800, t0 + 0.06); lp.connect(g)
    stopAll([osc('sawtooth', f, lp, t0, end)])
  } else if (fam === 8) { // Vientos (caña)
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1200; bp.Q.value = 0.8; bp.connect(g)
    stopAll([osc('square', f, bp, t0, end)])
  } else if (fam === 9) { // Flauta/pipe
    stopAll([osc('sine', f, g, t0, end), osc('triangle', f * 2, g, t0, end)])
  } else if (fam === 10) { // Lead sintético
    stopAll([osc(program % 16 < 8 ? 'sawtooth' : 'square', f, g, t0, end)])
  } else if (fam === 12) { // Efectos sintéticos
    const o = ctx.createOscillator(); o.type = 'sine' + ''
    o.frequency.setValueAtTime(f * 1.5, t0); o.frequency.exponentialRampToValueAtTime(Math.max(40, f * 0.4), t0 + Math.max(dur, 0.1))
    o.connect(g); o.start(t0); o.stop(end + 0.05); stopAll([o])
  } else if (fam === 13) { // Étnico
    stopAll([osc('triangle', f, g, t0, end), osc('sine', f * 2, g, t0, Math.min(end, t0 + 0.3))])
  } else if (fam === 14) { // Percusivo
    stopAll([osc('square', f, g, t0, Math.min(end, t0 + 0.12)), osc('sine', f / 2, g, t0, Math.min(end, t0 + 0.2))])
  } else { // 15 efectos de sonido
    stopAll([osc('sine', f, g, t0, end)])
  }
  const voice = { stop: (at) => { try { g.gain.cancelScheduledValues(at); g.gain.setTargetAtTime(0.0001, at, 0.02) } catch (e) {} } }
  voices.add(voice)
  setTimeout(() => voices.delete(voice), Math.max(0, (end - ctx.currentTime) * 1000) + 300)
}

function playNoise(t0, dur, peak, filterType, freq, q, dest) {
  const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true
  const flt = ctx.createBiquadFilter(); flt.type = filterType; flt.frequency.value = freq; flt.Q.value = q || 0.8
  const g = ctx.createGain()
  g.gain.setValueAtTime(peak, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  src.connect(flt); flt.connect(g); g.connect(dest)
  src.start(t0); src.stop(t0 + dur + 0.05)
  const voice = { stop: (at) => { try { g.gain.cancelScheduledValues(at); g.gain.setTargetAtTime(0.0001, at, 0.015) } catch (e) {} } }
  voices.add(voice)
  setTimeout(() => voices.delete(voice), Math.max(0, (t0 + dur - ctx.currentTime) * 1000) + 300)
}

function playDrum(lane, vel, t0, trackId) {
  const dest = trackBus(trackId) || master
  if (bank) {
    try {
      const key = GM_DRUM_KEYS[lane] || 36
      if (bank.noteOn({ drum: true, program: 0, midi: key, velocity: vel, when: t0, duration: 0.4, dest, voices, boost: 0.8 })) return
    } catch (e) { console.warn('GuitarBook banco:', e); bank = null }
  }
  const p = 0.05 + 0.3 * (vel / 127)
  if (lane === 0) { // Bombo
    const o = ctx.createOscillator(); o.type = 'sine'
    o.frequency.setValueAtTime(150, t0); o.frequency.exponentialRampToValueAtTime(42, t0 + 0.12)
    const g = ctx.createGain(); g.gain.setValueAtTime(p * 1.6, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22)
    o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + 0.3)
  } else if (lane === 1) { // Caja
    playNoise(t0, 0.16, p, 'bandpass', 1900, 0.7, dest)
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 190
    const g = ctx.createGain(); g.gain.setValueAtTime(p * 0.7, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.09)
    o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + 0.15)
  } else if (lane === 2) { // Hi-hat cerrado
    playNoise(t0, 0.05, p * 0.6, 'highpass', 7500, 0.7, dest)
  } else if (lane === 3) { // Hi-hat abierto
    playNoise(t0, 0.35, p * 0.6, 'highpass', 7500, 0.7, dest)
  } else if (lane === 4) { // Tom grave
    const o = ctx.createOscillator(); o.type = 'sine'
    o.frequency.setValueAtTime(110, t0); o.frequency.exponentialRampToValueAtTime(62, t0 + 0.15)
    const g = ctx.createGain(); g.gain.setValueAtTime(p, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.3)
    o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + 0.35)
  } else { // Plato (lane 5) y resto
    playNoise(t0, 1.1, p * 0.7, 'highpass', 5200, 0.7, dest)
  }
}

function silenceAll() {
  if (!ctx) return
  const at = ctx.currentTime
  for (const v of voices) v.stop(at)
  voices.clear()
}

function lowerBound(posMs) {
  let lo = 0, hi = events.length
  while (lo < hi) { const mid = (lo + hi) >> 1; if (events[mid].start < posMs) lo = mid + 1; else hi = mid }
  return lo
}

function lowerBoundClicks(posMs) {
  let lo = 0, hi = clicks.length
  while (lo < hi) { const mid = (lo + hi) >> 1; if (clicks[mid].start < posMs) lo = mid + 1; else hi = mid }
  return lo
}

const WIN_MS = 20000
const PREFETCH_MS = 9000

function parseLines(text) {
  const notes = []
  const beats = []
  for (const line of text.split('\n')) {
    const parts = line.split(' ')
    if (parts[0] === 'T' && parts.length >= 4) {
      const tid = Number(parts[1])
      const tname = parts.length > 4 ? parts.slice(4).join(' ').trim() : ('Pista ' + (tid + 1))
      trackMeta.set(tid, { program: Number(parts[2]), percussion: parts[3] === '1', name: tname || ('Pista ' + (tid + 1)) })
    } else if (parts[0] === 'N' && parts.length >= 8) {
      notes.push({
        start: Number(parts[1]), end: Number(parts[2]), midi: Number(parts[3]),
        vel: Number(parts[4]), track: Number(parts[5]), lane: Number(parts[6]),
        perc: parts[7] === '1',
        flags: parts.length > 8 ? Number(parts[8]) : 0,
        bend: parts.length > 9 ? Number(parts[9]) : 0,
        bendRel: parts.length > 10 && parts[10] === '1',
        slide: parts.length > 11 ? Number(parts[11]) : 0,
        trem: parts.length > 12 ? Number(parts[12]) : 0,
        trill: parts.length > 13 ? Number(parts[13]) : 0,
        bpm: parts.length > 14 ? Number(parts[14]) : 120,
      })
    } else if (parts[0] === 'M' && parts.length >= 5) {
      // M iniMs bpm pulso pulsosPorCompas (pulso 0 = acentuado)
      beats.push({ start: Number(parts[1]), bpm: Number(parts[2]), beat: Number(parts[3]), beats: Number(parts[4]) })
    }
  }
  return { notes, beats }
}

function sliceEvents(ui, fromMs, toMs) {
  let text = ''
  try { text = ui.audioSlice(Math.max(0, fromMs), toMs) } catch (e) { console.warn('GuitarBook audio: slice', e); return null }
  return parseLines(text)
}

// Reinicia el buffer con la ventana que contiene fromMs (carga, seek, loop, cambio de velocidad).
function reloadWindow(ui, fromMs) {
  const from = Math.max(0, fromMs - 300)
  const win = sliceEvents(ui, from, from + WIN_MS)
  if (!win) return false
  events = win.notes.sort((a, b) => a.start - b.start || a.track - b.track)
  clicks = win.beats.sort((a, b) => a.start - b.start)
  bufStartMs = from
  bufEndMs = from + WIN_MS
  idx = 0
  clickIdx = 0
  return true
}

// Doble buffer: pide la siguiente ventana [bufEndMs, bufEndMs + WIN_MS) y la AÑADE al buffer,
// sin descartar los eventos aún no programados de la ventana actual.
function extendWindow(ui) {
  const from = bufEndMs
  const win = sliceEvents(ui, from, from + WIN_MS)
  if (!win) return false
  const kept = []
  for (const ev of events) if (ev.start < from) kept.push(ev)
  for (const ev of win.notes) if (ev.start >= from) kept.push(ev)
  kept.sort((a, b) => a.start - b.start || a.track - b.track)
  events = kept
  const keptClicks = []
  for (const ck of clicks) if (ck.start < from) keptClicks.push(ck)
  for (const ck of win.beats) if (ck.start >= from) keptClicks.push(ck)
  keptClicks.sort((a, b) => a.start - b.start)
  clicks = keptClicks
  bufEndMs = from + WIN_MS
  return true
}

// Descarta eventos ya pasados para que el buffer no crezca indefinidamente.
function pruneEvents(beforeMs) {
  if (beforeMs <= bufStartMs + 500) return
  const rest = []
  for (const ev of events) if (ev.start >= beforeMs) rest.push(ev)
  events = rest
  const restClicks = []
  for (const ck of clicks) if (ck.start >= beforeMs) restClicks.push(ck)
  clicks = restClicks
  bufStartMs = beforeMs
  idx = lowerBound(lastScheduledStart + 0.001)
  clickIdx = lowerBoundClicks(lastClickStart + 0.001)
}

// Precarga en segundo plano las muestras (chunks) que usan las pistas de la canción actual.
function preloadBankSamples() {
  if (!bank || !bank.preloadFor) return
  const programs = []
  for (const meta of trackMeta.values()) if (!meta.percussion) programs.push(meta.program)
  const uniq = [...new Set(programs)]
  Promise.resolve(bank.preloadFor(uniq, { drums: true })).then((n) => {
    if (n > 0) console.log('GuitarBook soundfont: precargadas ' + n + ' muestras para ' + uniq.length + ' instrumentos')
  }).catch(() => {})
}

export function reloadPlan(ui) {
  silenceAll()
  events = []
  trackMeta = new Map()
  if (Object.keys(trackDuck).length) clearTrackDuck()
  try { window.dispatchEvent(new Event('gb-tracks')) } catch (e) {}
  bufStartMs = 0; bufEndMs = 0; lastScheduledStart = -1; lastPitch = new Map()
  clicks = []; clickIdx = 0; lastClickStart = -1
  freeMetro.active = false; freeMetro.beat = 0; freeMetro.nextTime = 0; freeMetro.pending = []
  loopCountin.active = false; loopCountin.digit = 0; setCountinUI(0, 0, 0)
  idx = 0; lastPos = -1; prevState = 0; anchorCtx = 0; anchorSong = 0; anchorSpeed = 1
  reloadWindow(ui, 0)
  preloadBankSamples()
  lastWasmPos = 0
  try { window.dispatchEvent(new Event('gb-plan')) } catch (e) {}
  console.log('GuitarBook audio reload: ' + events.length + ' eventos en ventana inicial')
}

// Programa una nota melódica aplicando sus técnicas: tremolo picking y trill se expanden
// en notas repetidas según el tempo del beat; bend/slide/vibrato/etc. viajan como opciones.
function scheduleMelodic(ev, when, dur, program) {
  const flags = ev.flags || 0
  const key = ev.track + ':' + ev.lane
  const quarterMs = ev.bpm > 0 ? 60000 / ev.bpm : 500
  if ((flags & F_TREMOLO) && ev.trem > 0) {
    const subs = ev.trem >= 3 ? 8 : (ev.trem === 2 ? 4 : 2)
    const reps = Math.max(1, Math.round((dur * 1000 / quarterMs) * subs))
    const step = dur / reps
    for (let k = 0; k < reps; k++) {
      playTone(program, ev.midi, ev.vel, when + k * step, Math.max(0.04, step * 0.92), ev.track, { flags: flags & ~F_TREMOLO })
    }
    lastPitch.set(key, ev.midi)
    return
  }
  if ((flags & F_TRILL) && ev.trill > 0) {
    const reps = Math.max(2, Math.round((dur * 1000 / quarterMs) * 4))
    const step = dur / reps
    for (let k = 0; k < reps; k++) {
      const midi = (k % 2 === 0) ? ev.midi : Math.min(127, ev.midi + ev.trill)
      playTone(program, midi, ev.vel, when + k * step, Math.max(0.04, step * 0.95), ev.track, {
        flags: (flags & ~F_TRILL) | (k % 2 === 1 ? F_HAMMER : 0),
      })
    }
    lastPitch.set(key, ev.midi)
    return
  }
  const tech = { flags, bend: ev.bend || 0, bendRel: !!ev.bendRel, slide: ev.slide || 0 }
  const prev = lastPitch.has(key) ? lastPitch.get(key) : null
  if ((ev.slide === 1 || ev.slide === 2) && prev !== null && prev !== ev.midi) tech.slideFrom = prev
  if (ev.slide === 3) tech.slideOut = -2
  else if (ev.slide === 4) tech.slideOut = 2
  else if (ev.slide === 5) tech.slideIn = -2
  else if (ev.slide === 6) tech.slideIn = 2
  playTone(program, ev.midi, ev.vel, when, dur, ev.track, tech)
  lastPitch.set(key, ev.midi)
}

// Abre/cierra el bus del metrónomo (los clics ya programados dentro del lookahead
// suenan o se callan al instante al activar/desactivar el metrónomo).
function setMetroOpen(on) {
  if (!ctx || !metroBus || on === metroOpen) return
  metroOpen = on
  try { metroBus.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.006) } catch (e) { metroBus.gain.value = on ? 1 : 0 }
}

// Clic sintetizado: acento (pulso 1) más agudo y fuerte; normal más suave y corto.
// Devuelve una voz con stop(at) para poder cancelar clics ya programados.
function playClick(t0, accent) {
  if (!ctx) return null
  const dest = metroBus || master
  const freq = accent ? 1660 : 1100
  const peak = accent ? 0.62 : 0.42
  const dur = accent ? 0.085 : 0.062
  const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(freq, t0)
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.linearRampToValueAtTime(peak, t0 + 0.002)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + dur + 0.04)
  const o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.setValueAtTime(freq * 2.0, t0)
  const g2 = ctx.createGain()
  g2.gain.setValueAtTime(0.0001, t0)
  g2.gain.linearRampToValueAtTime(peak * 0.2, t0 + 0.002)
  g2.gain.exponentialRampToValueAtTime(0.0001, t0 + dur * 0.55)
  o2.connect(g2); g2.connect(dest); o2.start(t0); o2.stop(t0 + dur + 0.04)
  const ns = ctx.createBufferSource(); ns.buffer = noiseBuf
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3600
  const ng = ctx.createGain()
  ng.gain.setValueAtTime(peak * 0.4, t0)
  ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.016)
  ns.connect(hp); hp.connect(ng); ng.connect(dest); ns.start(t0); ns.stop(t0 + 0.035)
  totalClicks++
  const voice = {
    stop: (at) => {
      try {
        g.gain.cancelScheduledValues(at); g.gain.setTargetAtTime(0.0001, at, 0.006)
        g2.gain.cancelScheduledValues(at); g2.gain.setTargetAtTime(0.0001, at, 0.006)
        ng.gain.cancelScheduledValues(at); ng.gain.setTargetAtTime(0.0001, at, 0.006)
        o.stop(at + 0.03); o2.stop(at + 0.03); ns.stop(at + 0.03)
      } catch (e) {}
    },
  }
  voices.add(voice)
  setTimeout(() => voices.delete(voice), Math.max(0, (t0 + dur - ctx.currentTime) * 1000) + 300)
  return voice
}

// Metrónomo libre (transporte detenido o en pausa): programa clics con lookahead sobre
// AudioContext.currentTime al BPM efectivo. Se reinicia la fase si cambia tempo, compás
// o velocidad (en sincronía con metro_t0 de Wasm).
function tickFreeMetronome(effBpm, speed, beatCount) {
  const bpm = Math.max(20, Math.min(400, Math.round(effBpm || 120)))
  const cnt = Math.max(1, Math.min(16, Math.round(beatCount || 4)))
  const now = ctx.currentTime
  const changed = !freeMetro.active || freeMetro.bpm !== bpm || freeMetro.count !== cnt || freeMetro.speed !== speed
  if (changed) {
    if (freeMetro.active) {
      for (const v of freeMetro.pending) { if (v) v.stop(now) }
    }
    freeMetro.pending = []
    freeMetro.active = true
    freeMetro.bpm = bpm; freeMetro.count = cnt; freeMetro.speed = speed
    freeMetro.beat = 0
    freeMetro.nextTime = now + 0.035
  }
  if (freeMetro.nextTime < now - 0.2) freeMetro.nextTime = now + 0.035
  let guard = 0
  while (freeMetro.nextTime < now + 0.14 && guard < 8) {
    const v = playClick(freeMetro.nextTime, freeMetro.beat === 0)
    freeMetro.pending.push(v)
    freeClickTotal++
    freeMetro.beat = (freeMetro.beat + 1) % freeMetro.count
    freeMetro.nextTime += 60 / freeMetro.bpm
    guard++
  }
  if (freeMetro.pending.length > 12) freeMetro.pending = freeMetro.pending.slice(-6)
}

function tick(ui) {
  const __t0 = performance.now()
  const nowPerf = performance.now()
  let dt = lastPerf ? nowPerf - lastPerf : 0
  lastPerf = nowPerf
  if (dt < 0) dt = 0
  if (dt > 5000) dt = 5000
  let wasmPos = 0
  let state = 0
  let speed = 1
  let metroOn = false
  let effBpm = 120
  let beatCount = 4
  let loopStartMs = 0
  let loopEndMs = 0
  let countinMs = 0
  let countinBeatMs = 0
  try {
    ui.audioTick(dt)
    const st = ui.audioState()
    wasmPos = st[0]
    lastWasmPos = wasmPos
    state = st[1]
    speed = st[2] || 1
    metroOn = !!st[3]
    effBpm = st[4] || 120
    beatCount = st[5] || 4
    loopStartMs = Number(st[7]) || 0
    loopEndMs = Number(st[8]) || 0
    countinMs = Number(st[9]) || 0
    countinBeatMs = Number(st[10]) || 0
  } catch (e) { return }
  const inLoopCountin = state === 1 && countinMs > 0.001 && countinBeatMs > 0.001
  if (state !== 1 && loopCountin.active) { loopCountin.active = false; loopCountin.digit = 0 }
  setMetroOpen(metroOn || countingIn || inLoopCountin || loopCountin.active)
  if (state !== 1) {
    if (prevState === 1) { silenceAll(); lastPitch = new Map() }
    prevState = state
    lastPos = wasmPos
    setCountinUI(0, 0, 0)
    if (ctx && metroOn) {
      if (ctx.state === 'suspended') { ctx.resume().catch(() => {}) }
      tickFreeMetronome(effBpm, speed, beatCount)
    } else {
      freeMetro.active = false
      freeMetro.pending = []
    }
    return
  }
  if (freeMetro.active && ctx) {
    // Al arrancar la canción se cancelan los clics libres ya programados para no solaparlos
    // con la rejilla de la canción (que arranca en el pulso actual).
    const tStop = ctx.currentTime
    for (const v of freeMetro.pending) { if (v) v.stop(tStop) }
  }
  freeMetro.active = false
  freeMetro.pending = []
  if (inLoopCountin) {
    // Cuenta atrás 3-2-1 del loop: la posición está congelada en el inicio; no se programan notas.
    if (!loopCountin.active) {
      loopCountin.active = true
      loopCountin.digit = 0
      silenceAll(); lastPitch = new Map()
      idx = lowerBound(wasmPos - 20)
      lastScheduledStart = -1
      lastClickStart = -1
      clickIdx = lowerBoundClicks(wasmPos - 20)
    }
    const digit = Math.max(1, Math.min(3, Math.ceil(countinMs / countinBeatMs - 0.001)))
    if (ctx) {
      if (ctx.state === 'suspended') { ctx.resume().catch(() => {}) }
      if (digit !== loopCountin.digit) { playClick(ctx.currentTime + 0.015, digit === 3); loopCountin.digit = digit }
      anchorSong = wasmPos
      anchorCtx = ctx.currentTime
      anchorSpeed = speed
    } else {
      loopCountin.digit = digit
    }
    prevState = 1
    lastPos = wasmPos
    lastWasmPos = wasmPos
    setCountinUI(digit, loopStartMs, loopEndMs)
    const __dtCi = performance.now() - __t0
    tickPerf.last = __dtCi; tickPerf.max = Math.max(tickPerf.max, __dtCi); tickPerf.sum += __dtCi; tickPerf.n++
    return
  }
  if (loopCountin.active) {
    // Termina la cuenta: el siguiente tick reancla el scheduler y programa notas desde el inicio.
    loopCountin.active = false
    loopCountin.digit = 0
    prevState = 0
    setCountinUI(0, 0, 0)
  }
  if (!ctx) return
  if (ctx.state === 'suspended') { ctx.resume().catch(() => {}) }
  const nowCtx = ctx.currentTime
  const expected = prevState === 1 ? anchorSong + (nowCtx - anchorCtx) * 1000 * anchorSpeed : wasmPos
  const jumpedBack = prevState === 1 && wasmPos < lastPos - 60
  const drift = prevState === 1 ? Math.abs(wasmPos - expected) : 0
  let resetIdx = false
  if (prevState !== 1 || speed !== anchorSpeed || jumpedBack || drift > 140) {
    const hardReset = prevState !== 1 || jumpedBack || speed !== anchorSpeed
    // Solo se silencia en pausa/seek/loop/cambio de velocidad; una deriva leve se reancla
    // sin cortar las voces que ya están sonando.
    if (hardReset) { silenceAll(); lastPitch = new Map() }
    anchorSong = wasmPos
    anchorCtx = nowCtx
    anchorSpeed = speed
    if (hardReset || wasmPos < bufStartMs + 200 || wasmPos > bufEndMs - 500) reloadWindow(ui, wasmPos)
    resetIdx = true
  }
  prevState = 1
  lastPos = wasmPos
  const songPos = anchorSong + (nowCtx - anchorCtx) * 1000 * anchorSpeed
  if (resetIdx) {
    lastScheduledStart = -1
    idx = lowerBound(songPos - 20)
    lastClickStart = -1
    clickIdx = lowerBoundClicks(songPos - 20)
  }
  // Doble buffer: mantener siempre al menos PREFETCH_MS por delante (precarga desde Wasm).
  let guard = 0
  while (bufEndMs - songPos < PREFETCH_MS && guard < 3) {
    if (!extendWindow(ui)) break
    guard++
  }
  // Poda de eventos antiguos (canciones largas).
  if (songPos - bufStartMs > 14000) pruneEvents(songPos - 4000)
  const horizon = songPos + LOOKAHEAD_MS
  while (idx < events.length && events[idx].start < horizon) {
    const ev = events[idx++]
    if (ev.start > lastScheduledStart) lastScheduledStart = ev.start
    if (ev.start < songPos - 220) continue
    const when = nowCtx + Math.max(0, (ev.start - songPos) / 1000 / anchorSpeed)
    const dur = Math.max(0.07, (ev.end - ev.start) / 1000 / anchorSpeed)
    const meta = trackMeta.get(ev.track) || { program: 29, percussion: false }
    if (ev.perc || meta.percussion) playDrum(ev.lane, ev.vel, when, ev.track)
    else scheduleMelodic(ev, when, dur, meta.program)
  }
  // Metrónomo sincronizado: los clics salen de la rejilla del plan (M) y del mismo ancla
  // que las notas. Se programan siempre; el bus decide si suenan (ON/OFF sin latencia).
  const clickHorizon = songPos + LOOKAHEAD_MS
  while (clickIdx < clicks.length && clicks[clickIdx].start < clickHorizon) {
    const ck = clicks[clickIdx++]
    if (ck.start > lastClickStart) lastClickStart = ck.start
    if (ck.start < songPos - 60) continue
    const when = nowCtx + Math.max(0, (ck.start - songPos) / 1000 / anchorSpeed)
    playClick(when, ck.beat === 0)
  }
  const __dtTick = performance.now() - __t0
  tickPerf.last = __dtTick
  tickPerf.max = Math.max(tickPerf.max, __dtTick)
  tickPerf.sum += __dtTick; tickPerf.n++
}
const tickPerf = { last: 0, max: 0, sum: 0, n: 0 }

// Posición suave de la canción (ms) para animaciones desacopladas del render MVU:
// mientras reproduce usa el mismo ancla de AudioContext que el scheduler; en pausa/detenido usa
// la última posición conocida de Wasm. No modifica nada.
function smoothPosition() {
  if (loopCountin.active) return lastWasmPos
  if (prevState === 1 && ctx && ctx.state === 'running') {
    return anchorSong + (ctx.currentTime - anchorCtx) * 1000 * anchorSpeed
  }
  return lastWasmPos
}

// Cuenta de un compás (clics sintetizados por el bus del metrónomo) y luego ejecuta `done`.
// No modifica el transporte ni el estado ON/OFF del metrónomo; devuelve la duración en ms.
function countIn(beats, bpm, done) {
  if (!ctx) ensureCtx()
  const n = Math.max(1, Math.min(8, Math.round(Number(beats) || 4)))
  const bpmR = Math.max(30, Math.min(300, Math.round(Number(bpm) || 120)))
  if (!ctx) { if (done) done(); return 0 }
  if (ctx.state === 'suspended') { ctx.resume().catch(() => {}) }
  const wasOpen = metroOpen
  countingIn = true
  setMetroOpen(true)
  const t0 = ctx.currentTime + 0.12
  const beatSec = 60 / bpmR
  for (let k = 0; k < n; k++) playClick(t0 + k * beatSec, k === 0)
  const durMs = (0.12 + n * beatSec - 0.06) * 1000
  setTimeout(() => {
    countingIn = false
    setMetroOpen(wasOpen)
    if (typeof done === 'function') { try { done() } catch (e) {} }
  }, Math.max(60, durMs))
  return Math.round(durMs)
}

export function initAudio(ui) {
  reloadWindow(ui, 0)
  console.log('GuitarBook audio: ' + events.length + ' eventos en ventana inicial, ' + trackMeta.size + ' pistas')
  const unlock = () => { ensureCtx() }
  window.addEventListener('pointerdown', unlock, { passive: true })
  window.addEventListener('keydown', unlock)
  lastPerf = performance.now()
  setInterval(() => tick(ui), TICK_MS)
  try { const saved = window.localStorage.getItem('gb:bank'); if (saved && SOUND_BANKS[saved]) bankId = saved } catch (e) {}
  setBankStatus('♪ ' + SOUND_BANKS[bankId].short + ' (se carga al reproducir)')
  window.__gbAudio = {
    selectBank,
    currentBank: () => bankId,
    banks: SOUND_BANKS,
    perf: () => ({ tickLast: +tickPerf.last.toFixed(2), tickMax: +tickPerf.max.toFixed(2), tickAvg: +(tickPerf.sum / Math.max(1, tickPerf.n)).toFixed(2), tickN: tickPerf.n, voices: voices.size }),
    level: audioLevel,
    smooth: () => ({ pos: smoothPosition(), playing: prevState === 1, speed: anchorSpeed, state: prevState }),
    tracks: tracksInfo,
    setTrackVolume,
    setTrackMute,
    setTrackDuck,
    clearTrackDuck,
    resetTracks,
    countIn,
    probeNote,
    inspect: bankInspect,
    ctxState: () => ctx ? { state: ctx.state, time: ctx.currentTime, sr: ctx.sampleRate, master: master ? master.gain.value : null } : null,
    debug: () => ({
      bankId, loaded: !!bank, name: bank ? bank.name : null, sf3: bank ? bank.sf3 : null,
      presets: bank ? bank.presetCount : 0, decoded: bank ? bank.decoded : 0, cache: bank ? bank.cache.size : 0,
    }),
    metronome: () => ({
      open: metroOpen, freeActive: freeMetro.active, bpm: freeMetro.bpm, beat: freeMetro.beat,
      beatCount: freeMetro.count, scheduledClicks: totalClicks, freeClicks: freeClickTotal,
      gridClicks: clicks.length, gridIdx: clickIdx, bus: metroBus ? metroBus.gain.value : 0,
    }),
  }
}
