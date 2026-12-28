# Investigación — Mástil neurocognitivo, escucha y tiempo real

> Documento de trabajo para el diseño del mástil animado de GuitarBook (pestaña **VER**).
> Fecha: 2026-12-28 · Autor: equipo GuitarBook · Estado: revisión narrativa de literatura.

## 0. Resumen ejecutivo

La evidencia converge en una idea: **el cerebro de un guitarrista que escucha guitarra está simulando tocar**. Escuchar el instrumento propio activa regiones sensorimotoras de forma selectiva (Krishnan et al., 2018), la asociación sonido→acción se aprende rápido (Lahav et al., 2007), el pulso y el ritmo reclutan áreas motoras (Grahn & Brett, 2007) y el cerebro funciona como una máquina de predicción que compara lo que oye con lo que espera (Vuust & Witek, 2014; Zatorre et al., 2007). Leer notación musical no es un proceso puramente visual: en músicos expertos evoca imagen auditiva y motora (Brodsky et al., 2003), y los ojos se adelantan a las manos (Sloboda, 1974).

De ahí se derivan seis criterios de diseño «neurocorrectos» (entendidos como **heurísticos de diseño basados en evidencia**, no como una garantía clínica ni un estándar médico):

1. **Alimentar la predicción sin ruido**: anticipación por niveles, movimiento esencial, 60 fps estables, sin jank.
2. **Hablar en chunks de mano izquierda**: banda de posición de 4 trastes con dedos 1–4 alineados al traste.
3. **Dejar que el oído lidere cuando toca**: modos *Escuchar* y *Tocar*, guía decreciente (*Completas → Solo audio*) y cuenta atrás.
4. **No competir con la pista que el cerebro simula**: en modo *Tocar* la pista seleccionada se atenúa o silencia (ducking/silencio no persistente).
5. **Adaptar la ayuda al nivel y al contexto**: perfiles *Aprender*, *Estudiar*, *Pro* (efecto de reversión de la experticia).
6. **Respetar los límites sensoriales y de atención**: codificación dual (color + forma + etiqueta), paleta sin depender de rojo/verde, `prefers-reduced-motion`, sincronía calibrable.

Todo ello se implementó en el módulo desacoplado `web/fretboard-model.js` + `web/fretboard-render.js` + `web/fretboard.js`, y se prueba en `web/lab.html` y `web/tests/fretboard.test.mjs`.

---

## 1. Qué pasa en el cerebro del guitarrista cuando escucha sonidos de entrada

### 1.1 Escuchar guitarra activa el sistema motor de forma selectiva

Krishnan et al. (2018, *Cerebral Cortex*) compararon 20 guitarristas, 20 beatboxers y 20 no músicos mientras escuchaban piezas nuevas de guitarra y de beatbox. Todos los músicos mostraron mayor actividad en regiones sensorimotoras (giro frontal inferior, lóbulo parietal inferior, área motora suplementaria), **pero solo al escuchar el instrumento que saben tocar**. No es una activación genérica de «cerebro musical»: el sistema motor se prepara de forma específica para el instrumento propio.

**Implicación para el producto:** el audio que suena mientras el guitarrista mira el mástil ya está activando planes motores. Si la aplicación reproduce la misma pista de guitarra que el usuario debería tocar, el cerebro simula pasivamente esa pista y compite con la ejecución propia. Por eso el modo *Tocar* ofrece **atenuar (22 %) o silenciar la pista seleccionada** sin modificar los ajustes de mezcla del usuario (`setTrackDuck` en `web/audio.js`).

### 1.2 La asociación sonido → acción se aprende rápido

Lahav et al. (2007, *Journal of Neuroscience*) mostraron que tras aprender una melodía nueva, escucharla activa la red audiomotora aunque el sujeto no esté tocando; el cerebro reconoce la acción aprendida en el sonido. Bangert & Altenmüller (2003) observaron cambios en la coactivación audio-motora tras práctica al piano. Zatorre, Chen & Penhune (2007) sintetizan los circuitos de interacción auditivo-motora en la percepción y producción musical.

**Implicación:** escuchar y ver el mástil no son canales separados. Un modo *Escuchar* (modelo auditivo) con menos anticipación visual entrena «oír → imaginar dedos»; la cuenta atrás auditiva y un clic estable aprovechan el acoplamiento audio-motor para arrancar el movimiento.

