// Home Roads 3D: real streets from OpenStreetMap, rendered as a game world with Three.js
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

/* ================= CONFIG ================= */
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const ROUTERS = { car: 'https://router.project-osrm.org/route/v1/driving/', bike: 'https://routing.openstreetmap.de/routed-bike/route/v1/driving/' };
const TILE = 700; // world is streamed in 700 m square tiles
const VEH = {
  car: { max: 38, acc: 6.5, brk: 13, rev: 7, turn: 120, offroad: .3 },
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
  time: 'day', timeMode: store.get('timeMode', 'real'), gfx: store.get('gfx', matchMedia('(pointer:coarse)').matches ? 'low' : 'high'),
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
let composer, bloom, grade, blurPass;
// motion blur: the edges of the picture smear outwards from the middle when you go fast
const MBLUR = { uniforms: { tDiffuse: { value: null }, amt: { value: 0 } }, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'uniform sampler2D tDiffuse; uniform float amt; varying vec2 vUv; void main() { vec2 d = vUv - vec2(.5, .55); float k = amt * smoothstep(.12, .6, length(d)); vec4 c = vec4(0.); for (int i = 0; i < 10; i++) { c += texture2D(tDiffuse, vUv - d * k * float(i) / 10.); } gl_FragColor = c / 10.; }' };
// film look: a touch more colour, warm light in the morning and evening, darker corners
const GRADE = { uniforms: { tDiffuse: { value: null }, warm: { value: 0 }, vig: { value: .32 }, sat: { value: 1.1 } }, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'uniform sampler2D tDiffuse; uniform float warm, vig, sat; varying vec2 vUv; void main() { vec4 c = texture2D(tDiffuse, vUv); float l = dot(c.rgb, vec3(.2126, .7152, .0722)); c.rgb = mix(vec3(l), c.rgb, sat); c.rgb *= mix(vec3(1.), vec3(1.08, 1., .86), warm); vec2 d = vUv - .5; c.rgb *= 1. - vig * dot(d, d) * 1.8; gl_FragColor = c; }' };
function setupComposer() {
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.35, 0.5, 0.85); composer.addPass(bloom);
  grade = new ShaderPass(GRADE); composer.addPass(grade);
  blurPass = new ShaderPass(MBLUR); blurPass.enabled = false; composer.addPass(blurPass);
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
  day: { elev: 50, az: 140, sun: 3.2, sunC: 0xfff0d8, hemi: 0.85, hemiS: 0xcfe2f5, hemiG: 0x6a5a44, exp: 0.88, fog: 0xd3dbe0, fogN: 220, fogF: 1500, env: .55, lamps: 0, win: 0, turb: 6, ray: 1.4, warm: .25 },
  golden: { elev: 14, az: 250, sun: 4.6, sunC: 0xffad62, hemi: 0.35, hemiS: 0xe9c19a, hemiG: 0x3e2c20, exp: 0.85, fog: 0xc99f78, fogN: 160, fogF: 1300, env: .22, lamps: 0, win: .15, turb: 8, ray: 2.4, warm: 1, bloom: .22 },
  sunset: { elev: 5, az: 250, sun: 2.4, sunC: 0xff9a58, hemi: 0.5, hemiS: 0xe8b8a0, hemiG: 0x40302a, exp: 0.78, fog: 0xd9a08a, fogN: 120, fogF: 1000, env: .55, lamps: .6, win: .5, turb: 10, ray: 2.8, warm: 1, bloom: .35 },
  night: { elev: -12, az: 250, sun: 0.25, sunC: 0x8fa8ff, hemi: 0.12, exp: 0.9, fog: 0x0b1020, fogN: 120, fogF: 900, env: .15, lamps: 1, win: 1, turb: 2, ray: .3, warm: 0 }
};
const sunDir = new THREE.Vector3();
// where the sun really is now at a place (elevation and compass direction, degrees)
function sunNow(lat, lon, date = new Date()) {
  const d = date.getTime() / 86400000 - 10957.5, r = D2R;
  const g = (357.529 + .98560028 * d) * r, q = 280.459 + .98564736 * d, L = (q + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * r, e = (23.439 - .00000036 * d) * r;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
  const H = ((280.46061837 + 360.98564736629 * d + lon) * r) - ra, la = lat * r;
  const el = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(H));
  return { el: el / r, az: ((az / r) + 360) % 360 };
}
let realSun = null;
function applyTime() {
  if (S.timeMode === 'real') { const [lon, lat] = O && O.length ? O : [0, 0]; realSun = sunNow(lat, lon); S.time = realSun.el > 22 ? 'day' : realSun.el > 5 ? 'golden' : realSun.el > -6 ? 'sunset' : 'night'; } else { realSun = null; S.time = S.timeMode; }
  const t = Object.assign({}, TIMES[S.time]);
  if (realSun && S.time !== 'night') { t.elev = S.time === 'day' ? Math.max(12, realSun.el) : S.time === 'golden' ? Math.max(9, realSun.el) : Math.max(2, realSun.el + 4); t.az = 180 - realSun.az; }
  sunDir.setFromSphericalCoords(1, (90 - t.elev) * D2R, t.az * D2R);
  const u = sky.material.uniforms; u.sunPosition.value.copy(sunDir); u.turbidity.value = t.turb; u.rayleigh.value = t.ray; u.mieCoefficient.value = 0.005; u.mieDirectionalG.value = 0.8;
  sky.visible = S.time !== 'night';
  scene.background = S.time === 'night' ? new THREE.Color(0x05070d) : null;
  sun.intensity = t.sun; sun.color.setHex(t.sunC); hemi.intensity = t.hemi; renderer.toneMappingExposure = t.exp;
  scene.fog.color.setHex(t.fog); scene.fog.near = t.fogN; scene.fog.far = t.fogF; scene.environmentIntensity = t.env;
  if (t.hemiS) { hemi.color.setHex(t.hemiS); hemi.groundColor.setHex(t.hemiG); } grade.uniforms.warm.value = t.warm;
  MAT.lamp.emissiveIntensity = t.lamps * 4; headL.intensity = /day|golden/.test(S.time) ? 0 : 60;
  for (const m of Object.values(FACADE)) m.emissiveIntensity = t.win * 1.0;
  bloom.strength = S.time === 'night' ? 0.8 : t.bloom || 0.15; HL.forEach(m => m.emissiveIntensity = /day|golden/.test(S.time) ? .25 : 3);
  $('bTime').textContent = S.timeMode === 'real' ? 'Real time (' + { day: 'day', golden: 'golden hour', sunset: realSun && realSun.az > 180 ? 'evening' : 'morning', night: 'night' }[S.time] + ')' : { day: 'Day', golden: 'Golden hour', sunset: 'Sunset', night: 'Night' }[S.time];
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
  if (kind === 'newari' || kind === 'npl') return nepalFacade(kind, lit);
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
// Nepali walls. newari: small red bricks, dark carved wooden lattice windows, wooden bands between floors.
// npl: the painted concrete houses of today's Kathmandu (colour comes from the building tint), with grills, slabs and little balconies.
function nepalFacade(kind, lit) {
  const nw = kind === 'newari';
  return cnv(512, 512, (g, w, h) => {
    const fh = h / 4, bays = nw ? 3 : 4, bw = w / bays;
    if (lit) { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); }
    else if (nw) {
      noise(g, w, h, '#93442c', .14, 7000);
      for (let y = 0; y < h; y += 6) { for (let x = (y / 6 % 2) * 7; x < w; x += 14) { const v = Math.random() * .16 - .08; g.fillStyle = v > 0 ? `rgba(255,200,170,${v})` : `rgba(40,10,0,${-v})`; g.fillRect(x, y, 13, 5); } g.fillStyle = 'rgba(60,40,30,.35)'; g.fillRect(0, y + 5, w, 1); }
    } else { noise(g, w, h, '#f1ede6', .06, 4000); }
    for (let fy = 0; fy < 4; fy++) {
      const y = fy * fh;
      if (!lit) { // floor band: carved wood for newari, a concrete slab edge for modern houses
        g.fillStyle = nw ? '#3a2416' : 'rgba(0,0,0,.13)'; g.fillRect(0, y + fh - (nw ? 10 : 7), w, nw ? 10 : 7);
        if (nw) { g.fillStyle = '#5a3a22'; for (let x = 0; x < w; x += 8) g.fillRect(x, y + fh - 9, 4, 7); }
      }
      for (let bx = 0; bx < bays; bx++) {
        const x = bx * bw, wx = x + bw * (nw ? .24 : .2), ww = bw * (nw ? .52 : .6), wy = y + fh * (nw ? .2 : .22), wh = fh * (nw ? .55 : .5), on = Math.random() < .3;
        if (lit) { if (on) { g.fillStyle = nw ? '#c98a3a' : ['#ffd98a', '#ffe9b8', '#e8f0ff'][bx % 3]; g.fillRect(wx + 4, wy + 4, ww - 8, wh - 8); if (nw) { g.strokeStyle = '#000'; g.lineWidth = 3; for (let k = -wh; k < ww; k += 9) { g.beginPath(); g.moveTo(wx + k, wy); g.lineTo(wx + k + wh, wy + wh); g.stroke(); g.beginPath(); g.moveTo(wx + k + wh, wy); g.lineTo(wx + k, wy + wh); g.stroke(); } } } continue; }
        if (nw) {
          g.fillStyle = '#2a170d'; g.fillRect(wx - 9, wy - 12, ww + 18, wh + 20); // heavy wooden frame
          g.fillStyle = '#4a2d18'; g.fillRect(wx - 14, wy - 18, ww + 28, 8); g.fillRect(wx - 14, wy + wh + 6, ww + 28, 6); // lintel and sill stick out
          g.fillStyle = '#1a0f08'; g.fillRect(wx, wy, ww, wh);
          g.save(); g.beginPath(); g.rect(wx, wy, ww, wh); g.clip(); g.strokeStyle = '#5b3a20'; g.lineWidth = 2.2;
          for (let k = -wh; k < ww; k += 9) { g.beginPath(); g.moveTo(wx + k, wy); g.lineTo(wx + k + wh, wy + wh); g.stroke(); g.beginPath(); g.moveTo(wx + k + wh, wy); g.lineTo(wx + k, wy + wh); g.stroke(); }
          g.restore();
          if (fy === 3 && bx === 1) { g.fillStyle = '#2a170d'; g.fillRect(wx - 6, wy - 4, ww + 12, wh + 4 + fh * .2); g.fillStyle = '#4b2e1a'; g.fillRect(wx + 3, wy + 4, ww / 2 - 5, wh + fh * .18 - 8); g.fillRect(wx + ww / 2 + 2, wy + 4, ww / 2 - 5, wh + fh * .18 - 8); } // a wooden door on the ground floor
        } else {
          const shop = fy === 3 && Math.random() < .5;
          if (shop) { g.fillStyle = '#2c3136'; g.fillRect(x + 6, y + fh * .15, bw - 12, fh * .75); g.fillStyle = ['#c0392b', '#2e86de', '#16a085', '#f39c12'][bx % 4]; g.fillRect(x + 4, y + fh * .08, bw - 8, fh * .12); continue; }
          g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);
          const gr = g.createLinearGradient(wx, wy, wx, wy + wh); gr.addColorStop(0, '#6f8494'); gr.addColorStop(1, '#2d3a44'); g.fillStyle = gr; g.fillRect(wx, wy, ww, wh);
          g.strokeStyle = 'rgba(40,40,40,.8)'; g.lineWidth = 2; for (let k = wx + 10; k < wx + ww; k += 12) { g.beginPath(); g.moveTo(k, wy); g.lineTo(k, wy + wh); g.stroke(); } // window grill
          if (fy < 3 && (bx + fy) % 2 === 0) { g.fillStyle = 'rgba(70,70,70,.7)'; g.fillRect(x + bw * .1, y + fh * .74, bw * .8, 4); for (let k = x + bw * .1; k < x + bw * .9; k += 8) g.fillRect(k, y + fh * .74, 2, fh * .16); }
        }
      }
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
  MAT.road_plain = std(TEX.road_plain, .85, { polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
  for (const s of ['hw', 'major', 'minor', 'paving', 'dirt', 'cycle']) MAT['road_' + s] = std(TEX['road_' + s], 0.85, { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  MAT.kerb = std(TEX.side, .9, { color: 0xe6e2da, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  MAT.grass = std(TEX.grass, 1, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  MAT.ground = std(TEX.ground, 1);
  MAT.side = std(TEX.side, .95, { polygonOffset: true, polygonOffsetFactor: -1.5, polygonOffsetUnits: -1.5 });
  MAT.roof = std(TEX.roof, .95);
  // big worn stone slabs for squares (like Basantapur), 6 m per texture repeat
  TEX.stone = cnv(512, 512, (g, w, h) => { noise(g, w, h, '#9d968a', .1, 5000); const rh = h / 8; for (let r = 0; r < 8; r++) { let x = -Math.random() * 60; while (x < w) { const sw = 50 + Math.random() * 60, v = Math.random() * .22 - .11; g.fillStyle = v > 0 ? `rgba(255,240,220,${v})` : `rgba(30,20,10,${-v})`; g.fillRect(x + 2, r * rh + 2, sw - 3, rh - 3); g.fillStyle = 'rgba(40,32,25,.55)'; g.fillRect(x, r * rh, sw, 2); g.fillRect(x, r * rh, 2, rh); x += sw; } } for (let i = 0; i < 400; i++) { g.fillStyle = 'rgba(0,0,0,.08)'; g.fillRect(Math.random() * w, Math.random() * h, 3 + Math.random() * 6, 1); } });
  MAT.plaza = std(TEX.stone, .8, { polygonOffset: true, polygonOffsetFactor: -3.5, polygonOffsetUnits: -3.5 });
  MAT.npl = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8, metalness: 0, side: THREE.DoubleSide });
  MAT.gold = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .35, metalness: .75, envMapIntensity: 1.4 });
  MAT.water = new THREE.MeshStandardMaterial({ map: TEX.water, color: 0x8fb8cc, roughness: .08, metalness: .3, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  MAT.concrete = std(TEX.side, .9, { color: 0xcfcac0 });
  MAT.trunk = new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 1 });
  MAT.leaf = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .9, flatShading: true });
  MAT.pole = new THREE.MeshStandardMaterial({ color: 0x4a5058, roughness: .5, metalness: .6 });
  MAT.lamp = new THREE.MeshStandardMaterial({ color: 0xfff1c9, emissive: 0xffd58a, emissiveIntensity: 0 });
  for (const k of ['glass', 'office', 'apart', 'brick', 'house', 'hosp', 'newari', 'npl']) FACADE[k] = new THREE.MeshStandardMaterial({ map: facadeTex(k), emissiveMap: facadeTex(k, true), emissive: 0xffffff, emissiveIntensity: 0, roughness: k === 'glass' ? .25 : .85, metalness: k === 'glass' ? .4 : 0, vertexColors: true });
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
way["landuse"~"^(grass|park|forest|meadow|recreation_ground|village_green|cemetery|farmland|orchard|vineyard|plant_nursery|allotments|farmyard)$"]${a};
way["leisure"]${a};way["natural"~"^(water|wood|grassland|scrub|heath|wetland)$"]${a};relation["landuse"~"^(forest|farmland|orchard)$"]${a};relation["natural"="wood"]${a};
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
function resetTerrain() { TER.data = null; TER.e0 = null; TER.cx = TER.cz = 1e9; terrU.terrOn.value = 0; demCache.clear(); FAR.cx = FAR.cz = 1e9; if (FAR.tex) { FAR.tex.dispose(); FAR.tex = null; } clearSatDetail(); groundUV(); }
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
    if (m.userData.terrN) sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(normal); { vec2 gp = (modelMatrix * vec4(position, 1.)).xz; float e = 12.; if (terrOn > .5) objectNormal = normalize(vec3(terrH(gp - vec2(e, 0.)) - terrH(gp + vec2(e, 0.)), 2. * e, terrH(gp - vec2(0., e)) - terrH(gp + vec2(0., e)))); }\n#ifdef USE_TANGENT\nvec3 objectTangent = vec3(tangent.xyz);\n#endif');
    sh.vertexShader = TERR_GLSL + '\n' + sh.vertexShader.replace('#include <project_vertex>', TERR_PROJECT).replace('#include <worldpos_chunk>', '#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0\nvec4 worldPosition = terrWP;\n#endif');
  };
  const k = m.customProgramCacheKey ? m.customProgramCacheKey.bind(m) : null; m.customProgramCacheKey = () => (k ? k() : '') + '|terr';
  m.needsUpdate = true; return m;
}
const terrDepth = terrPatch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }));
function terrGroup(g) { g.traverse(o => { if (o.isSprite) return; if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach(terrPatch); if (o.castShadow && !(o.material.userData && o.material.userData.abs)) o.customDepthMaterial = terrDepth; } }); }
function densify(P, hs, step) { const Q = [P[0]], H = [hs ? hs[0] : 0]; for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(L / step); for (let k = 1; k <= n; k++) { const t = k / n; Q.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); H.push(hs ? hs[i - 1] + (hs[i] - hs[i - 1]) * t : 0); } } return [Q, H]; }

