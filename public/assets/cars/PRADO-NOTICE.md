# Prado asset provenance and licence

`prado_body.glb` and `prado_wheels.glb` (E2-S19) and `prado_cabin.glb` (E2-S20) are original procedural Blender models authored for Suspension Lab. They contain no imported geometry, scans, commercial assets, textures, photographs or generative-service output.

- Body: [`scripts/prado_build.py`](../../../scripts/prado_build.py) builds `modeling/cars/prado.blend`.
- Wheels, brakes and rear axle: [`scripts/prado_wheels_build.py`](../../../scripts/prado_wheels_build.py) builds `modeling/cars/prado_wheels.blend`.
- [`scripts/prado_export.py`](../../../scripts/prado_export.py) exports these two GLBs and checks their size. The intermediate Blender files are not shipped.
- Cabin: [`scripts/prado_cabin_build.py`](../../../scripts/prado_cabin_build.py) builds and exports `prado_cabin.glb` in one step, with the builders of [`scripts/cabin_kit.py`](../../../scripts/cabin_kit.py). The instruments, the centre screen and the printed signs are drawn by the game ([`pradoCluster.ts`](../../../src/render/pradoCluster.ts), [`pradoCabin.ts`](../../../src/render/pradoCabin.ts)); their icons are original.

The scripts run in headless Blender without other inputs. The shape was measured by eye and by calibrated camera on pictures and data sheets published by Toyota (listed in the [reference survey](../../../docs/specs/e2-s19-prado/research.md)). For the cabin, press and road-test photographs of the interior served as reference for proportions only. None of those pictures is in this repository. The word marks on the grille, tailgate, plates and steering wheel are drawn from plain strokes to identify the vehicle; Toyota, Land Cruiser and Prado are trademarks of their owner, who has no part in this project. The oval emblem is not reproduced.

The GLBs are original work by the project author, all rights reserved, same terms as the rest of this repository. No separate asset licence or third-party generator terms apply. See [ADR D59](../../../docs/decisions.md#d59--prado-250-panels-computed-from-measured-curves-normals-in-16-bits--2026-12-23--accepted).
