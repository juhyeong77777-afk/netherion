# Netherion: balance changes, accounts, online 1v1 / 3v3 PvP

## Context

Source: the user's single-file game `Afterlance_v53_PC.html` (153 MB). Baseline commit `ccb819a` is that file split mechanically into
`public/index.html` (all game code, ~2.7 MB because hero portraits are inline base64) and `public/data/{sfx,models1,models2,models3,baked,motion}.js`
(the six huge asset `<script>` blocks, byte-identical, loaded with `<script src>`). Game code is classic global-scope JS; key facts (line numbers are in `public/index.html`):

- One global `hero`, global `mobs` array, `state` ('play', 'pick', 'start', ...), `menu(mode,title,sub,copyHtml,nodes)` renders the `#panel` overlay. `startMenu()` is the title menu, `selectScreen()` the hero grid, `reset()` builds `hero` from `CHAR_BY[pick]` and calls `startRound()`.
- Damage to enemies: `hitM(m,base,o)` -> `damage(m,dmg,...)` (+ `status(m,o,...)` for stun/slow/knock/air/burn). Many relic/item paths call `damage()` directly. Target queries `inArea/inCone/inLine/sweptHits` iterate `mobs`; projectiles in `shots` hit `mobs` in `updateShots`.
- Damage to the player: `hitHero(amount,src)` (applies `foeDmgMul(src)` enemy scaling), `cc(kind,t,source)`.
- Main loop `update(dt)` (~line 1870): mob AI loop over `mobs`, mob-mob separation, `processSpawns()`, round timer `remaining`, `hero.hp<=0 -> end(false)`.
- Rendering: `RENDER[m.type](m,p,opts)` for mobs, `RENDER.hero(u,p,{id})` draws any hero model from an object with `id, ang, vel, ph, k.visual*`; `renderArenaWorld()` collects hero + mobs for the 3D pass.
- Morgas = hero `N05`; R = `KIT.N05.r` (instant heal 26% of missing HP).
- Gold: `FOE.coin=2` multiplies each mob type's `coin` (grunt/dart 1, caster 2, brute 3); special variants `m.coin+=9|6`; treasure goblin `+15`; kill gold added in `kill()` via `goldMul()`.

Toolchain: Node 26 / npm 11 available. Server dependency: `ws` (only).

## Goals and acceptance criteria

1. **Rename** to Netherion (네더리온): `<title>`, apple-mobile-web-app-title, title-menu heading `AFTERLANCE` -> `NETHERION`, plus a `네더리온` subtitle. localStorage keys (`afterlance.*`) stay unchanged so existing progress survives. Internal identifiers (`window.AFTERLANCE_3D` etc.) stay.
2. **Morgas R (피의 제단) — Mundo-style regen**: on cast, instead of instant heal, Morgas enters a 7 s regen state. Each frame he heals `missingHp * 0.075 * dt` where `missingHp = maxHp - hp` is recomputed every frame (so it keeps filling and heals more the lower he is; ~41% of the missing HP restored over 7 s if no further damage). Visual: green ribbons/sparks while active; skill description text updated to `7초 동안 잃은 체력에 비례해 체력을 계속 회복한다`. Recasting refreshes duration. State resets in `startRound`. Works in PvP too (uses local `heal`).
3. **Kill gold nerf (small, 15%)** — revised after user feedback "좀만 너프": all per-mob coin values unchanged; kill gold (in `kill()` and treasure goblin) goes through `killGold(n)` = `n * KILL_GOLD(0.85)` with the fractional remainder carried in `goldCarry` (reset on new run), then `goldMul`. Non-kill gold sources (combo, shop items, round goal, relic fallback) unchanged.
4. **Accounts** (Node server, `server.js`):
   - Sign-up: name + password (+ confirm). Name rules: NFC-normalized, length 2–10 code points, characters only from: `a-z`, `0-9`, Hangul syllables `가-힣`, Hangul jamo `ㄱ-ㅎ ㅏ-ㅣ`, ASCII punctuation ``!"#$%&'()*+,-./:;<=>?@[\]^_`{|}~``. No uppercase, no spaces, no other scripts. Names are unique (exact match; since uppercase is forbidden there is no case collision). Password 4–64 chars.
   - Same regex validated client-side (instant feedback) and server-side (authoritative).
   - Passwords stored as `scrypt` hash + random salt; compare with `timingSafeEqual`. Users stored in `server-data/users.json` (written atomically via temp file + rename). Login returns a random 32-byte session token kept in memory + persisted in `users.json` (one active token per user); client stores it in localStorage (`netherion.session`) for auto-login.
   - Login brute-force throttle: per-IP 10 failed attempts / 5 min.
   - Duplicate login: a new login with the same account disconnects the older socket.
