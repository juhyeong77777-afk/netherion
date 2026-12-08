'use strict';
// 구글 로그인: 토큰 검증(lib/google) + 서버 흐름(구글 가입 → 이름 정하기 → 로그인, 관리자 전체 해제, 계정 진행 저장)
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const WebSocket = require('ws');
const { createVerifier } = require('../lib/google');
const { createServer } = require('../server');

// ── 토큰 검증 ──
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
const fakeFetch = async () => ({ ok: true, headers: { get: () => 'public, max-age=3600' }, json: async () => ({ keys: [jwk] }) });
const NOW = 1_800_000_000_000;
function jwt(payload, { kid = 'k1', key = privateKey, alg = 'RS256' } = {}) {
  const h = Buffer.from(JSON.stringify({ alg, kid, typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.sign('RSA-SHA256', Buffer.from(h + '.' + p), key).toString('base64url');
  return h + '.' + p + '.' + sig;
}
const good = { iss: 'https://accounts.google.com', aud: 'web-id', sub: '123', email: 'Me@Gmail.com', email_verified: true, exp: NOW / 1000 + 600 };

test('구글 토큰: 정상 토큰 통과, 이메일 소문자', async () => {
  const v = createVerifier({ audiences: ['web-id'], fetchImpl: fakeFetch, now: () => NOW });
  const r = await v(jwt(good));
  assert.deepStrictEqual([r.sub, r.email, r.nonce], ['123', 'me@gmail.com', '']);
  assert.strictEqual((await v(jwt({ ...good, nonce: 'abc' }))).nonce, 'abc', 'nonce 전달');
});
test('구글 토큰: 위조·만료·다른 앱·발급자 거부', async () => {
  const v = createVerifier({ audiences: ['web-id'], fetchImpl: fakeFetch, now: () => NOW });
  const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  assert.ok((await v(jwt(good, { key: other }))).err, '다른 키로 서명');
  assert.ok((await v(jwt({ ...good, exp: NOW / 1000 - 120 }))).err, '만료');
  assert.ok((await v(jwt({ ...good, aud: 'evil' }))).err, '다른 앱');
  assert.ok((await v(jwt({ ...good, iss: 'evil.com' }))).err, '발급자');
  assert.ok((await v(jwt(good, { kid: 'nope' }))).err, '모르는 키');
  assert.ok((await v(jwt(good, { alg: 'none' }))).err, 'alg none');
  const t = jwt(good).split('.'); t[1] = Buffer.from(JSON.stringify({ ...good, sub: '999' })).toString('base64url');
  assert.ok((await v(t.join('.'))).err, '내용 변조');
  assert.ok((await v('abc')).err);
  assert.strictEqual((await v(jwt({ ...good, email_verified: false }))).email, '', '미인증 이메일은 버림');
  const off = createVerifier({ audiences: [], fetchImpl: fakeFetch, now: () => NOW });
  assert.ok((await off(jwt(good))).err, '클라이언트 ID 없으면 꺼짐');
});

// ── 서버 흐름 (검증기는 가짜: 토큰 문자열 = sub, 'admin-' 으로 시작하면 관리자 이메일) ──
function start() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nth-g-'));
  // 가짜 토큰 형식: '<이름>~<서버가 발급한 nonce>'
  const verifyGoogle = async raw => { if (raw === 'bad') return { err: '구글 로그인 정보가 올바르지 않습니다' }; const [tok, nonce = ''] = raw.split('~'); return { sub: 'sub-' + tok, nonce, email: tok.startsWith('admin-') ? 'boss@example.com' : tok + '@example.com' }; };
  const srv = createServer({ dataDir, verifyGoogle, googleClientIds: ['web-id'], adminEmails: ['Boss@example.com'] });
  return new Promise(res => srv.server.listen(0, () => res({ srv, dataDir, port: srv.server.address().port })));
}
async function tok(port, t) { const r = await fetch('http://127.0.0.1:' + port + '/google-nonce'); return t + '~' + (await r.json()).nonce; }
function client(port) {
  const ws = new WebSocket('ws://127.0.0.1:' + port + '/ws'), inbox = [], waiters = [];
  ws.on('message', d => { const m = JSON.parse(d.toString()); const i = waiters.findIndex(w => w.p(m)); if (i >= 0) waiters.splice(i, 1)[0].res(m); else inbox.push(m); });
  const c = {
    send: m => ws.send(JSON.stringify(m)), close: () => ws.close(),
    next(t, ms = 2000) { const p = m => m.t === t; const i = inbox.findIndex(p); if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0]); return new Promise((res, rej) => { const w = { p, res }; waiters.push(w); setTimeout(() => { if (waiters.includes(w)) rej(new Error('timeout ' + t)); }, ms); }); },
  };
  return new Promise(res => ws.on('open', () => res(c)));
}

