'use strict';
// Netherion 온라인: 로그인/가입, 로비(파티·초대·매칭), 1대1/3대3 영웅 PvP 동기화.
// 게임 스크립트(index.html)의 전역(hero, mobs, state, menu, btn ...)을 그대로 사용한다.

// ───────── 공통 ─────────
const NAME_RE = /^[a-z0-9가-힣ㄱ-ㅎㅏ-ㅣ!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]{2,10}$/u; // lib/names.js 와 동일
const PVP_DMG = 0.55;          // 영웅 스킬은 몹 기준이라 플레이어 상대로는 줄인다
// 영웅별 대전 피해 배율: 20명 전 조합(190경기) 시뮬레이션으로 승률 40~60% 를 목표로 맞춘 값 (docs/BALANCE.md, tools/balance-model.js)
const PVP_TUNE = { M01: 1.8, M02: 1.55, M03: 1.1, F01: 0.85, F02: 0.4, F03: 1.15, A01: 0.9, A02: 1.45, A03: 0.75, T01: 1.8, T02: 0.75, T03: 0.95, R01: 0.8, R02: 1, R03: 1.55, N01: 1.05, N02: 1.55, N03: 1.8, N04: 1.8, N05: 0.9 };
const SEND_HZ = 20, INTERP_MS = 100;
const CFG = window.NETHERION_CONFIG || {};   // public/config.js: 기본 서버 주소·구글 클라이언트 ID
const SESSION_KEY = 'netherion.session', SERVER_KEY = 'netherion.server', PVP_HERO_KEY = 'netherion.pvpHero';
const esc = s => String(s).replace(/[&<>"'`]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' })[c]);
function nameErrorClient(raw) {
  const name = String(raw || '').normalize('NFC'), len = [...name].length;
  if (len < 2 || len > 10) return '이름은 2~10자여야 합니다';
  if (/[A-Z]/.test(name)) return '영어는 소문자만 쓸 수 있습니다';
  if (/\s/.test(name)) return '공백은 쓸 수 없습니다';
  if (!NAME_RE.test(name)) return '영어 소문자, 숫자, 한글, 특수기호만 쓸 수 있습니다';
  return null;
}
const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} };

(function injectStyle() {
  const st = document.createElement('style');
  st.textContent = `
  #panel input.netin{font:inherit;font-size:1em;width:16em;max-width:80vw;padding:.45em .6em;margin:.25em;border-radius:.3em;border:.1em solid #8a7140;background:#0b1220;color:#f3e2b6;user-select:text;-webkit-user-select:text}
  #panel .netform{display:flex;flex-direction:column;align-items:center;gap:.15em;margin-top:.4em}
  #panel .netmsg{min-height:1.4em;color:#ff9a8a;font-size:.9em;white-space:normal}
  #panel .netok{color:#9fe3a0}
  #panel .netbox{margin:.5em auto;max-width:40em;text-align:left;background:#0b1220aa;border:.08em solid #5d4f86;border-radius:.35em;padding:.5em .8em;white-space:normal;line-height:1.6}
  #panel .netbox b{color:#f3d796}
  #netPop{position:absolute;z-index:20;top:4%;right:2%;max-width:22em;background:#141d2ef2;border:.12em solid #c8a45a;border-radius:.4em;padding:.7em .9em;color:#f3e2b6;font-size:.9em;box-shadow:0 .4em 1.2em #000b}
  #netPop[hidden]{display:none}
  #netPop .btn{padding:.35em .9em;font-size:.9em;margin:.4em .3em 0 0}
  #netQ{position:absolute;inset:0;z-index:18;display:grid;place-items:center;background:#000a}
  #netQ[hidden]{display:none}
  #netQ .qbox{min-width:16em;max-width:90%;background:#141d2ef7;border:.12em solid #b46cff;border-radius:.5em;padding:1.1em 1.6em;text-align:center;color:#f3e2b6;box-shadow:0 0 1.4em #b46cff55}
  #netQ .qspin{width:2.6em;height:2.6em;margin:.2em auto .6em;border-radius:50%;border:.28em solid #b46cff33;border-top-color:#d3a8ff;animation:netspin 1s linear infinite}
  @keyframes netspin{to{transform:rotate(360deg)}}
  #netQ .qt{font-size:1.5em;font-weight:800;color:#f3d796;letter-spacing:.05em}
  #netQ .qtime{font-size:2em;font-weight:800;margin:.15em 0;color:#fff}
  #netQ .qsub{color:#b9c2d8;font-size:.9em;line-height:1.6}
  #netQ .btn{margin:.8em .3em 0}
  #pvpEsc{position:absolute;inset:0;z-index:15;display:grid;place-items:center;background:#0008}
  #pvpEsc[hidden]{display:none}
  #pvpEsc div{background:#141d2ef2;border:.12em solid #c8a45a;border-radius:.4em;padding:1em 1.4em;text-align:center;color:#f3e2b6}
  #pvpEsc .btn{margin:.6em .3em 0}`;
  document.head.appendChild(st);
  const pop = document.createElement('div'); pop.id = 'netPop'; pop.hidden = true; $('stage').appendChild(pop);
  const nq = document.createElement('div'); nq.id = 'netQ'; nq.hidden = true; $('stage').appendChild(nq);
  const pe = document.createElement('div'); pe.id = 'pvpEsc'; pe.hidden = true; $('stage').appendChild(pe);
})();

