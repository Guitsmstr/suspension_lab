"""Building blocks shared by the cabins seen from the driver's seat (E2-S18, E2-S20).

Frame: +X = the car's left, -Y = forward, Z = up; `h` is height above `road`,
which a car sets before building. Primitives come from `jimny_build.py`. Every
vertex carries its ambient occlusion as a grey colour, and the export is packed
into bytes that three.js reads natively.
"""

import json
import math
import struct

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import tessellate_polygon

import jimny_build as jb
from jimny_build import Part, box, prism_x, revolve_y, round_poly

road = 0.0  # height of the road in the frame of the car
MAX_EDGE = 0.14  # longest edge, so the occlusion has vertices to live on
AO_RAYS, AO_REACH = 48, 0.55


def Z(h):
    return h + road


# ---------------------------------------------------------------------------
# Solids and surfaces
# ---------------------------------------------------------------------------
def finish(ob, radius=0.0, segments=2, angle=40):
    """Rounds the edges, splits long ones and keeps the big faces flat."""
    if radius:
        jb.bevel(ob, radius, segments, 30)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    while True:
        long = [e for e in bm.edges if e.calc_length() > MAX_EDGE]
        if not long:
            break
        bmesh.ops.subdivide_edges(bm, edges=long, cuts=1, use_grid_fill=True)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bm.to_mesh(ob.data)
    bm.free()
    jb.weighted_normals(ob, angle)
    return ob


def rbox(x0, x1, y0, y1, h0, h1, mat, r=0.006, seg=2):
    return finish(Part("Box").add(box(*sorted((x0, x1)), y0, y1, Z(h0), Z(h1)), mat).build(), r, seg)


def beam(profile, x0, x1, mat, r=0.008, seg=2):
    """A (y, h) section run across the car."""
    return finish(Part("Beam").add(prism_x([(y, Z(h)) for y, h in profile], *sorted((x0, x1))), mat).build(), r, seg)


def slab(outline, y0, y1, mat, r=0.003, seg=2):
    """A (x, h) outline given thickness along the car."""
    n = len(outline)
    v = [(x, y, Z(h)) for y in (y0, y1) for x, h in outline]
    f = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))]
    f += [(i, n + i, n + (i + 1) % n, (i + 1) % n) for i in range(n)]
    return finish(Part("Slab").add((v, f), mat).build(), r, seg)


def rect(x0, x1, h0, h1):
    return [(x0, h0), (x1, h0), (x1, h1), (x0, h1)]


def slab_side(s, outline, x0, x1, mat, r):
    """A (y, h) outline given thickness across the car, with rounded corners."""
    pts = round_poly(outline, r, 4)
    return finish(Part("Side").add(prism_x([(y, Z(h)) for y, h in pts], *sorted((s * x0, s * x1))), mat).build(), 0.003)


def lathe(profile, x, y, h, mat, n=32, smooth=35):
    """(radius, towards the driver) points turned about the car's long axis."""
    return Part("Lathe").add(revolve_y(profile, n, (x, y, Z(h))), mat).build(smooth_angle=smooth)


def strip(rings, mat, smooth=50):
    """Open surface through rows of points of equal length."""
    n = len(rings[0])
    faces = [(i * n + j, i * n + j + 1, (i + 1) * n + j + 1, (i + 1) * n + j)
             for i in range(len(rings) - 1) for j in range(n - 1)]
    return Part("Strip").add(([p for r in rings for p in r], faces), mat).build(recalc=False, smooth_angle=smooth)