/* ================= SATELLITE GROUND (real photo of the place) ================= */
const SAT = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/';
const tileXY = (lon, lat, z) => { const n = 2 ** z; return [Math.floor((lon + 180) / 360 * n), Math.floor((1 - Math.log(Math.tan(lat * D2R) + 1 / Math.cos(lat * D2R)) / Math.PI) / 2 * n)]; };
const tileLL = (x, y, z) => { const n = 2 ** z; return [x / n * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) / D2R]; };
const loadImg = url => new Promise(res => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => res(null); i.src = url; });
// ground meshes share one world grid (vertices on multiples of GRID metres), so all ground layers lie exactly on top of each other
// and the sharpest photo always wins (before, the coarse base ground cut through the photo on hills and hid it)
const GRID = 10, SAT_TONE = .62; // photos already contain sunlight: tone them down so they keep their real colours
function gridLines(a, b, fineA = -1e9, fineB = 1e9, coarse = 100) { const L = [a]; for (let x = Math.floor(a / GRID) * GRID + GRID; x < b - .01; x += GRID) { if ((x >= fineA && x <= fineB) || x % coarse === 0) L.push(x); } L.push(b); return L; }
function gridGeo(xs, zs, uvf) {
  const nx = xs.length, pos = new Float32Array(nx * zs.length * 3), uv = new Float32Array(nx * zs.length * 2), nor = new Float32Array(nx * zs.length * 3), idx = [];
  let k = 0; for (let j = 0; j < zs.length; j++) for (let i = 0; i < nx; i++, k++) { pos[k * 3] = xs[i]; pos[k * 3 + 2] = zs[j]; nor[k * 3 + 1] = 1; const [u, v] = uvf(xs[i], zs[j]); uv[k * 2] = u; uv[k * 2 + 1] = v; }
  for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setIndex(idx); fixUp(g); return g;
}
async function satPlane(cLon, cLat, radius, z, maxTiles, onProg, bbox, noGeo) {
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
  const geo = noGeo ? null : gridGeo(gridLines(wx, ex), gridLines(nz, sz), (x, zz) => [(x - wx) / (ex - wx), 1 - (zz - nz) / (sz - nz)]);
  return { geo, tex, cx: (wx + ex) / 2, cz: (nz + sz) / 2, wx, ex, nz, sz };
}
let satDetail = null, satNear = null, satBusy = false;
function satMesh(p, y, off) { const mt = new THREE.MeshStandardMaterial({ map: p.tex, roughness: 1, metalness: 0, polygonOffset: off !== 0, polygonOffsetFactor: off, polygonOffsetUnits: off }); mt.userData.terrN = true; mt.color.setScalar(SAT_TONE); mt.envMapIntensity = .3; const m = new THREE.Mesh(p.geo, mt); m.position.y = y; m.receiveShadow = true; return m; }
// sharper photo layers that follow the player: zoom 18 for ~1 km around, zoom 19 (about 25 cm a pixel) for the nearest ~600 m
const SAT_LAYERS = [{ key: 'satDetail', z: 18, r: 420, max: 64, move: 180, y: .02, off: 1 }, { key: 'satNear', z: 19, r: 300, max: 100, move: 110, y: .04, off: 0 }];
async function updateSatDetail(force) {
  if (satBusy || !S.photo) return;
  for (const L of SAT_LAYERS) {
    const cur = L.key === 'satDetail' ? satDetail : satNear, c = cur && cur.userData;
    if (!force && c && Math.hypot(c.cx - S.pos.x, c.cz - S.pos.z) < L.move) continue;
    satBusy = true; const [lon, lat] = toLL(S.pos.x, S.pos.z); const o = O.slice();
    let p = null; try { p = await satPlane(lon, lat, L.r, L.z, L.max); } finally { satBusy = false; }
    if (!p || O[0] !== o[0] || O[1] !== o[1] || !S.photo) continue;
    if (cur) { world.remove(cur); cur.geometry.dispose(); cur.material.map.dispose(); cur.material.dispose(); }
    const m = satMesh(p, L.y, L.off); terrGroup(m); m.userData = { cx: p.cx, cz: p.cz }; world.add(m);
    if (L.key === 'satDetail') satDetail = m; else satNear = m;
  }
}
function clearSatDetail() { for (const m of [satDetail, satNear]) if (m) { world.remove(m); m.geometry.dispose(); m.material.map.dispose(); m.material.dispose(); } satDetail = satNear = null; }
// far photo: one low-zoom satellite picture of the whole hills area, so distant hills show their real forests and fields
const FAR = { tex: null, busy: false, cx: 1e9, cz: 1e9, mat: null, rect: null };
async function updateFarSat() {
  if (FAR.busy || !S.photo || !TER.data || (FAR.tex && FAR.cx === TER.cx && FAR.cz === TER.cz)) return;
  FAR.busy = true; const o = O.slice(), cx = TER.cx, cz = TER.cz;
  try {
    const [w, n] = toLL(TER.x0, TER.z0), [e, s2] = toLL(TER.x0 + TER_SIZE, TER.z0 + TER_SIZE), lat = (n + s2) / 2;
    let z = 15; while (z > 10 && Math.ceil(TER_SIZE / (40075016 * Math.cos(lat * D2R) / 2 ** z)) + 1 > 8) z--;
    const p = await satPlane(0, 0, 0, z, 0, null, [w, s2, e, n], true);
    if (!p || O[0] !== o[0] || O[1] !== o[1]) return;
    if (FAR.tex) FAR.tex.dispose(); FAR.tex = p.tex; FAR.rect = [p.wx, p.ex, p.nz, p.sz]; FAR.cx = cx; FAR.cz = cz;
    p.tex.wrapS = p.tex.wrapT = THREE.ClampToEdgeWrapping;
    if (!FAR.mat) { FAR.mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 4 }); FAR.mat.userData.terrN = true; FAR.mat.color.setScalar(SAT_TONE); FAR.mat.envMapIntensity = .3; terrPatch(FAR.mat); }
    FAR.mat.map = p.tex; FAR.mat.needsUpdate = true; groundUV();
  } finally { FAR.busy = false; }
}
// ground uv is in 8 m units around the ground mesh; move the far photo to match the mesh position
function groundUV() {
  if (!ground) return; const usePhoto = S.photo && FAR.tex && FAR.mat;
  ground.material = usePhoto ? FAR.mat : MAT.ground;
  if (!usePhoto) return; const [wx, ex, nz, sz] = FAR.rect, Wd = ex - wx, Hd = sz - nz;
  FAR.tex.repeat.set(8 / Wd, 8 / Hd); FAR.tex.offset.set((ground.position.x - wx) / Wd, (nz + Hd - ground.position.z) / Hd);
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
  if (inNepal() && h < 22 && !/commercial|office|industrial|warehouse|hotel/.test(b)) return r < .4 ? 'newari' : 'npl';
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
  const bigTrees = [], roadGeo = {}, sideGeo = [], bridgeGeo = [], railGeoB = [], kerbGeo = [], roofSat = [], pitchGeo = [], pillarM = [], grassGeo = [], waterGeo = [], railGeo = [], roofGeo = [], wallGeo = {}, treePts = [], forestPts = [], lampPts = [], hospitals = [];
  const NP = inNepal(), nplGeo = [], goldGeo = [], plazaGeo = [], plazas = [], srnd = (seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647)(T.i * 7919 + T.j * 104729 + 99991 & 0x7fffffff || 1);
  const els = data.elements; let done = 0; const nodeUse = new Map();
  const ways = els.filter(e => e.type === 'way' && e.geometry && e.geometry.length > 1);
  for (const r of els) if (r.type === 'relation' && r.members) relRings(r).forEach((g, k) => ways.push({ type: 'way', id: 'r' + r.id + '_' + k, geometry: g, tags: r.tags || {} }));
  const riverSeen = new Set();
  const pt = g => toW(g.lon, g.lat);
  for (const w of ways) {
    const t = w.tags || {}, P = w.geometry.map(pt);
    if (++done % 400 === 0) { if (first) loadMsg(`Building the world… ${done}/${ways.length}`, .55 + .35 * done / ways.length); await sleep(0); }
    const landKind = !t.highway && !t.building && !t.waterway && !t.railway ? LAND_KIND(t) : null;
    let shared = false;
    if (wayOwner.has(w.id) && wayOwner.get(w.id) !== T.key && TILES.has(wayOwner.get(w.id))) { if (!landKind) continue; shared = true; }
    else { wayOwner.set(w.id, T.key); T.owned.push(w.id); }
    if (t.highway && ROAD[t.highway]) {
      if ((t.tunnel && t.tunnel !== 'no') || parseFloat(t.layer) < 0 || t.location === 'underground' || t.indoor === 'yes' || t.highway === 'corridor') continue;
      if (t.area === 'yes') { if (/pedestrian|footway/.test(t.highway) && P.length > 3) { try { plazaGeo.push(flatPoly(P.slice(0, -1), .06, 6)); plazas.push(P.slice(0, -1)); } catch (e) { } } continue; }
      const [wd0, drive, style, layer] = ROAD[t.highway];
      const lanes = parseInt(t.lanes) || 0, wd = t.width && parseFloat(t.width) > .8 ? Math.min(40, parseFloat(t.width)) : lanes ? Math.max(wd0 * .6, lanes * 3.2) : t.service === 'alley' || t.service === 'driveway' ? 3 : wd0;
      const hs0 = bridgeHeights(P, t), isB = hs0.some(h => h > .5);
      let hs = hs0, hsRel = hs0;
      if (isB) { const e0 = terrainE(P[0][0], P[0][1]), e1 = terrainE(P[P.length - 1][0], P[P.length - 1][1]); let L = 0; const cum = [0]; for (let i = 1; i < P.length; i++) cum.push(L += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); hs = hs0.map((h, i) => h + e0 + (e1 - e0) * (L ? cum[i] / L : 0)); hsRel = hs.map((h, i) => h - terrainE(P[i][0], P[i][1])); }
      const y = .1 + layer * .006;
      const g = ribbon(P, isB ? hs : null, wd, 12, y, isB); if (g) (roadGeo[style] = roadGeo[style] || []).push(g);
      if (!sat && drive && !isB && t.highway !== 'service') { const sw = ribbon(P, null, wd + 5, 6, .02); if (sw) sideGeo.push(sw); }
      if (!isB && style !== 'dirt') { const kb = ribbon(P, null, wd + (drive ? 1.1 : .5), 6, y - .03); if (kb) kerbGeo.push(kb); }
      if (isB) { // bridge deck, sides and pillars
        for (const s of [-1, 1]) { bridgeGeo.push(bridgeSide(P, hsRel, wd, s, -1.3, .95)); railGeoB.push(bridgeSide(P, hsRel, wd + .2, s, .95, 1.15)); }
        const under = ribbon(P, hs.map(h => h - 1.3), wd + .5, 8, 0, true); if (under) bridgeGeo.push(under);
        let mi = 0, mh = 0; hs0.forEach((h, i) => { if (h > mh) { mh = h; mi = i; } });
        const bn = t['bridge:name'] || t['name:en'] || t.name; T.pois.push({ x: P[mi][0], z: P[mi][1], y: mh + 4.5, kind: 'bridge', name: bn ? (/bridge|pul|setu|pool/i.test(bn) ? bn : bn + ' (bridge)') : 'Bridge' });
        let acc = 0; for (let i = 1; i < P.length; i++) { const L = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); acc += L; if (acc > 18 && hs0[i] > 2.2) { acc = 0; pillarM.push([P[i][0], P[i][1], hsRel[i]]); } }
      }
      if (style !== 'dirt' && style !== 'paving' && w.nodes && w.nodes.length === P.length) w.nodes.forEach((id, i) => { const u = nodeUse.get(id), end = (i === 0 || i === P.length - 1) && !isB; if (u) { u.n++; u.w = Math.max(u.w, wd); u.y = Math.max(u.y, hsRel[i] + y); u.end = u.end && end; u.kw = Math.max(u.kw, wd + (drive ? 1.1 : .5)); } else nodeUse.set(id, { n: 1, w: wd, y: hsRel[i] + y, p: P[i], end, kw: wd + (drive ? 1.1 : .5) }); });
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
    if (t.place === 'square' && !t.building) { try { plazaGeo.push(flatPoly(ring, .06, 6)); plazas.push(ring); } catch (e) { } }
    if (t.building) {
      let area = 0; for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; area += a[0] * b[1] - b[0] * a[1]; } area = Math.abs(area / 2);
      if (area < 8) continue;
      if (NP) { const ri0 = ringInfo(ring); if (landmarkAt(ri0.cx, ri0.cz)) continue; }
      const tt = area < 12000 ? templeType(t) : null;
      if (tt) { // pagodas and stupas get their own real shapes
        const ri = ringInfo(ring); let eb = TER.data ? terrainE(ri.cx, ri.cz) : 0;
        const nya = /nyatapola/i.test((t.name || '') + (t['name:en'] || ''));
        if (!nya) { // a real 3D model fitted to the footprint
          const sz = Math.sqrt(area), mn = tt === 'stupa' ? (area < 150 ? 'chaitya' : 'boudha') : area < 20 ? 'shrine' : 'pagoda', fw = tt === 'stupa' && area >= 150 ? Math.sqrt(area / Math.PI) * 2.1 : sz * 1.05;
          placeModel(T, mn, ri.cx, ri.cz, ri.ang, { w: fw });
          let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const p of ring) { x0 = Math.min(x0, p[0]); z0 = Math.min(z0, p[1]); x1 = Math.max(x1, p[0]); z1 = Math.max(z1, p[1]); }
          const hh = fw * (mn === 'pagoda' ? 1.5 : 1.1), b = { ring, bb: [x0, z0, x1, z1], h: hh, base: 0, t, id: w.id, area }; gridAdd(W.bgrid, x0, z0, x1, z1, b); T.blds.push(b);
          if (t.name || t['name:en']) T.pois.push({ x: ri.cx, z: ri.cz, y: hh + 2.5, kind: 'temple', name: t['name:en'] || t.name });
          continue;
        }
        const G = tt === 'stupa' ? stupaGeo(ri.cx, ri.cz, Math.sqrt(area / Math.PI)) : pagodaGeo(ri.cx, ri.cz, Math.min(26, Math.max(3, Math.sqrt(area) * .92)), ri.ang, t.name + ' ' + (t['name:en'] || ''), hash(w.id + 11));
        G.parts.forEach(g => nplGeo.push(levelB(g, eb))); G.gold.forEach(g => goldGeo.push(levelB(g, eb)));
        if (tt === 'stupa') { const R = Math.sqrt(area / Math.PI), fl = []; for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; flagString(ri.cx, G.h * .8, ri.cz, ri.cx + Math.sin(a) * R * 1.6, 2, ri.cz + Math.cos(a) * R * 1.6, .03, fl); } fl.forEach(g => nplGeo.push(levelB(g, eb))); }
        let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const p of ring) { x0 = Math.min(x0, p[0]); z0 = Math.min(z0, p[1]); x1 = Math.max(x1, p[0]); z1 = Math.max(z1, p[1]); }
        const b = { ring, bb: [x0, z0, x1, z1], h: G.h, base: 0, t, id: w.id, area }; gridAdd(W.bgrid, x0, z0, x1, z1, b); T.blds.push(b);
        if (t.name || t['name:en']) T.pois.push({ x: ri.cx, z: ri.cz, y: G.h + 2.5, kind: 'temple', name: t['name:en'] || t.name });
        continue;
      }
      const h = buildingHeight(t, w.id, area), kind = facadeKind(t, h, w.id), tint = tagColor(t['building:colour']) || (kind === 'newari' ? new THREE.Color().setScalar(.85 + hash(w.id + 5) * .3) : new THREE.Color((kind === 'npl' ? NPL_TINTS : TINTS)[Math.floor(hash(w.id + 3) * (kind === 'npl' ? NPL_TINTS : TINTS).length)]).convertSRGBToLinear());
      const base = parseFloat(t.min_height) > 0 ? parseFloat(t.min_height) : parseFloat(t['building:min_level']) > 0 ? parseFloat(t['building:min_level']) * 3.2 : 0;
      const solid = !/^(roof|carport|canopy|bridge|construction|ruins|no|transportation|grandstand|shelter)$/.test(t.building) && !(parseFloat(t.layer) > 0 && !base) && h - base > 1.5;
      if (!solid) { try { (sat ? roofSat : roofGeo).push(flatPoly(ring, Math.min(h, 5), 8)); } catch (e) { } continue; }
      const shape = t['roof:shape'] || '', pitched = /^(gabled|hipped|pyramidal|half-hipped|gambrel|mansard|dome|onion|round|cone)$/.test(shape) && area < 3000;
      const rh = pitched ? Math.min(h - base - 2, parseFloat(t['roof:height']) || (t['roof:levels'] ? parseFloat(t['roof:levels']) * 2.8 : Math.min(5, Math.sqrt(area) * .3))) : 0;
      let eb = 0; if (TER.data) { let mn = 1e9, mx = -1e9; for (const p of ring) { const e = terrainE(p[0], p[1]); mn = Math.min(mn, e); mx = Math.max(mx, e); } eb = mx - mn > h * .6 ? (mn + mx) / 2 : mn; }
      (wallGeo[kind] = wallGeo[kind] || []).push(levelB(walls(ring, h - Math.max(0, rh), tint, base), eb));
      if (kind === 'newari' && !pitched && area < 450 && hash(w.id + 13) < .7) { const r2 = Math.min(3, Math.sqrt(area) * .28); pitchGeo.push(levelB(pitchRoof(grow(ring, .8), h - .2, r2, lin(hash(w.id + 17) < .5 ? '#6e3424' : '#5a4a3e')), eb)); }
      else if (pitched && rh > .5) pitchGeo.push(levelB(pitchRoof(ring, h - rh, rh, tagColor(t['roof:colour']) || new THREE.Color(/dome|onion/.test(shape) ? '#d9b44a' : '#9c4a32').convertSRGBToLinear()), eb));
      else try { (sat ? roofSat : roofGeo).push(levelB(flatPoly(ring, h, 8), eb)); } catch (e) { }
      let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const p of ring) { x0 = Math.min(x0, p[0]); z0 = Math.min(z0, p[1]); x1 = Math.max(x1, p[0]); z1 = Math.max(z1, p[1]); }
      const b = { ring, bb: [x0, z0, x1, z1], h, base, t, id: w.id, area }; gridAdd(W.bgrid, x0, z0, x1, z1, b); T.blds.push(b);
      if (kind === 'hosp' || t.amenity === 'hospital') hospitals.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, h, name: t['name:en'] || t.name || 'Hospital' });
      else if (t.name || t['name:en']) T.pois.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, y: h + 2.5, kind: POI_COL[t.amenity] ? t.amenity : t.shop ? 'shop' : 'building', name: t['name:en'] || t.name });
      continue;
    }
    if (landKind) { // fields, forests, water: remembered so cars stay out; forests get real 3D trees in this tile's part
      let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const p of ring) { x0 = Math.min(x0, p[0]); z0 = Math.min(z0, p[1]); x1 = Math.max(x1, p[0]); z1 = Math.max(z1, p[1]); }
      const tx0 = T.i * TILE - TILE / 2, tz0 = T.j * TILE - TILE / 2, cx0 = Math.max(x0, tx0), cz0 = Math.max(z0, tz0), cx1 = Math.min(x1, tx0 + TILE), cz1 = Math.min(z1, tz0 + TILE);
      if (cx1 > cx0 && cz1 > cz0) {
        T.lands.push({ ring, bb: [cx0, cz0, cx1, cz1], kind: landKind });
        const dens = { forest: S.gfx === 'high' ? 40 : 80, orchard: 60, scrub: 160 }[landKind];
        if (dens) { const n = Math.min(12000, (cx1 - cx0) * (cz1 - cz0) / dens); for (let i = 0; i < n; i++) { const x = cx0 + rnd() * (cx1 - cx0), z = cz0 + rnd() * (cz1 - cz0); if (inPoly(x, z, ring)) forestPts.push([x, z, landKind === 'scrub' ? .45 + rnd() * .35 : landKind === 'orchard' ? .6 + rnd() * .25 : .85 + rnd() * .7, landKind === 'forest' && rnd() < .5 ? 1 : 0]); } }
      }
      if (shared) continue;
    }
    if (t.name || t['name:en']) { let cx = 0, cz = 0; ring.forEach(p => { cx += p[0]; cz += p[1]; }); T.pois.push({ x: cx / ring.length, z: cz / ring.length, y: 4, kind: poiKind(t), name: t['name:en'] || t.name }); }
    const isWater = t.natural === 'water' || t.water || t.landuse === 'reservoir' || t.landuse === 'basin', isGreen = !isWater && (t.landuse || t.leisure || t.natural);
    try {
      if (isWater) waterGeo.push(flatPoly(ring, .02, 20));
      else if (isGreen) {
        grassGeo.push(flatPoly(ring, .015, 6));
        const wooded = false;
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
    else if (NP && t.amenity === 'place_of_worship' && templeType(t) && buildingAt(x, z) === 0 && !((nearestSeg(x, z) || { e: 9 }).e < 2.5)) { // small shrine temples mapped only as a point
      const sz = 2.6 + hash(e.id) * 1.6, bud = /buddhist/.test(t.religion || '') || /chaitya|stupa|bahal|bihar/i.test(t.name || ''), G = { h: sz * 1.3 };
      placeModel(T, bud ? 'chaitya' : 'shrine', x, z, hash(e.id + 1) * Math.PI * 2, { w: sz });
      const rg = [[x - sz / 2, z - sz / 2], [x + sz / 2, z - sz / 2], [x + sz / 2, z + sz / 2], [x - sz / 2, z + sz / 2]], b = { ring: rg, bb: [x - sz / 2, z - sz / 2, x + sz / 2, z + sz / 2], h: G.h, base: 0, t, id: e.id, area: sz * sz }; gridAdd(W.bgrid, b.bb[0], b.bb[1], b.bb[2], b.bb[3], b); T.blds.push(b);
      const name = t['name:en'] || t.name; if (name) T.pois.push({ x, z, y: G.h + 2.5, kind: 'temple', name });
    }
    else if (t.highway === 'street_lamp') { lampPts.push([x, z, 0, 0]); LAMPS.push([x, z, 6]); }
    else if (t.highway && SIGKIND[t.highway] || t.railway === 'level_crossing') { const kind = t.railway === 'level_crossing' ? 'level_crossing' : t.highway; T.signals.push({ id: e.id, kind, x, z, phase: e.id % 25, state: {} }); }
    else { if (NP && (t.amenity === 'marketplace' || /^(clothes|convenience|general|fruit|greengrocer|gift|souvenir|kiosk|bakery|variety_store|jewelry|shoes|bag|tea|spices|craft|art|houseware|religion)$/.test(t.shop || '')) && srnd() < .8) { const nr = nearestSeg(x, z); if (nr && nr.e < 14 && nr.e > -1) { const dx = x - nr.x, dz = z - nr.z, L = Math.hypot(dx, dz) || 1, d = nr.s.w / 2 + 1.4, sx = nr.x + dx / L * d, sz = nr.z + dz / L * d; if (buildingAt(sx, sz) === 0) stallGeo(sx, sz, Math.atan2(-dx, -dz), srnd).forEach(g => nplGeo.push(levelB(g, TER.data ? terrainE(sx, sz) : 0))); } }
      const name = t['name:en'] || t.name; const k = poiKind(t); if (name && k) T.pois.push({ x, z, y: buildingAt(x, z) + 2.5, kind: k, name: name + (t.shop && t.shop !== 'yes' ? ' · ' + t.shop.replace(/_/g, ' ') : '') }); }
  }
  if (NP) { // famous places in this tile, and the old stone water taps (hiti / dhunge dhara)
    for (const L of LANDMARKS) { const [lx, lz] = toW(L.lon, L.lat), [ti, tj] = tileOf(lx, lz); if (ti !== T.i || tj !== T.j) continue; placeModel(T, L.n, lx, lz, L.ang || 0, L.h ? { h: L.h } : { w: L.w }); const r = L.r * .7, rg = [[lx - r, lz - r], [lx + r, lz - r], [lx + r, lz + r], [lx - r, lz + r]], b = { ring: rg, bb: [lx - r, lz - r, lx + r, lz + r], h: L.h || L.w * .8, base: 0, t: { name: L.name }, id: 'lm' + L.n, area: 4 * r * r }; gridAdd(W.bgrid, b.bb[0], b.bb[1], b.bb[2], b.bb[3], b); T.blds.push(b); T.pois.push({ x: lx, z: lz, y: (L.h || L.w * .8) + 3, kind: 'temple', name: L.name }); }
    for (const e of els) { if (e.type !== 'node') continue; const t = e.tags || {}; if (!/hiti|dhara|ढुङ्गे|हिटी/i.test((t.name || '') + ' ' + (t['name:en'] || '')) && !(t.amenity === 'drinking_water' && t.historic)) continue; const [x, z] = toW(e.lon, e.lat), [ti, tj] = tileOf(x, z); if (ti !== T.i || tj !== T.j || buildingAt(x, z) > 0) continue; placeModel(T, 'dhungedhara', x, z, hash(e.id) * Math.PI * 2, { w: 9 }); }
  }
  if (NP) { // market life: stalls scattered over the stone squares and along walking streets
    for (const ring of plazas) {
      let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const p of ring) { x0 = Math.min(x0, p[0]); z0 = Math.min(z0, p[1]); x1 = Math.max(x1, p[0]); z1 = Math.max(z1, p[1]); }
      const n = Math.min(24, (x1 - x0) * (z1 - z0) / 260);
      for (let i = 0; i < n; i++) { const x = x0 + srnd() * (x1 - x0), z = z0 + srnd() * (z1 - z0); if (!inPoly(x, z, ring) || buildingAt(x, z) > 0) continue; stallGeo(x, z, srnd() * Math.PI * 2, srnd).forEach(g => nplGeo.push(levelB(g, TER.data ? terrainE(x, z) : 0))); }
    }
    for (const s of T.segs) { const hw = s.way.t.highway; if (!/^(pedestrian|living_street)$/.test(hw) && !(hw === 'residential' && srnd() < .15)) continue; const L = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]); for (let d = 6; d < L - 4; d += 16) { if (srnd() > .35) continue; const ux = (s.b[0] - s.a[0]) / L, uz = (s.b[1] - s.a[1]) / L, side = srnd() < .5 ? 1 : -1, o = s.w / 2 + 1.2, x = s.a[0] + ux * d - uz * o * side, z = s.a[1] + uz * d + ux * o * side; if (buildingAt(x, z) > 0) continue; stallGeo(x, z, Math.atan2(uz * side, -ux * side), srnd).forEach(g => nplGeo.push(levelB(g, TER.data ? terrainE(x, z) : 0))); } }
  }
  if (NP) { // Kathmandu streets: concrete poles with a tangle of sagging wires, prayer flags across walking streets
    const wires = [], fl = [];
    for (const way of T.ways) {
      if (!/^(residential|tertiary|unclassified|secondary|living_street|primary)$/.test(way.t.highway)) continue;
      const P = way.P, side = hash(way.id) < .5 ? 1 : -1; let acc = 0, next = 6 + hash(way.id + 1) * 20, prev = null;
      for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!L) continue; const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
        while (next <= acc + L) { const t = next - acc, o = way.wd / 2 + .9, x = a[0] + ux * t - uz * o * side, z = a[1] + uz * t + ux * o * side; next += 30;
          if (buildingAt(x, z) > 0) { prev = null; continue; } const e = TER.data ? terrainE(x, z) : 0, pg = colGeo(new THREE.CylinderGeometry(.08, .12, 8, 6), '#a3a39c'); pg.translate(x, 4, z); nplGeo.push(levelB(pg, e));
          const cb = colGeo(new THREE.BoxGeometry(1.2, .08, .08), '#7d7d76'); cb.rotateY(-Math.atan2(uz, ux)); cb.translate(x, 7.4, z); nplGeo.push(levelB(cb, e));
          if (prev) { const nW = 3 + (hash(way.id + i) * 4 | 0); for (let k = 0; k < nW; k++) { const h = 7.5 - k * .32, dx = (k % 3 - 1) * .45 * -uz, dz = (k % 3 - 1) * .45 * ux; wireSag([prev[0] + dx, prev[1] + h, prev[2] + dz], [x + dx, e + h, z + dz], .02 + k * .006, wires); } }
          if (hash(way.id + i * 7 + next) < .45) LAMPS.push([x + uz * side * .6, z - ux * side * .6, 7.2]);
          prev = [x, e, z]; }
        acc += L; }
    }
    for (const s of T.segs) { if (!/^(pedestrian|living_street)$/.test(s.way.t.highway) || srnd() > .5) continue; const L = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]); if (L < 8) continue; const ux = (s.b[0] - s.a[0]) / L, uz = (s.b[1] - s.a[1]) / L, mx = (s.a[0] + s.b[0]) / 2, mz = (s.a[1] + s.b[1]) / 2, o = s.w / 2 + 2.5, e = TER.data ? terrainE(mx, mz) : 0; const g0 = []; flagString(mx + uz * o, 5.6, mz - ux * o, mx - uz * o, 5.6, mz + ux * o, .04, g0); g0.forEach(g => nplGeo.push(levelB(g, e))); }
    if (wires.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3)); const m = new THREE.LineBasicMaterial({ color: 0x1b1b1b }); m.userData.terr = true; T.group.add(new THREE.LineSegments(g, m)); }
  }
  if (NP && plazas.length) { NP_PLAZAS.push(...plazas); if (NP_PLAZAS.length > 300) NP_PLAZAS.splice(0, NP_PLAZAS.length - 300); }
  if (first) loadMsg('Placing roads, buildings and trees…', .92); await sleep(0);
  const add = (geos, mat, opts = {}) => {
    const buckets = new Map();
    for (const g of geos) { if (!g || !g.attributes.position.count) continue; const p = g.attributes.position; const key = Math.floor(p.getX(0) / 250) + ',' + Math.floor(p.getZ(0) / 250); let b = buckets.get(key); if (!b) buckets.set(key, b = []); b.push(g); }
    for (const list of buckets.values()) { const g = list.length === 1 ? list[0] : mergeGeometries(list, false); if (!g) continue; g.computeBoundingSphere(); const m = new THREE.Mesh(g, mat); m.receiveShadow = opts.rs !== false; m.castShadow = !!opts.cs; T.group.add(m); if (list.length > 1) list.forEach(x => x.dispose()); }
  };
  TEX.grass.repeat.set(1, 1);
  if (sat || TER.data) grassGeo.length = 0;
  if (sat) T.group.add(satMesh(sat, 0, 2));
  add(grassGeo, MAT.grass); add(waterGeo, MAT.water); add(sideGeo, MAT.side);
  // round joins where roads meet, and rounded road ends (no more square blocks); a kerb ring under each end
  const caps = [], kcaps = []; for (const u of nodeUse.values()) { if (u.n > 1 || u.end) { const c = new THREE.CircleGeometry(u.w / 2 * 1.02, 20); c.rotateX(-Math.PI / 2); c.translate(u.p[0], u.y + .002, u.p[1]); caps.push(c); } if (u.end && u.n === 1) { const k = new THREE.CircleGeometry(u.kw / 2, 20); k.rotateX(-Math.PI / 2); k.translate(u.p[0], u.y - .03, u.p[1]); kcaps.push(k); } }
  add(caps, MAT.road_plain); add(kcaps, MAT.kerb);
  for (let i = treePts.length - 1; i >= 0; i--) { const p = treePts[i], nr = nearestSeg(p[0], p[1]); if ((nr && nr.e < 1.8) || buildingAt(p[0], p[1]) > 0) treePts.splice(i, 1); }
  add(railGeo, new THREE.MeshStandardMaterial({ color: 0x6b5a4a, roughness: 1 }));
  for (const s in roadGeo) add(roadGeo[s], MAT['road_' + s]);
  add(bridgeGeo, MAT.concrete, { cs: true }); add(railGeoB, MAT.bridgeRail);
  for (const k in wallGeo) add(wallGeo[k], FACADE[k], { cs: true });
  addDoors(T, add);
  add(kerbGeo, MAT.kerb);
  add(roofGeo, MAT.roof, { cs: false });
  add(pitchGeo, MAT.pitch, { cs: true });
  add(plazaGeo, MAT.plaza); add(nplGeo, MAT.npl, { cs: true }); add(goldGeo, MAT.gold, { cs: true });
  if (roofSat.length) { // real rooftops: the satellite photo is laid on each flat roof
    const k = (sat.ex - sat.wx), q = (sat.sz - sat.nz);
    for (const g of roofSat) { const p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - sat.wx) / k, 1 - (p.getZ(i) - sat.nz) / q); }
    add(roofSat, new THREE.MeshStandardMaterial({ map: sat.tex, roughness: .9, metalness: 0, color: new THREE.Color().setScalar(SAT_TONE), envMapIntensity: .3 }), { cs: false });
  }
  // trees
  const tp = treePts.slice(0, S.gfx === 'high' ? 12000 : 5000);
  if (tp.length) {
    const trunkG = new THREE.CylinderGeometry(.18, .26, 3, 6); trunkG.translate(0, 1.5, 0);
    const cl = [[0, 4.9, 0, 2.1], [1.1, 4.3, .4, 1.5], [-1, 4.4, -.5, 1.6], [.3, 4.1, -1.1, 1.4], [-.4, 5.9, .3, 1.3]].map(([x, y, z, r]) => { const g = new THREE.IcosahedronGeometry(r, 1); g.translate(x, y, z); return g; });
    const crownG = mergeGeometries(cl.map(g => g.toNonIndexed ? g.toNonIndexed() : g), false) || new THREE.IcosahedronGeometry(2.4, 1); crownG.computeVertexNormals();
    const ti = new THREE.InstancedMesh(trunkG, MAT.trunk, tp.length), ci = new THREE.InstancedMesh(crownG, MAT.leaf, tp.length);
    const mm = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
    tp.forEach((p, i) => { const s = p[2]; q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6.28); mm.compose(new THREE.Vector3(p[0], 0, p[1]), q, new THREE.Vector3(s, s, s)); ti.setMatrixAt(i, mm); ci.setMatrixAt(i, mm); c.setHSL(.22 + rnd() * .1, .45 + rnd() * .2, .22 + rnd() * .12); ci.setColorAt(i, c); });
    ti.castShadow = ci.castShadow = true; T.group.add(ti, ci);
  }
  // forests, orchards and scrub: many light trees (round leafy ones and pointed pines)
  if (forestPts.length) {
    const cap = S.gfx === 'high' ? 9000 : 3500;
    for (let i = forestPts.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const tmp = forestPts[i]; forestPts[i] = forestPts[j]; forestPts[j] = tmp; }
    const fp = []; for (const p of forestPts) { if (fp.length >= cap) break; const nr = nearestSeg(p[0], p[1]); if ((nr && nr.e < 2.5) || buildingAt(p[0], p[1]) > 0) continue; fp.push(p); }
    const trunkG = new THREE.CylinderGeometry(.2, .3, 3, 5); trunkG.translate(0, 1.5, 0);
    const leafG = new THREE.IcosahedronGeometry(2.6, 0); leafG.scale(1, 1.15, 1); leafG.translate(0, 4.8, 0);
    const pineG = new THREE.ConeGeometry(2.1, 7, 7); pineG.translate(0, 5.6, 0);
    const kinds = [fp.filter(p => !p[3]), fp.filter(p => p[3])];
    const mm = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
    const ti = new THREE.InstancedMesh(trunkG, MAT.trunk, fp.length); let k = 0;
    kinds.forEach((list, pine) => {
      if (!list.length) return; const ci = new THREE.InstancedMesh(pine ? pineG : leafG, MAT.leaf, list.length);
      list.forEach((p, i) => { const s = p[2]; q.setFromAxisAngle(up, rnd() * 6.28); mm.compose(new THREE.Vector3(p[0], 0, p[1]), q, new THREE.Vector3(s, s * (.85 + rnd() * .4), s)); ti.setMatrixAt(k++, mm); ci.setMatrixAt(i, mm); if (pine) c.setHSL(.3 + rnd() * .05, .35 + rnd() * .15, .14 + rnd() * .06); else c.setHSL(.2 + rnd() * .1, .4 + rnd() * .2, .18 + rnd() * .1); ci.setColorAt(i, c); });
      ci.castShadow = S.gfx === 'high'; T.group.add(ci);
    });
    ti.castShadow = false; T.group.add(ti);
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
// keep a building level on sloping ground: its top is flat at (base height + h); its bottom follows the ground and dips a little into it
function levelB(g, eb) {
  if (!TER.data || !g) return g; const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), e = terrainE(x, z); p.setY(i, y > .01 ? Math.max(eb + y - e, y * .3) : y - .6 - Math.max(0, e - eb) * 0); }
  p.needsUpdate = true; return g;
}
function tagColor(v) { if (!v) return null; try { const c = new THREE.Color(); c.setStyle(String(v).trim().replace(/_/g, ''), THREE.SRGBColorSpace); return c.convertSRGBToLinear(); } catch (e) { return null; } }
// sloped roof: a fan from the middle of the house up to its ridge
function pitchRoof(ring, y, rh, color) {
  let cx = 0, cz = 0; ring.forEach(p => { cx += p[0]; cz += p[1]; }); cx /= ring.length; cz /= ring.length;
  const pos = [], uv = [], col = [];
  for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; pos.push(a[0], y, a[1], b[0], y, b[1], cx, y + rh, cz); uv.push(0, 0, 1, 0, .5, 1); for (let j = 0; j < 3; j++) col.push(color.r, color.g, color.b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals(); return g;
}
/* ================= NEPAL LOOK: Newari houses, pagoda temples, stupas, stone squares, street stalls ================= */
const NP_PLAZAS = [], LAMPS = []; // LAMPS: [x, z, height] of every street light, for real light pools at night
/* ---- real 3D models of Nepal's temples, stupas and statues (CC BY, credits in CREDITS.md) ---- */
const GL = new GLTFLoader(); { const d = new DRACOLoader(); d.setDecoderPath('vendor/draco/'); GL.setDRACOLoader(d); }
const MODEL = {}; // name -> promise of { scene, size }
function loadModel(n) {
  if (!MODEL[n]) MODEL[n] = GL.loadAsync('assets/nepal/' + n + '.glb').then(g => {
    const sc = g.scene;
    if (n === 'dharahara') { const kill = []; sc.traverse(o => { if (o.isMesh) { const b = new THREE.Box3().setFromObject(o), z = b.getSize(new THREE.Vector3()); if (z.x > 60 && z.y < 3) kill.push(o); } }); kill.forEach(o => o.parent.remove(o)); }
    sc.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.userData.terr = true; m.userData.abs = true; if (m.map) m.map.anisotropy = 8; }); } });
    sc.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(sc), c = b.getCenter(new THREE.Vector3());
    const wrap = new THREE.Group(); sc.position.set(-c.x, -b.min.y, -c.z); wrap.add(sc);
    return { scene: wrap, size: b.getSize(new THREE.Vector3()) };
  }).catch(e => { console.warn('model', n, e); return null; });
  return MODEL[n];
}
// famous places: the real model goes exactly where the place is, and the map's plain building there is left out
const LANDMARKS = [
  { n: 'kasthamandap', name: 'Kasthamandap', lat: 27.70427, lon: 85.30624, w: 20, r: 13 },
  { n: 'swayambhu', name: 'Swayambhu Stupa', lat: 27.71492, lon: 85.29044, w: 32, r: 18 },
  { n: 'boudha', name: 'Boudhanath Stupa', lat: 27.72149, lon: 85.36203, w: 96, r: 50 },
  { n: 'dharahara', name: 'Dharahara', lat: 27.70057, lon: 85.31206, h: 72, r: 12 },
  { n: 'kalabhairav', name: 'Kal Bhairav', lat: 27.70468, lon: 85.30742, h: 3.7, r: 3, ang: Math.PI / 2 }
];
function landmarkAt(x, z) { for (const L of LANDMARKS) { const [lx, lz] = toW(L.lon, L.lat); if (Math.hypot(x - lx, z - lz) < L.r) return L; } return null; }
// put a model into a tile once it has loaded: fitted to a width or a height, turned, standing level on the ground
function placeModel(T, n, x, z, ang, fit) {
  loadModel(n).then(M => {
    if (!M || !T.group || !TILES.has(T.key)) return;
    const o = M.scene.clone(true), s = fit.h ? fit.h / M.size.y : fit.w / Math.max(M.size.x, M.size.z);
    o.scale.setScalar(s); o.rotation.y = ang || 0; o.position.set(x, (TER.data ? terrainE(x, z) : 0) - .05, z); T.group.add(o);
  });
}
const inNepal = () => O[1] > 26.2 && O[1] < 30.6 && O[0] > 79.9 && O[0] < 88.3;
const NPL_TINTS = ['#ffffff', '#f6d9cf', '#f3e4b0', '#d7e5f0', '#dcebd0', '#f7dcc0', '#efe7f5', '#fbf3e4'];
const lin = h => new THREE.Color(h).convertSRGBToLinear();
// every part gets its own colour so a whole temple or stall is one merged mesh
function colGeo(g, hex) { g = g.index ? g.toNonIndexed() : g; const c = lin(hex), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; }
const square = (w, h, top = w) => { const g = new THREE.CylinderGeometry(top * Math.SQRT2, w * Math.SQRT2, h, 4, 1); g.rotateY(Math.PI / 4); return g; };
function templeType(t) {
  const n = ((t.name || '') + ' ' + (t['name:en'] || '')).toLowerCase(), b = t.building || '', rel = t.religion || '';
  if (/stupa|chaitya|chorten/.test(b + ' ' + n) || t['tower:type'] === 'stupa' || /boudha|swayambh/.test(n)) return 'stupa';
  if (/mosque|church|cathedral|chapel|gurudwara/.test(b + ' ' + n) || /muslim|christian|jewish|sikh/.test(rel)) return null;
  const np = inNepal() || /hindu|buddhist/.test(rel);
  if (!np) return null;
  if (/temple|shrine|pagoda/.test(b) || t.amenity === 'place_of_worship' || /mandir|temple|dega|dewal|deval|bhairav|ganesh|narayan|mahadev|shiva|krishna|bhagwati|devi\b|nyatapola/.test(n)) return 'pagoda';
  return null;
}
// a Nepali pagoda: stepped brick plinth, then tiers of wide tiled roofs getting smaller, a gold pinnacle on top
function pagodaGeo(cx, cz, s, ang, name, seed) {
  const parts = [], gold = [], nm = (name || '').toLowerCase(), r = seed;
  const steps = /nyatapola/.test(nm) ? 5 : s > 10 ? 3 : s > 6 ? 2 : 1, tiers = /nyatapola/.test(nm) ? 5 : s > 9 ? 3 : 2;
  let y = 0, w = s / 2;
  for (let i = 0; i < steps; i++) { const h = Math.min(1.1, .1 * s); const g = colGeo(square(w, h), i % 2 ? '#8c3f2a' : '#9b4a32'); g.translate(0, y + h / 2, 0); parts.push(g); y += h; w *= steps > 2 ? .86 : .9; }
  let body = w * .62; const roofC = r < .3 ? '#a87a2c' : '#3e2f27', goldRoof = r < .3;
  for (let i = 0; i < tiers; i++) {
    const bh = (i === 0 ? 2.6 : 1.7) * Math.max(.6, s / 10), b = colGeo(new THREE.BoxGeometry(body * 2, bh, body * 2), i === 0 ? '#8e3c28' : '#7b3423'); b.translate(0, y + bh / 2, 0); parts.push(b);
    // carved wooden band under each roof
    const band = colGeo(new THREE.BoxGeometry(body * 2 + .12, bh * .18, body * 2 + .12), '#3b2416'); band.translate(0, y + bh * .9, 0); parts.push(band); y += bh;
    const eave = body * (i === 0 ? 1.75 : 1.6), rh = eave * .55, top = body * .7, roof = colGeo(square(eave, rh, top), roofC); roof.translate(0, y - rh * .25 + rh / 2, 0); (goldRoof ? gold : parts).push(roof);
    y += rh * .75; body *= .72;
  }
  const cap = colGeo(new THREE.ConeGeometry(body * 1.2, body * 1.1, 4), roofC); cap.rotateY(Math.PI / 4); cap.translate(0, y + body * .55, 0); (goldRoof ? gold : parts).push(cap); y += body * 1.1;
  const ga = colGeo(new THREE.CylinderGeometry(.05, body * .35, body * 1.4 + .6, 8), '#d6a93c'); ga.translate(0, y + (body * 1.4 + .6) / 2, 0); gold.push(ga);
  const bl = colGeo(new THREE.SphereGeometry(body * .22 + .12, 8, 6), '#e2b84a'); bl.translate(0, y + body * .6, 0); gold.push(bl);
  for (const g of [...parts, ...gold]) { g.rotateY(ang); g.translate(cx, 0, cz); }
  return { parts, gold, h: y + body * 1.4 + .6 };
}
// a stupa: white stepped base, white dome, gold square tower with the Buddha's eyes, gold spire of 13 rings
function stupaGeo(cx, cz, R) {
  const parts = [], gold = []; let y = 0, w = R;
  for (let i = 0; i < 3; i++) { const h = R * .07; const g = colGeo(square(w, h), '#efebe2'); g.translate(0, y + h / 2, 0); parts.push(g); y += h; w *= .86; }
  const dr = w * .78, dome = colGeo(new THREE.SphereGeometry(dr, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), '#f6f4ee'); dome.scale(1, .82, 1); dome.translate(0, y, 0); parts.push(dome); y += dr * .82 - dr * .03;
  const hs = dr * .2, hm = colGeo(new THREE.BoxGeometry(hs * 2, hs * 1.6, hs * 2), '#d4a73a'); hm.translate(0, y + hs * .8, 0); gold.push(hm);
  // eyes painted on all four sides
  for (let k = 0; k < 4; k++) for (const sx of [-.45, .45]) { const e = colGeo(new THREE.BoxGeometry(hs * .45, hs * .18, .05), '#1d2a44'); e.translate(sx * hs, y + hs * .9, hs + .03); e.rotateY(k * Math.PI / 2); e.translate(0, 0, 0); parts.push(e); }
  y += hs * 1.6;
  const sp = colGeo(new THREE.CylinderGeometry(hs * .2, hs * .95, dr * .85, 12, 13), '#cf9f33'); sp.translate(0, y + dr * .425, 0); gold.push(sp); y += dr * .85;
  const um = colGeo(new THREE.ConeGeometry(hs * .55, hs * .35, 12), '#e0b445'); um.translate(0, y + hs * .17, 0); gold.push(um); y += hs * .35;
  const tp = colGeo(new THREE.SphereGeometry(hs * .14, 8, 6), '#f0c85a'); tp.translate(0, y + hs * .1, 0); gold.push(tp);
  for (const g of [...parts, ...gold]) g.translate(cx, 0, cz);
  return { parts, gold, h: y };
}
// a street stall: wooden table with goods and a bright umbrella
const STALL_C = ['#d9442b', '#2b6cd9', '#f2b134', '#2fa36b', '#e86aa6', '#f4f1ea', '#8a3fbf', '#ff7a1a'];
const GOODS_C = ['#e8c547', '#c0392b', '#2e86de', '#27ae60', '#f39c12', '#ecf0f1', '#8e44ad', '#d35400', '#6d4c41'];
function stallGeo(x, z, ang, rnd) {
  const out = [];
  const tb = colGeo(new THREE.BoxGeometry(1.8, .75, 1), '#6b4a2e'); tb.translate(0, .375, 0); out.push(tb);
  for (let i = 0; i < 4; i++) { const gw = .3 + rnd() * .2, gh = .12 + rnd() * .25, g = colGeo(new THREE.BoxGeometry(gw, gh, .35 + rnd() * .3), GOODS_C[Math.floor(rnd() * GOODS_C.length)]); g.translate(-.7 + i * .45, .75 + gh / 2, (rnd() - .5) * .3); out.push(g); }
  const pole = colGeo(new THREE.CylinderGeometry(.03, .03, 2.3, 5), '#3a3a3a'); pole.translate(0, 1.15, -.35); out.push(pole);
  const um = colGeo(new THREE.ConeGeometry(1.45, .5, 10, 1, true), STALL_C[Math.floor(rnd() * STALL_C.length)]); um.translate(0, 2.35, -.35); out.push(um);
  for (const g of out) { g.rotateY(ang); g.translate(x, 0, z); }
  return out;
}
// a string of prayer flags (blue, white, red, green, yellow) hanging between two points
const FLAG_C = ['#1e5bc6', '#f4f4f0', '#d32f2f', '#2e9e4f', '#f6c32c'];
function flagString(x1, y1, z1, x2, y2, z2, sagK, out) {
  const L = Math.hypot(x2 - x1, z2 - z1, y2 - y1), n = Math.min(120, Math.floor(L / .45)), ang = Math.atan2(x2 - x1, z2 - z1);
  for (let i = 1; i < n; i++) { const s = i / n, x = x1 + (x2 - x1) * s, z = z1 + (z2 - z1) * s, y = y1 + (y2 - y1) * s - sagK * L * 4 * s * (1 - s); const q = colGeo(new THREE.PlaneGeometry(.24, .3), FLAG_C[i % 5]); q.rotateY(ang + Math.PI / 2); q.translate(x, y - .16, z); out.push(q); }
}
// sagging wire as line pieces (absolute heights)
function wireSag(a, b, sagK, out) { const L = Math.hypot(b[0] - a[0], b[2] - a[2]), n = 8; let p = a; for (let i = 1; i <= n; i++) { const s = i / n, q = [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s - sagK * L * 4 * s * (1 - s), a[2] + (b[2] - a[2]) * s]; out.push(...p, ...q); p = q; } }
function ringInfo(ring) {
  let cx = 0, cz = 0; ring.forEach(p => { cx += p[0]; cz += p[1]; }); cx /= ring.length; cz /= ring.length;
  let best = 0, ang = 0; for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > best) { best = L; ang = -Math.atan2(b[1] - a[1], b[0] - a[0]); } }
  return { cx, cz, ang };
}
// the same footprint pushed outwards, for roof eaves that hang over the walls
function grow(ring, d) { const { cx, cz } = ringInfo(ring); return ring.map(([x, z]) => { const dx = x - cx, dz = z - cz, L = Math.hypot(dx, dz) || 1; return [cx + dx * (L + d) / L, cz + dz * (L + d) / L]; }); }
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
// what kind of land is here: forest, farm (fields), orchard, scrub, water, wet, meadow, or null for open ground
const LAND_KIND = t => { const l = t.landuse, n = t.natural; if (l === 'forest' || n === 'wood') return 'forest'; if (/^(orchard|vineyard|plant_nursery)$/.test(l)) return 'orchard'; if (l === 'farmland' || l === 'allotments') return 'farm'; if (n === 'scrub' || n === 'heath') return 'scrub'; if (n === 'water' || t.water || l === 'reservoir' || l === 'basin') return 'water'; if (n === 'wetland') return 'wet'; if (l === 'meadow' || l === 'grass' || n === 'grassland') return 'meadow'; return null; };
const NO_CAR = { forest: 'forest', orchard: 'orchard', farm: 'farm fields', scrub: 'bushes', water: 'water', wet: 'wetland' };
function landAt(x, z) { const l = W.lgrid && W.lgrid.get(Math.floor(x / GC) + ',' + Math.floor(z / GC)); if (!l) return null; let best = null; for (const a of l) { if (x < a.bb[0] || x > a.bb[2] || z < a.bb[1] || z > a.bb[3]) continue; if (inPoly(x, z, a.ring) && (!best || NO_CAR[a.kind])) best = a.kind; } return best; }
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
  const hl = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3d6, emissiveIntensity: /day|golden/.test(S.time) ? .25 : 3 }); HL.push(hl);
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
    if (S.walk && Math.hypot(x - S.pos.x, z - S.pos.z) < 9) target = 0;
    const pd = near(S.pos.x, S.pos.z, 18); if (pd != null) { target = Math.min(target, Math.max(0, (pd - 5) * .9)); if (pd < 8 && Math.abs(S.speed) < 1 && (a.honk -= dt) < 0) { a.honk = 6; beep(380, .25); } }
    a.v += Math.max(-9 * dt, Math.min(2.6 * dt, target - a.v));
    a.s += a.v * dt;
    if (a.s >= a.e.len) { a.wait = 0; if (!aiNext(a)) { scene.remove(a.mesh); AI.splice(i, 1); continue; } }
    const [nx, nz, ny] = aiPos(a); const lane = (a.e.way.oneway ? 0 : Math.min(a.e.way.wd / 4, 2.2)) * (S.leftHand ? -1 : 1);
    a.mesh.position.set(nx - fz * lane, ny + .14, nz + fx * lane); a.mesh.rotation.order = 'YXZ'; { const pf = terrainE(nx + fx * 1.4, nz + fz * 1.4), pb = terrainE(nx - fx * 1.4, nz - fz * 1.4); a.mesh.rotation.x = a.e.way.isB ? 0 : Math.atan2(pf - pb, 2.8); }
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
addEventListener('keydown', e => { audio(); if (KM[e.code]) { S.keys[KM[e.code]] = true; e.preventDefault(); } if (e.code === 'KeyR') resetToRoad(); if (e.code === 'KeyC') $('bCam').click(); if (e.code === 'KeyH') horn(); if (e.code === 'KeyF' || e.code === 'KeyE') toggleWalk(); if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') S.keys.run = true; if (e.code === 'KeyL') $('bLabels').click(); if (e.code === 'KeyM') MUSIC.toggle(); if (e.code === 'KeyN') namaste(); if (e.code === 'KeyT') $('bTime').click(); });
addEventListener('keyup', e => { if (KM[e.code]) S.keys[KM[e.code]] = false; if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') S.keys.run = false; });
document.querySelectorAll('#touch button').forEach(b => { const k = b.dataset.k; b.addEventListener('pointerdown', e => { audio(); S.keys[k] = true; b.setPointerCapture(e.pointerId); }); ['pointerup', 'pointercancel', 'pointerleave'].forEach(v => b.addEventListener(v, () => S.keys[k] = false)); });
function horn() { hornReact(); if (S.veh === 'car') { beep(330, .35); beep(415, .35); } else { beep(1800, .12); setTimeout(() => beep(1800, .25), 150); } }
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
  if (Math.abs(S.speed) > .05 && S.y - terrainE(S.pos.x, S.pos.z) < 1) {
    const nrN = nearestSeg(nx, nz);
    if (!(nrN && nrN.e < 1)) {
      const here = landAt(S.pos.x, S.pos.z), there = landAt(nx, nz);
      if (there && NO_CAR[there]) {
        if (S.veh === 'car' && !(here && NO_CAR[here])) { // a kerb you can't drive over: the car stops at the road side
          if (Math.abs(S.speed) > 9) { camShake = .25; beep(120, .12); }
          S.speed = Math.abs(S.speed) > 2 ? -S.speed * .15 : 0;
          if (!S.landWarnT || performance.now() - S.landWarnT > 4000) { S.landWarnT = performance.now(); tip(`Cars can't drive into the ${NO_CAR[there]}. Stay on the road (or press F and walk).`, 2600); }
          return;
        }
        const lim = (S.veh === 'car' ? .15 : .3) * v.max; if (Math.abs(S.speed) > lim) S.speed -= Math.sign(S.speed) * Math.min(Math.abs(S.speed) - lim, 20 * dt);
      }
    }
  }
  S.pos.x = nx; S.pos.z = nz;
  if (player && !S.walk) S.speed -= 9.8 * Math.sin(player.rotation.x) * dt * .7; // hills slow you down or speed you up
  const gh = heightAt(S.pos.x, S.pos.z, S.y); S.y = Math.abs(gh - S.y) > 3 ? S.y + (gh - S.y) * Math.min(1, dt * 10) : gh;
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
  if (INSIDE) { camPos.x = Math.max(S.inX - INSIDE.W / 2 + .3, Math.min(S.inX + INSIDE.W / 2 - .3, camPos.x)); camPos.z = Math.max(S.inZ - INSIDE.D / 2 + .3, Math.min(S.inZ + INSIDE.D / 2 - .3, camPos.z)); camPos.y = Math.min(S.inY + 2.9, camPos.y); }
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
  if (INSIDE) return;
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
  W.lgrid = new Map(); for (const T of TILES.values()) if (T.state === 'ready') for (const l of T.lands) gridAdd(W.lgrid, l.bb[0], l.bb[1], l.bb[2], l.bb[3], l);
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
  const T = { key, i, j, state: 'loading', group: new THREE.Group(), segs: [], blds: [], lands: [], signals: [], pois: [], ways: [], owned: [], tries: 0 };
  TILES.set(key, T);
  const x0 = i * TILE - TILE / 2, z0 = j * TILE - TILE / 2, [we, no] = toLL(x0, z0), [ea, so] = toLL(x0 + TILE, z0 + TILE);
  try {
    const data = await fetchOverpass(tileQuery(so.toFixed(6), we.toFixed(6), no.toFixed(6), ea.toFixed(6)), first ? n => loadMsg(`Downloading real streets and buildings… ${(n / 1048576).toFixed(1)} MB`, Math.min(.5, .05 + n / 8e6)) : null);
    if (!TILES.has(key)) return T; // unloaded meanwhile
    let sat = null;
    if (S.photo) { if (first) loadMsg('Downloading the real satellite photo…', .5); sat = await satPlane(0, 0, 0, 17, 0, first ? f => loadMsg('Downloading the real satellite photo… ' + Math.round(f * 100) + '%', .5 + f * .05) : null, [we, so, ea, no]); }
    if (!TILES.has(key)) return T;
    if (first) loadMsg('Reading the real hills and valleys…', .55);
    await ensureTerrain(i * TILE, j * TILE); updateFarSat();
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
  O = [lon, lat]; resetTerrain(); clearLife();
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
  if (S.timeMode === 'real' && !/day|golden/.test(S.time)) setTimeout(() => tip(S.time === 'night' ? 'It is night here right now, so you drive in the dark (real time). Change it in Settings.' : 'The sun is low here right now (real time).', 4000), 4500);
  if (S.leftHand) tip('Here traffic drives on the LEFT side of the road.', 4000);
  store.set('last', { lat, lon });
}
async function waitTile(x, z, ms) { const t0 = performance.now(); while (!tileReadyAt(x, z) && performance.now() - t0 < ms) await sleep(200); }

/* ================= ON FOOT: get out of the car or cycle and walk ================= */
S.walk = false; S.char = store.get('char', 'male'); let parked = null;
function myLook() { let l = store.get('look', null); if (!l) { l = { skin: pick(SKINS), hair: pick(HAIRS), top: pick(['#1565c0', '#c62828', '#2e7d32', '#212121', '#6a1b9a', '#ef6c00']), bottom: pick(['#263238', '#1a237e', '#3e2723']) }; store.set('look', l); } return l; }
// ---- people: original stylised-realistic characters (body shape, face, hair and clothes by role) ----
const HG = {}; // shared geometries
function hgeo() {
  if (HG.ready) return HG; HG.ready = true;
  const lathe = (pts, seg = 18) => new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), seg);
  HG.torsoM = lathe([[0, 0], [.16, 0], [.17, .08], [.165, .22], [.19, .42], [.21, .52], [.19, .6], [.08, .64], [0, .64]]);
  HG.torsoF = lathe([[0, 0], [.17, 0], [.18, .06], [.14, .22], [.165, .36], [.175, .44], [.16, .56], [.07, .62], [0, .62]]);
  HG.hips = lathe([[0, 0], [.15, 0], [.18, .1], [.16, .2], [0, .2]]);
  HG.thigh = new THREE.CylinderGeometry(.078, .062, .44, 10); HG.thigh.translate(0, -.22, 0);
  HG.shin = new THREE.CylinderGeometry(.058, .045, .44, 10); HG.shin.translate(0, -.22, 0);
  HG.upper = new THREE.CylinderGeometry(.05, .042, .3, 10); HG.upper.translate(0, -.15, 0);
  HG.fore = new THREE.CylinderGeometry(.04, .033, .28, 10); HG.fore.translate(0, -.14, 0);
  HG.hand = new THREE.SphereGeometry(.045, 10, 8); HG.hand.scale(.8, 1.2, .6);
  HG.shoe = new THREE.BoxGeometry(.11, .08, .28); HG.shoe.translate(0, -.04, -.06);
  HG.head = new THREE.SphereGeometry(.115, 24, 18); HG.head.scale(.92, 1.12, 1);
  HG.neck = new THREE.CylinderGeometry(.05, .055, .1, 10);
  HG.hairS = new THREE.SphereGeometry(.123, 22, 14, 0, Math.PI * 2, 0, Math.PI * .56); HG.hairS.scale(.95, 1.1, 1.05);
  HG.hairL = new THREE.CylinderGeometry(.105, .135, .4, 16, 1, true, Math.PI * 1.32, Math.PI * 1.36);
  HG.bun = new THREE.SphereGeometry(.06, 10, 8);
  HG.skirt = lathe([[.17, .2], [.2, .1], [.27, -.25], [0, -.25]], 18);
  HG.belt = new THREE.CylinderGeometry(.163, .163, .045, 18); HG.thumb = new THREE.SphereGeometry(.018, 6, 5); HG.thumb.scale(1, 1.8, 1);
  HG.cap = new THREE.CylinderGeometry(.11, .13, .2, 14); HG.bag = new THREE.BoxGeometry(.26, .32, .12); HG.apron = new THREE.BoxGeometry(.32, .5, .02);
  HG.nose = new THREE.ConeGeometry(.018, .05, 6); HG.nose.rotateX(-Math.PI / 2);
  HG.ear = new THREE.SphereGeometry(.025, 8, 6); HG.ear.scale(.5, 1, .8);
  return HG;
}
const SKINS = ['#f1c7a3', '#e0ac7e', '#c68a5b', '#a8714a', '#8d5a3b', '#6b4329'], HAIRS = ['#1b1310', '#2b1d14', '#3d2817', '#5a3b22', '#151515', '#7a5a3a'];
const faceCache = new Map();
function faceTex(skin, f, smile) {
  const key = skin + f + smile; if (faceCache.has(key)) return faceCache.get(key);
  const W = 512, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  g.fillStyle = skin; g.fillRect(0, 0, W, H);
  const cx = W * .75, eY = 118, k = 2; // the face looks along -z (u = .75 on the head sphere)
  const sh = g.createRadialGradient(cx, 140, 20, cx, 140, 130); sh.addColorStop(0, 'rgba(255,240,230,.10)'); sh.addColorStop(1, 'rgba(60,30,20,.22)'); g.fillStyle = sh; g.fillRect(0, 0, W, H);
  for (const sd of [-1, 1]) {
    const x = cx + sd * 23;
    g.fillStyle = 'rgba(80,40,30,.18)'; g.beginPath(); g.ellipse(x, eY - 2, 15, 9, 0, 0, 7); g.fill(); // eye socket shade
    g.fillStyle = '#fbfaf7'; g.beginPath(); g.ellipse(x, eY, 11.5, 6.4, 0, 0, 7); g.fill();
    g.fillStyle = pick(['#4a2c17', '#2d1b0e', '#3b4f2a', '#2b3f5c']); g.beginPath(); g.arc(x + sd * .5, eY + .5, 5.6, 0, 7); g.fill();
    g.fillStyle = '#080808'; g.beginPath(); g.arc(x + sd * .5, eY + .5, 2.6, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(x - 1.8, eY - 1.8, 1.4, 0, 7); g.fill();
    g.strokeStyle = '#1a0f0a'; g.lineWidth = f ? 2.6 : 1.8; g.beginPath(); g.ellipse(x, eY, 11.8, 6.6, 0, Math.PI * 1.05, Math.PI * 1.95); g.stroke(); // upper lid / lashes
    g.strokeStyle = 'rgba(60,30,20,.35)'; g.lineWidth = 1; g.beginPath(); g.ellipse(x, eY + 1, 11, 6, 0, Math.PI * .1, Math.PI * .9); g.stroke();
    g.strokeStyle = f ? '#24150d' : '#1c120b'; g.lineWidth = f ? 3.2 : 5; g.lineCap = 'round'; g.beginPath(); g.moveTo(x - sd * 13, eY - 13); g.quadraticCurveTo(x, eY - 20 - (f ? 2 : 0), x + sd * 14, eY - 14); g.stroke();
    if (f) { g.fillStyle = 'rgba(230,110,110,.16)'; g.beginPath(); g.arc(x + sd * 6, eY + 30, 13, 0, 7); g.fill(); }
  }
  // nose: bridge shading, tip and nostrils
  g.strokeStyle = 'rgba(70,35,25,.25)'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx - 5, eY + 4); g.lineTo(cx - 7, eY + 30); g.stroke();
  g.fillStyle = 'rgba(70,35,25,.35)'; g.beginPath(); g.ellipse(cx - 6, eY + 36, 3.4, 2, .3, 0, 7); g.fill(); g.beginPath(); g.ellipse(cx + 6, eY + 36, 3.4, 2, -.3, 0, 7); g.fill();
  // lips
  const lip = f ? '#b4475a' : '#8e4c3f'; g.fillStyle = lip; g.beginPath(); g.moveTo(cx - 15, eY + 52); g.quadraticCurveTo(cx - 6, eY + 45, cx, eY + 48); g.quadraticCurveTo(cx + 6, eY + 45, cx + 15, eY + 52); g.quadraticCurveTo(cx, eY + (smile ? 62 : 58), cx - 15, eY + 52); g.fill();
  g.strokeStyle = 'rgba(40,15,10,.55)'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(cx - 15, eY + 52); g.quadraticCurveTo(cx, eY + (smile ? 56 : 53), cx + 15, eY + 52); g.stroke();
  if (!f && Math.random() < .45) { g.fillStyle = 'rgba(25,15,10,.38)'; g.beginPath(); g.moveTo(cx - 34, eY + 30); g.quadraticCurveTo(cx, eY + 95, cx + 34, eY + 30); g.quadraticCurveTo(cx, eY + 70, cx - 34, eY + 30); g.fill(); g.fillRect(cx - 14, eY + 42, 28, 4); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; faceCache.set(key, t); return t;
}
// shirt with a collar, buttons and a pocket on the FRONT, so you can always tell front from back
const shirtCache = new Map();
function shirtTex(color, f, role) {
  const key = color + f + role; if (shirtCache.has(key)) return shirtCache.get(key);
  const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d');
  g.fillStyle = color; g.fillRect(0, 0, 256, 128);
  const sh = g.createLinearGradient(0, 0, 256, 0); sh.addColorStop(0, 'rgba(0,0,0,.25)'); sh.addColorStop(.5, 'rgba(255,255,255,.08)'); sh.addColorStop(1, 'rgba(0,0,0,.25)'); g.fillStyle = sh; g.fillRect(0, 0, 256, 128);
  const fx = 128; // front of the lathe (u = .5)
  g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.moveTo(fx - 16, 0); g.lineTo(fx, 22); g.lineTo(fx + 16, 0); g.fill(); // neckline
  if (role !== 'cook') { g.fillStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.moveTo(fx - 18, 0); g.lineTo(fx - 4, 16); g.lineTo(fx - 22, 10); g.fill(); g.beginPath(); g.moveTo(fx + 18, 0); g.lineTo(fx + 4, 16); g.lineTo(fx + 22, 10); g.fill(); }
  g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(fx, 22); g.lineTo(fx, 128); g.stroke();
  g.fillStyle = 'rgba(255,255,255,.75)'; for (let y = 34; y < 120; y += 20) { g.beginPath(); g.arc(fx + 3, y, 2, 0, 7); g.fill(); }
  if (!f) { g.strokeStyle = 'rgba(0,0,0,.25)'; g.strokeRect(fx - 30, 36, 16, 18); }
  if (role === 'student') { g.fillStyle = '#1a237e'; g.fillRect(fx + 14, 36, 12, 14); g.fillStyle = '#fdd835'; g.fillRect(fx + 17, 39, 6, 6); }
  g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(0, 0, 256, 4); // shoulder seam
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; shirtCache.set(key, t); return t;
}
const OUTFITS = {
  walker: f => inNepal() ? npOutfit(f) : ({ top: pick(f ? ['#c2185b', '#7b1fa2', '#00897b', '#f9a825', '#e64a19', '#5d4037'] : ['#1565c0', '#2e7d32', '#455a64', '#6d4c41', '#b71c1c', '#f5f5f5']), bottom: pick(f ? ['#283593', '#4a148c', '#37474f', '#880e4f'] : ['#263238', '#3e2723', '#1a237e', '#424242', '#5d4037']) }),
  vendor: f => ({ top: pick(['#ef6c00', '#00838f', '#6a1b9a', '#558b2f']), bottom: '#3e2723', apron: '#8d6e63' }),
  cook: f => ({ top: '#fafafa', bottom: '#424242', apron: '#eeeeee', cap: 'chef' }),
  student: f => ({ top: '#f5f7fa', bottom: '#1a237e', bag: pick(['#c62828', '#1565c0', '#2e7d32', '#f9a825']) }),
  teacher: f => ({ top: f ? '#ad1457' : '#37474f', bottom: f ? '#311b92' : '#212121' })
};
function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
const HM = new Map(); function hmat(c, r = .8) { const k = c + r; if (!HM.has(k)) HM.set(k, new THREE.MeshStandardMaterial({ color: c, roughness: r })); return HM.get(k); }
function makeHuman(gender, role = 'walker', opt = {}) {
  const G = hgeo(), g = new THREE.Group(), f = gender === 'female', P = {}, o = { ...OUTFITS[role](f), ...opt }; if (opt.top) { delete o.monk; delete o.cap; delete o.shawl; }
  const kid = role === 'student', sc = kid ? .82 : 1;
  const skinC = opt.skin || pick(SKINS), skin = hmat(skinC, .65), top = hmat(o.top, .85), bottom = hmat(o.bottom, .85), shoe = hmat('#1c1c1c', .5), hairM = hmat(opt.hair || pick(HAIRS), .9);
  const body = new THREE.Group(); body.scale.setScalar(sc); g.add(body); P.body = body;
  const hips = new THREE.Mesh(G.hips, bottom); hips.position.y = .9; body.add(hips);
  const torso = new THREE.Mesh(f ? G.torsoF : G.torsoM, new THREE.MeshStandardMaterial({ map: shirtTex(o.top, f, role), roughness: .85 })); torso.position.y = 1.0; torso.castShadow = true; body.add(torso); P.torso = torso;
  for (const sd of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(sd * .095, .95, 0); body.add(hip);
    const th = new THREE.Mesh(G.thigh, bottom); th.castShadow = true; hip.add(th);
    const knee = new THREE.Group(); knee.position.y = -.44; hip.add(knee); knee.add(new THREE.Mesh(G.shin, f && o.skirtLong !== false && role !== 'student' ? skin : bottom));
    const sh = new THREE.Mesh(G.shoe, shoe); sh.position.y = -.44; knee.add(sh);
    P[sd < 0 ? 'legL' : 'legR'] = hip; P[sd < 0 ? 'kneeL' : 'kneeR'] = knee;
    const shd = new THREE.Group(); shd.position.set(sd * (f ? .2 : .235), 1.56, 0); body.add(shd);
    shd.add(new THREE.Mesh(G.upper, top)); const el = new THREE.Group(); el.position.y = -.3; shd.add(el); el.add(new THREE.Mesh(G.fore, role === 'cook' || role === 'student' ? skin : top)); const hd = new THREE.Mesh(G.hand, skin); hd.position.y = -.3; el.add(hd); const thb = new THREE.Mesh(G.thumb, skin); thb.position.set(-sd * .03, -.28, -.025); thb.rotation.z = sd * .5; el.add(thb);
    shd.rotation.z = sd * .06; P[sd < 0 ? 'armL' : 'armR'] = shd; P[sd < 0 ? 'elbL' : 'elbR'] = el;
  }
  if (f) { const sk = new THREE.Mesh(G.skirt, bottom); sk.position.y = .95; body.add(sk); } else { const belt = new THREE.Mesh(G.belt, hmat('#2b1d14', .5)); belt.position.y = 1.0; body.add(belt); const buckle = new THREE.Mesh(new THREE.BoxGeometry(.06, .04, .02), hmat('#c9a227', .3)); buckle.position.set(0, 1.0, -.165); body.add(buckle); }
  const neck = new THREE.Mesh(G.neck, skin); neck.position.y = 1.66; body.add(neck);
  const headG = new THREE.Group(); headG.position.y = 1.8; body.add(headG); P.head = headG;
  const head = new THREE.Mesh(G.head, new THREE.MeshStandardMaterial({ map: faceTex(skinC, f, Math.random() < .5), roughness: .6 })); head.castShadow = true; headG.add(head);
  const nose = new THREE.Mesh(G.nose, skin); nose.position.set(0, -.012, -.112); headG.add(nose);
  for (const sd of [-1, 1]) { const e = new THREE.Mesh(G.ear, skin); e.position.set(sd * .105, 0, 0); headG.add(e); }
  if (o.cap === 'chef') { const c = new THREE.Mesh(G.cap, hmat('#ffffff', .7)); c.position.y = .16; headG.add(c); }
  else { const h = new THREE.Mesh(G.hairS, hairM); h.position.y = .012; h.rotation.x = .42; headG.add(h); if (f) { if (Math.random() < .6) { const l = new THREE.Mesh(G.hairL, hairM); l.material = hairM; l.position.set(0, -.12, .02); headG.add(l); } else { const b = new THREE.Mesh(G.bun, hairM); b.position.set(0, .06, .11); headG.add(b); } } }
  if (o.apron) { const a = new THREE.Mesh(G.apron, hmat(o.apron, .9)); a.position.set(0, 1.08, -.175); body.add(a); }
  if (o.bag) { const b = new THREE.Mesh(G.bag, hmat(o.bag, .7)); b.position.set(0, 1.3, .2); body.add(b); }
  g.add(shadowBlob(.7, .7)); g.parts = P; g.userData.role = role; if (o.cap === 'topi' || o.monk || o.shawl) dressNepali(g, o); return g;
}
function poseWalk(P, ph, amt) {
  const a = Math.sin(ph) * amt; P.legL.rotation.x = a; P.legR.rotation.x = -a;
  P.kneeL.rotation.x = -Math.max(0, Math.sin(ph + 1.2)) * amt * 1.5; P.kneeR.rotation.x = -Math.max(0, -Math.sin(ph + 1.2)) * amt * 1.5;
  P.armL.rotation.x = -a * .8; P.armR.rotation.x = a * .8; P.elbL.rotation.x = .2 + Math.max(0, a) * .5; P.elbR.rotation.x = .2 + Math.max(0, -a) * .5;
  P.body.position.y = Math.abs(Math.cos(ph)) * amt * .05;
}
// real 3D people with a skeleton and real walk / run / idle / talk animations (CC BY, see CREDITS.md)
const PEOPLE = { man: null };
GL.loadAsync('assets/people/man.glb').then(g => { g.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } }); PEOPLE.man = g; }).catch(e => console.warn('people', e));
function realHuman(kind = 'man') {
  const M = PEOPLE[kind]; if (!M) return null;
  const g = new THREE.Group(), inner = cloneSkinned(M.scene); inner.rotation.y = Math.PI; g.add(inner); g.add(shadowBlob(.7, .7));
  const mixer = new THREE.AnimationMixer(inner), A = {}; for (const [k, n] of [['walk', 'Rig|walk'], ['run', 'Rig|run'], ['idle', 'Rig|idle'], ['talk', 'Rig|cycle_talking']]) { const c = M.animations.find(a => a.name === n); if (c) A[k] = mixer.clipAction(c); }
  g.userData.real = { mixer, A, cur: null, t: Math.random() * 3 };
  g.userData.act = (k, ts = 1) => { const R = g.userData.real, a = R.A[k]; if (!a) return; a.timeScale = ts; if (R.cur === a) return; a.reset().fadeIn(.25).play(); if (R.cur) R.cur.fadeOut(.25); R.cur = a; };
  g.userData.act('idle'); mixer.update(Math.random() * 2); return g;
}
function realStep(m, dt, speed) { const R = m.userData.real; if (!R) return false; const u = m.userData; if (u.until > LIFE.t) m.userData.act('talk'); else if (speed > 3.2) m.userData.act('run', Math.min(1.4, speed / 5)); else if (speed > .2) m.userData.act('walk', Math.min(1.6, speed / 1.4)); else m.userData.act('idle'); R.mixer.update(dt); return true; }
function walkAnim(h, dt) {
  if (realStep(h, dt, Math.abs(S.speed))) return;
  const sp = Math.abs(S.speed); S.stride = (S.stride || 0) + dt * (sp * 3.2 + .001); poseWalk(h.parts, S.stride, Math.min(.65, sp * .26));
}
function walkPhysics(dt) {
  const k = S.keys, want = k.up ? (k.run || k.hb ? 5.2 : 1.9) : k.down ? -1.2 : 0;
  S.speed += Math.max(-8 * dt, Math.min(8 * dt, want - S.speed));
  S.heading = (S.heading + ((k.right ? 1 : 0) - (k.left ? 1 : 0)) * 150 * dt + 360) % 360;
  const fx = Math.sin(S.heading * D2R), fz = -Math.cos(S.heading * D2R), nx = S.pos.x + fx * S.speed * dt, nz = S.pos.z + fz * S.speed * dt;
  if (!hitBuilding(nx + fx * .3 * Math.sign(S.speed || 1), nz + fz * .3 * Math.sign(S.speed || 1))) { S.pos.x = nx; S.pos.z = nz; } else S.speed = 0;
  const gh = heightAt(S.pos.x, S.pos.z, S.y); S.y = Math.abs(gh - S.y) > 3 ? S.y + (gh - S.y) * Math.min(1, dt * 10) : gh; S.onRoad = true; S.offT = 0;
}
// the big yellow action button (and the F key) always shows what you can do right here
let actT = 0;
function updateAct(dt) {
  if ((actT -= dt) > 0) return; actT = .2; let label = '';
  if (INSIDE) label = Math.hypot(S.pos.x - S.inX, S.pos.z - (S.inZ + INSIDE.D / 2)) < 1.8 ? 'Go outside' : '';
  else if (S.walk) {
    const own = parked && Math.hypot(parked.position.x - S.pos.x, parked.position.z - S.pos.z) < 5;
    if (own) label = S.veh === 'car' ? 'Get in your car' : 'Get on your cycle';
    else if (nearestAICar(7)) label = 'Take this car';
    else if (nearestDoor(3)) label = 'Go inside';
  } else if (!S.route && Math.abs(S.speed) < 2 && !CR) label = S.veh === 'car' ? 'Get out of the car' : 'Get off the cycle';
  const a = $('act'); a.classList.toggle('hidden', !label); if (label && a.dataset.l !== label) { a.dataset.l = label; a.textContent = 'F · ' + label; }
}
function toggleWalk() {
  if (INSIDE) { if (Math.hypot(S.pos.x - S.inX, S.pos.z - (S.inZ + INSIDE.D / 2)) < 1.8) leaveBuilding(); else tip('Walk to the door to go outside.'); return; }
  if (S.route) { tip('Finish or end the race first.'); return; }
  if (S.walk && !(parked && Math.hypot(parked.position.x - S.pos.x, parked.position.z - S.pos.z) < 5)) {
    const car = nearestAICar(7); if (car) { takeCar(car); return; }
    const b = nearestDoor(3); if (b) { enterBuilding(b); return; }
    if (!parked) { tip('Walk up to a car on the road, or a door, and press F.'); return; }
  }
  if (!S.walk) {
    if (Math.abs(S.speed) > 2) { tip('Stop first, then get out.'); return; }
    parked = player; parked.position.set(S.pos.x, S.y + .02, S.pos.z); parked.rotation.set(0, -S.heading * D2R, 0);
    const rx = Math.cos(S.heading * D2R), rz = Math.sin(S.heading * D2R), side = (S.veh === 'car' ? 1.9 : 1) * (S.leftHand ? 1 : -1);
    player = (S.char === 'male' && realHuman()) || makeHuman(S.char, 'walker', myLook()); scene.add(player); S.pos.x += rx * side; S.pos.z += rz * side; S.speed = 0; S.walk = true;
    $('bWalk').classList.add('on'); tip('You are walking. W to walk, Shift to run. Come back and press F to get in.', 3600);
  } else {
    const d = Math.hypot(parked.position.x - S.pos.x, parked.position.z - S.pos.z);
    if (d > 5) { tip(`Your ${S.veh === 'car' ? 'car' : 'cycle'} is ${Math.round(d)} m away. Walk back to it, or press R to jump back in.`); return; }
    getIn();
  }
}
function getIn() { if (!parked) return; scene.remove(player); player = parked; S.pos.x = parked.position.x; S.pos.z = parked.position.z; S.heading = -parked.rotation.y / D2R; parked = null; S.walk = false; S.speed = 0; $('bWalk').classList.remove('on'); }

