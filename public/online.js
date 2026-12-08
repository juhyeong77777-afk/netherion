'use strict';
// Netherion 온라인: 로그인/가입, 로비(파티·초대·매칭), 1대1/3대3 영웅 PvP 동기화.
// 게임 스크립트(index.html)의 전역(hero, mobs, state, menu, btn ...)을 그대로 사용한다.

// ───────── 공통 ─────────
const NAME_RE = /^[a-z0-9가-힣ㄱ-ㅎㅏ-ㅣ!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]{2,10}$/u; // lib/names.js 와 동일
const PVP_DMG = 0.55;          // 영웅 스킬은 몹 기준이라 플레이어 상대로는 줄인다
// 영웅별 대전 피해 배율: 20명 전 조합(190경기) 시뮬레이션으로 승률 40~60% 를 목표로 맞춘 값 (docs/BALANCE.md, tools/balance-model.js)
// 1대1(랜덤·친구 대결): 1대1 시뮬레이션 값. 제나는 헤드샷 확률 30%→50% 상향분만큼 낮춤
const PVP_TUNE_1V1 = { M01: 1.8, M02: 1.55, M03: 1.1, F01: 0.85, F02: 0.4, F03: 1.15, A01: 0.9, A02: 1.45, A03: 0.75, T01: 1.8, T02: 0.75, T03: 0.95, R01: 0.8, R02: 0.9, R03: 1.55, N01: 1.05, N02: 1.55, N03: 1.8, N04: 1.8, N05: 0.9 };
// 3대3: 여러 명이 한데 붙으니 광역·군중제어·회복 영웅은 낮추고, 한 명만 노리는 암살자·단일 딜러는 올림 (1대1 값 × 팀전 보정, 0.4~1.8)
const PVP_TEAM_K = { M01: 1.05, M02: 0.9, M03: 0.85, F01: 1.0, F02: 0.95, F03: 0.85, A01: 1.15, A02: 1.1, A03: 1.15, T01: 0.85, T02: 0.95, T03: 1.0, R01: 0.9, R02: 1.05, R03: 1.0, N01: 0.85, N02: 1.0, N03: 0.95, N04: 0.9, N05: 0.8 };
const PVP_TUNE_3V3 = Object.fromEntries(Object.entries(PVP_TUNE_1V1).map(([id, v]) => [id, Math.min(1.8, Math.max(0.4, Math.round(v * (PVP_TEAM_K[id] || 1) * 20) / 20))]));
const pvpTune = id => ((pvp && pvp.mode === '3v3') ? PVP_TUNE_3V3 : PVP_TUNE_1V1)[id] || 1;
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
      if (pvp && !pvp.ai) pvpFinish({ winner: null, reason: 'disconnect', stats: [] });   // AI 대결은 서버와 무관
      this.queue = null; queueOverlay();
      if (wasReady && this.token) { toast('서버 연결이 끊겼습니다 · 다시 연결 중'); this.scheduleReconnect(); }
    };
    ws.onerror = () => {};
  },
  scheduleReconnect() {
    clearTimeout(this.reconnectT);
    this.reconnectT = setTimeout(() => this.connect(err => { if (err) return this.scheduleReconnect(); this.send({ t: 'resume', token: this.token }); }), 2500);
  },
  send(m) { if (typeof pvp !== 'undefined' && pvp && pvp.ai && AI_MSG.has(m.t)) return aiNet(m); if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); },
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
  if (!$('netServer')) return !!lsGet(SERVER_KEY);
  const u = $('netServer').value.trim();
  if (!/^https?:\/\/[^\s/]+/i.test(u)) { $('netMsg').classList.remove('netok'); $('netMsg').textContent = '서버 주소를 http:// 또는 https:// 로 입력하세요'; return false; }
  if (u.replace(/\/+$/, '') !== (lsGet(SERVER_KEY) || '') && Net.ws) { try { Net.ws.close(); } catch (e) {} }
  lsSet(SERVER_KEY, u.replace(/\/+$/, ''));
  return true;
}

