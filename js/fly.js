// Home Roads · Fly mode: fly a fighter jet, a passenger plane or a helicopter over the real Earth.
// Ground: real satellite photo (Esri World Imagery) on a 3D globe with real hills (AWS Terrain Tiles)
// and real 3D buildings + place names (OpenStreetMap via OpenFreeMap). No keys needed.
import * as THREE from 'three';

const $ = id => document.getElementById(id);
const D2R = Math.PI / 180, MPD = 111320;
const store = { get(k, d) { try { const v = localStorage.getItem('hrf_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('hrf_' + k, JSON.stringify(v)); } catch (e) { } } };
let tipT; function tip(m, ms = 2800) { const t = $('tip'); t.textContent = m; t.classList.add('show'); clearTimeout(tipT); tipT = setTimeout(() => t.classList.remove('show'), ms); }
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = h => (h % 360 + 360) % 360;

/* ================= AIRCRAFT TYPES ================= */
const AIR = {
  jet: { name: 'Fighter jet', heli: false, vmax: 380, vab: 560, stall: 75, thrust: 38, pitchR: 55, rollR: 150, maxRoll: 85, cam: [34, 7], start: 700, len: 15 },
  liner: { name: 'Plane', heli: false, vmax: 250, vab: 250, stall: 70, thrust: 7, pitchR: 13, rollR: 32, maxRoll: 35, cam: [92, 20], start: 1100, len: 40 },
  heli: { name: 'Helicopter', heli: true, vmax: 75, climb: 14, yawR: 55, cam: [28, 8], start: 150, len: 15 }
};

/* ================= STATE ================= */
const hp = (location.hash.match(/p=([-\d.]+),([-\d.]+)(?:,(\w+))?/) || []);
const last = store.get('last', null);
const S = {
  type: AIR[hp[3]] ? hp[3] : store.get('type', 'jet'),
  lat: hp[1] ? +hp[1] : last ? last[0] : 27.7172, lon: hp[2] ? +hp[2] : last ? last[1] : 85.324,
  alt: 0, hdg: 0, pitch: 0, roll: 0, v: 0, vs: 0, thr: .6, ab: false, keys: {}, joy: { x: 0, y: 0 },
  cam: 0, ground: 0, crashed: null, started: false, labels: store.get('labels', true), b3d: store.get('b3d', true), sound: store.get('sound', true), lastSafe: null
};

/* ================= MAP (real Earth) ================= */
function loadScript(urls) { return new Promise((ok, no) => { let i = 0; const next = () => { if (window.maplibregl) return ok(); if (i >= urls.length) return no(new Error('Could not load the map library')); const s = document.createElement('script'); s.src = urls[i++]; s.onload = () => window.maplibregl ? ok() : next(); s.onerror = next; document.head.appendChild(s); }; next(); }); }
await loadScript(['https://unpkg.com/maplibre-gl@5.23.0/dist/maplibre-gl.js', 'https://cdn.jsdelivr.net/npm/maplibre-gl@5.23.0/dist/maplibre-gl.js']);

const SAT = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const NAME = ['coalesce', ['get', 'name:en'], ['get', 'name']];
const style = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  projection: { type: 'globe' },
  sky: { 'sky-color': '#4f95e8', 'horizon-color': '#dcecff', 'fog-color': '#d3e4f3', 'sky-horizon-blend': .5, 'horizon-fog-blend': .7, 'fog-ground-blend': .75, 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 8, 1, 11, 0] },
  sources: {
    sat: { type: 'raster', tiles: [SAT], tileSize: 256, maxzoom: 19, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics' },
    omt: { type: 'vector', url: 'https://tiles.openfreemap.org/planet', attribution: '© OpenStreetMap · OpenFreeMap' },
    dem: { type: 'raster-dem', tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], encoding: 'terrarium', tileSize: 256, maxzoom: 14, attribution: 'Terrain: Mapzen, AWS' }
  },
  layers: [
    { id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-fade-duration': 0 } },
    { id: 'roads', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 11, filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary']]], paint: { 'line-color': '#ffe39a', 'line-opacity': .45, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, .6, 16, 3] } },
    { id: 'bld', type: 'fill-extrusion', source: 'omt', 'source-layer': 'building', minzoom: 13, paint: { 'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 8], 0, '#d8d2c6', 40, '#c3cbd6', 120, '#9fb2c8'], 'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0], 'fill-extrusion-opacity': .96 } },
    { id: 'water-name', type: 'symbol', source: 'omt', 'source-layer': 'water_name', layout: { 'text-field': NAME, 'text-font': ['Noto Sans Italic'], 'text-size': 13 }, paint: { 'text-color': '#bfe6ff', 'text-halo-color': '#05304d', 'text-halo-width': 1.4 } },
    { id: 'poi', type: 'symbol', source: 'omt', 'source-layer': 'poi', minzoom: 14, filter: ['<=', ['get', 'rank'], 12], layout: { 'text-field': NAME, 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-max-width': 8 }, paint: { 'text-color': '#fff', 'text-halo-color': '#000', 'text-halo-width': 1.3 } },
    { id: 'places', type: 'symbol', source: 'omt', 'source-layer': 'place', layout: { 'text-field': NAME, 'text-font': ['Noto Sans Bold'], 'text-size': ['match', ['get', 'class'], 'country', 18, 'state', 15, 'city', 17, 'town', 15, 13], 'text-transform': ['match', ['get', 'class'], 'country', 'uppercase', 'none'], 'text-letter-spacing': .04 }, paint: { 'text-color': '#fff', 'text-halo-color': '#000', 'text-halo-width': 1.8 } }
  ]
};
const map = new maplibregl.Map({ container: 'map', style, center: [S.lon, S.lat], zoom: 14, pitch: 80, maxPitch: 180, maxZoom: 23, attributionControl: { compact: true }, fadeDuration: 0, interactive: false, centerClampedToGround: false });
let terrainOn = false;
map.on('load', () => {
  try { map.setTerrain({ source: 'dem', exaggeration: 1 }); terrainOn = true; } catch (e) { }
  applyLayers(); realLight(); setInterval(realLight, 60000);
  start();
});
map.on('error', e => { if (e && e.sourceId === 'dem' && terrainOn) { /* keep flying on a flat Earth if hills fail */ } });
function applyLayers() {
  const vis = (id, on) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  ['places', 'poi', 'water-name', 'roads'].forEach(id => vis(id, S.labels)); vis('bld', S.b3d);
  $('bLabels').classList.toggle('on', S.labels); $('b3d').classList.toggle('on', S.b3d);
}
function groundAt(lon, lat) { if (!terrainOn) return 0; try { const e = map.queryTerrainElevation([lon, lat]); return e == null || isNaN(e) ? 0 : e; } catch (e) { return 0; } }

/* ================= 3D AIRCRAFT (three.js overlay) ================= */
const canvas = $('air');
const R = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
R.setPixelRatio(Math.min(2, devicePixelRatio)); R.outputColorSpace = THREE.SRGBColorSpace; R.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const cam3 = new THREE.PerspectiveCamera(36.87, 1, .5, 5000); cam3.rotation.order = 'YXZ';
scene.add(new THREE.HemisphereLight(0xdfefff, 0x6b5b45, 1.6));
const sunL = new THREE.DirectionalLight(0xfff4e0, 2.6); sunL.position.set(-40, 80, 30); scene.add(sunL);
const env = (() => { const c = document.createElement('canvas'); c.width = 64; c.height = 32; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 0, 32); gr.addColorStop(0, '#7fb2ee'); gr.addColorStop(.5, '#e8f2ff'); gr.addColorStop(.55, '#8a8172'); gr.addColorStop(1, '#3d3a33'); g.fillStyle = gr; g.fillRect(0, 0, 64, 32); const t = new THREE.CanvasTexture(c); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace; return t; })();
scene.environment = env;
const metal = (c, r = .35, m = .7) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
const glass = new THREE.MeshStandardMaterial({ color: 0x1b2a3a, roughness: .05, metalness: .9, envMapIntensity: 2 });
const glow = new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: .9, blending: THREE.AdditiveBlending, depthWrite: false });
const glow2 = new THREE.MeshBasicMaterial({ color: 0x9fc8ff, transparent: true, opacity: .55, blending: THREE.AdditiveBlending, depthWrite: false });
const navR = new THREE.MeshBasicMaterial({ color: 0xff2020 }), navG = new THREE.MeshBasicMaterial({ color: 0x20ff40 }), navW = new THREE.MeshBasicMaterial({ color: 0xffffff });
function along(geo) { geo.rotateX(-Math.PI / 2); return geo; } // cylinder/lathe axis y → -z (nose forward)
function lathe(pts, m, seg = 24) { const g = new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), seg); g.rotateX(Math.PI / 2); return new THREE.Mesh(g, m); } // profile y → +z (back)
function finM(pts, depth, m) { const f = flat(poly(pts), depth, m); f.rotation.y = -Math.PI / 2; return f; } // shape [back, up] → vertical fin
function flat(shape, depth, m) { const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: depth * .3, bevelSize: depth * .3, bevelSegments: 2 }); g.translate(0, 0, -depth / 2); return new THREE.Mesh(g, m); }
const poly = pts => { const s = new THREE.Shape(); pts.forEach((p, i) => i ? s.lineTo(p[0], p[1]) : s.moveTo(p[0], p[1])); s.closePath(); return s; };

function makeJet() {
  const g = new THREE.Group(), body = metal(0x7b8794, .38, .65), dark = metal(0x2b3138, .5, .5);
  // fuselage along -z: lathe profile radius vs length (y of lathe is along axis → after along(): -z)
  g.add(lathe([[0, -7.5], [.55, -5.8], [.95, -3.5], [1.05, 0], [1.1, 3.5], [1.0, 6.2], [.85, 7.2], [0, 7.2]], body));
  const can = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2), glass); can.scale.set(.62, .62, 2.1); can.position.set(0, .72, -3.2); g.add(can);
  // delta wings (shape in x-z plane)
  const w = flat(poly([[0, -2.2], [5.6, 3.6], [5.6, 4.6], [0, 5.2]]), .14, body); w.rotation.x = Math.PI / 2; w.position.y = -.1; g.add(w);
  const w2 = w.clone(); w2.scale.x = -1; g.add(w2);
  // canards & tailplanes
  const tp = flat(poly([[0, 4.6], [2.6, 6.8], [2.6, 7.4], [0, 7.4]]), .1, body); tp.rotation.x = Math.PI / 2; g.add(tp); const tp2 = tp.clone(); tp2.scale.x = -1; g.add(tp2);
  // twin fins
  for (const s of [-1, 1]) { const fp = new THREE.Group(); fp.position.set(s * .75, .5, 3.3); fp.rotation.z = -s * .32; fp.add(finM([[0, 0], [2.6, 3.0], [3.5, 3.0], [3.7, 0]], .1, body)); g.add(fp); }
  // intakes & nozzles
  for (const s of [-1, 1]) { const it = new THREE.Mesh(new THREE.BoxGeometry(.55, .7, 3.2), dark); it.position.set(s * 1.15, -.25, -1.2); g.add(it); }
  const flames = [];
  for (const s of [-.5, .5]) {
    const n = lathe([[.48, 0], [.55, 1.2], [.42, 1.3]], dark, 16); n.position.set(s, 0, 7.0); g.add(n);
    const fl = new THREE.Mesh(along(new THREE.ConeGeometry(.42, 4, 16, 1, true)), glow); fl.geometry.rotateX(Math.PI); fl.position.set(s, 0, 8.3 + 2); g.add(fl); flames.push(fl);
    const core = new THREE.Mesh(along(new THREE.ConeGeometry(.25, 2.2, 12, 1, true)), glow2); core.geometry.rotateX(Math.PI); core.position.set(s, 0, 8.3 + 1.1); g.add(core); flames.push(core);
  }
  const l = new THREE.Mesh(new THREE.SphereGeometry(.12), navR); l.position.set(-5.6, -.1, 4.1); g.add(l); const r = new THREE.Mesh(new THREE.SphereGeometry(.12), navG); r.position.set(5.6, -.1, 4.1); g.add(r);
  g.parts = { flames }; return g;
}
function makeLiner() {
  const g = new THREE.Group();
  const liv = (() => { const c = document.createElement('canvas'); c.width = 1024; c.height = 128; const x = c.getContext('2d'); x.fillStyle = '#f4f6f8'; x.fillRect(0, 0, 1024, 128); x.fillStyle = '#0d47a1'; x.fillRect(0, 74, 1024, 10); x.fillStyle = '#ffd23f'; x.fillRect(0, 86, 1024, 4); x.fillStyle = '#18222c'; for (let i = 120; i < 920; i += 15) x.fillRect(i, 52, 7, 9); x.fillStyle = '#0d47a1'; x.font = 'bold 30px Inter, sans-serif'; x.fillText('HOME AIR', 250, 38); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; })();
  const white = new THREE.MeshStandardMaterial({ color: 0xf2f4f6, roughness: .35, metalness: .2 }), blue = new THREE.MeshStandardMaterial({ color: 0x0d47a1, roughness: .4, metalness: .2 }), grey = metal(0xb8bec6, .35, .6);
  const fus = new THREE.Mesh(new THREE.CylinderGeometry(2, 2, 28, 32, 1, true), new THREE.MeshStandardMaterial({ map: liv, roughness: .35, metalness: .2, side: THREE.DoubleSide }));
  fus.geometry.rotateY(-Math.PI / 2); along(fus.geometry); fus.position.z = -1; g.add(fus);
  const nose = lathe([[0, -19.5], [.9, -18.6], [1.6, -17.2], [2, -15]], white, 32); g.add(nose);
  const tail = lathe([[2, 13], [1.7, 16], [.9, 19.2], [.2, 20.5], [0, 20.5]], white, 32); g.add(tail);
  const cock = new THREE.Mesh(new THREE.BoxGeometry(2.2, .5, .9), glass); cock.position.set(0, .9, -17.4); cock.rotation.x = -.5; g.add(cock);
  const wing = flat(poly([[1.6, -3], [18, 6.5], [18, 8.2], [1.6, 5.2]]), .35, grey); wing.rotation.x = Math.PI / 2; wing.position.y = -1.1; g.add(wing); const w2 = wing.clone(); w2.scale.x = -1; g.add(w2);
  for (const s of [-1, 1]) {
    const tip = finM([[0, 0], [1.2, 1.8], [2.0, 1.8], [1.8, 0]], .15, blue); tip.position.set(s * 18, -1, 6.4); g.add(tip);
    const eng = lathe([[1.15, 0], [1.25, .4], [1.2, 3.6], [.85, 4.4], [0, 4.4]], grey, 24); eng.position.set(s * 7, -2.2, -2.5); g.add(eng);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.15, .12, 8, 24), blue); ring.position.set(s * 7, -2.2, -2.5 - 0); g.add(ring);
    const pyl = new THREE.Mesh(new THREE.BoxGeometry(.3, 1, 3), grey); pyl.position.set(s * 7, -1.5, -.6); g.add(pyl);
  }
  const hs = flat(poly([[.6, 15], [7, 19.2], [7, 20.4], [.6, 19.6]]), .2, grey); hs.rotation.x = Math.PI / 2; hs.position.y = .4; g.add(hs); const hs2 = hs.clone(); hs2.scale.x = -1; g.add(hs2);
  const fin = finM([[0, 0], [4.6, 7.5], [6.6, 7.5], [7.2, 0]], .25, blue); fin.position.set(0, 1.5, 13); g.add(fin);
  const nl = new THREE.Mesh(new THREE.SphereGeometry(.2), navR); nl.position.set(-18, -1, 7.5); g.add(nl); const nr = new THREE.Mesh(new THREE.SphereGeometry(.2), navG); nr.position.set(18, -1, 7.5); g.add(nr);
  const strobe = new THREE.Mesh(new THREE.SphereGeometry(.25), navW); strobe.position.set(0, 2.1, 2); g.add(strobe);
  g.parts = { strobe }; return g;
}
function makeHeli() {
  const g = new THREE.Group(), paint = new THREE.MeshStandardMaterial({ color: 0xd32f2f, roughness: .35, metalness: .35 }), dark = metal(0x23272c, .5, .5), white = new THREE.MeshStandardMaterial({ color: 0xf5f5f5, roughness: .4 });
  const cab = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), paint); cab.scale.set(1.35, 1.35, 2.6); cab.position.set(0, 0, -.6); g.add(cab);
  const win = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16, Math.PI * 1.05, Math.PI * .9, Math.PI * .18, Math.PI * .4), glass); win.scale.set(1.37, 1.37, 2.62); win.position.set(0, .01, -.61); g.add(win);
  const boom = new THREE.Mesh(along(new THREE.CylinderGeometry(.18, .5, 7, 16)), paint); boom.geometry.rotateX(Math.PI); boom.position.set(0, .35, 4.8); g.add(boom);
  const fin = finM([[0, 0], [.9, 1.9], [1.6, 1.9], [1.3, -.5], [.4, -.5]], .12, paint); fin.position.set(0, .4, 7.2); g.add(fin);
  const stab = new THREE.Mesh(new THREE.BoxGeometry(2.4, .08, .6), paint); stab.position.set(0, .4, 7.2); g.add(stab);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(.18, .25, .8, 12), dark); mast.position.set(0, 1.55, -.4); g.add(mast);
  const rotor = new THREE.Group(); rotor.position.set(0, 1.95, -.4); g.add(rotor);
  for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(.38, .05, 6.4), dark); b.position.z = 3.2; const a = new THREE.Group(); a.rotation.y = i * Math.PI / 2; a.add(b); rotor.add(a); }
  const disc = new THREE.Mesh(new THREE.CircleGeometry(6.6, 48), new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: .16, depthWrite: false, side: THREE.DoubleSide })); disc.rotation.x = -Math.PI / 2; disc.position.set(0, 1.94, -.4); g.add(disc);
  const trot = new THREE.Group(); trot.position.set(.25, .95, 8.1); g.add(trot);
  for (let i = 0; i < 2; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(.04, 1.6, .16), dark); b.rotation.x = i * Math.PI / 2; trot.add(b); }
  for (const s of [-1, 1]) { const sk = new THREE.Mesh(along(new THREE.CylinderGeometry(.08, .08, 4.6, 8)), dark); sk.position.set(s * 1.05, -1.75, -.5); g.add(sk); for (const z of [-1.6, .7]) { const st = new THREE.Mesh(new THREE.CylinderGeometry(.06, .06, .9, 6), dark); st.position.set(s * .95, -1.35, z); st.rotation.z = s * .25; g.add(st); } }
  const bl = new THREE.Mesh(new THREE.SphereGeometry(.12), navR); bl.position.set(0, -1.3, 0); g.add(bl);
  g.parts = { rotor, trot, disc }; return g;
}
let model = null;
function setType(t) {
  S.type = t; store.set('type', t); const A = AIR[t];
  if (model) scene.remove(model); model = t === 'jet' ? makeJet() : t === 'liner' ? makeLiner() : makeHeli(); scene.add(model);
  ['aJet', 'aLiner', 'aHeli'].forEach((id, i) => $(id).classList.toggle('on', ['jet', 'liner', 'heli'][i] === t));
  $('keys').textContent = A.heli ? 'W S or ↑ ↓ = forward / back · A D or ← → = turn · Shift = up · Ctrl = down · C = camera · R = restart' : 'W S or ↑ ↓ = nose down / up · A D or ← → = bank and turn · Shift / Ctrl = power' + (t === 'jet' ? ' · Space = afterburner' : '') + ' · C = camera · R = restart';
  $('thr').querySelector('.t').textContent = A.heli ? 'LIFT' : 'POWER';
  if (S.started) respawn(false);
}

