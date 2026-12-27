// Offline path-traced light baker (Node). Only needed after editing level.js:  node bake.js [samples]
// Bakes sky light, bounced sun light and lamps into lightmap.js (lightmap atlas + probe grid).
// Samples are spent where the noise is; an edge-aware a-trous filter guided by the measured variance removes the rest.
'use strict';
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const fs = require('fs'), vm = require('vm'), path = require('path'), zlib = require('zlib'), os = require('os');

for (const f of ['util.js', 'physics.js', 'level.js']) vm.runInThisContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), f);
const BW = globalThis.BW, F = BW.F;
const SPP = isMainThread ? +(process.argv[2] || 220) : workerData.spp;

function png(w, h, rgb, ch) {
  ch = ch || 3;
  const T = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; T[n] = c >>> 0; }
  const crc = b => { let c = 0xffffffff; for (const v of b) c = T[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length, 0); o.write(t, 4); d.copy(o, 8); o.writeUInt32BE(crc(o.subarray(4, 8 + d.length)), 8 + d.length); return o; };
  const raw = Buffer.alloc((w * ch + 1) * h);
  for (let y = 0; y < h; y++) { // "up" filter compresses smooth data well
    raw[y * (w * ch + 1)] = ch === 1 ? 0 : 2;
    for (let i = 0; i < w * ch; i++) raw[y * (w * ch + 1) + 1 + i] = rgb[y * w * ch + i] - (y && ch > 1 ? rgb[(y - 1) * w * ch + i] : 0);
  }
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = ch === 1 ? 0 : 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const L = BW.buildLevel(), W = L.world, lay = BW.layoutLightmap(L);
L.boxes.forEach(b => { if (b.col) b.col.box = b; });
const SUN = BW.SUN, sx = SUN.dir[0], sy = SUN.dir[1], sz = SUN.dir[2];
const SE = SUN.col.map(c => c * SUN.power);
const LE = BW.MATS.lamp.emit.map(v => v * 2.4), LAREA = 1.3 * 0.18;
const PG = BW.LM.PG;

function albedo(h, out) {
  const b = h.col.box;
  if (!b) { const m = h.col.surf === 'leaf' ? [0.08, 0.13, 0.04] : h.col.surf === 'wood' ? [0.25, 0.16, 0.09] : [0.22, 0.21, 0.2]; out[0] = m[0]; out[1] = m[1]; out[2] = m[2]; return; }
  const lx = h.nx * h.col.cs - h.nz * h.col.sn, lz = h.nx * h.col.sn + h.nz * h.col.cs;
  let f;
  if (Math.abs(h.ny) > 0.7) f = h.ny > 0 ? 2 : 3; else if (Math.abs(lx) > Math.abs(lz)) f = lx > 0 ? 0 : 1; else f = lz > 0 ? 4 : 5;
  const a = BW.MATS[b.mats[f]].alb; out[0] = Math.min(0.85, a[0] * b.tint[0]); out[1] = Math.min(0.85, a[1] * b.tint[1]); out[2] = Math.min(0.85, a[2] * b.tint[2]);
}

