# Southern's Class 377 Electrostar, built in headless Blender (bpy) from the unit's spec (src/sim/units.ts, written by
# tools/models/build.mjs), exported as glTF for gltfpack: the train of London Victoria to Brighton. A build tool only:
# nothing of Blender ships.
#
#   python tools/models/class-377.py --spec build/models/class-377.spec.json --out build/models/class-377.raw.glb
#                                    [--render <dir>]   also renders the unit (three-quarter front, side, cab end)
#
# The Class 158's script (tools/models/class-158.py), the same parts and names (src/render/traffic/unit-model.ts finds
# them by name), with what is the 377's own: sliding doors a third of the way along (the 150's and 323's car: the cab
# inside the car's length), an aluminium body nearly upright under a rounded roof; the front raked back through wide
# windscreens wrapped round its corners, the gangway door between them, yellow below the glass; air-conditioning pods
# on the roof and no pantograph (Southern's run on the third rail), the shoe beams on the bogies; the traction gear
# under the floor. The colours are the operator's (the spec's livery).
import argparse, json, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Matrix, Vector
import kit
from kit import Part, spans, mat, SURROUND

NOTE = ('Bombardier Class 377 Electrostar in its operator\'s colours, from the spec\'s measurements and public '
        'photographs (reference only). From memory: the body\'s section, the cab front\'s profile, its wrapped windscreens '
        'and gangway door, the lamps, the coupler, the roof pods, the shoe beams, what is under the floor, and the bogies.')

ap = argparse.ArgumentParser()
ap.add_argument('--spec', required=True); ap.add_argument('--out', required=True); ap.add_argument('--render')
ap.add_argument('--samples', type=int, default=48)
A = ap.parse_args()
S = json.load(open(A.spec))
LIV = S['livery']
BODY, LOWER, BAND, DOOR, ROOF, SEAT, SEATHEAD = LIV['body'], LIV['lower'], LIV['band'], LIV['door'], LIV['roof'], LIV['seat'], LIV['seatHead']
kit.gloss(BODY, LOWER, BAND, DOOR)

# ---- the spec's numbers ----
L, GAP, HW, IW, FL = S['car'], S['gap'], S['halfW'], S['inW'], S['floor']
G = GAP / 2
ENT, DOORW, DOORH, LEAVES = S['entry'], S['doorW'], S['doorH'], S['leaves']
BOTTOM, CANT, RISE = S['bottom'], S['cant'], S['ceilRise']
SILL, HEAD, CANT_IN, CEIL = FL + S['sill'], FL + S['head'], FL + S['cantIn'], S['ceiling']
DOORS = [(d - DOORW / 2, d + DOORW / 2) for d in S['doors']]
CABLEN = S['cab']
# the cab front's shape: the face NOSE ahead of the body's straight sides, BLUNT how square its corners are in plan; the
# windscreen from SCR0 to SCR1 of the height, the face upright below it (its foot FOOT of NOSE further out), raked RAKE
# back through it and DOME more over the top; the black panel to PANEL, round the corners where the face is under WRAP
# of the body's width; DROP how far the roof comes down at the front
TUMBLE, SHOULDER = 0.07, 2.2
NOSE, BLUNT, FOOT, RAKE, DOME, DROP = 0.95, 2.6, 0.08, 0.5, 0.3, 0.06
SCR0, SCR1, PANEL, WRAP = 0.47, 0.8, 0.86, 0.93
WAIST = BOTTOM + 0.95
CROWN = CANT + 0.36
LOWER_TOP, BAND_TOP = FL + 0.24, FL + 0.29
# the gangway door in the cab front: half its width, and its window's foot and head as parts of the height
GDOOR, GWIN0, GWIN1 = 0.36, 0.55, 0.76

def side(y):
    sk = 0.34
    if y < BOTTOM + sk:
        t = max(0.0, (y - BOTTOM) / sk); return HW - 0.1 * (1 - t) ** 2
    if y <= WAIST: return HW
    return HW - TUMBLE * min(1.0, (y - WAIST) / (CANT - WAIST)) ** 1.6
def lin(y): return min(IW, side(y) - 0.07)

