// Procedural audio: every sound, the ambience and the score are synthesised in code (no files, no network).
// Part 1 is a DSP library with one recipe per sound, run in two background workers right after loading.
// Part 2 is the engine: voices, 3D, spaces, ducking, limiter, music layers and the radio announcer.
(function (BW) {
  'use strict';

  const A = BW.A = {}, HRTF_G = 1.25, MAKEUP = 0.93;

  // =====================================================================================
  // SYNTH: a self-contained DSP library plus the recipe of every sound. It is stringified
  // into Web Workers, so it must not touch anything outside its own body.
  // def(name, priority, group, fn) registers a recipe; fn returns [mono] or [left, right].
  // =====================================================================================
  const Synth = function (SR) {
    'use strict';
    const TAU = Math.PI * 2, RC = {}, exp = Math.exp, sin = Math.sin, pow = Math.pow, min = Math.min, max = Math.max;
    let _s = 1, _x = 123456789;
    const seed = s => { _s = Math.imul(s + 11, 2654435761) >>> 0; _x = (_s ^ 0x5bd1e995) | 1; };
    const rnd = () => { _s = (_s + 0x6D2B79F5) >>> 0; let t = _s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const R = (a, b) => a + rnd() * (b - a), RI = (a, b) => Math.floor(R(a, b + 1)), pick = a => a[(rnd() * a.length) | 0];
    const len = s => max(1, Math.round(s * SR)), buf = s => new Float32Array(len(s));
    const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t, sm = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
    const mtof = m => 440 * pow(2, (m - 69) / 12);

    // ------------------------------------------------------------------ sources
    const white = n => { const b = new Float32Array(n); let x = _x; for (let i = 0; i < n; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; b[i] = x * 4.6566e-10; } _x = x | 1; return b; };
    const pink = n => { const b = white(n); let a = 0, c = 0, d = 0; for (let i = 0; i < n; i++) { const w = b[i]; a = 0.99765 * a + w * 0.0990460; c = 0.96300 * c + w * 0.2965164; d = 0.57000 * d + w * 1.0526913; b[i] = (a + c + d + w * 0.1848) * 0.25; } return b; };
    const brown = n => { const b = white(n); let a = 0; for (let i = 0; i < n; i++) { a = a * 0.9985 + b[i] * 0.06; b[i] = a; } return b; };
    // smooth random function of time (value noise, about 0..1)
    const lfn = (rate, per) => { const N = per ? max(1, Math.round(per * rate)) : 512, v = new Float32Array(N); for (let i = 0; i < N; i++) v[i] = rnd(); return t => { const p = t * (per ? N / per : rate), i = Math.floor(p), f = p - i, k = f * f * (3 - 2 * f); return v[((i % N) + N) % N] * (1 - k) + v[(((i + 1) % N) + N) % N] * k; }; };

    // ------------------------------------------------------------------ processors (in place)
    function filt(x, m, f, q, db) {
      const fn = typeof f === 'function', n = x.length, A = pow(10, (db || 0) / 40); q = q || 0.7071;
      let k = 1 / q, g = 0, a1 = 0, a2 = 0, a3 = 0, m0 = 0, m1 = 0, m2 = 0, s1 = 0, s2 = 0;
      const set = fr => {
        g = Math.tan(Math.PI * clamp(fr, 5, SR * 0.46) / SR);
        if (m === 'lp') { m0 = 0; m1 = 0; m2 = 1; } else if (m === 'hp') { m0 = 1; m1 = -k; m2 = -1; } else if (m === 'bp') { m0 = 0; m1 = k; m2 = 0; } else if (m === 'pk') { k = 1 / (q * A); m0 = 1; m1 = k * (A * A - 1); m2 = 0; } else if (m === 'ls') { g /= Math.sqrt(A); m0 = 1; m1 = k * (A - 1); m2 = A * A - 1; } else { g *= Math.sqrt(A); m0 = A * A; m1 = k * (1 - A) * A; m2 = 1 - A * A; }
        a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2;
      };
      set(fn ? f(0) : f);
      for (let i = 0; i < n; i++) {
        if (fn && (i & 15) === 0) set(f(i / SR));
        const v0 = x[i] + 1e-18, v3 = v0 - s2, v1 = a1 * s1 + a2 * v3, v2 = s2 + a2 * s1 + a3 * v3; s1 = 2 * v1 - s1; s2 = 2 * v2 - s2; x[i] = m0 * v0 + m1 * v1 + m2 * v2;
      }
      return x;
    }
    const gain = (x, g) => { for (let i = 0; i < x.length; i++) x[i] *= g; return x; };
    const peakOf = x => { let p = 0; for (let i = 0; i < x.length; i++) { const a = x[i] < 0 ? -x[i] : x[i]; if (a > p) p = a; } return p; };
    const norm = (x, p) => { const k = peakOf(x); return k > 1e-9 ? gain(x, (p || 1) / k) : x; };
    const sat = (x, d) => { const k = 1 / Math.tanh(d); for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * d) * k; return x; };
    // attack (raised cosine), hold, exponential decay, short closing fade
    function ad(x, a, h, d) {
      const n = x.length, na = max(1, (a * SR) | 0), nh = na + ((h || 0) * SR | 0), k = exp(-1 / (d * SR)); let e = 1; const nf = min(n >> 2, len(0.01));
      for (let i = 0; i < n; i++) { let g; if (i < na) g = 0.5 - 0.5 * Math.cos(Math.PI * i / na); else { if (i > nh) e *= k; g = e; } if (i > n - nf) g *= (n - i) / nf; x[i] *= g; }
      return x;
    }
    const shape = (x, fn) => { const n = x.length; let a = fn(0), b; for (let i = 0; i < n; i += 16) { b = fn((i + 16) / SR); const m = min(16, n - i); for (let j = 0; j < m; j++) x[i + j] *= a + (b - a) * j / 16; a = b; } return x; };
    const mix = (d, s, t, g) => { const o = Math.round(t * SR), n = min(s.length, d.length - o); if (g === undefined) g = 1; for (let i = max(0, -o); i < n; i++) d[i + o] += s[i] * g; return d; };
    const apass = (x, ms, g) => { for (const m of ms) { const D = max(1, (m * SR / 1000) | 0), b = new Float32Array(D); let p = 0; for (let i = 0; i < x.length; i++) { const z = b[p], v = x[i] + z * g; x[i] = z - v * g; b[p] = v; if (++p === D) p = 0; } } return x; };
    const copy = x => new Float32Array(x);

    // ------------------------------------------------------------------ building blocks (peak normalised)
    function N(dur, o) {
      const n = len(dur), x = o.c === 'p' ? pink(n) : o.c === 'b' ? brown(n) : white(n);
      if (o.hp) filt(x, 'hp', o.hp, o.hq); if (o.lp) { filt(x, 'lp', o.lp, o.lq); if (o.l2) filt(x, 'lp', o.lp); } if (o.bp) filt(x, 'bp', o.bp[0], o.bp[1]); if (o.pk) filt(x, 'pk', o.pk[0], o.pk[1], o.pk[2]);
      if (o.sw) { const a = o.sw[0], b = o.sw[1], t = o.sw[2]; filt(x, 'lp', q => b + (a - b) * exp(-q / t), o.sq || 0.8); if (o.s2) filt(x, 'lp', q => b + (a - b) * exp(-q / t), 0.7); }
      ad(x, o.a || 0.0003, o.h, o.d || 0.05); if (o.mod) shape(x, o.mod); return norm(x, o.g || 1);
    }
    function T(dur, o) {
      const x = buf(dur); let ph = o.ph || 0; const f1 = o.f1 || o.f0, ft = o.ft || 0.03; let k = exp(-1 / (ft * SR)), e = 1;
      for (let i = 0; i < x.length; i++) { const f = f1 + (o.f0 - f1) * e; e *= k; ph += f / SR; x[i] = sin(TAU * ph); }
      if (o.dr) sat(x, o.dr); ad(x, o.a || 0.001, o.h, o.d || 0.05); return norm(x, o.g || 1);
    }
    // Friedlander blast wave: instant overpressure, negative phase
    const blast = (x, t, TT, g) => { const o = (t * SR) | 0, n = min(x.length - o, (TT * 9 * SR) | 0), c = TT * SR; for (let i = 0; i < n; i++) { const u = i / c; x[o + i] += g * (1 - u) * exp(-1.15 * u) * (i < 2 ? (i + 1) / 3 : 1); } };
    // damped sinusoids: modes = [[freq, amp, tau], ...]
    function ring(x, t, modes, g, soft) {
      const o = Math.round(t * SR), ns = max(1, ((soft || 0.0002) * SR) | 0);
      for (const md of modes) {
        if (md[0] > SR * 0.45) continue; const w = TAU * md[0] / SR, r = exp(-1 / (md[2] * SR)), c = 2 * r * Math.cos(w), r2 = r * r, n = min(x.length - o, (md[2] * 7.5 * SR) | 0); let y1 = 0, y2 = -sin(w) / r * md[1] * g * (rnd() < 0.5 ? -1 : 1);
        for (let i = 0; i < n; i++) { const y = c * y1 - r2 * y2; y2 = y1; y1 = y; if (i + o >= 0) x[i + o] += i < ns ? y * i / ns : y; }
      }
      return x;
    }
    const PL = [1, 1.59, 2.14, 2.65, 2.92, 3.5, 4.06, 4.6, 5.1, 6.2, 7.4, 8.8];
    // short mechanical metal / polymer contact
    function clack(x, t, o) {
      const m = [], n = o.n || 8, b = o.b === undefined ? 0.6 : o.b, tau = o.tau || 0.02;
      for (let i = 0; i < n; i++) { const r = PL[i % 12] * R(0.94, 1.06); m.push([o.f * r, pow(r, -(1.5 - b * 1.2)) * R(0.45, 1), tau * pow(r, -0.55) * R(0.7, 1.35)]); }
      const y = buf(min(0.6, tau * 7 + 0.01)); ring(y, 0, m, 1, 0.00015); norm(y); mix(x, y, t, o.g * 0.8);
      mix(x, N(0.02, { hp: 900 + 1200 * b, lp: 3500 + 9000 * b, a: 0.0001, h: 0.0005, d: 0.0012 + 0.0012 * (1 - b) }), t, o.g * (0.45 + b * 0.5));
      if (o.w) { mix(x, T(0.09, { f0: 300, f1: 115, ft: 0.008, a: 0.0005, d: 0.016 }), t, o.g * o.w); mix(x, N(0.05, { lp: 700, a: 0.0004, d: 0.008 }), t, o.g * o.w * 0.7); }
      return x;
    }
    // sliding friction with stick-slip chatter
    function scrape(x, t, dur, o) {
      const y = white(len(dur)), r = lfn(o.rate || 120), f0 = o.f0, f1 = o.f1 || f0, s = o.skew || 0.6;
      filt(y, 'bp', q => lerp(f0, f1, q / dur), o.q || 0.8); if (o.hp) filt(y, 'hp', o.hp);
      shape(y, q => { const u = q / dur, e = pow(sin(Math.PI * pow(clamp(u, 0, 1), s)), 1.2); return e * (1 - (o.rough || 0.6) + (o.rough || 0.6) * pow(r(q), 2) * 1.6); }); norm(y); return mix(x, y, t, o.g);
    }
    // cloud of tiny impacts, density decays with tau
    function grains(x, t0, t1, n, fn, tau) { for (let i = 0; i < n; i++) { const u = tau ? -Math.log(1 - rnd() * (1 - exp(-(t1 - t0) / tau))) * tau : rnd() * (t1 - t0); fn(t0 + u, u / (t1 - t0)); } return x; }
    const tick = (x, t, f, q, d, g) => mix(x, N(max(0.004, d * 7), { bp: [f, q], a: 0.00015, d }), t, g);
    const cloth = (x, t, dur, g, f) => { const y = N(dur, { bp: [f || 1900, 0.5], hp: 350, a: dur * 0.35, d: dur * 0.24 }); const r = lfn(55), r2 = lfn(9); shape(y, q => (0.25 + 0.75 * r(q)) * (0.4 + 0.6 * r2(q))); norm(y); return mix(x, y, t, g); };

    // DC-free, trimmed, faded, jointly normalised
    function fin(ch, pk, o) {
      o = o || {}; for (const x of ch) filt(x, 'hp', o.hp || 24, 0.7071);
      let p = 0; for (const x of ch) p = max(p, peakOf(x)); const g = p > 0 ? pk / p : 1, th = p * (o.floor || 0.0007); let last = 0;
      for (const x of ch) for (let i = x.length - 1; i > last; i--) if (x[i] > th || x[i] < -th) { last = i; break; }
      const n = min(ch[0].length, last + len(0.012)), nf = min(n >> 1, len(o.out || 0.03)), ni = 6;
      return ch.map(x => { const y = x.slice(0, n); for (let i = 0; i < n; i++) { let k = g; if (i < ni) k *= i / ni; if (i >= n - nf) { const u = (n - 1 - i) / nf; k *= u * u * (3 - 2 * u); } y[i] *= k; } return y; });
    }

    // 8-line feedback delay network, stereo wet signal. o.loop: the tail wraps around (seamless loops).
    function* verb(L, Rr, o) {
      const n = L.length, sz = o.size || 1.6, D = [1557, 1617, 1491, 1422, 1277, 1356, 1188, 1116].map(d => Math.round(d * sz * SR / 44100)), B = D.map(d => new Float32Array(d)), P = [0, 0, 0, 0, 0, 0, 0, 0], Z = new Float64Array(8), G = D.map(d => pow(10, -3 * d / SR / (o.rt || 2.5))), da = exp(-TAU * (o.damp || 4500) / SR), pre = (o.pre || 0.02) * SR | 0;
      const wl = new Float32Array(n), wr = new Float32Array(n), a = [142, 379, 107, 277].map(d => Math.round(d * 1.3 * SR / 44100)), dl = a.map(d => new Float32Array(d)), dr = a.map(d => new Float32Array(d + 23)), pa = [0, 0, 0, 0], pb = [0, 0, 0, 0], v = new Float64Array(8);
      const start = o.loop ? -min(n, (o.rt || 2.5) * 1.6 * SR | 0) : 0; let hl = 0, hr = 0; const hk = exp(-TAU * (o.low || 120) / SR);
      for (let i = start; i < n; i++) {
        let j = i - pre; if (j < 0) j = o.loop ? ((j % n) + n) % n : -1; let l = j < 0 ? 0 : L[j], r = j < 0 ? 0 : Rr[j]; hl = l + (hl - l) * hk; hr = r + (hr - r) * hk; l -= hl; r -= hr;
        for (let k = 0; k < 4; k++) { let b = dl[k], p = pa[k], z = b[p], q = l + z * 0.62; l = z - q * 0.62; b[p] = q; pa[k] = p + 1 === b.length ? 0 : p + 1; b = dr[k]; p = pb[k]; z = b[p]; q = r + z * 0.62; r = z - q * 0.62; b[p] = q; pb[k] = p + 1 === b.length ? 0 : p + 1; }
        let s = 0; for (let k = 0; k < 8; k++) { const y = B[k][P[k]] * G[k]; Z[k] = y + (Z[k] - y) * da; v[k] = Z[k]; s += v[k]; } s *= 0.25;
        for (let k = 0; k < 8; k++) { const b = B[k]; b[P[k]] = v[k] - s + (k & 1 ? r : l) + 1e-18; if (++P[k] === b.length) P[k] = 0; }
        if (i >= 0) { wl[i] = (v[0] - v[2] + v[4] - v[6]) * 0.5; wr[i] = (v[1] - v[3] + v[5] - v[7]) * 0.5; }
        if ((i & 65535) === 0) yield;
      }
      return [wl, wr];
    }
    const run = g => { let r; do r = g.next(); while (!r.done); return r.value; };
    const addVerb = (ch, wet, o) => { const w = run(verb(ch[0], ch[1] || ch[0], o)); mix(ch[0], w[0], 0, wet); if (ch[1]) mix(ch[1], w[1], 0, wet); return ch; };

    const def = (name, prio, grp, fn) => { RC[name] = { prio, grp, fn: () => { let h = 7; for (let i = 0; i < name.length; i++) h = Math.imul(h, 31) + name.charCodeAt(i) | 0; seed(h); return fn(); } }; };

    // =====================================================================================  WEAPONS
    // T blast length, crack level, cf/cd crack colour + decay, body [f0,f1,tau] low-pass sweep, bh/bd hold + decay, s sub sweep, sd/sg, form barrel formants, drive
    const GUN = {
      rifle: { T: 0.00042, crack: 1.0, cf: 3300, cd: 0.010, body: [5200, 560, 0.040], bh: 0.010, bd: 0.039, bg: 0.95, s: [190, 60, 0.020], sd: 0.080, sg: 1.05, form: [[470, 3, 0.45], [1180, 3.5, 0.55], [2350, 4, 0.45]], drive: 3.0, len: 0.50, tail: 1.7, tf: 2900, td: 0.27, slap: [0.071, 0.128, 0.205, 0.334], mech: [2350, 0.15, 0.026, 0.056, 0.010], far: [1500, 0.95] },
      heavy: { T: 0.00060, crack: 0.92, cf: 2500, cd: 0.012, body: [4300, 430, 0.052], bh: 0.014, bd: 0.051, bg: 1.05, s: [158, 47, 0.026], sd: 0.105, sg: 1.25, form: [[310, 3, 0.6], [780, 3.5, 0.6], [1750, 4, 0.45]], drive: 3.6, len: 0.58, tail: 1.9, tf: 2400, td: 0.31, slap: [0.078, 0.141, 0.232, 0.371], mech: [1650, 0.20, 0.034, 0.075, 0.016], far: [1250, 1.1] },
      smg: { T: 0.00030, crack: 0.16, cf: 1900, cd: 0.007, body: [2600, 420, 0.022], bh: 0.006, bd: 0.030, bg: 0.72, s: [150, 74, 0.012], sd: 0.038, sg: 0.62, form: [[620, 3, 0.55], [1350, 3, 0.5]], drive: 1.7, len: 0.30, tail: 0.8, tf: 1500, td: 0.12, slap: [0.06, 0.11, 0.17], mech: [2050, 0.55, 0.012, 0.040, 0.011], far: [900, 0.5], quiet: 1 },
      shotgun: { T: 0.00095, crack: 0.85, cf: 1900, cd: 0.016, body: [5600, 380, 0.075], bh: 0.028, bd: 0.082, bg: 1.25, s: [128, 40, 0.036], sd: 0.135, sg: 1.45, form: [[240, 2.5, 0.7], [610, 3, 0.65], [1300, 3, 0.4]], drive: 4.2, len: 0.75, tail: 2.2, tf: 2300, td: 0.37, slap: [0.082, 0.155, 0.251, 0.402], mech: null, far: [1100, 1.25] },
      lmg: { T: 0.00054, crack: 0.96, cf: 2800, cd: 0.012, body: [4700, 470, 0.050], bh: 0.012, bd: 0.045, bg: 1.05, s: [165, 50, 0.025], sd: 0.098, sg: 1.2, form: [[360, 3, 0.55], [920, 3.5, 0.6], [2000, 4, 0.45]], drive: 3.5, len: 0.55, tail: 1.9, tf: 2500, td: 0.31, slap: [0.074, 0.136, 0.222, 0.36], mech: [1450, 0.24, 0.030, 0.068, 0.020], belt: 1, far: [1300, 1.08] },
      sniper: { T: 0.00080, crack: 1.25, cf: 2700, cd: 0.018, body: [6800, 330, 0.085], bh: 0.030, bd: 0.110, bg: 1.25, s: [140, 34, 0.040], sd: 0.190, sg: 1.5, form: [[210, 2.5, 0.7], [540, 3, 0.6], [1500, 3, 0.45]], drive: 4.4, len: 0.95, tail: 3.2, tf: 3000, td: 0.52, slap: [0.095, 0.182, 0.301, 0.468, 0.69], mech: null, far: [1400, 1.5] },
      pistol: { T: 0.00036, crack: 0.95, cf: 2700, cd: 0.009, body: [4600, 640, 0.028], bh: 0.008, bd: 0.034, bg: 0.92, s: [235, 82, 0.014], sd: 0.055, sg: 0.95, form: [[560, 3, 0.5], [1450, 3.5, 0.6], [2700, 4, 0.4]], drive: 2.8, len: 0.40, tail: 1.2, tf: 2600, td: 0.19, slap: [0.066, 0.118, 0.186], mech: [2700, 0.22, 0.020, 0.046, 0.009], far: [1450, 0.75] }
    };
    function core(p, clean) {
      const x = buf(p.len), j = R(0.94, 1.06), q = R(0.96, 1.04), b = R(0.0034, 0.0056);
      blast(x, 0.0005, p.T * j, 1.7 * p.crack); blast(x, 0.0005 + b, p.T * 1.8, 0.7 * p.crack); blast(x, 0.0005 + b * 2.3, p.T * 2.6, -0.32 * p.crack);
      mix(x, N(0.16, { hp: 800, pk: [p.cf * j, 1.0, 9], a: 0.0002, h: 0.0016, d: p.cd * q }), 0.0004, 1.15 * p.crack);
      mix(x, N(0.24, { bp: [p.cf * 0.55 * q, 0.6], a: 0.0005, d: p.cd * 3.4 }), 0.0014, 0.5 * p.crack);
      mix(x, N(p.len * 0.95, { sw: [p.body[0] * j, p.body[1], p.body[2]], hp: 60, a: 0.0006, h: p.bh, d: p.bd * q, mod: (r => t => 0.65 + 0.7 * r(t))(lfn(420)) }), 0.0008, p.bg * 1.7);
      mix(x, N(p.len * 0.9, { bp: [p.body[1] * 0.85 * j, 0.45], hp: 90, a: 0.0012, h: p.bh * 1.2, d: p.bd * 1.25 }), 0.001, p.bg * 1.0);
      for (const f of p.form) mix(x, N(0.22, { bp: [f[0] * j, f[1]], a: 0.0006, h: p.bh * 0.6, d: p.bd * 0.55 }), 0.001, f[2]);
      mix(x, T(p.len * 0.95, { f0: p.s[0] * j, f1: p.s[1] * q, ft: p.s[2], a: 0.0009, h: p.bh, d: p.sd * 0.46 * q, dr: 1.6 }), 0.0006, p.sg * 0.62);
      mix(x, N(p.len * 0.95, { bp: [p.s[1] * 1.7, 0.9], hp: 40, a: 0.0015, h: p.bh, d: p.sd * 0.7 }), 0.0008, p.sg * 0.62);
      mix(x, T(p.len * 0.9, { f0: p.s[0] * 2.7, f1: p.s[1] * 2.1, ft: p.s[2] * 0.5, a: 0.0006, d: p.sd * 0.22 }), 0.0006, p.sg * 0.42);
      norm(x); sat(x, p.drive);
      filt(x, 'pk', 88, 0.8, 3); filt(x, 'pk', 480, 0.7, 1.5); filt(x, 'pk', 3500, 0.7, 2.5); filt(x, 'hs', 9500, 0.7, -3);
      if (p.quiet) filt(x, 'lp', 5200);
      shape(x, t => 1 + 0.55 * exp(-t / 0.006)); norm(x);
      if (p.mech && !clean) { const m = p.mech; clack(x, m[2] * j, { f: m[0] * q, tau: m[4], g: m[1], b: 0.65 }); clack(x, m[3] * j, { f: m[0] * 0.78 * q, tau: m[4] * 1.3, g: m[1] * 0.85, b: 0.5, w: 0.35 }); if (p.quiet) { clack(x, 0.003, { f: m[0] * 1.3, tau: 0.007, g: 0.32, b: 0.4 }); scrape(x, 0.006, 0.05, { f0: 2400, f1: 1500, g: 0.10 }); } }
      if (p.belt) for (let i = 0; i < 4; i++) clack(x, R(0.03, 0.15), { f: R(2600, 4200), tau: 0.006, g: R(0.03, 0.07), b: 0.7, n: 4 });
      return x;
    }
    // open-air tail: diffuse noise that darkens as it decays plus filtered copies of the shot bouncing off the buildings
    function tail(p, src, ch) {
      const n = p.tail, x = buf(n + 0.1), r1 = lfn(23), r2 = lfn(7);
      const a = N(n, { c: 'p', sw: [p.tf * R(0.9, 1.1), 260, n * 0.15], hp: 70, a: 0.016, h: 0.01, d: p.td, mod: t => 0.45 + 0.8 * r1(t) }); mix(x, a, 0.006, 0.62);
      const b = N(n, { c: 'b', lp: 620, hp: 45, a: 0.05, h: 0.03, d: p.td * 1.55, mod: t => 0.4 + 0.9 * r2(t) }); mix(x, b, 0.012, 0.5);
      const e = buf(n + 0.1);
      p.slap.forEach((t, i) => { const c = copy(src); filt(c, 'lp', 2900 * pow(0.66, i), 0.7); filt(c, 'hp', 130); mix(e, c, t * (1 + (ch ? 1 : -1) * R(0.015, 0.075)), 0.62 * pow(0.62, i) * (i % 2 === ch ? 1 : 0.62)); });
      apass(e, [3.1 + ch, 7.7, 13.1 + ch * 1.7], 0.55); mix(x, e, 0, 0.85); return x;
    }
    function tailIn(p, src, ch) {
      const x = buf(0.95), q = p.quiet ? 0.5 : 1; for (let i = 0; i < 16; i++) { const t = 0.004 + 0.075 * pow(rnd(), 1.4), c = copy(src.subarray(0, min(src.length, len(0.22)))); if (i < 9) { filt(c, 'lp', R(1800, 5200) * exp(-t * 9)); mix(x, c, t, (rnd() < 0.5 ? -1 : 1) * 0.30 * exp(-t * 22)); } }
      for (const f of [92, 143, 224, 310, 455]) mix(x, N(0.7, { bp: [f * R(0.95, 1.05), 7], a: 0.006, d: 0.085 }), 0.004, 0.24); mix(x, N(0.9, { c: 'p', sw: [3800, 420, 0.10], hp: 120, a: 0.007, h: 0.012, d: 0.105 * (0.7 + p.td) }), 0.004, 0.75 * q); return apass(x, [2.3 + ch, 5.9 + ch], 0.5);
    }
    Object.keys(GUN).forEach((id, gi) => {
      const p = GUN[id];
      for (let v = 0; v < 4; v++) def('own.' + id + '.' + v, v < 2 ? 1 : 3, 'sfx', () => {
        const m = core(p), n = m.length, side = N(p.len, { sw: [6500, 900, p.body[2] * 1.4], hp: 420, a: 0.001, h: p.bh, d: p.bd * 1.15 }), s2 = N(p.len, { bp: [1500, 0.5], hp: 300, a: 0.004, d: p.bd * 1.8 }); const L = buf(p.len), Q = buf(p.len), w = p.quiet ? 0.12 : 0.30;
        for (let i = 0; i < n; i++) { const s = side[i] * w + s2[i] * w * 0.5; L[i] = m[i] + s; Q[i] = m[i] - s; } sat(L, 1.15); sat(Q, 1.15); return fin([L, Q], 0.92, { hp: 28, out: 0.08 });
      });
      for (let v = 0; v < 3; v++) def('tail.' + id + '.' + v, 2 + (v > 0 ? 2 : 0), 'sfx', () => { const c = core(p, 1); return fin([tail(p, c, 0), tail(p, c, 1)], 0.85, { hp: 34, out: 0.3 }); });
      for (let v = 0; v < 2; v++) def('room.' + id + '.' + v, 3, 'sfx', () => { const c = core(p, 1); return fin([tailIn(p, c, 0), tailIn(p, c, 1)], 0.85, { hp: 45, out: 0.12 }); });
      for (let v = 0; v < 3; v++) def('tp.' + id + '.' + v, 2 + v, 'sfx', () => { const c = core(p), x = buf(p.len + 0.5), t = tail(p, c, v & 1); mix(x, c, 0, 1); mix(x, shape(t.subarray(0, len(p.len + 0.45)), q => exp(-q * 3)), 0, 0.42); return fin([x], 0.92, { hp: 32, out: 0.15 }); });
      for (let v = 0; v < 2; v++) def('far.' + id + '.' + v, 3 + v, 'sfx', () => {
        const c = core(p, 1), x = buf(p.tail * 0.9 + 0.8), f = p.far[0], k = p.far[1]; const a = copy(c); filt(a, 'lp', f * 1.5); filt(a, 'lp', f * 1.8); filt(a, 'pk', 620, 0.7, 4); norm(a); mix(x, a, 0.002, 0.95); mix(x, T(0.5, { f0: p.s[0] * 0.75, f1: p.s[1] * 0.85, ft: 0.05, a: 0.004, h: 0.012, d: 0.085 * k }), 0.002, 0.42);
        if (!p.quiet) { const h = copy(c); filt(h, 'hp', 1400); filt(h, 'lp', 4200); norm(h); mix(x, h, 0, 0.34); }
        [0.063, 0.139, 0.227, 0.362, 0.54].forEach((t, i) => { const e = copy(a); filt(e, 'lp', f * pow(0.72, i + 1)); norm(e); mix(x, e, t * R(0.92, 1.1), 0.36 * pow(0.72, i)); }); apass(x, [4.7, 11.3, 19.1], 0.42);
        const r = lfn(11); mix(x, N(p.tail * 0.9, { c: 'p', sw: [f * 0.9, 170, 0.35 * k], hp: 50, a: 0.03, h: 0.04, d: 0.30 * k, mod: t => 0.35 + 0.9 * r(t) }), 0.01, 0.42); return fin([x], 0.9, { hp: 30, out: 0.35 });
      });
    });
    // --- handling. w weight, f metal pitch, b brightness, pol polymer
    const HND = { rifle: { f: 2050, w: 0.5, b: 0.55, t: 0.016 }, heavy: { f: 1450, w: 0.75, b: 0.6, t: 0.026 }, smg: { f: 2500, w: 0.35, b: 0.5, t: 0.012 }, shotgun: { f: 1250, w: 0.85, b: 0.5, t: 0.020 }, lmg: { f: 1150, w: 1.0, b: 0.55, t: 0.030 }, sniper: { f: 1700, w: 0.7, b: 0.62, t: 0.024 }, pistol: { f: 2900, w: 0.3, b: 0.6, t: 0.012 } };
    const G1 = 'sfx';
    Object.keys(HND).forEach(id => {
      const h = HND[id], F = h.f, big = id === 'lmg';
      for (let v = 0; v < 2; v++) {
        def(`magout.${id}.${v}`, 5, G1, () => { const x = buf(0.55); clack(x, 0.004, { f: F * 1.45, tau: 0.006, g: 0.6, b: 0.75, n: 6 }); scrape(x, 0.018, big ? 0.24 : 0.13, { f0: F * 0.9, f1: F * 1.7, q: 0.7, g: 0.34, rate: 160 }); clack(x, big ? 0.20 : 0.115, { f: F * 0.62, tau: h.t * 1.3, g: 0.62, b: 0.35, w: h.w * 0.7 }); clack(x, big ? 0.26 : 0.15, { f: F * 0.9, tau: 0.008, g: 0.18, b: 0.4 }); cloth(x, 0.10, 0.30, 0.15); if (big) for (let i = 0; i < 9; i++) clack(x, R(0.05, 0.40), { f: R(2600, 4600), tau: 0.008, g: R(0.06, 0.2), n: 4 }); return fin([x], 0.8, { hp: 60 }); });
        def(`magin.${id}.${v}`, 5, G1, () => { const x = buf(0.6); clack(x, 0.003, { f: F * 0.8, tau: h.t * 0.8, g: 0.38, b: 0.4 }); scrape(x, 0.004, 0.04, { f0: F * 1.5, f1: F, q: 0.8, g: 0.28 }); const t = 0.036; clack(x, t, { f: F * 0.55, tau: h.t * 1.5, g: 1.0, b: 0.42, w: h.w }); clack(x, t + 0.009, { f: F * 1.55, tau: 0.007, g: 0.55, b: 0.8, n: 6 }); clack(x, t + R(0.07, 0.10), { f: F * 0.7, tau: 0.010, g: 0.16, b: 0.3, w: 0.3 }); cloth(x, 0.10, 0.28, 0.12); if (big) { for (let i = 0; i < 12; i++) clack(x, 0.07 + R(0, 0.34), { f: R(2400, 4800), tau: 0.009, g: R(0.05, 0.2), n: 4 }); clack(x, 0.40, { f: 900, tau: 0.03, g: 0.7, b: 0.45, w: 0.8 }); } return fin([x], 0.88, { hp: 55 }); });
        def(`bolt.${id}.${v}`, 5, G1, () => { const x = buf(0.5), s = id === 'pistol' ? 0.026 : 0.046; scrape(x, 0, s + 0.008, { f0: F * 0.9, f1: F * 1.6, g: 0.34, rate: 240, skew: 0.8 }); clack(x, s * 0.45, { f: F * 0.8, tau: 0.01, g: 0.34, b: 0.5 }); clack(x, s, { f: F * 0.66, tau: h.t * 1.8, g: 1.0, b: 0.62, w: h.w * 0.9, n: 10 }); clack(x, s + 0.007, { f: F * 1.5, tau: h.t, g: 0.5, b: 0.85 }); ring(x, s, [[F * 0.33, 0.12, 0.05], [F * 1.93, 0.06, 0.07]], 1, 0.001); clack(x, s + 0.055, { f: F, tau: 0.008, g: 0.12, b: 0.4 }); return fin([x], 0.88, { hp: 55 }); });
        def(`draw.${id}.${v}`, 6, G1, () => { const x = buf(0.62); cloth(x, 0, 0.42, 0.55, 1500); cloth(x, 0.08, 0.3, 0.3, 3200); clack(x, 0.15 + R(0, 0.03), { f: F * 0.7, tau: h.t, g: 0.42, b: 0.35, w: h.w * 0.8 }); clack(x, 0.24 + R(0, 0.03), { f: F * 1.1, tau: 0.010, g: 0.28, b: 0.45 }); clack(x, 0.31 + R(0, 0.03), { f: F * 1.5, tau: 0.007, g: 0.16, b: 0.5 }); return fin([x], 0.7, { hp: 60 }); });
      }
      def(`ads.${id}.0`, 6, G1, () => { const x = buf(0.26); cloth(x, 0, 0.2, 0.6, 1700); clack(x, 0.045, { f: F * 0.9, tau: 0.007, g: 0.22, b: 0.25 }); clack(x, 0.10, { f: F * 1.3, tau: 0.005, g: 0.12, b: 0.3 }); return fin([x], 0.6, { hp: 90 }); });
      def(`empty.${id}.0`, 5, G1, () => { const x = buf(0.18); clack(x, 0.002, { f: F * 1.35, tau: 0.007, g: 0.9, b: 0.7, w: 0.2 }); clack(x, 0.013, { f: F * 0.9, tau: 0.010, g: 0.45, b: 0.4 }); return fin([x], 0.8, { hp: 90 }); });
    });
    for (let v = 0; v < 3; v++) def('shellin.' + v, 5, G1, () => { const x = buf(0.34); scrape(x, 0, 0.06, { f0: 1500, f1: 2600, g: 0.32 }); clack(x, 0.012, { f: 950, tau: 0.010, g: 0.4, b: 0.25, w: 0.4 }); clack(x, 0.062, { f: 1500 * R(0.95, 1.05), tau: 0.014, g: 0.9, b: 0.55, w: 0.5 }); clack(x, 0.075, { f: 2900, tau: 0.008, g: 0.42, b: 0.8 }); ring(x, 0.062, [[610, 0.10, 0.03], [3850, 0.05, 0.05]], 1, 0.001); return fin([x], 0.8, { hp: 60 }); });
    for (let v = 0; v < 2; v++) {
      def('pump.' + v, 4, G1, () => { const x = buf(0.62); clack(x, 0.008, { f: 1300, tau: 0.01, g: 0.25, b: 0.4 }); scrape(x, 0.01, 0.12, { f0: 900, f1: 1900, q: 0.6, g: 0.42, rate: 190, skew: 0.8 }); clack(x, 0.118, { f: 820, tau: 0.026, g: 0.95, b: 0.55, w: 0.9, n: 10 }); clack(x, 0.126, { f: 2100, tau: 0.012, g: 0.5, b: 0.75 }); scrape(x, 0.19, 0.13, { f0: 2000, f1: 1000, q: 0.6, g: 0.36, rate: 190, skew: 1.3 }); clack(x, 0.318, { f: 690, tau: 0.030, g: 1.0, b: 0.5, w: 1.1, n: 10 }); clack(x, 0.327, { f: 1850, tau: 0.016, g: 0.55, b: 0.8 }); ring(x, 0.318, [[415, 0.10, 0.06], [2730, 0.04, 0.09]], 1, 0.001); return fin([x], 0.9, { hp: 50 }); });
      def('cycle.' + v, 4, G1, () => { const x = buf(1.0); clack(x, 0.028, { f: 1900, tau: 0.014, g: 0.62, b: 0.6, w: 0.35 }); scrape(x, 0.07, 0.19, { f0: 1300, f1: 2600, q: 0.8, g: 0.34, rate: 260, skew: 0.8 }); clack(x, 0.262, { f: 980, tau: 0.026, g: 0.85, b: 0.55, w: 0.7, n: 10 }); clack(x, 0.29, { f: 3400, tau: 0.03, g: 0.16, b: 0.8, n: 5 }); scrape(x, 0.335, 0.19, { f0: 2600, f1: 1200, q: 0.8, g: 0.32, rate: 260, skew: 1.3 }); clack(x, 0.528, { f: 860, tau: 0.024, g: 0.9, b: 0.5, w: 0.85, n: 10 }); clack(x, 0.645, { f: 1650, tau: 0.02, g: 0.8, b: 0.65, w: 0.5 }); clack(x, 0.655, { f: 3100, tau: 0.01, g: 0.35, b: 0.85 }); return fin([x], 0.88, { hp: 50 }); });
    }

    // =====================================================================================  FEET, BODY
    const ST = {
      concrete: { th: [118, 62, 0.022, 0.60], kn: [820, 1.1, 0.0075, 0.55], tk: [2500, 0.9, 0.0028, 0.42], gr: [16, 2200, 7000, 0.0011, 0.13], sc: [3000, 0.6, 0.085, 0.13] },
      metal: { th: [105, 70, 0.024, 0.50], kn: [640, 1.4, 0.012, 0.5], tk: [2900, 1.2, 0.003, 0.40], gr: [5, 2500, 6000, 0.001, 0.08], sc: [2600, 0.8, 0.06, 0.09], md: [[171, 0.5, 0.085], [263, 0.6, 0.10], [402, 0.5, 0.08], [611, 0.42, 0.07], [957, 0.30, 0.055], [1433, 0.20, 0.045], [2210, 0.13, 0.03], [3470, 0.07, 0.022]] },
      wood: { th: [128, 78, 0.028, 0.75], kn: [430, 1.6, 0.014, 0.75], tk: [1700, 1.0, 0.003, 0.26], gr: [4, 1500, 3500, 0.0014, 0.07], sc: [1700, 0.7, 0.06, 0.09], md: [[148, 0.6, 0.032], [236, 0.6, 0.030], [371, 0.45, 0.022], [548, 0.3, 0.017], [905, 0.15, 0.011]] },
      tile: { th: [125, 72, 0.017, 0.45], kn: [1150, 1.3, 0.006, 0.55], tk: [3600, 1.2, 0.0024, 0.58], gr: [5, 3000, 8000, 0.0009, 0.08], sc: [3600, 0.7, 0.05, 0.08], md: [[1320, 0.16, 0.012], [2470, 0.12, 0.010]] },
      sand: { th: [92, 55, 0.030, 0.55], kn: [330, 0.8, 0.020, 0.5], tk: null, gr: [110, 900, 4200, 0.0016, 0.20], sc: [1500, 0.5, 0.17, 0.42] },
      glass: { th: [112, 64, 0.020, 0.50], kn: [900, 1.1, 0.007, 0.45], tk: [3800, 1.0, 0.003, 0.40], gr: [10, 2500, 7000, 0.001, 0.12], sc: [4200, 0.6, 0.09, 0.14], sh: 26 },
      plaster: { th: [115, 66, 0.024, 0.60], kn: [560, 1.0, 0.012, 0.55], tk: [1900, 0.8, 0.0035, 0.26], gr: [34, 1400, 5200, 0.0015, 0.15], sc: [2100, 0.5, 0.11, 0.22] },
      leaf: { th: [90, 56, 0.026, 0.42], kn: [380, 0.8, 0.016, 0.35], tk: null, gr: [70, 2200, 8200, 0.0017, 0.26], sc: [3900, 0.45, 0.16, 0.34] }
    };
    function foot(x, t, s, g, k) {
      const j = R(0.9, 1.12); mix(x, T(0.2, { f0: s.th[0] * j, f1: s.th[1] * j, ft: 0.012, a: 0.0015, d: s.th[2] }), t, s.th[3] * g); mix(x, N(0.1, { bp: [s.kn[0] * j, s.kn[1]], a: 0.0007, d: s.kn[2] }), t, s.kn[3] * g); mix(x, N(0.08, { lp: 420, a: 0.001, d: 0.016 }), t, 0.4 * g);
      if (s.tk) mix(x, N(0.03, { bp: [s.tk[0] * j, s.tk[1]], a: 0.0002, d: s.tk[2] }), t, s.tk[3] * g);
      if (s.md) { const y = buf(0.5); ring(y, 0, s.md.map(m => [m[0] * j * R(0.985, 1.015), m[1] * R(0.6, 1.2), m[2] * k]), 1, 0.0008); norm(y); mix(x, y, t, 0.42 * g); }
      grains(x, t + 0.002, t + 0.12, s.gr[0], (q, u) => tick(x, q, R(s.gr[1], s.gr[2]), 1.4, s.gr[3] * R(0.6, 1.6), s.gr[4] * g * R(0.25, 1) * (1 - u * 0.6)), 0.045);
      if (s.sh) grains(x, t + 0.002, t + 0.16, s.sh, q => { const f = R(3000, 9500); ring(x, q, [[f, 1, R(0.004, 0.02)], [f * 1.51, 0.5, 0.006]], R(0.03, 0.17) * g, 0.0002); }, 0.05);
    }
    Object.keys(ST).forEach(id => {
      const s = ST[id];
      for (let v = 0; v < 5; v++) def(`step.${id}.${v}`, v < 3 ? 2 : 4, G1, () => { const x = buf(0.6); foot(x, 0.004, s, 1, 1); const d = R(0.055, 0.078); foot(x, 0.004 + d, s, 0.36, 0.7); const c = N(s.sc[2] * 1.7, { bp: [s.sc[0] * R(0.85, 1.15), s.sc[1]], a: s.sc[2] * 0.45, d: s.sc[2] * 0.35, mod: (r => t => 0.3 + r(t))(lfn(90)) }); mix(x, c, 0.03, s.sc[3]); return fin([x], 0.8, { hp: 45, out: 0.05 }); });
      for (let v = 0; v < 2; v++) def(`land.${id}.${v}`, 5, G1, () => { const x = buf(0.9); foot(x, 0.003, s, 1, 1.2); foot(x, 0.003 + R(0.018, 0.035), s, 0.85, 1.2); mix(x, T(0.3, { f0: 105, f1: 46, ft: 0.03, a: 0.002, d: 0.055 }), 0.003, 0.95); mix(x, N(0.2, { lp: 260, a: 0.002, d: 0.035 }), 0.003, 0.7); cloth(x, 0.015, 0.34, 0.28, 1300); clack(x, 0.05, { f: 1700, tau: 0.01, g: 0.14, b: 0.35 }); clack(x, 0.11, { f: 2600, tau: 0.008, g: 0.09, b: 0.4 }); sat(norm(x), 1.6); return fin([x], 0.88, { hp: 38, out: 0.08 }); });
    });
    for (let v = 0; v < 6; v++) def('gear.' + v, 4, G1, () => { const x = buf(0.36); cloth(x, 0, R(0.2, 0.3), 0.8, R(1300, 2200)); cloth(x, 0.05, 0.2, 0.35, 4000); const n = RI(1, 3); for (let i = 0; i < n; i++) clack(x, R(0.02, 0.2), { f: R(1500, 3800), tau: R(0.004, 0.012), g: R(0.08, 0.26), b: 0.35, n: 5 }); return fin([x], 0.6, { hp: 120, out: 0.05 }); });
    [['slide.hard', 2500, 0.9, 1], ['slide.soft', 1300, 0.6, 0]].forEach(q => { for (let v = 0; v < 2; v++) def(q[0] + '.' + v, 5, G1, () => { const x = buf(1.0), r = lfn(70), r2 = lfn(14); foot(x, 0.002, q[3] ? ST.concrete : ST.sand, 0.55, 1); const y = N(0.92, { c: 'p', bp: [q[1] * 0.5, 0.45], hp: 160, a: 0.05, h: 0.16, d: 0.22, mod: t => (0.35 + 0.8 * r(t)) * (0.5 + 0.7 * r2(t)) }), z = N(0.92, { bp: [q[1] * 1.7, 0.6], a: 0.04, h: 0.12, d: 0.17, mod: t => pow(r(t), 2) + 0.15 }); mix(x, y, 0.01, 0.75); mix(x, z, 0.01, 0.34); grains(x, 0.03, 0.75, 60, t => tick(x, t, R(1600, 6500), 1.3, 0.0012, R(0.03, 0.16)), 0.25); cloth(x, 0, 0.6, 0.3, 1100); for (let i = 0; i < 5; i++) clack(x, R(0.04, 0.6), { f: R(1500, 3500), tau: 0.01, g: R(0.04, 0.13), b: 0.35 }); mix(x, T(0.4, { f0: 90, f1: 50, ft: 0.05, a: 0.003, d: 0.09 }), 0.002, 0.45); return fin([x], 0.8, { hp: 45, out: 0.12 }); }); });
    for (let v = 0; v < 2; v++) {
      def('jump.' + v, 5, G1, () => { const x = buf(0.42); mix(x, N(0.12, { bp: [1500, 0.5], a: 0.02, d: 0.025 }), 0, 0.5); mix(x, T(0.1, { f0: 110, f1: 70, ft: 0.02, a: 0.003, d: 0.02 }), 0.002, 0.35); cloth(x, 0.01, 0.36, 0.7, 1300); clack(x, 0.09, { f: 2200, tau: 0.008, g: 0.14, b: 0.35 }); return fin([x], 0.7, { hp: 60, out: 0.06 }); });
      def('mantle.' + v, 5, G1, () => { const x = buf(0.75); for (const t of [0.004, 0.045]) { mix(x, N(0.09, { bp: [900, 0.6], a: 0.0008, d: 0.011 }), t, 0.8); mix(x, T(0.1, { f0: 170, f1: 85, ft: 0.012, a: 0.001, d: 0.02 }), t, 0.6); } cloth(x, 0.05, 0.5, 0.65, 1200); scrape(x, 0.12, 0.3, { f0: 900, f1: 1800, g: 0.22, rate: 70 }); clack(x, 0.2, { f: 1800, tau: 0.012, g: 0.2, b: 0.4 }); clack(x, 0.33, { f: 2500, tau: 0.008, g: 0.13, b: 0.4 }); mix(x, T(0.12, { f0: 100, f1: 60, ft: 0.02, a: 0.002, d: 0.025 }), 0.42, 0.55); return fin([x], 0.75, { hp: 50, out: 0.08 }); });
      def('swing.' + v, 5, G1, () => { const x = buf(0.5), d = 0.24, y = white(len(d)); filt(y, 'bp', t => 500 + 1900 * pow(sin(Math.PI * clamp(t / d, 0, 1)), 2), 1.3); shape(y, t => pow(sin(Math.PI * clamp(t / d, 0, 1)), 2.2)); norm(y); mix(x, y, 0.01, 0.9); cloth(x, 0, 0.4, 0.3, 1300); clack(x, 0.03, { f: 2100, tau: 0.01, g: 0.10, b: 0.4 }); return fin([x], 0.7, { hp: 90, out: 0.05 }); });
      def('melee.' + v, 5, G1, () => { const x = buf(0.6); mix(x, T(0.25, { f0: 190, f1: 58, ft: 0.018, a: 0.0008, h: 0.004, d: 0.05, dr: 2 }), 0.001, 1); mix(x, N(0.12, { sw: [4500, 400, 0.012], a: 0.0004, d: 0.02 }), 0.001, 0.9); mix(x, N(0.1, { bp: [900, 1.2], a: 0.001, d: 0.018 }), 0.004, 0.5); sat(norm(x), 2.2); const m = buf(0.4); ring(m, 0, [[2870, 0.5, 0.05], [4310, 0.4, 0.045], [6890, 0.25, 0.03], [9120, 0.12, 0.02]], 1, 0.004); mix(x, norm(m), 0.012, 0.14); scrape(x, 0.01, 0.08, { f0: 5200, f1: 3400, q: 1.2, g: 0.14 }); cloth(x, 0.02, 0.25, 0.16, 1300); return fin([x], 0.9, { hp: 40, out: 0.06 }); });
    }
    for (let v = 0; v < 4; v++) def('hurt.' + v, 3, G1, () => { const x = buf(0.55), y = buf(0.55); mix(x, T(0.35, { f0: 175 * R(0.9, 1.1), f1: 44, ft: 0.022, a: 0.0012, h: 0.006, d: 0.07, dr: 1.8 }), 0.001, 1); mix(x, N(0.25, { sw: [2600, 180, 0.02], a: 0.0006, h: 0.003, d: 0.028 }), 0.001, 0.85); mix(x, N(0.08, { bp: [2400, 0.8], a: 0.0003, d: 0.006 }), 0.0005, 0.3); mix(x, N(0.14, { bp: [700 * R(0.8, 1.2), 1.4], a: 0.004, d: 0.026, mod: (r => t => r(t))(lfn(150)) }), 0.012, 0.35); sat(norm(x), 2.4); for (let i = 0; i < x.length; i++) y[i] = x[i]; apass(y, [2.7, 6.1], 0.4); cloth(x, 0.02, 0.24, 0.12, 1500); cloth(y, 0.03, 0.24, 0.12, 1300); return fin([x, y], 0.9, { hp: 32, out: 0.08 }); });
    def('heart.0', 4, G1, () => { const x = buf(0.62); const b = (t, g, f) => { mix(x, T(0.3, { f0: f * 1.6, f1: f, ft: 0.02, a: 0.007, h: 0.008, d: 0.045, dr: 1.4 }), t, g); mix(x, N(0.14, { lp: 150, l2: 1, a: 0.008, d: 0.028 }), t, g * 0.45); }; b(0.004, 1, 46); b(0.225, 0.68, 55); return fin([x], 0.9, { hp: 26, out: 0.1 }); });

    // =====================================================================================  IMPACTS
    const imp = (id, n, fn) => { for (let v = 0; v < n; v++) def(`imp.${id}.${v}`, v < 2 ? 3 : 5, G1, () => { const x = buf(1.1); fn(x, v); return fin([x], 0.85, { hp: 60, out: 0.06 }); }); };
    const hitB = (x, f0, f1, d, g) => { mix(x, T(d * 6, { f0, f1, ft: 0.007, a: 0.0004, d: d * 0.8 }), 0.0005, g * 0.6); mix(x, N(d * 6, { bp: [f1 * 1.8, 0.7], a: 0.0005, d }), 0.0005, g * 0.75); };
    imp('concrete', 4, x => { blast(x, 0.0003, 0.00022, 0.8); hitB(x, 300, 125, 0.014, 0.6); mix(x, N(0.12, { sw: [9000, 900, 0.010], hp: 260, a: 0.0002, h: 0.001, d: 0.013 }), 0.0004, 1); mix(x, N(0.06, { bp: [R(1500, 2300), 2.2], a: 0.0003, d: 0.009 }), 0.0006, 0.55); sat(norm(x), 1.9); mix(x, N(0.2, { bp: [3200, 0.5], a: 0.012, d: 0.035 }), 0.004, 0.10); grains(x, 0.02, 0.5, 22, (t, u) => tick(x, t, R(1400, 6200), 2, R(0.0008, 0.0025), R(0.02, 0.16) * (1 - u)), 0.13); });
    imp('plaster', 3, x => { hitB(x, 260, 100, 0.018, 0.8); mix(x, N(0.16, { sw: [4200, 500, 0.016], hp: 150, a: 0.0004, h: 0.002, d: 0.020 }), 0.0004, 1); sat(norm(x), 1.6); mix(x, N(0.3, { bp: [1700, 0.45], a: 0.02, d: 0.05 }), 0.004, 0.14); grains(x, 0.02, 0.55, 30, (t, u) => tick(x, t, R(900, 3800), 1.6, R(0.001, 0.003), R(0.02, 0.13) * (1 - u)), 0.15); });
    imp('metal', 5, (x, v) => { const f = R(330, 760) * (v === 4 ? 0.6 : 1), m = []; for (let i = 0; i < 12; i++) { const r = PL[i] * R(0.96, 1.05); m.push([f * r, pow(r, -0.35) * R(0.35, 1), R(0.05, 0.16) * pow(r, -0.5)]); } const y = buf(1.0); ring(y, 0, m, 1, 0.0002); norm(y); mix(x, y, 0.0004, 0.62); hitB(x, 340, 150, 0.012, 0.55); mix(x, N(0.05, { hp: 1800, a: 0.0002, h: 0.0008, d: 0.004 }), 0.0003, 0.95); sat(norm(x), 1.7); if (v & 1) { const z = buf(0.3); ring(z, 0, [[R(2300, 3300), 1, 0.06], [R(4100, 5600), 0.5, 0.04]], 1, 0.001); mix(x, norm(z), 0.001, 0.16); } });
    imp('wood', 3, x => { const f = R(180, 260); hitB(x, 330, 140, 0.016, 0.7); const y = buf(0.4); ring(y, 0, [[f, 1, 0.026], [f * 1.83, 0.75, 0.020], [f * 2.9, 0.5, 0.014], [f * 4.3, 0.35, 0.009], [f * 6.8, 0.2, 0.006]], 1, 0.0004); norm(y); mix(x, y, 0.0004, 0.8); mix(x, N(0.08, { sw: [6000, 700, 0.008], hp: 300, a: 0.0002, d: 0.009 }), 0.0003, 0.8); sat(norm(x), 1.7); grains(x, 0.006, 0.2, 14, (t, u) => tick(x, t, R(1200, 4200), 2.5, R(0.001, 0.003), R(0.04, 0.22) * (1 - u)), 0.05); });
    imp('tile', 3, x => { blast(x, 0.0003, 0.0002, 0.7); mix(x, N(0.05, { hp: 1500, a: 0.0002, h: 0.0006, d: 0.006 }), 0.0003, 1); const y = buf(0.3), f = R(1500, 2100); ring(y, 0, [[f, 1, 0.014], [f * 1.72, 0.8, 0.012], [f * 2.61, 0.6, 0.009], [f * 3.4, 0.4, 0.007]], 1, 0.0002); mix(x, norm(y), 0.0004, 0.6); hitB(x, 280, 130, 0.012, 0.5); sat(norm(x), 1.6); grains(x, 0.02, 0.6, 20, (t, u) => { const q = R(2300, 6800); ring(x, t, [[q, 1, R(0.004, 0.014)], [q * 1.63, 0.5, 0.005]], R(0.02, 0.13) * (1 - u), 0.0002); }, 0.16); });
    imp('sand', 3, x => { hitB(x, 190, 70, 0.026, 0.9); mix(x, N(0.2, { sw: [2600, 320, 0.02], a: 0.0012, h: 0.003, d: 0.026 }), 0.0004, 1); sat(norm(x), 1.4); mix(x, N(0.4, { bp: [2100, 0.45], a: 0.02, d: 0.06, mod: (r => t => 0.3 + r(t))(lfn(120)) }), 0.006, 0.22); grains(x, 0.03, 0.5, 60, (t, u) => tick(x, t, R(900, 3600), 1.2, R(0.001, 0.0026), R(0.01, 0.09) * (1 - u)), 0.14); });
    imp('leaf', 3, x => { mix(x, N(0.12, { bp: [3400, 0.5], a: 0.0012, d: 0.018 }), 0, 1); hitB(x, 210, 90, 0.014, 0.4); grains(x, 0.004, 0.42, 70, (t, u) => tick(x, t, R(2000, 8000), 1.3, R(0.0009, 0.0028), R(0.04, 0.26) * (1 - u)), 0.11); });
    imp('glass', 3, x => { blast(x, 0.0003, 0.00016, 0.6); mix(x, N(0.06, { hp: 2600, a: 0.0002, h: 0.001, d: 0.007 }), 0.0003, 1); grains(x, 0.001, 0.45, 34, (t, u) => { const q = R(2500, 9800); ring(x, t, [[q, 1, R(0.006, 0.035)], [q * 1.47, 0.5, 0.012]], R(0.05, 0.3) * (1 - u * 0.8), 0.0002); }, 0.07); });
    for (let v = 0; v < 5; v++) def('rico.' + v, 5, G1, () => { // tumbling fragment: falling whine with fast warble
      const d = R(0.34, 0.62), x = buf(d + 0.02), f0 = R(2300, 3900), f1 = f0 * R(0.34, 0.52), w0 = R(70, 130), y = N(d, { bp: [3600, 0.5], a: 0.002, d: d * 0.25 }); let p = 0, q = 0, w = 0; const j = lfn(30);
      for (let i = 0; i < x.length; i++) { const t = i / SR, u = t / d, f = f1 + (f0 - f1) * exp(-u * 2.3); w += w0 * (1 - u * 0.55) / SR; p += f * (1 + 0.022 * sin(TAU * w) + 0.02 * j(t)) / SR; q += f * 1.503 / SR; x[i] = (sin(TAU * p) * 0.7 + sin(TAU * p * 2) * 0.22 + sin(TAU * q) * 0.16) * (0.55 + 0.45 * sin(TAU * w)); }
      ad(x, 0.004, 0.02, d * 0.27); norm(x, 0.7); mix(x, y, 0, 0.22); filt(x, 'hp', 500); mix(x, N(0.03, { hp: 2000, a: 0.0002, d: 0.003 }), 0.0005, 0.35); return fin([x], 0.7, { hp: 200, out: 0.08 });
    });
    for (let v = 0; v < 4; v++) def('flesh.' + v, 4, G1, () => { const x = buf(0.4); hitB(x, 210 * R(0.9, 1.1), 72, 0.030, 1); mix(x, N(0.12, { sw: [3800, 380, 0.010], a: 0.0004, h: 0.001, d: 0.013 }), 0.0004, 0.9); mix(x, N(0.16, { bp: [R(650, 1000), 1.6], a: 0.003, d: 0.022, mod: (r => t => pow(r(t), 1.6))(lfn(210)) }), 0.006, 0.55); sat(norm(x), 1.8); cloth(x, 0.004, 0.12, 0.14, 1800); return fin([x], 0.85, { hp: 50, out: 0.05 }); });
    for (let v = 0; v < 5; v++) def('whiz.' + v, 3, G1, () => { const x = buf(0.42); if (v < 3) { blast(x, 0.001, 0.00020, 1.0); blast(x, 0.0014, 0.00018, -0.7); mix(x, N(0.05, { hp: 1900, a: 0.0002, h: 0.0005, d: 0.0042 }), 0.001, 0.8); sat(norm(x), 1.7); } const d = R(0.16, 0.26), y = white(len(d)), f = R(3400, 5200); filt(y, 'bp', t => 900 + f * exp(-t / (d * 0.3)), 2.0); ad(y, v < 3 ? 0.004 : 0.03, 0.008, d * 0.2); norm(y); mix(x, y, 0.001, v < 3 ? 0.38 : 0.8); mix(x, N(0.3, { bp: [1100, 0.5], a: 0.02, d: 0.05 }), 0.004, 0.10); return fin([x], 0.8, { hp: 180, out: 0.05 }); });
    // --- brass and hulls
    const brass = (x, t, g, f) => { ring(x, t, [[f, 0.5, 0.035], [f * 1.47, 0.9, 0.05], [f * 2.09, 0.8, 0.04], [f * 2.83, 0.45, 0.028]], g * 0.5, 0.0002); tick(x, t, 5200, 1, 0.0009, g * 0.7); };
    for (let v = 0; v < 4; v++) def('shell.hard.' + v, 4, G1, () => { const x = buf(0.6), f = R(3000, 3900); let t = 0.001, g = 1, d = R(0.09, 0.14); for (let i = 0; i < 4; i++) { brass(x, t, g, f * R(0.96, 1.05)); if (rnd() < 0.6) brass(x, t + R(0.008, 0.02), g * 0.4, f * R(1.0, 1.2)); t += d; d *= 0.58; g *= 0.5; } return fin([x], 0.7, { hp: 700, out: 0.05 }); });
    for (let v = 0; v < 2; v++) {
      def('shell.metal.' + v, 5, G1, () => { const x = buf(0.6), f = R(2800, 3400); let t = 0.001, g = 1; for (let i = 0; i < 3; i++) { brass(x, t, g, f); ring(x, t, [[540, 0.3, 0.05], [870, 0.3, 0.045], [1390, 0.2, 0.03]], g * 0.5, 0.0004); t += 0.12 * pow(0.6, i); g *= 0.5; } return fin([x], 0.7, { hp: 350, out: 0.05 }); });
      def('shell.soft.' + v, 5, G1, () => { const x = buf(0.2); brass(x, 0.001, 0.25, R(2700, 3300)); mix(x, N(0.05, { bp: [900, 0.8], a: 0.0006, d: 0.007 }), 0.0006, 0.7); brass(x, 0.07, 0.08, 3500); return fin([x], 0.6, { hp: 250, out: 0.04 }); });
      def('shell.shot.' + v, 5, G1, () => { const x = buf(0.6); let t = 0.001, g = 1; for (let i = 0; i < 4; i++) { ring(x, t, [[R(820, 980), 0.8, 0.010], [1720, 0.6, 0.008], [2900, 0.3, 0.012], [4300, 0.2, 0.018]], g, 0.0003); tick(x, t, 2300, 0.8, 0.0016, g * 0.6); t += 0.13 * pow(0.62, i); g *= 0.5; } return fin([x], 0.7, { hp: 250, out: 0.05 }); });
    }
    for (let v = 0; v < 3; v++) def('glass.' + v, 4, G1, () => { // full pane letting go
      const L = buf(1.9), Q = buf(1.9), M = buf(1.9); blast(M, 0.0005, 0.0003, 0.9); mix(M, N(0.2, { hp: 1200, pk: [4200, 0.8, 6], a: 0.0003, h: 0.004, d: 0.022 }), 0.0005, 1); mix(M, N(0.12, { bp: [380, 0.7], a: 0.0006, d: 0.018 }), 0.0005, 0.55); sat(norm(M), 1.8);
      const sh = (t, g, lo, hi) => { const f = R(lo, hi), c = rnd() < 0.5 ? L : Q, o = c === L ? Q : L, d = R(0.008, 0.055), s = _s; ring(c, t, [[f, 1, d], [f * R(1.35, 1.6), 0.6, d * 0.7], [f * 2.3, 0.3, d * 0.4]], g, 0.0002); _s = s; if (g > 0.05) ring(o, t + 0.0004, [[f, 1, d]], g * 0.4, 0.0002); };
      grains(L, 0.001, 0.35, 120, (t, u) => sh(t, R(0.03, 0.26) * (1 - u * 0.7), 2200, 10500), 0.06); grains(L, 0.28 + v * 0.05, 1.3, 95, (t, u) => sh(t, R(0.015, 0.20) * (1 - u), 2600, 9500), 0.22); mix(L, N(0.5, { hp: 3500, a: 0.004, d: 0.07 }), 0.001, 0.16); mix(Q, N(0.5, { hp: 3500, a: 0.004, d: 0.07 }), 0.001, 0.16);
      for (let i = 0; i < L.length; i++) { L[i] += M[i] * 0.8; Q[i] += M[i] * 0.8; } sat(L, 0.9); sat(Q, 0.9); return fin([L, Q], 0.85, { hp: 110, out: 0.15 });
    });

    // =====================================================================================  EXPLOSIONS, GRENADES
    for (let v = 0; v < 3; v++) {
      def('boom.' + v, v ? 4 : 2, G1, () => { // direct sound, mono, positioned
        const x = buf(3.0); blast(x, 0.0006, 0.0022, 1.5); blast(x, 0.010, 0.004, 0.6); mix(x, N(0.4, { hp: 500, pk: [2400, 0.7, 6], a: 0.0003, h: 0.006, d: 0.035 }), 0.0006, 1.0); mix(x, N(2.4, { sw: [6200, 160, 0.13], sq: 0.7, a: 0.001, h: 0.05, d: 0.21, mod: (r => t => 0.55 + 0.8 * r(t))(lfn(65)) }), 0.001, 1.35); mix(x, T(1.2, { f0: 120, f1: 31, ft: 0.07, a: 0.002, h: 0.03, d: 0.15, dr: 2 }), 0.001, 0.6); mix(x, N(2.4, { bp: [62, 0.8], a: 0.003, h: 0.06, d: 0.30 }), 0.001, 0.85); mix(x, N(1.6, { bp: [240, 0.5], a: 0.002, h: 0.05, d: 0.16 }), 0.001, 0.8); norm(x); sat(x, 4.2);
        const r = lfn(17); mix(x, N(2.9, { c: 'p', sw: [1500, 130, 0.6], hp: 40, a: 0.08, h: 0.12, d: 0.55, mod: t => 0.3 + r(t) }), 0.05, 0.42); filt(x, 'pk', 330, 0.8, -3); norm(x);
        grains(x, 0.28, 2.6, 85, (t, u) => { const k = rnd(), g = R(0.01, 0.085) * (1 - u * 0.7); if (k < 0.55) tick(x, t, R(700, 3800), 2, R(0.001, 0.005), g * 1.5); else if (k < 0.85) { const f = R(500, 1500); ring(x, t, [[f, 1, 0.007], [f * 1.8, 0.6, 0.005], [f * 3.1, 0.4, 0.004]], g, 0.0004); } else { const f = R(1800, 4200); ring(x, t, [[f, 1, 0.03], [f * 1.5, 0.5, 0.02]], g * 0.5, 0.0004); } }, 0.75); return fin([x], 0.95, { hp: 24, out: 0.4 });
      });
      def('boomw.' + v, v ? 5 : 2, G1, () => { // wide pressure wave and rolling tail
        const mk = c => { const x = buf(5.2), r = lfn(9), r2 = lfn(26); mix(x, N(5, { c: 'b', sw: [900, 75, 0.7], hp: 28, a: 0.006, h: 0.12, d: 0.75, mod: t => 0.35 + 0.95 * r(t) }), 0.002, 1); mix(x, N(3.6, { c: 'p', sw: [3600, 240, 0.35], hp: 90, a: 0.03, h: 0.05, d: 0.45, mod: t => 0.3 + 0.9 * r2(t) }), 0.004, 0.42); for (const q of [[0.11, 0.5], [0.24, 0.42], [0.41, 0.33], [0.67, 0.25], [1.05, 0.17]]) mix(x, N(0.9, { sw: [1700 * q[1] * 2, 140, 0.09], a: 0.008, h: 0.02, d: 0.13 }), q[0] * (1 + (c ? 1 : -1) * R(0.01, 0.07)), q[1]); return x; };
        const L = mk(0), Q = mk(1), s = T(2.2, { f0: 78, f1: 26, ft: 0.16, a: 0.004, h: 0.06, d: 0.26, dr: 1.5 }); mix(L, s, 0.002, 0.5); mix(Q, s, 0.002, 0.5); for (const x of [L, Q]) mix(x, N(3, { bp: [48, 0.8], a: 0.005, h: 0.12, d: 0.5 }), 0.002, 0.6); norm(L); norm(Q); sat(L, 1.8); sat(Q, 1.8); return fin([L, Q], 0.92, { hp: 22, out: 0.9 });
      });
      def('boomf.' + v, 5, G1, () => { const x = buf(4.2), r = lfn(7), r2 = lfn(19); mix(x, T(1.3, { f0: 72, f1: 33, ft: 0.14, a: 0.012, h: 0.05, d: 0.20, dr: 1.4 }), 0.002, 0.5); mix(x, N(2, { bp: [70, 0.7], a: 0.012, h: 0.08, d: 0.33 }), 0.002, 0.8); mix(x, N(1.0, { sw: [900, 140, 0.12], a: 0.008, h: 0.03, d: 0.16 }), 0.001, 0.75); mix(x, N(4, { c: 'b', sw: [520, 90, 0.8], hp: 30, a: 0.05, h: 0.2, d: 0.75, mod: t => 0.25 + r(t) * 0.7 + r2(t) * 0.4 }), 0.01, 0.75); for (const q of [0.21, 0.43, 0.78, 1.3]) mix(x, N(0.9, { lp: 420, a: 0.03, d: 0.16 }), q * R(0.9, 1.1), 0.26 * exp(-q)); return fin([x], 0.9, { hp: 24, out: 0.8 }); });
    }
    for (let v = 0; v < 2; v++) {
      def('bang.' + v, 4, G1, () => { const x = buf(1.6); blast(x, 0.0004, 0.0005, 1.6); mix(x, N(0.3, { hp: 1500, pk: [4200, 0.8, 5], a: 0.0002, h: 0.006, d: 0.020 }), 0.0004, 1.2); mix(x, N(0.6, { sw: [9000, 500, 0.05], a: 0.0004, h: 0.018, d: 0.06 }), 0.0005, 1.2); mix(x, T(0.5, { f0: 180, f1: 56, ft: 0.03, a: 0.001, h: 0.008, d: 0.045, dr: 2 }), 0.0005, 0.55); mix(x, N(0.6, { bp: [150, 0.6], a: 0.001, h: 0.01, d: 0.07 }), 0.0005, 0.7); norm(x); sat(x, 4.5); const r = lfn(20); mix(x, N(1.5, { c: 'p', sw: [3200, 300, 0.25], hp: 90, a: 0.02, d: 0.24, mod: t => 0.4 + 0.8 * r(t) }), 0.006, 0.35); return fin([x], 0.95, { hp: 35, out: 0.3 }); });
      def('nbounce.' + v, 5, G1, () => { const x = buf(0.5); clack(x, 0.002, { f: 980 * R(0.94, 1.06), tau: 0.035, g: 0.9, b: 0.5, w: 0.75, n: 9 }); ring(x, 0.002, [[2330, 0.2, 0.05], [3710, 0.12, 0.035]], 1, 0.0006); clack(x, 0.105, { f: 1100, tau: 0.02, g: 0.28, b: 0.45, w: 0.4 }); clack(x, 0.16, { f: 1050, tau: 0.018, g: 0.13, b: 0.4 }); return fin([x], 0.8, { hp: 80, out: 0.05 }); });
      def('throw.' + v, 5, G1, () => { const x = buf(0.5), d = 0.3, y = white(len(d)); filt(y, 'bp', t => 420 + 1100 * pow(sin(Math.PI * clamp(t / d, 0, 1)), 2), 1.0); shape(y, t => pow(sin(Math.PI * clamp(t / d, 0, 1)), 2)); norm(y); mix(x, y, 0.02, 0.8); cloth(x, 0, 0.36, 0.55, 1300); clack(x, 0.05, { f: 3100, tau: 0.012, g: 0.18, b: 0.7 }); return fin([x], 0.65, { hp: 90, out: 0.06 }); });
    }
    def('pin.0', 5, G1, () => { const x = buf(0.5); scrape(x, 0, 0.05, { f0: 3000, f1: 4600, q: 1.2, g: 0.3, rate: 300 }); clack(x, 0.045, { f: 3300, tau: 0.018, g: 0.8, b: 0.8 }); ring(x, 0.046, [[4180, 0.4, 0.10], [6270, 0.3, 0.075], [8900, 0.15, 0.05]], 0.8, 0.0004); clack(x, 0.17, { f: 2100, tau: 0.014, g: 0.5, b: 0.6, w: 0.25 }); cloth(x, 0.02, 0.25, 0.12); return fin([x], 0.75, { hp: 250, out: 0.06 }); });
    def('smokepop.0', 6, G1, () => { const x = buf(5.5), r = lfn(24); hitB(x, 260, 90, 0.03, 0.9); mix(x, N(0.2, { sw: [5000, 700, 0.02], a: 0.0006, d: 0.03 }), 0.0004, 0.9); mix(x, N(5.4, { bp: [4300, 0.5], hp: 1500, a: 0.05, h: 1.6, d: 1.1, mod: t => 0.7 + 0.4 * r(t) }), 0.02, 0.4); mix(x, N(5.4, { c: 'p', bp: [700, 0.6], a: 0.05, h: 1.2, d: 0.9 }), 0.02, 0.2); return fin([x], 0.75, { hp: 80, out: 1 }); });
    def('tinnitus.0', 5, G1, () => { const mk = c => { const x = buf(7), a = lfn(5), F = c ? [4186, 5270, 2930] : [4170, 5305, 2944]; let p = [0, 0, 0]; for (let i = 0; i < x.length; i++) { const t = i / SR; let s = 0; for (let k = 0; k < 3; k++) { p[k] += F[k] / SR; s += sin(TAU * p[k]) * [1, 0.35, 0.22][k]; } x[i] = s * (0.85 + 0.15 * a(t)) * min(1, t / 0.03) * exp(-t / 2.2); } mix(x, N(3, { bp: [4300, 4], a: 0.02, d: 0.6 }), 0, 0.25); return x; }; return fin([mk(0), mk(1)], 0.6, { hp: 500, out: 1.5, floor: 0.003 }); });

    // =====================================================================================  FEEDBACK, UI, CUES
    const st2 = x => [x, copy(x)];
    for (let v = 0; v < 3; v++) def('hit.body.' + v, 1, G1, () => { const x = buf(0.12), j = R(0.98, 1.02); tick(x, 0.0004, 3100 * j, 1.3, 0.0026, 1); tick(x, 0.0004, 6400, 1.0, 0.0012, 0.55); ring(x, 0.0004, [[1720 * j, 0.42, 0.0085], [2590 * j, 0.28, 0.006]], 1, 0.0002); mix(x, T(0.05, { f0: 520, f1: 300, ft: 0.006, a: 0.0006, d: 0.007 }), 0.0004, 0.5); return fin(st2(sat(norm(x), 1.4)), 0.85, { hp: 160, out: 0.02 }); });
    for (let v = 0; v < 2; v++) def('hit.head.' + v, 1, G1, () => { const x = buf(0.5); tick(x, 0.0004, 4200, 1.1, 0.0034, 1); mix(x, T(0.12, { f0: 420, f1: 150, ft: 0.010, a: 0.0006, h: 0.003, d: 0.020, dr: 1.8 }), 0.0004, 0.85); mix(x, N(0.05, { bp: [1500, 1.2], a: 0.0004, d: 0.008 }), 0.0006, 0.6); sat(norm(x), 1.9); const y = buf(0.5); ring(y, 0, [[2637, 0.55, 0.055], [3951, 1, 0.075], [5274 * 1.01, 0.6, 0.055], [7902, 0.35, 0.035]], 1, 0.0004); mix(x, norm(y), 0.0006, 0.42); const z = copy(x); apass(z, [1.9, 4.3], 0.35); return fin([x, z], 0.88, { hp: 110, out: 0.06 }); });
    def('hit.kill.0', 1, G1, () => { const x = buf(0.95); mix(x, T(0.5, { f0: 185, f1: 46, ft: 0.022, a: 0.0008, h: 0.012, d: 0.085, dr: 2 }), 0.0005, 1.15); mix(x, N(0.2, { sw: [5200, 420, 0.016], a: 0.0003, h: 0.002, d: 0.020 }), 0.0005, 0.9); sat(norm(x), 2.6); clack(x, 0.0005, { f: 1850, tau: 0.018, g: 0.45, b: 0.7 }); clack(x, 0.058, { f: 2450, tau: 0.022, g: 0.42, b: 0.8, w: 0.25 }); const y = buf(0.9); ring(y, 0, [[1174.7, 0.5, 0.12], [1762, 0.6, 0.14], [2637, 0.3, 0.09], [3951, 0.16, 0.06]], 1, 0.002); mix(x, norm(y), 0.058, 0.15); const c = [x, copy(x)]; addVerb(c, 0.20, { rt: 0.7, size: 0.7, damp: 5000, pre: 0.008 }); return fin(c, 0.92, { hp: 34, out: 0.15 }); });
    def('ui.hover.0', 1, G1, () => { const x = buf(0.06); tick(x, 0.0005, 2400, 1.4, 0.0016, 1); ring(x, 0.0005, [[1150, 0.4, 0.005], [1790, 0.25, 0.004]], 1, 0.0005); return fin(st2(x), 0.5, { hp: 250, out: 0.01 }); });
    def('ui.click.0', 1, G1, () => { const x = buf(0.22); clack(x, 0.001, { f: 1500, tau: 0.008, g: 0.8, b: 0.5, w: 0.8, n: 6 }); clack(x, 0.036, { f: 2300, tau: 0.007, g: 0.45, b: 0.6, n: 6 }); mix(x, T(0.12, { f0: 240, f1: 110, ft: 0.012, a: 0.001, d: 0.022 }), 0.001, 0.6); const c = st2(x); addVerb(c, 0.12, { rt: 0.35, size: 0.5, pre: 0.004 }); return fin(c, 0.8, { hp: 60, out: 0.05 }); });
    def('ui.back.0', 1, G1, () => { const x = buf(0.22); clack(x, 0.001, { f: 1750, tau: 0.007, g: 0.45, b: 0.45, n: 6 }); clack(x, 0.042, { f: 1050, tau: 0.011, g: 0.8, b: 0.35, w: 0.9, n: 6 }); mix(x, T(0.12, { f0: 170, f1: 75, ft: 0.014, a: 0.001, d: 0.026 }), 0.042, 0.65); return fin(st2(x), 0.75, { hp: 50, out: 0.05 }); });
    def('ui.deny.0', 2, G1, () => { const x = buf(0.3); for (const t of [0.001, 0.095]) { mix(x, T(0.09, { f0: 165, f1: 140, ft: 0.03, a: 0.002, h: 0.018, d: 0.014, dr: 4 }), t, 0.8); clack(x, t, { f: 900, tau: 0.008, g: 0.35, b: 0.2, w: 0.4, n: 5 }); } filt(x, 'lp', 2400); return fin(st2(x), 0.75, { hp: 60, out: 0.04 }); });

    // ---- pitched material shared by cues and music
    // detuned saw ensemble (polyBLEP) -> [L, R]. o: n voices, det cents, a, r, cut [base, amount, tau], vib, q, sub, br bow noise
    function ens(f, dur, o) {
      const rel = o.r || 0.3, n = len(dur + rel), L = new Float32Array(n), Q = new Float32Array(n), V = o.n || 6, det = o.det === undefined ? 9 : o.det, sus = len(dur);
      for (let v = 0; v < V; v++) {
        const c = V > 1 ? (v / (V - 1) * 2 - 1) * det + R(-1.5, 1.5) : 0, base = f * pow(2, c / 1200) / SR, pan = V > 1 ? 0.5 + 0.42 * (v & 1 ? 1 : -1) * (0.4 + 0.6 * v / V) : 0.5, gl = Math.cos(pan * 1.5708), gr = sin(pan * 1.5708), vr = R(4.4, 5.8), vd = (o.vib || 0) * R(0.7, 1.3), dr = lfn(0.9), vo = rnd(), glide = o.glide || 0; let ph = rnd(), inc = base;
        for (let i = 0; i < n; i++) {
          if ((i & 63) === 0) { const t = i / SR; let k = (dr(t) - 0.5) * 5 + vd * sin(TAU * (vr * t + vo)) * sm(t / 0.7); if (glide) k += glide * exp(-t / 0.05); inc = base * pow(2, k / 1200); }
          ph += inc; if (ph >= 1) ph -= 1; let s = 2 * ph - 1; if (ph < inc) { const u = ph / inc; s -= u + u - u * u - 1; } else if (ph > 1 - inc) { const u = (ph - 1) / inc; s -= u * u + u + u + 1; } L[i] += s * gl; Q[i] += s * gr;
        }
      }
      if (o.sub) { let p = 0; for (let i = 0; i < n; i++) { p += f * 0.5 / SR; const s = sin(TAU * p) * o.sub * V * 0.5; L[i] += s; Q[i] += s; } }
      if (o.br) { mix(L, filt(white(n), 'bp', min(6000, f * 6), 0.7), 0, o.br * V); mix(Q, filt(white(n), 'bp', min(6000, f * 6), 0.7), 0, o.br * V); }
      const cut = o.cut || [900, 1500, 0.3], a = o.a || 0.05, fa = o.fa || a, cf = t => cut[0] + cut[1] * sm(t / fa) * exp(-max(0, t - fa) / cut[2]);
      const e = t => { let g = sm(t / a); if (o.dec) g *= (o.su || 0) + (1 - (o.su || 0)) * exp(-max(0, t - a) / o.dec); const u = t - dur; if (u > 0) { const k = max(0, 1 - u / rel); g *= k * k; } return g * (o.trem ? 1 - o.trem * (0.5 + 0.5 * sin(TAU * 11 * t)) : 1); }, k = 1 / Math.sqrt(V) * 0.6;
      for (const x of [L, Q]) { filt(x, 'lp', cf, o.q || 0.7); filt(x, 'lp', t => cf(t) * 1.5, 0.6); if (o.form) { const y = copy(x); gain(x, 0.25); for (const fm of o.form) mix(x, filt(copy(y), 'bp', fm[0], fm[1]), 0, fm[2]); } shape(x, e); gain(x, k); }
      return [L, Q];
    }
    const HORN = { n: 4, det: 6, a: 0.09, r: 0.45, cut: [420, 1500, 0.9], vib: 9, glide: -35, fa: 0.16 }, BRAAM = { n: 7, det: 14, a: 0.05, r: 1.2, cut: [240, 1900, 0.55], fa: 0.12, sub: 0.6, q: 0.9 }, STR = { n: 7, det: 13, a: 0.55, r: 0.9, cut: [900, 700, 2.5], vib: 10, br: 0.012 }, SPIC = { n: 5, det: 10, a: 0.006, r: 0.10, dec: 0.085, su: 0.06, cut: [500, 3200, 0.055], fa: 0.006, br: 0.03 };
    const O = (a, b) => Object.assign({}, a, b), stereo = s => [buf(s), buf(s)], put = (c, s, t, g, pan) => { const p = ((pan || 0) + 1) * 0.7854; mix(c[0], s[0], t, g * Math.cos(p) * 1.414); mix(c[1], s[1] || s[0], t, g * sin(p) * 1.414); };
    const pluck = (f, d, b) => { const x = buf(d * 4 + 0.05); ring(x, 0, [[f, 1, d], [f * 2.003, 0.55 * b, d * 0.62], [f * 3.01, 0.30 * b, d * 0.42], [f * 4.02, 0.2 * b, d * 0.3], [f * 5.43, 0.14 * b, d * 0.18], [f * 8.2, 0.08 * b, d * 0.08]], 1, 0.0012); tick(x, 0, min(6000, f * 5), 1, 0.002, 0.25 * b); return [norm(x)]; };
    const subHit = (f, d) => { const x = buf(d * 5 + 0.1); mix(x, T(d * 5, { f0: f * 2.6, f1: f, ft: 0.035, a: 0.002, h: 0.02, d, dr: 1.7 }), 0, 1); mix(x, N(0.35, { sw: [1600, 120, 0.03], a: 0.0012, d: 0.05 }), 0, 0.5); return [norm(x)]; };
    const swell = (d, f, pk) => { const mk = () => { const x = N(d, { c: 'p', hp: 300, a: 0.01, h: 9, d: 9 }); filt(x, 'lp', t => 500 + f * pow(t / d, 2.2), 0.8); shape(x, t => pow(clamp(t / d, 0, 1), 3) * (t > d - 0.03 ? max(0, (d - t) / 0.03) : 1)); return norm(x, pk || 1); }; return [mk(), mk()]; };
    const taiko = (f, g) => { const x = buf(1.3); mix(x, T(1.2, { f0: f * 1.9, f1: f, ft: 0.025, a: 0.0012, h: 0.01, d: 0.20, dr: 1.4 }), 0, 1); mix(x, N(0.4, { sw: [2600, 240, 0.02], a: 0.0006, d: 0.045 }), 0, 0.65); ring(x, 0, [[f * 1.59, 0.25, 0.10], [f * 2.3, 0.18, 0.07], [f * 3.6, 0.10, 0.045]], 1, 0.001); return [norm(sat(norm(x), 1.7), g || 1)]; };
    const sonar = (f, d) => { const x = buf(d); let p = 0, q = 0; for (let i = 0; i < x.length; i++) { const t = i / SR, k = f * (1 + 0.012 * exp(-t / 0.05)); p += k / SR; q += k * 2.004 / SR; x[i] = (sin(TAU * p) + 0.12 * sin(TAU * q)) * min(1, t / 0.006) * exp(-t / (d * 0.22)); } return [norm(x)]; };
    const cue = (id, dur, wet, fn, pk) => def('cue.' + id + '.0', 4, G1, () => { const c = stereo(dur); fn(c); if (wet) addVerb(c, wet, { rt: 1.6, size: 1.3, damp: 4200, pre: 0.018 }); return fin(c, pk || 0.85, { hp: 28, out: 0.35 }); });
    cue('spawn', 1.6, 0.3, c => { put(c, swell(0.32, 3500), 0, 0.35); put(c, subHit(44, 0.14), 0.32, 0.9); const m = buf(0.4); clack(m, 0.002, { f: 1500, tau: 0.02, g: 1, b: 0.5, w: 0.6 }); clack(m, 0.09, { f: 2200, tau: 0.012, g: 0.5, b: 0.6 }); put(c, [m], 0.32, 0.4); put(c, ens(mtof(50), 0.5, O(STR, { a: 0.08, r: 0.6 })), 0.3, 0.22); });
    cue('death', 3.4, 0.4, c => { put(c, subHit(33, 0.42), 0.002, 1.0); put(c, ens(mtof(38), 1.4, O(BRAAM, { cut: [160, 800, 0.35] })), 0, 0.55); put(c, ens(mtof(39), 1.2, O(STR, { a: 0.1, r: 1.6, cut: [420, 700, 0.6] })), 0.02, 0.35, -0.3); put(c, ens(mtof(45), 1.2, O(STR, { a: 0.1, r: 1.6, cut: [420, 600, 0.6] })), 0.02, 0.30, 0.3); put(c, [N(1.8, { lp: 500, a: 0.01, d: 0.4 })], 0, 0.25); });
    cue('medal', 1.5, 0.28, c => { const m = buf(0.6); ring(m, 0, [[2349, 0.4, 0.09], [3520, 0.6, 0.12], [4699, 0.4, 0.09], [7040, 0.25, 0.06]], 1, 0.001); put(c, [norm(m)], 0.085, 0.26); put(c, pluck(mtof(69), 0.10, 0.8), 0.001, 0.55, -0.2); put(c, pluck(mtof(74), 0.17, 0.8), 0.085, 0.7, 0.2); put(c, subHit(58, 0.05), 0.001, 0.55); const k = buf(0.1); clack(k, 0.001, { f: 1900, tau: 0.01, g: 1, b: 0.6 }); put(c, [k], 0.0, 0.25); });
    cue('headshot', 0.9, 0.25, c => { const m = buf(0.7); ring(m, 0, [[1975, 0.4, 0.08], [2960, 0.8, 0.13], [4435, 0.6, 0.10], [6640, 0.35, 0.06], [9400, 0.2, 0.03]], 1, 0.0006); put(c, [norm(m)], 0.004, 0.5); const k = buf(0.1); clack(k, 0.001, { f: 1300, tau: 0.014, g: 1, b: 0.7, w: 0.8 }); put(c, [k], 0, 0.65); }, 0.8);
    cue('levelup', 3.2, 0.4, c => { put(c, swell(0.35, 5000), 0, 0.3); [62, 65, 69, 74].forEach((m, i) => put(c, pluck(mtof(m), 0.22, 0.7), 0.02 + i * 0.11, 0.45, i * 0.3 - 0.45)); put(c, subHit(36.7, 0.3), 0.35, 1.0); for (const m of [50, 57, 62, 66, 69]) put(c, ens(mtof(m), 1.1, O(HORN, { r: 1.1, cut: [500, 2200, 0.8] })), 0.35, 0.26, (m - 60) / 14); put(c, pluck(mtof(86), 0.35, 0.8), 0.46, 0.25); });
    cue('streak', 2.2, 0.32, c => { put(c, ens(mtof(38), 0.45, O(BRAAM, { r: 0.8 })), 0, 0.75); put(c, subHit(36.7, 0.18), 0.001, 0.8); put(c, pluck(mtof(69), 0.14, 0.9), 0.14, 0.5, -0.25); put(c, pluck(mtof(76), 0.24, 0.9), 0.27, 0.6, 0.25); });
    cue('uav', 2.4, 0.42, c => { put(c, sonar(1174.7, 1.2), 0.02, 0.6); put(c, sonar(1174.7, 1.2), 0.55, 0.4); put(c, subHit(49, 0.1), 0.02, 0.45); const x = buf(0.9); for (let i = 0; i < 22; i++) { const t = i * 0.032 + R(0, 0.004); ring(x, t, [[pick([1760, 2349, 2637, 3520, 3136]), 1, 0.006]], R(0.15, 0.5) * (1 - i / 26), 0.0008); } filt(x, 'lp', 5200); put(c, [norm(x)], 0.95, 0.20); }, 0.8);
    cue('airstrike', 2.8, 0.35, c => { put(c, ens(mtof(45), 0.38, O(BRAAM, { r: 0.35 })), 0, 0.6); put(c, ens(mtof(46), 0.38, O(BRAAM, { r: 0.35 })), 0.5, 0.6); put(c, ens(mtof(38), 0.8, O(BRAAM, { r: 0.9 })), 1.0, 0.8); put(c, subHit(36.7, 0.2), 0, 0.6); put(c, subHit(36.7, 0.3), 1.0, 0.9); put(c, swell(0.5, 4500), 0.5, 0.22); });
    cue('drone', 2.0, 0.25, c => { const x = buf(1.3); let p = 0; for (let i = 0; i < x.length; i++) { const t = i / SR, f = 70 + 330 * sm(t / 0.9); p += f / SR; let s = 0; for (let h = 1; h < 9; h++) s += sin(TAU * p * h) / h; x[i] = s * sm(t / 0.3) * (1 - sm((t - 0.95) / 0.3)); } filt(x, 'lp', t => 400 + 2600 * sm(t / 0.9), 1); put(c, [norm(x)], 0.02, 0.4); put(c, pluck(mtof(74), 0.08, 0.7), 0.9, 0.45, -0.2); put(c, pluck(mtof(81), 0.14, 0.7), 1.02, 0.5, 0.2); const k = buf(0.2); clack(k, 0.001, { f: 1500, tau: 0.012, g: 1, b: 0.5, w: 0.6 }); put(c, [k], 0, 0.5); }, 0.75);
    cue('capture', 2.4, 0.38, c => { put(c, ens(mtof(57), 0.22, O(HORN, { r: 0.3 })), 0, 0.5); put(c, ens(mtof(62), 0.7, O(HORN, { r: 0.8 })), 0.2, 0.62); put(c, ens(mtof(66), 0.7, O(HORN, { r: 0.8 })), 0.2, 0.35, 0.3); put(c, ens(mtof(50), 0.7, O(HORN, { r: 0.8 })), 0.2, 0.5, -0.2); put(c, subHit(36.7, 0.18), 0.2, 0.7); put(c, pluck(mtof(86), 0.28, 0.6), 0.2, 0.22); });
    cue('lost', 2.4, 0.38, c => { put(c, ens(mtof(57), 0.24, O(HORN, { r: 0.3, cut: [360, 900, 0.7] })), 0, 0.6); put(c, ens(mtof(51), 0.8, O(HORN, { r: 0.9, cut: [320, 800, 0.7] })), 0.22, 0.75); put(c, ens(mtof(39), 0.8, O(BRAAM, { r: 0.9, cut: [180, 700, 0.5] })), 0.22, 0.5); put(c, subHit(38.9, 0.2), 0.22, 0.7); });
    cue('wave', 4.2, 0.4, c => { put(c, taiko(62), 0, 0.7, -0.2); put(c, taiko(62), 0.22, 0.55, 0.2); put(c, taiko(48), 0.44, 1); put(c, subHit(36.7, 0.45), 0.44, 0.7); put(c, ens(mtof(38), 1.6, O(BRAAM, { r: 1.4 })), 0.44, 0.72); put(c, ens(mtof(39), 1.4, O(BRAAM, { r: 1.4, cut: [200, 900, 0.5] })), 0.46, 0.3); put(c, swell(0.44, 4000), 0, 0.22); });
    cue('waveclear', 3.6, 0.42, c => { put(c, taiko(55), 0, 0.6); for (const [m, t, g] of [[58, 0, 0.4], [62, 0, 0.35], [65, 0, 0.35], [57, 0.5, 0.42], [62, 0.5, 0.42], [66, 0.5, 0.42], [50, 0.5, 0.45]]) put(c, ens(mtof(m), t ? 1.2 : 0.42, O(HORN, { r: t ? 1.3 : 0.25 })), t, g, (m - 60) / 12); put(c, subHit(36.7, 0.35), 0.5, 0.8); put(c, pluck(mtof(81), 0.3, 0.6), 0.5, 0.2); });
    cue('countdown', 0.7, 0.16, c => { const k = buf(0.3); clack(k, 0.001, { f: 1150, tau: 0.018, g: 1, b: 0.45, w: 0.9 }); ring(k, 0.001, [[880, 0.5, 0.035], [1762, 0.2, 0.02]], 1, 0.001); put(c, [norm(k)], 0, 0.8); put(c, subHit(52, 0.05), 0, 0.6); }, 0.75);
    cue('pickup', 0.8, 0.08, c => { const x = buf(0.6); cloth(x, 0, 0.35, 0.5, 2200); clack(x, 0.05, { f: 1800, tau: 0.014, g: 0.6, b: 0.45, w: 0.4 }); clack(x, 0.15, { f: 1250, tau: 0.018, g: 0.9, b: 0.5, w: 0.7 }); clack(x, 0.165, { f: 2700, tau: 0.01, g: 0.4, b: 0.7 }); put(c, [x], 0, 0.8); put(c, pluck(mtof(74), 0.06, 0.6), 0.16, 0.22); }, 0.75);
    cue('objective', 2.2, 0.42, c => { put(c, ens(mtof(62), 0.26, O(HORN, { r: 0.4 })), 0, 0.5, -0.2); put(c, ens(mtof(69), 0.6, O(HORN, { r: 0.9 })), 0.25, 0.55, 0.2); put(c, ens(mtof(50), 0.8, O(STR, { a: 0.12, r: 0.8 })), 0, 0.4); put(c, subHit(49, 0.1), 0, 0.6); });
    def('squelch.on.0', 3, G1, () => { const x = buf(0.22); clack(x, 0.001, { f: 1500, tau: 0.005, g: 0.7, b: 0.5, n: 5 }); mix(x, N(0.16, { bp: [1900, 0.8], hp: 500, a: 0.002, h: 0.05, d: 0.02 }), 0.012, 0.75); mix(x, T(0.09, { f0: 1050, a: 0.002, h: 0.045, d: 0.006 }), 0.07, 0.28); sat(norm(x), 2); filt(x, 'lp', 3600); return fin(st2(x), 0.7, { hp: 380, out: 0.02 }); });
    def('squelch.off.0', 3, G1, () => { const x = buf(0.3); mix(x, N(0.24, { bp: [2000, 0.7], hp: 500, a: 0.001, h: 0.09, d: 0.018 }), 0, 1); clack(x, 0.12, { f: 1300, tau: 0.006, g: 0.7, b: 0.4, n: 5 }); sat(norm(x), 1.8); filt(x, 'lp', 3600); return fin(st2(x), 0.7, { hp: 380, out: 0.03 }); });

    // =====================================================================================  SPACES
    function ir(dur, bands, early, bu) { const mk = c => { const x = buf(dur); for (const b of bands) { const y = white(len(dur)); if (b[0]) filt(y, 'hp', b[0]); if (b[1]) filt(y, 'lp', b[1]); shape(y, t => (1 - exp(-t / bu)) * exp(-6.9 * t / b[2])); mix(x, y, 0, b[3]); } for (const e of early(c)) { const y = N(0.03, { lp: e[2], a: 0.0004, d: 0.0025 }); mix(x, y, e[0], e[1]); } const nf = len(dur * 0.12); for (let i = 0; i < nf; i++) x[x.length - 1 - i] *= i / nf; return x; }; const c = [mk(0), mk(1)], p = max(peakOf(c[0]), peakOf(c[1])); return [gain(c[0], 0.9 / p), gain(c[1], 0.9 / p)]; }
    def('ir.out', 1, G1, () => ir(2.6, [[0, 300, 2.4, 0.55], [300, 1500, 1.9, 0.30], [1500, 5000, 1.0, 0.14], [5000, 0, 0.45, 0.05]], c => [0.043, 0.079, 0.121, 0.187, 0.262, 0.371, 0.52].map((t, i) => [t * (1 + (c ? 1 : -1) * R(0.01, 0.08)), 2.4 * pow(0.72, i) * (rnd() < 0.5 ? -1 : 1), 3800 * pow(0.8, i)]), 0.05));
    def('ir.in', 1, G1, () => ir(1.1, [[0, 260, 0.75, 0.7], [260, 1600, 0.85, 0.42], [1600, 6000, 0.55, 0.24], [6000, 0, 0.25, 0.10]], c => { const a = []; for (let i = 0; i < 18; i++) { const t = 0.003 + 0.06 * pow(rnd(), 1.3); a.push([t, 1.7 * exp(-t * 26) * (rnd() < 0.5 ? -1 : 1), R(2500, 8000)]); } return a; }, 0.006));

    // =====================================================================================  LOOPS (tails wrap around)
    const G2 = 'mus';
    const wrapN = (sec, over, fn) => { const n = len(sec), m = len(over), y = fn(n + m), x = y.slice(0, n); for (let i = 0; i < m; i++) { const u = i / m, a = Math.sqrt(u), b = Math.sqrt(1 - u); x[i] = y[i] * a + y[n + i] * b; } return x; };
    const loopFin = (ch, pk) => { let p = 0; for (const x of ch) { let s = 0; for (let i = 0; i < x.length; i++) s += x[i]; s /= x.length; for (let i = 0; i < x.length; i++) x[i] -= s; p = max(p, peakOf(x)); } return ch.map(x => gain(x, pk / p)); };
    def('loop.jet', 4, G1, () => loopFin([wrapN(3.2, 0.5, n => { const D = n / SR, x = pink(n), y = white(n), z = brown(n), r = lfn(34), out = new Float32Array(n); filt(x, 'bp', 480, 0.4); filt(y, 'bp', 2600, 0.6); filt(z, 'lp', 160); shape(x, t => 0.6 + 0.6 * r(t)); norm(x); norm(y); norm(z); mix(out, x, 0, 0.8); mix(out, y, 0, 0.22); mix(out, z, 0, 0.8); let p = 0, q = 0; const j = lfn(5); for (let i = 0; i < n; i++) { const t = i / SR; p += 2870 * (1 + 0.004 * j(t)) / SR; q += 4310 * (1 + 0.004 * j(t + 9)) / SR; out[i] += (sin(TAU * p) * 0.05 + sin(TAU * q) * 0.03); } return sat(norm(out), 1.6); })], 0.85));
    def('loop.drone', 4, G1, () => loopFin([wrapN(3, 0.4, n => { const x = new Float32Array(n); for (const f of [183, 188.5, 194, 201]) { let p = rnd(), a = 0; const w = lfn(3); for (let i = 0; i < n; i++) { p += f * (1 + 0.012 * (w(i / SR) - 0.5)) / SR; a = p % 1; let s = 0; for (let h = 1; h < 12; h++) s += sin(TAU * p * h) * (h === 2 ? 1.1 : 1 / pow(h, 0.8)); x[i] += s * 0.2; } } const y = N(n / SR, { bp: [2600, 0.5], a: 0.001, h: 99, d: 9 }); for (let i = 0; i < n; i++) x[i] = x[i] * 0.8 + y[i] * 0.25; filt(x, 'hp', 140); filt(x, 'pk', 1500, 0.8, 5); filt(x, 'lp', 6500); return sat(norm(x), 1.3); })], 0.7));
    def('loop.fire', 5, G1, () => loopFin([wrapN(5, 0.6, n => { const D = n / SR, x = brown(n), r = lfn(7), r2 = lfn(2.3); filt(x, 'bp', 190, 0.4); shape(x, t => 0.35 + 0.7 * r(t) * (0.5 + 0.7 * r2(t))); norm(x, 0.55); const y = pink(n); filt(y, 'bp', 1100, 0.5); shape(y, t => 0.3 + 0.7 * r(t + 3)); norm(y, 0.14); mix(x, y, 0, 1); for (let i = 0; i < 150; i++) { const t = R(0, D - 0.05), g = pow(rnd(), 3) * 0.75 + 0.03; tick(x, t, R(900, 5200), 1.8, R(0.0006, 0.003), g); if (rnd() < 0.12) for (let k = 0; k < 5; k++) tick(x, min(D - 0.05, t + R(0, 0.05)), R(1500, 6000), 1.8, 0.001, g * 0.6); } return x; })], 0.75));
    def('loop.static', 5, G1, () => loopFin([wrapN(2, 0.2, n => { const x = white(n), r = lfn(40); filt(x, 'bp', 1900, 0.8); shape(x, t => 0.6 + 0.5 * r(t)); return x; })], 0.5));
    def('amb.sea', 6, G2, function* () { // overlapping swells: body, break, retreating hiss
      const D = 26, n = len(D), c = [new Float32Array(n), new Float32Array(n)], bed = [0, 1].map(() => wrapN(D, 2, m => { const x = pink(m); filt(x, 'lp', 700); filt(x, 'hp', 60); const r = lfn(0.5, D); return shape(x, t => 0.5 + 0.6 * r(t)); })); bed.forEach((b, i) => mix(c[i], norm(b), 0, 0.30)); yield;
      const add = (d, s, t, g) => { const o = len(t); for (let i = 0; i < s.length; i++) d[(o + i) % n] += s[i] * g; };
      for (let w = 0; w < 7; w++) { const t0 = w * D / 7 + R(-0.7, 0.7) + 0.8, k = R(0.55, 1), d = R(4.6, 6.5), pan = R(0.3, 0.7); for (let ch = 0; ch < 2; ch++) { const g = k * (ch ? pan : 1 - pan) * 1.5, a = N(d, { c: 'p', hp: 90, a: d * 0.36, h: 0.1, d: d * 0.16 }); filt(a, 'lp', t => 260 + 2300 * exp(-pow((t - d * 0.40) / (d * 0.16), 2)), 0.6); norm(a); const h = N(d, { hp: 1900, lp: 7500, a: d * 0.42, h: 0.1, d: d * 0.19, mod: (r => t => 0.5 + 0.6 * r(t))(lfn(19)) }); add(c[ch], a, t0 + ch * 0.05, g * 0.62); add(c[ch], h, t0 + 0.25 + ch * 0.09, g * 0.20); yield; } }
      return loopFin(c, 0.8);
    });
    def('amb.wind', 6, G2, function* () { const D = 21, out = []; for (let c = 0; c < 2; c++) { const g = lfn(0.45, D), g2 = lfn(1.7, D); out.push(wrapN(D, 2, m => { const x = pink(m), y = white(m), G = t => pow(0.25 + 0.75 * g(t % D), 1.6) * (0.75 + 0.35 * g2(t % D)); filt(x, 'bp', t => 170 + 330 * g(t % D), 0.7); filt(y, 'bp', t => 620 + 900 * g(t % D), 3.2); shape(x, G); shape(y, t => pow(G(t), 1.6)); norm(x); norm(y); const z = new Float32Array(m); mix(z, x, 0, 0.8); mix(z, y, 0, 0.16); return z; })); yield; } return loopFin(out, 0.75); });
    for (let v = 0; v < 4; v++) def('amb.gull.' + v, 7, G2, () => { // descending cries with a rough, nasal voice
      const x = buf(2.6), calls = v === 3 ? 6 : RI(2, 4); let t = 0.02; for (let k = 0; k < calls; k++) { const d = v === 3 ? R(0.11, 0.16) : R(0.26, 0.46), f = R(1150, 1400) * (v === 3 ? 0.85 : 1), y = buf(d); let p = 0; const j = lfn(75); for (let i = 0; i < y.length; i++) { const u = i / y.length, c = f * (0.78 + 0.52 * sin(Math.PI * pow(u, 0.45)) - 0.18 * u) * (1 + 0.035 * (j(i / SR) - 0.5)); p += c / SR; let s = 0; for (let h = 1; h < 8; h++) s += sin(TAU * p * h) * [0, 0.7, 1, 0.75, 0.42, 0.25, 0.14, 0.08][h]; y[i] = s * pow(sin(Math.PI * min(1, pow(u, 0.6))), 0.8) * (0.8 + 0.4 * j(i / SR + 4)); } filt(y, 'pk', 2500, 1.4, 6); filt(y, 'lp', 5200); norm(y); mix(x, y, t, 1 - k * 0.12); t += d + (v === 3 ? 0.05 : R(0.10, 0.28)); if (t > 2.1) break; }
      mix(x, copy(x), 0.19, 0.12); return fin([x], 0.6, { hp: 500, out: 0.2 });
    });
    for (let v = 0; v < 4; v++) def('amb.rig.' + v, 7, G2, () => { const x = buf(2.4), f = R(720, 1250); const n = RI(1, 4); let t = 0.005; for (let k = 0; k < n; k++) { const g = R(0.35, 1); ring(x, t, [[f, 0.7, 0.28], [f * 2.76, 0.55, 0.17], [f * 5.4, 0.3, 0.09], [f * 1.01, 0.4, 0.24]], g, 0.0008); tick(x, t, 3000, 1, 0.002, g * 0.5); t += R(0.12, 0.5); } if (v > 1) { const y = N(1.4, { bp: [520, 9], a: 0.4, d: 0.25, mod: (r => q => pow(r(q), 2))(lfn(38)) }); mix(x, y, 0.3, 0.4); } return fin([x], 0.6, { hp: 200, out: 0.3 }); });
    for (let v = 0; v < 4; v++) def('amb.war.' + v, 7, G2, () => { const mk = c => { const x = buf(7), r = lfn(6), r2 = lfn(17); const hits = v < 2 ? RI(1, 3) : RI(2, 5); seed(900 + v * 7); const ts = []; for (let k = 0; k < hits; k++) ts.push([R(0.02, 3.2), R(0.4, 1)]); seed(901 + v * 7 + c); for (const h of ts) mix(x, N(3.2, { c: 'b', sw: [330, 60, 0.5], s2: 1, a: 0.05, h: 0.12, d: 0.55, mod: t => 0.3 + 0.9 * r(t) }), h[0] + c * 0.02, h[1]); if (v > 1) { let t = 0.4; for (let k = 0; k < 14; k++) { t += rnd() < 0.2 ? R(0.3, 0.9) : 0.095; if (t < 6) mix(x, N(0.4, { sw: [700, 160, 0.05], a: 0.004, d: 0.05 }), t, 0.13 + 0.06 * r2(t)); } } return x; }; return fin([mk(0), mk(1)], 0.8, { hp: 26, out: 1 }); });

    // =====================================================================================  MUSIC  (original score in D minor)
    // A Song mixes notes into a circular buffer, so reverb and note tails wrap and the loop has no seam.
    function song(bars, bpm, loop, extra) {
      const bar = Math.round(SR * 240 / bpm), n = bars * bar + (extra ? len(extra) : 0), dry = [new Float32Array(n), new Float32Array(n)], snd = [new Float32Array(n), new Float32Array(n)], beat = 240 / bpm / 4;
      const add = (d, s, o, g) => { if (loop) for (let i = 0; i < s.length; i++) { let k = o + i; if (k >= n) k %= n; d[k] += s[i] * g; } else { const m = min(s.length, n - o); for (let i = 0; i < m; i++) d[o + i] += s[i] * g; } };
      return { n, bar, beat, dry, snd, at: (b, q) => Math.round(((b * 4 + q) * beat) * SR), play(s, b, q, g, pan, wet) { let o = this.at(b, q); if (o < 0) o += n; const p = ((pan || 0) + 1) * 0.7854, l = Math.cos(p) * 1.414 * g, r = sin(p) * 1.414 * g, s1 = s[1] || s[0]; add(dry[0], s[0], o, l); add(dry[1], s1, o, r); if (wet) { add(snd[0], s[0], o, l * wet); add(snd[1], s1, o, r * wet); } } };
    }
    function* mixdown(S, o) { const w = yield* verb(S.snd[0], S.snd[1], { rt: o.rt, size: o.size || 2.3, damp: o.damp || 3800, pre: o.pre || 0.03, loop: o.loop, low: 150 }); const eq = o.eq || [-6, 5]; for (let c = 0; c < 2; c++) { mix(S.dry[c], w[c], 0, o.wet); const x = S.dry[c], pr = o.loop ? len(0.6) : 0, y = new Float32Array(x.length + pr); if (pr) y.set(x.subarray(x.length - pr)); y.set(x, pr); filt(y, 'hp', 27); filt(y, 'ls', 105, 0.7, eq[0]); filt(y, 'hs', 1500, 0.6, eq[1]); if (eq[2]) filt(y, 'pk', 420, 0.6, eq[2]); S.dry[c] = y.slice(pr); yield; } let p = max(peakOf(S.dry[0]), peakOf(S.dry[1])); for (const x of S.dry) { gain(x, 1 / p); sat(x, o.drive || 1.5); } yield; return o.loop ? loopFin(S.dry, 0.85) : fin(S.dry, 0.88, { hp: 26, out: 1.5 }); }
    // soft felt piano: slightly inharmonic partials with frequency dependent decay, hammer thump
    const piano = (m, vel, d) => { const f = mtof(m), x = buf(min(6, d || 4.5)), md = [], T0 = 2.4 * pow(0.5, (m - 57) / 22); for (let h = 1; h < 13; h++) { const fr = f * h * Math.sqrt(1 + 0.00042 * h * h); if (fr > 7000) break; const a = pow(h, -1.35 - (1 - vel) * 0.7) * (1 - 0.6 * Math.abs(sin(h * 0.9))); md.push([fr * 1.0006, a, T0 / (1 + 0.42 * (h - 1))]); md.push([fr * 0.9993, a * 0.8, T0 * 0.65 / (1 + 0.42 * (h - 1))]); } ring(x, 0, md, 1, 0.003); norm(x); mix(x, N(0.12, { lp: 700, a: 0.002, d: 0.018 }), 0, 0.16); mix(x, T(0.08, { f0: 120, f1: 80, a: 0.002, d: 0.018 }), 0, 0.14); const nf = len(0.4), n = x.length; for (let i = 0; i < nf; i++) x[n - 1 - i] *= i / nf; return [gain(x, vel)]; };
    const cello = (m, d, o) => ens(mtof(m), d, O({ n: 3, det: 4, a: 0.16, r: 0.5, cut: [1300, 900, 1.5], vib: 14, br: 0.02, form: [[290, 1.6, 0.9], [620, 2, 0.6], [1250, 2.2, 0.35], [2700, 2.5, 0.22]] }, o || {}));
    const choir = (m, d) => ens(mtof(m), d, { n: 8, det: 17, a: 0.9, r: 1.4, cut: [3200, 0, 1], vib: 16, br: 0.02, form: [[560, 5, 1.2], [880, 6, 0.8], [2450, 7, 0.28], [3100, 8, 0.12]] });
    const hat = (f, d) => [N(d * 7, { hp: f, a: 0.0004, d })];
    const rim = f => { const x = buf(0.4); clack(x, 0.001, { f, tau: 0.03, g: 1, b: 0.45, w: 0.4 }); return [norm(x)]; };

    def('mus.menu', 1, G2, function* () {
      const S = song(24, 75, true), B = S.beat; let i;
      // harmony: bass root, pad voicing (one entry per bar)
      const H = [[38, [57, 62, 64, 65]], [38, [57, 60, 64, 65]], [34, [53, 58, 62, 65]], [34, [57, 62, 65, 72]], [43, [58, 62, 65, 67]], [43, [55, 58, 62, 65]], [45, [57, 62, 64, 67]], [45, [57, 61, 64, 67]],
        [38, [57, 62, 65, 69]], [38, [57, 62, 64, 69]], [41, [57, 60, 65, 69]], [41, [57, 60, 64, 67]], [34, [58, 62, 65, 69]], [34, [58, 62, 65, 72]], [43, [58, 62, 67, 70]], [45, [58, 61, 64, 67]],
        [34, [58, 62, 65, 70]], [36, [60, 64, 67, 72]], [38, [57, 62, 65, 69]], [36, [57, 62, 65, 69]], [34, [58, 62, 65, 74]], [31, [58, 62, 67, 74]], [33, [57, 62, 64, 69]], [33, [57, 61, 64, 69]]];
      const lvl = b => b < 8 ? 0.55 : b < 16 ? 0.72 : b < 22 ? 1.0 : 0.85;
      for (i = 0; i < 24; i++) {
        const h = H[i], g = lvl(i); h[1].forEach((m, k) => S.play(ens(mtof(m), B * 4.1, O(STR, { a: 0.9, r: 1.5, cut: [420 + g * 700, 500 + 500 * g, 2.5] })), i, -0.12, 0.085 * g, (k - 1.5) * 0.35, 0.5)); yield;
        S.play(ens(mtof(h[0]), B * 4.0, O(STR, { n: 5, det: 7, a: 0.5, r: 0.8, cut: [190 + 170 * g, 160 * g, 2], sub: 0.7, vib: 4 })), i, 0, 0.26 * g * g + 0.05, 0, 0.12); yield;
      }
      // piano theme: long, short, long (dotted quarter, eighth, half)
      const th = [[0, 0, 69, 0.75], [0, 1.5, 74, 0.6], [0, 2, 76, 0.8], [1, 0, 77, 0.85], [1, 1.5, 76, 0.55], [1, 2, 74, 0.65], [1, 3, 69, 0.5], [2, 0, 70, 0.75], [2, 1.5, 74, 0.55], [2, 2, 77, 0.8], [3, 0, 76, 0.8], [3, 1.5, 74, 0.5], [3, 2, 72, 0.65], [4, 0, 70, 0.75], [4, 1.5, 69, 0.5], [4, 2, 67, 0.7], [5, 0, 69, 0.55], [5, 1, 70, 0.6], [5, 2, 74, 0.75], [6, 0, 76, 0.8], [6, 2, 74, 0.6], [7, 0, 73, 0.75], [7, 2.5, 69, 0.4]];
      for (const q of th) { S.play(piano(q[2], q[3]), q[0], q[1], 0.25, -0.12, 0.8); if (q[1] === 0) S.play(piano(q[2] - 24, q[3] * 0.6), q[0], 0, 0.17, -0.3, 0.5); } yield;
      [[8, 0], [10, 0], [12, 0], [14, 0]].forEach((q, k) => { const h = H[q[0]][1]; [0, 1, 2, 3, 2, 1].forEach((j, e) => S.play(piano(h[j] + 12, 0.38), q[0], 0.5 + e * 0.75, 0.26, 0.3, 0.9)); }); yield;
      // cello answers in the middle section
      for (const q of [[8, 0, 57, 1.5], [8, 1.5, 62, 0.5], [8, 2, 64, 2], [9, 0, 65, 1.5], [9, 1.5, 64, 0.5], [9, 2, 62, 2], [10, 0, 60, 3], [10, 3, 62, 1], [11, 0, 64, 2], [11, 2, 60, 2], [12, 0, 58, 1.5], [12, 1.5, 62, 0.5], [12, 2, 65, 2], [13, 0, 69, 2], [13, 2, 65, 2], [14, 0, 67, 1.5], [14, 1.5, 65, 0.5], [14, 2, 62, 2], [15, 0, 61, 3.6]]) { S.play(cello(q[2] - 12, q[3] * B * 0.98), q[0], q[1], 0.46, 0.22, 0.6); yield; }
      // horns and choir take the theme
      for (const q of [[16, 0, 62, 1.5], [16, 1.5, 65, 0.5], [16, 2, 70, 2], [17, 0, 67, 1.5], [17, 1.5, 69, 0.5], [17, 2, 72, 2], [18, 0, 69, 1.5], [18, 1.5, 74, 0.5], [18, 2, 76, 2], [19, 0, 77, 1.5], [19, 1.5, 76, 0.5], [19, 2, 74, 1], [19, 3, 69, 1], [20, 0, 70, 1.5], [20, 1.5, 74, 0.5], [20, 2, 77, 2], [21, 0, 79, 1.5], [21, 1.5, 77, 0.5], [21, 2, 74, 2], [22, 0, 76, 2], [22, 2, 74, 2], [23, 0, 73, 3.4]]) { const d = q[3] * B * 0.97; S.play(ens(mtof(q[2] - 12), d, O(HORN, { cut: [460, 1500, 1.2], r: 0.6 })), q[0], q[1], 0.56, -0.18, 0.6); S.play(ens(mtof(q[2] - 24), d, O(HORN, { cut: [300, 900, 1.2], r: 0.6 })), q[0], q[1], 0.40, 0.2, 0.5); S.play(ens(mtof(q[2]), d, O(STR, { a: 0.14, r: 0.7, cut: [1500, 900, 1.5] })), q[0], q[1], 0.22, 0.05, 0.7); yield; }
      for (i = 16; i < 24; i++) for (const m of [H[i][1][0], H[i][1][2]]) { S.play(choir(m, B * 3.9), i, 0, 0.24, m < 60 ? -0.4 : 0.4, 0.8); yield; }
      // pulse: muted eighths, then sixteenths
      for (i = 8; i < 24; i++) { const g = i < 16 ? 0.11 + (i - 8) * 0.01 : 0.27, r = H[i][0] + 12; for (let e = 0; e < 8; e++) S.play(ens(mtof(e === 3 || e === 6 ? r + 12 : e === 7 ? r + 7 : r), 0.10, O(SPIC, { cut: [260, i < 16 ? 900 : 1900, 0.06] })), i, e * 0.5, g * (e % 2 ? 0.65 : 1), e % 2 ? 0.35 : -0.35, 0.25); yield; }
      // drums, harbour metal, sonar, air
      for (i = 8; i < 16; i += 2) { S.play(taiko(50, 1), i, 0, 0.36, 0, 0.5); S.play(taiko(62, 1), i + 1, 2.5, 0.18, 0.3, 0.6); } for (i = 16; i < 23; i++) { S.play(taiko(46, 1), i, 0, 0.92, 0, 0.45); S.play(taiko(58, 1), i, 1.5, 0.42, -0.3, 0.5); S.play(taiko(58, 1), i, 2.5, 0.5, 0.3, 0.5); for (let e = 0; e < 16; e++) S.play(hat(5600, 0.006 + 0.008 * (e % 4 === 2)), i, e * 0.25, e % 4 === 2 ? 0.07 : 0.035, e % 2 ? 0.5 : -0.5, 0.4); if (i & 1) { S.play(taiko(70, 1), i, 3, 0.36, -0.4, 0.5); S.play(taiko(70, 1), i, 3.5, 0.44, 0.4, 0.5); } } yield;
      for (const b of [0, 4, 8, 12]) S.play(sonar(1174.7, 3), b, 3, 0.07, 0.45, 1.6); S.play(sonar(880, 3), 6, 3, 0.05, -0.45, 1.6); for (const q of [[2, 2.5, 640], [5, 3.5, 760], [9, 3, 590], [13, 1, 700], [22, 3, 610]]) S.play(rim(q[2]), q[0], q[1], 0.09, q[0] & 1 ? 0.6 : -0.6, 2.2);
      S.play(subHit(36.7, 0.7), 0, 0, 0.55, 0, 0.3); S.play(subHit(29.1, 0.7), 16, 0, 0.75, 0, 0.3); S.play(swell(B * 4, 5000), 15, 0, 0.16, 0, 0.4); S.play(swell(B * 2, 3000), 23, 2, 0.09, 0, 0.4); yield;
      return yield* mixdown(S, { loop: true, rt: 4.2, wet: 0.85, drive: 1.35, size: 2.6, eq: [-7, 6] });
    });
    const M = { bars: 16, bpm: 120 };
    def('mus.match', 2, G2, function* () { // low bed: pulse, air, distant metal
      const S = song(M.bars, M.bpm, true), root = [38, 38, 38, 38, 34, 34, 36, 36, 38, 38, 38, 38, 34, 34, 33, 33]; let i;
      for (i = 0; i < 16; i++) { const r = root[i]; [1, 0, 0.5, 0.7, 0.9, 0, 0.55, 0.35].forEach((v, e) => { if (v) S.play(ens(mtof(r), 0.13, { n: 3, det: 6, a: 0.005, r: 0.12, dec: 0.12, su: 0.1, cut: [130, 420 + 260 * v, 0.07], fa: 0.005, sub: 0.9 }), i, e * 0.5, 0.42 * v, 0, 0.12); }); for (let e = 0; e < 16; e++) { const v = [0.5, 0.15, 0.3, 0.2, 0.7, 0.15, 0.35, 0.25][e % 8]; S.play(hat(5200, 0.007 + 0.006 * v), i, e * 0.25, 0.055 * v, e % 2 ? 0.4 : -0.4, 0.3); } yield; }
      for (i = 0; i < 16; i += 4) { for (const m of [50, 57, i % 8 ? 58 : 62]) { S.play(ens(mtof(m), S.beat * 15.6, O(STR, { a: 3, r: 2.4, cut: [330, 450, 5] })), i, 0, 0.085, (m - 56) / 10, 0.7); yield; } S.play(taiko(46, 1), i, 0, 0.42, 0, 0.6); S.play(taiko(58, 1), i + 1, 3.5, 0.17, 0.3, 0.7); S.play(taiko(58, 1), i + 3, 3, 0.2, -0.3, 0.7); S.play(taiko(52, 1), i + 3, 3.5, 0.26, 0.1, 0.7); }
      for (const q of [[1, 2.5, 660], [3, 1.5, 820], [6, 2.5, 610], [9, 2.5, 700], [11, 0.5, 880], [14, 2.5, 640]]) S.play(rim(q[2]), q[0], q[1], 0.12, q[0] & 1 ? 0.55 : -0.55, 1.8); yield;
      for (const q of [[6, 0, 57, 6], [7, 2, 58, 2], [14, 0, 57, 4], [15, 0, 55, 3.5]]) S.play(ens(mtof(q[2]), q[3] * S.beat, O(HORN, { a: 0.4, r: 1.2, cut: [300, 420, 2] })), q[0], q[1], 0.17, -0.25, 1.0); S.play(ens(mtof(74), S.beat * 28, O(STR, { a: 5, r: 3, trem: 0.35, cut: [1500, 800, 6] })), 8, 0, 0.03, 0.2, 1.0); yield; S.play(sonar(1174.7, 3), 4, 0, 0.028, 0.5, 1.5); S.play(sonar(1174.7, 3), 12, 0, 0.028, -0.5, 1.5);
      return yield* mixdown(S, { loop: true, rt: 3.2, wet: 0.7, drive: 1.3, eq: [-8, 7, 2] });
    });
    def('mus.tense', 2, G2, function* () { // sits on top of the match bed, same grid
      const S = song(M.bars, M.bpm, true), root = [50, 50, 50, 50, 46, 46, 48, 48, 50, 50, 51, 51, 46, 46, 45, 45], pat = [0, 0, 2, 0, 4, 0, 5, 4, 0, 0, 2, 0, 4, 3, 2, 1], MIN = [0, 1, 3, 5, 7, 8], DOM = [0, 1, 4, 5, 7, 8], MAJ = [0, 2, 4, 2, 7, 9]; let i;
      for (i = 0; i < 16; i++) { const r = root[i], k = i / 15; for (let e = 0; e < 16; e++) { const acc = e % 4 === 0 ? 1 : e % 4 === 2 ? 0.62 : 0.42, m = r + (i % 4 === 3 && e > 11 ? 12 : 0) + (r === 50 ? MIN : r === 45 ? DOM : MAJ)[pat[e]]; S.play(ens(mtof(m), 0.075, O(SPIC, { cut: [420, 1500 + 3300 * k * acc, 0.05] })), i, e * 0.25, (0.24 + 0.14 * k) * acc, e % 2 ? 0.3 : -0.3, 0.3); if (e % 4 === 0) S.play(ens(mtof(m - 12), 0.09, O(SPIC, { cut: [300, 1600, 0.06] })), i, e * 0.25, 0.27, 0, 0.25); } yield; }
      for (i = 0; i < 16; i++) { S.play(taiko(48, 1), i, 0, 0.6, 0, 0.35); S.play(taiko(48, 1), i, 0.75, 0.32, -0.2, 0.35); S.play(taiko(64, 1), i, 1.5, 0.34, 0.35, 0.4); S.play(taiko(48, 1), i, 2, 0.5, 0, 0.35); S.play(taiko(64, 1), i, 2.75, 0.28, -0.35, 0.4); S.play(taiko(72, 1), i, 3.25, 0.26, 0.45, 0.4); S.play(taiko(72, 1), i, 3.5, 0.32, -0.45, 0.4); if (i % 4 === 3) for (let e = 0; e < 6; e++) S.play(taiko(60 + e * 4, 1), i, 2.5 + e * 0.25, 0.2 + e * 0.05, e % 2 ? 0.4 : -0.4, 0.4); for (let q = 0; q < 8; q++) S.play(rim(q % 2 ? 2300 : 1900), i, q * 0.5, 0.075, 0.15, 0.3); yield; }
      for (i = 8; i < 16; i++) for (let e = 0; e < 8; e++) if (e % 4 !== 0) S.play(taiko(82, 1), i, e * 0.5 + 0.25, 0.10 + (i - 8) * 0.018, e % 2 ? 0.55 : -0.55, 0.35);
      for (i = 0; i < 16; i += 4) { S.play(ens(mtof(root[i] - 12), S.beat * 3, O(BRAAM, { r: 2.2 })), i, 0, 0.42, 0, 0.6); S.play(ens(mtof(root[i] - 5), S.beat * 3, O(BRAAM, { r: 2.2, sub: 0 })), i, 0, 0.2, 0.2, 0.6); S.play(subHit(mtof(root[i] - 24), 0.5), i, 0, 0.5, 0, 0.2); S.play(swell(S.beat * 4, 5000), i + 3, 0, 0.16, 0, 0.4); yield; }
      [[0, 69], [4, 70], [8, 72], [12, 74]].forEach(q => S.play(ens(mtof(q[1]), S.beat * 15.6, O(STR, { a: 2.5, r: 1, trem: 0.55, cut: [1100, 1300, 6] })), q[0], 0, 0.10, 0.1, 0.7)); yield;
      return yield* mixdown(S, { loop: true, rt: 2.2, wet: 0.55, drive: 1.6, size: 2, eq: [-10, 9, 3] });
    });
    def('mus.win', 3, G2, function* () {
      const S = song(3, 90, false, 5.5), P = (m, b, d, g, o) => S.play(ens(mtof(m), d * S.beat, O(HORN, o || {})), 0, b, g, (m - 60) / 16, 0.6); S.play(taiko(46, 1), 0, 0, 0.9, 0, 0.5); S.play(subHit(29.1, 0.4), 0, 0, 0.7, 0, 0.2);
      for (const [b, d, ch, top] of [[0, 1.4, [46, 53, 58, 62], 70], [1.5, 0.45, [46, 53, 58, 62], 74], [2, 1.9, [48, 55, 60, 64], 76], [4, 5.5, [38, 50, 57, 62, 66], 78]]) { for (const m of ch) P(m, b, d, 0.26, { cut: [450, 2300, 1], r: b === 4 ? 2.2 : 0.25 }); P(top, b, d, 0.34, { cut: [700, 2800, 1.2], r: b === 4 ? 2.2 : 0.25 }); P(top - 12, b, d, 0.26, { r: b === 4 ? 2.2 : 0.25 }); S.play(ens(mtof(top), d * S.beat, O(STR, { a: 0.08, r: b === 4 ? 2.4 : 0.3, cut: [2000, 1500, 2] })), 0, b, 0.12, 0, 0.7); yield; }
      P(81, 6, 3.5, 0.24, { cut: [800, 2400, 1.4], r: 2.4 }); for (const m of [62, 66, 69]) S.play(choir(m, 5.5 * S.beat), 0, 4, 0.2, (m - 65) / 8, 0.8); yield; for (const q of [[1.5, 0.45], [2, 0.8], [3, 0.4], [3.25, 0.45], [3.5, 0.5], [3.75, 0.6], [4, 1]]) S.play(taiko(q[0] === 4 ? 44 : 60, 1), 0, q[0], q[1] * 0.8, 0, 0.5); S.play(subHit(36.7, 0.9), 0, 4, 0.9, 0, 0.2); S.play(swell(S.beat * 1.8, 7000), 0, 2.2, 0.3, 0, 0.4); const cy = [0, 1].map(() => N(3.5, { hp: 3500, a: 0.004, d: 0.8 })); S.play(cy, 0, 4, 0.13, 0, 0.5); yield;
      return yield* mixdown(S, { rt: 3, wet: 0.7, drive: 1.6 });
    });
    def('mus.lose', 3, G2, function* () {
      const S = song(3, 72, false, 5); S.play(taiko(40, 1), 0, 0, 0.9, 0, 0.7); S.play(subHit(36.7, 0.8), 0, 0, 0.9, 0, 0.2); S.play(ens(mtof(38), 2.2 * S.beat, O(BRAAM, { r: 2, cut: [180, 1000, 0.8] })), 0, 0, 0.6, 0, 0.6); yield;
      for (const [b, d, ch] of [[0, 2.9, [50, 57, 62, 65]], [3, 1.9, [46, 53, 58, 62]], [5, 5, [38, 50, 53, 57, 64]]]) { for (const m of ch) { S.play(ens(mtof(m), d * S.beat, O(STR, { a: 0.35, r: b === 5 ? 3 : 0.8, cut: [600, 500, 1.5] })), 0, b, 0.17, (m - 55) / 14, 0.7); yield; } } for (const q of [[0.5, 69, 1.5], [2, 65, 1], [3, 64, 1.5], [4.5, 60, 0.5], [5, 62, 4.5]]) { S.play(cello(q[1] - 12, q[2] * S.beat, { r: q[0] === 5 ? 2.5 : 0.5 }), 0, q[0], 0.42, 0.1, 0.7); S.play(ens(mtof(q[1] - 12), q[2] * S.beat, O(HORN, { cut: [300, 700, 1], r: q[0] === 5 ? 2.5 : 0.5 })), 0, q[0], 0.3, -0.2, 0.7); yield; }
      S.play(piano(74, 0.6, 5), 0, 5, 0.3, 0.2, 1); S.play(piano(69, 0.45, 5), 0, 6, 0.25, 0.3, 1); S.play(piano(64, 0.4, 5), 0, 7, 0.25, 0.1, 1); S.play(taiko(40, 1), 0, 5, 0.6, 0, 0.7); S.play(subHit(36.7, 0.8), 0, 5, 0.6, 0, 0.2); return yield* mixdown(S, { rt: 4, wet: 0.8, drive: 1.35 });
    });

    // run one recipe to the end (generators yield so a main-thread fallback can time-slice them)
    const make = name => { let r = RC[name].fn(); if (r && typeof r.next === 'function') r = run(r); return r; };
    const start = name => { const r = RC[name].fn(); return r && typeof r.next === 'function' ? r : (function* () { return r; })(); };
    const list = grp => Object.keys(RC).filter(k => !grp || RC[k].grp === grp).sort((a, b) => RC[a].prio - RC[b].prio);
    return { SR, RC, make, start, list };
  };

  // =====================================================================================
  // ENGINE: buffer bank, voices, spaces, mix, music, ambience, announcer
  // =====================================================================================
  const RATE = 48000, bank = Object.create(null), last = Object.create(null), waiting = [];
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v, sat = v => v < 0 ? 0 : v > 1 ? 1 : v, smooth = (a, b, v) => { const t = sat((v - a) / (b - a)); return t * t * (3 - 2 * t); }, rand = (a, b) => a + Math.random() * (b - a);
  const W = typeof window !== 'undefined' ? window : null;
  let ctx = null, N = null, offline = false, booted = false, loaded = 0, total = 0, coreLeft = 1, dead = false;
  const vol = { master: 0.8, sfx: 1, music: 0.6, voice: 0.8 }, curve = v => Math.pow(sat(+v || 0), 1.6);
  const L = { x: 0, y: 1.7, z: 0, yaw: 0, pitch: 0, indoor: 0, fx: 0, fy: 0, fz: -1, rx: 1, rz: 0 };

  // ------------------------------------------------------------------------------- buffer bank
  function store(name, chans, rate) {
    const b = new AudioBuffer({ length: chans[0].length, numberOfChannels: chans.length, sampleRate: rate }); for (let c = 0; c < chans.length; c++) b.copyToChannel(chans[c], c);
    const k = name.replace(/\.\d+$/, ''); (bank[k] || (bank[k] = [])).push(b); loaded++; A.progress = total ? loaded / total : 0;
    if (ctx) { if (k === 'ir.out' && N.convO) N.convO.buffer = b; else if (k === 'ir.in' && N.convI) N.convI.buffer = b; }
  }
  // music, ambience and distant sounds hold nothing above 10 kHz, so half the sample rate saves time and memory
  const rateOf = n => /^(mus|amb|far|boomw|boomf|tinnitus)\./.test(n) ? RATE / 2 : RATE;
  // Synthesis starts as soon as the script is loaded: a priority queue drained by a few background threads.
  function boot() {
    if (booted || !W || typeof AudioBuffer === 'undefined') return; booted = true; const queue = Synth(RATE).list(); total = queue.length;
    const src = '(' + (function (Synth) { const S = {}; onmessage = e => { const n = e.data[0], r = e.data[1]; try { const ch = (S[r] || (S[r] = Synth(r))).make(n); postMessage({ n, r, ch }, ch.map(c => c.buffer)); } catch (err) { postMessage({ n, err: String(err && err.stack || err) }); } }; }).toString() + ')(' + Synth.toString() + ')';
    let slicing = false; const slice = () => { // no workers available: small time slices on the main thread
      if (slicing) return; slicing = true; const S = {}; let g = null, n = null; const go = () => { const t0 = performance.now(); while (performance.now() - t0 < 9) { try { if (!g) { n = queue.shift(); if (!n) return; const r = rateOf(n); g = (S[r] || (S[r] = Synth(r))).start(n); } const q = g.next(); if (q.done) { g = null; store(n, q.value, rateOf(n)); } } catch (e) { g = null; } } setTimeout(go, 12); }; setTimeout(go, 30); };
    let url = null; try { url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' })); } catch (e) { /* no blobs */ } if (!url || typeof Worker === 'undefined') return slice();
    const cores = (W.navigator && navigator.hardwareConcurrency) || 4, nw = clamp(Math.floor(cores / 2) - 1, 2, 4); let live = 0;
    for (let i = 0; i < nw; i++) {
      let w; try { w = new Worker(url); } catch (e) { continue; } live++; const mine = []; const give = () => { while (mine.length < 2 && queue.length) { const n = queue.shift(); mine.push(n); w.postMessage([n, rateOf(n)]); if (n === 'mus.menu') break; } if (!mine.length && w) { w.terminate(); w = null; if (--live === 0) URL.revokeObjectURL(url); } };
      w.onmessage = e => { const d = e.data, k = mine.indexOf(d.n); if (k >= 0) mine.splice(k, 1); if (d.err) { if (A.debug) console.warn('audio', d.n, d.err); } else try { store(d.n, d.ch, d.r); } catch (err) { /* out of memory: that sound stays silent */ } give(); };
      w.onerror = e => { if (e.preventDefault) e.preventDefault(); queue.unshift(...mine.splice(0)); w.terminate(); w = null; if (--live === 0) slice(); }; give();
    }
    if (!live) slice();
  }
  function pick(name) { const a = bank[name]; if (!a) return null; const n = a.length; if (n === 1) return a[0]; let i = (Math.random() * n) | 0; if (i === last[name]) i = (i + 1) % n; last[name] = i; return a[i]; }

  // ------------------------------------------------------------------------------- graph
  function build() {
    const c = ctx, G = (v, to) => { const g = c.createGain(); g.gain.value = v; if (to) g.connect(to); return g; }; N = {};
    // master: glue compressor (6 ms look-ahead) into a soft ceiling that can never pass 0 dBFS
    const shape = c.createWaveShaper(), CN = 8193, cv = new Float32Array(CN); for (let i = 0; i < CN; i++) { const x = (i / (CN - 1) * 2 - 1) * 4, a = Math.abs(x); cv[i] = Math.sign(x) * (a < 0.65 ? a : 0.65 + 0.31 * Math.tanh((a - 0.65) / 0.31)); } shape.curve = cv; shape.connect(c.destination); N.out = shape;
    N.pre = G(0.25, shape); N.comp = c.createDynamicsCompressor(); N.comp.threshold.value = -10; N.comp.knee.value = 8; N.comp.ratio.value = 4; N.comp.attack.value = 0.002; N.comp.release.value = 0.16; N.comp.connect(N.pre); N.pre.gain.value = 0.25 * MAKEUP;
    N.fade = G(1, N.comp); N.master = G(curve(vol.master), N.fade);
    N.ui = G(curve(vol.sfx), N.master); N.voice = G(curve(vol.voice), N.master); N.ring = G(curve(vol.sfx), N.master);
    N.muf = c.createBiquadFilter(); N.muf.type = 'lowpass'; N.muf.frequency.value = 21000; N.muf.Q.value = 0.5; N.world = G(1, N.master); N.muf.connect(N.world);
    N.act = G(1, N.muf); N.sfx = G(curve(vol.sfx), N.act); N.duck = G(1, N.muf); N.amb = G(curve(vol.sfx), N.duck); N.ambLp = c.createBiquadFilter(); N.ambLp.type = 'lowpass'; N.ambLp.frequency.value = 19000; N.ambLp.Q.value = 0.4; N.ambLp.connect(N.amb); N.music = G(curve(vol.music), N.duck);
    N.send = G(1); N.sO = G(1); N.sI = G(0); N.send.connect(N.sO); N.send.connect(N.sI); N.convO = c.createConvolver(); N.convI = c.createConvolver(); N.sO.connect(N.convO); N.sI.connect(N.convI); N.retO = G(1.5, N.sfx); N.retI = G(1.7, N.sfx); N.convO.connect(N.retO); N.convI.connect(N.retI);
    const spaces = () => { if (bank['ir.out']) N.convO.buffer = bank['ir.out'][0]; if (bank['ir.in']) N.convI.buffer = bank['ir.in'][0]; }; if (offline) spaces(); else setTimeout(spaces, 60);
    // voices
    N.near = []; N.far = []; N.flat = []; N.top = [];
    for (let i = 0; i < 11; i++) N.near.push(mkVoice('HRTF')); for (let i = 0; i < 20; i++) N.far.push(mkVoice('equalpower')); for (let i = 0; i < 11; i++) N.flat.push(mkVoice(null, N.sfx)); for (let i = 0; i < 8; i++) N.top.push(mkVoice(null, N.ui));
  }
  function panner(model) { const p = ctx.createPanner(); p.panningModel = model; p.distanceModel = 'inverse'; p.refDistance = 1; p.rolloffFactor = 0; return p; }
  const place = (p, x, y, z) => { if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; } else p.setPosition(x, y, z); };
  function mkVoice(model, bus) {
    const v = { model, src: null, g: null, end: 0, start: 0, score: 0, key: '', x: 0, y: 0, z: 0, az: 9, lp: null, pan: null, send: null };
    if (model) { v.lp = ctx.createBiquadFilter(); v.lp.type = 'lowpass'; v.lp.Q.value = 0.3; v.pan = panner(model); v.lp.connect(v.pan); v.pan.connect(N.sfx); v.send = ctx.createGain(); v.lp.connect(v.send); v.send.connect(N.send); v.inp = v.lp; }
    else { v.pan = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain(); v.pan.connect(bus); v.inp = v.pan; if (bus === N.sfx) { v.send = ctx.createGain(); v.pan.connect(v.send); v.send.connect(N.send); } }
    return v;
  }
  // free voice first, otherwise the quietest / most finished one; null when the new sound matters less
  function grab(pool, now, score, az) {
    let best = null, bs = Infinity, free = null, fa = 9; for (let i = 0; i < pool.length; i++) { const v = pool[i]; if (v.end <= now) { v.src = null; if (az === undefined) return v; const q = Math.abs(v.az - az); if (q < fa) { fa = q; free = v; } continue; } if (free) continue; const s = v.score * (0.15 + 0.85 * (v.end - now) / (v.end - v.start)); if (s < bs) { bs = s; best = v; } }
    if (free) return free; if (bs > score * 1.15) return null; choke(best, now, 0.004); A.stolen++; return best;
  }
  function choke(v, now, tau) { if (!v.src || v.end <= now) return; const g = v.g.gain; try { g.cancelScheduledValues(now); g.setTargetAtTime(0, now, tau); v.src.stop(now + tau * 7); } catch (e) { /* already stopped */ } v.end = Math.min(v.end, now + tau * 4); v.score *= 0.2; }
  function fire(v, buf, g, rate, t, score, key) {
    const s = ctx.createBufferSource(), e = ctx.createGain(); s.buffer = buf; if (rate !== 1) s.playbackRate.value = rate; e.gain.value = g; s.connect(e); e.connect(v.inp); s.start(t); v.src = s; v.g = e; v.start = t; v.end = t + buf.duration / rate; v.score = score; v.key = key; A.played++; return v;
  }
  const on = () => ctx !== null && !dead;
  // flat (own, interface) sounds
  function play2(name, g, o) {
    if (!on()) return null; const b = pick(name); if (!b || g < 0.0008) return null; o = o || NONE; const now = ctx.currentTime, v = grab(o.top ? N.top : N.flat, now, g * (o.prio || 1)); if (!v) return null;
    if (v.pan.pan) v.pan.pan.value = o.pan || 0; if (v.send) v.send.gain.value = o.send || 0; return fire(v, b, g, (o.rate || 1) * (1 + (o.jit === undefined ? 0.03 : o.jit) * (Math.random() * 2 - 1)), now + (o.delay || 0), g * (o.prio || 1), name);
  }
  const NONE = {}, mufAt = (d, oc) => { const f = 20000 * Math.exp(-d / 46) + 700; return oc ? Math.min(f, 5600 * Math.exp(-oc * 1.4)) : f; };
  // 0 = open, 0.5 = partly covered, 1 = fully hidden
  function occl(x, y, z) {
    const w = BW.world; if (!w || !w.clear) return 0; const dx = x - L.x, dy = y - L.y, dz = z - L.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz); if (d < 1.2) return 0; const k = Math.max(0.5, (d - 0.35) / d), m = BW.F ? BW.F.SIGHT : 4;
    const a = w.clear(L.x, L.y, L.z, L.x + dx * k, L.y + dy * k, L.z + dz * k, m); if (a) return 0; const b = w.clear(L.x, L.y + 0.3, L.z, L.x + dx * k, L.y + dy * k + 1.9, L.z + dz * k, m); return b ? 0.5 : 1;
  }
  const dist = (x, y, z) => { const a = x - L.x, b = y - L.y, c = z - L.z; return Math.sqrt(a * a + b * b + c * c); };
  const fallG = (p, d) => Math.pow(p.ref / Math.max(p.ref, d), p.roll) * (1 - smooth(p.max * 0.7, p.max, d));
  // positioned sound. p = preset {ref, roll, max, send, near, prio, occ}
  function play3(name, x, y, z, g, p, o) {
    if (!on()) return null; o = o || NONE; const d = o.d === undefined ? dist(x, y, z) : o.d; if (d > p.max) return null; const b = pick(name); if (!b) return null;
    const oc = o.oc === undefined ? (p.occ === 0 ? 0 : occl(x, y, z)) : o.oc; g *= fallG(p, d) * (1 - 0.5 * oc); if (g < 0.0025) return null; const now = ctx.currentTime, hr = d < p.near, sc = g * (p.prio || 1);
    if (o.key) for (const pool of [N.near, N.far]) for (let i = 0; i < pool.length; i++) { const v = pool[i]; if (v.key === o.key && v.end > now && Math.abs(v.x - x) + Math.abs(v.z - z) < 1.6) choke(v, now, 0.032); }
    const az = hr ? Math.atan2((x - L.x) * L.rx + (z - L.z) * L.rz, (x - L.x) * L.fx + (z - L.z) * L.fz) : 0; let v = grab(hr ? N.near : N.far, now, sc, hr ? az : undefined); if (!v && hr) v = grab(N.far, now, sc); if (!v) return null;
    if (v.model === 'HRTF') { g *= HRTF_G; if (Math.abs(v.az - az) > 0.16 || Math.abs(v.y - L.y - (y - L.y)) > 2) { v.pan.disconnect(); v.lp.disconnect(v.pan); v.pan = panner('HRTF'); v.lp.connect(v.pan); v.pan.connect(N.sfx); } v.az = az; } // a fresh node starts at the right angle, a reused one would sweep there from its old position
    // keep very close sources from flipping sides
    let px = x, py = y, pz = z; if (d < 0.6) { px = L.x + L.fx * 0.6 + (x - L.x); py = L.y; pz = L.z + L.fz * 0.6 + (z - L.z); } place(v.pan, px, py, pz); v.x = x; v.y = y; v.z = z; v.lp.frequency.value = Math.min(o.lp || 22000, mufAt(d, oc)); v.send.gain.value = (p.send || 0) * (0.7 + 0.6 * smooth(4, 45, d)) * (1 + 0.4 * oc);
    return fire(v, b, g, (o.rate || 1) * (1 + (o.jit === undefined ? 0.035 : o.jit) * (Math.random() * 2 - 1)), now + (o.delay || 0), sc, o.key || name);
  }
  const P = {
    gun: { ref: 5, roll: 0.85, max: 95, send: 0.26, near: 18, prio: 2.2 }, sup: { ref: 3.5, roll: 1.0, max: 50, send: 0.2, near: 16, prio: 1.6 }, far: { ref: 16, roll: 0.62, max: 240, send: 0.22, near: 0, prio: 1.6 },
    step: { ref: 2.4, roll: 0.92, max: 34, send: 0.10, near: 18, prio: 1.5 }, soft: { ref: 1.6, roll: 1.2, max: 14, send: 0.06, near: 14, prio: 1 }, hand: { ref: 1.8, roll: 1.15, max: 22, send: 0.08, near: 12, prio: 0.9 },
    imp: { ref: 3, roll: 0.95, max: 55, send: 0.16, near: 14, prio: 0.8, occ: 1 }, whiz: { ref: 2, roll: 0.7, max: 20, send: 0.10, near: 30, prio: 2, occ: 0 }, case: { ref: 1.5, roll: 1.1, max: 14, send: 0.08, near: 8, prio: 0.35, occ: 0 },
    boom: { ref: 9, roll: 0.75, max: 160, send: 0.35, near: 0, prio: 4 }, boomf: { ref: 30, roll: 0.6, max: 420, send: 0.15, near: 0, prio: 3, occ: 0 }, glass: { ref: 4, roll: 0.9, max: 70, send: 0.2, near: 16, prio: 1.4 }, nade: { ref: 2.6, roll: 0.95, max: 34, send: 0.1, near: 20, prio: 2.4 }, amb: { ref: 30, roll: 0.7, max: 220, send: 0.5, near: 0, prio: 0.3, occ: 0 }
  };
  // simple rate limiter: at most `n` calls per window
  const lim = Object.create(null); function allow(key, win, n) { const t = ctx.currentTime, q = lim[key] || (lim[key] = { t: -1, n: 0 }); if (t - q.t > win) { q.t = t; q.n = 1; return true; } return ++q.n <= n; }

  // ------------------------------------------------------------------------------- dynamics state, updated in tick()
  const S = { duck: 0, hold: 0, flash: 0, flashD: 1, low: 0, beat: 0, dv: 1, mf: 21000, wg: 1, ind: -1, ambF: 0, speak: 0, paused: false, act: 1 };
  const duck = (k, h) => { if (k > S.duck) S.duck = k; const e = ctx.currentTime + (h || 0.12); if (e > S.hold) S.hold = e; if (S.duck > 1 - S.dv + 0.12) setDuck(); };
  const setDuck = () => { const v = 1 - Math.max(S.duck, S.speak * 0.3); if (Math.abs(v - S.dv) > 0.008) { S.dv = v; N.duck.gain.setTargetAtTime(v, ctx.currentTime, v < S.dv ? 0.012 : 0.05); } };
  const deafen = (k, sec) => { if (k > S.flash) { S.flash = k; S.flashD = sec; } };
  const to = (p, v, tau) => p.setTargetAtTime(v, ctx.currentTime, tau);

  let lastTick = 0, wall = 0;
  function tick(dt) {
    if (!on()) return; const now = ctx.currentTime; lastTick = now;
    if (now > S.hold) S.duck *= Math.exp(-dt / 0.42); if (S.duck < 0.004) S.duck = 0; setDuck();
    if (S.flash > 0) { S.flash = Math.max(0, S.flash - dt / S.flashD); }
    const ps = S.paused || BW.paused === true, at = BW.G && BW.G.attract ? 0.34 : 1; if (at !== S.act) { S.act = at; to(N.act.gain, at, 0.35); }
    const fk = Math.pow(S.flash, 0.7), m = Math.max(fk, S.low * 0.5, ps ? 0.62 : 0), f = 21000 * Math.pow(0.017, m), wg = (1 - 0.55 * fk) * (1 - 0.12 * S.low) * (ps ? 0.55 : 1);
    if (Math.abs(f - S.mf) > S.mf * 0.02) { S.mf = f; to(N.muf.frequency, f, 0.05); } if (Math.abs(wg - S.wg) > 0.01) { S.wg = wg; to(N.world.gain, wg, 0.05); }
    if (S.low > 0.12) { if (S.beat < now) S.beat = now + 0.05; if (S.beat < now + 0.25) { play2('heart', 0.16 + 0.30 * S.low, { top: 1, delay: S.beat - now, jit: 0.01, prio: 2 }); S.beat += 60 / (72 + 52 * S.low); } }
    if (Math.abs(L.indoor - S.ind) > 0.015) { S.ind = L.indoor; to(N.sO.gain, 1 - 0.88 * S.ind, 0.12); to(N.sI.gain, S.ind, 0.12); to(N.ambLp.frequency, 19000 * Math.pow(0.075, S.ind), 0.15); }
    ambience(now, dt); for (let i = loops.length - 1; i >= 0; i--) loops[i]._tick(now, dt); musicTick(now);
  }

  // ------------------------------------------------------------------------------- ambience
  const amb = { on: true, sea: null, wind: null, gull: 4, rig: 7, war: 12, t: 0 };
  function ambience(now) {
    if (!amb.sea && bank['amb.sea']) { const s = ctx.createBufferSource(), sp = ctx.createChannelSplitter(2); s.buffer = bank['amb.sea'][0]; s.loop = true; s.connect(sp); amb.sea = { s, p: [panner('equalpower'), panner('equalpower')], g: ctx.createGain() }; amb.sea.p.forEach((p, i) => { sp.connect(p, i); p.connect(amb.sea.g); place(p, i ? 25 : -25, 1, 46); }); amb.sea.g.gain.value = 0; amb.sea.g.connect(N.ambLp); s.start(now, Math.random() * 20); amb.t = 0; }
    if (!amb.wind && bank['amb.wind']) { const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = bank['amb.wind'][0]; s.loop = true; g.gain.value = 0; s.connect(g); g.connect(N.ambLp); s.start(now, Math.random() * 15); amb.wind = { s, g }; amb.t = 0; }
    if (now >= amb.t) { // slow housekeeping, 5 times a second
      amb.t = now + 0.2; const k = amb.on ? 1 : 0, ind = 1 - 0.55 * L.indoor;
      if (amb.sea) { const dz = Math.max(3, 44 - L.z), side = Math.max(22, dz * 0.8), a = amb.sea.p; place(a[0], L.x - side, 1, L.z + dz); place(a[1], L.x + side, 1, L.z + dz); to(amb.sea.g.gain, k * ind * 0.42 / (1 + dz / 24), 0.4); } // facing the sea, left stays left
      if (amb.wind) to(amb.wind.g.gain, k * (0.10 + 0.009 * clamp(L.y, 0, 12)) * (1 - 0.7 * L.indoor), 0.4);
      if (!k || L.indoor > 0.85) return;
      if (now > amb.gull) { amb.gull = now + rand(7, 22); const a = rand(0, 6.28); play3('amb.gull', L.x + Math.cos(a) * rand(20, 55), rand(14, 30), Math.max(-10, L.z + Math.sin(a) * 40 + 18), 0.20 * rand(0.5, 1), P.amb, { jit: 0.07 }); }
      if (now > amb.rig) { amb.rig = now + rand(6, 17); play3('amb.rig', L.x + rand(-45, 45), 7, rand(41, 52), 0.16 * rand(0.4, 1), P.amb, { jit: 0.06 }); }
      if (now > amb.war) { amb.war = now + rand(13, 34); play2('amb.war', 0.17 * rand(0.5, 1), { pan: rand(-0.7, 0.7), send: 0.2, prio: 0.3 }); }
    }
  }

  // ------------------------------------------------------------------------------- positioned loops
  const LP = { jet: { ref: 45, roll: 1.05, max: 1400, g: 0.95, dop: 1, prio: 1 }, drone: { ref: 4, roll: 0.95, max: 120, g: 0.5, dop: 0.6 }, fire: { ref: 2.2, roll: 1.2, max: 34, g: 0.42, dop: 0 }, static: { ref: 2, roll: 1, max: 30, g: 0.2, dop: 0 } };
  const loops = [], DUD = { set() {}, stop() {}, ok: false };
  class Loop {
    constructor(name, x, y, z) { this.name = name; this.p = LP[name]; this.x = x || 0; this.y = y || 0; this.z = z || 0; this.vol = 1; this.rate = 0; this.d0 = -1; this.dr = 1; this.src = null; this.dead = false; this.t = 0; this.ok = true; this.gv = -1; this.fv = -1; }
    set(x, y, z, v, rate) { if (this.dead) return; if (x !== undefined) { this.x = x; this.y = y; this.z = z; } if (v !== undefined && v === v) this.vol = Math.max(0, v); if (rate) this.rate = rate; if (this.pan) place(this.pan, this.x, this.y, this.z); }
    _tick(now, dt) {
      if (!this.src) { const b = bank['loop.' + this.name]; if (!b) return; const s = this.src = ctx.createBufferSource(); s.buffer = b[0]; s.loop = true; this.g = ctx.createGain(); this.g.gain.value = 0; this.lp = ctx.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.Q.value = 0.3; this.pan = panner('equalpower'); this.sd = ctx.createGain(); this.sd.gain.value = this.name === 'jet' ? 0.25 : 0.1; place(this.pan, this.x, this.y, this.z); s.connect(this.g); this.g.connect(this.lp); this.lp.connect(this.pan); this.pan.connect(N.sfx); this.lp.connect(this.sd); this.sd.connect(N.send); s.start(now, Math.random() * b[0].duration); }
      const d = dist(this.x, this.y, this.z); if (this.t < now) { this.t = now + 0.25; this.oc = this.name === 'jet' ? 0 : occl(this.x, this.y + 0.3, this.z); }
      const g = this.p.g * this.vol * fallG(this.p, d) * (1 - 0.45 * this.oc), f = this.name === 'jet' ? 700 + 15000 * Math.exp(-d / 170) : mufAt(d, this.oc); if (Math.abs(g - this.gv) > 0.004) { const t0 = this.gv < 0; this.gv = g; to(this.g.gain, g, t0 ? 0.25 : 0.07); } if (Math.abs(f - this.fv) > this.fv * 0.03) { this.fv = f; to(this.lp.frequency, f, 0.06); }
      if (this.d0 >= 0 && dt > 0.001 && this.p.dop && !this.rate) { const vr = clamp((d - this.d0) / dt, -260, 260) * this.p.dop; this.dr += (343 / (343 + vr) - this.dr) * Math.min(1, dt * 9); } this.d0 = d; const r = clamp(this.rate || this.dr, 0.3, 3); if (Math.abs(r - (this.rv || 1)) > 0.003) { this.rv = r; to(this.src.playbackRate, r, this.rate ? 0.16 : 0.04); }
    }
    stop() { if (this.dead) return; this.dead = true; const i = loops.indexOf(this); if (i >= 0) loops.splice(i, 1); if (this.src) { try { const t = ctx.currentTime; this.g.gain.cancelScheduledValues(t); this.g.gain.setTargetAtTime(0, t, 0.09); this.src.stop(t + 0.7); const q = this; this.src.onended = () => { q.pan.disconnect(); q.sd.disconnect(); }; } catch (e) { /* gone */ } } }
  }

  // ------------------------------------------------------------------------------- music: whole loops, so no drift; layers share one start time
  const MU = { want: 'off', cur: 'off', tr: {} }, LV = { menu: 1.75, match: 0.62, tense: 0.95, win: 1.8, lose: 1.7 };
  function trk(id, loop, g, t, tau) { let q = MU.tr[id]; if (q) { to(q.g.gain, g, tau); return q; } const s = ctx.createBufferSource(), e = ctx.createGain(); s.buffer = bank['mus.' + id][0]; s.loop = loop; e.gain.value = 0; e.gain.setTargetAtTime(g, t, tau); s.connect(e); e.connect(N.music); s.start(t); q = MU.tr[id] = { s, g: e }; if (!loop) s.onended = () => { if (MU.tr[id] === q) delete MU.tr[id]; }; return q; }
  function drop(id, tau) { const q = MU.tr[id]; if (!q) return; delete MU.tr[id]; const t = ctx.currentTime; q.s.onended = null; try { q.g.gain.cancelScheduledValues(t); q.g.gain.setTargetAtTime(0, t, tau); q.s.stop(t + tau * 8); } catch (e) { /* gone */ } }
  function musicTick(now) {
    const w = MU.want; if (w === MU.cur) { if ((w === 'win' || w === 'lose') && !MU.tr[w] && !MU.tr.menu && bank['mus.menu']) trk('menu', true, LV.menu * 0.55, now + 0.8, 3); return; } const need = w === 'tense' ? ['match', 'tense'] : w === 'off' ? [] : [w]; for (const n of need) if (!bank['mus.' + n]) { if (MU.cur !== 'off' && w !== 'tense') { for (const id in MU.tr) drop(id, 0.4); MU.cur = 'off'; } return; } MU.cur = w; const t = now + 0.03;
    if (w === 'menu') { for (const id in MU.tr) if (id !== 'menu') drop(id, 0.5); trk('menu', true, LV.menu, t, 0.7); }
    else if (w === 'match' || w === 'tense') { drop('menu', 0.5); drop('win', 0.4); drop('lose', 0.4); const fresh = !MU.tr.match; if (fresh) drop('tense', 0.1); trk('match', true, LV.match, t, fresh ? 1.2 : 0.8); if (bank['mus.tense']) { if (!MU.tr.tense && !fresh) { drop('match', 0.3); trk('match', true, LV.match, t, 0.3); } trk('tense', true, w === 'tense' ? LV.tense : 0, t, w === 'tense' ? 0.9 : 0.7); } }
    else if (w === 'win' || w === 'lose') { for (const id in MU.tr) drop(id, 0.16); trk(w, false, LV[w], t, 0.004); }
    else for (const id in MU.tr) drop(id, 0.45);
  }

  // ------------------------------------------------------------------------------- announcer
  const VO = { q: [], busy: false, voice: undefined, stat: null, id: 0, cur: null };
  function voiceFor() {
    if (VO.voice !== undefined && VO.voice !== null) return VO.voice; let vs = []; try { vs = W.speechSynthesis.getVoices() || []; } catch (e) { return null; }
    const en = vs.filter(v => v.localService && /^en/i.test(v.lang)); if (!en.length) return null; const s = v => (/george|ryan|guy|mark|david|daniel|james|alex|fred|tom|aaron|arthur|male/i.test(v.name) ? 4 : 0) + (/en-GB/i.test(v.lang) ? 1.5 : /en-US/i.test(v.lang) ? 1 : 0) - (/female|zira|hazel|susan|samantha|victoria/i.test(v.name) ? 2 : 0); en.sort((a, b) => s(b) - s(a)); return VO.voice = en[0];
  }
  function sayNext() {
    if (VO.busy || !on() || offline) return; const t = performance.now(); let q; while ((q = VO.q.shift()) && t - q.t > 4500); if (!q) return; if (curve(vol.voice) * curve(vol.master) < 0.002) return;
    VO.busy = true; const id = ++VO.id; S.speak = 1; setDuck(); play2('squelch.on', 0.17, { top: 1, jit: 0 });
    const end = () => { if (id !== VO.id || !VO.busy) return; VO.busy = false; VO.cur = null; S.speak = 0; if (VO.stat) { try { VO.stat.stop(ctx.currentTime + 0.03); } catch (e) { /* gone */ } VO.stat = null; } play2('squelch.off', 0.14, { top: 1, jit: 0 }); setTimeout(sayNext, 380); };
    setTimeout(() => {
      if (id !== VO.id) return; try {
        const v = voiceFor(), SS = W.speechSynthesis; if (!v || !SS || typeof SpeechSynthesisUtterance === 'undefined') return end();
        const b = bank['loop.static']; if (b) { const s = VO.stat = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = b[0]; s.loop = true; g.gain.value = 0.035; s.connect(g); g.connect(N.voice); s.start(); }
        const u = VO.cur = new SpeechSynthesisUtterance(q.text); u.voice = v; u.lang = v.lang; u.pitch = 0.78; u.rate = 1.12; u.volume = sat(curve(vol.voice) * Math.pow(sat(vol.master), 0.8) * 1.1); u.onend = u.onerror = end; if (SS.paused) SS.resume(); SS.speak(u); setTimeout(end, 2500 + q.text.length * 95);
      } catch (e) { end(); }
    }, 170);
  }
  function hush() { VO.q.length = 0; if (VO.busy) { try { W.speechSynthesis.cancel(); } catch (e) { /* none */ } } }

  // =====================================================================================
  // PUBLIC INTERFACE
  // =====================================================================================
  const sndOf = id => { const w = BW.WEAPONS && BW.WEAPONS[id]; return w && w.snd || (bank['own.' + id] ? id : 'rifle'); };
  const GL = { rifle: 0.74, heavy: 0.80, smg: 0.40, shotgun: 0.94, lmg: 0.80, sniper: 1.08, pistol: 0.66 }, TL = { rifle: 0.38, heavy: 0.42, smg: 0.14, shotgun: 0.52, lmg: 0.42, sniper: 0.70, pistol: 0.32 };
  const SURF = { concrete: 1, metal: 1, wood: 1, tile: 1, sand: 1, glass: 1, plaster: 1, leaf: 1 }, surfOf = s => SURF[s] ? s : 'concrete';
  const SG = { concrete: 1, metal: 1.1, wood: 0.95, tile: 1.05, sand: 0.9, glass: 1.05, plaster: 0.95, leaf: 0.85 };
  const chokeIf = (v, pre, now, tau) => { if (v && v.key.startsWith(pre)) choke(v, now, tau); };
  let lastOwn = 0, ownBody = null, ownTail = null, ownRoom = null, foot = 1, unlock = null;

  const api = {
    init(testCtx) {
      if (ctx || dead) { if (ctx && ctx.state === 'suspended' && !offline) ctx.resume().catch(() => {}); return; }
      const AC = W && (W.AudioContext || W.webkitAudioContext); if (!testCtx && !AC) { dead = true; return; } boot();
      if (testCtx) { ctx = testCtx; offline = true; } else { try { ctx = new AC({ sampleRate: RATE, latencyHint: 'interactive' }); } catch (e) { ctx = new AC(); } }
      build(); if (offline) return; wall = performance.now();
      const res = () => { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); }; res(); for (const ev of ['pointerdown', 'keydown', 'touchend']) W.addEventListener(ev, res, { passive: true });
      if (W.speechSynthesis) try { voiceFor(); W.speechSynthesis.addEventListener('voiceschanged', () => { VO.voice = undefined; voiceFor(); }); } catch (e) { /* optional */ }
      document.addEventListener('visibilitychange', () => { const h = document.hidden; to(N.fade.gain, h ? 0 : 1, h ? 0.08 : 0.25); if (h) hush(); });
      setInterval(() => { if (ctx.currentTime - lastTick > 0.2) tick(0.12); }, 120); // keeps music, ambience and fades alive while the game loop is not calling update()
    },
    set(o) { if (!o) return; for (const k in vol) if (typeof o[k] === 'number' && o[k] === o[k]) vol[k] = sat(o[k]); if (!on()) return; to(N.master.gain, curve(vol.master), 0.04); for (const n of ['sfx', 'ui', 'amb', 'ring']) to(N[n].gain, curve(vol.sfx), 0.04); to(N.music.gain, curve(vol.music), 0.04); to(N.voice.gain, curve(vol.voice), 0.04); },
    listener(x, y, z, yaw, pitch, indoor) {
      if (!(x === x) || !(y === y) || !(z === z)) return; yaw = yaw || 0; pitch = pitch || 0; const cp = Math.cos(pitch), sp = Math.sin(pitch), sy = Math.sin(yaw), cy = Math.cos(yaw); L.x = x; L.y = y; L.z = z; L.yaw = yaw; L.pitch = pitch; if (indoor !== undefined) L.indoor = sat(indoor); L.fx = -sy * cp; L.fy = sp; L.fz = -cy * cp; L.rx = cy; L.rz = -sy;
      if (!on()) return; const l = ctx.listener; if (l.positionX) { l.positionX.value = x; l.positionY.value = y; l.positionZ.value = z; l.forwardX.value = L.fx; l.forwardY.value = sp; l.forwardZ.value = L.fz; l.upX.value = sy * sp; l.upY.value = cp; l.upZ.value = cy * sp; } else if (l.setPosition) { l.setPosition(x, y, z); l.setOrientation(L.fx, sp, L.fz, sy * sp, cp, cy * sp); }
    },
    update(dt) { if (on()) tick(clamp(dt || 0, 0, 0.25)); },

    shot(wep, x, y, z, own) {
      if (!on()) return; const id = sndOf(wep), now = ctx.currentTime;
      if (own) {
        const ind = L.indoor, r = 1 + rand(-0.022, 0.022), tg = TL[id] * (now - lastOwn < 0.16 ? 0.72 : 1); lastOwn = now; chokeIf(ownBody, 'own.', now, 0.045); chokeIf(ownTail, 'tail', now, 0.07); chokeIf(ownRoom, 'room', now, 0.05); // the previous shot makes room for the next one
        ownBody = play2('own.' + id, GL[id] * rand(1.02, 1.1), { rate: r, jit: 0, prio: 6, send: id === 'smg' ? 0.04 : 0.10 }); ownTail = ind < 0.97 ? play2('tail.' + id, tg * (1 - ind * 0.9), { rate: r, jit: 0.02, prio: 4 }) : null; ownRoom = ind > 0.04 ? play2('room.' + id, tg * 1.15 * ind, { rate: r, jit: 0.02, prio: 4 }) : null; duck(id === 'smg' ? 0.25 : 0.5, 0.10); return;
      }
      const d = dist(x, y, z), oc = occl(x, y, z), sup = id === 'smg', nw = Math.sqrt(1 - smooth(22, 46, d)), fw = Math.sqrt(smooth(sup ? 14 : 18, 40, d)), dl = d > 14 ? Math.min(0.22, (d - 14) * 0.0024) : 0; if (nw > 0.05) play3('tp.' + id, x, y, z, GL[id] * 0.92 * nw, sup ? P.sup : P.gun, { d, oc, delay: dl, key: 'g' + id });
      if (fw > 0.05) play3('far.' + id, x, y, z, GL[id] * (sup ? 0.16 : 0.62) * fw, P.far, { d, oc: oc * 0.5, delay: dl, key: 'f' + id }); if (d < 9 && !sup) duck(0.3 * (1 - d / 9), 0.08);
    },
    gun(part, wep, x, y, z, own) {
      if (!on()) return; const id = sndOf(wep); let n = part + '.' + id, g = 0.42;
      if (part === 'shell') { n = 'shellin'; g = 0.46; } else if (part === 'pump') { n = 'pump'; g = 0.55; } else if (part === 'cycle') { n = 'cycle'; g = 0.50; } else if (part === 'magin') g = 0.50; else if (part === 'bolt') g = 0.52; else if (part === 'draw') g = 0.34; else if (part === 'ads') g = 0.15; else if (part === 'empty') g = 0.40;
      if (own) play2(n, g, { prio: 1.6, send: 0.05 + 0.08 * L.indoor, pan: part === 'magout' || part === 'magin' ? -0.12 : 0.08 }); else if (part !== 'ads') play3(n, x, y, z, g * 0.85, P.hand);
    },
    shell(x, y, z, surf, wep) { if (!on() || !allow('case', 0.09, 2)) return; const w = sndOf(wep), s = w === 'shotgun' ? 'shell.shot' : surf === 'metal' ? 'shell.metal' : surf === 'sand' || surf === 'leaf' || surf === 'wood' || surf === 'plaster' ? 'shell.soft' : 'shell.hard'; play3(s, x, y, z, 0.15, P.case, { jit: 0.09, rate: w === 'sniper' ? 0.76 : w === 'pistol' || w === 'smg' ? 1.16 : 1 }); },
    step(surf, x, y, z, own, kind) {
      if (!on()) return; surf = surfOf(surf); kind = kind || 'walk'; const k = SG[surf]; let n = 'step.' + surf, g = 0.24, gear = 0, lp = 22000, rate = 1, p = P.step;
      if (kind === 'run') { g = 0.36; gear = 0.17; rate = 0.965; } else if (kind === 'crouch') { g = 0.10; lp = 3000; rate = 0.93; p = P.soft; } else if (kind === 'land') { n = 'land.' + surf; g = 0.46; gear = 0.14; } else if (kind === 'jump') { n = 'jump'; g = 0.26; } else if (kind === 'slide') { n = surf === 'sand' || surf === 'leaf' ? 'slide.soft' : 'slide.hard'; g = 0.42; } else if (kind === 'mantle') { n = 'mantle'; g = 0.42; } else gear = 0.075; g *= k * rand(0.86, 1.06);
      if (own) { foot = -foot; const s = kind === 'walk' || kind === 'run' || kind === 'crouch', q = { pan: s ? foot * 0.13 : 0, jit: 0.05, rate, prio: 1, send: 0.05 + 0.14 * L.indoor }; play2(n, kind === 'crouch' ? g * 0.8 : g, q); if (gear) play2('gear', gear * rand(0.5, 1), { pan: -foot * 0.1, jit: 0.09, prio: 0.3 }); }
      else { const d = dist(x, y, z); if (d > p.max) return; const oc = occl(x, y + 0.6, z); play3(n, x, y + 0.1, z, g * 1.65, p, { d, oc, lp, rate, jit: 0.05 }); if (gear && d < 9) play3('gear', x, y + 1, z, gear * 1.3, P.soft, { d, oc, jit: 0.08 }); }
    },
    impact(surf, x, y, z) { if (!on() || !allow('imp', 0.035, 4)) return; surf = surfOf(surf); const d = dist(x, y, z), dl = rand(0, 0.012) + (d > 14 ? d * 0.0012 : 0); play3('imp.' + surf, x, y, z, 0.46, P.imp, { d, delay: dl, jit: 0.08 }); if ((surf === 'metal' || surf === 'concrete' || surf === 'tile') && d < 30 && Math.random() < (surf === 'metal' ? 0.16 : 0.07)) play3('rico', x, y, z, 0.17, P.imp, { d, delay: dl + 0.006, jit: 0.12 }); },
    flesh(x, y, z) { if (on() && allow('flesh', 0.04, 3)) play3('flesh', x, y, z, 0.42, P.imp, { delay: rand(0, 0.006), jit: 0.07 }); },
    whiz(x, y, z) { if (on() && allow('whiz', 0.05, 2)) play3('whiz', x, y, z, 0.42, P.whiz, { jit: 0.08 }); },
    hit(kind) { if (!on() || !allow('hit' + kind, 0.028, 1)) return; if (kind === 'kill') play2('hit.kill', 0.38, { top: 1, jit: 0.012, prio: 5 }); else if (kind === 'head') play2('hit.head', 0.50, { top: 1, jit: 0.02, prio: 4 }); else play2('hit.body', 0.46, { top: 1, jit: 0.03, prio: 3 }); },
    explosion(x, y, z, scale) {
      if (!on()) return; if (scale > 0 && scale <= 0.2) { play3('smokepop', x, y + 0.2, z, 0.75, P.nade); return; } const s = clamp(scale || 1, 0.3, 4), d = dist(x, y, z), g = Math.pow(s, 0.4), rt = Math.pow(s, -0.16), dl = d > 16 ? Math.min(0.32, (d - 16) * 0.0025) : 0, nw = Math.sqrt(1 - smooth(45, 130, d)), oc = occl(x, y + 0.5, z);
      play3('boom', x, y + 0.5, z, 1.55 * g * nw, P.boom, { d, oc: oc * 0.6, delay: dl, rate: rt, jit: 0.05 }); play2('boomw', 1.3 * g * Math.pow(11 / Math.max(11, d), 0.95), { delay: dl + 0.004, rate: rt, jit: 0.04, prio: 4, pan: clamp(((x - L.x) * L.rx + (z - L.z) * L.rz) / Math.max(12, d), -0.6, 0.6) }); if (d > 35) play3('boomf', x, y, z, 0.5 * g * Math.sqrt(smooth(35, 90, d)), P.boomf, { d, oc: 0, delay: dl, rate: rt }); duck(0.75 * sat(1.3 - d / 70), 0.35);
      const nr = sat(1 - d / (8 + 3 * s)) * (oc ? 0.5 : 1); if (nr > 0.15) { deafen(0.55 * nr, 1.6); const b = pick('tinnitus'); if (b) { const v = play2('tinnitus', 0.10 * nr, { top: 1, jit: 0, prio: 2 }); if (v) v.g.gain.setTargetAtTime(0, ctx.currentTime + 0.5, 0.6); } }
    },
    nade(kind, x, y, z) { if (!on()) return; const own = x === undefined || dist(x, y, z) < 1.6; if (kind === 'bounce') { if (allow('nb', 0.05, 2)) play3('nbounce', x, y, z, 0.42, P.nade, { jit: 0.06 }); } else if (kind === 'smoke') { play3('smokepop', x, y, z, 0.6, P.nade); } else if (own) play2(kind === 'pin' ? 'pin' : 'throw', kind === 'pin' ? 0.36 : 0.32, { prio: 1.5, pan: -0.12 }); else play3(kind === 'pin' ? 'pin' : 'throw', x, y, z, 0.32, P.hand); },
    flashbang(x, y, z, strength) { if (!on()) return; const k = sat(strength || 0), d = dist(x, y, z); play3('bang', x, y, z, 0.95, P.boom, { d, delay: d > 16 ? Math.min(0.25, (d - 16) * 0.0025) : 0 }); duck(0.6 * sat(1.2 - d / 60), 0.25); if (k > 0.05) { deafen(k, 1.4 + 3.4 * k); const v = play2('tinnitus', 0.30 * k, { top: 1, jit: 0, prio: 6 }); if (v) v.g.gain.setTargetAtTime(0, ctx.currentTime + 1.2 + 2.2 * k, 0.8); } },
    glass(x, y, z) { if (on() && allow('glass', 0.06, 2)) play3('glass', x, y, z, 0.72, P.glass, { jit: 0.06 }); },
    melee(kind, x, y, z) { if (!on()) return; const n = kind === 'hit' ? 'melee' : 'swing', g = kind === 'hit' ? 0.62 : 0.36; if (x !== undefined && dist(x, y, z) > 1.8) play3(n, x, y, z, g, P.hand); else play2(n, g, { prio: 2, send: 0.05 }); },
    hurt(amount) { if (!on() || !allow('hurt', 0.06, 1)) return; const k = sat((amount || 20) / 70); play2('hurt', 0.28 + 0.34 * k, { prio: 5, jit: 0.07 }); duck(0.25 + 0.25 * k, 0.1); },
    low(k) { S.low = sat(k || 0); },
    ui(kind) { if (!on() || !allow('ui' + kind, 0.03, 1)) return; if (kind === 'start') { play2('ui.click', 0.5, { top: 1, jit: 0 }); play2('cue.spawn', 0.42, { top: 1, jit: 0, prio: 3 }); } else play2('ui.' + kind, kind === 'hover' ? 0.16 : kind === 'deny' ? 0.34 : 0.42, { top: 1, jit: 0.02 }); },
    cue(kind) { if (!on() || !allow('cue' + kind, 0.09, 1)) return; const g = { spawn: 0.26, death: 0.46, medal: 0.27, headshot: 0.32, levelup: 0.40, streak: 0.30, uav: 0.25, airstrike: 0.32, drone: 0.29, capture: 0.30, lost: 0.29, wave: 0.44, waveclear: 0.36, countdown: 0.30, pickup: 0.36, objective: 0.25 }[kind]; if (g) play2('cue.' + kind, g, { top: 1, jit: 0, prio: 3, delay: kind === 'medal' ? 0.16 : kind === 'streak' ? 0.34 : kind === 'headshot' ? 0.045 : 0 }); if (kind === 'death') { hush(); duck(0.5, 0.8); } },
    music(id) { if (id === null || id === undefined) id = 'off'; if (id !== 'off' && !LV[id]) return; if (id === MU.want && (id === 'win' || id === 'lose') && !MU.tr[id]) MU.cur = 'off'; MU.want = id; if (id === 'menu' || id === 'off') hush(); if (on()) musicTick(ctx.currentTime); },
    loop(name, x, y, z) { if (!LP[name] || dead) return DUD; if (loops.length > 14) { const o = loops[0]; o.stop(); } const l = new Loop(name, x, y, z); loops.push(l); return l; },
    say(text) { if (!on() || offline || !text) return; text = String(text); if (VO.q.length && VO.q[VO.q.length - 1].text === text) return; VO.q.push({ text, t: performance.now() }); while (VO.q.length > 2) VO.q.shift(); sayNext(); },
    // extras
    pause(p) { S.paused = !!p; if (p) hush(); }, ambient(o) { amb.on = o !== false; amb.t = 0; }, hush() { hush(); },
    stopAll() { if (!on()) return; const t = ctx.currentTime; for (const q of [N.near, N.far, N.flat]) for (const v of q) choke(v, t, 0.05); while (loops.length) loops[0].stop(); S.flash = 0; S.low = 0; S.duck = 0; hush(); },
    stats() { let u = 0; if (on()) for (const q of [N.near, N.far, N.flat, N.top]) for (const v of q) if (v.end > ctx.currentTime) u++; return { voices: u, played: A.played, stolen: A.stolen, buffers: loaded, total, loops: loops.length, music: MU.cur, state: ctx ? ctx.state : 'none', duck: S.dv }; }
  };
  // Nothing in here may ever break the game: every public call is guarded.
  for (const k in api) A[k] = function (a, b, c, d, e, f) { try { const r = api[k](a, b, c, d, e, f); return k === 'loop' ? r || DUD : r; } catch (err) { if (A.debug) console.warn('audio.' + k, err); return k === 'loop' ? DUD : undefined; } };
  Object.defineProperty(A, 'ready', { get: () => !!(ctx && bank['own.rifle'] && bank['step.concrete'] && bank['ir.out']) });
  Object.defineProperty(A, 'ctx', { get: () => ctx }); A.progress = 0; A.played = 0; A.stolen = 0; A.debug = false; A._synth = Synth; A._bank = bank; A._nodes = () => N; A._tick = tick;
  if (W) setTimeout(boot, 120);
})(globalThis.BW = globalThis.BW || {});
