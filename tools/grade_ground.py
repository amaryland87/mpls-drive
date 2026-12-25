"""The ground the game ships, finer than the survey grid and with the streets graded into it.

    python tools/grade_ground.py            # after bake_tiles.py; needs numpy, scipy and Pillow

bake_tiles.py's ground has a node every 10 m, about as wide as a street, so a street draped over it tips sideways and
kinks at every triangle. In life a street is graded: level across (but for its crown), and smooth along. This

1. takes USGS 3DEP's 1 m bare-earth model of the city, sampled every 5 m, on the map's own grid,
2. fits every street and freeway a smooth profile through it (least squares: near the survey, little curvature, the
   survey's outliers at the lips of trenches and river banks let go of), its streets meeting at one height at a corner
   and running on at one grade through it, and meeting the bridge decks they lead onto,
3. cuts that road bed, as wide as the street with its sidewalks, into the ground, easing back to the survey beyond it,

and writes city/ground.bin (int16 steps, gzipped) and index.json's gr. The hero buildings (tools/heroes) were modelled on
the 10 m ground, kept in tools/data/ground-10m.bin: their grounds keep its heights, away from the streets, and each one's
own height goes in index.json as heroY. The map's edge eases back to the 10 m ground's, which meets the wide map's.
"""
import glob, gzip, io, json, math, os, urllib.parse, urllib.request

import numpy as np
from PIL import Image
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import cg

HERE = os.path.dirname(os.path.abspath(__file__))
CITY = os.path.join(HERE, '..', 'city')
CACHE = os.path.join(HERE, 'osm-cache')
STEP, Q = 5, 0.02                    # metres between nodes; metres a unit of the file's heights
DS = 5.0                             # metres between a street's profile points
LAT0, LON0 = 44.966, -93.259
KINDS = ['pedestrian', 'living_street', 'residential', 'unclassified', 'tertiary_link', 'secondary_link', 'primary_link',
         'trunk_link', 'motorway_link', 'tertiary', 'secondary', 'primary', 'trunk', 'motorway', 'path']

index = json.load(open(os.path.join(CITY, 'index.json')))
X0, X1, Z0, Z1 = index['bounds']
E0 = index['gr']['e0']
NX, NZ = (X1 - X0) // STEP + 1, (Z1 - Z0) // STEP + 1


def survey():
    """3DEP's bare earth at the nodes, metres over e0."""
    path = os.path.join(CACHE, 'dem5.tif')
    if not os.path.exists(path):
        kx, kz, h = 111320 * math.cos(math.radians(LAT0)), 110574, STEP / 2
        box = [LON0 + (X0 - h) / kx, LAT0 - (Z1 + h) / kz, LON0 + (X1 + h) / kx, LAT0 - (Z0 - h) / kz]
        q = dict(bbox=','.join('%.9f' % b for b in box), bboxSR=4326, imageSR=4326, size=f'{NX},{NZ}', adjustAspectRatio='false',
                 format='tiff', pixelType='F32', interpolation='RSP_BilinearInterpolation', f='image')
        url = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?' + urllib.parse.urlencode(q)
        os.makedirs(CACHE, exist_ok=True)
        open(path, 'wb').write(urllib.request.urlopen(url, timeout=300).read())
    return np.array(Image.open(path)).astype(np.float64) - E0