def cushion(spine, half, thick, mat, x=0.0, wing=0.0, r=0.04, seg=28, rows=7):
    """Upholstered pad. `spine`: (y, h) down the middle of the face one sits on, from the front
    of the seat to the back and up; `half`: half its width at every point; `wing`: raised sides."""
    pts = [Vector(p) for p in spine]
    at = [0.0]
    for a, b in zip(pts, pts[1:]):
        at.append(at[-1] + (b - a).length)
    cap = [(r * (1 - math.cos(a)), r * (1 - math.sin(a))) for a in (0, 0.45, 0.95, math.pi / 2)]
    stations = cap + [(r + (at[-1] - 2 * r) * k / rows, 0.0) for k in range(1, rows)] + [(at[-1] - s, i) for s, i in reversed(cap)]

    def along(values, s):
        k = min(sum(s > a for a in at[1:]), len(at) - 2)
        t = (s - at[k]) / (at[k + 1] - at[k])
        return values[k] * (1 - t) + values[k + 1] * t
    verts = []
    for s, inset in stations:
        mid = along(pts, s)
        # The tangent over a short way keeps the pad smooth at the points of its spine.
        t = (along(pts, min(s + 0.05, at[-1])) - along(pts, max(s - 0.05, 0.0))).normalized()
        w = along(half, s)
        for k in range(seg):
            a = 2 * math.pi * (k + 0.5) / seg
            across, out = (math.copysign(abs(v) ** 0.45, v) for v in (math.cos(a), math.sin(a)))
            raised = wing * max(out, 0) * smooth(0.6, 0.85, abs(across))
            d = out * (thick / 2 - inset) - thick / 2 + raised
            verts.append((x + across * (w - inset), mid.x - t.y * d, Z(mid.y + t.x * d)))
    n = len(stations)
    faces = [(i * seg + k, i * seg + (k + 1) % seg, (i + 1) * seg + (k + 1) % seg, (i + 1) * seg + k)
             for i in range(n - 1) for k in range(seg)]
    faces += [tuple(range(seg)), tuple(range((n - 1) * seg, n * seg))]
    return Part("Cushion").add((verts, faces), mat).build(smooth_angle=60)


def lined(fn, outer, hole, mat, inner, glass, eye):
    """Inside of a wall with a window. `fn(u, h, off)` maps the wall; the lining lies `inner`
    from the skin and its reveal runs out to the pane at `glass`. `eye`: any point in the cabin."""
    flat = outer + hole
    verts = [Vector(fn(u, h, inner)) for u, h in flat] + [Vector(fn(u, h, glass)) for u, h in hole]
    faces = [tuple(f) for f in tessellate_polygon([[(u, h, 0) for u, h in ring] for ring in (outer, hole)])]
    n, m = len(outer), len(hole)
    sides = [(n + k, n + (k + 1) % m, n + m + (k + 1) % m, n + m + k) for k in range(m)]
    middle = sum(verts[n + m:], Vector()) / m

    def facing(face, point):
        a, b, c = (verts[i] for i in face[:3])
        return face if (b - a).cross(c - a).dot(Vector(point) - a) > 0 else face[::-1]
    faces = [facing(f, eye) for f in faces] + [facing(f, middle) for f in sides]
    return finish(Part("Lined").add((verts, faces), mat).build(recalc=False), angle=35)


def mirrored(make):
    """The same part on both sides of the car."""
    return [ob for s in (1, -1) for ob in make(s)]


