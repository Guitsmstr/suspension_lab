"""Driver's cabin of the Land Cruiser Prado 250 (E2-S20): what the eye sees from the left seat.

Provenance
    Original procedural geometry authored for Suspension Lab. Measurements come from
    photographs of the car (Panama TX-H, 2.8 diesel automatic) through calibrated
    cameras, used for proportions only; nothing is traced, scanned or shipped.

Frame
    Built in the frame of `scripts/prado_build.py`: x to the car's left, s metres back
    from the nose, z metres above the road. The export moves it onto the car's body.

Nodes the game animates (`src/render/pradoCabin.ts`)
    SteeringWheel   turns about its own Z axis, tilted by its parent
    SelectorLever   tilts about X at its boot
    ClusterMount    empty where the game draws the instrument display
    ScreenMount     empty where the game draws the centre screen
    Labels, WheelLabels   printed words and signs; the game paints each sheet from the node's list

Shared builders, occlusion and export: `scripts/cabin_kit.py`.

Usage
    blender -b --factory-startup --python scripts/prado_cabin_build.py
"""

import math
import sys
from pathlib import Path

from mathutils import Matrix

ROOT = Path(__file__).resolve().parent.parent
sys.dont_write_bytecode = True  # the imports below must leave no cache in the tree
sys.path.insert(0, str(ROOT / "scripts"))
import cabin_kit as kit  # noqa: E402
import jimny_build as jb  # noqa: E402
import prado_build as pb  # noqa: E402
from cabin_kit import (  # noqa: E402
    bend, circle, cushion, empty, frame, hang, join, land_behind, lined, look_at, mirror_glass, mirrored, plate, rect, rings,
    slab_side, smooth, stitches, strip)
from jimny_build import Part, offset_poly, round_poly, tube  # noqa: E402

OUT = ROOT / "public" / "assets" / "cars" / "prado_cabin.glb"
kit.road = jb.GROUND = 0.0
kit.MAX_EDGE = 0.26
TO_BODY = (0.0, pb.FRONT_AXLE_Y - pb.S_FRONT, pb.LIFT + pb.GROUND)
EYE = (0.395, 2.47, 1.52)
WHEEL = (0.406, 2.085, 1.228)
WHEEL_TILT = 0.41
LEVER = (0.050, 2.150, 0.975)

jb.MATERIAL_SPECS.update({
    # name: (sRGB 0-255, roughness, metallic, coat)
    "Soft": ((0x36, 0x37, 0x3A), 0.84, 0.0, 0.0),
    "Hard": ((0x28, 0x29, 0x2C), 0.74, 0.0, 0.0),
    "Deep": ((0x0F, 0x0F, 0x10), 0.85, 0.0, 0.0),
    "Gloss": ((0x07, 0x08, 0x0B), 0.20, 0.0, 0.0),
    "Leather": ((0x26, 0x26, 0x29), 0.62, 0.0, 0.0),
    # Brown hide of the seats and armrests; the wheel and the selector stay in black leather.
    "SeatLeather": ((0x33, 0x23, 0x1B), 0.62, 0.0, 0.0),
    "SeatStitch": ((0x4C, 0x38, 0x2E), 0.80, 0.0, 0.0),
    "Satin": ((0x8C, 0x8D, 0x8E), 0.36, 0.75, 0.0),
    "Bright": ((0xC4, 0xC6, 0xC8), 0.22, 0.90, 0.0),
    "Lining": ((0xB6, 0xB3, 0xB4), 0.95, 0.0, 0.0),
    "Carpet": ((0x18, 0x18, 0x19), 0.98, 0.0, 0.0),
    "Mirror": ((0xA8, 0xAC, 0xAE), 0.03, 1.0, 0.0),
    "Print": ((0xFF, 0xFF, 0xFF), 0.60, 0.0, 0.0),
})
labels, wheel_labels = kit.Labels("Labels", 1024), kit.Labels("WheelLabels", 512)


def box(x0, x1, s0, s1, z0, z1, mat, r=0.006, seg=2):
    return kit.rbox(x0, x1, s0, s1, z0, z1, mat, r, seg)


def sewn(targets, path, towards):
    return stitches(targets, path, towards, "SeatStitch")


def key(at, u, v, w, h, mat="Hard", d=0.0, lift=0.004, r=0.0015):
    return plate(at, rect(u - w / 2, u + w / 2, v - h / 2, v + h / 2), d - 0.006, d + lift, mat, r, 1)


def across(profile, x0, x1, mat, n=10, bow=0.0, angle=40):
    """An (s, z) section carried across the car; its ends lie `bow` x² further ahead."""
    xs = [x0 + (x1 - x0) * i / n for i in range(n + 1)]
    return look_at(strip([[(x, s - bow * x * x, z) for x in xs] for s, z in profile], mat, angle), EYE)


def ws_s(x, z):
    return float(pb.ws_s(x, z))


# ---------------------------------------------------------------------------
# Dashboard
# ---------------------------------------------------------------------------
HOUSE = frame(0.0, 1.938, 1.318, 0.15)


def dashboard():
    # Broad upper deck, falling a little from the windscreen to its front edge, and the recess below.
    xs = [-0.735 + 1.47 * i / 14 for i in range(15)]
    rows = [[(x, ws_s(x, 1.296) + 0.006, 1.290) for x in xs], [(x, ws_s(x, 1.350) + 0.012, 1.352) for x in xs],
            [(x, 1.585 + 0.10 * x * x, 1.371) for x in xs]]
    rows += [[(x, s, z) for x in xs] for s, z in ((1.70, 1.366), (1.79, 1.349))]
    objs = [look_at(strip(rows, "Soft", 35), EYE)]
    # Its front edge, the recess to hold on to and the padded wing, with a bright line along the
    # passenger's side. Behind the wheel the instruments take their place.
    edge = bend([(1.78, 1.351), (1.866, 1.328), (1.862, 1.309), (1.836, 1.301), (1.838, 1.278), (1.93, 1.262)], 0.010)
    wing = bend([(1.88, 1.270), (1.960, 1.252), (2.004, 1.234), (2.008, 1.152), (1.965, 1.142), (1.90, 1.142)], 0.016)
    low_wing = bend([(1.88, 1.196), (1.955, 1.210), (2.000, 1.203), (2.008, 1.152), (1.965, 1.142), (1.90, 1.142)], 0.016)
    objs += [across(edge, x0, x1, "Soft", 5, 0.02, 35) for x0, x1 in ((-0.735, -0.160), (0.570, 0.735))]
    # On its way to the middle the wing swells and flows into the centre stack.
    ends = [-0.735, -0.62, -0.50, -0.38, -0.29, -0.262, -0.235, -0.210, -0.188, -0.170, -0.150]

    def swell(x):
        return smooth(-0.275, -0.168, x)
    objs.append(look_at(strip([[(x, s - 0.02 * x * x + 0.006 * swell(x) * (z > 1.146), z + 0.012 * swell(x) * smooth(1.150, 1.235, z)) for x in ends]
                               for s, z in wing], "Soft", 40), EYE))
    objs += [across(wing, 0.570, 0.735, "Soft", 3, 0.02), across(low_wing, 0.262, 0.580, "Soft", 4, 0.02),
             across([(2.0045, 1.2300), (2.0100, 1.2290), (2.0100, 1.2245), (2.0045, 1.2235)], -0.690, -0.232, "Bright", 4, 0.02)]
    # Glove box and lower panels.
    low = bend([(1.93, 1.146), (1.956, 1.138), (1.946, 1.000), (1.925, 0.950), (1.70, 0.905), (1.56, 0.62)], 0.014)
    objs += [across(low, -0.76, -0.150, "Hard", 5), across(low, 0.150, 0.76, "Hard", 5)]
    lid = frame(-0.415, 1.9515, 1.070, -0.072)
    objs += [plate(lid, round_poly(rect(-0.218, 0.218, -0.066, 0.063), 0.010), -0.012, 0.0045, "Hard", 0.0035),
             plate(lid, round_poly([(0.150, 0.026), (0.034, 0.026), (0.034, 0.050), (0.135, 0.050)], 0.006), 0.0, 0.0052, "Deep", 0.0008, 1),
             plate(lid, round_poly([(0.085, 0.032), (0.040, 0.032), (0.040, 0.047), (0.085, 0.047)], 0.003), 0.0, 0.0085, "Gloss", 0.002)]
    # Demister slots along the glass.
    for x0, x1 in ((-0.66, -0.47), (0.47, 0.66)):
        objs += [strip([[(x0 + 0.02 * k, 1.655 + 0.018 * k + e, 1.3712 - 0.0012 * k), (x1 - 0.006 * k, 1.642 + 0.018 * k + e, 1.3716 - 0.0012 * k)][::-1]
                        for e in (0.0, 0.011)], "Deep") for k in range(4)]
    objs.append(look_at(strip([[(x, ws_s(x, 1.350) + e, 1.3650 + 0.13 * (e - 0.045)) for x in xs[2:-2]] for e in (0.040, 0.066)], "Deep"), EYE))
    return objs


