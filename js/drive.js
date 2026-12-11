// Home Roads 3D: real streets from OpenStreetMap, rendered as a game world with Three.js
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/* ================= CONFIG ================= */
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const ROUTERS = { car: 'https://router.project-osrm.org/route/v1/driving/', bike: 'https://routing.openstreetmap.de/routed-bike/route/v1/driving/' };
const TILE = 700; // world is streamed in 700 m square tiles
const VEH = {
  car: { max: 38, acc: 6.5, brk: 13, rev: 7, turn: 120, offroad: .35 },
  bike: { max: 10, acc: 2.6, brk: 6, rev: 1.5, turn: 160, offroad: .6 }
};
const ROAD = { // width (m), drivable by AI, marking style, layer order
  motorway: [16, 1, 'hw', 9], trunk: [14, 1, 'hw', 8], primary: [12, 1, 'major', 7], secondary: [11, 1, 'major', 6], tertiary: [9.5, 1, 'major', 5],
  motorway_link: [7, 1, 'minor', 5], trunk_link: [7, 1, 'minor', 5], primary_link: [7, 1, 'minor', 5], secondary_link: [7, 1, 'minor', 5], tertiary_link: [7, 1, 'minor', 5],
  unclassified: [6, 1, 'minor', 4], residential: [6, 1, 'minor', 4], living_street: [5, 0, 'minor', 3], service: [4, 0, 'minor', 3], road: [6, 0, 'minor', 3],
  track: [3, 0, 'dirt', 2], pedestrian: [5, 0, 'paving', 2], footway: [1.8, 0, 'paving', 1], path: [1.4, 0, 'dirt', 1], cycleway: [2, 0, 'cycle', 1], steps: [1.6, 0, 'paving', 1], bridleway: [1.6, 0, 'dirt', 1], corridor: [1.5, 0, 'paving', 1]
};
const SIGKIND = { traffic_signals: 'Signal', stop: 'STOP', give_way: 'Give way', crossing: 'Crossing', level_crossing: 'Rail crossing' };
const POI_COL = { building: '#9aa4b2', bridge: '#e2e8f0', river: '#38bdf8', tree: '#3f9b3a', water: '#38bdf8', park: '#4ade80', forest: '#15803d', temple: '#f97316', market: '#eab308', place: '#ffffff', library: '#2563eb', cinema: '#db2777', bus_station: '#0ea5e9', marketplace: '#eab308', community_centre: '#94a3b8', stadium: '#22c55e', sports_centre: '#22c55e', historic: '#a16207', tourism: '#db2777', office: '#64748b', hospital: '#e8251a', clinic: '#e8251a', pharmacy: '#16a34a', doctors: '#e8251a', fuel: '#f59e0b', school: '#2563eb', college: '#2563eb', university: '#2563eb', place_of_worship: '#9333ea', restaurant: '#ea580c', cafe: '#ea580c', fast_food: '#ea580c', bank: '#0891b2', atm: '#0891b2', police: '#1e40af', shop: '#d97706', hotel: '#db2777' };
// Countries that drive on the LEFT (rough boxes: lon1,lat1,lon2,lat2)
const LEFT = [[-11, 49.8, 2, 61], [68, 6, 97.3, 35.7], [60.8, 23.6, 77.8, 37.1], [129, 30, 146, 46], [112, -44, 154, -10], [166, -47.5, 179, -34], [16, -35, 33, -17], [29, -12, 42, 5], [97.3, 5.6, 105.7, 20.5], [95, -11, 141, 5], [99.5, 1, 104.5, 7.5], [113.8, 22.1, 114.5, 22.6]];

/* ================= HELPERS ================= */
function poiKind(t) {
  if (t.amenity === 'place_of_worship') return 'temple';
  if (t.amenity && POI_COL[t.amenity]) return t.amenity;
  if (t.amenity) return 'office';
  if (t.shop) return 'shop';
  if (t.tourism) return t.tourism === 'hotel' ? 'hotel' : 'tourism';
  if (t.natural === 'water' || t.water || t.landuse === 'reservoir') return 'water';
  if (t.leisure === 'park' || t.leisure === 'garden' || t.landuse === 'recreation_ground' || t.landuse === 'village_green') return 'park';
  if (t.landuse === 'forest' || t.natural === 'wood') return 'forest';
  if (t.leisure) return POI_COL[t.leisure] ? t.leisure : 'park';
  if (t.historic) return 'historic';
  if (t.office) return 'office';
  if (t.place) return 'place';
  return null;
}
const $ = id => document.getElementById(id);
const D2R = Math.PI / 180, ER = 6378137;
let O = [0, 0]; // world origin lon,lat
const toW = (lon, lat) => [(lon - O[0]) * D2R * ER * Math.cos(O[1] * D2R), -(lat - O[1]) * D2R * ER]; // x east, z south
const toLL = (x, z) => [O[0] + x / (ER * Math.cos(O[1] * D2R)) / D2R, O[1] - z / ER / D2R];
const segDist = (px, pz, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz; let t = l ? ((px - ax) * dx + (pz - az) * dz) / l : 0; t = Math.max(0, Math.min(1, t)); const x = ax + t * dx, z = az + t * dz; return [Math.hypot(px - x, pz - z), x, z, t]; };
const hdgOf = (dx, dz) => (Math.atan2(dx, -dz) / D2R + 360) % 360; // compass heading of a world vector
const angDiff = (a, b) => ((a - b + 540) % 360) - 180;
const fmtT = s => { const m = Math.floor(s / 60), r = s - m * 60; return m + ':' + (r < 10 ? '0' : '') + r.toFixed(1); };
const fmtD = m => m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m / 10) * 10 + ' m';
const store = { get(k, d) { try { const v = localStorage.getItem('hr3_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('hr3_' + k, JSON.stringify(v)); } catch (e) { } } };
const rnd = (seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647)(12345);
const hash = n => { n = (n ^ 61) ^ (n >>> 16); n = n + (n << 3); n = n ^ (n >>> 4); n = Math.imul(n, 0x27d4eb2d); return ((n ^ (n >>> 15)) >>> 0) / 4294967295; };
let tipT; function tip(m, ms = 2600) { const t = $('tip'); t.textContent = m; t.classList.add('show'); clearTimeout(tipT); tipT = setTimeout(() => t.classList.remove('show'), ms); }
function say(t) { if (!window.speechSynthesis || !store.get('voice', true)) return; try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.rate = 1.05; speechSynthesis.speak(u); } catch (e) { } }
function loadMsg(m, p) { $('lmsg').textContent = m; if (p != null) $('bar').firstElementChild.style.width = Math.round(p * 100) + '%'; }
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ================= STATE ================= */
const S = {
  veh: store.get('veh', 'car'), pos: new THREE.Vector3(), y: 0, heading: 0, speed: 0, steer: 0, keys: {},
  cam: 'chase', sense: 100, onRoad: true, offT: 0, running: false, countdown: false, route: null,
  time: store.get('time', 'day'), gfx: store.get('gfx', matchMedia('(pointer:coarse)').matches ? 'low' : 'high'),
  labels: true, photo: store.get('photo', true), leftHand: false, areaC: null, loading: false, wheelRot: 0
};

/* ================= RENDERER / SCENE ================= */
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.9;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.3, 4000);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
const sky = new Sky(); sky.scale.setScalar(10000); scene.add(sky);
const sun = new THREE.DirectionalLight(0xffffff, 3); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, near: 1, far: 600 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xcfe6ff, 0x55503f, 1.0); scene.add(hemi);
scene.fog = new THREE.Fog(0xcfdde8, 250, 1500);
const headL = new THREE.SpotLight(0xfff2d0, 0, 90, 0.5, 0.5, 1.2); const headT = new THREE.Object3D(); scene.add(headL, headT); headL.target = headT;
let composer, bloom;
function setupComposer() {
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.35, 0.5, 0.85); composer.addPass(bloom);
  composer.addPass(new OutputPass());
}
setupComposer();
function resize() {
  const w = innerWidth, h = innerHeight, pr = Math.min(devicePixelRatio, S.gfx === 'high' ? 1.5 : 1);
  renderer.setPixelRatio(pr); renderer.setSize(w, h, false); composer.setPixelRatio(pr); composer.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
function applyGfx() {
  renderer.shadowMap.enabled = S.gfx === 'high'; sun.castShadow = S.gfx === 'high';
  scene.traverse(o => { if (o.material) { const m = Array.isArray(o.material) ? o.material : [o.material]; m.forEach(x => x.needsUpdate = true); } });
  $('bGfx').textContent = S.gfx === 'high' ? 'High' : 'Fast'; resize();
}

/* ================= TIME OF DAY ================= */
const TIMES = {
  day: { elev: 50, az: 140, sun: 3.0, sunC: 0xfff4e0, hemi: 1.0, exp: 0.85, fog: 0xc9d9e6, env: 1, lamps: 0, win: 0, turb: 4, ray: 1.2 },
  sunset: { elev: 5, az: 250, sun: 2.2, sunC: 0xffa060, hemi: 0.55, exp: 0.75, fog: 0xd9a58a, env: .6, lamps: .6, win: .5, turb: 8, ray: 2.5 },
  night: { elev: -12, az: 250, sun: 0.25, sunC: 0x8fa8ff, hemi: 0.12, exp: 0.9, fog: 0x0b1020, env: .15, lamps: 1, win: 1, turb: 2, ray: .3 }
};
const sunDir = new THREE.Vector3();
function applyTime() {
  const t = TIMES[S.time];
  sunDir.setFromSphericalCoords(1, (90 - t.elev) * D2R, t.az * D2R);
  const u = sky.material.uniforms; u.sunPosition.value.copy(sunDir); u.turbidity.value = t.turb; u.rayleigh.value = t.ray; u.mieCoefficient.value = 0.005; u.mieDirectionalG.value = 0.8;
  sky.visible = S.time !== 'night';
  scene.background = S.time === 'night' ? new THREE.Color(0x05070d) : null;
  sun.intensity = t.sun; sun.color.setHex(t.sunC); hemi.intensity = t.hemi; renderer.toneMappingExposure = t.exp;
  scene.fog.color.setHex(t.fog); scene.environmentIntensity = t.env;
  MAT.lamp.emissiveIntensity = t.lamps * 4; headL.intensity = S.time === 'day' ? 0 : 60;
  for (const m of Object.values(FACADE)) m.emissiveIntensity = t.win * 1.0;
  bloom.strength = S.time === 'night' ? 0.8 : 0.15; HL.forEach(m => m.emissiveIntensity = S.time === 'day' ? .25 : 3);
  $('bTime').textContent = { day: 'Day', sunset: 'Sunset', night: 'Night' }[S.time];
}

/* ================= PROCEDURAL TEXTURES ================= */
function cnv(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
function noise(g, w, h, base, amt, n = 9000, size = 2) { g.fillStyle = base; g.fillRect(0, 0, w, h); for (let i = 0; i < n; i++) { const v = (Math.random() - .5) * amt; g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`; g.fillRect(Math.random() * w, Math.random() * h, size, size); } }
// roads: u across the road 0..1, v along the road; one texture tile = 12 m of road
function roadTex(style) {
  return cnv(256, 512, (g, w, h) => {
    if (style === 'paving') { noise(g, w, h, '#a9a49a', .12, 6000); g.strokeStyle = 'rgba(0,0,0,.18)'; for (let y = 0; y < h; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); } for (let x = 0; x < w; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); } return; }
    if (style === 'dirt') { noise(g, w, h, '#8a7556', .25, 9000, 3); return; }
    if (style === 'cycle') { noise(g, w, h, '#9c4a3c', .15, 6000); return; }
    noise(g, w, h, style === 'hw' ? '#2f3237' : '#3a3d42', .18, 14000, 2);
    for (let i = 0; i < 6; i++) { g.fillStyle = 'rgba(0,0,0,.08)'; g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 20 + Math.random() * 40, 8 + Math.random() * 30, 0, 0, 7); g.fill(); }
    if (style === 'plain') return;
    if (style === 'minor') { g.fillStyle = 'rgba(235,235,225,.55)'; g.fillRect(w / 2 - 3, 0, 6, h * .4); return; }
    g.fillStyle = 'rgba(240,240,232,.9)'; g.fillRect(8, 0, 6, h); g.fillRect(w - 14, 0, 6, h);
    if (style === 'hw') { g.fillStyle = '#e8c33a'; g.fillRect(w / 2 - 8, 0, 5, h); g.fillRect(w / 2 + 3, 0, 5, h); g.fillStyle = 'rgba(240,240,232,.9)'; g.fillRect(w / 4 - 2, 0, 5, h * .4); g.fillRect(3 * w / 4 - 2, 0, 5, h * .4); }
    else { g.fillStyle = 'rgba(240,240,232,.9)'; g.fillRect(w / 2 - 3, 0, 6, h * .45); }
  });
}
// facades: one tile = 4 window bays x 4 floors (14 m x 12.8 m)
function facadeTex(kind, lit) {
  const P = {
    glass: { wall: '#5c6b78', win: ['#3d5a73', '#6f8ea8'], frame: '#2a3138', full: true },
    office: { wall: '#b9b6ae', win: ['#2b3b4a', '#4f6b82'], frame: '#8a877f' },
    apart: { wall: '#d8cbb3', win: ['#30383f', '#56636e'], frame: '#f2efe8', balc: true },
    brick: { wall: '#9a4f3a', win: ['#2a2f33', '#4a5560'], frame: '#e9e4da', brick: true },
    house: { wall: '#e6dcc8', win: ['#334048', '#5a6a76'], frame: '#ffffff' },
    hosp: { wall: '#eef1f3', win: ['#3c6f8f', '#7fb2cf'], frame: '#c8d0d6' }
  }[kind];
  return cnv(512, 512, (g, w, h) => {
    if (lit) { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); } else noise(g, w, h, P.wall, .1, 5000);
    if (!lit && P.brick) { g.strokeStyle = 'rgba(0,0,0,.18)'; for (let y = 0; y < h; y += 8) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); for (let x = (y / 8 % 2) * 10; x < w; x += 20) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 8); g.stroke(); } } }
    const bw = w / 4, fh = h / 4;
    for (let fy = 0; fy < 4; fy++) for (let bx = 0; bx < 4; bx++) {
      const x = bx * bw, y = fy * fh, on = Math.random() < .35;
      if (lit) { if (on) { g.fillStyle = ['#ffd98a', '#ffe9b8', '#cfe4ff'][Math.floor(Math.random() * 3)]; g.fillRect(x + bw * .18, y + fh * .22, bw * .64, fh * .56); } continue; }
      if (P.full) { const gr = g.createLinearGradient(x, y, x + bw, y + fh); gr.addColorStop(0, P.win[1]); gr.addColorStop(1, P.win[0]); g.fillStyle = gr; g.fillRect(x + 3, y + 3, bw - 6, fh - 6); g.fillStyle = P.frame; g.fillRect(x, y + fh - 6, bw, 6); continue; }
      g.fillStyle = P.frame; g.fillRect(x + bw * .15, y + fh * .18, bw * .7, fh * .62);
      const gr = g.createLinearGradient(x, y, x, y + fh); gr.addColorStop(0, P.win[1]); gr.addColorStop(1, P.win[0]); g.fillStyle = gr; g.fillRect(x + bw * .19, y + fh * .22, bw * .62, fh * .54);
      g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(x + bw * .19, y + fh * .22, bw * .2, fh * .54);
      if (P.balc && fy % 2 === 0) { g.fillStyle = 'rgba(60,60,60,.55)'; g.fillRect(x + bw * .1, y + fh * .74, bw * .8, fh * .1); }
    }
  });
}
const TEX = {};
const MAT = {};
const FACADE = {};
function buildMaterials() {
  for (const s of ['hw', 'major', 'minor', 'paving', 'dirt', 'cycle', 'plain']) TEX['road_' + s] = roadTex(s);
  TEX.grass = cnv(256, 256, (g, w, h) => { noise(g, w, h, '#5d7a3a', .22, 9000, 3); for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(${90 + Math.random() * 40},${110 + Math.random() * 40},50,.4)`; g.fillRect(Math.random() * w, Math.random() * h, 2, 6); } });
  TEX.ground = cnv(256, 256, (g, w, h) => { noise(g, w, h, '#7f8470', .2, 9000, 3); for (let i = 0; i < 40; i++) { g.fillStyle = 'rgba(70,95,45,.18)'; g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 10 + Math.random() * 30, 6 + Math.random() * 20, 0, 0, 7); g.fill(); } });
  TEX.side = cnv(256, 256, (g, w, h) => { noise(g, w, h, '#b7b3aa', .1, 5000); g.strokeStyle = 'rgba(0,0,0,.2)'; for (let y = 0; y < h; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); } g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.stroke(); });
  TEX.roof = cnv(256, 256, (g, w, h) => noise(g, w, h, '#77746d', .25, 9000, 2));
  TEX.water = cnv(256, 256, (g, w, h) => { noise(g, w, h, '#2f5f7a', .12, 3000, 4); });
  const std = (map, rough = 0.9, extra = {}) => new THREE.MeshStandardMaterial(Object.assign({ map, roughness: rough, metalness: 0 }, extra));
  MAT.road_plain = std(TEX.road_plain, .85, { polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  for (const s of ['hw', 'major', 'minor', 'paving', 'dirt', 'cycle']) MAT['road_' + s] = std(TEX['road_' + s], 0.85, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  MAT.grass = std(TEX.grass, 1, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  MAT.ground = std(TEX.ground, 1);
  MAT.side = std(TEX.side, .95, { polygonOffset: true, polygonOffsetFactor: -1.5, polygonOffsetUnits: -1.5 });
  MAT.roof = std(TEX.roof, .95);
  MAT.water = new THREE.MeshStandardMaterial({ map: TEX.water, color: 0x8fb8cc, roughness: .08, metalness: .3, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  MAT.concrete = std(TEX.side, .9, { color: 0xcfcac0 });
  MAT.trunk = new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 1 });
  MAT.leaf = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .9, flatShading: true });
  MAT.pole = new THREE.MeshStandardMaterial({ color: 0x4a5058, roughness: .5, metalness: .6 });
  MAT.lamp = new THREE.MeshStandardMaterial({ color: 0xfff1c9, emissive: 0xffd58a, emissiveIntensity: 0 });
  for (const k of ['glass', 'office', 'apart', 'brick', 'house', 'hosp']) FACADE[k] = new THREE.MeshStandardMaterial({ map: facadeTex(k), emissiveMap: facadeTex(k, true), emissive: 0xffffff, emissiveIntensity: 0, roughness: k === 'glass' ? .25 : .85, metalness: k === 'glass' ? .4 : 0, vertexColors: true });
}

/* ================= DATA (OpenStreetMap via Overpass) ================= */
let opChain = Promise.resolve(); // one request at a time (free servers allow only a few per user)
function fetchOverpass(q, onProgress) { const run = opChain.then(() => fetchOverpassNow(q, onProgress)); opChain = run.catch(() => { }); return run; }
async function fetchOverpassNow(q, onProgress) {
  let lastErr;
  for (let attempt = 0; attempt < 6; attempt++) {
    const url = OVERPASS[attempt % OVERPASS.length];
    try {
      const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
      if (!r.ok) throw new Error('map data server busy (' + r.status + ')');
      const reader = r.body.getReader(); const chunks = []; let got = 0;
      for (; ;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length; onProgress && onProgress(got); }
      const all = new Uint8Array(got); let off = 0; for (const c of chunks) { all.set(c, off); off += c.length; }
      const j = JSON.parse(new TextDecoder().decode(all));
      if (j.remark && /runtime error|timed out|rate_limited/i.test(j.remark) && !(j.elements && j.elements.length)) throw new Error('map data server busy');
      return j;
    } catch (e) { lastErr = e; console.warn(url, e); await sleep(attempt < 2 ? 800 : 3000 * attempt); }
  }
  throw lastErr;
}
function tileQuery(so, we, no, ea) {
  const a = `(${so},${we},${no},${ea})`;
  return `[out:json][timeout:60][maxsize:200000000];(
way["highway"]${a};way["building"]${a};
way["landuse"~"^(grass|park|forest|meadow|recreation_ground|village_green|cemetery|farmland|orchard)$"]${a};
way["leisure"]${a};way["natural"~"^(water|wood|grassland|scrub)$"]${a};
way["waterway"~"^(river|canal|stream|drain)$"]${a};relation["natural"="water"]${a};relation["water"]${a};relation["building"]${a};relation["landuse"="reservoir"]${a};way["railway"="rail"]${a};
node["natural"="tree"]${a};node["highway"~"^(traffic_signals|stop|give_way|crossing)$"]${a};node["railway"="level_crossing"]${a};
node["amenity"]${a};node["shop"]${a};node["tourism"]${a};node["leisure"]${a};node["historic"]${a};node["office"]["name"]${a};node["place"]${a};node["highway"="street_lamp"]${a};
way["amenity"]${a};way["shop"]${a};way["tourism"]${a};way["historic"]${a};way["water"]${a};way["landuse"~"^(reservoir|basin)$"]${a};
);out body geom qt;`;
}
/* ================= TERRAIN: real hills and valleys (free AWS Terrain Tiles) ================= */
const DEM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/', DEMZ = 13, TER_N = 512, TER_SIZE = 12000;
const TER = { data: null, x0: 0, z0: 0, e0: null, tex: null, busy: null, cx: 1e9, cz: 1e9 };
const terrU = { terrTex: { value: null }, terrOrig: { value: new THREE.Vector2() }, terrSize: { value: TER_SIZE }, terrN: { value: TER_N }, terrOn: { value: 0 } };
function terrainE(x, z) {
  const d = TER.data; if (!d) return 0;
  let u = (x - TER.x0) / TER_SIZE * (TER_N - 1), v = (z - TER.z0) / TER_SIZE * (TER_N - 1);
  u = Math.max(0, Math.min(TER_N - 1.001, u)); v = Math.max(0, Math.min(TER_N - 1.001, v));
  const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j, k = j * TER_N + i;
  return (d[k] * (1 - fu) + d[k + 1] * fu) * (1 - fv) + (d[k + TER_N] * (1 - fu) + d[k + TER_N + 1] * fu) * fv;
}
const demCache = new Map();
async function demTile(x, y) {
  const key = x + '/' + y; if (demCache.has(key)) return demCache.get(key);
  const pr = (async () => { try { const r = await fetch(`${DEM}${DEMZ}/${x}/${y}.png`); if (!r.ok) return null; const bm = await createImageBitmap(await r.blob()); const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bm, 0, 0); return g.getImageData(0, 0, 256, 256).data; } catch (e) { return null; } })();
  demCache.set(key, pr); return pr;
}
// (re)build the height grid around a point; everything in the world is lifted by it in the shaders
async function ensureTerrain(x, z) {
  if (TER.data && Math.abs(x - TER.cx) < TER_SIZE / 2 - 3500 && Math.abs(z - TER.cz) < TER_SIZE / 2 - 3500) return;
  if (TER.busy) return TER.busy;
  TER.busy = (async () => {
    const x0 = x - TER_SIZE / 2, z0 = z - TER_SIZE / 2, n = 2 ** DEMZ;
    const tx = lon => (lon + 180) / 360 * n, ty = lat => { const s = Math.sin(lat * D2R); return (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n; };
    const [w, nn] = toLL(x0, z0), [e, ss] = toLL(x0 + TER_SIZE, z0 + TER_SIZE);
    const X0 = Math.floor(tx(w)), X1 = Math.floor(tx(e)), Y0 = Math.floor(ty(nn)), Y1 = Math.floor(ty(ss));
    const tiles = new Map(); const jobs = [];
    for (let X = X0; X <= X1; X++) for (let Y = Y0; Y <= Y1; Y++) jobs.push(demTile(X, Y).then(d => tiles.set(X + ',' + Y, d)));
    await Promise.all(jobs);
    if (![...tiles.values()].some(Boolean)) { TER.busy = null; return; }
    const px = (fx, fy) => { const X = Math.floor(fx), Y = Math.floor(fy), d = tiles.get(X + ',' + Y); if (!d) return null; const ix = Math.min(255, Math.floor((fx - X) * 256)), iy = Math.min(255, Math.floor((fy - Y) * 256)), k = (iy * 256 + ix) * 4; return d[k] * 256 + d[k + 1] + d[k + 2] / 256 - 32768; };
    const samp = (lon, lat) => { const fx = tx(lon) - .5 / 256, fy = ty(lat) - .5 / 256, X = fx * 256, Y = fy * 256, i = Math.floor(X), j = Math.floor(Y), u = X - i, v = Y - j; const a = px(i / 256, j / 256), b = px((i + 1) / 256, j / 256), c = px(i / 256, (j + 1) / 256), d = px((i + 1) / 256, (j + 1) / 256); if (a == null || b == null || c == null || d == null) return a ?? b ?? c ?? d ?? 0; return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v; };
    if (TER.e0 == null) TER.e0 = samp(O[0], O[1]);
    const data = new Float32Array(TER_N * TER_N);
    for (let j = 0; j < TER_N; j++) for (let i = 0; i < TER_N; i++) { const [lon, lat] = toLL(x0 + i / (TER_N - 1) * TER_SIZE, z0 + j / (TER_N - 1) * TER_SIZE); data[j * TER_N + i] = samp(lon, lat) - TER.e0; }
    const tex = new THREE.DataTexture(data, TER_N, TER_N, THREE.RedFormat, THREE.FloatType); tex.needsUpdate = true;
    if (TER.tex) TER.tex.dispose();
    Object.assign(TER, { data, x0, z0, cx: x, cz: z, tex });
    terrU.terrTex.value = tex; terrU.terrOrig.value.set(x0, z0); terrU.terrOn.value = 1;
    TER.busy = null;
  })();
  return TER.busy;
}
function resetTerrain() { TER.data = null; TER.e0 = null; TER.cx = TER.cz = 1e9; terrU.terrOn.value = 0; demCache.clear(); }
const TERR_GLSL = `uniform sampler2D terrTex; uniform vec2 terrOrig; uniform float terrSize; uniform float terrN; uniform float terrOn;
float terrH(vec2 p) { if (terrOn < .5) return 0.; vec2 uv = clamp((p - terrOrig) / terrSize * (terrN - 1.), vec2(0.), vec2(terrN - 1.001)); ivec2 i = ivec2(floor(uv)); vec2 f = fract(uv);
  float a = texelFetch(terrTex, i, 0).r, b = texelFetch(terrTex, i + ivec2(1, 0), 0).r, c = texelFetch(terrTex, i + ivec2(0, 1), 0).r, d = texelFetch(terrTex, i + ivec2(1, 1), 0).r; return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }`;
const TERR_PROJECT = `vec4 terrWP = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
terrWP = instanceMatrix * terrWP;
#endif
terrWP = modelMatrix * terrWP; terrWP.y += terrH(terrWP.xz);
vec4 mvPosition = viewMatrix * terrWP; gl_Position = projectionMatrix * mvPosition;`;
function terrPatch(m) {
  if (!m || m.userData.terr || m.isSpriteMaterial) return m; m.userData.terr = true;
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    Object.assign(sh.uniforms, terrU);
    sh.vertexShader = TERR_GLSL + '\n' + sh.vertexShader.replace('#include <project_vertex>', TERR_PROJECT).replace('#include <worldpos_chunk>', '#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0\nvec4 worldPosition = terrWP;\n#endif');
  };
  const k = m.customProgramCacheKey ? m.customProgramCacheKey.bind(m) : null; m.customProgramCacheKey = () => (k ? k() : '') + '|terr';
  m.needsUpdate = true; return m;
}
const terrDepth = terrPatch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }));
function terrGroup(g) { g.traverse(o => { if (o.isSprite) return; if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach(terrPatch); if (o.castShadow) o.customDepthMaterial = terrDepth; } }); }
function densify(P, hs, step) { const Q = [P[0]], H = [hs ? hs[0] : 0]; for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(L / step); for (let k = 1; k <= n; k++) { const t = k / n; Q.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); H.push(hs ? hs[i - 1] + (hs[i] - hs[i - 1]) * t : 0); } } return [Q, H]; }

