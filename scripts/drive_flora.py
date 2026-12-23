"""Grows the páramo and cloud-forest leaves of the Paseo del Cocora and bakes them into one atlas.

Everything is modelled here leaf by leaf except the bark and the moss sprigs, which are CC0 scans of
Poly Haven: <src> holds bark_willow_{diff,disp,nor_gl}_1k.jpg and the 1k glTF of moss_01.
  1. blender -b --factory-startup -P scripts/drive_flora.py -- <src> public/assets/drive   (Cycles passes to <src>/bake)
  2. python3 scripts/drive_flora.py <src> public/assets/drive                              (composes flora_c and flora_n)
  3. CHECK_GPU=1 node scripts/drive-cards.mjs <src>, then step 2 again                    (far cards: cards_c and cards_n)
Cells of the atlas: src/world/drive/flora/cells.json, in texels of a 2048 square, origin at the top left.
"""
import json, math, os, random, sys
import numpy as np

SRC, OUT = sys.argv[-2:]
RAW = f'{SRC}/bake'
CELLS = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../src/world/drive/flora/cells.json')))
SIZE = 2048
# Tiles repeat; the rest are cut-outs.
TILES = {'thatch': 1.2, 'cushion': .4, 'bark': 1.0, 'moss': .6, 'fibre': .5, 'smooth': .8}

lerp = lambda a, b, t: np.asarray(a) * (1 - t) + np.asarray(b) * t
unit = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
smooth = lambda t: (lambda c: c * c * (3 - 2 * c))(np.clip(t, 0, 1))


class Soup:
    """Grown sheets gathered into one mesh with a colour per vertex. x right, y up, z towards the camera."""

    def __init__(self, seed):
        self.v, self.f, self.c, self.n, self.r = [], [], [], 0, np.random.RandomState(seed)

    def sheets(self, points, colours):
        """Many grids at once: (count, rows, cols, 3)."""
        k, r, c = points.shape[:3]
        i = np.arange(k * r * c).reshape(k, r, c) + self.n
        self.v.append(points.reshape(-1, 3))
        self.c.append(np.broadcast_to(colours, points.shape).reshape(-1, 3))
        self.f.append(np.stack([i[:, :-1, :-1], i[:, :-1, 1:], i[:, 1:, 1:], i[:, 1:, :-1]], -1).reshape(-1, 4))
        self.n += k * r * c

    def blade(self, at, way, face, length, width, colour, outline, fold=0., curl=0., twist=0., rows=10, cols=5, relief=None):
        """A leaf that grows along `way` with its upper side to `face`; `curl` bends the tip away from it."""
        t, s = np.linspace(0, 1, rows)[:, None], np.linspace(-1, 1, cols)[None]
        way, face = unit(np.asarray(way, float)), np.asarray(face, float)
        x = unit(np.cross(way, face))
        n = np.cross(x, way)
        a = curl * t ** 1.3
        step = length / (rows - 1)
        d = np.cos(a) * way - np.sin(a) * n
        spine = np.asarray(at) + np.concatenate([np.zeros((1, 3)), np.cumsum(d[:-1] * step, 0)])
        up, w = np.sin(a) * way + np.cos(a) * n, outline(t) * width / 2
        side = np.cos(twist * t) * x + np.sin(twist * t) * up
        up = np.cos(twist * t) * up - np.sin(twist * t) * x
        lift = np.abs(s) * w * math.sin(fold) + (relief(t, s) if relief else 0)
        points = spine[:, None] + side[:, None] * (s * w * math.cos(fold))[..., None] + up[:, None] * lift[..., None]
        self.sheets(points[None], colour(t, s)[None])

    def hairs(self, roots, ways, length, width, colours, bend=None, rows=3):
        """Fine flat fibres, all at once; `bend` is added towards the tip."""
        t = np.linspace(0, 1, rows)[None, :, None]
        length = np.broadcast_to(length, len(roots))[:, None, None]
        spine = roots[:, None] + ways[:, None] * t * length + (0 if bend is None else bend[:, None] * t ** 2 * length)
        side = unit(np.stack([ways[:, 1], -ways[:, 0], np.zeros(len(ways))], -1))[:, None] * (1 - .8 * t) * width / 2
        self.sheets(np.stack([spine - side, spine + side], 2), colours[:, None, None])


def lanceolate(peak, base, tip=1.):
    """Half width along a leaf: `base` at the stalk, 1 at `peak`, pointed end."""
    def f(t):
        up = base + (1 - base) * np.sin(np.clip(t / peak, 0, 1) * math.pi / 2)
        down = np.clip(1 - ((t - peak) / (1 - peak)).clip(0) ** 2, 0, 1) ** tip
        return np.where(t < peak, up, down)
    return f


# --- Moor ---------------------------------------------------------------------------------------------------------

def espeletia(o, tone, wool, dry):
    """A frailejón leaf, one unit long: thick, quilted by its veins, rolled at the rim and covered in wool."""
    r, shape = o.r, lanceolate(.54, .40, .95)
    vein = lambda t, s: np.abs(((t - .42 * np.abs(s) * .3) * 26) % 1 - .5) * 2

    def relief(t, s):
        quilt = .0065 * (1 - vein(t, s) ** 6) * (1 - np.abs(s) ** 4)
        return quilt - .010 * np.exp(-(s / .09) ** 2) + .006 * np.exp(-((np.abs(s) - .16) / .1) ** 2) - .024 * np.clip(np.abs(s) - .82, 0, 1) ** 2 * 9

    def colour(t, s):
        blotch = .5 + .5 * np.sin(t * 9 + s * 2 + 1) * np.sin(t * 23 - s * 3)
        c = lerp(tone[0], tone[1], (.25 + .5 * blotch)[..., None] * (1 - .3 * t[..., None]))
        c = lerp(c, wool, (.60 * vein(t, s) ** 7 * (1 - np.abs(s)) + 1.2 * np.exp(-(s / .06) ** 2) + smooth((np.abs(s) - .78) / .2))[..., None].clip(0, 1))
        return lerp(c, wool, (.9 * smooth(1 - t / .25))[..., None])

    o.blade((0, -.5, 0), (0, 1, 0), (0, 0, 1), .985, .186, colour, shape, rows=420, cols=61, relief=relief, fold=.10)
    n = 26000
    t, s = r.rand(n) ** .9 * .97, r.uniform(-1, 1, n)
    rim = np.arange(n) < 6000
    s[rim] = np.sign(s[rim]) * r.uniform(.93, 1.0, rim.sum())
    at = np.stack([s * shape(t) * .093, t * .985 - .5, .006 + .01 * r.rand(n) + .010 * np.abs(s)], -1)
    turn = r.normal(0, .55, n) + s * .5 * (1 + rim)
    way = np.stack([np.sin(turn), np.cos(turn), r.uniform(-.1, .35, n)], -1)
    shine = r.uniform(.72, 1.2, n)[:, None]
    # Felt keeps the colour of the leaf under it; only the rim is bare wool.
    felt = lerp(colour(t, s), wool, np.where(rim, .9, .16 + .2 * r.rand(n))[:, None])
    o.hairs(at, unit(way), r.uniform(.006, .017, n), .00085, felt * shine * lerp((1, 1, 1), dry, (r.rand(n) * .6)[:, None]), r.normal(0, .35, (n, 3)) * [1, 1, .2])


