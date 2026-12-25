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
            raised = wing * (1 - inset / r) * max(out, 0) * smooth(0.6, 0.85, abs(across))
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


def bend(path, r, n=4):
    """Rounds the corners of an open line of points."""
    out = [tuple(path[0])]
    for a, p, b in zip(path, path[1:], path[2:]):
        a, p, b = Vector(a), Vector(p), Vector(b)
        d = min(r, (a - p).length * 0.45, (b - p).length * 0.45)
        p0, p1 = p + (a - p).normalized() * d, p + (b - p).normalized() * d
        out += [tuple((1 - t) ** 2 * p0 + 2 * t * (1 - t) * p + t * t * p1) for t in (k / n for k in range(n + 1))]
    return out + [tuple(path[-1])]


def circle(r, n=24, u=0.0, v=0.0):
    return [(u + r * math.cos(math.tau * k / n), v + r * math.sin(math.tau * k / n)) for k in range(n)]


def frame(x, y, h, tilt=0.0, turn=0.0):
    """A plane that faces the back of the car: (left, up, towards the cabin) -> (x, y, z).
    `tilt` [rad] turns its face up, `turn` to the left."""
    ct, st, cy, sy = math.cos(tilt), math.sin(tilt), math.cos(turn), math.sin(turn)

    def at(u, v, d=0.0):
        back = d * ct - v * st
        return (x + u * cy + back * sy, y - u * sy + back * cy, Z(h) + v * ct + d * st)
    return at


def plate(at, outline, back, front, mat, r=0.003, seg=2, holes=()):
    """A thick plate on a `frame`, with rounded edges and openings. It has no back: nobody sees it."""
    n, count = len(outline), len(outline) + sum(map(len, holes))
    flat = [p for ring in (outline, *holes) for p in ring]
    verts = [at(u, v, d) for d in (back, front) for u, v in flat]
    if holes:
        face = [tuple(f) for f in tessellate_polygon([[(u, v, 0) for u, v in ring] for ring in (outline, *holes)])]
    else:
        face = [tuple(range(n))]
    faces = [tuple(count + i for i in f[::-1]) for f in face]
    start = 0
    for ring in (outline, *holes):
        m = len(ring)
        faces += [(start + i, start + (i + 1) % m, count + start + (i + 1) % m, count + start + i) for i in range(m)]
        start += m
    return finish(Part("Plate").add((verts, faces), mat).build(), r, seg)


def rings(at, loops, mat, smooth=35, bottom=False):
    """A surface through closed outlines [(outline, depth), ...] of equal length on a `frame`.
    It faces outwards; `look_at` turns a recess."""
    n = len(loops[0][0])
    verts = [at(u, v, d) for ring, d in loops for u, v in ring]
    faces = [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(len(loops) - 1) for k in range(n)]
    if bottom:
        faces.append(tuple(range((len(loops) - 1) * n, len(loops) * n)))
    return Part("Rings").add((verts, faces), mat).build(smooth_angle=smooth)


def look_at(ob, eye):
    """Turns an open surface so that its face is the side seen from `eye`."""
    eye = Vector(eye)
    if sum((eye - p.center).dot(p.normal) * p.area for p in ob.data.polygons) < 0:
        ob.data.flip_normals()
    return ob


def stitches(targets, path, towards, mat="Stitch", length=0.0105, gap=0.0060, width=0.0014):
    """A row of stitches laid on the meshes of `targets` along `path`, seen from `towards`."""
    tree, way = scene_tree(targets), Vector(towards).normalized()
    verts, faces = [], []
    for a, b in zip(path, path[1:]):
        a, b = Vector(a), Vector(b)
        step = (b - a).normalized()
        for k in range(int((b - a).length / (length + gap))):
            ends = []
            for along in (0, length):
                hit, normal, _, _ = tree.ray_cast(a + step * (k * (length + gap) + along) + way * 0.12, -way, 0.24)
                if hit is None:
                    break
                normal = normal if normal.dot(way) > 0 else -normal
                side = normal.cross(step).normalized() * width / 2
                ends += [hit + normal * 0.0006 - side, hit + normal * 0.0006 + side]
            if len(ends) == 4:
                i = len(verts)
                verts += ends
                faces.append((i, i + 2, i + 3, i + 1))
    return look_at(Part("Stitches").add((verts, faces), mat).build(recalc=False), Vector(path[0]) + way)