/* ================= SATELLITE GROUND (real photo of the place) ================= */
const SAT = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/';
const tileXY = (lon, lat, z) => { const n = 2 ** z; return [Math.floor((lon + 180) / 360 * n), Math.floor((1 - Math.log(Math.tan(lat * D2R) + 1 / Math.cos(lat * D2R)) / Math.PI) / 2 * n)]; };
const tileLL = (x, y, z) => { const n = 2 ** z; return [x / n * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) / D2R]; };
const loadImg = url => new Promise(res => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => res(null); i.src = url; });
async function satPlane(cLon, cLat, radius, z, maxTiles, onProg, bbox) {
  let x0, x1, y0, y1;
  if (bbox) { [x0, y0] = tileXY(bbox[0], bbox[3], z); [x1, y1] = tileXY(bbox[2], bbox[1], z); }
  else { const [cx, cy] = tileXY(cLon, cLat, z), mpt = 40075016 * Math.cos(cLat * D2R) / 2 ** z; const r = Math.min(Math.ceil(radius / mpt), Math.floor(Math.sqrt(maxTiles) / 2)); x0 = cx - r; x1 = cx + r; y0 = cy - r; y1 = cy + r; }
  const c = document.createElement('canvas'); c.width = (x1 - x0 + 1) * 256; c.height = (y1 - y0 + 1) * 256; const g = c.getContext('2d'); g.fillStyle = '#6b7060'; g.fillRect(0, 0, c.width, c.height);
  const jobs = []; for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push([x, y]);
  let ok = 0, done = 0, idx = 0;
  await Promise.all(Array.from({ length: 8 }, async () => { while (idx < jobs.length) { const [x, y] = jobs[idx++]; const im = await loadImg(`${SAT}${z}/${y}/${x}`); if (im) { g.drawImage(im, (x - x0) * 256, (y - y0) * 256); ok++; } done++; onProg && onProg(done / jobs.length); } }));
  if (!ok) return null;
  try { g.getImageData(0, 0, 1, 1); } catch (e) { return null; }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = renderer.capabilities.getMaxAnisotropy(); tex.userData.sat = true;
  const nw = tileLL(x0, y0, z), se = tileLL(x1 + 1, y1 + 1, z), [wx, nz] = toW(nw[0], nw[1]), [ex, sz] = toW(se[0], se[1]);
  const geo = new THREE.PlaneGeometry(ex - wx, sz - nz, Math.min(96, Math.ceil((ex - wx) / 10)), Math.min(96, Math.ceil((sz - nz) / 10))); geo.rotateX(-Math.PI / 2); geo.translate((wx + ex) / 2, 0, (nz + sz) / 2);
  return { geo, tex, cx: (wx + ex) / 2, cz: (nz + sz) / 2, wx, ex, nz, sz };
}
let satDetail = null, satBusy = false;
function satMesh(p, y, off) { const m = new THREE.Mesh(p.geo, new THREE.MeshStandardMaterial({ map: p.tex, roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: off, polygonOffsetUnits: off })); m.position.y = y; m.receiveShadow = true; return m; }
async function updateSatDetail(force) {
  if (satBusy || !S.photo) return; const c = satDetail && satDetail.userData;
  if (!force && c && Math.hypot(c.cx - S.pos.x, c.cz - S.pos.z) < 160) return;
  satBusy = true; const [lon, lat] = toLL(S.pos.x, S.pos.z); const o = O.slice();
  const p = await satPlane(lon, lat, 380, 18, 64); satBusy = false;
  if (!p || O[0] !== o[0] || O[1] !== o[1]) return;
  if (satDetail) { world.remove(satDetail); satDetail.geometry.dispose(); satDetail.material.map.dispose(); }
  satDetail = satMesh(p, .01, -.6); terrGroup(satDetail); satDetail.userData = { cx: p.cx, cz: p.cz }; world.add(satDetail);
}

/* ================= WORLD BUILDING ================= */
let world = new THREE.Group(); scene.add(world);
let ground = null;
const W = { segs: [], grid: new Map(), bgrid: new Map(), graph: null, signals: [], pois: [], roadsByWay: [] };
const GC = 40; const gkey = (x, z) => Math.floor(x / GC) + ',' + Math.floor(z / GC);
function gridAdd(map, x0, z0, x1, z1, item) { for (let gx = Math.floor(Math.min(x0, x1) / GC); gx <= Math.floor(Math.max(x0, x1) / GC); gx++) for (let gz = Math.floor(Math.min(z0, z1) / GC); gz <= Math.floor(Math.max(z0, z1) / GC); gz++) { const k = gx + ',' + gz; let l = map.get(k); if (!l) map.set(k, l = []); l.push(item); } }
function gridNear(map, x, z) { const out = new Set(); const gx = Math.floor(x / GC), gz = Math.floor(z / GC); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const l = map.get((gx + i) + ',' + (gz + j)); if (l) l.forEach(v => out.add(v)); } return out; }

// ribbon along a polyline; hs = per-vertex height
function ribbon(pts, hs, width, vScale, yOff = 0, absH = false) {
  if (TER.data && pts.length > 1) { [pts, hs] = densify(pts, hs, 8); if (absH) hs = hs.map((h, i) => h - terrainE(pts[i][0], pts[i][1])); }
  const n = pts.length; if (n < 2) return null;
  const pos = [], uv = [], nor = [], idx = []; let acc = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let tx = b[0] - a[0], tz = b[1] - a[1]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    let nx = -tz, nz = tx, m = 1;
    if (i > 0 && i < n - 1) { const d1 = [p[0] - a[0], p[1] - a[1]], l1 = Math.hypot(...d1) || 1; const n1x = -d1[1] / l1, n1z = d1[0] / l1; m = 1 / Math.max(.35, nx * n1x + nz * n1z); }
    if (i > 0) acc += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
    const hw = width / 2 * m, y = (hs ? hs[i] : 0) + yOff;
    pos.push(p[0] + nx * hw, y, p[1] + nz * hw, p[0] - nx * hw, y, p[1] - nz * hw);
    uv.push(0, acc / vScale, 1, acc / vScale); nor.push(0, 1, 0, 0, 1, 0);
    if (i < n - 1) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  fixUp(g); return g;
}
// make sure flat faces point up
function fixUp(g) {
  const p = g.attributes.position, ix = g.index; if (!ix || ix.count < 3) return;
  const a = new THREE.Vector3().fromBufferAttribute(p, ix.getX(0)), b = new THREE.Vector3().fromBufferAttribute(p, ix.getX(1)), c = new THREE.Vector3().fromBufferAttribute(p, ix.getX(2));
  const ny = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
  if (ny < 0) { const arr = ix.array; for (let i = 0; i < arr.length; i += 3) { const t = arr[i + 1]; arr[i + 1] = arr[i + 2]; arr[i + 2] = t; } ix.needsUpdate = true; }
}
function flatPoly(ring, y, uvScale) {
  const contour = ring.map(p => new THREE.Vector2(p[0], p[1]));
  if (THREE.ShapeUtils.isClockWise(contour)) contour.reverse();
  const tris = THREE.ShapeUtils.triangulateShape(contour, []);
  const pos = [], uv = [], nor = [], idx = [];
  contour.forEach(v => { pos.push(v.x, y, v.y); uv.push(v.x / uvScale, v.y / uvScale); nor.push(0, 1, 0); });
  tris.forEach(t => idx.push(t[0], t[1], t[2]));
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); fixUp(g); return g;
}
function walls(ring, h, color, base = 0) {
  // ensure counter-clockwise when seen from above (so normals point outward)
  let area = 0; for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; area += a[0] * b[1] - b[0] * a[1]; }
  const r = area > 0 ? ring.slice().reverse() : ring;
  const pos = [], uv = [], nor = [], col = [], idx = []; let acc = 0;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if (L < .05) continue;
    const nx = -dz / L, nz = dx / L, k = pos.length / 3, u0 = acc / 14, u1 = (acc + L) / 14, v1 = h / 12.8; acc += L;
    pos.push(a[0], base, a[1], b[0], base, b[1], b[0], h, b[1], a[0], h, a[1]);
    uv.push(u0, base / 12.8, u1, base / 12.8, u1, v1, u0, v1);
    for (let j = 0; j < 4; j++) { nor.push(nx, 0, nz); col.push(color.r, color.g, color.b); }
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  // flip faces if the triangle normal disagrees with our outward normal
  const p = g.attributes.position; if (idx.length) { const A = new THREE.Vector3().fromBufferAttribute(p, 0), B = new THREE.Vector3().fromBufferAttribute(p, 1), C = new THREE.Vector3().fromBufferAttribute(p, 2); const fn = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(C, A)); if (fn.x * nor[0] + fn.z * nor[2] < 0) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } g.setIndex(idx); } }
  return g;
}
function buildingHeight(t, id, area) {
  // real data first: height in metres, or number of floors (+ roof floors)
  const rl = parseFloat(t['roof:levels']) > 0 ? parseFloat(t['roof:levels']) * 2.6 : 0;
  if (t.height) { const h = parseFloat(t.height); if (h > 0) return Math.min(h, 500); }
  if (t['building:levels']) { const l = parseFloat(t['building:levels']); if (l > 0) return l * 3.1 + .6 + rl; }
  // no data: a typical number of floors for that kind and size of building
  const b = t.building, r = hash(id), fl = n => Math.round(n) * 3.1 + .6;
  if (/^(shed|garage|garages|hut|cabin|kiosk|toilets|carport|service|roof|greenhouse|barn|stable|cowshed|sty)$/.test(b)) return 3 + r;
  if (/house|detached|bungalow|semidetached_house|farm|terrace/.test(b)) return fl(1 + r * 1.6);
  if (/apartments|residential|dormitory/.test(b)) return fl(3 + r * 3);
  if (/commercial|office|retail|hotel/.test(b)) return fl(2 + r * 3 + (area > 3000 ? 2 : 0));
  if (/industrial|warehouse|factory|hangar/.test(b)) return 6 + r * 4;
  if (/hospital|school|college|university|public|civic|government/.test(b)) return fl(2 + r * 2);
  if (/temple|church|mosque|shrine|religious/.test(b)) return 6 + r * 5;
  return area < 50 ? fl(1) : area < 180 ? fl(1.5 + r * 1.5) : area < 700 ? fl(2.5 + r * 1.5) : fl(3 + r * 2);
}
function facadeKind(t, h, id) {
  const b = t.building || '', r = hash(id + 7);
  if (b === 'hospital' || t.amenity === 'hospital' || t.healthcare) return 'hosp';
  if (h > 45) return r < .6 ? 'glass' : 'office';
  if (/house|detached|terrace|bungalow|semidetached/.test(b) || h < 8) return r < .3 ? 'brick' : 'house';
  if (/commercial|office|retail/.test(b)) return r < .4 ? 'glass' : 'office';
  return r < .25 ? 'brick' : r < .8 ? 'apart' : 'office';
}
const TINTS = ['#ffffff', '#f3ece0', '#e9eef2', '#f4e6d8', '#e8e2d0', '#dfe8df', '#f2dede'];

