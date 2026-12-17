# A Caledonian Sleeper's CAF Mark 5 sleeping car, built in headless Blender (bpy) from the unit's spec (src/sim/units.ts,
# written by tools/models/build.mjs), exported as glTF for gltfpack: the berth of the night trains (docs/ROADMAP.md, R26
# step 1). A build tool only: nothing of Blender ships.
#
#   python tools/models/mark-5-sleeper.py --spec build/models/mark-5-sleeper.spec.json --out build/models/mark-5-sleeper.raw.glb
#                                         [--render <dir>]   also renders the car (outside, and the berth from the bed)
#
# The car is tools/models/class-323.py's shell and its parts, the same names (src/render/traffic/unit-model.ts), with no
# cab or pantograph (loco-hauled: cab-* is the same car as mid-*), and inside a corridor down the left side (the spec's
# aisleV) and a room off it at each of the spec's rows: partitions, the corridor wall with each room's door, the room's
# ceiling and lamp. The part placed at each row ('seat') is the room's furniture: the lower berth along the window, the
# upper stowed above it, the pillow and throw, the washbasin cabinet and its mirror at the room's far end. From memory of
# photographs, not drawings (NOTE), with materials named by the colour tokens as the 323's.
#
import argparse, json, math, os, re, sys
import bpy, bmesh
from mathutils import Matrix, Vector

NOTE = ('A CAF Mark 5 sleeping car in Caledonian Sleeper colours, from the spec\'s measurements and memory of public '
        'photographs (reference only): the room\'s size, the berths, the washbasin cabinet, the corridor and the colours are '
        'from memory, not drawings, as are the window surrounds, the underframe and the roof.')

ap = argparse.ArgumentParser()
ap.add_argument('--spec', required=True); ap.add_argument('--out', required=True); ap.add_argument('--render')
ap.add_argument('--samples', type=int, default=48)
A = ap.parse_args()
S = json.load(open(A.spec))
ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../..'))

# ---- the colours, from the tokens (for Blender's own renders; the page maps the names itself) ----
TOK = {}
for m in re.finditer(r'--map-([a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})', open(os.path.join(ROOT, 'src/ui/styles/tokens.css')).read()):
    TOK.setdefault(m.group(1), m.group(2))
LIV = S['livery']
BODY, LOWER, BAND, DOOR, ROOF, SEAT, SEATHEAD = LIV['body'], LIV['lower'], LIV['band'], LIV['door'], LIV['roof'], LIV['seat'], LIV['seatHead']
SURROUND = 'windscreen'   # the black round the windows and the windscreen

def srgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c] + [1.0]

MATS = {}
def mat(name):
    if name in MATS: return MATS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = srgb(TOK.get(name, '#ff00ff'))
    rough = {'glass': 0.03, SURROUND: 0.12, BODY: 0.32, LOWER: 0.32, BAND: 0.32, DOOR: 0.32, 'warning': 0.35}.get(name, 0.6)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = 0.0
    if name == 'glass':
        b.inputs['Alpha'].default_value = 0.18
        m.blend_method = 'BLEND' if hasattr(m, 'blend_method') else None
        try: m.surface_render_method = 'BLENDED'
        except Exception: pass
    if name in ('headlight', 'tail', 'cabin-light', 'board-led'):
        b.inputs['Emission Color'].default_value = srgb(TOK.get(name, '#ffffff'))
        b.inputs['Emission Strength'].default_value = 3.0 if name != 'cabin-light' else 1.5
    MATS[name] = m; return m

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
TUMBLE, SHOULDER = 0.09, 2.7
NOSE, BLUNT, FOOT, RAKE, DOME, DROP = 1.15, 3.5, 0.06, 0.5, 0.4, 0.1
SCR0, SCR1, PANEL, WRAP = 0.4, 0.82, 0.86, 0.9
WAIST = BOTTOM + 0.92
CROWN = CANT + 0.48
LOWER_TOP, BAND_TOP = FL + 0.42, FL + 0.56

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

def roof_ring(w, y0, rise, n=20):
    e = 2 / SHOULDER
    out = []
    for i in range(n + 1):
        a = i / n * math.pi; c, s = math.cos(a), math.sin(a)
        out.append((w * math.copysign(abs(c) ** e, c), y0 + rise * (s ** e)))
    return out

