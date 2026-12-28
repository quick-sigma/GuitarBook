'use strict'
// GuitarBook — controlador/motor del mástil (pestaña VER).
// Desacoplado en tres módulos:
//   fretboard-model.js  — datos, enlaces, geometría, perfiles, guía, ventanas, loop, sync (puro)
//   fretboard-render.js — Canvas2D (capa fija cacheada + capa dinámica ligera)
//   fretboard.js (este) — tiempo real, DOM de controles, audio-ducking, loop A–B y rendimiento
//
// Presupuesto de tiempo real: cada frame de animación debe costar ~1 ms o menos para no
// interferir con el scheduler de audio (tick de 20 ms). El bucle usa rAF con tope ~60 fps,
// modo adaptativo ~30 fps si el coste medio sube de 6.5 ms, DPR con presupuesto de píxeles,
// sin lecturas de layout por frame y sondeos Wasm throttled.

import {
  parsePlan, buildLinks, computeGeometry, normalizeSettings, visualPolicy, makeWindows,
  measureAt, loopMarkA, loopMarkB, applyCalibration, nextAutoBpm, sceneActive,
  PROFILES, MODES, GUIDANCE, TRACK_MODES, TRACK_DUCK_FACTORS, DEFAULT_SETTINGS, SETTINGS_KEY,
  AUTO_STEPS, CALIB_MAX, clamp,
} from './fretboard-model.js'
import { paintStatic, drawDynamic, HEADER_RIGHT } from './fretboard-render.js'

const PX_BUDGET = 1500000
const POLL_REV_MS = 160
const POLL_INFO_MS = 140

function loadSettings() {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY)
    return normalizeSettings(raw ? JSON.parse(raw) : null)
  } catch (e) { return normalizeSettings(null) }
}

