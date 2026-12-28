'use strict'
// Contenedor de inyección de dependencias mínimo: servicios por nombre,
// resolución perezosa (singleton) y fábricas que reciben el contenedor
// para componer dependencias entre servicios.

export function createContainer() {
  const providers = new Map()
  const cache = new Map()
  const container = {
    register(name, factory) {
      providers.set(name, factory)
      cache.delete(name)
      return container
    },
    registerValue(name, value) {
      providers.set(name, () => value)
      cache.delete(name)
      return container
    },
    has(name) { return providers.has(name) },
    get(name) {
      if (cache.has(name)) return cache.get(name)
      const factory = providers.get(name)
      if (!factory) throw new Error('DI: servicio no registrado: ' + name)
      const value = factory(container)
      cache.set(name, value)
      return value
    },
  }
  return container
}