/* ================= FLIGHT PHYSICS ================= */
function respawn(keepPos = true) {
  const A = AIR[S.type]; S.ground = groundAt(S.lon, S.lat);
  S.alt = S.ground + A.start; S.pitch = 0; S.roll = 0; S.vs = 0; S.crashed = null;
  S.v = A.heli ? 0 : A.vmax * .55; S.thr = A.heli ? .5 : .65;
  camState.init = false; document.body.classList.remove('cine'); $('cine').classList.add('hidden');
}
function input() {
  const k = S.keys, j = S.joy;
  return { pitch: clamp((k.down ? 1 : 0) - (k.up ? 1 : 0) - j.y, -1, 1), roll: clamp((k.right ? 1 : 0) - (k.left ? 1 : 0) + j.x, -1, 1), thr: (k.thrUp ? 1 : 0) - (k.thrDn ? 1 : 0) };
}
function step(dt) {
  const A = AIR[S.type], I = input();
  if (A.heli) {
    // collective (lift) from power keys / slider, forward speed from stick
    if (I.thr) S.thr = clamp(S.thr + I.thr * dt * .8, 0, 1);
    const wantV = -I.pitch * A.vmax; S.v += clamp(wantV - S.v, -18 * dt, 18 * dt);
    S.hdg = wrap(S.hdg + I.roll * A.yawR * dt * (1 - Math.min(.5, Math.abs(S.v) / 160)));
    const wantVs = (S.thr - .5) * 2 * A.climb; S.vs += (wantVs - S.vs) * Math.min(1, dt * 1.6);
    if (!I.thr) S.thr += (.5 - S.thr) * Math.min(1, dt * .7); // springs back to hover
    S.pitch += ((-S.v / A.vmax) * 14 - S.pitch) * Math.min(1, dt * 3); // nose down when going forward
    S.roll += (I.roll * 18 * Math.min(1, Math.abs(S.v) / 25 + .3) - S.roll) * Math.min(1, dt * 3);
    move(S.v, 0, dt); S.alt += S.vs * dt;
  } else {
    if (I.thr) S.thr = clamp(S.thr + I.thr * dt * .5, 0, 1);
    const ab = S.type === 'jet' && S.ab, vmax = ab ? A.vab : A.vmax, k = A.thrust / (A.vmax * A.vmax);
    const thrust = A.thrust * S.thr * (ab ? 1.9 : 1);
    S.v += (thrust - k * S.v * S.v - 9.8 * Math.sin(S.pitch * D2R)) * dt; S.v = clamp(S.v, 0, vmax * 1.05);
    const stall = S.v < A.stall;
    S.pitch = clamp(S.pitch - I.pitch * A.pitchR * dt * (stall ? .4 : 1), -70, 70);
    if (stall && !S.onGround) S.pitch -= (S.pitch + 25) * Math.min(1, dt * .6); // nose drops when too slow
    if (I.roll) S.roll = clamp(S.roll + I.roll * A.rollR * dt, -A.maxRoll, A.maxRoll); else S.roll -= S.roll * Math.min(1, dt * 1.2);
    const turn = 9.8 * Math.tan(S.roll * D2R) / Math.max(40, S.v) / D2R;
    S.hdg = wrap(S.hdg + turn * dt);
    if (!I.pitch && !stall) S.pitch -= S.pitch * Math.min(1, dt * .25); // gentle auto-level
    move(S.v * Math.cos(S.pitch * D2R), 0, dt);
    S.vs = S.v * Math.sin(S.pitch * D2R) - (stall ? (A.stall - S.v) * .6 : 0); S.alt += S.vs * dt;
  }
  // ground & buildings
  S.ground = groundAt(S.lon, S.lat);
  const agl = S.alt - S.ground;
  if (agl < 2) {
    const softLand = A.heli ? S.vs > -7 && Math.abs(S.v) < 18 : S.vs > -5 && S.pitch > -6 && Math.abs(S.roll) < 12 && S.v < A.stall * 1.6;
    if (softLand) { S.alt = S.ground + 2; S.vs = Math.max(0, S.vs); if (!A.heli) { S.pitch = Math.max(0, S.pitch); S.roll *= .8; } if (!S.onGround) tip('Touchdown! Nice landing.'); S.onGround = true; }
    else return crash('CRASHED');
  } else S.onGround = false;
  if ((bldT -= dt) < 0) { bldT = .15; if (S.b3d && agl < 700) { const h = buildingHeightUnder(); if (h > 0 && agl < h) return crash('HIT A BUILDING'); } }
  $('warn').classList.toggle('hidden', !(agl < 150 && S.vs < -25) && !(AIR[S.type].heli ? false : S.v < A.stall && agl > 30));
  $('warn').textContent = S.v < A.stall && !A.heli ? 'STALL · SPEED UP' : 'PULL UP';
  if ((safeT -= dt) < 0 && agl > 60) { safeT = 2; S.lastSafe = [S.lon, S.lat, S.hdg]; store.set('last', [S.lat, S.lon]); }
}
let bldT = 0, safeT = 0;
function move(v, _, dt) { const d = v * dt; S.lat += Math.cos(S.hdg * D2R) * d / MPD; S.lon += Math.sin(S.hdg * D2R) * d / (MPD * Math.cos(S.lat * D2R)); S.lat = clamp(S.lat, -84, 84); if (S.lon > 180) S.lon -= 360; if (S.lon < -180) S.lon += 360; }
function buildingHeightUnder() {
  try { const p = map.project([S.lon, S.lat]); if (!p || p.x < 0 || p.y < 0 || p.x > innerWidth || p.y > innerHeight) return 0; const f = map.queryRenderedFeatures([[p.x - 3, p.y - 3], [p.x + 3, p.y + 3]], { layers: ['bld'] }); let h = 0; for (const x of f) h = Math.max(h, x.properties.render_height || 0); return h; } catch (e) { return 0; }
}

