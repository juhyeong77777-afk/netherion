'use strict';
// 실제 서버를 띄우고 WebSocket 클라이언트로 가입·매칭·대전 흐름을 확인한다
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const WebSocket = require('ws');
const { createServer } = require('../server');

function start() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nth-e2e-'));
  const srv = createServer({ dataDir });
  return new Promise(res => srv.server.listen(0, () => res({ srv, url: 'ws://127.0.0.1:' + srv.server.address().port + '/ws', port: srv.server.address().port })));
}
function client(url) {
  const ws = new WebSocket(url);
  const inbox = [];
  const waiters = [];
  ws.on('message', d => {
    const m = JSON.parse(d.toString());
    const i = waiters.findIndex(w => w.pred(m));
    if (i >= 0) { const [w] = waiters.splice(i, 1); w.res(m); } else inbox.push(m);
  });
  const c = {
    ws,
    send: m => ws.send(JSON.stringify(m)),
    next(pred, ms = 2000) {
      const p = typeof pred === 'string' ? (m => m.t === pred) : pred;
      const i = inbox.findIndex(p);
      if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0]);
      return new Promise((res, rej) => { const w = { pred: p, res }; waiters.push(w); setTimeout(() => { const k = waiters.indexOf(w); if (k >= 0) { waiters.splice(k, 1); rej(new Error('timeout waiting ' + pred)); } }, ms); });
    },
    none(t, ms = 300) { return new Promise(r => setTimeout(() => r(!inbox.some(m => m.t === t)), ms)); },
  };
  return new Promise(res => ws.on('open', () => res(c)));
}
async function user(url, name, heroId = 'N05') {
  const c = await client(url);
  c.send({ t: 'signup', name, pw: 'pw1234' });
  const ok = await c.next('authOk');
  c.token = ok.token; c.name = name;
  c.send({ t: 'setHero', heroId });
  return c;
}

test('가입·중복·로그인·재접속', async () => {
  const { srv, url } = await start();
  try {
    const a = await user(url, '가나');
    const b = await client(url);
    b.send({ t: 'signup', name: '가나', pw: 'zzzz' });
    assert.match((await b.next('authErr')).msg, /이미/);
    b.send({ t: 'signup', name: 'BAD', pw: 'zzzz' });
    assert.match((await b.next('authErr')).msg, /소문자/);
    b.send({ t: 'queue', mode: '1v1' });
    assert.match((await b.next('authErr')).msg, /로그인/);
    b.send({ t: 'login', name: '가나', pw: 'pw1234' });
    await b.next('authOk');
    assert.match((await a.next('kicked')).msg, /다른 곳/);
    const c = await client(url);
    c.send({ t: 'resume', token: a.token });
    assert.ok(await c.next('authErr'), '로그인으로 바뀐 토큰은 무효');
  } finally { srv.close(); }
});

test('1대1 랜덤 매칭 → 상태 중계 → 피해 → 사망 → 결과', async () => {
  const { srv, url } = await start();
  try {
    const a = await user(url, 'aa'), b = await user(url, 'bb', 'F01');
    a.send({ t: 'queue', mode: '1v1' });
    await a.next('queue');
    b.send({ t: 'queue', mode: '1v1' });
    const sa = await a.next('matchStart'), sb = await b.next('matchStart');
    assert.strictEqual(sa.id, sb.id);
    assert.strictEqual(sa.players.length, 2);
    assert.notStrictEqual(sa.players[0].team, sa.players[1].team);
    a.send({ t: 'state', x: 10, y: 20, hp: 180, maxHp: 180, ang: 1, vs: 'Q' });
    const st = await b.next('state');
    assert.strictEqual(st.name, 'aa'); assert.strictEqual(st.x, 10);
    // 카운트다운 중 피해는 무시
    a.send({ t: 'hit', to: 'bb', dmg: 10 });
    assert.ok(await b.none('hit'));
    srv._state.matches.get(sa.id).startAt = Date.now() - 1;
    a.send({ t: 'hit', to: 'bb', dmg: 999, fx: 1, fy: 2 });
    const h = await b.next('hit');
    assert.strictEqual(h.dmg, 120, '피해 상한');
    a.send({ t: 'hit', to: 'aa', dmg: 5 });
    assert.ok(await a.none('hit'), '자기 자신 공격 불가');
    b.send({ t: 'dead' });
    const ea = await a.next('matchEnd'), eb = await b.next('matchEnd');
    const teamA = sa.players.find(p => p.name === 'aa').team;
    assert.strictEqual(ea.winner, teamA);
    assert.strictEqual(eb.winner, teamA);
    assert.strictEqual(ea.stats.find(s => s.name === 'aa').dealt, 120);
  } finally { srv.close(); }
});

test('친구 초대 → 친구 1대1 대결, 파티 + 솔로로 3대3', async () => {
  const { srv, url } = await start();
  try {
    const a = await user(url, 'leader'), b = await user(url, 'friend');
    a.send({ t: 'invite', name: 'friend' });
    assert.strictEqual((await b.next('invited')).from, 'leader');
    b.send({ t: 'inviteReply', from: 'leader', accept: true });
    const p = await a.next(m => m.t === 'party' && m.members.length === 2);
    assert.strictEqual(p.leader, 'leader');
    b.send({ t: 'partyStart', mode: 'duel' });
    assert.match((await b.next('error')).msg, /파티장/);
    a.send({ t: 'partyStart', mode: 'duel' });
    const d = await a.next('matchStart');
    assert.strictEqual(d.mode, 'duel');
    await b.next('matchStart');
    a.send({ t: 'leaveMatch' });
    const end = await b.next('matchEnd');
    assert.strictEqual(end.winner, d.players.find(x => x.name === 'friend').team);

    // 파티(2명)로 3대3 큐 + 솔로 4명
    a.send({ t: 'queue', mode: '3v3' });
    await a.next(m => m.t === 'queue' && m.mode === '3v3');
    const solos = [];
    for (const n of ['s1', 's2', 's3', 's4']) { const s = await user(url, n); s.send({ t: 'queue', mode: '3v3' }); solos.push(s); }
    const m = await a.next('matchStart');
    assert.strictEqual(m.players.length, 6);
    const team = n => m.players.find(x => x.name === n).team;
    assert.strictEqual(team('leader'), team('friend'), '파티원은 같은 팀');
    assert.strictEqual(m.players.filter(x => x.team === 0).length, 3);
    // 같은 팀 공격은 무시된다
    srv._state.matches.get(m.id).startAt = Date.now() - 1;
    a.send({ t: 'hit', to: 'friend', dmg: 10 });
    assert.ok(await b.none('hit'));
  } finally { srv.close(); }
});

test('정적 파일 제공과 경로 탈출 차단', async () => {
  const { srv, port } = await start();
  try {
    const r = await fetch('http://127.0.0.1:' + port + '/');
    assert.strictEqual(r.status, 200);
    assert.match(await r.text(), /Netherion/);
    const bad = await fetch('http://127.0.0.1:' + port + '/..%2fserver.js');
    assert.notStrictEqual(bad.status, 200);
  } finally { srv.close(); }
});
