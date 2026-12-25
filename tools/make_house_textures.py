"""Build Mpls Drive's house textures: one texture array for js/mpls-houses.js, a layer for each of LAYERS.

    python make_house_textures.py ../tex

Brick and concrete are CC0 photo-scanned materials from ambientCG (ambientcg.com), downloaded once into
osm-cache/textures/. Everything else is drawn here from its real dimensions: 10 cm clapboard, 20 cm aluminium siding,
dash stucco, cedar shakes, laminated asphalt shingles, rock-faced foundation block, and whole windows and doors with
their casings, sashes and sills, each a unit the houses hang on a wall as one quad.

Writes house.jpg (colour) and house-n.jpg (normal x in red, y in green, and a mask in blue: 0 tinted by the house's
own colours, 0.5 untinted, 1 glass), 512 px wide with the layers stacked, plus half-size -s versions for phones: the
conventions of make_textures.py, but for one thing: every layer is stored upside down, so that v runs up the wall.
house.json holds each layer's size: metres a tile covers, or the columns and rows of units on a sheet.
"""
import io, json, os, subprocess, sys, zipfile

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1]
SRC = os.path.join(HERE, 'osm-cache', 'textures')
N, SS = 512, 2
M = N * SS                       # drawn at twice the size and squeezed down
rng = np.random.default_rng(1920)

# tiles: metres one covers; sheets: columns x rows of units (js/mpls-houses.js HL has the same order)
LAYERS = [
    ('clapboard', 2.0), ('wide_siding', 2.0), ('stucco', 2.4), ('brick_red', 2.4), ('brick_buff', 2.4), ('shakes', 2.0),
    ('fishscale', 1.6), ('timber', 2.4), ('shingle', 2.4), ('board', 1.2), ('stone', 2.4), ('concrete', 1.5), ('cedar', 1.6),
    ('leaves', 1.2), ('lattice', 0.8), ('garage_panel', [1, 1]), ('garage_lites', [1, 1]),
    ('door_craftsman_storm', [2, 1]), ('door_plank_modern', [2, 1]), ('win_1over1_6over1', [2, 1]), ('win_3over1_leaded', [2, 1]),
    ('win_picture', [1, 1]), ('win_triple', [1, 1]), ('win_slider_modern', [1, 2]), ('win_small', [2, 2]),
]


def material(asset_id):
    """(colour, normal) float arrays 0..1 for an ambientCG 1K material, downloading it if needed."""
    folder = os.path.join(SRC, asset_id)
    os.makedirs(folder, exist_ok=True)
    col, nor = (os.path.join(folder, f'{asset_id}_1K-JPG_{k}.jpg') for k in ('Color', 'NormalGL'))
    if not os.path.exists(col):
        data = subprocess.run(['curl', '-sSL', '--fail', f'https://ambientcg.com/get?file={asset_id}_1K-JPG.zip'],
                              capture_output=True, check=True).stdout
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            for name in z.namelist():
                if os.path.basename(name) == name and name.endswith(('_Color.jpg', '_NormalGL.jpg')):
                    open(os.path.join(folder, name), 'wb').write(z.read(name))
    load = lambda p: np.asarray(Image.open(p).convert('RGB')).astype(np.float32) / 255
    return load(col), load(nor)


def tiled(img, rx, ry):
    big = Image.fromarray((np.tile(img, (ry, rx, 1)) * 255).astype(np.uint8)).resize((M, M), Image.LANCZOS)
    return np.asarray(big).astype(np.float32) / 255


def noise(cells, amp, stretch=1.0):
    """Smooth noise of about `cells` bumps across the layer, tiling, -amp/2..amp/2. stretch > 1 draws it out sideways."""
    a, b = max(2, int(cells)), max(2, int(cells / stretch))
    small = rng.random((a, b)).astype(np.float32)
    pad = np.pad(small, 2, mode='wrap')
    k = M / a, M / b
    im = Image.fromarray((pad * 255).astype(np.uint8)).resize((int(round((b + 4) * k[1])), int(round((a + 4) * k[0]))), Image.BICUBIC)
    y, x = int(round(2 * k[0])), int(round(2 * k[1]))
    return (np.asarray(im).astype(np.float32)[y:y + M, x:x + M] / 255 - 0.5) * amp


