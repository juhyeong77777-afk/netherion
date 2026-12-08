# 용 모델 도구 (블렌더 파이썬). 게임 좌표(x 오른쪽, y 위, z 앞)로 만들고, 게임의 용 뼈대 번호로 가중치를 매겨 내보낸다.
# 용 뼈대(게임 dragonPose): 0 몸통, 1 목·머리, 2 아래턱, 3 꼬리, 4/5 왼·오른 날개, 6 왼뒷다리, 7 왼앞다리, 8 오른뒷다리, 9 오른앞다리
import bpy, bmesh, json, math, random, base64, struct
from mathutils import Vector
import kit
from kit import P, mat, MATS

def skin_body(name, verts, edges, radii, m, subd=2):
    """정점·간선 골격에 스킨 모디파이어를 씌워 이음매 없는 유기적 몸을 만든다. radii: (가로, 세로) 반지름."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(P(*v)) for v in verts], edges, [])
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o; o.select_set(True)
    sk = o.modifiers.new('skin', 'SKIN'); sk.use_smooth_shade = True
    for i, r in enumerate(radii):
        rx, ry = r if isinstance(r, (tuple, list)) else (r, r)
        o.data.skin_vertices[0].data[i].radius = (rx, ry)
    o.data.skin_vertices[0].data[0].use_root = True
    if subd:
        s = o.modifiers.new('sub', 'SUBSURF'); s.levels = subd; s.render_levels = subd
    o.data.materials.append(m)
    return o

def apply_all(o):
    bpy.context.view_layer.objects.active = o
    for md in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=md.name)
    return o

def plates(src, m, gap=.82, lift=.012, thick=.035, seed=3, keep=1.0, minz=None):
    """몸 표면을 조각내 두꺼운 바위 갑판으로 덮는다. 조각 사이 틈으로 속 재질(용암)이 보인다."""
    random.seed(seed)
    bm = bmesh.new(); bm.from_mesh(src.data); bm.transform(src.matrix_world)
    out = bmesh.new()
    for f in bm.faces:
        if random.random() > keep: continue
        c = f.calc_center_median(); n = f.normal
        if minz is not None and c.z < minz: continue
        g = gap * random.uniform(.9, 1.04)
        vs = [out.verts.new(c + (v.co - c) * g + n * lift) for v in f.verts]
        try: out.faces.new(vs)
        except ValueError: pass
    me = bpy.data.meshes.new('plates'); out.to_mesh(me); out.free(); bm.free()
    o = bpy.data.objects.new('plates', me); bpy.context.collection.objects.link(o)
    sd = o.modifiers.new('sol', 'SOLIDIFY'); sd.thickness = thick; sd.offset = 1
    bv = o.modifiers.new('bev', 'BEVEL'); bv.width = thick * .35; bv.segments = 1
    o.data.materials.append(m)
    for p in o.data.polygons: p.use_smooth = False
    return o

def tag(o, fn):
    o['wfn'] = fn
    return o

def dump(path, weight):
    """평가된 메시를 재질별로 모아 base64(Float32 위치·법선, 관절 2개·가중치)로 내보낸다. weight(p, tagname) -> (j0, j1, w)."""
    dg = bpy.context.evaluated_depsgraph_get()
    groups = {}
    for o in [o for o in bpy.context.scene.objects if o.type == 'MESH']:
        ev = o.evaluated_get(dg); me = ev.to_mesh(); me.calc_loop_triangles()
        mw = o.matrix_world; nm = mw.to_3x3().inverted_safe().transposed(); flip = mw.determinant() < 0
        fn = o.get('wfn', 'body')
        for tri in me.loop_triangles:
            mname = me.materials[tri.material_index].name if me.materials else 'default'
            g = groups.setdefault(mname, {'p': [], 'n': [], 'j': [], 'w': [], 'mat': bpy.data.materials[mname]['nth'].to_dict()})
            loops = list(tri.loops)[::-1] if flip else list(tri.loops)
            for li in loops:
                v = me.vertices[me.loops[li].vertex_index]
                w = mw @ v.co
                nn = (nm @ (v.normal if tri.use_smooth else me.loops[li].normal)).normalized()
                gp = (w.x, w.z, -w.y)
                g['p'] += gp; g['n'] += (nn.x, nn.z, -nn.y)
                j0, j1, ww = weight(gp, fn)
                g['j'] += (j0, j1); g['w'].append(ww)
        ev.to_mesh_clear()
    out = {}
    for k, g in groups.items():
        out[k] = {'mat': g['mat'], 'count': len(g['w']),
                  'p': base64.b64encode(struct.pack('<%df' % len(g['p']), *g['p'])).decode(),
                  'n': base64.b64encode(struct.pack('<%df' % len(g['n']), *[round(x, 3) for x in g['n']])).decode(),
                  'j': base64.b64encode(bytes(g['j'])).decode(),
                  'w': base64.b64encode(bytes(int(max(0, min(1, x)) * 255) for x in g['w'])).decode()}
    json.dump(out, open(path, 'w'))
    print('DUMPED', path, {k: v['count'] // 3 for k, v in out.items()}, 'tris', sum(v['count'] for v in out.values()) // 3)

def sstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)
