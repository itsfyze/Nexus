// Renderer: shared shader patches (sun shadows, baked light, grime, wet ground, fog), the sky and the post-processing chain.
(function (BW) {
  'use strict';
  const SUN = BW.SUN, U1 = v => ({ value: v });
  const v3 = a => `vec3(${a.map(v => v.toFixed(5)).join(',')})`, fl = v => v.toFixed(6);
  // The light the eye sees is a touch warmer than the one the baker uses: golden hour, cool shade.
  const SUNC = [1.0, 0.735, 0.455], SUNP = 1.16;
  const GU = BW.GU = {
    uNoise: { value: null }, uTime: { value: 0 }, uLMS: { value: BW.LM.SCALE }, uDetail: { value: null }, uSky: { value: null }, uSkyOn: { value: 0 },
    uQ: { value: new THREE.Vector4(1, 1, 1, 0) } // x parallax, y detail normals, z floor reflections in post
  };
  const C = THREE.ShaderChunk;

  // ------------------------------------------------------------------ atmosphere, shared by sky, fog and sea
  const sxz = Math.hypot(SUN.dir[0], SUN.dir[2]);
  BW.ATMO_GLSL = `
    vec3 bwAtmo(vec3 d, float glow) {
      float h = clamp(d.y, 0.0, 1.0), m = max(dot(d, ${v3(SUN.dir)}), 0.0);
      float az = dot(d.xz / max(length(d.xz), 1e-4), vec2(${fl(SUN.dir[0] / sxz)}, ${fl(SUN.dir[2] / sxz)})) * 0.5 + 0.5;
      vec3 hor = mix(vec3(0.60, 0.585, 0.655), vec3(1.26, 0.86, 0.52), az * az * (0.55 + 0.45 * az));
      vec3 c = mix(vec3(0.088, 0.200, 0.485), vec3(0.285, 0.455, 0.745), exp(-h * 2.7));
      c = mix(c, hor, exp(-h * 6.8) * 0.94);
      return c + vec3(1.0, 0.64, 0.31) * (pow(m, 5.0) * 0.34 + glow * (pow(m, 32.0) * 0.55 + pow(m, 260.0) * 1.6));
    }`;
  // Affine in col with a scalar factor: effects split it into an added and a multiplied part.
  BW.FOG_GLSL = BW.ATMO_GLSL + `
    vec3 bwFog(vec3 col, vec3 ray, float dist, float dens) {
      vec3 d = ray / max(dist, 0.001);
      float x = dens * max(dist - 14.0, 0.0), f = 1.0 - exp(-x * (0.42 + 0.62 * x));
      f *= 1.0 - 0.72 * smoothstep(0.02, 0.55, d.y);
      vec3 h = bwAtmo(vec3(d.x, clamp(d.y, 0.02, 1.0), d.z), 0.12);
      return mix(col, h, f);
    }`;
  // The distance is taken per pixel: a length interpolated over a 120 m floor polygon would put far fog at the player's feet.
  C.fog_pars_vertex = '#ifdef USE_FOG\nvarying float vFogDepth; varying vec3 vFogRay;\n#endif';
  C.fog_vertex = '#ifdef USE_FOG\nvFogDepth = length(mvPosition.xyz); vFogRay = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;\n#endif';
  C.fog_pars_fragment = `#ifdef USE_FOG\nuniform vec3 fogColor; varying float vFogDepth; varying vec3 vFogRay; uniform float fogDensity;\n${BW.FOG_GLSL}\n#endif`;
  C.fog_fragment = '#ifdef USE_FOG\ngl_FragColor.rgb = bwFog(gl_FragColor.rgb, vFogRay, length(vFogRay), fogDensity);\n#endif';

  // ------------------------------------------------------------------ sun shadows: whole level + sharp cascade around the camera
  // Light 0 = the sun with a map of the whole level, light 1 = zero intensity, carries the near cascade. Every lit material gets both.
  const Z = new THREE.Vector3(...SUN.dir).normalize(), X = new THREE.Vector3(0, 1, 0).cross(Z).normalize(), Y = new THREE.Vector3().crossVectors(Z, X);
  const FIT = (() => { const b = new THREE.Box3(), p = new THREE.Vector3(); for (const x of [-61, 61]) for (const y of [-0.5, 14]) for (const z of [-56, 41]) { p.set(x, y, z); b.expandByPoint(new THREE.Vector3(p.dot(X), p.dot(Y), p.dot(Z))); } return b; })();
  const FN = 1, FF = 260, NR = 14, NN = 1, NF = 110;
  C.shadowmap_pars_fragment += `
    #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1 && defined( SHADOWMAP_TYPE_PCF )
      // o: offset scale in map units per metre. slope: depth change of the receiver plane per metre. far: a depth step used to tell near from distant blockers.
      float bwPCF(sampler2DShadow m, vec3 c, vec2 o, vec2 slope, float rMin, float rMax, float far, float ph) {
        float k = 0.0; for (int i = 0; i < 4; i++) { vec2 q = vogelDiskSample(i, 4, ph) * rMax; k += textureGrad(m, vec3(c.xy + q * o, c.z + dot(q, slope) - far), vec2(0.0), vec2(0.0)); }
        float r = mix(rMin, rMax, min(1.0, (4.0 - k) * 0.6)), s = 0.0;
        for (int i = 0; i < 7; i++) { vec2 q = vogelDiskSample(i, 7, ph + 1.3) * r; s += textureGrad(m, vec3(c.xy + q * o, c.z + dot(q, slope)), vec2(0.0), vec2(0.0)); }
        return s / 7.0;
      }
      float bwSunShadow(vec3 nView) {
        vec3 a = vDirectionalShadowCoord[0].xyz, b = vDirectionalShadowCoord[1].xyz, n = (vec4(nView, 0.0) * viewMatrix).xyz;
        float nz = max(dot(n, ${v3(Z.toArray())}), 0.0); if (nz < 0.002) return 0.0;
        vec2 sl = clamp(vec2(dot(n, ${v3(X.toArray())}), dot(n, ${v3(Y.toArray())})) / max(nz, 0.05), vec2(-3.0), vec2(3.0));
        float ph = PI2 * fract(interleavedGradientNoise(gl_FragCoord.xy) + directionalLightShadows[1].shadowRadius), s = 1.0;
        if (directionalLightShadows[1].shadowIntensity < 0.5) { // low quality: level map only, four taps
          if (any(greaterThan(abs(a.xy * 2.0 - 1.0), vec2(0.998)))) return 1.0; s = 0.0;
          for (int i = 0; i < 4; i++) { vec2 q = vogelDiskSample(i, 4, ph) * 0.055; s += textureGrad(directionalShadowMap[0], vec3(a.xy + q * vec2(${fl(1 / (FIT.max.x - FIT.min.x))}, ${fl(1 / (FIT.max.y - FIT.min.y))}), a.z + directionalLightShadows[0].shadowBias + dot(q, sl) * ${fl(1 / (FF - FN))}), vec2(0.0), vec2(0.0)); }
          return s * 0.25;
        }
        vec2 e = abs(b.xy * 2.0 - 1.0); float k = directionalLightShadows[1].shadowIntensity * (1.0 - smoothstep(0.84, 0.97, max(e.x, e.y)));
        if (k < 0.999 && all(lessThan(abs(a.xy * 2.0 - 1.0), vec2(0.998)))) s = bwPCF(directionalShadowMap[0], vec3(a.xy, a.z + directionalLightShadows[0].shadowBias), vec2(${fl(1 / (FIT.max.x - FIT.min.x))}, ${fl(1 / (FIT.max.y - FIT.min.y))}), sl * ${fl(1 / (FF - FN))}, 0.036, 0.095, ${fl(2.5 / (FF - FN))}, ph);
        if (k > 0.001) s = mix(s, bwPCF(directionalShadowMap[1], vec3(b.xy, b.z + directionalLightShadows[1].shadowBias), vec2(${fl(0.5 / NR)}), sl * ${fl(1 / (NF - NN))}, 0.014, 0.085, ${fl(1.6 / (NF - NN))}, ph), k);
        return s;
      }
    #endif`;
  (() => {
    const s = C.lights_fragment_begin, a = s.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )'), b = s.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 )');
    if (a < 0 || b < a) { console.warn('render.js: three.js light chunk changed, using a single shadow map'); return; }
    C.lights_fragment_begin = s.slice(0, a) + `
      #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1 && defined( SHADOWMAP_TYPE_PCF ) && defined( RE_Direct )
        DirectionalLight directionalLight = directionalLights[0]; getDirectionalLightInfo( directionalLight, directLight );
        directLight.color *= receiveShadow ? bwSunShadow( nonPerturbedNormal ) : 1.0;
        #ifdef BW_SUNOCC
          directLight.color *= bwSunOcc;
        #endif
        RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
      #else
      ` + s.slice(a, b) + '\n#endif\n' + s.slice(b);
  })();

  // ------------------------------------------------------------------ material patches
  // pom: relief depth in metres, det: strength of the grain normal, shine: polished floor reflection, notile: hide repeats by blending two offsets
  const WALLS = { brick: 1, plaster: 1, concrete: 1, corrug: 1, container: 1 };
  const WET = { asphalt: 0.66, yard: 0.685, cobble: 0.70, slabs: 0.715, stone: 0.70 }, FLOOR = { asphalt: 1, yard: 1, cobble: 1, slabs: 1, stone: 1, roof: 1, concrete: 1 };
  const POM = { cobble: 0.022, stone: 0.028, brick: 0.014, slabs: 0.012, crate: 0.026, yard: 0.008 };
  const DET = { asphalt: 0.55, concrete: 0.5, yard: 0.5, stone: 0.5, roof: 0.6, slabs: 0.42, cobble: 0.4, brick: 0.42, plaster: 0.42, rust: 0.4, planks: 0.22, crate: 0.22, woodfloor: 0.14, inner: 0.22, ceiling: 0.2, cloth: 0.22, container: 0.1, corrug: 0.1, metal: 0.1, dark: 0.1 };
  const SHINE = { tile: 0.55, woodfloor: 0.22 }, SCR = { metal: 0.14, container: 0.1, corrug: 0.08, dark: 0.14, glassdark: 0.10, tile: 0.10, paint: 0.05 };
  const CLEAN = { inner: 1, ceiling: 1, paint: 1, glassdark: 1, lamp: 1, tile: 1 }, NOTILE = { asphalt: 1, roof: 1, plaster: 1, inner: 1 };
  const WORLD_VS = `attribute vec3 aIrr; varying vec3 vIrr; varying vec3 vWP; varying vec3 vWN;\n`;
  // Shade is cool, not blue: pull the baked sky light towards neutral.
  const TINT = 'vec3 bwCool(vec3 e){ return mix(vec3(dot(e, vec3(0.30, 0.55, 0.15))), e, 0.42) * vec3(0.995, 1.012, 0.955); }\n';
  function patchWorld(m, o) {
    if (o.pom) m.defines = Object.assign(m.defines || {}, { BW_SUNOCC: '' });
    m.onBeforeCompile = s => {
      for (const k of ['uNoise', 'uLMS', 'uTime', 'uDetail', 'uQ']) s.uniforms[k] = GU[k]; if (o.peel) s.uniforms.uBrick = { value: BW.Tex.sets.brick.map };
      s.vertexShader = WORLD_VS + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vIrr = aIrr; vWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal);`);
      let f = `uniform sampler2D uNoise, uBrick, uDetail; uniform float uLMS, uTime; uniform vec4 uQ; varying vec3 vIrr; varying vec3 vWP; varying vec3 vWN;\n${TINT}` + s.fragmentShader;
      const T = o.notile ? (t, uv) => `mix(textureGrad(${t}, ${uv} + bwOa, bwDx, bwDy), textureGrad(${t}, ${uv} + bwOb, bwDx, bwDy), bwOk)` : (t, uv) => `textureGrad(${t}, ${uv}, bwDx, bwDy)`;
      f = f.replace('#include <map_fragment>', `
        vec2 bwUv = vMapUv, bwDx = dFdx(vMapUv), bwDy = dFdy(vMapUv); float bwDist = length(vViewPosition), bwSunOcc = 1.0;
        vec2 bwP = abs(vWN.y) > 0.6 ? vWP.xz : vec2(vWP.x + vWP.z, vWP.y);
        vec4 n1 = texture2D(uNoise, bwP * 0.041), n2 = texture2D(uNoise, bwP * 0.19 + 0.37);
        ${o.notile ? `float bwKi = texture2D(uNoise, bwP * 0.021 + 0.11).r * 7.0, bwIa = floor(bwKi); vec2 bwOa = sin(vec2(3.0, 7.0) * bwIa) * 3.7, bwOb = sin(vec2(3.0, 7.0) * (bwIa + 1.0)) * 3.7; float bwOk = smoothstep(0.3, 0.7, fract(bwKi) + (n2.b - 0.5) * 0.3);` : ''}
        ${o.pom ? `
        float bwRel = ${fl(o.pom)} * uQ.x * (1.0 - smoothstep(7.0, 15.0, bwDist));
        if (bwRel > 0.0005) { // march the height field in texture space; gU / gV turn metres into uv
          vec3 N = normalize(vWN), p1 = dFdx(vWP), p2 = dFdy(vWP), a2 = cross(p2, N), a1 = cross(N, p1); float dt = dot(p1, a2); dt = abs(dt) < 1e-12 ? 1e-12 : dt;
          vec3 gU = (a2 * bwDx.x + a1 * bwDy.x) / dt, gV = (a2 * bwDx.y + a1 * bwDy.y) / dt, V = normalize(cameraPosition - vWP); float c = max(dot(V, N), 0.16);
          vec3 q = -(V - N * dot(V, N)) / c * bwRel; vec2 du = vec2(dot(gU, q), dot(gV, q)); float st = 1.0 / mix(14.0, 7.0, c), l = 1.0, h = textureGrad(normalMap, bwUv, bwDx, bwDy).a, ph = h, pl = 1.0; vec2 u = bwUv;
          for (int i = 0; i < 14; i++) { if (h >= l || l <= 0.0) break; pl = l; ph = h; l -= st; u += du * st; h = textureGrad(normalMap, u, bwDx, bwDy).a; }
          float k = clamp((h - l) / max((h - l) + (pl - ph), 1e-4), 0.0, 1.0); bwUv = u - du * st * k * step(l, 0.999); float h0 = mix(h, ph, k);
          vec3 S = ${v3(SUN.dir)}; float sc = dot(S, N); if (sc > 0.02) { vec3 sq = (S - N * sc) / max(sc, 0.2) * bwRel; vec2 su = vec2(dot(gU, sq), dot(gV, sq)); float oc = 0.0; for (int i = 1; i <= 4; i++) { float t = float(i) * 0.22; oc = max(oc, textureGrad(normalMap, bwUv + su * t, bwDx, bwDy).a - h0 - t * 0.9); } bwSunOcc = 1.0 - clamp(oc * 3.2, 0.0, 0.85); }
        }` : ''}
        vec4 bwT, bwNt, bwO;
        if (uQ.y > 0.5) { bwT = ${T('map', 'bwUv')}; bwNt = ${T('normalMap', 'bwUv')}; bwO = ${T('roughnessMap', 'bwUv')}; }
        else { // low quality: one trilinear lookup each, detail level between the long and the short side of the footprint
          vec2 sz = vec2(textureSize(map, 0)), gx = bwDx * sz, gy = bwDy * sz; float ld = 0.25 * log2(max(dot(gx, gx) * dot(gy, gy), 1e-8)); bwT = textureLod(map, bwUv, ld); bwNt = textureLod(normalMap, bwUv, ld); bwO = textureLod(roughnessMap, bwUv, ld - 1.0);
        }
        vec3 bwA = bwT.rgb * vColor.rgb; float bwBare = 0.0;
        ${o.peel ? `bwBare = (1.0 - bwT.a) * smoothstep(0.42, 0.60, n1.g * 0.6 + n1.r * 0.5); vec4 bwBt = texture2D(uBrick, vMapUv * 1.67); bwBare = smoothstep(0.45, 0.55, bwBare + (n2.b - 0.5) * 0.25); bwA = mix(bwA, bwBt.rgb * 1.05, bwBare);`
        : `bwBare = (1.0 - bwT.a) * (0.35 + 0.65 * smoothstep(0.40, 0.62, n1.b * 0.55 + n1.g * 0.5)); bwA = mix(bwA, vec3(0.165, 0.066, 0.028) * (0.45 + n2.b * 0.9 + n1.g * 0.4), bwBare);`}
        // large scale variation in value and hue keeps repeats from showing
        float grime = ${o.clean ? 'mix(0.93, 1.03, n1.r * 0.6 + n2.g * 0.4)' : 'mix(0.70, 1.16, smoothstep(0.15, 0.78, n1.r * 0.65 + n2.g * 0.35))'};
        ${o.clean ? '' : 'bwA *= mix(vec3(1.05, 1.0, 0.93), vec3(0.96, 1.0, 1.03), n1.a);'}
        ${o.wall ? 'float bwLow = smoothstep(-0.1, 1.1, vWP.y + n2.r * 0.8 - 0.25); grime *= mix(0.60, 1.0, bwLow); bwA = mix(bwA * vec3(1.0, 0.93, 0.82), bwA, bwLow);' : ''}
        bwA *= grime * mix(1.0, 0.80 + 0.2 * bwO.r, ${o.clean ? '0.4' : '1.0'});
        vec3 bwDn = vec3(0.0);
        ${o.det ? `float bwDf = uQ.y * (1.0 - smoothstep(3.0, 9.0, bwDist)); if (bwDf > 0.01) { vec4 dt = textureGrad(uDetail, vMapUv * ${fl(o.duv)}, bwDx * ${fl(o.duv)}, bwDy * ${fl(o.duv)}); bwDn.xy = (dt.rg - 0.5) * ${fl(o.det * 2)} * bwDf; bwA *= 1.0 + (dt.b - 0.5) * ${fl(Math.min(0.7, o.det * 1.1))} * bwDf; }` : ''}
        float bwWet = 0.0, bwDamp = 0.0, bwRefl = 0.0;
        ${o.wet ? `if (vWN.y > 0.9) { // small puddles that settle in the low spots of the relief, with a dark damp rim
          vec2 rA = abs(vWP.xz - vec2(0.0, 3.0)) - vec2(21.6, 8.6), rB = abs(vec2(abs(vWP.x) - 34.0, vWP.z + 19.0)) - vec2(11.8, 7.8); float dry = min(max(rA.x, rA.y), max(rB.x, rB.y));
          float w = 0.3 * smoothstep(0.6, -0.6, dry) * -1.0 + n1.a * 0.56 + n1.g * 0.28 + n2.r * 0.16 + (0.62 - bwNt.a) * ${o.pom > 0.02 ? '0.06' : '0.05'};
          bwWet = smoothstep(${fl(o.wet)}, ${fl(o.wet + 0.028)}, w); bwDamp = smoothstep(${fl(o.wet - 0.075)}, ${fl(o.wet + 0.01)}, w);
          bwA *= mix(vec3(1.0), vec3(0.42, 0.41, 0.40), bwDamp); bwRefl = bwWet;
        }` : ''}
        diffuseColor.rgb *= bwA;`);
      f = f.replace('#include <color_fragment>', '').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= vColor.rgb;');
      f = f.replace('#include <roughnessmap_fragment>', `
        float roughnessFactor = clamp(bwO.g + (n2.g - 0.5) * 0.14 + bwBare * 0.1${SCR[o.name] ? ` + texture2D(uDetail, vMapUv * ${fl(o.duv * 0.55)}).a * ${fl(SCR[o.name])}` : ''}, ${o.wet ? '0.72' : '0.05'}, 1.0);
        ${o.wet ? 'roughnessFactor = mix(roughnessFactor - 0.16 * bwDamp, 0.05, bwWet);' : ''}
        ${o.shine ? `if (vWN.y > 0.9) bwRefl = ${fl(o.shine)} * smoothstep(0.75, 0.25, roughnessFactor);` : ''}`);
      f = f.replace('#include <metalnessmap_fragment>', 'float metalnessFactor = bwO.b * (1.0 - bwBare);');
      f = f.replace('#include <normal_fragment_maps>', `vec3 mapN = bwNt.xyz * 2.0 - 1.0; mapN.xy += bwDn.xy; ${o.peel ? 'mapN.xy *= 1.0 - 0.4 * bwBare;' : ''} ${o.wet ? 'mapN.xy *= 1.0 - bwWet * 0.985;' : ''} normal = normalize(tbn * mapN);`);
      f = f.replace('#include <lights_fragment_maps>', `
        vec3 lmE = texture2D(lightMap, vLightMapUv).rgb;
        if (uQ.y > 0.5) { // smooth the grain of the bake; samples that differ too much (another chart, a real edge of light) do not count
          vec2 px = 1.0 / vec2(textureSize(lightMap, 0)); vec3 c = lmE, s = c * 1.2; float w = 1.2, l0 = c.r + c.g + c.b;
          for (int i = 0; i < 8; i++) { float a = float(i) * 0.7853982 + 0.3; vec3 t = textureLod(lightMap, vLightMapUv + vec2(cos(a), sin(a)) * px * ((i & 1) == 0 ? 1.6 : 2.7), 0.0).rgb; float l = t.r + t.g + t.b, k = 1.0 - smoothstep(0.16, 0.42, abs(l - l0) / (max(l, l0) + 0.04)); s += t * k; w += k; }
          lmE = s / w;
        }
        lmE = (lmE * lmE * uLMS + vIrr) * 1.28 + vec3(0.066, 0.068, 0.074);
        vec3 bwN = (vec4(geometryNormal, 0.0) * viewMatrix).xyz, bwR = (vec4(reflect(-geometryViewDir, geometryNormal), 0.0) * viewMatrix).xyz;
        lmE *= clamp(1.0 + 0.7 * (bwN.y - vWN.y) + 0.35 * dot(bwN - vWN, ${v3(SUN.dir)}), 0.4, 1.5);
        // The town hides the horizon: a reflection only sees sky if it points up and the spot itself is open. Otherwise it returns local bounce light.
        float bwOpen = smoothstep(0.35, 2.3, dot(lmE, vec3(0.3, 0.5, 0.2))), bwUp = smoothstep(0.02, 0.42 + 0.25 * material.roughness, bwR.y), bwCav = mix(1.0, bwO.r, ${o.clean ? '0.5' : '0.8'} * (1.0 - bwWet));
        lmE = bwCool(lmE); irradiance += lmE * bwCav;
        vec3 bwEnv = getIBLRadiance(geometryViewDir, geometryNormal, material.roughness);
        radiance += mix(lmE * 0.055, bwEnv, bwOpen * bwUp${FLOOR[o.name] ? ' * mix(1.0, 0.30, smoothstep(0.1, 0.75, material.roughness))' : ''}) * bwCav;`);
      // alpha of the HDR target tells the post chain how reflective a floor is (1 = not at all)
      f = f.replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a = 1.0 - bwRefl * uQ.z;');
      s.fragmentShader = f;
    };
    m.customProgramCacheKey = () => 'world' + JSON.stringify(o);
    return m;
  }

  const cache = {};
  BW.worldMat = function (name) {
    if (cache[name]) return cache[name];
    if (!GU.uDetail.value) GU.uDetail.value = BW.Tex.detail || BW.Tex.noise;
    const t = BW.Tex.sets[name], uv = BW.MATS[name] && BW.MATS[name].uv || 1.4;
    const m = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normal, roughnessMap: t.orm, metalnessMap: t.orm, roughness: 1, metalness: 1, vertexColors: true, lightMap: BW.lightTex, lightMapIntensity: 1 });
    m.lightMap.channel = 1;
    if (name === 'lamp') { m.emissive = new THREE.Color(1, 0.86, 0.62); m.emissiveIntensity = 9; }
    m.name = name; m.shadowSide = THREE.FrontSide;
    return cache[name] = patchWorld(m, { name, wall: !!WALLS[name], wet: WET[name] || 0, peel: name === 'plaster', clean: !!CLEAN[name], pom: POM[name] || 0, det: DET[name] || 0, duv: Math.max(1, Math.round(uv / 0.55)), shine: SHINE[name] || 0, notile: !!NOTILE[name] });
  };

  // Dynamic objects (soldiers, weapons, debris) use a uniform ambient colour sampled from the baked probe grid.
  BW.dynMat = function (params, extra) {
    const m = new THREE.MeshStandardMaterial(params);
    m.userData.uIrr = { value: new THREE.Color(1, 1, 1) };
    m.userData.uHit = { value: 0 }; m.userData.uCamo = { value: (extra && extra.camo || [[0.17, 0.155, 0.105], [0.095, 0.10, 0.060], [0.05, 0.045, 0.032]]).map(c => new THREE.Color(...c)) };
    const gun = extra && extra.gun;
    m.onBeforeCompile = s => {
      s.uniforms.uIrr = m.userData.uIrr; s.uniforms.uNoise = GU.uNoise; s.uniforms.uHit = m.userData.uHit; s.uniforms.uCamo = m.userData.uCamo;
      if (gun) {
        s.vertexShader = 'attribute vec2 aMR; varying vec2 vMR; varying vec3 vOP; varying vec3 vON;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvMR = aMR; vOP = position; vON = normal;');
      }
      let f = 'uniform vec3 uIrr; uniform sampler2D uNoise; uniform float uHit;\n' + TINT + (gun ? 'varying vec2 vMR; varying vec3 vOP; varying vec3 vON; uniform vec3 uCamo[3];\n' : '') + s.fragmentShader;
      if (gun) {
        f = f.replace('#include <color_fragment>', `#include <color_fragment>
          vec3 an = abs(vON); vec2 gp = an.x > an.y && an.x > an.z ? vOP.zy : (an.y > an.z ? vOP.xz : vOP.xy);
          vec4 g1 = texture2D(uNoise, gp * 2.3), g2 = texture2D(uNoise, gp * vec2(5.0, 23.0)), g3 = texture2D(uNoise, gp * 19.0);
          float wear = smoothstep(0.66, 0.8, g1.g * 0.6 + g2.b * 0.42) * max(vMR.x, 0.0);
          diffuseColor.rgb *= 0.78 + 0.34 * g1.r + 0.14 * g3.b;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.32, 0.31, 0.30), wear * 0.55);
          if (vMR.x < -0.5) { vec4 c1 = texture2D(uNoise, gp * 1.15 + 0.13), c2 = texture2D(uNoise, gp * 2.9 + 0.41); vec3 cc = mix(uCamo[0], uCamo[1], smoothstep(0.50, 0.53, c1.g * 0.62 + c2.r * 0.38)); cc = mix(cc, uCamo[2], smoothstep(0.55, 0.58, c1.b * 0.5 + c2.g * 0.5)); diffuseColor.rgb = vColor.rgb * cc * (0.74 + 0.36 * g3.g + 0.2 * g1.r); }`);
        f = f.replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vMR.y + (g1.g - 0.5) * 0.22 + (g3.r - 0.5) * 0.12 - wear * 0.12, 0.08, 1.0);');
        f = f.replace('#include <metalnessmap_fragment>', 'float metalnessFactor = clamp(vMR.x, 0.0, 1.0);');
        f = f.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + (vec3(g3.r, g3.g, g3.b) - 0.5) * (vMR.x < -0.5 ? 0.22 : 0.085) * (1.2 - max(vMR.x, 0.0)));');
      }
      f = f.replace('#include <lights_fragment_maps>', `
        vec3 bwN = (vec4(geometryNormal, 0.0) * viewMatrix).xyz, bwE = bwCool(uIrr) * 1.28, bwR = (vec4(reflect(-geometryViewDir, geometryNormal), 0.0) * viewMatrix).xyz;
        irradiance += bwE * ${gun ? '1.25' : '1.08'} * (0.80 + 0.42 * bwN.y + 0.16 * dot(bwN, ${v3(SUN.dir)}));
        float bwOpen = smoothstep(0.25, 2.2, dot(uIrr, vec3(0.3, 0.5, 0.2)));
        radiance += ${gun ? '1.45' : '1.0'} * mix(bwE * 0.10, getIBLRadiance(geometryViewDir, geometryNormal, material.roughness), mix(0.12, 1.0, bwOpen) * mix(0.35, 1.0, smoothstep(-0.25, 0.40, bwR.y)));`);
      f = f.replace('#include <opaque_fragment>', 'outgoingLight += vec3(1.0, 0.25, 0.15) * uHit * 0.35;\n#include <opaque_fragment>');
      s.fragmentShader = f;
    };
    m.customProgramCacheKey = () => 'dyn' + (gun ? 'g' : '') + ((extra && extra.key) || '');
    return m;
  };

  // ------------------------------------------------------------------ full-screen pass helper
  const PASS_VS = 'precision highp float; in vec3 position; out vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const pass = (fs, un, def) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, blending: THREE.NoBlending, uniforms: un, defines: def || {}, vertexShader: PASS_VS,
    fragmentShader: 'precision highp float; precision highp sampler2D; precision highp sampler3D; precision highp sampler2DShadow; in vec2 vUv; out vec4 o;\n' + fs });
  const IGN = 'float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }\n';
  const LIN = 'uniform float uN, uF; float lin(float d){ return uN * uF / (uF - d * (uF - uN)); }\n';

  // ------------------------------------------------------------------ sky: clouds are ray-marched once into a panorama, the air is analytic
  const CLOUD_NOISE = `uniform float uZ;
    uvec3 pcg(uvec3 v){ v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return v; }
    vec3 h3(vec3 p, float n){ return vec3(pcg(uvec3(ivec3(mod(p, n)) + int(n) * 131))) / 4294967296.0; }
    float vn(vec3 p, float n){ vec3 i = floor(p), f = p - i, w3 = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); float r = 0.0; for (int k = 0; k < 8; k++) { vec3 c = vec3(k & 1, (k >> 1) & 1, k >> 2), g = h3(i + c, n) * 2.0 - 1.0, w = mix(1.0 - w3, w3, c); r += dot(g, f - c) * w.x * w.y * w.z; } return r; }
    float wo(vec3 p, float n){ vec3 i = floor(p), f = p - i; float d = 1.0; for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec3 g = vec3(x, y, z); vec3 r = g + h3(i + g, n) - f; d = min(d, dot(r, r)); } return 1.0 - sqrt(d); }
    void main(){ vec3 p = vec3(vUv, uZ);
      float per = 0.0, a = 1.0, n = 4.0; for (int i = 0; i < 4; i++) { per += a * vn(p * n, n); a *= 0.5; n *= 2.0; } per = per * 0.75 + 0.5;
      float w0 = wo(p * 4.0, 4.0) * 0.625 + wo(p * 8.0, 8.0) * 0.25 + wo(p * 16.0, 16.0) * 0.125, w1 = wo(p * 8.0, 8.0) * 0.625 + wo(p * 16.0, 16.0) * 0.25 + wo(p * 32.0, 32.0) * 0.125;
      o = vec4(clamp((per - (1.0 - w0)) / max(w0, 0.05) * 0.5 + w0 * 0.5, 0.0, 1.0), w1, per, w0); }`;
  const CLOUD_FS = `uniform sampler3D tN; uniform float uSteps;
    ${BW.ATMO_GLSL}
    const vec3 S = ${v3(SUN.dir)}; const float A = 1.5, B = 3.7, RE = 1600.0; // cloud base and top in km, planet radius shrunk so the deck dips to the horizon
    float dens(vec3 p, float h, bool fine){
      vec4 lo = textureLod(tN, vec3(p.xz * 0.030 + 0.31, 0.37), 0.0); float cov = smoothstep(0.40, 0.70, lo.b * 0.62 + textureLod(tN, vec3(p.zx * 0.074 + 0.13, 0.71), 0.0).b * 0.38);
      if (cov < 0.02) return 0.0; float top = 0.35 + 0.65 * lo.a, prof = smoothstep(0.0, 0.10, h) * smoothstep(top, top * 0.35, h);
      vec4 n = textureLod(tN, p * vec3(0.17, 0.21, 0.17), 0.0); float d = n.r * 0.72 + n.g * 0.28; d = (d * prof - (1.0 - cov * 0.78)) / max(cov * 0.78, 0.05); if (d <= 0.0) return 0.0;
      if (fine) { float e = textureLod(tN, p * 0.62 + 0.2, 0.0).g * 0.65 + textureLod(tN, p * 1.7, 0.0).g * 0.35; d -= (1.0 - e) * 0.42 * (1.0 - d); }
      return clamp(d * 2.6, 0.0, 1.0); }
    float hg(float c, float g){ return (1.0 - g * g) / (12.566 * pow(1.0 + g * g - 2.0 * g * c, 1.5)); }
    float shell(vec3 d, float r){ float b = RE * d.y, q = b * b + (RE + r) * (RE + r) - RE * RE; return sqrt(q) - b; }
    void main(){ float el = vUv.y * vUv.y * 1.5707963, az = vUv.x * 6.2831853; vec3 d = vec3(sin(az) * cos(el), sin(el), cos(az) * cos(el));
      float t0 = shell(d, A), t1 = min(shell(d, B), t0 + 26.0), n = uSteps, st = (t1 - t0) / n, T = 1.0, c = dot(d, S); vec3 L = vec3(0.0); float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), t = t0 + st * j, tw = 0.0, ts = 0.0;
      float ph = mix(hg(c, 0.76), hg(c, -0.18), 0.55) * 1.6 + 0.045;
      if (t0 < 95.0) for (int i = 0; i < 160; i++) { if (float(i) >= n || T < 0.015) break; vec3 p = d * t; float alt = p.y + dot(p.xz, p.xz) / (2.0 * RE), h = (alt - A) / (B - A); p.y = alt; float q = dens(p, h, true);
        if (q > 0.002) { float od = 0.0, l = 0.07; vec3 s = p; for (int k = 0; k < 6; k++) { s += S * l; float hh = (s.y - A) / (B - A); if (hh < 1.0) od += dens(s, hh, k < 2) * l; l *= 1.62; }
          float ex = q * 7.5, be = exp(-od * 7.5) + 0.32 * exp(-od * 1.7) + 0.10 * exp(-od * 0.45), pw = 1.0 - 0.72 * exp(-q * 5.0 - h * 1.4); vec3 sc = ${v3([1.0, 0.70, 0.42])} * 21.0 * be * ph * mix(pw, 1.0, smoothstep(0.55, 1.0, c));
          vec3 am = mix(vec3(0.255, 0.225, 0.290), vec3(0.42, 0.53, 0.80), smoothstep(0.0, 0.9, h)) * 0.86; float a = 1.0 - exp(-ex * st); L += T * a * (sc + am); T *= 1.0 - a; tw += a * T; ts += a * T * t; }
        t += st; }
      // thin streaks of high cloud
      float tc = shell(d, 8.5); vec2 p = (d * tc).xz; p += (textureLod(tN, vec3(p * 0.010, 0.2), 0.0).ba - 0.5) * 9.0; vec2 r = vec2(p.x * 0.86 + p.y * 0.5, p.y * 0.86 - p.x * 0.5);
      float ci = textureLod(tN, vec3(r * vec2(0.012, 0.060), 0.5), 0.0).b * 0.6 + textureLod(tN, vec3(r * vec2(0.034, 0.17), 0.9), 0.0).b * 0.4, cm = textureLod(tN, vec3(p * 0.0085, 0.8), 0.0).b; ci = smoothstep(0.47, 0.80, ci) * smoothstep(0.40, 0.66, cm) * 0.55;
      vec3 cc = vec3(1.02, 0.80, 0.62) * (0.62 + 2.0 * hg(c, 0.6)); L += T * ci * cc; T *= 1.0 - ci;
      // distance melts everything into the haze
      float ds = tw > 0.001 ? ts / tw : tc, hz = exp(-pow(ds / 34.0, 1.4)); hz *= smoothstep(0.0, 0.05, d.y); L = mix(bwAtmo(d, 0.4) * (1.0 - T), L, hz);
      o = vec4(L, T); }`;
  const SKY_FS = `
    uniform sampler2D uSky; uniform float uTime, uDisc, uSkyOn; varying vec3 vDir;
    ${BW.ATMO_GLSL}
    void main() {
      vec3 d = normalize(vDir); float m = max(dot(d, ${v3(SUN.dir)}), 0.0), y = max(d.y, 0.0);
      vec3 c = bwAtmo(vec3(d.x, y, d.z), 1.0); float T = 1.0;
      if (uSkyOn > 0.5) { vec4 k = textureLod(uSky, vec2(atan(d.x, d.z) / 6.2831853 + uTime * 0.00004, sqrt(asin(min(y, 1.0)) / 1.5707963)), 0.0); T = k.a; c = c * T + k.rgb; }
      c += ${v3(SUNC)} * uDisc * (smoothstep(0.99990, 0.99996, m) + 0.05 * smoothstep(0.9990, 0.99995, m)) * T * T;
      if (d.y < 0.0) c = mix(c, vec3(0.235, 0.195, 0.155), clamp(-d.y * 7.0, 0.0, 1.0) * (uDisc > 0.0 ? 0.0 : 1.0));
      gl_FragColor = vec4(c, 1.0);
    }`;
  let theR = null;
  BW.makeSky = function (disc) {
    if (theR && !GU.uSkyOn.value) theR.bakeSky();
    const m = new THREE.ShaderMaterial({
      uniforms: { uSky: GU.uSky, uSkyOn: GU.uSkyOn, uTime: GU.uTime, uDisc: { value: disc } }, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; gl_Position.z = p.w * 0.999999; }',
      fragmentShader: SKY_FS
    });
    const s = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 20), m); s.frustumCulled = false; s.renderOrder = 50; s.name = 'sky'; return s;
  };

  const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
  const JIT = []; for (let i = 1; i <= 16; i++) JIT.push([halton(i, 2) - 0.5, halton(i, 3) - 0.5]);

  // near: sharp cascade, vol: steps of the light shafts, ssr: floor reflections, taa: temporal AA (otherwise an edge filter runs)
  const QUAL = {
    low: { ms: 0, vms: 2, sh: 2048, nsh: 0, every: 5, ao: 0, vol: 0, ssr: 0, taa: 0, pom: 0, det: 0, dof: 0, scale: 0.75, sky: [2048, 512, 40] },
    medium: { ms: 2, vms: 4, sh: 3072, nsh: 1536, every: 3, ao: 1, vol: 0, ssr: 0, taa: 0, pom: 0, det: 1, dof: 0, scale: 0.9, sky: [3072, 768, 64] },
    high: { ms: 2, vms: 4, sh: 4096, nsh: 2048, every: 2, ao: 2, vol: 18, ssr: 1, taa: 1, pom: 1, det: 1, dof: 1, scale: 1, sky: [4096, 1024, 96] },
    ultra: { ms: 4, vms: 4, sh: 4096, nsh: 3072, every: 1, ao: 3, vol: 32, ssr: 1, taa: 1, pom: 1, det: 1, dof: 1, scale: 1.25, sky: [4096, 1024, 128] }
  };

  class Renderer {
    constructor(canvas) {
      const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false, stencil: false });
      r.outputColorSpace = THREE.LinearSRGBColorSpace; r.toneMapping = THREE.NoToneMapping;
      r.autoClear = false; r.info.autoReset = false;
      r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = false;
      this.scene = new THREE.Scene(); this.vmScene = new THREE.Scene();
      this.scene.fog = new THREE.FogExp2(0x8090a0, 0.0036);
      this.cam = new THREE.PerspectiveCamera(75, 1, 0.08, 900); this.cam.rotation.order = 'YXZ'; this.scene.add(this.cam);
      this.vmCam = new THREE.PerspectiveCamera(55, 1, 0.01, 12);
      this.scale = 1; this.frame = 0; this.q = null; this.gpuMs = 0; this.cut = true; this.mblur = false;
      // Which chip are we on? Laptops with two often hand the browser the slow one; a page cannot change that, but it can pick sane settings and say so.
      const gl = r.getContext(), xi = gl.getExtension('WEBGL_debug_renderer_info'), gn = String(xi ? gl.getParameter(xi.UNMASKED_RENDERER_WEBGL) : '').replace(/\((R|TM)\)/g, ''); this.gpuName = ((/ANGLE \([^,]*, ([^,]*?)(?: \(0x| Direct3D|,|\))/.exec(gn) || [])[1] || gn).trim();
      this.weak = /UHD|Iris|HD Graphics|Radeon Graphics|Radeon Vega|Basic Render|SwiftShader|llvmpipe/i.test(this.gpuName); this.auto = false; this.autoQ = this.weak ? 'low' : 'high';
      this.fx = { hurt: 0, low: 0, flash: 0, ads: 0, scope: 0, shake: 0, blur: 0, gray: 0 };
      this.vp = new THREE.Matrix4(); this.pvp = new THREE.Matrix4(); this.pj = new THREE.Matrix4(); this.pji = new THREE.Matrix4();
      this._a = new THREE.Vector3(); this._b = new THREE.Vector3(); this._pp = new THREE.Vector3(1e4, 0, 0);
      this._lights(); this._passes(); theR = this;
      this.setQuality('high');
      addEventListener('resize', () => this.resize());
    }

    _lights() {
      const col = new THREE.Color(...SUNC.map(v => v * SUNP)), s = this.sun = new THREE.DirectionalLight(col, SUN.power);
      s.castShadow = true; s.position.copy(Z).multiplyScalar(120); s.target.position.set(0, 0, 0); this.scene.add(s, s.target);
      const c = s.shadow.camera; c.left = FIT.min.x; c.right = FIT.max.x; c.bottom = FIT.min.y; c.top = FIT.max.y; c.near = FN; c.far = FF; c.updateProjectionMatrix();
      s.shadow.bias = -0.030 / (FF - FN); s.shadow.normalBias = 0.022; s.shadow.autoUpdate = false;
      const n = this.sunNear = new THREE.DirectionalLight(0xffffff, 0); n.castShadow = true; this.scene.add(n, n.target);
      const q = n.shadow.camera; q.left = q.bottom = -NR; q.right = q.top = NR; q.near = NN; q.far = NF; q.updateProjectionMatrix(); n.shadow.bias = -0.011 / (NF - NN); n.shadow.normalBias = 0.010; n.shadow.autoUpdate = false;
      // Two pooled point lights: muzzle flashes and explosions. Count stays fixed so shaders never recompile.
      this.pl = [0, 1].map(() => { const l = new THREE.PointLight(0xffb060, 0, 16, 2); l.position.set(0, -50, 0); this.scene.add(l); l.userData.life = 0; return l; });
      const v = this.vmSun = new THREE.DirectionalLight(col.clone(), SUN.power); this.vmScene.add(v, v.target); v.castShadow = true; v.position.copy(Z).multiplyScalar(10);
      const k = v.shadow.camera; k.left = k.bottom = -0.75; k.right = k.top = 0.75; k.near = 8.6; k.far = 11.4; k.updateProjectionMatrix(); v.shadow.mapSize.set(1024, 1024); v.shadow.bias = -0.0030; v.shadow.normalBias = 0.0035; v.shadow.radius = 1.15;
      this.vmFlash = new THREE.PointLight(0xffb060, 0, 3, 2); this.vmScene.add(this.vmFlash);
    }

    // Keep the near cascade around the point the player looks at, moving in whole texels so edges never crawl.
    _cascade() {
      const n = this.sunNear, sh = n.shadow, on = this.q.nsh > 0; sh.intensity = on ? 1 : 0; sh.radius = this.q.taa ? this.frame % 16 * 0.618034 % 1 : 0; if (!on) { sh.needsUpdate = !sh.map; return; }
      const c = this.cam, f = this._a.set(0, 0, -1).applyQuaternion(c.quaternion); f.y = 0; const l = f.length(); if (l > 1e-3) f.multiplyScalar(NR * 0.62 / l); f.add(c.position); f.y = Math.max(0, f.y - 1.2);
      const tx = 2 * NR / this.q.nsh, x = Math.round(f.dot(X) / tx) * tx, y = Math.round(f.dot(Y) / tx) * tx, z = Math.round(f.dot(Z)); n.target.position.set(0, 0, 0).addScaledVector(X, x).addScaledVector(Y, y).addScaledVector(Z, z);
      n.position.copy(n.target.position).addScaledVector(Z, 62); n.updateMatrixWorld(); n.target.updateMatrixWorld(); sh.needsUpdate = true;
    }

    flashLight(x, y, z, col, power, dist, life) {
      const l = this.pl[0].userData.life <= 0 || (this.pl[1].userData.life > 0 && this.pl[0].userData.life < this.pl[1].userData.life) ? this.pl[0] : this.pl[1];
      l.position.set(x, y, z); l.color.set(col); l.intensity = l.userData.p = power; l.distance = dist; l.userData.life = l.userData.max = life;
    }

    setEnv(tex) { this.scene.environment = this.vmScene.environment = tex; }

    bakeSky() {
      const r = this.r, [w, h, st] = this.q.sky, N = 64, old = r.getRenderTarget();
      const nt = new THREE.WebGL3DRenderTarget(N, N, N, { depthBuffer: false }); nt.texture.format = THREE.RGBAFormat; nt.texture.wrapS = nt.texture.wrapT = nt.texture.wrapR = THREE.RepeatWrapping; nt.texture.minFilter = nt.texture.magFilter = THREE.LinearFilter;
      const pn = pass(CLOUD_NOISE, { uZ: U1(0) }); this.quad.material = pn; for (let z = 0; z < N; z++) { pn.uniforms.uZ.value = (z + 0.5) / N; r.setRenderTarget(nt, z); r.render(this.quadScene, this.quadCam); }
      if (this.rtSky) this.rtSky.dispose(); const rt = this.rtSky = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping });
      // in strips, so slow GPUs are never blocked for long
      const pc = pass(CLOUD_FS, { tN: U1(nt.texture), uSteps: U1(st) }); this.quad.material = pc; rt.scissorTest = true; const gl = r.getContext(), K = 8;
      for (let i = 0; i < K; i++) { rt.scissor.set(0, i * h / K, w, h / K); r.setRenderTarget(rt); r.render(this.quadScene, this.quadCam); gl.flush(); }
      rt.scissorTest = false; r.setRenderTarget(old); GU.uSky.value = rt.texture; GU.uSkyOn.value = 1; nt.dispose(); pn.dispose(); pc.dispose();
    }

    _passes() {
      this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
      this.quad = new THREE.Mesh(g, null); this.quad.frustumCulled = false; this.quadScene = new THREE.Scene(); this.quadScene.add(this.quad);
      const V2 = () => new THREE.Vector2(), V3 = () => new THREE.Vector3(), M4 = () => new THREE.Matrix4(); this.un = { tDepth: U1(null), uPx: U1(V2()), uTan: U1(V2()), uN: U1(0.08), uF: U1(900), uPh: U1(0), uInv: U1(M4()), uPrev: U1(M4()), uCam: U1(V3()), uJit: U1(V2()) }; const S = this.un;
      // Half resolution: r = ground truth ambient occlusion, g = sunlight scattered by dust along the view ray.
      this.pAO = pass(`uniform sampler2D tDepth; uniform sampler2DShadow tSh; uniform mat4 uShM, uInv; uniform vec2 uPx, uTan; uniform vec3 uCam; uniform float uPh; uniform int uSl, uVol; uniform vec4 uBox[6]; ${LIN}${IGN}
        #define PI 3.14159265
        vec3 vp(vec2 u){ float z = lin(textureLod(tDepth, u, 0.0).r); return vec3((u * 2.0 - 1.0) * uTan * z, -z); }
        float gtao(float dz, float nz){ vec3 p = vp(vUv); if (-p.z > 110.0) return 1.0;
          vec3 r = vp(vUv + vec2(uPx.x, 0.0)), l = vp(vUv - vec2(uPx.x, 0.0)), t = vp(vUv + vec2(0.0, uPx.y)), b = vp(vUv - vec2(0.0, uPx.y));
          vec3 dx = abs(r.z - p.z) < abs(l.z - p.z) ? r - p : p - l, dy = abs(t.z - p.z) < abs(b.z - p.z) ? t - p : p - b, n = normalize(cross(dx, dy)), V = normalize(-p); p += n * 0.0025 * -p.z;
          float rad = 1.15, vis = 0.0; vec2 sr = min(vec2(rad / -p.z) / (2.0 * uTan), vec2(0.13, 0.13 * uTan.x / uTan.y));
          for (int s = 0; s < uSl; s++) { float a = (float(s) + dz) * PI / float(uSl); vec2 d = vec2(cos(a), sin(a)); vec3 D = vec3(d, 0.0), O = D - dot(D, V) * V, ax = normalize(cross(D, V)), pn = n - ax * dot(n, ax); float pl = length(pn), cn = clamp(dot(pn, V) / max(pl, 1e-4), 0.0, 1.0), nA = sign(dot(O, pn)) * acos(cn), sn = sin(nA); vec2 H = vec2(-1.0);
            for (int j = 0; j < 4; j++) { float q = (float(j) + nz) * 0.25; q = q * q + 0.012; for (int e = 0; e < 2; e++) { vec3 w = vp(vUv + d * sr * q * (e == 0 ? -1.0 : 1.0)) - p; float ln = length(w), c = dot(w, V) / max(ln, 1e-4), k = clamp(1.0 - (ln / rad) * (ln / rad), 0.0, 1.0); c = mix(-1.0, c, k); if (e == 0) H.x = max(H.x, c); else H.y = max(H.y, c); } }
            float h0 = nA + max(-acos(H.x) - nA, -PI * 0.5), h1 = nA + min(acos(H.y) - nA, PI * 0.5); vis += pl * 0.25 * (2.0 * cn + 2.0 * (h0 + h1) * sn - cos(2.0 * h0 - nA) - cos(2.0 * h1 - nA)); }
          return clamp(vis / float(uSl), 0.0, 1.0); }
        float dust(vec3 p){ float d = 0.0020 * exp(-max(p.y, 0.0) * 0.07); for (int i = 0; i < 3; i++) { vec3 a = uBox[i * 2].xyz, b = uBox[i * 2 + 1].xyz; vec3 q = step(a, p) * step(p, b); d += q.x * q.y * q.z * uBox[i * 2].w; } return d; }
        void main(){ float n0 = fract(ign(gl_FragCoord.xy) + uPh), n1 = fract(ign(gl_FragCoord.yx + 17.0) + uPh * 1.7), ao = uSl > 0 ? gtao(n0, n1) : 1.0, L = 0.0;
          if (uVol > 0) { vec4 w = uInv * vec4(vUv * 2.0 - 1.0, textureLod(tDepth, vUv, 0.0).r * 2.0 - 1.0, 1.0); vec3 e = w.xyz / w.w - uCam; float D = length(e), m = min(D, 62.0); e /= D; float st = m / float(uVol), c = dot(e, ${v3(SUN.dir)}), g = 0.70;
            float ph = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5) * 0.30 + 0.32;
            for (int i = 0; i < uVol; i++) { float t = (float(i) + n0) * st; vec3 p = uCam + e * t; vec4 s = uShM * vec4(p, 1.0); L += textureGrad(tSh, vec3(s.xy, s.z - 0.0002), vec2(0.0), vec2(0.0)) * dust(p) * exp(-t * 0.012); } L *= st * ph; }
          o = vec4(ao, L, 0.0, 1.0); }`, { tDepth: S.tDepth, tSh: U1(null), uShM: U1(M4()), uInv: S.uInv, uPx: S.uPx, uTan: S.uTan, uCam: S.uCam, uN: S.uN, uF: S.uF, uPh: S.uPh, uSl: U1(2), uVol: U1(0), uBox: U1([]) });
      // dusty interiors: warehouse, hotel, harbour office (min xyz + extra dust, max xyz)
      this.dust = [[-22, 0, -6, 0.0085], [22, 8.5, 12, 0], [-46, 0, -27, 0.008], [-22, 7, -11, 0], [20, 0, -27, 0.008], [46, 7, -11, 0]]; this.pAO.uniforms.uBox.value = this.dust.map(a => new THREE.Vector4(...a));
      this.pBlur = pass(`uniform sampler2D tA, tDepth; uniform vec2 uDir; ${LIN}
        void main(){ float z = lin(textureLod(tDepth, vUv, 0.0).r), w = 0.0; vec2 s = vec2(0.0);
          for (int i = -3; i <= 3; i++) { vec2 u = vUv + uDir * float(i); float k = exp(-abs(lin(textureLod(tDepth, u, 0.0).r) - z) * 22.0 / max(z * 0.12, 0.3)) * (1.0 - abs(float(i)) * 0.16); s += texture(tA, u).rg * k; w += k; }
          o = vec4(s / w, 0.0, 1.0); }`, { tA: U1(null), tDepth: S.tDepth, uDir: U1(V2()), uN: S.uN, uF: S.uF });
      // Lighting composite: occlusion, floor reflections, dust shafts.
      this.pComb = pass(`uniform sampler2D tC, tAO, tDepth; uniform mat4 uInv, uVP; uniform vec3 uCam; uniform float uAO, uVolK, uSSR, uPh; uniform vec2 uPx, uHalf; ${LIN}${IGN}${BW.ATMO_GLSL}
        vec4 refl(vec3 P, vec3 V, float nz){ vec3 N = normalize(vec3((nz - 0.5) * 0.004, 1.0, (fract(nz * 7.13) - 0.5) * 0.004)), R = reflect(V, N); float t = 0.06 + 0.10 * nz, pt = 0.0; vec4 c;
          for (int i = 0; i < 30; i++) { c = uVP * vec4(P + R * t, 1.0); vec2 u = c.xy / c.w * 0.5 + 0.5; if (c.w <= 0.0 || u.x < 0.0 || u.x > 1.0 || u.y > 1.0 || u.y < 0.0) return vec4(0.0); float d = c.w - lin(textureLod(tDepth, u, 0.0).r);
            if (d > 0.0 && d < 0.35 + (t - pt) * 1.4) { float a = pt, b = t; for (int k = 0; k < 5; k++) { float m = (a + b) * 0.5; c = uVP * vec4(P + R * m, 1.0); u = c.xy / c.w * 0.5 + 0.5; if (c.w > lin(textureLod(tDepth, u, 0.0).r)) b = m; else a = m; }
              vec2 e = smoothstep(vec2(0.0), vec2(0.10, 0.06), u) * smoothstep(vec2(1.0), vec2(0.90, 0.94), u); return vec4(min(textureLod(tC, u, 0.0).rgb, vec3(14.0)), e.x * e.y * smoothstep(70.0, 40.0, t)); }
            pt = t; t = t * 1.19 + 0.07; if (t > 75.0) break; }
          return vec4(0.0); }
        void main(){ vec4 s = textureLod(tC, vUv, 0.0); vec3 c = s.rgb; float zb = textureLod(tDepth, vUv, 0.0).r, z = lin(zb); vec2 av = vec2(1.0, 0.0);
          if (uAO + uVolK > 0.0) { // upsample along depth so nothing bleeds over silhouettes
            vec2 g = vUv * uHalf - 0.5, i = floor(g), f = g - i; float w = 1e-4; av = texture(tAO, vUv).rg * w; for (int k = 0; k < 4; k++) { vec2 q = vec2(k & 1, k >> 1), u = (i + q + 0.5) / uHalf, b = mix(1.0 - f, f, q); float v = b.x * b.y * exp(-abs(lin(textureLod(tDepth, u, 0.0).r) - z) * 9.0 / max(z * 0.1, 0.12)); av += textureLod(tAO, u, 0.0).rg * v; w += v; } av /= w; }
          float ao = mix(1.0, av.x, uAO), l = dot(c, vec3(0.3, 0.6, 0.1)); ao = mix(ao, 1.0, smoothstep(0.10, 1.1, l) * 0.62); // sunlit surfaces are lit directly: less occlusion
          c *= mix(vec3(ao), pow(vec3(ao), vec3(0.80, 0.90, 1.0)), 0.8);
          float rf = clamp(1.0 - s.a, 0.0, 1.0) * uSSR; if (rf > 0.02 && zb < 1.0) { vec4 w = uInv * vec4(vUv * 2.0 - 1.0, zb * 2.0 - 1.0, 1.0); vec3 P = w.xyz / w.w, V = normalize(P - uCam); float nv = clamp(-V.y, 0.0, 1.0), F = 0.022 + 0.978 * pow(1.0 - nv, 5.0); vec4 h = refl(P, V, fract(ign(gl_FragCoord.xy) + uPh)); if (h.a > 0.0) { vec3 en = bwAtmo(vec3(V.x, abs(V.y), V.z), 0.2) * F * smoothstep(0.02, 0.42, abs(V.y)); c = mix(c, max(c - en, c * 0.22) + h.rgb * F, h.a * rf); } }
          c += ${v3(SUNC)} * (av.y * uVolK);
          o = vec4(min(max(c, 0.0), vec3(60.0)), 1.0); }`, { tC: U1(null), tAO: U1(null), tDepth: S.tDepth, uInv: S.uInv, uVP: U1(M4()), uCam: S.uCam, uAO: U1(1), uVolK: U1(0), uSSR: U1(0), uPh: S.uPh, uPx: S.uPx, uHalf: U1(V2()), uN: S.uN, uF: S.uF });
      // Temporal AA: camera reprojection, history clipped to the local colour distribution so moving things do not ghost.
      this.pTAA = pass(`uniform sampler2D tC, tH, tDepth; uniform mat4 uInv, uPrev; uniform vec2 uPx, uJit; uniform float uK, uE;
        vec3 tm(vec3 c){ c *= uE; c /= 1.0 + max(c.r, max(c.g, c.b)); return vec3(dot(c, vec3(0.25, 0.5, 0.25)), dot(c, vec3(0.5, 0.0, -0.5)), dot(c, vec3(-0.25, 0.5, -0.25))); }
        vec3 it(vec3 y){ vec3 c = max(vec3(y.x + y.y - y.z, y.x + y.z, y.x - y.y - y.z), 0.0); return c / (max(1.0 - max(c.r, max(c.g, c.b)), 0.004) * uE); }
        vec3 hist(vec2 u){ vec2 p = u / uPx, c = floor(p - 0.5) + 0.5, f = p - c, w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f), w = w1 + w2, a = (c - 1.0) * uPx, b = (c + w2 / w) * uPx, d = (c + 2.0) * uPx;
          vec4 r = vec4(texture(tH, vec2(b.x, a.y)).rgb, 1.0) * (w.x * w0.y) + vec4(texture(tH, vec2(a.x, b.y)).rgb, 1.0) * (w0.x * w.y) + vec4(texture(tH, b).rgb, 1.0) * (w.x * w.y) + vec4(texture(tH, vec2(d.x, b.y)).rgb, 1.0) * (w3.x * w.y) + vec4(texture(tH, vec2(b.x, d.y)).rgb, 1.0) * (w.x * w3.y); return max(r.rgb / r.a, 0.0); }
        void main(){ vec3 c = tm(textureLod(tC, vUv, 0.0).rgb), m = c, q = c * c; float d = textureLod(tDepth, vUv, 0.0).r; vec2 of = vec2(0.0);
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { if (x == 0 && y == 0) continue; vec2 e = vec2(x, y) * uPx; vec3 v = tm(textureLod(tC, vUv + e, 0.0).rgb); m += v; q += v * v; if (x * y != 0) { float k = textureLod(tDepth, vUv + e, 0.0).r; if (k < d) { d = k; of = e; } } }
          m /= 9.0; vec3 sg = sqrt(max(q / 9.0 - m * m, 0.0)); vec2 cu = vUv + of - uJit; vec4 w = uInv * vec4((vUv + of) * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); w = uPrev * vec4(w.xyz / w.w, 1.0); vec2 vel = cu - (w.xy / w.w * 0.5 + 0.5), u = vUv - vel; float a = uK;
          if (w.w <= 0.0 || u.x < 0.0 || u.y < 0.0 || u.x > 1.0 || u.y > 1.0) a = 1.0;
          if (a < 1.0) { float sp = length(vel / uPx); vec3 h = tm(hist(u)), e = sg * mix(1.35, 0.95, clamp(sp * 0.12, 0.0, 1.0)) + 0.002, k = abs((h - m) / e); float mx = max(k.x, max(k.y, k.z)); if (mx > 1.0) h = m + (h - m) / mx; a = mix(a, 0.34, clamp(sp * 0.25, 0.0, 1.0)); a = mix(a, a * 0.6, clamp(abs(c.x - h.x) * 5.0, 0.0, 1.0) * step(mx, 1.0)); c = mix(h, c, a); }
          c = it(c); o = vec4(any(isnan(c)) || any(isinf(c)) ? textureLod(tC, vUv, 0.0).rgb : c, 1.0); }`, { tC: U1(null), tH: U1(null), tDepth: S.tDepth, uInv: S.uInv, uPrev: S.uPrev, uPx: S.uPx, uJit: S.uJit, uK: U1(0.08), uE: U1(1) });
      // Lens stage: edge filter (when there is no temporal AA), motion blur, depth of field, then the weapon layer on top.
      this.pLens = pass(`uniform sampler2D tC, tVM, tDepth; uniform mat4 uInv, uPrev; uniform vec2 uPx, uJit; uniform float uFxaa, uMB, uDof, uAds, uAsp, uPh; ${LIN}${IGN}
        float lu(vec3 c){ float l = dot(c, vec3(0.3, 0.6, 0.1)); return sqrt(l / (1.0 + l)); } vec3 S(vec2 u){ return textureLod(tC, u, 0.0).rgb; }
        vec3 fx(vec2 u){ vec3 c = S(u); float m = lu(c), a = lu(S(u + vec2(-uPx.x, -uPx.y) * 0.5)), b = lu(S(u + vec2(uPx.x, -uPx.y) * 0.5)), d = lu(S(u + vec2(-uPx.x, uPx.y) * 0.5)), e = lu(S(u + uPx * 0.5)), lo = min(m, min(min(a, b), min(d, e))), hi = max(m, max(max(a, b), max(d, e)));
          if (hi - lo < max(0.03, hi * 0.10)) return c; vec2 v = vec2((d + e) - (a + b), (a + d) - (b + e)); float k = 1.0 / (min(abs(v.x), abs(v.y)) + max((a + b + d + e) * 0.03, 0.008)); v = clamp(v * k, -8.0, 8.0) * uPx;
          vec3 p = 0.5 * (S(u - v / 6.0) + S(u + v / 6.0)), q = p * 0.5 + 0.25 * (S(u - v * 0.5) + S(u + v * 0.5)); float l = lu(q); return l < lo || l > hi ? p : q; }
        void main(){ vec3 c = uFxaa > 0.5 ? fx(vUv) : S(vUv); float zb = textureLod(tDepth, vUv, 0.0).r;
          if (uMB > 0.0) { vec4 w = uInv * vec4(vUv * 2.0 - 1.0, zb * 2.0 - 1.0, 1.0); w = uPrev * vec4(w.xyz / w.w, 1.0); vec2 v = (vUv - uJit - (w.xy / w.w * 0.5 + 0.5)) * uMB; float l = length(v / uPx); v *= min(1.0, 42.0 / max(l, 1e-3)); if (l > 1.2 && w.w > 0.0) { float n = ign(gl_FragCoord.xy + uPh * 64.0) - 0.5; vec3 s = c; for (int i = 0; i < 8; i++) s += S(clamp(vUv + v * ((float(i) + 0.5 + n) / 8.0 - 0.5), vec2(0.001), vec2(0.999))); c = s / 9.0; } }
          if (uDof > 0.0) { float z = lin(zb), k = smoothstep(1.1, 0.35, z) * uDof; if (k > 0.02) { vec3 s = c; float n = ign(gl_FragCoord.xy + uPh * 64.0) * 6.2831853; for (int i = 0; i < 10; i++) { float a = n + float(i) * 2.39996, r = sqrt((float(i) + 0.5) / 10.0) * 6.5 * k; vec2 e = vec2(cos(a), sin(a)) * r * uPx; float q = lin(textureLod(tDepth, vUv + e, 0.0).r); s += q < z * 0.8 && z > 20.0 ? c : S(vUv + e); } c = s / 11.0; } }
          vec4 v = textureLod(tVM, vUv, 0.0); if (uAds > 0.02) { // the receiver under the eye falls out of focus while aiming
            vec2 q = (vUv - vec2(0.5, 0.47)) * vec2(uAsp, 1.0); float r = uAds * smoothstep(0.20, 0.62, length(q * vec2(0.8, 1.0))) * step(q.y, 0.05) * 5.5; if (r > 0.3) { float n = ign(gl_FragCoord.xy + uPh * 64.0) * 6.2831853; for (int i = 0; i < 9; i++) { float a = n + float(i) * 2.39996; v += textureLod(tVM, vUv + vec2(cos(a), sin(a)) * sqrt((float(i) + 0.5) / 9.0) * r * uPx, 0.0); } v /= 10.0; } }
          o = vec4(min(c * (1.0 - v.a) + v.rgb, vec3(60.0)), 1.0); }`, { tC: U1(null), tVM: U1(null), tDepth: S.tDepth, uInv: S.uInv, uPrev: S.uPrev, uPx: S.uPx, uJit: S.uJit, uFxaa: U1(0), uMB: U1(0), uDof: U1(0), uAds: U1(0), uAsp: U1(1.7), uPh: S.uPh, uN: S.uN, uF: S.uF });
      this.pDown = pass(`uniform sampler2D tA; uniform vec2 uPx; uniform float uFirst;
        vec3 s(vec2 d){ return texture(tA, vUv + d * uPx).rgb; } float k(vec3 c){ return uFirst > 0.5 ? 1.0 / (1.0 + max(c.r, max(c.g, c.b))) : 1.0; }
        void main(){ vec3 a = s(vec2(-1, -1)), b = s(vec2(1, -1)), c = s(vec2(-1, 1)), d = s(vec2(1, 1)), e = s(vec2(0.0));
          vec3 f = s(vec2(-2, 0)), g = s(vec2(2, 0)), h = s(vec2(0, -2)), i = s(vec2(0, 2));
          float ka = k(a) * 0.18, kb = k(b) * 0.18, kc = k(c) * 0.18, kd = k(d) * 0.18, ke = k(e) * 0.12, kf = k(f) * 0.04, kg = k(g) * 0.04, kh = k(h) * 0.04, ki = k(i) * 0.04;
          o = vec4((a * ka + b * kb + c * kc + d * kd + e * ke + f * kf + g * kg + h * kh + i * ki) / (ka + kb + kc + kd + ke + kf + kg + kh + ki), 1.0); }`, { tA: U1(null), uPx: U1(V2()), uFirst: U1(0) });
      this.pUp = pass(`uniform sampler2D tA, tB; uniform vec2 uPx; uniform float uK;
        void main(){ vec3 c = texture(tA, vUv).rgb * 4.0; for (int i = -1; i <= 1; i += 2) { c += texture(tA, vUv + vec2(float(i), 0.0) * uPx).rgb * 2.0 + texture(tA, vUv + vec2(0.0, float(i)) * uPx).rgb * 2.0; for (int j = -1; j <= 1; j += 2) c += texture(tA, vUv + vec2(float(i), float(j)) * uPx).rgb; }
          o = vec4(mix(texture(tB, vUv).rgb, c / 16.0, uK), 1.0); }`, { tA: U1(null), tB: U1(null), uPx: U1(V2()), uK: U1(0.6) });
      // r = adapted log-average luminance (centre and ground weighted), g = visible share of the sun disc
      this.pLum = pass(`uniform sampler2D tA, tP, tDepth; uniform float uK, uKs, uAsp; uniform vec3 uSun;
        void main(){ float s = 0.0, w = 0.0; for (int y = 0; y < 6; y++) for (int x = 0; x < 8; x++) { vec2 u = (vec2(float(x), float(y)) + 0.5) / vec2(8.0, 6.0), q = u - vec2(0.5, 0.45); float k = exp(-dot(q, q) * 3.2) * (u.y > 0.7 ? 0.55 : 1.0); s += k * log(0.015 + min(dot(textureLod(tA, u, 0.0).rgb, vec3(0.3, 0.6, 0.1)), 6.0)); w += k; }
          float l = exp(s / w), v = 0.0; if (uSun.z > 0.0) for (int i = 0; i < 16; i++) { float a = float(i) * 2.39996, r = sqrt((float(i) + 0.5) / 16.0) * 0.016; vec2 u = uSun.xy + vec2(cos(a) / uAsp, sin(a)) * r; v += step(0.99999, textureLod(tDepth, clamp(u, 0.0, 1.0), 0.0).r) * step(abs(u.x - 0.5), 0.5) * step(abs(u.y - 0.5), 0.5); }
          vec2 p = texelFetch(tP, ivec2(0), 0).rg; bool ok = p.r > 0.0 && p.r < 60.0; o = vec4(ok ? mix(p.r, l, l < p.r ? uK : min(1.0, uK * 1.6)) : l, ok ? mix(p.g, v / 16.0, uKs) : 0.0, 0.0, 1.0); }`, { tA: U1(null), tP: U1(null), tDepth: S.tDepth, uK: U1(1), uKs: U1(1), uAsp: U1(1.7), uSun: U1(V3()) });
      this.pFinal = pass(`uniform sampler2D tC, tB, tL, tN; uniform vec2 uPx; uniform vec3 uSun; uniform float uT, uHurt, uLow, uFlash, uAds, uGray, uAspect, uBright, uSharp;
        vec3 aces(vec3 x){ // fitted ACES (Hill) keeps highlights from clipping to pure hue
          const mat3 A = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
          const mat3 B = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
          x = A * x; x = (x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.4329510) + 0.238081); return clamp(B * x, 0.0, 1.0); }
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uT) * 43758.5453); }
        float disc(vec2 p, float r, float s){ return smoothstep(r, r * s, length(p)); }
        void main(){
          vec2 q = vUv - 0.5, qa = q * vec2(uAspect, 1.0); float r2 = dot(qa, qa); vec2 u = vUv;
          vec2 ca = q * r2 * (0.0011 + uHurt * 0.010 + uFlash * 0.02 + uLow * 0.004);
          vec3 c = vec3(texture(tC, u + ca).r, texture(tC, u).g, texture(tC, u - ca).b);
          vec3 a = texture(tC, u + vec2(uPx.x, 0.0)).rgb, b = texture(tC, u - vec2(uPx.x, 0.0)).rgb, d = texture(tC, u + vec2(0.0, uPx.y)).rgb, e = texture(tC, u - vec2(0.0, uPx.y)).rgb, lo = min(c, min(min(a, b), min(d, e))), hi = max(c, max(max(a, b), max(d, e)));
          c = clamp(c + (c - (a + b + d + e) * 0.25) * uSharp, lo * 0.85, hi * 1.12);
          vec3 bl = texture(tB, u).rgb; vec2 L = texelFetch(tL, ivec2(0), 0).rg; float ex = clamp(0.420 / pow(max(L.r, 0.012), 0.60), 0.55, 2.9);
          c = mix(c, bl * vec3(1.04, 1.0, 0.95), 0.060 + uFlash * 0.4 + uLow * 0.05);
          if (L.g > 0.003 && uSun.z > 0.0) { // sun in frame: veil, faint ghosts and dust on the front element
            vec2 s = (uSun.xy - 0.5) * vec2(uAspect, 1.0), k = qa - s; float dist = length(k), fd = 1.0 - smoothstep(0.55, 1.05, length(s)); vec3 g = vec3(1.0, 0.70, 0.38) * (0.030 / (dist * dist * 6.0 + 0.10));
            g += vec3(1.0, 0.62, 0.30) * exp(-abs(k.y) * 60.0) * exp(-abs(k.x) * 2.6) * 0.16; g += vec3(0.30, 0.52, 0.62) * disc(qa + s * 0.42, 0.055, 0.82) * 0.050 + vec3(0.62, 0.40, 0.20) * disc(qa + s * 0.78, 0.120, 0.90) * 0.030 + vec3(0.22, 0.42, 0.30) * disc(qa + s * 1.22, 0.034, 0.7) * 0.060 + vec3(0.50, 0.30, 0.42) * disc(qa - s * 0.35, 0.026, 0.6) * 0.050;
            float dirt = smoothstep(0.52, 0.86, texture(tN, u * vec2(uAspect, 1.0) * 1.3).b) * 0.7 + smoothstep(0.60, 0.80, texture(tN, u * vec2(uAspect, 1.0) * 0.31 + 0.2).g) * 0.5; g += vec3(1.0, 0.74, 0.44) * dirt * 0.10 / (dist * 3.0 + 0.5); c += g * L.g * fd / ex * 0.9; }
          c *= ex * uBright;
          c *= mix(vec3(0.975, 1.0, 1.012), vec3(1.02, 1.0, 0.975), smoothstep(0.02, 0.55, dot(c, vec3(0.3, 0.6, 0.1))));
          c = aces(c * 1.42); float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          float sat = 1.17 + 0.10 * smoothstep(0.35, 0.02, max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b))); c = max(mix(vec3(l), c, sat * (1.0 - uGray * 0.80) - uLow * 0.30), 0.0);
          // split tone: a hint of teal in the depths, amber in the lights
          c = mix(c, c * vec3(0.945, 1.0, 1.02), (1.0 - smoothstep(0.0, 0.30, l)) * 0.60); c = mix(c, c * vec3(1.055, 1.0, 0.905), smoothstep(0.22, 0.85, l) * 0.62);
          c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)); c = mix(c, c * c * (3.0 - 2.0 * c), 0.24);
          c *= 1.0 - smoothstep(0.20, 1.20, r2) * (0.24 + uAds * 0.16 + uLow * 0.2);
          if (uHurt + uLow > 0.003) { // blood haze creeping in from the edges, broken up like wet film
            vec4 n = texture(tN, qa * 0.55 + 0.5); float v = n.g * 0.55 + n.b * 0.30, ed = smoothstep(0.20, 1.05, r2 * 1.25 + (v - 0.45) * 0.55), k = clamp(ed * (uHurt * 0.95 + uLow * 0.62), 0.0, 0.92); vec3 bld = mix(vec3(0.36, 0.010, 0.006), vec3(0.10, 0.0, 0.0), smoothstep(0.4, 1.2, r2)); c = mix(c, bld * (0.35 + 0.9 * l), k); c.gb *= 1.0 - uHurt * 0.10; }
          c += (h(gl_FragCoord.xy) - 0.5) * mix(0.030, 0.012, l);
          c = mix(c, vec3(1.0, 0.99, 0.965), clamp(uFlash * (1.25 - 0.35 * r2), 0.0, 1.0));
          o = vec4(c, 1.0); }`,
      { tC: U1(null), tB: U1(null), tL: U1(null), tN: GU.uNoise, uPx: S.uPx, uSun: this.pLum.uniforms.uSun, uT: U1(0), uHurt: U1(0), uLow: U1(0), uFlash: U1(0), uAds: U1(0), uGray: U1(0), uAspect: U1(1.7), uBright: U1(1), uSharp: U1(0.4) });
      const f = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
      this.rtL = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, f)); this.lumI = 0; this.lumReset = true;
      const px = (r0, g0, b0, a0) => { const t = new THREE.DataTexture(new Uint8Array([r0, g0, b0, a0]), 1, 1); t.needsUpdate = true; return t; };
      this.black = px(0, 0, 0, 255); this.white = px(255, 0, 0, 255); this.none = px(0, 0, 0, 0); // none: stands in for the viewmodel layer while it is hidden
    }

    setQuality(name) {
      const Q = QUAL[name]; if (!Q) return; this.qName = name; this.q = Q; this.scale = Q.scale; this.slow = 0; this.avg = 0; this.ups = 0; GU.uQ.value.set(Q.pom, Q.det, Q.ssr, 0);
      const size = (sh, n) => { if (sh.mapSize.x !== n) { sh.mapSize.set(n, n); if (sh.map) { if (sh.map.depthTexture) sh.map.depthTexture.dispose(); sh.map.dispose(); sh.map = null; } sh.needsUpdate = true; } };
      size(this.sun.shadow, Q.sh); size(this.sunNear.shadow, Q.nsh || 16); this.resize();
    }

    // name: a quality level, or 'auto' to let the measured speed decide
    choose(name) { this.auto = name === 'auto'; const q = this.auto ? this.autoQ : name; if (this.qName !== q) this.setQuality(q); }

    // Too slow? With automatic quality give up effects first. Resolution goes last and never far, because a stretched picture is a blurry one.
    // Trade internal resolution for frame rate. The GPU timer (where available) tells a slow GPU from a busy CPU or a 60 Hz display.
    adapt(dt) {
      this.avg = this.avg ? this.avg * 0.97 + dt * 0.03 : dt; this.slow = (this.slow || 0) + dt; if (this.slow < 2.5) return;
      const max = this.q.scale, lo = Math.min(max, Math.max(0.5, 0.7 / Math.min(window.devicePixelRatio || 1, 1.5))), g = this.gpuMs, set = s => { this.scale = Math.round(s * 100) / 100; this.resize(); this.slow = 0; };
      if (this.avg > 1 / 50 && (!g || g > this.avg * 1000 * 0.55)) { const dn = { ultra: 'high', high: 'medium', medium: 'low' }[this.qName]; if (this.auto && dn) { this.autoQ = dn; this.setQuality(dn); } else if (this.scale > lo) set(Math.max(lo, this.scale - 0.12)); }
      else if (this.scale < max && this.ups < 8 && (g ? g < 7.5 && this.avg < 1 / 55 : this.avg < 1 / 80)) { this.ups++; set(Math.min(max, this.scale + 0.08)); }
    }

    resize() {
      const w = innerWidth, h = innerHeight, dpr = Math.min(window.devicePixelRatio || 1, 1.5) * this.scale;
      const W = Math.max(320, Math.round(w * dpr)), H = Math.max(180, Math.round(h * dpr)), Q = this.q;
      this.r.setPixelRatio(1); this.r.setSize(W, H, false);
      this.w = W; this.h = H; const as = W / H;
      this.cam.aspect = this.vmCam.aspect = as; this.cam.updateProjectionMatrix(); this.vmCam.updateProjectionMatrix();
      for (const k of ['rtW', 'rtV', 'rtA', 'rtA2', 'rtC', 'rtD']) if (this[k]) { if (this[k].depthTexture) this[k].depthTexture.dispose(); this[k].dispose(); this[k] = null; }
      if (this.rtT) this.rtT.forEach(t => t.dispose()); this.rtT = null; if (this.bloom) this.bloom.forEach(b => { b.d.dispose(); b.u.dispose(); });
      const hf = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false }, nd = Object.assign({ depthBuffer: false }, hf), rt = (a, b, o) => new THREE.WebGLRenderTarget(a, b, o || nd);
      const dt = new THREE.DepthTexture(W, H, THREE.UnsignedIntType); dt.minFilter = dt.magFilter = THREE.NearestFilter;
      this.rtW = rt(W, H, Object.assign({ samples: Q.ms, depthTexture: dt }, hf));
      this.rtV = rt(W, H, Object.assign({ samples: Q.vms, resolveDepthBuffer: false }, hf));
      this.rtC = rt(W, H); this.rtD = rt(W, H); if (Q.taa) { this.rtT = [rt(W, H), rt(W, H)]; this.ti = 0; }
      if (Q.ao || Q.vol) { this.hw = Math.ceil(W / 2); this.hh = Math.ceil(H / 2); const o = Object.assign({ format: THREE.RGFormat }, nd); this.rtA = rt(this.hw, this.hh, o); this.rtA2 = rt(this.hw, this.hh, o); }
      this.bloom = []; let bw = W, bh = H;
      for (let i = 0; i < 6; i++) { bw = Math.max(4, bw >> 1); bh = Math.max(4, bh >> 1); this.bloom.push({ d: rt(bw, bh), u: rt(bw, bh), w: bw, h: bh }); }
      this.cut = true;
    }

    _blit(mat, rt) { this.quad.material = mat; this.r.setRenderTarget(rt); this.r.render(this.quadScene, this.quadCam); }

    // Developer aid: R.gpuTimer(true) fills R.gpu with milliseconds per stage.
    gpuTimer(on) { this.gpu = on ? { total: 0 } : null; }
    _q(name) {
      const g = this.r.getContext(); if (this.tx === undefined) { this.tx = g.getExtension('EXT_disjoint_timer_query_webgl2'); this.tq = []; this.tc = null; } const x = this.tx; if (!x) return;
      if (this.tc) { g.endQuery(x.TIME_ELAPSED_EXT); this.tq.push(this.tc); this.tc = null; }
      if (name) { if (this.tq.length < 60) { this.tc = { q: g.createQuery(), n: name }; g.beginQuery(x.TIME_ELAPSED_EXT, this.tc.q); } return; }
      while (this.tq.length && g.getQueryParameter(this.tq[0].q, g.QUERY_RESULT_AVAILABLE)) {
        const t = this.tq.shift(), ms = g.getParameter(x.GPU_DISJOINT_EXT) ? -1 : g.getQueryParameter(t.q, g.QUERY_RESULT) / 1e6; g.deleteQuery(t.q); if (ms < 0 || ms > 400) continue;
        if (t.n === 'frame') this.gpuMs = this.gpuMs ? this.gpuMs * 0.9 + ms * 0.1 : ms; else if (this.gpu) { this.gpu[t.n] = this.gpu[t.n] ? this.gpu[t.n] * 0.9 + ms * 0.1 : ms; let s = 0; for (const k in this.gpu) if (k !== 'total') s += this.gpu[k]; this.gpu.total = this.gpuMs = s; }
      }
    }

    // Run every pass once so that nothing compiles later, whatever the quality level or effect.
    prewarm() {
      const r = this.r, rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }), rg = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, format: THREE.RGFormat, depthBuffer: false });
      this._vmShadows(); r.compile(this.scene, this.cam); r.compile(this.vmScene, this.vmCam);
      // Both scenes share one depth material. Its program is keyed by the scene's lights but only looked up when the kind of caster changes,
      // so without this pair (instanced, then plain) the weapon's shadow program could appear mid-fight.
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.05), new THREE.MeshBasicMaterial()), im = new THREE.InstancedMesh(m.geometry, m.material, 1); im.setMatrixAt(0, m.matrix); m.castShadow = im.castShadow = true;
      this.vmScene.add(im, m); for (let i = 0; i < 2; i++) { r.shadowMap.needsUpdate = true; r.setRenderTarget(rt); r.render(this.vmScene, this.vmCam); } this.vmScene.remove(im, m); im.dispose(); m.geometry.dispose(); m.material.dispose();
      for (const k of ['pAO', 'pBlur']) this._blit(this[k], rg); for (const k of ['pComb', 'pTAA', 'pLens', 'pDown', 'pUp', 'pLum']) this._blit(this[k], rt); this._blit(this.pFinal, null); rt.dispose(); rg.dispose(); r.setRenderTarget(null); this.lumReset = this.cut = true;
    }

    // The weapon and hands shadow themselves. Meshes come and go, so look for new ones now and then.
    _vmShadows() { this.vmScene.traverse(o => { if (o.isMesh && !o.userData.bwS) { o.userData.bwS = 1; const m = o.material; if (m && m.isMeshStandardMaterial && !m.transparent) o.castShadow = o.receiveShadow = true; } }); }

    render(dt, showVM) {
      const r = this.r, u = this.fx, Q = this.q, cam = this.cam, S = this.un, W = this.w, H = this.h, prof = this.gpu; r.info.reset(); this.frame++;
      GU.uTime.value += dt; if (prof) this._q('world'); else if (this.frame % 4 === 0) this._q('frame');
      for (const l of this.pl) if (l.userData.life > 0) { l.userData.life -= dt; l.intensity = l.userData.life > 0 ? l.userData.p * Math.pow(l.userData.life / l.userData.max, 1.4) : 0; }
      // ---- camera matrices. A cut (respawn, menu shot) must not blend with the old picture.
      cam.updateMatrixWorld(); const cp = this._b.setFromMatrixPosition(cam.matrixWorld), cut = this.cut || this.lumReset || cp.distanceToSquared(this._pp) > 9; this._pp.copy(cp); this.cut = false;
      this.pvp.copy(this.vp); this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); if (cut) this.pvp.copy(this.vp);
      const j = Q.taa ? JIT[this.frame % 16] : null; this.pj.copy(cam.projectionMatrix); this.pji.copy(cam.projectionMatrixInverse);
      if (j) { cam.projectionMatrix.elements[8] -= j[0] * 2 / W; cam.projectionMatrix.elements[9] -= j[1] * 2 / H; cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert(); S.uJit.value.set(j[0] / W, j[1] / H); } else S.uJit.value.set(0, 0);
      const jvp = this.pComb.uniforms.uVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); S.uInv.value.copy(jvp).invert(); S.uPrev.value.copy(this.pvp); S.uCam.value.copy(cp);
      const ty = Math.tan(cam.fov * Math.PI / 360); S.uTan.value.set(ty * cam.aspect, ty); S.uPx.value.set(1 / W, 1 / H); S.uN.value = cam.near; S.uF.value = cam.far; S.uPh.value = Q.taa ? this.frame % 16 * 0.618034 % 1 : 0;
      // ---- shadows and world
      this._cascade(); if (this.frame % Q.every === 0 || this.frame < 4 || cut) this.sun.shadow.needsUpdate = true; r.shadowMap.needsUpdate = true;
      r.setClearColor(0x000000, 1); r.setRenderTarget(this.rtW); r.clear(); r.render(this.scene, cam);
      cam.projectionMatrix.copy(this.pj); cam.projectionMatrixInverse.copy(this.pji); S.tDepth.value = this.rtW.depthTexture;
      if (prof) this._q('weapon');
      if (showVM) { if (this.frame % 24 === 1) this._vmShadows(); r.shadowMap.needsUpdate = true; r.setClearColor(0x000000, 0); r.setRenderTarget(this.rtV); r.clear(); r.render(this.vmScene, this.vmCam); }
      r.shadowMap.needsUpdate = false;
      // ---- occlusion and dust
      const sm = this.sun.shadow.map, vol = Q.vol && sm && sm.depthTexture ? Q.vol : 0;
      if (Q.ao || vol) {
        if (prof) this._q('ao+shafts'); const p = this.pAO.uniforms; p.uSl.value = Q.ao; p.uVol.value = vol; p.tSh.value = vol ? sm.depthTexture : null; p.uShM.value.copy(this.sun.shadow.matrix); this._blit(this.pAO, this.rtA);
        const b = this.pBlur.uniforms; b.tA.value = this.rtA.texture; b.uDir.value.set(1 / this.hw, 0); this._blit(this.pBlur, this.rtA2); b.tA.value = this.rtA2.texture; b.uDir.value.set(0, 1 / this.hh); this._blit(this.pBlur, this.rtA);
      }
      if (prof) this._q('combine');
      const c = this.pComb.uniforms; c.tC.value = this.rtW.texture; c.tAO.value = this.rtA ? this.rtA.texture : this.white; c.uAO.value = Q.ao ? 1 : 0; c.uVolK.value = vol ? 5.2 : 0; c.uSSR.value = Q.ssr; if (this.rtA) c.uHalf.value.set(this.hw, this.hh); this._blit(this.pComb, this.rtC);
      let src = this.rtC.texture;
      if (Q.taa) { if (prof) this._q('taa'); const a = this.rtT[this.ti], b = this.rtT[1 - this.ti], t = this.pTAA.uniforms; t.tC.value = src; t.tH.value = a.texture; t.uK.value = cut ? 1 : 0.075; this._blit(this.pTAA, b); this.ti = 1 - this.ti; src = b.texture; }
      // ---- lens
      if (prof) this._q('lens'); const M = this.pLens.uniforms; M.tC.value = src; M.tVM.value = showVM ? this.rtV.texture : this.none; M.uFxaa.value = Q.taa ? 0 : 1; M.uMB.value = this.mblur && dt > 0 && !cut ? (0.22 + 0.55 * u.blur) * Math.min(1, 0.0167 / dt) : 0; M.uDof.value = Q.dof ? Math.max(u.ads * 0.55, u.scope * 0.9) : 0; M.uAds.value = Q.dof && showVM ? BW.U.sat(u.ads * 1.6 - 0.6) : 0; M.uAsp.value = W / H; this._blit(this.pLens, this.rtD);
      // ---- bloom, exposure, grade
      if (prof) this._q('bloom+grade'); src = this.rtD.texture; let sw = W, sh = H; const D = this.pDown.uniforms, B = this.bloom;
      for (let i = 0; i < 6; i++) { const b = B[i]; D.tA.value = src; D.uPx.value.set(1 / sw, 1 / sh); D.uFirst.value = i === 0 ? 1 : 0; this._blit(this.pDown, b.d); src = b.d.texture; sw = b.w; sh = b.h; }
      const P = this.pUp.uniforms; let up = B[5].d.texture, uw = B[5].w, uh = B[5].h; for (let i = 4; i >= 0; i--) { const b = B[i]; P.tA.value = up; P.tB.value = b.d.texture; P.uPx.value.set(1 / uw, 1 / uh); P.uK.value = 0.66; this._blit(this.pUp, b.u); up = b.u.texture; uw = b.w; uh = b.h; }
      const la = this.rtL[this.lumI], lb = this.rtL[1 - this.lumI], lu = this.pLum.uniforms, s = this._a.copy(Z).multiplyScalar(500).add(cp), ez = cam.matrixWorldInverse.elements, vz = -(ez[2] * s.x + ez[6] * s.y + ez[10] * s.z + ez[14]); s.applyMatrix4(this.vp); lu.uSun.value.set(s.x * 0.5 + 0.5, s.y * 0.5 + 0.5, vz > 0 ? 1 : 0);
      lu.tA.value = B[4].d.texture; lu.tP.value = la.texture; lu.uK.value = this.lumReset ? 1 : 1 - Math.exp(-dt * 1.7); lu.uKs.value = this.lumReset ? 1 : 1 - Math.exp(-dt * 12); lu.uAsp.value = W / H; this.lumReset = false; this._blit(this.pLum, lb); this.lumI = 1 - this.lumI;
      const F = this.pFinal.uniforms; F.tC.value = this.rtD.texture; F.tB.value = up; F.tL.value = lb.texture; F.uT.value = this.frame % 512 * 0.137; F.uAspect.value = W / H; F.uSharp.value = Q.taa ? 0.72 : this.scale < 0.95 ? 0.55 : 0.30;
      F.uHurt.value = u.hurt; F.uLow.value = u.low; F.uFlash.value = u.flash; F.uAds.value = u.ads; F.uGray.value = u.gray;
      this._blit(this.pFinal, null); if (this.tx !== undefined) this._q();
    }
  }
  BW.Renderer = Renderer;
})(globalThis.BW = globalThis.BW || {});