def leaf(o):
    espeletia(o, [(.165, .225, .070), (.270, .325, .130)], (.520, .530, .310), (1, .95, .80))


def grey(o):
    espeletia(o, [(.150, .158, .092), (.230, .226, .145)], (.400, .395, .305), (1, .93, .84))


def dead_leaf(o, at, way, face, length, width, tone, r, rows=26, cols=9):
    """A dry leaf: rolled, twisted and crumpled."""
    p, q = r.rand(6) * 6.28, r.uniform(.8, 1.3, 3)
    relief = lambda t, s: width * (.20 * np.sin(t * 11 * q[0] + p[0] + s * 2) * s + .13 * np.sin(t * 23 * q[1] + p[1]) + .09 * np.sin(s * 5 + t * 17 * q[2] + p[2]))
    colour = lambda t, s: np.asarray(tone) * (.55 + .75 * t * q[0] + .28 * np.sin(t * 31 + p[3] + s * 4) * np.sin(s * 7 + p[4]) + .55 * np.exp(-(s / .12) ** 2))[..., None].clip(.12)
    o.blade(at, way, face, length, width, colour, lanceolate(.6, .5, .5), fold=r.uniform(.2, .9) * r.choice([1, 1, -1]), curl=r.uniform(-.7, 1.0), twist=r.normal(0, .8), rows=rows, cols=cols, relief=relief)


DRY = [(.060, .042, .030), (.105, .072, .046), (.155, .115, .078), (.230, .195, .150), (.300, .265, .215)]


def dead(o):
    r = o.r
    p = r.rand(4) * 6.28
    relief = lambda t, s: .010 * np.sin(t * 13 + p[0] + s * 2) * s + .008 * np.sin(t * 29 + p[1]) + .005 * np.sin(s * 6 + t * 19)
    colour = lambda t, s: lerp(DRY[2], DRY[4], (.45 + .4 * np.sin(t * 7 + p[2]) * np.sin(s * 3 + t * 17) + .5 * np.exp(-(s / .10) ** 2))[..., None].clip(0, 1))
    o.blade((0, -.5, 0), (.02, 1, 0), (0, 0, 1), .98, .19, colour, lanceolate(.58, .45, .5), rows=300, cols=41, relief=relief, fold=.35)
    n = 5000
    t, s = r.rand(n) * .95, r.uniform(-1, 1, n)
    at = np.stack([s * lanceolate(.58, .45, .5)(t) * .09, t - .49, .03 + np.abs(s) * .03], -1)
    o.hairs(at, unit(np.stack([r.normal(0, .4, n), np.ones(n), np.zeros(n)], -1)), .03, .0014, np.asarray(DRY[4]) * r.uniform(.5, 1.25, n)[:, None])


def wrap(put, x, y, side, reach):
    """Calls `put` again for what crosses an edge, so the tile repeats."""
    for ox in (-side, 0, side):
        for oy in (-side, 0, side):
            if abs(x + ox) < side / 2 + reach and abs(y + oy) < side / 2 + reach:
                put(x + ox, y + oy)


def thatch(o):
    """The coat of the column: years of dead leaves hanging over each other."""
    side, rows, per = TILES['thatch'], 15, 15
    for j in range(rows):
        for i in range(per):
            r = np.random.RandomState(j * 97 + i)
            x, y = ((i + .5 * (j % 2) + r.uniform(-.3, .3)) / per - .5) * side, ((j + r.uniform(-.4, .4)) / rows - .5) * side + .12
            tone = np.asarray(DRY[r.choice(5, p=[.20, .30, .26, .16, .08])]) * r.uniform(.8, 1.2)
            state = r.randint(1 << 30)
            way, length, width = (r.normal(0, .20), -1, r.uniform(.10, .34)), r.uniform(.20, .32), r.uniform(.055, .085)
            wrap(lambda px, py: dead_leaf(o, (px, py, -.03), way, (0, .1, 1), length, width, tone, np.random.RandomState(state), 18, 7), x, y, side, .34)
    s = side
    o.sheets(np.array([[[(-s, -s, -.09), (s, -s, -.09)], [(-s, s, -.09), (s, s, -.09)]]], float), np.array([.022, .016, .011]))


def skirt(o):
    """One row of the coat, 0.67 m wide and 0.2 m deep, for the layers that stand off the column."""
    r = o.r
    for i in range(34):
        x, tone = (i + r.uniform(-.4, .4)) / 33 * .66 - .33, np.asarray(DRY[r.choice(5, p=[.12, .26, .32, .20, .10])]) * r.uniform(.8, 1.2)
        dead_leaf(o, (x, .112 - r.uniform(0, .02), r.uniform(-.02, .02)), (r.normal(0, .16), -1, r.uniform(-.1, .1)), (0, .1, 1), r.uniform(.12, .205), r.uniform(.036, .056), tone, r, 18, 7)


def cushion(o):
    """Hard cushion of tiny rosettes."""
    side, n = TILES['cushion'], 40
    for j in range(n):
        for i in range(n):
            r = np.random.RandomState(j * 211 + i)
            x, y = ((i + r.uniform(.1, .9)) / n - .5) * side, ((j + r.uniform(.1, .9)) / n - .5) * side
            lump = .5 + .5 * math.sin(2 * math.pi * x / side + 1.1 * math.sin(2 * math.pi * y / side)) * math.sin(4 * math.pi * y / side)
            tone = lerp((.085, .150, .022), (.235, .270, .060), .2 + .5 * lump + r.uniform(-.2, .3)) * (1 if r.rand() < .94 else np.array([1.7, 1.0, .9]))
            size, turn, tip = r.uniform(.0055, .0085), r.rand() * 6.28, r.uniform(.4, .8)

            def put(px, py):
                a = turn + np.arange(8) * 2 * math.pi / 8
                for k, q in enumerate(a):
                    rise = .5 + .9 * (k % 2)
                    o.blade((px, py, lump * .012), (math.cos(q), math.sin(q), rise), (-math.cos(q), -math.sin(q), 1), size, size * .62,
                            lambda t, s: tone * (.35 + .9 * t)[..., None] * np.ones_like(s)[..., None], lanceolate(.5, .5), curl=tip, rows=4, cols=3)
            wrap(put, x, y, side, .01)
    s = side
    o.sheets(np.array([[[(-s, -s, -.002), (s, -s, -.002)], [(-s, s, -.002), (s, s, -.002)]]], float), np.array([.030, .042, .010]))


STRAW = [(.095, .072, .036), (.180, .215, .060), (.330, .285, .120), (.480, .400, .235), (.330, .225, .165)]


