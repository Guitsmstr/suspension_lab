"""Suzuki Jimny JB74 cabin: procedural, deterministic Blender build of the driver's view (E2-S18).

Provenance
    Authored procedurally for Suspension Lab. Every vertex comes from this
    script; photographs were looked at for proportions only and are not
    shipped. No third-party geometry, text, badge, emblem or logo.

Frame
    Same as `scripts/jimny_build.py`, whose surfaces and primitives it reuses:
    +X = the car's left, -Y = forward, Z = up; `h` is height above the ground.
    glTF export with +Y up gives the game frame.

Nodes the game animates (`src/render/jimnyCabin.ts`)
    WheelMount > SteeringWheel   turns about its local Z (glTF)
    ClusterMount                 empty in the plane of the dials
    ScreenMount                  empty in the plane of the centre screen
    GearLever, TransferLever     tilt about their own origin

Shading: every vertex carries its ambient occlusion as a grey colour.

Usage
    Blender -b --factory-startup --python scripts/jimny_cabin_build.py
"""

import json
import math
import struct
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parent.parent
sys.dont_write_bytecode = True  # the import below must leave no cache in the tree
sys.path.insert(0, str(ROOT / "scripts"))
import jimny_build as jb  # noqa: E402
from jimny_build import Part, Z, box, prism_x, revolve_y, round_poly, tube, x_side, y_ws  # noqa: E402

OUT = ROOT / "public" / "assets" / "cars" / "jimny_cabin.glb"
SEAT_X = 0.335  # the driver's centre line
MAX_EDGE = 0.14  # longest edge, so the occlusion has vertices to live on
AO_RAYS, AO_REACH = 48, 0.55

jb.MATERIAL_SPECS.update({
    # name: (sRGB 0-255, roughness, metallic, coat)
    "Dash": ((0x33, 0x32, 0x31), 0.62, 0.0, 0.0),
    "Hard": ((0x2C, 0x2B, 0x2A), 0.48, 0.0, 0.0),
    "Deep": ((0x10, 0x10, 0x11), 0.80, 0.0, 0.0),
    "Gloss": ((0x0B, 0x0C, 0x0D), 0.16, 0.0, 0.0),
    "Leather": ((0x27, 0x26, 0x25), 0.55, 0.0, 0.0),
    "Cloth": ((0x2E, 0x2F, 0x31), 0.95, 0.0, 0.0),
    "Lining": ((0x9E, 0x95, 0x98), 0.92, 0.0, 0.0),
    "Metal": ((0xB4, 0xB2, 0xAC), 0.32, 0.85, 0.0),
    "Mirror": ((0xA8, 0xAC, 0xAE), 0.03, 1.0, 0.0),
    "Hazard": ((0xB5, 0x1D, 0x22), 0.45, 0.0, 0.0),
})


# ---------------------------------------------------------------------------
# Builders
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


def lathe(profile, x, y, h, mat, n=32, smooth=35):
    """(radius, towards the driver) points turned about the car's long axis."""
    return Part("Lathe").add(revolve_y(profile, n, (x, y, Z(h))), mat).build(smooth_angle=smooth)


def screw(x, y, h, r=0.0095):
    """The exposed hexagon-socket bolts of the JB74 dashboard."""
    return [lathe([(r * 1.35, 0), (r * 1.35, 0.0025), (r * 1.1, 0.0035), (r, 0.001), (r * 0.95, 0.004),
                   (r * 0.5, 0.0045)], x, y, h, "Hard", 14),
            lathe([(r * 0.5, 0.0045), (r * 0.42, 0.0005), (0, 0.0005)], x, y, h, "Deep", 6)]


def strip(rings, mat, smooth=50):
    """Open surface through rows of points of equal length."""
    n = len(rings[0])
    faces = [(i * n + j, i * n + j + 1, (i + 1) * n + j + 1, (i + 1) * n + j)
             for i in range(len(rings) - 1) for j in range(n - 1)]
    return Part("Strip").add(([p for r in rings for p in r], faces), mat).build(recalc=False, smooth_angle=smooth)