def body_profile():
    right = [(side(y), y) for y in knots(BOTTOM, CANT)]
    roof = roof_ring(side(CANT), CANT, CROWN - CANT)[1:-1]
    return right + roof + [(-z, y) for z, y in reversed(right)]

# ---- a part: vertices and faces in the car's frame, each face a material ----
class Part:
    def __init__(self): self.v = []; self.f = []; self.m = []; self.mats = []; self.uv = []
    def mi(self, name):
        if name not in self.mats: self.mats.append(name)
        return self.mats.index(name)
    def face(self, pts, name, uvs=None):
        k = len(self.v)
        for p in pts: self.v.append((p[0], -p[2], p[1]))   # (x, y up, z right) -> Blender (x, y, z up)
        self.f.append(list(range(k, k + len(pts)))); self.m.append(self.mi(name))
        self.uv.append(uvs or [(p[0], p[1] + p[2]) for p in pts])
    def box(self, x0, x1, y0, y1, z0, z1, name, M=None):
        if x1 <= x0 or y1 <= y0 or z1 <= z0: return
        c = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
        if M: c = [tuple(M @ Vector(p)) for p in c]
        for q in ((4, 5, 6, 7), (1, 0, 3, 2), (3, 7, 6, 2), (0, 1, 5, 4), (5, 1, 2, 6), (0, 4, 7, 3)):
            self.face([c[i] for i in q], name)
    def cyl(self, centre, axis, r, length, name, n=12, caps=True):
        """A cylinder along axis 'x' or 'z' (game frame) about centre."""
        cx, cy, cz = centre
        ring = []
        for i in range(n):
            a = 2 * math.pi * i / n; u, w = r * math.cos(a), r * math.sin(a)
            ring.append((u, w))
        def P(t, u, w): return (cx + t, cy + w, cz + u) if axis == 'x' else (cx + u, cy + w, cz + t)
        h = length / 2
        for i in range(n):
            (u0, w0), (u1, w1) = ring[i], ring[(i + 1) % n]
            self.face([P(-h, u0, w0), P(-h, u1, w1), P(h, u1, w1), P(h, u0, w0)], name)
        if caps:
            self.face([P(h, u, w) for u, w in ring], name); self.face([P(-h, u, w) for u, w in reversed(ring)], name)
    def skin(self, a, b, y0, y1, s, name, inset=0.0, zf=None):
        """The body's side between x a and b, heights y0 to y1, on side s, following the section."""
        ys = knots(y0, y1); zf = zf or (lambda y: side(y) - inset)
        for i in range(len(ys) - 1):
            p, q = ys[i], ys[i + 1]
            pts = [(a, p, s * zf(p)), (b, p, s * zf(p)), (b, q, s * zf(q)), (a, q, s * zf(q))]
            self.face(pts if s > 0 else pts[::-1], name)
    def rings(self, rs, colour, closed=False):
        m = len(rs[0])
        for i in range(len(rs) - 1):
            for k in range(m - 1):
                q = [rs[i][k], rs[i + 1][k], rs[i + 1][k + 1], rs[i][k + 1]]
                self.face(q, colour(i, k))
    def build(self, name, smooth=40):
        me = bpy.data.meshes.new(name)
        me.from_pydata(self.v, [], self.f)
        for n in self.mats: me.materials.append(mat(n))
        for p, m in zip(me.polygons, self.m): p.material_index = m
        uvl = me.uv_layers.new(name='UVMap')
        for p, uvs in zip(me.polygons, self.uv):
            for li, uv in zip(p.loop_indices, uvs): uvl.data[li].uv = uv
        bm = bmesh.new(); bm.from_mesh(me)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0008)
        bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=0.0002)
        bm.to_mesh(me); bm.free()
        me.validate()
        for p in me.polygons: p.use_smooth = True
        me.set_sharp_from_angle(angle=math.radians(smooth))
        ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
        return ob

def spans(cuts, a, b):
    out, x = [], a
    for c0, c1 in sorted(cuts):
        if c1 <= a or c0 >= b: continue
        if c0 > x: out.append((x, c0))
        x = max(x, c1)
    if x < b: out.append((x, b))
    return out

