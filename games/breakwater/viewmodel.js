// First-person arms and weapons: material, contact shadows, gloved hands, procedural animation.
(function (BW) {
  'use strict';
  const U = BW.U, PI = Math.PI, D2R = PI / 180, SUN = BW.SUN, V3 = THREE.Vector3, QT = THREE.Quaternion;
  const v3 = a => `vec3(${a.map(v => v.toFixed(5)).join(',')})`;

  // ------------------------------------------------------------------ detail textures
  // det: R scratches, G smudges and prints, B streaks (brushing, wood grain), A fine grain. nrm: RG pebbled stipple / leather, BA woven cloth (tangent-space slopes)
  let DET = null;
  function detail() {
    if (DET) return DET; const S = 512, F = BW.Tex.field(), R = U.rng(77), cv = BW.Tex.canvas(S, S), g = cv.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#000'; g.fillRect(0, 0, S, S); g.lineCap = 'round';
    const line = (x, y, a, l, w, al, bend) => { g.globalAlpha = al; g.lineWidth = w; for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { const ex = x + Math.cos(a) * l, ey = y + Math.sin(a) * l; if (Math.max(x, ex) + ox < -9 || Math.min(x, ex) + ox > S + 9 || Math.max(y, ey) + oy < -9 || Math.min(y, ey) + oy > S + 9) continue; g.beginPath(); g.moveTo(x + ox, y + oy); g.quadraticCurveTo((x + ex) / 2 + ox + bend, (y + ey) / 2 + oy - bend, ex + ox, ey + oy); g.stroke(); } };
    g.strokeStyle = '#f00'; for (let i = 0; i < 150; i++) line(R() * S, R() * S, (R() < 0.7 ? 0 : PI * R()) + (R() - 0.5) * 0.7, 8 + R() * R() * 170, 0.5 + R() * 0.9, 0.12 + R() * 0.55, (R() - 0.5) * 12); for (let i = 0; i < 90; i++) line(R() * S, R() * S, R() * 6, R() * 5, 0.8 + R() * 1.6, 0.4 + R() * 0.6, 0);
    g.strokeStyle = '#0f0'; g.globalCompositeOperation = 'lighter'; for (let k = 0; k < 9; k++) { const cx = 50 + R() * 412, cy = 50 + R() * 412, a = R() * 3, m = 26 + R() * 12; g.save(); g.translate(cx, cy); g.rotate(a); g.scale(1, 1.35); g.beginPath(); g.arc(0, 0, m, 0, 7); g.clip(); for (let i = 1; i < 15; i++) { g.globalAlpha = 0.16 + 0.26 * R(); g.lineWidth = 1.3; g.beginPath(); g.ellipse((R() - 0.5) * 2, 8, i * 2.6, i * 3.4, 0, PI * (0.9 + R() * 0.2), PI * 2.1); g.stroke(); } g.restore(); }
    const I = g.getImageData(0, 0, S, S).data, d = new Uint8Array(S * S * 4), n = new Uint8Array(S * S * 4), at = (f, x, y) => f[((y & 511) << 9) | (x & 511)], row = new Float32Array(S); for (let y = 0; y < S; y++) row[y] = U.hash2(y >> 1, 3, 9) * 0.6 + U.hash2(y >> 3, 5, 2) * 0.4;
    const weave = new Float32Array(S * S); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const u = x / 16, v = y / 16, i = u | 0, j = v | 0, fu = u - i - 0.5, fv = v - j - 0.5, over = ((i + j) & 3) < 2, hu = Math.sqrt(Math.max(0, 1 - fu * fu * 3.7)) * (over ? 1 - fv * fv * 1.6 : 0.42), hv = Math.sqrt(Math.max(0, 1 - fv * fv * 3.7)) * (over ? 0.42 : 1 - fu * fu * 1.6); weave[y * S + x] = Math.max(hu, hv) + F.nG[y * S + x] * 0.12; }
    for (let y = 0, i = 0; y < S; y++) for (let x = 0; x < S; x++, i++) {
      const k = i * 4; d[k] = I[k]; d[k + 1] = U.sat(U.smooth(0.5, 0.95, F.nB[i]) * 0.45 + I[k + 1] / 255 * U.smooth(0.2, 0.6, at(F.nA, x + 77, y))) * 255; d[k + 2] = U.sat(row[(y + (at(F.nA, x, y >> 2) * 40 | 0)) & 511] * 0.75 + at(F.nC, x >> 3, y * 2) * 0.3) * 255; d[k + 3] = U.sat(F.nG[i] * 0.55 + F.nC[i] * 0.45) * 255;
      const hx = (at(F.nW, x + 1, y) - at(F.nW, x - 1, y)) * 9 + (at(F.nG, x + 1, y) - at(F.nG, x - 1, y)) * 0.12, hy = (at(F.nW, x, y + 1) - at(F.nW, x, y - 1)) * 9 + (at(F.nG, x, y + 1) - at(F.nG, x, y - 1)) * 0.12, wx = at(weave, x + 1, y) - at(weave, x - 1, y), wy = at(weave, x, y + 1) - at(weave, x, y - 1);
      n[k] = 127.5 + U.clamp(hx, -1, 1) * 127; n[k + 1] = 127.5 + U.clamp(hy, -1, 1) * 127; n[k + 2] = 127.5 + U.clamp(wx * 1.6, -1, 1) * 127; n[k + 3] = 127.5 + U.clamp(wy * 1.6, -1, 1) * 127;
    }
    const T = a => { const t = new THREE.DataTexture(a, S, S, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t; };
    return DET = { det: T(d), nrm: T(n) };
  }

  // ------------------------------------------------------------------ material
  // Every first-person mesh shares these uniforms: ambient probe colour, world -> gun matrix, occupancy volume of the current gun and hands.
  const G = { uIrr: { value: new THREE.Color(1, 1, 1) }, uW2G: { value: new THREE.Matrix4() }, uSunG: { value: new V3(0, 1, 0) }, uVol: { value: null }, uVolO: { value: new V3() }, uVolS: { value: new V3(1, 1, 1) }, uVolW: { value: new THREE.Vector4(1, 1, 1, 1) }, uNear: { value: new THREE.Vector2(0, 0) }, uHeat: { value: 0 }, uMuz: { value: new V3() }, uSun: { value: 1 } };
  const CAMO = [[0.225, 0.180, 0.112], [0.120, 0.116, 0.070], [0.078, 0.059, 0.038]];
  function vmMat(o) {
    const D = detail(), m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1, transparent: !!o.map, depthWrite: !o.map, polygonOffset: !!o.map, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), n = BW.PAL.length;
    const A = [], B = []; for (const k of BW.PAL) { const p = BW.PALD[k]; A.push(new THREE.Vector4(p[0], p[1], p[2], p[3])); B.push(new THREE.Vector4(p[4], p[5], p[6], p[7])); }
    if (o.map) { m.map = o.map; }
    m.onBeforeCompile = s => {
      for (const k in G) s.uniforms[k] = G[k]; Object.assign(s.uniforms, { uPA: { value: A }, uPB: { value: B }, tDet: { value: D.det }, tNrm: { value: D.nrm }, uNoise: BW.GU.uNoise });
      s.vertexShader = `attribute vec4 aM; uniform vec4 uPA[${n}]; uniform vec4 uPB[${n}]; uniform mat4 uW2G; varying vec3 vOP, vON, vGP, vGN; varying vec4 vPA, vPB; varying float vTn; ${o.skin ? 'attribute vec4 aS; varying vec4 vS;' : ''}\n` + s.vertexShader.replace('#include <project_vertex>', `
        int id = int(aM.x + 0.5); vPA = uPA[id]; vPB = uPB[id]; vTn = aM.y / 128.0; vOP = position; vON = normal; ${o.skin ? 'vS = aS;' : ''}
        vec4 gp4 = uW2G * modelMatrix * vec4(transformed, 1.0); vGP = gp4.xyz; vGN = mat3(uW2G) * mat3(modelMatrix) * objectNormal;
        #include <project_vertex>`);
      let f = `precision highp sampler3D; uniform vec3 uIrr, uSunG, uVolO, uVolS, uMuz; uniform vec4 uVolW; uniform vec2 uNear; uniform float uHeat; uniform sampler3D uVol; uniform sampler2D tDet, tNrm, uNoise;
        varying vec3 vOP, vON, vGP, vGN; varying vec4 vPA, vPB; varying float vTn; ${o.skin ? 'varying vec4 vS;' : ''} float gAO, gSh; vec2 gH; vec3 gGlow;
        float occ(vec3 p, float l){ return dot(textureLod(uVol, (p - uVolO) * uVolS, l), uVolW); }
        vec2 slope(vec2 s, vec2 q){ return s.x * vec2(dFdx(q.x), dFdy(q.x)) + s.y * vec2(dFdx(q.y), dFdy(q.y)); }
        vec3 bend(vec3 P, vec3 N, vec2 d, float fd){ vec3 X = dFdx(P), Y = dFdy(P), R1 = cross(Y, N), R2 = cross(N, X); float t = dot(X, R1) * fd; return normalize(abs(t) * N - sign(t) * (d.x * R1 + d.y * R2)); }
        ` + s.fragmentShader;
      f = f.replace('#include <map_fragment>', o.map ? '#include <map_fragment>\nif (diffuseColor.a < 0.02) discard;' : `
        int K = int(vPB.y + 0.5); vec3 cA = vPA.rgb * vTn; float rgh = vPB.x, met = vPA.a, bmp = vPB.w; gH = vec2(0.0); gGlow = vec3(0.0);
        vec3 an = abs(normalize(vON)); vec2 gp = an.x > an.y && an.x > an.z ? vOP.zy : (an.y > an.z ? vOP.zx : vOP.xy);
        vec3 sN = normalize(vNormal); vec3 Px = dFdx(vViewPosition), Py = dFdy(vViewPosition), Nx = dFdx(sN), Ny = dFdy(sN); float cur = -(dot(Px, Nx) + dot(Py, Ny)) / max(dot(Px, Px) + dot(Py, Py), 1e-12);
        vec4 d1 = texture2D(tDet, gp * 7.0), d2 = texture2D(tDet, gp.yx * 3.1 + 0.37), n1 = texture2D(uNoise, gp * 6.0);
        #ifdef VMSKIN
          VMSKIN
        #else
        if (K <= 0 || K == 5) { // coated or bare metal
          float edge = smoothstep(170.0, 800.0, cur), w = smoothstep(0.42, 0.72, edge * (0.42 + 0.62 * n1.g) + d1.a * 0.10) * vPB.z;
          float scr = max(d1.r, d2.r * 0.7); scr *= smoothstep(0.35, 0.75, n1.r + 0.12);
          float br = texture2D(tDet, gp * vec2(1.7, 21.0)).b; cA *= 0.86 + 0.18 * n1.b + 0.12 * (d1.a - 0.5); rgh += (d1.a - 0.5) * 0.10 + (n1.g - 0.5) * 0.14 + d2.g * 0.13;
          if (K == 5) { rgh += (br - 0.5) * 0.24; gH += slope(vec2(0.0, (br - 0.5) * 0.10), gp); cA *= 0.82 + 0.3 * br; }
          else { cA = mix(cA, cA * 1.5 + 0.012, scr * 0.45); rgh -= scr * 0.08; vec3 bare = mix(vec3(0.27, 0.262, 0.25), cA * 2.4, 0.25); cA = mix(cA, bare, w * 0.85); met = mix(met, 1.0, w); rgh = mix(rgh, 0.30 + 0.12 * d1.a, w * 0.8); vec2 gr = texture2D(tNrm, gp * 47.0).rg - 0.5; gH += slope(gr * 0.10 * bmp * (1.0 - w), gp); }
          float tip = uHeat * smoothstep(0.17, 0.0, distance(vGP, uMuz)) * step(length(vGP.xy - uMuz.xy), 0.013); gGlow += vec3(1.0, 0.10, 0.012) * tip * tip * 2.2;
        } else if (K == 1 || K == 3) { // polymer, rubber
          float edge = smoothstep(200.0, 900.0, cur); cA *= 0.88 + 0.22 * n1.r + 0.10 * (d1.a - 0.5); cA += vec3(0.020) * edge * (0.4 + n1.g) * (K == 1 ? 1.0 : 0.5); rgh += (n1.g - 0.5) * 0.12 + d2.g * 0.10 - edge * 0.10 + (d1.a - 0.5) * 0.08; cA = mix(cA, cA * 1.6 + 0.01, max(d1.r * 0.35, d2.r * 0.2) * (K == 1 ? 1.0 : 0.0)); gH += slope((texture2D(tNrm, gp * 31.0).rg - 0.5) * (K == 1 ? 0.16 : 0.22) * bmp, gp);
        } else if (K == 2) { // stippled grip panels
          vec4 q = texture2D(tNrm, gp * 82.0); gH += slope((q.rg - 0.5) * 1.15, gp); cA *= 0.75 + 0.4 * n1.r; rgh += (n1.g - 0.5) * 0.2; float pol = smoothstep(0.45, 0.8, n1.g * 0.6 + d2.g * 0.5); rgh -= pol * 0.16;
        } else if (K == 4) { // lacquered wood
          float gr = texture2D(tDet, vec2(gp.x * 0.55, gp.y * 5.5 + n1.r * 0.18)).b, fi = texture2D(tDet, vec2(gp.x * 3.0, gp.y * 37.0)).b; cA *= mix(0.42, 1.45, gr) * (0.8 + 0.4 * fi) * (0.8 + 0.4 * n1.r); float edge = smoothstep(60.0, 260.0, cur) * n1.g; cA = mix(cA, vec3(0.30, 0.17, 0.085), smoothstep(0.35, 0.6, edge) * 0.5); rgh += (fi - 0.5) * 0.16 + d2.g * 0.18; gH += slope(vec2(0.0, (fi - 0.5) * 0.16), gp); float dent = d1.r * 0.6; cA *= 1.0 - dent * 0.5;
        } else if (K == 6) { cA *= 0.72 + 0.4 * n1.g + 0.1 * d1.a; rgh += (n1.r - 0.5) * 0.2 + d1.g * 0.12; }
        else if (K == 7) { rgh = 0.045 + d2.g * 0.12; }
        else if (K == 8) { cA *= 0.8 + 0.3 * n1.g; }
        else if (K == 10) { gGlow = vPA.rgb; cA *= 0.1; }
        #endif
        diffuseColor.rgb = cA;`);
      if (o.skin) f = f.replace('#ifdef VMSKIN\n          VMSKIN', '#if 1\n' + SKIN_FS);
      f = f.replace('#include <color_fragment>', '').replace('#include <roughnessmap_fragment>', o.map ? 'float roughnessFactor = 0.62;' : 'float roughnessFactor = clamp(rgh, 0.045, 1.0);').replace('#include <metalnessmap_fragment>', o.map ? 'float metalnessFactor = 0.0; gGlow = vec3(0.0);' : 'float metalnessFactor = clamp(met, 0.0, 1.0);');
      f = f.replace('#include <normal_fragment_maps>', (o.map ? '' : 'normal = bend(-vViewPosition, normal, gH, faceDirection);\n') + `
        { // ambient occlusion and sun shadow from the occupancy volume
          vec3 gn = normalize(vGN), p = vGP + gn * 0.0055; float a = occ(vGP + gn * 0.0075, 0.0) * 0.55 + occ(vGP + gn * 0.016, 1.0) * 0.75 + occ(vGP + gn * 0.032, 2.0) * 0.95 + occ(vGP + gn * 0.058, 3.0) * 0.9; gAO = clamp(exp(-a * 1.55), 0.0, 1.0);
          float s = 0.0, t = 0.0045, h = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); for (int i = 0; i < 9; i++) { s += occ(p + uSunG * (t * (0.8 + 0.4 * h)), float(i) * 0.16) * (1.0 + float(i) * 0.12); t += 0.0042 + float(i) * 0.0011; } gSh = exp(-max(s - 0.10, 0.0) * 2.3);
        }`);
      f = f.replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(/getDirectionalLightInfo\(\s*directionalLight,\s*directLight\s*\);/, '$& directLight.color *= gSh;').replace(/getPointLightInfo\([^;]*\);/, '$& directLight.color *= mix(0.35, 1.0, gAO);'));
      f = f.replace('#include <lights_fragment_maps>', `
        vec3 bwN = (vec4(geometryNormal, 0.0) * viewMatrix).xyz; float sunB = 0.16 * dot(bwN, ${v3(SUN.dir)}); vec3 dE = uIrr * (0.80 + 0.42 * bwN.y + sunB); vec3 mAO = mix(vec3(gAO), vec3(1.0), clamp(diffuseColor.rgb * 1.6, 0.0, 0.4) * gAO); irradiance += dE * mAO;
        float bwOcc = clamp(dot(uIrr, vec3(0.3, 0.5, 0.2)) * 0.6, 0.0, 1.0), nv = clamp(dot(geometryNormal, geometryViewDir), 0.0, 1.0); vec3 rw = (vec4(reflect(-geometryViewDir, geometryNormal), 0.0) * viewMatrix).xyz; float so = clamp(pow(nv + gAO, exp2(-9.0 * material.roughness - 1.0)) - 1.0 + gAO, 0.0, 1.0);
        radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * mix(0.10, 1.0, bwOcc) * so * mix(0.45, 1.0, smoothstep(-0.35, 0.25, rw.y));`);
      f = f.replace('#include <opaque_fragment>', `outgoingLight += gGlow; ${o.skin ? 'outgoingLight += uIrr * diffuseColor.rgb * pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0) * 0.9 * gAO * fuzz;' : ''}
        ${o.map ? '#include <opaque_fragment>' : 'float dz = -vGP.z; float fd = 1.0; if (uNear.y > 0.0) { float c = length(vViewPosition); fd = mix(1.0, smoothstep(uNear.x * 0.35, uNear.x, c), uNear.y); } gl_FragColor = vec4(outgoingLight * fd, fd);'}`);
      s.fragmentShader = f; if (BW.vmDebug) console.log(f.length);
    };
    m.customProgramCacheKey = () => 'vm' + (o.skin ? 's' : '') + (o.map ? 'm' : ''); return m;
  }

  // ------------------------------------------------------------------ occupancy volume: soft contact shadows between gun, magazine and hands
  const VC = 0.004, VN = [42, 76, 178], VO = [-0.084, -0.180, -0.600]; // cell, cells, origin
  function splat(buf, ch, P, I, mtx, skip) { // area-weighted point splats of a triangle soup (metres)
    const [nx, ny, nz] = VN, q = new Float32Array(9), e = mtx && mtx.elements;
    for (let i = 0; i < I.length; i += 3) {
      for (let j = 0; j < 3; j++) { const k = I[i + j] * 3; let x = P[k], y = P[k + 1], z = P[k + 2]; if (e) { const X = e[0] * x + e[4] * y + e[8] * z + e[12], Y = e[1] * x + e[5] * y + e[9] * z + e[13]; z = e[2] * x + e[6] * y + e[10] * z + e[14]; x = X; y = Y; } q[j * 3] = (x - VO[0]) / VC - 0.5; q[j * 3 + 1] = (y - VO[1]) / VC - 0.5; q[j * 3 + 2] = (z - VO[2]) / VC - 0.5; }
      const e0 = (q[3] - q[0]) ** 2 + (q[4] - q[1]) ** 2 + (q[5] - q[2]) ** 2, e1 = (q[6] - q[3]) ** 2 + (q[7] - q[4]) ** 2 + (q[8] - q[5]) ** 2, e2 = (q[0] - q[6]) ** 2 + (q[1] - q[7]) ** 2 + (q[2] - q[8]) ** 2, o = e1 >= e0 && e1 >= e2 ? 0 : e2 >= e0 ? 3 : 6, o1 = (o + 3) % 9, o2 = (o + 6) % 9;
      const ax = q[o1] - q[o], ay = q[o1 + 1] - q[o + 1], az = q[o1 + 2] - q[o + 2], bx = q[o2] - q[o], by = q[o2 + 1] - q[o + 1], bz = q[o2 + 2] - q[o + 2]; const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx, ar = Math.sqrt(cx * cx + cy * cy + cz * cz) * 0.5; if (ar < 1e-5) continue;
      if (q[2] < -2 && q[5] < -2 && q[8] < -2 || q[2] > nz && q[5] > nz && q[8] > nz) continue; // outside the box
      const la = Math.sqrt(ax * ax + ay * ay + az * az), lb = Math.sqrt(bx * bx + by * by + bz * bz);
      if (la < 0.75 && lb < 0.75) { const k = (((q[o + 2] + (az + bz) * 0.33 + 0.5) | 0) * ny + ((q[o + 1] + (ay + by) * 0.33 + 0.5) | 0)) * nx + ((q[o] + (ax + bx) * 0.33 + 0.5) | 0); if (k >= 0 && k < nx * ny * nz) buf[k * 4 + ch] += ar * 1.05; continue; }
      const na = Math.max(1, Math.ceil(la * 1.25)), nb = Math.max(1, Math.ceil(lb * 1.25)), w = ar * 1.05 / (na * nb), r = nx * 4, s = nx * ny * 4;
      for (let a = 0; a < na; a++) for (let b = 0; b < nb; b++) { let u = (a + 0.5) / na, v = (b + 0.5) / nb; if (u + v > 1) { u = 1 - u; v = 1 - v; } // folded parallelogram: every sample counts half
        const x = q[o] + ax * u + bx * v, y = q[o + 1] + ay * u + by * v, z = q[o + 2] + az * u + bz * v; if (x < 0 || y < 0 || z < 0) continue; const X = x | 0, Y = y | 0, Z = z | 0; if (X >= nx - 1 || Y >= ny - 1 || Z >= nz - 1) continue; const fx = x - X, fy = y - Y, fz = z - Z, k = ((Z * ny + Y) * nx + X) * 4 + ch;
        const g = w, a0 = (1 - fx) * g, a1 = fx * g, b0 = (1 - fy) * (1 - fz), b1 = fy * (1 - fz), c0 = (1 - fy) * fz, c1 = fy * fz; buf[k] += a0 * b0; buf[k + 4] += a1 * b0; buf[k + r] += a0 * b1; buf[k + r + 4] += a1 * b1; buf[k + s] += a0 * c0; buf[k + s + 4] += a1 * c0; buf[k + s + r] += a0 * c1; buf[k + s + r + 4] += a1 * c1; }
    }
  }
  function splatCapsule(buf, ch, A, B, ra, rb) { // filled cone-capsule (metres)
    const [nx, ny, nz] = VN, r = Math.max(ra, rb) + VC, lo = [0, 1, 2].map(i => Math.max(0, Math.floor((Math.min(A.getComponent(i), B.getComponent(i)) - r - VO[i]) / VC))), hi = [0, 1, 2].map(i => Math.min(VN[i] - 1, Math.ceil((Math.max(A.getComponent(i), B.getComponent(i)) + r - VO[i]) / VC))), bx = B.x - A.x, by = B.y - A.y, bz = B.z - A.z, l = 1 / Math.max(1e-9, bx * bx + by * by + bz * bz);
    const x0 = VO[0] + 0.5 * VC - A.x, y0 = VO[1] + 0.5 * VC - A.y, z0 = VO[2] + 0.5 * VC - A.z, i0 = lo[0], i1 = hi[0]; for (let k = lo[2]; k <= hi[2]; k++) for (let j = lo[1]; j <= hi[1]; j++) for (let i = i0; i <= i1; i++) { const px = x0 + i * VC, py = y0 + j * VC, pz = z0 + k * VC; let t = (px * bx + py * by + pz * bz) * l; t = t < 0 ? 0 : t > 1 ? 1 : t; const ex = px - bx * t, ey = py - by * t, ez = pz - bz * t, d = Math.sqrt(ex * ex + ey * ey + ez * ez) - (ra + (rb - ra) * t); if (d < 0) { const q = ((k * ny + j) * nx + i) * 4 + ch, v = Math.min(0.9, -d / VC * 0.6); if (v > buf[q]) buf[q] = v; } }
  }
  let volBuf = null;
  function makeVolume(fill) {
    const n = VN[0] * VN[1] * VN[2] * 4; if (!volBuf) volBuf = new Float32Array(n); else volBuf.fill(0); fill(volBuf); const d = new Uint8Array(n); for (let i = 0; i < n; i++) { const v = volBuf[i]; if (v > 0) d[i] = v >= 1 ? 255 : v * 255; }
    const t = new THREE.Data3DTexture(d, VN[0], VN[1], VN[2]); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping; t.generateMipmaps = true; t.unpackAlignment = 1; t.needsUpdate = true; return t;
  }
  G.uVolO.value.set(...VO); G.uVolS.value.set(1 / (VN[0] * VC), 1 / (VN[1] * VC), 1 / (VN[2] * VC));

  // ------------------------------------------------------------------ hand: right hand, palm down (-y), fingers towards -z, thumb on -x, wrist at the origin. Millimetres.
  // Modelled as a blended distance field, meshed once at load and skinned to 17 bones; the left hand is the mirrored mesh.
  const FI = [ // mcp, splay (deg, + towards +x), phalanx lengths, radii at mcp / pip / dip / tip
    { p: [-31, 2, -91], a: -6, l: [44, 27, 22], r: [11.2, 10.0, 9.0, 7.7] }, { p: [-9.5, 4.5, -96], a: -1, l: [49, 31, 23], r: [11.4, 10.3, 9.2, 7.9] }, { p: [12, 2.5, -90], a: 5, l: [45, 29, 23], r: [11.0, 9.8, 8.8, 7.6] }, { p: [31.5, -3, -79], a: 12, l: [36, 22, 20], r: [10.0, 8.8, 7.9, 6.9] }];
  const RF = [16, 24, 14]; // rest flexion of the three finger joints
  const TH = { p: [-21, -9, -22], l: [45, 34, 27], r: [14.5, 11.6, 10.4, 8.8], rf: [0, 0, 0, 14, 12] };
  { const d = new V3(-0.74, -0.18, -0.65).normalize(), n = new V3(0.62, -0.72, -0.30); n.addScaledVector(d, -n.dot(d)).normalize(); const z = d.clone().negate(), y = n.clone().negate(), x = new V3().crossVectors(y, z); TH.q = new QT().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); }
  const NB = 17, FORE = 16, PL = 21; // bones: 0 palm, 1-12 fingers, 13-15 thumb, 16 forearm
  const PARENT = [-1, 0, 1, 2, 0, 4, 5, 0, 7, 8, 0, 10, 11, 0, 13, 14, 0], BPOS = [new V3()]; for (const f of FI) BPOS.push(new V3(...f.p), new V3(0, 0, -f.l[0]), new V3(0, 0, -f.l[1])); BPOS.push(new V3(...TH.p), new V3(0, 0, -TH.l[0]), new V3(0, 0, -TH.l[1]), new V3(0, 0, 0));
  const eul = new THREE.Euler(), qa = new QT(), RAD = D2R;
  // pose layout: 4 x [splay, f1, f2, f3], thumb [flex, abduct, twist, mcp, ip], degrees
  function boneQuat(i, P, out) {
    if (i === 0 || i === FORE) return out.set(0, 0, 0, 1); if (i < 13) { const f = (i - 1) / 3 | 0, j = (i - 1) % 3; return j === 0 ? out.setFromEuler(eul.set(-P[f * 4 + 1] * RAD, -(FI[f].a + P[f * 4]) * RAD, 0, 'YXZ')) : out.setFromEuler(eul.set(-P[f * 4 + 1 + j] * RAD, 0, 0, 'YXZ')); }
    if (i === 13) return out.copy(TH.q).multiply(qa.setFromEuler(eul.set(-P[16] * RAD, P[17] * RAD, P[18] * RAD, 'YXZ'))); return out.setFromEuler(eul.set(-P[i === 14 ? 19 : 20] * RAD, 0, 0, 'YXZ'));
  }
  const REST = []; for (let f = 0; f < 4; f++) REST.push([-5, -1, 3, 8][f], RF[0], RF[1], RF[2]); // modelled with spread fingers so that neighbours never fuse
  REST.push(...TH.rf);
  function fk(P, out) { // bone matrices in hand space (mm)
    const q = new QT(), one = new V3(1, 1, 1); for (let i = 0; i < NB; i++) { const m = out[i] || (out[i] = new THREE.Matrix4()); m.compose(BPOS[i], boneQuat(i, P, q), one); if (PARENT[i] >= 0) m.premultiply(out[PARENT[i]]); } return out;
  }
  const chainPts = M => { const o = []; for (let c = 0; c < 5; c++) { const b = 1 + c * 3, F = c < 4 ? FI[c] : TH, p = [0, 1, 2].map(j => new V3().setFromMatrixPosition(M[b + j])); p.push(new V3(0, 0, -(F.l[2] - F.r[3])).applyMatrix4(M[b + 2])); o.push(p); } return o; };

  let HANDGEO = null;
  function handGeometry() {
    if (HANDGEO) return HANDGEO; const M = fk(REST, []), CH = chainPts(M), prim = [];
    // distance to a cone-capsule
    const seg = (A, B, ra, rb) => { const bx = B.x - A.x, by = B.y - A.y, bz = B.z - A.z, l = 1 / (bx * bx + by * by + bz * bz); return (x, y, z) => { const px = x - A.x, py = y - A.y, pz = z - A.z; let t = (px * bx + py * by + pz * bz) * l; t = t < 0 ? 0 : t > 1 ? 1 : t; const dx = px - bx * t, dy = py - by * t, dz = pz - bz * t; return Math.sqrt(dx * dx + dy * dy + dz * dz) - ra - (rb - ra) * t; }; };
    const smin = (a, b, k) => { const h = k - Math.abs(a - b); return (a < b ? a : b) - (h > 0 ? h * h * 0.25 / k : 0); };
    const fin = CH.map((p, c) => { const F = c < 4 ? FI[c] : TH, up = new V3(0, 1, 0).transformDirection(M[2 + c * 3]), s = [seg(p[0], p[1], F.r[0], F.r[1]), seg(p[1], p[2], F.r[1], F.r[2]), seg(p[2], p[3], F.r[2], F.r[3])], kn = seg(p[1].clone().addScaledVector(up, 1.6), p[1].clone().addScaledVector(up, 1.7).add(new V3(0.1, 0, 0)), F.r[1] * 0.99, F.r[1] * 0.99), pd = p[2].clone().lerp(p[3], 0.75).addScaledVector(up, -1.2), pad = seg(pd, pd.clone().add(new V3(0, 0, 0.1)), F.r[3] * 0.98, F.r[3] * 0.98);
      const m = p[0].clone().add(p[3]).multiplyScalar(0.5), br = m.distanceTo(p[0]) + F.r[0] + 3; return (x, y, z) => { const q = Math.sqrt((x - m.x) * (x - m.x) + (y - m.y) * (y - m.y) + (z - m.z) * (z - m.z)) - br; if (q > 22) return q; const a = s[0](x, y, z), b = s[1](x, y, z), d = s[2](x, y, z); return smin(smin(smin(smin(a, b, 3), d, 2.5), kn(x, y, z), 3), pad(x, y, z), 3); }; });
    const V = (x, y, z) => new V3(x, y, z), mc = FI.map((f, i) => seg(V(-15 + i * 9.5, 0.5, -14), V(f.p[0] * 0.98, f.p[1] - 1.5, f.p[2] + 2), 15.5, 13.2 - i * 0.5)), kn = FI.map((f, i) => { const p = V(f.p[0], f.p[1] + 2.2, f.p[2] + 1); return seg(p, p.clone().add(V(0, 0, 0.1)), 11.6 - i * 0.4, 11.6 - i * 0.4); });
    const then = seg(V(-16, -9, -20), V(-37, -12, -52), 15.5, 12), hyp = seg(V(19, -7, -18), V(29, -7, -62), 14.5, 12.5), heel = seg(V(-12, -7, -10), V(14, -7, -10), 14, 14);
    const wrist = (x, y, z) => { const t = U.sat((z + 14) / 44), rx = 29 - t * 1.0, ry = 20.5; const l = Math.sqrt(x * x / (rx * rx) + y * y / (ry * ry)), d = (l - 1) * ry; return Math.max(d, z - 60, -z - 16); };
    const palm = (x, y, z) => { let d = mc[0](x, y, z); for (let i = 1; i < 4; i++) d = smin(d, mc[i](x, y, z), 9); d = smin(d, hyp(x, y, z), 9); d = smin(d, heel(x, y, z), 10); for (let i = 0; i < 4; i++) d = smin(d, kn[i](x, y, z), 5); return smin(d, wrist(x, y, z), 14); };
    const field = (x, y, z) => { const p0 = palm(x, y, z), t = then(x, y, z), p = smin(p0, t, 11); let d = p; for (let c = 0; c < 4; c++) { const f = fin[c](x, y, z); if (f < 14) { const e = smin(p, f, 7); if (e < d) d = e; } } const f = fin[4](x, y, z); if (f < 20) { const e = smin(p, f, 10); if (e < d) d = e; }
      if (z > -30) { const c = Math.exp(-Math.pow((z - 2) / 5, 2)) * 1.5; d += c; const g = U.smooth(6, 9, z); d -= g * (2.4 + 0.5 * Math.sin(z * 1.1)); } return d; };
    // surface nets on a 2.7 mm grid, coarse cells first
    const H = 2.7, O = [-113, -76, -210], nx = 64, ny = 41, nz = 94, S = new Float32Array(nx * ny * nz).fill(9), id = (i, j, k) => (k * ny + j) * nx + i, C = 4;
    for (let k = 0; k < nz; k += C) for (let j = 0; j < ny; j += C) for (let i = 0; i < nx; i += C) { const d = field(O[0] + (i + 1.5) * H, O[1] + (j + 1.5) * H, O[2] + (k + 1.5) * H); if (Math.abs(d) > C * H * 1.05 + 4) { if (d < 0) for (let c = k; c < Math.min(nz, k + C); c++) for (let b = j; b < Math.min(ny, j + C); b++) for (let a = i; a < Math.min(nx, i + C); a++) S[id(a, b, c)] = -9; continue; } for (let c = k; c < Math.min(nz, k + C); c++) for (let b = j; b < Math.min(ny, j + C); b++) for (let a = i; a < Math.min(nx, i + C); a++) S[id(a, b, c)] = field(O[0] + a * H, O[1] + b * H, O[2] + c * H); }
    const vi = new Int32Array(nx * ny * nz).fill(-1), P = [], N = [], I = [], grad = (x, y, z) => { const e = 0.6, d = field(x, y, z), gx = field(x + e, y, z) - d, gy = field(x, y + e, z) - d, gz = field(x, y, z + e) - d, l = Math.hypot(gx, gy, gz) || 1; return [gx / l, gy / l, gz / l, d]; };
    for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      let n = 0, x = 0, y = 0, z = 0, m = 0; for (let c = 0; c < 8; c++) if (S[id(i + (c & 1), j + (c >> 1 & 1), k + (c >> 2))] < 0) m |= 1 << c; if (m === 0 || m === 255) continue;
      for (let c = 0; c < 8; c++) for (let b = 0; b < 3; b++) { if (c >> b & 1) continue; const e = c | 1 << b; if ((m >> c & 1) === (m >> e & 1)) continue; const s0 = S[id(i + (c & 1), j + (c >> 1 & 1), k + (c >> 2))], s1 = S[id(i + (e & 1), j + (e >> 1 & 1), k + (e >> 2))], t = s0 / (s0 - s1); x += (c & 1) + (b === 0 ? t : 0); y += (c >> 1 & 1) + (b === 1 ? t : 0); z += (c >> 2) + (b === 2 ? t : 0); n++; }
      x = O[0] + (i + x / n) * H; y = O[1] + (j + y / n) * H; z = O[2] + (k + z / n) * H; if (z < 56) { const c = id(i, j, k), a = nx, b = nx * ny, s0 = S[c], s1 = S[c + 1], s2 = S[c + a], s3 = S[c + a + 1], s4 = S[c + b], s5 = S[c + b + 1], s6 = S[c + a + b], s7 = S[c + a + b + 1], gx = s1 - s0 + s3 - s2 + s5 - s4 + s7 - s6, gy = s2 - s0 + s3 - s1 + s6 - s4 + s7 - s5, gz = s4 - s0 + s5 - s1 + s6 - s2 + s7 - s3, d = field(x, y, z) / (Math.sqrt(gx * gx + gy * gy + gz * gz) || 1); x -= gx * d; y -= gy * d; z -= gz * d; } const g = grad(x, y, z); vi[id(i, j, k)] = P.length / 3; P.push(x, y, z); N.push(g[0], g[1], g[2]);
    }
    for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const a = S[id(i, j, k)] < 0; const E = (b, c0, c1, c2, c3) => { if (b === a) return; if (Math.min(c0, c1, c2, c3) < 0) return; if (a) I.push(c0, c1, c2, c0, c2, c3); else I.push(c0, c2, c1, c0, c3, c2); };
      E(S[id(i + 1, j, k)] < 0, vi[id(i, j - 1, k - 1)], vi[id(i, j, k - 1)], vi[id(i, j, k)], vi[id(i, j - 1, k)]); E(S[id(i, j + 1, k)] < 0, vi[id(i - 1, j, k - 1)], vi[id(i - 1, j, k)], vi[id(i, j, k)], vi[id(i, j, k - 1)]); E(S[id(i, j, k + 1)] < 0, vi[id(i - 1, j - 1, k)], vi[id(i, j - 1, k)], vi[id(i, j, k)], vi[id(i - 1, j, k)]); }
    // skin weights and surface coordinates (dorsal factor, distance along the finger, finger id)
    const nv = P.length / 3, SI = [], SW = [], SS = [], jd = CH.map((p, c) => { const d = [0, 1, 2].map(i => p[i + 1].clone().sub(p[i]).normalize()), b0 = c < 4 ? new V3(FI[c].p[0] * 0.3, 0, -1).normalize() : d[0]; return [d[0].clone().add(b0).normalize(), d[1].clone().add(d[0]).normalize(), d[2].clone().add(d[1]).normalize()]; }), dors = CH.map((p, c) => [0, 1, 2].map(j => new V3(0, 1, 0).transformDirection(M[1 + c * 3 + j]))), acc = CH.map((p, c) => { const F = c < 4 ? FI[c] : TH; return [0, F.l[0], F.l[0] + F.l[1]]; });
    for (let i = 0; i < nv; i++) {
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; let best = 1e9, c = -1; for (let f = 0; f < 5; f++) { const d = fin[f](x, y, z); if (d < best) { best = d; c = f; } } const dp = palm(x, y, z), q = CH[c], w = [0, 0, 0, 0], wd = c === 4 ? [13, 9, 7] : [10, 7.5, 6.5];
      const pr = (j) => { const n = jd[c][j], o = q[j]; return (x - o.x) * n.x + (y - o.y) * n.y + (z - o.z) * n.z; }, t0 = U.smooth(-wd[0], wd[0], pr(0)) * (c === 4 ? U.smooth(-7, 5, dp - best) : U.smooth(-14, 2, dp - best + (pr(0) > 6 ? 20 : 0))), t1 = U.smooth(-wd[1], wd[1], pr(1)) * t0, t2 = U.smooth(-wd[2], wd[2], pr(2)) * t1;
      w[0] = 1 - t0; w[1] = t0 - t1; w[2] = t1 - t2; w[3] = t2; const bi = [0, 1 + c * 3, 2 + c * 3, 3 + c * 3]; if (z > -8 && t0 < 0.01) { const f = U.smooth(-6, 18, z); SI.push(0, FORE, 0, 0); SW.push(1 - f, f, 0, 0); } else { SI.push(...bi); SW.push(...w); }
      const nn = [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]], dd = [0, 1, 2].map(j => dors[c][j]), dk = (v) => v.x * nn[0] + v.y * nn[1] + v.z * nn[2], s0 = nn[1] * w[0] + dk(dd[0]) * w[1] + dk(dd[1]) * w[2] + dk(dd[2]) * w[3]; const al = acc[c][0] + pr(0) * (1 - t1) + (acc[c][1] + pr(1)) * (t1 - t2) + (acc[c][2] + pr(2)) * t2 - pr(0) * 0; SS.push(s0, (t0 > 0.02 ? al : Math.min(al, 0)) / 100, c, t0);
    }
    // ---- moulded parts: patches projected on the field
    const ex = { P, N, I, SI, SW, SS, A: new Array(nv * 2) }; for (let i = 0; i < nv; i++) { ex.A[i * 2] = BW.PAL.indexOf('knit'); ex.A[i * 2 + 1] = 128; }
    const patch = (o, Ud, Vd, Nd, nu, nv2, bone, mat, h, field) => { // h(u, v in -1..1) -> thickness (mm), < 0 dives below the surface
      const b = ex.P.length / 3, Q = [], id = BW.PAL.indexOf(mat); for (let j = 0; j <= nv2; j++) for (let i = 0; i <= nu; i++) { const u = i / nu * 2 - 1, v = j / nv2 * 2 - 1, p = o.clone().addScaledVector(Ud, u).addScaledVector(Vd, v); let t = 26; for (let s = 0; s < 22; s++) { const d = field(p.x + Nd.x * t, p.y + Nd.y * t, p.z + Nd.z * t); t -= d * 0.92; if (Math.abs(d) < 0.05 || t < -30) break; } p.addScaledVector(Nd, t + h(u, v)); Q.push(p); }
      const at = (i, j) => Q[Math.max(0, Math.min(nv2, j)) * (nu + 1) + Math.max(0, Math.min(nu, i))]; for (let j = 0; j <= nv2; j++) for (let i = 0; i <= nu; i++) { const p = at(i, j), n = new V3().crossVectors(at(i + 1, j).clone().sub(at(i - 1, j)), at(i, j + 1).clone().sub(at(i, j - 1))); if (n.dot(Nd) < 0) n.negate(); n.normalize(); ex.P.push(p.x, p.y, p.z); ex.N.push(n.x, n.y, n.z); ex.SI.push(bone, 0, 0, 0); ex.SW.push(1, 0, 0, 0); ex.SS.push(1, 0.1, 9, 0); ex.A.push(id, 128); }
      const f = new V3().crossVectors(Ud, Vd).dot(Nd) > 0; for (let j = 0; j < nv2; j++) for (let i = 0; i < nu; i++) { const a = b + j * (nu + 1) + i, c = a + 1, d = a + nu + 1, e = d + 1; if (f) ex.I.push(a, c, e, a, e, d); else ex.I.push(a, e, c, a, d, e); } };
    const box = (u, v, p) => Math.pow(Math.pow(Math.abs(u), p) + Math.pow(Math.abs(v), p), 1 / p);
    // knuckle shell: four domes linked by a bridge, vent slits between them
    patch(new V3(0.5, 6, -86), new V3(42, 0, 5.5), new V3(0, 0, 14.5), new V3(0, 1, 0), 56, 18, 0, 'guard', (u, v) => { const e = box(u, v, 5), x = (u + 1) * 2 - 0.02, k = x - Math.floor(x) - 0.5, dome = Math.max(0, 1 - Math.pow(k / 0.46, 2) - Math.pow((v + 0.05) / 0.86, 4)); const groove = Math.abs(k) > 0.44 ? 0.9 : 0; return U.lerp(-1.2, 2.0 + dome * 2.4 - groove - (Math.abs(v - 0.02) < 0.05 && Math.abs(k) < 0.3 ? 0.8 : 0), U.smooth(1.0, 0.86, e)); }, palm);
    patch(new V3(3, 6, -46), new V3(27, 0, 0), new V3(0, 0, 14), new V3(0, 1, 0), 30, 18, 0, 'guard', (u, v) => { const e = box(u, v, 4); return U.lerp(-1.2, 1.5 + (Math.abs(((v * 2.5 + 9) % 1) - 0.5) < 0.16 ? -0.8 : 0) * (Math.abs(u) < 0.8 ? 1 : 0), U.smooth(1.0, 0.84, e)); }, palm);
    for (let c = 0; c < 4; c++) for (let j = 0; j < 2; j++) { const a = CH[c][j], b = CH[c][j + 1], n = dors[c][j], L = a.distanceTo(b), R = FI[c].r[j], d = b.clone().sub(a).normalize(), s = new V3().crossVectors(d, n); patch(a.clone().lerp(b, j ? 0.52 : 0.60), s.multiplyScalar(R * 0.72), d.multiplyScalar(L * (j ? 0.26 : 0.27)), n, 14, 10, 1 + c * 3 + j, 'guard', (u, v) => U.lerp(-1.0, 1.7 + (1 - u * u) * 0.5 - (Math.abs(((v * 1.5 + 9.5) % 1) - 0.5) < 0.12 ? 0.7 : 0), U.smooth(1.0, 0.76, box(u, v, 4))), fin[c]); }
    return HANDGEO = ex;
  }

  // ---- sleeve, straps and watch, then packing into a skinned geometry (metres)
  let ARM = null; // both arms share one build, the left one adds the watch
  function packHand(left) {
    const first = !ARM, h = ARM || handGeometry(), e = { P: h.P.slice(), N: h.N.slice(), I: h.I.slice(), SI: h.SI.slice(), SW: h.SW.slice(), SS: h.SS.slice(), A: h.A.slice() }, id = m => BW.PAL.indexOf(m);
    const rigid = (f, bone, ss) => { const g = f.G.body, b = e.P.length / 3; for (let i = 0; i < g.k * 3; i++) { e.P.push(g.p[i]); e.N.push(g.n[i]); } for (let i = 0; i < g.k; i++) { if (bone < 0) { const f = U.smooth(-6, 18, g.p[i * 3 + 2]); e.SI.push(0, FORE, 0, 0); e.SW.push(1 - f, f, 0, 0); } else { e.SI.push(bone, 0, 0, 0); e.SW.push(1, 0, 0, 0); } const s = ss && ss(g.p[i * 3], g.p[i * 3 + 1], g.p[i * 3 + 2]); if (s) e.SS.push(...s); else e.SS.push(1, 0, 9, 0); e.A.push(g.m[i * 2], g.m[i * 2 + 1]); } for (const i of g.i) e.I.push(b + i); };
    // glove strap with pull tab
    const st = new BW.Forge(true), ell = (rx, ry, a) => [Math.cos(a) * rx, Math.sin(a) * ry], ring = (rx, ry, z, w, t, m, a0, a1, tw) => { const fr = [], n = 46; for (let i = 0; i <= n; i++) { const a = lerp(a0, a1, i / n), p = ell(rx, ry, a), nx = Math.cos(a) / rx, ny = Math.sin(a) / ry, l = Math.hypot(nx, ny); fr.push({ o: [p[0], p[1], z + (tw || 0) * i / n], U: [nx / l, ny / l, 0], V: [0, 0, 1] }); } st.sweep([[-t, -w / 2, 0.6], [t, -w / 2, 0.6], [t, w / 2, 0.6], [-t, w / 2, 0.6]], fr, m, 0.5); };
    if (first) { ring(29.4, 21.4, 15, 18, 1.3, 'strap', 0, PI * 2.0); ring(31.2, 23.2, 15.5, 14, 1.2, 'strap2', 0.35, 2.5); { const p = ell(32.4, 24.4, 0.42); st.at(p[0], p[1], 15.5, 0, 0, 24, f => f.bx(0, -3, 0, 2.6, 9, 13, 0.9, 'guard')); }
    rigid(st, -1, (x, y, z) => [0.5, z / 100, 8, 0]);
    // sleeve with folds
    const sl = new BW.Forge(true), rows = [], n = 44, m = 74, T = (u, v, k, s) => U.tileNoise(((u % 1) + 1) % 1, ((v % 1) + 1) % 1, k, s) - 0.5;
    for (let j = 0; j <= m; j++) { const q = j / m, z = 23 + 400 * Math.pow(q, 1.25), rx = U.track([[23, 35], [60, 36.5], [130, 40], [220, 46], [320, 50], [430, 52]], z), ry = U.track([[23, 27], [60, 30], [130, 36.5], [220, 44], [320, 49], [430, 52]], z), r = [], hem = z < 37 ? 1.5 * U.smooth(23, 24.5, z) * U.smooth(37, 35.5, z) : 0, am = U.smooth(34, 58, z);
      for (let i = 0; i < n; i++) { const a = i / n * PI * 2, u = i / n; let f = 0; f += am * 3.6 * (1 - Math.abs(Math.sin(a * 1.5 + z * 0.030 + T(u, z / 330, 6, 3) * 5)) * 1.7) * (0.6 + T(u, z / 260, 4, 9) * 1.6); f += 3.0 * Math.sin(z * 0.27 + 1.7 * Math.sin(a * 2 + 0.6) + T(u, z / 200, 5, 21) * 6) * Math.exp(-Math.pow((z - 66) / 28, 2)); f += 4.2 * Math.sin(z * 0.17 + 2.1 * Math.sin(a + 1.6) + T(u, z / 240, 5, 31) * 5) * Math.exp(-Math.pow((z - 270) / 60, 2)); f += T(u, z / 128, 16, 5) * 1.8 * am; const w = 1.4 * hem; const p = ell(rx + f + w, ry + f + w, a); r.push([p[0], p[1] - (z - 20) * 0.02, z]); } rows.push(r); }
    { const r0 = rows[0], cx = p => [p[0] * 0.955, p[1] * 0.95, 22.4], c2 = p => [p[0] * 0.90, p[1] * 0.89, 26]; rows.unshift(r0.map(cx)); rows.unshift(r0.map(c2)); rows.unshift(r0.map(p => [p[0] * 0.88, p[1] * 0.86, 40])); }
    sl.skin(rows, 'cloth', null); sl.bx(-39, 6, 45, 3, 12, 22, 1, 'cloth', 0, 4, 0); rigid(sl, FORE, (x, y, z) => [Math.atan2(y, x), z / 100, 7, 0]); ARM = { P: e.P.slice(), N: e.N.slice(), I: e.I.slice(), SI: e.SI.slice(), SW: e.SW.slice(), SS: e.SS.slice(), A: e.A.slice() }; }
    if (left) { // rugged watch worn over the cuff, face on the inside of the wrist
      const w = st; w.G = {}; w.use('body'); ring(39.8, 33.4, 62, 21, 1.6, 'strap', 0, PI * 2); w.at(0, 0, 62, 0, 0, -28, f => f.at(0, -34, 0, 90, 0, 0, g => { g.lathe(0, 0, [[0, 20], [2.5, 21.5, 1], [9.5, 21.5, 1.2], [12, 18.4, 0.8], [11, 17.4], [10.6, 0]], 'poly2', 40); g.ext('z', BW.Forge.gear(24, 19.6, 21.0), 10.2, 12.4, 0.4, 'steel', [BW.Forge.circ(0, 0, 17.6, 30)]); g.cyl(0, 0, 10.8, 11.2, 17.5, 'glass', 36, 0); for (const s of [-1, 1]) for (const t of [-1, 1]) g.side(s * 20.6, t * 8, 6, 2.4, 3.4, 'steel', s, 14); g.ext('z', BW.Forge.rr(0, 0, 26, 36, 6), -1, 8, 1.6, 'poly'); for (let i = 0; i < 12; i++) g.at(0, 0, 11.35, 0, 0, i * 30, k => k.bx(0, 14.4, 0, i % 3 ? 0.9 : 1.7, 3.2, 0.2, 0, 'glow')); g.at(0, 0, 11.4, 0, 0, 38, k => k.bx(0, 4, 0, 1.5, 9, 0.2, 0, 'white')); g.at(0, 0, 11.5, 0, 0, -70, k => k.bx(0, 6, 0, 1.0, 12.5, 0.2, 0, 'white')); })); rigid(w, FORE); }
    const nv = e.P.length / 3, P = new Float32Array(e.P.length), Nn = new Int16Array(nv * 4), A = new Uint8Array(nv * 4), SI = new Uint8Array(nv * 4), SW = new Float32Array(nv * 4), SS = new Float32Array(e.SS), I = e.I.slice();
    for (let i = 0; i < P.length; i++) P[i] = e.P[i] * 0.001; for (let i = 0; i < nv; i++) { for (let j = 0; j < 3; j++) Nn[i * 4 + j] = e.N[i * 3 + j] * 32767; A[i * 4] = e.A[i * 2]; A[i * 4 + 1] = Math.min(255, e.A[i * 2 + 1]); for (let j = 0; j < 4; j++) { SI[i * 4 + j] = e.SI[i * 4 + j]; SW[i * 4 + j] = e.SW[i * 4 + j]; } }
    for (let i = 0; i < I.length; i += 3) { const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3, x0 = P[b] - P[a], x1 = P[b + 1] - P[a + 1], x2 = P[b + 2] - P[a + 2], y0 = P[c] - P[a], y1 = P[c + 1] - P[a + 1], y2 = P[c + 2] - P[a + 2]; if ((x1 * y2 - x2 * y1) * e.N[a] + (x2 * y0 - x0 * y2) * e.N[a + 1] + (x0 * y1 - x1 * y0) * e.N[a + 2] < 0) { const t = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = t; } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(Nn, 4, true)); g.setAttribute('aM', new THREE.BufferAttribute(A, 4)); g.setAttribute('aS', new THREE.BufferAttribute(SS, 4)); g.setAttribute('skinIndex', new THREE.BufferAttribute(SI, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(SW, 4)); g.setIndex(new THREE.BufferAttribute(nv > 65535 ? new Uint32Array(I) : new Uint16Array(I), 1)); return g;
  }
  const lerp = U.lerp;

  // glove, cloth and strap shading. vS: dorsal factor, distance along the finger (dm), region id (0-4 finger, 7 sleeve, 8 strap, 9 hard part), finger share
  const SKIN_FS = `
        float fuzz = 0.0; { vec3 bw = pow(an, vec3(5.0)); bw /= bw.x + bw.y + bw.z; vec4 tx, ty, tz;
        if (K >= 11 && K != 13) { float sc = K == 15 ? 46.0 : K == 14 ? 60.0 : 58.0; tx = texture2D(tNrm, vOP.zy * sc) - 0.5; ty = texture2D(tNrm, vOP.xz * sc) - 0.5; tz = texture2D(tNrm, vOP.xy * sc) - 0.5; }
        vec4 m1 = texture2D(uNoise, vOP.zy * 7.0) * bw.x + texture2D(uNoise, vOP.xz * 7.0) * bw.y + texture2D(uNoise, vOP.xy * 7.0) * bw.z; vec4 m2 = texture2D(uNoise, vOP.zy * 23.0) * bw.x + texture2D(uNoise, vOP.xz * 23.0) * bw.y + texture2D(uNoise, vOP.xy * 23.0) * bw.z;
        #define TRI(c) (bw.x * slope(tx.c, vOP.zy) + bw.y * slope(ty.c, vOP.xz) + bw.z * slope(tz.c, vOP.xy))
        if (K == 11) { // glove: knit back, leather palm, welted seam with stitches between them
          float s0 = vS.x + (m1.g - 0.5) * 0.10, fs = vS.w, id = floor(vS.z + 0.5), al = vS.y * 100.0; float palmK = id > 3.5 ? 0.18 : 0.02; float sd = s0 - palmK; // al: millimetres
          float lea = smoothstep(0.03, -0.03, sd); float tipY = id < 0.5 ? 76.0 : id < 1.5 ? 85.0 : id < 2.5 ? 79.0 : id < 3.5 ? 62.0 : 84.0; float tip = smoothstep(tipY - 0.7, tipY + 0.7, al) * step(0.5, fs); lea = max(lea, tip);
          vec3 back = vec3(0.060, 0.053, 0.043), leaC = vec3(0.150, 0.108, 0.066); cA = mix(back, leaC, lea) * (0.72 + 0.46 * m1.g + 0.22 * (m2.b - 0.5)); rgh = mix(0.94, 0.70 - m1.b * 0.12, lea); fuzz = mix(1.2, 0.25, lea);
          gH += mix(TRI(ba) * 1.25, TRI(rg) * 0.55, lea);
          float w = fwidth(sd) + 1e-5, seam = exp(-pow(sd / 0.075, 2.0)); gH += -2.0 * sd / 0.0056 * seam * 0.0011 * vec2(dFdx(sd), dFdy(sd)) * (1.0 - tip); float gv = smoothstep(0.03, 0.0, abs(sd + 0.055)) * (1.0 - tip); cA *= 1.0 - 0.55 * gv;
          float da = fract(al * 0.30 + (id * 0.37)), dl = smoothstep(0.022, 0.010, abs(sd - 0.085)) * smoothstep(0.10, 0.2, da) * smoothstep(0.80, 0.7, da) * (1.0 - tip) * step(w, 0.05); cA = mix(cA, vec3(0.20, 0.16, 0.105), dl * 0.85);
          float te = al - tipY, ts = smoothstep(0.9, 0.2, abs(te)) * step(0.5, fs); cA *= 1.0 - 0.5 * ts;
          // creases where the fingers bend
          float j1 = id > 3.5 ? 45.0 : id < 0.5 ? 44.0 : id < 1.5 ? 49.0 : id < 2.5 ? 45.0 : 36.0, j2 = j1 + (id > 3.5 ? 34.0 : id < 0.5 ? 27.0 : id < 1.5 ? 31.0 : id < 2.5 ? 29.0 : 22.0); float e1 = (al - j1) / 7.5, e2 = (al - j2) / 6.0, cr = exp(-e1 * e1) + 0.8 * exp(-e2 * e2) + 0.8 * exp(-pow(al / 9.0, 2.0)); float ph = al * 1.75 + (m1.r - 0.5) * 7.0; gH += cos(ph) * 0.42 * cr * vec2(dFdx(al), dFdy(al)) * 0.001 * smoothstep(0.5, 0.9, fs + 0.4); cA *= 1.0 - 0.28 * cr * smoothstep(0.2, 1.0, sin(ph)) * fs;
          vec2 mw = (m1.rb - 0.5); gH += slope(mw * 0.35, vOP.zx); cA = mix(cA, vec3(0.20, 0.165, 0.12), smoothstep(0.55, 0.85, m1.r) * 0.22);
        } else if (K == 15) { // ripstop camo
          vec2 q = an.x > an.y ? vOP.zy : vOP.zx;
          #define NT(s, o) (texture2D(uNoise, vOP.zy * s + o) * bw.x + texture2D(uNoise, vOP.zx * s + o) * bw.y)
          vec4 c1 = NT(4.6, 0.13), c2 = NT(12.5, 0.41); vec3 cc = mix(${v3(CAMO[0])}, ${v3(CAMO[1])}, smoothstep(0.50, 0.525, c1.g * 0.66 + c2.r * 0.34)); cc = mix(cc, ${v3(CAMO[2])}, smoothstep(0.56, 0.58, c1.b * 0.55 + c2.g * 0.45)); cc = mix(cc, vec3(0.30, 0.25, 0.165), smoothstep(0.635, 0.65, c1.r * 0.45 + c2.b * 0.55));
          vec2 gd = abs(fract(q * 170.0) - 0.5); float rip = smoothstep(0.40, 0.47, max(gd.x, gd.y)); cA = cc * (0.80 + 0.34 * m2.b) * (1.0 + 0.09 * rip) * mix(0.8, 1.1, m1.g); rgh = 0.95; fuzz = 0.9; gH += TRI(ba) * 0.85;
          float z = vS.y * 100.0; float hs = smoothstep(0.55, 0.2, abs(z - 35.0)) + smoothstep(0.55, 0.2, abs(z - 26.0)) * 0.7; float db = step(0.35, fract((q.x + q.y) * 400.0)); cA *= 1.0 - 0.35 * hs * db; vec2 mw = m1.rb - 0.5; gH += slope(mw * 0.45, vOP.zy) * bw.x + slope(mw * 0.45, vOP.xz) * bw.y; cA = mix(cA, cA * vec3(0.55, 0.5, 0.45), smoothstep(0.55, 0.9, m1.r) * 0.35 * smoothstep(80.0, 20.0, z));
        } else if (K == 14) { float wv = abs(fract(vOP.z * 620.0) - 0.5) * 2.0; cA *= 0.78 + 0.35 * wv + 0.2 * (m2.g - 0.5); rgh = 0.93; fuzz = 0.7; gH += TRI(ba) * 1.3; }
        else if (K == 13) { float edge = smoothstep(120.0, 500.0, cur); cA *= 0.85 + 0.3 * m1.g; cA += 0.02 * edge * m1.g; rgh = 0.50 + (m1.g - 0.5) * 0.25 + (m2.r - 0.5) * 0.1; gH += slope((texture2D(tNrm, vOP.xz * 70.0).rg - 0.5) * 0.28, vOP.xz); cA = mix(cA, vec3(0.10, 0.09, 0.075), max(d1.r, d2.r) * 0.3); }
        else if (K == 7) rgh = 0.05; else if (K == 10) { gGlow = vPA.rgb * 0.12; cA *= 0.2; } else { cA *= 0.85 + 0.3 * m1.g; rgh += (m1.g - 0.5) * 0.15; met = K <= 0 || K == 5 ? met : 0.0; } }`;

  class Hand {
    constructor(left, mat) {
      this.left = left; this.o = new THREE.Group(); const mir = this.mir = new THREE.Group(); if (left) mir.scale.x = -1; this.o.add(mir); this.bones = []; for (let i = 0; i < NB; i++) { const b = new THREE.Bone(); b.position.copy(BPOS[i]).multiplyScalar(0.001); this.bones.push(b); if (PARENT[i] < 0) mir.add(b); else this.bones[PARENT[i]].add(b); }
      const inv = fk(REST, []).map(m => { const k = m.clone(); k.elements[12] *= 0.001; k.elements[13] *= 0.001; k.elements[14] *= 0.001; return k.invert(); }); this.mesh = new THREE.SkinnedMesh(packHand(left), mat); this.mesh.bind(new THREE.Skeleton(this.bones, inv), new THREE.Matrix4()); this.mesh.frustumCulled = false; mir.add(this.mesh); this.pose = new Float32Array(PL).fill(-999); this.setPose(REST);
    }
    setPose(P) { let c = false; for (let i = 0; i < PL; i++) if (Math.abs(this.pose[i] - P[i]) > 0.02) { c = true; this.pose[i] = P[i]; } if (c) for (let i = 1; i < 16; i++) boneQuat(i, this.pose, this.bones[i].quaternion); }
    // elbow: point in the parent space of the hand that the forearm should aim at
    aim(elbow) { _a.copy(elbow).sub(this.o.position).applyQuaternion(_q.copy(this.o.quaternion).invert()); if (this.left) _a.x = -_a.x; _a.normalize(); if (_a.z < 0.30) _a.z = 0.30; { const k = Math.hypot(_a.x, _a.y), m = _a.z * 1.5; if (k > m) { _a.x *= m / k; _a.y *= m / k; } _a.normalize(); } this.bones[FORE].quaternion.setFromUnitVectors(_z, _a); }
  }
  const _a = new V3(), _q = new QT(), _z = new V3(0, 0, 1);

  // ------------------------------------------------------------------ hand targets
  // A target is a wrist frame plus finger pose. c: contact point on the gun, l: matching point on the hand (right-hand coordinates), t: direction of the thumb, d: direction of the back of the hand (all mm, gun space).
  const mkFrame = (left, o, g) => { // -> {p, q, pose, sp}; g: baked grasp [position mm, quaternion, pose]
    if (g) return { p: new V3(...g[0]).multiplyScalar(0.001), q: new QT(...g[1]).normalize(), pose: Float32Array.from(g[2]), sp: o.sp || 0 };
    const y = new V3(...o.d).normalize(), x = new V3(...o.t); if (!left) x.negate(); x.addScaledVector(y, -x.dot(y)).normalize(); const z = new V3().crossVectors(x, y), q = new QT().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)), pose = o.pose || POSE[o.p] || REST; let l;
    if (o.l) l = new V3(o.l[0], o.l[1], o.l[2]); else if (o.hk) { const M = fk(pose, []), c = chainPts(M); l = new V3(); for (const f of [0, 1]) l.add(c[f][1]).add(c[f][2]).addScaledVector(new V3(0, 1, 0).transformDirection(M[2 + f * 3]), -2 * (8.4 + o.hk)); l.multiplyScalar(0.25); } else { const c = chainPts(fk(pose, [])), a = c[0][3], b = c[4][3]; l = o.tip === 'index' ? a.clone() : o.tip === 'palm' ? new V3(0, -17, -70) : a.clone().add(b).multiplyScalar(0.5); }
    if (left) l.x = -l.x; return { p: new V3(...o.c).sub(l.applyQuaternion(q)).multiplyScalar(0.001), q, pose: Float32Array.from(pose), sp: o.sp || 0 };
  };
  // hand wrapped around a forend: axis (cx, cy), radius, angle of the palm around the axis, how far the fingers lead forward
  const wrap = (cx, cy, z, R, b, f, o) => { const cb = Math.cos(b * D2R), sb = Math.sin(b * D2R), sd = Math.sin(f * D2R), cd = Math.cos(f * D2R); return Object.assign({ c: [cx + cb * R, cy + sb * R, z], l: [0, -17.5, -78], d: [cb, sb, 0], t: [sb * sd, -cb * sd, -cd] }, o); };
  const POSE = { // [splay f1 f2 f3] x 4, thumb [flex abduct twist mcp ip]
    open: [-4, 8, 18, 10, 0, 8, 18, 10, 3, 10, 20, 12, 6, 14, 22, 14, -6, 4, 0, 6, 4], relax: [-2, 22, 32, 18, 0, 26, 36, 20, 2, 32, 40, 22, 3, 38, 42, 24, 6, 0, 0, 16, 14], flat: [-1, 4, 6, 4, 0, 4, 6, 4, 1, 5, 7, 4, 2, 7, 8, 5, 4, -4, 0, 6, 4],
    fist: [0, 78, 96, 56, 0, 82, 98, 58, 0, 84, 98, 58, 0, 84, 96, 56, 26, 2, 0, 34, 42], pinch: [0, 46, 48, 26, 0, 58, 60, 34, 0, 66, 70, 38, 0, 70, 74, 40, 22, 4, 10, 18, 22], hook: [0, 34, 78, 40, 0, 36, 80, 42, 0, 42, 82, 44, 0, 50, 80, 44, 8, 0, 0, 20, 18], point: [0, 14, 20, 12, 0, 62, 82, 48, 0, 72, 88, 50, 0, 76, 88, 50, 18, 0, 0, 30, 30]
  };
  const lerpArr = (a, b, k, out) => { for (let i = 0; i < out.length; i++) out[i] = a[i] + (b[i] - a[i]) * k; };

  // per weapon: hip pose [x y z mm, rx ry rz deg], camera distance and fov when aiming, recoil impulse, hands, reload choreography
  const CFG = {};
  const rhGrip = (o) => Object.assign({ c: [1, -36, 46], l: [-37, -7, -60], d: [0.883, 0.145, 0.446], t: [0, 0.951, -0.309] }, o);
  CFG.corvus = {
    hip: [96, -124, -345, 0.8, 2.2, -1.2, 56], az: -0.150, av: 48, near: 0.175, rec: [0.55, 0.10, 1.25, 0.55, 1.7], flash: 0, trig: [0, -41, -33], thumb: [-25, -30, -4],
    rh: rhGrip({ pose: [-2, 40, 42, 22, 0, 62, 66, 34, 0, 66, 68, 36, 0, 68, 66, 36, 16, 6, 0, 26, 24] }), lh: wrap(0, 37, -262, 25, 250, 46, { pose: POSE.relax, thumbAt: [-34, 38, -306] }),
    T: { mag: { c: [-10, -96, -124], l: [0, -17, -74], d: [-0.55, -0.12, -0.83], t: [-0.1, 0.96, -0.24], p: 'relax', solve: 1, parts: ['mag'] }, magOut: { rel: 'mag', o: [0, -78, -22], r: [7, 0, 0] }, tap: { c: [0, -186, -108], l: [0, -17, -66], d: [0.05, -0.97, -0.2], t: [-0.6, 0, -0.8], p: 'flat' }, pre: { rel: 'tap', o: [0, -46, -8] }, rel: { c: [-22, 0, -46], l: [-6, -16, -92], d: [-0.95, -0.1, 0.3], t: [0, 0.5, 0.87], p: 'flat' }, relB: { rel: 'rel', o: [-46, -22, 6] } },
    tac: { at: [0.15, 0.635], lh: [[0, 'hold'], [0.12, 'mag'], [0.155, 'mag'], [0.23, 'magOut'], [0.36, 'pouch'], [0.42, 'pouch'], [0.555, 'magOut'], [0.585, 'magOut'], [0.635, 'mag'], [0.655, 'mag'], [0.695, 'pre'], [0.725, 'tap'], [0.755, 'tap'], [0.92, 'hold']],
      gun: [[0, 0, 0, 0, 0, 0, 0], [0.11, -18, 18, 14, 9, 6, -14], [0.22, -30, 34, 20, 13, 10, -25], [0.40, -26, 22, 16, 9, 12, -21], [0.56, -30, 34, 16, 13, 9, -26], [0.64, -30, 42, 8, 16, 8, -27], [0.74, -26, 36, 14, 14, 6, -20], [0.90, -5, 3, 4, 1, 1, -3], [1, 0, 0, 0, 0, 0, 0]],
      hit: [[0.158, 0.05, -0.25, 0.8, 0.6], [0.632, -0.10, 0.55, 1.6, -1.2], [0.725, -0.04, 0.42, 1.1, 0.8]], ev: [[0.16, 'magout'], [0.62, 'magin']] },
    empty: { drop: 0.10, at: [0.30, 0.55], lh: [[0, 'hold'], [0.10, 'hold'], [0.28, 'pouch'], [0.33, 'pouch'], [0.47, 'magOut'], [0.50, 'magOut'], [0.55, 'mag'], [0.57, 'mag'], [0.605, 'pre'], [0.63, 'tap'], [0.65, 'tap'], [0.74, 'relB'], [0.775, 'rel'], [0.80, 'rel'], [0.95, 'hold']], open: 0.775,
      gun: [[0, 0, 0, 0, 0, 0, 0], [0.09, -14, 26, 10, 15, 8, 20], [0.17, -22, 20, 20, 8, 12, -6], [0.32, -28, 24, 18, 10, 13, -22], [0.48, -32, 36, 16, 14, 9, -26], [0.56, -32, 44, 8, 17, 8, -27], [0.64, -28, 40, 14, 15, 5, -20], [0.76, -24, 26, 18, 6, 0, 8], [0.93, -5, 4, 4, 1, 1, 1], [1, 0, 0, 0, 0, 0, 0]],
      hit: [[0.10, 0, -0.3, -1.0, -2.0], [0.548, -0.10, 0.55, 1.6, -1.2], [0.63, -0.04, 0.42, 1.1, 0.8], [0.775, 0.16, -0.1, -0.9, 2.2]], ev: [[0.10, 'magout'], [0.54, 'magin'], [0.775, 'bolt']] }
  };

  // Reload scores. Times are fractions of the reload; the sounds of player.js fall on 0.20 (magazine out), 0.60 (magazine in) and 0.85 (bolt).
  const G0 = [0, 0, 0, 0, 0, 0, 0], G1 = [1, 0, 0, 0, 0, 0, 0];
  const tacMag = tap => ({ at: [0.17, 0.605], lh: [[0, 'hold'], [0.135, 'mag'], [0.185, 'mag'], [0.27, 'magOut'], [0.385, 'pouch'], [0.43, 'pouch'], [0.54, 'magOut'], [0.565, 'magOut'], [0.605, 'mag'], [0.63, 'mag'], ...(tap ? [[0.68, 'pre'], [0.712, 'tap'], [0.74, 'tap']] : []), [0.93, 'hold']],
    gun: [G0, [0.13, -18, 18, 14, 9, 6, -14], [0.24, -30, 34, 20, 13, 10, -25], [0.42, -26, 22, 16, 9, 12, -21], [0.55, -30, 34, 16, 13, 9, -26], [0.62, -30, 42, 8, 16, 8, -27], [0.73, -26, 36, 14, 14, 6, -20], [0.91, -5, 3, 4, 1, 1, -3], G1],
    hit: [[0.19, 0.05, -0.25, 0.8, 0.6], [0.602, -0.10, 0.55, 1.6, -1.2], ...(tap ? [[0.712, -0.04, 0.42, 1.1, 0.8]] : [])], ev: [[0.20, 'magout'], [0.60, 'magin']] });
  CFG.corvus.tac = tacMag(true);
  CFG.corvus.empty = { drop: 0.19, at: [0.36, 0.60], open: 0.85, lh: [[0, 'hold'], [0.17, 'hold'], [0.33, 'pouch'], [0.38, 'pouch'], [0.525, 'magOut'], [0.55, 'magOut'], [0.60, 'mag'], [0.62, 'mag'], [0.655, 'pre'], [0.685, 'tap'], [0.705, 'tap'], [0.80, 'relB'], [0.85, 'rel'], [0.868, 'rel'], [0.99, 'hold']],
    gun: [G0, [0.10, -10, 14, 8, 8, 4, 10], [0.18, -14, 30, 10, 17, 8, 24], [0.26, -24, 18, 22, 7, 13, -10], [0.38, -28, 24, 18, 10, 13, -22], [0.53, -32, 36, 16, 14, 9, -26], [0.61, -32, 44, 8, 17, 8, -27], [0.69, -28, 40, 14, 15, 5, -20], [0.84, -22, 26, 16, 6, 0, 6], [0.95, -5, 5, 4, 1, 1, 2], G1],
    hit: [[0.18, 0, -0.35, -1.1, -2.2], [0.598, -0.10, 0.55, 1.6, -1.2], [0.685, -0.04, 0.42, 1.1, 0.8], [0.85, 0.16, -0.1, -0.9, 2.2]], ev: [[0.19, 'magout'], [0.60, 'magin'], [0.85, 'bolt']] };

  // ---- DRAVIK: magazine rocks out forwards, the right hand works the bolt handle
  CFG.dravik = {
    hip: [96, -126, -330, 0.8, 2.4, -1.4, 56], az: -0.130, av: 46, near: 0.17, rec: [0.72, 0.13, 1.65, 0.75, 2.4], flash: 1, trig: [0, -43, -35], thumb: [-25, -34, -6], throw: 0.052,
    rh: rhGrip({ c: [1, -38, 43] }), lh: wrap(0, 8, -240, 23, 250, 44, { pose: POSE.relax, thumbAt: [-34, 14, -286] }),
    T: { mag: { c: [-11, -92, -124], l: [0, -17, -74], d: [-0.55, -0.12, -0.83], t: [-0.1, 0.96, -0.24], p: 'relax', solve: 1, parts: ['mag'] }, magRock: { rel: 'mag', o: [0, -3, -3], r: [17, 0, 0], pv: [0, -16, -120] }, magOut: { rel: 'mag', o: [-4, -74, -52], r: [26, 0, 0] },
      rack: { right: 1, c: [27, 38, -56], hk: 4, d: [0.35, -0.10, -0.93], t: [0.18, 0.98, -0.04], p: 'hook' }, rack1: { right: 1, rel: 'rack', o: [2, 0, 52] }, rackOff: { right: 1, rel: 'rack', o: [34, -4, 66] } },
    tac: { at: [0.17, 0.605], lh: [[0, 'hold'], [0.135, 'mag'], [0.18, 'mag'], [0.215, 'magRock'], [0.295, 'magOut'], [0.39, 'pouch'], [0.43, 'pouch'], [0.53, 'magOut'], [0.565, 'magRock'], [0.605, 'mag'], [0.66, 'mag'], [0.90, 'hold']],
      gun: [G0, [0.13, -16, 20, 12, 10, 5, -16], [0.22, -26, 36, 20, 15, 8, -28], [0.42, -24, 24, 16, 10, 11, -22], [0.55, -28, 36, 14, 15, 8, -28], [0.62, -28, 44, 6, 18, 6, -27], [0.75, -18, 22, 10, 8, 4, -14], [0.92, -4, 3, 3, 1, 1, -2], G1], hit: [[0.19, 0.06, -0.2, 1.0, 0.9], [0.602, -0.08, 0.55, 1.9, -1.6]], ev: [[0.20, 'magout'], [0.60, 'magin']] },
    empty: { at: [0.15, 0.605], bolt: [[0.795, 0], [0.845, 1], [0.855, 1], [0.872, 0]], lh: [[0, 'hold'], [0.11, 'mag'], [0.16, 'mag'], [0.20, 'magRock'], [0.27, 'magOut'], [0.36, 'pouch'], [0.42, 'pouch'], [0.53, 'magOut'], [0.565, 'magRock'], [0.605, 'mag'], [0.625, 'mag'], [0.74, 'hold']],
      rh: [[0, 'grip'], [0.69, 'grip'], [0.78, 'rack'], [0.795, 'rack'], [0.845, 'rack1'], [0.855, 'rack1'], [0.885, 'rackOff'], [0.985, 'grip']],
      gun: [G0, [0.11, -16, 20, 12, 10, 5, -16], [0.21, -26, 36, 20, 15, 8, -28], [0.40, -24, 24, 16, 10, 11, -22], [0.55, -28, 36, 14, 15, 8, -28], [0.62, -28, 44, 6, 18, 6, -26], [0.77, -30, 26, -6, 8, 10, 20], [0.85, -28, 24, 14, 11, 9, 26], [0.95, -6, 5, 3, 1, 2, 6], G1], hit: [[0.19, 0.06, -0.2, 1.0, 0.9], [0.602, -0.08, 0.55, 1.9, -1.6], [0.845, 0.35, 0, 1.0, -0.8], [0.868, -0.22, 0, -1.2, 1.2]], ev: [[0.19, 'magout'], [0.60, 'magin'], [0.845, 'bolt']] }
  };
  // ---- WASP: straight magazine, left hand pulls the cocking handle
  CFG.wasp = {
    hip: [92, -122, -325, 0.8, 2.6, -1.4, 57], az: -0.155, av: 48, near: 0.17, rec: [0.42, 0.07, 0.80, 0.55, 1.3], flash: 2, trig: [0, -41, -33], thumb: [-25, -32, -4],
    rh: rhGrip(), lh: { c: [-3, -18, -246], l: [-37, -7, -60], d: [-0.86, 0.10, 0.50], t: [0, 0.99, -0.14], pose: POSE.fist, thumbAt: [16, -24, -292] },
    T: { mag: { c: [-9, -112, -140], l: [0, -17, -74], d: [-0.62, -0.10, -0.78], t: [-0.1, 0.98, -0.18], p: 'relax', solve: 1, parts: ['mag'] }, magOut: { rel: 'mag', o: [0, -84, -4], r: [3, 0, 0] }, tap: { c: [0, -203, -129], l: [0, -17, -66], d: [0.05, -0.99, -0.05], t: [-0.6, 0, -0.8], p: 'flat' }, pre: { rel: 'tap', o: [0, -44, 0] },
      ch0: { c: [-35, 45, -140], hk: 5, d: [-0.25, -0.17, -0.95], t: [-0.64, 0.76, 0.03], p: 'hook' }, ch1: { rel: 'ch0', o: [-2, 0, 46] }, chOff: { rel: 'ch0', o: [-30, 14, 58] } },
    tac: tacMag(true),
    empty: { at: [0.13, 0.575], ch: [[0.785, 0], [0.838, 1], [0.848, 1], [0.862, 0]], bolt: [[0, 1], [0.848, 1], [0.862, 0]], lh: [[0, 'hold'], [0.10, 'mag'], [0.145, 'mag'], [0.22, 'magOut'], [0.33, 'pouch'], [0.37, 'pouch'], [0.50, 'magOut'], [0.525, 'magOut'], [0.575, 'mag'], [0.595, 'mag'], [0.632, 'pre'], [0.66, 'tap'], [0.68, 'tap'], [0.77, 'ch0'], [0.785, 'ch0'], [0.838, 'ch1'], [0.848, 'ch1'], [0.88, 'chOff'], [0.985, 'hold']],
      gun: [G0, [0.10, -18, 18, 14, 9, 6, -14], [0.20, -30, 34, 20, 13, 10, -25], [0.37, -26, 22, 16, 9, 12, -21], [0.51, -30, 34, 16, 13, 9, -26], [0.59, -30, 42, 8, 16, 8, -27], [0.67, -26, 36, 14, 14, 6, -20], [0.78, -20, 16, 0, 3, 6, -12], [0.85, -20, 20, 16, 7, 9, -16], [0.95, -5, 4, 4, 1, 1, -2], G1], hit: [[0.15, 0.05, -0.25, 0.8, 0.6], [0.573, -0.10, 0.5, 1.5, -1.2], [0.66, -0.04, 0.4, 1.0, 0.8], [0.838, 0.30, 0, 0.6, 0.8], [0.86, -0.25, 0, -1.0, -1.4]], ev: [[0.16, 'magout'], [0.575, 'magin'], [0.85, 'bolt']] }
  };
  // ---- BREAKER: shells go into the tube one by one from below
  CFG.breaker = {
    hip: [96, -118, -335, 0.8, 2.4, -1.4, 56], az: -0.150, av: 47, near: 0.10, rec: [1.9, 0.42, 4.2, 1.5, 4.5], flash: 3, trig: [0, -40, -31], thumb: [-26, -30, -4], throw: 0.066,
    rh: rhGrip(), lh: wrap(0, -1, -318, 24.6, 252, 40, { pose: POSE.relax, sp: 2, parts: ['pump'], thumbAt: [-34, 4, -362] }),
    T: { load0: { c: [0, -38, -8], d: [-0.35, -0.6, -0.7], t: [-0.8, 0.56, -0.08], p: 'pinch' }, load1: { rel: 'load0', o: [0, 14, -56] }, load2: { rel: 'load0', o: [-26, -30, -34] } },
    shell: { at: [0, -36, -16], gone: 0.50, lh: [[0, 'pouch'], [0.05, 'pouch'], [0.30, 'load0'], [0.35, 'load0'], [0.50, 'load1'], [0.55, 'load1'], [0.68, 'load2'], [1, 'pouch']], gun: [[0, -34, 40, 10, 15, 12, -40], [0.30, -34, 42, 10, 16, 12, -42], [0.50, -34, 45, 2, 18, 11, -43], [0.70, -34, 40, 8, 15, 12, -40], [1, -34, 40, 10, 15, 12, -40]], hit: [[0.46, -0.14, 0.30, 1.2, -0.8]], ev: [[0.5, 'shell']] }
  };
  CFG.breaker.tac = CFG.breaker.empty = CFG.breaker.shell;
  // ---- ANVIL: cover open, old box off, new box on, belt in, cover shut
  const covLh = [['latch', 0], ['coverMid', 0.5], ['coverUp', 1]];
  CFG.anvil = {
    hip: [104, -138, -315, 0.6, 2.2, -1.2, 57], az: -0.165, av: 48, near: 0.17, rec: [0.60, 0.10, 0.95, 0.65, 1.9], flash: 4, trig: [0, -45, -31], thumb: [-31, -34, -4], coverAxis: [0.046, -0.158],
    rh: rhGrip({ c: [1, -37, 46] }), lh: wrap(0, 22, -262, 28, 250, 42, { pose: POSE.relax, thumbAt: [-38, 26, -306], parts: ['body'] }),
    T: { mag: { c: [-34, -150, -46], l: [0, -17, -74], d: [-0.25, -0.96, -0.1], t: [-0.55, 0.1, -0.8], p: 'flat', solve: 1, parts: ['mag'] }, magOut: { rel: 'mag', o: [-46, -86, 6], r: [0, 0, 8] },
      latch: { c: [-22, 60, 4], l: [0, -15, -96], d: [-0.6, 0.78, 0.15], t: [0.41, 0.145, 0.885], p: 'relax' }, coverMid: { rel: 'latch', o: [-2, 74, -24], r: [-14, 0, 0] }, coverUp: { rel: 'latch', o: [-6, 126, -80], r: [-26, 0, 0] }, belt: { c: [-30, 50, -22], d: [-0.45, 0.88, 0.05], t: [0.65, 0.29, 0.69], p: 'pinch' }, belt1: { rel: 'belt', o: [24, 3, 0] },
      ch0: { right: 1, c: [40, 20, -95], hk: 6, d: [0.35, -0.10, -0.93], t: [0.18, 0.98, -0.04], p: 'hook' }, ch1: { right: 1, rel: 'ch0', o: [2, 0, 60] } }, throw: 0.060,
    tac: { at: [0.18, 0.60], cover: [[0.085, 0], [0.105, 0.5], [0.125, 1], [0.765, 1], [0.79, 0.5], [0.812, 0]], belt: [0.18, 0.655], lh: [[0, 'hold'], [0.068, 'latch'], [0.085, 'latch'], [0.105, 'coverMid'], [0.125, 'coverUp'], [0.17, 'mag'], [0.19, 'mag'], [0.25, 'magOut'], [0.36, 'pouch'], [0.42, 'pouch'], [0.53, 'magOut'], [0.60, 'mag'], [0.62, 'mag'], [0.67, 'belt'], [0.70, 'belt1'], [0.72, 'belt1'], [0.765, 'coverUp'], [0.79, 'coverMid'], [0.812, 'latch'], [0.835, 'latch'], [0.94, 'hold']],
      gun: [G0, [0.07, -14, -8, 14, 5, 5, -8], [0.13, -26, -30, 34, 9, 8, -12], [0.24, -34, 8, 26, 12, 10, -22], [0.40, -30, -8, 26, 9, 11, -18], [0.56, -34, 12, 24, 13, 9, -24], [0.62, -32, 18, 18, 14, 8, -24], [0.70, -30, -18, 32, 9, 8, -14], [0.78, -26, -28, 32, 8, 7, -11], [0.83, -20, -14, 18, 8, 5, -8], [0.95, -3, 1, 3, 1, 1, -1], G1],
      hit: [[0.125, 0.1, 0.1, 0.8, 0.4], [0.195, 0.05, -0.3, 0.8, 1.2], [0.60, -0.06, 0.6, 1.6, -1.8], [0.70, -0.04, 0, 0.4, 0.5], [0.812, 0.06, -0.65, -1.9, 1.0]], ev: [[0.10, 'cover'], [0.20, 'magout'], [0.60, 'magin'], [0.81, 'cover']] },
    empty: null
  };
  { const t = CFG.anvil.tac, sq = p => p > 0.62 ? 0.62 + (p - 0.62) * 0.80 : p, m = K => K.map(k => [sq(k[0]), ...k.slice(1)]); CFG.anvil.empty = { at: t.at, cover: m(t.cover), belt: t.belt.map(sq), lh: [...m(t.lh.slice(0, -1)), [0.89, 'hold']], ch: [[0.862, 0], [0.90, 1], [0.908, 1], [0.93, 0]], rh: [[0, 'grip'], [0.79, 'grip'], [0.85, 'ch0'], [0.862, 'ch0'], [0.90, 'ch1'], [0.908, 'ch1'], [0.93, 'ch0'], [0.99, 'grip']], gun: [...m(t.gun.slice(0, -2)), [0.86, -24, -6, 4, 6, 7, 8], [0.905, -24, -6, 20, 8, 7, 12], [0.965, -4, -1, 3, 1, 1, 2], G1], hit: [...m(t.hit), [0.90, 0.30, 0, 0.8, -0.6], [0.93, -0.2, 0, -1.0, 1.0]], ev: [...m(t.ev), [0.90, 'bolt']] }; }
  // ---- LONGREACH: bolt worked by the right hand, short box magazine
  const KN = [-11.4, 45.5, 0];
  CFG.longreach = {
    hip: [112, -150, -372, 0.4, 2.6, -1.2, 56], az: -0.250, av: 46, near: 0.10, rec: [1.9, 0.34, 3.6, 0.9, 3.2], flash: 5, trig: [0, -43, -31], thumb: [-28, -34, -2], throw: 0.072, boltAxis: [0, 0.034],
    rh: rhGrip({ c: [1, -37, 48] }), lh: wrap(0, -4, -286, 25, 252, 42, { pose: POSE.relax, thumbAt: [-34, 4, -332], parts: ['body'] }),
    T: { mag: { c: [-8, -84, -96], l: [0, -17, -80], d: [-0.6, -0.75, -0.25], t: [-0.3, 0.5, -0.8], p: 'relax', solve: 1, parts: ['mag'] }, magOut: { rel: 'mag', o: [0, -74, 0], r: [5, 0, 0] }, tap: { c: [0, -92, -96], l: [0, -17, -66], d: [0.05, -0.99, -0.05], t: [-0.6, 0, -0.8], p: 'flat' }, pre: { rel: 'tap', o: [0, -42, 0] },
      kn0: { right: 1, c: [50, 20, 74], hk: 9, d: [0.72, 0.2, -0.43], t: [-0.03, 0.80, 0.33], p: 'hook' }, kn1: { right: 1, rel: 'kn0', o: KN, r: [0, 0, 24] }, kn2: { right: 1, rel: 'kn0', o: [KN[0], KN[1], 72], r: [0, 0, 24] } },
    cycle: [[0, 'grip'], [0.20, 'kn0'], [0.24, 'kn0'], [0.34, 'kn1'], [0.48, 'kn2'], [0.54, 'kn2'], [0.69, 'kn1'], [0.80, 'kn0'], [0.84, 'kn0'], [1, 'grip']], tac: tacMag(true)
  };
  { const e = tacMag(true), sq = p => p > 0.60 ? 0.60 + (p - 0.60) * 0.42 : p, m = K => K.map(k => [sq(k[0]), ...k.slice(1)]); CFG.longreach.empty = { at: e.at, cyc: [0.665, 0.985], lh: m(e.lh), gun: [...e.gun.slice(0, 6), [0.68, -26, 30, 10, 10, 6, -12], [0.80, -16, 12, 4, 3, 4, 3], [0.94, -4, 3, 3, 1, 1, 2], G1], hit: [...m(e.hit), [0.82, 0.25, 0, 0.7, -0.8], [0.885, -0.2, 0, -0.8, 0.9]], ev: [...m(e.ev), [0.80, 'bolt']] }; }
  // ---- WARDEN: two-handed hold, magazine drops free, slide released with an overhand pull
  CFG.warden = {
    hip: [52, -118, -400, 1.4, 3.2, -1.6, 54], az: -0.375, av: 46, near: 0.10, rec: [0.85, 0.16, 4.6, 0.9, 2.6], flash: 6, trig: [0, -22, -34], thumb: [-21, 10, -26], throw: 0.040, overR: true,
    rh: rhGrip({ c: [1, -6, 44], t: [0, 0.965, -0.26] }), lh: { c: [-17, -46, 24], l: [-6, -17, -64], d: [-0.93, 0, -0.27], t: [0.12, 0.87, -0.42], p: 'relax', thumbAt: [-22, 14, -62] },
    T: { mag: { c: [0, -104, 45], l: [0, -17, -66], d: [-0.1, -0.97, 0.2], t: [-0.75, 0, -0.65], p: 'flat', solve: 1, parts: ['mag'] }, magOut: { rel: 'mag', o: [0, -112, 34] }, rack: { c: [0, 57, 62], l: [0, -16, -80], d: [0, 1, 0], t: [0.6, 0, 0.8], p: 'hook', parts: ['slide'] }, rack1: { rel: 'rack', o: [0, 0, 7] }, rackOff: { rel: 'rack', o: [-40, 14, 40] } },
    tac: { drop: 0.18, at: [0.34, 0.60], lh: [[0, 'hold'], [0.12, 'hold'], [0.30, 'pouch'], [0.36, 'pouch'], [0.53, 'magOut'], [0.55, 'magOut'], [0.60, 'mag'], [0.66, 'mag'], [0.92, 'hold']], gun: [G0, [0.10, 4, 20, 14, 10, 4, -4], [0.18, 6, 34, 30, 15, 6, 12], [0.34, 2, 40, 44, 16, 10, -14], [0.54, 0, 46, 48, 19, 10, -20], [0.61, 0, 56, 42, 22, 9, -19], [0.72, 2, 30, 26, 11, 6, -9], [0.92, 0, 3, 3, 1, 1, -1], G1], hit: [[0.18, 0, -0.3, -1.4, -2.0], [0.598, -0.05, 0.7, 2.4, -0.8]], ev: [[0.18, 'magout'], [0.60, 'magin']] },
    empty: { drop: 0.18, at: [0.34, 0.60], open: 0.852, lh: [[0, 'hold'], [0.12, 'hold'], [0.30, 'pouch'], [0.36, 'pouch'], [0.53, 'magOut'], [0.55, 'magOut'], [0.60, 'mag'], [0.63, 'mag'], [0.78, 'rack'], [0.80, 'rack'], [0.845, 'rack1'], [0.852, 'rack1'], [0.88, 'rackOff'], [0.99, 'hold']], gun: [G0, [0.10, 4, 20, 14, 10, 4, -4], [0.18, 6, 34, 30, 15, 6, 12], [0.34, 2, 40, 44, 16, 10, -14], [0.54, 0, 46, 48, 19, 10, -20], [0.61, 0, 56, 42, 22, 9, -19], [0.74, 0, 34, 30, 9, 9, 6], [0.85, -4, 30, 34, 8, 11, 14], [0.95, 0, 5, 4, 1, 2, 3], G1], hit: [[0.18, 0, -0.3, -1.4, -2.0], [0.598, -0.05, 0.7, 2.4, -0.8], [0.855, -0.30, 0.05, -2.2, 1.4]], ev: [[0.18, 'magout'], [0.60, 'magin'], [0.85, 'bolt']] }
  };
  // ---- inspect: left side, then a turn to the right side with the support hand off the gun
  const INSPECT = { gun: [G0, [0.15, -34, 38, 6, 9, 46, 4], [0.40, -46, 48, 4, 14, 56, -12], [0.58, -120, 30, 30, 8, -46, 20], [0.82, -126, 40, 24, 13, -56, 34], G1], lh: [[0, 'hold'], [0.42, 'hold'], [0.55, 'pouch'], [0.84, 'pouch'], [0.98, 'hold']] };
  const INSPECT_P = { gun: [G0, [0.15, -30, 44, 40, 14, 50, 10], [0.40, -36, 52, 44, 18, 62, -10], [0.58, -56, 40, 50, 12, -44, 24], [0.82, -60, 48, 50, 16, -56, 38], G1], lh: [[0, 'hold'], [0.05, 'hold'], [0.18, 'pouch'], [0.86, 'pouch'], [0.98, 'hold']] };
  for (const id in CFG) if (!CFG[id].inspect) CFG[id].inspect = id === 'warden' ? INSPECT_P : INSPECT;

  // finger poses solved against the real surfaces: weapon.target -> [wrist position mm, wrist rotation, 21 joint angles]
  const GRASP = {
    'corvus.rh': [[-14.4, -49.7, 111.6], [0.0566, -0.3007, -0.6059, 0.7343], [-2, 25, 44, 46, 0, 68, 81, 50, 1, 54, 73, 45, 2, 32, 60, 37, 2, 24, 37, 43, 33]],
    'corvus.lh': [[-68, 22.1, -210.6], [-0.3899, 0.0166, 0.8844, 0.2559], [10, -15, 19, 12, -2, 24, 82, 51, 1, 61, 61, 38, 1, 71, 43, 26, -11, -6, 37, 29, 62]],
    'corvus.mag': [[-86.2, -97.3, -100.7], [-0.3954, -0.1884, 0.7123, 0.5485], [-4, 88, 120, 78, 1, 77, 47, 28, -8, 58, 66, 41, 2, -11, 52, 32, 10, 19, -7, 20, 19]],
    'dravik.rh': [[-24.1, -58, 111.7], [0.1092, -0.3194, -0.5879, 0.7351], [-5, 24, 49, 37, 0, 65, 81, 51, 1, 54, 72, 45, 2, 32, 60, 37, 10, 14, 28, 26, 28]],
    'dravik.lh': [[-61.4, -20.2, -198.4], [-0.4614, 0.0184, 0.868, 0.1828], [-4, 26, 76, 47, 0, 68, 66, 36, 1, 81, 49, 29, 2, 76, 48, 24, -14, 25, 40, 45, 62]],
    'dravik.mag': [[-73.7, -84.9, -87.5], [-0.2551, -0.2758, 0.582, 0.7212], [-1, 80, 56, 35, -2, 77, 64, 35, 4, 49, 84, 51, 9, -15, 6, 4, -14, -26, -33, 29, 28]],
    'wasp.rh': [[-22.6, -51.6, 115.7], [0.1004, -0.301, -0.5942, 0.7391], [-8, 25, 31, 22, 0, 60, 81, 50, 1, 49, 73, 45, 2, 30, 57, 35, 10, 12, 27, 30, 26]],
    'wasp.lh': [[13.8, -54.8, -185.2], [0.1549, 0.196, 0.6961, 0.6731], [-1, 69, 82, 51, 0, 74, 85, 53, 1, 51, 85, 52, 2, 75, 91, 56, 27, 14, 40, 26, 51]],
    'wasp.mag': [[-79.8, -117.1, -104.1], [-0.2789, -0.2945, 0.6306, 0.6617], [-1, 51, 86, 45, -4, 67, 73, 36, 3, 51, 81, 49, 2, -6, 9, 6, -6, -21, 0, 7, 7]],
    'breaker.rh': [[-18.2, -53.8, 111.6], [0.0734, -0.32, -0.5986, 0.7307], [-8, 23, 56, 45, 0, 68, 79, 49, 1, 56, 71, 44, 3, 36, 50, 33, 32, 7, 1, 0, -4]],
    'breaker.lh': [[-63.6, -22.1, -266.9], [-0.4799, 0.0402, 0.8555, 0.1901], [-3, 26, 74, 46, 1, 71, 59, 39, 1, 79, 49, 30, -1, 72, 50, 26, -14, 20, 40, 29, 62]],
    'anvil.rh': [[-10.7, -57.2, 112.9], [0.0447, -0.2919, -0.6039, 0.7404], [-8, 15, 70, 44, 0, 70, 78, 49, 1, 57, 71, 44, 0, 37, 52, 33, 7, 36, 40, 44, 21]],
    'anvil.lh': [[-64.4, 2.3, -212.8], [-0.4306, 0.0501, 0.8689, 0.239], [-8, -15, 4, 2, -7, -14, 6, 4, 1, 72, 48, 30, 0, 70, 45, 27, -14, -12, -32, 31, 62]],
    'anvil.mag': [[-95.3, -164.9, -0.9], [-0.4619, -0.0294, 0.8813, 0.0957], [1, 2, 22, 14, -6, 8, 22, 14, 4, 16, 59, 51, 0, 16, 44, 26, -3, -4, 0, 12, 11]],
    'longreach.rh': [[-7.7, -53.1, 116.7], [0.0371, -0.2575, -0.6189, 0.7411], [-8, 20, 33, 25, 0, 64, 83, 52, 1, 52, 75, 47, 2, 33, 58, 38, 30, 4, -1, 0, -4]],
    'longreach.lh': [[-102.8, 11.5, -267], [-0.5581, 0.0933, 0.7799, 0.2674], [10, -7, 4, 2, 6, -9, 41, 25, 2, -15, 55, 36, 10, 0, 4, 3, -14, -22, -18, 50, 62]],
    'longreach.mag': [[-83.6, -64.7, -60.1], [-0.4954, 0.0541, 0.8198, 0.2819], [-3, -15, 6, 4, -4, 30, 42, 26, -1, 48, 75, 46, 2, 52, 62, 38, 13, -2, 0, 19, 19]],
    'warden.rh': [[-14.5, -25.5, 110.8], [0.0856, -0.2831, -0.6013, 0.7423], [-8, 23, 57, 37, 0, 55, 72, 45, 1, 49, 62, 41, 2, 32, 43, 27, 24, 7, -5, 0, -4]],
    'warden.lh': [[-50.4, -35, 80.3], [-0.2294, 0.0939, 0.7267, 0.6407], [-1, 47, 55, 34, 0, 54, 60, 37, 10, 31, 73, 44, 0, 11, 67, 41, -10, -19, -31, 14, 6]],
    'warden.mag': [[-42.2, -97.6, 85.7], [-0.4011, 0.1438, 0.9039, 0.037], [1, 87, 97, 62, -3, 81, 47, 23, -3, 76, 95, 70, -2, 91, 108, 70, 28, -3, 3, 47, 42]]
  };

  // ------------------------------------------------------------------ flash and lens
  BW.flashTex = function () { // soft star used by the soldiers
    const c = BW.Tex.canvas(256, 256), g = c.getContext('2d'); g.translate(128, 128); g.globalCompositeOperation = 'lighter';
    const r = g.createRadialGradient(0, 0, 0, 0, 0, 90); r.addColorStop(0, 'rgba(255,244,210,1)'); r.addColorStop(0.22, 'rgba(255,196,96,0.75)'); r.addColorStop(0.6, 'rgba(255,110,30,0.18)'); r.addColorStop(1, 'rgba(255,80,10,0)'); g.fillStyle = r; g.fillRect(-128, -128, 256, 256);
    for (let i = 0; i < 9; i++) { g.save(); g.rotate(i / 9 * PI * 2 + Math.random() * 0.4); const l = 60 + Math.random() * 62, w = 7 + Math.random() * 10, q = g.createLinearGradient(0, 0, l, 0); q.addColorStop(0, 'rgba(255,235,180,0.95)'); q.addColorStop(0.5, 'rgba(255,160,60,0.5)'); q.addColorStop(1, 'rgba(255,90,20,0)'); g.fillStyle = q; g.beginPath(); g.moveTo(0, -w); g.quadraticCurveTo(l * 0.5, -w * 0.4, l, 0); g.quadraticCurveTo(l * 0.5, w * 0.4, 0, w); g.fill(); g.restore(); }
    return BW.Tex.canvasTex(c);
  };
  BW.flashMat = t => new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color(9, 7.5, 6), transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, fog: false });
  // Procedural flash: every quad carries a shape id, the seed changes with each shot, so no two flashes look alike.
  const FL_VS = 'attribute vec2 aQ; varying vec2 vU; varying float vK; void main(){ vU = uv; vK = aQ.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
  const FL_FS = `varying vec2 vU; varying float vK; uniform sampler2D uNoise; uniform float uSeed, uLife, uPet, uPow, uAds;
    void main(){ vec2 p = vU * 2.0 - 1.0; float a = 0.0, r = length(p), an = atan(p.y, p.x); vec3 c;
      float n = texture2D(uNoise, vec2(an * 0.159 * 3.0 + uSeed, uSeed * 1.7)).g, n2 = texture2D(uNoise, p * 0.33 + uSeed).b;
      if (vK < 0.5) { float s = pow(abs(cos(an * uPet * 0.5 + uSeed * 6.0)), 5.0); float R = 0.20 + 0.72 * s * (0.45 + 0.75 * n) + 0.10 * n; a = smoothstep(R, R * 0.12, r) * (0.35 + 0.65 * smoothstep(0.02, 0.5, s + n * 0.35)) + 0.55 * smoothstep(0.20, 0.0, r); a *= 0.45 + 0.95 * n2; }
      else if (vK < 1.5) { float x = vU.x, w = (0.30 * sin(min(x * 2.6, 3.1416) ) + 0.05) * (0.55 + 0.9 * texture2D(uNoise, vec2(x * 0.5 + uSeed, uSeed)).g); float d = abs(p.y + (n2 - 0.5) * 0.35 * x); a = smoothstep(w, w * 0.15, d) * smoothstep(1.0, 0.35, x) * smoothstep(0.0, 0.04, x); a *= 0.55 + 0.8 * n2; }
      else { gl_FragColor = vec4(vec3(1.0, 0.50, 0.20) * uPow * 0.16, exp(-r * r * 7.0) * (0.25 + 1.1 * n * n2) * smoothstep(1.0, 0.6, r) * 0.62 * (1.0 - uAds) * uLife); return; }
      a = clamp(a, 0.0, 1.0); c = mix(vec3(1.0, 0.20, 0.03), vec3(1.0, 0.62, 0.22), smoothstep(0.05, 0.5, a)); c = mix(c, vec3(1.0, 0.93, 0.78), smoothstep(0.45, 0.95, a)); gl_FragColor = vec4(c * uPow * (0.4 + a), a * uLife); }`;
  const SM_VS = 'uniform float uTime, uK; uniform vec3 uUp, uDr; varying vec2 vU; void main(){ vU = uv; float h = uv.y; vec4 o = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0); vec3 up = (viewMatrix * vec4(uUp, 0.0)).xyz; float t = uTime * 2.3; vec3 c = o.xyz + up * h * 0.17 + (viewMatrix * vec4(uDr, 0.0)).xyz * h * h; c.x += (sin(t + h * 7.0) * 0.010 + sin(t * 0.63 + h * 13.0) * 0.006) * h; c.x += position.x * (0.006 + h * 0.040); gl_Position = projectionMatrix * vec4(c, 1.0); }';
  const SM_FS = 'uniform sampler2D uNoise; uniform float uTime, uK; uniform vec3 uCol; varying vec2 vU; void main(){ float n = texture2D(uNoise, vec2(vU.x * 0.10 + 0.2, vU.y * 0.42 - uTime * 0.33)).g, m = texture2D(uNoise, vec2(vU.x * 0.23, vU.y * 0.9 - uTime * 0.6)).b; float e = 1.0 - abs(vU.x * 2.0 - 1.0); float a = smoothstep(0.0, 0.6, e) * smoothstep(0.30, 0.75, n * 0.65 + m * 0.4) * smoothstep(0.0, 0.05, vU.y) * smoothstep(1.0, 0.25, vU.y); gl_FragColor = vec4(uCol, a * uK * 0.55); }';
  // Collimated reticle: drawn along the bore direction, so it stays on target when the gun moves. Thin film tint and a faint sky reflection on the glass.
  const LENS_FS = `varying vec3 vP; varying vec2 vU; uniform vec3 uF, uR, uUp, uSky; uniform float uHolo, uOn;
    void main(){ vec3 r = normalize(vP), d = r / max(dot(r, uF), 0.01) - uF; vec2 p = vec2(dot(d, uR), dot(d, uUp)); float l = length(p), w = fwidth(l) * 0.75, a = 0.0, g = 0.0, k = 0.0;
      if (uHolo > 0.5) { a += smoothstep(0.0021 + w, 0.0021 - w, l); a += smoothstep(0.0008 + w, 0.0008 - w, abs(l - 0.0195)); k = max(smoothstep(0.0062, 0.0022, l), smoothstep(0.0042, 0.0008, abs(l - 0.0195))) * 0.55; vec2 q = abs(p); float ax = min(q.x, q.y), lo = max(q.x, q.y); a += smoothstep(0.0008 + w, 0.0008 - w, ax) * smoothstep(0.0168 - w, 0.0168 + w, lo) * smoothstep(0.0245 + w, 0.0245 - w, lo); g = exp(-pow((l - 0.0195) / 0.0022, 2.0)) * 0.10 + exp(-l * l / 0.000012) * 0.22; }
      else { a += smoothstep(0.0034 + w, 0.0034 - w, l); g = exp(-l * l / 0.000030) * 0.16; k = smoothstep(0.0090, 0.0034, l) * 0.62; }
      a = clamp(a, 0.0, 1.0) * uOn; g *= uOn; k *= uOn; vec2 e = abs(vU - 0.5) * 2.0; float edge = smoothstep(0.80, 1.0, max(e.x, e.y)), nv = abs(dot(r, uF)), fr = pow(1.0 - nv, 3.0);
      float st = smoothstep(0.10, 0.0, abs(vU.x * 0.7 + vU.y - 1.22)) * 0.05; vec3 film = mix(vec3(0.05, 0.10, 0.16), vec3(0.20, 0.07, 0.13), smoothstep(0.1, 0.95, vU.y + (vU.x - 0.5) * 0.4)); float base = 0.055 + edge * 0.18 + fr * 0.5 + st;
      vec3 col = film * uSky * (0.55 + fr * 2.0) + uSky * st; float A = clamp(max(max(base, k), a), 0.02, 1.0); float lit = clamp(dot(uSky, vec3(0.33)), 0.5, 1.6); vec3 em = mix(vec3(1.55, 0.006, 0.004), vec3(2.2, 0.05, 0.03), smoothstep(0.0022, 0.0, l)) * lit; gl_FragColor = vec4((col * base * 3.0 * (1.0 - a) + em * a + vec3(1.0, 0.03, 0.01) * g * (1.0 - a)) / A, A); }`;

  // ------------------------------------------------------------------ helpers
  const FWD = new V3(0, 0, -1), spring = (s, k, d, dt) => { s.v += (-k * s.x - d * s.v) * dt; s.x += s.v * dt; };
  const Q1 = new QT(), Q2 = new QT(), P1 = new V3(), P2 = new V3(), M1 = new THREE.Matrix4(), M2 = new THREE.Matrix4(), ONE = new V3(1, 1, 1), E1 = new THREE.Euler();
  // smooth curve through keys [t, a, b, c, ...]: cubic Hermite with averaged slopes, writes into out
  function curve(K, t, out) {
    const n = K.length, m = K[0].length - 1; if (t <= K[0][0]) { for (let j = 0; j < m; j++) out[j] = K[0][j + 1]; return; } if (t >= K[n - 1][0]) { for (let j = 0; j < m; j++) out[j] = K[n - 1][j + 1]; return; }
    let i = 1; while (t > K[i][0]) i++; const a = K[i - 1], b = K[i], z = K[i - 2], y = K[i + 1], h = b[0] - a[0], u = (t - a[0]) / h, u2 = u * u, u3 = u2 * u, h0 = 2 * u3 - 3 * u2 + 1, h1 = u3 - 2 * u2 + u, h2 = 3 * u2 - 2 * u3, h3 = u3 - u2;
    for (let j = 1; j <= m; j++) { const s = (b[j] - a[j]) / h; let m0 = 0, m1 = 0; if (z) { const q = (a[j] - z[j]) / (a[0] - z[0]); m0 = q * s <= 0 ? 0 : (q + s) * 0.5; if (Math.abs(m0) > 3 * Math.min(Math.abs(q), Math.abs(s))) m0 = Math.sign(m0) * 3 * Math.min(Math.abs(q), Math.abs(s)); } if (y) { const q = (y[j] - b[j]) / (y[0] - b[0]); m1 = q * s <= 0 ? 0 : (q + s) * 0.5; if (Math.abs(m1) > 3 * Math.min(Math.abs(q), Math.abs(s))) m1 = Math.sign(m1) * 3 * Math.min(Math.abs(q), Math.abs(s)); } out[j - 1] = h0 * a[j] + h1 * h * m0 + h2 * b[j] + h3 * h * m1; }
  }
  const newT = () => ({ p: new V3(), q: new QT(), pose: new Float32Array(PL) });

  // ------------------------------------------------------------------ props held by the left hand
  function props() {
    const mk = fn => { const f = new BW.Forge(true); fn(f); const o = {}; for (const k in f.G) if (f.G[k].i.length) o[k] = f.geo(k); return o; }, F = BW.Forge;
    const nade = kind => mk(f => {
      if (kind === 'frag') { f.lathe(0, 0, [[-33, 0], [-33, 9, 2], [-27, 20, 6], [-14, 28.5, 8], [4, 30, 10], [18, 25, 8], [27, 14, 3], [31, 13, 1], [31, 0]], 'grn', 40); for (let i = 0; i < 5; i++) { const z = -20 + i * 9, r = [25.2, 28.8, 30.2, 29.2, 25.2][i]; f.pipe(0, 0, z - 1.0, z + 1.0, r + 0.5, r - 3, 'poly', 40, 0.4); } for (let i = 0; i < 10; i++) f.at(0, 0, 0, 0, 0, i * 36, g => g.bx(0, 29.0, -1, 1.6, 2.4, 40, 0.5, 'poly')); }
      else { f.lathe(0, 0, [[-52, 0], [-52, 25, 3], [30, 25, 3], [30, 0]], kind === 'flash' ? 'alu2' : 'grnm', 40); for (const z of [-46, 24]) f.pipe(0, 0, z - 4, z + 4, 26.4, 22, 'poly2', 40, 0.8); if (kind === 'flash') for (let i = 0; i < 10; i++) for (let j = 0; j < 3; j++) f.at(0, 0, -32 + j * 21, 0, 0, i * 36 + j * 18, g => g.at(0, 24.6, 0, -90, 0, 0, h => { h.pipe(0, 0, 0, 0.9, 5.2, 3.8, 'steel', 14, 0.3); h.cyl(0, 0, 0, 0.5, 3.9, 'black', 12, 0); })); else { f.pipe(0, 0, 4, 14, 25.6, 22, 'amber', 40, 0.4); f.pipe(0, 0, -30, -27, 25.4, 22, 'white', 40, 0.3); } }
      const z0 = 30; f.lathe(0, 0, [[z0, 10.5], [z0 + 3, 11, 0.6], [z0 + 12, 11, 0.8], [z0 + 14, 8, 1], [z0 + 19, 7, 1], [z0 + 19, 0]], 'dsteel', 26); f.bx(0, 11, z0 + 10, 9, 7, 13, 1.2, 'dsteel'); f.ext('x', [[z0 + 17, 12], [z0 + 17, 16, 3], [z0 + 2, 19, 6], [z0 - 18, kind === 'frag' ? 34 : 30, 12], [z0 - 58, kind === 'frag' ? 34 : 29, 8], [z0 - 58, kind === 'frag' ? 32 : 27], [z0 - 18, kind === 'frag' ? 31.5 : 27.5, 12], [z0 + 2, 16.5, 6], [z0 + 14, 13, 3], [z0 + 14, 12]], -5.5, 5.5, 0.6, 'steel');
      f.use('pin').side(-9, 13, z0 + 10, 1.4, 18, 'bright', 1, 10); f.at(-13, 13, z0 + 10, 0, 90, 0, g => { const p = []; for (let i = 0; i <= 14; i++) { const a = i / 14 * PI * 2; p.push([Math.cos(a) * 11 + 11, Math.sin(a) * 11, 0, 1.1]); } g.cord(p, 'bright', 8, 1, 2); });
    });
    const knife = mk(f => { // drop-point fighting knife, blade towards -z
      f.ext('x', [[-62, -4], [-62, 13, 1], [-122, 14, 20], [-176, 9, 30], [-204, -3], [-186, -9, 20], [-140, -13, 30], [-84, -13, 6], [-72, -10, 4]], -1.9, 1.9, 1.7, 'dsteel', [[[-80, 5, 1.8], [-118, 6.5, 1.8], [-118, 3, 1.4], [-80, 1.6, 1.4]]]); f.ext('x', [[-62, -14, 3], [-62, 17, 3], [-56, 18, 2], [-56, -15, 2]], -6, 6, 1.4, 'steel'); f.organ([[0, -56, 9, 14, 0.8, 90], [0, -40, 10.5, 14, 0.8, 90], [0, -14, 11.6, 15.5, 0.8, 90], [0, 14, 10.4, 13.6, 0.8, 90], [0, 38, 11.4, 15.5, 0.8, 90], [0, 52, 10, 14, 0.75, 90]], 'stip', 22, 0.3); f.pipe(0, 0, 40, 46, 13, 6, 'poly2', 20, 1); f.cyl(0, 0, 52, 58, 8, 'steel', 18, 1); for (let i = 0; i < 6; i++) f.bx(0, 13.4, -68 - i * 5, 3.0, 1.6, 2.0, 0.4, 'dsteel'); });
    const tablet = mk(f => { f.ext('z', F.rr(0, 0, 176, 118, 9), -9, 7, 3, 'tan2', null); f.ext('z', F.rr(0, 0, 160, 102, 5), 6.5, 7.6, 0.4, 'poly2'); for (const x of [-1, 1]) for (const y of [-1, 1]) f.at(x * 80, y * 51, -1, 0, 0, x * y * 45, g => g.bx(0, 0, 0, 26, 13, 20, 3, 'rub')); for (let i = 0; i < 5; i++) f.bx(-81.5, -26 + i * 13, 7.6, 7, 7.5, 1.8, 0.6, 'rub'); f.cyl(81, 34, 6, 9, 4, 'steel', 20, 0.6); f.at(78, 74, -1, -90, 0, 0, g => g.lathe(0, 0, [[-20, 5], [-14, 5.5, 1], [6, 3.4, 1], [52, 2.4, 1], [54, 0]], 'rub', 14)); f.ext('x', [[-20, -12], [-9, -12], [-9, 12], [-20, 12]], -52, 52, 2, 'poly'); });
    const shell = mk(f => { f.lathe(0, 0, [[-56, 0], [-56, 7.2, 1.2], [-52, 10], [14, 10]], 'shell', 24); f.lathe(0, 0, [[-1, 10.15], [13, 10.2], [13.4, 11.1, 0.4], [15.4, 11.1, 0.4], [15.4, 3.4], [15, 3.2], [15, 0]], 'brass', 26); });
    return { frag: nade('frag'), flash: nade('flash'), smoke: nade('smoke'), knife, tablet, shell };
  }
  function screenTex() { // tactical map on the tablet (invented harbour chart)
    const c = BW.Tex.canvas(512, 330), g = c.getContext('2d'); g.fillStyle = '#031014'; g.fillRect(0, 0, 512, 330); g.strokeStyle = 'rgba(60,190,200,0.22)'; g.lineWidth = 1; for (let i = 0; i < 26; i++) { g.beginPath(); g.moveTo(i * 20, 0); g.lineTo(i * 20, 330); g.moveTo(0, i * 20); g.lineTo(512, i * 20); g.stroke(); }
    g.fillStyle = 'rgba(70,200,205,0.30)'; const L = BW.L; if (L && L.boxes) for (const b of L.boxes) { if (!b.hy || b.hy < 0.8) continue; g.fillRect(180 + (b.x - b.hx) * 2.6, 165 + (b.z - b.hz) * 2.6, b.hx * 5.2, b.hz * 5.2); } else for (let i = 0; i < 40; i++) g.fillRect(40 + (i * 97) % 300, 20 + (i * 53) % 280, 14 + i % 5 * 9, 10 + i % 4 * 8);
    g.strokeStyle = '#ffb545'; g.lineWidth = 2; for (const r of [26, 54, 92]) { g.beginPath(); g.arc(180, 165, r, 0, 7); g.stroke(); } g.beginPath(); g.moveTo(180, 40); g.lineTo(180, 290); g.moveTo(55, 165); g.lineTo(305, 165); g.stroke(); g.fillStyle = '#ff4b3a'; for (const p of [[150, 120], [222, 196], [205, 90]]) { g.beginPath(); g.arc(p[0], p[1], 5, 0, 7); g.fill(); }
    g.fillStyle = 'rgba(4,18,22,0.85)'; g.fillRect(366, 0, 146, 330); g.fillStyle = '#ffb545'; g.font = '700 20px Arial Narrow, Arial'; g.fillText('BREAKWATER', 378, 30); g.fillStyle = '#7fe3e0'; g.font = '15px Consolas, monospace'; ['GRID 47-B', 'WIND 4.1 SW', 'LINK  OK', 'TASKING...', '', 'UPLINK 98%'].forEach((s, i) => g.fillText(s, 378, 62 + i * 24)); g.fillStyle = '#ffb545'; g.fillRect(378, 236, 112, 34); g.fillStyle = '#140b00'; g.font = '700 19px Arial Narrow, Arial'; g.fillText('CONFIRM', 398, 260); const t = BW.Tex.canvasTex(c); return t;
  }

  // ------------------------------------------------------------------ view model
  class ViewModel {
    constructor(R) {
      this.R = R; this.root = new THREE.Group(); R.vmScene.add(this.root); this.gun = new THREE.Group(); this.root.add(this.gun); this.hidden = false;
      BW.gunMat = BW.dynMat({ vertexColors: true, roughness: 1, metalness: 1 }, { gun: true, key: 'vm' }); this.mat = vmMat({}); this.matH = vmMat({ skin: true }); this.matM = vmMat({ map: BW.markTex() });
      this.L = new Hand(true, this.matH); this.H = new Hand(false, this.matH); this.root.add(this.L.o, this.H.o); this.lh = this.L.o; this.rh = this.H.o;
      this.lens = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uF: { value: new V3() }, uR: { value: new V3() }, uUp: { value: new V3() }, uSky: { value: new THREE.Color(1, 1, 1) }, uHolo: { value: 0 }, uOn: { value: 1 } }, vertexShader: 'varying vec3 vP; varying vec2 vU; void main(){ vU = uv; vec4 p = modelViewMatrix * vec4(position, 1.0); vP = p.xyz; gl_Position = projectionMatrix * p; }', fragmentShader: LENS_FS })); this.lens.renderOrder = 5; this.lens.frustumCulled = false; this.gun.add(this.lens);
      BW._flashTex = BW.flashTex(); this._flash(); this.flashT = 0; this.heat = 0; this.burst = 0;
      const nb = new BW.GB(); nb.push(new THREE.SphereGeometry(0.031, 14, 10).scale(1, 1.12, 1), 'grn').cy(0, 0.038, 0, 0.012, 0.018, 'steel').box(0.012, 0.030, 0, 0.006, 0.050, 0.012, 'steel', 0, 0, -0.35).ring(-0.018, 0.045, 0, 0.012, 0.0016, 'bright'); for (let i = -2; i <= 2; i++) nb.ring(0, 0, 0, 0.0312, 0.0008, 'poly'); BW.nadeGeo = nb.all();
      this.pr = {}; const P = props(); for (const k in P) { const g = new THREE.Group(); g.visible = false; for (const n in P[k]) { const m = new THREE.Mesh(P[k][n], /^mk/.test(n) ? this.matM : this.mat); m.frustumCulled = false; m.name = n; g.add(m); } this.root.add(g); this.pr[k] = g; } this.nade = this.pr.frag;
      this.scr = new THREE.Mesh(new THREE.PlaneGeometry(0.150, 0.0965), new THREE.MeshBasicMaterial({ map: null, color: new THREE.Color(2.6, 2.6, 2.6), fog: false })); this.scr.position.z = 0.0079; this.pr.tablet.add(this.scr);
      this.models = {}; const sp = () => ({ x: 0, v: 0 }); this.s = { z: sp(), y: sp(), px: sp(), ry: sp(), rz: sp(), sx: sp(), sy: sp(), land: sp(), st: sp(), climb: sp(), eq: sp() };
      this.irr = new THREE.Color(1, 1, 1); this.sun = 1; this.equip = 1; this.sprint = 0; this.tac = 0; this.crouch = 0; this.slide = 0; this.t = 0; this.boltT = 1; this.slideLock = 0; this.air = 0; this.strafe = 0; this.mv = 0; this.trig = 0; this.id = null; this.tmp = [0, 0, 0]; this.muzzleW = new V3(); this.portW = new V3(); this.a6 = new Float32Array(6); this.b6 = new Float32Array(6); this.tl = newT(); this.ta = newT(); this.tb = newT(); this.trh = newT(); this.eL = new V3(); this.eR = new V3(); this.rp = 0; this.op = new Float32Array(PL); this.gp = new V3(); this.gq = new QT(); this.lp = new V3(); this.lq = new QT(); this.magM = new THREE.Matrix4(); this.inspectP = 0; this.away = 0;
    }
    _flash() {
      const p = [], u = [], q = [], ix = [], quad = (A, B, C, E, k) => { const b = p.length / 3; p.push(...A, ...B, ...C, ...E); u.push(0, 0, 1, 0, 1, 1, 0, 1); q.push(k, 0, k, 0, k, 0, k, 0); ix.push(b, b + 1, b + 2, b, b + 2, b + 3); };
      quad([-0.5, -0.5, 0], [0.5, -0.5, 0], [0.5, 0.5, 0], [-0.5, 0.5, 0], 0); quad([-0.4, -0.4, -0.05], [0.4, -0.4, -0.05], [0.4, 0.4, -0.05], [-0.4, 0.4, -0.05], 0); for (let i = 0; i < 3; i++) { const a = i * PI / 3, c = Math.cos(a) * 0.5, s = Math.sin(a) * 0.5; quad([-c, -s, 0], [-c, -s, -1], [c, s, -1], [c, s, 0], 1); } quad([-1.1, -1.1, 0.02], [1.1, -1.1, 0.02], [1.1, 1.1, 0.02], [-1.1, 1.1, 0.02], 2);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(u), 2)); g.setAttribute('aQ', new THREE.BufferAttribute(new Float32Array(q), 2)); g.setIndex(ix);
      const add = { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
      this.flash = new THREE.Mesh(g, new THREE.ShaderMaterial(Object.assign({ uniforms: { uNoise: BW.GU.uNoise, uSeed: { value: 0 }, uLife: { value: 1 }, uPet: { value: 5 }, uPow: { value: 9 }, uAds: { value: 0 } }, vertexShader: FL_VS, fragmentShader: FL_FS }, add))); this.flash.frustumCulled = false; this.flash.renderOrder = 8; this.flash.visible = false; this.gun.add(this.flash);
      const sg = new THREE.PlaneGeometry(1, 1, 1, 14); this.smoke = new THREE.Mesh(sg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uNoise: BW.GU.uNoise, uTime: BW.GU.uTime, uK: { value: 0 }, uUp: { value: new V3(0, 1, 0) }, uDr: { value: new V3() }, uCol: { value: new THREE.Color(1, 1, 1) } }, vertexShader: SM_VS, fragmentShader: SM_FS })); this.smoke.frustumCulled = false; this.smoke.renderOrder = 7; this.smoke.visible = false; this.gun.add(this.smoke);
    }
    model(id) {
      if (this.models[id]) return this.models[id]; const g = BW.gunModel(id), o = new THREE.Group(), parts = {}, hi = g.hi, C = CFG[id] || CFG.corvus;
      for (const k in hi) { const mk = /^mk/.test(k), m = new THREE.Mesh(hi[k], mk ? this.matM : this.mat); m.frustumCulled = false; if (mk) m.renderOrder = 3; if (/^mk_/.test(k) && parts[k.slice(3)]) parts[k.slice(3)].add(m); else { parts[k] = m; o.add(m); } }
      o.visible = false; this.gun.add(o);
      if (!C.ready) { // resolve hand targets
        C.ready = true; const T = C.TT = {}; const gr = n => GRASP[id + '.' + n]; T.grip = mkFrame(false, C.rh, gr('rh')); T.hold = mkFrame(true, C.lh, gr('lh')); for (const k in C.T) { const d = C.T[k]; if (d.rel) { const b = T[d.rel], r = d.r || [0, 0, 0], q = new QT().setFromEuler(new THREE.Euler(r[0] * D2R, r[1] * D2R, r[2] * D2R)), pv = new V3(...(d.pv || (C.T[d.rel].c || [0, 0, 0]))).multiplyScalar(0.001); T[k] = { p: b.p.clone().sub(pv).applyQuaternion(q).add(pv).add(new V3(...d.o).multiplyScalar(0.001)), q: q.multiply(b.q), pose: d.p ? Float32Array.from(POSE[d.p]) : b.pose, sp: b.sp }; } else T[k] = mkFrame(!d.right, d, gr(k)); }
        const R = (p, q, pose) => ({ p: new V3(...p), q: new QT().setFromEuler(new THREE.Euler(...q)), pose: Float32Array.from(POSE[pose]), sp: 1 }); T.pouch = R([-0.17, -0.47, -0.22], [0.9, -0.2, 0.3], 'relax'); T.swing = R([-0.17, -0.27, -0.30], [0.2, -0.3, 1.1], 'fist'); if (C.shell) { HOLD.shell.q.copy(T.load0.q).invert(); HOLD.shell.p.set(...C.shell.at).multiplyScalar(0.001).sub(T.load0.p).applyQuaternion(HOLD.shell.q); } T.magInv = T.mag ? new THREE.Matrix4().compose(T.mag.p, T.mag.q, ONE).invert() : null;
      }
      const T = C.TT, tw = SUN.dir, vol = makeVolume(b => { for (const k in hi) if (!/^(mk|glass)/.test(k)) splat(b, k === 'mag' ? 1 : 0, hi[k].attributes.position.array, hi[k].index.array); for (const [h, ch, left] of [[T.hold, 2, true], [T.grip, 3, false]]) { const m = new THREE.Matrix4().compose(h.p, h.q, new V3(left ? -0.001 : 0.001, 0.001, 0.001)), F = fk(h.pose, []), C5 = chainPts(F); C5.forEach((c, i) => { const D = i < 4 ? FI[i] : TH, w = c.map(p => p.clone().applyMatrix4(m)); for (let j = 0; j < 3; j++) splatCapsule(b, ch, w[j], w[j + 1], D.r[j] * 0.00095, D.r[j + 1] * 0.00095); if (i < 4) splatCapsule(b, ch, new V3(-15 + i * 9.5, 0, -14).applyMatrix4(m), w[0], 0.0145, 0.012); }); } });
      return this.models[id] = { o, parts, meta: g.meta, vol, C };
    }
    preload() { for (const id in BW.WEAPONS) { const m = this.model(id); m.o.visible = true; } for (const k in this.pr) this.pr[k].visible = true; this.flash.visible = this.smoke.visible = this.lens.visible = true; if (!this.scr.material.map) { this.scr.material.map = screenTex(); this.scr.material.needsUpdate = true; } }
    hideAll() { for (const id in this.models) this.models[id].o.visible = false; for (const k in this.pr) this.pr[k].visible = false; }
    set(id) {
      this.hideAll(); this.id = id; this.def = BW.WEAPONS[id]; const m = this.m = this.model(id); m.o.visible = true; this.equip = 0; this.slideLock = 0; this.boltT = 1; this.C = m.C; this.rp = 0; this.heat = 0; G.uVol.value = m.vol;
      const l = m.meta.lens; this.lens.visible = !!l; if (l) { (m.parts.cover || this.gun).add(this.lens); this.lens.position.set(0, l.y, l.z); this.lens.scale.set(l.w, l.h, 1); this.lens.material.uniforms.uHolo.value = l.kind === 'holo' ? 1 : 0; }
      const z = m.meta.muzzle; this.flash.position.set(z[0], z[1], z[2]); this.smoke.position.set(z[0], z[1] + 0.004, z[2] + 0.008); G.uMuz.value.set(z[0], z[1], z[2]);
    }
    fire(ads) {
      const w = this.def, s = this.s, r = this.C.rec, a = 1 - ads * 0.55, h = 1 - ads * 0.75, j = U.rand(0.85, 1.15); s.z.v += r[0] * j * (1 - ads * 0.25); s.y.v += r[1] * h; s.px.v += r[2] * j * h * 0.8; s.ry.v += U.rand(-1, 1) * r[3] * a; s.rz.v += (Math.random() < 0.62 ? 1 : -1) * U.rand(0.5, 1) * r[4] * a; s.climb.v += r[2] * 0.10 * h;
      this.boltT = 0; this.trig = 1; this.heat = Math.min(1.25, this.heat + (w.snd === 'lmg' ? 0.030 : w.snd === 'sniper' ? 0.35 : w.snd === 'shotgun' ? 0.28 : w.pistol ? 0.10 : 0.045));
      const F = FLASH[this.C.flash], u = this.flash.material.uniforms, k = U.rand(0.82, 1.22); this.flashT = this.flashL = F.t; u.uSeed.value = Math.random(); u.uPet.value = F.pet[Math.random() * F.pet.length | 0]; u.uPow.value = F.pow; this.flash.scale.set(F.s * k, F.s * k, F.l * U.rand(0.7, 1.3)); this.flash.rotation.z = Math.random() * 6.3; if (F.side) this.flash.rotation.z = U.rand(-0.25, 0.25);
      const q = u.uAds.value = U.smooth(0.35, 0.9, ads || 0); if (q > 0) { const s = this.flash.scale, m = U.lerp(1, F.ads || 0.42, q); s.x *= m; s.y *= m * U.lerp(1, 0.52, q); s.z *= U.lerp(1, 0.45, q); this.flash.rotation.z = U.rand(-0.22, 0.22); u.uPow.value *= U.lerp(1, 0.6, q); this.flashT = this.flashL = U.lerp(F.t, 0.030, q); } // aiming: a flat, short lick below the reticle
    }
    addMouse(dx, dy) { this.s.sx.v -= dx * 1.05; this.s.sy.v -= dy * 1.0; }
    land(v) { this.s.land.v -= Math.min(1, v / 9) * 1.25; this.s.rz.v += U.rand(-1, 1) * 0.5; }

    // resolve a named hand target into root space
    _t(name, out) { const t = this.C.TT[name]; out.p.copy(t.p); out.q.copy(t.q); if (t.sp !== 1) { if (t.sp === 2) out.p.z += this.pumpZ; else if (t.sp === 3) { out.p.z += this.boltZ; } out.p.applyQuaternion(this.gq).add(this.gp); out.q.premultiply(this.gq); } for (let i = 0; i < PL; i++) out.pose[i] = t.pose[i]; return out; }
    // follow a list of [time, target] keys
    _hand(K, p, out) {
      const n = K.length; if (p <= K[0][0]) return this._t(K[0][1], out); if (p >= K[n - 1][0]) return this._t(K[n - 1][1], out); let i = 1; while (p > K[i][0]) i++; const a = K[i - 1], b = K[i]; if (a[1] === b[1]) return this._t(a[1], out);
      const u = (p - a[0]) / (b[0] - a[0]), k = b[2] === 1 ? u * u * (2 - u) : U.ease(u), A = this._t(a[1], this.ta), B = this._t(b[1], this.tb), d = A.p.distanceTo(B.p), m = Math.sin(PI * u) * U.sat((d - 0.05) * 7); out.p.lerpVectors(A.p, B.p, k); out.p.y -= m * d * 0.05; out.q.slerpQuaternions(A.q, B.q, k); lerpArr(A.pose, B.pose, U.smooth(0.15, 0.95, u), out.pose); if (m > 0 && !(this.attached)) for (let e = 0; e < PL; e++) out.pose[e] += (POSE.open[e] - out.pose[e]) * m * 0.55; return out;
    }

    // st: {ads, sprint, tac, slide, crouch, air, speed, phase, strafe, vy, reload:{p, empty, kind, shellP, blend}, melee, throwP, throwKind, cooking, cookT, inspect, tablet, scope, lower}
    update(dt, st, cam) {
      if (!this.m) return; const s = this.s, w = this.def, M = this.m.meta, P = this.m.parts, C = this.C, T = C.TT; this.t += dt; const t = this.t;
      const sub = Math.max(1, Math.min(8, Math.ceil(dt / 0.007))), h = Math.min(dt, 0.06) / sub; for (let i = 0; i < sub; i++) { spring(s.z, 330, 23, h); spring(s.y, 300, 22, h); spring(s.px, 270, 20, h); spring(s.ry, 240, 19, h); spring(s.rz, 230, 14, h); spring(s.climb, 26, 9, h); spring(s.sx, 120, 13.5, h); spring(s.sy, 120, 14, h); spring(s.land, 120, 12, h); spring(s.eq, 150, 13, h); }
      const D = U.damp; if (this.equip < 1) { const e0 = this.equip; this.equip = Math.min(1, this.equip + dt / (w.pistol ? 0.34 : w.mag > 60 ? 0.62 : 0.48)); if (e0 < 0.62 && this.equip >= 0.62) { s.px.v += 0.7; s.rz.v -= 0.9; s.y.v -= 0.12; } }
      const ads = U.ease(U.sat(st.ads || 0)), hip = 1 - ads; this.sprint = D(this.sprint, st.sprint ? 1 : 0, st.sprint ? 9 : 13, dt); this.tac = D(this.tac, st.sprint && st.tac ? 1 : 0, 9, dt); this.slide = D(this.slide, st.slide ? 1 : 0, 10, dt); this.crouch = D(this.crouch, st.crouch ? 1 : 0, 9, dt); this.air = D(this.air, st.air ? 1 : 0, 9, dt); this.strafe = D(this.strafe, st.strafe || 0, 8, dt); this.mv = D(this.mv, Math.min(1.25, (st.speed || 0) / 5) * (st.air || st.slide ? 0.1 : 1), 10, dt); this.trig = D(this.trig, 0, 22, dt);
      const r = st.reload, busy = r ? U.smooth(0, 0.08, r.p === undefined ? 1 : r.p) * U.smooth(1, 0.9, r.p === undefined ? 0 : r.p) : 0, sp = this.sprint * hip * (1 - busy), tac = this.tac * sp, sl = this.slide * hip, H = C.hip;
      // hip <-> aim travels on a slight arc so the sight rises into view
      const arc = Math.sin(PI * ads); let x = H[0] * 0.001 * hip, y = U.lerp(H[1] * 0.001, -M.eye, ads) - arc * 0.010, z = U.lerp(H[2] * 0.001, C.az, ads), rx = H[3] * D2R * hip - arc * 0.03, ry = H[4] * D2R * hip, rz = H[5] * D2R * hip - arc * 0.10;
      // breathing: two detuned waves plus a slow drift
      const br = U.lerp(1, 0.16, ads); y += (Math.sin(t * 1.55) * 0.0015 + Math.sin(t * 0.73) * 0.0007) * br; rx += Math.sin(t * 1.55 + 0.7) * 0.0036 * br; ry += (Math.sin(t * 0.82) * 0.0030 + Math.sin(t * 0.41 + 1) * 0.0025) * br; rz += Math.sin(t * 0.61 + 2) * 0.004 * br;
      // gait: figure-eight translation, roll with the stride, pitch on the footfall
      const ph = st.phase || 0, mv = this.mv, sn = Math.sin(ph), cs = Math.cos(ph), s2 = Math.cos(ph * 2 + 0.35), bA = U.lerp(0.0066, 0.00085, ads) * mv * (1 + sp * 1.5 + tac * 0.5); x += sn * bA * 1.35; y += s2 * bA * 0.85 - bA * 0.35; z += Math.cos(ph * 2 - 0.6) * bA * 0.45; const rA = mv * U.lerp(1, 0.07, ads); rz += (sn * 0.016 + sp * sn * 0.045) * rA; ry += (cs * 0.009 + sp * cs * 0.055) * rA; rx += (s2 * 0.007 + sp * Math.cos(ph * 2 + 0.9) * 0.026) * rA;
      // strafe lean, sprint, tactical sprint, slide, jump
      const sf = this.strafe * hip; x -= sf * 0.007; rz -= sf * 0.050; ry -= sf * 0.010; rz += this.strafe * ads * -0.012;
      const S = w.pistol ? SPR.pistol : SPR.rifle, k0 = sp * (1 - tac), k1 = tac; x += S[0][0] * k0 + S[1][0] * k1; y += S[0][1] * k0 + S[1][1] * k1; z += S[0][2] * k0 + S[1][2] * k1; rx += S[0][3] * k0 + S[1][3] * k1; ry += S[0][4] * k0 + S[1][4] * k1; rz += S[0][5] * k0 + S[1][5] * k1;
      rz += 0.36 * sl; x -= 0.016 * sl; y += 0.012 * sl; ry += 0.06 * sl; rz += this.crouch * 0.075 * hip * (1 - sl); x -= this.crouch * 0.005 * hip; const vy = U.clamp((st.vy || 0) * 0.12, -1, 1); y += this.air * (0.010 - vy * 0.010) * hip; rx += this.air * (0.035 - vy * 0.05) * U.lerp(1, 0.15, ads); rz += this.air * 0.03 * hip;
      // mouse inertia with overshoot
      const sw = U.lerp(1, 0.22, ads), mx = U.clamp(s.sx.x, -0.14, 0.14), my = U.clamp(s.sy.x, -0.11, 0.11); ry += mx * sw; rx += my * sw; rz += mx * 0.75 * hip; x += mx * 0.085 * sw; y += my * 0.05 * sw;
      // recoil and landing springs, equip
      const rk = U.lerp(1, 0.62, ads), ld = s.land.x; y += ld * 0.36 * U.lerp(1, 0.3, ads) + s.y.x * rk; rx += ld * 0.60 * U.lerp(1, 0.15, ads) + s.px.x + s.climb.x; ry += s.ry.x; rz += s.rz.x * rk; z += s.z.x;
      const eq = 1 - U.easeOut(this.equip), lo = Math.max(eq, st.lower || 0); y -= lo * 0.26; rx -= eq * 0.95 + (st.lower || 0) * 0.75; rz += eq * 0.55; ry += eq * 0.35; x += eq * 0.03;

      // ---- cycling of bolt, slide or pump
      this.boltT = Math.min(1, this.boltT + dt * (w.mode === 'pump' || w.mode === 'bolt' ? w.rpm / 60 * 1.02 : w.pistol ? 8 : 11)); const bt = this.boltT; let boltZ = 0, boltR = 0, pump = 0, rk1 = null, rkP = 0;
      if (w.mode === 'bolt') { const cy = r && r.empty && C.empty.cyc ? U.sat((r.p - C.empty.cyc[0]) / (C.empty.cyc[1] - C.empty.cyc[0])) : 1, q = bt < 1 ? U.sat((bt - 0.16) / 0.80) : cy; boltR = track([[0.24, 0], [0.34, 1], [0.70, 1], [0.80, 0]], q); boltZ = track([[0.34, 0], [0.48, 1], [0.54, 1], [0.69, 0]], q); if (q > 0 && q < 1) { rk1 = C.cycle; rkP = q; rz += track([[0, 0], [0.3, 1], [0.75, 1], [1, 0]], q) * 0.13 * hip; rx += (track([[0, 0], [0.3, 0.6], [0.5, 1], [0.7, 0.4], [1, 0]], q)) * 0.05 * hip; } }
      else if (w.mode === 'pump') { pump = track([[0.26, 0], [0.42, 1], [0.50, 1], [0.68, 0]], bt); rx += pump * 0.075 * U.lerp(1, 0.4, ads) - track([[0.62, 0], [0.70, 1], [0.86, 0]], bt) * 0.02; rz -= pump * 0.09 * hip; z += track([[0.26, 0], [0.42, 1], [0.60, -0.6], [0.8, 0]], bt) * 0.012; boltZ = pump; }
      else boltZ = this.slideLock ? 1 : bt < 0.55 ? Math.sin(Math.min(1, bt / 0.55) * PI) : 0;
      if (P.flap && w.mode === 'auto') P.flap.visible = true;

      // ---- reload choreography
      let K = null, kp = 0, at = null, drop = -1, dur = 1, spec = null; this.attached = false; const a6 = this.a6, add6 = k => { x += a6[0] * 0.001 * k; y += a6[1] * 0.001 * k; z += a6[2] * 0.001 * k; rx += a6[3] * D2R * k; ry += a6[4] * D2R * k; rz += a6[5] * D2R * k; };
      if (r && r.kind === 'shell' && C.shell) { spec = C.shell; kp = U.sat(r.shellP); K = spec.lh; const e = U.ease(U.sat(r.blend === undefined ? 1 : r.blend)); curve(spec.gun, kp, a6); add6(e); this.shE = e; this._hits(spec, kp, 1); }
      else if (r && r.kind !== 'shell') { spec = r.empty ? C.empty : C.tac; kp = U.sat(r.p); dur = r.empty ? w.empty || w.reload : w.reload; curve(spec.gun, kp, a6); add6(U.lerp(1, 0.55, ads)); K = spec.lh; at = spec.at; if (spec.drop !== undefined) drop = (kp - spec.drop) * dur; if (spec.open !== undefined) { if (kp < spec.open) boltZ = 1; else { boltZ = Math.max(0, 1 - (kp - spec.open) * dur / 0.045); this.slideLock = 0; } } if (spec.bolt) boltZ = track(spec.bolt, kp); this._hits(spec, kp, 1); }
      else this.rp = 0;
      // ---- inspect
      const ins = st.inspect > 0 && st.inspect < 1 && !r && C.inspect ? st.inspect : 0; if (ins) { curve(C.inspect.gun, ins, a6); add6(hip); K = C.inspect.lh; kp = ins; if (C.inspect.bolt) boltZ = Math.max(boltZ, track(C.inspect.bolt, ins)); }
      // ---- melee: knife in the left hand, gun pulled aside
      const mel = st.melee > 0 ? 1 - st.melee : -1; if (mel >= 0) { curve(MELEE.gun, mel, a6); add6(1); }
      const tp = st.throwP; const thr = tp >= 0 ? (st.cooking ? Math.min(1, (st.cookT || 0) * 4.5) * 0.40 : 0.40 + tp * 0.60) : -1; if (thr >= 0) { curve(THROW.gun, thr, a6); add6(1); }
      const tb = U.ease(U.sat(st.tablet || 0)); if (tb > 0) { x += 0.055 * tb; y -= 0.075 * tb; rx -= 0.28 * tb; ry -= 0.32 * tb; rz -= 0.25 * tb; }

      // ---- final gun frame, root space
      const gp = this.gp.set(x, y, z), gq = this.gq.setFromEuler(E1.set(rx, ry, rz, 'XYZ')); this.gun.position.copy(gp); this.gun.quaternion.copy(gq); this.root.quaternion.copy(cam.quaternion); this.R.vmCam.quaternion.copy(cam.quaternion); this.pumpZ = pump * 0.085; this.boltZ = boltZ * (C.throw || 0.045);

      // ---- moving parts
      const tz = C.throw || 0.045; if (P.bolt) { if (w.mode === 'bolt') { P.bolt.position.set(0, 0, 0); this._rotZ(P.bolt, boltR * 1.05, C.boltAxis[0], C.boltAxis[1]); P.bolt.position.z = boltZ * tz; } else P.bolt.position.z = boltZ * tz; } if (P.slide) P.slide.position.z = boltZ * tz; if (P.pump) P.pump.position.z = this.pumpZ; if (P.ch) P.ch.position.z = spec && spec.ch ? track(spec.ch, kp) * tz : C.chBolt ? boltZ * tz : 0; if (P.cover) { const c = spec && spec.cover ? track(spec.cover, kp) : 0; P.cover.rotation.x = -c; const cy = C.coverAxis[0], cz = C.coverAxis[1], a = -c; P.cover.position.set(0, cy - (cy * Math.cos(a) - cz * Math.sin(a)), cz - (cy * Math.sin(a) + cz * Math.cos(a))); } if (P.trig) P.trig.rotation.x = 0;

      // ---- left hand
      const L = this.tl; let use = K; if (at && kp >= at[0] && kp <= at[1]) this.attached = true; if (use) this._hand(use, kp, L); else this._t('hold', L); if (spec && spec === C.shell && this.shE < 1) { const A = this._t('hold', this.ta), e = this.shE; L.p.lerpVectors(A.p, L.p, e); Q1.copy(L.q); L.q.slerpQuaternions(A.q, Q1, e); lerpArr(A.pose, L.pose, e, L.pose); }
      if (tac > 0.01 && T.swing) { const e = U.smooth(0.15, 0.85, tac), B = this._t('swing', this.tb); B.p.x += sn * 0.02; B.p.y += Math.abs(sn) * 0.03; B.p.z += cs * 0.085; L.p.lerp(B.p, e); L.q.slerp(B.q, e); lerpArr(L.pose, B.pose, e, L.pose); }
      let prop = null; if (mel >= 0) { prop = 'knife'; this._free(MELEE, mel, L); } else if (thr >= 0) { prop = thr < THROW.release ? (st.throwKind || 'frag') : null; this._free(THROW, thr, L); } else if (tb > 0) { prop = 'tablet'; this._free(TABLET, tb, L); }
      const E = eq * 0.5; if (E > 0.001 && !K && !prop) { L.p.y -= E * 0.25; L.p.x -= E * 0.10; }
      this.lh.position.copy(L.p); this.lh.quaternion.copy(L.q); this.L.setPose(L.pose);
      this.eL.set(U.lerp(-0.17, -0.13, ads), -0.40, U.lerp(-0.24, -0.22, ads)); if (prop) this.eL.set(-0.30, -0.36, -0.02); this.L.aim(this.eL);
      // ---- right hand
      const Rr = this._t('grip', this.trh); if (rk1) this._hand(rk1, rkP, Rr); else if (spec && spec.rh) this._hand(spec.rh, kp, Rr); if (this.trig > 0.02 && !spec) { Rr.pose[1] += this.trig * 5; Rr.pose[2] += this.trig * 12; } else if (sp > 0.3 || spec || ins || prop) { const e = Math.max(spec ? U.smooth(0, 0.08, kp) * U.smooth(1, 0.92, kp) : 0, sp, ins ? 1 : 0, prop ? 1 : 0) * (spec && spec.rh || rk1 ? 0 : 1); Rr.pose[1] += (12 - Rr.pose[1]) * e; Rr.pose[2] += (14 - Rr.pose[2]) * e; Rr.pose[3] += (8 - Rr.pose[3]) * e; }
      this.rh.position.copy(Rr.p); this.rh.quaternion.copy(Rr.q); this.H.setPose(Rr.pose); this.eR.set(U.lerp(0.24, 0.20, ads), -0.36, 0.02); this.H.aim(this.eR);

      // ---- magazine: seated, falling free or carried by the hand
      let magW = 1; if (P.mag) { const m = P.mag; m.matrixAutoUpdate = false; if (this.attached && T.magInv) { M1.compose(L.p, L.q, ONE).multiply(T.magInv); M2.compose(gp, gq, ONE).invert(); m.matrix.multiplyMatrices(M2, M1); m.visible = true; magW = 0; } else if (drop >= 0 && at && kp < at[0]) { const q = Math.min(drop, 0.8); Q1.setFromAxisAngle(P1.set(1, 0.15, 0.3).normalize(), -q * 2.6); M2.compose(gp, gq, ONE); M1.compose(P1.set(-0.10 * q, -0.55 * q - 5.2 * q * q, -0.05 * q), Q1, ONE); Q2.copy(gq).invert(); P2.copy(P1).applyQuaternion(Q2); const pv = C.TT.mag.p; M1.compose(P2, Q1, ONE); m.matrix.copy(M1); m.visible = q < 0.45; magW = 0; } else { m.matrix.identity(); m.visible = !(spec && spec.gone && kp > spec.gone[0] && kp < spec.gone[1]); } m.matrixWorldNeedsUpdate = true; }
      if (P.belt) { P.belt.visible = !(spec && spec.belt && kp > spec.belt[0] && kp < spec.belt[1]); }

      // ---- props
      for (const k in this.pr) this.pr[k].visible = false; if (!prop && spec && spec === C.shell) { prop = kp < spec.gone && this.shE > 0.2 ? 'shell' : null; } if (prop && this.pr[prop]) { const o = this.pr[prop], f = HOLD[prop]; o.visible = true; o.position.copy(f.p).applyQuaternion(L.q).add(L.p); o.quaternion.copy(L.q).multiply(f.q); if (THROW.pin && o.children[1] && thr >= 0) o.children[1].visible = thr < 0.17; if (prop === 'tablet' && !this.scr.material.map) { this.scr.material.map = screenTex(); this.scr.material.needsUpdate = true; } }

      // ---- lens and scope handling, camera
      const sc = Math.max(st.scope || 0, w.sight === 'scope' && (st.ads || 0) > 0.88 ? 1 : 0); this.hidden = sc > 0.5 && w.sight === 'scope'; this.root.visible = !this.hidden;
      const vf = U.lerp(H[6] + U.clamp((cam.fov - 60) * 0.12, -3, 5), C.av, ads); if (Math.abs(this.R.vmCam.fov - vf) > 0.01) { this.R.vmCam.fov = vf; this.R.vmCam.updateProjectionMatrix(); } G.uNear.value.set(C.near || 0.13, ads * ads);
      // ---- flash, smoke, heat
      const fl = this.R.vmFlash; this.heat = Math.max(0, this.heat - dt * (this.heat > 0.6 ? 0.10 : 0.16)); if (this.flashT > 0) { const F = FLASH[C.flash]; this.flash.visible = true; const u = this.flash.material.uniforms; u.uLife.value = 0.35 + 0.65 * this.flashT / this.flashL; this.flashT -= dt; P1.set(M.muzzle[0], M.muzzle[1] + 0.03, M.muzzle[2] + 0.05).applyQuaternion(gq).add(gp).applyQuaternion(cam.quaternion); fl.position.copy(P1); fl.intensity = F.light * U.lerp(1, 0.22, ads); } else { this.flash.visible = false; fl.intensity = 0; }
      const smk = U.smooth(0.22, 0.75, this.heat); this.smoke.visible = smk > 0.01 && !this.hidden; if (this.smoke.visible) { const u = this.smoke.material.uniforms; u.uK.value = smk * (this.flashT > 0 ? 0.4 : 1) * hip + smk * ads * 0.15; u.uCol.value.copy(this.irr).multiplyScalar(0.62).addScalar(this.sun * 0.9); u.uDr.value.set(-mx * 0.8, 0, -mv * 0.03).applyQuaternion(cam.quaternion); } G.uHeat.value = U.smooth(0.62, 1.2, this.heat);

      // ---- lighting: baked probe plus one sun visibility ray
      const cp = cam.position; BW.probeAt(cp.x, cp.y - 0.1, cp.z, this.tmp); const kk = 1 - Math.exp(-dt * 8), ir = this.irr; ir.r += (this.tmp[0] - ir.r) * kk; ir.g += (this.tmp[1] - ir.g) * kk; ir.b += (this.tmp[2] - ir.b) * kk; G.uIrr.value.copy(ir).addScalar(0.12); BW.gunMat.userData.uIrr.value.copy(G.uIrr.value);
      const Z = SUN.dir; this.sunN = (this.sunN || 0) + 1; if (this.sunN % 3 === 1) this.vis = BW.world.clear(cp.x, cp.y - 0.05, cp.z, cp.x + Z[0] * 60, cp.y - 0.05 + Z[1] * 60, cp.z + Z[2] * 60, BW.F.LIGHT) ? 1 : 0; this.sun = D(this.sun, this.vis, 12, dt); this.R.vmSun.intensity = SUN.power * this.sun; this.R.vmSun.position.set(Z[0], Z[1], Z[2]).multiplyScalar(10);
      M1.compose(gp, gq, ONE); M2.makeRotationFromQuaternion(cam.quaternion).multiply(M1); G.uW2G.value.copy(M2).invert(); G.uSunG.value.set(Z[0], Z[1], Z[2]).transformDirection(G.uW2G.value);
      Q1.copy(gq).invert(); const near = (a, tt) => { P1.copy(a).sub(gp).applyQuaternion(Q1); return Math.exp(-P1.distanceTo(tt.p) * 45); }; P2.copy(T.hold.p); G.uVolW.value.set(1, magW, P.pump ? near(L.p, T.hold) : near(L.p, T.hold), near(Rr.p, T.grip));
      if (this.lens.visible) { const lu = this.lens.material.uniforms; Q2.copy(gq); if (this.lens.parent !== this.gun && P.cover) Q2.multiply(P.cover.quaternion); lu.uF.value.set(0, 0, -1).applyQuaternion(Q2).lerp(FWD, ads * ads).normalize(); lu.uR.value.set(1, 0, 0).applyQuaternion(Q2); lu.uUp.value.set(0, 1, 0).applyQuaternion(Q2); lu.uSky.value.copy(ir).addScalar(0.15); }
      this._toWorld(M.muzzle, cam, this.muzzleW); this._toWorld(M.port, cam, this.portW, ads);
    }
    // impulses fired when the reload passes a key time
    _hits(spec, p, k) { const a = this.rp; if (p < a) { this.rp = p; return; } for (const e of spec.hit || []) if (e[0] > a && e[0] <= p) { const s = this.s; s.z.v += e[1] * k; s.y.v += e[2] * k * 0.8; s.px.v += e[3] * k * 0.6; s.rz.v += e[4] * k; } this.rp = p; }
    // free root-space hand path: keys [t, x, y, z, rx, ry, rz] plus finger poses
    _free(S, p, out) { const b = this.b6; curve(S.lh, p, b); out.p.set(b[0], b[1], b[2]).multiplyScalar(0.001); out.q.setFromEuler(E1.set(b[3] * D2R, b[4] * D2R, b[5] * D2R, 'YXZ')); let i = 1; const K = S.pose; while (i < K.length - 1 && p > K[i][0]) i++; const a = K[i - 1], c = K[i], u = U.smooth(a[0], c[0], p); lerpArr(a[1], c[1], u, out.pose); }
    _rotZ(o, a, cx, cy) { o.rotation.z = a; o.position.x = cx - (cx * Math.cos(a) - cy * Math.sin(a)); o.position.y = cy - (cx * Math.sin(a) + cy * Math.cos(a)); }
    // The viewmodel uses its own field of view, so rescale lateral offsets to land on the same screen position in the world.
    _toWorld(p, cam, out, ads) { out.set(p[0], p[1], p[2]).applyQuaternion(this.gq).add(this.gp); if (ads) { out.y -= 0.045 * ads; out.multiplyScalar(1 + 0.35 * ads); } // casings leave lower and further out while aiming
      const k = Math.tan(cam.fov * PI / 360) / Math.tan(this.R.vmCam.fov * PI / 360); out.x *= k; out.y *= k; out.applyQuaternion(cam.quaternion).add(cam.position); }
  }
  const track = U.track;
  const SPR = { // sprint and tactical sprint offsets: x y z (m), rx ry rz (rad)
    rifle: [[-0.052, -0.030, 0.045, -0.24, 0.80, 0.30], [-0.020, -0.045, 0.075, 0.86, 0.30, -0.16]], pistol: [[-0.02, -0.055, 0.04, -0.50, 0.42, 0.15], [0.0, -0.030, 0.07, 0.95, 0.12, -0.10]] };
  const FLASH = [ // size, length, petals, power, lifetime, light on the gun
    { s: 0.155, l: 0.21, pet: [4, 4, 5], pow: 9, t: 0.042, light: 0.55 }, { s: 0.19, l: 0.25, pet: [3, 5, 5], pow: 10, t: 0.045, light: 0.65 }, { s: 0.035, l: 0.045, pet: [3, 5], pow: 2.2, t: 0.026, light: 0.05 }, { s: 0.30, l: 0.46, pet: [6, 7, 9], pow: 11, t: 0.055, light: 0.9 }, { s: 0.20, l: 0.24, pet: [5, 6, 3], pow: 10, t: 0.042, light: 0.65 }, { s: 0.34, l: 0.30, pet: [2, 2, 4], pow: 12, t: 0.055, light: 0.95, side: true }, { s: 0.13, l: 0.15, pet: [5, 3, 4], pow: 8, t: 0.036, light: 0.45 }];
  const HOLD = { frag: { p: new V3(0.004, -0.046, -0.088), q: new QT().setFromEuler(new THREE.Euler(0, 1.45, 0)) }, flash: { p: new V3(0.004, -0.042, -0.086), q: new QT().setFromEuler(new THREE.Euler(0, 1.45, 0)) }, smoke: { p: new V3(0.004, -0.042, -0.086), q: new QT().setFromEuler(new THREE.Euler(0, 1.45, 0)) }, knife: { p: new V3(0.0, -0.030, -0.084), q: new QT().setFromEuler(new THREE.Euler(0, -1.45, 0)) }, tablet: { p: new V3(0.090, -0.028, -0.115), q: new QT().setFromEuler(new THREE.Euler(-1.45, 0, 0)) }, shell: { p: new V3(0.024, -0.040, -0.130), q: new QT().setFromEuler(new THREE.Euler(0, 0.5, 0)) } };
  const GN = [0, 42, 52, 34, 0, 44, 52, 34, 2, 46, 52, 34, 3, 48, 50, 34, 10, 4, 0, 20, 26], GK = [0, 66, 78, 44, 0, 68, 80, 46, 0, 70, 80, 46, 0, 72, 78, 44, 20, 0, 0, 26, 34];
  const THROW = { release: 0.66, pin: true, gun: [[0, 0, 0, 0, 0, 0, 0], [0.12, 18, -26, 14, -9, -7, -9], [0.40, 26, -34, 20, -13, -8, -12], [0.62, 30, -44, 24, -15, -13, -14], [0.85, 14, -20, 10, -6, -5, -6], [1, 0, 0, 0, 0, 0, 0]], lh: [[0, -210, -330, -250, 0, 40, 60], [0.12, -60, -112, -330, 25, 20, 70], [0.17, -92, -104, -325, 28, 34, 82], [0.40, -165, -52, -262, 58, 24, 66], [0.55, -140, -10, -270, 72, 10, 52], [0.66, -56, 6, -470, -18, -14, 24], [0.76, -10, -80, -500, -60, -22, 0], [1, -80, -420, -330, -70, -10, 10]], pose: [[0, GN], [0.60, GN], [0.68, POSE.open], [1, POSE.relax]] };
  const MELEE = { gun: [[0, 0, 0, 0, 0, 0, 0], [0.14, 26, -34, 22, -12, -14, -14], [0.42, 34, -44, 28, -15, -18, -18], [0.75, 14, -18, 10, -6, -7, -7], [1, 0, 0, 0, 0, 0, 0]], lh: [[0, -240, -250, -200, 10, 30, 70], [0.13, -250, -96, -250, 18, 62, 76], [0.21, -215, -70, -290, 14, 50, 80], [0.34, 12, -52, -470, 4, -26, 84], [0.44, 70, -78, -440, -4, -52, 92], [0.70, -60, -230, -330, -10, -10, 80], [1, -220, -420, -250, 0, 20, 70]], pose: [[0, GK], [1, GK]] };
  const TABLET = { lh: [[0, -200, -470, -230, 60, 20, 0], [1, -152, -118, -268, 62, 12, -6]], pose: [[0, POSE.flat], [1, [-2, 14, 26, 14, 0, 14, 28, 14, 2, 16, 30, 16, 4, 20, 32, 16, 26, -10, 0, 20, 24]]] };
  BW.ViewModel = ViewModel;
  // key moments of the reload animations (fraction of the reload time) for sounds: BW.RELOAD_EV[id].tac / .empty = [[p, part], ...]
  BW.RELOAD_EV = {}; for (const id in CFG) { const c = CFG[id]; BW.RELOAD_EV[id] = { tac: c.tac && c.tac.ev || [], empty: c.empty && c.empty.ev || [], shell: c.shell && c.shell.ev || [] }; }
})(globalThis.BW = globalThis.BW || {});
