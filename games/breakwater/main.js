// Boot sequence, main loop, menu camera and glue between the HUD callbacks and the game.
(function (BW) {
  'use strict';
  const U = BW.U; const tick = () => new Promise(r => { let done = false; const f = () => { if (!done) { done = true; r(); } }; requestAnimationFrame(f); setTimeout(f, 40); });
  // slow dolly shots behind the menu: [from xyz, to xyz, look from, look to]
  const SHOTS = BW.SHOTS = [
    [[20, 3.4, -28], [12, 2.9, -28.6], [-8, 1.6, -18], [-13, 2, -19]], [[27, 7.5, 34], [20, 6.6, 33.4], [-4, 1.5, 20], [-8, 1.2, 15]], [[-14, 7.8, -9], [-7.5, 7.3, -9.8], [6, 1, -24], [11, 1.5, -26]],
    [[15.2, 2.1, 38.4], [18.6, 2.5, 38.3], [44, 4.2, 43], [48, 4.6, 42]], [[-55, 2.3, 9.5], [-51, 2.6, 8], [-22, 2.6, -5], [-21, 2.4, -6]], [[30, 2.0, -33.2], [22, 2.2, -33.4], [-14, 3.2, -32], [-16, 3.4, -32]], [[-18.2, 5.1, 8.2], [-15.4, 4.7, 8.6], [10, 1.2, -4], [13, 1.4, 0]], [[47.5, 3.0, -1.5], [44.5, 3.2, 1.5], [28, 2.2, 8], [25, 2.0, 10]]];

  async function boot() {
    const hud = BW.hud = new BW.HUD(); let done = 0; const step = async (label, fn, w) => { hud.loading(done, label); await tick(); const r = await fn(); done += w; hud.loading(done, label); return r; }; hud.show('loading');
    const canvas = document.getElementById('c'); let L, lay, R;
    await step('CHARTING THE HARBOUR', () => { L = BW.L = BW.buildLevel(); BW.world = L.world; lay = BW.layoutLightmap(L); }, 0.06);
    const jobs = BW.Tex.jobs(); for (const [n, fn] of jobs) await step('WEATHERING SURFACES', fn, 0.34 / jobs.length); BW.GU.uNoise.value = BW.Tex.noise;
    await step('READING THE LIGHT', () => BW.loadLight(lay), 0.06); R = BW.R = new BW.Renderer(canvas); R.choose(hud.settings.quality);
    await step('RAISING THE TOWN', () => { BW.buildLevelMesh(L, lay, R.scene); R.scene.add(BW.makeSky(60)); }, 0.12);
    await step('SETTING THE SUN', () => { const es = new THREE.Scene(); es.add(BW.makeSky(0)); const pm = new THREE.PMREMGenerator(R.r), env = pm.fromScene(es, 0.02, 0.1, 500); R.scene.environment = R.vmScene.environment = env.texture; if (R.setEnv) R.setEnv(env.texture); }, 0.04);
    await step('MAPPING THE LANES', () => { BW.nav = new BW.Nav(L.world); if (BW.aiPrepare) BW.aiPrepare(BW.nav, L.world); hud.setLevel(L); }, 0.05);
    await step('STRIPPING WEAPONS', () => { BW.vm = new BW.ViewModel(R); BW.vm.preload(); BW.vm.hideAll(); BW.vm.set('corvus'); }, 0.1);
    await step('LOADING ORDNANCE', () => { BW.FX = new BW.Effects(R, L.world); }, 0.06); const G = new BW.Game(R, L, BW.nav);
    await step('BRIEFING THE SQUAD', () => { if (BW.Soldier.prebuild) BW.Soldier.prebuild(); G.startAttract(); G.player.ghost(true); G.player.hideBody(); }, 0.08);
    await step('FINAL CHECKS', () => prewarm(R, G), 0.06);
    for (const id in BW.WEAPONS) await step('PHOTOGRAPHING THE ARMOURY', () => hud.setGunArt(id, gunArt(R, id)), 0.03 / 7); BW.vm.set('corvus'); art = null;
    applySettings(hud.settings); hud.setProfile(G.profile); wire(hud, G, R); hud.loading(1, 'READY'); await tick(); hud.show('menu'); loop(R, G, hud);
    // start.bat opens the page with ?fast and has already asked for the best chip there is
    if (R.weak && /Windows/.test(navigator.userAgent) && !/[?&]fast\b/.test(location.search)) hud.notice('Running on ' + R.gpuName + '. If this PC has a faster graphics chip, open the game with start.bat to use it.'); BW.ready = true; BW.readyAt = performance.now();
  }

  // Studio picture of the first-person gun model for the menus.
  let art = null; function gunArt(R, id) {
    const w = 1080, h = 380, k = 2, r = R.r, W = w * k, H = h * k; if (!art) {
      const S = new THREE.Scene(); S.environment = R.scene.environment; S.environmentIntensity = 0.75; const L = (c, i, x, y, z) => { const d = new THREE.DirectionalLight(c, i); d.position.set(x, y, z); S.add(d, d.target); }; L(0xfff0da, 4.2, 2, 3.2, -1.2); L(0x9cc4ff, 1.7, 3, 0.4, 2.6); L(0xffb070, 2.2, -0.5, -1.2, -2.4);
      const lut = new Float32Array(65536); for (let i = 0; i < 65536; i++) { const v = THREE.DataUtils.fromHalfFloat(i); lut[i] = v > 0 ? Math.min(v, 4) : 0; } const tm = new Uint8ClampedArray(4097); for (let i = 0; i <= 4096; i++) { let v = i / 1024; v = Math.min(1, v * (2.51 * v + 0.03) / (v * (2.43 * v + 0.59) + 0.14)); tm[i] = 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055); }
      art = { S, lut, tm, cam: new THREE.PerspectiveCamera(18, w / h, 0.05, 20), rt: new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 }), px: new Uint16Array(W * H * 4) };
    }
    const { S, lut, tm, cam, rt, px } = art, vm = BW.vm; vm.set(id); const m = vm.model(id).o, home = m.parent, box = new THREE.Box3(), c = new THREE.Vector3(), z = new THREE.Vector3(); S.add(m); S.updateMatrixWorld(true); m.traverse(o => { if (o.isMesh) { o.geometry.computeBoundingBox(); box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)); } }); box.getCenter(c); box.getSize(z);
    const d = Math.max(z.z * 1.06, z.y * w / h * (BW.WEAPONS[id].pistol ? 1.3 : 1.05)) / (2 * Math.tan(Math.PI / 20) * w / h) + 0.08, a = Math.PI / 2 + 0.36; cam.position.set(c.x + Math.sin(a) * d * 0.989, c.y + 0.149 * d, c.z + Math.cos(a) * d * 0.989); cam.lookAt(c); cam.updateMatrixWorld();
    const cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(); r.setRenderTarget(rt); r.setClearColor(0, 0); r.clear(); r.render(S, cam); r.readRenderTargetPixels(rt, 0, 0, W, H, px); r.setRenderTarget(null); r.setClearColor(cc, ca); home.add(m);
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'), im = g.createImageData(w, h), D = im.data; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = ((H - 1 - y * k) * W + x * k) * 4, o2 = o + 4, o3 = o - W * 4, o4 = o3 + 4; const al = lut[px[o + 3]] + lut[px[o2 + 3]] + lut[px[o3 + 3]] + lut[px[o4 + 3]]; if (al < 0.02) continue; const q = (y * w + x) * 4, s = 1024 / al; for (let i = 0; i < 3; i++) D[q + i] = tm[Math.min(4096, (lut[px[o + i]] + lut[px[o2 + i]] + lut[px[o3 + i]] + lut[px[o4 + i]]) * s | 0)]; D[q + 3] = Math.min(255, al * 63.75); }
    g.putImageData(im, 0, 0); return cv;
  }

  // Render once with everything visible so no shader has to compile mid-fight.
  function prewarm(R, G) {
    if (BW.FX.prewarm) BW.FX.prewarm(); if (R.prewarm) R.prewarm(); BW.vm.preload(); if (BW.vm.lens) BW.vm.lens.visible = true; const j = BW.FX.makeJet(), d = BW.FX.makeDrone(), n = ['frag', 'flash', 'smoke'].map(k => BW.FX.nadeMesh(k)), w = new THREE.Mesh(BW.gunModel('corvus').all, G.dropMat); w.castShadow = true; const all = [j, d, w, ...n]; all.forEach((o, i) => { o.position.set(-20 + i * 2, 8, 0); R.scene.add(o); });
    R.cam.position.set(-52, 3, 0); R.cam.rotation.set(0, -Math.PI / 2, 0); R.cam.updateMatrixWorld(); G.player.ghost(false); BW.vm.fire(0); for (const b of G.bots) { b.body.fire(); b.update(0.016); }
    // compile everything, hidden objects included, against the render targets they are drawn into
    R.r.setRenderTarget(R.rtW); R.r.compile(R.scene, R.cam); R.r.setRenderTarget(R.rtV); R.r.compile(R.vmScene, R.vmCam); R.r.setRenderTarget(null);
    for (let i = 0; i < 3; i++) { BW.vm.update(0.016, G.player.st, R.cam); BW.FX.update(0.016, R.cam); R.render(0.016, true); } G.player.ghost(true); R.render(0.016, true); G.player.hideBody(); all.forEach(o => R.scene.remove(o)); BW.FX.clear(); BW.vm.hideAll(); BW.vm.set('corvus');
  }

  function applySettings(s) { BW.R.choose(s.quality); BW.R.mblur = !!s.mblur; BW.A.set({ master: s.master, sfx: s.sfx, music: s.music, voice: s.voice }); if (BW.R.pFinal && BW.R.pFinal.uniforms.uBright) BW.R.pFinal.uniforms.uBright.value = s.bright; BW.FX.bloodOn = s.blood; }

  function wire(hud, G, R) {
    const audio = () => { BW.A.init(); }; const first = () => { audio(); if (hud.screen === 'menu') BW.A.music('menu'); removeEventListener('pointerdown', first); removeEventListener('keydown', first); }; addEventListener('pointerdown', first); addEventListener('keydown', first);
    const pause = () => { if (!G.playing || G.state === 'over' || BW.paused) return; BW.paused = true; hud.show('pause'); }; G.inp.onLost = () => { if (hud.screen === 'game' || hud.screen === 'death') { BW.wasDeath = hud.screen === 'death'; pause(); } };
    const resume = () => { BW.paused = false; hud.show(BW.wasDeath && !G.player.alive ? 'death' : 'game'); BW.wasDeath = false; G.inp.capture(); };
    hud.on = { start: o => { audio(); BW.paused = false; G.start(o); }, resume, restart: () => { BW.paused = false; G.start(G.opt); }, quit: () => { BW.paused = false; G.quit(); }, loadout: id => { G.player.loadout = id; if (G.opt) G.opt.loadout = id; }, settings: applySettings, respawn: () => G.tryRespawn() };
    addEventListener('keydown', e => { if (e.code === 'KeyP' && G.inp.on) G.inp.lost(); }); addEventListener('beforeunload', e => { if (G.playing && G.inp.k.ControlLeft) { e.preventDefault(); e.returnValue = ''; } });
  }

  function menuCam(G, R, dt) {
    G.camT -= dt; if (G.camT <= 0) { G.camI = (G.camI + 1) % SHOTS.length; G.camT = G.camD = 11; R.lumReset = true; } const s = SHOTS[G.camI], k = 1 - G.camT / G.camD, m = (a, b, i) => U.lerp(a[i], b[i], k), c = R.cam, x = m(s[0], s[1], 0), y = m(s[0], s[1], 1), z = m(s[0], s[1], 2), dx = m(s[2], s[3], 0) - x, dy = m(s[2], s[3], 1) - y, dz = m(s[2], s[3], 2) - z;
    c.position.set(x, y, z); c.rotation.set(Math.atan2(dy, Math.hypot(dx, dz)), Math.atan2(-dx, -dz), 0); if (Math.abs(c.fov - 52) > 0.01) { c.fov = 52; c.updateProjectionMatrix(); } c.updateMatrixWorld(); const f = R.fx; f.ads = f.scope = f.blur = f.hurt = f.low = f.flash = f.gray = 0;
  }

  function loop(R, G, hud) {
    let last = performance.now(), fps = 60, errs = 0; const frame = now => {
      requestAnimationFrame(frame); let dt = (now - last) / 1000; last = now; if (dt <= 0) return; if (dt < 0.25) { fps += (1 / dt - fps) * 0.05; if (!document.hidden) R.adapt(dt); } dt = Math.min(dt, 0.05); G.S.fps = fps;
      try {
        const menu = hud.screen === 'menu' || (hud.screen === 'end' && G.rtime - (G.endT || 0) > 0.1 && !G.playing);
        if (BW.paused) { BW.A.update(dt); } else { G.update(dt); if (menu && G.attract) menuCam(G, R, dt); else if (hud.screen === 'end') { const c = R.cam; c.rotation.y += dt * 0.02; c.updateMatrixWorld(); } }
        hud.update(dt, G.S, R.cam); R.render(BW.paused ? 0 : dt * G.scale, G.playing && G.player.alive && !G.player.scoped);
      } catch (e) { if (errs++ < 5) console.error(e.stack || e); }
    }; requestAnimationFrame(frame);
  }
  addEventListener('DOMContentLoaded', () => boot().catch(e => { console.error('FATAL ' + (e.stack || e)); const d = document.createElement('div'); d.style.cssText = 'position:fixed;inset:0;z-index:99;display:grid;place-items:center;background:#0b0d10;color:#ffb545;font:16px/1.6 system-ui;text-align:center;padding:40px'; d.textContent = 'Breakwater could not start: ' + (e.message || e) + '. A browser with WebGL 2 and hardware acceleration is required.'; document.body.appendChild(d); BW.ready = true; }));
})(globalThis.BW = globalThis.BW || {});
