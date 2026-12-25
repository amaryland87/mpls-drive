"""Draw Mpls Drive's second set of facade textures: the commercial buildings, apartment blocks and towers.

    .venv/bin/python make_shop_textures.py ../tex

These go on after make_textures.py's layers in the same texture array (js/mpls-buildings.js FACADE2 numbers them
from 28). Brick, travertine, planks and corrugated steel are CC0 photo-scanned materials from ambientCG
(ambientcg.com), downloaded once into osm-cache/textures/; the windows, trim, panels, curtain walls, cornices and
awning canvas are drawn here, one bay by one storey to a tile. Every layer tiles.

Writes shop.webp (colour) and shop-n.webp (normal x, y in red and green; in blue 0 tinted wall, 0.5 untinted trim,
1 glass), 512 px layers in a grid COLS wide, read left to right and top to bottom, and half-size -s versions.
Also shop-in.webp: what stands in the shop windows (interiors()).
"""
import io, os, subprocess, sys, zipfile

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1]
SRC = os.environ.get('TEXTURE_CACHE') or os.path.join(HERE, 'osm-cache', 'textures')
N, S, COLS = 512, 1024, 4                      # layer size, the size it's drawn at, layers across the sheet
rng = np.random.default_rng(23)

# name: (metres wide, metres tall) of one tile
LAYERS = [
    ('comm_red', 3.0, 4.0), ('comm_buff', 3.6, 4.0), ('comm_brown', 4.2, 4.0), ('ware_red', 4.2, 4.4),
    ('ware_cream', 3.4, 4.2), ('walk_red', 3.2, 3.0), ('walk_buff', 2.7, 3.0), ('mod_light', 3.6, 3.1),
    ('mod_wood', 3.2, 3.1), ('mod_metal', 3.4, 3.1), ('conc_punch', 3.0, 3.6), ('conc_fin', 1.8, 3.7),
    ('glass_blue', 1.5, 3.9), ('glass_bronze', 1.6, 3.8), ('glass_grid', 3.0, 4.0), ('stone_pier', 2.6, 3.7),
    ('brick_dark', 2.2, 2.2), ('brick_buff', 2.2, 2.2), ('brick_brown', 2.2, 2.2), ('brick_old', 2.2, 2.2),
    ('brick_orange', 3.3, 3.3), ('limestone', 2.4, 2.4), ('corrugated', 2.0, 2.0), ('fibre_panel', 2.4, 3.1),
    ('planks', 2.0, 2.0), ('canvas', 1.2, 1.2), ('cornice', 1.2, 0.8), ('louvre', 1.2, 1.2),
    ('shop_panel', 1.2, 0.6), ('dock_door', 3.0, 3.2), ('entry_door', 1.1, 2.3), ('spandrel', 1.5, 1.5),
]
# ambientCG id -> metres its 1K tile is taken to cover (by the size of a brick), wide and tall
SOURCES = {'Bricks059': (1.1, 1.1), 'Bricks057': (1.1, 1.1), 'Bricks072': (1.1, 0.55), 'Bricks097': (2.2, 1.1),
           'Bricks101': (1.65, 1.65), 'Bricks060': (1.1, 1.1), 'Travertine009': (1.2, 1.2), 'Planks012': (2.0, 2.0),
           'Concrete034': (1.5, 1.5), 'CorrugatedSteel007A': (2.0, 2.0)}


def material(asset_id):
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
    return Image.open(col).convert('RGB'), Image.open(nor).convert('RGB')


_mat = {}


def tiled(asset_id, w, h):
    """The material repeated a whole number of times over a w x h metre tile, S px square."""
    if asset_id not in _mat:
        _mat[asset_id] = material(asset_id)
    mw, mh = SOURCES[asset_id]
    rx, ry = max(1, round(w / mw)), max(1, round(h / mh))
    out = []
    for img in _mat[asset_id]:
        cw, ch = max(1, round(S / rx)), max(1, round(S / ry))
        one = np.asarray(img.resize((cw, ch), Image.LANCZOS))
        t = np.tile(one, (ry + 1, rx + 1, 1))[:ry * ch, :rx * cw]
        out.append(np.asarray(Image.fromarray(t).resize((S, S), Image.LANCZOS)).astype(np.float32) / 255)
    return out


def noise(cells, amp, shape=(S, S)):
    """Smooth noise that tiles: cells across the tile, +-amp / 2."""
    s = rng.random((cells, cells)).astype(np.float32)
    s = np.pad(s, 3, mode='wrap')
    k = shape[0] / cells
    big = np.asarray(Image.fromarray((s * 255).astype(np.uint8)).resize((int((cells + 6) * k),) * 2, Image.BICUBIC)).astype(np.float32) / 255
    o = int(3 * k)
    return (big[o:o + shape[0], o:o + shape[1]] - 0.5) * amp


