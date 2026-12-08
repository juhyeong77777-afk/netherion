# 용암의 지룡 이그니스(doomknight): 날개 없는 네발 짐승, 등의 검은 바위 가시, 바위 갑판 틈으로 빛나는 용암.
# 실행: blender -b --python ignis.py -- <출력 폴더>
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit, dragonkit as dk
from kit import mat, ball, tube, curve_horn
out = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '.'
kit.clear()

lava = mat('lava', '#ff5a14', 0, .5, emit='#ff6a1a', strength=2.4)
rock = mat('rock', '#2b2326', .15, .78)
rockD = mat('rockDark', '#171214', .1, .85)
horn = mat('horn', '#3a3034', .2, .55)
eye = mat('eye', '#ffd27a', 0, .3, emit='#ffc04a', strength=3.0)
tooth = mat('tooth', '#e9d3b0', 0, .5, emit='#ff9a4a', strength=.4)

# ── 몸 골격(게임 좌표) ──
V, E, R = [], [], []
def v(p, r, link=None):
    V.append(p); R.append(r)
    if link is not None: E.append((link, len(V) - 1))
    return len(V) - 1
hips = v((0, .70, -.42), (.30, .27))
mid = v((0, .77, -.02), (.31, .29), hips)
chest = v((0, .80, .32), (.34, .31), mid)
n1 = v((0, .93, .56), (.21, .20), chest)
n2 = v((0, 1.04, .73), (.17, .17), n1)
head = v((0, 1.09, .91), (.18, .15), n2)
snout = v((0, 1.05, 1.13), (.12, .10), head)
tip = v((0, 1.01, 1.28), (.065, .055), snout)
t = hips
for p, r in [((0, .62, -.80), (.21, .19)), ((.07, .50, -1.20), (.14, .12)), ((.17, .38, -1.58), (.08, .07)), ((.25, .30, -1.92), (.03, .03)), ((.30, .27, -2.08), (.01, .01))]:
    t = v(p, r, t)
for s in (-1, 1):
    a = v((s * .24, .72, .34), (.15, .15), chest)
    a = v((s * .38, .45, .41), (.11, .11), a)
    a = v((s * .36, .15, .48), (.075, .075), a)
    v((s * .38, .045, .62), (.07, .045), a)
    b = v((s * .24, .66, -.42), (.17, .17), hips)
    b = v((s * .38, .47, -.22), (.12, .12), b)
    b = v((s * .36, .18, -.52), (.075, .075), b)
    v((s * .38, .045, -.38), (.07, .045), b)