/* ================= LIVING WORLD: doors, shopkeepers, cooks, schools, people walking, other cars, interiors ================= */
function buildingUse(t) {
  if (!t) return 'home'; const a = t.amenity || '', b = t.building || '';
  if (/restaurant|cafe|fast_food|food_court|bar|pub/.test(a)) return 'restaurant';
  if (/school|college|university|kindergarten/.test(a) || /school|college|university/.test(b)) return 'school';
  if (t.shop || /retail|commercial|kiosk/.test(b) || /marketplace|pharmacy|bank/.test(a)) return 'shop';
  if (/hospital|clinic|doctors/.test(a) || b === 'hospital') return 'clinic';
  if (/house|detached|apartments|residential|terrace|semidetached|bungalow|yes/.test(b)) return 'home';
  return 'other';
}
// a door on the wall that faces the nearest street
function addDoors(T, add) {
  const doorG = [], frameG = [], glassG = [], awnG = [];
  for (const b of T.blds) {
    if (b.base > 0 || b.area < 18) continue;
    const r = b.ring; let best = null;
    for (let i = 0; i < r.length; i++) { const a = r[i], c = r[(i + 1) % r.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]); if (L < 2.6) continue; const mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2, ns = nearestSeg(mx, mz); if (!ns || ns.e > 30) continue; if (!best || ns.e < best.e) best = { e: ns.e, a, c, L, mx, mz, ns }; }
    if (!best) continue;
    const { a, c, L, mx, mz } = best; let nx = -(c[1] - a[1]) / L, nz = (c[0] - a[0]) / L; if ((best.ns.x - mx) * nx + (best.ns.z - mz) * nz < 0) { nx = -nx; nz = -nz; }
    const use = buildingUse(b.t), shopFront = use === 'shop' || use === 'restaurant', ang = Math.atan2(nx, nz), wd = shopFront ? Math.min(L * .7, 4.2) : 1.05;
    const put = (g, off, y) => { g.rotateY(ang); g.translate(mx + nx * off, y, mz + nz * off); return g; };
    frameG.push(put(new THREE.BoxGeometry(wd + .24, 2.42, .12), .03, 1.21));
    if (shopFront) { glassG.push(put(new THREE.BoxGeometry(wd, 2.2, .06), .1, 1.12)); awnG.push(put(new THREE.BoxGeometry(wd + .6, .08, 1.3), .7, 2.75)); doorG.push(put(new THREE.BoxGeometry(.95, 2.1, .07), .13, 1.05)); }
    else doorG.push(put(new THREE.BoxGeometry(.95, 2.12, .08), .1, 1.06));
    b.door = { x: mx + nx * .9, z: mz + nz * .9, nx, nz, use, name: b.t && (b.t['name:en'] || b.t.name) };
  }
  add(frameG, MAT.doorFrame); add(doorG, MAT.door); add(glassG, MAT.shopGlass); add(awnG, MAT.awning, { cs: true });
}
function lifeMaterials() {
  MAT.door = new THREE.MeshStandardMaterial({ color: 0x6b3f22, roughness: .55 });
  MAT.doorFrame = new THREE.MeshStandardMaterial({ color: 0xe9e4da, roughness: .7 });
  MAT.shopGlass = new THREE.MeshStandardMaterial({ color: 0x9fc4d8, roughness: .08, metalness: .6, emissive: 0x2a3a40, emissiveIntensity: .5 });
  MAT.awning = new THREE.MeshStandardMaterial({ color: 0xd84315, roughness: .8, side: THREE.DoubleSide });
}