// ───────── 연결 ─────────
const Net = {
  ws: null, name: null, token: null, offline: false, ready: false,
  party: { leader: null, members: [] }, queue: null, queueSince: 0, invites: [], heroId: lsGet(PVP_HERO_KEY) || null,
  pending: null, reconnectT: null, lastErr: '',
  inApp() { return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); },
  needsServerUrl() { return !CFG.server && (this.inApp() || !/^https?:$/.test(location.protocol)); },
  baseUrl() {
    if (CFG.server) return String(CFG.server).replace(/\/+$/, '');
    if (!this.needsServerUrl()) return location.origin;
    const s = (lsGet(SERVER_KEY) || '').trim().replace(/\/+$/, '');
    return s || null;
  },
  wsUrl() { const b = this.baseUrl(); return b ? b.replace(/^http/i, 'ws') + '/ws' : null; },
  connect(onOpen) {
    const url = this.wsUrl();
    if (!url) { onOpen && onOpen(new Error('서버 주소를 입력하세요')); return; }
    if (this.ws && this.ws.readyState <= 1) { if (this.ws.readyState === 1) onOpen && onOpen(); else this.pending = onOpen; return; }
    let ws;
    try { ws = new WebSocket(url); } catch (e) { onOpen && onOpen(new Error('서버 주소가 올바르지 않습니다')); return; }
    this.ws = ws; this.pending = onOpen || null;
    ws.onopen = () => { const f = this.pending; this.pending = null; f && f(); };
    ws.onmessage = ev => { let m; try { m = JSON.parse(ev.data); } catch (e) { return; } try { onNet(m); } catch (e) { console.error(e); } };
    ws.onclose = () => {
      const f = this.pending; this.pending = null;
      if (f) f(new Error('서버에 연결할 수 없습니다'));
      const wasReady = this.ready; this.ready = false; this.ws = null;
      if (pvp) pvpFinish({ winner: null, reason: 'disconnect', stats: [] });
      this.queue = null; queueOverlay();
      if (wasReady && this.token) { toast('서버 연결이 끊겼습니다 · 다시 연결 중'); this.scheduleReconnect(); }
    };
    ws.onerror = () => {};
  },
  scheduleReconnect() {
    clearTimeout(this.reconnectT);
    this.reconnectT = setTimeout(() => this.connect(err => { if (err) return this.scheduleReconnect(); this.send({ t: 'resume', token: this.token }); }), 2500);
  },
  send(m) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); },
  saveSession() { lsSet(SESSION_KEY, this.token ? JSON.stringify({ name: this.name, token: this.token }) : null); },
};

// ───────── 로그인 / 가입 화면 ─────────
function authScreen(mode = 'login', msg = '') {
  Net.offline = false;
  const needUrl = Net.needsServerUrl();
  const signup = mode === 'signup';
  menu('auth', 'NETHERION', '네더리온 · ' + (signup ? '가입하기' : '로그인'),
    `<div class="netform">
      ${needUrl ? `<input class="netin" id="netServer" placeholder="서버 주소 (예: https://netherion.onrender.com)" autocomplete="url">` : ''}
      <input class="netin" id="netName" placeholder="이름 (2~10자)" maxlength="10" autocomplete="username" autocapitalize="none" spellcheck="false">
      <input class="netin" id="netPw" type="password" placeholder="비밀번호 (4자 이상)" autocomplete="${signup ? 'new-password' : 'current-password'}">
      ${signup ? '<input class="netin" id="netPw2" type="password" placeholder="비밀번호 확인" autocomplete="new-password">' : ''}
      <div class="netmsg" id="netMsg"></div>
      <div id="netGoogle" style="min-height:2.6em;display:flex;justify-content:center;margin:.2em 0"></div>
      ${signup ? '<small style="color:#9aa6bb">이름: 영어 소문자 · 숫자 · 한글 · 특수기호, 2~10자, 중복 불가</small>' : ''}
    </div>`,
    [btn(signup ? '가입하기' : '로그인', () => submitAuth(mode)),
     btn(signup ? '이미 계정이 있어요 · 로그인' : '처음이에요 · 가입하기', () => authScreen(signup ? 'login' : 'signup')),
     (() => { const b = btn('서버 없이 혼자하기', playOffline); b.classList.add('back'); return b; })()]);
  if (needUrl) $('netServer').value = lsGet(SERVER_KEY) || '';
  $('netMsg').textContent = msg || '';
  const nameIn = $('netName');
  nameIn.addEventListener('input', () => { if (signup) { const e = nameErrorClient(nameIn.value); $('netMsg').textContent = nameIn.value && e ? e : ''; } });
  for (const id of ['netServer', 'netName', 'netPw', 'netPw2']) { const el = $(id); if (el) el.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submitAuth(mode); } }); }
  (needUrl && !$('netServer').value ? $('netServer') : nameIn).focus({ preventScroll: true });
  mountGoogleButton(signup);
}
function submitAuth(mode) {
  const name = $('netName').value.normalize('NFC'), pw = $('netPw').value, msgEl = $('netMsg');
  msgEl.classList.remove('netok');
  if (!applyServerField()) return;
  const err = mode === 'signup' ? nameErrorClient(name) : (name ? null : '이름을 입력하세요');
  if (err) { msgEl.textContent = err; return; }
  if ([...pw].length < 4) { msgEl.textContent = '비밀번호는 4자 이상이어야 합니다'; return; }
  if (mode === 'signup' && pw !== $('netPw2').value) { msgEl.textContent = '비밀번호 확인이 다릅니다'; return; }
  msgEl.textContent = '서버에 연결 중…'; msgEl.classList.add('netok');
  Net.connect(e => {
    if (e) { if (state === 'auth') { msgEl.classList.remove('netok'); msgEl.textContent = e.message + ' · "서버 없이 혼자하기"로 혼자 플레이할 수 있습니다'; } return; }
    Net.send({ t: mode === 'signup' ? 'signup' : 'login', name, pw });
  });
}
function applyServerField() {
  if (!Net.needsServerUrl()) return true;
  const u = $('netServer').value.trim();
  if (!/^https?:\/\/[^\s/]+/i.test(u)) { $('netMsg').classList.remove('netok'); $('netMsg').textContent = '서버 주소를 http:// 또는 https:// 로 입력하세요'; return false; }
  if (u.replace(/\/+$/, '') !== (lsGet(SERVER_KEY) || '') && Net.ws) { try { Net.ws.close(); } catch (e) {} }
  lsSet(SERVER_KEY, u.replace(/\/+$/, ''));
  return true;
}

