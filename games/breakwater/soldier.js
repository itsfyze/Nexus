// Soldiers: skeleton, sculpted mesh with gear and levels of detail, procedural animation, hit capsules and ragdoll.
// Shared skeleton definition for the soldier (inlined into soldier.js by the build script).
// Rest pose: feet at the origin, facing -z, +x = the soldier's right, arms hanging straight down (palms facing the thighs, thumbs forward), all bone rotations identity.
(function (BW) {
  'use strict';
  const id = { PEL: 0, SPI: 1, CHE: 2, NEC: 3, HEA: 4, CLL: 5, UAL: 6, ELL: 7, LAL: 8, HAL: 9, FIL: 10, CLR: 11, UAR: 12, ELR: 13, LAR: 14, HAR: 15, FIR: 16, THL: 17, KNL: 18, SHL: 19, FOL: 20, TOL: 21, THR: 22, KNR: 23, SHR: 24, FOR: 25, TOR: 26 };
  const REST = [[0, 0.975, 0], [0, 1.09, 0.005], [0, 1.275, 0.005], [0, 1.53, 0.028], [0, 1.628, 0.012]];
  for (const s of [-1, 1]) REST.push([s * 0.025, 1.475, 0], [s * 0.198, 1.475, 0.012], [s * 0.198, 1.18, 0.012], [s * 0.198, 1.18, 0.012], [s * 0.198, 0.915, 0.012], [s * 0.198, 0.825, 0.008]);
  for (const s of [-1, 1]) REST.push([s * 0.095, 0.935, 0], [s * 0.095, 0.505, 0], [s * 0.095, 0.505, 0], [s * 0.095, 0.095, 0], [s * 0.095, 0.030, -0.125]);
  BW._Rig = {
    NB: 27, id, REST, LU: 0.295, LL: 0.265, LT: 0.43, LS: 0.41,
    // ELx / KNx are helper bones sitting on the elbow / knee joint with HALF the bend (slerp .5 between upper and lower bone); pads hang on them.
    // Hands are modelled closed around a cylinder. Rest pose: cylinder axis along z, through these points (right / left):
    gripR: [0.198 - 0.036, 0.815, 0.004], gripL: [-0.198 + 0.044, 0.812, 0.004], gripRadR: 0.020, gripRadL: 0.030
  };
})(globalThis.BW = globalThis.BW || {});

// Soldier body: everything is modelled in code. Lofts for cloth and limbs, conformal pads for sewn gear, chamfered boxes and lathes for hard parts.
// Every variant is one skinned buffer that holds three levels of detail behind each other; the draw range is picked per camera (and per shadow pass).
(function (BW) {
  'use strict';
  const U = BW.U, RG = BW._Rig, I = RG.id, PI = Math.PI, { sin, cos, abs, min, max, sqrt, pow, floor, exp, hypot, sign } = Math, { lerp, sat, smooth, clamp } = U;

  // ------------------------------------------------------------------ materials. Kinds: 0 hard, 1 camo cloth, 2 nylon, 3 nylon with webbing rows, 4 skin, 5 knit, 6 lens, 7 leather / rubber, 8 accent patch, 9 eye, 10 hair
  const mat = (k, c, r, m) => ({ k, c, r: r === undefined ? 0.85 : r, m: m || 0 }), tint = (m, f, r) => ({ k: m.k, c: m.c.map(v => v * f), r: r || m.r, m: m.m });
  const O = { x: 0, y: 0, z: 0, u: 0, v: 0, e: 1, c: null }, SK = { a: 0, b: 0, w: 0 }, R_ = new Float64Array(6);
  const h3 = (x, y, z) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1440662683); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  function noise(x, y, z) { // value noise, 0..1
    const X = floor(x), Y = floor(y), Z = floor(z); let a = x - X, b = y - Y, c = z - Z; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); c = c * c * (3 - 2 * c);
    const l = (p, q, t) => p + (q - p) * t; return l(l(l(h3(X, Y, Z), h3(X + 1, Y, Z), a), l(h3(X, Y + 1, Z), h3(X + 1, Y + 1, Z), a), b), l(l(h3(X, Y, Z + 1), h3(X + 1, Y, Z + 1), a), l(h3(X, Y + 1, Z + 1), h3(X + 1, Y + 1, Z + 1), a), b), c);
  }
  const G = (d, s) => exp(-d * d / (2 * s * s)), pw = (v, e) => sign(v) * pow(abs(v), e);

  // body shape along y: keys [y, rx, z front, z back, cx, cz, exponent], smooth (Catmull-Rom) in between
  class Loft {
    constructor(keys, cx, cz) { this.k = keys; this.cx = cx || 0; this.cz = cz || 0; }
    at(y) {
      const k = this.k, n = k.length; let i = 0; while (i < n - 2 && y > k[i + 1][0]) i++; const a = k[max(0, i - 1)], b = k[i], c = k[i + 1], d = k[min(n - 1, i + 2)], h = c[0] - b[0], t = clamp((y - b[0]) / h, 0, 1), t2 = t * t, t3 = t2 * t;
      for (let j = 1; j < 7; j++) { const B = b[j] === undefined ? (j === 6 ? 1 : 0) : b[j], C = c[j] === undefined ? (j === 6 ? 1 : 0) : c[j], A = a[j] === undefined ? (j === 6 ? 1 : 0) : a[j], D = d[j] === undefined ? (j === 6 ? 1 : 0) : d[j], m0 = c[0] - a[0] > 1e-6 ? (C - A) / (c[0] - a[0]) * h : 0, m1 = d[0] - b[0] > 1e-6 ? (D - B) / (d[0] - b[0]) * h : 0; R_[j - 1] = (2 * t3 - 3 * t2 + 1) * B + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * C + (t3 - t2) * m1; }
      return R_;
    }
    rad(y) { const r = this.at(y); return (r[0] * 2 + r[1] + r[2]) / 4; }
    // point at angle a (0 = +x, -PI/2 = front), height y, d outside the surface
    pt(a, y, d) {
      const r = this.at(y), c = cos(a), s = sin(a), rz = s < 0 ? r[1] : r[2], nx = c / max(r[0], 1e-3), nz = s / max(rz, 1e-3), l = hypot(nx, nz) || 1;
      O.x = this.cx + r[3] + pw(c, r[5]) * r[0] + nx / l * d; O.y = y; O.z = this.cz + r[4] + pw(s, r[5]) * rz + nz / l * d;
    }
    // conformal map around (a0, y0): x metres around, y metres up, d metres out
    map(a0, y0, d0) { const R = this.rad(y0); d0 = d0 || 0; return (x, y, d) => this.pt(a0 + x / (R + d0), y0 + y, d + d0); }
  }

  const parts = {};
  class Mesh {
    constructor(q) { this.q = q; this.p = []; this.n = []; this.t = []; this.c = []; this.m = []; this.k = []; this.s = []; this.w = []; this.ix = []; this.nv = 0; }
    // nu x nv vertices from f(i, j) -> O; skin = bone id or function writing SK from O
    grid(nu, nv, f, M, skin, o) {
      o = o || {}; const b0 = this.nv, P = this.p, N = this.n, base = P.length, fl = o.flip, rigid = typeof skin === 'number';
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        O.c = null; O.e = 1; f(i, j); P.push(O.x, O.y, O.z); N.push(0, 0, 0); this.t.push(O.u, O.v); const c = O.c || M.c; this.c.push(c[0], c[1], c[2]); this.m.push(M.m, O.r === undefined ? M.r : O.r); this.k.push(M.k, 1, O.e);
        if (rigid) { this.s.push(skin, 0); this.w.push(1, 0); } else { skin(O); this.s.push(SK.a, SK.b); this.w.push(1 - SK.w, SK.w); }
      }
      this.nv += nu * nv; const tri = (a, b, c) => {
        const A = base + a * 3, B = base + b * 3, C = base + c * 3, x1 = P[B] - P[A], y1 = P[B + 1] - P[A + 1], z1 = P[B + 2] - P[A + 2], x2 = P[C] - P[A], y2 = P[C + 1] - P[A + 1], z2 = P[C + 2] - P[A + 2], x = y1 * z2 - z1 * y2, y = z1 * x2 - x1 * z2, z = x1 * y2 - y1 * x2; if (x * x + y * y + z * z < 1e-18) return;
        for (const q of [A, B, C]) { N[q] += x; N[q + 1] += y; N[q + 2] += z; } this.ix.push(b0 + a, b0 + b, b0 + c);
      };
      for (let j = 0; j < nv - 1; j++) for (let i = 0; i < nu - 1; i++) { if (o.skip && o.skip(i, j)) continue; const a = j * nu + i, b = a + nu; if (fl) { tri(a, a + 1, b); tri(a + 1, b + 1, b); } else { tri(a, b, a + 1); tri(a + 1, b, b + 1); } }
      if (o.closed) for (let j = 0; j < nv; j++) { const A = base + j * nu * 3, B = A + (nu - 1) * 3; for (let k = 0; k < 3; k++) { const v = N[A + k] + N[B + k]; N[A + k] = v; N[B + k] = v; } }
      for (const j of [0, nv - 1]) if (o.pole) { let x = 0, y = 0, z = 0; const A = base + j * nu * 3; for (let i = 0; i < nu * 3; i += 3) { x += N[A + i]; y += N[A + i + 1]; z += N[A + i + 2]; } for (let i = 0; i < nu * 3; i += 3) { N[A + i] = x; N[A + i + 1] = y; N[A + i + 2] = z; } }
      for (let i = base; i < P.length; i += 3) { const l = hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
      return this;
    }
    // copies a part that other variants have built already
    share(key, fn) {
      key += this.q; let s = parts[key]; if (!s) { s = parts[key] = new Mesh(this.q); fn(s); } const o = this.nv, add = (d, v) => { for (let i = 0; i < v.length; i++) d.push(v[i]); }; for (const k of ['p', 'n', 't', 'c', 'm', 'k', 's', 'w']) add(this[k], s[k]); for (let i = 0; i < s.ix.length; i++) this.ix.push(s.ix[i] + o); this.nv += s.nv; return this;
    }
    // closed shell around a Loft. ys = rows bottom to top, o: n segments, a0 seam, fold(a, y) displacement, capT / capB dome heights, a1 sweep for open shells
    loft(L, ys, M, skin, o) {
      const q = this.q; o = o || {}; let n = q === 0 ? o.n || 20 : q === 1 ? max(8, round2((o.n || 20) * 0.55)) : max(6, round2((o.n || 20) * 0.32)); if (q) { const st = q === 1 ? 2 : 4, z = ys; ys = z.filter((y, i) => i % st === 0 || i === z.length - 1 || (o.keep && o.keep.includes(i))); }
      const rows = ys.map(y => [y, 1]), y0 = ys[0], y1 = ys[ys.length - 1], cap = q === 0 ? [0.86, 0.5, 0] : [0.6, 0]; if (o.capT !== undefined) cap.forEach(c => rows.push([y1 + o.capT * sqrt(1 - c * c), c])); if (o.capB !== undefined) cap.forEach(c => rows.unshift([y0 - o.capB * sqrt(1 - c * c), c]));
      const a0 = o.a0 || 0, sw = o.sweep || PI * 2, uR = o.uR || L.rad((y0 + y1) / 2), fo = o.fold, fk = q === 0 ? 1 : q === 1 ? 0.6 : 0, off = o.d || 0;
      return this.grid(n + 1, rows.length, (i, j) => {
        const y = rows[j][0], c = rows[j][1], a = a0 + (i === n && !o.sweep ? 0 : i / n) * sw, yy = clamp(y, y0, y1), d = (fo ? fo(a, yy) * fk : 0) + off; L.pt(a, yy, d); const r = R_; O.y = y; if (c < 1) { O.x = lerp(L.cx + r[3], O.x, c); O.z = lerp(L.cz + r[4], O.z, c); } if (o.post) o.post(a, yy); O.u = i / n * sw * uR; O.v = y; if (o.col) O.c = o.col(a, y);
      }, M, skin, { closed: !o.sweep, pole: o.capT !== undefined && o.capB !== undefined, flip: o.flip });
    }
    // sewn panel or pouch: a height field on a conformal map(x, y, d). o: r edge radius, sub extra columns, w2(yn) width factor, h2(xn) lower-edge lift, puff
    pad(map, w, h, d, M, skin, o) {
      o = o || {}; const q = this.q, r = o.r || min(0.012, w * 0.2, h * 0.2), tiny = d < 0.0085 || min(w, h) < 0.030, nodes = (s, sub) => { const e = min(0.45, r / (s / 2)), a = q === 0 && tiny === false ? [-1, -1 + e * 0.38, -1 + e * 1.25] : q < 2 ? [-1, -1 + e * 0.75] : [-1, -1 + e * 0.8], out = a.filter((v, i) => i < 2 || v < -0.05); const k = q === 0 ? sub : q === 1 ? floor(sub / 2) : floor(sub / 4), lo = out[out.length - 1]; for (let i = 1; i <= k; i++) out.push(lerp(lo, -lo, i / (k + 1))); return out.concat(a.filter((v, i) => i < 2 || v < -0.05).reverse().map(v => -v)); };
      const X = nodes(w, o.sub === undefined ? (w > 0.12 ? 3 : 1) : o.sub), Y = nodes(h, o.subY === undefined ? (h > 0.12 ? 3 : 1) : o.subY), prof = (v, s) => { const e = min(0.45, r / (s / 2)), t = (1 - abs(v)) / e; return t >= 1 ? 1 : t <= 0 ? 0 : sqrt(max(0, 1 - (1 - t) * (1 - t))); };
      map(0, 0, 0); const cx = O.x, cy = O.y, cz = O.z; map(0, 0, 0.01); const dx = O.x - cx, dy = O.y - cy, dz = O.z - cz; map(0.01, 0, 0); const ax = O.x - cx, ay = O.y - cy, az = O.z - cz; map(0, 0.01, 0); const bx = O.x - cx, by = O.y - cy, bz = O.z - cz, det = dx * (ay * bz - az * by) + dy * (az * bx - ax * bz) + dz * (ax * by - ay * bx);
      const u0 = o.u || 0, v0 = o.v || 0; return this.grid(X.length, Y.length, (i, j) => {
        let x = X[i] * w / 2, y = Y[j] * h / 2; if (o.w2) x *= o.w2(Y[j]); if (o.h2) y += o.h2(X[i], Y[j]); const pr = prof(X[i], w) * prof(Y[j], h), z = d * pr * (1 + (o.puff || 0) * (1 - X[i] * X[i]) * (1 - Y[j] * Y[j])) - (pr < 0.01 ? o.sink || 0.002 : 0) + (o.dz ? o.dz(X[i], Y[j]) : 0); map(x, y, z); O.u = x + u0; O.v = y + v0; O.e = min((1 - abs(X[i])) * w / 2, (1 - abs(Y[j])) * h / 2); if (o.col) O.c = o.col(X[i], Y[j]);
      }, M, skin, { flip: det > 0 });
    }
    // box with bevelled edges; face normals run over the bevels so the edges catch the light. t = Matrix4, o.tx / tz: top scale
    box(t, w, h, d, b, M, skin, o) {
      o = o || {}; const e = t.elements, b0 = this.nv, P = [w / 2, h / 2, d / 2], id = []; if (this.q === 2 || this.q === 1 && max(w, h, d) < 0.05 || max(w, h, d) < 0.020 || min(w, h, d) < 0.0055) b = 0;
      const put = (x, y, z, nx, ny, nz, u, v) => { if (o.tx !== undefined && y > 0) x *= o.tx; if (o.tz !== undefined && y > 0) z = z * o.tz + (o.sz || 0); this.p.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]); this.n.push(e[0] * nx + e[4] * ny + e[8] * nz, e[1] * nx + e[5] * ny + e[9] * nz, e[2] * nx + e[6] * ny + e[10] * nz); this.t.push(u, v); this.c.push(M.c[0], M.c[1], M.c[2]); this.m.push(M.m, M.r); this.k.push(M.k, 1, 1); if (typeof skin === 'number') { this.s.push(skin, 0); this.w.push(1, 0); } else { O.x = e[12]; O.y = e[13]; O.z = e[14]; skin(O); this.s.push(SK.a, SK.b); this.w.push(1 - SK.w, SK.w); } return this.nv++; };
      // vertex id[corner][axis]: corner bits x, y, z
      for (let c = 0; c < 8; c++) { const s = [c & 1 ? 1 : -1, c & 2 ? 1 : -1, c & 4 ? 1 : -1]; id.push([0, 1, 2].map(ax => { const v = [0, 1, 2].map(k => s[k] * (P[k] - (k === ax ? 0 : b))), n = [0, 0, 0]; n[ax] = s[ax]; return put(v[0], v[1], v[2], n[0], n[1], n[2], ax === 0 ? v[2] : v[0], ax === 1 ? v[2] : v[1]); })); }
      const T = (a, b_, c, fl) => { if (fl) this.ix.push(a, c, b_); else this.ix.push(a, b_, c); };
      for (let ax = 0; ax < 3; ax++) { const u = (ax + 1) % 3, v = (ax + 2) % 3; for (const s of [0, 1]) { const c = [[0, 0], [1, 0], [1, 1], [0, 1]].map(g => id[(s << ax) | (g[0] << u) | (g[1] << v)][ax]); T(c[0], c[1], c[2], !s); T(c[0], c[2], c[3], !s); }
        if (b > 0) for (const s of [0, 1]) for (const r of [0, 1]) { const A = (s << u) | (r << v), B = A | (1 << ax), fl = (s ^ r) === 0; T(id[A][u], id[B][u], id[B][v], fl); T(id[A][u], id[B][v], id[A][v], fl); } }
      if (b > 0) for (let c = 0; c < 8; c++) T(id[c][0], id[c][1], id[c][2], ((c & 1) + (c >> 1 & 1) + (c >> 2 & 1)) % 2 === 0); return this;
    }
    // swept tube through points [x, y, z, rx, ry]. o.nrm(t) reference normal for flat straps (ry along it), o.e squareness
    tube(pts, seg, M, skin, o) {
      o = o || {}; const q = this.q; seg = q === 0 ? seg : q === 1 ? max(4, round2(seg * 0.6)) : 4; const sub = q === 0 ? o.sub || 3 : q === 1 ? 2 : 1, n = (pts.length - 1) * sub, C = [], T_ = []; const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
      for (let i = 0; i <= n; i++) { const k = min(pts.length - 2, floor(i / sub)), t = i / sub - k, a = pts[max(0, k - 1)], b = pts[k], c = pts[k + 1], d = pts[min(pts.length - 1, k + 2)]; C.push([0, 1, 2, 3, 4].map(j => { const g = p => p[j] === undefined ? (j === 4 ? p[3] : 0) : p[j]; return j < 3 ? cr(g(a), g(b), g(c), g(d), t) : lerp(g(b), g(c), t); })); }
      let up = o.up ? o.up.slice() : [0.13, 0.95, 0.27]; const F = []; let L_ = 0; for (let i = 0; i <= n; i++) { const a = C[max(0, i - 1)], b = C[min(n, i + 1)]; let t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; const l = hypot(...t) || 1; t = t.map(v => v / l); if (o.nrm) up = o.nrm(C[i], i / n); const d = up[0] * t[0] + up[1] * t[1] + up[2] * t[2]; let u = [up[0] - d * t[0], up[1] - d * t[1], up[2] - d * t[2]]; const lu = hypot(...u) || 1; u = u.map(v => v / lu); up = u; const s = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]]; if (i) L_ += hypot(C[i][0] - C[i - 1][0], C[i][1] - C[i - 1][1], C[i][2] - C[i - 1][2]); F.push([u, s, t, L_]); }
      const e = o.e || 1, cap = o.cap === undefined ? 0.6 : o.cap, rows = []; for (let i = 0; i <= n; i++) rows.push([i, 1, 0]); if (cap >= 0) { rows.unshift([0, 0, -cap], [0, 0.75, -cap * 0.66]); rows.push([n, 0.75, cap * 0.66], [n, 0, cap]); }
      return this.grid(seg + 1, rows.length, (i, j) => { const [k, s, x] = rows[j], c = C[k], f = F[k], a = (i % seg) / seg * PI * 2 + (o.rot || 0), ca = pw(cos(a), e) * c[3] * s, sa = pw(sin(a), e) * c[4] * s, z = x * min(c[3], c[4]); O.x = c[0] + f[1][0] * ca + f[0][0] * sa + f[2][0] * z; O.y = c[1] + f[1][1] * ca + f[0][1] * sa + f[2][1] * z; O.z = c[2] + f[1][2] * ca + f[0][2] * sa + f[2][2] * z; O.u = i / seg * (c[3] + c[4]) * PI; O.v = f[3]; if (o.nrm) O.u = cos(a) * c[3]; }, M, skin, { closed: true, pole: cap >= 0 });
    }
    ribbon(pts, w, t, M, skin, nrm, sub) {
      sub = this.q === 0 ? sub || 3 : this.q === 1 ? 2 : 1; const n = (pts.length - 1) * sub, C = [], cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t); for (let i = 0; i <= n; i++) { const k = min(pts.length - 2, floor(i / sub)), u = i / sub - k, a = pts[max(0, k - 1)], b = pts[k], c = pts[k + 1], d = pts[min(pts.length - 1, k + 2)]; C.push([0, 1, 2].map(j => cr(a[j], b[j], c[j], d[j], u))); }
      let L_ = 0; const F = C.map((c, i) => { const a = C[max(0, i - 1)], b = C[min(n, i + 1)], t_ = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = hypot(...t_) || 1; t_.forEach((v, k) => { t_[k] = v / l; }); const N = nrm(c), e = N[0] * t_[0] + N[1] * t_[1] + N[2] * t_[2], u = N.map((v, k) => v - e * t_[k]), lu = hypot(...u) || 1; u.forEach((v, k) => { u[k] = v / lu; }); if (i) L_ += hypot(c[0] - C[i - 1][0], c[1] - C[i - 1][1], c[2] - C[i - 1][2]); return [u, [t_[1] * u[2] - t_[2] * u[1], t_[2] * u[0] - t_[0] * u[2], t_[0] * u[1] - t_[1] * u[0]], L_]; });
      const S = [[-0.5, -0.3], [-0.42, 1], [0.42, 1], [0.5, -0.3]]; return this.grid(4, n + 1, (i, j) => { const c = C[j], f = F[j], x = S[i][0] * w, y = S[i][1] * t; O.x = c[0] + f[1][0] * x + f[0][0] * y; O.y = c[1] + f[1][1] * x + f[0][1] * y; O.z = c[2] + f[1][2] * x + f[0][2] * y; O.u = x; O.v = f[2]; O.e = (0.5 - abs(S[i][0])) * w; }, M, skin, { flip: true });
    }
    // turned part: profile [[radius, height]...] around the local y axis of t; sx, sz squash
    lathe(t, prof, seg, M, skin, o) {
      o = o || {}; seg = this.q === 0 ? seg : this.q === 1 ? max(6, round2(seg * 0.6)) : 5; const e = t.elements, sx = o.sx || 1, sz = o.sz || 1;
      return this.grid(seg + 1, prof.length, (i, j) => { const a = (i % seg) / seg * PI * 2, x = cos(a) * prof[j][0] * sx, y = prof[j][1], z = sin(a) * prof[j][0] * sz; O.x = e[0] * x + e[4] * y + e[8] * z + e[12]; O.y = e[1] * x + e[5] * y + e[9] * z + e[13]; O.z = e[2] * x + e[6] * y + e[10] * z + e[14]; O.u = a * 0.03; O.v = y; if (o.col) O.c = o.col(j); }, M, skin, { closed: true });
    }
  }
  const round2 = v => Math.round(v / 2) * 2;
  const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), _e = new THREE.Euler(), T = (x, y, z, rx, ry, rz) => new THREE.Matrix4().compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx || 0, ry || 0, rz || 0, 'YXZ')), _s);
  // matrix whose +y runs from a to b
  const along = (a, b) => { const y = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(), z = new THREE.Vector3(abs(y.z) > 0.9 ? 1 : 0, 0, abs(y.z) > 0.9 ? 0 : 1), x = new THREE.Vector3().crossVectors(y, z).normalize(); z.crossVectors(x, y); return new THREE.Matrix4().makeBasis(x, y, z).setPosition(a[0], a[1], a[2]); };
  const rows = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);

  // ------------------------------------------------------------------ ambient occlusion: splat the surface into a voxel grid, blur it, read it just outside each vertex
  const CELL = 0.02, GX = 74, GY = 104, GZ = 50, OX = -0.74, OY = -0.03, OZ = -0.5; let vox = null, tmp = null, vb = null;
  const shiftX = b => (b >= I.UAL && b <= I.FIL ? -0.26 : b >= I.UAR && b <= I.FIR ? 0.26 : b >= I.THL && b <= I.TOL ? -0.05 : b >= I.THR ? 0.05 : 0); // arms and legs are spread while baking
  function blur(a, b, r) { // separable box blur of radius r, a -> a
    const N = 2 * r + 1, run = (src, dst, n, st, A, sa, B, sb) => { for (let u = 0; u < A; u++) for (let v = 0; v < B; v++) { const o = u * sa + v * sb; let s = 0; for (let i = 0; i <= r; i++) s += src[o + i * st]; for (let i = 0; i < n; i++) { dst[o + i * st] = s / N; if (i + r + 1 < n) s += src[o + (i + r + 1) * st]; if (i - r >= 0) s -= src[o + (i - r) * st]; } } };
    run(a, b, GX, 1, GY, GX, GZ, GX * GY); run(b, a, GY, GX, GX, 1, GZ, GX * GY); run(a, b, GZ, GX * GY, GX, 1, GY, GX); a.set(b);
  }
  const read = (g, x, y, z) => { x = (x - OX) / CELL - 0.5; y = (y - OY) / CELL - 0.5; z = (z - OZ) / CELL - 0.5; const i = clamp(floor(x), 0, GX - 2), j = clamp(floor(y), 0, GY - 2), k = clamp(floor(z), 0, GZ - 2), a = clamp(x - i, 0, 1), b = clamp(y - j, 0, 1), c = clamp(z - k, 0, 1), o = i + GX * (j + GY * k), W = GX, D = GX * GY; return ((g[o] * (1 - a) + g[o + 1] * a) * (1 - b) + (g[o + W] * (1 - a) + g[o + W + 1] * a) * b) * (1 - c) + ((g[o + D] * (1 - a) + g[o + D + 1] * a) * (1 - b) + (g[o + D + W] * (1 - a) + g[o + D + W + 1] * a) * b) * c; };
  function bakeAO(lods) {
    const n = GX * GY * GZ; vox = vox || new Float32Array(n); tmp = tmp || new Float32Array(n); vb = vb || new Float32Array(n); vox.fill(0); const m = lods[0], P = m.p, X = m.ix;
    for (let i = 0; i < X.length; i += 3) {
      const a = X[i] * 3, b = X[i + 1] * 3, c = X[i + 2] * 3, sx = shiftX(m.s[X[i] * 2]), x1 = P[b] - P[a], y1 = P[b + 1] - P[a + 1], z1 = P[b + 2] - P[a + 2], x2 = P[c] - P[a], y2 = P[c + 1] - P[a + 1], z2 = P[c + 2] - P[a + 2], ar = 0.5 * hypot(y1 * z2 - z1 * y2, z1 * x2 - x1 * z2, x1 * y2 - y1 * x2), k = min(6, 1 + floor(sqrt(ar) / 0.014)), tot = k * (k + 1) / 2, w = ar / tot / (CELL * CELL);
      for (let u = 0; u < k; u++) for (let v = 0; v < k - u; v++) { const s = (u + 0.33) / k, t = (v + 0.33) / k, gx = floor((P[a] + x1 * s + x2 * t + sx - OX) / CELL), gy = floor((P[a + 1] + y1 * s + y2 * t - OY) / CELL), gz = floor((P[a + 2] + z1 * s + z2 * t - OZ) / CELL); if (gx >= 0 && gy >= 0 && gz >= 0 && gx < GX && gy < GY && gz < GZ) { const o = gx + GX * (gy + GY * gz); vox[o] = min(1.4, vox[o] + w); } }
    }
    blur(vox, tmp, 1); vb.set(vox); blur(vb, tmp, 2);
    for (const l of lods) for (let i = 0; i < l.nv; i++) { const sx = shiftX(l.s[i * 2]), x = l.p[i * 3] + sx, y = l.p[i * 3 + 1], z = l.p[i * 3 + 2], a = l.n[i * 3], b = l.n[i * 3 + 1], c = l.n[i * 3 + 2], d1 = read(vox, x + a * 0.034, y + b * 0.034, z + c * 0.034), d2 = read(vb, x + a * 0.085, y + b * 0.085, z + c * 0.085); l.k[i * 3 + 1] = clamp(1.10 - max(0, d1 - 0.10) * 1.9 - max(0, d2 - 0.03) * 1.5, 0.14, 1); }
  }

  // ------------------------------------------------------------------ one buffer with all levels of detail
  function finish(lods) {
    bakeAO(lods); let nv = 0, ni = 0; for (const l of lods) { nv += l.nv; ni += l.ix.length; }
    const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), C = new Float32Array(nv * 3), K = new Float32Array(nv * 3), UV = new Float32Array(nv * 2), M = new Float32Array(nv * 2), S = new Uint8Array(nv * 4), W = new Float32Array(nv * 4), X = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni), lod = []; let v = 0, x = 0;
    for (const l of lods) { P.set(l.p, v * 3); N.set(l.n, v * 3); C.set(l.c, v * 3); K.set(l.k, v * 3); UV.set(l.t, v * 2); M.set(l.m, v * 2); for (let i = 0; i < l.nv; i++) { const o = (v + i) * 4; S[o] = l.s[i * 2]; S[o + 1] = l.s[i * 2 + 1]; W[o] = l.w[i * 2]; W[o + 1] = l.w[i * 2 + 1]; } lod.push({ start: x, count: l.ix.length }); for (let i = 0; i < l.ix.length; i++) X[x + i] = l.ix[i] + v; v += l.nv; x += l.ix.length; }
    const g = new THREE.BufferGeometry(), A = (n, a, s) => g.setAttribute(n, new THREE.BufferAttribute(a, s)); A('position', P, 3); A('normal', N, 3); A('uv', UV, 2); A('color', C, 3); A('aMR', M, 2); A('aK', K, 3); A('skinIndex', S, 4); A('skinWeight', W, 4); g.setIndex(new THREE.BufferAttribute(X, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.45); g.userData.lod = lod; g.setDrawRange(lod[0].start, lod[0].count); return g;
  }
  // level of detail by size on screen; shadows never need the finest one
  const LOD = { bias: 1, force: -1 }, setL = (g, k) => { const l = g.userData.lod[LOD.force >= 0 ? LOD.force : k]; g.setDrawRange(l.start, l.count); }, _c = new THREE.Vector3();
  const sizeOf = (o, cam) => { _c.copy(o.boundingSphere.center).applyMatrix4(o.matrixWorld); const e = cam.matrixWorld.elements; return 1 / (max(0.3, hypot(_c.x - e[12], _c.y - e[13], _c.z - e[14])) * (cam.projectionMatrix.elements[5] ? 1 / cam.projectionMatrix.elements[5] : 1)); }; // 1 / (distance * tan(fov / 2))
  RG.attach = m => {
    m.onBeforeRender = function (r, s, cam, g) { const k = sizeOf(this, cam) * LOD.bias; setL(g, k > 0.150 ? 0 : k > 0.050 ? 1 : 2); };
    m.onBeforeShadow = function (r, o, cam, sc, g) { const k = sizeOf(this, cam); setL(g, k > 0.10 ? 1 : 2); };
  };
  RG.LOD = LOD;
  Object.assign(RG, { _: { mat, tint, O, SK, noise, G, pw, Loft, Mesh, T, along, rows, finish, round2 } });

  // ------------------------------------------------------------------ shading
  // tileable cloth creases: rg = slope, b = cavity. One tile is 0.5 m wide.
  let wrT = null; function wrinkles() {
    if (wrT) return wrT; const S = 256, H = new Float32Array(S * S), N = (u, v, f, s) => U.tileNoise(u - floor(u), v - floor(v), f, s);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const u = x / S, v = y / S, a = N(u, v, 3, 5), b = N(u, v, 3, 9), r1 = 1 - abs(2 * N(u + a * 0.22, v + b * 0.22, 5, 11) - 1), r2 = 1 - abs(2 * N(u + b * 0.12, v + a * 0.12, 11, 17) - 1); H[y * S + x] = r1 * r1 * 0.0105 + r2 * r2 * 0.0038 + N(u, v, 27, 31) * 0.0011; }
    const D = new Uint8Array(S * S * 4), px = 0.5 / S; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const o = y * S + x, xp = y * S + (x + 1) % S, xm = y * S + (x + S - 1) % S, yp = ((y + 1) % S) * S + x, ym = ((y + S - 1) % S) * S + x, gx = (H[xp] - H[xm]) / (2 * px), gy = (H[yp] - H[ym]) / (2 * px); D[o * 4] = clamp(gx * 0.8 * 127 + 128, 0, 255); D[o * 4 + 1] = clamp(gy * 0.8 * 127 + 128, 0, 255); D[o * 4 + 2] = clamp(H[o] / 0.0145 * 255, 0, 255); D[o * 4 + 3] = 255; }
    const t = wrT = new THREE.DataTexture(D, S, S); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
  }
  const v3 = a => `vec3(${a.map(v => v.toFixed(5)).join(',')})`;
  RG.shade = function (camo, team) {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 }); m.userData.uIrr = { value: new THREE.Color(1, 1, 1) }; m.userData.uHit = { value: 0 }; m.userData.uCamo = { value: camo.map(c => new THREE.Color(...c)) };
    m.onBeforeCompile = s => {
      s.uniforms.uIrr = m.userData.uIrr; s.uniforms.uHit = m.userData.uHit; s.uniforms.uCamo = m.userData.uCamo; s.uniforms.uNoise = BW.GU.uNoise; s.uniforms.uWr = { value: wrinkles() }; s.uniforms.uTeam = { value: team };
      s.vertexShader = 'attribute vec2 aMR; attribute vec3 aK; varying vec2 vMR; varying vec3 vK; varying vec2 vS; varying float vH;\n' + (/attribute vec2 uv;/.test(s.vertexShader) ? '' : '') + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvMR = aMR; vK = aK; vS = uv; vH = position.y;');
      let f = 'uniform vec3 uIrr; uniform sampler2D uNoise, uWr; uniform float uHit, uTeam; uniform vec3 uCamo[5]; varying vec2 vMR; varying vec3 vK; varying vec2 vS; varying float vH;\n' + s.fragmentShader;
      f = f.replace('#include <color_fragment>', `
        float kd = vK.x, ao = vK.y, lens = 0.0, fuzz = 0.0, rough = vMR.y, emi = 0.0; vec2 grd = vec2(0.0); vec3 alb = vColor.rgb;
        float px = max(length(dFdx(vS)), length(dFdy(vS)));
        vec4 n1 = texture2D(uNoise, vS * 1.55 + 0.13), n2 = texture2D(uNoise, vS * vec2(3.1, 4.4) + 0.41), n3 = texture2D(uNoise, vS * 17.0), wr = texture2D(uWr, vS * vec2(1.9, 2.3) + 0.2);
        #define FADE(s) (1.0 - smoothstep(0.16, 0.42, px / (s)))
        if (kd < 0.5) { // painted metal, plastic
          float w = smoothstep(0.64, 0.80, n1.g * 0.35 + n3.g * 0.45 + n2.b * 0.25); alb *= 0.82 + 0.30 * n1.r + 0.10 * n3.b; alb = mix(alb, alb * 1.9 + 0.015, w * 0.5); rough = clamp(rough + (n3.g - 0.5) * 0.22 - w * 0.08, 0.08, 1.0); grd = (n3.rg - 0.5) * 0.10;
        } else if (kd < 1.5) { // camouflage cloth
          vec2 q = vS * vec2(1.0, 1.55); vec4 c1 = texture2D(uNoise, q * 1.30 + 0.13), c2 = texture2D(uNoise, q * 2.35 + 0.57);
          vec3 c = mix(uCamo[0], uCamo[1], smoothstep(0.38, 0.62, c1.a * 0.75 + c1.g * 0.25)); c = mix(c, uCamo[2], smoothstep(0.560, 0.585, c1.g * 0.62 + c2.r * 0.38)); c = mix(c, uCamo[3], smoothstep(0.635, 0.655, c2.g * 0.62 + c1.r * 0.38)); c = mix(c, uCamo[4], smoothstep(0.655, 0.670, c2.b * 0.42 + c2.g * 0.30 + (1.0 - c1.r) * 0.28));
          alb *= c * (0.80 + 0.24 * n1.r + 0.18 * n3.g) * mix(0.82, 1.10, wr.b); vec2 t = vS * 3900.0; grd = (wr.rg - 0.502) * 2.5 * 0.68 + vec2(cos(t.x), cos(t.y)) * 0.13 * FADE(0.0016);
          vec2 rs = abs(fract(vS / 0.0062) - 0.5); alb *= 1.0 - 0.10 * smoothstep(0.42, 0.48, max(rs.x, rs.y)) * FADE(0.0040); fuzz = 1.0;
        } else if (kd < 3.5) { // nylon, optionally with rows of webbing
          alb *= (0.80 + 0.26 * n1.r + 0.14 * n3.g) * mix(0.90, 1.05, wr.b); vec2 t = vS * 2900.0; float wv = sin(t.x) * sin(t.y); alb *= 1.0 + 0.16 * wv * FADE(0.0022); grd = (wr.rg - 0.502) * 2.5 * 0.22 + vec2(cos(t.x) * sin(t.y), sin(t.x) * cos(t.y)) * 0.24 * FADE(0.0022);
          if (kd > 2.5) { float r = fract(vS.y / 0.0400), st = smoothstep(0.10, 0.15, r) - smoothstep(0.60, 0.65, r), k = FADE(0.0400), sx = fract(vS.x / 0.0360) - 0.5, tk = smoothstep(0.09, 0.05, abs(sx)); alb *= mix(1.0, mix(0.60, 1.16, st) * (1.0 - 0.35 * tk * st), k); grd.y += ((smoothstep(0.07, 0.11, r) - smoothstep(0.13, 0.18, r)) - (smoothstep(0.57, 0.61, r) - smoothstep(0.63, 0.68, r))) * 1.1 * k; grd.x -= sx * st * 0.9 * k; }
          float e = vK.z, se = FADE(0.0090); if (e < 0.02) { alb *= 1.0 + (0.22 * smoothstep(0.0075, 0.0060, e) - 0.42 * smoothstep(0.0014, 0.0004, abs(e - 0.0080)) - 0.40 * smoothstep(0.0009, 0.0004, abs(e - 0.0042)) * step(0.45, fract((vS.x + vS.y) / 0.0048))) * se; } fuzz = 0.55;
        } else if (kd < 4.5) { // skin
          alb *= 0.90 + 0.14 * n1.g + 0.10 * n3.b; alb.r *= 1.0 + 0.10 * (n2.g - 0.4); rough = clamp(rough + (n3.g - 0.5) * 0.16, 0.3, 0.8); grd = (n3.gb - 0.5) * 0.16 * FADE(0.02);
        } else if (kd < 5.5) { // knit
          alb *= (0.78 + 0.30 * n1.r + 0.16 * n3.g) * mix(0.72, 1.10, wr.b); float k = FADE(0.0034), a = vS.x / 0.0034; grd = (wr.rg - 0.502) * 2.5 * 0.75 + vec2(cos(a * 6.2832) * 0.5, 0.0) * k; alb *= 1.0 - 0.30 * k * (0.5 + 0.5 * cos(a * 6.2832)); fuzz = 1.6;
        } else if (kd < 6.5) { rough = clamp(rough + (n2.g - 0.4) * 0.05, 0.03, 1.0); lens = 1.0;
        } else if (kd < 7.5) { // leather, rubber
          alb *= 0.76 + 0.34 * n1.g + 0.22 * n3.b; grd = (n3.rg - 0.5) * 0.34 * FADE(0.02) + (wr.rg - 0.502) * 0.5; rough = clamp(rough + (n3.g - 0.5) * 0.25, 0.2, 1.0);
        } else if (kd < 8.5) { alb *= 0.92 + 0.16 * n3.g; vec2 t = vS * 3500.0; grd = vec2(cos(t.x), cos(t.y)) * 0.16 * FADE(0.0018); emi = 0.10; fuzz = 0.3;
        } else if (kd < 9.5) { // eye: lids, sclera, iris drawn from the coordinates (metres, centre 0)
          vec2 p = vS; float w = 0.0140, a = p.x / w, up = 0.0056 * (1.0 - a * a), lo = -0.0046 * (1.0 - a * a); vec3 lid = alb * mix(0.62, 1.0, smoothstep(0.0, 0.0050, p.y - up)); vec3 sk = p.y > 0.0 ? lid : alb * 0.88; float in_ = smoothstep(0.0004, -0.0004, max(p.y - up, lo - p.y)) * step(abs(a), 1.0), r = length(p - vec2(0.0, 0.0008));
          vec3 ey = vec3(0.50, 0.45, 0.42) * (0.55 + 0.45 * smoothstep(0.0055, 0.0, p.y)); ey = mix(ey, vec3(0.055, 0.045, 0.030) + 0.05 * n3.b, smoothstep(0.0060, 0.0054, r)); ey = mix(ey, vec3(0.004), smoothstep(0.0027, 0.0022, r)); alb = mix(sk, ey, in_); alb *= 1.0 - 0.8 * smoothstep(0.0013, 0.0004, abs(p.y - up)) * step(abs(a), 1.0); rough = mix(0.55, 0.08, in_);
        } else { alb *= 0.55 + 0.9 * n3.g * n3.b * 1.6 + 0.2 * n2.b; grd = vec2(sin(vS.x * 2600.0 + n3.r * 9.0), 0.0) * 0.4 * FADE(0.0024) + (n3.rg - 0.5) * 0.5; fuzz = 0.7; }
        float dirt = smoothstep(0.62, 0.02, vH) * (0.25 + 0.75 * smoothstep(0.38, 0.70, n1.g * 0.6 + n3.g * 0.2 + n2.r * 0.25)); if (kd < 3.6 || kd > 6.6) { alb = mix(alb, mix(vec3(0.235, 0.190, 0.130), alb * 1.6 + vec3(0.045, 0.040, 0.032), uTeam) * (0.7 + 0.5 * n3.g), dirt * 0.42 * step(kd, 8.0)); rough = mix(rough, 0.95, dirt * 0.6); }
        alb *= mix(vec3(0.62, 0.58, 0.56), vec3(1.0), smoothstep(0.1, 0.75, ao)); diffuseColor.rgb = alb;`);
      f = f.replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = clamp(vMR.x, 0.0, 1.0);');
      f = f.replace('#include <normal_fragment_maps>', `
        { vec3 P0 = dFdx(-vViewPosition), P1 = dFdy(-vViewPosition), c1 = cross(P1, normal), c0 = cross(normal, P0); vec2 s0 = dFdx(vS), s1 = dFdy(vS); float det = dot(P0, c1); det = abs(det) < 1e-12 ? 1e-12 : det; vec3 gu = (c1 * s0.x + c0 * s1.x) / det, gv = (c1 * s0.y + c0 * s1.y) / det; vec3 dN = gu * grd.x + gv * grd.y; float l = length(dN); normal = normalize(normal - dN * min(1.0, 1.1 / max(l, 1e-4))); }`);
      f = f.replace('#include <lights_fragment_maps>', `
        vec3 bwN = (vec4(geometryNormal, 0.0) * viewMatrix).xyz; float a2 = ao * mix(ao, 1.0, 0.35); vec3 irr = uIrr * 1.22 + vec3(0.030, 0.034, 0.042);
        vec3 dE = irr * (0.80 + 0.42 * bwN.y + 0.16 * dot(bwN, ${v3(BW.SUN.dir)})) * mix(vec3(a2), vec3(1.0), vec3(0.10, 0.05, 0.04)); irradiance += dE; reflectedLight.directDiffuse *= mix(0.45, 1.0, ao); reflectedLight.directSpecular *= ao;
        float bwOcc = clamp(dot(uIrr, vec3(0.3, 0.5, 0.2)) * 0.6, 0.0, 1.0); radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * mix(0.12, 1.0, bwOcc) * a2;`);
      f = f.replace('#include <opaque_fragment>', `{ float nv = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0); vec3 ir = uIrr + vec3(0.040, 0.046, 0.058); outgoingLight += ir * (alb * 1.1 + 0.020) * (nv * nv * nv) * (0.30 + fuzz * 0.60) * ao; outgoingLight += alb * emi * (uIrr + 0.4); if (lens > 0.5) { vec3 rv = (vec4(reflect(-normalize(vViewPosition), normal), 0.0) * viewMatrix).xyz; float hz = smoothstep(-0.06, 0.10, rv.y + (n1.r - 0.5) * 0.12); outgoingLight += ir * mix(vec3(0.20, 0.17, 0.13), mix(vec3(1.25, 1.12, 0.95), vec3(0.42, 0.62, 0.95), smoothstep(0.05, 0.7, rv.y)), hz) * (0.10 + 0.75 * nv * nv * nv) * ao; } } outgoingLight += vec3(1.0, 0.25, 0.15) * uHit * 0.35;\n#include <opaque_fragment>`);
      s.fragmentShader = f;
    };
    m.customProgramCacheKey = () => 'soldier3'; m.shadowSide = THREE.FrontSide; return m;
  };
})(globalThis.BW = globalThis.BW || {});