function bridgeHeights(pts, t) {
  const n = pts.length, hs = new Array(n).fill(0);
  if (t.bridge && t.bridge !== 'no') {
    const cum = [0]; for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const L = cum[n - 1], lay = Math.max(1, parseInt(t.layer) || 1);
    const H = Math.min(lay * 7, Math.max(2.2, L * .11)) + (lay > 1 ? (lay - 1) * 2 : 0), ramp = Math.min(40, L * .3);
    for (let i = 0; i < n; i++) hs[i] = H * Math.min(1, cum[i] / ramp, (L - cum[i]) / ramp);
    // keep ends at H if the way is short (bridge pieces usually connect to ramps)
  }
  return hs;
}

async function buildTile(T, data, sat) {
  const first = !S.running;
  const bigTrees = [], roadGeo = {}, sideGeo = [], bridgeGeo = [], railGeoB = [], roofSat = [], pitchGeo = [], pillarM = [], grassGeo = [], waterGeo = [], railGeo = [], roofGeo = [], wallGeo = {}, treePts = [], lampPts = [], hospitals = [];
  const els = data.elements; let done = 0; const nodeUse = new Map();
  const ways = els.filter(e => e.type === 'way' && e.geometry && e.geometry.length > 1);
  for (const r of els) if (r.type === 'relation' && r.members) relRings(r).forEach((g, k) => ways.push({ type: 'way', id: 'r' + r.id + '_' + k, geometry: g, tags: r.tags || {} }));
  const riverSeen = new Set();
  const pt = g => toW(g.lon, g.lat);
  for (const w of ways) {
    const t = w.tags || {}, P = w.geometry.map(pt);
    if (++done % 400 === 0) { if (first) loadMsg(`Building the world… ${done}/${ways.length}`, .55 + .35 * done / ways.length); await sleep(0); }
    if (wayOwner.has(w.id) && wayOwner.get(w.id) !== T.key && TILES.has(wayOwner.get(w.id))) continue;
    wayOwner.set(w.id, T.key); T.owned.push(w.id);
    if (t.highway && ROAD[t.highway]) {
      if ((t.tunnel && t.tunnel !== 'no') || parseFloat(t.layer) < 0 || t.location === 'underground' || t.indoor === 'yes' || t.highway === 'corridor') continue;
      if (t.area === 'yes') continue;
      const [wd0, drive, style, layer] = ROAD[t.highway];
      const lanes = parseInt(t.lanes) || 0, wd = t.width && parseFloat(t.width) > .8 ? Math.min(40, parseFloat(t.width)) : lanes ? Math.max(wd0 * .6, lanes * 3.2) : t.service === 'alley' || t.service === 'driveway' ? 3 : wd0;
      const hs0 = bridgeHeights(P, t), isB = hs0.some(h => h > .5);
      let hs = hs0, hsRel = hs0;
      if (isB) { const e0 = terrainE(P[0][0], P[0][1]), e1 = terrainE(P[P.length - 1][0], P[P.length - 1][1]); let L = 0; const cum = [0]; for (let i = 1; i < P.length; i++) cum.push(L += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); hs = hs0.map((h, i) => h + e0 + (e1 - e0) * (L ? cum[i] / L : 0)); hsRel = hs.map((h, i) => h - terrainE(P[i][0], P[i][1])); }
      const y = .04 + layer * .006;
      const g = ribbon(P, isB ? hs : null, wd, 12, y, isB); if (g) (roadGeo[style] = roadGeo[style] || []).push(g);
      if (!sat && drive && !isB && t.highway !== 'service') { const sw = ribbon(P, null, wd + 5, 6, .02); if (sw) sideGeo.push(sw); }
      if (isB) { // bridge deck, sides and pillars
        for (const s of [-1, 1]) { bridgeGeo.push(bridgeSide(P, hsRel, wd, s, -1.3, .95)); railGeoB.push(bridgeSide(P, hsRel, wd + .2, s, .95, 1.15)); }
        const under = ribbon(P, hs.map(h => h - 1.3), wd + .5, 8, 0, true); if (under) bridgeGeo.push(under);
        let mi = 0, mh = 0; hs0.forEach((h, i) => { if (h > mh) { mh = h; mi = i; } });
        const bn = t['bridge:name'] || t['name:en'] || t.name; T.pois.push({ x: P[mi][0], z: P[mi][1], y: mh + 4.5, kind: 'bridge', name: bn ? (/bridge|pul|setu|pool/i.test(bn) ? bn : bn + ' (bridge)') : 'Bridge' });
        let acc = 0; for (let i = 1; i < P.length; i++) { const L = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); acc += L; if (acc > 18 && hs0[i] > 2.2) { acc = 0; pillarM.push([P[i][0], P[i][1], hsRel[i]]); } }
      }
      if (style !== 'dirt' && style !== 'paving' && w.nodes && w.nodes.length === P.length) w.nodes.forEach((id, i) => { const u = nodeUse.get(id); if (u) { u.n++; u.w = Math.max(u.w, wd); u.y = Math.max(u.y, hsRel[i] + y); } else nodeUse.set(id, { n: 1, w: wd, y: hsRel[i] + y, p: P[i] }); });
      const name = t['name:en'] || t.name || '', loc = t['name:en'] && t.name && t.name !== t['name:en'] ? t.name : '';
      const way = { id: w.id, t, P, hs, isB, wd, name, loc, drive, oneway: t.oneway === 'yes' || t.oneway === '1' || t.junction === 'roundabout' || t.highway === 'motorway' ? 1 : t.oneway === '-1' ? -1 : 0, nodes: w.nodes || [], speed: { motorway: 25, trunk: 20, primary: 15, secondary: 13, tertiary: 12 }[t.highway] || 9 };
      for (let i = 1; i < P.length; i++) { const s = { a: P[i - 1], b: P[i], w: wd, way, i }; T.segs.push(s); gridAdd(W.grid, P[i - 1][0], P[i - 1][1], P[i][0], P[i][1], s); }
      if (drive) T.ways.push(way);
      continue;
    }
    if (t.railway === 'rail') { const g = ribbon(P, null, 3, 4, .03); if (g) railGeo.push(g); continue; }
    if (t.waterway) {
      const wdw = parseFloat(t.width) > 0 ? parseFloat(t.width) : t.waterway === 'river' ? 16 : t.waterway === 'canal' ? 10 : t.waterway === 'drain' ? 2 : 3;
      const g = ribbon(P, null, wdw, 30, .025); if (g) waterGeo.push(g);
      const nm = t['name:en'] || t.name; if (nm && P.length > 1) { const m = P[Math.floor(P.length / 2)], key = nm + '|' + Math.round(m[0] / 250) + ',' + Math.round(m[1] / 250); if (!riverSeen.has(key)) { riverSeen.add(key); T.pois.push({ x: m[0], z: m[1], y: 3, kind: 'river', name: nm + (/river|nadi|khola|canal|stream|creek|brook/i.test(nm) ? '' : ' (' + t.waterway + ')') }); } }
      continue;
    }
    const closed = P.length > 3 && Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < .5;
    if (!closed) continue;
    const ring = P.slice(0, -1);
    if (t.building) {
      let area = 0; for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; area += a[0] * b[1] - b[0] * a[1]; } area = Math.abs(area / 2);
      if (area < 8) continue;
      const h = buildingHeight(t, w.id, area), kind = facadeKind(t, h, w.id), tint = tagColor(t['building:colour']) || new THREE.Color(TINTS[Math.floor(hash(w.id + 3) * TINTS.length)]).convertSRGBToLinear();
      const base = parseFloat(t.min_height) > 0 ? parseFloat(t.min_height) : parseFloat(t['building:min_level']) > 0 ? parseFloat(t['building:min_level']) * 3.2 : 0;
      const solid = !/^(roof|carport|canopy|bridge|construction|ruins|no|transportation|grandstand|shelter)$/.test(t.building) && !(parseFloat(t.layer) > 0 && !base) && h - base > 1.5;
      if (!solid) { try { (sat ? roofSat : roofGeo).push(flatPoly(ring, Math.min(h, 5), 8)); } catch (e) { } continue; }
      const shape = t['roof:shape'] || '', pitched = /^(gabled|hipped|pyramidal|half-hipped|gambrel|mansard|dome|onion|round|cone)$/.test(shape) && area < 3000;
      const rh = pitched ? Math.min(h - base - 2, parseFloat(t['roof:height']) || (t['roof:levels'] ? parseFloat(t['roof:levels']) * 2.8 : Math.min(5, Math.sqrt(area) * .3))) : 0;
      (wallGeo[kind] = wallGeo[kind] || []).push(walls(ring, h - Math.max(0, rh), tint, base));
      if (pitched && rh > .5) pitchGeo.push(pitchRoof(ring, h - rh, rh, tagColor(t['roof:colour']) || new THREE.Color(/dome|onion/.test(shape) ? '#d9b44a' : '#9c4a32').convertSRGBToLinear()));
      else try { (sat ? roofSat : roofGeo).push(flatPoly(ring, h, 8)); } catch (e) { }
      let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const p of ring) { x0 = Math.min(x0, p[0]); z0 = Math.min(z0, p[1]); x1 = Math.max(x1, p[0]); z1 = Math.max(z1, p[1]); }
      const b = { ring, bb: [x0, z0, x1, z1], h }; gridAdd(W.bgrid, x0, z0, x1, z1, b); T.blds.push(b);
      if (kind === 'hosp' || t.amenity === 'hospital') hospitals.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, h, name: t['name:en'] || t.name || 'Hospital' });
      else if (t.name || t['name:en']) T.pois.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, y: h + 2.5, kind: POI_COL[t.amenity] ? t.amenity : t.shop ? 'shop' : 'building', name: t['name:en'] || t.name });
      continue;
    }
    if (t.name || t['name:en']) { let cx = 0, cz = 0; ring.forEach(p => { cx += p[0]; cz += p[1]; }); T.pois.push({ x: cx / ring.length, z: cz / ring.length, y: 4, kind: poiKind(t), name: t['name:en'] || t.name }); }
    const isWater = t.natural === 'water' || t.water || t.landuse === 'reservoir' || t.landuse === 'basin', isGreen = !isWater && (t.landuse || t.leisure || t.natural);
    try {
      if (isWater) waterGeo.push(flatPoly(ring, .02, 20));
      else if (isGreen) {
        grassGeo.push(flatPoly(ring, .015, 6));
        const wooded = /^(forest|wood|orchard)$/.test(t.landuse || t.natural || '');
        if (wooded) { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const p of ring) { x0 = Math.min(x0, p[0]); z0 = Math.min(z0, p[1]); x1 = Math.max(x1, p[0]); z1 = Math.max(z1, p[1]); } const dens = /forest|wood/.test(t.landuse || t.natural) ? 70 : 140; const n = Math.min(400, ((x1 - x0) * (z1 - z0)) / dens); for (let i = 0; i < n; i++) { const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0); if (inPoly(x, z, ring)) treePts.push([x, z, .8 + rnd() * .7]); } }
      }
    } catch (e) { }
  }
  // nodes: trees, signals, POIs
  for (const e of els) {
    if (e.type !== 'node') continue; const t = e.tags || {}, [x, z] = toW(e.lon, e.lat); { const [ti, tj] = tileOf(x, z); if (ti !== T.i || tj !== T.j) continue; }
    if (t.natural === 'tree') {
      const txt = [t.species, t['species:en'], t.genus, t.taxon, t.name, t['name:en'], t['species:wikidata']].join(' ').toLowerCase();
      if (/religiosa|peepal|pipal|pippal|bodhi|\bbo\b|bo tree|Q309305|ashwath|ashvattha/.test(txt)) { bigTrees.push([x, z]); T.pois.push({ x, z, y: 15, kind: 'tree', name: t['name:en'] || t.name || 'Peepal (Bo) tree' }); }
      else if (/banyan|benghalensis/.test(txt)) { bigTrees.push([x, z]); T.pois.push({ x, z, y: 15, kind: 'tree', name: t['name:en'] || t.name || 'Banyan tree' }); }
      else { treePts.push([x, z, .9 + rnd() * .6]); if (t.name || t['name:en']) T.pois.push({ x, z, y: 9, kind: 'tree', name: t['name:en'] || t.name }); }
    }
    else if (t.highway === 'street_lamp') lampPts.push([x, z, 0, 0]);
    else if (t.highway && SIGKIND[t.highway] || t.railway === 'level_crossing') { const kind = t.railway === 'level_crossing' ? 'level_crossing' : t.highway; T.signals.push({ id: e.id, kind, x, z, phase: e.id % 25, state: {} }); }
    else { const name = t['name:en'] || t.name; const k = poiKind(t); if (name && k) T.pois.push({ x, z, y: buildingAt(x, z) + 2.5, kind: k, name: name + (t.shop && t.shop !== 'yes' ? ' · ' + t.shop.replace(/_/g, ' ') : '') }); }
  }
  if (first) loadMsg('Placing roads, buildings and trees…', .92); await sleep(0);
  const add = (geos, mat, opts = {}) => {
    const buckets = new Map();
    for (const g of geos) { if (!g || !g.attributes.position.count) continue; const p = g.attributes.position; const key = Math.floor(p.getX(0) / 250) + ',' + Math.floor(p.getZ(0) / 250); let b = buckets.get(key); if (!b) buckets.set(key, b = []); b.push(g); }
    for (const list of buckets.values()) { const g = list.length === 1 ? list[0] : mergeGeometries(list, false); if (!g) continue; g.computeBoundingSphere(); const m = new THREE.Mesh(g, mat); m.receiveShadow = opts.rs !== false; m.castShadow = !!opts.cs; T.group.add(m); if (list.length > 1) list.forEach(x => x.dispose()); }
  };
  TEX.grass.repeat.set(1, 1);
  if (sat) { T.group.add(satMesh(sat, 0, -.3)); grassGeo.length = 0; }
  add(grassGeo, MAT.grass); add(waterGeo, MAT.water); add(sideGeo, MAT.side);
  const caps = []; for (const u of nodeUse.values()) if (u.n > 1) { const c = new THREE.CircleGeometry(u.w / 2 * 1.02, 20); c.rotateX(-Math.PI / 2); c.translate(u.p[0], u.y + .002, u.p[1]); caps.push(c); }
  add(caps, MAT.road_plain);
  for (let i = treePts.length - 1; i >= 0; i--) { const p = treePts[i], nr = nearestSeg(p[0], p[1]); if ((nr && nr.e < 1.8) || buildingAt(p[0], p[1]) > 0) treePts.splice(i, 1); }
  add(railGeo, new THREE.MeshStandardMaterial({ color: 0x6b5a4a, roughness: 1 }));
  for (const s in roadGeo) add(roadGeo[s], MAT['road_' + s]);
  add(bridgeGeo, MAT.concrete, { cs: true }); add(railGeoB, MAT.bridgeRail);
  for (const k in wallGeo) add(wallGeo[k], FACADE[k], { cs: true });
  add(roofGeo, MAT.roof, { cs: false });
  add(pitchGeo, MAT.pitch, { cs: true });
  if (roofSat.length) { // real rooftops: the satellite photo is laid on each flat roof
    const k = (sat.ex - sat.wx), q = (sat.sz - sat.nz);
    for (const g of roofSat) { const p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - sat.wx) / k, 1 - (p.getZ(i) - sat.nz) / q); }
    add(roofSat, new THREE.MeshStandardMaterial({ map: sat.tex, roughness: .9, metalness: 0 }), { cs: false });
  }
  // trees
  const tp = treePts.slice(0, S.gfx === 'high' ? 12000 : 5000);
  if (tp.length) {
    const trunkG = new THREE.CylinderGeometry(.18, .26, 3, 6); trunkG.translate(0, 1.5, 0);
    const crownG = new THREE.IcosahedronGeometry(2.4, 1); crownG.scale(1, 1.15, 1); crownG.translate(0, 4.6, 0);
    const ti = new THREE.InstancedMesh(trunkG, MAT.trunk, tp.length), ci = new THREE.InstancedMesh(crownG, MAT.leaf, tp.length);
    const mm = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
    tp.forEach((p, i) => { const s = p[2]; q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6.28); mm.compose(new THREE.Vector3(p[0], 0, p[1]), q, new THREE.Vector3(s, s, s)); ti.setMatrixAt(i, mm); ci.setMatrixAt(i, mm); c.setHSL(.22 + rnd() * .1, .45 + rnd() * .2, .22 + rnd() * .12); ci.setColorAt(i, c); });
    ti.castShadow = ci.castShadow = true; T.group.add(ti, ci);
  }
  // big Peepal / Bo and Banyan trees
  if (bigTrees.length) {
    const trunkG = new THREE.CylinderGeometry(.7, 1.3, 7, 10); trunkG.translate(0, 3.5, 0);
    const crownG = new THREE.IcosahedronGeometry(7, 2); crownG.scale(1.2, .75, 1.2); crownG.translate(0, 10, 0);
    const ti = new THREE.InstancedMesh(trunkG, MAT.trunk, bigTrees.length), ci = new THREE.InstancedMesh(crownG, MAT.leaf, bigTrees.length); const mm = new THREE.Matrix4(), c = new THREE.Color(0x3f6b2a);
    bigTrees.forEach((p, i) => { mm.makeTranslation(p[0], 0, p[1]); ti.setMatrixAt(i, mm); ci.setMatrixAt(i, mm); ci.setColorAt(i, c); }); ti.castShadow = ci.castShadow = true; T.group.add(ti, ci);
    for (const p of bigTrees) { const plat = new THREE.Mesh(new THREE.CylinderGeometry(3, 3.2, .6, 20), MAT.concrete); plat.position.set(p[0], .3, p[1]); T.group.add(plat); }
  }
  // street lamps (only where mapped)
  if (lampPts.length) {
    const lp = lampPts.slice(0, 2500);
    const poleG = new THREE.CylinderGeometry(.08, .12, 8, 6); poleG.translate(0, 4, 0);
    const armG = new THREE.BoxGeometry(.1, .1, 2); armG.translate(0, 8, -1);
    const headG = new THREE.BoxGeometry(.4, .15, .7); headG.translate(0, 7.9, -1.9);
    const pm = mergeGeometries([poleG, armG]);
    const pi = new THREE.InstancedMesh(pm, MAT.pole, lp.length), hi = new THREE.InstancedMesh(headG, MAT.lamp, lp.length);
    const mm = new THREE.Matrix4(), q = new THREE.Quaternion();
    lp.forEach((p, i) => { q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p[3]); mm.compose(new THREE.Vector3(p[0], p[2], p[1]), q, new THREE.Vector3(1, 1, 1)); pi.setMatrixAt(i, mm); hi.setMatrixAt(i, mm); });
    pi.castShadow = true; T.group.add(pi, hi);
  }
  // pillars: never in the middle of a road below
  for (let i = pillarM.length - 1; i >= 0; i--) { const [x, z] = pillarM[i]; for (const s of gridNear(W.grid, x, z)) { if (s.way.hs.some(h => h > .5)) continue; if (segDist(x, z, s.a[0], s.a[1], s.b[0], s.b[1])[0] < s.w / 2 + 1.5) { pillarM.splice(i, 1); break; } } }
  // pillars
  if (pillarM.length) { const pg = new THREE.CylinderGeometry(.9, 1.1, 1, 12); pg.translate(0, .5, 0); const im = new THREE.InstancedMesh(pg, MAT.concrete, pillarM.length); const mm = new THREE.Matrix4(); pillarM.forEach((p, i) => { mm.compose(new THREE.Vector3(p[0], 0, p[1]), new THREE.Quaternion(), new THREE.Vector3(1, p[2] - .6, 1)); im.setMatrixAt(i, mm); }); im.castShadow = true; T.group.add(im); }
  // hospital crosses on roofs
  for (const h of hospitals) { const cr = makeCross(); cr.position.set(h.x, h.h + 4, h.z); T.group.add(cr); T.pois.push({ x: h.x, z: h.z, y: h.h + 9, kind: 'hospital', name: h.name, big: true }); }
  buildSignals(T); buildLabels(T);
}
// join the outer members of a multipolygon relation into closed rings (big lakes, rivers, buildings)
function relRings(r) {
  const parts = r.members.filter(m => m.type === 'way' && m.geometry && m.geometry.length > 1 && m.role !== 'inner').map(m => m.geometry.filter(Boolean));
  const eq = (a, b) => Math.abs(a.lat - b.lat) < 1e-7 && Math.abs(a.lon - b.lon) < 1e-7, rings = [];
  while (parts.length) {
    let ring = parts.shift().slice(), guard = 0;
    while (!eq(ring[0], ring[ring.length - 1]) && guard++ < 500) {
      const end = ring[ring.length - 1]; let found = -1, rev = false;
      for (let i = 0; i < parts.length; i++) { const q = parts[i]; if (eq(q[0], end)) { found = i; break; } if (eq(q[q.length - 1], end)) { found = i; rev = true; break; } }
      if (found < 0) break; const q = parts.splice(found, 1)[0]; ring = ring.concat((rev ? q.slice().reverse() : q).slice(1));
    }
    if (ring.length > 3 && eq(ring[0], ring[ring.length - 1])) rings.push(ring);
  }
  return rings;
}
function tagColor(v) { if (!v) return null; try { const c = new THREE.Color(); c.setStyle(String(v).trim().replace(/_/g, ''), THREE.SRGBColorSpace); return c.convertSRGBToLinear(); } catch (e) { return null; } }
// sloped roof: a fan from the middle of the house up to its ridge
function pitchRoof(ring, y, rh, color) {
  let cx = 0, cz = 0; ring.forEach(p => { cx += p[0]; cz += p[1]; }); cx /= ring.length; cz /= ring.length;
  const pos = [], uv = [], col = [];
  for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; pos.push(a[0], y, a[1], b[0], y, b[1], cx, y + rh, cz); uv.push(0, 0, 1, 0, .5, 1); for (let j = 0; j < 3; j++) col.push(color.r, color.g, color.b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals(); return g;
}
function bridgeSide(P, hs, wd, s, y0 = -1.2, y1 = 1.0) {
  const pos = [], idx = [], nor = [], uv = [];
  for (let i = 0; i < P.length; i++) {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)]; let tx = b[0] - a[0], tz = b[1] - a[1]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const nx = -tz * s, nz = tx * s, x = P[i][0] + nx * (wd / 2 + .25), z = P[i][1] + nz * (wd / 2 + .25), y = hs[i];
    pos.push(x, y + y0, z, x, y + y1, z); nor.push(nx, 0, nz, nx, 0, nz); uv.push(i, 0, i, 1);
    if (i < P.length - 1) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}
