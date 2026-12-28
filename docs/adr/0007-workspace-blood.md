# ADR 0007 — Paquetes del workspace Blood

- **Estado:** aceptado — revisado parcialmente por [ADR 0008](0008-revision-critica.md): ADR 0008 (4 paquetes en vez de 7)
- **Fecha:** 2026-12-27

## Decisión

Workspace Blood con paquetes de una sola responsabilidad y dependencias en una dirección:

```
guitarbook.model        Song, eventos musicales, unfold (sin E/S, sin UI)
guitarbook.formats.gp   adaptadores GP3–5 y GPX/GP   → model, zip, xml
guitarbook.formats.musicxml  adaptador MusicXML/MXL  → model, zip, xml
guitarbook.formats      registro + detección         → model + adaptadores
guitarbook.transport    estado, comandos, eventos, ClockSource
guitarbook.sheet        layout/engraving → árbol visual (sin backend) → model, transport
guitarbook.ui           vista MVU + backend ui.web   → sheet, transport, ui, ui.web
```

Reglas:

- `model` no importa nada del proyecto.
- Los adaptadores dependen de `model`; nunca de `sheet`, `transport` ni `ui`.
- `transport` no depende de `sheet` ni de `ui`.
- La UI es la única capa que conoce el backend de dibujo.
- Efectos vía `needs`/`provide` (`std.sys.Fs` para leer archivos, `ClockSource` para tiempo):
  los tests usan `MemFs` y reloj determinista.