### 1.3 El cerebro predice el pulso y la nota

Grahn & Brett (2007, *J. Cogn. Neurosci.*) muestran que la percepción del beat recluta ganglios basales, área motora suplementaria y corteza premotora. Vuust & Witek (2014, *Frontiers in Psychology*) explican la percepción rítmica como **codificación predictiva**: el cerebro genera predicciones jerárquicas sobre el siguiente pulso/evento y las compara con la entrada; los errores de predicción modulan atención y aprendizaje.

**Implicación:** la regularidad visual y la ausencia de tirones importan. Un frame que llega tarde rompe la predicción y añade carga. En tiempo real crítico, el bucle de animación debe costar ~1–2 ms, no competir con el scheduler de audio y evitar repintados innecesarios.

### 1.4 Leer notación ya «suena» en la cabeza

Brodsky et al. (2003, *Perception & Psychophysics*) describen la **audiation notacional**: leer partitura en silencio produce imaginación auditiva medible en músicos expertos y recluta áreas auditivas. Es decir, un símbolo visual puede disparar sonido y plan motor sin pasar por el lenguaje.

**Implicación:** la tablatura, el mástil y el audio deben ser congruentes (misma orientación, mismos tiempos). Cuanta menos traducción mental haya entre lo que se ve y lo que se oye/toca, mejor.

### 1.5 Los ojos van por delante de las manos; el agrupamiento ayuda

Sloboda (1974) mostró que al leer a primera vista los ojos van varios eventos por delante de lo que se toca (*eye-hand span*), y que el tamaño de ese margen se relaciona con la habilidad. Stenberg & Cross (2019, resumido en «Watch this space», *Cambridge*) muestran que añadir espacios/agrupaciones visuales a la notación mejora la precisión de lectura a primera vista.

**Implicación:** la anticipación en el mástil no es un adorno; debe ser **just-in-time**: información completa cuando el ataque está cerca y sólo indicios ligeros cuando falta más de un segundo, para no saturar la memoria de trabajo.

---

## 2. Representación espacial, cuerpo y mano izquierda

- **Elbert et al. (1995, *Science*)** estudiaron a 9 instrumentistas de cuerda (6 violines, 2 violonchelos y **1 guitarra**) y encontraron una mayor representación cortical de los dedos de la mano izquierda (2.º a 5.º) en comparación con no músicos; el tamaño se asociaba a la edad de inicio. La mano que pisa es el efector principal de la representación.
- La literatura de **encarnación de herramientas** (p. ej., Weser et al., 2021, *Topics in Cognitive Science*; revisiones de espacio peripersonal) muestra que el uso experto de una herramienta extiende el esquema corporal y el espacio peripersonal. El mástil es, funcionalmente, una extensión de la mano izquierda.
- **Shepard & Metzler (1971, *Science*)**: la rotación mental de objetos cuesta tiempo y recursos; la dificultad crece con el ángulo de rotación. En orientación espacial, la **congruencia** entre lo que se ve y la representación interna reduce el coste.
- La pedagogía de guitarra (CAGED, patrones de octavas, inlays en 3, 5, 7, 9, 12, 15, 17, 19, 21, 24) usa desde hace décadas **anclas espaciales** y **bloques de 4 trastes** como unidades de memoria.

**Decisiones integradas:**
- Se mantiene la vista de **primera persona**: cuerdas horizontales, 1.ª cuerda (Mi agudo) arriba, cejilla a la izquierda, igual que la tablatura. No hay que rotar nada.
- **Banda de posición de mano**: rectángulo translúcido que abarca 4 trastes calculado con las notas activas y las próximas 650 ms reales; debajo de cada traste se dibujan los **dedos 1–4** alineados al traste, y el dedo de la nota activa se resalta. Si sólo hay cuerdas al aire, la banda no aparece.
- La cabecera muestra `POS. n` y la digitación estimada (`7·F#4 d2`), con la aclaración de que es una heurística de ventana de posición, no digitación óptima.
- Inlays como anclas espaciales estables; 12 y 24 resaltados (doble punto).
- Grosor de cuerda creciente hacia la 6.ª y color estable por cuerda.