class Labels:
    """Printed words and signs: one mesh whose picture the game paints once from the list
    kept with its node, `[text or SVG path, x, y, width, height, colour]` in pixels."""
    DENSITY = 5500  # pixels per metre

    def __init__(self, name, size):
        self.name, self.size = name, size
        self.part, self.uvs, self.list = Part("Labels"), [], []
        self.x = self.y = self.row = 0

    def add(self, at, u, v, width, height, what, colour="#e8eaec", d=0.0006):
        """`what`: words with line breaks, or an SVG path on a 24 x 24 grid. Text reads towards the car's right."""
        w, h = max(8, round(width * self.DENSITY)), max(8, round(height * self.DENSITY))
        if self.x + w > self.size:
            self.x, self.y, self.row = 0, self.y + self.row + 4, 0
        self.list.append([what, self.x, self.y, w, h, colour])
        corners = ((1, -1), (-1, -1), (-1, 1), (1, 1))
        self.part.add(([at(u + a * width / 2, v + b * height / 2, d) for a, b in corners], [(0, 1, 2, 3)]), "Print")
        self.uvs += [((self.x + (0.5 - a / 2) * w) / self.size, 1 - (self.y + (0.5 - b / 2) * h) / self.size) for a, b in corners]
        self.x, self.row = self.x + w + 4, max(self.row, h)
        assert self.y + self.row <= self.size, "the sheet of labels is full"

    def build(self):
        ob = self.part.build(recalc=False)
        layer = ob.data.uv_layers.new(name="UVMap")
        for loop in ob.data.loops:
            layer.data[loop.index].uv = self.uvs[loop.vertex_index]
        ob["labels"] = json.dumps(self.list, ensure_ascii=False, separators=(",", ":"))
        ob["sheet"] = self.size
        ob.name = ob.data.name = self.name
        return ob


def mirrored(make):
    """The same part on both sides of the car."""
    return [ob for s in (1, -1) for ob in make(s)]


# ---------------------------------------------------------------------------
# Mirrors
# ---------------------------------------------------------------------------
def smooth(a, b, x):
    t = min(1, max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def land_behind(v):
    sky = smooth(-0.06, 0.06, v)
    return [g * (1 - sky) + sky for g in (0.24, 0.26, 0.17)]


def mirror_glass(name, at, outline, picture, turn=0.0, tilt=0.0, steps=7):
    """The glass of a mirror as a node of its own: the game draws the land behind the car on it.
    Its colours paint that in broad strokes, for the low graphics level, and the sky map lights them.
    `outline`: (x, z) about the middle; it faces back, turned to the car's left by `turn` and up by `tilt` [rad]."""
    n, half_w, half_h = len(outline), max(x for x, _ in outline), max(z for _, z in outline)
    verts = [(x * k / steps, -0.10 * (x * x + z * z) * (k / steps) ** 2, z * k / steps) for k in range(1, steps + 1) for x, z in outline] + [(0, 0, 0)]
    faces = [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(steps - 1) for k in range(n)]
    faces += [(len(verts) - 1, (k + 1) % n, k) for k in range(n)]
    ob = look_at(Part("Glass").add((verts, faces), "Mirror").build(recalc=False, smooth_angle=180), (0, 9, 0))
    layer = ob.data.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
    for loop in ob.data.loops:
        x, _, z = ob.data.vertices[loop.vertex_index].co
        layer.data[loop.index].color = (*picture(x / half_w, z / half_h), 1.0)
    ob.name = ob.data.name = name
    ob.location, ob.rotation_euler = at, (tilt, 0, -turn)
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
    """Rewrites positions as 16-bit fractions of the reach of each mesh, which becomes the scale of
    its node, normals as bytes and occlusion as byte colours (KHR_mesh_quantization, read natively
    by three.js)."""
    data = path.read_bytes()
    size = struct.unpack_from("<I", data, 12)[0]
    gltf, blob = json.loads(data[20:20 + size]), data[28 + size:]
    kinds, reach = {}, {}
    for node in gltf["nodes"]:
        if "mesh" not in node:
            continue
        prims = [prim["attributes"] for prim in gltf["meshes"][node["mesh"]]["primitives"]]
        far = max(abs(v) for p in prims for end in ("min", "max") for v in gltf["accessors"][p["POSITION"]][end])
        for p in prims:
            kinds[p["NORMAL"]], kinds[p["COLOR_0"]], reach[p["POSITION"]] = "NORMAL", "COLOR", far
        node["scale"] = [far] * 3
    for node in gltf["nodes"]:
        for child in (gltf["nodes"][i] for i in node.get("children", []) if "scale" in node):
            child["scale"] = [v / node["scale"][0] for v in child.get("scale", [1, 1, 1])]
            child["translation"] = [v / node["scale"][0] for v in child.get("translation", [0, 0, 0])]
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
        elif i in reach:
            values = [round(v / reach[i] * 32767) for v in struct.unpack("<%df" % (acc["count"] * 3), raw)]
            raw, new["byteStride"] = b"".join(struct.pack("<3h2x", *values[k:k + 3]) for k in range(0, len(values), 3)), 8
            acc.update(componentType=5122, normalized=True, min=[min(values[k::3]) for k in range(3)], max=[max(values[k::3]) for k in range(3)])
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


def export(path, shaded, blockers, printed=False):
    """Shades `shaded` by what the meshes of `blockers` hide, then writes the scene."""
    bpy.context.view_layer.update()
    tree, rays = scene_tree(blockers), hemisphere()
    for ob in shaded:
        shade(ob, tree, rays)
    bpy.ops.export_scene.gltf(
        filepath=str(path), export_format="GLB", use_selection=False, export_yup=True, export_materials="EXPORT",
        export_texcoords=printed, export_extras=printed, export_normals=True, export_apply=True, export_vertex_color="ACTIVE",
        export_all_vertex_colors=False)
    pack(path)
    tris = sum(len(p.vertices) - 2 for ob in bpy.data.objects if ob.type == "MESH" for p in ob.data.polygons)
    print("CABIN", path.stat().st_size, "bytes", tris, "triangles")
