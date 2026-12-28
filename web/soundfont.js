'use strict'
// Lector SoundFont 2 / SF3 (.sf2 / .sf3) y sampler ligero sobre WebAudio.
// - SF2: muestras PCM 16-bit (se decodifican de forma perezosa a AudioBuffer).
// - SF3: muestras Ogg Vorbis (se decodifican con decodeAudioData de forma asíncrona).
// - Presets melódicos (banco 0) y kit de percusión (banco 128, preset 0).
// - Soporta .sf2.gz / .sf3.gz (DecompressionStream, sin pérdida).
// Sin dependencias externas.

// Claves GM de percusión por carril de GuitarBook: bombo, caja, hi-hat cerrado, abierto, tom, plato.
export const GM_DRUM_KEYS = [36, 38, 42, 46, 45, 49]

const DEFAULTS = {
  keyLo: 0, keyHi: 127, velLo: 0, velHi: 127,
  coarseTune: 0, fineTune: 0, sampleModes: 0, rootKey: -1,
  attack: -12000, hold: -12000, decay: -12000, sustain: 0, release: -12000, delay: -12000,
  attenuation: 0, pan: 0, instrument: -1, sampleID: -1,
}

function tag(dv, o) {
  return String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3))
}

function collectChunks(dv, start, end, out) {
  let p = start
  while (p + 8 <= end) {
    const id = tag(dv, p)
    const size = dv.getUint32(p + 4, true)
    const body = p + 8
    if (id === 'LIST') {
      collectChunks(dv, body + 4, Math.min(end, body + size), out)
    } else if (!(id in out)) {
      out[id] = { off: body, size }
    }
    p = body + size + (size & 1)
  }
}

function applyGen(zone, op, raw, u) {
  switch (op) {
    case 43: zone.keyLo = raw & 255; zone.keyHi = (raw >> 8) & 255; break
    case 44: zone.velLo = raw & 255; zone.velHi = (raw >> 8) & 255; break
    case 41: zone.instrument = u; break
    case 53: zone.sampleID = u; break
    case 54: zone.sampleModes = u; break
    case 58: zone.rootKey = u; break
    case 51: zone.coarseTune = raw; break
    case 52: zone.fineTune = raw; break
    case 48: zone.attenuation = raw; break
    case 17: zone.pan = raw; break
    case 33: zone.delay = raw; break
    case 34: zone.attack = raw; break
    case 35: zone.hold = raw; break
    case 36: zone.decay = raw; break
    case 37: zone.sustain = raw; break
    case 38: zone.release = raw; break
    default: break
  }
}

