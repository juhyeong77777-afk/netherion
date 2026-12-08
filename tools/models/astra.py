# 폭풍의 천룡 아스트라(judicator): 가늘고 긴 은백색 몸, 금빛 갑주·뿔, 금빛 뼈대의 보랏빛 번개 날개.
# 실행: blender -b --python astra.py -- <출력 폴더>
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit, dragonkit as dk
from kit import mat, ball, tube, curve_horn, P
import bpy, bmesh
out = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '.'
kit.clear()

hide = mat('hide', '#d9d6ea', .25, .45)
belly = mat('belly', '#b9b3d6', .2, .5)
gold = mat('gold', '#d9ad55', .85, .28)
goldL = mat('goldLight', '#f4d88e', .9, .2, emit='#ffd98a', strength=.5)
wing = mat('wing', '#3d2f9e', .1, .4, emit='#6a54ff', strength=1.1)
spark = mat('spark', '#c9d8ff', 0, .3, emit='#bcd0ff', strength=3.0)
eye = mat('eye', '#cfe0ff', 0, .2, emit='#a9c4ff', strength=3.5)
claw = mat('claw', '#3b3550', .4, .4)

V, E, R = [], [], []
def v(p, r, link=None):
    V.append(p); R.append(r)
    if link is not None: E.append((link, len(V) - 1))
    return len(V) - 1
# 몸: 엉덩이는 낮고 가슴은 들려 있는 날렵한 자세
hips = v((0, 1.00, -.32), (.19, .20))
mid = v((0, 1.12, -.05), (.20, .22), hips)
chest = v((0, 1.26, .16), (.22, .25), mid)
n1 = v((0, 1.46, .26), (.13, .14), chest)
n2 = v((0, 1.66, .28), (.11, .115), n1)
n3 = v((0, 1.84, .38), (.10, .10), n2)
head = v((0, 1.93, .56), (.12, .10), n3)
snout = v((0, 1.90, .76), (.075, .065), head)
tipv = v((0, 1.87, .90), (.04, .035), snout)
t = hips
for i, (p, r) in enumerate([((0, .92, -.70), (.14, .14)), ((.05, .80, -1.08), (.10, .10)), ((.18, .66, -1.42), (.07, .07)), ((.38, .55, -1.66), (.045, .045)), ((.60, .50, -1.78), (.025, .025)), ((.74, .52, -1.80), (.008, .008))]):
    t = v(p, r, t)
for s in (-1, 1):
    a = v((s * .16, 1.18, .22), (.09, .09), chest)
    a = v((s * .26, .88, .30), (.065, .065), a)
    a = v((s * .25, .45, .36), (.045, .045), a)
    v((s * .27, .04, .46), (.05, .03), a)
    b = v((s * .16, .98, -.34), (.12, .12), hips)
    b = v((s * .28, .70, -.12), (.085, .085), b)
    b = v((s * .26, .30, -.40), (.05, .05), b)
    v((s * .28, .04, -.30), (.05, .03), b)
R = [((r[0] if isinstance(r, tuple) else r) * 1.3, (r[1] if isinstance(r, tuple) else r) * 1.3) for r in R]
for i, p in enumerate(V):
    if abs(p[0]) > .1 and p[1] < 1.0: R[i] = (R[i][0] * 1.12, R[i][1] * 1.12)
