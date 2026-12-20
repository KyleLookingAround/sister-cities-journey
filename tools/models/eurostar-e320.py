# Eurostar's Class 374 e320 (Siemens Velaro), built in headless Blender (bpy) from the unit's spec (src/sim/units.ts,
# written by tools/models/build.mjs), exported as glTF for gltfpack: the train from London St Pancras to Paris. A build
# tool only: nothing of Blender ships.
#
#   python tools/models/eurostar-e320.py --spec build/models/eurostar-e320.spec.json --out build/models/eurostar-e320.raw.glb
#                                       [--render <dir>]   also renders the unit (three-quarter front, side, cab end)
#
# The same parts and names as tools/models/class-323.py and class-390.py (src/render/traffic/unit-model.ts finds them by
# name), built from the shared kit (tools/models/kit.py), and the 390's window, door, partition and nose-building as they
# are, since both are long single-deck cars with a plug door at each end. What is the e320's own: the Velaro's tall, wide
# section, its sides almost upright and its roof full and rounded; the long low nose, rising in one sweep from the
# coupler cover to a wide wrapped windscreen; the livery's dark lower body with the yellow line on it, carried up the
# nose; long windows; bogies 17.4 m apart, and the pantographs on the transformer cars, two to each eight-car half.
#
# As with the 390, the spec has one car length and the door at the same place in every car, where the real driving car
# is longer and its cab behind the door: the nose runs on past the driving car's end (NOSE_OUT).
import argparse, json, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import kit
from kit import Part, spans, SURROUND

NOTE = ('Siemens Class 374 e320 (Velaro) in Eurostar livery, from the spec\'s measurements and public photographs '
        '(reference only). From memory: the nose\'s profile and plan, the windscreen\'s shape, the lamp clusters, the '
        'coupler cover, the livery\'s lines on the nose, the section, the window corners, the skirts, the roof fairings, '
        'the vestibule partition, the bogies and which cars carry the pantographs.')

ap = argparse.ArgumentParser()
ap.add_argument('--spec', required=True); ap.add_argument('--out', required=True); ap.add_argument('--render')
ap.add_argument('--samples', type=int, default=48)
A = ap.parse_args()
S = json.load(open(A.spec))
LIV = S['livery']
BODY, LOWER, BAND, DOOR, ROOF = LIV['body'], LIV['lower'], LIV['band'], LIV['door'], LIV['roof']
kit.gloss(BODY, LOWER, BAND, DOOR, r=0.28)

# ---- the spec's numbers ----
L, GAP, HW, IW, FL = S['car'], S['gap'], S['halfW'], S['inW'], S['floor']
G = GAP / 2
ENT, DOORW, DOORH, LEAVES = S['entry'], S['doorW'], S['doorH'], S['leaves']
BOTTOM = S['bottom']
SILL, HEAD = FL + S['sill'], FL + S['head']
DOORS = [(d - DOORW / 2, d + DOORW / 2) for d in S['doors']]
# ---- the e320's own: the section ----
# the sides upright to the WAIST, then in a little (LEAN) to the cantrail, the roof full and rounded over it to CROWN
# (3.86 m above the rail); inside, the ceiling at CANT_IN above the floor
WAIST, CANT, CROWN, LEAN, SHOULDER = FL + 0.55, 3.45, 3.86, 0.1, 2.4
CANT_IN = FL + 2.05
LOWER_TOP, BAND_TOP = FL + 0.34, FL + 0.4   # the dark lower body; the yellow line along its top
SALOON = abs(S['doors'][0]) - DOORW / 2 - 0.35   # the partition between the saloon and the vestibule at each end
# ---- the nose: its centre line, x ahead of the body's end and y up at each height of the section (from the foot of
# the section up), drawn in plan to a point (PLAN the power: lower is sharper)
NOSE_OUT = 0.6          # how far the body runs past the driving car's door before the nose starts (the cab's length)
CENTRE = [(0.0, 0.45, 4.4), (0.1, 0.72, 4.8), (0.22, 1.05, 4.7), (0.35, 1.5, 4.1), (0.5, 2.05, 3.1),
          (0.62, 2.5, 2.2), (0.8, 3.15, 1.05), (0.92, 3.6, 0.35), (1.0, 3.86, 0.0)]   # (height fraction, y, x)