function parseSoundFont(buf) {
  const dv = new DataView(buf)
  if (buf.byteLength < 12 || tag(dv, 0) !== 'RIFF' || tag(dv, 8) !== 'sfbk') throw new Error('No es un SoundFont (RIFF sfbk)')
  const chunks = {}
  collectChunks(dv, 12, buf.byteLength, chunks)
  for (const need of ['phdr', 'pbag', 'pgen', 'inst', 'ibag', 'igen', 'shdr', 'smpl']) {
    if (!(need in chunks)) throw new Error('SoundFont sin chunk ' + need)
  }
  let name = 'SoundFont'
  if ('INAM' in chunks) {
    const c = chunks.INAM
    let s = ''
    for (let i = 0; i < c.size && i < 80; i++) { const ch = dv.getUint8(c.off + i); if (!ch) break; s += String.fromCharCode(ch) }
    if (s) name = s
  }
  let sf3 = false
  if ('ifil' in chunks) {
    const major = dv.getUint16(chunks.ifil.off, true)
    sf3 = major >= 3
  }
  const mk = (id, stride) => ({ off: chunks[id].off, count: Math.floor(chunks[id].size / stride) })
  const phdr = mk('phdr', 38), pbag = mk('pbag', 4), pgen = mk('pgen', 4), inst = mk('inst', 22)
  const ibag = mk('ibag', 4), igen = mk('igen', 4), shdr = mk('shdr', 46)
  const u16 = (a, stride, idx, rel) => dv.getUint16(a.off + idx * stride + rel, true)
  const i16 = (a, stride, idx, rel) => dv.getInt16(a.off + idx * stride + rel, true)
  const u32 = (a, stride, idx, rel) => dv.getUint32(a.off + idx * stride + rel, true)
  const u8 = (a, stride, idx, rel) => dv.getUint8(a.off + idx * stride + rel)
  const i8 = (a, stride, idx, rel) => dv.getInt8(a.off + idx * stride + rel)

  function readZoneGens(bags, bIdx) {
    return [u16(bags, 4, bIdx, 0), u16(bags, 4, bIdx + 1, 0)]
  }

  // Presets (excluye el registro terminal)
  const presetCount = phdr.count - 1
  const presets = new Map()
  for (let p = 0; p < presetCount; p++) {
    const program = u16(phdr, 38, p, 20)
    const bank = u16(phdr, 38, p, 22)
    const bag0 = u16(phdr, 38, p, 24)
    const bag1 = u16(phdr, 38, p + 1, 24)
    const zones = []
    for (let b = bag0; b < bag1; b++) {
      const zone = Object.assign({}, DEFAULTS)
      const [g0, g1] = readZoneGens(pbag, b)
      for (let g = g0; g < g1; g++) {
        applyGen(zone, u16(pgen, 4, g, 0), i16(pgen, 4, g, 2), u16(pgen, 4, g, 2))
      }
      zones.push(zone)
    }
    const key = bank + ':' + program
    if (!presets.has(key)) presets.set(key, { bank, program, zones })
  }

  // Instrumentos
  const instCount = inst.count - 1
  const instruments = []
  for (let i = 0; i < instCount; i++) {
    const bag0 = u16(inst, 22, i, 20)
    const bag1 = u16(inst, 22, i + 1, 20)
    const zones = []
    let globalZone = null
    for (let b = bag0; b < bag1; b++) {
      const zone = Object.assign({}, DEFAULTS)
      const [g0, g1] = readZoneGens(ibag, b)
      for (let g = g0; g < g1; g++) {
        applyGen(zone, u16(igen, 4, g, 0), i16(igen, 4, g, 2), u16(igen, 4, g, 2))
      }
      if (zone.sampleID < 0) {
        if (!globalZone) globalZone = zone
      } else zones.push(zone)
    }
    if (globalZone) {
      for (const z of zones) {
        const localHasKey = z.keyLo !== 0 || z.keyHi !== 127
        const localHasVel = z.velLo !== 0 || z.velHi !== 127
        const merged = Object.assign({}, globalZone)
        for (const k of Object.keys(DEFAULTS)) {
          if (k === 'keyLo' || k === 'keyHi' || k === 'velLo' || k === 'velHi' || k === 'sampleID') continue
          const zDef = z[k] === DEFAULTS[k]
          const gDef = globalZone[k] === DEFAULTS[k]
          if (!zDef) merged[k] = z[k]
          else if (!gDef) merged[k] = globalZone[k]
          else merged[k] = z[k]
        }
        merged.keyLo = localHasKey ? z.keyLo : globalZone.keyLo
        merged.keyHi = localHasKey ? z.keyHi : globalZone.keyHi
        merged.velLo = localHasVel ? z.velLo : globalZone.velLo
        merged.velHi = localHasVel ? z.velHi : globalZone.velHi
        merged.sampleID = z.sampleID
        Object.assign(z, merged)
      }
    }
    instruments.push(zones)
  }

  // Muestras
  const sampleCount = shdr.count - 1
  const samples = []
  for (let s = 0; s < sampleCount; s++) {
    samples.push({
      start: u32(shdr, 46, s, 20), end: u32(shdr, 46, s, 24),
      loopStart: u32(shdr, 46, s, 28), loopEnd: u32(shdr, 46, s, 32),
      rate: u32(shdr, 46, s, 36),
      pitch: u8(shdr, 46, s, 40), correction: i8(shdr, 46, s, 41),
    })
  }

  function findZone(zones, key, vel, withInstrument) {
    let best = null, bestScore = 1e9
    for (const z of zones) {
      if (withInstrument && z.instrument < 0) continue
      if (!withInstrument && z.sampleID < 0) continue
      if (key < z.keyLo || key > z.keyHi || vel < z.velLo || vel > z.velHi) continue
      const score = (z.keyHi - z.keyLo) * 2 + (z.velHi - z.velLo)
      if (score < bestScore) { best = z; bestScore = score }
    }
    return best
  }

  return { name, sf3, dv, smplOff: chunks.smpl.off, smplLen: chunks.smpl.size, presets, instruments, samples, findZone }
}