const bridgeMatSide = () => { MAT.concrete.side = THREE.DoubleSide; MAT.pitch = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8, side: THREE.DoubleSide }); MAT.bridgeRail = new THREE.MeshStandardMaterial({ color: 0xf2c94c, emissive: 0x4a3500, roughness: .4, metalness: .3, side: THREE.DoubleSide }); };
function makeCross() { const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: 0xe8251a, emissive: 0xe8251a, emissiveIntensity: .6 }); g.add(new THREE.Mesh(new THREE.BoxGeometry(6, 2, .6), m), new THREE.Mesh(new THREE.BoxGeometry(2, 6, .6), m)); const g2 = g.clone(); g2.rotation.y = Math.PI / 2; const o = new THREE.Group(); o.add(g, g2); return o; }
function inPoly(x, z, r) { let ins = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) ins = !ins; } return ins; }
function disposeGroup(g) { g.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.map && o.material.map.userData.sat) { o.material.map.dispose(); o.material.dispose(); } }); }

/* ================= LABELS (signboards) ================= */
const labelCache = new Map();
function labelTex(text, color) {
  const key = text + color; if (labelCache.has(key)) return labelCache.get(key);
  const c = document.createElement('canvas'), g = c.getContext('2d'); const F = '600 34px Inter, system-ui, sans-serif'; g.font = F;
  const tw = Math.min(700, g.measureText(text).width); c.width = tw + 64; c.height = 56; g.font = F;
  g.fillStyle = 'rgba(12,14,18,.72)'; g.beginPath(); g.roundRect(0, 4, c.width, 48, 24); g.fill();
  g.fillStyle = color; g.beginPath(); g.arc(26, 28, 10, 0, 7); g.fill();
  g.lineWidth = 5; g.strokeStyle = 'rgba(0,0,0,.6)'; g.textBaseline = 'middle'; g.strokeText(text, 46, 29, tw); g.fillStyle = '#fff'; g.fillText(text, 46, 29, tw);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const r = { t, a: c.width / c.height }; labelCache.set(key, r); return r;
}
function buildLabels(T) {
  const labelGroup = T.labels = new THREE.Group(); T.group.add(labelGroup);
  for (const p of T.pois) {
    const { t, a } = labelTex(p.name.slice(0, 40), POI_COL[p.kind] || '#ffd23f');
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false, fog: false, sizeAttenuation: false })); const h = p.big ? .05 : .034;
    sp.scale.set(h * a, h, 1); sp.position.set(p.x, p.y + terrainE(p.x, p.z), p.z); sp.userData.p = p; sp.visible = false; labelGroup.add(sp);
  }
}
function updateLabels() {
  for (const T of TILES.values()) if (T.labels) T.labels.visible = S.labels;
  if (!S.labels) return;
  const L = []; for (const T of TILES.values()) if (T.labels) for (const sp of T.labels.children) { const p = sp.userData.p; sp.userData.d = Math.hypot(p.x - S.pos.x, p.z - S.pos.z); sp.visible = false; if (sp.userData.d < (p.big ? 700 : 260)) L.push(sp); }
  L.sort((a, b) => a.userData.d - b.userData.d).slice(0, 60).forEach(sp => sp.visible = true);
}

/* ================= TRAFFIC SIGNALS ================= */
const LC = { green: 0x2bd45a, yellow: 0xffc21a, red: 0xff2a1a };
function lightFor(s, hdg, t) { const ns = Math.abs(Math.cos(hdg * D2R)) > .707; const c = ((t / 1000 + s.phase + (ns ? 0 : 12.5)) % 25); return c < 10 ? 'green' : c < 12.5 ? 'yellow' : 'red'; }
function buildSignals(T) {
  const poleG = new THREE.CylinderGeometry(.09, .12, 4.2, 8); poleG.translate(0, 2.1, 0);
  for (const s of T.signals) {
    const g = new THREE.Group(); let px = s.x, pz = s.z;
    const nr = nearestSeg(s.x, s.z);
    if (nr && nr.e < 3) { const sg = nr.s, dx = sg.b[0] - sg.a[0], dz = sg.b[1] - sg.a[1], L = Math.hypot(dx, dz) || 1, side = S.leftHand ? -1 : 1, off = sg.w / 2 + 1.3; px = nr.x - dz / L * off * side; pz = nr.z + dx / L * off * side; g.rotation.y = -hdgOf(dx, dz) * D2R; }
    g.position.set(px, heightAt(s.x, s.z, 0), pz);
    if (s.kind === 'traffic_signals') {
      g.add(new THREE.Mesh(poleG, MAT.pole));
      const box = new THREE.Mesh(new THREE.BoxGeometry(.45, 1.3, .35), new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: .6 })); box.position.y = 4.6; g.add(box);
      s.lamps = ['red', 'yellow', 'green'].map((c, i) => { const m = new THREE.Mesh(new THREE.SphereGeometry(.14, 12, 8), new THREE.MeshStandardMaterial({ color: 0x222222, emissive: LC[c], emissiveIntensity: 0 })); m.position.set(0, 5.0 - i * .4, .2); g.add(m); const m2 = m.clone(); m2.material = m.material; m2.position.z = -.2; g.add(m2); return m; });
    } else {
      const col = { stop: 0xe8251a, give_way: 0xffffff, crossing: 0x2563eb, level_crossing: 0xffffff }[s.kind];
      const p = new THREE.Mesh(new THREE.CylinderGeometry(.05, .05, 2.4, 6), MAT.pole); p.position.y = 1.2; g.add(p);
      const sh = s.kind === 'stop' ? new THREE.CylinderGeometry(.45, .45, .05, 8) : new THREE.CylinderGeometry(.5, .5, .05, 3);
      const sg = new THREE.Mesh(sh, new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: .15 })); sg.rotation.x = Math.PI / 2; sg.position.y = 2.5; g.add(sg);
      if (s.kind === 'crossing') { const zebra = zebraMesh(); zebra.position.set(s.x, heightAt(s.x, s.z, 0) + .07, s.z); T.group.add(zebra); orientToRoad(zebra, s.x, s.z); }
    }
    T.group.add(g); s.mesh = g;
  }
}
function zebraMesh() { const c = cnv(128, 128, (g, w, h) => { g.clearRect(0, 0, w, h); g.fillStyle = 'rgba(245,245,240,.92)'; for (let x = 0; x < w; x += 32) g.fillRect(x + 4, 0, 18, h); }); c.wrapS = c.wrapT = THREE.ClampToEdgeWrapping; const m = new THREE.Mesh(new THREE.PlaneGeometry(8, 3.5), new THREE.MeshStandardMaterial({ map: c, transparent: true, roughness: .8, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })); m.rotation.x = -Math.PI / 2; m.receiveShadow = true; return m; }
function orientToRoad(m, x, z) { const nr = nearestSeg(x, z); if (nr) { const s = nr.s; m.rotation.z = -Math.atan2(s.b[1] - s.a[1], s.b[0] - s.a[0]) + Math.PI / 2; } }
function updateSignals(dt) {
  const now = Date.now(); let ahead = null, ad = 1e9;
  for (const s of W.signals) {
    const dx = s.x - S.pos.x, dz = s.z - S.pos.z, d = Math.hypot(dx, dz);
    if (s.kind === 'traffic_signals') { s.light = lightFor(s, S.heading, now); if (s.lamps && d < 300) s.lamps.forEach((m, i) => m.material.emissiveIntensity = (['red', 'yellow', 'green'][i] === s.light) ? 6 : 0); }
    if (d > 300) continue;
    const rel = Math.abs(angDiff(hdgOf(dx, dz), S.heading));
    if (d < 120 && rel < 35 && d < ad) { ad = d; ahead = s; }
    judge(s, d, rel);
  }
  const w = $('warn');
  if (ahead) { w.classList.remove('hidden'); w.querySelector('span').innerHTML = (ahead.kind === 'traffic_signals' ? `<i style="background:#${LC[ahead.light].toString(16).padStart(6, '0')}"></i>` : '') + SIGKIND[ahead.kind] + '<br>' + Math.round(ad) + ' m'; } else w.classList.add('hidden');
}
function judge(s, d, rel) {
  if (S.walk) return;
  const st = s.state, kmh = Math.abs(S.speed) * 3.6;
  if (d < 16) { if (!st.near) { st.near = true; st.min = kmh; st.lightIn = s.light; st.app = rel < 60; } st.min = Math.min(st.min, kmh); return; }
  if (st.near && d > 24) {
    st.near = false; if (!st.app) return;
    if (s.kind === 'stop' && st.min > 5) penal(5, 'You rolled through a STOP sign. Come to a full stop next time.');
    else if (s.kind === 'traffic_signals' && st.lightIn === 'red' && st.min > 8) penal(10, 'Red light! Wait for green.');
    else if ((s.kind === 'crossing' || s.kind === 'level_crossing') && st.min > (S.veh === 'car' ? 35 : 20)) penal(3, 'Slow down at crossings. People may be walking.');
    else if (s.kind === 'stop' || s.kind === 'traffic_signals') S.sense = Math.min(100, S.sense + 1);
  }
}
function penal(n, m) { S.sense = Math.max(0, S.sense - n); tip(m, 3200); say(m); }

/* ================= ROAD QUERIES ================= */
function nearestSeg(x, z, pref) {
  let best = null;
  for (const s of gridNear(W.grid, x, z)) { const d = segDist(x, z, s.a[0], s.a[1], s.b[0], s.b[1]); const e = d[0] - s.w / 2; if (!best || e < best.e) best = { e, s, x: d[1], z: d[2], t: d[3] }; }
  return best;
}
// height of the drivable surface: picks the layer closest to the current height (so you can go under or over bridges)
function heightAt(x, z, cur) {
  let best = terrainE(x, z), bd = 2.2;
  for (const s of gridNear(W.grid, x, z)) {
    const hs = s.way.hs; if (!hs[s.i] && !hs[s.i - 1]) continue;
    const d = segDist(x, z, s.a[0], s.a[1], s.b[0], s.b[1]); if (d[0] > s.w / 2 + .8) continue;
    const h = hs[s.i - 1] + (hs[s.i] - hs[s.i - 1]) * d[3];
    if (Math.abs(h - cur) < bd) { bd = Math.abs(h - cur); best = h; }
  }
  return best;
}
function buildingAt(x, z) { for (const b of gridNear(W.bgrid, x, z)) { if (x < b.bb[0] || x > b.bb[2] || z < b.bb[1] || z > b.bb[3]) continue; if (inPoly(x, z, b.ring)) return b.h; } return 0; }
function hitBuilding(x, z) { for (const b of gridNear(W.bgrid, x, z)) { if (x < b.bb[0] || x > b.bb[2] || z < b.bb[1] || z > b.bb[3]) continue; if (inPoly(x, z, b.ring)) return true; } return false; }