PLAN = 1.75
SCR0, SCR1 = 0.55, 0.85   # the windscreen between these fractions of the section

def side(y):
    sk = 0.3
    if y < BOTTOM + sk:
        t = max(0.0, (y - BOTTOM) / sk); return HW - 0.12 * (1 - t) ** 2
    if y <= WAIST: return HW
    return HW - LEAN * min(1.0, (y - WAIST) / (CANT - WAIST)) ** 1.35
def lin(y): return min(IW, side(y) - 0.08)
def knots(y0, y1):
    ks = [BOTTOM, BOTTOM + 0.04, BOTTOM + 0.1, BOTTOM + 0.18, BOTTOM + 0.3, WAIST] + [WAIST + (CANT - WAIST) * k / 7 for k in range(1, 8)]
    return [y0] + [k for k in ks if y0 + 1e-4 < k < y1 - 1e-4] + [y1]
kit.use(side, knots)
def roof_ring(w, y0, rise, n=18): return kit.roof_ring(w, y0, rise, SHOULDER, n)
def body_profile():
    right = [(side(y), y) for y in knots(BOTTOM, CANT)]
    roof = roof_ring(side(CANT), CANT, CROWN - CANT)[1:-1]
    return right + roof + [(-z, y) for z, y in reversed(right)]

def windows(xa, xb):
    ws = [(max(xa + 0.3, w['c'] - w['w'] / 2), min(xb - 0.3, w['c'] + w['w'] / 2)) for w in S['windows']]
    return [w for w in ws if w[1] - w[0] > 0.8]

def window(shell, glass, inside, a, b, s):
    """An e320 window: its corners rounded (the surround's corners cut), the pane set in, its reveal and ledge."""
    r, e = 0.12, 0.06
    for (p, q, y0, y1) in ((a + r, b - r, SILL - e, SILL), (a + r, b - r, HEAD, HEAD + e), (a - e, a, SILL + r, HEAD - r), (b, b + e, SILL + r, HEAD - r)):
        shell.skin(p, q, y0, y1, s, SURROUND, zf=lambda y: side(y) + 0.004)
    # the corners: the surround's outer edge a quarter-round, filled in to the opening's square corner
    for cx, cy, dx, dy in ((a, SILL, 1, 1), (b, SILL, -1, 1), (a, HEAD, 1, -1), (b, HEAD, -1, -1)):
        ox, oy = cx + dx * r, cy + dy * r
        pts = [(ox - dx * (r + e) * math.cos(t), oy - dy * (r + e) * math.sin(t)) for t in (0, math.pi / 8, math.pi / 4, 3 * math.pi / 8, math.pi / 2)]
        fan = [(cx, cy)] + pts
        for i in range(1, len(fan) - 1):
            tri = [(fan[0][0], fan[0][1], s * (side(fan[0][1]) + 0.004)), (fan[i][0], fan[i][1], s * (side(fan[i][1]) + 0.004)), (fan[i + 1][0], fan[i + 1][1], s * (side(fan[i + 1][1]) + 0.004))]
            if (dx * dy * s) > 0: tri = tri[::-1]
            shell.face(tri, SURROUND)
    for x, sg in ((a, 1), (b, -1)):
        pts = [(x, SILL, s * side(SILL)), (x, HEAD, s * side(HEAD)), (x, HEAD, s * (side(HEAD) - 0.05)), (x, SILL, s * (side(SILL) - 0.05))]
        shell.face(pts if s * sg > 0 else pts[::-1], SURROUND)
    for y in (SILL, HEAD):
        pts = [(a, y, s * side(y)), (b, y, s * side(y)), (b, y, s * (side(y) - 0.05)), (a, y, s * (side(y) - 0.05))]
        shell.face(pts if (y == HEAD) == (s > 0) else pts[::-1], SURROUND)
    glass.skin(a, b, SILL, HEAD, s, 'glass', zf=lambda y: side(y) - 0.05)
    zl = lin(HEAD)
    inside.box(a, b, SILL - 0.04, SILL, *(sorted([s * (zl - 0.08), s * (side(SILL) - 0.05)])), 'cabin-trim')
    for x0, x1 in ((a - 0.03, a), (b, b + 0.03)):
        inside.box(x0, x1, SILL, HEAD, *(sorted([s * zl, s * (side(HEAD) - 0.05)])), 'cabin-trim')
    inside.box(a, b, HEAD, HEAD + 0.03, *(sorted([s * zl, s * (side(HEAD) - 0.05)])), 'cabin-trim')

