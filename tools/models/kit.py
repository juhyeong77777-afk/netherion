# Netherion 모델 도구 (블렌더 파이썬). 게임 좌표(x 오른쪽, y 위, z 앞)로 만들고 블렌더 좌표로 바꿔 놓는다.
# 각 부품은 뼈 하나(관절 번호 0~16)에 붙는다. dump()가 평가된 메시를 JSON으로 내보내면 build_glb.js가 GLB를 만든다.
import bpy, bmesh, json, math, random
from mathutils import Vector, Matrix

J = {'root': 0, 'pelvis': 1, 'spine': 2, 'head': 3, 'uarmL': 4, 'farmL': 5, 'handL': 6, 'uarmR': 7, 'farmR': 8, 'handR': 9,
     'thighL': 10, 'shinL': 11, 'thighR': 12, 'shinR': 13, 'cape': 14, 'wingL': 15, 'wingR': 16}
B = [[0,0,0],[0,.91,0],[0,1.15,0],[0,1.66,0],[-.24,1.50,0],[-.36,1.28,0],[-.45,1.06,.04],[.24,1.50,0],[.36,1.28,0],[.45,1.06,.04],
     [-.16,.91,0],[-.18,.48,0],[.16,.91,0],[.18,.48,0],[0,1.34,-.1],[-.29,1.52,-.06],[.29,1.52,-.06]]

def P(x, y, z):  # 게임 → 블렌더
    return Vector((x, -z, y))

MATS = {}
def mat(name, color, metal=.1, rough=.6, emit=None, strength=1.0):
    if name in MATS: return MATS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    c = [int(color[i:i+2], 16) / 255 for i in (1, 3, 5)]
    lin = [x ** 2.2 for x in c]
    b.inputs['Base Color'].default_value = (*lin, 1)
    b.inputs['Metallic'].default_value = metal; b.inputs['Roughness'].default_value = rough
    if emit:
        e = [int(emit[i:i+2], 16) / 255 for i in (1, 3, 5)]
        b.inputs['Emission Color'].default_value = (*[x ** 2.2 for x in e], 1); b.inputs['Emission Strength'].default_value = strength
    m['nth'] = {'color': lin, 'metal': metal, 'rough': rough, 'emit': ([x ** 2.2 for x in e] if emit else [0, 0, 0]), 'strength': strength}
    MATS[name] = m; return m

def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear()

def _finish(o, m, bone, bevel=0, seg=2, subd=0, smooth=True):
    o.data.materials.append(m); o['bone'] = bone
    if bevel:
        md = o.modifiers.new('bev', 'BEVEL'); md.width = bevel; md.segments = seg; md.limit_method = 'ANGLE'
    if subd:
        md = o.modifiers.new('sub', 'SUBSURF'); md.levels = subd; md.render_levels = subd
    if smooth:
        for p in o.data.polygons: p.use_smooth = True
    return o

def place(o, pos, rot=(0, 0, 0), scale=(1, 1, 1)):
    o.location = P(*pos)
    # 회전은 게임 축 기준(라디안): rx 앞뒤 기울기, ry 좌우 회전, rz 옆 기울기
    o.rotation_euler = (rot[0], -rot[2], rot[1])
    o.scale = (scale[0], scale[2], scale[1])
    return o

def box(pos, size, m, bone, rot=(0,0,0), bevel=.01, seg=2, subd=0):
    bpy.ops.mesh.primitive_cube_add(size=1); o = bpy.context.object
    place(o, pos, rot, size); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return _finish(o, m, bone, bevel, seg, subd)

def ball(pos, size, m, bone, rot=(0,0,0), seg=24, rings=16):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=rings, radius=.5); o = bpy.context.object
    place(o, pos, rot, size); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return _finish(o, m, bone)

def tube(a, b, r1, r2, m, bone, n=16, cap=True, bevel=0):
    """a→b 사이 원뿔대(게임 좌표)."""
    A, Bv = P(*a), P(*b); d = Bv - A; L = d.length
    bpy.ops.mesh.primitive_cone_add(vertices=n, radius1=r1, radius2=r2, depth=L, end_fill_type='NGON' if cap else 'NOTHING')
    o = bpy.context.object
    o.location = (A + Bv) / 2
    o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
    return _finish(o, m, bone, bevel)

def spike(base, tip, r, m, bone, n=6):
    return tube(base, tip, r, 0.0005, m, bone, n=n)

def curve_horn(points, r0, m, bone, res=12):
    """게임 좌표 점들을 잇는 끝이 가늘어지는 뿔."""
    cd = bpy.data.curves.new('horn', 'CURVE'); cd.dimensions = '3D'; cd.bevel_depth = r0; cd.bevel_resolution = 4; cd.resolution_u = res
    sp = cd.splines.new('NURBS'); sp.points.add(len(points) - 1)
    for i, p in enumerate(points):
        v = P(*p); sp.points[i].co = (v.x, v.y, v.z, 1); sp.points[i].radius = max(.02, 1 - i / (len(points) - 1))
    sp.use_endpoint_u = True; sp.order_u = min(4, len(points))
    o = bpy.data.objects.new('horn', cd); bpy.context.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o; o.select_set(True)
    bpy.ops.object.convert(target='MESH')
    o = bpy.context.object
    return _finish(o, m, bone)

