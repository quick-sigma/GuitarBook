'use strict'
// GuitarBook: menú como diccionario anidado + composition root con DI.
// - MENU es solo datos + hooks: cada hook(node, ctx) pide sus dependencias
//   por nombre al contenedor (ctx.get('filePicker'), ctx.get('loader'), ...).
// - initFileOpen registra las implementaciones reales en el contenedor;
//   en tests se pueden sustituir por fakes sin tocar el menú.

import { createMenuBar } from './menu.js'
import { createContainer } from './di.js'

const RECENTS_KEY = 'gb:recents'

const MENU = [
  {
    id: 'archivo', label: 'Archivo', children: [
      { id: 'abrir', label: 'Abrir…', hook: (node, ctx) => ctx.get('filePicker').open() },
      {
        id: 'recientes', label: 'Recientes', children: [],
        hook: (node, ctx) => { node.children = ctx.get('recents').items() },
      },
    ],
  },
  {
    id: 'reproduccion', label: 'Reproducción', children: [
      { id: 'playpause', label: 'Play / Pausa', hook: (node, ctx) => ctx.get('transport').toggle() },
      { id: 'metronomo', label: 'Metrónomo (on/off)', hook: (node, ctx) => ctx.get('metronome').toggle() },
      {
        id: 'velocidad', label: 'Velocidad', children: [
          { id: 'v50', label: '0.5×', value: 50, hook: (node, ctx) => ctx.get('transport').setSpeed(node.value) },
          { id: 'v75', label: '0.75×', value: 75, hook: (node, ctx) => ctx.get('transport').setSpeed(node.value) },
          { id: 'v100', label: '1×', value: 100, hook: (node, ctx) => ctx.get('transport').setSpeed(node.value) },
          { id: 'v125', label: '1.25×', value: 125, hook: (node, ctx) => ctx.get('transport').setSpeed(node.value) },
          { id: 'v150', label: '1.5×', value: 150, hook: (node, ctx) => ctx.get('transport').setSpeed(node.value) },
        ],
      },
    ],
  },
  {
    id: 'vista', label: 'Vista', children: [
      { id: 'fretboard', label: 'Mástil de guitarra (pestaña VER)', hook: (node, ctx) => ctx.get('fretboard').toggle() },
      { id: 'fullscreen', label: 'Pantalla completa', hook: (node, ctx) => ctx.get('window').fullscreen() },
    ],
  },
  {
    id: 'sonido', label: 'Sonido', children: [
      { id: 'bank-alta', label: 'Alta calidad · SF2 32 MB (por defecto)', hook: (node, ctx) => ctx.get('sound').select('alta') },
      { id: 'bank-equilibrado', label: 'Equilibrado · SF2 gzip 29 MB', hook: (node, ctx) => ctx.get('sound').select('equilibrado') },
      { id: 'bank-ligero', label: 'Ultra ligero · SF3 4 MB', hook: (node, ctx) => ctx.get('sound').select('ligero') },
      { id: 'mixer', label: 'Mezclador de pistas…', hook: (node, ctx) => ctx.get('mixer').toggle() },
    ],
  },
]