def smooth(a, b, x):
    t = min(1, max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def cabin_behind(u, v):
    """Reflection of the inside mirror: the dark cabin and its tailgate window over the spare wheel."""
    window = smooth(0.66, 0.58, abs(u)) * smooth(-0.62, -0.50, v) * smooth(0.80, 0.68, v)
    window *= 1 - smooth(0.40, 0.30, math.hypot(u * 1.9 - 0.12, v + 0.62)) * 0.9
    return [0.05 + window * c for c in land_behind(v - 0.05)]


def road_behind(u, v):
    """Reflection of a door mirror: the car's flank on the inner edge, the land beyond."""
    flank = smooth(-0.62, -0.70, u - 0.12 * v)
    return [c * (1 - flank) + 0.10 * flank for c in land_behind(v - 0.1)]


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


def mirrored(make):
    """The same part on both sides of the car."""
    return [ob for s in (1, -1) for ob in make(s)]


# ---------------------------------------------------------------------------
# Dashboard
# ---------------------------------------------------------------------------
def dashboard():
    pad = [(-0.445, 1.05), (-0.445, 1.158), (-0.425, 1.142), (-0.265, 1.148), (-0.225, 1.136), (-0.198, 1.062),
           (-0.198, 1.02), (-0.30, 1.02)]
    objs = [
        beam(pad, -0.655, 0.655, "Dash", 0.014, 4),
        # Airbag lid: one proud, softly rounded panel on the passenger's pad.
        beam([(-0.36, 1.140), (-0.36, 1.1475), (-0.262, 1.1515), (-0.221, 1.138), (-0.204, 1.090), (-0.26, 1.090)],
             -0.47, -0.17, "Dash", 0.004),
        # Lower body of the dashboard, down to the footwell.
        beam([(-0.36, 1.03), (-0.235, 1.03), (-0.235, 0.92), (-0.215, 0.76), (-0.30, 0.70), (-0.36, 0.70)],
             -0.655, 0.655, "Hard", 0.010, 1),
        # Passenger's grab bar with its open tray, then the glove box.
        beam([(-0.25, 1.046), (-0.172, 1.046), (-0.150, 1.034), (-0.150, 1.000), (-0.170, 0.986), (-0.25, 0.986)],
             -0.652, -0.142, "Dash", 0.009),
        rbox(-0.640, -0.150, -0.238, -0.228, 0.930, 0.988, "Deep", 0.0),
        beam([(-0.25, 0.932), (-0.160, 0.932), (-0.150, 0.920), (-0.150, 0.905), (-0.25, 0.900)],
             -0.652, -0.142, "Dash", 0.006),
        slab(round_poly(rect(-0.635, -0.160, 0.745, 0.900), 0.02), -0.26, -0.168, "Dash", 0.004),
        slab(round_poly(rect(-0.440, -0.360, 0.862, 0.884), 0.004), -0.18, -0.164, "Hard", 0.002),
        # The same bar carries on beside the driver's door.
        beam([(-0.25, 1.030), (-0.172, 1.030), (-0.152, 1.020), (-0.152, 0.975), (-0.170, 0.962), (-0.25, 0.962)],
             0.505, 0.652, "Dash", 0.009),
        beam([(-0.25, 0.955), (-0.190, 0.955), (-0.175, 0.80), (-0.25, 0.75)], 0.145, 0.652, "Dash", 0.008),
        rbox(0.545, 0.625, -0.20, -0.176, 0.905, 0.940, "Gloss", 0.003),
    ]
    for x, h in ((-0.205, 1.018), (-0.610, 1.018), (0.600, 0.998)):
        objs += screw(x, -0.1505, h, 0.0105)
    for s in (1, -1):
        objs += round_vent(s * 0.590)
    return objs + cluster_hood() + centre_stack()


def round_vent(x):
    y, h = -0.196, 1.090
    c = (x, y, h)
    objs = [
        lathe([(0.058, -0.03), (0.058, 0.008), (0.054, 0.014), (0.050, 0.014)], *c, "Dash", 40),
        lathe([(0.051, 0.010), (0.051, 0.020), (0.0475, 0.0245), (0.0425, 0.0235), (0.040, 0.016), (0.040, 0.0)],
              *c, "Metal", 40),
        lathe([(0.0405, 0.004), (0.037, -0.006), (0, -0.006)], *c, "Deep", 32),
        # The ball and its single vane.
        lathe([(0.0355, -0.002), (0.033, 0.007), (0.022, 0.0125), (0, 0.0145)], *c, "Hard", 32),
        rbox(x - 0.034, x + 0.034, y, y + 0.0185, h - 0.0016, h + 0.0016, "Deep", 0.0),
    ]
    # Four notches break the metal ring, as on the car.
    for k in range(4):
        a = math.pi * (0.25 + 0.5 * k)
        objs.append(lathe([(0.0045, 0.014), (0.0045, 0.0255), (0, 0.0255)], x + 0.0455 * math.cos(a), y,
                          h + 0.0455 * math.sin(a), "Hard", 10))
    return objs


def cluster_hood():
    """Humps over the two square instrument housings; the housings sit on `ClusterMount`."""
    objs = [beam([(-0.38, 1.10), (-0.38, 1.140), (-0.30, 1.150), (-0.225, 1.148), (-0.212, 1.02), (-0.38, 1.02)],
                 SEAT_X - 0.158, SEAT_X + 0.158, "Dash", 0.008)]
    for s in (1, -1):
        x = SEAT_X + s * DIAL_X
        objs.append(beam([(-0.36, 1.10), (-0.36, 1.146), (-0.30, 1.163), (-0.212, 1.161), (-0.222, 1.02), (-0.36, 1.02)],
                         x - 0.064, x + 0.064, "Dash", 0.010))
    return objs


def centre_stack():
    objs = [
        slab(round_poly(rect(-0.140, 0.140, 0.720, 1.045), 0.012), -0.30, -0.180, "Dash", 0.006, 3),
        # Centre screen: a thick gloss frame standing proud of the dashboard.
        slab(round_poly(rect(-0.132, 0.132, 1.028, 1.186), 0.010), -0.262, -0.166, "Hard", 0.005, 3),
        slab(round_poly(rect(-0.127, 0.127, 1.033, 1.181), 0.008), -0.17, -0.1635, "Gloss", 0.002),
        rbox(-0.021, 0.021, -0.19, -0.172, 0.950, 1.018, "Hazard", 0.003),
        slab(round_poly(rect(-0.124, 0.124, 0.858, 0.942), 0.030), -0.19, -0.172, "Hard", 0.004),
    ]
    for s in (1, -1):
        x = s * 0.078
        objs += [
            slab(round_poly(rect(x - 0.050, x + 0.050, 0.952, 1.018), 0.008), -0.19, -0.171, "Hard", 0.003),
            rbox(x - 0.043, x + 0.043, -0.19, -0.1695, 0.959, 1.011, "Deep", 0.0),
            rbox(x - 0.043, x + 0.043, -0.19, -0.163, 0.9805, 0.9895, "Hard", 0.002),
            rbox(x - 0.018, x + 0.018, -0.19, -0.160, 0.9825, 0.9875, "Metal", 0.001),
        ]
        for h in (0.969, 1.001):
            objs.append(rbox(x - 0.043, x + 0.043, -0.19, -0.165, h - 0.0018, h + 0.0018, "Hard", 0.0))
        objs += screw(s * 0.128, -0.180, 0.948, 0.006)
    for x in (-0.081, 0.0, 0.081):
        c = (x, -0.172, 0.900)
        objs += [
            lathe([(0.0345, 0), (0.0345, 0.020), (0.032, 0.024), (0.029, 0.024)], *c, "Hard", 32),
            lathe([(0.0295, 0.022), (0.0295, 0.0255), (0.0265, 0.0255), (0.026, 0.021)], *c, "Metal", 32),
            lathe([(0.0262, 0.022), (0, 0.022)], *c, "Gloss", 32),
        ]
    for k in range(4):
        x = -0.069 + 0.046 * k
        objs += [rbox(x - 0.020, x + 0.020, -0.19, -0.160, 0.798, 0.842, "Hard", 0.003),
                 rbox(x - 0.018, x + 0.018, -0.17, -0.158, 0.800, 0.805, "Metal", 0.001)]
    # Open tray and tunnel below, with the two rubber gaiters and the handbrake.
    objs += [
        rbox(-0.110, 0.110, -0.26, -0.110, 0.690, 0.712, "Hard", 0.006),
        rbox(-0.105, 0.105, -0.20, 0.55, 0.60, 0.690, "Hard", 0.02, 3),
        rbox(-0.075, 0.075, 0.28, 0.56, 0.66, 0.760, "Hard", 0.012, 3),
    ]
    for x, y, size in ((GEAR[0], GEAR[1], 0.066), (TRANSFER[0], TRANSFER[1], 0.046)):
        gaiter = Part("Gaiter")
        for k in range(5):
            w = size * (1 - 0.15 * k)
            gaiter.add(box(x - w, x + w, y - w, y + w, Z(0.688 + 0.018 * k), Z(0.703 + 0.018 * k)), "Deep")
        objs.append(finish(gaiter.build(), 0.004, 1))
    brake = Part("Handbrake")
    brake.add(tube([(0.055, 0.36, 0.735), (0.055, 0.24, 0.790)], 0.008), "Metal")
    brake.add(tube([(0.055, 0.25, 0.785), (0.055, 0.235, 0.792), (0.055, 0.115, 0.845), (0.055, 0.100, 0.851)], 0.015), "Hard")
    objs.append(brake.build(smooth_angle=45))
    return objs


# ---------------------------------------------------------------------------
# Instruments, steering wheel and levers: built around their own origin
# ---------------------------------------------------------------------------
DIAL_X, DIAL_R = 0.087, 0.0540
GEAR = (0.0, 0.02, 0.76)
TRANSFER = (-0.015, 0.19, 0.74)


def square_loop(half, r, n):
    """`n` points of a rounded square, one per equal angle from its centre."""
    out = []
    for k in range(n):
        a = math.tau * k / n
        c, s = math.cos(a), math.sin(a)
        t = half / max(abs(c), abs(s))
        x, v = t * c, t * s
        if abs(x) > half - r and abs(v) > half - r:
            # Slide along the ray onto the corner arc.
            cx, cv = math.copysign(half - r, x), math.copysign(half - r, v)
            b = c * cx + s * cv
            t = b + math.sqrt(max(0.0, b * b - (cx * cx + cv * cv - r * r)))
            x, v = t * c, t * s
        out.append((x, v))
    return out


def cluster():
    """Two square housings with round openings, bolts in the corners and the display between them."""
    objs, n = [], 48
    circle = [(math.cos(math.tau * k / n), math.sin(math.tau * k / n)) for k in range(n)]
    for s in (1, -1):
        x = s * DIAL_X
        loops = [[(x + px, a, pv) for px, pv in square_loop(half, 0.014, n)] for half, a in
                 ((0.062, -0.05), (0.062, 0.036), (0.060, 0.038), (0.0575, 0.036), (0.0570, 0.012))]
        loops += [[(x + r * c, a, r * v) for c, v in circle] for r, a in ((0.0562, 0.012), (0.0540, 0.0), (0.0540, -0.004))]
        verts, faces = jb.loft_rings(loops)
        objs.append(Part("Housing").add((verts, faces[:-n]), "Hard").build(smooth_angle=35))
        objs.append(Part("DialRing").add(revolve_y([(0.0568, 0.011), (0.0562, 0.0155), (0.0545, 0.0155), (0.0540, 0.011)],
                                                   n, (x, 0, 0)), "Metal").build(smooth_angle=50))
        for sx in (1, -1):
            for sv in (1, -1):
                for ob in screw(x + sx * 0.0465, 0.012, sv * 0.0465 - jb.GROUND, 0.0052):
                    objs.append(ob)
    v = [(x, y, z) for y in (-0.02, 0.006) for x, z in rect(-0.0252, 0.0252, -0.060, 0.056)]
    objs.append(finish(Part("DisplayFrame").add((v, list(jb.BOX_FACES)), "Gloss").build(), 0.0015))
    return objs


def steering_wheel():
    """Leather rim, round airbag pad and three spokes; the lower one is split like the car's."""
    rim_r, objs = 0.182, []
    ring = []
    for k in range(12):
        a = math.tau * k / 12
        ring.append((rim_r + 0.0150 * math.cos(a), 0.0185 * math.sin(a)))
    objs.append(Part("Rim").add(revolve_y(ring, 48, (0, 0, 0), closed=True), "Leather").build(smooth_angle=60))
    # Seams where the leather panels meet.
    for a in (62, 118, 242, 298):
        c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
        seam = [((rim_r + 0.0153 * math.cos(b)) * c, 0.0188 * math.sin(b), (rim_r + 0.0153 * math.cos(b)) * s)
                for b in (math.tau * k / 12 for k in range(13))]
        objs.append(Part("Seam").add(tube(seam, 0.0011, 5), "Deep").build(smooth_angle=60))

    def plate(outline, a0, a1, mat, r=0.003):
        n = len(outline)
        v = [(x, a, z) for a in (a0, a1) for x, z in outline]
        f = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))]
        f += [(i, n + i, n + (i + 1) % n, (i + 1) % n) for i in range(n)]
        return finish(Part("Plate").add((v, f), mat).build(), r)

    objs.append(Part("Pad").add(revolve_y([(0.050, -0.045), (0.070, -0.030), (0.0745, -0.004), (0.0735, 0.010), (0.068, 0.020),
                                           (0.050, 0.027), (0.0415, 0.0285), (0.0405, 0.0265)], 56, (0, 0, 0)), "Leather")
                .build(smooth_angle=50))
    objs.append(Part("PadRing").add(revolve_y([(0.0425, 0.0275), (0.0415, 0.0305), (0.0395, 0.0305), (0.0385, 0.0275)],
                                              56, (0, 0, 0)), "Metal").build(smooth_angle=50))
    # Plain disc where the car wears its badge.
    objs.append(Part("PadDisc").add(revolve_y([(0.0390, 0.0275), (0.020, 0.0290), (0, 0.0295)], 40, (0, 0, 0)), "Hard")
                .build(smooth_angle=50))
    for s in (1, -1):
        def m(pts, s=s):
            return [(s * x, z) for x, z in pts]
        objs += [
            plate(m([(0.055, 0.030), (0.172, 0.016), (0.176, -0.022), (0.150, -0.030), (0.055, -0.042)]), -0.012, 0.006, "Hard", 0.005),
            # Bright edge and the block of switches.
            plate(m([(0.076, 0.0275), (0.140, 0.0205), (0.150, 0.004), (0.146, -0.012), (0.152, 0.004), (0.142, 0.0235),
                     (0.076, 0.0310)]), 0.004, 0.0105, "Metal", 0.0),
            plate(round_poly(m([(0.080, 0.0245), (0.138, 0.0180), (0.147, 0.004), (0.143, -0.010), (0.080, -0.013)]), 0.004),
                  0.002, 0.0095, "Gloss", 0.0015),
            plate(m([(0.103, 0.0125), (0.122, 0.0110), (0.122, -0.0005), (0.103, -0.0005)]), 0.006, 0.0125, "Hard", 0.0015),
            plate(m([(0.080, -0.0155), (0.141, -0.0125), (0.132, -0.0265), (0.080, -0.0285)]), 0.002, 0.0085, "Hard", 0.002),
            # Lower spoke: two legs and the grey insert between them.
            plate(m([(0.016, -0.060), (0.046, -0.055), (0.040, -0.120), (0.052, -0.176), (0.030, -0.182), (0.020, -0.120)]),
                  -0.012, 0.004, "Hard", 0.004),
        ]
    objs.append(plate([(-0.030, -0.066), (0.030, -0.066), (0.021, -0.118), (0.032, -0.171), (-0.032, -0.171), (-0.021, -0.118)],
                      -0.008, 0.007, "Metal", 0.003))
    return objs