// ───────── 구글 로그인 ─────────
// 웹: 구글 공식 버튼(GIS). 안드로이드 앱: 네이티브 플러그인(@capgo/capacitor-social-login).
let googleIdCache = null;
async function googleClientId() {
  if (CFG.googleClientId) return CFG.googleClientId;
  if (googleIdCache) return googleIdCache;
  const b = Net.baseUrl(); if (!b) return '';
  try { const r = await fetch(b + '/config.json', { cache: 'no-store' }); googleIdCache = (await r.json()).googleClientId || ''; } catch (e) { return ''; }
  return googleIdCache;
}
function loadScript(src) {
  return new Promise((res, rej) => { if (document.querySelector(`script[src="${src}"]`)) return res(); const s = document.createElement('script'); s.src = src; s.async = true; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
}
function googleMsg(t, ok) { const el = $('netMsg'); if (!el) return; el.classList.toggle('netok', !!ok); el.textContent = t; }
function sendGoogleToken(idToken) {
  if (!idToken) return googleMsg('구글 로그인 정보를 받지 못했습니다');
  googleMsg('서버에 연결 중…', true);
  Net.connect(e => { if (e) return googleMsg(e.message); Net.send({ t: 'google', idToken }); });
}
async function mountGoogleButton(signup) {
  const box = $('netGoogle'); if (!box) return;
  if (Net.needsServerUrl() && !lsGet(SERVER_KEY)) { box.innerHTML = ''; return; }   // 서버 주소를 먼저 알아야 한다
  const id = await googleClientId();
  if (!id || !$('netGoogle') || state !== 'auth') return;
  if (Net.inApp()) {
    box.innerHTML = '';
    const b = btn('G  구글로 ' + (signup ? '가입하기' : '로그인'), appGoogleLogin); b.style.background = '#fff'; b.style.color = '#222';
    box.appendChild(b);
    return;
  }
  try { await loadScript('https://accounts.google.com/gsi/client'); } catch (e) { return; }
  if (!window.google || !google.accounts || !$('netGoogle') || state !== 'auth') return;
  google.accounts.id.initialize({ client_id: id, callback: r => { if (!applyServerField()) return; sendGoogleToken(r && r.credential); }, ux_mode: 'popup', auto_select: false, cancel_on_tap_outside: true });
  box.innerHTML = '';
  google.accounts.id.renderButton(box, { theme: 'filled_black', size: 'large', shape: 'pill', text: signup ? 'signup_with' : 'signin_with', locale: 'ko' });
}
async function appGoogleLogin() {
  if (!applyServerField()) return;
  try {
    const id = await googleClientId();
    if (!id) return googleMsg('서버에 구글 로그인이 설정되지 않았습니다');
    // @capacitor/core를 번들하지 않아서 window.Capacitor에는 registerPlugin이 없다(네이티브 브리지만 있음).
    // 브리지의 nativePromise로 플러그인 메서드를 직접 부른다.
    const C = window.Capacitor;
    const SL = (method, opts) => C.registerPlugin ? C.registerPlugin('SocialLogin')[method](opts) : C.nativePromise('SocialLogin', method, opts);
    // 로그인에는 idToken만 필요하다. scopes를 넘기면 기본 MainActivity에서 플러그인이 무조건 거부하므로 넘기지 않는다
    // (email·profile·openid는 기본으로 포함됨). 추가 권한 확인 단계도 건너뛴다.
    await SL('initialize', { google: { webClientId: id, skipAuthOnlyAuthorizationAfterSignIn: true } });
    const r = await SL('login', { provider: 'google', options: {} });
    sendGoogleToken(r && r.result && r.result.idToken);
  } catch (e) {
    const m = String((e && e.message) || e || '');
    if (/cancel/i.test(m)) return googleMsg('구글 로그인을 취소했습니다');
    if (/developer console|28444|sha-?1/i.test(m)) return googleMsg('구글 로그인 설정 오류: 구글 클라우드에 이 앱(패키지·SHA-1)이 등록되지 않았습니다');
    googleMsg('구글 로그인 실패: ' + (m || '알 수 없는 오류'));
  }
}
// 구글로 처음 들어온 사람: 게임 이름 정하기
function googleNameScreen(err) {
  menu('auth', 'NETHERION', '네더리온 · 구글로 가입하기',
    `<div class="netform">
      <div style="color:#cfd5e6">게임에서 쓸 이름을 정하세요</div>
      <input class="netin" id="netName" placeholder="이름 (2~10자)" maxlength="10" autocapitalize="none" spellcheck="false">
      <div class="netmsg" id="netMsg"></div>
      <small style="color:#9aa6bb">이름: 영어 소문자 · 숫자 · 한글 · 특수기호, 2~10자, 중복 불가</small>
    </div>`,
    [btn('이 이름으로 가입', submitGoogleName), (() => { const b = btn('취소', () => authScreen('login')); b.classList.add('back'); return b; })()]);
  const nameIn = $('netName');
  $('netMsg').textContent = err || '';
  nameIn.addEventListener('input', () => { const e = nameErrorClient(nameIn.value); $('netMsg').textContent = nameIn.value && e ? e : ''; });
  nameIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submitGoogleName(); } });
  nameIn.focus({ preventScroll: true });
}
function submitGoogleName() {
  const name = $('netName').value.normalize('NFC'), e = nameErrorClient(name);
  if (e) { $('netMsg').textContent = e; return; }
  $('netMsg').textContent = '';
  Net.send({ t: 'googleSignup', name });
}

// ───────── 챕터 진행: 계정과 동기화 ─────────
function progressPayload() { const o = { endlessBest: progress.endlessBest || 0 }; for (let i = 1; i <= 7; i++) o['cleared' + i] = progress['cleared' + i] === true; return o; }
function applyAccountProgress(p, unlockAll) {
  window.NETHERION_UNLOCK_ALL = !!unlockAll;
  if (!p) return;
  let changed = false;
  for (let i = 1; i <= 7; i++) if (p['cleared' + i] === true && progress['cleared' + i] !== true) { progress['cleared' + i] = true; changed = true; }
  if ((p.endlessBest || 0) > (progress.endlessBest || 0)) { progress.endlessBest = p.endlessBest; changed = true; }
  if (changed) origSaveProgress();
}
const origSaveProgress = saveProgress;
saveProgress = function () { origSaveProgress(); if (Net.ready) Net.send({ t: 'progress', progress: progressPayload() }); };

// 웹(https)에서는 오프라인 캐시 등록 (앱·로컬 서버 제외)
if ('serviceWorker' in navigator && location.protocol === 'https:' && !Net.inApp()) navigator.serviceWorker.register('sw.js').catch(() => {});

function playOffline() { Net.offline = true; startMenu(); }
function logout() {
  Net.send({ t: 'logout' });
  Net.token = null; Net.name = null; Net.ready = false; Net.saveSession(); window.NETHERION_UNLOCK_ALL = false;
  clearTimeout(Net.reconnectT);
  try { Net.ws && Net.ws.close(); } catch (e) {}
  authScreen('login', '로그아웃했습니다');
}

