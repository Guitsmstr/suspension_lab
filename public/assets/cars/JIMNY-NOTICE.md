# Jimny asset provenance and licence

`jimny_body.glb` and `jimny_wheels.glb` are original procedural Blender models authored for Suspension Lab (E2-S8). They contain no imported geometry, scans, commercial assets, logos or generative-service output.

- Body: [`scripts/jimny_build.py`](../../../scripts/jimny_build.py) builds `modeling/cars/jimny.blend`.
- Wheels and rigid axles: [`scripts/jimny_wheels_build.py`](../../../scripts/jimny_wheels_build.py) builds `modeling/cars/jimny_wheels.blend`.
- [`scripts/jimny_export.py`](../../../scripts/jimny_export.py) exports the two GLBs, following the Kwid's headless export convention. The intermediate Blender files are not shipped.

Both GLBs are original work by the project author, all rights reserved, same terms as the rest of this repository. No separate asset licence or third-party generator terms apply. See [ADR D26](../../../docs/decisions.md#d26--jimny-asset-procedural-blender-build-via-mcp-fitted-shell-loader--16-mb--2026-12-08--accepted).