/* ================= VEHICLE MODELS ================= */
const HL = [];
const paint = c => new THREE.MeshPhysicalMaterial({ color: c, metalness: .55, roughness: .32, clearcoat: 1, clearcoatRoughness: .06 });
const glassM = new THREE.MeshPhysicalMaterial({ color: 0x0d141b, metalness: .1, roughness: .04, clearcoat: 1 });
const tyreM = new THREE.MeshStandardMaterial({ color: 0x161616, roughness: .85 });
const rimM = new THREE.MeshStandardMaterial({ color: 0xd0d4d8, metalness: 1, roughness: .22 });
const chromeM = new THREE.MeshStandardMaterial({ color: 0x222428, metalness: .8, roughness: .35 });
function shadowBlob(w, l) { const t = cnv(128, 128, (g, W, H) => { const gr = g.createRadialGradient(64, 64, 10, 64, 64, 64); gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, W, H); }); t.colorSpace = THREE.NoColorSpace; const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.y = .03; return m; }
function wheel(r = .36, w = .26) {
  const g = new THREE.Group(), spin = new THREE.Group(); g.add(spin);
  const tyre = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 28), tyreM); tyre.rotation.z = Math.PI / 2; spin.add(tyre);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(r * .66, r * .66, w + .02, 24), rimM); rim.rotation.z = Math.PI / 2; spin.add(rim);
  for (let i = 0; i < 5; i++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(w + .04, r * 1.15, .06), chromeM); sp.rotation.x = i * Math.PI * 2 / 5; spin.add(sp); }
  spin.name = 'spin'; g.name = 'wheel'; g.parts = { spin }; return g;
}
function makeCar(color = 0xc4161c, simple = false) {
  const car = new THREE.Group(), body = new THREE.Group(); car.add(body);
  const s = new THREE.Shape(); // side profile: x = length (front +), y = height
  s.moveTo(-2.25, .32); s.lineTo(-2.3, .78); s.quadraticCurveTo(-2.25, .95, -1.9, .98); s.lineTo(-1.55, 1.0); s.quadraticCurveTo(-1.0, 1.36, -.35, 1.4); s.lineTo(.25, 1.38); s.quadraticCurveTo(.65, 1.3, 1.05, .98); s.lineTo(2.0, .86); s.quadraticCurveTo(2.33, .8, 2.32, .55); s.lineTo(2.28, .32);
  s.lineTo(1.9, .32); s.absarc(1.42, .34, .46, 0, Math.PI, false); s.lineTo(-.95, .32); s.absarc(-1.42, .34, .46, 0, Math.PI, false); s.lineTo(-2.25, .32);
  const bg = new THREE.ExtrudeGeometry(s, { depth: 1.62, bevelEnabled: true, bevelThickness: .1, bevelSize: .09, bevelSegments: simple ? 1 : 4, curveSegments: simple ? 6 : 18 });
  bg.translate(0, 0, -.81); bg.rotateY(Math.PI / 2);
  const bm = paint(color); const bodyM = new THREE.Mesh(bg, bm); bodyM.name = 'paint'; bodyM.castShadow = true; body.add(bodyM);
  const gs = new THREE.Shape(); gs.moveTo(-1.48, 1.02); gs.quadraticCurveTo(-.98, 1.33, -.35, 1.36); gs.lineTo(.23, 1.34); gs.quadraticCurveTo(.6, 1.27, 1.0, 1.0); gs.lineTo(-1.48, 1.02);
  const gg = new THREE.ExtrudeGeometry(gs, { depth: 1.74, bevelEnabled: true, bevelThickness: .05, bevelSize: .13, bevelSegments: 2, curveSegments: 12 }); gg.translate(0, 0, -.87); gg.rotateY(Math.PI / 2);
  body.add(new THREE.Mesh(gg, glassM));
  const hl = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3d6, emissiveIntensity: S.time === 'day' ? .25 : 3 }); HL.push(hl);
  const tl = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1a1a, emissiveIntensity: .8 });
  const hls = []; for (const x of [-.62, .62]) { const h = new THREE.Mesh(new THREE.BoxGeometry(.42, .12, .08), hl); h.userData.mat = hl; h.position.set(x, .72, -2.36); body.add(h); hls.push(h); const t = new THREE.Mesh(new THREE.BoxGeometry(.46, .12, .08), tl); t.position.set(x, .82, 2.3); body.add(t); }
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.0, .16, .06), chromeM); grille.position.set(0, .5, -2.36); body.add(grille);
  const tband = new THREE.Mesh(new THREE.BoxGeometry(1.7, .07, .06), tl); tband.position.set(0, .86, 2.31); body.add(tband);
  const bump = new THREE.Mesh(new THREE.BoxGeometry(1.86, .22, .12), new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: .6 })); bump.position.set(0, .42, 2.3); body.add(bump); const b2 = bump.clone(); b2.position.z = -2.33; body.add(b2);
  const plateT = cnv(128, 32, (g, w, h) => { g.fillStyle = '#f5f5f0'; g.fillRect(0, 0, w, h); g.fillStyle = '#111'; g.font = 'bold 22px Inter, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('HOME 01', w / 2, h / 2 + 1); });
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(.52, .13), new THREE.MeshStandardMaterial({ map: plateT, roughness: .5 })); plate.position.set(0, .62, 2.37); body.add(plate);
  if (!simple) for (const x of [-.95, .95]) { const m = new THREE.Mesh(new THREE.BoxGeometry(.18, .1, .22), bm); m.position.set(x, 1.05, -.95); body.add(m); }
  const wheels = []; for (const [x, z] of [[-.84, -1.42], [.84, -1.42], [-.84, 1.42], [.84, 1.42]]) { const w = wheel(); w.position.set(x, .36, z); car.add(w); wheels.push(w); }
  car.add(shadowBlob(2.6, 5.4));
  car.parts = { wheels, tl, bm, hls, body, front: wheels.slice(0, 2) };
  return car;
}
function makeBus(color) { const g = new THREE.Group(); const b = new THREE.Mesh(new THREE.BoxGeometry(2.5, 2.9, 11), paint(color)); b.position.y = 1.85; b.castShadow = true; g.add(b); const w = new THREE.Mesh(new THREE.BoxGeometry(2.55, .9, 10.2), glassM); w.position.y = 2.3; g.add(w); const wheels = []; for (const [x, z] of [[-1.1, -3.6], [1.1, -3.6], [-1.1, 3.6], [1.1, 3.6]]) { const wh = wheel(.5, .3); wh.position.set(x, .5, z); g.add(wh); wheels.push(wh); } g.add(shadowBlob(3.2, 12)); g.parts = { wheels, front: wheels.slice(0, 2), len: 11 }; return g; }
function tube(a, b, r, m) { const v = new THREE.Vector3().subVectors(b, a), L = v.length(); const g = new THREE.Mesh(new THREE.CylinderGeometry(r, r, L, 8), m); g.position.copy(a).addScaledVector(v, .5); g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize()); g.castShadow = true; return g; }
function makeBike() {
  const bike = new THREE.Group(), fm = paint(0x1e88e5), dark = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: .6 });
  const wheels = [];
  for (const z of [-.55, .55]) { const w = new THREE.Group(), spin = new THREE.Group(); w.add(spin); const t = new THREE.Mesh(new THREE.TorusGeometry(.34, .03, 10, 36), tyreM); t.rotation.y = Math.PI / 2; spin.add(t); for (let i = 0; i < 12; i++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(.006, .66, .006), rimM); sp.rotation.x = i * Math.PI / 12; spin.add(sp); } w.position.set(0, .37, z); w.parts = { spin }; bike.add(w); wheels.push(w); }
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const bb = V(0, .42, .05), seat = V(0, .92, .28), head = V(0, .95, -.42), rear = V(0, .37, .55), front = V(0, .37, -.55);
  bike.add(tube(bb, seat, .022, fm), tube(bb, head, .025, fm), tube(seat, head, .02, fm), tube(bb, rear, .016, fm), tube(seat, rear, .014, fm), tube(head, front, .02, rimM));
  const bar = tube(V(-.25, 1.02, -.45), V(.25, 1.02, -.45), .015, dark); bike.add(bar, tube(head, V(0, 1.02, -.45), .02, dark));
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(.12, .05, .26), dark); saddle.position.set(0, .97, .3); bike.add(saddle);
  // rider
  const skin = new THREE.MeshStandardMaterial({ color: 0xc69276, roughness: .7 }), shirt = new THREE.MeshStandardMaterial({ color: 0xffd23f, roughness: .8 }), pants = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: .8 });
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(.17, .42, 6, 12), shirt); torso.position.set(0, 1.32, .05); torso.rotation.x = -.75; torso.castShadow = true; bike.add(torso);
  const headM = new THREE.Mesh(new THREE.SphereGeometry(.12, 16, 12), skin); headM.position.set(0, 1.62, -.22); bike.add(headM);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(.14, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), paint(0xe8251a)); helmet.position.set(0, 1.64, -.22); bike.add(helmet);
  for (const x of [-.17, .17]) bike.add(tube(V(x, 1.48, -.1), V(x * 1.4, 1.03, -.45), .045, skin));
  const legs = []; for (const x of [-.11, .11]) { const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(.07, .36, 4, 8), pants), shin = new THREE.Mesh(new THREE.CapsuleGeometry(.055, .36, 4, 8), pants); thigh.castShadow = shin.castShadow = true; bike.add(thigh, shin); legs.push({ x, thigh, shin }); }
  bike.add(shadowBlob(1, 2.2));
  bike.parts = { wheels, legs, front: [wheels[0]] };
  return bike;
}
function animateBike(b, phase) {
  const crank = new THREE.Vector3(0, .42, .05), hip = new THREE.Vector3(0, 1.0, .22);
  b.parts.legs.forEach((L, i) => {
    const a = phase + i * Math.PI, foot = new THREE.Vector3(L.x, crank.y + Math.sin(a) * .17, crank.z + Math.cos(a) * .17), h = hip.clone().setX(L.x);
    const d = h.distanceTo(foot), l = .44, mid = h.clone().lerp(foot, .5); const bend = Math.sqrt(Math.max(0, l * l - (d / 2) ** 2)); mid.z -= bend; mid.y += bend * .3;
    place(L.thigh, h, mid); place(L.shin, mid, foot);
  });
}
function place(m, a, b) { const v = new THREE.Vector3().subVectors(b, a); m.position.copy(a).addScaledVector(v, .5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize()); }

let player = null;
function makePlayer() {
  if (player) scene.remove(player);
  player = S.veh === 'car' ? makeCar(0xc4161c) : makeBike(); scene.add(player);
  $('vCar').classList.toggle('on', S.veh === 'car'); $('vBike').classList.toggle('on', S.veh === 'bike');
}

/* ================= AI TRAFFIC ================= */
const AI = []; const AI_COLORS = [0xf4f4f4, 0x1c1c1c, 0x8a8f96, 0x1f4e8c, 0xb0101c, 0xd9d4c6, 0x2e6b3a, 0xe0a100, 0x4b2e83, 0x666b70];
function buildGraph() {
  const nodes = new Map(); const edges = [];
  for (const w of W.roadsByWay) {
    if (!w.nodes.length || w.nodes.length !== w.P.length) continue;
    for (let i = 1; i < w.P.length; i++) {
      const e = { a: w.nodes[i - 1], b: w.nodes[i], pa: w.P[i - 1], pb: w.P[i], ha: w.hs[i - 1], hb: w.hs[i], way: w, len: Math.hypot(w.P[i][0] - w.P[i - 1][0], w.P[i][1] - w.P[i - 1][1]) };
      if (e.len < .1) continue; edges.push(e);
      const add = (id, p) => { let n = nodes.get(id); if (!n) nodes.set(id, n = { id, p, out: [] }); return n; };
      const na = add(e.a, e.pa), nb = add(e.b, e.pb);
      if (w.oneway !== -1) na.out.push({ e, dir: 1 });
      if (w.oneway !== 1) nb.out.push({ e, dir: -1 });
    }
  }
  const ng = new Map(); for (const n of nodes.values()) gridAdd(ng, n.p[0], n.p[1], n.p[0], n.p[1], n);
  for (const s of W.signals) if (s.kind === 'traffic_signals' || s.kind === 'stop') { let bn = null, bd = 14; for (const n of gridNear(ng, s.x, s.z)) { const d = Math.hypot(n.p[0] - s.x, n.p[1] - s.z); if (d < bd) { bd = d; bn = n; } } if (bn) bn.sig = s; }
  W.graph = { nodes, edges };
}
function spawnAI() {
  const g = W.graph; if (!g || !g.edges.length || S.noAI) return;
  const want = S.gfx === 'high' ? 34 : 14;
  for (let tries = 0; AI.length < want && tries < 60; tries++) {
    const e = g.edges[Math.floor(Math.random() * g.edges.length)];
    const mx = (e.pa[0] + e.pb[0]) / 2, mz = (e.pa[1] + e.pb[1]) / 2, d = Math.hypot(mx - S.pos.x, mz - S.pos.z);
    if (d < 60 || d > 380) continue;
    const dir = e.way.oneway === 1 ? 1 : e.way.oneway === -1 ? -1 : (Math.random() < .5 ? 1 : -1);
    const bus = Math.random() < .07 && e.way.wd > 9;
    const mesh = bus ? aiBus() : aiCar(AI_COLORS[Math.floor(Math.random() * AI_COLORS.length)]);
    scene.add(mesh);
    AI.push({ e, dir, s: Math.random() * e.len, v: 0, max: e.way.speed * (.75 + Math.random() * .35), mesh, len: bus ? 11 : 4.6, wait: 0, honk: 0 });
  }
}
let carTpl = null, busTpl = null; const paintCache = {};
function rewire(o) { const wheels = o.children.filter(c => c.name === 'wheel'); wheels.forEach(w => w.parts = { spin: w.getObjectByName('spin') }); o.parts = { wheels, front: wheels.slice(0, 2) }; return o; }
function aiCar(color) { if (!carTpl) carTpl = makeCar(0xffffff, true); const o = carTpl.clone(); o.getObjectByName('paint').material = paintCache[color] || (paintCache[color] = paint(color)); return rewire(o); }
function aiBus() { if (!busTpl) busTpl = makeBus(0xd62828); return rewire(busTpl.clone()); }
function aiNext(a) {
  const node = W.graph.nodes.get(a.dir === 1 ? a.e.b : a.e.a); if (!node) return false;
  let opts = node.out.filter(o => o.e !== a.e);
  if (!opts.length) opts = node.out; if (!opts.length) return false;
  // prefer going roughly straight
  const hdg = a.dir === 1 ? hdgOf(a.e.pb[0] - a.e.pa[0], a.e.pb[1] - a.e.pa[1]) : hdgOf(a.e.pa[0] - a.e.pb[0], a.e.pa[1] - a.e.pb[1]);
  opts.sort((x, y) => Math.abs(angDiff(oh(x), hdg)) - Math.abs(angDiff(oh(y), hdg)));
  const o = Math.random() < .6 ? opts[0] : opts[Math.floor(Math.random() * opts.length)];
  a.e = o.e; a.dir = o.dir; a.s = 0; return true;
}
const oh = o => o.dir === 1 ? hdgOf(o.e.pb[0] - o.e.pa[0], o.e.pb[1] - o.e.pa[1]) : hdgOf(o.e.pa[0] - o.e.pb[0], o.e.pa[1] - o.e.pb[1]);
const aiPos = a => { const f = a.dir === 1 ? a.s / a.e.len : 1 - a.s / a.e.len; const [p0, p1] = [a.e.pa, a.e.pb]; const x = p0[0] + (p1[0] - p0[0]) * f, z = p0[1] + (p1[1] - p0[1]) * f; return [x, z, a.e.ha + (a.e.hb - a.e.ha) * f + (a.e.way.isB ? 0 : terrainE(x, z))]; };
function updateAI(dt) {
  if (!W.graph) return;
  const now = Date.now();
  for (let i = AI.length - 1; i >= 0; i--) {
    const a = AI[i]; const [x, z] = aiPos(a);
    if (Math.hypot(x - S.pos.x, z - S.pos.z) > 450) { scene.remove(a.mesh); AI.splice(i, 1); continue; }
    const hdg = a.dir === 1 ? hdgOf(a.e.pb[0] - a.e.pa[0], a.e.pb[1] - a.e.pa[1]) : hdgOf(a.e.pa[0] - a.e.pb[0], a.e.pa[1] - a.e.pb[1]);
    const fx = Math.sin(hdg * D2R), fz = -Math.cos(hdg * D2R);
    let target = a.max; const remain = a.e.len - a.s;
    // traffic light / stop at the end of this edge
    const endNode = W.graph.nodes.get(a.dir === 1 ? a.e.b : a.e.a);
    if (endNode && endNode.sig && remain < 22) { const s = endNode.sig; if (s.kind === 'traffic_signals') { const l = lightFor(s, hdg, now); if (l !== 'green' && remain > 3) target = Math.min(target, Math.max(0, (remain - 4) * .8)); } else if (s.kind === 'stop' && a.wait < 1.5) { target = Math.min(target, Math.max(0, (remain - 3) * .8)); if (remain < 4) a.wait += dt; } }
    if (endNode && endNode.out.length > 2 && remain < 15) target = Math.min(target, 8);
    // keep distance from cars ahead and from the player
    const near = (ox, oz, gap) => { const dx = ox - x, dz = oz - z, ahead = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx); return ahead > 0 && ahead < gap && side < 3.2 ? ahead : null; };
    for (const b of AI) { if (b === a) continue; const [bx, bz] = aiPos(b); const d = near(bx, bz, 16 + a.len / 2); if (d != null) target = Math.min(target, Math.max(0, (d - a.len / 2 - 4) * .9)); }
    const pd = near(S.pos.x, S.pos.z, 18); if (pd != null) { target = Math.min(target, Math.max(0, (pd - 5) * .9)); if (pd < 8 && Math.abs(S.speed) < 1 && (a.honk -= dt) < 0) { a.honk = 6; beep(380, .25); } }
    a.v += Math.max(-9 * dt, Math.min(2.6 * dt, target - a.v));
    a.s += a.v * dt;
    if (a.s >= a.e.len) { a.wait = 0; if (!aiNext(a)) { scene.remove(a.mesh); AI.splice(i, 1); continue; } }
    const [nx, nz, ny] = aiPos(a); const lane = (a.e.way.oneway ? 0 : Math.min(a.e.way.wd / 4, 2.2)) * (S.leftHand ? -1 : 1);
    a.mesh.position.set(nx - fz * lane, ny + .02, nz + fx * lane);
    const want = -hdg * D2R; let cur = a.mesh.rotation.y; let df = ((want - cur + Math.PI * 3) % (Math.PI * 2)) - Math.PI; a.mesh.rotation.y = cur + df * Math.min(1, dt * 8);
    a.mesh.parts.wheels.forEach(w => w.parts.spin.rotation.x -= a.v * dt / .36);
    // bump with player
    const pdx = a.mesh.position.x - S.pos.x, pdz = a.mesh.position.z - S.pos.z;
    const along = Math.abs(pdx * fx + pdz * fz), side = Math.abs(pdx * fz - pdz * fx);
    if (along < a.len / 2 + (S.walk ? .5 : S.veh === 'car' ? 2.1 : .9) && side < (S.walk ? 1.1 : S.veh === 'car' ? 1.85 : 1.1) && Math.abs(a.mesh.position.y - S.y) < 2) { if (Math.abs(S.speed) > 3) { penal(3, 'Crash! Keep a safe distance from other vehicles.'); beep(90, .3); crash(Math.abs(S.speed), a); } S.speed *= -.3; S.pos.x -= pdx * .15; S.pos.z -= pdz * .15; a.v = 0; }
  }
  if (Math.random() < .2) spawnAI();
}

/* ================= SOUND ================= */
let AC, eng, engG, soundOn = store.get('sound', true);
function audio() { if (AC || !soundOn) return; try { AC = new (window.AudioContext || window.webkitAudioContext)(); eng = AC.createOscillator(); eng.type = 'sawtooth'; engG = AC.createGain(); engG.gain.value = 0; const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500; eng.connect(f); f.connect(engG); engG.connect(AC.destination); eng.start(); } catch (e) { } }
function beep(fr, len) { if (!AC || !soundOn) return; const o = AC.createOscillator(), g = AC.createGain(); o.frequency.value = fr; g.gain.value = .1; o.connect(g); g.connect(AC.destination); o.start(); g.gain.exponentialRampToValueAtTime(.001, AC.currentTime + len); o.stop(AC.currentTime + len + .02); }