def grass(o, roots, ways, bend, length, width, rows=9):
    """Wiry leaves: brown at the foot, green along the middle, straw or wine at the tip."""
    n, r = len(roots), o.r
    t = np.linspace(0, 1, rows)[None, :, None]
    green, dry = lerp(STRAW[1], STRAW[2], r.rand(n)[:, None] ** 2), np.asarray(STRAW)[r.choice([2, 3, 3, 4], n)]
    c = np.where(t < .30, lerp(STRAW[0], green[:, None], smooth(t / .3)), lerp(green[:, None], dry[:, None], smooth((t - .3) / .55)))
    old = (r.rand(n) < .32)[:, None, None]
    c = np.where(old, lerp(STRAW[0], dry[:, None] * .95, smooth(t / .4)), c) * r.uniform(.70, 1.2, n)[:, None, None]
    spine = roots[:, None] + (ways[:, None] * t + bend[:, None] * t ** 2.2) * length[:, None, None]
    d = unit(np.gradient(spine, axis=1))
    side = unit(np.stack([d[..., 1], -d[..., 0], np.zeros(d.shape[:2])], -1)) * np.where(t > .55, 1 - .85 * (t - .55) / .45, 1) * width / 2
    o.sheets(np.stack([spine - side, spine + side], 2), c[:, :, None])


def blades(o):
    r, n = o.r, 30
    x = r.uniform(-1, 1, n)
    ways = unit(np.stack([x * .055 + r.normal(0, .025, n), np.ones(n), r.normal(0, .08, n)], -1))
    grass(o, np.stack([x * .05, np.full(n, -.445), r.uniform(-.01, .01, n)], -1), ways, np.stack([r.normal(0, .06, n), np.zeros(n), r.uniform(0, .1, n)], -1),
          r.uniform(.55, .90, n), .0052)


def clump(o):
    """A whole tussock from the side: a fountain of leaves, 1.4 m wide."""
    r, n = o.r, 900
    a, tilt = r.rand(n) * 6.283, np.abs(r.normal(0, .55, n)).clip(0, 1.35)
    ways = np.stack([np.cos(a) * np.sin(tilt), np.cos(tilt), np.sin(a) * np.sin(tilt)], -1)
    fall = .10 + .42 * np.sin(tilt)
    grass(o, np.stack([np.cos(a) * .06, np.full(n, -.55), np.sin(a) * .06], -1), ways, np.stack([np.cos(a) * .25, -fall * 1.1, np.sin(a) * .25], -1), r.uniform(.50, .98, n), .0085)


def ring_of(o, at, face, count, length, width, colour, tilt, shape, curl=.5, turn=0., rows=6, cols=3):
    """Leaves or petals around an axis; `tilt` is their angle to it."""
    face = unit(np.asarray(face, float))
    x = unit(np.cross(face, (0, 1, .01) if abs(face[1]) < .9 else (1, 0, 0)))
    y = np.cross(face, x)
    for k in range(count):
        a = turn + k * 2 * math.pi / count + o.r.normal(0, .06)
        out = math.cos(a) * x + math.sin(a) * y
        o.blade(at, out * math.sin(tilt) + face * math.cos(tilt), face, length * o.r.uniform(.88, 1.1), width, colour, shape, curl=curl, rows=rows, cols=cols)


flat = lambda rgb, foot=.7: lambda t, s: np.asarray(rgb) * (foot + (1 - foot) * t)[..., None] * np.ones_like(s)[..., None]


def composite(o, at, face, size, fresh):
    """Flower head of a frailejón: yellow rays around a mustard disc, on a woolly cup."""
    r, face = o.r, unit(np.asarray(face, float))
    wool, ray = ((.55, .50, .24), (.80, .56, .020)) if fresh else ((.36, .27, .14), (.42, .25, .060))
    ring_of(o, at - face * .10 * size, face, 13, .46 * size, .22 * size, flat(wool, .6), 1.15, lanceolate(.4, .8), curl=-.5)
    for k in range(2):
        ring_of(o, at, face, 21, (.47 - .05 * k) * size, .066 * size, flat(ray, .75), 1.30 - .22 * k + (0 if fresh else .35), lanceolate(.7, .6, .3), curl=.5 if fresh else 1.6, turn=k * .15)
    n = 210
    a, q = np.arange(n) * 2.39996, np.sqrt((np.arange(n) + .5) / n)
    x = unit(np.cross(face, (0, 1, .01)))
    y = np.cross(face, x)
    root = at + (np.cos(a) * q)[:, None] * x * .23 * size + (np.sin(a) * q)[:, None] * y * .23 * size + face * (.09 * (1 - q ** 2))[:, None] * size
    core = lerp((.30, .17, .020), (.62, .40, .030), (q > .55)[:, None] * 1.) * r.uniform(.7, 1.2, n)[:, None] * (1 if fresh else .55)
    for i in range(n):
        out = np.cos(a[i]) * x + np.sin(a[i]) * y
        o.blade(root[i] - out * .016 * size, out + face * .4, face - out * .4, .036 * size, .026 * size, flat(core[i], .3), lanceolate(.5, .5), rows=4, cols=3)


def flower(o, fresh):
    composite(o, np.zeros(3), (.0, .10, 1), .94, fresh)


def stalk(o):
    """Woolly flower stalk with small bracts, eight times as long as wide."""
    s = np.linspace(-1, 1, 13)[None]
    t = np.linspace(0, 1, 60)[:, None]
    p = np.stack([s * .042 * np.ones_like(t), (t - .5) * np.ones_like(s), .042 * np.sqrt(1 - s ** 2) * np.ones_like(t)], -1)
    o.sheets(p[None], lerp((.40, .33, .12), (.56, .50, .24), t[..., None]) * (.6 + .4 * np.sqrt(1 - s ** 2))[..., None])
    n, r = 5200, o.r
    x = r.uniform(-1, 1, n)
    o.hairs(np.stack([x * .042, r.uniform(-.5, .47, n), .043 * np.sqrt(1 - x ** 2) + .002], -1), unit(np.stack([x * .8 + r.normal(0, .4, n), np.ones(n), .3 * np.ones(n)], -1)),
            r.uniform(.012, .03, n), .0011, np.array([.68, .60, .30]) * r.uniform(.6, 1.15, n)[:, None], r.normal(0, .3, (n, 3)))


def twig(o, points, width, tone):
    p = np.asarray(points, float)
    d = unit(np.gradient(p, axis=0))
    side = unit(np.stack([d[:, 1], -d[:, 0], np.zeros(len(p))], -1))
    s = np.linspace(-1, 1, 5)
    w = np.linspace(width, width * .4, len(p))[:, None, None] / 2
    o.sheets((p[:, None] + side[:, None] * s[None, :, None] * w + np.array([0, 0, 1]) * np.sqrt(1 - s ** 2)[None, :, None] * w)[None], np.asarray(tone) * (.6 + .4 * np.sqrt(1 - s ** 2))[None, None, :, None])


def shoot(at, angle, lean, length, bend, steps, r):
    """A stem in the picture plane that wanders and rises towards the camera by `lean`."""
    p, a, out = np.asarray(at, float), angle, []
    for _ in range(steps):
        out.append(p.copy())
        a += bend / steps + r.normal(0, .05)
        p = p + np.array([math.sin(a), math.cos(a), lean]) * length / steps
    return np.array(out)