class Tile:
    """One layer being drawn, in metres from its bottom left corner."""

    def __init__(self, w, h, base=None, rgb=(1, 1, 1), gain=1.0, mask=0.0, bump=1.0):
        self.w, self.h = w, h
        if base:
            c, n = tiled(base, w, h)
            self.col = np.clip(c * gain * np.array(rgb, np.float32), 0, 1)
            self.nor = n * 2 - 1
            self.nor[..., :2] *= bump
        else:
            self.col = np.ones((S, S, 3), np.float32) * np.array(rgb, np.float32) * gain
            self.nor = np.zeros((S, S, 3), np.float32)
            self.nor[..., 2] = 1
        self.msk = np.full((S, S), mask, np.float32)
        self.hgt = np.zeros((S, S), np.float32)      # centimetres out from the wall

    def box(self, x0, y0, x1, y1):
        a, b = int(round((1 - y1 / self.h) * S)), int(round((1 - y0 / self.h) * S))
        c, d = int(round(x0 / self.w * S)), int(round(x1 / self.w * S))
        return slice(max(0, a), min(S, b)), slice(max(0, c), min(S, d))

    def rect(self, x0, y0, x1, y1, rgb=None, mask=None, depth=None, grain=0.0):
        s = self.box(x0, y0, x1, y1)
        if rgb is not None:
            self.col[s] = np.array(rgb, np.float32)
            if grain:
                self.col[s] += noise(64, grain)[s][..., None] + noise(9, grain)[s][..., None]
        if mask is not None:
            self.msk[s] = mask
        if depth is not None:
            self.hgt[s] = depth
        return s

    def shade(self, x0, y0, x1, y1, top, bottom, left=1.0, right=1.0):
        """Darken a box: a gradient from its top to its bottom (times one from left to right)."""
        s = self.box(x0, y0, x1, y1)
        r, c = s[0].stop - s[0].start, s[1].stop - s[1].start
        if r > 0 and c > 0:
            self.col[s] *= (np.linspace(top, bottom, r)[:, None] * np.linspace(left, right, c)[None])[..., None]

    def glass(self, x0, y0, x1, y1, top=(0.42, 0.52, 0.6), bottom=(0.1, 0.13, 0.16), depth=-12):
        s = self.box(x0, y0, x1, y1)
        r, c = s[0].stop - s[0].start, s[1].stop - s[1].start
        g = np.linspace(0, 1, r)[:, None, None]
        self.col[s] = np.array(top) * (1 - g) + np.array(bottom) * g + noise(12, 0.05)[s][..., None]
        self.msk[s] = 1.0
        self.hgt[s] = depth

    def window(self, x0, y0, x1, y1, frame=(0.9, 0.89, 0.85), t=0.055, cols=1, rows=2, bar=0.03, meet=None, depth=-12, gl={}):
        """A sash window in its opening: the frame, the lights cols x rows, and the shadow the head and jamb throw in."""
        self.rect(x0, y0, x1, y1, frame, 0.5, depth + 4)
        self.glass(x0 + t, y0 + t, x1 - t, y1 - t, depth=depth, **gl)
        ix0, iy0, ix1, iy1 = x0 + t, y0 + t, x1 - t, y1 - t
        for k in range(1, cols):
            x = ix0 + (ix1 - ix0) * k / cols
            self.rect(x - bar / 2, iy0, x + bar / 2, iy1, frame, 0.5, depth + 3)
        for k in range(1, rows):
            y = iy0 + (iy1 - iy0) * k / rows
            self.rect(ix0, y - bar / 2, ix1, y + bar / 2, frame, 0.5, depth + 3)
        if meet:
            y = iy0 + (iy1 - iy0) * meet
            self.rect(ix0, y - 0.035, ix1, y + 0.035, frame, 0.5, depth + 4)
        self.shade(x0, y1 - 0.22, x1, y1, 0.32, 1.0)          # the head's shadow
        self.shade(x0, y0, x0 + 0.09, y1, 1, 1, 0.45, 1.0)

    def sill(self, x0, x1, y, rgb=(0.74, 0.71, 0.64), t=0.12, out=7):
        self.rect(x0, y - t, x1, y, rgb, 0.5, out, 0.05)
        self.shade(x0, y - t * 0.35, x1, y, 1.12, 1.0)
        self.shade(x0, y - t - 0.16, x1, y - t, 0.55, 1.0)   # its shadow on the wall

    def lintel(self, x0, x1, y0, y1, rgb=(0.76, 0.73, 0.66), out=4):
        self.rect(x0, y0, x1, y1, rgb, 0.5, out, 0.05)
        self.shade(x0, y0, x1, y0 + 0.03, 1.0, 0.72)

    def soldier(self, x0, x1, y0, y1, step=0.075):
        """Bricks set on end over an opening, in the wall's own brick."""
        s = self.box(x0, y0, x1, y1)
        rows = s[0].stop - s[0].start
        n = max(1, int(round((x1 - x0) / step)))
        src = self.col.mean((0, 1))
        for k in range(n):
            b = self.box(x0 + (x1 - x0) * k / n + 0.006, y0 + 0.01, x0 + (x1 - x0) * (k + 1) / n - 0.006, y1 - 0.01)
            self.col[b] = src * rng.uniform(0.75, 1.02)
            self.hgt[b] = 1.2
        return rows

    def arch(self, x0, x1, y, rise, thick=0.3, rgb=None):
        """A segmental arch over an opening whose jambs end at y: fills the corners above the curve with brick."""
        xs = np.linspace(-1, 1, S)
        yy, xx = np.mgrid[0:S, 0:S]
        X = (xx / S * self.w - (x0 + x1) / 2) / ((x1 - x0) / 2)
        Y = (1 - yy / S) * self.h
        curve = y + rise * np.sqrt(np.clip(1 - np.clip(X, -1, 1) ** 2, 0, 1))
        half = (x1 - x0) / 2
        ring = ((X * half / (half + thick)) ** 2 + ((Y - y) / (rise + thick)) ** 2 <= 1) & (Y > y - 0.02) & ((Y > curve) | (np.abs(X) > 1))
        return ring, (np.abs(X) <= 1) & (Y > y) & (Y <= curve), X

    def done(self, strength=0.22):
        px = S / self.w / 100                                # pixels in a centimetre: heights to slopes
        h = np.asarray(Image.fromarray(((np.clip(self.hgt, -40, 40) + 40) * 3).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.6))).astype(np.float32) / 3
        gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength * px * 0.5
        gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength * px * 0.5
        base = self.nor.copy()
        base[self.msk >= 0.4] = [0, 0, 1]
        nx, ny = base[..., 0] - gx, base[..., 1] + gy
        k = np.maximum(1, np.hypot(nx, ny) / 0.85)
        nx, ny = nx / k, ny / k
        to = lambda a, m: np.asarray(Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8), m).resize((N, N), Image.LANCZOS))
        return to(self.col, 'RGB'), np.dstack([to(np.dstack([nx * 0.5 + 0.5, ny * 0.5 + 0.5, self.msk]), 'RGB')])


# ---------------------------------------------------------------- layers
STONE, BLACK, BRONZE, WHITE = (0.76, 0.73, 0.65), (0.09, 0.09, 0.1), (0.2, 0.16, 0.13), (0.9, 0.9, 0.88)


def ashlar(t, cw=0.8, ch=0.4, dark=0.62):
    """Mortar joints of cut stone."""
    rows, cols = round(t.h / ch), round(t.w / cw)
    for r in range(rows):
        y = r * t.h / rows
        t.rect(0, y, t.w, y + 0.012, depth=-1.5)
        t.shade(0, y, t.w, y + 0.012, dark, dark)
        for c in range(cols):
            x = (c + (r % 2) * 0.5) * t.w / cols
            t.rect(x, y, x + 0.01, y + t.h / rows, depth=-1.5)
            t.shade(x, y, x + 0.01, y + t.h / rows, dark, dark)
            v = rng.uniform(0.92, 1.05)
            t.shade(x + 0.01, y + 0.012, min(t.w, x + t.w / cols), y + t.h / rows, v, v)


