'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { nameError, passwordError } = require('../lib/names');
const { pair1v1, form3v3, clampHit, timeoutWinner } = require('../lib/match');
const { UserStore } = require('../server');

test('이름 규칙: 허용', () => {
  for (const n of ['ab', '가나', 'a_b!', '닉네임12345', '<b>x</b>', 'ㅋㅋ', 'dark_kn1', '모르가스99', '~!@#', 'a-b.c']) assert.strictEqual(nameError(n), null, n);
});
test('이름 규칙: 거부', () => {
  for (const n of ['a', '가', 'abcdefghijk', '가나다라마바사아자차카', 'Abc', 'a b', 'abc😀', '中文', 'tab\tx', '', 'ＡＢ', 'é1']) assert.notStrictEqual(nameError(n), null, n);
});
test('이름 규칙: 정확히 10자 경계', () => {
  assert.strictEqual(nameError('가나다라마바사아자차'), null);
  assert.strictEqual(nameError('abcdefghij'), null);
});
test('비밀번호 길이', () => {
  assert.notStrictEqual(passwordError('abc'), null);
  assert.strictEqual(passwordError('abcd'), null);
  assert.notStrictEqual(passwordError(123), null);
});

test('계정: 가입·중복·로그인·토큰 재접속', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nth-'));
  const s = new UserStore(path.join(dir, 'users.json'));
  const r = (await s.signup('모르가스', 'pass1'));
  assert.ok(r.token && r.name === '모르가스');
  assert.ok((await s.signup('모르가스', 'other')).err, '중복 가입은 거부');
  assert.ok((await s.login('모르가스', 'wrong')).err);
  const l = (await s.login('모르가스', 'pass1'));
  assert.ok(l.token);
  assert.ok(s.resume(r.token).err, '새 로그인 후 예전 토큰은 무효');
  assert.strictEqual(s.resume(l.token).name, '모르가스');
  // 디스크에 저장되고 다시 읽힌다 (비밀번호 평문 저장 안 함)
  const raw = fs.readFileSync(path.join(dir, 'users.json'), 'utf8');
  assert.ok(!raw.includes('pass1'));
  const s2 = new UserStore(path.join(dir, 'users.json'));
  assert.strictEqual(s2.resume(l.token).name, '모르가스');
  assert.ok((await s2.signup('모르가스', 'x1234')).err);
  // __proto__ 같은 이름도 안전
  const p = await s2.signup('__proto__', 'abcd');
  assert.strictEqual(p.name, '__proto__');
  assert.strictEqual(({}).salt, undefined, '프로토타입 오염 없음');
  assert.ok((await s2.signup('__proto__', 'abcd')).err);
  assert.ok((await s2.login('__proto__', 'abcd')).token);
  assert.ok((await s2.login('constructor', 'abcd')).err);
});

const G = (...sizes) => sizes.map((n, i) => ({ id: 'g' + i, members: Array.from({ length: n }, (_, j) => 'p' + i + '_' + j) }));
const teamSizes = r => r.teams.map(t => t.reduce((a, g) => a + g.members.length, 0));

test('1대1 매칭: 가장 오래 기다린 둘', () => {
  assert.strictEqual(pair1v1(G(1)), null);
  const r = pair1v1(G(1, 1, 1));
  assert.deepStrictEqual(r.teams.map(t => t[0].id), ['g0', 'g1']);
});
test('3대3 매칭: 그룹을 쪼개지 않고 3:3', () => {
  for (const sizes of [[3, 3], [1, 1, 1, 1, 1, 1], [2, 1, 2, 1], [2, 2, 1, 1], [3, 1, 2], [1, 2, 3]]) {
    const r = form3v3(G(...sizes));
    assert.ok(r, sizes.join(','));
    assert.deepStrictEqual(teamSizes(r), [3, 3], sizes.join(','));
    assert.ok(r.teams.flat().some(g => g.id === 'g0'), '첫 그룹 포함');
  }
  assert.strictEqual(form3v3(G(2, 2, 2)), null, '2+2+2는 3:3 불가');
  assert.strictEqual(form3v3(G(1, 1, 1, 1, 1)), null);
  assert.strictEqual(form3v3([]), null);
});
test('피해 검증·시간초과 판정', () => {
  assert.strictEqual(clampHit(500), 120);
  assert.strictEqual(clampHit(-3), 0);
  assert.strictEqual(clampHit('x'), 0);
  assert.strictEqual(clampHit(NaN), 0);
  assert.strictEqual(timeoutWinner([{ team: 0, hp: 50, maxHp: 100 }, { team: 1, hp: 80, maxHp: 100 }]), 1);
  assert.strictEqual(timeoutWinner([{ team: 0, hp: 50, maxHp: 100 }, { team: 1, hp: 50, maxHp: 100 }]), -1);
  assert.strictEqual(timeoutWinner([{ team: 0, hp: 90, maxHp: 100, dead: true }, { team: 1, hp: 10, maxHp: 100 }]), 1);
});