def across(part, x0, x1, y0, y1, z0, z1, name):
    """A wall across the car from z0 to z1 (each clipped to the lining where the sides lean in), heights y0 to y1."""
    ys = knots(y0, y1)
    for p, q in zip(ys, ys[1:]):
        w = lin(q); a, b = max(z0, -w), min(z1, w)
        if b > a: part.box(x0, x1, p, q, a, b, name)

# ---- a car ----
def car(prefix, cab, pan):
    shell, inside, glass, lights, head, tail = Part(), Part(), Part(), Part(), Part(), Part()
    xa = -L / 2 + G
    xb = L / 2 - G + (NOSE_OUT if cab else 0.0)
    wins = windows(xa, L / 2 - G)
    ia, ib = -L / 2 + G + 0.12, L / 2 - G - 0.12
    for s in (-1, 1):
        cuts = [BOTTOM, LOWER_TOP, BAND_TOP, SILL, HEAD, CANT]
        names = [LOWER, BAND, BODY, BODY, BODY]
        for k in range(5):
            y0, y1 = cuts[k], cuts[k + 1]
            for a, b in spans(DOORS + (wins if k == 3 else []), xa, xb): shell.skin(a, b, y0, y1, s, names[k])
        for a, b in DOORS:
            shell.skin(a, b, ENT + DOORH, CANT, s, BODY)
            shell.skin(a, b, BOTTOM, ENT - 0.05, s, LOWER)
            z0 = side(ENT) - 0.12
            shell.box(a, b, ENT - 0.05, ENT, (z0 if s > 0 else -side(ENT)), (side(ENT) if s > 0 else -z0), 'cabin-step')
            for x in (a, b):
                zo, zi = side(ENT + 1.0), side(ENT + 1.0) - 0.09
                shell.face([(x, ENT, s * zo), (x, ENT + DOORH, s * side(ENT + DOORH)), (x, ENT + DOORH, s * (side(ENT + DOORH) - 0.09)), (x, ENT, s * zi)][::s], SURROUND)
            shell.face([(a, ENT + DOORH, s * side(ENT + DOORH)), (b, ENT + DOORH, s * side(ENT + DOORH)), (b, ENT + DOORH, s * (side(ENT + DOORH) - 0.09)), (a, ENT + DOORH, s * (side(ENT + DOORH) - 0.09))][::-s], SURROUND)
            # the door's open button, on the side towards the car's middle
            bx = a - 0.14 if a > 0 else b + 0.06
            shell.box(bx, bx + 0.08, ENT + 1.05, ENT + 1.15, *(sorted([s * (side(ENT + 1.1) - 0.01), s * (side(ENT + 1.1) + 0.012)])), 'warning')
        for a, b in wins: window(shell, glass, inside, a, b, s)
        # the skirt between the bogies, the dark lower body carried down over the equipment
        for x0, x1 in ((-L / 2 + 5.0, L / 2 - 5.0),):
            shell.skin(x0, x1, BOTTOM - 0.38, BOTTOM, s, LOWER, zf=lambda y: HW - 0.12)
        # inside: the lining with the same openings, a heater along the floor, the cantrail and the racks
        L_ = lambda a, b, y0, y1, nm='cabin-wall': inside.skin(a, b, y0, y1, s, nm, zf=lin)
        for a, b in spans(DOORS, ia, ib):
            L_(a, b, FL, SILL); inside.box(a, b, FL, FL + 0.18, *(sorted([s * (IW - 0.1), s * IW])), 'cabin-trim')
        for a, b in spans(DOORS + wins, ia, ib): L_(a, b, SILL, HEAD)
        for a, b in spans(DOORS, ia, ib): L_(a, b, HEAD, CANT_IN - 0.2)
        for a, b in DOORS: L_(a, b, FL + DOORH, CANT_IN - 0.2)
        rk = HEAD + 0.08; zr = lin(rk)
        for a, b in ((-SALOON + 0.3, SALOON - 0.3),):
            inside.box(a, b, rk, rk + 0.04, *(sorted([s * (zr - 0.4), s * zr])), 'cabin-rack')
            inside.box(a, b, rk - 0.06, rk + 0.04, *(sorted([s * (zr - 0.4), s * (zr - 0.37)])), 'cabin-trim')
            inside.box(a, b, rk + 0.04, CANT_IN - 0.2, *(sorted([s * (zr - 0.05), s * zr])), 'cabin-wall')
    # the roof: its ring carried along, and the low fairings over the air-conditioning at each end
    ring = roof_ring(side(CANT), CANT, CROWN - CANT)
    shell.rings([[(xa, y, z) for z, y in ring], [(xb, y, z) for z, y in ring]], lambda i, k: ROOF)
    top = CROWN - 0.015
    for x0, x1 in ((-L / 2 + 1.2, -L / 2 + 5.2), (L / 2 - 5.2, L / 2 - 1.2)) if not cab else ((-L / 2 + 1.2, -L / 2 + 5.2),):
        shell.box(x0, x1, top - 0.06, top + 0.1, -0.7, 0.7, 'roof-gear')
        shell.box(x0 + 0.15, x1 - 0.15, top + 0.1, top + 0.13, -0.6, 0.6, ROOF)
    if pan:
        # on its insulators in a shallow well, with the roof line's cable running back from it
        shell.box(-1.6, 1.6, top - 0.03, top + 0.02, -0.75, 0.75, 'roof-gear')
        kit.pantograph(shell, 0.0, top - 0.04, reach=1.5, head=0.8)
        shell.box(1.6, L / 2 - 1.4, top - 0.01, top + 0.04, 0.45, 0.52, 'roof-gear')
    # the underframe: the solebar, the cases behind the skirts, the bogies (17.4 m apart)
    shell.box(xa + 0.2, xb - 0.2 if not cab else L / 2 - 0.4, BOTTOM - 0.12, BOTTOM, -HW + 0.25, HW - 0.25, 'underframe')
    kit.cases(shell, BOTTOM - 0.12, 0.8, HW, [(-6.2, -3.4, 0.4), (-3.0, 0.6, 0.45), (1.0, 3.0, 0.35), (3.4, 6.2, 0.42)])
    for e in (-1, 1): kit.bogie(shell, e * 8.7, wheel=0.46, base=2.5)
    # a gangway end: the end wall, the bellows and coupler (both ends of the middle car, the inner end of a driving car)
    prof = body_profile()
    for e in ((-1,) if cab else (-1, 1)):
        ex = e * (L / 2 - G); cx = ex; cy = (BOTTOM + CROWN) / 2
        for k in range(len(prof) - 1):
            (z0, y0), (z1, y1) = prof[k], prof[k + 1]
            pts = [(cx, y0, z0), (cx, y1, z1), (cx, cy, 0)]
            shell.face(pts if e > 0 else pts[::-1], BODY)
        ox = e * (L / 2 + 0.02); g0, g1 = min(ex, ox), max(ex, ox)
        shell.box(g0, g1, ENT - 0.08, ENT + 2.05, -0.6, 0.6, 'gangway')
        for k in (1, 2):
            x = ex + e * G * k / 3; shell.box(x - 0.03, x + 0.03, ENT - 0.1, ENT + 2.08, -0.64, 0.64, 'gangway-fold')
        shell.box(g0, g1, ENT - 0.62, ENT - 0.42, -0.14, 0.14, 'underframe')
    # inside: the floor and its aisle, the ceiling with its light strips, the saloon's partitions and the end walls
    inside.box(ia, ib, FL - 0.05, FL, -IW, IW, 'cabin-floor')
    inside.box(-SALOON, SALOON, FL, FL + 0.004, S['aisleV'] - 0.25, S['aisleV'] + 0.25, 'cabin-aisle')
    for a, b in DOORS: inside.box(max(a - 0.4, ia), min(b + 0.4, ib), FL, FL + 0.006, -IW, IW, 'cabin-aisle')
    cw = lin(CANT_IN - 0.2) - 0.1
    cring = roof_ring(cw, CANT_IN - 0.2, 0.28, n=12)
    inside.rings([[(ib, y, z) for z, y in cring], [(ia, y, z) for z, y in cring]], lambda i, k: 'cabin-ceiling')
    ly = CANT_IN + 0.06
    for z in (-0.42, 0.42):
        lights.box(-SALOON + 0.4, SALOON - 0.4, ly - 0.012, ly + 0.012, z - 0.07, z + 0.07, 'cabin-light')
    for e in (-1, 1):
        # the saloon's partition at each end: a wall either side of a glazed sliding door
        x = e * SALOON; w0, w1 = x - 0.04, x + 0.04; top_ = CANT_IN + 0.15
        across(inside, w0, w1, FL, top_, -IW, -0.45, 'cabin-wall'); across(inside, w0, w1, FL, top_, 0.45, IW, 'cabin-wall')
        inside.box(w0, w1, FL + 2.0, top_, -0.45, 0.45, 'cabin-wall')
        inside.box(w0, w1, FL, FL + 2.0, -0.45, -0.4, 'cabin-trim'); inside.box(w0, w1, FL, FL + 2.0, 0.4, 0.45, 'cabin-trim')
        glass.box(w0 + 0.03, w1 - 0.03, FL + 0.05, FL + 1.98, -0.4, 0.4, 'glass')
        # the car's end wall, beyond the vestibule (the cab's back wall on a driving car's front)
        ex = ia if e < 0 else ib; v0, v1 = (ex - 0.06, ex) if e < 0 else (ex, ex + 0.06)
        if cab and e > 0:
            # the cab's back wall, its door's window looking into the cab (kit.cab_door)
            door = kit.cab_door(inside, glass, v0, FL, top_, lin(top_), L, wall=across); continue
        across(inside, v0, v1, FL, top_, -IW, -0.5, 'cabin-wall'); across(inside, v0, v1, FL, top_, 0.5, IW, 'cabin-wall'); inside.box(v0, v1, FL + 2.0, top_, -0.5, 0.5, 'cabin-wall')
        inside.box(v0, v1, FL, FL + 2.0, -0.5, -0.45, 'cabin-rubber'); inside.box(v0, v1, FL, FL + 2.0, 0.45, 0.5, 'cabin-rubber')
        glass.box(v0, v1, FL + 0.9, FL + 1.8, -0.45, 0.45, 'glass'); inside.box(v0, v1, FL, FL + 0.9, -0.45, 0.45, 'cabin-trim')
    if cab: nose(shell, lights, head, tail, xb)
    parts = dict(shell=shell, inside=inside, glass=glass, lights=lights)
    if cab: parts['door'] = door
    if cab: parts.update(head=head, tail=tail)
    return [p.build(f'{prefix}-{n}') for n, p in parts.items()]