body = dk.skin_body('body', V, E, R, belly, subd=2)
src = dk.skin_body('src', V, E, R, hide, subd=2)
rm = src.modifiers.new('rm', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = .025
dc = src.modifiers.new('dc', 'DECIMATE'); dc.ratio = .035
dk.apply_all(src)
pl = dk.plates(src, hide, gap=.93, lift=.003, thick=.022, seed=9)
bpy.data.objects.remove(src)
body.scale = (.99, .99, .99)
# 다리 금빛 관절 갑주


# 배 비늘판·등 금빛 갑주
for i in range(9):
    tt = i / 8; z = .18 - tt * .5; y = 1.22 - tt * .2
    dk.tag(ball((0, y - .17, z + .06), (.22 - tt * .06, .06, .14), belly, 0), 'body')
for i in range(7):
    tt = i / 6; z = .2 - tt * .7; y = 1.48 - tt * .38
    dk.tag(ball((0, y + .1, z), (.3 - tt * .1, .1, .2), gold, 0), 'body')
    dk.tag(tube((0, y + .14, z), (0, y + .32 - tt * .08, z - .14), .045, .001, goldL, 0, n=6), 'body')
for i in range(8):   # 꼬리 가시
    tt = i / 7; z = -.75 - tt * .95; x = .02 + tt * tt * .5; y = .98 - tt * .45
    dk.tag(tube((x, y, z), (x, y + .12 - tt * .06, z - .08), .025 - tt * .012, .001, gold, 3, n=5), 'tail')
for i in range(5):   # 목 갈기
    tt = i / 4; p = (0, 1.5 + tt * .36, .25 + tt * .1)
    dk.tag(tube(p, (0, p[1] + .05, p[2] - .2), .03, .001, goldL, 1, n=5), 'head')

# 머리: 금빛 왕관 뿔, 빛나는 눈, 이빨
for s in (-1, 1):
    dk.tag(curve_horn([(s * .07, 2.0, .52), (s * .14, 2.14, .40), (s * .18, 2.26, .20), (s * .16, 2.30, .02)], .04, gold, 1), 'head')
    dk.tag(curve_horn([(s * .10, 1.96, .48), (s * .24, 2.02, .36), (s * .32, 2.06, .20)], .028, gold, 1), 'head')
    for i in range(3):
        dk.tag(tube((s * .1, 1.93 - i * .025, .50 - i * .05), (s * (.22 + i * .04), 1.92 - i * .05, .38 - i * .08), .018, .001, goldL, 1, n=5), 'head')
    dk.tag(ball((s * .118, 1.985, .66), (.05, .03, .085), eye, 1), 'head')
    dk.tag(ball((s * .128, 1.988, .668), (.016, .028, .03), claw, 1), 'head')   # 세로 동공
    dk.tag(tube((s * .10, 2.03, .72), (s * .15, 2.05, .58), .022, .008, gold, 1, n=6), 'head')   # 눈썹 금판
    for i in range(5):
        z = .66 + i * .045
        dk.tag(tube((s * (.055 - i * .006), 1.86, z), (s * (.055 - i * .006), 1.83, z + .008), .01, .001, goldL, 1, n=4), 'head')
dk.tag(tube((0, 2.0, .56), (0, 2.12, .44), .03, .001, gold, 1, n=6), 'head')
# 아래턱(입을 살짝 벌린 모양, 머리와 같이 움직인다)
jaw = dk.skin_body('jaw', [(0, 1.86, .52), (0, 1.82, .72), (0, 1.80, .84)], [(0, 1), (1, 2)], [(.08, .03), (.06, .025), (.035, .02)], belly, subd=2)
dk.tag(jaw, 'head')

# 발톱
for s in (-1, 1):
    for zc in (.46, -.30):
        for k in (-1, 0, 1):
            dk.tag(tube((s * .27 + k * .035, .04, zc + .04), (s * .27 + k * .045, .01, zc + .14), .016, .001, claw, 0, n=5), 'body')

# ── 날개: 금빛 손가락뼈 + 보랏빛 막(아래쪽 가장자리가 물결 모양으로 처짐) ──
def wing_side(s):
    tagn = 'wingL' if s < 0 else 'wingR'
    root = (s * .17, 1.38, .02); elbow = (s * .72, 1.80, -.06); wrist = (s * 1.25, 2.0, -.16)
    dk.tag(curve_horn([root, (s * .4, 1.72, .02), elbow], .045, gold, 4), tagn)
    dk.tag(curve_horn([elbow, (s * .85, 2.12, -.06), wrist], .034, gold, 4), tagn)
    dk.tag(curve_horn([wrist, (s * 1.12, 2.42, -.1), (s * 1.08, 2.58, -.08)], .022, gold, 4), tagn)   # 엄지 갈고리
    tips = [(s * 2.25, 1.75, -.40), (s * 2.05, 1.20, -.70), (s * 1.6, .85, -.85), (s * 1.0, .75, -.75), (s * .32, .98, -.40)]
    for F in tips:
        M = tuple((wrist[k] + F[k]) / 2 + (.06 if k == 1 else 0) for k in range(3))
        dk.tag(curve_horn([wrist, M, F], .018, gold, 4), tagn)
        dk.tag(ball(F, (.03, .03, .03), spark, 4), tagn)
    # 막: 손목에서 인접한 두 손가락 끝까지, 가장자리는 안쪽으로 처지게
    bm = bmesh.new(); N = 10
    anchors = tips + [root]
    for i in range(len(anchors) - 1):
        A, Bp = anchors[i], anchors[i + 1]
        grid = {}
        for a in range(N + 1):
            for b in range(N + 1 - a):
                u, w = a / N, b / N
                p = [wrist[k] * (1 - u - w) + A[k] * u + Bp[k] * w for k in range(3)]
                edge = u + w
                p[1] += .10 * math.sin(math.pi * u) * math.sin(math.pi * w) * 2.2
                p[2] += -.06 * math.sin(math.pi * edge)
                if a + b == N:   # 가장자리 처짐(가리비 모양)
                    sag = math.sin(math.pi * (b / N)) * .16
                    p = [p[k] + (wrist[k] - p[k]) * sag for k in range(3)]
                grid[(a, b)] = bm.verts.new(P(*p))
        for a in range(N):
            for b in range(N - a):
                bm.faces.new((grid[(a, b)], grid[(a + 1, b)], grid[(a, b + 1)]))
                if a + b < N - 1:
                    bm.faces.new((grid[(a + 1, b)], grid[(a + 1, b + 1)], grid[(a, b + 1)]))
    me = bpy.data.meshes.new('wing'); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('wing', me); bpy.context.collection.objects.link(o)
    sd = o.modifiers.new('sol', 'SOLIDIFY'); sd.thickness = .012
    o.data.materials.append(wing)
    for p in o.data.polygons: p.use_smooth = True
    dk.tag(o, tagn)
    # 날개 위 번개 줄기
    import random; random.seed(3 if s < 0 else 4)
    for F in tips[:4]:
        pts = [wrist]
        for k in range(1, 6):
            t2 = k / 6
            pts.append(tuple(wrist[j] + (F[j] - wrist[j]) * t2 + (random.uniform(-.07, .07) if j != 0 else random.uniform(-.04, .04)) for j in range(3)))
        for a2, b2 in zip(pts, pts[1:]):
            dk.tag(tube((a2[0], a2[1], a2[2] + .012), (b2[0], b2[1], b2[2] + .012), .008, .006, spark, 4, n=4), tagn)
for s in (-1, 1): wing_side(s)

def weight(p, fn):
    x, y, z = p
    if fn == 'head': return (1, 1, 0)
    if fn == 'wingL': return (4, 4, 0)
    if fn == 'wingR': return (5, 5, 0)
    if fn == 'tail': return (3, 3, 0)
    if abs(x) > .11 and y < .95 and -.8 < z < .7:
        bone = (7 if z > 0 else 6) if x < 0 else (9 if z > 0 else 8)
        return (0, bone, 1 - dk.sstep(.80, .98, y))
    if z < -.45: return (0, 3, dk.sstep(-.45, -.8, z))
    if y > 1.38 and z > .1: return (0, 1, dk.sstep(1.38, 1.6, y))
    return (0, 0, 0)

os.makedirs(out, exist_ok=True)
dk.dump(os.path.join(out, 'judicator.json'), weight)
kit.render_views(os.path.join(out, 'judicator'), height=3.6)