class Layer:
    """Colour, mask and height (metres, out of the wall) of one layer, drawn in metres from its top left corner."""

    def __init__(self, w, h=None, rgb=(0.95, 0.95, 0.95), mask=0.0):
        self.w, self.h = w, h or w
        self.col = np.ones((M, M, 3), np.float32) * np.array(rgb, np.float32)
        self.msk = np.full((M, M), mask, np.float32)
        self.hgt = np.zeros((M, M), np.float32)
        self.nor = None
        self.flat = np.zeros((M, M), bool)      # drawn over a scanned material: its own normals stop here
        self.ox = self.oy = 0.0

    def box(self, x0, y0, x1, y1):
        f = lambda v, o, s: int(np.clip(round((v + o) / s * M), 0, M))
        return slice(f(y0, self.oy, self.h), f(y1, self.oy, self.h)), slice(f(x0, self.ox, self.w), f(x1, self.ox, self.w))

    def rect(self, x0, y0, x1, y1, rgb=None, mask=None, z=None):
        s = self.box(x0, y0, x1, y1)
        if rgb is not None:
            self.col[s] = rgb
        if mask is not None:
            self.msk[s] = mask
        if z is not None:
            self.hgt[s] = z
        self.flat[s] = True

    def shade(self, x0, y0, x1, y1, k0, k1=None, axis=0):
        """Darken (or lighten) a box by k0 at its top (or left) to k1 at its bottom (or right): baked occlusion."""
        s = self.box(x0, y0, x1, y1)
        n = self.col[s].shape[axis]
        if not n:
            return
        g = np.linspace(k0, k0 if k1 is None else k1, n, dtype=np.float32)
        self.col[s] *= g[:, None, None] if axis == 0 else g[None, :, None]

    def glass(self, x0, y0, x1, y1, z):
        """A pane set back at z, the sash throwing a little shade on its top and side."""
        s = self.box(x0, y0, x1, y1)
        g = np.linspace(0, 1, self.col[s].shape[0], dtype=np.float32)[:, None, None]
        self.col[s] = np.array([0.42, 0.52, 0.6], np.float32) * (1 - g) + np.array([0.2, 0.26, 0.31], np.float32) * g
        self.msk[s] = 1.0
        self.hgt[s] = z
        self.flat[s] = True
        self.shade(x0, y0, x1, y0 + 0.035, 0.35, 1)
        self.shade(x0, y0, x0 + 0.02, y1, 0.55, 1, 1)

    def finish(self):
        d = self.w / M, self.h / M
        # (a step in the height is spread over about 6 mm, or it would be a slope steeper than a normal map can hold)
        h = self.hgt
        for ax in (0, 1):
            h = sum(np.roll(h, k, ax) * g for k, g in zip(range(-4, 5), GAUSS))
        gx = np.clip((np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * d[0]), -1.4, 1.4)
        gy = np.clip((np.roll(h, -1, 0) - np.roll(h, 1, 0)) / (2 * d[1]), -1.4, 1.4)
        nx, ny = -gx, gy                          # rows run down, v runs up
        if self.nor is not None:
            b = self.nor * 2 - 1
            nx = nx + np.where(self.flat, 0, b[..., 0])
            ny = ny + np.where(self.flat, 0, b[..., 1])
        L = np.sqrt(nx * nx + ny * ny + 1)
        small = lambda a: np.asarray(Image.fromarray((np.clip(a, 0, 1) * 255).round().astype(np.uint8)).resize((N, N), Image.BOX))
        col = small(self.col)
        nor = small(np.dstack([nx / L * 0.5 + 0.5, ny / L * 0.5 + 0.5, self.msk]))
        return np.flipud(col), np.flipud(nor)


GAUSS = np.exp(-np.arange(-4, 5) ** 2 / (2 * 1.6 ** 2)).astype(np.float32); GAUSS /= GAUSS.sum()
Y, X = (np.mgrid[0:M, 0:M].astype(np.float32) + 0.5) / M
WHITE = (0.95, 0.95, 0.94)
SASH = (0.9, 0.9, 0.89)