def column():
    """Shroud and stalks, fixed to the dashboard behind the wheel."""
    x, objs = SEAT_X, [beam([(-0.24, 1.030), (-0.095, 1.068), (-0.065, 1.058), (-0.055, 0.995), (-0.24, 0.930)],
                            SEAT_X - 0.052, SEAT_X + 0.052, "Hard", 0.014, 3)]
    for s in (1, -1):
        p = Part("Stalk")
        p.add(tube([(x + s * 0.045, -0.098, 1.030), (x + s * 0.085, -0.092, 1.034), (x + s * 0.125, -0.086, 1.040)], 0.0065), "Hard")
        p.add(tube([(x + s * 0.120, -0.087, 1.039), (x + s * 0.128, -0.086, 1.040), (x + s * 0.168, -0.080, 1.047),
                    (x + s * 0.174, -0.079, 1.048)], 0.0105), "Hard")
        objs.append(p.build(smooth_angle=45))
    return objs


def lever(length, knob):
    """Chrome stem, boot collar and a round knob; its origin is the pivot."""
    r = knob
    profile = [(0.0, 0.0), (0.013, 0.0), (0.009, 0.03), (0.0075, length - r * 1.6), (r * 0.62, length - r * 1.4),
               (r * 0.95, length - r * 0.6), (r, length), (r * 0.86, length + r * 0.55), (r * 0.45, length + r * 0.86), (0, length + r * 0.92)]
    verts, faces = revolve_y(profile, 24, (0, 0, 0))
    ob = Part("Lever").add(([(x, -z, y) for x, y, z in verts], faces), "Gloss").build(smooth_angle=50)
    return [ob]