/* ================= INPUT ================= */
const KM = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'hb' };
addEventListener('keydown', e => { audio(); if (KM[e.code]) { S.keys[KM[e.code]] = true; e.preventDefault(); } if (e.code === 'KeyR') resetToRoad(); if (e.code === 'KeyC') $('bCam').click(); if (e.code === 'KeyH') horn(); if (e.code === 'KeyF' || e.code === 'KeyE') toggleWalk(); if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') S.keys.run = true; if (e.code === 'KeyL') $('bLabels').click(); if (e.code === 'KeyN') $('bTime').click(); });
addEventListener('keyup', e => { if (KM[e.code]) S.keys[KM[e.code]] = false; if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') S.keys.run = false; });
document.querySelectorAll('#touch button').forEach(b => { const k = b.dataset.k; b.addEventListener('pointerdown', e => { audio(); S.keys[k] = true; b.setPointerCapture(e.pointerId); }); ['pointerup', 'pointercancel', 'pointerleave'].forEach(v => b.addEventListener(v, () => S.keys[k] = false)); });
function horn() { if (S.veh === 'car') { beep(330, .35); beep(415, .35); } else { beep(1800, .12); setTimeout(() => beep(1800, .25), 150); } }
function resetToRoad() {
  if (S.walk) getIn();
  repairLamps();
  if (S.route) { const c = S.route.pts; let bi = 0, bd = 1e9; c.forEach((p, i) => { const d = Math.hypot(p[0] - S.pos.x, p[1] - S.pos.z); if (d < bd) { bd = d; bi = i; } }); const n = c[Math.min(bi + 1, c.length - 1)]; S.pos.set(c[bi][0], 0, c[bi][1]); S.heading = hdgOf(n[0] - c[bi][0], n[1] - c[bi][1]); S.speed = 0; S.y = heightAt(S.pos.x, S.pos.z, 0); return; }
  snapToRoad();
}
function snapToRoad(prefDrive = true) {
  let best = null;
  for (let r = 0; r < 4 && !best; r++) for (const s of W.segs) { if (prefDrive && !s.way.drive) continue; const d = segDist(S.pos.x, S.pos.z, s.a[0], s.a[1], s.b[0], s.b[1]); if (d[0] < 60 * (r + 1) && (!best || d[0] < best.d)) best = { d: d[0], s, x: d[1], z: d[2], t: d[3] }; }
  if (!best) for (const s of W.segs) { const d = segDist(S.pos.x, S.pos.z, s.a[0], s.a[1], s.b[0], s.b[1]); if (!best || d[0] < best.d) best = { d: d[0], s, x: d[1], z: d[2], t: d[3] }; }
  if (!best) return false;
  const s = best.s; S.heading = hdgOf(s.b[0] - s.a[0], s.b[1] - s.a[1]);
  const lane = S.veh === 'car' && !s.way.oneway ? Math.min(s.w / 4, 2) * (S.leftHand ? -1 : 1) : 0, fx = Math.sin(S.heading * D2R), fz = -Math.cos(S.heading * D2R);
  S.pos.set(best.x - fz * lane, 0, best.z + fx * lane); S.speed = 0;
  S.y = s.way.hs[s.i - 1] + (s.way.hs[s.i] - s.way.hs[s.i - 1]) * best.t + (s.way.isB ? 0 : terrainE(S.pos.x, S.pos.z)); return true;
}

/* ================= PHYSICS ================= */
function physics(dt) {
  if (S.walk) return walkPhysics(dt);
  const v = VEH[S.veh], k = S.keys, max = v.max * (S.onRoad ? 1 : v.offroad);
  if (k.up) S.speed += v.acc * dt * (S.speed < 0 ? 3 : Math.max(.12, 1 - S.speed / max));
  else if (k.down) { S.speed > .4 ? S.speed -= v.brk * dt : S.speed = Math.max(-v.rev, S.speed - v.acc * .6 * dt); }
  else S.speed -= Math.sign(S.speed) * Math.min(Math.abs(S.speed), (.5 + Math.abs(S.speed) * .035) * dt);
  if (S.speed > max) S.speed -= Math.min(S.speed - max, v.brk * .8 * dt);
  if (k.hb) S.speed -= Math.sign(S.speed) * Math.min(Math.abs(S.speed), 10 * dt);
  const target = (k.left ? -1 : 0) + (k.right ? 1 : 0); S.steer += (target - S.steer) * Math.min(1, dt * 6);
  const turn = v.turn / (1 + Math.abs(S.speed) / 13) * (k.hb ? 1.7 : 1);
  S.heading = (S.heading + S.steer * turn * dt * Math.min(1, Math.abs(S.speed) / 3) * Math.sign(S.speed) + 360) % 360;
  const fx = Math.sin(S.heading * D2R), fz = -Math.cos(S.heading * D2R), d = S.speed * dt;
  const nx = S.pos.x + fx * d, nz = S.pos.z + fz * d, sg = Math.sign(S.speed) || 1;
  const nr0 = nearestSeg(S.pos.x, S.pos.z);
  if (Math.abs(S.speed) > .2 && S.y - terrainE(S.pos.x, S.pos.z) < 1 && !(nr0 && nr0.e < .5) && hitBuilding(nx + fx * sg * (S.veh === 'car' ? 2.3 : 1), nz + fz * sg * (S.veh === 'car' ? 2.3 : 1))) {
    if (Math.abs(S.speed) > 4) { penal(2, 'Bump! Watch the buildings.'); beep(90, .2); camShake = .5; crash(Math.abs(S.speed), null); }
    S.speed *= -.25; return;
  }
  S.pos.x = nx; S.pos.z = nz;
  if (player && !S.walk) S.speed -= 9.8 * Math.sin(player.rotation.x) * dt * .7; // hills slow you down or speed you up
  const gh = heightAt(S.pos.x, S.pos.z, S.y); S.y += (gh - S.y) * Math.min(1, dt * 10);
  const nr = nearestSeg(S.pos.x, S.pos.z), was = S.onRoad; S.onRoad = !tileReadyAt(S.pos.x, S.pos.z) || (nr ? (nr.e < 3.5 || S.y - terrainE(S.pos.x, S.pos.z) > 1) : false);
  if (!S.onRoad) { S.offT += dt; if (S.offT > 2.5 && !S.offWarned) { S.offWarned = true; tip('You left the road. Press R to get back on it.', 2200); } if (S.offT > 6) { S.offT = 2.6; S.sense = Math.max(0, S.sense - 1); } } else { S.offT = 0; S.offWarned = false; }
}

/* ================= CAMERA ================= */
let camShake = 0; const camPos = new THREE.Vector3(), look = new THREE.Vector3();
function updateCamera(dt) {
  const fx = Math.sin(S.heading * D2R), fz = -Math.cos(S.heading * D2R), sp = Math.abs(S.speed);
  const cfg = S.walk ? { chase: [3.6, 1.9], far: [8, 4.5], hood: [.2, 1.62] } : S.veh === 'car' ? { chase: [7.8 + sp * .07, 3.1], far: [16, 7], hood: [-.4, 1.25] } : { chase: [4.2, 2.0], far: [10, 5], hood: [-.1, 1.75] };
  const [back, up] = cfg[S.cam];
  const want = new THREE.Vector3(S.pos.x - fx * back, S.y + up, S.pos.z - fz * back);
  if (S.cam === 'hood') camPos.copy(want); else camPos.lerp(want, 1 - Math.exp(-dt * 7));
  if (camPos.y < S.y + .8) camPos.y = S.y + .8; const ce = terrainE(camPos.x, camPos.z) + 1.2; if (camPos.y < ce) camPos.y = ce;
  camera.position.copy(camPos);
  if (camShake > 0) { camera.position.x += (Math.random() - .5) * camShake; camera.position.y += (Math.random() - .5) * camShake; camShake = Math.max(0, camShake - dt * 2); }
  look.set(S.pos.x + fx * (S.cam === 'hood' ? 20 : 6), S.y + (S.cam === 'far' ? 0 : 1.2), S.pos.z + fz * (S.cam === 'hood' ? 20 : 6));
  camera.lookAt(look);
  camera.fov = 60 + Math.min(14, sp * .35); camera.updateProjectionMatrix();
  // sun & shadows follow the player
  sun.position.set(S.pos.x + sunDir.x * 200, S.y + Math.max(30, sunDir.y * 200), S.pos.z + sunDir.z * 200); sun.target.position.set(S.pos.x, S.y, S.pos.z); sun.target.updateMatrixWorld();
  sky.position.copy(camera.position);
  headL.position.set(S.pos.x + fx * 2, S.y + 1, S.pos.z + fz * 2); headT.position.set(S.pos.x + fx * 25, S.y, S.pos.z + fz * 25);
}

/* ================= HUD ================= */
let hudT = 0;
function hud(dt) {
  $('spd').textContent = Math.round(Math.abs(S.speed) * 3.6); $('gear').textContent = S.speed < -.3 ? 'R' : 'D'; $('sense').textContent = S.sense;
  if ((hudT += dt) < .35) return; hudT = 0;
  const nr = nearestSeg(S.pos.x, S.pos.z); let n = null;
  if (nr && nr.e < 12) { const w = nr.s.way; n = w.name ? (w.loc ? `${w.name} · ${w.loc}` : w.name) : 'Unnamed road'; if (w.hs.some(h => h > .5) && S.y > 1) n += ' (bridge)'; }
  $('street').classList.toggle('off', !S.onRoad); $('street').textContent = !S.onRoad ? 'Off road' : n || '…';
  updateLabels();
}
/* minimap: real satellite photo (with road overlay) or street map, turning with the car */
const MINI_SRC = {
  sat: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}'],
  map: ['https://a.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png'],
  lines: []
};
const MINI_MODES = ['sat', 'map', 'lines'], MINI_NAME = { sat: 'Satellite', map: 'Road map', lines: 'Simple' };
S.mini = MINI_MODES.includes(store.get('mini', 'sat')) ? store.get('mini', 'sat') : 'sat';
const miniCache = new Map();
function miniImg(url) { let im = miniCache.get(url); if (!im) { im = new Image(); im.decoding = 'async'; im.onerror = () => { im.bad = true; }; im.src = url; miniCache.set(url, im); if (miniCache.size > 400) miniCache.delete(miniCache.keys().next().value); } return im; }
function drawMiniTiles(x, sc, R) {
  const layers = MINI_SRC[S.mini]; if (!layers.length) return 0; let drawn = 0;
  const [lon, lat] = toLL(S.pos.x, S.pos.z), z = 17, n = 2 ** z;
  const fx = (lon + 180) / 360 * n, sl = Math.sin(lat * D2R), fy = (.5 - Math.log((1 + sl) / (1 - sl)) / (4 * Math.PI)) * n;
  const mpt = 40075016.686 * Math.cos(lat * D2R) / n, px = mpt * sc; // metres per tile → canvas px per tile
  const rt = Math.ceil(R / mpt) + 1;
  for (const L of layers) for (let ty = Math.floor(fy) - rt; ty <= Math.floor(fy) + rt; ty++) for (let tx = Math.floor(fx) - rt; tx <= Math.floor(fx) + rt; tx++) {
    const im = miniImg(L.replace('{z}', z).replace('{x}', ((tx % n) + n) % n).replace('{y}', ty));
    if (im.complete && !im.bad && im.naturalWidth) { x.drawImage(im, (tx - fx) * px, (ty - fy) * px, px + .6, px + .6); drawn++; }
  }
  return drawn;
}
function drawMini() {
  const c = $('mini'), x = c.getContext('2d'), Wd = c.width, R = 260, sc = Wd / 2 / R; x.clearRect(0, 0, Wd, Wd); x.save(); x.beginPath(); x.arc(Wd / 2, Wd / 2, Wd / 2, 0, 7); x.clip();
  x.fillStyle = S.mini === 'map' ? '#f2efe9' : '#14181d'; x.fillRect(0, 0, Wd, Wd);
  x.translate(Wd / 2, Wd / 2); x.rotate(-S.heading * D2R);
  const got = drawMiniTiles(x, sc, R * 1.45);
  if (S.mini === 'lines' || !got) {
    x.strokeStyle = '#9aa3af'; x.lineCap = 'round';
    for (let gx = -8; gx <= 8; gx++) for (let gz = -8; gz <= 8; gz++) { const l = W.grid.get((Math.floor(S.pos.x / GC) + gx) + ',' + (Math.floor(S.pos.z / GC) + gz)); if (!l) continue; for (const s of l) { x.lineWidth = Math.max(2, s.w * sc); x.beginPath(); x.moveTo((s.a[0] - S.pos.x) * sc, (s.a[1] - S.pos.z) * sc); x.lineTo((s.b[0] - S.pos.x) * sc, (s.b[1] - S.pos.z) * sc); x.stroke(); } }
  }
  if (S.route) { x.strokeStyle = '#ffd23f'; x.lineWidth = 7; x.lineCap = 'round'; x.lineJoin = 'round'; x.shadowColor = '#000'; x.shadowBlur = 4; x.beginPath(); S.route.pts.forEach((p, i) => { const a = (p[0] - S.pos.x) * sc, b = (p[1] - S.pos.z) * sc; i ? x.lineTo(a, b) : x.moveTo(a, b); }); x.stroke(); x.shadowBlur = 0; }
  for (const a of AI) { x.fillStyle = '#fff'; x.strokeStyle = '#000'; x.lineWidth = 1.5; x.beginPath(); x.arc((a.mesh.position.x - S.pos.x) * sc, (a.mesh.position.z - S.pos.z) * sc, 4, 0, 7); x.fill(); x.stroke(); }
  x.restore();
  const g = x.createRadialGradient(Wd / 2, Wd / 2, Wd * .38, Wd / 2, Wd / 2, Wd / 2); g.addColorStop(0, '#0000'); g.addColorStop(1, '#0007'); x.fillStyle = g; x.beginPath(); x.arc(Wd / 2, Wd / 2, Wd / 2, 0, 7); x.fill();
  x.fillStyle = '#ff3b30'; x.strokeStyle = '#fff'; x.lineWidth = 3; x.beginPath(); x.moveTo(Wd / 2, Wd / 2 - 16); x.lineTo(Wd / 2 + 11, Wd / 2 + 11); x.lineTo(Wd / 2, Wd / 2 + 5); x.lineTo(Wd / 2 - 11, Wd / 2 + 11); x.closePath(); x.stroke(); x.fill();
  const na = -S.heading * D2R, nx = Wd / 2 + Math.sin(na) * (Wd / 2 - 20), ny = Wd / 2 - Math.cos(na) * (Wd / 2 - 20);
  x.fillStyle = '#000a'; x.beginPath(); x.arc(nx, ny, 15, 0, 7); x.fill(); x.fillStyle = '#fff'; x.font = 'bold 20px Inter'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('N', nx, ny + 1);
}
function setMini(m) { S.mini = m; store.set('mini', m); $('miniMode').textContent = MINI_NAME[m]; }

/* ================= RACE ================= */
function stepText(s) {
  const m = s.maneuver, mod = m.modifier || '', road = s.name ? ` onto ${s.name}` : '';
  switch (m.type) { case 'depart': return 'Go' + (s.name ? ` along ${s.name}` : ''); case 'arrive': return 'Finish line'; case 'roundabout': case 'rotary': return `Roundabout: take exit ${m.exit || 1}`; case 'turn': case 'end of road': return (mod.includes('uturn') ? 'Make a U-turn' : `Turn ${mod}`) + road; case 'fork': return `Keep ${mod.replace('slight ', '')}` + road; case 'merge': return 'Merge' + road; default: return mod && !mod.includes('straight') ? `Bear ${mod.replace('slight ', '')}` + road : 'Continue' + road; }
}
const ARROW = m => { const d = (m && m.modifier) || ''; return d.includes('uturn') ? '⤺' : d.includes('left') ? '↖' : d.includes('right') ? '↗' : '↑'; };
let raceGroup = null;
async function startRace(destLL, startLL) {
  const [slon, slat] = startLL || toLL(S.pos.x, S.pos.z);
  if (!destLL) { for (let i = 0; i < 10; i++) { const b = Math.random() * 6.28, d = (S.veh === 'car' ? 650 : 450) + Math.random() * 300; const x = S.pos.x + Math.sin(b) * d, z = S.pos.z - Math.cos(b) * d; { destLL = toLL(x, z); break; } } }
  if (!destLL) { tip('Drive a little closer to the middle of the area, then try again.'); return; }
  tip('Planning a route on real roads…', 4000);
  const path = `${slon},${slat};${destLL[0]},${destLL[1]}?overview=full&geometries=geojson&steps=true`; let j;
  try { j = await (await fetch(ROUTERS[S.veh] + path)).json(); } catch (e) { try { j = await (await fetch(ROUTERS.car + path)).json(); } catch (e2) { tip('Could not plan a route. Try again.'); return; } }
  const r = j.routes && j.routes[0]; if (!r || r.distance < 150) { tip('No good route there. Try again.'); return; }
  endRace();
  const pts = r.geometry.coordinates.map(c => toW(c[0], c[1]));
  const steps = r.legs[0].steps.map(s => ({ p: toW(...s.maneuver.location), text: stepText(s), m: s.maneuver }));
  const cps = []; let acc = 0; for (let i = 1; i < pts.length; i++) { acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); if (acc >= 250) { cps.push(i); acc = 0; } }
  if (cps.length && Math.hypot(pts[cps[cps.length - 1]][0] - pts[pts.length - 1][0], pts[cps[cps.length - 1]][1] - pts[pts.length - 1][1]) < 100) cps.pop(); cps.push(pts.length - 1);
  const k = v => v.map(n => n.toFixed(4)).join(',');
  const startC = r.geometry.coordinates[0], endC = r.geometry.coordinates[r.geometry.coordinates.length - 1];
  S.route = { pts, steps, cps, cpIdx: 0, stepIdx: 1, len: r.distance, key: S.veh + '|' + k(startC) + '|' + k(endC), startLL: startC, destLL: endC, t: 0, going: false, rec: [], lastRec: 0, offT: 0, said: {} };
  S.route.ghost = store.get('ghost:' + S.route.key, null);
  // place player at start
  await waitTile(pts[0][0], pts[0][1], 20000);
  S.pos.set(pts[0][0], 0, pts[0][1]); const nx = pts.find(p => Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) > 6) || pts[pts.length - 1]; S.heading = hdgOf(nx[0] - pts[0][0], nx[1] - pts[0][1]); S.speed = 0; S.y = heightAt(S.pos.x, S.pos.z, 0);
  // visuals: arrows on the road + checkpoint gates
  raceGroup = new THREE.Group(); scene.add(raceGroup);
  const arrowShape = new THREE.Shape(); arrowShape.moveTo(0, 1.4); arrowShape.lineTo(1.1, -.2); arrowShape.lineTo(.45, -.2); arrowShape.lineTo(.45, -1.2); arrowShape.lineTo(-.45, -1.2); arrowShape.lineTo(-.45, -.2); arrowShape.lineTo(-1.1, -.2);
  const ag = new THREE.ShapeGeometry(arrowShape); ag.rotateX(-Math.PI / 2);
  const arrows = []; acc = 0; for (let i = 1; i < pts.length; i++) { const dx = pts[i][0] - pts[i - 1][0], dz = pts[i][1] - pts[i - 1][1], L = Math.hypot(dx, dz); for (let d = 12 - acc; d < L; d += 12) { const f = d / L; arrows.push([pts[i - 1][0] + dx * f, pts[i - 1][1] + dz * f, hdgOf(dx, dz)]); } acc = (acc + L) % 12; }
  const am = new THREE.InstancedMesh(ag, new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: .85, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }), arrows.length);
  const mm = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  arrows.forEach((a, i) => { q.setFromAxisAngle(up, -a[2] * D2R); mm.compose(new THREE.Vector3(a[0], heightAt(a[0], a[1], 0) + .12, a[1]), q, new THREE.Vector3(1, 1, 1)); am.setMatrixAt(i, mm); }); raceGroup.add(am);
  S.route.gates = cps.map((pi, n) => { const fin = n === cps.length - 1, p = pts[pi], pp = pts[Math.max(0, pi - 1)], h = hdgOf(p[0] - pp[0], p[1] - pp[1]); const g = gate(fin, n + 1); g.position.set(p[0], heightAt(p[0], p[1], 0), p[1]); g.rotation.y = -h * D2R; raceGroup.add(g); return g; });
  if (S.route.ghost) { S.route.ghostMesh = S.veh === 'car' ? makeCar(0x9b7bff, true) : makeBike(); S.route.ghostMesh.traverse(o => { if (o.material) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = .45; } }); raceGroup.add(S.route.ghostMesh); }
  $('bFree').classList.remove('hidden'); $('raceinfo').classList.remove('hidden'); S.sense = 100;
  const best = store.get('best:' + S.route.key, null); tip(`Race: ${fmtD(r.distance)}, ${cps.length} checkpoints` + (best ? ` · your best ${fmtT(best)}` : ''), 3500);
  let n = 3; const c = $('count'); c.classList.remove('hidden'); S.countdown = true;
  const t = () => { if (n > 0) { c.textContent = n--; beep(520, .12); setTimeout(t, 800); } else { c.textContent = 'GO'; beep(880, .3); say('Go! ' + steps[0].text); S.countdown = false; S.route.going = true; setTimeout(() => c.classList.add('hidden'), 700); } }; t();
}
function gate(fin, n) {
  const g = new THREE.Group(), pm = new THREE.MeshStandardMaterial({ color: 0x222222, metalness: .6, roughness: .4 });
  for (const x of [-7, 7]) { const p = new THREE.Mesh(new THREE.BoxGeometry(.5, 6, .5), pm); p.position.set(x, 3, 0); p.castShadow = true; g.add(p); }
  const tex = cnv(512, 64, (c, w, h) => { if (fin) { for (let x = 0; x < w; x += 32) for (let y = 0; y < h; y += 32) { c.fillStyle = ((x + y) / 32) % 2 ? '#111' : '#fff'; c.fillRect(x, y, 32, 32); } } else { c.fillStyle = '#ffd23f'; c.fillRect(0, 0, w, h); c.fillStyle = '#111'; c.font = '800 44px "Barlow Condensed", Inter'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('CHECKPOINT ' + n, w / 2, h / 2 + 2); } });
  const ban = new THREE.Mesh(new THREE.BoxGeometry(14.5, 1.6, .3), new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: .35 })); ban.position.y = 6; g.add(ban);
  return g;
}
function endRace() { if (raceGroup) { scene.remove(raceGroup); disposeGroup(raceGroup); raceGroup = null; } S.route = null; $('guide').classList.add('hidden'); $('raceinfo').classList.add('hidden'); $('bFree').classList.add('hidden'); $('finish').classList.add('hidden'); }
function raceTick(dt) {
  const r = S.route; if (!r) return;
  if (r.going) { r.t += dt; $('timer').textContent = fmtT(r.t); if (r.t - r.lastRec >= .2) { r.rec.push([+r.t.toFixed(2), +S.pos.x.toFixed(2), +S.pos.z.toFixed(2), Math.round(S.heading), +S.y.toFixed(2)]); r.lastRec = r.t; } }
  const cp = r.pts[r.cps[r.cpIdx]];
  if (cp && r.going && Math.hypot(cp[0] - S.pos.x, cp[1] - S.pos.z) < 14) { r.gates[r.cpIdx].visible = false; r.cpIdx++; if (r.cpIdx >= r.cps.length) return finishRace(); beep(880, .08); tip(`Checkpoint ${r.cpIdx}/${r.cps.length}`, 1200); }
  $('cpinfo').textContent = `Checkpoint ${Math.min(r.cpIdx + 1, r.cps.length)}/${r.cps.length}`;
  while (r.stepIdx < r.steps.length - 1 && Math.hypot(r.steps[r.stepIdx].p[0] - S.pos.x, r.steps[r.stepIdx].p[1] - S.pos.z) < 20) r.stepIdx++;
  const st = r.steps[r.stepIdx], d = Math.hypot(st.p[0] - S.pos.x, st.p[1] - S.pos.z);
  $('guide').classList.remove('hidden'); $('guide').querySelector('.d').textContent = `${ARROW(st.m)}  ${fmtD(d)}`; $('guide').querySelector('.t').textContent = st.text;
  if (d < 160 && d > 60 && !r.said[r.stepIdx + 'a']) { r.said[r.stepIdx + 'a'] = 1; say(`In ${Math.round(d / 10) * 10} metres, ${st.text}`); }
  if (d < 40 && !r.said[r.stepIdx + 'b']) { r.said[r.stepIdx + 'b'] = 1; say(st.text); }
  let md = 1e9; for (let i = 1; i < r.pts.length; i++) md = Math.min(md, segDist(S.pos.x, S.pos.z, r.pts[i - 1][0], r.pts[i - 1][1], r.pts[i][0], r.pts[i][1])[0]);
  if (md > 50) { r.offT += dt; if (r.offT > 2) { r.offT = -4; tip('Off the race route. Follow the yellow arrows, or press R.'); } } else r.offT = Math.min(r.offT, 0);
  if (r.ghost && r.ghostMesh && r.going) { const g = r.ghost; let i = 0; while (i < g.length - 1 && g[i + 1][0] < r.t) i++; const a = g[i], b = g[Math.min(i + 1, g.length - 1)], f = b[0] > a[0] ? Math.min(1, (r.t - a[0]) / (b[0] - a[0])) : 0; r.ghostMesh.position.set(a[1] + (b[1] - a[1]) * f, (a[4] || 0) + .02, a[2] + (b[2] - a[2]) * f); r.ghostMesh.rotation.y = -a[3] * D2R; }
}
function finishRace() {
  const r = S.route; r.going = false; beep(660, .15); setTimeout(() => beep(990, .3), 160);
  const best = store.get('best:' + r.key, null), nb = !best || r.t < best; if (nb) { store.set('best:' + r.key, r.t); store.set('ghost:' + r.key, r.rec); }
  $('fTime').textContent = fmtT(r.t); $('fBest').textContent = nb ? (best ? `New best! ${(best - r.t).toFixed(1)} s faster` : 'First run saved. Race again to beat your ghost.') : `Your best: ${fmtT(best)}`;
  $('fSense').textContent = `Road sense: ${S.sense}/100`; $('finish').classList.remove('hidden'); $('sharebox').classList.add('hidden'); say(nb ? 'New best time!' : 'Finished!'); r.lastResult = r.t;
}