def windows(xa, xb):
    ws = [(max(xa + 0.3, w['c'] - w['w'] / 2), min(xb - 0.3, w['c'] + w['w'] / 2)) for w in S['windows']]
    return [w for w in ws if w[1] - w[0] > 0.8]

def seats_of(k):
    """src/sim/units.ts seatsOf: the seats of car k, by row and position across."""
    out, front, rear, lim = [], k == S['cars'] - 1, k == 0, L / 2 - CABLEN
    av = S['aisleV']; left = [v for v in S['seatV'] if v < av]; right = [v for v in S['seatV'] if v > av]
    for r in S['rows']:
        if (front and r['u'] > lim) or (rear and r['u'] < -lim): continue
        for v in S['seatV']:
            sd = left if v < av else right
            aisle = v == (sd[-1] if v < av else sd[0])
            out.append(dict(u=r['u'], v=v, facing=r['facing'], table=r['table'], aisle=aisle))
    return out

# ---- a car ----
def car(prefix, cab, pan):
    shell, inside, glass, lights, head, tail = Part(), Part(), Part(), Part(), Part(), Part()
    xa = -L / 2 + G
    xb = L / 2 - NOSE if cab else L / 2 - G
    wins = windows(xa, xb)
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
    # the roof: its ring carried along, the gutters, and its pods
    ring = roof_ring(side(CANT), CANT, CROWN - CANT)
    shell.rings([[(xa, y, z) for z, y in ring], [(xb, y, z) for z, y in ring]], lambda i, k: ROOF)
    top = CROWN - 0.02
    # the air-conditioning pod at the car's middle (two on a driving car, one either side of the pantograph's well)
    pods = [(-6.5, -1.5), (1.5, 6.5)] if pan else [(-3.0, 3.0)]
    for x0, x1 in pods:
        shell.box(x0, x1, top - 0.05, top + 0.22, -0.75, 0.75, 'roof-gear')
        for k in range(int((x1 - x0) / 0.5)):
            x = x0 + 0.25 + k * 0.5; shell.box(x - 0.12, x + 0.12, top + 0.22, top + 0.24, -0.55, 0.55, 'pantograph')
    if not pan:
        for x in (-8.5, 8.5) if not cab else (-8.5,):
            shell.box(x - 0.4, x + 0.4, top - 0.04, top + 0.08, -0.3, 0.3, 'roof-gear')
    if pan:
        pc = 'pantograph'
        shell.box(-1.0, 1.0, top - 0.04, top + 0.08, -0.6, 0.6, 'roof-gear')                   # the well's plate
        for z in (-0.45, 0.45):
            for x in (-0.8, 0.8): shell.box(x - 0.05, x + 0.05, top + 0.08, top + 0.26, z - 0.05, z + 0.05, 'roof-gear')   # insulators
            shell.box(-0.9, 0.9, top + 0.26, top + 0.31, z - 0.04, z + 0.04, pc)                  # the base frame
        def arm(p, q, r, name):
            d = Vector(q) - Vector(p); l = d.length; mid = (Vector(p) + Vector(q)) / 2
            ang = math.atan2(d.y, d.x)
            M = Matrix.Translation(mid) @ Matrix.Rotation(ang, 4, 'Z')
            shell.box(-l / 2, l / 2, -r, r, -r, r, name, M=M)
        for z in (-0.3, 0.3):
            arm((-0.7, top + 0.3, z), (0.5, top + 0.95, z * 0.4), 0.035, pc)     # the lower arms
        arm((0.5, top + 0.95, -0.1), (-0.25, top + 1.55, -0.1), 0.025, pc)       # the upper arm
        arm((0.5, top + 0.95, 0.1), (-0.25, top + 1.55, 0.1), 0.025, pc)
        shell.box(-0.42, -0.08, top + 1.53, top + 1.6, -0.85, 0.85, pc)             # the collector head
        shell.box(-0.4, -0.1, top + 1.6, top + 1.62, -0.75, 0.75, 'roof-gear')
    # the underframe: the solebar, the equipment cases between the bogies, the bogies
    shell.box(xa + 0.2, xb - 0.2, BOTTOM - 0.12, BOTTOM, -HW + 0.2, HW - 0.2, 'underframe')
    cases = [(-6.8, -4.3, 0.42), (-4.0, -2.2, 0.36), (-1.8, 1.9, 0.5), (2.3, 3.6, 0.32), (4.0, 6.6, 0.44)]
    for x0, x1, d in cases:
        shell.box(x0, x1, BOTTOM - 0.12 - d, BOTTOM - 0.12, -HW + 0.28, HW - 0.28, 'underframe')
        shell.box(x0 + 0.08, x1 - 0.08, BOTTOM - 0.12 - d * 0.7, BOTTOM - 0.18, -HW + 0.26, HW - 0.26, 'bogie')
    for e in (-1, 1):
        bx = e * (L / 2 - 3.2)
        shell.box(bx - 1.55, bx + 1.55, 0.5, 0.72, -1.0, -0.88, 'bogie'); shell.box(bx - 1.55, bx + 1.55, 0.5, 0.72, 0.88, 1.0, 'bogie')
        shell.box(bx - 0.3, bx + 0.3, 0.55, 0.75, -0.95, 0.95, 'bogie')      # the transom
        shell.box(bx - 0.9, bx + 0.9, 0.74, 0.84, -1.05, 1.05, 'underframe') # the bolster and air springs
        for z in (-1.0, 1.0): shell.cyl((bx, 0.79, z * 0.95), 'z', 0.2, 0.12, 'cabin-rubber', n=10)
        for w in (-1.3, 1.3):
            for z in (-0.745, 0.745):
                shell.cyl((bx + w, 0.42, z), 'z', 0.42, 0.11, 'bogie', n=14)
                shell.cyl((bx + w, 0.42, z * 1.25), 'z', 0.1, 0.14, 'underframe', n=8)   # the axlebox
            shell.cyl((bx + w, 0.42, 0), 'z', 0.07, 1.4, 'bogie', n=6, caps=False)     # the axle
            for z in (-0.94, 0.94): shell.box(bx + w * 0.7 - 0.08, bx + w * 0.7 + 0.08, 0.6, 0.86, z - 0.07, z + 0.07, 'cabin-rubber')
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
    for z in ():   # (no saloon strips over the rooms: each room has its own lamp, the corridor its strip; rooms() )
        lights.box(ia + 0.5, ib - 0.5, ly - 0.015, ly + 0.015, z - 0.09, z + 0.09, 'cabin-light')
        inside.box(ia + 0.45, ib - 0.45, ly + 0.015, ly + 0.03, z - 0.12, z + 0.12, 'cabin-trim')
    for e in (-1, 1):
        ex = ia if e < 0 else ib; w0, w1 = (ex - 0.06, ex) if e < 0 else (ex, ex + 0.06)
        ze, wt = lin(CANT_IN), CANT_IN + 0.2
        if cab and e > 0:
            inside.box(w0, w1, FL, wt, -IW, IW, 'cabin-wall'); continue
        inside.box(w0, w1, FL, wt, -ze, -0.5, 'cabin-wall'); inside.box(w0, w1, FL, wt, 0.5, ze, 'cabin-wall'); inside.box(w0, w1, FL + 2.0, wt, -0.5, 0.5, 'cabin-wall')
        inside.box(w0, w1, FL, FL + 2.0, -0.5, -0.44, 'cabin-rubber'); inside.box(w0, w1, FL, FL + 2.0, 0.44, 0.5, 'cabin-rubber')
        inside.box(w0, w1, FL, FL + 1.1, -0.44, 0.44, 'cabin-trim'); inside.box(w0, w1, FL + 1.75, FL + 2.0, -0.44, 0.44, 'cabin-trim')
        glass.box(w0, w1, FL + 1.1, FL + 1.75, -0.44, 0.44, 'glass')
    # the vestibules' poles
    for a, b in DOORS:
        for x in (a - 0.18, b + 0.18):
            for z in (-IW + 0.32, IW - 0.32): inside.box(x - 0.02, x + 0.02, ENT, CANT - 0.05, z - 0.02, z + 0.02, 'cabin-pole')
    rooms(inside, lights)
    if cab: nose(shell, inside, lights, head, tail, xb, cab_wall)
    parts = dict(shell=shell, inside=inside, glass=glass, lights=lights)
    if cab: parts.update(head=head, tail=tail)
    return [p.build(f'{prefix}-{n}') for n, p in parts.items()]