def knots(y0, y1):
    """Heights from y0 to y1 at which a side strip bends, so it follows the section."""
    ks = [BOTTOM, BOTTOM + 0.04, BOTTOM + 0.1, BOTTOM + 0.18, BOTTOM + 0.26, BOTTOM + 0.34, WAIST] + [WAIST + (CANT - WAIST) * k / 6 for k in range(1, 7)]
    return [y0] + [k for k in ks if y0 + 1e-4 < k < y1 - 1e-4] + [y1]

def roof_ring(w, y0, rise, n=20): return kit.roof_ring(w, y0, rise, SHOULDER, n)

def body_profile():
    right = [(side(y), y) for y in knots(BOTTOM, CANT)]
    roof = roof_ring(side(CANT), CANT, CROWN - CANT)[1:-1]
    return right + roof + [(-z, y) for z, y in reversed(right)]

kit.use(side, knots)

def windows(xa, xb):
    ws = [(max(xa + 0.3, w['c'] - w['w'] / 2), min(xb - 0.3, w['c'] + w['w'] / 2)) for w in S['windows']]
    return [w for w in ws if w[1] - w[0] > 0.8]

# ---- a car ----
def car(prefix, cab, pan):
    shell, inside, glass, lights, head, tail = Part(), Part(), Part(), Part(), Part(), Part()
    xa = -L / 2 + G
    xb = L / 2 - NOSE if cab else L / 2 - G
    wins = windows(xa, L / 2 - G)
    cab_wall = L / 2 - CABLEN
    ia, ib = -L / 2 + G + 0.12, (cab_wall if cab else L / 2 - G - 0.12)
    for s in (-1, 1):
        # outside, in bands: the livery's lower and band, the body, cut at the windows and doors
        cuts = [BOTTOM, LOWER_TOP, BAND_TOP, SILL, HEAD, CANT]
        names = [LOWER, BAND, BODY, BODY, BODY]
        for k in range(5):
            y0, y1 = cuts[k], cuts[k + 1]
            for a, b in spans(DOORS + (wins if k == 3 else []), xa, xb): shell.skin(a, b, y0, y1, s, names[k])
        # over and under each doorway; a step at the threshold
        for a, b in DOORS:
            shell.skin(a, b, ENT + DOORH, CANT, s, BODY)
            z0 = side(ENT) - 0.12
            shell.box(a, b, ENT - 0.05, ENT, (z0 if s > 0 else -side(ENT)), (side(ENT) if s > 0 else -z0), 'cabin-step')
            shell.skin(a, b, BOTTOM, ENT - 0.05, s, LOWER)
            # the doorway's reveal, dark, and the door seals
            for x in (a, b):
                zo, zi = side(ENT + 1.0), side(ENT + 1.0) - 0.09
                shell.face([(x, ENT, s * zo), (x, ENT + DOORH, s * side(ENT + DOORH)), (x, ENT + DOORH, s * (side(ENT + DOORH) - 0.09)), (x, ENT, s * zi)][::s], SURROUND)
            shell.face([(a, ENT + DOORH, s * side(ENT + DOORH)), (b, ENT + DOORH, s * side(ENT + DOORH)), (b, ENT + DOORH, s * (side(ENT + DOORH) - 0.09)), (a, ENT + DOORH, s * (side(ENT + DOORH) - 0.09))][::-s], SURROUND)
            # the door's open button and the yellow-edged handrail beside it
            shell.box(b + 0.06, b + 0.14, ENT + 1.05, ENT + 1.17, *(sorted([s * (side(ENT + 1.1) - 0.01), s * (side(ENT + 1.1) + 0.012)])), 'warning')
        # each window: flush glazing in a black surround, its reveal into the lining
        for a, b in wins:
            # the surround, a little proud of the skin all round
            for (p, q, y0, y1) in ((a - 0.07, b + 0.07, SILL - 0.07, SILL), (a - 0.07, b + 0.07, HEAD, HEAD + 0.07), (a - 0.07, a, SILL, HEAD), (b, b + 0.07, SILL, HEAD)):
                shell.skin(p, q, y0, y1, s, SURROUND, zf=lambda y: side(y) + 0.004)
            # the reveal: from the skin in to the pane
            for x, sg in ((a, 1), (b, -1)):
                pts = [(x, SILL, s * side(SILL)), (x, HEAD, s * side(HEAD)), (x, HEAD, s * (side(HEAD) - 0.05)), (x, SILL, s * (side(SILL) - 0.05))]
                shell.face(pts if s * sg > 0 else pts[::-1], SURROUND)
            for y in (SILL, HEAD):
                pts = [(a, y, s * side(y)), (b, y, s * side(y)), (b, y, s * (side(y) - 0.05)), (a, y, s * (side(y) - 0.05))]
                shell.face(pts if (y == HEAD) == (s > 0) else pts[::-1], SURROUND)
            glass.skin(a, b, SILL, HEAD, s, 'glass', zf=lambda y: side(y) - 0.05)
            glass.skin(a, b, SILL, HEAD, s, 'glass', zf=lambda y: side(y) - 0.058)
            # inside: the reveal through the lining, its ledge
            zl = lin(HEAD)
            inside.box(a, b, SILL - 0.03, SILL, *(sorted([s * (zl - 0.05), s * (side(SILL) - 0.05)])), 'cabin-trim')
            for x0, x1 in ((a - 0.03, a), (b, b + 0.03)):
                inside.box(x0, x1, SILL, HEAD, *(sorted([s * zl, s * (side(HEAD) - 0.05)])), 'cabin-trim')
            inside.box(a, b, HEAD, HEAD + 0.03, *(sorted([s * zl, s * (side(HEAD) - 0.05)])), 'cabin-trim')
        # the cantrail's rain strip
        shell.skin(xa, xb, CANT - 0.06, CANT - 0.03, s, 'train-roof', zf=lambda y: side(y) + 0.02)
        # inside: the lining, with the same openings; a heater duct along the floor
        L_ = lambda a, b, y0, y1, nm='cabin-wall': inside.skin(a, b, y0, y1, s, nm, zf=lin)
        for a, b in spans(DOORS, ia, ib):
            L_(a, b, FL, SILL)
            inside.box(a, b, FL, FL + 0.22, *(sorted([s * (IW - 0.1), s * IW])), 'cabin-trim')
        for a, b in spans(DOORS + wins, ia, ib): L_(a, b, SILL, HEAD)
        for a, b in spans(DOORS, ia, ib): L_(a, b, HEAD, CANT_IN - 0.25)
        for a, b in DOORS:
            L_(a, b, FL + DOORH, CANT_IN - 0.25)
            for x0, x1 in ((a - 0.06, a), (b, b + 0.06)): inside.box(x0, x1, FL, FL + DOORH, *(sorted([s * lin(FL + DOORH), s * (lin(FL + DOORH) + 0.03)])), 'cabin-rubber')
            # the glass draught screen beside each doorway, on a frame
            for x in (a - 0.12, b + 0.12):
                z0, z1 = sorted([s * (IW - 0.55), s * (IW - 0.02)])
                glass.box(x - 0.01, x + 0.01, FL + 0.35, FL + 1.85, z0, z1, 'glass')
                inside.box(x - 0.02, x + 0.02, FL + 0.3, FL + 0.35, z0, z1, 'cabin-trim'); inside.box(x - 0.02, x + 0.02, FL + 1.85, FL + 1.9, z0, z1, 'cabin-trim')
                inside.box(x - 0.02, x + 0.02, FL, FL + 2.0, *(sorted([s * (IW - 0.57), s * (IW - 0.53)])), 'cabin-pole')
        # the cantrail inside, curving to the ceiling; the luggage racks
        zc = lin(CANT_IN - 0.15)
        inside.box(ia, ib, CANT_IN - 0.25, CANT_IN - 0.05, *(sorted([s * (zc - 0.18), s * zc])), 'cabin-ceiling')
        rk = max(FL + 1.9, HEAD + 0.06); zr = lin(rk)
        for a, b in spans([(d0 - 0.1, d1 + 0.1) for d0, d1 in DOORS], ia + 0.4, ib - 0.4):
            inside.box(a, b, rk, rk + 0.03, *(sorted([s * (zr - 0.34), s * zr])), 'cabin-rack')
            inside.box(a, b, rk - 0.05, rk + 0.03, *(sorted([s * (zr - 0.34), s * (zr - 0.32)])), 'cabin-trim')
            x = a + 0.3
            while x < b - 0.2:
                inside.box(x - 0.02, x + 0.02, rk - 0.12, rk + 0.03, *(sorted([s * (zr - 0.34), s * zr])), 'cabin-trim'); x += 1.8
    # the roof: its ring carried along, the gutters, and its pods
    ring = roof_ring(side(CANT), CANT, CROWN - CANT)
    shell.rings([[(xa, y, z) for z, y in ring], [(xb, y, z) for z, y in ring]], lambda i, k: ROOF)
    top = CROWN - 0.02
    # the air-conditioning pods, one over each saloon half, with their grilles
    for x0, x1 in ((-6.2, -2.6), (2.6, 6.2)):
        shell.box(x0, x1, top - 0.05, top + 0.2, -0.72, 0.72, 'roof-gear')
        for k in range(int((x1 - x0) / 0.5)):
            x = x0 + 0.25 + k * 0.5; shell.box(x - 0.12, x + 0.12, top + 0.2, top + 0.22, -0.52, 0.52, 'pantograph')
    # the underframe: the solebar, the equipment cases between the bogies, the bogies
    shell.box(xa + 0.2, xb - 0.2, BOTTOM - 0.12, BOTTOM, -HW + 0.2, HW - 0.2, 'underframe')
    # the traction converter, the auxiliary supply and the battery boxes
    kit.cases(shell, BOTTOM - 0.12, 0.9, HW, [(-4.8, -2.0, 0.5), (-1.6, 0.8, 0.45), (1.2, 4.4, 0.5)])
    for e in (-1, 1):
        bx = e * (L / 2 - 3.0); kit.bogie(shell, bx, wheel=0.42, base=2.6, gauge=1.435, frame=1.0)
        # the third rail's shoe beam along the bogie's outer side, a shoe at each end
        for s in (-1, 1):
            shell.box(bx - 1.5, bx + 1.5, 0.28, 0.34, *(sorted([s * 0.95, s * 1.05])), 'underframe')
            for x in (bx - 1.45, bx + 1.45): shell.box(x - 0.12, x + 0.12, 0.16, 0.28, *(sorted([s * 0.98, s * 1.12])), 'bogie')
    # a gangway end: the end wall with its door, the bellows and coupler (both ends of the middle car, the inner end
    # of a driving car)
    prof = body_profile()
    for e in ((-1,) if cab else (-1, 1)):
        ex = e * (L / 2 - G); w0, w1 = (ex, ex + 0.05) if e < 0 else (ex - 0.05, ex)
        # the end wall, a fan from its middle, and its door's frame
        cx = w0 if e < 0 else w1; cy = (BOTTOM + CROWN) / 2
        for k in range(len(prof) - 1):
            (z0, y0), (z1, y1) = prof[k], prof[k + 1]
            pts = [(cx, y0, z0), (cx, y1, z1), (cx, cy, 0)]
            shell.face(pts if e > 0 else pts[::-1], BODY)
        ox = e * (L / 2 + 0.02); g0, g1 = min(ex, ox), max(ex, ox)
        shell.box(g0, g1, ENT - 0.08, ENT + 2.12, -0.62, 0.62, 'gangway')
        for k in (1, 2):
            x = ex + e * G * k / 3; shell.box(x - 0.03, x + 0.03, ENT - 0.1, ENT + 2.15, -0.66, 0.66, 'gangway-fold')
        shell.box(g0, g1, ENT - 0.62, ENT - 0.42, -0.14, 0.14, 'underframe')
    # inside: the floor with its aisle, yellow at the doorways; the ceiling and its light strips; the end walls
    inside.box(ia, ib, FL - 0.05, FL, -IW, IW, 'cabin-floor')
    inside.box(ia, ib, FL, FL + 0.004, S['aisleV'] - 0.22, S['aisleV'] + 0.22, 'cabin-aisle')
    for a, b in DOORS:
        inside.box(a, b, FL, FL + 0.006, -IW, IW, 'cabin-aisle')
        for s in (-1, 1): inside.box(a, b, FL, FL + 0.008, *(sorted([s * (IW - 0.08), s * IW])), 'warning')
    cw = lin(CANT_IN - 0.32) - 0.15
    cring = roof_ring(cw, CANT_IN - 0.32, RISE * (IW - 0.15) / HW, n=16)
    inside.rings([[(ib, y, z) for z, y in cring], [(ia, y, z) for z, y in cring]], lambda i, k: 'cabin-ceiling')
    ly = CANT + 0.035
    for z in (-0.5, 0.5):
        lights.box(ia + 0.5, ib - 0.5, ly - 0.015, ly + 0.015, z - 0.09, z + 0.09, 'cabin-light')
        inside.box(ia + 0.45, ib - 0.45, ly + 0.015, ly + 0.03, z - 0.12, z + 0.12, 'cabin-trim')
    for e in (-1, 1):
        ex = ia if e < 0 else ib; w0, w1 = (ex - 0.06, ex) if e < 0 else (ex, ex + 0.06)
        ze, wt = lin(CANT_IN), CANT_IN + 0.2
        if cab and e > 0:
            inside.box(w0, w1, FL, wt, -lin(wt), lin(wt), 'cabin-wall'); continue
        inside.box(w0, w1, FL, wt, -ze, -0.5, 'cabin-wall'); inside.box(w0, w1, FL, wt, 0.5, ze, 'cabin-wall'); inside.box(w0, w1, FL + 2.0, wt, -0.5, 0.5, 'cabin-wall')
        inside.box(w0, w1, FL, FL + 2.0, -0.5, -0.44, 'cabin-rubber'); inside.box(w0, w1, FL, FL + 2.0, 0.44, 0.5, 'cabin-rubber')
        inside.box(w0, w1, FL, FL + 1.1, -0.44, 0.44, 'cabin-trim'); inside.box(w0, w1, FL + 1.75, FL + 2.0, -0.44, 0.44, 'cabin-trim')
        glass.box(w0, w1, FL + 1.1, FL + 1.75, -0.44, 0.44, 'glass')
    # the vestibules' poles
    for a, b in DOORS:
        for x in (a - 0.18, b + 0.18):
            for z in (-IW + 0.32, IW - 0.32): inside.box(x - 0.02, x + 0.02, ENT, CANT - 0.05, z - 0.02, z + 0.02, 'cabin-pole')
    if cab: nose(shell, inside, lights, head, tail, xb, cab_wall)
    parts = dict(shell=shell, inside=inside, glass=glass, lights=lights)
    if cab: parts.update(head=head, tail=tail)
    return [p.build(f'{prefix}-{n}') for n, p in parts.items()]