def draw(name, w, h):
    if name == 'comm_red':            # pressed red brick, a tall one-over-one with stone lintel and sill
        t = Tile(w, h, 'Bricks059', gain=0.92)
        t.window(0.92, 1.0, 2.08, 3.15, meet=0.5, rows=1, frame=(0.2, 0.21, 0.2))
        t.lintel(0.78, 2.22, 3.15, 3.45)
        t.sill(0.82, 2.18, 1.0)
        for y in (3.72, 3.86):        # corbelled string courses between the storeys
            t.rect(0, y, w, y + 0.07, depth=3); t.shade(0, y - 0.05, w, y, 0.6, 1)
        return t
    if name == 'comm_buff':           # buff brick, windows in pairs under one stone lintel
        t = Tile(w, h, 'Bricks072', rgb=(1.0, 1.02, 1.08))
        for x in (0.62, 1.9):
            t.window(x, 0.95, x + 1.08, 2.95, meet=0.5, rows=1, frame=(0.88, 0.87, 0.82))
        t.rect(1.7, 0.95, 1.9, 2.95, STONE, 0.5, 0, 0.05)
        t.lintel(0.5, 3.1, 2.95, 3.2); t.sill(0.5, 3.1, 0.95)
        t.soldier(0, w, 3.55, 3.77)
        return t
    if name == 'comm_brown':          # brown brick, the broad three-part Chicago window
        t = Tile(w, h, 'Bricks057', gain=1.08)
        y0, y1 = 0.85, 3.05
        t.window(0.55, y0, 1.25, y1, meet=0.55, rows=1, frame=(0.86, 0.84, 0.76))
        t.window(1.3, y0, 2.9, y1, rows=1, frame=(0.86, 0.84, 0.76))
        t.rect(1.35, 2.42, 2.85, 2.48, (0.86, 0.84, 0.76), 0.5, -8)
        t.window(2.95, y0, 3.65, y1, meet=0.55, rows=1, frame=(0.86, 0.84, 0.76))
        t.lintel(0.4, 3.8, 3.05, 3.35); t.sill(0.45, 3.75, y0)
        for x in (0.4, 3.62):         # tile insets at the lintel's ends
            t.rect(x, 3.09, x + 0.18, 3.31, (0.36, 0.5, 0.42), 0.5, 5)
        return t
    if name in ('ware_red', 'ware_cream'):   # a warehouse: brick piers, a segmental arch, big many-paned sash
        red = name == 'ware_red'
        t = Tile(w, h, 'Bricks097' if red else 'Bricks060', gain=0.95 if red else 0.93)
        x0, x1, y0, y1 = (0.6, 3.6, 0.85, 3.45) if red else (0.7, 2.7, 0.9, 3.4)
        rise = 0.3 if red else 0.36
        fr = (0.13, 0.17, 0.16) if red else (0.17, 0.17, 0.18)
        t.window(x0, y0, x1, y1 + rise, cols=6 if red else 4, rows=5, bar=0.035, t=0.07, frame=fr)
        for f in ((1 / 3, 2 / 3) if red else (0.5,)):
            t.rect(x0 + (x1 - x0) * f - 0.05, y0, x0 + (x1 - x0) * f + 0.05, y1 + rise, fr, 0.5, -7)
        t.shade(x0, y1 + rise - 0.3, x1, y1 + rise, 0.4, 1)
        ring, inside, X = t.arch(x0, x1, y1, rise, 0.33)
        keep = Tile(w, h, 'Bricks097' if red else 'Bricks060', gain=0.95 if red else 0.93)
        yy = (1 - np.mgrid[0:S, 0:S][0] / S) * h
        over = (yy > y1) & (yy <= y1 + rise + 0.02) & (np.abs(X) <= 1.001) & ~inside
        t.col[over] = keep.col[over]; t.msk[over] = 0; t.hgt[over] = 0
        k = (X * 13).astype(int)                             # the arch's rowlock bricks
        t.col[ring] = (keep.col[ring] * 0.4 + keep.col.mean((0, 1)) * 0.5) * (0.82 + 0.2 * (np.sin(k * 12.9) * 0.5 + 0.5))[ring][:, None]
        t.col[ring & (np.abs(X * 13 - np.round(X * 13)) < 0.08)] *= 0.6
        t.hgt[ring] = 2
        t.sill(x0 - 0.1, x1 + 0.1, y0, (0.66, 0.64, 0.58), 0.16)
        for x in (0, w - 0.18):       # the piers stand a little proud
            s = t.box(x, 0, x + 0.18, h); t.hgt[s] += 4
        return t
    if name == 'walk_red':            # a walk-up's double-hung pair
        t = Tile(w, h, 'Bricks101', gain=0.86)
        for x in (0.72, 1.63):
            t.window(x, 0.85, x + 0.85, 2.35, meet=0.5, rows=1, frame=WHITE, t=0.05)
        t.rect(1.57, 0.85, 1.63, 2.35, WHITE, 0.5, -6)
        t.soldier(0.62, 2.58, 2.35, 2.57); t.sill(0.62, 2.58, 0.85)
        return t
    if name == 'walk_buff':
        t = Tile(w, h, 'Bricks072', rgb=(0.95, 0.96, 1.02))
        t.window(0.88, 0.85, 1.82, 2.4, rows=1, frame=WHITE, t=0.05)
        t.rect(0.93, 1.62, 1.77, 1.68, WHITE, 0.5, -8)
        for k in (1, 2):              # three lights in the upper sash
            t.rect(0.93 + 0.28 * k - 0.012, 1.66, 0.93 + 0.28 * k + 0.012, 2.35, WHITE, 0.5, -9)
        t.lintel(0.76, 1.94, 2.4, 2.62); t.sill(0.76, 1.94, 0.85)
        return t
    if name == 'mod_light':           # five-over-one: fibre-cement panels and a big dark-framed window
        t = Tile(w, h, rgb=(0.93, 0.93, 0.92)); t.col += noise(40, 0.03)[..., None] + noise(5, 0.03)[..., None]
        for x in (0.0, 1.2, 2.4):
            t.rect(x, 0, x + 0.012, h, (0.42, 0.42, 0.42), 0, -1.5)
        for y in (0.0, 1.55):
            t.rect(0, y, w, y + 0.012, (0.42, 0.42, 0.42), 0, -1.5)
        t.window(0.55, 0.5, 2.55, 2.6, rows=1, frame=BLACK, t=0.06, depth=-7)
        t.rect(1.85, 0.5, 1.91, 2.6, BLACK, 0.5, -4)
        t.rect(1.9, 1.15, 2.5, 1.21, BLACK, 0.5, -4)
        t.rect(2.9, 0.45, 3.25, 0.8, (0.55, 0.55, 0.55), 0.5, 0.6)   # the air conditioner's grille
        for k in range(6):
            t.rect(2.92, 0.48 + k * 0.055, 3.23, 0.5 + k * 0.055, (0.25, 0.25, 0.25), 0.5, -1)
        return t
    if name == 'mod_wood':            # wood-look boards beside a tall window
        t = Tile(w, h, 'Planks012', rgb=(1.55, 1.3, 1.05), gain=1.0)
        t.rect(0, 0, w, 0.16, (0.13, 0.13, 0.14), 0.5, 1)
        t.window(0.35, 0.35, 2.05, 2.7, rows=1, frame=BLACK, t=0.06, depth=-7)
        t.rect(1.3, 0.35, 1.36, 2.7, BLACK, 0.5, -4)
        return t
    if name == 'mod_metal':           # ribbed dark metal
        t = Tile(w, h, rgb=(0.86, 0.87, 0.88))
        f = (np.arange(S) / S * round(w / 0.1)) % 1
        t.hgt[:] = np.where(f < 0.5, 1.6, 0)[None]
        t.col *= (np.where(f < 0.5, 1.0, 0.72) * np.where((f > 0.46) & (f < 0.56), 0.7, 1))[None, :, None]
        t.window(0.5, 0.45, 1.5, 2.65, rows=1, frame=BLACK, t=0.055, depth=-6)
        t.window(1.55, 0.45, 2.6, 2.65, rows=1, frame=BLACK, t=0.055, depth=-6)
        t.rect(0, 0, w, 0.1, (0.3, 0.3, 0.31), 0.5, 2)
        return t
    if name == 'conc_punch':          # mid-century precast: a deep splayed frame to each window
        t = Tile(w, h, 'Concrete034', gain=1.08, rgb=(1.0, 0.98, 0.94))
        x0, x1, y0, y1 = 0.45, 2.55, 0.8, 2.95
        t.rect(x0 - 0.2, y0 - 0.25, x1 + 0.2, y1 + 0.15, depth=-6); t.shade(x0 - 0.2, y1, x1 + 0.2, y1 + 0.15, 0.5, 0.62)
        t.shade(x0 - 0.2, y0 - 0.25, x0, y1, 1, 1, 0.66, 0.78); t.shade(x1, y0 - 0.25, x1 + 0.2, y1, 1, 1, 0.98, 1.06)
        t.shade(x0 - 0.2, y0 - 0.25, x1 + 0.2, y0, 1.1, 1.14)
        t.window(x0, y0, x1, y1, rows=1, cols=2, frame=(0.33, 0.34, 0.35), t=0.05, bar=0.06, depth=-20)
        for e in ((0, 0, w, 0.02), (0, 0, 0.02, h)):
            t.rect(*e, (0.45, 0.44, 0.42), 0, -2)
        return t
    if name == 'conc_fin':            # tall concrete fins over a ribbon of glass and dark spandrel
        t = Tile(w, h, rgb=(0.2, 0.21, 0.22), mask=0.5)
        t.glass(0, 0.95, w, 3.0, depth=-20); t.rect(0, 0.9, w, 0.96, (0.4, 0.4, 0.4), 0.5, -14); t.rect(0, 2.98, w, 3.04, (0.4, 0.4, 0.4), 0.5, -14)
        t.hgt[t.box(0, 0, w, 0.9)] = -16; t.hgt[t.box(0, 3.04, w, h)] = -16
        c, n = tiled('Concrete034', w, h)
        for a, b in ((0, 0.24), (w - 0.24, w)):
            s = t.box(a, 0, b, h); t.col[s] = np.clip(c[s] * 1.1, 0, 1); t.nor[s] = n[s] * 2 - 1; t.msk[s] = 0; t.hgt[s] = 12
        t.shade(0.24, 0, 0.62, h, 1, 1, 0.4, 1.0)
        return t
    if name in ('glass_blue', 'glass_bronze'):
        blue = name == 'glass_blue'
        top, bot = ((0.4, 0.53, 0.64), (0.15, 0.21, 0.27)) if blue else ((0.34, 0.27, 0.2), (0.12, 0.09, 0.07))
        fr = (0.66, 0.69, 0.71) if blue else (0.17, 0.14, 0.11)
        sp = (0.2, 0.28, 0.35) if blue else (0.13, 0.1, 0.08)
        t = Tile(w, h, rgb=sp, mask=0.62)                     # shiny enough to take the sky, but no room behind it
        t.glass(0, 1.0, w, 3.62 if blue else 3.5, top, bot, depth=0)
        t.col[t.box(0, 0, w, 1.0)] += noise(6, 0.02)[t.box(0, 0, w, 1.0)][..., None]
        for y in (0.98, (3.62 if blue else 3.5)):
            t.rect(0, y - 0.03, w, y + 0.03, fr, 0.5, 3)
        for a, b in ((0, 0.035), (w - 0.035, w)):
            t.rect(a, 0, b, h, fr, 0.5, 9)
        t.shade(0.035, 0, 0.16, h, 1, 1, 0.62, 1)
        return t
    if name == 'glass_grid':          # recent glass: storey-high lights, a thin slab line, one slot of operable sash
        t = Tile(w, h, rgb=(0.3, 0.34, 0.37), mask=0.62)
        t.glass(0, 0.42, w, h, (0.5, 0.6, 0.66), (0.2, 0.26, 0.3), depth=0)
        t.rect(0, 0, w, 0.06, (0.8, 0.81, 0.82), 0.5, 6); t.rect(0, 0.38, w, 0.44, (0.8, 0.81, 0.82), 0.5, 4)
        for x in (0, 1.0, 2.0, w - 0.02):
            t.rect(max(0, x - 0.02), 0, min(w, x + 0.02), h, (0.78, 0.79, 0.8), 0.5, 5)
        t.rect(1.0, 1.3, 2.0, 1.34, (0.78, 0.79, 0.8), 0.5, 3)
        return t
    if name == 'stone_pier':          # an older tower: limestone piers run up past dark cast spandrels
        t = Tile(w, h, 'Travertine009', rgb=(0.92, 0.97, 1.08), gain=0.98, bump=0.4)
        ashlar(t, 1.3, 0.62, 0.8)
        x0, x1 = 0.6, 2.0
        t.rect(x0, 0, x1, h, (0.2, 0.2, 0.2), 0.5, -14)
        for k in range(5):
            t.rect(x0 + 0.12 + k * 0.25, 0.12, x0 + 0.24 + k * 0.25, 0.72, (0.27, 0.26, 0.25), 0.5, -11)
        t.window(x0, 0.95, x1, 3.35, cols=2, rows=1, bar=0.09, meet=0.5, frame=(0.16, 0.16, 0.15), depth=-20)
        t.sill(x0, x1, 0.95, (0.66, 0.62, 0.55), 0.1, 2)
        t.shade(x0, 0, x0 + 0.16, h, 1, 1, 0.42, 1)
        return t
    if name.startswith('brick_'):
        src, gain, rgb = {'brick_dark': ('Bricks059', 0.92, (1, 1, 1)), 'brick_buff': ('Bricks072', 1, (1.0, 1.02, 1.08)),
                          'brick_brown': ('Bricks057', 1.08, (1, 1, 1)), 'brick_old': ('Bricks097', 0.95, (1, 1, 1)),
                          'brick_orange': ('Bricks101', 0.86, (1, 1, 1))}[name]
        t = Tile(w, h, src, gain=gain, rgb=rgb)
        t.col *= (1 + noise(4, 0.14))[..., None]
        return t
    if name == 'limestone':
        t = Tile(w, h, 'Travertine009', rgb=(0.9, 0.96, 1.1), bump=0.5); ashlar(t); return t
    if name == 'corrugated':
        t = Tile(w, h, rgb=(0.9, 0.91, 0.92)); f = (np.arange(S) / S * 20) % 1
        t.hgt[:] = (np.sin(f * 2 * np.pi) * 1.3)[None]
        t.col *= (0.86 + 0.14 * np.sin(f * 2 * np.pi))[None, :, None]; t.col += noise(7, 0.07)[..., None] + noise(60, 0.03)[..., None]
        return t
    if name == 'fibre_panel':
        t = Tile(w, h, rgb=(0.93, 0.93, 0.92)); t.col += noise(40, 0.03)[..., None] + noise(5, 0.03)[..., None]
        for x in (0.0, 1.2):
            t.rect(x, 0, x + 0.012, h, (0.42, 0.42, 0.42), 0, -1.5)
        for y in (0.0, 1.55):
            t.rect(0, y, w, y + 0.012, (0.42, 0.42, 0.42), 0, -1.5)
        return t
    if name == 'planks':
        return Tile(w, h, 'Planks012', rgb=(1.5, 1.35, 1.2), gain=1.0)
    if name == 'canvas':              # awning cloth: a fine weave, and a seam to each breadth
        t = Tile(w, h, rgb=(0.94, 0.94, 0.93))
        yy, xx = np.mgrid[0:S, 0:S]
        t.col *= (0.97 + 0.03 * np.sin(xx * 0.8) * np.sin(yy * 0.8))[..., None]
        t.col += noise(5, 0.09)[..., None]
        t.rect(0, 0, 0.02, h, (0.74, 0.74, 0.73), 0, 0.6)
        return t
    if name == 'cornice':             # pressed metal: a frieze of brackets under a dentil row, top and bottom mouldings
        t = Tile(w, h, rgb=(0.9, 0.9, 0.89)); t.col += noise(9, 0.06)[..., None]
        t.rect(0, 0.0, w, 0.08, (0.94, 0.94, 0.93), 0, 5); t.shade(0, 0.08, w, 0.14, 0.85, 1)
        for k in range(12):
            x = k * 0.1
            t.rect(x + 0.02, 0.56, x + 0.08, 0.64, (0.97, 0.97, 0.96), 0, 6); t.shade(x + 0.08, 0.56, x + 0.12, 0.64, 0.45, 0.45)
        t.rect(0, 0.64, w, 0.8, (0.96, 0.96, 0.95), 0, 8); t.shade(0, 0.5, w, 0.56, 0.5, 0.9)
        for x in (0.0, 0.6):          # brackets and the panels between them
            t.rect(x + 0.02, 0.08, x + 0.14, 0.64, (0.95, 0.95, 0.94), 0, 9); t.shade(x + 0.14, 0.08, x + 0.2, 0.56, 1, 1, 0.45, 0.95)
            t.rect(x + 0.22, 0.16, x + 0.54, 0.48, (0.86, 0.86, 0.85), 0, -2); t.shade(x + 0.22, 0.44, x + 0.54, 0.48, 0.55, 0.8)
        return t
    if name == 'louvre':
        t = Tile(w, h, rgb=(0.8, 0.8, 0.8)); f = (np.arange(S) / S * 10) % 1
        t.col *= (0.3 + 0.75 * f)[:, None, None]; t.hgt[:] = (f * 4)[:, None]
        t.rect(0, 0, 0.03, h, (0.82, 0.82, 0.82), 0, 5)
        return t
    if name == 'shop_panel':          # a painted wooden stallriser: two raised panels
        t = Tile(w, h, rgb=(0.92, 0.92, 0.91)); t.col += noise(24, 0.05)[..., None]
        for x in (0.05, 0.65):
            t.rect(x, 0.1, x + 0.5, 0.52, (0.7, 0.7, 0.69), 0, -2); t.rect(x + 0.03, 0.13, x + 0.47, 0.49, (0.95, 0.95, 0.94), 0, 1.5)
            t.shade(x + 0.03, 0.455, x + 0.47, 0.49, 0.8, 1)
        t.shade(0, 0, w, 0.08, 1, 0.5)
        return t
    if name == 'dock_door':
        t = Tile(w, h, rgb=(0.9, 0.9, 0.9)); t.col += noise(12, 0.08)[..., None]
        for k in range(8):
            t.rect(0, k * h / 8, w, k * h / 8 + 0.02, (0.4, 0.4, 0.4), 0, -2)
            t.rect(0, k * h / 8 + 0.18, w, k * h / 8 + 0.2, (0.72, 0.72, 0.72), 0, 1)
        t.shade(0, 0, w, 0.5, 1, 0.6); t.shade(0, h - 0.4, w, h, 0.45, 1)
        return t
    if name == 'entry_door':          # an apartment entrance: an oak door, glazed above
        t = Tile(w, h, 'Planks012', rgb=(1.25, 0.85, 0.6), gain=1.0, mask=0.5)
        t.rect(0, 0, 0.08, h, depth=3); t.rect(w - 0.08, 0, w, h, depth=3)
        t.glass(0.22, 0.75, w - 0.22, 2.05, depth=-3); t.rect(0.22, 1.38, w - 0.22, 1.42, (0.3, 0.2, 0.13), 0.5, 0)
        t.rect(0.22, 0.2, w - 0.22, 0.6, depth=-2); t.shade(0.22, 0.2, w - 0.22, 0.6, 0.6, 0.85)
        t.rect(w - 0.2, 0.95, w - 0.16, 1.25, (0.75, 0.62, 0.3), 0.5, 3)
        return t
    # spandrel: opaque dark glass
    t = Tile(w, h, rgb=(0.17, 0.2, 0.23), mask=0.62); t.col += noise(5, 0.03)[..., None]
    t.rect(0, 0, 0.02, h, (0.5, 0.52, 0.54), 0.5, 3); t.rect(0, 0, w, 0.02, (0.5, 0.52, 0.54), 0.5, 3)
    return t


