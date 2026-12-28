# Crítica de la arquitectura y estructura revisada

Revisión hecha antes de escribir código, contrastando los ADR 0001–0007 con alphaTab,
OpenSheetMusicDisplay (OSMD), el funcionamiento real de `pkg/ui.web` de Blood y la práctica
de audio en navegador. **Las decisiones revisadas están en [ADR 0008](adr/0008-revision-critica.md).**

## Veredicto rápido

| Decisión original | Veredicto | Problema principal |
|---|---|---|
| Hexagonal + adaptadores por formato + modelo canónico | **Se mantiene** | El riesgo no es el patrón, es el tamaño del modelo |
| Modelo inspirado en MusicXML | **Se acota** | MusicXML tiene cientos de elementos; modelarlo entero antes de tener archivos reales es cascada |
| Transporte dueño del estado + comandos/eventos | **Se mantiene la idea, se cambia el mecanismo** | Un bus pub/sub con callbacks dinámicos es incómodo en Blood y no hace falta |
| `unfold` dentro del modelo | **Se separa** | La partitura escrita y el orden de reproducción son dos cosas distintas |
| `sheet → model, transport` | **Se corrige** | El layout no debe conocer el transporte; solo la UI los une |
| Layout → árbol visual → backend | **Se mantiene, se acota** | Un motor de grabado completo es el mayor riesgo del proyecto |
| `ui.web` para la UI web | **Se mantiene, con más matices** | Es real y probado en CI, pero tiene límites de dibujo y cero imports de Wasm |
| 7 paquetes Blood | **Se reduce a 4** | Demasiada ceremonia de APIs públicas antes de tener producto |
| Formatos GP3–5 + GPX + MusicXML | **Se mantiene, se ordena por riesgo** | El binario GP3–5 es el más frágil; hace falta corpus y fuzzing |

## Riesgos por decisión

### 1. Modelo canónico "inspirado en MusicXML"
- **Riesgo:** MusicXML cubre notación completa (varias docenas de elementos por nota). Diseñar
  un `Song` que lo represente todo antes de parsear archivos reales lleva a un modelo enorme,
  difícil de mantener y con campos que nunca se usan.
- **Mitigación:** modelo **dirigido por capacidades**: solo lo que el lector muestra y la
  reproducción necesita. Cada adaptador publica qué soporta; lo no soportado se descarta con
  diagnóstico (`UnsupportedFeature`), nunca rompe la carga. El modelo crece con el corpus real.
- **Invariantes desde el día 1:** IDs estables (`TrackId`, `MeasureId`, `BeatId`), ticks enteros,
  silencios explícitos, y el mapa `PlaybackMap` de ida y vuelta entre orden de reproducción y
  compás escrito.

### 2. Pub/sub con suscriptores dinámicos en Blood
- **Riesgo:** en Blood las closures almacenadas no pueden capturar; guardar listas de callbacks
  heterogéneos con estado compartido (`Shared<T>`, linear) es fricción pura. Además un bus
  implícito hace el orden de actualización no determinista.
- **Mitigación:** **MVU estricto con datos, no callbacks**. El transporte es una máquina de
  estados pura: `step(state, cmd, now) -> (state', events[])`. La app es dueña de un único
  `TransportState`; los "suscriptores" (lector, barra de estado, futuro audio) leen la misma
  instantánea y la cola de eventos tipada `enum TransportEvent`. Cambiar de componente no
  cambia el transporte.

### 3. Tiempo de reproducción y audio
- **Riesgo:** "emitir eventos al entrar en cada beat" desde Wasm/frame produce jitter de audio;
  el reloj de pantalla (`requestAnimationFrame` / `performance.now()`) y el de audio
  (`AudioContext.currentTime`) no son el mismo reloj. `ui.web` instancia el Wasm con **cero
  imports**: Wasm no puede llamar a WebAudio directamente.
- **Mitigación:** separar **PlaybackPlan** (datos inmutables: tiempos y eventos por beat, calculados
  al cargar con el mapa de tempo) del **TransportState** (solo estado de UI). El audio, si se
  agrega, es un **scheduler en JS/WebAudio** con *lookahead* (intervalo ~25 ms, ventana ~100 ms,
  `source.start(when)` con el reloj de audio) que recibe el plan desde el host; Wasm/host lee el
  tiempo de audio para el cursor. Sin audio, un reloj de `performance.now()` inyectado por el
  host mueve el cursor. Los silencios son eventos del plan (`NoteOff`/span de silencio).

### 4. Render de la partitura (el mayor riesgo real)
- **Riesgo:** un motor de grabado musical completo (notación clásica, plicas, barras, ligaduras,
  tresillos, percusión, tablatura alineada) es un proyecto de años. Los ADR no lo acotaban.
- **Riesgo específico de `ui.web`:** cada `v.canvas` admite como máximo 256 trazos y 128
  triángulos (lo que sobra se descarta). Una partitura con miles de glifos como nodos
  individuales no escala; re-teselar todo en cada frame de cursor tampoco.