# ---------------------------------------------------------------------------
# Lining, doors, pillars and seats
# ---------------------------------------------------------------------------
def lining():
    rows = []
    # Lengthways stations: over the glass, the header roll and the flat roof.
    stations = [(-0.236, 1.6385), (-0.205, 1.6235), (-0.165, 1.6235), (-0.12, 1.634), (0.0, 1.640), (0.3, 1.643), (0.7, 1.643)]
    for y, h in stations:
        side = x_side(1.60) - 0.052
        half = [(side + 0.012, 1.600), (side, 1.612), (side - 0.030, min(h, 1.630)), (side - 0.090, h), (0.36, h + 0.002), (0.18, h + 0.003)]
        row = [(x, y, Z(hh)) for x, hh in half] + [(0.0, y, Z(h + 0.003))] + [(-x, y, Z(hh)) for x, hh in reversed(half)]
        rows.append(row)
    objs = [strip(rows, "Lining")]
    # Sun visors folded against the roof, the driver's with its hinge.
    for s in (1, -1):
        outline = [(-0.190, 1.614), (-0.186, 1.6265), (-0.075, 1.640), (-0.072, 1.631), (-0.09, 1.624)]
        objs.append(beam(outline, s * 0.115, s * 0.545, "Lining", 0.004))
        objs.append(Part("Hinge").add(tube([(s * 0.10, -0.178, 1.626), (s * 0.115, -0.178, 1.621), (s * 0.56, -0.178, 1.621),
                                            (s * 0.575, -0.178, 1.630)], 0.005), "Hard").build(smooth_angle=45))
    # Inside mirror on its stalk.
    shell = round_poly(rect(-0.125, 0.125, 1.518, 1.590), 0.022)
    turn = Matrix.Translation((0, -0.135, Z(1.554))) @ Matrix.Rotation(math.radians(16), 4, "Z") @ Matrix.Rotation(math.radians(-6), 4, "X") \
        @ Matrix.Translation((0, 0.135, -Z(1.554)))
    glass = reflection(0.117, 0.030, cabin_behind, 32, 12)
    glass.data.transform(Matrix.Translation((0, -0.1338, Z(1.554))))
    parts = [slab(shell, -0.168, -0.135, "Gloss", 0.009, 3), glass]
    for ob in parts:
        ob.data.transform(turn)
        objs.append(ob)
    objs.append(Part("MirrorStalk").add(tube([(0, -0.160, 1.560), (0, -0.190, 1.590), (0, -0.205, 1.625)], 0.008), "Hard").build(smooth_angle=45))
    objs.append(rbox(-0.075, 0.075, -0.115, 0.03, 1.622, 1.645, "Lining", 0.006))
    return objs