// 타이틀 메뉴에 들어가는 버튼 (index.html startMenu 가 호출)
function onlineMenuButtons() {
  if (Net.ready && Net.name) {
    queueMicrotask(() => { if (state === 'start') $('sub').textContent = '네더리온 · ' + Net.name + ' 님'; });
    const lo = btn('로그아웃', logout); lo.classList.add('back');
    return [btn('⚔ 온라인 대전 (1대1 · 3대3)', lobby), lo];
  }
  return [btn('로그인 / 가입 (온라인 대전)', () => authScreen('login'))];
}

// ───────── 로비 ─────────
function heroName(id) { const c = typeof CHAR_BY !== 'undefined' && CHAR_BY[id]; return c ? c.name : '미선택'; }
function lobby(msg) {
  if (pvp) return;   // 대전 중에는 로비 화면을 띄우지 않는다 (게임 루프가 멈춤)
  if (!Net.ready) return authScreen('login', '먼저 로그인하세요');
  const p = Net.party, inParty = p.members.length > 1, leader = !inParty || p.leader === Net.name;
  const members = inParty ? p.members.map(m => `<b>${esc(m.name)}</b>${m.name === p.leader ? ' (파티장)' : ''} · ${esc(heroName(m.heroId))}`).join('<br>') : '혼자 (친구를 초대하면 같은 팀이 됩니다)';
  const q = Net.queue ? `<br>🔎 <b>${Net.queue === '3v3' ? '3대3' : '1대1'}</b> 매칭 중…` : '';
  const nodes = [];
  nodes.push(btn('영웅 선택: ' + heroName(Net.heroId), pvpHeroSelect));
  if (Net.queue) nodes.push(btn('매칭 취소', () => Net.send({ t: 'cancelQueue' })));
  else {
    if (!inParty) nodes.push(btn('1대1 랜덤 매칭', () => queueMatch('1v1')));
    if (leader) nodes.push(btn(inParty ? '3대3 매칭 (파티로)' : '3대3 랜덤 매칭', () => queueMatch('3v3')));
    if (inParty && leader && p.members.length === 2) nodes.push(btn('친구 1대1 대결', () => Net.send({ t: 'partyStart', mode: 'duel' })));
  }
  if (inParty) { const b = btn('파티 나가기', () => Net.send({ t: 'leaveParty' })); b.classList.add('back'); nodes.push(b); }
  const back = btn('뒤로', () => { if (Net.queue) Net.send({ t: 'cancelQueue' }); startMenu(); }); back.classList.add('back'); nodes.push(back);
  menu('online', '온라인 대전', 'ONLINE · ' + Net.name,
    `<div class="netbox"><b>파티</b><br>${members}${q}</div>
     <div class="netform"><div><input class="netin" id="netInvite" placeholder="친구 이름" maxlength="10" autocapitalize="none" spellcheck="false"><button class="btn" id="netInviteBtn" type="button">초대</button></div>
     <div class="netmsg" id="netMsg"></div>
     <small style="color:#9aa6bb">친구 초대 → 파티 2명: 친구 1대1 대결 / 파티 2~3명: 같은 팀으로 3대3 매칭</small></div>`,
    nodes);
  if (msg) $('netMsg').textContent = msg;
  const inv = () => { const n = $('netInvite').value.normalize('NFC').trim(); if (!n) return; if (n === Net.name) { $('netMsg').textContent = '자기 자신은 초대할 수 없습니다'; return; } Net.send({ t: 'invite', name: n }); $('netInvite').value = ''; };
  $('netInviteBtn').onclick = inv;
  $('netInvite').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); inv(); } });
}
function queueMatch(mode) {
  if (Net.queue) return queueOverlay();
  if (!Net.heroId) return pvpHeroSelect(() => { lobby(); queueMatch(mode); });
  Net.send({ t: 'setHero', heroId: Net.heroId });
  Net.send({ t: 'queue', mode });
}
function pvpHeroSelect(after) {
  const order = []; for (let i = 0; i < 4; i++) for (const r of ROLES) { const c = CHARS.filter(c => c.role === r)[i]; if (c) order.push(c); }
  const nodes = order.map(C => {
    const b = card('hero', '', C.name, C.title, C.role, () => {
      Net.heroId = C.id; lsSet(PVP_HERO_KEY, C.id); Net.send({ t: 'setHero', heroId: C.id });
      if (typeof after === 'function') after(); else lobby();
    });
    b.dataset.id = C.id; b.querySelector('.ico').replaceWith(heroPic(C, 'pic')); if (C.id === Net.heroId) b.classList.add('last'); return b;
  });
  menu('select', '대전 영웅 선택', 'PVP HERO', '', nodes);
  $('choices').className = 'grid'; pickBack = lobby;
}
// 매칭 중 창: 대기열에 있는 동안 어느 화면에서든 떠 있고, 시간·모드·영웅과 취소 버튼을 보여준다
function queueOverlay() {
  const el = $('netQ'); if (!el) return;
  const show = !!(Net.queue && Net.ready && !pvp && state !== 'play');
  if (!show) { el.hidden = true; el.dataset.mode = ''; return; }
  if (el.hidden || el.dataset.mode !== Net.queue) {
    const three = Net.queue === '3v3', p = Net.party, inParty = p.members.length > 1;
    el.innerHTML = `<div class="qbox"><div class="qspin"></div><div class="qt">${three ? '3대3' : '1대1'} 매칭 중</div>
      <div class="qtime" id="netQT">0:00</div>
      <div class="qsub">영웅: <b>${esc(heroName(Net.heroId))}</b>${inParty ? ` · 파티 ${p.members.length}명` : ''}<br>
      ${three ? '6명이 모이면 시작합니다' : '상대를 찾고 있습니다'}<br><small>다른 플레이어도 같은 매칭을 눌러야 시작됩니다</small></div></div>`;
    const b = btn('매칭 취소', () => Net.send({ t: 'cancelQueue' })); b.classList.add('back');
    el.firstChild.appendChild(b);
    el.dataset.mode = Net.queue; el.hidden = false;
  }
  const t = Math.max(0, Math.floor((Date.now() - Net.queueSince) / 1000));
  const tt = $('netQT'); if (tt) tt.textContent = Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
}
setInterval(queueOverlay, 500);

