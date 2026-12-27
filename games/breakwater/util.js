// Shared math / random / noise helpers. Runs in the browser and in Node (light baker).
(function (BW) {
  'use strict';

  const U = BW.U = {};

  U.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  U.sat = v => (v < 0 ? 0 : v > 1 ? 1 : v);
  U.lerp = (a, b, t) => a + (b - a) * t;
  U.smooth = (a, b, v) => { const t = U.sat((v - a) / (b - a)); return t * t * (3 - 2 * t); };
  // Frame-rate independent exponential approach.
  U.damp = (a, b, k, dt) => b + (a - b) * Math.exp(-k * dt);
  U.angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
  U.dampAng = (a, b, k, dt) => a + U.angDiff(a, b) * (1 - Math.exp(-k * dt));
  U.ease = t => t * t * (3 - 2 * t);
  U.easeOut = t => 1 - (1 - t) * (1 - t);
  U.easeOutBack = t => { const c = 1.70158; const p = t - 1; return 1 + (c + 1) * p * p * p + c * p * p; };

  // Deterministic PRNG.
  U.rng = function (seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  U.rand = (a, b) => a + Math.random() * (b - a);
  U.randSign = () => (Math.random() < 0.5 ? -1 : 1);
  U.pick = arr => arr[(Math.random() * arr.length) | 0];
  U.gauss = () => { let u = 0; for (let i = 0; i < 4; i++) u += Math.random(); return (u - 2) * 0.866; };
  U.shuffle = arr => { for (let i = arr.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; const t = arr[i]; arr[i] = arr[j]; arr[j] = t; } return arr; };

  U.hash2 = (x, y, s) => {
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s | 0, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };

  // Tileable value noise on an n*n lattice sampled at u,v in [0,1).
  U.tileNoise = function (u, v, n, s) {
    const x = u * n, y = v * n;
    let x0 = Math.floor(x), y0 = Math.floor(y);
    let fx = x - x0, fy = y - y0;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    x0 = ((x0 % n) + n) % n; y0 = ((y0 % n) + n) % n;
    const x1 = (x0 + 1) % n, y1 = (y0 + 1) % n;
    const a = U.hash2(x0, y0, s), b = U.hash2(x1, y0, s), c = U.hash2(x0, y1, s), d = U.hash2(x1, y1, s);
    return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
  };
  U.tileFbm = function (u, v, n, oct, s, gain) {
    let a = 0.5, f = 0, t = 0; gain = gain || 0.5;
    for (let i = 0; i < oct; i++) { f += a * U.tileNoise(u, v, n, s + i * 17); t += a; a *= gain; n *= 2; }
    return f / t;
  };

  U.fmtTime = s => { s = Math.max(0, Math.ceil(s)); return (s / 60 | 0) + ':' + String(s % 60).padStart(2, '0'); };

  // Keyframe track: [[t, v], ...] with smooth interpolation.
  U.track = function (keys, t) {
    if (t <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) {
      if (t < keys[i][0]) {
        const a = keys[i - 1], b = keys[i];
        const k = (t - a[0]) / (b[0] - a[0]);
        return a[1] + (b[1] - a[1]) * (k * k * (3 - 2 * k));
      }
    }
    return keys[keys.length - 1][1];
  };
  // XP needed grows a little each level
  BW.U.levelInfo = xp => { let level = 1, into = Math.max(0, xp || 0), need = 900; while (into >= need && level < 60) { into -= need; level++; need = 900 + (level - 1) * 320; } return { level, into, need, frac: Math.min(1, into / need) }; };
})(globalThis.BW = globalThis.BW || {});
