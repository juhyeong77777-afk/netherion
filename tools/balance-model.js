// PvP 밸런스 모델: 실제 게임 엔진으로 잰 영웅별 피해 타임라인(근거리 80 / 원거리 320, 20초)과
// 기절 이벤트로 1대1 전 조합을 계산한다. 브라우저 콘솔(게임 페이지)에서 window.__bal 데이터로 실행.
// 가정: 원거리 영웅은 뒤로 빠지며 쏘고(카이팅 효율 50%), 근접 영웅은 거리 400→80 을 좁혀야 근거리 피해를 낸다.
// 기절: 한 번 최대 1.15초, 이후 0.85초 면역(게임의 cc() 규칙). 기절 중에는 공격·이동 불가.
// 한계: 회복·보호막·회피(점프 무적)·스킬 조준 실수는 반영하지 않는다.
function balanceModel(data, tune, opts = {}) {
  const ids = Object.keys(data), DT = 0.1, LIMIT = 180;
  const cum = (tl, t) => { // 누적 피해 (20초 이후는 뒤쪽 10초 평균 속도로 연장)
    const n = tl.length, end = n * DT;
    if (t >= end) return tl[n - 1] + (t - end) * (tl[n - 1] - tl[(n >> 1) - 1]) / (end / 2);
    const i = Math.floor(t / DT); const a = i > 0 ? tl[i - 1] : 0, b = tl[i];
    return a + (b - a) * (t / DT - i);
  };
  function duel(a, b) {
    const H = [a, b].map(id => ({ id, d: data[id], hp: data[id].hp, tau: 0, stunUntil: 0, recUntil: 0, phase: 'far', ccIdx: { far: 0, near: 0 }, tNear: 0, k: tune[id] || 1 }));
    const anyMelee = H.some(h => h.d.melee);
    let dist = anyMelee ? 400 : 320, t = 0;
    while (t < LIMIT) {
      // 거리 변화
      if (anyMelee && dist > 80) {
        let v = 0;
        for (const h of H) if (h.d.melee && t >= h.stunUntil) v += h.d.speed;
        for (const h of H) if (!h.d.melee && t >= h.stunUntil && H.some(o => o.d.melee)) v -= h.d.speed * 0.5;
        dist = Math.max(80, dist - Math.max(v, 30) * DT);
      }
      const near = dist <= 100;
      for (let i = 0; i < 2; i++) {
        const me = H[i], foe = H[1 - i];
        if (t < me.stunUntil) continue;            // 기절 중: 공격·쿨 진행 없음
        const ph = near ? 'near' : 'far';
        if (ph !== me.phase) { me.phase = ph; me.tNear = me.tau; }
        const tl = me.d[ph].tl, base = ph === 'near' ? me.tNear : 0;
        const t0 = me.tau - base, t1 = t0 + DT;
        foe.hp -= (cum(tl, t1) - cum(tl, t0)) * me.k;
        // 기절 이벤트
        const evs = me.d[ph].cc;
        for (const [et, dur] of evs) {
          if (et >= t0 && et < t1 && t >= foe.recUntil) { const d2 = Math.min(1.15, dur); foe.stunUntil = t + d2; foe.recUntil = t + d2 + 0.85; }
        }
        me.tau += DT;
      }
      t += DT;
      const dead = H.map(h => h.hp <= 0);
      if (dead[0] || dead[1]) return { winner: dead[0] && dead[1] ? -1 : dead[0] ? 1 : 0, t };
    }
    const r = H.map(h => h.hp / h.d.hp);
    return { winner: Math.abs(r[0] - r[1]) < 1e-6 ? -1 : r[0] > r[1] ? 0 : 1, t: LIMIT };
  }
  const win = {}, table = {};
  for (const id of ids) { win[id] = 0; table[id] = {}; }
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    const r = duel(ids[i], ids[j]);
    const s = r.winner === -1 ? 0.5 : r.winner === 0 ? 1 : 0;
    win[ids[i]] += s; win[ids[j]] += 1 - s;
    table[ids[i]][ids[j]] = s; table[ids[j]][ids[i]] = 1 - s;
  }
  for (const id of ids) win[id] = win[id] / (ids.length - 1);
  return { win, table };
}
// 승률이 40~60% 안에 들도록 영웅별 대전 피해 배율을 반복 조정
function tuneBalance(data, start = {}) {
  const ids = Object.keys(data), tune = {};
  for (const id of ids) tune[id] = start[id] || 1;
  let best = null;
  for (let it = 0; it < 100; it++) {
    const { win } = balanceModel(data, tune);
    const spread = Math.max(...ids.map(id => Math.abs(win[id] - 0.5)));
    const err = ids.reduce((a, id) => a + (win[id] - 0.5) ** 2, 0);
    if (!best || err < best.err) best = { err, spread, tune: { ...tune }, win };
    if (spread <= 0.1) break;
    const step = 0.9 * (1 - it / 120);
    for (const id of ids) {
      const w = win[id];
      if (Math.abs(w - 0.5) > 0.05) tune[id] = Math.min(2.2, Math.max(0.45, tune[id] * Math.exp(-(w - 0.5) * step)));
    }
  }
  for (const id of ids) best.tune[id] = Math.round(best.tune[id] * 20) / 20; // 0.05 단위
  best.final = balanceModel(data, best.tune);
  best.spread = Math.max(...ids.map(id => Math.abs(best.final.win[id] - 0.5)));
  return best;
}
if (typeof module !== 'undefined') module.exports = { balanceModel, tuneBalance };