- **Mitigación:**
  - **Corte vertical primero:** rejilla de tablatura (pautas, números, compases, técnicas
    básicas, cursor de beat) y después notación clásica y letras/acordes.
  - **DisplayList por sistema** (banda): primitivas agnósticas del backend (glifo, trazo,
    rectángulo, texto). Se puede virtualizar por sistema y dividir en varios nodos si hace falta.
  - **Caché de pintado:** la partitura se dibuja una vez por cambio de layout/zoom/pista; en cada
    frame solo se dibuja el cursor como superposición. Evaluar en spike si conviene rasterizar
    cada sistema a una imagen y mover solo la superposición.
  - **Layout sin GPU:** cajas y posiciones comprobables con tests.

### 5. `ui.web` y empaquetado web
- **Hallazgos verificados en el repo de Blood (dev):**
  - `pkg/ui/web` es el host de navegador de `ui.App`; renderiza con **WebGPU** y cae a Canvas 2D.
    Expone 7 planos (quads, tris, icons, runs, glyphs, strokes, images).
  - `tools/ui-preview` demuestra el flujo: Blood compila el módulo a `wasm32-unknown-unknown`
    (`--cdylib`) y unos pocos archivos JS (sin npm) lo cargan, con `requestAnimationFrame` y
    reloj `performance.now()`. Está probado en CI.
  - El Wasm **no importa nada de JS**: archivos (input/drag&drop), audio y persistencia viven en
    el host JS de la app, no en Wasm.
- **Riesgos:** el arnés de `ui-preview` está pensado para una vista de un solo archivo y depende
  de un checkout de Blood y de Bun; nuestro proyecto necesita su propio host copiado/adaptado y
  fijado a la versión de Blood. El target Wasm exige que el Clang local incluya wasm32 y
  `wasm-ld`.
- **Mitigación:** host JS propio en `guitarbook.app/web/` (adaptado de `pkg/ui/web/js`), y un
  spike temprano que pruebe: compilar a Wasm, abrir archivo con `<input type=file>`, pintar
  glifos, mover un cursor a 60 fps. Si falla, se aísla el host y el núcleo no se toca.

### 6. Formato GP3–5 y derechos
- **Riesgo:** formato binario propietario, poco documentado y con diferencias entre versiones;
  archivos reales traen casos límite (encoding de texto, ligaduras, percusión).
- **Mitigación:** lector de bytes con límites y errores tipados; **nunca confiar en longitudes
  del archivo**; pruebas de propiedad/fuzzing (Blood soporta `--fuzz`) para garantizar que
  ningún archivo malformado provoca pánico; corpus de archivos reales con instantáneas
  semánticas por versión (3, 4 y 5). Implementación *clean-room* a partir de documentación
  pública: alphaTab es MPL-2.0 y TuxGuitar LGPL; no copiar código.

### 7. Propiedad y rendimiento en Blood
- **Riesgo:** compartir un `Song` grande entre layout, transporte y UI con `Shared<T>` complica
  el ciclo de vida (es linear). Copiar el modelo en cada proyección desperdicia memoria.
- **Mitigación:** un solo dueño del `Song` (estado de la app). Layout y plan de reproducción
  son **proyecciones propias y ligeras** que referencian beats por ID; no comparten el árbol de
  datos. El estado MVU que se copia es pequeño y `Copy`.

### 8. Paquetes y capas
- **Riesgo:** 7 paquetes obligan a fijar 7 APIs públicas y un `package.lock` antes de saber qué
  forma tienen.
- **Mitigación:** **4 paquetes** y carpetas internas; separar cuando duela.

```
guitarbook.core     dominio puro: score/, playback/ (unfold, plan, transporte)   sin E/S ni UI
guitarbook.formats  detect, gp_binary, gp_archive, musicxml, registry           → core
guitarbook.sheet    layout → DisplayList por sistema                            → core
guitarbook.app      MVU, estado, host web + JS (archivos, audio futuro)         → core, formats, sheet
```

Regla: `core` no depende de nadie; `formats` y `sheet` solo de `core` y entre sí no se conocen;
`app` es la única que los une y la única que habla con el host.

## Orden de ataque recomendado (reducir riesgo primero)

1. **Spike Wasm + `ui.web`**: compilar a wasm32, abrir en navegador, pintar 1000 glifos y mover
   un cursor con `requestAnimationFrame`. Decide el enfoque de dibujo.
2. **`core`**: modelo mínimo con silencios, percusión, IDs, ticks, unfold y `step` del transporte,
   con tests y reloj determinista.
3. **`formats`**: GP3–5 primero (el más riesgoso) con un archivo real y fuzzing; luego GPX y MusicXML.
4. **`sheet`**: tablatura por sistemas, luego notación clásica, letras y acordes.
5. **`app`**: abrir archivo, selector de pista, transporte y cursor.
6. **Audio**: scheduler JS/WebAudio sobre el `PlaybackPlan` (metrónomo/síntesis).

## Lo que faltaba en los ADR originales

- Estrategia de pruebas (corpus, fuzzing del binario, golden layout, reloj determinista, captura de errores).
- Gestión de capacidades por formato y política de funciones no soportadas.
- Presupuesto de rendimiento: carga de archivo, layout inicial, frame de cursor a 60 fps.
- Límites de licencia y origen limpio de los parsers.
