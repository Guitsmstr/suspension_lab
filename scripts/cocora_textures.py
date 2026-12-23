"""Bakes the original Cocora alpha textures (palm frond, leaf cluster, cloud). Deterministic; needs Pillow + numpy."""
import math, random, sys
import numpy as np
from PIL import Image, ImageDraw
OUT = sys.argv[1] if len(sys.argv) > 1 else 'public/assets/cocora'

def blur(a, r):
    fy, fx = np.fft.fftfreq(a.shape[0])[:, None], np.fft.rfftfreq(a.shape[1])[None]
    k = np.exp(-2 * (math.pi * r) ** 2 * (fx ** 2 + fy ** 2))
    return np.fft.irfft2(np.fft.rfft2(a) * k, a.shape)

def finish(im, name, q=85):
    """Bleed colour under transparent texels so mips keep no dark halo."""
    a = np.asarray(im).astype(np.float32)
    rgb, al = a[..., :3], a[..., 3:] / 255
    acc, w = rgb * al, al.copy()
    for r in (2, 6, 18, 60):
        b = np.stack([blur(acc[..., c], r) for c in range(3)], -1)
        bw = blur(w[..., 0], r)[..., None]
        fill = b / np.maximum(bw, 1e-5)
        take = (w < 0.02) & (bw > 1e-4)
        acc = np.where(take, fill, acc); w = np.where(take, 1, w)
    col = np.where(al > 0.5, rgb, acc / np.maximum(w, 1e-5)).clip(0, 255)
    Image.fromarray(np.concatenate([col, al * 255], -1).astype(np.uint8), 'RGBA').save(f'{OUT}/{name}.webp', quality=q, method=6, exact=True)

def frond():
    R = random.Random(7); W, H, S = 256, 1024, 2
    im = Image.new('RGBA', (W * S, H * S)); d = ImageDraw.Draw(im); cx = W * S / 2
    for side in (-1, 1):
        for i in range(74):
            t = (i + R.random() * .6) / 74
            y = H * S * (1 - .05 - .93 * t)
            L = W * S * .49 * min(1, .35 + 2.6 * t) * (1 - t ** 5 * .82) * R.uniform(.86, 1)
            up = L * R.uniform(.55, .8); w = 6.5 * S * (1 - .4 * t)
            g = R.uniform(.72, 1.15); base = (int(74 * g), int(98 * g), int(48 * g), 255)
            mid = (cx + side * L * .55, y - up * .62)
            tip = (cx + side * L * .97, y - up * .72)
            d.polygon([(cx, y + w * .5), (mid[0], mid[1] + w * .55), tip, (mid[0], mid[1] - w * .5), (cx, y - w * .5)], fill=base)
            d.line([(cx, y), mid], fill=(int(120 * g), int(140 * g), int(82 * g), 255), width=S)
    d.polygon([(cx - 5 * S, H * S), (cx + 5 * S, H * S), (cx + S, 30), (cx - S, 30)], fill=(142, 146, 92, 255))
    finish(im.resize((W, H), Image.LANCZOS), 'frond')

def leaves():
    R = random.Random(11); N, S = 512, 2; im = Image.new('RGBA', (N * S, N * S)); d = ImageDraw.Draw(im); c = N * S / 2
    for i in range(16):
        a = R.uniform(0, math.tau); r = c * R.uniform(.5, .85)
        d.line([(c, c), (c + math.cos(a) * r, c + math.sin(a) * r)], fill=(70, 58, 40, 255), width=3 * S)
    for i in range(1150):
        k = i / 1150; a = R.uniform(0, math.tau); r = c * (.52 + .34 * abs(math.sin(a * 2.5 + 1) * math.cos(a * 1.5))) * R.random() ** .62
        x, y = c + math.cos(a) * r, c + math.sin(a) * r; b = a + R.gauss(0, .8)
        L = R.uniform(13, 25) * S; w = L * .22; g = (.45 + .65 * k) * R.uniform(.85, 1.15)
        col = (int(84 * g), int(104 * g), int(46 * g), 255); ux, uy = math.cos(b), math.sin(b)
        pts = [(x + ux * L * t - uy * w * s, y + uy * L * t + ux * w * s) for t, s in ((0, 0), (.3, .9), (.62, .8), (1, 0), (.62, -.8), (.3, -.9))]
        d.polygon(pts, fill=col); d.line([pts[0], pts[3]], fill=(int(120 * g), int(150 * g), int(80 * g), 255), width=S)
    finish(im.resize((N, N), Image.LANCZOS), 'leaves')

def cloud():
    rs = np.random.RandomState(5); W, H = 512, 256; f = np.zeros((H, W), np.float32); amp = 1
    for o in range(6):
        n = 4 * 2 ** o; g = Image.fromarray(rs.rand(n // 2 + 2, n + 2).astype(np.float32)).resize((W, H), Image.BICUBIC)
        f += amp * np.asarray(g); amp *= .55
    f = (f - f.min()) / (f.max() - f.min()); y, x = np.mgrid[-1:1:H * 1j, -1:1:W * 1j]
    m = np.clip(1 - (x ** 2 + (y * 1.02) ** 2), 0, 1); al = np.clip((m ** .8 * (.35 + 1.1 * f) - .32) * 1.7, 0, 1); al = al * al * (3 - 2 * al)
    l = np.clip(.86 + .16 * f - .10 * y, 0, 1) * 255
    Image.fromarray(np.stack([l, l, l, al * 255], -1).astype(np.uint8), 'RGBA').save(f'{OUT}/cloud.webp', quality=80, method=6)

frond(); leaves(); cloud()
