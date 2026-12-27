// Input handling and the first-person player: movement, weapons, grenades, health and camera.
(function (BW) {
  'use strict';
  const U = BW.U, D2R = Math.PI / 180, F = BW.F, PI = Math.PI;

  // ------------------------------------------------------------------ input
  class Input {
    constructor(el) {
      this.el = el; this.k = Object.create(null); this.hit = Object.create(null); this.mx = this.my = this.wheel = 0; this.lmb = this.rmb = false; this.lHit = this.rHit = false;
      this.on = false; this.locked = false; this.free = false; this.onLost = null; this.edge = 0; this.tryId = 0;
      addEventListener('keydown', e => {
        if (!this.on) return; if (e.code !== 'F5' && e.code !== 'F11' && e.code !== 'F12') e.preventDefault();
        if (!e.repeat) { this.k[e.code] = true; this.hit[e.code] = true; } if (e.code === 'Escape') this.lost();
      });
      addEventListener('keyup', e => { this.k[e.code] = false; });
      addEventListener('mousedown', e => { if (!this.on) return; if (e.button === 0) { this.lmb = true; this.lHit = true; } if (e.button === 2) { this.rmb = true; this.rHit = true; } if (this.free && !this.locked) this._ask(); });
      addEventListener('mouseup', e => { if (e.button === 0) this.lmb = false; if (e.button === 2) this.rmb = false; });
      addEventListener('contextmenu', e => { if (this.on) e.preventDefault(); });
      addEventListener('wheel', e => { if (this.on) this.wheel += Math.sign(e.deltaY); }, { passive: true });
      addEventListener('mousemove', e => {
        if (!this.on || !(this.locked || this.free)) return; let x = e.movementX || 0, y = e.movementY || 0; if (Math.abs(x) > 500 || Math.abs(y) > 500) return; // browsers sometimes report bogus jumps
        this.mx += x; this.my += y; this.edge = this.locked ? 0 : e.clientX < 12 ? -1 : e.clientX > innerWidth - 12 ? 1 : 0;
      });
      addEventListener('blur', () => { this.clear(); if (this.on) this.lost(); });
      document.addEventListener('pointerlockchange', () => { const l = document.pointerLockElement === this.el; if (this.locked && !l && this.on) { this.locked = false; this.lost(); } this.locked = l; if (l) this.free = false; });
      document.addEventListener('visibilitychange', () => { if (document.hidden && this.on) this.lost(); });
    }
    clear() { this.k = Object.create(null); this.hit = Object.create(null); this.lmb = this.rmb = this.lHit = this.rHit = false; this.mx = this.my = this.wheel = 0; }
    lost() { if (!this.on) return; const cb = this.onLost; this.release(); if (cb) cb(); }
    capture() { this.clear(); this.on = true; this.free = false; this._ask(); }
    // Browsers refuse a new lock for about a second after Escape, so retry before falling back to unlocked mouse look.
    _ask() {
      const id = ++this.tryId, t0 = performance.now(); let raw = true;
      const go = () => {
        if (id !== this.tryId || !this.on || this.locked) return; let p; const fail = () => { raw = false; if (id !== this.tryId || !this.on || this.locked) return; if (performance.now() - t0 < 1900) setTimeout(go, 160); else this.free = true; };
        try { p = raw ? this.el.requestPointerLock({ unadjustedMovement: true }) : this.el.requestPointerLock(); if (p && p.catch) p.catch(fail); else setTimeout(() => { if (!this.locked) fail(); }, 200); } catch (e) { fail(); }
      };
      go(); setTimeout(() => { if (id === this.tryId && this.on && !this.locked) this.free = true; }, 700);
    }
    release() { this.on = false; this.free = false; this.tryId++; this.clear(); if (document.pointerLockElement) document.exitPointerLock(); }
    end() { this.hit = Object.create(null); this.lHit = this.rHit = false; this.mx = this.my = this.wheel = 0; }
  }
  BW.Input = Input;

  // ------------------------------------------------------------------ player
  const STAND = 1.8, EYE = 1.66, CROUCH = 1.2, EYEC = 1.06, SLIDE = 0.95, EYES = 0.78, STEP = 0.45, GRAV = 15.5;
  const RUN = 5.0, SPRINT = 6.9, TAC = 8.1, CROUCHV = 2.7;

  class Player {
    constructor(G) {
      this.G = G; this.id = 0; this.name = 'YOU'; this.team = 0; this.isPlayer = true; this.kind = 'player'; this.r = 0.34; this.h = STAND; this.eye = EYE; this.maxHp = 100;
      this.x = this.y = this.z = this.vx = this.vy = this.vz = this.yaw = this.pitch = 0; this.grounded = true; this.alive = false; this.hp = 0; this.wep = 'corvus'; this.loadout = 'assault';
      this.kills = this.deaths = this.assists = this.score = this.streak = 0; this.stats = null; this.inv = []; this.cur = 0; this.body = null; this.dir = new THREE.Vector3(); this.cp = new THREE.Vector3(); this.hitBuf = { t: 0, nx: 0, ny: 0, nz: 0, col: null, x: 0, y: 0, z: 0 };
      this.st = { ads: 0, sprint: false, tac: false, slide: false, crouch: false, air: false, speed: 0, phase: 0, reload: null, melee: 0, throwP: -1, throwKind: 'frag', cooking: false, cookT: 0, lower: 0, strafe: 0, inspect: 0, tablet: 0, scope: 0 };
      this.rl = { p: 0, empty: false, kind: 'mag', shellP: 0, blend: 0 }; this._pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, twist: 0, vx: 0, vz: 0, crouch: 0, aim: 1, reload: -1, air: false, sprint: false, throwP: -1, melee: 0 };
      this.wipe();
    }
    wipe() {
      this.crouch = false; this.sprinting = false; this.tac = false; this.tacT = 0; this.sliding = 0; this.mant = null; this.ads = 0; this.adsHeld = false; this.sprintOut = 0; this.nextShot = 0; this.reloading = false; this.swapT = 0; this.swapTo = -1; this.meleeT = 0; this.meleeHit = true;
      this.cook = null; this.throwT = -1; this.thrown = true; this.bloom = 0; this.recT = this.rec = this.recYT = this.recY = 0; this.punchP = this.punchR = this.punchPv = this.punchRv = 0; this.shots = 0; this.lastShot = -99; this.lastHurt = -99; this.stepD = 0; this.phase = 0; this.stepOff = 0; this.landT = 0; this.landV = 0; this.breath = 1; this.scopeT = 0; this.blind = 0; this.blindMax = 1; this.hurtFx = 0; this.trauma = 0; this.lowA = 0; this.dmgBy = null; this.coyote = 0; this.jumpBuf = 0; this.roll = 0; this.fovK = 0; this.lastW = -9; this.stamina = 1; this.inspect = -1; this.tablet = 0; this.semiBuf = 0; this.triggerUp = true; this.healSnd = false; this.death = null; this.aimAt = -1; this.aimName = ''; this.spawnProt = 0;
    }
    giveLoadout(id) {
      const l = BW.LOADOUTS.find(q => q.id === id) || BW.LOADOUTS[0]; this.loadout = l.id; const mk = w => ({ id: w, ammo: BW.WEAPONS[w].mag, res: BW.WEAPONS[w].res }); this.inv = [mk(l.prim), mk(l.sec)]; this.cur = 0; this.wep = l.prim; this.frags = 2; this.tacs = 2; this.tacKind = l.id === 'marksman' || l.id === 'heavy' ? 'smoke' : 'flash'; BW.vm.set(this.wep);
    }
    spawn(p, loadout) {
      this.wipe(); this.x = p.x; this.z = p.z; this.y = p.y !== undefined ? p.y : this.G.world.ground(p.x, p.z, 0.3, 4); this.yaw = p.yaw; this.pitch = 0; this.vx = this.vy = this.vz = 0; this.grounded = true; this.h = STAND; this.eye = EYE; this.hp = this.maxHp; this.alive = true; this.streak = 0; this.spawnProt = 2.2;
      this.giveLoadout(loadout || this.loadout); this.ghost(true); this.body.setGun(this.wep); BW.A.gun('draw', this.wep, this.x, this.y + 1.4, this.z, true); BW.A.low(0);
    }
    // The player's own body is invisible but still casts a shadow and takes hits; on death it becomes a visible ragdoll.
    ghost(on) {
      if (!this.body) { this.body = new BW.Soldier(this.G.R.scene, 0, 1); this.body.setGun('corvus'); } if (on && this.body.rag) this.body.endRagdoll();
      this.body.group.traverse(o => { if (o.isMesh && o.material) for (const m of [].concat(o.material)) { if (m === BW._pFlashMat) continue; m.colorWrite = !on; m.depthWrite = !on; } }); this.body.group.visible = true;
    }
    hideBody() { if (this.body) { this.body.group.visible = false; } }
    get w() { return BW.WEAPONS[this.wep]; }
    get slot() { return this.inv[this.cur]; }
    muzzle() { return BW.vm.muzzleW; }

    // ---------------------------------------------------------------- frame
    update(dt, inp, set) {
      const G = this.G, st = this.st; if (!this.alive) return this._dead(dt); const w = this.w, k = inp.k, frozen = G.state === 'pre'; this.spawnProt = Math.max(0, this.spawnProt - dt); this.blind = Math.max(0, this.blind - dt);
      // ---- look
      const hip = this.hipFov = 2 * Math.atan(Math.tan(set.fov * D2R / 2) * 0.75) / D2R, adsF = w.fov * Math.sqrt(hip / 64.4), z = Math.tan(BW.R.cam.fov * D2R / 2) / Math.tan(hip * D2R / 2), sens = 0.0021 * set.sens * U.lerp(1, set.adsSens, this.ads) * z;
      let mx = inp.mx, my = inp.my * (set.invertY ? -1 : 1); if (inp.edge) mx += inp.edge * 900 * dt; const dy = -my * sens; this.yaw -= mx * sens;
      if (dy < 0 && this.recT > 0) { const use = Math.min(this.recT, -dy); this.recT -= use; this.rec = Math.max(0, this.rec - use); this.pitch += dy + use; } else this.pitch += dy; this.pitch = U.clamp(this.pitch, -1.5, 1.5); BW.vm.addMouse(mx * sens, my * sens);
      // ---- intents
      let ix = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0), iz = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0); if (frozen) ix = iz = 0; const il = Math.hypot(ix, iz) || 1; ix /= il; iz /= il;
      if (set.toggleAds) { if (inp.rHit) this.adsHeld = !this.adsHeld; } else this.adsHeld = inp.rmb;
      if (inp.hit.KeyW && G.time - this.lastW < 0.28 && this.grounded) this.wantTac = true; if (inp.hit.KeyW) this.lastW = G.time; if (inp.hit.ShiftLeft) { if (G.time - (this.lastSh || -9) < 0.32) this.wantTac = true; this.lastSh = G.time; }
      if (inp.hit.KeyC && !frozen) { if (this.sprinting && this.grounded && this.sliding <= 0 && Math.hypot(this.vx, this.vz) > 5.4) this._slide(ix, iz); else if (this.sliding > 0) { this.sliding = 0; this.crouch = false; } else this.crouch = !this.crouch; }
      const busyHands = this.meleeT > 0 || this.throwT >= 0 || !!this.cook || this.swapT > 0;
      const canSpr = iz > 0.6 && !this.crouch && this.sliding <= 0 && !this.adsHeld && !(inp.lmb && !busyHands) && this.grounded | this.sprinting && !this.mant; this.sprinting = !!((k.ShiftLeft || this.sprinting && this.wantTac && k.KeyW || set.autoSprint) && canSpr) && this.stamina > 0;
      if (k.ShiftLeft && this.crouch && iz > 0.6 && !this.adsHeld && inp.hit.ShiftLeft && this._canStand()) this.crouch = false; if (!this.sprinting) this.wantTac = false; this.tac = this.sprinting && this.wantTac && this.tacT < 3.2 && !this.reloading; this.tacT = this.tac ? this.tacT + dt : Math.max(0, this.tacT - dt * 0.6); if (this.tacT >= 3.2) this.wantTac = false;
      this.sprintOut = this.sprinting ? Math.min(1, this.sprintOut + dt * 6) : Math.max(0, this.sprintOut - dt / (w.pistol || w.snd === 'smg' ? 0.13 : 0.19));
      // ---- movement
      if (inp.hit.Space && !frozen) this.jumpBuf = 0.14; this.jumpBuf -= dt; this.coyote = this.grounded ? 0.1 : this.coyote - dt; const pY = this.y, wasG = this.grounded;
      if (this.mant) this._mantle(dt); else {
        const sn = Math.sin(this.yaw), cs = Math.cos(this.yaw), wx = -sn * iz + cs * ix, wz = -cs * iz - sn * ix; let sp = this.crouch ? CROUCHV : this.tac ? TAC : this.sprinting ? SPRINT : RUN; sp *= w.move; if (iz < -0.1) sp *= 0.82; if (!this.sprinting) sp *= U.lerp(1, w.mode === 'bolt' ? 0.5 : w.cls === 'LIGHT MACHINE GUN' ? 0.5 : 0.68, this.ads); if (this.reloading) sp *= 0.94;
        if (this.sliding > 0) { this.sliding -= dt; const f = Math.exp(-dt * 1.35); this.vx *= f; this.vz *= f; this.vx += wx * dt * 4; this.vz += wz * dt * 4; if (this.sliding <= 0 || Math.hypot(this.vx, this.vz) < 2.6) { this.sliding = 0; this.crouch = !k.ShiftLeft || !this._canStand(); } }
        else { const ac = this.grounded ? (il > 0 && (ix || iz) ? 62 : 48) : 13; const tx = wx * sp, tz = wz * sp; if (this.grounded || ix || iz) { const ddx = tx - this.vx, ddz = tz - this.vz, dl = Math.hypot(ddx, ddz), m = Math.min(dl, ac * dt); if (dl > 1e-5) { this.vx += ddx / dl * m; this.vz += ddz / dl * m; } } }
        if (this.jumpBuf > 0) { if (iz > 0.2 && this._tryMantle()) this.jumpBuf = 0; else if (this.coyote > 0 && (!this.crouch || this._canStand())) { this.jumpBuf = 0; this.coyote = 0; if (this.sliding > 0) { this.sliding = 0; } this.crouch = false; this.vy = 5.35; this.grounded = false; BW.A.step(this._surf(), this.x, this.y, this.z, true, 'jump'); } }
        else if (!this.grounded && k.Space && iz > 0.2 && this.vy < 2.5) this._tryMantle();
        if (!this.mant) { this.vy -= GRAV * dt; if (this.grounded && this.vy < 0) this.vy = 0; this.landed = false; G.world.moveBody(this, dt, STEP); if (this.landed && !wasG) this._land(this.landSpeed || 0); }
      }
      if (this.grounded && wasG && !this.mant) { const d = this.y - pY; if (Math.abs(d) > 0.015 && Math.abs(d) < 0.6) this.stepOff = U.clamp(this.stepOff - d, -0.5, 0.5); } this.stepOff = U.damp(this.stepOff, 0, 15, dt); this._bounds();
      const sld = this.sliding > 0, th = sld ? SLIDE : this.crouch ? CROUCH : STAND, te = sld ? EYES : this.crouch ? EYEC : EYE; if (th > this.h && !this._canStand()) { this.crouch = true; } else this.h = th; this.eye = U.damp(this.eye, te, th < this.h ? 16 : 12, dt);
      // ---- steps
      const spd = Math.hypot(this.vx, this.vz); if (this.grounded && !sld && spd > 0.6) { const stride = this.sprinting ? 2.35 : this.crouch ? 1.25 : 1.75; this.stepD += spd * dt; this.phase += spd * dt / stride * PI; if (this.stepD > stride) { this.stepD = 0; const s = this._surf(), kd = this.sprinting ? 'run' : this.crouch ? 'crouch' : 'walk'; BW.A.step(s, this.x, this.y, this.z, true, kd); if (!this.crouch) { G.noise(this.x, this.y + 0.3, this.z, this.sprinting ? 15 : 9, this, 'step'); if (this.sprinting) BW.FX.step(this.x, this.y, this.z, s, 0.6); } } } if (sld && Math.random() < dt * 40) BW.FX.slideDust(this.x, this.y, this.z, this.vx, this.vz);
      // ---- actions
      this._weapon(dt, inp, frozen); this._throwables(dt, inp, frozen);
      if (inp.hit.KeyV && !frozen && this.meleeT <= 0 && this.throwT < 0 && !this.cook) { this.meleeT = 1; this.meleeHit = false; this.reloading = false; this.inspect = -1; BW.A.melee('swing'); } if (this.meleeT > 0) { this.meleeT -= dt / 0.62; if (!this.meleeHit && this.meleeT < 0.76) { this.meleeHit = true; G.melee(this); } }
      if (inp.hit.KeyI && !busyHands && !this.reloading && this.ads < 0.1) this.inspect = 0; if (this.inspect >= 0) { this.inspect += dt / 3.2; if (this.inspect >= 1 || this.adsHeld || inp.lmb || this.sprinting) this.inspect = -1; }
      if (inp.hit.KeyF) G.interact(this); if (inp.hit.Digit3) G.useStreak(0); if (inp.hit.Digit4) G.useStreak(1); if (inp.hit.Digit5) G.useStreak(2); this.tablet = Math.max(0, this.tablet - dt);
      // ---- health
      if (this.hp < this.maxHp && G.time - this.lastHurt > (G.mode === 'survival' ? 3.8 : 4.6)) { this.hp = Math.min(this.maxHp, this.hp + dt * 34); if (this.hp >= this.maxHp) this.dmgBy = null; } const lo = U.sat(1 - this.hp / 48); this.lowA = U.damp(this.lowA, lo, 5, dt); BW.A.low(this.lowA);
      this._camera(dt, set, hip, adsF, spd, ix); this._bodyPose(dt); if ((this._aimF = (this._aimF || 0) + 1) % 3 === 0) this._aimProbe();
    }
    _surf() { const c = this.G.world.groundCol; return c && c.surf || 'concrete'; }
    _canStand() { return this.G.world.ceiling(this.x, this.z, this.r * 0.8, this.y + 0.9) - this.y > STAND + 0.02; }
    _bounds() { this.x = U.clamp(this.x, -60.5, 60.5); this.z = U.clamp(this.z, -41.5, 40.6); if (this.y < -3) this.G.damage(this, 999, null, { wep: 'fall', x: this.x, y: this.y, z: this.z }); }
    _slide(ix, iz) { this.sliding = 0.82; this.crouch = false; const l = Math.hypot(this.vx, this.vz) || 1, v = Math.max(9.4, l * 1.18); this.vx = this.vx / l * v; this.vz = this.vz / l * v; BW.A.step(this._surf(), this.x, this.y, this.z, true, 'slide'); this.G.noise(this.x, this.y, this.z, 14, this, 'step'); }
    _land(v) { BW.vm.land(v); this.landV -= Math.min(1.1, v / 9); BW.A.step(this._surf(), this.x, this.y, this.z, true, 'land'); BW.FX.step(this.x, this.y, this.z, this._surf(), 1); this.G.noise(this.x, this.y, this.z, 12, this, 'step'); if (v > 11.5) this.G.damage(this, (v - 11.5) * 14, null, { wep: 'fall', x: this.x, y: this.y, z: this.z }); }

    // ---------------------------------------------------------------- mantle
    _tryMantle() {
      const W = this.G.world, fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw), y = this.y; let best = null;
      for (const d of [0.62, 0.9]) { const ax = this.x + fx * d, az = this.z + fz * d, top = W.ground(ax, az, 0.16, y + 2.15); if (top < y + (this.grounded ? 0.55 : 0.25)) continue; if (!W.raycast(this.x, top - 0.08, this.z, fx, 0, fz, d + 0.2, F.MOVE, this.hitBuf) && !W.raycast(this.x, top - 0.3, this.z, fx, 0, fz, d + 0.2, F.MOVE, this.hitBuf)) continue; const c = W.ceiling(ax, az, 0.28, top + 0.05) - top; if (c < 1.25) continue; if (W.ceiling(this.x, this.z, 0.25, y + this.h - 0.1) < top + 0.9) continue; const p = { x: ax + fx * 0.1, z: az + fz * 0.1 }; W.pushOut(p, 0.3, top + 0.1, top + 1.2); if (Math.hypot(p.x - ax, p.z - az) > 0.5) continue; best = { x: p.x, z: p.z, y: top, low: c < STAND + 0.05 }; break; }
      if (!best) return false; const h = best.y - y; this.mant = { t: 0, d: 0.20 + h * 0.15, x0: this.x, y0: y, z0: this.z, x1: best.x, y1: best.y, z1: best.z, h }; if (best.low) { this.crouch = true; } this.sliding = 0; this.reloading = false; BW.A.step(this._surf(), this.x, this.y, this.z, true, 'mantle'); return true;
    }
    _mantle(dt) { const m = this.mant; m.t += dt / m.d; const t = Math.min(1, m.t), up = U.easeOut(U.sat(t / 0.72)), fw = U.ease(U.sat((t - 0.38) / 0.62)); this.x = U.lerp(m.x0, m.x1, fw); this.z = U.lerp(m.z0, m.z1, fw); this.y = U.lerp(m.y0, m.y1, up); if (t >= 1) { this.mant = null; this.grounded = true; this.vy = 0; const s = 3.2; this.vx = -Math.sin(this.yaw) * s; this.vz = -Math.cos(this.yaw) * s; this.landV -= 0.35; } }

    // ---------------------------------------------------------------- weapons
    startReload() { const s = this.slot, w = this.w; if (this.reloading || s.ammo >= w.mag || s.res <= 0 || this.swapT > 0) return false; this.reloading = true; const r = this.rl; r.p = 0; r.empty = s.ammo === 0; r.kind = w.shells ? 'shell' : 'mag'; r.shellP = 0; r.blend = 0; r.stop = false; r.done = false; r.ev = 0; this.inspect = -1; return true; }
    swap(i) { if (i === this.cur && this.swapT <= 0 || !this.inv[i] || this.swapTo === i) return; this.swapTo = i; this.swapT = 0.20; this.reloading = false; this.inspect = -1; }
    _weapon(dt, inp, frozen) {
      const G = this.G, st = this.st, s = this.slot, w = this.w; if (inp.hit.Digit1) this.swap(0); if (inp.hit.Digit2) this.swap(1); if (inp.wheel) this.swap(1 - this.cur); if (inp.hit.KeyR && this.throwT < 0) this.startReload();
      if (this.swapT > 0) { this.swapT -= dt; st.lower = 1 - U.sat(this.swapT / 0.2); if (this.swapT <= 0) { this.cur = this.swapTo; this.swapTo = -1; this.wep = this.slot.id; BW.vm.set(this.wep); BW.vm.slideLock = this.slot.ammo === 0 && !!this.w.pistol; this.body.setGun(this.wep); this.nextShot = G.time + (this.w.pistol ? 0.24 : 0.38); st.lower = 0; BW.A.gun('draw', this.wep, this.x, this.y + 1.4, this.z, true); } }
      const mp = this.mant ? Math.sin(Math.min(1, this.mant.t) * PI) : 0; if (this.swapT <= 0) st.lower = U.damp(st.lower, mp, 16, dt);
      // reload
      if (this.reloading) {
        const r = this.rl, A = (p) => BW.A.gun(p, this.wep, this.x, this.y + 1.4, this.z, true);
        if (r.kind === 'shell') {
          if (!r.done) { r.blend = Math.min(1, r.blend + dt / 0.22); if (r.blend >= 1 || r.shellP > 0) { r.shellP += dt / w.reload; if (r.shellP >= 0.5 && !r.ev) { r.ev = 1; A('shell'); s.ammo++; s.res--; } if (r.shellP >= 1) { r.shellP = 0; r.ev = 0; if (s.ammo >= w.mag || s.res <= 0 || r.stop) { r.done = true; if (r.empty) { BW.vm.boltT = 0.2; A('pump'); this.nextShot = G.time + 0.4; } } } } } else { r.blend -= dt / 0.2; if (r.blend <= 0) this.reloading = false; }
          if (inp.lHit && s.ammo > 0) r.stop = true;
        } else {
          const T = r.empty ? w.empty : w.reload, p0 = r.p; r.p += dt / T; const x = q => p0 < q && r.p >= q; if (x(0.20)) A('magout'); if (x(0.60)) A('magin'); if (r.empty && x(0.85)) A('bolt');
          if (x(0.76)) { const n = Math.min(w.mag - s.ammo, s.res); s.ammo += n; s.res -= n; } if (r.p >= 1) { this.reloading = false; BW.vm.slideLock = 0; }
        }
        if (this.sprinting && this.tac) this.reloading = false;
      }
      // aim
      const hands = this.meleeT <= 0 && this.throwT < 0 && !this.cook && !this.mant && this.swapT <= 0; const want = this.adsHeld && hands && !(this.reloading && this.rl.kind !== 'shell') && !frozen && BW.vm.equip > 0.6; if (want && !this.wasAds) BW.A.gun('ads', this.wep, this.x, this.y + 1.4, this.z, true); this.wasAds = want; this.ads = U.clamp(this.ads + (want ? dt / w.ads : -dt / (w.ads * 0.8)), 0, 1); if (want) this.sprintOut = Math.min(this.sprintOut, 0.6);
      // fire
      if (inp.lHit) this.semiBuf = 0.16; this.semiBuf -= dt; if (!inp.lmb) { this.triggerUp = true; if (G.time - this.lastShot > 0.12) this.shots = 0; }
      const auto = w.mode === 'auto', wantF = auto ? inp.lmb || this.semiBuf > 0 : this.semiBuf > 0; const canF = hands && !frozen && this.sprintOut < 0.35 && BW.vm.equip > 0.75 && !(this.reloading && !(this.rl.kind === 'shell' && s.ammo > 0 && false));
      if (wantF && !frozen) {
        if (s.ammo <= 0) { if (this.semiBuf > 0 && !this.reloading) { this.semiBuf = 0; if (s.res > 0) this.startReload(); else { BW.A.gun('empty', this.wep, this.x, this.y + 1.4, this.z, true); const o = this.inv[1 - this.cur]; if (o && o.ammo + o.res > 0) this.swap(1 - this.cur); } } } else if (canF && !this.reloading && G.time >= this.nextShot) {
          if (this.nextShot < G.time - 0.05) this.nextShot = G.time; let n = 0; while (this.nextShot <= G.time && s.ammo > 0 && n++ < 3) { this._shoot(w, s); this.nextShot += 60 / w.rpm; if (!auto) { this.semiBuf = 0; break; } } this.triggerUp = false;
        }
      } else if (s.ammo <= 0 && s.res > 0 && !this.reloading && hands && G.time - this.lastShot > 0.35 && !this.sprinting) this.startReload();
      // recoil recovery and bloom
      const idle = G.time - this.lastShot; this.bloom = Math.max(0, this.bloom - dt * (idle > 0.12 ? 6 : 1.2)); if (idle > 0.09) { this.recT = U.damp(this.recT, 0, 7.5, dt); this.recYT = U.damp(this.recYT, 0, 6, dt); } this.rec = U.damp(this.rec, this.recT, 34, dt); this.recY = U.damp(this.recY, this.recYT, 34, dt);
      const mv = Math.hypot(this.vx, this.vz), hipS = w.sp[0] * (1 + mv / 6 * 0.45 + (this.grounded ? 0 : 0.8)) * (this.crouch && mv < 1 ? 0.72 : 1) + this.bloom, adsS = w.sp[1] * (1 + mv / 6 * 0.6 + (this.grounded ? 0 : 3)) + this.bloom * 0.05; this.spread = U.lerp(hipS, adsS, Math.pow(this.ads, 1.6)); if (this.sliding > 0) this.spread *= 1.15;
    }
    _shoot(w, s) {
      const G = this.G; s.ammo--; this.lastShot = G.time; this.shots++; this.stats.shots++; this.spawnProt = 0; this.inspect = -1; BW.vm.fire(this.ads); if (s.ammo === 0 && (w.pistol || w.mode === 'auto')) BW.vm.slideLock = w.pistol ? 1 : 0;
      const cam = BW.R.cam, sp = this.spread * D2R, a = Math.random() * PI * 2, r = w.pellets ? 0 : Math.sqrt(Math.random()) * sp, d = this.dir.set(Math.cos(a) * Math.tan(r), Math.sin(a) * Math.tan(r), -1).normalize().applyQuaternion(cam.quaternion); this.pelletSpread = U.lerp(w.sp[0], w.sp[1], this.ads);
      G.fire(this, cam.position.x, cam.position.y, cam.position.z, d.x, d.y, d.z);
      const rk = (this.crouch ? 0.82 : 1) * (this.shots === 1 ? w.rec[2] : 1) * U.lerp(1.12, 1, this.ads), v = w.rec[0] * D2R * rk * U.rand(0.85, 1.15), pat = Math.sin(this.shots * 0.55 + (w.rpm % 7)) * 0.7 + U.rand(-0.8, 0.8); this.recT = Math.min(this.recT + v, 0.30); this.pitch = Math.min(1.5, this.pitch + v * 0.32); this.recYT += w.rec[1] * D2R * pat * rk; this.yaw += w.rec[1] * D2R * pat * 0.35 * rk; this.bloom = Math.min(w.sp[0] * 0.9, this.bloom + w.sp[0] * (w.mode === 'auto' ? 0.12 : 0.3)); this.trauma = Math.min(1, this.trauma + w.kick * (w.pellets || w.mode === 'bolt' ? 2.6 : 1.1)); this.punchRv += U.randSign() * w.kick * 3.2;
      const vm = BW.vm, side = Math.cos(this.yaw), fz = -Math.sin(this.yaw), k = U.rand(1.7, 2.6); if (w.mode === 'pump' || w.mode === 'bolt') this.casing = { t: w.mode === 'pump' ? 0.30 : 0.62, id: w.id }; else BW.FX.shell(vm.portW.x + side * 0.10 + d.x * 0.22, vm.portW.y + d.y * 0.22, vm.portW.z + fz * 0.10 + d.z * 0.22, side * k + this.vx, U.lerp(U.rand(1.4, 2.4), U.rand(0.6, 1.1), this.ads) + Math.max(0, this.vy), fz * k + this.vz, w.id); BW.FX.muzzle(vm.muzzleW.x, vm.muzzleW.y, vm.muzzleW.z, d.x, d.y, d.z, w.id, true); if (w.mode === 'pump') setTimeout(() => this.alive && this.wep === 'breaker' && BW.A.gun('pump', w.id, this.x, this.y + 1.4, this.z, true), 230); if (w.mode === 'bolt') setTimeout(() => this.alive && this.wep === 'longreach' && BW.A.gun('cycle', w.id, this.x, this.y + 1.4, this.z, true), 330);
    }
    _throwables(dt, inp, frozen) {
      const G = this.G, st = this.st; if (this.casing) { this.casing.t -= dt; if (this.casing.t <= 0) { const p = BW.vm.portW, c = Math.cos(this.yaw), s = -Math.sin(this.yaw), k = U.rand(1.4, 2); BW.FX.shell(p.x + c * 0.1 + s * 0.2, p.y, p.z + s * 0.1 - c * 0.2, c * k, 1.8, s * k, this.casing.id); this.casing = null; } }
      if (!this.cook && this.throwT < 0 && this.meleeT <= 0 && !frozen && this.swapT <= 0 && !this.mant) { const kd = inp.hit.KeyG && this.frags > 0 ? 'frag' : inp.hit.KeyQ && this.tacs > 0 ? this.tacKind : null; if (kd) { this.cook = { kind: kd, t: 0, key: kd === 'frag' ? 'KeyG' : 'KeyQ' }; this.reloading = false; this.inspect = -1; BW.A.nade('pin', this.x, this.y + 1.4, this.z); } }
      st.cooking = false; const c = this.cook;
      if (c) { c.t += dt; st.cooking = true; st.throwKind = c.kind; if (c.kind === 'frag' && c.t > 3.9) { this.frags--; this.cook = null; G.explode(this.x, this.y + 1.2, this.z, 6.5, 170, this, 'frag', 'frag'); return; } if (!inp.k[c.key] && c.t > 0.2) { this.throwT = 0; this.thrown = false; this.tk = c.kind; this.fuse = c.kind === 'frag' ? 4 - c.t : c.kind === 'flash' ? 1.5 : 1.7; this.cook = null; st.cooking = false; } st.cookT = c.t; }
      if (this.throwT >= 0) { this.throwT += dt / 0.52; if (!this.thrown && this.throwT > 0.28) { this.thrown = true; if (this.tk === 'frag') this.frags--; else this.tacs--; const cam = BW.R.cam, d = this.dir.set(0, 0.16, -1).normalize().applyQuaternion(cam.quaternion), v = 18.5; G.throwNade(this, this.tk, cam.position.x + d.x * 0.35, cam.position.y + d.y * 0.35 - 0.05, cam.position.z + d.z * 0.35, d.x * v + this.vx * 0.5, d.y * v + 1.2, d.z * v + this.vz * 0.5, this.fuse); BW.A.nade('throw', this.x, this.y + 1.4, this.z); } if (this.throwT >= 1) this.throwT = -1; }
    }

    // ---------------------------------------------------------------- camera
    _camera(dt, set, hip, adsF, spd, ix) {
      const G = this.G, cam = BW.R.cam, st = this.st, w = this.w, fx = BW.R.fx, e = U.ease(this.ads); const sp = (s, v, k, d) => { this[v] += (-k * this[s] - d * this[v]) * dt; this[s] += this[v] * dt; }; sp('punchP', 'punchPv', 180, 17); sp('punchR', 'punchRv', 170, 15); sp('landT', 'landV', 120, 13);
      this.trauma = Math.max(0, this.trauma - dt * 1.9); const tr = this.trauma * this.trauma * 0.055 * (1 - e * 0.55), T = G.rtime * 31; this.roll = U.damp(this.roll, -ix * 0.012 * (1 - e) + (this.sliding > 0 ? 0.045 : 0), 9, dt);
      const bob = (this.grounded ? 1 : 0.1) * Math.min(1, spd / 5) * (1 - e * 0.9) * (this.sprinting ? 1.5 : 1), by = -Math.abs(Math.sin(this.phase)) * 0.026 * bob, bx = Math.cos(this.phase) * 0.014 * bob; const scoped = w.sight === 'scope' && this.ads > 0.88; this.scopeT = scoped ? this.scopeT + dt : 0;
      // scope sway, steadied by holding shift
      let sx = 0, sy = 0; if (scoped) { const hold = G.inp.k.ShiftLeft && this.breath > 0.02; this.breath = U.sat(this.breath + (hold ? -dt / 4.2 : dt / 5)); this.steady = U.damp(this.steady === undefined ? 1 : this.steady, hold ? 0.06 : 1 + spd * 0.35, 7, dt); const q = 0.0052 * this.steady * (this.crouch ? 0.7 : 1); sx = Math.sin(G.time * 0.93) * q + Math.sin(G.time * 2.3) * q * 0.22; sy = Math.sin(G.time * 1.37 + 1) * q * 0.7; } else this.breath = U.sat(this.breath + dt / 4);
      const cs = Math.cos(this.yaw), sn = Math.sin(this.yaw); cam.position.set(this.x + cs * bx, this.y + this.eye + this.stepOff + by + this.landT * 0.16, this.z - sn * bx);
      cam.rotation.set(U.clamp(this.pitch + this.rec + this.punchP + sy + Math.sin(T * 1.1) * tr + this.landT * 0.03, -1.55, 1.55), this.yaw + this.recY + sx + Math.sin(T * 0.9 + 2) * tr, this.roll + this.punchR * 0.5 + Math.sin(T * 1.3 + 4) * tr * 1.2 + Math.cos(this.phase) * 0.0022 * bob);
      this.fovK = U.damp(this.fovK, this.tac ? 5 : this.sprinting ? 3 : this.sliding > 0 ? 6 : 0, 7, dt); const f = U.lerp(hip + this.fovK, w.sight === 'scope' && !scoped ? U.lerp(hip, 40, e) : adsF, w.sight === 'scope' && scoped ? 1 : e); if (Math.abs(cam.fov - f) > 0.01) { cam.fov = f; cam.updateProjectionMatrix(); } cam.updateMatrixWorld();
      st.ads = this.ads; st.sprint = this.sprinting && this.sprintOut > 0.2 && !this.reloading && this.meleeT <= 0 && this.throwT < 0 && !this.cook; st.tac = this.tac; st.slide = this.sliding > 0; st.crouch = this.crouch; st.air = !this.grounded && !this.mant; st.speed = spd; st.phase = this.phase; st.reload = this.reloading ? this.rl : null; st.melee = Math.max(0, this.meleeT); st.throwP = this.cook ? 0 : this.throwT; st.strafe = ix; st.inspect = this.inspect < 0 ? 0 : this.inspect; st.tablet = U.sat(this.tablet * 2); st.scope = scoped ? 1 : 0; if (this.throwT >= 0) st.throwKind = this.tk; BW.vm.update(dt, st, cam);
      this.hurtFx = U.damp(this.hurtFx, 0, 3.2, dt); fx.hurt = this.hurtFx; fx.low = this.lowA * (0.8 + 0.2 * Math.sin(G.rtime * 5)); fx.ads = e; fx.scope = scoped ? 1 : 0; fx.gray = this.lowA * 0.35; fx.flash = this.blind > 0 ? U.sat(this.blind / Math.min(1.6, this.blindMax)) : U.damp(fx.flash, 0, 6, dt); fx.blur = this.tac ? 0.5 : this.sliding > 0 ? 0.6 : 0; fx.shake = this.trauma; this.scoped = scoped;
    }
    _bodyPose(dt) { const p = this._pose, sn = Math.sin(this.yaw), cs = Math.cos(this.yaw); p.x = this.x; p.y = this.y; p.z = this.z; p.yaw = this.yaw; p.pitch = this.pitch; p.vx = this.vx * cs - this.vz * sn; p.vz = this.vx * sn + this.vz * cs; p.crouch = this.sliding > 0 ? 1 : this.crouch ? 1 : 0; p.air = !this.grounded; p.sprint = this.sprinting; p.reload = this.reloading ? (this.rl.kind === 'shell' ? 0.4 : U.sat(this.rl.p)) : -1; p.aim = this.sprinting ? 0 : 1; this.body.pose(dt, p); }
    _aimProbe() {
      const G = this.G, c = BW.R.cam.position, d = this.dir.set(0, 0, -1).applyQuaternion(BW.R.cam.quaternion), h = G.world.raycast(c.x, c.y, c.z, d.x, d.y, d.z, 140, F.SHOT & ~0, this.hitBuf); let t = h ? h.t : 140, best = null; if (h && h.col.pane !== undefined) { t = 140; if (!G.world.clear(c.x, c.y, c.z, c.x + d.x * 60, c.y + d.y * 60, c.z + d.z * 60, F.SIGHT)) t = BW._tmpHit.t; } for (const a of G.actors) if (a !== this && a.alive) { const q = a.body.hitTest(c.x, c.y, c.z, d.x, d.y, d.z, t); if (q) { t = q.t; best = a; } }
      if (best && BW.FX.smokeBlocks(c.x, c.y, c.z, best.x, best.y + 1.2, best.z)) best = null; this.aimAt = best ? best.team : -1; this.aimName = best ? best.name : '';
    }

    // ---------------------------------------------------------------- damage
    onHurt(n, att, info) {
      const G = this.G; this.lastHurt = G.time; this.hurtFx = Math.min(1, this.hurtFx + 0.25 + n / 90); this.trauma = Math.min(1, this.trauma + 0.12 + n / 160); this.punchPv += U.rand(0.25, 0.6) * Math.min(1, n / 40); this.punchRv += U.rand(-1, 1) * Math.min(1, n / 40); BW.A.hurt(n); if (this.stats) this.stats.taken += n;
      const sx = info && info.explosive ? info.x : att ? att.x : null, sz = info && info.explosive ? info.z : att ? att.z : null; if (sx !== null) { const a = Math.atan2(-(sx - this.x), -(sz - this.z)); BW.hud.hurtFrom(U.angDiff(this.yaw, a), n); }
    }
    onDeath(att, info) {
      const G = this.G; this.alive = false; this.reloading = false; this.cook = null; this.throwT = -1; this.death = { t: 0, att: att && att !== this ? att : null, x: this.x, y: this.y, z: this.z, yaw: this.yaw, pitch: this.pitch, ey: this.eye }; this.ghost(false); const i = info || {}; const p = i.explosive ? 9 : 5; this.body.startRagdoll(this.vx, this.vz, { x: i.dx || 0, y: i.explosive ? 0.6 : 0.05, z: i.dz || 0, power: p, h: i.y || this.y + 1.2 }); this.body.updateRagdoll(0, G.world); BW.A.low(0); BW.A.cue('death'); G.playerDied(att, i);
    }
    _dead(dt) {
      const D = this.death, cam = BW.R.cam, fx = BW.R.fx; if (!D) return; D.t += dt; this.body.updateRagdoll(dt, this.G.world); const W = this.G.world, P = this.body.rag && this.body.rag.p ? this.body.rag.p[0] : D; const bx = isFinite(P.x) ? P.x : D.x, by = isFinite(P.y) ? P.y : D.y, bz = isFinite(P.z) ? P.z : D.z;
      // orbit to the side facing away from the killer, or to whichever side has room for the camera
      const k = D.att; if (D.side === undefined) { const base = k ? Math.atan2(-(k.x - D.x), -(k.z - D.z)) + 0.15 : D.yaw; let bestC = -1; for (const o of [0, 0.6, -0.6, 1.2, -1.2, 2, -2, 3]) { const y = base + o, sx = Math.sin(y), sz = Math.cos(y), l = Math.hypot(3.5, 1.7), h = W.raycast(D.x, D.y + 0.7, D.z, sx * 3.5 / l, 1.7 / l, sz * 3.5 / l, l, F.SIGHT, this.hitBuf), c = h ? h.t : l; if (c > bestC + 0.4) { bestC = c; D.side = y; } if (c > l - 0.1) break; } D.cy = D.yaw + U.angDiff(D.yaw, D.side) * 0.35; }
      D.cy = U.dampAng(D.cy, D.side, 3.4, dt); const e = U.ease(Math.min(1, D.t / 0.9)), dist = 3.5 * e, dx = Math.sin(D.cy) * dist, dy = U.lerp(D.ey, 1.7, e), dz = Math.cos(D.cy) * dist, l = Math.hypot(dx, dy, dz) || 1, h = W.raycast(bx, by + 0.4, bz, dx / l, dy / l, dz / l, l, F.SIGHT, this.hitBuf), q = h ? Math.max(0.25, h.t - 0.2) / l : 1;
      const px = bx + dx * q, py = by + 0.4 + dy * q, pz = bz + dz * q; D.px = D.px === undefined ? cam.position.x : U.damp(D.px, px, 7, dt); D.py = D.py === undefined ? cam.position.y : U.damp(D.py, py, 7, dt); D.pz = D.pz === undefined ? cam.position.z : U.damp(D.pz, pz, 7, dt); cam.position.set(D.px, D.py, D.pz);
      const lx = bx - D.px, lz = bz - D.pz, tp = U.clamp(Math.atan2(by + 0.45 - D.py, Math.hypot(lx, lz) + 0.2), -1.0, 0.3); D.pp = D.pp === undefined ? D.pitch : U.damp(D.pp, tp, 7, dt); cam.rotation.set(D.pp, D.cy, 0); const f = this.hipFov || 64; cam.fov = U.damp(cam.fov, f - 6, 5, dt); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
      fx.hurt = U.damp(fx.hurt, 0, 2, dt); fx.low = 0; fx.gray = U.damp(fx.gray, 0.75, 3, dt); fx.ads = fx.scope = fx.blur = 0; fx.flash = U.damp(fx.flash, 0, 6, dt); this.scoped = false;
    }
  }
  BW.Player = Player;
})(globalThis.BW = globalThis.BW || {});