function popup(html, buttons, ms) {
  const pop = $('netPop'); pop.innerHTML = html; pop.hidden = false;
  for (const [label, fn] of buttons || []) { const b = btn(label, () => { pop.hidden = true; fn && fn(); }); pop.appendChild(b); }
  clearTimeout(popup.t); if (ms) popup.t = setTimeout(() => { pop.hidden = true; }, ms);
}
function info(msg) { if (state === 'online' && $('netMsg')) { $('netMsg').textContent = msg; } else popup(esc(msg), null, 3500); }

// ───────── 서버 메시지 ─────────
function onNet(m) {
  switch (m.t) {
    case 'authOk':
      Net.name = m.name; Net.token = m.token; Net.ready = true; Net.saveSession();
      applyAccountProgress(m.progress, m.unlockAll);
      Net.send({ t: 'progress', progress: progressPayload() });
      if (m.unlockAll) toast('관리자 계정 · 모든 챕터가 열렸습니다');
      if (Net.heroId) Net.send({ t: 'setHero', heroId: Net.heroId });
      if (state === 'auth' || state === 'start') startMenu();
      else if (state === 'online') lobby('다시 연결되었습니다');
      return;
    case 'authErr':
      if (state === 'auth' && $('netMsg')) { $('netMsg').classList.remove('netok'); $('netMsg').textContent = m.msg; }
      else if (Net.token) { Net.token = null; Net.ready = false; Net.saveSession(); clearTimeout(Net.reconnectT); if (!pvp) authScreen('login', m.msg); }
      return;
    case 'kicked': Net.token = null; Net.ready = false; Net.saveSession(); clearTimeout(Net.reconnectT); if (pvp) pvpFinish({ winner: null, reason: 'kicked', stats: [] }); authScreen('login', m.msg); return;
    case 'loggedOut': return;
    case 'googleName': googleNameScreen(m.err || ''); return;
    case 'progress': applyAccountProgress(m.progress, m.unlockAll); return;
    case 'party': Net.party = { leader: m.leader, members: m.members || [] }; if (state === 'online') lobby(); return;
    case 'queue':
      Net.queue = m.mode || null; Net.queueSince = Date.now(); // 서버 시계와 어긋나지 않게 받은 시각 기준
      if (state === 'online' || (Net.queue && !pvp && (state === 'select' || state === 'start'))) lobby(m.msg || ''); else if (m.msg) info(m.msg);
      queueOverlay();
      return;
    case 'invited':
      popup(`<b>${esc(m.from)}</b> 님이 파티에 초대했습니다`, [['수락', () => { Net.send({ t: 'inviteReply', from: m.from, accept: true }); if (!pvp && state !== 'online') lobby(); }], ['거절', () => Net.send({ t: 'inviteReply', from: m.from, accept: false })]], 30000);
      return;
    case 'info': case 'error': info(m.msg); return;
    case 'matchStart': Net.queue = null; queueOverlay(); $('netPop').hidden = true; pvpStart(m); return;
    case 'state': if (pvp) pvpOnState(m); return;
    case 'fx': if (pvp) pvpOnFx(m); return;
    case 'hit': if (pvp) pvpOnHit(m); return;
    case 'cc': if (pvp) pvpOnCc(m); return;
    case 'dead': if (pvp) pvpOnDead(m); return;
    case 'matchEnd': if (pvp) pvpFinish(m); return;
  }
}

// ───────── PvP: 시작 ─────────
function pvpBuildHero(heroId) {
  pick = heroId;
  const C = CHAR_BY[heroId], tune = COMBAT_TUNE[C.id] || {}, hp0 = Math.round(C.hp * (tune.hp || 1));
  hero = { id: C.id, speed: C.speed * (tune.speed || 1), buffs: [], barrier: 0, barrierT: 0, invisT: 0, rootT: 0, jump: null, slide: null, k: { wpn: 0, smStack: 0 },
    x: WORLD.w / 2, y: WORLD.h / 2, hp: hp0, maxHp: hp0, qCd: 0, eCd: 0, rCd: 0, wCd: 0, shield: 0, rCast: 0, rAng: 0, iframes: 0, power: 0, eHaste: 0, rHaste: 0, lagHp: hp0,
    atk: 0, eT: 0, rT: 0, vel: 0, ph: 0, ang: 0, faceT: 0, faceAng: 0, r: C.radius };
  const hb = { M03: 30, R03: 30, T03: 25 }[C.id] || 0; if (hb) { hero.maxHp += hb; hero.hp += hb; }
  hero.lagHp = hero.hp;
  aug = {}; for (const k of Object.keys(augDefs())) aug[k] = 0;
  setHeroHud();
  endless = false; chapter = 1; round = 1; coins = 0; kills = 0; daily = null; spawnRng = null;
  hero.k.rerolls = 0; hero.k.combo = 0; runStats = newRunStats();
}
function makeProxy(p) {
  const C = CHAR_BY[p.heroId] || CHARS[0];
  return { type: 'pvp', pvp: { name: p.name }, name: p.name, id: C.id, team: p.team, x: 0, y: 0, r: C.radius, h: 50, hp: 1, max: 1, ang: 0, vel: 0, ph: 0,
    k: { visualSkill: 'Q', visualT: 0, visualMax: 0 }, kx: 0, ky: 0, flash: 0, wob: 0, atk: 0, dead: false, invis: false, coin: 0, color: '#ff6a6a', glow: '#ff6a6a', snaps: [], shots: [], z: 0 };
}
function spawnPoint(team, slot, n) {
  const x = WORLD.w * (team === 0 ? .22 : .78), y = WORLD.h * (n === 1 ? .5 : .3 + .2 * slot);
  return heroBound({ x, y }, true);
}
function pvpStart(m) {
  clearInput();
  const me = m.players.find(p => p.name === m.you);
  pvpBuildHero(me.heroId);
  // startRound() 의 초기화를 PvP 용으로 (라운드 목표·이벤트·스폰 없음)
  hellFields = []; bossLasers = []; hitCombo = 0; hitComboT = 0; killStreak = 0;
  initEncounter(); roundGoal.done = true; if (env) env.charge = false;
  remaining = Infinity; nextPick = PICK_AT; spawnIn = 1e9; freeze = 0; shake = 0; hurt = 0; moveTo = null;
  mobs = []; beams = []; parts = []; frags = []; decals = []; texts = []; echoes = []; rings = []; orbs = []; markers = [];
  spawnQueue = []; eliteTimes = [];
  shots = []; zones = []; later = []; clone = null; fires = []; roundEvent = null;
  bossPhase = false; bossDeadT = 0; $('bossbar').hidden = true;
  Object.assign(hero.k, { morgasRegenT: 0, stab: 0, fistCombo: 0, giantPunchUntil: 0, swag: 0, sm: 0, hook: null, giant: null, varkR: null, drainFx: [], drainPose: 0, emp: false, returnAnchor: null, wall: 0, sight: 0, rain: 0, rainT: 0, blades: 0, roll: 0, rollAngle: 0, slamT: 0, snipe: null, still: 0, eLock: 0, meleeHealUntil: 0, meleeHealUsed: 0, bombT: 0, batT: 4 });
  const sameTeam = m.players.filter(p => p.team === me.team);
  const sp = spawnPoint(me.team, me.slot, sameTeam.length);
  hero.x = sp.x; hero.y = sp.y; hero.ang = me.team === 0 ? 0 : Math.PI;
  const countdown = (m.countdownMs || 3000) / 1000;
  hero.rootT = countdown; hero.iframes = countdown;
  pvp = { id: m.id, mode: m.mode, me: m.you, team: me.team, players: m.players, proxies: new Map(), startAt: performance.now() + countdown * 1000,
    endAt: performance.now() + countdown * 1000 + (m.seconds || 180) * 1000, dead: false, sent: new WeakSet(), lastCount: -1, dealt: 0 };
  pvpAllies = [];
  for (const p of m.players) {
    if (p.name === m.you) continue;
    const px = makeProxy(p), s = spawnPoint(p.team, p.slot, m.players.filter(q => q.team === p.team).length);
    px.x = s.x; px.y = s.y; px.ang = p.team === 0 ? 0 : Math.PI;
    if (p.team === me.team) { px.color = px.glow = '#6ab8ff'; pvpAllies.push(px); }
    pvp.proxies.set(p.name, px);
    try { Baked3D.load(px.id); } catch (e) {}
  }
  pvpRebuildMobs();
  renderAugs(); resume();
  for (const id of ['objective', 'hint']) { const el = $(id); if (el) el.hidden = true; }
  pvp.sendTimer = setInterval(pvpSend, 1000 / SEND_HZ);
  toast((m.mode === '3v3' ? '3대3' : m.mode === 'duel' ? '친구 1대1' : '1대1') + ' 대전 · 준비');
}
function pvpRebuildMobs() {
  mobs = [...pvp.proxies.values()].filter(p => p.team !== pvp.team && !p.dead && !p.invis);
}