/* ================= TILE STREAMING ================= */
const TILES = new Map(), wayOwner = new Map(); let tileBusy = false;
const tileOf = (x, z) => [Math.floor((x + TILE / 2) / TILE), Math.floor((z + TILE / 2) / TILE)];
function tileReadyAt(x, z) { const [i, j] = tileOf(x, z), T = TILES.get(i + ',' + j); return !!(T && T.state === 'ready'); }
function rebuildAggregates(regrid) {
  W.segs = []; W.signals = []; W.pois = []; W.roadsByWay = [];
  if (regrid) { W.grid = new Map(); W.bgrid = new Map(); }
  for (const T of TILES.values()) {
    if (T.state !== 'ready') continue;
    for (const sg of T.segs) { W.segs.push(sg); if (regrid) gridAdd(W.grid, sg.a[0], sg.a[1], sg.b[0], sg.b[1], sg); }
    if (regrid) for (const b of T.blds) gridAdd(W.bgrid, b.bb[0], b.bb[1], b.bb[2], b.bb[3], b);
    W.signals.push(...T.signals); W.pois.push(...T.pois); W.roadsByWay.push(...T.ways);
  }
  buildGraph();
}
async function loadTile(i, j, first) {
  const key = i + ',' + j; if (TILES.has(key)) return TILES.get(key);
  const T = { key, i, j, state: 'loading', group: new THREE.Group(), segs: [], blds: [], signals: [], pois: [], ways: [], owned: [], tries: 0 };
  TILES.set(key, T);
  const x0 = i * TILE - TILE / 2, z0 = j * TILE - TILE / 2, [we, no] = toLL(x0, z0), [ea, so] = toLL(x0 + TILE, z0 + TILE);
  try {
    const data = await fetchOverpass(tileQuery(so.toFixed(6), we.toFixed(6), no.toFixed(6), ea.toFixed(6)), first ? n => loadMsg(`Downloading real streets and buildings… ${(n / 1048576).toFixed(1)} MB`, Math.min(.5, .05 + n / 8e6)) : null);
    if (!TILES.has(key)) return T; // unloaded meanwhile
    let sat = null;
    if (S.photo) { if (first) loadMsg('Downloading the real satellite photo…', .5); sat = await satPlane(0, 0, 0, 17, 0, first ? f => loadMsg('Downloading the real satellite photo… ' + Math.round(f * 100) + '%', .5 + f * .05) : null, [we, so, ea, no]); }
    if (!TILES.has(key)) return T;
    if (first) loadMsg('Reading the real hills and valleys…', .55);
    await ensureTerrain(i * TILE, j * TILE);
    if (first) loadMsg('Building the world…', .56);
    await buildTile(T, data, sat);
    terrGroup(T.group); world.add(T.group); T.state = 'ready';
    rebuildAggregates(false);
  } catch (e) { console.warn('tile', key, e); T.state = 'failed'; T.failedAt = performance.now(); T.err = e; }
  return T;
}
function unloadTile(T) {
  world.remove(T.group); disposeGroup(T.group); TILES.delete(T.key);
  for (const id of T.owned) if (wayOwner.get(id) === T.key) wayOwner.delete(id);
}
let streamT = 0;
async function streamTiles(dt) {
  if ((streamT += dt) < .5 || tileBusy) return; streamT = 0;
  const [pi, pj] = tileOf(S.pos.x, S.pos.z);
  // drop far tiles
  let dropped = false; for (const T of [...TILES.values()]) if (T.state !== 'loading' && Math.max(Math.abs(T.i - pi), Math.abs(T.j - pj)) > 2) { unloadTile(T); dropped = true; }
  if (dropped) rebuildAggregates(true);
  // tiles we want: 3x3 around the player, plus one further ahead when moving fast
  const want = []; for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) want.push([pi + di, pj + dj]);
  if (Math.abs(S.speed) > 12) { const fx = Math.sin(S.heading * D2R), fz = -Math.cos(S.heading * D2R); const [ai, aj] = tileOf(S.pos.x + fx * TILE * 1.6, S.pos.z + fz * TILE * 1.6); want.push([ai, aj]); }
  const now = performance.now();
  const todo = want.filter(([i, j]) => { const T = TILES.get(i + ',' + j); if (!T) return true; if (T.state === 'failed' && now - T.failedAt > 15000) { TILES.delete(T.key); return true; } return false; })
    .map(([i, j]) => [i, j, Math.hypot(i * TILE - S.pos.x, j * TILE - S.pos.z)]).sort((a, b) => a[2] - b[2]);
  const busy = [...TILES.values()].some(T => T.state === 'loading') || todo.length;
  $('netpill').classList.toggle('hidden', !busy); $('netpill').textContent = [...TILES.values()].some(T => T.state === 'failed') ? 'Map server busy, retrying…' : 'Loading nearby streets…';
  if (!todo.length) return;
  tileBusy = true; try { await loadTile(todo[0][0], todo[0][1], false); } finally { tileBusy = false; }
}
async function loadArea(lat, lon) {
  S.loading = true; S.running = false; $('loader').style.display = ''; $('lerr').textContent = ''; $('lback').classList.add('hidden');
  for (const T of [...TILES.values()]) unloadTile(T); rebuildAggregates(true);
  O = [lon, lat]; resetTerrain();
  S.leftHand = LEFT.some(b => lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3]);
  loadMsg('Downloading real streets and buildings…', .05);
  const T = await loadTile(0, 0, true);
  if (T.state !== 'ready') { TILES.delete('0,0'); $('lerr').textContent = 'Could not download the map data (' + ((T.err && T.err.message) || 'server busy') + '). The free map server may be busy. Please try again in a minute.'; $('lback').classList.remove('hidden'); $('lback').textContent = 'Try again'; $('lback').onclick = () => loadArea(lat, lon); S.loading = false; return; }
  S.pos.set(0, 0, 0); snapToRoad();
  if (!W.segs.length) { $('lerr').textContent = 'No roads found here. Try a town, village or city.'; $('lback').classList.remove('hidden'); $('lback').textContent = 'Back to the globe'; $('lback').onclick = () => location.href = 'index.html'; S.loading = false; return; }
  camPos.set(S.pos.x, S.y + 30, S.pos.z + 30);
  applyTime(); applyGfx(); spawnAI(); updateSatDetail(true);
  loadMsg('Ready!', 1); await sleep(150);
  $('loader').style.display = 'none'; $('hud').classList.remove('hidden');
  S.loading = false; S.running = true;
  if (S.leftHand) tip('Here traffic drives on the LEFT side of the road.', 4000);
  store.set('last', { lat, lon });
}
async function waitTile(x, z, ms) { const t0 = performance.now(); while (!tileReadyAt(x, z) && performance.now() - t0 < ms) await sleep(200); }

/* ================= ON FOOT: get out of the car or cycle and walk ================= */
S.walk = false; S.char = store.get('char', 'male'); let parked = null;
function makeHuman(gender) {
  const g = new THREE.Group(), f = gender === 'female', P = {};
  const skin = new THREE.MeshStandardMaterial({ color: [0xc68a5b, 0xe0ac7e, 0x8d5a3b][Math.floor(Math.random() * 3)], roughness: .7 });
  const top = new THREE.MeshStandardMaterial({ color: f ? 0xd6336c : 0x2f6fde, roughness: .8 }), pants = new THREE.MeshStandardMaterial({ color: f ? 0x3b2a5a : 0x2b2f3a, roughness: .85 }), shoe = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: .6 }), hairM = new THREE.MeshStandardMaterial({ color: 0x1b1310, roughness: .9 });
  const limb = (r1, r2, L, m) => { const geo = new THREE.CylinderGeometry(r1, r2, L, 10); geo.translate(0, -L / 2, 0); const mm = new THREE.Mesh(geo, m); mm.castShadow = true; return mm; };
  for (const sd of [-1, 1]) { const hip = new THREE.Group(); hip.position.set(sd * .11, .92, 0); const leg = limb(.085, .065, .88, pants); hip.add(leg); const sh = new THREE.Mesh(new THREE.BoxGeometry(.11, .07, .25), shoe); sh.position.set(0, -.88, -.05); hip.add(sh); g.add(hip); P[sd < 0 ? 'legL' : 'legR'] = hip; }
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(f ? .17 : .2, f ? .2 : .16, .62, 14), top); torso.position.y = 1.24; torso.castShadow = true; g.add(torso);
  if (f) { const skirt = new THREE.Mesh(new THREE.CylinderGeometry(.19, .3, .36, 14), pants); skirt.position.y = .86; g.add(skirt); }
  for (const sd of [-1, 1]) { const sh = new THREE.Group(); sh.position.set(sd * (f ? .22 : .26), 1.5, 0); sh.add(limb(.055, .045, .62, top)); const hand = new THREE.Mesh(new THREE.SphereGeometry(.055, 8, 6), skin); hand.position.y = -.65; sh.add(hand); g.add(sh); P[sd < 0 ? 'armL' : 'armR'] = sh; }
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(.06, .07, .1, 8), skin); neck.position.y = 1.6; g.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(.13, 16, 12), skin); head.scale.set(1, 1.15, 1.05); head.position.y = 1.75; head.castShadow = true; g.add(head);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(.14, 16, 10, 0, Math.PI * 2, 0, Math.PI * .55), hairM); hair.position.set(0, 1.77, .01); hair.scale.set(1, 1.1, 1.08); g.add(hair);
  if (f) { const back = new THREE.Mesh(new THREE.BoxGeometry(.26, .4, .08), hairM); back.position.set(0, 1.6, .12); g.add(back); }
  g.add(shadowBlob(.7, .7)); g.parts = P; return g;
}
function walkAnim(h, dt) {
  const P = h.parts, sp = Math.abs(S.speed); S.stride = (S.stride || 0) + dt * sp * 3.4; const a = Math.sin(S.stride) * Math.min(.7, sp * .28);
  P.legL.rotation.x = a; P.legR.rotation.x = -a; P.armL.rotation.x = -a * .8; P.armR.rotation.x = a * .8;
}
function walkPhysics(dt) {
  const k = S.keys, want = k.up ? (k.run || k.hb ? 5.2 : 1.9) : k.down ? -1.2 : 0;
  S.speed += Math.max(-8 * dt, Math.min(8 * dt, want - S.speed));
  S.heading = (S.heading + ((k.right ? 1 : 0) - (k.left ? 1 : 0)) * 150 * dt + 360) % 360;
  const fx = Math.sin(S.heading * D2R), fz = -Math.cos(S.heading * D2R), nx = S.pos.x + fx * S.speed * dt, nz = S.pos.z + fz * S.speed * dt;
  if (!hitBuilding(nx + fx * .3 * Math.sign(S.speed || 1), nz + fz * .3 * Math.sign(S.speed || 1))) { S.pos.x = nx; S.pos.z = nz; } else S.speed = 0;
  const gh = heightAt(S.pos.x, S.pos.z, S.y); S.y += (gh - S.y) * Math.min(1, dt * 10); S.onRoad = true; S.offT = 0;
  if (parked) { const d = Math.hypot(parked.position.x - S.pos.x, parked.position.z - S.pos.z); $('bWalk').textContent = d < 5 ? (S.veh === 'car' ? 'Get in car (F)' : 'Get on cycle (F)') : 'Back to ' + (S.veh === 'car' ? 'car' : 'cycle') + ' ' + Math.round(d) + ' m'; }
}
function toggleWalk() {
  if (S.route) { tip('Finish or end the race first.'); return; }
  if (!S.walk) {
    if (Math.abs(S.speed) > 2) { tip('Stop first, then get out.'); return; }
    parked = player; parked.position.set(S.pos.x, S.y + .02, S.pos.z); parked.rotation.set(0, -S.heading * D2R, 0);
    const rx = Math.cos(S.heading * D2R), rz = Math.sin(S.heading * D2R), side = (S.veh === 'car' ? 1.9 : 1) * (S.leftHand ? 1 : -1);
    player = makeHuman(S.char); scene.add(player); S.pos.x += rx * side; S.pos.z += rz * side; S.speed = 0; S.walk = true;
    $('bWalk').classList.add('on'); tip('You are walking. W to walk, Shift to run. Come back and press F to get in.', 3600);
  } else {
    const d = Math.hypot(parked.position.x - S.pos.x, parked.position.z - S.pos.z);
    if (d > 5) { tip(`Your ${S.veh === 'car' ? 'car' : 'cycle'} is ${Math.round(d)} m away. Walk back to it, or press R to jump back in.`); return; }
    getIn();
  }
}
function getIn() { if (!parked) return; scene.remove(player); player = parked; S.pos.x = parked.position.x; S.pos.z = parked.position.z; S.heading = -parked.rotation.y / D2R; parked = null; S.walk = false; S.speed = 0; $('bWalk').classList.remove('on'); $('bWalk').textContent = 'Get out (F)'; }

