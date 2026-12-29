# ADR 0015 — Selección en la partitura, búsqueda por clic y loop con cuenta atrás 3-2-1

- **Estado:** aceptado
- **Fecha:** 2026-12-28

## Contexto

El usuario pidió poder **seleccionar una parte de la canción arrastrando sobre la tablatura** y
repetirla en loop, pero con una **cuenta atrás de metrónomo 3-2-1 visible y audible** antes de
empezar y **en cada vuelta** al inicio del rango. Además, hacer **clic en cualquier punto de la
partitura** debe adelantar/atrasar el inicio de reproducción y **deseleccionar** el loop.

Antes existía LOOP A–B del mástil con salto inmediato y un botón «▶ Cuenta» que hacía una cuenta
JS de 4 clics, sin relación con el transporte.

## Decisión

### 1. Cuenta atrás en el núcleo del transporte (`packages/core/playback.blood`)

`TransportState` añade:

- `countin_ms`: ms reales restantes de la cuenta atrás (mientras > 0 la posición **no avanza**).
- `countin_beat_ms`: duración real de un pulso a la velocidad efectiva del inicio del loop.

Funciones públicas nuevas: `in_countin`, `countin_digit` (3, 2, 1, 0), `beat_ms_at`,
`beat_ticks` (ticks de inicio/fin de un tiempo desplegado), `seek_clear_loop` y `loop_selection`.

Comportamiento:

- **Reproducir con loop** (rango A–B o selección, o canción completa) desde detenido: salta al
  inicio del loop y entra en cuenta de **3 pulsos** al tempo efectivo (BPM nominal × velocidad).
  A velocidad 2× la cuenta dura la mitad.
- **Fin del rango/canción en loop**: al llegar al final vuelve al inicio y arranca una **nueva
  cuenta 3-2-1**; el excedente de tiempo del tick se descarta para que la vuelta sea exacta.
- **Pausa** durante la cuenta: se conserva `countin_ms`; al reanudar continúa la cuenta restante.
- **Stop / Seek / SeekTick / SeekFraction** cancelan la cuenta; **SetSpeed/SetSpeedFine** la
  reescalan al nuevo tempo.
- **Fuera de loop** el final de canción sigue yendo a `.Stopped` con `.Ended`.
- `seek_clear_loop(s, ms, plan)`: clic en la partitura → mueve la posición, desactiva looping,
  borra rango A–B y cancela la cuenta; conserva el estado (si reproducía, sigue reproduciendo;
  si estaba en pausa/detenido, permanece así).
- `loop_selection(s, ini, fin, plan)`: fija `[ini, fin)`, activa looping, coloca el cursor al
  inicio y deja el transporte en `.Playing` con cuenta 3-2-1 (rango degenerado → seek sin loop).

### 2. Wasm y puente JS

- Nuevos exports: `gb_countin_ms`, `gb_countin_beat_ms` (en `packages/web/frame.blood` y `ffi`).
- `audioState()` pasa a devolver **11 valores**; los 9 anteriores no cambian:
  `[pos, state, speed, metroOn, bpm, beats, looping, loopStart, loopEnd, countinMs, countinBeatMs]`.
- `gb_loop_set` / `gb_loop_clear` / `gb_seek_ms` reinician la cuenta si mueven la posición o
  quitan el loop. `scripts/patch_host.py` normaliza `audioState` a 11 valores también en
  `window.js` ya parcheados.

### 3. App Blood: clic y arrastre sobre la partitura (`packages/app/app.blood`)

- El canvas `fx` de la puntuación recibe `Pointer Down/Move/Up/Cancel` mediante `View.on_input`
  (con captura de puntero al devolver `.Send` en `Down`) además de la rueda.
- `beat_at_point(model, x, y)` convierte coordenadas del layout (con scroll) al `BeatSlot` más
  cercano; el ajuste es por **tiempo (beat)**.
- **Clic** (mismo tiempo al pulsar y soltar): `seek_clear_loop` al inicio de ese tiempo y
  deselecciona cualquier loop.
- **Arrastre** (ancla ≠ tiempo soltado): ordena el rango, `loop_selection` desde el inicio del
  primer tiempo hasta el fin del último y **empieza a reproducir tras la cuenta 3-2-1**.
- `draw_selection` resalta en la capa `fx` el rango: menta durante el arrastre, cian cuando es
  el loop activo, con bordes verticales en los extremos de cada bloque y sin salir de los
  sistemas visibles.
- `frame_fast`: tras interacción de partitura se pide un pulso de UI a 16 ms para que el clic y
  el arrastre se sientan inmediatos; durante la cuenta el pulso se mantiene a ~80 ms.
- Pie actualizado: `CLIC EN PARTITURA: IR · ARRASTRA: LOOP 3-2-1 · ESPACIO: PLAY/PAUSA`.

### 4. Audio y overlay visible (`web/audio.js`, `web/index.html`)

- `audio.js` detecta `countinMs > 0` en `audioState`: silencia voces, cancela clics del
  metrónomo libre, abre el bus del metrónomo (aunque esté en OFF), **congela la posición suave**
  (`smoothPosition`) y programa un clic en cada cambio de dígito (3, 2, 1; el 3 acentuado).
  Al terminar la cuenta fuerza un reanclaje duro del scheduler y programa las notas desde el
  inicio del loop.
- Umbral de deriva para seeks durante la reproducción baja de 500 ms a **140 ms**: un clic que
  mueve la posición < 500 ms hacia adelante también reancla el audio.
- Overlay DOM `#gb-countin` centrado sobre la partitura: dígito grande 3/2/1 con animación pop
  (desactivada con `prefers-reduced-motion`), tres puntos que se apagan con la cuenta y
  etiqueta `CUENTA ATRÁS · LOOP m:ss – m:ss`. Se oculta al arrancar la reproducción.
- El botón «▶ Cuenta» del mástil ahora hace seek al inicio + play y delega la cuenta 3-2-1 en el
  núcleo (antes usaba una cuenta JS de 4 clics). El LOOP global y A–B también reciben la cuenta
  al arrancar y al repetir.

## Pruebas

- **Blood core** (13/13): secuencia completa de cuenta 3-2-1 (dígitos 3→2→1), pausa/reanudación
  durante la cuenta, paso a reproducción al agotarse, vuelta con cuenta nueva, velocidad 2×,
  loop de canción completa, `seek_clear_loop`, `loop_selection`, rango degenerado y `beat_ticks`.
- **Blood app** (2/2, `packages/app/app_tests.blood`): `beat_at_point`, clic que busca y
  deselecciona, clic posterior en otro tiempo, arrastre en ambos sentidos que arma loop con
  cuenta 3-2-1 y límites exactos inicio/fin.
- **Node** (20/20) y **LAB** (25/25) sin regresiones.
- **Navegador real**: arrastre sintético sobre la partitura del demo → loop 1500–4500 ms con
  overlay `3` (3 puntos), `2` (2 puntos), `1` (1 punto) y reproducción al terminar; vuelta
  automática a 1500 ms con nueva cuenta visible; clic simple → `looping=0`, rango 0, cuenta 0,
  posición en el tiempo pulsado; BPM 60 → cuenta de 3 s verificada con captura.

## Límites conocidos

- La selección se ajusta a tiempos (no a fracciones de tiempo); basta para compases y frases.
- En canciones con repeticiones desplegadas, seleccionar un compás visible usa su **primera
  aparición** en el plan.
- La cuenta 3-2-1 se aplica a cualquier loop (rango o canción completa); la pausa no reinicia
  una cuenta ya terminada.