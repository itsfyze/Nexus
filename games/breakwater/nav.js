// Automatic multi-layer navigation grid, two level A* path finding and cover point extraction.
(function (BW) {
  'use strict';
  const F = BW.F;
  const CS = 0.5, X0 = -60, Z0 = -41, NX = 240, NZ = 162;
  const DX = [1, 1, 0, -1, -1, -1, 0, 1], DZ = [0, 1, 1, 1, 0, -1, -1, -1];
  const STEP = 0.46;

  // Binary heap shared by all searches (never nested): node ids with their keys side by side.
  let hn = 0, hk = new Int32Array(4096), hf = new Float32Array(4096);
  function push(k, v) {
    if (hn === hk.length) { const a = new Int32Array(hn * 2), b = new Float32Array(hn * 2); a.set(hk); b.set(hf); hk = a; hf = b; }
    let i = hn++; while (i > 0) { const p = (i - 1) >> 1; if (hf[p] <= v) break; hk[i] = hk[p]; hf[i] = hf[p]; i = p; } hk[i] = k; hf[i] = v;
  }
  function pop() {
    const r = hk[0], k = hk[--hn], v = hf[hn]; let i = 0;
    for (;;) { let c = 2 * i + 1; if (c >= hn) break; if (c + 1 < hn && hf[c + 1] < hf[c]) c++; if (hf[c] >= v) break; hk[i] = hk[c]; hf[i] = hf[c]; i = c; }
    hk[i] = k; hf[i] = v; return r;
  }

  class Nav {
    constructor(world) {
      this.w = world;
      this.start = new Int32Array(NX * NZ + 1);
      const xs = [], ys = [], zs = [], col = [];
      for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
        this.start[j * NX + i] = xs.length;
        const x = X0 + (i + 0.5) * CS, z = Z0 + (j + 0.5) * CS;
        for (const y of this._surfaces(x, z)) { xs.push(x); ys.push(y); zs.push(z); col.push(j * NX + i); }
      }
      this.start[NX * NZ] = xs.length;
      this.n = xs.length;
      this.x = Float32Array.from(xs); this.y = Float32Array.from(ys); this.z = Float32Array.from(zs); this.col = Int32Array.from(col);
      this._link();
      this._reach();
      this._covers();
      this._clusters();
      const S = m => ({ g: new Float32Array(m), par: new Int32Array(m), st: new Uint32Array(m), cl: new Uint32Array(m) });
      this.fine = S(this.n); this.coarse = S(this.cn); this.sid = 0; this.cbias = new Float32Array(this.cn); this.corr = new Uint32Array(this.cn);
      this.raw = new Int32Array(this.n + 1); this.expanded = 0;
      // a few searches at load time so that the first ones in a match already run compiled
      const C = this.covers, bi = (a, b) => 1 + Math.abs(b) * 0.004; for (let i = 0; i < 24 && C.length; i++) { const a = C[(i * 811) % C.length], b = C[(i * 1723 + 997) % C.length]; this.path(a.x, a.y, a.z, b.x, b.y, b.z, i & 1 ? bi : undefined); }
    }

    _surfaces(x, z) {
      const w = this.w, tops = [], wedges = [];
      w._near(x, z, 0.05, c => {
        const lx = BW.World.toLocalX(c, x, z), lz = BW.World.toLocalZ(c, x, z);
        if (Math.abs(lx) > c.hx + 0.02 || Math.abs(lz) > c.hz + 0.02) return;
        const t = c.ramp ? c.y + c.hy * Math.max(-1, Math.min(1, lx / c.hx)) : c.top;
        if (t > -0.5 && t < 6) tops.push(t);
        if (c.ramp) wedges.push(c.bot, t);
      });
      tops.sort((a, b) => a - b);
      const out = [];
      for (let k = 0; k < tops.length; k++) {
        const y = tops[k];
        if (k + 1 < tops.length && tops[k + 1] - y < 0.3) continue; // covered by a slightly higher surface
        if (out.length && y - out[out.length - 1] < 0.3) continue;
        let under = false; // buried inside a stair wedge
        for (let q = 0; q < wedges.length; q += 2) if (wedges[q] <= y + 0.05 && wedges[q + 1] > y + 0.03) under = true;
        if (under) continue;
        if (w.ceiling(x, z, 0.28, y + 0.3) < y + 1.8) continue;
        let blocked = false;
        w._near(x, z, 0.36, c => {
          if (blocked || c.top <= y + STEP || c.bot >= y + 1.75) return;
          const lx = BW.World.toLocalX(c, x, z), lz = BW.World.toLocalZ(c, x, z);
          const qx = Math.max(-c.hx, Math.min(c.hx, lx)), qz = Math.max(-c.hz, Math.min(c.hz, lz));
          if (c.ramp && c.y + c.hy * qx / c.hx <= y + STEP) return;
          if ((lx - qx) * (lx - qx) + (lz - qz) * (lz - qz) < 0.36 * 0.36) blocked = true;
        });
        if (!blocked) out.push(y);
      }
      return out;
    }

    _nodeAt(ci, cj, y, tol) {
      if (ci < 0 || cj < 0 || ci >= NX || cj >= NZ) return -1;
      const c = cj * NX + ci; let best = -1, bd = tol;
      for (let k = this.start[c]; k < this.start[c + 1]; k++) { const d = Math.abs(this.y[k] - y); if (d < bd) { bd = d; best = k; } }
      return best;
    }

    _link() {
      const n = this.n, L = this.link = new Int32Array(n * 8).fill(-1);
      for (let k = 0; k < n; k++) {
        const ci = this.col[k] % NX, cj = (this.col[k] / NX) | 0;
        for (let d = 0; d < 8; d += 2) L[k * 8 + d] = this._nodeAt(ci + DX[d], cj + DZ[d], this.y[k], 0.5);
      }
      for (let k = 0; k < n; k++) {
        const ci = this.col[k] % NX, cj = (this.col[k] / NX) | 0;
        for (let d = 1; d < 8; d += 2) if (L[k * 8 + d - 1] >= 0 && L[k * 8 + ((d + 1) & 7)] >= 0) L[k * 8 + d] = this._nodeAt(ci + DX[d], cj + DZ[d], this.y[k], 0.6);
      }
      // Cost multiplier: hugging walls is slightly discouraged.
      this.w8 = new Float32Array(n);
      for (let k = 0; k < n; k++) { let c = 0; for (let d = 0; d < 8; d++) if (L[k * 8 + d] >= 0) c++; this.w8[k] = 1 + (8 - c) * 0.11; }
    }

    // Keep only the component reachable from the west spawn.
    _reach() {
      const seed = this.nearest(-50, 0, -5, 4, true), ok = this.ok = new Uint8Array(this.n);
      const q = [seed]; ok[seed] = 1;
      while (q.length) { const k = q.pop(); for (let d = 0; d < 8; d++) { const m = this.link[k * 8 + d]; if (m >= 0 && !ok[m]) { ok[m] = 1; q.push(m); } } }
      this.reachable = 0; for (let k = 0; k < this.n; k++) this.reachable += ok[k];
    }

    // Clusters: connected pieces of the walkable grid inside 2 x 2 m blocks, with links to the neighbouring pieces.
    _clusters() {
      const n = this.n, L = this.link, B = 4, BX = Math.ceil(NX / B), cid = this.cid = new Int32Array(n).fill(-1), blk = new Int32Array(n), cx = [], cy = [], cz = [], cw = [], q = [];
      for (let k = 0; k < n; k++) blk[k] = (((this.col[k] / NX) | 0) / B | 0) * BX + ((this.col[k] % NX) / B | 0);
      let c = 0;
      for (let s = 0; s < n; s++) {
        if (cid[s] >= 0 || !this.ok[s]) continue; let sx = 0, sy = 0, sz = 0, sw = 0, m = 0; q.length = 0; q.push(s); cid[s] = c;
        while (q.length) { const k = q.pop(); sx += this.x[k]; sy += this.y[k]; sz += this.z[k]; sw += this.w8[k]; m++; for (let d = 0; d < 8; d++) { const o = L[k * 8 + d]; if (o >= 0 && cid[o] < 0 && blk[o] === blk[k] && this.ok[o]) { cid[o] = c; q.push(o); } } }
        cx.push(sx / m); cy.push(sy / m); cz.push(sz / m); cw.push(sw / m); c++;
      }
      this.cn = c; this.cx = Float32Array.from(cx); this.cy = Float32Array.from(cy); this.cz = Float32Array.from(cz); this.cw = Float32Array.from(cw);
      const adj = []; for (let i = 0; i < c; i++) adj.push([]);
      for (let k = 0; k < n; k++) { const a = cid[k]; if (a < 0) continue; for (let d = 0; d < 8; d++) { const o = L[k * 8 + d]; if (o < 0) continue; const b = cid[o]; if (b >= 0 && b !== a && adj[a].indexOf(b) < 0) adj[a].push(b); } }
      const st = this.cs = new Int32Array(c + 1), to = []; for (let i = 0; i < c; i++) { st[i] = to.length; for (const b of adj[i]) to.push(b); } st[c] = to.length; this.ct = Int32Array.from(to);
      this.cl8 = new Float32Array(to.length); for (let i = 0; i < c; i++) for (let e = st[i]; e < st[i + 1]; e++) { const b = to[e]; this.cl8[e] = Math.hypot(cx[i] - cx[b], cz[i] - cz[b], (cy[i] - cy[b]) * 1.4); }
    }

    nearest(x, y, z, r, any) {
      const ci = Math.floor((x - X0) / CS), cj = Math.floor((z - Z0) / CS);
      let best = -1, bd = 1e9;
      const R = Math.ceil((r || 3) / CS);
      for (let ring = 0; ring <= R; ring++) {
        for (let j = -ring; j <= ring; j++) for (let i = -ring; i <= ring; i++) {
          if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
          const a = ci + i, b = cj + j;
          if (a < 0 || b < 0 || a >= NX || b >= NZ) continue;
          const c = b * NX + a;
          for (let k = this.start[c]; k < this.start[c + 1]; k++) {
            if (!any && !this.ok[k]) continue;
            const dx = this.x[k] - x, dz = this.z[k] - z, dy = (this.y[k] - y) * 2.5;
            const d = dx * dx + dz * dz + dy * dy;
            if (d < bd) { bd = d; best = k; }
          }
        }
        if (best >= 0 && bd < (ring * CS) * (ring * CS)) break;
      }
      return best;
    }

    _covers() {
      const w = this.w, list = [], h = {}; let i = 0;
      const mask = F.SIGHT;
      for (let k = 0; k < this.n; k++) {
        if (!this.ok[k] || this.w8[k] < 1.1) continue;
        const cx = this.col[k] % NX, cz = (this.col[k] / NX) | 0;
        if ((cx + cz) & 1) continue;
        let lo = 0, hi = 0;
        for (let d = 0; d < 8; d++) {
          const l = Math.hypot(DX[d], DZ[d]);
          if (w.raycast(this.x[k], this.y[k] + 0.7, this.z[k], DX[d] / l, 0, DZ[d] / l, 1.1, mask, h)) { lo |= 1 << d; if (w.raycast(this.x[k], this.y[k] + 1.5, this.z[k], DX[d] / l, 0, DZ[d] / l, 1.3, mask, h)) hi |= 1 << d; }
        }
        if (lo && lo !== 255) list.push({ k, x: this.x[k], y: this.y[k], z: this.z[k], lo, hi, user: null, id: i++ });
      }
      this.covers = list;
      this.cgrid = {};
      for (const c of list) { const key = ((c.x + 80) / 8 | 0) + ',' + ((c.z + 80) / 8 | 0); (this.cgrid[key] = this.cgrid[key] || []).push(c); }
    }

    coversNear(x, z, r) {
      const out = [], i0 = (x - r + 80) / 8 | 0, i1 = (x + r + 80) / 8 | 0, j0 = (z - r + 80) / 8 | 0, j1 = (z + r + 80) / 8 | 0;
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const l = this.cgrid[i + ',' + j]; if (l) for (const c of l) { const dx = c.x - x, dz = c.z - z; if (dx * dx + dz * dz < r * r) out.push(c); } }
      return out;
    }

    // A* on the clusters. Marks the corridor (route plus neighbours) for the fine search.
    _coarse(a, b, bias, id) {
      const { cx, cz, cs, ct, cl8, cw, cbias, corr } = this, { g, par, st, cl } = this.coarse, gx = cx[b], gz = cz[b];
      hn = 0; g[a] = 0; par[a] = -1; st[a] = id; cbias[a] = bias ? bias(cx[a], cz[a]) : 1; push(a, 0);
      while (hn > 0) {
        const k = pop(); if (cl[k] === id) continue; if (k === b) break; cl[k] = id; this.expanded++;
        for (let e = cs[k]; e < cs[k + 1]; e++) {
          const m = ct[e]; if (cl[m] === id) continue; const seen = st[m] === id; if (!seen) cbias[m] = bias ? bias(cx[m], cz[m]) : 1;
          const ng = g[k] + cl8[e] * cw[m] * cbias[m]; if (seen && ng >= g[m]) continue; st[m] = id; g[m] = ng; par[m] = k; const dx = cx[m] - gx, dz = cz[m] - gz; push(m, ng + Math.sqrt(dx * dx + dz * dz) * 1.1);
        }
      }
      if (st[b] !== id) return false;
      for (let k = b; k >= 0; k = par[k]) { corr[k] = id; for (let e = cs[k]; e < cs[k + 1]; e++) { const m = ct[e]; corr[m] = id; if (st[m] !== id) { st[m] = id; cbias[m] = bias ? bias(cx[m], cz[m]) : 1; } } }
      return true;
    }

    // bias: optional (x, z) => extra cost multiplier, sampled once per 2 m cluster. Returns [{x,y,z}...] or null.
    path(sx, sy, sz, tx, ty, tz, bias) {
      const s = this.nearest(sx, sy, sz, 3), t = this.nearest(tx, ty, tz, 4); this.expanded = 0;
      if (s < 0 || t < 0) return null;
      if (s === t) return [{ x: tx, y: this.y[t], z: tz }];
      const { link, x, y, z, w8, cid, cbias, corr } = this, { g, par, st, cl } = this.fine, id = ++this.sid;
      if (!this._coarse(cid[s], cid[t], bias, id)) return null;
      const gx = x[t], gz = z[t]; let found = false; hn = 0; g[s] = 0; par[s] = -1; st[s] = id; push(s, 0);
      while (hn > 0) {
        const k = pop(); if (cl[k] === id) continue; if (k === t) { found = true; break; } cl[k] = id; this.expanded++;
        for (let d = 0, o = k * 8; d < 8; d++, o++) {
          const m = link[o]; if (m < 0 || cl[m] === id) continue; const c = cid[m]; if (c < 0 || corr[c] !== id) continue;
          const ng = g[k] + ((d & 1) ? 0.707 : 0.5) * w8[m] * cbias[c]; if (st[m] === id && ng >= g[m]) continue;
          st[m] = id; g[m] = ng; par[m] = k; const a = Math.abs(x[m] - gx), b = Math.abs(z[m] - gz); push(m, ng + (a > b ? a + 0.414 * b : b + 0.414 * a) * 1.12);
        }
      }
      if (!found) return null;
      const raw = this.raw; let rn = 0; for (let k = t; k >= 0; k = par[k]) raw[rn++] = k;
      for (let i = 0, j = rn - 1; i < j; i++, j--) { const v = raw[i]; raw[i] = raw[j]; raw[j] = v; }
      // String pulling: gallop ahead, then bisect.
      const out = []; let a = 0;
      while (a < rn - 1) {
        let lo = a + 1, hi = 0; for (let q = 4; ; q *= 2) { const b = Math.min(rn - 1, a + Math.min(q, 36)); if (b <= lo) break; if (this.walkable(raw[a], raw[b])) { lo = b; if (b === rn - 1 || q >= 36) break; } else { hi = b; break; } }
        while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.walkable(raw[a], raw[m])) lo = m; else hi = m; }
        a = lo; out.push({ x: x[raw[a]], y: y[raw[a]], z: z[raw[a]] });
      }
      return out;
    }

    // Straight-line walk test over the grid.
    walkable(a, b) {
      const x0 = this.x[a], z0 = this.z[a], x1 = this.x[b], z1 = this.z[b];
      const l = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(l / 0.22); let y = this.y[a];
      const ox = -(z1 - z0) / (l || 1) * 0.16, oz = (x1 - x0) / (l || 1) * 0.16;
      for (let i = 1; i <= n; i++) {
        const t = i / n, px = x0 + (x1 - x0) * t, pz = z0 + (z1 - z0) * t;
        const k = this._nodeAt(Math.floor((px - X0) / CS), Math.floor((pz - Z0) / CS), y, 0.5);
        if (k < 0) return false;
        if (this._nodeAt(Math.floor((px + ox - X0) / CS), Math.floor((pz + oz - Z0) / CS), y, 0.6) < 0) return false;
        if (this._nodeAt(Math.floor((px - ox - X0) / CS), Math.floor((pz - oz - Z0) / CS), y, 0.6) < 0) return false;
        y = this.y[k];
      }
      return Math.abs(y - this.y[b]) < 0.5;
    }

    randomNode(fn, tries) {
      for (let i = 0; i < (tries || 60); i++) { const k = (Math.random() * this.n) | 0; if (this.ok[k] && this.w8[k] < 1.3 && (!fn || fn(this.x[k], this.y[k], this.z[k]))) return k; }
      return -1;
    }
  }
  BW.Nav = Nav;
})(globalThis.BW = globalThis.BW || {});
