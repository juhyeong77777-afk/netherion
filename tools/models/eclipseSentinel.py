# 일식 수호자: 넓은 갑옷, 비대칭 어깨(왼쪽 빛·금 / 오른쪽 어둠·흑요석), 실제 탑 방패, 뿔 투구.
# 실행: blender -b --python eclipseSentinel.py -- <출력 폴더>
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit
from kit import J, box, ball, tube, curve_horn, plane_strip, deform, mat, P
out = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '.'
kit.clear()

steel = mat('steel', '#8d88a0', .55, .35)
steelD = mat('steelDark', '#4b4658', .5, .45)
gold = mat('gold', '#e0b860', .7, .28)
goldL = mat('goldLight', '#f3dc98', .9, .22, emit='#ffe9a8', strength=.6)
obs = mat('obsidian', '#2a2236', .3, .2)
obsG = mat('obsidianGlow', '#7a48c9', .2, .3, emit='#9b5cff', strength=2.2)
leather = mat('leather', '#3a2a26', 0, .8)
cloth = mat('cloth', '#3c2f55', 0, .85)
clothG = mat('clothTrim', '#b99a55', .6, .4)
visor = mat('visor', '#0a0810', 0, .5, emit='#e1ca95', strength=1.6)

# ── 다리 ──
for s, th, sh in [(-1, J['thighL'], J['shinL']), (1, J['thighR'], J['shinR'])]:
    x = .17 * s
    tube((x, .90, 0), (x * 1.06, .52, .01), .085, .07, steelD, th)              # 허벅지
    box((x * 1.05, .72, .045), (.15, .26, .07), steel, th, bevel=.018)          # 허벅지 판
    ball((x * 1.06, .49, .03), (.14, .13, .14), gold if s < 0 else obs, sh)       # 무릎 보호대
    tube((x * 1.06, .48, .0), (x * 1.08, .09, .0), .075, .065, steelD, sh)       # 정강이
    box((x * 1.07, .29, .05), (.14, .34, .08), steel, sh, bevel=.02)             # 정강이 판
    box((x * 1.08, .045, .05), (.13, .09, .27), steel, sh, bevel=.02)            # 발
    box((x * 1.08, .07, .17), (.1, .06, .08), gold if s < 0 else obs, sh, bevel=.015)

# ── 허리·치마 갑옷 ──
tube((0, .80, 0), (0, 1.02, 0), .2, .22, leather, J['pelvis'], n=20)
box((0, .99, .0), (.46, .07, .30), gold, J['pelvis'], bevel=.02)               # 허리띠
ball((0, .99, .16), (.09, .09, .05), obsG, J['pelvis'])                        # 버클 보석
for i, ax in enumerate([-.2, -.07, .07, .2]):
    box((ax, .82, .15), (.12, .26, .03), steel if i % 2 else steelD, J['pelvis'], rot=(-.18, 0, 0), bevel=.012)
    box((ax, .82, -.15), (.12, .24, .03), steelD, J['pelvis'], rot=(.18, 0, 0), bevel=.012)
for s in (-1, 1):
    box((.25 * s, .84, 0), (.04, .24, .2), steel, J['pelvis'], rot=(0, 0, .25 * s), bevel=.012)

# ── 몸통 ──
ball((0, 1.27, .0), (.5, .5, .34), steel, J['spine'], seg=32, rings=20)          # 흉갑
ball((-.06, 1.3, .1), (.27, .34, .16), gold, J['spine'])                          # 왼쪽 빛의 판
ball((.08, 1.28, .1), (.25, .32, .15), obs, J['spine'])                           # 오른쪽 어둠의 판
ball((0, 1.32, .17), (.13, .13, .05), steelD, J['spine'])                         # 가운데 원판
ball((0, 1.32, .195), (.085, .085, .03), goldL, J['spine'])                       # 일식: 빛
ball((.025, 1.33, .205), (.075, .075, .025), obs, J['spine'])                     #        어둠이 가림
box((0, 1.06, .0), (.4, .12, .27), steelD, J['spine'], bevel=.025)                # 복부
for k in range(3):
    box((0, 1.12 - k * .05, .125), (.3 - k * .03, .035, .04), steel, J['spine'], bevel=.01)
tube((0, 1.48, 0), (0, 1.6, 0), .12, .1, steelD, J['spine'], n=16)               # 목 가리개

# ── 투구 ──
ball((0, 1.7, .0), (.27, .3, .28), steel, J['head'], seg=32, rings=20)
box((0, 1.68, .12), (.2, .16, .08), steelD, J['head'], bevel=.03)                 # 얼굴 가리개
box((0, 1.71, .165), (.17, .022, .02), visor, J['head'], bevel=.005)               # 눈 틈
box((0, 1.64, .16), (.03, .1, .02), visor, J['head'], bevel=.004)
box((0, 1.83, 0), (.04, .07, .3), gold, J['head'], bevel=.012)                    # 볏
# 왼쪽 뿔: 빛 — 매끈하게 위로 휘어 오름 / 오른쪽 뿔: 어둠 — 부러진 듯 짧고 각진 결정
curve_horn([(-.13, 1.76, 0), (-.27, 1.85, -.02), (-.33, 2.0, -.05), (-.28, 2.12, -.08)], .045, gold, J['head'])
curve_horn([(.13, 1.76, 0), (.26, 1.82, -.02), (.31, 1.9, -.04)], .05, obs, J['head'])
for a, b in [((.3, 1.88, -.04), (.37, 1.99, -.06)), ((.27, 1.84, 0), (.34, 1.9, .06))]:
    tube(a, b, .025, .001, obsG, J['head'], n=5)

