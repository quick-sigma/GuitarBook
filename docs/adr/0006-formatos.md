# ADR 0006 — Formatos soportados

- **Estado:** aceptado
- **Fecha:** 2026-12-27

## Decisión

| Formato | Contenedor | Parser | Prioridad |
|---|---|---|---|
| Guitar Pro 3/4/5 (`.gp3`–`.gp5`) | binario propietario (`FICHIER GUITAR PRO`) | adaptador binario propio | 1 |
| Guitar Pro 6 (`.gpx`) | ZIP con XML | `pkg/zip` + `pkg/xml` | 1 |
| Guitar Pro 7/8 (`.gp`) | ZIP con XML | `pkg/zip` + `pkg/xml` | 2 |
| MusicXML (`.musicxml`, `.xml`, `.mxl`) | XML / ZIP+XML | `pkg/zip` + `pkg/xml` | 1 |

- **Fuera de alcance:** tablatura ASCII (decodificarla es poco fiable y no aporta al modelo
  canónico).
- **Detección:** por *magic bytes* (cabecera GP, `PK\x03\x04` ZIP, `<?xml`) y extensión como pista.
- **Errores tipados** por adaptador: `UnsupportedFormat`, `CorruptFile`, `UnsupportedFeature`.
- El archivo nunca se modifica; no hay escritura.

## Consecuencias

- Cada adaptador publica su tabla de características soportadas y se prueba con archivos reales.
- GP3–5 es el de mayor esfuerzo (binario, little-endian, versiones 3/4/5 con diferencias).
