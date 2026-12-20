# Avanti West Coast's Class 390 Pendolino, built in headless Blender (bpy) from the unit's spec (src/sim/units.ts,
# written by tools/models/build.mjs), exported as glTF for gltfpack: the train the default journey offers first
# (Stockport to Manchester Piccadilly). A build tool only: nothing of Blender ships.
#
#   python tools/models/class-390.py --spec build/models/class-390.spec.json --out build/models/class-390.raw.glb
#                                   [--render <dir>]   also renders the unit (three-quarter front, side, cab end)
#
# The same parts and names as tools/models/class-323.py (src/render/traffic/unit-model.ts finds them by name), built
# from the shared kit (tools/models/kit.py: the seat, table, bogies, pantograph, underframe cases, renders). What is the
# Pendolino's own: the tilting body's section, the sides leaning in hard above the waist so it clears the gauge when it
# tilts, and a low, narrow roof; small windows with rounded corners; a single plug door at each end of the car in a
# vestibule behind a glazed partition; skirts between the bogies; and the long pointed nose, the windscreen high on it
# and the yellow below, the lamp clusters low on its flanks and the coupler under a cover at its tip.
#
# The spec's numbers are the sim's (car length, width, floor, doors, windows, seat rows), so the model and the sim
# agree. The real driving car is a metre longer than the others and its cab sits behind the end door, where the spec
# has one car length and the door at the same place in every car: the model's nose runs on beyond the driving car's
# end (NOSE_OUT) to keep the door where the sim opens it.
import argparse, json, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import kit
from kit import Part, spans, SURROUND

NOTE = ('Alstom Class 390 Pendolino in Avanti West Coast livery, from the spec\'s measurements and public photographs '
        '(reference only). From memory: the nose\'s profile and plan, the windscreen\'s shape, the lamp clusters, the '
        'coupler cover, the body\'s lean, the window corners, the skirts, the roof fairings, the vestibule partition and the bogies.')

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
# ---- the Pendolino's own: the section ----
# the sides upright to the WAIST, then leaning in by LEAN at the cantrail (the tilting body's profile), the roof low and
# flat over it to CROWN (3.56 m above the rail); inside, the ceiling at CEIL_IN above the floor
WAIST, CANT, CROWN, LEAN, SHOULDER = FL + 0.42, 3.27, 3.56, 0.27, 3.4
CANT_IN = FL + 1.98
LOWER_TOP, BAND_TOP = FL + 0.3, FL + 0.36   # a dark lower body; a thin teal line at the waist
SALOON = abs(S['doors'][0]) - DOORW / 2 - 0.35   # the partition between the saloon and the vestibule at each end
# ---- the nose: its centre line, x ahead of the body's end and y up at each height of the section (from the foot of
# the section up), drawn in plan to a point (PLAN the power: lower is sharper)
NOSE_OUT = 0.35         # how far the body runs past the driving car's door before the nose starts (the cab's length)
CENTRE = [(0.0, 0.5, 3.05), (0.12, 0.78, 3.45), (0.3, 1.25, 3.4), (0.45, 1.8, 2.95), (0.55, 2.2, 2.45),
          (0.8, 3.02, 1.05), (0.9, 3.32, 0.45), (1.0, 3.56, 0.0)]   # (height fraction, y, x)
PLAN = 1.45
SCR0, SCR1 = 0.53, 0.86   # the windscreen between these fractions of the section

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
    """A Pendolino window: its corners rounded (the surround's corners cut), the pane set in, its reveal and ledge."""
    r, e = 0.14, 0.06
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
        # on a frame that holds it upright as the body tilts under it
        shell.box(-1.4, 1.4, top - 0.04, top + 0.03, -0.8, 0.8, 'roof-gear')
        kit.pantograph(shell, 0.0, top - 0.06, reach=1.45, head=0.8)
    # the underframe: the solebar, the cases behind the skirts, the bogies (17 m apart)
    shell.box(xa + 0.2, xb - 0.2 if not cab else L / 2 - 0.4, BOTTOM - 0.12, BOTTOM, -HW + 0.25, HW - 0.25, 'underframe')
    kit.cases(shell, BOTTOM - 0.12, 0.8, HW, [(-6.2, -3.4, 0.4), (-3.0, 0.6, 0.45), (1.0, 3.0, 0.35), (3.4, 6.2, 0.42)])
    for e in (-1, 1): kit.bogie(shell, e * 8.5, wheel=0.44, base=2.7)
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
            # the cab's back wall: its door, the door's window at eye height (Walk the train: the view out through the
            # cab from the window), dark on the cab's side as the cab is, and the cab's floor to the nose
            for z0, z1 in ((-IW, -0.5), (0.5, IW)): inside.box(v1, v1 + 0.01, FL, top_, z0, z1, 'cab-inside')
            inside.box(v1, v1 + 0.01, FL + 1.8, top_, -0.5, 0.5, 'cab-inside'); inside.box(v1, v1 + 0.01, FL, FL + 0.9, -0.5, 0.5, 'cab-inside')
            inside.box(v1, xb, FL - 0.02, FL + 0.01, -IW, IW, 'cab-inside')
            # (its door's foot is the part cab-door, by which the page finds the door; the sim stands in front of it)
            door = Part(); door.box(v0 - 0.01, v1 - 0.01, FL, FL + 0.9, -0.5, 0.5, 'cabin-trim'); kit.META['cabWall'] = round(L / 2 - v0, 3)
        across(inside, v0, v1, FL, top_, -IW, -0.5, 'cabin-wall'); across(inside, v0, v1, FL, top_, 0.5, IW, 'cabin-wall'); inside.box(v0, v1, FL + 2.0, top_, -0.5, 0.5, 'cabin-wall')
        inside.box(v0, v1, FL, FL + 2.0, -0.5, -0.45, 'cabin-rubber'); inside.box(v0, v1, FL, FL + 2.0, 0.45, 0.5, 'cabin-rubber')
        glass.box(v0, v1, FL + 0.9, FL + 1.8, -0.45, 0.45, 'glass'); inside.box(v0, v1, FL, FL + 0.9, -0.45, 0.45, 'cabin-trim')
    screen = Part()
    if cab: nose(shell, lights, head, tail, xb, screen, glass, inside)
    parts = dict(shell=shell, inside=inside, glass=glass, lights=lights)
    if cab: parts['door'] = door
    if cab: parts.update(head=head, tail=tail, screen=screen)
    return [p.build(f'{prefix}-{n}') for n, p in parts.items()]