// ---- people at places: activated only near the player to keep it fast ----
const LIFE = { spots: new Map(), walkers: [], t: 0 };
function spotFor(p) {
  const k = p.kind; const role = /^(shop|marketplace|market)$/.test(k) ? 'shop' : /^(restaurant|cafe|fast_food)$/.test(k) ? 'food' : /^(school|college|university)$/.test(k) ? 'school' : null;
  if (!role) return null;
  const ns = nearestSeg(p.x, p.z); let x = p.x, z = p.z, h = 0;
  if (ns && ns.e < 45) { const dx = p.x - ns.x, dz = p.z - ns.z, d = Math.hypot(dx, dz) || 1, off = Math.min(d, ns.s.w / 2 + 2.4); x = ns.x + dx / d * off; z = ns.z + dz / d * off; h = hdgOf(-dx, -dz); }
  if (hitBuilding(x, z)) return null;
  return { role, x, z, h, p, group: null };
}
function buildSpot(sp) {
  const g = new THREE.Group(), fx = Math.sin(sp.h * D2R), fz = -Math.cos(sp.h * D2R), rx = -fz, rz = fx, people = [];
  const at = (m, f, r) => { m.position.set(f * fx + r * rx, 0, f * fz + r * rz); return m; };
  if (sp.role === 'shop') {
    const table = new THREE.Mesh(new THREE.BoxGeometry(1.8, .08, .8), hmat('#8d6e63', .7)); const legs = new THREE.Mesh(new THREE.BoxGeometry(1.7, .8, .7), hmat('#5d4037', .8)); legs.position.y = .4; table.position.y = .84;
    const stall = new THREE.Group(); stall.add(table, legs);
    const goods = ['#e53935', '#fb8c00', '#fdd835', '#43a047', '#8e24aa']; for (let i = 0; i < 10; i++) { const fr = new THREE.Mesh(new THREE.SphereGeometry(.07 + Math.random() * .04, 8, 6), hmat(pick(goods), .6)); fr.position.set(-.75 + (i % 5) * .37 + Math.random() * .1, .95, -.2 + Math.floor(i / 5) * .35); stall.add(fr); }
    const can = new THREE.Mesh(new THREE.BoxGeometry(2.2, .06, 1.4), hmat(pick(['#d84315', '#1565c0', '#2e7d32', '#f9a825']), .8)); can.position.y = 2.25; stall.add(can);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const pole = new THREE.Mesh(new THREE.CylinderGeometry(.025, .025, 2.25, 6), hmat('#9e9e9e', .4)); pole.position.set(sx * 1.05, 1.12, sz * .65); stall.add(pole); }
    stall.rotation.y = -sp.h * D2R; g.add(at(stall, 0, 0));
    const v = makeHuman(Math.random() < .5 ? 'female' : 'male', 'vendor'); v.rotation.y = -sp.h * D2R; g.add(at(v, -.9, 0)); people.push({ m: v, act: 'sell' });
    if (Math.random() < .7) { const c = makeHuman(Math.random() < .5 ? 'female' : 'male', 'walker'); c.rotation.y = -sp.h * D2R + Math.PI; g.add(at(c, .9, .3)); people.push({ m: c, act: 'buy' }); }
  } else if (sp.role === 'food') {
    const st = new THREE.Group(); const box = new THREE.Mesh(new THREE.BoxGeometry(1.2, .85, .7), hmat('#546e7a', .4)); box.position.y = .43; st.add(box);
    const pan = new THREE.Mesh(new THREE.CylinderGeometry(.32, .26, .12, 18), hmat('#263238', .35)); pan.position.set(-.2, .92, 0); st.add(pan);
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(.2, .2, .3, 16), hmat('#b0bec5', .3)); pot.position.set(.35, 1.0, 0); st.add(pot);
    const fire = new THREE.Mesh(new THREE.ConeGeometry(.18, .25, 10), new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: .85, blending: THREE.AdditiveBlending, depthWrite: false })); fire.position.set(-.2, .8, 0); st.add(fire);
    st.rotation.y = -sp.h * D2R; g.add(at(st, 0, 0));
    const cook = makeHuman(Math.random() < .6 ? 'male' : 'female', 'cook'); cook.rotation.y = -sp.h * D2R; g.add(at(cook, -.85, -.1)); people.push({ m: cook, act: 'cook' });
    sp.smoke = []; for (let i = 0; i < 6; i++) { const sm = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex(), transparent: true, depthWrite: false, opacity: .5 })); sm.position.copy(at(new THREE.Object3D(), 0, -.2).position).setY(1.1); sm.userData.t = i / 6; g.add(sm); sp.smoke.push(sm); }
    sp.fire = fire;
    for (let i = 0; i < 2; i++) { const t = new THREE.Group(); const top = new THREE.Mesh(new THREE.CylinderGeometry(.45, .45, .05, 16), hmat('#eceff1', .6)); top.position.y = .74; const leg = new THREE.Mesh(new THREE.CylinderGeometry(.05, .05, .74, 8), hmat('#616161', .5)); leg.position.y = .37; t.add(top, leg); t.rotation.y = -sp.h * D2R; g.add(at(t, 1.3, i ? 1.6 : -1.6));
      if (Math.random() < .7) { const e = makeHuman(Math.random() < .5 ? 'female' : 'male', 'walker'); e.rotation.y = -sp.h * D2R + Math.PI; g.add(at(e, 1.9, i ? 1.6 : -1.6)); people.push({ m: e, act: 'eat' }); } }
  } else if (sp.role === 'school') {
    const board = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.2, .08), hmat('#1b5e20', .9)); const bl = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.3, .05), hmat('#6d4c41', .8)); const bg = new THREE.Group(); bg.add(bl, board); board.position.z = -.03; bg.position.y = 1.5; const pl = new THREE.Mesh(new THREE.BoxGeometry(.08, 1.5, .08), hmat('#6d4c41', .8)); pl.position.y = .75; bg.add(pl); pl.position.y = -.75;
    const bwrap = new THREE.Group(); bwrap.add(bg); bwrap.rotation.y = -sp.h * D2R + Math.PI; g.add(at(bwrap, -2.2, 0));
    const tch = makeHuman(Math.random() < .5 ? 'female' : 'male', 'teacher'); tch.rotation.y = -sp.h * D2R + Math.PI; g.add(at(tch, -1.4, .9)); people.push({ m: tch, act: 'teach' });
    for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) { const st = makeHuman(Math.random() < .5 ? 'female' : 'male', 'student'); st.rotation.y = -sp.h * D2R; g.add(at(st, .6 + r * 1.1, -1.6 + c * 1.05)); people.push({ m: st, act: Math.random() < .3 ? 'hand' : 'listen' }); }
  }
  g.position.set(sp.x, terrainE(sp.x, sp.z), sp.z); scene.add(g); sp.group = g; sp.people = people;
}
let _smoke = null; function smokeTex() { if (_smoke) return _smoke; const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(230,230,230,.9)'); gr.addColorStop(1, 'rgba(230,230,230,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); _smoke = new THREE.CanvasTexture(c); return _smoke; }
function animSpot(sp, dt, t) {
  for (const q of sp.people) { const P = q.m.parts; if (q.m.userData.until > LIFE.t) continue;
    if (q.act === 'sell') { P.armR.rotation.x = .9 + Math.sin(t * 2 + q.m.id) * .3; P.elbR.rotation.x = .6; P.head.rotation.y = Math.sin(t * .7 + q.m.id) * .4; }
    else if (q.act === 'buy') { P.armL.rotation.x = .6; P.elbL.rotation.x = 1; P.head.rotation.x = .15; }
    else if (q.act === 'cook') { P.armR.rotation.x = 1.0 + Math.sin(t * 5) * .25; P.armR.rotation.z = Math.cos(t * 5) * .2; P.elbR.rotation.x = .8; P.armL.rotation.x = .8; P.elbL.rotation.x = .7; P.head.rotation.x = .3; }
    else if (q.act === 'eat') { const k = (Math.sin(t * 1.6 + q.m.id) + 1) / 2; P.armR.rotation.x = .5 + k * .6; P.elbR.rotation.x = 1.2 + k * .9; }
    else if (q.act === 'teach') { P.armR.rotation.x = 1.5 + Math.sin(t * 1.3) * .4; P.armR.rotation.z = -.2; P.head.rotation.y = Math.sin(t * .6) * .5; }
    else if (q.act === 'hand') { P.armR.rotation.x = 2.9 + Math.sin(t * 3 + q.m.id) * .1; }
    else if (q.act === 'listen') { P.head.rotation.x = Math.sin(t * .9 + q.m.id) * .08; }
  }
  if (sp.smoke) for (const sm of sp.smoke) { sm.userData.t = (sm.userData.t + dt * .35) % 1; const k = sm.userData.t; sm.position.y = 1.15 + k * 2.2; sm.position.x += Math.sin(t + k * 6) * .003; sm.scale.setScalar(.3 + k * 1.1); sm.material.opacity = .45 * (1 - k); }
  if (sp.fire) sp.fire.scale.y = .8 + Math.random() * .5;
}
// people walking on footpaths and along streets
function spawnWalker() {
  const near = []; for (const sg of gridNear(W.grid, S.pos.x + (Math.random() - .5) * 160, S.pos.z + (Math.random() - .5) * 160)) if (sg.way.hs.every(h => !h)) near.push(sg);
  if (!near.length) return; const sg = pick(near), t = Math.random(), dir = Math.random() < .5 ? 1 : -1;
  const side = sg.way.t.highway === 'footway' || sg.way.t.highway === 'path' || sg.way.t.highway === 'pedestrian' ? 0 : (sg.w / 2 + 1.1) * (Math.random() < .5 ? 1 : -1);
  const x = sg.a[0] + (sg.b[0] - sg.a[0]) * t, z = sg.a[1] + (sg.b[1] - sg.a[1]) * t; if (Math.hypot(x - S.pos.x, z - S.pos.z) < 25) return;
  const fem = Math.random() < .5, m = (!fem && Math.random() < .35 && realHuman()) || makeHuman(fem ? 'female' : 'male', 'walker'); scene.add(m);
  LIFE.walkers.push({ m, sg, t, dir, side, v: 1.1 + Math.random() * .5, ph: Math.random() * 6 });
}
function updateWalkers(dt) {
  for (let i = LIFE.walkers.length - 1; i >= 0; i--) {
    const w = LIFE.walkers[i], sg = w.sg, L = Math.hypot(sg.b[0] - sg.a[0], sg.b[1] - sg.a[1]) || 1;
    if (w.hold > 0) { w.hold -= dt; realStep(w.m, dt, 0); continue; }
    w.t += w.dir * w.v * dt / L;
    if (w.t > 1 || w.t < 0) { // continue onto a connected piece of the same street, or turn back
      const end = w.t > 1 ? sg.b : sg.a; let nxt = null; for (const c of gridNear(W.grid, end[0], end[1])) { if (c === sg) continue; if (Math.hypot(c.a[0] - end[0], c.a[1] - end[1]) < .5) { nxt = [c, 0, 1]; break; } if (Math.hypot(c.b[0] - end[0], c.b[1] - end[1]) < .5) { nxt = [c, 1, -1]; break; } }
      if (nxt && nxt[0].way.hs.every(h => !h)) { w.sg = nxt[0]; w.t = nxt[1]; w.dir = nxt[2]; } else { w.dir *= -1; w.t = Math.max(0, Math.min(1, w.t)); }
      continue;
    }
    const dx = (sg.b[0] - sg.a[0]) / L * w.dir, dz = (sg.b[1] - sg.a[1]) / L * w.dir, x = sg.a[0] + (sg.b[0] - sg.a[0]) * w.t - dz * (w.side + (w.dodge || 0)) * w.dir, z = sg.a[1] + (sg.b[1] - sg.a[1]) * w.t + dx * (w.side + (w.dodge || 0)) * w.dir;
    if (Math.hypot(x - S.pos.x, z - S.pos.z) > 200) { scene.remove(w.m); LIFE.walkers.splice(i, 1); continue; }
    // stop for the player
    const pd = Math.hypot(x - S.pos.x, z - S.pos.z), stop = pd < 2.2;
    if (!stop) { w.m.position.set(x, terrainE(x, z), z); w.m.rotation.y = -hdgOf(dx, dz) * D2R; w.ph += dt * w.v * 3.2; if (!realStep(w.m, dt, w.v)) poseWalk(w.m.parts, w.ph, .5); } else if (!realStep(w.m, dt, 0)) poseWalk(w.m.parts, 0, 0);
  }
  if (LIFE.walkers.length < (S.gfx === 'high' ? 22 : 12) && Math.random() < .08) spawnWalker();
}
function updateLife(dt) {
  if (INSIDE) return;
  LIFE.t += dt; const t = LIFE.t;
  if ((LIFE.scan = (LIFE.scan || 0) - dt) < 0) { LIFE.scan = 1; // turn places with people on and off around the player
    for (const p of W.pois) { const d = Math.hypot(p.x - S.pos.x, p.z - S.pos.z); const key = p.kind + '|' + Math.round(p.x) + ',' + Math.round(p.z); let sp = LIFE.spots.get(key);
      if (d < 130 && sp === undefined) { sp = spotFor(p); LIFE.spots.set(key, sp); }
      if (!sp) continue;
      if (d < 130 && !sp.group) buildSpot(sp); else if (d > 170 && sp.group) { scene.remove(sp.group); sp.group = null; } }
    if (LIFE.spots.size > 600) for (const [k, sp] of LIFE.spots) if (!sp || !sp.group) LIFE.spots.delete(k);
  }
  for (const sp of LIFE.spots.values()) if (sp && sp.group) animSpot(sp, dt, t);
  updateWalkers(dt);
}
function clearLife() { for (const sp of LIFE.spots.values()) if (sp && sp.group) scene.remove(sp.group); LIFE.spots.clear(); for (const w of LIFE.walkers) scene.remove(w.m); LIFE.walkers.length = 0; }