async function gunzipBuffer(buf) {
  if (typeof DecompressionStream === 'undefined') throw new Error('DecompressionStream no disponible')
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))
  return await new Response(stream).arrayBuffer()
}

/// Descarga un SoundFont (.sf2/.sf3 o .gz) y devuelve el ArrayBuffer descomprimido.
export async function fetchSoundFont(url) {
  const tryUrls = [url]
  if (url.endsWith('.gz')) tryUrls.push(url.slice(0, -3))
  let lastErr = null
  for (const u of tryUrls) {
    try {
      const res = await fetch(u)
      if (!res.ok) { lastErr = new Error(u + ': HTTP ' + res.status); continue }
      let buf = await res.arrayBuffer()
      const head = new Uint8Array(buf, 0, Math.min(4, buf.byteLength))
      if (head.length >= 2 && head[0] === 0x1f && head[1] === 0x8b) buf = await gunzipBuffer(buf)
      return buf
    } catch (e) { lastErr = e }
  }
  throw lastErr || new Error('No se pudo cargar el SoundFont')
}

function isAudioBuffer(x) {
  return typeof AudioBuffer !== 'undefined' && x instanceof AudioBuffer
}

/// Banco de sonido listo para reproducir con un AudioContext.
export class SoundBank {
  constructor(ctx, buf) {
    this.ctx = ctx
    this.sf = parseSoundFont(buf)
    this.name = this.sf.name
    this.sf3 = this.sf.sf3
    this.presetCount = this.sf.presets.size
    this.cache = new Map() // sampleID -> AudioBuffer | Promise<AudioBuffer|null> | null
    this.decoded = 0
  }

  // SF2: PCM 16-bit little-endian síncrono
  decodePcm(s) {
    const sf = this.sf
    const bytesStart = Math.floor(s.start * 2)
    const bytesEnd = Math.min(Math.floor(s.end * 2), sf.smplLen)
    const n = Math.max(0, bytesEnd - bytesStart)
    if (n < 2 || s.rate < 4000 || s.rate > 192000) return null
    try {
      const frames = Math.floor(n / 2)
      const ab = this.ctx.createBuffer(1, frames, s.rate)
      const ch = ab.getChannelData(0)
      const base = sf.smplOff + bytesStart
      const dv = sf.dv
      const byteOff = dv.byteOffset + base
      if ((byteOff & 1) === 0 && byteOff + frames * 2 <= dv.buffer.byteLength) {
        const src = new Int16Array(dv.buffer, byteOff, frames)
        for (let i = 0; i < frames; i++) ch[i] = src[i] * 0.000030517578125
      } else {
        for (let i = 0; i < frames; i++) ch[i] = dv.getInt16(base + i * 2, true) / 32768
      }
      return ab
    } catch (e) { return null }
  }

  loopParams(z, s, ab) {
    if ((z.sampleModes === 1 || z.sampleModes === 3) && s.loopEnd > s.loopStart && s.rate > 0) {
      let ls, le
      if (this.sf3) { ls = s.loopStart / s.rate; le = s.loopEnd / s.rate }
      else { ls = (s.loopStart - s.start) / s.rate; le = (s.loopEnd - s.start) / s.rate }
      if (le > ls + 0.002 && ls >= 0 && ls < ab.duration) {
        return { ls, le: Math.min(le, ab.duration) }
      }
    }
    return null
  }