def nose(shell, inside, lights, head, tail, xb, cab_wall):
    """The cab front: a short, broad face rounded at its corners in plan, upright below the windscreen and raked back
    through it into the roof dome; the windscreen in a black panel that runs the width of the face with the destination
    display above it, the yellow warning front below with a lamp cluster at each corner, and the coupler in a valance."""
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
    def colour(i, k):
        p = (ps[i] + ps[i + 1]) / 2; y = (prof[k][1] + prof[k + 1][1]) / 2; hf = (y - BOTTOM) / tall
        front = plan(p) * max(abs(prof[k][0]), abs(prof[k + 1][0])) / HW < WRAP
        if front and SCR0 <= hf < PANEL: return SURROUND
        if hf >= SCR1 and not (front and hf < PANEL): return ROOF
        if front and hf < SCR0: return 'warning'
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
        # a piece laid on the face, a little out from it, in strips across so it follows the curve, facing forward
        n = max(1, round(abs(z1 - z0) / 0.12))
        for i in range(n):
            a, b = z0 + (z1 - z0) * i / n, z0 + (z1 - z0) * (i + 1) / n
            q = [on_front(a, y0, out), on_front(b, y0, out), on_front(b, y1, out), on_front(a, y1, out)]
            part.face(q[::-1] if (z1 - z0) * (y1 - y0) > 0 else q, name)
    ys0, ys1 = BOTTOM + tall * SCR0, BOTTOM + tall * SCR1
    # the windscreen: a rubber edge round the pane, the destination display behind its top, the wipers parked
    plate(shell, -1.05, 1.05, ys0 + 0.04, ys0 + 0.07, 'cabin-rubber', 0.006)
    plate(lights, -0.55, 0.55, ys1 - 0.26, ys1 - 0.08, 'board-led', 0.004)
    plate(shell, -0.6, 0.6, ys1 - 0.29, ys1 - 0.05, 'cabin-rubber', 0.002)
    for z in (-0.5, 0.42):
        a, b = on_front(z, ys0 + 0.1, 0.014), on_front(z + 0.05, ys0 + 0.85, 0.014)
        q = [a, (a[0], a[1], a[2] + 0.025), (b[0], b[1], b[2] + 0.025), b]
        shell.face(q[::-1], 'bogie')
    # the lamp clusters in the yellow front, a black housing at each corner under the windscreen: the headlight
    # outboard, the marker inboard, and the tail light beside them (head shows leading, tail trailing)
    ly = ys0 - 0.32
    for s in (-1, 1):
        plate(shell, s * 0.6, s * 1.08, ly - 0.13, ly + 0.13, SURROUND, 0.004)
        for (z0, z1), part, name in (((0.86, 1.02), head, 'headlight'), ((0.66, 0.78), head, 'headlight'), ((0.86, 1.02), tail, 'tail'), ((0.66, 0.78), tail, 'tail')):
            plate(part, s * z0, s * z1, ly - 0.07, ly + 0.07, name, 0.008)
    # the valance under the front: black, with the plough at its foot and the coupler in its recess
    tip = xb + fwd(0.0)
    shell.box(tip - 0.75, tip - 0.08, 0.32, BOTTOM + 0.02, -1.15, 1.15, 'underframe')
    plough = [(tip + 0.05, 0.14, -1.0), (tip + 0.05, 0.14, 1.0), (tip - 0.08, 0.32, 1.15), (tip - 0.08, 0.32, -1.15)]
    shell.face(plough[::-1], 'bogie')
    shell.box(tip - 0.3, tip + 0.12, 0.6, 0.78, -0.15, 0.15, 'bogie')
    shell.box(tip + 0.12, tip + 0.2, 0.56, 0.82, -0.16, 0.16, 'underframe')
    # the cab's back wall, inside
    inside.box(cab_wall - 0.03, cab_wall + 0.03, FL, CANT_IN + 0.2, -IW, IW, 'cabin-wall')