def siding(w, course, lap):
    """Boards lapped one over another: each stands out at its foot and shades the top of the next."""
    a = Layer(w)
    y = Y * w / course
    row, f = np.floor(y).astype(int), y % 1                     # f: 0 at a board's top edge, 1 at its foot
    a.hgt[:] = lap * f
    under = f * course                                          # metres down from the foot of the board above
    tone = (rng.random(row.max() + 1) * 0.04 + 0.96)[row]
    a.col[:] = (0.94 * tone * (1 - 0.5 * np.exp(-under / 0.007)) * (0.93 + 0.07 * f))[..., None]
    a.col[(1 - f) * course < 0.004] *= 1.04
    a.col[:] += noise(64, 0.03, 0.2)[..., None] + noise(9, 0.03)[..., None]
    for r in range(row.max() + 1):                              # where one length of board butts on the next
        x = rng.random()
        if rng.random() < 0.45:
            a.col[(row == r) & (np.abs(X - x) < 0.0009)] *= 0.62
    return a


def shingled(w, course, wide, scale=False, laminated=False):
    a = Layer(w)
    y = Y * w / course
    n = int(round(w / course))
    row, f = np.floor(y).astype(int) % n, y % 1
    idx = np.zeros((M, M), np.int64); edge = np.zeros((M, M), np.float32)
    for r in range(n):
        if scale:
            k = int(round(w / wide[0]))
            cuts = (np.arange(k + 1) + (r % 2) * 0.5) / k
        else:
            cuts = np.cumsum(rng.uniform(*wide, int(w / wide[0]) + 2)) / w
            cuts = np.concatenate([[0], cuts[cuts < 1 - wide[0] * 0.6 / w], [1]]) + rng.random()
        c = np.sort(cuts[:-1] % 1)
        x = X[0]
        k = np.searchsorted(c, x)                               # which shingle of the row, wrapping round the tile
        idx[row == r] = np.broadcast_to(k % len(c), (M, M))[row == r]
        d = np.min(np.abs((x[None, :] - c[:, None] + 0.5) % 1 - 0.5), 0) * w
        edge[row == r] = np.broadcast_to(d, (M, M))[row == r]
    tone = rng.random((n, 64)).astype(np.float32)[row, idx % 64]
    under = f * course
    if scale:
        # Fish scales: each shingle's foot is a half round, the course below showing in the corners between them
        half = wide[0] / 2
        off = half - np.minimum(edge, half)                     # from the shingle's middle
        foot = course - (half - np.sqrt(np.clip(half * half - off * off, 0, None))) * 0.9
        below = under > foot
        a.hgt[:] = np.where(below, 0.0, 0.004 + 0.01 * f)
        a.col[:] = (0.86 + 0.08 * tone)[..., None]
        a.col[:] *= np.where(below, 0.5 + 6 * np.clip(under - foot, 0, 0.06), 1)[..., None]
        a.col[edge < 0.002] *= 0.6
        return a
    if laminated:
        # Laminated asphalt shingles: thick tabs in two shades standing over a darker course, speckled with granules
        thick = tone > 0.45
        a.hgt[:] = 0.003 * f + 0.004 * thick
        v = 0.68 + 0.07 * tone + 0.045 * thick
        v = v * (1 - 0.42 * np.exp(-under / 0.008))
        a.col[:] = v[..., None]
        a.col[(edge < 0.004) & thick] *= 0.82
        speck = rng.random((M, M, 1)).astype(np.float32)
        a.col[:] += (speck - 0.5) * 0.2 + noise(20, 0.05)[..., None] + noise(5, 0.05)[..., None]
        return a
    # Cedar shakes
    a.hgt[:] = 0.004 + 0.014 * f + 0.004 * tone
    a.col[:] = ((0.8 + 0.16 * tone) * (1 - 0.55 * np.exp(-under / 0.012)) * (0.9 + 0.1 * f))[..., None]
    gap = edge < 0.0035
    a.col[gap] *= 0.42
    a.hgt[gap] = 0
    grain = noise(300, 0.07, 14.0).T
    a.col[:] += grain[..., None] + noise(24, 0.03)[..., None]
    return a