/* ================= CRASH REPLAY (slow motion) ================= */
const REC = []; let CR = null, crashCool = 0; const FX = [];
S.replay = store.get('replay', true);
function recordFrame(dt) { REC.push({ x: S.pos.x, z: S.pos.z, y: S.y, h: S.heading, st: S.steer, v: S.speed, dt }); let T = 0; for (let i = REC.length - 1; i >= 0; i--) { T += REC[i].dt; if (T > .9) { REC.splice(0, i); break; } } }
function crash(speed, other) {
  if (S.walk) return;
  if (CR || crashCool > 0 || speed < 8 || !S.replay || S.countdown) return;
  crashCool = 4;
  CR = { t: 0, buf: REC.slice(), i: 0, acc: 0, hit: false, end: S.pos.clone(), endH: S.heading, endY: S.y, endV: S.speed, speed, other, orbit: Math.random() < .5 ? 1 : -1 };
  if (CR.buf.length < 3) CR.buf = [{ x: S.pos.x, z: S.pos.z, y: S.y, h: S.heading, st: S.steer, v: S.speed, dt: .1 }];
  $('replay').classList.remove('hidden'); document.body.classList.add('cine');
}
function shatter() {
  const c = CR, fx = Math.sin(c.endH * D2R), fz = -Math.cos(c.endH * D2R), rx = -fz, rz = fx, base = new THREE.Vector3(S.pos.x + fx * (S.veh === 'car' ? 2.4 : 1), S.y + .75, S.pos.z + fz * (S.veh === 'car' ? 2.4 : 1));
  const glass = new THREE.MeshStandardMaterial({ color: 0xe8f4ff, emissive: 0xfff1c9, emissiveIntensity: 1.2, transparent: true, opacity: .9, roughness: .05, metalness: .3, side: THREE.DoubleSide });
  const spark = new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const debris = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: .7 });
  const tri = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(.09, .02, 0), new THREE.Vector3(.03, .08, .01)]); tri.computeVertexNormals();
  const sg = new THREE.BoxGeometry(.03, .03, .25), dg = new THREE.BoxGeometry(.14, .06, .1);
  const P = player.parts, sides = S.veh === 'car' ? [-.62, .62] : [0];
  const k = Math.min(1.6, c.speed / 14);
  for (const off of sides) for (let i = 0; i < 26; i++) { const m = new THREE.Mesh(tri, glass); m.position.copy(base).add(new THREE.Vector3(rx * off, 0, rz * off)); FX.push({ m, v: new THREE.Vector3(fx * (2 + Math.random() * 5) * k + (Math.random() - .5) * 5, 1 + Math.random() * 4, fz * (2 + Math.random() * 5) * k + (Math.random() - .5) * 5), r: new THREE.Vector3(Math.random() * 20, Math.random() * 20, Math.random() * 20), life: 4 + Math.random() * 3, g: 1 }); scene.add(m); }
  for (let i = 0; i < 70; i++) { const m = new THREE.Mesh(sg, spark); m.position.copy(base); const v = new THREE.Vector3(fx * 4 * k + (Math.random() - .5) * 10, Math.random() * 6, fz * 4 * k + (Math.random() - .5) * 10); m.lookAt(m.position.clone().add(v)); FX.push({ m, v, life: .6 + Math.random() * 1.2, g: .6, spark: true }); scene.add(m); }
  for (let i = 0; i < 12; i++) { const m = new THREE.Mesh(dg, debris); m.position.copy(base); FX.push({ m, v: new THREE.Vector3(fx * 3 * k + (Math.random() - .5) * 6, 1 + Math.random() * 3, fz * 3 * k + (Math.random() - .5) * 6), r: new THREE.Vector3(Math.random() * 12, Math.random() * 12, 0), life: 8, g: 1 }); scene.add(m); }
  if (P.hls) { P.hls.forEach(h => { h.material = brokenLamp; }); P.broken = true; P.body.rotation.x = .015; P.body.scale.z = .985; }
  const fl = new THREE.PointLight(0xffc070, 60, 14); fl.position.copy(base); scene.add(fl); FX.push({ m: fl, light: true, life: .5, v: new THREE.Vector3() });
  camShake = .9;
  if (AC && soundOn) { beep(70, .9); beep(110, .5); for (let i = 0; i < 9; i++) setTimeout(() => beep(2200 + Math.random() * 2600, .12), i * 70 + Math.random() * 60); }
}
const brokenLamp = new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: .4, metalness: .6 });
function repairLamps() { const P = player && player.parts; if (P && P.broken) { P.hls.forEach(h => h.material = h.userData.mat); P.broken = false; P.body.rotation.x = 0; P.body.scale.z = 1; } }
$('replay').onclick = endCrash; addEventListener('keydown', e => { if (CR && CR.hit && (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape')) endCrash(); });
function updateFX(dt) {
  for (let i = FX.length - 1; i >= 0; i--) { const f = FX[i]; f.life -= dt;
    if (f.light) { f.m.intensity = Math.max(0, f.life) * 120; }
    else { f.v.y -= 9.8 * f.g * dt; f.m.position.addScaledVector(f.v, dt); const gy = heightAt(f.m.position.x, f.m.position.z, f.m.position.y) + .02; if (f.m.position.y < gy) { f.m.position.y = gy; f.v.multiplyScalar(f.spark ? 0 : .35); f.v.y = Math.abs(f.v.y) * .3; if (f.r) f.r.multiplyScalar(.3); } if (f.r) { f.m.rotation.x += f.r.x * dt; f.m.rotation.y += f.r.y * dt; f.m.rotation.z += f.r.z * dt; } if (f.spark) f.m.material.opacity = Math.min(1, f.life * 2); }
    if (f.life <= 0) { scene.remove(f.m); FX.splice(i, 1); } }
}
// returns the time scale for this frame and drives the replay camera
function crashTick(dt) {
  const c = CR; c.t += dt;
  const RATE = .3, buf = c.buf;
  if (!c.hit) {
    c.acc += dt * RATE; while (c.i < buf.length - 1 && c.acc >= buf[c.i].dt) { c.acc -= buf[c.i].dt; c.i++; }
    const a = buf[c.i], b = buf[Math.min(c.i + 1, buf.length - 1)], u = Math.min(1, c.acc / (a.dt || 1));
    S.pos.x = a.x + (b.x - a.x) * u; S.pos.z = a.z + (b.z - a.z) * u; S.y = a.y + (b.y - a.y) * u; S.heading = a.h + angDiff(b.h, a.h) * u; S.steer = a.st; S.speed = a.v;
    if (c.i >= buf.length - 1) { c.hit = true; c.ht = c.t; S.pos.copy(c.end); S.heading = c.endH; S.y = c.endY; shatter(); }
  } else S.speed = 0;
  // orbiting cinematic camera
  const ang = (c.endH + (38 + c.t * 9) * c.orbit) * D2R, dist = 6.5 - Math.min(1.5, c.t * .3);
  camera.position.set(S.pos.x + Math.sin(ang) * dist, S.y + 1.1 + Math.sin(c.t * .6) * .4, S.pos.z - Math.cos(ang) * dist);
  if (camShake > 0) { camera.position.x += (Math.random() - .5) * camShake * .4; camera.position.y += (Math.random() - .5) * camShake * .4; camShake = Math.max(0, camShake - dt * 1.2); }
  camera.lookAt(S.pos.x, S.y + .7, S.pos.z); camera.fov = 48; camera.updateProjectionMatrix(); sky.position.copy(camera.position);
  if (c.hit && c.t - c.ht > 2.1) endCrash();
  return c.hit ? .16 : RATE;
}
function endCrash() {
  if (!CR) return; const c = CR; CR = null; S.pos.copy(c.end); S.heading = c.endH; S.y = c.endY; S.speed = 0; camPos.set(S.pos.x - Math.sin(S.heading * D2R) * 8, S.y + 3, S.pos.z + Math.cos(S.heading * D2R) * 8);
  $('replay').classList.add('hidden'); document.body.classList.remove('cine'); REC.length = 0;
  if (player.parts.broken) tip('Headlamps broken! Press R to fix and get back on the road.', 3200);
}

/* ================= MAIN LOOP ================= */
const FRAME_HOOKS = [];
let last = performance.now(), pedal = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  if (!S.running) { return; }
  crashCool = Math.max(0, crashCool - dt);
  const ts = CR ? crashTick(dt) : 1, gdt = dt * ts;
  if (!CR) { if (!S.countdown && $('finish').classList.contains('hidden')) { physics(dt); recordFrame(dt); } raceTick(S.countdown ? 0 : dt); updateAI(dt); updateSignals(dt); if (CR && CR.t === 0) CR.end = S.pos.clone(); }
  updateFX(gdt);
  // player model
  player.position.set(S.pos.x, S.y + .02, S.pos.z); player.rotation.order = 'YXZ'; player.rotation.y = -S.heading * D2R;
  if (!S.walk) { const L = S.veh === 'car' ? 1.4 : .6, hx = Math.sin(S.heading * D2R) * L, hz = -Math.cos(S.heading * D2R) * L, pf = heightAt(S.pos.x + hx, S.pos.z + hz, S.y), pb = heightAt(S.pos.x - hx, S.pos.z - hz, S.y); player.rotation.x += (Math.atan2(pf - pb, 2 * L) - player.rotation.x) * Math.min(1, dt * 8); } else player.rotation.x = 0;
  const ud = player.parts; if (S.walk) { walkAnim(player, gdt); } else { ud.wheels.forEach(w => w.parts.spin.rotation.x -= S.speed * gdt / (S.veh === 'car' ? .36 : .37));
  ud.front.forEach(w => w.rotation.y = -S.steer * .45);
  if (S.veh === 'car') { player.rotation.z = S.steer * Math.min(1, Math.abs(S.speed) / 20) * .04; ud.tl.emissiveIntensity = S.keys.down ? 4 : (S.time === 'day' ? .6 : 2); }
  else { pedal += (S.keys.up ? Math.max(4, S.speed * 2.2) : Math.abs(S.speed) * 1.2) * dt; animateBike(player, pedal); player.rotation.z = -S.steer * Math.min(1, Math.abs(S.speed) / 6) * .22; } }
  ground.position.x = Math.round(S.pos.x / 800) * 800; ground.position.z = Math.round(S.pos.z / 800) * 800; streamTiles(dt);
  if (!CR) updateCamera(dt); hud(dt); drawMini(); if ((S.satT = (S.satT || 0) + dt) > 2) { S.satT = 0; updateSatDetail(); }
  if (engG) { engG.gain.setTargetAtTime(soundOn && S.veh === 'car' && !S.walk ? .045 : 0, AC.currentTime, .1); eng.frequency.setTargetAtTime(48 + Math.abs(S.speed) * 5 + (S.keys.up ? 18 : 0), AC.currentTime, .08); }
  for (const f of FRAME_HOOKS) { try { f(dt); } catch (e) { } }
  if (S.gfx === 'high') composer.render(); else renderer.render(scene, camera);
}

/* ================= BUTTONS ================= */
$('bWorld').onclick = () => { location.href = 'index.html'; };
$('bFly').onclick = () => { const [lon, lat] = toLL(S.pos.x, S.pos.z); location.href = `fly.html#p=${lat.toFixed(6)},${lon.toFixed(6)},jet`; };
$('vCar').onclick = () => { if (S.walk) getIn(); S.veh = 'car'; store.set('veh', 'car'); makePlayer(); if (S.route) tip('Vehicle changes apply to the next race.'); };
$('vBike').onclick = () => { if (S.walk) getIn(); S.veh = 'bike'; store.set('veh', 'bike'); makePlayer(); if (S.route) tip('Vehicle changes apply to the next race.'); };
const nextMini = () => setMini(MINI_MODES[(MINI_MODES.indexOf(S.mini) + 1) % MINI_MODES.length]); $('mini').onclick = nextMini; $('miniMode').onclick = nextMini; setMini(S.mini);
$('bRace').onclick = () => { if (S.walk) getIn(); startRace(); };
$('bWalk').onclick = toggleWalk; $('bChar').onclick = () => { S.char = S.char === 'male' ? 'female' : 'male'; store.set('char', S.char); $('bChar').textContent = S.char === 'male' ? 'Me: Man' : 'Me: Woman'; if (S.walk) { const p = player.position.clone(); scene.remove(player); player = makeHuman(S.char); scene.add(player); } }; $('bChar').textContent = S.char === 'male' ? 'Me: Man' : 'Me: Woman'; $('bFree').onclick = endRace;
$('bCam').onclick = () => { S.cam = S.cam === 'chase' ? 'far' : S.cam === 'far' ? 'hood' : 'chase'; tip({ chase: 'Chase camera', far: 'High camera: see more of the area', hood: 'Driver view' }[S.cam], 1300); };
$('bTime').onclick = () => { S.time = S.time === 'day' ? 'sunset' : S.time === 'sunset' ? 'night' : 'day'; store.set('time', S.time); applyTime(); };
$('bPhoto').onclick = () => { S.photo = !S.photo; store.set('photo', S.photo); $('bPhoto').classList.toggle('on', S.photo); for (const T of [...TILES.values()]) if (T.state === 'ready') unloadTile(T); rebuildAggregates(true); if (!S.photo && satDetail) { world.remove(satDetail); satDetail = null; } else updateSatDetail(true); };
$('bPhoto').classList.toggle('on', S.photo);
$('bLabels').onclick = () => { S.labels = !S.labels; $('bLabels').classList.toggle('on', S.labels); updateLabels(); };
$('bGfx').onclick = () => { S.gfx = S.gfx === 'high' ? 'low' : 'high'; store.set('gfx', S.gfx); applyGfx(); tip(S.gfx === 'high' ? 'High graphics: shadows, glow, more traffic' : 'Fast graphics: smoother on slower devices', 2000); };
$('bSound').onclick = () => { soundOn = !soundOn; store.set('sound', soundOn); $('bSound').classList.toggle('on', soundOn); if (soundOn) audio(); };
$('bSound').classList.toggle('on', soundOn);
$('fAgain').onclick = () => { const r = S.route; startRace(r.destLL, r.startLL); };
$('fFree').onclick = endRace;
$('fShare').onclick = () => { const r = S.route, u = location.href.split('#')[0] + `#race=${r.startLL.map(n => n.toFixed(5))},${r.destLL.map(n => n.toFixed(5))},${S.veh},${r.lastResult.toFixed(1)}`; $('shareurl').value = u; $('sharebox').classList.remove('hidden'); $('shareurl').select(); try { navigator.clipboard.writeText(u).then(() => tip('Link copied!'), () => { }); } catch (e) { } };

/* ================= START ================= */
buildMaterials(); bridgeMatSide(); TEX.ground.repeat.set(1000, 1000); ground = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000, 200, 200), terrPatch(MAT.ground)); ground.rotation.x = -Math.PI / 2; ground.position.y = -.08; ground.receiveShadow = true; scene.add(ground); makePlayer(); resize(); applyTime(); applyGfx(); requestAnimationFrame(frame);
window.__HR = { S, W, AI, scene, loadArea, TILES, crash: (v) => crash(v, null), get CR() { return CR; }, toW: (lon, lat) => toW(lon, lat), toLL: (x, z) => toLL(x, z), get O() { return O; }, makeHuman, makeCar, makeBike, heightAt, tip, hooks: FRAME_HOOKS, get player() { return player; }, setChar: c => { S.char = c; store.set('char', c); $('bChar').textContent = c === 'male' ? 'Me: Man' : 'Me: Woman'; } };
(async () => {
  const h = location.hash; let m;
  if ((m = h.match(/^#race=([-\d.]+),([-\d.]+),([-\d.]+),([-\d.]+),(car|bike)(?:,([\d.]+))?/))) {
    S.veh = m[5]; makePlayer(); const st = [+m[1], +m[2]], de = [+m[3], +m[4]];
    await loadArea((st[1] + de[1]) / 2, (st[0] + de[0]) / 2);
    if (m[6]) tip(`Challenge! Your friend's time: ${fmtT(+m[6])}`, 4000);
    startRace(de, st);
  } else if ((m = h.match(/^#p=([-\d.]+),([-\d.]+)(?:,(car|bike))?/))) {
    if (m[3]) { S.veh = m[3]; store.set('veh', S.veh); makePlayer(); }
    loadArea(+m[1], +m[2]);
  } else { const l = store.get('last', null); if (l) loadArea(l.lat, l.lon); else location.href = 'index.html'; }
})();