  startVoice(opts, z, s, ab) {
    const ctx = this.ctx
    const src = ctx.createBufferSource()
    src.buffer = ab
    const rootKey = z.rootKey >= 0 ? z.rootKey : (s.pitch === 255 ? 60 : s.pitch)
    const cents = (opts.midi - rootKey) * 100 + z.coarseTune * 100 + z.fineTune - s.correction
    const rate = Math.pow(2, cents / 1200)
    if (rate < 0.02 || rate > 32) return false
    // Flags del protocolo de audio (mismos bits que guitarbook.core.Modifiers.to_bits)
    const flags = opts.flags || 0
    const F_HAMMER = 1, F_PULL = 2, F_PALM = 32, F_GHOST = 64, F_ACCENT = 128
    const F_VIBRATO = 256, F_TAP = 1024, F_STACCATO = 8192, F_LETRING = 16384, F_DEAD = 32768
    const legato = (flags & (F_HAMMER | F_PULL | F_TAP)) !== 0
    const loop = this.loopParams(z, s, ab)
    if (loop) { src.loop = true; src.loopStart = loop.ls; src.loopEnd = loop.le }
    const gain = ctx.createGain()
    const vel = Math.max(1, Math.min(127, opts.velocity || 100)) / 127
    const drum = !!opts.drum
    const att = Math.pow(10, -Math.abs(z.attenuation) / 200)
    const boost = opts.boost || 1
    // Capa AUDIBLE: compuerta de duración y dinámica según la técnica
    let dur = Math.max(0.03, opts.duration || 0.3)
    let peakScale = 1.0
    if (flags & F_PALM) { dur = Math.min(dur, 0.13); peakScale *= 0.78 }
    if (flags & F_STACCATO) dur *= 0.4
    if (flags & F_LETRING) dur *= 1.5
    if (flags & F_ACCENT) peakScale *= 1.25
    if (flags & F_GHOST) peakScale *= 0.55
    if (flags & F_DEAD) { peakScale *= 0.4; dur = Math.min(dur, 0.06) }
    let peak = Math.max(0.0004, vel * vel * 0.75 * att * (drum ? 0.85 : 0.72) * boost * peakScale)
    const tc = (v) => Math.pow(2, Math.max(-12000, Math.min(8000, v)) / 1200)
    const dly = Math.min(8, tc(z.delay))
    let atk = Math.min(4, tc(z.attack))
    if (legato) { atk *= 0.3; peak *= 0.92 } // ataque ligado (hammer/pull/tap/slide)
    const hld = Math.min(4, tc(z.hold))
    const dec = Math.min(8, tc(z.decay))
    const rel = Math.min(6, Math.max(0.01, tc(z.release)))
    const sust = Math.pow(10, -Math.max(0, Math.min(1440, z.sustain)) / 200)
    const t0 = opts.when
    const tA0 = t0 + dly
    const tA1 = tA0 + Math.max(0.0015, atk)
    const tD = tA1 + hld
    const relStart = Math.max(t0 + dur, tA0 + 0.02)
    const relAt = Math.max(relStart, tA1 + 0.002)
    const stopAt = relAt + rel * 1.8 + 0.08

    // ——— Técnicas de altura: bend, slide de entrada/salida ———
    const bendCents = opts.bendCents || 0
    const bendRelease = !!opts.bendRelease
    let rateSet = false
    if (bendCents > 0 && !drum) {
      const bendTime = Math.min(0.22, Math.max(0.07, dur * 0.5))
      const bendRate = rate * Math.pow(2, bendCents / 1200)
      src.playbackRate.setValueAtTime(rate, t0)
      src.playbackRate.linearRampToValueAtTime(bendRate, t0 + bendTime)
      if (bendRelease) {
        const backStart = Math.max(t0 + bendTime + 0.04, t0 + dur * 0.6)
        const backDur = Math.min(0.2, Math.max(0.05, dur * 0.3))
        src.playbackRate.setValueAtTime(bendRate, backStart)
        src.playbackRate.linearRampToValueAtTime(rate, backStart + backDur)
      }
      rateSet = true
    } else if (!drum && (opts.slideFromMidi !== null && opts.slideFromMidi !== undefined)) {
      const diff = (opts.slideFromMidi - opts.midi) * 100
      if (diff !== 0 && Math.abs(diff) <= 1200) {
        const fromRate = rate * Math.pow(2, diff / 1200)
        src.playbackRate.setValueAtTime(fromRate, t0)
        src.playbackRate.linearRampToValueAtTime(rate, t0 + Math.min(0.1, Math.max(0.04, dur * 0.4)))
        rateSet = true
      }
    } else if (!drum && opts.slideIn) {
      const fromRate = rate * Math.pow(2, (opts.slideIn * 100) / 1200)
      src.playbackRate.setValueAtTime(fromRate, t0)
      src.playbackRate.linearRampToValueAtTime(rate, t0 + 0.08)
      rateSet = true
    }
    if (!drum && opts.slideOut) {
      const outStart = Math.max(t0 + 0.05, t0 + dur * 0.7)
      const outRate = rate * Math.pow(2, (opts.slideOut * 100) / 1200)
      if (!rateSet) src.playbackRate.setValueAtTime(rate, t0)
      src.playbackRate.setValueAtTime(rate, outStart)
      src.playbackRate.linearRampToValueAtTime(outRate, outStart + Math.min(0.12, Math.max(0.04, dur * 0.3)))
      rateSet = true
    }
    if (!rateSet) src.playbackRate.value = rate

    // ——— Vibrato: LFO (5.5 Hz, ±28 cents) modulando detune ———
    let lfo = null
    if ((flags & F_VIBRATO) && !drum) {
      try {
        lfo = ctx.createOscillator()
        lfo.type = 'sine'
        lfo.frequency.value = 5.5
        const lfoGain = ctx.createGain()
        lfoGain.gain.value = 28
        lfo.connect(lfoGain)
        lfoGain.connect(src.detune)
        lfo.start(t0)
        lfo.stop(stopAt)
      } catch (e) { lfo = null }
    }

    gain.gain.setValueAtTime(0.0001, t0)
    if (dly > 0.002) gain.gain.setValueAtTime(0.0001, tA0)
    gain.gain.linearRampToValueAtTime(peak, tA1)
    if (sust < 0.999 && tD < relAt) {
      if (hld > 0.005) gain.gain.setValueAtTime(peak, tD)
      gain.gain.setTargetAtTime(Math.max(0.0002, peak * sust), tD, Math.max(0.02, dec / 3))
    }
    gain.gain.setTargetAtTime(0.0001, relAt, Math.max(0.008, rel / 4))
    let outNode = gain
    try {
      if (typeof ctx.createStereoPanner === 'function' && z.pan !== 0) {
        const pan = ctx.createStereoPanner()
        pan.pan.value = Math.max(-1, Math.min(1, z.pan / 500))
        gain.connect(pan)
        outNode = pan
      }
    } catch (e) {}
    outNode.connect(opts.dest)
    src.connect(gain)
    src.start(t0)
    src.stop(stopAt)
    const voice = {
      stop: (at) => {
        try {
          gain.gain.cancelScheduledValues(at)
          gain.gain.setTargetAtTime(0.0001, at, 0.012)
          src.stop(at + 0.07)
          if (lfo) { try { lfo.stop(at + 0.07) } catch (e) {} }
        } catch (e) {}
      },
    }
    if (opts.voices) {
      opts.voices.add(voice)
      const delayMs = Math.max(0, (stopAt - ctx.currentTime) * 1000) + 250
      setTimeout(() => { if (opts.voices) opts.voices.delete(voice) }, delayMs)
    }
    return true
  }
  whenDecoded(p, opts, z, s) {
    p.then((ab) => {
      if (!ab) return
      const o = Object.assign({}, opts)
      o.when = Math.max(opts.when || 0, this.ctx.currentTime + 0.02)
      this.startVoice(o, z, s, ab)
    })
  }