def pillars(s):
    """A pillar from the dashboard to the roof, following the windscreen and the door frame."""
    rows = []
    for k in range(9):
        h = 1.085 + (1.632 - 1.085) * k / 8
        ws = y_ws(h)
        glass_x = jb.GH_X0 - 0.072 + (h - 1.168) / (1.640 - 1.168) * (x_side(1.640) - 0.066 - (jb.GH_X0 - 0.072))
        door_y = ws + 0.105 + (h - 1.098) / (1.605 - 1.098) * -0.010
        skin = x_side(h)
        rows.append([(s * (glass_x + 0.010), ws + 0.004, Z(h)), (s * (glass_x - 0.004), ws + 0.020, Z(h)), (s * (glass_x - 0.012), ws + 0.045, Z(h)),
                     (s * (skin - 0.090), door_y - 0.022, Z(h)), (s * (skin - 0.080), door_y - 0.002, Z(h)), (s * (skin - 0.030), door_y + 0.004, Z(h))])
    a = strip(rows, "Lining", 60)
    # B pillar and the panel behind it.
    b = strip([[(s * (x_side(h) - 0.060), y, Z(h)) for y in (0.605, 0.66, 0.85)] for h in (0.65, 1.15, 1.40, 1.61)], "Lining")
    return [a, b]


