# Plan review log

- Roles: host/planner/builder = Claude (Opus 5.5), reviewer/inspector = Codex CLI 0.173.0 (model: CLI default, unresolved).
- Plan: docs/PLAN.md, sha256 eaea1083... (round 1 submission). Max rounds 5.
- Authorization: user asked to implement (plan + build).

## Round 1 — FAILED (operational)
- Runner artifacts: ../review-artifacts/r1/claudex-l2k4kbir
- Codex error: usage limit reached, available again 2026-12-10 17:41.
- Not an approval.

## User override (2026-12-06)
- User chose "Codex 검토 없이 진행" — proceed WITHOUT independent plan review. Build is UNREVIEWED.
- Final Codex inspection also unavailable until quota resets; host self-verification only. To be run later if the user wants.

## Round 1b — Claude subagent review (user asked "클로드 코드로 검토해")
- Reviewer: fresh Claude subagent (agent-protocols:spec-analyst), same provider as builder => NOT cross-provider independent.
- Verdict: REVISE, 15 findings. Dispositions:
  1 iframes swallow PvP hits — ACCEPT: PvP hits don't grant hit-iframes; only jump/phase invuln blocks.
  2 status fields on proxies — ACCEPT: status() still writes fields on proxies; pvpProxyTick decays them and ticks burn; cc sent for stun/slow/air/knock.
  3 mobileMode hard-coded false — ACCEPT: detect touch/coarse pointer/Capacitor/?mobile=1.
  4 Render ephemeral disk — ACCEPT: README warning + NETHERION_DATA for a persistent disk path.
  5 XSS / __proto__ — ACCEPT: escape helper for every name sink; users stored in null-prototype object; tests.
  6 throttle behind proxy — ACCEPT: XFF only with TRUST_PROXY=1; per-account fail limit; async scrypt; signup rate limit.
  7 round machinery in PvP — ACCEPT: startPvpRound() without startRound(); guards in update().
  8 pause/backgrounding — ACCEPT: no auto-pause in PvP; net send via setInterval; hits/death applied in WS handler.
  9 stealth — ACCEPT: invis in state; proxy untargetable + faint.
  10 mobile server URL/offline — ACCEPT: offline button always after connection failure; androidScheme http + cleartext.
  11 gold description — SUPERSEDED by user change (15% carry nerf).
  12 Morgas math — no change.
  13 runStats pvp key / model preload — ACCEPT.
  14 dangling sentence — ACCEPT (removed; party member queue -> error).
  15 verification gaps — ACCEPT: in-page kit smoke test, more e2e cases.

## 최종 코드 검토 (2026-12-06, Claude 서브에이전트 — Codex 한도 초과로 대체, 사용자 지시 "클로드 코드로 검토해")
범위: ccb819a..HEAD + 작업 트리. 판정: 치명 이슈 없음. `npm test` 12/12 통과, 인라인 스크립트 구문 오류 0.

| # | 지적 | 처리 |
|---|---|---|
| 1 | README Node 18 표기 ↔ engines >=20, Capacitor CLI >=24 | 수정: 서버 20+, APK 빌드 24+ |
| 2 | README의 dist/Netherion-debug.apk 없음 | 검토 시점 이후 빌드로 생성됨 (dist/ 는 git 제외) |
| 3 | critsense가 shopStats().crit 상한에서 빠짐 | 수정: .06*lv('critsense') 추가 |
| 4 | 영웅 전용 2칸 때문에 유니크 sig3/sig4가 1라운드부터 ~30% | 수정: 전용 풀에서 유니크 등급은 augWeight/레어가중치 확률로만 후보 → 1라운드 약 5%/개 |
| 5 | allowMixedContent 불필요, http 평문 비밀번호 | allowMixedContent 제거, README에 https 권장 경고 |
| 6 | Capacitor 패키지가 서버 dependencies | devDependencies로 이동, README에 --omit=dev 안내 |

## 2026-12-06 매칭 중 창 · 모바일 APK 설정 (Codex 한도 초과 지속, Claude 단독 작업)
- 원인: 영웅 미선택 상태에서 랜덤 매칭 → 영웅 선택 후 서버 대기열에는 들어갔지만 화면이 영웅 선택에 머묾 → 다시 누르면 "이미 매칭 중입니다".
- 수정: 영웅 선택 후 로비로 이동, 대기열 중에는 "매칭 중" 창(경과 시간·모드·영웅·취소) 표시, 매칭 시작/취소/연결 끊김 시 닫힘.
- 검증: 브라우저 두 탭(서로 다른 계정)으로 재현 경로 → 창 표시 → 상대 대기열 진입 시 두 탭 모두 대전 시작, 창 닫힘 확인.
- 모바일: 사용자가 준 GPT 제작 APK 분석(가로 고정 sensorLandscape, 전체 화면, largeHeap, mobileMode=true) → 동일 설정 적용, 폰 UA에서 모바일 모드 자동 켜짐.
- 버그: 대전에서 제르칸(M01) Q가 안 나감. 원인: 대전 시작 카운트다운에 rootT 잠금을 거는데, 제르칸은 본체에서 kitTick(rootT 감소)을 건너뜀 → 잠금이 안 풀림. 수정: pvpTick에서 제르칸 rootT 직접 감소, 카운트다운·사망 중 제자리 고정. 대전 중 lobby() 호출 차단. 검증: 두 탭 대전에서 제르칸 Q 발사·피해 확인.