// ---- take another car: walk up to any car on the street and press F ----
function nearestAICar(maxD) { let best = null, bd = maxD; for (const a of AI) { if (a.len > 6) continue; const d = Math.hypot(a.mesh.position.x - S.pos.x, a.mesh.position.z - S.pos.z); if (d < bd) { bd = d; best = a; } } return best; }
function takeCar(a) {
  AI.splice(AI.indexOf(a), 1);
  const drv = makeHuman(Math.random() < .5 ? 'female' : 'male', 'walker'); const p = a.mesh.position; drv.position.set(p.x + 2, terrainE(p.x + 2, p.z), p.z); scene.add(drv);
  setTimeout(() => scene.remove(drv), 6000);
  if (parked) { /* your old car stays parked where you left it */ OLD.push(parked); }
  scene.remove(player); player = a.mesh; player.parts.hls = player.parts.hls || []; player.parts.body = player.parts.body || player.children[0]; if (!player.parts.tl) player.parts.tl = new THREE.MeshStandardMaterial(); if (!player.parts.front) player.parts.front = player.parts.wheels.slice(0, 2);
  S.pos.x = p.x; S.pos.z = p.z; S.heading = (-player.rotation.y / D2R + 360) % 360; S.y = p.y; S.speed = 0; S.veh = 'car'; S.walk = false; parked = null;
  $('bWalk').classList.remove('on'); tip('You took this car. Drive safe!', 2500); beep(500, .1);
}
const OLD = [];