def binnacle():
    """One flat-topped housing carries the instruments and the centre screen."""
    outline = round_poly([(0.578, -0.108), (0.578, 0.040), (0.522, 0.087), (-0.146, 0.087), (-0.173, 0.056), (-0.173, -0.108)], 0.010)
    mouth = round_poly([(0.562, -0.101), (0.562, 0.030), (0.512, 0.076), (0.222, 0.076), (0.184, 0.040), (0.184, -0.101)], 0.010)
    floor = round_poly([(0.548, -0.099), (0.548, 0.014), (0.500, 0.050), (0.262, 0.050), (0.232, 0.018), (0.232, -0.099)], 0.010)
    objs = [plate(HOUSE, outline, -0.24, 0.0, "Soft", 0.006, 3, holes=[mouth]),
            look_at(rings(HOUSE, [(mouth, -0.004), (offset_poly(mouth, -0.004), -0.012), (floor, -0.085)], "Hard", 30, True), EYE)]
    # Instrument glass: a wide octagon behind the wheel.
    dial = frame(0.381, 1.882, 1.272, 0.12)
    glass = [(0.126, -0.031), (0.126, 0.026), (0.104, 0.048), (-0.104, 0.048), (-0.126, 0.026), (-0.126, -0.031), (-0.109, -0.048), (0.109, -0.048)]
    objs += [plate(dial, round_poly(offset_poly(glass, 0.006), 0.004), -0.02, -0.001, "Hard", 0.003),
             plate(dial, round_poly(glass, 0.004), -0.02, 0.0005, "Gloss", 0.001, 1)]
    # Centre screen: a proud pane with a cut corner.
    pane = round_poly([(0.1755, -0.080), (0.1755, 0.079), (-0.1345, 0.079), (-0.1580, 0.052), (-0.1580, -0.080)], 0.008)
    objs.append(plate(HOUSE, pane, -0.02, 0.006, "Gloss", 0.0025))
    return objs


def vent(s):
    """Round turbine vent in its pod at the end of the dashboard, and the louvre for the side glass."""
    x, tilt = s * 0.633, 0.05
    at = frame(x, 1.900, 1.297, tilt, -s * 0.06)
    pod = round_poly([(-0.056, -0.064), (0.058, -0.064), (0.058, 0.058), (-0.050, 0.062)], 0.022)
    pod = [(u * s, v) for u, v in pod]
    objs = [plate(at, pod, -0.13, -0.004, "Soft", 0.010, 3, holes=[circle(0.0430, 24)])]

    def turned(profile, mat, n=32, angle=35, bottom=False):
        return look_at(rings(at, [(circle(r, n), d) for r, d in profile], mat, angle, bottom), EYE)
    objs += [turned([(0.0530, -0.012), (0.0525, 0.003), (0.0495, 0.007), (0.0465, 0.006), (0.0450, 0.001)], "Gloss"),
             turned([(0.0470, 0.0060), (0.0462, 0.0072), (0.0452, 0.0060)], "Satin"),
             turned([(0.0452, 0.0035), (0.0420, 0.0045), (0.0405, -0.001)], "Hard"),
             turned([(0.0410, 0.000), (0.0375, -0.030), (0.004, -0.032)], "Deep", bottom=True),
             turned([(0.0125, -0.026), (0.0120, -0.004), (0.0095, 0.000), (0.004, 0.0005)], "Gloss", 20, bottom=True),
             turned([(0.0048, 0.0000), (0.0042, 0.0018), (0.002, 0.002)], "Bright", 12, bottom=True),
             turned([(0.0268, -0.010), (0.0262, -0.005), (0.0245, -0.005), (0.0239, -0.010)], "Hard", 24)]
    for k in range(6):
        a = math.tau * (k + 0.2) / 6
        c, n = math.cos(a), math.sin(a)
        blade = [(0.011 * c - 0.0014 * n, 0.011 * n + 0.0014 * c), (0.0385 * c - 0.0020 * n, 0.0385 * n + 0.0020 * c),
                 (0.0385 * c + 0.0020 * n, 0.0385 * n - 0.0020 * c), (0.011 * c + 0.0014 * n, 0.011 * n - 0.0014 * c)]
        objs.append(plate(at, blade, -0.022, -0.0045, "Hard", 0.0006, 1))
    side = frame(s * 0.7030, 1.868, 1.300, 0.0, -s * 0.8)
    objs.append(plate(side, round_poly(rect(-0.014, 0.014, -0.032, 0.032), 0.006), -0.05, 0.0, "Hard", 0.004))
    objs += [plate(side, rect(-0.009, 0.009, v - 0.0035, v + 0.0035), -0.01, 0.0010, "Deep", 0) for v in (-0.024, -0.012, 0.0, 0.012, 0.024)]
    return objs


# ---------------------------------------------------------------------------
# Centre stack: vents, climate, switches
# ---------------------------------------------------------------------------
STACK_X = -0.028
ICON = {
    "hazard": "M12 4.5L21.5 20.5H2.5ZM12 10L17 18.2H7Z",
    "seat": "M7 4L10 14H17M10 14L8.5 19H18",
    "wheel": "M12 3A9 9 0 1 0 12 21A9 9 0 1 0 12 3M4 11H20M12 13V20",
    "fan": "M12 11C8.5 8 9.5 3.5 12.5 3.5C15.5 3.5 15 8 12 11M13 13C17 11.5 20.8 13.8 19.3 16.4C17.8 19 14 16.9 13 13M11 13C10 16.9 6.2 19 4.7 16.4C3.2 13.8 7 11.5 11 13",
    "front": "M3 8C8 4 16 4 21 8L18 18H6ZM9 15C7 13 11 12 9 10M13 15C11 13 15 12 13 10",
    "rear": "M4 6H20V17H4ZM9 14C7 12 11 11 9 9M14 14C12 12 16 11 14 9",
    "recirculate": "M4 15H20V11L16 7H8L4 11ZM9 12H15M9 12L11 10M9 12L11 14",
    "up": "M5 15L12 8L19 15", "down": "M5 9L12 16L19 9", "left": "M15 5L8 12L15 19", "right": "M9 5L16 12L9 19",
    "back": "M9 6L4 11L9 16M4 11H16A4 4 0 0 1 16 19H12", "phone": "M6 4L9 4L10.5 8.5L8.5 10A11 11 0 0 0 14 15.5L15.5 13.5L20 15V18A2 2 0 0 1 18 20A14 14 0 0 1 4 6A2 2 0 0 1 6 4Z",
    "voice": "M6 9A3 3 0 1 0 6 15V20M12 8C14 10 14 14 12 16M15 6C18 9 18 15 15 18", "sound": "M5 9V15H9L14 19V5L9 9Z",
    "gap": "M6 17H18L16 11H8ZM4 21H20M9 7H15", "lane": "M8 4L4 20M16 4L20 20M12 5V8M12 11V14M12 17V20",
    "speed": "M4 16A8.5 8.5 0 1 1 20 16M12 15L16 9", "brake": "M12 6A6 6 0 1 0 12 18A6 6 0 1 0 12 6M10.5 15V9H13A2 2 0 0 1 13 12.7H10.5M4 6C2 9 2 15 4 18M20 6C22 9 22 15 20 18",
    "hold": "M12 7A5 5 0 1 0 12 17A5 5 0 1 0 12 7M12 9.5V12.5M12 14V14.5M4 6C2 9 2 15 4 18M20 6C22 9 22 15 20 18",
    "lock4": "M4 5H20M4 19H20M12 5V9M12 15V19M9 12H15V15H9ZM10 12V10.5A2 2 0 0 1 14 10.5V12M4 3V7M20 3V7M4 17V21M20 17V21",
    "skid": "M7 11L9 6H15L17 11V15H7ZM9 17C6 19 12 20 8 22M15 17C12 19 18 20 14 22", "lamp": "M12 6A6 6 0 0 1 12 18H9V6ZM6 8L2 7M6 12H2M6 16L2 17",
    "gate": "M3 16H20L18 11L12 9L7 11ZM14 8L20 4", "power": "M12 3V11M7.5 6.5A7 7 0 1 0 16.5 6.5", "window": "M5 19V9L11 5H19V19ZM5 13H19",
    "usb": "M4 12H20M8 12L11 8H14M10 12L13 16H16M18 10L20 12L18 14", "camera": "M4 8H14V16H4ZM14 11L20 8V16L14 13",
}


def level(z):
    """A level face for signs, read from the seats: u to the left, v towards the nose."""
    return lambda u, v, d=0.0: (u, -v, z + d)


def print_key(at, u, v, w, h, what, scale=0.62, d=0.0046, sheet=labels):
    """A sign centred on a key: an icon by name, otherwise words."""
    if what in ICON:
        size = min(w, h) * scale * 1.25
        sheet.add(at, u, v, size, size, ICON[what], d=d)
    elif what:
        sheet.add(at, u, v, w * 0.86, h * scale, what, d=d)


