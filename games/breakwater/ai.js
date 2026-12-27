// Bots: perception, aiming, tactics, objectives, movement - and dynamic spawn selection.
// Everything a bot knows about an enemy comes from a Contact (seen, heard, felt or called out by a team-mate).
(function (BW) {
  'use strict';
  const U = BW.U, F = BW.F, PI = Math.PI, TAU = PI * 2, DEG = PI / 180;
  const CS = 0.5, X0 = -60, Z0 = -41;
  const G_BODY = 19, STEP = 0.5;
  const hyp = Math.hypot, rnd = Math.random;

  // ------------------------------------------------------------------ skill table: recruit, regular, hardened, veteran
  // react s | det detection speed | turn max rad/s | wn,z aim spring | sig settled error (deg) | setK,setT extra error right after
  // acquiring | lin linear error (m) | ff velocity feed-forward | kv how fast target velocity is understood | pause burst pauses |
  // cover,push,flank,supp,nade tactic odds | head headshot tries | opener wasted first rounds at the human | slots simultaneous
  // shooters at the human | human error multiplier against the human, hp burst pause multiplier against the human, bot error multiplier against bots | rec felt recoil | flee hp fraction | side pistol odds
  const SKILL = [
    { react: 0.62, det: 0.60, turn: 4.2, wn: 8.0, z: 0.72, sig: 1.75, setK: 1.7, setT: 1.10, lin: 0.17, ff: 0.45, kv: 2.6, pause: 1.80, cover: 0.30, push: 0.15, flank: 0.12, supp: 0.15, nade: 0.18, head: 0.03, opener: 6, slots: 1, human: 2.10, hp: 2.0, bot: 1.20, rec: 0.80, flee: 0.22, side: 0.15, strafe: 0.45, hear: 0.65 },
    { react: 0.42, det: 0.90, turn: 5.6, wn: 10.5, z: 0.74, sig: 1.25, setK: 1.4, setT: 0.80, lin: 0.12, ff: 0.66, kv: 4.0, pause: 1.25, cover: 0.45, push: 0.35, flank: 0.28, supp: 0.35, nade: 0.38, head: 0.08, opener: 4, slots: 2, human: 2.95, hp: 2.1, bot: 1.95, rec: 0.60, flee: 0.32, side: 0.45, strafe: 0.70, hear: 0.85 },
    { react: 0.29, det: 1.30, turn: 7.2, wn: 13.0, z: 0.78, sig: 0.92, setK: 1.1, setT: 0.55, lin: 0.085, ff: 0.82, kv: 6.0, pause: 0.95, cover: 0.55, push: 0.55, flank: 0.38, supp: 0.50, nade: 0.55, head: 0.16, opener: 2, slots: 2, human: 3.35, hp: 1.85, bot: 2.20, rec: 0.42, flee: 0.38, side: 0.75, strafe: 0.90, hear: 1.0 },
    { react: 0.20, det: 1.80, turn: 9.0, wn: 16.0, z: 0.82, sig: 0.70, setK: 0.9, setT: 0.38, lin: 0.060, ff: 0.92, kv: 9.0, pause: 0.75, cover: 0.60, push: 0.70, flank: 0.45, supp: 0.60, nade: 0.70, head: 0.22, opener: 2, slots: 3, human: 3.80, hp: 2.2, bot: 2.50, rec: 0.30, flee: 0.42, side: 0.92, strafe: 1.0, hear: 1.15 }
  ];
  // Comfortable range [lo, hi] and the longest range at which a weapon is still fired.
  const RANGE = {
    corvus: [6, 30, 80], dravik: [8, 36, 85], wasp: [2.5, 14, 42], breaker: [1.2, 8, 15], anvil: [9, 42, 90], longreach: [18, 95, 150], warden: [3, 17, 45]
  };
  const D8 = []; for (let k = 0; k < 8; k++) D8.push([Math.cos(k * PI / 4), Math.sin(k * PI / 4)]);
  const yawTo = (dx, dz) => Math.atan2(-dx, -dz);
  const bit8 = (dx, dz) => 1 << (Math.round(Math.atan2(dz, dx) / (PI / 4)) & 7);
  const wrap = a => { a %= TAU; return a > PI ? a - TAU : a < -PI ? a + TAU : a; };

  // ------------------------------------------------------------------ static knowledge about the map, built once per nav grid
  function mapInfo(nav, world) {
    if (nav._ai) return nav._ai;
    const M = nav._ai = { nav, world };
    // Is our copy of the grid constants still right? If not, fall back to nav.nearest for lookups.
    const k0 = nav.n >> 1; let nx = 0;
    for (let k = 1; k < nav.n; k++) if (nav.z[k] !== nav.z[k - 1]) { nx = 0; break; }
    M.NX = 240; nx = Math.floor((nav.x[k0] - X0) / CS) + Math.floor((nav.z[k0] - Z0) / CS) * M.NX; M.fast = nx === nav.col[k0];
    // cover buckets, 6 m cells
    const cv = nav.covers, B = 6, W = 22, H = 16; M.cb = B; M.cw = W; M.ch = H;
    const cell = c => U.clamp(Math.floor((c.x + 62) / B), 0, W - 1) + U.clamp(Math.floor((c.z + 44) / B), 0, H - 1) * W;
    const cnt = M.cstart = new Int32Array(W * H + 1); for (const c of cv) cnt[cell(c) + 1]++; for (let i = 0; i < W * H; i++) cnt[i + 1] += cnt[i];
    const fill = cnt.slice(), idx = M.cidx = new Int32Array(cv.length); cv.forEach((c, i) => { idx[fill[cell(c)]++] = i; c.bu = null; });
    // sample points every 3 m with openness information
    const sx = [], sy = [], sz = [], sn = [], op = [], fr = [], dirs = []; const h = { t: 0, col: null };
    for (let k = 0; k < nav.n; k++) {
      if (!nav.ok[k]) continue;
      const i = Math.floor((nav.x[k] - X0) / CS), j = Math.floor((nav.z[k] - Z0) / CS);
      if (i % 6 !== 3 || j % 6 !== 3) { continue; }
      if (nav.w8[k] > 1.5 || nav.z[k] > 39.2) continue;
      let sum = 0, far = 0; const dd = new Uint8Array(16);
      for (let a = 0; a < 16; a++) {
        const hit = world.raycast(nav.x[k], nav.y[k] + 1.5, nav.z[k], Math.cos(a * PI / 8), 0, Math.sin(a * PI / 8), 90, F.SIGHT, h);
        let t = hit ? hit.t : 90; if (Math.sin(a * PI / 8) > 0.1) t = Math.min(t, (40 - nav.z[k]) / Math.sin(a * PI / 8)); // nobody stands on the water
        dd[a] = Math.min(255, t * 2); sum += Math.min(t, 40); far = Math.max(far, t);
      }
      sx.push(nav.x[k]); sy.push(nav.y[k]); sz.push(nav.z[k]); sn.push(k); op.push(sum / 16); fr.push(far); dirs.push(dd);
    }
    const n = M.n = sx.length;
    M.x = Float32Array.from(sx); M.y = Float32Array.from(sy); M.z = Float32Array.from(sz); M.k = Int32Array.from(sn); M.open = Float32Array.from(op); M.far = Float32Array.from(fr); M.dirs = dirs;
    M.seen = new Float32Array(n).fill(-99);
    // overwatch posts: chest-high cover with a long view over it (windows, balcony, mezzanine, sandbags ...)
    const P = M.posts = [];
    for (const c of cv) {
      if (c.z > 38.5) continue; let bl = 0, bk = 0;
      for (let k = 0; k < 8; k++) { if (!(c.lo >> k & 1) || (c.hi >> k & 1)) continue; const hit = world.raycast(c.x, c.y + 1.55, c.z, D8[k][0], c.y > 2 ? -0.05 : 0, D8[k][1], 90, F.SIGHT, h); let l = hit ? hit.t : 90; if (D8[k][1] > 0.1) l = Math.min(l, (40 - c.z) / D8[k][1]); if (l > bl) { bl = l; bk = k; } }
      if (bl > (c.y > 2 ? 14 : 24)) P.push({ x: c.x, y: c.y, z: c.z, a: bk * PI / 4, l: bl, c });
    }
    return M;
  }
  function nodeAt(M, x, y, z, tol) {
    if (!M.fast) { const k = M.nav.nearest(x, y, z, 0.8); return k >= 0 && hyp(M.nav.x[k] - x, M.nav.z[k] - z) < 0.55 && Math.abs(M.nav.y[k] - y) < tol ? k : -1; }
    const k = M.nav._nodeAt(Math.floor((x - X0) / CS), Math.floor((z - Z0) / CS), y, tol);
    return k >= 0 && M.nav.ok[k] ? k : -1;
  }

  // Path cost shaping, shared scratch so that no closures are created.
  const bs = { mode: 0, lane: 0, ax: 0, az: 0, bx: 0, bz: 0, s: 0, avoid: null, na: 0 };
  function bias(x, z) {
    let c = 1 + 0.45 * Math.min(1, Math.abs(z - bs.lane) / 14);
    if (bs.mode === 1) { // flank: stay off the direct line A-B
      const dx = bs.bx - bs.ax, dz = bs.bz - bs.az, l2 = dx * dx + dz * dz + 1e-3; let t = ((x - bs.ax) * dx + (z - bs.az) * dz) / l2; t = t < 0 ? 0 : t > 0.88 ? 0.88 : t;
      const ex = x - bs.ax - dx * t, ez = z - bs.az - dz * t, d = Math.sqrt(ex * ex + ez * ez); if (d < 9) c += (1 - d / 9) * 3.2;
    }
    for (let i = 0; i < bs.na; i++) { const dx = x - bs.avoid[i * 2], dz = z - bs.avoid[i * 2 + 1], d2 = dx * dx + dz * dz; if (d2 < 49) c += 0.8 * (1 - d2 / 49); }
    return c;
  }
  const avoidBuf = new Float32Array(32); bs.avoid = avoidBuf;

  // ------------------------------------------------------------------ team director: shared, cheap, budgeted
  const EASE = [0.6, 0.6, 1.1, 1.7]; // extra aim error in survival wave 1, gone by wave 7
  class Director {
    constructor(G) {
      this.G = G; this.t = 0; this.frame = 0; this.ease = 1; this.M = mapInfo(G.nav, G.world); this.foes = [[], []]; this.pathTok = 2; this.slotOf = new Map(); this.slotN = 0; this.freeSlots = [];
      this.inf = [new Float32Array(this.M.n), new Float32Array(this.M.n)]; this.infT = 0; this.domT = 0; this.hold = []; this.deaths = []; this.used = []; this.nadeT = [4, 4]; this.shotAtP = -9; this.rays = 0; this.stat = { paths: 0, rays: 0, stuck: 0, warp: 0 };
      for (let i = 0; i < 16; i++) { this.deaths.push({ x: 0, z: 0, t: -99, team: 0 }); this.used.push({ x: 0, z: 0, t: -99, team: 0 }); } this.di = 0; this.ui = 0;
      for (let i = 0; i < 6; i++) this.hold.push({ bot: null, until: -1 });
    }
    slot(a) { let s = this.slotOf.get(a); if (s === undefined) { s = this.freeSlots.length ? this.freeSlots.pop() : this.slotN++; this.slotOf.set(a, s); a._rx = a.x; a._rz = a.z; a._ry = a.y; a._rt = -9; a._al = a.alive; } return s; }
    tick(bot, dt) { if (bot._fr === this.frame) this.begin(dt); bot._fr = this.frame; }
    begin(dt) {
      this.frame++; this.t += dt; this.pathTok = Math.min(2, this.pathTok + 1); this.ease = this.G.mode === 'survival' ? 1 + EASE[this.G.diff | 0] * Math.max(0, 1 - (Math.max(1, this.G.wave || 1) - 1) / 6) : 1; // the first survival waves shoot worse at the human
      const t = this.t, A = this.G.actors, f0 = this.foes[0], f1 = this.foes[1]; f0.length = 0; f1.length = 0;
      for (let i = 0; i < A.length; i++) {
        const a = A[i]; this.slot(a);
        if (a.alive !== a._al) { a._al = a.alive; if (!a.alive) { const d = this.deaths[this.di++ & 15]; d.x = a.x; d.z = a.z; d.t = t; d.team = a.team; } else { a._rt = t + 1.5; a._rx = a.x; a._rz = a.z; } }
        if (!a.alive) continue;
        (a.team === 0 ? f1 : f0).push(a); // foes[team] = everybody the team can shoot at
        if (t > a._rt) { a._rt = t + 2.2 + rnd() * 2.4; const b = 5; a._rx = a.x + (rnd() - 0.5) * 2 * b; a._rz = a.z + (rnd() - 0.5) * 2 * b; a._ry = a.y; } // stale, blurred "radio" position
      }
      if (t > this.infT) { this.infT = t + 0.5; this.influence(); if (this.slotOf.size > A.length) this.prune(); }
      if (t > this.domT) { this.domT = t + 0.6; if (this.G.mode === 'dom' && this.G.flags && this.G.flags.length) { this.assign(0); this.assign(1); } }
    }
    prune() { const A = this.G.actors; for (const [a, s] of this.slotOf) if (A.indexOf(a) < 0) { this.slotOf.delete(a); this.freeSlots.push(s); for (const b of A) if (b.con && b.con[s]) { if (b.tg === b.con[s]) b.tg = null; b.con[s].reset(b.con[s].actor); } } }
    influence() {
      const M = this.M, A = this.G.actors; this.inf[0].fill(0); this.inf[1].fill(0);
      for (let i = 0; i < A.length; i++) { const a = A[i]; if (!a.alive) continue; const I = this.inf[a.team ? 1 : 0], x = a._rx, z = a._rz; for (let k = 0; k < M.n; k++) { const dx = M.x[k] - x, dz = M.z[k] - z, d2 = dx * dx + dz * dz; if (d2 < 1600) I[k] += 1 / (1 + d2 / 110); } }
    }
    // Domination: who goes to which flag
    assign(team) {
      const A = this.G.actors, FL = this.G.flags, n = FL.length; let own = 0;
      for (let f = 0; f < n; f++) { const g = FL[f]; if (g._n === undefined) g._n = [0, 0]; g._n[team] = 0; if (g.owner === team) own++; }
      for (let i = 0; i < A.length; i++) { const a = A[i]; if (a.team !== team || !a.alive || !a.isPlayer) continue; for (const g of FL) if (hyp(a.x - g.x, a.z - g.z) < (g.r || 5) + 4) g._n[team] += 0.8; }
      for (let i = 0; i < A.length; i++) {
        const a = A[i]; if (a.team !== team || !a.alive || a.isPlayer || !a.isBot) continue; let best = -1, bv = -99;
        for (let f = 0; f < n; f++) {
          const g = FL[f], d = hyp(a.x - g.x, a.z - g.z), threat = g.owner === team && (g.contested || (g.capTeam === 1 - team && g.prog > 0.02) || this.near(1 - team, g.x, g.z, (g.r || 5) + 7) > 0);
          let v = g.owner === team ? (threat ? 1.35 : own === n ? 0.62 : 0.12) : g.owner === -1 ? 1.25 : 1.05, need = g.owner === team ? (threat ? 2.2 : 0.9) : 2.6;
          if (own >= 2 && g.owner !== team) v -= 0.30; if (own >= 2 && g.owner === team) v += 0.35;
          v -= d / (a.raid ? 110 : 70); if (a.raid && g.owner === 1 - team) v += 0.85; if (a.flag === f) v += 0.32; if (g._n[team] >= need) v -= 0.55 * (g._n[team] - need + 1); if (v > bv) { bv = v; best = f; }
        }
        a.flag = best; if (best >= 0) FL[best]._n[team]++;
      }
    }
    near(team, x, z, r) { let n = 0; const L = this.foes[1 - team]; for (let i = 0; i < L.length; i++) if (hyp(L[i].x - x, L[i].z - z) < r) n++; return n; }
    // Only a few bots may shoot at the human at the same time.
    mayFire(bot, limit, secs) {
      const H = this.hold, t = this.t; let free = null, n = 0;
      for (let i = 0; i < H.length; i++) { const h = H[i]; if (h.bot === bot && h.until > t) { h.until = Math.max(h.until, t + secs); return true; } if (h.until > t && h.bot && h.bot.alive) n++; else if (!free) free = h; }
      if (n >= limit || !free) return false; free.bot = bot; free.until = t + secs; return true;
    }
    holders(bot) { let n = 0; for (const h of this.hold) if (h.until > this.t && h.bot && h.bot !== bot && h.bot.alive) n++; return n; }
    path(b, tx, ty, tz, mode, lx, lz) {
      if (this.pathTok <= 0) return null; this.pathTok--; this.stat.paths++; bs.lane = b.lane; bs.mode = mode || 0; bs.na = 0;
      if (mode === 1) { bs.ax = b.x; bs.az = b.z; bs.bx = lx; bs.bz = lz; }
      const m = this.foes[1 - b.team]; for (let i = 0; i < m.length && bs.na < 6; i++) { const a = m[i]; if (a === b || a.isPlayer) continue; avoidBuf[bs.na * 2] = a.x; avoidBuf[bs.na * 2 + 1] = a.z; bs.na++; }
      return this.G.nav.path(b.x, b.y, b.z, tx, ty, tz, bias);
    }
  }
  const DIRS = new WeakMap();
  const director = G => { let d = DIRS.get(G); if (!d || d.M.nav !== G.nav) { d = new Director(G); DIRS.set(G, d); } return d; };
  BW.aiDirector = director; // debugging / tests

  class Contact {
    constructor(a) { this.reset(a); }
    reset(a) {
      this.actor = a; this.aw = 0; this.seen = false; this.vis = false; this.chest = false; this.head = false; this.since = -99; this.react = 0; this.t = -99; this.heard = -99; this.hurtMe = -99; this.hitT = -99; this.x = this.y = this.z = 0; this.vx = this.vz = 0; this.px = this.py = this.pz = 0; this.pvx = this.pvz = 0; this.checked = 0; this.n = 0; this.h = 1.8; this.opener = 0; this.eng = -99; this.care = true;
    }
  }

  const hitA = { t: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, col: null };
  const nadeV = { x: 0, y: 0, z: 0, t: 0 };
  const candI = new Int32Array(12), candS = new Float32Array(12);
  let botN = 0;

  // ------------------------------------------------------------------ the bot
  class Bot {
    constructor(G, o) {
      this.G = G; this.id = o.id; this.name = o.name; this.team = o.team; this.isPlayer = false; this.isBot = true; this.kind = o.kind || 'normal'; this.variant = o.variant || 0;
      this.skill = U.clamp(o.skill === undefined ? 1 : o.skill, 0, 3); this.sk = SKILL[Math.round(this.skill)]; this.maxHp = o.maxHp || 100; this.hp = this.maxHp; this.alive = false; this.main = o.wep || 'corvus'; this.wep = this.main;
      this.x = 0; this.y = -50; this.z = 0; this.vx = this.vy = this.vz = 0; this.yaw = 0; this.pitch = 0; this.r = 0.33; this.h = 1.8; this.eye = 1.62; this.crouch = 0; this.kills = this.deaths = this.assists = this.score = this.streak = 0; this.spawnProt = 0; this.lastShot = -99; this.blind = 0; this.grounded = true;
      this.D = director(G); this._fr = -1; this.no = botN++; this.con = []; this.state = 'idle'; this.reloading = false; this.flag = -1;
      this.body = new BW.Soldier(G.R && G.R.scene, this.team, this.variant); this.body.setGun(this.wep); if (this.body.group) this.body.group.visible = false;
      this.po = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, twist: 0, vx: 0, vz: 0, crouch: 0, aim: 0, reload: -1, air: false, sprint: false, throwP: -1, melee: 0 };
      this.walk = this.kind === 'heavy' ? 2.7 : this.kind === 'rusher' ? 4.9 : 4.3; this.run = this.kind === 'heavy' ? 3.4 : this.kind === 'rusher' ? 6.9 : 6.3;
      this.reset();
    }
    reset() {
      const t = this.D.t; this.vyaw = this.vpit = 0; this.byaw = this.yaw; this.turning = false; this.ex = this.ey = 0; this.rcP = this.rcY = 0; this.visT = t + rnd() * 0.1; this.lastSense = t; this.thinkT = t + rnd() * 0.2; this.alert = 0; this.hurtT = -99; this.hurtN = 0; this.healT = -99;
      this.tg = null; this.path = null; this.pi = 0; this.go = 0; this.spd = 0; this.sprint = false; this.wantSprint = false; this.wantCr = 0; this.ads = 0; this.face = 0; this.lookX = this.lookY = this.lookZ = 0; this.raise = 0; this.st = 'idle'; this.stT = t; this.fm = ''; this.fmT = 0; this.redo = false; this.cover = null; this.pkUp = false; this.pkT = 0; this.pkN = 0; this.pkx = this.pkz = 0;
      this.nextShot = 0; this.burst = 0; this.burstN = 0; this.firstShot = true; this.relT = -1; this.relDur = 1; this.swapT = 0; this.throwT = -1; this.thrown = false; this.nadeKind = null; this.meleeT = -1; this.meleeCd = 0; this.meleeHit = false; this.sdir = rnd() < 0.5 ? -1 : 1; this.sT = 0; this.jumpT = 0;
      this.glT = t + 1 + rnd() * 3; this.gl = 0; this.glEnd = 0; this.stepD = 0; this.visY = this.y; this.stX = this.x; this.stZ = this.z; this.stT0 = t; this.stN = 0; this.side = 0; this.sideT = 0; this.idX = this.x; this.idZ = this.z; this.idT = t; this.gT = -99; this.gs = -1; this.gHold = 0; this.wait = 0; this.ls = 0; this.lsT = 0; this.supUntil = 0; this.vecX = this.vecZ = 0; this.escT = 0; this.arrived = false; this.pathT = -9; this.pgx = 1e9; this.pgz = 0; this.pgy = 0; this.scanT = 0; this.scan = 0; this.noRetreat = 0; this.airT = 0; this.jump = 0; this.hop = 0; this.wantFire = false; this.swX = this.swZ = 0; this.stTv = t; this.heat = 0; this.over = false; this.post = null; this.mwait = 0; this.offN = 0; this.denT = this.den0 = -99; this.fmS = t; this.covT = t; this.atHead = false; this.sigNow = 0.02; this.onT = 9; this.lastHold = false; this.gcv = null; this.gF = -9; this.ckc = null; this.ckT = 0; this.failN = 0;
    }
    get wd() { return BW.WEAPONS[this.wep]; }

    // ---------------------------------------------------------------- lifecycle
    spawn(p, wep) {
      if (wep) this.main = wep; this.wep = this.main; const w = this.wd; this.x = p.x; this.y = p.y || 0; this.z = p.z; this.yaw = p.yaw || 0; this.pitch = 0; this.vx = this.vy = this.vz = 0; this.grounded = true; this.hp = this.maxHp; this.alive = true; this.blind = 0; this.spawnProt = Math.max(this.spawnProt, 1.0); this.crouch = 0; this.streak = 0; this.hidden = false;
      if (this.body.rag) this.body.endRagdoll(); if (this.body.group) this.body.group.visible = true; this.body.setGun(this.wep); this.ammo = this.mag = w.mag; this.pAmmo = BW.WEAPONS.warden ? BW.WEAPONS.warden.mag : 0; this.reloading = false; this.reset(); for (const c of this.con) if (c) c.reset(c.actor);
      this.nades = this.kind === 'heavy' ? 0 : rnd() < 0.25 + this.sk.nade ? 1 : 0; this.nadeKind = rnd() < 0.78 || this.skill < 1 ? 'frag' : rnd() < 0.65 ? 'flash' : 'smoke';
      this.lane = U.rand(-37, 37); this.buddy = rnd() < 0.34 || this.G.mode === 'survival'; this.climb = rnd() < 0.28; this.aggr = U.clamp(this.sk.push + U.rand(-0.25, 0.3) + (this.kind === 'rusher' ? 0.6 : 0), 0, 1); this.flank = rnd(); this.appr = rnd() * TAU; this.raid = this.G.mode === 'dom' && rnd() < 0.42; if (this.raid) this.lane = rnd() < 0.5 ? U.rand(-36, -20) : U.rand(20, 35); this.sniper = this.kind === 'sniper' || this.main === 'longreach'; this.goLane = 0;
      this.animate(0.016);
    }
    hide() { if (this.body.rag) this.body.endRagdoll(); if (this.body.group) this.body.group.visible = false; this.alive = false; this.hidden = true; }
    dispose() { this.alive = false; this.freeCover(); this.body.dispose && this.body.dispose(); }
    freeCover() { if (this.cover) { if (this.cover.user === this) this.cover.user = null; this.cover = null; } }
    onDeath(attacker, info) {
      if (!this.alive && this.body.rag) return; this.alive = false; this.hp = 0; this.state = 'dead'; this.freeCover(); this.reloading = false; this.hidden = false; this.tg = null; info = info || {};
      const ex = info.explosive; let dx = info.dx || 0, dy = info.dy || 0, dz = info.dz || 0; const l = hyp(dx, dy, dz) || 1; if (!dx && !dz && attacker) { dx = this.x - attacker.x; dz = this.z - attacker.z; const q = hyp(dx, dz) || 1; dx /= q; dz /= q; } else { dx /= l; dy /= l; dz /= l; }
      const w = BW.WEAPONS[info.wep], pw = info.power || (ex ? 8 : info.melee ? 4.5 : w && (w.cls === 'SHOTGUN' || w.cls === 'SNIPER RIFLE') ? 6.5 : 3.6);
      this.body.startRagdoll(this.vx * 0.9, this.vz * 0.9, { x: dx, y: dy + (ex ? 0.55 : 0.05), z: dz, power: pw, h: info.y || this.y + 1.2 }); this.body.updateRagdoll(0, this.G.world);
    }
    onHurt(amount, attacker, info) {
      const t = this.D.t; if (!this.alive) return; this.hurtT = t; this.hurtN = Math.min(2, this.hurtN + amount / 40); this.healT = t + 5; this.alert = 1; const s = this.sk;
      if (this.body.hitReact) this.body.hitReact(info && info.dx || 0, info && info.dz || 0); this.vyaw += U.rand(-1, 1) * 1.6 * (1.2 - this.skill * 0.22); this.vpit += U.rand(0.2, 1) * 1.1 * (1.2 - this.skill * 0.22);
      if (attacker && attacker !== this && attacker.team !== this.team && attacker.alive) {
        const c = this.contact(attacker); if (!c.vis) { const d = hyp(attacker.x - this.x, attacker.z - this.z), e = 0.6 + d * 0.12; c.x = attacker.x + U.rand(-e, e); c.y = attacker.y; c.z = attacker.z + U.rand(-e, e); c.t = t; c.heard = t; c.aw = Math.max(c.aw, 0.55 + s.det * 0.15); }
        c.hurtMe = t; this.thinkT = Math.min(this.thinkT, t + s.react * 0.45);
      }
      if (this.st === 'post' || this.fm === 'cover') this.redo = true;
    }
    hear(x, y, z, actor, kind) {
      if (!this.alive || !actor || actor === this) return; const t = this.D.t, d = hyp(x - this.x, z - this.z);
      if (kind === 'boom') { this.alert = Math.max(this.alert, 0.6); return; }
      if (actor.team === this.team) { if (kind === 'shot' && d < 30) this.alert = Math.max(this.alert, 0.45); return; }
      if (kind === 'step' && (d > 13 * this.sk.hear || rnd() > 0.35 + this.sk.hear * 0.3)) return;
      const c = this.contact(actor); if (c.vis || (c.seen && t - c.t < 0.7)) return; const e = kind === 'shot' ? 0.6 + d * 0.13 : 0.4 + d * 0.1;
      if (t - c.heard > 7) c.care = d < 15 || rnd() < (this.G.mode === 'survival' ? 0.8 : 0.5);
      if (t - c.heard < 0.5) { c.heard = t; return; }
      c.x = x + U.rand(-e, e); c.y = y; c.z = z + U.rand(-e, e); c.vx = c.vz = 0; c.t = t; c.heard = t; c.checked = 0; c.aw = Math.min(0.75, c.aw + (kind === 'shot' ? 0.3 : 0.22)); this.alert = Math.max(this.alert, kind === 'shot' && d < 45 ? 0.85 : 0.6);
    }
    contact(a) { const s = this.D.slot(a); let c = this.con[s]; if (!c) c = this.con[s] = new Contact(a); else if (c.actor !== a) c.reset(a); return c; }

    // ---------------------------------------------------------------- main update
    update(dt) {
      if (dt > 0.1) dt = 0.1; const G = this.G, D = this.D; D.tick(this, dt); const t = D.t;
      if (!this.alive) { if (this.body.rag && !this.hidden) this.body.updateRagdoll(dt, G.world); return; }
      if (this.blind > 0) this.blind -= dt; if (this.spawnProt > 0) this.spawnProt -= dt; this.alert = Math.max(0, this.alert - dt * 0.07); this.hurtN = Math.max(0, this.hurtN - dt * 1.6); this.meleeCd -= dt; this.raise = Math.max(0, this.raise - dt);
      if (this.hp < this.maxHp && t > this.healT && this.kind !== 'heavy') this.hp = Math.min(this.maxHp, this.hp + 38 * dt);
      const play = !this.freeze && (G.playing !== false || !!G.attract);
      if (play) { if (t >= this.visT) this.sense(t); if (t >= this.thinkT) { this.thinkT = t + 0.13 + rnd() * 0.06; this.think(t); } } else { this.go = 0; this.wantSprint = false; this.wantFire = false; this.ads = 0; }
      this.work(dt, t); this.aim(dt, t); if (play) this.shoot(dt, t); this.move(dt, t); this.animate(dt);
    }

    // ---------------------------------------------------------------- senses
    los(ax, ay, az, bx, by, bz) { this.D.stat.rays++; if (!this.G.world.clear(ax, ay, az, bx, by, bz, F.SIGHT)) return false; const X = BW.FX; return !(X && X.smokeBlocks && X.smokeBlocks(ax, ay, az, bx, by, bz)); }
    sense(t) {
      const el = Math.min(0.3, t - this.lastSense); this.lastSense = t; this.visT = t + (this.tg && this.tg.vis ? 0.06 : 0.1) + rnd() * 0.03; const s = this.sk, foes = this.D.foes[this.team], ex = this.x, ey = this.y + this.eye, ez = this.z, scoped = this.sniper && this.wep !== 'warden';
      const cone = scoped && this.ads ? 0.6 : 1.02, blind = this.blind > 0.25;
      for (let i = 0; i < foes.length; i++) {
        const a = foes[i], dx = a.x - ex, dz = a.z - ez, dy = a.y + 1.2 - ey, d = Math.sqrt(dx * dx + dz * dz + dy * dy), c = this.contact(a); let vis = false;
        if (d < 110 && !blind) {
          const ang = Math.abs(U.angDiff(this.yaw, yawTo(dx, dz))), lim = c.vis ? 1.35 : d < 13 ? 1.6 : cone;
          if (ang < lim) {
            const ah = a.h || 1.8, hy = a.y + (a.eye || 1.62), cy = a.y + ah * 0.70;
            // chest and head, plus one shoulder / hip on alternating ticks
            const chest = this.los(ex, ey, ez, a.x, cy, a.z), head = (chest && !c.seen) || this.los(ex, ey, ez, a.x, hy, a.z); let some = chest || head;
            if (!some && (c.seen || d < 40)) { c.n++; const q = (c.n & 1 ? 0.24 : -0.24) / (d || 1); some = this.los(ex, ey, ez, a.x - dz * q, a.y + ah * (c.n & 2 ? 0.62 : 0.35), a.z + dx * q) && c.seen; }
            c.chest = chest; c.head = head; vis = chest || head || (some && c.vis);
            if (vis) {
              if (c.aw < 1) {
                const sp = hyp(a.vx || 0, a.vz || 0), k = (d < 10 ? 7 : 0.7 + 5 * Math.pow(Math.max(0, 1 - d / 105), 1.6)) * (ang < 0.28 ? 1.35 : ang < 0.62 ? 1 : ang < 1.0 ? 0.55 : 0.28) * Math.min(1.5, 0.62 + sp * 0.13) * ((a.crouch || 0) > 0.5 ? 0.65 : 1) * (Math.abs(this.G.time - a.lastShot) < 0.7 ? 2.4 : 1) * (chest ? 1 : 0.6) * (0.75 + this.alert * 0.7) * (t - c.t < 4 ? 1.7 : 1) * (scoped && this.ads ? 1.5 : 1);
                c.aw += k * s.det * el;
                if (c.aw >= 1) this.spotted(c, d, ang, t);
                else if (c.aw > 0.4) { c.x = a.x; c.y = a.y; c.z = a.z; c.t = t; c.heard = t; }
              } else if (!c.seen) this.spotted(c, d, ang, t);
            }
          }
        }
        if (vis && c.seen) {
          if (!c.vis) { c.since = t; if (t - c.t > 1.2) { c.react = t + s.react * U.rand(0.45, 0.8); c.px = a.x; c.py = a.y; c.pz = a.z; c.pvx = c.pvz = 0; } else c.react = Math.max(c.react, t + s.react * 0.3); }
          c.vis = true; c.x = a.x; c.y = a.y; c.z = a.z; c.vx = a.vx || 0; c.vz = a.vz || 0; c.h = a.h || 1.8; c.t = t; c.checked = 0;
        } else {
          if (c.vis && c.seen) { // just lost: guess a short way ahead
            const nx = c.x + c.vx * 0.45, nz = c.z + c.vz * 0.45; if (nodeAt(this.D.M, nx, c.y, nz, 0.7) >= 0) { c.x = nx; c.z = nz; }
          }
          c.vis = false; if (!vis) { c.chest = c.head = false; if (c.aw < 1) c.aw = Math.max(0, c.aw - 0.35 * el); }
          if (c.seen && t - c.t > 1.0 && c.t > 0) { // looking straight at the remembered place and nobody is there
            const lx = c.x - ex, lz = c.z - ez, ld = hyp(lx, lz); if (ld < 28 && Math.abs(U.angDiff(this.yaw, yawTo(lx, lz))) < 0.7 && (ld < 1.5 || this.los(ex, ey, ez, c.x, c.y + 1.0, c.z))) { c.checked += el; if (c.checked > 0.9) this.forget(c); }
          }
          if (c.seen && t - c.t > (this.sniper ? 14 : 10)) this.forget(c);
        }
      }
      for (let i = 0; i < this.con.length; i++) { const c = this.con[i]; if (c && !c.actor.alive && (c.seen || c.aw > 0)) { const o = c.actor; if (this.tg === c) this.tg = null; c.reset(o); } }
    }
    forget(c) { c.seen = false; c.vis = false; c.aw = 0.25; c.heard = -99; if (this.tg === c) { this.tg = null; this.gT = -99; } }
    spotted(c, d, ang, t) {
      const s = this.sk, a = c.actor; c.aw = 1; if (c.seen) return; c.seen = true; c.since = t; c.react = t + s.react * U.rand(0.8, 1.3) * (1 - 0.35 * this.alert) + (d > 45 ? 0.08 : 0) + ang * 0.05; c.px = a.x; c.py = a.y; c.pz = a.z; c.pvx = (a.vx || 0) * 0.3; c.pvz = (a.vz || 0) * 0.3; this.alert = 1; this.ex = U.gauss() * 2.4 * DEG; this.ey = U.gauss() * 1.6 * DEG;
      if (t - c.eng > 5 && a.isPlayer) c.opener = s.opener; c.eng = t; this.thinkT = Math.min(this.thinkT, t + 0.02);
      // call it out to team-mates close by
      const M = this.D.foes[1 - this.team]; for (let i = 0; i < M.length; i++) { const m = M[i]; if (m === this || !m.isBot || hyp(m.x - this.x, m.z - this.z) > 26) continue; const q = m.contact(a); if (q.seen && t - q.t < 2) continue; q.x = a.x + U.rand(-2, 2); q.y = a.y; q.z = a.z + U.rand(-2, 2); q.t = t; q.heard = t; q.checked = 0; q.aw = Math.max(q.aw, 0.45); m.alert = Math.max(m.alert, 0.8); }
    }

    // ---------------------------------------------------------------- decisions
    set(st) { if (this.st !== st) { this.st = st; this.stT = this.D.t; this.state = st; if (st !== 'fight' && st !== 'lost') this.freeCover(); this.arrived = false; } }
    pickTarget(t) {
      let best = null, bv = -1e9;
      for (let i = 0; i < this.con.length; i++) {
        const c = this.con[i]; if (!c || !c.seen || !c.actor.alive || c.actor.team === this.team) continue; const d = hyp(c.x - this.x, c.z - this.z, (c.y - this.y) * 1.5);
        let v = -d / 24 + (c.vis ? 2.6 : -(t - c.t) * 0.35) + (t - c.hurtMe < 2.5 ? 1.1 : 0) + (c === this.tg ? 0.7 : 0) + (c.actor.hp < 45 ? 0.35 : 0) - Math.abs(U.angDiff(this.yaw, yawTo(c.x - this.x, c.z - this.z))) * 0.35;
        if (c.actor.spawnProt > 0) v -= 1.2; if (c.actor.isPlayer && this.D.holders(this) >= this.sk.slots) v -= 0.8; if (v > bv) { bv = v; best = c; }
      }
      return best;
    }
    pickHeard(t) {
      let best = null, bv = -1e9;
      for (let i = 0; i < this.con.length; i++) { const c = this.con[i]; if (!c || c.seen || !c.actor.alive || t - c.heard > 6 || c.checked > 1 || (!c.care && t - c.hurtMe > 4)) continue; const d = hyp(c.x - this.x, c.z - this.z); if (d > (this.busy ? 13 : 42)) continue; const v = -d / 15 - (t - c.heard) * 0.4 + (t - c.hurtMe < 3 ? 3 : 0); if (v > bv) { bv = v; best = c; } }
      return best;
    }
    think(t) {
      this.busy = this.G.mode === 'dom' && this.raid && this.flag >= 0 && this.G.flags[this.flag] && this.G.flags[this.flag].owner === 1 - this.team; // on a flag run: ignore distant noise
      if (this.st === 'evade') { if (t < this.escT) return; this.set('idle'); }
      if (this.dodgeNade(t)) return;
      if (this.blind > 0.3) { this.set('blind'); this.go = 2; this.spd = 2; this.vecX = Math.cos(this.no + t); this.vecZ = Math.sin(this.no + t); this.wantSprint = false; this.wantCr = 0; this.ads = 0; return; }
      // never stand around for ever
      if (hyp(this.x - this.idX, this.z - this.idZ) > 3) { this.idX = this.x; this.idZ = this.z; this.idT = t; }
      const c = this.pickTarget(t); if (c !== this.tg) { this.tg = c; this.redo = true; }
      if (c) {
        const d = hyp(c.x - this.x, c.z - this.z);
        if (c.vis || t - c.t < 0.45 || (this.st === 'fight' && this.fm === 'cover' && this.cover && !this.pkUp && t - c.t < 4.5) || ((this.fm === 'retreat' || this.fm === 'flank') && this.st === 'fight' && t < this.fmT)) this.fight(c, d, t); else this.lost(c, d, t);
        return;
      }
      const h = this.pickHeard(t); if (h) { this.investigate(h, t); return; }
      this.face = 0; if (this.tryReload(t, 0.6)) { } this.objective(t);
    }

    // --- combat
    fight(c, d, t) {
      const s = this.sk, w = this.wd, R = RANGE[this.wep] || RANGE.corvus, heavy = this.kind === 'heavy', rush = this.kind === 'rusher', a = c.actor, frac = this.hp / this.maxHp;
      if (this.st !== 'fight') { this.set('fight'); this.redo = true; this.fm = ''; this.fmS = t; }
      this.face = 1; this.wantSprint = false; this.ls = 0;
      if (this.wep === 'longreach' && d < 9 && c.vis && this.pAmmo > 0) this.swap('warden');
      else if (this.wep === 'warden' && this.main === 'longreach' && d > 16 && !this.reloading) this.swap(this.main);
      // empty: sidearm or cover
      if (this.ammo <= 0 && !this.reloading) {
        if (this.wep !== 'warden' && this.pAmmo > 0 && d < 17 && c.vis && !heavy && rnd() < s.side) this.swap('warden');
        else { if (this.fm !== 'retreat' && d > 5 && !heavy && this.takeCover(c, 1, 12)) { this.fm = 'retreat'; this.fmS = t; this.fmT = t + 6; } this.tryReload(t, 1); }
      }
      if (!heavy && this.fm !== 'retreat' && frac < s.flee + (rush ? -0.15 : 0) && t - this.hurtT < 1.5 && d > 5.5 && t > this.noRetreat && !(a.hp < this.hp * 0.8 && d < 14 && rnd() < s.push)) {
        this.noRetreat = t + 3; if (this.takeCover(c, 1, 16)) { this.fm = 'retreat'; this.fmS = t; this.fmT = t + 7; }
      }
      if (this.fm === 'retreat') {
        const safe = !this.arrived ? 0 : 1; this.wantSprint = !safe && this.pathLeft() > 3.5 && !this.reloading; this.spd = this.wantSprint ? this.run : this.walk; this.face = this.wantSprint ? 0 : 1; this.ads = safe;
        if (safe) { this.go = 0; this.wantCr = this.cover && !(this.cover.hi & bit8(c.x - this.x, c.z - this.z)) ? 1 : 0; this.tryReload(t, 0.7); if (c.vis && t - this.stTv > 0.4 && d < 30) { if (this.ammo > 0 && !this.reloading) { this.redo = true; this.fm = ''; } else if (t > this.noRetreat) { this.noRetreat = t + 1.5; this.takeCover(c, 1, 14); } } }
        else this.stTv = t;
        if ((safe && this.hp > this.maxHp * 0.8 && !this.reloading) || t > this.fmT) { this.fm = ''; this.redo = true; } else return;
      }
      if (t > this.fmT || this.redo) this.choose(c, d, t, R, frac);
      const mid = (R[0] + R[1]) * 0.5;
      switch (this.fm) {
        case 'cover': this.atCover(c, d, t); break;
        case 'push': case 'advance': {
          if (d < Math.max(R[0] + 0.5, this.fm === 'push' ? Math.max(3.2, R[0] + 1) : Math.min(R[1] * 0.8, 24)) && c.vis) { this.fm = 'strafe'; this.fmT = t + U.rand(1, 2.4); break; }
          this.goTo(c.x, c.y, c.z, 2.0, t, 0); this.go = 1; this.wantCr = 0; const hot = c.vis && d < R[1] * 1.5; this.ads = hot && d > 6 && this.fm === 'advance' ? 1 : hot && d > 11 ? 1 : 0; this.spd = this.ads ? this.walk * 0.72 : this.walk * 1.08;
          if (!hot || (rush && d > 9)) { this.wantSprint = this.pathLeft() > 5; if (this.wantSprint) this.spd = this.run; } break;
        }
        case 'flank': this.goTo(c.x, c.y, c.z, 5, t, 1, false, c.x, c.z); this.go = 1; this.wantCr = 0; this.ads = 0; this.spd = this.walk; this.wantSprint = !c.vis && this.pathLeft() > 8; if (this.wantSprint) { this.spd = this.run; this.face = 0; } break;
        case 'flag': this.domGoal(t, true); this.face = 1; this.ads = 1; this.spd = this.walk * 0.75; if (this.arrived) this.fmT = 0; break;
        case 'hold': this.go = 0; this.ads = 1; this.wantCr = d > 14 && (this.no + (t / 3 | 0)) % 2 ? 1 : 0; break;
        default: { // strafe
          this.go = 2; const cl = d < 7; this.ads = cl ? (this.skill > 1 && d > 4 ? 1 : 0) : 1; this.spd = heavy ? 1.6 : this.ads ? this.walk * 0.66 : this.walk * 0.95; this.wantCr = 0;
          if (t > this.sT) { this.sT = t + U.rand(0.4, 1.25) * (1.5 - s.strafe * 0.5); this.sdir = rnd() < 0.72 ? -this.sdir : this.sdir; this.hop = rnd(); if (rnd() > s.strafe) this.sdir = 0; else if (!this.sdir) this.sdir = U.randSign(); }
          const dx = (c.x - this.x) / (d || 1), dz = (c.z - this.z) / (d || 1); let f = d < R[0] ? -0.8 : d > R[1] ? 0.75 : d > mid ? 0.28 : -0.05; if (rush) f = d > 5 ? 0.8 : d < 3 ? -0.6 : 0;
          this.vecX = -dz * this.sdir + dx * f; this.vecZ = dx * this.sdir + dz * f;
          if (this.G.mode === 'dom' && this.duty()) { const g = this.G.flags[this.flag], gx = g.x - this.x, gz = g.z - this.z, gd = hyp(gx, gz); if (gd > (g.r || 5) * 0.65 && gd < (g.r || 5) + 6) { this.vecX += gx / gd * 0.9; this.vecZ += gz / gd * 0.9; } }
          if (!this.sdir && d > 12 && s.cover > 0.3 && !rush && !heavy) this.wantCr = 1;
          if (cl && this.skill >= 2 && this.hop > 0.90 && t > this.jumpT && this.grounded) { this.jumpT = t + 2.5; this.hop = 0; this.jump = 5.2; }
        }
      }
      if (d < 2.15 && c.vis && Math.abs(a.y - this.y) < 1.2 && t > c.react) { this.mwait += 0.16; if (this.meleeCd <= 0 && this.mwait > (a.isPlayer ? 0.3 + s.react : 0.1)) { this.mwait = 0; this.startMelee(); } } else this.mwait = 0;
      if (c.vis && this.nades && this.throwT < 0 && d > 13 && d < 30 && t > this.D.nadeT[this.team] && rnd() < 0.02 * s.nade && this.D.near(1 - this.team, c.x, c.z, 6) >= 2) this.prepNade(c, t);
      if (t - this.idT > 9 && this.fm !== 'strafe') { this.idT = t; this.redo = true; this.fm = 'push'; this.fmT = t + 3; this.freeCover(); this.redo = false; }
    }
    choose(c, d, t, R, frac) {
      const s = this.sk, r = rnd(), a = c.actor; this.redo = false; this.fmS = t; const was = this.fm; this.fm = ''; this.freeCover();
      const weak = (a.hp < 45 && t - c.hitT < 3) || (a.reloading && d < 25);
      if (this.kind === 'heavy') { this.fm = d > 26 ? 'advance' : 'strafe'; this.fmT = t + U.rand(1.5, 3); return; }
      if (this.kind === 'rusher') { this.fm = d > 4 ? 'push' : 'strafe'; this.fmT = t + U.rand(0.8, 1.6); return; }
      if (this.wep === 'longreach') { if (d > 14 && r < 0.6 && this.takeCover(c, 0, 9)) { this.fm = 'cover'; this.fmT = t + 9; } else { this.fm = d > 18 ? 'hold' : 'strafe'; this.fmT = t + U.rand(1.5, 3); } return; }
      if (t - this.denT < 0.8 && d > 8) { if (r < 0.6 && this.takeCover(c, 0, 10)) { this.fm = 'cover'; this.fmT = t + 5; return; } if (r > 0.3) { this.fm = 'flank'; this.fmT = t + U.rand(2, 4); this.path = null; return; } }
      if (weak && r < this.aggr && d > 4) { this.fm = 'push'; this.fmT = t + U.rand(1.6, 2.8); return; }
      if (d > R[1] * 1.15) { if (r < 0.45 && this.takeCover(c, 0, 10)) { this.fm = 'cover'; this.fmT = t + 7; } else { this.fm = 'advance'; this.fmT = t + U.rand(1.5, 3); } return; }
      if (d > 7.5 && was !== 'cover' && r < s.cover + (frac < 0.6 ? 0.25 : 0) && this.takeCover(c, 0, 8)) { this.fm = 'cover'; this.fmT = t + U.rand(6, 9); return; }
      if (d > R[0] + 2 && rnd() < this.aggr * 0.5) { this.fm = d > R[1] * 0.7 ? 'advance' : 'push'; this.fmT = t + U.rand(1, 2.2); return; }
      if (this.G.mode === 'dom' && d > 10 && this.duty() && rnd() < 0.55) { const f = this.G.flags[this.flag]; if (hyp(f.x - this.x, f.z - this.z) > (f.r || 5) * 0.8) { this.fm = 'flag'; this.fmT = t + U.rand(2, 3.5); this.gT = -99; return; } }
      this.fm = 'strafe'; this.fmT = t + U.rand(1.4, 3.2);
    }
    // Evaluate cover near the bot. mode 0: a place to fight from, 1: a place to hide.
    takeCover(c, mode, maxR) {
      const M = this.D.M, cv = this.G.nav.covers, x = this.x, z = this.z, tx = c.x, tz = c.z, ty = c.y + 1.5, td = hyp(tx - x, tz - z), B = M.cb; let n = 0;
      const i0 = U.clamp(Math.floor((x - maxR + 62) / B), 0, M.cw - 1), i1 = U.clamp(Math.floor((x + maxR + 62) / B), 0, M.cw - 1), j0 = U.clamp(Math.floor((z - maxR + 44) / B), 0, M.ch - 1), j1 = U.clamp(Math.floor((z + maxR + 44) / B), 0, M.ch - 1), fl = this.G.mode === 'dom' && this.flag >= 0 ? this.G.flags[this.flag] : null, inFl = fl && hyp(fl.x - x, fl.z - z) < (fl.r || 5) + 1;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const q = j * M.cw + i;
        for (let e = M.cstart[q]; e < M.cstart[q + 1]; e++) {
          const o = cv[M.cidx[e]], dx = o.x - x, dz = o.z - z, d = hyp(dx, dz); if (d > maxR || Math.abs(o.y - this.y) > 2.2 || (o.user && o.user !== this && o.user.alive)) continue;
          const ex = tx - o.x, ez = tz - o.z, ed = hyp(ex, ez); if (ed < 5) continue; const b = bit8(ex, ez), lo = o.lo & b, hi = o.hi & b; if (!lo) continue;
          let v = -d * 0.16 + (hi ? (mode ? 0.8 : -0.25) : 0.3) + rnd() * 0.35 - Math.abs(o.y - this.y) * 0.4; if (mode) v += U.clamp((ed - td) * 0.09, -1.2, 0.9); else v -= Math.abs(ed - U.clamp(td, 9, 32)) * 0.05;
          if (!(o.lo & b << 1 & 255) && !(o.lo & b >> 1)) v -= 0.3; if (inFl && hyp(o.x - fl.x, o.z - fl.z) > (fl.r || 5)) v -= 1.0;
          let p = n < 8 ? n++ : 7; if (p === 7 && n === 8 && candS[7] >= v && candI[7] !== -1 && e !== M.cstart[q]) continue; while (p > 0 && candS[p - 1] < v) { candS[p] = candS[p - 1]; candI[p] = candI[p - 1]; p--; } candS[p] = v; candI[p] = M.cidx[e];
        }
      }
      for (let i = 0; i < n && i < 5; i++) {
        const o = cv[candI[i]], ex = tx - o.x, ez = tz - o.z, ed = hyp(ex, ez), b = bit8(ex, ez), hi = o.hi & b;
        if (this.los(o.x, o.y + (hi ? 1.5 : 0.85), o.z, tx, ty, tz)) continue; // not hidden at all
        let px = o.x, pz = o.z, ok = mode === 1;
        if (!ok) {
          if (!hi) ok = this.los(o.x, o.y + 1.58, o.z, tx, ty, tz);
          else for (let q = 0; q < 4 && !ok; q++) { const sd = (q & 1 ? 1 : -1) * (q < 2 ? 0.8 : 1.25) * (rnd() < 0.5 ? 1 : -1), qx = o.x - ez / ed * sd, qz = o.z + ex / ed * sd; if (nodeAt(M, qx, o.y, qz, 0.5) >= 0 && this.los(qx, o.y + 1.58, qz, tx, ty, tz)) { ok = true; px = qx; pz = qz; } }
        }
        if (!ok) continue;
        this.path = null; if (!this.goTo(o.x, o.y, o.z, 9, this.D.t, 0, true)) return false; if (this.pathLeft() > maxR * 1.9) { this.path = null; continue; }
        this.freeCover(); this.cover = o; o.user = this; this.pkx = px; this.pkz = pz; this.pkHi = !!hi; this.pkUp = false; this.pkN = 0; this.pkT = this.D.t + U.rand(0.1, 0.5); this.arrived = false; this.go = 1; this.covT = this.D.t; return true;
      }
      return false;
    }
    atCover(c, d, t) {
      const o = this.cover; if (!o) { this.redo = true; return; }
      if (!this.arrived) { this.go = 1; const l = this.pathLeft(); this.wantSprint = l > 5 && !c.vis; this.spd = this.wantSprint ? this.run : this.walk; this.ads = c.vis && l < 4 ? 1 : 0; this.wantCr = 0; this.pkT = t + U.rand(0, 0.35); if (t - this.covT > 5) this.redo = true; return; }
      this.go = 3; this.spd = this.walk * 0.8; this.ads = 1;
      if (this.pkUp) {
        this.swX = this.pkx; this.swZ = this.pkz; this.wantCr = 0;
        if (t > this.pkT || (t - this.hurtT < 0.2 && t > this.pkT - 1.4) || (this.ammo <= 0)) { this.pkUp = false; this.pkT = t + U.rand(0.45, 1.25) * this.sk.pause; if (!c.vis && t - c.t > 1.4) this.redo = true; }
      } else {
        this.swX = o.x; this.swZ = o.z; this.wantCr = this.pkHi ? 0 : 1; this.tryReload(t, 0.4);
        if (t > this.pkT && !this.reloading && (this.hp > this.maxHp * 0.45 || t > this.fmT)) { this.pkUp = true; this.pkN++; this.pkT = t + U.rand(1.3, 2.8); if (this.pkN > 3 + this.skill * 0.5) { this.redo = true; } }
      }
    }

    // --- target out of sight
    lost(c, d, t) {
      const s = this.sk, age = t - c.t; if (this.st !== 'lost') { this.set('lost'); this.ls = 0; this.lsT = t; this.freeCover(); }
      this.face = 1; this.wantSprint = false; const rush = this.kind === 'rusher', heavy = this.kind === 'heavy';
      if (this.ls === 0) { // first reaction
        this.go = 2; this.vecX = this.vecZ = 0; this.spd = 0; this.ads = 1; this.wantCr = 0; this.ls = 1; this.lsT = t + U.rand(0.35, 0.9);
        if (this.nades && t > this.D.nadeT[this.team] && d > 9 && d < 32 && rnd() < s.nade && this.prepNade(c, t)) { this.lsT = t + 1.6; return; }
        if ((rnd() < s.supp || heavy) && this.ammo > this.mag * 0.3 && this.lineTo(c)) { this.supUntil = t + U.rand(0.5, 1.3) * (heavy ? 2 : 1); this.lsT = this.supUntil + 0.15; }
        return;
      }
      if (this.ls === 1) { if (t < this.lsT) return; this.ls = 2; this.supUntil = 0; const r = rnd(); this.lp = this.sniper ? (r < 0.65 ? 2 : 1) : rush ? 0 : r < s.flank && d > 9 ? 1 : r < s.flank + 0.18 && d > 8 ? 2 : 0; this.lsT = t + (this.lp === 2 ? U.rand(1.2, 3) : 9); this.path = null; }
      if (this.tryReload(t, 0.55) && d < 25 && !rush && this.ls === 2 && this.lp === 0 && !this.cover && rnd() < s.cover) { if (this.takeCover(c, 1, 7)) { this.ls = 3; this.lsT = t + 4; } }
      if (this.ls === 3) { this.go = 1; this.spd = this.walk; this.ads = this.arrived ? 1 : 0; if (this.arrived) this.wantCr = this.pkHi ? 0 : 1; if ((!this.reloading && this.arrived) || t > this.lsT) { this.ls = 2; this.lp = 0; this.lsT = t + 9; this.freeCover(); this.path = null; } return; }
      if (this.ls === 2 && this.duty()) { this.domGoal(t, true); return; }
      if (this.lp === 2) { this.go = 0; this.ads = 1; this.wantCr = d > 12 ? 1 : 0; if (t > this.lsT) { this.lp = rnd() < 0.5 ? 1 : 0; this.lsT = t + 9; } return; }
      // push or flank towards the last known position
      const near = d < 14; this.goTo(c.x, c.y, c.z, 6, t, this.lp === 1 ? 1 : 0, false, c.x, c.z); this.go = 1; this.wantCr = 0; const l = this.pathLeft();
      this.wantSprint = !this.reloading && (this.lp === 1 ? l > 12 : l > 16 || (rush && l > 7)); this.ads = near && !this.wantSprint ? 1 : 0; this.spd = this.wantSprint ? this.run : near && !rush ? this.walk * 0.74 : this.walk; if (this.wantSprint) this.face = 0; else if (this.lp === 1 && l > 14) this.face = 0;
      if (d < 2.2 || (this.arrived && age > 1) || t > this.lsT) { const vx = c.vx, vz = c.vz, sp = hyp(vx, vz); this.forget(c); if (sp > 1 && rnd() < 0.7) this.guess(c.x + vx / sp * 9, c.y, c.z + vz / sp * 9, t); }
    }
    guess(x, y, z, t) { const k = this.G.nav.nearest(x, y, z, 6); if (k < 0) return; this.gx = this.G.nav.x[k]; this.gy = this.G.nav.y[k]; this.gz = this.G.nav.z[k]; this.gT = t; this.gHold = 0; this.gs = -1; this.path = null; this.set('roam'); }
    // On or near a flag that still needs work: fight, but do not run off.
    duty() { const G = this.G; if (G.mode !== 'dom' || this.flag < 0 || !G.flags[this.flag]) return false; const f = G.flags[this.flag]; return hyp(f.x - this.x, f.z - this.z) < (f.r || 5) + 13 && (f.owner !== this.team || f.contested || (f.capTeam === 1 - this.team && f.prog > 0)); }
    // Does a shot towards the remembered position end close to it?
    lineTo(c) { const ex = this.x, ey = this.y + this.eye, ez = this.z, dx = c.x - ex, dy = c.y + 1.1 - ey, dz = c.z - ez, d = hyp(dx, dy, dz) || 1, h = this.G.world.raycast(ex, ey, ez, dx / d, dy / d, dz / d, d, F.SHOT, hitA); this.D.stat.rays++; return !h || d - h.t < 2.6; }
    investigate(c, t) {
      const d = hyp(c.x - this.x, c.z - this.z); if (this.st !== 'check' || this.ckc !== c) { this.set('check'); this.ckc = c; this.path = null; this.ckT = t + this.sk.react * U.rand(0.5, 1); }
      const obj = this.G.mode === 'dom' && this.flag >= 0; this.face = t > this.ckT ? 2 : 0; this.lookX = c.x; this.lookY = c.y + 1.3; this.lookZ = c.z; this.tryReload(t, 0.4);
      if (t - c.hurtMe < 1.2 && this.kind !== 'heavy' && !this.cover && this.hp < this.maxHp * 0.6 && t > this.noRetreat) { this.noRetreat = t + 4; if (this.takeCover(c, 1, 9)) { this.gHold = 0; } }
      if (this.cover && this.st === 'check') { this.go = 1; this.spd = this.walk; this.wantSprint = !this.arrived && this.pathLeft() > 4; if (this.wantSprint) { this.spd = this.run; this.face = 0; } this.ads = this.arrived ? 1 : 0; this.wantCr = this.arrived && !this.pkHi ? 1 : 0; if (this.arrived && this.hp > this.maxHp * 0.75) this.freeCover(); return; }
      if (obj && (d > 16 || this.duty())) { this.objective(t, true); return; }
      if (this.st !== 'check') return; this.goTo(c.x, c.y, c.z, 3, t, d > 14 && this.flank < this.sk.flank ? 1 : 0, false, c.x, c.z); this.go = 1; this.wantCr = 0; const l = this.pathLeft(); this.wantSprint = l > 20 && !this.reloading; this.spd = this.wantSprint ? this.run : l > 10 ? this.walk : this.walk * 0.8; if (this.wantSprint) this.face = 0; this.ads = !this.wantSprint && l < 16 ? 1 : 0;
      if (d < 3 || this.arrived || (d < 20 && t > this.ckT + 0.6 && Math.abs(U.angDiff(this.yaw, yawTo(c.x - this.x, c.z - this.z))) < 0.35 && this.los(this.x, this.y + this.eye, this.z, c.x, c.y + 1.2, c.z))) { c.checked += 0.16; if (d < 3 || c.checked > 0.8) { c.checked = 2; c.heard = -99; this.gT = -99; } }
    }

    // --- objectives without contact
    objective(t, keepFace) {
      const G = this.G; if (!keepFace) this.face = 0;
      if (G.mode === 'dom' && G.flags && G.flags.length && this.flag >= 0) return this.domGoal(t, keepFace);
      if (G.mode === 'survival' && G.player && G.player.team !== this.team) return this.sniper ? this.postGoal(t) : this.huntGoal(t);
      if (this.sniper || this.over) return this.postGoal(t); return this.roamGoal(t);
    }
    travel(t, noSprint) {
      this.go = 1; this.wantCr = 0; const l = this.pathLeft(); this.wantSprint = !noSprint && l > 4 && !this.reloading && this.kind !== 'heavy' && t > this.wait; this.spd = this.wantSprint ? this.run : this.walk; this.ads = 0;
      if (this.kind === 'heavy') { this.spd = l > 26 ? this.run : this.walk; this.ads = l < 26 ? 1 : 0; }
    }
    roamGoal(t) {
      if (this.st !== 'roam') { this.set('roam'); if (t - this.gT > 20) this.gT = -99; }
      if (this.gHold > t) { this.go = 0; this.ads = 1; this.scanAround(t); return; }
      if (this.gT < 0 || t - this.gT > 24 || (this.arrived && this.path)) {
        if (this.arrived && this.gT > 0 && rnd() < 0.3 && t - this.idT < 4 && !this.lastHold) { this.lastHold = true; this.gHold = t + U.rand(0.5, 1.8); this.gT = -99; return; }
        this.lastHold = false; if (rnd() < 0.2 && (RANGE[this.main] || RANGE.corvus)[1] > 20 && this.kind === 'normal') { this.over = true; this.gT = -99; return this.postGoal(t); } if (!this.pickRoam(t)) return;
      }
      this.goTo(this.gx, this.gy, this.gz, 30, t, 0); this.travel(t);
    }
    pickRoam(t) {
      const D = this.D, M = D.M, I = D.inf[this.team ? 0 : 1], O = D.inf[this.team], P = this.G.player, bud = this.buddy && P && P.alive && P.team === this.team; let best = -1, bv = -1e9; const mates = D.foes[1 - this.team];
      for (let q = 0; q < 46; q++) {
        const k = rnd() * M.n | 0, d = hyp(M.x[k] - this.x, M.z[k] - this.z); if (d < 9) continue; const e = I[k], up = M.y[k] > 2;
        let v = 1.5 * Math.min(e, 1.15) - 0.5 * Math.max(0, e - 1.6) - d / 62 - 0.28 * O[k] + rnd() * 0.55 - 0.55 * Math.min(1, Math.abs(M.z[k] - this.lane) / 22) + (up ? (this.climb ? 1.0 : -0.1) : 0) - (M.open[k] > 24 ? 0.25 : 0) + (t - M.seen[k] > 25 ? 0.25 : 0);
        for (let i = 0; i < mates.length; i++) { const m = mates[i]; if (m !== this && m.isBot && m.gT > 0 && m.st === 'roam' && hyp(m.gx - M.x[k], m.gz - M.z[k]) < 11) v -= 0.55; }
        if (bud) { const pd = hyp(P.x - M.x[k], P.z - M.z[k]); v += pd < 20 ? 0.9 : -Math.min(1, (pd - 20) / 30); } if (v > bv) { bv = v; best = k; }
      }
      if (best < 0) return false; if (rnd() < 0.3) this.lane = U.rand(-37, 37); this.gx = M.x[best]; this.gy = M.y[best]; this.gz = M.z[best]; this.gs = best; this.gT = t; this.path = null; this.arrived = false; M.seen[best] = t; return true;
    }
    domGoal(t, keepFace) {
      const f = this.G.flags[this.flag], r = f.r || 5, d = hyp(f.x - this.x, f.z - this.z), inside = d < r * 0.92; if (this.st !== 'flag' && !keepFace) { this.set('flag'); this.gT = -99; }
      if (this.gF !== this.flag) { this.gF = this.flag; this.gT = -99; }
      if (this.gT < 0 || (inside && this.arrived && t > this.gHold)) { // a covered spot inside the zone, changed every few seconds
        const M = this.D.M, cv = this.G.nav.covers; let best = null, bv = -1e9; const fy = f.y || 0;
        for (let q = 0; q < 60; q++) { const c = cv[M.cidx[this.covIdx(M, f.x + U.rand(-r, r), f.z + U.rand(-r, r))]]; if (!c) continue; const cd = hyp(c.x - f.x, c.z - f.z); if (cd > r * 0.85 || Math.abs(c.y - fy) > 1.6) continue; let v = rnd() + (c.user && c.user !== this ? -1.5 : 0) - (hyp(c.x - this.x, c.z - this.z) < 1.5 ? 0.6 : 0); const m = this.D.foes[1 - this.team]; for (let i = 0; i < m.length; i++) if (m[i] !== this && hyp(m[i].x - c.x, m[i].z - c.z) < 2.5) v -= 0.7; if (v > bv) { bv = v; best = c; } }
        if (best) { this.gx = best.x; this.gy = best.y; this.gz = best.z; this.gcv = best; } else { const a = rnd() * TAU; const k = this.G.nav.nearest(f.x + Math.cos(a) * r * 0.5, fy, f.z + Math.sin(a) * r * 0.5, 3); this.gx = this.G.nav.x[k]; this.gy = this.G.nav.y[k]; this.gz = this.G.nav.z[k]; this.gcv = null; }
        this.gT = t; this.gHold = t + U.rand(3.5, 7); this.path = null; this.arrived = false;
      }
      this.goTo(this.gx, this.gy, this.gz, 30, t, 0); const fc = this.face; this.travel(t, keepFace || d < r + 3); if (keepFace) { this.face = fc; this.ads = d < 25 ? 1 : 0; }
      if (this.arrived) { this.go = 0; this.ads = 1; this.wantCr = this.gcv && !this.gcv.hi && this.no % 3 !== 0 ? 1 : 0; if (!keepFace) this.scanAround(t); if (f.owner === this.team && !f.contested && t > this.gHold - 2) this.gT = -99; }
    }
    covIdx(M, x, z) { const q = U.clamp(Math.floor((x + 62) / M.cb), 0, M.cw - 1) + U.clamp(Math.floor((z + 44) / M.cb), 0, M.ch - 1) * M.cw, a = M.cstart[q], b = M.cstart[q + 1]; return b > a ? a + (rnd() * (b - a) | 0) : 0; }
    // Survival: close in on the player from an own direction.
    huntGoal(t) {
      const p = this.G.player; if (this.st !== 'hunt') { this.set('hunt'); this.gT = -99; } if (!p || !p.alive) { this.roamGoal(t); this.state = 'hunt'; return; }
      const px = p._rx === undefined ? p.x : p._rx, pz = p._rz === undefined ? p.z : p._rz, d = hyp(px - this.x, pz - this.z), left = this.D.foes[1 - this.team].length;
      if (this.gT < 0 || t - this.gT > (d < 25 ? 5 : 9) || (this.arrived && this.path)) {
        let R = this.kind === 'rusher' || left < 4 ? 0 : d > 34 ? 17 : d > 20 ? 8 : 0; if (this.arrived) R = 0; if (this.gT > 0 && R && rnd() < 0.5) this.appr = wrap(this.appr + U.rand(-0.7, 0.7));
        const k = this.G.nav.nearest(U.clamp(px + Math.cos(this.appr) * R, -59, 59), R ? 0 : p._ry || 0, U.clamp(pz + Math.sin(this.appr) * R, -40, 38.5), 5); if (k >= 0) { this.gx = this.G.nav.x[k]; this.gy = this.G.nav.y[k]; this.gz = this.G.nav.z[k]; }
        this.gT = t; this.path = null; this.arrived = false; this.lane = U.clamp(pz + Math.sin(this.appr) * 22, -36, 37);
      }
      this.goTo(this.gx, this.gy, this.gz, 30, t, 0); this.travel(t, d < 13 && this.kind !== 'rusher'); if (d < 20 && !this.wantSprint) this.ads = 1;
    }
    // Overwatch: chest-high cover with a long view towards the enemy, left again after a while.
    postGoal(t) {
      if (this.st !== 'post') { this.set('post'); this.gT = -99; }
      const D = this.D, PS = D.M.posts, P = this.G.mode === 'survival' ? this.G.player : null;
      if (this.over && !this.sniper && this.arrived && t > this.gHold) { this.over = false; this.gT = -99; return this.roamGoal(t); }
      if (this.gT < 0 || (this.arrived && t > this.gHold) || t - this.gT > 45 || this.redo || !this.post) {
        this.redo = false; const L = D.foes[this.team]; let ex = 0, ez = 0, best = null, bv = -1e9; for (let i = 0; i < L.length; i++) { ex += L[i]._rx; ez += L[i]._rz; } if (L.length) { ex /= L.length; ez /= L.length; } if (P && P.alive) { ex = P._rx; ez = P._rz; }
        for (let q = 0; q < 50 && PS.length; q++) {
          const p = PS[rnd() * PS.length | 0], d = hyp(p.x - this.x, p.z - this.z), dx = ex - p.x, dz = ez - p.z, ed = hyp(dx, dz) || 1; if (d < 5 || ed < 14 || (p.c.user && p.c.user !== this)) continue;
          let v = Math.min(p.l, 60) / 60 + (Math.cos(p.a) * dx + Math.sin(p.a) * dz) / ed * 1.3 - d / (this.sniper ? 75 : 45) - Math.abs(ed - 38) / 45 + (p.y > 2 ? 0.75 : 0) + rnd() * 0.6; if (v < bv) continue;
          if (P && P.alive && this.los(p.x, p.y + 1.55, p.z, ex, P._ry + 1.3, ez)) v += 1.4; if (v > bv) { bv = v; best = p; }
        }
        if (!best) { this.over = false; return this.roamGoal(t); } this.post = best; this.gx = best.x; this.gy = best.y; this.gz = best.z; this.gT = t; this.gHold = 1e9; this.path = null; this.arrived = false;
      }
      this.goTo(this.gx, this.gy, this.gz, 40, t, 0); this.travel(t);
      if (this.arrived) { if (this.gHold > 1e8) this.gHold = t + (this.sniper ? U.rand(8, 15) : U.rand(4, 8)); this.go = 0; this.ads = 1; this.wantCr = 0; this.scanAround(t, this.post); }
    }
    // Look along the long sight lines / towards the likely enemy side.
    scanAround(t, post) {
      this.face = 2; if (t < this.scanT) return; this.scanT = t + U.rand(0.7, 2.0) * (this.sniper ? 1.5 : 1); const L = this.D.foes[this.team]; let ax = 0, az = 0;
      if (L.length) { const a = L[rnd() * L.length | 0]; ax = a._rx - this.x; az = a._rz - this.z; } let best = 0, bv = -1; const a0 = post ? post.a : Math.atan2(az, ax);
      for (let q = 0; q < 5; q++) { const a = a0 + U.gauss() * (q < 3 ? 0.7 : 1.6), h = this.G.world.raycast(this.x, this.y + 1.5, this.z, Math.cos(a), 0, Math.sin(a), 60, F.SIGHT, hitA), l = h ? h.t : 60; this.D.stat.rays++; const v = Math.min(l, 35) + rnd() * 6 - Math.abs(U.angDiff(a0, a)) * 4; if (v > bv) { bv = v; best = a; } }
      this.lookX = this.x + Math.cos(best) * 20; this.lookZ = this.z + Math.sin(best) * 20; this.lookY = this.y + 1.4;
    }

    // --- grenades
    dodgeNade(t) {
      const N = this.G.nades; if (!N || !N.length) return false;
      for (let i = 0; i < N.length; i++) {
        const n = N[i]; if (n.kind !== 'frag' || n.fuse > 2.6) continue; const dx = this.x - n.x, dz = this.z - n.z, d = hyp(dx, dz); if (d > 6.5 || Math.abs(n.y - this.y) > 2.5) continue; if (n._ig === undefined) n._ig = {}; if (n._ig[this.no] === undefined) n._ig[this.no] = rnd() < 0.35 + this.skill * 0.2; if (!n._ig[this.no]) continue;
        if (!this.los(this.x, this.y + this.eye, this.z, n.x, n.y + 0.15, n.z)) continue; let bx = 0, bz = 0, bv = -1; const a0 = Math.atan2(dz, dx);
        for (let q = 0; q < 7; q++) { const a = a0 + (q + 1 >> 1) * (q & 1 ? 0.5 : -0.5); let l = 0; for (; l < 6; l += 1) if (nodeAt(this.D.M, this.x + Math.cos(a) * (l + 1), this.y, this.z + Math.sin(a) * (l + 1), 0.8) < 0) break; const v = l - (q >> 1) * 0.6; if (v > bv) { bv = v; bx = Math.cos(a); bz = Math.sin(a); } }
        this.set('evade'); this.escT = t + 1.1; this.go = 2; this.vecX = bx; this.vecZ = bz; this.spd = this.run; this.wantSprint = true; this.wantCr = 0; this.ads = 0; this.face = 0; return true;
      }
      return false;
    }
    prepNade(c, t) {
      if (!this.G.throwNade || this.throwT >= 0 || this.reloading) return false; const e = 1.4, tx = c.x + U.gauss() * e, tz = c.z + U.gauss() * e, ty = c.y + 0.2; if (this.D.near(this.team, tx, tz, 6.5) > 0 && this.nadeKind !== 'smoke') return false;
      if (!this.ballistic(tx, ty, tz)) return false; this.ntx = tx; this.nty = ty; this.ntz = tz; this.throwT = 0; this.thrown = false; this.D.nadeT[this.team] = t + U.rand(7, 13) - this.skill * 1.5; if (BW.A && BW.A.nade) BW.A.nade('pin', this.x, this.y + 1.3, this.z); return true;
    }
    // Launch velocity for a lob: flies the grenade (bounces and roll included) and corrects the speed until it comes to rest near the target.
    ballistic(tx, ty, tz) {
      const g = BW.NADE_G || 14, ox = this.x, oy = this.y + 1.7, oz = this.z, dx = tx - ox, dz = tz - oz, d = hyp(dx, dz), dy = ty - oy; if (d < 5) return false; const flash = this.nadeKind === 'flash', extra = flash ? 0.3 : 0.45 + (3 - this.skill) * 0.2; let be = 3.4, ok = false;
      for (let q = 0; q < 2; q++) {
        const el = q ? 1.0 : 0.72, ca = Math.cos(el), sa = Math.sin(el); let r = d * 0.86;
        for (let it = 0; it < 4; it++) {
          const den = 2 * ca * ca * (r * Math.tan(el) - dy); if (den <= 0) break; const v = Math.sqrt(g * r * r / den); if (v > 22) break; const fuse = r / (v * ca) + extra, hx = dx / d * v * ca, hz = dz / d * v * ca;
          this.flyNade(ox + dx / d * 0.35, oy, oz + dz / d * 0.35, hx, v * sa, hz, fuse, g); const fx = nadeV.x - ox, fz = nadeV.z - oz, e = hyp(nadeV.x - tx, nadeV.z - tz) + Math.abs(nadeV.y - ty) * 0.7;
          if (e < be) { be = e; ok = true; this.nvx = hx; this.nvy = v * sa; this.nvz = hz; this.nvt = fuse; this.nPitch = el; } if (e < 1.2) return true; const got = (fx * dx + fz * dz) / d; if (got < 2) break; r = U.clamp(r * U.clamp(d / got, 0.6, 1.4), 3, 45);
        }
        if (ok) return true;
      }
      return false;
    }
    flyNade(x, y, z, vx, vy, vz, fuse, g) {
      const W = this.G.world, h = hitA; for (let dt = 0.05; fuse > 0; fuse -= dt) {
        vy -= g * dt; let left = dt; for (let n = 0; n < 2 && left > 1e-4; n++) {
          const v = Math.sqrt(vx * vx + vy * vy + vz * vz); if (v < 0.3) { fuse = 0; break; } this.D.stat.rays++; if (!W.raycast(x, y, z, vx / v, vy / v, vz / v, v * left + 0.05, F.MOVE | F.SHOT, h) || (h.col.pane !== undefined && v > 4)) { x += vx * left; y += vy * left; z += vz * left; break; }
          const t = Math.max(0, h.t - 0.05) / v; x += vx * t + h.nx * 0.01; y += vy * t + h.ny * 0.01; z += vz * t + h.nz * 0.01; left -= t; const d = vx * h.nx + vy * h.ny + vz * h.nz, k = h.ny > 0.6 ? 0.68 : 0.8; vx = (vx - d * h.nx) * k - d * h.nx * 0.42; vy = (vy - d * h.ny) * k - d * h.ny * 0.42; vz = (vz - d * h.nz) * k - d * h.nz * 0.42; if (h.ny > 0.6 && Math.abs(d) < 0.8) { vy = 0; const q = Math.exp(-dt * 3); vx *= q; vz *= q; }
        }
      }
      nadeV.x = x; nadeV.y = y; nadeV.z = z;
    }

    // --- weapons in hand
    swap(id) { if (this.wep === id || this.swapT > 0) return; if (this.reloading) { this.reloading = false; this.relT = -1; } if (this.wep === 'warden') this.pAmmo = this.ammo; else this.mAmmo = this.ammo; this.wep = id; const w = this.wd; this.mag = w.mag; this.ammo = id === 'warden' ? this.pAmmo : this.mAmmo || 0; this.swapT = 0.45; this.body.setGun(id); this.burst = 0; if (BW.A && BW.A.gun) BW.A.gun('draw', id, this.x, this.y + 1.3, this.z, false); }
    tryReload(t, frac) {
      if (this.wep === 'warden' && this.main !== 'warden' && !(this.tg && this.tg.vis)) { this.swap(this.main); return false; }
      if (this.reloading || this.swapT > 0 || this.throwT >= 0 || this.meleeT >= 0 || this.ammo >= this.mag * frac && !(frac >= 1 && this.ammo <= 0)) return this.reloading; const w = this.wd; this.reloading = true; this.relT = 0; this.relDur = w.shells ? w.reload : (this.ammo > 0 ? w.reload : w.empty || w.reload) * (1.25 - this.skill * 0.07); this.relS = 0; this.burst = 0; return true;
    }
    startMelee() { this.meleeT = 0; this.meleeHit = false; this.meleeCd = 1.5 - this.skill * 0.2; this.burst = 0; if (this.reloading) { this.reloading = false; this.relT = -1; } if (BW.A && BW.A.melee) BW.A.melee('swing', this.x, this.y + 1.3, this.z); }
    // timed actions: reload, swap, throw, melee
    work(dt, t) {
      const A = BW.A, x = this.x, y = this.y + 1.25, z = this.z; if (this.swapT > 0) this.swapT -= dt;
      if (this.reloading) {
        this.relT += dt / this.relDur; const w = this.wd;
        if (w.shells) { if (this.relT >= 1) { this.ammo++; this.relT = 0; if (A && A.gun) A.gun('shell', this.wep, x, y, z, false); if (this.ammo >= this.mag || (this.ammo > 1 && this.tg && this.tg.vis && hyp(this.tg.x - x, this.tg.z - z) < 12)) { this.reloading = false; this.relT = -1; } } }
        else { if (this.relS === 0 && this.relT > 0.2) { this.relS = 1; if (A && A.gun) A.gun('magout', this.wep, x, y, z, false); } else if (this.relS === 1 && this.relT > 0.6) { this.relS = 2; if (A && A.gun) A.gun('magin', this.wep, x, y, z, false); } if (this.relT >= 1) { this.ammo = this.mag; this.reloading = false; this.relT = -1; if (A && A.gun) A.gun('bolt', this.wep, x, y, z, false); } }
      }
      if (this.meleeT >= 0) { this.meleeT += dt / 0.5; if (!this.meleeHit && this.meleeT > 0.3) { this.meleeHit = true; if (this.G.melee) this.G.melee(this); } if (this.meleeT >= 1) this.meleeT = -1; }
      if (this.throwT >= 0) {
        this.throwT += dt / 0.95;
        if (!this.thrown && this.throwT > 0.5) { this.thrown = true; if (this.ballistic(this.ntx, this.nty, this.ntz)) { this.nades--; const l = hyp(this.nvx, this.nvz) || 1, e = 0.012 + (3 - this.skill) * 0.015; this.G.throwNade(this, this.nadeKind, this.x + this.nvx / l * 0.35, this.y + 1.7, this.z + this.nvz / l * 0.35, this.nvx * (1 + U.gauss() * e), this.nvy * (1 + U.gauss() * e), this.nvz * (1 + U.gauss() * e), this.nvt); if (A && A.nade) A.nade('throw', x, y, z); } }
        if (this.throwT >= 1) this.throwT = -1;
      }
    }

    // ---------------------------------------------------------------- aiming: a damped spring chasing a delayed, noisy idea of the target
    aim(dt, t) {
      const s = this.sk, c = this.tg, w = this.wd; let ty = this.yaw, tp = 0, wn = 6.5, z = 0.95, mx = 4.6, fy = 0, combat = false;
      this.heat *= Math.exp(-1.9 * dt); this.rcP *= Math.exp(-7.5 * dt); this.rcY *= Math.exp(-7.5 * dt);
      if (this.throwT >= 0) { ty = yawTo(this.ntx - this.x, this.ntz - this.z); tp = this.nPitch * 0.5; wn = 9; mx = 7; }
      else if (this.face === 1 && c) {
        const a = c.actor; combat = true;
        if (c.vis) { const kv = 1 - Math.exp(-s.kv * dt), kp = 1 - Math.exp(-(5 + s.kv) * dt); c.pvx += ((a.vx || 0) - c.pvx) * kv; c.pvz += ((a.vz || 0) - c.pvz) * kv; c.px += c.pvx * dt; c.pz += c.pvz * dt; c.px += (a.x - c.px) * kp; c.pz += (a.z - c.pz) * kp; c.py += (a.y - c.py) * kp; }
        else { const k = 1 - Math.exp(-6 * dt); c.px += (c.x - c.px) * k; c.pz += (c.z - c.pz) * k; c.py += (c.y - c.py) * k; c.pvx *= 1 - k; c.pvz *= 1 - k; }
        const dx = c.px - this.x, dz = c.pz - this.z, d = Math.max(0.6, hyp(dx, dz)), ah = c.vis ? (a.h || 1.8) : 1.7, hi = c.vis ? (this.atHead || !c.chest ? ah * 0.91 : ah * 0.70) : 1.15; ty = yawTo(dx, dz); tp = Math.atan2(c.py + hi - (this.y + this.eye), d);
        // error: wanders smoothly, large right after acquiring, grows with motion on both sides
        const tt = Math.max(0, t - Math.max(c.since, c.react - s.react)), sp = hyp(this.vx, this.vz), rx = c.pvx - this.vx, rz = c.pvz - this.vz, cy = Math.cos(ty), sy = Math.sin(ty), om = -(rx * cy - rz * sy) / d;
        let e = s.sig * (1 + s.setK * Math.exp(-tt / s.setT)) * (1 + sp * 0.07) * (1 + this.hurtN * 0.5) * (this.ads ? 1 : 1.3) * (1 - this.crouch * 0.15) * (this.wep === 'longreach' ? 0.42 : 1) + Math.min(3.5, Math.abs(om) / DEG * 0.05 * (1.2 - s.ff)); e = Math.hypot(e, s.lin / d / DEG); e *= a.isPlayer ? s.human * this.D.ease : s.bot; if (this.blind > 0) e *= 5; e *= DEG;
        const th = 3.2, q = Math.sqrt(2 * th * dt) * e; this.ex += -this.ex * th * dt + U.gauss() * 1.7 * q * 0.6; this.ey += -this.ey * th * dt + U.gauss() * 1.7 * q * 0.38; this.sigNow = e;
        ty += this.ex; tp += this.ey; fy = om * s.ff; wn = s.wn; z = s.z; mx = s.turn; if (!c.vis) { wn *= 0.7; mx *= 0.8; }
      } else if (this.face === 2) { const dx = this.lookX - this.x, dz = this.lookZ - this.z, d = hyp(dx, dz); if (d > 0.5) { ty = yawTo(dx, dz); tp = Math.atan2(this.lookY - this.y - this.eye, d); } wn = this.st === 'check' ? s.wn * 0.75 : 4.2; mx = this.st === 'check' ? s.turn * 0.8 : 2.6; z = 1; }
      else { // travelling: look where the path leads, glance around now and then
        const v = this.lookAhead(); if (v) { const dx = lk.x - this.x, dz = lk.z - this.z, d = hyp(dx, dz); if (d > 0.7) { ty = yawTo(dx, dz); tp = U.clamp(Math.atan2(lk.y - this.y, d) * 0.8, -0.6, 0.6) - 0.03; } }
        else if (this.go === 2 && (this.vecX || this.vecZ)) ty = yawTo(this.vecX, this.vecZ);
        if (t > this.glT) { this.glT = t + U.rand(1.6, 4.5); this.gl = U.randSign() * U.rand(0.35, this.sprint ? 0.55 : 1.0); this.glEnd = t + U.rand(0.35, 0.8); } if (t < this.glEnd) ty += this.gl; if (this.sprint) mx = 5.5;
      }
      // spring integration (sub-stepped for low frame rates)
      const n = dt > 0.02 ? Math.ceil(dt / 0.02) : 1, h = dt / n;
      for (let i = 0; i < n; i++) { let ay = wn * wn * U.angDiff(this.yaw, ty) - 2 * z * wn * (this.vyaw - fy), ap = wn * wn * (tp - this.pitch) - 2 * z * wn * this.vpit; const am = mx * 14; ay = U.clamp(ay, -am, am); ap = U.clamp(ap, -am, am); this.vyaw = U.clamp(this.vyaw + ay * h, -mx, mx); this.vpit = U.clamp(this.vpit + ap * h, -mx * 0.7, mx * 0.7); this.yaw = wrap(this.yaw + this.vyaw * h); this.pitch = U.clamp(this.pitch + this.vpit * h, -1.3, 1.3); }
      this.onT = combat ? Math.hypot(U.angDiff(this.yaw, ty - this.ex), this.pitch - (tp - this.ey)) : 9; void w;
    }

    // ---------------------------------------------------------------- trigger discipline
    shoot(dt, t) {
      const c = this.tg, s = this.sk, w = this.wd; if (!c || this.face !== 1 || this.reloading || this.swapT > 0 || this.throwT >= 0 || this.meleeT >= 0 || this.sprint || this.raise > 0 || this.ammo <= 0 || this.blind > 0.6) { if (this.burst) this.endBurst(t, 0.2); return; }
      const sup = !c.vis && t < this.supUntil; if (!sup && (!c.vis || t < c.react)) { if (this.burst && t - c.t > 0.15) this.endBurst(t, 0.2); return; }
      if (t < this.nextShot) return; const a = c.actor, d = hyp(c.x - this.x, c.z - this.z), R = RANGE[this.wep] || RANGE.corvus; if (a.spawnProt > 0 || d > R[2]) return;
      if (this.onT > Math.max(1.6 * DEG, Math.atan(0.42 / Math.max(1, d))) * (1.9 - this.skill * 0.22) + this.sigNow * 0.8) return; const human = a.isPlayer;
      if (!this.burst) {
        if (human && !this.D.mayFire(this, s.slots, 1.0)) { this.nextShot = t + U.rand(0.15, 0.4); if (t - this.denT > 1.5) this.den0 = t; this.denT = t; if (t - this.den0 > 0.7) { this.den0 = t + 2; if (this.fm === 'strafe' || this.fm === 'hold' || this.fm === 'advance') this.redo = true; } return; } // somebody else is on the human: go for cover or a better angle
        if (this.friendInLine(d)) { this.nextShot = t + 0.12; this.sT = 0; return; }
        this.burstN = this.burst = w.mode === 'bolt' || w.mode === 'pump' ? 1 : w.mode === 'semi' ? 2 + rnd() * 3 | 0 : d < 9 ? U.rand(7, 14) | 0 : d < 22 ? U.rand(4, 8) | 0 : U.rand(2.4, 5) | 0; if (this.kind === 'heavy') this.burst = this.burstN = this.burstN * 2 + 4; this.atHead = c.head && rnd() < s.head * (d < 30 ? 1 : 0.6) * (this.wep === 'breaker' ? 0.2 : 1); this.firstShot = true;
        if (this.wep === 'longreach' && t - Math.max(c.since, c.react) < 0.55 + (3 - this.skill) * 0.3) { this.burst = 0; return; }
      } else if (human) this.D.mayFire(this, s.slots, 0.9);
      if (this.burst % 3 === 0 && this.friendInLine(d)) { this.endBurst(t, 0.15); this.sT = 0; return; }
      this.fire(c, d, w, t, sup, human); if (--this.burst <= 0) this.endBurst(t, (d < 9 ? U.rand(0.1, 0.28) : d < 22 ? U.rand(0.22, 0.5) : U.rand(0.35, 0.75)) * s.pause * (human ? s.hp * this.D.ease : 1) * (this.kind === 'heavy' ? 0.6 : 1));
    }
    endBurst(t, pause) { this.burst = 0; this.nextShot = Math.max(this.nextShot, t + pause); this.firstShot = true; }
    friendInLine(d) {
      const M = this.D.foes[1 - this.team], fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
      for (let i = 0; i < M.length; i++) { const m = M[i]; if (m === this) continue; const dx = m.x - this.x, dz = m.z - this.z, l = dx * fx + dz * fz; if (l < 0.3 || l > d) continue; if (Math.abs(dx * fz - dz * fx) < 0.5 + l * 0.015 && Math.abs(m.y - this.y) < 1.6) return true; } return false;
    }
    fire(c, d, w, t, sup, human) {
      const s = this.sk, G = this.G; let y = this.yaw + this.rcY, p = this.pitch + this.rcP; const sp = (w.sp ? U.lerp(w.sp[0] * 0.55, w.sp[1], this.ads) : 0.3) * DEG * (w.pellets ? 0.25 : 1), a = rnd() * TAU, q = sp * Math.sqrt(rnd()); y += Math.cos(a) * q; p += Math.sin(a) * q;
      if (human && c.opener > 0 && !sup) { const o = c.opener--, side = (this.no & 1 ? 1 : -1) * (U.rand(0.42, 0.8) + o * 0.06) / Math.max(3, d); y += side; p += U.rand(-0.1, 0.35) / Math.max(3, d); }
      // every round scatters on its own; after connecting with the human the muzzle climbs off target for a moment
      const j = this.sigNow * (human ? 0.85 + this.heat * (1.0 - this.skill * 0.18) : 0.55); y += U.gauss() * 1.7 * 0.6 * j; p += U.gauss() * 1.7 * 0.42 * j;
      const cp = Math.cos(p), iv = 60 / w.rpm, hp0 = c.actor.hp; this.nextShot = Math.max(t - 0.02, this.nextShot) + iv * (w.mode === 'semi' ? U.rand(1.3, 2.2) : w.mode === 'bolt' || w.mode === 'pump' ? U.rand(1.05, 1.35) : 1); this.ammo--; this.lastShot = G.time; c.eng = t; if (c.vis) c.hitT = t;
      const k = (this.firstShot ? w.rec ? Math.min(1.6, w.rec[2]) : 1.2 : 1) * s.rec * DEG; this.firstShot = false; if (w.rec && w.mode !== 'bolt' && w.mode !== 'pump') { this.rcP += w.rec[0] * k * 1.5; this.rcY += U.rand(-1, 1) * w.rec[1] * k * 1.7; } else { this.rcP += 1.5 * DEG; }
      if (this.body.fire) this.body.fire(); const X = BW.FX, cam = G.R && G.R.cam; if (X && X.shell && cam && hyp(cam.position.x - this.x, cam.position.z - this.z) < 14) { const m = this.body.muzzle, cx = Math.cos(this.yaw), sx = Math.sin(this.yaw), b = w.pistol ? 0.1 : 0.45; X.shell(m.x + sx * b, m.y + 0.02, m.z + cx * b, cx * 2 + this.vx, 1.6 + rnd(), -sx * 2 + this.vz, this.wep); }
      G.fire(this, this.x, this.y + this.eye, this.z, -Math.sin(y) * cp, Math.sin(p), -Math.cos(y) * cp); if (human && c.actor.hp < hp0) this.heat = Math.min(2.4, this.heat + 1);
      if (w.mode === 'bolt' && BW.A && BW.A.gun) BW.A.gun('bolt', this.wep, this.x, this.y + 1.3, this.z, false);
    }

    // ---------------------------------------------------------------- paths
    pathLeft() { const p = this.path; if (!p || this.pi >= p.length) return 0; let l = 0, x = this.x, z = this.z; for (let i = this.pi; i < p.length && l < 60; i++) { l += hyp(p[i].x - x, p[i].z - z); x = p[i].x; z = p[i].z; } return l; }
    // Make sure there is a path to the goal; refreshes when the goal moved or the path is old.
    goTo(x, y, z, maxAge, t, mode, now, lx, lz) {
      if (this.path && t - this.pathT < maxAge && hyp(this.pgx - x, this.pgz - z) < 1.5 && Math.abs(this.pgy - y) < 1.5) return true;
      if (this.path && !now && t - this.pathT < 0.8) return true;
      const p = this.D.path(this, x, y, z, mode, lx, lz); if (!p) { if (this.D.pathTok > 0) { this.failN = (this.failN || 0) + 1; if (this.failN > 3) { this.failN = 0; this.gT = -99; } } return !!this.path; }
      this.failN = 0; this.path = p; this.pi = 0; this.pathT = t; this.pgx = x; this.pgy = y; this.pgz = z; this.arrived = false; this.sx = this.x; this.sz = this.z; return true;
    }
    advance() {
      const p = this.path; while (this.pi < p.length) {
        const a = p[this.pi], dx = a.x - this.x, dz = a.z - this.z, d = hyp(dx, dz), last = this.pi === p.length - 1; if (Math.abs(a.y - this.y) > 1.4 && d > 0.3) break; let px = this.sx, pz = this.sz; if (this.pi > 0) { px = p[this.pi - 1].x; pz = p[this.pi - 1].z; }
        const past = !last && d < 1.6 && (a.x - px) * dx + (a.z - pz) * dz < 0; const st = !last && Math.abs(p[this.pi + 1].y - a.y) > 0.5; if (d < (last ? 0.35 : st ? 0.24 : 0.45) || (past && !st)) this.pi++; else break;
      }
      if (this.pi >= p.length) this.arrived = true;
    }
    lookAhead() { const p = this.path; if (this.go !== 1 || !p || this.pi >= p.length) return false; let L = this.sprint ? 6 : 5, x = this.x, y = this.y, z = this.z; for (let i = this.pi; i < p.length; i++) { const a = p[i], d = hyp(a.x - x, a.z - z); if (d >= L) { const k = L / d; lk.x = x + (a.x - x) * k; lk.y = y + (a.y - y) * k; lk.z = z + (a.z - z) * k; return true; } L -= d; x = a.x; y = a.y; z = a.z; } lk.x = x; lk.y = y; lk.z = z; return true; }

    // ---------------------------------------------------------------- locomotion
    move(dt, t) {
      let wx = 0, wz = 0, sp = this.spd; const G = this.G, M = this.D.M; let going = false;
      if (this.go === 1 && this.path) {
        this.advance(); const p = this.path;
        if (this.pi < p.length) {
          const a = p[this.pi]; let dx = a.x - this.x, dz = a.z - this.z, d = hyp(dx, dz) || 1e-3; going = true;
          if (this.pi + 1 < p.length && d < 1.1 && Math.abs(p[this.pi + 1].y - a.y) < 0.5) { const b = p[this.pi + 1], ex = b.x - a.x, ez = b.z - a.z, el = hyp(ex, ez) || 1, k = (1.1 - d) * 0.55, tn = (dx * ex + dz * ez) / (d * el); dx += ex / el * k; dz += ez / el * k; if (tn < 0.4) sp *= U.lerp(0.72, 1, U.sat((d - 0.2) / 0.9)); d = hyp(dx, dz) || 1e-3; }
          else if ((this.pi === p.length - 1 || Math.abs(p[this.pi + 1].y - a.y) > 0.5) && d < 0.9) sp *= U.clamp(d / 0.9, 0.35, 1);
          wx = dx / d; wz = dz / d;
        } else { sp = 0; }
      } else if (this.go === 2) {
        wx = this.vecX; wz = this.vecZ; const l = hyp(wx, wz); if (l > 1e-3) {
          wx /= l; wz /= l; going = true;
          if (nodeAt(M, this.x + wx * 0.9, this.y, this.z + wz * 0.9, 0.6) < 0 || nodeAt(M, this.x + wx * 0.45, this.y, this.z + wz * 0.45, 0.6) < 0) { // edge or wall ahead: slide or turn round
            if (this.st === 'fight') { this.sdir = -this.sdir; this.sT = t + U.rand(0.5, 1); const c = this.tg; if (c) { const d = hyp(c.x - this.x, c.z - this.z) || 1; this.vecX = -(c.z - this.z) / d * this.sdir; this.vecZ = (c.x - this.x) / d * this.sdir; } }
            const ax = nodeAt(M, this.x + Math.sign(wx) * 0.8, this.y, this.z, 0.6) >= 0, az = nodeAt(M, this.x, this.y, this.z + Math.sign(wz) * 0.8, 0.6) >= 0; if (ax && !az) wz = 0; else if (az && !ax) wx = 0; else { wx = wz = 0; going = false; }
          }
        } else sp = 0;
      } else if (this.go === 3) { const dx = this.swX - this.x, dz = this.swZ - this.z, d = hyp(dx, dz); if (d > 0.12) { wx = dx / d; wz = dz / d; sp *= U.clamp(d / 0.5, 0.25, 1); } else sp = 0; }
      if (this.reloading && sp > this.walk) sp = this.walk; const w = this.wd; if (w && w.move) sp *= w.move;
      // sprint only when actually running forwards
      const moving = hyp(this.vx, this.vz), fwd = moving > 1 ? Math.cos(U.angDiff(this.yaw, yawTo(this.vx, this.vz))) : 1, spr = this.wantSprint && going && sp > 4.5 && this.throwT < 0 && this.meleeT < 0 && !this.reloading && fwd > 0.6; if (this.sprint && !spr) this.raise = 0.22; this.sprint = spr; if (this.wantSprint && !spr && going) sp = Math.min(sp, this.walk); if (this.crouch > 0.4) sp = Math.min(sp, 2.1); if (this.throwT >= 0) sp *= 0.6;
      wx *= sp; wz *= sp;
      // keep some elbow room
      const A = G.actors; for (let i = 0; i < A.length; i++) { const o = A[i]; if (o === this || !o.alive) continue; const dx = this.x - o.x, dz = this.z - o.z, d2 = dx * dx + dz * dz; if (d2 > 1.1 || Math.abs(o.y - this.y) > 1.5) continue; const d = Math.sqrt(d2) || 0.01, k = (1.05 - d) * 3.4; wx += (d > 0.02 ? dx / d : 1) * k; wz += dz / d * k; if (going && o.team === this.team) { const cr = wx * dz - wz * dx > 0 ? 1 : -1; wx += dz / d * k * 0.5 * cr; wz -= dx / d * k * 0.5 * cr; } }
      if (this.sideT > t) { const l = hyp(wx, wz) || 1, nx = -wz / l * this.side, nz = wx / l * this.side; wx = wx * 0.35 + nx * 3; wz = wz * 0.35 + nz * 3; }
      // acceleration
      const dvx = wx - this.vx, dvz = wz - this.vz, dv = hyp(dvx, dvz), am = (this.grounded ? (hyp(wx, wz) > moving - 0.2 ? 26 : 34) : 6) * dt; if (dv > am) { this.vx += dvx / dv * am; this.vz += dvz / dv * am; } else { this.vx = wx; this.vz = wz; }
      if (this.jump && this.grounded) { this.vy = this.jump; this.grounded = false; this.jump = 0; } if (!this.grounded) this.vy -= G_BODY * dt; const was = this.grounded; this.landed = false; G.world.moveBody(this, dt, STEP); if (this.landed && !was && this.airT > 0.25) this.footstep('land'); this.airT = this.grounded ? 0 : this.airT + dt;
      if (this.y < -1 || this.z > 40.2) this.rescue(); // never into the sea
      this.crouch = U.damp(this.crouch, this.wantCr && !this.sprint ? 1 : 0, 9, dt); this.h = U.lerp(1.8, 1.32, this.crouch); this.eye = U.lerp(1.62, 1.17, this.crouch);
      // footsteps
      const v = hyp(this.vx, this.vz); if (this.grounded) { this.stepD += v * dt; if (this.stepD > (this.sprint ? 2.35 : 1.75) && v > 1) { this.stepD = 0; this.footstep(this.sprint ? 'run' : this.crouch > 0.5 ? 'crouch' : 'walk'); } }
      // stuck?
      if (t - this.stT0 > 0.5) {
        const m = hyp(this.x - this.stX, this.z - this.stZ); if (going && sp > 1.4 && m < sp * 0.11) { this.stN++; if (this.stN >= 2) this.unstick(t); } else this.stN = Math.max(0, this.stN - 1); this.stX = this.x; this.stZ = this.z; this.stT0 = t;
        if (this.go === 1 && this.path && this.pi < this.path.length && Math.abs(this.path[this.pi].y - this.y) > 0.6) { const n = G.nav, a = this.path[this.pi], k = n.nearest(this.x, this.y, this.z, 1), q = n.nearest(a.x, a.y, a.z, 1); if (k >= 0 && q >= 0 && !n.walkable(k, q)) { if (++this.offN > 1) { this.path = null; this.offN = 0; } } else this.offN = 0; }
      }
    }
    unstick(t) {
      const n = this.stN; this.D.stat.stuck++; this.side = rnd() < 0.5 ? -1 : 1; this.sideT = t + 0.35; if (n === 2) { if (this.grounded && this.st !== 'fight') this.jump = 5.4; } else if (n === 3) { this.path = null; this.sdir = -this.sdir; } else if (n === 5) { this.path = null; this.gT = -99; this.redo = true; this.freeCover(); if (this.st === 'check' && this.ckc) { this.ckc.checked = 2; } } else if (n > 9) { this.rescue(); this.stN = 0; }
      if (this.st === 'fight') { this.sdir = -this.sdir; this.sT = t + 0.8; }
    }
    rescue() { const n = this.G.nav, k = n.nearest(U.clamp(this.x, -59, 59), Math.max(0, this.y), U.clamp(this.z, -40, 38.5), 8); this.D.stat.warp++; if (k < 0) return; this.x = n.x[k]; this.y = n.y[k]; this.z = n.z[k]; this.vx = this.vz = this.vy = 0; this.grounded = true; this.path = null; }
    footstep(kind) { const g = this.G.world.groundCol, s = g ? g.surf : 'concrete', x = this.x, y = this.y, z = this.z; if (BW.A && BW.A.step) BW.A.step(s, x, y, z, false, kind); if (BW.FX && BW.FX.step) BW.FX.step(x, y, z, s, kind === 'run' ? 1 : 0.5); if (this.G.noise && kind !== 'crouch') this.G.noise(x, y, z, kind === 'run' ? 15 : 8, this, 'step'); }

    // ---------------------------------------------------------------- body: feet follow movement, torso follows the aim
    animate(dt) {
      const o = this.po, sp = hyp(this.vx, this.vz); let tw = U.angDiff(this.byaw, this.yaw), step = 0;
      if (this.sprint && sp > 1.5) this.byaw += U.clamp(U.angDiff(this.byaw, yawTo(this.vx, this.vz)) * (1 - Math.exp(-11 * dt)), -9 * dt, 9 * dt);
      else if (sp > 0.7) { this.byaw += U.clamp(tw * (1 - Math.exp(-9 * dt)), -8 * dt, 8 * dt); this.turning = false; }
      else { if (Math.abs(tw) > 0.72) this.turning = true; else if (Math.abs(tw) < 0.1) this.turning = false; if (this.turning) { const r = U.clamp(tw * 5, -4.6, 4.6); this.byaw += r * dt; step = U.clamp(r * 0.35, -0.9, 0.9); } }
      tw = U.angDiff(this.byaw, this.yaw); if (tw > 1.05) { this.byaw += tw - 1.05; tw = 1.05; } else if (tw < -1.05) { this.byaw += tw + 1.05; tw = -1.05; } this.byaw = wrap(this.byaw);
      this.visY = Math.abs(this.visY - this.y) > 0.6 || !this.grounded ? this.y : U.damp(this.visY, this.y, 16, dt); const cy = Math.cos(this.byaw), sy = Math.sin(this.byaw); o.x = this.x; o.y = this.visY; o.z = this.z; o.yaw = this.byaw; o.pitch = this.pitch + this.rcP * 0.5; o.twist = tw; o.vx = this.vx * cy - this.vz * sy - step; o.vz = this.vx * sy + this.vz * cy;
      o.crouch = this.crouch; const up = !this.sprint && (this.ads || this.face === 1 || (this.face === 2 && this.alert > 0.2)); o.aim = up && this.swapT <= 0 ? 1 : this.sprint ? 0 : 0.25; o.reload = this.reloading ? U.clamp(this.relT, 0, 0.999) : -1; o.air = !this.grounded && this.airT > 0.08; o.sprint = this.sprint; o.throwP = this.throwT >= 0 ? this.throwT : -1; o.throwKind = this.nadeKind || 'frag'; o.blind = this.blind || 0; o.melee = this.meleeT >= 0 ? this.meleeT : 0; this.body.pose(dt, o);
    }
  }
  const lk = { x: 0, y: 0, z: 0 };
  BW.Bot = Bot;

  // ------------------------------------------------------------------ spawn selection
  // Candidates: the level's own markers plus roomy ground-level samples of the nav grid.
  function spawnPoints(G, D) {
    const M = D.M; if (M.sp) return M.sp; const nav = G.nav, L = BW.L || { spawns: [] }, out = M.sp = [];
    const add = (x, y, z, yaw, team) => { const k = nav.nearest(x, y, z, 1.6); if (k < 0 || !nav.ok[k] || nav.z[k] > 38.6 || Math.abs(nav.x[k]) > 59.2) return; for (const o of out) if (hyp(o.x - nav.x[k], o.z - nav.z[k]) < 1.6 && Math.abs(o.y - nav.y[k]) < 1) return; out.push({ x: nav.x[k], y: nav.y[k], z: nav.z[k], yaw: yaw, team, s: 0 }); };
    for (const s of L.spawns) add(s.x, 0, s.z, s.yaw, s.team);
    for (let i = 0; i < M.n; i++) { if (M.y[i] > 0.4 || nav.w8[M.k[i]] > 1.05 || M.open[i] < 4.5 || M.open[i] > 26) continue; if (((M.x[i] * 7.3 + M.z[i] * 3.1) & 3) !== 0) continue; add(M.x[i], M.y[i], M.z[i], null, 2); }
    return out;
  }
  const pick = { x: 0, y: 0, z: 0, yaw: 0 }, top = new Int32Array(24), topS = new Float32Array(24);
  BW.pickSpawn = function (G, team, actor) {
    const D = director(G), P = spawnPoints(G, D), A = G.actors, t = D.t, w = G.world, surv = G.mode === 'survival', hunter = surv && G.player && G.player.team !== team, pl = G.player, FL = G.mode === 'dom' ? G.flags : null; let n = 0, ec = 0, ex = 0, ez = 0, mc = 0, mx = 0, mz = 0;
    for (const a of A) { if (!a.alive || a === actor) continue; if (a.team === team) { mc++; mx += a.x; mz += a.z; } else { ec++; ex += a.x; ez += a.z; } } if (ec) { ex /= ec; ez /= ec; } if (mc) { mx /= mc; mz /= mc; }
    for (let i = 0; i < P.length; i++) {
      const p = P[i]; let v = rnd() * 0.5, ne = 1e9, nm = 1e9;
      for (let j = 0; j < A.length; j++) { const a = A[j]; if (a === actor || !a.alive) continue; const d = hyp(a.x - p.x, a.z - p.z); if (a.team === team) { if (d < nm) nm = d; } else if (d < ne) ne = d; }
      if (ne < 13) v -= 12 - ne * 0.4; else if (ne < 30) v -= (30 - ne) * 0.12; if (nm < 1.6) v -= 6;
      const home = p.team === team ? 1 : p.team === 1 - team ? -1 : 0, west = team === 0 ? -p.x / 60 : p.x / 60;
      if (hunter) { if (pl && pl.alive) { const d = hyp(pl.x - p.x, pl.z - p.z); v += d < 22 ? -(22 - d) * 0.4 : d > 58 ? -(d - 58) * 0.06 : 0.8; } if (nm < 6) v -= 0.7; }
      else {
        if (!ec) v += home * 1.6 + west * 1.4; // empty map: own side
        else { v += west * 0.25 + (home < 0 ? -0.2 : 0); if (mc) { const d = hyp(mx - p.x, mz - p.z); v -= Math.min(1.4, d / 45); if (nm > 5 && nm < 24) v += 0.6; const l = hyp(mx - ex, mz - ez) || 1, beh = ((p.x - mx) * (mx - ex) + (p.z - mz) * (mz - ez)) / l; v += U.clamp(beh / 22, -1, 0.7); } if (ne > 55) v -= (ne - 55) * 0.03; }
        if (FL && FL.length && ec) { let own = 0, bd = 1e9; for (const f of FL) if (f.owner === team) { own++; const d = hyp(f.x - p.x, f.z - p.z) + (f.contested ? 12 : 0); if (d < bd) bd = d; } if (own) v += U.clamp(1.4 - Math.abs(bd - 15) / 14, -1, 1.4); else v += west * 0.9; }
      }
      for (let j = 0; j < 16; j++) { const d = D.deaths[j], a = t - d.t; if (a < 9 && d.team === team) { const q = hyp(d.x - p.x, d.z - p.z); if (q < 14) v -= (1 - q / 14) * (1 - a / 9) * 2.2; } const u = D.used[j], b = t - u.t; if (b < 12) { const q = hyp(u.x - p.x, u.z - p.z); if (q < 2.5 && b < 3) v -= 5; else if (q < 9) v -= (1 - q / 9) * (1 - b / 12) * (u.team === team ? 0.9 : 1.6); } }
      if (G.nades) for (let j = 0; j < G.nades.length; j++) if (hyp(G.nades[j].x - p.x, G.nades[j].z - p.z) < 9) v -= 3;
      p.s = v; let q = n < 24 ? n++ : v > topS[23] ? 23 : -1; if (q < 0) continue; while (q > 0 && topS[q - 1] < v) { topS[q] = topS[q - 1]; top[q] = top[q - 1]; q--; } topS[q] = v; top[q] = i;
    }
    // line of sight only for the best few
    let best = null, bv = -1e9;
    for (let i = 0; i < n; i++) {
      const p = P[top[i]]; let v = p.s; if (best && v < bv) break;
      for (let j = 0; j < A.length; j++) { const a = A[j]; if (!a.alive || a.team === team || a === actor) continue; const d = hyp(a.x - p.x, a.z - p.z); if (d > 95) continue; const e = a.y + (a.eye || 1.6); if (w.clear(a.x, e, a.z, p.x, p.y + 1.55, p.z, F.SIGHT) || w.clear(a.x, e, a.z, p.x, p.y + 0.8, p.z, F.SIGHT)) v -= 4 + (d < 40 ? 3 : 0) + (a.isPlayer ? 2 : 0); }
      if (v > bv) { bv = v; best = p; }
    }
    if (!best) best = P[0] || { x: -50, y: 0, z: -5, yaw: 0 };
    // face the action, but never a wall
    const tx = ec ? ex : 0, tz = ec ? ez : 0, a0 = Math.atan2(tz - best.z, tx - best.x); let by = a0, bs0 = -1e9;
    for (let q = 0; q < 16; q++) { const a = a0 + (q + 1 >> 1) * (q & 1 ? 1 : -1) * PI / 8, h = w.raycast(best.x, best.y + 1.5, best.z, Math.cos(a), 0, Math.sin(a), 24, F.SIGHT, hitA), l = h ? h.t : 24, v = Math.min(l, 16) / 16 * 1.6 - Math.abs(U.angDiff(a0, a)) * 0.45 - (l < 3 ? 2 : 0); if (v > bs0) { bs0 = v; by = a; } }
    const u = D.used[D.ui++ & 15]; u.x = best.x; u.z = best.z; u.t = t; u.team = team; return { x: best.x, y: best.y, z: best.z, yaw: yawTo(Math.cos(by), Math.sin(by)) }; void pick;
  };
  // Optional: call while loading, so the first bot does not pay for the map analysis.
  BW.aiPrepare = function (nav, world) { return mapInfo(nav, world); };
})(globalThis.BW = globalThis.BW || {});