test('구글 가입 → 이름 정하기 → 다시 로그인, 진행 저장, 관리자 전체 해제', async () => {
  const { srv, port } = await start();
  try {
    const r = await fetch('http://127.0.0.1:' + port + '/config.json');
    assert.strictEqual((await r.json()).googleClientId, 'web-id');
    assert.strictEqual(r.headers.get('access-control-allow-origin'), '*');

    let c = await client(port);
    c.send({ t: 'google', idToken: 'bad' });
    assert.ok((await c.next('authErr')).msg);
    c.send({ t: 'googleSignup', name: '몰래가입' });
    assert.ok((await c.next('authErr')).msg.includes('다시'), '구글 확인 없이 가입 불가');
    c.send({ t: 'google', idToken: await tok(port, 'u1') });
    await c.next('googleName');
    c.send({ t: 'googleSignup', name: 'Bad Name' });
    assert.ok((await c.next('googleName')).err, '이름 규칙');
    c.send({ t: 'googleSignup', name: '구글유저' });
    let ok = await c.next('authOk');
    assert.strictEqual(ok.name, '구글유저'); assert.strictEqual(ok.google, true); assert.strictEqual(ok.unlockAll, false);
    c.send({ t: 'progress', progress: { cleared1: true, cleared2: 'yes', endlessBest: 12 } });
    let pr = await c.next('progress');
    assert.deepStrictEqual([pr.progress.cleared1, pr.progress.cleared2, pr.progress.endlessBest], [true, false, 12]);
    c.send({ t: 'progress', progress: { cleared1: false, endlessBest: 3 } });
    pr = await c.next('progress');
    assert.deepStrictEqual([pr.progress.cleared1, pr.progress.endlessBest], [true, 12], '깬 기록은 되돌릴 수 없음');
    c.close();

    // 같은 구글 계정 → 이름 묻지 않고 바로 로그인, 진행 유지
    c = await client(port);
    c.send({ t: 'google', idToken: await tok(port, 'u1') });
    ok = await c.next('authOk');
    assert.strictEqual(ok.name, '구글유저'); assert.strictEqual(ok.progress.cleared1, true);
    c.close();

    // 구글 계정은 비밀번호 로그인 불가, 이미 있는 이름으로 구글 가입 불가
    c = await client(port);
    c.send({ t: 'login', name: '구글유저', pw: 'anything' });
    assert.ok((await c.next('authErr')).msg.includes('구글'));
    c.send({ t: 'google', idToken: await tok(port, 'u2') });
    await c.next('googleName');
    c.send({ t: 'googleSignup', name: '구글유저' });
    assert.ok((await c.next('googleName')).err.includes('이미'));
    c.close();

    // 관리자 이메일 → unlockAll
    c = await client(port);
    c.send({ t: 'google', idToken: await tok(port, 'admin-1') });
    await c.next('googleName');
    c.send({ t: 'googleSignup', name: '관리자' });
    ok = await c.next('authOk');
    assert.strictEqual(ok.unlockAll, true);
    c.close();

    // 비밀번호 계정은 관리자 아님
    c = await client(port);
    c.send({ t: 'signup', name: 'boss', pw: 'pw1234' });
    ok = await c.next('authOk');
    assert.strictEqual(ok.unlockAll, false);
    c.close();
  } finally { srv.close(); }
});

