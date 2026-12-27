// Visual effects: ray-marched flipbooks, lit soft particles, HDR sparks, tracers, debris physics, decals, explosions,
// smoke screens, ambient life and the strike-jet / attack-drone models. Everything is generated at load time.
(function (BW) {
  'use strict';
  const U = BW.U, PI = Math.PI, TAU = PI * 2, SUN = BW.SUN, R01 = Math.random;
  const rr = (a, b) => a + R01() * (b - a), rs = a => (R01() * 2 - 1) * a;
  const v3 = a => `vec3(${a.map(v => v.toFixed(5)).join(',')})`;

  // ================================================================== procedural textures (rendered once on the GPU)
  // Loop bounds come in as uniforms on purpose: it keeps the D3D shader compiler from unrolling everything for seconds.
  const NOISE3 = `uniform sampler3D uN; uniform ivec4 uI;
    vec4 n34(vec3 p){ vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return textureLod(uN, (i + f + 0.5) / 32.0, 0.0); }
    float n3(vec3 p){ return n34(p).r; }
    float fbm(vec3 p, int o){ float a = 0.5, s = 0.0, m = 0.0; for (int i = 0; i < o; i++) { s += a * n34(p).r; m += a; p = p * 2.03 + 17.31; a *= 0.5; } return s / m; }`;
  // 8 x 8 frames of 256 px. Rows 0-3: drifting smoke, rows 4-7: billowing fireball. Two targets hold light arriving from
  // six directions (right, up, viewer | left, down, behind), opacity and heat, so sprites can be relit from any side.
  const PUFF = `float T; bool FIRE;
    float dens(vec3 p, int oct, out float heat) {
      float r = length(p); heat = 0.0; if (r > 0.97) return 0.0; float edge = smoothstep(0.97, 0.80, r);
      vec3 q = FIRE ? p * (1.85 - 0.55 * T) + vec3(5.0, 2.0 - T * 1.5, 9.0 + T * 1.3) : p * (2.35 - 0.55 * T) + vec3(3.1, 7.7 - T * 1.5, 1.3 + T * 0.9);
      q += (n34(q * 0.75 + 3.0).rgb - 0.5) * (FIRE ? 0.75 : 0.55); float a = 0.5, s = 0.0, m = 0.0;
      for (int i = 0; i < oct; i++) { float n = n34(q).r; s += a * (FIRE ? min(abs(2.0 * n - 1.0) * 1.5, 1.0) : mix(n, 1.0 - abs(2.0 * n - 1.0), 0.45)); m += a; q = q * 2.05 + 11.7; a *= 0.51; } s /= m;
      if (FIRE) { float R = mix(0.52, 0.70, 1.0 - (1.0 - T) * (1.0 - T)), d = R - r + (s - 0.50) * mix(0.62, 0.80, T); heat = smoothstep(-0.10, 0.34, R - r + (s - 0.5) * 0.18); return smoothstep(0.0, 0.05 + 0.10 * T, d) * edge; }
      float d = mix(0.60, 0.70, sqrt(T)) - r + (s - 0.55) * mix(1.15, 1.75, T); return smoothstep(0.0, mix(0.26, 0.42, T), d) * edge * mix(1.0, 0.62, T);
    }`;
  const HEAD = `precision highp float; precision highp int; precision highp sampler3D; layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1;\n`;
  // light volumes: every frame owns 32 slices of 32 x 32 texels
  const LIGHT_FS = `${HEAD}${NOISE3}${PUFF}
    void main() {
      vec2 g = gl_FragCoord.xy; ivec2 c = ivec2(floor(g / vec2(256.0, 128.0))), sl = ivec2(floor(mod(g, vec2(256.0, 128.0)) / 32.0)); T = float(c.x + (c.y % 4) * 8) / 31.0; FIRE = c.y >= 4;
      vec3 p = (vec3(mod(g, 32.0), float(sl.x + sl.y * 8) + 0.5) / 32.0) * 2.0 - 1.0; vec3 L[2]; L[0] = vec3(1.0); L[1] = vec3(1.0); float k = FIRE ? 9.0 : 5.5, h;
      if (length(p) < 1.1) for (int i = 0; i < uI.x; i++) { vec3 d = vec3(0.0); int ax = i % 3; d[ax] = i < 3 ? 1.0 : -1.0; float s = 0.0, t = 0.06, w = 0.09; for (int j = 0; j < uI.y; j++) { s += dens(p + d * t, uI.z, h) * w; t += w * 1.15; w *= 1.5; } float v = 0.72 * exp(-k * s) + 0.28 * exp(-0.22 * k * s); if (i < 3) L[0][ax] = v; else L[1][ax] = v; }
      o0 = vec4(sqrt(L[0]), 1.0); o1 = vec4(sqrt(L[1]), 1.0);
    }`;
  const BOOK_FS = `${HEAD}${NOISE3} uniform sampler2D uA, uB; ${PUFF}
    void main() {
      vec2 t = gl_FragCoord.xy / 256.0; ivec2 c = ivec2(floor(t)); vec2 u = fract(t) * 2.0 - 1.0; int f = c.x + (c.y % 4) * 8; FIRE = c.y >= 4; T = float(f) / 31.0;
      vec3 A = vec3(0.0), B = vec3(0.0); float al = 0.0, he = 0.0, w = 0.0, st = 2.0 / float(uI.x), sg = FIRE ? 26.0 : 8.5; vec2 org = vec2(c) * vec2(256.0, 128.0), xy = clamp((u * 0.5 + 0.5) * 32.0, 0.5, 31.5);
      float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      if (dot(u, u) < 0.95) for (int i = 0; i < uI.x; i++) {
        vec3 p = vec3(u, 1.0 - (float(i) + j) * st); float h, d = dens(p, uI.y, h);
        if (d > 0.004 && al < 0.985) { float a = (1.0 - exp(-d * sg * st)) * (1.0 - al), z = clamp((p.z * 0.5 + 0.5) * 32.0 - 0.5, 0.0, 31.0), z0 = floor(z), z1 = min(z0 + 1.0, 31.0); vec2 q0 = (org + vec2(mod(z0, 8.0), floor(z0 / 8.0)) * 32.0 + xy) / vec2(2048.0, 1024.0), q1 = (org + vec2(mod(z1, 8.0), floor(z1 / 8.0)) * 32.0 + xy) / vec2(2048.0, 1024.0);
          vec3 la = mix(textureLod(uA, q0, 0.0).rgb, textureLod(uA, q1, 0.0).rgb, z - z0), lb = mix(textureLod(uB, q0, 0.0).rgb, textureLod(uB, q1, 0.0).rgb, z - z0); A += a * la * la; B += a * lb * lb; he += a * h; w += a; al += a; }
      }
      float iw = 1.0 / max(w, 1e-4); vec3 ga = w > 1e-4 ? A * iw : vec3(0.7), gb = w > 1e-4 ? B * iw : vec3(0.7);
      o0 = vec4(sqrt(ga), al); o1 = vec4(sqrt(gb), w > 1e-4 ? he * iw : 0.0);
    }`;
  // 4 x 4 decals of 256 px: height field -> normal + albedo + coverage + roughness + metalness.
  const DECAL_FS = `${HEAD}${NOISE3} int K; float seed; vec3 col; float al, ro, me;
    float cr(float x, float w){ return smoothstep(w, 0.0, abs(x)); }
    float H(vec2 p) {
      float r = length(p), a = atan(p.y, p.x), h = 0.0; vec3 s3 = vec3(p * 3.0, seed); float nb = fbm(s3 * 1.3, 4), nf = fbm(s3 * 5.0 + 9.0, 3); vec2 ad = r > 1e-4 ? p / r : vec2(1.0, 0.0); float na = fbm(vec3(ad * 1.6, seed + 4.0), 3), ns = n3(vec3(ad * 4.5, seed * 2.0));
      col = vec3(0.0); al = 0.0; ro = 0.9; me = 0.0;
      if (K <= 3) {                                                    // masonry / plaster crater
        bool pl = K == 3; float R = (pl ? 0.50 : 0.36) + (na - 0.5) * 0.55 + (nb - 0.5) * 0.20, core = 0.105 + (ns - 0.5) * 0.05; float in1 = smoothstep(R, R - 0.045, r), hole = smoothstep(core + 0.035, core - 0.03, r);
        float bowl = in1 * (0.55 + 0.45 * smoothstep(R, 0.05, r)); h = -bowl * 0.55 - hole * 0.9 + in1 * (nf - 0.5) * 0.42 + in1 * (nb - 0.5) * 0.35;
        float rad = 0.0; for (int i = 0; i < uI.x; i++) { float an = seed * 7.0 + float(i) * 1.7 + n3(vec3(float(i), seed, 2.0)) * 1.4; float dd = sin(a - an + (nb - 0.5) * 0.7) * r; rad = max(rad, cr(dd, 0.012) * step(0.0, cos(a - an)) * smoothstep(0.78, 0.40, r) * step(R * 0.9, r)); } h -= rad * 0.25;
        vec3 dust = pl ? vec3(0.60, 0.57, 0.52) : vec3(0.40, 0.375, 0.34); col = mix(dust * (0.72 + nf * 0.5), vec3(0.035, 0.032, 0.03), clamp(hole * 1.05 + smoothstep(0.20, 0.08, r) * 0.45, 0.0, 1.0)); col = mix(col, vec3(0.05), rad * (1.0 - in1));
        al = max(in1 * (pl ? 0.92 : 0.80), max(hole, rad * 0.8)); float halo = smoothstep(0.95, 0.25, r + (nb - 0.5) * 0.5) * 0.26; if (halo > al) { col = mix(vec3(0.10, 0.095, 0.09), dust * 0.8, 0.45); } al = max(al, halo); ro = 0.95;
      } else if (K <= 5) {                                             // sheet metal puncture
        float core = 0.150 + (ns - 0.5) * 0.06, rim = 0.255 + (na - 0.5) * 0.10, pc = 0.40 + (na - 0.5) * 0.34 + (nb - 0.5) * 0.2; float hole = smoothstep(core + 0.02, core - 0.02, r); float ring = smoothstep(rim, rim - 0.05, r), chip = smoothstep(pc, pc - 0.03, r);
        h = -smoothstep(0.85, 0.12, r) * 0.85 + exp(-pow((r - core - 0.05) / 0.045, 2.0)) * (0.42 + 0.2 * ns) - hole * 1.3 + ring * (ns - 0.5) * 0.3;
        col = mix(vec3(0.16, 0.155, 0.15), vec3(0.62, 0.60, 0.57), ring) * (0.75 + nf * 0.5); col = mix(col, vec3(0.006), hole); al = max(chip * 0.92, hole); float halo = smoothstep(0.92, 0.30, r + (nb - 0.5) * 0.4) * 0.42; if (halo > al) col = vec3(0.035); al = max(al, halo); me = chip * (1.0 - hole) * 0.9; ro = mix(0.55, 0.30, ring) + hole * 0.5;
      } else if (K <= 7) {                                             // splintered wood, grain along x
        vec2 q = vec2(p.x * 0.42, p.y); float g = n3(vec3(p.y * 17.0, p.x * 1.2, seed)), g2 = n3(vec3(p.y * 34.0, p.x * 2.0, seed + 3.0)); float rq = length(q), R = 0.215 + (g - 0.5) * 0.34 + (g2 - 0.5) * 0.12, in1 = smoothstep(R, R - 0.03, rq); float core = 0.10 + (ns - 0.5) * 0.05, hole = smoothstep(core + 0.03, core - 0.02, length(p * vec2(0.8, 1.0)));
        h = in1 * ((g - 0.5) * 1.1 + (g2 - 0.5) * 0.5 - 0.25) - hole * 1.1; col = mix(vec3(0.50, 0.33, 0.17), vec3(0.24, 0.13, 0.06), g2) * (0.7 + g * 0.6); col = mix(col, vec3(0.012, 0.008, 0.006), hole); al = max(in1 * 0.95, hole); float halo = smoothstep(0.7, 0.15, rq + (nb - 0.5) * 0.3) * 0.35 * smoothstep(0.95, 0.6, abs(p.x)); if (halo > al) col = vec3(0.05, 0.03, 0.018); al = max(al, halo); ro = 0.85;
      } else if (K == 8 || K == 9) {                                   // cracked glass / ceramic
        bool gl = K == 8; float rad = 0.0; for (int i = 0; i < uI.y; i++) { float an = float(i) * 0.571 + n3(vec3(float(i) * 1.7, seed, 5.0)) * 0.55; float le = 0.35 + 0.6 * n3(vec3(float(i) * 2.3, seed, 8.0)); float dd = sin(a - an + (nb - 0.5) * 0.25) * r; rad = max(rad, cr(dd, 0.010 + 0.012 * (1.0 - r)) * step(0.0, cos(a - an)) * smoothstep(le, le - 0.2, r)); }
        float k1 = cr(r - 0.27 - (na - 0.5) * 0.2, 0.012) * step(0.42, ns), k2 = cr(r - 0.46 - (na - 0.5) * 0.25, 0.010) * step(0.55, n3(vec3(ad * 3.0, seed + 6.0))); float ln = max(rad, max(k1, k2)); float R = (gl ? 0.17 : 0.30) + (na - 0.5) * 0.25, in1 = smoothstep(R, R - 0.03, r), hole = smoothstep(0.085, 0.05, r);
        h = -in1 * 0.5 - hole * 0.6 - ln * 0.4 + in1 * (nf - 0.5) * 0.6; col = gl ? vec3(0.62, 0.68, 0.70) : mix(vec3(0.05), vec3(0.55, 0.50, 0.44) * (0.7 + nf * 0.5), in1); col = mix(col, vec3(0.01), hole); al = max(max(ln * (gl ? 0.85 : 0.75), in1 * (gl ? 0.55 : 0.95)), hole); ro = 0.45;
      } else if (K <= 11) {                                            // scorch
        float st = fbm(vec3(ad * 3.2, seed) + vec3(0.0, 0.0, r * 0.7), 4), R = 0.62 + (st - 0.5) * 1.15; float k = smoothstep(R, R * 0.18, r + (nb - 0.5) * 0.35); al = clamp(k * 1.25, 0.0, 1.0) * (0.72 + 0.5 * (nf - 0.4)); al *= smoothstep(0.98, 0.80, r); al = min(al, 0.93);
        col = mix(vec3(0.045, 0.036, 0.028), vec3(0.009, 0.008, 0.008), smoothstep(0.5, 0.1, r)); col += vec3(0.10, 0.09, 0.08) * smoothstep(0.62, 0.8, nf) * smoothstep(0.35, 0.0, r); h = -smoothstep(0.42, 0.0, r + (nb - 0.5) * 0.3) * 0.5 + (nf - 0.5) * 0.35 * k; ro = 0.96;
      } else if (K <= 14) {                                            // blood
        float body = 0.0; vec2 q = p + (vec2(nb, n3(s3 * 1.3 + 5.0)) - 0.5) * 0.10; body = smoothstep(0.30, 0.26, length(q * (K == 14 ? vec2(1.4, 1.0) : vec2(1.0))) + (na - 0.5) * 0.42);
        for (int i = 0; i < uI.z; i++) { float f = float(i), h1 = n3(vec3(f * 3.17, seed, 1.0)), h2 = n3(vec3(f * 1.71, seed, 7.0)), h3 = n3(vec3(f * 2.33, seed, 13.0)); float an = f * 2.39996 + h3 * 2.0, d = 0.22 + (h1 - 0.15) * 0.95; vec2 c = vec2(cos(an), sin(an)) * d; if (K == 14) c.y -= 0.1; vec2 e = p - c; vec2 ax = vec2(cos(an), sin(an)); float x = dot(e, ax), y = dot(e, vec2(-ax.y, ax.x)); float sz = 0.012 + 0.052 * h2 * h2 * (1.3 - d); body = max(body, smoothstep(sz, sz * 0.72, length(vec2(x * (0.55 - 0.2 * h3), y)))); }
        if (K == 14) for (int i = 0; i < uI.w; i++) { float f = float(i), x0 = (n3(vec3(f * 2.1, seed, 3.0)) - 0.5) * 0.55, le = 0.35 + n3(vec3(f * 4.1, seed, 9.0)) * 0.6; float w = 0.016 + 0.008 * smoothstep(-le + 0.1, -le, p.y); body = max(body, smoothstep(w, w * 0.6, abs(p.x - x0 - (n3(vec3(p.y * 3.0, f, seed)) - 0.5) * 0.03)) * step(p.y, 0.05) * smoothstep(-le - 0.02, -le + 0.01, p.y)); }
        body *= smoothstep(0.98, 0.90, max(abs(p.x), abs(p.y))); al = body * (0.95 + 0.05 * nf); col = mix(vec3(0.090, 0.0025, 0.0025), vec3(0.036, 0.0012, 0.0014), nb); h = body * 0.30; ro = 0.42 + nf * 0.25;
      } else { float R = 0.55 + (na - 0.5) * 0.4, k = smoothstep(R, 0.05, r); h = -k * 0.8 + (nf - 0.5) * 0.2 * k; al = k * 0.5; col = vec3(0.09, 0.07, 0.05); }
      return h;
    }
    void main() {
      vec2 t = gl_FragCoord.xy / 256.0; ivec2 c = ivec2(floor(t)); K = c.x + c.y * 4; seed = float(K) * 3.7 + 1.3; vec2 p = (fract(t) * 2.0 - 1.0) * 1.02; float h = H(p); if (max(abs(p.x), abs(p.y)) > 0.985) al = 0.0; o0 = vec4(sqrt(col), al); o1 = vec4(h, ro, me, 1.0);
    }`;
  const DECAL2_FS = `${HEAD} uniform sampler2D uA, uB; uniform ivec4 uI;
    void main() { ivec2 c = ivec2(gl_FragCoord.xy), t0 = (c / 256) * 256, t1 = t0 + 255; vec4 b = texelFetch(uB, c, 0); float hx = texelFetch(uB, min(c + ivec2(1, 0), t1), 0).r - texelFetch(uB, max(c - ivec2(1, 0), t0), 0).r, hy = texelFetch(uB, min(c + ivec2(0, 1), t1), 0).r - texelFetch(uB, max(c - ivec2(0, 1), t0), 0).r; vec3 n = normalize(vec3(-hx, -hy, 0.115)); o0 = texelFetch(uA, c, 0); o1 = vec4(n.xy * 0.5 + 0.5, b.g, b.b); }`;

  function noise3() { const d = new Uint8Array(32768 * 4), r = U.rng(4711); for (let i = 0; i < d.length; i++) d[i] = r() * 256; const t = new THREE.Data3DTexture(d, 32, 32, 32); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return t; }
  let _qs = null;
  function renderAtlas(r, fs, w, h, rows, un, o) {
    const rt = new THREE.WebGLRenderTarget(w, h, Object.assign({ count: 2, depthBuffer: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 4 }, o));
    const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, blending: THREE.NoBlending, uniforms: un, vertexShader: 'precision highp float; in vec3 position; void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: fs });
    if (!_qs) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); const q = new THREE.Mesh(g, m); q.frustumCulled = false; const s = new THREE.Scene(); s.add(q); _qs = { q, s, c: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) }; }
    _qs.q.material = m; rt.scissorTest = true; for (let i = 0; i < rows; i++) { rt.scissor.set(0, h / rows * i, w, h / rows); r.setRenderTarget(rt); r.render(_qs.s, _qs.c); } r.setRenderTarget(null); m.dispose(); return rt;
  }
  function bakeTextures(r) {
    const n3 = { value: noise3() }, iv = (a, b, c, d) => ({ value: new THREE.Vector4(a, b, c, d) }), raw = { generateMipmaps: false, minFilter: THREE.LinearFilter, anisotropy: 1 };
    const lv = renderAtlas(r, LIGHT_FS, 2048, 1024, 2, { uN: n3, uI: iv(6, 4, 3, 0) }, raw); const book = renderAtlas(r, BOOK_FS, 2048, 2048, 4, { uN: n3, uI: iv(28, 5, 0, 0), uA: { value: lv.textures[0] }, uB: { value: lv.textures[1] } }); lv.dispose();
    const d0 = renderAtlas(r, DECAL_FS, 1024, 1024, 1, { uN: n3, uI: iv(4, 11, 26, 5) }, Object.assign({ type: THREE.HalfFloatType }, raw)); const dec = renderAtlas(r, DECAL2_FS, 1024, 1024, 1, { uA: { value: d0.textures[0] }, uB: { value: d0.textures[1] }, uI: iv(0, 0, 0, 0) }); d0.dispose(); n3.value.dispose(); return { book, dec };
  }

  // ================================================================== shader snippets shared by the particle materials
  const SUN_E = v3(SUN.col.map(c => c * SUN.power / PI)), SD = v3(SUN.dir);
  const COMMON_VS = `uniform mat4 uPrevVP; uniform float uFogD; ${BW.FOG_GLSL}
    void fogAt(vec3 p, out vec3 add, out float mul){ vec3 ray = p - cameraPosition; float d = length(ray); add = bwFog(vec3(0.0), ray, d, uFogD); mul = bwFog(vec3(1.0), ray, d, uFogD).g - add.g; }`;
  // Transmittance between the camera and a point through the (up to four) nearest smoke-screen cores: hides particles inside or behind a cloud.
  const CORE_GLSL = `uniform vec4 uOc[4], uOr[4];
    float coreT(vec3 p){ float s = 0.0; vec3 d = p - cameraPosition; float L = length(d); for (int i = 0; i < 4; i++) { if (uOc[i].w <= 0.0) continue; vec3 o = (cameraPosition - uOc[i].xyz) / uOr[i].xyz, v = d / uOr[i].xyz; float A = dot(v, v), B = dot(o, v), C = dot(o, o) - 1.0, q = B * B - A * C; if (q <= 0.0 || A < 1e-8) continue; q = sqrt(q); float a = max(0.0, (-B - q) / A), b = min(1.0, (-B + q) / A); if (b > a) s += (-C * (b - a) - B * (b * b - a * a) - A * (b * b * b - a * a * a) / 3.0) * L * uOc[i].w; } return exp(-s); }\n`;
  // Shadow-map lookup lives in the fragment stage (D3D vertex shaders cannot do comparison sampling).
  const SHADOW_FS = `uniform mat4 uShM; uniform sampler2DShadow uSh; uniform float uShOn;
    float sunVis(vec3 p){ if (uShOn < 0.5) return 0.8; vec4 s = uShM * vec4(p, 1.0); s.xyz /= s.w; if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0 || s.z > 1.0) return 1.0; return textureLod(uSh, vec3(s.xy, s.z - 0.0006), 0.0); }\n`;
  const DEPTH_FS = `uniform highp sampler2D uDepth; uniform vec3 uDP; // near, far, enabled
    float sceneZ(vec4 pv){ vec2 u = pv.xy / pv.w * 0.5 + 0.5; if (uDP.z < 0.5 || u.x < 0.0 || u.x > 1.0 || u.y < 0.0 || u.y > 1.0) return 1e5; float d = texture2D(uDepth, u).r; return uDP.x * uDP.y / (uDP.y - d * (uDP.y - uDP.x)); }`;
  const PREMUL = { transparent: true, depthWrite: false, fog: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };

  const SOFT_VS = `attribute vec4 i0, i1, i2, i3, i4; varying vec2 vQ; varying vec4 vC; varying vec4 vUV; varying vec4 vK; varying vec3 vL, vA, vP, vFa; varying vec4 vPv; varying vec4 vM; varying vec3 vW0, vW1; ${COMMON_VS} ${CORE_GLSL}
    uniform vec4 uL0, uL1; uniform vec3 uC0, uC1; uniform float uIn;
    vec3 pl(vec4 l, vec3 c, vec3 p, vec3 fwd){ vec3 d = l.xyz - p; float q = dot(d, d), w = clamp(1.0 - q / (l.w * l.w + 1e-4), 0.0, 1.0); return c * (w * w / (q + 0.25 + 0.03 * l.w * l.w)); }
    void main(){
      vec3 c = i0.xyz; float s = i0.w; vec3 to = cameraPosition - c; float dist = max(length(to), 1e-3); vec3 f = to / dist; vec3 cu = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
      vec3 rt = normalize(cross(cu, f)), up = cross(f, rt); vec2 q = position.xy; float len = 1.0;
      vec3 a = i4.xyz - f * dot(i4.xyz, f); float al = length(a);
      if (al > 1e-3) { up = a / al; rt = cross(up, f); len = 1.0 + al; } else { float cs = cos(i2.x), sn = sin(i2.x); vec3 r2 = rt * cs + up * sn; up = up * cs - rt * sn; rt = r2; }
      vec3 P = c + (rt * q.x + up * q.y * len) * s; float fl = i4.w;
      float bk = floor(i2.y / 32.0 + 0.001), fr = i2.y - bk * 32.0, f0 = floor(fr), f1 = min(f0 + 1.0, 31.0); float row = bk > 0.5 && bk < 1.5 ? 4.0 : 0.0; vec2 t = (vec2(q.x * fl, q.y) * 0.5 + 0.5) * 0.992 + 0.004;
      vUV = vec4((vec2(mod(f0, 8.0), row + floor(f0 / 8.0)) + t) / 8.0, (vec2(mod(f1, 8.0), row + floor(f1 / 8.0)) + t) / 8.0); vK = vec4(fr - f0, bk, i2.z, i2.w); vQ = q; vC = i1;
      vL = vec3(dot(${SD}, rt) * fl, dot(${SD}, up), dot(${SD}, f));
      vW0 = mix(c, P, 0.85) + ${SD} * s * 0.25; vW1 = f * s * 0.55; float ph = pow(max(-dot(f, ${SD}), 0.0), 5.0);
      vA = i3.rgb / ${PI.toFixed(5)}; vM = vec4(i3.w, ph, s, dist); vP = (pl(uL0, uC0, mix(c, P, 0.5), f) + pl(uL1, uC1, mix(c, P, 0.5), f)) / ${PI.toFixed(5)};
      float fm; fogAt(P, vFa, fm); vP *= 1.0; vC.a = i1.a * smoothstep(mix(0.22, 0.80, uIn), mix(0.75, 1.70, uIn), dist / s) * coreT(mix(c, cameraPosition, min(s * 0.6 / dist, 0.5))); vPv = uPrevVP * vec4(P, 1.0); vM.w = fm;
      vec4 mv = viewMatrix * vec4(P, 1.0); gl_Position = projectionMatrix * mv; float pz = mv.z + min(s * 0.45, dist * 0.35); if (-mv.z > 0.1 && pz < -0.1) { gl_Position.z = (projectionMatrix[2][2] * pz + projectionMatrix[3][2]) / -pz * gl_Position.w; } if (vC.a <= 0.003) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    }`;
  const FIRE_GLSL = `vec3 fireCol(float t){ t = clamp(t, 0.0, 1.35); vec3 c = mix(vec3(1.0, 0.10, 0.008), vec3(1.0, 0.30, 0.045), smoothstep(0.10, 0.70, t)); c = mix(c, vec3(1.0, 0.52, 0.17), smoothstep(0.70, 1.3, t)); return c * t * t * (2.0 + 8.5 * t); }`;
  const SOFT_FS = `uniform sampler2D uT0, uT1, uNoise; uniform float uNear; varying vec2 vQ; varying vec4 vC; varying vec4 vUV; varying vec4 vK; varying vec3 vL, vA, vP, vFa; varying vec4 vPv; varying vec4 vM; varying vec3 vW0, vW1; ${DEPTH_FS} ${SHADOW_FS} ${FIRE_GLSL}
    void main(){
      float z = vPv.w, al, ex = 0.0; vec3 lit; float jt = fract(52.9829189 * fract(dot(gl_FragCoord.xy + vK.w * 7.0 + vM.z * 31.0, vec2(0.06711056, 0.00583715)))); float sv = vK.y > 2.5 ? sunVis(vW0) : vK.y > 1.5 ? 0.0 : (sunVis(vW0 + vW1 * (jt * 0.4 + 0.35)) + sunVis(vW0 + vW1 * (jt * 0.4 - 0.15)) + sunVis(vW0 + vW1 * (jt * 0.4 - 0.65))) / 3.0; sv *= vM.x;
      if (vK.y > 2.5) { // solid droplets and grit
        float r = dot(vQ, vQ); al = smoothstep(1.0, 0.55, r) * vC.a; if (al < 0.01) discard; vec3 n = normalize(vec3(vQ, sqrt(max(1.0 - r, 0.0)) + 0.2)); lit = vC.rgb * (${SUN_E} * sv * max(dot(n, vL) * 0.8 + 0.2, 0.0) + vA * (0.9 + 0.4 * n.y) + vP);
      } else {
        vec4 a = mix(texture2D(uT0, vUV.xy), texture2D(uT0, vUV.zw), vK.x), b = mix(texture2D(uT1, vUV.xy), texture2D(uT1, vUV.zw), vK.x); al = a.a;
        float n = texture2D(uNoise, vUV.xy * 3.1 + vM.z).b * 0.6 + texture2D(uNoise, vUV.xy * 7.3 - vM.z).b * 0.4; float e = vK.w * 1.25; al *= smoothstep(e - 0.30, e + 0.12, al + (n - 0.5) * (0.42 + 0.35 * vK.w)); if (al * vC.a < 0.004) discard;
        vec3 A = a.rgb * a.rgb, B = b.rgb * b.rgb; vec3 l = normalize(vL), l2 = l * l; float S = l2.x * (l.x > 0.0 ? A.r : B.r) + l2.y * (l.y > 0.0 ? A.g : B.g) + l2.z * (l.z > 0.0 ? A.b : B.b);
        float am = (A.g * 1.7 + (A.r + B.r) * 0.75 + A.b * 0.9 + B.g * 0.35 + B.b * 0.3) / 4.4; float ph = vM.y * (1.0 - al * 0.75);
        lit = vC.rgb * (${SUN_E} * sv * (S * (0.92 + 0.35 * vC.rgb) + ph * 0.95 * mix(0.4, 1.0, S)) + vA * (0.55 + 0.75 * am) + vP * (0.35 + 0.65 * A.b));
        if (vK.y > 1.5) { float h = smoothstep(0.02, 0.9, al) * vK.z * (0.55 + 0.75 * n); lit = fireCol(h * 0.92) * 0.50; ex = 0.70; al = min(al * 1.6, 1.0); }
        else if (vK.y > 0.5) { float h = vK.z * (0.05 + 1.12 * b.a) * (0.80 + 0.40 * n); lit = lit * (1.0 - 0.6 * smoothstep(0.2, 0.7, h)) + fireCol(h); }
      }
      if (uDP.z > 0.5) { float th = clamp(vM.z * 0.55, 0.03, 1.6); al *= vK.y > 2.5 ? 1.0 : smoothstep(0.0, 1.0, (sceneZ(vPv) - z + th * 0.35) / th); }
      al *= smoothstep(uNear, uNear + min(vM.z * 0.9, 0.9), z); al *= vC.a; gl_FragColor = vec4((lit * vM.w + vFa) * al, al * (1.0 - ex));
    }`;

  const SPARK_VS = `attribute vec4 i0, i1, i2, i3, i4; uniform float uTime, uPix; varying vec4 vS; varying vec4 vCo; ${COMMON_VS} ${CORE_GLSL}
    vec3 pos(float t){ float k = i3.x, f = k > 0.01 ? (1.0 - exp(-k * t)) / k : t; vec3 p = i0.xyz + i1.xyz * f; float g = i3.y;
      if (i4.x > 0.5 && i4.x < 1.5) { float a = i4.z * 40.0; p.y += g * t * -1.0; p += i4.y * min(t, 2.0) * vec3(sin(t * 1.9 + a) + sin(t * 4.3 + a * 1.7) * 0.4, sin(t * 2.7 + a * 2.1) * 0.5, cos(t * 1.6 + a * 1.3) + cos(t * 3.9 + a) * 0.4); return p; }
      if (g > 0.0) { float fl = i3.z, vy = i1.y, h = i0.y - fl; p.y = i0.y + vy * t - 0.5 * g * t * t;
        if (h > -0.02) { float tc = (vy + sqrt(max(vy * vy + 2.0 * g * max(h, 0.0), 0.0))) / g; if (t > tc) { float v2 = (g * tc - vy) * i4.y, t2 = t - tc, t3 = 2.0 * v2 / g; if (t2 > t3) { t2 -= t3; v2 *= i4.y; t2 = min(t2, 2.0 * v2 / g); } p.y = fl + max(v2 * t2 - 0.5 * g * t2 * t2, 0.0) + 0.006; } } }
      return p; }
    void main(){
      float t = uTime - i0.w, life = i1.w, sh = i3.w, kind = i4.x; bool tr = kind > 1.5 && kind < 2.5; float end = tr ? life + sh : life; vS = vec4(0.0); vCo = vec4(0.0); if (t < 0.0 || t >= end) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
      float u = t / end, th = tr ? min(t, life) : t, tt = max(t - sh, 0.0); vec3 A = pos(th), B = kind > 2.5 ? A : pos(tt); vec4 a = viewMatrix * vec4(A, 1.0), b = viewMatrix * vec4(B, 1.0);
      if (a.z > -0.12 && b.z > -0.12) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } if (a.z > -0.12) a = mix(b, a, (b.z + 0.12) / (b.z - a.z)); if (b.z > -0.12) b = mix(a, b, (a.z + 0.12) / (a.z - b.z));
      float w = i2.w * (kind > 2.5 ? 0.75 + 0.5 * u : 1.0); vec4 m = position.y > 0.0 ? a : b; float px = uPix * -m.z * 1.15, k = 1.0; if (w < px) { k = w / px; k = mix(k, 1.0, tr ? 0.55 : 0.25); w = px; }
      vec3 d = a.xyz - b.xyz; float L = length(d); vec3 dv = L > 1e-4 ? d / L : vec3(0.0, 1.0, 0.0), pv = cross(dv, normalize(m.xyz)); float pl = length(pv); pv = pl > 0.03 ? pv / pl : vec3(1.0, 0.0, 0.0); if (L <= 1e-4) { dv = vec3(0.0, 1.0, 0.0); pv = vec3(1.0, 0.0, 0.0); }
      m.xyz += dv * w * position.y + pv * w * position.x; vS = vec4(position.x, position.y > 0.0 ? L / w + 1.0 : -1.0, L / w, kind); gl_Position = projectionMatrix * m; if (kind > 2.5) { float pz = m.z + min(w * 0.9, -m.z * 0.5); gl_Position.z = (projectionMatrix[2][2] * pz + projectionMatrix[3][2]) / -pz * gl_Position.w; }
      vec3 c = i2.rgb; float I = 1.0; if (kind < 0.5) { c *= mix(vec3(1.0), vec3(1.0, 0.42, 0.13), smoothstep(0.15, 1.0, u)); I = (1.0 - u) * (1.0 - u * 0.4); } else if (kind < 1.5) { c *= mix(vec3(1.0), vec3(1.0, 0.5, 0.25), u); I = smoothstep(0.0, 0.06, u) * smoothstep(1.0, 0.55, u) * (0.55 + 0.45 * sin(t * (9.0 + i4.z * 14.0) + i4.z * 50.0)); } else if (tr) I = 1.0; else I = (1.0 - u) * (1.0 - u);
      vec3 fa; float fm; fogAt(A, fa, fm); vCo = vec4(c * I * k * fm * coreT(A), u);
    }`;
  const SPARK_FS = `varying vec4 vS; varying vec4 vCo; void main(){ float y = clamp(vS.y, 0.0, vS.z), d = length(vec2(vS.x, vS.y - y)); float f = max(1.0 - d, 0.0); float I = vS.w > 2.5 ? f * f * (0.35 + 0.65 * f) : f * (0.4 + 0.6 * f); if (vS.z > 0.5) { float a = y / vS.z; I *= vS.w > 1.5 ? 0.12 + 0.88 * a * a : 0.2 + 0.8 * a; } gl_FragColor = vec4(vCo.rgb * I, 0.0); }`;

  const CORE_VS = `attribute vec4 i0, i1, i2; varying vec3 vR, vV, vC, vRa, vAm, vFa; varying vec2 vK; ${COMMON_VS}
    void main(){ vec3 c = i0.xyz - cameraPosition, ra = max(i2.xyz, vec3(0.05)); float d = length(c), r = max(ra.x, max(ra.y, ra.z)); vC = c; vRa = ra; vAm = i1.rgb / 3.14159; vec3 v;
      if (d < r * 1.5) { float e = max(d - r, 0.25); v = vec3(position.xy / vec2(projectionMatrix[0][0], projectionMatrix[1][1]), -1.0); gl_Position = vec4(position.xy, (projectionMatrix[2][2] * -e + projectionMatrix[3][2]) / e, 1.0); }
      else { vec3 m = (viewMatrix * vec4(c, 0.0)).xyz, f = m / d, rt = normalize(cross(f, vec3(0.0, 1.0, 0.0))), up = cross(rt, f); float e = d - r, s = r * e / sqrt(d * d - r * r) * 1.02; v = f * e + (rt * position.x + up * position.y) * s; gl_Position = projectionMatrix * vec4(v, 1.0); }
      vV = v; vR = (vec4(v, 0.0) * viewMatrix).xyz; float fm; fogAt(i0.xyz, vFa, fm); vK = vec2(i0.w, fm); if (i0.w < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`;
  const CORE_FS = `uniform sampler2D uNoise; uniform float uTime; uniform mat4 uPrevVP; varying vec3 vR, vV, vC, vRa, vAm, vFa; varying vec2 vK; ${DEPTH_FS} ${SHADOW_FS}
    void main(){ vec3 dir = normalize(vR), o = -vC / vRa, v = dir / vRa; float A = dot(v, v), B = dot(o, v), C = dot(o, o) - 1.0, q = B * B - A * C; if (q <= 0.0) discard; q = sqrt(q); float t0 = max(0.0, (-B - q) / A), t1 = (-B + q) / A; vec3 W = cameraPosition + dir * max(length(vC), 1.0); float cs = -normalize(vV).z; t1 = min(t1, sceneZ(uPrevVP * vec4(W, 1.0)) / cs); if (t1 <= t0) discard;
      float I = -C * (t1 - t0) - B * (t1 * t1 - t0 * t0) - A * (t1 * t1 * t1 - t0 * t0 * t0) / 3.0; vec3 p = o + v * (t0 + min((t1 - t0) * 0.35, 1.2)); vec3 w = p * vRa; float n = texture2D(uNoise, vec2(w.x + w.z * 0.6, w.y * 1.3 - w.z * 0.5) * 0.085 + uTime * 0.006).r * 0.6 + texture2D(uNoise, vec2(w.z - w.x * 0.4, w.y + w.x * 0.3) * 0.21 - uTime * 0.011).g * 0.4;
      float a = 1.0 - exp(-I * vK.x * (0.45 + 1.1 * n)); float b = dot(p, ${SD}), c = min(0.0, dot(p, p) - 1.0), dp = (sqrt(b * b - c) - b) * vRa.x, sv = (0.10 + 0.80 * exp(-dp * 0.6)) * sunVis(cameraPosition + vC + w); vec3 lit = 0.47 * (${SUN_E} * sv * 0.62 + vAm * (0.62 + 0.30 * p.y)) * (0.78 + 0.44 * n); gl_FragColor = vec4((lit * vK.y + vFa) * a, a); }`;

  const LINE_VS = `attribute vec4 i0, i1, i2; uniform float uTime, uPix; varying vec4 vS; varying vec4 vC; varying vec3 vW0, vF; varying float vFm; ${COMMON_VS}
    void main(){ float t = uTime - i0.w, u = t / i1.w; vW0 = vF = vec3(0.0); vFm = 1.0; vS = vec4(0.0); vC = vec4(0.0); if (u < 0.0 || u >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } vec3 A = i0.xyz, B = i1.xyz; vec4 a = viewMatrix * vec4(A, 1.0), b = viewMatrix * vec4(B, 1.0); if (a.z > -0.15 && b.z > -0.15) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } if (a.z > -0.15) a = mix(b, a, (b.z + 0.15) / (b.z - a.z)); if (b.z > -0.15) b = mix(a, b, (a.z + 0.15) / (a.z - b.z));
      vec4 m = position.y > 0.0 ? b : a; vec3 W = position.y > 0.0 ? B : A; float w = i2.w * (0.35 + 1.9 * sqrt(u)), k = 1.0, px = uPix * -m.z * 1.3; if (w < px) { k = w / px; w = px; } vec3 dv = normalize(b.xyz - a.xyz), pv = normalize(cross(dv, normalize(m.xyz)) + vec3(1e-5)); m.xyz += pv * w * position.x; m.y += t * 0.10; gl_Position = projectionMatrix * m;
      float L = length(B - A); vS = vec4(position.x, (position.y * 0.5 + 0.5) * L, i2.y, u); vec3 fa; float fm; fogAt(W, fa, fm); vW0 = W; vF = fa; vFm = fm; vC = vec4(vec3(i2.z) / 3.14159, i2.x * k * (1.0 - u) * (1.0 - u)); }`;
  const LINE_FS = `uniform sampler2D uNoise; varying vec4 vS; varying vec4 vC; varying vec3 vW0, vF; varying float vFm; ${SHADOW_FS} void main(){ float n = texture2D(uNoise, vec2(vS.y * 0.09 + vS.z, vS.x * 0.05 + vS.z * 1.7 + vS.w * 0.12)).g, n2 = texture2D(uNoise, vec2(vS.y * 0.31 - vS.z, 0.3 + vS.w * 0.2)).b; float x = vS.x + (n2 - 0.5) * 0.9 * vS.w; float a = max(1.0 - x * x * 1.6, 0.0) * vC.a * smoothstep(0.15 + vS.w * 0.35, 0.75, n * 0.7 + n2 * 0.5) * smoothstep(0.0, 1.2, vS.y); gl_FragColor = vec4((0.62 * (${SUN_E} * 0.6 * sunVis(vW0) + vC.rgb) * vFm + vF) * a, a); }`;

  // Lit instanced material for debris, casings and shards.
  function chipMat(p, key, fs) {
    const m = new THREE.MeshStandardMaterial(Object.assign({ vertexColors: true }, p));
    m.onBeforeCompile = s => {
      s.vertexShader = 'attribute vec4 iIrr; varying vec4 vIrr;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvIrr = iIrr;');
      s.fragmentShader = 'varying vec4 vIrr;\n' + s.fragmentShader.replace('#include <lights_fragment_maps>', `vec3 bwN = (vec4(geometryNormal, 0.0) * viewMatrix).xyz; irradiance += vIrr.rgb * (0.80 + 0.42 * bwN.y + 0.16 * dot(bwN, ${SD})); radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * mix(0.12, 1.0, clamp(dot(vIrr.rgb, vec3(0.2)), 0.0, 1.0));`).replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vec3(1.0, 0.24, 0.05) * vIrr.a;' + (fs || ''));
    };
    m.customProgramCacheKey = () => 'fxchip' + key; return m;
  }

  // Soft particle record layout (stride 40).
  const X = 0, Y = 1, Z = 2, VX = 3, VY = 4, VZ = 5, AGE = 6, LIFE = 7, S0 = 8, S1 = 9, SP = 10, CR = 11, CG = 12, CB = 13, AL = 14, FI = 15, FO = 16, ROT = 17, RV = 18, DR = 19, GR = 20, F0 = 21, F1 = 22, BK = 23, H0 = 24, H1 = 25, AR = 26, AG = 27, AB = 28, E0 = 29, E1 = 30, ST = 31, FY = 32, TU = 33, SD_ = 34, FLP = 35, WN = 36, SC = 37, QS = 40;
  const NS = 2600, NP = 3072, NL = 96, ND = 256, NC = 260, BKT = 1024;
  const WIND = [0.55, 0, -0.30];
  // per-surface look: dust colour, dust amount, chip colour
  const SURF = {
    concrete: { d: [0.40, 0.365, 0.315], k: 1, c: [0.34, 0.32, 0.29], tiles: [0, 1, 2], s: 0.165 }, plaster: { d: [0.55, 0.515, 0.45], k: 1.2, c: [0.60, 0.56, 0.48], tiles: [3], s: 0.17 }, tile: { d: [0.47, 0.44, 0.40], k: 0.75, c: [0.62, 0.58, 0.52], tiles: [9], s: 0.17 }, metal: { d: [0.26, 0.25, 0.24], k: 0.35, c: [0.25, 0.25, 0.25], tiles: [4, 5], s: 0.105 },
    wood: { d: [0.34, 0.235, 0.14], k: 0.75, c: [0.46, 0.29, 0.14], tiles: [6, 7], s: 0.155 }, glass: { d: [0.6, 0.65, 0.66], k: 0.25, c: [0.55, 0.65, 0.66], tiles: [8], s: 0.21 }, sand: { d: [0.44, 0.355, 0.24], k: 1.3, c: [0.42, 0.33, 0.21], tiles: [15], s: 0.14 }, leaf: { d: [0.22, 0.25, 0.12], k: 0.35, c: [0.10, 0.17, 0.045], tiles: null, s: 0 }
  };

  class Effects {
    constructor(R, world) {
      this.R = R; this.world = world; this.t = 0; this.bloodOn = true; this.ambient = false; this.tmp = [0, 0, 0]; this.amb = [1, 1, 1]; this.hit = { t: 0, nx: 0, ny: 0, nz: 0, col: null, x: 0, y: 0, z: 0 }; this.hit2 = Object.assign({}, this.hit);
      const bk = bakeTextures(R.r); this.book = bk.book; this.dec = bk.dec;
      const U1 = v => ({ value: v }); const dd = this.noDepth = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); dd.needsUpdate = true;
      this.un = { uPrevVP: U1(new THREE.Matrix4()), uFogD: U1(0.0036), uShM: U1(new THREE.Matrix4()), uSh: U1(null), uShOn: U1(0), uDepth: U1(dd), uDP: U1(new THREE.Vector3(0.08, 900, 0)), uTime: U1(0), uPix: U1(0.002), uNoise: BW.GU.uNoise, uNear: U1(0.10), uIn: U1(0), uOc: U1([0, 1, 2, 3].map(() => new THREE.Vector4())), uOr: U1([0, 1, 2, 3].map(() => new THREE.Vector4(1, 1, 1, 0))), uT0: U1(this.book.textures[0]), uT1: U1(this.book.textures[1]), uL0: U1(new THREE.Vector4(0, 0, 0, 1)), uL1: U1(new THREE.Vector4(0, 0, 0, 1)), uC0: U1(new THREE.Vector3()), uC1: U1(new THREE.Vector3()), uGT: BW.GU.uTime };
      this.grp = new THREE.Group(); this.grp.name = 'fx'; R.scene.add(this.grp); this.vp = new THREE.Matrix4(); this.camP = { x: 0, y: 2, z: 0 }; this.fwd = new THREE.Vector3(0, 0, -1);
      this._soft(); this._cores(); this._sparks(); this._lines(); this._chips(); this._decals(); this._shock(); this._emitters(); this._life(); this.setAmbient(true);
    }

    // ---------------------------------------------------------------- instanced quad helper
    _quad(n, stride, count, vs, fs, order, extra) {
      const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
      const a = new Float32Array(n * stride), b = new THREE.InstancedInterleavedBuffer(a, stride); b.setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < count; i++) g.setAttribute('i' + i, new THREE.InterleavedBufferAttribute(b, 4, i * 4)); g.instanceCount = 0;
      const m = new THREE.ShaderMaterial(Object.assign({ uniforms: this.un, vertexShader: vs, fragmentShader: fs }, PREMUL, { side: THREE.DoubleSide, forceSinglePass: true }, extra)); const me = new THREE.Mesh(g, m); me.frustumCulled = false; me.renderOrder = order; me.visible = false; me.matrixAutoUpdate = false; this.grp.add(me);
      return { g, a, b, me, m, range: { start: 0, count: 0 }, range2: { start: 0, count: 0 }, n, stride };
    }
    _push(q, i0, i1) { const u = q.b.updateRanges; u.length = 0; q.range.start = i0 * q.stride; q.range.count = (i1 - i0) * q.stride; u.push(q.range); q.b.needsUpdate = true; }

    // ================================================================ soft particles
    _soft() {
      this.D = new Float32Array((NS + 1) * QS); this.ns = 0; this.key = new Uint16Array(NS); this.cnt = new Uint16Array(BKT + 1); this.ord = new Uint16Array(NS); this.Q = this._quad(NS, 20, 5, SOFT_VS, SOFT_FS, 10);
      // The matrices of the previous frame let sprites and decals compare themselves with last frame's resolved depth
      // without a feedback loop. An invisible one-triangle mesh is always drawn so that they are captured every frame.
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)); const h = new THREE.Mesh(g, new THREE.ShaderMaterial({ colorWrite: false, depthWrite: false, depthTest: false, transparent: true, fog: false, vertexShader: 'void main(){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }', fragmentShader: 'void main(){ gl_FragColor = vec4(0.0); }' }));
      h.frustumCulled = false; h.renderOrder = 1; h.onBeforeRender = (r, s, cam) => { this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); }; this.grp.add(h);
    }
    // Adds a particle, returns its offset in D. amb must have been set through _amb().
    p(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, al) {
      const D = this.D; if (this.ns >= NS) this.ns = NS - 1; const o = this.ns++ * QS, A = this.amb;
      D[o] = x; D[o + 1] = y; D[o + 2] = z; D[o + 3] = vx; D[o + 4] = vy; D[o + 5] = vz; D[o + 6] = 0; D[o + 7] = life; D[o + 8] = s0; D[o + 9] = s1; D[o + 10] = 2; D[o + 11] = r; D[o + 12] = g; D[o + 13] = b; D[o + 14] = al; D[o + 15] = 0.06; D[o + 16] = 0.3; D[o + 17] = R01() * TAU; D[o + 18] = rs(0.5); D[o + 19] = 3; D[o + 20] = 0; D[o + 21] = R01() * 8; D[o + 22] = 24 + R01() * 7; D[o + 23] = 0; D[o + 24] = 0; D[o + 25] = 1; D[o + 26] = A[0]; D[o + 27] = A[1]; D[o + 28] = A[2]; D[o + 29] = 0; D[o + 30] = 0.6; D[o + 31] = 0; D[o + 32] = -999; D[o + 33] = 0; D[o + 34] = R01() * 50; D[o + 35] = R01() < 0.5 ? -1 : 1; D[o + 36] = 0.35; D[o + 37] = 1; return o;
    }
    // Darkens particle o by its depth inside a cloud: (x, y, z) relative to the centre, r = radius, d = density.
    _deep(o, x, y, z, r, d) {
      const D = this.D, S = SUN.dir, b = x * S[0] + y * S[1] + z * S[2], c = Math.min(0, x * x + y * y + z * z - r * r), t = Math.sqrt(b * b - c) - b, u = Math.sqrt(y * y - c) - y, k = 0.42 + 0.66 * Math.exp(-u * d * 0.8); D[o + SC] = 0.14 + 0.98 * Math.exp(-t * d); const m = (D[o + AR] + D[o + AG] + D[o + AB]) / 3 * 0.5; D[o + AR] = (D[o + AR] * 0.5 + m) * k; D[o + AG] = (D[o + AG] * 0.5 + m) * k; D[o + AB] = (D[o + AB] * 0.5 + m) * k;
    }
    _amb(x, y, z) { const a = BW.probeAt(x, y, z, this.amb); a[0] += 0.10; a[1] += 0.11; a[2] += 0.13; return a; }

    _stepSoft(dt) {
      const D = this.D, key = this.key, cnt = this.cnt, cx = this.camP.x, cy = this.camP.y, cz = this.camP.z, fx = this.fwd.x, fy = this.fwd.y, fz = this.fwd.z; let n = this.ns, live = 0; cnt.fill(0);
      for (let i = 0; i < n; i++) {
        let o = i * QS; let age = D[o + AGE] += dt; const life = D[o + LIFE];
        if (age >= life) { n--; if (i < n) { D.copyWithin(o, n * QS, n * QS + QS); } i--; continue; }
        if (age < 0) { key[i] = BKT; continue; }
        const k = 1 / (1 + D[o + DR] * dt), w = Math.min(1, D[o + WN] * dt); let vx = D[o + VX] * k, vy = D[o + VY] * k - D[o + GR] * dt, vz = D[o + VZ] * k; vx += (WIND[0] - vx) * w; vz += (WIND[2] - vz) * w; const tu = D[o + TU];
        if (tu > 0) { const s = D[o + SD_], q = tu * dt; vx += Math.sin(age * 1.7 + s + D[o + Y] * 1.1) * q; vy += Math.sin(age * 1.3 + s * 2.1 + D[o + X] * 0.9) * q * 0.5; vz += Math.cos(age * 1.5 + s * 1.3 + D[o + Y] * 1.3) * q; }
        const x = D[o + X] += vx * dt; let y = D[o + Y] + vy * dt; const z = D[o + Z] += vz * dt; if (y < D[o + FY]) { y = D[o + FY]; if (vy < 0) vy = 0; if (D[o + BK] === 3) { vx = vz = 0; D[o + AGE] = Math.max(age, life - 0.08); } } D[o + Y] = y; D[o + VX] = vx; D[o + VY] = vy; D[o + VZ] = vz; D[o + ROT] += D[o + RV] * dt;
        const d = (x - cx) * fx + (y - cy) * fy + (z - cz) * fz; let b = d <= 0.1 ? 0 : (Math.log(d * 10) * 118) | 0; if (b >= BKT) b = BKT - 1; b = BKT - 1 - b; key[i] = b; cnt[b]++; live++;
      }
      this.ns = n; const q = this.Q, ord = this.ord; let extra = this.columns ? this._columns(q.a) : 0; // distant plumes are always behind everything else
      if (!live && !extra) { q.me.visible = false; return; }
      let acc = 0; for (let b = 0; b < BKT; b++) { const c = cnt[b]; cnt[b] = acc; acc += c; } for (let i = 0; i < n; i++) if (key[i] < BKT) ord[cnt[key[i]]++] = i;
      const a = q.a; let w = extra * 20; const mx = Math.min(live, NS - extra);
      for (let j = live - mx; j < live; j++) {
        const o = ord[j] * QS, u = D[o + AGE] / D[o + LIFE], iu = 1 - u, sp = D[o + SP], g = 1 - (sp === 2 ? iu * iu : sp === 1 ? iu : Math.pow(iu, sp)); a[w] = D[o]; a[w + 1] = D[o + 1]; a[w + 2] = D[o + 2]; a[w + 3] = D[o + S0] + (D[o + S1] - D[o + S0]) * g;
        let al = D[o + AL]; const fi = D[o + FI], fo = D[o + FO]; if (u < fi) al *= u / fi; if (u > fo) { const q2 = (u - fo) / (1 - fo); al *= 1 - q2 * q2 * (3 - 2 * q2); }
        a[w + 4] = D[o + CR]; a[w + 5] = D[o + CG]; a[w + 6] = D[o + CB]; a[w + 7] = al; const f0 = D[o + F0]; a[w + 8] = D[o + ROT]; a[w + 9] = Math.min(f0 + (D[o + F1] - f0) * u, 30.99) + D[o + BK] * 32; const h = 1 - u / D[o + H1]; a[w + 10] = h > 0 ? D[o + H0] * h : 0; a[w + 11] = D[o + E0] + (D[o + E1] - D[o + E0]) * u;
        a[w + 12] = D[o + AR]; a[w + 13] = D[o + AG]; a[w + 14] = D[o + AB]; a[w + 15] = D[o + SC]; const st = D[o + ST]; a[w + 16] = D[o + VX] * st; a[w + 17] = D[o + VY] * st; a[w + 18] = D[o + VZ] * st; a[w + 19] = D[o + FLP]; w += 20;
      }
      q.g.instanceCount = extra + mx; q.me.visible = true; this._push(q, 0, extra + mx);
    }

    // ================================================================ smoke-screen cores: guarantee that clouds hide what is behind or inside them
    _cores() {
      this.O = this._quad(8, 12, 3, CORE_VS, CORE_FS, 9.5); this.inSmoke = 0;
      // The renderer multiplies ambient occlusion over the finished picture, which would emboss hidden objects onto the smoke: fade it while the camera is inside a cloud.
      const m = this.R.pComb; if (m && m.uniforms.uAO) m.onBeforeRender = () => { m.uniforms.uAO.value *= 1 - 0.96 * this.inSmoke; };
    }
    _stepCores() {
      const q = this.O, a = q.a; let n = 0; for (const e of this.E) { if (!e.on || e.kind !== 'smoke' || n >= 8) continue; const g = this._smG(e); if (g < 0.05) continue; const o = n++ * 12; a[o] = e.x + (e.cx - e.x) * g; a[o + 1] = e.y + (e.cy - e.y) * g; a[o + 2] = e.z + (e.cz - e.z) * g; a[o + 3] = 1.6 * U.smooth(0.3, 2, e.t) * U.smooth(12.8, 10, e.t); a[o + 4] = e.ar; a[o + 5] = e.ag; a[o + 6] = e.ab; a[o + 8] = e.rx * g; a[o + 9] = e.ry * g; a[o + 10] = e.rz * g; }
      const oc = this.un.uOc.value, or = this.un.uOr.value, C = this.camP; for (let j = 0; j < 4; j++) { let b = -1, bd = 1e9; for (let i = 0; i < n; i++) { const o = i * 12; if (a[o + 7] === 1) continue; const d = Math.hypot(a[o] - C.x, a[o + 1] - C.y, a[o + 2] - C.z); if (d < bd) { bd = d; b = o; } } if (b < 0) { oc[j].w = 0; continue; } a[b + 7] = 1; oc[j].set(a[b], a[b + 1], a[b + 2], a[b + 3]); or[j].set(a[b + 8], a[b + 9], a[b + 10], 0); } for (let i = 0; i < n; i++) a[i * 12 + 7] = 0;
      q.g.instanceCount = n; q.me.visible = n > 0; if (n) this._push(q, 0, n); this.inSmoke = this.un.uIn.value = n ? this.smokeAt(this.camP.x, this.camP.y, this.camP.z) : 0;
    }
    // free distance along an axis: the best of three slightly fanned rays, so posts and crates do not cut the cloud
    _free(x, y, z, ax, az, m) { let b = 0.8; for (let i = -1; i <= 1; i++) { const s = i * 0.45, l = 1 / Math.hypot(1, s), dx = (ax - az * s) * l, dz = (az + ax * s) * l, h = this.world.raycast(x, y, z, dx, 0, dz, m / l, BW.F.MOVE, this.hit); b = Math.max(b, h ? h.t * l : m); } return Math.min(m, b); }

    // ================================================================ sparks, embers, tracers, glows (stateless on the GPU)
    _sparks() { this.K = this._quad(NP, 20, 5, SPARK_VS, SPARK_FS, 12); this.ki = 0; this.k0 = NP; this.k1 = -1; this.kEnd = 0; }
    // kind 0 spark, 1 ember, 2 tracer, 3 glow
    s(kind, x, y, z, vx, vy, vz, life, r, g, b, w, drag, grav, floor, shut, e) {
      const q = this.K, i = this.ki, o = i * 20, a = q.a; this.ki = (i + 1) % NP; if (i < this.k0) this.k0 = i; if (i > this.k1) this.k1 = i; a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = this.t; a[o + 4] = vx; a[o + 5] = vy; a[o + 6] = vz; a[o + 7] = life; a[o + 8] = r; a[o + 9] = g; a[o + 10] = b; a[o + 11] = w; a[o + 12] = drag; a[o + 13] = grav; a[o + 14] = floor; a[o + 15] = shut; a[o + 16] = kind; a[o + 17] = e; a[o + 18] = R01(); a[o + 19] = 0; const en = this.t + life + 0.2; if (en > this.kEnd) this.kEnd = en; return o;
    }
    delay(o, d) { this.K.a[o + 3] += d; if (this.K.a[o + 3] + this.K.a[o + 7] + 0.2 > this.kEnd) this.kEnd = this.K.a[o + 3] + this.K.a[o + 7] + 0.2; }
    glow(x, y, z, size, life, r, g, b) { return this.s(3, x, y, z, 0, 0, 0, life, r, g, b, size, 0, 0, 0, 0, 0); }
    // sprays n sparks around a direction
    spray(n, x, y, z, dx, dy, dz, cone, v0, v1, life, I, w, floor, drag) {
      for (let i = 0; i < n; i++) { let a = dx + rs(cone), b = dy + rs(cone), c = dz + rs(cone); const l = 1 / Math.max(1e-3, Math.hypot(a, b, c)), v = rr(v0, v1) * l, q = rr(0.55, 1.2) * I; this.s(0, x, y, z, a * v, b * v, c * v, life * rr(0.35, 1.15), 9 * q, 5.2 * q, 2.1 * q, w * rr(0.7, 1.2), drag === undefined ? 1.6 : drag, 9.8, floor, 0.028, 0.38); }
    }
    // ================================================================ vapour lines
    _lines() { this.V = this._quad(NL, 12, 3, LINE_VS, LINE_FS, 9); this.vi = 0; this.vEnd = 0; this.V.g.instanceCount = NL; this.v0 = NL; this.v1 = -1; for (let i = 0; i < NL; i++) this.V.a[i * 12 + 3] = -1e3; }
    line(x0, y0, z0, x1, y1, z1, life, al, w) { const a = this.V.a, i = this.vi, o = i * 12; this.vi = (i + 1) % NL; if (i < this.v0) this.v0 = i; if (i > this.v1) this.v1 = i; a[o] = x0; a[o + 1] = y0; a[o + 2] = z0; a[o + 3] = this.t; a[o + 4] = x1; a[o + 5] = y1; a[o + 6] = z1; a[o + 7] = life; a[o + 8] = al; a[o + 9] = R01() * 9; a[o + 10] = this.amb[1]; a[o + 11] = w; if (this.t + life > this.vEnd) this.vEnd = this.t + life; }

    // ================================================================ physical debris
    _chips() {
      const vc = (g, f) => { if (g.index) g = g.toNonIndexed(); for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); const p = g.attributes.position, c = new Float32Array(p.count * 3), q = [1, 1, 1]; for (let i = 0; i < p.count; i++) { f(p.getX(i), p.getY(i), p.getZ(i), q); c[i * 3] = q[0]; c[i * 3 + 1] = q[1]; c[i * 3 + 2] = q[2]; } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; };
      const one = (x, y, z, q) => { q[0] = q[1] = q[2] = 1; }; const rnd = U.rng(77);
      let rock = new THREE.IcosahedronGeometry(1, 0); { const p = rock.attributes.position, m = new Map(); for (let i = 0; i < p.count; i++) { const k = p.getX(i).toFixed(2) + p.getY(i).toFixed(2) + p.getZ(i).toFixed(2); if (!m.has(k)) m.set(k, [0.65 + rnd() * 0.6, 0.45 + rnd() * 0.45, 0.65 + rnd() * 0.5]); const s = m.get(k); p.setXYZ(i, p.getX(i) * s[0], p.getY(i) * s[1], p.getZ(i) * s[2]); } rock.computeVertexNormals(); rock = vc(rock, (x, y, z, q) => { q[0] = q[1] = q[2] = 0.85 + rnd() * 0.3; }); }
      const spl = new THREE.CylinderGeometry(0.02, 0.17, 2, 4, 1); spl.scale(1, 1, 0.45); const splg = vc(spl.toNonIndexed(), (x, y, z, q) => { q[0] = 1; q[1] = 0.95; q[2] = 0.9; }); splg.computeVertexNormals();
      const sh = new THREE.Shape([[-0.9, -0.6], [0.95, -0.35], [0.1, 1.0]].map(a => new THREE.Vector2(a[0], a[1]))); const shard = vc(new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: false }), one);
      const lathe = p => new THREE.LatheGeometry(p.map(a => new THREE.Vector2(a[0], a[1])), 10); const brass = (x, y, z, q) => { const k = y > 0.98 ? 0.12 : 1; q[0] = k; q[1] = k; q[2] = k; };
      const cas = vc(lathe([[0, -1], [0.25, -1], [0.25, -0.9], [0.2, -0.86], [0.245, -0.8], [0.24, 0.45], [0.15, 0.62], [0.15, 1], [0.125, 1], [0.125, 0.4], [0, 0.4]]), brass), hull = vc(lathe([[0, -1], [0.36, -1], [0.36, -0.93], [0.32, -0.9], [0.32, -0.35], [0.325, -0.34], [0.325, 1], [0.27, 1], [0.27, 0.2], [0, 0.2]]), (x, y, z, q) => { if (y < -0.34) { q[0] = 0.80; q[1] = 0.55; q[2] = 0.20; } else if (y > 0.98) q[0] = q[1] = q[2] = 0.06; else { q[0] = 0.42; q[1] = 0.03; q[2] = 0.02; } });
      const rough = chipMat({ roughness: 0.92, metalness: 0 }, 'a'), met = chipMat({ roughness: 0.27, metalness: 0.95, color: 0xffffff }, 'a'), hul = chipMat({ roughness: 0.45, metalness: 0.15 }, 'a'), gls = chipMat({ roughness: 0.05, metalness: 0, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false }, 'g', '');
      const mk = (g, m, n) => { const me = new THREE.InstancedMesh(g, m, n); me.instanceMatrix.setUsage(THREE.DynamicDrawUsage); me.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3); const ir = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); ir.setUsage(THREE.DynamicDrawUsage); me.instanceColor.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iIrr', ir); me.frustumCulled = false; me.receiveShadow = true; me.count = 0; me.visible = false; me.renderOrder = 4; this.grp.add(me); return { me, ir, n, w: 0, r: [0, 0, 0].map(() => ({ start: 0, count: 0 })) }; };
      // 0 rock, 1 splinter / leaf / metal strip, 2 glass shard, 3 rifle casing, 4 shotgun hull
      this.CT = [mk(rock, rough, 130), mk(splg, rough, 90), mk(shard, gls, 170), mk(cas, met, 56), mk(hull, hul, 14)]; this.CD = new Float32Array(NC * 32); this.nc = 0;
    }
    // chip record: x y z vx vy vz | qx qy qz qw | wx wy wz | sx sy sz | r g b | age life type bounced rest ir ig ib heat e
    c(type, x, y, z, vx, vy, vz, sx, sy, sz, r, g, b, life) {
      const C = this.CD; let i = this.nc; if (i >= NC) { let best = -1, bo = 0; for (let j = 0; j < NC; j += 1 + (R01() * 4 | 0)) { const a = C[j * 32 + 19] / C[j * 32 + 20]; if (a > best) { best = a; bo = j; } } i = bo; } else this.nc++;
      const o = i * 32, A = this.amb; C[o] = x; C[o + 1] = y; C[o + 2] = z; C[o + 3] = vx; C[o + 4] = vy; C[o + 5] = vz; let a = rs(1), q = rs(1), c = rs(1), d = rs(1); const l = 1 / Math.max(1e-3, Math.hypot(a, q, c, d)); C[o + 6] = a * l; C[o + 7] = q * l; C[o + 8] = c * l; C[o + 9] = d * l; C[o + 10] = rs(22); C[o + 11] = rs(22); C[o + 12] = rs(22); C[o + 13] = sx; C[o + 14] = sy; C[o + 15] = sz; C[o + 16] = r; C[o + 17] = g; C[o + 18] = b; C[o + 19] = 0; C[o + 20] = life; C[o + 21] = type; C[o + 22] = 0; C[o + 23] = 0; C[o + 24] = A[0]; C[o + 25] = A[1]; C[o + 26] = A[2]; C[o + 27] = 0; C[o + 28] = 0.35; C[o + 29] = 0; C[o + 30] = 1.0; return o;
    }
    _stepChips(dt) {
      const C = this.CD, W = this.world, H = this.hit; let n = this.nc; const T = this.CT; for (let k = 0; k < 5; k++) T[k].w = 0;
      for (let i = 0; i < n; i++) {
        const o = i * 32, age = C[o + 19] += dt, life = C[o + 20], type = C[o + 21]; if (age >= life) { n--; if (i < n) C.copyWithin(o, n * 32, n * 32 + 32); i--; continue; }
        if (!C[o + 23]) {
          let vx = C[o + 3], vy = C[o + 4] - 9.8 * C[o + 30] * dt, vz = C[o + 5]; if (C[o + 30] < 0.9) { const k = 1 / (1 + 2.6 * dt); vx *= k; vy *= k; vz *= k; } const sp = Math.hypot(vx, vy, vz), d = sp * dt; let hit = null;
          if (d > 1e-5) hit = W.raycast(C[o], C[o + 1], C[o + 2], vx / sp, vy / sp, vz / sp, d + 0.012, BW.F.SHOT, H);
          if (hit) {
            C[o] = hit.x + hit.nx * 0.012; C[o + 1] = hit.y + hit.ny * 0.012; C[o + 2] = hit.z + hit.nz * 0.012; const vn = vx * hit.nx + vy * hit.ny + vz * hit.nz, e = C[o + 28] * rr(0.7, 1.2); vx -= hit.nx * vn * (1 + e); vy -= hit.ny * vn * (1 + e); vz -= hit.nz * vn * (1 + e); vx *= 0.68; vz *= 0.68; if (hit.ny < 0.5) vy *= 0.85; C[o + 10] = rs(16); C[o + 11] = rs(16); C[o + 12] = rs(16);
            if (!C[o + 22]) { C[o + 22] = 1; if (type >= 3 && BW.A && BW.A.shell) BW.A.shell(C[o], C[o + 1], C[o + 2], hit.col ? hit.col.surf : 'concrete', this.shWep[C[o + 29] | 0]); }
            if (hit.ny > 0.6 && Math.abs(vy) < 0.55) { C[o + 23] = 1; vx = vy = vz = 0; this._flat(o, type, hit); }
          } else { C[o] += vx * dt; C[o + 1] += vy * dt; C[o + 2] += vz * dt; if (C[o + 1] < -4) C[o + 19] = life; }
          C[o + 3] = vx; C[o + 4] = vy; C[o + 5] = vz;
          if (!C[o + 23]) { const wx = C[o + 10] * dt * 0.5, wy = C[o + 11] * dt * 0.5, wz = C[o + 12] * dt * 0.5, x = C[o + 6], y = C[o + 7], z = C[o + 8], w = C[o + 9]; let a = x + wx * w + wy * z - wz * y, b = y + wy * w + wz * x - wx * z, c = z + wz * w + wx * y - wy * x, e = w - wx * x - wy * y - wz * z; const l = 1 / Math.hypot(a, b, c, e); C[o + 6] = a * l; C[o + 7] = b * l; C[o + 8] = c * l; C[o + 9] = e * l; }
        }
        const t = T[type]; if (t.w >= t.n) continue; const j = t.w++, m = t.me.instanceMatrix.array, q = j * 16, x = C[o + 6], y = C[o + 7], z = C[o + 8], w = C[o + 9], fade = age > life - 0.5 ? (life - age) * 2 : 1, sx = C[o + 13] * fade, sy = C[o + 14] * fade, sz = C[o + 15] * fade;
        m[q] = (1 - 2 * (y * y + z * z)) * sx; m[q + 1] = 2 * (x * y + z * w) * sx; m[q + 2] = 2 * (x * z - y * w) * sx; m[q + 3] = 0; m[q + 4] = 2 * (x * y - z * w) * sy; m[q + 5] = (1 - 2 * (x * x + z * z)) * sy; m[q + 6] = 2 * (y * z + x * w) * sy; m[q + 7] = 0; m[q + 8] = 2 * (x * z + y * w) * sz; m[q + 9] = 2 * (y * z - x * w) * sz; m[q + 10] = (1 - 2 * (x * x + y * y)) * sz; m[q + 11] = 0; m[q + 12] = C[o]; m[q + 13] = C[o + 1]; m[q + 14] = C[o + 2]; m[q + 15] = 1;
        const cc = t.me.instanceColor.array, ii = t.ir.array; cc[j * 3] = C[o + 16]; cc[j * 3 + 1] = C[o + 17]; cc[j * 3 + 2] = C[o + 18]; ii[j * 4] = C[o + 24]; ii[j * 4 + 1] = C[o + 25]; ii[j * 4 + 2] = C[o + 26]; ii[j * 4 + 3] = C[o + 27] * Math.max(0, 1 - age * 1.4);
      }
      this.nc = n; for (let k = 0; k < 5; k++) { const t = T[k], me = t.me; me.count = t.w; me.visible = t.w > 0; if (t.w) { this._rng(me.instanceMatrix, t.r[0], t.w * 16); this._rng(me.instanceColor, t.r[1], t.w * 3); this._rng(t.ir, t.r[2], t.w * 4); } }
    }
    _rng(at, r, n) { r.start = 0; r.count = n; at.updateRanges.length = 0; at.updateRanges.push(r); at.needsUpdate = true; }
    // lay a resting chip down on the surface it stopped on
    _flat(o, type, hit) { const C = this.CD, a = R01() * PI, s = Math.sin(a), c = Math.cos(a), k = Math.SQRT1_2; if (type === 2) { C[o + 6] = k * c; C[o + 7] = k * s; C[o + 8] = k * s * -1; C[o + 9] = k * c; } else if (type !== 0) { C[o + 6] = k * c; C[o + 7] = k * s; C[o + 8] = -k * s; C[o + 9] = k * c; } C[o + 1] = hit.y + (type === 0 ? C[o + 14] * 0.3 : type === 2 ? 0.004 : C[o + 13] * 0.24); }

    // ================================================================ decals
    _decals() {
      const g = new THREE.PlaneGeometry(2, 2), at = (n, s) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(ND * s), s); g.setAttribute(n, a); return a; }; this.dA = at('iDec', 4); this.dI = at('iIrr', 3); // tile, birth, life, alpha
      const m = new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, roughness: 1, metalness: 1 }); const un = this.un, dec = this.dec;
      m.onBeforeCompile = s => {
        s.uniforms.uD0 = { value: dec.textures[0] }; s.uniforms.uD1 = { value: dec.textures[1] }; s.uniforms.uFx = un.uTime; s.uniforms.uDepth = un.uDepth; s.uniforms.uDP = un.uDP; s.uniforms.uPrevVP = un.uPrevVP;
        s.vertexShader = 'attribute vec4 iDec; attribute vec3 iIrr; varying vec3 vIrr, vTa, vBi; varying vec2 vDu; varying float vDa; varying vec4 vPv; uniform float uFx; uniform mat4 uPrevVP;\n' + s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
          vIrr = iIrr; mat3 im3 = mat3(modelViewMatrix) * mat3(instanceMatrix); vTa = normalize(im3[0]); vBi = normalize(im3[1]); float k = floor(iDec.x + 0.5); vDu = (vec2(mod(k, 4.0), floor(k / 4.0)) + uv * 0.98 + 0.01) / 4.0; float dt = uFx - iDec.y; vDa = iDec.w * clamp((iDec.z - dt) / 3.0, 0.0, 1.0); vPv = uPrevVP * modelMatrix * instanceMatrix * vec4(position, 1.0); if (vDa <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);`);
        s.fragmentShader = `uniform sampler2D uD0, uD1; varying vec3 vIrr, vTa, vBi; varying vec2 vDu; varying float vDa; varying vec4 vPv; ${DEPTH_FS}\n` + s.fragmentShader
          .replace('#include <map_fragment>', 'vec4 d0 = texture2D(uD0, vDu), d1 = texture2D(uD1, vDu); float lift = sceneZ(vPv) - vPv.w; diffuseColor = vec4(d0.rgb * d0.rgb, d0.a * vDa * (uDP.z > 0.5 && lift < 1e4 ? smoothstep(0.16, 0.07, lift) : 1.0)); if (diffuseColor.a < 0.01) discard;')
          .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = d1.b;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = d1.a;')
          .replace('#include <normal_fragment_maps>', 'vec2 dn = d1.rg * 2.0 - 1.0; normal = normalize(vTa * dn.x + vBi * dn.y + normal * sqrt(max(1.0 - dot(dn, dn), 0.05)));')
          .replace('#include <lights_fragment_maps>', `vec3 bwN = (vec4(geometryNormal, 0.0) * viewMatrix).xyz; vec3 bwG = (vec4(nonPerturbedNormal, 0.0) * viewMatrix).xyz; irradiance += vIrr * clamp(1.0 + 0.7 * (bwN.y - bwG.y) + 0.35 * dot(bwN - bwG, ${SD}), 0.4, 1.5); radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * clamp(dot(vIrr, vec3(0.2)), 0.05, 0.8);`);
      };
      m.customProgramCacheKey = () => 'fxdecal'; const me = this.dM = new THREE.InstancedMesh(g, m, ND); me.frustumCulled = false; me.receiveShadow = true; me.renderOrder = 2; me.count = 0; me.visible = false; this.grp.add(me); this.di = 0; this.dr = [0, 0, 0].map(() => ({ start: 0, count: 0 })); this.d0 = ND; this.d1 = -1; this.dEnd = 0;
    }
    decal(tile, x, y, z, nx, ny, nz, size, life, al, ang) {
      const i = this.di, m = this.dM.instanceMatrix.array, q = i * 16; this.di = (i + 1) % ND; if (this.dM.count < ND) this.dM.count = Math.max(this.dM.count, i + 1); if (i < this.d0) this.d0 = i; if (i > this.d1) this.d1 = i;
      let ux = 0, uy = 1, uz = 0; if (Math.abs(ny) > 0.9) { uy = 0; uz = -1; } let tx = uy * nz - uz * ny, ty = uz * nx - ux * nz, tz = ux * ny - uy * nx; let l = 1 / Math.hypot(tx, ty, tz); tx *= l; ty *= l; tz *= l; let bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx; const a = ang === undefined ? R01() * TAU : ang, c = Math.cos(a) * size, s = Math.sin(a) * size, of = 0.0035 + (i % 8) * 0.0005;
      m[q] = tx * c + bx * s; m[q + 1] = ty * c + by * s; m[q + 2] = tz * c + bz * s; m[q + 3] = 0; m[q + 4] = bx * c - tx * s; m[q + 5] = by * c - ty * s; m[q + 6] = bz * c - tz * s; m[q + 7] = 0; m[q + 8] = nx; m[q + 9] = ny; m[q + 10] = nz; m[q + 11] = 0; m[q + 12] = x + nx * of; m[q + 13] = y + ny * of; m[q + 14] = z + nz * of; m[q + 15] = 1;
      const A = this.dA.array; A[i * 4] = tile; A[i * 4 + 1] = this.t; A[i * 4 + 2] = life; A[i * 4 + 3] = al; const p = BW.probeAt(x + nx * 0.35, y + ny * 0.35, z + nz * 0.35, this.tmp), k = 0.92 + 0.3 * ny; this.dI.array[i * 3] = p[0] * k; this.dI.array[i * 3 + 1] = p[1] * k; this.dI.array[i * 3 + 2] = p[2] * k; if (this.t + life > this.dEnd) this.dEnd = this.t + life;
    }
    _flushDecals() {
      const me = this.dM; me.visible = me.count > 0 && this.t < this.dEnd; if (this.d1 < this.d0) return; const a = this.d0, n = this.d1 - a + 1, r = this.dr; const f = (at, s, q) => { q.start = a * s; q.count = n * s; at.updateRanges.length = 0; at.updateRanges.push(q); at.needsUpdate = true; }; f(me.instanceMatrix, 16, r[0]); f(this.dA, 4, r[1]); f(this.dI, 3, r[2]); this.d0 = ND; this.d1 = -1;
    }

    // ================================================================ shock-wave refraction (samples last frame's resolved colour)
    _shock() {
      const vs = `attribute vec4 i0, i1; uniform float uTime; varying vec2 vQ; varying vec4 vI; varying vec3 vW; uniform mat4 uPrevVP; varying vec4 vPv; void main(){ float t = uTime - i1.x, u = t / i1.y; vQ = position.xy; vI = vec4(0.0); vW = vec3(0.0); vPv = vec4(0.0); if (u < 0.0 || u >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } float s = i0.w * (1.0 - (1.0 - u) * (1.0 - u) * (1.0 - u)); vec4 m = viewMatrix * vec4(i0.xyz, 1.0); m.xy += position.xy * s; vW = (vec4(m.xyz, 0.0) * viewMatrix).xyz + cameraPosition; vPv = uPrevVP * vec4(vW + (vW - cameraPosition) * 3.0, 1.0); vI = vec4(u, i1.z, i1.w, 1.0); gl_Position = projectionMatrix * m; }`;
      const fs = `uniform sampler2D uPrev; varying vec2 vQ; varying vec4 vI; varying vec4 vPv; void main(){ float r = length(vQ); if (r > 1.0) discard; float ring = smoothstep(0.74, 0.92, r) * smoothstep(1.0, 0.94, r), k = ring * (1.0 - vI.x) * (1.0 - vI.x) * vI.y; vec2 v = vPv.xy / vPv.w * 0.5 + 0.5, h = vQ / max(r, 0.01) * k * 0.008, u = v + h * 2.0; if (k < 0.004 || u.x < 0.0 || u.x > 1.0 || u.y < 0.0 || u.y > 1.0) discard; vec3 p = 0.5 * (min(texture2D(uPrev, v).rgb, vec3(3.0)) + min(texture2D(uPrev, v - h).rgb, vec3(3.0))), q = 0.5 * (min(texture2D(uPrev, u).rgb, vec3(3.0)) + min(texture2D(uPrev, v + h).rgb, vec3(3.0))); const vec3 LW = vec3(0.2126, 0.7152, 0.0722); float a = 0.6 * clamp(1.0 - (dot(q, LW) + 0.01) / (dot(p, LW) + 0.01), 0.0, 0.8); gl_FragColor = vec4(0.6 * clamp(q - p, vec3(0.0), p + 0.05) + p * k * 0.02, a); }`;
      this.un.uPrev = { value: this.noDepth }; this.W = this._quad(4, 8, 2, vs, fs, 11); this.wi = 0; this.wEnd = 0; for (let i = 0; i < 4; i++) this.W.a[i * 8 + 4] = -1e3; this.W.g.instanceCount = 4;
    }
    shock(x, y, z, size, life, k) { const a = this.W.a, o = this.wi * 8; this.wi = (this.wi + 1) % 4; a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = size; a[o + 4] = this.t + 0.07; a[o + 5] = life; a[o + 6] = k; a[o + 7] = 0; this.W.b.needsUpdate = true; if (this.t + life + 0.1 > this.wEnd) this.wEnd = this.t + life + 0.1; }

    // ================================================================ public effects
    near(x, y, z) { const c = this.camP; return Math.hypot(x - c.x, y - c.y, z - c.z); }
    floorAt(x, y, z) { const h = this.world.raycast(x, y + 0.05, z, 0, -1, 0, 30, BW.F.SHOT, this.hit2); return h ? h.y : -999; }

    muzzle(x, y, z, dx, dy, dz, wepId, own) {
      const d = this.near(x, y, z); if (d > 90) return; const w = BW.WEAPONS && BW.WEAPONS[wepId], sup = wepId === 'wasp', big = w && (w.snd === 'shotgun' || w.snd === 'sniper'), k = big ? 1.7 : sup ? 0.7 : w && w.pistol ? 0.8 : 1; const far = d > 28; this._amb(x, y, z);
      if (d < 45 && !(sup && !own)) this.R.flashLight(x + dx * 0.25, y + dy * 0.25 + 0.05, z + dz * 0.25, 0xffa858, (sup ? 7 : big ? 42 : 25) * (own ? 0.85 : 1), 9, 0.05);
      if (!own && !sup) this.glow(x + dx * 0.12, y + dy * 0.12, z + dz * 0.12, 0.42 * k, 0.05, 5, 2.6, 0.95);
      if (!sup && !far) { const n = big ? 9 : R01() < 0.55 ? 3 : 1; for (let i = 0; i < n; i++) { const v = rr(5, 16), q = rr(0.4, 1); this.s(0, x, y, z, dx * v + rs(3), dy * v + rs(3), dz * v + rs(3), rr(0.05, 0.16), 9 * q, 4.6 * q, 1.7 * q, 0.0028, 5, 6, -999, 0.012, 0); } }
      const n = far ? 1 : big ? 6 : 2; const aim = own ? this.R.fx.ads || 0 : 0, own1 = own ? 0.55 - 0.35 * aim : 1;
      for (let i = 0; i < n; i++) { const v = rr(1.2, 5.5) * k, s = rr(0.10, 0.22) * k * (1 - 0.55 * aim); const o = this.p(x + dx * 0.05 * i, y + dy * 0.05 * i, z + dz * 0.05 * i, dx * v + rs(0.35), dy * v + rs(0.35) + 0.15, dz * v + rs(0.35), rr(0.35, 0.8) * (big ? 1.7 : 1), 0.02, s * (big ? 1.9 : 1.2), 0.50, 0.49, 0.48, (big ? 0.34 : 0.20) * own1); const D = this.D; D[o + DR] = 7; D[o + GR] = -0.55; D[o + TU] = 1.4; D[o + E0] = 0.15; D[o + E1] = 0.95; D[o + F0] = 4 + R01() * 10; D[o + FI] = 0.12; }
    }

    tracer(x0, y0, z0, x1, y1, z1, team, wepId) {
      let dx = x1 - x0, dy = y1 - y0, dz = z1 - z0; const L = Math.hypot(dx, dy, dz); if (L < 1.5) return; dx /= L; dy /= L; dz /= L; const sn = wepId === 'longreach', sg = wepId === 'breaker', v = sn ? 420 : sg ? 210 : 270, ln = Math.min(L * 0.7, sn ? 11 : sg ? 2.2 : 6.5), I = sn ? 1.5 : sg ? 0.5 : 1; const st = Math.min(0.6, L * 0.1);
      const c = team === 1 ? this._cE : this._cA; this.s(2, x0 + dx * st, y0 + dy * st, z0 + dz * st, dx * v, dy * v, dz * v, (L - st) / v, c[0] * I, c[1] * I, c[2] * I, sg ? 0.010 : 0.017, 0, 0, -999, ln / v, 0);
      if (sg && R01() < 0.6) return; this._amb((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); this.line(x0 + dx * st, y0 + dy * st, z0 + dz * st, x1, y1, z1, sn ? 1.7 : 0.55, sn ? 0.55 : 0.17, sn ? 0.035 : 0.014);
    }

    impact(x, y, z, nx, ny, nz, surf, dx, dy, dz, power) {
      const S = SURF[surf] || SURF.concrete, D = this.D, pw = power || 1, d = this.near(x, y, z); if (d > 110) return; const lod = d > 45 ? 0.4 : d > 25 ? 0.7 : 1; this._amb(x + nx * 0.3, y + ny * 0.3, z + nz * 0.3);
      const dn = dx * nx + dy * ny + dz * nz; let rx = dx - 2 * dn * nx, ry = dy - 2 * dn * ny, rz = dz - 2 * dn * nz; const gx = nx * 0.75 + rx * 0.25, gy = ny * 0.75 + ry * 0.25, gz = nz * 0.75 + rz * 0.25, px = x + nx * 0.02, py = y + ny * 0.02, pz = z + nz * 0.02; const fl = d < 40 ? this.floorAt(px, py, pz) : -999, c = S.d, sq = Math.sqrt(pw);
      // a narrow jet of torn streaks along the normal, a low skirt hugging the wall, then a soft lingering haze
      const lo = pw < 0.8 ? lod * 0.6 : lod; let n = Math.round(7 * S.k * lo + 0.7); for (let i = 0; i < n; i++) { const f = R01(), v = rr(3, 13) * sq * (1 - 0.35 * f), w = 0.12 + 0.30 * f, q = rr(0.72, 1.12), o = this.p(px, py, pz, (gx + rs(w)) * v, (gy + rs(w)) * v + 0.2, (gz + rs(w)) * v, rr(0.28, 0.75), 0.018 * sq, rr(0.09, 0.22) * sq, c[0] * q, c[1] * q, c[2] * q, 0.66); D[o + DR] = 8.5; D[o + GR] = 1.2; D[o + E0] = 0.22; D[o + E1] = 1; D[o + F0] = rr(8, 20); D[o + ST] = 0.24; D[o + FI] = 0.02; D[o + FO] = 0.12; D[o + SP] = 1.5; }
      n = Math.round(5 * S.k * lo); for (let i = 0; i < n; i++) { let a = rs(1), b = rs(1), e = rs(1); const m = a * nx + b * ny + e * nz; a -= m * nx; b -= m * ny; e -= m * nz; const l = rr(0.8, 2.6) * sq / Math.max(0.1, Math.hypot(a, b, e)), q = rr(0.75, 1.0), o = this.p(px, py, pz, a * l + nx * 0.5, b * l + ny * 0.5, e * l + nz * 0.5, rr(0.4, 0.9), 0.03 * sq, rr(0.12, 0.24) * sq, c[0] * q, c[1] * q, c[2] * q, 0.40); D[o + DR] = 7; D[o + GR] = 0.5; D[o + E0] = 0.25; D[o + E1] = 1; D[o + F0] = rr(10, 20); D[o + ST] = 0.18; D[o + FI] = 0.04; D[o + FO] = 0.1; }
      n = S.k > 0.5 ? (lo > 0.6 ? 2 : 1) : R01() < 0.6 ? 1 : 0; for (let i = 0; i < n; i++) { const o = this.p(px + nx * 0.08, py + ny * 0.08, pz + nz * 0.08, gx * rr(0.6, 2.2) + rs(0.25), gy * rr(0.6, 2.2) + rs(0.25) + 0.15, gz * rr(0.6, 2.2) + rs(0.25), rr(1.1, 2.3), 0.08 * sq, rr(0.45, 0.85) * sq, c[0], c[1], c[2], 0.20 * Math.min(1, S.k + 0.3)); D[o + DR] = 3; D[o + GR] = -0.05; D[o + TU] = 0.6; D[o + E0] = 0.30; D[o + E1] = 1; D[o + F0] = rr(10, 18); D[o + FO] = 0.08; D[o + ST] = 0.10; }
      // grit: fast dark and light fragments that draw short streaks
      if (surf !== 'metal' && surf !== 'leaf' && lo > 0.4) { n = Math.round((surf === 'sand' ? 20 : 15) * lo); for (let i = 0; i < n; i++) { const v = rr(1.5, 8.5) * sq, q = R01() < 0.45 ? rr(0.22, 0.5) : rr(0.8, 1.25), o = this.p(px, py, pz, gx * v + rs(1.9), gy * v + rs(1.9) + rr(0, 1.6), gz * v + rs(1.9), rr(0.35, 0.85), rr(0.004, 0.0115), 0.004, c[0] * q, c[1] * q, c[2] * q, 1); D[o + BK] = 3; D[o + GR] = 9.8; D[o + DR] = 0.6; D[o + ST] = 0.34; D[o + FY] = fl; D[o + FO] = 0.85; D[o + WN] = 0; } }
      if (surf === 'metal') { this.spray(Math.round(rr(13, 24) * lo), px, py, pz, rx * 0.65 + nx * 0.5, ry * 0.65 + ny * 0.5, rz * 0.65 + nz * 0.5, 0.65, 2.5, 13, 0.42, 1, 0.0036, fl); this.glow(px + nx * 0.03, py + ny * 0.03, pz + nz * 0.03, 0.20 * sq, 0.07, 8, 4.4, 1.7); if (R01() < 0.35 * lod) for (let i = 0; i < 2; i++) this.c(1, px, py, pz, gx * rr(1, 4) + rs(1), gy * rr(1, 4) + rr(0, 2), gz * rr(1, 4) + rs(1), 0.012, 0.007, 0.03, 0.45, 0.44, 0.42, 3); }
      else if ((surf === 'concrete' || surf === 'tile') && R01() < 0.4) this.spray(3, px, py, pz, rx * 0.5 + nx * 0.6, ry * 0.5 + ny * 0.6, rz * 0.5 + nz * 0.6, 0.6, 2, 8, 0.2, 0.7, 0.0028, fl);
      // chips
      const cc = S.c; if (lod > 0.5) {
        if (surf === 'wood') for (let i = 0; i < 7; i++) { const q = rr(0.7, 1.25), s = rr(0.014, 0.042) * sq; this.c(1, px, py, pz, gx * rr(1, 4.5) + rs(1.4), gy * rr(1, 4.5) + rr(0, 2), gz * rr(1, 4.5) + rs(1.4), s * 0.8, s, s * 0.8, cc[0] * q, cc[1] * q, cc[2] * q, rr(2.5, 5)); }
        else if (surf === 'glass') for (let i = 0; i < 4; i++) { const s = rr(0.008, 0.02); this.c(2, px, py, pz, gx * rr(1, 3) + rs(1), gy * rr(1, 3) + rr(0, 1.5), gz * rr(1, 3) + rs(1), s, s, s, 0.7, 0.85, 0.86, rr(2, 4)); }
        else if (surf === 'leaf') for (let i = 0; i < 4; i++) { const q = rr(0.7, 1.5), o = this.c(1, px + rs(0.1), py + rs(0.1), pz + rs(0.1), gx * rr(0.5, 2) + rs(1), gy * rr(0.5, 2) + rr(0, 1.5), gz * rr(0.5, 2) + rs(1), 0.13, 0.024, 0.02, cc[0] * q * 1.4, cc[1] * q * 1.5, cc[2] * q, rr(3, 5)); this.CD[o + 30] = 0.28; }
        else if (surf !== 'metal' && surf !== 'sand') { n = pw < 0.8 ? 2 : surf === 'plaster' || surf === 'tile' ? 8 : 6; for (let i = 0; i < n; i++) { const q = rr(0.6, 1.15), s = (0.006 + 0.020 * R01() * R01()) * sq; this.c(0, px, py, pz, gx * rr(1, 4.5) + rs(1.3), gy * rr(1, 4.5) + rr(0, 2.2), gz * rr(1, 4.5) + rs(1.3), s, s, s, cc[0] * q, cc[1] * q, cc[2] * q, rr(2.5, 5)); } }
      }
      if (S.tiles) this.decal(S.tiles[(R01() * S.tiles.length) | 0], x, y, z, nx, ny, nz, S.s * rr(0.82, 1.2) * (0.75 + 0.25 * pw), 55, 1, surf === 'wood' ? rs(0.12) : undefined);
    }

    blood(x, y, z, dx, dy, dz, head) {
      if (!this.bloodOn) return; const d = this.near(x, y, z); if (d > 80) return; this._amb(x, y, z); const D = this.D, k = head ? 1.35 : 1; let n = head ? 6 : 4;
      for (let i = 0; i < n; i++) { const v = rr(0.6, 3.6) * k, q = rr(0.8, 1.2), o = this.p(x, y, z, dx * v + rs(0.7), dy * v + rs(0.7) + 0.2, dz * v + rs(0.7), rr(0.22, 0.48) * k, 0.03, rr(0.13, 0.25) * k, 0.105 * q, 0.005 * q, 0.005 * q, 0.55); D[o + DR] = 6; D[o + GR] = 1.4; D[o + E0] = 0.25; D[o + E1] = 1; D[o + F0] = 6 + R01() * 10; D[o + FI] = 0.02; D[o + FO] = 0.1; }
      const fl = this.floorAt(x, y, z); n = d > 30 ? 4 : Math.round(9 * k); for (let i = 0; i < n; i++) { const v = rr(1, 5), q = rr(0.6, 1.2), o = this.p(x, y, z, dx * v + rs(1.3), dy * v + rs(1.0) + rr(0, 1.6), dz * v + rs(1.3), rr(0.35, 0.75), rr(0.004, 0.011), 0.004, 0.085 * q, 0.004 * q, 0.004 * q, 0.95); D[o + BK] = 3; D[o + GR] = 9.8; D[o + DR] = 0.5; D[o + ST] = 0.28; D[o + FY] = fl; D[o + FO] = 0.85; D[o + WN] = 0; }
      if (d > 45) return; const h = this.world.raycast(x, y, z, dx, dy, dz, 2.6, BW.F.SHOT, this.hit); if (h && h.col && h.col.pane === undefined) this.decal(Math.abs(h.ny) < 0.3 && R01() < 0.45 ? 14 : 12 + (R01() * 2 | 0), h.x, h.y, h.z, h.nx, h.ny, h.nz, rr(0.20, 0.34) * k, 45, 0.98, Math.abs(h.ny) < 0.3 ? 0 : undefined);
      if ((head || R01() < 0.5) && fl > -900 && y - fl < 2.6) this.decal(12 + (R01() * 2 | 0), x + dx * 0.5 + rs(0.25), fl, z + dz * 0.5 + rs(0.25), 0, 1, 0, rr(0.16, 0.30) * k, 45, 0.96);
    }

    explosion(x, y, z, scale, kind) {
      const bomb = kind === 'bomb', bar = kind === 'barrel', k = (scale || 1) * (bomb ? 2.6 : bar ? 1.2 : 1), D = this.D, q = Math.sqrt(k), d = this.near(x, y, z); const fl = this.floorAt(x, y + 0.3, z), g = fl > -900 && y - fl < 3 * k, gy = g ? fl : y; this._amb(x, y + 1, z); const am = this.amb; for (let i = 0; i < 3; i++) am[i] = am[i] * 0.85 + 0.12; const L = U.clamp(1.12 - this.ns / 900, 0.38, 1) * (d > 55 ? 0.75 : 1), N = v => Math.max(3, Math.round(v * L));
      this.R.flashLight(x, y + 1.0 * q, z, 0xff9a48, 400 * k * (bomb ? 1.7 : 1), 30 * (bomb ? 2.2 : 1), bomb ? 0.8 : bar ? 0.6 : 0.4);
      // flash
      this.glow(x, y + 0.4 * k, z, 3.6 * k, 0.085, 20, 12.5, 6); this.glow(x, y + 0.6 * k, z, 8 * k, 0.20, 2.4, 1.0, 0.30); this.shock(x, y + 0.5 * k, z, 10 * k, bomb ? 0.6 : 0.34, 1);
      // fireball: rolling flipbook puffs that cool into soot
      let n = N(bomb ? 34 : bar ? 26 : 20); for (let i = 0; i < n; i++) { const a = R01() * TAU, e = rr(0.02, 1), r = Math.sqrt(1 - e * e), v = rr(3.5, 14) * k, life = rr(0.8, 1.5) * (bomb ? 1.9 : bar ? 1.6 : 1), sz = rr(1.05, 2.0) * k * (1.15 - 0.25 * e), o = this.p(x + Math.cos(a) * r * 0.25 * k, y + 0.15 + e * 0.35 * k, z + Math.sin(a) * r * 0.25 * k, Math.cos(a) * r * v, e * v * (bar ? 1.35 : 1.1) + 0.8, Math.sin(a) * r * v, life, sz * 0.3, sz, 0.060, 0.053, 0.047, 0.97); D[o + BK] = 1; D[o + H0] = rr(0.92, 1.25); D[o + H1] = rr(0.45, 0.85); D[o + DR] = 6.2 / q; D[o + GR] = -2.6; D[o + F0] = rr(0, 5); D[o + F1] = rr(24, 31); D[o + FI] = 0.02; D[o + FO] = 0.6; D[o + E1] = 0.7; D[o + SP] = 3.5; D[o + RV] = rs(1.0); D[o + FY] = gy + 0.25 * k; }
      // dark smoke column, slow to leave
      n = N(bomb ? 30 : bar ? 22 : 17); for (let i = 0; i < n; i++) { const a = R01() * TAU, r = R01() * 0.9 * k, v = rr(0.6, 2.6) * q, f = i / n, sh = rr(0.045, 0.10) * (bar ? 0.6 : 1), o = this.p(x + Math.cos(a) * r, y + rr(0.2, 1.5) * k, z + Math.sin(a) * r, Math.cos(a) * rr(0.5, 3.2) * q, v * 1.5 + f * 4.2 * q, Math.sin(a) * rr(0.5, 3.2) * q, rr(3.4, 6.8) * (bomb ? 1.7 : bar ? 1.4 : 1), 0.7 * k, rr(1.7, 2.9) * k, sh * 1.06, sh * 0.97, sh * 0.88, 0.86); D[o + AGE] = -rr(0.05, 0.4) * q; D[o + DR] = 1.8 / q; D[o + GR] = -0.42 * q; D[o + TU] = 0.8; D[o + FI] = 0.06; D[o + FO] = 0.30; D[o + E1] = 0.95; D[o + F0] = rr(0, 6); D[o + SP] = 2.6; D[o + BK] = i % 3 === 0 ? 1 : 0; D[o + FY] = gy + 0.3 * k; D[o + RV] = rs(0.35); D[o + SC] = 0.30 + 0.75 * U.sat(0.5 + 0.55 * (Math.cos(a) * SUN.dir[0] + Math.sin(a) * SUN.dir[2]) + 0.25 * f); }
      if (g) {
        // dirt fountain
        n = N(bomb ? 36 : bar ? 10 : 22); for (let i = 0; i < n; i++) { const a = R01() * TAU, e = rr(0.45, 1), r = Math.sqrt(1 - e * e) * 0.95, v = rr(6, 17) * q, c = rr(0.75, 1.15), o = this.p(x + Math.cos(a) * 0.35 * k, gy + 0.1, z + Math.sin(a) * 0.35 * k, Math.cos(a) * r * v, e * v, Math.sin(a) * r * v, rr(0.45, 1.15) * q, 0.07 * k, rr(0.24, 0.62) * k, 0.135 * c, 0.106 * c, 0.080 * c, 0.72); D[o + DR] = 2.1; D[o + GR] = 6.5; D[o + ST] = 0.34; D[o + F0] = rr(14, 24); D[o + E0] = 0.42; D[o + E1] = 1.05; D[o + FO] = 0.12; D[o + FI] = 0.03; D[o + FY] = gy + 0.1; }
        n = N(bomb ? 60 : 40); for (let i = 0; i < n; i++) { const a = R01() * TAU, e = rr(0.35, 1), r = Math.sqrt(1 - e * e), v = rr(5, 19) * q, c = rr(0.5, 1.3), o = this.p(x + Math.cos(a) * 0.3 * k, gy + 0.1, z + Math.sin(a) * 0.3 * k, Math.cos(a) * r * v, e * v, Math.sin(a) * r * v, rr(0.7, 1.7) * q, rr(0.010, 0.030) * q, 0.008, 0.13 * c, 0.105 * c, 0.082 * c, 1); D[o + BK] = 3; D[o + GR] = 9.8; D[o + DR] = 0.7; D[o + ST] = 0.20; D[o + FY] = gy; D[o + FO] = 0.85; D[o + WN] = 0; }
        // ground-hugging dust ring that lingers
        n = N(bomb ? 64 : 44); for (let i = 0; i < n; i++) { const a = (i + R01()) / n * TAU, v = rr(9, 20) * q * (bomb ? 1.4 : 1), c = rr(0.85, 1.1), o = this.p(x + Math.cos(a) * 0.7 * k, gy + 0.25 * k, z + Math.sin(a) * 0.7 * k, Math.cos(a) * v, rr(0.1, 0.9), Math.sin(a) * v, rr(1.6, 4.6) * q, 0.40 * k, rr(1.2, 2.5) * k, 0.34 * c, 0.295 * c, 0.235 * c, 0.46); D[o + DR] = 3.2 / q; D[o + GR] = -0.03; D[o + E0] = 0.22; D[o + E1] = 1; D[o + F0] = rr(10, 20); D[o + ST] = 0.075; D[o + FO] = 0.12; D[o + TU] = 0.4; D[o + FY] = gy + 0.16 * k; D[o + FI] = 0.03; }
        this.decal(10 + (R01() * 2 | 0), x, gy, z, 0, 1, 0, 2.8 * k, 90, 0.95);
      }
      // sparks, embers and burning chunks
      n = N(bomb ? 170 : bar ? 110 : 80); for (let i = 0; i < n; i++) { const a = R01() * TAU, e = rr(-0.1, 1), r = Math.sqrt(1 - e * e), v = rr(7, 30) * q, c = rr(0.5, 1.2); this.s(0, x, y + 0.2, z, Math.cos(a) * r * v, e * v, Math.sin(a) * r * v, rr(0.3, 1.4) * q, 13 * c, 6 * c, 1.8 * c, 0.013 * q, 1.7, 9.8, gy, 0.034, 0.35); }
      n = N(bomb ? 90 : bar ? 70 : 36); for (let i = 0; i < n; i++) { const a = R01() * TAU, v = rr(1, 8) * q, c = rr(0.4, 1.1), o = this.s(1, x + rs(k), y + rr(0.2, 2.2) * k, z + rs(k), Math.cos(a) * v, rr(1, 8) * q, Math.sin(a) * v, rr(1.6, 5), 11 * c, 3.8 * c, 0.8 * c, 0.012, 2.2, -0.35, 0, 0.012, 0.32); this.delay(o, rr(0, 0.3)); }
      // debris
      n = d > 70 ? 4 : bomb ? 34 : bar ? 18 : 24; for (let i = 0; i < n; i++) { const a = R01() * TAU, e = rr(0.25, 1), r = Math.sqrt(1 - e * e), v = rr(4, 14) * q, s = rr(0.014, 0.06) * q, c = rr(0.35, 0.9), m = bar && R01() < 0.5, o = this.c(m ? 1 : 0, x + Math.cos(a) * 0.2, gy + 0.15, z + Math.sin(a) * 0.2, Math.cos(a) * r * v, e * v, Math.sin(a) * r * v, m ? s * 4 : s, m ? s * 1.2 : s, s, c * (m ? 0.5 : 0.36), c * (m ? 0.12 : 0.33), c * (m ? 0.08 : 0.29), rr(5, 9)); this.CD[o + 27] = R01() < 0.35 ? rr(3, 9) : 0; }
      // smoking fragments drawing arcs through the air
      n = d > 60 ? 0 : N(bomb ? 10 : 7); for (let i = 0; i < n; i++) { const a = R01() * TAU, e = rr(0.4, 0.95), r = Math.sqrt(1 - e * e), v = rr(9, 17) * q; this._arc(x, y + 0.3, z, Math.cos(a) * r * v, e * v, Math.sin(a) * r * v, gy, k); }
      if (bar || bomb && L > 0.6) this.burn(x, gy, z, bar ? 9 : 8, bar ? 1.15 : 1.9); else this._emit('wisp', x, gy, z, 6, 1);
      return this;
    }
    // stateless preview of a ballistic arc: smoke puffs are dropped with staggered delays along the path
    _arc(x, y, z, vx, vy, vz, fl, k) {
      const D = this.D, n = 14, T = rr(0.5, 0.95); for (let i = 0; i < n; i++) { const t = T * (i + 0.5) / n, f = (1 - Math.exp(-0.7 * t)) / 0.7, py = y + vy * f - 4.9 * t * t; if (py < fl) break; const s = (1 - i / n) * 0.8 + 0.3, o = this.p(x + vx * f, py, z + vz * f, vx * 0.04, vy * 0.03, vz * 0.04, rr(0.8, 1.6), 0.06 * s, 0.30 * s * Math.sqrt(k), 0.17, 0.155, 0.14, 0.34 * s); D[o + AGE] = -t; D[o + DR] = 2; D[o + GR] = -0.15; D[o + TU] = 0.5; D[o + E0] = 0.36; D[o + E1] = 1; D[o + F0] = 8; D[o + FO] = 0.15; }
      const c = rr(0.7, 1.2); this.s(0, x, y, z, vx, vy, vz, T * 1.2, 10 * c, 4.4 * c, 1.2 * c, 0.022 * Math.sqrt(k), 0.7, 9.8, fl, 0.03, 0.3);
    }

    flashbang(x, y, z) {
      const D = this.D; this._amb(x, y, z); this.R.flashLight(x, y + 0.3, z, 0xeef4ff, 900, 34, 0.22); this.glow(x, y + 0.1, z, 2.4, 0.13, 60, 62, 66); this.glow(x, y + 0.1, z, 7, 0.24, 5, 5.3, 6); const fl = this.floorAt(x, y, z);
      for (let i = 0; i < 46; i++) { const a = R01() * TAU, e = rr(-0.3, 1), r = Math.sqrt(1 - e * e), v = rr(5, 22), c = rr(0.5, 1.2); this.s(0, x, y, z, Math.cos(a) * r * v, e * v, Math.sin(a) * r * v, rr(0.15, 0.6), 10 * c, 9.5 * c, 9 * c, 0.006, 2.6, 9.8, fl, 0.022, 0.4); }
      for (let i = 0; i < 16; i++) { const a = R01() * TAU, v = rr(1.5, 7), o = this.p(x, y + 0.05, z, Math.cos(a) * v, rr(0.2, 2.2), Math.sin(a) * v, rr(0.9, 2.2), 0.12, rr(0.5, 0.95), 0.66, 0.66, 0.67, 0.48); D[o + DR] = 5; D[o + GR] = -0.25; D[o + TU] = 0.6; D[o + E0] = 0.05; D[o + E1] = 1; D[o + FO] = 0.12; D[o + F0] = 4; }
    }

    // ---------------------------------------------------------------- smoke screens
    smoke(x, y, z) {
      const fl = this.floorAt(x, y + 0.2, z), e = this._emit('smoke', x, fl > -900 && y - fl < 1.5 ? fl + 0.12 : y, z, 13, 1), h = e.y + 1.2, M = 3.9; const x1 = this._free(x, h, z, 1, 0, M), x0 = this._free(x, h, z, -1, 0, M), z1 = this._free(x, h, z, 0, 1, M), z0 = this._free(x, h, z, 0, -1, M), up = this.world.raycast(x, h, z, 0, 1, 0, 3.4, BW.F.MOVE, this.hit), t = up ? up.t : 3.3;
      e.cx = x + (x1 - x0) / 2; e.cz = z + (z1 - z0) / 2; e.rx = (x1 + x0) / 2; e.rz = (z1 + z0) / 2; e.cy = e.y + 1.35; e.ry = Math.max(1.3, t - 0.15); const a = this._amb(x, h, z), m = (a[0] + a[1] + a[2]) / 6; e.ar = a[0] * 0.5 + m; e.ag = a[1] * 0.5 + m; e.ab = a[2] * 0.5 + m; return e;
    }
    marker(x, y, z) { for (const e of this.E) if (e.on && e.kind === 'marker' && Math.hypot(e.x - x, e.z - z) < 1.5) { e.t = Math.min(e.t, 1); return e; } return this._emit('marker', x, y + 0.05, z, 9, 1); }
    burn(x, y, z, dur, size) { return this._emit('fire', x, y, z, dur, size); }
    // 0..1 thickness of smoke-grenade clouds around a point
    smokeAt(x, y, z) { let m = 0; for (const e of this.E) if (e.on && e.kind === 'smoke') { const g = this._smG(e); if (g <= 0.1) continue; const d = Math.hypot((x - e.x - (e.cx - e.x) * g) / e.rx, (y - e.y - (e.cy - e.y) * g) / e.ry, (z - e.z - (e.cz - e.z) * g) / e.rz) / g; m = Math.max(m, U.smooth(1.05, 0.6, d)); } return m; }
    _smG(e) { return U.smooth(0.1, 1.5, e.t) * U.smooth(12.8, 11.2, e.t); }
    smokeBlocks(ax, ay, az, bx, by, bz) {
      for (const e of this.E) { if (!e.on || e.kind !== 'smoke') continue; const g = this._smG(e); if (g < 0.25) continue; const k = 1 / (g * 0.90), sx = k / e.rx, sy = k / e.ry, sz = k / e.rz, X = bx - ax, Y = by - ay, Z = bz - az, dx = X * sx, dy = Y * sy, dz = Z * sz, fx = (ax - e.x - (e.cx - e.x) * g) * sx, fy = (ay - e.y - (e.cy - e.y) * g) * sy, fz = (az - e.z - (e.cz - e.z) * g) * sz, A = dx * dx + dy * dy + dz * dz; if (A < 1e-6) continue; const B = fx * dx + fy * dy + fz * dz, C = fx * fx + fy * fy + fz * fz - 1, q = B * B - A * C; if (q <= 0) continue; const sq = Math.sqrt(q), t0 = Math.max(0, (-B - sq) / A), t1 = Math.min(1, (-B + sq) / A); if ((t1 - t0) * Math.hypot(X, Y, Z) > 1.5) return true; }
      return false;
    }
    _emitters() { this.E = []; for (let i = 0; i < 24; i++) this.E.push({ on: false, kind: '', x: 0, y: 0, z: 0, cx: 0, cy: 0, cz: 0, rx: 1, ry: 1, rz: 1, ar: 1, ag: 1, ab: 1, t: 0, dur: 0, acc: 0, acc2: 0, s: 1 }); this.TH = []; for (let i = 0; i < 16; i++) this.TH.push({ kind: '', x: 0, y: 0, z: 0, t: -9, d: 0 }); }
    _emit(kind, x, y, z, dur, s) { let b = null; for (const e of this.E) { if (!e.on) { b = e; break; } } if (!b) { b = this.E[0]; for (const e of this.E) if (e.kind !== 'smoke' && (b.kind === 'smoke' || e.dur - e.t < b.dur - b.t)) b = e; } b.on = true; b.kind = kind; b.x = x; b.y = y; b.z = z; b.cy = y; b.t = 0; b.dur = dur; b.acc = 0; b.acc2 = 0; b.s = s; return b; }
    _stepEmit(dt) {
      const D = this.D; for (const e of this.E) {
        if (!e.on) continue; e.t += dt; if (e.t >= e.dur) { e.on = false; continue; } const t = e.t;
        if (e.kind === 'smoke') {
          e.acc += dt * (t < 1.1 ? 52 : t < 9.2 ? 13 : 0); while (e.acc > 1) { e.acc--; this._amb(e.x, e.y + 1.2, e.z); const f = U.sat(t / 1.1), a = R01() * TAU, r = Math.sqrt(R01()) * 3.1 * (0.35 + 0.65 * f), h = R01() * R01() * 2.7 * (0.3 + 0.7 * f) + 0.45; let dx = Math.cos(a) * r, dy = h, dz = Math.sin(a) * r; const l = Math.hypot(dx, dy, dz); const hit = this.world.raycast(e.x, e.y + 0.3, e.z, dx / l, dy / l, dz / l, l + 0.6, BW.F.MOVE, this.hit); let k = hit ? Math.max(0.05, (hit.t - 0.6) / l) : 1; dx *= k; dy *= k; dz *= k; const from = t < 1.1 ? 0 : 0.55, dr = t < 1.1 ? 2.4 : 1.1, q = rr(0.93, 1.05), life = Math.min(rr(4.6, 6.6), 12.9 - t), o = this.p(e.x + dx * from, e.y + 0.15 + dy * from, e.z + dz * from, dx * (1 - from) * dr, dy * (1 - from) * dr, dz * (1 - from) * dr, life, t < 1.1 ? 0.35 : 0.8, rr(1.25, 1.8), 0.47 * q, 0.475 * q, 0.49 * q, 0.95); this._deep(o, dx, dy - 1.0, dz, 3.5, 0.62); D[o + DR] = dr; D[o + WN] = 0.012; D[o + TU] = 0.22; D[o + FI] = t < 1.1 ? 0.04 : 0.22; D[o + FO] = 0.62; D[o + E0] = 0; D[o + E1] = 0.45; D[o + F0] = rr(0, 6); D[o + F1] = rr(18, 27); D[o + SP] = 4; D[o + RV] = rs(0.22); D[o + FY] = e.y + 0.35; }
          if (t < 9) { e.acc2 += dt * 14; while (e.acc2 > 1) { e.acc2--; const a = R01() * TAU, v = rr(1, 3.4), o = this.p(e.x, e.y + 0.08, e.z, Math.cos(a) * v, rr(0.8, 2.6), Math.sin(a) * v, rr(0.5, 0.9), 0.05, rr(0.4, 0.7), 0.46, 0.465, 0.48, 0.75); D[o + SC] = 0.6; D[o + DR] = 3; D[o + E1] = 0.8; } }
        } else if (e.kind === 'marker') {
          e.acc += dt * 26; const f = U.smooth(e.dur, e.dur - 1.5, t); while (e.acc > 1) { e.acc--; this._amb(e.x, e.y + 1, e.z); const q = rr(0.8, 1.15), o = this.p(e.x + rs(0.05), e.y + 0.06, e.z + rs(0.05), rs(0.5), rr(1.7, 3.1), rs(0.5), rr(2.2, 3.8), 0.07, rr(0.75, 1.25), 0.36 * q, 0.022 * q, 0.030 * q, 0.84 * f); D[o + SC] = rr(0.35, 1.05); D[o + DR] = 0.75; D[o + GR] = -0.35; D[o + TU] = 1.0; D[o + WN] = 0.55; D[o + E0] = 0; D[o + E1] = 0.95; D[o + F0] = rr(2, 8); D[o + FO] = 0.2; D[o + FI] = 0.03; D[o + SP] = 1.5; if (R01() < 0.35) this.s(0, e.x, e.y + 0.05, e.z, rs(1.5), rr(1, 3.5), rs(1.5), rr(0.15, 0.4), 10, 2.2, 1.0, 0.004, 1.5, 9.8, e.y, 0.02, 0.3); }
        } else if (e.kind === 'fire') {
          const f = U.smooth(e.dur, e.dur * 0.55, t), s = e.s; e.acc += dt * 38 * (0.35 + 0.65 * f); while (e.acc > 1) { e.acc--; this._amb(e.x, e.y + 1, e.z); const a = R01() * TAU, r = Math.sqrt(R01()) * 0.75 * s, c = 1 - r / (1.1 * s), o = this.p(e.x + Math.cos(a) * r, e.y + 0.12, e.z + Math.sin(a) * r, -Math.cos(a) * 0.5, rr(1.0, 2.2) * s, -Math.sin(a) * 0.5, rr(0.40, 0.85) * (0.6 + 0.6 * c), 0.24 * s, rr(0.16, 0.44) * s * (0.5 + c), 1, 1, 1, 0.85 * f); D[o + BK] = 2; D[o + H0] = rr(0.75, 1.0); D[o + H1] = 1.35; D[o + DR] = 0.4; D[o + GR] = -2.2; D[o + ST] = 0.42; D[o + TU] = 2; D[o + F0] = rr(6, 14); D[o + F1] = 28; D[o + E0] = 0.1; D[o + E1] = 0.9; D[o + FI] = 0.12; D[o + FO] = 0.4; }
          e.acc2 += dt * 9 * (0.35 + 0.65 * f); while (e.acc2 > 1) { e.acc2--; const o = this.p(e.x + rs(0.3 * s), e.y + 0.9 * s, e.z + rs(0.3 * s), rs(0.3), rr(1.2, 2.2), rs(0.3), rr(2.8, 5.0), 0.35 * s, rr(1.2, 2.2) * s, 0.060, 0.055, 0.050, 0.66); D[o + SC] = rr(0.35, 1); D[o + DR] = 0.5; D[o + GR] = -0.5; D[o + TU] = 0.8; D[o + E1] = 1; D[o + FI] = 0.12; D[o + FO] = 0.2; D[o + F0] = 4; D[o + H0] = 0; if (R01() < 0.8 * f) this.s(1, e.x + rs(0.4 * s), e.y + rr(0.2, 0.8), e.z + rs(0.4 * s), rs(0.5), rr(1, 2.6), rs(0.5), rr(1, 2.6), 9, 3.2, 0.7, 0.008, 0.6, -0.5, 0, 0.012, 0.3); }
        } else if (e.kind === 'wisp') { e.acc += dt * 5 * (1 - t / e.dur); while (e.acc > 1) { e.acc--; this._amb(e.x, e.y + 0.5, e.z); const o = this.p(e.x + rs(0.7 * e.s), e.y + 0.05, e.z + rs(0.7 * e.s), rs(0.1), rr(0.35, 0.8), rs(0.1), rr(1.8, 3.2), 0.10, rr(0.35, 0.65), 0.20, 0.19, 0.18, 0.28); D[o + DR] = 0.4; D[o + GR] = -0.12; D[o + TU] = 0.7; D[o + E0] = 0.2; D[o + E1] = 1; D[o + F0] = 8; D[o + FO] = 0.15; D[o + FI] = 0.15; } }
      }
    }

    // ---------------------------------------------------------------- casings, glass, footsteps, trails
    shell(x, y, z, vx, vy, vz, wepId) {
      if (this.near(x, y, z) > 24) return; this._amb(x, y, z); const w = BW.WEAPONS && BW.WEAPONS[wepId], sg = wepId === 'breaker', k = wepId === 'longreach' ? 1.45 : w && w.pistol || wepId === 'wasp' ? 0.62 : 1; let i = this.shWep.indexOf(wepId); if (i < 0) { this.shWep.push(wepId); i = this.shWep.length - 1; }
      const o = sg ? this.c(4, x, y, z, vx, vy, vz, 0.030, 0.032, 0.030, 1, 1, 1, 6) : this.c(3, x, y, z, vx, vy, vz, 0.0235 * k, 0.0235 * k * (k < 0.7 ? 0.8 : 1), 0.0235 * k, 0.86, 0.56, 0.20, 5); this.CD[o + 28] = 0.42; this.CD[o + 29] = i;
      if (R01() < 0.5 && !((this.R.fx.ads || 0) > 0.4 && this.near(x, y, z) < 1.2)) { const q = this.p(x, y, z, vx * 0.35, vy * 0.35 + 0.1, vz * 0.35, 0.35, 0.012, 0.06, 0.5, 0.5, 0.5, 0.16); this.D[q + DR] = 5; this.D[q + E1] = 0.9; }
    }
    glass(p) {
      if (!p) return; const hx = p.hx, hy = p.hy, hz = p.hz, thin = hx < hz ? 0 : 2, area = 4 * hy * Math.max(hx, hz), d = this.near(p.x, p.y, p.z), n = Math.min(d > 40 ? 18 : 84, Math.round(26 + area * 20)); this._amb(p.x, p.y, p.z); const D = this.D, sd = thin === 0 ? Math.sign(p.x - this.camP.x) || 1 : Math.sign(p.z - this.camP.z) || 1;
      for (let i = 0; i < n; i++) { const x = p.x + rs(hx), y = p.y + rs(hy), z = p.z + rs(hz), v = rr(-0.6, 2.6) * sd, s = rr(0.018, 0.078) * (R01() < 0.2 ? 1.6 : 1), o = this.c(2, x, y, z, thin === 0 ? v : rs(0.6), rr(-0.4, 1.0), thin === 0 ? rs(0.6) : v, s, s * rr(0.7, 1.3), s, 0.62, 0.78, 0.80, rr(4, 9)); this.CD[o + 28] = 0.18; }
      const fl = this.floorAt(p.x, p.y, p.z); for (let i = 0; i < 26; i++) { const v = rr(-1, 3.5) * sd, o = this.p(p.x + rs(hx), p.y + rs(hy), p.z + rs(hz), thin === 0 ? v : rs(1), rr(-0.5, 1.6), thin === 0 ? rs(1) : v, rr(0.4, 0.9), rr(0.004, 0.010), 0.004, 0.8, 0.9, 0.92, 0.9); D[o + BK] = 3; D[o + GR] = 9.8; D[o + DR] = 0.5; D[o + ST] = 0.1; D[o + FY] = fl; D[o + WN] = 0; D[o + SC] = 2.2; }
      for (let i = 0; i < 6; i++) { const o = this.p(p.x + rs(hx), p.y + rs(hy), p.z + rs(hz), thin === 0 ? sd * 0.7 : rs(0.3), 0, thin === 0 ? rs(0.3) : sd * 0.7, rr(0.5, 1.0), 0.12, 0.45, 0.66, 0.71, 0.72, 0.17); D[o + E0] = 0.2; D[o + E1] = 1; }
    }
    step(x, y, z, surf, k) {
      const d = this.near(x, y, z); if (d > 30) return; const S = SURF[surf] || SURF.concrete; if (surf === 'metal' || surf === 'glass' || surf === 'wood' && k < 0.8) return; this._amb(x, y + 0.3, z); const n = surf === 'sand' ? 3 : 2, c = S.d, w = surf === 'sand' ? 1 : 0.15, g = (c[0] + c[1] + c[2]) / 3, q = k === undefined ? 1 : k, D = this.D;
      for (let i = 0; i < n; i++) { const a = R01() * TAU, o = this.p(x + rs(0.06), y + 0.03, z + rs(0.06), Math.cos(a) * rr(0.2, 0.8), rr(0.1, 0.35), Math.sin(a) * rr(0.2, 0.8), rr(0.5, 1.0), 0.04, rr(0.14, 0.26) * (0.7 + 0.5 * q), g + (c[0] - g) * w, g + (c[1] - g) * w, g + (c[2] - g) * w, 0.17 * q); D[o + DR] = 4; D[o + E0] = 0.1; D[o + E1] = 1; D[o + F0] = 5; D[o + FO] = 0.1; D[o + FY] = y + 0.03; }
    }
    slideDust(x, y, z, dx, dz) {
      this.slT = (this.slT || 0) + 1; if (this.near(x, y, z) > 40) return; this._amb(x, y + 0.3, z); const D = this.D; for (let i = 0; i < 2; i++) { const o = this.p(x + rs(0.18), y + 0.05, z + rs(0.18), dx * rr(0.5, 2.2) + rs(0.7), rr(0.15, 0.8), dz * rr(0.5, 2.2) + rs(0.7), rr(0.6, 1.3), 0.08, rr(0.26, 0.5), 0.53, 0.52, 0.50, 0.38); D[o + DR] = 3; D[o + GR] = -0.05; D[o + E0] = 0.05; D[o + E1] = 1; D[o + F0] = 3; D[o + FO] = 0.12; D[o + FY] = y + 0.05; }
      if (R01() < 0.4) { const o = this.p(x, y + 0.03, z, dx * 2 + rs(1.5), rr(0.8, 2.2), dz * 2 + rs(1.5), 0.45, rr(0.004, 0.008), 0.004, 0.2, 0.18, 0.15, 1); D[o + BK] = 3; D[o + GR] = 9.8; D[o + ST] = 0.25; D[o + FY] = y; }
    }
    // call every frame with the current position; spacing is handled here
    trail(x, y, z, kind) {
      kind = kind || 'missile'; let h = null, bd = 400, old = this.TH[0]; for (const q of this.TH) { if (q.t < old.t) old = q; if (q.kind === kind && this.t - q.t < 0.35) { const d = (q.x - x) * (q.x - x) + (q.y - y) * (q.y - y) + (q.z - z) * (q.z - z); if (d < bd) { bd = d; h = q; } } }
      if (!h) { h = old; h.kind = kind; h.x = x; h.y = y; h.z = z; h.d = 0; h.t = this.t; return; } const dx = x - h.x, dy = y - h.y, dz = z - h.z, L = Math.hypot(dx, dy, dz); h.t = this.t; const jet = kind === 'jet', nd = kind === 'nade', dr = kind === 'drone', sp = jet ? 1.9 : nd ? 0.22 : dr ? 0.8 : 0.34; let s = sp - h.d; if (L > 1e-4) {
        this._amb(x, y, z); const D = this.D; while (s <= L) { const t = s / L, px = h.x + dx * t, py = h.y + dy * t, pz = h.z + dz * t, dl = (1 - t) * 0.016; let o;
          if (jet) { o = this.p(px, py, pz, rs(0.3), rs(0.3), rs(0.3), rr(1.0, 1.8), 0.35, rr(0.9, 1.4), 0.55, 0.55, 0.57, 0.16); D[o + E1] = 1; } else if (nd) { o = this.p(px, py, pz, rs(0.1), rs(0.1), rs(0.1), rr(0.3, 0.55), 0.02, 0.07, 0.6, 0.6, 0.6, 0.14); D[o + E1] = 1; } else if (dr) { o = this.p(px, py, pz, rs(0.3), -0.6, rs(0.3), 0.7, 0.1, 0.35, 0.3, 0.3, 0.3, 0.08); D[o + E1] = 1; }
          else { o = this.p(px, py, pz, rs(0.25), rs(0.25) + 0.1, rs(0.25), rr(1.3, 2.4), 0.09, rr(0.42, 0.72), 0.62, 0.60, 0.58, 0.62); D[o + E0] = 0; D[o + E1] = 1; D[o + TU] = 0.5; D[o + FO] = 0.12; D[o + SP] = 2.5; if (R01() < 0.6) this.s(0, px, py, pz, rs(1.5) - dx / L * 6, rs(1.5) - dy / L * 6, rs(1.5) - dz / L * 6, rr(0.1, 0.35), 10, 5, 1.6, 0.006, 2, 4, -999, 0.02, 0); }
          D[o + AGE] = dl; D[o + F0] = 3 + R01() * 5; D[o + DR] = 1.2; s += sp; } h.d = L - (s - sp); if (!jet && !nd && !dr) this.glow(x, y, z, 0.55, 0.05, 9, 4.8, 1.7); } h.x = x; h.y = y; h.z = z;
    }

    // ================================================================ ambient life
    _life() {
      const un = this.un, quad = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);
      { // dust motes and drifting ash: a wrapped box that follows the camera, lit through the sun's shadow map
        const N = 420, g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(quad, 3)); g.setIndex([0, 1, 2, 0, 2, 3]); const a = new Float32Array(N * 4); for (let i = 0; i < a.length; i++) a[i] = R01(); g.setAttribute('i0', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = N;
        const vs = `attribute vec4 i0; uniform float uTime, uPix; varying vec2 vQ; varying vec4 vC; varying vec3 vW0; ${COMMON_VS} ${CORE_GLSL}
          void main(){ bool em = i0.w > 0.955; vec3 box = em ? vec3(26.0, 12.0, 26.0) : vec3(15.0, 8.0, 15.0); float s1 = i0.w * 97.0; vec3 dr = (em ? vec3(0.75, 0.42, -0.45) : vec3(0.22, 0.03, -0.12)) * uTime + vec3(sin(uTime * 0.35 + s1), sin(uTime * 0.27 + s1 * 1.7) * 0.6, cos(uTime * 0.31 + s1 * 0.6)) * (em ? 0.9 : 0.35);
            vec3 r = fract(i0.xyz + (dr - cameraPosition) / box) - 0.5, p = cameraPosition + r * box; vec3 e = abs(r) * 2.0; float ed = (1.0 - smoothstep(0.75, 1.0, e.x)) * (1.0 - smoothstep(0.75, 1.0, e.y)) * (1.0 - smoothstep(0.75, 1.0, e.z)); vec4 m = viewMatrix * vec4(p, 1.0); float z = -m.z, w = em ? 0.0075 : 0.0022 + 0.0034 * fract(s1), px = uPix * z * 1.1, k = 1.0; if (w < px) { k = w / px; k *= mix(k, 1.0, 0.35); w = px; }
            vec3 v = normalize(p - cameraPosition); float ph = 0.25 + 1.6 * pow(max(dot(v, ${SD}), 0.0), 6.0), tw = 0.55 + 0.45 * sin(uTime * (1.5 + fract(s1 * 1.3) * 2.0) + s1 * 3.0); vC = em ? vec4(vec3(7.0, 2.1, 0.45) * (0.4 + 0.6 * tw), -1.0) : vec4(${v3(SUN.col)} * ph * tw * 3.0, 1.0); vC.rgb *= k * ed * smoothstep(0.25, 1.0, z) * coreT(p); vW0 = p; vQ = position.xy; m.xy += position.xy * w; gl_Position = projectionMatrix * m; if (z < 0.15) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`;
        const fs = `varying vec2 vQ; varying vec4 vC; varying vec3 vW0; ${SHADOW_FS} void main(){ float f = max(1.0 - dot(vQ, vQ), 0.0); gl_FragColor = vec4(vC.rgb * f * (vC.a < 0.0 ? 1.0 : sunVis(vW0)), 0.0); }`;
        this.motes = new THREE.Mesh(g, new THREE.ShaderMaterial(Object.assign({ uniforms: un, vertexShader: vs, fragmentShader: fs }, PREMUL))); this.motes.frustumCulled = false; this.motes.renderOrder = 13; this.motes.visible = false; this.grp.add(this.motes);
      }
      { // gulls circling over the harbour
        const P = [], C = [], F = [], tri = (a, b, c, col) => { for (const v of [a, b, c]) { P.push(v[0], v[1], v[2]); F.push(Math.abs(v[0])); C.push(...(v[3] || col)); } }, W = [0.80, 0.80, 0.78], G = [0.46, 0.48, 0.52], K = [0.03, 0.03, 0.035];
        const sec = [[-0.30, 0.012, 0.012], [-0.22, 0.045, 0.045], [-0.02, 0.07, 0.065], [0.18, 0.035, 0.03], [0.30, 0.008, 0.008]]; for (let i = 0; i < 4; i++) for (let k = 0; k < 6; k++) { const q = (s, a) => [Math.cos(a) * s[1] , Math.sin(a) * s[2], s[0]], a0 = k / 6 * TAU, a1 = (k + 1) / 6 * TAU, A = q(sec[i], a0), B = q(sec[i], a1), D = q(sec[i + 1], a0), E = q(sec[i + 1], a1); tri(A, D, B, W); tri(B, D, E, W); }
        for (const f of [-1, 1]) { const a = [f * 0.05, 0.03, -0.13], b = [f * 0.05, 0.02, 0.08], c = [f * 0.34, 0.03, -0.18], d = [f * 0.34, 0.02, 0.05], e = [f * 0.68, 0.03, 0.02, K], g2 = [f * 0.52, 0.02, 0.05]; tri(a, b, c, G); tri(c, b, d, G); tri(c, d, e, G); tri(d, g2, e, G); } tri([-0.02, 0, 0.26], [0.02, 0, 0.26], [-0.09, 0, 0.42], W); tri([0.02, 0, 0.26], [0.09, 0, 0.42], [-0.09, 0, 0.42], W);
        const g = new THREE.InstancedBufferGeometry(), f = (a, n) => new THREE.BufferAttribute(new Float32Array(a), n); g.setAttribute('position', f(P, 3)); g.setAttribute('color', f(C, 3)); g.setAttribute('aF', f(F, 1)); const N = 11, a = new Float32Array(N * 4), b = new Float32Array(N * 4), rnd = U.rng(5); for (let i = 0; i < N; i++) { const far = i < 4; a.set([U.lerp(-45, 55, rnd()), U.lerp(far ? 10 : 13, 26, rnd()), far ? U.lerp(46, 58, rnd()) : U.lerp(60, 105, rnd()), U.lerp(7, 26, rnd())], i * 4); b.set([(rnd() < 0.5 ? -1 : 1) * U.lerp(5.5, 8.5, rnd()), rnd() * 6.3, rnd() * 9, U.lerp(0.95, 1.25, rnd())], i * 4); } g.setAttribute('i0', new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute('i1', new THREE.InstancedBufferAttribute(b, 4)); g.instanceCount = N;
        const vs = `attribute vec4 i0, i1; attribute float aF; attribute vec3 color; uniform float uGT; varying vec3 vC, vW, vF; varying float vM; ${COMMON_VS}
          void main(){ float an = uGT * i1.x / i0.w + i1.y, dir = sign(i1.x); vec3 c = i0.xyz + vec3(cos(an) * i0.w, sin(uGT * 0.23 + i1.z) * 1.6 + sin(an * 2.0) * 0.8, sin(an) * i0.w * 0.7); vec3 fw = normalize(vec3(-sin(an) * i0.w, cos(an * 2.0) * 0.7, cos(an) * i0.w * 0.7) * dir), rt = normalize(cross(fw, vec3(0.0, 1.0, 0.0))), up = cross(rt, fw); float bk = 0.38 * dir; vec3 r2 = rt * cos(bk) + up * sin(bk) * 1.0; up = cross(r2, fw);
            float fl = smoothstep(-0.15, 0.45, sin(uGT * 0.41 + i1.z * 2.0)), ph = uGT * 9.5 + i1.z * 7.0; float y = position.y + aF * aF * 0.28 + fl * (sin(ph) * aF * 0.75 + sin(ph - 1.1) * max(aF - 0.3, 0.0) * 0.9); vec3 P = c + (r2 * position.x + up * y - fw * position.z) * i1.w; vC = color; vW = P; float fm; vec3 fa; fogAt(P, fa, fm); vF = fa; vM = fm; gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.0); }`;
        const fs = `varying vec3 vC, vW, vF; varying float vM; void main(){ vec3 n = normalize(cross(dFdx(vW), dFdy(vW))); if (dot(n, cameraPosition - vW) < 0.0) n = -n; float d = dot(n, ${SD}); vec3 c = vC * (${SUN_E} * (max(d, 0.0) + max(-d, 0.0) * 0.35) + vec3(0.42, 0.47, 0.55) * (0.75 + 0.35 * n.y)); gl_FragColor = vec4(c * vM + vF, 1.0); }`;
        this.gulls = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: un, vertexShader: vs, fragmentShader: fs, side: THREE.DoubleSide, fog: false })); this.gulls.frustumCulled = false; this.gulls.visible = false; this.grp.add(this.gulls);
      }
      // distant smoke columns: base x y z, height, end radius, darkness
      this.colDef = [[-112, 6, -118, 112, 21, 0.080], [96, 8, -175, 130, 26, 0.10], [215, 4, -48, 118, 23, 0.11], [-190, 2, 150, 95, 20, 0.13]]; this.columns = false;
    }
    _columns(a) { // writes puffs of the distant plumes straight into the sorted soft-particle buffer
      let w = 0; const n = 17, t = this.un.uGT.value; for (const c of this.colDef) for (let j = n - 1; j >= 0; j--) {
        const T = 46, u = (t / T + j / n) % 1, h = Math.pow(u, 0.86), sd = (j * 7.13 + c[0]) % 6.28, k = c[5]; a[w] = c[0] + h * h * c[3] * 0.52 + Math.sin(sd * 5 + u * 3) * (1 + 7 * u); a[w + 1] = c[1] + h * c[3]; a[w + 2] = c[2] - h * h * c[3] * 0.28 + Math.cos(sd * 3 + u * 2) * (1 + 6 * u); a[w + 3] = c[4] * (0.20 + 0.95 * u); a[w + 4] = k; a[w + 5] = k * 0.96; a[w + 6] = k * 0.93; a[w + 7] = 0.92 * U.smooth(0, 0.05, u) * U.smooth(1, 0.45, u);
        a[w + 8] = sd + u * 0.9 * (j & 1 ? 1 : -1); a[w + 9] = 1 + u * 26; a[w + 10] = 0; a[w + 11] = u * 0.55; a[w + 12] = 0.8; a[w + 13] = 0.95; a[w + 14] = 1.2; a[w + 15] = 1; a[w + 16] = a[w + 17] = a[w + 18] = 0; a[w + 19] = j & 2 ? -1 : 1; w += 20;
      } return w / 20;
    }
    setAmbient(on) { this.ambient = !!on; this.motes.visible = this.gulls.visible = this.columns = !!on; }

    // ================================================================ models
    _mat() { return BW.dynMat({ vertexColors: true, roughness: 1, metalness: 1 }, { gun: true, key: 'fx' }); }
    nadeMesh(kind) {
      this.nadeP = this.nadeP || { frag: [], flash: [], smoke: [] }; const pool = this.nadeP[kind] || this.nadeP.frag; for (const m of pool) if (!m.parent) { m.rotation.set(0, 0, 0); m.scale.setScalar(1); m.visible = true; return m; }
      this.nadeG = this.nadeG || {}; const me = new THREE.Mesh(this.nadeG[kind] || (this.nadeG[kind] = nadeGeo(kind)), this._mat()), t = [0, 0, 0]; me.castShadow = true; me.onBeforeRender = () => { const e = me.matrixWorld.elements; BW.probeAt(e[12], e[13] + 0.2, e[14], t); me.material.userData.uIrr.value.setRGB(t[0] + 0.08, t[1] + 0.09, t[2] + 0.1); }; me.userData.kind = kind; pool.push(me); return me;
    }
    _pool(key, build) { const l = this[key] || (this[key] = []); for (const g of l) if (!g.parent) { g.position.set(0, 0, 0); g.rotation.set(0, 0, 0); g.scale.setScalar(1); g.visible = true; return g; } const g = build(this); l.push(g); return g; }
    makeJet() { return this._pool('jets', buildJet); }
    makeDrone() { return this._pool('drones', buildDrone); }

    // Draws one of everything off-screen so that no program, texture or buffer is created during play. Call it once
    // after the environment maps are set, before the first match.
    prewarm() {
      const R = this.R, y = -60, am = this.ambient; this.setAmbient(true); this._amb(0, 1, 0); for (let b = 0; b < 4; b++) { const o = this.p(0, y, 0, 0, 0, 0, 9, 1, 1, 1, 1, 1, 1); this.D[o + BK] = b; } for (let k = 0; k < 4; k++) this.s(k, 0, y, 0, 0, 1, 0, 9, 1, 1, 1, 0.1, 0, 0, 0, 0.1, 0); this.line(0, y, 0, 1, y, 0, 9, 1, 1); this.shock(0, y, 0, 1, 9, 1); this.smoke(0, 0, -20).t = 3;
      for (let t = 0; t < 5; t++) { const o = this.c(t, 0, y, 0, 0, 0, 0, 0.1, 0.1, 0.1, 1, 1, 1, 9); this.CD[o + 23] = 1; } this.decal(0, 0, y, 0, 0, 1, 0, 1, 9, 1); const tmp = new THREE.Group(); tmp.position.y = y; tmp.add(this.makeJet(), this.makeDrone(), this.nadeMesh('frag'), this.nadeMesh('flash'), this.nadeMesh('smoke')); tmp.traverse(o => { o.frustumCulled = false; }); R.scene.add(tmp);
      this.update(0.001, R.cam); if (R.r.compile) R.r.compile(R.scene, R.cam); R.render(0.001, false); this.update(0.001, R.cam); R.render(0.001, false); R.scene.remove(tmp); tmp.traverse(o => { if (o.isMesh) o.frustumCulled = true; }); while (tmp.children.length) tmp.remove(tmp.children[0]); this.setAmbient(am); this.clear(); R.lumReset = true;
    }

    // ================================================================ frame
    update(dt, cam) {
      const R = this.R, un = this.un; if (cam) { this.camP.x = cam.position.x; this.camP.y = cam.position.y; this.camP.z = cam.position.z; cam.getWorldDirection(this.fwd); } this.t += dt; un.uTime.value = this.t;
      un.uPrevVP.value.copy(this.vp); un.uFogD.value = R.scene.fog ? R.scene.fog.density : 0; if (cam) un.uPix.value = 2 * Math.tan(cam.fov * PI / 360) / (R.h || 900);
      const rt = R.rtW, ok = rt && rt.samples > 0 && rt.depthTexture; un.uDepth.value = ok ? rt.depthTexture : this.noDepth; un.uPrev.value = ok ? rt.texture : this.noDepth; if (cam) un.uDP.value.set(cam.near, cam.far, ok ? 1 : 0);
      const sh = R.sun && R.sun.shadow, sm = sh && sh.map && sh.map.depthTexture; if (sm && sm.compareFunction) { un.uSh.value = sm; un.uShM.value.copy(sh.matrix); un.uShOn.value = 1; } else { un.uSh.value = null; un.uShOn.value = 0; }
      if (R.pl) for (let i = 0; i < 2; i++) { const l = R.pl[i], v = i ? un.uL1.value : un.uL0.value, c = i ? un.uC1.value : un.uC0.value; v.set(l.position.x, l.position.y, l.position.z, l.distance || 1); const p = l.userData.life > 0 ? l.intensity : 0; c.set(l.color.r * p, l.color.g * p, l.color.b * p); }
      this._stepEmit(dt); this._stepCores(); this._stepSoft(dt); this._stepChips(dt); this._flushDecals();
      const K = this.K; K.me.visible = this.t < this.kEnd; if (this.k1 >= this.k0) { this._push(K, this.k0, this.k1 + 1); if (this.k1 + 1 > K.g.instanceCount) K.g.instanceCount = this.k1 + 1; this.k0 = NP; this.k1 = -1; }
      const V = this.V; V.me.visible = this.t < this.vEnd; if (this.v1 >= this.v0) { this._push(V, this.v0, this.v1 + 1); this.v0 = NL; this.v1 = -1; } this.W.me.visible = this.t < this.wEnd && !!ok;
      if (this._lifeStep) this._lifeStep(dt, cam);
    }
    clear() {
      this.ns = 0; this.nc = 0; this.kEnd = this.vEnd = this.wEnd = this.dEnd = 0; this.dM.count = 0; this.di = 0; for (const e of this.E) e.on = false; for (const o of this.un.uOc.value) o.w = 0; this.inSmoke = this.un.uIn.value = 0; for (const h of this.TH) h.t = -9; this.t = 0; this.un.uTime.value = 0;
      const k = this.K.a; for (let i = 0; i < NP; i++) k[i * 20 + 7] = 0; this.K.g.instanceCount = 0; this.ki = 0; this.k0 = NP; this.k1 = -1; for (let i = 0; i < NL; i++) this.V.a[i * 12 + 3] = -1e3; this.v0 = 0; this.v1 = NL - 1; for (let i = 0; i < 4; i++) this.W.a[i * 8 + 4] = -1e3; this.W.b.needsUpdate = true;
    }
  }

  // ================================================================== models (gun-shader vertex format, -z is forward)
  const PT = { hull: [[0.135, 0.145, 0.160], 0.10, 0.46], hull2: [[0.085, 0.092, 0.104], 0.10, 0.5], hull3: [[0.21, 0.22, 0.235], 0.08, 0.44], blk: [[0.012, 0.012, 0.013], 0, 0.85], can: [[0.018, 0.020, 0.022], 0.25, 0.05], blue: [[0.03, 0.17, 0.36], 0, 0.45], wht: [[0.62, 0.62, 0.58], 0, 0.5], yel: [[0.60, 0.36, 0.03], 0, 0.55], noz: [[0.10, 0.085, 0.075], 0.85, 0.42], olive: [[0.075, 0.085, 0.045], 0, 0.62], sg: [[0.16, 0.18, 0.17], 0, 0.6], redp: [[0.42, 0.025, 0.02], 0, 0.5], nato: [[0.11, 0.12, 0.08], 0.05, 0.62], nato2: [[0.055, 0.06, 0.045], 0.1, 0.66] };
  // smooth loft through super-elliptic sections: [z, y, halfWidth, halfHeightTop, halfHeightBottom, exponent, x]
  function loft(sec, n) {
    const P = [], I = [], sub = 3, R = []; const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t); for (let i = 0; i < sec.length - 1; i++) for (let j = 0; j < sub; j++) { const a = sec[Math.max(0, i - 1)], b = sec[i], c = sec[i + 1], d = sec[Math.min(sec.length - 1, i + 2)]; R.push([0, 1, 2, 3, 4, 5, 6].map(k => { const v = k === 0 || k === 5 ? U.lerp(b[k] || 0, c[k] || 0, j / sub) : cr(a[k] || 0, b[k] || 0, c[k] || 0, d[k] || 0, j / sub); return k >= 2 && k <= 4 ? Math.max(0.004, v) : v; })); } R.push(sec[sec.length - 1].concat(sec[sec.length - 1].length < 7 ? [0] : []));
    for (const r of R) for (let k = 0; k < n; k++) { const a = k / n * TAU, c = Math.cos(a), s = Math.sin(a), e = 2 / (r[5] || 2); P.push((r[6] || 0) + Math.sign(c) * Math.pow(Math.abs(c), e) * r[2], r[1] + Math.sign(s) * Math.pow(Math.abs(s), e) * (s > 0 ? r[3] : r[4]), r[0]); }
    for (let i = 0; i < R.length - 1; i++) for (let k = 0; k < n; k++) { const a = i * n + k, b = i * n + (k + 1) % n; I.push(a, b, a + n, b, b + n, a + n); } const c0 = P.length / 3; P.push(R[0][6] || 0, R[0][1], R[0][0]); const l = R[R.length - 1]; P.push(l[6] || 0, l[1], l[0]); for (let k = 0; k < n; k++) { I.push(c0, (k + 1) % n, k); const b = (R.length - 1) * n; I.push(c0 + 1, b + k, b + (k + 1) % n); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setIndex(I); g.computeVertexNormals(); return g;
  }
  // double-wedge aerofoil between a root chord and a tip chord; every point is [x, y, z]
  function foil(rl, rt, tl, tt, t0, t1, up) {
    const st = [0, 0.18, 0.62, 1], th = [0.03, 1, 0.8, 0.03], q = [], u = up || [0, 1, 0]; for (const [l, t, k] of [[rl, rt, t0], [tl, tt, t1]]) for (const s of [1, -1]) for (let i = 0; i < 4; i++) { const d = th[i] * k * 0.5 * s; q.push([U.lerp(l[0], t[0], st[i]) + u[0] * d, U.lerp(l[1], t[1], st[i]) + u[1] * d, U.lerp(l[2], t[2], st[i]) + u[2] * d]); }
    const P = [], f = (a, b, c, d) => { for (const i of [a, b, c, a, c, d]) P.push(...q[i]); }; for (let i = 0; i < 3; i++) { f(i, i + 1, i + 9, i + 8); f(i + 5, i + 4, i + 12, i + 13); f(i + 8, i + 9, i + 13, i + 12); f(i + 1, i, i + 4, i + 5); } f(0, 8, 12, 4); f(3, 7, 15, 11);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.computeVertexNormals(); const n = g.attributes.normal, p = g.attributes.position, c = [0, 1, 2].map(k => (rl[k] + rt[k] + tl[k] + tt[k]) / 4); // make every face point outwards
    for (let i = 0; i < p.count; i += 3) { const m = [0, 1, 2].map(k => (p.array[i * 3 + k] + p.array[i * 3 + 3 + k] + p.array[i * 3 + 6 + k]) / 3 - c[k]); if (m[0] * n.array[i * 3] + m[1] * n.array[i * 3 + 1] + m[2] * n.array[i * 3 + 2] < 0) for (let k = 0; k < 3; k++) { const a = p.array[i * 3 + 3 + k]; p.array[i * 3 + 3 + k] = p.array[i * 3 + 6 + k]; p.array[i * 3 + 6 + k] = a; } } g.computeVertexNormals(); return g;
  }
  const glowM = (r, g, b, o) => new THREE.MeshBasicMaterial(Object.assign({ color: new THREE.Color(r, g, b), fog: false }, o));
  const ADD = { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor };

  function nadeGeo(kind) {
    const b = new BW.GB();
    if (kind === 'frag') { b.push(loft([[-0.042, 0, 0.012, 0.012, 0.012], [-0.034, 0, 0.024, 0.024, 0.024], [-0.012, 0, 0.0325, 0.0325, 0.0325], [0.012, 0, 0.0325, 0.0325, 0.0325], [0.032, 0, 0.022, 0.022, 0.022], [0.038, 0, 0.013, 0.013, 0.013]], 18).rotateX(-PI / 2), PT.olive); for (let i = -1; i <= 1; i++) b.push(new THREE.TorusGeometry(0.0324 - Math.abs(i) * 0.0022, 0.0011, 5, 24).rotateX(PI / 2), PT.blk, b.mtx(0, i * 0.013, 0)); b.push(new THREE.TorusGeometry(0.0262, 0.0021, 5, 24).rotateX(PI / 2), PT.yel, b.mtx(0, 0.0275, 0)); }
    else { const f = kind === 'flash', c = f ? PT.blk : PT.sg; b.cy(0, -0.004, 0, 0.0262, 0.086, c, 20).cy(0, 0.040, 0, 0.0285, 0.008, f ? 'steel' : PT.sg, 20).cy(0, -0.049, 0, 0.0285, 0.008, f ? 'steel' : PT.sg, 20).cy(0, f ? 0.028 : 0.012, 0, 0.0268, f ? 0.008 : 0.022, f ? PT.blue : PT.wht, 20); if (f) for (let j = 0; j < 3; j++) for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + j * 0.5; b.push(new THREE.CylinderGeometry(0.0058, 0.0058, 0.004, 10).rotateX(PI / 2).rotateY(a), 'steel', b.mtx(Math.sin(a) * 0.0255, 0.010 - j * 0.020, Math.cos(a) * 0.0255)); } else b.cy(0, -0.014, 0, 0.0266, 0.006, PT.redp, 20); }
    const y = 0.046; b.cy(0, y + 0.002, 0, 0.0125, 0.014, 'steel', 14).box(0.002, y + 0.013, 0, 0.020, 0.010, 0.013, 'steel').box(0.024, y + 0.006, 0, 0.026, 0.0035, 0.012, 'alu', 0, 0, -0.55).box(0.0365, y - 0.034, 0, 0.0035, 0.062, 0.012, 'alu', 0, 0, 0.06).ring(-0.019, y + 0.012, 0, 0.0115, 0.0013, 'bright', 18); return b.all();
  }

  // -------- strike jet: cranked-arrow wing, twin canted fins, twin engines, 15 m long
  function buildJet(fx) {
    if (!fx.jetG) {
      const b = new BW.GB(), H = PT.hull, D = PT.hull2, L = PT.hull3, side = f => { for (const s of [-1, 1]) f(s); };
      b.push(loft([[-7.9, -0.10, 0.03, 0.03, 0.03, 2], [-7.2, -0.08, 0.20, 0.17, 0.15, 2], [-6.2, -0.02, 0.42, 0.36, 0.32, 1.9], [-5.0, 0.05, 0.62, 0.52, 0.42, 1.8], [-3.6, 0.10, 0.80, 0.64, 0.50, 1.75], [-1.8, 0.12, 1.02, 0.66, 0.56, 1.9], [0.5, 0.10, 1.25, 0.60, 0.56, 2.2], [2.8, 0.08, 1.30, 0.50, 0.50, 2.4], [4.8, 0.06, 1.20, 0.40, 0.42, 2.5], [6.1, 0.05, 1.02, 0.30, 0.32, 2.4]], 28), H);
      b.push(loft([[-5.35, 0.42, 0.05, 0.03, 0.05], [-4.8, 0.50, 0.30, 0.26, 0.2], [-4.0, 0.60, 0.41, 0.42, 0.2], [-3.1, 0.64, 0.42, 0.42, 0.2], [-2.0, 0.62, 0.34, 0.28, 0.2], [-0.9, 0.60, 0.12, 0.10, 0.1]], 20), PT.can); b.box(0, 1.02, -3.55, 0.70, 0.035, 0.06, D); b.push(loft([[-1.6, 0.62, 0.20, 0.16, 0.2], [0.6, 0.60, 0.30, 0.16, 0.2], [3.4, 0.46, 0.22, 0.12, 0.2], [5.6, 0.34, 0.08, 0.05, 0.1]], 14), D);
      side(s => {
        // intake trunk, lip and dark mouth
        b.push(loft([[-2.75, -0.12, 0.36, 0.40, 0.42, 5, s * 1.18], [-1.4, -0.12, 0.44, 0.44, 0.46, 5, s * 1.16], [1.4, -0.08, 0.52, 0.42, 0.46, 3.6, s * 0.98], [4.4, 0.0, 0.50, 0.42, 0.46, 2.4, s * 0.68], [6.0, 0.02, 0.46, 0.44, 0.46, 2, s * 0.60]], 20), H); b.rbox(s * 1.18, -0.12, -2.77, 0.62, 0.70, 0.04, 0.012, PT.blk); b.box(s * 0.835, -0.10, -2.45, 0.05, 0.86, 1.3, D); b.box(s * 1.18, 0.30, -2.62, 0.76, 0.05, 0.36, L, 0.05); b.box(s * 1.18, -0.55, -2.5, 0.76, 0.05, 0.36, L, -0.05); b.box(s * 1.55, -0.12, -2.58, 0.05, 0.84, 0.36, L);
        // nozzle petals
        b.cz(s * 0.60, 0.02, 5.9, 6.55, 0.47, 0.44, PT.noz, 20); b.cz(s * 0.60, 0.02, 6.55, 7.15, 0.44, 0.33, PT.noz, 20, true); for (let i = 0; i < 16; i++) { const a = i / 16 * TAU; b.box(s * 0.60 + Math.cos(a) * 0.392, 0.02 + Math.sin(a) * 0.392, 6.84, 0.018, 0.10, 0.62, PT.blk, 0, 0, a); }
        // strake, cranked wing, control surfaces
        b.push(foil([s * 0.55, 0.16, -4.9], [s * 0.9, 0.12, -0.6], [s * 1.35, 0.12, -1.9], [s * 1.35, 0.10, -0.6], 0.10, 0.06), D);
        b.push(foil([s * 1.0, 0.10, -1.7], [s * 1.0, 0.06, 4.6], [s * 3.4, 0.05, 1.35], [s * 3.4, 0.02, 4.2], 0.34, 0.20), H); b.push(foil([s * 3.4, 0.05, 1.35], [s * 3.4, 0.02, 4.2], [s * 5.9, -0.06, 3.35], [s * 5.9, -0.08, 4.55], 0.20, 0.06), H);
        b.box(s * 2.2, 0.052, 4.12, 2.2, 0.03, 0.03, PT.blk, 0, s * 0.13); b.box(s * 4.6, 0.035, 3.98, 2.3, 0.025, 0.03, PT.blk, 0, s * -0.12, s * -0.035); b.box(s * 3.4, 0.10, 2.8, 0.03, 0.06, 2.6, D);
        b.push(foil([s * 0.98, 0.02, 4.9], [s * 0.98, 0.02, 6.9], [s * 2.95, -0.04, 6.5], [s * 2.95, -0.04, 7.45], 0.13, 0.05), H);
        // canted fin with a coloured tip band
        const c = s * 0.42, u = [Math.cos(c), -Math.sin(c) * 1, 0]; b.push(foil([s * 1.02, 0.28, 3.0], [s * 1.02, 0.28, 6.1], [s * 1.78, 1.92, 5.25], [s * 1.78, 1.92, 6.55], 0.16, 0.08, u), H); b.push(foil([s * 1.78, 1.92, 5.25], [s * 1.78, 1.92, 6.55], [s * 1.90, 2.18, 5.62], [s * 1.90, 2.18, 6.62], 0.085, 0.05, u), PT.blue); b.push(foil([s * 0.85, -0.38, 4.6], [s * 0.85, -0.38, 5.8], [s * 1.12, -0.95, 5.3], [s * 1.12, -0.95, 5.9], 0.07, 0.04, u), D);
        // pylons, stores, wing-tip rails
        for (const [x, z, m] of [[2.35, 1.9, 0], [3.75, 2.7, 1]]) { b.push(foil([s * x, 0.02, z - 0.5], [s * x, 0.02, z + 0.9], [s * x, -0.26, z - 0.3], [s * x, -0.26, z + 0.8], 0.07, 0.07, [1, 0, 0]), D); if (m) { b.cz(s * x, -0.36, z - 1.4, z + 1.35, 0.085, 0.085, PT.wht, 12); b.push(new THREE.SphereGeometry(0.085, 12, 8).scale(1, 1, 2.2), PT.blk, b.mtx(s * x, -0.36, z - 1.4)); } else { b.push(loft([[-1.35, 0, 0.02, 0.02, 0.02], [-0.9, 0, 0.15, 0.15, 0.15], [0.4, 0, 0.17, 0.17, 0.17], [1.1, 0, 0.10, 0.10, 0.10]], 14), PT.olive, b.mtx(s * x, -0.43, z + 0.1)); b.push(new THREE.TorusGeometry(0.162, 0.012, 5, 18), PT.yel, b.mtx(s * x, -0.43, z - 0.55)); } for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + PI / 4, cy = m ? -0.36 : -0.43, zz = m ? z + 1.15 : z + 1.05; b.box(s * x + Math.cos(a) * 0.17, cy + Math.sin(a) * 0.17, zz, 0.20, 0.012, 0.26, D, 0, 0, a); } }
        b.cz(s * 5.93, -0.07, 2.7, 4.9, 0.05, 0.05, D, 8); b.cz(s * 5.95, -0.07, 1.75, 4.55, 0.065, 0.065, PT.wht, 10); b.push(new THREE.SphereGeometry(0.065, 10, 8).scale(1, 1, 2.4), PT.blk, b.mtx(s * 5.95, -0.07, 1.75)); for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + PI / 4; b.box(s * 5.95 + Math.cos(a) * 0.12, -0.07 + Math.sin(a) * 0.12, 4.38, 0.15, 0.010, 0.22, D, 0, 0, a); b.box(s * 5.95 + Math.cos(a) * 0.10, -0.07 + Math.sin(a) * 0.10, 2.35, 0.12, 0.010, 0.16, D, 0, 0, a); }
        b.box(s * 2.1, 0.125, 0.9, 0.55, 0.012, 0.55, PT.blue, 0, PI / 4, s * -0.03); b.box(s * 2.1, 0.130, 0.9, 0.30, 0.012, 0.30, L, 0, PI / 4, s * -0.03);
      });
      b.cz(0, -0.10, -7.85, -8.9, 0.022, 0.008, 'steel', 6); b.box(0, 0.44, -5.6, 0.30, 0.02, 0.9, PT.blk, 0.10); b.box(0, 0.78, 0.4, 0.06, 0.24, 0.5, D, -0.3); b.push(loft([[-4.7, -0.42, 0.06, 0.05, 0.05], [-4.5, -0.46, 0.16, 0.12, 0.14], [-4.1, -0.45, 0.15, 0.12, 0.12], [-3.8, -0.42, 0.04, 0.04, 0.04]], 12), PT.can); fx.jetG = b.all(); fx.jetG.computeBoundingSphere();
      // afterburner plume: nested additive cones with shock diamonds
      fx.jetF = new THREE.CylinderGeometry(0.30, 0.03, 3.4, 18, 14, true).rotateX(-PI / 2).translate(0, 0, 1.7); fx.jetFM = new THREE.ShaderMaterial(Object.assign({ fog: false, uniforms: { uGT: BW.GU.uTime }, vertexShader: 'varying vec2 vU; varying float vR; void main(){ vU = uv; vec4 m = modelViewMatrix * vec4(position, 1.0); vec3 n = normalize(normalMatrix * vec3(position.xy, 0.0)); vR = abs(dot(n, normalize(m.xyz))); gl_Position = projectionMatrix * m; }', fragmentShader: 'uniform float uGT; varying vec2 vU; varying float vR; void main(){ float t = 1.0 - vU.y; float d = 0.55 + 0.45 * cos(t * 30.0 - 0.6); float a = pow(1.0 - t, 1.6) * vR * (0.75 + 0.25 * sin(uGT * 71.0 + t * 9.0)); vec3 c = mix(vec3(9.0, 4.6, 2.4), vec3(2.2, 0.75, 1.1), smoothstep(0.0, 0.6, t)); gl_FragColor = vec4(c * a * (0.45 + d), 0.0); }' }, ADD));
      fx.jetFM.vertexShader = fx.jetFM.vertexShader; fx.jetD = new THREE.CircleGeometry(0.33, 20); fx.jetDM = glowM(13, 5.2, 1.9, { side: THREE.DoubleSide });
    }
    const g = new THREE.Group(), m = fx._mat(), me = new THREE.Mesh(fx.jetG, m), t = [0, 0, 0]; me.castShadow = true; g.add(me); const fl = []; for (const s of [-1, 1]) { const f = new THREE.Mesh(fx.jetF, fx.jetFM); f.position.set(s * 0.60, 0.02, 7.0); f.renderOrder = 12; g.add(f); fl.push(f); const d = new THREE.Mesh(fx.jetD, fx.jetDM); d.position.set(s * 0.60, 0.02, 6.72); g.add(d); }
    const nav = new THREE.SphereGeometry(0.07, 8, 6); [[-5.98, -0.02, 3.3, 8, 0.4, 0.3], [5.98, -0.02, 3.3, 0.3, 7, 1.2]].forEach(q => { const n = new THREE.Mesh(nav, glowM(q[3], q[4], q[5])); n.position.set(q[0], q[1], q[2]); g.add(n); }); let T = R01() * 9;
    g.tick = dt => { T += dt; const k = 0.92 + 0.10 * Math.sin(T * 57) + 0.06 * Math.sin(T * 91); fl[0].scale.set(1, 1, k); fl[1].scale.set(1, 1, 1.98 - k); BW.probeAt(U.clamp(g.position.x, -60, 60), 9, U.clamp(g.position.z, -40, 40), t); m.userData.uIrr.value.setRGB(t[0] + 0.15, t[1] + 0.17, t[2] + 0.2); }; g.tick(0); return g;
  }

  // -------- attack drone: four ducted tilt-rotors around an armoured pod, chin sensor, twin guns, micro-missiles; 2.7 m across
  function buildDrone(fx) {
    if (!fx.drG) {
      const b = new BW.GB(), A = PT.nato, D = PT.nato2;
      b.push(loft([[-0.98, -0.04, 0.05, 0.03, 0.04, 2.6], [-0.84, -0.02, 0.17, 0.10, 0.11, 2.8], [-0.52, 0.02, 0.25, 0.17, 0.15, 3], [-0.05, 0.04, 0.27, 0.20, 0.17, 3.2], [0.42, 0.04, 0.23, 0.18, 0.15, 3], [0.80, 0.05, 0.14, 0.11, 0.09, 2.6], [1.02, 0.06, 0.07, 0.06, 0.05, 2.4]], 24), A);
      b.rbox(0, 0.225, 0.02, 0.30, 0.07, 0.66, 0.025, D); for (let i = 0; i < 6; i++) b.box(0, 0.262, -0.20 + i * 0.075, 0.22, 0.012, 0.03, PT.blk); b.rbox(0, 0.13, -0.50, 0.26, 0.10, 0.30, 0.03, D, 0.28); b.box(0, 0.155, -0.655, 0.18, 0.030, 0.02, PT.can, 0.28);
      for (const s of [-1, 1]) { b.push(foil([s * 0.10, 0.12, 0.62], [s * 0.10, 0.12, 0.98], [s * 0.36, 0.48, 0.92], [s * 0.36, 0.48, 1.10], 0.04, 0.02, [0.8, -0.55 * s, 0]), D); b.box(s * 0.375, 0.485, 1.01, 0.02, 0.03, 0.17, PT.redp);
        for (const f of [-1, 1]) { const x = s * 0.93, z = f * 0.62 + 0.02; b.tube([[s * 0.18, 0.05, f * 0.32, 0.065], [s * 0.36, 0.10, f * 0.42, 0.050], [s * 0.50, 0.12, f * 0.50, 0.042]], D, 8); b.push(new THREE.LatheGeometry([[0.435, -0.055], [0.455, -0.07], [0.475, -0.03], [0.478, 0.03], [0.462, 0.065], [0.440, 0.06], [0.428, 0.02], [0.435, -0.055]].map(a => new THREE.Vector2(a[0], a[1])), 36), A, b.mtx(x, 0.13, z)); for (let i = 0; i < 3; i++) { const a = i / 3 * PI + 0.4; b.box(x, 0.092, z, 0.87, 0.018, 0.022, D, 0, a); } b.cy(x, 0.115, z, 0.062, 0.09, D, 14); b.box(x + s * 0.474, 0.13, z, 0.012, 0.045, 0.16, f < 0 ? PT.redp : PT.yel); }
        // missile racks and guns
        b.rbox(s * 0.40, -0.10, -0.02, 0.24, 0.10, 0.10, 0.01, D); b.rbox(s * 0.44, -0.17, -0.04, 0.22, 0.15, 0.52, 0.012, D); for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) { const x = s * 0.44 + (j - 1) * 0.066, y = -0.135 - i * 0.068; b.cz(x, y, -0.300, -0.306, 0.028, 0.028, PT.blk, 12); b.push(new THREE.SphereGeometry(0.020, 10, 6), PT.redp, b.mtx(x, y, -0.300)); }
        b.cz(s * 0.105, -0.185, -0.30, -0.98, 0.016, 0.014, 'steel', 10); b.cz(s * 0.105, -0.185, -0.98, -1.08, 0.023, 0.023, 'steel', 10); b.rbox(s * 0.105, -0.175, -0.18, 0.075, 0.085, 0.34, 0.012, D); b.tube([[s * 0.22, -0.13, 0.26, 0.018], [s * 0.34, -0.40, 0.34, 0.016], [s * 0.36, -0.43, 0.10, 0.015], [s * 0.36, -0.43, -0.36, 0.015]], D, 7); }
      b.cy(0, -0.175, -0.66, 0.075, 0.05, D, 16); b.push(new THREE.SphereGeometry(0.098, 20, 14), PT.blk, b.mtx(0, -0.255, -0.66)); b.cz(0, -0.255, -0.735, -0.775, 0.050, 0.046, 'steel', 18); b.box(0.058, -0.235, -0.735, 0.03, 0.03, 0.03, PT.can); for (const x of [-0.05, 0.06]) b.cz(x, 0.34, 0.55, 0.555, 0.004, 0.004, PT.blk, 4); b.push(new THREE.CylinderGeometry(0.004, 0.006, 0.42, 5), PT.blk, b.mtx(0.09, 0.42, 0.34, 0.25)); b.push(new THREE.CylinderGeometry(0.004, 0.006, 0.32, 5), PT.blk, b.mtx(-0.09, 0.38, 0.40, 0.25)); fx.drG = b.all();
      const r = new BW.GB(); for (let i = 0; i < 5; i++) { const a = i / 5 * TAU; r.push(new THREE.BoxGeometry(0.36, 0.007, 0.062).rotateX(0.32).translate(0.235, 0, 0).rotateY(a), PT.blk); } r.cy(0, 0.02, 0, 0.045, 0.07, PT.nato2, 14); fx.drR = r.all();
      fx.drB = new THREE.RingGeometry(0.05, 0.425, 40, 1).rotateX(-PI / 2); fx.drBM = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, uniforms: { uGT: BW.GU.uTime }, vertexShader: 'varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'uniform float uGT; varying vec2 vP; void main(){ float r = length(vP) / 0.425, a = atan(vP.y, vP.x); float s = 0.5 + 0.5 * sin(a * 5.0 + uGT * 23.0); gl_FragColor = vec4(vec3(0.10, 0.105, 0.11) + 0.16 * smoothstep(0.93, 0.97, r), (0.16 + 0.22 * s * s) * smoothstep(0.05, 0.2, r)); }' });
      fx.drE = new THREE.CircleGeometry(0.036, 18).rotateY(PI); fx.drEM = glowM(22, 1.3, 0.5); fx.drN = new THREE.SphereGeometry(0.022, 8, 6);
    }
    const g = new THREE.Group(), body = new THREE.Group(), m = fx._mat(), me = new THREE.Mesh(fx.drG, m), t = [0, 0, 0], rot = []; me.castShadow = true; body.add(me); g.add(body); for (const s of [-1, 1]) for (const f of [-1, 1]) { const h = new THREE.Mesh(fx.drR, m); h.position.set(s * 0.93, 0.155, f * 0.62 + 0.02); h.userData.s = s * f; body.add(h); rot.push(h); const d = new THREE.Mesh(fx.drB, fx.drBM); d.position.set(s * 0.93, 0.165, f * 0.62 + 0.02); d.renderOrder = 5; body.add(d); }
    const eye = new THREE.Mesh(fx.drE, fx.drEM); eye.position.set(0, -0.255, -0.777); body.add(eye); const sm = glowM(14, 0.8, 0.4), st = new THREE.Mesh(fx.drN, sm); st.position.set(0, 0.29, 0.30); body.add(st); const gm = glowM(1.2, 0.15, 0.06), st2 = new THREE.Mesh(fx.drN, gm); st2.position.set(0, 0.06, 1.07); body.add(st2); let T = R01() * 5; g.body = body;
    // small idle bob and a strobing beacon; the owner moves g itself
    g.tick = dt => { T += dt; for (const h of rot) h.rotation.y += h.userData.s * 41 * dt; body.position.y = Math.sin(T * 2.1) * 0.035; body.rotation.z = Math.sin(T * 1.3) * 0.018; body.rotation.x = Math.sin(T * 1.7 + 1) * 0.014; const k = T % 1.1 < 0.09 ? 1 : 0.03; sm.color.setRGB(26 * k, 1.4 * k, 0.6 * k); const p = g.position; BW.probeAt(p.x, p.y, p.z, t); m.userData.uIrr.value.setRGB(t[0] + 0.12, t[1] + 0.13, t[2] + 0.15); }; g.tick(0); return g;
  }

  Effects.prototype.shWep = []; Effects.prototype._cA = [11, 7.2, 3.2]; Effects.prototype._cE = [12, 4.0, 1.6];
  BW.Effects = Effects;
})(globalThis.BW = globalThis.BW || {});