// ───────── 구글 로그인 ─────────
// 웹: 구글 공식 버튼(GIS). 안드로이드 앱: 네이티브 플러그인(@capgo/capacitor-social-login).
let googleIdCache = null, googleInited = '';
async function googleClientId() {
  if (CFG.googleClientId) return CFG.googleClientId;
  if (googleIdCache) return googleIdCache;
  const b = Net.baseUrl(); if (!b) return '';
  try { const r = await fetch(b + '/config.json', { cache: 'no-store' }); googleIdCache = (await r.json()).googleClientId || ''; } catch (e) { return ''; }
  return googleIdCache;
}
const scriptLoads = {};
function loadScript(src) {
  if (scriptLoads[src]) return scriptLoads[src];
  return scriptLoads[src] = new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.async = true; s.onload = res; s.onerror = e => { delete scriptLoads[src]; s.remove(); rej(e); }; document.head.appendChild(s); });
}
// 서버가 발급하는 일회용 확인값. 구글 토큰에 실려 서버로 돌아가고, 서버는 한 번 쓰면 버린다.
// 옛 서버라 발급 주소가 없으면 빈 값으로 진행한다(옛 서버는 검사하지 않음).
async function googleNonce() {
  const b = Net.baseUrl(); if (!b) return '';
  let r;
  try { r = await fetch(b + '/google-nonce', { cache: 'no-store' }); } catch (e) { throw new Error('서버에 연결할 수 없습니다'); }
  if (r.status === 404) return '';
  let j = null; try { j = await r.json(); } catch (e) {}
  if (!r.ok || !j || !j.nonce) throw new Error('잠시 뒤에 다시 시도하세요');
  return j.nonce;
}
function googleMsg(t, ok) { const el = $('netMsg'); if (!el) return; el.classList.toggle('netok', !!ok); el.textContent = t; }
function sendGoogleToken(idToken) {
  if (!idToken) return googleMsg('구글 로그인 정보를 받지 못했습니다');
  googleMsg('서버에 연결 중…', true);
  Net.connect(e => { if (e) return googleMsg(e.message); Net.send({ t: 'google', idToken }); });
}
// 구글 페이지로 넘어갔다가 돌아오는 방식 (팝업·내장 계정 창이 막혀도 된다)
// 구글 클라우드 콘솔의 '승인된 리디렉션 URI'에 이 게임 주소(예: http://localhost:8080/)가 등록돼 있어야 한다
const GOOGLE_RD_KEY = 'netherion_google_rd';
function googleRedirectUri() { return location.origin + location.pathname.replace(/[^/]*$/, ''); }   // 예: http://localhost:8080/
async function googleRedirectLogin() {
  if (!applyServerField()) return;
  const id = await googleClientId();
  if (!id) return googleMsg('서버에 구글 로그인이 설정되지 않았습니다');
  const rnd = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  let nonce;
  try { nonce = await googleNonce() || rnd(); } catch (e) { return googleMsg('구글 로그인 준비 실패: ' + (e.message || '잠시 뒤에 다시 시도하세요')); }
  const st = rnd();
  try { sessionStorage.setItem(GOOGLE_RD_KEY, JSON.stringify({ st, t: Date.now() })); } catch (e) { return googleMsg('이 브라우저 설정에서는 구글 페이지 로그인을 쓸 수 없습니다 (저장소 차단)'); }
  const q = new URLSearchParams({ client_id: id, response_type: 'id_token', scope: 'openid email profile', redirect_uri: googleRedirectUri(), state: st, nonce, prompt: 'select_account' });
  googleMsg('구글 로그인 페이지로 이동 중…', true);
  location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + q.toString();
}
// 구글에서 돌아왔으면 주소 뒤(#)의 로그인 정보를 꺼내고 주소에서 지운다
function googleRedirectResult() {
  if (!/[#&](id_token|error)=/.test(location.hash)) return null;
  const h = new URLSearchParams(location.hash.slice(1));
  try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { location.hash = ''; }
  let saved = null; try { saved = JSON.parse(sessionStorage.getItem(GOOGLE_RD_KEY) || 'null'); sessionStorage.removeItem(GOOGLE_RD_KEY); } catch (e) {}
  if (h.get('error')) return { err: h.get('error') === 'access_denied' ? '구글 로그인을 취소했습니다' : '구글 로그인 실패: ' + h.get('error') };
  if (!saved || saved.st !== h.get('state') || Date.now() - saved.t > 10 * 60 * 1000) return { err: '구글 로그인을 다시 시도하세요' };
  return { token: h.get('id_token') };
}
let googleMountGen = 0;
async function mountGoogleButton(signup) {
  const gen = ++googleMountGen;
  const box = $('netGoogle'); if (!box) return;
  const stale = () => gen !== googleMountGen || !box.isConnected || state !== 'auth';
  if (Net.needsServerUrl() && !lsGet(SERVER_KEY)) { box.innerHTML = ''; return; }   // 서버 주소를 먼저 알아야 한다
  const id = await googleClientId();
  if (!id || stale()) return;
  if (Net.inApp()) {
    box.innerHTML = '';
    const b = btn('G  구글로 ' + (signup ? '가입하기' : '로그인'), appGoogleLogin); b.style.background = '#fff'; b.style.color = '#222';
    box.appendChild(b);
    return;
  }
  try { await loadScript('https://accounts.google.com/gsi/client'); } catch (e) { return; }
  if (!window.google || !google.accounts || stale()) return;
  // 일회용 확인값은 한 번 쓰면 끝이라 버튼을 그릴 때마다 새로 받아 다시 초기화한다
  let nonce = '';
  try { nonce = await googleNonce(); } catch (e) {
    if (stale()) return;
    googleMsg('구글 로그인 준비 실패: ' + e.message);
    box.innerHTML = ''; box.appendChild(btn('구글 로그인 다시 준비', () => mountGoogleButton(signup)));
    return;
  }
  if (stale()) return;
  // 팝업이 막히는 브라우저가 많아서, 크롬·엣지의 내장 구글 계정 선택 창(FedCM)을 먼저 쓰고 안 되면 팝업으로 넘어간다
  google.accounts.id.initialize({ client_id: id, nonce: nonce || undefined, callback: r => {
      if (!applyServerField()) return;
      sendGoogleToken(r && r.credential);
      if ($('netGoogle') && state === 'auth') mountGoogleButton(signup);   // 실패해서 다시 누를 때를 위해 새 확인값으로 다시 준비
    }, ux_mode: 'popup', auto_select: false, cancel_on_tap_outside: true,
    use_fedcm_for_button: true, use_fedcm_for_prompt: true, itp_support: true });
  googleInited = id;
  box.innerHTML = '';
  google.accounts.id.renderButton(box, { theme: 'filled_black', size: 'large', shape: 'pill', text: signup ? 'signup_with' : 'signin_with', locale: 'ko', click_listener: () => googleMsg('구글 계정 선택 창을 여는 중… 안 뜨면 아래 「구글 페이지에서 로그인」을 누르세요', true) });
  // 구글 버튼은 나중에 상자 안을 다시 그리므로, 대체 버튼은 상자 바로 아래에 따로 둔다
  const old = $('netGoogleAlt'); if (old) old.remove();
  if (!/^https?:$/.test(location.protocol)) return;   // file:// 등에서는 구글이 돌아올 주소가 없다
  const alt = btn('G  구글 페이지에서 로그인 (창이 안 뜰 때)', googleRedirectLogin); alt.id = 'netGoogleAlt';
  Object.assign(alt.style, { background: '#fff', color: '#222', fontSize: '.82em', margin: '.3em auto', display: 'block' });
  box.parentNode.insertBefore(alt, box.nextSibling);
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
    const nonce = await googleNonce();
    const r = await SL('login', { provider: 'google', options: nonce ? { nonce } : {} });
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
    return [btn('⚔ 온라인 대전 (1대1 · 3대3)', lobby), btn('🤖 AI와 1대1 대결', aiSetup), lo];
  }
  return [btn('🤖 AI와 1대1 대결', aiSetup), btn('로그인 / 가입 (온라인 대전)', () => authScreen('login'))];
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
    case 'matchStart': Net.queue = null; queueOverlay(); $('netPop').hidden = true;
      if (pvp && pvp.ai) { pvp.ai.ended = true; pvpFinish({ winner: null, reason: '', stats: [] }); }   // 온라인 대전이 잡히면 AI 대결은 접는다
      pvpStart(m); return;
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
  let d = dmg * (HERO_TUNE[hero.id] || 1) * PVP_DMG * pvpTune(hero.id), crit = false;
  if (Math.random() < .1) { d *= 1.5; crit = true; }
  d = Math.round(d * 10) / 10;
  if (!(d > 0)) return null;
  if (pvp.ai) pvp.ai.absorbed = 0;
  Net.send({ t: 'hit', to: m.pvp.name, dmg: d, fx: fromX, fy: fromY });
  if (!pvp) return null;
  pvp.dealt += Math.max(0, d - (pvp.ai ? pvp.ai.absorbed || 0 : 0));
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
  if (pvp.ai) { aiTick(dt); if (!pvp || pvp.ai.ended) return; }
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
  if (pvp.ai) aiDraw();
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
  const my = pvp.team, mode = pvp.mode, ai = !!pvp.ai;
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
  if (ai) return menu('pvpEnd', title, 'AI 1대1 · ' + (title === '승리' ? 'VICTORY' : title === '패배' ? 'DEFEAT' : 'MATCH OVER'), esc(reason) + table,
    [btn('다시 대결', aiStart), btn('영웅·난이도 바꾸기', aiSetup), btn('타이틀로', startMenu)]);
  menu('pvpEnd', title, (mode === '3v3' ? '3대3' : '1대1') + ' · ' + (title === '승리' ? 'VICTORY' : title === '패배' ? 'DEFEAT' : 'MATCH OVER'), esc(reason) + table,
    [btn('로비로', () => Net.ready ? lobby() : authScreen('login')), btn('타이틀로', startMenu)]);
}

// ───────── AI 1대1 (서버 없이 컴퓨터와 대결) ─────────
// 온라인 1대1 과 같은 화면·규칙을 쓰고, 서버로 가던 메시지(hit·cc·dead)를 aiNet 이 받아 직접 처리한다.
const AI_LV = {
  easy: { label: '쉬움', dmg: .45, aim: .25, dodge: .15, think: .55 },
  normal: { label: '보통', dmg: .7, aim: .6, dodge: .4, think: .35 },
  hard: { label: '어려움', dmg: .95, aim: .9, dodge: .75, think: .18 },
};
const AI_ROLE = {   // 역할별 사거리·피해 배율·색
  '마법사': { range: 300, ranged: true, mul: 1.1, col: '#b98cff' },
  '원거리 딜러': { range: 320, ranged: true, mul: 1.05, col: '#ffd36b' },
  '암살자': { range: 55, ranged: false, mul: 1.15, col: '#ff6ad5' },
  '전사': { range: 60, ranged: false, mul: 1.0, col: '#ff8a4a' },
  '탱커': { range: 62, ranged: false, mul: .8, col: '#7fd0ff' },
};
const AI_KEY = 'netherion_ai_cfg';
const AI_MSG = new Set(['hit', 'cc', 'dead', 'state', 'fx', 'leaveMatch']);   // AI 대결 중 서버 대신 aiNet 이 받는 메시지
// 영웅별 AI 스킬 (Q 기본 공격 · W · E · R). 값은 행동 하나 또는 행동 배열. 피해는 난이도·역할 배율을 곱해 들어간다
// a: bolt(투사체) beam(경고 후 광선) cone(부채꼴) circle(경고 후 원형, self=자기 주변) dash(돌진) leap(도약) pull(끌기)
//    shield(보호막) heal(회복) haste(가속) blink(회피 순간이동) invis(은신) phase(무적)   rep·gap: 반복
const AI_KIT = {
  M01: { Q: { a: 'beam', len: 430, w: 12, dmg: 6, warn: .2 }, W: { a: 'shield', v: 18, t: 3 }, E: { a: 'blink', d: 190 }, R: { a: 'beam', len: 1400, w: 26, dmg: 26, warn: .95 } },
  M02: { Q: { a: 'bolt', sp: 850, r: 13, dmg: 7 }, W: { a: 'haste', t: 3, mul: 1.45 }, E: { a: 'heal', v: 18 }, R: { a: 'circle', r: 95, dmg: 22, warn: .8, stun: .5, bolt: true } },
  M03: { Q: { a: 'bolt', n: 2, spread: .18, dmg: 4 }, W: { a: 'circle', r: 85, dmg: 6, warn: .5, slow: 1.5, c: '#9fe4ff' }, E: { a: 'circle', r: 75, dmg: 10, warn: .55, c: '#ff8a4a' }, R: [{ a: 'circle', r: 110, dmg: 14, warn: .9, slow: 1.5, c: '#9fe4ff' }, { a: 'circle', r: 110, dmg: 14, warn: 1.3, stun: .5, c: '#ff7a3a' }] },
  F01: { Q: { a: 'cone', r: 105, dmg: 5, rep: 2, gap: .22 }, W: { a: 'shield', v: 20, t: 3 }, E: { a: 'dash', d: 230, w: 30, dmg: 10, stun: .3 }, R: { a: 'circle', self: true, r: 150, dmg: 22, warn: .7 } },
  F02: { Q: { a: 'cone', r: 90, dmg: 6 }, W: { a: 'shield', v: 18, t: 3 }, E: { a: 'pull', len: 360, dmg: 6 }, R: { a: 'leap', d: 300, r: 100, dmg: 20, stun: .6 } },
  F03: { Q: { a: 'cone', r: 110, dmg: 9, stun: .25 }, W: { a: 'haste', t: 3, mul: 1.3 }, E: { a: 'shield', v: 24, t: 3 }, R: { a: 'heal', v: 35 } },
  A01: { Q: { a: 'beam', len: 170, w: 18, dmg: 8, warn: .18 }, W: { a: 'circle', self: true, r: 120, dmg: 10, warn: .3 }, E: { a: 'blink', d: 200 }, R: { a: 'beam', len: 700, w: 22, dmg: 22, warn: .7 } },
  A02: { Q: { a: 'bolt', n: 3, spread: .2, dmg: 3.5 }, W: { a: 'leap', d: 260, r: 70, dmg: 8 }, E: { a: 'invis', t: 2 }, R: { a: 'bolt', r: 28, sp: 520, dmg: 24, len: 800 } },
  A03: { Q: { a: 'bolt', n: 3, spread: .25, dmg: 3.5 }, W: { a: 'invis', t: 2.5 }, E: { a: 'pull', len: 380, dmg: 5 }, R: { a: 'circle', self: true, r: 160, dmg: 7, warn: .25, rep: 4, gap: .3 } },
  T01: { Q: { a: 'bolt', r: 22, sp: 520, dmg: 9 }, W: { a: 'shield', v: 30, t: 3 }, E: { a: 'leap', d: 200, r: 90, dmg: 10, stun: .5 }, R: { a: 'dash', d: 360, w: 40, dmg: 20, stun: .6 } },
  T02: { Q: { a: 'cone', r: 95, dmg: 7 }, W: { a: 'cone', r: 115, dmg: 9, knock: 300 }, E: { a: 'haste', t: 2.5, mul: 1.6 }, R: { a: 'circle', self: true, r: 140, dmg: 18, warn: .6, slow: 1.5 } },
  T03: { Q: { a: 'cone', r: 100, dmg: 7, heal: 3 }, W: { a: 'circle', self: true, r: 130, dmg: 12, warn: .4 }, E: { a: 'pull', len: 340, dmg: 6 }, R: { a: 'circle', self: true, r: 170, dmg: 6, warn: .5, rep: 4, gap: .45, heal: 3 } },
  R01: { Q: { a: 'bolt', sp: 820, dmg: 5 }, W: { a: 'haste', t: 2.5, mul: 1.3 }, E: { a: 'blink', d: 200 }, R: { a: 'bolt', sp: 900, dmg: 5, rep: 5, gap: .14 } },
  R02: { Q: { a: 'bolt', sp: 1000, r: 9, dmg: 7 }, W: { a: 'circle', r: 80, dmg: 11, warn: .7 }, E: { a: 'haste', t: 2, mul: 1.5 }, R: { a: 'beam', len: 1400, w: 18, dmg: 26, warn: 1 } },
  R03: { Q: { a: 'bolt', dmg: 5 }, W: { a: 'blink', d: 220 }, E: { a: 'shield', v: 15, t: 3 }, R: { a: 'bolt', n: 5, spread: .35, dmg: 6 } },
  N01: { Q: { a: 'beam', len: 450, w: 12, dmg: 6, warn: .2 }, W: { a: 'haste', t: 3, mul: 1.5 }, E: { a: 'heal', v: 22 }, R: { a: 'circle', r: 160, dmg: 12, warn: .9, stun: 1 } },
  N02: { Q: { a: 'bolt', r: 16, sp: 700, dmg: 6 }, W: { a: 'circle', self: true, r: 110, dmg: 9, warn: .25, knock: 260 }, E: { a: 'leap', d: 240, r: 60, dmg: 6 }, R: { a: 'dash', d: 300, w: 34, dmg: 9, rep: 3, gap: .35, stun: .3 } },
  N03: { Q: { a: 'cone', r: 120, dmg: 8 }, W: { a: 'circle', self: true, r: 125, dmg: 10, warn: .3 }, E: { a: 'phase', t: 1.5 }, R: { a: 'circle', r: 120, dmg: 24, warn: 1, stun: .5 } },
  N04: { Q: { a: 'bolt', sp: 900, dmg: 5 }, W: { a: 'bolt', sp: 900, dmg: 3.5, rep: 5, gap: .1 }, E: { a: 'dash', d: 220, w: 30, dmg: 10 }, R: { a: 'bolt', n: 7, spread: .14, dmg: 4, rep: 3, gap: .3 } },
  N05: { Q: { a: 'cone', r: 110, dmg: 9 }, W: { a: 'shield', v: 28, t: 3 }, E: { a: 'dash', d: 280, w: 34, dmg: 12, stun: .5 }, R: [{ a: 'heal', v: 25 }, { a: 'circle', self: true, r: 150, dmg: 14, warn: .6 }] },
};
const aiCfg = (() => { let c = null; try { c = JSON.parse(lsGet(AI_KEY) || 'null'); } catch (e) {} return Object.assign({ hero: Net.heroId || 'M01', foe: '', lv: 'normal' }, c || {}); })();
const aiSave = () => { try { localStorage.setItem(AI_KEY, JSON.stringify(aiCfg)); } catch (e) {} };

function aiSetup() {
  if (pvp) return;
  if (!CHAR_BY[aiCfg.hero]) aiCfg.hero = 'M01';
  const nodes = [
    btn('내 영웅: ' + heroName(aiCfg.hero), () => aiPick('내 영웅 선택', false, id => { aiCfg.hero = id; aiSave(); aiSetup(); })),
    btn('상대 영웅: ' + (aiCfg.foe && CHAR_BY[aiCfg.foe] ? heroName(aiCfg.foe) : '랜덤'), () => aiPick('상대 영웅 선택', true, id => { aiCfg.foe = id; aiSave(); aiSetup(); })),
  ];
  for (const k of Object.keys(AI_LV)) { const b = btn((aiCfg.lv === k ? '● ' : '○ ') + '난이도 ' + AI_LV[k].label, () => { aiCfg.lv = k; aiSave(); aiSetup(); }); nodes.push(b); }
  nodes.push(btn('⚔ 대결 시작', aiStart));
  const back = btn('뒤로', startMenu); back.classList.add('back'); nodes.push(back);
  menu('aiSetup', 'AI와 1대1', 'VS COMPUTER', '<div class="netbox">혼자서 컴퓨터와 1대1 대결을 합니다. 서버·로그인 없이 됩니다.<br><small style="color:#9aa6bb">밸런스는 온라인 1대1 과 같습니다 · 3분 안에 못 끝내면 남은 체력 비율로 승패</small></div>', nodes);
}
function aiPick(title, allowRandom, done) {
  const order = []; for (let i = 0; i < 4; i++) for (const r of ROLES) { const c = CHARS.filter(c => c.role === r)[i]; if (c) order.push(c); }
  const nodes = order.map(C => { const b = card('hero', '', C.name, C.title, C.role, () => done(C.id)); b.dataset.id = C.id; b.querySelector('.ico').replaceWith(heroPic(C, 'pic')); return b; });
  if (allowRandom) nodes.unshift(card('hero', '🎲', '랜덤', '매 판 무작위', '', () => done('')));
  menu('select', title, 'AI 1대1', '', nodes);
  $('choices').className = 'grid'; pickBack = aiSetup;
}
function aiStart() {
  if (pvp) return;
  if (Net.queue) { Net.send({ t: 'cancelQueue' }); Net.queue = null; queueOverlay(); }   // 온라인 매칭 대기 중이면 취소
  const mine = CHAR_BY[aiCfg.hero] ? aiCfg.hero : 'M01';
  const foe = aiCfg.foe && CHAR_BY[aiCfg.foe] ? aiCfg.foe : CHARS[Math.floor(Math.random() * CHARS.length)].id;
  const me = Net.name || '나', bot = 'AI ' + heroName(foe);
  pvpStart({ id: 'ai', mode: '1v1', you: me, countdownMs: 3000, seconds: 180,
    players: [{ name: me, heroId: mine, team: 0, slot: 0 }, { name: bot, heroId: foe, team: 1, slot: 0 }] });
  clearInterval(pvp.sendTimer);
  const p = pvp.proxies.get(bot), C = CHAR_BY[foe], tune = COMBAT_TUNE[C.id] || {};
  const hp = Math.round(C.hp * (tune.hp || 1)) + ({ M03: 30, R03: 30, T03: 25 }[C.id] || 0);
  p.hp = p.max = hp;
  const role = AI_ROLE[C.role] || AI_ROLE['전사'];
  p.color = p.glow = role.col;
  pvp.ai = { p, name: bot, lv: AI_LV[aiCfg.lv] || AI_LV.normal, role, speed: C.speed * (tune.speed || 1) * .92,
    kit: AI_KIT[C.id] || AI_KIT.F01, cd: { Q: 1, W: 3, E: 4, R: 12 }, dashCd: 2, strafe: 1, strafeT: 1, think: 0, cast: null, shots: [], tells: [], later: [],
    shield: 0, shieldT: 0, hasteT: 0, hasteMul: 1, invisT: 0, phaseT: 0, dealt: 0, hx: hero.x, hy: hero.y, hvx: 0, hvy: 0, over: null };
  toast('AI 대결 · ' + heroName(foe) + ' (' + pvp.ai.lv.label + ')');
}
// 서버로 가던 메시지를 여기서 처리
function aiNet(m) {
  const B = pvp.ai, p = B.p;
  if (B.over) return;
  if (m.t === 'hit' && !p.dead) {
    let dmg = m.dmg;
    if (B.phaseT > 0) { B.absorbed = dmg; texts.push({ x: p.x, y: p.y, z: 64, v: '회피', t: .6, max: .6, color: '#cfe9ff' }); return; }
    if (B.shield > 0) { const ab = Math.min(B.shield, dmg); B.shield -= ab; dmg -= ab; B.absorbed = ab; if (B.shield <= 0) { B.shield = 0; p.shieldOn = false; } if (dmg <= 0) return; }
    p.hp = Math.max(0, p.hp - dmg);
    if (p.hp <= 0) { pvpOnDead({ name: B.name }); B.over = { winner: 0, reason: 'ko', t: 1.4 }; }
  } else if (m.t === 'cc' && !p.dead && !(B.phaseT > 0)) {
    if (m.stun) p.stunT = Math.max(p.stunT || 0, m.stun);
    if (m.air) p.airT = Math.max(p.airT || 0, m.air);
    if (m.slow) { p.slowT = Math.max(p.slowT || 0, m.slow[1]); }
    if (m.knock) { const a = Math.atan2(p.y - m.fy, p.x - m.fx), d = Math.min(140, m.knock * .3), q = heroBound({ x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d }, true); p.x = q.x; p.y = q.y; }
    if (B.cast && (m.stun || m.air)) B.cast = null;   // 기절·에어본은 시전을 끊는다
  } else if (m.t === 'dead') {
    B.over = { winner: 1, reason: 'ko', t: 1.6 };
  }
}
function aiHurt(dmg, stun) {
  const B = pvp.ai, p = B.p;
  if (pvp.dead || !hero || hero.hp <= 0) return;
  const d = Math.round(dmg * B.lv.dmg * B.role.mul * 10) / 10, before = hero.hp;
  pvpOnHit({ from: B.name, dmg: d, fx: p.x, fy: p.y });
  if (!pvp) return;
  B.dealt += Math.max(0, before - Math.max(0, hero.hp));
  if (stun && hero.hp > 0) pvpOnCc({ from: B.name, stun, fx: p.x, fy: p.y });
}
function aiEnd() {
  const B = pvp.ai, o = B.over;
  if (B.ended) return; B.ended = true;
  // 게임 프레임 도중에 끝내면 같은 프레임의 체력 0 검사가 일반 게임오버로 넘어가므로 프레임이 끝난 뒤에 끝낸다
  setTimeout(() => { if (pvp && pvp.ai === B) pvpFinish({ winner: o.winner, reason: o.reason, stats: [
    { name: pvp.me, heroId: hero.id, team: 0, dealt: Math.round(pvp.dealt), dead: pvp.dead },
    { name: B.name, heroId: B.p.id, team: 1, dealt: Math.round(B.dealt), dead: B.p.dead }] }); }, 0);
}
function aiTick(dt) {
  const B = pvp.ai, p = B.p, now = performance.now();
  // 발사체·장판 갱신 (끝난 뒤에도 그림만 마저)
  for (const s of B.shots) {
    s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt;
    if (!B.over && !pvp.dead && s.life > 0 && Math.hypot(hero.x - s.x, hero.y - s.y) < s.r + hero.r) { s.life = 0; aiHurt(s.dmg, s.stun); if (!pvp) return; spark(s.x, s.y, 30, s.c, 5, 160); rings.push({ x: s.x, y: s.y, r: s.r * 2.4, t: .2, max: .2, color: s.c, remote: true }); }
  }
  B.shots = B.shots.filter(s => s.life > 0 && s.x > -60 && s.y > -60 && s.x < WORLD.w + 60 && s.y < WORLD.h + 60);
  for (const t of B.tells) t.t -= dt;
  if (!B.over) for (const L of B.later.splice(0)) { L.t -= dt; if (L.t <= 0) { L.f(); if (!pvp || pvp.ai !== B || B.over) return; } else B.later.push(L); }
  B.tells = B.tells.filter(t => t.t > 0);
  if (B.over) { B.over.t -= dt; p.vel = 0; if (B.over.t <= 0) aiEnd(); return; }
  if (now >= pvp.endAt) {
    const a = Math.max(0, hero.hp) / hero.maxHp, b = p.hp / p.max;
    B.over = { winner: Math.abs(a - b) < .005 ? -1 : a > b ? 0 : 1, reason: 'timeout', t: 0 }; aiEnd(); return;
  }
  // 플레이어 이동 속도 추정 (예측 조준용)
  const k = Math.min(1, dt * 8);
  B.hvx += ((hero.x - B.hx) / Math.max(dt, 1e-3) - B.hvx) * k; B.hvy += ((hero.y - B.hy) / Math.max(dt, 1e-3) - B.hvy) * k; B.hx = hero.x; B.hy = hero.y;
  const x0 = p.x, y0 = p.y;
  if (now < pvp.startAt || p.dead || pvp.dead) { p.vel = 0; return; }
  B.dashCd -= dt; for (const key in B.cd) B.cd[key] -= dt;
  if (B.shieldT > 0 && (B.shieldT -= dt) <= 0) { B.shield = 0; p.shieldOn = false; }
  if (B.hasteT > 0) B.hasteT -= dt;
  if (B.phaseT > 0) B.phaseT -= dt;
  if (B.invisT > 0 && (B.invisT -= dt) <= 0) p.invis = false;
  const stunned = (p.stunT || 0) > 0 || (p.airT || 0) > 0, slow = (p.slowT || 0) > 0 ? .55 : 1;
  const dx = hero.x - p.x, dy = hero.y - p.y, dist = Math.hypot(dx, dy) || 1, toA = Math.atan2(dy, dx);
  const hidden = hero.invisT > 0 && dist > 90;   // 은신한 상대는 가까이 있어야 보인다
  if (stunned) { p.stunT = Math.min(p.stunT || 0, 1); p.airT = Math.min(p.airT || 0, 1); B.cast = null; p.vel = 0; return; }   // 기절은 최대 1초, 시전은 끊긴다
  // 시전 중
  if (B.cast) {
    const c = B.cast; c.t -= dt;
    if (c.face) p.ang = toA;
    if (c.t <= 0) { B.cast = null; aiFire(c); if (!pvp) return; }
  } else {
    // 움직임: 사거리 유지 + 옆걸음
    B.strafeT -= dt; if (B.strafeT <= 0) { B.strafe = Math.random() < .5 ? -1 : 1; B.strafeT = .8 + Math.random() * 1.6; }
    let mx = 0, my = 0; const ux = dx / dist, uy = dy / dist, want = B.role.range;
    if (hidden) { mx = Math.cos(clock * .7) * .6; my = Math.sin(clock * .9) * .6; }
    else if (dist > want + 25) { mx += ux; my += uy; }
    else if (B.role.ranged && dist < want - 90) { mx -= ux; my -= uy; }
    if (!hidden) { const sw = B.role.ranged ? .8 : (dist < 140 ? .5 : .25); mx += -uy * B.strafe * sw; my += ux * B.strafe * sw; }
    // 가장자리에 붙지 않게 중앙 쪽으로 살짝 끈다
    mx += (WORLD.w / 2 - p.x) / WORLD.w * .6; my += (WORLD.h / 2 - p.y) / WORLD.h * .6;
    // 플레이어 발사체 피하기 (대시)
    if (B.dashCd <= 0) for (const s of shots) {
      if (!s || !Number.isFinite(s.x) || Math.hypot(s.x - p.x, s.y - p.y) > 120) continue;
      if (Math.random() < B.lv.dodge) { const side = Math.random() < .5 ? -1 : 1, q = heroBound({ x: p.x - uy * side * 120, y: p.y + ux * side * 120 }, true); p.x = q.x; p.y = q.y; spark(x0, y0, 20, B.role.col, 4, 120); }
      B.dashCd = 2.2 + Math.random() * 1.5; break;
    }
    const ml = Math.hypot(mx, my), hs = B.hasteT > 0 ? B.hasteMul : 1;
    if (ml > .05) { const q = heroBound({ x: p.x + mx / ml * B.speed * slow * hs * dt, y: p.y + my / ml * B.speed * slow * hs * dt }, true); p.x = q.x; p.y = q.y; }
    p.ang = hidden ? Math.atan2(my, mx) : toA;
    // 공격 고르기
    B.think -= dt;
    if (!hidden && B.think <= 0) {
      B.think = B.lv.think * (.6 + Math.random() * .8);
      const key = aiChoose(dist);
      if (key) aiCast(key);
    }
  }
  p.vel = Math.hypot(p.x - x0, p.y - y0) / Math.max(dt, 1e-3);
}
function aiPose(skill, t) { const k = pvp.ai.p.k; k.visualSkill = skill; k.visualT = k.visualMax = t; }
function aiActs(key) { return [].concat(pvp.ai.kit[key] || []); }
function aiWants(a, dist, hpF) {
  const B = pvp.ai;
  switch (a.a) {
    case 'bolt': return dist < (a.len || 600) - 20;
    case 'beam': return dist < a.len;
    case 'cone': return dist < a.r + 20;
    case 'circle': return a.self ? dist < a.r * .9 : dist < 520;
    case 'dash': return dist > 60 && dist < a.d + 40;
    case 'leap': return dist < a.d + 70;
    case 'pull': return dist > 130 && dist < a.len;
    case 'shield': return (hpF < .85 && dist < 380) || dist < 170;
    case 'heal': return hpF < .6;
    case 'haste': return dist > B.role.range + 140 || hpF < .35;
    case 'blink': return (B.role.ranged && dist < 150) || (hpF < .45 && dist < 180);
    case 'invis': case 'phase': return hpF < .55 || (dist < 200 && Math.random() < .2);
  }
  return false;
}
function aiChoose(dist) {
  const B = pvp.ai, hpF = B.p.hp / B.p.max;
  for (const key of ['R', 'E', 'W', 'Q']) {
    if (B.cd[key] > 0) continue;
    const a = aiActs(key)[0];
    if (a && aiWants(a, dist, hpF)) return key;
  }
  return null;
}
// 시전 시작: 조준점을 정하고 예고 표시를 띄운 뒤 짧게 뜸을 들인다
function aiCast(key) {
  const B = pvp.ai, p = B.p, acts = aiActs(key), a0 = acts[0], sk = (CHAR_BY[p.id]?.sk || {})[key.toLowerCase()] || {}, col = a0.c || B.role.col;
  B.cd[key] = key === 'Q' ? (B.role.ranged ? 1.25 : 1.05) + Math.random() * .25 : Math.max(2, (sk.cd || 5) * 1.15) + Math.random() * .8;
  const wind = key === 'Q' ? .14 : (['dash', 'leap', 'pull', 'cone'].includes(a0.a) ? .38 : .22);
  const tx = hero.x + B.hvx * .35 * B.lv.aim, ty = hero.y + B.hvy * .35 * B.lv.aim, ang = Math.atan2(ty - p.y, tx - p.x), d = Math.hypot(tx - p.x, ty - p.y);
  const aim = { x: tx, y: ty, a: ang, d };
  if (a0.a === 'cone') B.tells.push({ kind: 'cone', x: p.x, y: p.y, a: ang, r: a0.r, t: wind, max: wind, c: col });
  else if (a0.a === 'dash' || a0.a === 'pull') B.tells.push({ kind: 'line', x: p.x, y: p.y, a: ang, len: a0.a === 'pull' ? a0.len : Math.min(a0.d, d + 40), w: a0.w || 16, t: wind, max: wind, c: col });
  else if (a0.a === 'leap') { const q = heroBound({ x: p.x + Math.cos(ang) * Math.min(a0.d, d), y: p.y + Math.sin(ang) * Math.min(a0.d, d) }, true); aim.lx = q.x; aim.ly = q.y; B.tells.push({ kind: 'circle', x: q.x, y: q.y, r: a0.r, t: wind, max: wind, c: col }); }
  B.cast = { key, acts, aim, t: wind, face: true };
  aiPose(key, Math.max(.35, wind + .25));
  if (key !== 'Q' && sk.name) texts.push({ x: p.x, y: p.y, z: 96, v: sk.name, t: 1.1, max: 1.1, color: col, big: key === 'R' });
}
function aiLater(t, f) { pvp.ai.later.push({ t, f }); }
function aiFire(c) {
  for (const a of c.acts) { const n = a.rep || 1; for (let i = 0; i < n; i++) { if (i === 0) aiAct(a, c.aim); else aiLater(i * (a.gap || .2), () => aiAct(a, c.aim)); } }
}
function aiHeal(v) {
  const B = pvp.ai, p = B.p, h = Math.min(p.max - p.hp, v); if (h <= 0) return;
  p.hp += h; texts.push({ x: p.x, y: p.y, z: 70, v: '+' + Math.round(h), t: .9, max: .9, color: '#7dff9a' });
  rings.push({ x: p.x, y: p.y, r: 44, t: .45, max: .45, color: '#7dff9a', remote: true });
}
function aiClip(x, y, a, len) {   // 경기장 안으로 광선 끝을 자른다
  const c = Math.cos(a), d = Math.sin(a); let t = len;
  if (c > 1e-6) t = Math.min(t, (WORLD.w - x) / c); else if (c < -1e-6) t = Math.min(t, -x / c);
  if (d > 1e-6) t = Math.min(t, (WORLD.h - y) / d); else if (d < -1e-6) t = Math.min(t, -y / d);
  return Math.max(0, t);
}
function aiAct(a, aim) {
  const B = pvp && pvp.ai; if (!B || B.over || B.p.dead || pvp.dead) return;
  const p = B.p, col = a.c || B.role.col, dx = hero.x - p.x, dy = hero.y - p.y, dist = Math.hypot(dx, dy) || 1;
  const lead = t => ({ x: hero.x + B.hvx * t * B.lv.aim, y: hero.y + B.hvy * t * B.lv.aim });
  const near = (x, y, r) => Math.hypot(hero.x - x, hero.y - y) < r + hero.r;
  if (B.invisT > 0 && !['invis', 'phase', 'shield', 'heal', 'haste', 'blink'].includes(a.a)) { B.invisT = 0; p.invis = false; }   // 공격하면 은신이 풀린다
  switch (a.a) {
    case 'bolt': {
      const sp = a.sp || 700, q = lead(dist / sp), base = Math.atan2(q.y - p.y, q.x - p.x), n = a.n || 1, r = a.r || 10;
      for (let i = 0; i < n; i++) { const g = base + (n > 1 ? (i - (n - 1) / 2) * (a.spread || .2) : 0); B.shots.push({ x: p.x + Math.cos(g) * 22, y: p.y + Math.sin(g) * 22, vx: Math.cos(g) * sp, vy: Math.sin(g) * sp, r, dmg: a.dmg, stun: a.stun, life: (a.len || 620) / sp, c: col, big: r > 15 }); }
      p.ang = base; break;
    }
    case 'beam': {
      const q = lead(a.warn), ang = Math.atan2(q.y - p.y, q.x - p.x), sx = p.x, sy = p.y, L = aiClip(sx, sy, ang, a.len);
      B.tells.push({ kind: 'line', x: sx, y: sy, a: ang, len: L, w: a.w, t: a.warn, max: a.warn, c: col });
      aiLater(a.warn, () => {
        const ex = sx + Math.cos(ang) * L, ey = sy + Math.sin(ang) * L;
        beams.push({ x: sx, y: sy, u: ex, v: ey, z1: 30, z2: 30, w: a.w * 1.8, color: col, t: .32, max: .32, big: true, remote: true });
        beams.push({ x: sx, y: sy, u: ex, v: ey, z1: 30, z2: 30, w: a.w * .55, color: '#ffffff', t: .24, max: .24, remote: true });
        spark(ex, ey, 30, col, 10, 200); shake = Math.max(shake, a.dmg > 15 ? 7 : 2);
        if (segNear(sx - hero.x, sy - hero.y, ex - hero.x, ey - hero.y) < a.w + hero.r) aiHurt(a.dmg, a.stun);
      });
      break;
    }
    case 'cone': {
      const ang = aim ? aim.a : Math.atan2(dy, dx), da = Math.abs(Math.atan2(Math.sin(Math.atan2(dy, dx) - ang), Math.cos(Math.atan2(dy, dx) - ang)));
      p.ang = ang;
      B.tells.push({ kind: 'cone', x: p.x, y: p.y, a: ang, r: a.r, t: .16, max: .16, c: '#ffffff', flash: true });
      rings.push({ x: p.x + Math.cos(ang) * a.r * .5, y: p.y + Math.sin(ang) * a.r * .5, r: a.r * .55, t: .2, max: .2, color: col, remote: true });
      spark(p.x + Math.cos(ang) * a.r * .6, p.y + Math.sin(ang) * a.r * .6, 20, col, 6, 160);
      if (dist < a.r + hero.r && da < 1.05) { aiHurt(a.dmg, a.stun); if (a.heal) aiHeal(a.heal); if (a.knock && pvp) pvpOnCc({ from: B.name, knock: a.knock, fx: p.x, fy: p.y }); }
      break;
    }
    case 'circle': {
      const at = a.self ? { x: p.x, y: p.y } : (a.rep ? lead(.3) : lead((a.warn || .6) * .8)), w = a.warn || .6;
      const q = heroBound({ x: at.x, y: at.y }, true);
      B.tells.push({ kind: 'circle', x: q.x, y: q.y, r: a.r, t: w, max: w, c: col });
      aiLater(w, () => {
        rings.push({ x: q.x, y: q.y, r: a.r, t: .45, max: .45, color: col, remote: true }); rings.push({ x: q.x, y: q.y, r: a.r * .55, t: .3, max: .3, color: '#ffffff', remote: true });
        if (a.bolt) beams.push({ x: q.x, y: q.y - 1, u: q.x, v: q.y, z1: 300, z2: 0, w: 18, color: col, t: .3, max: .3, big: true, remote: true });
        spark(q.x, q.y, 16, col, 14, 240); shake = Math.max(shake, a.dmg > 15 ? 7 : 3);
        if (a.heal) aiHeal(a.heal);
        if (near(q.x, q.y, a.r)) {
          aiHurt(a.dmg, a.stun); if (!pvp) return;
          if (a.slow) pvpOnCc({ from: B.name, slow: [.5, a.slow], fx: q.x, fy: q.y });
          if (a.knock) pvpOnCc({ from: B.name, knock: a.knock, fx: q.x, fy: q.y });
        }
      });
      break;
    }
    case 'dash': {
      const ang = Math.atan2(dy, dx), d = Math.min(a.d, dist + 40), sx = p.x, sy = p.y, q = heroBound({ x: p.x + Math.cos(ang) * d, y: p.y + Math.sin(ang) * d }, true);
      p.x = q.x; p.y = q.y; p.ang = ang;
      beams.push({ x: sx, y: sy, u: q.x, v: q.y, z1: 18, z2: 18, w: (a.w || 30) * .9, color: col, t: .25, max: .25, remote: true });
      spark(q.x, q.y, 20, col, 8, 180); shake = Math.max(shake, 3);
      if (segNear(sx - hero.x, sy - hero.y, q.x - hero.x, q.y - hero.y) < (a.w || 30) + hero.r) aiHurt(a.dmg, a.stun);
      break;
    }
    case 'leap': {
      const lx = aim && aim.lx != null ? aim.lx : hero.x, ly = aim && aim.ly != null ? aim.ly : hero.y;
      spark(p.x, p.y, 20, col, 6, 140); p.x = lx; p.y = ly;
      rings.push({ x: lx, y: ly, r: a.r, t: .35, max: .35, color: col, remote: true }); spark(lx, ly, 10, col, 12, 220); shake = Math.max(shake, 5);
      if (near(lx, ly, a.r)) aiHurt(a.dmg, a.stun);
      break;
    }
    case 'pull': {
      const ang = aim ? aim.a : Math.atan2(dy, dx), L = aiClip(p.x, p.y, ang, a.len), ex = p.x + Math.cos(ang) * L, ey = p.y + Math.sin(ang) * L;
      const hit = segNear(p.x - hero.x, p.y - hero.y, ex - hero.x, ey - hero.y) < 22 + hero.r;
      beams.push({ x: p.x, y: p.y, u: hit ? hero.x : ex, v: hit ? hero.y : ey, z1: 24, z2: 24, w: 7, color: col, t: .3, max: .3, remote: true });
      if (hit) { aiHurt(a.dmg); if (pvp) pvpOnCc({ from: B.name, knock: Math.max(0, Math.min(dist - 60, 140)) / .3, fx: hero.x + dx / dist * 10, fy: hero.y + dy / dist * 10 }); }
      break;
    }
    case 'shield': B.shield = a.v; B.shieldT = a.t || 3; p.shieldOn = true; rings.push({ x: p.x, y: p.y, r: 46, t: .4, max: .4, color: '#ffe08a', remote: true }); break;
    case 'heal': aiHeal(a.v); break;
    case 'haste': B.hasteT = a.t; B.hasteMul = a.mul || 1.4; spark(p.x, p.y, 20, col, 10, 160); break;
    case 'blink': {
      const away = Math.atan2(-dy, -dx) + (Math.random() - .5) * 1.4, sx = p.x, sy = p.y, q = heroBound({ x: p.x + Math.cos(away) * a.d, y: p.y + Math.sin(away) * a.d }, true);
      p.x = q.x; p.y = q.y; spark(sx, sy, 20, col, 10, 160); spark(q.x, q.y, 20, col, 10, 160);
      beams.push({ x: sx, y: sy, u: q.x, v: q.y, z1: 20, z2: 20, w: 8, color: col, t: .2, max: .2, remote: true });
      break;
    }
    case 'invis': B.invisT = a.t; p.invis = true; spark(p.x, p.y, 20, '#9aa6bb', 14, 140); break;
    case 'phase': B.phaseT = a.t; rings.push({ x: p.x, y: p.y, r: 50, t: .5, max: .5, color: '#cfe9ff', remote: true }); break;
  }
}
function aiGround(x, y, r, a0 = 0, a1 = TAU) {
  ctx.beginPath(); const full = a1 - a0 >= TAU - 1e-3;
  if (!full) { const q = toScreen(x, y); ctx.moveTo(q.x, q.y); }
  for (let i = 0; i <= 32; i++) { const a = a0 + (a1 - a0) * i / 32, q = toScreen(x + Math.cos(a) * r, y + Math.sin(a) * r); (i || !full) ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); }
  ctx.closePath();
}
function aiRgba(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; }
function aiDraw() {
  const B = pvp.ai;
  ctx.save();
  for (const t of B.tells) {
    const f = clamp(1 - t.t / t.max, 0, 1);
    if (t.kind === 'circle') {
      aiGround(t.x, t.y, t.r); ctx.fillStyle = aiRgba(t.c, .14); ctx.fill(); ctx.strokeStyle = aiRgba(t.c, .9); ctx.lineWidth = 2; ctx.setLineDash([12, 7]); ctx.stroke(); ctx.setLineDash([]);
      aiGround(t.x, t.y, t.r * f); ctx.fillStyle = aiRgba(t.c, .32); ctx.fill();
    } else if (t.kind === 'cone') {
      aiGround(t.x, t.y, t.r, t.a - 1, t.a + 1); ctx.fillStyle = t.flash ? aiRgba(t.c, .35 * (1 - f)) : aiRgba(t.c, .12 + .25 * f); ctx.fill();
    } else if (t.kind === 'line') {
      const ex = t.x + Math.cos(t.a) * t.len, ey = t.y + Math.sin(t.a) * t.len;
      if (worldBand(t.x, t.y, ex, ey, t.w)) { ctx.fillStyle = aiRgba(t.c, .14); ctx.fill(); ctx.strokeStyle = aiRgba(t.c, .8); ctx.lineWidth = 2; ctx.setLineDash([12, 7]); ctx.stroke(); ctx.setLineDash([]); }
      if (worldBand(t.x, t.y, t.x + (ex - t.x) * f, t.y + (ey - t.y) * f, t.w * .7)) { ctx.fillStyle = aiRgba(t.c, .35); ctx.fill(); }
    }
  }
  if (B.shield > 0 && !B.p.dead && !B.p.invis) { const q = toScreen(B.p.x, B.p.y, 26); ctx.globalAlpha = .35 + .15 * Math.sin(clock * 6); ctx.strokeStyle = '#ffe08a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(q.x, q.y, 34 * q.s, 0, TAU); ctx.stroke(); ctx.globalAlpha = 1; }
  if (B.phaseT > 0 && !B.p.dead && !B.p.invis) { const q = toScreen(B.p.x, B.p.y, 26); glow(q.x, q.y, 40 * q.s, '#cfe9ff', .5); ctx.globalAlpha = 1; }
  ctx.globalCompositeOperation = 'lighter';
  for (const s of B.shots) {
    const q = toScreen(s.x, s.y, 30), tl = toScreen(s.x - s.vx * .05, s.y - s.vy * .05, 30);
    ctx.strokeStyle = aiRgba(s.c, .55); ctx.lineCap = 'round'; ctx.lineWidth = s.r * q.s * 1.1; ctx.beginPath(); ctx.moveTo(tl.x, tl.y); ctx.lineTo(q.x, q.y); ctx.stroke();
    glow(q.x, q.y, s.r * 1.9 * q.s, s.c, .95); glow(q.x, q.y, s.r * .8 * q.s, '#ffffff', .9);
  }
  ctx.restore(); ctx.globalAlpha = 1;
}

// ───────── 시작 ─────────
(function boot() {
  const rd = googleRedirectResult();
  let sess = null; try { sess = JSON.parse(lsGet(SESSION_KEY) || 'null'); } catch (e) {}
  if (rd && (rd.token || !(sess && sess.token))) { authScreen('login', rd.err || ''); if (rd.token) sendGoogleToken(rd.token); return; }
  if (sess && sess.token && Net.baseUrl()) {
    Net.token = sess.token; Net.name = sess.name;
    menu('auth', 'NETHERION', '네더리온', '<div class="netmsg netok" id="netMsg">자동 로그인 중…</div>', [btn('서버 없이 혼자하기', playOffline)]);
    Net.connect(e => { if (e) { if (state === 'auth') authScreen('login', e.message + ' · 혼자 하기를 누르거나 다시 시도하세요'); return; } Net.send({ t: 'resume', token: Net.token }); });
  } else authScreen('login');
})();
