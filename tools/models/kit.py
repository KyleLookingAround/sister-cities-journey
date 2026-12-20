# The parts the units built in Blender share (tools/models/<unit>.py, run by tools/models/build.mjs): the colours from
# the tokens, a part built face by face in the car's own frame, the seat and table, the bogies, the pantograph, the
# underframe's cases, and the renders' scene. Each unit gives its own body section (side) and its own cab front; the
# rest is the same where the real trains' parts are alike (a seat on a pedestal, a two-axle bogie, a single-arm
# pantograph), sized from the unit's spec.
#
# The car's frame is the game's: x along the car, the cab at +x; y up from the rail; z across, +z the right side,
# turned to Blender's z-up as it's built and back to glTF's y-up by the exporter.
import json, math, os, re
import bpy, bmesh
from mathutils import Matrix, Vector

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../..'))
TOK = {}
for _m in re.finditer(r'--map-([a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})', open(os.path.join(ROOT, 'src/ui/styles/tokens.css')).read()):
    TOK.setdefault(_m.group(1), _m.group(2))
SURROUND = 'windscreen'   # the black round the windows and the windscreen

def srgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c] + [1.0]

MATS = {}
GLOSS = {'glass': 0.03, SURROUND: 0.12, 'warning': 0.35}
def gloss(*names, r=0.32):
    """Paint: the livery's colours a little glossier than the rest."""
    for n in names: GLOSS[n] = r
def mat(name):
    if name in MATS: return MATS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = srgb(TOK.get(name, '#ff00ff'))
    b.inputs['Roughness'].default_value = GLOSS.get(name, 0.6)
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

# the body's section, set by the unit: side(y) the half-width of the skin at a height, knots(y0, y1) the heights a side
# strip bends at between two heights
BODY = {}
def use(side, knots): BODY['side'] = side; BODY['knots'] = knots

class Part:
    """Vertices and faces in the car's frame, each face a material by its token name."""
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
        ring = [(r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n)) for i in range(n)]
        def P(t, u, w): return (cx + t, cy + w, cz + u) if axis == 'x' else (cx + u, cy + w, cz + t)
        h = length / 2
        for i in range(n):
            (u0, w0), (u1, w1) = ring[i], ring[(i + 1) % n]
            self.face([P(-h, u0, w0), P(-h, u1, w1), P(h, u1, w1), P(h, u0, w0)], name)
        if caps:
            self.face([P(h, u, w) for u, w in ring], name); self.face([P(-h, u, w) for u, w in reversed(ring)], name)
    def skin(self, a, b, y0, y1, s, name, inset=0.0, zf=None):
        """The body's side between x a and b, heights y0 to y1, on side s, following the section."""
        side = BODY['side']; ys = BODY['knots'](y0, y1); zf = zf or (lambda y: side(y) - inset)
        for i in range(len(ys) - 1):
            p, q = ys[i], ys[i + 1]
            pts = [(a, p, s * zf(p)), (b, p, s * zf(p)), (b, q, s * zf(q)), (a, q, s * zf(q))]
            self.face(pts if s > 0 else pts[::-1], name)
    def rings(self, rs, colour):
        m = len(rs[0])
        for i in range(len(rs) - 1):
            for k in range(m - 1):
                self.face([rs[i][k], rs[i + 1][k], rs[i + 1][k + 1], rs[i][k + 1]], colour(i, k))
    def arm(self, p, q, r, name):
        """A bar from p to q in the car's x-y plane (z held), r its half-thickness."""
        d = Vector(q) - Vector(p); l = d.length; mid = (Vector(p) + Vector(q)) / 2
        M = Matrix.Translation(mid) @ Matrix.Rotation(math.atan2(d.y, d.x), 4, 'Z')
        self.box(-l / 2, l / 2, -r, r, -r, r, name, M=M)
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
    """The stretches from a to b between the cuts."""
    out, x = [], a
    for c0, c1 in sorted(cuts):
        if c1 <= a or c0 >= b: continue
        if c0 > x: out.append((x, c0))
        x = max(x, c1)
    if x < b: out.append((x, b))
    return out