def centre(hf):
    """The nose's centre line at a height fraction of the section: (y, x ahead of the body's end)."""
    for (f0, y0, x0), (f1, y1, x1) in zip(CENTRE, CENTRE[1:]):
        if hf <= f1:
            t = (hf - f0) / (f1 - f0); t = t * t * (3 - 2 * t)
            return y0 + (y1 - y0) * t, x0 + (x1 - x0) * t
    return CENTRE[-1][1], CENTRE[-1][2]

def nose(shell, lights, head, tail, xb):
    """The cab front: the section drawn forward and in to the nose's centre line, to a point in plan; the windscreen
    high on it in black, the yellow warning front below it, the body's colour over the top and along the flanks."""
    tall = CROWN - BOTTOM; N = 36
    hb0, bw0 = LOWER_TOP - BOTTOM, BAND_TOP - LOWER_TOP
    # the section at each step along the nose, its points placed on the livery's lines there so each colour's edge runs
    # smoothly along the rings: the dark lower body (rising up the nose to just under the windscreen), the yellow line
    # on it, the body's colour, the windscreen (black, where the face has turned forward) and the body's colour over it
    def bands(p):
        yb = BOTTOM + hb0 + (tall * (SCR0 - 0.1) - hb0) * min(1.0, p / 0.75) ** 1.6
        ys, ye = BOTTOM + tall * (SCR0 + 0.04 * (1 - p)), BOTTOM + tall * SCR1
        glass_ = SURROUND if p > 0.3 else BODY
        return [(BOTTOM, yb, 12, LOWER), (yb, yb + bw0 * (1 + 1.2 * p), 1, BAND), (yb + bw0 * (1 + 1.2 * p), ys, 5, BODY), (ys, ye, 8, glass_), (ye, CANT, 2, BODY)]
    def section(p):
        ys, cs = [], []
        for y0, y1, n, c in bands(p):
            ys += [y0 + (y1 - y0) * j / n for j in range(n)]; cs += [c] * n
        right = [(side(y), y) for y in ys + [CANT]]
        roof = roof_ring(side(CANT), CANT, CROWN - CANT)[1:-1]
        return right + roof + [(-z, y) for z, y in reversed(right)], cs + [ROOF] * (len(roof) + 1) + cs[::-1]
    def plan(p): return max(0.0, 1 - p ** PLAN) ** (1 / PLAN)
    def at(z, y, p):
        hf = min(1, max(0, (y - BOTTOM) / tall)); cy, cx = centre(hf)
        q = p ** 1.25
        return (xb + cx * p, y + (cy - y) * q, z * plan(p))
    ps = [1 - (1 - i / N) ** 1.5 for i in range(N + 1)]
    secs = [section(p) for p in ps]
    rs = [[at(z, y, p) for z, y in sec] for p, (sec, _) in zip(ps, secs)]
    prof = secs[0][0]
    def colour(i, k): return secs[i + 1][1][k]
    shell.rings(rs, colour)
    # where the face is at a point across and up: cast forward onto the nose
    verts = [(x, -z, y) for x, y, z in (pt for r in rs for pt in r)]
    m = len(prof); polys = [(i * m + k, (i + 1) * m + k, (i + 1) * m + k + 1, i * m + k + 1) for i in range(N) for k in range(m - 1)]
    bvh = BVHTree.FromPolygons(verts, polys)
    def on_front(z, y, out=0.0):
        hit, nrm, _, _ = bvh.ray_cast(Vector((xb + 10, -z, y)), Vector((-1, 0, 0)))
        if hit is None: return (xb, y, z)
        n = Vector((nrm.x, nrm.z, -nrm.y))
        if n.x < 0: n = -n
        return (hit.x + n.x * out, hit.z + n.y * out, -hit.y + n.z * out)
    def plate(part, z0, z1, y0, y1, name, out):
        nz, ny = max(1, round(abs(z1 - z0) / 0.1)), max(1, round(abs(y1 - y0) / 0.1))
        for i in range(nz):
            for j in range(ny):
                a, b = z0 + (z1 - z0) * i / nz, z0 + (z1 - z0) * (i + 1) / nz
                c, d = y0 + (y1 - y0) * j / ny, y0 + (y1 - y0) * (j + 1) / ny
                q = [on_front(a, c, out), on_front(b, c, out), on_front(b, d, out), on_front(a, d, out)]
                part.face(q[::-1] if (z1 - z0) * (y1 - y0) > 0 else q, name)
    # the lamp clusters, low on the nose's flanks: a black housing with the headlights and the tail light in it
    for s in (-1, 1):
        plate(shell, s * 0.5, s * 1.0, 1.25, 1.45, SURROUND, 0.006)
        for (z0, z1), part, name in (((0.55, 0.68), head, 'headlight'), ((0.71, 0.84), head, 'headlight'), ((0.87, 0.95), tail, 'tail')):
            plate(part, s * z0, s * z1, 1.29, 1.41, name, 0.012)
    # the headcode's light, small and high, under the windscreen
    plate(head, -0.06, 0.06, 2.2, 2.28, 'headlight', 0.01)
    # the windscreen's wiper parked along its foot, and the destination display behind its top
    plate(shell, -0.55, 0.55, 2.42, 2.45, 'bogie', 0.012)
    plate(lights, -0.4, 0.4, 3.05, 3.15, 'board-led', 0.006)
    # the coupler's cover at the tip, its seam across the top; the obstacle deflector under it
    plate(shell, -0.36, 0.36, 0.98, 1.01, SURROUND, 0.006)
    tip = xb + centre(0.0)[1]
    plough = [(tip - 0.35, 0.16, -0.8), (tip - 0.35, 0.16, 0.8), (tip - 0.5, 0.45, 0.9), (tip - 0.5, 0.45, -0.9)]
    shell.face(plough[::-1], 'bogie')


