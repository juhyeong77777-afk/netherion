'use strict';
// Netherion 서버: 정적 파일(public/) + WebSocket(/ws) 계정·파티·매칭·PvP 중계
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { normalizeName, nameError, passwordError } = require('./lib/names');
const { pair1v1, form3v3, clampHit, timeoutWinner, HITS_PER_SEC } = require('./lib/match');
const { createVerifier } = require('./lib/google');
const envList = v => String(v || '').split(',').map(x => x.trim()).filter(Boolean);

const PUBLIC = path.join(__dirname, 'public');
const MATCH_SECONDS = 180, COUNTDOWN_MS = 3500, PARTY_MAX = 3;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.css': 'text/css; charset=utf-8' };

// ───────── 계정 저장소 ─────────
class UserStore {
  constructor(file) {
    this.file = file;
    // 이름이 '__proto__' 등이어도 안전하도록 프로토타입 없는 객체에 보관
    this.users = Object.create(null);
    try { const raw = JSON.parse(fs.readFileSync(file, 'utf8')).users || {}; for (const k of Object.keys(raw)) this.users[k] = raw[k]; } catch (e) { /* 새 저장소 */ }
    this.byToken = new Map();
    this.byGoogle = new Map();   // 구글 sub -> 이름
    for (const [name, u] of Object.entries(this.users)) { if (u.token) this.byToken.set(u.token, name); if (u.google) this.byGoogle.set(u.google, name); }
    this.saveT = null;
  }
  saveSoon() { if (!this.saveT) this.saveT = setTimeout(() => { this.saveT = null; this.save(); }, 2000); }
  save() {
    if (this.saveT) { clearTimeout(this.saveT); this.saveT = null; }
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ users: this.users }));
    fs.renameSync(tmp, this.file);
  }
  static hash(pw, salt) { return new Promise((res, rej) => crypto.scrypt(pw, salt, 32, (e, k) => (e ? rej(e) : res(k.toString('hex'))))); }
  newToken(name) {
    const u = this.users[name];
    if (u.token) this.byToken.delete(u.token);
    u.token = crypto.randomBytes(32).toString('hex');
    this.byToken.set(u.token, name);
    this.save();
    return u.token;
  }
  async signup(rawName, pw) {
    const name = normalizeName(rawName);
    const err = nameError(name) || passwordError(pw);
    if (err) return { err };
    if (this.users[name]) return { err: '이미 사용 중인 이름입니다' };
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = await UserStore.hash(pw, salt);
    if (this.users[name]) return { err: '이미 사용 중인 이름입니다' };
    this.users[name] = { salt, hash, created: Date.now() };
    return { name, token: this.newToken(name) };
  }
  async login(rawName, pw) {
    const name = normalizeName(rawName);
    const u = this.users[name] || null;
    if (!u || typeof pw !== 'string') return { err: '이름 또는 비밀번호가 틀렸습니다' };
    if (!u.hash) return { err: '구글로 가입한 계정입니다. 구글 로그인을 쓰세요' };
    const a = Buffer.from(await UserStore.hash(pw, u.salt), 'hex'), b = Buffer.from(u.hash, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { err: '이름 또는 비밀번호가 틀렸습니다' };
    return { name, token: this.newToken(name) };
  }
  // 구글 계정: 이미 연결된 이름이 있으면 로그인, 없으면 {need:'name'}
  googleLogin(g) {
    const name = this.byGoogle.get(g.sub);
    if (!name || !this.users[name]) return { need: 'name' };
    if (g.email) this.users[name].gmail = g.email;
    return { name, token: this.newToken(name) };
  }
  googleSignup(g, rawName) {
    if (this.byGoogle.has(g.sub)) return this.googleLogin(g);
    const name = normalizeName(rawName);
    const err = nameError(name);
    if (err) return { err };
    if (this.users[name]) return { err: '이미 사용 중인 이름입니다' };
    this.users[name] = { salt: null, hash: null, google: g.sub, gmail: g.email || '', created: Date.now() };
    this.byGoogle.set(g.sub, name);
    return { name, token: this.newToken(name) };
  }
  // 챕터 진행: 계정에 저장 (깬 챕터는 OR, 무한 모드 기록은 최대값)
  progress(name) {
    const p = (this.users[name] && this.users[name].progress) || {};
    const out = { endlessBest: Math.max(0, Number(p.endlessBest) || 0) };
    for (let i = 1; i <= 7; i++) out['cleared' + i] = p['cleared' + i] === true;
    return out;
  }
  mergeProgress(name, p) {
    const u = this.users[name];
    if (!u || !p || typeof p !== 'object') return this.progress(name);
    const cur = this.progress(name);
    let changed = false;
    for (let i = 1; i <= 7; i++) if (p['cleared' + i] === true && !cur['cleared' + i]) { cur['cleared' + i] = true; changed = true; }
    const eb = Math.min(1e6, Math.max(0, Math.floor(Number(p.endlessBest) || 0)));
    if (eb > cur.endlessBest) { cur.endlessBest = eb; changed = true; }
    if (changed) { u.progress = cur; this.saveSoon(); }
    return cur;
  }
  resume(token) {
    if (typeof token !== 'string') return { err: '세션이 만료되었습니다' };
    const name = this.byToken.get(token);
    return name ? { name, token } : { err: '세션이 만료되었습니다' };
  }
  logout(name) {
    const u = this.users[name];
    if (u && u.token) { this.byToken.delete(u.token); u.token = null; this.save(); }
  }
}

