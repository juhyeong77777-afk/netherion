# 생성된 아포크리온 GLB를 게임용으로 다듬는다: 크기·방향·바닥 맞춤, 면 수 줄이기, 용 뼈대 가중치(몸·머리·촉수 6개 뿌리/끝), 텍스처 PNG 저장.
# 실행: blender -b --python erebos_glb.py -- <입력.glb> <출력 폴더> [높이=2.4] [회전도=0]
import sys, os, math, json
import bpy, bmesh
from mathutils import Vector, Matrix
args = sys.argv[sys.argv.index('--') + 1:]
inp, out = args[0], args[1]
H = float(args[2]) if len(args) > 2 else 2.4
ROT = float(args[3]) if len(args) > 3 else 0.0
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=inp)
objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
for o in bpy.context.scene.objects: o.select_set(False)
for o in objs: o.select_set(True)
bpy.context.view_layer.objects.active = objs[0]
if len(objs) > 1: bpy.ops.object.join()
o = bpy.context.view_layer.objects.active
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
if ROT:
    o.rotation_euler = (0, 0, math.radians(ROT)); bpy.ops.object.transform_apply(rotation=True)
# 크기·위치: 블렌더 z가 위. 높이 H, 바닥 z=0, 가운데 x=y=0
vs = [o.matrix_world @ v.co for v in o.data.vertices]
mn = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs))); mx = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
s = H / (mx.z - mn.z)
o.data.transform(Matrix.Translation((-(mn.x + mx.x) / 2, -(mn.y + mx.y) / 2, -mn.z)))
o.data.transform(Matrix.Scale(s, 4))
tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
print('IMPORTED', len(o.data.vertices), 'verts', tris, 'tris', 'bbox', [round(x * s, 3) for x in (mx - mn)])
if tris > 48000:
    d = o.modifiers.new('dec', 'DECIMATE'); d.ratio = 46000 / tris
    bpy.ops.object.modifier_apply(modifier='dec')
# 텍스처 저장
tex_name = None
for m in o.data.materials:
    if not m or not m.use_nodes: continue
    for n in m.node_tree.nodes:
        if n.type == 'TEX_IMAGE' and n.image:
            img = n.image; tex_name = 'erebos_tex.png'
            img.filepath_raw = os.path.join(out, tex_name); img.file_format = 'PNG'
            try: img.save()
            except Exception:
                img.save_render(os.path.join(out, tex_name))
            break
    if tex_name: break
print('TEXTURE', tex_name)

def sstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)

me = o.data; me.calc_loop_triangles()
uvl = me.uv_layers.active
G = lambda v: (v.x, v.z, -v.y)   # 블렌더 → 게임
verts = [G(v.co) for v in me.vertices]
# 몸 폭: 높이 .3~.9 구간에서 중심 근처 정점들의 |x| 분포로 추정
ys = sorted(abs(p[0]) for p in verts if 1.0 < p[1] < 1.4)
body_half = ys[int(len(ys) * .85)] if ys else .45
print('BODY_HALF', round(body_half, 3))
def tent_class(p):
    x, y, z = p
    d = math.hypot(x, z)
    if y > 1.05 or abs(x) < body_half * .95: return None
    s = -1 if x < 0 else 1
    a = math.atan2(z, abs(x))      # 앞(+) / 뒤(-)
    j = 2 if a > .35 else 0 if a < -.35 else 1
    return s, j, d
classes = [tent_class(p) for p in verts]
# 촉수마다 뿌리·끝 기준점(게임 포즈의 회전 중심)
piv = {}
for (p, c) in zip(verts, classes):
    if not c: continue
    s, j, d = c; k = (0 if s < 0 else 3) + j
    e = piv.setdefault(k, {'root': [0, 0, 0, 0], 'mid': [0, 0, 0, 0], 'dmin': 9, 'dmax': 0})
    e['dmin'] = min(e['dmin'], d); e['dmax'] = max(e['dmax'], d)
for (p, c) in zip(verts, classes):
    if not c: continue
    s, j, d = c; k = (0 if s < 0 else 3) + j; e = piv[k]
    t = (d - e['dmin']) / max(.01, e['dmax'] - e['dmin'])
    for key, lo, hi in (('root', 0, .12), ('mid', .42, .55)):
        if lo <= t <= hi:
            a = e[key]; a[0] += p[0]; a[1] += p[1]; a[2] += p[2]; a[3] += 1
pivots = {}
for k, e in piv.items():
    r, m_ = e['root'], e['mid']
    pivots[k] = {'root': [r[i] / max(1, r[3]) for i in range(3)], 'mid': [m_[i] / max(1, m_[3]) for i in range(3)], 'dmin': e['dmin'], 'dmax': e['dmax']}
print('PIVOTS', {k: (round(v['dmin'], 2), round(v['dmax'], 2)) for k, v in pivots.items()})

def weight(p, c):
    x, y, z = p
    if c:
        s, j, d = c; k = (0 if s < 0 else 3) + j; e = pivots[k]
        t = (d - e['dmin']) / max(.01, e['dmax'] - e['dmin'])
        base, tip = 10 + k, 3 + k
        if t < .45: return (0, base, sstep(0, .2, t))
        return (base, tip, sstep(.45, .75, t))
    if y > 1.55 and abs(x) < .5: return (0, 1, sstep(1.55, 1.75, y))
    return (0, 0, 0)

g = {'p': [], 'n': [], 'uv': [], 'j': [], 'w': [], 'mat': {'color': [1, 1, 1], 'metal': .15, 'rough': .6, 'emit': [0, 0, 0], 'strength': 0}}
for tri in me.loop_triangles:
    for li in tri.loops:
        vi = me.loops[li].vertex_index; v = me.vertices[vi]; p = verts[vi]
        n = v.normal if tri.use_smooth else me.loops[li].normal
        g['p'] += [round(x, 5) for x in p]; g['n'] += [round(n.x, 4), round(n.z, 4), round(-n.y, 4)]
        if uvl:
            u = uvl.data[li].uv; g['uv'] += [round(u.x, 5), round(1 - u.y, 5)]
        j0, j1, w = weight(p, classes[vi]); g['j'] += [j0, j1]; g['w'].append(round(w, 3))
if not uvl: del g['uv']
os.makedirs(out, exist_ok=True)
json.dump({'groups': {'skin': g}, 'texture': tex_name, 'pivots': pivots}, open(os.path.join(out, 'erebos_tex.json'), 'w'))
print('DUMPED', len(g['w']) // 3, 'tris')
# 미리보기
sc = bpy.context.scene
sc.render.engine = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items] else 'BLENDER_EEVEE'
sc.render.resolution_x = sc.render.resolution_y = 640
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[1].default_value = 1.0
L = bpy.data.lights.new('k', 'SUN'); L.energy = 3; lo = bpy.data.objects.new('k', L); lo.rotation_euler = (math.radians(50), 0, math.radians(-30)); sc.collection.objects.link(lo)
cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.ortho_scale = H * 1.5
co = bpy.data.objects.new('cam', cam); sc.collection.objects.link(co); sc.camera = co
for nm, ang in (('front', 0), ('side', 90), ('q', 35)):
    a = math.radians(ang); co.location = (math.sin(a) * 8, -math.cos(a) * 8, H * .5); co.rotation_euler = (math.radians(90), 0, a)
    sc.render.filepath = os.path.join(out, f'erebos_tex_{nm}.png'); bpy.ops.render.render(write_still=True)