// ───────── PvP: 송신 ─────────
function pvpSend() {
  if (!pvp || !hero) return;
  const shotList = [];
  for (const s of shots) { if (shotList.length >= 12) break; if (s && Number.isFinite(s.x)) shotList.push({ x: s.x, y: s.y, c: s.color || '#ffe08a' }); }
  Net.send({ t: 'state', x: hero.x, y: hero.y, ang: hero.ang, vel: hero.vel || 0, hp: Math.max(0, hero.hp), maxHp: hero.maxHp,
    vt: hero.k.visualT || 0, vm: hero.k.visualMax || 0, vs: hero.k.visualSkill || 'Q', z: hero.jump ? 1 : 0, sh: (hero.shield > 0 || hero.barrier > 0) ? 1 : 0,
    cc: hero.cc ? hero.cc.kind : '', invis: hero.invisT > 0 && !pvp.dead ? 1 : 0, dead: pvp.dead ? 1 : 0, shots: shotList });
  // 내가 만든 원형·광선 이펙트를 상대 화면에도 보여 준다
  const fx = [];
  for (const r of rings) { if (fx.length >= 20) break; if (r.remote || pvp.sent.has(r)) continue; pvp.sent.add(r); if (r.r >= 40) fx.push({ k: 'r', x: r.x, y: r.y, r: r.r, t: r.max || r.t, c: r.color }); }
  for (const b of beams) { if (fx.length >= 20) break; if (b.remote || pvp.sent.has(b)) continue; pvp.sent.add(b); fx.push({ k: 'b', x: b.x, y: b.y, u: b.u, v: b.v, w: b.w || 8, t: b.max || b.t, c: b.color }); }
  if (fx.length) Net.send({ t: 'fx', list: fx });
}
// index.html damage() 에서 호출: 상대 플레이어에게 피해
function pvpDamage(m, dmg, color, fromX, fromY, opt) {
  if (!pvp || pvp.dead || performance.now() < pvp.startAt || m.dead) return null;
  let d = dmg * (HERO_TUNE[hero.id] || 1) * PVP_DMG * (PVP_TUNE[hero.id] || 1), crit = false;
  if (Math.random() < .1) { d *= 1.5; crit = true; }
  d = Math.round(d * 10) / 10;
  if (!(d > 0)) return null;
  Net.send({ t: 'hit', to: m.pvp.name, dmg: d, fx: fromX, fy: fromY });
  pvp.dealt += d;
  m.flash = .15;
  const heavy = d >= 14;
  if (parts.length < 260) spark(m.x, m.y, m.h * .55, color, heavy ? 6 : 3, heavy ? 200 : 150);
  if (rings.length < 40) rings.push({ x: m.x, y: m.y, r: m.r * (heavy ? 2.5 : 1.5) + 12, t: .16, max: .16, color, remote: true });
  texts.push({ x: m.x + rand(-6, 6), y: m.y, z: m.h * ART + 4, v: d, t: .6, max: .6, color: crit ? '#ff6a3d' : d >= 14 ? '#ffd36b' : color, big: crit || d >= 14 });
  try { SkillAudio.hit(hero.id, hero.k.visualSkill); } catch (e) {}
  recordDealt(d);
  return { hp: d, shield: 0 };
}
// index.html status() 에서 호출: 군중 제어를 상대에게 전달
function pvpStatus(m, o, fx, fy) {
  if (!pvp || pvp.dead || performance.now() < pvp.startAt) return;
  // 장판처럼 매 프레임 거는 효과는 종류별로 0.3초에 한 번만 보낸다
  const now = clock, last = m.ccSent || (m.ccSent = {});   // 게임 시간 기준
  const ok = k => { if (now - (last[k] ?? -9) < .3) return false; last[k] = now; return true; };
  const out = { t: 'cc', to: m.pvp.name, fx, fy }; let any = false;
  if (o.stun && ok('stun')) { out.stun = Math.min(1, o.stun); any = true; }
  if (o.air && ok('air')) { out.air = Math.min(1, o.air); any = true; }
  if (o.slow && ok('slow')) { out.slow = [o.slow[0], o.slow[1]]; any = true; }
  if (o.knock && ok('knock')) { out.knock = o.knock; any = true; }
  if (any) Net.send(out);
}