ROOM = 1.9          # a room's length along the car (src/sim/units.ts MK5)
CW = S['aisleV']    # the corridor wall, across the car

def rooms(inside, lights):
    """The rooms off the corridor, one at each row: the partitions, the corridor wall with each room's door (shut, a
    handle and a number plate), each room's lowered ceiling, its lamp and the reading lamp over the pillow."""
    rs = sorted(r['u'] for r in S['rows'])
    if not rs: return
    a0, b1 = rs[0] - 0.5, rs[-1] + ROOM - 0.5
    zo = lin(SILL)
    for k, u in enumerate(rs):
        x0, x1 = u - 0.5, u + ROOM - 0.5
        # the corridor wall: the door at the room's far end, the wall either side and over it
        d0, d1 = x1 - 0.78, x1 - 0.08
        inside.box(x0, d0, FL, CEIL + FL - 0.05, CW - 0.03, CW + 0.03, 'berth-veneer')
        inside.box(d1, x1, FL, CEIL + FL - 0.05, CW - 0.03, CW + 0.03, 'berth-veneer')
        inside.box(d0, d1, FL + 2.0, CEIL + FL - 0.05, CW - 0.03, CW + 0.03, 'berth-veneer')
        inside.box(d0, d1, FL, FL + 2.0, CW - 0.02, CW + 0.02, 'cabin-wall')
        inside.box(d0 + 0.05, d0 + 0.09, FL + 1.0, FL + 1.12, CW + 0.02, CW + 0.05, 'cabin-trim')       # the handle
        inside.box(d0 + 0.25, d0 + 0.45, FL + 1.6, FL + 1.68, CW + 0.02, CW + 0.03, 'sleeper-band')     # its number
        # the partition at the room's start (and the last's end), from the corridor wall to the lining
        for x in ([x0, x1] if k == len(rs) - 1 else [x0]):
            inside.box(x - 0.03, x + 0.03, FL, CEIL + FL - 0.05, CW, zo, 'berth-veneer')
        # the room's ceiling, lowered, and its lamp; the reading lamp over the pillow
        inside.box(x0, x1, FL + 2.08, FL + 2.11, CW, zo, 'cabin-ceiling')
        lights.box(u + 0.35, u + 0.95, FL + 2.06, FL + 2.08, 0.15, 0.55, 'cabin-light')
        lights.box(u - 0.46, u - 0.4, FL + 1.12, FL + 1.18, 1.0, 1.1, 'cabin-light')
        # the window's roller blind: its cassette over the glass, the blind's edge showing below it
        for a, b in windows(-L / 2 + G, L / 2 - G):
            if a < x1 and b > x0:
                za, zb = lin(HEAD) - 0.12, lin(HEAD)
                inside.box(a - 0.04, b + 0.04, HEAD + 0.01, HEAD + 0.11, za, zb, 'berth-veneer')
                inside.box(a, b, HEAD - 0.07, HEAD + 0.01, zb - 0.035, zb - 0.02, 'berth-blind')
    # the corridor's own ceiling, lower than the room's, and the wall at each end of the rooms
    inside.box(a0, b1, FL + 2.0, FL + 2.03, -IW, CW, 'cabin-ceiling')
    lights.box(a0 + 0.2, b1 - 0.2, FL + 1.98, FL + 2.0, (-IW + CW) / 2 - 0.06, (-IW + CW) / 2 + 0.06, 'cabin-light')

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