def door(s):
    """Door card: the sill follows the window line that drops ahead of the seat."""
    sill = [(-0.44, 1.101), (-0.36, 1.101), (-0.05, 1.102), (0.15, 1.153), (0.612, 1.153), (0.70, 1.153)]
    dense = []
    for (y0, h0), (y1, h1) in zip(sill, sill[1:]):
        n = max(1, round((y1 - y0) / 0.07))
        dense += [(y0 + (y1 - y0) * k / n, h0 + (h1 - h0) * k / n) for k in range(n)]
    dense.append(sill[-1])
    section = [(0.700, 0.0), (0.668, 0.001), (0.652, -0.004), (0.645, -0.016), (0.643, -0.075), (0.652, -0.095), (0.655, -0.160)]
    rows = [[(s * x, y, Z(h + dh)) for x, dh in section] + [(s * 0.655, y, Z(0.80)), (s * 0.655, y, Z(0.62))] for y, h in dense]
    card = strip(rows, "Dash", 40)
    objs = [
        card,
        # Armrest with its pull handle, and the release in a dished cup.
        beam([(-0.19, 0.860), (-0.17, 0.905), (0.10, 0.930), (0.52, 0.930), (0.54, 0.850)], s * 0.590, s * 0.660, "Hard", 0.014, 3),
        slab_side(s, [(-0.245, 0.965), (-0.125, 0.965), (-0.125, 1.035), (-0.245, 1.035)], 0.644, 0.660, "Hard", 0.012),
        slab_side(s, [(-0.232, 0.976), (-0.138, 0.976), (-0.138, 1.024), (-0.232, 1.024)], 0.641, 0.650, "Deep", 0.008),
        slab_side(s, [(-0.222, 0.990), (-0.146, 0.990), (-0.146, 1.010), (-0.222, 1.010)], 0.632, 0.645, "Metal", 0.005),
    ]
    # Sail panel of the door mirror: the black triangle in the front corner of the window.
    objs.append(slab_side(s, [(-0.372, 1.090), (-0.258, 1.090), (-0.268, 1.150), (-0.322, 1.235), (-0.337, 1.225)], 0.655, 0.690, "Hard", 0.008))
    # Glass of the door mirror, over the plain plate of the body.
    glass = reflection(0.0615, 0.0645, lambda u, v: road_behind(s * u, v), 9, 10)
    glass.data.transform(Matrix.Translation((s * 0.8435, -0.2600, Z(1.200))))
    objs.append(glass)
    objs.append(Part("Grab").add(tube([(s * 0.650, 0.02, 0.985), (s * 0.612, 0.035, 0.985), (s * 0.606, 0.06, 0.985), (s * 0.606, 0.19, 0.985),
                                       (s * 0.612, 0.215, 0.985), (s * 0.650, 0.23, 0.985)], 0.012), "Hard").build(smooth_angle=45))
    return objs