export function initFileOpen(ui, onLoaded) {
  try { window.__gbUi = ui } catch (e) {}
  const input = document.getElementById('gb-file')
  const status = document.getElementById('gb-status')
  const surface = document.getElementById('surface')
  const menubar = document.getElementById('gb-menubar')
  if (!input) return
  const setStatus = (msg) => { if (status) status.textContent = msg }

  function remember(name) {
    try {
      const list = JSON.parse(window.localStorage.getItem(RECENTS_KEY) || '[]')
      const next = [name, ...list.filter((n) => n !== name)].slice(0, 8)
      window.localStorage.setItem(RECENTS_KEY, JSON.stringify(next))
    } catch (e) {}
  }

  async function loadBytes(buf, name) {
    setStatus('Abriendo ' + name + '…')
    const res = ui.loadBytes(buf, name)
    if (res && res.ok) {
      setStatus(name)
      remember(name)
      if (onLoaded) onLoaded()
      // La Scene solo redibuja tras un mensaje: clic en la píldora de la pista
      // actual (primer botón a11y) para rutear SelectTrack(0) sin efectos.
      try { const b = document.querySelector('#access button'); if (b) b.click() } catch (e) {}
    } else {
      setStatus('Error: ' + ((res && res.error) || 'formato no soportado'))
    }
  }

  async function handleFile(file) {
    if (!file) return
    try { await loadBytes(new Uint8Array(await file.arrayBuffer()), file.name) }
    catch (e) { setStatus('Error: ' + ((e && e.message) || e)) }
  }

  // ——— Mezclador de pistas (panel HTML flotante) ———
  function renderMixer() {
    const panel = document.getElementById('gb-mixer')
    const listEl = document.getElementById('gb-mixer-rows')
    const audio = window.__gbAudio
    if (!panel || !listEl) return
    if (!audio || !audio.tracks) { listEl.textContent = 'Carga una canción para ver sus pistas.'; return }
    const tracks = audio.tracks()
    listEl.innerHTML = ''
    if (!tracks.length) { listEl.textContent = 'Carga una canción para ver sus pistas.'; return }
    for (const t of tracks) {
      const row = document.createElement('div')
      row.className = 'gb-mix-row'
      const name = document.createElement('span')
      name.className = 'gb-mix-name'
      name.textContent = t.name + (t.percussion ? ' · percusión' : '')
      name.title = t.name + (t.program !== undefined ? (' · GM ' + t.program) : '')
      const sl = document.createElement('input')
      sl.type = 'range'; sl.min = '0'; sl.max = '150'; sl.step = '5'
      sl.className = 'gb-mix-slider'
      const pct = Math.round(t.volume * 100)
      sl.value = String(pct)
      const val = document.createElement('span')
      val.className = 'gb-mix-val'
      val.textContent = pct + '%'
      const mute = document.createElement('button')
      mute.type = 'button'
      mute.className = 'gb-mix-mute' + (t.muted ? ' on' : '')
      mute.textContent = t.muted ? 'Mudo' : 'M'
      mute.title = 'Silenciar pista'
      sl.addEventListener('input', () => {
        val.textContent = sl.value + '%'
        audio.setTrackVolume(t.id, Number(sl.value) / 100)
      })
      mute.addEventListener('click', () => {
        const nm = !mute.classList.contains('on')
        mute.classList.toggle('on', nm)
        mute.textContent = nm ? 'Mudo' : 'M'
        audio.setTrackMute(t.id, nm)
      })
      row.appendChild(name); row.appendChild(sl); row.appendChild(val); row.appendChild(mute)
      listEl.appendChild(row)
    }
  }
  function toggleMixer() {
    const panel = document.getElementById('gb-mixer')
    if (!panel) return
    panel.hidden = !panel.hidden
    if (!panel.hidden) renderMixer()
  }
  {
    const closeBtn = document.getElementById('gb-mix-close')
    if (closeBtn) closeBtn.addEventListener('click', () => { const p = document.getElementById('gb-mixer'); if (p) p.hidden = true })
    const resetBtn = document.getElementById('gb-mix-reset')
    if (resetBtn) resetBtn.addEventListener('click', () => { if (window.__gbAudio && window.__gbAudio.resetTracks) window.__gbAudio.resetTracks(); renderMixer() })
    window.addEventListener('gb-tracks', () => { const p = document.getElementById('gb-mixer'); if (p && !p.hidden) renderMixer() })
  }

  // ——— Pestaña VER: mástil de guitarra animado ———
  const verBtn = document.getElementById('gb-ver')
  function applyFretUi(on) {
    if (verBtn) verBtn.setAttribute('aria-pressed', on ? 'true' : 'false')
    if (window.__gbFretboard && window.__gbFretboard.setVisible) window.__gbFretboard.setVisible(!!on)
  }
  function toggleFretboard() {
    const on = (ui && ui.fretboardToggle) ? !!ui.fretboardToggle() : false
    applyFretUi(on)
    return on
  }
  function setFretboard(on) {
    const state = (ui && ui.fretboardSet) ? !!ui.fretboardSet(!!on) : false
    applyFretUi(state)
    return state
  }
  if (verBtn) verBtn.addEventListener('click', () => { toggleFretboard() })
  applyFretUi((ui && ui.fretboardOn) ? !!ui.fretboardOn() : false)

  // Atajos globales (sin interferir con campos de texto): V = pestaña VER, M = metrónomo.
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const t = e.target
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
    if (e.key === 'v' || e.key === 'V') { e.preventDefault(); toggleFretboard() }
    else if (e.key === 'm' || e.key === 'M') { e.preventDefault(); const u = window.__gbUi; if (u && u.metronomeToggle) u.metronomeToggle() }
  })

  // ——— Composition root: registro de servicios ———
  const services = createContainer()
  services
    .registerValue('ui', ui)
    .register('filePicker', () => ({ open: () => input.click() }))
    .register('loader', (c) => ({
      loadBytes: (buf, name) => loadBytes(buf, name),
      loadFile: (file) => handleFile(file),
      loadUrl: async (url) => {
        const r = await fetch(url)
        if (!r.ok) throw new Error(url + ': HTTP ' + r.status)
        await loadBytes(new Uint8Array(await r.arrayBuffer()), url)
      },
      ui: () => c.get('ui'),
    }))
    .register('transport', (c) => ({
      toggle: () => { const u = c.get('ui'); if (u.togglePlay) u.togglePlay() },
      setSpeed: (v) => { const u = c.get('ui'); if (u.setSpeed) u.setSpeed(v) },
    }))
    .register('window', () => ({
      fullscreen: async () => {
        if (document.fullscreenElement) await document.exitFullscreen().catch(() => {})
        else await document.documentElement.requestFullscreen().catch(() => {})
      },
      reload: () => { window.location.reload() },
    }))
    .register('sound', () => ({ select: (id) => { if (window.__gbAudio) window.__gbAudio.selectBank(id) } }))
    .register('mixer', () => ({ toggle: () => toggleMixer() }))
    .register('metronome', () => ({ toggle: () => { const u = window.__gbUi; if (u && u.metronomeToggle) u.metronomeToggle() } }))
    .register('fretboard', () => ({ toggle: () => toggleFretboard(), set: (on) => setFretboard(on) }))
    .register('recents', () => ({
      remember,
      items: () => {
        const items = [
          { id: 'prueba', label: 'prueba.musicxml', hook: (node, ctx) => ctx.get('loader').loadUrl('prueba.musicxml') },
          { id: 'prueba-gp3', label: 'prueba.gp3', hook: (node, ctx) => ctx.get('loader').loadUrl('prueba.gp3') },
          { id: 'prueba-larga', label: 'prueba_larga.musicxml', hook: (node, ctx) => ctx.get('loader').loadUrl('prueba_larga.musicxml') },
          { id: 'prueba-tecnicas', label: 'prueba_tecnicas.musicxml', hook: (node, ctx) => ctx.get('loader').loadUrl('prueba_tecnicas.musicxml') },
          { id: 'prueba-acordes', label: 'prueba_acordes.musicxml', hook: (node, ctx) => ctx.get('loader').loadUrl('prueba_acordes.musicxml') },
          { id: 'demo', label: 'Demo integrada (recargar)', hook: (node, ctx) => ctx.get('window').reload() },
        ]
        try {
          const names = JSON.parse(window.localStorage.getItem(RECENTS_KEY) || '[]')
          const builtIn = new Set(['prueba.musicxml', 'prueba.gp3', 'prueba_larga.musicxml', 'prueba_tecnicas.musicxml', 'prueba_acordes.musicxml'])
          for (const name of names) {
            if (builtIn.has(name)) continue
            items.push({ id: 'recent-' + name, label: name, hook: (node, ctx) => ctx.get('loader').loadUrl(name).catch(() => ctx.get('filePicker').open()) })
          }
        } catch (e) {}
        return items
      },
    }))

  if (menubar) {
    const menu = createMenuBar(menubar, MENU, (node) => {
      // Compat: hojas sin hook pero con action (string).
      if (node.action === 'open-file') services.get('filePicker').open()
    }, { services })
    menu.activated.subscribe((node) => { if (node && node.label) console.log('GuitarBook menu:', node.label) })
  }

  input.addEventListener('change', () => {
    handleFile(input.files && input.files[0])
    input.value = ''
  })
  if (surface) {
    surface.addEventListener('dragover', (e) => { e.preventDefault(); surface.classList.add('gb-drag') })
    surface.addEventListener('dragleave', () => surface.classList.remove('gb-drag'))
    surface.addEventListener('drop', (e) => {
      e.preventDefault(); surface.classList.remove('gb-drag')
      const files = e.dataTransfer && e.dataTransfer.files
      handleFile(files && files[0])
    })
  }
}