  /// Reproduce una nota. opts: { program=0, drum=false, midi, velocity=100, when, duration, dest, voices }
  noteOn(opts) {
    const sf = this.sf
    const drum = !!opts.drum
    const program = opts.program | 0
    const preset = sf.presets.get(drum ? '128:0' : ('0:' + program)) || sf.presets.get('0:' + program)
    if (!preset) return false
    const pZone = sf.findZone(preset.zones, opts.midi, opts.velocity, true)
    if (!pZone || pZone.instrument >= sf.instruments.length) return false
    const zones = sf.instruments[pZone.instrument]
    if (!zones || !zones.length) return false
    const z = sf.findZone(zones, opts.midi, opts.velocity, false)
    if (!z) return false
    const s = sf.samples[z.sampleID]
    if (!s) return false
    const cached = this.cache.get(z.sampleID)
    if (isAudioBuffer(cached)) { return this.startVoice(opts, z, s, cached) }
    if (cached === null) return false
    if (cached && typeof cached.then === 'function') { this.whenDecoded(cached, opts, z, s); return true }
    if (!this.sf3) {
      const ab = this.decodePcm(s)
      this.cache.set(z.sampleID, ab)
      if (ab) { this.decoded++; return this.startVoice(opts, z, s, ab) }
      return false
    }
    // SF3: muestra Ogg Vorbis -> decodeAudioData asíncrono
    let slice
    try {
      const start = sf.smplOff + s.start
      const len = Math.max(0, Math.min(s.end, sf.smplLen) - s.start)
      slice = sf.dv.buffer.slice(sf.dv.byteOffset + start, sf.dv.byteOffset + start + len)
    } catch (e) { this.cache.set(z.sampleID, null); return false }
    const p = this.ctx.decodeAudioData(slice).then((ab) => {
      this.cache.set(z.sampleID, ab); this.decoded++; return ab
    }).catch((err) => {
      console.warn('GuitarBook SF3: muestra no decodificada', err)
      this.cache.set(z.sampleID, null); return null
    })
    this.cache.set(z.sampleID, p)
    this.whenDecoded(p, opts, z, s)
    return true
  }