// ---- go inside: walk to a door and press F ----
let INSIDE = null;
function nearestDoor(maxD) { let best = null, bd = maxD; for (const b of gridNear(W.bgrid, S.pos.x, S.pos.z)) if (b.door) { const d = Math.hypot(b.door.x - S.pos.x, b.door.z - S.pos.z); if (d < bd) { bd = d; best = b; } } return best; }
function enterBuilding(b) {
  const use = b.door.use, room = new THREE.Group(), W2 = use === 'school' ? 12 : use === 'restaurant' ? 11 : 9, D = use === 'school' ? 10 : 8, H = 3.2;
  const wallM = new THREE.MeshStandardMaterial({ color: use === 'home' ? 0xefe3d0 : use === 'school' ? 0xe8f1e4 : 0xf3efe7, roughness: .9, side: THREE.BackSide });
  const box = new THREE.Mesh(new THREE.BoxGeometry(W2, H, D), wallM); box.position.y = H / 2; room.add(box);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W2, D), new THREE.MeshStandardMaterial({ map: TEX.side, color: use === 'home' ? 0xb07a4a : 0xd8d2c8, roughness: .7 })); floor.rotation.x = -Math.PI / 2; floor.position.y = .01; room.add(floor);
  const lamp = new THREE.PointLight(0xfff2dd, 40, 20); lamp.position.y = H - .3; room.add(lamp); room.add(new THREE.AmbientLight(0xffffff, .6));
  const door = new THREE.Mesh(new THREE.BoxGeometry(1, 2.1, .05), MAT.door); door.position.set(0, 1.05, D / 2 - .03); room.add(door);
  const people = [];
  const add = (m, x, z, ry = 0) => { m.position.set(x, 0, z); m.rotation.y = ry; room.add(m); return m; };
  const boxM = (w, h, d, c, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), hmat(c, .7)); m.position.set(x, y, z); m.castShadow = true; room.add(m); return m; };
  if (use === 'shop') {
    for (let i = 0; i < 3; i++) { boxM(.5, 2.2, W2 * .3, '#8d6e63', -W2 / 2 + .4, 1.1, -D / 2 + 1.6 + i * 2.2); for (let k = 0; k < 4; k++) for (let j = 0; j < 6; j++) boxM(.3, .25, .25, pick(['#e53935', '#1e88e5', '#fdd835', '#43a047', '#fb8c00']), -W2 / 2 + .7, .5 + k * .5, -D / 2 + .9 + i * 2.2 + j * .3); }
    boxM(2.4, 1, .7, '#5d4037', 1.5, .5, -D / 2 + 1.5);
    const k = add(makeHuman(Math.random() < .5 ? 'female' : 'male', 'vendor'), 1.5, -D / 2 + .8, Math.PI); people.push({ m: k, act: 'sell' });
  } else if (use === 'restaurant') {
    boxM(W2 - 1, 1, .7, '#455a64', 0, .5, -D / 2 + .6); const cook = add(makeHuman('male', 'cook'), 0, -D / 2 + .15, Math.PI); people.push({ m: cook, act: 'cook' });
    for (let i = 0; i < 4; i++) { const x = -W2 / 2 + 2 + (i % 2) * 4, z = -.5 + Math.floor(i / 2) * 2.5; boxM(1.1, .06, 1.1, '#eceff1', x, .75, z); boxM(.1, .75, .1, '#616161', x, .37, z); if (Math.random() < .8) { const e = add(makeHuman(Math.random() < .5 ? 'female' : 'male', 'walker'), x + .9, z, -Math.PI / 2); people.push({ m: e, act: 'eat' }); } }
  } else if (use === 'school') {
    boxM(4, 1.4, .06, '#1b5e20', 0, 1.7, -D / 2 + .05); const tch = add(makeHuman('female', 'teacher'), -1.2, -D / 2 + 1.2, 0); people.push({ m: tch, act: 'teach' });
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) { const x = -W2 / 2 + 2.2 + c * 2.4, z = -D / 2 + 3.2 + r * 2; boxM(1, .06, .6, '#a1887f', x, .7, z); const st = add(makeHuman(Math.random() < .5 ? 'female' : 'male', 'student'), x, z + .55, Math.PI); people.push({ m: st, act: Math.random() < .25 ? 'hand' : 'listen' }); }
  } else {
    boxM(2.2, .45, .9, '#5c6bc0', -W2 / 2 + 1.6, .25, 0); boxM(2.2, .5, .2, '#5c6bc0', -W2 / 2 + 1.6, .6, .45); boxM(1.2, .45, .7, '#8d6e63', 0, .25, 0);
    boxM(2, .5, 2.6, '#eeeeee', W2 / 2 - 1.4, .25, -D / 2 + 1.6); boxM(1.6, .9, .05, '#212121', 0, 1.4, -D / 2 + .05);
    if (Math.random() < .7) { const fam = add(makeHuman(Math.random() < .5 ? 'female' : 'male', 'walker'), -W2 / 2 + 1.6, -.2, Math.PI); people.push({ m: fam, act: 'listen' }); }
  }
  INSIDE = { b, room, people, back: { x: S.pos.x, z: S.pos.z, h: S.heading, y: S.y }, W: W2, D };
  room.position.set(S.pos.x, S.y + 400, S.pos.z); scene.add(room); world.visible = false; sky.visible = ground.visible = clouds.visible = false; LIFE.hidden = true; scene.traverse(o => { if (o.userData.hideInside) o.visible = false; });
  for (const a of AI) a.mesh.visible = false; for (const w of LIFE.walkers) w.m.visible = false; for (const sp of LIFE.spots.values()) if (sp && sp.group) sp.group.visible = false; if (parked) parked.visible = false;
  S.inY = S.y + 400; S.inX = S.pos.x; S.inZ = S.pos.z; S.pos.z += D / 2 - 1.2; S.heading = 0; S.y = S.inY;
  $('street').textContent = b.door.name || ({ shop: 'Shop', restaurant: 'Restaurant', school: 'School', home: 'House', clinic: 'Clinic' }[use] || 'Inside');
  tip('You are inside. Walk back to the door and press F to go out.', 3000);
}
function leaveBuilding() {
  const I = INSIDE; if (!I) return; scene.remove(I.room); INSIDE = null; world.visible = true; sky.visible = ground.visible = clouds.visible = true;
  for (const a of AI) a.mesh.visible = true; for (const w of LIFE.walkers) w.m.visible = true; for (const sp of LIFE.spots.values()) if (sp && sp.group) sp.group.visible = true; if (parked) parked.visible = true;
  S.pos.x = I.b.door.x + I.b.door.nx * .6; S.pos.z = I.b.door.z + I.b.door.nz * .6; S.heading = hdgOf(I.b.door.nx, I.b.door.nz); S.y = heightAt(S.pos.x, S.pos.z, I.back.y);
}
function insidePhysics(dt) {
  const I = INSIDE, k = S.keys, want = k.up ? (k.run ? 3.5 : 1.7) : k.down ? -1 : 0;
  S.speed += Math.max(-8 * dt, Math.min(8 * dt, want - S.speed)); S.heading = (S.heading + ((k.right ? 1 : 0) - (k.left ? 1 : 0)) * 150 * dt + 360) % 360;
  S.pos.x = Math.max(S.inX - I.W / 2 + .4, Math.min(S.inX + I.W / 2 - .4, S.pos.x + Math.sin(S.heading * D2R) * S.speed * dt));
  S.pos.z = Math.max(S.inZ - I.D / 2 + .4, Math.min(S.inZ + I.D / 2 - .4, S.pos.z - Math.cos(S.heading * D2R) * S.speed * dt)); S.y = S.inY;
  for (const q of I.people) animSpot({ people: [q] }, dt, performance.now() / 1000);

}

/* ================= SKY: soft moving clouds ================= */
const clouds = new THREE.Group(); scene.add(clouds);
function makeClouds() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d');
  for (let i = 0; i < 26; i++) { const x = 40 + Math.random() * 176, y = 50 + Math.random() * 40, r = 18 + Math.random() * 30; const gr = g.createRadialGradient(x, y, 2, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 256, 128); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  for (let i = 0; i < 34; i++) { const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, opacity: .85 })); const a = Math.random() * 6.28, d = 600 + Math.random() * 2200; m.position.set(Math.cos(a) * d, 380 + Math.random() * 380, Math.sin(a) * d); const s = 380 + Math.random() * 520; m.scale.set(s, s * .45, 1); m.userData.v = 2 + Math.random() * 3; clouds.add(m); }
}
function updateClouds(dt) { clouds.position.set(S.pos.x, S.y, S.pos.z); for (const m of clouds.children) { m.position.x += m.userData.v * dt; if (m.position.x > 2800) m.position.x = -2800; } const night = S.time === 'night'; clouds.children.forEach(m => m.material.color.setScalar(night ? .25 : S.time === 'sunset' ? .9 : 1)); }

/* ================= MUSIC: original songs made live in the browser (no downloads, no copyright) ================= */
const MUSIC = (() => {
  const SONGS = [
    { name: 'Sunny Drive', bpm: 104, key: 57, prog: [[0, 4, 7], [-3, 0, 4], [5, 9, 12], [7, 11, 14]], scale: [0, 2, 4, 7, 9], drum: 'pop' },
    { name: 'Night City', bpm: 88, key: 50, prog: [[0, 3, 7, 10], [5, 8, 12, 15], [-2, 2, 5, 9], [3, 7, 10, 14]], scale: [0, 3, 5, 7, 10], drum: 'lofi' },
    { name: 'Village Morning', bpm: 96, key: 55, prog: [[0, 4, 7], [5, 9, 12], [0, 4, 7], [7, 11, 14]], scale: [0, 2, 4, 7, 9], drum: 'soft' },
    { name: 'Race Day', bpm: 124, key: 52, prog: [[0, 3, 7], [-4, 0, 3], [-2, 2, 5], [-5, -1, 2]], scale: [0, 3, 5, 7, 10], drum: 'drive' }
  ];
  let ac = null, out = null, on = false, idx = store.get('song', 0) % SONGS.length, timer = null, step = 0, next = 0, volume = store.get('mvol', .45);
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);
  function init() { if (ac) return; ac = new (window.AudioContext || window.webkitAudioContext)(); out = ac.createGain(); out.gain.value = 0; const comp = ac.createDynamicsCompressor(); out.connect(comp); comp.connect(ac.destination); }
  function note(t, m, len, type, gain, cut = 2400) { const o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter(); o.type = type; o.frequency.value = hz(m); f.type = 'lowpass'; f.frequency.value = cut; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + .02); g.gain.exponentialRampToValueAtTime(.0008, t + len); o.connect(f); f.connect(g); g.connect(out); o.start(t); o.stop(t + len + .05); }
  function noise(t, len, gain, hp) { const b = ac.createBuffer(1, ac.sampleRate * len, ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = b; f.type = 'highpass'; f.frequency.value = hp; g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(.0008, t + len); s.connect(f); f.connect(g); g.connect(out); s.start(t); }
  function kick(t, g = .9) { const o = ac.createOscillator(), v = ac.createGain(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + .14); v.gain.setValueAtTime(g, t); v.gain.exponentialRampToValueAtTime(.001, t + .3); o.connect(v); v.connect(out); o.start(t); o.stop(t + .32); }
  function tick() {
    const S2 = SONGS[idx], sp = 60 / S2.bpm / 4; // 16th notes
    while (next < ac.currentTime + .25) {
      const t = next, bar = Math.floor(step / 16) % S2.prog.length, s16 = step % 16, ch = S2.prog[bar], k = S2.key;
      if (s16 === 0) ch.forEach(n => note(t, k + n, sp * 16, 'triangle', .05, 1400)); // pad chord
      if (s16 % 4 === 0) note(t, k - 12 + ch[0] + (s16 === 8 ? 7 : 0), sp * 3.5, 'sawtooth', .07, 520); // bass
      if ((s16 % 2 === 0 && S2.drum !== 'soft') || s16 % 4 === 0) { const r = (step * 7919) % 5; if (r < 3) note(t, k + 12 + S2.scale[(step * 3 + bar) % S2.scale.length] + (r === 2 ? 12 : 0), sp * 1.6, 'square', .028, 2600); } // melody
      if (S2.drum === 'drive') { if (s16 % 4 === 0) kick(t); if (s16 % 8 === 4) noise(t, .18, .25, 1800); noise(t, .04, .06, 7000); }
      else if (S2.drum === 'pop') { if (s16 === 0 || s16 === 10) kick(t); if (s16 % 8 === 4) noise(t, .16, .2, 1600); if (s16 % 2 === 0) noise(t, .03, .05, 8000); }
      else if (S2.drum === 'lofi') { if (s16 === 0 || s16 === 7 || s16 === 10) kick(t, .7); if (s16 % 8 === 4) noise(t, .22, .14, 1200); if (s16 % 4 === 2) noise(t, .05, .05, 6000); }
      else { if (s16 === 0 || s16 === 8) kick(t, .5); if (s16 % 4 === 2) noise(t, .04, .03, 7000); }
      next += sp * (s16 % 2 ? .92 : 1.08); step++; // a little swing
    }
  }
  function start() { init(); ac.resume(); next = ac.currentTime + .1; step = 0; clearInterval(timer); timer = setInterval(tick, 60); out.gain.setTargetAtTime(volume * .8, ac.currentTime, .4); }
  function stop() { clearInterval(timer); timer = null; if (out) out.gain.setTargetAtTime(0, ac.currentTime, .2); }
  const ui = () => { $('bMusic').classList.toggle('on', on); $('bMusic').textContent = on ? '♪ ' + SONGS[idx].name : '♪ Music'; };
  return {
    toggle() { on = !on; store.set('music', on); on ? start() : stop(); ui(); if (on) tip('Music: ' + SONGS[idx].name + ' · press ⏭ for the next song', 2200); },
    next() { idx = (idx + 1) % SONGS.length; store.set('song', idx); if (!on) { on = true; store.set('music', true); } start(); ui(); tip('Now playing: ' + SONGS[idx].name, 1800); },
    vol(v) { volume = v; store.set('mvol', v); if (out && on) out.gain.setTargetAtTime(v * .8, ac.currentTime, .1); },
    ui
  };
})();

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
  if (INSIDE) insidePhysics(dt);
  else if (!CR) { if (!S.countdown && $('finish').classList.contains('hidden')) { physics(dt); recordFrame(dt); } raceTick(S.countdown ? 0 : dt); updateAI(dt); updateSignals(dt); if (CR && CR.t === 0) CR.end = S.pos.clone(); }
  updateFX(gdt);
  // player model
  player.position.set(S.pos.x, S.y + (S.walk ? .03 : .14), S.pos.z); player.rotation.order = 'YXZ'; player.rotation.y = -S.heading * D2R;
  if (!S.walk) { const L = S.veh === 'car' ? 1.4 : .6, hx = Math.sin(S.heading * D2R) * L, hz = -Math.cos(S.heading * D2R) * L, pf = heightAt(S.pos.x + hx, S.pos.z + hz, S.y), pb = heightAt(S.pos.x - hx, S.pos.z - hz, S.y); player.rotation.x += (Math.atan2(pf - pb, 2 * L) - player.rotation.x) * Math.min(1, dt * 8); } else player.rotation.x = 0;
  const ud = player.parts; if (S.walk) { walkAnim(player, gdt); } else { ud.wheels.forEach(w => w.parts.spin.rotation.x -= S.speed * gdt / (S.veh === 'car' ? .36 : .37));
  ud.front.forEach(w => w.rotation.y = -S.steer * .45);
  if (S.veh === 'car') { player.rotation.z = S.steer * Math.min(1, Math.abs(S.speed) / 20) * .04; ud.tl.emissiveIntensity = S.keys.down ? 4 : (/day|golden/.test(S.time) ? .6 : 2); }
  else { pedal += (S.keys.up ? Math.max(4, S.speed * 2.2) : Math.abs(S.speed) * 1.2) * dt; animateBike(player, pedal); player.rotation.z = -S.steer * Math.min(1, Math.abs(S.speed) / 6) * .22; } }
  { const gx = Math.round(S.pos.x / 800) * 800, gz = Math.round(S.pos.z / 800) * 800; if (gx !== ground.position.x || gz !== ground.position.z) { ground.position.x = gx; ground.position.z = gz; groundUV(); } } streamTiles(dt);
  if (!CR) updateCamera(dt); hud(dt); updateLife(dt); updateClouds(dt); updateAct(dt); drawMini(); if ((S.satT = (S.satT || 0) + dt) > 2) { S.satT = 0; updateSatDetail(); }
  if (engG) { engG.gain.setTargetAtTime(soundOn && S.veh === 'car' && !S.walk ? .045 : 0, AC.currentTime, .1); eng.frequency.setTargetAtTime(48 + Math.abs(S.speed) * 5 + (S.keys.up ? 18 : 0), AC.currentTime, .08); }
  for (const f of FRAME_HOOKS) { try { f(dt); } catch (e) { } }
  if (S.gfx === 'high') composer.render(); else renderer.render(scene, camera);
}