def chite(o, flowers):
    """Hypericum: wiry red stems packed with needle leaves, open yellow flowers at the tips."""
    r = o.r
    tips = []

    def grow(at, angle, lean, length, depth):
        p = shoot(at, angle, lean, length, r.normal(0, .3), 16, r)
        twig(o, p, .006 if depth else .0035, (.155, .070, .038))
        way = unit(np.gradient(p, axis=0))
        for k in range(3 if depth else 2, 16):
            if depth and k % 2 == 0 and k < 14:
                for side in (-1, 1):
                    if r.rand() < .85:
                        grow(p[k], angle + side * r.uniform(.35, .75), lean + r.normal(0, .3), length * r.uniform(.30, .46) * (1.15 - k / 22), depth - 1)
            for q in range(6 if depth == 0 or k > 9 else 0):
                a = q * math.pi / 3 + k
                x = np.cross(way[k], (0, 0, 1))
                out = math.cos(a) * x + math.sin(a) * np.array([0, 0, 1])
                tone = lerp((.055, .110, .022), (.190, .240, .050), min(1, k / 15 * .7 + r.uniform(0, .35)))
                o.blade(p[k] + way[k] * r.uniform(-.004, .004), way[k] * .8 + out, way[k] - out, r.uniform(.011, .017), .0034, flat(tone, .75), lanceolate(.5, .6), rows=4, cols=3)
        if depth == 0:
            tips.append((p[-1], way[-1]))

    for k in range(5):
        grow((r.uniform(-.02, .02), -.30, r.uniform(-.03, .03)), (k - 2) * .17 + r.normal(0, .05), r.normal(0, .15), r.uniform(.42, .56), 2 if k % 2 == 0 else 1)
    if flowers:
        for i in r.permutation(len(tips))[:16]:
            at, way = tips[i]
            face = unit(way + np.array([0, .1, 1.0]) + r.normal(0, .35, 3))
            size = r.uniform(.011, .015)
            ring_of(o, at + np.array([0, 0, .01]), face, 5, size, size * .85, flat((.80, .53, .012), .8), 1.25, lanceolate(.65, .4, .4), curl=.3)
            ring_of(o, at + np.array([0, 0, .011]), face, 12, size * .45, .0010, flat((.75, .40, .02)), .5, lanceolate(.5, 1))


# --- Cloud forest -------------------------------------------------------------------------------------------------

def frond(o):
    """Right half of a tree-fern frond 2.4 m long, twice divided. The other half is its mirror image."""
    r = o.r
    left = -.225
    twig(o, np.stack([np.full(30, left), np.linspace(-1.2, 1.17, 30), np.zeros(30)], -1), .030, (.120, .085, .040))
    n = 27
    for i in range(n):
        t = (i + .6) / n
        y = -1.2 + 2.36 * (.13 + .87 * t)
        span = .43 * min(1, .40 + 2.6 * t) * (1 - t ** 3.2) ** .8 * r.uniform(.94, 1.03) + .02
        rise = .26 + .50 * t + r.normal(0, .02)
        way, steps = np.array([math.cos(rise), math.sin(rise), 0]), max(5, int(span / .0165))
        tone = lerp((.062, .125, .020), (.185, .265, .055), .25 + .5 * t + r.uniform(-.12, .2))
        root = np.array([left, y, .004])
        droop = r.uniform(.10, .30)
        path = lambda k: root + way * span * k - np.array([0, .10 * k * k * span, droop * k * k * span * .5])
        twig(o, np.array([path(k) for k in np.linspace(0, 1, 9)]), .0050, tone * .8)
        for j in range(steps):
            k = (j + .5) / steps
            long = .050 * min(1, .55 + 3 * k) * (1 - k ** 2.4) ** .7 * (.55 + .45 * span / .43) + .006
            for side in (-1, 1):
                d = side * np.array([-way[1], way[0], 0]) + way * .34
                o.blade(path(k), d + np.array([0, 0, r.uniform(-.25, .10)]), (0, r.normal(0, .12), 1), long, .0135, lambda t_, s_: tone * (.72 + .38 * t_ - .20 * np.exp(-(s_ / .2) ** 2) + .1 * np.sign(np.sin(t_ * 34)))[..., None],
                        lambda t_: lanceolate(.25, .85, .9)(t_) * (.86 + .14 * np.sin(t_ * 34)), curl=.45, fold=-.18, rows=12, cols=5)


def fern(o):
    """Right half of a simple fern frond 0.6 m long."""
    left, n, r = -.075, 40, o.r
    twig(o, np.stack([np.full(20, left), np.linspace(-.3, .29, 20), np.zeros(20)], -1), .006, (.110, .085, .030))
    for i in range(n):
        t = (i + .5) / n
        long = .140 * min(1, .45 + 2.2 * t) * (1 - t ** 2.6) ** .85 + .004
        tone = lerp((.055, .125, .022), (.170, .260, .050), .2 + .55 * t + r.uniform(-.1, .2))
        o.blade((left, -.3 + .585 * (.06 + .93 * t), 0), (1, .30 + .35 * t, r.uniform(-.2, .05)), (0, 0, 1), long, .0158, lambda t_, s_: tone * (.75 + .3 * t_ - .2 * np.exp(-(s_ / .16) ** 2))[..., None],
                lambda t_: lanceolate(.2, .9, .8)(t_) * (.90 + .10 * np.sin(t_ * 40)), curl=.5, fold=-.12, rows=14, cols=5)


def pinnate(o, at, way, face, size, tone, r):
    """Compound leaf of an encenillo: small toothed leaflets along a winged midrib."""
    way, face = unit(np.asarray(way, float)), unit(np.asarray(face, float))
    x = unit(np.cross(way, face))
    n = 6
    curl = r.uniform(.2, .7)
    path = lambda t: at + way * size * t - face * size * .35 * curl * t * t
    colour = lambda t, s: tone * (.80 + .32 * t - .22 * np.exp(-(s / .18) ** 2))[..., None]
    o.blade(at, way, face, size, size * .05, colour, lambda t: np.ones_like(t), curl=curl * .7, rows=6, cols=3)
    for k in range(n):
        t = .20 + .74 * k / (n - .4)
        long = size * (.24 + .14 * math.sin(t * 3.0))
        for side in (-1, 1):
            o.blade(path(t), side * x + way * .55 - face * .15, face + side * x * r.uniform(-.1, .3), long, long * .46, colour, lambda t_: lanceolate(.45, .35, .7)(t_) * (.92 + .08 * np.sin(t_ * 40)), curl=.35, fold=.15, rows=9, cols=5)
    o.blade(path(.97), way - face * .3, face, size * .30, size * .15, colour, lanceolate(.45, .35, .7), curl=.3, fold=.15, rows=9, cols=5)


def oval(o, at, way, face, size, tone, r):
    """Thick oval leaf with a pale midrib."""
    colour = lambda t, s: lerp(tone * (.85 + .25 * t)[..., None] * (1 - .10 * (np.abs((t - .35 * np.abs(s)) * 9 % 1 - .5) < .1)[..., None]), np.asarray(tone) * 1.5 + .03, (.8 * np.exp(-(s / .07) ** 2))[..., None])
    o.blade(at, way, face, size, size * r.uniform(.40, .50), colour, lanceolate(.55, .14, .6), curl=r.uniform(.1, .9), fold=r.uniform(.05, .35), twist=r.normal(0, .25), rows=14, cols=9)