function run(rng) {
  const hit = {}, sh = {}, alb = [0, 0, 0], sky = [0, 0, 0], res = [0, 0, 0];
  const dir = [0, 0, 0];
  const cosDir = (nx, ny, nz) => {
    const u = rng(), v = rng() * Math.PI * 2, r = Math.sqrt(u), a = r * Math.cos(v), b = r * Math.sin(v), c = Math.sqrt(1 - u);
    let tx, ty, tz; if (Math.abs(ny) < 0.9) { const l = Math.hypot(nx, nz); tx = nz / l; ty = 0; tz = -nx / l; } else { const l = Math.hypot(ny, nz); tx = 0; ty = nz / l; tz = -ny / l; }
    const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
    dir[0] = tx * a + bx * b + nx * c; dir[1] = ty * a + by * b + ny * c; dir[2] = tz * a + bz * b + nz * c;
  };
  // Direct light from ceiling lamps as irradiance; nx=null means spherical average.
  const lamps = (x, y, z, n, out, all) => {
    const cand = [];
    for (const l of L.lamps) { const dx = l[0] - x, dy = l[1] - y, dz = l[2] - z; if (dy > 0.05 && dx * dx + dy * dy + dz * dz < 170) cand.push(l); }
    if (!cand.length) return;
    const cnt = all ? cand.length : 1;
    for (let i = 0; i < cnt; i++) {
      const l = all ? cand[i] : cand[(rng() * cand.length) | 0], w = all ? 1 : cand.length;
      const dx = l[0] + (rng() - 0.5) * 0.5 - x, dy = l[1] - y, dz = l[2] + (rng() - 0.5) * 0.5 - z, d2 = dx * dx + dy * dy + dz * dz, d = Math.sqrt(d2);
      const c = n ? (dx * n[0] + dy * n[1] + dz * n[2]) / d : 0.25; if (c <= 0) continue;
      if (W.raycast(x, y, z, dx / d, dy / d, dz / d, d - 0.02, F.LIGHT, sh)) continue;
      const e = LAREA * c * (dy / d) / Math.max(d2, 0.15) * w;
      out[0] += LE[0] * e; out[1] += LE[1] * e; out[2] += LE[2] * e;
    }
  };
  // Radiance arriving along dir, following up to 4 bounces.
  const trace = (x, y, z) => {
    let tr = 1, tg = 1, tb = 1, r = 0, g = 0, b = 0;
    for (let k = 0; k < 5; k++) {
      const h = W.raycast(x, y, z, dir[0], dir[1], dir[2], 200, F.LIGHT, hit);
      if (!h) { BW.skyRad(dir[0], dir[1], dir[2], sky); r += tr * sky[0]; g += tg * sky[1]; b += tb * sky[2]; break; }
      if (h.col.emit) break;
      albedo(h, alb); tr *= alb[0]; tg *= alb[1]; tb *= alb[2];
      x = h.x + h.nx * 0.004; y = h.y + h.ny * 0.004; z = h.z + h.nz * 0.004;
      const nx = h.nx, ny = h.ny, nz = h.nz, c = nx * sx + ny * sy + nz * sz;
      if (c > 0 && !W.raycast(x, y, z, sx, sy, sz, 160, F.LIGHT, sh)) { const e = c / Math.PI; r += tr * SE[0] * e; g += tg * SE[1] * e; b += tb * SE[2] * e; }
      const le = [0, 0, 0]; lamps(x, y, z, [nx, ny, nz], le, false);
      r += tr * le[0] / Math.PI; g += tg * le[1] / Math.PI; b += tb * le[2] / Math.PI;
      if (k > 1) { const p = Math.max(tr, tg, tb) * 2.2; if (p < 1) { if (rng() > p) break; tr /= p; tg /= p; tb /= p; } }
      cosDir(nx, ny, nz);
    }
    res[0] = Math.min(r, 14); res[1] = Math.min(g, 14); res[2] = Math.min(b, 14);
  };
  return {
    // -> [indirect r g b, direct lamp light r g b, variance of the mean luminance]
    texel(x, y, z, n, spp) {
      let r = 0, g = 0, b = 0, s1 = 0, s2 = 0, k = 0, vr = 0;
      for (const goal of [Math.max(8, spp >> 1), spp, spp * 2]) {
        for (; k < goal; k++) { cosDir(n[0], n[1], n[2]); trace(x, y, z); r += res[0]; g += res[1]; b += res[2]; const l = (res[0] * 0.35 + res[1] * 0.45 + res[2] * 0.2) * Math.PI; s1 += l; s2 += l * l; }
        const m = s1 / k; vr = Math.max(0, s2 / k - m * m) / k; if (vr < Math.pow(0.03 * m + 0.004, 2)) break;
      }
      const q = Math.PI / k, e = [0, 0, 0]; for (let i = 0; i < 6; i++) lamps(x, y, z, n, e, true);
      return [r * q, g * q, b * q, e[0] / 6, e[1] / 6, e[2] / 6, vr];
    },
    probe(x, y, z, spp) {
      let r = 0, g = 0, b = 0;
      for (let i = 0; i < spp; i++) { const u = 1 - 2 * (i + rng()) / spp, a = rng() * 6.28318, s = Math.sqrt(Math.max(0, 1 - u * u)); dir[0] = s * Math.cos(a); dir[1] = u; dir[2] = s * Math.sin(a); trace(x, y, z); r += res[0]; g += res[1]; b += res[2]; }
      const e = [0, 0, 0]; for (let i = 0; i < 4; i++) lamps(x, y, z, null, e, true);
      return [r / spp * Math.PI + e[0] / 4, g / spp * Math.PI + e[1] / 4, b / spp * Math.PI + e[2] / 4];
    }
  };
}

