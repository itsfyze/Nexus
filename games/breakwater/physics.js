// Static collision world: yaw-rotated boxes and ramps in a uniform grid.
// Pure JS so the Node light baker can use exactly the same geometry.
(function (BW) {
  'use strict';

  const F = BW.F = { MOVE: 1, SHOT: 2, SIGHT: 4, LIGHT: 8, ALL: 15 };
  const CELL = 4, ORG = -88, NC = 44;
  const EPS = 1e-9;

  class World {
    constructor() {
      this.cols = [];
      this.grid = [];
      for (let i = 0; i < NC * NC; i++) this.grid.push([]);
      this.stamp = new Uint32Array(8192);
      this.stampId = 1;
      this.hit = { t: 0, nx: 0, ny: 0, nz: 0, col: null, x: 0, y: 0, z: 0 };
    }

    // c: {x,y,z,hx,hy,hz,yaw,ramp,flags,surf}. A ramp rises along local +x.
    add(c) {
      c.yaw = c.yaw || 0;
      c.cs = Math.cos(c.yaw); c.sn = Math.sin(c.yaw);
      c.ramp = !!c.ramp;
      if (c.flags === undefined) c.flags = F.ALL;
      c.id = this.cols.length;
      c.top = c.y + c.hy; c.bot = c.y - c.hy;
      this.cols.push(c);
      const ex = Math.abs(c.cs) * c.hx + Math.abs(c.sn) * c.hz + 0.02;
      const ez = Math.abs(c.sn) * c.hx + Math.abs(c.cs) * c.hz + 0.02;
      const i0 = Math.max(0, Math.floor((c.x - ex - ORG) / CELL)), i1 = Math.min(NC - 1, Math.floor((c.x + ex - ORG) / CELL));
      const j0 = Math.max(0, Math.floor((c.z - ez - ORG) / CELL)), j1 = Math.min(NC - 1, Math.floor((c.z + ez - ORG) / CELL));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.grid[j * NC + i].push(c);
      return c;
    }

    // Local-frame conversion: world = pos + R(yaw) * local, with x' = x*cos + z*sin, z' = -x*sin + z*cos (three.js yaw).
    static toLocalX(c, x, z) { return (x - c.x) * c.cs - (z - c.z) * c.sn; }
    static toLocalZ(c, x, z) { return (x - c.x) * c.sn + (z - c.z) * c.cs; }

    raycast(ox, oy, oz, dx, dy, dz, maxT, mask, out) {
      const h = out || this.hit;
      h.col = null; h.t = maxT;
      const id = ++this.stampId;
      if (id > 4294967290) { this.stamp.fill(0); this.stampId = 1; }
      const stamp = this.stamp;
      let cx = Math.floor((ox - ORG) / CELL), cz = Math.floor((oz - ORG) / CELL);
      const sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
      const tdx = Math.abs(dx) > EPS ? CELL / Math.abs(dx) : Infinity;
      const tdz = Math.abs(dz) > EPS ? CELL / Math.abs(dz) : Infinity;
      let tx = Math.abs(dx) > EPS ? ((dx > 0 ? (cx + 1) * CELL + ORG - ox : ox - (cx * CELL + ORG)) / Math.abs(dx)) : Infinity;
      let tz = Math.abs(dz) > EPS ? ((dz > 0 ? (cz + 1) * CELL + ORG - oz : oz - (cz * CELL + ORG)) / Math.abs(dz)) : Infinity;
      let tEnter = 0;
      for (let guard = 0; guard < 140; guard++) {
        if (cx >= 0 && cz >= 0 && cx < NC && cz < NC) {
          const list = this.grid[cz * NC + cx];
          for (let k = 0; k < list.length; k++) {
            const c = list[k];
            if (!(c.flags & mask) || stamp[c.id] === id) continue;
            stamp[c.id] = id;
            this._rayBox(c, ox, oy, oz, dx, dy, dz, h);
          }
        } else if ((cx < 0 && sx < 0) || (cz < 0 && sz < 0) || (cx >= NC && sx > 0) || (cz >= NC && sz > 0)) break;
        if (tx < tz) { tEnter = tx; tx += tdx; cx += sx; } else { tEnter = tz; tz += tdz; cz += sz; }
        if (tEnter > h.t) break;
      }
      if (h.col) {
        h.x = ox + dx * h.t; h.y = oy + dy * h.t; h.z = oz + dz * h.t;
        return h;
      }
      return null;
    }

    _rayBox(c, ox, oy, oz, dx, dy, dz, h) {
      const rx = ox - c.x, ry = oy - c.y, rz = oz - c.z;
      let lx, lz, ldx, ldz;
      if (c.yaw === 0) { lx = rx; lz = rz; ldx = dx; ldz = dz; } else {
        lx = rx * c.cs - rz * c.sn; lz = rx * c.sn + rz * c.cs;
        ldx = dx * c.cs - dz * c.sn; ldz = dx * c.sn + dz * c.cs;
      }
      let t0 = -Infinity, t1 = h.t, ax = 0, sg = 0;
      // x slab
      if (ldx > EPS || ldx < -EPS) {
        const inv = 1 / ldx; let a = (-c.hx - lx) * inv, b = (c.hx - lx) * inv, s = -1;
        if (a > b) { const q = a; a = b; b = q; s = 1; }
        if (a > t0) { t0 = a; ax = 0; sg = s; }
        if (b < t1) t1 = b;
        if (t0 > t1) return;
      } else if (lx < -c.hx || lx > c.hx) return;
      // z slab
      if (ldz > EPS || ldz < -EPS) {
        const inv = 1 / ldz; let a = (-c.hz - lz) * inv, b = (c.hz - lz) * inv, s = -1;
        if (a > b) { const q = a; a = b; b = q; s = 1; }
        if (a > t0) { t0 = a; ax = 2; sg = s; }
        if (b < t1) t1 = b;
        if (t0 > t1) return;
      } else if (lz < -c.hz || lz > c.hz) return;
      // y slab
      if (dy > EPS || dy < -EPS) {
        const inv = 1 / dy; let a = (-c.hy - ry) * inv, b = (c.hy - ry) * inv, s = -1;
        if (a > b) { const q = a; a = b; b = q; s = 1; }
        if (a > t0) { t0 = a; ax = 1; sg = s; }
        if (b < t1) t1 = b;
        if (t0 > t1) return;
      } else if (ry < -c.hy || ry > c.hy) return;
      let slope = false;
      if (c.ramp) {
        // Half-space y <= hy * x / hx
        const k = c.hy / c.hx;
        const d0 = ry - k * lx, dd = dy - k * ldx;
        if (dd > EPS || dd < -EPS) {
          const t = -d0 / dd;
          if (dd < 0) { if (t > t0) { t0 = t; slope = true; } } else if (t < t1) t1 = t;
          if (t0 > t1) return;
        } else if (d0 > 0) return;
      }
      if (t0 <= 0 || t0 >= h.t) return;
      h.t = t0; h.col = c;
      let nx = 0, ny = 0, nz = 0;
      if (slope) { const k = c.hy / c.hx, l = Math.hypot(k, 1); nx = -k / l; ny = 1 / l; } else if (ax === 0) nx = sg; else if (ax === 1) ny = sg; else nz = sg;
      if (c.yaw === 0) { h.nx = nx; h.ny = ny; h.nz = nz; } else {
        h.nx = nx * c.cs + nz * c.sn; h.ny = ny; h.nz = -nx * c.sn + nz * c.cs;
      }
    }

    // True when nothing blocks the segment.
    clear(ax, ay, az, bx, by, bz, mask) {
      let dx = bx - ax, dy = by - ay, dz = bz - az;
      const l = Math.hypot(dx, dy, dz);
      if (l < 1e-4) return true;
      dx /= l; dy /= l; dz /= l;
      return !this.raycast(ax, ay, az, dx, dy, dz, l, mask, BW._tmpHit);
    }

    inside(x, y, z, mask, ignore) {
      const i = Math.floor((x - ORG) / CELL), j = Math.floor((z - ORG) / CELL);
      if (i < 0 || j < 0 || i >= NC || j >= NC) return false;
      const list = this.grid[j * NC + i];
      for (let k = 0; k < list.length; k++) {
        const c = list[k];
        if (c === ignore || !(c.flags & mask) || y <= c.bot || y >= c.top) continue;
        const lx = World.toLocalX(c, x, z), lz = World.toLocalZ(c, x, z);
        if (lx <= -c.hx || lx >= c.hx || lz <= -c.hz || lz >= c.hz) continue;
        if (c.ramp && y - c.y > c.hy * lx / c.hx) continue;
        return true;
      }
      return false;
    }

    _near(x, z, r, fn) {
      const id = ++this.stampId, stamp = this.stamp;
      const i0 = Math.max(0, Math.floor((x - r - ORG) / CELL)), i1 = Math.min(NC - 1, Math.floor((x + r - ORG) / CELL));
      const j0 = Math.max(0, Math.floor((z - r - ORG) / CELL)), j1 = Math.min(NC - 1, Math.floor((z + r - ORG) / CELL));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const list = this.grid[j * NC + i];
        for (let k = 0; k < list.length; k++) {
          const c = list[k];
          if (!(c.flags & F.MOVE) || stamp[c.id] === id) continue;
          stamp[c.id] = id;
          fn(c);
        }
      }
    }

    // Highest walkable surface under a disc that is not above maxY.
    ground(x, z, r, maxY) {
      let best = -100, bc = null;
      this._near(x, z, r, c => {
        const lx = World.toLocalX(c, x, z), lz = World.toLocalZ(c, x, z);
        const qx = Math.max(-c.hx, Math.min(c.hx, lx)), qz = Math.max(-c.hz, Math.min(c.hz, lz));
        const ex = lx - qx, ez = lz - qz;
        if (ex * ex + ez * ez > r * r) return;
        const top = c.ramp ? c.y + c.hy * qx / c.hx : c.top;
        if (top <= maxY && top > best) { best = top; bc = c; }
      });
      this.groundCol = bc;
      return best;
    }

    ceiling(x, z, r, minY) {
      let best = 1000;
      this._near(x, z, r, c => {
        if (c.bot < minY || c.bot >= best) return;
        const lx = World.toLocalX(c, x, z), lz = World.toLocalZ(c, x, z);
        const ex = Math.max(Math.abs(lx) - c.hx, 0), ez = Math.max(Math.abs(lz) - c.hz, 0);
        if (ex * ex + ez * ez > r * r) return;
        best = c.bot;
      });
      return best;
    }

    // Push a vertical cylinder [y0,y1] out of everything. Returns true if it touched something.
    pushOut(p, r, y0, y1) {
      let touched = false;
      for (let it = 0; it < 4; it++) {
        let bestPen = 0, px = 0, pz = 0;
        this._near(p.x, p.z, r, c => {
          if (c.top <= y0 || c.bot >= y1) return;
          const lx = World.toLocalX(c, p.x, p.z), lz = World.toLocalZ(c, p.x, p.z);
          const qx = Math.max(-c.hx, Math.min(c.hx, lx)), qz = Math.max(-c.hz, Math.min(c.hz, lz));
          if (c.ramp && c.y + c.hy * qx / c.hx <= y0) return;
          let ex = lx - qx, ez = lz - qz;
          const d2 = ex * ex + ez * ez;
          if (d2 >= r * r) return;
          let pen, nx, nz;
          if (d2 > 1e-10) { const d = Math.sqrt(d2); pen = r - d; nx = ex / d; nz = ez / d; } else {
            // Centre is inside: leave through the nearest side.
            const a = c.hx - Math.abs(lx), b = c.hz - Math.abs(lz);
            if (a < b) { pen = a + r; nx = lx < 0 ? -1 : 1; nz = 0; } else { pen = b + r; nx = 0; nz = lz < 0 ? -1 : 1; }
          }
          if (pen > bestPen) { bestPen = pen; px = nx * c.cs + nz * c.sn; pz = -nx * c.sn + nz * c.cs; }
        });
        if (bestPen <= 1e-5) break;
        touched = true;
        p.x += px * (bestPen + 1e-4); p.z += pz * (bestPen + 1e-4);
        this.lastNx = px; this.lastNz = pz;
      }
      return touched;
    }

    // Kinematic character step. b: {x,y,z,vx,vy,vz,r,h,grounded}
    moveBody(b, dt, step) {
      const dist = Math.hypot(b.vx, b.vz) * dt;
      const n = Math.max(1, Math.ceil(dist / (b.r * 0.6)));
      const sdt = dt / n;
      b.hitWall = false;
      for (let i = 0; i < n; i++) {
        b.x += b.vx * sdt; b.z += b.vz * sdt;
        const lift = b.grounded ? step : 0.12;
        if (this.pushOut(b, b.r, b.y + lift, b.y + b.h)) {
          b.hitWall = true;
          const into = b.vx * this.lastNx + b.vz * this.lastNz;
          if (into < 0) { b.vx -= this.lastNx * into; b.vz -= this.lastNz * into; }
        }
        if (b.grounded && b.vy <= 0) {
          const g = this.ground(b.x, b.z, b.r * 0.75, b.y + step);
          if (g >= b.y - step) b.y = g; else b.grounded = false;
        }
      }
      if (!b.grounded || b.vy > 0) {
        const prev = b.y;
        b.y += b.vy * dt;
        if (b.vy > 0) {
          const c = this.ceiling(b.x, b.z, b.r * 0.75, prev + b.h - 0.05);
          if (b.y + b.h > c) { b.y = Math.max(prev, c - b.h); b.vy = 0; }
          b.grounded = false;
        } else {
          const g = this.ground(b.x, b.z, b.r * 0.75, prev + 0.12);
          if (b.y <= g) { b.landSpeed = -b.vy; b.y = g; b.vy = 0; b.grounded = true; b.landed = true; } else b.grounded = false;
        }
      }
    }
  }

  BW._tmpHit = { t: 0, nx: 0, ny: 0, nz: 0, col: null, x: 0, y: 0, z: 0 };
  BW.World = World;
})(globalThis.BW = globalThis.BW || {});