SMALL = [(.070, .120, .026), (.150, .200, .050), (.210, .120, .045)]
BROAD = [(.045, .092, .024), (.120, .180, .050), (.260, .230, .070)]


def spray(o, kind, dense):
    """A leafy shoot one unit tall, or for the inside of a crown a ball of leaves."""
    r = o.r
    tones, make, size = (SMALL, pinnate, .150) if kind == 'small' else (BROAD, oval, .150)

    def tuft(at, way, count, young):
        turn = r.rand() * 6.28
        for q in range(count):
            a = turn + q * 2.39996
            out = np.array([math.cos(a), math.sin(a) * .6, math.sin(a + 1.2) * .6])
            tone = lerp(tones[0], tones[1], np.clip(young * .5 + r.uniform(-.1, .5), 0, 1)) if r.rand() > .02 + .04 * young else np.asarray(tones[2])
            way_ = unit(way * .55 + out * r.uniform(.7, 1.1) - np.array([0, .12, 0]))
            make(o, at, way_, unit(np.array([0, .45, 1.0]) + way * .3 + r.normal(0, .38, 3)), size * r.uniform(.72, 1.12), tone, r)

    if dense:
        for i in range(150 if kind == 'small' else 260):
            a, q = r.rand() * 6.28, r.rand() ** .5
            q *= .33 + .045 * math.sin(a * 3 + 1) + .03 * math.sin(a * 7)
            tuft(np.array([math.cos(a) * q, math.sin(a) * q, r.uniform(-.3, .3) * (1 - q)]), unit(np.array([math.cos(a), math.sin(a), .5])), 2 if kind == 'small' else 1, r.rand() * .8)
        return

    def grow(at, angle, lean, length, depth):
        steps = 9 if depth else 6
        p = shoot(at, angle, lean, length, r.normal(0, .35), steps, r)
        twig(o, p, .013 if depth else .007, (.085, .060, .038))
        way = unit(np.gradient(p, axis=0))
        for k in range(2, steps):
            if depth and k < steps - 1:
                side = 1 if k % 2 else -1
                grow(p[k], angle + side * r.uniform(.5, .95), lean + r.normal(0, .3), length * r.uniform(.34, .48) * (1.2 - k / steps * .6), depth - 1)
            if not depth or k > steps - 4:
                last = k == steps - 1
                tuft(p[k], way[k], (5 if last else 2) if kind == 'broad' else (3 if last else 2), k / steps)

    grow((0, -.5, 0), r.normal(0, .08), 0, .80, 1)


def beard(o, kind):
    """Hanging moss, 0.5 m wide and 1 m long: pale curly strands, or feathery golden green ones."""
    r = o.r
    n, rows = (360, 60) if kind == 0 else (210, 50)
    root = np.array([(-.13, .50), (-.05, .92), (.03, .66), (.10, .80), (.16, .36), (-.19, .28)])[r.choice(6, n, p=[.17, .25, .2, .2, .1, .08])]
    x0 = root[:, 0] + r.normal(0, .022, n)
    long = root[:, 1] * r.uniform(.30, 1.04, n) ** .8
    t = np.linspace(0, 1, rows)[None]
    wave = sum(a * np.sin(t * f * long[:, None] * q[:, None] + p[:, None]) for a, f, p, q in ((.012, 14, r.rand(n) * 6.28, r.uniform(.6, 1.5, n)), (.0065, 46, r.rand(n) * 6.28, r.uniform(.6, 1.5, n))))
    depth = .05 * np.cos(t * 30 * long[:, None] + r.rand(n)[:, None] * 6.28) * .2 + r.uniform(-.06, .06, n)[:, None]
    p = np.stack([x0[:, None] + (root[:, :1] - x0[:, None]) * .5 * t + wave * np.minimum(1, t * 6), .495 - t * long[:, None], depth], -1)
    d = unit(np.gradient(p, axis=1))
    side = np.stack([d[..., 1], -d[..., 0], np.zeros(d.shape[:2])], -1)
    tone = (lerp((.24, .26, .17), (.48, .50, .38), r.rand(n)[:, None]) if kind == 0 else lerp((.085, .095, .018), (.230, .205, .050), r.rand(n)[:, None]))[:, None, None]
    w = (.0026 if kind == 0 else .0030) * (1 - .6 * t)[..., None]
    o.sheets(np.stack([p - side * w, p + side * w], 2), tone * (.75 + .4 * t[..., None, None]))
    # Side shoots: curls on the pale one, feathers on the green one.
    keep = r.rand(n, rows) < (.42 if kind == 0 else .95)
    at, dd = p[keep], d[keep]
    for k in range(2 if kind == 0 else 4):
        m = len(at)
        a = r.choice([-1, 1], m) * r.uniform(.5, 1.2, m)
        way = np.stack([dd[:, 0] * np.cos(a) - dd[:, 1] * np.sin(a), dd[:, 0] * np.sin(a) + dd[:, 1] * np.cos(a), r.normal(0, .4, m)], -1)
        c = np.broadcast_to(tone[:, 0], (n, rows, 3))[keep]
        o.hairs(at + np.array([0, r.uniform(-.006, .006), .002]), unit(way), r.uniform(.012, .030, m) if kind == 0 else r.uniform(.008, .020, m), .0024 if kind == 0 else .0030, c * r.uniform(.8, 1.3, m)[:, None], np.stack([r.normal(0, .5, m), -.5 * np.ones(m), np.zeros(m)], -1), 4)


def yarumo(o, upper):
    """Shield leaf of a yarumo, 0.8 m across: nine to eleven lobes, felted white."""
    r, n = o.r, 10
    dark, pale = ((.115, .165, .080), (.40, .44, .33)) if upper else ((.42, .44, .37), (.66, .67, .60))
    for k in range(n):
        a = (k + .5) / n * 2 * math.pi * .97 + math.pi / 2
        long = .385 * (.78 + .22 * abs(math.sin((a - math.pi / 2) / 2))) * r.uniform(.95, 1.05)
        way = np.array([math.cos(a), math.sin(a), -.18])
        ribs = lambda t, s: np.abs((t - .22 * np.abs(s)) * 15 % 1 - .5) < .10

        def colour(t, s):
            c = lerp(dark, pale, (.30 + .25 * np.sin(t * 8 + k) * np.sin(s * 3 + k))[..., None])
            return lerp(c, pale, (.85 * np.exp(-(s / .05) ** 2) + .45 * ribs(t, s) * (1 - np.abs(s)) + .4 * smooth(1 - t / .2)).clip(0, 1)[..., None])
        o.blade((0, 0, .003 * (k % 2)), way, (0, 0, 1), long, .150, colour, lanceolate(.66, .30, .50), curl=.7, fold=.24, rows=40, cols=17, relief=lambda t, s: .004 * np.cos(np.pi * 2 * ((t - .22 * np.abs(s)) * 15 % 1)) * (1 - np.abs(s)))