// Spatial part of SVGF: five wavelet passes of growing reach, the edge stop follows the (filtered) variance.
function denoise(d, va, w, h) {
  const K = [3 / 8, 1 / 4, 1 / 16], n = w * h; let a = d.slice(), v = va.slice(), b = new Float32Array(n * 3), u = new Float32Array(n); const L = new Float32Array(n), P = new Float32Array(n);
  for (let it = 0, st = 1; it < 5 && st < Math.max(w, h); it++, st *= 2) {
    for (let i = 0; i < n; i++) L[i] = a[i * 3] * 0.35 + a[i * 3 + 1] * 0.45 + a[i * 3 + 2] * 0.2;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, t = 0; for (let e = -1; e <= 1; e++) for (let f = -1; f <= 1; f++) { const X = x + f, Y = y + e; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const q = Y * w + X; if (d[q * 3] < 0) continue; const k = (e ? 1 : 2) * (f ? 1 : 2); s += v[q] * k; t += k; } P[y * w + x] = t ? s / t : 0; }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = y * w + x; if (d[o * 3] < 0) { b[o * 3] = b[o * 3 + 1] = b[o * 3 + 2] = -1; continue; } const l0 = L[o], sg = 3.2 * Math.sqrt(P[o]) + 0.006 * l0 + 0.0008; let W2 = 0, r = 0, g = 0, c = 0, vv = 0;
      for (let e = -2; e <= 2; e++) for (let f = -2; f <= 2; f++) { const X = x + f * st, Y = y + e * st; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const q = Y * w + X; if (d[q * 3] < 0) continue; const k = K[Math.abs(e)] * K[Math.abs(f)] * Math.exp(-Math.abs(L[q] - l0) / sg); W2 += k; r += a[q * 3] * k; g += a[q * 3 + 1] * k; c += a[q * 3 + 2] * k; vv += v[q] * k * k; }
      b[o * 3] = r / W2; b[o * 3 + 1] = g / W2; b[o * 3 + 2] = c / W2; u[o] = vv / (W2 * W2);
    }
    let t = a; a = b; b = t; t = v; v = u; u = t;
  }
  d.set(a);
}