def slab_side(s, outline, x0, x1, mat, r):
    """A (y, h) outline given thickness across the car, with rounded corners."""
    pts = round_poly(outline, r, 4)
    return finish(Part("Side").add(prism_x([(y, Z(h)) for y, h in pts], *sorted((s * x0, s * x1))), mat).build(), 0.003)


def seat(s):
    x, objs = s * SEAT_X, []
    for args in ((x - 0.225, x + 0.225, 0.14, 0.66, 0.70, 0.86, 0.05), (x - 0.13, x + 0.13, 0.16, 0.62, 0.80, 0.872, 0.03)):
        *b, r = args
        objs.append(rbox(*b, "Cloth", r))
    back = rbox(x - 0.225, x + 0.225, 0.60, 0.72, 0.80, 1.36, "Cloth", 0.05)
    head = rbox(x - 0.125, x + 0.125, 0.75, 0.83, 1.385, 1.55, "Cloth", 0.035)
    back.data.transform(Matrix.Translation((0, 0.66, Z(0.80))) @ Matrix.Rotation(math.radians(-10), 4, "X") @ Matrix.Translation((0, -0.66, -Z(0.80))))
    return objs + [back, head]


def shell():
    """Floor and bulkhead: whatever else the eye could look through."""
    return [
        Part("Floor").add(box(-0.66, 0.66, -0.36, 0.70, Z(0.655), Z(0.67)), "Deep").build(),
        Part("Bulkhead").add(box(-0.66, 0.66, -0.385, -0.36, Z(0.655), Z(1.10)), "Deep").build(),
    ]


