"""Jimny assets: `jimny.blend` -> `jimny_body.glb`, `jimny_wheels.blend` -> `jimny_wheels.glb`.

Headless, mirrors `scripts/kwid_wheels_export.py` (design 9.3, ADR D26).

Sources (untracked, D12): `modeling/cars/jimny.blend` (built by
`scripts/jimny_build.py`) and `modeling/cars/jimny_wheels.blend` (built by
`scripts/jimny_wheels_build.py`). The .blend files are opened read-only:
every change happens on in-memory copies and nothing is saved.

Body (`--body`): the .blend is already in the game frame after the glTF
Y-up conversion (X = width, Y = up, Z = length with the nose at +Z, origin at
the settled CoM, ground at y = -0.65). Every mesh except `Proxy_*` is
joined into one mesh (one primitive per material) and exported with normals,
without UVs or textures, without re-transforming.

Wheels (default): `Wheel_*` (tyre) and `Hub_*` (steel wheel, face inward as
in the Kwid file; the loader flips it) become fresh meshes centred on their
own bounding box with identity transforms, exactly like the Kwid wheels.
`Axle_F` / `Axle_R` keep their origin on the axle centre (the hub line): the
differential housing makes their bounding box asymmetric, so re-centring on
the box would move the tube off the hubs. The loader (`loadJimnyShell` in
`src/render/sportBody.ts`) rotates -90 deg about Y into the game frame.

`--inspect` (or after every export) parses the written GLB and prints the
node names, materials, game-frame bounds, the housing-bottom offset of each
axle and the payload size (the T10 validator inspection, design 9.3).

Usage:
    BLENDER=/Applications/Blender.app/Contents/MacOS/Blender
    $BLENDER -b --factory-startup --python scripts/jimny_export.py            # jimny_wheels.glb
    $BLENDER -b --factory-startup --python scripts/jimny_export.py -- --body  # jimny_body.glb
    $BLENDER -b --factory-startup --python scripts/jimny_export.py -- --inspect
"""

import json
import struct
import sys
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parent.parent
CARS = ROOT / "modeling" / "cars"
OUT_DIR = ROOT / "public" / "assets" / "cars"
BODY_SRC, BODY_OUT = CARS / "jimny.blend", OUT_DIR / "jimny_body.glb"
WHEELS_SRC, WHEELS_OUT = CARS / "jimny_wheels.blend", OUT_DIR / "jimny_wheels.glb"

ARGV = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
WANT_BODY = "--body" in ARGV
ONLY_INSPECT = "--inspect" in ARGV

CENTRED = [f"{p}_{s}" for s in ("FL", "FR", "RL", "RR") for p in ("Wheel", "Hub")]
AXLES = ["Axle_F", "Axle_R"]
BRANDING = ("logo", "badge", "emblem", "text", "font", "suzuki", "jimny")


def export_body():
    bpy.ops.wm.open_mainfile(filepath=str(BODY_SRC))
    for o in [o for o in bpy.data.objects if o.type != "MESH" or o.name.startswith("Proxy_")]:
        bpy.data.objects.remove(o, do_unlink=True)
    # One mesh, one primitive per material zone: the part count of the source
    # never reaches the draw-call budget (each part would also redraw in the shadow pass).
    parts = sorted(bpy.data.objects, key=lambda o: o.name)
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = bpy.data.objects["Body"]
    bpy.ops.object.join()
    bpy.ops.export_scene.gltf(
        filepath=str(BODY_OUT),
        export_format="GLB",
        use_selection=False,
        export_yup=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_texcoords=False,
        export_normals=True,
        export_apply=True,
    )
    print("EXPORTED", BODY_OUT)