def centre_stack():
    at = frame(STACK_X, 2.020, 1.214, 0.20)
    shell = [(0.162, -0.014), (0.162, 0.024), (0.138, 0.046), (-0.138, 0.046), (-0.162, 0.026), (-0.162, -0.014), (-0.132, -0.050), (0.132, -0.050)]
    gloss = [(0.1505, -0.012), (0.1505, 0.012), (0.132, 0.031), (-0.132, 0.031), (-0.1505, 0.012), (-0.1505, -0.012), (-0.128, -0.036), (0.128, -0.036)]
    mouths = [round_poly(rect(*sorted((s * 0.019, s * 0.137)), -0.0145, 0.0235), 0.005, 3) for s in (1, -1)]
    objs = [plate(at, round_poly(shell, 0.020), -0.13, 0.0, "Soft", 0.009, 3, holes=[round_poly(offset_poly(gloss, -0.004), 0.008, 3)]),
            plate(at, round_poly(gloss, 0.010), -0.02, 0.0045, "Gloss", 0.0025, 2, holes=mouths)]
    for s, mouth in zip((1, -1), mouths):
        objs.append(look_at(rings(at, [(mouth, 0.001), (offset_poly(mouth, -0.002), -0.045)], "Deep", 30, True), EYE))
        x0, x1 = sorted((s * 0.021, s * 0.135))
        for v in (0.0165, -0.0085):
            objs.append(plate(at, rect(x0, x1, v - 0.0009, v + 0.0009), -0.022, -0.004, "Hard", 0))
        # The middle vane carries the bright tips and the knob that aims it.
        mid = s * 0.078
        objs += [plate(at, rect(x0, x1, 0.0010, 0.0065), -0.022, -0.0015, "Hard", 0.0012, 1),
                 *(plate(at, rect(*sorted((mid + e * 0.014, mid + e * 0.054)), 0.0015, 0.0060), -0.003, -0.0002, "Bright", 0.0006, 1) for e in (1, -1)),
                 plate(at, round_poly(rect(mid - 0.0065, mid + 0.0065, -0.0045, 0.0120), 0.003, 3), -0.012, 0.0035, "Gloss", 0.0015)]
        objs += [plate(at, rect(mid + u - 0.0006, mid + u + 0.0006, -0.0135, 0.0225), -0.040, -0.026, "Hard", 0)
                 for u in (-0.045, -0.030, -0.015, 0.0, 0.015, 0.030, 0.045)]
    objs.append(key(at, 0, 0.0045, 0.031, 0.041, "Hard", 0.0045, 0.0045, 0.002))
    labels.add(at, 0, 0.0045, 0.020, 0.020, ICON["hazard"], "#e2453c", 0.0096)
    # Climate: a sloping glass strip over a shelf of twelve keys.
    band = frame(STACK_X, 2.0365, 1.1765, 0.62)
    objs.append(plate(band, round_poly([(0.139, -0.0115), (0.128, 0.0125), (-0.128, 0.0125), (-0.139, -0.0115)], 0.003, 3), -0.02, 0.0, "Gloss", 0.001, 1))
    for u, what in ((0.106, "seat"), (0.090, "fan"), (0.052, "22.0"), (0.018, "fan"), (0.004, "seat"), (-0.018, "A/C"), (-0.048, "22.0"), (-0.080, "AUTO"), (-0.106, "seat")):
        w, h = (0.021, 0.0105) if what == "22.0" else (0.017, 0.0065) if what not in ICON else (0.0115, 0.0115)
        labels.add(band, u, 0.0005, w, h, ICON.get(what, what), "#dfeaf2", 0.0006)
    shelf = frame(STACK_X, 2.047, 1.1585, 0.28)
    objs.append(plate(shelf, round_poly([(0.143, 0.008), (0.134, -0.0095), (-0.134, -0.0095), (-0.143, 0.008)], 0.003, 3), -0.05, 0.0, "Hard", 0.0015, 1))
    signs = ["REAR", "recirculate", "SYNC", "up", "MODE", "fan", "A/C", "down", "OFF", "front", "rear", "seat"]
    for k, what in enumerate(signs):
        u = 0.1255 - 0.02282 * k
        objs.append(key(shelf, u, -0.0008, 0.0216, 0.0142, "Hard", 0.0, 0.0035, 0.0012))
        print_key(shelf, u, -0.0008, 0.0216, 0.0142, what, 0.45, 0.0041)
    # Ribbed switch panel with two keys and the volume knob, then the sockets.
    low = frame(-0.022, 1.990, 1.112, 0.12)
    objs.append(plate(low, round_poly(rect(-0.105, 0.105, -0.0245, 0.0245), 0.004, 3), -0.10, 0.0, "Hard", 0.002))
    objs += [plate(low, rect(-0.031, 0.036, v - 0.0012, v + 0.0012), -0.002, 0.0006, "Deep", 0) for v in (-0.018, -0.0108, -0.0036, 0.0036, 0.0108, 0.018)]
    for u, what in ((0.083, "camera"), (0.053, "IDLE\nUP")):
        objs.append(key(low, u, 0.0, 0.028, 0.034))
        print_key(low, u, 0.0, 0.028, 0.034, what, 0.42)
    objs += [plate(low, round_poly(rect(-0.098, -0.038, -0.017, 0.017), 0.004, 3), -0.004, 0.0015, "Hard", 0.001, 1),
             look_at(rings(low, [(circle(0.0125, 28, -0.082), 0.001), (circle(0.0125, 28, -0.082), 0.012), (circle(0.0112, 28, -0.082), 0.0135)], "Satin"), EYE),
             look_at(rings(low, [(circle(0.0112, 28, -0.082), 0.0135), (circle(0.0100, 28, -0.082), 0.0128), (circle(0.003, 28, -0.082), 0.0128)], "Hard", 30, True), EYE)]
    labels.add(low, -0.054, 0.005, 0.024, 0.0065, "AUDIO", d=0.0021)
    labels.add(low, -0.052, -0.0055, 0.016, 0.0065, "VOL", d=0.0021)
    ports = frame(-0.028, 1.988, 1.076, 0.10)
    objs.append(plate(ports, round_poly(rect(-0.098, 0.098, -0.0105, 0.0105), 0.003, 3), -0.10, 0.0, "Hard", 0.002))
    for u in (0.045, 0.005, -0.035):
        objs += [plate(ports, round_poly(rect(u - 0.0085, u + 0.0085, -0.0038, 0.0038), 0.0036, 4), -0.002, 0.0008, "Satin", 0),
                 plate(ports, round_poly(rect(u - 0.0065, u + 0.0065, -0.0022, 0.0022), 0.0021, 4), -0.002, 0.0012, "Deep", 0)]
        labels.add(ports, u - 0.018, 0.0, 0.010, 0.010, ICON["usb"], d=0.0006)
    objs.append(box(-0.135, 0.105, 1.80, 1.905, 0.95, 1.075, "Deep"))
    return objs


def driver_switches():
    objs = []
    # Start button on its ribbed panel.
    at = frame(0.2085, 1.968, 1.186, 0.10)
    objs.append(plate(at, round_poly([(0.056, -0.046), (0.056, 0.060), (-0.056, 0.060), (-0.056, -0.046)], 0.008), -0.10, 0.0, "Hard", 0.003))
    objs += [plate(at, rect(-0.040, 0.040, v - 0.0012, v + 0.0012), -0.002, 0.0006, "Deep", 0) for v in (-0.030, -0.020, -0.010, 0.0, 0.010, 0.020)]

    def turned(profile, mat, bottom=False):
        return look_at(rings(at, [(circle(r, 28, 0.0, -0.005), d) for r, d in profile], mat, 35, bottom), EYE)
    objs += [turned([(0.0255, 0.0), (0.0250, 0.004), (0.0232, 0.0055)], "Gloss"), turned([(0.0232, 0.0055), (0.0218, 0.0068), (0.0200, 0.0055)], "Bright"),
             turned([(0.0200, 0.0055), (0.0185, 0.0040), (0.004, 0.0040)], "Gloss", True)]
    labels.add(at, 0.0, -0.005, 0.0225, 0.021, "ENGINE\nSTART\nSTOP", d=0.0048)
    two = frame(0.2085, 1.957, 1.098, -0.05)
    for u, what in ((0.0165, "TOW\nHAUL"), (-0.0165, "OFF")):
        objs.append(key(two, u, 0.0, 0.031, 0.028))
        print_key(two, u, 0.0, 0.031, 0.028, what, 0.5)
    # Two rows of switches by the door.
    block = frame(0.607, 1.957, 1.088, -0.05)
    objs.append(plate(block, round_poly(rect(-0.066, 0.066, -0.034, 0.034), 0.006), -0.02, 0.003, "Hard", 0.002))
    for row, signs in ((0.0165, ("lamp", "gate", "skid", "")), (-0.0165, ("wheel", "gate", "fan", "lamp"))):
        for k, what in enumerate(signs):
            u = 0.0465 - 0.031 * k
            objs.append(key(block, u, row, 0.029, 0.027, "Hard", 0.003))
            print_key(block, u, row, 0.029, 0.027, what, 0.5, 0.0076)
    return objs


# ---------------------------------------------------------------------------
# Console: selector, drive modes, cup holders, armrest
# ---------------------------------------------------------------------------
TOP = 0.985


def plan(z):
    """A `frame` seen from above: u to the left, v = metres back from the nose."""
    def at(u, v, d=0.0):
        return (u, v, z + d)
    return at


def console():
    top = plan(TOP)
    cups = round_poly([(-0.022, 2.085), (-0.128, 2.085), (-0.128, 2.415), (-0.022, 2.415)], 0.022)
    tray = round_poly([(0.004, 1.870), (-0.128, 1.870), (-0.128, 2.045), (0.004, 2.045)], 0.018)
    objs = [plate(top, round_poly([(0.158, 1.86), (0.158, 2.475), (-0.146, 2.475), (-0.146, 1.86)], 0.004), -0.02, 0.0, "Hard", 0.004, 2, holes=[cups, tray]),
            look_at(rings(top, [(cups, -0.002), (offset_poly(cups, -0.004), -0.085)], "Hard", 30, True), EYE),
            look_at(rings(top, [(tray, -0.002), (offset_poly(tray, -0.003), -0.025)], "Deep", 30, True), EYE)]
    for s in (2.170, 2.330):
        objs.append(look_at(rings(top, [(circle(0.0445, 20, -0.075, s), d) for d in (-0.004, -0.055)] + [(circle(0.041, 20, -0.075, s), -0.075)], "Deep", 40, True), EYE))
    objs.append(box(-0.126, -0.024, 2.247, 2.253, 0.91, 0.978, "Hard", 0.002))
    # Leather-covered knee pads climb to the dashboard on both sides.
    for sign, x0, x1 in ((1, 0.156, 0.196), (-1, 0.142, 0.188)):
        knee = slab_side(sign, bend([(1.76, 1.135), (1.97, 1.120), (2.075, 1.075), (2.200, 1.018), (2.42, 0.992), (2.47, 0.985)], 0.08, 3)
                         + [(2.47, 0.62), (1.76, 0.62)], x0, x1, "Hard", 0.004)
        objs += [knee, slab_side(sign, [(2.44, 0.984), (2.90, 0.984), (2.90, 0.62), (2.44, 0.62)], 0.120, 0.168, "Hard", 0.02)]
    objs.append(box(-0.13, 0.13, 2.45, 2.895, 0.62, 0.99, "Hard", 0.012))
    # Armrest box.
    rest = cushion([(2.405, 0.990), (2.440, 1.040), (2.60, 1.052), (2.80, 1.050), (2.885, 1.030)], [0.112, 0.128, 0.132, 0.132, 0.126], 0.085, "SeatLeather", 0.0, 0.0, 0.026, 28, 5)
    objs += [rest, *(sewn([rest], [(x, 2.42, 1.05), (x, 2.87, 1.05)], (0, 0, 1)) for x in (0.084, 0.079, -0.079, -0.084))]
    return objs + selector_panel()