def coarse():
    """The 10 m ground, at the nodes (bilinear)."""
    d = np.frombuffer(gzip.open(os.path.join(HERE, 'data', 'ground-10m.bin')).read(), '<i2').reshape((Z1 - Z0) // 10 + 1, (X1 - X0) // 10 + 1)
    c = d.astype(np.int64).cumsum(1) / 100
    out = np.zeros((NZ, NX))
    out[::2, ::2] = c
    out[1::2, ::2] = (c[:-1] + c[1:]) / 2
    out[:, 1::2] = (out[:, :-1:2] + out[:, 2::2]) / 2
    return out


def sample(H, x, z):
    fx = np.clip((np.asarray(x) - X0) / STEP, 0, NX - 1.001); fz = np.clip((np.asarray(z) - Z0) / STEP, 0, NZ - 1.001)
    i, j = fx.astype(int), fz.astype(int)
    u, v = fx - i, fz - j
    return (H[j, i] * (1 - u) + H[j, i + 1] * u) * (1 - v) + (H[j + 1, i] * (1 - u) + H[j + 1, i + 1] * u) * v


dem, old = survey(), coarse()
xs, zs = X0 + np.arange(NX) * STEP, Z0 + np.arange(NZ) * STEP
smooth = lambda t: np.clip(t, 0, 1) ** 2 * (3 - 2 * np.clip(t, 0, 1))
edge = np.minimum(np.minimum(xs - X0, X1 - xs)[None, :], np.minimum(zs - Z0, Z1 - zs)[:, None])
raw = old + (dem - old) * smooth((edge - 60) / 400)

# ------------------------------------------------------------- the heroes' grounds
heroes = []
for f in glob.glob(os.path.join(CITY, 't', '*.json')):
    for h in json.load(open(f)).get('hx') or []:
        r = max([math.hypot(p[0] - h['x'], p[1] - h['z']) for ring in h['rings'] for p in ring] + [12]) + 6
        r = min(r, 90)
        heroes.append((h['x'], h['z'], r))
        i0, i1, j0, j1 = (int(v) for v in ((h['x'] - r - 30 - X0) // STEP, (h['x'] + r + 30 - X0) // STEP + 2, (h['z'] - r - 30 - Z0) // STEP, (h['z'] + r + 30 - Z0) // STEP + 2))
        i0, j0 = max(i0, 0), max(j0, 0)
        d = np.hypot(xs[i0:i1][None, :] - h['x'], zs[j0:j1][:, None] - h['z'])
        raw[j0:j1, i0:i1] += (old[j0:j1, i0:i1] - raw[j0:j1, i0:i1]) * smooth(1 - (d - r) / 25)
hero_y = {f"{x},{z}": round(float(sample(old, x, z)), 2) for x, z, _ in heroes}

# ------------------------------------------------------------- the streets' profile points
node_at, px, pz, phw, pwalk, kindw = {}, [], [], [], [], []
def new(x, z, hw, walk, fast):
    px.append(x); pz.append(z); phw.append(hw); pwalk.append(walk); kindw.append(fast)
    return len(px) - 1
streets, legs = [], {}
for f in sorted(glob.glob(os.path.join(CITY, 't', '*.json'))):
    for r in json.load(open(f)).get('rd') or []:
        kind = KINDS[r[0]]
        n = r[6]
        if kind == 'path' or n < 2:
            continue
        pts = np.array(r[7:7 + n * 2], float).reshape(-1, 2) / 10
        cum = np.concatenate([[0], np.hypot(*np.diff(pts, axis=0).T).cumsum()])
        L = cum[-1]
        if L < 0.5:
            continue
        fast = kind.startswith(('motorway', 'trunk'))
        hw, walk = r[1] / 20, 1.0 if fast else 4.2
        m = max(1, round(L / DS))
        s = np.linspace(0, L, m + 1)
        X, Z = np.interp(s, cum, pts[:, 0]), np.interp(s, cum, pts[:, 1])
        ids = []
        for k in range(m + 1):
            if k in (0, m):
                key = (r[7], r[8]) if k == 0 else (r[5 + n * 2], r[6 + n * 2])
                if key not in node_at:
                    node_at[key] = new(X[k], Z[k], hw, walk, fast)
                i = node_at[key]
                phw[i] = max(phw[i], hw)
                ids.append(i)
            else:
                ids.append(new(X[k], Z[k], hw, walk, fast))
        streets.append((ids, L / m, hw, walk, fast))
        if m >= 1:
            for a, b in ((ids[0], ids[1]), (ids[-1], ids[-2])):
                legs.setdefault(a, []).append((b, L / m, fast))
px, pz, phw, kindw = map(np.array, (px, pz, phw, kindw))
N = len(px)
print('streets', len(streets), 'profile points', N)

# What the survey has at each point: the middle one of five across the street, so a bank along one side doesn't count
nx, nz, cnt = np.zeros(N), np.zeros(N), np.zeros(N)
for ids, *_ in streets:
    I = np.array(ids)
    tx, tz = np.gradient(px[I]), np.gradient(pz[I])
    l = np.hypot(tx, tz) + 1e-9
    nx[I] = -tz / l; nz[I] = tx / l
want = np.median([sample(raw, px + nx * phw * o, pz + nz * phw * o) for o in (-0.7, -0.35, 0, 0.35, 0.7)], axis=0)
hold = np.ones(N)

# The bridges' ends: a street leads onto the deck at the deck's height
br = np.array(index['br'], float).reshape(-1, 8)
br = br[br[:, 4] >= 8]
ends = {}
for a in br:
    for x, z, h in ((a[0], a[1], a[5] / 10), (a[2], a[3], a[6] / 10)):
        ends.setdefault((x, z), []).append(h)
cells = {}
for i in node_at.values():
    cells.setdefault((int(px[i] // 16), int(pz[i] // 16)), []).append(i)
met, lip = 0, set()
for (x, z), hs in ends.items():
    if len(hs) != 1:
        continue
    near = [i for di in (-1, 0, 1) for dj in (-1, 0, 1) for i in cells.get((int(x // 16) + di, int(z // 16) + dj), []) if math.hypot(px[i] - x, pz[i] - z) < 5]
    for i in near:
        # (the survey falls away at the lip of a trench: right at the deck's end it's the deck that says how high)
        if abs(want[i] - hs[0]) < (9 if math.hypot(px[i] - x, pz[i] - z) < 3.2 and len(legs.get(i, [])) <= 2 else 3.5):
            lip.add(i)
            want[i] = hs[0]; hold[i] = 40; met += 1
print('street ends on bridges', met)

# Curvature: along each street, and through each corner between the two streets that run straightest on
I, J, V, rows = [], [], [], 0
def curve(a, b, c, w):
    global rows
    I.extend((rows, rows, rows)); J.extend((a, b, c)); V.extend((w, -2 * w, w)); rows += 1
stiff = lambda ds, fast: ((28 if fast else 13) / DS) ** 2 * min(1.6, DS / max(ds, 2.5))
for ids, ds, hw, walk, fast in streets:
    for k in range(1, len(ids) - 1):
        curve(ids[k - 1], ids[k], ids[k + 1], stiff(ds, fast))
for i, ls in legs.items():
    pair = []
    for a in range(len(ls)):
        for b in range(a + 1, len(ls)):
            p, q = ls[a][0], ls[b][0]
            ax, az, bx, bz = px[p] - px[i], pz[p] - pz[i], px[q] - px[i], pz[q] - pz[i]
            pair.append(((ax * bx + az * bz) / (math.hypot(ax, az) * math.hypot(bx, bz) + 1e-9), a, b))
    used = set()
    for c, a, b in sorted(pair):
        if c > -0.6 or a in used or b in used:
            continue
        used |= {a, b}
        curve(ls[a][0], i, ls[b][0], stiff((ls[a][1] + ls[b][1]) / 2, ls[a][2]) * 0.8)
D = coo_matrix((V, (I, J)), shape=(rows, N)).tocsr()
K = D.T @ D
h, w = want.copy(), hold.copy()
for it in range(6):
    A = K + diags(w)
    h, info = cg(A, w * want, x0=h, rtol=1e-7, maxiter=4000, M=diags(1 / A.diagonal()))
    res = np.abs(h - want)
    w = np.where(hold > 1, hold, hold / (1 + (res / 0.35) ** 2))
print('profile vs survey: median %.3f m, 99%% %.2f m, max %.1f m' % (np.median(res), np.percentile(res, 99), res.max()))

# ------------------------------------------------------------- cutting it in
FLAT, EASE = 4.0, 13.0              # level this far past the sidewalk, back to the survey over this
num, den, reach = np.zeros((NZ, NX)), np.zeros((NZ, NX)), np.zeros((NZ, NX))
for ids, ds, hw, walk, fast in streets:
    flat = hw + walk + FLAT
    ease = 9.0 if fast else EASE
    far = flat + ease
    # every node takes the nearest point of the street: a segment at a time, the best kept per street
    X, Z, Y = px[ids], pz[ids], h[ids]
    i0, i1 = max(0, int((X.min() - far - X0) // STEP)), min(NX, int((X.max() + far - X0) // STEP) + 2)
    j0, j1 = max(0, int((Z.min() - far - Z0) // STEP)), min(NZ, int((Z.max() + far - Z0) // STEP) + 2)
    if i1 <= i0 or j1 <= j0:
        continue
    gx, gz = np.meshgrid(xs[i0:i1], zs[j0:j1])
    best, by = np.full(gx.shape, 1e9), np.zeros(gx.shape)
    for k in range(len(ids) - 1):
        a0, a1 = max(0, int((min(X[k], X[k + 1]) - far - xs[i0]) // STEP)), int((max(X[k], X[k + 1]) + far - xs[i0]) // STEP) + 2
        b0, b1 = max(0, int((min(Z[k], Z[k + 1]) - far - zs[j0]) // STEP)), int((max(Z[k], Z[k + 1]) + far - zs[j0]) // STEP) + 2
        qx, qz = gx[b0:b1, a0:a1], gz[b0:b1, a0:a1]
        dx, dz = X[k + 1] - X[k], Z[k + 1] - Z[k]
        t = ((qx - X[k]) * dx + (qz - Z[k]) * dz) / (dx * dx + dz * dz + 1e-9)
        # (past its end at a corner the grade runs on a little, for the corner's far side; at a bridge it stops at the lip:
        # the ground past that is the trench's or the river bank's)
        first, last = k == 0, k == len(ids) - 2
        tc = np.clip(t, 0 if not first or ids[0] in lip else -0.2, 1 if not last or ids[-1] in lip else 1.2)
        lx, lz = qx - X[k] - dx * np.clip(t, 0, 1), qz - Z[k] - dz * np.clip(t, 0, 1)
        d = np.hypot(lx, lz)
        past = np.where(t < 0, -t if first and ids[0] in lip else 0, np.where(t > 1, t - 1 if last and ids[-1] in lip else 0, 0)) * math.hypot(dx, dz)
        d = np.where(past > 0, np.maximum(d, hw + past * 3), d)
        y = Y[k] + (Y[k + 1] - Y[k]) * tc
        m = d < best[b0:b1, a0:a1]
        best[b0:b1, a0:a1][m] = d[m]; by[b0:b1, a0:a1][m] = y[m]
    off = np.maximum(best - hw, 0)
    m = best < far
    wgt = np.where(m, 1 / (off + 0.6) ** 3, 0)
    num[j0:j1, i0:i1] += wgt * by; den[j0:j1, i0:i1] += wgt
    reach[j0:j1, i0:i1] = np.maximum(reach[j0:j1, i0:i1], np.where(m, smooth((far - best) / ease), 0))
out = np.where(den > 0, raw + (num / np.maximum(den, 1e-12) - raw) * reach, raw)
print('ground moved: %.1f%% of nodes by over 0.25 m, most %.1f m' % ((np.abs(out - raw) > 0.25).mean() * 100, np.abs(out - raw).max()))

q = np.round(out / Q).astype(np.int64)
d = np.diff(q, axis=1, prepend=0)
assert np.abs(d).max() < 32768
buf = io.BytesIO()
with gzip.GzipFile(fileobj=buf, mode='wb', compresslevel=9, mtime=0) as f:
    f.write(d.astype('<i2').tobytes())
open(os.path.join(CITY, 'ground.bin'), 'wb').write(buf.getvalue())
index['gr'] = {'step': STEP, 'nx': NX, 'nz': NZ, 'e0': E0, 'q': Q}
index['heroY'] = hero_y
json.dump(index, open(os.path.join(CITY, 'index.json'), 'w'), separators=(',', ':'), ensure_ascii=False)
print('ground.bin %.2f MB, heroes %d' % (len(buf.getvalue()) / 1e6, len(hero_y)))
