'use strict'
// Componente de menú reutilizable y único, reactivo con signals.
// Definición = árbol de nodos { id, label, children?, hook?, action?, ...datos }.
// - Nodo con children y SIN hook: comportamiento por defecto = expandir/colapsar.
// - Nodo con hook(node, api): gancho configurable por opción. Se llama al activarlo
//   (clic); puede ser async (p. ej. cargar hijos dinámicos antes de expandir).
//   Si devuelve false, se cancela la acción por defecto (no expande / no cierra).
// - Hoja sin hook: se emite la signal activated y se invoca onAction(node) (compat).
// El estado abierto es UNA signal (openPath: cadena de ids expandidos); renderizar
// es un effect sobre esa signal. Profundidad de anidado arbitraria.

import { signal, effect } from './signals.js'

export function createMenuBar(root, definition, onAction, options) {
  root.innerHTML = ''
  root.classList.add('gb-menubar')

  const openPath = signal([])
  const activated = signal(null)

  const services = (options && options.services) || null
  const api = {
    openPath,
    activated,
    services,
    get: (name) => { if (!services) throw new Error('menu: sin contenedor DI'); return services.get(name) },
    close: () => openPath.set([]),
    expand: (path) => openPath.set(path.slice()),
    collapse: (path) => openPath.set(path.slice(0, -1)),
  }

  async function callHook(node) {
    const hook = node.hook || node.onSelect
    if (typeof hook === 'function') return await hook(node, api)
    return undefined
  }

  function isOpen(path, id) {
    const p = openPath.get()
    if (p.length < path.length + 1) return false
    for (let i = 0; i < path.length; i++) if (p[i] !== path[i]) return false
    return p[path.length] === id
  }

  async function activateBranch(node, path) {
    const wasOpen = isOpen(path, node.id)
    if (!wasOpen) {
      const r = await callHook(node)
      if (r === false) return
      openPath.set([...path, node.id])
    } else {
      openPath.set(path.slice())
    }
  }

  async function activateLeaf(node) {
    const r = await callHook(node)
    if (r === false) return
    activated.set(node)
    if (onAction) onAction(node)
    openPath.set([])
  }

  function renderItems(items, panel, path) {
    for (const item of items) {
      const row = document.createElement('div')
      row.className = 'gb-menu-item'
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'gb-menu-leaf'
      const label = document.createElement('span')
      label.textContent = item.label
      btn.appendChild(label)
      row.appendChild(btn)
      panel.appendChild(row)

      const children = Array.isArray(item.children) ? item.children : []
      if (Array.isArray(item.children)) {
        btn.classList.add('has-sub')
        const arrow = document.createElement('span')
        arrow.className = 'gb-menu-arrow'
        arrow.textContent = '›'
        btn.appendChild(arrow)
        if (isOpen(path, item.id)) btn.classList.add('active')
        btn.addEventListener('mouseenter', async () => {
          if (isOpen(path, item.id)) return
          const r = await callHook(item)
          if (r === false) return
          openPath.set([...path, item.id])
        })
        btn.addEventListener('click', (e) => { e.stopPropagation(); activateBranch(item, path) })
        if (isOpen(path, item.id)) {
          const sub = document.createElement('div')
          sub.className = 'gb-menu-panel gb-subpanel'
          renderItems(children, sub, [...path, item.id])
          row.appendChild(sub)
        }
      } else {
        btn.addEventListener('click', (e) => { e.stopPropagation(); activateLeaf(item) })
      }
    }
  }

  function renderRootPanel(cat, wrap) {
    if (!isOpen([], cat.id)) return
    const panel = document.createElement('div')
    panel.className = 'gb-menu-panel'
    renderItems(Array.isArray(cat.children) ? cat.children : [], panel, [cat.id])
    wrap.appendChild(panel)
  }

  // Render reactivo: cada cambio de openPath reconstruye solo los paneles abiertos.
  function render() {
    root.innerHTML = ''
    for (const cat of definition) {
      const wrap = document.createElement('div')
      wrap.className = 'gb-menu-root'
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'gb-menu-rootbtn' + (isOpen([], cat.id) ? ' active' : '')
      btn.textContent = cat.label
      btn.addEventListener('click', (e) => { e.stopPropagation(); activateBranch(cat, []) })
      wrap.appendChild(btn)
      root.appendChild(wrap)
      renderRootPanel(cat, wrap)
    }
  }

  effect(() => { render() }, [openPath])

  document.addEventListener('click', (e) => { if (!root.contains(e.target)) openPath.set([]) })
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') openPath.set([]) })

  return { closeAll: api.close, openPath, activated, api }
}