function createServer(opts = {}) {
  const dataDir = opts.dataDir || process.env.NETHERION_DATA || path.join(__dirname, 'server-data');
  const store = new UserStore(path.join(dataDir, 'users.json'));
  const online = new Map();          // name -> client
  const parties = new Map();         // partyId -> {id, leader, members:[name]}
  const queues = { '1v1': [], '3v3': [] }; // 그룹: {id, mode, members:[client], since}
  const matches = new Map();
  const loginFails = new Map();      // 'ip:..' 또는 'name:..' -> [timestamps]
  const signups = new Map();         // ip -> [timestamps]
  const trustProxy = opts.trustProxy ?? process.env.TRUST_PROXY === '1';
  // 구글 로그인: GOOGLE_CLIENT_ID(웹 클라이언트 ID, 쉼표로 여러 개) / 관리자: ADMIN_EMAILS(쉼표) → 모든 챕터 열림
  const googleIds = opts.googleClientIds || envList(process.env.GOOGLE_CLIENT_ID);
  const adminEmails = new Set((opts.adminEmails || envList(process.env.ADMIN_EMAILS)).map(e => e.toLowerCase()));
  const verifyGoogle = opts.verifyGoogle || createVerifier({ audiences: googleIds });
  const isAdmin = name => { const u = store.users[name]; return !!(u && u.google && u.gmail && adminEmails.has(u.gmail)); };
  // 구글 로그인 일회용 확인값(nonce): 서버가 서명해 발급 → 구글 토큰에 실려 돌아옴 → 서명·유효시간 확인 후 '사용됨'으로 기록.
  // 발급할 때는 아무것도 저장하지 않으므로 발급 요청을 쏟아부어도 메모리가 늘지 않는다.
  // '사용됨' 기록은 진짜 구글 토큰이 있어야 생기고, 유효시간이 지나면 지운다. 빼돌린 토큰을 다시 쓰는 것을 막는다.
  const NONCE_TTL = 15 * 60 * 1000;
  const nonceKey = opts.nonceSecret || crypto.randomBytes(32);
  const usedNonces = new Map();      // nonce -> 지워도 되는 시각
  const nonceMac = body => crypto.createHmac('sha256', nonceKey).update(body).digest('base64url').slice(0, 32);
  function issueNonce() {
    const body = Date.now().toString(36) + '.' + crypto.randomBytes(12).toString('base64url');
    return body + '.' + nonceMac(body);
  }
  function takeNonce(n) {
    if (typeof n !== 'string' || n.length > 100) return false;
    const i = n.lastIndexOf('.'); if (i < 0) return false;
    const body = n.slice(0, i), mac = Buffer.from(n.slice(i + 1)), want = Buffer.from(nonceMac(body));
    if (mac.length !== want.length || !crypto.timingSafeEqual(mac, want)) return false;
    const ts = parseInt(body.split('.')[0], 36), now = Date.now();
    if (!(ts <= now + 60 * 1000 && now - ts <= NONCE_TTL)) return false;
    if (usedNonces.has(n)) return false;
    usedNonces.set(n, ts + NONCE_TTL + 60 * 1000);
    return true;
  }
  const nonceSweep = setInterval(() => { const now = Date.now(); for (const [k, t] of usedNonces) if (t < now) usedNonces.delete(k); }, 60 * 1000);
  if (nonceSweep.unref) nonceSweep.unref();
  let seq = 0;
  const nid = p => p + (++seq).toString(36) + crypto.randomBytes(3).toString('hex');

  // ───────── 정적 파일 ─────────
  const server = http.createServer((req, res) => {
    let p;
    try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { res.writeHead(400); return res.end(); }
    if (p === '/') p = '/index.html';
    if (p === '/health') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('ok'); }
    if (p === '/google-nonce') { res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'no-store' }); return res.end(JSON.stringify({ nonce: issueNonce() })); }
    if (p === '/config.json') { res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'no-cache' }); return res.end(JSON.stringify({ googleClientId: googleIds[0] || '' })); }
    const file = path.normalize(path.join(PUBLIC, p));
    if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('not found'); }
      const ext = path.extname(file).toLowerCase();
      res.writeHead(200, {
        'content-type': MIME[ext] || 'application/octet-stream',
        'content-length': st.size,
        'cache-control': p.startsWith('/data/') ? 'public, max-age=86400' : 'no-cache',
      });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file).pipe(res);
    });
  });

  // ───────── WebSocket ─────────
  // 앱(APK/PWA)에서도 접속하므로 Origin 은 제한하지 않는다. 인증은 토큰/비밀번호로만.
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });
  const send = (c, msg) => { if (c && c.ws.readyState === 1) c.ws.send(JSON.stringify(msg)); };

  function partyOf(c) { return c.partyId ? parties.get(c.partyId) : null; }
  function sendParty(party) {
    for (const n of party.members) send(online.get(n), { t: 'party', leader: party.leader, members: party.members.map(m => ({ name: m, heroId: online.get(m)?.heroId || null })) });
  }
  function leaveParty(c) {
    const party = partyOf(c);
    if (!party) return;
    cancelQueue(c, '파티 구성이 바뀌어 매칭이 취소되었습니다');
    party.members = party.members.filter(n => n !== c.name);
    c.partyId = null;
    send(c, { t: 'party', leader: null, members: [] });
    if (party.members.length <= 1) {
      for (const n of party.members) { const o = online.get(n); if (o) { o.partyId = null; send(o, { t: 'party', leader: null, members: [] }); } }
      parties.delete(party.id);
    } else {
      if (party.leader === c.name) party.leader = party.members[0];
      sendParty(party);
    }
  }
  function groupOf(c) {
    for (const mode of Object.keys(queues)) { const g = queues[mode].find(g => g.members.includes(c)); if (g) return g; }
    return null;
  }
  function cancelQueue(c, why) {
    const g = groupOf(c);
    if (!g) return;
    queues[g.mode] = queues[g.mode].filter(x => x !== g);
    for (const m of g.members) send(m, { t: 'queue', mode: null, msg: why || null });
  }
  function enqueue(members, mode) {
    for (const m of members) {
      if (m.match) return send(members[0], { t: 'error', msg: '이미 대전 중인 멤버가 있습니다' });
      if (groupOf(m)) return send(members[0], { t: 'error', msg: '이미 매칭 중입니다' });
      if (!m.heroId) return send(members[0], { t: 'error', msg: m.name + ' 님이 영웅을 고르지 않았습니다' });
    }
    const g = { id: nid('g'), mode, members, since: Date.now() };
    queues[mode].push(g);
    for (const m of members) send(m, { t: 'queue', mode, since: g.since });
    tryMatch();
  }
  function tryMatch() {
    for (;;) {
      const r = pair1v1(queues['1v1']);
      if (!r) break;
      startMatch('1v1', r.teams.map(t => t.flatMap(g => g.members)), r.teams.flat());
    }
    for (;;) {
      const r = form3v3(queues['3v3']);
      if (!r) break;
      startMatch('3v3', r.teams.map(t => t.flatMap(g => g.members)), r.teams.flat());
    }
  }
  function startMatch(mode, teams, usedGroups = []) {
    for (const g of usedGroups) queues[g.mode] = queues[g.mode].filter(x => x !== g);
    const id = nid('m');
    const match = { id, mode, players: new Map(), startAt: Date.now() + COUNTDOWN_MS, endsAt: Date.now() + COUNTDOWN_MS + MATCH_SECONDS * 1000, ended: false };
    teams.forEach((team, ti) => team.forEach((c, slot) => {
      match.players.set(c.name, { c, name: c.name, heroId: c.heroId, team: ti, slot, hp: 1, maxHp: 1, dead: false, left: false, dealt: 0, hits: [] });
      c.match = match;
    }));
    matches.set(id, match);
    const list = [...match.players.values()].map(p => ({ name: p.name, heroId: p.heroId, team: p.team, slot: p.slot }));
    for (const p of match.players.values()) send(p.c, { t: 'matchStart', id, mode, you: p.name, players: list, countdownMs: COUNTDOWN_MS, seconds: MATCH_SECONDS });
    return match;
  }
  function broadcast(match, msg, except) {
    for (const p of match.players.values()) if (p.c !== except && !p.left) send(p.c, msg);
  }
  function checkEnd(match, reason) {
    if (match.ended) return;
    const alive = [0, 0];
    for (const p of match.players.values()) if (!p.dead && !p.left) alive[p.team]++;
    let winner = null;
    if (alive[0] === 0 && alive[1] === 0) winner = -1;
    else if (alive[0] === 0) winner = 1;
    else if (alive[1] === 0) winner = 0;
    else if (reason === 'timeout') winner = timeoutWinner([...match.players.values()]);
    if (winner === null) return;
    match.ended = true;
    const stats = [...match.players.values()].map(p => ({ name: p.name, team: p.team, heroId: p.heroId, dealt: Math.round(p.dealt), dead: p.dead || p.left }));
    for (const p of match.players.values()) { if (!p.left) send(p.c, { t: 'matchEnd', winner, reason: reason || 'ko', stats }); if (p.c.match === match) p.c.match = null; }
    matches.delete(match.id);
  }
  function playerIn(c) { return c.match && !c.match.ended ? c.match.players.get(c.name) : null; }
  function validTarget(c, to) {
    const me = playerIn(c);
    if (!me || me.dead || me.left || Date.now() < c.match.startAt) return null;
    const tg = c.match.players.get(String(to));
    if (!tg || tg.team === me.team || tg.dead || tg.left) return null;
    const now = Date.now();
    me.hits = me.hits.filter(t => now - t < 1000);
    if (me.hits.length >= HITS_PER_SEC) return null;
    me.hits.push(now);
    return { me, tg };
  }
  function leaveMatch(c) {
    const me = playerIn(c);
    if (!me) { c.match = null; return; }
    const match = c.match;
    me.left = true; me.dead = true;
    broadcast(match, { t: 'dead', name: me.name, left: true }, c);
    c.match = null;
    checkEnd(match);
  }

  const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const str = (v, max = 24) => (typeof v === 'string' ? v.slice(0, max) : '');

  function authed(c, r) {
    if (c.ws.readyState !== 1) return;
    if (r.err) return send(c, { t: 'authErr', msg: r.err });
    const old = online.get(r.name);
    if (old && old !== c) { send(old, { t: 'kicked', msg: '다른 곳에서 로그인했습니다' }); dropClient(old); try { old.ws.close(); } catch (e) {} }
    c.name = r.name;
    online.set(r.name, c);
    c.pendingGoogle = null;
    send(c, { t: 'authOk', name: r.name, token: r.token, online: online.size, google: !!store.users[r.name].google, progress: store.progress(r.name), unlockAll: isAdmin(r.name) });
  }

  function onMessage(c, msg) {
    const t = msg && msg.t;
    if (!c.name) {
      if (c.authBusy) return;
      const now = Date.now(), W = 5 * 60 * 1000;
      const recent = key => { const a = (loginFails.get(key) || []).filter(x => now - x < W); loginFails.set(key, a); return a; };
      if (t === 'signup') {
        const s = (signups.get(c.ip) || []).filter(x => now - x < 60 * 60 * 1000);
        signups.set(c.ip, s);
        if (s.length >= 20) return send(c, { t: 'authErr', msg: '가입 시도가 너무 많습니다. 잠시 뒤에 다시 시도하세요' });
        c.authBusy = true;
        return store.signup(msg.name, msg.pw).then(r => { if (!r.err) s.push(now); authed(c, r); }).catch(() => send(c, { t: 'authErr', msg: '서버 오류' })).finally(() => { c.authBusy = false; });
      }
      if (t === 'resume') return authed(c, store.resume(msg.token));
      if (t === 'google') {
        const ipF = recent('ip:' + c.ip);
        if (ipF.length >= 30) return send(c, { t: 'authErr', msg: '로그인 시도가 너무 많습니다. 5분 뒤에 다시 시도하세요' });
        c.authBusy = true;
        return verifyGoogle(msg.idToken).then(g => {
          if (g.err) { ipF.push(now); return send(c, { t: 'authErr', msg: g.err }); }
          if (!takeNonce(g.nonce)) { ipF.push(now); return send(c, { t: 'authErr', msg: '구글 로그인이 만료되었거나 이미 사용되었습니다. 다시 시도하세요' }); }
          const r = store.googleLogin(g);
          if (r.need) { c.pendingGoogle = { sub: g.sub, email: g.email, until: Date.now() + 10 * 60 * 1000 }; return send(c, { t: 'googleName', suggest: '' }); }
          authed(c, r);
        }).catch(() => send(c, { t: 'authErr', msg: '서버 오류' })).finally(() => { c.authBusy = false; });
      }
      if (t === 'googleSignup') {
        const g = c.pendingGoogle;
        if (!g || Date.now() > g.until) { c.pendingGoogle = null; return send(c, { t: 'authErr', msg: '구글 로그인을 다시 해 주세요' }); }
        const s = (signups.get(c.ip) || []).filter(x => now - x < 60 * 60 * 1000);
        signups.set(c.ip, s);
        if (s.length >= 20) return send(c, { t: 'authErr', msg: '가입 시도가 너무 많습니다. 잠시 뒤에 다시 시도하세요' });
        const r = store.googleSignup(g, msg.name);
        if (r.err) return send(c, { t: 'googleName', err: r.err });
        s.push(now);
        return authed(c, r);
      }
      if (t === 'login') {
        const ipF = recent('ip:' + c.ip), nameF = recent('name:' + normalizeName(msg.name));
        if (ipF.length >= 30 || nameF.length >= 10) return send(c, { t: 'authErr', msg: '로그인 시도가 너무 많습니다. 5분 뒤에 다시 시도하세요' });
        c.authBusy = true;
        return store.login(msg.name, msg.pw).then(r => { if (r.err) { ipF.push(now); nameF.push(now); } authed(c, r); }).catch(() => send(c, { t: 'authErr', msg: '서버 오류' })).finally(() => { c.authBusy = false; });
      }
      return send(c, { t: 'authErr', msg: '로그인이 필요합니다' });
    }
    switch (t) {
      case 'logout': store.logout(c.name); dropClient(c); return send(c, { t: 'loggedOut' });
      case 'progress': return send(c, { t: 'progress', progress: store.mergeProgress(c.name, msg.progress), unlockAll: isAdmin(c.name) });
      case 'setHero': if (typeof msg.heroId === 'string' && /^[A-Z][0-9]{2}$/.test(msg.heroId)) { c.heroId = msg.heroId; const p = partyOf(c); if (p) sendParty(p); } return;
      case 'queue': {
        const mode = msg.mode === '3v3' ? '3v3' : '1v1';
        const party = partyOf(c);
        if (party && party.members.length > 1) {
          if (party.leader !== c.name) return send(c, { t: 'error', msg: '파티장만 매칭을 시작할 수 있습니다' });
          if (mode === '1v1') return send(c, { t: 'error', msg: '파티 상태에서는 1대1 랜덤 매칭을 할 수 없습니다 (친구 대결을 쓰세요)' });
          return enqueue(party.members.map(n => online.get(n)).filter(Boolean), mode);
        }
        return enqueue([c], mode);
      }
      case 'cancelQueue': return cancelQueue(c, '매칭을 취소했습니다');
      case 'invite': {
        const to = online.get(normalizeName(msg.name));
        if (!to || to === c) return send(c, { t: 'error', msg: '접속 중인 사용자가 아닙니다' });
        let party = partyOf(c);
        if (party && party.members.length >= PARTY_MAX) return send(c, { t: 'error', msg: '파티는 최대 3명입니다' });
        if (partyOf(to)) return send(c, { t: 'error', msg: to.name + ' 님은 이미 다른 파티에 있습니다' });
        to.invites.add(c.name);
        send(to, { t: 'invited', from: c.name });
        return send(c, { t: 'info', msg: to.name + ' 님에게 초대를 보냈습니다' });
      }
      case 'inviteReply': {
        const from = normalizeName(msg.from);
        if (!c.invites.has(from)) return;
        c.invites.delete(from);
        const inviter = online.get(from);
        if (!msg.accept) { if (inviter) send(inviter, { t: 'info', msg: c.name + ' 님이 초대를 거절했습니다' }); return; }
        if (!inviter) return send(c, { t: 'error', msg: '초대한 사용자가 접속을 종료했습니다' });
        if (partyOf(c)) leaveParty(c);
        let party = partyOf(inviter);
        if (!party) { party = { id: nid('p'), leader: inviter.name, members: [inviter.name] }; parties.set(party.id, party); inviter.partyId = party.id; }
        if (party.members.length >= PARTY_MAX) return send(c, { t: 'error', msg: '파티가 가득 찼습니다' });
        cancelQueue(inviter, '파티 구성이 바뀌어 매칭이 취소되었습니다');
        party.members.push(c.name); c.partyId = party.id;
        return sendParty(party);
      }
      case 'leaveParty': return leaveParty(c);
      case 'partyStart': {
        const party = partyOf(c);
        if (!party || party.leader !== c.name) return send(c, { t: 'error', msg: '파티장만 시작할 수 있습니다' });
        const members = party.members.map(n => online.get(n)).filter(Boolean);
        if (msg.mode === 'duel') {
          if (members.length !== 2) return send(c, { t: 'error', msg: '친구 1대1 대결은 파티 2명일 때만 가능합니다' });
          for (const m of members) { if (m.match || groupOf(m)) return send(c, { t: 'error', msg: '대전/매칭 중인 멤버가 있습니다' }); if (!m.heroId) return send(c, { t: 'error', msg: m.name + ' 님이 영웅을 고르지 않았습니다' }); }
          return void startMatch('duel', [[members[0]], [members[1]]]);
        }
        return enqueue(members, '3v3');
      }
      case 'state': {
        const me = playerIn(c);
        if (!me) return;
        me.hp = num(msg.hp, me.hp); me.maxHp = Math.max(1, num(msg.maxHp, me.maxHp));
        const out = { t: 'state', name: c.name };
        for (const k of ['x', 'y', 'ang', 'vel', 'hp', 'maxHp', 'vt', 'vm', 'z', 'sh', 'invis', 'dead']) out[k] = num(msg[k]);
        out.vs = str(msg.vs, 2); out.cc = str(msg.cc, 8);
        if (Array.isArray(msg.shots)) out.shots = msg.shots.slice(0, 12).map(s => ({ x: num(s && s.x), y: num(s && s.y), c: str(s && s.c, 9) }));
        return broadcast(c.match, out, c);
      }
      case 'fx': {
        const me = playerIn(c);
        if (!me || !Array.isArray(msg.list)) return;
        const list = msg.list.slice(0, 20).map(f => ({ k: f && f.k === 'b' ? 'b' : 'r', x: num(f.x), y: num(f.y), u: num(f.u), v: num(f.v), r: Math.min(600, num(f.r)), w: Math.min(80, num(f.w)), t: Math.min(3, num(f.t)), c: str(f.c, 9) }));
        return broadcast(c.match, { t: 'fx', name: c.name, list }, c);
      }
      case 'hit': {
        const v = validTarget(c, msg.to);
        if (!v) return;
        const dmg = clampHit(msg.dmg);
        if (!dmg) return;
        v.me.dealt += dmg;
        return send(v.tg.c, { t: 'hit', from: c.name, dmg, fx: num(msg.fx), fy: num(msg.fy) });
      }
      case 'cc': {
        const v = validTarget(c, msg.to);
        if (!v) return;
        const out = { t: 'cc', from: c.name, fx: num(msg.fx), fy: num(msg.fy) };
        if (msg.stun) out.stun = Math.min(1, Math.max(0, num(msg.stun)));
        if (msg.air) out.air = Math.min(1, Math.max(0, num(msg.air)));
        if (Array.isArray(msg.slow)) out.slow = [Math.min(.6, Math.max(0, num(msg.slow[0]))), Math.min(3, Math.max(0, num(msg.slow[1])))];
        if (msg.knock) out.knock = Math.min(400, Math.max(0, num(msg.knock)));
        return send(v.tg.c, out);
      }
      case 'dead': {
        const me = playerIn(c);
        if (!me || me.dead) return;
        me.dead = true; me.hp = 0;
        broadcast(c.match, { t: 'dead', name: c.name, by: str(msg.by) }, c);
        return checkEnd(c.match);
      }
      case 'leaveMatch': return leaveMatch(c);
      default: return;
    }
  }

  function dropClient(c) {
    if (!c.name) return;
    leaveMatch(c);
    cancelQueue(c, '멤버가 나가서 매칭이 취소되었습니다');
    leaveParty(c);
    if (online.get(c.name) === c) online.delete(c.name);
    c.name = null;
  }

  wss.on('connection', (ws, req) => {
    // 프록시(Render 등) 뒤에서는 TRUST_PROXY=1 일 때만 X-Forwarded-For 를 믿는다
    const ip = (trustProxy && (req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || '?';
    const c = { ws, ip, name: null, heroId: null, partyId: null, match: null, invites: new Set(), alive: true };
    ws.on('pong', () => { c.alive = true; });
    ws.on('message', data => {
      let msg;
      try { msg = JSON.parse(data.toString()); } catch (e) { return; }
      if (!msg || typeof msg !== 'object') return;
      try { onMessage(c, msg); } catch (e) { console.error('message error', e); }
    });
    ws.on('close', () => dropClient(c));
    ws.on('error', () => {});
  });

  const tick = setInterval(() => {
    tryMatch();
    const now = Date.now();
    for (const m of [...matches.values()]) if (now >= m.endsAt) checkEnd(m, 'timeout');
  }, 1000);
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) { if (ws._nAlive === false) { ws.terminate(); continue; } ws._nAlive = false; ws.ping(); }
  }, 30000);
  wss.on('connection', ws => { ws._nAlive = true; ws.on('pong', () => { ws._nAlive = true; }); });

  function close() { if (store.saveT) store.save(); clearInterval(tick); clearInterval(heartbeat); clearInterval(nonceSweep); for (const ws of wss.clients) ws.terminate(); wss.close(); server.close(); }
  return { server, wss, close, store, _state: { online, parties, queues, matches } };
}

module.exports = { createServer, UserStore };

if (require.main === module) {
  const port = Number(process.env.PORT) || 8080;
  const srv = createServer();
  srv.server.listen(port, () => console.log('Netherion 서버 실행 중: http://localhost:' + port));
  // 호스팅 재시작(SIGTERM) 때 저장 대기 중인 진행을 디스크에 쓰고 끝낸다
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { try { srv.close(); } catch (e) {} process.exit(0); });
}