/* ================= CRASH (slow motion explosion) ================= */
const FX = [];
function crash(msg) {
  if (S.crashed) return; S.crashed = { t: 0, msg }; S.vs = 0;
  $('cineT').textContent = msg; $('cine').classList.remove('hidden'); document.body.classList.add('cine'); $('warn').classList.add('hidden');
  const fire = c => new THREE.MeshBasicMaterial({ color: c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const smoke = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, transparent: true, opacity: .8, roughness: 1, depthWrite: false });
  const L = AIR[S.type].len;
  for (let i = 0; i < 40; i++) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(L * (.06 + Math.random() * .08), 1), fire(i % 3 ? 0xff7a18 : 0xffd24a)); m.position.set((Math.random() - .5) * L * .4, (Math.random() - .3) * L * .2, (Math.random() - .5) * L * .5); FX.push({ m, v: new THREE.Vector3((Math.random() - .5) * L, Math.random() * L * .8, (Math.random() - .5) * L), grow: 1.8 + Math.random() * 2, life: 1.2 + Math.random() * 1.2, fire: true }); scene.add(m); }
  for (let i = 0; i < 26; i++) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(L * .1, 1), smoke.clone()); m.position.set((Math.random() - .5) * L * .4, 0, (Math.random() - .5) * L * .4); FX.push({ m, v: new THREE.Vector3((Math.random() - .5) * L * .3, L * (.3 + Math.random() * .4), (Math.random() - .5) * L * .3), grow: 2.4, life: 3 + Math.random() * 2, smoke: true }); scene.add(m); }
  for (let i = 0; i < 50; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(L * .04, L * .01, L * .03), metal(0x444b52)); FX.push({ m, v: new THREE.Vector3((Math.random() - .5) * L * 2.4, Math.random() * L * 1.6, (Math.random() - .5) * L * 2.4), rot: new THREE.Vector3(Math.random() * 9, Math.random() * 9, 0), life: 4, g: 1 }); scene.add(m); }
  const fl = new THREE.PointLight(0xffa040, 4000, L * 6); scene.add(fl); FX.push({ m: fl, light: true, life: 1.2, v: new THREE.Vector3() });
  boom();
}
function updateFX(dt) {
  for (let i = FX.length - 1; i >= 0; i--) { const f = FX[i]; f.life -= dt;
    if (f.light) f.m.intensity = Math.max(0, f.life) * 3000;
    else { f.m.position.addScaledVector(f.v, dt); if (f.g) f.v.y -= 9.8 * dt * 2; else f.v.multiplyScalar(1 - dt * 1.5); if (f.grow) f.m.scale.multiplyScalar(1 + f.grow * dt * .5); if (f.rot) { f.m.rotation.x += f.rot.x * dt; f.m.rotation.y += f.rot.y * dt; } if (f.fire) f.m.material.opacity = clamp(f.life, 0, 1); if (f.smoke) f.m.material.opacity = clamp(f.life * .3, 0, .8); }
    if (f.life <= 0) { scene.remove(f.m); FX.splice(i, 1); } }
}
$('cine').onclick = () => { if (S.crashed && S.crashed.t > .6) { if (S.lastSafe) { S.lon = S.lastSafe[0]; S.lat = S.lastSafe[1]; S.hdg = S.lastSafe[2]; } FX.forEach(f => scene.remove(f.m)); FX.length = 0; respawn(); } };