def seat():
    """One room's furniture, placed at its row as the sim places a seat (the passenger on the lower berth by the window,
    facing +x; the spot on the floor at the origin, the window at +z): the berth along the window, its mattress, sheet,
    pillow and throw; the upper berth stowed overhead; the washbasin cabinet and mirror at the room's far end, by the
    corridor wall."""
    p = Part()
    v = S['seatV'][0]; zw = lin(SILL) - v - 0.02; zc = CW - v + 0.03     # the window wall and the corridor wall, local
    x0, x1 = -0.5, ROOM - 0.5
    bz0 = zw - 0.78                                                       # the berth's inner edge
    p.box(x0 + 0.03, x1 - 0.03, 0, 0.36, bz0, zw, 'berth-veneer')           # its base
    p.box(x0 + 0.05, x1 - 0.05, 0.36, 0.5, bz0 + 0.02, zw - 0.01, 'berth-linen')   # the mattress and sheet
    p.box(x0 + 0.06, x0 + 0.5, 0.5, 0.6, bz0 + 0.1, zw - 0.06, 'berth-linen')    # the pillow, behind the passenger
    p.box(x0 + 0.85, x1 - 0.07, 0.5, 0.53, bz0 + 0.0, zw - 0.0, 'berth-throw')   # the throw over the foot
    p.box(x0 + 0.03, x1 - 0.03, 0.0, 0.08, bz0 - 0.02, bz0 + 0.02, 'cabin-trim')  # the plinth's kick strip
    # the upper berth, stowed up under the ceiling against the window wall; its ladder folded beside the basin
    p.box(x0 + 0.05, x1 - 0.05, 1.9, 1.98, bz0 + 0.05, zw, 'berth-veneer')
    p.box(x0 + 0.05, x1 - 0.05, 1.88, 1.9, bz0 + 0.05, bz0 + 0.08, 'cabin-trim')
    # the washbasin cabinet at the far end, by the corridor wall: the cabinet, its top and basin, the mirror over it
    c0, c1 = x1 - 0.42, x1 - 0.04
    p.box(c0, c1, 0, 0.82, zc, zc + 0.62, 'berth-veneer')
    p.box(c0 - 0.01, c1, 0.82, 0.86, zc, zc + 0.64, 'cabin-table')
    p.box(c0 + 0.08, c1 - 0.08, 0.83, 0.865, zc + 0.12, zc + 0.5, 'cabin-trim')
    p.box(c1 - 0.03, c1, 1.0, 1.6, zc + 0.08, zc + 0.56, 'berth-mirror')
    p.box(c0 + 0.12, c0 + 0.16, 0.86, 1.02, zc + 0.3, zc + 0.34, 'cabin-trim')    # the tap
    # a hook and the shelf by the window at the berth's head
    p.box(x0 + 0.02, x0 + 0.06, 1.25, 1.3, zw - 0.3, zw - 0.2, 'cabin-trim')
    p.box(x0 + 0.04, x0 + 0.22, 0.86, 0.89, zw - 0.25, zw - 0.02, 'berth-veneer')
    ob = p.build('seat', smooth=30)
    return ob

