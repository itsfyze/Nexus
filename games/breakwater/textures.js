// Every texture in the game is generated at load time - there are no image assets.
// Surfaces are painted by small GLSL programs in a throw-away WebGL2 context and read back into ordinary textures:
//   map    sRGB albedo,           a = paint mask (1 intact, 0 bare: rust / brick shows through)
//   normal tangent space normal,  a = height 0..1 (1 = top)
//   orm    r = cavity (1 open),   g = roughness, b = metalness, a = wear / dirt edge mask
(function (BW) {
  'use strict';
  const U = BW.U, S = 512, S2 = S * S;
  const T = BW.Tex = { sets: {} };

  // ------------------------------------------------------------------ shared GLSL
  const LIB = `#version 300 es
  precision highp float; precision highp int; precision highp sampler2D;
  uniform vec2 uSize;
  uvec3 pcg(uvec3 v){ v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return v; }
  vec3 rnd(float a, float b, float s){ return vec3(pcg(uvec3(ivec3(int(a), int(b), int(s))))) * (1.0 / 4294967296.0); }
  float sat(float x){ return clamp(x, 0.0, 1.0); }
  float ss(float a, float b, float x){ float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
  float md(float a, float n){ return a - n * floor(a / n); }
  `;
  // Periodic gradient noise and distance fields: baked once, every material samples them at integer scales so it stays tileable.
  const FLD = LIB + `layout(location = 0) out vec4 o0;
  vec2 gr(vec2 c, float n, float s){ float a = rnd(md(c.x, n), md(c.y, n), s).x * 6.2831853; return vec2(cos(a), sin(a)); }
  float gn(vec2 p, float n, float s){ vec2 i = floor(p), f = p - i, u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return mix(mix(dot(gr(i, n, s), f), dot(gr(i + vec2(1, 0), n, s), f - vec2(1, 0)), u.x), mix(dot(gr(i + vec2(0, 1), n, s), f - vec2(0, 1)), dot(gr(i + vec2(1, 1), n, s), f - vec2(1, 1)), u.x), u.y); }
  float fbm(vec2 u, float n, int oct, float g, float s){ float a = 1.0, v = 0.0; for (int i = 0; i < oct; i++) { v += a * gn(u * n, n, s + float(i)); a *= g; n *= 2.0; } return v; }
  float vn(vec2 p, float n, float s){ vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); vec2 a = i, b = i + 1.0;
    return mix(mix(rnd(md(a.x, n), md(a.y, n), s).x, rnd(md(b.x, n), md(a.y, n), s).x, f.x), mix(rnd(md(a.x, n), md(b.y, n), s).x, rnd(md(b.x, n), md(b.y, n), s).x, f.x), f.y); }
  float vfbm(vec2 u, float n, int oct, float s){ float a = 0.5, v = 0.0; for (int i = 0; i < oct; i++) { v += a * vn(u * n, n, s + float(i)); a *= 0.5; n *= 2.0; } return v; }
  // F1, distance to cell edge, cell id
  vec3 vor(vec2 p, float n, float s, float jit){ vec2 ip = floor(p), f = p - ip, mg = vec2(0.0), mr = vec2(0.0); float md1 = 9.0; vec3 id = vec3(0.0);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y); vec3 q = rnd(md(ip.x + g.x, n), md(ip.y + g.y, n), s); vec2 r = g + 0.5 + (q.xy - 0.5) * jit - f; float d = dot(r, r); if (d < md1) { md1 = d; mr = r; mg = g; id = q; } }
    float e = 9.0; for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { vec2 g = mg + vec2(x, y); vec3 q = rnd(md(ip.x + g.x, n), md(ip.y + g.y, n), s); vec2 r = g + 0.5 + (q.xy - 0.5) * jit - f; vec2 d = r - mr; if (dot(d, d) > 1e-5) e = min(e, dot(0.5 * (mr + r), normalize(d))); }
    return vec3(sqrt(md1), e, id.z); }
  void main(){ vec2 u = gl_FragCoord.xy / uSize; `;
  const FIELDS = [
    'o0 = 0.5 + 0.56 * vec4(fbm(u, 4.0, 8, 0.5, 10.0), fbm(u, 4.0, 8, 0.5, 30.0), fbm(u, 4.0, 8, 0.52, 50.0), fbm(u, 4.0, 7, 0.55, 70.0)); }',
    // r fine fbm, g white grain, b ridged, a grain at half frequency
    `float rg = 0.0, a = 0.5, n = 5.0; for (int i = 0; i < 6; i++) { rg += a * (1.0 - abs(gn(u * n, n, 100.0 + float(i))) * 2.4); a *= 0.5; n *= 2.0; }
     o0 = vec4(0.5 + 0.6 * fbm(u, 32.0, 5, 0.62, 90.0), rnd(floor(u.x * 1024.0), floor(u.y * 1024.0), 7.0).x, rg, vn(u * 256.0, 256.0, 9.0)); }`,
    'vec2 w = vec2(fbm(u, 6.0, 7, 0.55, 110.0), fbm(u, 6.0, 7, 0.55, 130.0)); vec3 a = vor(u * 7.0 + w * 0.85, 7.0, 5.0, 0.9), b = vor(u * 48.0, 48.0, 6.0, 0.8); o0 = vec4(a, b.x); }',
    'vec2 w = vec2(fbm(u, 5.0, 8, 0.55, 150.0), fbm(u, 5.0, 8, 0.55, 170.0)); vec3 a = vor(u * 3.0 + w * 0.8, 3.0, 8.0, 0.9), b = vor(u * 24.0, 24.0, 9.0, 0.7); o0 = vec4(a.x, a.y, b.x, b.z); }',
    // smooth swells without fine octaves: dents, waves
    'o0 = 0.5 + 0.62 * vec4(fbm(u, 4.0, 2, 0.4, 210.0), fbm(u, 4.0, 3, 0.45, 220.0), fbm(u, 9.0, 2, 0.4, 230.0), fbm(u, 3.0, 3, 0.5, 240.0)); }'
  ];
  const NOISE = `vec3 q = vec3(vfbm(u, 3.0, 5, 11.0), vfbm(u, 8.0, 4, 23.0), vfbm(u, 24.0, 3, 37.0)); o0 = clamp((vec4(q, vfbm(u, 3.0, 5, 61.0)) - vec4(0.117, 0.079, 0.047, 0.080)) / vec4(0.636, 0.829, 0.771, 0.610), 0.0, 1.0); }`;

  const MAT = LIB + `uniform sampler2D N0, N1, N2, N3, N4; uniform float uPass; layout(location = 0) out vec4 o0; // one output per pass: extra outputs would make ANGLE compile everything twice
  vec4 f0(vec2 p){ return texture(N0, p); } vec4 f1(vec2 p){ return texture(N1, p); } vec4 f2(vec2 p){ return texture(N2, p); } vec4 f3(vec2 p){ return texture(N3, p); } vec4 f4(vec2 p){ return texture(N4, p); }
  // Streaks running down from random points: n columns, length len, share dens of columns used.
  float runs(vec2 u, float n, float len, float s, float dens, float wob){ float x = u.x * n + (f0(vec2(u.x * 3.0, u.y * 2.0) + s * 0.137).b - 0.5) * wob, i = floor(x), v = 0.0;
    for (int k = 0; k < 2; k++) { vec3 q = rnd(md(i, n), s, 7.0 + float(k)); float d = fract(q.x - u.y), L = len * (0.25 + q.y), t = d / L; if (q.z < dens && t < 1.0) { float w = mix(0.9, 0.35, t) * (0.4 + 0.6 * q.y); v = max(v, ss(w, w * 0.2, abs(x - i - 0.5) * 2.0) * (1.0 - t) * ss(0.0, 0.03, t)); } } return v; }
  // Wood: x = late-wood ring lines, y = long fibres, z = fine fibres, w = drying cracks. u tile coords (grain along x), q random per board, y metres across the board, sp ring spacing in metres.
  vec4 wood(vec2 u, vec3 q, float y, float sp){ float x = 6.2831853 * u.x, l = 0.026 + 0.030 * sin(x + q.x * 6.3) + 0.016 * sin(2.0 * x + q.y * 6.3) + 0.006 * sin(5.0 * x + q.z * 6.3), o = y - (q.y - 0.5) * 0.17;
    float fb = f0(vec2(u.x + q.x, u.y * 32.0 + q.y)).r, f = f0(vec2(u.x * 2.0 + q.z, u.y * 90.0)).g, t = fract(sqrt(o * o + l * l * 0.55) / sp + (fb - 0.5) * 1.1 + q.z * 7.0); return vec4(ss(0.10, 0.80, t) * ss(1.0, 0.88, t), fb, f, ss(0.77, 0.87, f4(vec2(u.x + q.y, u.y * 40.0 + q.x)).r)); }
  void main(){ vec2 u = gl_FragCoord.xy / uSize; vec3 c = vec3(0.5); float p = 1.0, h = 0.0, r = 0.9, m = 0.0, w = 0.0;
  `;
  const END = '\n o0 = uPass < 0.5 ? vec4(max(c, 0.0), sat(p)) : vec4(h, sat(r), sat(m), sat(w)); }';

  // ------------------------------------------------------------------ materials. h is in metres. [size, height range lo, hi, normal strength, code]
  const M = {
    asphalt: [1024, -0.004, 0.004, 1.0, `
      vec4 a = f0(u), b = f0(u * 3.0 + 0.31), k = f3(u), g = f1(u), g2 = f1(u * 2.0 + 0.37); float agg = g.g * 0.45 + g2.a * 0.35 + g.r * 0.35 - 0.08;
      float gate = ss(0.50, 0.62, a.g), tw = 0.013 + (b.b - 0.5) * 0.014, tar = ss(tw + 0.005, tw, k.g) * gate, hair = ss(0.022, 0.004, f2(u + 0.2).g) * ss(0.54, 0.66, a.b) * (1.0 - tar) * 0.75;
      vec2 pq = abs(u + (b.gr - 0.5) * 0.007 - vec2(0.60, 0.37)) - vec2(0.21, 0.12); float pd = max(pq.x, pq.y), pat = ss(0.0015, -0.0015, pd), pe = ss(0.0042, 0.001, abs(pd)) * ss(0.3, 0.5, b.a);
      float track = ss(0.12, 0.02, abs(abs(u.y - 0.5) - 0.25)) * (0.6 + 0.8 * (b.g - 0.2)), st = ss(0.55, 0.9, agg);
      float v = (0.44 + 0.74 * agg) * (0.86 + 0.42 * (a.r - 0.5) + 0.30 * (b.a - 0.5) + 0.14); v *= mix(1.0, 0.90 + 0.1 * g.r, pat) * mix(1.0, 0.72, pe) * mix(1.0, 0.42, tar) * (1.0 - hair * 0.45) * (1.0 + track * 0.06);
      c = v * mix(vec3(1.03, 0.985, 0.94), vec3(0.97, 0.99, 1.03), a.a); c = mix(c, c * vec3(1.18, 1.04, 0.84), ss(0.5, 0.75, b.r) * 0.35); c += step(0.935, g.g) * 0.55 * vec3(1.0, 0.94, 0.86) * (1.0 - tar) * (1.0 - pat * 0.5);
      h = agg * 0.0030 * (1.0 - tar) * (1.0 - track * 0.35) - hair * 0.0030 + tar * 0.0012 + pat * 0.0016 - pe * 0.0024 + (a.r - 0.5) * 0.004; r = 0.90 - 0.10 * st - track * 0.10 - tar * 0.22 + hair * 0.05; w = max(hair, pe);`],
    yard: [1024, -0.007, 0.003, 1.0, `
      vec2 s = u * 2.0, id = floor(s), f = s - id; vec3 q = rnd(id.x, id.y, 3.0); vec4 a = f0(u), b = f0(u * 3.0 + 0.17), d = f0(u * 7.0 + 0.6), g = f1(u); float e0 = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)) * 2.5;
      float chip = ss(0.60, 0.74, b.g) * 0.030 + ss(0.5, 0.8, d.r) * 0.010, e = e0 - chip * ss(0.09, 0.02, e0); float j = ss(0.010, 0.005, e0 + (d.g - 0.5) * 0.004), lip = ss(0.014, 0.004, e) * (1.0 - j);
      vec2 bu = md(id.x + id.y, 2.0) < 0.5 ? vec2(u.x * 2.0, u.y * 22.0) : vec2(u.y * 2.0, u.x * 22.0); float br = f1(bu + q.xy).r;
      float mac = f0(u + q.xy).r, oil = ss(0.66, 0.84, f0(u * 2.0 + 0.43).b + (d.b - 0.5) * 0.16) * 0.7, dirt = ss(0.16, 0.0, e0 + (b.r - 0.5) * 0.22), hair = ss(0.013, 0.002, f3(u + 0.31).g) * ss(0.53, 0.63, f0(u + 0.4).a) * 0.7;
      float tide = ss(0.020, 0.0, abs(b.b - 0.62)) * ss(0.4, 0.6, a.b), pit = ss(0.86, 0.97, g.a) * ss(0.45, 0.7, d.a);
      float v = (0.90 + q.x * 0.16) * (0.80 + 0.36 * mac + 0.16 * (b.a - 0.5) + 0.20 * (g.r - 0.5) + 0.13 * (br - 0.5) + 0.07 * (g.g - 0.5)); v *= (1.0 - oil * 0.27) * (1.0 - dirt * 0.20) * (1.0 - hair * 0.42) * (1.0 - tide * 0.10) * (1.0 - pit * 0.22) * (1.0 - lip * 0.18);
      c = v * mix(vec3(1.02, 1.0, 0.95), vec3(1.04, 0.985, 0.90), a.g * 0.7 + q.y * 0.5); c = mix(c, c * vec3(1.10, 0.98, 0.80), dirt * 0.6 + ss(0.5, 0.8, a.b) * 0.35); c = mix(c, vec3(0.165, 0.148, 0.124) * (0.6 + 0.8 * d.r), j * 0.85);
      h = -j * 0.0065 - lip * 0.0040 + (mac - 0.5) * 0.0040 + (br - 0.5) * 0.0013 + g.r * 0.0008 - hair * 0.0022 - pit * 0.0012; r = 0.88 - oil * 0.34 + (br - 0.5) * 0.10 - ss(0.5, 0.8, a.a) * 0.10 + j * 0.08; w = max(max(j, lip), dirt * 0.6);`],
    slabs: [1024, -0.008, 0.004, 1.0, `
      vec2 s = vec2(u.x * 4.0, u.y * 6.0); float row = floor(s.y); s.x += md(row, 2.0) * 0.5; vec2 id = vec2(md(floor(s.x), 4.0), row), f = fract(s); vec3 q = rnd(id.x, id.y, 3.0), q2 = rnd(id.x, id.y, 4.0);
      vec4 a = f0(u), b = f0(u * 3.0 + q.xy), d = f0(u * 8.0 + 0.2), g = f1(u); vec2 em = min(f, 1.0 - f) * vec2(1.0, 0.6667); float e0 = min(em.x, em.y) + (d.g - 0.5) * 0.005, cor = length(max(0.05 - em, 0.0));
      float e = e0 - ss(0.62, 0.78, b.g) * 0.020 - cor * 0.10, j = ss(0.0065, 0.0035, e), bev = ss(0.026, 0.004, e) * (1.0 - j), moss = j * ss(0.52, 0.66, a.b);
      float crack = q.z > 0.82 ? ss(0.014, 0.002, f3(u * 1.0 + q.yx).g) * 0.8 : 0.0, gum = ss(0.17, 0.10, f3(u * 2.0 + 0.3).b) * step(0.90, f3(u * 2.0 + 0.3).a), dirt = ss(0.09, 0.0, e0 + (b.r - 0.5) * 0.08);
      float v = (0.74 + q.x * 0.36) * (0.82 + 0.30 * b.b + 0.16 * (a.r - 0.5) + 0.26 * (g.r - 0.5) + 0.12 * (g.g - 0.5)); v *= (1.0 - crack * 0.45) * (1.0 - gum * 0.30) * (1.0 - dirt * 0.18) * (1.0 - bev * 0.10);
      c = v * mix(vec3(1.06, 0.99, 0.88), vec3(0.96, 0.99, 1.02), q.y); c = mix(c, c * vec3(1.08, 0.98, 0.84), ss(0.45, 0.8, a.g) * 0.5); c = mix(c, mix(vec3(0.215, 0.187, 0.148), vec3(0.10, 0.12, 0.055), moss) * (0.55 + 0.8 * d.r), j * 0.9);
      h = -j * 0.0075 - bev * bev * 0.0035 + (q2.x - 0.5) * 0.0035 + (f.x - 0.5) * (q2.y - 0.5) * 0.005 + (f.y - 0.5) * (q2.z - 0.5) * 0.005 + (b.b - 0.5) * 0.0030 + g.r * 0.0010 - crack * 0.003; r = 0.86 - ss(0.4, 0.75, a.a) * 0.13 + j * 0.10; w = max(j, dirt * 0.8);`],
    cobble: [1024, -0.016, 0.004, 0.9, `
      float n = 15.0, rows = 22.0; vec4 a = f0(u), b = f0(u * 5.0 + 0.13), d = f0(u * 11.0 + 0.4), g = f1(u); float y = u.y * rows + (f0(u).g - 0.5) * 0.7, row = floor(y), fy = y - row; row = md(row, rows); vec3 rq = rnd(row, 1.0, 21.0); float x = u.x * n + rq.x * n + (a.b - 0.5) * 0.5, ix = floor(x);
      #define JX(i) ((rnd(md(i, n), row, 22.0).x - 0.5) * 0.44)
      if (x < ix + JX(ix)) ix -= 1.0; else if (x >= ix + 1.0 + JX(ix + 1.0)) ix += 1.0; float x0 = ix + JX(ix), x1 = ix + 1.0 + JX(ix + 1.0), wd = x1 - x0, fx = (x - x0) / wd; vec3 q = rnd(md(ix, n), row, 23.0), q2 = rnd(md(ix, n), row, 24.0);
      vec2 hs = vec2(wd * 0.200, 0.1364) * 0.5, pp = abs(vec2(fx, fy) - 0.5) * 2.0 * hs, rr = hs - vec2(0.004 + 0.003 * q.x); float cr = 0.026 + q.y * 0.012; vec2 z = pp + (d.rg - 0.5) * 0.014 - rr + cr; float sd = length(max(z, 0.0)) + min(max(z.x, z.y), 0.0) - cr;
      float top = ss(0.002, -0.010, sd), dome = sat(-sd / 0.034), sand = 1.0 - ss(0.003, -0.003, sd);
      vec3 sc = q.z < 0.34 ? vec3(1.0, 0.965, 0.90) : q.z < 0.60 ? vec3(0.90, 0.95, 1.0) : q.z < 0.82 ? vec3(1.12, 0.94, 0.80) : vec3(0.78, 0.76, 0.76); float v = (0.66 + q2.x * 0.62) * (0.74 + 0.30 * b.r + 0.30 * (g.r - 0.5) + 0.24 * (g.g - 0.5) + 0.22 * (d.b - 0.5) + 0.12);
      c = sc * v * (0.80 + 0.20 * dome); c = mix(c, c * vec3(1.05, 0.97, 0.82), ss(0.4, 0.75, a.r) * 0.5); vec3 jc = mix(vec3(0.62, 0.50, 0.34), vec3(0.20, 0.25, 0.09), ss(0.50, 0.68, a.a + (b.g - 0.5) * 0.3)) * (0.45 + 0.75 * d.r) * 0.62; c = mix(jc, c, 1.0 - sand * 0.95);
      float dm = 1.0 - (1.0 - dome) * (1.0 - dome); h = mix(-0.0145 + (d.r - 0.5) * 0.004 + g.r * 0.0012, -0.012 + 0.0145 * dm + (q2.y - 0.5) * 0.0036 + (b.b - 0.5) * 0.0030 + g.r * 0.0012, 1.0 - sand);
      r = mix(0.95, 0.80 - 0.26 * dome * (0.5 + 0.5 * a.b) + (g.r - 0.5) * 0.12, 1.0 - sand); w = max(sand, 1.0 - top);`],
    stone: [1024, -0.018, 0.010, 0.85, `
      float rows = 5.0, row = floor(u.y * rows); vec3 rq = rnd(row, 3.0, 31.0); float x = u.x * 2.0 + rq.x, ix = floor(x); vec2 f = vec2(x - ix, fract(u.y * rows)); vec3 q = rnd(md(ix, 2.0), row, 32.0); float sp = q.z > 0.45 ? 0.38 + q.x * 0.24 : 2.0; if (sp < 1.0) { if (f.x < sp) { f.x /= sp; q = rnd(md(ix, 2.0) + 7.0, row, 33.0); q.z = 0.5; sp = 1.5 * sp; } else { f.x = (f.x - sp) / (1.0 - sp); sp = 1.5 * (1.0 - sp); } } else sp = 1.5;
      vec4 a = f0(u), b = f0(u * 2.0 + q.xy), d = f0(u * 6.0 + q.yz), g = f1(u), rg = f1(u * 2.0 + q.xy); vec2 em = min(f, 1.0 - f) * vec2(sp, 0.6); float e = min(em.x, em.y) - ss(0.58, 0.88, f4(u * 5.0 + q.yz).r) * 0.022 + (d.r - 0.5) * 0.006 - length(max(0.045 - em, 0.0)) * 0.12;
      float j = ss(0.011, 0.005, e), bev = ss(0.045, 0.006, e), tool = f1(vec2(u.x * 9.0 + u.y * 5.0, u.y * 3.0) + q.xy).r;
      float v = (0.72 + q.x * 0.42) * (0.74 + 0.34 * b.r + 0.30 * (d.b - 0.5) + 0.26 * (g.r - 0.5) + 0.12 * (g.g - 0.5) + 0.10); v *= (1.0 - bev * 0.16); c = v * mix(vec3(1.05, 0.985, 0.88), vec3(0.95, 0.99, 1.02), q.y * 0.8 + (b.g - 0.4) * 0.4); c = mix(c, c * vec3(0.72, 0.74, 0.60), ss(0.56, 0.78, a.g) * 0.45); c = mix(c, vec3(0.36, 0.33, 0.28) * (0.45 + 0.7 * d.a), j * 0.8);
      h = -j * 0.013 - bev * bev * 0.006 + (b.b - 0.5) * 0.013 + (rg.b - 0.5) * 0.0055 + (tool - 0.5) * 0.0020 + g.r * 0.0016 + (q.y - 0.5) * 0.004; r = 0.88 - ss(0.5, 0.8, a.b) * 0.12; w = max(j, bev * 0.7);`],
    concrete: [1024, -0.007, 0.003, 1.0, `
      vec2 s = u * 2.0, id = floor(s), f = s - id; vec3 q = rnd(id.x, id.y, 41.0); vec4 a = f0(u), b = f0(u * 3.0 + q.xy), d = f0(u * 8.0 + 0.7), g = f1(u); float e = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)) * 1.5 + (d.r - 0.5) * 0.004, seam = ss(0.0065, 0.0025, e), bleed = ss(0.07, 0.0, e + (b.g - 0.5) * 0.10);
      vec2 hq = vec2(abs(f.x - 0.5) - 0.25, f.y - 0.5) * 1.5; float hd = length(hq) + (d.g - 0.5) * 0.002, hole = ss(0.0150, 0.0115, hd), ring = ss(0.034, 0.018, hd) * (1.0 - hole);
      vec4 k = f3(u * 2.0 + q.xy); float bug = ss(0.16 * k.a, 0.10 * k.a, k.b) * step(0.72, k.a) * ss(0.35, 0.6, b.r), board = f1(vec2(u.x * 14.0, u.y * 1.0) + q.yz).r, rain = f0(vec2(u.x * 9.0 + 0.3, u.y)).r * 0.6 + f0(vec2(u.x * 23.0, u.y * 2.0)).g * 0.4, rs = ss(0.50, 0.72, rain) * ss(0.35, 0.65, a.b), hair = ss(0.012, 0.002, f3(u + 0.63).g) * ss(0.55, 0.64, a.a) * 0.6;
      float v = (0.94 + q.x * 0.11) * (0.82 + 0.26 * b.b + 0.18 * (a.r - 0.5) + 0.14 * (g.r - 0.5) + 0.07 * (board - 0.5) + 0.05 * (g.g - 0.5) + 0.04); v *= (1.0 - rs * 0.17) * (1.0 - seam * 0.30) * (1.0 - hole * 0.62) * (1.0 - bug * 0.38) * (1.0 - hair * 0.35) * (1.0 + bleed * 0.05);
      c = v * mix(vec3(1.02, 1.0, 0.955), vec3(1.0, 0.985, 0.965), a.g); c = mix(c, c * vec3(1.05, 0.93, 0.76), (ring * 0.45 + ss(0.6, 0.8, a.g) * 0.35 + runs(u + vec2(0.125, 0.0), 32.0, 0.3, 3.0, 0.10, 0.6) * 0.5));
      h = -seam * 0.0030 - hole * 0.0060 - bug * 0.0030 + (b.b - 0.5) * 0.0036 + (board - 0.5) * 0.0010 + g.r * 0.0010 - hair * 0.0015 + (q.y - 0.5) * 0.0014; r = 0.84 + (b.r - 0.5) * 0.14 + rs * 0.05; w = max(max(seam, hole), max(bug, rs * 0.5));`],
    brick: [1024, -0.010, 0.003, 0.95, `
      float nx = 10.0, ny = 32.0; vec4 a = f0(u), b = f0(u * 4.0 + 0.3), d = f0(u * 10.0 + 0.1), g = f1(u); float y = u.y * ny + (a.g - 0.5) * 0.24, row = floor(y), fy = y - row; row = md(row, ny); vec3 rq = rnd(row, 0.0, 51.0); float x = u.x * nx + md(row, 2.0) * 0.5 + (rq.x - 0.5) * 0.10, ix = floor(x), fx = x - ix; vec3 q = rnd(md(ix, nx), row, 52.0), q2 = rnd(md(ix, nx), row, 53.0);
      vec2 hs = vec2(0.120, 0.0375), pp = abs(vec2(fx - 0.5 + (q2.x - 0.5) * 0.02, fy - 0.5 + (q2.y - 0.5) * 0.06)) * vec2(0.24, 0.075), z = pp - (hs - vec2(0.0055) - 0.0015 * q2.z) + 0.004 + (d.rg - 0.5) * 0.0065 + ss(0.60, 0.78, d.b) * 0.005; float sd = length(max(z, 0.0)) + min(max(z.x, z.y), 0.0) - 0.004;
      float k = ss(0.0014, -0.0016, sd), ed = ss(-0.010, 0.0, sd) * k; float burnt = q.z > 0.90 ? 0.46 : 1.0, pale = q.z < 0.10 ? 1.0 : 0.0; float v = (0.68 + q.x * 0.58) * burnt * (0.74 + 0.34 * b.r + 0.34 * (g.r - 0.5) + 0.20 * (g.g - 0.5) + 0.10); float speck = ss(0.88, 0.96, g.a) * 0.35;
      vec3 bc = mix(vec3(0.255, 0.098, 0.062), vec3(0.300, 0.140, 0.082), q.y); bc = mix(bc, vec3(0.36, 0.23, 0.15), pale * 0.6); bc = bc * v * (1.0 - speck) * (1.0 - ed * 0.14); vec3 mc = vec3(0.235, 0.215, 0.180) * (0.62 + 0.42 * b.g + 0.30 * (g.r - 0.5) + 0.25 * (g.g - 0.5)); c = mix(mc, bc, k);
      float soot = 0.88 + 0.22 * a.r, eff = ss(0.62, 0.84, a.b + (d.r - 0.5) * 0.36) * 0.20; c = c * soot; c = mix(c, vec3(0.42, 0.38, 0.33) * (0.7 + 0.5 * g.r), eff * (0.45 + 0.55 * d.a));
      h = mix(-0.0072 + (d.a - 0.5) * 0.0040 + g.r * 0.0010, (q2.x - 0.5) * 0.0022 + (fx - 0.5) * (q2.y - 0.5) * 0.004 + (b.b - 0.5) * 0.0030 + (g.r - 0.5) * 0.0020 - ed * 0.0016 - speck * 0.0016, k); r = mix(0.95, 0.86 - (burnt < 1.0 ? 0.20 : 0.0) + (g.r - 0.5) * 0.10, k); w = max(1.0 - k, ed * 0.6);`],
    plaster: [1024, -0.004, 0.004, 1.0, `
      vec4 a = f0(u), b = f0(u * 2.0 + 0.4), d = f0(u * 7.0 + 0.2), g = f1(u); vec2 tw = u + (f4(u).rg - 0.5) * 0.05; float trow = f1(vec2(tw.x * 3.0 + tw.y * 2.0, tw.y * 9.0 - tw.x * 2.0)).r, trow2 = f1(vec2(tw.x * 7.0 - tw.y * 3.0, tw.y * 2.0 + tw.x * 3.0) + 0.5).r; float tex = mix(mix(trow, trow2, ss(0.30, 0.70, b.g)), f1(u * 3.0 + 0.2).r * 0.65 + f1(u * 2.0).a * 0.35, 0.45 + 0.35 * ss(0.35, 0.65, a.a));
      float pf = a.b * 0.66 + b.r * 0.24 + d.r * 0.10, peel = ss(0.672, 0.705, pf), rim = ss(0.645, 0.672, pf) * (1.0 - peel), hair = ss(0.0085, 0.0015, f3(u + 0.12).g) * ss(0.56, 0.64, a.r) * 0.55 + ss(0.016, 0.003, f2(u + 0.55).g) * ss(0.60, 0.70, a.a) * 0.45;
      float damp = ss(0.52, 0.76, b.b) * 0.5, rain = ss(0.50, 0.74, f0(vec2(u.x * 11.0 + 0.6, u.y)).a * 0.65 + f0(vec2(u.x * 26.0, u.y * 2.0)).r * 0.35) * ss(0.38, 0.62, a.g);
      float v = 0.90 + 0.14 * (a.r - 0.5) + 0.16 * (b.a - 0.5) + 0.10 * (tex - 0.5) + 0.06 * (g.r - 0.5) + 0.03 * (g.g - 0.5); v *= (1.0 - hair * 0.32) * (1.0 - rain * 0.13) * (1.0 - damp * 0.12) * (1.0 + rim * 0.05); c = v * mix(vec3(1.0), vec3(1.03, 0.985, 0.90), damp + rain * 0.4 + ss(0.5, 0.8, a.a) * 0.3);
      p = 1.0 - peel; h = (tex - 0.5) * 0.0019 + (b.g - 0.5) * 0.0045 + g.r * 0.0008 - hair * 0.0014 + rim * 0.0012; r = 0.90 - 0.06 * tex; w = max(max(hair, rim), rain * 0.6);`],
    inner: [1024, -0.002, 0.002, 1.0, `
      vec4 a = f0(u), b = f0(u * 2.0 + 0.4), d = f0(u * 6.0 + 0.2), g = f1(u); float roll = f1(u * 3.0).r, sc = f1(vec2(u.x * 2.0 + u.y, u.y * 11.0)).r, scuff = ss(0.70, 0.86, sc) * ss(0.56, 0.72, b.g), stain = ss(0.58, 0.80, a.b), tide = ss(0.018, 0.0, abs(a.b - 0.60)) * 0.6, hair = ss(0.0075, 0.0015, f3(u + 0.42).g) * ss(0.57, 0.65, a.r) * 0.55, dent = ss(0.12, 0.05, f3(u * 2.0 + 0.1).b) * step(0.94, f3(u * 2.0 + 0.1).a);
      float v = 0.94 + 0.10 * (a.r - 0.5) + 0.10 * (b.a - 0.5) + 0.05 * (roll - 0.5) + 0.02 * (g.g - 0.5); v *= (1.0 - scuff * 0.22) * (1.0 - stain * 0.06) * (1.0 - tide * 0.05) * (1.0 - hair * 0.35) * (1.0 - dent * 0.12); c = v * mix(vec3(1.0), vec3(1.02, 0.96, 0.82), stain * 0.6 + tide * 0.4);
      h = (roll - 0.5) * 0.0011 + (b.g - 0.5) * 0.0026 - hair * 0.0010 - dent * 0.0015; r = 0.78 + (b.r - 0.5) * 0.14 + scuff * 0.10; w = max(hair, scuff * 0.7);`],
    ceiling: [512, -0.006, 0.001, 0.9, `
      vec2 s = u * 4.0, id = floor(s), f = s - id; vec3 q = rnd(id.x, id.y, 61.0); vec4 a = f0(u), b = f0(u * 4.0 + q.xy), g = f1(u); float e = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)) * 0.6, bar = ss(0.0135, 0.0105, e), rec = ss(0.022, 0.0135, e) * (1.0 - bar); vec4 k = f2(u * 2.0 + q.xy); float pin = ss(0.20, 0.10, k.a) * 0.55, fis = ss(0.60, 0.74, f1(u * 2.0 + q.yz).b) * 0.5;
      float st = ss(0.60, 0.78, a.r) * step(0.45, q.z), rim = ss(0.024, 0.0, abs(a.r - 0.61)) * step(0.45, q.z); float v = (0.93 + q.x * 0.08) * (1.0 - pin * 0.30) * (1.0 - fis * 0.16) * (0.96 + 0.10 * (b.r - 0.5)); c = v * mix(vec3(1.0), vec3(0.88, 0.72, 0.48), st * 0.35 + rim * 0.35); c = mix(c, vec3(0.92, 0.91, 0.88), bar); c *= 1.0 - rec * 0.35;
      h = bar * 0.0 - (1.0 - bar) * 0.0035 - pin * 0.0010 - fis * 0.0010 + (q.y - 0.5) * 0.0010 * (1.0 - bar); r = mix(0.94, 0.55, bar); w = rec;`],
    woodfloor: [1024, -0.003, 0.001, 1.0, `
      float n = 16.0, y = u.y * n, b = floor(y), fy = y - b; vec3 bq = rnd(b, 0.0, 71.0); float x = u.x * 2.0 + bq.x * 2.0, sg = floor(x), fx = x - sg; vec3 q = rnd(b, md(sg, 2.0), 72.0), q2 = rnd(b, md(sg, 2.0), 73.0); vec4 a = f0(u), d = f0(u * 5.0 + 0.3), g = f1(u);
      vec4 wd = wood(u, q, (fy - 0.5) * 0.15, 0.013); float ey = min(fy, 1.0 - fy) * 0.15, ex = min(fx, 1.0 - fx) * 1.2, e = min(ex, ey), gap = ss(0.0026, 0.0010, e), bev = ss(0.007, 0.0015, e); vec2 nl = vec2(ex - 0.022, min(abs(fy - 0.25), abs(fy - 0.75)) * 0.15); float nail = ss(0.0045, 0.0030, length(nl));
      float wear = ss(0.48, 0.72, a.g + (d.r - 0.5) * 0.3), scr = ss(0.70, 0.78, f0(vec2(u.x + u.y * 3.0, u.y * 37.0 - u.x * 5.0)).a) * ss(0.45, 0.6, d.g);
      float v = (0.66 + q2.x * 0.58) * (1.0 - wd.x * 0.24) * (0.62 + 0.76 * wd.y) * (0.84 + 0.32 * wd.z) * (1.0 - wd.w * 0.25); vec3 t = mix(vec3(1.0, 0.92, 0.84), vec3(1.08, 0.98, 0.80), q2.y); c = vec3(0.205, 0.117, 0.060) * t * v; c = mix(c, c * 1.35 + vec3(0.030, 0.026, 0.020), wear * 0.55); c *= (1.0 - gap * 0.85) * (1.0 - bev * 0.15) * (1.0 - nail * 0.55) * (1.0 - ss(0.6, 0.8, a.b) * 0.22); c += scr * 0.05 * vec3(1.0, 0.85, 0.65);
      h = -gap * 0.0024 - bev * 0.0004 + (wd.y - 0.5) * 0.0005 * (1.0 + wear) - wd.x * 0.00025 + (q.z - 0.5) * 0.0007 + (fy - 0.5) * (q2.z - 0.5) * 0.0008 - nail * 0.0007 - scr * 0.0003; r = 0.42 + wear * 0.30 + (wd.y - 0.5) * 0.18 + gap * 0.4 + scr * 0.12; w = max(gap, wear * 0.7);`],
    tile: [512, -0.003, 0.0008, 0.8, `
      vec2 s = u * 4.0, id = floor(s), f = s - id; vec3 q = rnd(id.x, id.y, 81.0), q2 = rnd(id.x, id.y, 82.0); vec4 a = f0(u), b = f0(u * 2.0 + q.xy), d = f0(u * 7.0 + q.yz), g = f1(u); float ch = md(id.x + id.y, 2.0); vec2 em = min(f, 1.0 - f) * 0.5; float e = min(em.x, em.y) - length(max(0.02 - em, 0.0)) * 0.3 - ss(0.70, 0.80, d.r) * 0.010, j = ss(0.0050, 0.0028, e), bev = ss(0.010, 0.004, e);
      float vein = ss(0.030, 0.0, abs(b.r - 0.5 + (d.g - 0.5) * 0.2)) * ss(0.35, 0.65, b.b), wear = ss(0.45, 0.75, a.g), crack = q.z > 0.86 ? ss(0.008, 0.001, f3(u + q.xy).g) * 0.8 : 0.0; vec3 li = vec3(0.64, 0.595, 0.52) * (0.90 + 0.16 * q.x + 0.12 * (b.g - 0.5)), dk = vec3(0.115, 0.120, 0.128) * (0.85 + 0.35 * q.x + 0.4 * (b.g - 0.5));
      li *= 1.0 - vein * 0.12; dk += vein * 0.035; c = mix(dk, li, ch); c = mix(c, vec3(0.30, 0.27, 0.225), wear * 0.16 + ss(0.55, 0.8, d.a) * 0.08); c = mix(c, vec3(0.20, 0.175, 0.14) * (0.7 + 0.6 * d.b), j * 0.9); c *= 1.0 - crack * 0.5;
      h = -j * 0.0024 - bev * 0.0004 + (f.x - 0.5) * (q2.x - 0.5) * 0.0011 + (f.y - 0.5) * (q2.y - 0.5) * 0.0011 + (b.g - 0.5) * 0.0005 - crack * 0.001; r = 0.17 + wear * 0.26 + (d.a - 0.3) * 0.16 + j * 0.6 + crack * 0.3; w = max(j, wear * 0.5);`],
    planks: [1024, -0.007, 0.002, 0.9, `
      float n = 8.0, y = u.y * n, b = floor(y), fy = y - b; vec3 q = rnd(b, 2.0, 91.0), q2 = rnd(b, 3.0, 92.0); vec4 a = f0(u), d = f0(u * 5.0 + 0.3), g = f1(u); float x = fract(u.x + q.x), ex = min(x, 1.0 - x) * 1.6, ey = min(fy, 1.0 - fy) * 0.2, e = min(ex, ey + (f0(vec2(u.x * 3.0, b * 0.37)).r - 0.5) * 0.004);
      vec2 kc = vec2(fract(u.x + q2.x) - 0.5, fy - 0.3 - 0.4 * q2.y) * vec2(1.6, 0.2); float kd = length(kc * vec2(0.62, 1.0)) + (d.g - 0.5) * 0.006, kn = q2.z > 0.45 ? ss(0.016, 0.010, kd) : 0.0, kr = q2.z > 0.45 ? ss(0.045, 0.012, kd) * (1.0 - kn) : 0.0;
      vec4 wd = wood(u, q, (fy - 0.5) * 0.2 + kr * 0.012 * sign(kc.y), 0.012); float gap = ss(0.0044, 0.0018, e), bev = ss(0.012, 0.002, e), chk = wd.w * ss(0.42, 0.58, f4(vec2(u.x * 2.0 + q.x, u.y * 8.0)).b); vec2 nl = vec2(ex - 0.03, min(abs(fy - 0.24), abs(fy - 0.76)) * 0.2); float nd = length(nl), nail = ss(0.0060, 0.0042, nd), ns = ss(0.022, 0.004, nd) * (1.0 - nail);
      float grey = ss(0.35, 0.75, a.g + (wd.y - 0.5) * 0.4), v = (0.70 + q.z * 0.46) * (1.0 - wd.x * 0.26) * (0.56 + 0.80 * wd.y) * (0.84 + 0.32 * wd.z); c = vec3(0.32, 0.200, 0.105) * mix(vec3(1.0, 0.96, 0.92), vec3(1.0, 1.02, 1.0), q2.x) * v; c = mix(c, vec3(dot(c, vec3(0.38, 0.45, 0.17))) * vec3(1.12, 1.0, 0.86), grey * 0.50); c = mix(c, vec3(0.075, 0.042, 0.022), kn * 0.75 + kr * 0.18);
      c *= (1.0 - gap * 0.86) * (1.0 - bev * 0.20) * (1.0 - chk * 0.55) * (1.0 - ns * 0.30); c = mix(c, vec3(0.10, 0.075, 0.06), nail * 0.8); h = -gap * 0.0060 - bev * bev * 0.0016 + (wd.y - 0.5) * 0.0013 - wd.x * 0.0005 - chk * 0.0022 + (q2.x - 0.5) * 0.0018 + (fy - 0.5) * (q.y - 0.5) * 0.0022 + kn * 0.0008 - nail * 0.0008; r = 0.86 + (wd.y - 0.5) * 0.12 - nail * 0.3; m = nail * 0.4; w = max(gap, max(chk, bev * 0.6));`],
    crate: [1024, -0.024, 0.004, 0.55, `
      vec2 z = u * 1.4; vec2 em = min(z, 1.4 - z); float e = min(em.x, em.y); const float FW = 0.165; bool fr = e < FW, vert = fr && em.x < FW; float dg = (z.x - z.y) * 0.7071; bool dia = !fr && abs(dg) < 0.082; vec4 a = f0(u), d = f0(u * 5.0 + 0.3), g = f1(u);
      vec2 l; float bd, ed, n2; if (fr) { l = vert ? z.yx : z; bd = vert ? (z.x > 0.7 ? 1.0 : 2.0) : (z.y > 0.7 ? 3.0 : 4.0); float ac = vert ? em.x : em.y; ed = min(ac, FW - ac); if (!vert) ed = min(ed, 9.0); else ed = min(ed, min(em.y - 0.0, 9.0) + 0.0); } else if (dia) { l = vec2((z.x + z.y) * 0.7071, dg); bd = 5.0; ed = 0.082 - abs(dg); } else { l = z; float k = (z.y - FW) / 0.1783; bd = 6.0 + floor(k); ed = min(fract(k), 1.0 - fract(k)) * 0.1783; }
      vec3 q = rnd(bd, 5.0, 101.0), q2 = rnd(bd, 6.0, 102.0); vec2 wu = l / 1.4; vec4 wd = wood(wu + vec2(q.x, 0.0), q, fr ? (vert ? em.x : em.y) - FW * 0.5 : dia ? dg : (fract((z.y - FW) / 0.1783) - 0.5) * 0.1783, 0.012); ed += (d.r - 0.5) * 0.004; float gap = ss(0.0042, 0.0014, ed), bev = ss(0.010, 0.002, ed);
      float shad = 0.0; if (!fr && !dia) shad = max(ss(0.045, 0.0, e - FW), ss(0.045, 0.0, abs(dg) - 0.082)); else if (dia) shad = ss(0.03, 0.0, e - FW) * 0.7;
      float nail = 0.0, ns = 0.0; if (fr) { vec2 k = vec2(abs(abs(l.x - 0.7) - 0.615), abs(l.y > 0.7 ? 1.4 - l.y - FW * 0.5 : l.y - FW * 0.5) - 0.045); float nd = length(k); vec2 k2 = vec2(abs(l.x - 0.7), k.y); nd = min(nd, length(k2)); nail = ss(0.0062, 0.0045, nd); ns = ss(0.020, 0.005, nd) * (1.0 - nail); }
      vec2 kc = vec2(fract(l.x / 1.4 + q2.x) - 0.5, fract(l.y / 0.17) - 0.3 - 0.4 * q2.y) * vec2(1.4, 0.17); float kd = length(kc * vec2(0.62, 1.0)) + (d.g - 0.5) * 0.006, kn = q2.z > 0.55 ? ss(0.015, 0.009, kd) : 0.0; float chk = wd.w * ss(0.42, 0.58, f4(wu * 3.0).b);
      float grey = ss(0.35, 0.75, a.g + (wd.y - 0.5) * 0.3), v = (0.74 + q.z * 0.38) * (1.0 - wd.x * 0.24) * (0.60 + 0.74 * wd.y) * (0.86 + 0.28 * wd.z) * (fr || dia ? 1.08 : 0.86); c = vec3(0.350, 0.225, 0.118) * mix(vec3(1.0, 0.96, 0.90), vec3(1.0, 1.01, 0.98), q2.x) * v; c = mix(c, vec3(dot(c, vec3(0.38, 0.45, 0.17))) * vec3(1.12, 1.0, 0.84), grey * 0.32); c = mix(c, vec3(0.080, 0.045, 0.024), kn * 0.7);
      c *= (1.0 - gap * 0.80) * (1.0 - bev * 0.16) * (1.0 - chk * 0.5) * (1.0 - ns * 0.28) * (1.0 - shad * 0.42); c = mix(c, vec3(0.11, 0.085, 0.07), nail * 0.8); c = mix(c, c * vec3(0.80, 0.74, 0.66), ss(0.22, 0.0, u.y + (d.b - 0.5) * 0.2) * 0.5);
      h = (fr ? 0.0 : dia ? -0.002 : -0.020) - gap * 0.0040 - bev * bev * 0.0014 + (wd.y - 0.5) * 0.0013 - chk * 0.002 + (q.x - 0.5) * 0.0012 - nail * 0.0008; r = 0.84 + (wd.y - 0.5) * 0.12 - nail * 0.3; m = nail * 0.4; w = max(max(gap, shad * 0.7), bev * 0.7);`],
    container: [1024, -0.044, 0.008, 1.0, `
      vec4 a = f0(u), b = f0(u * 2.0 + 0.37), d = f0(u * 7.0 + 0.15), g = f1(u); float f = fract(u.x * 8.0), t = abs(f - 0.5) * 2.0; float pr = 1.0 - sat((t - 0.27) / 0.42); pr = mix(pr, ss(0.0, 1.0, pr), 0.30); float edge = ss(0.060, 0.0, abs(t - 0.28)), foot = ss(0.07, 0.0, abs(t - 0.68));
      vec4 lw = f4(u); float dent = ss(0.62, 0.95, lw.b) * 0.012 * (0.35 + 0.65 * pr) + ss(0.58, 0.95, lw.g) * 0.014, cn = d.r * 0.5 + g.r * 0.35 + b.g * 0.35, chip = ss(0.745, 0.780, cn + edge * 0.095), spot = ss(0.780, 0.805, a.g * 0.50 + d.b * 0.52 + (g.r - 0.5) * 0.10), rn = runs(u, 40.0, 0.34, 1.0, 0.20, 1.2) * ss(0.40, 0.62, a.a) * (0.45 + 0.75 * d.g); float bare = max(chip * ss(0.42, 0.60, a.a), spot), stain = max(rn, ss(0.66, 0.77, a.g * 0.62 + d.b * 0.40));
      float fade = 0.92 + 0.16 * (a.r - 0.5) + 0.10 * (b.r - 0.5) + 0.04 * (g.r - 0.5), dust = ss(0.45, 0.8, b.a) * 0.5 + (1.0 - pr) * 0.25; float scr = ss(0.70, 0.76, f0(vec2(u.x * 2.0, u.y * 41.0 + u.x * 3.0)).a) * ss(0.52, 0.66, b.r); c = vec3(0.60) * fade; c = mix(c, vec3(0.44, 0.41, 0.36), dust * 0.14); c *= 1.0 - stain * 0.16; c += scr * 0.05;
      p = 1.0 - max(bare, rn * 0.55); h = (pr - 1.0) * 0.032 - dent + (lw.r - 0.5) * 0.006 - chip * 0.0003 + bare * (g.r - 0.3) * 0.0010 + (g.r - 0.5) * 0.00015; r = 0.50 + (b.g - 0.5) * 0.14 + dust * 0.14 + bare * 0.36 + stain * 0.12 - edge * 0.04; m = 0.0; w = max(max(chip, edge * 0.55), foot * 0.6);`],
    corrug: [1024, -0.016, 0.003, 0.85, `
      vec4 a = f0(u), b = f0(u * 2.0 + 0.37), d = f0(u * 7.0 + 0.15), g = f1(u); float n = 24.0, ph = u.x * n * 6.2831853, wv = cos(ph), sy = u.y * 2.0, seam = fract(sy) * 1.2, sm = ss(0.004, 0.0, abs(seam - 0.012)), lap = ss(0.0, 0.012, seam) * ss(0.030, 0.012, seam), vs = fract(u.x * 2.0) * 1.2, vlap = ss(0.0035, 0.0, abs(vs - 0.011)); float cx = floor(u.x * n + 0.5); vec2 sc = vec2((u.x * n - cx) * 0.1, seam - 0.055); float scw = md(cx, 3.0) < 0.5 ? 1.0 : 0.0, sd = length(sc), head = scw * ss(0.0085, 0.0070, sd), wash = scw * ss(0.0135, 0.0115, sd) * (1.0 - head);
      float srun = scw * ss(0.022, 0.004, abs(sc.x)) * ss(-0.36, 0.0, sc.y) * step(sc.y, 0.002) * ss(0.35, 0.65, f0(vec2(cx * 0.171, floor(sy) * 0.31)).r + (d.r - 0.5) * 0.4); float rn = runs(u, 48.0, 0.30, 2.0, 0.16, 1.0) * ss(0.45, 0.65, a.a) * (0.4 + 0.8 * d.g), spot = ss(0.745, 0.785, a.g * 0.46 + d.b * 0.46 + g.r * 0.12), srst = ss(0.10, 0.0, seam) * ss(0.52, 0.72, b.g + (d.r - 0.5) * 0.4);
      float bare = max(spot, srst * 0.8), rust = max(bare, max(srun * 0.65, rn * 0.6)); float spang = f2(u * 2.0).b; float v = 0.90 + 0.18 * (a.r - 0.5) + 0.14 * (b.r - 0.5) + 0.05 * (spang - 0.5) + 0.05 * (g.r - 0.5); v *= (1.0 - (0.5 - 0.5 * wv) * 0.10) * (1.0 - sm * 0.30) * (1.0 - vlap * 0.22) * (1.0 - rust * 0.12) * (1.0 - ss(0.55, 0.8, b.a) * 0.12) * (1.0 - wash * 0.45); c = vec3(0.42) * v * mix(vec3(1.0), vec3(1.03, 0.99, 0.92), b.a); c = mix(c, vec3(0.30), head * 0.5);
      p = 1.0 - rust; h = (wv * 0.5 - 0.5) * 0.013 + head * 0.0030 + wash * 0.0010 - sm * 0.0022 - vlap * 0.0016 + (f4(u * 2.0).b - 0.5) * 0.0060 + (f4(u).g - 0.5) * 0.006 + bare * (g.r - 0.4) * 0.0008; r = 0.52 + (b.g - 0.5) * 0.16 + rust * 0.34 + (spang - 0.5) * 0.10; m = 0.18 * (1.0 - rust); w = max(max(sm, vlap), max(wash, rust * 0.6));`],
    metal: [512, -0.002, 0.001, 1.0, `
      vec4 a = f0(u), b = f0(u * 2.0 + 0.37), d = f0(u * 6.0 + 0.15), g = f1(u); float cn = d.r * 0.50 + g.r * 0.32 + b.g * 0.36, chip = ss(0.765, 0.795, cn) * ss(0.45, 0.62, a.a), spot = ss(0.775, 0.810, a.g * 0.46 + d.b * 0.52 + (g.r - 0.5) * 0.1), s1 = ss(0.72, 0.78, f0(vec2(u.x + u.y * 2.0, u.y * 31.0 - u.x * 7.0)).a), s2 = ss(0.72, 0.78, f0(vec2(u.x * 27.0 + u.y * 5.0, u.y * 2.0) + 0.4).b), scr = max(s1 * ss(0.62, 0.70, b.r), s2 * ss(0.63, 0.71, b.b)) * 0.7; float rn = runs(u, 24.0, 0.35, 4.0, 0.14, 1.0) * ss(0.45, 0.65, a.a), bare = max(chip, spot);
      float v = 0.90 + 0.16 * (a.r - 0.5) + 0.14 * (b.a - 0.5) + 0.05 * (g.r - 0.5); v *= (1.0 - ss(0.52, 0.8, d.a) * 0.10) * (1.0 - rn * 0.14); c = vec3(0.30) * v; c += scr * 0.06 * (1.0 - bare); p = 1.0 - max(bare, rn * 0.5); h = (f4(u * 2.0).b - 0.5) * 0.0040 + (g.r - 0.5) * 0.00022 - scr * 0.00025 - bare * 0.0004 + bare * (g.r - 0.4) * 0.0012; r = 0.48 + (b.g - 0.5) * 0.18 + bare * 0.36 + rn * 0.14 - scr * 0.10; m = 0.08 + scr * 0.5 * (1.0 - bare); w = max(chip, max(scr * 0.6, rn * 0.4));`],
    dark: [512, -0.001, 0.001, 1.0, `
      vec4 a = f0(u), b = f0(u * 3.0 + 0.2), d = f0(u * 8.0 + 0.2), g = f1(u); float scr = ss(0.72, 0.78, f0(vec2(u.x + u.y * 2.0, u.y * 29.0 - u.x * 5.0)).a) * ss(0.52, 0.66, b.r), dust = ss(0.45, 0.8, b.g) * 0.6; float v = 0.84 + 0.24 * (a.r - 0.5) + 0.24 * (b.b - 0.5) + 0.16 * (g.r - 0.5) + 0.08; c = vec3(0.06, 0.06, 0.064) * v; c = mix(c, vec3(0.13, 0.115, 0.095), dust * 0.22) + scr * 0.05; h = (g.r - 0.5) * 0.0004 + (b.r - 0.5) * 0.0010 - scr * 0.0002; r = 0.50 + (b.a - 0.5) * 0.20 + dust * 0.20 - scr * 0.08; m = 0.10 + scr * 0.4; w = max(scr, dust * 0.5);`],
    rust: [512, -0.004, 0.003, 1.0, `
      vec4 a = f0(u), b = f0(u * 3.0 + 0.2), d = f0(u * 9.0 + 0.6), g = f1(u); float fl = ss(0.50, 0.56, b.r * 0.55 + d.g * 0.45), cr = ss(0.55, 0.75, f1(u * 2.0).b), t = b.g * 0.5 + d.r * 0.3 + g.r * 0.2; c = mix(vec3(0.115, 0.048, 0.024), vec3(0.265, 0.118, 0.045), ss(0.35, 0.62, t)); c = mix(c, vec3(0.36, 0.180, 0.070), ss(0.60, 0.72, t + (g.g - 0.5) * 0.12) * 0.6); c = mix(c, vec3(0.105, 0.085, 0.075), fl * ss(0.45, 0.65, a.g) * 0.75); c *= 0.82 + 0.40 * (a.r - 0.3) + 0.24 * (g.g - 0.5); c *= 1.0 - runs(u, 32.0, 0.4, 6.0, 0.3, 1.2) * 0.25;
      h = fl * 0.0014 + (d.b - 0.5) * 0.0040 + (g.r - 0.5) * 0.0022 + cr * 0.0008; r = 0.88 - fl * 0.14; m = 0.10 + fl * 0.12; w = 1.0 - fl;`],
    roof: [512, -0.004, 0.004, 1.0, `
      vec4 a = f0(u), b = f0(u * 3.0 + 0.2), d = f0(u * 7.0 + 0.6), g = f1(u); float sy = fract(u.y * 4.0 + (b.g - 0.5) * 0.03) * 1.0, seam = ss(0.010, 0.0, abs(sy - 0.02)), lap = ss(0.0, 0.02, sy) * ss(0.12, 0.05, sy), gv = f2(u * 3.0).a, tar = ss(0.58, 0.70, a.g + (d.r - 0.5) * 0.2), pud = ss(0.55, 0.72, a.b); float v = (0.70 + 0.55 * g.g * 0.7 + 0.35 * (g.r - 0.5) + 0.42 * (a.r - 0.5) + 0.2 * (b.b - 0.5)); v *= (1.0 - seam * 0.45) * (1.0 - tar * 0.30) * (1.0 - pud * 0.16); c = vec3(0.15, 0.140, 0.128) * v * mix(vec3(1.0), vec3(1.08, 0.98, 0.84), pud); c += step(0.93, g.g) * 0.07 * vec3(1.0, 0.95, 0.88);
      h = g.g * 0.0022 * (1.0 - tar * 0.6) + g.a * 0.0014 - seam * 0.004 + lap * 0.0016 + (b.r - 0.5) * 0.006; r = 0.95 - tar * 0.14; w = seam;`],
    paint: [512, -0.001, 0.001, 1.0, `
      vec4 a = f0(u), b = f0(u * 2.0 + 0.37), d = f0(u * 8.0 + 0.15), g = f1(u); float dust = ss(0.40, 0.85, b.r) * 0.5 + ss(0.5, 0.8, a.g) * 0.3, scr = ss(0.74, 0.79, f0(vec2(u.x + u.y, u.y * 33.0 - u.x * 5.0)).a) * ss(0.56, 0.70, b.b); float v = 1.0 - dust * 0.045 + 0.02 * (a.r - 0.5); c = vec3(0.85) * v * mix(vec3(1.0), vec3(1.0, 0.985, 0.95), dust); c -= scr * 0.05; p = 1.0 - ss(0.825, 0.85, d.r * 0.55 + g.r * 0.25 + b.g * 0.30) * 0.8; h = (f4(u).r - 0.5) * 0.0030 + (g.a - 0.5) * 0.00006 - scr * 0.00008; r = 0.26 + dust * 0.20 + (d.g - 0.5) * 0.06 + scr * 0.12; m = 0.0; w = max(scr, 1.0 - p);`],
    cloth: [512, -0.004, 0.004, 1.0, `
      vec4 a = f0(u), b = f0(u * 2.0 + 0.37), d = f0(u * 6.0 + 0.15), g = f1(u); vec2 th = u * 128.0 + (d.rg - 0.5) * 0.8; float wx = cos(th.x * 6.2831853), wy = cos(th.y * 6.2831853), ck = md(floor(th.x) + floor(th.y), 2.0), wv = mix(0.5 + 0.5 * wx, 0.5 + 0.5 * wy, ck), slub = f1(vec2(u.x * 1.0, u.y * 6.0)).r * 0.5 + f1(vec2(u.x * 6.0, u.y * 1.0) + 0.3).r * 0.5; float dirt = ss(0.48, 0.78, b.g); float v = 0.86 + 0.14 * (wv - 0.5) + 0.24 * (slub - 0.5) + 0.20 * (a.r - 0.5) + 0.10 * (g.g - 0.5); c = vec3(0.60, 0.58, 0.54) * v; c = mix(c, c * vec3(0.76, 0.68, 0.54), dirt * 0.45);
      h = wv * 0.0006 + (slub - 0.5) * 0.0008 + (b.r - 0.5) * 0.010 + (d.b - 0.5) * 0.0024; r = 0.95; w = dirt;`],
    city: [512, -0.35, 0.10, 0.6, `
      vec2 s = u * 8.0, id = floor(s), f = s - id; vec3 q = rnd(id.x, id.y, 111.0); vec4 a = f0(u), b = f0(u * 3.0), g = f1(u); vec2 z = abs(f - vec2(0.5, 0.53)); float win = step(z.x, 0.21) * step(z.y, 0.27), fr = win * (1.0 - step(z.x, 0.18) * step(z.y, 0.245)) + win * step(abs(z.x), 0.012), sill = step(abs(f.x - 0.5), 0.27) * step(abs(f.y - 0.235), 0.022), lint = step(abs(f.x - 0.5), 0.25) * step(abs(f.y - 0.825), 0.018), band = step(f.y, 0.045); float balc = step(0.72, q.y) * step(abs(f.x - 0.5), 0.34) * step(abs(f.y - 0.32), 0.10), shut = step(0.30, q.y) * step(q.y, 0.52) * step(abs(z.x - 0.27), 0.055) * step(z.y, 0.27);
      float rain = f0(vec2(u.x * 11.0, u.y * 1.0)).g; float v = 0.86 + 0.34 * (a.r - 0.5) + 0.24 * (b.g - 0.5) + 0.30 * (rain - 0.5) + 0.10 * (g.r - 0.5); c = vec3(0.38, 0.35, 0.32) * v; r = 0.92; float gl = q.x > 0.80 ? 0.22 : q.x > 0.55 ? 0.10 : 0.035; vec3 gc = vec3(gl * 1.04, gl, gl * 0.98) * (0.6 + 0.8 * ss(0.3, 0.75, f.y)); if (win > 0.5) { c = mix(gc, vec3(0.42, 0.40, 0.37), fr); r = mix(0.10, 0.7, fr); } c = mix(c, vec3(0.47, 0.44, 0.40), max(sill, max(lint, band * 0.6))); c = mix(c, vec3(0.16, 0.20, 0.19) * (0.7 + 0.5 * step(0.5, fract(f.y * 14.0))), shut); c = mix(c, vec3(0.13, 0.125, 0.12) * (0.55 + step(0.5, fract(f.x * 16.0))), balc); c *= 1.0 - 0.35 * ss(0.10, 0.0, 0.225 - f.y) * step(f.y, 0.225) * step(abs(f.x - 0.5), 0.27);
      h = win > 0.5 ? (fr > 0.5 ? -0.10 : -0.22) : (sill > 0.5 || lint > 0.5 ? 0.07 : band * 0.05); if (balc > 0.5) h = 0.06; w = win;`],
    lamp: [128, 0.0, 0.001, 1.0, 'c = vec3(0.8); r = 0.4;'],
    glassdark: [512, -0.001, 0.001, 1.0, `
      vec4 a = f0(u), b = f0(u * 2.0 + 0.37), d = f0(u * 6.0 + 0.15), g = f1(u); float wipe = f1(vec2(u.x * 3.0 + (a.r - 0.5) * 0.5, u.y * 2.0 + (a.g - 0.5) * 0.5)).b, dust = ss(0.45, 0.85, b.r) * 0.7, run = runs(u, 24.0, 0.5, 9.0, 0.4, 0.8) * 0.5; c = vec3(0.028, 0.034, 0.038) + vec3(0.085, 0.078, 0.066) * (dust * 0.35 + run * 0.22) * (0.6 + 0.8 * d.r); h = (f4(u).g - 0.5) * 0.0024; r = 0.045 + dust * 0.16 + run * 0.12 + ss(0.45, 0.65, wipe) * 0.05; w = dust;`]
  };
  // Painted / enamelled sets only fix their brightness (tint comes from vertex colours); a few targets are nudged warmer than level.js.
  const TARGET = { yard: [0.176, 0.157, 0.130], slabs: [0.205, 0.183, 0.150] };

  const BAKE = LIB + `uniform sampler2D tA, tH; uniform vec3 uTar; uniform vec2 uR; uniform float uK, uPass; layout(location = 0) out vec4 o0;
  vec3 enc(vec3 x){ return mix(x * 12.92, 1.055 * pow(max(x, 1e-6), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, x)); }
  float H(ivec2 p){ ivec2 s = ivec2(uSize); return texelFetch(tH, ivec2((p.x + s.x) % s.x, (p.y + s.y) % s.y), 0).r; }
  void main(){ ivec2 p = ivec2(gl_FragCoord.xy); if (uPass < 0.5) { vec4 a = texelFetch(tA, p, 0); vec3 mean = textureLod(tA, vec2(0.5), 16.0).rgb; o0 = vec4(enc(clamp(a.rgb * uTar / max(mean, 1e-4), 0.0, 1.0)), a.a); return; }
    float h = H(p), dx = (H(p + ivec2(1, 0)) - H(p - ivec2(1, 0))) * uK, dy = (H(p + ivec2(0, 1)) - H(p - ivec2(0, 1))) * uK; vec3 n = normalize(vec3(-dx, -dy, 1.0));
    o0 = vec4(n * 0.5 + 0.5, clamp((h - uR.x) / (uR.y - uR.x), 0.0, 1.0)); }`;
  const BAKE2 = LIB + `uniform sampler2D tA, tH; uniform float uM; layout(location = 0) out vec4 o0; // uM = metres per texel of the full-size map
  void main(){ vec2 u = gl_FragCoord.xy / uSize; vec4 q = textureLod(tH, u, 1.0); float h = q.r, c = 0.0, k = 0.0; vec2 px = 1.0 / uSize;
    for (int i = 0; i < 4; i++) { float L = 2.0 + float(i), s = exp2(L) * uM, b = 0.0; vec2 o = px * exp2(L - 1.0) * 0.5; b = 0.25 * (textureLod(tH, u + o, L).r + textureLod(tH, u - o, L).r + textureLod(tH, u + vec2(o.x, -o.y), L).r + textureLod(tH, u + vec2(-o.x, o.y), L).r); float d = (b - h) / s; c += max(d, 0.0); k += max(-d, 0.0); }
    o0 = vec4(exp(-c * 1.45), q.g, q.b, clamp(max(q.a, k * 0.8 - 0.05), 0.0, 1.0)); }`;
  const DETAIL = MAT + `vec4 a = f1(u), b = f1(u * 2.0 + 0.3), k = f3(u * 2.0), z = f0(u * 4.0); float pit = ss(0.30 * k.a, 0.12 * k.a, k.b) * step(0.35, k.a), v2 = f2(u * 2.0).a; h = a.r * 0.45 + b.r * 0.22 + z.r * 0.25 - pit * 0.38 + ss(0.45, 0.15, v2) * 0.16;
    float s1 = ss(0.79, 0.87, f4(vec2(u.x + u.y * 3.0, u.y * 23.0 - u.x * 5.0)).r) * ss(0.40, 0.60, z.g), s2 = ss(0.79, 0.87, f4(vec2(u.x * 21.0 + u.y * 4.0, u.y - u.x * 2.0) + 0.4).r) * ss(0.45, 0.62, z.b), sm = ss(0.42, 0.75, f0(u * 2.0 + 0.1).g); c = vec3(clamp(0.5 + (a.r - 0.5) * 0.7 + (a.g - 0.5) * 0.22 - pit * 0.25 + (b.a - 0.5) * 0.15, 0.0, 1.0), clamp(max(s1, s2) * 0.65 + sm * 0.45, 0.0, 1.0), 0.0);` + END;
  const DET2 = LIB + `uniform sampler2D tA, tH; layout(location = 0) out vec4 o0; void main(){ ivec2 p = ivec2(gl_FragCoord.xy), s = ivec2(uSize);
    #define H(x, y) texelFetch(tH, (p + ivec2(x, y) + s) % s, 0).r
    float dx = (H(1, 0) - H(-1, 0)) * 1.0 + (H(2, 0) - H(-2, 0)) * 0.7, dy = (H(0, 1) - H(0, -1)) * 1.0 + (H(0, 2) - H(0, -2)) * 0.7; vec3 n = normalize(vec3(-dx, -dy, 0.55)); vec4 a = texelFetch(tA, p, 0), m = textureLod(tA, vec2(0.5), 16.0); o0 = vec4(n.xy * 0.5 + 0.5, clamp(a.r + 0.5 - m.r, 0.0, 1.0), a.g); }`;

  // ------------------------------------------------------------------ texture objects
  const free = t => { t.onUpdate = null; t.image = { width: t.image.width, height: t.image.height, data: null }; }; // the pixels live on the GPU now
  function tex(data, w, h, srgb, aniso) {
    const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = aniso || 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; t.onUpdate = free;
    return t;
  }

  // ------------------------------------------------------------------ GPU baker
  let G = null;
  function start() {
    const c = document.createElement('canvas'); c.width = c.height = 4;
    const g = c.getContext('webgl2', { antialias: false, depth: false, alpha: false, powerPreference: 'high-performance' });
    if (!g || !(g.getExtension('EXT_color_buffer_float') || g.getExtension('EXT_color_buffer_half_float'))) return false;
    g.getExtension('KHR_parallel_shader_compile'); g.disable(g.DITHER); g.disable(g.BLEND); g.disable(g.DEPTH_TEST);
    const sh = (t, s) => { const o = g.createShader(t); g.shaderSource(o, s); g.compileShader(o); return o; };
    const vs = sh(g.VERTEX_SHADER, '#version 300 es\nvoid main(){ gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0); }');
    const prog = fs => { const p = g.createProgram(), f = sh(g.FRAGMENT_SHADER, fs); g.attachShader(p, vs); g.attachShader(p, f); g.linkProgram(p); return { p, f, u: null }; };
    G = { g, P: {}, rt: {} };
    FIELDS.forEach((f, i) => { G.P['F' + i] = prog(FLD + f); }); G.P.noise = prog(FLD + NOISE); G.P.bake = prog(BAKE); G.P.bake2 = prog(BAKE2);
    for (const k in M) G.P[k] = prog(MAT + M[k][4] + END); G.P.detail = prog(DETAIL); G.P.det2 = prog(DET2);
    return true;
  }
  function use(name, n) {
    const g = G.g, q = G.P[name];
    if (!q.u) {
      if (!g.getProgramParameter(q.p, g.LINK_STATUS)) throw new Error('texture shader ' + name + ': ' + (g.getShaderInfoLog(q.f) || g.getProgramInfoLog(q.p)));
      q.u = {}; for (let i = 0, n = g.getProgramParameter(q.p, g.ACTIVE_UNIFORMS); i < n; i++) { const a = g.getActiveUniform(q.p, i).name; q.u[a] = g.getUniformLocation(q.p, a); }
    }
    g.useProgram(q.p); g.uniform2f(q.u.uSize, n, n); return q.u;
  }
  // Cached render target (tag + size). kind: 0 = RGBA8, 1 = RGBA16F, 2 = RGBA16F with mipmaps.
  function target(key, n, kind) {
    const g = G.g, k = key + n; let t = G.rt[k];
    if (!t) {
      t = G.rt[k] = { f: g.createFramebuffer(), t: g.createTexture() }; g.activeTexture(g.TEXTURE7); g.bindTexture(g.TEXTURE_2D, t.t); g.texStorage2D(g.TEXTURE_2D, kind === 2 ? Math.log2(n) + 1 : 1, kind ? g.RGBA16F : g.RGBA8, n, n);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, kind === 2 ? g.LINEAR_MIPMAP_LINEAR : g.LINEAR); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR); g.bindFramebuffer(g.FRAMEBUFFER, t.f); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t.t, 0);
    }
    g.bindFramebuffer(g.FRAMEBUFFER, t.f); g.viewport(0, 0, n, n); return t.t;
  }
  const bind = (loc, i, x) => { const g = G.g; g.activeTexture(g.TEXTURE0 + i); g.bindTexture(g.TEXTURE_2D, x); if (loc) g.uniform1i(loc, i); };
  const tri = () => G.g.drawArrays(G.g.TRIANGLES, 0, 3);
  const mips = t => { const g = G.g; g.activeTexture(g.TEXTURE7); g.bindTexture(g.TEXTURE_2D, t); g.generateMipmap(g.TEXTURE_2D); };
  const read = n => { const g = G.g, d = new Uint8Array(n * n * 4); g.readPixels(0, 0, n, n, g.RGBA, g.UNSIGNED_BYTE, d); return d; };

  // Runs a surface program twice: colour + paint mask, then height + roughness + metalness + wear.
  function surface(name, n) {
    const u = use(name, n), r = []; for (let i = 0; i < 5; i++) bind(u['N' + i], i, G.F[i]);
    for (let i = 0; i < 2; i++) { r.push(target(i ? 'surf' : 'col', n, 2)); G.g.uniform1f(u.uPass, i); tri(); } r.forEach(mips); return r;
  }
  function prepare() {
    G.F = []; for (let i = 0; i < 5; i++) { const n = i === 4 ? 256 : 1024; G.F.push(target('F' + i, n, 1)); use('F' + i, n); tri(); }
    target('out', S, 0); use('noise', S); tri(); T.noise = tex(read(S), S, S, false, 4);
    const a = surface('detail', S); target('out', S, 0); const u = use('det2', S); bind(u.tA, 5, a[0]); bind(u.tH, 6, a[1]); tri(); T.detail = tex(read(S), S, S, false, 8);
  }
  function bake(name) {
    const d = M[name], n = d[0], hn = n >> 1, g = G.g, mt = BW.MATS[name], met = name === 'crate' ? 1.4 : mt.uv, a = surface(name, n), o = [];
    target('out', n, 0); let u = use('bake', n); bind(u.tA, 5, a[0]); bind(u.tH, 6, a[1]); g.uniform3fv(u.uTar, TARGET[name] || mt.alb); g.uniform2f(u.uR, d[1], d[2]); g.uniform1f(u.uK, d[3] * n / met * 0.5);
    for (let i = 0; i < 2; i++) { g.uniform1f(u.uPass, i); tri(); o.push(read(n)); }
    target('out', hn, 0); u = use('bake2', hn); bind(u.tH, 6, a[1]); g.uniform1f(u.uM, met / n); tri();
    T.sets[name] = { map: tex(o[0], n, n, true), normal: tex(o[1], n, n), orm: tex(read(hn), hn, hn) };
  }
  function finish() { const e = G && G.g.getExtension('WEBGL_lose_context'); if (e) e.loseContext(); G = null; }

  // ------------------------------------------------------------------ plain fallback without float render targets: flat colour plus noise
  const RO = { tile: 0.35, glassdark: 0.1, paint: 0.32, metal: 0.5, container: 0.55, corrug: 0.55, dark: 0.5, lamp: 0.4, woodfloor: 0.5 };
  const toS = l => 255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - 0.055);
  function plain(name) {
    const n = 128, a = BW.MATS[name].alb, m = new Uint8Array(n * n * 4), no = new Uint8Array(n * n * 4), o = new Uint8Array(n * n * 4), ro = (RO[name] || 0.88) * 255;
    for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i += 4) { const v = 0.75 + 0.35 * U.tileFbm(x / n, y / n, 4, 3, 5) + 0.15 * U.hash2(x, y, 5); for (let k = 0; k < 3; k++) m[i + k] = Math.min(255, toS(a[k] * v)); m[i + 3] = 255; no[i] = no[i + 1] = 128; no[i + 2] = no[i + 3] = 255; o[i] = 255; o[i + 1] = ro; }
    T.sets[name] = { map: tex(m, n, n, true), normal: tex(no, n, n), orm: tex(o, n, n) };
  }
  function plainNoise() {
    const F = T.field(), d = new Uint8Array(S2 * 4), e = new Uint8Array(4 * 16).fill(128); for (let i = 0; i < 64; i += 4) e[i + 3] = 0;
    for (let i = 0; i < S2; i++) { d[i * 4] = F.nA[i] * 255; d[i * 4 + 1] = F.nB[i] * 255; d[i * 4 + 2] = F.nC[i] * 255; d[i * 4 + 3] = F.nA[(i + 131200) % S2] * 255; }
    T.noise = tex(d, S, S, false, 4); T.detail = tex(e, 4, 4, false, 1);
  }

  T.jobs = function () {
    return [['noise', () => { if (start()) prepare(); else plainNoise(); }]].concat(Object.keys(M).map(k => [k, () => { if (G) bake(k); else plain(k); }]), [['grime', finish]]);
  };

  // ------------------------------------------------------------------ CPU noise fields for anybody who needs numbers (built on first use)
  let FLDS = null;
  T.field = function () {
    if (FLDS) return FLDS;
    const field = (n, oct, seed) => {
      const a = new Float32Array(S2); let i = 0, lo = 9, hi = -9;
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const v = U.tileFbm(x / S, y / S, n, oct, seed); a[i++] = v; if (v < lo) lo = v; if (v > hi) hi = v; }
      for (i = 0; i < S2; i++) a[i] = (a[i] - lo) / (hi - lo); return a;
    };
    const nA = field(3, 5, 11), nB = field(8, 4, 23), nC = field(24, 3, 37), nG = new Float32Array(S2), nW = new Float32Array(S2), nE = new Float32Array(S2), n = 9;
    for (let i = 0; i < S2; i++) nG[i] = U.hash2(i % S, (i / S) | 0, 5);
    for (let y = 0, k = 0; y < S; y++) for (let x = 0; x < S; x++, k++) { // nW = nearest feature distance, nE = distance between the two nearest (cell edges)
      const u = x / S * n + (nB[k] - 0.5) * 0.55, v = y / S * n + (nB[(k + 60000) % S2] - 0.5) * 0.55, cx = Math.floor(u), cy = Math.floor(v); let d1 = 9, d2 = 9;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const a = (cx + i + n) % n, b = (cy + j + n) % n, d = Math.hypot(cx + i + U.hash2(a, b, 71) - u, cy + j + U.hash2(a, b, 72) - v); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
      nW[k] = d1; nE[k] = d2 - d1;
    }
    return FLDS = { nA, nB, nC, nG, nW, nE, S };
  };

  // ------------------------------------------------------------------ canvas helpers for lettering, decals, atlases
  T.canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  T.canvasTex = function (c, o) {
    const t = new THREE.CanvasTexture(c); t.colorSpace = o && o.linear ? THREE.NoColorSpace : THREE.SRGBColorSpace; t.anisotropy = 8;
    if (o && o.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
  };
  T.speckle = function (g, w, h, n, col, a, r) { g.fillStyle = col; for (let i = 0; i < n; i++) { g.globalAlpha = Math.random() * a; g.beginPath(); g.arc(Math.random() * w, Math.random() * h, Math.random() * r + 0.3, 0, 7); g.fill(); } g.globalAlpha = 1; };
})(globalThis.BW = globalThis.BW || {});