def selector_panel():
    metal, up = plan(TOP + 0.003), plan(TOP + 0.007)
    objs = [plate(plan(TOP), round_poly([(0.146, 2.010), (0.146, 2.440), (-0.012, 2.440), (-0.012, 2.010)], 0.006), -0.004, 0.002, "Satin", 0.0015),
            look_at(strip([[(x, s, TOP + 0.003) for x in (0.1445, 0.105, 0.066, 0.028, -0.0105)] for s in (2.012 + 0.0426 * k for k in range(11))], "Satin"), EYE),
            plate(metal, round_poly([(0.097, 2.040), (0.097, 2.262), (0.004, 2.262), (0.004, 2.040)], 0.008), -0.004, 0.004, "Gloss", 0.0015)]
    objs.append(look_at(rings(up, [(round_poly([(0.050 + w, 2.150 - h), (0.050 + w, 2.150 + h), (0.050 - w, 2.150 + h), (0.050 - w, 2.150 - h)], 0.012, 4), d)
                                   for w, h, d in ((0.0385, 0.090, 0.000), (0.0375, 0.088, 0.004), (0.0345, 0.084, 0.004), (0.0335, 0.082, -0.006))], "Gloss", 40), EYE))
    for k, letter in enumerate("PRND"):
        labels.add(level(TOP + 0.007), 0.0915, -2.110 - 0.024 * k, 0.010, 0.011, letter, d=0.0006)
    labels.list[-4][5] = "#ffffff"
    # Drive mode dial and its three keys on a ramp beside the lever.
    ramp = frame(0.1220, 2.125, 1.072, 1.14)
    outline = round_poly([(0.0265, -0.098), (0.0265, 0.045), (0.034, 0.066), (0.034, 0.100), (-0.034, 0.100), (-0.034, 0.066), (-0.0265, 0.045), (-0.0265, -0.098)], 0.012)
    objs.append(plate(ramp, outline, -0.10, 0.0, "Soft", 0.005, 3))

    def turned(profile, mat, n=36, bottom=False):
        return look_at(rings(ramp, [(circle(r, n, 0.0, 0.068), d) for r, d in profile], mat, 35, bottom), EYE)
    objs += [turned([(0.0300, 0.000), (0.0290, 0.004), (0.0280, 0.004)], "Gloss"),
             turned([(0.0270, 0.002), (0.0270, 0.0150), (0.0255, 0.0170), (0.0225, 0.0170)], "Satin"),
             turned([(0.0225, 0.0170), (0.0215, 0.0155), (0.004, 0.0155)], "Gloss", bottom=True)]
    for k in range(18):  # grip of the ring
        a = math.tau * k / 18
        c, n = math.cos(a), math.sin(a)
        objs.append(plate(ramp, [(0.0262 * c - 0.0014 * n, 0.068 + 0.0262 * n + 0.0014 * c), (0.0280 * c - 0.0014 * n, 0.068 + 0.0280 * n + 0.0014 * c),
                                 (0.0280 * c + 0.0014 * n, 0.068 + 0.0280 * n - 0.0014 * c), (0.0262 * c + 0.0014 * n, 0.068 + 0.0262 * n - 0.0014 * c)], 0.003, 0.0145, "Hard", 0))
    labels.add(ramp, 0.0, 0.068, 0.029, 0.015, "MODE\nSELECT", d=0.0162)
    for v, what in ((0.020, "DRIVE\nMODE"), (-0.022, "ECT\n2ND"), (-0.064, "DAC\nCRAWL")):
        objs.append(key(ramp, 0.0, v, 0.037, 0.039))
        labels.add(ramp, 0.0, v - 0.003, 0.027, 0.016, what, d=0.0046)
        objs.append(plate(ramp, rect(-0.004, 0.004, v + 0.0125, v + 0.0145), 0.0, 0.0044, "Satin", 0))
    # Parking brake, and the four-wheel-drive panel ahead of the armrest.
    for v, what in ((2.268, "brake"), (2.305, "hold")):
        objs.append(plate(metal, round_poly([(0.142, v - 0.017), (0.142, v + 0.017), (0.106, v + 0.017), (0.106, v - 0.017)], 0.002, 2), -0.004, 0.005, "Hard", 0.0015, 1))
        labels.add(level(TOP + 0.003), 0.124, -v, 0.018, 0.018, ICON[what], d=0.0056)
    objs.append(plate(metal, round_poly([(0.140, 2.334), (0.140, 2.428), (-0.006, 2.428), (-0.006, 2.334)], 0.006), -0.004, 0.003, "Gloss", 0.0015))
    for u, v, what in ((0.120, 2.357, "skid"), (0.120, 2.404, ""), (0.084, 2.357, "lock4"), (0.084, 2.404, "")):
        objs.append(plate(metal, round_poly([(u + 0.0165, v - 0.0215), (u + 0.0165, v + 0.0215), (u - 0.0165, v + 0.0215), (u - 0.0165, v - 0.0215)], 0.002, 2), 0.0, 0.0065, "Hard", 0.0015, 1))
        if what:
            labels.add(level(TOP + 0.003), u, -v, 0.021, 0.021, ICON[what], d=0.0071)
    labels.add(level(TOP + 0.003), 0.052, -2.381, 0.018, 0.034, "H4\nPUSH\nL4", d=0.0036)
    well = round_poly([(0.036, 2.350), (0.036, 2.412), (0.002, 2.412), (0.002, 2.350)], 0.004, 3)
    objs += [plate(metal, well, 0.0, 0.0036, "Deep", 0)]
    roll = jb.revolve_y([(0.0, -0.014), (0.0125, -0.014), (0.0135, -0.0125), (0.0135, 0.0125), (0.0125, 0.014), (0.0, 0.014)], 18, (0, 0, 0))
    objs += [Part("Roller").add(([(0.019 + y, 2.381 + x, TOP + 0.006 + z) for x, y, z in roll[0]], roll[1]), "Gloss").build(smooth_angle=15),
             box(0.005, 0.033, 2.3795, 2.3825, TOP + 0.0185, TOP + 0.0200, "Satin", 0)]
    return objs


def selector():
    """Knob and leather sleeve about the pivot in the boot."""
    at = plan(0.0)

    def section(w, s, d, r=0.45):
        return round_poly([(w, -s), (w, s), (-w, s), (-w, -s)], min(w, s) * r * 2, 5), d
    def fold(w, s, d, turn):
        """The sleeve is pulled askew between its frame and the knob, so its corners make the creases."""
        c, n = math.cos(turn), math.sin(turn)
        return [(u * c - v * n, u * n + v * c) for u, v in round_poly([(w, -s), (w, s), (-w, s), (-w, -s)], 0.006, 3)], d
    lean = Matrix.Rotation(-0.10, 4, "X")
    parts = [rings(at, [fold(0.0370, 0.086, 0.004, 0.0), fold(0.0390, 0.082, 0.014, 0.0), fold(0.0330, 0.062, 0.034, 0.16), fold(0.0270, 0.044, 0.056, 0.42),
                        fold(0.0265, 0.034, 0.076, 0.50), fold(0.0270, 0.029, 0.096, 0.22), fold(0.0290, 0.027, 0.112, 0.0), fold(0.0255, 0.024, 0.118, 0.0)], "Leather", 32),
             rings(at, [section(0.0200, 0.020, 0.110), section(0.0235, 0.024, 0.122), section(0.0245, 0.026, 0.130), section(0.0340, 0.035, 0.138), section(0.0365, 0.039, 0.148),
                        section(0.0350, 0.038, 0.157), section(0.0290, 0.032, 0.1615)], "Leather", 45),
             rings(at, [section(0.0292, 0.0322, 0.1605), section(0.0280, 0.031, 0.1635), section(0.0215, 0.024, 0.1645), section(0.006, 0.008, 0.1650)], "Gloss", 60, True)]
    for ob in parts:
        ob.data.transform(lean)
    return parts