def table():
    t = Part()
    t.box(-0.27, 0.27, 0.72, 0.75, -0.5, 0.5, 'cabin-table'); t.box(-0.27, 0.27, 0.705, 0.72, -0.5, 0.5, 'cabin-trim')
    t.box(-0.04, 0.04, 0, 0.705, -0.04, 0.04, 'cabin-rubber')
    return t.build('table', smooth=30)

# ---- build, export ----
for o in list(bpy.data.objects): bpy.data.objects.remove(o)
for m in list(bpy.data.meshes): bpy.data.meshes.remove(m)
for m in list(bpy.data.materials): bpy.data.materials.remove(m)
model = car('cab', False, False) + car('mid', False, False) + door() + [table(), seat()]
for o in model: o['note'] = NOTE
bpy.ops.object.select_all(action='DESELECT')
for o in model: o.select_set(True)
os.makedirs(os.path.dirname(os.path.abspath(A.out)), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=A.out, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                          export_extras=True, export_cameras=False, export_lights=False, export_materials='EXPORT')
tris = {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in model}
print('  triangles: ' + ', '.join(f'{k} {v}' for k, v in tris.items()))

if not A.render: sys.exit(0)

# ---- the renders: the unit assembled on a stretch of track, in daylight ----
def inst(src, M, name):
    o = bpy.data.objects.new(name, src.data); o.matrix_world = M; bpy.context.scene.collection.objects.link(o); return o