// ───────── PvP: 수신 ─────────
function pvpOnState(m) {
  const p = pvp.proxies.get(m.name); if (!p) return;
  const now = performance.now();
  p.snaps.push({ t: now, x: m.x, y: m.y, ang: m.ang });
  if (p.snaps.length > 12) p.snaps.shift();
  p.hp = m.hp; p.max = Math.max(1, m.maxHp); p.vel = m.vel;
  p.k.visualT = m.vt; p.k.visualMax = m.vm; p.k.visualSkill = m.vs || 'Q';
  p.shieldOn = !!m.sh; p.ccKind = m.cc || ''; p.jumping = !!m.z;
  p.shots = Array.isArray(m.shots) ? m.shots : [];
  const invis = !!m.invis;
  if (m.dead && !p.dead) { p.dead = true; }
  if (invis !== p.invis) { p.invis = invis; }
  if (!p.seen) { p.seen = true; p.x = m.x; p.y = m.y; }
}
function pvpOnFx(m) {
  for (const f of m.list || []) {
    if (f.k === 'b') { if (beams.length < 60) beams.push({ x: f.x, y: f.y, u: f.u, v: f.v, z1: 20, z2: 20, w: f.w, color: f.c || '#ffffff', t: f.t || .3, max: f.t || .3, remote: true }); }
    else if (rings.length < 60) rings.push({ x: f.x, y: f.y, r: f.r, t: f.t || .3, max: f.t || .3, color: f.c || '#ffffff', remote: true });
  }
}
function pvpOnHit(m) {
  if (pvp.dead || !hero || hero.hp <= 0) return;
  if (hero.jump || (hero.id === 'N03' && hero.k.phaseT > 0)) { texts.push({ x: hero.x, y: hero.y, z: 64, v: '회피', t: .6, max: .6, color: '#cfe9ff' }); return; }
  const src = pvp.proxies.get(m.from) || { type: 'pvp', x: m.fx, y: m.fy };
  const prevIf = hero.iframes;
  hitHero(m.dmg, { type: 'pvp', x: src.x, y: src.y, dead: false });
  hero.iframes = prevIf;                       // PvP 피격은 무적 시간을 주지 않는다 (연타·집중 공격 유지)
  if (hero.hp <= 0) { hero.hp = 0; pvpLocalDeath(m.from); }
}
function pvpOnCc(m) {
  if (pvp.dead || !hero || hero.hp <= 0 || hero.jump) return;
  const src = pvp.proxies.get(m.from) || null;
  if (m.stun) cc('stun', m.stun, src);
  else if (m.air) cc('air', m.air, src);
  else if (m.slow) cc('slow', m.slow[1], src);
  if (m.knock && !((hero.k.ccImmuneT || 0) > 0)) {
    const a = Math.atan2(hero.y - m.fy, hero.x - m.fx), d = Math.min(140, m.knock * .3);
    const to = heroBound({ x: hero.x + Math.cos(a) * d, y: hero.y + Math.sin(a) * d });
    const safe = phaseWallResolve(to, { x: hero.x, y: hero.y }, hero.r); hero.x = safe.x; hero.y = safe.y;
  }
}
function pvpOnDead(m) {
  const p = pvp.proxies.get(m.name); if (!p) return;
  p.dead = true; p.hp = 0;
  toast(m.name + (m.left ? ' 님이 나갔습니다' : ' 쓰러짐'));   // toast 는 textContent 라 안전
}
function pvpLocalDeath(by) {
  if (!pvp || pvp.dead) return;
  pvp.dead = true;
  Net.send({ t: 'dead', by: by || '' });
  hero.rootT = 1e9; hero.invisT = 1e9; hero.iframes = 1e9; moveTo = null;
  toast('쓰러졌습니다 · 관전 중');
}

// ───────── PvP: 매 프레임 (index.html update 에서 호출) ─────────
function pvpTick(dt) {
  const now = performance.now(), rt = now - INTERP_MS;
  const left = (pvp.startAt - now) / 1000;
  // 제르칸(M01)은 게임 본체에서 영웅 공용 타이머(kitTick)를 거치지 않아 rootT 가 줄지 않는다 → 여기서 직접 줄인다.
  // 그대로 두면 시작 카운트다운 잠금이 안 풀려 Q 가 영영 막힌다. 제르칸은 rootT 로 이동이 막히지 않으므로 카운트다운·사망 중엔 직접 세운다.
  if (isZer()) {
    if (pvp.dead || left > 0) { moveTo = null; if (pvp.holdX == null) { pvp.holdX = hero.x; pvp.holdY = hero.y; } hero.x = pvp.holdX; hero.y = pvp.holdY; }
    else pvp.holdX = null;
    if (!pvp.dead) hero.rootT = Math.max(0, hero.rootT - dt);
  }
  const c = Math.ceil(left);
  if (c !== pvp.lastCount) { pvp.lastCount = c; if (c > 0) toast(String(c)); else if (c === 0) toast('전투 시작!'); }
  for (const p of pvp.proxies.values()) {
    const s = p.snaps;
    if (s.length) {
      let a = s[0], b = s[s.length - 1];
      for (let i = s.length - 1; i > 0; i--) if (s[i - 1].t <= rt) { a = s[i - 1]; b = s[i]; break; }
      const f = b.t > a.t ? clamp((rt - a.t) / (b.t - a.t), 0, 1) : 1;
      const nx = a.x + (b.x - a.x) * f, ny = a.y + (b.y - a.y) * f;
      p.vel = Math.hypot(nx - p.x, ny - p.y) / Math.max(dt, 1e-3);
      p.x = nx; p.y = ny;
      p.ang = a.ang + Math.atan2(Math.sin(b.ang - a.ang), Math.cos(b.ang - a.ang)) * f;
    }
    p.ph = (p.ph || 0) + dt * Math.min(12, p.vel / 22);
    p.flash = Math.max(0, (p.flash || 0) - dt);
    if (p.k.visualT > 0) p.k.visualT = Math.max(0, p.k.visualT - dt);
    p.kx = p.ky = 0;
    if (p.team !== pvp.team && !p.dead) mobStatus(p, dt);   // 둔화·점화·표식 등 지속시간 감소, 점화 피해
  }
  pvpRebuildMobs();
  if (hero.hp <= 0 && !pvp.dead) pvpLocalDeath();
}

