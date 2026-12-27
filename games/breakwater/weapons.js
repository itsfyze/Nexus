// Weapon stats and procedurally modelled guns. Gun space: -z forward, +y up, +x right, origin at the top of the pistol grip.
(function (BW) {
  'use strict';
  const PI = Math.PI;

  // dmg [near, far], range [start, end] of falloff. rec: [vertical, horizontal, first-shot kick] in degrees. sp: hip spread, ADS spread (degrees).
  const W = BW.WEAPONS = {
    corvus: { name: 'CORVUS C4', cls: 'ASSAULT RIFLE', mode: 'auto', rpm: 760, dmg: [32, 23], range: [26, 55], head: 1.5, mag: 30, res: 180, reload: 2.05, empty: 2.55, ads: 0.21, fov: 50, sp: [2.5, 0.12], rec: [0.36, 0.17, 1.3], move: 0.95, snd: 'rifle', sight: 'dot', adsZ: -0.235, kick: 0.030, desc: 'Balanced and forgiving. Controllable at every range.' },
    dravik: { name: 'DRAVIK 74', cls: 'ASSAULT RIFLE', mode: 'auto', rpm: 610, dmg: [41, 29], range: [30, 60], head: 1.5, mag: 30, res: 150, reload: 2.3, empty: 2.9, ads: 0.25, fov: 52, sp: [2.9, 0.14], rec: [0.56, 0.27, 1.5], move: 0.93, snd: 'heavy', sight: 'iron', adsZ: -0.24, kick: 0.040, desc: 'Hits like a hammer, kicks like one too.' },
    wasp: { name: 'WASP-9', cls: 'SUBMACHINE GUN', mode: 'auto', rpm: 930, dmg: [27, 16], range: [12, 30], head: 1.4, mag: 32, res: 192, reload: 1.8, empty: 2.25, ads: 0.16, fov: 56, sp: [1.9, 0.3], rec: [0.27, 0.22, 1.1], move: 1.03, snd: 'smg', sight: 'holo', adsZ: -0.22, kick: 0.022, desc: 'Suppressed close-quarters shredder. Fast on its feet.' },
    breaker: { name: 'BREAKER 12', cls: 'SHOTGUN', mode: 'pump', rpm: 78, dmg: [24, 6], range: [8, 20], head: 1.2, pellets: 9, mag: 7, res: 42, reload: 0.52, shells: true, ads: 0.2, fov: 60, sp: [3.4, 2.5], rec: [2.6, 0.6, 1], move: 0.98, snd: 'shotgun', sight: 'iron', adsZ: -0.25, kick: 0.085, desc: 'Pump action. One good hit is all it takes.' },
    anvil: { name: 'ANVIL 240', cls: 'LIGHT MACHINE GUN', mode: 'auto', rpm: 690, dmg: [36, 28], range: [36, 70], head: 1.4, mag: 100, res: 200, reload: 4.4, empty: 4.9, ads: 0.36, fov: 50, sp: [3.6, 0.2], rec: [0.33, 0.24, 1.2], move: 0.86, snd: 'lmg', sight: 'dot', adsZ: -0.25, kick: 0.030, desc: 'Belt-fed suppression. Slow to move, slow to stop.' },
    longreach: { name: 'LONGREACH .338', cls: 'SNIPER RIFLE', mode: 'bolt', rpm: 48, dmg: [118, 98], range: [60, 100], head: 2, mag: 5, res: 30, reload: 2.7, empty: 3.3, ads: 0.33, fov: 17, sp: [6, 0.0], rec: [3.4, 0.5, 1], move: 0.9, snd: 'sniper', sight: 'scope', adsZ: -0.2, kick: 0.10, desc: 'One shot, one kill. Hold your breath with SHIFT.' },
    warden: { name: 'WARDEN P11', cls: 'PISTOL', mode: 'semi', rpm: 430, dmg: [36, 21], range: [14, 32], head: 1.6, mag: 15, res: 75, reload: 1.45, empty: 1.75, ads: 0.13, fov: 60, sp: [1.7, 0.22], rec: [0.95, 0.3, 1], move: 1.05, snd: 'pistol', sight: 'iron', adsZ: -0.34, kick: 0.045, pistol: true, desc: 'Faster than reloading.' }
  };
  for (const k in W) W[k].id = k;
  BW.LOADOUTS = [
    { id: 'assault', name: 'ASSAULT', prim: 'corvus', sec: 'warden', blurb: 'Corvus C4 / Warden P11' },
    { id: 'raider', name: 'RAIDER', prim: 'wasp', sec: 'warden', blurb: 'Wasp-9 / Warden P11' },
    { id: 'breacher', name: 'BREACHER', prim: 'breaker', sec: 'warden', blurb: 'Breaker 12 / Warden P11' },
    { id: 'marksman', name: 'MARKSMAN', prim: 'longreach', sec: 'warden', blurb: 'Longreach .338 / Warden P11' },
    { id: 'heavy', name: 'HEAVY', prim: 'anvil', sec: 'warden', blurb: 'Anvil 240 / Warden P11' },
    { id: 'insurgent', name: 'IRREGULAR', prim: 'dravik', sec: 'warden', blurb: 'Dravik 74 / Warden P11' }
  ];

  // ------------------------------------------------------------------ geometry builder with per-vertex colour / metalness / roughness
  const MT = BW.GMAT = {
    steel: [[0.075, 0.075, 0.08], 0.75, 0.36], alu: [[0.060, 0.062, 0.067], 0.45, 0.44], poly: [[0.026, 0.026, 0.028], 0, 0.62], rub: [[0.016, 0.016, 0.016], 0, 0.9], tan: [[0.27, 0.19, 0.115], 0, 0.6], tan2: [[0.20, 0.14, 0.085], 0, 0.62], grn: [[0.075, 0.085, 0.05], 0, 0.6],
    bright: [[0.52, 0.51, 0.49], 1, 0.24], wood: [[0.20, 0.075, 0.026], 0, 0.42], wood2: [[0.15, 0.055, 0.02], 0, 0.45], brass: [[0.78, 0.50, 0.17], 1, 0.28], glass: [[0.012, 0.014, 0.018], 0.1, 0.06], red: [[0.5, 0.03, 0.02], 0, 0.5], white: [[0.7, 0.7, 0.66], 0, 0.5], black: [[0.004, 0.004, 0.004], 0, 0.9], glow: [[0.2, 1.6, 0.35], 0, 0.5],
    glove: [[0.045, 0.043, 0.040], 0, 0.82], glove2: [[0.12, 0.095, 0.065], 0, 0.85], sleeve: [[1, 1, 1], -1, 0.93], skin: [[0.44, 0.24, 0.155], 0, 0.55], strap: [[0.085, 0.078, 0.06], 0, 0.9]
  };
  class GB {
    constructor() { this.g = {}; this.cur = 'body'; this.meta = {}; }
    use(n) { this.cur = n; return this; }
    push(geo, mat, m) {
      const M = Array.isArray(mat) ? mat : MT[mat], g = geo.index ? geo.toNonIndexed() : geo; if (m) g.applyMatrix4(m);
      const n = g.attributes.position.count, c = new Float32Array(n * 3), r = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) { c[i * 3] = M[0][0]; c[i * 3 + 1] = M[0][1]; c[i * 3 + 2] = M[0][2]; r[i * 2] = M[1]; r[i * 2 + 1] = M[2]; }
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
      g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setAttribute('aMR', new THREE.BufferAttribute(r, 2));
      (this.g[this.cur] = this.g[this.cur] || []).push(g); return this;
    }
    mtx(x, y, z, rx, ry, rz) { return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0)), new THREE.Vector3(1, 1, 1)); }
    box(x, y, z, w, h, d, mat, rx, ry, rz) { return this.push(new THREE.BoxGeometry(w, h, d), mat, this.mtx(x, y, z, rx, ry, rz)); }
    rbox(x, y, z, w, h, d, r, mat, rx, ry, rz) { return this.push(new THREE.RoundedBoxGeometry(w, h, d, 2, r), mat, this.mtx(x, y, z, rx, ry, rz)); }
    // cylinder along z from z0 to z1
    cz(x, y, z0, z1, r0, r1, mat, seg, open) { const g = new THREE.CylinderGeometry(r1, r0, Math.abs(z1 - z0), seg || 14, 1, !!open); g.rotateX(z1 < z0 ? -PI / 2 : PI / 2); return this.push(g, mat, this.mtx(x, y, (z0 + z1) / 2)); }
    cx(x, y, z, r, w, mat, seg) { const g = new THREE.CylinderGeometry(r, r, w, seg || 12); g.rotateZ(PI / 2); return this.push(g, mat, this.mtx(x, y, z)); }
    cy(x, y, z, r, h, mat, seg) { return this.push(new THREE.CylinderGeometry(r, r, h, seg || 12), mat, this.mtx(x, y, z)); }
    ring(x, y, z, r, t, mat, seg) { return this.push(new THREE.TorusGeometry(r, t, 6, seg || 20), mat, this.mtx(x, y, z)); }
    // side profile: points are [z, y], extruded across x
    ext(p, w, mat, bev, x) {
      const b = bev === undefined ? 0.002 : bev, s = new THREE.Shape(p.map(q => new THREE.Vector2(q[0], q[1])));
      const g = new THREE.ExtrudeGeometry(s, { depth: w - 2 * b, bevelEnabled: b > 0, bevelSize: b, bevelOffset: -b, bevelThickness: b, bevelSegments: 2, curveSegments: 4 }); g.translate(0, 0, -(w - 2 * b) / 2); g.rotateY(-PI / 2); g.translate(x || 0, 0, 0);
      return this.push(g, mat);
    }
    // tapered tube through points; pts [[x,y,z,r,(ry)]...]
    tube(pts, mat, seg, flat) {
      seg = seg || 9; const c = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p[0], p[1], p[2])), false, 'centripetal'), n = (pts.length - 1) * 5, P = [], ix = [];
      const up = new THREE.Vector3(), t = new THREE.Vector3(), b = new THREE.Vector3(), nn = new THREE.Vector3(0.13, 0.95, 0.27).normalize(), q = new THREE.Vector3();
      const ring = (o, r, dir) => { for (let k = 0; k < seg; k++) { const a = k / seg * PI * 2; q.copy(o).addScaledVector(up, Math.cos(a) * r * (flat || 1)).addScaledVector(b, Math.sin(a) * r); P.push(q.x, q.y, q.z); } };
      const cap = [[0.98, 0.25], [0.8, 0.62], [0.42, 0.92]]; let rows = 0;
      for (let i = 0; i <= n; i++) {
        const u = i / n, o = c.getPoint(u); c.getTangent(u, t); b.crossVectors(t, nn).normalize(); up.crossVectors(b, t).normalize(); nn.copy(up);
        const f = u * (pts.length - 1), j = Math.min(pts.length - 2, f | 0), r = pts[j][3] + (pts[j + 1][3] - pts[j][3]) * (f - j);
        if (i === 0) for (const e of cap.slice().reverse()) { ring(o.clone().addScaledVector(t, -r * e[1]), r * e[0]); rows++; }
        ring(o, r); rows++;
        if (i === n) for (const e of cap) { ring(o.clone().addScaledVector(t, r * e[1]), r * e[0]); rows++; }
      }
      for (let i = 0; i < rows - 1; i++) for (let k = 0; k < seg; k++) { const a = i * seg + k, d = i * seg + (k + 1) % seg; ix.push(a, d, a + seg, d, d + seg, a + seg); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setIndex(ix); g.computeVertexNormals(); return this.push(g, mat);
    }
    rail(z0, z1, y, w, mat, x) { this.box(x || 0, y - 0.003, (z0 + z1) / 2, w * 0.82, 0.006, Math.abs(z1 - z0), mat || 'alu'); const n = Math.floor(Math.abs(z1 - z0) / 0.0105); for (let i = 0; i < n; i++) this.box(x || 0, y + 0.002, Math.min(z0, z1) + 0.005 + i * 0.0105, w, 0.005, 0.0062, mat || 'alu'); return this; }
    done(group) { return THREE.mergeGeometries(this.g[group], false); }
    all() { const l = []; for (const k in this.g) if (k !== 'lens') l.push(...this.g[k]); return THREE.mergeGeometries(l, false); }
  }
  BW.GB = GB;

  // ------------------------------------------------------------------ material palette of the detailed first-person models
  // name: [r, g, b, metalness, roughness, kind, wear, bump]. kinds: 0 coated metal, 1 polymer, 2 stippled grip, 3 rubber, 4 wood, 5 bare metal, 6 brass, 7 dark glass, 8 paint, 9 void, 10 glow,
  // 11 glove knit, 12 glove leather, 13 moulded guard, 14 webbing, 15 camo cloth, 16 skin
  const PALD = {
    steel: [0.135, 0.134, 0.138, 0.85, 0.37, 0, 0.8, 1], alu: [0.128, 0.130, 0.137, 0.55, 0.43, 0, 0.85, 1], alu2: [0.170, 0.172, 0.180, 0.60, 0.38, 0, 0.85, 1], poly: [0.036, 0.036, 0.038, 0, 0.50, 1, 0.12, 1], stip: [0.032, 0.032, 0.033, 0, 0.62, 2, 0.1, 1],
    rub: [0.013, 0.013, 0.013, 0, 0.86, 3, 0, 1], tan: [0.245, 0.170, 0.098, 0.05, 0.55, 0, 0.55, 1], tan2: [0.200, 0.138, 0.080, 0, 0.62, 1, 0.1, 1], tstip: [0.170, 0.116, 0.066, 0, 0.72, 2, 0.1, 1], grn: [0.060, 0.070, 0.040, 0, 0.60, 1, 0.12, 1], grnm: [0.066, 0.076, 0.044, 0.1, 0.52, 0, 0.75, 1],
    bright: [0.50, 0.49, 0.47, 1, 0.26, 5, 0, 1], dsteel: [0.20, 0.195, 0.19, 1, 0.34, 5, 0, 1], wood: [0.128, 0.052, 0.021, 0, 0.36, 4, 0.2, 1], wood2: [0.098, 0.038, 0.016, 0, 0.38, 4, 0.2, 1], brass: [0.80, 0.52, 0.19, 1, 0.27, 6, 0, 1], copper: [0.74, 0.35, 0.19, 1, 0.30, 6, 0, 1],
    glass: [0.010, 0.012, 0.018, 0.2, 0.05, 7, 0, 0], shell: [0.36, 0.020, 0.012, 0, 0.36, 1, 0, 0.6], red: [0.42, 0.022, 0.014, 0, 0.45, 8, 0, 0], white: [0.55, 0.54, 0.50, 0, 0.5, 8, 0, 0], amber: [0.60, 0.26, 0.03, 0, 0.45, 8, 0, 0], amber2: [0.066, 0.022, 0.013, 0, 0.34, 1, 0.1, 0.5], black: [0.004, 0.004, 0.004, 0, 0.9, 9, 0, 0],
    glow: [0.25, 2.2, 0.55, 0, 0.5, 10, 0, 0], led: [2.6, 0.10, 0.04, 0, 0.5, 10, 0, 0], poly2: [0.054, 0.054, 0.057, 0, 0.50, 1, 0.12, 1], smoke: [0.10, 0.105, 0.11, 0.05, 0.5, 8, 0.4, 0.5],
    knit: [0.050, 0.046, 0.040, 0, 0.92, 11, 0, 1], leath: [0.120, 0.088, 0.056, 0, 0.74, 12, 0, 1], guard: [0.020, 0.020, 0.021, 0, 0.50, 13, 0, 1], strap: [0.034, 0.032, 0.028, 0, 0.92, 14, 0, 1], cloth: [1, 1, 1, 0, 0.95, 15, 0, 1], skin: [0.44, 0.235, 0.150, 0, 0.52, 16, 0, 1], strap2: [0.115, 0.088, 0.055, 0, 0.92, 14, 0, 1]
  };
  const PAL = BW.PAL = Object.keys(PALD), PID = {}; PAL.forEach((k, i) => { PID[k] = i; }); BW.PALD = PALD;

  // ------------------------------------------------------------------ Forge: hard-surface modeller. Authored in millimetres; bevels carry face-weighted normals so a single strip reads as a round edge.
  const D = PI / 180, sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const area = p => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return s; };
  // Turns a polyline into [u, v, nu, nv, inset] with rounded / chamfered corners. pts: [u, v, radius?]
  function corners(pts, closed, rdef, hi) {
    const n = pts.length, out = [];
    for (let i = 0; i < n; i++) {
      const p = pts[i], a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n]; let d0 = sub(p, a), d1 = sub(b, p); if (!closed && i === 0) d0 = d1; if (!closed && i === n - 1) d1 = d0;
      const l0 = Math.hypot(d0[0], d0[1]) || 1, l1 = Math.hypot(d1[0], d1[1]) || 1; d0[0] /= l0; d0[1] /= l0; d1[0] /= l1; d1[1] /= l1;
      const ph = Math.atan2(d0[0] * d1[1] - d0[1] * d1[0], d0[0] * d1[0] + d0[1] * d1[1]), ap = Math.abs(ph), nx = d0[1], ny = -d0[0]; let r = p[2];
      if (r === undefined ? ap < 0.44 : ap < 0.02) { let x = nx + d1[1], y = ny - d1[0]; const l = Math.hypot(x, y) || 1; x /= l; y /= l; out.push([p[0], p[1], x, y, 1 / Math.max(0.5, Math.cos(ap / 2))]); continue; }
      if (r === undefined || (r < rdef && r >= 0)) r = rdef; if (r < 0) r = 0; const tn = Math.tan(ap / 2); let s = r * tn; const lim = 0.49 * Math.min(l0, l1); if (s > lim) { s = lim; r = s / tn; }
      if (r < 0.01) { out.push([p[0], p[1], nx, ny, 1], [p[0], p[1], d1[1], -d1[0], 1]); continue; }
      const sg = ph > 0 ? 1 : -1, cx = p[0] - d0[0] * s - nx * r * sg, cy = p[1] - d0[1] * s - ny * r * sg, k = r < 1.8 ? 1 : Math.max(1, Math.ceil(ap / (hi ? 0.32 : 0.85))), a0 = Math.atan2(ny, nx);
      for (let j = 0; j <= k; j++) { const t = a0 + ph * j / k, x = Math.cos(t), y = Math.sin(t); out.push([cx + x * r * sg, cy + y * r * sg, x, y, 1]); }
    }
    return out;
  }
  const rr = (cx, cy, w, h, r) => [[cx - w / 2, cy - h / 2, r], [cx + w / 2, cy - h / 2, r], [cx + w / 2, cy + h / 2, r], [cx - w / 2, cy + h / 2, r]];
  const circ = (cx, cy, r, n, a0) => { const o = []; for (let i = 0; i < n; i++) { const a = (a0 || 0) + i / n * PI * 2; o.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } return o; };
  const gear = (n, r0, r1, f) => { const o = []; f = f || 0.5; for (let i = 0; i < n; i++) { const a = i / n * PI * 2, w = PI / n; o.push([Math.cos(a - w * f) * r1, Math.sin(a - w * f) * r1], [Math.cos(a + w * f) * r1, Math.sin(a + w * f) * r1], [Math.cos(a + w * (2 - f) - w * 0.15) * r0, Math.sin(a + w * (2 - f) - w * 0.15) * r0]); } return o; };

  class Forge {
    constructor(hi) { this.hi = hi; this.G = {}; this.meta = {}; this.M = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]; this.S = []; this.tn = 128; this.use('body'); }
    use(n) { this.g = this.G[n] || (this.G[n] = { p: [], n: [], m: [], i: [], uv: [], k: 0 }); this.cn = n; return this; }
    tint(v) { this.tn = v === undefined ? 128 : v * 128; return this; }
    // nested frame: rotation in degrees (XYZ order) then translation
    at(x, y, z, rx, ry, rz, fn) {
      const a = Math.cos((rx || 0) * D), b = Math.sin((rx || 0) * D), c = Math.cos((ry || 0) * D), d = Math.sin((ry || 0) * D), e = Math.cos((rz || 0) * D), f = Math.sin((rz || 0) * D), M = this.M;
      const R = [c * e, a * f + b * e * d, b * f - a * e * d, -c * f, a * e - b * f * d, b * e + a * f * d, d, -b * c, a * c], N = new Array(12);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) N[i * 3 + j] = M[j] * R[i * 3] + M[3 + j] * R[i * 3 + 1] + M[6 + j] * R[i * 3 + 2];
      for (let j = 0; j < 3; j++) N[9 + j] = M[j] * x + M[3 + j] * y + M[6 + j] * z + M[9 + j];
      this.S.push(M); this.M = N; fn(this); this.M = this.S.pop(); return this;
    }
    mat(m) { this.mi = PID[m]; if (this.mi === undefined) throw new Error('material ' + m); }
    v(x, y, z, a, b, c) { const M = this.M, g = this.g; g.p.push(M[0] * x + M[3] * y + M[6] * z + M[9], M[1] * x + M[4] * y + M[7] * z + M[10], M[2] * x + M[5] * y + M[8] * z + M[11]); g.n.push(M[0] * a + M[3] * b + M[6] * c, M[1] * a + M[4] * b + M[7] * c, M[2] * a + M[5] * b + M[8] * c); g.m.push(this.mi, this.tn); return g.k++; }
    q(a, b, c, d) { this.g.i.push(a, b, c, a, c, d); }

    // Prism over a contour with holes. plane 'x': pts [z, y] from x = a..b; 'y': pts [x, z]; 'z': pts [x, y]. c = bevel.
    ext(plane, pts, a, b, c, mat, holes, rdef) {
      this.mat(mat); const hi = this.hi; if (a > b) { const t = a; a = b; b = t; } if (!hi) { c = 0; if (holes && plane !== 'z') holes = null; } c = Math.min(c || 0, (b - a) * 0.45);
      let A = a, B = b; if (plane === 'x') { A = -b; B = -a; } const flip = plane === 'y';
      const V = plane === 'x' ? (u, v, w, nu, nv, nw) => this.v(-w, v, u, -nw, nv, nu) : plane === 'y' ? (u, v, w, nu, nv, nw) => this.v(u, w, -v, nu, nw, -nv) : (u, v, w, nu, nv, nw) => this.v(u, v, w, nu, nv, nw);
      const L = [pts].concat(holes || []).map((l, k) => { l = l.map(p => flip ? [p[0], -p[1], p[2]] : p); if ((area(l) > 0) !== (k === 0)) l = l.slice().reverse(); return corners(l, true, Math.max(c * 1.05, hi ? rdef || 0 : 0), hi); });
      const F = [], K = []; let convex = L.length === 1;
      for (const l of L) {
        const n = l.length, r0 = [], r1 = [], r2 = [], r3 = [], cap = [];
        for (const p of l) { const u = p[0] - p[2] * c * p[4], v = p[1] - p[3] * c * p[4]; cap.push(new THREE.Vector2(u, v)); r0.push(V(u, v, B, 0, 0, 1)); r1.push(V(p[0], p[1], B - c, p[2], p[3], 0)); r2.push(V(p[0], p[1], A + c, p[2], p[3], 0)); r3.push(V(u, v, A, 0, 0, -1)); }
        for (let i = 0; i < n; i++) { const j = (i + 1) % n; if (Math.abs(l[i][0] - l[j][0]) + Math.abs(l[i][1] - l[j][1]) < 1e-4) continue; this.q(r2[i], r2[j], r1[j], r1[i]); if (c > 0) { this.q(r1[i], r1[j], r0[j], r0[i]); this.q(r3[i], r3[j], r2[j], r2[i]); } }
        if (convex) for (let i = 0; i < n; i++) { const p = l[i], q = l[(i + 1) % n], s = l[(i + 2) % n]; if ((q[0] - p[0]) * (s[1] - q[1]) - (q[1] - p[1]) * (s[0] - q[0]) < -1e-5) { convex = false; break; } }
        F.push(...r0); K.push(...r3); l.cap = cap;
      }
      if (convex) for (let i = 1; i < F.length - 1; i++) { this.g.i.push(F[0], F[i], F[i + 1], K[0], K[i + 1], K[i]); }
      else for (const f of THREE.ShapeUtils.triangulateShape(L[0].cap, L.slice(1).map(l => l.cap))) this.g.i.push(F[f[0]], F[f[1]], F[f[2]], K[f[0]], K[f[2]], K[f[1]]);
      return this;
    }
    // chamfered box, centre + size, rotation in degrees
    bx(x, y, z, w, h, d, c, mat, rx, ry, rz) {
      this.mat(mat); if (rx || ry || rz) return this.at(x, y, z, rx, ry, rz, f => f.bx(0, 0, 0, w, h, d, c, mat));
      if (!this.hi) c = 0; w /= 2; h /= 2; d /= 2; c = Math.min(c || 0, w * 0.9, h * 0.9, d * 0.9); const g = this.g, I = [], s = [w, h, d], o = [x, y, z];
      for (let a = 0; a < 3; a++) for (let e = -1; e <= 1; e += 2) { const u = (a + 1) % 3, v = (a + 2) % 3; for (let k = 0; k < 4; k++) { const su = k === 0 || k === 3 ? -1 : 1, sv = k < 2 ? -1 : 1, p = [0, 0, 0], n = [0, 0, 0]; p[a] = o[a] + e * s[a]; p[u] = o[u] + su * (s[u] - c); p[v] = o[v] + sv * (s[v] - c); n[a] = e; I.push(this.v(p[0], p[1], p[2], n[0], n[1], n[2])); } }
      const F = (a, e, su, sv) => I[(a * 2 + (e > 0 ? 1 : 0)) * 4 + (sv < 0 ? (su < 0 ? 0 : 1) : (su < 0 ? 3 : 2))];
      for (let a = 0; a < 3; a++) { let k = a * 8; this.q(I[k], I[k + 3], I[k + 2], I[k + 1]); k += 4; this.q(I[k], I[k + 1], I[k + 2], I[k + 3]); }
      if (c > 0) {
        for (let a = 0; a < 3; a++) { const b = (a + 1) % 3; for (let e = -1; e <= 1; e += 2) for (let f = -1; f <= 1; f += 2) { // edge between faces a(e) and b(f), running along the third axis
          const p = F(a, e, f, -1), q = F(a, e, f, 1), r = F(b, f, 1, e), t = F(b, f, -1, e); if (e * f > 0) this.q(p, t, r, q); else this.q(p, q, r, t); } }
        for (let i = -1; i <= 1; i += 2) for (let j = -1; j <= 1; j += 2) for (let k = -1; k <= 1; k += 2) { const p = F(0, i, j, k), q = F(1, j, k, i), r = F(2, k, i, j); if (i * j * k > 0) g.i.push(p, q, r); else g.i.push(p, r, q); }
      }
      return this;
    }
    // surface of revolution about z through (x, y). pts [z, r, cornerRadius?] ordered with the outside on the left when walking towards +z
    lathe(x, y, pts, mat, seg, closed, bev) {
      this.mat(mat); const hi = this.hi; let mr = 0; for (const p of pts) mr = Math.max(mr, p[1]); seg = Math.max(5, Math.round((seg || (mr > 20 ? 44 : mr > 11 ? 30 : mr > 5 ? 22 : 14)) * (hi ? 1 : 0.36)));
      const c = corners(pts.map(p => [p[0], p[1], p[2]]), !!closed, hi ? (bev === undefined ? 0.45 : bev) : 0, hi).map(p => [p[0], Math.max(0, p[1]), p[2], p[3]]); let prev = null, first = null;
      for (let i = 0; i <= c.length; i++) {
        if (i === c.length) { if (!closed) break; }
        const q = c[i % c.length]; let row; if (i === c.length) row = first; else { row = []; for (let k = 0; k <= seg; k++) { const a = k / seg * PI * 2, ca = Math.cos(a), sa = Math.sin(a); row.push(this.v(x + ca * q[1], y + sa * q[1], q[0], -ca * q[3], -sa * q[3], -q[2])); } }
        if (prev) { const o = c[i - 1]; if (Math.abs(o[0] - q[0]) + Math.abs(o[1] - q[1]) > 1e-4) for (let k = 0; k < seg; k++) { const a = prev[k], b = prev[k + 1], d = row[k + 1], e = row[k]; if (o[1] < 1e-4) this.g.i.push(a, d, e); else if (q[1] < 1e-4) this.g.i.push(a, b, d); else this.q(a, b, d, e); } }
        if (!first) first = row; prev = row;
      }
      return this;
    }
    // solid cylinder along z, both ends capped
    cyl(x, y, z0, z1, r, mat, seg, c) { const a = Math.min(z0, z1), b = Math.max(z0, z1); return this.lathe(x, y, [[a, 0], [a, r, c], [b, r, c], [b, 0]], mat, seg); }
    // hollow tube along z
    pipe(x, y, z0, z1, ro, ri, mat, seg, c) { const a = Math.min(z0, z1), b = Math.max(z0, z1); return this.lathe(x, y, [[a, ro], [b, ro], [b, ri], [a, ri]], mat, seg, true, c); }
    // cylinder whose axis points along +x (s = 1) or -x, starting at x
    side(x, y, z, r, h, mat, s, seg, c) { return this.at(x, y, z, 0, 90 * (s || 1), 0, f => f.cyl(0, 0, 0, h, r, mat, seg, c)); }
    top(x, y, z, r, h, mat, seg, c) { return this.at(x, y, z, -90, 0, 0, f => f.cyl(0, 0, 0, h, r, mat, seg, c)); }
    // fastener head facing local +z: 'hex' | 'slot' | 'pin' | 'torx'
    head(r, h, kind, mat) {
      if (!this.hi) return this.cyl(0, 0, 0, h, r, mat || 'steel', 14); mat = mat || 'steel';
      if (kind === 'pin') return this.lathe(0, 0, [[0, r], [h, r, 0.5], [h, r * 0.42], [h * 0.45, r * 0.34], [h * 0.45, 0]], mat, 18);
      if (kind === 'slot') { this.lathe(0, 0, [[0, r], [h, r, 0.4], [h, 0]], mat, 18); return this.bx(0, 0, h, r * 1.8, r * 0.34, 0.12, 0, 'black'); }
      this.lathe(0, 0, [[0, r], [h, r, 0.4], [h, r * 0.62], [h * 0.35, r * 0.55]], mat, 20); return this.ext('z', circ(0, 0, r * 0.62, kind === 'torx' ? 9 : 6), h * 0.2, h * 0.62, 0, 'black');
    }
    screw(x, y, z, r, s, kind, mat) { return this.at(x, y, z, 0, 90 * s, 23 * ((z * 7 | 0) % 5), f => f.head(r, 1.0, kind || 'hex', mat)); }
    screwT(x, y, z, r, kind, mat) { return this.at(x, y, z, -90, 0, 31 * ((z * 7 | 0) % 5), f => f.head(r, 0.9, kind || 'hex', mat)); }
    screwB(x, y, z, r, kind, mat) { return this.at(x, y, z, 0, 0, 40, f => f.head(r, 0.9, kind || 'hex', mat)); }

    // smooth skin over rows of points (each row a closed ring), domed ends
    skin(rows, mat, caps) {
      this.mat(mat); const n = rows[0].length, R = rows.slice(), cen = r => { const c = [0, 0, 0]; for (const p of r) { c[0] += p[0] / n; c[1] += p[1] / n; c[2] += p[2] / n; } return c; };
      const dome = (a, b, k) => { const c = cen(a), d = cen(b), t = [c[0] - d[0], c[1] - d[1], c[2] - d[2]], l = Math.hypot(...t) || 1; let r = 0; for (const p of a) r += Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) / n; return (this.hi ? [[0.93, 0.36], [0.72, 0.68], [0.38, 0.92], [0.02, 1]] : [[0.7, 0.7], [0.02, 1]]).map(e => a.map(p => [0, 1, 2].map(i => c[i] + (p[i] - c[i]) * e[0] + t[i] / l * r * e[1] * k))); };
      const k = caps === undefined ? 0.5 : caps; if (k !== null) { const A = dome(rows[0], rows[1], k).reverse(), B = dome(rows[rows.length - 1], rows[rows.length - 2], k); R.unshift(...A); R.push(...B); }
      const P = R.length, a = [0, 0, 0], b = [0, 0, 0], ix = []; const c0 = cen(R[P >> 1]), c1 = cen(R[(P >> 1) + 1 < P ? (P >> 1) + 1 : (P >> 1) - 1]);
      let sg = 0; { const r = R[P >> 1], s = R[Math.min(P - 1, (P >> 1) + 1)]; for (let i = 0; i < n; i++) { const p = r[i], q = r[(i + 1) % n], u = s[i], x = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], y = [u[0] - p[0], u[1] - p[1], u[2] - p[2]]; sg += (x[1] * y[2] - x[2] * y[1]) * (p[0] - c0[0]) + (x[2] * y[0] - x[0] * y[2]) * (p[1] - c0[1]) + (x[0] * y[1] - x[1] * y[0]) * (p[2] - c0[2]); } sg = sg < 0 ? -1 : 1; }
      for (let j = 0; j < P; j++) for (let i = 0; i < n; i++) {
        const p = R[j][i], l = R[j][(i + n - 1) % n], r = R[j][(i + 1) % n], u = R[Math.max(0, j - 1)][i], d = R[Math.min(P - 1, j + 1)][i]; for (let e = 0; e < 3; e++) { a[e] = r[e] - l[e]; b[e] = d[e] - u[e]; }
        let x = (a[1] * b[2] - a[2] * b[1]) * sg, y = (a[2] * b[0] - a[0] * b[2]) * sg, z = (a[0] * b[1] - a[1] * b[0]) * sg, m = Math.hypot(x, y, z); if (m < 1e-6) { const c = j < P / 2 ? c0 : c1; x = p[0] - c[0]; y = p[1] - c[1]; z = p[2] - c[2]; m = Math.hypot(x, y, z) || 1; } ix.push(this.v(p[0], p[1], p[2], x / m, y / m, z / m));
      }
      for (let j = 0; j < P - 1; j++) for (let i = 0; i < n; i++) { const p = ix[j * n + i], q = ix[j * n + (i + 1) % n], r = ix[(j + 1) * n + (i + 1) % n], s = ix[(j + 1) * n + i]; if (sg > 0) this.q(p, q, r, s); else this.q(p, s, r, q); }
      return this;
    }
    // stack of superellipse sections in the y-z plane: [y, z, halfWidthX, halfDepth, exponent, tiltDeg], used for grips, stocks and forends
    organ(sec, mat, seg, caps, mod) {
      seg = seg || 22; if (!this.hi) seg = Math.max(8, seg * 0.45 | 0); const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t), st = this.hi ? 5 : 2, rows = [];
      for (let i = 0; i < sec.length - 1; i++) for (let k = 0; k < st + (i === sec.length - 2 ? 1 : 0); k++) {
        const t = k / st, a = sec[Math.max(0, i - 1)], b = sec[i], c = sec[i + 1], d = sec[Math.min(sec.length - 1, i + 2)], s = b.map((_, e) => cr(a[e], b[e], c[e], d[e], t)), an = s[5] * D, ca = Math.cos(an), sa = Math.sin(an), r = [], g = (i + t) / (sec.length - 1);
        for (let e = 0; e < seg; e++) { const th = e / seg * PI * 2, cx = Math.cos(th), sx = Math.sin(th), m = mod ? mod(g, th) : 1, u = Math.sign(cx) * Math.pow(Math.abs(cx), s[4]) * s[2] * m, w = Math.sign(sx) * Math.pow(Math.abs(sx), s[4]) * s[3] * m; r.push([u + (s[6] || 0), s[0] + sa * w, s[1] + ca * w]); }
        rows.push(r);
      }
      return this.skin(rows, mat, caps);
    }
    // round or flat cord through points [x, y, z, r]
    cord(pts, mat, seg, flat, step) {
      seg = seg || 10; if (!this.hi) seg = 5; const c = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p[0], p[1], p[2])), false, 'centripetal'), n = (pts.length - 1) * (this.hi ? step || 5 : 2), rows = [], t = new THREE.Vector3(), b = new THREE.Vector3(), nn = new THREE.Vector3(0.13, 0.95, 0.27).normalize(), up = new THREE.Vector3();
      for (let i = 0; i <= n; i++) { const u = i / n, o = c.getPoint(u); c.getTangent(u, t); b.crossVectors(t, nn).normalize(); up.crossVectors(b, t).normalize(); nn.copy(up); const f = u * (pts.length - 1), j = Math.min(pts.length - 2, f | 0), r = pts[j][3] + (pts[j + 1][3] - pts[j][3]) * (f - j), row = []; for (let k = 0; k < seg; k++) { const a = k / seg * PI * 2, x = Math.cos(a) * r * (flat || 1), y = Math.sin(a) * r; row.push([o.x + up.x * x + b.x * y, o.y + up.y * x + b.y * y, o.z + up.z * x + b.z * y]); } rows.push(row); }
      return this.skin(rows, mat, 0.6);
    }
    // constant section [u, v] swept along frames {o, U, V, s (outset)}; hard edges between frames flagged by duplicate rows
    sweep(sec, fr, mat, c) {
      this.mat(mat); if (area(sec) < 0) sec = sec.slice().reverse(); const S = corners(sec, true, this.hi ? c || 0.8 : 0, this.hi), n = S.length, rows = fr.map(f => S.map(p => { const u = p[0] + p[2] * (f.s || 0), v = p[1] + p[3] * (f.s || 0), a = f.U, b = f.V, k = f.t || 0, T = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], q = [0, 1, 2].map(i => a[i] * p[2] + b[i] * p[3] + T[i] * k), l = Math.hypot(...q); return this.v(f.o[0] + a[0] * u + b[0] * v, f.o[1] + a[1] * u + b[1] * v, f.o[2] + a[2] * u + b[2] * v, q[0] / l, q[1] / l, q[2] / l); }));
      const f0 = fr[0], f1 = fr[fr.length - 1], T0 = [f0.U[1] * f0.V[2] - f0.U[2] * f0.V[1], f0.U[2] * f0.V[0] - f0.U[0] * f0.V[2], f0.U[0] * f0.V[1] - f0.U[1] * f0.V[0]], dir = (f1.o[0] - f0.o[0]) * T0[0] + (f1.o[1] - f0.o[1]) * T0[1] + (f1.o[2] - f0.o[2]) * T0[2] > 0;
      for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < n; i++) { const a = rows[j][i], b = rows[j][(i + 1) % n], e = rows[j + 1][(i + 1) % n], d = rows[j + 1][i]; if (dir) this.q(a, b, e, d); else this.q(a, d, e, b); }
      for (const [f, up] of [[f0, !dir], [f1, dir]]) { const T = [f.U[1] * f.V[2] - f.U[2] * f.V[1], f.U[2] * f.V[0] - f.U[0] * f.V[2], f.U[0] * f.V[1] - f.U[1] * f.V[0]], k = up ? 1 : -1, I = S.map(p => { const u = p[0] + p[2] * (f.s || 0), v = p[1] + p[3] * (f.s || 0); return this.v(f.o[0] + f.U[0] * u + f.V[0] * v, f.o[1] + f.U[1] * u + f.V[1] * v, f.o[2] + f.U[2] * u + f.V[2] * v, T[0] * k, T[1] * k, T[2] * k); }); for (let i = 1; i < n - 1; i++) if (up) this.g.i.push(I[0], I[i], I[i + 1]); else this.g.i.push(I[0], I[i + 1], I[i]); }
      return this;
    }
    // picatinny rail along z, y = top of the teeth
    rail(z0, z1, y, mat, x) {
      x = x || 0; const a = Math.min(z0, z1), b = Math.max(z0, z1); this.ext('z', [[x - 7.8, y - 7], [x + 7.8, y - 7], [x + 7.8, y - 3], [x - 7.8, y - 3]], a, b, 0.5, mat); const n = Math.floor((b - a) / (this.hi ? 10 : 20)), o = (b - a - n * (this.hi ? 10 : 20) + 4.8) / 2;
      for (let i = 0; i < n; i++) { const z = a + o + i * (this.hi ? 10 : 20); if (this.hi) this.ext('z', [[x - 7.6, y - 5.4], [x - 10.6, y - 2.5], [x - 8.2, y], [x + 8.2, y], [x + 10.6, y - 2.5], [x + 7.6, y - 5.4]], z, z + 5.2, 0.45, mat); else this.bx(x, y - 1.6, z + 5, 20, 3.2, 10, 0, mat); }
      return this;
    }
    // cartridge along -z (bullet forward), base at z
    round(x, y, z, k, kind, seg) {
      seg = seg || 12; if (kind === 'pistol') { this.lathe(x, y, [[z - 19 * k, 4.8 * k], [z - 2.6 * k, 4.8 * k], [z - 2 * k, 4.1 * k], [z - 1.4 * k, 4.9 * k], [z, 4.9 * k], [z, 0]], 'brass', seg); return this.lathe(x, y, [[z - 29 * k, 0], [z - 27.6 * k, 2.6 * k, 2], [z - 23 * k, 4.3 * k, 6], [z - 19 * k, 4.6 * k]], 'copper', seg); }
      this.lathe(x, y, [[z - 45 * k, 3.1 * k], [z - 40 * k, 3.1 * k], [z - 36 * k, 4.6 * k], [z - 3.2 * k, 4.8 * k], [z - 2.4 * k, 4.0 * k], [z - 1.6 * k, 4.8 * k], [z, 4.8 * k], [z, 0]], 'brass', seg); return this.lathe(x, y, [[z - 57 * k, 0.2], [z - 52 * k, 1.7 * k], [z - 45 * k, 2.85 * k]], 'copper', seg);
    }
    // printed / engraved marking: face L R T B, w = width in mm
    mark(name, x, y, z, w, face, rz) {
      if (!this.hi) return this; const r = MARK[name]; if (!r) throw new Error('mark ' + name); const o = this.cn; this.use(o === 'body' ? 'mk' : 'mk_' + o); this.mi = 0; const h = w * r[3] / r[2], g = this.g;
      const U = { L: [0, 0, 1], R: [0, 0, -1], T: [1, 0, 0], B: [1, 0, 0] }[face], V = face === 'T' ? [0, 0, -1] : [0, 1, 0], N = { L: [-1, 0, 0], R: [1, 0, 0], T: [0, 1, 0], B: [0, 0, 1] }[face], c = Math.cos((rz || 0) * D), s = Math.sin((rz || 0) * D), I = [];
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const u = (a * c * w - b * s * h) / 2, v = (a * s * w + b * c * h) / 2; I.push(this.v(x + U[0] * u + V[0] * v + N[0] * 0.12, y + U[1] * u + V[1] * v + N[1] * 0.12, z + U[2] * u + V[2] * v + N[2] * 0.12, N[0], N[1], N[2])); g.uv.push((r[0] + (a + 1) / 2 * r[2]) / ATLAS_W, 1 - (r[1] + (1 - b) / 2 * r[3]) / ATLAS_H); }
      this.q(I[0], I[1], I[2], I[3]); return this.use(o);
    }
    geo(n) { // detailed group: compact attributes for the first-person material
      const g = this.G[n], o = new THREE.BufferGeometry(), P = new Float32Array(g.p.length), N = new Int16Array(g.k * 4), A = new Uint8Array(g.k * 4); for (let i = 0; i < P.length; i++) P[i] = g.p[i] * 0.001;
      for (let i = 0; i < g.k; i++) { N[i * 4] = g.n[i * 3] * 32767; N[i * 4 + 1] = g.n[i * 3 + 1] * 32767; N[i * 4 + 2] = g.n[i * 3 + 2] * 32767; A[i * 4] = g.m[i * 2]; A[i * 4 + 1] = Math.min(255, g.m[i * 2 + 1]); }
      o.setAttribute('position', new THREE.BufferAttribute(P, 3)); o.setAttribute('normal', new THREE.BufferAttribute(N, 4, true)); o.setAttribute('aM', new THREE.BufferAttribute(A, 4)); if (g.uv.length) o.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.uv), 2)); o.setIndex(new THREE.BufferAttribute(g.k > 65535 ? new Uint32Array(g.i) : new Uint16Array(g.i), 1)); return o;
    }
    flat(names) { // light merged version with the shared colour / aMR layout; soldiers and HUD pictures use plain materials, so the dark metals and polymers go back to their unshaded level
      const LV = { steel: 0.55, alu: 0.47, alu2: 0.47, poly: 0.75, poly2: 0.75, stip: 0.8 }; let n = 0; for (const k of names) n += this.G[k].i.length; const P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 3), R = new Float32Array(n * 2); let j = 0;
      for (const k of names) { const g = this.G[k]; for (const i of g.i) { const q = PAL[g.m[i * 2]], m = PALD[q], t = g.m[i * 2 + 1] / 128, lv = LV[q] || (m[5] === 0 ? 1.12 : 1); for (let e = 0; e < 3; e++) { P[j * 3 + e] = g.p[i * 3 + e] * 0.001; N[j * 3 + e] = g.n[i * 3 + e]; C[j * 3 + e] = m[e] * t * lv; } R[j * 2] = m[3]; R[j * 2 + 1] = m[4]; j++; } }
      const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.BufferAttribute(P, 3)); o.setAttribute('normal', new THREE.BufferAttribute(N, 3)); o.setAttribute('color', new THREE.BufferAttribute(C, 3)); o.setAttribute('aMR', new THREE.BufferAttribute(R, 2)); return o;
    }
  }
  BW.Forge = Forge; Forge.rr = rr; Forge.circ = circ; Forge.gear = gear;

  // ------------------------------------------------------------------ markings atlas (all names, codes and numbers are invented)
  const ATLAS_W = 1024, ATLAS_H = 640, MARK = {}, MSRC = [
    // id, text lines, px size, style: e engraved, w white paint, r red paint, y amber
    ['corvus1', ['CORVUS C4'], 40, 'e'], ['corvus2', ['CAL 5.7x42  MULTI', 'SN  BW-20417-K'], 22, 'e'], ['dravik1', ['DRAVIK 74'], 40, 'e'], ['dravik2', ['7.6x39  No 118 532'], 24, 'e'], ['wasp1', ['WASP-9'], 40, 'e'], ['wasp2', ['9x20  SUPPRESSED', 'SN  WS-0093-7'], 22, 'e'],
    ['breaker1', ['BREAKER 12'], 40, 'e'], ['breaker2', ['12 GA  2 3/4 & 3 IN'], 24, 'e'], ['anvil1', ['ANVIL 240'], 40, 'e'], ['anvil2', ['CAL 7.6x51 LINKED', 'SN  AV-66120'], 22, 'e'], ['longreach1', ['LONGREACH .338'], 40, 'e'], ['longreach2', ['HEAVY MATCH  SN LR-0338-19'], 22, 'e'], ['warden1', ['WARDEN P11'], 40, 'e'], ['warden2', ['9x19  WP-114 208'], 24, 'e'],
    ['safe', ['SAFE'], 24, 'w'], ['fire', ['FIRE'], 24, 'r'], ['semi', ['SEMI'], 24, 'w'], ['auto', ['AUTO'], 24, 'r'], ['caution', ['CAUTION  READ MANUAL', 'BEFORE HANDLING'], 16, 'w'], ['laser', ['CLASS 3R  APERTURE'], 18, 'y'], ['optic', ['HALO-R  2 MOA'], 24, 'w'], ['optic2', ['PRISM H1  65/1'], 24, 'w'], ['scope', ['MERIDIAN 4-16x50'], 26, 'w'], ['tide', ['TIDEGUARD'], 34, 'w'], ['prop', ['PROP. OF HARBOUR WATCH'], 18, 'w'], ['unit', ['T-07'], 60, 'w'], ['tally', ['||||  ||'], 40, 'w'],
    ['rounds', ['10', '', '20', '', '30'], 22, 'w'], ['boxlbl', ['100 CARTRIDGES', '7.6x51 LINKED 4:1', 'LOT BW-26-118'], 24, 'y'], ['pm', ['+      -'], 34, 'w'], ['tnums', ['1 2 3 4 5 6 7 8 9'], 26, 'w'], ['frag', ['FRAG  M9'], 34, 'y'], ['flash', ['FLASH  S2'], 34, 'w'], ['smk', ['SMOKE GREY'], 34, 'w'], ['arrow', ['< L     R >'], 20, 'w'], ['batt', ['CR123  +'], 18, 'w'], ['heat', ['HOT'], 24, 'r']
  ];
  { let x = 4, y = 4, rh = 0; for (const [id, L, px] of MSRC) { const w = Math.ceil(Math.max(...L.map(s => s.length)) * px * 0.60) + 10, h = Math.ceil(L.length * px * 1.12) + 8; if (x + w > ATLAS_W - 4) { x = 4; y += rh + 4; rh = 0; } MARK[id] = [x, y, w, h]; x += w + 4; rh = Math.max(rh, h); } if (y + rh > ATLAS_H) console.warn('marking atlas overflow', y + rh); }
  BW.markTex = function () {
    const c = document.createElement('canvas'); c.width = ATLAS_W; c.height = ATLAS_H; const g = c.getContext('2d'); g.textBaseline = 'top'; g.textAlign = 'center'; const R = BW.U.rng(41);
    for (const [id, L, px, st] of MSRC) {
      const m = MARK[id]; g.font = '700 ' + px + 'px "Arial Narrow", "Roboto Condensed", Arial, sans-serif';
      L.forEach((s, i) => { const x = m[0] + m[2] / 2, y = m[1] + 5 + i * px * 1.12, w = m[2] - 8; if (st === 'e') { g.fillStyle = 'rgba(190,190,190,0.55)'; g.fillText(s, x + 1.2, y + 1.4, w); g.fillStyle = 'rgba(6,6,7,1)'; g.fillText(s, x, y, w); } else { g.fillStyle = st === 'r' ? 'rgb(196,52,34)' : st === 'y' ? 'rgb(214,160,58)' : 'rgb(196,194,184)'; g.fillText(s, x, y, w); } });
      if (st !== 'e') { g.globalCompositeOperation = 'destination-out'; for (let i = 0; i < m[2] * m[3] / 70; i++) { g.globalAlpha = 0.25 + R() * 0.6; const r = 0.4 + R() * R() * 2.2; g.fillRect(m[0] + R() * m[2], m[1] + R() * m[3], r * (1 + R() * 3), r); } g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; }
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  };

  // ------------------------------------------------------------------ shared sub-assemblies (millimetres, see Forge)
  const SD = [-1, 1];
  const lerp = (a, b, t) => a + (b - a) * t;
  // Curved box magazine. y, z: centre of the mouth, a: lean in degrees (positive = forward going down), arc: extra bend, ribs: [from, to] in mm from the mouth
  function magazine(f, o) {
    const N = 60, tab = []; let y = o.y, z = o.z; for (let i = 0; i <= N; i++) { const p = (o.a + o.arc * i / N) * D; tab.push([y, z, p]); y -= Math.cos(p) * o.len / N; z -= Math.sin(p) * o.len / N; }
    const at = s => { const u = Math.max(0, Math.min(N, s / o.len * N)), i = Math.min(N - 1, u | 0), t = u - i, a = tab[i], b = tab[i + 1], p = lerp(a[2], b[2], t); return { o: [o.x || 0, lerp(a[0], b[0], t), lerp(a[1], b[1], t)], U: [1, 0, 0], V: [0, Math.sin(p), -Math.cos(p)], p }; };
    const fr = [], add = (s, e, t) => { const q = at(s); q.s = e; q.t = t; fr.push(q); }; let s = 0; const h = o.rh || 1.0, step = f.hi ? (o.arc ? 12 : 40) : (o.arc ? 45 : 200); const run = to => { while (to - s > step * 1.4) { s += step; add(s, 0, 0); } }; add(0, 0, 0);
    if (f.hi) for (const [a, b] of o.ribs || []) { run(a); add(a, 0, 0); add(a, 0, 1); add(a + h * 0.8, h, 1); add(a + h * 0.8, h, 0); if (b - a > 16) add((a + b) / 2, h, 0); add(b - h * 0.8, h, 0); add(b - h * 0.8, h, -1); add(b, 0, -1); add(b, 0, 0); s = b; }
    run(o.len); add(o.len, 0, 0); f.sweep([[-o.w / 2, -o.d / 2, o.r], [o.w / 2, -o.d / 2, o.r], [o.w / 2, o.d / 2, o.r], [-o.w / 2, o.d / 2, o.r]], fr, o.mat, 1.2);
    f.magAt = at; return f;
  }
  // place a part in the local frame of a magazine at distance s from its mouth (x right, y up along the body, z back)
  const onMag = (f, s, fn) => { const q = f.magAt(s); return f.at(q.o[0], q.o[1], q.o[2], q.p / D, 0, 0, fn); };
  const pin = (f, y, z, r, w) => { for (const s of SD) f.at(s * w, y, z, 0, 90 * s, 0, g => g.head(r, 0.9, 'pin')); };

  function grip(f, m, o) { // ergonomic pistol grip with palm swell
    o = o || {}; const z = o.z || 0, k = o.k || 1; f.organ([[-22, 17 + z, 12, 20, 0.62, 0], [-38, 20 + z, 12.8, 20, 0.72, 8], [-56, 25 + z, 14.0, 19.4, 0.80, 15], [-80, 33 + z, 15.4, 20.8, 0.82, 18], [-104, 41 + z, 15.2, 21.4, 0.80, 18], [-126, 48 + z, 14.6, 22.4, 0.70, 18]].map(s => [s[0], s[1], s[2] * k, s[3], s[4], s[5]]), m, 26, 0.12, (t, a) => 1 + (Math.sin(a) < -0.2 ? 0.05 * Math.sin(t * 19) * Math.min(1, (-Math.sin(a) - 0.2) * 2) * (t > 0.2 ? 1 : 0) : 0));
    f.at(0, -129.5, 50 + z, 18, 0, 0, g => { g.bx(0, 0, 0, 28 * k, 5, 43, 1.6, 'poly'); g.bx(0, -3, 4, 12, 2, 16, 0.6, 'poly2'); });
    f.bx(0, -30, 37 + z, 20, 10, 9, 3, 'poly', -30); return f; // beaver tail
  }
  function trigger(f, y, z) { f.ext('x', [[z - 3, y], [z + 6, y], [z + 5, y - 9], [z + 0.5, y - 17], [z - 1.5, y - 25], [z - 5.5, y - 28.5], [z - 7.5, y - 27], [z - 5.5, y - 20], [z - 4.5, y - 12]], -3.2, 3.2, 0.9, 'dsteel'); if (f.hi) f.bx(0, y - 16, z - 3.6, 1.6, 16, 2, 0.4, 'steel', 8); }
  function guard(f, z0, z1, y0, y1, mat, w) { // open loop below the trigger
    w = w || 9; f.ext('x', [[z0, y0, 1], [z0, y1 + 6, 6], [z0 + 8, y1, 6], [z1 - 6, y1, 6], [z1, y1 + 5, 4], [z1, y1 + 10, 1], [z1 - 5, y1 + 8, 3], [z1 - 9, y1 + 3.6, 3], [z0 + 9, y1 + 3.6, 5], [z0 + 3.6, y1 + 9, 5], [z0 + 3.6, y0, 1]], -w / 2, w / 2, 0.8, mat);
  }
  const loopSling = (f, x, y, z, s, mat) => f.cord([[x, y + 7, z - 9, 1.5], [x + 5 * s, y + 3, z - 9, 1.5], [x + 9 * s, y - 6, z - 6, 1.5], [x + 9 * s, y - 8, z, 1.5], [x + 9 * s, y - 6, z + 6, 1.5], [x + 5 * s, y + 3, z + 9, 1.5], [x, y + 7, z + 9, 1.5]], mat || 'steel', 8);
  function qd(f, x, y, z, s) { f.at(x, y, z, 0, 90 * s, 0, g => { g.lathe(0, 0, [[0, 7], [1.2, 7, 0.6], [1.2, 4.6], [-2, 4.3], [-2, 0]].slice(0, 4), 'steel', 22); g.cyl(0, 0, -2, -1.5, 4.4, 'black', 14); }); }

  // --- optics. All return eye height (mm)
  function mountClamp(f, z, y, l, w) { // rail clamp with cross bolt; y = rail top
    f.ext('z', [[-w / 2, y - 6], [-w / 2 + 3.4, y - 6.4], [-w / 2 + 3.8, y - 2.4], [-7, y + 0.2], [7, y + 0.2], [w / 2 - 3.8, y - 2.4], [w / 2 - 3.4, y - 6.4], [w / 2, y - 6], [w / 2, y + 4], [w / 2 - 2, y + 7], [-w / 2 + 2, y + 7], [-w / 2, y + 4]], z - l / 2, z + l / 2, 0.8, 'alu');
    if (f.hi) { f.side(w / 2, y - 2, z + l * 0.22, 4.6, 3.4, 'steel', 1, 6, 0.8); f.side(w / 2, y - 2, z - l * 0.22, 4.6, 3.4, 'steel', 1, 6, 0.8); f.side(-w / 2, y - 2, z + l * 0.22, 3.2, 1.2, 'steel', -1, 14); f.side(-w / 2, y - 2, z - l * 0.22, 3.2, 1.2, 'steel', -1, 14); }
  }
  function reflex(f, z, y, tall) { // hooded reflex sight with a wide rounded window
    const t = tall || 0; mountClamp(f, z, y, 44, 28); if (t) { f.ext('x', [[z - 20, y + 6], [z + 20, y + 6], [z + 17, y + 8 + t], [z - 19, y + 8 + t]], -10, 10, 1, 'alu', f.hi ? [[[z - 10, y + 9, 2], [z + 9, y + 9, 2], [z + 7, y + 5 + t, 2], [z - 9, y + 5 + t, 2]]] : null); }
    const b = y + 7 + t, c = b + 24.5, hw = 17.5, hh = 14.5, zc = z - 10; // base
    f.ext('x', [[z - 25, b, 2], [z + 23, b, 2], [z + 25, b + 4, 2], [z + 22, b + 9.5, 3], [z + 4, b + 10.5, 2], [z - 25, b + 10.5, 2]], -15.5, 15.5, 1.3, 'alu');
    const R = rr(0, c, hw * 2 + 5.4, hh * 2 + 5.4, 6.2), H = rr(0, c, hw * 2, hh * 2, 4.2); f.ext('z', R, zc - 12, zc + 9, 1.0, 'alu', [H]);
    f.ext('z', rr(0, c + 0.6, hw * 2 + 7.6, hh * 2 + 7.4, 7), zc - 15, zc - 9, 0.8, 'alu', [rr(0, c, hw * 2 + 1, hh * 2 + 1, 4.6)]);
    if (f.hi) {
      for (const s of SD) { f.ext('x', [[zc + 7, c + 12, 2], [zc + 22, b + 9, 4], [zc + 7, b + 9, 1]], s * 18.2 - 1.6, s * 18.2 + 1.6, 0.6, 'alu'); f.screw(s * 15.5, b + 4.6, z - 17, 2.0, s, 'torx'); }
      f.side(15.4, b + 5.4, z + 4, 7.4, 3.6, 'alu2', 1, 28, 0.8); f.at(19, b + 5.4, z + 4, 0, 90, 0, g => { g.ext('z', gear(18, 6.2, 6.9), 0, 1.4, 0.3, 'alu2'); g.bx(0, 0, 1.5, 8, 1.3, 0.3, 0, 'black'); }); f.mark('batt', 15.55, b + 5.4, z - 9, 9, 'R');
      for (const k of [-1, 1]) f.at(-15.4, b + 5.4, z + 5 + k * 6, 0, -90, 0, g => { g.cyl(0, 0, 0, 1.5, 3.5, 'rub', 18, 0.6); }); f.mark('pm', -15.55, b + 9, z + 5, 13, 'L'); f.mark('optic', -15.55, b + 4.6, z - 12, 20, 'L');
      f.cyl(0, b + 11, z + 14, z + 17, 2.6, 'steel', 14); f.cyl(0, b + 11, z + 13.6, z + 13.9, 1.5, 'led', 10); f.bx(0, b + 10.6, z + 14, 9, 1.4, 11, 0.4, 'alu'); f.screwT(9, b + 10, z + 15, 1.7, 'torx'); f.screwT(-9, b + 10, z + 15, 1.7, 'torx');
    }
    f.meta.lens = { y: c / 1000, z: (zc - 3) / 1000, w: (hw * 2 + 1) / 1000, h: (hh * 2 + 1) / 1000, kind: 'dot' }; return c;
  }
  function holo(f, z, y) { // boxy holographic sight: protective hood, rear buttons
    mountClamp(f, z + 6, y, 66, 30); const b = y + 7, c = b + 32, hw = 18.5, hh = 15.5, zc = z - 14;
    f.ext('x', [[z - 40, b, 2], [z + 46, b, 2], [z + 48, b + 5, 2], [z + 45, b + 15, 3], [z - 40, b + 15, 2]], -17.5, 17.5, 1.6, 'poly2'); f.ext('x', [[z - 44, b + 3, 1], [z - 39, b + 3, 1], [z - 39, b + 12, 1], [z - 44, b + 11, 1]], -13, 13, 1, 'poly');
    f.ext('z', rr(0, c, hw * 2 + 4, hh * 2 + 4, 4), zc - 8, zc + 8, 0.8, 'poly', [rr(0, c, hw * 2, hh * 2, 2.6)]);
    for (const s of SD) f.ext('x', [[zc - 20, b + 14, 2], [zc + 20, b + 14, 2], [zc + 12, c + hh + 4.4, 5], [zc - 14, c + hh + 4.4, 5]], s * 22.4 - 1.5, s * 22.4 + 1.5, 0.7, 'alu', f.hi ? [[[zc - 12, b + 19, 2], [zc + 12, b + 19, 2], [zc + 8, c + 9, 2], [zc - 9, c + 9, 2]]] : null);
    f.ext('z', [[-23.9, c + hh + 1.6], [-20, c + hh + 4.8, 3], [20, c + hh + 4.8, 3], [23.9, c + hh + 1.6], [23.9, c + hh - 3, 0.6], [20.9, c + hh - 3, 0.6], [20.9, c + hh + 0.6, 1], [18.6, c + hh + 2.6, 1], [-18.6, c + hh + 2.6, 1], [-20.9, c + hh + 0.6, 1], [-20.9, c + hh - 3, 0.6], [-23.9, c + hh - 3, 0.6]], zc - 14, zc + 12, 0.7, 'alu');
    if (f.hi) {
      for (const s of SD) { f.screw(s * 23.9, b + 17.5, zc - 14, 2.1, s, 'torx'); f.screw(s * 23.9, b + 17.5, zc + 14, 2.1, s, 'torx'); f.at(s * 5.5, b + 8, z + 46.5, -8, 0, 0, g => g.bx(0, 0, 0.4, 8.6, 5.2, 2.2, 1, 'rub')); }
      f.mark('arrow', 0, b + 12.6, z + 46.0, 15, 'B'); f.side(17.4, b + 7, z + 28, 5.6, 5, 'poly', 1, 24, 0.8); f.at(22.4, b + 7, z + 28, 0, 90, 0, g => g.ext('z', gear(16, 5.0, 5.6), 0, 1, 0.3, 'poly')); f.mark('optic2', -17.65, b + 8, z + 20, 27, 'L'); f.mark('caution', 17.65, b + 8, z - 4, 22, 'R'); f.bx(0, b + 15.3, z + 24, 22, 1.2, 24, 0.5, 'poly'); f.bx(0, b + 15.6, z - 30, 12, 0.8, 8, 0.3, 'glass');
    }
    f.meta.lens = { y: c / 1000, z: (zc - 1) / 1000, w: (hw * 2 + 1) / 1000, h: (hh * 2 + 1) / 1000, kind: 'holo' }; return c;
  }
  // compact weapon light: axis along z at (x, y), lens at z0 (front)
  function torch(f, x, y, z0, len, r, s) {
    f.lathe(x, y, [[z0, r * 1.0], [z0 + 2, r * 1.22, 0.8], [z0 + 13, r * 1.22, 0.8], [z0 + 18, r * 0.94, 1], [z0 + len - 12, r * 0.94, 0.6], [z0 + len - 11, r * 1.02, 0.4], [z0 + len, r * 1.02, 1.2], [z0 + len, 0]], 'alu', 26);
    f.lathe(x, y, [[z0 + 4.5, 0], [z0 + 4.5, r * 0.94], [z0 + 0.3, r * 1.0]].reverse().map(p => p), 'dsteel', 24); f.cyl(x, y, z0 + 1.4, z0 + 1.9, r * 0.97, 'glass', 24);
    if (f.hi) { for (let i = 0; i < 4; i++) f.pipe(x, y, z0 + 4 + i * 2.1, z0 + 5 + i * 2.1, r * 1.27, r * 1.15, 'alu', 26, 0.25); f.at(x, y, z0 + len, 0, 0, 0, g => g.cyl(0, 0, 0, 1.6, r * 0.66, 'rub', 18, 0.7)); for (let i = 0; i < 6; i++) f.at(x, y, z0 + 24, 0, 0, i * 60, g => g.bx(0, r * 0.95, 3, 1.6, 0.8, 13, 0.3, 'alu')); }
  }
  // twin-window aiming laser box
  function laserBox(f, x, y, z, s) {
    f.ext('x', [[z - 30, y - 7, 2], [z + 30, y - 8, 2], [z + 32, y + 5, 2], [z + 22, y + 9, 3], [z - 26, y + 9, 3], [z - 32, y + 3, 2]], x - 12, x + 12, 1.6, 'tan2');
    if (f.hi) { for (const k of SD) f.at(x + k * 5.6, y + 0.6, z - 31.4, 0, 180, 0, g => { g.pipe(0, 0, 0, 1.8, 4.4, 3.2, 'poly', 20, 0.4); g.cyl(0, 0, 0, 0.5, 3.3, 'glass', 18); }); f.mark('laser', x + 12.15, y, z, 26, 'R'); f.mark('caution', x - 12.15, y, z, 24, 'L'); f.top(x, y + 8.6, z + 10, 4.2, 1.4, 'rub', 20, 0.6); f.top(x, y + 8.4, z - 12, 3, 1.6, 'steel', 6, 0.4); f.screwT(x + 7, y + 8.6, z - 20, 1.6, 'torx'); f.screwT(x - 7, y + 8.6, z - 20, 1.6, 'torx'); }
  }
  // M-slot handguard: ring of slotted plates. sides: list of angles that carry slots
  function slotGuard(f, y, z0, z1, R, n, mat, o) {
    const w = 2 * R * Math.tan(PI / n), len = z1 - z0, k = Math.floor((len - 16) / o.pitch), off = (len - k * o.pitch) / 2, S = f.hi ? [] : null; if (!f.hi) { f.ext('z', circ(0, y, R / Math.cos(PI / n), n, PI / n), z0, z1, 0, mat); return; }
    for (let i = 0; i < k; i++) S.push(rr(0, z0 + off + o.pitch * (i + 0.5), o.sw || 7, o.pitch - (o.gap || 11), (o.sw || 7) / 2 - 0.3));
    for (let i = 0; i < n; i++) { const a = i / n * 360, up = Math.abs(((a + 180) % 360) - 180); if (up < 1 && o.noTop || o.skip && o.skip(up)) continue; const slots = o.slots(up); f.at(0, y, 0, 0, 0, a, g => { g.ext('y', rr(0, (z0 + z1) / 2, w, len, 0.6), R - 2.6, R, 0.5, mat, slots ? S : null); if (!o.noRod) g.at(R * Math.tan(PI / n) - 0.75, R - 1.75, 0, 0, 0, 0, h => h.cyl(0, 0, z0 + 0.6, z1 - 0.6, 1.9, mat, 10)); }); }
    if (o.ring) f.ext('z', circ(0, y, (R + 0.8) / Math.cos(PI / n), n, PI / n), z0 - 0.5, z0 + 5, 0.9, mat, [circ(0, y, R - 3.4, 24)]);
  }
  const folded = (f, z, y, s) => { f.bx(0, y + 2.6, z, 19, 5.2, 16, 1.0, 'alu'); f.bx(0, y + 4.4, z + s * 17, 12, 4, 22, 1.2, 'alu'); if (f.hi) { f.side(9.4, y + 3, z, 3.4, 1.8, 'steel', 1, 14); f.side(-9.4, y + 3, z, 3.4, 1.8, 'steel', -1, 14); f.bx(0, y + 6.6, z + s * 20, 6, 0.8, 10, 0.3, 'steel'); } };

  const FORGE = {};
    // ================================================================ CORVUS C4: modern gas-operated carbine, sand handguard, reflex sight
    FORGE.corvus = f => {
      const hi = f.hi, by = 38;
      // upper receiver: shell with a real ejection port cut out of the right side
      const up = [[-14.8, 16], [14.8, 16], [16.8, 22], [16.8, 44], [13.4, 55, 4], [10, 64], [-10, 64], [-13.4, 55, 4], [-16.8, 44], [-16.8, 22]], port = [[-14.8, 16], [14.8, 16], [16.8, 22], [16.8, 27], [4, 27], [4, 50], [14.9, 50], [13.4, 55, 4], [10, 64], [-10, 64], [-13.4, 55, 4], [-16.8, 44], [-16.8, 22]];
      if (hi) { f.ext('z', up, -122, -64, 0.5, 'alu'); f.ext('z', port, -64, -4, 0.2, 'alu'); f.ext('z', up, -4, 101, 0.5, 'alu'); } else f.ext('z', up, -122, 101, 0, 'alu');
      f.rail(-406, 92, 73, 'alu'); f.ext('z', [[-10.4, 63], [10.4, 63], [9, 67], [-9, 67]], -122, 98, 0.4, 'alu');
      if (hi) {
        for (const s of SD) { f.ext('x', [[-118, 21, 2], [-70, 21, 2], [-66, 26, 2], [-66, 41, 3], [-118, 41, 3]], s * 16.4 - 0.9, s * 16.4 + 0.9, 0.6, 'alu'); f.ext('x', [[6, 21, 2], [96, 21, 2], [96, 33, 2], [62, 41, 4], [16, 41, 3], [6, 33, 3]], s * 16.4 - 0.8, s * 16.4 + 0.8, 0.6, 'alu'); }
        f.ext('y', [[16.5, 0], [21.5, 8, 2], [21.5, 14, 2], [16.5, 20]], 32, 47, 1.2, 'alu'); // brass deflector
        f.at(17, 44, 46, 0, 24, 0, g => { g.lathe(0, 0, [[-12, 6.4], [12, 6.4, 1], [12, 0]], 'alu', 24); g.ext('z', gear(14, 5.2, 5.9), 12, 15, 0.4, 'steel'); }); // forward assist
        f.bx(17.2, 25.4, -34, 1.6, 2.4, 60, 0.5, 'steel'); f.at(17.6, 24.4, -34, 0, 0, -68, g => g.ext('y', rr(0, 0, 21, 56, 3), 0, 1.4, 0.4, 'alu')); // open dust cover
        f.cyl(17.4, 24.6, -66, -2, 1.5, 'steel', 10); f.mark('caution', -17.35, 31, -92, 26, 'L');
      }
      // lower receiver with flared magazine well
      f.ext('x', [[-62, 17], [104, 17], [110, 8, 5], [105, -6, 8], [90, -13, 8], [54, -17, 6], [46, -25, 4], [8, -27, 4], [-12, -25, 3], [-44, -25, 2], [-62, -20]], -14.6, 14.6, 1.6, 'alu');
      f.ext('x', [[-117, 17], [-50, 17], [-47, 4], [-47, -57, 2], [-53, -62, 2], [-107, -62, 2], [-117, -52, 3]], -15.6, 15.6, 1.8, 'alu');
      if (hi) {
        f.ext('y', rr(0, -80, 35.4, 70, 6), -63.5, -55.5, 1.6, 'alu', [rr(0, -80, 25.4, 57, 2)]); for (const s of SD) { f.ext('x', [[-112, 11, 2], [-56, 11, 2], [-54, 2, 2], [-54, -48, 3], [-104, -48, 3], [-112, -42, 3]], s * 15.7 - 0.9, s * 15.7 + 0.9, 0.7, 'alu'); }
        f.mark('corvus1', -16.75, -6, -82, 43, 'L'); f.mark('corvus2', -16.75, -20, -84, 40, 'L'); f.mark('unit', -16.75, -37, -90, 17, 'L'); f.mark('corvus1', 16.75, -12, -83, 43, 'R'); f.mark('prop', 16.75, -26, -83, 44, 'R');
        pin(f, 8, -106, 3.6, 15.6); pin(f, 6, 90, 3.6, 14.6); pin(f, -1, 6, 2.7, 14.6); pin(f, 4, 34, 2.7, 14.6); f.at(-14.8, -10, -20, 0, -90, 0, g => g.head(1.6, 0.6, 'pin'));
        f.ext('x', [[-51, 13, 2], [-40, 13, 2], [-39, 2, 2], [-43, -11, 3], [-51, -11, 3], [-53, 0, 3]], -18.6, -14.8, 0.8, 'steel'); for (let i = 0; i < 4; i++) f.bx(-18.7, 9 - i * 2.4, -45.5, 0.7, 1.0, 9, 0.3, 'steel'); // bolt catch paddle
        f.side(15.4, -8, -42, 5.2, 2.2, 'steel', 1, 26, 0.7); f.at(17.6, -8, -42, 0, 90, 0, g => g.ext('z', gear(9, 3.4, 4.6), 0, 0.7, 0.3, 'steel')); f.ext('x', [[-54, -1, 2], [-36, -1, 5], [-34, -12, 3], [-38, -17, 2], [-54, -17, 2], [-54, -14, 1], [-39, -14, 2], [-37, -10, 2], [-38, -4, 3], [-54, -4, 1]], 14.4, 17.2, 0.6, 'alu');
        for (const s of SD) { f.side(s * 14.4, 1, 27, 6.2, 2.0, 'steel', s, 26, 0.7); f.at(s * 16.4, 1, 27, 0, 0, 0, g => g.ext('x', [[-19, 4.4, 2], [3.5, 3.6, 3], [3.5, -3.6, 3], [-15, 0.6, 2], [-20, 1.4, 1]], s > 0 ? 0 : -3.2, s > 0 ? 3.2 : 0, 0.7, 'steel')); f.mark('safe', s * 14.75, 10.8, 17, 7.6, s < 0 ? 'L' : 'R'); f.mark('semi', s * 14.75, 11.5, 30, 7.6, s < 0 ? 'L' : 'R'); f.mark('fire', s * 14.75, 4, 41, 7, s < 0 ? 'L' : 'R'); }
      }
      guard(f, -50, 6, -46, -61, 'alu', 10); trigger(f, -24, -20); grip(f, 'stip');
      // handguard, barrel, muzzle device
      slotGuard(f, by, -402, -122, 23.4, 8, 'tan', { pitch: 42, gap: 10, sw: 7.4, ring: true, slots: a => a > 60, noTop: true }); if (hi) { f.ext('z', circ(0, by, 25.6, 8, PI / 8), -128, -120, 0.9, 'alu', [circ(0, by, 17, 20)]); for (const s of SD) for (const z of [-134, -146]) f.at(s * 23.2, by, z, 0, 90 * s, 0, g => g.head(2.4, 0.9, 'torx')); f.mark('tide', -23.6, by + 0.2, -142.5, 0.01, 'L'); }
      f.lathe(0, by, [[-506, 7.6], [-420, 7.6], [-418, 8.6], [-372, 8.6], [-370, 11.4, 1], [-346, 11.4, 1], [-344, 9.4], [-200, 9.6], [-120, 12.5]], 'steel', 26); f.cyl(0, by + 17.5, -352, -120, 2.6, 'dsteel', 10); f.bx(0, by + 12, -358, 11, 14, 20, 1.6, 'steel');
      // three-prong flash hider with ports
      f.lathe(0, by, [[-520, 11.2], [-519, 12, 0.5], [-506, 12, 0.6], [-503, 10.4, 0.6], [-503, 7]], 'steel', 28); if (hi) { for (let i = 0; i < 4; i++) { const p = [], a0 = i * PI / 2 + PI / 4, w = 0.56; for (let k = 0; k <= 6; k++) p.push([Math.cos(a0 - w + w * k / 3) * 12, by + Math.sin(a0 - w + w * k / 3) * 12]); for (let k = 6; k >= 0; k--) p.push([Math.cos(a0 - w + w * k / 3) * 7.4, by + Math.sin(a0 - w + w * k / 3) * 7.4]); f.ext('z', p, -568, -519, 0.7, 'steel'); } f.pipe(0, by, -568, -562, 12.1, 7.4, 'steel', 28, 0.7); f.cyl(0, by, -519.6, -519, 7.6, 'black', 18); f.pipe(0, by, -512, -509, 12.6, 11, 'steel', 6, 0.5); } else f.cyl(0, by, -568, -519, 12, 'steel');
      // stock: tube, skeletonised body, cheek piece, pad
      f.lathe(0, by, [[100, 14.6], [232, 14.6, 1], [232, 0]], 'alu', 30); if (hi) { f.lathe(0, by, [[101, 18], [103, 18.6, 0.6], [109, 18.6, 0.6], [109, 14]], 'steel', 30); for (let i = 0; i < 4; i++) f.at(0, by, 105, 0, 0, i * 90 + 20, g => g.bx(0, 18.4, 0, 4, 1.6, 5, 0.3, 'black')); f.bx(0, 26, 101, 32, 30, 4, 1.4, 'steel'); qd(f, -17, 20, 101, -1); }
      f.ext('x', [[134, 57, 3], [262, 59, 8], [270, 50, 4], [275, -66, 5], [262, -80, 6], [250, -72, 6], [232, -22, 12], [168, 10, 14], [134, 18, 4]], -15.5, 15.5, 3.2, 'tan2', hi ? [[[186, 17, 5], [250, 17, 5], [256, -36, 4], [250, -44, 4], [234, -8, 14], [196, 9, 8]]] : null);
      f.ext('z', [[-16.5, 46], [16.5, 46], [17.2, 56, 3], [11.5, 64.5, 5], [-11.5, 64.5, 5], [-17.2, 56, 3]], 142, 252, 2.6, 'tan2'); f.ext('x', [[268, 58, 3], [282, 52, 5], [286, -10, 40], [285, -72, 5], [270, -80, 3]], -16, 16, 3, 'rub');
      if (hi) { for (let i = 0; i < 8; i++) f.bx(0, 42 - i * 14, 285.4, 26, 5, 2.6, 0.9, 'rub'); for (let i = 0; i < 7; i++) f.bx(0, 64.3, 162 + i * 11, 19, 0.9, 5, 0.4, 'tstip'); f.bx(0, 8, 154, 10, 14, 26, 2, 'poly'); qd(f, -15.5, -20, 248, -1); qd(f, 15.5, -20, 248, 1); for (const s of SD) { f.screw(s * 15.6, 24, 146, 2.6, s, 'hex'); f.ext('x', [[146, 32, 2], [250, 33, 4], [250, 41, 4], [146, 41, 2]], s * 15.6 - 0.7, s * 15.6 + 0.7, 0.5, 'tan2'); } f.mark('tide', -16.4, 37, 200, 40, 'L'); }
      // rail furniture
      folded(f, -388, 73, 1); folded(f, 78, 73, -1); if (hi) torch(f, -34, by + 9, -416, 82, 11.5, -1); else f.cyl(-34, by + 9, -416, -334, 13, 'alu', 16);
      f.ext('z', [[-24, by - 4], [-24, by + 14], [-29, by + 19, 3], [-40, by + 21, 4], [-42, by + 17, 2], [-33, by + 13, 4], [-31, by + 2, 3], [-28, by - 4]], -378, -356, 0.8, 'alu'); if (hi) { f.screw(-30.8, by + 1, -367, 2.6, -1, 'hex'); f.cord([[-34, by + 14, -334, 1.7], [-31, by + 24, -326, 1.7], [-23, by + 30, -312, 1.7], [-19, by + 33, -280, 1.7], [-17.6, by + 33, -230, 1.7], [-17, by + 33, -196, 1.7]], 'rub', 8); f.bx(-15.4, by + 33.6, -176, 8, 5, 42, 1.8, 'rub'); for (let i = 0; i < 6; i++) f.bx(-15.4, by + 36.2, -190 + i * 5.6, 5.4, 0.7, 2.6, 0.3, 'poly'); f.bx(-17, by + 32, -262, 7, 8, 5, 1.2, 'poly'); f.bx(-17, by + 32, -216, 7, 8, 5, 1.2, 'poly'); }
      f.ext('x', [[-352, 16], [-318, 16], [-321, 4, 4], [-338, -4, 5], [-347, 0, 4]], -9.5, 9.5, 1.8, 'poly'); if (hi) loopSling(f, -24, by - 14, -384, -1);
      // moving parts
      f.use('bolt'); f.lathe(0, by, [[-66, 0], [-66, 11.6, 0.8], [-4, 11.6, 0.8], [-4, 0]], 'bright', 26); if (hi) { f.bx(11, 38, -24, 2.2, 6, 30, 0.6, 'dsteel'); f.pipe(0, by, -58, -54, 11.9, 10, 'dsteel', 26, 0.4); }
      f.use('ch').ext('y', [[-7, 88, 1], [7, 88, 1], [8, 101, 2], [23, 100, 2], [24.5, 105, 2], [20, 113, 4], [9, 117, 3], [-9, 117, 3], [-20, 113, 4], [-24.5, 105, 2], [-23, 100, 2], [-8, 101, 2]], 55.6, 63.2, 1.4, 'alu2'); if (hi) for (const s of SD) for (let i = 0; i < 4; i++) f.at(s * (13 + i * 2.8), 59.4, 114.4 - i * 1.0, 0, s * 24, 0, g => g.bx(0, 0, 0, 1.2, 6.4, 2.4, 0.35, 'alu2'));
      f.use('mag'); magazine(f, { y: 8, z: -80, a: 4, arc: 21, len: 176, w: 23.4, d: 57, r: 2.4, mat: 'poly', ribs: [[82, 90], [98, 106], [114, 122], [130, 138], [146, 154]], rh: 1.1 });
      onMag(f, 178, g => { g.bx(0, 0, -0.5, 28.5, 8, 64, 2.4, 'poly2'); g.bx(0, -5, 14, 18, 3, 26, 1.2, 'rub'); }); if (hi) { onMag(f, 0, g => { g.round(-3, 3, 27, 0.98, 'rifle', 14); g.round(4, -5.6, 27, 0.98, 'rifle', 12); for (const s of SD) g.bx(s * 9.8, 3, 6, 2.2, 8, 36, 0.8, 'poly'); }); for (const s of SD) { onMag(f, 118, g => { g.bx(s * 11.9, 0, 9, 1.0, 74, 7, 0.4, 'smoke'); }); for (let i = 0; i < 8; i++) onMag(f, 86 + i * 9.2, g => g.bx(s * 12.35, 0, 9, 0.5, 5.2, 5, 0.2, 'brass')); } f.mark('rounds', -13.2, -98, -101, 7, 'L', -12); }
      f.use('body'); const eye = reflex(f, -34, 73, 0) / 1000; Object.assign(f.meta, { muzzle: [0, 0.038, -0.570], eye, left: [0, 0.034, -0.262, 0.030], magP: [0, -0.10, -0.095], port: [0.02, 0.042, -0.03] });
    };

    // ================================================================ DRAVIK 74: stamped steel rifle with laminated wood, open sights
    FORGE.dravik = f => {
      const hi = f.hi, by = 16, WD = (t, a) => 1 + (Math.sin(a) < 0.35 && Math.sin(a) > -0.75 && t > 0.14 && t < 0.86 ? 0.035 * Math.sin(t * 44) : 0);
      f.ext('x', [[-135, -20, 2], [-135, 31, 1], [106, 31, 1], [119, 14, 8], [109, -27, 4], [-46, -30, 2], [-56, -26, 2], [-128, -26, 3]], -15.4, 15.4, 1.5, 'steel');
      // ribbed dust cover with a cut-out for the bolt
      const cv = [[-14.6, 29], [14.6, 29], [14.6, 42, 3], [10.8, 52, 6], [4, 57, 6], [-4, 57, 6], [-10.8, 52, 6], [-14.6, 42, 3]], pc = [[-14.6, 29], [1, 29], [1, 46.5], [13.2, 46.5], [10.8, 52, 6], [4, 57, 6], [-4, 57, 6], [-10.8, 52, 6], [-14.6, 42, 3]];
      if (hi) { f.ext('z', cv, -104, -72, 0.4, 'steel'); f.ext('z', pc, -72, -4, 0.2, 'steel'); f.ext('z', cv, -4, 100, 0.5, 'steel'); const rb = cv.map(p => [p[0] * 1.045, 29 + (p[1] - 29) * 1.045, p[2]]); for (const z of [-96, -84, 12, 28, 44, 60, 76]) f.ext('z', rb, z, z + 6.4, 1.1, 'steel'); f.ext('z', [[-12, 31], [12, 31], [12, 45, 4], [6, 53, 5], [-6, 53, 5], [-12, 45, 4]], 100, 106, 1, 'dsteel'); f.bx(0, 40, 107, 8, 9, 6, 1.5, 'dsteel'); } else f.ext('z', cv, -104, 102, 0, 'steel');
      if (hi) {
        for (const s of SD) {
          f.ext('x', [[-128, 4, 4], [-60, 4, 4], [-56, -20, 4], [-124, -20, 4]], s * 15.4 - 0.9, s * 15.4 + 1.0, 0.8, 'steel'); f.bx(s * 15.7, 27.6, -14, 1.5, 3.4, 232, 0.7, 'steel'); f.ext('x', [[-20, 18, 4], [52, 18, 4], [58, 13, 4], [52, 9, 4], [-20, 9, 4]], s * 15.4 - 0.6, s * 15.4 + 0.6, 0.5, 'steel');
          for (const [y, z, r] of [[14, -122, 3.0], [-23, -58, 2.6], [12, -48, 2.8], [-12, 60, 2.6], [16, 98, 3.0], [-14, 98, 3.0], [22, -122, 2.4]]) f.at(s * 15.5, y, z, 0, 90 * s, 0, g => g.lathe(0, 0, [[0, r * 1.15], [0.8, r, 0.5], [1.3, r * 0.55, 0.4], [1.3, 0]], 'dsteel', 16));
        }
        pin(f, -1, 4, 2.4, 15.3); pin(f, 1, 30, 2.4, 15.3); f.mark('dravik1', -15.72, 0, 22, 44, 'L'); f.mark('dravik2', -15.72, -12, 22, 46, 'L'); f.mark('prop', 15.72, -8, -20, 40, 'R');
        // selector lever on the right side
        f.ext('x', [[84, -6, 6], [89, 4, 7], [76, 12, 6], [-2, 30, 2], [-8, 27, 3], [-6, 20, 3], [58, 2, 8]], 16.0, 17.8, 0.6, 'steel'); f.side(17.4, 2, 79, 5.2, 2.4, 'dsteel', 1, 22, 0.8); f.ext('x', [[-4, 28, 1], [8, 25, 1], [8, 19, 1], [-4, 21, 1]], 17, 22, 0.8, 'steel'); f.mark('safe', 15.72, 22.5, -30, 7, 'R'); f.mark('auto', 15.72, 14, -30, 7, 'R'); f.mark('semi', 15.72, 5, -30, 7, 'R');
        // optic side rail
        f.ext('x', [[-34, -4, 2], [56, -4, 2], [60, 4, 3], [52, 12, 2], [-30, 12, 2], [-38, 4, 3]], -18.6, -15.4, 0.8, 'steel', [[[-12, 1, 2], [34, 1, 2], [34, 7, 2], [-12, 7, 2]]]); for (const z of [-24, 46]) f.screw(-18.6, 4, z, 2.4, -1, 'pin');
        f.bx(0, -28, -50, 9, 5, 12, 1.2, 'steel'); f.ext('x', [[-54, -26], [-44, -26], [-43, -50, 3], [-49, -53, 2], [-54, -48, 2]], -6, 6, 1, 'steel');
      }
      guard(f, -46, 6, -28, -60, 'steel', 12); trigger(f, -26, -20); grip(f, 'wood2', { z: -2, k: 0.94 });
      // gas system, barrel, compensator
      f.lathe(0, by, [[-526, 7.6], [-300, 8.4], [-150, 9.6], [-130, 12]], 'steel', 26); f.lathe(0, 46, [[-378, 0], [-378, 7], [-374, 9.6, 0.8], [-150, 9.6]], 'steel', 24); f.ext('x', [[-382, 8, 2], [-352, 8, 2], [-344, 38, 4], [-344, 56, 3], [-372, 56, 3], [-382, 40, 6]], -10, 10, 2, 'steel'); if (hi) { for (let i = 0; i < 4; i++) f.at(0, 46, -340 - i * 0, 0, 0, i * 90 + 45, g => g.bx(0, 9.4, 3, 3.4, 1, 6, 0.4, 'black')); f.pipe(0, by, -386, -346, 13, 8, 'steel', 26, 1.2); }
      f.lathe(0, by, [[-530, 9.4], [-526, 11.4, 1], [-516, 11.4, 1], [-514, 8]], 'steel', 26); f.pipe(0, by, -546, -526, 12.2, 7, 'steel', 28, 0.9);
      if (hi) { const p = [], n = 10; for (let k = 0; k <= n; k++) { const a = PI * 0.86 + (PI * 1.28) * k / n; p.push([Math.cos(a) * 12.2, by + Math.sin(a) * 12.2]); } for (let k = n; k >= 0; k--) { const a = PI * 0.86 + (PI * 1.28) * k / n; p.push([Math.cos(a) * 7.6, by + Math.sin(a) * 7.6]); } f.ext('z', p, -566, -545.4, 0.8, 'steel'); f.cyl(0, by, -545.5, -545, 7.2, 'black', 18); for (const a of [40, 140]) f.at(0, by, -536, 0, 0, a - 90, g => g.ext('y', rr(0, 0, 4.2, 12, 2), 11.6, 12.5, 0.1, 'black')); } else f.cyl(0, by, -566, -546, 12, 'steel');
      f.cyl(0, -2, -508, -330, 2.5, 'dsteel', 10); if (hi) { f.lathe(0, -2, [[-514, 0], [-514, 3.4, 0.6], [-504, 3.4, 0.6], [-503, 2.5]], 'dsteel', 14); f.bx(0, 3, -478, 8, 12, 10, 2, 'steel'); }
      // front sight tower, post top on the sight line
      f.ext('x', [[-496, 8, 3], [-462, 8, 3], [-466, 30, 5], [-470, 64, 2], [-489, 64, 2], [-492, 30, 5]], -7.4, 7.4, 1.8, 'steel', hi ? [[[-484, 34, 3], [-474, 34, 3], [-475, 54, 3], [-484, 54, 3]]] : null); f.pipe(0, by, -497, -461, 12.8, 8, 'steel', 26, 1.4);
      f.ext('z', [[-9.6, 60, 1], [9.6, 60, 1], [11.6, 74, 6], [10.6, 90, 2], [7.4, 92.5, 1.5], [8.4, 75, 7], [5.5, 66.5, 3], [-5.5, 66.5, 3], [-8.4, 75, 7], [-7.4, 92.5, 1.5], [-10.6, 90, 2], [-11.6, 74, 6]], -487, -472, 0.8, 'steel'); f.top(0, 65, -479.5, 2.6, 4, 'dsteel', 14, 0.6); f.top(0, 66, -479.5, 1.15, 17.5, 'dsteel', 12, 0.2);
      // tangent rear sight
      f.ext('x', [[-150, 28], [-98, 28], [-98, 54, 2], [-106, 63, 2], [-146, 63, 3], [-152, 52, 4]], -11.5, 11.5, 1.8, 'steel'); f.ext('x', [[-149, 63, 1], [-104, 71, 1], [-104, 74.5, 1], [-149, 67.5, 1]], -7.2, 7.2, 0.7, 'dsteel'); if (hi) { f.bx(0, 70.4, -128, 19, 6, 8, 1.4, 'steel', 10); f.side(9, 70.4, -128, 3.4, 2.6, 'steel', 1, 18, 0.6); for (let i = 0; i < 6; i++) f.bx(4.6, 71.9 + i * 0.9 * 0.18 * 5 - 2.6, -120 + i * 4.6 - 1, 3.4, 0.4, 0.7, 0, 'white', 10); }
      f.ext('z', [[-6, 70, 1], [6, 70, 1], [8.2, 77, 2], [8.2, 86, 1.4], [2.3, 86, 0.3], [2.3, 78.6, 1], [-2.3, 78.6, 1], [-2.3, 86, 0.3], [-8.2, 86, 1.4], [-8.2, 77, 2]], -107, -104, 0.5, 'dsteel');
      // laminated wood
      f.organ([[8, -334, 17, 17, 0.62, 90], [6, -318, 19.5, 19.5, 0.62, 90], [4, -270, 21.6, 21.4, 0.66, 90], [3, -220, 22.0, 22.4, 0.66, 90], [4, -170, 20.4, 21.2, 0.64, 90], [5, -138, 18, 20, 0.6, 90]], 'wood', hi ? 34 : 14, 0.25, hi ? WD : null); f.organ([[47, -334, 12.0, 10.5, 0.72, 90], [48, -300, 14.0, 12.4, 0.74, 90], [48, -240, 14.8, 13.2, 0.76, 90], [47, -170, 14.2, 12.6, 0.74, 90], [46, -152, 13, 11.6, 0.7, 90]], 'wood', hi ? 28 : 12, 0.25);
      f.ext('z', [[-17, -8, 4], [17, -8, 4], [19, 22, 6], [13, 32, 3], [13, 54, 6], [-13, 54, 6], [-13, 32, 3], [-19, 22, 6]], -346, -331, 1.8, 'steel'); if (hi) { f.side(18.4, 14, -338, 3, 2.2, 'dsteel', 1, 14); for (const s of SD) for (const z of [-292, -256, -220]) f.at(s * 13.8, 49, z, 0, 90 * s, 0, g => g.ext('z', rr(0, 0, 20, 6.5, 3.2), -0.6, 0.9, 0.2, 'black')); }
      // stock with cloth wrap and steel butt plate
      f.organ([[5, 106, 14.6, 18.5, 0.6, 90], [2, 146, 15.4, 19.5, 0.62, 90], [-10, 188, 16.6, 26, 0.66, 90], [-29, 230, 17.6, 38, 0.68, 90], [-47, 268, 18.4, 50, 0.68, 90], [-58, 291, 18.6, 57, 0.66, 90]], 'wood', hi ? 30 : 14, 0.2); f.ext('x', [[289, 0, 3], [297, -1, 4], [299.5, -60, 30], [297, -117, 5], [289, -116, 3]], -18, 18, 1.8, 'steel');
      if (hi) { for (let i = 0; i < 6; i++) { const z = 176 + i * 8.6, t = (z - 146) / 122, y = lerp(-2, -40, t * 0.86); f.organ([[y + 1.6, z, 17.4 + t * 1.2, lerp(23, 45, t * 0.98), 0.66, 90], [y - 0.6, z + 8.2, 17.6 + t * 1.2, lerp(25, 47, t * 0.98), 0.66, 90]], i % 2 ? 'strap2' : 'strap', 26, 0.4); } f.screwB(0, -30, 300, 3.4, 'slot'); f.screwB(0, -92, 299, 3.4, 'slot'); loopSling(f, -17, -14, 160, -1); loopSling(f, -10, 10, -364, -1); }
      f.use('bolt'); f.lathe(0, 37, [[-74, 0], [-74, 11.4, 1], [-2, 11.4, 1], [-2, 0]], 'bright', 24); f.at(9, 38, -56, 0, 90, -4, g => { g.lathe(0, 0, [[0, 4], [6, 3.2], [15, 3.4], [20, 4.4, 1.4], [23, 3.8, 1], [23, 0]], 'steel', 20); }); if (hi) f.bx(12, 37, -30, 2, 7, 44, 0.8, 'dsteel');
      f.use('mag'); magazine(f, { y: -12, z: -88, a: 3, arc: 40, len: 212, w: 25.4, d: 64, r: 3, mat: 'amber2', ribs: [[44, 54], [66, 76], [88, 98], [110, 120], [132, 142], [154, 164]], rh: 1.0 }); onMag(f, 212, g => { g.bx(0, 0, 0, 29, 6, 68, 1.6, 'steel'); }); onMag(f, 28, g => g.bx(0, 0, -1, 27.4, 26, 66, 1.2, 'steel')); if (hi) { onMag(f, 0, g => { g.round(-3.4, 3, 30, 1.04, 'rifle', 14); g.round(4, -5.4, 30, 1.04, 'rifle', 12); for (const s of SD) g.bx(s * 10.4, 3, 6, 2.4, 9, 40, 0.9, 'steel'); }); f.mark('unit', -13.8, -86, -97, 14, 'L', -10); }
      f.use('body'); Object.assign(f.meta, { muzzle: [0, 0.016, -0.565], eye: 0.0835, left: [0, 0.018, -0.235, 0.034], magP: [0, -0.10, -0.10], port: [0.02, 0.036, -0.03] });
    };

    // ================================================================ WASP-9: suppressed submachine gun, polymer shell, fore grip, holographic sight
    FORGE.wasp = f => {
      const hi = f.hi, by = 30;
      const up = [[-14, 3], [14, 3], [17, 9, 2], [17, 45, 3], [11.5, 59, 5], [-11.5, 59, 5], [-17, 45, 3], [-17, 9, 2]], pc = [[-14, 3], [14, 3], [17, 9, 2], [17, 26], [3, 26], [3, 46], [16.6, 46], [11.5, 59, 5], [-11.5, 59, 5], [-17, 45, 3], [-17, 9, 2]];
      if (hi) { f.ext('z', up, -170, -84, 0.8, 'poly2'); f.ext('z', pc, -84, -26, 0.2, 'poly2'); f.ext('z', up, -26, 84, 0.8, 'poly2'); } else f.ext('z', up, -170, 84, 0, 'poly2');
      f.rail(-166, 80, 67, 'alu'); f.ext('z', [[-10.6, 57], [10.6, 57], [9.2, 61.5], [-9.2, 61.5]], -166, 80, 0.4, 'alu');
      // integral suppressor
      f.lathe(0, by, [[-427, 7], [-427, 15, 1.2], [-420, 21.4, 2.2], [-300, 21.4], [-168, 21.4]], 'alu', 44); f.lathe(0, by, [[-424, 0], [-424, 7.2], [-427, 7.2]], 'black', 20);
      if (hi) {
        for (const z of [-418, -404, -396, -302]) f.pipe(0, by, z - 1.6, z + 1.6, 22.1, 19, 'alu2', 44, 0.6); for (let i = 0; i < 14; i++) f.at(0, by, 0, 0, 0, i * 360 / 14, g => g.ext('y', rr(0, -349, 4.4, 78, 2.2), 20.9, 22.4, 0.7, 'alu')); f.mark('heat', -21.6, by + 0, -412, 0.01, 'L');
        for (let i = 0; i < 6; i++) f.at(0, by, 0, 0, 0, i * 60 + 30, g => g.top(0, 20.6, -411, 1.6, 1.2, 'black', 10, 0));
      }
      // handguard with heat vents, sling loop, foregrip
      f.ext('z', [[-14, -8, 3], [14, -8, 3], [21, 0, 4], [23, 18, 4], [23.6, 34, 3], [20.4, 38, 1.5], [20, 30, 3], [-20, 30, 3], [-20.4, 38, 1.5], [-23.6, 34, 3], [-23, 18, 4], [-21, 0, 4]], -306, -170, 1.6, 'poly'); f.ext('x', [[-312, 14, 2], [-304, 24, 2], [-300, 24, 2], [-300, -6, 2], [-308, -3, 3]], -20, 20, 1.6, 'poly2');
      if (hi) { for (const s of SD) { for (let i = 0; i < 4; i++) f.at(s * 23.3, 24, -196 - i * 28, 0, 90 * s, 0, g => g.ext('z', rr(0, 0, 20, 7, 3.4), -1.0, 0.5, 0.2, 'black')); f.ext('x', [[-292, 8, 3], [-184, 8, 3], [-180, 2, 3], [-288, 2, 3]], s * 22 - 1, s * 22 + 0.6, 0.6, 'poly2'); f.screw(s * 22.6, 13, -178, 2.6, s, 'torx'); } laserBox(f, 33.4, 24, -262, 1); f.bx(24, 24, -262, 6, 12, 44, 1.2, 'alu'); }
      f.organ([[-6, -262, 13.5, 21, 0.62, 0], [-18, -263, 13.0, 18, 0.7, -4], [-40, -266, 14.2, 17.4, 0.8, -7], [-62, -269, 13.6, 17, 0.8, -7], [-80, -271, 14.4, 18.4, 0.7, -7]], 'stip', hi ? 26 : 12, 0.18, hi ? (t, a) => 1 + (Math.sin(a) > 0.2 || Math.sin(a) < -0.2 ? 0.035 * Math.sin(t * 26) : 0) : null);
      // lower: magazine well, trigger housing
      f.ext('x', [[-160, 8], [-100, 8], [-98, -34, 3], [-103, -39, 2], [-155, -39, 2], [-161, -32, 3]], -14.6, 14.6, 2, 'poly'); f.ext('x', [[-102, 8], [86, 8], [92, 2, 5], [88, -10, 6], [58, -19, 6], [46, -27, 4], [-4, -28, 4], [-46, -26, 3], [-64, -14, 6], [-102, -14]], -14.6, 14.6, 2, 'poly');
      if (hi) {
        f.ext('y', rr(0, -129, 33, 64, 5), -41, -34, 1.6, 'poly', [rr(0, -129, 23, 46, 2)]); for (const s of SD) { f.ext('x', [[-152, 2, 3], [-108, 2, 3], [-107, -28, 3], [-150, -28, 3]], s * 14.7 - 0.8, s * 14.7 + 0.8, 0.6, 'poly'); for (let i = 0; i < 6; i++) f.bx(s * 15.4, -4 - i * 4, -129, 1.2, 1.7, 32, 0.5, 'poly'); pin(f, 0, -92, 2.8, 14.7); f.ext('x', [[-70, 22, 3], [70, 22, 3], [76, 14, 3], [-64, 14, 3]], s * 17 - 0.8, s * 17 + 0.7, 0.6, 'poly2'); f.screw(s * 17, 38, 62, 2.6, s, 'torx'); f.screw(s * 17, 38, -160, 2.6, s, 'torx'); f.side(s * 14.6, -4, 26, 6, 2.4, 'steel', s, 24, 0.7); f.at(s * 17, -4, 26, 0, 0, 0, g => g.ext('x', [[-17, 4, 2], [3.4, 3.4, 3], [3.4, -3.4, 3], [-14, 0, 2]], s > 0 ? 0 : -2.8, s > 0 ? 2.8 : 0, 0.7, 'steel')); f.mark('safe', s * 14.85, 5, 16, 6.6, s < 0 ? 'L' : 'R'); f.mark('auto', s * 14.85, -3, 40, 6.6, s < 0 ? 'L' : 'R'); }
        pin(f, 0, 70, 3.2, 14.6); f.ext('x', [[-98, -20, 2], [-84, -20, 2], [-82, -40, 3], [-90, -44, 2], [-96, -36, 3]], -6, 6, 1, 'steel'); f.mark('wasp1', -17.2, 32, 34, 46, 'L'); f.mark('wasp2', -17.2, 8, -60, 42, 'L'); f.mark('prop', 17.2, 34, 30, 42, 'R'); f.bx(17.4, 23.6, -55, 1.4, 2.2, 56, 0.5, 'steel'); f.ext('y', [[16.6, -26], [21, -20, 2], [21, -14, 2], [16.6, -8]], 30, 44, 1.2, 'poly');
      }
      guard(f, -50, 6, -24, -61, 'poly', 12); trigger(f, -24, -20); grip(f, 'stip');
      // cocking tube slot on the left, closed cap, sliding stock
      f.cyl(0, 40, 82, 98, 20, 'poly', 30, 2); if (hi) { f.ext('z', rr(0, 34, 38, 46, 7), 82, 92, 1.8, 'poly'); qd(f, -19, 34, 87, -1); f.bx(-17.1, 45, -122, 1.2, 6, 62, 0.4, 'black'); }
      for (const s of SD) f.bx(s * 12.5, 40, 172, 5, 11, 160, 1, 'steel'); if (hi) for (const s of SD) for (let i = 0; i < 5; i++) f.at(s * 15.1, 40, 130 + i * 18, 0, 90 * s, 0, g => g.cyl(0, 0, 0, 0.3, 2.6, 'black', 12));
      f.ext('x', [[238, 52, 4], [262, 53, 4], [268, 44, 6], [270, -66, 6], [256, -76, 6], [248, -70, 6], [240, -20, 14], [236, 24, 6]], -16, 16, 2.6, 'poly'); f.ext('x', [[265, 50, 3], [276, 46, 5], [280, -10, 40], [278, -68, 5], [266, -72, 3]], -16.4, 16.4, 2.6, 'rub'); if (hi) { for (let i = 0; i < 7; i++) f.bx(0, 38 - i * 15, 279, 26, 5, 2.6, 0.9, 'rub'); f.bx(0, 55, 226, 24, 8, 40, 3, 'poly'); }
      f.use('bolt'); f.lathe(0, 36, [[-86, 0], [-86, 11.6, 0.8], [-24, 11.6, 0.8], [-24, 0]], 'bright', 24); if (hi) f.bx(10.6, 36, -50, 2, 6, 32, 0.6, 'dsteel');
      f.use('ch'); f.at(-16.6, 45, -140, 0, -90, 0, g => { g.lathe(0, 0, [[0, 3.6], [8, 3.4], [16, 4.8, 1], [25, 5.4, 1.4], [27, 4.4, 1], [27, 0]], 'steel', 20); if (hi) for (let i = 0; i < 4; i++) g.pipe(0, 0, 15.6 + i * 2.6, 16.8 + i * 2.6, 5.9, 4, 'steel', 20, 0.3); });
      f.use('mag'); magazine(f, { y: -12, z: -129, a: -1, arc: 7, len: 184, w: 21, d: 43, r: 2.4, mat: 'steel', ribs: [[62, 70], [80, 88], [98, 106], [116, 124], [134, 142], [152, 160]], rh: 0.7 }); onMag(f, 185, g => { g.bx(0, 0, 0, 27, 9, 51, 2.4, 'poly'); g.bx(0, -5.4, 0, 16, 3, 24, 1, 'rub'); }); if (hi) { onMag(f, 0, g => { g.round(-1.5, 3, 15, 1, 'pistol', 16); for (const s of SD) g.bx(s * 9, 3, 2, 2, 7, 30, 0.7, 'steel'); }); for (let i = 0; i < 7; i++) onMag(f, 66 + i * 14, g => { for (const s of SD) g.side(s * 10.7, 0, 13, 2.0, 0.5, 'brass', s, 12, 0); }); }
      f.use('body'); const eye = holo(f, -30, 67) / 1000; Object.assign(f.meta, { muzzle: [0, 0.030, -0.43], eye, left: [0, -0.040, -0.268, 0.015], magP: [0, -0.10, -0.13], port: [0.02, 0.038, -0.05] });
    };

    // ================================================================ BREAKER 12: pump shotgun with heat shield, side saddle and ghost ring
    FORGE.breaker = f => {
      const hi = f.hi, by = 28, ty = -2;
      const pr = [[-16.4, -27, 2], [16.4, -27, 2], [17.6, -18, 3], [17.6, 27, 3], [11, 42, 7], [-11, 42, 7], [-17.6, 27, 3], [-17.6, -18, 3]], pc = [[-16.4, -27, 2], [16.4, -27, 2], [17.6, -18, 3], [17.6, 3], [4, 3], [4, 25], [17.6, 25], [11, 42, 7], [-11, 42, 7], [-17.6, 27, 3], [-17.6, -18, 3]];
      if (hi) { f.ext('z', pr, -124, -80, 1.0, 'steel'); f.ext('z', pc, -80, -4, 0.3, 'steel'); f.ext('z', pr, -4, 60, 0.6, 'steel'); } else f.ext('z', pr, -124, 60, 0, 'steel');
      f.ext('x', [[56, -27], [56, 41, 2], [78, 36, 14], [98, 16, 8], [96, -10, 8], [72, -25, 8]], -17.2, 17.2, 3.4, 'steel');
      f.rail(-104, 50, 50, 'alu'); f.ext('z', [[-10.4, 38], [10.4, 38], [9, 44], [-9, 44]], -106, 52, 0.6, 'alu');
      if (hi) {
        f.bx(0, -26.8, -60, 21, 2, 78, 0.4, 'black'); f.bx(0, -27.6, -46, 15, 1.6, 50, 0.5, 'dsteel', 3); for (const s of SD) { pin(f, -14, 8, 3.4, 17.4); pin(f, -14, 44, 3.4, 17.4); f.ext('x', [[-116, 16, 3], [-88, 16, 3], [-88, -14, 3], [-116, -14, 3]], s * 17.5 - 0.8, s * 17.5 + 0.7, 0.6, 'steel'); f.ext('x', [[6, 22, 3], [58, 22, 3], [66, 12, 4], [58, 2, 3], [6, 2, 3]], s * 17.5 - 0.8, s * 17.5 + 0.7, 0.6, 'steel'); } f.side(17.4, -19, 16, 4.2, 5, 'steel', 1, 20, 1); f.side(-17.4, -19, 16, 4.2, 5, 'red', -1, 20, 1);
        f.mark('breaker1', 18.3, 14, 34, 42, 'R'); f.mark('breaker2', 18.3, 6, 33, 40, 'R'); f.mark('breaker1', -18.3, 14, 34, 42, 'L'); f.mark('prop', 17.75, -8, -40, 40, 'R');
      }
      // barrel, magazine tube, clamp
      f.lathe(0, by, [[-549, 9.2], [-549, 12.4, 0.8], [-530, 12.4], [-300, 12.8], [-122, 14.4]], 'steel', 32); f.lathe(0, by, [[-540, 0], [-540, 9.3], [-549, 9.3]], 'black', 24); f.lathe(0, ty, [[-526, 0], [-526, 10, 2], [-520, 14.6, 1.6], [-502, 14.6, 1], [-500, 12.6], [-122, 12.6]], 'steel', 30);
      f.ext('z', [[-13.5, -2, 9], [-10.5, -16.5, 7], [10.5, -16.5, 7], [13.5, -2, 9], [9, 13, 5], [14.6, 27, 9], [9, 42.5, 8], [-9, 42.5, 8], [-14.6, 27, 9], [-9, 13, 5]], -492, -474, 1.2, 'steel'); if (hi) { f.at(0, ty, -511, 0, 0, 0, g => g.ext('z', gear(26, 14.6, 15.5), -7, 7, 0.5, 'steel')); f.screw(9.8, 13, -483, 3, 1, 'hex'); f.screw(-9.8, 13, -483, 3, -1, 'slot'); f.pipe(0, by, -549, -544, 13.6, 10, 'steel', 32, 1.1); }
      // perforated heat shield
      if (hi) { slotGuard(f, by, -466, -162, 19.4, 12, 'steel', { pitch: 24, gap: 8, sw: 4.6, slots: a => a <= 95, skip: a => a > 95 }); for (const z of [-462, -166]) f.ext('z', circ(0, by, 20.6, 24, 0), z - 4, z + 4, 0.8, 'steel', [circ(0, by, 18, 24)]); } else f.cyl(0, by, -466, -162, 19, 'steel', 12);
      // sights: ghost ring and fibre bead at the same height
      f.ext('x', [[-546, 38], [-520, 38], [-523, 50, 2], [-532, 61, 2], [-542, 61, 2]], -3.2, 3.2, 1, 'steel'); f.cyl(0, 63.6, -545, -528, 2.4, 'steel', 14, 0.5); f.cyl(0, 66, -544, -529, 1.6, 'glow', 12, 0.4); f.bx(0, 63.4, -536, 5.4, 2.4, 14, 0.8, 'steel');
      f.bx(0, 53.5, 32, 25, 8, 22, 1.6, 'steel'); f.ext('z', circ(0, 66, 9.2, hi ? 28 : 12, 0), 30, 35, 0.9, 'steel', [circ(0, 66, 6.2, hi ? 28 : 12, 0)]); if (hi) { for (const s of SD) { f.ext('x', [[24, 56, 1], [42, 56, 1], [38, 74, 4], [28, 74, 4]], s * 12.2 - 1.3, s * 12.2 + 1.3, 0.7, 'steel'); f.side(s * 12.4, 54, 26, 3, 2, 'steel', s, 16, 0.6); } }
      guard(f, -42, 14, -26, -60, 'steel', 12); trigger(f, -24, -18); grip(f, 'stip');
      // stock
      f.organ([[8, 92, 14.6, 20, 0.62, 90], [4, 130, 15.6, 18, 0.66, 90], [-12, 176, 17.4, 26, 0.7, 90], [-34, 226, 18.6, 41, 0.7, 90], [-46, 272, 19, 51, 0.68, 90]], 'poly', hi ? 30 : 14, 0.2); f.ext('x', [[270, 4, 4], [288, 0, 6], [293, -46, 40], [289, -98, 6], [270, -98, 4]], -18.6, 18.6, 3.4, 'rub'); if (hi) { for (let i = 0; i < 6; i++) f.bx(0, -8 - i * 15, 291, 28, 6, 3, 1, 'rub'); for (const s of SD) f.ext('x', [[136, 8, 6], [252, -4, 8], [254, -30, 8], [214, -28, 14], [170, -10, 14]], s * 17 - 1.5, s * 17 + 1.8, 1, 'stip'); loopSling(f, 0, -72, 218, -1); }
      // side saddle with five spare shells
      f.ext('x', [[-112, 20, 3], [14, 20, 3], [14, -14, 3], [-112, -14, 3]], -20.4, -17.6, 0.8, 'alu'); if (hi) { f.screw(-20.4, 14, -106, 2.4, -1, 'hex'); f.screw(-20.4, 14, 8, 2.4, -1, 'hex'); f.screw(-20.4, -8, -106, 2.4, -1, 'hex'); } f.bx(-23.5, 4, -49, 7, 20, 122, 1.6, 'poly2');
      for (let i = 0; i < 5; i++) f.at(-30.5, -8, -98 + i * 24.6, -90, 0, 0, g => { if (hi) { g.pipe(0, 0, 2, 22, 11.8, 10.2, 'poly2', 26, 0.8); g.lathe(0, 0, [[-26, 0], [-26, 7, 1.2], [-22, 10], [30, 10]], 'shell', 24); g.lathe(0, 0, [[26, 10.15], [38, 10.2], [38.4, 11.1, 0.4], [40.4, 11.1, 0.4], [40.4, 3.4], [39.9, 3.1], [39.9, 0]], 'brass', 26); } else { g.cyl(0, 0, -26, 28, 10, 'shell', 8); g.cyl(0, 0, 28, 40, 10.6, 'brass', 8); } });
      f.use('bolt'); f.lathe(0, 14, [[-84, 0], [-84, 12.6, 1], [0, 12.6, 1], [0, 0]], 'bright', 26); if (hi) { f.bx(12, 14, -34, 2.4, 8, 40, 0.8, 'dsteel'); }
      f.use('pump'); if (hi) { const p = [[-394, 13.4]]; p.push([-394, 20, 1.5], [-388, 24.6, 2]); for (let i = 0; i < 10; i++) { const z = -380 + i * 13.4; p.push([z, 24.6, 0.8], [z + 2, 22.0, 0.8], [z + 5.4, 22.0, 0.8], [z + 7.4, 24.6, 0.8]); } p.push([-244, 24.6, 2], [-238, 20, 1.5], [-238, 13.4]); f.lathe(0, ty + 1, p, 'poly', 36); for (const s of SD) f.ext('x', [[-386, 6, 3], [-246, 6, 3], [-246, -4, 3], [-386, -4, 3]], s * 23.2 - 1.4, s * 23.2 + 1.4, 0.8, 'poly'); } else f.cyl(0, ty + 1, -394, -238, 24, 'poly', 12); for (const s of SD) f.bx(s * 14.2, 3, -186, 2.8, 9, 122, 0.6, 'steel');
      f.use('body'); Object.assign(f.meta, { muzzle: [0, 0.028, -0.55], eye: 0.066, left: [0, -0.001, -0.315, 0.0265], magP: [0, -0.04, -0.07], port: [0.022, 0.016, -0.04], leftOn: 'pump' });
    };

    // ================================================================ ANVIL 240: belt-fed machine gun with opening feed cover
    FORGE.anvil = f => {
      const hi = f.hi, by = 22;
      const pr = [[-20, -31, 3], [20, -31, 3], [23, -24, 3], [23, 42, 1], [-23, 42, 1], [-23, -24, 3]], pc = [[-20, -31, 3], [20, -31, 3], [23, -24, 3], [23, 8], [6, 8], [6, 32], [23, 32], [23, 42, 1], [-23, 42, 1], [-23, -24, 3]];
      if (hi) { f.ext('z', pr, -172, -104, 1.2, 'steel'); f.ext('z', pc, -104, -30, 0.3, 'steel'); f.ext('z', pr, -30, 112, 1.2, 'steel'); } else f.ext('z', pr, -172, 112, 0, 'steel'); f.ext('x', [[108, -28], [108, 42, 2], [122, 40, 8], [130, 18, 8], [124, -22, 6]], -21, 21, 2.4, 'steel');
      if (hi) {
        for (const s of SD) { f.ext('x', [[-164, 36, 2], [104, 36, 2], [104, 30, 2], [-164, 30, 2]], s * 23 - 0.9, s * 23 + 1.0, 0.6, 'steel'); f.ext('x', [[-20, 22, 3], [100, 22, 3], [100, 0, 3], [-10, 0, 5]], s * 23 - 0.9, s * 23 + 0.9, 0.7, 'steel'); for (const [y, z] of [[-14, -160], [-14, -118], [24, -160], [-14, 0], [-20, 60], [12, 108], [-20, 104]]) f.at(s * 23, y, z, 0, 90 * s, 0, g => g.lathe(0, 0, [[0, 3.8], [1, 3.4, 0.6], [1.6, 1.8, 0.4], [1.6, 0]], 'dsteel', 16)); }
        f.mark('anvil1', -24.0, 13, 44, 52, 'L'); f.mark('anvil2', -24.0, 4, 42, 50, 'L'); f.mark('anvil1', 24.0, 13, 44, 46, 'R'); f.mark('caution', 23.2, -6, -62, 30, 'R'); f.side(-22.6, -12, 34, 6.4, 2.4, 'steel', -1, 24, 0.7); f.at(-25, -12, 34, 0, 0, 0, g => g.ext('x', [[-17, 4, 2], [3.4, 3.4, 3], [3.4, -3.4, 3], [-14, 0, 2]], -2.8, 0, 0.7, 'steel')); f.mark('safe', -23.2, -4, 24, 7, 'L'); f.mark('fire', -23.2, -14, 48, 7, 'L');
        // feed tray seen when the cover is open, feed mouth on the left
        f.bx(0, 42.6, -30, 40, 1.6, 120, 0.4, 'dsteel'); for (const z of [-64, -26]) f.bx(-2, 43.8, z, 36, 1.6, 3, 0.5, 'steel'); f.bx(0, 43.5, 22, 12, 2, 30, 0.5, 'bright'); f.ext('z', [[-44, 30, 2], [-22, 34, 1], [-22, 42, 1], [-44, 38, 2]], -80, -10, 0.8, 'steel'); f.bx(-32, 34, -8, 22, 12, 3, 0.8, 'steel'); f.bx(-32, 34, -82, 22, 12, 3, 0.8, 'steel');
      }
      guard(f, -44, 12, -30, -63, 'steel', 13); trigger(f, -28, -18); grip(f, 'stip');
      // barrel group
      slotGuard(f, by, -372, -170, 27, 10, 'grnm', { pitch: 34, gap: 10, sw: 8, ring: true, slots: a => a > 20 }); f.lathe(0, by, [[-606, 9.4], [-420, 10.4], [-416, 13.4, 1], [-372, 13.6], [-240, 14.6], [-170, 17]], 'steel', 32); if (hi) { for (let i = 0; i < 7; i++) f.pipe(0, by, -404 + i * 4.8, -401.6 + i * 4.8, 16.4, 12, 'steel', 32, 0.5); f.pipe(0, by, -378, -368, 24, 14, 'steel', 30, 1.4); }
      // muzzle device: slotted cone
      f.lathe(0, by, [[-656, 8.4], [-656, 16.6, 1], [-650, 17.4, 1], [-622, 14.6, 1], [-606, 14.6, 1.2], [-603, 11], [-603, 9]], 'steel', 32); f.lathe(0, by, [[-640, 0], [-640, 8.5], [-656, 8.5]], 'black', 22); if (hi) for (let i = 0; i < 8; i++) f.at(0, by, -636, 0, 0, i * 45 + 22, g => g.at(0, 15.9, 0, -5, 0, 0, k => k.ext('y', rr(0, 0, 3.4, 22, 1.7), -0.4, 0.45, 0.1, 'black')));
      f.lathe(0, -9, [[-510, 0], [-510, 7, 1], [-502, 10.6, 1], [-372, 10.6], [-300, 10.6]], 'steel', 26); f.ext('x', [[-520, -16, 4], [-488, -20, 4], [-484, 32, 6], [-496, 38, 4], [-516, 36, 6]], -9.5, 9.5, 2, 'steel'); f.pipe(0, by, -518, -486, 15, 9, 'steel', 28, 1.4); if (hi) { f.at(0, -9, -512, 0, 0, 0, g => g.ext('z', gear(12, 7.6, 9.2), -3, 3, 0.5, 'steel')); f.ext('x', [[-512, 36], [-494, 36], [-497, 56, 2], [-509, 56, 2]], -4.5, 4.5, 1, 'steel'); for (const s of SD) f.ext('x', [[-511, 54, 1], [-495, 54, 1], [-497, 72, 3], [-509, 72, 3]], s * 7 - 1.4, s * 7 + 1.4, 0.7, 'steel'); f.top(0, 55, -503, 1.2, 12, 'dsteel', 12, 0.2); f.bx(0, 55, -503, 16, 3, 15, 0.8, 'steel'); }
      // folded bipod
      f.bx(0, -26, -470, 30, 12, 26, 3, 'steel'); for (const s of SD) { f.at(s * 15, -28, -462, 1.6, s * -1.2, 0, g => { g.lathe(0, 0, [[-4, 7], [0, 7.4, 1], [30, 7, 1], [32, 5.6], [150, 5.4], [152, 7, 0.8], [168, 6.4, 1], [172, 0]], 'steel', 18); if (hi) { for (let i = 0; i < 6; i++) g.pipe(0, 0, 40 + i * 14, 42 + i * 14, 6.2, 4, 'steel', 18, 0.3); g.bx(0, -3, 166, 15, 5, 20, 1.6, 'steel'); } }); }
      // folding carry handle on the barrel, angled to the left
      f.at(0, by, -214, 0, 0, 34, g => { for (const z of [-32, 30]) g.ext('z', [[-6, 24], [6, 24], [4.4, 47, 2], [-4.4, 47, 2]], z - 4, z + 4, 1, 'steel'); g.organ([[50, -42, 8, 7.4, 0.8, 90], [51, -20, 9.6, 9, 0.85, 90], [51, 14, 9.6, 9, 0.85, 90], [50, 38, 8, 7.4, 0.8, 90]], 'poly', hi ? 24 : 10, 0.3, hi ? (t, a) => 1 + 0.03 * Math.sin(t * 60) * (t > 0.12 && t < 0.88 ? 1 : 0) : null); });
      // stock
      f.ext('x', [[124, 34, 3], [262, 36, 8], [274, 26, 6], [276, -80, 6], [262, -94, 6], [248, -88, 6], [214, -34, 16], [164, -20, 16], [124, -14, 3]], -17.5, 17.5, 3.6, 'grn', hi ? [[[180, 8, 8], [244, 8, 8], [250, -40, 6], [240, -48, 6], [216, -14, 12], [186, -6, 8]]] : null); f.ext('x', [[270, 32, 4], [288, 26, 7], [293, -30, 40], [289, -88, 7], [272, -92, 4]], -18, 18, 3.4, 'rub'); if (hi) { for (let i = 0; i < 7; i++) f.bx(0, 16 - i * 15, 291, 28, 6, 3, 1, 'rub'); f.bx(0, 37, 200, 25, 4, 74, 1.8, 'poly'); for (const s of SD) { f.screw(s * 17.6, 22, 138, 3, s, 'hex'); f.screw(s * 17.6, -6, 138, 3, s, 'hex'); f.ext('x', [[134, 30, 3], [256, 30, 4], [256, 20, 4], [134, 20, 3]], s * 17.6 - 0.8, s * 17.6 + 0.8, 0.6, 'grn'); } qd(f, -17.5, -62, 258, -1); loopSling(f, -23, 8, -164, -1); f.mark('tide', -18.5, 25, 206, 38, 'L'); }
      // feed cover (hinged at the front)
      f.use('cover').ext('z', [[-22.4, 43], [22.4, 43], [22.4, 54, 3], [15, 70, 6], [-15, 70, 6], [-22.4, 54, 3]], -160, 96, 1.6, 'alu'); f.rail(-138, 78, 79, 'alu'); f.ext('z', [[-12, 68], [12, 68], [9.4, 73], [-9.4, 73]], -140, 80, 0.5, 'alu'); f.ext('x', [[92, 46, 2], [112, 46, 3], [116, 52, 4], [110, 58, 4], [92, 60, 2]], -13, 13, 1.4, 'steel');
      if (hi) { for (const s of SD) { for (const z of [-128, -92, -56, 24, 58]) f.ext('x', [[z, 50, 2], [z + 22, 50, 2], [z + 19, 61, 2], [z + 3, 61, 2]], s * 20.4 - 1.6, s * 20.4 + 1.6, 0.8, 'alu'); f.side(s * 22, 47, -156, 5.2, 2.6, 'steel', s, 20, 0.8); f.screw(s * 22.4, 48, 84, 2.4, s, 'torx'); } f.bx(-6, 42, -40, 10, 4, 70, 0.8, 'dsteel'); f.bx(8, 42.4, -40, 6, 3, 90, 0.6, 'steel'); f.top(-6, 40.6, -14, 4, 2, 'bright', 16); f.cord([[-14, 41, -120, 1.6], [2, 41, -80, 1.6], [-12, 41, -30, 1.6], [4, 41, 20, 1.6], [0, 41, 70, 1.6]], 'bright', 8); f.mark('arrow', 0, 0, 0, 0.01, 'T'); }
      const eye = reflex(f, 6, 79, 0) / 1000;
      // ammunition box and belt
      f.use('mag'); f.bx(-20, -96, -46, 82, 104, 126, 7, 'grn'); f.bx(-20, -45, -46, 74, 9, 116, 2.4, 'poly'); if (hi) { f.bx(-20, -40, -46, 40, 4, 80, 1, 'black'); for (const s of SD) { f.ext('x', [[-98, -58, 5], [6, -58, 5], [6, -136, 5], [-98, -136, 5]], -20 + s * 41 - 1, -20 + s * 41 + 1.0, 0.8, 'grn'); f.bx(-20 + s * 26, -96, 17.4, 9, 86, 2, 0.7, 'strap'); f.bx(-20 + s * 26, -96, -109.4, 9, 86, 2, 0.7, 'strap'); } f.bx(-20, -148.6, -46, 86, 4, 130, 1.6, 'poly'); f.mark('boxlbl', -62.3, -88, -46, 62, 'L'); f.mark('boxlbl', -20, -84, 17.6, 50, 'B'); f.bx(-20, -58, 18, 26, 12, 3, 1, 'steel'); f.bx(-62, -52, -46, 4, 7, 30, 1.2, 'poly'); f.cord([[-52, -38, 10, 3], [-46, -30, 10, 3], [-20, -28, 10, 3], [6, -30, 10, 3], [12, -38, 10, 3]], 'strap', 10, 0.5); }
      f.use('belt'); const B = [[-22, 44, 0], [-34.5, 41, 16], [-45, 33.6, 40], [-52, 23, 62], [-55.4, 10.4, 80], [-55.6, -2.6, 92], [-53, -15.4, 104], [-48, -27.4, 116], [-41, -38.4, 124]]; for (const [x, y, r] of [[4, 47.5, 0], [-9, 47.2, 0], ...B]) f.at(x, y, -12, 0, 0, r, g => { if (hi) { g.lathe(0, 0, [[-68, 0], [-67, 1.4, 0.6], [-56, 4.0, 3], [-46, 4.6]], 'copper', 14); g.lathe(0, 0, [[-48, 4.9], [-40, 5.0], [-37, 6.6, 1], [-2, 6.9], [-1, 6.1, 0.3], [0, 7, 0.3], [1.6, 7, 0.3], [1.6, 0]], 'brass', 16); g.pipe(0, 0, -26, -10, 7.8, 6.6, 'steel', 14, 0.3); g.bx(6.6, 0, -18, 6.4, 2.2, 9, 0.5, 'steel'); } else g.cyl(0, 0, -62, 1, 6, 'brass', 6); });
      f.use('bolt'); f.lathe(0, 20, [[-108, 0], [-108, 12, 1], [-28, 12, 1], [-28, 0]], 'bright', 22);
      f.use('ch'); f.ext('y', [[22, -100, 1], [30, -99, 2], [46, -103, 3], [48, -97, 3], [42, -90, 3], [30, -86, 3], [22, -86, 1]], 14, 25, 2, 'steel'); if (hi) f.bx(24.2, 19.5, -62, 2, 6, 84, 0.6, 'steel');
      f.use('body'); Object.assign(f.meta, { muzzle: [0, 0.022, -0.66], eye, left: [0, 0.018, -0.275, 0.029], magP: [-0.02, -0.09, -0.09], port: [0.026, 0.02, -0.06] });
    };

    // ================================================================ LONGREACH .338: bolt-action rifle in an aluminium chassis, large day scope
    FORGE.longreach = f => {
      const hi = f.hi, by = 34, sy = 96;
      // chassis
      f.ext('x', [[-186, 20], [108, 20], [116, 8, 6], [110, -14, 8], [60, -22, 8], [46, -29, 4], [-46, -31, 4], [-56, -36, 3], [-138, -36, 3], [-146, -28, 5], [-186, -24]], -20, 20, 3.2, 'tan');
      f.ext('z', [[-16, -30, 4], [16, -30, 4], [22.6, -22, 5], [22.6, 14, 3], [19, 22, 3], [-19, 22, 3], [-22.6, 14, 3], [-22.6, -22, 5]], -420, -184, 1.8, 'tan');
      if (hi) {
        for (const s of SD) { for (let i = 0; i < 5; i++) f.at(s * 22.6, -4, -212 - i * 42, 0, 90 * s, 0, g => { g.ext('z', rr(0, 0, 31, 8, 3.8), -1.2, 0.5, 0.3, 'black'); g.ext('z', rr(0, 0, 35, 12, 5.6), -0.8, 1.0, 0.6, 'tan', [rr(0, 0, 31.6, 8.6, 4)]); }); f.ext('x', [[-134, 12, 4], [-60, 12, 4], [-52, 2, 5], [-62, -26, 4], [-134, -26, 4]], s * 20 - 1, s * 20 + 0.9, 0.8, 'tan'); f.ext('x', [[-36, 14, 3], [96, 14, 3], [102, 4, 4], [92, -8, 5], [-20, -8, 6]], s * 20 - 1, s * 20 + 0.9, 0.8, 'tan'); f.screw(s * 20.9, 4, -148, 3, s, 'hex'); f.screw(s * 20.9, 4, 84, 3, s, 'hex'); qd(f, s * 20.4, -12, 98, s); }
        f.mark('longreach1', -21.0, 5, 26, 54, 'L'); f.mark('longreach2', -21.0, -3, 24, 50, 'L'); f.mark('longreach1', 21.0, 4, 0, 50, 'R'); f.mark('prop', 21.0, -14, -98, 40, 'R'); f.ext('z', [[-9, -31], [9, -31], [10.6, -34.6, 1], [10.6, -37, 0.6], [-10.6, -37, 0.6], [-10.6, -34.6, 1]], -410, -196, 0.5, 'alu'); for (let i = 0; i < 14; i++) f.bx(0, -37.2, -402 + i * 15, 21, 1.6, 6, 0.4, 'alu');
      }
      // barrel: fluted, heavy; brake
      f.lathe(0, by, [[-672, 10.4], [-470, 12.4], [-190, 14.6], [-184, 17.6]], 'steel', 34); if (hi) for (let i = 0; i < 8; i++) f.at(0, by, -440, 0.42, 0, i * 45 + 22, g => g.ext('y', rr(0, 0, 4.2, 330, 2), 12.0, 13.1, 0.2, 'black'));
      f.ext('z', rr(0, by, 38, 27, 6), -738, -668, 2.6, 'steel', hi ? [circ(0, by, 7.6, 20, 0)] : null); f.lathe(0, by, [[-700, 0], [-700, 7.7], [-738, 7.7]], 'black', 20); if (hi) { for (const s of SD) for (let i = 0; i < 3; i++) { f.at(s * 18.9, by, -724 + i * 19, 0, 90 * s, 0, g => g.ext('z', [[-6, -9.5, 2], [2, -9.5, 2], [6, 0, 3], [2, 9.5, 2], [-6, 9.5, 2], [-2, 0, 3]].map(p => [p[0] * s, p[1], p[2]]).slice()[s > 0 ? 'slice' : 'reverse'](), -4, 0.35, 0.3, 'black')); } f.pipe(0, by, -668, -660, 15, 10, 'steel', 30, 1.2); }
      // receiver
      f.lathe(0, by, [[-186, 18.6, 1.2], [-86, 18.6]], 'steel', 36); const R = 18.6, arc = (a0, a1, n) => { const o = []; for (let i = 0; i <= n; i++) { const a = (a0 + (a1 - a0) * i / n) * D; o.push([Math.cos(a) * R, by + Math.sin(a) * R]); } return o; }; if (hi) f.ext('z', [...arc(78, 338, 22), [4, by - 6], [4, by + 12]], -87, -8, 0.3, 'steel'); else f.cyl(0, by, -87, -8, 17, 'steel', 12); f.lathe(0, by, [[-9, 18.6], [104, 18.6, 1.4], [104, 10.6]], 'steel', 36); f.rail(-146, 76, 59, 'steel'); f.ext('z', [[-10, 48], [10, 48], [9, 54], [-9, 54]], -146, 76, 0.5, 'steel');
      guard(f, -44, 14, -28, -62, 'alu', 12); trigger(f, -26, -18); grip(f, 'stip', { z: 2 });
      // folding stock with cheek riser
      f.ext('x', [[108, 18, 4], [146, 16, 6], [256, 14, 6], [268, 6, 5], [270, -92, 6], [256, -104, 6], [240, -98, 6], [204, -62, 14], [166, -28, 16], [116, -14, 6]], -17, 17, 3.4, 'tan', hi ? [[[164, 0, 7], [240, 0, 7], [246, -60, 7], [236, -68, 7], [206, -40, 12], [172, -14, 10]]] : null); f.organ([[36, 138, 15, 9, 0.6, 90], [38, 160, 17, 11, 0.62, 90], [38, 224, 17, 11, 0.62, 90], [36, 246, 15, 9, 0.6, 90]], 'poly', hi ? 26 : 12, 0.35); for (const z of [164, 220]) f.cyl(0, 0, 0, 0.01, 0.01, 'steel', 4); if (hi) { for (const z of [166, 218]) f.at(0, 12, z, -90, 0, 0, g => g.cyl(0, 0, 0, 20, 4.6, 'steel', 18)); f.side(17, 8, 192, 7, 6, 'alu', 1, 26, 1); f.pipe(0, 2, 109, 117, 21, 4, 'steel', 30, 1.6); f.bx(-19, 2, 113, 6, 30, 14, 2, 'steel'); f.bx(0, -100, 252, 14, 12, 24, 2, 'poly'); f.top(0, -118, 252, 5, 16, 'steel', 18, 1); f.at(0, -118, 252, -90, 0, 0, g => g.ext('z', gear(20, 10, 11.4), -4, 4, 0.8, 'alu')); f.mark('tide', -18.1, 8.5, 210, 36, 'L'); }
      f.ext('x', [[268, 14, 4], [286, 10, 6], [291, -46, 40], [287, -100, 6], [270, -102, 4]], -18, 18, 3.4, 'rub'); if (hi) for (let i = 0; i < 7; i++) f.bx(0, 0 - i * 15, 289, 28, 6, 3, 1, 'rub');
      // bipod, folded forward
      f.bx(0, -42, -386, 34, 12, 34, 3, 'steel'); for (const s of SD) f.at(s * 21, -44, -372, 2, s * -0.8, 0, g => { g.lathe(0, 0, [[-60, 0], [-60, 5, 1], [-36, 5, 1], [-34, 7.4, 1], [100, 7, 1], [102, 5], [146, 5], [148, 8, 2], [160, 8, 3], [163, 0]], 'steel', 18); if (hi) for (let i = 0; i < 7; i++) g.pipe(0, 0, 4 + i * 12, 7 + i * 12, 7.8, 5, 'steel', 18, 0.4); });
      // scope: hollow tube ends with coated lenses
      const ob = -224; f.lathe(0, sy, [[ob, 27.6], [ob, 31, 0.8], [ob + 8, 31, 0.8], [ob + 9, 30, 0.4], [-168, 30, 4], [-128, 17.2, 4], [82, 17.2, 2], [100, 21, 3], [142, 22.4, 1.2], [166, 22.4, 1.4], [166, 19.6], [152, 19.2]], 'alu', 44, false); f.lathe(0, sy, [[-186, 0], [-186, 27.2], [ob, 27.7]].reverse(), 'poly', 40); f.lathe(0, sy, [[150, 0], [150, 19.3]].reverse(), 'poly', 36); f.cyl(0, sy, ob + 9, ob + 9.6, 27.6, 'glass', 40); f.cyl(0, sy, 153, 153.6, 19.3, 'glass', 36);
      f.top(0, sy + 14, -14, 13, 10, 'alu', 34, 1.2); f.top(0, sy + 24, -14, 15, 16, 'alu', 36, 1.4); f.side(14, sy, -14, 13, 9, 'alu', 1, 34, 1.2); f.side(23, sy, -14, 15, 15, 'alu', 1, 36, 1.4); f.side(-14, sy, -14, 12, 8, 'alu', -1, 34, 1.2); f.side(-22, sy, -14, 14.6, 12, 'alu', -1, 34, 1.4);
      if (hi) {
        for (const [x, y, ax] of [[0, sy + 24, 't'], [23, sy, 'r'], [-22, sy, 'l']]) f.at(x, y, -14, ax === 't' ? -90 : 0, ax === 't' ? 0 : ax === 'r' ? 90 : -90, 0, g => { const h = ax === 'l' ? 12 : ax === 'r' ? 15 : 16; g.ext('z', gear(32, 14.8, 15.9), h * 0.42, h * 0.86, 0.35, 'alu'); g.cyl(0, 0, h - 0.4, h + 0.4, 4, 'steel', 18); g.bx(0, 0, h + 0.5, 6, 1.2, 0.3, 0, 'black'); });
        f.at(0, sy, 0, 0, 0, 0, g => g.ext('z', gear(44, 22.4, 23.6), 146, 160, 0.4, 'alu', [BW.Forge.circ(0, 0, 21.4, 40)])); f.lathe(0, sy, [[104, 21.4], [106, 23.4, 0.8], [124, 23.8, 0.8], [126, 22]], 'rub', 40); for (let i = 0; i < 20; i++) f.at(0, sy, 115, 0, 0, i * 18, g => g.bx(0, 23.7, 0, 3, 1.2, 15, 0.5, 'rub')); f.at(0, sy, 115, 0, 0, 48, g => g.bx(0, 26.4, 0, 5, 7, 8, 1.6, 'rub')); f.mark('scope', -17.6, sy, 52, 34, 'L'); f.mark('tnums', 0, sy + 40.4, -4, 14, 'T');
      }
      for (const z of [-92, 46]) { f.ext('z', [[-14, 53, 1], [14, 53, 1], [15, 61, 2], [11, 72, 3], [-11, 72, 3], [-15, 61, 2]], z - 10, z + 10, 1.2, 'alu'); f.pipe(0, sy, z - 9, z + 9, 23, 16.8, 'alu', 34, 1.4); if (hi) for (const s of SD) { f.bx(s * 21.6, sy, z, 8, 13, 17, 1.6, 'alu'); f.top(s * 22, sy + 6, z - 4.5, 2.4, 1, 'steel', 14); f.top(s * 22, sy + 6, z + 4.5, 2.4, 1, 'steel', 14); f.side(15, 58, z, 4.6, 5, 'steel', 1, 6, 0.8); } } if (hi) { f.pipe(0, sy, 14, 24, 21, 16.8, 'poly', 30, 1); f.side(-20, sy + 3, 19, 5, 5, 'poly', -1, 20, 1); f.side(-25, sy + 3, 19, 3.6, 0.5, 'glow', -1, 16); }
      // bolt with handle
      f.use('bolt').lathe(0, by, [[-88, 0], [-88, 11.4, 1], [104, 11.4]], 'bright', 28); f.lathe(0, by, [[103, 11.4], [104, 15.4, 1.4], [122, 15.4, 2], [128, 9, 2], [128, 0]], 'steel', 28); if (hi) for (let i = 0; i < 6; i++) f.at(0, by, 30, 0, 0, i * 60, g => g.ext('y', rr(0, 0, 3.4, 110, 1.6), 10.6, 11.6, 0.1, 'dsteel')); f.at(0, by, 74, 0, 0, -16, g => { g.at(12, 0, 0, 0, 90, 0, h => h.lathe(0, 0, [[0, 6.6], [8, 5.4, 3], [26, 5.0, 2], [30, 6.4, 1], [33, 9.4, 2], [48, 10.8, 5], [56, 8, 4], [58, 0]], 'steel', 26)); if (hi) g.at(50, 0, 0, 0, 90, 0, h => h.ext('z', gear(22, 10.6, 11.6), -4, 5, 0.6, 'steel')); });
      f.use('mag'); magazine(f, { y: -20, z: -96, a: 0, arc: 0, len: 62, w: 27, d: 80, r: 3, mat: 'poly', ribs: [[24, 32], [40, 48]], rh: 1.1 }); onMag(f, 63, g => { g.bx(0, 0, 0, 31, 9, 86, 2.6, 'poly2'); g.bx(0, -5, 0, 18, 3, 40, 1.2, 'rub'); }); if (hi) onMag(f, 0, g => { g.round(-2, 3, 36, 1.36, 'rifle', 16); for (const s of SD) g.bx(s * 11.6, 3, 6, 2.4, 8, 46, 0.8, 'poly'); });
      f.use('body'); Object.assign(f.meta, { muzzle: [0, 0.034, -0.745], eye: sy / 1000, left: [0, -0.002, -0.262, 0.030], magP: [0, -0.06, -0.095], port: [0.022, 0.040, -0.03], boltHandle: [0.045, 0.021, 0.072] });
    };

    // ================================================================ WARDEN P11: striker-fired service pistol with weapon light and tritium sights
    FORGE.warden = f => {
      const hi = f.hi, by = 40;
      // frame
      f.ext('x', [[-150, 26.4], [38, 26.4], [47, 17, 5], [36, 4, 6], [12, -6, 4], [-10, -9, 3], [-62, -7, 4], [-68, 4, 4], [-150, 6, 3]], -12.6, 12.6, 1.8, 'poly'); f.ext('x', [[34, 25], [42, 25, 3], [58, 12, 8], [54, 6, 5], [40, 2, 8], [30, 4]], -11, 11, 2.6, 'poly');
      f.organ([[2, 14, 12.4, 24, 0.62, 4], [-14, 17, 13.4, 23.6, 0.7, 12], [-32, 21, 14.8, 24.2, 0.76, 16], [-54, 27, 15.8, 25.4, 0.78, 16], [-74, 33, 16.0, 26, 0.74, 16], [-88, 37, 16.0, 26.8, 0.66, 16]], 'stip', hi ? 30 : 14, 0.1, hi ? (t, a) => 1 + (Math.sin(a) < -0.25 ? 0.04 * Math.sin(t * 16.5) * (t > 0.12 ? 1 : 0) : 0) : null);
      guard(f, -62, 4, -4, -41, 'poly', 11.5); trigger(f, -6, -20); f.rail && (hi ? [0, 1, 2].forEach(i => f.bx(0, 4.4, -96 - i * 12, 20, 4, 6.4, 0.8, 'poly')) : f.bx(0, 4, -110, 20, 4, 34, 0, 'poly'));
      if (hi) {
        for (const s of SD) { f.ext('x', [[-140, 21, 2], [-76, 21, 2], [-76, 12, 2], [-140, 12, 2]], s * 12.6 - 0.8, s * 12.6 + 0.7, 0.5, 'poly'); f.ext('x', [[-58, 18, 3], [-34, 18, 3], [-34, 4, 3], [-54, 4, 3]], s * 12.6 - 0.6, s * 12.6 + 0.6, 0.4, 'stip'); }
        f.ext('x', [[-34, 23, 2], [16, 23, 2], [18, 19, 1], [-20, 18, 2], [-36, 18, 2]], -14.8, -12.4, 0.7, 'steel'); f.bx(-14.6, 21, 4, 2, 4, 13, 0.7, 'steel'); f.side(-12.4, 13, -44, 4, 2, 'steel', -1, 18, 0.6); f.side(-12.8, -8, 2, 4.4, 2.2, 'poly2', -1, 20, 0.8); pin(f, 12, -20, 2.2, 12.5); pin(f, 12, 18, 2.2, 12.5); f.bx(12.4, 24, -70, 1.0, 3.4, 26, 0.3, 'dsteel'); f.mark('warden2', -13.4, 16.5, -108, 40, 'L'); f.bx(0, 23.8, -140, 14, 3, 12, 0.6, 'dsteel');
      }
      // barrel stays in the frame, visible through the port and at the muzzle
      f.lathe(0, by, [[-163, 5.0], [-163, 7.2, 0.7], [-90, 7.2]], 'bright', 26); f.lathe(0, by, [[-154, 0], [-154, 5.1], [-163, 5.1]], 'black', 18); f.bx(0, 42.6, -58, 15.4, 19, 44, 0.8, 'dsteel'); f.cyl(0, 29.5, -158, -140, 3.4, 'dsteel', 14, 0.5);
      // weapon light
      f.ext('x', [[-136, 3, 2], [-92, 3, 2], [-90, -8, 3], [-96, -20, 4], [-134, -20, 4], [-140, -10, 4]], -13.5, 13.5, 2.4, 'alu'); f.lathe(0, -9, [[-152, 9.4], [-152, 12, 0.8], [-136, 12, 0.8], [-134, 10]], 'alu', 28); f.lathe(0, -9, [[-140, 0], [-146, 5], [-151, 9.4]].reverse(), 'dsteel', 26); f.cyl(0, -9, -150.6, -150.2, 9.4, 'glass', 26); if (hi) { for (const s of SD) { f.bx(s * 11, -10, -88, 8, 9, 9, 2, 'poly'); f.screw(s * 13.5, -4, -114, 2.6, s, 'slot'); } f.mark('optic2', -13.65, -12, -114, 24, 'L'); }
      // slide with port, serrations and lightening cuts
      f.use('slide'); const S = [[-12.9, 26], [12.9, 26], [12.9, 45, 2], [9.4, 55, 2.5], [-9.4, 55, 2.5], [-12.9, 45, 2]], Sp = [[-12.9, 26], [12.9, 26], [12.9, 34], [8.4, 34], [8.4, 50.6], [-4, 50.6], [-4, 55], [-9.4, 55, 2.5], [-12.9, 45, 2]], hole = [circ(0, by, 7.5, 20, 0)];
      if (hi) { f.ext('z', S, -160, -142, 0.8, 'steel', hole); f.ext('z', S.map(p => p), -142, -80, 0.3, 'steel', hole); f.ext('z', Sp, -80, -36, 0.2, 'steel'); f.ext('z', S, -36, 43, 0.9, 'steel'); } else f.ext('z', S, -160, 43, 0, 'steel');
      if (hi) {
        for (const s of SD) { for (let i = 0; i < 8; i++) f.at(s * 12.9, 37, 2 + i * 4.6, 14, 0, 0, g => g.bx(0, 0, 0, 1.3, 17, 2.1, 0.5, 'steel')); for (let i = 0; i < 6; i++) f.at(s * 12.9, 37, -150 + i * 4.6, 14, 0, 0, g => g.bx(0, 0, 0, 1.3, 17, 2.1, 0.5, 'steel')); for (let i = 0; i < 2; i++) f.at(s * 11.3, 50, -108 + i * 17, 0, 0, s * -19, g => g.bx(s * 0.2, 0, 0, 0.9, 5, 11, 0.3, 'black')); }
        f.mark('warden1', -13.0, 38, -54, 42, 'L'); f.mark('warden1', 13.0, 30.4, -24, 26, 'R'); f.bx(12.9, 41, -28, 1.6, 4, 16, 0.5, 'dsteel'); f.lathe(0, 38, [[42.6, 4], [44, 4, 0.5], [44, 0]], 'dsteel', 16); f.bx(0, 30, 43.2, 14, 6, 1.2, 0.4, 'dsteel');
      }
      // sights: 61.2 mm sight line
      f.ext('x', [[-152, 54], [-138, 54], [-140, 61.2, 0.5], [-149, 61.2, 1]], -1.75, 1.75, 0.35, 'steel'); f.cyl(0, 59.0, -139.8, -139.3, 1.2, 'glow', 14); f.ext('z', [[-9.6, 54], [9.6, 54], [8.6, 61.2, 1], [2.3, 61.2, 0.2], [2.3, 56.6, 0.4], [-2.3, 56.6, 0.4], [-2.3, 61.2, 0.2], [-8.6, 61.2, 1]], 28, 38, 0.6, 'steel'); if (hi) for (const s of SD) f.cyl(s * 5.2, 58.6, 37.9, 38.3, 1.1, 'glow', 14);
      f.use('mag'); magazine(f, { y: -4, z: 18, a: -16, arc: 0, len: 95, w: 22, d: 34, r: 3, mat: 'dsteel' }); onMag(f, 98, g => { g.bx(0, 0, -1, 32, 9, 53, 3, 'poly'); g.bx(0, -5, -2, 18, 2.4, 26, 1, 'rub'); }); if (hi) onMag(f, 0, g => { g.round(0, 4, 15, 1, 'pistol', 16); for (const s of SD) g.bx(s * 9, 3, 0, 2, 8, 24, 0.7, 'dsteel'); });
      f.use('body'); Object.assign(f.meta, { muzzle: [0, 0.040, -0.165], eye: 0.0612, left: null, magP: [0, -0.10, 0.035], port: [0.012, 0.050, -0.05] });
    };

  // ------------------------------------------------------------------ public access
  const cache = {};
  // groups: light parts with colour / aMR attributes, all: merged light model (soldiers, pickups), hi: detailed parts for the first-person view
  BW.gunModel = function (id) {
    if (cache[id]) return cache[id]; const make = FORGE[id] || FORGE.corvus, lo = new Forge(false); make(lo); let groups = null, all = null, hi = null; const names = Object.keys(lo.G).filter(k => lo.G[k].i.length);
    return cache[id] = {
      meta: lo.meta, get all() { return all || (all = lo.flat(names)); },
      get groups() { if (!groups) { groups = {}; for (const k of names) groups[k] = lo.flat([k]); } return groups; },
      get hi() { if (!hi) { const f = new Forge(true); make(f); hi = {}; for (const k in f.G) if (f.G[k].i.length) hi[k] = f.geo(k); } return hi; }
    };
  };
})(globalThis.BW = globalThis.BW || {});