def nose(shell, inside, lights, head, tail, xb, cab_wall):
    """The cab front: rounded at its corners in plan and raked back through the windscreens into the roof; yellow
    below the glass, the two screens wrapped round the corners in black either side of the gangway door, the
    destination display over the left one, a lamp cluster low at each corner, and the coupler under the door."""
    prof = body_profile(); tall = CROWN - BOTTOM; N = 22
    def plan(p): return max(0.0, 1 - p ** BLUNT) ** (1 / BLUNT)
    def fwd(hf):
        # how far the face stands ahead of the nose's start at a height: the foot a little ahead of the waist, the
        # windscreen raked back, the dome curving back into the roof
        if hf < SCR0: return NOSE * (1 - FOOT * hf / SCR0)
        if hf < SCR1: return NOSE * (1 - FOOT) - RAKE * (hf - SCR0) / (SCR1 - SCR0)
        return NOSE * (1 - FOOT) - RAKE - DOME * ((hf - SCR1) / (1 - SCR1)) ** 1.5
    def at(z, y, p):
        hf = min(1, max(0, (y - BOTTOM) / tall))
        return (xb + fwd(hf) * p, BOTTOM + (y - BOTTOM) * (1 - DROP * p ** 1.5), z * plan(p))
    ps = [1 - (1 - i / N) ** 1.7 for i in range(N + 1)]
    rs = [[at(z, y, p) for z, y in prof] for p in ps]
    PW = next(ps[i] for i in range(len(ps)) if plan(ps[i]) < WRAP)
    def colour(i, k):
        p = (ps[i] + ps[i + 1]) / 2; y = (prof[k][1] + prof[k + 1][1]) / 2; hf = (y - BOTTOM) / tall
        front = plan(p) * max(abs(prof[k][0]), abs(prof[k + 1][0])) / HW < WRAP
        zm = max(abs(prof[k][0]), abs(prof[k + 1][0])) * plan(p)
        if front and SCR0 <= hf < PANEL and (zm > GDOOR + 0.06 or hf >= SCR1): return SURROUND
        # (the yellow from the ring where the face is WRAP of the body's width, by the ring alone: one straight edge down the
        # corner, not a step at each height as the section's width changes)
        if hf < SCR0 and p >= PW: return 'warning'
        if hf >= SCR1 and not (front and hf < PANEL): return ROOF
        return LOWER if y < LOWER_TOP else BAND if y < BAND_TOP else BODY
    shell.rings(rs, colour)
    # the cab's side door, an outline proud of the skin, ahead of the cab wall, its droplight
    for s in (-1, 1):
        x0, x1 = cab_wall + 0.15, cab_wall + 0.85
        for (a, b, y0, y1) in ((x0, x1, ENT + 0.05, ENT + 0.08), (x0, x1, ENT + 1.92, ENT + 1.95), (x0, x0 + 0.03, ENT + 0.05, ENT + 1.95), (x1 - 0.03, x1, ENT + 0.05, ENT + 1.95)):
            shell.skin(a, b, y0, y1, s, SURROUND, zf=lambda y: side(y) + 0.003)
        shell.skin(x0 + 0.08, x1 - 0.08, SILL + 0.1, HEAD - 0.1, s, SURROUND, zf=lambda y: side(y) + 0.003)
    def on_front(z, y, out=0.0):
        # the point on the face at z across and y up (below the cant): where the drawn-in section reaches z
        lo, hi = 0.0, 1.0
        for _ in range(40):
            p = (lo + hi) / 2
            if side(y) * plan(p) > abs(z): lo = p
            else: hi = p
        x, y_, z_ = at(math.copysign(side(y), z), y, lo)
        return (x + out, y_, z_)
    def plate(part, z0, z1, y0, y1, name, out):
        # a piece laid on the face, a little out from it, in strips across and up so it follows the curve and the rake
        n, m = max(1, round(abs(z1 - z0) / 0.12)), max(1, round(abs(y1 - y0) / 0.1))
        for i in range(n):
            a, b = z0 + (z1 - z0) * i / n, z0 + (z1 - z0) * (i + 1) / n
            for j in range(m):
                c, d = y0 + (y1 - y0) * j / m, y0 + (y1 - y0) * (j + 1) / m
                q = [on_front(a, c, out), on_front(b, c, out), on_front(b, d, out), on_front(a, d, out)]
                part.face(q[::-1] if (z1 - z0) * (y1 - y0) > 0 else q, name)
    ys0, ys1 = BOTTOM + tall * SCR0, BOTTOM + tall * SCR1
    # the windscreens' rubber edges, the destination display over the left one, a wiper on each
    for sg in (-1, 1):
        plate(shell, sg * (GDOOR + 0.06), sg * 1.3, ys0 + 0.03, ys0 + 0.06, 'cabin-rubber', 0.006)
    plate(lights, -1.2, -GDOOR - 0.15, ys1 - 0.2, ys1 - 0.05, 'board-led', 0.006)
    for z in (-0.95, 0.6):
        a, b = on_front(z, ys0 + 0.08, 0.014), on_front(z + 0.08, ys0 + 0.72, 0.014)
        q = [a, (a[0], a[1], a[2] + 0.025), (b[0], b[1], b[2] + 0.025), b]
        shell.face(q[::-1], 'bogie')
    # the gangway door: its frame, its window, its handrails; the gangway's rubbing plate over it
    yd0, yd1 = BOTTOM + tall * 0.1, BOTTOM + tall * SCR1
    plate(shell, -GDOOR - 0.06, GDOOR + 0.06, ys0 - 0.02, ys1 + 0.02, 'warning', 0.003)
    for z0, z1, y0, y1 in ((-GDOOR, -GDOOR + 0.04, yd0, yd1), (GDOOR - 0.04, GDOOR, yd0, yd1), (-GDOOR, GDOOR, yd1 - 0.04, yd1)):
        plate(shell, z0, z1, y0, y1, SURROUND, 0.005)
    plate(shell, -GDOOR + 0.1, GDOOR - 0.1, BOTTOM + tall * GWIN0, BOTTOM + tall * GWIN1, SURROUND, 0.006)
    plate(shell, -GDOOR - 0.06, GDOOR + 0.06, yd1 + 0.02, yd1 + 0.1, 'underframe', 0.01)
    for sg in (-1, 1): plate(shell, sg * (GDOOR + 0.08), sg * (GDOOR + 0.11), yd0 + 0.3, yd0 + 1.2, 'cabin-pole', 0.02)
    # a lamp cluster low at each corner, the headlight outboard and the tail light inboard, in a black housing
    ly = ys0 - 0.5
    for s in (-1, 1):
        plate(shell, s * 0.72, s * 1.22, ly - 0.12, ly + 0.12, SURROUND, 0.004)
        for (z0, z1), part, name in (((0.98, 1.16), head, 'headlight'), ((0.78, 0.9), tail, 'tail')):
            plate(part, s * z0, s * z1, ly - 0.07, ly + 0.07, name, 0.008)
    # the valance under the front, with the plough at its foot and the centre coupler in its recess
    tip = xb + fwd(0.0)
    shell.box(tip - 0.95, tip - 0.1, 0.36, BOTTOM + 0.02, -1.2, 1.2, 'underframe')
    plough = [(tip - 0.2, 0.16, -0.8), (tip - 0.2, 0.16, 0.8), (tip - 0.32, 0.36, 0.88), (tip - 0.32, 0.36, -0.88)]
    shell.face(plough[::-1], 'bogie')
    shell.box(tip - 0.4, tip + 0.05, 0.6, 0.76, -0.13, 0.13, 'bogie')
    shell.box(tip + 0.05, tip + 0.13, 0.55, 0.8, -0.15, 0.15, 'underframe')
    # the cab's back wall, inside
    inside.box(cab_wall - 0.03, cab_wall + 0.03, FL, CANT_IN + 0.2, -lin(CANT_IN + 0.2), lin(CANT_IN + 0.2), 'cabin-wall')