body = dk.skin_body('body', V, E, R, lava, subd=2)
# 갑판용 저해상도 사본: 조각이 큼직하게 나오도록 한 단계만 매끈하게
src = dk.skin_body('src', V, E, R, rock, subd=2)
rm = src.modifiers.new('rm', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = .035
dc = src.modifiers.new('dc', 'DECIMATE'); dc.ratio = .045
dk.apply_all(src)
pl = dk.plates(src, rock, gap=.9, lift=.004, thick=.05, seed=5)
bpy = kit.bpy
bpy.data.objects.remove(src)
# 몸 속(용암)은 갑판보다 조금 작게
body.scale = (.985, .985, .985)

# ── 아래턱 ──
jaw = dk.skin_body('jaw', [(0, .99, .84), (0, .955, 1.06), (0, .94, 1.22)], [(0, 1), (1, 2)], [(.12, .05), (.09, .04), (.05, .03)], rock, subd=2)
dk.tag(jaw, 'jaw')
for i in range(7):
    z = .9 + i * .05
    for s in (-1, 1):
        dk.tag(tube((s * (.085 - i * .007), .985, z), (s * (.085 - i * .007), 1.03, z + .01), .014, .001, tooth, 2, n=5), 'jaw')
        dk.tag(tube((s * (.095 - i * .007), 1.01, z + .02), (s * (.095 - i * .007), .965, z + .03), .016, .001, tooth, 1, n=5), 'head')
dk.tag(ball((0, 1.0, 1.0), (.16, .06, .3), lava, 1), 'head')   # 입속 불빛

# ── 머리 장식: 뿔, 볏, 눈 ──
for s in (-1, 1):
    dk.tag(curve_horn([(s * .10, 1.17, .86), (s * .22, 1.30, .70), (s * .27, 1.40, .46), (s * .23, 1.44, .24)], .055, horn, 1), 'head')
    dk.tag(curve_horn([(s * .15, 1.08, .80), (s * .30, 1.10, .66), (s * .38, 1.12, .52)], .035, horn, 1), 'head')
    for i in range(3):
        dk.tag(tube((s * .15, 1.0 - i * .03, .95 - i * .08), (s * (.27 + i * .03), .98 - i * .04, .86 - i * .1), .025, .001, rockD, 1, n=6), 'head')
    dk.tag(ball((s * .17, 1.15, .99), (.085, .055, .13), eye, 1), 'head')
    dk.tag(ball((s * .205, 1.152, 1.0), (.025, .05, .045), rockD, 1), 'head')   # 세로 동공
    dk.tag(tube((s * .14, 1.21, 1.06), (s * .2, 1.24, .9), .03, .008, rockD, 1, n=6), 'head')   # 눈썹 바위
for i in range(4):
    dk.tag(tube((0, 1.18 - i * .02, .92 - i * .1), (0, 1.32 - i * .03, .82 - i * .12), .03, .001, horn, 1, n=6), 'head')

# ── 등 가시: 목에서 꼬리 끝까지 크기가 변하는 바위 가시 줄 ──
import mathutils
spine = [(0, .98, .62), (0, .96, .42), (0, .99, .2), (0, 1.0, -.02), (0, .97, -.25), (0, .93, -.48), (0, .82, -.76), (0, .68, -1.12), (0, .55, -1.48), (0, .44, -1.8)]
size = [.16, .26, .34, .38, .36, .32, .26, .2, .14, .09]
for i, (p, h) in enumerate(zip(spine, size)):
    x0 = .07 * (1 if i % 2 else -1) * (1 if i > 6 else 0) + (0.06 if i > 6 else 0) * i / 9
    base = (p[0] + x0, p[1] - .04, p[2])
    tipp = (p[0] + x0, p[1] + h, p[2] - h * .55)
    dk.tag(tube(base, tipp, h * .28, .002, rockD, 0, n=7), 'body')
    if 1 <= i <= 6:
        for s in (-1, 1):
            b2 = (s * .16, p[1] - .08, p[2] + .04)
            dk.tag(tube(b2, (s * (.26 + h * .25), p[1] + h * .55, p[2] - h * .4), h * .16, .002, horn if i % 2 else rockD, 0, n=6), 'body')
# 어깨·엉덩이 바위 돌기
for s in (-1, 1):
    for zc, yc in ((.34, .86), (-.40, .80)):
        dk.tag(tube((s * .30, yc, zc), (s * .48, yc + .22, zc - .12), .07, .002, rockD, 0, n=7), 'body')

# ── 발톱 ──
for s in (-1, 1):
    for zc in (.62, -.38):
        for k in (-1, 0, 1):
            dk.tag(tube((s * .38 + k * .045, .04, zc + .05), (s * .38 + k * .055, .01, zc + .16), .022, .001, horn, 0, n=6), 'body')

def weight(p, fn):
    x, y, z = p
    if fn == 'jaw': return (2, 2, 0)
    if fn == 'head': return (1, 1, 0)
    if abs(x) > .15 and y < .62 and -.9 < z < .8:
        bone = (7 if z > 0 else 6) if x < 0 else (9 if z > 0 else 8)
        return (0, bone, 1 - dk.sstep(.52, .66, y))
    if z < -.5: return (0, 3, dk.sstep(-.52, -.85, z))
    if z > .38 and y > .78: return (0, 1, dk.sstep(.40, .64, z))
    return (0, 0, 0)

os.makedirs(out, exist_ok=True)
dk.dump(os.path.join(out, 'doomknight.json'), weight)
kit.render_views(os.path.join(out, 'doomknight'), height=3.4)
