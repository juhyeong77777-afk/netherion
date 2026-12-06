'use strict';
// 매칭 순수 로직 (테스트 가능하도록 서버와 분리)

// 1대1: 대기열에서 가장 오래 기다린 두 그룹(각 1명)을 짝짓는다.
function pair1v1(queue) {
  const solos = queue.filter(g => g.members.length === 1);
  if (solos.length < 2) return null;
  return { teams: [[solos[0]], [solos[1]]] };
}

// 3대3: 그룹(1~3명)을 나누지 않고 팀 A·B를 정확히 3명씩 채운다.
// 오래 기다린 그룹을 우선하며, 첫 그룹은 반드시 포함한다(기아 방지).
function form3v3(queue) {
  const groups = queue.slice();
  if (!groups.length) return null;
  // 그룹 수는 작으므로 앞쪽 최대 12개 그룹에 대해 백트래킹
  const pool = groups.slice(0, 12);
  const assign = new Array(pool.length).fill(-1); // -1 미사용, 0 팀A, 1 팀B
  const size = [0, 0];
  let best = null;
  function rec(i) {
    if (best) return;
    if (size[0] === 3 && size[1] === 3) { best = assign.slice(); return; }
    if (i >= pool.length) return;
    const len = pool[i].members.length;
    for (const t of [0, 1]) {
      if (size[t] + len <= 3) {
        assign[i] = t; size[t] += len;
        rec(i + 1);
        size[t] -= len; assign[i] = -1;
        if (best) return;
      }
    }
    if (i !== 0) rec(i + 1); // 첫 그룹은 건너뛰지 않는다
  }
  rec(0);
  if (!best) return null;
  const teams = [[], []];
  best.forEach((t, i) => { if (t >= 0) teams[t].push(pool[i]); });
  return { teams };
}

// 피해 메시지 검증
const HIT_MAX = 120, HITS_PER_SEC = 60;
function clampHit(dmg) {
  const d = Number(dmg);
  if (!Number.isFinite(d) || d <= 0) return 0;
  return Math.min(HIT_MAX, d);
}

// 제한 시간 판정: 팀별 남은 체력 비율 합
function timeoutWinner(players) {
  const sum = [0, 0];
  for (const p of players) {
    if (p.dead || p.left) continue;
    const r = p.maxHp > 0 ? Math.max(0, Math.min(1, p.hp / p.maxHp)) : 0;
    sum[p.team] += r;
  }
  if (Math.abs(sum[0] - sum[1]) < 1e-6) return -1;
  return sum[0] > sum[1] ? 0 : 1;
}

module.exports = { pair1v1, form3v3, clampHit, timeoutWinner, HIT_MAX, HITS_PER_SEC };