// ───────── PvP: 그리기 ─────────
RENDER.pvp = (u, p, o = {}) => RENDER.hero(u, p, { alpha: o.alpha ?? 1 });
function pvpDrawTags() {
  for (const p of pvp.proxies.values()) {
    for (const s of p.shots || []) { const q = toScreen(s.x, s.y, 30); glow(q.x, q.y, 9 * q.s, s.c || '#ffe08a', .85); }
    if (p.dead || (p.invis && p.team !== pvp.team)) continue;
    const q = toScreen(p.x, p.y), ally = p.team === pvp.team, ww = 56, yy = q.y + 10;
    ctx.save(); ctx.font = 'bold 12px system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.lineJoin = 'round'; ctx.lineWidth = 3; ctx.strokeStyle = '#070910';
    const label = p.name + (p.invis ? ' (은신)' : '');
    ctx.strokeText(label, q.x, yy + 10); ctx.fillStyle = ally ? '#9fd3ff' : '#ffb0a8'; ctx.fillText(label, q.x, yy + 10);
    ctx.fillStyle = '#11141b'; ctx.fillRect(q.x - ww / 2 - 1, yy + 13, ww + 2, 6);
    ctx.fillStyle = ally ? '#4da3ff' : '#ff4d4d'; ctx.fillRect(q.x - ww / 2, yy + 14, ww * clamp(p.hp / p.max, 0, 1), 4);
    if (p.shieldOn) { ctx.strokeStyle = '#ffe08a'; ctx.lineWidth = 1; ctx.strokeRect(q.x - ww / 2 - 1, yy + 13, ww + 2, 6); }
    ctx.restore();
  }
}
function pvpHud() {
  const now = performance.now(), alive = [0, 0];
  if (!pvp.dead) alive[pvp.team]++;
  for (const p of pvp.proxies.values()) if (!p.dead) alive[p.team]++;
  $('roundText').textContent = pvp.mode === '3v3' ? '3대3' : '1대1';
  $('timeText').textContent = Math.max(0, Math.ceil((now < pvp.startAt ? pvp.endAt - pvp.startAt : pvp.endAt - now) / 1000));
  $('killText').textContent = alive[pvp.team] + ' : ' + alive[1 - pvp.team];
  $('coinText').textContent = Math.round(pvp.dealt);
  setTopLabels(['모드', '남은 시간', '생존', '준 피해']);
  for (const id of ['objective', 'hint']) { const el = $(id); if (el) el.hidden = true; }
}

const TOP_LABELS = [...document.querySelectorAll('#top small')].map(e => e.textContent);
function setTopLabels(list) { document.querySelectorAll('#top small').forEach((e, i) => { if (list[i] != null && e.textContent !== list[i]) e.textContent = list[i]; }); }
// ───────── PvP: 나가기 / 종료 ─────────
function pvpEscape() {
  const pe = $('pvpEsc');
  if (!pe.hidden) { pe.hidden = true; return; }
  pe.innerHTML = '<div><b>대전 중</b><br><small>대전은 멈추지 않습니다</small><br></div>';
  const box = pe.firstChild;
  box.appendChild(btn('계속하기', () => { pe.hidden = true; }));
  const q = btn('기권하고 나가기', () => { pe.hidden = true; Net.send({ t: 'leaveMatch' }); pvpFinish({ winner: 1 - pvp.team, reason: 'forfeit', stats: [] }); }); q.classList.add('back'); box.appendChild(q);
  pe.hidden = false;
}
function pvpFinish(m) {
  if (!pvp) return;
  const my = pvp.team, mode = pvp.mode;
  clearInterval(pvp.sendTimer);
  $('pvpEsc').hidden = true;
  pvp = null; pvpAllies = []; mobs = []; shots = [];
  setTopLabels(TOP_LABELS);
  hero.rootT = 0; hero.invisT = 0; hero.iframes = 0;
  const title = m.winner == null ? '대전 종료' : m.winner === -1 ? '무승부' : m.winner === my ? '승리' : '패배';
  const reason = { ko: '상대 팀 전멸', timeout: '시간 종료 (남은 체력 비교)', forfeit: '기권', disconnect: '서버 연결이 끊겼습니다', kicked: '다른 곳에서 로그인' }[m.reason] || '';
  const rows = (m.stats || []).slice().sort((a, b) => a.team - b.team || b.dealt - a.dealt).map(s =>
    `<tr><td>${s.team === my ? '🔵' : '🔴'} ${esc(s.name)}</td><td>${esc(heroName(s.heroId))}</td><td style="text-align:right">${s.dealt}</td><td>${s.dead ? '쓰러짐' : '생존'}</td></tr>`).join('');
  const table = rows ? `<div class="result"><table class="dmg"><tr><th>플레이어</th><th>영웅</th><th>준 피해</th><th></th></tr>${rows}</table></div>` : '';
  menu('pvpEnd', title, (mode === '3v3' ? '3대3' : '1대1') + ' · ' + (title === '승리' ? 'VICTORY' : title === '패배' ? 'DEFEAT' : 'MATCH OVER'), esc(reason) + table,
    [btn('로비로', () => Net.ready ? lobby() : authScreen('login')), btn('타이틀로', startMenu)]);
}

// ───────── 시작 ─────────
(function boot() {
  let sess = null; try { sess = JSON.parse(lsGet(SESSION_KEY) || 'null'); } catch (e) {}
  if (sess && sess.token && Net.baseUrl()) {
    Net.token = sess.token; Net.name = sess.name;
    menu('auth', 'NETHERION', '네더리온', '<div class="netmsg netok" id="netMsg">자동 로그인 중…</div>', [btn('서버 없이 혼자하기', playOffline)]);
    Net.connect(e => { if (e) { if (state === 'auth') authScreen('login', e.message + ' · 혼자 하기를 누르거나 다시 시도하세요'); return; } Net.send({ t: 'resume', token: Net.token }); });
  } else authScreen('login');
})();