if (!isMainThread) {
  const { id, n } = workerData, T = run(BW.U.rng(1000 + id)), out = [];
  for (let ci = id; ci < lay.charts.length; ci += n) {
    const c = lay.charts[ci], d = new Float32Array(c.w * c.h * 3).fill(-1), dl = new Float32Array(c.w * c.h * 3), va = new Float32Array(c.w * c.h), nn = BW.faceNormal(c.b, c.f), [fw, fh] = BW.faceSize(c.b, c.f);
    for (let j = 0; j < c.h; j++) for (let i = 0; i < c.w; i++) {
      const s = Math.min(1 - 0.03 / fw, Math.max(0.03 / fw, i / (c.w - 1))), t = Math.min(1 - 0.03 / fh, Math.max(0.03 / fh, j / (c.h - 1)));
      const p = BW.facePoint(c.b, c.f, s, t, 0.006);
      if (W.inside(p[0], p[1] + (nn[1] > 0.5 ? 0.01 : 0), p[2], F.LIGHT, c.b.col)) continue;
      const e = T.texel(p[0], p[1], p[2], nn, SPP); const o = (j * c.w + i) * 3; d[o] = e[0]; d[o + 1] = e[1]; d[o + 2] = e[2]; dl[o] = e[3]; dl[o + 1] = e[4]; dl[o + 2] = e[5]; va[j * c.w + i] = e[6];
    }
    denoise(d, va, c.w, c.h); for (let i = 0; i < d.length; i++) if (d[i] >= 0) d[i] += dl[i];
    out.push([ci, d]);
  }
  const pr = []; const tot = PG.nx * PG.ny * PG.nz;
  for (let k = id; k < tot; k += n) {
    const i = k % PG.nx, r = (k / PG.nx) | 0, j = r % PG.ny, l = (r / PG.ny) | 0;
    const x = PG.x0 + i * PG.dx, y = PG.y0 + j * PG.dy, z = PG.z0 + l * PG.dz;
    if (W.inside(x, y, z, F.LIGHT)) { pr.push(k, -1, -1, -1); continue; }
    const e = T.probe(x, y, z, Math.max(96, SPP * 1.5 | 0)); pr.push(k, e[0], e[1], e[2]);
  }
  parentPort.postMessage({ out, pr });
} else {
  const n = Math.max(1, os.cpus().length - 2), t0 = Date.now(), S = BW.LM.SIZE, H = Math.min(S, Math.ceil(lay.used / 4) * 4);
  console.log(`baking ${lay.charts.length} charts, ${H} rows, ${SPP} spp on ${n} threads`);
  const img = new Float32Array(S * H * 3), probes = new Float32Array(PG.nx * PG.ny * PG.nz * 3); let done = 0;
  const enc = v => { const q = Math.sqrt(Math.min(1, Math.max(0, v) / BW.LM.SCALE)) * 255; return Math.max(0, Math.min(255, Math.floor(q + Math.random()))); };
  const enc10 = v => Math.min(1023, Math.round(Math.sqrt(Math.min(1, Math.max(0, v) / BW.LM.SCALE)) * 1023)); // lightmap: 8 bit image + 2 low bits per channel in a second one
  const fill = (d, w, h) => { // flood invalid texels from valid neighbours
    for (let it = 0; it < 500; it++) {
      let left = 0; const src = d.slice();
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 3; if (src[o] >= 0) continue; let c = 0, r = 0, g = 0, b = 0;
        for (let a = -1; a <= 1; a++) for (let e = -1; e <= 1; e++) { const X = x + a, Y = y + e; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const q = (Y * w + X) * 3; if (src[q] < 0) continue; c++; r += src[q]; g += src[q + 1]; b += src[q + 2]; }
        if (c) { d[o] = r / c; d[o + 1] = g / c; d[o + 2] = b / c; } else left++;
      }
      if (!left) return true;
      if (left === w * h) { d.fill(0.05); return false; }
    }
  };
  for (let id = 0; id < n; id++) {
    new Worker(__filename, { workerData: { id, n, spp: SPP } }).on('message', m => {
      for (const [ci, d] of m.out) {
        const c = lay.charts[ci]; fill(d, c.w, c.h);
        for (let y = -1; y <= c.h; y++) for (let x = -1; x <= c.w; x++) {
          const sxx = Math.max(0, Math.min(c.w - 1, x)), syy = Math.max(0, Math.min(c.h - 1, y)), q = (syy * c.w + sxx) * 3, o = ((c.y + y) * S + c.x + x) * 3;
          img[o] = d[q]; img[o + 1] = d[q + 1]; img[o + 2] = d[q + 2];
        }
      }
      for (let k = 0; k < m.pr.length; k += 4) { const o = m.pr[k] * 3; probes[o] = m.pr[k + 1]; probes[o + 1] = m.pr[k + 2]; probes[o + 2] = m.pr[k + 3]; }
      if (++done < n) return;
      // probes: flood per height slice
      const P = PG; for (let j = 0; j < P.ny; j++) {
        const d = new Float32Array(P.nx * P.nz * 3);
        for (let l = 0; l < P.nz; l++) for (let i = 0; i < P.nx; i++) for (let c = 0; c < 3; c++) d[(l * P.nx + i) * 3 + c] = probes[((l * P.ny + j) * P.nx + i) * 3 + c];
        fill(d, P.nx, P.nz);
        for (let l = 0; l < P.nz; l++) for (let i = 0; i < P.nx; i++) for (let c = 0; c < 3; c++) probes[((l * P.ny + j) * P.nx + i) * 3 + c] = d[(l * P.nx + i) * 3 + c];
      }
      const hi = Buffer.alloc(S * H * 3), lo = Buffer.alloc(S * H); for (let i = 0; i < S * H; i++) for (let k = 0; k < 3; k++) { const q = enc10(img[i * 3 + k]); hi[i * 3 + k] = q >> 2; lo[i] |= (q & 3) << (k * 2); }
      const a = png(S, H, hi), l2 = png(S, H, lo, 1), b = png(P.nx, P.ny * P.nz, Buffer.from(Uint8Array.from(probes, enc)));
      const src = `// Generated by bake.js - do not edit. Path-traced indirect light for level.js\n(function(BW){BW.LMDATA={hash:${lay.hash},w:${S},h:${H},img:"data:image/png;base64,${a.toString('base64')}",lo:"data:image/png;base64,${l2.toString('base64')}",probes:"data:image/png;base64,${b.toString('base64')}"};})(globalThis.BW=globalThis.BW||{});\n`;
      fs.writeFileSync(path.join(__dirname, 'lightmap.js'), src);
      if (process.argv[3]) fs.writeFileSync(process.argv[3], a);
      console.log(`wrote lightmap.js ${(src.length / 1024) | 0} KB in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    }).on('error', e => { console.error(e); process.exit(1); });
  }
}