/* ================= CAMERA (map camera + matching 3D camera) ================= */
const camState = { init: false, pitch: 0, hdg: 0, roll: 0, orbit: 0 };
const CAMS = ['Chase', 'Far', 'Cockpit'];
function placeCamera(dt) {
  const A = AIR[S.type], c = camState;
  let [D, H] = A.cam; if (S.cam === 1) { D *= 2.4; H *= 2.2; } if (S.cam === 2) { D = -A.len * .32; H = A.heli ? .4 : A.len * .06; }
  if (!c.init) { c.init = true; c.pitch = S.pitch; c.hdg = S.hdg; c.roll = S.roll; }
  const k = Math.min(1, dt * (S.cam === 2 ? 20 : 3.2));
  c.hdg = wrap(c.hdg + ((S.hdg - c.hdg + 540) % 360 - 180) * k); c.pitch += (S.pitch - c.pitch) * k; c.roll += (S.roll - c.roll) * k;
  let camHdg = c.hdg, crashOrbit = 0;
  if (S.crashed) { S.crashed.t += dt; crashOrbit = S.crashed.t * 18; camHdg = wrap(c.hdg + 30 + crashOrbit); D = A.len * 2.6; H = A.len * .5; }
  const cp = (S.cam === 2 ? c.pitch : c.pitch * .55) * D2R;
  // camera sits behind and above the aircraft (follows part of the climb angle)
  const back = D * Math.cos(cp), up = H - D * Math.sin(cp) * (S.cam === 2 ? 1 : .55);
  const camLat = S.lat - Math.cos(camHdg * D2R) * back / MPD, camLon = S.lon - Math.sin(camHdg * D2R) * back / (MPD * Math.cos(S.lat * D2R));
  let camAlt = S.alt + up; const cg = groundAt(camLon, camLat); if (camAlt < cg + 3) camAlt = cg + 3;
  const look = Math.atan2(camAlt - S.alt, Math.max(1, Math.abs(back))) / D2R; // look down at the aircraft
  const mapPitch = clamp(90 + (S.cam === 2 ? c.pitch : c.pitch * .55) - (S.cam === 2 ? 0 : look), 0, 170);
  const roll = S.cam === 2 ? c.roll : c.roll * .25;
  try { const o = map.calculateCameraOptionsFromCameraLngLatAltRotation([camLon, camLat], camAlt, camHdg, mapPitch, roll); map.jumpTo(o); } catch (e) { map.jumpTo({ center: [S.lon, S.lat], zoom: 15, bearing: camHdg, pitch: 75 }); }
  // the 3D overlay camera matches: aircraft at origin, -z = camera heading
  const dh = ((S.hdg - camHdg + 540) % 360 - 180) * D2R;
  cam3.position.set(0, camAlt - S.alt, back);
  cam3.rotation.set((mapPitch - 90) * D2R, 0, -roll * D2R);
  cam3.fov = map.transform && map.transform.fov ? map.transform.fov : 36.87; cam3.updateProjectionMatrix();
  model.rotation.order = 'YXZ'; model.rotation.set(S.pitch * D2R, -dh, -S.roll * D2R);
  model.visible = S.cam !== 2 && !(S.crashed && S.crashed.t > .15);
  if (S.cam === 2 && !S.crashed) model.visible = false;
}

