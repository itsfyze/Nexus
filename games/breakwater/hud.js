// The complete user interface: loading screen, menus, in-game HUD, scope, death / end screens, scoreboard.
// DOM for text and layout, small canvases for crosshair, minimap, compass and ammo belt. DOM is only written when a value changed.
(function (BW) {
  'use strict';
  const U = BW.U, PI = Math.PI, TAU = PI * 2, clamp = U.clamp, sat = U.sat, D2R = PI / 180;
  const AMBER = '#ffb545', ALLY = '#4fb4ff', FOE = '#ff4b3a', INK = '#f2f4f1';
  const FONT = '"Bahnschrift","DIN Alternate","DIN Condensed","Avenir Next Condensed","Roboto Condensed","Arial Narrow","Segoe UI",sans-serif';

  // ------------------------------------------------------------------ small helpers
  const $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = s => String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const mk = (tag, cls, html, parent) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; if (parent) parent.appendChild(e); return e; };
  // write-on-change setters
  const txt = (e, v) => { if (e._t !== v) { e._t = v; e.textContent = v; } };
  const cls = (e, c, on) => { const m = e._c || (e._c = {}); on = !!on; if (m[c] !== on) { m[c] = on; e.classList.toggle(c, on); } };
  const vis = (e, on) => { on = !!on; if (e._d !== on) { e._d = on; e.style.display = on ? '' : 'none'; } };
  const opa = (e, v) => { v = Math.round(v * 40) / 40; if (e._o !== v) { e._o = v; e.style.opacity = v; } };
  const bar = (e, v) => { v = Math.round(sat(v) * 500) / 500; if (e._b !== v) { e._b = v; e.style.transform = 'scaleX(' + v + ')'; } };
  const put = (e, x, y) => { x = Math.round(x * 2) / 2; y = Math.round(y * 2) / 2; if (e._x !== x || e._y !== y) { e._x = x; e._y = y; e.style.transform = 'translate(' + x + 'px,' + y + 'px)'; } };
  const rot = (e, a, r) => { a = Math.round(a * 100) / 100; if (e._r !== a) { e._r = a; e.style.transform = 'rotate(' + a + 'rad) translateX(' + r + 'rem)'; } };
  const snd = (k, kind) => { try { if (BW.A) kind ? BW.A[kind](k) : BW.A.ui(k); } catch (e) { /* audio is optional */ } };
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode or blocked storage */ } }
  };
  const now = () => performance.now() / 1000;
  const onlyKeys = (o, d) => { const r = Object.assign({}, d); if (o && typeof o === 'object') for (const k in d) if (typeof o[k] === typeof d[k] && (typeof o[k] !== 'number' || isFinite(o[k]))) r[k] = o[k]; return r; };

  // ------------------------------------------------------------------ icons (24 x 24)
  const I = {
    skull: '<path fill-rule="evenodd" d="M12 2C6.800 2 3.500 5.400 3.500 10c0 2.600 1 4.500 2.700 5.700V19c0 .6.500 1.100 1.100 1.100H8.900V18h1.600v2.100h3V18h1.600v2.100h1.600c.6 0 1.100-.5 1.100-1.100v-3.300c1.700-1.200 2.700-3.100 2.700-5.700C20.500 5.400 17.200 2 12 2zM8.400 13.300a2.200 2.200 0 1 1 0-4.400 2.200 2.200 0 0 1 0 4.400zm7.200 0a2.200 2.200 0 1 1 0-4.400 2.200 2.200 0 0 1 0 4.400zM12 16.300l-1.200-2.300h2.400z"/>',
    head: '<path fill-rule="evenodd" d="M12 4.200c-3.600 0-6 2.300-6 5.600 0 1.900.8 3.300 2 4.100v2.700h8v-2.700c1.200-.8 2-2.200 2-4.100 0-3.300-2.400-5.600-6-5.600zM9.500 12a1.600 1.600 0 1 1 0-3.200 1.600 1.600 0 0 1 0 3.200zm5 0a1.600 1.600 0 1 1 0-3.200 1.600 1.600 0 0 1 0 3.200z"/><path d="M11 0h2v3h-2zM11 18.600h2V24h-2zM0 9.300h4.600v2H0zM19.400 9.300H24v2h-4.600z"/>',
    frag: '<path d="M9.200 2.200h4.600v2.200h2.700l2.700 4.200-1.500 1-2.300-3.300H9.200z"/><path fill-rule="evenodd" d="M12 7.300c-3.900 0-6.400 3-6.400 7.200S8.100 22 12 22s6.400-3.300 6.400-7.500-2.500-7.200-6.400-7.200zM7.300 12h9.400v1.300H7.300zm0 4h9.400v1.300H7.300z"/>',
    flash: '<path d="M9.300 1.800h4.800V4h2.600l2 4-1.500.8L15.700 6H9.300z"/><path fill-rule="evenodd" d="M7.500 7h8v14.200a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1zm2.300 3v2.200h3.400V10zm0 4v2.200h3.400V14z"/><path d="M19 11.500l1.500-1 .8 1.300-1.500 1zM19.300 15h2.700v1.500h-2.700zM19 19.600l.8-1.300 1.500 1-.8 1.300z"/>',
    smoke: '<path d="M9.300 1.800h4.800V4h2.600l2 4-1.500.8L15.700 6H9.300z"/><path fill-rule="evenodd" d="M7.500 7h8v14.200a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1zm1.500 6v3h5v-3z"/>',
    knife: '<path d="M21.500 1.500C21.800 7 18 12.500 12.200 16l-3.600-3.600zM7.400 12.600l4.600 4.600-1.400 1.400L6 14zM6.500 16.200l1.900 1.900-4 4.200a1.400 1.400 0 0 1-2-2z"/>',
    uav: '<path d="M12 1.500c1 0 1.500 1.700 1.500 4.200V8l10 1.900v2.300l-10-.5-.4 6 3.200 2.200v1.700L12 20.700l-4.300.9v-1.700l3.200-2.200-.4-6-10 .5V9.900L10.500 8V5.700c0-2.500.5-4.200 1.500-4.200z"/>',
    strike: '<path d="M12 .8l1.500 5.400.4 4.300 8 6.300v2l-7.500-1.900-.6 3 2.700 2v1.500L12 22.600l-4.500.8v-1.500l2.700-2-.6-3-7.500 1.900v-2l8-6.300.4-4.300z"/>',
    drone: '<path fill-rule="evenodd" d="M5 2.500a3.500 3.500 0 1 0 1.200 6.800L9 12l-2.800 2.700a3.500 3.500 0 1 0 2.100 2.100L10 15.200h4l1.700 1.600a3.500 3.500 0 1 0 2.100-2.100L15 12l2.800-2.700a3.500 3.500 0 1 0-2.100-2.100L14 8.800h-4L8.300 7.200A3.500 3.500 0 0 0 5 2.500zm0 2a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3zm14 0a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3zm-14 12a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3zm14 0a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3z"/>',
    turret: '<path d="M3 6h13v2h6v2h-6v3H9.500l1 2H13l4 7h-3l-2.500-4.500h-1L8 22H5l3-7-1-2H3z"/>',
    crate: '<path fill-rule="evenodd" d="M2 5h20v15H2zm2.200 2.200v10.600h15.600V7.200zM7 9h10v2H7zm0 5h10v2H7z"/>',
    barrel: '<path fill-rule="evenodd" d="M6 2h12v2l-1 1v4l1 1v4l-1 1v4l1 1v2H6v-2l1-1v-4l-1-1v-4l1-1V5L6 4zm6 6.500c-2 2.300-2.800 3.500-2.800 4.900a2.800 2.800 0 0 0 5.600 0c0-1.400-.8-2.600-2.800-4.900z"/>',
    shield: '<path d="M12 1.500l8.500 3v7c0 5.200-3.500 9.300-8.500 11.300-5-2-8.500-6.100-8.500-11.300v-7z"/>',
    plus: '<path d="M8.800 2.500h6.400v6.300h6.300v6.400h-6.300v6.300H8.800v-6.300H2.500V8.800h6.300z"/>',
    flag: '<path d="M4.500 1.500h2.200v21H4.500zM8 3h12l-3.300 4.300L20 11.600H8z"/>',
    star: '<path d="M12 1.500l3 7 7.600.6-5.800 4.900 1.800 7.400L12 17.400l-6.600 4 1.800-7.400L1.400 9.100 9 8.500z"/>',
    scope: '<path fill-rule="evenodd" d="M11 1h2v3.100A8 8 0 0 1 19.900 11H23v2h-3.100a8 8 0 0 1-6.900 6.900V23h-2v-3.100A8 8 0 0 1 4.100 13H1v-2h3.100A8 8 0 0 1 11 4.100zm0 5.100A6 6 0 0 0 6.100 11H9v2H6.100a6 6 0 0 0 4.900 4.900V15h2v2.900a6 6 0 0 0 4.900-4.900H15v-2h2.900A6 6 0 0 0 13 6.100V9h-2z"/>',
    wave: '<path d="M1 7.500c3.500-4.500 7 3 11 0s6.500-2.500 11 0v3c-4.500-3-7.500-2.500-11 0s-7.500-4.500-11 0zM1 15c3.500-4.500 7 3 11 0s6.500-2.500 11 0v3c-4.500-3-7.500-2.500-11 0s-7.500-4.500-11 0z"/>',
    chev: '<path d="M12 2l9 7v4l-9-7-9 7V9zM12 9.500l9 7v4l-9-7-9 7v-4z"/>',
    hand: '<path d="M2 9l6-4 4 2 4-2 6 4-2.500 6L12 21l-7.500-6zm6-1.500L4.500 9.800l1.700 4L12 18l1.500-1.200-2.700-2.300 1-1.200 3 2.500 1-.9-3-2.600 1-1.200 3.200 2.800.8-1.900L14 8.200l-3.300 2.500z"/>',
    fall: '<path d="M10 1h4v11h5l-7 9-7-9h5zM3 21.500h18V23H3z"/>',
    run: '<path d="M14.500 1.500a2.300 2.300 0 1 1 0 4.600 2.300 2.300 0 0 1 0-4.600zM8 6.500l5 .5 2.500 4H20v2h-5.700L13 11l-1.700 3.500 3.700 3V23h-2.300v-4.300L8.500 15.500 7 19H1.500v-2.200h4L9.300 9 7 9.300 5 12.500l-1.900-1z"/>'
  };
  const svg = (k, c) => '<svg viewBox="0 0 24 24"' + (c ? ' class="' + c + '"' : '') + '>' + (I[k] || I.star) + '</svg>';
  const streakIcon = s => { const t = (s.id + ' ' + s.name).toLowerCase(); return /uav|scout|recon|radar/.test(t) ? 'uav' : /air|strike|bomb|jet|mortar/.test(t) ? 'strike' : /drone|quad|loiter|hunter/.test(t) ? 'drone' : /turret|sentry/.test(t) ? 'turret' : /crate|care|supply|drop/.test(t) ? 'crate' : 'star'; };
  const causeIcon = w => { const t = String(w || '').toLowerCase(); return /frag|nade|grenade/.test(t) ? 'frag' : /flash|stun/.test(t) ? 'flash' : /smoke/.test(t) ? 'smoke' : /melee|knife|blade/.test(t) ? 'knife' : /air|strike|bomb|jet|mortar/.test(t) ? 'strike' : /drone|quad|loiter/.test(t) ? 'drone' : /uav|scout/.test(t) ? 'uav' : /barrel|explo/.test(t) ? 'barrel' : /fall/.test(t) ? 'fall' : 'skull'; };
  const MARK = '<svg viewBox="0 0 48 48"><path d="M29 6h13v36H23z" fill="#ffb545"/><g fill="none" stroke="currentColor" stroke-width="3.600"><path d="M3 15c4-4.500 7 4.500 11 0s7-1.500 9.500 0"/><path d="M3 25c4-4.500 7 4.500 11 0s5.500-1.500 7.500 0"/><path d="M3 35c4-4.500 7 4.500 11 0 2-2 3.500-1.500 5 0"/></g></svg>';
  const mouse = p => '<svg viewBox="0 0 17 22"><path d="M8.500 1C4.500 1 1.500 4 1.500 8v6c0 4 3 7 7 7s7-3 7-7V8c0-4-3-7-7-7z" fill="none" stroke="currentColor" stroke-width="1.500"/>' + (p === 'L' ? '<path d="M7.700 1.800v8.400H2.200V8c0-3.400 2.300-5.900 5.500-6.200z"/>' : p === 'R' ? '<path d="M9.300 1.800v8.400h5.500V8c0-3.400-2.300-5.900-5.500-6.200z"/>' : p === 'W' ? '<rect x="7" y="4" width="3" height="6.500" rx="1.500"/>' : '<path d="M8.500 6l-2.500 3h5zM8.500 17l2.500-3H6z"/>') + '</svg>';
  const key = (k, o) => '<span class="key' + (o ? ' o' : '') + '">' + (/^M[LRWX]$/.test(k) ? mouse(k[1]) : esc(k)) + '</span>';
  const wm = (t, st) => '<div class="wm" data-t="' + esc(t) + '"' + (st ? ' style="' + st + '"' : '') + '><span>' + esc(t) + '</span></div>';

  // ------------------------------------------------------------------ medal and rank emblems
  const DEFS = '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>' + [['gold', '#fff0c4', '#ffb545', '#8c4f0c'], ['steel', '#ffffff', '#a9b8c1', '#46545d'], ['red', '#ffd0c4', '#ff5a45', '#7a1a10'], ['blue', '#dcf1ff', '#4fb4ff', '#134a78']].map(g => '<linearGradient id="bwg-' + g[0] + '" x1="0" y1="0" x2=".35" y2="1"><stop offset="0" stop-color="' + g[1] + '"/><stop offset=".45" stop-color="' + g[2] + '"/><stop offset="1" stop-color="' + g[3] + '"/></linearGradient>').join('') + '<radialGradient id="bwg-dk"><stop offset="0" stop-color="#26313a"/><stop offset="1" stop-color="#0a0f13"/></radialGradient></defs></svg>';
  const ngon = (n, r, a, q) => { let d = ''; for (let i = 0; i < n * (q ? 2 : 1); i++) { const t = a + i * TAU / (n * (q ? 2 : 1)), k = q && i % 2 ? r * q : r; d += (i ? 'L' : 'M') + (32 + Math.cos(t) * k).toFixed(2) + ' ' + (32 + Math.sin(t) * k).toFixed(2); } return d + 'z'; };
  const SHAPE = [ // outer silhouette, inner plate
    [ngon(6, 30, PI / 6), ngon(6, 24, PI / 6)], [ngon(16, 31, 0, 0.88), ngon(24, 22.5, 0)], ['M32 2l25 8v21c0 15-10 25-25 31C17 56 7 46 7 31V10z', 'M32 8.500l19 6v16.500c0 11.500-7.500 19-19 24-11.500-5-19-12.500-19-24V14.500z'], [ngon(4, 31, 0), ngon(4, 24, 0)], [ngon(8, 30, PI / 8), ngon(8, 24.5, PI / 8)]
  ];
  function medalSVG(title) {
    const t = String(title || '').toUpperCase(); let h = 7; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0;
    const multi = /WIPEOUT/.test(t) ? 5 : /DOUBLE/.test(t) ? 2 : /TRIPLE/.test(t) ? 3 : /QUAD|FOUR|FURY/.test(t) ? 4 : /PENTA|MEGA|ULTRA|MULTI|FRENZY/.test(t) ? 5 : 0;
    let sh, col, g;
    if (multi) { sh = 4; col = multi > 3 ? 'red' : multi > 2 ? 'gold' : 'steel'; g = ''; const w = 6, gap = 2, x0 = 32 - (multi * (w + gap) - gap) / 2; for (let i = 0; i < multi; i++) { const x = x0 + i * (w + gap); g += '<path d="M' + x + ' 45V27c0-5 1.500-7.500 3-9 1.500 1.500 3 4 3 9v18z"/>'; } }
    else {
      const R = [[/HEAD/, 'head', 1, 'gold'], [/LONG|MARKS|SNIP|ONE SHOT/, 'scope', 1, 'steel'], [/FIRST|OPENING/, 'star', 1, 'red'], [/LAST BREATH|CRITICAL|CLUTCH/, 'plus', 2, 'red'], [/AIRBORNE/, 'chev', 0, 'steel'], [/NATURE/, 'chev', 1, 'red'], [/ON A ROLL|UNSTOPP/, 'chev', 2, 'gold'], [/REVENGE|PAYBACK|AVENG/, 'skull', 3, 'red'], [/CAPTUR|FLAG|SECUR|DEFEN|OBJECTIVE|HOLD THE|LIBERAT/, 'flag', 2, 'blue'], [/FRAG|GRENADE|BOOM|BLAST|EXPLO|BOMB|CROWD/, 'frag', 4, 'gold'], [/KNIFE|MELEE|BLADE|CLOSE AND/, 'knife', 3, 'steel'], [/WAVE|SURVIV|HOLD|TIDE/, 'wave', 2, 'blue'], [/ASSIST|SUPPORT/, 'hand', 0, 'blue'], [/STREAK|SPREE|RAMPAGE|RUTHLESS|RELENTLESS|UNSTOPP|BLOOD|MERCILESS|RAGE|ROW/, 'chev', 2, 'gold'], [/BUZZ|SHUTDOWN|DENIED|ENDED/, 'shield', 0, 'steel'], [/AIR|STRIKE/, 'strike', 4, 'red'], [/DRONE|HUNTER/, 'drone', 4, 'red'], [/UAV|SCOUT|RECON/, 'uav', 4, 'blue'], [/SLIDE|RUN|POINT BLANK/, 'run', 0, 'steel']].find(r => r[0].test(t));
      sh = R ? R[2] : h % 5; col = R ? R[3] : ['gold', 'steel', 'blue'][h % 3]; g = '<g transform="translate(18.500 18.500) scale(1.125)">' + I[R ? R[1] : 'star'] + '</g>';
    }
    const S = SHAPE[sh], G = 'url(#bwg-' + col + ')';
    return '<svg viewBox="0 0 64 64"><path d="' + S[0] + '" fill="' + G + '"/><path d="' + S[1] + '" fill="url(#bwg-dk)" stroke="rgba(0,0,0,.45)" stroke-width="1.500"/><g fill="' + G + '">' + g + '</g></svg>';
  }
  const RANKS = [[60, 'Harbourmaster'], [52, 'Captain'], [43, 'Harbour Pilot'], [34, 'First Mate'], [26, 'Boatswain'], [19, 'Coxswain'], [13, 'Helmsman'], [8, 'Able Rating'], [4, 'Lookout'], [1, 'Deckhand']];
  const rankName = l => RANKS.find(r => l >= r[0])[1];
  function rankSVG(l) {
    const c = l >= 43 ? 'red' : l >= 19 ? 'gold' : l >= 8 ? 'blue' : 'steel', G = 'url(#bwg-' + c + ')', n = 4 + Math.min(12, l / 5 | 0) * 2; let k = '';
    for (let i = 0; i < n; i++) { const a = i / n * TAU - PI / 2; k += '<path d="M' + [a - 0.09, a, a + 0.09].map((q, j) => (32 + Math.cos(q) * (j === 1 ? 31.5 : 24)).toFixed(1) + ' ' + (32 + Math.sin(q) * (j === 1 ? 31.5 : 24)).toFixed(1)).join('L') + 'z"/>'; }
    return '<svg viewBox="0 0 64 64"><g fill="' + G + '">' + k + '</g><circle cx="32" cy="32" r="24" fill="' + G + '"/><circle cx="32" cy="32" r="21" fill="url(#bwg-dk)"/><text x="32" y="40.500" text-anchor="middle" font-family=\'' + FONT + '\' font-weight="700" font-size="24" fill="#f2f4f1" style="font-stretch:75%">' + l + '</text></svg>';
  }

  // ------------------------------------------------------------------ weapon pictures: a tiny software rasteriser over BW.gunModel geometry
  const RB = {};
  const buf = (k, T, n) => (!RB[k] || RB[k].length < n ? (RB[k] = new T(n)) : RB[k]);
  // mode 'icon': white side silhouette with cut-in detail lines. mode 'art': studio-lit picture.
  function gunPicture(id, w, h, art) {
    const g = BW.gunModel(id).all, at = g.attributes, P = at.position.array, N = at.normal.array, C = at.color ? at.color.array : null, M = at.aMR ? at.aMR.array : null, ix = g.index ? g.index.array : null;
    const nv = P.length / 3, W = w * 2, H = h * 2, n = W * H, yaw = art ? -0.36 : 0, pit = art ? 0.17 : 0, cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pit), sp = Math.sin(pit), DD = art ? 1.7 : 60;
    let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9; for (let i = 0; i < nv; i++) { const a = -P[i * 3 + 2], b = P[i * 3 + 1]; if (a < a0) a0 = a; if (a > a1) a1 = a; if (b < b0) b0 = b; if (b > b1) b1 = b; }
    const ca = (a0 + a1) / 2, cb = (b0 + b1) / 2, X = buf('x', Float32Array, nv), Y = buf('y', Float32Array, nv), Z = buf('z', Float32Array, nv), Q = buf('q', Float32Array, nv * 3);
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let i = 0; i < nv; i++) {
      const j = i * 3, a = -P[j + 2] - ca, b = P[j + 1] - cb, c = P[j], x = a * cy + c * sy, z = -a * sy + c * cy, y = b * cp - z * sp, zz = z * cp + b * sp, k = DD / (DD - zz);
      X[i] = x * k; Y[i] = y * k; Z[i] = zz; if (X[i] < x0) x0 = X[i]; if (X[i] > x1) x1 = X[i]; if (Y[i] < y0) y0 = Y[i]; if (Y[i] > y1) y1 = Y[i];
      const na = -N[j + 2], nb = N[j + 1], nc = N[j], nx = na * cy + nc * sy, nz = -na * sy + nc * cy; Q[j] = nx; Q[j + 1] = nb * cp - nz * sp; Q[j + 2] = nz * cp + nb * sp;
    }
    // guns share one scale, softened so that the pistol is not tiny
    const len = a1 - a0, S = Math.min(W * 0.96 * Math.pow(len / 1.05, -0.42) / 1.05, (W - 10) / (x1 - x0), (H - 10) / (y1 - y0)), ox = W / 2 - (x0 + x1) / 2 * S, oy = H / 2 + (y0 + y1) / 2 * S;
    for (let i = 0; i < nv; i++) { X[i] = X[i] * S + ox; Y[i] = oy - Y[i] * S; }
    const zb = buf('zb', Float32Array, n), tb = buf('tb', Int32Array, n), nb = buf('nb', Float32Array, n * 3); zb.fill(-1e9, 0, n);
    const nt = (ix ? ix.length : nv) / 3;
    for (let t = 0; t < nt; t++) {
      const i0 = ix ? ix[t * 3] : t * 3, i1 = ix ? ix[t * 3 + 1] : t * 3 + 1, i2 = ix ? ix[t * 3 + 2] : t * 3 + 2, ax = X[i0], ay = Y[i0], bx = X[i1], by = Y[i1], cx = X[i2], cY = Y[i2], ar = (bx - ax) * (cY - ay) - (cx - ax) * (by - ay);
      if (Math.abs(ar) < 1e-3) continue; const ia = 1 / ar;
      const xa = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)), xb = Math.min(W - 1, Math.floor(Math.max(ax, bx, cx) - 0.5)), ya = Math.max(0, Math.ceil(Math.min(ay, by, cY) - 0.5)), yb = Math.min(H - 1, Math.floor(Math.max(ay, by, cY) - 0.5));
      const z0 = Z[i0], z1 = Z[i1], z2 = Z[i2], q0 = i0 * 3, q1 = i1 * 3, q2 = i2 * 3;
      for (let y = ya; y <= yb; y++) {
        const py = y + 0.5; let o = y * W + xa;
        for (let x = xa; x <= xb; x++, o++) {
          const px = x + 0.5, w1 = ((px - ax) * (cY - ay) - (cx - ax) * (py - ay)) * ia, w2 = ((bx - ax) * (py - ay) - (px - ax) * (by - ay)) * ia, w0 = 1 - w1 - w2;
          if (w0 < 0 || w1 < 0 || w2 < 0) continue; const z = w0 * z0 + w1 * z1 + w2 * z2; if (z <= zb[o]) continue;
          zb[o] = z; tb[o] = i0; const k = o * 3; nb[k] = w0 * Q[q0] + w1 * Q[q1] + w2 * Q[q2]; nb[k + 1] = w0 * Q[q0 + 1] + w1 * Q[q1 + 1] + w2 * Q[q2 + 1]; nb[k + 2] = w0 * Q[q0 + 2] + w1 * Q[q1 + 2] + w2 * Q[q2 + 2];
        }
      }
    }
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const c2 = cv.getContext('2d'), im = c2.createImageData(w, h), px = im.data, acc = [0, 0, 0, 0];
    const sm = (a, b, v) => { v = (v - a) / (b - a); v = v < 0 ? 0 : v > 1 ? 1 : v; return v * v * (3 - 2 * v); }, R1 = Math.max(2, Math.round(S * 0.010)), OF = [1, 0, 0, 1, -1, 0, 0, -1, 0.7, 0.7, -0.7, 0.7, 0.7, -0.7, -0.7, -0.7];
    const shade = o => {
      if (zb[o] < -1e8) return; const x = o % W, y = (o - x) / W, k = o * 3, z = zb[o]; let nx = nb[k], ny = nb[k + 1], nz = nb[k + 2]; const l = 1 / (Math.hypot(nx, ny, nz) || 1); nx *= l; ny *= l; nz *= l; if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const v = tb[o] * 3, r = C ? C[v] : 0.05, gg = C ? C[v + 1] : 0.05, b = C ? C[v + 2] : 0.05;
      if (!art) {
        let e = 0; for (let i = 0; i < 4; i++) { const xx = x + OF[i * 2] * 2, yy = y + OF[i * 2 + 1] * 2; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const q = yy * W + xx; if (zb[q] < -1e8) continue; if (Math.abs(zb[q] - z) > 0.0045) e = 1; }
        const lum = r + gg + b; acc[0] += 255; acc[1] += 255; acc[2] += 255; acc[3] += e ? 0.42 : 0.86 + (lum > 0.3 ? 0.14 : lum < 0.03 ? -0.3 : 0); return;
      }
      let ao = 0; for (let j = 1; j <= 2; j++) for (let i = 0; i < 8; i++) { const xx = Math.round(x + OF[i * 2] * R1 * j), yy = Math.round(y + OF[i * 2 + 1] * R1 * j); if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const d = zb[yy * W + xx] - z; if (d > 0.0015 && d < 0.08) ao += Math.min(1, d * 90); } ao = 1 - ao / 16 * 0.85;
      const m = M ? Math.max(0, M[tb[o] * 2]) : 0, ro = M ? M[tb[o] * 2 + 1] : 0.5;
      let ed = 0; for (let i = 0; i < 4; i++) { const xx = x + OF[i * 2] * 2, yy = y + OF[i * 2 + 1] * 2; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const q = yy * W + xx, j = q * 3; if (zb[q] < -1e8 || zb[q] > z + 0.002) continue; const dt = nb[j] * nx + nb[j + 1] * ny + nb[j + 2] * nz; if (dt < 0.86) ed = Math.max(ed, Math.min(1, (0.86 - dt) * 3)); }
      const key1 = Math.max(0, nx * -0.34 + ny * 0.86 + nz * 0.30), sky = ny * 0.5 + 0.5, rim = Math.pow(1 - nz, 2.2);
      // reflection of a studio: overhead strip light, side panel, warm kicker from below right
      const rx = 2 * nz * nx, ry = 2 * nz * ny, rz = 2 * nz * nz - 1, sf = 0.10 + ro * 0.5; const env = 0.10 + 2.6 * sm(0.42 - sf, 0.42 + sf, ry) * (1 - 0.6 * sm(0.80, 1.0 + sf, ry)) + 0.9 * sm(0.72 - sf, 0.72 + sf, -rx) * (rz > -0.4 ? 1 : 0.4), kick = 1.8 * sm(0.55 - sf, 0.55 + sf, rx) * sm(-0.65, 0.1, -ry);
      const fr = 0.04 + Math.pow(1 - nz, 5) * 0.5 * (1 - ro), D = key1 * 3.4 + sky * 0.40 + 0.05, gl = 1 - ro * 0.72, out = (a, kr, wr) => { const f0 = 0.04 + (Math.min(1, a * 1.9 + 0.03) - 0.04) * m; return (a * (1 - m * 0.6) * D * 0.62 + (f0 * 0.62 + fr) * (env * kr + kick * wr) * gl * 0.62 + rim * 0.022 * wr + ed * (0.02 + a * 0.55 + m * 0.035)) * ao; };
      const tm = c => { c *= 1.32; c = c * (2.51 * c + 0.03) / (c * (2.43 * c + 0.59) + 0.14); return 255 * Math.pow(c < 0 ? 0 : c > 1 ? 1 : c, 1 / 2.2); };
      acc[0] += tm(out(r, 1.0, 1.45)); acc[1] += tm(out(gg, 0.98, 0.92)); acc[2] += tm(out(b, 1.02, 0.45)); acc[3] += 1;
    };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      acc[0] = acc[1] = acc[2] = acc[3] = 0; const o = y * 2 * W + x * 2; const has = (zb[o] > -1e8) + (zb[o + 1] > -1e8) + (zb[o + W] > -1e8) + (zb[o + W + 1] > -1e8); if (!has) continue;
      shade(o); shade(o + 1); shade(o + W); shade(o + W + 1); const p = (y * w + x) * 4; px[p] = acc[0] / has; px[p + 1] = acc[1] / has; px[p + 2] = acc[2] / has; px[p + 3] = acc[3] * 63.75;
    }
    c2.putImageData(im, 0, 0); return cv;
  }

  // ------------------------------------------------------------------ top-down map drawn from the collision world
  const MAP = { x0: -80, z0: -64, w: 160, h: 130, s: 7, cv: null };
  function buildMap(L) {
    const S = MAP.s, cv = document.createElement('canvas'); cv.width = MAP.w * S; cv.height = MAP.h * S; const c = cv.getContext('2d');
    c.scale(S, S); c.translate(-MAP.x0, -MAP.z0);
    const cols = (L.world && L.world.cols || []).filter(q => q.pane === undefined && (!q.flags || (q.flags & 2) || q.surf === 'leaf')), top = q => q.y + q.hy, bot = q => q.y - q.hy;
    const tint = new Map(); for (const b of L.boxes || []) if (b.col) tint.set(b.col, b);
    const R = (q, g) => { c.save(); c.translate(q.x, q.z); if (q.yaw) c.rotate(-q.yaw); const w = q.hx + (g || 0), h = q.hz + (g || 0); c.beginPath(); c.rect(-w, -h, w * 2, h * 2); c.restore(); };
    // ground, tinted by its material
    c.fillStyle = '#0c1216'; c.fillRect(MAP.x0, MAP.z0, MAP.w, MAP.h);
    const gr = cols.filter(q => top(q) < 0.4 && bot(q) < -0.2 && q.hx * q.hz > 12); let zMax = -1e9;
    for (const q of gr) { const b = tint.get(q), m = b && BW.MATS && BW.MATS[b.mats[2]], l = m ? (m.alb[0] + m.alb[1] + m.alb[2]) / 3 : 0.15, v = 38 + Math.sqrt(l) * 78; c.fillStyle = 'rgb(' + (v * 0.86 | 0) + ',' + (v * 0.98 | 0) + ',' + (v * 1.06 | 0) + ')'; R(q); c.fill(); zMax = Math.max(zMax, q.z + q.hz); }
    // sea with a few swell lines
    if (zMax > 0) { c.fillStyle = '#0e2c3d'; c.fillRect(MAP.x0, zMax, MAP.w, 200); c.strokeStyle = 'rgba(120,190,225,.28)'; c.lineWidth = 0.22; for (let z = zMax + 2.2, i = 0; z < MAP.z0 + MAP.h; z += 3, i++) { c.beginPath(); for (let x = MAP.x0; x <= MAP.x0 + MAP.w; x += 1) { const y = z + Math.sin(x * 0.42 + i * 1.7) * 0.42; x === MAP.x0 ? c.moveTo(x, y) : c.lineTo(x, y); } c.stroke(); } c.fillStyle = '#c9d6dd'; c.fillRect(MAP.x0, zMax - 0.35, MAP.w, 0.5); }
    // roofs give buildings a lighter floor
    c.fillStyle = 'rgba(150,176,194,.2)'; c.beginPath(); for (const q of cols) if (bot(q) > 5 && q.hy < 0.4 && q.hx > 2 && q.hz > 1 && q.hx * q.hz > 6) c.rect(q.x - q.hx, q.z - q.hz, q.hx * 2, q.hz * 2); c.fill('nonzero');
    const W = [], low = [], tall = [], small = [], plat = [], ramp = [];
    for (const q of cols) {
      if (gr.includes(q)) continue; const t = top(q), b = bot(q), th = Math.min(q.hx, q.hz), lg = Math.max(q.hx, q.hz);
      if (q.ramp) { if (b < 1.5) ramp.push(q); continue; }
      if (b > 1.5) { if (q.hy < 0.2 && b < 4.5 && q.hx * q.hz > 1.5) plat.push(q); else if (q.hy > 0.8 && b < 3 && lg > 1 && th > 0.5) tall.push(q); continue; }
      if (t < 0.45) continue;
      if (th < 0.26 && lg > 0.4 && lg > th * 3) (t > 1.9 ? W : low).push(q); else if (t > 1.7) tall.push(q); else small.push(q);
    }
    c.fillStyle = 'rgba(170,196,212,.14)'; c.strokeStyle = 'rgba(200,220,232,.4)'; c.lineWidth = 0.16; for (const q of plat) { R(q); c.fill(); }
    for (const q of ramp) { R(q); c.fillStyle = 'rgba(200,220,232,.2)'; c.fill(); c.save(); c.translate(q.x, q.z); c.rotate(-(q.yaw || 0)); c.beginPath(); for (let x = -q.hx + 0.3; x < q.hx; x += 0.6) { c.moveTo(x, -q.hz); c.lineTo(x, q.hz); } c.strokeStyle = 'rgba(214,228,236,.75)'; c.lineWidth = 0.16; c.stroke(); c.restore(); }
    c.save(); c.translate(0.45, 0.6); c.fillStyle = 'rgba(0,0,0,.42)'; for (const q of tall) { R(q); c.fill(); } for (const q of small) { R(q); c.fill(); } c.restore();
    for (const q of small) { R(q); c.fillStyle = q.surf === 'wood' ? '#8d7a5c' : q.surf === 'leaf' ? '#53704f' : '#71808a'; c.fill(); }
    tall.sort((a, b) => top(a) - top(b));
    for (const q of tall) {
      const b = tint.get(q); let r = 116, g = 134, bl = 146; if (b && b.mats[0] === 'container') { const t = b.tint, k = 0.55; r = r * (1 - k) + Math.sqrt(t[0]) * 235 * k; g = g * (1 - k) + Math.sqrt(t[1]) * 235 * k; bl = bl * (1 - k) + Math.sqrt(t[2]) * 235 * k; }
      if (q.hx * q.hz > 60) { r = 50; g = 60; bl = 68; }
      const up = bot(q) > 1.5 ? 1.18 : 1; R(q); c.fillStyle = 'rgb(' + Math.min(255, r * up | 0) + ',' + Math.min(255, g * up | 0) + ',' + Math.min(255, bl * up | 0) + ')'; c.fill(); if (q.hx * q.hz > 0.6) { c.strokeStyle = 'rgba(232,241,246,.55)'; c.lineWidth = 0.18; c.stroke(); }
    }
    c.fillStyle = 'rgba(226,236,242,.5)'; for (const q of low) { R(q, -0.02); c.fill(); }
    c.fillStyle = '#eef3f5'; for (const q of W) { R(q, 0.09); c.fill(); }
    MAP.cv = cv; return cv;
  }
  // Draws the base so that (cx, cz) sits at the current origin; k = pixels per metre.
  const drawBase = (c, cx, cz, k) => { if (MAP.cv) c.drawImage(MAP.cv, (MAP.x0 - cx) * k, (MAP.z0 - cz) * k, MAP.w * k, MAP.h * k); };

  // ------------------------------------------------------------------ texts
  const MODES = {
    tdm: { name: 'Team Deathmatch', desc: 'Two squads, one harbour. First side to the score limit wins.' },
    dom: { name: 'Domination', desc: 'Take and hold three positions. Every one you own keeps scoring.' },
    survival: { name: 'Holdout', desc: 'Your squad against the tide. Each wave lands harder than the last.' }
  };
  const DIFF = [['Recruit', 'Slow reactions and loose aim. Good for learning the harbour.'], ['Regular', 'They flank, take cover and shoot back. A fair fight.'], ['Hardened', 'Fast, accurate and coordinated. Stay behind something solid.'], ['Veteran', 'A mistake in the open is your last one.']];
  const TIPS = ['Double-tap SHIFT for a tactical sprint. You give up your aim for the speed.', 'Drawing the Warden is faster than reloading.', 'Hold SHIFT while scoped to steady the Longreach.', 'Shooting shows you on the enemy minimap. The Wasp-9 is suppressed.', 'Containers with open ends are shortcuts, and traps.', 'Tap C while sprinting to slide into cover.', 'Bullets punch through glass. So do theirs.', 'Kill streaks count from your last death. Press 3, 4 or 5 to call them in.', 'Look for the metal stairs: the container roofs cover the whole south lane.'];
  const CONTROLS = [
    ['Movement', [['Move', ['W', 'A', 'S', 'D']], ['Sprint', ['SHIFT'], 'Double-tap for tactical sprint'], ['Jump, climb over', ['SPACE']], ['Crouch', ['C'], 'While sprinting: slide'], ['Look around', ['MX']]]],
    ['Combat', [['Fire', ['ML']], ['Aim down sights', ['MR']], ['Hold breath', ['SHIFT'], 'While looking through the scope'], ['Reload', ['R']], ['Switch weapon', ['1', '2', 'MW']], ['Melee', ['V']], ['Pick up weapon', ['F']]]],
    ['Equipment and interface', [['Throw frag grenade', ['G']], ['Throw flash grenade', ['Q']], ['Call in kill streak', ['3', '4', '5']], ['Change loadout after death', ['1', '\u2013', '6']], ['Scoreboard', ['TAB'], 'Hold'], ['Pause', ['ESC', 'P']]]]
  ];
  const SET_DEF = { sens: 1, adsSens: 0.8, fov: 80, quality: 'auto', mblur: false, master: 0.8, sfx: 1, music: 0.6, voice: 0.8, bright: 1, invertY: false, toggleAds: false, blood: true, fps: false };
  const pc = v => Math.round(v * 100) + '%', f2 = v => v.toFixed(2);
  const SET_UI = [
    ['Controls', [['sl', 'sens', 'Mouse sensitivity', 0.1, 4, 0.05, f2], ['sl', 'adsSens', 'Aiming sensitivity', 0.1, 2, 0.05, f2], ['sw', 'invertY', 'Invert vertical look'], ['sw', 'toggleAds', 'Toggle aim instead of hold'], ['sw', 'blood', 'Blood'], ['sw', 'fps', 'Show frame rate']]],
    ['Video', [['sg', 'quality', 'Graphics quality', [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']]], ['sw', 'mblur', 'Motion blur'], ['sl', 'fov', 'Field of view', 65, 100, 1, v => v + '\u00b0'], ['sl', 'bright', 'Brightness', 0.6, 1.5, 0.05, pc], ['fs', '', 'Full screen']]],
    ['Audio', [['sl', 'master', 'Master volume', 0, 1, 0.05, pc], ['sl', 'sfx', 'Effects', 0, 1, 0.05, pc], ['sl', 'music', 'Music', 0, 1, 0.05, pc], ['sl', 'voice', 'Announcer', 0, 1, 0.05, pc]]]
  ];
  const modeName = m => (MODES[m] || MODES.tdm).name;

  function weaponStats(w) {
    const dmg = w.dmg[0] * (w.pellets || 1), rps = w.rpm / 60;
    return [
      ['Damage', Math.log(dmg / 18) / Math.log(230 / 18), w.pellets ? w.dmg[0] + ' \u00d7 ' + w.pellets : String(w.dmg[0])],
      ['Fire rate', Math.sqrt(w.rpm / 1000), w.rpm + ' rpm'],
      ['Range', 0.12 + 0.88 * Math.pow(w.range[1] / 100, 0.8), w.range[0] + '\u2013' + w.range[1] + ' m'],
      ['Control', 1 - (w.rec[0] * Math.min(rps, 6) + w.rec[1] * 3) / 8.2, ''],
      ['Mobility', (w.move - 0.8) / 0.27, Math.round(w.move * 100) + '%'],
      ['Reload', 1.12 - (w.shells ? w.reload * w.mag * 0.72 : w.reload) / 5.2, w.shells ? w.reload.toFixed(2) + ' s / shell' : w.reload.toFixed(1) + ' s']
    ];
  }

  // ================================================================== HUD
  class HUD {
    constructor() {
      this.on = {}; this.screen = 'loading'; this.shownAt = 0; this.t = 0; this.L = null; this.lastS = null;
      this.settings = onlyKeys(store.get('bw_settings'), SET_DEF); if (!/^(auto|low|medium|high|ultra)$/.test(this.settings.quality) || this.settings.quality === 'high' && !('mblur' in (store.get('bw_settings') || {}))) this.settings.quality = 'auto'; // 'high' was the old default, not a choice
      const st = store.get('bw_setup') || {}; this.setup = { mode: MODES[st.mode] ? st.mode : 'tdm', diff: st.diff >= 0 && st.diff <= 3 ? st.diff | 0 : 1, loadout: BW.LOADOUTS.some(l => l.id === st.loadout) ? st.loadout : BW.LOADOUTS[0].id };
      this.profile = { xp: 0, kills: 0, deaths: 0, wins: 0, matches: 0 };
      const ui = this.ui = document.getElementById('ui') || mk('div', '', '', document.body); ui.id = 'ui';
      if (!$('#s-load', ui)) mk('section', 'scr load on', '<div class="load-in">' + wm('BREAKWATER') + '<div class="load-row"><b id="load-label">Loading</b><i id="load-pct">0</i></div><div class="chart load-bar"><div id="load-fill"></div></div><p id="load-tip"></p></div>', ui).id = 's-load';
      ui.insertAdjacentHTML('afterbegin', DEFS); this.css = mk('style', '', '', document.head);
      this.scr = { loading: $('#s-load', ui) };
      this._buildHud(); this._buildScope(); this._buildDeath(); this._buildBoard(); this._buildMenu(); this._buildPause(); this._buildEnd(); ui.appendChild(this.scr.loading);
      txt($('#load-tip'), TIPS[Math.random() * TIPS.length | 0]);
      this._layout(); this._chart(); addEventListener('resize', () => this._layout());
      addEventListener('keydown', e => this._key(e), true);
      // UI sounds for everything focusable
      ui.addEventListener('pointerover', e => { const b = e.target.closest && e.target.closest('[data-f]'); if (b && b !== this._hov) snd('hover'); this._hov = b; });
      this._art();
    }

    // ---------------------------------------------------------------- layout and pictures
    _layout() {
      const w = this.w = innerWidth, h = this.h = innerHeight; this.u = Math.max(0.74, Math.min(h / 900, w / 1500)); const dpr = this.dpr = clamp(window.devicePixelRatio || 1, 1, 2.5), k = this.k = this.u * dpr;
      this.fw = Math.min(w, h * 2.08); // width of the HUD frame on ultrawide screens
      const size = (c, a, b) => { c.width = Math.round(a * k); c.height = Math.round(b * k); return c.getContext('2d'); };
      this.cX = size(this.e.cvx, 460, 460); this.cM = size(this.e.mm, 220, 220); this.cC = size(this.e.cmp, 580, 38); this.cB = size(this.e.belt, 300, 19);
      this._strip(); this._crescent(); this._sig = -1; this._csig = -1; this._bsig = ''; this._scopeKey = ''; this._modeArt();
    }
    _font(px, w) { const F = this._fonts || (this._fonts = new Map()), k = px * 1000 + (w || 600); let f = F.get(k); if (!f) F.set(k, f = (w || 600) + ' condensed ' + px + 'px ' + FONT); return f; }
    // compass strip, 500 degrees long so that no wrap handling is needed
    _strip() {
      const k = this.k, P = 4.2, c = this.strip = document.createElement('canvas'); c.width = Math.ceil(500 * P * k); c.height = Math.round(38 * k); const g = c.getContext('2d'); g.scale(k, k); g.textAlign = 'center'; g.shadowColor = 'rgba(0,0,0,.75)'; g.shadowBlur = 3 * k; const N = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
      for (let d = -70; d <= 430; d += 5) { const x = (d + 70) * P, a = (d + 360) % 360, l = N[a]; g.fillStyle = l ? INK : 'rgba(236,241,244,.72)'; const m = a % 15 === 0; g.fillRect(x - (l ? 1 : 0.6), l ? 25 : m ? 27 : 30, l ? 2 : 1.2, l ? 11 : m ? 9 : 6); if (l) { g.font = this._font(l.length > 1 ? 16 : 20, 700); g.fillStyle = a === 0 ? AMBER : INK; g.fillText(l, x, 20); } else if (m) { g.font = this._font(13.5, 600); g.fillText(a, x, 19); } }
    }
    _crescent() {
      const k = this.k, c = this.cres = document.createElement('canvas'); c.width = Math.round(240 * k); c.height = Math.round(70 * k); const g = c.getContext('2d'); g.scale(k, k); g.translate(120, 200); // ring centre far below
      const gr = g.createRadialGradient(0, 0, 160, 0, 0, 192); gr.addColorStop(0, 'rgba(255,60,40,.95)'); gr.addColorStop(0.28, 'rgba(255,48,30,.6)'); gr.addColorStop(1, 'rgba(255,40,20,0)'); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 166, -PI / 2 - 0.44, -PI / 2 + 0.44); g.arc(0, 30, 166, -PI / 2 + 0.36, -PI / 2 - 0.36, true); g.closePath();
      g.beginPath(); for (let i = 0; i <= 30; i++) { const a = -PI / 2 - 0.46 + i / 30 * 0.92; g.lineTo(Math.cos(a) * 163, Math.sin(a) * 163); } for (let i = 30; i >= 0; i--) { const q = (i / 30 - 0.5) * 2, a = -PI / 2 + q * 0.46, r = 163 + 24 * (1 - q * q); g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.fill();
    }
    // Weapon pictures are produced in small steps so that they never block a frame for long.
    _art() {
      const ids = Object.keys(BW.WEAPONS || {}), jobs = []; const add = (sel, cv) => { try { this.css.sheet.insertRule(sel + '{background-image:url(' + cv.toDataURL() + ')}', this.css.sheet.cssRules.length); } catch (e) { /* ignore */ } };
      const sel = BW.LOADOUTS.find(l => l.id === this.setup.loadout); if (sel) { ids.splice(ids.indexOf(sel.prim), 1); ids.unshift(sel.prim); }
      ids.forEach(id => jobs.push(() => add('.gi-' + id, gunPicture(id, 480, 180, false))));
      const step = () => { const j = jobs.shift(); if (!j) { for (const k in RB) delete RB[k]; this.artReady = true; return; } try { j(); } catch (e) { console.warn('hud picture', e); } setTimeout(step, 12); }; setTimeout(step, 20);
    }
    // a line in the menu footer that the player should notice
    notice(t) { const e = $('.foot em', this.scr.menu); e.textContent = t; e.className = 'warn'; }
    // large studio picture of a gun, rendered by the game itself while loading
    setGunArt(id, cv) { try { this.css.sheet.insertRule('.gb-' + id + '{background-image:url(' + cv.toDataURL() + ')}', this.css.sheet.cssRules.length); } catch (e) { /* ignore */ } }
    gun(id, big) { return '<i class="gun ' + (big ? 'gb-' : 'gi-') + id + '"></i>'; }

    // Nautical chart behind the loading bar; more depth lines appear while loading.
    _chart() {
      const host = this.scr.loading, cv = mk('canvas'); host.insertBefore(cv, host.firstChild); const w = cv.width = Math.round(this.w * this.dpr), h = cv.height = Math.round(this.h * this.dpr), nx = 150, ny = Math.round(nx * h / w), F = new Float32Array((nx + 1) * (ny + 1));
      for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const u = i / nx, v = j / ny; let f = U.tileFbm((u * 0.55 + 0.13) % 1, (v * 0.36 + 0.31) % 1, 5, 3, 91) * 1.5; f += u * 0.55 - v * 0.42; F[j * (nx + 1) + i] = f; }
      let lo = 9, hi = -9; for (const f of F) { lo = Math.min(lo, f); hi = Math.max(hi, f); } const g = cv.getContext('2d'), sx = w / nx, sy = h / ny, LV = 26; this._chartDone = 0;
      this._chartTo = fr => {
        while (this._chartDone < Math.min(LV, Math.ceil(4 + fr * LV))) {
          const l = this._chartDone++, lv = lo + (hi - lo) * (l + 0.5) / LV; g.beginPath();
          for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
            const o = j * (nx + 1) + i, a = F[o], b = F[o + 1], c = F[o + nx + 2], d = F[o + nx + 1], id = (a > lv ? 1 : 0) | (b > lv ? 2 : 0) | (c > lv ? 4 : 0) | (d > lv ? 8 : 0); if (id === 0 || id === 15) continue;
            const T = [i + (lv - a) / (b - a), j], R = [i + 1, j + (lv - b) / (c - b)], B = [i + (lv - d) / (c - d), j + 1], Lf = [i, j + (lv - a) / (d - a)], sg = { 1: [Lf, T], 2: [T, R], 3: [Lf, R], 4: [R, B], 5: [Lf, T, R, B], 6: [T, B], 7: [Lf, B], 8: [B, Lf], 9: [T, B], 10: [T, R, B, Lf], 11: [R, B], 12: [R, Lf], 13: [T, R], 14: [Lf, T] }[id];
            for (let q = 0; q < sg.length; q += 2) { g.moveTo(sg[q][0] * sx, sg[q][1] * sy); g.lineTo(sg[q + 1][0] * sx, sg[q + 1][1] * sy); }
          }
          const main = l % 5 === 2; g.strokeStyle = l > LV * 0.72 ? 'rgba(255,196,110,' + (main ? 0.6 : 0.3) + ')' : 'rgba(146,196,222,' + (main ? 0.46 : 0.2) + ')'; g.lineWidth = (main ? 1.5 : 1) * this.dpr; g.stroke();
        }
      };
      g.font = this._font(Math.round(13 * this.k)); g.fillStyle = 'rgba(160,204,226,.42)'; const rn = U.rng(5); for (let i = 0; i < 70; i++) { const x = rn(), y = rn(), f = F[Math.round(y * ny) * (nx + 1) + Math.round(x * nx)], d = (1 - (f - lo) / (hi - lo)) * 38 - 9; if (d > 0.5 && !(x < 0.48 && y > 0.52)) g.fillText(d.toFixed(d < 10 ? 1 : 0), x * w, y * h); }
      this._chartTo(0);
    }
    loading(f, label) {
      f = sat(f); $('#load-fill').style.clipPath = 'inset(0 ' + (100 - f * 100).toFixed(1) + '% 0 0)'; txt($('#load-pct'), String(Math.round(f * 100))); if (label) txt($('#load-label'), label); this._chartTo && this._chartTo(f); if (this.screen !== 'loading') this.show('loading');
    }
    fatal(msg) { this.show('loading'); const l = $('#load-label'); l.className = 'bad'; txt(l, msg); }

    setLevel(L) { this.L = L; try { buildMap(L); } catch (e) { console.warn('minimap', e); } this._modeArt(); }

    // ---------------------------------------------------------------- menu
    _buildMenu() {
      const S = this.scr.menu = mk('section', 'scr menu ptr', '', this.ui); S.dataset.tab = 'play';
      S.innerHTML = '<div class="shade"></div><div class="shade full"></div><div class="wrap"><header class="bar">' + wm('BREAKWATER') + '<nav class="tabs">' + [['play', 'Play'], ['loadout', 'Loadout'], ['settings', 'Settings'], ['controls', 'Controls']].map(t => '<button class="tab" data-f data-tab="' + t[0] + '">' + t[1] + '</button>').join('') + '</nav><div class="prof"><div class="pt"><div class="pl"><b id="pf-n"></b><span id="pf-x"></span></div><div class="xp"><div id="pf-b"></div></div></div><div class="rk" id="pf-r"></div></div></header>' +
        '<main><div class="page" data-p="play"><div class="play-l"><div class="lbl">Mode</div><div class="modes">' + Object.keys(MODES).map(m => '<button class="mode" data-f data-mode="' + m + '"><canvas></canvas><div class="mt"><h3>' + MODES[m].name + '</h3><p>' + MODES[m].desc + '</p></div></button>').join('') + '</div><div class="diff"><div class="lbl">Difficulty</div><div class="seg">' + DIFF.map((d, i) => '<button data-f data-diff="' + i + '">' + d[0] + '</button>').join('') + '</div><p id="df-d"></p></div><button class="go" data-f id="go"><b>DEPLOY</b><span id="go-s"></span></button></div>' +
        '<div class="play-r"><div id="pl-g"></div><h2 id="pl-n"></h2><p id="pl-d"></p><button class="btn" data-f id="pl-c">Change loadout</button></div></div>' +
        '<div class="page" data-p="loadout"><div class="lo-list">' + BW.LOADOUTS.map((l, i) => '<button class="lo" data-f data-lo="' + l.id + '"><span class="n">' + (i + 1) + '</span><b>' + esc(l.name) + '<small>' + esc(BW.WEAPONS[l.prim].name) + '</small></b>' + this.gun(l.prim) + '</button>').join('') + '</div><div class="lo-r"><div class="lo-head"><div><h2 id="lo-n"></h2><p id="lo-c"></p></div><span id="lo-d"></span></div><div class="lo-art"><i class="gun" id="lo-g"></i><div class="chart"></div></div><div class="lo-b"><div class="stats" id="lo-s"></div><div class="kit" id="lo-k"></div></div></div></div>' +
        '<div class="page" data-p="settings"></div><div class="page" data-p="controls"></div></main><footer class="foot"><span>' + key('Q', 1) + key('E', 1) + 'Tabs</span><span>' + key('\u2190\u2191\u2193\u2192', 1) + 'Navigate</span><span>' + key('ENTER', 1) + 'Select</span><em>Best with headphones</em></footer></div>';
      this.setEl = this._buildSettings(); this.ctlEl = mk('div', 'ctl', CONTROLS.map(c => '<div><h3>' + c[0] + '</h3><ul>' + c[1].map(r => '<li><span>' + r[0] + (r[2] ? '<small>' + r[2] + '</small>' : '') + '</span><span>' + r[1].map(k => k === '\u2013' ? '<i>\u2013</i>' : key(k)).join('') + '</span></li>').join('') + '</ul></div>').join(''));
      S.addEventListener('click', e => {
        const b = e.target.closest('[data-f]'); if (!b) return; const d = b.dataset;
        if (d.tab) this.tab(d.tab); else if (d.mode) { this.setup.mode = d.mode; snd('click'); this._syncMenu(); } else if (d.diff) { this.setup.diff = +d.diff; snd('click'); this._syncMenu(); }
        else if (d.lo) { this.setup.loadout = d.lo; snd('click'); this._syncMenu(); this.on.loadout && this.on.loadout(d.lo); } else if (b.id === 'go') this.deploy(); else if (b.id === 'pl-c') this.tab('loadout');
      });
      $$('[data-mode],[data-lo]', S).forEach(b => b.addEventListener('dblclick', () => { if (b.dataset.mode) this.deploy(); }));
      const art = $('.lo-art', S), g = $('#lo-g'); art.addEventListener('pointermove', e => { const r = art.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5; g.style.transform = 'rotateY(' + (x * 16).toFixed(1) + 'deg) rotateX(' + (-y * 10).toFixed(1) + 'deg)'; }); art.addEventListener('pointerleave', () => { g.style.transform = ''; });
      this.tab('play', true); this._syncMenu(); this.setProfile(this.profile);
    }
    tab(t, quiet) {
      const S = this.scr.menu; if (S.dataset.tab === t && !quiet) return; S.dataset.tab = t; $$('.tab', S).forEach(b => b.classList.toggle('on', b.dataset.tab === t)); $$('.page', S).forEach(p => p.classList.toggle('on', p.dataset.p === t));
      if (t === 'settings') $('[data-p=settings]', S).appendChild(this.setEl); if (t === 'controls') $('[data-p=controls]', S).appendChild(this.ctlEl); if (!quiet) snd('click');
    }
    _syncMenu() {
      const S = this.scr.menu, u = this.setup, lo = BW.LOADOUTS.find(l => l.id === u.loadout) || BW.LOADOUTS[0], w = BW.WEAPONS[lo.prim], s2 = BW.WEAPONS[lo.sec]; store.set('bw_setup', u);
      $$('[data-mode]', S).forEach(b => { const on = b.dataset.mode === u.mode; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); $$('[data-diff]', S).forEach(b => { const on = +b.dataset.diff === u.diff; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); $$('[data-lo]', S).forEach(b => { const on = b.dataset.lo === lo.id; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      txt($('#df-d'), DIFF[u.diff][1]); $('#go-s').innerHTML = modeName(u.mode) + '<br>' + DIFF[u.diff][0]; $('#pl-g').innerHTML = this.gun(lo.prim, 1); txt($('#pl-n'), w.name); txt($('#pl-d'), lo.name.charAt(0) + lo.name.slice(1).toLowerCase() + ' loadout, with ' + s2.name);
      if (this._loShown === lo.id) return; this._loShown = lo.id; txt($('#lo-n'), w.name); txt($('#lo-c'), w.cls.charAt(0) + w.cls.slice(1).toLowerCase()); txt($('#lo-d'), w.desc);
      const g = $('#lo-g'); g.className = 'gun gb-' + lo.prim; void g.offsetWidth; g.classList.add('in');
      const box = $('#lo-s'); if (!box.firstChild) box.innerHTML = weaponStats(w).map(() => '<div class="stat"><div><span></span><b></b></div><div class="m"><i></i></div></div>').join('');
      weaponStats(w).forEach((s, i) => { const r = box.children[i]; $('span', r).textContent = s[0]; $('b', r).textContent = s[2]; $('.m i', r).style.transform = 'scaleX(' + clamp(s[1], 0.05, 1).toFixed(3) + ')'; });
      $('#lo-k').innerHTML = '<div>' + this.gun(lo.sec) + '<span><b>' + s2.name + '</b><small>Sidearm, ' + s2.mag + ' rounds</small></span></div><div>' + svg('frag') + '<span><b>Frag grenade</b><small>Thrown with G</small></span></div><div>' + svg('flash') + '<span><b>Flash grenade</b><small>Thrown with Q</small></span></div>';
    }
    deploy() { snd('start'); store.set('bw_setup', this.setup); this.on.start && this.on.start(Object.assign({}, this.setup)); }
    setProfile(p) {
      Object.assign(this.profile, p); const i = U.levelInfo(this.profile.xp), q = this.profile; $('#pf-n').textContent = 'Level ' + i.level + ', ' + rankName(i.level); $('#pf-x').textContent = q.matches ? 'K/D ' + (q.kills / Math.max(1, q.deaths)).toFixed(2) + '   Wins ' + q.wins + '/' + q.matches : Math.round(i.into) + ' / ' + i.need + ' XP'; bar($('#pf-b'), i.frac); $('#pf-r').innerHTML = rankSVG(i.level);
    }
    // Mode cards show the real map with a tactical sketch on top.
    _modeArt() {
      const S = this.scr.menu; if (!S || !MAP.cv) return; const L = this.L || {};
      $$('.mode', S).forEach(b => {
        const cv = $('canvas', b), w = 240, h = 330, k = this.k; cv.width = w * k; cv.height = h * k; const c = cv.getContext('2d'), m = b.dataset.mode, pm = w / (m === 'dom' ? 104 : 80); c.scale(k, k); c.fillStyle = '#0c1216'; c.fillRect(0, 0, w, h); c.save(); c.translate(w / 2, h * 0.33); c.imageSmoothingQuality = 'high'; drawBase(c, 0, -1, pm);
        c.fillStyle = 'rgba(9,14,18,.22)'; c.fillRect(-w, -h, w * 2, h * 2); c.lineCap = 'butt'; c.lineJoin = 'miter';
        const arrow = (x0, z0, x1, z1, wd, col) => { const a = Math.atan2(z1 - z0, x1 - x0), l = Math.hypot(x1 - x0, z1 - z0); c.save(); c.translate(x0, z0); c.rotate(a); c.beginPath(); c.moveTo(0, -wd * 0.35); c.lineTo(l - wd * 1.5, -wd * 0.5); c.lineTo(l - wd * 1.5, -wd * 1.15); c.lineTo(l, 0); c.lineTo(l - wd * 1.5, wd * 1.15); c.lineTo(l - wd * 1.5, wd * 0.5); c.lineTo(0, wd * 0.35); c.closePath(); const g = c.createLinearGradient(0, 0, l * 0.6, 0); g.addColorStop(0, col + '00'); g.addColorStop(1, col); c.fillStyle = g; c.fill(); c.restore(); };
        if (m === 'tdm') { arrow(-118, -58, -10, -46, 13, ALLY); arrow(-118, 34, -26, 12, 13, ALLY); arrow(118, -20, 14, -14, 13, FOE); arrow(118, 62, 16, 42, 13, FOE); }
        else if (m === 'dom') { const F = L.flags || [], ow = [ALLY, INK, FOE]; c.setLineDash([5, 5]); c.strokeStyle = 'rgba(242,244,241,.7)'; c.lineWidth = 1.5; c.beginPath(); F.forEach((f, i) => c[i ? 'lineTo' : 'moveTo'](f.x * pm, (f.z + 1) * pm)); c.stroke(); c.setLineDash([]); F.forEach((f, i) => { const x = f.x * pm, y = (f.z + 1) * pm; c.fillStyle = ow[i % 3] + '33'; c.beginPath(); c.arc(x, y, 27, 0, TAU); c.fill(); c.fillStyle = ow[i % 3]; c.beginPath(); c.arc(x, y, 16, 0, TAU); c.fill(); c.fillStyle = '#0a0e12'; c.font = this._font(20, 700); c.textAlign = 'center'; c.fillText(f.id, x, y + 7); }); }
        else { for (let i = 0; i < 9; i++) { const a = i / 9 * TAU + 0.35; arrow(Math.cos(a) * 128, Math.sin(a) * 128, Math.cos(a) * 52, Math.sin(a) * 52, 9, FOE); } c.strokeStyle = AMBER; c.lineWidth = 2.5; c.beginPath(); c.arc(0, 0, 40, 0, TAU); c.stroke(); c.fillStyle = 'rgba(255,181,69,.22)'; c.fill(); c.fillStyle = ALLY; for (const p of [[-12, -8], [10, -10], [-4, 12], [14, 9]]) { c.beginPath(); c.arc(p[0], p[1], 4.2, 0, TAU); c.fill(); } }
        c.restore();
      });
    }

    // ---------------------------------------------------------------- settings
    _buildSettings() {
      const root = mk('div', 'set'), s = this.settings; this._sync = [];
      const changed = (k, v) => { s[k] = v; store.set('bw_settings', s); this.on.settings && this.on.settings(s); };
      for (const [title, rows] of SET_UI) {
        const col = mk('div', '', '<h3>' + title + '</h3>', root);
        for (const r of rows) {
          const [kind, k, label] = r, id = 'st-' + k;
          if (kind === 'sl') { const e = mk('div', 'row sl', '<label for="' + id + '">' + label + '</label><output></output><input data-f type="range" id="' + id + '" min="' + r[3] + '" max="' + r[4] + '" step="' + r[5] + '">', col), i = $('input', e), o = $('output', e); const show = () => { i.style.setProperty('--p', ((i.value - r[3]) / (r[4] - r[3]) * 100).toFixed(1) + '%'); o.textContent = r[6](+i.value); }; i.addEventListener('input', () => { show(); changed(k, +i.value); }); i.addEventListener('change', () => snd('click')); this._sync.push(() => { i.value = s[k]; show(); }); }
          else if (kind === 'sw') { const e = mk('div', 'row', '<label>' + label + '</label><button data-f class="sw" role="switch" id="' + id + '" aria-label="' + label + '"></button>', col), b = $('button', e); const flip = () => { changed(k, !s[k]); b.setAttribute('aria-checked', s[k]); snd('click'); }; b.addEventListener('click', flip); $('label', e).addEventListener('click', flip); this._sync.push(() => b.setAttribute('aria-checked', s[k])); }
          else if (kind === 'sg') { const e = mk('div', 'row sg', '<label>' + label + '</label><div class="seg">' + r[3].map(q => '<button data-f data-v="' + q[0] + '">' + q[1] + '</button>').join('') + '</div>', col); const show = () => $$('button', e).forEach(b => { b.classList.toggle('on', b.dataset.v === s[k]); b.setAttribute('aria-pressed', b.dataset.v === s[k]); }); e.addEventListener('click', ev => { const b = ev.target.closest('button'); if (b) { changed(k, b.dataset.v); show(); snd('click'); } }); this._sync.push(show); }
          else { const e = mk('div', 'row', '<label>' + label + '</label><button data-f class="sw" role="switch" id="st-full" aria-label="' + label + '"></button>', col), b = $('button', e); const show = () => b.setAttribute('aria-checked', !!document.fullscreenElement); b.addEventListener('click', () => { snd('click'); try { const p = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); if (p && p.catch) p.catch(() => {}); } catch (err) { /* not available */ } }); document.addEventListener('fullscreenchange', show); show(); }
        }
      }
      const b = mk('button', 'btn', 'Restore defaults', root.lastChild); b.dataset.f = ''; b.addEventListener('click', () => { Object.assign(s, SET_DEF); store.set('bw_settings', s); this._sync.forEach(f => f()); snd('click'); this.on.settings && this.on.settings(s); });
      this._sync.forEach(f => f()); return root;
    }

    // ---------------------------------------------------------------- pause
    _buildPause() {
      const S = this.scr.pause = mk('section', 'scr pause ptr', '<div class="shade"></div><div class="wrap"><div class="ph">' + wm('PAUSED') + '<p id="ps-i"></p></div><div class="plist">' + [['resume', 'Resume'], ['settings', 'Settings'], ['controls', 'Controls'], ['restart', 'Restart match'], ['quit', 'Quit to menu']].map(b => '<button data-f data-a="' + b[0] + '">' + b[1] + '</button>').join('') + '</div><div class="psub"></div></div>', this.ui);
      const sub = $('.psub', S), btn = a => $('[data-a=' + a + ']', S); this._psub = t => { this._sub = t; $$('.plist button', S).forEach(b => b.classList.toggle('on', b.dataset.a === t)); if (t) { sub.textContent = ''; sub.appendChild(t === 'settings' ? this.setEl : this.ctlEl); } sub.classList.toggle('on', !!t); };
      this._unask = () => { for (const [a, t] of [['restart', 'Restart match'], ['quit', 'Quit to menu']]) { const b = btn(a); b.textContent = t; b.classList.remove('ask'); } };
      S.addEventListener('click', e => {
        const b = e.target.closest('[data-a]'); if (!b) return; const a = b.dataset.a;
        if (a === 'resume') { this._resume(); return; } if (a === 'settings' || a === 'controls') { this._unask(); snd('click'); this._psub(this._sub === a ? '' : a); return; }
        if (!b.classList.contains('ask')) { this._unask(); snd('click'); b.textContent = a === 'quit' ? 'Quit: are you sure?' : 'Restart: are you sure?'; b.classList.add('ask'); clearTimeout(this._askT); this._askT = setTimeout(this._unask, 3500); return; }
        this._unask(); snd('click'); if (a === 'restart') this.on.restart && this.on.restart(); else this._quit();
      });
    }
    _resume() { snd('back'); this.on.resume && this.on.resume(); }
    _quit() { this.on.quit && this.on.quit(); if (this.screen !== 'menu') this.show('menu'); }

    // ---------------------------------------------------------------- screens
    show(n) {
      const S = this.scr, prev = this.screen; this.screen = n; this.shownAt = performance.now();
      cls(S.loading, 'on', n === 'loading'); for (const k of ['menu', 'pause', 'death', 'end']) cls(S[k], 'on', n === k); cls(this.root, 'on', n === 'game' || n === 'death'); cls(this.root, 'dead', n === 'death');
      const a = document.activeElement; if (a && a !== document.body && a.blur) a.blur(); // a focused button must never react to SPACE in the game
      if (n !== 'game' && n !== 'death') { cls(this.board, 'on', false); cls(this.scope, 'on', false); this.scope.style.opacity = 0; this.scope.style.visibility = 'hidden'; this._scopeO = 0; }
      if (n === 'pause') { this._psub(''); this._unask(); const s = this.lastS; txt($('#ps-i'), s ? s.mode === 'survival' ? 'Holdout, wave ' + (s.wave || 1) : modeName(s.mode) + ', ' + s.score[0] + ' to ' + s.score[1] : ''); }
      if (n === 'menu') { this.reset(); if (prev !== 'menu' && this._sub !== undefined) this._psub(''); if (S.menu.dataset.tab === 'settings') $('[data-p=settings]', S.menu).appendChild(this.setEl); if (S.menu.dataset.tab === 'controls') $('[data-p=controls]', S.menu).appendChild(this.ctlEl); this._syncMenu(); }
      if (n === 'game') vis(this.e.fps, this.settings.fps);
    }

    // ---------------------------------------------------------------- keyboard
    _key(e) {
      const sc = this.screen; if (sc === 'game' || sc === 'loading' || e.ctrlKey || e.metaKey || e.altKey) return; const c = e.code, eat = () => { e.preventDefault(); e.stopImmediatePropagation(); };
      if (performance.now() - this.shownAt < 160) return; // the key press that opened this screen
      if (sc === 'death') { const m = /^(Digit|Numpad)([1-6])$/.exec(c); if (m && !e.repeat) { const l = BW.LOADOUTS[+m[2] - 1]; if (l) { this._pick(l.id); eat(); } } return; }
      const a = document.activeElement, range = a && a.type === 'range', dir = { ArrowUp: 0, KeyW: 0, ArrowRight: 1, KeyD: 1, ArrowDown: 2, KeyS: 2, ArrowLeft: 3, KeyA: 3 }[c];
      if (c === 'Escape' || (sc === 'pause' && c === 'KeyP')) { if (e.repeat) return; eat(); if (sc === 'pause') { if (this._sub && c === 'Escape') { snd('back'); this._psub(''); } else this._resume(); } else if (sc === 'menu' && this.scr.menu.dataset.tab !== 'play') { this.tab('play', true); snd('back'); } return; }
      if (sc === 'menu' && (c === 'KeyQ' || c === 'KeyE')) { eat(); const T = ['play', 'loadout', 'settings', 'controls'], i = T.indexOf(this.scr.menu.dataset.tab) + (c === 'KeyE' ? 1 : -1); if (T[i]) this.tab(T[i]); return; }
      if (dir !== undefined) { if (range && (dir === 1 || dir === 3)) { if (c[0] === 'K') { eat(); a[dir === 1 ? 'stepUp' : 'stepDown'](); a.dispatchEvent(new Event('input')); } else e.stopImmediatePropagation(); return; } eat(); this._nav(dir); return; }
      if (c === 'Enter' || c === 'NumpadEnter' || c === 'Space') { if (!a || a === document.body || !a.dataset || a.dataset.f === undefined) { eat(); if (e.repeat || c === 'Space') return; if (sc === 'menu') this.deploy(); else if (sc === 'pause') this._resume(); else if (sc === 'end') $('#e-again').click(); } else { e.stopImmediatePropagation(); if (e.repeat) e.preventDefault(); } }
    }
    // spatial keyboard navigation between focusable elements
    _nav(d) {
      const root = this.scr[this.screen]; if (!root) return; const L = $$('[data-f]', root).filter(e => e.checkVisibility ? e.checkVisibility({ visibilityProperty: true }) : e.offsetParent); if (!L.length) return;
      const a = document.activeElement; let cur = L.includes(a) ? a : null; if (!cur) { const f = this.screen === 'menu' ? L.find(e => !e.classList.contains('tab') && (e.classList.contains('on') || e.id === 'go')) || L[0] : L[0]; f.focus({ focusVisible: true }); snd('hover'); return; }
      const r = cur.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, dx = [0, 1, 0, -1][d], dy = [-1, 0, 1, 0][d]; let best = null, bs = 1e9;
      for (const e of L) { if (e === cur) continue; const q = e.getBoundingClientRect(); const gx = Math.max(q.left - r.right, r.left - q.right, 0), gy = Math.max(q.top - r.bottom, r.top - q.bottom, 0), ex = q.left + q.width / 2 - cx, ey = q.top + q.height / 2 - cy, al = ex * dx + ey * dy, main = dx ? gx : gy, side = dx ? gy : gx; if (al <= 2 || main <= 0 && (dx ? gy : gx) > 0) continue; const s = main + side * 2.6 + Math.abs(dx ? ey : ex) * 0.12; if (s < bs) { bs = s; best = e; } }
      if (best) { best.focus({ focusVisible: true }); snd('hover'); }
    }

    // ---------------------------------------------------------------- in-game HUD: construction
    _buildHud() {
      const R = this.root = mk('div', '', '', this.ui); R.id = 'hud';
      R.innerHTML = '<div class="wl" id="h-wl"></div><canvas id="cvx"></canvas><div class="fr"><div class="mm"><canvas></canvas></div><div class="mmf"><span>Scout drone</span><div class="xp"><div></div></div></div>' +
        '<div class="top"><canvas class="cmp"></canvas><div class="score"><div class="sd"><b></b><div class="bk"><i></i></div></div><div class="mid"><b></b><span></span></div><div class="sd e"><b></b><div class="bk"><i></i></div></div></div><div class="flags"></div></div>' +
        '<div class="fps"></div><div class="feed"></div><div class="sp">' + svg('shield') + '<span></span></div><div class="hp"><div class="h1">' + svg('plus') + '<b></b><span></span></div><div class="bk"><i class="gh"></i><i></i></div></div>' +
        '<div class="sk"></div><div class="am"><div class="a1"><div class="nm"><b></b><span></span></div><div class="ct"></div><div class="rs"></div></div><canvas class="bl"></canvas><div class="a2"><div class="fg">' + key('G', 1) + svg('frag') + '<b></b></div><div class="tc">' + key('Q', 1) + '<span></span><b></b></div><div class="ot">' + key('2', 1) + '<i class="gun"></i></div></div></div>' +
        '<div class="ban"><b></b><span></span></div><div class="med"></div><div class="sub"></div></div>' +
        '<div class="cc"><div class="cd"></div><div class="aim"></div><div class="hint"></div><div class="rel"><span></span><div class="xp"><div></div></div></div><div class="pop"><b></b></div><div class="prm"></div><div class="cap"><span></span><div class="xp"><div></div></div></div></div>';
      const q = s => $(s, R), e = this.e = { wl: q('#h-wl'), cvx: q('#cvx'), mm: q('.mm canvas'), mmf: q('.mmf'), mmb: q('.mmf .xp > div'), cmp: q('.cmp'), score: q('.score'), sa: q('.sd b'), sab: q('.sd i'), se: q('.sd.e b'), seb: q('.sd.e i'), tm: q('.mid b'), ti: q('.mid span'), flags: q('.flags'), fps: q('.fps'), feed: q('.feed'), sp: q('.sp'), spt: q('.sp span'), hp: q('.hp'), hpn: q('.hp b'), hpl: q('.hp .h1 span'), hpb: q('.hp .bk i:last-child'), hpg: q('.hp .gh'), sk: q('.sk'), am: q('.am'), nm: q('.nm b'), md: q('.nm span'), ct: q('.am .ct'), rs: q('.am .rs'), belt: q('.am .bl'), fg: q('.fg'), fgn: q('.fg b'), tc: q('.tc'), tci: q('.tc > span:nth-child(2)'), tcn: q('.tc b'), ot: q('.ot'), otg: q('.ot .gun'), otk: q('.ot .key'), ban: q('.ban'), bant: q('.ban b'), bans: q('.ban span'), med: q('.med'), sub: q('.sub'), aim: q('.aim'), cd: q('.cd'), hint: q('.hint'), rel: q('.rel'), relt: q('.rel span'), relb: q('.rel .xp > div'), pop: q('.pop'), popn: q('.pop b'), prm: q('.prm'), cap: q('.cap'), capt: q('.cap span'), capb: q('.cap .xp > div') };
      const flag = p => { const f = mk('div', 'fl', '<svg viewBox="0 0 38 38"><circle class="bg" cx="19" cy="19" r="14.500"/><circle class="pr" cx="19" cy="19" r="17" pathLength="100" transform="rotate(-90 19 19)"/></svg><b></b>', p); f.b = $('b', f); f.p = $('.pr', f); return f; };
      this.hf = [0, 1, 2].map(() => flag(e.flags)); this.wf = [0, 1, 2].map(() => { const w = mk('div', 'wf', '<i></i><span></span>', e.wl); w.f = flag(w); w.i = $('i', w); w.s = $('span', w); vis(w, false); return w; });
      this.wn = [0, 1, 2, 3].map(() => { const w = mk('div', 'wn', '<i></i>' + svg('frag'), e.wl); w.i = $('i', w); vis(w, false); return w; });
      this.tg = Array.from({ length: 10 }, () => { const w = mk('div', 'tg', '<span></span>', e.wl); w.s = w.firstChild; vis(w, false); return w; });
      this.arcs = Array.from({ length: 6 }, () => ({ a: 0, t: 9, k: 0 })); this.hm = { t: 9, k: 0 }; this.cap = -1; this.reset();
    }
    reset() {
      const e = this.e; this.feedL = []; e.feed.textContent = ''; this.popT = 9; this.popSum = 0; this.popShow = 0; $$('div', e.pop).forEach(d => d.remove()); vis(e.pop, false); this.medQ = []; this.medL = []; e.med.textContent = ''; this.banQ = []; this.banT = 0; cls(e.ban, 'on', false); this.subT = 0; cls(e.sub, 'on', false); this.arcs.forEach(a => { a.t = 9; }); this.hm.t = 9; this.hpG = 1; this.blind = 0; this._ammo0 = undefined; if (this.root) this.root.style.opacity = '';
    }

    // ---------------------------------------------------------------- per frame
    update(dt, s, cam) {
      this.lastS = s; const sc = this.screen; if (sc !== 'game' && sc !== 'death') return; this.t += dt; const e = this.e, dead = sc === 'death' || s.alive === false;
      if (this.blind > 0) { this.blind = Math.max(0, this.blind - dt * 0.45); opa(this.root, 1 - 0.9 * sat(this.blind * 1.6)); }
      this._score(s); this._compass(s); this._minimap(dt, s); this._timers(dt);
      this._world(s, cam, dead); { const g = dead ? 0 : s.scope || 0; this.sq = g > 0.9 ? Math.min(1, (this.sq || 0) + dt * 9) : g > 0 ? g : Math.max(0, (this.sq || 0) - dt * 14); if (this.sq > 0.02) this._scopeOn(s, this.sq); else if (this._scopeO) this._scopeOff(); }
      this._centre(dt, s, dead); vis(e.hp, !dead); vis(e.am, !dead); vis(e.sk, !dead); if (dead) vis(e.sp, false); if (!dead) { this._health(dt, s); this._ammo(s); this._streaks(s); }
      vis(e.fps, this.settings.fps); if (this.settings.fps) txt(e.fps, Math.round(s.fps || 0) + ' fps');
    }

    _score(s) {
      const e = this.e, sv = s.mode === 'survival'; cls(e.score, 'sv', sv);
      if (sv) { txt(e.tm, s.wave ? 'Wave ' + s.wave : 'Holdout'); const lv = s.lives >= 0 ? '  /  ' + (s.lives ? s.lives + (s.lives === 1 ? ' reinforcement' : ' reinforcements') : 'Last life') : ''; txt(e.ti, s.left > 0 ? s.left + (s.left === 1 ? ' hostile left' : ' hostiles left') + lv : (s.waveIn === undefined ? s.time : s.waveIn) > 0 ? (s.wave ? 'Next wave in ' : 'First wave in ') + Math.ceil(s.waveIn === undefined ? s.time : s.waveIn) : 'Get ready'); cls(e.tm, 'hot', false); }
      else {
        const lim = s.limit || 100; txt(e.sa, String(s.score[0] | 0)); txt(e.se, String(s.score[1] | 0)); bar(e.sab, s.score[0] / lim); bar(e.seb, s.score[1] / lim); const t = Math.max(0, Math.ceil(s.time || 0)); if (this._tm !== t) { this._tm = t; txt(e.tm, U.fmtTime(t)); cls(e.tm, 'hot', t <= 30); }
        if (this._lim !== lim || this._lm !== s.mode) { this._lim = lim; this._lm = s.mode; txt(e.ti, 'First to ' + lim); }
      }
      const F = s.flags, on = s.mode === 'dom' && F && F.length > 0; vis(e.flags, on); if (on) for (let i = 0; i < 3; i++) { vis(this.hf[i], F[i]); if (F[i]) this._flag(this.hf[i], F[i]); }
      // capture progress of the flag the player stands on
      let f = null; if (on && s.onFlag !== null && s.onFlag !== undefined && s.onFlag !== false && s.onFlag !== -1) f = typeof s.onFlag === 'object' ? s.onFlag : typeof s.onFlag === 'number' ? F[s.onFlag] : F.find(q => q.id === s.onFlag);
      const cont = f && f.contested, busy = f && f.owner !== 0 && !cont, show = !!f && (cont || busy || f.prog > 0 && f.prog < 1 && f.capTeam === 1); vis(e.cap, show); cls(e.ban, 'dom', on); cls(e.ban, 'dn', show);
      if (show) { cls(e.cap, 'ct', cont); cls(e.cap, 't1', !cont && f.capTeam === 1); const st = cont ? 1 : f.capTeam === 1 ? 2 : f.owner === 1 ? 3 : 0; if (this._cs !== st + f.id) { this._cs = st + f.id; txt(e.capt, [f.id + ': capturing', f.id + ': contested', f.id + ': losing it', f.id + ': capturing'][st]); } bar(e.capb, f.prog || 0); }
    }
    _flag(el, f) {
      txt(el.b, f.id); cls(el, 'o0', f.owner === 0); cls(el, 'o1', f.owner === 1); cls(el, 'ct', f.contested); const p = f.capTeam !== f.owner && f.prog > 0 && f.prog < 1 ? Math.round(f.prog * 50) * 2 : 0; if (el._p !== p) { el._p = p; el.p.style.strokeDashoffset = 100 - p; } const cp = f.capTeam === 1 ? 1 : 0; if (el._cp !== cp) { el._cp = cp; el.p.style.stroke = cp ? FOE : ALLY; }
    }

    _compass(s) {
      const c = this.cC, k = this.k, P = 4.2, hd = ((-s.yaw / D2R) % 360 + 360) % 360, W = c.canvas.width, H = c.canvas.height; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, W, H); c.drawImage(this.strip, -Math.round((hd + 70) * P * k - W / 2), 0); c.setTransform(k, 0, 0, k, W / 2, 0);
      const B = s.blips; if (B) { c.fillStyle = FOE; for (let i = 0; i < B.length; i++) { const b = B[i]; if (b.team !== 1 || !(b.k > 0.05)) continue; const a = U.angDiff(-s.yaw, Math.atan2(b.x - s.x, -(b.z - s.z))) / D2R * P; if (Math.abs(a) < 280) { c.globalAlpha = Math.min(1, b.k); c.beginPath(); c.moveTo(a, 25); c.lineTo(a + 5, 30.5); c.lineTo(a, 36); c.lineTo(a - 5, 30.5); c.fill(); } } c.globalAlpha = 1; }
      if (s.mode === 'dom' && s.flags) { c.font = this._font(14, 700); c.textAlign = 'center'; const X = this._cx || (this._cx = [0, 0, 0, 0, 0, 0]); for (let i = 0; i < s.flags.length; i++) { const f = s.flags[i]; let a = clamp(U.angDiff(-s.yaw, Math.atan2(f.x - s.x, -(f.z - s.z))) / D2R * P, -262, 262); for (let j = 0; j < i; j++) if (Math.abs(a - X[j]) < 19) a = X[j] + (a < X[j] ? -19 : 19); X[i] = a; c.fillStyle = f.owner === 0 ? ALLY : f.owner === 1 ? FOE : INK; c.beginPath(); c.arc(a, 28, 9, 0, TAU); c.fill(); c.fillStyle = '#0a0e12'; c.fillText(f.id, a, 33); } }
      c.fillStyle = AMBER; c.beginPath(); c.moveTo(-5, 0); c.lineTo(5, 0); c.lineTo(0, 6.5); c.fill();
    }

    _minimap(dt, s) {
      const c = this.cM, k = this.k, S = 220, pm = S / 62, cx = S / 2, cy = S * 0.58; c.setTransform(k, 0, 0, k, 0, 0); c.fillStyle = '#0c1216'; c.fillRect(0, 0, S, S); c.save(); c.translate(cx, cy);
      // view wedge under the icons, map rotated so that the heading points up
      c.save(); c.rotate(s.yaw); drawBase(c, s.x, s.z, pm); c.restore();
      if (!this._wedge) { const g = c.createRadialGradient(0, 0, 4, 0, 0, 105); g.addColorStop(0, 'rgba(255,240,214,.34)'); g.addColorStop(1, 'rgba(255,240,214,0)'); this._wedge = g; } c.fillStyle = this._wedge; c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, 110, -PI / 2 - 0.66, -PI / 2 + 0.66); c.fill();
      const cs = Math.cos(s.yaw), sn = Math.sin(s.yaw), m = 9, L = -cx + m, R = S - cx - m, T = -cy + m, B = S - cy - m;
      if (s.uav > 0) { this.swp = ((this.swp || 0) + dt * 0.55) % 1; const r = this.swp * 175; c.strokeStyle = 'rgba(120,205,255,' + (0.75 * (1 - this.swp)).toFixed(2) + ')'; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.stroke(); c.strokeStyle = 'rgba(120,205,255,' + (0.22 * (1 - this.swp)).toFixed(2) + ')'; c.lineWidth = 12; c.beginPath(); c.arc(0, 0, Math.max(0, r - 7), 0, TAU); c.stroke(); }
      if (s.mode === 'dom' && s.flags) { c.font = this._font(15, 700); c.textAlign = 'center'; for (let i = 0; i < s.flags.length; i++) { const f = s.flags[i], dx = (f.x - s.x) * pm, dz = (f.z - s.z) * pm, x = clamp(dx * cs - dz * sn, L + 3, R - 3), y = clamp(dx * sn + dz * cs, T + 3, B - 3); c.fillStyle = 'rgba(8,12,15,.75)'; c.beginPath(); c.arc(x, y, 11, 0, TAU); c.fill(); c.fillStyle = f.owner === 0 ? ALLY : f.owner === 1 ? FOE : INK; c.beginPath(); c.arc(x, y, 9, 0, TAU); c.fill(); c.fillStyle = '#0a0e12'; c.fillText(f.id, x, y + 5.3); } }
      const Q = s.blips; if (Q) for (let i = 0; i < Q.length; i++) {
        const b = Q[i], dx = (b.x - s.x) * pm, dz = (b.z - s.z) * pm; let x = dx * cs - dz * sn, y = dx * sn + dz * cs;
        if (b.team === 0) { if (x < L || x > R || y < T || y > B) { x = clamp(x, L, R); y = clamp(y, T, B); c.globalAlpha = 0.55; } c.save(); c.translate(x, y); c.rotate(s.yaw - (b.yaw || 0)); c.beginPath(); c.moveTo(0, -7); c.lineTo(5.2, 5.4); c.lineTo(0, 2.6); c.lineTo(-5.2, 5.4); c.closePath(); c.fillStyle = b.fire > 0.1 ? '#fff' : ALLY; c.fill(); c.lineWidth = 1.3; c.strokeStyle = 'rgba(6,14,22,.85)'; c.stroke(); c.restore(); c.globalAlpha = 1; }
        else if (b.k > 0.02) { const out = x < L || x > R || y < T || y > B; x = clamp(x, L, R); y = clamp(y, T, B); c.globalAlpha = sat(b.k * 1.2) * (out ? 0.7 : 1); if (b.fire > 0.05) { c.strokeStyle = FOE; c.lineWidth = 1.5; c.beginPath(); c.arc(x, y, 5 + (1 - b.fire) * 9, 0, TAU); c.stroke(); } c.beginPath(); c.arc(x, y, out ? 3.6 : b.kind === 'heavy' ? 7 : 5, 0, TAU); c.fillStyle = FOE; c.fill(); c.lineWidth = 1.4; c.strokeStyle = 'rgba(30,2,0,.85)'; c.stroke(); c.globalAlpha = 1; }
      }
      if (s.nades) for (let i = 0; i < s.nades.length; i++) { const n = s.nades[i], dx = (n.x - s.x) * pm, dz = (n.z - s.z) * pm; c.fillStyle = AMBER; c.fillRect(dx * cs - dz * sn - 2, dx * sn + dz * cs - 2, 4, 4); }
      c.beginPath(); c.moveTo(0, -9.5); c.lineTo(7, 7.5); c.lineTo(0, 3.6); c.lineTo(-7, 7.5); c.closePath(); c.fillStyle = AMBER; c.fill(); c.lineWidth = 1.6; c.strokeStyle = 'rgba(12,8,0,.9)'; c.stroke();
      // north marker slides along the frame
      { const nx = sn, ny = -cs, f = Math.min(nx > 0 ? (S - cx - 10) / nx : nx < 0 ? (-cx + 10) / nx : 1e9, ny > 0 ? (S - cy - 10) / ny : ny < 0 ? (-cy + 10) / ny : 1e9), x = nx * f, y = ny * f; c.fillStyle = 'rgba(8,12,15,.8)'; c.beginPath(); c.arc(x, y, 9.5, 0, TAU); c.fill(); c.fillStyle = INK; c.font = this._font(14, 700); c.textAlign = 'center'; c.fillText('N', x, y + 5); }
      c.restore(); vis(this.e.mmf, s.uav > 0); if (s.uav > 0) { if (!this.uavMax) { const q = (s.streaks || []).find(z => streakIcon(z) === 'uav'); txt($('span', this.e.mmf), q ? q.name : 'Scout drone'); } this.uavMax = Math.max(this.uavMax || 0, s.uav); bar(this.e.mmb, s.uav / this.uavMax); } else this.uavMax = 0;
    }

    _health(dt, s) {
      const e = this.e, mx = s.maxHp || 100, f = sat(s.hp / mx), hp = Math.ceil(Math.max(0, s.hp)); txt(e.hpn, String(hp)); bar(e.hpb, f); this.hpG = f > this.hpG ? f : Math.max(f, this.hpG - dt * 0.55); bar(e.hpg, this.hpG); const lo = f < 0.35; cls(e.hp, 'crit', lo); opa(e.hp, f >= 1 ? 0.72 : 1); txt(e.hpl, lo ? 'Critical' : '');
      const sp = s.spawnProt > 0; vis(e.sp, sp); if (sp) txt(e.spt, 'Protected ' + s.spawnProt.toFixed(1));
    }

    _ammo(s) {
      const e = this.e, w = s.wep; if (!w) { vis(e.am, false); return; } const W = BW.WEAPONS[w.id] || {}, a = w.ammo | 0, mag = w.mag || 1, low = a <= Math.max(1, Math.floor(mag * 0.25));
      if (this._wid !== w.id) { this._wid = w.id; txt(e.nm, w.name || W.name || ''); const m = w.mode || W.mode; e.md.innerHTML = ({ auto: '<i></i><i></i><i></i>', semi: '<i></i>', pump: '<i></i>', bolt: '<i></i>' }[m] || '<i></i>') + '&nbsp;' + ({ auto: 'Auto', semi: 'Semi-auto', pump: 'Pump action', bolt: 'Bolt action' }[m] || esc(m)); }
      txt(e.ct, String(a)); txt(e.rs, String(w.res | 0)); cls(e.am, 'low', low);
      if (this._am !== a) { if (a < this._am) { e.ct.style.animation = 'none'; this._bump = 2; } this._am = a; } else if (this._bump) { if (--this._bump === 0) e.ct.style.animation = 'bump .12s'; }
      const sig = w.id + a + '/' + mag; if (this._bsig !== sig) {
        this._bsig = sig; const c = this.cB, k = this.k; c.setTransform(k, 0, 0, k, 0, 0); c.clearRect(0, 0, 300, 19); const n = Math.min(mag, 50), per = mag / n, pl = W.pellets, bw = clamp(300 / n * 0.62, 2.6, pl ? 12 : 9), st = Math.min(300 / n, bw * 1.75), full = Math.ceil(a / per); c.shadowColor = 'rgba(0,0,0,.6)'; c.shadowBlur = 2 * k;
        for (let i = 0; i < n; i++) { const x = 300 - (i + 1) * st + (st - bw), on = i < full; c.globalAlpha = on ? 1 : 0.28; c.fillStyle = on ? low ? FOE : INK : INK; if (pl) { c.fillRect(x, 2, bw, 11); c.fillStyle = on ? AMBER : INK; c.fillRect(x, 14, bw, 4); } else { const t = bw * 0.9; c.beginPath(); c.moveTo(x, 18); c.lineTo(x, 3 + t); c.quadraticCurveTo(x, 3, x + bw / 2, 1.5); c.quadraticCurveTo(x + bw, 3, x + bw, 3 + t); c.lineTo(x + bw, 18); c.fill(); } } c.globalAlpha = 1; c.shadowBlur = 0;
      }
      txt(e.fgn, String(s.frags | 0)); cls(e.fg, 'none', !(s.frags > 0)); txt(e.tcn, String(s.tacs | 0)); cls(e.tc, 'none', !(s.tacs > 0)); const tk = s.tacKind || 'flash'; if (this._tk !== tk) { this._tk = tk; e.tci.innerHTML = svg(I[tk] ? tk : 'flash'); }
      const o = s.other; vis(e.ot, !!o); if (o && this._oid !== o.id) { this._oid = o.id; e.otg.className = 'gun gi-' + o.id; txt(e.otk, (BW.WEAPONS[o.id] || {}).pistol ? '2' : '1'); }
    }

    _streaks(s) {
      const K = s.streaks || [], e = this.e; let id = ''; for (let i = 0; i < K.length; i++) id += K[i].id + K[i].need;
      if (this._sid !== id) { this._sid = id; e.sk.textContent = ''; this.sk = K.map((q, i) => { const d = mk('div', 'ss', svg(streakIcon(q)) + '<span class="key">' + (3 + i) + '</span><em></em><div class="xp"><div></div></div>', e.sk); d.n = $('em', d); d.b = $('.xp > div', d); return d; }); }
      for (let i = 0; i < K.length; i++) { const q = K[i], d = this.sk[i], have = +q.have || 0; cls(d, 'rdy', have > 0 && !q.active); cls(d, 'act', q.active); txt(d.n, q.active ? '' : have > 1 ? '\u00d7' + have : have ? '' : String(q.need)); bar(d.b, (s.streak || 0) / (q.need || 1)); }
    }

    // ---------------------------------------------------------------- centre of the screen
    _centre(dt, s, dead) {
      const e = this.e, c = this.cX, k = this.k, w = s.wep || {}, W = BW.WEAPONS[w.id] || {}, hm = this.hm; hm.t += dt; let live = hm.t < 0.5; for (const a of this.arcs) { a.t += dt; if (a.t < 1.5) live = true; }
      const vf = Math.tan((s.fov || 60) * D2R / 2), gap = clamp(Math.tan((s.spread || 0) * D2R) / vf * this.h / 2 / this.u, 2.5, 190), hk = this.hk = U.damp(this.hk === undefined ? 1 : this.hk, s.hands ? 0 : 1, 16, dt), cook = dead ? 0 : s.cook || 0, al = dead ? 0 : (1 - U.smooth(0.25, 0.75, s.ads || 0)) * hk, ty = W.pellets ? 1 : W.sight === 'scope' ? 2 : W.pistol ? 3 : W.snd === 'lmg' ? 4 : W.snd === 'smg' ? 5 : 0, tm = s.aimAt === 1 ? 1 : s.aimAt === 0 ? 2 : 0;
      const sig = Math.round(gap * 3) + 1000 * Math.round(al * 20) + 1e5 * ty + 1e6 * tm + 1e7 * Math.round(cook * 60);
      if (live || this._live || sig !== this._sig) {
        this._sig = sig; this._live = live; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, c.canvas.width, c.canvas.height); c.setTransform(k, 0, 0, k, c.canvas.width / 2, c.canvas.height / 2);
        for (const a of this.arcs) if (a.t < 1.5) { c.save(); c.rotate(-(a.a - s.yaw)); c.globalAlpha = sat(a.k) * (a.t < 0.06 ? 1 : 1 - U.smooth(0.55, 1.5, a.t)); const q = 1 + 0.10 * Math.max(0, 1 - a.t * 6); c.scale(q, q); c.drawImage(this.cres, -120, -200, 240, 70); c.restore(); } c.globalAlpha = 1;
        if (al > 0.01) { c.globalAlpha = al; this._cross(c, ty, gap, tm === 1 ? '#ff5645' : tm === 2 ? '#8fd0ff' : '#ffffff'); c.globalAlpha = 1; }
        if (cook > 0) { c.lineWidth = 6; c.strokeStyle = 'rgba(8,12,15,.6)'; c.beginPath(); c.arc(0, 0, 26, 0, TAU); c.stroke(); c.lineWidth = 3; c.strokeStyle = cook > 0.7 ? FOE : AMBER; c.beginPath(); c.arc(0, 0, 26, -PI / 2, -PI / 2 + TAU * (1 - cook)); c.stroke(); }
        if (hm.t < 0.5) {
          const d = hm.k === 2 ? 0.5 : hm.k === 1 ? 0.36 : 0.26, q = hm.t / d; if (q < 1) {
            const p = 1 - Math.pow(1 - Math.min(1, q * 2.2), 3), r0 = hm.k === 2 ? 8 + p * 7 : 6 + p * 4, ln = hm.k === 2 ? 13 : hm.k === 1 ? 10 : 8; c.globalAlpha = q < 0.45 ? 1 : 1 - (q - 0.45) / 0.55; c.lineCap = 'butt';
            for (let pass = 0; pass < 2; pass++) { c.strokeStyle = pass ? hm.k === 2 ? '#ff4b3a' : hm.k === 1 ? '#ffc45e' : '#fff' : 'rgba(0,0,0,.6)'; c.lineWidth = (hm.k ? 2.8 : 2.1) + (pass ? 0 : 1.8); c.beginPath(); for (let i = 0; i < 4; i++) { const a = PI / 4 + i * PI / 2, cs = Math.cos(a), sn = Math.sin(a); c.moveTo(cs * r0, sn * r0); c.lineTo(cs * (r0 + ln), sn * (r0 + ln)); } c.stroke(); }
            if (hm.k === 2) { c.strokeStyle = 'rgba(255,75,58,.8)'; c.lineWidth = 1.6; const rr = 14 + p * 22; c.globalAlpha *= 1 - q; c.beginPath(); for (let i = 0; i < 4; i++) { const a = i * PI / 2; c.moveTo(Math.cos(a - 0.45) * rr, Math.sin(a - 0.45) * rr); c.arc(0, 0, rr, a - 0.45, a + 0.45); } c.stroke(); } else if (hm.k === 1) { c.fillStyle = '#ffc45e'; c.beginPath(); c.arc(0, 0, 2.2, 0, TAU); c.fill(); }
            c.globalAlpha = 1;
          }
        }
      }
      const cd = !dead && s.pre > 0 ? Math.ceil(s.pre) : 0; if (this._cd !== cd) { this._cd = cd; vis(e.cd, cd > 0 && cd <= 3); if (cd) e.cd.innerHTML = '<b>' + cd + '</b>'; }
      // name of whoever is under the crosshair
      const nm = !dead && s.aimName && s.aimAt >= 0 ? s.aimName : ''; vis(e.aim, nm); if (nm) { txt(e.aim, nm); cls(e.aim, 't0', s.aimAt === 0); cls(e.aim, 't1', s.aimAt === 1); }
      // reload bar, ammunition hints
      const re = !dead && w.reload >= 0 && w.reload <= 1; vis(e.rel, re); if (re) { txt(e.relt, 'Reloading'); bar(e.relb, w.reload); }
      const lowA = w.ammo <= Math.max(1, Math.floor((w.mag || 1) * 0.25)), hint = dead || re || !w.id ? 0 : w.ammo <= 0 ? w.res > 0 ? 1 : 2 : lowA ? w.res > 0 ? 3 : 4 : 0; if (this._hint !== hint) { this._hint = hint; vis(e.hint, hint); if (hint) { e.hint.innerHTML = [, key('R') + '<b>Reload</b>', '<b>No ammunition</b>', key('R', 1) + '<span>Low ammunition</span>', '<span>Last rounds</span>'][hint]; cls(e.hint, 'warn', hint < 3); } }
      const pr = dead ? '' : s.prompt || ''; if (this._pr !== pr) { this._pr = pr; vis(e.prm, pr); if (pr) { const m = /^\s*\[([^\]]+)\]\s*(.*)$/.exec(pr) || /^(?:Press|Hold)\s+(\w)\s+(?:to\s+)?(.*)$/i.exec(pr); e.prm.innerHTML = key(m ? m[1] : 'F') + '<span>' + esc(m ? m[2] : pr) + '</span>'; } }
    }
    _cross(c, ty, g, col) {
      c.lineCap = 'butt'; const dot = ty === 0 || ty === 1 || ty === 3 || ty === 5, L = [9, 0, 12, 7, 14, 7][ty];
      for (let p = 0; p < 2; p++) {
        c.strokeStyle = c.fillStyle = p ? col : 'rgba(0,0,0,.5)'; c.lineWidth = p ? 2 : 4; const x = p ? 0 : 1; c.beginPath();
        if (ty === 1) { const r = Math.max(9, g); for (let i = 0; i < 4; i++) { const a = i * PI / 2 + PI / 4, q = 0.52 + (p ? 0 : 0.8 / r); c.moveTo(Math.cos(a - q) * r, Math.sin(a - q) * r); c.arc(0, 0, r, a - q, a + q); } }
        else { c.moveTo(-g - x * -1, 0); c.moveTo(-(g - x), 0); c.lineTo(-(g + L + x), 0); c.moveTo(g - x, 0); c.lineTo(g + L + x, 0); c.moveTo(0, g - x); c.lineTo(0, g + L + x); if (ty !== 3) { c.moveTo(0, -(g - x)); c.lineTo(0, -(g + L + x)); } if (ty === 4) { c.moveTo(-(g + L), -5 - x); c.lineTo(-(g + L), 5 + x); c.moveTo(g + L, -5 - x); c.lineTo(g + L, 5 + x); } }
        c.stroke(); if (dot) { c.beginPath(); c.arc(0, 0, p ? 1.3 : 2.4, 0, TAU); c.fill(); }
      }
    }

    // ---------------------------------------------------------------- markers in the world
    _proj(cam, x, y, z) { // â†’ this.px, py (CSS pixels from the screen centre), this.pz (distance in front, negative = behind)
      const v = cam.matrixWorldInverse.elements, p = cam.projectionMatrix.elements, a = v[0] * x + v[4] * y + v[8] * z + v[12], b = v[1] * x + v[5] * y + v[9] * z + v[13], d = -(v[2] * x + v[6] * y + v[10] * z + v[14]), q = Math.max(0.05, Math.abs(d)); this.pz = d; this.px = a * p[0] / q * this.w / 2; this.py = -b * p[5] / q * this.h / 2;
    }
    _world(s, cam, dead) {
      if (!cam) return; cam.updateMatrixWorld(); const hw = this.w / 2, hh = this.h / 2, u = this.u, sc = s.scope > 0.5, F = s.mode === 'dom' && s.flags ? s.flags : null;
      for (let i = 0; i < 3; i++) {
        const w = this.wf[i], f = F && F[i], on = f && !sc && !dead && !(s.onFlag === f || s.onFlag === f.id || s.onFlag === i); vis(w, on); if (!on) continue; const ds = Math.hypot(f.x - s.x, f.z - s.z); this._proj(cam, f.x, (f.y || 0) + 3.4 + Math.min(2.5, ds * 0.03), f.z);
        let x = this.px, y = this.py; const rx = Math.min(hw, this.fw / 2) - 60 * u, rt = -hh + 196 * u, rb = hh - 215 * u; let off = this.pz < 0.1; if (off) y = Math.abs(y) + hh; // behind: push to the lower edge
        if (off || Math.abs(x) > rx || y < rt || y > rb) { const t = Math.min(1, rx / Math.max(1, Math.abs(x)), (y > 0 ? rb : -rt) / Math.max(1, Math.abs(y))); off = off || Math.abs(x) > rx || y > rb; const ang = Math.atan2(y, x); x *= t; y *= t; if (off) rot(w.i, ang, 2.7); }
        vis(w.i, off); this._flag(w.f, f); const m = Math.round(ds); if (w._m !== m) { w._m = m; txt(w.s, m + ' m'); } vis(w.s, !off); for (let j = 0; j < i; j++) { const o = this.wf[j]; if (o._d === false || Math.abs(o._wx - x) > 38 * u || Math.abs(o._wy - y) > 58 * u) continue; if (ds > o._ds) y = o._wy - 58 * u; else x = o._wx + (x < o._wx ? -40 : 40) * u; } w._wx = x; w._wy = y; w._ds = ds; put(w, x + hw, y + hh); const cd = Math.hypot(x, y) / u; opa(w, (cd < 130 ? 0.3 + 0.6 * cd / 130 : 0.95) * (s.ads > 0.6 ? 0.7 : 1));
      }
      const T = s.tags || []; let n = 0; if (!sc) for (let i = 0; i < T.length && n < this.tg.length; i++) { const t = T[i]; if (t.team !== 0) continue; this._proj(cam, t.x, t.y, t.z); if (this.pz < 0.6 || Math.abs(this.px) > hw || Math.abs(this.py) > hh) continue; const w = this.tg[n++], cd = Math.hypot(this.px, this.py) / u; let nm = this.pz < 45 || cd < 60 ? t.name : ''; w._tx = this.px; w._ty = this.py; w._tz = this.pz; if (nm) for (let j = 0; j < n - 1; j++) { const o = this.tg[j]; if (!o._tn || Math.abs(o._tx - this.px) > 74 * u || Math.abs(o._ty - this.py) > 17 * u) continue; if (o._tz <= this.pz) { nm = ''; break; } o._tn = ''; txt(o.s, ''); } w._tn = nm; vis(w, true); txt(w.s, nm); put(w, this.px + hw, this.py + hh - 4 * u); opa(w, clamp(1.15 - this.pz / 90, 0.45, 1) * (cd < 90 && s.ads > 0.5 ? 0.4 : 1)); } for (; n < this.tg.length; n++) vis(this.tg[n], false);
      const N = s.nades || []; n = 0; if (!dead) for (let i = 0; i < N.length && n < this.wn.length; i++) { const g = N[i]; if (g.kind === 'smoke') continue; const dx = g.x - s.x, dz = g.z - s.z, d = Math.hypot(dx, dz); if (d > 10 || Math.abs(g.y - s.y) > 4) continue; const a = U.angDiff(s.yaw, Math.atan2(-dx, -dz)), w = this.wn[n++], r = 150 * u, x = -Math.sin(a) * r, y = -Math.cos(a) * r; vis(w, true); put(w, x + hw, y + hh); rot(w.i, Math.atan2(y, x), 2.9); opa(w, clamp(1.5 - d / 10, 0.45, 1)); } for (; n < this.wn.length; n++) vis(this.wn[n], false);
    }

    // ---------------------------------------------------------------- sniper scope
    _buildScope() { const S = this.scope = mk('div', '', '<canvas></canvas><div class="br"><span>Hold breath with SHIFT</span><div class="xp"><div></div></div></div>'); S.id = 'scope'; this.ui.insertBefore(S, this.root); this.scv = $('canvas', S); this.brk = $('.br', S); this.brb = $('.xp > div', S); this._scopeO = 0; }
    _scopeOff() { this._scopeO = 0; this.scope.style.visibility = 'hidden'; opa(this.scope, 0); }
    _scopeOn(s, q) {
      const S = this.scope, key = this.w + 'x' + this.h + ':' + Math.round(s.fov); if (this._scopeKey !== key && (q > 0.9 && s.fov < 45 || !this._scopeKey)) { this._scopeKey = key; this._drawScope(s.fov); }
      if (!this._scopeO) { this._scopeO = 1; S.style.visibility = 'visible'; } opa(S, U.smooth(0.15, 0.7, q)); const z = Math.round((1.22 - 0.22 * U.smooth(0, 1, q)) * 200) / 200; if (this._sz !== z) { this._sz = z; this.scv.style.transform = z === 1 ? '' : 'scale(' + z + ')'; }
      const b = s.breath === undefined ? 1 : s.breath; bar(this.brb, b); cls(this.brk, 'crit', b < 0.3); opa(this.brk, b < 0.995 ? 1 : 0.65);
    }
    _drawScope(fov) {
      const cv = this.scv, d = this.dpr, w = cv.width = Math.round(this.w * d), h = cv.height = Math.round(this.h * d), c = cv.getContext('2d'), cx = w / 2, cy = h / 2, R = h * 0.468, k = this.k, lw = Math.max(1, Math.round(k)); c.fillStyle = '#020304'; c.fillRect(0, 0, w, h);
      c.globalCompositeOperation = 'destination-out'; c.beginPath(); c.arc(cx, cy, R, 0, TAU); c.fill(); c.globalCompositeOperation = 'source-over';
      let g = c.createRadialGradient(cx, cy, R * 0.52, cx, cy, R * 1.002); g.addColorStop(0, 'rgba(2,4,6,0)'); g.addColorStop(0.55, 'rgba(2,4,6,.10)'); g.addColorStop(0.82, 'rgba(2,4,6,.42)'); g.addColorStop(0.95, 'rgba(2,4,6,.86)'); g.addColorStop(1, 'rgba(2,4,6,1)'); c.fillStyle = g; c.beginPath(); c.arc(cx, cy, R * 1.003, 0, TAU); c.fill();
      // chromatic rim and faint coating reflections
      c.globalCompositeOperation = 'lighter'; c.lineWidth = 5 * k; for (const [col, r] of [['255,70,30,.07', 0.945], ['50,120,255,.10', 0.962]]) { c.strokeStyle = 'rgba(' + col + ')'; c.beginPath(); c.arc(cx, cy, R * r, 0, TAU); c.stroke(); }
      c.lineWidth = 7 * k; g = c.createLinearGradient(cx - R, cy - R, cx, cy); g.addColorStop(0, 'rgba(150,190,255,.30)'); g.addColorStop(1, 'rgba(150,190,255,0)'); c.strokeStyle = g; c.beginPath(); c.arc(cx, cy, R * 0.985, PI * 1.02, PI * 1.45); c.stroke(); g = c.createLinearGradient(cx + R, cy + R, cx, cy); g.addColorStop(0, 'rgba(255,190,110,.22)'); g.addColorStop(1, 'rgba(255,190,110,0)'); c.strokeStyle = g; c.beginPath(); c.arc(cx, cy, R * 0.985, PI * 0.08, PI * 0.42); c.stroke(); c.globalCompositeOperation = 'source-over';
      // reticle: real mil spacing for this magnification, one mark every five mils
      const X = Math.round(cx) + (lw % 2 ? 0.5 : 0), Y = Math.round(cy) + (lw % 2 ? 0.5 : 0), mil = h / 2 / Math.tan(fov * D2R / 2) * 0.001, st = mil * 5, ln = (x0, y0, x1, y1, t) => { c.lineWidth = t; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); }; c.strokeStyle = c.fillStyle = 'rgba(4,6,8,.94)';
      const post = R * 0.52, th = 4 * lw; ln(X - R, Y, X - post, Y, th); ln(X + post, Y, X + R, Y, th); ln(X, Y + post, X, Y + R, th); const gp = 5 * k; ln(X - post, Y, X - gp, Y, lw); ln(X + gp, Y, X + post, Y, lw); ln(X, Y + gp, X, Y + post, lw); ln(X, Y - R * 0.98, X, Y - gp, lw);
      c.font = this._font(Math.round(11.5 * k)); c.textAlign = 'left'; for (let i = 1; i * st < post; i++) { const q = i * st, l = i % 2 ? 4 * k : 8 * k; ln(X - q, Y - l, X - q, Y + l, lw); ln(X + q, Y - l, X + q, Y + l, lw); const wd = (6 + i * 3.2) * k; ln(X - (i % 2 ? 4 * k : wd), Y + q, X + (i % 2 ? 4 * k : wd), Y + q, lw); if (i < 7) ln(X - 4 * k, Y - q, X + 4 * k, Y - q, lw); if (i % 2 === 0) { c.fillText(i * 5, X + wd + 4 * k, Y + q + 4 * k); for (const sg of [-1, 1]) { c.beginPath(); c.arc(X + sg * wd * 0.5, Y + q, 1.4 * k, 0, TAU); c.fill(); } } }
      c.fillStyle = '#ff3b24'; c.shadowColor = '#ff3b24'; c.shadowBlur = 5 * k; c.beginPath(); c.arc(cx, cy, 1.7 * k, 0, TAU); c.fill(); c.shadowBlur = 0;
    }

    // ---------------------------------------------------------------- events
    hit(k) { this.hm.k = k === 'kill' ? 2 : k === 'head' ? 1 : 0; this.hm.t = 0; }
    hurtFrom(rel, amount) { const yaw = this.lastS ? this.lastS.yaw : 0, a = yaw + rel, L = this.arcs; let b = L.find(q => q.t < 1.2 && Math.abs(U.angDiff(q.a, a)) < 0.35); if (!b) b = L.reduce((p, q) => q.t > p.t ? q : p); else amount = (amount || 20) + 15; b.a = a; b.t = 0; b.k = 0.55 + sat((amount || 20) / 45) * 0.45; }
    flash(k) { this.blind = Math.max(this.blind, k === undefined ? 1 : k); }
    feed(d) {
      const w = BW.WEAPONS[d.wep] ? this.gun(d.wep) : svg(causeIcon(d.wep)), r = mk('div', 'fd' + (d.me ? ' me' : ''), (d.killer && d.killer !== d.victim ? '<span class="t' + (d.kTeam ? 1 : 0) + '">' + esc(d.killer) + '</span>' : '') + w + (d.head ? svg('head', 'hs') : '') + '<span class="t' + (d.vTeam ? 1 : 0) + '">' + esc(d.victim) + '</span>', this.e.feed);
      r.t = 6; this.feedL.push(r); if (this.feedL.length > 6) this.feedL.shift().remove();
    }
    popup(p, text) {
      const e = this.e; if (this.popT > 2) { this.popSum = 0; this.popShow = 0; $$('div', e.pop).forEach(d => d.remove()); } this.popT = 0; p = +p || 0; this.popSum += p; vis(e.pop, true); vis(e.popn, this.popSum !== 0); e.popn.className = ''; void e.popn.offsetWidth; e.popn.className = 'hit'; e.popn._c = null;
      if (text) { mk('div', '', esc(text) + (p ? '<i>' + (p > 0 ? '+' : '') + p + '</i>' : ''), e.pop); const L = $$('div', e.pop); if (L.length > 4) L[0].remove(); }
    }
    medal(title, sub) { if (this.medQ.length < 6) this.medQ.push([title, sub]); }
    banner(title, sub, color, sec) { const b = [title, sub, color, sec || 2.6]; if (this.banT > 0 && this.banA < 1.1) { this.banQ.push(b); if (this.banQ.length > 2) this.banQ.shift(); } else this._ban(b); }
    _ban(b) { const e = this.e; e.ban.classList.remove('on'); void e.ban.offsetWidth; txt(e.bant, String(b[0])); txt(e.bans, b[1] || ''); e.ban.style.setProperty('--bc', b[2] === undefined || b[2] === null ? INK : b[2]); (e.ban._c || (e.ban._c = {})).on = true; e.ban.classList.add('on'); this.banT = b[3]; this.banA = 0; }
    subtitle(t) { const e = this.e; if (!t) { this.subT = 0; return; } const m = /^([^:]{2,24}):\s(.+)$/.exec(t); e.sub.innerHTML = m ? '<b style="color:' + AMBER + '">' + esc(m[1]) + '</b>&ensp;' + esc(m[2]) : esc(t); e.sub._t = null; cls(e.sub, 'on', true); this.subT = 1.6 + t.length * 0.055; }
    _timers(dt) {
      const e = this.e;
      for (let i = this.feedL.length - 1; i >= 0; i--) { const r = this.feedL[i]; r.t -= dt; if (r.t < 0 && !r.o) { r.o = 1; r.classList.add('out'); } if (r.t < -0.35) { r.remove(); this.feedL.splice(i, 1); } }
      this.popT += dt; if (this.popT < 2.7) { this.popShow = Math.abs(this.popSum - this.popShow) < 1 ? this.popSum : U.damp(this.popShow, this.popSum, 14, dt); txt(e.popn, (this.popSum < 0 ? '' : '+') + Math.round(this.popShow)); opa(e.pop, 1 - U.smooth(1.9, 2.4, this.popT)); } else vis(e.pop, false);
      if (this.banT > 0) { this.banT -= dt; this.banA += dt; if (this.banQ.length && this.banA > 1.1) this._ban(this.banQ.shift()); else if (this.banT <= 0) cls(e.ban, 'on', false); } else if (this.banQ.length) this._ban(this.banQ.shift());
      const M = this.medL[0]; if (M) { M.t += dt; const lim = this.medQ.length ? 0.75 : 1.9; if (M.t > lim && !M.o) { M.o = 1; M.classList.add('out'); } if (M.t > lim + 0.22) { M.remove(); this.medL.shift(); } } if (this.medQ.length && !this.medL.length) { const q = this.medQ.shift(), d = mk('div', 'md', medalSVG(q[0]) + '<b>' + esc(q[0]) + '</b><span>' + esc(q[1]) + '</span>', e.med); d.t = 0; this.medL.push(d); }
      if (this.subT > 0) { this.subT -= dt; if (this.subT <= 0) cls(e.sub, 'on', false); } else cls(e.sub, 'on', false);
    }

    // ---------------------------------------------------------------- death overlay
    _buildDeath() {
      const S = this.scr.death = mk('section', 'scr death ptr', '<div class="kc"><div><div class="l"></div><h2></h2><p></p><div class="hpb"><i></i></div><small></small></div><i class="gun"></i></div><div class="rsp"><div class="a"></div><div class="xp"><div></div></div></div><div class="dl">' + BW.LOADOUTS.map((l, i) => '<button data-lo="' + l.id + '" tabindex="-1"><span class="key o">' + (i + 1) + '</span>' + this.gun(l.prim) + '<b>' + esc(l.name.charAt(0) + l.name.slice(1).toLowerCase()) + '</b></button>').join('') + '</div>', this.ui), q = s => $(s, S);
      this.d = { l: q('.l'), n: q('h2'), p: q('p'), h: q('.hpb'), hb: q('.hpb i'), sm: q('small'), g: q('.kc .gun'), a: q('.rsp .a'), x: q('.rsp .xp'), xb: q('.rsp .xp > div'), b: $$('[data-lo]', S), wait: 1 };
      S.addEventListener('click', e => { const b = e.target.closest('[data-lo]'); if (b) this._pick(b.dataset.lo); else if (e.target.closest('.rsp') && this._dw === 0 && this.on.respawn) this.on.respawn(); });
    }
    _pick(id) { this.setup.loadout = id; store.set('bw_setup', this.setup); this.d.b.forEach(b => b.classList.toggle('on', b.dataset.lo === id)); snd('click'); this.on.loadout && this.on.loadout(id); }
    death(o) {
      o = o || {}; this.popT = 9; vis(this.e.pop, false); const d = this.d, id = o.wep && BW.WEAPONS[o.wep] ? o.wep : Object.keys(BW.WEAPONS).find(k => BW.WEAPONS[k].name === o.wepName), by = !!o.killer; txt(d.l, by ? 'Killed by' : 'Killed in action'); txt(d.n, by ? o.killer : 'No one to blame');
      d.p.innerHTML = [o.wepName ? '<b>' + esc(o.wepName) + '</b>' : '', by && o.dist > 0 ? Math.round(o.dist) + ' m' : ''].filter(Boolean).join('<i>/</i>'); const self = by && /^(YOURSELF|THE GROUND)$/i.test(o.killer), hp = by && !self && o.hp !== undefined && o.hp !== null; vis(d.h, hp); vis(d.sm, hp); if (hp) { d.hb.style.transform = 'scaleX(' + sat(o.hp / (o.maxHp || 100)) + ')'; txt(d.sm, o.hp > 0 ? Math.ceil(o.hp) + ' health left' : 'Died as well'); }
      d.g.className = 'gun' + (id ? ' gb-' + id : ' ico'); d.g.innerHTML = id ? '' : svg(causeIcon(o.wep || o.wepName)); d.wait = Math.max(0.1, o.wait || 1); d.b.forEach(b => b.classList.toggle('on', b.dataset.lo === this.setup.loadout)); this._dw = null; this.show('death'); this.deathWait(o.wait || 0);
    }
    deathWait(s) { const d = this.d, r = s <= 0.02, q = r ? 0 : Math.ceil(s * 10); if (this._dw === q) return; const was = this._dw; this._dw = q; bar(d.xb, 1 - s / d.wait); if (r) { if (was !== 0) d.a.innerHTML = 'Press ' + key('SPACE') + ' to respawn'; } else { if (was === null || was === 0 || was === undefined) { d.a.innerHTML = '<span>Respawn in <b></b></span>'; d.at = $('b', d.a); } d.at.textContent = (q / 10).toFixed(1); } }

    // ---------------------------------------------------------------- scoreboard
    _buildBoard() { this.board = mk('div', 'sb', '', this.ui); this._bs = ''; }
    _tables(d) {
      const T = d.teams || []; return '<div class="tms' + (T.length < 2 ? ' one' : '') + '">' + T.map((t, i) => '<div class="tm" style="--tc:var(' + (i ? '--foe' : '--ally') + ')"><h3><span>' + esc(t.name) + '</span><b>' + esc(t.score) + '</b></h3><table><thead><tr><th>Name</th><th>Score</th><th>Kills</th><th>Deaths</th><th>Assists</th></tr></thead><tbody>' + (t.rows || []).slice().sort((a, b) => b.score - a.score).map(r => '<tr class="' + (r.me ? 'me' : r.alive === false && !d.final ? 'dead' : '') + '"><td>' + esc(r.name) + '</td><td>' + (r.score | 0) + '</td><td>' + (r.k | 0) + '</td><td>' + (r.d | 0) + '</td><td>' + (r.a | 0) + '</td></tr>').join('') + '</tbody></table></div>').join('') + '</div>';
    }
    scoreboard(on, d) {
      if (on && d) { let k = d.mode; for (const t of d.teams || []) { k += '|' + t.score; for (const r of t.rows || []) k += r.name + r.k + ',' + r.d + ',' + r.a + ',' + r.score + (r.alive === false ? 'x' : ''); } if (k !== this._bs) { this._bs = k; const s = this.lastS; this.board.innerHTML = '<div class="sbh"><b>' + modeName(d.mode) + '</b><span>' + (d.mode === 'survival' ? s && s.wave ? 'Wave ' + s.wave : '' : s && s.limit ? 'First to ' + s.limit : '') + '</span></div>' + this._tables(d); } }
      cls(this.board, 'on', on);
    }

    // ---------------------------------------------------------------- end of match
    _buildEnd() {
      const S = this.scr.end = mk('section', 'scr end ptr', '<div class="shade"></div><div class="wrap"><div class="hd"><div id="e-r"></div><p id="e-s"></p></div><div class="e-l"><div class="e-st"></div><div class="e-md"></div><div class="e-xp"><div class="rk"></div><div><div class="x1"><b></b><span></span></div><div class="xp"><div class="gain"></div><div class="base"></div></div><small></small></div></div></div><div class="sb"></div><div class="e-b"><button class="go" data-f id="e-again"><b>PLAY AGAIN</b></button><button class="btn" data-f id="e-setup">Change setup</button><button class="btn" data-f id="e-menu">Main menu</button></div></div>', this.ui);
      $('#e-again', S).addEventListener('click', () => { snd('start'); this.on.restart && this.on.restart(); }); $('#e-setup', S).addEventListener('click', () => { snd('click'); this.tab('play', true); this._quit(); }); $('#e-menu', S).addEventListener('click', () => { snd('back'); this.tab('play', true); this._quit(); });
    }
    end(o) {
      const S = this.scr.end, q = s => $(s, S), st = o.stats || {}, r = String(o.result || 'DRAW').toUpperCase(), win = r === 'VICTORY', T = (o.data && o.data.teams) || [], sv = o.data && o.data.mode === 'survival', acc = st.acc > 1 ? st.acc : (st.acc || 0) * 100;
      q('#e-r').innerHTML = wm(r, '--wm:' + (win ? 'var(--amber)' : r === 'DRAW' ? 'var(--mut)' : 'var(--foe)')); q('#e-s').innerHTML = sv ? '<b>Wave ' + (st.wave || 1) + '</b>Holdout' : (T.length > 1 ? '<b>' + esc(T[0].score) + ' : ' + esc(T[1].score) + '</b>' : '') + modeName(o.data && o.data.mode);
      const C = [['Score', st.score | 0], ['Kills', st.kills | 0], ['Deaths', st.deaths | 0], ['Kills per death', (st.kills || 0) / Math.max(1, st.deaths || 0), 2], ['Accuracy', acc, 0, '%'], ['Headshots', st.heads | 0], ['Best streak', st.best | 0], sv ? ['Survived', 0, 't', st.time] : ['Assists', st.assists | 0]];
      q('.e-st').innerHTML = C.map(c => '<div><b>0</b><span>' + c[0] + '</span></div>').join(''); const B = $$('.e-st b', S);
      const M = (o.medals || []).slice().sort((a, b) => b.n - a.n).slice(0, 6); q('.e-md').innerHTML = M.map((m, i) => '<div style="animation-delay:' + (0.7 + i * 0.12) + 's">' + medalSVG(m.title) + (m.n > 1 ? '<i>\u00d7' + m.n + '</i>' : '') + esc(m.title) + '</div>').join(''); vis(q('.e-md'), M.length);
      if (o.data) q('.sb').innerHTML = this._tables(Object.assign({ final: true }, o.data)); this.show('end');
      const from = (o.xp && o.xp.from) || 0, gain = (o.xp && o.xp.gain) || 0, t0 = now(), run = this._endRun = {}, l0 = U.levelInfo(from); let lv = l0.level; q('.rk').innerHTML = rankSVG(lv); q('.rk').classList.remove('up'); q('.x1 b').textContent = 'Level ' + lv + ', ' + rankName(lv); const base = q('.base'), gn = q('.gain'); base._b = gn._b = null;
      const tick = () => {
        if (this._endRun !== run || this.screen !== 'end') return; const t = now() - t0, a = U.easeOut(sat((t - 0.3) / 0.9)), x = U.ease(sat((t - 1.1) / Math.min(3.2, 1.2 + gain / 1500)));
        C.forEach((c, i) => { txt(B[i], c[2] === 't' ? U.fmtTime((c[3] || 0) * a) : (c[1] * a).toFixed(c[2] || 0) + (c[3] || '')); });
        const xp = from + gain * x, li = U.levelInfo(xp); if (li.level !== lv) { lv = li.level; q('.rk').innerHTML = rankSVG(lv); q('.rk').classList.remove('up'); void q('.rk').offsetWidth; q('.rk').classList.add('up'); q('.x1 b').textContent = 'Level ' + lv + ', ' + rankName(lv); snd('levelup', 'cue'); }
        bar(gn, li.frac); bar(base, li.level === l0.level ? l0.frac : 0); txt(q('.x1 span'), '+' + Math.round(gain * x) + ' XP'); txt(q('.e-xp small'), Math.round(li.into) + ' of ' + li.need + ' XP to level ' + (li.level + 1)); if (t < 5) requestAnimationFrame(tick);
      }; tick();
    }
  }
  BW.HUD = HUD; HUD.gunPicture = gunPicture; HUD.medal = medalSVG; HUD.modes = MODES;
})(globalThis.BW = globalThis.BW || {});