def bract(o, red):
    """Strap leaf of a bromeliad, one unit long."""
    r = o.r
    a, b = ((.060, .120, .028), (.170, .220, .060)) if not red else ((.150, .070, .030), (.300, .035, .030))

    def colour(t, s):
        c = lerp(a, b, (.5 + .3 * np.sin(s * 9 + 1) * np.sin(t * 5) + .25 * np.sin(s * 23))[..., None].clip(0, 1))
        c = lerp(c, (.36, .055, .035), (smooth((t - (.80 if not red else .35)) / .25) * .85)[..., None])
        band = .5 + .5 * np.sin(t * 95 + .7 * np.sin(s * 5) + 3 * np.sin(t * 5))
        return lerp(c, (.30, .32, .22), (.10 * band ** 3 + .45 * smooth(1 - t / .16))[..., None])
    o.blade((0, -.5, 0), (0, 1, 0), (0, 0, 1), .985, .165, colour, lanceolate(.30, .95, .85), fold=.32, rows=160, cols=25)


def fringe(o):
    """Moss that hangs from the underside of a branch: 0.6 m long, 0.3 m deep."""
    r, n = o.r, 1500
    x = r.uniform(-.30, .30, n)
    deep = (.05 + .17 * (.5 + .5 * np.sin(x * 23 + 1) * np.sin(x * 51)) ** 1.4) * r.uniform(.4, 1.1, n)
    tone = lerp((.055, .078, .012), (.205, .215, .045), r.rand(n)[:, None])
    way = unit(np.stack([r.normal(0, .22, n), -np.ones(n), r.uniform(-.2, .5, n)], -1))
    root = np.stack([x, .148 - r.uniform(0, .02, n), r.uniform(-.03, .03, n)], -1)
    o.hairs(root, way, deep, .0042, tone, np.stack([r.normal(0, .3, n), np.zeros(n), np.zeros(n)], -1), 5)
    for k in range(9):
        q = r.rand(n)
        at = root + way * (deep * q)[:, None]
        a = r.normal(0, .9, n)
        o.hairs(at, unit(np.stack([np.sin(a), -np.cos(a), r.normal(0, .4, n)], -1)), r.uniform(.010, .024, n), .0036, tone * r.uniform(.8, 1.35, n)[:, None], None, 3)


def fibre(o):
    """Trunk of a tree fern: a dark mat of roots with the feet of old fronds."""
    side, r, n = TILES['fibre'], o.r, 5200
    s = side
    o.sheets(np.array([[[(-s, -2 * s, -.02), (s, -2 * s, -.02)], [(-s, 2 * s, -.02), (s, 2 * s, -.02)]]], float), np.array([.014, .010, .007]))
    x, y, z, a = r.uniform(-.5, .5, n) * side, r.uniform(-1, 1, n) * side, r.uniform(-.015, .012, n), r.normal(0, .32, n)
    tone = lerp((.030, .020, .013), (.115, .078, .046), (r.rand(n) ** 2)[:, None]) * (.7 + .4 * (z[:, None] + .015) / .027)
    way, bend, long = np.stack([np.sin(a), -np.cos(a), r.uniform(-.05, .1, n)], -1), np.stack([r.normal(0, .5, n), np.zeros(n), np.zeros(n)], -1), r.uniform(.05, .16, n)
    for ox in (-side, 0, side):
        for oy in (-2 * side, 0, 2 * side):
            o.hairs(np.stack([x + ox, y + oy, z], -1), way, long, .0038, tone, bend, 6)
    for i in range(22):
        px, py = ((i * .381966) % 1 - .5) * side, (i / 22 - .5) * side * 2
        state = r.randint(1 << 30)

        def put(qx, qy):
            q = np.random.RandomState(state)
            for _ in range(5):
                o.blade((qx + q.normal(0, .006), qy, .0), (q.normal(0, .15), 1, .75), (0, -.6, 1), q.uniform(.05, .10), .024, flat(lerp((.034, .022, .013), (.110, .072, .038), q.rand()), .5), lanceolate(.2, .9, .3), fold=-.5, rows=6, cols=5)
        for ox in (-side, 0, side):
            for oy in (-2 * side, 0, 2 * side):
                put(px + ox, py + oy)


def ringed(o):
    """Pale trunk of a yarumo: leaf scars around it, lichen and a little moss."""
    side, n = TILES['smooth'], 260
    y, x = np.mgrid[-.5:.5:n * 1j, -.5:.5:n * 1j]
    noise = lambda f, p: np.sin(2 * math.pi * (x * f + .4 * np.sin(2 * math.pi * (y * f + p)))) * np.sin(2 * math.pi * (y * (f + 1) + .3 * np.sin(2 * math.pi * (x * f + p * 2))))
    scar = np.exp(-((((y + .010 * np.sin(2 * math.pi * x) + .012 * noise(2, .3)) * 5) % 1 - .5) / .055) ** 2)
    lichen = smooth((noise(3, .1) * .5 + noise(7, .6) * .35 + noise(13, .2) * .3 - .25) / .2)
    c = lerp((.215, .185, .135), (.330, .300, .235), (.5 + .3 * noise(5, .4) + .2 * noise(17, .8))[..., None].clip(0, 1))
    c = lerp(c, (.075, .058, .040), (.8 * scar)[..., None])
    c = lerp(c, (.42, .45, .37), (.75 * lichen)[..., None])
    c = lerp(c, (.090, .115, .030), (.7 * smooth((noise(4, .9) + .5 * noise(11, .5) - .75) / .4))[..., None])
    o.sheets(np.stack([x * side, y * side, .010 * scar + .003 * noise(9, .2) + .004 * lichen], -1)[None], c[None])


GROWN = {
    'leaf': (leaf, .25, 1), 'grey': (grey, .25, 1), 'dead': (dead, .25, 1), 'blades0': (blades, .22, .9), 'blades1': (blades, .22, .9),
    'sprig0': (lambda o: chite(o, False), .31, .62), 'sprig1': (lambda o: chite(o, True), .31, .62), 'stalk': (stalk, .125, 1),
    'thatch': (thatch, 1.2, 1.2), 'cushion': (cushion, .4, .4), 'skirt': (skirt, 2 / 3, .2), 'flower0': (lambda o: flower(o, True), 1, 1), 'flower1': (lambda o: flower(o, False), 1, 1),
    'clump0': (clump, 1.4, 1.12), 'clump1': (clump, 1.4, 1.12), 'beard0': (lambda o: beard(o, 0), .5, 1), 'beard1': (lambda o: beard(o, 1), .5, 1),
    'fibre': (fibre, .5, 1), 'yarumo0': (lambda o: yarumo(o, True), .8, .8), 'yarumo1': (lambda o: yarumo(o, False), .8, .8), 'frond': (frond, .45, 2.4),
    **{f'{k}{i}': ((lambda o, k=k, i=i: spray(o, k, i == 0)), 1, 1) for k in ('small', 'broad') for i in range(3)},
    'fern': (fern, .15, .6), 'bract0': (lambda o: bract(o, False), .1875, 1), 'bract1': (lambda o: bract(o, True), .1875, 1),
    'fringe': (fringe, .6, .3), 'smooth': (ringed, .8, .8),
}
SCANS = {'bark': 1.0, 'moss': .6}