export function initFretboard(ui) {
  const panel = document.getElementById('gb-fret')
  const bgCanvas = document.getElementById('gb-fret-bg')
  const fgCanvas = document.getElementById('gb-fret-canvas')
  if (!panel || !bgCanvas || !fgCanvas) return null
  const ctx = fgCanvas.getContext('2d')

  // ——— estado ———
  let visible = false, raf = 0, plan = null, links = null, rev = -1, lastKey = '', lastState = -1
  let trackMeta = { name: '', percussion: false }
  let geo = null, cssW = 0, cssH = 0, dpr = 1, frames = 0, lastError = null, previewPos = null
  let bgKey = '', pendingSize = null
  let settings = loadSettings()
  let policy = visualPolicy(settings)
  let lastPollRev = 0, lastPlaying = null, lastPaint = 0, lastSecond = -1, drawEma = 0
  let prevPlayPos = null, loopPass = 0
  let duck = { id: -1, factor: 1 }
  const perf = { draws: 0, sum: 0, max: 0, skipped: 0, slow: 0 }
  const infoCache = { t: 0, effBpm: 120, speed: 1, stateNum: 0, looping: false, loopStart: 0, loopEnd: 0 }
  let reduceQuery = (typeof window.matchMedia === 'function') ? window.matchMedia('(prefers-reduced-motion: reduce)') : null
  let calm = !!(reduceQuery && reduceQuery.matches)
  if (reduceQuery) {
    const onReduce = (e) => { calm = !!e.matches; lastKey = ''; infoCache.t = 0 }
    if (reduceQuery.addEventListener) reduceQuery.addEventListener('change', onReduce)
    else if (reduceQuery.addListener) reduceQuery.addListener(onReduce)
  }

  // ——— DOM de controles (opcional: LAB y tests pueden no tenerlos) ———
  const pop = document.getElementById('gb-fret-opts-pop')
  const gear = document.getElementById('gb-fret-opts')
  const calVal = document.getElementById('fb-cal-v')
  const loopInfo = document.getElementById('fb-loop-info')
  const loopA = () => { const b = document.getElementById('fb-loop-a'); return b }
  const loopB = () => { const b = document.getElementById('fb-loop-b'); return b }

  function saveSettings() {
    try { window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)) } catch (e) {}
  }

  function syncPolicy(force) {
    policy = visualPolicy(settings)
    const k = policy.legend ? '1' : '0'
    if (force || k !== bgKeyLegend) { bgKeyLegend = k; bgKey = '' }
  }
  let bgKeyLegend = ''

  let controlsSig = ''
  function updateControls(force) {
    const sig = settings.profile + '|' + settings.mode + '|' + settings.guidance + '|' + settings.track + '|' + settings.autoStep + '|' + settings.calibMs + '|' + settings.chords + '|' +
      (infoCache.looping ? 1 : 0) + '|' + infoCache.loopStart + '|' + infoCache.loopEnd + '|' + loopPass
    if (!force && sig === controlsSig) return
    controlsSig = sig
    if (pop) {
      for (const b of pop.querySelectorAll('[data-group]')) {
        const grp = b.getAttribute('data-group'), val = b.getAttribute('data-value')
        const on = (grp === 'autoStep') ? (String(settings[grp]) === val) : (settings[grp] === val)
        b.classList.toggle('active', on)
        b.setAttribute('aria-pressed', on ? 'true' : 'false')
      }
    }
    if (calVal) calVal.textContent = (settings.calibMs > 0 ? '+' : '') + settings.calibMs + ' ms'
    if (loopInfo) {
      if (infoCache.loopEnd > infoCache.loopStart + 50) {
        const a = (infoCache.loopStart / 1000).toFixed(2), b = (infoCache.loopEnd / 1000).toFixed(2)
        loopInfo.textContent = 'A–B ' + a + '–' + b + ' s · ' + (infoCache.looping ? 'ON' : 'OFF') + (loopPass > 0 ? ' · pasada ' + (loopPass + 1) : '')
      } else loopInfo.textContent = ''
    }
    if (loopA()) loopA().classList.toggle('active', infoCache.loopEnd > infoCache.loopStart + 50)
    if (loopB()) loopB().classList.toggle('active', infoCache.loopEnd > infoCache.loopStart + 50)
  }

  function refreshInfo(force) { infoCache.t = 0; if (force && pop) { /* se refresca en el próximo frame */ } }

  function applyAudioDuck() {
    const a = window.__gbAudio
    if (!a || !a.setTrackDuck) return
    const wantId = (visible && settings.mode === 'tocar' && plan && plan.track >= 0) ? plan.track : -1
    const wantFactor = TRACK_DUCK_FACTORS[settings.track] !== undefined ? TRACK_DUCK_FACTORS[settings.track] : 1
    if (duck.id >= 0 && (duck.id !== wantId || duck.factor !== wantFactor)) {
      try { a.setTrackDuck(duck.id, 1) } catch (e) {}
      duck = { id: -1, factor: 1 }
    }
    if (wantId >= 0 && wantFactor < 0.999) {
      try { a.setTrackDuck(wantId, wantFactor) } catch (e) {}
      duck = { id: wantId, factor: wantFactor }
    }
  }

  function onSettingsChanged() {
    syncPolicy(false)
    lastKey = ''
    infoCache.t = 0
    applyAudioDuck()
    updateControls()
    if (visible) scheduleKeyReset()
  }
  function scheduleKeyReset() { lastKey = '' }

  function setSetting(group, value) {
    if (group === 'autoStep') settings.autoStep = AUTO_STEPS.indexOf(Number(value)) >= 0 ? Number(value) : 0
    else if (group === 'calibMs') settings.calibMs = clamp(Math.round(Number(value) / 5) * 5, -CALIB_MAX, CALIB_MAX)
    else if (Object.prototype.hasOwnProperty.call(MODES, group) || group === 'mode') settings = normalizeSettings(Object.assign({}, settings, { mode: value }))
    else if (group === 'profile' || group === 'guidance' || group === 'track' || group === 'chords') settings = normalizeSettings(Object.assign({}, settings, { [group]: value }))
    saveSettings()
    onSettingsChanged()
  }

  if (gear && pop) {
    gear.addEventListener('click', (e) => {
      e.stopPropagation()
      pop.hidden = !pop.hidden
      gear.setAttribute('aria-expanded', pop.hidden ? 'false' : 'true')
      if (!pop.hidden) updateControls(true)
    })
  }
  document.addEventListener('pointerdown', (e) => {
    if (pop && !pop.hidden && !pop.contains(e.target) && e.target !== gear && !(gear && gear.contains(e.target))) {
      pop.hidden = true
      if (gear) gear.setAttribute('aria-expanded', 'false')
    }
  })
  if (pop) {
    pop.addEventListener('click', (e) => {
      const t = e.target
      if (!t || !t.closest) return
      const b = t.closest('[data-group]')
      if (b) { setSetting(b.getAttribute('data-group'), b.getAttribute('data-value')); return }
      const id = t.closest('button') ? t.closest('button').id : ''
      if (id === 'fb-cal-m') setSetting('calibMs', settings.calibMs - 5)
      else if (id === 'fb-cal-p') setSetting('calibMs', settings.calibMs + 5)
      else if (id === 'fb-loop-a') markLoopA()
      else if (id === 'fb-loop-b') markLoopB()
      else if (id === 'fb-loop-x') clearLoop()
      else if (id === 'fb-count') startWithCountIn()
      else if (id === 'fb-reset') { settings = normalizeSettings(null); saveSettings(); onSettingsChanged() }
    })
  }

  // ——— tamaño / capa fija ———
  function applySize(cw, ch) {
    if (!cw || !ch) return false
    const raw = Math.max(1, window.devicePixelRatio || 1)
    const budgetDpr = Math.sqrt(PX_BUDGET / Math.max(1, cw * ch))
    const nd = Math.max(1, Math.round(Math.min(2, raw, budgetDpr) * 100) / 100)
    if (cw === cssW && ch === cssH && nd === dpr && geo) return false
    cssW = cw; cssH = ch; dpr = nd
    fgCanvas.width = Math.round(cw * nd); fgCanvas.height = Math.round(ch * nd)
    bgCanvas.width = fgCanvas.width; bgCanvas.height = fgCanvas.height
    geo = computeGeometry(cw, ch)
    bgKey = ''
    lastKey = ''
    return true
  }

  function readSize() {
    if (panel.hidden) return
    const cw = Math.round(panel.clientWidth || 0), ch = Math.round(panel.clientHeight || 0)
    if (cw > 0 && ch > 0) pendingSize = [cw, ch]
  }
  let ro = null
  if (typeof ResizeObserver === 'function') {
    ro = new ResizeObserver(() => { readSize() })
    ro.observe(panel)
  }
  window.addEventListener('resize', () => { readSize(); if (pop && !pop.hidden) { /* posición fija CSS */ } })

  function ensureStatic() {
    const legend = policy.legend ? '1' : '0'
    const k = cssW + 'x' + cssH + '@' + dpr + '|' + legend
    if (bgKey === k && bgCanvas.width > 1) return
    paintStatic(bgCanvas, geo, dpr, policy.legend)
    bgKey = k
  }

  // ——— datos ———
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
    infoCache.t = 0
    lastSecond = -1
    prevPlayPos = null
    lastKey = ''
    applyAudioDuck()
  }

  function getInfo(sm, nowMs) {
    const playingChanged = lastPlaying !== sm.playing
    if (playingChanged || nowMs - infoCache.t > POLL_INFO_MS || !infoCache.t) {
      lastPlaying = sm.playing
      let st = null
      try { st = (ui && ui.audioState) ? ui.audioState() : null } catch (e) { st = null }
      infoCache.t = nowMs
      if (st) {
        infoCache.stateNum = st[1] | 0
        infoCache.speed = (typeof st[2] === 'number' && st[2] > 0.05) ? st[2] : 1
        infoCache.effBpm = Math.round(Number(st[4]) || 120)
        infoCache.looping = !!st[6]
        infoCache.loopStart = Number(st[7]) || 0
        infoCache.loopEnd = Number(st[8]) || 0
      } else {
        infoCache.stateNum = sm.playing ? 1 : 0
        infoCache.speed = (sm.speed && sm.speed > 0.05) ? sm.speed : 1
        infoCache.effBpm = 120
        infoCache.looping = false; infoCache.loopStart = 0; infoCache.loopEnd = 0
      }
      if (pop || loopInfo) updateControls()
    }
    return infoCache
  }

  // ——— loop A–B / cuenta atrás / auto-tempo ———
  function currentPos() {
    if (previewPos !== null) return previewPos
    let sm = null
    try { const a = window.__gbAudio; if (a && a.smooth) sm = a.smooth() } catch (e) {}
    return (sm && typeof sm.pos === 'number') ? sm.pos : 0
  }

  function markLoopA() {
    if (!plan) return
    const a = loopMarkA(plan, currentPos())
    let b = infoCache.loopEnd
    if (!(b > a + 50)) b = 0
    if (b > a + 50 && ui.setLoopRange) {
      const ok = ui.setLoopRange(a, b)
      if (!ok) { if (ui.clearLoopRange) ui.clearLoopRange(); b = 0 }
    } else if (ui.clearLoopRange) ui.clearLoopRange()
    // Guarda A pendiente en el estado local hasta que se pulse B
    pendingA = a
    if (!(b > a + 50)) infoCache.loopEnd = 0
    infoCache.t = 0
    updateControls(true)
  }
  let pendingA = null

  function markLoopB() {
    if (!plan) return
    const pos = currentPos()
    let a = pendingA !== null ? pendingA : loopMarkA(plan, pos)
    const b = loopMarkB(plan, pos, a)
    if (b > a + 50 && ui.setLoopRange) {
      ui.setLoopRange(a, b)
      loopPass = 0
      prevPlayPos = null
      infoCache.t = 0
    }
    updateControls()
  }

  function clearLoop() {
    pendingA = null
    loopPass = 0
    prevPlayPos = null
    if (ui && ui.clearLoopRange) ui.clearLoopRange()
    infoCache.t = 0
    updateControls()
  }

  function startWithCountIn() {
    if (!plan || !ui) return
    let st = null
    try { st = ui.audioState ? ui.audioState() : null } catch (e) { st = null }
    if (st && st[1] === 1) return
    const pos = currentPos()
    const a = (infoCache.loopEnd > infoCache.loopStart + 50) ? infoCache.loopStart : loopMarkA(plan, pos)
    if (ui.seekMs) { try { ui.seekMs(a) } catch (e) {} }
    pendingA = null
    prevPlayPos = null
    loopPass = 0
    infoCache.t = 0
    const bpm = (st && st[4]) ? Math.round(st[4]) : 120
    const go = () => {
      let s2 = null
      try { s2 = ui.audioState ? ui.audioState() : null } catch (e) { s2 = null }
      if (!s2 || s2[1] !== 1) { try { if (ui.togglePlay) ui.togglePlay() } catch (e) {} }
      infoCache.t = 0
    }
    const a2 = window.__gbAudio
    if (a2 && a2.countIn) a2.countIn(4, bpm, go); else go()
  }

  // ——— render ———
  function drawAt(pos, playing, sm, nowMs, forceInfo) {
    if (!geo || !plan || !links) return
    const t0 = performance.now()
    if (forceInfo) infoCache.t = 0
    const info = getInfo(sm, nowMs)
    policy = visualPolicy(settings)
    const win = makeWindows(policy, info.speed)
    ensureStatic()
    const visualPos = applyCalibration(pos, settings.calibMs)
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, fgCanvas.width, fgCanvas.height)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const rinfo = {
      stateNum: info.stateNum, effBpm: info.effBpm, trackName: trackMeta.name,
      percussion: trackMeta.percussion, calm, policy,
    }
    drawDynamic(ctx, geo, plan, links, visualPos, playing, nowMs / 1000, rinfo, win)
    const cost = performance.now() - t0
    perf.draws++; perf.sum += cost; if (cost > perf.max) perf.max = cost
    if (cost > 6.5) perf.slow++
    drawEma = drawEma > 0 ? drawEma * 0.86 + cost * 0.14 : cost
    frames++
  }

  function frame(nowMs) {
    raf = 0
    if (!visible) return
    raf = requestAnimationFrame(frame)
    if (pendingSize) {
      const ps = pendingSize; pendingSize = null
      applySize(ps[0], ps[1])
    }
    let sm = { pos: 0, playing: false, state: 0, speed: 1 }
    try { const a = window.__gbAudio; if (a && a.smooth) sm = a.smooth() || sm } catch (e) {}
    if (nowMs - lastPollRev > POLL_REV_MS) {
      lastPollRev = nowMs
      let r = rev
      try { if (ui && ui.fretboardRev) r = ui.fretboardRev() >>> 0 } catch (e) {}
      if (r !== rev) { rev = r; loadPlan(true) }
    }
    if (!geo || !plan || !links) return
    const playing = !!sm.playing
    const state = sm.state | 0
    policy = visualPolicy(settings)
    const info = getInfo(sm, nowMs)
    const win = makeWindows(policy, info.speed)
    // Límite ~60 fps (pantallas 120/144 Hz) y modo adaptativo ~30 fps si el coste es alto.
    const minInterval = drawEma > 6.5 ? 31 : 15
    if (playing && nowMs - lastPaint < minInterval) { perf.skipped++; return }
    try {
      if (playing) {
        const pos = sm.pos
        // Detección de vuelta de loop A–B: subir tempo automáticamente si está configurado.
        const loopActive = infoCache.looping && infoCache.loopEnd > infoCache.loopStart + 50
        if (prevPlayPos !== null && loopActive && pos < prevPlayPos - 400) {
          loopPass++
          const step = settings.autoStep | 0
          if (step > 0 && ui && ui.setBpm) {
            const cur = infoCache.effBpm || 120
            const nb = nextAutoBpm(cur, step)
            if (nb > cur) { try { ui.setBpm(nb) } catch (e) {} infoCache.t = 0 }
          }
        }
        prevPlayPos = pos
        lastState = 1
        previewPos = null
        const vPos = applyCalibration(pos, settings.calibMs)
        const dyn = sceneActive(plan.notes, vPos, win, trackMeta.percussion)
        if (dyn) {
          drawAt(pos, true, sm, nowMs, false)
          lastSecond = Math.floor(pos / 1000)
          lastKey = ''
        } else {
          const sec = Math.floor(pos / 1000)
          if (sec !== lastSecond) { drawAt(pos, true, sm, nowMs, true); lastSecond = sec }
          else perf.skipped++
        }
        lastPaint = nowMs
      } else {
        prevPlayPos = null
        if (lastState === 1) lastKey = ''
        lastState = state
        const pos = previewPos !== null ? previewPos : sm.pos
        const base = previewPos !== null ? ('p|' + previewPos) : (Math.round(sm.pos * 10) / 10)
        const key = base + '|' + state + '|' + cssW + 'x' + cssH + '|' + dpr + '|' + rev + '|' + (calm ? 1 : 0) + '|' +
          settings.profile + settings.mode + settings.guidance + settings.track + settings.calibMs + settings.chords + '|' + trackMeta.name + '|' + (info.looping ? 1 : 0) + info.loopStart + '-' + info.loopEnd
        if (key !== lastKey) {
          drawAt(pos, false, sm, nowMs, false)
          lastKey = key
        } else perf.skipped++
        lastPaint = nowMs
      }
    } catch (e) {
      lastError = String(e && e.stack ? e.stack : e)
      console.warn('GuitarBook fretboard:', e)
    }
  }

  function setVisible(on) {
    visible = !!on
    panel.hidden = !visible
    if (gear && pop && !visible) pop.hidden = true
    if (visible) {
      readSize()
      if (pendingSize) { const ps = pendingSize; pendingSize = null; applySize(ps[0], ps[1]) }
      rev = -1
      loadPlan(true)
      lastKey = ''
      bgKey = ''
      infoCache.t = 0
      updateControls()
      if (!raf) raf = requestAnimationFrame(frame)
    } else {
      if (raf) { cancelAnimationFrame(raf); raf = 0 }
    }
    applyAudioDuck()
  }

  window.addEventListener('gb-plan', () => { rev = -1; lastKey = ''; infoCache.t = 0; pendingA = null; loopPass = 0; if (visible) loadPlan(true) })

  const api = {
    setVisible,
    refresh: () => { rev = -1; lastKey = ''; infoCache.t = 0; if (visible) loadPlan(true) },
    preview: (ms) => { previewPos = (typeof ms === 'number' && isFinite(ms)) ? ms : null; lastKey = '' },
    setSetting: (group, value) => setSetting(group, value),
    state: () => ({
      visible, frames, lastError, rev, css: [cssW, cssH], dpr, calm, notes: plan ? plan.notes.length : 0, chords: plan ? plan.chords.length : 0, chordLabels: plan ? plan.chords.map(c => c.label) : [],
      track: plan ? plan.track : -1, trackName: trackMeta.name, percussion: trackMeta.percussion, previewPos, lastKey,
      settings: Object.assign({}, settings), policy, bgKey, duck: Object.assign({}, duck),
      info: Object.assign({}, infoCache), loopPass,
      perf: {
        draws: perf.draws, avgMs: +(perf.sum / Math.max(1, perf.draws)).toFixed(3), maxMs: +perf.max.toFixed(3),
        slow: perf.slow, skipped: perf.skipped, emaMs: +drawEma.toFixed(3), targetFps: drawEma > 6.5 ? 30 : 60,
      },
    }),
  }
  window.__gbFretboard = api
  if (pop || gear) updateControls()
  return api
}