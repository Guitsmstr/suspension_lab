# Prado asset provenance and licence

`prado_body.glb` and `prado_wheels.glb` are original procedural Blender models authored for Suspension Lab (E2-S19). They contain no imported geometry, scans, commercial assets, textures, photographs or generative-service output.

- Body: [`scripts/prado_build.py`](../../../scripts/prado_build.py) builds `modeling/cars/prado.blend`.
- Wheels, brakes and rear axle: [`scripts/prado_wheels_build.py`](../../../scripts/prado_wheels_build.py) builds `modeling/cars/prado_wheels.blend`.
- [`scripts/prado_export.py`](../../../scripts/prado_export.py) exports the two GLBs and checks their size. The intermediate Blender files are not shipped.

The three scripts run in headless Blender without other inputs. The shape was measured by eye and by calibrated camera on pictures and data sheets published by Toyota (listed in the [reference survey](../../../docs/specs/e2-s19-prado/research.md)). Those pictures are not in this repository. The word marks on the grille, tailgate and plates are drawn from plain strokes to identify the vehicle; Toyota, Land Cruiser and Prado are trademarks of their owner, who has no part in this project. The oval emblem is not reproduced.

Both GLBs are original work by the project author, all rights reserved, same terms as the rest of this repository. No separate asset licence or third-party generator terms apply. See [ADR D59](../../../docs/decisions.md#d59--prado-250-panels-computed-from-measured-curves-normals-in-16-bits--2026-12-23--accepted).