// The parts: clothed body, heads, headgear, carriers, belts, boots, gloves, and the variants that combine them.
(function (BW) {
  'use strict';
  const U = BW.U, RG = BW._Rig, I = RG.id, PI = Math.PI, { sin, cos, abs, min, max, sqrt, pow, floor, exp, hypot, sign } = Math, { lerp, sat, smooth, clamp } = U, { mat, tint, O, SK, noise, G, Loft, Mesh, T, along, rows, finish } = RG._;
  const SIDE = { '-1': { CL: I.CLL, UA: I.UAL, EL: I.ELL, LA: I.LAL, HA: I.HAL, FI: I.FIL, TH: I.THL, KN: I.KNL, SH: I.SHL, FO: I.FOL, TO: I.TOL }, 1: { CL: I.CLR, UA: I.UAR, EL: I.ELR, LA: I.LAR, HA: I.HAR, FI: I.FIR, TH: I.THR, KN: I.KNR, SH: I.SHR, FO: I.FOR, TO: I.TOR } };
  const FR = -PI / 2, BK = PI / 2, mix2 = (a, b, w) => { SK.a = a; SK.b = b; SK.w = w; };

  // ------------------------------------------------------------------ skin weights by height in the rest pose
  const skT = v => { const y = v.y; if (y < 1.10) mix2(I.PEL, I.SPI, smooth(0.985, 1.095, y)); else if (y < 1.46) mix2(I.SPI, I.CHE, smooth(1.115, 1.27, y)); else mix2(I.CHE, I.NEC, smooth(1.505, 1.575, y)); };
  const skN = v => { const y = v.y; if (y < 1.57) mix2(I.CHE, I.NEC, smooth(1.49, 1.555, y)); else mix2(I.NEC, I.HEA, smooth(1.572, 1.622, y)); };
  const skA = s => { const B = SIDE[s]; return v => { const y = v.y; if (y > 1.33) mix2(B.UA, B.CL, smooth(1.462, 1.545, y) * 0.85); else if (y > 1.18) mix2(B.UA, B.EL, 1 - smooth(1.182, 1.235, y)); else mix2(B.EL, B.LA, 1 - smooth(1.125, 1.178, y)); }; };
  const skL = s => { const B = SIDE[s]; return v => { const y = v.y; if (y > 0.72) mix2(B.TH, I.PEL, smooth(0.895, 1.0, y) * 0.75); else if (y > 0.505) mix2(B.TH, B.KN, 1 - smooth(0.508, 0.575, y)); else mix2(B.KN, B.SH, 1 - smooth(0.435, 0.502, y)); }; };
  const skF = s => { const B = SIDE[s]; return v => { mix2(B.FO, B.TO, 1 - smooth(-0.142, -0.102, v.z)); }; };
  const skB = s => { const B = SIDE[s]; return v => { mix2(B.SH, B.FO, 1 - smooth(0.085, 0.165, v.y)); }; }; // boot shaft

  // ------------------------------------------------------------------ cloth: rounded folds with sharp valleys
  const fold = (p, e) => pow(abs(sin(PI * p)), e || 0.8) - 0.62;
  const legFold = (s, amp) => (a, y) => {
    const bk = 0.5 + 0.5 * sin(a), n = noise(cos(a) * 1.6 + s * 7, y * 9, sin(a) * 1.6 + 3), n2 = noise(cos(a) * 2.6 + s * 3, y * 21, sin(a) * 2.6 + 11);
    let d = (n - 0.5) * 0.013; d += G(y - 0.525, 0.055) * (0.35 + 0.65 * bk) * 0.0062 * fold((y + 0.016 * sin(a * 2 + s) + n * 0.022) / 0.034);
    d += smooth(0.44, 0.27, y) * smooth(0.19, 0.225, y) * 0.0082 * fold((y + 0.020 * sin(a + s * 1.3) + n * 0.035) / 0.047); d += smooth(0.80, 0.93, y) * 0.0050 * fold((y * 0.8 + 0.055 * cos(a - s * 0.6) + n * 0.03) / 0.045); d += (n2 - 0.5) * 0.0060 + 0.004 * smooth(0.58, 0.70, y) * fold((y * 0.45 + a * 0.05 * s + n * 0.05) / 0.055); return d * amp;
  };
  const armFold = (s, amp) => (a, y) => {
    const n = noise(cos(a) * 1.5 + s * 5 + 20, y * 10, sin(a) * 1.5 + 5), n2 = noise(cos(a) * 2.4 + s, y * 24, sin(a) * 2.4 + 31); let d = (n - 0.5) * 0.011 + (n2 - 0.5) * 0.005;
    d += G(y - 1.185, 0.050) * 0.0058 * fold((y + 0.013 * sin(a * 2 + s) + n * 0.02) / 0.030); d += smooth(1.09, 1.0, y) * smooth(0.915, 0.95, y) * 0.0052 * fold((y + 0.012 * sin(a + 1) + n * 0.026) / 0.034); d += G(y - 1.42, 0.05) * 0.0045 * fold((y * 0.7 + 0.03 * cos(a + s) + n * 0.03) / 0.04); return d * amp;
  };
  const torsoFold = (a, y) => { const n = noise(cos(a) * 2 + 40, y * 9, sin(a) * 2), n2 = noise(cos(a) * 4 + 4, y * 19, sin(a) * 4 + 9); return (n - 0.5) * 0.012 + (n2 - 0.5) * 0.005 + smooth(1.20, 1.09, y) * 0.0055 * fold((y + 0.02 * sin(a * 2) + n * 0.03) / 0.040); };

  // ------------------------------------------------------------------ body shapes. Loft keys: [y, rx, z front, z back, cx, cz, squareness]
  const TORSO = new Loft([[0.93, 0.150, 0.105, 0.122, 0, 0, 0.92], [1.00, 0.163, 0.114, 0.122, 0, 0, 0.9], [1.06, 0.166, 0.121, 0.119, 0, 0, 0.88], [1.10, 0.161, 0.118, 0.115, 0, 0, 0.88], [1.16, 0.161, 0.115, 0.114, 0, 0, 0.86], [1.25, 0.172, 0.121, 0.123, 0, 0, 0.86], [1.34, 0.184, 0.125, 0.131, 0, 0, 0.88], [1.41, 0.190, 0.117, 0.132, 0, 0.002, 0.9], [1.462, 0.186, 0.098, 0.122, 0, 0.006, 0.95], [1.497, 0.162, 0.080, 0.102, 0, 0.012, 1], [1.524, 0.118, 0.069, 0.086, 0, 0.017, 1], [1.548, 0.082, 0.063, 0.072, 0, 0.018, 1], [1.566, 0.068, 0.060, 0.066, 0, 0.016, 1]]);
  const PELV = new Loft([[0.838, 0.060, 0.050, 0.070, 0, 0.004, 0.9], [0.858, 0.142, 0.088, 0.112, 0, 0.004, 0.86], [0.900, 0.178, 0.107, 0.138, 0, 0.004, 0.86], [0.950, 0.176, 0.113, 0.138, 0, 0.002, 0.88], [1.000, 0.164, 0.112, 0.125, 0, 0, 0.9], [1.045, 0.157, 0.111, 0.114, 0, 0, 0.9]]);
  const LEG = s => new Loft([[0.190, 0.047, 0.050, 0.050], [0.208, 0.058, 0.060, 0.062], [0.236, 0.069, 0.068, 0.073, 0, 0.002], [0.275, 0.068, 0.065, 0.076, 0, 0.003], [0.330, 0.069, 0.063, 0.084, 0, 0.002], [0.400, 0.070, 0.066, 0.085, 0, 0], [0.460, 0.069, 0.073, 0.077, 0, -0.001], [0.505, 0.071, 0.080, 0.075, 0, -0.002], [0.560, 0.073, 0.080, 0.078, 0, 0], [0.640, 0.079, 0.084, 0.084, 0, 0], [0.730, 0.087, 0.091, 0.092, s * 0.001, 0], [0.820, 0.094, 0.099, 0.103, s * 0.003, 0], [0.890, 0.095, 0.103, 0.112, s * 0.004, 0], [0.950, 0.088, 0.099, 0.108, s * 0.002, 0], [0.985, 0.072, 0.085, 0.092, 0, 0]], s * 0.095, 0);
  const ARM = s => new Loft([[0.922, 0.037, 0.038, 0.037], [0.935, 0.041, 0.042, 0.041], [0.985, 0.046, 0.047, 0.047], [1.050, 0.052, 0.053, 0.053], [1.120, 0.055, 0.054, 0.057], [1.180, 0.055, 0.053, 0.060], [1.240, 0.055, 0.054, 0.058], [1.320, 0.058, 0.059, 0.060], [1.390, 0.060, 0.061, 0.063], [1.440, 0.059, 0.060, 0.063, -s * 0.003], [1.480, 0.053, 0.055, 0.058, -s * 0.009], [1.506, 0.043, 0.046, 0.048, -s * 0.019], [1.524, 0.028, 0.030, 0.032, -s * 0.030]], s * 0.198, 0.012);
  const LEGS = { '-1': LEG(-1), 1: LEG(1) }, ARMS = { '-1': ARM(-1), 1: ARM(1) };
  // head: width, front, back per height, features are added on top of the front
  const HEAD = new Loft([[1.572, 0.030, 0.052, 0.030, 0, 0.004, 1], [1.584, 0.043, 0.076, 0.036, 0, 0.004, 0.92], [1.600, 0.052, 0.0925, 0.046, 0, 0.004, 0.90], [1.618, 0.0585, 0.0920, 0.057, 0, 0.004, 0.90], [1.640, 0.0635, 0.0935, 0.070, 0, 0.004, 0.90], [1.668, 0.0690, 0.0945, 0.083, 0, 0.004, 0.89], [1.700, 0.0730, 0.0940, 0.093, 0, 0.004, 0.87], [1.722, 0.0755, 0.0985, 0.097, 0, 0.004, 0.88], [1.745, 0.0765, 0.0970, 0.097, 0, 0.004, 0.92], [1.772, 0.0720, 0.0850, 0.088, 0, 0.004, 1], [1.794, 0.0570, 0.0640, 0.068, 0, 0.004, 1], [1.808, 0.0360, 0.0400, 0.044, 0, 0.004, 1]]);
  const NOSE = [[1.650, 0], [1.6555, 0.0075], [1.6610, 0.0215], [1.6665, 0.0265], [1.6730, 0.0245], [1.6830, 0.0180], [1.6930, 0.0115], [1.7030, 0.0055], [1.7120, 0.0012], [1.72, 0]];
  function feature(x, y, k) { // how far the face stands out (towards -z) at (x, y); k damps it under fabric
    if (y < 1.575 || y > 1.735) return 0; const X = abs(x); let d = U.track(NOSE, y) * G(x, lerp(0.0098, 0.0062, sat((y - 1.668) / 0.03))) + 0.0085 * G(X - 0.0125, 0.0052) * G(y - 1.6615, 0.0052);
    d += -0.0115 * G(X - 0.0315, 0.0145) * G(y - 1.6985, 0.0095) + 0.0055 * G(X - 0.027, 0.020) * G(y - 1.7165, 0.0062) + 0.0050 * G(X - 0.050, 0.014) * G(y - 1.678, 0.012) + 0.0085 * G(x, 0.0190) * G(y - 1.6425, 0.0046) + 0.0080 * G(x, 0.0165) * G(y - 1.6270, 0.0050) - 0.0040 * G(x, 0.0230) * G(y - 1.6350, 0.0017) - 0.0035 * G(x, 0.016) * G(y - 1.6155, 0.0045) + 0.0065 * G(x, 0.017) * G(y - 1.6000, 0.0090) - 0.0025 * G(X - 0.030 - (1.655 - y) * 0.25, 0.0050) * smooth(1.625, 1.645, y) * smooth(1.672, 1.655, y); return d * k;
  }
  const facePt = (a, y, d, k) => { HEAD.pt(a, y, d); if (sin(a) < 0) O.z -= feature(O.x, y, k === undefined ? 1 : k) * smooth(0, 0.5, -sin(a)); };
  const frontA = (t, k) => PI / 2 + 2 * PI * (t + k * sin(2 * PI * t) / (2 * PI)); // 0..1 around the head, seam at the back, samples crowd at the face
  const HY = [1.572, 1.580, 1.588, 1.596, 1.604, 1.612, 1.6185, 1.624, 1.6285, 1.6325, 1.6355, 1.6395, 1.6440, 1.6490, 1.6540, 1.6585, 1.6630, 1.6680, 1.6740, 1.6810, 1.6880, 1.6935, 1.6990, 1.7050, 1.7110, 1.7170, 1.7240, 1.7340, 1.7480, 1.7640, 1.7800, 1.7940, 1.8080];

  function headShell(m, ys, n, k, M, o) { // shell that follows the face; o: d offset, f feature strength, col, skip, wob
    const q = m.q; if (q) { n = q === 1 ? 20 : 12; ys = ys.filter((v, i) => i % (q === 1 ? 2 : 5) === 0 || i === ys.length - 1); } const cap = o.cap ? 1 : 0, N = ys.length + cap;
    m.grid(n + 1, N, (i, j) => { const a = frontA((i % n) / n, k); if (j < ys.length) { facePt(a, ys[j], (o.d || 0) + (o.wob ? o.wob(a, ys[j]) : 0), o.f); } else { O.x = 0; O.y = ys[ys.length - 1] + 0.008 + (o.d || 0); O.z = 0.004; } O.u = (a - PI / 2 - PI) * 0.082; O.v = O.y; if (o.col) O.c = o.col(O.x, O.y, O.z, a); }, M, o.skin || I.HEA, { closed: true, pole: !!o.cap && !o.skip, skip: o.skip && ((i, j) => o.skip(frontA((i + 0.5) / n, k), (ys[j] + ys[min(ys.length - 1, j + 1)]) / 2)) });
  }

  // ------------------------------------------------------------------ palettes. uCamo = five colours of the pattern
  const SKINS = [[0.47, 0.275, 0.185], [0.30, 0.165, 0.100], [0.52, 0.325, 0.235], [0.155, 0.082, 0.050], [0.40, 0.235, 0.150]];
  const TEAM = [{
    camo: [[0.285, 0.225, 0.140], [0.140, 0.142, 0.078], [0.120, 0.078, 0.044], [0.385, 0.325, 0.225], [0.052, 0.040, 0.028]], shirt: [[0.30, 0.24, 0.155], [0.185, 0.17, 0.10], [0.15, 0.10, 0.06], [0.385, 0.325, 0.225], [0.075, 0.06, 0.04]],
    vest: [0.185, 0.137, 0.082], vest2: [0.095, 0.100, 0.060], web: [0.175, 0.130, 0.078], pouch: [0.160, 0.118, 0.070], hard: [0.205, 0.160, 0.100], boot: [0.150, 0.098, 0.056], sole: [0.055, 0.045, 0.035], glove: [0.105, 0.080, 0.052], palm: [0.060, 0.047, 0.034], strap: [0.105, 0.085, 0.055], helm: [0.205, 0.165, 0.105], tag: [0.022, 0.235, 0.62], mask: [0.170, 0.135, 0.088], lens: [0.012, 0.014, 0.016], pad: [0.150, 0.112, 0.068]
  }, {
    camo: [[0.078, 0.081, 0.090], [0.043, 0.045, 0.051], [0.128, 0.130, 0.136], [0.175, 0.174, 0.172], [0.020, 0.020, 0.024]], shirt: [[0.036, 0.037, 0.042], [0.026, 0.027, 0.031], [0.050, 0.051, 0.055], [0.060, 0.060, 0.062], [0.016, 0.016, 0.018]],
    vest: [0.044, 0.044, 0.049], vest2: [0.078, 0.078, 0.082], web: [0.052, 0.052, 0.057], pouch: [0.055, 0.054, 0.058], hard: [0.050, 0.051, 0.056], boot: [0.036, 0.033, 0.031], sole: [0.014, 0.013, 0.013], glove: [0.036, 0.036, 0.039], palm: [0.058, 0.054, 0.050], strap: [0.032, 0.032, 0.035], helm: [0.056, 0.058, 0.064], tag: [0.72, 0.030, 0.018], mask: [0.036, 0.036, 0.041], lens: [0.010, 0.010, 0.012], pad: [0.046, 0.046, 0.051]
  }];
  const STEEL = mat(0, [0.080, 0.080, 0.085], 0.36, 0.8), BLACK = mat(0, [0.018, 0.018, 0.020], 0.55), POLY = mat(0, [0.026, 0.026, 0.028], 0.60), BRASS = mat(0, [0.72, 0.46, 0.16], 0.30, 0.9), RUB = mat(7, [0.016, 0.016, 0.017], 0.78), WHITE1 = mat(1, [1, 1, 1], 0.93);

  // ------------------------------------------------------------------ gear helpers
  // flat surface facing front (f = -1) or back (+1): bent over a vertical cylinder of radius R, zf(y) = depth
  const slab = (f, y0, zf, R) => (x, y, d) => { const a = x / R, Y = y0 + y; O.x = sin(a) * (R + d); O.y = Y; O.z = f * (zf(Y) - R * (1 - cos(a)) + d * cos(a)); };
  const off = (map, x0, y0, d0, r) => { const c = cos(r || 0), s = sin(r || 0); return (x, y, d) => map(x0 + x * c - y * s, y0 + x * s + y * c, d + (d0 || 0)); };
  const band = (m, L, y, h, d, M, skin, n, tiltZ) => { const a = [[-0.5, -0.3], [-0.42, 1], [0.42, 1], [0.5, -0.3]]; n = m.q === 0 ? Math.round((n || 20) * 0.85) : m.q === 1 ? 10 : 7; m.grid(n + 1, a.length, (i, j) => { const t = (i % n) / n * PI * 2, yy = y + a[j][0] * h; L.pt(t, yy, a[j][1] * d + 0.002); if (tiltZ) O.y += tiltZ * O.z; O.u = i / n * PI * 2 * L.rad(y); O.v = yy; O.e = (0.5 - abs(a[j][0])) * h; }, M, skin, { closed: true }); };
  const strap = (m, pts, w, t, M, skin, nrm, sub) => m.ribbon(pts, w, t, M, skin, nrm, sub);
  // magazine sticking out of a pouch, curved a little
  const magTop = (m, t, w, h, d, skin) => { m.box(t, w, h, d, 0.0025, POLY, skin); if (m.q === 0) for (let i = 0; i < 2; i++) m.box(t.clone().multiply(T(0, h * 0.12 - i * 0.011, 0)), w + 0.0025, 0.0035, d + 0.0025, 0.001, POLY, skin); };
  // matrix sitting on a map: x across, y up, z outwards
  const _v = Array.from({ length: 4 }, () => new THREE.Vector3()), seat = (map, x, y, d) => { const [a, b, c, o] = _v; map(x, y, d); o.set(O.x, O.y, O.z); map(x + 0.004, y, d); a.set(O.x, O.y, O.z).sub(o).normalize(); map(x, y + 0.004, d); b.set(O.x, O.y, O.z).sub(o).normalize(); c.crossVectors(a, b).normalize(); map(x, y, d + 0.01); if (c.dot(_v[3].clone().negate().add(new THREE.Vector3(O.x, O.y, O.z))) < 0) { a.negate(); c.crossVectors(a, b); } b.crossVectors(c, a); return new THREE.Matrix4().makeBasis(a, b, c).setPosition(o); };

  // ------------------------------------------------------------------ clothes
  function cloth(m, K, C) {
    m.loft(TORSO, [1.02, 1.045, 1.07, 1.095, 1.12, 1.16, 1.22, 1.30, 1.37, 1.42, 1.455, 1.485, 1.51, 1.53, 1.55, 1.565], C.shirtM, skT, { n: 22, a0: BK, fold: torsoFold, uR: 0.15 });
    const AY = [0.922, 0.936, 0.950, 0.965, 0.982, 1.002, 1.030, 1.066, 1.098, 1.122, 1.142, 1.161, 1.180, 1.198, 1.218, 1.245, 1.285, 1.330, 1.372, 1.408, 1.440, 1.468, 1.492, 1.511, 1.523];
    for (const s of [-1, 1]) {
      const AR = ARMS[s]; if (!C.rolled) m.loft(AR, AY, C.sleeveM, skA(s), { n: 15, a0: s > 0 ? PI : 0, uR: 0.058, fold: armFold(s, 1), capT: 0.012, capB: 0.004 });
      else { m.loft(AR, AY.filter(y => y > 1.14), C.sleeveM, skA(s), { n: 15, a0: s > 0 ? PI : 0, uR: 0.058, fold: armFold(s, 1), capT: 0.012, capB: 0.002 }); band(m, AR, 1.150, 0.034, 0.008, C.sleeveM, skA(s), 18); m.loft(AR, [0.905, 0.922, 0.94, 0.965, 1.0, 1.04, 1.08, 1.12, 1.155], mat(4, C.skin, 0.55), skA(s), { n: 14, a0: s > 0 ? PI : 0, uR: 0.045, d: -0.0085 }); }
      if (m.q < 2) { // cargo pocket, knee darts, cuffs
        const q = m.q; if (!C.rolled) band(m, AR, 0.938, 0.024, 0.0035, C.sleeveM, SIDE[s].LA, 14);
        // zipped shoulder pocket with the unit colour on it
        const sh = AR.map(s > 0 ? -0.05 : PI + 0.05, 1.372); if (!C.heavy) { m.pad(sh, 0.082, 0.112, 0.007, C.sleeveM, skA(s), { r: 0.008, sub: 2, subY: 1, u: 0.2, v: 0.6 }); m.pad(off(sh, 0, 0.012, 0.0055), 0.062, 0.056, 0.003, C.tagM, skA(s), { r: 0.003, sub: 2, subY: 0 }); if (q === 0) m.pad(off(sh, 0, -0.034, 0.0055), 0.058, 0.020, 0.0025, C.vest2M, skA(s), { r: 0.003, sub: 1, subY: 0 }); }
      }
      if (!C.heavy) band(m, ARMS[s], 1.288, 0.036, 0.0045, C.tagM, SIDE[s].UA, 16); // arm band: friend or foe at a distance
    }
    m.loft(new Loft([[1.522, 0.078, 0.066, 0.074, 0, 0.018, 1], [1.548, 0.069, 0.064, 0.068, 0, 0.014, 1], [1.574, 0.067, 0.066, 0.066, 0, 0.008, 1]]), [1.522, 1.540, 1.557, 1.576], C.shirtM, skN, { n: 16, a0: BK }); // collar
    const nk = new Loft([[1.50, 0.060, 0.058, 0.060, 0, 0.024, 1], [1.55, 0.058, 0.058, 0.058, 0, 0.020, 1], [1.60, 0.056, 0.056, 0.062, 0, 0.010, 1], [1.645, 0.054, 0.045, 0.068, 0, 0.012, 1]]); m.loft(nk, [1.52, 1.55, 1.575, 1.60, 1.62, 1.645], C.neckM, skN, { n: 16, a0: BK, uR: 0.057 });
  }

  function trousers(m, C) {
    m.loft(PELV, [0.838, 0.850, 0.872, 0.90, 0.93, 0.96, 0.99, 1.02, 1.04], WHITE1, skT, { n: 22, a0: BK, uR: 0.15, capB: 0.01, fold: (a, y) => (noise(cos(a) * 3, y * 14, sin(a) * 3 + 8) - 0.5) * 0.010 + smooth(0.96, 0.88, y) * smooth(0.84, 0.87, y) * 0.005 * fold((y + 0.05 * abs(cos(a)) + 0.01 * sin(a * 3)) / 0.034) });
    const LY = [0.190, 0.202, 0.214, 0.228, 0.242, 0.256, 0.271, 0.288, 0.308, 0.335, 0.372, 0.412, 0.442, 0.464, 0.484, 0.504, 0.522, 0.540, 0.562, 0.592, 0.635, 0.685, 0.735, 0.785, 0.830, 0.865, 0.895, 0.922, 0.950, 0.975];
    for (const s of [-1, 1]) {
      m.loft(LEGS[s], LY, WHITE1, skL(s), { n: 18, a0: s > 0 ? PI : 0, uR: 0.080, fold: legFold(s, C.heavy ? 1.2 : 1), capT: 0.02, capB: 0.004 });
      if (m.q < 2) { const A = s > 0 ? -0.12 : PI + 0.12, f = LEGS[s].map(A, 0.705); m.pad(f, 0.135, 0.165, 0.014, WHITE1, skL(s), { r: 0.012, sub: 2, subY: 2, puff: 0.35, u: 0.4 * s, v: 0.3 }); m.pad(off(f, 0, 0.070, 0.009), 0.142, 0.050, 0.009, WHITE1, skL(s), { r: 0.006, sub: 2, subY: 0, u: 0.7 * s, v: 0.9 }); } // cargo pocket
    }
  }

  // ------------------------------------------------------------------ hands: gloved fists closed around the grip cylinder (axis z, thumb side -z)
  function hand(m, s, C) {
    const B = SIDE[s], g = s > 0 ? RG.gripR : RG.gripL, r = s > 0 ? 0.0215 : 0.0300, X = v => g[0] + s * v, W = s * 0.198, q = m.q, GL = C.gloveM, PM = C.palmM, Y = g[1], Z = g[2], hs = q === 0 ? 7 : 6;
    // palm and back of the hand
    const pl = [[0.935, 0.030, 0.026, W, 0.010], [0.915, 0.031, 0.024, W, 0.010], [0.895, 0.036, 0.0205, W, 0.007], [0.875, 0.041, 0.0195, W + s * 0.001, 0.004], [0.853, 0.0435, 0.0185, W + s * 0.002, 0.002], [0.833, 0.0430, 0.0170, W + s * 0.002, 0.001], [0.815, 0.0405, 0.0140, W + s * 0.001, 0.000], [0.806, 0.034, 0.0090, W - s * 0.001, 0.0]];
    const P2 = q === 2 ? pl.filter((v, i) => i % 2 === 0 || i === 7) : pl, seg = q === 0 ? 10 : q === 1 ? 7 : 5; m.grid(seg + 1, P2.length + 1, (i, j) => { const e = P2[P2.length - 1 - min(j, P2.length - 1)], jj = j === 0 ? 0.0 : 1; const e2 = j === 0 ? P2[P2.length - 1] : P2[P2.length - j], a = (i % seg) / seg * PI * 2; O.x = e2[3] + RG._.pw(cos(a), 0.75) * e2[2] * jj; O.y = e2[0] - (j === 0 ? 0.004 : 0); O.z = e2[4] + RG._.pw(sin(a), 0.75) * e2[1] * jj; O.u = a * 0.035; O.v = O.y; O.c = cos(a) * s < -0.35 ? PM.c : GL.c; }, GL, B.HA, { closed: true });
    // fingers: arcs around the cylinder
    const fz = [-0.0300, -0.0095, 0.0110, 0.0300], fl = [0.088, 0.098, 0.092, 0.074], fr = [0.0098, 0.0102, 0.0098, 0.0088];
    for (let f = 0; f < 4; f++) {
      const R = r + fr[f] + 0.0008, pts = []; if (s > 0 && f === 0) pts.push([W + s * 0.001, 0.832, -0.030, 0.0102], [W - s * 0.004, 0.808, -0.032, 0.0102], [W - s * 0.014, 0.784, -0.034, 0.0094], [W - s * 0.028, 0.764, -0.034, 0.0088], [W - s * 0.040, 0.752, -0.033, 0.0076]); // trigger finger
      else { pts.push([W + s * 0.002, Y + 0.022, Z + fz[f], fr[f] * 1.05]); const a0 = -0.12, L = fl[f] - 0.010, n = q === 0 ? 5 : 3; for (let i = 0; i <= n; i++) { const a = a0 - L / R * i / n * 0.97, rr = R + (i % 2 === 0 ? 0.0014 : 0); pts.push([X(cos(a) * rr), Y + sin(a) * rr, Z + fz[f] * (1 - 0.05 * i / n), fr[f] * lerp(1, 0.84, i / n)]); } }
      if (q === 2) { if (f % 2) continue; m.tube(pts.filter((v, i) => i % 2 === 0).map(p => [p[0], p[1], p[2] + 0.010, 0.018, p[3]]), 4, GL, B.FI, { up: [s, 0, 0], cap: 0.3 }); } else m.tube(pts, hs, GL, B.FI, { up: [s, 0, 0], sub: 1, cap: 0.8 });
    }
    const th = s > 0 ? [[W - s * 0.004, 0.893, -0.022, 0.0135], [W - s * 0.006, 0.868, -0.040, 0.0130], [W - s * 0.020, 0.846, -0.052, 0.0112], [X(-0.006), Y + 0.018, -0.052, 0.0104], [X(-0.026), Y + 0.004, -0.044, 0.0088]] : [[W - s * 0.004, 0.893, -0.022, 0.0135], [W - s * 0.010, 0.872, -0.040, 0.0128], [W - s * 0.024, 0.856, -0.050, 0.0112], [X(-0.004), Y + r + 0.012, -0.050, 0.0104], [X(-0.024), Y + r - 0.002, -0.046, 0.0088]];
    m.tube(q === 2 ? th.filter((v, i) => i % 2 === 0) : th, hs, GL, B.HA, { up: [0, 0, -1], sub: q === 0 ? 2 : 1, cap: 0.8 });
    if (q < 2) { // knuckle guard, wrist strap, back panel
      if (C.knuckle) { m.box(T(W + s * 0.0205, 0.836, 0.001, 0, 0, s * 0.10), 0.010, 0.022, 0.076, 0.004, C.knuckleM, B.HA); if (q === 0) for (let f = 0; f < 4; f++) m.box(T(W + s * 0.0225, 0.836, fz[f] * 0.98), 0.012, 0.0201, 0.0145, 0.004, C.knuckleM, B.HA); }
      m.box(T(W + s * 0.0185, 0.868, 0.003, 0, 0, s * 0.02), 0.006, 0.036, 0.054, 0.003, C.palmM, B.HA); m.grid(13, 4, (i, j) => { const a = (i % 12) / 12 * PI * 2, y = [0.902, 0.906, 0.926, 0.930][j], d = j === 0 || j === 3 ? 0 : 0.004; O.x = W + cos(a) * (0.0265 + d); O.y = y; O.z = 0.010 + sin(a) * (0.033 + d); O.u = a * 0.03; O.v = y; }, C.strapM, B.HA, { closed: true }); m.box(T(W + s * 0.030, 0.916, 0.010), 0.004, 0.022, 0.034, 0.0015, C.strapM, B.HA);
      if (C.watch && s < 0) { const f = ARMS[s].map(PI, 0.955, C.rolled ? -0.008 : 0.004); band(m, ARMS[s], 0.955, 0.020, C.rolled ? -0.004 : 0.008, BLACK, B.LA, 12); m.lathe(seat(f, 0, 0, 0.004).multiply(T(0, 0, 0, PI / 2)), [[0.019, 0], [0.019, 0.007], [0.016, 0.009], [0.015, 0.009], [0, 0.009]], 12, BLACK, B.LA); }
    }
  }

  // ------------------------------------------------------------------ boots
  function boot(m, s, C) {
    const x0 = s * 0.095, q = m.q, M = C.bootM, sk = skF(s), S = C.soleM;
    // foot: sections along z (heel to toe): [z, half width, top y, side shift]
    const F = [[0.066, 0.016, 0.075, 0], [0.060, 0.026, 0.100, 0], [0.044, 0.034, 0.122, 0], [0.020, 0.037, 0.134, 0], [-0.008, 0.038, 0.136, 0], [-0.036, 0.0395, 0.122, 0.001], [-0.066, 0.0425, 0.103, 0.002], [-0.098, 0.0460, 0.088, 0.003], [-0.128, 0.0478, 0.078, 0.003], [-0.158, 0.0465, 0.071, 0.001], [-0.184, 0.0410, 0.064, -0.002], [-0.203, 0.0300, 0.054, -0.004], [-0.213, 0.0150, 0.043, -0.005], [-0.2155, 0.002, 0.030, -0.005]], FF = q === 2 ? F.filter((v, i) => i % 3 === 0 || i === F.length - 1) : F, n = q === 0 ? 12 : q === 1 ? 8 : 5, b = 0.024;
    m.grid(n + 1, FF.length, (i, j) => { const f = FF[j], a = i / n * PI, e = 0.72; O.x = x0 + s * f[3] + RG._.pw(cos(a), e) * f[1]; O.y = b + pow(sin(a), 0.80) * (f[2] - b); O.z = f[0]; O.u = a * 0.05; O.v = f[0]; const tc = f[0] < -0.165 || (O.y < 0.046 && q === 0) || f[0] > 0.052; O.c = tc ? C.boot2 : null; }, M, sk, { flip: false });
    // sole: outline, waist and heel block
    const ol = F.slice(0, -1).map(f => [f[0] * 1.03 - 0.001, f[1] + 0.0045, f[3]]), N = ol.length, pr = [[0, 0.93], [0.004, 1], [0.020, 1], [0.0285, 0.985], [0.030, 0.90]], cnt = q === 0 ? 1 : 2, oi = ol.filter((v, i) => i % cnt === 0 || i === N - 1), K = oi.length * 2;
    m.grid(K + 1, pr.length, (i, j) => { const k = i % K, side = k < oi.length ? 1 : -1, o = oi[side > 0 ? k : K - 1 - k], p = pr[j]; O.x = x0 + s * o[2] + side * o[1] * p[1]; O.z = -0.074 + (o[0] + 0.074) * (0.97 + 0.03 * p[1]); O.y = p[0] + (j === 0 ? smooth(-0.165, -0.215, O.z) * 0.012 + G(O.z - 0.004, 0.012) * 0.010 : j === 1 ? smooth(-0.165, -0.215, O.z) * 0.010 : 0); O.u = k * 0.02; O.v = O.y; }, S, sk, { closed: true, flip: true });
    m.grid(2, oi.length, (i, j) => { const o = oi[j]; O.x = x0 + s * o[2] + (i ? 1 : -1) * o[1] * 0.93; O.y = 0.001 + smooth(-0.165, -0.215, o[0]) * 0.012 + G(o[0] - 0.004, 0.012) * 0.010; O.z = o[0]; O.u = i * 0.08; O.v = o[0]; }, S, sk, { flip: false });
    if (q === 0) for (let i = 0; i < 8; i++) { const f = i / 7, z = lerp(-0.180, 0.050, f); if (abs(z - 0.004) < 0.014) continue; let w = 0.044; for (let k = 0; k < ol.length - 1; k++) if (z <= ol[k][0] && z >= ol[k + 1][0]) w = ol[k][1]; for (const e of [-1, 1]) m.box(T(x0 + e * (w + 0.0012), 0.0115 + smooth(-0.13, -0.19, z) * 0.006, z), 0.005, 0.015, 0.015, 0.002, S, sk); } // lugs
    // shaft, laces, tongue, pull loop
    const SH = new Loft([[0.085, 0.036, 0.050, 0.048, 0, 0.002, 0.95], [0.115, 0.039, 0.052, 0.050, 0, 0.001, 0.95], [0.150, 0.041, 0.050, 0.050, 0, 0, 1], [0.190, 0.045, 0.049, 0.053, 0, 0, 1], [0.235, 0.050, 0.053, 0.057, 0, 0, 1]], x0, 0); m.loft(SH, [0.085, 0.102, 0.120, 0.138, 0.158, 0.180, 0.205, 0.232], M, skB(s), { n: 14, a0: BK, fold: (a, y) => 0.0022 * fold((y + 0.008 * sin(a)) / 0.026) * smooth(0.10, 0.13, y), uR: 0.045 });
    if (q < 2) { band(m, SH, 0.222, 0.018, 0.005, C.boot2M, SIDE[s].SH, 14); band(m, SH, 0.128, 0.020, 0.0035, C.boot2M, skB(s), 14, -0.5); }
    if (q === 0) {
      for (let i = 0; i < 6; i++) { const z = -0.092 + i * 0.0145, y = [0.0915, 0.0985, 0.1065, 0.1155, 0.1250, 0.1340][i]; for (const e of [-1, 1]) m.tube([[x0 - e * 0.021, y - 0.004, z, 0.0022], [x0, y + 0.0032, z + 0.004, 0.0024], [x0 + e * 0.021, y - 0.002, z + 0.010, 0.0022]], 4, C.laceM, sk, { sub: 1, cap: -1 }); for (const e of [-1, 1]) m.box(T(x0 + e * 0.022, y - 0.003, z + 0.004, 0.5, 0, e * -0.6), 0.005, 0.005, 0.005, 0.0015, BLACK, sk); }
      for (let i = 0; i < 4; i++) { const y = 0.150 + i * 0.018; SH.pt(FR, y, 0.003); const z = O.z; m.tube([[x0 - 0.017, y, z + 0.006, 0.0022], [x0, y + 0.003, z - 0.001, 0.0024], [x0 + 0.017, y + 0.007, z + 0.006, 0.0022]], 4, C.laceM, skB(s), { sub: 1, cap: -1 }); }
      m.box(T(x0, 0.222, 0.062, 0.08), 0.014, 0.036, 0.004, 0.0015, C.strapM, SIDE[s].SH);
    }
  }

  // ------------------------------------------------------------------ pads and limb kit
  function knee(m, s, C) {
    const B = SIDE[s], L = LEGS[s], f = L.map(FR + s * 0.10, 0.496, 0.002), M = C.padM; m.pad(f, 0.120, 0.138, 0.009, C.vestM, skL(s), { r: 0.012, sub: 3, subY: 2, w2: y => 1 - 0.16 * y * y });
    m.pad(off(f, 0, 0.004, 0.0075), 0.094, 0.104, 0.009, M, skL(s), { r: 0.012, sub: 3, subY: 2, puff: 0.45, w2: y => 1 - 0.24 * y * y + 0.05 * y }); if (m.q === 0) { for (const y of [-0.024, 0, 0.024]) m.pad(off(f, 0, 0.004 + y, 0.0185), 0.056, 0.009, 0.0035, M, skL(s), { r: 0.003, sub: 1, subY: 0 }); }
    if (m.q < 2) { band(m, L, 0.552, 0.026, 0.0045, C.strapM, skL(s), 18); band(m, L, 0.440, 0.024, 0.0045, C.strapM, skL(s), 18); if (m.q === 0) for (const y of [0.552, 0.440]) m.box(seat(L.map(s > 0 ? 0 : PI, y, 0.007), 0, 0, 0.001), 0.022, 0.022, 0.006, 0.002, BLACK, skL(s)); }
  }
  function elbow(m, s, C) { const B = SIDE[s], f = ARMS[s].map(BK, 1.176, 0.003); m.pad(f, 0.090, 0.128, 0.011, C.vestM, skA(s), { r: 0.013, sub: 2, subY: 2 }); m.pad(off(f, 0, 0, 0.009), 0.070, 0.096, 0.012, C.padM, skA(s), { r: 0.014, sub: 2, subY: 2, puff: 0.35 }); if (m.q < 2) { band(m, ARMS[s], 1.226, 0.020, 0.004, C.strapM, skA(s), 14); band(m, ARMS[s], 1.126, 0.018, 0.004, C.strapM, skA(s), 14); } }
  function holster(m, C) { // drop leg holster with a pistol, right thigh
    const B = I.THR, L = LEGS[1], f = L.map(0.0, 0.745, 0.004), q = m.q; m.pad(f, 0.120, 0.175, 0.010, C.vestM, B, { r: 0.012, sub: 2, subY: 2 }); const t = seat(f, 0.002, -0.004, 0.024); const loc = (x, y, z, rx, ry, rz) => t.clone().multiply(T(x, y, z, rx, ry, rz)); m.box(loc(0.004, -0.014, 0.001, 0, 0, 0.06), 0.052, 0.128, 0.030, 0.006, C.polyM, B, { tx: 1.18 }); m.box(loc(0.002, -0.020, 0.0165, 0, 0, 0.06), 0.030, 0.092, 0.005, 0.002, C.polyM, B);
    m.box(loc(0.000, 0.066, 0, 0, 0, 0.06), 0.040, 0.036, 0.024, 0.003, STEEL, B); m.box(loc(-0.034, 0.078, 0, 0, 0, 0.42), 0.074, 0.032, 0.026, 0.005, BLACK, B); if (q === 0) { for (let i = 0; i < 4; i++) m.box(loc(-0.022 - i * 0.011, 0.0755 - i * -0.004, 0, 0, 0, 0.42), 0.003, 0.030, 0.0275, 0.0008, BLACK, B); m.box(loc(-0.018, 0.045, 0.006, 0, 0, 0.1), 0.012, 0.044, 0.030, 0.002, C.strapM, B); }
    if (q < 2) { band(m, L, 0.790, 0.030, 0.0045, C.strapM, B, 20); band(m, L, 0.695, 0.028, 0.0045, C.strapM, B, 20); strap(m, [[0.178, 0.84, 0.0], [0.180, 0.90, 0.0], [0.172, 0.97, 0.002]], 0.040, 0.005, C.strapM, skL(1), () => [1, 0, 0], 2); }
  }

  // ------------------------------------------------------------------ belt line
  const BELT = new Loft([[0.960, 0.176, 0.117, 0.136, 0, 0, 0.88], [1.030, 0.166, 0.116, 0.122, 0, 0, 0.88]]);
  function belt(m, C) {
    const B = I.PEL, q = m.q; band(m, BELT, 1.000, 0.050, 0.010, C.webM, B, 28); if (q < 2) { const b = seat(BELT.map(FR, 1.0, 0.011), 0, 0, 0.002); m.box(b, 0.056, 0.040, 0.010, 0.003, C.polyM, B); if (q === 0) { m.box(b.clone().multiply(T(0, 0, 0.004)), 0.030, 0.046, 0.008, 0.002, STEEL, B); } }
    const P = (a, y, w, h, d, M, o) => { const f = BELT.map(a, y, 0.010); m.pad(f, w, h, d, M || C.pouchM, B, Object.assign({ r: 0.011, sub: 2, subY: 1, puff: 0.12 }, o)); return f; }, flap = (f, w, h, d, y) => { if (q < 2) { m.pad(off(f, 0, y, d * 0.62), w + 0.006, h, d * 0.55, C.pouchM, B, { r: 0.008, sub: 2, subY: 1 }); if (q === 0) m.box(seat(f, 0, y - h * 0.32, d * 1.14), 0.016, 0.018, 0.005, 0.002, C.polyM, B); } };
    let f; if (C.belt !== 'light') { f = P(PI - 0.45, 0.985, 0.070, 0.105, 0.036); flap(f, 0.070, 0.045, 0.036, 0.034); f = P(PI + 0.18, 0.975, 0.062, 0.092, 0.034); if (q < 2) { for (const x of [-0.015, 0.015]) magTop(m, seat(f, x, 0.055, 0.018), 0.024, 0.040, 0.020, B); } }
    f = P(PI - 1.12, 0.955, 0.130, 0.150, 0.046, C.vest2M, { r: 0.022, puff: 0.3, sub: 3, subY: 2 }); if (q === 0) { m.pad(off(f, 0, 0.066, 0.030), 0.126, 0.020, 0.016, C.strapM, B, { r: 0.006, sub: 3, subY: 0 }); } // dump pouch
    f = P(0.62, 0.980, 0.120, 0.105, 0.046, C.vest2M, { r: 0.014 }); if (q < 2) { m.pad(off(f, 0, 0, 0.0455), 0.040, 0.040, 0.0035, C.medM, B, { r: 0.003, sub: 0, subY: 0 }); if (q === 0) for (const x of [-0.042, 0.042]) strap(m, [-0.045, 0, 0.045].map(y => { f(x, y, 0.049); return [O.x, O.y, O.z]; }), 0.018, 0.004, C.strapM, B, () => [sin(0.62) * 0 + 0.6, 0, 0.8], 2); }
    if (C.belt !== 'light') { f = P(BK, 0.975, 0.150, 0.095, 0.050, C.pouchM, { r: 0.018, sub: 3 }); flap(f, 0.150, 0.040, 0.050, 0.032); f = P(-0.55, 0.965, 0.058, 0.088, 0.036, C.pouchM); if (q < 2) { const t = seat(f, 0, 0.052, 0.022); m.lathe(t, [[0.0, -0.02], [0.018, -0.02], [0.020, 0.0], [0.018, 0.012], [0.010, 0.018], [0.010, 0.028], [0, 0.030]], 10, C.fragM, B); if (q === 0) m.box(t.clone().multiply(T(0.012, 0.012, 0, 0, 0, 0.3)), 0.005, 0.040, 0.010, 0.0015, STEEL, B); } }
  }

  // ------------------------------------------------------------------ plate carrier
  const ZF = y => U.track([[1.08, 0.128], [1.18, 0.133], [1.32, 0.133], [1.42, 0.118], [1.49, 0.094]], y), ZB = y => U.track([[1.08, 0.124], [1.20, 0.130], [1.36, 0.140], [1.44, 0.136], [1.51, 0.112]], y), CUM = new Loft([[1.10, 0.166, 0.128, 0.126, 0, 0, 0.86], [1.20, 0.172, 0.130, 0.130, 0, 0, 0.86], [1.30, 0.186, 0.130, 0.138, 0, 0, 0.88]]);
  const wing = y => 1 - 0.34 * smooth(0.28, 0.98, y); // shooter's cut of the plates
  function carrier(m, C) {
    const B = I.CHE, q = m.q, v = C.vestM, wM = C.webM, front = slab(-1, 1.285, ZF, 0.34), back = slab(1, 1.295, ZB, 0.36);
    m.pad(front, 0.288, 0.372, 0.040, v, B, { r: 0.016, sub: 5, subY: 6, w2: wing }); m.pad(off(front, 0, -0.080, 0.036), 0.262, 0.196, 0.006, wM, B, { r: 0.005, sub: 5, subY: 3 });
    m.pad(back, 0.292, 0.390, 0.040, v, B, { r: 0.016, sub: 5, subY: 6, w2: wing, sink: 0.022 }); m.pad(off(back, 0, -0.060, 0.036), 0.264, 0.235, 0.006, wM, B, { r: 0.005, sub: 5, subY: 3 });
    // cummerbund on both sides
    for (const s of [-1, 1]) { const a = s > 0 ? -0.02 : PI + 0.02; m.pad(CUM.map(a, 1.185, 0.002), 0.225, 0.158, 0.012, wM, B, { r: 0.005, sub: q === 0 ? 5 : 6, subY: 2, u: 0.018 }); if (q === 0) for (const x of [-0.092, 0.092]) { const f = CUM.map(a, 1.185, 0.012); m.pad(off(f, x * (s > 0 ? 1 : -1), 0, 0), 0.022, 0.166, 0.005, C.strapM, B, { r: 0.003, sub: 0, subY: 1 }); }
      // shoulder straps over the trapezius
      const w = 0.058, p = [[s * 0.082, 1.405, -0.158], [s * 0.088, 1.452, -0.136], [s * 0.096, 1.500, -0.090], [s * 0.103, 1.529, -0.030], [s * 0.104, 1.532, 0.030], [s * 0.098, 1.506, 0.086], [s * 0.090, 1.462, 0.121], [s * 0.086, 1.410, 0.146]]; strap(m, p, w, 0.017, v, B, c => [s * 0.18, max(0.05, (c[1] - 1.38) * 5), c[2] * 5], q ? 1 : 2); if (q < 2) { strap(m, p.slice(2, 6).map(c => [c[0], c[1] + 0.010, c[2] * 1.02]), 0.044, 0.012, wM, B, c => [s * 0.18, max(0.05, (c[1] - 1.38) * 5), c[2] * 5], 2); } if (q === 0) { m.box(T(s * 0.086, 1.436, -0.157, -0.42), 0.046, 0.026, 0.008, 0.003, C.polyM, B); m.box(T(s * 0.086, 1.436, -0.162, -0.42), 0.030, 0.012, 0.006, 0.002, C.polyM, B); } }
    return { front, back };
  }
  function magRow(m, C, f, n, o) { // open-top rifle pouches with magazines and bungee tabs
    o = o || {}; const B = I.CHE, q = m.q, w = 0.082, y0 = o.y || -0.108; for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * 0.087, g = off(f, x, y0, o.d || 0.042); m.pad(g, w, 0.132, 0.034, C.pouchM, B, { r: 0.010, sub: 1, subY: 1, puff: 0.10, u: i * 0.13 }); const t = seat(g, 0, 0.074, 0.017); magTop(m, t, 0.062, 0.058, 0.023, B); if (q < 2) m.pad(off(g, 0, -0.030, 0.031), w + 0.003, 0.074, 0.007, C.webM, B, { r: 0.004, sub: 1, subY: 1 }); if (q === 0) { const h = seat(g, 0, 0.060, 0.036); m.box(h, 0.014, 0.062, 0.004, 0.0015, C.strapM, B); m.box(seat(g, 0, 0.096, 0.030).multiply(T(0, 0, 0, -0.5)), 0.018, 0.020, 0.006, 0.002, C.polyM, B); } }
  }
  function chestKit(m, C, f) { // admin pouch, patch, radio, push-to-talk, tourniquet, light
    const B = I.CHE, q = m.q; const ad = off(f, 0.030, 0.078, 0.040); m.pad(ad, 0.128, 0.078, 0.022, C.pouchM, B, { r: 0.009, sub: 2, subY: 1, puff: 0.12 }); m.pad(off(ad, 0, 0.004, 0.0225), 0.084, 0.048, 0.003, C.tagM, B, { r: 0.003, sub: 2, subY: 1 }); if (q === 0) { m.pad(off(ad, 0, -0.030, 0.020), 0.112, 0.012, 0.004, C.strapM, B, { r: 0.003, sub: 2, subY: 0 }); m.box(seat(f, 0.102, 0.075, 0.052), 0.016, 0.060, 0.018, 0.004, BLACK, B); m.box(seat(f, 0.102, 0.110, 0.052), 0.018, 0.012, 0.020, 0.004, BLACK, B); }
    if (C.radio !== false) { const t = seat(off(f, -0.100, 0.050, 0.040), 0, 0, 0.020); m.box(t.clone().multiply(T(0, -0.022, 0.003)), 0.066, 0.082, 0.042, 0.007, C.pouchM, B); m.box(t.clone().multiply(T(0, 0.026, 0)), 0.056, 0.060, 0.032, 0.005, POLY, B); m.lathe(t.clone().multiply(T(-0.014, 0.056, 0)), [[0, 0], [0.0075, 0], [0.0075, 0.014], [0.0045, 0.018], [0.0036, 0.07], [0.0026, 0.115], [0, 0.117]], 6, RUB, B); if (q < 2) { m.lathe(t.clone().multiply(T(0.010, 0.055, 0)), [[0.008, 0], [0.008, 0.012], [0.006, 0.014], [0, 0.014]], 8, BLACK, B); m.tube([[-0.092, 1.412, -0.188, 0.0032], [-0.100, 1.452, -0.170, 0.0032], [-0.104, 1.500, -0.112, 0.0032], [-0.098, 1.545, -0.040, 0.0032], [-0.080, 1.590, 0.020, 0.0032]], 5, RUB, v => { mix2(I.CHE, I.HEA, smooth(1.50, 1.585, v.y)); }, { sub: 3 }); } }
    if (q < 2) { const t = T(0.100, 1.486, -0.118, -0.75, 0, -0.10); m.box(t, 0.030, 0.082, 0.016, 0.005, C.tqM, B); if (q === 0) { m.box(t.clone().multiply(T(0, 0.004, -0.011)), 0.034, 0.014, 0.008, 0.002, BLACK, B); m.box(t.clone().multiply(T(0, 0, -0.012)), 0.007, 0.070, 0.007, 0.002, BLACK, B); } }
  }
  function sideKit(m, C) { const B = I.CHE, q = m.q; for (const s of [-1, 1]) { const f = CUM.map(s > 0 ? -0.05 : PI + 0.05, 1.180, 0.013); if (s < 0 || C.sideR) { m.pad(f, 0.092, 0.135, 0.040, C.pouchM, B, { r: 0.012, sub: 2, subY: 1, puff: 0.15 }); if (q < 2) m.pad(off(f, 0, 0.044, 0.026), 0.098, 0.052, 0.020, C.pouchM, B, { r: 0.009, sub: 2, subY: 1 }); if (q === 0) m.box(seat(f, 0, 0.022, 0.047), 0.020, 0.022, 0.005, 0.002, C.polyM, B); } } }
  function pack(m, C, f, big) { // assault pack with straps and drink tube
    const B = I.CHE, q = m.q, h = big ? 0.385 : 0.325, d = big ? 0.120 : 0.088, g = off(f, 0, big ? 0.005 : -0.012, 0.040); m.pad(g, 0.258, h, d, C.packM, B, { r: 0.034, sub: 4, subY: 4, puff: 0.12, sink: C.vest === 'rig' ? 0.062 : 0.030 }); m.pad(off(g, 0, -h * 0.20, d * 0.95), 0.196, h * 0.44, 0.036, C.packM, B, { r: 0.018, sub: 3, subY: 2, puff: 0.12, u: 0.3 }); m.pad(off(g, 0, h * 0.24, d * 0.93), 0.150, h * 0.24, 0.022, C.pouchM, B, { r: 0.014, sub: 2, subY: 1 });
    if (q < 2) { m.pad(off(g, 0, h * 0.24, d * 0.93 + 0.022), 0.090, 0.042, 0.003, C.tagM, B, { r: 0.003, sub: 1, subY: 0 }); for (const s of [-1, 1]) { const x = s * 0.086; strap(m, [[-0.46], [-0.2], [0.1], [0.36], [0.47]].map(k => { g(x, k[0] * h, d * (abs(k[0]) > 0.45 ? 0.6 : 1.02) + (k[0] < 0 && abs(x) < 0.098 ? 0.032 : 0)); return [O.x, O.y, O.z]; }), 0.024, 0.005, C.strapM, B, () => [0, 0, 1], 3); if (q === 0) m.box(seat(g, x, h * 0.10, d * 1.06 + 0.004), 0.030, 0.024, 0.009, 0.003, C.polyM, B); }
      m.tube([[0.07, 1.480, 0.215, 0.0055], [0.108, 1.546, 0.120, 0.0055], [0.122, 1.560, 0.010, 0.0055], [0.112, 1.505, -0.100, 0.0055], [0.118, 1.420, -0.176, 0.0055]], 6, C.hoseM, B, { sub: 4 }); if (q === 0) { m.tube([[-0.03, 1.480, 0.205, 0.007], [-0.018, 1.512, 0.198, 0.007], [0.018, 1.512, 0.198, 0.007], [0.03, 1.480, 0.205, 0.007]], 6, C.strapM, B, { sub: 3 }); m.box(T(0.120, 1.405, -0.180, 0.1), 0.014, 0.026, 0.012, 0.003, BLACK, B); } }
  }
  function backPanel(m, C, f) { const B = I.CHE, q = m.q; m.pad(off(f, 0, 0.092, 0.040), 0.150, 0.066, 0.004, C.tagM, B, { r: 0.004, sub: 3, subY: 1 }); m.pad(off(f, 0, -0.072, 0.040), 0.200, 0.190, 0.046, C.pouchM, B, { r: 0.020, sub: 3, subY: 2, puff: 0.2 }); if (q < 2) { m.pad(off(f, 0, -0.030, 0.076), 0.206, 0.095, 0.016, C.pouchM, B, { r: 0.010, sub: 3, subY: 1 }); for (const x of [-0.055, 0.055]) m.box(seat(f, x, -0.082, 0.092), 0.022, 0.030, 0.006, 0.002, C.polyM, B); m.tube([[-0.03, 1.478, 0.170, 0.007], [-0.018, 1.506, 0.166, 0.007], [0.018, 1.506, 0.166, 0.007], [0.03, 1.478, 0.170, 0.007]], 6, C.strapM, B, { sub: 3 }); } }
  function chestRig(m, C) { // lightweight rig over the shirt: H harness and a row of magazines
    const B = I.CHE, q = m.q, zf = y => ZF(y) - 0.006, f = slab(-1, 1.225, zf, 0.27), CR = new Loft([[1.12, 0.166, 0.126, 0.122, 0, 0, 0.86], [1.32, 0.186, 0.130, 0.136, 0, 0, 0.88]]); m.pad(f, 0.318, 0.150, 0.014, C.webM, B, { r: 0.006, sub: 6, subY: 2 }); magRow(m, C, slab(-1, 1.300, zf, 0.27), 3, { d: 0.013, y: -0.078 }); band(m, CR, 1.225, 0.040, 0.005, C.strapM, B, 24);
    for (const s of [-1, 1]) { const p = [[s * 0.125, 1.290, -0.128], [s * 0.118, 1.380, -0.126], [s * 0.106, 1.470, -0.094], [s * 0.103, 1.524, -0.026], [s * 0.095, 1.518, 0.050], [s * 0.060, 1.445, 0.136], [s * 0.020, 1.350, 0.146]]; strap(m, p, 0.052, 0.013, C.vestM, B, c => [s * 0.2, max(0.05, (c[1] - 1.38) * 5), c[2] * 5], q ? 1 : 2); const g = off(slab(-1, 1.225, zf, 0.27), s * 0.160, 0, 0.012); m.pad(g, 0.060, 0.120, 0.034, C.pouchM, B, { r: 0.010, sub: 1, subY: 1, puff: 0.15 }); if (q < 2) m.pad(off(g, 0, 0.040, 0.022), 0.064, 0.044, 0.016, C.pouchM, B, { r: 0.007, sub: 1, subY: 0 }); }
    m.pad(slab(1, 1.340, y => ZB(y) - 0.004, 0.36), 0.120, 0.110, 0.010, C.vestM, B, { r: 0.008, sub: 2, subY: 1 }); m.pad(off(slab(1, 1.340, y => ZB(y) - 0.004, 0.36), 0, 0, 0.010), 0.090, 0.060, 0.003, C.tagM, B, { r: 0.003, sub: 1, subY: 0 }); const h = slab(-1, 1.385, zf, 0.30); m.pad(off(h, 0.046, 0.0, 0.0), 0.092, 0.062, 0.010, C.pouchM, B, { r: 0.007, sub: 2, subY: 1 }); m.pad(off(h, 0.046, 0.004, 0.010), 0.070, 0.040, 0.003, C.tagM, B, { r: 0.003, sub: 1, subY: 0 });
  }

  // ------------------------------------------------------------------ faces
  const HAIR = [[0.060, 0.038, 0.022], [0.018, 0.013, 0.010], [0.155, 0.095, 0.048], [0.012, 0.010, 0.009], [0.045, 0.028, 0.017]];
  function face(m, C) { // bare head; beard 0..1
    const sk = C.skin, hr = C.hair, be = C.beard || 0, c = [0, 0, 0], covered = C.hat !== 'none'; const ys = covered ? HY.filter(y => y < 1.77) : HY;
    headShell(m, ys, 36, 0.62, mat(4, sk, 0.52), { f: C.flat || 1, cap: !covered, col: (x, y, z, a) => {
      const X = abs(x), fr = z < -0.03 ? 1 : 0; let r = sk[0], g = sk[1], b = sk[2]; const lip = fr * (G(x, 0.019) * (G(y - 1.6420, 0.0040) + G(y - 1.6280, 0.0045))); r = lerp(r, sk[0] * 0.78, lip); g = lerp(g, sk[1] * 0.56, lip); b = lerp(b, sk[2] * 0.58, lip); const wm = fr * (0.10 * G(X - 0.045, 0.016) * G(y - 1.668, 0.014) + 0.12 * G(x, 0.012) * G(y - 1.664, 0.009)); r *= 1 + wm; g *= 1 - wm * 0.9; b *= 1 - wm * 0.9;
      const so = fr * 0.32 * G(X - 0.0315, 0.017) * G(y - 1.697, 0.009); r *= 1 - so; g *= 1 - so; b *= 1 - so; const jaw = z > 0.02 ? 0 : smooth(1.660, 1.638, y + 0.35 * max(0, 0.045 - X) * (y > 1.632 ? -0.25 : 0)) * (1 - G(x, 0.019) * smooth(1.622, 1.628, y) * smooth(1.6475, 1.6435, y)); const mu = fr * G(x, 0.024) * G(y - 1.650, 0.0045), st = max(jaw, mu, z > -0.05 && z < 0.02 && y < 1.70 ? 0.8 : 0) * (0.35 + 0.65 * be), sc = z >= 0.02 && y > 1.62 || y > 1.752 ? 0.9 : 0, br = fr * G(y - 1.7180 + (X - 0.03) * 0.10, 0.0032) * smooth(0.008, 0.014, X) * smooth(0.052, 0.044, X) * 0.9, k = min(0.95, max(st, sc, br)); c[0] = lerp(r, hr[0], k); c[1] = lerp(g, hr[1], k); c[2] = lerp(b, hr[2], k); return c; } });
    if (be > 0.5 && m.q < 2) { const mask = (a, y) => { const f = -sin(a), x = abs(cos(a)) * 0.074, no = (noise(a * 11, y * 120, 5) - 0.5) * 0.007, top = 1.6585 - 0.017 * G(f - 0.80, 0.10) + 0.030 * smooth(0.55, 0.12, f) + no; return smooth(-0.001, 0.006, top - y) * smooth(0.80, 1.30, hypot(x / 0.027, (y - 1.6345) / 0.0105) + no * 20) * smooth(-0.02, 0.16, f); }; headShell(m, HY.filter(y => y < 1.6165).concat([1.6185, 1.624, 1.629, 1.6345, 1.640, 1.6455, 1.650, 1.6545, 1.659, 1.665, 1.673, 1.682, 1.692]), 36, 0.55, mat(10, hr, 0.75), { f: 0.62, wob: (a, y) => { const k = mask(a, y); return lerp(-0.010, 0.0040 + 0.0045 * be + (noise(a * 9, y * 90, 3) - 0.5) * 0.004 + 0.006 * be * G(y - 1.592, 0.02) * smooth(0.3, 0.9, -sin(a)), k); }, skip: (a, y) => sin(a) > 0.02 }); }
    eyes(m, C); if (!C.headset && m.q < 2) for (const s of [-1, 1]) { const t = T(s * 0.0735, 1.683, 0.012, 0, s * 0.35, s * -0.10); m.lathe(t.clone().multiply(T(0, 0, 0, 0, 0, s * -PI / 2)), [[0.016, 0], [0.018, 0.006], [0.017, 0.011], [0.012, 0.010], [0.006, 0.005], [0, 0.004]], 12, mat(4, [sk[0] * 1.02, sk[1] * 0.92, sk[2] * 0.92], 0.5), I.HEA, { sx: 1.62, sz: 1 }); }
  }
  function eyes(m, C) { if (m.q > 1) return; for (const s of [-1, 1]) { const x0 = s * 0.0318, y0 = 1.6985; const f = (x, y, d) => { O.x = x0 + x; O.y = y0 + y; facePt(Math.atan2(-0.09, O.x), y0, 0, 0.4); const z = O.z; O.x = x0 + x; O.y = y0 + y; O.z = z + abs(x) * 0.05 + d * -1 - 0.0005; }; m.pad(f, 0.034, 0.0165, 0.0062, mat(9, [C.skin[0] * 0.80, C.skin[1] * 0.74, C.skin[2] * 0.74], 0.5), I.HEA, { r: 0.0085, sub: 3, subY: 2 }); } }
  function balaclava(m, C, slit) { // knitted hood; slit = eye opening
    const wob = (a, y) => (noise(cos(a) * 5, y * 34, sin(a) * 5) - 0.5) * 0.0045 + 0.0024 * fold((y + 0.012 * sin(a * 2)) / 0.021) * smooth(1.63, 1.59, y); if (slit) { face(m, Object.assign({}, C, { beard: 0, headset: true, flat: 0.60 })); }
    headShell(m, HY.filter((y, i) => y < (C.hat === 'none' ? 2 : 1.775) && (i % 2 === 0 || (y > 1.68 && y < 1.73))), 30, 0.5, C.maskM, { f: 0.62, d: 0.0055, wob, cap: C.hat === 'none', skip: slit ? (a, y) => sin(a) < -0.70 && y > 1.6865 && y < 1.7215 : null });
    m.loft(new Loft([[1.512, 0.084, 0.072, 0.080, 0, 0.018, 1], [1.545, 0.069, 0.067, 0.068, 0, 0.016, 1], [1.585, 0.062, 0.062, 0.064, 0, 0.008, 1], [1.622, 0.062, 0.050, 0.068, 0, 0.008, 1]]), [1.512, 1.524, 1.536, 1.548, 1.560, 1.572, 1.585, 1.600, 1.622], C.maskM, skN, { n: 20, a0: BK, fold: (a, y) => 0.0040 * fold((y + 0.012 * sin(a * 2 + 1)) / 0.022) });
  }
  function shemagh(m, C) { // scarf in heavy folds round the neck with a tail on the chest
    const L = new Loft([[1.478, 0.128, 0.104, 0.098, 0, 0.006, 1], [1.505, 0.114, 0.108, 0.094, 0, 0.006, 1], [1.540, 0.096, 0.100, 0.088, 0, 0.004, 1], [1.575, 0.083, 0.090, 0.083, 0, 0.002, 1], [1.598, 0.070, 0.074, 0.074, 0, 0.004, 1]]); m.loft(L, [1.478, 1.487, 1.497, 1.508, 1.519, 1.530, 1.541, 1.552, 1.563, 1.574, 1.585, 1.596], C.scarfM, v => mix2(I.CHE, I.NEC, smooth(1.50, 1.57, v.y)), { n: 28, a0: BK, uR: 0.10, fold: (a, y) => { const n = noise(cos(a) * 2.2, y * 22, sin(a) * 2.2 + 5); return 0.0125 * fold((y + 0.022 * sin(a + 0.6) + 0.008 * sin(a * 3) + n * 0.02) / 0.036, 0.7) + (n - 0.5) * 0.008; }, capT: 0.004 });
    if (m.q < 2) { const f = slab(-1, 1.452, y => 0.128 + 0.045 * smooth(1.49, 1.42, y), 0.20); m.pad(f, 0.165, 0.110, 0.012, C.scarfM, I.CHE, { r: 0.012, sub: 5, subY: 4, w2: y => 0.18 + 0.82 * sat((y + 1) / 1.7), dz: (x, y) => 0.007 * sin(x * 7 + y * 2) * (1 - y * 0.3), u: 0.4 }); }
  }
  function gasmask(m, C) { // full-face respirator: rubber skirt, wide visor, exhale valve, two canisters
    const q = m.q, B = I.HEA, R = mat(7, [0.020, 0.020, 0.022], 0.52); headShell(m, HY.filter((y, i) => y > 1.574 && y < 1.762 && i % 2 === 0), 30, 0.55, R, { f: 0.55, d: 0.0105, skip: a => sin(a) > 0.12 });
    const vis = (x, y, d) => { const a = x / 0.092; O.x = sin(a) * (0.092 + d); O.y = 1.7035 + y; O.z = 0.004 + 0.012 - cos(a) * (0.1065 + d) - y * 0.10; }; m.pad(vis, 0.168, 0.084, 0.012, R, B, { r: 0.007, sub: 5, subY: 2, h2: (x, y) => (y < 0 ? 0.016 * G(x, 0.18) : 0) }); m.pad(off(vis, 0, 0.0015, 0.0105), 0.150, 0.064, 0.004, C.visorM, B, { r: 0.004, sub: 6, subY: 2, h2: (x, y) => (y < 0 ? 0.014 * G(x, 0.18) : 0) });
    const c = T(0, 1.6365, -0.118, PI / 2 - 0.25 + PI, 0, 0); m.lathe(T(0, 1.640, -0.098, -PI / 2 - 0.25), [[0.036, -0.012], [0.035, 0.010], [0.029, 0.022], [0.026, 0.026], [0.025, 0.036], [0.021, 0.039], [0, 0.039]], 18, R, B); if (q === 0) { m.lathe(T(0, 1.640, -0.098, -PI / 2 - 0.25), [[0.017, 0.0385], [0.017, 0.0415], [0.013, 0.0425], [0, 0.0425]], 14, C.polyM, B); for (let i = 0; i < 3; i++) m.box(T(0, 1.650 - i * 0.0085, -0.1415, -0.25), 0.030, 0.0035, 0.005, 0.001, BLACK, B); }
    for (const s of [-1, 1]) { const a = [s * 0.040, 1.632, -0.090], b = [s * 0.098, 1.606, -0.128], t = along(a, b), pr = [[0.020, 0], [0.020, 0.022], [0.032, 0.026], [0.0345, 0.029], [0.0345, 0.052], [0.0325, 0.055], [0.026, 0.056], [0.024, 0.053], [0, 0.053]]; m.lathe(t, pr, 18, C.polyM, B); if (q < 2) m.lathe(t, [[0.0350, 0.034], [0.0358, 0.0345], [0.0358, 0.0435], [0.0350, 0.044]], 18, C.tagM, B); if (q === 0) for (let i = 0; i < 3; i++) m.lathe(t, [[0.021 - i * 0.007, 0.0535], [0.021 - i * 0.007, 0.0555], [0.018 - i * 0.007, 0.0555], [0.018 - i * 0.007, 0.0535]], 14, C.polyM, B); }
    if (q < 2) for (const s of [-1, 1]) for (const y of [1.665, 1.722]) strap(m, [[s * 0.076, y, -0.020], [s * 0.087, y + 0.002, 0.025], [s * 0.066, y + 0.002, 0.082], [s * 0.012, y, 0.111]], 0.015, 0.004, RUB, B, v => [v[0], 0, v[2]], 3);
  }
  function halfmask(m, C) { // moulded lower-face guard
    const q = m.q, B = I.HEA, M = C.guardM; headShell(m, [1.580, 1.590, 1.600, 1.610, 1.620, 1.630, 1.640, 1.650, 1.660, 1.670, 1.678], 28, 0.55, M, { f: 0.42, d: 0.0125, skip: (a, y) => sin(a) > -0.02 || (y > 1.668 && abs(cos(a)) > 0.32) }); if (q === 0) { for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { facePt(FR + s * 0.62, 1.622 + i * 0.0095, 0.0135, 0.4); m.box(T(O.x, O.y, O.z, 0, -s * 0.62), 0.026, 0.0042, 0.004, 0.001, BLACK, B); } facePt(FR, 1.634, 0.014, 0.4); m.box(T(0, 1.636, O.z, 0.05), 0.030, 0.026, 0.008, 0.003, M, B); }
    if (q < 2) for (const s of [-1, 1]) strap(m, [[s * 0.076, 1.650, -0.015], [s * 0.086, 1.660, 0.030], [s * 0.050, 1.668, 0.092], [0, 1.670, 0.104]], 0.018, 0.004, C.strapM, B, v => [v[0], 0, v[2]], 3);
  }
  const wrapF = (R, y0, z0) => (x, y, d) => { const a = x / R; O.x = sin(a) * (R + d); O.y = y0 + y; O.z = z0 - cos(a) * (R * 1.14 + d); };
  function shades(m, C) { const q = m.q, B = I.HEA, f = wrapF(0.084, 1.7005, -0.0125), notch = (x, y) => (y < 0 ? 0.0200 * G(x, 0.13) - 0.0030 * G(abs(x) - 0.42, 0.16) + 0.0150 * smooth(0.55, 1.0, abs(x)) * -y : -0.0050 * x * x - 0.0015 * G(x, 0.12)); m.pad(f, 0.146, 0.043, 0.0050, C.lensM, B, { r: 0.009, sub: q === 0 ? 11 : 6, subY: 2, h2: notch, sink: -0.001 }); if (q < 2) { m.pad(off(f, 0, 0.0205, 0.0005), 0.152, 0.007, 0.0045, BLACK, B, { r: 0.002, sub: 7, subY: 0, h2: x => -0.0035 * x * x }); for (const s of [-1, 1]) m.tube([[s * 0.0790, 1.714, -0.058, 0.0022, 0.0045], [s * 0.0835, 1.711, -0.020, 0.0020, 0.0040], [s * 0.0830, 1.704, 0.018, 0.0020, 0.0035]], 6, BLACK, B, { up: [0, 1, 0], sub: 2 }); } }
  function goggles(m, C, up) { // ballistic goggles, worn or pushed up onto the helmet
    const q = m.q, B = I.HEA, y0 = up ? 1.792 : 1.7015, z0 = up ? -0.036 : -0.016, R = up ? 0.098 : 0.088, tl = up ? 0.55 : 0, f0 = wrapF(R, y0, z0), f = (x, y, d) => { f0(x, y, d); O.z += y * tl; O.y -= up ? d * 0.45 : 0; }, no = (x, y) => (y < 0 ? 0.014 * G(x, 0.16) : 0); m.pad(f, 0.172, 0.082, 0.023, C.goggM, B, { r: 0.010, sub: q === 0 ? 6 : 5, subY: 2, h2: no }); m.pad(off(f, 0, 0.001, 0.0205), 0.150, 0.060, 0.006, C.lens2M, B, { r: 0.006, sub: q === 0 ? 6 : 4, subY: 2, h2: no });
    if (q === 0) for (const x of [-0.05, 0, 0.05]) m.pad(off(f, x, 0.035, 0.0225), 0.022, 0.005, 0.002, BLACK, B, { r: 0.002, sub: 0, subY: 0 }); const S = up ? HELM : null; m.grid(q === 0 ? 19 : 11, 2, (i, j) => { const n = q === 0 ? 18 : 10, a = lerp(-0.42, PI + 0.42, i / n), d = 0.004, yy = y0 + (j - 0.5) * 0.028; if (up) { helmPt(a, 0, 0.004); const e = Math.asin(clamp((yy - HC[1]) / HRY, -1, 1)); helmP2(a, e, d); } else if (C.hat === 'helmet') { const e = Math.asin(clamp((yy + 0.012 + 0.03 * sin(max(0, a)) - HC[1]) / HRY, -1, 1)); if (abs(cos(a)) > 0.75) { HEAD.pt(a, yy, 0.020); O.x += sign(O.x) * 0.012; } else helmP2(a, e, d); } else HEAD.pt(a, yy, 0.012); O.u = a * 0.11; O.v = j * 0.028; O.e = 1; }, C.strapM, B, {});
  }

  // ------------------------------------------------------------------ helmets and hats
  const HC = [0, 1.742, 0.010], HRX = 0.1235, HRF = 0.146, HRB = 0.146, HRY = 0.114, HELM = 1;
  function helmP2(a, e, d) { const c = cos(a), s = sin(a), rz = s < 0 ? HRF : HRB, ce = cos(e), se = sin(e), x = c * ce, z = s * ce, nx = x / HRX, ny = se / HRY, nz = z / rz, l = hypot(nx, ny, nz) || 1; O.x = HC[0] + RG._.pw(c, 0.94) * ce * HRX + nx / l * d; O.y = HC[1] + se * HRY + ny / l * d; O.z = HC[2] + RG._.pw(s, 0.94) * ce * rz + nz / l * d; }
  function helmPt(a, t, d) { helmP2(a, lerp(0.2, PI / 2, t), d); }
  const rimY = (a, hi) => { const f = -sin(a), s = abs(cos(a)); return f > 0 ? lerp(hi ? 1.752 : 1.700, 1.7365, smooth(0.10, 0.80, f)) : lerp(hi ? 1.752 : 1.700, 1.664, smooth(0.12, 0.75, -f)); };
  function helmet(m, C) {
    const q = m.q, B = I.HEA, n = q === 0 ? 26 : q === 1 ? 16 : 10, R = q === 0 ? 7 : q === 1 ? 5 : 3, M = C.helmM, hi = C.hiCut !== false, eb = a => Math.asin(clamp((rimY(a, hi) - HC[1]) / HRY, -0.95, 0.95)), cv = M.k === 1 ? 0.0024 : 0;
    m.grid(n + 1, R + 1 + 3, (i, j) => { const a = BK + (i % n) / n * PI * 2, e0 = eb(a); if (j < 3) { const k = [[0.86, -0.004], [0.965, -0.007], [1.028, -0.0035]][j]; helmP2(a, e0, 0); O.x *= k[0]; O.z = HC[2] + (O.z - HC[2]) * k[0]; O.y += k[1]; } else { const t = (j - 3) / R; helmP2(a, lerp(e0, PI / 2, t), cv ? (noise(cos(a) * 4 * (1 - t) + 9, t * 7, sin(a) * 4 * (1 - t)) - 0.5) * cv * 2 : 0); } O.u = a * 0.12; O.v = j < 3 ? 0 : (j - 3) / R * 0.19; O.c = j < 2 ? BLACK.c : j === 2 ? C.strapM.c : null; }, M, B, { closed: true });
    const hm = (a0, e0) => (x, y, d) => helmP2(a0 + x / (0.13 * cos(e0)), e0 + y / 0.128, d);
    if (q < 2) {
      m.pad(hm(FR, 0.44), 0.052, 0.050, 0.010, BLACK, B, { r: 0.006, sub: 1, subY: 1, w2: y => 1 - 0.18 * y }); if (q === 0) { m.pad(off(hm(FR, 0.44), 0, 0, 0.010), 0.026, 0.026, 0.004, STEEL, B, { r: 0.003, sub: 0, subY: 0 }); m.pad(off(hm(FR, 0.44), 0, -0.003, 0.013), 0.012, 0.014, 0.003, BLACK, B, { r: 0.002, sub: 0, subY: 0 }); }
      for (const s of [-1, 1]) { const a = s > 0 ? -0.06 : PI + 0.06; if (hi) { m.pad(hm(a, 0.225), 0.140, 0.026, 0.009, BLACK, B, { r: 0.004, sub: 3, subY: 0, dz: x => 0 }); if (q === 0) { m.pad(off(hm(a, 0.225), 0, 0, 0.008), 0.124, 0.007, 0.0045, BLACK, B, { r: 0.002, sub: 3, subY: 0 }); for (const x of [-0.05, 0.05]) m.pad(off(hm(a, 0.225), x, 0, 0.008), 0.010, 0.010, 0.004, STEEL, B, { r: 0.002, sub: 0, subY: 0 }); } } m.pad(hm(s > 0 ? 0.55 : PI - 0.55, 0.66), 0.070, 0.050, 0.0035, C.velcM, B, { r: 0.003, sub: 2, subY: 1 }); }
      m.pad(hm(FR, 0.98), 0.062, 0.040, 0.0035, C.tagM, B, { r: 0.003, sub: 2, subY: 1 }); m.pad(hm(BK, 0.66), 0.110, 0.052, 0.0035, C.velcM, B, { r: 0.003, sub: 3, subY: 1 }); m.pad(off(hm(BK, 0.66), 0, 0, 0.003), 0.066, 0.034, 0.003, C.tagM, B, { r: 0.003, sub: 2, subY: 0 }); if (C.batt) { m.pad(hm(BK, 0.13), 0.086, 0.046, 0.026, C.polyM, B, { r: 0.008, sub: 2, subY: 1 }); if (q === 0) m.pad(hm(BK, 0.93), 0.030, 0.034, 0.020, C.polyM, B, { r: 0.007, sub: 1, subY: 1, puff: 0.2 }); }
      // retention straps
      for (const s of [-1, 1]) { const x = s * 0.092; strap(m, [[s * 0.103, 1.748, -0.052], [s * 0.088, 1.705, -0.046], [s * 0.078, 1.655, -0.032]], 0.016, 0.0035, C.strapM, B, () => [s, 0, 0], 2); strap(m, [[s * 0.100, 1.720, 0.070], [s * 0.088, 1.695, 0.044], [s * 0.078, 1.655, -0.030]], 0.016, 0.0035, C.strapM, B, () => [s, 0, 0.3], 2); strap(m, [[s * 0.078, 1.658, -0.031], [s * 0.066, 1.618, -0.048], [s * 0.040, 1.586, -0.070], [0, 1.5765, -0.086]], 0.017, 0.004, C.strapM, B, v => [v[0], (v[1] - 1.66) * 1.2, v[2] * 0.6], 3); if (q === 0) m.box(T(s * 0.0795, 1.655, -0.031, 0, s * 0.3), 0.006, 0.020, 0.018, 0.002, BLACK, B); }
      if (C.lampSide) { const t = seat(hm(C.lampSide > 0 ? -0.62 : PI + 0.62, 0.21), 0, 0, 0.018); m.lathe(t.clone().multiply(T(0, 0, 0, 0, 0, PI / 2)).multiply(T(0, -0.022, 0)), [[0, 0], [0.0095, 0], [0.0095, 0.030], [0.012, 0.034], [0.012, 0.046], [0.010, 0.047], [0, 0.045]], 10, BLACK, B); }
      if (C.nvg) nvg(m, C);
    }
  }
  function nvg(m, C) { // binocular night vision, flipped up
    const B = I.HEA, q = m.q; m.box(T(0, 1.812, -0.150, 0.35), 0.022, 0.034, 0.030, 0.004, BLACK, B); m.box(T(0, 1.838, -0.162, 0.2), 0.074, 0.014, 0.020, 0.004, BLACK, B); for (const s of [-1, 1]) { const t = T(s * 0.033, 1.846, -0.150, -0.95); m.lathe(t, [[0, -0.034], [0.0165, -0.034], [0.0175, -0.028], [0.0175, -0.002], [0.0150, 0.002], [0.0150, 0.026], [0.0195, 0.030], [0.0195, 0.046], [0.0170, 0.047], [0.0165, 0.043]], 14, BLACK, B); m.lathe(t, [[0.0165, 0.0425], [0.010, 0.0445], [0, 0.0450]].reverse().map(v => v).reverse(), 14, C.lensM, B); }
  }
  function headset(m, C) { const q = m.q, B = I.HEA; for (const s of [-1, 1]) { const t = T(s * 0.079, 1.690, 0.014, 0, 0, s * -PI / 2 + s * 0.10); m.lathe(t, [[0.036, 0], [0.038, 0.005], [0.037, 0.012], [0.034, 0.014], [0.0335, 0.026], [0.029, 0.033], [0.016, 0.036], [0, 0.036]], 16, C.earM, B, { sx: 1.18, sz: 0.94 }); if (q === 0) { m.box(T(s * 0.1155, 1.690, 0.014, 0, 0, s * 0.10), 0.005, 0.036, 0.024, 0.002, BLACK, B); m.tube([[s * 0.104, 1.722, 0.020, 0.003], [s * 0.108, 1.742, 0.012, 0.003], [s * 0.106, 1.756, 0.0, 0.003]], 5, BLACK, B, { sub: 2 }); } }
    if (q < 2) { m.tube([[-0.103, 1.672, -0.012, 0.0028], [-0.092, 1.644, -0.062, 0.0028], [-0.060, 1.628, -0.104, 0.0028], [-0.030, 1.630, -0.121, 0.0030]], 6, BLACK, B, { sub: 3 }); m.tube([[-0.034, 1.6295, -0.1190, 0.0062], [-0.020, 1.6310, -0.1245, 0.0070], [-0.010, 1.6315, -0.1255, 0.0055]], 8, mat(5, [0.012, 0.012, 0.013], 0.95), B, { sub: 1 }); if (C.hat !== 'helmet') { strap(m, [[0.1015, 1.715, 0.014], [0.0935, 1.765, 0.012], [0.0700, 1.8085, 0.010], [0.038, 1.8300, 0.010], [0, 1.8365, 0.010], [-0.038, 1.8300, 0.010], [-0.0700, 1.8085, 0.010], [-0.0935, 1.765, 0.012], [-0.1015, 1.715, 0.014]], 0.024, 0.008, BLACK, B, v => [v[0], v[1] - 1.72, 0], 4); } } }
  const HAT = new Loft([[1.728, 0.0850, 0.1085, 0.1050, 0, 0.004, 0.93], [1.750, 0.0855, 0.1085, 0.1055, 0, 0.004, 0.94], [1.780, 0.0810, 0.0990, 0.0990, 0, 0.004, 0.98], [1.806, 0.0640, 0.0760, 0.0770, 0, 0.004, 1], [1.822, 0.0400, 0.0480, 0.0480, 0, 0.004, 1]]);
  function cap(m, C) { const q = m.q, B = I.HEA; m.loft(HAT, [1.728, 1.736, 1.748, 1.762, 1.778, 1.794, 1.808, 1.820], C.hatM, B, { n: 26, a0: BK, capT: 0.007, uR: 0.095, post: (a, y) => { if (sin(a) > 0) O.y -= 0; } }); const f = (x, y, d) => { const a = x / 0.088, r = 0.108 + (y + 0.036); O.x = sin(a) * r * 0.80; O.z = 0.004 - cos(a) * r; O.y = 1.7400 - (y + 0.036) * 0.30 - x * x * 3.4 + d; }; m.pad(f, 0.168, 0.074, 0.005, C.hatM, B, { r: 0.006, sub: 6, subY: 2, w2: y => 1 - 0.26 * sat(y), v: 0.7 }); const g = (x, y, d) => { f(x, y, -d); }; m.pad(g, 0.168, 0.074, 0.001, C.vest2M, B, { r: 0.006, sub: 6, subY: 2, w2: y => 1 - 0.26 * sat(y) }); if (q < 2) { m.pad(off(HAT.map(FR, 1.768, 0.001), 0, 0, 0), 0.066, 0.036, 0.003, C.tagM, B, { r: 0.003, sub: 2, subY: 1 }); m.lathe(T(0, 1.8265, 0.004), [[0.006, 0], [0.005, 0.003], [0, 0.004]], 8, C.hatM, B); } }
  function boonie(m, C) { const B = I.HEA; m.loft(HAT, [1.728, 1.740, 1.754, 1.770, 1.786, 1.800, 1.813, 1.822], C.hatM, B, { n: 26, a0: BK, capT: 0.005, d: 0.003, uR: 0.095, fold: (a, y) => 0.003 * fold((a * 0.095 + y) / 0.05) * smooth(1.75, 1.80, y) }); const n = m.q === 0 ? 30 : m.q === 1 ? 18 : 10, w = m.q === 0 ? [[0, 0], [0.25, 0], [0.6, 0], [0.95, 0], [1, 0.0025], [0.95, 0.005], [0.5, 0.005], [0, 0.005]] : [[0, 0], [1, 0.001], [0, 0.005]]; m.grid(n + 1, w.length, (i, j) => { const a = BK + (i % n) / n * PI * 2, k = w[j][0]; HAT.pt(a, 1.735, 0.002 + k * 0.062); O.y = 1.738 + w[j][1] - k * k * (0.020 + 0.010 * sin(a * 2 + 0.7) + 0.006 * sin(a * 5) + 0.010 * -sin(a)); O.u = a * 0.13; O.v = k * 0.06; }, C.hatM, B, { closed: true }); band(m, HAT, 1.752, 0.016, 0.006, C.strapM, B, 26); if (m.q < 2) for (const s of [-1, 1]) strap(m, [[s * 0.080, 1.728, -0.012], [s * 0.074, 1.660, -0.030], [s * 0.040, 1.588, -0.066], [0, 1.570, -0.078]], 0.005, 0.004, C.strapM, B, v => [v[0], 0, v[2]], 3); }
  function beanie(m, C) { const B = I.HEA; m.loft(HAT, [1.722, 1.730, 1.742, 1.756, 1.770, 1.784, 1.798, 1.811, 1.822], C.hatM, B, { n: 28, a0: BK, capT: 0.012, d: 0.001, uR: 0.095, fold: (a, y) => (noise(a * 3, y * 40, 2) - 0.5) * 0.006 }); band(m, HAT, 1.744, 0.046, 0.008, C.hatM, B, 28); if (m.q < 2) m.pad(HAT.map(FR, 1.744, 0.009), 0.040, 0.026, 0.003, C.tagM, B, { r: 0.003, sub: 1, subY: 0 }); }
  function hood(m, C) { // jacket hood pulled up, open at the front
    const q = m.q, B = I.HEA, L = new Loft([[1.520, 0.128, 0.098, 0.112, 0, 0.020, 1], [1.560, 0.104, 0.098, 0.112, 0, 0.016, 1], [1.620, 0.100, 0.108, 0.120, 0, 0.012, 0.95], [1.690, 0.103, 0.116, 0.126, 0, 0.012, 0.92], [1.750, 0.101, 0.118, 0.124, 0, 0.012, 0.94], [1.795, 0.086, 0.106, 0.110, 0, 0.012, 1], [1.830, 0.052, 0.076, 0.074, 0, 0.010, 1]]), ys = [1.520, 1.535, 1.550, 1.567, 1.585, 1.605, 1.628, 1.652, 1.677, 1.702, 1.726, 1.748, 1.768, 1.787, 1.804, 1.818, 1.830], n = q === 0 ? 30 : q === 1 ? 18 : 10, Y = q ? ys.filter((v, i) => i % (q === 1 ? 2 : 4) === 0) : ys, open = y => 0.98 * sqrt(sat(1 - pow((y - 1.672) / 0.112, 2)));
    for (const k of [0, 1]) m.grid(n + 1, Y.length + 1, (i, j) => { const y = Y[min(j, Y.length - 1)], o = open(y), a = FR + o + (2 * PI - 2 * o) * i / n, e = min(i, n - i) / n, d = 0.007 * fold((y * 0.8 + 0.05 * sin(a * 2) + noise(cos(a) * 2, y * 12, sin(a) * 2) * 0.05) / 0.042) * (0.4 + 0.6 * sat(sin(a) + 0.6)) + (o > 0.05 ? 0.012 * G(e, 0.03) : 0) - k * 0.007; L.pt(a, y, d); if (j === Y.length) { O.x = 0; O.y = y + 0.012 - k * 0.006; O.z = 0.004; } O.u = a * 0.11; O.v = y; if (k) O.c = [0.010, 0.010, 0.011]; }, C.hoodM, skN, { flip: !!k });
  }

  // ------------------------------------------------------------------ juggernaut: bomb-suit collar, steel plates, sealed helmet
  function heavyKit(m, C) {
    const q = m.q, B = I.CHE, P = C.plateM, v = C.vestM, E = C.edgeM, front = slab(-1, 1.275, y => ZF(y) + 0.004, 0.24), back = slab(1, 1.290, y => ZB(y) + 0.004, 0.26);
    m.pad(front, 0.360, 0.420, 0.060, v, B, { r: 0.024, sub: 6, subY: 6, w2: y => 1 - 0.24 * smooth(0.3, 1, y) }); m.pad(off(front, 0, 0.040, 0.056), 0.300, 0.250, 0.022, P, B, { r: 0.012, sub: 6, subY: 4, puff: 0.35, w2: y => 1 - 0.24 * smooth(0.1, 1, y) + 0.04 * y }); m.pad(off(front, 0, -0.130, 0.056), 0.280, 0.074, 0.020, P, B, { r: 0.010, sub: 5, subY: 1, puff: 0.3 }); if (q < 2) { m.pad(off(front, 0, -0.068, 0.076), 0.250, 0.012, 0.006, E, B, { r: 0.003, sub: 5, subY: 0 }); m.pad(off(front, 0.062, 0.090, 0.082), 0.100, 0.052, 0.003, C.tagM, B, { r: 0.003, sub: 2, subY: 0 }); if (q === 0) for (const x of [-0.128, 0.128]) for (const y of [-0.055, 0.050, 0.125]) m.lathe(seat(front, x * (y > 0.1 ? 0.86 : 1), y, 0.078).multiply(T(0, 0, 0, PI / 2)), [[0.007, 0], [0.007, 0.003], [0.005, 0.005], [0, 0.005]], 8, STEEL, B); }
    m.pad(back, 0.370, 0.440, 0.066, v, B, { r: 0.026, sub: 6, subY: 6, w2: y => 1 - 0.2 * smooth(0.3, 1, y) }); m.pad(off(back, 0, -0.020, 0.060), 0.290, 0.330, 0.036, P, B, { r: 0.014, sub: 5, subY: 4, puff: 0.25 }); m.pad(off(back, 0, 0.060, 0.095), 0.170, 0.074, 0.003, C.tagM, B, { r: 0.004, sub: 3, subY: 1 });
    const CM = new Loft([[1.07, 0.186, 0.140, 0.140, 0, 0, 0.84], [1.20, 0.196, 0.142, 0.146, 0, 0, 0.84], [1.33, 0.210, 0.142, 0.150, 0, 0, 0.86]]); for (const s of [-1, 1]) { const a = s > 0 ? 0 : PI; m.pad(CM.map(a, 1.195), 0.260, 0.235, 0.026, v, B, { r: 0.012, sub: 5, subY: 3 }); m.pad(CM.map(a, 1.190, 0.022), 0.150, 0.170, 0.016, P, B, { r: 0.010, sub: 3, subY: 2, puff: 0.2 }); if (q < 2) for (const y of [1.13, 1.25]) m.pad(CM.map(a, y, 0.037), 0.240, 0.022, 0.004, C.strapM, B, { r: 0.003, sub: 4, subY: 0 }); }
    // collar: open at the front so the gun still finds the shoulder
    const CO = new Loft([[1.465, 0.190, 0.120, 0.146, 0, 0.012, 0.95], [1.510, 0.160, 0.124, 0.142, 0, 0.012, 1], [1.560, 0.138, 0.128, 0.138, 0, 0.010, 1], [1.612, 0.136, 0.134, 0.142, 0, 0.010, 1]]), cy = [[1.465, 0.012], [1.490, 0.018], [1.520, 0.018], [1.555, 0.016], [1.590, 0.016], [1.608, 0.012], [1.614, 0], [1.606, -0.012], [1.570, -0.014], [1.530, -0.012]], n = q === 0 ? 30 : 16; m.grid(n + 1, cy.length, (i, j) => { const a = BK + (i % n) / n * 2 * PI, k = cy[j], lo = smooth(0.35, 0.95, -sin(a)) * 0.040; CO.pt(a, k[0], k[1]); O.y = 1.465 + (k[0] - 1.465) * (1 - lo / 0.149); O.u = a * 0.14; O.v = k[0]; O.e = abs(k[0] - 1.608) + 0.004; }, v, B, { closed: true });
    // sealed helmet with a visor slit
    const H = I.HEA, hx = 0.128, hf = 0.150, hb = 0.150, hy = 0.158, C0 = [0, 1.700, 0.008], N = q === 0 ? 32 : q === 1 ? 18 : 10, R = q === 0 ? 14 : q === 1 ? 8 : 5, HP = (a, e, d) => { const c = cos(a), s = sin(a), ce = pow(max(0, cos(e)), 0.72), se = sin(e), rz = s < 0 ? hf : hb; O.x = C0[0] + RG._.pw(c, 0.90) * ce * (hx + d); O.y = C0[1] + se * (hy + d); O.z = C0[2] + RG._.pw(s, 0.90) * ce * (rz + d); }, hm = (a0, e0) => (x, y, d) => HP(a0 + x / (0.135 * cos(e0)), e0 + y / 0.15, d);
    m.grid(N + 1, R + 1, (i, j) => { const a = BK + (i % N) / N * 2 * PI, e = lerp(-0.86, PI / 2, j / R); HP(a, e, 0); O.u = a * 0.13; O.v = O.y; }, P, H, { closed: true }); m.pad(hm(FR, 0.04), 0.230, 0.150, 0.020, P, H, { r: 0.010, sub: 7, subY: 3, w2: y => 1 - 0.12 * smooth(0, -1, y) }); m.pad(off(hm(FR, 0.04), 0, 0.022, 0.0185), 0.176, 0.036, 0.004, C.visorM, H, { r: 0.004, sub: 7, subY: 1 }); if (q < 2) { m.pad(off(hm(FR, 0.04), 0, 0.045, 0.018), 0.196, 0.010, 0.009, E, H, { r: 0.003, sub: 7, subY: 0 }); m.pad(off(hm(FR, 0.04), 0, -0.001, 0.018), 0.196, 0.008, 0.008, E, H, { r: 0.003, sub: 7, subY: 0 }); m.pad(hm(FR, 0.86), 0.040, 0.130, 0.006, C.tagM, H, { r: 0.003, sub: 1, subY: 4 }); if (q === 0) { for (const s of [-1, 1]) for (let i = 0; i < 4; i++) m.pad(off(hm(FR, 0.04), s * 0.046, -0.022 - i * 0.010, 0.019), 0.034, 0.004, 0.002, BLACK, H, { r: 0.0015, sub: 1, subY: 0 }); for (const s of [-1, 1]) m.lathe(seat(hm(s > 0 ? -0.25 : PI + 0.25, 0.16), 0, 0, 0.004).multiply(T(0, 0, 0, PI / 2)), [[0.018, 0], [0.018, 0.014], [0.014, 0.018], [0, 0.018]], 12, STEEL, H); } }
    for (const s of [-1, 1]) { // limbs
      const K = SIDE[s], a = s > 0 ? 0 : PI, A = ARMS[s], L = LEGS[s]; m.pad(A.map(a, 1.432, 0.012), 0.205, 0.180, 0.030, v, K.UA, { r: 0.022, sub: 5, subY: 4, puff: 0.35 }); m.pad(A.map(a, 1.428, 0.040), 0.165, 0.150, 0.020, P, K.UA, { r: 0.014, sub: 4, subY: 3, puff: 0.6 }); if (q < 2) { m.pad(A.map(a, 1.364, 0.057), 0.136, 0.012, 0.006, E, K.UA, { r: 0.003, sub: 4, subY: 0 }); m.pad(A.map(a, 1.440, 0.0735), 0.060, 0.048, 0.003, C.tagM, K.UA, { r: 0.003, sub: 2, subY: 0 }); } m.pad(A.map(a, 1.286, 0.008), 0.170, 0.070, 0.018, v, K.UA, { r: 0.012, sub: 4, subY: 1 });
      m.pad(A.map(a + s * 0.5, 1.045, 0.004), 0.130, 0.165, 0.018, P, K.LA, { r: 0.010, sub: 4, subY: 3, puff: 0.2 }); if (q < 2) for (const y of [0.985, 1.095]) band(m, A, y, 0.020, 0.007, C.strapM, K.LA, 14);
      m.pad(L.map(FR + s * 0.42, 0.745, 0.004), 0.190, 0.270, 0.028, v, K.TH, { r: 0.016, sub: 5, subY: 4 }); m.pad(L.map(FR + s * 0.42, 0.740, 0.030), 0.155, 0.215, 0.014, P, K.TH, { r: 0.012, sub: 4, subY: 3, puff: 0.3 }); if (q < 2) for (const y of [0.665, 0.800]) band(m, L, y, 0.026, 0.007, C.strapM, K.TH, 18);
      m.pad(L.map(FR, 0.325, 0.004), 0.130, 0.225, 0.024, P, K.SH, { r: 0.014, sub: 4, subY: 4, puff: 0.3, w2: y => 1 + 0.10 * y }); if (q < 2) for (const y of [0.270, 0.375]) band(m, L, y, 0.022, 0.007, C.strapM, K.SH, 16);
    }
    m.pad((x, y, d) => { const a = x / 0.20; O.x = sin(a) * (0.20 + d); O.y = 0.885 + y; O.z = 0.055 - cos(a) * (0.185 + d) - (y < 0 ? y * 0.05 : 0); }, 0.150, 0.210, 0.022, v, I.PEL, { r: 0.012, sub: 4, subY: 3, w2: y => 0.86 + 0.14 * y }); m.pad((x, y, d) => { const a = x / 0.20; O.x = sin(a) * (0.20 + d); O.y = 0.885 + y; O.z = 0.035 - cos(a) * (0.185 + d) - (y < 0 ? y * 0.05 : 0); }, 0.110, 0.150, 0.012, P, I.PEL, { r: 0.010, sub: 3, subY: 2, puff: 0.3 });
    for (const s of [-1, 0, 1]) { const g = off(front, s * 0.092, -0.128, 0.074); m.pad(g, 0.080, 0.092, 0.036, C.pouchM, B, { r: 0.010, sub: 1, subY: 1, puff: 0.15 }); if (q < 2) m.pad(off(g, 0, 0.028, 0.024), 0.085, 0.040, 0.018, C.pouchM, B, { r: 0.008, sub: 1, subY: 0 }); }
  }

  // ------------------------------------------------------------------ variants
  const V = [[
    { hat: 'helmet', helm: 'cover', face: 'bare', beard: 0.35, eyes: 'shades', headset: 1, vest: 'pc', pack: 1, radio: 1, skin: 0, batt: 1, knees: 1, sideR: 1, knuckle: 1, watch: 1 },
    { hat: 'helmet', helm: 'paint', face: 'bare', beard: 0.15, eyes: 'gogglesUp', scarf: 1, vest: 'pc', skin: 2, hiCut: false, knees: 1, elbows: 1, shades: 1, watch: 1, vest2: 1 },
    { hat: 'cap', face: 'bare', beard: 0.95, eyes: 'shades', headset: 1, vest: 'pc', skin: 4, rolled: 1, belt: 'light', knees: 1, watch: 1, vest2: 1, sideR: 0 },
    { hat: 'boonie', face: 'mask', eyes: 'shades', vest: 'rig', pack: 1, skin: 1, scarf: 0, belt: 'full', knees: 0, plainShirt: 1 },
    { hat: 'helmet', helm: 'cover', face: 'half', eyes: 'goggles', headset: 1, vest: 'pc', pack: 2, skin: 3, batt: 1, nvg: 0, knees: 1, elbows: 1, sideR: 1, knuckle: 1, lampSide: 1 },
    { hat: 'helmet', helm: 'paint', face: 'bare', beard: 0.7, eyes: 'shades', headset: 1, nvg: 1, vest: 'pc', skin: 3, batt: 1, knees: 1, sideR: 1, plainShirt: 1, knuckle: 1, lampSide: -1 }
  ], [
    { hat: 'helmet', helm: 'paint', face: 'bala', eyes: 'goggles', headset: 1, vest: 'pc', batt: 1, knees: 1, elbows: 1, sideR: 1, knuckle: 1, skin: 0 },
    { hat: 'helmet', helm: 'paint', face: 'gas', vest: 'pc', pack: 1, knees: 1, elbows: 1, hiCut: false, sideR: 1, knuckle: 1, skin: 0, plainShirt: 1 },
    { hat: 'beanie', face: 'slit', headset: 1, eyes: 'none', vest: 'rig', belt: 'full', skin: 2, knees: 1, watch: 1 },
    { hat: 'hood', face: 'half', eyes: 'goggles', vest: 'pc', pack: 1, knees: 1, skin: 0, plainShirt: 1, sideR: 0 },
    { hat: 'helmet', helm: 'cover', face: 'half', eyes: 'shades', headset: 1, nvg: 1, vest: 'pc', batt: 1, knees: 1, sideR: 1, knuckle: 1, skin: 4, lampSide: 1 },
    { hat: 'cap', face: 'bala', eyes: 'shades', headset: 1, vest: 'pc', pack: 2, knees: 1, elbows: 1, skin: 1, plainShirt: 1, vest2: 1 }
  ]];
  const NV = 6, NH = 2, mod = (a, n) => ((a | 0) % n + n) % n, keyOf = (team, v) => (v >= 100 ? 'h' + mod(v - 100, NH) : 'v' + mod(v, NV)) + '_' + (team ? 1 : 0), cache = {};
  function config(team, v) {
    const t = TEAM[team], heavy = v >= 100, k = heavy ? mod(v - 100, NH) : mod(v, NV), C = Object.assign({}, heavy ? { hat: 'sealed', face: 'none', vest: 'heavy', heavy: true, knees: 1, elbows: 1, belt: 'full', skin: 0, plainShirt: 1, knuckle: 1 } : V[team][k]);
    const nyl = (c, r) => mat(2, c, r || 0.88); C.skin = SKINS[C.skin || 0]; C.hair = HAIR[k % 5]; C.shirtM = mat(1, C.plainShirt ? (team ? [0.66, 0.66, 0.68] : [0.86, 0.80, 0.68]) : [1, 1, 1], 0.93); C.sleeveM = C.shirtM;
    const v1 = C.vest2 ? t.vest2 : t.vest; C.vestM = nyl(v1); C.vest2M = nyl(C.vest2 ? t.vest : t.vest2); C.webM = mat(3, C.vest2 ? t.vest2.map(x => x * 1.05) : t.web, 0.86); C.pouchM = nyl(C.vest2 ? t.vest2.map(x => x * 1.12) : t.pouch); C.packM = nyl(k % 2 ? t.vest2 : t.vest); C.strapM = nyl(t.strap, 0.9); C.tagM = mat(8, t.tag, 0.75); C.medM = mat(8, team ? [0.45, 0.02, 0.015] : [0.50, 0.03, 0.02], 0.75); C.tqM = nyl(team ? [0.30, 0.030, 0.018] : [0.030, 0.030, 0.032]);
    C.helmM = C.helm === 'cover' ? mat(1, team ? [0.9, 0.9, 0.92] : [1, 0.97, 0.92], 0.92) : mat(0, t.helm, 0.62); C.velcM = mat(5, t.vest.map(x => x * 0.72), 0.95); C.polyM = mat(0, team ? [0.020, 0.020, 0.022] : [0.120, 0.090, 0.056], 0.58); C.padM = mat(0, t.pad, 0.62); C.gloveM = nyl(t.glove, 0.8); C.palmM = mat(7, t.palm, 0.7); C.knuckleM = mat(0, team ? [0.016, 0.016, 0.018] : [0.072, 0.056, 0.038], 0.5); C.bootM = mat(7, t.boot, 0.70); C.boot2 = t.boot.map(x => x * 0.72); C.boot2M = mat(2, C.boot2, 0.85); C.soleM = mat(7, t.sole, 0.85); C.laceM = mat(2, team ? [0.040, 0.038, 0.037] : [0.215, 0.160, 0.100], 0.85);
    C.maskM = mat(5, t.mask, 0.95); C.neckM = C.face === 'bare' || C.face === 'half' && C.hat !== 'hood' ? mat(4, C.skin, 0.55) : C.maskM; C.guardM = mat(0, team ? [0.024, 0.024, 0.027] : [0.130, 0.100, 0.062], 0.55); C.scarfM = mat(5, team ? [0.055, 0.020, 0.018] : [0.255, 0.205, 0.135], 0.95); C.hatM = C.hat === 'beanie' ? mat(5, team ? [0.028, 0.028, 0.031] : t.mask, 0.95) : C.hat === 'boonie' ? mat(1, [1, 1, 1], 0.93) : nyl(team ? [0.024, 0.024, 0.027] : [0.150, 0.122, 0.078], 0.92); C.hoodM = mat(1, [0.72, 0.72, 0.75], 0.94); C.earM = mat(0, team ? [0.022, 0.022, 0.024] : [0.090, 0.088, 0.058], 0.6); C.goggM = mat(7, team ? [0.018, 0.018, 0.020] : [0.105, 0.082, 0.052], 0.62); C.lensM = mat(6, team ? [0.030, 0.034, 0.042] : [0.060, 0.042, 0.022], 0.07, 0.35); C.lens2M = mat(6, team ? [0.16, 0.030, 0.012] : [0.030, 0.026, 0.020], 0.09, 0.65); C.visorM = mat(6, team ? [0.055, 0.016, 0.010] : [0.020, 0.024, 0.028], 0.08, 0.6); C.hoseM = nyl(t.strap, 0.7); C.fragM = mat(0, [0.060, 0.070, 0.040], 0.55); C.plateM = mat(0, team ? (k ? [0.030, 0.031, 0.034] : [0.062, 0.062, 0.066]) : [0.165, 0.130, 0.085], 0.46, 0.35); C.edgeM = mat(0, team ? [0.42, 0.024, 0.016] : [0.025, 0.16, 0.42], 0.5);
    return C;
  }
  function assemble(q, team, C) {
    const m = new Mesh(q), L = RG._log, tk = n => { if (L) { L.push(q + n + ' ' + (m.ix.length - (m._l || 0)) / 3); m._l = m.ix.length; } }, k1 = team + (C.vest2 ? 'g' : '') + (C.heavy ? 'h' : ''); cloth(m, team, C); m.share('legs' + (C.heavy ? 'h' : ''), m => trousers(m, C)); tk('cloth'); m.share('hands' + team + [C.knuckle, C.watch, C.rolled, C.rolled ? C.skin : 0].join(), m => { hand(m, -1, C); hand(m, 1, C); }); m.share('boots' + team, m => { boot(m, -1, C); boot(m, 1, C); }); if (C.knees) m.share('kn' + k1, m => { knee(m, -1, C); knee(m, 1, C); }); if (C.elbows) m.share('el' + k1, m => { elbow(m, -1, C); elbow(m, 1, C); }); tk('limbs'); m.share('belt' + k1 + C.belt, m => { holster(m, C); belt(m, C); }); tk('belt');
    if (C.vest === 'pc') { let p; m.share('pc' + k1 + C.sideR, m => { p = carrier(m, C); magRow(m, C, p.front, 3); chestKit(m, C, p.front); sideKit(m, C); }); p = { back: slab(1, 1.295, ZB, 0.36) }; if (C.pack) pack(m, C, p.back, C.pack > 1); else backPanel(m, C, p.back); } else if (C.vest === 'rig') { chestRig(m, C); if (C.pack) pack(m, C, slab(1, 1.295, y => ZB(y) - 0.036, 0.36), false); } else heavyKit(m, C); tk('vest');
    if (C.face === 'bare') face(m, C); else if (C.face === 'bala' || C.face === 'mask') balaclava(m, C, false); else if (C.face === 'slit') balaclava(m, C, true); else if (C.face === 'gas') { balaclava(m, C, false); gasmask(m, C); } else if (C.face === 'half') { balaclava(m, C, false); halfmask(m, C); }
    tk('face'); if (C.eyes === 'shades' || C.shades) shades(m, C); if (C.eyes === 'goggles') goggles(m, C, false); if (C.eyes === 'gogglesUp') goggles(m, C, true); if (C.scarf) shemagh(m, C); if (C.headset) headset(m, C);
    if (C.hat === 'helmet') helmet(m, C); else if (C.hat === 'cap') cap(m, C); else if (C.hat === 'boonie') boonie(m, C); else if (C.hat === 'beanie') beanie(m, C); else if (C.hat === 'hood') hood(m, C); tk('hat'); return m;
  }
  RG.build = (team, variant) => { team = team ? 1 : 0; const k = keyOf(team, variant); if (cache[k]) return cache[k]; const C = config(team, variant); return cache[k] = finish([assemble(0, team, C), assemble(1, team, C), assemble(2, team, C)]); };
  RG.material = (team, variant) => RG.shade(TEAM[team ? 1 : 0].camo, team ? 1 : 0);
  RG.heavy = v => v >= 100;
  RG.prebuild = () => { for (let i = 0; i < NV; i++) { RG.build(0, i); RG.build(1, i); } for (let i = 0; i < NH; i++) RG.build(1, 100 + i); };
  RG.NV = NV; RG.NH = NH;
})(globalThis.BW = globalThis.BW || {});