def render_all(bpy):
    import OpenImageIO as oiio
    os.makedirs(RAW, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.use_denoising = False
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'METAL'
    prefs.get_devices()
    for d in prefs.devices:
        d.use = True
    s.cycles.device = 'GPU'
    s.render.film_transparent = True
    layer = s.view_layers[0]
    layer.use_pass_diffuse_color = layer.use_pass_normal = layer.use_pass_z = layer.use_pass_ambient_occlusion = True
    s.world = bpy.data.worlds.new('w')
    s.render.image_settings.media_type = 'MULTI_LAYER_IMAGE'
    s.render.image_settings.file_format = 'OPEN_EXR_MULTILAYER'
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type, cam.location = 'ORTHO', (0, 0, 20)
    s.collection.objects.link(cam)
    s.camera = cam
    skin = bpy.data.materials.new('grown')
    skin.use_nodes = True
    tree = skin.node_tree
    paint = tree.nodes.new('ShaderNodeVertexColor')
    paint.layer_name = 'Col'
    tree.links.new(paint.outputs['Color'], next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Base Color'])

    def add(o):
        me = bpy.data.meshes.new('grown')
        v, f, c = np.concatenate(o.v), np.concatenate(o.f), np.concatenate(o.c).clip(0, 1)
        me.vertices.add(len(v)); me.loops.add(f.size); me.polygons.add(len(f))
        me.vertices.foreach_set('co', v.astype(np.float32).ravel())
        me.loops.foreach_set('vertex_index', f.astype(np.int32).ravel())
        me.polygons.foreach_set('loop_start', np.arange(0, f.size, 4, np.int32))
        me.update(calc_edges=True)
        me.polygons.foreach_set('use_smooth', np.ones(len(f), bool))
        me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT').data.foreach_set('color', np.concatenate([c, np.ones((len(c), 1))], 1).astype(np.float32).ravel())
        me.materials.append(skin)
        link(me)

    def link(me, matrix=None):
        ob = bpy.data.objects.new('i', me)
        if matrix is not None:
            ob.matrix_world = matrix
        s.collection.objects.link(ob)

    def scans(tag, side):
        """Scanned bark overgrown by scanned moss sprigs, or a carpet of them alone."""
        from mathutils import Matrix, Vector
        r = np.random.RandomState(4 if tag == 'bark' else 8)
        n = 384
        g = (np.arange(n + 1) / n - .5) * side
        wave = lambda x, y, f, p: np.sin(2 * math.pi * (f * x / side + .35 * np.sin(2 * math.pi * (y / side + p)))) * np.sin(2 * math.pi * (f * y / side + .3 * np.sin(2 * math.pi * (x / side + 2 * p))))
        lump = lambda x, y: .5 + .30 * wave(x, y, 1, .2) + .26 * wave(x, y, 2, .7) + .16 * wave(x, y, 5, .4)
        x, y = np.meshgrid(g, g)
        image = lambda kind: bpy.data.images.load(f'{SRC}/bark_willow_{kind}_1k.jpg')
        disp = image('disp')
        w, h = disp.size
        px = np.empty(w * h * 4, np.float32)
        disp.pixels.foreach_get(px)
        px = px.reshape(h, w, 4)[..., 0]
        high = lambda x, y: px[((y / side + .5) * h).astype(int) % h, ((x / side + .5) * w).astype(int) % w] * .06 if tag == 'bark' else lump(x, y) * .05
        soup = Soup(1)
        soup.sheets(np.stack([x, y, high(x, y)], -1)[None], np.array([.040, .054, .012]))
        add(soup)
        if tag == 'bark':
            me = s.collection.objects[-1].data
            uv = me.uv_layers.new(name='uv')
            at = np.concatenate(soup.v)[np.concatenate(soup.f).ravel(), :2] / side + .5
            uv.data.foreach_set('uv', at.astype(np.float32).ravel())
            m = bpy.data.materials.new('bark')
            m.use_nodes = True
            node = m.node_tree.nodes.new('ShaderNodeTexImage')
            node.image = image('diff')
            grey = m.node_tree.nodes.new('ShaderNodeHueSaturation')
            grey.inputs['Saturation'].default_value = .55
            m.node_tree.links.new(node.outputs['Color'], grey.inputs['Color'])
            m.node_tree.links.new(grey.outputs['Color'], next(k for k in m.node_tree.nodes if k.type == 'BSDF_PRINCIPLED').inputs['Base Color'])
            me.materials[0] = m
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=f'{SRC}/moss_01/moss_01.gltf')
        sprigs = [ob for ob in bpy.data.objects if ob not in before and ob.type == 'MESH' and len(ob.data.vertices) > 10 and 'tall' not in ob.name]
        for ob in sprigs:
            s.collection.objects.unlink(ob)
        count = 26000 if tag == 'bark' else 24000
        for k in range(count):
            px_, py_ = r.uniform(-.5, .5, 2) * side
            grow = lump(px_, py_) if tag == 'bark' else 1.
            # Moss takes the broad lumps, leaves the ribs of the bark in between.
            if r.rand() > smooth((grow - .26) / .22):
                continue
            z = float(high(np.array(px_), np.array(py_))) + (.016 * smooth((grow - .26) / .3) if tag == 'bark' else 0)
            lean = Vector((r.normal(0, .55), r.normal(0, .55) - .25, 1)).normalized()
            turn = lean.to_track_quat('Y', 'Z').to_matrix().to_4x4() @ Matrix.Rotation(r.rand() * 6.28, 4, 'Y') @ Matrix.Scale(r.uniform(.7, 1.35) * (.65 + .5 * grow), 4)
            source = sprigs[r.randint(len(sprigs))].data
            wrap(lambda a, b: link(source, Matrix.Translation((a, b, z - .006)) @ turn), px_, py_, side, .03)

    for tag, (x, y, w, h) in CELLS.items():
        if os.path.exists(f'{RAW}/{tag}.npz'):  # delete a pass to render it again
            continue
        bpy.data.batch_remove([ob for ob in s.collection.objects if ob is not cam])
        if tag in SCANS:
            wide, high = SCANS[tag], SCANS[tag]
            scans(tag, wide)
        else:
            make, wide, high = GROWN[tag]
            o = Soup(sum(map(ord, tag)))
            make(o)
            add(o)
        cam.data.ortho_scale = max(wide, high)
        s.world.light_settings.distance = max(wide, high) * (.12 if tag in TILES else .20)
        s.render.resolution_x, s.render.resolution_y, s.cycles.samples = w * 2, h * 2, 96
        s.render.filepath = f'{RAW}/{tag}.exr'
        bpy.ops.render.render(write_still=True)
        parts = {}
        for i in range(5):
            im = oiio.ImageBuf(s.render.filepath, i, 0)
            parts[im.spec().channelnames[0].split('.')[1]] = im.get_pixels()
        np.savez_compressed(f'{RAW}/{tag}.npz', colour=parts['Diffuse Color'], normal=parts['Normal'], ao=parts['Ambient Occlusion'][..., :1], alpha=parts['Combined'][..., 3:])
        os.remove(s.render.filepath)


# Sheen of each cell: 0 felted, .5 plain, 1 wet and glossy; default .5.
SHEEN = {'leaf': .0, 'grey': .12, 'stalk': .1, 'flower0': .3, 'flower1': .3, 'sprig0': .62, 'sprig1': .62, 'bark': .72, 'moss': .56, 'beard0': .30, 'fibre': .60, 'yarumo0': .52,
         'yarumo1': .08, 'frond': .66, 'fern': .68, 'bract0': .90, 'bract1': .90, 'smooth': .60, **{f'small{i}': .70 for i in range(3)}, **{f'broad{i}': .88 for i in range(3)}}
# Share of the baked occlusion kept in the colour, and brightness; the rest is lit in the game.
DEPTH = {'thatch': .9, 'skirt': .9, 'cushion': .8, 'bark': .8, 'moss': .55, 'fibre': .8, 'clump0': .85, 'clump1': .85, 'small0': .9, 'broad0': .9}
GUTTER = 8
# The scanned moss is dark by itself; in the open it is the brightest green of the forest.
GAIN = {'moss': (2.5, 2.7, 2.6), 'bark': (2.1, 2.2, 2.1), 'fibre': (1.5, 1.45, 1.4)}
# Side where a sheet is rooted; every other rim of a cut-out fades, so no card shows its border.
ROOTED = {**dict.fromkeys(['leaf', 'grey', 'dead', 'blades0', 'blades1', 'sprig0', 'sprig1', 'stalk', 'clump0', 'clump1', 'bract0', 'bract1', 'small1', 'small2', 'broad1', 'broad2'], 'bottom'),
          **dict.fromkeys(['beard0', 'beard1', 'fringe', 'skirt'], 'top'), 'frond': 'left', 'fern': 'left'}


def compose():
    from PIL import Image

    def shrink(v, w, h):
        fy, fx = v.shape[0] // h, v.shape[1] // w
        return v.reshape(h, fy, w, fx, -1).mean((1, 3))

    def blur(v, r):
        pad = int(3 * r)
        p = np.pad(v, ((pad, pad), (pad, pad), (0, 0)))
        fy, fx = np.fft.fftfreq(p.shape[0])[:, None, None], np.fft.rfftfreq(p.shape[1])[None, :, None]
        o = np.fft.irfft2(np.fft.rfft2(p, axes=(0, 1)) * np.exp(-2 * (math.pi * r) ** 2 * (fx ** 2 + fy ** 2)), p.shape[:2], axes=(0, 1))
        return o[pad:pad + v.shape[0], pad:pad + v.shape[1]].astype(np.float32)

    def bleed(v, a):
        """Colour under transparent texels, so mips keep no dark halo."""
        sure = a > .35
        out = np.where(sure, v / np.maximum(a, 1e-4), 0)
        done = sure
        for r in (2, 6, 20, 80):
            w = blur(sure.astype(np.float32), r)
            fill = blur(np.where(sure, v / np.maximum(a, 1e-4), 0), r) / np.maximum(w, 1e-5)
            take = ~done & (w > 1e-3)
            out, done = np.where(take, fill, out), done | take
        return out

    srgb = lambda c: np.where(c <= .0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - .055)
    colour, normal = np.zeros((SIZE, SIZE, 4), np.float32), np.full((SIZE, SIZE, 3), .5, np.float32)
    for tag, (x, y, w, h) in CELLS.items():
        z = np.load(f'{RAW}/{tag}.npz')
        a = z['alpha'].astype(np.float32)
        parts = [z['colour'], z['normal'] * a, z['ao'] * a, a]
        if tag in TILES:
            # A tile keeps a rim of its opposite side, so mips do not see the neighbours.
            fit = lambda v: np.pad(np.stack([np.asarray(Image.fromarray(v[..., k].astype(np.float32)).resize((w - 2 * GUTTER, h - 2 * GUTTER), Image.BOX)) for k in range(v.shape[-1])], -1), ((GUTTER, GUTTER), (GUTTER, GUTTER), (0, 0)), 'wrap')
        else:
            fit = lambda v: shrink(v.astype(np.float32), w, h)
        c, n, ao, a = (fit(v) for v in parts)
        if tag in TILES:
            a = np.ones_like(a)
        else:
            i, j = np.arange(w), np.arange(h)[:, None]
            rims = {'left': i, 'right': w - 1 - i, 'top': j, 'bottom': h - 1 - j}
            for side, d in rims.items():
                if ROOTED.get(tag) != side:
                    a = a * np.clip((d - 1.5) / 4, 0, 1)[..., None]
                    ao, n, c = (v * np.clip((d - 1.5) / 4, 0, 1)[..., None] for v in (ao, n, c))
        c, n, ao = bleed(c, a), unit(bleed(n, a)), bleed(ao, a).clip(0, 1)
        if tag[:-1] in ('small', 'broad', 'clump'):
            # Leaf normals over the smooth volume of the shoot, which is what the light should follow.
            v = blur(a, 30)[..., 0]
            n = unit(n * .6 + unit(np.stack([-np.gradient(v, axis=1) * 70, np.gradient(v, axis=0) * 70 + .25, np.full_like(v, .6)], -1)) * .7)
        if tag in SCANS:
            # Single sprigs would flicker; soft cushions a hand wide are what reads.
            y_, x_ = np.mgrid[0:h, 0:w] * (2 * math.pi / (w - 2 * GUTTER))
            lump = np.sin(5 * x_ + 1.3 * np.sin(3 * y_)) * np.sin(4 * y_ + 1.1 * np.sin(4 * x_)) + .6 * np.sin(11 * x_ + np.sin(5 * y_)) * np.sin(9 * y_ + np.sin(7 * x_))
            green = smooth((c[..., 1] / np.maximum(c[..., 0], 1e-4) - .95) / .2)[..., None]
            c = lerp(c, lerp(blur(c, 1.6), c, .5) * (1 + .42 * lump)[..., None].clip(.4), blur(green, 3))
        keep = DEPTH.get(tag, .6)
        colour[y:y + h, x:x + w] = np.concatenate([srgb((c * np.array(GAIN.get(tag, (1, 1, 1))) * (1 - keep + keep * ao)).clip(0, 1)), a], -1)
        normal[y:y + h, x:x + w] = np.stack([n[..., 0] * .5 + .5, n[..., 1] * .5 + .5, np.full(n.shape[:2], SHEEN.get(tag, .5))], -1)
    def save(name, v, quality):
        Image.fromarray((np.clip(v, 0, 1) * 255 + .5).astype(np.uint8)).save(f'{OUT}/{name}.webp', quality=quality, method=6, exact=True)

    os.makedirs(OUT, exist_ok=True)
    save('flora_c', colour, 82)
    save('flora_n', shrink(normal, SIZE // 2, SIZE // 2), 78)
    if os.path.exists(f'{RAW}/cards_colour.bin'):
        c, n = (np.fromfile(f'{RAW}/cards_{k}.bin', np.uint8).reshape(SIZE // 2, SIZE, 4).astype(np.float32) / 255 for k in ('colour', 'relief'))
        a = c[..., 3:]
        save('cards_c', np.concatenate([bleed(c[..., :3] * a, a), a], -1), 82)
        save('cards_n', shrink(bleed(n[..., :3] * a, a), SIZE // 2, SIZE // 4), 78)


try:
    import bpy
except ImportError:
    compose()
else:
    render_all(bpy)
