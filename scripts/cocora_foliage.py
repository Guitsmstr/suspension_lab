"""Bakes the Cocora forest from CC0 Poly Haven trees: billboards, leaf sprays, canopy tile and
grass tufts, plus two original tiles: eroded slopes and cattle terracettes.

<src> holds the 1k glTF models of cocora_models.py plus the ones in TREES, TUFTS and BUSH.
  1. blender -b --factory-startup -P scripts/cocora_foliage.py -- <src> public/assets/cocora   (Cycles passes to <src>/bake)
  2. python3 scripts/cocora_foliage.py <src> public/assets/cocora                              (composes the .webp files)
"""
import math, os, random, sys
import numpy as np

TREES = ['island_tree_01', 'tree_small_02', 'island_tree_02']
BUSH, TUFTS = 'searsia_lucida', 'grass_medium_01'
SRC, OUT = sys.argv[-2:]
RAW = f'{SRC}/bake'
PASTURE = 4  # side of the pasture tile [m]
CANOPY = 30  # side of the canopy tile in model units; trees stand about twice as tall in the game


def render_all(bpy):
    from mathutils import Matrix, Vector
    import bmesh
    import OpenImageIO as oiio
    os.makedirs(RAW, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    lib = {}
    for name in (*TREES, BUSH, TUFTS):
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=f'{SRC}/{name}/{name}.gltf')
        lib[name] = [o for o in bpy.data.objects if o not in before and o.type == 'MESH']
        for o in lib[name]:
            s.collection.objects.unlink(o)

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
    cam.data.type = 'ORTHO'
    cam.data.clip_end = 500
    s.collection.objects.link(cam)
    s.camera = cam
    used = []

    def put(source, at, scale=1.0, turn=0.0):
        o = bpy.data.objects.new('i', source.data)
        o.location, o.scale, o.rotation_mode, o.rotation_euler = at, (scale,) * 3, 'XYZ', (0, 0, turn)
        s.collection.objects.link(o)
        used.append(o)

    def shoot(tag, w, h, eye, look, scale, samples, ao, near=0.1):
        if not os.path.exists(f'{RAW}/{tag}.npz'):  # delete a pass to render it again
            render(tag, w, h, eye, look, scale, samples, ao, near)
        for o in used:
            bpy.data.objects.remove(o)
        used.clear()

    def render(tag, w, h, eye, look, scale, samples, ao, near):
        cam.location = eye
        cam.rotation_euler = (Vector(look) - Vector(eye)).to_track_quat('-Z', 'Y').to_euler()
        cam.data.ortho_scale, cam.data.clip_start = scale, near
        s.render.resolution_x, s.render.resolution_y, s.cycles.samples = w, h, samples
        s.world.light_settings.distance = ao
        s.render.filepath = f'{RAW}/{tag}.exr'
        bpy.ops.render.render(write_still=True)
        parts = {}
        for i in range(5):
            im = oiio.ImageBuf(s.render.filepath, i, 0)
            parts[im.spec().channelnames[0].split('.')[1]] = im.get_pixels()
        np.savez_compressed(f'{RAW}/{tag}.npz', colour=parts['Diffuse Color'], normal=parts['Normal'] @ np.array(cam.matrix_world.to_3x3()),
                            ao=parts['Ambient Occlusion'][..., :1], depth=parts['Depth'], alpha=parts['Combined'][..., 3:])
        os.remove(s.render.filepath)

    def pieces(me, turn=0.0):
        """Vertices, and for each one the connected piece it belongs to, with the size and centre of every piece."""
        n, e = len(me.vertices), len(me.edges)
        co, ed = np.empty(n * 3, np.float32), np.empty(e * 2, np.int32)
        me.vertices.foreach_get('co', co)
        me.edges.foreach_get('vertices', ed)
        co, ed = co.reshape(-1, 3), ed.reshape(-1, 2)
        co = co @ np.array([[math.cos(turn), -math.sin(turn), 0], [math.sin(turn), math.cos(turn), 0], [0, 0, 1]], np.float32)
        leaf = np.arange(n)
        for _ in range(40):  # each vertex takes the lowest index it touches
            low = np.minimum(leaf[ed[:, 0]], leaf[ed[:, 1]])
            np.minimum.at(leaf, ed[:, 0], low)
            np.minimum.at(leaf, ed[:, 1], low)
        size = np.maximum(np.bincount(leaf, minlength=n), 1)
        return co, leaf, size, np.stack([np.bincount(leaf, co[:, k], n) / size for k in range(3)], -1)

    def single_leaves(source, verts, count):
        """Scanned leaves with `verts` vertices, one unit long, flat in XZ, growing along +Z from the origin."""
        co, leaf, size, _ = pieces(source.data)
        ids = np.flatnonzero((np.bincount(leaf, minlength=len(co)) == verts) & (size == verts))
        out = []
        for i in ids[::len(ids) // count][:count]:
            me, bm = source.data.copy(), bmesh.new()
            p = co[leaf == i]
            axes = np.linalg.svd(p - p.mean(0), full_matrices=False)[2]
            q = (co - p.mean(0)) @ np.stack([axes[1], np.cross(axes[0], axes[1]), axes[0]], 1)
            q /= np.ptp(q[leaf == i, 2])
            q[:, 2] -= q[leaf == i, 2].min()
            me.vertices.foreach_set('co', q.astype(np.float32).ravel())
            bm.from_mesh(me)
            bmesh.ops.delete(bm, geom=[v for v in bm.verts if leaf[v.index] != i], context='VERTS')
            bm.to_mesh(me)
            bm.free()
            out.append(me)
        return out

    def sprig(leaves, size, seed):
        """A leafy shoot one unit tall, seen from the front: a bent stem, side shoots, and leaves in turn along them."""
        r = random.Random(seed)
        bark = bpy.data.materials.new('stem')
        bark.use_nodes = True
        next(n for n in bark.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Base Color'].default_value = (.055, .050, .022, 1)

        def add(data, at, matrix):
            o = bpy.data.objects.new('i', data)
            o.matrix_world = Matrix.Translation(at) @ matrix
            s.collection.objects.link(o)
            used.append(o)

        def shoot_from(at, angle, length, width, depth):
            bend, steps = r.uniform(-.5, .5), 12
            for k in range(steps):
                t = k / steps
                way = Vector((math.sin(angle), r.uniform(-.12, .12), math.cos(angle)))
                me, bm = bpy.data.meshes.new('stem'), bmesh.new()
                bmesh.ops.create_cone(bm, segments=6, radius1=width * (1 - .6 * t), radius2=width * (1 - .6 * t), depth=length / steps * 1.3)
                bm.to_mesh(me)
                bm.free()
                me.materials.append(bark)
                add(me, at + way * length / steps / 2, way.to_track_quat('Z', 'Y').to_matrix().to_4x4())
                at = at + way * length / steps
                angle += bend / steps
                side = 1 if k % 2 else -1
                if depth and 1 <= k < steps - 1:
                    shoot_from(at, angle + side * r.uniform(.65, 1.0), length * (.62 - .42 * t) * r.uniform(.85, 1.1), width * .55, depth - 1)
                if not depth and k % 2 or k == steps - 1 or depth and k > 7:
                    for turn in ([side * r.uniform(.5, 1.1), -side * r.uniform(.5, 1.1)] if k < steps - 1 else [0, .7, -.7]):
                        look = Matrix.Rotation(angle + turn, 4, 'Y') @ Matrix.Rotation(r.uniform(-.75, .75), 4, 'Z') @ Matrix.Rotation(r.uniform(-.5, .5), 4, 'X')
                        add(r.choice(leaves), at + Vector((0, r.uniform(-.05, .05), 0)), look @ Matrix.Scale(size * r.uniform(.75, 1.15), 4))

        shoot_from(Vector((0, 0, -.5)), r.uniform(-.12, .12), .84, .009, 1)

    def spray(source, turn, z, seed):
        me = source.data.copy()
        co, leaf, size, mid = pieces(me, turn)
        n = len(co)
        # The ball sits on the front of the crown at this height.
        near = (np.abs(mid[:, 0]) < .5) & (np.abs(mid[:, 2] - z) < .3) & (size > 1)
        d = mid - np.array([0, np.percentile(mid[near, 1], 12) + .35, z])
        az = np.arctan2(d[:, 2], d[:, 0])
        inside = np.linalg.norm(d * [1, .8, 1.12], axis=1) < .63 + .06 * np.sin(az * 3 + seed) + .05 * np.sin(az * 7 + seed * 2)
        keep = inside[leaf] & (size[leaf] < 260)
        bm = bmesh.new()
        me.vertices.foreach_set('co', (co - [0, 0, z]).astype(np.float32).ravel())
        bm.from_mesh(me)
        bm.verts.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[v for v, k in zip(bm.verts, keep) if not k], context='VERTS')
        bm.to_mesh(me)
        bm.free()
        return bpy.data.objects.new('spray', me)

    side = lambda tag, w, h, width, x=0.0: shoot(tag, w, h, (x, -60, width * h / w / 2 - 0.02), (x, 0, width * h / w / 2 - 0.02), width, 96, 1.2)
    # Billboards: two groves and four single plants, all standing on the lower edge.
    for g in (0, 1):
        r = random.Random(40 + g)
        for i in range(15):
            x = -4.1 + i * .585 + r.uniform(-.2, .2)
            put(lib[TREES[(i * 5 + g) % 3]][0], (x, 1.8 * (i % 3) - 1.6, -r.uniform(.5, 1.5) + (.95 - .055 * x * x) * (.4 + i % 3 * .5)), r.uniform(.66, .98), r.uniform(0, 6.28))
        for i in range(8):
            put(lib[BUSH][i % 3], (-4.2 + i * 1.2 + r.uniform(-.3, .3), -3.4, -.35), r.uniform(.55, .9), r.uniform(0, 6.28))
        side(f'grove{g}', 2048, 1024, 11)
    for i, name in enumerate(TREES):
        put(lib[name][0], (0, 0, -.05), 1.0, 2.1 * i)
        side(f'tree{i}', 1024, 1024, 5.6)
    for i in range(4):
        put(lib[BUSH][i % 3], ((i - 1.5) * .55, (i % 2) * .5, -.1), .8, i * 1.7)
    side('bush', 1024, 1024, 3.4)

    # Leaf sprays: whole leaves and twigs of the outer crown whose centre falls inside an uneven ball.
    for i, (name, turn, z) in ((2, (TREES[2], .4, 2.35)), (3, (TREES[1], 2.6, 3.75))):
        o = spray(lib[name][0], turn, z, i)
        s.collection.objects.link(o)
        used.append(o)
        shoot(f'spray{i}', 1024, 1024, (0, -9, 0), (0, 0, 0), 1.45, 96, .45)
    # Sprigs for the outside of the crowns: scanned leaves on grown stems, each leaf large enough to read.
    for k, (name, verts, size) in enumerate([(TREES[0], 21, .17), (TREES[1], 146, .15)]):
        leaves = single_leaves(lib[name][0], verts, 7)
        for i in range(2):
            sprig(leaves, size, 5 + i + 10 * k)
            shoot(f'sprig{k * 2 + i}', 1024, 1024, (0, -9, .06), (0, 0, .06), 1.22, 96, .12)

    # Canopy from above; trees near an edge appear on the opposite one, so it tiles.
    r = random.Random(9)
    spots = []
    while len(spots) < 190:
        x, y = r.uniform(0, CANOPY), r.uniform(0, CANOPY)
        d = min((math.hypot((x - a + CANOPY / 2) % CANOPY - CANOPY / 2, (y - b + CANOPY / 2) % CANOPY - CANOPY / 2) for a, b in spots), default=9)
        if d > 1.42:
            spots.append((x, y))
    for i, (x, y) in enumerate(spots):
        k, turn, z = r.uniform(.55, 1.05), r.uniform(0, 6.28), -r.uniform(0, 1.8)
        for ox in (-CANOPY, 0, CANOPY):
            for oy in (-CANOPY, 0, CANOPY):
                if -3 < x + ox < CANOPY + 3 and -3 < y + oy < CANOPY + 3:
                    put(lib[TREES[i * 7 % 3]][0], (x + ox, y + oy, z), k, turn)
    shoot('canopy', 2048, 2048, (CANOPY / 2, CANOPY / 2, 60), (CANOPY / 2, CANOPY / 2, 0), CANOPY, 48, 2.5)

    # Grass: a wide clump per cell, tall stems at the back.
    kinds = {o.name.split('_LOD')[0].removeprefix(TUFTS + '_'): o for o in lib[TUFTS]}
    for i in range(4):
        r = random.Random(70 + i)
        for _ in range(12 + 5 * (i % 2)):
            x = r.gauss(0, .15)
            put(kinds[r.choice(['large_a', 'large_b', 'large_c'])], (x, r.uniform(-.1, .1), -.02), r.uniform(.8, 1.9) * (1 - 1.1 * abs(x)), r.uniform(0, 6.28))
        side(f'tuft{i}', 1024, 512, .8)

    # Pasture from above: grazed clumps of uneven height over thatch, tiling like the canopy.
    r = random.Random(21)
    for i in range(1500):
        x, y = r.uniform(0, PASTURE), r.uniform(0, PASTURE)
        lump = .5 + .5 * math.sin(2 * math.pi * (x + .6 * math.sin(2 * math.pi * y / PASTURE)) / PASTURE * 2) * math.sin(2 * math.pi * (y + .5 * math.sin(4 * math.pi * x / PASTURE)) / PASTURE * 3)
        k, turn = (.45 + .75 * lump ** 1.5) * r.uniform(.7, 1.3), r.uniform(0, 6.28)
        name = r.choice(['large_a', 'large_b', 'large_c', 'mid_a', 'mid_b', 'small_a'])
        for ox in (-PASTURE, 0, PASTURE):
            for oy in (-PASTURE, 0, PASTURE):
                if -.4 < x + ox < PASTURE + .4 and -.4 < y + oy < PASTURE + .4:
                    put(kinds[name], (x + ox, y + oy, -.03), k * 1.5, turn)
    shoot('pasture', 2048, 2048, (PASTURE / 2, PASTURE / 2, 4), (PASTURE / 2, PASTURE / 2, 0), PASTURE, 64, .25)


def compose():
    from PIL import Image

    def load(tag, size):
        z = np.load(f'{RAW}/{tag}.npz')
        a = z['alpha'].astype(np.float32)
        parts = {k: z[k].astype(np.float32) * (1 if k == 'alpha' else a) for k in ('colour', 'normal', 'ao', 'alpha')}
        k = a.shape[0] // size
        return {n: v.reshape(v.shape[0] // k, k, v.shape[1] // k, k, -1).mean((1, 3)) for n, v in parts.items()}

    def blur(v, r, wrap=False):
        pad = 0 if wrap else int(3 * r)
        p = np.pad(v, ((pad, pad), (pad, pad), (0, 0)))
        fy, fx = np.fft.fftfreq(p.shape[0])[:, None, None], np.fft.rfftfreq(p.shape[1])[None, :, None]
        o = np.fft.irfft2(np.fft.rfft2(p, axes=(0, 1)) * np.exp(-2 * (math.pi * r) ** 2 * (fx ** 2 + fy ** 2)), p.shape[:2], axes=(0, 1))
        return o[pad:pad + v.shape[0], pad:pad + v.shape[1]].astype(np.float32)

    def bleed(v, a):
        """Colour under transparent texels, so mips keep no dark halo."""
        out = np.where(a > .35, v / np.maximum(a, 1e-4), 0)
        done = a > .35
        for r in (2, 6, 20, 80):
            w = blur((a > .35).astype(np.float32), r)
            fill = blur(np.where(a > .35, v / np.maximum(a, 1e-4), 0), r) / np.maximum(w, 1e-5)
            take = ~done & (w > 1e-3)
            out, done = np.where(take, fill, out), done | take
        return out

    srgb = lambda c: np.where(c <= .0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - .055)
    unit = lambda n: n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-5)

    def save(name, rgb, alpha=None, quality=82):
        im = (np.clip(rgb if alpha is None else np.concatenate([rgb, alpha], -1), 0, 1) * 255 + .5).astype(np.uint8)
        Image.fromarray(im).save(f'{OUT}/{name}.webp', quality=quality, method=6, exact=True)

    def cell(tag, size, soft, lift=(1, 1, 1), ao=.75):
        z = load(tag, size)
        # Scanned leaves carry a black rim where their own cut-out ends.
        a = z['alpha'] * np.clip((z['colour'].max(-1, keepdims=True) / np.maximum(z['alpha'], 1e-3) - .012) / .02, 0, 1)
        c = bleed(z['colour'], a) * np.array(lift) * (1 - ao + ao * bleed(z['ao'], a))
        # Leaf normals over the smooth volume of the crown, which is what the light should follow.
        n = unit(bleed(z['normal'], a))
        w = blur(a, soft)
        slope = np.stack([-np.gradient(w[..., 0], axis=1), np.gradient(w[..., 0], axis=0), np.zeros_like(w[..., 0])], -1) * soft * 2.2
        n = unit(n * .55 + unit(slope + np.array([0, .25, .6])) * .75)
        return srgb(np.clip(c, 0, 1)), n * .5 + .5, a

    grid = lambda rows: np.concatenate([np.concatenate(r, 1) for r in rows], 0)
    green = (.92, 1.0, .72)
    g = [cell('grove0', 512, 26, green), cell('grove1', 512, 26, green)]
    t = [cell('tree0', 512, 40, green), cell('tree1', 512, 40, (1.15, 1.0, .72)), cell('tree2', 512, 40, green), cell('bush', 512, 40, (.72, .86, .50))]
    c, n, a = (grid([[x[k] for x in g], [x[k] for x in t]]) for k in range(3))
    save('trees_c', c, a)
    save('trees_n', n, quality=78)

    # Two species, a row each: a dense spray for the inside of the crown and two sprigs for the outside.
    broad, small = (.74, 1.0, .72), (1.15, 1.0, .72)
    s = [cell(tag, 512, 30, lift, .85) for tag, lift in (('spray2', green), ('sprig0', broad), ('sprig1', broad), ('spray3', small), ('sprig2', small), ('sprig3', small))]
    c, n, a = (grid([[x[k] for x in s[:3]], [x[k] for x in s[3:]]]) for k in range(3))
    save('leaves', c, a)
    save('leaves_n', n, quality=76)

    def tile(tag, size, near, far, soft, relief, floor, lift, gain):
        """Top view: colour with depth in it, and normals that follow the clumps more than the leaves."""
        z, k = load(tag, 1024), 2
        a = z['alpha']
        top = -np.clip(np.load(f'{RAW}/{tag}.npz')['depth'].reshape(1024, k, 1024, k).mean((1, 3)), near, far)[..., None]
        clump = blur(top, soft, wrap=True)
        slope = np.concatenate([np.roll(clump, 1, 1) - np.roll(clump, -1, 1), np.roll(clump, -1, 0) - np.roll(clump, 1, 0)], -1) * 1024 / size / 2
        n = z['normal'] + (1 - a) * np.array([0, 0, 1])
        n = unit(np.concatenate([n[..., :2] * .5 + slope * relief, np.maximum(n[..., 2:], .3)], -1))
        c = (z['colour'] * np.array(lift) * (.15 + .85 * z['ao']) + (1 - a) * np.array(floor)) * gain
        c *= .55 + .9 * np.clip((clump - clump.min()) / (clump.max() - clump.min()), 0, 1)
        save(f'{tag}_c', srgb(np.clip(c, 0, 1)), quality=80)
        save(f'{tag}_n', n * .5 + .5, quality=76)

    tile('canopy', CANOPY, 54, 60, 9, .9, (.008, .012, .005), green, 1)
    tile('pasture', PASTURE, 3.6, 4.0, 5, .9, (.055, .042, .018), (1.05, 1, .8), 1.4)

    t = [cell(f'tuft{i}', 256, 24, (1.05, 1, .8), .6) for i in range(4)]
    c, a = (grid([[t[0][k], t[1][k]], [t[2][k], t[3][k]]]) for k in (0, 2))
    save('tufts', c, a)

    slopes(save, blur, unit)
    ledges(save, blur)


def tiled_noise(n, seed, size, m=None):
    from PIL import Image
    g = np.tile(np.random.RandomState(seed).rand(m or n, n).astype(np.float32), (3, 3))
    return np.asarray(Image.fromarray(g).resize((3 * size, 3 * size), Image.BICUBIC))[size:2 * size, size:2 * size]


def ledges(save, blur):
    """Cattle terracettes seen side-on, 16 m along the contour by 8 m of height: bare tread, shaded riser, tussocks."""
    N = 512
    v = np.linspace(0, 1, N, False)[:, None]
    warp = .9 * tiled_noise(3, 1, N, 2) + .55 * tiled_noise(7, 2, N, 5) + .22 * tiled_noise(17, 3, N, 11) + .07 * tiled_noise(60, 4, N, 30)
    phase = v * 9 + 1.7 * warp
    f = phase - np.floor(phase)
    strong = np.clip(tiled_noise(5, 5, N, 7) * 1.5 - .25 + .5 * tiled_noise(19, 6, N, 23) - .25, 0, 1)
    tread = np.clip(1 - np.abs(f - .16) / .16, 0, 1) * strong
    riser = np.clip(1 - np.abs(f - .46) / .24, 0, 1) ** .8 * (.25 + .75 * strong)
    clump = .5 * tiled_noise(46, 7, N, 34) + .5 * tiled_noise(90, 8, N, 64)
    save('ledges', np.stack([tread * np.clip(1.5 - clump, 0, 1), riser, clump], -1), quality=84)


def slopes(save, blur, unit):
    """Drainage pattern of a rainy mountainside, tileable: normal in RG, gullies in B."""
    N, CELL = 512, 1.6
    h, amp = np.zeros((N, N), np.float32), 1.0
    for n in (3, 6, 12, 24, 48, 96):
        h, amp = h + amp * (1 - np.abs(np.clip(2 * tiled_noise(n, n, N) - 1, -1, 1))) ** 1.3, amp * .5
    h = (h - h.min()) / (h.max() - h.min()) * 120
    at = np.arange(N * N).reshape(N, N)
    for _ in range(90):
        fall, to = np.full((N, N), 1e-6, np.float32), at.copy()
        for dy, dx in ((-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)):
            f = (h - np.roll(h, (-dy, -dx), (0, 1))) / (math.hypot(dy, dx) * CELL)
            to = np.where(f > fall, np.roll(at, (-dy, -dx), (0, 1)), to)
            fall = np.maximum(f, fall)
        water, down = [1.0] * (N * N), to.ravel().tolist()
        for i in np.argsort(-h.ravel()).tolist():
            if down[i] != i:
                water[down[i]] += water[i]
        flow = np.asarray(water, np.float32).reshape(N, N)
        h = h - np.minimum(.05 * np.sqrt(flow) * fall, fall * CELL * .5)
        h = h + .06 * (sum(np.roll(h, d, (0, 1)) for d in ((1, 0), (-1, 0), (0, 1), (0, -1))) - 4 * h)
    n = unit(np.stack([np.roll(h, 1, 1) - np.roll(h, -1, 1), np.roll(h, 1, 0) - np.roll(h, -1, 0), np.full_like(h, 2 * CELL)], -1))
    dip = (blur(h[..., None], 9, wrap=True) - h[..., None]) / 9 + .5
    save('slopes', np.concatenate([n[..., :2] * .5 + .5, np.clip(dip, 0, 1)], -1), quality=88)


try:
    import bpy
except ImportError:
    compose()
else:
    render_all(bpy)