/* ================= BUTTONS ================= */
$('bWorld').onclick = () => { location.href = 'index.html'; };
const flyHere = type => { const [lon, lat] = toLL(S.pos.x, S.pos.z); location.href = `fly.html#p=${lat.toFixed(6)},${lon.toFixed(6)},${type}`; };
$('bFly').onclick = () => flyHere('jet'); $('fJet').onclick = () => flyHere('jet'); $('fLiner').onclick = () => flyHere('liner'); $('fHeli').onclick = () => flyHere('heli');
$('vCar').onclick = () => { if (S.walk) getIn(); S.veh = 'car'; store.set('veh', 'car'); makePlayer(); if (S.route) tip('Vehicle changes apply to the next race.'); };
$('vBike').onclick = () => { if (S.walk) getIn(); S.veh = 'bike'; store.set('veh', 'bike'); makePlayer(); if (S.route) tip('Vehicle changes apply to the next race.'); };
const nextMini = () => setMini(MINI_MODES[(MINI_MODES.indexOf(S.mini) + 1) % MINI_MODES.length]); $('mini').onclick = nextMini; $('miniMode').onclick = nextMini; setMini(S.mini);
$('bRace').onclick = () => { if (S.walk) getIn(); startRace(); };
MUSIC.ui(); { const firstGo = () => { removeEventListener('keydown', firstGo); removeEventListener('pointerdown', firstGo); if (store.get('music', false)) MUSIC.toggle(); }; addEventListener('keydown', firstGo); addEventListener('pointerdown', firstGo); }
$('bWalk').onclick = toggleWalk; $('act').onclick = toggleWalk;
$('bSet').onclick = e => { e.stopPropagation(); $('setp').classList.toggle('hidden'); $('bSet').classList.toggle('on', !$('setp').classList.contains('hidden')); };
$('gl').addEventListener('pointerdown', () => { $('setp').classList.add('hidden'); $('bSet').classList.remove('on'); });
$('bMusic').onclick = () => MUSIC.toggle(); $('bStation').onclick = () => MUSIC.next(); $('mVol').oninput = e => MUSIC.vol(e.target.value / 100); $('mVol').value = Math.round(store.get('mvol', .45) * 100); $('bChar').onclick = () => { S.char = S.char === 'male' ? 'female' : 'male'; store.set('char', S.char); $('bChar').textContent = S.char === 'male' ? 'Me: Man' : 'Me: Woman'; if (S.walk) { const p = player.position.clone(); scene.remove(player); player = makeHuman(S.char, 'walker', myLook()); scene.add(player); } }; $('bChar').textContent = S.char === 'male' ? 'Me: Man' : 'Me: Woman'; $('bFree').onclick = endRace;
$('bCam').onclick = () => { S.cam = S.cam === 'chase' ? 'far' : S.cam === 'far' ? 'hood' : 'chase'; tip({ chase: 'Chase camera', far: 'High camera: see more of the area', hood: 'Driver view' }[S.cam], 1300); };
{ const cb = $('bCam').onclick; $('bCam').onclick = () => { cb(); $('bCam').textContent = { chase: 'Chase', far: 'High', hood: 'Driver view' }[S.cam]; }; }
$('bTime').onclick = () => { const M = ['real', 'day', 'golden', 'sunset', 'night']; S.timeMode = M[(M.indexOf(S.timeMode) + 1) % M.length]; store.set('timeMode', S.timeMode); applyTime(); tip(S.timeMode === 'real' ? 'Real time: day and night follow the real sun at this place.' : 'Time of day fixed to ' + S.timeMode + '. Press again for real time.', 2200); };
setInterval(() => { if (S.timeMode === 'real' && S.running) { const was = S.time; applyTime(); if (was !== S.time) tip(S.time === 'night' ? 'Night is falling here.' : /day|golden/.test(S.time) ? 'The sun is up here.' : 'The sun is low here.', 2500); } }, 60000);
$('bPhoto').onclick = () => { S.photo = !S.photo; store.set('photo', S.photo); $('bPhoto').classList.toggle('on', S.photo); for (const T of [...TILES.values()]) if (T.state === 'ready') unloadTile(T); rebuildAggregates(true); if (!S.photo) clearSatDetail(); else { updateSatDetail(true); updateFarSat(); } groundUV(); };
$('bPhoto').classList.toggle('on', S.photo);
$('bLabels').onclick = () => { S.labels = !S.labels; $('bLabels').classList.toggle('on', S.labels); updateLabels(); };
$('bGfx').onclick = () => { S.gfx = S.gfx === 'high' ? 'low' : 'high'; store.set('gfx', S.gfx); applyGfx(); tip(S.gfx === 'high' ? 'High graphics: shadows, glow, more traffic' : 'Fast graphics: smoother on slower devices', 2000); };
$('bSound').onclick = () => { soundOn = !soundOn; store.set('sound', soundOn); $('bSound').classList.toggle('on', soundOn); if (soundOn) audio(); };
$('bSound').classList.toggle('on', soundOn);
$('fAgain').onclick = () => { const r = S.route; startRace(r.destLL, r.startLL); };
$('fFree').onclick = endRace;
$('fShare').onclick = () => { const r = S.route, u = location.href.split('#')[0] + `#race=${r.startLL.map(n => n.toFixed(5))},${r.destLL.map(n => n.toFixed(5))},${S.veh},${r.lastResult.toFixed(1)}`; $('shareurl').value = u; $('sharebox').classList.remove('hidden'); $('shareurl').select(); try { navigator.clipboard.writeText(u).then(() => tip('Link copied!'), () => { }); } catch (e) { } };

/* ================= START ================= */
buildMaterials(); bridgeMatSide(); lifeMaterials(); makeClouds(); MAT.ground.userData.terrN = true; Object.assign(MAT.ground, { polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 4 }); { const L = gridLines(-4000, 4000, -2000, 2000); ground = new THREE.Mesh(gridGeo(L, L, (x, z) => [x / 8, -z / 8]), terrPatch(MAT.ground)); } ground.position.y = -.25; ground.receiveShadow = true; scene.add(ground); makePlayer(); resize(); applyTime(); applyGfx(); requestAnimationFrame(frame);
window.__HR = { get INSIDE() { return INSIDE; }, get LIFE() { return LIFE; }, S, W, AI, scene, loadArea, TILES, crash: (v) => crash(v, null), get CR() { return CR; }, toW: (lon, lat) => toW(lon, lat), toLL: (x, z) => toLL(x, z), get O() { return O; }, makeHuman, poseWalk, makeCar, makeBike, heightAt, tip, hooks: FRAME_HOOKS, get player() { return player; }, setChar: c => { S.char = c; store.set('char', c); $('bChar').textContent = c === 'male' ? 'Me: Man' : 'Me: Woman'; } };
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

/* ================= NEPAL LIFE: namaste, people reacting to you, street animals, places found ================= */
{
  const st = document.createElement('style');
  st.textContent = `.bub{position:fixed!important;left:0;top:0;z-index:30!important;opacity:1!important;visibility:visible!important;pointer-events:none;background:#fffdf7;color:#2a1d14;border-radius:12px;padding:5px 10px 6px;font:700 15px 'Noto Sans Devanagari',Inter,sans-serif;text-align:center;box-shadow:0 4px 14px #0006;white-space:nowrap}
.bub small{display:block;font:500 11px Inter,sans-serif;opacity:.7}.bub:after{content:'';position:absolute;left:50%;bottom:-6px;margin-left:-6px;border:6px solid transparent;border-bottom:0;border-top-color:#fffdf7}
#bNam{position:absolute;right:18px;bottom:150px;z-index:5;width:58px;height:58px;border-radius:50%;border:0;background:#fffdf7e8;font-size:28px;box-shadow:0 4px 16px #0007;cursor:pointer}`;
  document.head.appendChild(st);
  const b = document.createElement('button'); b.id = 'bNam'; b.title = 'Namaste (N)'; b.textContent = '🙏'; document.body.appendChild(b); b.onclick = () => namaste();
}
const BUB = [], _bv = new THREE.Vector3();
function bubble(obj, np, en, ms = 2600, up = 2.25) {
  let b = BUB.find(x => x.obj === obj);
  if (!b) { const el = document.createElement('div'); el.className = 'bub'; document.body.appendChild(el); b = { el, obj }; BUB.push(b); }
  b.el.innerHTML = np + (en ? '<small>' + en + '</small>' : ''); b.until = performance.now() + ms; b.up = up;
}
function updateBubbles() {
  const now = performance.now();
  for (let i = BUB.length - 1; i >= 0; i--) {
    const b = BUB[i]; if (now > b.until || !b.obj.parent) { b.el.remove(); BUB.splice(i, 1); continue; }
    b.obj.getWorldPosition(_bv); _bv.y += b.up; const d = _bv.distanceTo(camera.position); _bv.project(camera);
    if (_bv.z > 1 || d > 50) { b.el.style.display = 'none'; continue; }
    b.el.style.display = 'block'; b.el.style.transform = `translate(${(_bv.x + 1) / 2 * innerWidth}px,${(1 - _bv.y) / 2 * innerHeight}px) translate(-50%,-100%)`;
  }
}
const pal = () => S.char === 'female';
const REPLY = () => pick([['नमस्ते!', 'Namaste!'], [pal() ? 'नमस्ते दिदी!' : 'नमस्ते दाइ!', pal() ? 'Namaste, sister!' : 'Namaste, brother!'], ['सन्चै हुनुहुन्छ?', 'Are you well?'], ['कहाँ जाने?', 'Where are you off to?'], ['नमस्कार!', 'Namaskar!'], ['राम्रो यात्रा!', 'Have a good trip!']]);
const VENDOR = () => pick([['आउनुस्, हेर्नुस्!', 'Come, have a look!'], ['सस्तो छ, लिनुस्!', 'Cheap today, take some!'], ['ताजा फलफूल!', 'Fresh fruit!'], ['चिया खानुस्!', 'Have some tea!']]);
const FOOD = () => pick([['तातो मःम!', 'Hot momos!'], ['चिया तयार छ!', 'Tea is ready!'], ['सेल रोटी, ताजा!', 'Fresh sel roti!']]);
// everybody near you: walkers and people at stalls, food stands and schools
function nearPeople(r) {
  const out = [], v = new THREE.Vector3();
  for (const w of LIFE.walkers) { const d = Math.hypot(w.m.position.x - S.pos.x, w.m.position.z - S.pos.z); if (d < r) out.push({ m: w.m, w, d }); }
  for (const sp of LIFE.spots.values()) if (sp && sp.group) for (const q of sp.people) { q.m.getWorldPosition(v); const d = Math.hypot(v.x - S.pos.x, v.z - S.pos.z); if (d < r) out.push({ m: q.m, q, sp, d }); }
  return out.sort((a, b) => a.d - b.d);
}
function faceMe(m) { const v = new THREE.Vector3(); m.getWorldPosition(v); const h = Math.atan2(S.pos.x - v.x, -(S.pos.z - v.z)); m.rotation.y = -h - (m.parent && m.parent !== scene ? m.parent.rotation.y : 0); }
function poseNamaste(P, k) { P.armL.rotation.x = P.armR.rotation.x = .5 * k; P.armL.rotation.z = .32 * k; P.armR.rotation.z = -.32 * k; P.elbL.rotation.x = P.elbR.rotation.x = 1.9 * k; P.elbL.rotation.z = P.elbR.rotation.z = 0; P.head.rotation.x = .25 * k; }
function poseFlinch(P, k) { P.armL.rotation.x = P.armR.rotation.x = 1.9 * k; P.armL.rotation.z = -.4 * k; P.armR.rotation.z = .4 * k; P.elbL.rotation.x = P.elbR.rotation.x = .3; P.body.position.y = .12 * k; }
let namT = 0, namCool = 0;
function namaste() {
  if (namCool > 0 || !S.running) return; namCool = 1.2; namT = 2; if (player.userData.real) player.userData.until = LIFE.t + 2;
  bubble(player, 'नमस्ते!', 'Namaste!', 2200, S.walk ? 2.25 : S.veh === 'car' ? 2.4 : 2.3);
  nearPeople(16).slice(0, 5).forEach((p, i) => setTimeout(() => {
    if (!p.m.parent) return; const u = p.m.userData; u.react = 'namaste'; u.until = LIFE.t + 2.6; if (p.w) p.w.hold = 2.8; faceMe(p.m); const r = p.q && p.q.act === 'sell' && Math.random() < .5 ? VENDOR() : REPLY(); bubble(p.m, r[0], r[1], 2800);
    if (!u.met) { u.met = 1; FOUND.greet = (FOUND.greet || 0) + 1; store.set('hr_greet', FOUND.greet); }
  }, 350 + i * 380));
}
function hornReact() {
  const fx = Math.sin(S.heading * D2R), fz = -Math.cos(S.heading * D2R);
  nearPeople(18).forEach((p, i) => { const v = new THREE.Vector3(); p.m.getWorldPosition(v); const ahead = (v.x - S.pos.x) * fx + (v.z - S.pos.z) * fz; if (ahead < -2) return; const u = p.m.userData; u.react = 'flinch'; u.until = LIFE.t + .7; if (p.w) { p.w.hold = .8; p.w.dodgeT = 3; } if (i < 2 && Math.random() < .6) { const r = pick([['ओहो!', 'Oho!'], ['किन हर्न?', 'Why the horn?'], ['बिस्तारै!', 'Slow down!'], ['हत्तेरी!', 'Oh my!']]); bubble(p.m, r[0], r[1], 1800); } });
  for (const d of ANI.list) if (d.kind === 'dog' && Math.hypot(d.x - S.pos.x, d.z - S.pos.z) < 15) { d.state = 'bark'; d.t = 1.5; }
}
// people step aside for your bike or car, vendors call out to you, the odd word as you walk past
let chatT = 0;
function peopleTick(dt) {
  namCool -= dt; chatT -= dt;
  const moving = !S.walk && Math.abs(S.speed) > 1.5, fx = Math.sin(S.heading * D2R), fz = -Math.cos(S.heading * D2R);
  for (const w of LIFE.walkers) {
    const dx = w.m.position.x - S.pos.x, dz = w.m.position.z - S.pos.z, d = Math.hypot(dx, dz), ahead = dx * fx + dz * fz;
    if (moving && d < 12 && ahead > 0) w.dodgeT = 2.5;
    w.dodgeT = (w.dodgeT || 0) - dt; const want = w.dodgeT > 0 ? (w.side >= 0 ? 1.6 : -1.6) : 0; w.dodge = (w.dodge || 0) + (want - (w.dodge || 0)) * Math.min(1, dt * 3);
  }
  const now = LIFE.t;
  for (const p of nearPeople(20)) {
    const u = p.m.userData, P = p.m.parts;
    if (u.until > now) { if (!P) continue; const k = Math.min(1, (u.until - now) * 3, (now - (u.until - (u.react === 'namaste' ? 2.6 : .7))) * 4); if (u.react === 'namaste') poseNamaste(P, k); else poseFlinch(P, k); continue; }
    if (chatT < 0 && p.d < (p.q ? 7 : 2.6) && !u.chat) {
      u.chat = 1; chatT = 4;
      const r = p.q && p.q.act === 'sell' ? VENDOR() : p.q && p.q.act === 'cook' ? FOOD() : moving && Math.abs(S.speed) > 6 ? pick([['ए, बिस्तारै!', 'Hey, go slow!'], ['ध्यान दिनुस्!', 'Watch out!']]) : Math.random() < .5 ? REPLY() : pick([['माफ गर्नुस्', 'Excuse me'], ['आज घाम राम्रो छ', 'Lovely sun today']]);
      if (Math.random() < .55) bubble(p.m, r[0], r[1], 2400);
    }
  }
  if (namT > 0) { namT -= dt; if (S.walk && player.parts && player.parts.armL) poseNamaste(player.parts, Math.min(1, namT * 3, (2 - namT) * 5)); }
}
/* ---- clothes people wear in Nepal ---- */
const NP_FEM = ['#b71c1c', '#c2185b', '#ad1457', '#e65100', '#6a1b9a', '#00695c', '#d84315', '#f9a825', '#880e4f'], NP_MEN = ['#e8e2d0', '#f5f5f5', '#455a64', '#5d4037', '#1565c0', '#2e7d32', '#37474f', '#795548'];
function npOutfit(f) {
  if (!f && Math.random() < .07) return { top: '#7a1f1f', bottom: '#7a1f1f', monk: true };
  if (f) { const c = pick(NP_FEM); return { top: c, bottom: Math.random() < .5 ? c : pick(NP_FEM), shawl: Math.random() < .5 ? pick(['#f3e5ab', '#ffffff', '#ffcc80', '#f8bbd0']) : null }; }
  return { top: pick(NP_MEN), bottom: pick(['#263238', '#3e2723', '#424242', '#4e342e', '#d7ccc8']), cap: Math.random() < .38 ? 'topi' : null };
}
let _topi = null; function topiTex() { if (_topi) return _topi; _topi = cnv(128, 32, (g, w, h) => { g.fillStyle = '#f4ecdf'; g.fillRect(0, 0, w, h); const C = ['#b71c1c', '#1a237e', '#1b5e20', '#f9a825', '#4a148c', '#e65100']; for (let x = 0; x < w; x += 8) for (let y = 0; y < h; y += 8) { g.fillStyle = C[(x / 8 + y / 8 * 3) % C.length]; g.beginPath(); g.moveTo(x + 4, y); g.lineTo(x + 8, y + 4); g.lineTo(x + 4, y + 8); g.lineTo(x, y + 4); g.fill(); } }); return _topi; }
function dressNepali(m, o) {
  const H = m.parts.head;
  if (o.cap === 'topi') { const t = new THREE.Mesh(new THREE.CylinderGeometry(.095, .118, .11, 14), new THREE.MeshStandardMaterial({ map: topiTex(), roughness: .8 })); t.position.set(0, .12, .01); t.rotation.x = -.12; t.rotation.z = .08; H.add(t); }
  if (o.monk) { H.children.forEach(c => { if (c.material && c.material.color && c !== H.children[0] && c.geometry && c.geometry.type !== 'BoxGeometry' && c.position.y > 0) c.visible = false; }); const sash = new THREE.Mesh(new THREE.BoxGeometry(.5, .09, .3), hmat('#e8a33c', .8)); sash.position.y = 1.36; sash.rotation.z = .6; m.parts.body.add(sash); }
  if (o.shawl) { const s = new THREE.Mesh(new THREE.BoxGeometry(.44, .12, .28), hmat(o.shawl, .9)); s.position.y = 1.5; s.rotation.z = -.5; m.parts.body.add(s); }
  return m;
}
/* ---- street animals: dogs that nap and bark, cows that own the road, pigeons that take off ---- */
const ANI = { list: [], pig: null, pigs: [], t: 0 };
const amat = c => hmat(c, .9);
function makeDog() {
  const g = new THREE.Group(), c = pick(['#c8a070', '#8a5a32', '#2a2420', '#d9c4a0', '#a0703a']), m = amat(c), dk = amat('#2a2420');
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(.16, .5, 4, 8), m); body.rotation.x = Math.PI / 2; body.position.y = .45; g.add(body);
  const head = new THREE.Group(); head.position.set(0, .62, -.42); g.add(head);
  head.add(new THREE.Mesh(new THREE.SphereGeometry(.13, 10, 8), m)); const sn = new THREE.Mesh(new THREE.BoxGeometry(.09, .08, .14), m); sn.position.set(0, -.03, -.13); head.add(sn); const no = new THREE.Mesh(new THREE.SphereGeometry(.025, 6, 4), dk); no.position.set(0, -.01, -.2); head.add(no);
  for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.ConeGeometry(.045, .12, 4), m); e.position.set(s * .07, .12, .02); e.rotation.z = -s * .3; head.add(e); }
  const legs = []; for (const [x, z] of [[-.09, -.26], [.09, -.26], [-.09, .26], [.09, .26]]) { const l = new THREE.Group(); l.position.set(x, .4, z); const lm = new THREE.Mesh(new THREE.CylinderGeometry(.035, .03, .4, 6), m); lm.position.y = -.2; l.add(lm); g.add(l); legs.push(l); }
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(.02, .035, .3, 5), m); tail.position.set(0, .55, .4); tail.rotation.x = -.9; g.add(tail);
  g.add(shadowBlob(.5, .9)); g.parts = { body, head, legs, tail }; g.traverse(o => { if (o.isMesh) o.castShadow = true; }); return g;
}
function makeCow() {
  const g = new THREE.Group(), c = pick(['#f2efe8', '#e8e0d0', '#b08a60', '#ddd5c8']), m = amat(c), hn = amat('#d8cfb8'), dk = amat('#3a302a');
  const body = new THREE.Mesh(new THREE.BoxGeometry(.62, .62, 1.5), m); body.position.y = 1.0; g.add(body);
  const hump = new THREE.Mesh(new THREE.SphereGeometry(.22, 10, 8), m); hump.position.set(0, 1.35, -.45); g.add(hump);
  const head = new THREE.Group(); head.position.set(0, 1.15, -.88); g.add(head);
  const hd = new THREE.Mesh(new THREE.BoxGeometry(.3, .32, .5), m); hd.rotation.x = .5; head.add(hd); const mz = new THREE.Mesh(new THREE.BoxGeometry(.24, .16, .14), amat('#8a7a6a')); mz.position.set(0, -.18, -.22); head.add(mz);
  for (const s of [-1, 1]) { const h = new THREE.Mesh(new THREE.ConeGeometry(.04, .26, 6), hn); h.position.set(s * .13, .2, .05); h.rotation.z = -s * .7; head.add(h); const e = new THREE.Mesh(new THREE.BoxGeometry(.16, .05, .08), m); e.position.set(s * .2, .06, .08); head.add(e); }
  const legs = []; for (const [x, z] of [[-.2, -.6], [.2, -.6], [-.2, .6], [.2, .6]]) { const l = new THREE.Group(); l.position.set(x, .72, z); const lm = new THREE.Mesh(new THREE.CylinderGeometry(.07, .06, .72, 7), m); lm.position.y = -.36; l.add(lm); const hf = new THREE.Mesh(new THREE.CylinderGeometry(.065, .07, .08, 7), dk); hf.position.y = -.7; l.add(hf); g.add(l); legs.push(l); }
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(.02, .02, .7, 5), m); tail.position.set(0, .85, .78); tail.rotation.x = .15; g.add(tail);
  g.add(shadowBlob(1, 1.9)); g.parts = { body, head, legs, tail }; g.traverse(o => { if (o.isMesh) o.castShadow = true; }); return g;
}
function spawnAnimal() {
  const near = []; for (const sg of gridNear(W.grid, S.pos.x + (Math.random() - .5) * 180, S.pos.z + (Math.random() - .5) * 180)) if (sg.way.hs.every(h => !h)) near.push(sg);
  if (!near.length) return; const sg = pick(near), t = Math.random(), x0 = sg.a[0] + (sg.b[0] - sg.a[0]) * t, z0 = sg.a[1] + (sg.b[1] - sg.a[1]) * t;
  if (Math.hypot(x0 - S.pos.x, z0 - S.pos.z) < 35) return;
  const cows = ANI.list.filter(a => a.kind === 'cow').length, minor = /residential|unclassified|tertiary|living_street|service|track/.test(sg.way.t.highway);
  const kind = cows < 2 && minor && Math.random() < .3 ? 'cow' : 'dog', L = Math.hypot(sg.b[0] - sg.a[0], sg.b[1] - sg.a[1]) || 1, ux = (sg.b[0] - sg.a[0]) / L, uz = (sg.b[1] - sg.a[1]) / L;
  const off = kind === 'cow' ? (Math.random() - .5) * sg.w * .6 : (sg.w / 2 + .6 + Math.random() * 1.2) * (Math.random() < .5 ? 1 : -1), x = x0 - uz * off, z = z0 + ux * off;
  if (buildingAt(x, z) > 0) return;
  const m = kind === 'cow' ? makeCow() : makeDog(); scene.add(m);
  ANI.list.push({ kind, m, x, z, h: Math.random() * Math.PI * 2, state: kind === 'dog' && Math.random() < .6 ? 'nap' : 'walk', t: 2 + Math.random() * 6, v: kind === 'cow' ? .35 : .9, ph: Math.random() * 6 });
}
function animalsTick(dt) {
  if (!inNepal() && ANI.list.length === 0 && Math.random() > .3) return;
  const want = inNepal() ? (S.gfx === 'high' ? 8 : 5) : 3;
  if (ANI.list.length < want && Math.random() < .05) spawnAnimal();
  for (let i = ANI.list.length - 1; i >= 0; i--) {
    const a = ANI.list[i], P = a.m.parts, d = Math.hypot(a.x - S.pos.x, a.z - S.pos.z);
    if (d > 220) { scene.remove(a.m); ANI.list.splice(i, 1); continue; }
    a.t -= dt; a.ph += dt;
    if (a.kind === 'dog') {
      if (a.state === 'nap' && d < 5 && Math.abs(S.speed) > 4) { a.state = 'bark'; a.t = 1.6; }
      if (a.state === 'bark') { a.h = Math.atan2(S.pos.x - a.x, -(S.pos.z - a.z)); P.head.position.y = .62 + Math.abs(Math.sin(a.ph * 14)) * .05; if (!a.barked) { a.barked = 1; bubble(a.m, 'भुक् भुक्!', 'Woof woof!', 1400, 1.1); beep(260, .08); setTimeout(() => beep(240, .08), 160); } if (a.t < 0) { a.state = 'walk'; a.t = 4; a.barked = 0; } }
      else if (a.state === 'nap') { P.body.position.y = .22; P.head.position.y = .3; P.legs.forEach(l => l.rotation.x = 1.45); P.tail.rotation.z = Math.sin(a.ph) * .2; if (a.t < 0 && Math.random() < .3) { a.state = 'walk'; a.t = 5 + Math.random() * 6; } else if (a.t < 0) a.t = 4; }
      else { P.body.position.y = .45; P.head.position.y = .62; const nx = a.x + Math.sin(a.h) * a.v * dt, nz = a.z - Math.cos(a.h) * a.v * dt; if (buildingAt(nx, nz) > 0 || Math.random() < dt * .25) a.h += (Math.random() - .5) * 2.5; else { a.x = nx; a.z = nz; } P.legs.forEach((l, k) => l.rotation.x = Math.sin(a.ph * 9 + (k % 2 ? 0 : Math.PI) + (k > 1 ? Math.PI : 0)) * .5); P.tail.rotation.z = Math.sin(a.ph * 8) * .5; if (a.t < 0) { a.state = 'nap'; a.t = 6 + Math.random() * 10; } }
    } else {
      // cows wander very slowly and chew; drivers have to go round them
      if (a.t < 0) { a.state = a.state === 'walk' ? 'stand' : 'walk'; a.t = 4 + Math.random() * 8; if (a.state === 'walk') a.h += (Math.random() - .5) * 1.5; }
      if (a.state === 'walk') { const nx = a.x + Math.sin(a.h) * a.v * dt, nz = a.z - Math.cos(a.h) * a.v * dt; if (buildingAt(nx, nz) > 0) a.h += 1.5; else { a.x = nx; a.z = nz; } P.legs.forEach((l, k) => l.rotation.x = Math.sin(a.ph * 4 + (k % 2 ? 0 : Math.PI) + (k > 1 ? Math.PI : 0)) * .25); }
      else P.head.rotation.x = .4 + Math.sin(a.ph * 3) * .06;
      P.tail.rotation.z = Math.sin(a.ph * 1.7) * .3;
      if (!S.walk && d < 3.2) { const fx = Math.sin(S.heading * D2R), fz = -Math.cos(S.heading * D2R); if ((a.x - S.pos.x) * fx + (a.z - S.pos.z) * fz > 0) { S.speed *= .6; if (!a.warned) { a.warned = 1; tip('A cow on the road! Cows are sacred in Nepal: slow down and go round.', 2600); bubble(a.m, 'म्बाँ…', 'Moo…', 1500, 1.9); } } }
      else if (d > 10) a.warned = 0;
    }
    a.m.position.set(a.x, terrainE(a.x, a.z), a.z); a.m.rotation.y = -a.h;
  }
  pigeonsTick(dt);
}
// pigeons on stone squares: they peck about and fly off in a flock when you come close
function pigeonsTick(dt) {
  if (!ANI.pig) {
    const g = new THREE.ConeGeometry(.07, .26, 5); g.rotateX(Math.PI / 2); const wing = new THREE.BoxGeometry(.34, .01, .1); wing.translate(0, .03, 0);
    ANI.pig = new THREE.InstancedMesh(mergeGeometries([g.toNonIndexed(), wing.toNonIndexed()]), new THREE.MeshStandardMaterial({ color: 0x8a8f98, roughness: .8 }), 60); ANI.pig.count = 0; ANI.pig.frustumCulled = false; scene.add(ANI.pig);
  }
  if (!ANI.pigs.length || Math.hypot(ANI.px - S.pos.x, ANI.pz - S.pos.z) > 160) { // settle a flock on the nearest square
    let best = null, bd = 150; for (const r of NP_PLAZAS) { let cx = 0, cz = 0; r.forEach(p => { cx += p[0]; cz += p[1]; }); cx /= r.length; cz /= r.length; const d = Math.hypot(cx - S.pos.x, cz - S.pos.z); if (d < bd) { bd = d; best = { r, cx, cz }; } }
    ANI.pigs = []; ANI.pig.count = 0; if (!best) return; ANI.px = best.cx; ANI.pz = best.cz; ANI.ring = best.r;
    for (let i = 0; i < 40; i++) { const x = best.cx + (Math.random() - .5) * 14, z = best.cz + (Math.random() - .5) * 14; ANI.pigs.push({ x, z, y: 0, gx: x, gz: z, vy: 0, h: Math.random() * 6, fly: 0 }); }
    ANI.pig.count = ANI.pigs.length;
  }
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(1, 1, 1), p3 = new THREE.Vector3(), t = LIFE.t;
  ANI.pigs.forEach((b, i) => {
    const d = Math.hypot(b.x - S.pos.x, b.z - S.pos.z);
    if (!b.fly && d < (S.walk ? 4 : 9)) { b.fly = 6 + Math.random() * 3; b.h = Math.atan2(b.x - S.pos.x, -(b.z - S.pos.z)) + (Math.random() - .5); }
    if (b.fly > 0) { b.fly -= dt; const up = b.fly > 3 ? 1 : -1; b.y = Math.max(0, b.y + up * dt * 3.5); b.x += Math.sin(b.h) * dt * 6; b.z -= Math.cos(b.h) * dt * 6; if (b.fly < 3) b.h += dt * 1.2; if (b.fly <= 0) { b.fly = 0; b.y = 0; } }
    else if (Math.random() < dt * .4) b.h += (Math.random() - .5) * 2;
    sc.set(1, 1, b.fly > 0 ? .6 + Math.abs(Math.sin(t * 18 + i)) : 1); e.set(b.fly > 0 ? 0 : Math.max(0, Math.sin(t * 3 + i * 1.7)) * .5, -b.h, 0);
    p3.set(b.x, terrainE(b.x, b.z) + .1 + b.y, b.z); M.compose(p3, q.setFromEuler(e), sc); ANI.pig.setMatrixAt(i, M);
  });
  ANI.pig.instanceMatrix.needsUpdate = true;
}
/* ---- places found: temples, squares and landmarks you reach are collected ---- */
const FOUND = { set: new Set(store.get('hr_found', [])), greet: store.get('hr_greet', 0) }; let foundT = 0;
function foundTick(dt) {
  if ((foundT -= dt) > 0) return; foundT = .7;
  for (const p of W.pois) {
    if (!/temple|place|historic|tourism|monument|museum|park|river|tree/.test(p.kind) || !p.name) continue;
    if (Math.hypot(p.x - S.pos.x, p.z - S.pos.z) > 28) continue;
    const [lon, lat] = toLL(p.x, p.z), key = p.name + '@' + lat.toFixed(3) + ',' + lon.toFixed(3); if (FOUND.set.has(key)) continue;
    FOUND.set.add(key); store.set('hr_found', [...FOUND.set].slice(-500)); tip('📍 New place found: ' + p.name + ' · ' + FOUND.set.size + ' place' + (FOUND.set.size > 1 ? 's' : '') + ' found so far', 3200); beep(880, .08); setTimeout(() => beep(1320, .12), 110); break;
  }
}
FRAME_HOOKS.push(dt => { if (!S.running || INSIDE) return; peopleTick(dt); animalsTick(dt); foundTick(dt); updateBubbles(); });


