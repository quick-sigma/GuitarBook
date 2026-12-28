# ADR 0001 — Hexagonal, adaptadores por formato y modelo canónico

- **Estado:** aceptado
- **Fecha:** 2026-12-27

## Contexto

Necesitamos abrir archivos de Guitar Pro y MusicXML sin editarlos. Cada formato es propietario
o distinto; la UI y la reproducción no deben conocer ninguno.

## Decisión

Aplicar **Ports & Adapters (Arquitectura Hexagonal)**:

1. Un **modelo canónico** `Song` en el núcleo (`guitarbook.model`), sin dependencias de E/S ni UI.
2. Un **adaptador** por formato (patrón Adapter) que implementa el puerto de importación
   (`TabParser`: `bytes → Song` + errores tipados).
3. Un **registro** (Registry/Factory) que elige el adaptador por *magic bytes* y extensión.
   Como los formatos se conocen en compilación, basta un `enum TabFormat` + `match`; no hay
   plugins dinámicos.
4. La UI y el transporte dependen solo del núcleo y de puertos.

## Consecuencias

- Añadir un formato = añadir un paquete adaptador y una variante al enum; nada más cambia.
- El núcleo se testea con canciones construidas en memoria, sin archivos reales.
- Los conectores nunca hablan entre sí ni con la UI.
