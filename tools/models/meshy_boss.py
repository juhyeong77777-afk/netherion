# Meshy로 만든 보스 GLB(뼈대 없음)를 게임용으로 다듬는다.
# 크기·바닥 맞춤, 면 수 줄이기, 텍스처 JPG 저장, 정점마다 게임 뼈대 번호와 가중치를 자동으로 매긴다.
# 실행: blender -b --python meshy_boss.py -- <입력.glb> <출력 폴더> <이름> <human|dragon> [높이] [회전도]
import sys, os, math, json
import bpy
from mathutils import Vector, Matrix
args = sys.argv[sys.argv.index('--') + 1:]
inp, out, name, mode = args[0], args[1], args[2], args[3]
H = float(args[4]) if len(args) > 4 else (1.85 if mode == 'human' else 2.4)
ROT = float(args[5]) if len(args) > 5 else 0.0
TRIS = 30000
os.makedirs(out, exist_ok=True)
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
vs = [v.co.copy() for v in o.data.vertices]
mn = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs))); mx = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
s = H / (mx.z - mn.z)
o.data.transform(Matrix.Translation((-(mn.x + mx.x) / 2, -(mn.y + mx.y) / 2, -mn.z)))
o.data.transform(Matrix.Scale(s, 4))
tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
if tris > TRIS:
    d = o.modifiers.new('dec', 'DECIMATE'); d.ratio = TRIS / tris
    bpy.ops.object.modifier_apply(modifier='dec')
# 텍스처: 1024 JPG
tex_name = None
for m in o.data.materials:
    if not m or not m.use_nodes: continue
    for n in m.node_tree.nodes:
        if n.type == 'TEX_IMAGE' and n.image and n.outputs[0].links and any(l.to_socket.name == 'Base Color' for l in n.outputs[0].links):
            img = n.image
            if max(img.size) > 1024: img.scale(1024, 1024)
            tex_name = name + '_tex.jpg'
            sc = bpy.context.scene; sc.render.image_settings.file_format = 'JPEG'; sc.render.image_settings.quality = 86
            img.save_render(os.path.join(out, tex_name))
            break
    if tex_name: break
print('TEXTURE', tex_name)

def sstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)
def seg(p, a, b):
    ax, ay, az = a; bx, by, bz = b; dx, dy, dz = bx - ax, by - ay, bz - az
    L = dx * dx + dy * dy + dz * dz or 1e-6
    t = max(0, min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy + (p[2] - az) * dz) / L))
    return math.dist(p, (ax + dx * t, ay + dy * t, az + dz * t))

me = o.data; me.calc_loop_triangles(); uvl = me.uv_layers.active
G = lambda v: (v.x, v.z, -v.y)   # 블렌더 → 게임 (x 오른쪽, y 위, z 앞)
verts = [G(v.co) for v in me.vertices]