def door():
    """One leaf of a bodyside door, centred on its middle: a panel with a window, bent to the body's lean (the right
    side's; the page turns it round for the left)."""
    w, h = DOORW / LEAVES, DOORH
    leaf, pane = Part(), Part()
    x0, x1, wy0, wy1, d = -w / 2, w / 2, 0.95, 1.8, 0.035
    leaf.box(x0, x1, 0, wy0, -d, d, DOOR); leaf.box(x0, x1, wy1, h, -d, d, DOOR)
    leaf.box(x0, x0 + 0.1, wy0, wy1, -d, d, DOOR); leaf.box(x1 - 0.1, x1, wy0, wy1, -d, d, DOOR)
    leaf.box(x0, x1, 0.02, 0.06, d, d + 0.01, 'warning')
    for y in (wy0, wy1 - 0.03): leaf.box(x0 + 0.1, x1 - 0.1, y, y + 0.03, -d - 0.005, d + 0.005, 'cabin-rubber')
    leaf.box(x0 + 0.02, x0 + 0.05, 0.08, h - 0.06, d, d + 0.008, 'cabin-rubber')   # the seal where the leaves meet
    pane.box(x0 + 0.1, x1 - 0.1, wy0 + 0.03, wy1 - 0.03, -0.004, 0.004, 'glass')
    out = []
    for name, p in (('door-leaf', leaf), ('door-pane', pane)):
        # bent in to follow the body's lean, as the page's own leaf is
        p.v = [(x, by - (side(ENT + bz) - HW), bz) for x, by, bz in p.v]   # (Blender's frame: by is -z, bz the height)
        out.append(p.build(name, smooth=30))
    return out

# ---- build, export ----
kit.clear()
model = car('cab', True, False) + car('mid', False, False) + door() + [kit.table(), kit.seat(S)]
kit.export(model, A.out, NOTE)

if not A.render: sys.exit(0)

# ---- the renders: the unit assembled on a stretch of track, in daylight ----
front = (S['cars'] - 1) / 2 * L + L / 2
kit.render(S, model, A.render, A.samples, gauge=1.435, views={
    'three-quarter': ((front + 9, -9, 2.6), (front - 14, 0, 2.0), 40),
    'side': ((0, -38, 2.4), (0, 0, 2.0), 50),
    'cab': ((front + 7.5, -1.2, 2.3), (front, 0, 2.1), 45),
})