---

## 3. Memoria de trabajo, chunking y carga cognitiva

- **Cowan (2001, *Behavioral and Brain Sciences*)**: la capacidad de la memoria de trabajo sin estrategias de agrupamiento es de unos **4 chunks** (revisando el «7 ± 2» de Miller).
- **Chunking motor**: la práctica repetida agrupa secuencias en unidades que se disparan como un todo (revisión de Doyon et al., 2009, sobre ganglios basales y aprendizaje motor; literatura de secuencias motoras).
- **Teoría de la carga cognitiva** (Sweller, 1988; Ayres & Sweller, 2014): la instrucción debe reducir carga extrínseca; el **efecto de split-attention** aparece cuando hay que integrar mentalmente fuentes separadas (texto + diagrama) y se mitiga con integración espacial y codificación por color.
- **Efecto de reversión de la experticia** (Kalyuga et al.): la guía detallada que ayuda al novato se vuelve redundante y perjudicial para el experto.
- **Codificación dual** (Paivio): imagen + etiqueta verbal se recuerda mejor que cada una por separado.
- **Treisman & Gelade (1980)**: color, forma y movimiento se registran en paralelo de forma preatentiva cuando son pocos y consistentes; la conjunción de rasgos requiere atención.

**Decisiones integradas:**
- **Anticipación en 3 niveles**: lejano (>1,05 s reales) = sólo arco de cuenta atrás y punto tenue; medio (0,48–1,05 s) = número y forma; cerca (<0,48 s) = técnica completa (badges, bend, flechas de slide) y aterrizaje suave. Menos píxeles y menos opciones cuanto más lejos.
- **Perfiles**: *Aprender* (1,9 s de anticipación, banda de mano completa, leyenda, notas y digitación), *Estudiar* (1,4 s, banda sutil, pistas compactas) y *Pro* (1,1 s, sin banda de mano, sin leyenda, sin dígitos; sólo nota activa, siguiente ataque y técnicas; alto contraste y mínima tinta).
- **Guía decreciente** (*Completas → Medias → Mínimas → Solo audio*): reduce fantasmas, etiquetas, banda de mano y leyenda de forma escalonada; «Solo audio» deja únicamente la nota activa para forzar la escucha y la memoria.
- **Cabecera**: `POS. n · AHORA … · SIGUE … (técnica)` con un máximo de 3 notas activas; la leyenda permanece fija y cacheada.
- **Codificación dual**: cada técnica tiene forma + etiqueta además de color (armónico = rombo violeta; tap = doble anillo rosa + T; dead = ×; staccato = punto; acento = chevron; palm mute = barra + P.M.; let ring = halo discontinuo + L.R.; trill = traste alterno + tr; trémolo = ///; bend = cadena + flecha + ↑½/↑↓1; slide = arco ámbar + flecha).
- **Un solo movimiento dominante**: la chispa que viaja por el arco de la nota activa; el resto se mantiene estable.
- La leyenda inferior usa muestras visuales (línea sólida = misma cuerda, discontinua rosa = cambia de cuerda, mini-banda = mano/dedos) en lugar de sólo texto.

---

## 4. Tiempo real y sincronía audiovisual

- **ITU-R BT.1359-1**: la detectabilidad de desfases entre sonido e imagen ronda **+45 ms** (sonido adelantado) y **−125 ms** (imagen adelantada) en emisión; la aceptabilidad es más amplia. En instrumentos interactivos el margen debe ser mucho menor y sobre todo **estable**.
- El sistema de audio de GuitarBook usa un `setInterval` de 20 ms con lookahead de 250 ms sobre `AudioContext.currentTime` y un ancla de posición suavizada (`__gbAudio.smooth()`) que coincide con el reloj del scheduler. Cualquier tirón del hilo principal retrasa tanto el tick como la animación.

**Decisiones integradas (presupuesto de tiempo real):**
- **Dos canvases apilados**: `#gb-fret-bg` (diapasón, trastes, números, inlays, cuerdas base y leyenda) se pinta sólo al cambiar tamaño/DPR/perfil; `#gb-fret-canvas` (capa dinámica) se limpia y redibuja cada frame. Sin `shadowBlur`, sin gradientes nuevos por frame, colores `rgba` cacheados.
- **DPR con presupuesto** (~1,5 MP): en pantallas 2x/4K se limita el DPR para que el área de píxeles no explote.
- **Bucle rAF con tope ~60 fps** (no repinta a 120/144 Hz) y **modo adaptativo**: si el coste medio supera 6,5 ms, baja a ~30 fps para proteger el audio.
- **Cero lecturas de layout por frame**: `ResizeObserver` sobre el panel actualiza un tamaño pendiente que se aplica una sola vez.
- **Sondeos Wasm throttled**: revisión de pista/canción cada 160 ms (más evento `gb-plan`), `audioState` cada 140 ms (refresco inmediato al cambiar play/pausa), `smooth()` es JS puro.
- **Saltar repintados** cuando no hay notas en la ventana visible (silencios, percusión): sólo se actualiza la cabecera cuando cambia el segundo.
- **Ventanas en tiempo real**: la anticipación se define en segundos reales y se convierte a ms de canción multiplicando por la velocidad del transporte (`speed`), de modo que a 150 % no se acorta y a 50 % no se eterniza.
- **Calibración SYNC** (±150 ms en pasos de 5): desplaza la posición visual respecto al audio para compensar Bluetooth/HDMI/televisores.
- **Cuenta atrás y auto-tempo**: botón «▶ Cuenta» (un compás de clics sintetizados por el bus del metrónomo, luego play desde el inicio del loop o del compás) y subida automática de BPM (+2/+5/+10) al completar cada vuelta del loop A–B.
- **Loop A–B en el núcleo**: `TransportState` incorpora `loop_start_ms`/`loop_end_ms`; `advance` envuelve en el rango y `ToggleLoop`/`Play` saltan al inicio si la posición está fuera. El mástil exporta los compases desplegados (`P iniMs finMs`) para marcar A y B por compás.
- **`prefers-reduced-motion`**: sin chispa viajera, sin anillo de impacto, sin guiones en movimiento, vibrato estático y trill por fases; la información temporal esencial (arco que crece, cuenta atrás) se conserva.

---

## 5. Tabla hallazgo → decisión implementada

| Hallazgo (fuente) | Decisión en GuitarBook |
|---|---|
| Escuchar el instrumento propio activa regiones sensorimotoras selectivamente (Krishnan et al., 2018) | Modo **Tocar**: ducking 22 % o silencio de la pista seleccionada con `setTrackDuck` no persistente; chip Pista |
| Aprender una melodía crea reconocimiento audiomotor (Lahav et al., 2007; Bangert & Altenmüller, 2003) | Modo **Escuchar** (modelo auditivo, menos anticipación) y guía decreciente hasta **Solo audio** |
| Percepción del beat y codificación predictiva (Grahn & Brett, 2007; Vuust & Witek, 2014) | Anillo de cuenta atrás, arco que crece + chispa viajera, 60 fps estables, sin jank; cuenta atrás auditiva |
| Audiation notacional y lectura silenciosa (Brodsky et al., 2003) | Misma orientación que la tablatura; símbolos duales (forma + etiqueta + color) |
| Eye-hand span y agrupamiento visual (Sloboda, 1974; Stenberg & Cross, 2019) | Anticipación en 3 niveles; banda de posición de mano y arcos por cuerda |
| Representación cortical de dedos y encarnación de herramientas (Elbert et al., 1995; Weser et al., 2021) | Banda de 4 trastes + dedos **1 2 3 4** alineados al traste; dedo activo resaltado; `POS. n` y digitación en cabecera |
| Coste de la rotación mental (Shepard & Metzler, 1971) | Vista de primera persona: 1.ª cuerda arriba, cejilla a la izquierda, sin rotaciones |
| Memoria de trabajo ~4 chunks (Cowan, 2001) | Máximo 3 notas activas en la cabecera; fantasmas por niveles; sin ventana de canción completa |
| Carga cognitiva, split-attention y reversión de experticia (Sweller; Ayres & Sweller) | Perfiles Aprender/Estudiar/Pro; etiquetas junto a la nota; POP de ajustes con explicación; guía decreciente |
| Codificación dual y atención preatentiva (Paivio; Treisman & Gelade, 1980) | Color por cuerda + forma por técnica + badge; un movimiento dominante; paleta segura para daltonismo |
| Límites de sincronía audiovisual (ITU-R BT.1359-1) | Offset SYNC ±150 ms; animación anclada a `AudioContext.currentTime`; sin repintados pesados que retrasen el tick de audio |
| Accesibilidad vestibular/cognitiva (`prefers-reduced-motion`) | Modo calma automático sin movimiento no esencial |
| Chunking motor y práctica lenta (Doyon et al., 2009; literatura de práctica) | Loop A–B por compás con auto-tempo +2/+5/+10 BPM y cuenta atrás de un compás |

---

## 6. Validación realizada (no es un ensayo clínico)

- **Pruebas unitarias JS** (`node --test web/tests/fretboard.test.mjs`): 11 pruebas del modelo puro (parseo, enlaces, geometría, mano/dedos, niveles de anticipación con velocidad, perfiles/guía, loop A–B, calibración, auto-tempo, `sceneActive`).
- **Pruebas Blood**: core 12/12 (incluye loop A–B en el transporte), formats 6/6, sheet 2/2, fretboard 2/2 (incluye líneas `P` de compases).
- **Pruebas visuales en `lab.html`**: 18/18 (7 estructurales + 11 visuales por píxeles: nota activa, bend ámbar, armónico, tap, leyenda oculta en Pro, audio oculta fantasmas, orden lejos<medio<cerca, arco misma cuerda vs conector rosa, banda de mano/dedos, trill, repetición, y render de todos los casos × perfiles × guías).
- **Escenario interactivo LAB** (motor real con reloj/audio simulados): 59,9 fps, 1,95 ms por frame de media (máx 3,6 ms), 0 frames lentos en 2 s; perfil Pro, ducking, loop A–B con +5 BPM al volver, cuenta atrás y sync comprobados.
- **App real (Wasm)**: VER + ajustes + loop A–B real (0–4000 ms) + cuenta atrás + auto-tempo 240→250 BPM tras la vuelta, sin errores de consola; 2,8 ms de media con picos aislados durante cambios de política.

---

## 7. Límites y advertencias

- «Neurocorrecto» se usa como **marco de diseño informado por evidencia**, no como categoría clínica ni promesa de mejora del aprendizaje. No se ha realizado un estudio controlado de eficacia de esta interfaz concreta.
- Varios estudios son de percepción/neuroimagen con muestras pequeñas o músicos de conservatorio; la extrapolación a una app de estudio es razonada, no causal.
- La digitación mostrada (dedos 1–4) es una **heurística** de ventana de 4 trastes; no sustituye una digitación editorial ni tiene en cuenta alteraciones de afinación, cejillas complejas o pulsación híbrida.
- La calibración SYNC es un desplazamiento visual manual; no mide la latencia real del dispositivo de audio.
- No hay entrada de micrófono ni detección de lo que toca el usuario; el «modo Tocar» es una ayuda de reproducción, no un evaluador.
- El acoplamiento audio-motor es una guía para el diseño, no una regla que funcione igual en todas las personas (neurodiversidad, experiencia previa, discapacidad motriz o auditiva).

---

## 8. Referencias

- Ayres, P. & Sweller, J. (2014). The split-attention principle in multimedia learning. En Mayer, R. E. (Ed.), *The Cambridge Handbook of Multimedia Learning*.
- Bangert, M. & Altenmüller, E. (2003). Mapping perception to action in piano practice: a longitudinal DC-EEG study. *BMC Neuroscience*. https://dash.harvard.edu/bitstreams/7312037c-6324-6bd4-e053-0100007fdf3b/download
- Brodsky, W., Henik, A., Rubinstein, B.-S. & Zorman, M. (2003). Auditory imagery from musical notation in expert musicians. *Perception & Psychophysics*, 65, 602–612. https://pubmed.ncbi.nlm.nih.gov/12812282/
- Cowan, N. (2001). The magical number 4 in short-term memory: A reconsideration of mental storage capacity. *Behavioral and Brain Sciences*, 24(1), 87–114. https://doi.org/10.1017/S0140525X01003922
- Doyon, J., Bellec, P., Amsel, R., Penhune, V., Monchi, O., Carrier, J., Lehéricy, S. & Benali, H. (2009). Contributions of the basal ganglia and functionally related brain structures to motor learning. *Behavioural Brain Research*, 199, 61–75.
- Elbert, T., Pantev, C., Wienbruch, C., Rockstroh, B. & Taub, E. (1995). Increased cortical representation of the fingers of the left hand in string players. *Science*, 270(5234), 305–307.
- Grahn, J. A. & Brett, M. (2007). Rhythm and beat perception in motor areas of the brain. *Journal of Cognitive Neuroscience*, 19(5), 893–906. https://pubmed.ncbi.nlm.nih.gov/17488212/
- Herholz, S. C. & Zatorre, R. J. (2012). Musical training as a framework for brain plasticity: behavior, function, and structure. *Neuron*, 76(3), 486–502. https://pubmed.ncbi.nlm.nih.gov/23141061
- ITU-R BT.1359-1 (1998). *Relative timing of sound and vision for broadcasting*. https://www.itu.int/dms_pubrec/itu-r/rec/bt/R-REC-BT.1359-1-199811-I!!PDF-E.pdf
- Kalyuga, S., Ayres, P., Chandler, P. & Sweller, J. (2003). The expertise reversal effect. *Educational Psychologist*, 38(1), 23–31.
- Krishnan, S., Lima, C. F., Evans, S., Chen, S., Guldner, S., Yeff, H., Manly, T. & Scott, S. K. (2018). Beatboxers and guitarists engage sensorimotor regions selectively when listening to the instruments they can play. *Cerebral Cortex*, 28(11), 4063–4079. https://pmc.ncbi.nlm.nih.gov/articles/PMC6188551/
- Lahav, A., Saltoun, M. & Schlaug, G. (2007). Action representation of sound: audiomotor recognition network while listening to newly acquired actions. *Journal of Neuroscience*, 27(2), 308–314. https://pmc.ncbi.nlm.nih.gov/articles/PMC6672064/
- Münte, T. F., Altenmüller, E. & Jäncke, L. (2002). The musician's brain as a model of neuroplasticity. *Nature Reviews Neuroscience*, 3(6), 473–478. https://pubmed.ncbi.nlm.nih.gov/12042882
- Paivio, A. (1991). Dual coding theory: Retrospect and current status. *Canadian Journal of Psychology*, 45(3), 255–287.
- Shepard, R. N. & Metzler, J. (1971). Mental rotation of three-dimensional objects. *Science*, 171(3972), 701–703.
- Sloboda, J. A. (1974). The eye-hand span: An approach to the study of sight reading. *Psychology of Music*, 2(2), 4–10.
- Stenberg, N. & Cross, I. (2019). White spaces, music notation and the facilitation of sight-reading. *Scientific Reports*; y «Watch this space: primitive visual cues enhance sight-reading accuracy», Centre for Music and Science, Cambridge. https://cms.mus.cam.ac.uk/publications/duncan-ness-cross-watch-this-space
- Sweller, J. (1988). Cognitive load during problem solving: Effects on learning. *Cognitive Science*, 12(2), 257–285.
- Treisman, A. M. & Gelade, G. (1980). A feature-integration theory of attention. *Cognitive Psychology*, 12(1), 97–136.
- Vuust, P. & Witek, M. A. G. (2014). Rhythmic complexity and predictive coding: a novel approach to modeling rhythm and meter perception in music. *Frontiers in Psychology*, 5, 1111. https://www.frontiersin.org/journals/psychology/articles/10.3389/fpsyg.2014.01111/full
- Weser, V. (2021). Expertise in tool use promotes tool embodiment. *Topics in Cognitive Science*. https://onlinelibrary.wiley.com/doi/full/10.1111/tops.12538
- Zatorre, R. J., Chen, J. L. & Penhune, V. B. (2007). When the brain plays music: auditory–motor interactions in music perception and production. *Nature Reviews Neuroscience*, 8(7), 547–558. http://www.jessicagrahn.com/uploads/6/0/8/5/6085172/_zatorre_chen__penhune_-2007-_when_the_brain_plays_music-_auditory-motor_interactions_in_music_perception_and_production.pdf