if mode == 'human':
    k = H / 1.85
    B = [[0,0,0],[0,.91,0],[0,1.15,0],[0,1.66,0],[-.24,1.50,0],[-.36,1.28,0],[-.45,1.06,.04],[.24,1.50,0],[.36,1.28,0],[.45,1.06,.04],
         [-.16,.91,0],[-.18,.48,0],[.16,.91,0],[.18,.48,0],[0,1.34,-.1],[-.29,1.52,-.06],[.29,1.52,-.06]]
    B = [[x * k, y * k, z * k] for x, y, z in B]
    # 팔 위치: 어깨 높이 아래에서 몸 바깥쪽으로 가장 멀리 나간 정점 쪽으로 손을 옮긴다
    for side, (u, f, h) in ((-1, (4, 5, 6)), (1, (7, 8, 9))):
        cand = [p for p in verts if p[0] * side > .3 * k and .55 * k < p[1] < 1.55 * k]
        if len(cand) > 30:
            far = sorted(cand, key=lambda p: p[0] * side)[-max(5, len(cand) // 40):]
            hx = sum(p[0] for p in far) / len(far); hy = sum(p[1] for p in far) / len(far); hz = sum(p[2] for p in far) / len(far)
            if not (.7 * k < hy < 1.4 * k and abs(hx) < .9 * k and abs(hz) < .3 * k): continue  # 망토 끝 등은 손으로 보지 않는다
            B[h] = [hx, hy, hz]; B[f] = [(B[u][0] + hx) / 2, (B[u][1] + hy) / 2 + .03 * k, (B[u][2] + hz) / 2]
    # 날개: 등 뒤 높은 곳에 정점이 많으면 날개가 있다고 본다
    back = [p for p in verts if p[2] < -.22 * k and p[1] > 1.15 * k and abs(p[0]) > .2 * k]
    wings = len(back) > len(verts) * .04
    SEG = {1: (B[1], B[2]), 2: (B[2], [0, 1.52 * k, 0]), 3: ([0, 1.55 * k, 0], [0, 2.2 * k, 0]),
           4: (B[4], B[5]), 5: (B[5], B[6]), 6: (B[6], [B[6][0] * 1.08, B[6][1] - .15 * k, B[6][2]]),
           7: (B[7], B[8]), 8: (B[8], B[9]), 9: (B[9], [B[9][0] * 1.08, B[9][1] - .15 * k, B[9][2]]),
           10: (B[10], B[11]), 11: (B[11], [B[11][0], 0, B[11][2]]), 12: (B[12], B[13]), 13: (B[13], [B[13][0], 0, B[13][2]])}
    # 부드러운 가중치: 망토·날개·넓은 옷자락이 팔·다리에 끌려 늘어나지 않도록, 몸통 뼈와 섞어서 움직임 폭을 줄인다
    ARM = {4, 5, 6, 7, 8, 9}; LEG = {10, 11, 12, 13}
    def weight(p):
        x, y, z = p
        if wings and z < -.18 * k and y > 1.1 * k and abs(x) > .18 * k:
            return (2, 15 if x < 0 else 16, .65 * sstep(.18 * k, .45 * k, abs(x)))
        if y > 1.5 * k and abs(x) < .2 * k:
            return (2, 3, sstep(1.5 * k, 1.62 * k, y))
        if z < -.16 * k and .35 * k < y < 1.45 * k and abs(x) < .4 * k:
            return (2, 14, .5 * sstep(-.16 * k, -.3 * k, z))
        ds = sorted((seg(p, a, b), j) for j, (a, b) in SEG.items())
        d0, j0 = ds[0]
        if j0 in ARM:
            # 팔 가까이의 정점만 팔을 따르고, 멀수록(망토 등) 몸통에 붙는다
            near = 1 - sstep(.09 * k, .22 * k, d0)
            return (2, j0, round(.85 * near, 3))
        if j0 in LEG:
            if abs(x) < .05 * k: return (1, j0, .2)
            near = 1 - sstep(.1 * k, .25 * k, d0)
            return (1, j0, round(.9 * near, 3))
        return (1, 2, round(sstep(.95 * k, 1.25 * k, y), 3))
    print('WINGS', wings, 'HANDS', [round(c, 2) for c in B[6] + B[9]])
else:
    # 용 뼈대: 0 몸통, 1 목·머리, 2 아래턱, 3 꼬리, 4/5 왼·오른 날개, 6 왼뒷다리, 7 왼앞다리, 8 오른뒷다리, 9 오른앞다리
    zs = sorted(p[2] for p in verts); zf, zb = zs[int(len(zs) * .97)], zs[int(len(zs) * .03)]
    ys = sorted(p[1] for p in verts); ytop = ys[int(len(ys) * .98)]
    core = sorted(abs(p[0]) for p in verts if abs(p[2]) < (zf - zb) * .15 and p[1] < H * .6)
    bh = core[int(len(core) * .7)] if core else .4
    def weight(p):
        x, y, z = p
        if abs(x) > bh * 1.5 and y > H * .35:
            return (0, 4 if x < 0 else 5, sstep(bh * 1.4, bh * 2.4, abs(x)))
        if z > zf - (zf - zb) * .3 and y > H * .35:
            t = sstep(zf - (zf - zb) * .32, zf - (zf - zb) * .18, z)
            jaw = y < H * .55 and z > zf - (zf - zb) * .12
            return (0, 2 if jaw else 1, t)
        if z < zb + (zf - zb) * .38:
            return (0, 3, sstep(zb + (zf - zb) * .4, zb + (zf - zb) * .2, z))
        if y < H * .32 and abs(x) > bh * .3:
            front = z > (zf + zb) / 2
            j = (7 if front else 6) if x < 0 else (9 if front else 8)
            return (0, j, sstep(H * .32, H * .18, y))
        return (0, 0, 0)
    print('DRAGON', 'zf', round(zf, 2), 'zb', round(zb, 2), 'body', round(bh, 2))

g = {'p': [], 'n': [], 'uv': [], 'j': [], 'w': [], 'mat': {'color': [1, 1, 1], 'metal': .1, 'rough': .65, 'emit': [0, 0, 0], 'strength': 0}}
W = [weight(p) for p in verts]
for tri in me.loop_triangles:
    for li in tri.loops:
        vi = me.loops[li].vertex_index; v = me.vertices[vi]; p = verts[vi]
        n = v.normal if tri.use_smooth else me.loops[li].normal
        g['p'] += [round(c, 4) for c in p]; g['n'] += [round(n.x, 3), round(n.z, 3), round(-n.y, 3)]
        if uvl:
            u = uvl.data[li].uv; g['uv'] += [round(u.x, 4), round(1 - u.y, 4)]
        j0, j1, w = W[vi]; g['j'] += [j0, j1]; g['w'].append(w)
if not uvl or not tex_name: del g['uv']
json.dump({'groups': {'skin': g}, 'texture': tex_name}, open(os.path.join(out, name + '.json'), 'w'))
print('DUMPED', name, len(g['w']) // 3, 'tris')