/* ================= HUD ================= */
function hud() {
  const A = AIR[S.type];
  $('gSpd').textContent = Math.round(Math.abs(S.v) * 3.6);
  $('gAlt').textContent = Math.max(0, Math.round(S.alt - S.ground));
  drawMini();
  $('gVs').textContent = (S.vs >= 0 ? '▲ ' : '▼ ') + Math.abs(S.vs).toFixed(0) + ' m/s · above ground';
  $('thrFill').style.height = (S.thr * 100) + '%'; $('thrV').textContent = A.heli ? (S.thr > .55 ? 'UP' : S.thr < .45 ? 'DOWN' : 'HOVER') : Math.round(S.thr * 100) + '%' + (S.ab && S.type === 'jet' ? ' AB' : '');
  const strip = $('strip'); const px = 3; const marks = []; for (let d = -180; d <= 540; d += 15) { const h = wrap(d); const n = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' }[h]; marks.push(`<span style="position:absolute;left:${(d + 180) * px}px;transform:translateX(-50%);color:${n ? '#ffd23f' : '#fff9'}">${n || '|'}</span>`); }
  if (!strip.dataset.ok) { strip.innerHTML = marks.join(''); strip.dataset.ok = 1; }
  strip.style.left = (160 - (S.hdg + 180) * px) + 'px';
  if (innerWidth <= 640) strip.style.left = (110 - (S.hdg + 180) * px) + 'px';
}
let placeT = 0; async function updatePlace() {
  try { const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=${S.alt - S.ground > 3000 ? 8 : 14}&lat=${S.lat.toFixed(4)}&lon=${S.lon.toFixed(4)}`, { headers: { 'Accept-Language': 'en' } }); const j = await r.json(); const a = j.address || {}; $('place').textContent = [a.suburb || a.village || a.town || a.city_district, a.city || a.county, a.country].filter(Boolean).filter((v, i, x) => x.indexOf(v) === i).slice(0, 3).join(' · ') || 'Over the sea'; } catch (e) { }
}

/* ================= SOUND ================= */
let AC = null, eng = null;
function audio() {
  if (AC || !S.sound) return; try {
    AC = new (window.AudioContext || window.webkitAudioContext)(); const len = AC.sampleRate * 2, b = AC.createBuffer(1, len, AC.sampleRate), d = b.getChannelData(0); let l = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; l = (l + .02 * w) / 1.02; d[i] = l * 3.5; }
    const src = AC.createBufferSource(); src.buffer = b; src.loop = true; const f = AC.createBiquadFilter(); f.type = 'lowpass'; const g = AC.createGain(); g.gain.value = 0; const lfo = AC.createGain(); lfo.gain.value = 1; src.connect(f); f.connect(lfo); lfo.connect(g); g.connect(AC.destination); src.start();
    const wh = AC.createOscillator(); wh.type = 'sawtooth'; const wg = AC.createGain(); wg.gain.value = 0; const wf = AC.createBiquadFilter(); wf.type = 'bandpass'; wf.Q.value = 8; wh.connect(wf); wf.connect(wg); wg.connect(AC.destination); wh.start();
    eng = { f, g, lfo, wh, wg, wf };
  } catch (e) { }
}
function sound(t) {
  if (!eng) return; const on = S.sound && !S.crashed, A = AIR[S.type], now = AC.currentTime;
  if (A.heli) { eng.f.frequency.setTargetAtTime(500, now, .1); eng.g.gain.setTargetAtTime(on ? .5 : 0, now, .1); eng.lfo.gain.setValueAtTime(.35 + .65 * Math.abs(Math.sin(t * Math.PI * 4.6)), now); eng.wg.gain.setTargetAtTime(on ? .012 : 0, now, .1); eng.wh.frequency.setTargetAtTime(240, now, .1); eng.wf.frequency.value = 240; }
  else { eng.lfo.gain.setValueAtTime(1, now); eng.f.frequency.setTargetAtTime(300 + S.thr * 900 + (S.ab ? 900 : 0), now, .2); eng.g.gain.setTargetAtTime(on ? .35 + S.thr * .5 : 0, now, .2); eng.wh.frequency.setTargetAtTime((S.type === 'jet' ? 900 : 600) + S.thr * 700, now, .3); eng.wf.frequency.value = (S.type === 'jet' ? 900 : 600) + S.thr * 700; eng.wg.gain.setTargetAtTime(on ? .02 : 0, now, .2); }
}
function boom() { if (!AC || !S.sound) return; const len = AC.sampleRate * 2.5, b = AC.createBuffer(1, len, AC.sampleRate), d = b.getChannelData(0); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.5); const s = AC.createBufferSource(); s.buffer = b; s.playbackRate.value = .5; const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 600; const g = AC.createGain(); g.gain.value = .9; s.connect(f); f.connect(g); g.connect(AC.destination); s.start(); }

/* ================= INPUT ================= */
const KM = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ShiftLeft: 'thrUp', ShiftRight: 'thrUp', ControlLeft: 'thrDn', ControlRight: 'thrDn', KeyE: 'thrUp', KeyQ: 'thrDn', Equal: 'thrUp', Minus: 'thrDn' };
addEventListener('keydown', e => {
  if (e.target && e.target.tagName === 'INPUT') return; audio();
  if (KM[e.code]) { S.keys[KM[e.code]] = true; e.preventDefault(); }
  if (e.code === 'Space') { S.ab = true; e.preventDefault(); if (S.crashed) $('cine').onclick(); }
  if (e.code === 'KeyC') { S.cam = (S.cam + 1) % 3; tip('Camera: ' + CAMS[S.cam], 1200); }
  if (e.code === 'KeyR') { if (S.crashed) $('cine').onclick(); else respawn(); }
  if (e.code === 'KeyL') $('bLabels').onclick();
});
addEventListener('keyup', e => { if (KM[e.code]) S.keys[KM[e.code]] = false; if (e.code === 'Space') S.ab = false; });
// touch joystick
(() => { const j = $('joy'), kn = $('knob'); let id = null; const mv = e => { const r = j.getBoundingClientRect(); const x = clamp((e.clientX - r.left - r.width / 2) / (r.width / 2), -1, 1), y = clamp((e.clientY - r.top - r.height / 2) / (r.height / 2), -1, 1); S.joy.x = x; S.joy.y = -y; kn.style.transform = `translate(${x * 40}px,${y * 40}px)`; };
  j.addEventListener('pointerdown', e => { audio(); id = e.pointerId; j.setPointerCapture(id); mv(e); }); j.addEventListener('pointermove', e => { if (e.pointerId === id) mv(e); });
  const up = () => { id = null; S.joy.x = S.joy.y = 0; kn.style.transform = ''; }; j.addEventListener('pointerup', up); j.addEventListener('pointercancel', up); })();
// throttle slider (drag)
(() => { const t = $('thrBar'); let on = false; const set = e => { const r = t.getBoundingClientRect(); S.thr = clamp(1 - (e.clientY - r.top) / r.height, 0, 1); }; t.addEventListener('pointerdown', e => { audio(); on = true; t.setPointerCapture(e.pointerId); set(e); }); t.addEventListener('pointermove', e => on && set(e)); t.addEventListener('pointerup', () => on = false); })();

/* ================= BUTTONS ================= */
$('bWorld').onclick = () => { location.href = 'index.html'; };
$('bDrive').onclick = () => { location.href = `drive.html#p=${S.lat.toFixed(6)},${S.lon.toFixed(6)},car`; };
$('aJet').onclick = () => setType('jet'); $('aLiner').onclick = () => setType('liner'); $('aHeli').onclick = () => setType('heli');
$('bCam').onclick = () => { S.cam = (S.cam + 1) % 3; tip('Camera: ' + CAMS[S.cam], 1200); };
$('bLabels').onclick = () => { S.labels = !S.labels; store.set('labels', S.labels); applyLayers(); };
$('b3d').onclick = () => { S.b3d = !S.b3d; store.set('b3d', S.b3d); applyLayers(); };
$('bSound').onclick = () => { S.sound = !S.sound; store.set('sound', S.sound); $('bSound').classList.toggle('on', S.sound); if (S.sound) audio(); };
$('bSound').classList.toggle('on', S.sound);
async function search() {
  const q = $('q').value.trim(); if (!q) return; const res = $('res'); res.classList.remove('hidden'); res.innerHTML = '<div>Searching…</div>';
  try { const r = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q=' + encodeURIComponent(q), { headers: { 'Accept-Language': 'en' } }); const j = await r.json(); res.innerHTML = ''; if (!j.length) res.innerHTML = '<div>No place found</div>';
    j.forEach(p => { const d = document.createElement('div'); d.textContent = p.display_name; d.onclick = () => { res.classList.add('hidden'); S.lat = +p.lat; S.lon = +p.lon; FX.forEach(f => scene.remove(f.m)); FX.length = 0; respawn(); tip('Flying over ' + p.display_name.split(',')[0]); placeT = 0; }; res.appendChild(d); }); } catch (e) { res.innerHTML = '<div>Search is not reachable right now</div>'; }
}
$('go').onclick = search; $('q').addEventListener('keydown', e => { if (e.key === 'Enter') search(); e.stopPropagation(); });

/* ================= LOOP ================= */
function resize() { R.setSize(innerWidth, innerHeight, false); cam3.aspect = innerWidth / innerHeight; cam3.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
let lastT = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const rdt = Math.min(.05, (now - lastT) / 1000); lastT = now;
  const dt = S.crashed ? rdt * .25 : rdt;
  if (!S.crashed) step(dt); else { S.crashed.t += 0; }
  placeCamera(S.crashed ? rdt : dt);
  if (model.parts.rotor) { model.parts.rotor.rotation.y += dt * 38; model.parts.trot.rotation.x += dt * 60; }
  if (model.parts.flames) { const s = S.type === 'jet' ? .25 + S.thr * .75 + (S.ab ? .9 : 0) : 0; model.parts.flames.forEach((f, i) => { f.scale.set(1, 1, s * (i % 2 ? 1 : 1 + Math.random() * .15)); f.visible = s > .3; }); }
  if (model.parts.strobe) model.parts.strobe.visible = (now % 1200) < 90;
  updateFX(dt); hud(); sound(now / 1000);
  if ((placeT -= rdt) < 0) { placeT = 20; updatePlace(); }
  R.render(scene, cam3);
}
function start() {
  setType(S.type); respawn(); S.started = true;
  // wait a moment for hills to load, then lift to a safe height
  setTimeout(() => { const g = groundAt(S.lon, S.lat); if (S.alt < g + AIR[S.type].start * .6) { S.alt = g + AIR[S.type].start; } $('loader').style.display = 'none'; tip(AIR[S.type].heli ? 'Helicopter ready. Shift to go up, W to fly forward.' : 'You are flying! Use the arrows to steer and Shift for more power.', 4200); }, 1200);
  requestAnimationFrame(frame);
}
window.__FLY = { S, map, crash, setType };

/* ================= MINIMAP: satellite (or road map) around the aircraft, turning with it, zooming out as you climb ================= */
const MINI_SRC = { sat: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}'], map: ['https://a.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png'] };
let miniMode = store.get('flyMini', 'sat'); if (!MINI_SRC[miniMode]) miniMode = 'sat';
const miniCache = new Map(); let miniT = 0;
function miniImg(url) { let im = miniCache.get(url); if (!im) { im = new Image(); im.onerror = () => { im.bad = true; }; im.src = url; miniCache.set(url, im); if (miniCache.size > 300) miniCache.delete(miniCache.keys().next().value); } return im; }
function drawMini() {
  const now = performance.now(); if (now - miniT < 90) return; miniT = now;
  const c = $('mini'); if (!c) return; const x = c.getContext('2d'), Wd = c.width, agl = Math.max(30, S.alt - (S.ground || 0));
  const z = Math.max(8, Math.min(17, Math.round(17.5 - Math.log2(agl / 60)))), n = 2 ** z, tp = 200; // tile drawn at 200 px
  const fx = (S.lon + 180) / 360 * n, sl = Math.sin(S.lat * D2R), fy = (.5 - Math.log((1 + sl) / (1 - sl)) / (4 * Math.PI)) * n;
  x.clearRect(0, 0, Wd, Wd); x.save(); x.beginPath(); x.arc(Wd / 2, Wd / 2, Wd / 2, 0, 7); x.clip(); x.fillStyle = miniMode === 'map' ? '#f2efe9' : '#14181d'; x.fillRect(0, 0, Wd, Wd);
  x.translate(Wd / 2, Wd / 2); x.rotate(-S.hdg * D2R); const rt = Math.ceil(Wd * .75 / tp) + 1;
  for (const L of MINI_SRC[miniMode]) for (let ty = Math.floor(fy) - rt; ty <= Math.floor(fy) + rt; ty++) for (let tx = Math.floor(fx) - rt; tx <= Math.floor(fx) + rt; tx++) {
    if (ty < 0 || ty >= n) continue; const im = miniImg(L.replace('{z}', z).replace('{x}', ((tx % n) + n) % n).replace('{y}', ty));
    if (im.complete && !im.bad && im.naturalWidth) x.drawImage(im, (tx - fx) * tp, (ty - fy) * tp, tp + .6, tp + .6);
  }
  x.restore();
  const g = x.createRadialGradient(Wd / 2, Wd / 2, Wd * .38, Wd / 2, Wd / 2, Wd / 2); g.addColorStop(0, '#0000'); g.addColorStop(1, '#0007'); x.fillStyle = g; x.beginPath(); x.arc(Wd / 2, Wd / 2, Wd / 2, 0, 7); x.fill();
  x.fillStyle = '#ffd23f'; x.strokeStyle = '#111'; x.lineWidth = 3; x.beginPath(); x.moveTo(Wd / 2, Wd / 2 - 20); x.lineTo(Wd / 2 + 16, Wd / 2 + 12); x.lineTo(Wd / 2, Wd / 2 + 5); x.lineTo(Wd / 2 - 16, Wd / 2 + 12); x.closePath(); x.stroke(); x.fill();
  const na = -S.hdg * D2R, nx = Wd / 2 + Math.sin(na) * (Wd / 2 - 22), ny = Wd / 2 - Math.cos(na) * (Wd / 2 - 22);
  x.fillStyle = '#000a'; x.beginPath(); x.arc(nx, ny, 16, 0, 7); x.fill(); x.fillStyle = '#fff'; x.font = 'bold 20px Inter'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('N', nx, ny + 1);
  const km = 2 * (Wd / 2) / tp * 40075016 * Math.cos(S.lat * D2R) / n / 1000; x.fillStyle = '#000a'; x.fillRect(Wd / 2 - 44, Wd - 40, 88, 24); x.fillStyle = '#fff'; x.font = '600 15px Inter'; x.fillText(km >= 10 ? Math.round(km) + ' km wide' : km.toFixed(1) + ' km wide', Wd / 2, Wd - 27);
}
$('mini').onclick = () => { miniMode = miniMode === 'sat' ? 'map' : 'sat'; store.set('flyMini', miniMode); miniT = 0; };

/* real day and night: the sky and ground follow the real sun at the place you fly over */
function sunEl(lat, lon) { const d = Date.now() / 86400000 - 10957.5, r = D2R, g = (357.529 + .98560028 * d) * r, L = (280.459 + .98564736 * d + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * r, e = (23.439 - .00000036 * d) * r, ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L)), H = (280.46061837 + 360.98564736629 * d + lon) * r - ra, la = lat * r; return Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(H)) / r; }
let lightNow = '';
function realLight() {
  const el = sunEl(S.lat, S.lon), k = el > 6 ? 'day' : el > -6 ? 'dusk' : 'night'; if (k === lightNow) return; lightNow = k;
  const sky = { day: ['#4f95e8', '#dcecff', '#d3e4f3', 1], dusk: ['#2b3f73', '#f0a27a', '#c98f7c', .7], night: ['#050914', '#1a2540', '#0b1020', .38] }[k];
  try { map.setSky({ 'sky-color': sky[0], 'horizon-color': sky[1], 'fog-color': sky[2], 'sky-horizon-blend': .5, 'horizon-fog-blend': .7, 'fog-ground-blend': .75, 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 8, 1, 11, 0] }); map.setPaintProperty('sat', 'raster-brightness-max', sky[3]); } catch (e) { }
  if (k === 'night') tip('It is night here right now (real time).', 3000);
}