def deform(o, kind, angle, axis='Z'):
    md = o.modifiers.new(kind, 'SIMPLE_DEFORM'); md.deform_method = kind; md.angle = angle; md.deform_axis = axis
    return o

def plane_strip(pos, w, h, m, bone, cuts=8, tatter=0.0, thick=.012, rot=(0,0,0), seed=1):
    """너덜너덜한 천(망토 등). 아래쪽 가장자리를 들쭉날쭉하게 자른다."""
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=cuts, y_subdivisions=cuts * 2, size=1)
    o = bpy.context.object
    random.seed(seed)
    bm = bmesh.new(); bm.from_mesh(o.data)
    for v in bm.verts:
        x, y = v.co.x, v.co.y          # -0.5..0.5
        v.co = Vector((x * w, 0, (y + .5) * h - h))   # 위쪽 끝이 0, 아래로 늘어짐 (블렌더 xz 평면)
    if tatter:
        kill = [f for f in bm.faces if f.calc_center_median().z < -h * (1 - tatter * random.random() * 1.0) and random.random() < .55]
        bmesh.ops.delete(bm, geom=kill, context='FACES')
    bm.to_mesh(o.data); bm.free()
    place(o, pos, rot); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    md = o.modifiers.new('sol', 'SOLIDIFY'); md.thickness = thick
    return _finish(o, m, bone)

def mirror_x(o):
    """게임 좌표 x 반전 사본(다른 뼈는 따로 지정)."""
    c = o.copy(); c.data = o.data.copy(); bpy.context.collection.objects.link(c)
    c.location.x = -c.location.x
    c.scale.x = -c.scale.x
    return c

def dump(path):
    """모든 메시를 평가해 재질별 삼각형으로 모은다. 좌표는 다시 게임 좌표로."""
    dg = bpy.context.evaluated_depsgraph_get()
    groups = {}
    for o in [o for o in bpy.context.scene.objects if o.type == 'MESH']:
        if 'bone' not in o: continue
        bone = int(o['bone'])
        ev = o.evaluated_get(dg); me = ev.to_mesh()
        if o.matrix_world.determinant() < 0: flip = True
        else: flip = False
        me.calc_loop_triangles()
        mw = o.matrix_world; nm = mw.to_3x3().inverted_safe().transposed()
        for tri in me.loop_triangles:
            mname = me.materials[tri.material_index].name if me.materials else 'default'
            g = groups.setdefault(mname, {'p': [], 'n': [], 'j': [], 'mat': bpy.data.materials[mname]['nth'].to_dict()})
            loops = list(tri.loops)
            if flip: loops = loops[::-1]
            for li in loops:
                v = me.vertices[me.loops[li].vertex_index]
                w = mw @ v.co
                n = (nm @ (me.loops[li].normal if not tri.use_smooth else v.normal)).normalized()
                if flip: n = -n if False else n
                g['p'] += [round(w.x, 5), round(w.z, 5), round(-w.y, 5)]
                g['n'] += [round(n.x, 4), round(n.z, 4), round(-n.y, 4)]
                g['j'].append(bone)
        ev.to_mesh_clear()
    json.dump({'groups': groups}, open(path, 'w'))
    print('DUMPED', path, {k: len(v['j']) // 3 for k, v in groups.items()}, 'tris', sum(len(v['j']) // 3 for v in groups.values()))

def render_views(path_prefix, height=1.9, res=640):
    """앞·옆·뒤 미리보기 (Eevee)."""
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items] else 'BLENDER_EEVEE'
    sc.render.resolution_x = sc.render.resolution_y = res
    sc.render.film_transparent = False
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (.035, .03, .05, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 1.0
    for nm, rot, en in [('key', (math.radians(50), 0, math.radians(-35)), 3.5), ('rim', (math.radians(60), 0, math.radians(150)), 2.0), ('fill', (math.radians(70), 0, math.radians(60)), 1.0)]:
        L = bpy.data.lights.new(nm, 'SUN'); L.energy = en; ob = bpy.data.objects.new(nm, L); ob.rotation_euler = rot; sc.collection.objects.link(ob)
    cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.ortho_scale = height * 1.12
    co = bpy.data.objects.new('cam', cam); sc.collection.objects.link(co); sc.camera = co
    for name, ang in [('front', 0), ('side', 90), ('back', 180), ('q', 35)]:
        a = math.radians(ang)
        co.location = (math.sin(a) * 6, -math.cos(a) * 6, height * .5 + .25)
        co.rotation_euler = (math.radians(88), 0, a)
        sc.render.filepath = f'{path_prefix}_{name}.png'
        bpy.ops.render.render(write_still=True)