def door():
    """The plug door, one leaf, centred on its middle: a panel with a tall narrow window, bent to the body's lean (the
    right side's; the page turns it round for the left)."""
    w, h = DOORW / LEAVES, DOORH
    leaf, pane = Part(), Part()
    x0, x1, wy0, wy1, d = -w / 2, w / 2, 1.0, 1.75, 0.035
    leaf.box(x0, x1, 0, wy0, -d, d, DOOR); leaf.box(x0, x1, wy1, h, -d, d, DOOR)
    leaf.box(x0, x0 + 0.25, wy0, wy1, -d, d, DOOR); leaf.box(x1 - 0.25, x1, wy0, wy1, -d, d, DOOR)
    leaf.box(x0, x1, 0.02, 0.06, d, d + 0.01, 'warning')
    for y in (wy0, wy1 - 0.03): leaf.box(x0 + 0.25, x1 - 0.25, y, y + 0.03, -d - 0.005, d + 0.005, 'cabin-rubber')
    pane.box(x0 + 0.25, x1 - 0.25, wy0 + 0.03, wy1 - 0.03, -0.004, 0.004, 'glass')
    out = []
    for name, p in (('door-leaf', leaf), ('door-pane', pane)):
        p.v = [(x, by - (side(ENT + bz) - HW), bz) for x, by, bz in p.v]
        out.append(p.build(name, smooth=30))
    return out

# ---- build, export ----
kit.clear()
model = car('cab', True, False) + car('mid', False, False) + car('pan', False, True) + door() + [kit.table(), kit.seat(S, high=0.1)]
kit.export(model, A.out, NOTE)
if not A.render: sys.exit(0)

front = (S['cars'] - 1) / 2 * L + L / 2 + NOSE_OUT + CENTRE[1][2]
kit.render(S, model, A.render, A.samples, pans=S.get('pans', []), views={
    'three-quarter': ((front + 10, -10, 2.4), (front - 16, 0, 2.0), 40),
    'side': ((front - 30, -40, 2.4), (front - 30, 0, 2.0), 50),
    'pans': ((front - 60, -45, 9.0), (front - 45, 0, 3.0), 50),
    'cab': ((front + 8, -1.4, 2.0), (front - 2, 0, 1.9), 45),
    'profile': ((front - 6, -14, 2.0), (front - 6, 0, 2.0), 50),
})