def stucco(w):
    a = Layer(w)
    dash = noise(420, 1) + noise(210, 1) * 0.8 + noise(90, 0.5)
    a.hgt[:] = np.clip(dash, -0.35, 0.6) * 0.0036
    a.col[:] = (0.92 + 0.10 * np.clip(dash, -0.6, 0.6) + noise(6, 0.05) + noise(22, 0.03))[..., None]
    return a


# ------------------------------------------------------------ windows and doors
def sash(a, x0, y0, x1, y1, z, cols=1, rows=1, rail=0.045, foot=None, mun=0.02, leaded=False):
    """One sash: its frame, panes and glazing bars, glass 2 cm behind."""
    a.rect(x0, y0, x1, y1, SASH, 0.0, z)
    a.shade(x0, y0, x1, y0 + 0.02, 0.7, 1)
    foot = foot or rail
    gx0, gx1, gy0, gy1 = x0 + rail, x1 - rail, y0 + rail, y1 - foot
    if leaded:
        a.glass(gx0, gy0, gx1, gy1, z - 0.012)
        s = a.box(gx0, gy0, gx1, gy1)
        px, py = X[s] * a.w, Y[s] * a.h
        d = 0.15
        on = (np.abs(((px + py * 0.62) / d) % 1 - 0.5) > 0.455) | (np.abs(((px - py * 0.62) / d) % 1 - 0.5) > 0.455)
        a.col[s][on] = (0.16, 0.16, 0.17); a.msk[s][on] = 0.5
        a.col[s] = np.where(on[..., None], np.array([0.16, 0.16, 0.17], np.float32), a.col[s])
        a.msk[s] = np.where(on, 0.5, a.msk[s])
        return
    pw, ph = (gx1 - gx0 - (cols - 1) * mun) / cols, (gy1 - gy0 - (rows - 1) * mun) / rows
    for i in range(cols):
        for j in range(rows):
            x, y = gx0 + i * (pw + mun), gy0 + j * (ph + mun)
            a.glass(x, y, x + pw, y + ph, z - 0.016)


def cased(a, w, h, mull=(), side=0.1, head=0.13, sill=0.05, apron=0.07):
    """The casing round an opening w x h (over all): head with a drip cap, sides, sill and apron. Returns the opening."""
    a.rect(0, 0, w, h, WHITE, 0.0, 0.022)
    a.rect(0, 0, w, 0.028, (1, 1, 1), 0.0, 0.04)                 # drip cap, and its shadow
    a.shade(0, 0.028, w, 0.045, 0.6, 1)
    top, foot = head, h - sill - apron
    a.rect(0, foot, w, foot + sill, (1, 1, 1), 0.0, 0.05)
    a.shade(0, foot + sill, w, foot + sill + 0.03, 0.5, 0.95)
    for x in (0.004, w - 0.004):
        a.shade(x - 0.004, 0.04, x + 0.004, h, 0.8, 0.8)
    a.rect(side, top, w - side, foot, (0.62, 0.62, 0.61), 0.0, -0.02)   # the frame, set back in shade
    for m in mull:
        a.rect(m - 0.055, top, m + 0.055, foot, WHITE, 0.0, 0.02)
    return side + 0.012, top + 0.012, w - side - 0.012, foot


def double_hung(a, x0, y0, x1, y1, up=(1, 1), low=(1, 1), z=-0.02):
    my = (y0 + y1) / 2
    sash(a, x0, my - 0.02, x1, y1, z - 0.03, *low, foot=0.07)
    sash(a, x0, y0, x1, my + 0.02, z, *up)
    a.shade(x0, my + 0.02, x1, my + 0.05, 0.55, 1)


def at(a, col, row, cols, rows, w, h):
    """Draw next in one unit of a sheet, w x h metres."""
    a.w, a.h = w * cols, h * rows
    a.ox, a.oy = col * w, row * h


def panel(a, x0, y0, x1, y1, z, k=0.86):
    """A panel with a moulded edge, its field raised again."""
    a.rect(x0, y0, x1, y1, None, None, z - 0.012)
    a.shade(x0, y0, x1, y0 + 0.014, 0.6, 0.85)
    a.shade(x0, y0, x0 + 0.012, y1, 0.75, 0.92, 1)
    a.shade(x0, y1 - 0.01, x1, y1, 1.1, 1.12)
    m = 0.035
    if x1 - x0 > 0.16 and y1 - y0 > 0.12:
        a.rect(x0 + m, y0 + m, x1 - m, y1 - m, None, None, z - 0.004)