# ---------------------------------------------------------------------------
# Steering wheel and column. Wheel frame: x left, -y ahead, z up, about its hub.
# ---------------------------------------------------------------------------
def steering_wheel():
    at = frame(0.0, 0.0, 0.0)
    radius, objs = 0.1705, []
    verts, faces, around, section = [], [], 60, 12
    for i in range(around):
        a = math.tau * i / around
        # Thicker where the hands rest, at ten and two.
        grip = 1 + 0.10 * max(0, math.cos(2 * (a - 0.5)) ** 3, math.cos(2 * (a + 0.5 - math.pi)) ** 3) * (math.sin(a) > -0.2)
        for k in range(section):
            b = math.tau * k / section
            rr = radius + 0.0168 * grip * math.cos(b)
            verts.append((rr * math.cos(a), 0.0190 * grip * math.sin(b), rr * math.sin(a)))
            faces.append((i * section + k, i * section + (k + 1) % section, ((i + 1) % around) * section + (k + 1) % section, ((i + 1) % around) * section + k))
    objs.append(Part("Rim").add((verts, faces), "Leather").build(smooth_angle=80))
    for a in (0.62, math.pi - 0.62, -0.72, math.pi + 0.72):  # seams of the rim's cover
        c, n = math.cos(a), math.sin(a)
        ring = [(radius * c + 0.0186 * math.cos(b) * c, 0.0206 * math.sin(b), radius * n + 0.0186 * math.cos(b) * n) for b in (math.tau * k / 12 for k in range(13))]
        objs.append(Part("Seam").add(tube(ring, 0.0011, 5), "Deep").build(smooth_angle=80))
    # Airbag pad: a tall octagon with a pressed panel and the name.
    pad = [(0.080, -0.046), (0.080, 0.020), (0.060, 0.043), (-0.060, 0.043), (-0.080, 0.020), (-0.080, -0.046), (-0.058, -0.088), (0.058, -0.088)]
    inset = [(0.0665, -0.030), (0.0665, 0.016), (0.0550, 0.0300), (-0.0550, 0.0300), (-0.0665, 0.016), (-0.0665, -0.030), (-0.0520, -0.0460), (0.0520, -0.0460)]
    pad_r, inset_r = round_poly(pad, 0.016), round_poly(inset, 0.010)
    objs += [plate(at, pad_r, -0.040, 0.026, "Leather", 0.016, 4),
             plate(at, inset_r, 0.018, 0.0272, "Hard", 0.0012),
             word(at, 0.0, 0.0040, 0.0660, 0.0118, 0.0272)]
    for s in (1, -1):
        # Button block: gloss base, satin bezel on the outside, keys.
        base = [(0.074 * s, -0.050), (0.122 * s, -0.056), (0.151 * s, -0.030), (0.151 * s, 0.012), (0.126 * s, 0.038), (0.074 * s, 0.038)]
        objs += [plate(at, round_poly(base, 0.004, 3), -0.020, 0.006, "Gloss", 0.003),
                 plate(at, round_poly([(0.1200 * s, 0.0385), (0.1275 * s, 0.0390), (0.1535 * s, 0.0130), (0.1535 * s, -0.0310), (0.1240 * s, -0.0575),
                                       (0.1165 * s, -0.0570), (0.1465 * s, -0.0290), (0.1465 * s, 0.0110)], 0.002, 2), -0.004, 0.0085, "Satin", 0.0015, 1)]
        top = [("back", 0.1085), ("phone", 0.0885)] if s > 0 else [("lane", 0.0885), ("gap", 0.1085)]
        for what, x in top:
            objs.append(key(at, s * x, 0.0285, 0.0185, 0.0110, "Hard", 0.006, 0.0035, 0.001))
            print_key(at, s * x, 0.0285, 0.0185, 0.0110, what, 0.62, 0.0102, wheel_labels)
        objs.append(key(at, s * 0.1055, -0.0015, 0.0560, 0.0390, "Hard", 0.006, 0.0030, 0.0025))
        objs.append(key(at, s * 0.1055, -0.0015, 0.0200, 0.0130, "Hard", 0.009, 0.0025, 0.001))
        if s > 0:
            wheel_labels.add(at, 0.1055, -0.0015, 0.0130, 0.0085, "OK", d=0.0121)
            for what, u, v in (("up", 0.0, 0.0135), ("down", 0.0, -0.0135), ("left", 0.019, 0.0), ("right", -0.019, 0.0)):
                wheel_labels.add(at, 0.1055 + u, -0.0015 + v, 0.0075, 0.0075, ICON[what], d=0.0096)
        else:
            wheel_labels.add(at, -0.1055, -0.0015, 0.0180, 0.0060, "CANCEL", d=0.0121)
            for what, u, v, w in (("RES +", 0.0165, 0.0125, 0.0170), ("–", 0.0165, -0.0135, 0.007), ("speed", -0.0165, 0.0125, 0.0095), ("gap", -0.0165, -0.0130, 0.0095)):
                wheel_labels.add(at, -0.1055 + u, -0.0015 + v, w, 0.0068 if what not in ICON else w, ICON.get(what, what), d=0.0096)
        objs.append(key(at, s * 0.1045, -0.0300, 0.0520, 0.0125, "Hard", 0.006, 0.0032, 0.001))
        objs.append(key(at, s * 0.1000, -0.0452, 0.0420, 0.0115, "Hard", 0.006, 0.0032, 0.001))
        if s > 0:
            objs.append(plate(at, rect(0.092, 0.122, -0.0325, -0.0275), 0.008, 0.0108, "Deep", 0.0008, 1))
            wheel_labels.add(at, 0.0845, -0.0300, 0.0080, 0.0080, ICON["sound"], d=0.0098)
            wheel_labels.add(at, 0.1000, -0.0452, 0.0095, 0.0095, ICON["voice"], d=0.0098)
        else:
            for what, u in (("left", 0.014), ("right", -0.014)):
                wheel_labels.add(at, -0.1045 + u, -0.0300, 0.0085, 0.0085, ICON[what], d=0.0098)
            wheel_labels.add(at, -0.1000, -0.0452, 0.0170, 0.0065, "MODE", d=0.0098)
        # Arms from the hub to the rim, behind the buttons.
        objs.append(plate(at, round_poly([(0.05 * s, -0.040), (0.163 * s, -0.034), (0.163 * s, 0.020), (0.05 * s, 0.026)], 0.008), -0.024, -0.004, "Hard", 0.006))
    # Lower spoke: a broad yoke around a gloss insert, down to the rim.
    yoke = [(0.074, -0.072), (0.082, -0.104), (0.086, -0.150), (0.050, -0.1625), (-0.050, -0.1625), (-0.086, -0.150), (-0.082, -0.104), (-0.074, -0.072)]
    hollow = [(0.058, -0.078), (0.064, -0.108), (0.058, -0.134), (-0.058, -0.134), (-0.064, -0.108), (-0.058, -0.078)]
    hollow_r = round_poly(hollow, 0.008)
    objs += [plate(at, round_poly(yoke, 0.010), -0.018, 0.004, "Hard", 0.006, 3, holes=[hollow_r]),
             look_at(rings(at, [(hollow_r, 0.0015), (offset_poly(hollow_r, -0.004), -0.012)], "Gloss", 30, True), (0, 1, 0)),
             look_at(rings(at, [(offset_poly(hollow_r, 0.0030), 0.0040), (offset_poly(hollow_r, 0.0015), 0.0058), (offset_poly(hollow_r, 0.0002), 0.0040)], "Satin", 60), (0, 1, 0)),
             plate(at, round_poly([(0.055, -0.070), (0.055, 0.045), (-0.055, 0.045), (-0.055, -0.070)], 0.02), -0.075, -0.020, "Hard", 0.012)]
    return objs


def word(at, u, v, width, height, d):
    """TOYOTA in raised letters, as on the airbag pad. Strokes come from the body's lettering."""
    count, gap = 6, 0.20
    stroke, letter = 0.21, (width / height + gap) / count - gap
    part = Part("Word")
    x = -width / 2
    for c in "TOYOTA":
        shapes = pb.ring_o(letter, stroke) if c == "O" else pb.STROKES[c](letter, stroke)
        for outer, holes in shapes:
            loops = [[(-(x + p[0] * height) + u, v + (p[1] - 0.5) * height) for p in ring] for ring in (outer, *holes)]
            flat = [p for ring in loops for p in ring]
            base = kit.tessellate_polygon([[(a, b, 0) for a, b in ring] for ring in loops])
            n, faces, start = len(flat), [], 0
            faces += [tuple(n + i for i in f) for f in base]
            for ring in loops:
                m = len(ring)
                faces += [(start + i, start + (i + 1) % m, n + start + (i + 1) % m, n + start + i) for i in range(m)]
                start += m
            part.add(([at(a, b, d + k) for k in (0.0, 0.0012) for a, b in flat], faces), "Bright")
        x += (letter + gap) * height
    return part.build()


def column():
    at = frame(WHEEL[0], WHEEL[1] - 0.075, WHEEL[2] - 0.010, WHEEL_TILT - 0.05)
    objs = [plate(at, round_poly([(0.062, -0.050), (0.062, 0.022), (0.045, 0.042), (-0.045, 0.042), (-0.062, 0.022), (-0.062, -0.050), (-0.040, -0.066), (0.040, -0.066)], 0.014),
                  -0.150, 0.006, "Hard", 0.012, 3)]
    # The low housing that watches the driver, on top of the column: it stays under the instruments.
    top = frame(WHEEL[0], 1.978, 1.268, 0.25)
    objs.append(plate(top, round_poly([(0.060, -0.045), (0.054, -0.006), (0.044, 0.0), (-0.044, 0.0), (-0.054, -0.006), (-0.060, -0.045)], 0.006), -0.045, 0.0, "Gloss", 0.004))
    # Stalks: lights on the left, wipers on the right.
    for side in (1, -1):
        reach = [(WHEEL[0] + side * x, WHEEL[1] - 0.070 + b, 1.238 + h) for x, b, h in ((0.050, 0.0, 0.0), (0.110, 0.006, 0.004), (0.172, 0.014, 0.008))]
        objs += [Part("Stalk").add(tube(reach, 0.0075, 10), "Hard").build(smooth_angle=60),
                 Part("Tip").add(tube([(WHEEL[0] + side * 0.162, WHEEL[1] - 0.0575, 1.2455), (WHEEL[0] + side * 0.206, WHEEL[1] - 0.052, 1.2485)], 0.0100, 12), "Hard").build(smooth_angle=40)]
    return objs


# ---------------------------------------------------------------------------
# Pillars, side walls, doors and roof
# ---------------------------------------------------------------------------
WALL = -0.048  # inner trim of the greenhouse, from the outer skin


def skin(sign):
    """Glass side of the body as a map (s, z, inwards < 0) -> point."""
    return lambda s, z, off: (sign * (float(pb.green_x(s, z)) + off), s, z)


def loop_list(corners, step=0.15):
    return [tuple(map(float, p)) for p in pb.fillet(corners, step=step)]


FRONT_WINDOW = loop_list([(1.797, 1.234, .008), (1.806, 1.376, .02), (2.066, 1.684, .15), (2.641, 1.6895, .012), (2.566, 1.2395, .012)])
REAR_WINDOW = loop_list([(2.752, 1.242, .012), (2.784, 1.6945, .012), (3.361, 1.6975, .010), (3.337, 1.361, .008), (3.305, 1.354, .06), (3.085, 1.243, .30)])
REAR_LIGHT = loop_list([(3.386, 1.698, .008), (3.513, 1.698, .008), (3.566, 1.336, .008), (3.364, 1.328, .008)])
QUARTER = loop_list([(3.600, 1.345, .03), (4.316, 1.352, .09), (4.216, 1.698, .09), (3.560, 1.697, .03)])