def G2B(x, y, z): return Matrix.Translation((x, -z, y))
by = {o.name: o for o in model}
for o in model: o.hide_render = True
pitch = L
for k in range(S['cars']):
    mid = (k - (S['cars'] - 1) / 2) * pitch
    cabk = 0   # (loco-hauled: every car the same)
    turn = Matrix.Rotation(math.pi, 4, 'Z') if cabk == -1 else Matrix.Identity(4)
    pre = 'mid' if cabk == 0 else 'cab'
    names = ['shell', 'inside', 'glass', 'lights'] + (['head' if cabk == 1 else 'tail'] if cabk else [])
    for n in names: inst(by[f'{pre}-{n}'], G2B(mid, 0, 0) @ turn, f'car{k}.{n}')
    for d in S['doors']:
        for s in (-1, 1):
            for l in range(LEAVES):
                dirn = -1 if l == 0 else 1
                x = d + dirn * DOORW / LEAVES / 2
                M = G2B(mid + x, ENT, s * (HW - 0.035)) @ (Matrix.Rotation(math.pi, 4, 'Z') if s < 0 else Matrix.Identity(4))
                inst(by['door-leaf'], M, 'leaf'); inst(by['door-pane'], M, 'pane')
    for st in seats_of(k):
        M = G2B(mid + st['u'], FL, st['v']) @ (Matrix.Rotation(math.pi, 4, 'Z') if st['facing'] < 0 else Matrix.Identity(4))
        inst(by['seat'], M, 'seat')
scn = bpy.context.scene
# the track: ballast, sleepers, rails
def slab(x0, x1, y0, y1, z0, z1, name):
    p = Part(); p.box(x0, x1, y0, y1, z0, z1, name); return p
trk = Part()
trk.box(-60, 60, -0.35, -0.02, -2.2, 2.2, 'underframe')
x = -60
while x < 60: trk.box(x, x + 0.25, -0.02, 0.0, -1.3, 1.3, 'cabin-trim'); x += 0.65
for z in (-0.7175, 0.7175): trk.box(-60, 60, 0.0, 0.16, z - 0.035, z + 0.035, 'roof-gear')
trk.box(-200, 200, -0.6, -0.35, -200, 200, 'cabin-floor')
trk.build('track')
MATS['cabin-floor'].node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.16, 0.2, 0.12, 1)
scn.render.engine = 'CYCLES'; scn.cycles.samples = A.samples; scn.cycles.use_denoising = True
try: scn.cycles.device = 'CPU'
except Exception: pass
scn.render.resolution_x, scn.render.resolution_y = 1600, 900
scn.view_settings.view_transform = 'Standard'; scn.view_settings.exposure = -0.9
w = bpy.data.worlds.new('sky'); scn.world = w; w.use_nodes = True
sky = w.node_tree.nodes.new('ShaderNodeTexSky')
try: sky.sky_type = 'NISHITA'
except Exception: pass
try: sky.sun_elevation = math.radians(35); sky.sun_rotation = math.radians(140)
except Exception: pass
w.node_tree.links.new(sky.outputs[0], w.node_tree.nodes['Background'].inputs[0])
w.node_tree.nodes['Background'].inputs[1].default_value = 0.18
sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 2.6; sun.angle = math.radians(2)
so = bpy.data.objects.new('sun', sun); so.rotation_euler = (math.radians(50), 0, math.radians(140)); scn.collection.objects.link(so)
cam = bpy.data.cameras.new('cam'); co = bpy.data.objects.new('cam', cam); scn.collection.objects.link(co); scn.camera = co
front = (S['cars'] - 1) / 2 * pitch + L / 2
views = {
    'three-quarter': ((front + 9, -9, 2.6), (front - 14, 0, 2.0), 40),
    'side': ((0, -38, 2.4), (0, 0, 2.0), 50),
}
# the berth: from the passenger's eye on the lower berth of a room in the middle car, looking along the room and out
mu = sorted(r['u'] for r in S['rows'])[len(S['rows']) // 2]; v = S['seatV'][0]
views['berth'] = ((mu - 0.3, -(v - 0.3), FL + 1.25), (mu + 1.4, -(v - 0.05), FL + 0.75), 13)
views['berth-window'] = ((mu + 0.05, -(v - 0.2), FL + 1.12), (mu + 0.9, -(HW + 3), FL + 0.85), 18)
os.makedirs(A.render, exist_ok=True)
for name, (eye, look, lens) in views.items():
    co.location = eye
    d = Vector(look) - Vector(eye); co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    cam.lens = lens
    scn.render.filepath = os.path.join(A.render, f'{name}.png')
    bpy.ops.render.render(write_still=True)
    print('  rendered ' + scn.render.filepath)
