# ADR 0005 — UI web con Blood (`ui.web`) y MVU

- **Estado:** aceptado — revisado parcialmente por [ADR 0008](0008-revision-critica.md): ADR 0008 (host web propio; cero imports Wasm; límites de v.canvas) (con spike de validación pendiente)
- **Fecha:** 2026-12-27

## Contexto

Se quiere la interfaz en el navegador (hostear online) y, si es posible, GPU. Blood compila a
Wasm y trae `pkg/ui` + `pkg/ui.web`.

## Decisión

- Usar **`pkg/ui` (`ui.App<Msg>`)** con **MVU** y host **`pkg/ui.web`** (Wasm + módulos JS del
  repo de Blood: `window.js`, `host.js`, `render.js`). El dibujo pasa por canvas del host.
- La UI no dibuja la partitura con widgets: usa `v.canvas` (o el backend de dibujo acordado)
  con el árbol visual de ADR 0004.
- El estado de la app es un **ViewModel** derivado de `TransportSnapshot` + `Song` + preferencias
  de vista; los comandos del usuario se traducen a mensajes `Msg`.
- Controles (barra de transporte, selector de pista, zoom, capas) con el kit de `ui`.

## Riesgo y mitigación

`ui.web` es un adaptador joven (sin app de ejemplo en el repo de Blood). **Spike inicial**:
compilar una app mínima Blood a Wasm y servirla con los JS de `ui.web`, con un canvas y un botón.
Si el empaquetado/arranque no está listo, la alternativa es mantener el núcleo y el layout en
Blood (Wasm) y usar un host JS propio para la superficie de dibujo, sin cambiar el resto de ADRs.

## Consecuencias

- El núcleo (modelo, parsers, transporte) se comparte con escritorio si algún día se usa `ui` nativa.
- Hay que compilar con `wasm-ld` (ya disponible con lld 19).