def windows(sign):
    """Inside of the door frames and the quarter wall around their glass."""
    eye, fn = (0, 2.9, 1.45), skin(sign)

    def wall(outer, hole, mat):
        """The opening is a little smaller than the pane, so that its edge and the paint stay hidden."""
        return lined(fn, outer, offset_poly(hole, -0.007), mat, WALL, -0.004, eye)
    return [
        wall([(1.796, 1.200), (2.665, 1.200), (2.728, 1.714), (2.110, 1.714), (2.022, 1.660), (1.794, 1.392)], FRONT_WINDOW, "Hard"),
        wall([(2.685, 1.200), (3.3405, 1.200), (3.3745, 1.714), (2.747, 1.714)], REAR_WINDOW, "Hard"),
        wall([(3.3405, 1.200), (3.655, 1.200), (3.553, 1.714), (3.3745, 1.714)], REAR_LIGHT, "Hard"),
        wall([(3.570, 1.200), (4.500, 1.200), (4.420, 1.714), (3.546, 1.714)], QUARTER, "Lining"),
    ]


def windscreen():
    """Dark border of the glass and the trims of its pillars with their handles."""
    inner = []
    lo = [(x, 1.268) for x in (-0.775 + 1.55 * i / 8 for i in range(9))]
    hi = [(x, 1.7375 - 0.066 * x * x) for x in (0.60 - 1.20 * i / 8 for i in range(9))]
    side = [(0.640, 1.700), (0.670, 1.655), (0.696, 1.570), (0.738, 1.420)]
    for x, z in lo + side[::-1] + hi + [(-x, z) for x, z in side]:
        inner.append((x * 0.94, 1.30 + (z - 1.268) * 0.90 - 0.042 * smooth(0.38, 0.57, abs(x)) * smooth(1.55, 1.68, z)))
    border = [(-0.80, 1.255), (0.80, 1.255), (0.752, 1.45), (0.690, 1.66), (0.60, 1.745), (-0.60, 1.745), (-0.690, 1.66), (-0.752, 1.45)]
    return [lined(lambda x, z, off: (x, ws_s(x, z) + off, z), border, inner, "Deep", 0.004, 0.003, EYE)]


def pillar_a(sign):
    zs = [1.250, 1.300, 1.360, 1.420, 1.480, 1.540, 1.600, 1.650, 1.700, 1.735]
    rows, spine = [], []
    for z in zs:
        t = smooth(1.30, 1.70, z)
        foot = 0.055 * (1 - smooth(1.33, 1.46, z))  # it widens over the end of the dashboard
        xg = 0.742 - 0.300 * (z - 1.30) - 0.09 * max(0, z - 1.55) - foot
        glass = jb.Vector((xg, ws_s(xg, z) + 0.004, z))
        sd = max(1.794, 1.794 + (z - 1.392) * 0.851) + 0.010
        door = jb.Vector((float(pb.green_x(sd, z)) + WALL + 0.002, sd, z))
        away = jb.Vector((-0.55, 0.80, 0.0)).normalized()
        mid = (glass + door) / 2
        rows.append([door + jb.Vector((0.014, 0.004, 0)), door + away * 0.012, mid + away * (0.034 - 0.006 * t) + (door - glass) * 0.18,
                     mid + away * (0.036 - 0.006 * t) - (door - glass) * 0.16, glass + away * 0.016, glass])
        spine.append(mid + away * 0.034)
    rows = [[(sign * p.x, p.y, p.z) for p in row] for row in rows]
    objs = [look_at(strip(rows, "Hard", 60), EYE)]
    # Grab handle.
    up = (spine[8] - spine[4]).normalized()
    out = jb.Vector((-0.62, 0.78, 0)).normalized()
    a, b = spine[4] - up * 0.010, spine[8]
    path = bend([a, a + out * 0.030 + up * 0.034, b + out * 0.030 - up * 0.034, b], 0.026)
    grip = tube([(sign * x, y, z) for x, y, z in path], 0.0155, 10)
    objs.append(Part("Handle").add(grip, "Hard").build(smooth_angle=60))
    # Tweeter in an angular plate that leans with the foot of the pillar, ribbed towards the door.
    at = frame(sign * 0.672, 1.812, 1.392, 0.16, -sign * 0.50)

    def out(*points):
        return [(sign * u, v) for u, v in points]
    objs += [plate(at, round_poly(out((-0.031, -0.026), (0.010, -0.038), (0.029, 0.029), (-0.014, 0.036)), 0.004), -0.060, 0.0, "Hard", 0.003),
             look_at(rings(at, [(circle(0.0165, 20, -0.001 * sign, 0.001), 0.0004), (circle(0.0135, 20, -0.001 * sign, 0.001), -0.002),
                                (circle(0.0100, 20, -0.001 * sign, 0.001), 0.0030), (circle(0.0040, 20, -0.001 * sign, 0.001), 0.0050)], "Deep", 40, True), EYE)]
    objs += [plate(at, out(*((0.0135 + 0.25 * v + u, v + e) for u, e in ((0, -0.0012), (0.007, -0.0012), (0.007, 0.0012), (0, 0.0012)))), -0.002, 0.0016, "Gloss", 0)
             for v in (0.0055 * k - 0.0245 for k in range(9))]
    return objs


def upright(sign, plan_line, z0, z1, lean, mat, rows=6, base=1.22):
    """A pillar cover: `plan_line` [(s, inwards)] at height `base`, leaning back by `lean` per metre."""
    fn = skin(sign)
    low = [[fn(s, max(z, 1.20), off)[:1] + (s, z) for s, off in plan_line] if z < 1.20 else [fn(s + lean * (z - base), z, off) for s, off in plan_line]
           for z in (z0 + (z1 - z0) * k / rows for k in range(rows + 1))]
    return look_at(strip(low, mat, 45), (0, 2.75, (z0 + z1) / 2))


def pillars_behind(sign):
    cover = [(2.632, WALL + 0.004), (2.640, -0.066), (2.662, -0.080), (2.738, -0.080), (2.760, -0.066), (2.768, WALL + 0.004)]
    foot = [(s, off - 0.006 if off < WALL else off) for s, off in cover]
    rear = [(3.560, WALL + 0.004), (3.566, -0.072), (3.584, -0.084), (3.640, -0.084), (3.658, -0.072), (3.664, WALL + 0.004)]
    objs = [upright(sign, cover, 1.16, 1.716, 0.122, "Hard"), upright(sign, foot, 0.62, 1.18, 0.0, "Hard", 4),
            upright(sign, rear, 1.33, 1.716, -0.190, "Lining"), upright(sign, rear, 0.62, 1.18, 0.0, "Hard", 4)]
    # Belt from its anchor down to the reel.
    fn = skin(sign)
    line = [fn(2.708 + 0.122 * (z - 1.22), max(z, 1.20), -0.086)[:1] + (2.708 + 0.122 * (max(z, 1.2) - 1.22), z) for z in (1.60, 1.40, 1.20, 0.80)]
    objs.append(look_at(strip([[(x, s - 0.023, z), (x, s + 0.023, z)] for x, s, z in line], "Deep"), (0, 2.7, 1.2)))
    objs.append(slab_side(sign, [(2.728, 1.575), (2.788, 1.575), (2.794, 1.635), (2.734, 1.635)], float(pb.green_x(2.75, 1.60)) - 0.094, float(pb.green_x(2.75, 1.60)) - 0.068, "Hard", 0.014))
    return objs


CARD = [(1.262, 0.000), (1.264, -0.020), (1.257, -0.036), (1.236, -0.045), (1.200, -0.048), (1.165, -0.040), (1.085, -0.030), (1.030, -0.040), (0.90, -0.046), (0.62, -0.036)]


def hinge(s, z):
    """The front doors thicken towards the dashboard, most of all below the release."""
    return (0.060 + 0.028 * (1 - smooth(1.02, 1.12, z))) * (1 - smooth(1.98, 2.42, s))


def card(sign, s0, s1, top=lambda s: 0.0, mat="Soft"):
    """Door panel: padded roll under the glass, then the hard lower half."""
    ss = [s0 + (s1 - s0) * k / 10 for k in range(11)]

    def row(z, off):
        return [(sign * (float(pb.green_x(s, 1.22)) + WALL + 0.004 + off - (hinge(s, z) if off else 0.0)), s, z + top(s) * smooth(1.0, 1.2, z)) for s in ss]
    return [look_at(strip([row(z, off) for z, off in CARD[:6]], mat, 60), (0, 2.6, 1.3)), look_at(strip([row(z, off) for z, off in CARD[5:]], "Hard", 40), (0, 2.6, 1.0))]