def door(kind, a):
    w, h = 0.95, 2.1
    metal = lambda *r: a.rect(*r, (0.8, 0.66, 0.36), 0.5, 0.05)
    a.rect(0, 0, w, h, (0.92, 0.92, 0.92), 0.0, 0.0)
    a.shade(0, 0, w, 0.05, 0.45, 0.95)
    a.shade(0, 0, 0.03, h, 0.6, 1, 1)
    if kind == 'craftsman':
        for i in range(3):
            x = 0.15 + i * 0.225
            a.glass(x, 0.18, x + 0.2, 0.62, -0.015)
        a.rect(0.11, 0.66, 0.84, 0.71, None, None, 0.03)       # the shelf under the lights, on its dentils
        a.shade(0.11, 0.71, 0.84, 0.75, 0.5, 1)
        for i in range(3):
            panel(a, 0.15 + i * 0.225, 0.82, 0.35 + i * 0.225, 1.93, 0.0)
        metal(0.86, 1.0, 0.89, 1.12)
    elif kind == 'storm':
        # A full-view aluminium storm door over the front door, whose colour shows through the glass
        a.rect(0.05, 0.05, w - 0.05, h - 0.02, (0.93, 0.93, 0.92), 0.5, 0.02)
        a.shade(0.05, 0.05, w - 0.05, 0.08, 0.6, 1)
        a.rect(0.15, 0.16, w - 0.15, 1.12, (0.75, 0.76, 0.78), 0.0, -0.03)
        a.glass(0.27, 0.28, w - 0.27, 0.72, -0.04)
        a.shade(0.15, 0.16, w - 0.15, 0.24, 0.45, 1)
        a.rect(0.15, 1.12, w - 0.15, 1.17, (0.93, 0.93, 0.92), 0.5, 0.02)
        a.rect(0.15, 1.17, w - 0.15, h - 0.24, (0.72, 0.73, 0.75), 0.0, -0.03)
        a.shade(0.15, 1.17, w - 0.15, 1.25, 0.5, 1)
        a.rect(0.075, 1.04, 0.115, 1.2, (0.25, 0.25, 0.26), 0.5, 0.05)
    elif kind == 'plank':
        for i in range(7):
            x = 0.03 + i * 0.128
            a.shade(x, 0, x + 0.008, h, 0.45, 0.8, 1)
            a.col[a.box(x + 0.008, 0, x + 0.128, h)] *= rng.uniform(0.88, 1.02)
        a.glass(0.34, 0.42, 0.62, 0.78, -0.02)                   # a little barred light
        for x in (0.43, 0.52):
            a.rect(x, 0.42, x + 0.014, 0.78, (0.12, 0.12, 0.12), 0.5, 0.0)
        a.rect(0.34, 0.59, 0.62, 0.604, (0.12, 0.12, 0.12), 0.5, 0.0)
        for y in (0.3, 1.55):                                    # strap hinges
            a.rect(0.02, y, 0.6, y + 0.05, (0.13, 0.13, 0.13), 0.5, 0.012)
        a.rect(0.82, 1.0, 0.87, 1.2, (0.13, 0.13, 0.13), 0.5, 0.03)
    else:
        for i in range(4):                                       # modern: a slab with a column of lights
            a.glass(0.6, 0.2 + i * 0.43, 0.82, 0.53 + i * 0.43, -0.015)
        a.rect(0.1, 0.75, 0.125, 1.45, (0.6, 0.61, 0.62), 0.5, 0.05)
        a.shade(0.125, 0.76, 0.14, 1.46, 0.7, 1, 1)
    a.shade(0, h - 0.12, w, h, 1, 0.8)