def centre(hf):
    """The nose's centre line at a height fraction of the section: (y, x ahead of the body's end)."""
    for (f0, y0, x0), (f1, y1, x1) in zip(CENTRE, CENTRE[1:]):
        if hf <= f1:
            t = (hf - f0) / (f1 - f0); t = t * t * (3 - 2 * t)
            return y0 + (y1 - y0) * t, x0 + (x1 - x0) * t
    return CENTRE[-1][1], CENTRE[-1][2]

def nose(shell, lights, head, tail, xb, screen, glass, inside):
    """The cab front: the section drawn forward and in to the nose's centre line, to a point in plan; the windscreen
    high on it in black, the yellow warning front below it, the body's colour over the top and along the flanks. The
    windscreen is its own part (`screen`, dark as seen from outside, hidden from inside the car by the game) over glass,
    and the nose is lined dark inside round it, so from the cab door's window the line is seen through it."""
    prof = body_profile(); tall = CROWN - BOTTOM; N = 40
    def plan(p): return max(0.0, 1 - p ** PLAN) ** (1 / PLAN)
    def at(z, y, p):
        hf = min(1, max(0, (y - BOTTOM) / tall)); cy, cx = centre(hf)
        q = p ** 1.25
        return (xb + cx * p, y + (cy - y) * q, z * plan(p))
    ps = [1 - (1 - i / N) ** 1.5 for i in range(N + 1)]
    rs = [[at(z, y, p) for z, y in prof] for p in ps]
    def colour(i, k):
        p = (ps[i] + ps[i + 1]) / 2; y = (prof[k][1] + prof[k + 1][1]) / 2; hf = (y - BOTTOM) / tall
        if SCR0 <= hf < SCR1 and p > 0.3: return SURROUND
        if hf < SCR0 and p > 0.42: return 'warning'
        if hf >= 0.86: return ROOF
        return LOWER if y < LOWER_TOP else BAND if y < BAND_TOP else BODY
    def pane(i, k):
        p = (ps[i] + ps[i + 1]) / 2; y = (prof[k][1] + prof[k + 1][1]) / 2; hf = (y - BOTTOM) / tall
        return SCR0 <= hf < SCR1 and p > 0.3
    mid = (BOTTOM + CROWN) / 2
    def ins(q): return (xb + (q[0] - xb) * 0.94, mid + (q[1] - mid) * 0.96, q[2] * 0.95)
    m = len(rs[0])
    for i in range(len(rs) - 1):
        for k in range(m - 1):
            q = [rs[i][k], rs[i + 1][k], rs[i + 1][k + 1], rs[i][k + 1]]
            if pane(i, k): screen.face(q, SURROUND); glass.face(q, 'glass')
            else: shell.face(q, colour(i, k)); inside.face([ins(v) for v in q][::-1], 'cab-inside')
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
        plate(shell, s * 0.42, s * 0.88, 1.3, 1.52, SURROUND, 0.006)
        for (z0, z1), part, name in (((0.48, 0.6), head, 'headlight'), ((0.63, 0.75), head, 'headlight'), ((0.78, 0.85), tail, 'tail')):
            plate(part, s * z0, s * z1, 1.35, 1.47, name, 0.012)
    # the headcode's light, small and high, under the windscreen
    plate(head, -0.06, 0.06, 2.05, 2.13, 'headlight', 0.01)
    # the windscreen's wiper parked along its foot, and the destination display behind its top
    plate(shell, -0.5, 0.5, 2.3, 2.33, 'bogie', 0.012)
    plate(lights, -0.38, 0.38, 2.86, 2.96, 'board-led', 0.006)
    # the coupler's cover at the tip, its seam across the top; the obstacle deflector under it
    plate(shell, -0.32, 0.32, 1.12, 1.15, SURROUND, 0.006)
    tip = xb + centre(0.0)[1]
    plough = [(tip - 0.3, 0.16, -0.75), (tip - 0.3, 0.16, 0.75), (tip - 0.45, 0.5, 0.85), (tip - 0.45, 0.5, -0.85)]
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
    'cab': ((front + 8, -1.4, 2.0), (front - 2, 0, 1.9), 45),
    'profile': ((front - 6, -14, 2.0), (front - 6, 0, 2.0), 50),
})