def door_parts(sign, s0, s1, n=1.0):
    """Armrest, pull, release and pocket of a door whose panel runs from s0 to s1; `n` scales the switch pod."""
    wall = float(pb.green_x((s0 + s1) / 2, 1.22)) + WALL

    def flank(points, x0, x1, mat, r=0.006, corner=0.02):
        """An (s, z) outline standing out from the door by x0..x1, with edges rounded by r."""
        at = wall - hinge(sum(s for s, _ in points) / len(points), sum(z for _, z in points) / len(points))
        side = Part("Flank").add(jb.prism_x(round_poly(points, corner, 4), *sorted((sign * (at - x0), sign * (at - x1)))), mat)
        return kit.finish(side.build(), r)
    a, b = s0 + 0.16, s1 - 0.06
    objs = [
        # Dished release with its satin lever, ahead of the armrest.
        flank([(a + 0.03, 1.112), (a + 0.215, 1.104), (a + 0.27, 1.140), (a + 0.27, 1.186), (a + 0.05, 1.196), (a, 1.160)], 0.0, 0.0440, "Deep", 0.002, 0.03),
        flank([(a + 0.055, 1.144), (a + 0.215, 1.128), (a + 0.215, 1.150), (a + 0.055, 1.171)], 0.0, 0.058, "Satin", 0.005, 0.007),
        # Padded insert under the glass.
        flank([(a + 0.300, 1.082), (a + 0.300, 1.150), (a + 0.325, 1.200), (b, 1.200), (b, 1.082)], 0.0, 0.056, "Leather", 0.014, 0.03),
        # Armrest: a leather pad behind the raised switch pod.
        flank([(a + 0.22 * n, 0.965), (a + 0.24 * n, 1.028), (b, 1.036), (b, 0.950)], 0.0, 0.098, "SeatLeather", 0.014),
        flank([(a - 0.03, 0.930), (a + 0.01, 1.036), (a + 0.24 * n, 1.052), (a + 0.27 * n, 0.950)], 0.0, 0.092, "Hard", 0.012),
        # Pocket and speaker.
        flank([(a + 0.02, 0.640), (a + 0.02, 0.770), (b, 0.800), (b, 0.640)], 0.0, 0.055, "Hard", 0.012),
    ]
    return objs, wall, a


def front_door(sign):
    objs, wall, a = door_parts(sign, 1.80, 2.66)
    objs += card(sign, 1.70, 2.662)
    # Window switches on the pod: four for the driver, one for the passenger.
    at = plan(0.0)
    count = [(0.035, a + 0.055), (0.065, a + 0.055), (0.035, a + 0.105), (0.065, a + 0.105)] if sign > 0 else [(0.050, a + 0.085)]
    for off, s in count:
        z = 1.036 + (s - a - 0.01) / 0.23 * 0.016
        objs.append(plate(at, [(sign * (wall - off) + u, s + v) for u, v in round_poly(rect(-0.011, 0.011, -0.018, 0.018), 0.003, 3)], z - 0.002, z + 0.0065, "Gloss", 0.002))
        labels.add(level(z), sign * (wall - off), -s, 0.012, 0.012, ICON["window"], d=0.0071)
    objs.append(look_at(rings(lambda u, v, d: (sign * (wall - 0.026 - d), 1.935 + u, 0.800 + v), [(circle(0.074, 32), 0.0), (circle(0.072, 32), 0.012), (circle(0.066, 32), 0.012), (circle(0.060, 32), 0.006)], "Deep", 30, True), (0, 2.2, 1.0)))
    return objs


def rear_door(sign):
    rise = lambda s: 0.10 * smooth(3.08, 3.36, s)  # noqa: E731  the belt climbs behind the second row
    return door_parts(sign, 2.74, 3.42, 0.7)[0] + card(sign, 2.70, 3.60, rise)


def rear_wall(sign):
    """Quarter panel over the rear wheel, and the corner beside the tailgate."""
    objs = card(sign, 3.56, 4.52, lambda s: 0.09, "Hard")
    wall = float(pb.green_x(4.0, 1.22)) + WALL
    objs += [kit.finish(Part("Arch").add(jb.prism_x(round_poly([(3.42, 0.62), (3.50, 0.92), (3.62, 1.00), (4.20, 1.00), (4.38, 0.90), (4.42, 0.62)], 0.05), *sorted((sign * (wall - 0.17), sign * wall))), "Hard").build(), 0.02, 3)]
    rows = []
    for z in (0.62, 0.80, 1.00, 1.20, 1.30, 1.42, 1.54, 1.64, 1.72):
        wide = 0.632 - 0.13 * max(0, z - 1.30)
        s0 = 4.500 - 0.156 * max(0, z - 1.20)
        x0 = float(pb.green_x(s0, max(z, 1.20))) + WALL - 0.002 - (0.028 if z < 1.2 else 0.0)
        s1 = gate_s(wide, z)
        rows.append([(sign * x0, s0 - 0.01, z), (sign * (x0 - 0.010), s0 + 0.030, z), (sign * (wide + 0.02), s1 - 0.035, z), (sign * (wide - 0.01), s1, z)])
    objs += [look_at(strip(rows[:5], "Hard", 50), (0, 3.6, 1.0)), look_at(strip(rows[4:], "Lining", 50), (0, 3.6, 1.5))]
    return objs


def gate_s(x, z):
    """Inner face of the tailgate."""
    return float(pb.back_s(x, max(z, 1.29))) - 0.055


def tailgate():
    def fn(x, z, off):
        return (x, gate_s(x, z) + off, z)
    crown = [(x, roof_z(x, 4.58) + 0.012) for x in (0.588, 0.50, 0.36, 0.18, 0.0, -0.18, -0.36, -0.50, -0.588)]  # up into the lining
    outer = [(0.640, 1.30), *crown, (-0.640, 1.30)]
    hole = round_poly([(0.575, 1.350), (0.535, 1.668), (-0.535, 1.668), (-0.575, 1.350)], 0.06, 6)
    panel = [(-0.655, 0.62), (0.655, 0.62), (0.645, 1.31), (-0.645, 1.31)]
    at = frame(0.0, gate_s(0, 1.0) + 0.004, 0.0)
    flat = lambda u, v, d: at(u, v, -d)  # noqa: E731  the gate faces forward
    return [lined(fn, outer, hole, "Hard", 0.0, 0.045, (0, 3.6, 1.5)), plate(flat, panel, -0.03, 0.0, "Hard", 0.01),
            plate(flat, round_poly(rect(-0.50, 0.50, 0.74, 1.22), 0.06), 0.0, 0.014, "Hard", 0.008),
            plate(flat, round_poly(rect(-0.16, 0.16, 1.235, 1.285), 0.02), 0.0, 0.022, "Hard", 0.008)]


def roof_z(x, s):
    """Lower face of the lining."""
    edge = between(s, ((1.86, 1.655), (1.92, 1.672), (1.99, 1.694), (2.12, 1.708)))
    wide = float(pb.green_x(s, 1.705)) + WALL
    crown = float(pb.ROOF_C(s)) - 0.046
    return edge + max(0.0, crown - edge) * (1 - min(1, abs(x) / wide) ** 5)


def between(x, table):
    """Straight lines through the points of `table`."""
    for (x0, y0), (x1, y1) in zip(table, table[1:]):
        if x <= x1:
            return y0 + (y1 - y0) * max(0, (x - x0) / (x1 - x0))
    return table[-1][1]


def lining():
    ts = [-1, -0.97, -0.9, -0.78, -0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6, 0.78, 0.9, 0.97, 1]
    rows = []
    for q in (0.0, 0.02, 0.06, 0.11, 0.18, 0.27, 0.36, 0.46, 0.56, 0.66, 0.76, 0.86, 0.94, 1.0):
        row = []
        for t in ts:
            xf = 0.668 * t
            zf = 1.702 - 0.10 * xf * xf
            front = ws_s(xf, zf) + 0.005
            s = front + (4.585 - front) * q
            x = t * (0.668 if q == 0 else float(pb.green_x(s, 1.705)) + WALL + 0.002)
            row.append((x, s, zf if q == 0 else roof_z(x, s)))
        rows.append(row)
    objs = [look_at(strip(rows, "Lining", 60), EYE)]
    # Sunroof: the shade inside its frame.
    hatch = round_poly([(0.40, 2.30), (0.40, 2.72), (-0.40, 2.72), (-0.40, 2.30)], 0.05)

    def under(u, v, d):
        return (u, v, roof_z(u, v) - d)
    objs += [look_at(rings(under, [(offset_poly(hatch, 0.024), 0.0005), (offset_poly(hatch, 0.018), 0.006), (offset_poly(hatch, 0.004), 0.006), (offset_poly(hatch, 0.0), -0.012)], "Lining", 40), EYE)]
    # Lamp and switch console behind the mirror.
    objs += [plate(under, round_poly([(0.095, 2.060), (0.085, 2.225), (-0.085, 2.225), (-0.095, 2.060)], 0.03), -0.004, 0.016, "Lining", 0.007),
             *(plate(under, round_poly([(u + 0.026, 2.150), (u + 0.026, 2.205), (u - 0.026, 2.205), (u - 0.026, 2.150)], 0.008), 0.012, 0.0175, "Bright", 0.001, 1) for u in (0.045, -0.045)),
             *(plate(under, round_poly([(u + 0.017, 2.085), (u + 0.017, 2.125), (u - 0.017, 2.125), (u - 0.017, 2.085)], 0.004), 0.012, 0.019, "Hard", 0.0015, 1) for u in (0.050, 0.0, -0.050))]
    return objs


def roof_parts(sign):
    """Visor and the handles over the doors."""
    def under(u, v, d):
        return (sign * u, v, roof_z(u, v) - d)
    visor = round_poly([(0.165, 1.945), (0.165, 2.075), (0.200, 2.092), (0.555, 2.105), (0.590, 2.075), (0.575, 1.985)], 0.025)
    objs = [plate(under, visor, 0.006, 0.020, "Lining", 0.006),
            plate(under, round_poly([(0.300, 2.000), (0.300, 2.060), (0.450, 2.068), (0.450, 2.008)], 0.008), 0.016, 0.0215, "Hard", 0.001, 1)]
    for s in ((2.28, 3.02) if sign < 0 else (3.02,)):
        x = float(pb.green_x(s, 1.70)) - 0.085
        grip = [(sign * (x + a), s + b, 1.728 - c) for a, b, c in bend([(0.010, -0.095, 0.0), (-0.012, -0.075, 0.034), (-0.012, 0.075, 0.034), (0.010, 0.095, 0.0)], 0.022)]
        objs.append(Part("Grip").add(tube(grip, 0.0095, 8), "Lining").build(smooth_angle=60))
    return objs


