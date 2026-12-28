# ADR 0009 — Menú como diccionario recursivo

- **Estado:** aceptado
- **Fecha:** 2026-12-28

## Contexto

La barra de estado necesita un menú Archivo que abra cualquier tablatura, sin acoplar
cada opción a código de interfaz. Se pide una estructura tipo diccionario: categorías
principales con diccionarios anidados, hojas terminales sin asociación, y acciones
encadenadas con otro diccionario a profundidad arbitraria.

## Decisión

1. **Definición = árbol de datos** (en web/fileopen.js): cada nodo es
   { id, label, children?, action?, value?/url? }. Con children es categoría/submenú;
   sin children es hoja terminal que dispara action.
2. **Un único componente reutilizable** (web/menu.js, createMenuBar): renderiza la raíz,
   abre el panel, y construye recursivamente cada nivel (hoja → acción; con hijos →
   subpanel lateral). No conoce GuitarBook: recibe definición + callback.
3. **Acciones por nombre** en la app: open-file, load-url, reload-demo,
   toggle-play, set-speed, fullscreen. Añadir una opción = añadir una hoja al
   diccionario y, si hace falta, un caso en el handler / un export Wasm.
4. Los paneles se abren hacia arriba (la barra está abajo); Escape y clic fuera cierran.

## Consecuencias

- Profundidad arbitraria sin repetir código: el mismo builder sirve en cada nivel.
- Las acciones que tocan el modelo (play, velocidad, carga) cruzan al host/Wasm por
  exports delgados (gb_toggle_play, gb_set_speed, gb_load); la UI Blood no cambia.

## Actualización: hooks por opción y signals

- Cada nodo puede llevar su propio gancho `hook(node, api)` (o `onSelect`): función
  configurable por opción, async permitido. En una rama, el hook corre antes de expandir
  (puede poblar `children` dinámicamente, como Recientes); si devuelve `false`, cancela
  la expansión. En una hoja, el hook ES la acción.
- Sin hook: rama → expandir/colapsar (defecto); hoja → emitir `activated` + `onAction`.
- El estado abierto es una signal (`openPath`, cadena de ids) en web/signals.js, con
  `signal/computed/effect` al estilo de las tecnologías actuales; renderizar el menú es
  un effect sobre esa signal y `activated` es otra signal pública del componente.
- **Inyección de dependencias**: los hooks no capturan servicios concretos; reciben
  `ctx.get(nombre)` sobre un contenedor DI (web/di.js) registrado en el composition
  root (`initFileOpen`): servicios `ui`, `filePicker`, `loader`, `transport`,
  `recents`, `window`. Las fábricas reciben el contenedor para componer entre sí
  (p. ej. `transport` usa `ui`) y se resuelven perezosas como singletons. El menú
  queda testeable sustituyendo servicios por fakes.