def roof_ring(w, y0, rise, shoulder, n=20):
    """The roof's section, a superellipse from one cantrail over to the other."""
    e = 2 / shoulder; out = []
    for i in range(n + 1):
        a = i / n * math.pi; c, s = math.cos(a), math.sin(a)
        out.append((w * math.copysign(abs(c) ** e, c), y0 + rise * (s ** e)))
    return out

def seats_of(S, k):
    """src/sim/units.ts seatsOf: the seats of car k, by row and position across."""
    out, front, rear, lim = [], k == S['cars'] - 1, k == 0, S['car'] / 2 - S['cab']
    av = S['aisleV']; left = [v for v in S['seatV'] if v < av]; right = [v for v in S['seatV'] if v > av]
    for r in S['rows']:
        if (front and r['u'] > lim) or (rear and r['u'] < -lim): continue
        for v in S['seatV']:
            sd = left if v < av else right
            aisle = v == (sd[-1] if v < av else sd[0])
            out.append(dict(u=r['u'], v=v, facing=r['facing'], table=r['table'], aisle=aisle))
    return out

def seat(S, high=0.0, wing=False):
    """One seat facing +x, its spot on the floor at the origin: a cushion, a back leaning back, a headrest and its
    cover, the frame and leg under it. `high` makes the back taller (an intercity seat's), `wing` gives the headrest
    wings."""
    sw = S['seatW'] - 0.03; cy = 0.47  # src/sim/units.ts CUSHION
    obs = []
    LIV = S['livery']
    def rbox(cx, cy_, cz, w, h, d, r, name, tilt=0.0, pivot=None):
        bpy.ops.mesh.primitive_cube_add(size=1)
        ob = bpy.context.active_object; ob.scale = (w, d, h)
        bpy.ops.object.transform_apply(scale=True)
        bv = ob.modifiers.new('b', 'BEVEL'); bv.width = r; bv.segments = 1; bv.limit_method = 'NONE'
        bpy.ops.object.modifier_apply(modifier='b')
        ob.data.materials.append(mat(name))
        M = Matrix.Translation((cx, -cz, cy_))
        if tilt:
            px, py = pivot
            M = Matrix.Translation((px, 0, py)) @ Matrix.Rotation(tilt, 4, 'Y') @ Matrix.Translation((-px, 0, -py)) @ M
        ob.matrix_world = M
        obs.append(ob)
    bx = -0.27
    rbox(0.01, cy - 0.045, 0, 0.48, 0.1, sw, 0.035, LIV['seat'])
    rbox(bx, cy + 0.3 + high / 2, 0, 0.11, 0.64 + high, sw, 0.04, LIV['seat'], tilt=-0.2, pivot=(bx, cy))
    rbox(bx - 0.005, cy + 0.71 + high, 0, 0.13, 0.22, sw - 0.03, 0.05, LIV['seat'], tilt=-0.2, pivot=(bx, cy))
    rbox(bx + 0.066, cy + 0.71 + high, 0, 0.02, 0.17, sw - 0.09, 0.006, LIV['seatHead'], tilt=-0.2, pivot=(bx, cy))
    if wing:
        for z in (-1, 1): rbox(bx + 0.03, cy + 0.71 + high, z * (sw / 2 - 0.02), 0.12, 0.2, 0.05, 0.02, LIV['seat'], tilt=-0.2, pivot=(bx, cy))
    rbox(0.0, 0.21, 0, 0.4, 0.3, 0.08, 0.01, 'cabin-rubber')   # the frame and leg under it
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.object.join(); ob = bpy.context.active_object
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    ob.name = ob.data.name = 'seat'
    for p in ob.data.polygons: p.use_smooth = True
    ob.data.set_sharp_from_angle(angle=math.radians(50))
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.cube_project(cube_size=0.5); bpy.ops.object.mode_set(mode='OBJECT')
    return ob

def table():
    """A table one metre across (the page scales it to the bay), on its leg."""
    t = Part()
    t.box(-0.27, 0.27, 0.72, 0.75, -0.5, 0.5, 'cabin-table'); t.box(-0.27, 0.27, 0.705, 0.72, -0.5, 0.5, 'cabin-trim')
    t.box(-0.04, 0.04, 0, 0.705, -0.04, 0.04, 'cabin-rubber')
    return t.build('table', smooth=30)

