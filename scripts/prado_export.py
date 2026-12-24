"""Prado assets: `prado.blend` -> `prado_body.glb`, `prado_wheels.blend` -> `prado_wheels.glb`.

Headless, same contract as `scripts/jimny_export.py` (E2-S19). The .blend
files are intermediate and untracked: they are written by
`scripts/prado_build.py` and `scripts/prado_wheels_build.py`, opened here
read-only, and nothing is saved back.

Body: already in the game frame after the glTF Y-up conversion (X = width with
the car's left at +X, Y = up, Z = length with the nose at +Z, origin at the settled
centre of mass, ground at y = -0.74). All zones are joined into one mesh with
one primitive per material; normals, no texture coordinates, no images.

Wheels: `Wheel_*` and `Hub_*` centred on their own box with identity rotation;
the two hub meshes and the tyre are shared between nodes, so each is stored
once. `Caliper_*` and `Axle_R` keep their origin on the axle.

After writing, the file is read again and its nodes, bounds, triangle count
and size are printed and checked against the budgets of the story.

Usage:
    BLENDER=/Applications/Blender.app/Contents/MacOS/Blender
    $BLENDER -b --factory-startup --python-exit-code 1 --python scripts/prado_build.py
    $BLENDER -b --factory-startup --python-exit-code 1 --python scripts/prado_wheels_build.py
    $BLENDER -b --factory-startup --python-exit-code 1 --python scripts/prado_export.py [-- --blends DIR] [--out DIR] [--inspect]
"""

import json
import struct
import sys
from pathlib import Path

import bpy
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
ARGV = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def option(name, default):
    return Path(ARGV[ARGV.index(name) + 1]) if name in ARGV else default


BLENDS = option("--blends", ROOT / "modeling" / "cars")
OUT = option("--out", ROOT / "public" / "assets" / "cars")
BUDGET = {"prado_body.glb": 1_300_000, "prado_wheels.glb": 450_000}
GROUND = -0.74
WHEEL_NODES = [f"{p}_{s}" for p in ("Wheel", "Hub", "Caliper") for s in ("FL", "FR", "RL", "RR")] + ["Axle_R"]


def write(path):
    bpy.ops.export_scene.gltf(
        filepath=str(path), export_format="GLB", use_selection=False, export_yup=True,
        export_materials="EXPORT", export_image_format="AUTO", export_texcoords=False,
        export_normals=True, export_animations=False, export_skins=False, export_morph=False,
    )
    print("EXPORTED", path)


def pack_normals(path):
    """Store normals as normalised 16-bit integers (KHR_mesh_quantization):
    a third less vertex data, no visible change, no node transform needed."""
    data = path.read_bytes()
    n = struct.unpack_from("<I", data, 12)[0]
    gltf = json.loads(data[20:20 + n])
    blob = data[20 + n + 8:]
    normals = {p["attributes"]["NORMAL"] for m in gltf["meshes"] for p in m["primitives"]}
    used = {}
    for i, a in enumerate(gltf["accessors"]):
        used.setdefault(a["bufferView"], []).append(i)
    out = bytearray()
    for k, view in enumerate(gltf["bufferViews"]):
        raw = blob[view.get("byteOffset", 0):view.get("byteOffset", 0) + view["byteLength"]]
        if used.get(k) and set(used[k]) <= normals:
            assert len(used[k]) == 1
            a = gltf["accessors"][used[k][0]]
            v = np.frombuffer(raw, "<f4", a["count"] * 3).reshape(-1, 3)
            q = np.zeros((len(v), 4), "<i2")
            q[:, :3] = np.round(np.clip(v, -1, 1) * 32767)
            raw = q.tobytes()
            a.update(componentType=5122, normalized=True)
            a.pop("min", None), a.pop("max", None)
            view["byteStride"] = 8
        out += b"\0" * (-len(out) % 4)
        view["byteOffset"], view["byteLength"] = len(out), len(raw)
        out += raw
    out += b"\0" * (-len(out) % 4)
    gltf["buffers"] = [{"byteLength": len(out)}]
    for key in ("extensionsUsed", "extensionsRequired"):
        gltf[key] = sorted({*gltf.get(key, []), "KHR_mesh_quantization"})
    head = json.dumps(gltf, separators=(",", ":")).encode()
    head += b" " * (-len(head) % 4)
    path.write_bytes(struct.pack("<III", 0x46546C67, 2, 28 + len(head) + len(out)) + struct.pack("<II", len(head), 0x4E4F534A) + head
                     + struct.pack("<II", len(out), 0x004E4942) + bytes(out))


def export_body():
    bpy.ops.wm.open_mainfile(filepath=str(BLENDS / "prado.blend"))
    parts = sorted((o for o in bpy.data.objects if o.type == "MESH"), key=lambda o: o.name)
    for o in [o for o in bpy.data.objects if o.type != "MESH"]:
        bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts:
        o.select_set(True)
    body = bpy.data.objects["Paint"]
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.join()
    body.name = body.data.name = "Body"
    write(OUT / "prado_body.glb")
    pack_normals(OUT / "prado_body.glb")


def export_wheels():
    bpy.ops.wm.open_mainfile(filepath=str(BLENDS / "prado_wheels.blend"))
    names = sorted(o.name for o in bpy.data.objects)
    assert names == sorted(WHEEL_NODES), names
    write(OUT / "prado_wheels.glb")


def inspect(path):
    data = path.read_bytes()
    assert struct.unpack_from("<I", data, 0)[0] == 0x46546C67, f"{path} is not a GLB"
    gltf = json.loads(data[20:20 + struct.unpack_from("<I", data, 12)[0]])
    acc = gltf["accessors"]
    tris = drawn = verts = 0
    for k, m in enumerate(gltf["meshes"]):
        n = sum(acc[p["indices"]]["count"] // 3 for p in m["primitives"])
        tris += n
        verts += sum(acc[p["attributes"]["POSITION"]]["count"] for p in m["primitives"])
        drawn += n * sum(1 for q in gltf["nodes"] if q.get("mesh") == k)
    lo, hi = [1e9] * 3, [-1e9] * 3
    for n in gltf["nodes"]:
        t = n.get("translation", [0, 0, 0])
        for p in gltf["meshes"][n["mesh"]]["primitives"]:
            a = acc[p["attributes"]["POSITION"]]
            for i in range(3):
                lo[i], hi[i] = min(lo[i], a["min"][i] + t[i]), max(hi[i], a["max"][i] + t[i])
    print("INSPECT %s  %d bytes  vertices %d  triangles %d (drawn %d)" % (path.name, len(data), verts, tris, drawn))
    print("INSPECT   nodes", sorted(n["name"] for n in gltf["nodes"]))
    print("INSPECT   materials", sorted(m["name"] for m in gltf["materials"]), "extensions", gltf.get("extensionsUsed", []))
    print("INSPECT   bounds x %.3f..%.3f  y %.3f..%.3f  z %.3f..%.3f  top above ground %.3f" % (lo[0], hi[0], lo[1], hi[1], lo[2], hi[2], hi[1] - GROUND))
    assert not gltf.get("images"), "no textures expected"
    if "body" in path.name:
        assert len(gltf["meshes"]) == 1 and abs(lo[0] + hi[0]) < 1e-3, "one centred mesh expected"
    assert len(data) <= BUDGET[path.name], f"{path.name} is over its budget of {BUDGET[path.name]} bytes"


def main():
    if "--inspect" not in ARGV:
        OUT.mkdir(parents=True, exist_ok=True)
        export_body()
        export_wheels()
    for name in BUDGET:
        inspect(OUT / name)


main()