5. **Login gate (client)**: when the page is served over http(s), the first screen is login / sign-up (`menu('auth', ...)` with inputs). After login the normal title menu appears with the player name shown and a new **온라인 대전** button and **로그아웃**. The login screen always offers "서버 없이 혼자하기" (and shows it prominently when opened from `file://` or when the server is unreachable) so single-player still works offline; online buttons are hidden in that case.
6. **Online lobby** (`online` menu):
   - Choose hero for PvP (reuses hero grid via `selectScreen`-like grid in a PvP mode; selection stored per player).
   - **1대1 랜덤 매칭**, **3대3 랜덤 매칭** (queue, cancel button, elapsed time).
   - **친구 초대 (파티)**: invite by exact username (online users get an invite popup with accept/decline). Party max 3. Party leader can start: `1대1 친구 대결` (party of exactly 2 -> the two members fight each other) or `3대3 매칭` (party of 1–3 queued together, filled with random players into one team). A non-leader party member sending `queue` gets an error.
   - Leaving party, kicking not required; disconnect removes from party/queue.
7. **PvP match** (hero vs hero, no monsters):
   - Server creates match, assigns teams A/B, spawn slots, sends `matchStart {matchId, you, players:[{id,name,heroId,team,slot}]}`. Client enters PvP mode: `pvp` global object, map = chapter 1 arena, no spawns, no round timer/goal/events/shop/augments, base hero stats (no items/relics/augments, no mastery bonuses).
   - 3-2-1 countdown (no damage/move before 0). Match ends when a team has no living players, or after 180 s -> team with higher total HP% wins (tie = draw). Result screen shows win/lose, per-player damage dealt, button "로비로".
   - Disconnect mid-match = that player counts as dead.
