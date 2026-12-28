import pathlib, sys
web = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else 'web')
NL = chr(10)

# window.js: audioPlan/audioState/loadBytes + transporte y metrónomo en openWindow
p = web / 'window.js'; s = p.read_text()
anchor = "    get dead() { return dead },"
assert anchor in s, 'window.js anchor'
if 'loadBytes(' not in s:
    methods = """    audioPlan() {
      return guard(() => {
        const cap = 4 * 1024 * 1024
        const ptr = alloc(cap)
        try {
          const n = e.gb_audio_plan(handle, ptr, cap) >>> 0
          if (!n) return ''
          return new TextDecoder().decode(new Uint8Array(e.memory.buffer, ptr, Math.min(n, cap)))
        } finally { e.blood_free(ptr, cap) }
      })
    },
    audioState() {
      return guard(() => [e.gb_position(handle), e.gb_state(handle), e.gb_speed(handle), e.gb_metronome(handle), e.gb_bpm(handle), e.gb_metro_beats(handle), e.gb_looping(handle), e.gb_loop_start(handle), e.gb_loop_end(handle)])
    },
    fretboardPlan() {
      return guard(() => {
        const cap = 4 * 1024 * 1024
        const ptr = alloc(cap)
        try {
          const n = e.gb_fretboard_plan(handle, ptr, cap) >>> 0
          if (!n) return ''
          return new TextDecoder().decode(new Uint8Array(e.memory.buffer, ptr, Math.min(n, cap)))
        } finally { e.blood_free(ptr, cap) }
      })
    },
    audioSlice(fromMs, toMs) {
      return guard(() => {
        const cap = 2 * 1024 * 1024
        const ptr = alloc(cap)
        try {
          const n = e.gb_audio_slice(handle, fromMs, toMs, ptr, cap) >>> 0
          if (!n) return ''
          return new TextDecoder().decode(new Uint8Array(e.memory.buffer, ptr, Math.min(n, cap)))
        } finally { e.blood_free(ptr, cap) }
      })
    },
    loadBytes(data, filename) {
      return guard(() => {
        const nameBytes = encoder.encode(filename || '')
        const dptr = alloc(Math.max(1, data.length))
        const nptr = alloc(Math.max(1, nameBytes.length))
        try {
          new Uint8Array(e.memory.buffer, dptr, data.length).set(data)
          if (nameBytes.length) new Uint8Array(e.memory.buffer, nptr, nameBytes.length).set(nameBytes)
          const code = e.gb_load(handle, dptr, data.length, nptr, nameBytes.length) >>> 0
          if (code !== 0) {
            const cap = 65536
            const eptr = alloc(cap)
            try {
              const n = e.gb_load_error(handle, eptr, cap) >>> 0
              return { ok: false, error: new TextDecoder().decode(new Uint8Array(e.memory.buffer, eptr, n)) }
            } finally { e.blood_free(eptr, cap) }
          }
          return { ok: true }
        } finally {
          e.blood_free(dptr, Math.max(1, data.length))
          e.blood_free(nptr, Math.max(1, nameBytes.length))
        }
      })
    },
"""
    s = s.replace(anchor, methods + anchor, 1)
else:
    # Compatibilidad con window.js ya parcheado en builds anteriores
    new_state = "      return guard(() => [e.gb_position(handle), e.gb_state(handle), e.gb_speed(handle), e.gb_metronome(handle), e.gb_bpm(handle), e.gb_metro_beats(handle), e.gb_looping(handle), e.gb_loop_start(handle), e.gb_loop_end(handle)])"
    old3 = "      return guard(() => [e.gb_position(handle), e.gb_state(handle), e.gb_speed(handle)])"
    old6 = "      return guard(() => [e.gb_position(handle), e.gb_state(handle), e.gb_speed(handle), e.gb_metronome(handle), e.gb_bpm(handle), e.gb_metro_beats(handle)])"
    if old6 in s:
        s = s.replace(old6, new_state, 1)
    elif old3 in s:
        s = s.replace(old3, new_state, 1)