  // ——— Precarga de muestras (chunks) usadas por una canción ———
  /// Decodifica en segundo plano las muestras de los presets indicados (y del kit de percusión).
  /// SF2: por tandas con setTimeout para no bloquear el hilo; SF3: decodeAudioData con concurrencia 4.
  preloadFor(programs, opts) {
    const sf = this.sf
    const self = this
    const ids = new Set()
    const addPreset = (p) => {
      if (!p) return
      for (const z of p.zones) {
        if (z.instrument < 0 || z.instrument >= sf.instruments.length) continue
        for (const iz of sf.instruments[z.instrument]) {
          if (iz.sampleID >= 0 && iz.sampleID < sf.samples.length) ids.add(iz.sampleID)
        }
      }
    }
    for (const prog of (programs || [])) addPreset(sf.presets.get('0:' + (prog | 0)))
    if (!opts || opts.drums !== false) addPreset(sf.presets.get('128:0'))
    const list = []
    for (const id of ids) {
      const c = this.cache.get(id)
      if (c === undefined) list.push(id)
      else if (c && typeof c.then === 'function') list.push(id) // promesa pendiente: esperar
    }
    const total = list.length
    if (!total) return Promise.resolve(0)
    const onProgress = opts && opts.onProgress
    if (!this.sf3) {
      return new Promise((resolve) => {
        let done = 0
        const step = () => {
          const t0 = performance.now()
          let guard = 0
          while (done < total && guard < 5) {
            const id = list[done++]
            const c = self.cache.get(id)
            if (c === undefined) {
              const s = sf.samples[id]
              const ab = s ? self.decodePcm(s) : null
              self.cache.set(id, ab)
              if (ab) self.decoded++
            }
            guard++
            if (performance.now() - t0 > 4) break
          }
          if (onProgress) onProgress(done, total)
          if (done < total) setTimeout(step, 8)
          else resolve(total)
        }
        setTimeout(step, 0)
      })
    }
    // SF3: Ogg Vorbis asíncrono con concurrencia limitada
    return new Promise((resolve) => {
      let active = 0, next = 0, finished = 0
      const finish = () => { finished++; if (onProgress) onProgress(finished, total); launch(); if (finished >= total) resolve(total) }
      const launch = () => {
        while (active < 2 && next < total) {
          const id = list[next++]
          const cached = self.cache.get(id)
          if (cached && typeof cached.then === 'function') {
            active++
            cached.then(() => { active--; finish() }, () => { active--; finish() })
            continue
          }
          const s = sf.samples[id]
          if (!s) { finish(); continue }
          let slice
          try {
            const start = sf.smplOff + s.start
            const len = Math.max(0, Math.min(s.end, sf.smplLen) - s.start)
            slice = sf.dv.buffer.slice(sf.dv.byteOffset + start, sf.dv.byteOffset + start + len)
          } catch (e) { self.cache.set(id, null); finish(); continue }
          const p = self.ctx.decodeAudioData(slice).then((ab) => {
            self.cache.set(id, ab)
            self.decoded++
            return ab
          }).catch(() => {
            self.cache.set(id, null)
            return null
          })
          self.cache.set(id, p)
          active++
          p.then(() => { active--; finish() })
        }
      }
      launch()
    })
  }
}