8. **Netcode (client-authoritative, small-group trust model)**:
   - Each client simulates only its own hero. 20 Hz `state` message: `x,y,ang,vel,hp,maxHp,dead, visualSkill, visualT, visualMax, cc kind, shield/barrier flags, jump z`, plus up to 12 of its own active projectiles `{x,y,kind,color}` for visuals.
   - Remote **enemies** are represented inside `mobs` as proxy objects `{type:'pvp', pvp:{uid}, id:heroId, x,y,r,h,hp,max, ...}` so every existing skill/projectile/area query hits them unchanged. Remote **allies** live in a separate `pvpAllies` array (rendered, never targeted).
   - `update()`: proxies skip mob AI, `mobStatus`, separation, contact damage, and are never removed by `mobs.filter(!dead)` until the match ends (dead proxies keep `dead:true` and are skipped by queries since all queries check `m.dead`).
   - `damage(m, ...)`: if `m.pvp` -> early branch `pvpDamage()`: apply only hero-side multipliers that make sense (`dmgMul` already applied in `hitM`), `PVP_DMG=0.55` scaling (hero kits are tuned against mobs; hero HP is 95–180), crit allowed, show damage text/spark, send `hit {to:uid, dmg, fx, fy}`; returns `{hp:dmg,shield:0}`; no gold/kill/relic side effects; never sets proxy hp locally (authoritative hp comes from the victim's state).
   - `status(m,o,...)`: still writes the normal status fields on proxies (needed by combo skills that read `m.airT`/`m.markT`), and `pvpProxyTick(dt)` decays them and ticks burn through `damage()`; additionally if `m.pvp` -> send `cc {to, stun, slow:[k,t], air, knock}`; durations are capped (hard CC ≤ 1.0 s) — victim applies via existing `cc()` (which already has CC recovery immunity) and knockback by moving `hero` through `heroBound`.
   - Victim side `onPvpHit`: `hitHero(dmg, {type:'pvp', ...})` — `foeDmgMul` returns 1 for `type:'pvp'`, `takenKey` handles 'pvp'. PvP hits do NOT grant the 0.55 s hit-iframes (previous `hero.iframes` restored after `hitHero`); hits are ignored only during jump / N03 phase invulnerability. Damage and death are applied directly in the WebSocket handler (works even when the tab is in the background). On `hero.hp<=0` in PvP: send `dead`, become spectator (camera stays, hero hidden), do not call `end()`.
   - Visual FX sync: while in PvP, `rings`, `beams`, `decals` pushes created by the local hero are mirrored in a `fx` message batched with `state` (max 20 per tick, plain-number/string fields only); remote ones are pushed locally with a `remote:true` flag and not re-sent.
   - Interpolation: remote proxies render ~100 ms behind using the last two snapshots.
   - Server relays `state/fx` to the other match members, and validates `hit/cc`: sender and target in same match, different teams, both alive, `dmg` finite and clamped to [0, 120] per message, max 30 hit messages/s per sender. Server tracks reported hp only for the timeout decision and dead flags for end detection.
9. **Rendering**: `RENDER.pvp = (u,p,o) => RENDER.hero(u,p,{alpha:1})`; name tag + team-colored HP bar for every remote player (red = enemy, blue = ally); 3D `renderArenaWorld` includes allies too. Local player's name tag uses the account name in PvP.

10. **Mobile packaging** (user request, after 1–9 are done and verified):
   - **Android APK** via Capacitor (`mobile/` folder: `capacitor.config.json`, `android/` generated). Web assets = `public/` copied in (all game files bundled, offline single-player works). Toolchain installed per-user without admin: Temurin JDK 21 zip -> `%USERPROFILE%\.jdks\temurin-21`, Android command-line tools -> `%LOCALAPPDATA%\Android\Sdk` (platform-tools, platforms;android-35/36, build-tools). Build `assembleDebug` -> `dist/Netherion-debug.apk` (debug-signed, sideload install). `mobileMode` is currently hard-coded `false`; change it to detect Capacitor / `(pointer:coarse)` / `?mobile=1` so the existing `bindMobile()` touch controls turn on.
   - **Server URL in the app**: the page normally connects to its own origin. When it runs inside the app (`Capacitor` origin / `file:`/`capacitor:`/`https://localhost`) or `file://`, the login screen shows a **서버 주소** field (e.g. `https://netherion.onrender.com`), saved in localStorage (`netherion.server`); `ws(s)://<host>/ws` derived from it. Server sends permissive CORS isn't needed for WebSocket, but `server.js` must accept WebSocket connections from any Origin (documented trust model).
   - **iOS**: cannot be compiled on Windows (requires macOS + Xcode + Apple developer account). Deliver instead: PWA support (`manifest.webmanifest`, icons, `apple-touch-icon`, already-present apple meta tags) so iPhone users install via Safari "홈 화면에 추가" from the deployed server URL; plus `mobile/ios` notes in README on how to run `npx cap add ios` on a Mac if they get one. Non-goal: .ipa file.

11. **Review-driven requirements**: `startPvpRound()` (does not call `startRound`; `roundGoal=env=roundEvent=null`, `remaining=Infinity`, no spawns) and `if(pvp)` guards for `processSpawns`, timer, `end(false)`, phoenix/dying; no auto-pause on blur/visibility in PvP and 20 Hz send via `setInterval`; `invis` in state (stealthed proxy is faint and untargetable); every player name rendered with an HTML-escape helper; server users in a null-prototype object; XFF trusted only with `TRUST_PROXY=1`, per-account and per-IP login throttles, async scrypt; `runStats.taken.pvp` initialised; opponent hero models preloaded on matchStart; README warns that Render free disk is ephemeral (`NETHERION_DATA` for a persistent disk).

## Server protocol (JSON over WebSocket at `/ws`; HTTP serves `public/`)

Client -> server: `signup{name,pw}`, `login{name,pw}`, `resume{token}`, `logout`, `setHero{heroId}`, `queue{mode:'1v1'|'3v3'}`, `cancelQueue`, `invite{name}`, `inviteReply{from,accept}`, `leaveParty`, `partyStart{mode:'duel'|'3v3'}`, `state{...}`, `fx{list}`, `hit{to,dmg,fx,fy}`, `cc{to,...}`, `dead`, `leaveMatch`.
Server -> client: `authOk{name,token}`, `authErr{msg}`, `party{members,leader}`, `invited{from}`, `queue{mode,since}`, `matchStart{...}`, `state{uid,...}`, `fx{uid,list}`, `hit{from,dmg,fx,fy}`, `cc{from,...}`, `dead{uid}`, `matchEnd{winner,reason,stats}`, `error{msg}`, `online{count}`.
Max message size 64 KB; malformed JSON ignored; unauthenticated sockets may only send signup/login/resume.

Matchmaking: 1v1 queue pairs the two oldest entries. 3v3 queue holds groups (solo = group of 1, party = group of 1–3); greedy fill team A then team B to exactly 3 each without splitting groups; checked on every enqueue and every 1 s.

## Files

- `public/index.html` — game edits (rename, Morgas R, gold, login gate, PvP hooks, lobby UI). Network/lobby logic kept in a separate `public/online.js` loaded after the game script, exposing hooks the game calls (`Net.*`), so game-file edits stay small and mostly guarded by `if(pvp)`.
- `server.js`, `package.json` (`ws`), `lib/names.js` (shared name rule, also copied into online.js), `test/*.test.js` (node:test).
- `README.md` (Korean): how to run locally, play with friends on LAN, deploy to Render free tier.

## Non-goals

- Anti-cheat / server-authoritative simulation (clients are trusted for their own hits; server only clamps). Documented.
- 6-player custom lobby (two friend parties vs each other), ranked/MMR, chat, friend list persistence, password reset.
- Mobile-specific PvP UI polish (desktop controls work; mobile controls should still function since they drive the same `hero`).
- PvP balance beyond the global `PVP_DMG` scale and CC caps.

## Risks

- Kit code may reference mob-only fields (e.g. `m.type==='boss'`, `m.special`, `m.elite`, `m.h`) on proxies; proxies get safe defaults (`h:50, kx:0, ky:0, r: hero radius, coin:0`). Some hero skills may call `kill()` or set `m.hp` directly (bypassing `damage`) — must grep `\.hp\s*[-=]` on mob targets and guard proxies.
- Some skills pull/charm/move mobs directly (`m.x=...` e.g. Morgas E pushes mobs sideways): on proxies these local position writes are overwritten by the next snapshot — acceptable (only the knock CC is networked).
- Hero N01 "chrono stop" freezes world (`worldPaused`); in PvP it must not freeze remote players: disabled for proxies (they keep interpolating) — accepted inconsistency.
- Charm CC on the victim needs a source position: use the attacker proxy object.

## Verification

1. `npm test` — node:test unit tests: name validation table (valid: `ab`, `가나`, `a_b!`, `닉네임12345`(10), `ㅋㅋ`; invalid: `a`, 11 chars, `Abc`, `a b`, `abc😀`, `中文`), password hashing round-trip, matchmaking (1v1 pairing; 3v3 with groups [3],[1,1,1],[2,1],[2,2,1,1] forming valid 3v3 without splitting groups), hit validation (same team rejected, clamp, rate limit), duplicate signup rejected.
2. `node test/e2e.mjs` — starts the server on a random port, connects simulated WebSocket clients: signup/duplicate/login/resume, 1v1 queue -> matchStart to both, relayed state, hit relay, dead -> matchEnd; 3v3 with a party of 2 + 4 solos -> correct teams; invite accept flow.
3. `node -e` syntax check: extract every inline `<script>` from `public/index.html` and `new Function()` it (parse only) + `node --check public/online.js`.
4. Manual/visual in the built-in browser: run `npm start`, open two tabs, sign up two names, 1v1 random match, verify: both heroes visible with name tags, skills damage the other player, HP sync, death -> result screen; Morgas R heals continuously (HP bar rises over several seconds, faster when lower); single-player round still works and kill gold numbers are lower; title shows NETHERION.
5. Compare old vs new single-player: start chapter 1 with same hero in baseline and new build, check no console errors in either.