def fresh_copy(src, origin):
    """Fresh mesh with world vertices relative to `origin`, identity rotation and
    scale, placed at `origin` (materials and smoothing preserved)."""
    ws = [src.matrix_world @ v.co for v in src.data.vertices]
    me = bpy.data.meshes.new(src.name)
    me.from_pydata([tuple(w - origin) for w in ws], [], [tuple(p.vertices) for p in src.data.polygons])
    me.update()
    for mat in src.data.materials:
        me.materials.append(mat)
    for ps, pd in zip(src.data.polygons, me.polygons):
        pd.material_index = ps.material_index
        pd.use_smooth = ps.use_smooth
    ob = bpy.data.objects.new(src.name + "_fresh", me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def export_wheels():
    bpy.ops.wm.open_mainfile(filepath=str(WHEELS_SRC))
    bpy.context.view_layer.update()
    fresh = []
    for name in CENTRED + AXLES:
        src = bpy.data.objects.get(name)
        assert src is not None and src.type == "MESH", f"{name} missing in jimny_wheels.blend"
        if name in AXLES:
            # Axle centre on the hub line: the object origin, never the box centre.
            origin = src.matrix_world.translation.copy()
            ob = fresh_copy(src, origin)
            ob.location = origin
        else:
            ws = [src.matrix_world @ v.co for v in src.data.vertices]
            lo = Vector((min(c.x for c in ws), min(c.y for c in ws), min(c.z for c in ws)))
            hi = Vector((max(c.x for c in ws), max(c.y for c in ws), max(c.z for c in ws)))
            ob = fresh_copy(src, (lo + hi) / 2)
        fresh.append((name, ob))
    keep = {ob.name for _, ob in fresh}
    for o in [o for o in bpy.data.objects if o.name not in keep]:
        bpy.data.objects.remove(o, do_unlink=True)
    for name, ob in fresh:
        ob.name = name
    bpy.ops.export_scene.gltf(
        filepath=str(WHEELS_OUT),
        export_format="GLB",
        use_selection=False,
        export_yup=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_texcoords=False,
        export_normals=True,
    )
    print("EXPORTED", WHEELS_OUT, "objects:", sorted(n for n, _ in fresh))


def read_glb(path):
    data = path.read_bytes()
    magic, _ver, _len = struct.unpack_from("<III", data, 0)
    assert magic == 0x46546C67, f"{path} is not a GLB"
    clen, _ctype = struct.unpack_from("<II", data, 12)
    return json.loads(data[20:20 + clen]), len(data)


def node_bounds(gltf, node):
    acc = gltf["accessors"]
    mesh = gltf["meshes"][node["mesh"]]
    lo = [min(acc[p["attributes"]["POSITION"]]["min"][k] for p in mesh["primitives"]) for k in range(3)]
    hi = [max(acc[p["attributes"]["POSITION"]]["max"][k] for p in mesh["primitives"]) for k in range(3)]
    t = node.get("translation", [0.0, 0.0, 0.0])
    return lo, hi, t


def inspect(path, wheels):
    """Validator inspection of a written GLB (design 9.3 / 9.5)."""
    gltf, size = read_glb(path)
    names = [n.get("name", "?") for n in gltf["nodes"]]
    mats = sorted(m.get("name", "?") for m in gltf.get("materials", []))
    tris = 0
    for m in gltf["meshes"]:
        for p in m["primitives"]:
            tris += gltf["accessors"][p["indices"]]["count"] // 3
    print("INSPECT %s  %d bytes  nodes %d  triangles %d" % (path.name, size, len(names), tris))
    print("INSPECT   nodes", sorted(names))
    print("INSPECT   materials", mats)
    print("INSPECT   images %d  textures %d  extensions %s" % (
        len(gltf.get("images", [])), len(gltf.get("textures", [])), gltf.get("extensionsUsed", [])))
    hits = [n for n in names + mats if any(b in n.lower() for b in BRANDING)]
    print("INSPECT   branding/text nodes:", hits if hits else "none")
    lo, hi = [1e9] * 3, [-1e9] * 3
    for n in gltf["nodes"]:
        if "mesh" not in n:
            continue
        a, b, t = node_bounds(gltf, n)
        for k in range(3):
            lo[k] = min(lo[k], a[k] + t[k])
            hi[k] = max(hi[k], b[k] + t[k])
        if wheels and n["name"].startswith("Axle_"):
            print("INSPECT   %s origin (glTF) %s  housing bottom %.4f below the axle centre  span z %.4f..%.4f" % (
                n["name"], [round(c, 4) for c in t], -a[1], a[2], b[2]))
    print("INSPECT   bounds x %.4f..%.4f  y %.4f..%.4f  z %.4f..%.4f" % (lo[0], hi[0], lo[1], hi[1], lo[2], hi[2]))
    if not wheels:
        ground = -0.65
        print("INSPECT   size: width incl. mirrors %.4f (R48 1.645 over the flares: jimny_build.py --readback)  height %.4f above ground (R48 1.720)  length incl. spare %.4f (R48 3.645)" % (
            hi[0] - lo[0], hi[1] - ground, hi[2] - lo[2]))
    return size


def main():
    if not ONLY_INSPECT:
        if WANT_BODY:
            export_body()
        else:
            export_wheels()
    total = 0
    for path, wheels in ((BODY_OUT, False), (WHEELS_OUT, True)):
        if path.exists():
            total += inspect(path, wheels)
    print("INSPECT total payload %d bytes (%.3f MB, budget 1.6 MB)" % (total, total / 1e6))


main()