# --------------------------------------------------------------- shop windows
# What's in a shop, by the kind of shop (js/mpls-shops.js ROOM): the back of the room, and what stands just inside
# the glass (with the rest of it clear). 7.2 x 3.6 m each; js/mpls-shopmat.js sets them at their depths.
RW, RH = 1024, 512
ROOMS = ['cafe', 'restaurant', 'bar', 'grocery', 'clothes', 'salon', 'books', 'office', 'studio', 'laundry', 'jewel',
         'theatre', 'furniture', 'hardware', 'vacant', 'lobby']


class Room:
    def __init__(self, rgb, clear=False):
        self.im = Image.new('RGBA', (RW, RH), tuple(int(c * 255) for c in rgb) + (0 if clear else 255,))
        self.d = ImageDraw.Draw(self.im)

    def r(self, x0, y0, x1, y1, rgb, a=1.0, round_=0):
        """A box in metres, y up from the floor."""
        k = RW / 7.2
        box = [x0 * k, RH - y1 * k, x1 * k, RH - y0 * k]
        if box[2] <= box[0] or box[3] <= box[1]:
            return
        fill = tuple(int(np.clip(c, 0, 1) * 255) for c in rgb) + (int(a * 255),)
        self.d.rounded_rectangle(box, round_ * k, fill) if round_ else self.d.rectangle(box, fill)

    def e(self, x, y, rx, ry, rgb):
        k = RW / 7.2
        self.d.ellipse([(x - rx) * k, RH - (y + ry) * k, (x + rx) * k, RH - (y - ry) * k], tuple(int(np.clip(c, 0, 1) * 255) for c in rgb) + (255,))

    def line(self, pts, w, rgb):
        k = RW / 7.2
        self.d.line([(x * k, RH - y * k) for x, y in pts], tuple(int(c * 255) for c in rgb) + (255,), max(1, int(w * k)), joint='curve')

    def shelf(self, x0, x1, y0, y1, rows, pal, item=(0.06, 0.16), back=(0.2, 0.17, 0.14), wood=(0.45, 0.34, 0.24), fill=0.92):
        """A run of shelves, stocked with boxes, books or bottles in pal's colours."""
        self.r(x0, y0, x1, y1, back)
        for k in range(rows):
            y, top = y0 + (y1 - y0) * k / rows, (y1 - y0) / rows
            x = x0 + 0.03
            while x < x1 - item[0]:
                w = rng.uniform(*item)
                if rng.random() < fill:
                    c = np.array(pal[rng.integers(len(pal))]) * rng.uniform(0.75, 1.15)
                    self.r(x, y + 0.03, x + w * 0.9, y + 0.03 + top * rng.uniform(0.5, 0.82), c)
                x += w
            self.r(x0, y, x1, y + 0.03, wood)
        for x in (x0, x1 - 0.04):
            self.r(x, y0, x + 0.04, y1, wood)

    def lamp(self, x, y, r=0.17, rgb=(1.0, 0.86, 0.6)):
        self.line([(x, 3.6), (x, y)], 0.015, (0.08, 0.08, 0.08)); self.e(x, y, r, r * 0.7, (0.12, 0.12, 0.12)); self.e(x, y - r * 0.45, r * 0.8, r * 0.3, rgb)

    def person(self, x, h=1.7, top=(0.4, 0.3, 0.3), legs=(0.15, 0.17, 0.25), skin=(0.7, 0.52, 0.42), s=1.0):
        y = 0
        self.r(x - 0.13 * s, y, x - 0.01, h * 0.48, legs); self.r(x + 0.01, y, x + 0.13 * s, h * 0.48, legs)
        self.r(x - 0.2 * s, h * 0.45, x + 0.2 * s, h * 0.84, top, 1, 0.07); self.e(x, h * 0.93, 0.1 * s, 0.125 * s, skin)

    def plant(self, x, y, h=0.9, pot=(0.75, 0.72, 0.66)):
        self.r(x - 0.16, y, x + 0.16, y + 0.3, pot)
        for _ in range(46):
            a, q = rng.uniform(0.2, 2.94), rng.uniform(0.35, 1) * h
            g = rng.uniform(0.7, 1.3)
            self.line([(x, y + 0.3), (x + np.cos(a) * q * 0.55, y + 0.3 + np.sin(a) * q)], 0.035, (0.16 * g, 0.34 * g, 0.14 * g))

    def text(self, x, y, s, size, rgb):
        from PIL import ImageFont
        k = RW / 7.2
        self.d.text((x * k, RH - y * k), s, tuple(int(c * 255) for c in rgb) + (255,), ImageFont.load_default(size * k), anchor='mm')

    def done(self, blur=0.8):
        a = np.asarray(self.im).astype(np.float32)
        if self.im.getextrema()[3][0] == 255:                    # a back wall: lit from the ceiling, dark at the corners
            yy, xx = np.mgrid[0:RH, 0:RW]
            f = (1.12 - 0.42 * yy / RH) * (1 - 0.4 * np.abs(xx / RW * 2 - 1) ** 6)
            a[..., :3] = np.clip(a[..., :3] * f[..., None], 0, 255)
        else:                                                    # (colour under the clear parts too, or the edges go dark)
            solid = self.im.filter(ImageFilter.GaussianBlur(14)); b = np.asarray(solid).astype(np.float32)
            a[..., :3] = np.where(a[..., 3:] > 127, a[..., :3], b[..., :3] * 255 / np.maximum(b[..., 3:], 1))
        im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), 'RGBA').filter(ImageFilter.GaussianBlur(blur))
        return im.resize((RW // 2, RH // 2), Image.LANCZOS)


GOODS = [(0.8, 0.2, 0.16), (0.92, 0.72, 0.2), (0.2, 0.42, 0.7), (0.24, 0.55, 0.3), (0.92, 0.9, 0.84), (0.85, 0.45, 0.16), (0.55, 0.2, 0.42)]
BOTTLE = [(0.42, 0.24, 0.1), (0.2, 0.34, 0.16), (0.75, 0.62, 0.4), (0.3, 0.12, 0.08), (0.65, 0.72, 0.72)]
CLOTH = [(0.16, 0.18, 0.24), (0.55, 0.5, 0.42), (0.6, 0.22, 0.2), (0.84, 0.82, 0.76), (0.28, 0.36, 0.44), (0.35, 0.4, 0.3), (0.1, 0.1, 0.11)]
WOOD = (0.46, 0.33, 0.22)


def back(kind):
    R = Room({'cafe': (0.78, 0.74, 0.66), 'restaurant': (0.52, 0.3, 0.24), 'bar': (0.26, 0.17, 0.13), 'grocery': (0.86, 0.86, 0.82),
              'clothes': (0.9, 0.88, 0.84), 'salon': (0.84, 0.85, 0.86), 'books': (0.5, 0.42, 0.34), 'office': (0.8, 0.81, 0.82),
              'studio': (0.8, 0.78, 0.74), 'laundry': (0.82, 0.87, 0.88), 'jewel': (0.9, 0.88, 0.85), 'theatre': (0.42, 0.12, 0.12),
              'furniture': (0.88, 0.86, 0.82), 'hardware': (0.68, 0.66, 0.6), 'vacant': (0.6, 0.58, 0.54), 'lobby': (0.76, 0.72, 0.65)}[kind])
    if kind == 'cafe':
        for k in range(24):
            for j in range(9):
                R.r(k * 0.3 + (j % 2) * 0.15, 1.1 + j * 0.13, k * 0.3 + (j % 2) * 0.15 + 0.285, 1.22 + j * 0.13, np.array((0.9, 0.9, 0.87)) * rng.uniform(0.94, 1.03))
        for x in (0.8, 2.7, 4.6):
            R.r(x, 2.35, x + 1.6, 3.1, (0.1, 0.11, 0.11))
            for j in range(6):
                R.r(x + 0.12, 2.95 - j * 0.1, x + 0.12 + rng.uniform(0.5, 0.9), 2.98 - j * 0.1, (0.85, 0.84, 0.78)); R.r(x + 1.3, 2.95 - j * 0.1, x + 1.45, 2.98 - j * 0.1, (0.85, 0.84, 0.78))
        R.shelf(4.5, 6.9, 1.35, 2.2, 2, BOTTLE + GOODS, (0.07, 0.13), (0.9, 0.9, 0.87))
        R.r(0.3, 0, 6.9, 1.08, WOOD); R.r(0.2, 1.05, 7.0, 1.13, (0.82, 0.8, 0.76)); R.r(1.3, 1.13, 2.2, 1.6, (0.72, 0.73, 0.75), 1, 0.05); R.r(3.0, 1.13, 4.3, 1.55, (0.82, 0.86, 0.84))
        for x in (3.1, 3.35, 3.6, 3.85, 4.1): R.e(x, 1.25, 0.09, 0.07, (0.72, 0.5, 0.28))
        R.person(2.5, 1.72, (0.12, 0.13, 0.14)); R.r(2.2, 0, 2.8, 1.08, WOOD)
    if kind == 'restaurant':
        for x in np.arange(0.2, 7, 1.7):
            R.r(x, 1.5, x + 1.1, 2.5, (0.2, 0.13, 0.1)); R.r(x + 0.07, 1.57, x + 1.03, 2.43, np.array((0.75, 0.62, 0.42)) * rng.uniform(0.6, 1.1))
            R.r(x - 0.2, 0, x + 1.4, 1.15, (0.36, 0.1, 0.1), 1, 0.08); R.r(x + 0.05, 0.7, x + 1.15, 0.76, (0.62, 0.45, 0.3))
        for x in (0.8, 2.5, 4.2, 5.9): R.e(x, 2.75, 0.1, 0.14, (1.0, 0.82, 0.5))
        R.person(3.3, 1.35, (0.2, 0.25, 0.4)); R.person(5.2, 1.35, (0.6, 0.55, 0.5)); R.person(6.2, 1.75, (0.1, 0.1, 0.1))
    if kind == 'bar':
        R.shelf(1.0, 6.2, 1.25, 2.75, 3, BOTTLE, (0.07, 0.11), (0.5, 0.36, 0.22), (0.2, 0.12, 0.07)); R.r(3.0, 1.35, 4.2, 2.6, (0.55, 0.5, 0.42))
        R.r(0.3, 0, 6.9, 1.1, (0.24, 0.13, 0.08)); R.r(0.2, 1.08, 7.0, 1.17, (0.4, 0.22, 0.12))
        for x in np.arange(0.8, 6.8, 0.75): R.r(x - 0.17, 0.72, x + 0.17, 0.8, (0.4, 0.1, 0.08)); R.r(x - 0.02, 0, x + 0.02, 0.72, (0.5, 0.5, 0.5))
        for x in (1.6, 3.6, 5.6): R.e(x, 2.95, 0.16, 0.12, (1.0, 0.72, 0.36))
        R.r(0.25, 2.0, 0.85, 2.4, (0.95, 0.2, 0.2)); R.person(4.7, 1.72, (0.12, 0.12, 0.12)); R.r(4.4, 0, 5.0, 1.1, (0.24, 0.13, 0.08))
    if kind == 'grocery':
        R.shelf(0.1, 3.4, 0, 2.3, 5, GOODS, (0.07, 0.15), (0.75, 0.75, 0.72), (0.88, 0.88, 0.86))
        R.r(3.5, 0, 7.1, 2.4, (0.2, 0.22, 0.24))
        for k in range(4):
            R.shelf(3.6 + k * 0.88, 4.4 + k * 0.88, 0.2, 2.2, 5, GOODS + BOTTLE, (0.07, 0.1), (0.9, 0.94, 0.95), (0.7, 0.74, 0.76))
        R.r(3.5, 2.4, 7.1, 2.75, (0.2, 0.45, 0.3)); R.r(0.1, 2.5, 3.4, 2.8, (0.8, 0.24, 0.18))
    if kind == 'clothes':
        for x in (0.3, 2.7, 5.1):
            R.r(x, 1.95, x + 1.8, 1.98, (0.15, 0.15, 0.15)); q = x + 0.05
            while q < x + 1.72:
                w = rng.uniform(0.05, 0.1); R.r(q, rng.uniform(0.75, 1.05), q + w, 1.92, np.array(CLOTH[rng.integers(7)]) * rng.uniform(0.8, 1.2)); q += w
            R.shelf(x, x + 1.8, 2.15, 2.75, 1, CLOTH, (0.25, 0.35), (0.86, 0.84, 0.8), (0.7, 0.6, 0.48))
            for k in range(3): R.r(x + 0.1 + k * 0.6, 0.3, x + 0.5 + k * 0.6, 0.42, CLOTH[rng.integers(7)])
        R.r(2.25, 0.2, 2.6, 2.2, (0.7, 0.76, 0.8))
    if kind == 'salon':
        for x in np.arange(0.4, 7, 1.35):
            R.r(x, 1.05, x + 0.9, 2.45, (0.2, 0.2, 0.2)); R.r(x + 0.05, 1.1, x + 0.85, 2.4, (0.62, 0.7, 0.76)); R.r(x + 0.4, 1.1, x + 0.5, 2.4, (0.72, 0.79, 0.84))
            R.r(x - 0.05, 0.82, x + 0.95, 0.9, WOOD); R.r(x + 0.15, 0.4, x + 0.75, 1.3, (0.12, 0.12, 0.13), 1, 0.08); R.r(x + 0.4, 0.05, x + 0.5, 0.4, (0.7, 0.7, 0.7))
            for k in range(4): R.r(x + 0.02 + k * 0.07, 0.9, x + 0.06 + k * 0.07, 1.02, GOODS[rng.integers(7)])
        R.person(2.9, 1.7, (0.1, 0.1, 0.1))
    if kind == 'books':
        for x in (0.05, 1.85, 3.65, 5.45): R.shelf(x, x + 1.7, 0, 2.9, 7, GOODS + CLOTH, (0.035, 0.075), (0.25, 0.18, 0.13), (0.42, 0.28, 0.18), 0.96)
        R.r(2.2, 0, 4.8, 0.85, (0.5, 0.36, 0.24)); 
        for k in range(8): R.r(2.3 + k * 0.31, 0.85, 2.55 + k * 0.31, 0.95 + rng.uniform(0, 0.15), GOODS[rng.integers(7)])
    if kind == 'office':
        R.r(0, 0, 7.2, 0.12, (0.4, 0.4, 0.42)); R.r(2.6, 1.6, 4.8, 2.3, (0.24, 0.36, 0.5)); R.r(5.4, 0, 6.4, 2.2, (0.55, 0.42, 0.3))
        for x in (0.4, 2.3, 4.0):
            R.r(x, 0.68, x + 1.4, 0.76, (0.7, 0.62, 0.5)); R.r(x + 0.1, 0, x + 0.5, 0.68, (0.5, 0.5, 0.52)); R.r(x + 0.6, 0.85, x + 1.15, 1.2, (0.08, 0.09, 0.1)); R.r(x + 0.4, 0.3, x + 0.85, 1.1, (0.2, 0.22, 0.26), 1, 0.06)
        R.person(1.3, 1.3, (0.75, 0.78, 0.84))
    if kind == 'studio':
        R.r(0.2, 0.3, 7.0, 2.4, (0.6, 0.67, 0.72)); 
        for x in np.arange(1.2, 7, 1.4): R.r(x, 0.3, x + 0.03, 2.4, (0.4, 0.46, 0.5))
        for x in (0.8, 2.4, 4.0, 5.6): R.r(x, 0, x + 0.7, 0.2, (0.15, 0.15, 0.16)); R.r(x + 0.55, 0.2, x + 0.62, 1.4, (0.2, 0.2, 0.2)); R.r(x + 0.35, 1.3, x + 0.75, 1.55, (0.1, 0.1, 0.1))
        R.person(4.4, 1.7, (0.8, 0.3, 0.25))
    if kind == 'laundry':
        for j in range(2):
            for k in range(9):
                x, y = 0.1 + k * 0.78, 0.05 + j * 1.0
                R.r(x, y, x + 0.72, y + 0.95, (0.88, 0.89, 0.9), 1, 0.03); R.e(x + 0.36, y + 0.42, 0.25, 0.25, (0.55, 0.57, 0.6)); R.e(x + 0.36, y + 0.42, 0.19, 0.19, np.array(CLOTH[rng.integers(7)]) * 0.7); R.r(x + 0.06, y + 0.78, x + 0.66, y + 0.9, (0.25, 0.32, 0.4))
        R.r(0, 2.2, 7.2, 2.5, (0.2, 0.42, 0.6))
    if kind == 'jewel':
        for x in (0.3, 2.6, 4.9):
            R.shelf(x, x + 1.9, 1.2, 2.6, 4, GOODS + [(0.92, 0.86, 0.6)] * 6, (0.05, 0.11), (0.96, 0.95, 0.92), (0.86, 0.84, 0.8), 0.8)
        R.r(0.3, 0, 6.9, 0.7, (0.94, 0.93, 0.9)); R.r(0.3, 0.7, 6.9, 1.02, (0.72, 0.8, 0.84))
        for k in range(40): R.e(rng.uniform(0.5, 6.7), 0.76, 0.03, 0.03, (0.95, 0.85, 0.5))
        R.person(3.9, 1.7, (0.2, 0.2, 0.24)); R.r(3.6, 0, 4.2, 0.7, (0.94, 0.93, 0.9))
    if kind == 'theatre':
        for x in np.arange(0, 7.2, 0.24): R.r(x, 0, x + 0.12, 3.6, (0.5, 0.13, 0.13))
        for x in (0.5, 5.6): R.r(x, 0.9, x + 1.1, 2.6, (0.75, 0.6, 0.3)); R.r(x + 0.08, 0.98, x + 1.02, 2.52, GOODS[rng.integers(7)]); R.r(x + 0.2, 1.2, x + 0.9, 1.4, (0.95, 0.9, 0.8))
        R.r(2.4, 0, 4.8, 1.1, (0.3, 0.15, 0.1)); R.r(2.3, 1.08, 4.9, 1.18, (0.8, 0.66, 0.36)); R.r(2.6, 2.2, 4.6, 2.75, (1.0, 0.9, 0.66)); R.person(3.5, 1.7, (0.1, 0.1, 0.12)); R.r(3.2, 0, 3.8, 1.1, (0.3, 0.15, 0.1))
    if kind == 'furniture':
        for x, c in ((0.4, 0), (2.9, 1), (5.3, 2)):
            R.r(x, 1.35, x + 1.5, 2.5, (0.2, 0.18, 0.16)); R.r(x + 0.05, 1.4, x + 1.45, 2.45, np.array(GOODS[c + 1]) * 0.9)
            for _ in range(9): R.e(x + rng.uniform(0.25, 1.25), rng.uniform(1.55, 2.3), rng.uniform(0.05, 0.22), rng.uniform(0.05, 0.16), GOODS[rng.integers(7)])
        R.r(0.8, 0.12, 3.2, 0.5, (0.36, 0.42, 0.46), 1, 0.08); R.r(0.8, 0.45, 3.2, 0.95, (0.4, 0.46, 0.5), 1, 0.1); R.r(4.2, 0.5, 5.8, 0.58, WOOD); R.r(4.3, 0, 4.38, 0.5, WOOD); R.r(5.6, 0, 5.68, 0.5, WOOD); R.lamp(5.0, 2.0, 0.22)
    if kind == 'hardware':
        R.r(0.1, 0.9, 4.4, 2.8, (0.58, 0.48, 0.36))
        for _ in range(90):
            x, y = rng.uniform(0.2, 4.2), rng.uniform(1.0, 2.6); R.r(x, y, x + rng.uniform(0.04, 0.1), y + rng.uniform(0.12, 0.4), np.array(GOODS[rng.integers(7)]) * rng.uniform(0.4, 1))
        R.shelf(4.6, 7.1, 0, 2.8, 5, GOODS, (0.12, 0.3), (0.4, 0.4, 0.4), (0.75, 0.3, 0.2)); R.r(0.1, 0, 4.4, 0.85, (0.5, 0.36, 0.24))
        for x in (0.7, 1.7, 2.7):
            R.e(x, 0.4, 0.35, 0.35, (0.08, 0.08, 0.08)); R.e(x, 0.4, 0.2, 0.2, (0.6, 0.6, 0.62))
    if kind == 'vacant':
        for x in (1.6, 5.2): R.r(x, 0, x + 0.06, 3.6, (0.45, 0.43, 0.4))
        R.r(3.0, 0, 4.0, 2.1, (0.4, 0.36, 0.32)); R.r(0.4, 0, 1.2, 0.7, (0.6, 0.48, 0.34)); R.r(0.7, 0.7, 1.1, 1.0, (0.62, 0.5, 0.36))
    if kind == 'lobby':
        R.r(0, 0, 7.2, 2.6, (0.55, 0.42, 0.3))
        for x in np.arange(0, 7.2, 0.6): R.r(x, 0, x + 0.02, 2.6, (0.35, 0.26, 0.18))
        for x in (4.6, 5.7): R.r(x, 0, x + 0.95, 2.2, (0.68, 0.69, 0.7)); R.r(x + 0.46, 0, x + 0.48, 2.2, (0.3, 0.3, 0.3))
        R.r(0.8, 0, 3.4, 1.05, (0.86, 0.85, 0.82)); R.r(0.7, 1.03, 3.5, 1.1, (0.15, 0.15, 0.16)); R.person(2.2, 1.7, (0.2, 0.24, 0.36)); R.r(1.9, 0, 2.5, 1.05, (0.86, 0.85, 0.82)); R.plant(4.1, 0, 1.3)
    return R.done()


def front(kind):
    R = Room((0, 0, 0), True)
    if kind == 'cafe':
        R.r(0.3, 0.98, 3.0, 1.04, WOOD)
        for x in (0.7, 1.4, 2.1, 2.7): R.r(x - 0.15, 0.68, x + 0.15, 0.73, (0.15, 0.15, 0.15)); R.r(x - 0.12, 0, x - 0.1, 0.7, (0.15, 0.15, 0.15)); R.r(x + 0.1, 0, x + 0.12, 0.7, (0.15, 0.15, 0.15))
        for x in (1.0, 2.3, 4.6, 5.9): R.lamp(x, 2.35)
        R.person(1.45, 1.4, (0.7, 0.3, 0.2)); R.plant(6.6, 0, 1.0)
    if kind == 'restaurant':
        for x in (1.1, 3.4, 5.8):
            R.r(x - 0.45, 0.7, x + 0.45, 0.76, (0.93, 0.92, 0.88)); R.r(x - 0.03, 0, x + 0.03, 0.7, (0.15, 0.13, 0.12)); R.e(x, 0.84, 0.05, 0.08, (1.0, 0.75, 0.4)); R.lamp(x, 2.3, 0.2)
            for s in (-0.75, 0.55): R.r(x + s, 0, x + s + 0.2, 0.95, (0.22, 0.13, 0.09), 1, 0.03)
        R.person(3.95, 1.3, (0.3, 0.42, 0.5)); R.person(0.5, 1.3, (0.5, 0.2, 0.25))
    if kind == 'bar':
        R.r(0, 0, 7.2, 1.0, (0.1, 0.07, 0.06), 0.9)
        for x, s, c in ((1.3, 'OPEN', (1.0, 0.25, 0.2)), (4.1, 'BEER', (0.3, 0.75, 1.0)), (6.2, 'MUSIC', (1.0, 0.6, 0.15))):
            R.text(x, 2.05, s, 0.36, c); R.line([(x - 0.6, 1.8), (x + 0.6, 1.8), (x + 0.6, 2.3), (x - 0.6, 2.3), (x - 0.6, 1.8)], 0.03, c)
    if kind == 'grocery':
        for x in (0.2, 1.3, 2.4):
            R.r(x, 0, x + 1.0, 0.75, (0.5, 0.36, 0.22))
            for _ in range(34): R.e(x + rng.uniform(0.08, 0.92), 0.76 + rng.uniform(0, 0.13), 0.055, 0.055, GOODS[int(x * 2) % 7])
        R.r(4.6, 1.3, 5.5, 2.4, (0.95, 0.85, 0.2)); R.text(5.05, 1.95, 'SALE', 0.32, (0.75, 0.1, 0.1)); R.r(5.8, 1.3, 6.7, 2.4, (0.92, 0.92, 0.9)); R.text(6.25, 1.95, 'FRESH', 0.24, (0.12, 0.4, 0.18))
    if kind == 'clothes':
        for x in (0.9, 2.0, 5.0, 6.2):
            c, l = CLOTH[rng.integers(7)], CLOTH[rng.integers(7)]
            R.r(x - 0.35, 0, x + 0.35, 0.12, (0.93, 0.92, 0.9)); R.person(x, 1.72, c, l, (0.86, 0.84, 0.8), 1.05); R.r(x - 0.24, 0.72, x + 0.24, 1.2, c)
    if kind == 'salon':
        R.plant(0.6, 0, 1.2); R.r(5.6, 1.2, 6.7, 2.6, (0.12, 0.12, 0.13)); R.e(6.15, 1.95, 0.32, 0.42, (0.82, 0.66, 0.55)); R.e(6.15, 2.15, 0.4, 0.34, (0.3, 0.16, 0.1))
        R.shelf(1.4, 2.8, 0, 1.0, 3, GOODS, (0.06, 0.1), (0.9, 0.9, 0.9), (0.95, 0.95, 0.95))
    if kind == 'books':
        for x in (0.3, 2.4, 4.9):
            R.r(x, 0, x + 1.7, 0.6, WOOD)
            for k in range(7): R.r(x + 0.08 + k * 0.23, 0.6, x + 0.27 + k * 0.23, 0.6 + rng.uniform(0.24, 0.42), GOODS[rng.integers(7)])
    if kind == 'office':
        R.r(0, 0.9, 7.2, 1.45, (0.9, 0.92, 0.93), 0.75); R.plant(6.5, 0, 1.2)
        for x in np.arange(0.1, 2.6, 0.14): R.r(x, 0.1, x + 0.1, 3.4, (0.86, 0.86, 0.84), 0.95)
    if kind == 'studio':
        R.r(0, 0, 7.2, 1.2, (0.92, 0.94, 0.95), 0.6); R.e(5.9, 2.0, 0.45, 0.45, (0.9, 0.45, 0.2))
    if kind == 'laundry':
        for x in np.arange(0.4, 6.6, 0.6): R.r(x, 0.42, x + 0.5, 0.5, (0.85, 0.5, 0.2)); R.r(x, 0.5, x + 0.5, 0.95, (0.9, 0.55, 0.22), 1, 0.05)
    if kind == 'jewel':
        for x in (0.8, 1.9, 3.0, 4.7, 5.8):
            h = rng.uniform(0.7, 1.1); R.r(x - 0.25, 0, x + 0.25, h, (0.95, 0.94, 0.92)); R.e(x, h + 0.2, 0.13, 0.18, (0.2, 0.2, 0.24)); R.e(x, h + 0.12, 0.06, 0.06, (0.95, 0.85, 0.5))
    if kind == 'theatre':
        for x in (0.7, 5.4): R.r(x, 0.7, x + 1.1, 2.4, (0.1, 0.1, 0.1)); R.r(x + 0.08, 0.78, x + 1.02, 2.32, GOODS[rng.integers(7)]); R.e(x + 0.55, 1.7, 0.28, 0.34, (0.9, 0.86, 0.76))
    if kind == 'furniture':
        R.r(0.6, 0.1, 1.6, 0.5, (0.7, 0.42, 0.2), 1, 0.08); R.r(0.6, 0.45, 1.6, 1.0, (0.74, 0.46, 0.22), 1, 0.12); R.lamp(2.2, 1.6, 0.25); R.r(2.18, 0, 2.22, 1.5, (0.1, 0.1, 0.1)); R.plant(5.2, 0, 1.3); R.r(5.8, 0, 6.9, 0.8, WOOD); R.e(6.3, 1.0, 0.12, 0.2, (0.3, 0.5, 0.55))
    if kind == 'hardware':
        for x in (1.0, 4.6):          # a bicycle on show
            for q in (0, 1.0): R.d.ellipse([(x + q - 0.34) * RW / 7.2, RH - 0.98 * RW / 7.2, (x + q + 0.34) * RW / 7.2, RH - 0.3 * RW / 7.2], outline=(20, 20, 22, 255), width=5)
            c = GOODS[int(x) % 4]
            R.line([(x, 0.64), (x + 0.3, 1.1), (x + 0.8, 1.12), (x + 0.42, 0.62), (x, 0.64)], 0.045, c); R.line([(x + 0.42, 0.62), (x + 0.27, 1.22)], 0.045, c); R.line([(x + 1.0, 0.64), (x + 0.76, 1.3), (x + 0.9, 1.34)], 0.045, c); R.r(x + 0.15, 1.2, x + 0.4, 1.26, (0.1, 0.1, 0.1))
    if kind == 'vacant':
        for x in np.arange(0, 7.2, 0.9): R.r(x, 0, x + 0.92, 2.45 + rng.uniform(-0.12, 0.12), np.array((0.74, 0.62, 0.46)) * rng.uniform(0.92, 1.06))
        R.r(2.6, 1.15, 4.6, 2.2, (0.95, 0.95, 0.93)); R.text(3.6, 1.86, 'FOR LEASE', 0.34, (0.75, 0.12, 0.1)); R.r(3.0, 1.4, 4.2, 1.48, (0.3, 0.3, 0.32))
    if kind == 'lobby':
        R.plant(0.7, 0, 1.4); R.plant(6.4, 0, 1.4); R.r(2.6, 0.38, 4.8, 0.48, WOOD); R.r(2.8, 0, 2.9, 0.38, (0.15, 0.15, 0.15)); R.r(4.5, 0, 4.6, 0.38, (0.15, 0.15, 0.15))
    return R.done(0.6)


def sheet(imgs, size, cols):
    rows = (len(imgs) + cols - 1) // cols
    im = Image.new(imgs[0].mode, (cols * size[0], rows * size[1]))
    for k, a in enumerate(imgs):
        im.paste(a, (k % cols * size[0], k // cols * size[1]))
    return im


def main():
    os.makedirs(OUT, exist_ok=True)
    done = [draw(*L).done() for L in LAYERS]
    for k, name, q in ((0, 'shop', 82), (1, 'shop-n', 86)):
        im = sheet([Image.fromarray(d[k]) for d in done], (N, N), COLS)
        im.save(os.path.join(OUT, name + '.webp'), quality=q, method=6)
        im.resize((im.width // 2, im.height // 2), Image.BOX).save(os.path.join(OUT, name + '-s.webp'), quality=q, method=6)
    rooms = [f(k) for f in (back, front) for k in ROOMS]
    im = sheet(rooms, rooms[0].size, 4)
    im.save(os.path.join(OUT, 'shop-in.webp'), quality=84, method=6)
    im.resize((im.width // 2, im.height // 2), Image.BOX).save(os.path.join(OUT, 'shop-in-s.webp'), quality=84, method=6)
    print('layers', len(LAYERS), 'rooms', len(ROOMS))


if __name__ == '__main__':
    main()