def draw(name, w):
    if name == 'clapboard':
        return siding(w, 0.1, 0.012)
    if name == 'wide_siding':
        return siding(w, 0.2, 0.015)
    if name == 'stucco':
        return stucco(w)
    if name in ('brick_red', 'brick_buff'):
        c, n = material('Bricks085')
        a = Layer(w)
        a.col = tiled(c, 1, 2); a.nor = tiled(n, 1, 2)
        if name == 'brick_buff':
            g = a.col @ np.array([0.3, 0.59, 0.11], np.float32)
            g = g / g.mean()
            warm = a.col[..., 0] - a.col[..., 2]                 # the mortar is grey: keep it so
            k = np.clip((warm - 0.06) / 0.12, 0, 1)[..., None]
            tan = g[..., None] * np.array([0.66, 0.54, 0.41], np.float32)
            a.col = np.clip(tan * k + g[..., None] * np.array([0.6, 0.57, 0.52], np.float32) * (1 - k), 0, 1)
        return a
    if name == 'shakes':
        return shingled(w, 0.2, (0.09, 0.26))
    if name == 'fishscale':
        return shingled(w, 0.1, (0.1, 0.1), scale=True)
    if name == 'shingle':
        return shingled(w, 0.15, (0.1, 0.34), laminated=True)
    if name == 'timber':
        a = stucco(w)
        oak = np.array([0.23, 0.16, 0.115], np.float32)
        im = Image.new('L', (M * 3, M)); g = ImageDraw.Draw(im)
        k = M / w
        t = 0.13 * k
        for i in range(-1, 6):
            x = i * 0.6 * k + M
            g.rectangle([x - t / 2, 0, x + t / 2, M], fill=255)
        g.rectangle([0, M - t / 2, M * 3, M], fill=255); g.rectangle([0, 0, M * 3, t / 2], fill=255)
        g.rectangle([0, M / 2 - t / 2, M * 3, M / 2 + t / 2], fill=255)
        for x0, s in ((0.6, 1), (1.8, -1)):                      # braces, leaning together
            for o in (-M, 0, M):
                a0 = M + o + x0 * k
                g.line([(a0 - s * 0.55 * k, M), (a0 + s * 0.0 * k, M / 2)], fill=255, width=int(t))
        m = np.asarray(im)[:, M:2 * M] > 128
        a.col[m] = oak * (0.85 + 0.3 * rng.random()) + noise(200, 0.09, 0.1)[m][:, None]
        a.msk[m] = 0.5
        soft = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(5))).astype(np.float32) / 255
        a.col[~m] *= (1 - 0.35 * soft)[~m][:, None]
        a.hgt[m] = 0.018
        return a
    if name == 'board':
        a = Layer(w, rgb=(0.94, 0.94, 0.93))
        a.col[:] += noise(180, 0.035, 0.08)[..., None] + noise(8, 0.03)[..., None]
        return a
    if name == 'stone':
        # Rock-faced concrete block, 40 x 20 cm: a chiselled face pillowed inside a smooth margin
        a = Layer(w)
        rows, cols = 12, 6
        fy, r = (Y * rows) % 1, np.floor(Y * rows).astype(int)
        xx = X * cols + (r % 2) * 0.5
        fx, c = xx % 1, np.floor(xx).astype(int) % cols
        ex, ey = np.minimum(fx, 1 - fx) * 0.4, np.minimum(fy, 1 - fy) * 0.2
        e = np.minimum(ex, ey)
        rock = noise(46, 1) + noise(110, 0.7) + noise(20, 0.6)
        face = np.clip((e - 0.012) / 0.03, 0, 1)
        a.hgt[:] = face * (0.022 + 0.016 * rock)
        tone = (rng.random((rows, cols)) * 0.12 + 0.76).astype(np.float32)[r, c]
        a.col[:] = (tone * (1 + 0.13 * rock * face))[..., None]
        joint = e < 0.005
        a.col[joint] *= 0.7; a.hgt[joint] = -0.006
        return a
    if name == 'concrete':
        c, n = material('Concrete034')
        a = Layer(w)
        a.col = tiled(c, 1, 1) * 0.35 + 0.5; a.nor = tiled(n, 1, 1)
        a.rect(0, w - 0.012, w, w, (0.48, 0.47, 0.45), None, -0.008)      # the tooled joint between two flags
        return a
    if name == 'cedar':
        a = Layer(w)
        n = 12
        r, f = np.floor(X * n).astype(int), (X * n) % 1
        tone = (rng.random(n) * 0.24 + 0.72).astype(np.float32)[r]
        a.col[:] = np.stack([tone, tone * 0.86, tone * 0.72], -1)
        a.col[:] += noise(260, 0.13, 0.06)[..., None] + noise(60, 0.07, 0.1)[..., None]
        g = np.minimum(f, 1 - f) * w / n
        a.col[g < 0.004] *= 0.4
        a.hgt[g < 0.004] = -0.01
        return a
    if name == 'leaves':
        a = Layer(w, rgb=(0.16, 0.18, 0.14))
        im = Image.new('RGB', (M, M), (38, 44, 34)); g = ImageDraw.Draw(im)
        for i in range(5200):
            x, y, t = rng.random() * M, rng.random() * M, rng.random() * 6.283
            L, k = rng.uniform(13, 24) * SS / 2, i / 5200
            v = 60 + 165 * k * rng.uniform(0.7, 1)
            c = (int(v * rng.uniform(0.86, 1.02)), int(v), int(v * rng.uniform(0.66, 0.84)))
            ca, sa = np.cos(t) * L, np.sin(t) * L
            for ox in (-M, 0, M):
                for oy in (-M, 0, M):
                    if -40 < x + ox < M + 40 and -40 < y + oy < M + 40:
                        g.polygon([(x + ox + ca, y + oy + sa), (x + ox - sa * 0.45, y + oy + ca * 0.45), (x + ox - ca, y + oy - sa), (x + ox + sa * 0.45, y + oy - ca * 0.45)], fill=c)
        a.col = np.asarray(im).astype(np.float32) / 255
        a.hgt = a.col[..., 1] * 0.012
        return a
    if name == 'lattice':
        a = Layer(w, rgb=(0.1, 0.1, 0.1))
        for s, z in ((1, 0.006), (-1, 0.012)):
            on = ((X + s * Y) * 8) % 1 < 0.42
            a.col[on] = 0.86 if s > 0 else 0.95
            a.hgt[on] = z
        return a
    if name.startswith('garage'):
        a = Layer(4.9, 2.1, rgb=(0.92, 0.92, 0.92))
        for j in range(4):
            y0 = j * 0.525
            a.shade(0, y0, 4.9, y0 + 0.012, 0.5, 0.9)
            for i in range(8):
                x0 = i * 0.6125
                if j == 0 and name.endswith('lites'):
                    a.rect(x0 + 0.06, 0.11, x0 + 0.55, 0.43, (0.97, 0.97, 0.97), None, 0.012)
                    a.glass(x0 + 0.09, 0.14, x0 + 0.52, 0.4, -0.004)
                    a.rect(x0 + 0.295, 0.14, x0 + 0.315, 0.4, (0.95, 0.95, 0.95), 0.0, 0.006)
                else:
                    panel(a, x0 + 0.07, y0 + 0.1, x0 + 0.54, y0 + 0.43, 0.0)
        a.shade(0, 0, 4.9, 0.12, 0.45, 1)
        a.shade(0, 1.85, 4.9, 2.1, 1, 0.75)
        return a
    a = Layer(1)
    if name == 'door_craftsman_storm':
        for i, k in enumerate(('craftsman', 'storm')):
            at(a, i, 0, 2, 1, 0.95, 2.1); door(k, a)
    elif name == 'door_plank_modern':
        for i, k in enumerate(('plank', 'modern')):
            at(a, i, 0, 2, 1, 0.95, 2.1); door(k, a)
    elif name == 'win_1over1_6over1':
        for i, up in enumerate(((1, 1), (3, 2))):
            at(a, i, 0, 2, 1, 1.05, 1.75)
            double_hung(a, *cased(a, 1.05, 1.75), up=up)
    elif name == 'win_3over1_leaded':
        at(a, 0, 0, 2, 1, 1.05, 1.75)
        double_hung(a, *cased(a, 1.05, 1.75), up=(3, 1))
        at(a, 1, 0, 2, 1, 1.05, 1.75)
        x0, y0, x1, y1 = cased(a, 1.05, 1.75)
        sash(a, x0, y0, (x0 + x1) / 2, y1, -0.02, leaded=True, rail=0.04)
        sash(a, (x0 + x1) / 2, y0, x1, y1, -0.02, leaded=True, rail=0.04)
    elif name == 'win_picture':
        at(a, 0, 0, 1, 1, 2.8, 1.75)
        x0, y0, x1, y1 = cased(a, 2.8, 1.75, mull=(0.72, 2.08))
        double_hung(a, x0, y0, 0.66, y1)
        sash(a, 0.74, y0, 2.06, y1, -0.02)
        double_hung(a, 2.14, y0, x1, y1)
    elif name == 'win_triple':
        at(a, 0, 0, 1, 1, 2.7, 1.75)
        x0, y0, x1, y1 = cased(a, 2.7, 1.75, mull=(0.94, 1.76))
        double_hung(a, x0, y0, 0.88, y1, up=(3, 1))
        double_hung(a, 1.0, y0, 1.7, y1, up=(3, 1))
        double_hung(a, 1.82, y0, x1, y1, up=(3, 1))
    elif name == 'win_slider_modern':
        at(a, 0, 0, 1, 2, 2.0, 1.2)
        x0, y0, x1, y1 = cased(a, 2.0, 1.2, side=0.07, head=0.08, sill=0.04, apron=0.03)
        sash(a, x0, y0, 1.02, y1, -0.03, rail=0.04)
        sash(a, 0.98, y0, x1, y1, -0.015, rail=0.04)
        at(a, 0, 1, 1, 2, 2.0, 1.2)                              # modern: thin frames, one light fixed and one that opens
        a.rect(0, 0, 2.0, 1.2, (0.95, 0.95, 0.95), 0.0, 0.0)
        a.glass(0.05, 0.05, 1.3, 1.15, -0.04)
        a.rect(1.36, 0.05, 1.95, 1.15, (0.85, 0.85, 0.85), 0.0, -0.01)
        a.glass(1.41, 0.1, 1.9, 1.1, -0.04)
    elif name == 'win_small':
        at(a, 0, 0, 2, 2, 0.9, 0.5)                              # basement hopper
        x0, y0, x1, y1 = cased(a, 0.9, 0.5, side=0.05, head=0.05, sill=0.03, apron=0.0)
        sash(a, x0, y0, x1, y1, -0.03, cols=3, rail=0.035)
        at(a, 1, 0, 2, 2, 0.8, 0.8)                              # attic
        sash(a, *cased(a, 0.8, 0.8, side=0.08, head=0.08, sill=0.04, apron=0.03), -0.02, cols=2, rows=2, rail=0.035)
        at(a, 0, 1, 2, 2, 0.7, 1.1)                              # bathroom, stair
        double_hung(a, *cased(a, 0.7, 1.1, side=0.08, head=0.1, sill=0.04, apron=0.05))
        at(a, 1, 1, 2, 2, 0.85, 0.5)                             # glass block, in many a postwar basement
        a.rect(0, 0, 0.85, 0.5, (0.72, 0.72, 0.7), 0.5, 0.0)
        for i in range(4):
            for j in range(2):
                x, y = 0.035 + i * 0.195, 0.045 + j * 0.205
                a.rect(x, y, x + 0.185, y + 0.195, (0.6, 0.7, 0.71), 0.5, 0.012)
                a.rect(x + 0.03, y + 0.03, x + 0.155, y + 0.165, (0.45, 0.56, 0.58), 0.5, 0.006)
    return a


out = [draw(name, size).finish() for name, size in LAYERS]
os.makedirs(OUT, exist_ok=True)
for k, name, sub in ((0, 'house', 2), (1, 'house-n', 0)):
    img = Image.fromarray(np.concatenate([o[k] for o in out]))
    # (the mask is in blue, which a JPEG keeps at half the size unless told not to)
    img.save(os.path.join(OUT, name + '.jpg'), quality=84, optimize=True, subsampling=sub)
    img.resize((N // 2, N // 2 * len(LAYERS)), Image.LANCZOS).save(os.path.join(OUT, name + '-s.jpg'), quality=84, optimize=True, subsampling=sub)
json.dump([[n, s] for n, s in LAYERS], open(os.path.join(OUT, 'house.json'), 'w'))
print('layers', len(LAYERS), [os.path.getsize(os.path.join(OUT, f)) // 1024 for f in ('house.jpg', 'house-n.jpg', 'house-s.jpg', 'house-n-s.jpg')])