def pedals():
    objs = []
    for x, h, w in ((SEAT_X + 0.095, 0.80, 0.030), (SEAT_X + 0.005, 0.80, 0.030), (SEAT_X - 0.085, 0.79, 0.022)):
        objs.append(rbox(x - w, x + w, -0.215, -0.200, h - 0.035, h + 0.035, "Deep", 0.005))
        objs.append(Part("PedalArm").add(tube([(x, -0.21, h), (x, -0.27, h + 0.10)], 0.007), "Hard").build())
    return objs


def wipers():
    """Arms and blades at rest, just outside the lower edge of the windscreen."""
    p = Part("Wipers")

    def at(x, h, off):
        px, py, pz = jb.ws_pt(x, h, off)
        return (px, py, pz - jb.GROUND)
    for x0, x1 in ((0.575, 0.035), (0.010, -0.545)):
        p.add(tube([at(x0, 1.182, 0.012), at(x1, 1.200, 0.012)], 0.0062, 6), "Hard")
        for k in range(1, 6):  # the bridges of the blade
            t = k / 6
            p.add(tube([at(x0 + (x1 - x0) * (t - 0.04), 1.182 + 0.018 * t, 0.017), at(x0 + (x1 - x0) * (t + 0.04), 1.183 + 0.018 * t, 0.017)],
                       0.0045, 5), "Gloss")
        mid = (x0 + x1) / 2
        p.add(tube([at(x0 - 0.30 * (x0 - x1) + 0.12, 1.150, 0.022), at(mid + 0.05, 1.186, 0.028), at(mid, 1.191, 0.018)], 0.0055, 6), "Hard")
    return [p.build(smooth_angle=45)]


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


def build():
    jb.wipe_scene()
    fixed = dashboard() + column() + lining() + mirrored(pillars) + mirrored(door) + mirrored(seat) + shell() + pedals() + wipers()
    static = join(fixed, "Cabin")
    dials = empty("ClusterMount", (SEAT_X, -0.183, Z(1.094)), 17)
    empty("ScreenMount", (0, -0.1630, Z(1.107)))
    wheel_mount = empty("WheelMount", (SEAT_X, -0.010, Z(1.067)), 22)
    housing = hang(join(cluster(), "Cluster"), dials)
    wheel = hang(join(steering_wheel(), "SteeringWheel"), wheel_mount)
    gear, transfer = join(lever(0.165, 0.026), "GearLever"), join(lever(0.115, 0.019), "TransferLever")
    gear.location = (GEAR[0], GEAR[1], Z(GEAR[2]))
    transfer.location = (TRANSFER[0], TRANSFER[1], Z(TRANSFER[2]))
    bpy.context.view_layer.update()
    tree, rays = scene_tree([static, housing]), hemisphere()
    for ob in (static, housing, wheel, gear, transfer):
        shade(ob, tree, rays)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT), export_format="GLB", use_selection=False, export_yup=True, export_materials="EXPORT",
        export_texcoords=False, export_normals=True, export_apply=True, export_vertex_color="ACTIVE",
        export_all_vertex_colors=False)
    pack(OUT)
    tris = sum(len(p.vertices) - 2 for ob in bpy.data.objects if ob.type == "MESH" for p in ob.data.polygons)
    print("CABIN", OUT.stat().st_size, "bytes", tris, "triangles")


build()
