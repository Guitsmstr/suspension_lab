"""Ruedas del Kwid: `kwid.blend` -> `kwid_wheels.glb` (lo que carga el juego).

Fuentes (sin versionar, ver D12): `modeling/cars/kwid_wheels.blend` ->
`kwid_wheels.glb` y `modeling/cars/kwid_outsider.blend` -> `kwid_body.glb`.
Ruedas: toma `Wheel_FL/FR/RL/RR` (neumatico) y `Hub_FL/FR/RL/RR` (rin) y
genera mallas frescas centradas en su caja (rin y neumatico concentricos),
con transformadas identidad. Sin rotar: el exportador pasa a Y-up y el
cargador (`loadKwidShell` en `src/render/sportBody.ts`) rota -90 sobre Y al
frame del juego, escala al diametro fisico y cuelga cada pieza de su buje.

Carroceria (`--body`): el .blend ya esta en el frame del juego (X=ancho,
Y=arriba, Z=largo, origen en el CdM, suelo en y=-0.557); se exporta todo
malla salvo `Proxy_*`, con normales y sin UVs, sin retransformar.

No modifica el .blend (trabaja sobre copias en memoria).

Uso:
    BLENDER=/Applications/Blender.app/Contents/MacOS/Blender
    $BLENDER -b --python scripts/kwid_wheels_export.py            # kwid_wheels.glb
    $BLENDER -b --python scripts/kwid_wheels_export.py -- --body  # kwid_body.glb
"""

import sys
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "modeling" / "cars" / ("kwid_outsider.blend" if "--body" in sys.argv else "kwid_wheels.blend")
OUT = ROOT / "public" / "assets" / "cars" / "kwid_wheels.glb"
BODY_OUT = ROOT / "public" / "assets" / "cars" / "kwid_body.glb"
WANT_BODY = "--body" in sys.argv

PARTS = [f"{p}_{s}" for s in ("FL", "FR", "RL", "RR") for p in ("Wheel", "Hub")]

bpy.ops.wm.open_mainfile(filepath=str(SRC))
bpy.context.view_layer.update()

if WANT_BODY:
    # kwid_outsider.blend is already authored in the game frame: after the
    # glTF exporter's Y-up conversion the body has X = width, Y = up,
    # Z = length (nose +Z), origin at the CoM, ground at y = -0.557 (settled
    # CoM, design 4.1). No re-transform here. Every mesh except `Proxy_*`
    # is exported; normals ON (they carry the paint smoothing), no UVs.
    for o in [o for o in bpy.data.objects if o.type != "MESH" or o.name.startswith("Proxy_")]:
        bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.export_scene.gltf(
        filepath=str(BODY_OUT),
        use_selection=False,
        export_yup=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_texcoords=False,
        export_normals=True,
        export_apply=True,
    )
    print("EXPORTADO", BODY_OUT)
    raise SystemExit(0)

fresh = []
for name in PARTS:
    src = bpy.data.objects.get(name)
    assert src is not None and src.type == "MESH", f"falta {name} en kwid_wheels.blend (ver LEEME)"
    ws = [src.matrix_world @ v.co for v in src.data.vertices]
    lo = Vector((min(c.x for c in ws), min(c.y for c in ws), min(c.z for c in ws)))
    hi = Vector((max(c.x for c in ws), max(c.y for c in ws), max(c.z for c in ws)))
    bc = (lo + hi) / 2
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(w - bc) for w in ws], [], [tuple(p.vertices) for p in src.data.polygons])
    me.update()
    for mat in src.data.materials:
        me.materials.append(mat)
    for poly_src, poly_dst in zip(src.data.polygons, me.polygons):
        poly_dst.material_index = poly_src.material_index
        poly_dst.use_smooth = poly_src.use_smooth
    ob = bpy.data.objects.new(name + "_fresh", me)
    bpy.context.scene.collection.objects.link(ob)
    fresh.append((name, ob))

for o in [o for o in bpy.data.objects if o.name not in PARTS and not o.name.endswith("_fresh")]:
    bpy.data.objects.remove(o, do_unlink=True)
for name, ob in fresh:
    stale = bpy.data.objects.get(name)
    if stale is not None and stale is not ob:
        bpy.data.objects.remove(stale, do_unlink=True)
    ob.name = name

bpy.ops.export_scene.gltf(
    filepath=str(OUT),
    use_selection=False,
    export_materials="EXPORT",
    export_image_format="AUTO",
)
print("EXPORTADO", OUT, "objetos:", sorted(name for name, _ in fresh))