// Soldier animation: planted feet, spring driven upper body, eye-aligned gun, hands that really hold things, hit capsules and a jointed verlet ragdoll.
// Model space: feet at the origin, facing -z, +x is the soldier's right. All bones are direct children of the group (flat, model space, rest rotation = identity).
(function (BW) {
  'use strict';
  const U = BW.U, RG = BW._Rig, I = RG.id, REST = RG.REST, NB = RG.NB, LU = RG.LU, LL = RG.LL, LT = RG.LT, LS = RG.LS, PI = Math.PI, V3 = THREE.Vector3, QT = THREE.Quaternion;
  const { sin, cos, abs, min, max, sqrt, hypot, exp, atan2 } = Math, { lerp, sat, clamp, damp, ease, smooth, angDiff, track } = U;
  const V = n => Array.from({ length: n }, () => new V3()), UP = new V3(0, 1, 0);
  const SHY = 0.180; // height of the shoulder joints above the chest bone
  // scratch (never held across method calls unless noted)
  const [a1, a2, a3, a4, a5, b1, b2, b3, b4, tw1, tw2, eyeP, gA, gL, gR, pocket, gc, hint, wT, el, L, ankL, ankR] = V(23), ANK = [ankL, ankR];
  const [q1, q2, q3, q4, q5, qA, qLo, qRu, qAim, qH, qK] = Array.from({ length: 11 }, () => new QT()), m1 = new THREE.Matrix4(), e1 = new THREE.Euler();

  const eul = (q, x, y, z) => q.setFromEuler(e1.set(x, y, z, 'YXZ'));
  const rv = (out, x, y, z, q) => out.set(x, y, z).applyQuaternion(q);
  // rotation that tilts the up vector towards (lx, lz) by |l| radians
  const tilt = (q, lx, lz) => { const a = hypot(lx, lz); if (a < 1e-6) return q.set(0, 0, 0, 1); const s = sin(a / 2) / a; return q.set(lz * s, 0, -lx * s, cos(a / 2)); };
  // quaternion whose +y is y and whose +z leans towards zRef
  function basis(y, zRef, out) { a4.crossVectors(y, zRef); if (a4.lengthSq() < 1e-8) a4.set(1, 0, 0); a4.normalize(); a5.crossVectors(a4, y).normalize(); m1.makeBasis(a4, y, a5); return out.setFromRotationMatrix(m1); }
  // hand frame: rest +y (towards the wrist) = y, rest +x = x (made orthogonal)
  function handQ(yx, yy, yz, xx, xy, xz) { const y = new V3(yx, yy, yz).normalize(), x = new V3(xx, xy, xz); x.addScaledVector(y, -x.dot(y)).normalize(); const z = new V3().crossVectors(x, y); return new QT().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); }
  const rel = (a, b) => new V3(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const GR = rel(RG.gripR, REST[I.HAR]), GL = rel(RG.gripL, REST[I.HAL]); // wrist -> centre of the gripped cylinder (rest space)

  // Left hand frames. HG palm under the handguard, MG on the magazine, PI two-handed pistol grip, CB slap on the receiver (gun space); BE pouch on the vest (chest space); FA in front of the eyes (head space).
  const Q_HG = handQ(-0.80, -0.36, 0.48, 0.42, 0.90, 0), Q_MG = handQ(-0.52, -0.46, 0.72, 0.86, 0, 0.45), Q_PI = handQ(-0.36, -0.34, 0.87, 0.94, 0, 0.34), Q_CB = handQ(-0.72, -0.30, 0.62, 0.75, 0.1, 0.62), Q_BE = handQ(-0.90, 0.10, -0.25, 0.2, 0, 1), Q_FA = handQ(-0.70, -0.66, -0.10, 0.05, 0, 1);
  const RELOAD = [[0, 0], [0.09, 1], [0.14, 1], [0.24, 2], [0.37, 3], [0.46, 3], [0.60, 2], [0.70, 1], [0.76, 1], [0.84, 4], [0.89, 4], [1, 0]], SHELLS = [[0, 1], [0.12, 1], [0.45, 3], [0.56, 3], [0.92, 1], [1, 1]];
  // Right hand path of the grenade throw in chest space: [t, x, y, z]
  const THROW = [[0.15, 0.06, 0.00, -0.25], [0.23, 0.05, 0.02, -0.25], [0.33, 0.40, 0.03, -0.16], [0.45, 0.42, 0.34, 0.15], [0.55, 0.20, 0.47, -0.36], [0.70, -0.10, -0.02, -0.43], [0.80, -0.06, -0.04, -0.36]];
  const TH_YAW = [[0, 0], [0.2, 0.05], [0.44, -0.62], [0.56, 0.22], [0.70, 0.42], [1, 0]], TH_FWD = [[0, 0], [0.24, 0], [0.44, -0.14], [0.57, 0.20], [0.72, 0.24], [1, 0]], TH_W = [[0, 0], [0.13, 1], [0.80, 1], [1, 0]];
  const ME_YAW = [[0, 0], [0.24, -0.45], [0.46, 1.35], [0.58, 1.25], [1, 0]], ME_Z = [[0, 0], [0.24, 0.09], [0.46, -0.33], [0.58, -0.27], [1, 0]], ME_W = [[0, 0], [0.24, 0.4], [0.44, 1], [0.6, 0.9], [1, 0]], ME_FW = [[0, 0], [0.24, -0.08], [0.46, 0.20], [0.6, 0.15], [1, 0]], ME_CH = [[0, 0], [0.24, -0.30], [0.46, 0.75], [0.6, 0.65], [1, 0]];

  const CYCLE = [[0.16, 0], [0.40, 1], [0.52, 1], [0.78, 0]], BOLT_W = [[0.05, 0], [0.16, 1], [0.78, 1], [0.95, 0]]; // pump / bolt travel, right hand on the bolt handle

  // gun geometry without one of its groups (magazine, pump, bolt) plus that group on its own
  const splits = {};
  function split(id, name) {
    const k = id + name; if (splits[k] !== undefined) return splits[k]; const m = BW.gunModel(id); if (!m.groups[name]) return splits[k] = null;
    return splits[k] = { rest: THREE.mergeGeometries(Object.keys(m.groups).filter(g => g !== name && g !== 'lens').map(g => m.groups[g]), false), part: m.groups[name] };
  }
  const props = {};
  function prop(kind) {
    if (props[kind]) return props[kind]; const b = new BW.GB();
    if (kind === 'shell') b.cz(0, 0, -0.028, 0.018, 0.0098, 0.0098, 'red', 10).cz(0, 0, 0.018, 0.030, 0.0102, 0.0102, 'brass', 10);
    else if (kind === 'frag') b.push(new THREE.SphereGeometry(0.031, 12, 9).scale(1, 1.12, 1), 'grn', b.mtx(0, 0, 0)).cy(0, 0.036, 0, 0.012, 0.022, 'steel', 8).box(0.012, 0.028, 0, 0.006, 0.05, 0.012, 'steel', 0, 0, 0.35);
    else b.cy(0, 0, 0, 0.022, 0.095, kind === 'smoke' ? 'grn' : 'steel', 12).cy(0, 0.054, 0, 0.012, 0.020, 'steel', 8).box(0.014, 0.036, 0, 0.005, 0.06, 0.012, 'steel', 0, 0, 0.2);
    return props[kind] = b.all();
  }

  // particles of the ragdoll; the same points are tracked while animating so the body keeps its momentum when it dies
  const HL = 0, HR = 1, WA = 2, NK = 3, HD = 4, SL = 5, SR = 6, EL = 7, WL = 8, AL = 9, ER = 10, WR = 11, AR = 12, KL = 13, NL = 14, TL = 15, KR = 16, NR = 17, TR = 18, NP = 19;
  const P_BONE = [I.THL, I.THR, I.SPI, I.NEC, I.HEA, I.UAL, I.UAR, I.LAL, I.HAL, I.HAL, I.LAR, I.HAR, I.HAR, I.SHL, I.FOL, I.TOL, I.SHR, I.FOR, I.TOR];
  const HEADC = new V3(0, 0.085, -0.012), HANDC = new V3(0, -0.10, 0);
  const JN = ['pel', 'neck', 'head', 'shL', 'elL', 'wrL', 'shR', 'elR', 'wrR', 'hipL', 'knL', 'anL', 'hipR', 'knR', 'anR'];
  // hit capsules: joint a, joint b, radius, zone, extension beyond b
  const CAPS = [['neck', 'head', 0.112, 'head', 0.03, 0.10], ['pel', 'neck', 0.185, 'body', -0.06], ['shL', 'shR', 0.105, 'body', 0], ['hipL', 'knL', 0.092, 'limb', 0], ['hipR', 'knR', 0.092, 'limb', 0], ['knL', 'anL', 0.072, 'limb', 0.05], ['knR', 'anR', 0.072, 'limb', 0.05], ['shL', 'elL', 0.066, 'limb', 0], ['shR', 'elR', 0.066, 'limb', 0], ['elL', 'wrL', 0.055, 'limb', 0.10], ['elR', 'wrR', 0.055, 'limb', 0.10]];

  // ---- ragdoll tables. Links keep lengths, ranges only keep a minimum / maximum distance (joint flexion, no limbs through each other).
  const ARMD = new V3(0, SHY - 0.2, 0), RP = P_BONE.map((b, i) => new V3(...REST[b]).add(i === HD ? new V3(0, HEADC.y - 0.014, HEADC.z - 0.002) : i === AL || i === AR ? HANDC.clone().add(ARMD) : i >= SL && i <= AR ? ARMD : new V3())), lk = (a, b) => [a, b, RP[a].distanceTo(RP[b])];
  const LINKS = [lk(HL, HR), lk(HL, WA), lk(HR, WA), lk(WA, NK), lk(WA, SL), lk(WA, SR), lk(SL, SR), lk(SL, NK), lk(SR, NK), lk(NK, HD), lk(SL, EL), lk(EL, WL), lk(WL, AL), lk(SR, ER), lk(ER, WR), lk(WR, AR), lk(HL, KL), lk(KL, NL), lk(NL, TL), lk(HR, KR), lk(KR, NR), lk(NR, TR)];
  const RANGES = [[HL, SL, 0.40, 0.575], [HR, SR, 0.40, 0.575], [HL, SR, 0.47, 0.655], [HR, SL, 0.47, 0.655], [SL, WL, 0.21, 0.548], [SR, WR, 0.21, 0.548], [HL, NL, 0.31, 0.828], [HR, NR, 0.31, 0.828], [KL, TL, 0.468, 0.542], [KR, TR, 0.468, 0.542], [EL, AL, 0.325, 0.363], [ER, AR, 0.325, 0.363],
    [KL, KR, 0.155, 9], [NL, NR, 0.13, 9], [NL, KR, 0.13, 9], [NR, KL, 0.13, 9], [TL, TR, 0.10, 9], [TL, NR, 0.11, 9], [TR, NL, 0.11, 9], [HD, AL, 0.17, 9], [HD, AR, 0.17, 9], [HD, WL, 0.17, 9], [HD, WR, 0.17, 9], [HD, SL, 0.20, 9], [HD, SR, 0.20, 9], [WL, WR, 0.09, 9], [AL, AR, 0.09, 9], [KL, SL, 0.30, 9], [KR, SR, 0.30, 9], [KL, SR, 0.32, 9], [KR, SL, 0.32, 9], [WL, HL, 0.15, 9], [WR, HR, 0.15, 9], [AL, HL, 0.14, 9], [AR, HR, 0.14, 9], [AL, KL, 0.12, 9], [AR, KR, 0.12, 9]];
  const RAD = [0.100, 0.100, 0.112, 0.080, 0.112, 0.088, 0.088, 0.052, 0.044, 0.042, 0.052, 0.044, 0.042, 0.068, 0.055, 0.034, 0.068, 0.055, 0.034], IM = [0.4, 0.4, 0.4, 0.45, 0.8, 0.45, 0.45, 1, 1.4, 2, 1, 1.4, 2, 0.8, 1.2, 2, 0.8, 1.2, 2]; // radii, inverse masses
  const BACK = [0.02, 0.02, 0.06, 0.05, 0, 0.06, 0.06], FRONT = [0.02, 0.02, 0.05, 0.03, 0, 0.045, 0.045]; // extra thickness of plates, pouches and pack for the torso points
  const HINGE = [[SL, EL, WL, LU, LL, 0, -1], [SR, ER, WR, LU, LL, 0, 1], [HL, KL, NL, LT, LS, 1, -1], [HR, KR, NR, LT, LS, 1, 1]], ARMS = [EL, WL, AL, ER, WR, AR], ID = new QT();
  // foot frame: built from the ankle -> ball direction and the shin
  const FOOT0 = new QT(), footQ = (dir, up, out) => { a4.crossVectors(dir, up).normalize(); a5.crossVectors(a4, dir); m1.makeBasis(a4, a5, a3.copy(dir).negate()); return out.setFromRotationMatrix(m1); }; footQ(new V3(0, -0.065, -0.125).normalize(), UP, FOOT0); FOOT0.invert();

  class Foot { constructor(s) { this.s = s; this.x = this.y = this.z = this.yaw = 0; this.sx = this.sy = this.sz = this.sa = 0; this.tx = this.ty = this.tz = this.ta = 0; this.gy = 0; this.sw = -1; this.rate = 3; this.lat = false; this.asked = false; this.h = this.t = this.lift = 0; this.A2 = this.sd = 0; } }

  class Soldier {
    constructor(scene, team, variant) {
      this.team = team; this.variant = variant; this.heavy = !!(RG.heavy && RG.heavy(variant)); this.scene = scene;
      this.mat = RG.material(team, variant); this.gmat = BW.dynMat({ vertexColors: true, roughness: 1, metalness: 1 }, { gun: true, key: 'sol' });
      this.group = new THREE.Group(); this.bones = []; for (let i = 0; i < NB; i++) { const b = new THREE.Bone(); b.position.set(...REST[i]); this.bones.push(b); this.group.add(b); }
      this.mesh = new THREE.SkinnedMesh(RG.build(team, variant), this.mat); this.mesh.bind(new THREE.Skeleton(this.bones, REST.map(r => new THREE.Matrix4().makeTranslation(-r[0], -r[1], -r[2]))), new THREE.Matrix4());
      this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.frustumCulled = true; this.mesh.boundingSphere = new THREE.Sphere(new V3(0, 0.95, -0.1), 1.45); this.group.add(this.mesh); if (RG.attach) RG.attach(this.mesh);
      this.gun = new THREE.Mesh(undefined, this.gmat); this.part = new THREE.Mesh(undefined, this.gmat); this.nade = new THREE.Mesh(prop('frag'), this.gmat); for (const m of [this.gun, this.part, this.nade]) { m.castShadow = true; this.group.add(m); } this.part.visible = this.nade.visible = false; scene.add(this.group);
      // muzzle flash: a star facing forward and two crossed tongues of flame along the barrel
      const fm = BW.flashMat(BW._flashTex), pg = new THREE.PlaneGeometry(1, 1), sg = new THREE.PlaneGeometry(1, 1).rotateY(PI / 2).translate(0, 0, -0.30); this.fmat = fm; this.fg = new THREE.Group(); this.fl = new THREE.Mesh(pg, fm); this.fl2 = new THREE.Mesh(sg, fm); this.fl3 = new THREE.Mesh(sg, fm); this.fl3.rotation.z = PI / 2; this.fg.add(this.fl, this.fl2, this.fl3); this.gun.add(this.fg); this.fg.visible = false; this.flT = 0;
      this.J = {}; for (const k of JN) this.J[k] = new V3();
      this.feet = [new Foot(-1), new Foot(1)]; this.mv = new THREE.Vector2(); this.muzzle = new V3(); this.muzzleL = new V3(); this.hL = new V3(); this.hR = new V3(); this.hqL = new QT(); this.hqR = new QT(); this.irr = [1, 1, 1]; this.irrT = Math.random() * 0.12; this.rag = null; this.id = null; this.gm = null; this.t = Math.random() * 20; this.seed = Math.random() * 100;
      this.pw = V(NP); this.pp = V(NP); this.pdt = 1; // tracked particle positions, this and last frame
      this.fresh = true; this._reset();
    }
    _reset() { // everything that carries over between frames
      this.ph = Math.random(); this.cr = this.aim = this.aim0 = this.run = this.run0 = this.air = this.bl = this.mk = 0; this.ly = 0; this.turn = false; this.moving = false; this.back = false; this.ys = 0; this.px = this.py = this.pz = 0; this.vy = 0; this.wasAir = false;
      this.ax = this.az = 0; this.kick = this.kickV = 0; this.kr = this.krV = 0; this.fx = this.fz = this.fw = this.fxv = this.fzv = this.fwv = 0; this.land = this.landV = 0; this.cy = 0; this.rl = 0; this.rlw = 0; this.thw = 0; this.thp = 0; this.mT = -1; this.mWas = 0; this.eq = 1; this.cyc = -1; this.py0 = 0.95; this.knl = 0; this.lk = 0; this.feet[0].sw = this.feet[1].sw = -1;
    }
    setGun(id) {
      if (this.id && this.id !== id && !this.fresh) { this.eq = 0; this.hR.copy(this.J.wrR); this.hL.copy(this.J.wrL); this.hqR.copy(this.bones[I.HAR].quaternion); this.hqL.copy(this.bones[I.HAL].quaternion); } // the new weapon comes up from low, the hands glide over from where they were
      this.id = id; const m = BW.gunModel(id), w = BW.WEAPONS && BW.WEAPONS[id] || {}; this.gm = m.meta; this.gall = m.all; this.gun.geometry = m.all; this.gun.visible = true; if (!m.all.boundingBox) m.all.computeBoundingBox();
      this.pistol = !!w.pistol || !m.meta.left; this.butt = m.all.boundingBox.max.z; this.ez = this.pistol ? 0.50 : this.butt - (w.sight === 'scope' ? 0.090 : 0.150); this.kk = w.kick || 0.03; this.shells = !!w.shells; this.cycN = w.mode === 'pump' ? 'pump' : w.mode === 'bolt' ? 'bolt' : null; this.quiet = w.snd === 'smg';
      split(id, 'mag'); if (this.cycN) split(id, this.cycN); this.cyc = -1; this.fg.position.set(m.meta.muzzle[0], m.meta.muzzle[1], m.meta.muzzle[2] - 0.02);
    }
    fire() {
      const k = this.kk; this.kickV += 1.1 + k * 16; this.krV += 1.6 + k * 26; this.flT = 0.05; if (this.cycN) this.cyc = 0;
      const s = this.quiet ? 0.13 : U.rand(0.30, 0.48), l = this.quiet ? 0.25 : U.rand(0.55, 0.95); this.fl.scale.set(s, s, 1); this.fl2.scale.set(1, s * 0.62, l); this.fl3.scale.set(1, s * 0.62, l); this.fg.rotation.z = Math.random() * 6.28;
    }
    hitReact(dx, dz) { // world direction of the bullet: the torso is thrown that way and springs back
      const y = this.group.rotation.y, l = hypot(dx || 0, dz || 0) || 1, x = (dx || 0) / l, z = (dz || 0) / l; this.fxv += (x * cos(y) - z * sin(y)) * 7; this.fzv += (x * sin(y) + z * cos(y)) * 7; this.fwv += U.rand(3, 6) * U.randSign(); this.krV += 2.5;
    }
    dispose() { this.scene.remove(this.group); this.mat.dispose(); this.gmat.dispose(); this.fmat.dispose(); this.mesh.skeleton.dispose(); }

    // Two-bone IK. bend = direction the middle joint pushes towards, zs = +1 when the joint points along the bones' +z (elbow), -1 for -z (knee). Writes joints and the bones.
    _ik(A, T, l1, l2, bend, b, zs, midOut, endOut) {
      a1.subVectors(T, A); let d = a1.length(); const mx = l1 + l2 - 0.003, mn = 0.16; if (d > mx) { a1.multiplyScalar(mx / d); d = mx; } else if (d < mn) { if (d < 1e-4) a1.set(0, -mn, 0); else a1.multiplyScalar(mn / d); d = mn; }
      endOut.copy(A).add(a1); a1.divideScalar(d); a2.copy(bend).addScaledVector(a1, -bend.dot(a1)).normalize(); const c = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), h = l1 * sqrt(max(0, 1 - c * c)); midOut.copy(A).addScaledVector(a1, c * l1).addScaledVector(a2, h);
      const B = this.bones, u = B[b], m = B[b + 1], w = B[b + 2]; a2.multiplyScalar(zs); u.position.copy(A); a3.subVectors(A, midOut).normalize(); basis(a3, a2, u.quaternion); w.position.copy(midOut); m.position.copy(midOut); a3.subVectors(midOut, endOut).normalize(); basis(a3, a2, w.quaternion); m.quaternion.slerpQuaternions(u.quaternion, w.quaternion, 0.5);
    }
    // start a step of foot f towards wherever its target is
    _lift(f, rate) { f.sw = 0; f.rate = rate; f.sx = f.x; f.sy = f.y + f.lift; f.sz = f.z; f.sa = f.yaw; f.sd = 0; f.asked = false; }

    // Left hand key frames; writes the grip centre (gc) and orientation (qH) in model space.
    _lframe(k) {
      const g = this.gun, M = this.gm, l = M.left; let q = Q_HG, sp = g.quaternion, o = g.position;
      if (k === 0) { if (l) { const r = l[3] - RG.gripRadL; rv(a1, 1, 0, 0, Q_HG); gc.set(l[0] - a1.x * r, l[1] - a1.y * r, l[2] - a1.z * r + this.pump); } else { q = Q_PI; gc.set(-0.020, -0.078, 0.004); } }
      else if (k === 1 || k === 2) { const p = M.magP; q = this.shells ? Q_HG : Q_MG; gc.set(p[0] - 0.004, p[1] - (this.shells ? 0.02 : 0.015), p[2]); if (k === 2) { gc.y -= 0.17; gc.z -= 0.02; gc.x -= 0.03; } }
      else if (k === 3) { const c = this.bones[I.CHE]; sp = c.quaternion; o = c.position; q = Q_BE; gc.set(-0.10, -0.10, -0.215); }
      else if (k === 4) { q = Q_CB; gc.set(-0.030, 0.012, 0.0); }
      else { const h = this.bones[I.HEA]; sp = h.quaternion; o = h.position; q = Q_FA; gc.set(0.0, 0.075, -0.175); }
      gc.applyQuaternion(sp).add(o); return qH.multiplyQuaternions(sp, q);
    }

    // o: {x,y,z, yaw (body), pitch, twist (aim yaw relative to yaw), vx, vz (body-local), crouch, aim, reload -1|0..1, air, sprint, throwP -1|0..1, melee, blind 0..1, throwKind}
    pose(dt, o) {
      if (!this.gm) this.setGun('corvus'); const B = this.bones, J = this.J, F = this.feet, id = this.id; dt = clamp(dt, 0.0001, 0.1);
      const jump = hypot(o.x - this.px, o.z - this.pz) + abs(o.y - this.py) * 0.5; if (jump > 2.2) this.fresh = true;
      const snap = this.fresh, tw = o.twist || 0, pt = clamp(o.pitch || 0, -1.35, 1.35), aw = o.yaw + tw; this.t += dt; const t = this.t;
      this.group.position.set(o.x, o.y, o.z); this.group.rotation.y = o.yaw;
      if (snap) { this._reset(); this.ys = o.y; this.py = o.y; this.mv.set(o.vx || 0, o.vz || 0); this.cr = o.crouch || 0; this.aim = this.aim0 = o.aim || 0; this.run = this.run0 = o.sprint ? 1 : 0; this.air = o.air ? 1 : 0; this.ly = aw - 0.28 * this.aim; this.cy = tw - 0.4 * this.aim; }
      const vyN = (o.y - this.py) / dt; this.px = o.x; this.pz = o.z; this.py = o.y;

      // ---- damped inputs
      const bl = this.bl = damp(this.bl, o.blind ? min(1, o.blind) : 0, 9, dt), cr = this.cr = damp(this.cr, o.crouch || 0, 9, dt), run = this.run = damp(this.run, this.run0 = damp(this.run0, o.sprint && !o.air ? 1 : 0, 15, dt), 15, dt), air = this.air = damp(this.air, o.air ? 1 : 0, o.air ? 11 : 24, dt), aim = this.aim = damp(this.aim, this.aim0 = damp(this.aim0, (o.aim || 0) * (o.sprint ? 0 : 1) * (1 - 0.9 * bl), 20, dt), 20, dt);
      const ivx = o.vx || 0, ivz = o.vz || 0; this.ax = damp(this.ax, clamp((ivx - this.mv.x) * 10, -30, 30), 9, dt); this.az = damp(this.az, clamp((ivz - this.mv.y) * 10, -30, 30), 9, dt); this.mv.x = damp(this.mv.x, ivx, 12, dt); this.mv.y = damp(this.mv.y, ivz, 12, dt);
      const mx = this.mv.x, mz = this.mv.y, sp = hypot(mx, mz), dx = sp > 0.05 ? mx / sp : 0, dz = sp > 0.05 ? mz / sp : -1; if (this.moving ? sp < 0.22 && hypot(ivx, ivz) < 0.22 : sp > 0.34) this.moving = !this.moving; const moving = this.moving && !o.air; const mk = this.mk = damp(this.mk, this.moving ? sat(sp / 0.9) : 0, 10, dt);
      // springs: recoil (push / rise), flinch, landing
      const h2 = dt > 0.02 ? 2 : 1, hs = dt / h2; for (let i = 0; i < h2; i++) { this.kickV += (-520 * this.kick - 34 * this.kickV) * hs; this.kick += this.kickV * hs; this.krV += (-300 * this.kr - 24 * this.krV) * hs; this.kr += this.krV * hs; this.fxv += (-150 * this.fx - 15 * this.fxv) * hs; this.fx += this.fxv * hs; this.fzv += (-150 * this.fz - 15 * this.fzv) * hs; this.fz += this.fzv * hs; this.fwv += (-150 * this.fw - 16 * this.fwv) * hs; this.fw += this.fwv * hs; this.landV += (-130 * this.land - 15 * this.landV) * hs; this.land += this.landV * hs; }
      const fl = hypot(this.fx, this.fz); if (fl > 0.42) { this.fx *= 0.42 / fl; this.fz *= 0.42 / fl; } this.fw = clamp(this.fw, -0.4, 0.4); this.kick = clamp(this.kick, 0, 0.09); const kick = this.kick, kr = this.kr;
      if (o.air) this.vy = damp(this.vy, clamp(vyN, -12, 8), 18, dt);
      // action clocks
      const rl = o.reload === undefined ? -1 : o.reload, th = o.throwP === undefined ? -1 : o.throwP; if (rl >= 0) this.rl = rl; const rlw = this.rlw = damp(this.rlw, rl >= 0 ? 1 : 0, 13, dt); if (th >= 0) this.thp = th; const thw = this.thw = damp(this.thw, th >= 0 ? 1 : 0, 16, dt);
      const ml = o.melee || 0; if (ml > 0 && this.mWas <= 0 && this.mT < 0) this.mT = 0; this.mWas = ml; if (this.mT >= 0 && (this.mT += dt / 0.62) >= 1) this.mT = -1; const me = this.mT;
      this.eq = min(1, this.eq + dt / 0.42); const eqL = 1 - ease(this.eq), eqH = 1 - ease(min(1, this.eq * 2.2)); if (this.cyc >= 0 && (this.cyc += dt / (this.cycN === 'pump' ? 0.62 : 1.05)) >= 1) this.cyc = -1; const cy0 = this.cyc >= 0 ? track(CYCLE, this.cyc) : 0; this.pump = this.cycN === 'pump' ? cy0 * 0.075 : 0;

      // ---- lower body heading (world yaw). Standing: stays with the planted feet until the twist gets large. Moving: hips turn towards the direction of travel.
      if (moving || o.air) {
        let a = angDiff(tw, atan2(-dx, -dz)); if (mk < 0.05 && sp < 0.3) a = 0; const aa = abs(a); if (this.back ? aa < 1.45 : aa > 1.9) this.back = !this.back; if (this.back) a -= Math.sign(a) * PI; a = clamp(a, -1.6, 1.6) * lerp(0.58, 0.9, run);
        this.ly = U.dampAng(this.ly, aw + a - 0.10 * aim * (1 - run), 9, dt); this.turn = false;
      } else {
        const T = aw - lerp(0.10, 0.30, aim) * (1 - 0.1 * cr), e = angDiff(this.ly, T); if (abs(e) > 0.72) this.turn = true; if (this.turn) { this.ly += angDiff(this.ly, T) * (1 - exp(-7.5 * dt)); if (abs(e) < 0.04) this.turn = false; }
      }
      const pyaw = angDiff(o.yaw, this.ly), kn = this.knl = damp(this.knl, cr * (1 - mk) * (1 - air), 12, dt);

      // ---- gait. ph = phase of the left foot (0 = touch down), the right one runs half a cycle later. Feet are planted in world space, so they cannot slide.
      const st = sp < 2.2 ? lerp(0.63, 0.55, sp / 2.2) : sp < 3.2 ? lerp(0.55, 0.42, sp - 2.2) : lerp(0.42, 0.25, sat((sp - 3.2) / 3.8)), trav = min(0.50 + 0.14 * sp, 0.95) * (1 - 0.30 * cr), f = clamp(st * sp / trav, 0.85, 2.3), C = cos(o.yaw), S = sin(o.yaw), vwx = mx * C + mz * S, vwz = -mx * S + mz * C;
      if (moving && !this.wasMov) { const b0 = (F[0].x - o.x) * vwx + (F[0].z - o.z) * vwz, b1_ = (F[1].x - o.x) * vwx + (F[1].z - o.z) * vwz, lead = F[0].sw >= 0 ? 1 : F[1].sw >= 0 ? 0 : b0 < b1_ ? 0 : 1; this.ph = (st - 0.01 + (lead ? 0.5 : 0)) % 1; for (const q of F) { q.lat = false; if (q.sw >= 0) { this._lift(q, max(3.6, q.rate)); q.lat = true; } } } // a foot in mid-air starts a new step from where it is
      this.wasMov = moving; if (moving) this.ph = (this.ph + f * dt) % 1; const ph = this.ph, cl = cos(this.ly), sl = sin(this.ly);
      let kf = 0; const W = BW.world, wide = this.heavy ? 0.03 : 0, rn = sat((0.5 - st) / 0.2);
      for (let i = 0; i < 2; i++) {
        const q = F[i], s = q.s, p = (ph + (i ? 0.5 : 0)) % 1;
        // home position relative to the body in the lower-body frame
        const hx = s * (moving ? lerp(0.10, 0.055, run) + cr * 0.03 + wide * 0.5 : lerp(lerp(0.120, 0.158, aim), 0.130, cr) + wide), hz = moving ? 0.0 : s * lerp(lerp(0.055, 0.160, aim), 0.29, cr) + cr * 0.02, hyaw = moving ? -s * 0.07 : s < 0 ? lerp(0.12, 0.27, aim) : lerp(lerp(-0.24, -0.20, aim), -0.02, cr);
        const X = o.x + hx * cl + hz * sl, Z = o.z - hx * sl + hz * cl;
        if (snap) { q.x = X; q.z = Z; q.y = q.gy = o.y; q.yaw = this.ly + hyaw; q.sw = -1; if (moving) { const k = p < st ? 0.5 - p / st : -0.5 + (p - st) / (1 - st); q.x += vwx * st / f * k; q.z += vwz * st / f * k; if (p > st) { this._lift(q, f / (1 - st)); q.sw = (p - st) / (1 - st); q.lat = true; } } }
        if (moving) { if (p < st) q.lat = false; if (p >= st && !q.lat && q.sw < 0) { this._lift(q, f / (1 - st)); q.lat = true; } if (q.sw >= 0) q.rate = max(q.rate, f / (1 - st)); else if ((q.x - o.x) * vwx + (q.z - o.z) * vwz < 0 && hypot(q.x - o.x, q.z - o.z) > 0.60) { this._lift(q, max(4.2, f / (1 - st))); q.lat = p >= st; } } else if (q.sw < 0 && !o.air) {
          const O = F[1 - i], er = hypot(q.x - X, q.z - Z), ey = abs(angDiff(q.yaw, this.ly + hyaw)), lim = this.turn ? 0.07 : 0.11; if (O.sw < 0 && (er > lim || ey > 0.42) && !(i === 0 && hypot(O.x - o.x, O.z - o.z) > er + 0.25)) this._lift(q, er > 0.4 ? 4.4 : 3.3);
        }
        if (o.air) { q.sw = -1; } else if (this.wasAir) this._lift(q, 6.5); // touch down: finish the step from wherever the foot is
        const dist = hypot(q.x - o.x, q.z - o.z); if (dist > 1.25 && !o.air) { q.x = X; q.z = Z; if (q.sw < 0) this._lift(q, 5); q.sx = X; q.sz = Z; }
        if (i) kf = kn * smooth(0.02, 0.20, (q.x - o.x) * sl + (q.z - o.z) * cl); let hT = 0, tT = 0; const fw = -(vwx * sin(q.yaw) + vwz * cos(q.yaw)) / max(sp, 0.3), hm = lerp(0.50, 0.95, sat(sp / 5));
        if (q.sw >= 0) {
          q.sw += dt * q.rate; const w = min(1, q.sw), rem = (1 - w) / q.rate, ahead = moving ? rem + st / f * lerp(0.48, 0.36, rn) : 0;
          q.tx = X + vwx * ahead; q.tz = Z + vwz * ahead; q.ta = this.ly + hyaw; if (!q.asked && w > 0.35 || w >= 1) { q.asked = true; q.gy = W ? W.ground(q.tx, q.tz, 0.06, o.y + 0.5) : o.y; const dr = o.y - q.gy; if (dr > 0.8 || dr > 0.3 && o.y - W.ground((q.tx + o.x) / 2, (q.tz + o.z) / 2, 0.06, o.y + 0.5) < dr * 0.25) q.gy = o.y; } // stairs and slopes yes, over a ledge no
          const e = ease(w); q.x = lerp(q.sx, q.tx, e); q.z = lerp(q.sz, q.tz, e); q.y = lerp(q.sy, q.gy, e); q.sd += angDiff(q.sd, angDiff(q.sa, q.ta)); q.yaw = q.sa + q.sd * e;
          q.lift = sin(PI * Math.pow(w, 0.82)) * (moving ? min(0.055 + 0.05 * sp, 0.40) * (1 - 0.35 * cr) : 0.065); hT = moving ? hm * max(0.35, fw) * (1 - smooth(0.15, 0.75, w)) * (1 + 0.5 * rn) : 0.35 * (1 - smooth(0.1, 0.8, w)); tT = moving ? max(0, fw) * lerp(0.34, 0.10, rn) * smooth(0.62, 0.98, w) : 0; if (fw < -0.3 && moving) hT = max(hT, 0.35 * smooth(0.6, 1, w));
          if (q.sw >= 1) { q.sw = -1; q.lift = 0; }
        } else if (moving) { const u = min(1, p / st); q.lift = 0; hT = hm * (max(fw, 0) * smooth(0.45, 1, u) + max(-fw, 0) * 0.5 * (1 - smooth(0, 0.35, u)) + (1 - abs(fw)) * 0.35 * smooth(0.5, 1, u)); tT = max(0, fw) * lerp(0.34, 0.10, rn) * (1 - smooth(0, 0.2, u)); }
        else { q.lift = 0; if (i === 1) hT = kf * 1.12; }
        const k = snap ? 1 : 1 - exp(-26 * dt); q.h += (hT * (1 - air) + air * 0.55 - q.h) * k; q.t += (tT * (1 - air) - q.t) * k;
        // foot -> ankle in model space: heel up pivots on the ball, toe up pivots on the heel
        let X0 = q.x - o.x, Z0 = q.z - o.z, fx = X0 * C - Z0 * S, fz = X0 * S + Z0 * C, fy = q.y - o.y + q.lift; const ya = q.A2 = angDiff(o.yaw, q.yaw);
        if (air > 0.004) { const tuck = sat(0.5 + this.vy * 0.12), ax = s * (0.12 + wide), az = (s < 0 ? -0.20 : 0.16), ay = s < 0 ? lerp(0.03, 0.24, tuck) : lerp(-0.03, 0.10, tuck); fx = lerp(fx, ax * cos(pyaw) + az * sin(pyaw), air); fz = lerp(fz, -ax * sin(pyaw) + az * cos(pyaw), air); fy = lerp(fy, ay, air); if (o.air) { q.x = o.x + fx * C + fz * S; q.z = o.z - fx * S + fz * C; q.y = o.y + max(0, fy); q.yaw = this.ly + hyaw * 0.5; q.lift = 0; } }
        const cs = cos(ya), sn = sin(ya), ch = cos(q.h), sh = sin(q.h), ct = cos(q.t), sT = sin(q.t); let ay = 0.03 + 0.065 * ch + 0.125 * sh, az = -0.125 - 0.065 * sh + 0.125 * ch; if (q.t > 0.001) { ay += 0.095 * ct + 0.055 * sT - 0.095; az += 0.055 + 0.095 * sT - 0.055 * ct; }
        ANK[i].set(fx + az * sn, min(fy + ay, max(fy + ay - q.lift, this.py0 - 0.30)), fz + az * cs); // a low hip leaves no room for a high swing
      }
      this.wasAir = !!o.air && !snap; if (!o.air && this.landed === false) { this.landV -= clamp(-this.vy, 0, 9) * 0.42 + 0.25; this.vy = 0; } this.landed = !o.air;

      // ---- pelvis: bob, sway, reach of the planted legs, kneeling height from the knee on the ground
      this.ys = o.air ? damp(this.ys, o.y, 40, dt) : damp(this.ys, o.y, 13, dt); this.ys = clamp(this.ys, o.y - 0.38, o.y + 0.38);
      const w2 = ph * PI * 2, mid = st * PI, c2 = cos(w2 * 2 - mid * 2), cS = cos(w2 - mid), bob = c2 * lerp(0.018, -0.034, rn) * mk * (1 - 0.4 * cr), br = sin(t * 1.55 + this.seed), ws = sin(t * 0.42 + this.seed) * 0.6 + sin(t * 0.23 + this.seed * 2) * 0.4;
      const legs = lerp(lerp(0.958, 0.928, aim), 0.945 - 0.008 * sp - 0.015 * aim, mk); let Py = lerp(legs, lerp(0.56, 0.665, mk), cr) + bob + br * 0.0025 + this.land * (1 - 0.3 * cr) * 0.9 + (this.ys - o.y); Py = max(Py, 0.44);
      const adx = -sin(tw), adz = -cos(tw), ix = 1 - mk, Pp = b4.set((-cS * 0.022 * (1 - 0.6 * rn) * cos(pyaw)) * mk + ix * ws * 0.014 * (1 - kn) + kn * 0.05 * sin(pyaw), 0, ix * (0.012 * br * 0.2) + kn * 0.055 * cos(pyaw) + cS * 0.022 * sin(pyaw) * mk); if (!moving) { Pp.x += adx * 0.02 * aim * ix * (1 - kn); Pp.z += adz * 0.02 * aim * ix * (1 - kn); }
      const osc = cos(w2), pyo = -0.11 * osc * mk * (this.back ? -1 : 1) * max(0.35, abs(dz)) * (1 - 0.3 * aim), proll = -0.045 * cS * mk;
      // torso tilt vector L (model space, radians towards x / z)
      const ac = 0.011 * (1 - 0.5 * cr); L.set(0, 0, 0); L.x += dx * mk * min(0.030 * sp, 0.13) * (this.back ? 0.4 : 1) + clamp(this.ax * ac, -0.16, 0.16); L.z += dz * mk * min(0.030 * sp, 0.13) * (this.back ? 0.4 : 1) + clamp(this.az * ac, -0.16, 0.16); const fw = run * 0.16 + aim * lerp(0.19, 0.14, cr) + cr * lerp(0.10, 0.26, mk) + 0.03 + air * 0.10 + bl * 0.28 - this.land * 1.1; L.x += adx * fw; L.z += adz * fw; if (bl > 0.01) { L.x += sin(t * 3.1) * 0.10 * bl; L.z += sin(t * 2.3 + 1) * 0.08 * bl; }
      const chT = me >= 0 ? track(ME_CH, me) : 0, thY = thw > 0.01 ? track(TH_YAW, this.thp) * thw : 0, thF = (thw > 0.01 ? track(TH_FWD, this.thp) * thw : 0) + (me >= 0 ? track(ME_FW, me) : 0); L.x += adx * thF; L.z += adz * thF;
      const hh = 0.26 * (1 - 0.7 * run) * (1 - air); Pp.x -= L.x * hh * (1 - kn); Pp.z -= L.z * hh * (1 - kn); const qP = B[I.PEL].quaternion; tilt(q1, L.x * 0.42 + this.fx * 0.15, L.z * 0.42 + this.fz * 0.15); eul(q2, 0, pyaw + pyo + chT * 0.25 + thY * 0.25, proll); qP.multiplyQuaternions(q1, q2);
      // legs limit how high the pelvis can be; the kneeling knee defines the exact height
      for (let i = 0; i < 2; i++) { const s = i ? 1 : -1, A = ANK[i]; rv(a1, s * 0.095, -0.04, 0, qP); const hx = Pp.x + a1.x - A.x, hz = Pp.z + a1.z - A.z, d2 = hx * hx + hz * hz, R2 = 0.832 * 0.832; if (air < 0.5) { const lim = A.y + sqrt(max(0.10, R2 - d2)) - a1.y; if (Py > lim) Py = lerp(lim, Py, max(air * 2, F[i].sw > 0.15 && F[i].sw < 0.85 ? 0.7 : 0)); } if (i && kf > 0.01) { const ya = F[1].A2, dyk = A.y - 0.088, kz = sqrt(max(0, LS * LS - dyk * dyk)), kx = A.x - sin(ya) * kz, kzz = A.z - cos(ya) * kz, e2 = (Pp.x + a1.x - kx) ** 2 + (Pp.z + a1.z - kzz) ** 2, hy = 0.088 + sqrt(max(0.02, LT * LT - e2)) - a1.y; Py = lerp(Py, min(hy, 0.60), smooth(0.3, 1, kf)); } }
      const gy = this.ys - o.y; if (snap) this.py0 = Py - gy; this.py0 += clamp(damp(this.py0, Py - gy, Py - gy < this.py0 ? 17 : 24, dt) - this.py0, -3.2 * dt, 1.9 * dt); Pp.y = this.py0 + gy; const P = J.pel.copy(Pp); B[I.PEL].position.copy(P);

      // ---- spine, chest, neck, head
      const chAim = tw - 0.44 * aim * (1 - run) * (this.pistol ? 0.45 : 1) - 0.10 * (1 - aim) * (1 - run), cw = 0.09 * osc * mk * (1 - 0.72 * aim) * (1 + run * 1.1) * (this.back ? -1 : 1); let cyT = lerp(chAim, pyaw * 0.25 + tw * 0.75, run) + rlw * 0.12; cyT = pyaw + clamp(angDiff(pyaw, cyT), -1.0, 1.0); this.cy = snap ? cyT : this.cy + angDiff(this.cy, cyT) * (1 - exp(-14 * dt)); const cyw = this.cy + cw + this.fw * 0.7 + chT + thY;
      const upP = -pt * (0.30 + 0.28 * aim), qS = B[I.SPI].quaternion, qC = B[I.CHE].quaternion, rc = -kr * 0.05;
      tilt(q1, L.x * 0.75 + this.fx * 0.5 + adx * upP * 0.4, L.z * 0.75 + this.fz * 0.5 + adz * upP * 0.4); eul(q2, 0, lerp(pyaw + pyo * 0.4, pyaw + angDiff(pyaw, cyw), 0.5), proll * 0.2); qS.multiplyQuaternions(q1, q2); rv(a1, 0, 0.115, 0.005, qP); B[I.SPI].position.copy(P).add(a1);
      tilt(q1, L.x + this.fx + adx * (upP + rc) + sin(t * 1.55 + this.seed) * 0.004, L.z + this.fz + adz * (upP + rc)); eul(q2, -0.045 - br * 0.010, cyw, -proll * 0.7 - ws * 0.012 * ix - run * osc * 0.03); qC.multiplyQuaternions(q1, q2); rv(a1, 0, 0.185, 0, qS); B[I.CHE].position.copy(B[I.SPI].position).add(a1); rv(a1, 0, 0.255, 0.023, qC); J.neck.copy(B[I.CHE].position).add(a1);
      // head: looks where the gun points, cheek tilted onto the stock; looks around when relaxed
      const idle = (1 - aim) * (1 - mk) * (1 - rlw); this.lk = damp(this.lk, idle * (sin(t * 0.37 + this.seed) + sin(t * 0.71 + this.seed * 3)) * 0.30, 3, dt); const wl = this.pistol ? 0.25 : 1, hr = -0.27 * aim * wl * (1 - rlw * 0.6) - run * 0.02, hp = pt - 0.02 - 0.03 * aim - rlw * 0.30 * (1 - aim * 0.3) - bl * 0.45 + this.fz * 0.2 + kr * 0.02 + run * 0.02, hy = tw + this.lk + this.fw * 0.5 + rlw * 0.10 + thY * 0.3 + bl * 0.35 * sin(t * 1.3);
      const qE = B[I.HEA].quaternion, qN = B[I.NEC].quaternion; eul(qE, hp, hy, hr + (this.fx * cos(tw)) * -0.35); qN.slerpQuaternions(qC, qE, 0.5); const nf = 0.10 + aim * 0.10 * wl; tilt(q1, adx * nf + cos(tw) * 0.10 * aim * wl, adz * nf - sin(tw) * 0.10 * aim * wl); qN.premultiply(q1); B[I.NEC].position.copy(J.neck); rv(a1, 0, 0.084, -0.018, qN); B[I.HEA].position.copy(J.neck).add(a1); rv(a1, 0, 0.10, -0.012, qE); J.head.copy(B[I.HEA].position).add(a1); rv(eyeP, this.pistol ? 0.030 : 0.047, 0.070, -0.085, qE).add(B[I.HEA].position);

      // ---- gun: sight line through the eye when aiming, butt in the shoulder pocket with the muzzle down when ready, across the chest while sprinting
      const g = this.gun, C0 = B[I.CHE].position, swx = sin(t * 0.9 + this.seed) * 0.004 + sin(w2) * 0.006 * mk, swy = sin(t * 1.3 + 2) * 0.004 + cos(w2 * 2) * 0.006 * mk, low = 1 - aim;
      const kP = this.kk > 0.07 ? 1.6 : 1; eul(qA, pt + kr * 0.055 * kP + swy, tw + swx, 0); rv(a1, 0, this.gm.eye, this.ez, qA); gA.copy(eyeP).sub(a1); rv(a1, 0, 0, kick * 0.9, qA); gA.add(a1); // aim
      if (this.pistol) { eul(qLo, -0.80 + pt * 0.3, tw + 0.12, 0); rv(gL, 0.035, 0.05, -0.29, qC).add(C0); eul(q2, -0.75, 0.10, 0.1); qRu.multiplyQuaternions(qC, q2); rv(gR, 0.17 - 0.02 * osc, -0.02 + 0.03 * osc, -0.24 - 0.07 * osc, qC).add(C0); }
      else { eul(qLo, -0.62 + pt * 0.35 + br * 0.012, tw + 0.42 + this.lk * 0.15, 0.10); rv(pocket, 0.118, 0.150, -0.130, qC).add(C0); rv(a1, 0, -0.030, this.butt, qLo); gL.copy(pocket).sub(a1); eul(q2, 0.42 + 0.05 * c2, 1.12 + 0.05 * osc, 0.30); qRu.multiplyQuaternions(qC, q2); rv(gR, 0.115 + 0.022 * osc, -0.075 + 0.014 * c2, -0.235, qC).add(C0); }
      q3.slerpQuaternions(qLo, qA, aim); g.position.lerpVectors(gL, gA, aim); const thE = thw * ease(sat(track(TH_W, this.thp))), wr = max(run, thE); q3.slerp(qRu, wr); g.position.lerp(gR, wr);
      if (rlw > 0.01) { const e = rlw * min(1, this.rl * 9 + (this.shells ? 1 : 0), this.shells ? 1 : (1 - this.rl) * 7), jt = this.shells ? 0 : max(0, 1 - abs(this.rl - 0.71) * 30) + max(0, 1 - abs(this.rl - 0.86) * 30); eul(q2, 0.24 * e + jt * 0.05, 0.14 * e, -0.50 * e); q3.multiply(q2); rv(a1, 0.015 * e, (-0.075 + jt * 0.018) * e, 0.055 * e, qA); g.position.add(a1); }
      if (me >= 0) { const w = track(ME_W, me), yw = track(ME_YAW, me); eul(q2, 0.10 * w, yw, -0.55 * w); q3.multiply(q2); rv(a1, -0.02 * w, -0.07 * w, track(ME_Z, me), qA); g.position.add(a1); }
      if (eqL > 0.001) { eul(q2, -0.9 * eqL, 0, 0); q3.multiply(q2); g.position.y -= 0.22 * eqL; } if (bl > 0.01) { eul(q2, -0.25 * bl, 0.1 * bl, 0.2 * bl); q3.multiply(q2); g.position.y -= 0.07 * bl; }
      if (air > 0.01) g.position.y += 0.02 * air; g.quaternion.copy(q3); const G = g.position;

      // ---- right hand on the pistol grip: free to turn around the grip axis so that the forearm lines up
      const el0 = this.heavy ? 0.12 : 0; eul(qAim, 0, tw, 0); rv(J.shR, 0.198, SHY, 0.007, qC).add(C0); rv(J.shL, -0.198, SHY, 0.007, qC).add(C0);
      let bx = lerp(0.55, 0.75, run) + el0, byy = -0.80, bz = lerp(0.18, 0.5, run); if (me >= 0) { const w = track(ME_W, me); bx += w * 0.6; byy += w * 0.75; } rv(hint, bx, byy, bz, qAim); rv(gc, 0.0, -0.070, 0.034, q3).add(G); if (this.cycN === 'bolt' && this.cyc >= 0) { const bh = this.gm.boltHandle || this.gm.port, kb = track(BOLT_W, this.cyc); rv(a1, bh[0] + 0.012, bh[1] + 0.005, bh[2] + 0.02 + cy0 * 0.075, q3).add(G); gc.lerp(a1, kb); }
      const ax = rv(b1, 0, 0.945, -0.326, q3), dw = b2.copy(J.shR).addScaledVector(hint, 0.24).sub(gc); dw.addScaledVector(ax, -dw.dot(ax)).normalize(); rv(a1, 0, 0.326, 0.945, q3); dw.lerp(a1, 0.45).addScaledVector(ax, -dw.dot(ax)).normalize(); b3.copy(ax).negate(); basisYZ(dw, b3, qK); rv(a1, GR.x, GR.y, GR.z, qK); wT.copy(gc).sub(a1);
      const tW = thw * track(TH_W, this.thp); if (tW > 0.001) { thr(this.thp, a1); a1.applyQuaternion(qC).add(C0); wT.lerp(a1, tW); const bk = smooth(0.15, 0.28, this.thp) * (1 - smooth(0.34, 0.46, this.thp)); rv(a2, lerp(0.74, 0.50, bk), lerp(-0.62, -0.30, bk), lerp(-0.08, 0.80, bk), qC); hint.lerp(a2, tW); }
      if (eqH > 0.001) { wT.lerp(this.hR, eqH); qK.slerp(this.hqR, eqH); G.add(rv(a1, GR.x, GR.y, GR.z, qK).add(wT).sub(gc)); } this._clav(I.CLR, J.shR, wT, 1, qC, C0, kick); this._ik(J.shR, wT, LU, LL, hint, I.UAR, 1, J.elR, J.wrR); if (tW > 0.001) { eul(q2, 0.25, 0, 0); q2.premultiply(B[I.LAR].quaternion); qK.slerp(q2, tW); } this._hand(I.LAR, J.wrR, qK, this.cycN === 'bolt' && this.cyc >= 0 ? 0.3 : tW > 0.01 && this.thp > 0.55 && this.thp < 0.8 ? 0.7 * tW : 0, 1);
      if (th >= 0 && th > 0.13 && th < 0.55) { this.nade.visible = true; const k = o.throwKind || 'frag'; if (this.nade.geometry !== props[k]) this.nade.geometry = prop(k); rv(a1, GR.x, GR.y, GR.z, qK); this.nade.position.copy(J.wrR).add(a1); this.nade.quaternion.copy(qK); } else this.nade.visible = false;

      // ---- left hand: handguard, or the reload choreography, or shielding the eyes
      let op = 0; if (rlw > 0.004) { const K = this.shells ? SHELLS : RELOAD, r = this.rl; let j = 0; while (j < K.length - 2 && r > K[j + 1][0]) j++; const u = ease(sat((r - K[j][0]) / (K[j + 1][0] - K[j][0]))); this._lframe(K[j][1]); gA.copy(gc); q5.copy(qH); this._lframe(K[j + 1][1]); gA.lerp(gc, u); q5.slerp(qH, u); if (!this.shells) op = K[j][1] !== K[j + 1][1] && (r < 0.09 || r > 0.76) ? sin(u * PI) * 0.6 : 0; if (rlw < 0.995) { this._lframe(0); gA.lerp(gc, 1 - rlw); q5.slerp(qH, 1 - rlw); } gc.copy(gA); qH.copy(q5); } else this._lframe(0);
      if (this.pistol && wr > 0.002) { const w = wr; rv(a1, -0.17, -0.02 - 0.03 * osc, -0.24 + 0.09 * osc, qC).add(C0); gc.lerp(a1, w); eul(q2, 1.25, 0.25, 0); q2.premultiply(qC); qH.slerp(q2, w); }
      if (bl > 0.01) { gA.copy(gc); q5.copy(qH); this._lframe(5); gc.lerpVectors(gA, gc, bl); qH.slerpQuaternions(q5, qH, bl); op = max(op, bl * 0.8); }
      rv(hint, -0.42 - el0 - bl * 0.5 - run * 0.2, -0.92 + bl * 0.4, 0.10 + run * 0.3, qAim); b1.copy(J.shL).addScaledVector(hint, 0.22).lerp(gc, 0.25).sub(gc).normalize(); rv(a1, 0, 1, 0, qH); const wa = Math.acos(clamp(a1.dot(b1), -1, 1)), wx = clamp(wa - 0.60, 0, 0.75); if (wx > 0.001) { a2.crossVectors(a1, b1).normalize(); q1.setFromAxisAngle(a2, wx); qH.premultiply(q1); }
      rv(a1, GL.x, GL.y, GL.z, qH); tw1.copy(gc).sub(a1); if (eqH > 0.001) { tw1.lerp(this.hL, eqH); qH.slerp(this.hqL, eqH); } this._clav(I.CLL, J.shL, tw1, -1, qC, C0, 0); this._ik(J.shL, tw1, LU, LL, hint, I.UAL, 1, J.elL, J.wrL); this._hand(I.LAL, J.wrL, qH, op, -1);
      // moving gun parts: magazine in the hand, pump, bolt
      const gone = rl >= 0 && !this.shells && rl > 0.12 && rl < 0.70, sN = gone ? 'mag' : cy0 > 0.001 ? this.cycN : null, sG = sN && split(id, sN); g.geometry = sG ? sG.rest : this.gall; let pv = false;
      if (sG) { this.part.geometry = sG.part; if (gone) { pv = rl < 0.38 || rl > 0.46; q2.copy(Q_MG).invert().premultiply(qH); this.part.quaternion.copy(q2); const p = this.gm.magP; rv(a1, p[0] - 0.004, p[1] - 0.015, p[2], q2); rv(a2, GL.x, GL.y, GL.z, qH); this.part.position.copy(J.wrL).add(a2).sub(a1); } else { pv = true; this.part.quaternion.copy(q3); rv(a1, 0, 0, cy0 * 0.075, q3); this.part.position.copy(G).add(a1); } }
      else if (this.shells && rl > 0.5 && rl < 0.94) { pv = true; this.part.geometry = prop('shell'); rv(a1, GL.x, GL.y - 0.02, GL.z - 0.04, qH); this.part.position.copy(J.wrL).add(a1); this.part.quaternion.copy(q3); } this.part.visible = pv;

      // ---- legs
      for (let i = 0; i < 2; i++) {
        const s = i ? 1 : -1, q = F[i], hip = i ? J.hipR : J.hipL, kj = i ? J.knR : J.knL, an = i ? J.anR : J.anL, b = i ? I.THR : I.THL, ya = q.A2, k = i ? kf : 0; rv(hip, s * 0.095, -0.04, 0, qP).add(P);
        // the knee tracks the foot (a little further out) and bends forwards, seen from the leg: a leg folded backwards points its knee down
        const ky = ya + angDiff(ya, pyaw) * 0.35 - s * (0.12 + 0.10 * cr * (1 - k)); hint.set(cos(ky), 0, -sin(ky)).cross(a1.subVectors(ANK[i], hip)); this._ik(hip, ANK[i], LT, LS, hint, b, -1, kj, an);
        const fo = B[b + 3], to = B[b + 4]; fo.position.copy(an); eul(fo.quaternion, q.t - q.h, ya, 0); rv(a1, 0, -0.065, -0.125, fo.quaternion); to.position.copy(an).add(a1); eul(to.quaternion, q.t - q.h * (q.lift > 0.01 || air > 0.5 ? lerp(0.15, 0.75, sat(q.lift * 9 + air)) : 0.1), ya, 0);
      }
      this.fresh = false; this._track(dt); this._finish(dt); const mz_ = this.gm.muzzle; rv(this.muzzleL, mz_[0], mz_[1], mz_[2], q3).add(G); this.muzzle.copy(this.muzzleL).applyAxisAngle(UP, o.yaw).add(this.group.position);
    }
    // collar bone: follows the hand a little (protraction / elevation), the shoulder joint moves with it
    _clav(b, sh, T, s, qC, C0, kick) {
      const c = this.bones[b]; rv(c.position, s * 0.025, SHY, -0.005, qC).add(C0); a1.subVectors(T, sh); const l = a1.length() || 1; q2.copy(qC).invert(); a1.applyQuaternion(q2).divideScalar(l); const far = sat((l - 0.30) / 0.22), yaw = clamp(-a1.z, -0.4, 1) * (0.10 + 0.20 * far) - kick * 2.2, up = clamp(a1.y + 0.25, 0, 1.2) * 0.24;
      eul(c.quaternion, 0, s * yaw, s * up); c.quaternion.premultiply(qC); rv(sh, s * 0.173, 0, 0.012, c.quaternion).add(c.position);
    }
    // hand and finger bones; half of the wrist twist goes into the forearm so the sleeve does not wring at the cuff
    _hand(fb, w, q, open, s) {
      const B = this.bones, fa = B[fb], h = B[fb + 1], f = B[fb + 2]; h.position.copy(w); h.quaternion.copy(q); rv(a1, 0, 1, 0, fa.quaternion); rv(a2, 0, 0, 1, fa.quaternion); rv(a3, 0, 0, 1, q); a3.addScaledVector(a1, -a3.dot(a1)); if (a3.lengthSq() > 0.02) { a3.normalize(); a4.crossVectors(a2, a3); const ra = atan2(a4.dot(a1), a2.dot(a3)), an = clamp(ra, -1.7, 1.7) * 0.5 * (1 - smooth(2.2, 3.05, abs(ra))); q1.setFromAxisAngle(a1, an); fa.quaternion.premultiply(q1); }
      rv(a1, 0, -0.09, -0.004, q); f.position.copy(w).add(a1); f.quaternion.copy(q); if (open > 0.001) { q1.setFromAxisAngle(a2.set(0, 0, 1), s * open * 0.9); f.quaternion.multiply(q1); }
    }
    _track(dt) { // world positions of the ragdoll particles
      const t = this.pp; this.pp = this.pw; const W = this.pw = t, g = this.group, c = cos(g.rotation.y), s = sin(g.rotation.y); this.pdt = dt;
      for (let i = 0; i < NP; i++) { const b = this.bones[P_BONE[i]], p = W[i]; if (i === HD) p.copy(HEADC).applyQuaternion(b.quaternion).add(b.position); else if (i === AL || i === AR) p.copy(HANDC).applyQuaternion(b.quaternion).add(b.position); else p.copy(b.position); const x = p.x; p.x = x * c + p.z * s + g.position.x; p.z = -x * s + p.z * c + g.position.z; p.y += g.position.y; }
    }
    _finish(dt) {
      if (this.flT > 0) { this.fg.visible = true; this.flT -= dt; } else this.fg.visible = false;
      this.irrT -= dt; if (this.irrT <= 0) { this.irrT = 0.12; const p = this.group.position, r = this.rag; if (r) BW.probeAt(r.x[WA].x, r.x[WA].y + 0.5, r.x[WA].z, this.irr); else BW.probeAt(p.x, p.y + 1.2, p.z, this.irr); }
      const u = this.mat.userData.uIrr.value, k = 1 - exp(-dt * 7); u.r += (this.irr[0] + 0.14 - u.r) * k; u.g += (this.irr[1] + 0.15 - u.g) * k; u.b += (this.irr[2] + 0.17 - u.b) * k; this.gmat.userData.uIrr.value.copy(u);
    }
    // ------------------------------------------------------------------ ragdoll
    // imp: {x,y,z (unit direction), power (m/s at the point of the hit), h (world height of the hit)}
    startRagdoll(vx, vz, imp) {
      if (this.fresh) this.pose(1 / 60, { x: this.px, y: this.py, z: this.pz, yaw: 0 }); const g = this.group, B = this.bones, yaw = g.rotation.y, qy = new QT().setFromAxisAngle(UP, yaw), I_ = imp || { x: 0, y: 0, z: 0, power: 0, h: 1.2 }, E = 1 / 60;
      for (const b of B) { b.position.applyQuaternion(qy).add(g.position); b.quaternion.premultiply(qy); } g.position.set(0, 0, 0); g.rotation.y = 0; g.updateMatrix();
      const R = this.rag = { x: this.pw.map(p => p.clone()), q: null, s: this.pw.map(p => p.clone()), fl: new Float32Array(NP), hit: new Uint8Array(NP), rad: Float32Array.from(RAD), len: LINKS.map(l => this.pw[l[0]].distanceTo(this.pw[l[1]])), d: V(4), hp: Math.random() < 0.5 ? [U.rand(0.08, 0.17), U.rand(0.12, 0.19), U.rand(0.20, 0.30), U.rand(0.07, 0.13)] : [U.rand(0.12, 0.19), U.rand(0.08, 0.17), U.rand(0.07, 0.13), U.rand(0.20, 0.30)], o: Array.from({ length: 12 }, () => new QT()), rh: new QT().setFromEuler(new THREE.Euler(U.rand(-0.1, 0.15), U.rand(-0.55, 0.55), U.rand(-0.2, 0.2), 'YXZ')), t: 0, acc: E, still: 0, asleep: false }; R.p = R.x;
      const lw = U.rand(0, 6.28), lx = cos(lw) * 0.7, lz = sin(lw) * 0.7, pw = min(I_.power || 0, 15), wd = 0.40 + pw * 0.025, k0 = 1 / max(this.pdt, 1 / 240); let mx = 0, mz = 0; for (let i = 0; i < NP; i++) { mx += (this.pw[i].x - this.pp[i].x) / NP; mz += (this.pw[i].z - this.pp[i].z) / NP; }
      R.q = this.pw.map((p, i) => { const o = this.pp[i], k = pw * exp(-(((p.y - I_.h) / wd) ** 2)) * (i <= SR ? 1 : 0.8) + pw * 0.10, c = (v, m) => clamp(v * k0 * 0.8, -m, m), up = i >= NK && i <= SR ? 1 : 0; return new V3(p.x - (vx + lx * up + c(p.x - o.x - mx, 3.5) + I_.x * k + U.rand(-0.2, 0.2)) * E, p.y - (c(p.y - o.y, 3) + I_.y * k * 0.62 + pw * 0.05) * E, p.z - (vz + lz * up + c(p.z - o.z - mz, 3.5) + I_.z * k + U.rand(-0.2, 0.2)) * E); });
      for (let i = 0; i < 4; i++) { const h = HINGE[i], A = R.x[h[0]], M = R.x[h[1]], T = R.x[h[2]]; a1.subVectors(T, A).normalize(); a2.subVectors(M, A); R.d[i].copy(a2).addScaledVector(a1, -a2.dot(a1)); if (R.d[i].lengthSq() < 1e-6) rv(R.d[i], 0, 0, i < 2 ? 1 : -1, B[I.PEL].quaternion); R.d[i].normalize(); }
      // the pose's exact rotations relative to the ragdoll frames; they relax to neutral while falling, so nothing pops
      this._frames(R.x); const o = R.o, inv = (a, b, out) => out.copy(a).invert().multiply(b); inv(qLo, B[I.PEL].quaternion, o[0]); inv(qRu, B[I.CHE].quaternion, o[1]); this._mid(q1, B); inv(q1, B[I.SPI].quaternion, o[2]); q1.slerpQuaternions(B[I.CHE].quaternion, B[I.HEA].quaternion, 0.5); inv(q1, B[I.NEC].quaternion, o[3]); this._headQ(R.x, B[I.CHE].quaternion, q1); inv(q1, B[I.HEA].quaternion, o[4]);
      for (let s = 0; s < 2; s++) { const L_ = s ? I.CLR : I.CLL, h = HINGE[s]; this._clavQ(s, B[I.CHE].quaternion, B[L_].position, R.x[s ? SR : SL], q1); inv(q1, B[L_].quaternion, o[5 + s]); a2.copy(R.d[s]); a3.subVectors(R.x[h[1]], R.x[h[2]]).normalize(); basis(a3, a2, q1); inv(q1, B[L_ + 3].quaternion, o[7 + s]); inv(B[L_ + 3].quaternion, B[L_ + 4].quaternion, o[9 + s]); }
      this.gun.visible = this.part.visible = this.nade.visible = this.fg.visible = false; this.flT = 0; for (const b of B) b.matrixAutoUpdate = true;
    }
    // pelvis frame -> qLo, chest frame -> qRu (x = across, y = up the spine)
    _frames(X) { a1.addVectors(X[HL], X[HR]).multiplyScalar(0.5); a1.subVectors(X[WA], a1).normalize(); a2.subVectors(X[HR], X[HL]); a3.crossVectors(a2, a1).normalize(); basis(a1, a3, qLo); a1.subVectors(X[NK], X[WA]).normalize(); a2.subVectors(X[SR], X[SL]); a3.crossVectors(a2, a1).normalize(); basis(a1, a3, qRu); }
    _mid(q, B) { return q.slerpQuaternions(B[I.PEL].quaternion, B[I.CHE].quaternion, 0.5); }
    _headQ(X, qC, out) { rv(a1, 0, 1, 0, qC); a2.subVectors(X[HD], X[NK]).normalize(); return out.setFromUnitVectors(a1, a2).multiply(qC); }
    _clavQ(s, qC, base, sh, out) { rv(a1, (s ? 1 : -1) * 0.173, 0, 0.012, qC).normalize(); a2.subVectors(sh, base).normalize(); return out.setFromUnitVectors(a1, a2).multiply(qC); }
    updateRagdoll(dt, world) {
      const R = this.rag; if (!R) return; R.t += dt; if (R.asleep) { this._finish(dt); return; }
      const H = 1 / 60; R.acc += min(dt, 0.05); let n = 0; while (R.acc >= H && n++ < 4) { R.acc -= H; this._step(R, H, world || BW.world); } if (R.acc > H) R.acc = H;
      this._ragPose(R, min(1, R.acc / H), dt); if (R.t > 1 && (R.still > 20 || R.t > 5)) { R.asleep = true; this.group.updateMatrixWorld(true); for (const b of this.bones) b.matrixAutoUpdate = false; } this._finish(dt);
    }
    _step(R, H, W) {
      const X = R.x, Q = R.q, S = R.s, big = this.heavy ? 1.2 : 1, late = smooth(1.2, 3.0, R.t), g = 11.5 * H * H, dr = 0.994 - 0.20 * late, ease_ = min(1, R.t * 4); this._frames(X);
      const px = rv(b1, 1, 0, 0, qLo), py = rv(b2, 0, 1, 0, qLo), pz = rv(b3, 0, 0, 1, qLo), cx = rv(b4, 1, 0, 0, qRu), cy = rv(tw1, 0, 1, 0, qRu), cz = rv(tw2, 0, 0, 1, qRu);
      let e0 = 0; for (let i = 0; i < NP; i++) { // integrate, floor height, walls
        const p = X[i], q = Q[i]; S[i].copy(p); e0 += (0.5 * a1.subVectors(p, q).lengthSq() + g * p.y) / IM[i]; let vx = (p.x - q.x) * dr, vy = p.y - q.y, vz = (p.z - q.z) * dr; vy *= vy < 0 ? 0.994 : dr; const v = vx * vx + vy * vy + vz * vz; if (v > 0.04) { const k = 0.2 / sqrt(v); vx *= k; vy *= k; vz *= k; } q.copy(p); p.x += vx; p.y += vy - g; p.z += vz;
        let r = RAD[i]; if (i <= SR) { const by = i < 2 ? pz.y : cz.y; r = r * big + BACK[i] * max(0, -by) * ease_ + FRONT[i] * max(0, by) * ease_; } R.rad[i] = r; R.hit[i] = 0; const fy = W.ground(p.x, p.z, 0.03, q.y + 0.22); R.fl[i] = fy < -50 ? -3 : fy;
        const ox = p.x, oz = p.z; if (W.pushOut(p, r * 0.85, p.y - r * 0.35, p.y + r * 0.35)) { q.x += p.x - ox; q.z += p.z - oz; q.x += (p.x - q.x) * 0.25; q.z += (p.z - q.z) * 0.25; }
      }
      for (let i = 0; i < 4; i++) { // carry the bend directions along, let them follow the real bend, keep the twist of the thigh / upper arm within limits
        const h = HINGE[i], A = X[h[0]], M = X[h[1]], T = X[h[2]], d = R.d[i], leg = h[5], u = a1.subVectors(T, A).normalize(); d.addScaledVector(u, -d.dot(u)); if (d.lengthSq() < 1e-6) d.copy(leg ? pz : cz).multiplyScalar(leg ? -1 : 1).addScaledVector(u, -d.dot(u)); d.normalize(); a2.subVectors(M, A); a2.addScaledVector(u, -a2.dot(u)); const l = a2.length(); if (l > 0.05 && a2.dot(d) > 0) d.addScaledVector(a2, 0.35 / l).normalize(); if (leg) { const ly = sat(abs(pz.y) * 2 - 0.7); if (ly > 0) d.addScaledVector(px, h[6] * 0.10 * ly * (0.3 + R.hp[i] * 4)).normalize(); }
        a2.copy(leg ? py : cy).negate(); a5.subVectors(M, A).normalize(); if (a2.dot(a5) < -0.96) continue; q1.setFromUnitVectors(a2, a5); a3.copy(leg ? pz : cz).multiplyScalar(leg ? -1 : 1).applyQuaternion(q1); a2.copy(d).addScaledVector(a5, -d.dot(a5)); if (a2.lengthSq() < 0.02) continue; a2.normalize(); a4.crossVectors(a3, a2); const th = atan2(a4.dot(a5), a3.dot(a2)) * h[6], t2 = leg ? clamp(th, -0.25, 0.80 + 0.45 * abs(pz.y)) : clamp(th, -1.5, 1.5); if (t2 !== th) { const t3 = th + clamp(t2 - th, -0.12, 0.12); a4.crossVectors(a5, a3); d.copy(a3).multiplyScalar(cos(t3)).addScaledVector(a4, sin(t3) * h[6]); d.addScaledVector(u, -d.dot(u)).normalize(); }
      }
      const soft = lerp(0.10, 0.02, sat(R.t / 1.5)) * (1 - late), cone = 0.6 * (1 - 0.95 * late), IT = 9;
      for (let it = 0; it < IT; it++) {
        for (let i = 0; i < LINKS.length; i++) { const c = LINKS[i], a = X[c[0]], b = X[c[1]], wa = IM[c[0]], wb = IM[c[1]], x = b.x - a.x, y = b.y - a.y, z = b.z - a.z, d = sqrt(x * x + y * y + z * z) || 1e-4, k = (d - lerp(R.len[i], c[2], ease_)) / d / (wa + wb), ka = k * wa, kb = k * wb; a.x += x * ka; a.y += y * ka; a.z += z * ka; b.x -= x * kb; b.y -= y * kb; b.z -= z * kb; }
        for (let i = 0; i < RANGES.length; i++) { const c = RANGES[i], a = X[c[0]], b = X[c[1]], x = b.x - a.x, y = b.y - a.y, z = b.z - a.z, d2 = x * x + y * y + z * z; if (d2 >= c[2] * c[2] && d2 <= c[3] * c[3]) continue; const d = sqrt(d2) || 1e-4, wa = IM[c[0]], wb = IM[c[1]], k = (d - (d < c[2] ? c[2] : c[3])) / d / (wa + wb) * 0.7, ka = k * wa, kb = k * wb; a.x += x * ka; a.y += y * ka; a.z += z * ka; b.x -= x * kb; b.y -= y * kb; b.z -= z * kb; }
        for (let i = 0; i < 4; i++) { // knees and elbows never go straight or the wrong way, and prefer to be bent
          const h = HINGE[i], A = X[h[0]], M = X[h[1]], T = X[h[2]], d = R.d[i], t = h[3] / (h[3] + h[4]), c = (M.x - A.x - (T.x - A.x) * t) * d.x + (M.y - A.y - (T.y - A.y) * t) * d.y + (M.z - A.z - (T.z - A.z) * t) * d.z; let k = 0; if (c < 0.045) k = (0.045 - c) * 0.8; const hp = h[5] ? R.hp[i] * (1 - 0.85 * abs(d.y) * sat(abs(pz.y) * 2 - 0.6)) : R.hp[i]; if (c < hp) k = max(k, (hp - c) * soft); if (k <= 0) continue; k = min(k, 0.004);
          const wa = IM[h[0]], wm = IM[h[1]], we = IM[h[2]], l = k / (wm + (1 - t) * (1 - t) * wa + t * t * we); M.addScaledVector(d, l * wm); A.addScaledVector(d, -l * (1 - t) * wa); T.addScaledVector(d, -l * t * we);
        }
        if (it % 2 === 0) {
          for (let s = 0; s < 2; s++) { // cones: thighs in the pelvis frame, upper arms in the chest frame
            const sg = s ? 1 : -1; let A = X[HL + s], M = X[s ? KR : KL]; a1.subVectors(M, A); let l = a1.length(), x = a1.dot(px) / l * sg, y = a1.dot(py) / l, z = a1.dot(pz) / l; const fx = atan2(-z, -y), ab = Math.asin(clamp(x, -1, 1)), f2 = fx < -2.2 ? 2.1 : clamp(fx, -0.28, 2.1), a_ = clamp(ab, -0.22, 0.75); if (f2 !== fx || a_ !== ab) { const c = cos(a_); a2.set(0, 0, 0).addScaledVector(px, sin(a_) * sg).addScaledVector(py, -cos(f2) * c).addScaledVector(pz, -sin(f2) * c).multiplyScalar(l).sub(a1).clampLength(0, 0.03); pair(M, A, 0.8, 0.4, a2, cone); }
            A = X[SL + s]; M = X[s ? ER : EL]; a1.subVectors(M, A); l = a1.length(); x = a1.dot(cx) / l * sg; y = a1.dot(cy) / l; z = a1.dot(cz) / l; const x2 = max(x, z < 0 ? -0.55 : -0.05), y2 = min(y, 0.80), z2 = min(z, 0.55); if (x2 !== x || y2 !== y || z2 !== z) { a2.set(0, 0, 0).addScaledVector(cx, x2 * sg).addScaledVector(cy, y2).addScaledVector(cz, z2).normalize().multiplyScalar(l).sub(a1).clampLength(0, 0.03); pair(M, A, 1, 0.45, a2, cone); }
          }
          { const N = X[NK], M = X[HD]; a1.subVectors(M, N); const l = a1.length(), x = a1.dot(cx) / l, y = a1.dot(cy) / l, z = a1.dot(cz) / l, x2 = clamp(x, -0.5, 0.5), z2 = clamp(z, -0.62, 0.30), y2 = max(y, 0.6); if (x2 !== x || y2 !== y || z2 !== z) { a2.set(0, 0, 0).addScaledVector(cx, x2).addScaledVector(cy, y2).addScaledVector(cz, z2).normalize().multiplyScalar(l).sub(a1).clampLength(0, 0.04); pair(M, N, 0.8, 0.45, a2, cone); } }
          { const N = X[NK], M = X[WA]; a1.subVectors(N, M); const z = min(0.03, a1.dot(pz) - 0.10) * cone; if (z > 0) { N.addScaledVector(pz, -z * 0.3); X[SL].addScaledVector(pz, -z * 0.3); X[SR].addScaledVector(pz, -z * 0.3); X[HL].addScaledVector(pz, -z * 0.2); X[HR].addScaledVector(pz, -z * 0.2); M.addScaledVector(pz, z * 1.2); } } // the back hardly bends backwards
          a1.addVectors(X[HL], X[HR]).multiplyScalar(0.5); a2.subVectors(X[NK], a1); const L2 = a2.lengthSq(); for (let i = 0; i < 6; i++) { const M = X[ARMS[i]], rr = (i % 3 === 0 ? 0.185 : 0.18) * big; a3.subVectors(M, a1); const t = sat(a3.dot(a2) / L2); a3.addScaledVector(a2, -t); const d = a3.length(); if (d < rr) { const wm = IM[ARMS[i]], wn = 0.45 * t, ww = 0.4 * (1 - t), k = min(rr - d, 0.03) / (d || 1e-3) * 0.6 * ease_ / (wm + wn * t + ww * (1 - t)); M.addScaledVector(a3, k * wm); X[NK].addScaledVector(a3, -k * wn); X[WA].addScaledVector(a3, -k * ww); } } // arms stay outside the torso
        }
        for (let i = 0; i < NP; i++) { const p = X[i], y = R.fl[i] + R.rad[i]; if (p.y < y) { p.y = y; R.hit[i] = 1; } }
      }
      let e1 = 0; for (let i = 0; i < NP; i++) { e1 += 0.5 * a1.subVectors(X[i], Q[i]).lengthSq() / IM[i]; e0 -= g * X[i].y / IM[i]; } e0 = max(e0, 0); const ek = e1 > e0 ? sqrt(e0 / e1) : 1; // constraints may only take energy out, never add any
      let mv = 0; for (let i = 0; i < NP; i++) { if (ek < 1) Q[i].lerp(X[i], 1 - ek); // friction, rest
        const p = X[i], q = Q[i], s = S[i]; if (R.hit[i]) { const x = p.x - q.x, z = p.z - q.z, d = hypot(x, z), stat = 0.0012 + 0.0025 * late; if (d < stat) { p.x = q.x; p.z = q.z; } else { const f = i <= SR ? 0.20 : 0.34; q.x += x * f; q.z += z * f; } q.y = p.y; } mv = max(mv, abs(p.x - s.x) + abs(p.y - s.y) + abs(p.z - s.z));
      }
      R.mv = mv; R.still = mv < 0.0035 ? R.still + 1 : 0;
    }
    // particles -> bones (k = interpolation between the last two steps). Limb lengths are enforced here, so nothing ever stretches.
    _ragPose(R, k, dt) {
      const B = this.bones, X = this.pp, o = R.o, rl = 1 - exp(-3.2 * dt), rh = 1 - exp(-2.2 * dt); for (let i = 0; i < NP; i++) X[i].lerpVectors(R.s[i], R.x[i], k); this._frames(X);
      o[0].slerp(ID, rl); o[1].slerp(ID, rl); o[2].slerp(ID, rl); o[3].slerp(ID, rl); o[4].slerp(R.rh, rh); const pel = B[I.PEL], che = B[I.CHE]; pel.quaternion.multiplyQuaternions(qLo, o[0]); che.quaternion.multiplyQuaternions(qRu, o[1]);
      pel.position.addVectors(X[HL], X[HR]).multiplyScalar(0.5); rv(a1, 0, 0.04, 0, pel.quaternion); pel.position.add(a1); rv(a1, 0, 0.255, 0.023, che.quaternion); che.position.copy(X[NK]).sub(a1); this._mid(B[I.SPI].quaternion, B).multiply(o[2]); B[I.SPI].position.copy(X[WA]);
      const hea = B[I.HEA], nec = B[I.NEC]; this._headQ(X, che.quaternion, q1); hea.quaternion.multiplyQuaternions(q1, o[4]); rv(a1, HEADC.x, HEADC.y, HEADC.z, hea.quaternion); hea.position.copy(X[HD]).sub(a1); nec.position.copy(X[NK]); nec.quaternion.slerpQuaternions(che.quaternion, hea.quaternion, 0.5).multiply(o[3]);
      for (let i = 0; i < 4; i++) {
        const h = HINGE[i], leg = h[5], s = i & 1, b = leg ? (s ? I.THR : I.THL) : (s ? I.UAR : I.UAL), u = B[b], m = B[b + 1], w = B[b + 2], e = B[b + 3], A = X[h[0]];
        a1.subVectors(X[h[1]], A).normalize(); b1.copy(A).addScaledVector(a1, h[3]); a2.subVectors(X[h[2]], b1).normalize(); b2.copy(b1).addScaledVector(a2, h[4]); // middle and end joint at exact bone lengths
        a3.copy(R.d[i]); if (leg) a3.negate(); b3.copy(a3); b4.copy(a1).negate(); u.position.copy(A); basis(b4, b3, u.quaternion); b4.copy(a2).negate(); w.position.copy(b1); basis(b4, b3, w.quaternion); m.position.copy(b1);
        if (!leg) { o[7 + s].slerp(ID, rl); w.quaternion.multiply(o[7 + s]); } m.quaternion.slerpQuaternions(u.quaternion, w.quaternion, 0.5); e.position.copy(b2);
        if (leg) { b3.subVectors(X[s ? TR : TL], X[h[2]]).normalize(); b4.copy(a2).negate(); footQ(b3, b4, e.quaternion).multiply(FOOT0); const t = B[b + 4]; rv(a1, 0, -0.065, -0.125, e.quaternion); t.position.copy(b2).add(a1); t.quaternion.copy(e.quaternion); }
        else { // hand: along wrist -> grip point, rolled with the forearm
          const c = B[b - 1]; rv(c.position, (s ? 1 : -1) * 0.025, SHY, -0.005, che.quaternion).add(che.position); this._clavQ(s, che.quaternion, c.position, A, q1); o[5 + s].slerp(ID, rl); c.quaternion.multiplyQuaternions(q1, o[5 + s]);
          rv(a1, 0, 1, 0, w.quaternion); b3.subVectors(X[h[2]], X[s ? AR : AL]).normalize(); q1.setFromUnitVectors(a1, b3); q2.multiplyQuaternions(q1, w.quaternion); o[9 + s].slerp(ID, rl); e.quaternion.copy(q2); q3.copy(o[9 + s]); rv(a1, 0, 1, 0, q3); q1.setFromUnitVectors(a1, UP); q3.premultiply(q1); e.quaternion.multiply(q3); // only the roll of the old offset survives
          const f = B[b + 4], op = 0.35 * sat(R.t * 3); rv(a1, 0, -0.09, -0.004, e.quaternion); f.position.copy(b2).add(a1); q1.setFromAxisAngle(a2.set(0, 0, 1), (s ? 1 : -1) * op); f.quaternion.copy(e.quaternion).multiply(q1);
        }
      }
      this.mesh.boundingSphere.center.copy(X[WA]);
    }
    endRagdoll() { this.rag = null; this.gun.visible = true; this.fresh = true; this.mesh.boundingSphere.center.set(0, 0.95, -0.1); for (const b of this.bones) b.matrixAutoUpdate = true; }
    w(j, out) { return out.copy(j).applyAxisAngle(UP, this.group.rotation.y).add(this.group.position); }

    // Ray against body capsules. Returns {t, zone} or null.
    hitTest(ox, oy, oz, dx, dy, dz, maxT) {
      if (this.rag) return null; const p = this.group.position, rx = p.x - ox, ry = p.y + 0.95 - oy, rz = p.z - oz, tc = rx * dx + ry * dy + rz * dz; if (tc < -1.3 || tc > maxT + 1.3) return null; if (rx * rx + ry * ry + rz * rz - tc * tc > 1.7) return null;
      const J = this.J, o = b1.set(ox, oy, oz), d = b2.set(dx, dy, dz), k = this.heavy ? 1.18 : 1; let best = maxT, zone = null;
      for (let i = 0; i < CAPS.length; i++) { const c = CAPS[i], A = this.w(J[c[0]], b3), E = this.w(J[c[1]], b4); a1.subVectors(E, A).normalize(); if (c[4]) E.addScaledVector(a1, c[4]); if (c[5]) A.addScaledVector(a1, c[5]); const t = rayCap(o, d, A, E, c[2] * k); if (t >= 0 && t < maxT) { best = min(best, t); if (c[3] === 'head' || !zone || zone === 'limb') zone = c[3]; } }
      return zone ? { t: best, zone } : null;
    }
  }
  // moves m by v and its joint partner a the other way, weighted by inverse mass (an internal joint torque must not push the whole body)
  function pair(m, a, wm, wa, v, k) { const s = k / (wm + wa); m.addScaledVector(v, s * wm); a.addScaledVector(v, -s * wa); }
  function basisYZ(y, z, out) { a4.crossVectors(y, z).normalize(); a5.crossVectors(a4, y); m1.makeBasis(a4, y, a5); return out.setFromRotationMatrix(m1); }
  function thr(p, out) { let j = 0; while (j < THROW.length - 2 && p > THROW[j + 1][0]) j++; const a = THROW[j], b = THROW[j + 1], u = ease(sat((p - a[0]) / (b[0] - a[0]))); return out.set(lerp(a[1], b[1], u), lerp(a[2], b[2], u), lerp(a[3], b[3], u)); }
  function rayCap(o, d, A, B, r) {
    const bx = B.x - A.x, by = B.y - A.y, bz = B.z - A.z, ox = o.x - A.x, oy = o.y - A.y, oz = o.z - A.z, bb = bx * bx + by * by + bz * bz, bd = bx * d.x + by * d.y + bz * d.z, bo = bx * ox + by * oy + bz * oz, od = d.x * ox + d.y * oy + d.z * oz, oo = ox * ox + oy * oy + oz * oz;
    const a = bb - bd * bd; let b = bb * od - bo * bd, c = bb * oo - bo * bo - r * r * bb, h = b * b - a * c; if (a > 1e-6) { if (h < 0) return -1; const t = (-b - sqrt(h)) / a, y = bo + t * bd; if (y > 0 && y < bb) return t; }
    for (let e = 0; e < 2; e++) { const s = a > 1e-6 ? (bo + (-b - sqrt(max(0, h))) / a * bd <= 0 ? 0 : 1) : e, cx = ox - s * bx, cy = oy - s * by, cz = oz - s * bz, b2 = d.x * cx + d.y * cy + d.z * cz, c2 = cx * cx + cy * cy + cz * cz - r * r, h2 = b2 * b2 - c2; if (h2 > 0) return -b2 - sqrt(h2); if (a > 1e-6) break; }
    return -1;
  }
  // builds and caches every body (both teams, all variants, heavies) and the split gun parts, so nothing is built during a match
  Soldier.prebuild = () => { RG.prebuild(); if (BW.WEAPONS) for (const id in BW.WEAPONS) { BW.gunModel(id); split(id, 'mag'); const m = BW.WEAPONS[id].mode; if (m === 'pump') split(id, 'pump'); else if (m === 'bolt') split(id, 'bolt'); } for (const k of ['shell', 'frag', 'flash', 'smoke']) prop(k); };
  BW.Soldier = Soldier;
})(globalThis.BW = globalThis.BW || {});
