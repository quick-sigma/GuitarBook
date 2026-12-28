'use strict'
// Signals mínimas (estilo Qt/Solid/Svelte): valor reactivo con suscripción.
// const s = signal(0); s.subscribe((v)=>{}); s.set(1); s.update((v)=>v+1); s() lee.

export function signal(initial) {
  let value = initial
  const subs = new Set()
  const sig = function (...args) {
    if (args.length) sig.set(args[0])
    return value
  }
  sig.set = (v) => {
    if (Object.is(v, value)) return
    const old = value
    value = v
    for (const fn of [...subs]) fn(value, old)
  }
  sig.update = (fn) => sig.set(fn(value))
  sig.get = () => value
  sig.peek = () => value
  sig.subscribe = (fn) => {
    subs.add(fn)
    return () => { subs.delete(fn) }
  }
  return sig
}

export function computed(fn, deps) {
  const c = signal(undefined)
  const run = () => { c.set(fn()) }
  const offs = deps.map((d) => d.subscribe(run))
  run()
  c.dispose = () => offs.forEach((off) => off())
  return c
}

export function effect(fn, deps) {
  let cleanup = null
  const run = () => {
    if (cleanup) { try { cleanup() } catch (e) {} cleanup = null }
    const r = fn()
    if (typeof r === 'function') cleanup = r
  }
  const offs = deps.map((d) => d.subscribe(run))
  run()
  return () => {
    offs.forEach((off) => off())
    if (cleanup) { try { cleanup() } catch (e) {} }
  }
}