def bogie(shell, bx, wheel=0.42, base=2.6, gauge=1.435, frame=1.0, skirt=None):
    """A two-axle bogie at bx: the side frames, the transom, the bolster with its air springs, the wheelsets and
    axleboxes. `wheel` the wheel's radius, `base` the wheelbase, `gauge` the track's; a skirt over the side frames
    where the unit has one (its colour)."""
    g = gauge / 2 + 0.0275; w = base / 2; fz = max(frame, g + 0.2); hb = wheel + 0.08
    shell.box(bx - w - 0.25, bx + w + 0.25, hb, hb + 0.22, -fz, -fz + 0.12, 'bogie'); shell.box(bx - w - 0.25, bx + w + 0.25, hb, hb + 0.22, fz - 0.12, fz, 'bogie')
    shell.box(bx - 0.3, bx + 0.3, hb + 0.05, hb + 0.25, -fz + 0.05, fz - 0.05, 'bogie')       # the transom
    shell.box(bx - 0.9, bx + 0.9, hb + 0.24, hb + 0.34, -fz - 0.05, fz + 0.05, 'underframe')  # the bolster
    for z in (-1.0, 1.0): shell.cyl((bx, hb + 0.29, z * (fz - 0.05)), 'z', 0.2, 0.12, 'cabin-rubber', n=10)
    for x in (-w, w):
        for z in (-g, g):
            shell.cyl((bx + x, wheel, z), 'z', wheel, 0.11, 'bogie', n=14)
            shell.cyl((bx + x, wheel, z * 1.25), 'z', 0.1, 0.14, 'underframe', n=8)   # the axlebox
        shell.cyl((bx + x, wheel, 0), 'z', 0.07, gauge - 0.035, 'bogie', n=6, caps=False)  # the axle
        for z in (-fz + 0.06, fz - 0.06): shell.box(bx + x * 0.7 - 0.08, bx + x * 0.7 + 0.08, hb + 0.1, hb + 0.36, z - 0.07, z + 0.07, 'cabin-rubber')
    if skirt:
        for s in (-1, 1): shell.box(bx - w - 0.5, bx + w + 0.5, hb + 0.05, hb + 0.42, *(sorted([s * (fz + 0.06), s * (fz + 0.1)])), skirt)

def pantograph(shell, x, top, reach=1.55, head=0.85, z=0.0, folded=False):
    """A single-arm pantograph on its insulators at x on the roof (top its height), its knee towards +x, the collector
    head `head` either side; lowered where `folded`."""
    pc = 'pantograph'
    shell.box(x - 1.0, x + 1.0, top - 0.04, top + 0.08, z - 0.6, z + 0.6, 'roof-gear')                   # the well's plate
    for zz in (z - 0.45, z + 0.45):
        for xx in (x - 0.8, x + 0.8): shell.box(xx - 0.05, xx + 0.05, top + 0.08, top + 0.26, zz - 0.05, zz + 0.05, 'roof-gear')   # insulators
        shell.box(x - 0.9, x + 0.9, top + 0.26, top + 0.31, zz - 0.04, zz + 0.04, pc)                  # the base frame
    k = 0.35 if folded else 1.0
    knee, tip = (x + 0.5 + 0.6 * (1 - k), top + 0.3 + 0.65 * k), (x - 0.25 - 0.9 * (1 - k), top + 0.3 + (reach - 0.3) * k)
    for zz in (z - 0.3, z + 0.3): shell.arm((x - 0.7, top + 0.3, zz), (knee[0], knee[1], z + (zz - z) * 0.4), 0.035, pc)   # the lower arms
    for zz in (z - 0.1, z + 0.1): shell.arm((knee[0], knee[1], zz), (tip[0], tip[1], zz), 0.025, pc)                  # the upper arm
    shell.box(tip[0] - 0.17, tip[0] + 0.17, tip[1] - 0.02, tip[1] + 0.05, z - head, z + head, pc)                     # the collector head
    shell.box(tip[0] - 0.15, tip[0] + 0.15, tip[1] + 0.05, tip[1] + 0.07, z - head + 0.1, z + head - 0.1, 'roof-gear')

