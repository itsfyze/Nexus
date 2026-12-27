// "Breakwater" - the map, as pure data (boxes, colliders, props). Shared with the Node light baker.
// Axes: +x east, +z south (towards the sea), +y up. Units are metres.
(function (BW) {
  'use strict';
  const F = BW.F;

  // Average linear albedo per material: used by the light baker, kept in step with textures.js.
  // uv = metres covered by one texture repeat. surf = impact / footstep type.
  const M = BW.MATS = {
    asphalt:   { alb: [0.070, 0.067, 0.065], uv: 4, surf: 'concrete' },
    slabs:     { alb: [0.205, 0.183, 0.150], uv: 4, surf: 'concrete' },
    cobble:    { alb: [0.185, 0.16, 0.13], uv: 3, surf: 'concrete' },
    yard:      { alb: [0.176, 0.157, 0.130], uv: 5, surf: 'concrete' },
    stone:     { alb: [0.27, 0.25, 0.22], uv: 3, surf: 'concrete' },
    concrete:  { alb: [0.32, 0.305, 0.28], uv: 3, surf: 'concrete' },
    brick:     { alb: [0.26, 0.115, 0.075], uv: 2.4, surf: 'concrete' },
    plaster:   { alb: [0.60, 0.555, 0.47], uv: 4, surf: 'concrete' },
    inner:     { alb: [0.55, 0.53, 0.48], uv: 3, surf: 'plaster' },
    ceiling:   { alb: [0.55, 0.54, 0.51], uv: 2.4, surf: 'plaster' },
    woodfloor: { alb: [0.20, 0.115, 0.06], uv: 2.4, surf: 'wood' },
    tile:      { alb: [0.38, 0.36, 0.33], uv: 2, surf: 'tile' },
    planks:    { alb: [0.30, 0.195, 0.105], uv: 1.6, surf: 'wood' },
    crate:     { alb: [0.33, 0.215, 0.115], uv: 0, surf: 'wood' },
    container: { alb: [0.60, 0.60, 0.60], uv: 2.4, surf: 'metal' },
    corrug:    { alb: [0.42, 0.42, 0.41], uv: 2.4, surf: 'metal' },
    metal:     { alb: [0.30, 0.30, 0.30], uv: 2, surf: 'metal' },
    dark:      { alb: [0.06, 0.06, 0.065], uv: 2, surf: 'metal' },
    rust:      { alb: [0.20, 0.10, 0.055], uv: 2, surf: 'metal' },
    roof:      { alb: [0.15, 0.14, 0.13], uv: 4, surf: 'concrete' },
    lamp:      { alb: [0.8, 0.8, 0.8], uv: 1, surf: 'metal', emit: [30, 25, 17] },
    glassdark: { alb: [0.03, 0.035, 0.04], uv: 2, surf: 'glass' },
    paint:     { alb: [0.85, 0.85, 0.85], uv: 3, surf: 'metal' },
    cloth:     { alb: [0.60, 0.58, 0.54], uv: 1, surf: 'sand' },
    city:      { alb: [0.38, 0.35, 0.32], uv: 26, surf: 'concrete' }
  };

  // Sun and sky, shared by renderer and baker. Late afternoon over the harbour.
  const sl = Math.hypot(-0.70, 0.60, 0.46);
  BW.SUN = { dir: [-0.70 / sl, 0.60 / sl, 0.46 / sl], col: [1.0, 0.80, 0.56], power: 5.4 };
  BW.skyRad = function (x, y, z, out) {
    const s = BW.SUN.dir, h = Math.max(y, 0);
    const t = Math.pow(1 - h, 3.2);
    // zenith -> horizon
    let r = 0.20 + (0.86 - 0.20) * t, g = 0.36 + (0.74 - 0.36) * t, b = 0.72 + (0.66 - 0.72) * t;
    const m = Math.max(0, x * s[0] + y * s[1] + z * s[2]);
    const w = Math.pow(m, 5) * 0.55 + Math.pow(m, 40) * 0.9;
    r += 1.0 * w; g += 0.66 * w; b += 0.34 * w;
    if (y < 0) { const k = Math.min(1, -y * 5); r += (0.16 - r) * k; g += (0.17 - g) * k; b += (0.17 - b) * k; }
    out[0] = r * 1.05; out[1] = g * 1.05; out[2] = b * 1.05;
    return out;
  };

  BW.buildLevel = function () {
    const W = new BW.World();
    const L = { world: W, boxes: [], props: [], panes: [], decals: [], spawns: [], flags: [], lamps: [], signs: [], barrels: [], wires: [] };
    const R = BW.U.rng(77), Rw = BW.U.rng(41), PI = Math.PI;

    // ------------------------------------------------------------------ primitives
    // Oriented box by centre / half size. o: { faces, tint, col, lm, flags, rough }
    function obox(x, y, z, hx, hy, hz, yaw, mat, o) {
      o = o || {};
      const f = o.faces || {};
      const b = {
        x, y, z, hx, hy, hz, yaw: yaw || 0, tint: o.tint || [1, 1, 1], lm: o.lm !== false,
        mats: [f.px || mat, f.nx || mat, f.py || mat, f.ny || mat, f.pz || mat, f.nz || mat],
        uvo: o.uvo || 0
      };
      L.boxes.push(b);
      if (o.col !== false) b.col = W.add({ x, y, z, hx, hy, hz, yaw: yaw || 0, flags: o.flags === undefined ? F.ALL : o.flags, surf: M[mat].surf });
      return b;
    }
    const box = (x0, y0, z0, x1, y1, z1, mat, o) => obox((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2, Math.abs(z1 - z0) / 2, 0, mat, o);
    const deco = (x0, y0, z0, x1, y1, z1, mat, tint) => box(x0, y0, z0, x1, y1, z1, mat, { col: false, lm: false, tint });
    const solid = (x, y, z, hx, hy, hz, yaw, surf, flags) => W.add({ x, y, z, hx, hy, hz, yaw: yaw || 0, surf: surf || 'metal', flags: flags === undefined ? F.ALL : flags });
    const prop = (type, x, y, z, yaw, o) => { const p = Object.assign({ type, x, y, z, yaw: yaw || 0 }, o); L.props.push(p); return p; };
    const decal = (kind, x, y, z, nx, ny, nz, w, h, o) => L.decals.push(Object.assign({ kind, x, y, z, nx, ny, nz, w, h }, o));

    // Prop with a simple box collider: half width, height, half depth in the prop's own frame.
    const obj = (type, x, y, z, yaw, o, hx, h, hz, surf, flags) => { prop(type, x, y, z, yaw, o); solid(x, y + h / 2, z, hx, h / 2, hz, yaw, surf || 'wood', flags); };
    const NOLIGHT = F.MOVE | F.SHOT | F.SIGHT;

    // Wall along x (axis 'x', fixed z) or z (axis 'z', fixed x) with openings cut out.
    function wall(axis, at, a0, a1, y0, y1, t, ops, mp, mn, o) {
      o = o || {};
      ops = (ops || []).slice().sort((p, q) => p.a - q.a);
      const faces = axis === 'x' ? { pz: mp, nz: mn } : { px: mp, nx: mn };
      const seg = (s0, s1, b0, b1) => {
        if (s1 - s0 < 0.01 || b1 - b0 < 0.01) return;
        const oo = { faces, tint: o.tint };
        if (axis === 'x') box(s0, b0, at - t / 2, s1, b1, at + t / 2, mp, oo); else box(at - t / 2, b0, s0, at + t / 2, b1, s1, mp, oo);
      };
      let c = a0;
      for (const p of ops) {
        const by = p.y0 === undefined ? y0 : p.y0;
        seg(c, p.a, y0, y1); seg(p.a, p.b, y0, by); seg(p.a, p.b, p.y1, y1);
        c = p.b;
        if (p.k !== 'open') {
          const m2 = (p.a + p.b) / 2, out = mp === 'inner' && mn !== 'inner' ? -1 : 1, st = o.st || (mp === 'inner' && mn === 'inner' ? 'int' : 'office'), e = { w: +(p.b - p.a).toFixed(3), h: +(p.y1 - by).toFixed(3), t, k: p.k, st };
          for (const k of ['lf', 'dt', 'sh', 'shr', 'cu', 'bl']) if (p[k] !== undefined) e[k] = p[k];
          if (st === 'hotel' && p.k !== 'door') { if (e.w < 2.6 && e.sh === undefined) { e.sh = 1; if (Rw() < 0.2) e.shr = 0.35; } if (e.cu === undefined) e.cu = 1 + (Rw() * 6 | 0); } if (st === 'office' && (p.k === 'win' || p.k === 'glass') && e.bl === undefined && Rw() < 0.7) e.bl = +(0.15 + Rw() * 0.6).toFixed(2); if (st === 'int' && p.k === 'door' && e.lf === undefined) e.lf = Rw() < 0.5 ? 1 : -1;
          if (axis === 'x') prop('opening', m2, by, at, out > 0 ? 0 : PI, e); else prop('opening', at, by, m2, out * PI / 2, e);
          if (p.k === 'glass') {
            const n = Math.max(1, Math.round((p.b - p.a) / 1.5)), w = (p.b - p.a) / n;
            for (let i = 0; i < n; i++) {
              const m = p.a + w * (i + 0.5), yc = (by + p.y1) / 2, hh = (p.y1 - by) / 2;
              const pane = axis === 'x' ? { x: m, y: yc, z: at, hx: w / 2, hy: hh, hz: 0.015 } : { x: at, y: yc, z: m, hx: 0.015, hy: hh, hz: w / 2 };
              pane.yaw = 0; pane.flags = F.SHOT; pane.surf = 'glass'; pane.pane = L.panes.length;
              pane.col = W.add(pane); L.panes.push(pane);
            }
          }
        }
      }
      seg(c, a1, y0, y1);
    }

    // Stairs rising towards dir ('+x','-x','+z','-z'); (x,z) is the centre of the bottom edge.
    function stairs(x, z, dir, w, y0, y1, run, style, mat) {
      const d = { '+x': [1, 0, 0], '-x': [-1, 0, Math.PI], '+z': [0, 1, -Math.PI / 2], '-z': [0, -1, Math.PI / 2] }[dir];
      const cx = x + d[0] * run / 2, cz = z + d[1] * run / 2;
      W.add({ x: cx, y: (y0 + y1) / 2, z: cz, hx: run / 2, hy: (y1 - y0) / 2, hz: w / 2, yaw: d[2], ramp: true, surf: style === 'metal' ? 'metal' : 'concrete', flags: style === 'metal' ? F.MOVE : F.ALL });
      const n = Math.round((y1 - y0) / 0.19), sr = run / n, sh = (y1 - y0) / n;
      for (let i = 0; i < n; i++) {
        const s0 = i * sr, s1 = (i + 1) * sr, top = y0 + (i + 1) * sh;
        const bot = style === 'metal' ? top - 0.05 : y0;
        const a = [x + d[0] * s0, z + d[1] * s0], b = [x + d[0] * s1, z + d[1] * s1];
        const px = Math.abs(d[1]) * w / 2, pz = Math.abs(d[0]) * w / 2;
        deco(Math.min(a[0], b[0]) - px, bot, Math.min(a[1], b[1]) - pz, Math.max(a[0], b[0]) + px, top, Math.max(a[1], b[1]) + pz, mat);
      }
      if (style === 'metal') prop('stringers', x, y0, z, d[2], { run, rise: y1 - y0, w });
    }

    // Railing: visual prop plus a movement-only collider.
    function rail(x0, z0, x1, z1, y, o) {
      const l = Math.hypot(x1 - x0, z1 - z0), yaw = Math.atan2(-(z1 - z0), x1 - x0);
      if (o && o.bal) prop('balus', x0, y, z0, yaw, { len: +l.toFixed(3) }); else prop('rail', x0, y, z0, yaw, Object.assign({ len: +l.toFixed(3) }, o));
      solid((x0 + x1) / 2, y + 0.55, (z0 + z1) / 2, l / 2, 0.55, 0.04, yaw, 'metal', F.MOVE);
    }

    function crate(x, y, z, s, yaw, tint, h) {
      h = h || s;
      return obox(x, y + h / 2, z, s / 2, h / 2, s / 2, yaw || 0, 'crate', { tint: tint || [1, 1, 1] });
    }

    // Shipping container. style 'solid' | 'open' (both ends) | 'one' (one end)
    const CW = 1.22, CH = 2.6;
    function cont(x, z, yaw, long, lvl, tint, style) {
      const hl = long ? 6.1 : 3.03, y = lvl * CH, cs = Math.cos(yaw), sn = Math.sin(yaw);
      const at = (lx, lz) => [x + lx * cs + lz * sn, z - lx * sn + lz * cs];
      const id = Math.abs(Math.round(x * 7 + z * 3 + lvl * 5)) % 15;
      if (style === 'tank') { prop('tankcont', x, y, z, yaw, { tint }); solid(x, y + CH / 2, z, hl, CH / 2, CW - 0.12, yaw, 'metal'); return; }
      prop('contTrim', x, y, z, yaw, { hl, tint, style: style || 'solid', id, reefer: tint[0] > 0.75 && tint[2] > 0.6 && !style ? 1 : undefined, dark: tint[0] > 0.7 && tint[2] > 0.6 ? 1 : undefined });
      if (!style || style === 'solid') { obox(x, y + CH / 2, z, hl, CH / 2, CW, yaw, 'container', { tint }); return; }
      const pan = (lx, ly, lz, hx, hy, hz, m, tt) => { const p = at(lx, lz); obox(p[0], y + ly, p[1], hx, hy, hz, yaw, m, { tint: tt || tint }); };
      pan(0, 0.06, 0, hl, 0.06, CW, 'planks', [0.7, 0.7, 0.7]);
      pan(0, CH - 0.04, 0, hl, 0.04, CW, 'container');
      pan(0, CH / 2, CW - 0.04, hl, CH / 2, 0.04, 'container');
      pan(0, CH / 2, -CW + 0.04, hl, CH / 2, 0.04, 'container');
      if (style === 'one') pan(-hl + 0.04, CH / 2, 0, 0.04, CH / 2, CW - 0.08, 'container');
    }
    const C = {
      red: [0.52, 0.10, 0.07], blue: [0.07, 0.20, 0.36], green: [0.10, 0.27, 0.17], orange: [0.72, 0.27, 0.05],
      white: [0.80, 0.78, 0.72], grey: [0.30, 0.33, 0.35], teal: [0.07, 0.34, 0.34], yellow: [0.78, 0.50, 0.08], maroon: [0.28, 0.07, 0.07]
    };

    function barrier(x, z, yaw) { prop('jersey', x, 0, z, yaw, { v: R() < 0.5 ? 1 : 0 }); solid(x, 0.45, z, 1.0, 0.45, 0.27, yaw, 'concrete'); }
    function sandbags(x, z, yaw, len, rows, y) {
      rows = rows || 4; y = y || 0;
      prop('sandbags', x, y, z, yaw, { len, rows });
      solid(x, y + rows * 0.13, z, len / 2, rows * 0.13, 0.3, yaw, 'sand');
    }
    // st: sedan | hatch | pickup | van
    function car(x, z, yaw, tint, st, o) {
      prop('car', x, 0, z, yaw, Object.assign({ tint, st }, o));
      const cs = Math.cos(yaw), sn = Math.sin(yaw), low = o && o.wreck ? 0.13 : 0, hl = { sedan: 2.25, hatch: 1.95, pickup: 2.4, van: 2.45 }[st], cab = { sedan: [-0.3, 1.05, 1.44], hatch: [-0.55, 1.2, 1.5], pickup: [0.25, 0.8, 1.72], van: [-0.65, 1.8, 2.1] }[st], hw = st === 'van' ? 0.96 : 0.88, belt = st === 'pickup' ? 1.02 : st === 'van' ? 1.1 : 0.97;
      solid(x, (0.24 + belt) / 2 - low / 2, z, hl, (belt - 0.24 + low) / 2 - low / 2, hw, yaw, 'metal');
      solid(x + cab[0] * cs, (belt + cab[2]) / 2 - low, z - cab[0] * sn, cab[1], (cab[2] - belt) / 2, st === 'van' ? 0.9 : 0.7, yaw, 'metal');
    }
    // Low mound of masonry: terraced colliders stay below the step height, so it can be climbed.
    function mound(x, z, r, h, o) { prop('rubble', x, 0, z, 0, Object.assign({ r, h }, o)); const n = Math.max(1, Math.round(h / 0.34)); for (let i = 0; i < n; i++) { const k = r * (0.86 - i * 0.62 / n), a = 0.4 * i; solid(x, h * 0.86 * (i + 1) / n / 2, z, k * 0.8, h * 0.86 * (i + 1) / n / 2, k * 0.8 * ((o && o.sz) || 1), a, 'concrete', NOLIGHT); } }
    // Explosive barrel. BW.breakBarrel(i) / BW.resetBarrels() hide and restore mesh and collider.
    function red(x, z, y) { y = y || 0; const i = L.barrels.length; prop('barrel', x, y, z, i * 1.3, { red: 1, bi: i }); const col = solid(x, y + 0.45, z, 0.27, 0.45, 0.27, 0, 'metal', NOLIGHT); col.barrel = i; L.barrels.push({ x, y, z, r: 0.28, h: 0.9, col }); }
    function barrel(x, z, tint, y) { if (tint[0] > 0.45 && tint[1] < 0.2) { red(x, z, y); return; } prop('barrel', x, y || 0, z, R() * 6, { tint }); solid(x, (y || 0) + 0.45, z, 0.27, 0.45, 0.27, 0, 'metal'); }
    function pallet(x, z, yaw, n, y) { prop('pallet', x, y || 0, z, yaw, { n: n || 1 }); solid(x, (y || 0) + 0.075 * (n || 1), z, 0.6, 0.075 * (n || 1), 0.5, yaw, 'wood'); }
    function lampPost(x, z, yaw, v) { prop('streetlamp', x, 0, z, yaw, { v: v || 0 }); solid(x, 2.6, z, 0.09, 2.6, 0.09, 0, 'metal'); }
    function tree(x, z, s) { prop('tree', x, 0.4, z, R() * 6, { v: Math.round(Math.abs(x)) % 2, sc: s || 1 }); solid(x, 1.4, z, 0.16, 1.4, 0.16, 0, 'wood', F.MOVE | F.SHOT); }
    function planter(x, z, hx, hz) { box(x - hx, 0, z - hz, x + hx, 0.55, z + hz, 'concrete'); prop('hedge', x, 0.5, z, 0, { hx: hx - 0.1, hz: hz - 0.1 }); solid(x, 0.8, z, hx - 0.1, 0.3, hz - 0.1, 0, 'leaf', F.SIGHT | F.MOVE); }
    function ceilLamp(x, y, z, alongZ) {
      const hx = alongZ ? 0.09 : 0.65, hz = alongZ ? 0.65 : 0.09;
      box(x - hx, y - 0.07, z - hz, x + hx, y, z + hz, 'lamp', { flags: F.LIGHT, faces: { py: 'metal' }, lm: false });
      L.boxes[L.boxes.length - 1].col.emit = M.lamp.emit;
      L.lamps.push([x, y - 0.1, z]);
    }

    // ------------------------------------------------------------------ ground
    box(-62, -0.6, -37, 62, 0, -30, 'asphalt');
    box(-62, -0.6, -42, 62, 0.13, -37, 'slabs');
    box(-62, -0.6, -30, 62, 0.13, -27, 'slabs');
    box(-62, -0.6, -27, -46, 0, -11, 'slabs');
    box(46, -0.6, -27, 62, 0, -11, 'slabs');
    box(-22, -0.6, -27, 20, 0.02, -11, 'cobble');
    box(-62, -0.6, -11, 62, 0, -6, 'asphalt');
    box(-62, -0.6, -6, -22, 0, 14, 'yard');
    box(22, -0.6, -6, 62, 0, 14, 'yard');
    box(-22, -0.6, 12, 22, 0, 14, 'yard');
    box(-62, -0.6, 14, 62, 0, 36.5, 'yard', { uvo: 0.37 });
    box(-62, -3.6, 36.5, 62, 0, 40.4, 'stone');
    box(-62, 0, 39.7, 62, 0.28, 40.4, 'stone', { tint: [0.85, 0.85, 0.85] });

    // Perimeter
    for (const s of [-1, 1]) {
      const x = s * 60.2;
      wall('z', x, -42, 40.4, 0, 4.2, 0.4, [], 'concrete', 'concrete');
      deco(x - 0.28, 4.2, -42, x + 0.28, 4.35, 40.4, 'concrete', [0.8, 0.8, 0.8]);
      for (let z = -40; z < 40; z += 5) deco(x - 0.3, 0, z - 0.15, x + 0.3, 4.2, z + 0.15, 'concrete', [0.85, 0.85, 0.85]);
      solid(s * 60.0, 15, 0, 0.3, 15, 46, 0, 'concrete', F.MOVE);
      prop('razor', x, 4.35, -42, -Math.PI / 2, { len: 82 }); prop('gate', s * 59.97, 0, -33.5, -s * PI / 2, { w: 6.4, txt: s < 0 ? 'CHECKPOINT WEST' : 'CHECKPOINT EAST' }); prop('gate', s * 59.97, 0, -8.6, -s * PI / 2, { w: 4.6, h: 3.4, txt: 'NO EXIT' });
    }
    solid(0, 15, 40.3, 62, 15, 0.35, 0, 'stone', F.MOVE);

    // ------------------------------------------------------------------ north street facades (scenery)
    const fac = [
      [-62, -47, 11.5, 'brick', [1, 1, 1], 'shop'], [-47, -35, 9.2, 'plaster', [0.95, 0.80, 0.58], 'arch'],
      [-35, -20, 13.2, 'plaster', [0.80, 0.84, 0.86], 'shop'], [-20, -9, 10, 'brick', [0.82, 0.86, 0.92], 'garage'],
      [-9, 7, 12.4, 'plaster', [0.92, 0.66, 0.48], 'shop'], [7, 19, 8.6, 'plaster', [0.92, 0.90, 0.84], 'arch'],
      [19, 34, 13.6, 'brick', [1.05, 0.95, 0.9], 'ruin'], [34, 47, 9.6, 'plaster', [0.66, 0.78, 0.80], 'garage'], [47, 62, 13, 'concrete', [1, 1, 1], 'shop']
    ];
    fac.forEach((f, i) => {
      const [x0, x1, h, m, tint, style] = f;
      const top = style === 'ruin' ? h - 2.4 : h;
      box(x0, 0, -54, x1, top, -41, m, { tint, faces: { py: 'roof' } });
      solid((x0 + x1) / 2, top / 2, -40.8, (x1 - x0) / 2, top / 2, 0.2, 0, 'concrete', NOLIGHT);
      prop('facade', x0, 0, -41, 0, { w: x1 - x0, h, m, tn: tint, ox: x0, style, seed: i });
    });
    for (const s of [-1, 1]) solid(0, 25, -41, 62, 12, 0.5, 0, 'concrete', F.MOVE);

    // Street dressing
    const bus = { x: 1.5, z: -33.6, yaw: 0.34 };
    prop('bus', bus.x, 0, bus.z, bus.yaw);
    solid(bus.x, 1.65, bus.z, 5.2, 1.4, 1.25, bus.yaw, 'metal');
    car(-20, -36, 0.03, [0.5, 0.07, 0.05], 'sedan', { id: 1 }); car(-29.5, -31.2, PI, [0.75, 0.74, 0.7], 'van', { id: 2, txt: 'TIDEWATER BAKERY', tc: '#7a2b14', rack: 1 });
    car(-41, -34.2, 0.9, [1, 1, 1], 'sedan', { wreck: 1 }); car(17, -31.3, PI + 0.05, [0.12, 0.22, 0.34], 'hatch', { id: 3, rackR: 1 });
    car(26.5, -35.4, 0.0, [0.78, 0.55, 0.1], 'sedan', { id: 4, taxi: 1 }); car(39.5, -33, -0.75, [1, 1, 1], 'van', { wreck: 1 }); car(47.5, -36, 0.05, [0.34, 0.42, 0.36], 'pickup', { id: 0, load: 1, old: 1 });
    barrier(-12, -34.6, 1.2); barrier(-11.3, -32.2, 1.5); barrier(12.5, -35, 1.75); barrier(13, -32.6, 1.45);
    barrier(-51, -35.6, 1.57); barrier(-51, -33.4, 1.57); barrier(-51.2, -31.2, 1.5); barrier(52, -35.4, 1.57); barrier(52, -33.2, 1.6); barrier(52, -31, 1.57);
    sandbags(-33.5, -35.4, 1.57, 2.6); sandbags(33, -30.9, 1.45, 2.6); sandbags(-3.5, -28.6, 0.1, 3);
    for (const x of [-52, -31, -9, 13, 36, 55]) lampPost(x, -37.3, 0, x % 2 ? 1 : 0);
    for (const x of [-42, -18, 22, 45]) lampPost(x, -29.7, Math.PI);
    prop('dumpster', -46.5, 0.13, -39.9, 0); solid(-46.5, 0.75, -39.9, 0.95, 0.62, 0.55, 0, 'metal');
    prop('dumpster', 8.4, 0.13, -39.8, 0.1); solid(8.4, 0.75, -39.8, 0.95, 0.62, 0.55, 0.1, 'metal');

    // ------------------------------------------------------------------ Hotel Meridian (north west)
    const H = 3.6, T = 0.3;
    const hotelT = [1.0, 0.86, 0.64];
    (function hotel() {
      const x0 = -46, x1 = -22, z0 = -27, z1 = -11, o = { tint: hotelT, fm: 'planks', ft: [0.55, 0.72, 0.70], st: 'hotel' };
      box(x0, -0.6, z0, x1, 0.1, z1, 'tile', { faces: { px: 'concrete', nx: 'concrete', pz: 'concrete', nz: 'concrete' } });
      // ground floor
      wall('x', z0 + T / 2, x0, x1, 0.1, H, T, [
        { a: -44.4, b: -41.2, y0: 0.95, y1: 2.8, k: 'glass' }, { a: -39.6, b: -36.6, y0: 0.95, y1: 2.8, k: 'win' }, { a: -35, b: -33.2, y1: 2.5, k: 'door', lf: 2 },
        { a: -31.4, b: -28.4, y0: 0.95, y1: 2.8, k: 'win' }, { a: -26.8, b: -23.8, y0: 0.95, y1: 2.8, k: 'glass' }], 'inner', 'plaster', o);
      wall('x', z1 - T / 2, x0, x1, 0.1, H, T, [
        { a: -42.4, b: -40.6, y1: 2.5, k: 'door' }, { a: -38.4, b: -35.6, y0: 1.0, y1: 2.6, k: 'win' }, { a: -30.6, b: -27.8, y0: 1.0, y1: 2.6, k: 'glass' }, { a: -26, b: -24.2, y1: 2.5, k: 'door' }], 'plaster', 'inner', o);
      wall('z', x0 + T / 2, z0 + T, z1 - T, 0.1, H, T, [{ a: -16.6, b: -14.8, y1: 2.5, k: 'door' }, { a: -24, b: -21.4, y0: 1.0, y1: 2.6, k: 'win' }], 'inner', 'plaster', o);
      wall('z', x1 - T / 2, z0 + T, z1 - T, 0.1, H, T, [{ a: -21.4, b: -19.6, y1: 2.5, k: 'door', lf: 2 }, { a: -25.6, b: -23, y0: 1.0, y1: 2.6, k: 'glass' }], 'plaster', 'inner', o);
      // partitions
      wall('x', -18.4, x0 + T, -34, 0.1, 3.3, 0.18, [{ a: -40, b: -38.2, y1: 2.4, k: 'door' }], 'inner', 'inner', { tint: [0.9, 0.98, 0.92] });
      wall('z', -34, -18.4, z1 - T, 0.1, 3.3, 0.18, [{ a: -14.6, b: -12.8, y1: 2.4, k: 'door' }], 'inner', 'inner', { tint: [0.9, 0.98, 0.92] });
      wall('x', -18.4, -33.0, -27.2, 0.1, 3.3, 0.18, [], 'inner', 'inner', { tint: [0.9, 0.98, 0.92] });
      // stairs + first floor slab with stairwell
      stairs(-33.0, -17.5, '+x', 1.6, 0.1, H, 5.6, 'solid', 'woodfloor');
      const sl = { faces: { py: 'woodfloor', ny: 'ceiling' } };
      box(x0 + T, H - 0.25, z0 + T, x1 - T, H, -18.31, 'concrete', sl);
      box(x0 + T, H - 0.25, -16.7, x1 - T, H, z1 - T, 'concrete', sl);
      box(x0 + T, H - 0.25, -18.31, -31.4, H, -16.7, 'concrete', sl);
      box(-27.4, H - 0.25, -18.31, x1 - T, H, -16.7, 'concrete', sl);
      rail(-31.4, -16.65, -27.4, -16.65, H); rail(-31.4, -18.3, -31.4, -16.7, H); rail(-31.4, -18.36, -27.4, -18.36, H);
      // first floor
      const t2 = 7.2;
      wall('x', z0 + T / 2, x0, x1, H, t2, T, [
        { a: -44, b: -42, y0: 4.55, y1: 6.3, k: 'win' }, { a: -39.4, b: -37.4, y0: 4.55, y1: 6.3, k: 'win' }, { a: -35, b: -33, y0: 4.55, y1: 6.3, k: 'win' },
        { a: -30.6, b: -28.6, y0: 4.55, y1: 6.3, k: 'win' }, { a: -26, b: -24, y0: 4.55, y1: 6.3, k: 'win' }], 'inner', 'plaster', o);
      wall('x', z1 - T / 2, x0, x1, H, t2, T, [
        { a: -44, b: -42, y0: 4.55, y1: 6.3, k: 'glass' }, { a: -38.6, b: -36.8, y1: 6.1, k: 'door', lf: 2 }, { a: -35, b: -32.4, y0: 4.55, y1: 6.3, k: 'win' }, { a: -29, b: -26, y0: 4.55, y1: 6.3, k: 'win' }], 'plaster', 'inner', o);
      wall('z', x0 + T / 2, z0 + T, z1 - T, H, t2, T, [{ a: -22, b: -20, y0: 4.55, y1: 6.3, k: 'win' }, { a: -15, b: -13, y0: 4.55, y1: 6.3, k: 'win' }], 'inner', 'plaster', o);
      wall('z', x1 - T / 2, z0 + T, z1 - T, H, t2, T, [{ a: -24.6, b: -22.6, y0: 4.55, y1: 6.3, k: 'win' }, { a: -15.4, b: -13.4, y0: 4.55, y1: 6.3, k: 'win' }], 'plaster', 'inner', o);
      wall('z', -36, z0 + T, z1 - T, H, 6.95, 0.18, [{ a: -25.4, b: -23.6, y1: 6.0, k: 'door' }, { a: -14.4, b: -12.6, y1: 6.0, k: 'door' }], 'inner', 'inner', { tint: [0.82, 0.9, 1] });
      wall('x', -20.4, x0 + T, -36, H, 6.95, 0.18, [{ a: -39.4, b: -37.6, y1: 6.0, k: 'door' }], 'inner', 'inner', { tint: [0.82, 0.9, 1] });
      // roof
      box(x0, 6.95, z0, x1, t2, z1, 'concrete', { faces: { py: 'roof', ny: 'ceiling', px: 'plaster', nx: 'plaster', pz: 'plaster', nz: 'plaster' }, tint: hotelT });
      const pr = { tint: hotelT, faces: { py: 'concrete' } };
      box(x0, t2, z0, x1, 7.95, z0 + 0.3, 'plaster', pr); box(x0, t2, z1 - 0.3, x1, 7.95, z1, 'plaster', pr);
      box(x0, t2, z0 + 0.3, x0 + 0.3, 7.95, z1 - 0.3, 'plaster', pr); box(x1 - 0.3, t2, z0 + 0.3, x1, 7.95, z1 - 0.3, 'plaster', pr);
      deco(x0 - 0.12, H - 0.14, z0 - 0.1, x1 + 0.12, H + 0.1, z0, 'concrete', [1, 0.95, 0.88]); deco(x0 - 0.12, H - 0.14, z1, x1 + 0.12, H + 0.1, z1 + 0.1, 'concrete', [1, 0.95, 0.88]);
      deco(x0 - 0.12, 7.9, z0 - 0.12, x1 + 0.12, 8.05, z0 + 0.36, 'concrete', [1, 0.95, 0.88]); deco(x0 - 0.12, 7.9, z1 - 0.36, x1 + 0.12, 8.05, z1 + 0.12, 'concrete', [1, 0.95, 0.88]);
      deco(x1 - 0.36, 7.9, z0, x1 + 0.12, 8.05, z1, 'concrete', [1, 0.95, 0.88]); deco(x0 - 0.12, 7.9, z0, x0 + 0.36, 8.05, z1, 'concrete', [1, 0.95, 0.88]);
      // balcony
      box(-41.5, H - 0.2, z1, -31, H, z1 + 1.7, 'concrete');
      rail(-41.4, z1 + 1.58, -31.1, z1 + 1.58, H, { bal: 1 }); rail(-41.4, z1 + 0.1, -41.4, z1 + 1.5, H, { bal: 1 }); rail(-31.1, z1 + 0.1, -31.1, z1 + 1.5, H, { bal: 1 });
      for (const x of [-41, -31.5]) box(x - 0.15, 0, z1 + 1.35, x + 0.15, H - 0.2, z1 + 1.65, 'concrete');
      for (const [x, z] of [[-40, -23], [-29, -23], [-39, -14.6], [-27, -14]]) { ceilLamp(x, 3.33, z); ceilLamp(x + 0.5, 6.93, z); }
      prop('acunit', -40, t2, -16, 0.1); prop('acunit', -28, t2, -22, 1.6); prop('watertank', -33, t2, -14.5, 0); prop('antenna', -25, t2, -25, 0);
      L.signs.push({ text: 'HOTEL MERIDIAN', x: -34.1, y: 4.05, z: -27.02, yaw: PI, w: 5, h: 0.52, bg: '#16323a', fg: '#e9d9a9', serif: 1 });
      prop('awning', -42.8, 3.05, -27, PI, { w: 3.8, c: [0.45, 0.09, 0.07] }); prop('awning', -25.3, 3.05, -27, PI, { w: 3.6, c: [0.45, 0.09, 0.07] }); prop('awning', -34.1, 3.42, -27, PI, { w: 2.8, c: [0.08, 0.25, 0.27] });
      L.signs.push({ text: 'HOTEL MERIDIAN', roof: 1, x: -34, y: 8.72, z: -26.5, yaw: PI, w: 11, h: 1.35 });
    })();

    // ------------------------------------------------------------------ Harbour Authority (north east)
    (function office() {
      const x0 = 20, x1 = 46, z0 = -27, z1 = -11, o = { tint: [0.92, 0.95, 1.0], fm: 'metal', ft: [1.7, 1.7, 1.6], st: 'office' };
      box(x0, -0.6, z0, x1, 0.1, z1, 'yard', { uvo: 0.2 });
      wall('x', z0 + T / 2, x0, x1, 0.1, H, T, [
        { a: 21.6, b: 24.6, y0: 1.0, y1: 2.8, k: 'win' }, { a: 26.6, b: 28.4, y1: 2.5, k: 'door' }, { a: 30.6, b: 33.6, y0: 1.0, y1: 2.8, k: 'glass' }, { a: 42, b: 44.4, y0: 1.0, y1: 2.8, k: 'win' }], 'inner', 'brick', o);
      wall('x', z1 - T / 2, x0, x1, 0.1, H, T, [
        { a: 23, b: 27, y1: 3.0, k: 'roll', fm: 'metal', ft: [0.9, 0.6, 0.1] }, { a: 29, b: 33, y1: 3.0, k: 'roll', fm: 'metal', ft: [0.9, 0.6, 0.1] }, { a: 36, b: 38.6, y0: 1.0, y1: 2.6, k: 'glass' }, { a: 41, b: 42.8, y1: 2.5, k: 'door' }], 'brick', 'inner', o);
      wall('z', x0 + T / 2, z0 + T, z1 - T, 0.1, H, T, [{ a: -20.6, b: -18.8, y1: 2.5, k: 'door' }, { a: -16, b: -13.4, y0: 1.0, y1: 2.6, k: 'win' }], 'inner', 'brick', o);
      wall('z', x1 - T / 2, z0 + T, z1 - T, 0.1, H, T, [{ a: -22, b: -20.2, y1: 2.5, k: 'door' }], 'brick', 'inner', o);
      wall('z', 34.6, z0 + T, z1 - T, 0.1, 3.3, 0.18, [{ a: -18.2, b: -16.4, y1: 2.4, k: 'door' }, { a: -24.6, b: -22.8, y1: 2.4, k: 'open' }], 'inner', 'inner', { tint: [0.9, 0.95, 0.9] });
      // interior stairs along the south-east room
      stairs(43.6, -13.1, '-x', 1.6, 0.1, H, 5.6, 'solid', 'concrete');
      const sl = { faces: { py: 'tile', ny: 'ceiling' } };
      box(x0 + T, H - 0.25, z0 + T, x1 - T, H, -13.95, 'concrete', sl);
      box(x0 + T, H - 0.25, -13.95, 38, H, z1 - T, 'concrete', sl);
      box(42, H - 0.25, -13.95, x1 - T, H, z1 - T, 'concrete', sl);
      rail(38, -14.0, 42, -14.0, H); rail(42.05, -13.95, 42.05, z1 - T, H);
      wall('x', -14.05, 36.8, 43.2, 0.1, 3.3, 0.18, [], 'inner', 'inner');
      const t2 = 7.2;
      wall('x', z0 + T / 2, x0, x1, H, t2, T, [
        { a: 21.4, b: 24.4, y0: 4.6, y1: 6.4, k: 'win' }, { a: 26.4, b: 29.4, y0: 4.6, y1: 6.4, k: 'win' }, { a: 31.4, b: 34.4, y0: 4.6, y1: 6.4, k: 'glass' }, { a: 36.4, b: 39.4, y0: 4.6, y1: 6.4, k: 'win' }, { a: 41.4, b: 44.4, y0: 4.6, y1: 6.4, k: 'win' }], 'inner', 'brick', o);
      wall('x', z1 - T / 2, x0, x1, H, t2, T, [
        { a: 21.4, b: 24.4, y0: 4.6, y1: 6.4, k: 'win' }, { a: 26.4, b: 29.4, y0: 4.6, y1: 6.4, k: 'glass' }, { a: 31.4, b: 34.4, y0: 4.6, y1: 6.4, k: 'win' }], 'brick', 'inner', o);
      wall('z', x0 + T / 2, z0 + T, z1 - T, H, t2, T, [{ a: -25, b: -22, y0: 4.6, y1: 6.4, k: 'win' }, { a: -17, b: -14, y0: 4.6, y1: 6.4, k: 'win' }], 'inner', 'brick', o);
      wall('z', x1 - T / 2, z0 + T, z1 - T, H, t2, T, [{ a: -22.2, b: -20.4, y1: 6.1, k: 'door' }, { a: -17, b: -14.6, y0: 4.6, y1: 6.4, k: 'win' }], 'brick', 'inner', o);
      wall('z', 35.4, -21, z1 - T, H, 6.95, 0.18, [{ a: -18.4, b: -16.6, y1: 6.0, k: 'door' }], 'inner', 'inner', { tint: [0.95, 0.9, 0.82] });
      box(x0, 6.95, z0, x1, t2, z1, 'concrete', { faces: { py: 'roof', ny: 'ceiling' } });
      const pr = { tint: [0.92, 0.95, 1], faces: { py: 'concrete' } };
      box(x0, t2, z0, x1, 8.1, z0 + 0.3, 'brick', pr); box(x0, t2, z1 - 0.3, x1, 8.1, z1, 'brick', pr);
      box(x0, t2, z0 + 0.3, x0 + 0.3, 8.1, z1 - 0.3, 'brick', pr); box(x1 - 0.3, t2, z0 + 0.3, x1, 8.1, z1 - 0.3, 'brick', pr);
      for (const zz of [[z0 - 0.08, z0], [z1, z1 + 0.08]]) { deco(x0 - 0.1, H - 0.12, zz[0], x1 + 0.1, H + 0.14, zz[1], 'concrete'); deco(x0 - 0.1, 7.95, zz[0] - 0.04, x1 + 0.1, 8.2, zz[1] + 0.04, 'concrete'); }
      deco(x0 - 0.12, 7.95, z0, x0, 8.2, z1, 'concrete'); deco(x1, 7.95, z0, x1 + 0.12, 8.2, z1, 'concrete');
      // exterior fire stairs on the east side
      stairs(47.1, -13.4, '-z', 1.4, 0, H, 5.8, 'metal', 'metal');
      box(46, H - 0.12, -22.6, 47.8, H, -19.2, 'metal', { flags: F.MOVE | F.SHOT, tint: [0.7, 0.7, 0.7] });
      rail(47.75, -22.6, 47.75, -19.2, H); rail(46, -22.55, 47.8, -22.55, H);
      // open plan office upstairs, desk clusters for cover
      for (const [x, z] of [[27, -22], [27, -15], [40, -21], [32, -19]]) { ceilLamp(x, 3.33, z); ceilLamp(x, 6.93, z); }
      prop('acunit', 26, t2, -15, 0); prop('acunit', 29, t2, -15, 0); prop('acunit', 38, t2, -23, 1.57); prop('dishbig', 42.6, t2, -14.4, 0.8); solid(42.6, t2 + 0.9, -14.4, 0.8, 0.9, 0.8, 0, 'metal', NOLIGHT); prop('antenna', 22, t2, -25, 0);
      L.signs.push({ text: 'HARBOUR AUTHORITY', x: 29.5, y: 3.3, z: -10.96, yaw: 0, w: 7.5, h: 0.55, bg: '#1b2733', fg: '#dfe7ea' });
      L.signs.push({ text: 'CHANDLERY', x: 27.5, y: 3.1, z: -27.02, yaw: Math.PI, w: 4.6, h: 0.6, bg: '#7a2b14', fg: '#f3e3c2' });
    })();

    // ------------------------------------------------------------------ plaza
    (function plaza() {
      const fx = -1, fz = -19.2;
      prop('fountain', fx, 0, fz, 0);
      for (let i = 0; i < 4; i++) solid(fx, 0.3, fz, 2.6, 0.3, 1.077, i * Math.PI / 4, 'concrete');
      solid(fx, 2.2, fz, 0.55, 2.2, 0.55, 0, 'concrete');
      const stall = (x, z, yaw, c) => {
        prop('stall', x, 0, z, yaw, { c, k: L.props.filter(q => q.type === 'stall').length });
        solid(x, 0.5, z, 1.3, 0.5, 0.5, yaw, 'wood');
        solid(x, 2.45, z, 1.6, 0.06, 1.1, yaw, 'wood', F.LIGHT | F.SHOT);
      };
      stall(-12.5, -22.5, 0.05, [0.55, 0.1, 0.08]); stall(-12.4, -15.4, Math.PI, [0.1, 0.3, 0.32]); stall(10.6, -23, -0.1, [0.72, 0.5, 0.12]); stall(11, -15.6, Math.PI + 0.1, [0.12, 0.2, 0.42]);
      planter(-7.4, -24.4, 1.6, 0.6); planter(6.2, -24.2, 1.6, 0.6); planter(-7, -13, 1.8, 0.6); planter(5.6, -13, 1.8, 0.6);
      tree(-7.4, -24.4, 1); tree(6.2, -24.2, 1.1); tree(-7, -13, 1.05); tree(5.6, -13, 0.95);
      sandbags(-16.6, -19.5, 1.57, 2.8); sandbags(15.6, -19, 1.5, 2.8);
      crate(-18.4, 0, -13.2, 1.2, 0.2); crate(-19.6, 0, -13.6, 0.9, 0.5); crate(17.2, 0, -25, 1.2, -0.2); crate(17.4, 0, -13.4, 1.0, 0.3);
      prop('bench', -4.5, 0.02, -15.2, 0.4); prop('bench', 2.6, 0.02, -23.2, 2.9); lampPost(-15, -11.6, Math.PI); lampPost(13.4, -11.6, Math.PI);
    })();

    // ------------------------------------------------------------------ service road
    barrier(-20, -8.4, 1.4); barrier(18.6, -8.8, 1.7); car(-4.5, -9.6, 0.12, [0.16, 0.3, 0.2], 'hatch', { id: 1 }); crate(6.6, 0, -7.2, 1.2, 0.1); crate(7.8, 0, -7.1, 1.0, 0.3); crate(7.1, 1.2, -7.15, 0.8, 0.6);
    prop('dumpster', -14.8, 0, -10.4, Math.PI / 2 * 0.1); solid(-14.8, 0.62, -10.4, 0.95, 0.62, 0.55, 0.157, 'metal');
    barrel(14.2, -7, [0.62, 0.36, 0.05]); barrel(14.8, -7.4, [0.1, 0.25, 0.45]); pallet(-9.6, -7, 0.1, 5); sandbags(35, -8.6, 1.57, 2.6); sandbags(-33, -7.6, 1.5, 2.6);

    // ------------------------------------------------------------------ warehouse
    (function warehouse() {
      const x0 = -22, x1 = 22, z0 = -6, z1 = 12, top = 8.4, t = 0.3;
      box(x0, -0.6, z0, x1, 0.06, z1, 'yard', { uvo: 0.61, tint: [0.92, 0.94, 0.95] });
      const base = 1.3, wt = { tint: [0.62, 0.74, 0.78], st: 'ware' };
      const two = (axis, at, a0, a1, ops, outP) => {
        const lo = [], hi = [];
        for (const p of ops) { const y0 = p.y0 === undefined ? 0.06 : p.y0; if (y0 < base) lo.push(Object.assign({}, p, { y1: Math.min(p.y1, base), k: 'open' })); hi.push(Object.assign({}, p, { y0: Math.max(y0, base), k: p.y0 === undefined ? 'open' : p.k })); }
        wall(axis, at, a0, a1, 0.06, base, t, lo, 'concrete', 'concrete');
        wall(axis, at, a0, a1, base, top, t * 0.6, hi, 'corrug', 'corrug', wt);
        for (const p of ops) if (p.y0 === undefined) {
          const d = t / 2 + 0.05, m = 'metal', ti = [0.85, 0.55, 0.08];
          if (axis === 'x') { deco(p.a - 0.14, 0, at - d, p.a, p.y1 + 0.14, at + d, m, ti); deco(p.b, 0, at - d, p.b + 0.14, p.y1 + 0.14, at + d, m, ti); deco(p.a, p.y1, at - d, p.b, p.y1 + 0.14, at + d, m, ti); }
          else { deco(at - d, 0, p.a - 0.14, at + d, p.y1 + 0.14, p.a, m, ti); deco(at - d, 0, p.b, at + d, p.y1 + 0.14, p.b + 0.14, m, ti); deco(at - d, p.y1, p.a, at + d, p.y1 + 0.14, p.b, m, ti); }
        }
      };
      two('x', z0 + t / 2, x0, x1, [
        { a: -14.2, b: -12, y1: 2.6 }, { a: 9, b: 11.2, y1: 2.6 },
        { a: -9, b: -6, y0: 4.35, y1: 5.9, k: 'win' }, { a: 5, b: 8, y0: 4.35, y1: 5.9, k: 'win' }, { a: 13, b: 16, y0: 4.35, y1: 5.9, k: 'win' }, { a: -18, b: -15.6, y0: 4.35, y1: 5.9, k: 'win' }, { a: -1.4, b: 1.4, y0: 4.35, y1: 5.9, k: 'win' }]);
      two('x', z1 - t / 2, x0, x1, [
        { a: -12, b: -7.4, y1: 3.8 }, { a: 7.4, b: 12, y1: 3.8 },
        { a: -20, b: -15, y0: 5.2, y1: 7.2, k: 'win' }, { a: -3.2, b: 3.2, y0: 5.2, y1: 7.2, k: 'win' }, { a: 15, b: 20, y0: 5.2, y1: 7.2, k: 'win' }]);
      two('z', x0 + t / 2, z0 + t, z1 - t, [{ a: 0.6, b: 5.2, y1: 3.8 }, { a: 7, b: 10.4, y0: 5.2, y1: 7.2, k: 'win' }]);
      two('z', x1 - t / 2, z0 + t, z1 - t, [{ a: 0.6, b: 5.2, y1: 3.8 }, { a: 7, b: 10.4, y0: 5.2, y1: 7.2, k: 'win' }]);
      // roof with open skylight slots
      const rf = (a, b, c, d) => box(a, top, c, b, top + 0.18, d, 'corrug', { tint: [0.6, 0.6, 0.6], faces: { py: 'corrug' } });
      const sky = [[-16, -12.5], [-2, 2], [12.5, 16]];
      rf(x0 - 0.3, x1 + 0.3, z0 - 0.3, -1.5); rf(x0 - 0.3, x1 + 0.3, 8, z1 + 0.3);
      let c = x0 - 0.3; for (const s of sky) { rf(c, s[0], -1.5, 8); c = s[1]; } rf(c, x1 + 0.3, -1.5, 8);
      for (const s of sky) prop('skylight', s[0], top + 0.18, -1.5, 0, { w: s[1] - s[0], d: 9.5 });
      deco(x0 - 0.35, top - 0.1, z0 - 0.38, x1 + 0.35, top + 0.3, z0 - 0.28, 'dark'); deco(x0 - 0.35, top - 0.1, z1 + 0.28, x1 + 0.35, top + 0.3, z1 + 0.38, 'dark');
      deco(x0 - 0.38, top - 0.1, z0 - 0.3, x0 - 0.28, top + 0.3, z1 + 0.3, 'dark'); deco(x1 + 0.28, top - 0.1, z0 - 0.3, x1 + 0.38, top + 0.3, z1 + 0.3, 'dark');
      // columns & trusses
      for (const x of [-11, 0, 11]) for (const z of [-2.3, 8.6]) { box(x - 0.15, 0.06, z - 0.15, x + 0.15, top, z + 0.15, 'metal', { tint: [0.75, 0.42, 0.08], lm: false }); }
      for (const x of [-19, -11, -5.5, 0, 5.5, 11, 19]) prop('truss', x, 7.55, z0 + 0.3, -Math.PI / 2, { len: 17.4 });
      // mezzanine on the north wall
      const my = 3.4;
      box(-16, my - 0.16, z0 + t, 16, my, -2.6, 'metal', { tint: [0.55, 0.56, 0.58], faces: { ny: 'dark' } });
      rail(-16, -2.65, -3.4, -2.65, my); rail(3.4, -2.65, 16, -2.65, my);
      stairs(-21.2, -3.5, '+x', 1.5, 0.06, my, 5.2, 'metal', 'metal'); stairs(21.2, -3.5, '-x', 1.5, 0.06, my, 5.2, 'metal', 'metal');
      rail(-16, z0 + 0.35, -16, -4.3, my); rail(16, z0 + 0.35, 16, -4.3, my);
      for (const x of [-14.5, -7, 7, 14.5]) box(x - 0.09, 0.06, -2.9, x + 0.09, my - 0.16, -2.72, 'metal', { tint: [0.4, 0.4, 0.42], lm: false });
      // foreman's office hanging over the floor
      box(-3.4, my - 0.16, -2.6, 3.4, my, 0.6, 'metal', { tint: [0.55, 0.56, 0.58], faces: { ny: 'dark' } });
      wall('x', 0.52, -3.4, 3.4, my, 6.2, 0.14, [{ a: -2.8, b: 2.8, y0: my + 0.95, y1: my + 2.1, k: 'glass' }], 'planks', 'inner', { tint: [0.8, 0.85, 0.85] });
      wall('z', -3.33, -5.5, 0.45, my, 6.2, 0.14, [{ a: -4.9, b: -3.3, y1: my + 2.2, k: 'door' }, { a: -2, b: 0, y0: my + 0.95, y1: my + 2.1, k: 'win' }], 'inner', 'planks', { tint: [0.8, 0.85, 0.85] });
      wall('z', 3.33, -5.5, 0.45, my, 6.2, 0.14, [{ a: -4.9, b: -3.3, y1: my + 2.2, k: 'door' }, { a: -2, b: 0, y0: my + 0.95, y1: my + 2.1, k: 'win' }], 'planks', 'inner', { tint: [0.8, 0.85, 0.85] });
      box(-3.5, 6.2, -5.7, 3.5, 6.32, 0.65, 'metal', { tint: [0.5, 0.5, 0.5] });
      prop('desk', -1.4, my, -1.2, PI, { v: 1 }); prop('officechair', -1.3, my, -0.35, PI + 0.4); solid(-1.4, my + 0.38, -1.2, 0.8, 0.38, 0.4, 0, 'wood');
      ceilLamp(0, 6.18, -3);
      for (const x of [-3.1, 3.1]) box(x - 0.1, 0.06, 0.3, x + 0.1, my - 0.16, 0.5, 'metal', { tint: [0.4, 0.4, 0.42], lm: false });
      // floor dressing
      cont(-6.4, 6.9, 0, false, 0, C.orange, 'open');
      cont(6.6, 3.2, Math.PI / 2, false, 0, C.blue, 'solid');
      const rack = (x, z, yaw, w) => { prop('rack', x, 0.06, z, yaw, { w, id: L.props.filter(q => q.type === 'rack').length + 1 }); solid(x, 1.6, z, w / 2, 1.55, 0.5, yaw, 'wood'); };
      rack(-15, 8.2, 0, 5.4); rack(15.6, 8.4, 0, 5.4); rack(-15.6, 2.2, 0, 4);
      crate(-10, 0.06, 1.2, 1.3, 0.08); crate(-8.6, 0.06, 1.0, 1.1, -0.15); crate(-9.5, 1.36, 1.1, 1.0, 0.4); crate(1.2, 0.06, 6.9, 1.3, 0.12); crate(2.5, 0.06, 7.4, 1.0, 0.5);
      crate(12.2, 0.06, 1.8, 1.3, 0.0); crate(13.6, 0.06, 2.0, 1.0, 0.24); crate(-0.8, 0.06, 2.6, 1.1, 0.7);
      prop('forklift', 15.4, 0.06, 5.0, 2.6); solid(15.4, 0.7, 5.0, 1.1, 0.64, 0.55, 2.6, 'metal'); solid(15.7, 1.8, 5.2, 0.6, 0.5, 0.5, 2.6, 'metal', F.SHOT | F.SIGHT);
      pallet(-18, 5.8, 0.2, 6, 0.06); pallet(-3.4, 10.2, 0.0, 4, 0.06); pallet(18.6, -1.6, 0.4, 3, 0.06); barrel(-20.8, 7.6, [0.1, 0.25, 0.45], 0.06); barrel(-20.9, 8.3, [0.5, 0.12, 0.08], 0.06); barrel(20.6, 10.6, [0.62, 0.36, 0.05], 0.06); barrel(4, -4.6, [0.1, 0.3, 0.2], 0.06);
      crate(-11.5, my, -5.1, 0.9, 0.1); crate(12.4, my, -5.1, 0.9, 0.3); crate(6.3, my, -3.3, 0.8, 0.0);
      for (const [x, z] of [[-14, 3], [-6, 3], [6, 8], [14, 3], [-14, 9.5], [14, 9.5]]) { ceilLamp(x, 7.2, z, true); prop('lampcord', x, 7.2, z, 0, { h: 1.2 }); }
      ceilLamp(-10, 3.2, -4.3); ceilLamp(10, 3.2, -4.3);
      L.signs.push({ text: 'BERTH 7', x: -9.2, y: 5.7, z: 12.07, yaw: 0, w: 7, h: 1.4, paint: true, fg: '#e8e2d0' });
      L.signs.push({ text: 'NORTHSTAR FREIGHT', x: -22.07, y: 6.4, z: 1.3, yaw: -Math.PI / 2, w: 9, h: 1.1, paint: true, fg: '#e8e2d0' });
      L.signs.push({ text: 'NORTHSTAR FREIGHT', x: 22.07, y: 6.4, z: 1.3, yaw: Math.PI / 2, w: 9, h: 1.1, paint: true, fg: '#e8e2d0' });
    })();

    // ------------------------------------------------------------------ west yard (blue spawn side)
    (function west() {
      prop('truck', -36.5, 0, 1.8, 0.16, { tint: [0.13, 0.24, 0.32] });
      solid(-37.7, 1.9, 2.0, 3.9, 1.35, 1.25, 0.16, 'metal'); solid(-32.0, 1.4, 1.1, 1.1, 1.1, 1.15, 0.16, 'metal');
      box(-54.5, 0, -1.6, -51.3, 2.7, 1.6, 'concrete', { faces: { py: 'roof' }, tint: [0.95, 0.92, 0.84] });
      prop('booth', -52.9, 0, 0, 0);
      barrier(-46.6, -3.6, 1.57); barrier(-46.4, -1.4, 1.5); barrier(-46.6, 6, 1.6); sandbags(-42.6, 9.4, 0.1, 3); sandbags(-27.2, 5.0, 1.57, 3);
      crate(-26, 0, -3.6, 1.3, 0.1); crate(-27.4, 0, -3.9, 1.1, -0.2); crate(-26.7, 1.2, -3.7, 0.9, 0.5); crate(-44.6, 0, -8.4, 1.3, 0.3); crate(-31, 0, 10.4, 1.3, 0.2); crate(-29.6, 0, 10.8, 1.0, 0);
      prop('tank', -39.5, 0, 11.2, 0, { r: 1.5, l: 5 }); solid(-39.5, 1.9, 11.2, 2.7, 1.5, 1.3, 0, 'metal');
      pallet(-50, 10, 0.3, 6); pallet(-48.6, 10.3, 0, 3); barrel(-49.8, -6.8, [0.5, 0.12, 0.08]); barrel(-49.2, -7.3, [0.1, 0.25, 0.45]); barrel(-24, 9.8, [0.62, 0.36, 0.05]); barrel(-24.6, 10.3, [0.62, 0.36, 0.05]);
      car(-53.5, -18.5, 1.62, [0.32, 0.34, 0.24], 'pickup', { id: 2, load: 2 }); car(-50.5, -23.4, 1.5, [0.55, 0.52, 0.46], 'sedan', { id: 3 });
      cont(-55.6, 20.5, Math.PI / 2, true, 0, C.teal); cont(-57.6, 10.0, Math.PI / 2, false, 0, C.grey);
      lampPost(-47.5, 13.4, -1.2); lampPost(-24, -5.2, 0.5); lampPost(-58, -12, 0);
      crate(-57.4, 0, -14, 1.3, 0.1); crate(-48.6, 0, -13.4, 1.2, 0.2);
    })();

    // ------------------------------------------------------------------ east yard (rail depot)
    (function east() {
      for (const x of [51.2, 52.7]) deco(x - 0.04, 0, -26, x + 0.04, 0.06, 36, 'rust', [0.8, 0.8, 0.85]);
      for (let z = -25.6; z < 36; z += 0.9) deco(50.6, 0, z - 0.11, 53.3, 0.025, z + 0.11, 'planks', [0.45, 0.42, 0.4]);
      const wagon = (z, c, open) => {
        prop('wagon', 51.95, 0, z, PI / 2, { c, open, id: 210 + Math.round(z + 20) });
        const x0 = 50.65, x1 = 53.25, y0 = 1.0, y1 = 3.5, z0 = z - 5, z1 = z + 5, tt = { tint: c };
        box(x0, y0 - 0.14, z0, x1, y0, z1, 'planks', { tint: [0.6, 0.6, 0.6], faces: { ny: 'dark' } });
        box(x0, y1, z0, x1, y1 + 0.1, z1, 'metal', { tint: c });
        box(x0, y0, z0, x1, y1, z0 + 0.08, 'corrug', tt); box(x0, y0, z1 - 0.08, x1, y1, z1, 'corrug', tt);
        for (const x of [x0, x1 - 0.08]) {
          if (open) { box(x, y0, z0 + 0.08, x + 0.08, y1, z - 1.2, 'corrug', tt); box(x, y0, z + 1.2, x + 0.08, y1, z1 - 0.08, 'corrug', tt); } else box(x, y0, z0 + 0.08, x + 0.08, y1, z1 - 0.08, 'corrug', tt);
        }
        solid(51.95, 0.45, z, 1.1, 0.4, 4.9, 0, 'metal', F.ALL);
      };
      wagon(-1.5, [0.62, 0.2, 0.12], true); wagon(9.8, [0.3, 0.34, 0.3], false); wagon(-19, [0.32, 0.27, 0.2], false);
      box(47.6, 0, -4.4, 50.4, 1.0, 1.4, 'concrete', { faces: { py: 'slabs' } });
      stairs(46.0, -1.5, '+x', 2.4, 0, 1.0, 1.6, 'solid', 'concrete');
      crate(49.6, 1.0, -3.6, 1.1, 0.1); crate(49.4, 1.0, 0.7, 0.9, 0.3);
      prop('silo', 27.4, 0, 7.6, 0); solid(27.4, 3, 7.6, 1.5, 3, 1.5, 0, 'metal'); solid(27.4, 3, 7.6, 1.5, 3, 1.5, Math.PI / 4, 'metal');
      prop('generator', 34.6, 0, 9.6, 0.1); solid(34.6, 0.85, 9.6, 1.5, 0.85, 0.65, 0.1, 'metal');
      crate(25.4, 0, -3.6, 1.3, 0.15); crate(26.8, 0, -3.8, 1.0, -0.3); sandbags(29.6, 1.6, 1.57, 3); sandbags(41, 8.6, 0.05, 3);
      cont(36.4, 1.4, 0.12, false, 0, C.green, 'one'); crate(40.8, 0, 2.6, 1.2, 0.3); crate(31.2, 0, 11.8, 1.2, 0); crate(43.6, 0, -8, 1.3, 0.2);
      barrier(44.4, -4.5, 1.57); barrier(44.6, 5.6, 1.5); barrel(38.4, 11.8, [0.5, 0.12, 0.08]); barrel(39, 12.2, [0.1, 0.25, 0.45]); barrel(24, 10.6, [0.1, 0.3, 0.2]);
      pallet(57.4, 4, 0.1, 5); pallet(57.2, -8, 0.4, 3); lampPost(46.6, 13.2, 1.4); lampPost(24.4, -5.2, -0.5); lampPost(58, -12, Math.PI);
      crate(57.2, 0, -16, 1.3, 0.1); crate(57.4, 0, 12.6, 1.3, 0.3); car(56.6, -23, 1.5, [0.2, 0.26, 0.3], 'hatch', { id: 4 });
    })();

    // ------------------------------------------------------------------ container yard (south lane)
    (function yard() {
      const P = Math.PI / 2;
      // row beside the warehouse
      cont(-40, 18.6, 0.02, true, 0, C.red); cont(-40.6, 18.6, 0, true, 1, C.blue);
      cont(-26, 19.2, 0, true, 0, C.green, 'open');
      cont(-12.6, 18.4, P, false, 0, C.white); cont(-12.6, 18.4, P + 0.04, false, 1, C.orange);
      cont(12.8, 18.6, P, false, 0, C.yellow); cont(26.4, 18.8, 0, true, 0, C.blue); cont(27.6, 18.8, 0, false, 1, C.white);
      cont(41, 18.4, -0.03, true, 0, C.maroon, 'open'); cont(41, 18.4, 0, true, 1, C.grey);
      // middle rows
      cont(-49.4, 27, P, true, 0, C.orange); cont(-49.4, 27.6, P, false, 1, C.white);
      cont(-37.4, 25.6, 0, true, 0, C.grey); cont(-23.6, 26.4, P, false, 0, C.white); cont(-20.8, 26.4, P, false, 0, C.maroon); cont(-22.2, 26.4, P, false, 1, C.green);
      cont(-7.6, 26.8, 0.14, false, 0, C.teal, 'open'); cont(8.2, 25.2, 0, true, 0, C.red); cont(5.2, 25.2, 0, false, 1, C.yellow);
      cont(23.4, 26.6, P, false, 0, C.white, 'one'); cont(36.8, 25.8, 0, true, 0, C.teal); cont(39.8, 25.8, 0, false, 1, C.orange); cont(47.4, 28.5, P, false, 0, C.blue, 'tank');
      // quay side
      cont(-38, 33, 0.05, false, 0, C.yellow); cont(-28.6, 32.6, 0, false, 0, C.red, 'open'); cont(-12, 33.2, -0.06, true, 0, C.green); cont(11.6, 32.8, 0.04, false, 0, C.grey, 'tank'); cont(26, 33.2, 0, true, 0, C.orange, 'open'); cont(42, 33.4, 0.1, false, 0, C.green);
      // raised walkway across the green / red stacks: metal stairs up to container roofs
      stairs(1.6, 27.4, '+x', 1.3, 0, CH, 4.0, 'metal', 'metal');
      box(5.4, CH - 0.02, 26.42, 14.3, CH + 0.04, 28.1, 'metal', { tint: [0.6, 0.6, 0.62], flags: F.MOVE | F.SHOT });
      rail(5.6, 28.05, 14.3, 28.05, CH); for (const x of [6, 10, 14]) box(x - 0.07, 0, 27.9, x + 0.07, CH, 28.04, 'metal', { lm: false, tint: [0.4, 0.4, 0.42] });
      stairs(-36.0, 21.0, '-x', 1.3, 0, CH, 4.0, 'metal', 'metal');
      box(-46, CH - 0.02, 19.84, -40, CH + 0.04, 21.7, 'metal', { tint: [0.6, 0.6, 0.62], flags: F.MOVE | F.SHOT }); rail(-46, 21.65, -40, 21.65, CH); rail(-45.95, 19.9, -45.95, 21.65, CH);
      // cover
      crate(-32.4, 0, 28.8, 1.3, 0.1); crate(-31, 0, 29, 1.0, 0.3); crate(-17, 0, 22.4, 1.3, -0.1); crate(-3, 0, 21.6, 1.3, 0.2); crate(-1.6, 0, 21.4, 1.0, 0); crate(-2.5, 1.3, 21.5, 0.9, 0.5);
      crate(17.8, 0, 22.2, 1.3, 0.2); crate(18, 0, 30.4, 1.3, 0.4); crate(19.3, 0, 30.2, 1.0, 0); crate(31.6, 0, 29.8, 1.3, 0.1); crate(44.6, 0, 22.8, 1.3, 0.3); crate(-44.2, 0, 23, 1.2, 0.2); crate(-43, 0, 31.6, 1.2, 0.1);
      barrier(-18.6, 36.2, 0.05); barrier(-1, 35.4, 1.5); barrier(17, 36, 0.1); barrier(36, 36.4, -0.05); barrier(-46, 36, 0.1); barrier(33, 22, 0.2); barrier(-31, 22.4, -0.1);
      sandbags(1, 31.4, 0, 3); sandbags(-54, 32.8, 0.3, 3); sandbags(53.6, 31.6, -0.2, 3); pallet(-14.6, 23.6, 0.2, 6); pallet(29.6, 22.4, 0, 6); pallet(3.6, 34.6, 0.1, 3);
      barrel(20.4, 22, [0.5, 0.12, 0.08]); barrel(20.9, 22.6, [0.5, 0.12, 0.08]); barrel(-5.2, 30.4, [0.1, 0.25, 0.45]); barrel(-34, 36.4, [0.62, 0.36, 0.05]); barrel(48.4, 22.6, [0.1, 0.3, 0.2]);
      prop('spool', -8.2, 0, 21.6, 0.3, { v: 2 }); solid(-8.2, 0.6, 21.6, 0.62, 0.6, 0.5, 0.3, 'wood'); prop('spool', 34.4, 0, 36, 1.2, { v: 0 }); solid(34.4, 0.6, 36, 0.62, 0.6, 0.5, 1.2, 'wood');
      // gantry crane straddling the yard
      prop('crane', 0, 0, 0, 0);
      for (const x of [-4.5, 4.5]) for (const z of [15.6, 37.6]) { solid(x, 7, z, 0.45, 7, 0.45, 0, 'metal'); }
      for (const z of [15.6, 37.6]) solid(0, 0.55, z, 5.6, 0.35, 0.4, 0, 'metal');
      for (let x = -54; x <= 54; x += 9) { prop('bollard', x, 0, 39.0, 0); solid(x, 0.35, 39.0, 0.28, 0.35, 0.28, 0, 'metal'); }
      lampPost(-30, 37.6, Math.PI); lampPost(15, 37.8, Math.PI); lampPost(44, 37.6, Math.PI);
      cont(55.6, 21, P, true, 0, C.red); cont(55.6, 20.6, P, true, 1, C.teal);
    })();

    // ------------------------------------------------------------------ painted markings / stains
    for (let x = -56; x < 58; x += 6) decal('dash', x, 0.012, -33.5, 0, 1, 0, 2.6, 0.16);
    for (let x = -46; x <= 46; x += 23) for (let k = 0; k < 6; k++) decal('zebra', x + k * 0.9 - 2.2, 0.012, -33.5, 0, 1, 0, 0.5, 6.2);
    decal('line', 0, 0.012, 14.6, 0, 1, 0, 110, 0.14, { c: [0.8, 0.55, 0.06] }); decal('line', 0, 0.012, 36.2, 0, 1, 0, 118, 0.14, { c: [0.8, 0.55, 0.06] });
    for (const x of [-34, -16, 17, 33]) decal('line', x, 0.012, 25, 0, 1, 0, 0.12, 14, { c: [0.75, 0.73, 0.68] });
    decal('num', -52, 0.013, 17, 0, 1, 0, 3, 3, { t: 'A1' }); decal('num', -16, 0.013, 32, 0, 1, 0, 3, 3, { t: 'B4' }); decal('num', 18, 0.013, 16.6, 0, 1, 0, 3, 3, { t: 'C2' }); decal('num', 49, 0.013, 34, 0, 1, 0, 3, 3, { t: 'D7' });
    const posters = [[-30, 1.8, -10.98, 0, 0, 1], [-39.4, 1.9, -10.98, 0, 0, 1], [-21.98, 1.8, -17, 1, 0, 0], [19.98, 1.8, -23, -1, 0, 0], [46.02, 1.7, -24.6, 1, 0, 0], [34.6, 1.7, -10.98, 0, 0, 1], [-46.02, 1.8, -19, -1, 0, 0]];
    posters.forEach((p, i) => { decal('poster', p[0], p[1], p[2], p[3], p[4], p[5], 0.75, 1.05, { i }); decal('poster', p[0] + (p[5] ? 0.85 : 0), p[1] - 0.05, p[2] + (p[5] ? 0 : 0.85), p[3], p[4], p[5], 0.75, 1.05, { i: i + 3 }); });
    decal('graffiti', 60 - 0.01, 1.9, 24, -1, 0, 0, 7, 2.6, { t: 'HOLD THE LINE', c: '#c8452c' }); decal('graffiti', -59.99, 1.9, -20, 1, 0, 0, 7, 2.6, { t: 'NO SAFE HARBOUR', c: '#2c86a8' });

    // ------------------------------------------------------------------ set dressing. Small things have no collider; anything chest high is honest cover.
    // yaw: a prop's front looks towards (sin yaw, cos yaw), so 0 = south, PI = north, PI/2 = east, -PI/2 = west
    const N_ = PI, E_ = PI / 2, W_ = -PI / 2, GF = 0.1, MS = F.MOVE | F.SHOT;
    const wire = (ax, ay, az, bx, by, bz, s, k) => L.wires.push({ a: [ax, ay, az], b: [bx, by, bz], s, k: k || 0 });
    const art = (a, x, y, z, nx, ny, nz, w, h, rot, c) => decal('art', x, y, z, nx, ny, nz, w, h, { a, rot, c });
    const chairs = (x, y, z, n, r, v) => { for (let i = 0; i < n; i++) { const a = R() * 0.7 + i * 2 * PI / n, f = R() < 0.14; prop('chair', x + Math.sin(a) * r, y, z + Math.cos(a) * r, a + PI + (R() - 0.5) * 0.6, { v: v || 0, fall: f ? 1 : undefined }); } };
    const deskSet = (x, y, z, yaw, v) => { obj('desk', x, y, z, yaw, { v }, 0.8, 0.76, 0.4); const c = 0.72 + R() * 0.25, o = (R() - 0.5) * 0.3; prop('officechair', x - Math.sin(yaw) * c + Math.cos(yaw) * o, y, z - Math.cos(yaw) * c - Math.sin(yaw) * o, yaw + (R() - 0.5) * 1.2, { fall: R() < 0.2 ? 1 : undefined }); };

    (function hotelInside() {
      const tb = (x, z) => { obj('table', x, GF, z, R() * 3, { v: 1 }, 0.42, 0.78, 0.42); chairs(x, GF, z, 3, 0.82, 1); };
      // lobby: reception opposite the street door, bar in the west, lounge in the east
      obj('reception', -30.2, GF, -19.9, N_, {}, 1.85, 1.12, 0.3); prop('keyrack', -30.2, 1.85, -18.53, N_); prop('officechair', -29.6, GF, -19.1, 0.4); prop('frame', -32.2, 1.9, -18.5, N_, { v: 1, w: 0.7, h: 0.5 }); prop('frame', -28.2, 1.9, -18.5, N_, { v: 3, w: 0.7, h: 0.5 }); prop('suitcase', -32.4, GF, -20.9, 0.5, {}); prop('suitcase', -32.0, GF, -21.4, 1.3, { v: 1 });
      obj('barcounter', -43, GF, -20.05, N_, { w: 4 }, 2.0, 1.1, 0.35); obj('barback', -43.4, GF, -18.72, N_, { w: 3.6 }, 1.8, 2.2, 0.2); for (const x of [-44.5, -43.6, -42.6, -41.7]) prop('stool', x, GF, -20.9 - R() * 0.15, 0);
      tb(-42.7, -24.4); tb(-38.9, -24.6); tb(-38.4, -21.6);
      for (const [x, z] of [[-36.4, -22.4], [-28.2, -22.6]]) box(x - 0.2, GF, z - 0.2, x + 0.2, 3.35, z + 0.2, 'inner', { tint: [0.95, 0.9, 0.78] });
      obj('sofa', -25.3, GF, -25.9, 0, { w: 2.2, tint: [0.42, 0.13, 0.1] }, 1.1, 0.85, 0.42, 'sand'); obj('sofa', -22.95, GF, -23.9, W_, { w: 2.0, tint: [0.42, 0.13, 0.1] }, 1.0, 0.85, 0.42, 'sand'); obj('coffee', -25.3, GF, -24.3, 0.05, {}, 0.55, 0.42, 0.3); decal('rug', -25.3, GF + 0.012, -24.3, 0, 1, 0, 2.6, 3.7, { i: 0, rot: PI / 2 }); decal('rug', -34.1, GF + 0.012, -23.6, 0, 1, 0, 2.4, 4.4, { i: 0, rot: 0 }); prop('floorlamp', -23.0, GF, -26.1, 0);
      obj('piano', -36.3, GF, -18.95, N_, {}, 0.75, 1.2, 0.32); prop('stool', -36.3, GF, -19.8, 0);
      for (const [x, z, s] of [[-45.2, -26.2, 1.5], [-36, -26.2, 1.3], [-32.3, -26.2, 1.3], [-22.8, -18.2, 1.4], [-22.8, -26.3, 1.2]]) prop('plant', x, GF, z, x, { s, k: s > 1.35 ? 'big' : 'leaf2' }); prop('umbrellastand', -35.6, GF, -26.4, 0);
      for (const x of [-40.4, -36, -32, -27.6]) prop('sconce', x, 2.05, -26.68, 0, {}); for (const x of [-45.0, -37.2, -34.6]) prop('sconce', x, 2.05, -18.52, N_, {}); prop('ceilfan', -42, 3.33, -22.8, 0.3); prop('ceilfan', -34.2, 3.33, -21.6, 0.9); prop('ceilfan', -25.6, 3.33, -22.5, 0.1);
      prop('frame', -45.68, 1.85, -25.2, E_, { v: 0, w: 1.0, h: 0.72 }); prop('frame', -45.68, 1.85, -20.6, E_, { v: 2, w: 0.8, h: 0.58 }); prop('frame', -36.2, 1.95, -18.52, N_, { v: 4, w: 1.2, h: 0.85 }); prop('radiator', -38.1, GF, -26.62, 0); prop('radiator', -29.9, GF, -26.62, 0);
      // back rooms: kitchen and store
      obj('kitchen', -36.3, GF, -17.98, 0, { w: 2.6 }, 1.3, 0.92, 0.32, 'metal'); obj('fridge', -45.2, GF, -17.9, E_, {}, 0.4, 1.85, 0.36, 'metal'); obj('table', -39.4, GF, -15.2, 0, { v: 2 }, 0.8, 0.9, 0.42); prop('sacks', -44.7, GF, -12.2, 0.2, { n: 6 }); solid(-44.7, 0.4, -12.2, 0.7, 0.32, 0.34, 0.2, 'sand'); prop('boxes', -36.2, GF, -11.9, N_, { n: 6 }); solid(-36.2, 0.45, -11.9, 0.5, 0.38, 0.3, 0, 'wood');
      prop('shelf', -34.33, GF, -16.4, W_, { w: 2 }); solid(-34.33, 1.1, -16.4, 0.22, 1.0, 1.0, 0, 'wood'); prop('bottles', -44.1, 1.0, -17.95, 0, { n: 3 }); prop('extinguisher', -40.3, GF, -11.33, N_);
      // stair hall
      prop('vending', -33.2, GF, -11.72, N_, {}); solid(-33.2, 1.05, -11.72, 0.47, 0.95, 0.38, 0, 'metal'); sandbags(-29.2, -12.25, 0, 2.4, 3, GF); prop('ammo', -31.5, GF, -12.0, 0.2, { n: 2 }); prop('casings', -29.2, GF, -13, 0); prop('corkboard', -22.34, 1.7, -15.2, W_); prop('chair', -23.0, GF, -13.2, W_, { v: 1 }); prop('chair', -23.0, GF, -13.9, W_, { v: 1 }); prop('plant', -22.8, GF, -12.0, 0, { s: 1.4, k: 'big' }); prop('mattress', -28.8, GF, -15.8, 0.05); prop('frame', -30.2, 1.8, -16.6, 0, { v: 2 });

      // upstairs
      const bed = (x, z, yaw, v) => { prop('bed', x, H, z, yaw, { v }); solid(x, H + 0.3, z, 1.05, 0.3, 0.55, yaw, 'plaster'); };
      bed(-44.4, -25.8, 0, 0); bed(-44.4, -21.9, 0, 1); prop('nightstand', -45.42, H, -24.8, E_, { on: 1 }); prop('nightstand', -45.42, H, -22.9, E_, {}); obj('wardrobe', -40.6, H, -20.85, N_, { v: 1 }, 0.66, 2.1, 0.32); decal('rug', -42.2, H + 0.012, -23.9, 0, 1, 0, 1.7, 2.5, { i: 1, rot: 0.06 }); obj('desk', -37.0, H, -21.6, W_, { v: 1 }, 0.8, 0.76, 0.4); prop('chair', -37.8, H, -21.5, E_, { v: 1 }); prop('frame', -45.68, H + 1.6, -23.9, E_, { v: 1, w: 1, h: 0.7 }); prop('sconce', -45.68, H + 1.7, -22.2, E_, {}); prop('ceilfan', -41, 6.93, -23.8, 0.4); prop('radiator', -36.9, H, -26.62, 0);
      bed(-44.4, -12.2, 0, 2); prop('nightstand', -45.42, H, -13.2, E_, {}); obj('wardrobe', -45.35, H, -17.3, E_, {}, 0.32, 2.1, 0.66); solid(-45.35, H + 1.05, -17.3, 0.32, 1.05, 0.66, 0, 'wood'); obj('sofa', -42.2, H, -19.75, 0, { w: 2.0, tint: [0.16, 0.28, 0.3] }, 1.0, 0.85, 0.42, 'sand'); prop('coffee', -42.1, H, -18.3, 0.1); decal('rug', -41.8, H + 0.012, -17.3, 0, 1, 0, 2.2, 3.2, { i: 2, rot: 1.57 }); prop('washstand', -36.35, H, -17.4, W_); prop('floorlamp', -40.6, H, -20.0, 0); prop('frame', -45.68, H + 1.6, -15.4, E_, { v: 3, w: 1.1, h: 0.75 }); prop('table', -39.4, H, -12.4, 0, {}); chairs(-39.4, H, -12.4, 2, 0.75, 1); prop('plant', -36.4, H, -11.8, 0, { s: 1.3, k: 'leaf2' });
      // upper hall, held by somebody until recently
      bed(-23.6, -20, PI / 2, 1); sandbags(-29.6, -25.9, 0, 2.2, 3, H); prop('casings', -29.6, H, -25.0, 0); prop('ammo', -31.6, H, -26.2, 0.1, { n: 2 }); prop('mattress', -34.4, H, -25.8, 0.1); prop('radioset', -25.4, H + 0.78, -26.0, 0); obj('table', -25.4, H, -26.0, 0, {}, 0.42, 0.76, 0.42); obj('sofa', -31.7, H, -22.9, N_, { w: 2.1, tint: [0.5, 0.4, 0.24] }, 1.05, 0.85, 0.42, 'sand'); prop('coffee', -31.7, H, -24.2, 0); decal('rug', -31.7, H + 0.012, -23.7, 0, 1, 0, 2.2, 3.4, { i: 1, rot: 1.57 }); obj('bookcase', -35.7, H, -19.4, E_, { w: 1.6, h: 2 }, 0.8, 2.0, 0.17); obj('bookcase', -35.7, H, -17.7, E_, { w: 1.4, h: 2 }, 0.7, 2.0, 0.17);
      crate(-25, H, -14.4, 1.05, 0.05); obj('desk', -33.8, H, -13.6, 0.1, { v: 1 }, 0.8, 0.76, 0.4); prop('chair', -33.6, H, -14.5, 0.2, { v: 1 }); prop('boxes', -24.0, H, -12.0, N_, { n: 5 }); prop('frame', -22.34, H + 1.6, -18.3, W_, { v: 4, w: 1, h: 0.7 }); prop('sconce', -35.88, H + 1.7, -21.6, E_, {}); prop('ceilfan', -26, 6.93, -21.8, 0.6); prop('plant', -22.9, H, -26.2, 0, { s: 1.4, k: 'big' });
      // floors: things people left behind, cover in the middle of the big rooms
      const lit = (x, z, y, r, n) => { prop('debris', x, y, z, R() * 6, { n, r }); };
      crate(-43.2, GF, -13.5, 0.95, 0.15); prop('boxes', -42.4, GF, -14.3, 0.4, { n: 3 }); prop('chair', -37.6, GF, -14.4, 0.8, { v: 1, fall: 1 }); prop('duct', -45.2, 2.95, -14.2, 0, { len: 10.6, s: 0.4, hang: 0.1 }); lit(-41.6, -16.6, GF, 0.9, 8); prop('bottles', -39.5, GF + 0.79, -15.2, 0.3, { n: 3 }); prop('tyres', -35.0, GF, -17.6, 0, { n: 2 });
      prop('chair', -33.6, GF, -24.9, 2.2, { fall: 1 }); lit(-30.2, -25.6, GF, 0.8, 9); lit(-40.6, -20.4, GF, 0.7, 6); art('glassA', -30.0, GF + 0.012, -26.0, 0, 1, 0, 1.6, 1.1, 0.4); art('glassA', -38.0, GF + 0.012, -26.0, 0, 1, 0, 1.5, 1.0, 2);
      obj('table', -39.6, H, -25.3, 0.2, {}, 0.42, 0.76, 0.42); chairs(-39.6, H, -25.3, 2, 0.95); prop('bottles', -39.6, H + 0.77, -25.3, 0, { n: 3 }); prop('suitcase', -42.6, H, -25.9, 0.3, {}); prop('suitcase', -41.2, H, -22.0, 1.9, { v: 1 }); lit(-38.3, -23.0, H, 0.8, 7); art('glassA', -38.4, H + 0.012, -26.1, 0, 1, 0, 1.5, 1.0, 1);
      lit(-38.4, -15.6, H, 0.9, 8); prop('chair', -40.9, H, -14.2, 0.5, { v: 1, fall: 1 }); prop('suitcase', -43.0, H, -14.6, 0.9, {}); decal('rug', -42.6, H + 0.012, -13.4, 0, 1, 0, 1.6, 2.4, { i: 0, rot: 0.1 });
      crate(-28.4, H, -22.0, 1.0, 0.25); crate(-27.5, H, -21.4, 0.75, 0.7); prop('boxes', -29.4, H, -21.5, 0.6, { n: 3 }); sandbags(-29.6, -14.3, 0.1, 2.0, 3, H); lit(-26.2, -24.2, H, 1.0, 10); lit(-31.2, -20.4, H, 0.8, 7); lit(-26.0, -16.6, H, 0.7, 7); decal('rug', -25.2, H + 0.012, -20.0, 0, 1, 0, 2.0, 3.0, { i: 0, rot: 0.05 }); art('glassA', -27.5, H + 0.012, -12.0, 0, 1, 0, 1.7, 1.1, 1); art('glassA', -29.6, H + 0.012, -25.2, 0, 1, 0, 1.4, 1.0, 3);
      // balcony, facade plants and roof
      prop('potted', -40.8, H, -9.8, 0, { s: 1.0, k: 'flower' }); prop('potted', -31.7, H, -9.8, 0, { s: 1.0, k: 'leaf2' }); prop('table', -33.2, H, -10.1, 0, {}); prop('chair', -33.9, H, -10.2, E_, { v: 1 }); prop('ivy', -41.0, 0, -9.34, 0, { w: 1.5, h: 3.9, f: 0.55 }); prop('ivy', -31.6, 0, -9.34, 0, { w: 1.3, h: 3.6, f: 0.5 }); prop('ivy', -45.4, 0, -10.98, 0, { w: 1.6, h: 5.6 }); prop('ivy', -21.97, 0, -11.9, E_, { w: 1.6, h: 6.2, f: 0.3 }); prop('ivy', -46.03, 0, -26, W_, { w: 1.6, h: 5.0 });
      prop('hangcloth', -36.2, H + 0.86, -9.33, 0, { w: 3.2, h: 1.3, txt: 'STILL HERE', c: [0.86, 0.84, 0.78], fg: '#7a1f16' });
      for (const [x, z] of [[-44.5, -13], [-30, -24.6], [-37.5, -23]]) prop('chimney', x, 7.2, z, x, {}); prop('dish', -24, 7.2, -13, 0.4); prop('duct', -39, 7.55, -19, 0, { len: 4.8, s: 0.5 }); prop('ladder', -35, 7.2, -15.2, 0.3, { h: 2.4, a: 0.3 }); prop('floodlight', -23.4, 7.2, -26, N_); sandbags(-41, -12.2, 0, 2.6, 3, 7.2);
      prop('pipe', -21.93, 0.1, -18.4, 0, { pts: [[0, 0, 0], [0, 7.4, 0], [-0.3, 7.6, 0]] }); prop('pipe', -46.07, 0.1, -18, 0, { pts: [[0, 0, 0], [0, 7.4, 0], [0.3, 7.6, 0]] }); prop('jbox', -27.1, 1.6, -10.99, 0); prop('jbox', -45.4, 1.7, -27.01, N_); prop('acwall', -43.4, 5.2, -10.98, 0); prop('acwall', -21.98, 5.2, -21, E_); prop('acwall', -27.6, 4.9, -27.02, N_); prop('acwall', -46.02, 5.0, -18.4, W_);
      // street terrace
      for (const [x, z] of [[-43.6, -28.2], [-39.6, -28.3], [-25.6, -28.2]]) { obj('table', x, 0.13, z, 0, {}, 0.4, 0.76, 0.4, 'wood', MS); chairs(x, 0.13, z, 2, 0.75); prop('parasol', x + 0.55, 0.13, z + 0.2, x, { tint: [0.6, 0.16, 0.1] }); } prop('potted', -35.4, 0.13, -27.5, 0, { s: 1.3, k: 'leaf2' }); prop('potted', -32.8, 0.13, -27.5, 0, { s: 1.3, k: 'leaf2' }); prop('sandwich', -31.6, 0.13, -28.6, N_ + 0.3);
    })();

    (function officeInside() {
      // workshop
      car(25, -17.6, E_, [0.12, 0.16, 0.2], 'van', { id: 0 }); obj('toolchest', 20.75, GF, -12.6, E_, {}, 0.36, 0.95, 0.24, 'metal'); obj('workbench', 23.1, GF, -26.3, 0, { w: 2.2 }, 1.1, 0.92, 0.36); prop('shelf', 31.8, GF, -26.4, 0, { w: 3 }); solid(31.8, 1.1, -26.4, 1.5, 1.0, 0.22, 0, 'metal'); crate(33.4, GF, -20.4, 1.1, 0.2); crate(33.3, GF, -21.8, 1.0, -0.1); barrel(29.2, -25.8, [0.1, 0.25, 0.45], GF); barrel(28.6, -21, [0.14, 0.2, 0.16], GF); red(29.3, -20.6, GF);
      obj('tyres', 20.95, GF, -25.6, 0, { n: 4, lean: 1 }, 0.36, 0.85, 0.36, 'sand'); prop('tyres', 21, GF, -24.6, 0, { n: 2 }); obj('compressor', 33.9, GF, -12.3, W_, {}, 0.6, 0.95, 0.3, 'metal'); obj('gasbottles', 34.25, GF, -25.7, W_, { n: 3 }, 0.4, 1.4, 0.14, 'metal'); prop('jerry', 28.6, GF, -26.3, 0.3); prop('jerry', 28.2, GF, -26.4, -0.2); prop('elecpanel', 20.33, 1.0, -22.6, E_, {}); prop('extinguisher', 34.48, GF, -20.6, W_); prop('hoist', 25, 3.2, -26.4, 0, { len: 14.6, at: 7.4, drop: 0.5 }); art('scorch', 25, GF + 0.012, -15.2, 0, 1, 0, 2.6, 2.6, 1); art('scorch', 30.6, GF + 0.012, -17, 0, 1, 0, 2.2, 2.4, 2);
      decal('poster', 34.5, 1.7, -14, -1, 0, 0, 0.6, 0.85, { i: 7 }); prop('ladder', 34.3, GF, -15.4, 0, { h: 3, a: 0.16 }); prop('handtruck', 31.0, GF, -25.7, 0.6); prop('duct', 21, 2.95, -24.6, 0, { len: 13, s: 0.42, hang: 0.1 });
      // customs desk
      obj('barcounter', 37.4, GF, -19.9, N_, { w: 2.6, off: 1 }, 1.3, 1.1, 0.35); deskSet(39, GF, -25.2, PI, 0); deskSet(43.4, GF, -18.0, W_, 1); obj('cabinet', 45.3, GF, -25.2, W_, { n: 3 }, 0.74, 1.35, 0.3, 'metal'); prop('frame', 34.72, 1.85, -21, E_, { map: 'map', w: 1.5, h: 1.0 }); prop('corkboard', 39.6, 1.7, -14.17, N_); for (let i = 0; i < 4; i++) prop('chair', 36.9 + i * 0.62, GF, -14.55, N_, { v: 1 }); prop('plant', 45.2, GF, -14.7, 0, { s: 1.4, k: 'big' }); prop('plant', 35.1, GF, -26.2, 0, { s: 1.3, k: 'leaf2' }); obj('vending', 45.25, GF, -16.2, W_, { v: 1 }, 0.47, 1.9, 0.38, 'metal'); prop('radiator', 41, GF, -26.62, 0); prop('extinguisher', 35.0, GF, -11.33, N_);
      crate(36.6, GF, -12.6, 1.0, 0.3);
      // open plan office upstairs: desk clusters for cover
      [[24, -23.4, PI], [24, -22.6, 0], [30, -23.4, PI], [30, -22.6, 0], [24.6, -16.4, 0.05], [30.4, -16.2, -0.1], [40, -23.6, PI], [40, -22.8, 0]].forEach((d, i) => deskSet(d[0], H, d[1], d[2], i % 3));
      box(26.6, H, -19.8, 28.4, H + 1.25, -19.72, 'inner', { tint: [0.34, 0.46, 0.52] }); box(31, H, -20, 33.4, H + 1.25, -19.92, 'inner', { tint: [0.34, 0.46, 0.52] }); for (const [a, b, z] of [[26.6, 28.4, -19.76], [31, 33.4, -19.96]]) { deco(a - 0.03, H + 1.25, z - 0.06, b + 0.03, H + 1.29, z + 0.06, 'metal', [1.4, 1.4, 1.4]); deco(a - 0.03, H, z - 0.06, a, H + 1.25, z + 0.06, 'metal', [1.4, 1.4, 1.4]); deco(b, H, z - 0.06, b + 0.03, H + 1.25, z + 0.06, 'metal', [1.4, 1.4, 1.4]); } obj('cabinet', 20.65, H, -19.3, E_, { n: 4 }, 0.98, 1.35, 0.3, 'metal'); obj('copier', 45.2, H, -18.0, W_, {}, 0.4, 1.05, 0.34, 'metal'); prop('watercooler', 45.35, H, -19.2, W_); prop('whiteboard', 32.6, H + 1.55, -11.33, N_); prop('plant', 20.8, H, -26.2, 0, { s: 1.5, k: 'big' }); prop('plant', 35.0, H, -26.2, 0, { s: 1.3, k: 'leaf2' }); prop('corkboard', 45.66, H + 1.6, -25.2, W_);
      for (const z of [-12.0, -12.75, -13.5]) obj('serverrack', 35.98, H, z, E_, {}, 0.32, 2.0, 0.42, 'metal'); obj('maptable', 40.2, H, -18.0, 0.04, {}, 1.0, 0.9, 0.6); prop('radioset', 42.9, H + 0.77, -16.0, -0.2); obj('desk', 43.1, H, -16.0, PI - 0.1, { v: 2 }, 0.8, 0.76, 0.4); prop('frame', 35.52, H + 1.65, -20.2, E_, { map: 'map', w: 1.6, h: 1.1 }); sandbags(38.0, -26.1, 0, 2.4, 3, H); prop('casings', 38, H, -25.2, 0); prop('ammo', 43.6, H, -26.2, 0, { n: 2 }); prop('boxes', 44.6, H, -12.2, N_, { n: 6 }); prop('extinguisher', 35.26, H, -20.4, W_);
      { const lit = (x, z, y, r, n) => prop('debris', x, y, z, R() * 6, { n, r }), scr = (x, z, w) => { box(x - 0.04, H, z - w / 2, x + 0.04, H + 1.25, z + w / 2, 'inner', { tint: [0.34, 0.46, 0.52] }); deco(x - 0.06, H + 1.25, z - w / 2 - 0.03, x + 0.06, H + 1.29, z + w / 2 + 0.03, 'metal', [1.4, 1.4, 1.4]); for (const s of [-1, 1]) deco(x - 0.06, H, z + s * w / 2 + (s < 0 ? -0.03 : 0), x + 0.06, H + 1.25, z + s * w / 2 + (s < 0 ? 0 : 0.03), 'metal', [1.4, 1.4, 1.4]); };
      scr(27, -23, 2.6, 1); scr(27.6, -16.3, 2.4, 1); scr(32.2, -23, 2.2, 1); obj('sofa', 23.0, H, -12.1, N_, { w: 2.1, tint: [0.16, 0.22, 0.28] }, 1.05, 0.85, 0.42, 'sand'); prop('coffee', 23.0, H, -13.4, 0); prop('officechair', 28.6, H, -21.0, 1.2, { fall: 1 }); prop('boxes', 33.6, H, -14.0, 0.5, { n: 4 }); lit(29.2, -18.2, H, 1.0, 9); lit(22.4, -20.6, H, 0.8, 7); lit(32.8, -25.2, H, 0.8, 7);
      crate(41.6, H, -13.2, 1.0, 0.2); crate(42.6, H, -13.0, 0.75, -0.3); sandbags(38.4, -21.0, 0.1, 2.0, 3, H); prop('cablereel', 37.4, H, -14.8, 0.4, {}); lit(41.4, -20.8, H, 0.9, 8); lit(37.4, -16.4, H, 0.8, 7); prop('officechair', 39.2, H, -16.6, 2, {});
      crate(39.9, GF, -21.9, 0.95, 0.1); prop('boxes', 41.0, GF, -22.1, 0.3, { n: 4 }); lit(41.4, -16.8, GF, 0.9, 8); lit(37.6, -23.4, GF, 0.8, 7); lit(23.4, -22.4, GF, 0.8, 6); }
      // outside and roof
      prop('pipe', 19.93, 0, -11.6, 0, { pts: [[0, 0, 0], [0, 7.6, 0], [0.3, 7.8, 0]] }); prop('pipe', 46.07, 0, -26.4, 0, { pts: [[0, 0, 0], [0, 7.6, 0], [-0.3, 7.8, 0]] }); prop('acwall', 34.9, 5.4, -10.98, 0); prop('acwall', 40.4, 5.6, -10.98, 0); prop('acwall', 19.98, 5.4, -19.6, W_); prop('acwall', 25.4, 5.2, -27.02, N_); prop('jbox', 34.3, 1.6, -10.98, 0); prop('elecpanel', 44.4, 0.7, -10.98, 0, { w: 0.9, h: 1.2 }); prop('ladder', 44.9, 0, -9.95, 0, { h: 3.4, a: 0.2 }); prop('duct', 24, 7.6, -20, 0, { len: 8.4, s: 0.6 }); prop('chimney', 34, 7.2, -25.6, 0, {}); prop('flagpole', 33.4, 7.2, -11.6, 0.4, { h: 5.4 }); prop('mast', 23, 7.2, -14, 0.3); prop('trash', 35.6, 0, -10.2, 0, { n: 4 }); prop('ivy', 46.03, 0, -14.6, E_, { w: 1.4, h: 4.4 });
      for (const x of [22.3, 27.7, 32.3]) prop('pendwall', x + 0.6, 3.15, -10.99, 0);
    })();

    (function streetDressing() {
      const z0 = -40.55, y = 0.13;
      mound(27.6, -38.9, 2.1, 0.95, { sz: 0.75, m: 'concrete' }); mound(21.6, -39.2, 1.3, 0.5, { m: 'brick' }); prop('slab', 29.6, 0.5, -39.9, 0.4, { w: 2.2, h: 1.6, a: -0.8 }); prop('slab', 24.8, 0.3, -40.1, -0.5, { w: 1.6, h: 1.3, a: -0.6 }); prop('debris', 25, 0, -35.8, 0, { r: 1.4, n: 14 }); prop('debris', 30.4, 0, -36, 0, { r: 1.1, n: 10 });
      mound(-15.2, -12.6, 1.25, 0.5, { m: 'stone' }); mound(-48.6, -28.9, 1.2, 0.5, { m: 'brick' });
      prop('trash', -44.6, y, -40.1, 0, { n: 5 }); prop('trash', 10.4, y, -40.0, 0.2, { n: 4 }); prop('trash', -21.6, y, -40.1, 0, { n: 3 }); for (const [x, c] of [[-49, [0.1, 0.22, 0.14]], [-48.3, [0.1, 0.14, 0.2]], [2.6, [0.1, 0.22, 0.14]], [44.6, [0.1, 0.14, 0.2]], [45.3, [0.2, 0.13, 0.08]]]) obj('bin', x, y, z0 + 0.42, (R() - 0.5) * 0.3, { tint: c }, 0.3, 1.05, 0.3, 'metal', MS); for (const [x, z] of [[-33, -37.6], [-7, -37.7], [15, -37.6], [38, -37.6], [-20.4, -28.9], [25.4, -28.4]]) prop('bin', x, y, z, x, { v: 1 });
      prop('bicycle', -5.4, y, z0 + 0.25, 0.04, { tint: [0.1, 0.3, 0.32], basket: 1, lean: -0.14 }); prop('bicycle', 31.4, y, -27.45, 0.05, { tint: [0.4, 0.1, 0.07], lean: 0.14 }); prop('bicycle', -19.2, y, -39.6, 0.4, { tint: [0.12, 0.14, 0.18], lean: 1.45 });
      obj('postbox', -26.8, y, -37.8, 0, {}, 0.24, 1.4, 0.24, 'metal', MS); obj('newsbox', -27.6, y, -37.8, 0, {}, 0.23, 1.05, 0.2, 'metal', MS); obj('phonebox', 5.4, y, -38.2, 0, {}, 0.48, 2.4, 0.48, 'glass', MS); prop('trafficsign', -14.6, y, -37.6, E_, { k: 'stop' }); prop('trafficsign', 14.8, y, -29.6, W_, { k: 'no' }); prop('trafficsign', 34.6, y, -37.5, E_, { k: 'arrow' }); prop('trafficsign', -47.6, y, -29.5, W_, { k: 'arrow' }); prop('signpost', -21.4, y, -28.3, 0.4, {}); prop('signpost', 19, 0, -10.2, 2.2, { t: ['CUSTOMS', 'BERTH 7', 'OLD TOWN'], a: [0.2, 1.7, 3.3] });
      prop('barrierarm', -13.2, 0, -36.3, -E_, {}); solid(-13.2, 0.5, -36.3, 0.2, 0.5, 0.2, 0, 'metal'); for (const [x, z] of [[-13.4, -31], [-10.6, -30.8], [11, -31], [-49.2, -33], [50, -31.8], [-15.2, -33.4], [14.4, -34]]) prop('cone', x, 0, z, x); obj('hesco', -57.2, 0, -36.0, E_, { n: 1 }, 0.53, 1.35, 0.52, 'sand'); obj('hesco', 57.4, 0, -36.0, E_, { n: 1 }, 0.53, 1.35, 0.52, 'sand'); prop('warnlight', -12, 0.9, -34.6, 0); prop('warnlight', 12.5, 0.9, -35, 0); prop('floodlight', -49.6, 0, -30.8, 1.2); prop('floodlight', 50.6, 0, -30.4, -1.2);
      red(-16.2, -30.6); red(-55.6, -30.8); red(54.4, -36.2); prop('ammo', -34.8, 0, -36.1, 1.5, { n: 3 }); prop('casings', -32.7, 0, -35.3, 0); prop('casings', 34, 0, -31, 0); prop('sacks', 47.8, y, z0 + 0.5, 0, { n: 5 }); prop('fishcrates', 33.6, y, -39.9, 0.1, { n: 6 }); prop('boxes', 7, y, -40.1, 0, { n: 6 }); prop('boxes', -52.6, y, -40.0, 0, { n: 5 }); prop('sandwich', 3.9, y, -38.6, 0.3); prop('sandwich', 40.6, y, -38.4, -0.4);
      for (const [x, s] of [[-58.4, 1], [-23.4, 0.95], [16.4, 1], [58.4, 1.05]]) { prop('palm', x, y, -39.2, x * 3, { v: Math.abs(Math.round(x)) % 3, sc: s }); solid(x, 1.6, -39.2, 0.17, 1.6, 0.17, 0, 'wood', MS); }
      prop('hangcloth', -46.05, 4.6, -20.0, W_, { w: 3.6, h: 2.0, txt: 'FREE PORT', c: [0.14, 0.3, 0.36] });
      // overhead
      wire(-34, 7.6, -27, -30, 7.4, -40.6, 0.9); wire(-25, 7.6, -27, -22, 8, -40.6, 1.0); wire(24, 7.6, -27, 27, 8, -40.6, 0.9); wire(39, 7.6, -27, 36, 7.2, -40.6, 0.8); wire(-41, 7.4, -27, -44, 6.8, -40.6, 1.1, 1); wire(-3, 6.4, -40.6, -8, 5.2, -24.6, 0.8); wire(-52, 5.3, -37.2, -31, 5.3, -37.2, 0.7); wire(-31, 5.3, -37.2, -9, 5.3, -37.2, 0.7); wire(-9, 5.3, -37.2, 13, 5.3, -37.2, 0.7); wire(13, 5.3, -37.2, 36, 5.3, -37.2, 0.7); wire(36, 5.3, -37.2, 55, 5.3, -37.2, 0.7); wire(29, 7.6, -27, 9, 7.0, -40.6, 1.4, 1); wire(-22, 6.9, -26.4, -16, 7.2, -40.6, 1.2, 1);
    })();

    (function plazaDressing() {
      wire(-22, 6.4, -24, 20, 6.4, -24.6, 1.4, 1); wire(-22, 6.2, -14, 20, 6.2, -14.4, 1.5, 1); wire(-22, 5.6, -19, -1, 6.0, -19.2, 0.9, 2); wire(-1, 6.0, -19.2, 20, 5.6, -20.6, 0.9, 2); wire(-15, 5.2, -11.7, -1, 6.0, -19.2, 0.8, 2); wire(13.4, 5.2, -11.7, -1, 6.0, -19.2, 0.8, 2);
      for (const [x, z] of [[-19.9, -24.8], [-19.6, -16.4]]) { obj('table', x, 0.02, z, 0, {}, 0.4, 0.76, 0.4, 'wood', MS); chairs(x, 0.02, z, 3, 0.8); prop('parasol', x + 0.1, 0.02, z - 0.5, x, { tint: [0.1, 0.32, 0.34] }); }
      obj('kiosk', 18.35, 0.02, -23.2, W_, {}, 1.1, 2.4, 0.85); for (const [x, z, y] of [[-10.4, -23.9, 0.3], [-14.6, -13.7, 1.2], [8.6, -24.6, 0.2], [13.2, -14.4, 0.8]]) prop('sacks', x, 0.02, z, y, { n: 3 + (Math.abs(x) | 0) % 3 }); prop('boxes', -14.6, 0.02, -23.6, 0.2, { n: 5 }); prop('boxes', 12.8, 0.02, -22, -0.4, { n: 4 }); prop('fishcrates', 9.2, 0.02, -14.3, 0.3, { n: 5 }); prop('handtruck', -9.8, 0.02, -14.8, 0.8); prop('handcart', 3.2, 0.02, -15.6, 0.5, {}); solid(3.2, 0.5, -15.6, 0.85, 0.42, 0.45, 0.5, 'wood');
      prop('bench', -8.8, 0.02, -19, W_ + PI); prop('bench', 7.0, 0.02, -19.6, W_); solid(-8.8, 0.45, -19, 0.28, 0.45, 0.85, 0, 'wood', MS); solid(7.0, 0.45, -19.6, 0.28, 0.45, 0.85, 0, 'wood', MS); red(-17.2, -11.9); red(18.8, -12.4); prop('casings', -15.6, 0.02, -19.4, 0); prop('ammo', 16.6, 0.02, -17.2, 1.5, { n: 3 }); prop('debris', 0.8, 0.02, -22.4, 0, { r: 0.9, n: 8 }); prop('trash', 19.2, 0.02, -15.6, 0, { n: 4 }); prop('bicycle', 19.5, 0.02, -17.6, E_, { tint: [0.45, 0.32, 0.08], lean: 0.14 }); prop('potted', -21.4, 0.02, -22.1, 0, { s: 1.4, k: 'leaf2' }); prop('potted', -21.4, 0.02, -18.9, 0, { s: 1.4, k: 'leaf2' });
      for (const [x, z, s] of [[-20.8, -12.2, 0.9], [-20.7, -26.4, 0.95]]) { prop('palm', x, 0, z, x, { v: 1, sc: s }); solid(x, 1.6, z, 0.17, 1.6, 0.17, 0, 'wood', MS); }
      prop('hangcloth', -21.97, 6.9, -16.8, E_, { w: 2.2, h: 3.0, c: [0.42, 0.09, 0.07], txt: 'MERIDIAN' });
      // service road along the warehouse
      prop('pipe', 0, 0, -6.12, 0, { r: 0.07, pts: [[-21.4, 3.9, 0], [8.4, 3.9, 0], [8.4, 3.2, 0], [21.4, 3.2, 0]] }); prop('pipe', 0, 0, -6.1, 0, { r: 0.045, pts: [[-21.4, 3.7, 0], [21.4, 3.7, 0]], c: [1.2, 0.5, 0.2] }); prop('elecpanel', -3, 0.7, -6.02, N_, { w: 1.1, h: 1.3 }); prop('jbox', 4.6, 1.5, -6.02, N_); prop('acwall', -4.6, 5.0, -6.0, N_); prop('acwall', 11.6, 5.1, -6.0, N_); prop('trash', 2.4, 0, -6.7, 0, { n: 5 }); prop('ladder', 18.8, 0, -7.1, N_, { h: 3.6, a: 0.25 }); obj('palletload', -7.6, 0, -7.0, 0.05, { v: 1 }, 0.6, 1.1, 0.5); prop('gasbottles', 5.4, 0, -6.25, N_, { n: 4 }); prop('pendwall', -13.1, 3.0, -6.02, N_); prop('pendwall', 10.1, 3.0, -6.02, N_); prop('tyres', -17.8, 0, -6.6, 0, { n: 3, lean: 1 }); mound(27.6, -8.0, 1.2, 0.5, { m: 'brick' }); prop('slab', 28.2, 0.2, -8.6, 1.2, { w: 1.4, h: 1.1, a: -0.9 }); prop('bin', -11.4, 0, -6.45, N_, { tint: [0.1, 0.22, 0.14] }); prop('spool', 12.8, 0, -7.0, 0.1, { v: 1 }); solid(12.8, 0.6, -7.0, 0.62, 0.6, 0.45, 0.1, 'wood');
      wire(-30, 7.4, -11, -21, 8.2, -5.8, 0.6); wire(28, 7.4, -11, 21, 8.2, -5.8, 0.5); wire(-8, 8.2, -5.9, -15, 5.3, -11.6, 0.4); wire(16, 8.2, -5.9, 13.4, 5.3, -11.6, 0.4);
    })();

    (function warehouseDressing() {
      const f = 0.06, my = 3.4; obj('conveyor', 2.4, f, 10.5, 0, { len: 5 }, 2.5, 0.82, 0.42, 'metal'); obj('machine', 20.95, f, 7.4, W_, {}, 1.1, 1.0, 0.45, 'metal'); obj('palletload', -18.4, f, -1.0, 0.1, { v: 0 }, 0.6, 1.0, 0.5, 'sand'); obj('palletload', -6.4, f, -4.8, 0, { v: 2 }, 0.6, 1.2, 0.5); obj('palletload', 5.6, f, -4.7, 0.1, { v: 1 }, 0.6, 1.1, 0.5); obj('palletload', 19.4, f, 10.6, 0.2, { v: 3 }, 0.6, 1.05, 0.5, 'metal'); obj('palletload', -19.6, f, 10.6, -0.1, { v: 2 }, 0.6, 1.2, 0.5);
      obj('workbench', 0, f, -5.25, 0, { w: 3 }, 1.5, 0.92, 0.36); prop('toolchest', 2.2, f, -5.35, 0); obj('locker', -9.6, f, -5.4, 0, { n: 5, open: 2 }, 0.95, 1.9, 0.25, 'metal'); prop('elecpanel', -4.6, 1.0, -5.7, 0, { w: 0.9, h: 1.2 }); prop('elecpanel', 12.6, 1.0, -5.7, 0, {}); prop('gasbottles', 14.2, f, -5.5, 0, { n: 4 }); prop('extinguisher', -11.6, f, -5.68, 0); prop('extinguisher', 11.6, f, -5.68, 0); prop('extinguisher', 6.9, f, 11.68, N_); prop('jbox', 7.6, 1.6, -5.7, 0); prop('trash', -21.0, f, -5.3, 0, { n: 3 }); prop('handtruck', -12.6, f, 6.9, 0.4); prop('drumrack', 21.2, f, -1.4, E_); solid(21.2, 0.5, -1.4, 0.3, 0.45, 0.95, 0, 'metal'); prop('ladder', -21.3, f, 6.2, E_, { h: 3.4, a: 0.2 }); prop('pallet', -10.4, f, 10.9, 0.3, { n: 2 }); prop('sacks', 9.6, f, -4.9, 0.2, { n: 5 }); prop('tarp', -4.6, f, -3.4, 0.1, { w: 1.5, h: 1.0, d: 1.1, c: [0.15, 0.3, 0.42] }); solid(-4.6, 0.55, -3.4, 0.8, 0.5, 0.6, 0.1, 'sand');
      prop('hoist', -9.6, 6.9, -2.2, 0, { len: 13.4, at: 8.6, drop: 2.6 }); prop('duct', -21, 6.6, 10.9, 0, { len: 42, s: 0.62, hang: 0.9 }); prop('pipe', 0, 0, -5.62, 0, { r: 0.06, pts: [[-21.6, 7.3, 0], [21.6, 7.3, 0]] }); prop('pipe', 0, 0, 11.62, 0, { r: 0.05, pts: [[-21.6, 4.5, 0], [21.6, 4.5, 0]], c: [1.4, 0.3, 0.15] }); prop('pipe', 21.62, 0, 11.4, 0, { r: 0.05, pts: [[0, 0, 0], [0, 7.6, 0]] }); for (const [x, z] of [[-18, 1], [0, 9.8], [18.4, 5], [0, -0.2]]) prop('pendlamp', x, 6.4, z, 0, { h: 1.1 });
      prop('hangcloth', -11, 7.4, 8.55, 0, { w: 3.6, h: 3.4, c: [0.12, 0.26, 0.34], txt: 'BAY 1' }); prop('hangcloth', 11, 7.4, 8.55, 0, { w: 3.6, h: 3.4, c: [0.12, 0.26, 0.34], txt: 'BAY 3' });
      // mezzanine
      prop('boxes', -14.6, my, -5.2, 0, { n: 6 }); obj('locker', 8.6, my, -5.45, 0, { n: 4 }, 0.76, 1.9, 0.24, 'metal'); obj('cabinet', -2.9, my, -0.6, E_, { n: 2 }, 0.49, 1.35, 0.3, 'metal'); prop('corkboard', 0.2, my + 1.6, -5.7, 0); prop('whiteboard', 2.0, my + 1.6, -5.7, 0); obj('sofa', 1.9, my, -0.1, N_, { w: 1.8, tint: [0.3, 0.24, 0.16] }, 0.9, 0.85, 0.42, 'sand'); prop('coffee', 1.8, my, -1.5, 0); prop('watercooler', 3.0, my, -5.4, 0); prop('radioset', -1.9, my + 0.77, -1.2, PI); sandbags(-8.2, -3.1, 0, 2.6, 3, my); prop('casings', -8.2, my, -4, 0); sandbags(13.6, -3.1, 0, 2.2, 3, my); prop('ammo', -10.4, my, -5.3, 0, { n: 2 }); prop('mattress', 5.2, my, -5.2, 0);
      for (const x of [-9.7, 9.7]) for (const k of [-1.9, 1.9]) decal('line', x + k, 0.075, 5, 0, 1, 0, 0.12, 12.6, { c: [0.8, 0.55, 0.06] }); decal('text', 0.6, 0.075, 2.6, 0, 1, 0, 3.0, 1.2, { t: 'KEEP CLEAR', c: '#d8a43a', cw: 300, ch: 100 }); art('hazard', -9.7, 0.076, 11.4, 0, 1, 0, 4.4, 0.4); art('hazard', 9.7, 0.076, 11.4, 0, 1, 0, 4.4, 0.4); art('tyre', 9, 0.076, 7.4, 0, 1, 0, 0.26, 4, 0.1); art('tyre', 10.4, 0.076, 7.4, 0, 1, 0, 0.26, 4, 0.1); art('scorch', 15.4, 0.077, 5.2, 0, 1, 0, 2.4, 2.4, 0);
      // outside walls and roof
      for (const x of [-21.4, 21.4]) prop('pipe', x, 0, 12.1, 0, { r: 0.07, pts: [[0, 0.1, 0], [0, 8.3, 0]] }); for (const [x, z] of [[-18, 5], [6, 3], [19, 0], [-7, -4], [8, 10]]) prop('vent', x, 8.58, z, x); prop('acunit', -10, 8.58, 9.6, 0); prop('ladder', 22.9, 0, 9, E_, { h: 4, a: 0.22 }); prop('elecpanel', -5.6, 0.7, 12.02, 0, { w: 1, h: 1.3 }); prop('elecpanel', 22.02, 0.7, -2.4, E_, {}); prop('jbox', 13.6, 1.5, 12.02, 0); prop('pendwall', -9.7, 4.15, 12.02, 0); prop('pendwall', 9.7, 4.15, 12.02, 0); prop('pendwall', -22.02, 4.15, 2.9, W_); prop('pendwall', 22.02, 4.15, 2.9, E_); prop('trash', 14.6, 0, 12.7, 0, { n: 4 }); prop('acwall', 4.6, 4.9, 12.02, 0); prop('ivy', -22.03, 0, 11, W_, { w: 2, h: 5 });
      decal('graffiti', 4.6, 1.7, 12.02, 0, 0, 1, 4.6, 1.75, { t: 'LOW TIDE CREW', c: '#d9a83a' }); decal('graffiti', -18.4, 1.7, -6.01, 0, 0, -1, 4.2, 1.6, { t: 'TIDE OUT', c: '#2c86a8' });
    })();

    (function westDressing() {
      // militia camp under the net beside the warehouse
      prop('camonet', -27.8, 0, 10.0, 0, { w: 7, d: 5, h: 2.7 }); obj('fieldtable', -28.9, 0, 8.1, 0.1, {}, 0.9, 0.78, 0.45); prop('stool', -28.6, 0, 7.2, 0); prop('ammo', -26.2, 0, 11.4, 0.2, { n: 4 }); prop('jerry', -30.4, 0, 9.2, 0.4); prop('jerry', -30.2, 0, 8.8, 0.1); obj('mast', -23.2, 0, 7.6, 0, {}, 0.32, 3, 0.32, 'metal'); prop('floodlight', -31.6, 0, 6.6, -2.2);
      prop('tent', -56.6, 0, -4.2, E_, {}); solid(-56.6, 0.8, -6.3, 2.6, 0.8, 0.06, 0, 'sand', MS); solid(-56.6, 0.8, -2.1, 2.6, 0.8, 0.06, 0, 'sand', MS); prop('mattress', -57.6, 0, -5.4, 0.05); prop('mattress', -57.6, 0, -3.0, -0.05); prop('ammo', -58.8, 0, -4.2, E_, { n: 3 });
      obj('hesco', -46.6, 0, 1.6, E_, { n: 2 }, 1.06, 1.35, 0.52, 'sand'); prop('barrierarm', -50.4, 0, -2.6, W_, {}); solid(-50.4, 0.5, -2.6, 0.2, 0.5, 0.2, 0, 'metal'); prop('cone', -46, 0, -6, 0); prop('cone', -44.8, 0, -5.2, 0); prop('cone', -47.2, 0, 7.6, 0);
      obj('palletload', -51.4, 0, 9.6, 0.1, { v: 0 }, 0.6, 1.0, 0.5, 'sand'); obj('palletload', -40, 0, -8.2, 0.2, { v: 2 }, 0.6, 1.2, 0.5); prop('pallet', -43.2, 0, -8.6, 0.3, { n: 2 }); prop('spool', -34.2, 0, 11.6, 0.6, { v: 0 }); solid(-34.2, 0.6, 11.6, 0.62, 0.6, 0.5, 0.6, 'wood'); prop('trash', -58.9, 0, 16.6, 0, { n: 4 }); prop('tyres', -58.7, 0, -17, 0, { n: 5, lean: 1 }); prop('boxes', -57.4, 0, -11.4, E_, { n: 6 }); prop('jerry', -52, 0, -16.2, 0); prop('toolchest', -47.6, 0, -14.6, W_);
      for (const [x, z, s] of [[-58.8, -26.2, 1], [-47.2, -10.2, 0.9], [-58.7, 0.2, 0.95]]) { prop('palm', x, 0, z, x, { v: Math.abs(Math.round(x)) % 3, sc: s }); solid(x, 1.6, z, 0.17, 1.6, 0.17, 0, 'wood', MS); } prop('bush', -58.6, 0, -23.6, 0, { s: 1.2 }); prop('bush', -47.0, 0, -25.4, 0, { s: 1.1, f: 1 }); prop('bush', -58.8, 0, 14.4, 0, { s: 1.1 });
      prop('flagpole', -50.9, 0, 3.0, 0.3, { h: 6.2 }); prop('ivy', -59.98, 0, -19, E_, { w: 5, h: 4.2 }); prop('ivy', -59.98, 0, 3.6, E_, { w: 3, h: 3.6, f: 0.3 }); prop('fence', -59.2, 0, 16.0, 0, { len: 2 }); prop('pipe', -59.86, 0, 0, 0, { r: 0.08, pts: [[0, 2.9, 26], [0, 2.9, -6], [0, 2.9, -28]] }); prop('elecpanel', -59.98, 0.8, -13.6, E_, { w: 1, h: 1.3 });
      wire(-52.9, 3.6, 0, -47.5, 5.3, 13.4, 0.5); wire(-47.5, 5.3, 13.4, -24, 5.3, -5.2, 1.3); wire(-58, 5.3, -12, -46, 6.4, -14, 0.5); wire(-23.2, 10, 7.6, -22, 8.2, 6, 0.1);
      decal('graffiti', -52.9, 1.0, 1.61, 0, 0, 1, 2.6, 0.95, { t: 'STILL HERE', c: '#3f7a4c' });
    })();

    (function eastDressing() {
      prop('handcart', 48.8, 0, 7.6, 0.2, {}); prop('railbuffer', 51.95, 0, -26.2, 0, {}); solid(51.95, 0.7, -26.2, 1.2, 0.7, 0.4, 0, 'metal'); prop('railbuffer', 51.95, 0, 36.0, PI, {}); solid(51.95, 0.7, 36.0, 1.2, 0.7, 0.4, 0, 'metal'); prop('trafficsign', 49.8, 0, 14.2, PI, { k: 'no' }); obj('palletload', 45.8, 0, 8.6, 0.2, { v: 0 }, 0.6, 1.0, 0.5, 'sand'); obj('palletload', 30.4, 0, -3.4, 0.05, { v: 3 }, 0.6, 1.05, 0.5, 'metal'); prop('pallet', 41.2, 0, -8.4, 0.2, { n: 3 }); prop('sacks', 24.4, 0, 5.2, 1.2, { n: 6 }); prop('sacks', 29.8, 0, 9.4, 0.4, { n: 5 }); prop('spool', 46.4, 0, -10.0, 0.4, { v: 1 }); solid(46.4, 0.6, -10, 0.62, 0.6, 0.45, 0.4, 'wood'); prop('jerry', 36.6, 0, 9.0, 0.3); prop('jerry', 36.9, 0, 9.5, 1.0);
      prop('pipe', 27.4, 0, 9.2, 0, { r: 0.1, pts: [[0, 0.7, 0], [0, 0.7, 1.1], [0, 0.62, 1.25], [0, 0.02, 1.3]], c: [1.5, 1.5, 1.45] }); prop('floodlight', 40.2, 0, -6, 1.6); obj('hesco', 44.2, 0, 0.6, E_, { n: 2 }, 1.06, 1.35, 0.52, 'sand'); prop('tarp', 57.6, 0, 0.6, 0, { w: 1.7, h: 1.2, d: 1.5, c: [0.2, 0.3, 0.2] }); solid(57.6, 0.6, 0.6, 0.9, 0.6, 0.8, 0, 'sand'); prop('trash', 58.8, 0, -13.8, 0, { n: 4 }); prop('tyres', 58.6, 0, 7.0, 0, { n: 4, lean: 1 }); prop('bin', 47.2, 0, -26, 0, { tint: [0.1, 0.14, 0.2] }); prop('bin', 47.9, 0, -26.1, 0.1, { tint: [0.1, 0.22, 0.14] });
      for (const [x, z, s] of [[58.8, -25.6, 0.95], [58.7, 9.8, 1]]) { prop('palm', x, 0, z, x, { v: 2, sc: s }); solid(x, 1.6, z, 0.17, 1.6, 0.17, 0, 'wood', MS); } prop('bush', 58.6, 0, -19, 0, { s: 1.2, f: 1 }); prop('bush', 47.0, 0, -12.2, 0, { s: 1.0 }); prop('ivy', 59.98, 0, -21, W_, { w: 5, h: 4 }); prop('ivy', 59.98, 0, 12, W_, { w: 3, h: 3.4 }); prop('pipe', 59.86, 0, 0, 0, { r: 0.08, pts: [[0, 2.9, 14], [0, 2.9, -28]] }); prop('elecpanel', 59.98, 0.8, -13, W_, { w: 1, h: 1.3 });
      wire(46.6, 5.3, 13.2, 24.4, 5.3, -5.2, 1.2); wire(58, 5.3, -12, 46, 6.6, -13.6, 0.5); decal('text', 33.6, 0.012, 9.0, 0, 1, 0, 3, 1.2, { t: 'NO PARKING', c: '#d8d2c2', cw: 300, ch: 100 });
    })();

    (function yardDressing() {
      const Q = 0;
      // reefer power, tarps, tools and loads between the stacks
      prop('tarp', -17, 1.3, 22.4, -0.1, { w: 1.34, h: 0.12, d: 1.34, c: [0.14, 0.26, 0.38], k: 6 }); prop('tarp', 17.8, 1.3, 22.2, 0.2, { w: 1.34, h: 0.1, d: 1.34, c: [0.22, 0.3, 0.2], k: 8 }); obj('palletload', -32.4, 0, 22.8, 0.2, { v: 1 }, 0.6, 1.1, 0.5); obj('palletload', 6.8, 0, 21.4, 0.1, { v: 2 }, 0.6, 1.2, 0.5); obj('palletload', 31.8, 0, 22.2, -0.2, { v: 0 }, 0.6, 1.0, 0.5, 'sand'); obj('palletload', 17.6, 0, 26.8, 0.3, { v: 3 }, 0.6, 1.05, 0.5, 'metal'); prop('drumrack', -55.8, 0, 29.4, 0.3); solid(-55.8, 0.5, 29.4, 0.95, 0.45, 0.3, 0.3, 'metal'); prop('gasbottles', 14.4, 0, 16.6, 0.4, { n: 4 }); prop('ladder', -24.0, 0, 20.5, 0.2, { h: 3.4, a: 0.24 }); prop('cone', -4.6, 0, 14.2, 0); prop('cone', 4.8, 0, 14.0, 0); prop('cone', 10.4, 0, 35.6, 0); prop('cone', 11.6, 0, 36.6, 0); prop('jerry', 21.8, 0, 22.3, 0); prop('tyres', -45.8, 0, 18.0, 0, { n: 5 }); prop('tyres', 36.2, 0, 21.2, 0, { n: 3, lean: 1 }); prop('trash', -18.2, 0, 20.8, 0, { n: 4 }); prop('trash', 45.4, 0, 24.6, 0, { n: 3 }); prop('boxes', -27.8, 0.12, 19.6, 1.6, { n: 6 }); prop('sacks', 42.4, 0.12, 18.9, 0.2, { n: 5 }); prop('boxes', -9.6, 0.12, 27.4, 0.3, { n: 5 }); prop('mattress', 24.4, 0.12, 33.4, 0.05); prop('ammo', 29, 0.12, 33.8, 0.1, { n: 2 }); prop('boxes', 23.2, 0.12, 28.2, 0, { n: 6 }); prop('floodlight', -46.4, 0, 33.8, 2.4); prop('floodlight', 21.4, 0, 36.2, PI); prop('spool', 48.6, 0, 18.2, 1.2, { v: 2 }); solid(48.6, 0.6, 18.2, 0.62, 0.6, 0.5, 1.2, 'wood');
      red(-29.2, 28.4); red(31, 35.4); red(8.4, 21.8); red(-44.8, 36.0); prop('casings', 1, 0, 32.2, 0); prop('casings', 11, 2.65, 27.2, 0); prop('ammo', 7.4, 2.62, 25.9, 0.1, { n: 2 }); sandbags(11.6, 25.9, 0, 2.2, 3, 2.6); sandbags(-37.6, 19.2, 0, 2.2, 3, 2.6);
      prop('fence', -59.2, 0, 26.4, 0, { len: 4.4, h: 2.2 }); prop('ivy', -59.98, 0, 34, E_, { w: 4, h: 3.8 }); prop('ivy', 59.98, 0, 34.4, W_, { w: 4, h: 3.6 }); prop('bush', -58.7, 0, 24.4, 0, { s: 1.0 }); prop('bush', 58.8, 0, 28.8, 0, { s: 1.1 });
      decal('graffiti', 8.2, 1.35, 23.965, 0, 0, -1, 5.0, 1.9, { t: 'RAT RUN 7', c: '#2c86a8' }); decal('graffiti', -37.4, 1.35, 24.365, 0, 0, -1, 5.0, 1.9, { t: 'KEEL HAUL', c: '#c8452c' }); decal('graffiti', 40.6, 1.2, 27.035, 0, 0, 1, 3.0, 1.15, { t: 'SALT + RUST', c: '#d9a83a' });
      for (const [x, z, r] of [[-30, 15.4, PI / 2], [10, 15.4, -PI / 2], [40, 35.6, PI / 2], [-24, 35.8, -PI / 2]]) art('arrow', x, 0.0125, z, 0, 1, 0, 1.0, 2.4, r); art('hazard', 0, 0.0125, 14.2, 0, 1, 0, 9, 0.35); decal('text', -8.6, 0.0125, 16.4, 0, 1, 0, 3.4, 1.2, { t: 'CRANE AREA', c: '#d8a43a', cw: 300, ch: 100 }); decal('text', 0, 0.0125, 38.0, 0, 1, 0, 8, 1.3, { t: 'BERTH 7', c: '#d8d2c2', cw: 360, ch: 72 });
      // quay: boats, nets, pots, ropes, ladders, fenders
      const q = 38.55; prop('boat', -30.5, -2.6, 42.5, 0.02, { k: 'fish', name: 'OSTREA II', tint: [0.1, 0.27, 0.32] }); prop('boat', 23, -2.6, 43.2, PI + 0.015, { k: 'tug', name: 'KESTREL', tint: [0.09, 0.1, 0.13] }); prop('boat', -6.4, -2.6, 41.7, 0.06, { k: 'skiff', name: 'WREN', tint: [0.62, 0.6, 0.54] }); prop('boat', 45.5, -2.6, 42.6, -0.03, { k: 'fish', name: 'MARLOWE', tint: [0.42, 0.09, 0.06] }); prop('boat', -50.5, -2.6, 42.5, PI, { k: 'fish', name: 'HALCYON', tint: [0.62, 0.58, 0.5] }); prop('boat', 4.2, -2.6, 42.0, PI + 0.1, { k: 'skiff', name: 'TERN', tint: [0.12, 0.26, 0.4] });
      const moor = (bx, ax, ay, az) => { prop('moorline', 0, 0, 0, 0, { pts: [[bx, 0.45, 39.0], [bx + (ax - bx) * 0.3, 0.42, 40.0], [bx + (ax - bx) * 0.6, 0.1, 40.8], [ax, ay, az]] }); }; moor(-27, -26.2, -1.0, 42.4); moor(-36, -35.0, -1.3, 42.3); moor(18, 17.0, -0.6, 43); moor(27, 29.0, -0.9, 43); moor(45, 49.8, -1.0, 42.5); moor(-9, -8.4, -1.9, 41.8); moor(-54, -55, -1.0, 42.5);
      prop('netpile', -33.4, Q, 38.7, 0.3, { s: 1.1 }); prop('netpile', 38.6, Q, 38.8, 1.2, { s: 1.0, c: [0.75, 0.4, 0.2] }); prop('netpile', -49.4, Q, 38.8, 0.6, { s: 1.0 }); obj('lobsterpots', -24.6, Q, q + 0.2, 0.1, { n: 5 }, 0.8, 0.95, 0.5, 'wood', MS); obj('lobsterpots', 50.4, Q, q + 0.2, -0.2, { n: 5 }, 0.8, 0.95, 0.5, 'wood', MS); obj('fishcrates', -22.2, Q, q + 0.3, 0.05, { n: 8 }, 0.85, 1.0, 0.26, 'wood', MS); obj('fishcrates', 41.2, Q, q + 0.3, 0.1, { n: 8, v: 1 }, 0.85, 1.0, 0.26, 'wood', MS); for (const x of [-39.4, 6.6, 33.4]) prop('ropecoil', x, Q, 38.9, x); for (const x of [-42.4, -14.2, 12.8, 48.4]) prop('lifering', x, Q, 38.5, N_, { post: 1 }); for (const x of [-40.6, -13.4, 13.4, 36.4]) prop('quayladder', x, 0, 40.4, 0); for (const [x, n] of [[-57, 3], [-34, 3], [-11, 2], [16, 4], [38.6, 3], [52, 2]]) prop('quaytyres', x, -0.6, 40.4, 0, { n });
      prop('handcart', -20, Q, 37.4, 0.4, {}); prop('bench', -9.6, Q, 38.4, 0); wire(-30, 5.3, 37.6, 15, 5.3, 37.8, 1.1); wire(15, 5.3, 37.8, 44, 5.3, 37.6, 0.9); wire(-22, 5.2, 12, -30, 5.3, 37.6, 1.0);
      prop('signpost', -2.6, 0, 13.1, 0.5, { t: ['BERTH 7', 'BERTH 5', 'OLD TOWN'], a: [-1.4, 2.2, 0.6] });
    })();
    const VP = PI / 2; void VP;

    // ------------------------------------------------------------------ gameplay markers
    const sp = (t, x, z, yaw) => L.spawns.push({ team: t, x, z, yaw });
    // yaw 0 looks towards -z; west side looks east (-PI/2)
    for (const [x, z] of [[-56.5, -21], [-57, -9], [-50, -5], [-48.4, 3], [-57.4, 3.6], [-52, 12.6], [-57.6, 13.6], [-52.4, -28.6], [-56, -33], [-51.8, 35], [-57.6, 29]]) sp(0, x, z, -Math.PI / 2);
    for (const [x, z] of [[55.8, -9], [57, -4], [57.4, 8], [48, 5], [47.4, 10.6], [56.4, 16.4 - 2], [54, -29], [56, -34], [57.4, 32], [51, 33.6], [49, -15.4]]) sp(1, x, z, Math.PI / 2);
    for (const [x, z] of [[-34, 14.4], [-18, 15], [18, 15], [33, 14.8], [-20, -24], [16.6, -22], [-1, -25.4], [-30, -32], [30, -33.4], [-19, 30], [30, 27.6], [0, 36.4], [-12, 9.8], [18, -0.6], [-38, -9.4], [40, -9.6]]) sp(2, x, z, 0);
    L.flags = [{ id: 'A', x: -34.5, z: -2.6 }, { id: 'B', x: 0.6, z: 4.6 }, { id: 'C', x: 33.6, z: 5.4 }];

    // Drop faces that sit completely inside other solid boxes.
    L.boxes.forEach(b => { b.skip = [false, false, false, false, false, false]; });
    const FD = BW.FACES;
    for (const b of L.boxes) {
      for (let f = 0; f < 6; f++) {
        let hidden = true;
        for (let i = 0; i < 5 && hidden; i++) for (let j = 0; j < 5; j++) {
          const p = BW.facePoint(b, f, 0.03 + i * 0.235, 0.03 + j * 0.235, 0.012);
          if (p[1] < -0.55 && !(p[2] > 40)) continue;
          if (!W.inside(p[0], p[1], p[2], F.LIGHT, b.col)) { hidden = false; break; }
        }
        b.skip[f] = hidden;
      }
    }
    return L;
  };

  // Face table: normal axis plus u/v axes, matching the mesh builder. Order: +x -x +y -y +z -z
  BW.FACES = [
    { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] }, { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
    { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] }, { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
    { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] }, { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] }
  ];
  BW.faceSize = function (b, f) {
    const h = [b.hx, b.hy, b.hz], F6 = BW.FACES[f];
    const d = a => 2 * (Math.abs(a[0]) * h[0] + Math.abs(a[1]) * h[1] + Math.abs(a[2]) * h[2]);
    return [d(F6.u), d(F6.v)];
  };
  // Point on a face; s,t in 0..1, pushed `off` metres along the normal.
  BW.facePoint = function (b, f, s, t, off) {
    const q = BW.FACES[f], h = [b.hx, b.hy, b.hz];
    const l = [0, 0, 0];
    for (let i = 0; i < 3; i++) l[i] = q.n[i] * (h[i] + off) + q.u[i] * h[i] * (2 * s - 1) + q.v[i] * h[i] * (2 * t - 1);
    const c = Math.cos(b.yaw), sn = Math.sin(b.yaw);
    return [b.x + l[0] * c + l[2] * sn, b.y + l[1], b.z - l[0] * sn + l[2] * c];
  };
  BW.faceNormal = function (b, f) {
    const n = BW.FACES[f].n, c = Math.cos(b.yaw), s = Math.sin(b.yaw);
    return [n[0] * c + n[2] * s, n[1], -n[0] * s + n[2] * c];
  };

  // ------------------------------------------------------------------ lightmap atlas layout (deterministic)
  BW.LM = { SIZE: 1024, DENS: 3.4, SCALE: 8, PG: { x0: -61, y0: 0.4, z0: -42, dx: 1.5, dy: 1.5, dz: 1.5, nx: 82, ny: 7, nz: 56 } };
  BW.layoutLightmap = function (L) {
    const S = BW.LM.SIZE, charts = [];
    let hash = 7;
    L.boxes.forEach((b, bi) => {
      hash = (Math.imul(hash, 31) + Math.round((b.x * 3 + b.y * 5 + b.z * 7 + b.hx * 11 + b.hy * 13 + b.hz * 17 + b.yaw * 19) * 50) + (b.lm ? 1 : 0)) | 0;
      if (!b.lm) return;
      for (let f = 0; f < 6; f++) {
        if (b.skip[f]) continue;
        const [w, h] = BW.faceSize(b, f);
        const dens = BW.LM.DENS * (w * h > 400 ? 0.8 : 1);
        charts.push({ b, bi, f, w: Math.max(2, Math.min(460, Math.round(w * dens) + 1)), h: Math.max(2, Math.min(460, Math.round(h * dens) + 1)), x: 0, y: 0 });
      }
    });
    const order = charts.slice().sort((a, b) => b.h - a.h || b.w - a.w);
    let x = 2, y = 0, rowH = 0; // texel (0,0) stays black for vertex-lit geometry
    for (const c of order) {
      if (x + c.w + 2 > S) { x = 0; y += rowH; rowH = 0; }
      c.x = x + 1; c.y = y + 1; x += c.w + 2; rowH = Math.max(rowH, c.h + 2);
    }
    return { charts, used: y + rowH, hash };
  };
})(globalThis.BW = globalThis.BW || {});