test('계정 진행은 재시작 후에도 남는다', async () => {
  const { srv, port, dataDir } = await start();
  const c = await client(port);
  c.send({ t: 'google', idToken: await tok(port, 'u9') }); await c.next('googleName');
  c.send({ t: 'googleSignup', name: '저장확인' }); await c.next('authOk');
  c.send({ t: 'progress', progress: { cleared3: true } }); await c.next('progress');
  c.close(); srv.close();   // close() 가 대기 중인 저장을 바로 쓴다
  const srv2 = createServer({ dataDir, verifyGoogle: async raw => ({ sub: 'sub-u9', email: '', nonce: raw.split('~')[1] || '' }), googleClientIds: ['web-id'] });
  await new Promise(r => srv2.server.listen(0, r));
  try {
    const c2 = await client(srv2.server.address().port);
    c2.send({ t: 'google', idToken: await tok(srv2.server.address().port, 'x') });
    const ok = await c2.next('authOk');
    assert.strictEqual(ok.name, '저장확인'); assert.strictEqual(ok.progress.cleared3, true);
    c2.close();
  } finally { srv2.close(); }
});

test('구글 로그인 일회용 확인값: 재사용·위조·누락은 거부', async () => {
  const { srv, port } = await start();
  try {
    const r = await fetch('http://127.0.0.1:' + port + '/google-nonce');
    assert.strictEqual(r.headers.get('access-control-allow-origin'), '*');
    assert.match(r.headers.get('cache-control'), /no-store/);
    const n1 = (await r.json()).nonce; assert.ok(n1 && n1.length >= 20);
    let c = await client(port);
    c.send({ t: 'google', idToken: 'r1' });
    assert.ok((await c.next('authErr')).msg.includes('다시'), 'nonce 없음 거부');
    c.send({ t: 'google', idToken: 'r1~made-up' });
    assert.ok((await c.next('authErr')).msg.includes('다시'), '서버가 발급하지 않은 nonce 거부');
    const [ts, rand, mac] = n1.split('.');
    c.send({ t: 'google', idToken: 'r1~' + ts + '.' + rand + 'x.' + mac });
    assert.ok((await c.next('authErr')).msg.includes('다시'), '서명 안 맞는 nonce 거부');
    c.send({ t: 'google', idToken: 'r1~' + (parseInt(ts, 36) - 20 * 60 * 1000).toString(36) + '.' + rand + '.' + mac });
    assert.ok((await c.next('authErr')).msg.includes('다시'), '시각 바꾼 nonce 거부');
    const t1 = 'r1~' + n1;
    c.send({ t: 'google', idToken: t1 });
    await c.next('googleName');
    c.close();
    c = await client(port);
    c.send({ t: 'google', idToken: t1 });
    assert.ok((await c.next('authErr')).msg.includes('이미'), '같은 토큰 재사용 거부');
    c.close();
    // 같은 토큰을 두 연결이 동시에 보내도 하나만 통과
    const t2 = await tok(port, 'r2'), a1 = await client(port), a2 = await client(port);
    const w1 = Promise.race([a1.next('googleName').then(() => 'ok'), a1.next('authErr').then(() => 'no')]);
    const w2 = Promise.race([a2.next('googleName').then(() => 'ok'), a2.next('authErr').then(() => 'no')]);
    a1.send({ t: 'google', idToken: t2 }); a2.send({ t: 'google', idToken: t2 });
    assert.deepStrictEqual((await Promise.all([w1, w2])).sort(), ['no', 'ok']);
    a1.close(); a2.close();
  } finally { srv.close(); }
});