if 'audioTick(dtMs) {' not in s:
    s = s.replace(anchor, "    audioTick(dtMs) { return guard(() => e.gb_advance(handle, dtMs)) }," + NL
        + "    togglePlay() { return guard(() => e.gb_toggle_play(handle)) }," + NL
        + "    setSpeed(pct) { return guard(() => e.gb_set_speed(handle, pct >>> 0)) }," + NL + anchor, 1)
if 'metronomeToggle() {' not in s:
    extra2 = NL.join([
        "    metronomeToggle() { return guard(() => e.gb_metronome_toggle(handle)) },",
        "    metronomeSet(on) { return guard(() => e.gb_metronome_set(handle, on ? 1 : 0)) },",
        "    setBpm(bpm) { return guard(() => e.gb_set_bpm(handle, bpm >>> 0)) },",
    ]) + NL
    s = s.replace(anchor, extra2 + anchor, 1)
if 'fretboardPlan()' not in s:
    extra3 = NL.join([
        "    fretboardPlan() {",
        "      return guard(() => {",
        "        const cap = 4 * 1024 * 1024",
        "        const ptr = alloc(cap)",
        "        try {",
        "          const n = e.gb_fretboard_plan(handle, ptr, cap) >>> 0",
        "          if (!n) return ''",
        "          return new TextDecoder().decode(new Uint8Array(e.memory.buffer, ptr, Math.min(n, cap)))",
        "        } finally { e.blood_free(ptr, cap) }",
        "      })",
        "    },",
    ]) + NL
    s = s.replace(anchor, extra3 + anchor, 1)
if 'fretboardOn() {' not in s:
    extra4 = NL.join([
        "    fretboardOn() { return guard(() => e.gb_fretboard(handle) !== 0) },",
        "    fretboardToggle() { return guard(() => e.gb_fretboard_toggle(handle) !== 0) },",
        "    fretboardSet(on) { return guard(() => e.gb_fretboard_set(handle, on ? 1 : 0) !== 0) },",
        "    fretboardRev() { return guard(() => e.gb_fretboard_rev(handle) >>> 0) },",
    ]) + NL
    s = s.replace(anchor, extra4 + anchor, 1)
if 'setLoopRange(' not in s:
    extra5 = NL.join([
        "    setLoopRange(startMs, endMs) { return guard(() => e.gb_loop_set(handle, startMs, endMs) >>> 0) },",
        "    clearLoopRange() { return guard(() => e.gb_loop_clear(handle) >>> 0) },",
        "    seekMs(ms) { return guard(() => e.gb_seek_ms(handle, ms) >>> 0) },",
    ]) + NL
    s = s.replace(anchor, extra5 + anchor, 1)
p.write_text(s)

# host.js: imports de audio/fileopen/fretboard + arranque tras openWindow
p = web / 'host.js'; s = p.read_text()
if "from './audio.js'" not in s:
    imp = "import { openWindow } from './window.js'"
    assert imp in s, 'host.js import anchor'
    s = s.replace(imp, imp + NL + "import { initAudio, reloadPlan } from './audio.js'" + NL + "import { initFileOpen } from './fileopen.js'" + NL + "import { initFretboard } from './fretboard.js'", 1)
    at = '  runtimeReady = true'
    assert at in s, 'host.js runtime anchor'
    s = s.replace(at, at + NL + "  try { initAudio(ui) } catch (err) { console.warn('GuitarBook audio', err) }" + NL + "  try { initFileOpen(ui, () => reloadPlan(ui)) } catch (err) { console.warn('GuitarBook fileopen', err) }" + NL + "  try { initFretboard(ui) } catch (err) { console.warn('GuitarBook fretboard', err) }", 1)
    p.write_text(s)
print('patched host + window')