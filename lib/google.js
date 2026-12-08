'use strict';
// 구글 ID 토큰(JWT) 검증. 외부 라이브러리 없이 구글 공개키(JWKS)로 RS256 서명을 확인한다.
const crypto = require('crypto');

const JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);

function b64json(part) { return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')); }

function createVerifier({ audiences, fetchImpl = globalThis.fetch, now = () => Date.now() } = {}) {
  let cache = { keys: null, until: 0 }, inflight = null;
  async function keys(force) {
    if (!force && cache.keys && now() < cache.until) return cache.keys;
    if (inflight) return inflight;
    inflight = (async () => {
      const r = await fetchImpl(JWKS_URL);
      if (!r.ok) throw new Error('jwks ' + r.status);
      const m = /max-age=(\d+)/.exec(r.headers.get('cache-control') || '');
      const body = await r.json();
      const map = new Map();
      for (const k of body.keys || []) if (k.kid && k.kty === 'RSA') map.set(k.kid, crypto.createPublicKey({ key: k, format: 'jwk' }));
      cache = { keys: map, until: now() + Math.min(24 * 3600, m ? Number(m[1]) : 3600) * 1000 };
      return map;
    })();
    try { return await inflight; } finally { inflight = null; }
  }
  // 성공: {sub, email, name}, 실패: {err}
  return async function verify(token) {
    const auds = (typeof audiences === 'function' ? audiences() : audiences) || [];
    if (!auds.length) return { err: '서버에 구글 로그인이 설정되지 않았습니다' };
    if (typeof token !== 'string' || token.length > 4096) return { err: '구글 로그인 정보가 올바르지 않습니다' };
    const parts = token.split('.');
    if (parts.length !== 3) return { err: '구글 로그인 정보가 올바르지 않습니다' };
    let head, pay;
    try { head = b64json(parts[0]); pay = b64json(parts[1]); } catch (e) { return { err: '구글 로그인 정보가 올바르지 않습니다' }; }
    if (head.alg !== 'RS256' || typeof head.kid !== 'string') return { err: '구글 로그인 정보가 올바르지 않습니다' };
    let ks;
    try { ks = await keys(false); if (!ks.has(head.kid)) ks = await keys(true); } catch (e) { return { err: '구글 서버에 연결할 수 없습니다' }; }
    const key = ks.get(head.kid);
    if (!key) return { err: '구글 로그인 정보가 올바르지 않습니다' };
    const ok = crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), key, Buffer.from(parts[2], 'base64url'));
    if (!ok) return { err: '구글 로그인 정보가 올바르지 않습니다' };
    const t = Math.floor(now() / 1000);
    if (!ISSUERS.has(pay.iss)) return { err: '구글 로그인 정보가 올바르지 않습니다' };
    if (!auds.includes(pay.aud)) return { err: '이 게임용 구글 로그인이 아닙니다' };
    if (typeof pay.exp !== 'number' || pay.exp < t - 30) return { err: '구글 로그인이 만료되었습니다. 다시 시도하세요' };
    if (typeof pay.sub !== 'string' || !pay.sub) return { err: '구글 로그인 정보가 올바르지 않습니다' };
    return { nonce: typeof pay.nonce === 'string' ? pay.nonce : '', sub: pay.sub, email: pay.email_verified ? String(pay.email || '').toLowerCase() : '', name: typeof pay.name === 'string' ? pay.name : '' };
  };
}

module.exports = { createVerifier, JWKS_URL };