# ---------------------------------------------------------------------------
# Painted mirrors
# ---------------------------------------------------------------------------
def smooth(a, b, x):
    t = min(1, max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def land_behind(v):
    sky = smooth(-0.06, 0.06, v)
    return [g * (1 - sky) + sky for g in (0.24, 0.26, 0.17)]


def reflection(half_w, half_h, picture, nx, nz):
    """Convex mirror about the origin, facing back. Its colours paint what a mirror
    would show in broad strokes and the sky map lights them: a live one would
    draw the whole world again."""
    rows = [[(half_w * (2 * i / nx - 1), -0.12 * ((half_w * (2 * i / nx - 1)) ** 2 + (half_h * (1 - 2 * j / nz)) ** 2), half_h * (1 - 2 * j / nz))
             for i in range(nx + 1)] for j in range(nz + 1)]
    ob = strip(rows, "Mirror", 180)
    layer = ob.data.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
    for loop in ob.data.loops:
        x, _, z = ob.data.vertices[loop.vertex_index].co
        layer.data[loop.index].color = (*picture(x / half_w, z / half_h), 1.0)
    return ob


# ---------------------------------------------------------------------------
# Occlusion, assembly and export
# ---------------------------------------------------------------------------
def hemisphere():
    """Cosine-weighted directions about +Z on a golden spiral: the same every run."""
    out = []
    for k in range(AO_RAYS):
        r = math.sqrt((k + 0.5) / AO_RAYS)
        a = k * math.pi * (3 - math.sqrt(5))
        out.append(Vector((r * math.cos(a), r * math.sin(a), math.sqrt(max(0.0, 1 - r * r)))))
    return out


def scene_tree(objs):
    verts, faces = [], []
    for ob in objs:
        base = len(verts)
        verts += [ob.matrix_world @ v.co for v in ob.data.vertices]
        faces += [tuple(base + i for i in p.vertices) for p in ob.data.polygons]
    return BVHTree.FromPolygons(verts, faces)


def shade(ob, tree, rays):
    """Writes occlusion as a vertex colour; far hits count less than near ones."""
    me = ob.data
    layer = me.color_attributes.get("Color") or me.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
    me.color_attributes.active_color = layer
    me.color_attributes.render_color_index = me.color_attributes.active_color_index
    painted = {i for p in me.polygons if me.materials[p.material_index].name == "Mirror" for i in p.loop_indices}
    world, turn = ob.matrix_world, ob.matrix_world.to_3x3()
    cache = {}
    for loop in me.loops:
        if loop.index in painted:
            continue
        n = (turn @ me.corner_normals[loop.index].vector).normalized()
        key = (loop.vertex_index, round(n.x, 1), round(n.y, 1), round(n.z, 1))
        if key not in cache:
            frame = n.to_track_quat("Z", "Y")
            origin = world @ me.vertices[loop.vertex_index].co + n * 0.0015
            blocked = 0.0
            for d in rays:
                hit = tree.ray_cast(origin, frame @ d, AO_REACH)
                if hit[0] is not None:
                    blocked += 1 - 0.6 * hit[3] / AO_REACH
            cache[key] = max(0.12, 1 - blocked / len(rays))
        g = cache[key]
        layer.data[loop.index].color = (g, g, g, 1.0)


def join(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for ob in objs:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    objs[0].name = objs[0].data.name = name
    return objs[0]


def empty(name, location, tilt=0.0):
    ob = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = location
    ob.rotation_euler = (math.radians(tilt), 0, 0)
    return ob


def hang(ob, parent):
    ob.parent = parent
    return ob


def pack(path):
    """Rewrites normals as bytes and occlusion as byte colours (KHR_mesh_quantization, read natively by three.js)."""
    data = path.read_bytes()
    size = struct.unpack_from("<I", data, 12)[0]
    gltf, blob = json.loads(data[20:20 + size]), data[28 + size:]
    kinds = {}
    for mesh in gltf["meshes"]:
        for prim in mesh["primitives"]:
            kinds[prim["attributes"]["NORMAL"]] = "NORMAL"
            kinds[prim["attributes"]["COLOR_0"]] = "COLOR"
    out, views = bytearray(), []
    for i, acc in enumerate(gltf["accessors"]):
        view = gltf["bufferViews"][acc["bufferView"]]
        raw = blob[view.get("byteOffset", 0):][:view["byteLength"]]
        new = {"buffer": 0, "byteOffset": len(out)}
        if i in kinds:
            normal = kinds[i] == "NORMAL"
            values = struct.unpack("<%d%s" % (acc["count"] * (3 if normal else 4), "f" if normal else "H"), raw)
            step = 3 if normal else 4
            packed = bytearray()
            for k in range(0, len(values), step):
                packed += struct.pack("<3bx", *(round(v * 127) for v in values[k:k + 3])) if normal \
                    else struct.pack("<3Bx", *(round(v / 257) for v in values[k:k + 3]))
            acc.update(componentType=5120 if normal else 5121, type="VEC3", normalized=True)
            raw, new["byteStride"] = bytes(packed), 4
        if "target" in view:
            new["target"] = view["target"]
        new["byteLength"] = len(raw)
        out += raw + bytes(-len(raw) % 4)
        acc["bufferView"] = len(views)
        views.append(new)
    gltf["bufferViews"], gltf["buffers"] = views, [{"byteLength": len(out)}]
    for key in ("extensionsUsed", "extensionsRequired"):
        gltf[key] = sorted({*gltf.get(key, []), "KHR_mesh_quantization"})
    head = json.dumps(gltf, separators=(",", ":")).encode()
    head += b" " * (-len(head) % 4)
    path.write_bytes(struct.pack("<4sII", b"glTF", 2, 28 + len(head) + len(out)) + struct.pack("<I4s", len(head), b"JSON") + head
                     + struct.pack("<I4s", len(out), b"BIN\0") + out)


def export(path, shaded, blockers):
    """Shades `shaded` by what the meshes of `blockers` hide, then writes the scene."""
    bpy.context.view_layer.update()
    tree, rays = scene_tree(blockers), hemisphere()
    for ob in shaded:
        shade(ob, tree, rays)
    bpy.ops.export_scene.gltf(
        filepath=str(path), export_format="GLB", use_selection=False, export_yup=True, export_materials="EXPORT",
        export_texcoords=False, export_normals=True, export_apply=True, export_vertex_color="ACTIVE",
        export_all_vertex_colors=False)
    pack(path)
    tris = sum(len(p.vertices) - 2 for ob in bpy.data.objects if ob.type == "MESH" for p in ob.data.polygons)
    print("CABIN", path.stat().st_size, "bytes", tris, "triangles")