/* ================= GRAPHICS: normal maps, raymarched clouds, lamp light falloff, GPU particles, light trails, motion blur ================= */
// bumpy surfaces: a normal map made from each texture's own light and dark (bricks, stone joints, window frames stand out in the light)
function normalFrom(tex, k = 2) {
  const src = tex.image, w = src.width, h = src.height, d = src.getContext('2d').getImageData(0, 0, w, h).data, L = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) L[i] = (d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11) / 255;
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), o = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const l = (xx, yy) => L[((yy + h) % h) * w + ((xx + w) % w)], dx = (l(x + 1, y) - l(x - 1, y)) * k, dy = (l(x, y + 1) - l(x, y - 1)) * k, n = 1 / Math.hypot(dx, dy, 1), j = (y * w + x) * 4;
    o.data[j] = (-dx * n * .5 + .5) * 255; o.data[j + 1] = (dy * n * .5 + .5) * 255; o.data[j + 2] = (n * .5 + .5) * 255; o.data[j + 3] = 255;
  }
  g.putImageData(o, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = tex.wrapS; t.wrapT = tex.wrapT; t.repeat.copy(tex.repeat); t.anisotropy = 8; t.colorSpace = THREE.NoColorSpace; return t;
}
(function upgradeMaterials() {
  const aniso = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  const bump = (m, k, sc) => { if (!m || !m.map || !m.map.image || !m.map.image.getContext) return; m.map.anisotropy = aniso; m.normalMap = normalFrom(m.map, k); m.normalScale.set(sc, sc); m.needsUpdate = true; };
  for (const k in FACADE) { bump(FACADE[k], k === 'glass' ? 1 : 3, k === 'newari' || k === 'brick' ? 1.2 : .8); if (k === 'glass') { FACADE[k].metalness = .6; FACADE[k].roughness = .15; } }
  bump(MAT.plaza, 3, 1); bump(MAT.kerb, 2, .6); bump(MAT.side, 2, .6);
  for (const s of ['hw', 'major', 'minor', 'paving', 'dirt', 'cycle', 'plain']) { const m = MAT['road_' + s]; if (m) { bump(m, s === 'paving' ? 3 : 1.5, s === 'paving' ? 1 : .5); m.roughness = .78; } }
})();

// 3D clouds drawn by ray marching through a layer of noise in the sky; light comes from the real sun
const RCLOUD = new THREE.Mesh(new THREE.SphereGeometry(4000, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, transparent: true, depthWrite: false, fog: false,
  uniforms: { uTime: { value: 0 }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uCam: { value: new THREE.Vector3() }, uCover: { value: .42 }, uLight: { value: new THREE.Color(1, 1, 1) }, uShade: { value: new THREE.Color(.55, .6, .7) } },
  vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
  fragmentShader: `uniform float uTime, uCover; uniform vec3 uSun, uCam, uLight, uShade; varying vec3 vW;
float h3(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
float fbm(vec3 p) { float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * n3(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= .5; } return s; }
float dens(vec3 p) { vec3 q = p * .0016 + vec3(uTime * .012, 0., uTime * .004); float h = clamp((p.y - 900.) / 700., 0., 1.); float shape = smoothstep(0., .25, h) * smoothstep(1., .55, h); return max(0., fbm(q) - (1. - uCover)) * shape * 2.2; }
void main() {
  vec3 rd = normalize(vW - uCam); if (rd.y < .02) discard;
  float t0 = (900. - uCam.y) / rd.y, t1 = (1600. - uCam.y) / rd.y; t0 = max(t0, 0.); if (t1 < 0.) discard;
  float st = (t1 - t0) / 22., T = 1.; vec3 col = vec3(0.); float t = t0 + st * h3(vW * .37);
  for (int i = 0; i < 22; i++) { vec3 p = uCam + rd * t; float d = dens(p); if (d > .01) { float ds = dens(p + uSun * 120.); vec3 c = mix(uShade, uLight, exp(-ds * 2.5)); float a = 1. - exp(-d * st * .012); col += T * a * c; T *= 1. - a; if (T < .03) break; } t += st; }
  float fade = smoothstep(.02, .15, rd.y); gl_FragColor = vec4(col / max(1. - T, .001), (1. - T) * fade); }`
}));
RCLOUD.renderOrder = -1; RCLOUD.frustumCulled = false; scene.add(RCLOUD);

// street lamps light up the road around them at night (light gets weaker with distance, like real lamps)
const LPOOL = []; for (let i = 0; i < 8; i++) { const l = new THREE.PointLight(0xffc98a, 0, 26, 2); scene.add(l); LPOOL.push(l); }
const LBULB = new THREE.InstancedMesh(new THREE.SphereGeometry(.22, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffe2b0 }), 200); LBULB.count = 0; LBULB.frustumCulled = false; scene.add(LBULB);
let lampT = 0;
function lampTick(dt) {
  if ((lampT -= dt) > 0) return; lampT = .4;
  const night = !/day|golden/.test(S.time), near = [];
  if (LAMPS.length > 20000) LAMPS.splice(0, LAMPS.length - 20000);
  if (night) for (const L of LAMPS) { const d = Math.hypot(L[0] - S.pos.x, L[1] - S.pos.z); if (d < 160) near.push([d, L]); }
  near.sort((a, b) => a[0] - b[0]);
  LPOOL.forEach((l, i) => { const n = near[i]; if (!n) { l.intensity = 0; return; } const [x, z, h] = n[1]; l.position.set(x, terrainE(x, z) + h - .4, z); l.intensity = 38; });
  const M = new THREE.Matrix4(); let c = 0; for (const [, L] of near) { if (c >= 200) break; M.makeTranslation(L[0], terrainE(L[0], L[1]) + L[2] - .3, L[1]); LBULB.setMatrixAt(c++, M); } LBULB.count = c; LBULB.instanceMatrix.needsUpdate = true;
}

// GPU particles: exhaust smoke and road dust. The graphics chip moves and fades every puff; we only say where and when each starts
const PN = 700, PGEO = new THREE.BufferGeometry(), pStart = new Float32Array(PN * 3), pVel = new Float32Array(PN * 3), pBirth = new Float32Array(PN).fill(-99), pKind = new Float32Array(PN);
PGEO.setAttribute('position', new THREE.BufferAttribute(pStart, 3)); PGEO.setAttribute('vel', new THREE.BufferAttribute(pVel, 3)); PGEO.setAttribute('birth', new THREE.BufferAttribute(pBirth, 1)); PGEO.setAttribute('kind', new THREE.BufferAttribute(pKind, 1));
const PMAT = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uTime: { value: 0 }, uTex: { value: smokeTex() }, uScale: { value: 600 }, uB: { value: 1 } },
  vertexShader: 'attribute vec3 vel; attribute float birth, kind; uniform float uTime, uScale; varying float vA, vK; void main() { float age = uTime - birth, life = kind > .5 ? 1.6 : 2.4; vA = age < 0. || age > life ? 0. : (1. - age / life) * (kind > .5 ? .4 : .22); vK = kind; vec3 p = position + vel * age + vec3(0., (kind > .5 ? .2 : .55) * age * age, 0.); vec4 mv = modelViewMatrix * vec4(p, 1.); gl_PointSize = (kind > .5 ? .7 + age * .6 : .18 + age * .5) * uScale / -mv.z; gl_Position = projectionMatrix * mv; }',
  fragmentShader: 'uniform sampler2D uTex; uniform float uB; varying float vA, vK; void main() { vec4 t = texture2D(uTex, gl_PointCoord); vec3 c = vK > .5 ? vec3(.62, .52, .4) : vec3(.72, .72, .74); gl_FragColor = vec4(c * uB, t.a * vA); }' });
const PTS = new THREE.Points(PGEO, PMAT); PTS.frustumCulled = false; scene.add(PTS);
let pHead = 0, pAcc = 0, pClock = 0;
function emit(x, y, z, vx, vy, vz, kind) { const i = pHead; pHead = (pHead + 1) % PN; pStart.set([x, y, z], i * 3); pVel.set([vx, vy, vz], i * 3); pBirth[i] = pClock; pKind[i] = kind; }
function particlesTick(dt) {
  pClock += dt; PMAT.uniforms.uTime.value = pClock; PMAT.uniforms.uB.value = S.time === 'night' ? .18 : S.time === 'day' ? 1 : .75; PMAT.uniforms.uScale.value = innerHeight * .9;
  if (S.walk || INSIDE) return;
  const sp = Math.abs(S.speed), fx = Math.sin(S.heading * D2R), fz = -Math.cos(S.heading * D2R), rx = -fz, rz = fx, car = S.veh === 'car', moto = !car && S.veh !== 'bike' && S.veh !== 'cycle';
  pAcc += dt * ((car ? 10 : moto ? 8 : 0) + (S.onRoad ? 0 : sp * 3)); let n = Math.floor(pAcc); pAcc -= n; if (n > 12) n = 12;
  for (let k = 0; k < n; k++) {
    const off = !S.onRoad && Math.random() < .7, back = car ? 2.3 : 1, side = car ? .5 : .18, x = S.pos.x - fx * back + rx * side * (off ? (Math.random() - .5) * 3 : 1), z = S.pos.z - fz * back + rz * side * (off ? (Math.random() - .5) * 3 : 1);
    emit(x, S.y + (off ? .15 : .35), z, -fx * (1 + sp * .15) + (Math.random() - .5), Math.random() * .3, -fz * (1 + sp * .15) + (Math.random() - .5), off ? 1 : 0);
  }
  PGEO.attributes.position.needsUpdate = PGEO.attributes.vel.needsUpdate = PGEO.attributes.birth.needsUpdate = PGEO.attributes.kind.needsUpdate = true;
}

// light trails: at night your tail lights leave a glowing red streak when you go fast
const TRN = 48, TGEO = new THREE.BufferGeometry(), tPos = new Float32Array(TRN * 2 * 3), tA = new Float32Array(TRN * 2), tHist = [];
const tIdx = []; for (let i = 0; i < TRN - 1; i++) { const a = i * 2; tIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
TGEO.setAttribute('position', new THREE.BufferAttribute(tPos, 3)); TGEO.setAttribute('alpha', new THREE.BufferAttribute(tA, 1)); TGEO.setIndex(tIdx);
const TRAIL = new THREE.Mesh(TGEO, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uOn: { value: 0 } }, vertexShader: 'attribute float alpha; varying float vA; void main() { vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'uniform float uOn; varying float vA; void main() { gl_FragColor = vec4(1., .08, .04, vA * uOn); }' }));
TRAIL.frustumCulled = false; scene.add(TRAIL);
function trailTick(dt) {
  const on = !S.walk && !INSIDE && !/day/.test(S.time) && Math.abs(S.speed) > 8;
  TRAIL.material.uniforms.uOn.value += ((on ? 1 : 0) - TRAIL.material.uniforms.uOn.value) * Math.min(1, dt * 3);
  const fx = Math.sin(S.heading * D2R), fz = -Math.cos(S.heading * D2R), back = S.veh === 'car' ? 2.15 : .95;
  tHist.unshift([S.pos.x - fx * back, S.y + (S.veh === 'car' ? .78 : .85), S.pos.z - fz * back, -fz, fx]); if (tHist.length > TRN) tHist.length = TRN;
  for (let i = 0; i < TRN; i++) { const h = tHist[Math.min(i, tHist.length - 1)], w = (S.veh === 'car' ? .7 : .08) + .05; tPos.set([h[0] + h[3] * w, h[1], h[2] + h[4] * w, h[0] - h[3] * w, h[1], h[2] - h[4] * w], i * 6); tA[i * 2] = tA[i * 2 + 1] = .7 * (1 - i / TRN); }
  TGEO.attributes.position.needsUpdate = TGEO.attributes.alpha.needsUpdate = true;
}

FRAME_HOOKS.push(dt => {
  if (!S.running) return;
  const hi = S.gfx === 'high', U = RCLOUD.material.uniforms;
  RCLOUD.visible = hi && S.time !== 'night'; clouds.visible = !RCLOUD.visible;
  if (RCLOUD.visible) { RCLOUD.position.copy(camera.position); U.uCam.value.copy(camera.position); U.uTime.value += dt; U.uSun.value.copy(sunDir); const gold = S.time !== 'day'; U.uLight.value.setRGB(1, gold ? .82 : .98, gold ? .62 : .95); U.uShade.value.setRGB(gold ? .5 : .55, gold ? .45 : .6, gold ? .5 : .7); }
  lampTick(dt); particlesTick(dt); trailTick(dt);
  const amt = INSIDE || S.walk ? 0 : Math.max(0, Math.min(.06, (Math.abs(S.speed) - 18) / 600)); blurPass.enabled = hi && amt > .002; blurPass.uniforms.amt.value = amt;
});