def cases(shell, under, depth_scale, hw, spans_):
    """The underframe's equipment cases between the bogies: (x0, x1, depth) each, under the solebar at `under`."""
    for x0, x1, d in spans_:
        d *= depth_scale
        shell.box(x0, x1, under - d, under, -hw + 0.28, hw - 0.28, 'underframe')
        shell.box(x0 + 0.08, x1 - 0.08, under - d * 0.7, under - 0.06, -hw + 0.26, hw - 0.26, 'bogie')

META = {}   # what the page and the sim read of the model beyond its parts (tools/models/build.mjs: src/data/models.json)

def cab_door(inside, glass, x, fl, top, iw, car, depth=0.8, wall=None):
    """The cab's back wall at a driving car's front, its saloon face at x (the cab at +x), by rule for every unit: a
    door in it with a window at eye height, glazed, and beyond it the cab, lined dark (cab-inside) DEPTH m deep, a
    closed box inside the nose, so the window shows a cab and never the shell's own inside. Returns the door's frame,
    built as the part cab-door, by which the page finds where the door is; and notes, for the sim, how far the wall
    stands in from the car's end (META cabWall: Walk the train's end spot stands in front of it). IW the inside's
    half-width at TOP; WALL, where given, draws the wall's pieces as the unit's own walls across the car are drawn."""
    t, dw, w0, w1 = 0.06, 0.5, fl + 0.9, fl + 1.8
    a, b = x, x + t
    wall = wall or (lambda part, *box: part.box(*box))   # (a unit's own, where its sides lean in: clipped to them)
    wall(inside, a, b, fl, top, -iw, -dw, 'cabin-wall'); wall(inside, a, b, fl, top, dw, iw, 'cabin-wall')
    wall(inside, a, b, fl + 2.0, top, -dw, dw, 'cabin-wall')
    frame = Part()
    frame.box(a - 0.01, b - 0.01, fl, w0, -dw, dw, 'cabin-trim'); frame.box(a - 0.01, b - 0.01, w1, fl + 2.0, -dw, dw, 'cabin-trim')
    for z0, z1 in ((-dw, -dw + 0.08), (dw - 0.08, dw)): frame.box(a - 0.01, b - 0.01, w0, w1, z0, z1, 'cabin-trim')
    glass.box(a + 0.02, b - 0.02, w0, w1, -dw + 0.08, dw - 0.08, 'glass')
    # the cab beyond: floor, roof, sides and front, each a slab, dark
    c0, c1, cw = b, b + depth, iw - 0.25
    inside.box(c0, c1, fl - 0.02, fl, -cw, cw, 'cab-inside'); inside.box(c0, c1, fl + 2.0, fl + 2.02, -cw, cw, 'cab-inside')
    for s in (-1, 1): inside.box(c0, c1, fl, fl + 2.0, *(sorted([s * cw, s * (cw - 0.02)])), 'cab-inside')
    inside.box(c1 - 0.02, c1, fl, fl + 2.0, -cw, cw, 'cab-inside')
    META['cabWall'] = round(car / 2 - x, 3)
    return frame

def export(model, out, note):
    """Every part to one glTF, its note on each; prints the triangles each part has; the model's META beside it."""
    if META: json.dump(META, open(os.path.splitext(out)[0] + '.meta.json', 'w'))
    for o in model: o['note'] = note
    bpy.ops.object.select_all(action='DESELECT')
    for o in model: o.select_set(True)
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                              export_extras=True, export_cameras=False, export_lights=False, export_materials='EXPORT')
    tris = {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in model}
    print('  triangles: ' + ', '.join(f'{k} {v}' for k, v in tris.items()))

def clear():
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    for m in list(bpy.data.meshes): bpy.data.meshes.remove(m)
    for m in list(bpy.data.materials): bpy.data.materials.remove(m)
    MATS.clear()

def G2B(x, y, z): return Matrix.Translation((x, -z, y))