# Inside mirror: its middle, and how far it is turned to the driver and down [rad]
MIRROR, MIRROR_TURN, MIRROR_TILT = (0.0, 2.060, 1.602), 0.28, -0.07


def mirror():
    """Housing and foot of the inside mirror: a thin black frame, narrower below, with its keys under the middle."""
    at = frame(*MIRROR, MIRROR_TILT, MIRROR_TURN)
    shape = round_poly([(0.123, -0.034), (0.131, 0.036), (-0.131, 0.036), (-0.123, -0.034)], 0.011)
    stem = tube([(0.0, 2.045, 1.612), (0.0, 1.995, 1.665), (0.0, 1.930, 1.705)], 0.0105, 10)
    keys = [plate(at, rect(x - w, x + w, -0.0385, -0.030), -0.010, 0.001, "Deep", 0.001, 1) for x, w in ((0.0, 0.010), (0.020, 0.005), (-0.020, 0.005))]
    return keys + [plate(at, shape, -0.028, 0.004, "Deep", 0.006, 3), Part("Stem").add(stem, "Hard").build(smooth_angle=60),
            plate(frame(0.0, 1.905, 1.690, -0.85), round_poly(rect(-0.075, 0.075, -0.050, 0.045), 0.02), -0.05, 0.012, "Hard", 0.010, 3)]


# The glass of a door mirror lies this far back from the nose, deep in its frame [m]
DOOR_GLASS = pb.MIRROR[3] - 0.024


def mirror_wells():
    """Walls between the frames of the door mirrors and their glass."""
    rows = [[(x, s, z) for x, z in [*q, q[0]]] for q, s in ((pb.mirror_outline(d), s) for d, s in (
        (0.0170, pb.MIRROR[3] - 0.0005), (0.0195, pb.MIRROR[3] - 0.012), (0.0225, DOOR_GLASS - 0.001)))]
    return [strip([[(sign * x, s, z) for x, s, z in row[::-sign]] for row in rows], "Deep", 40) for sign in (1, -1)]


def glasses():
    """The mirrors one looks into, each a node of its own."""
    inside = mirror_glass("MirrorInside", frame(*MIRROR, MIRROR_TILT, MIRROR_TURN)(0, 0, 0.0052), round_poly([(0.1175, -0.0290), (0.1250, 0.0305), (-0.1250, 0.0305), (-0.1175, -0.0290)], 0.007),
                          lambda u, v: land_behind(v * 0.5 + 0.10), MIRROR_TURN, MIRROR_TILT)
    door = pb.mirror_outline(0.0215)
    (x0, z0), (x1, z1) = door.min(0), door.max(0)
    x, z = (x0 + x1) / 2, (z0 + z1) / 2
    return [inside] + [mirror_glass(name, (sign * x, DOOR_GLASS, z), [(sign * (u - x), h - z) for u, h in door], lambda u, v: land_behind(v - 0.1), -sign * 0.065)
                       for name, sign in (("MirrorLeft", 1), ("MirrorRight", -1))]


# ---------------------------------------------------------------------------
# Seats and floor
# ---------------------------------------------------------------------------
def posts(x, s, z, lean):
    return [Part("Post").add(tube([(x + e, s, z - 0.06), (x + e, s + 0.10 * lean, z + 0.04)], 0.006, 8), "Bright").build(smooth_angle=60) for e in (-0.055, 0.055)]


def front_seat(sign):
    x = sign * 0.388
    base = cushion([(1.965, 0.945), (2.030, 0.988), (2.24, 0.978), (2.49, 0.955)], [0.235, 0.262, 0.262, 0.240], 0.17, "SeatLeather", x, 0.030, 0.045, 28, 7)
    back = cushion([(2.470, 0.93), (2.452, 1.08), (2.520, 1.30), (2.610, 1.515)], [0.240, 0.262, 0.250, 0.165], 0.125, "SeatLeather", x, 0.040, 0.045, 36, 12)
    head = cushion([(2.612, 1.535), (2.632, 1.62), (2.668, 1.710)], [0.128, 0.138, 0.122], 0.095, "SeatLeather", x, 0.010, 0.032, 28, 6)
    objs = [base, back, head, *posts(x, 2.655, 1.515, 0.35)]
    # Sewn seams: both sides of the middle panels, and across the backrest.
    for e in (-0.150, 0.150):
        objs += [sewn([base], [(x + e, 2.02, 1.05), (x + e, 2.45, 1.05)], (0, 0, 1)),
                 sewn([back], [(x + e, 2.45, 1.02), (x + e * 0.92, 2.50, 1.30), (x + e * 0.72, 2.56, 1.47)], (0, -1, 0.35))]
    objs += [sewn([back], [(x - 0.14, 2.46, 1.20), (x, 2.46, 1.165), (x + 0.14, 2.46, 1.20)], (0, -1, 0.3)), sewn([base], [(x - 0.145, 2.06, 1.05), (x + 0.145, 2.06, 1.05)], (0, 0, 1)),
             # Plinth, rails and the buckle beside the console.
             box(x - 0.215, x + 0.215, 2.03, 2.50, 0.66, 0.86, "Hard", 0.03, 3), box(sign * 0.150 - 0.012, sign * 0.150 + 0.012, 2.455, 2.500, 0.90, 1.015, "Deep", 0.006)]
    return objs


def rear_seats():
    objs = []
    for x, half in ((0.415, 0.212), (0.0, 0.175), (-0.415, 0.212)):
        objs += [cushion([(2.90, 0.930), (2.96, 0.962), (3.18, 0.950), (3.40, 0.935)], [half - 0.01, half, half, half], 0.17, "SeatLeather", x, 0.012, 0.04, 20, 5),
                 cushion([(3.385, 0.92), (3.392, 1.06), (3.462, 1.28), (3.535, 1.475)], [half, half, half, half - 0.03], 0.115, "SeatLeather", x, 0.014, 0.04, 20, 5)]
        if x:
            objs += [cushion([(3.540, 1.495), (3.560, 1.565), (3.585, 1.640)], [0.115, 0.125, 0.110], 0.085, "SeatLeather", x, 0.006, 0.03, 16, 3), *posts(x, 3.58, 1.475, 0.35)]
    objs.append(box(-0.60, 0.60, 2.95, 3.42, 0.62, 0.84, "Deep", 0.02))
    for x in (0.31, -0.31):  # third row
        objs += [cushion([(3.80, 0.955), (3.86, 0.985), (4.02, 0.978), (4.18, 0.965)], [0.225, 0.235, 0.235, 0.23], 0.13, "SeatLeather", x, 0.010, 0.035, 16, 3),
                 cushion([(4.165, 0.95), (4.190, 1.10), (4.250, 1.27), (4.300, 1.385)], [0.23, 0.235, 0.23, 0.20], 0.10, "SeatLeather", x, 0.010, 0.035, 16, 4),
                 cushion([(4.305, 1.400), (4.320, 1.450), (4.338, 1.500)], [0.105, 0.115, 0.10], 0.07, "SeatLeather", x, 0.0, 0.026, 14, 2)]
    return objs


def floor():
    line = [(1.45, 1.30), (1.45, 0.86), (1.66, 0.625), (2.40, 0.625), (3.28, 0.625), (3.29, 0.745), (4.74, 0.745)]
    objs = [across(line, -0.80, 0.80, "Carpet", 4, angle=20)]
    objs += [look_at(strip([[(x, 1.44, z), (x, 1.86, z)] for z in (0.60, 1.30)], "Hard"), (0, 1.7, 1.0)) for x in (0.742, -0.742)]
    for x, w, z, mat in ((0.36, 0.062, 0.800, "Deep"), (0.225, 0.026, 0.770, "Deep")):  # brake and accelerator
        objs += [plate(frame(x, 1.700, z, 0.55), round_poly(rect(-w, w, -0.045, 0.045), 0.010), -0.010, 0.0, mat, 0.003),
                 *(plate(frame(x, 1.700, z, 0.55), rect(-w + 0.008, w - 0.008, v - 0.003, v + 0.003), -0.002, 0.003, "Hard", 0.001, 1) for v in (-0.026, -0.013, 0.0, 0.013, 0.026)),
                 Part("Arm").add(tube([(x, 1.690, z), (x, 1.60, z + 0.11), (x, 1.56, z + 0.20)], 0.009, 8), "Deep").build(smooth_angle=60)]
    return objs


# ---------------------------------------------------------------------------
# Assembly
# ---------------------------------------------------------------------------
def build():
    jb.wipe_scene()
    fixed = dashboard() + binnacle() + mirrored(vent) + centre_stack() + driver_switches() + console() + column()
    fixed += windscreen() + mirrored(pillar_a) + mirrored(windows) + mirrored(pillars_behind) + mirrored(front_door) + mirrored(rear_door)
    fixed += mirrored(rear_wall) + tailgate() + lining() + mirrored(roof_parts) + mirror() + mirror_wells() + mirrored(front_seat) + rear_seats() + floor()
    static, mirrors = join(fixed, "Cabin"), glasses()
    at = frame(0.381, 1.882, 1.272, 0.12)
    dials, screen = empty("ClusterMount", at(0, 0, 0.0012), math.degrees(0.12)), empty("ScreenMount", HOUSE(0.015, 0.0015, 0.0068), math.degrees(0.15))
    wheel_mount = empty("WheelMount", WHEEL, math.degrees(WHEEL_TILT))
    wheel = hang(join(steering_wheel(), "SteeringWheel"), wheel_mount)
    signs = hang(wheel_labels.build(), wheel)
    lever = join(selector(), "SelectorLever")
    lever.location = LEVER
    printed = labels.build()
    for ob in (static, dials, screen, wheel_mount, lever, printed, *mirrors):
        ob.location = [a + b for a, b in zip(ob.location, TO_BODY)]
    kit.export(OUT, (static, wheel, signs, lever, printed, *mirrors), (static,), printed=True)


build()