# ── 왼팔: 빛의 어깨 ──
ball((-.33, 1.52, 0), (.33, .24, .32), gold, J['uarmL'])
ball((-.36, 1.47, 0), (.31, .18, .3), steel, J['uarmL'])
ball((-.38, 1.42, 0), (.28, .15, .27), gold, J['uarmL'])
for i in range(5):                      # 해살 장식
    a = -.9 + i * .45
    tube((-.36 + math.sin(a) * .1, 1.6, math.cos(a) * .08), (-.38 + math.sin(a) * .2, 1.68, math.cos(a) * .16), .022, .002, goldL, J['uarmL'], n=6)
tube((-.26, 1.48, 0), (-.36, 1.28, 0), .07, .065, steelD, J['uarmL'])
ball((-.36, 1.28, 0), (.13, .12, .13), gold, J['farmL'])
tube((-.36, 1.28, 0), (-.45, 1.08, .04), .08, .07, steel, J['farmL'])
ball((-.45, 1.05, .04), (.12, .12, .12), steelD, J['handL'])

# ── 오른팔: 어둠의 어깨 (비대칭, 각진 흑요석) ──
ball((.32, 1.51, 0), (.28, .22, .28), obs, J['uarmR'])
for (a, b, r) in [((.33, 1.58, 0), (.4, 1.82, -.03), .055), ((.4, 1.55, .07), (.53, 1.72, .1), .045), ((.4, 1.55, -.08), (.52, 1.7, -.14), .045), ((.28, 1.6, .05), (.27, 1.76, .1), .035)]:
    tube(a, b, r, .002, obs, J['uarmR'], n=5)
for (a, b) in [((.36, 1.6, 0), (.39, 1.73, -.02)), ((.42, 1.56, .07), (.48, 1.64, .09))]:
    tube(a, b, .018, .001, obsG, J['uarmR'], n=5)
tube((.26, 1.48, 0), (.36, 1.28, 0), .07, .065, steelD, J['uarmR'])
ball((.36, 1.28, 0), (.12, .11, .12), obs, J['farmR'])
tube((.36, 1.28, 0), (.45, 1.08, .04), .08, .07, steel, J['farmR'])
ball((.45, 1.05, .04), (.12, .12, .12), steelD, J['handR'])

# ── 오른손: 플랜지 철퇴 ──
tube((.47, 1.05, -.12), (.47, 1.05, .34), .02, .02, leather, J['handR'], n=8)
ball((.47, 1.05, .4), (.12, .12, .14), steelD, J['handR'])
for i in range(6):
    a = i * math.tau / 6
    box((.47 + math.cos(a) * .065, 1.05 + math.sin(a) * .065, .4), (.02, .02, .16), obs if i % 2 else steel, J['handR'], rot=(0, 0, 0), bevel=.006)

# ── 왼손: 탑 방패 (반은 금, 반은 흑요석, 가운데 일식 문양) ──
sx, sz = -.52, .2   # 방패는 왼손 앞에서 정면을 본다
sh = box((sx, 1.0, sz), (.56, .98, .05), steelD, J['handL'], bevel=.02)
deform(sh, 'BEND', math.radians(-26), 'Y')
gl = box((sx - .13, 1.0, sz + .03), (.25, .9, .02), gold, J['handL'], bevel=.008)
deform(gl, 'BEND', math.radians(-12), 'Y')
ob = box((sx + .13, 1.0, sz + .03), (.25, .9, .02), obs, J['handL'], bevel=.008)
deform(ob, 'BEND', math.radians(-12), 'Y')
ball((sx, 1.1, sz + .05), (.32, .32, .06), steelD, J['handL'])
ball((sx - .015, 1.1, sz + .075), (.22, .22, .05), goldL, J['handL'])
ball((sx + .03, 1.11, sz + .095), (.19, .19, .04), obs, J['handL'])
for (a, b) in [((sx, 1.49, sz + .02), (sx, 1.62, sz + .02)), ((sx, .51, sz + .02), (sx, .37, sz + .02))]:
    tube(a, b, .045, .003, gold, J['handL'], n=6)
box((sx, 1.0, sz + .035), (.05, .97, .025), steel, J['handL'], bevel=.008)
for k in range(2):
    box((sx, .62 + k * .78, sz + .035), (.54, .04, .025), gold, J['handL'], bevel=.006)

# ── 망토: 반쪽은 해진 어둠의 천 ──
plane_strip((.02, 1.5, -.2), .5, 1.18, cloth, J['cape'], cuts=16, tatter=.3, rot=(.08, 0, 0), seed=7)
box((0, 1.5, -.18), (.48, .05, .06), clothG, J['cape'], bevel=.01)

os.makedirs(out, exist_ok=True)
kit.dump(os.path.join(out, 'eclipseSentinel.json'))
kit.render_views(os.path.join(out, 'eclipseSentinel'), height=2.2)