def render(S, model, out, samples, views, pans=(), gauge=1.435, ground=(0.16, 0.2, 0.12, 1), sun=(35, 140)):
    """The unit assembled on a stretch of track in daylight, rendered from each view: name -> (eye, look, lens), in
    Blender's frame (x along the train, -y the right side, z up). `pans` the cars (0 the rear) drawn with the 'pan-'
    parts, where the unit has them."""
    def inst(src, M, name):
        o = bpy.data.objects.new(name, src.data); o.matrix_world = M; bpy.context.scene.collection.objects.link(o); return o
    by = {o.name: o for o in model}
    for o in model: o.hide_render = True
    L, ENT, HW, FL, DOORW, LEAVES = S['car'], S['entry'], S['halfW'], S['floor'], S['doorW'], S['leaves']
    for k in range(S['cars']):
        mid = (k - (S['cars'] - 1) / 2) * L
        cabk = -1 if k == 0 else 1 if k == S['cars'] - 1 else 0
        turn = Matrix.Rotation(math.pi, 4, 'Z') if cabk == -1 else Matrix.Identity(4)
        pre = 'cab' if cabk else 'pan' if k in pans else 'mid'
        names = ['shell', 'inside', 'glass', 'lights'] + (['head' if cabk == 1 else 'tail'] if cabk else [])
        for n in names: inst(by[f'{pre}-{n}'], G2B(mid, 0, 0) @ turn, f'car{k}.{n}')
        for d in S['doors']:
            for s in (-1, 1):
                for l in range(LEAVES):
                    x = d + ((-1 if l == 0 else 1) * DOORW / LEAVES / 2 if LEAVES > 1 else 0)
                    M = G2B(mid + x, ENT, s * (HW - 0.035)) @ (Matrix.Rotation(math.pi, 4, 'Z') if s < 0 else Matrix.Identity(4))
                    inst(by['door-leaf'], M, 'leaf'); inst(by['door-pane'], M, 'pane')
        for st in seats_of(S, k):
            M = G2B(mid + st['u'], FL, st['v']) @ (Matrix.Rotation(math.pi, 4, 'Z') if st['facing'] < 0 else Matrix.Identity(4))
            inst(by['seat'], M, 'seat')
    scn = bpy.context.scene
    trk = Part(); n = S['cars'] * L / 2 + 30; rz = gauge / 2
    trk.box(-n, n, -0.35, -0.02, -2.2, 2.2, 'underframe')
    x = -n
    while x < n: trk.box(x, x + 0.25, -0.02, 0.0, -rz - 0.58, rz + 0.58, 'cabin-trim'); x += 0.65
    for z in (-rz, rz): trk.box(-n, n, 0.0, 0.16, z - 0.035, z + 0.035, 'roof-gear')
    trk.box(-n - 200, n + 200, -0.6, -0.35, -200, 200, 'ground')
    trk.build('track')
    MATS['ground'].node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = ground
    scn.render.engine = 'CYCLES'; scn.cycles.samples = samples; scn.cycles.use_denoising = True
    try: scn.cycles.device = 'CPU'
    except Exception: pass
    scn.render.resolution_x, scn.render.resolution_y = 1600, 900
    scn.view_settings.view_transform = 'Standard'; scn.view_settings.exposure = -0.9
    w = bpy.data.worlds.new('sky'); scn.world = w; w.use_nodes = True
    sky = w.node_tree.nodes.new('ShaderNodeTexSky')
    try: sky.sky_type = 'NISHITA'
    except Exception: pass
    try: sky.sun_elevation = math.radians(sun[0]); sky.sun_rotation = math.radians(sun[1])
    except Exception: pass
    w.node_tree.links.new(sky.outputs[0], w.node_tree.nodes['Background'].inputs[0])
    w.node_tree.nodes['Background'].inputs[1].default_value = 0.18
    sn = bpy.data.lights.new('sun', 'SUN'); sn.energy = 2.6; sn.angle = math.radians(2)
    so = bpy.data.objects.new('sun', sn); so.rotation_euler = (math.radians(90 - sun[0] + 5), 0, math.radians(sun[1])); scn.collection.objects.link(so)
    cam = bpy.data.cameras.new('cam'); co = bpy.data.objects.new('cam', cam); scn.collection.objects.link(co); scn.camera = co
    os.makedirs(out, exist_ok=True)
    for name, (eye, look, lens) in views.items():
        co.location = eye
        d = Vector(look) - Vector(eye); co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        cam.lens = lens
        scn.render.filepath = os.path.join(out, f'{name}.png')
        bpy.ops.render.render(write_still=True)
        print('  rendered ' + scn.render.filepath)
