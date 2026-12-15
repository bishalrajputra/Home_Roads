// Home Roads · Real 3D (test): walk through a real place made from Google's photorealistic 3D city data.
// Build: see src/README.md (bundled into js/real3d.bundle.js with esbuild).
import * as THREE from 'three';
import { TilesRenderer } from '3d-tiles-renderer';
import { CesiumIonAuthPlugin, GoogleCloudAuthPlugin, GLTFExtensionsPlugin, ReorientationPlugin } from '3d-tiles-renderer/plugins';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

const $ = id => document.getElementById(id);
const D2R = Math.PI / 180;
const DETAIL = 3; // smaller = sharper 3D near you (the Google plugin would set 20, which stays blurry at street level)
const store = { get(k, d) { try { const v = localStorage.getItem('hr_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('hr_' + k, JSON.stringify(v)); } catch (e) { } } };
let tipT; function tip(m, ms = 3000) { const t = $('tip'); t.textContent = m; t.classList.add('show'); clearTimeout(tipT); tipT = setTimeout(() => t.classList.remove('show'), ms); }

// places to try first (lat, lon)
const PLACES = [
  { n: 'Nyatapola (5-storey temple), Bhaktapur', lat: 27.67139, lon: 85.42861, hdg: 0 },
  { n: 'Bhaktapur Durbar Square', lat: 27.67222, lon: 85.42806, hdg: 90 },
  { n: 'Suryabinayak Temple', lat: 27.6563, lon: 85.4234, hdg: 0 }
];
const hp = location.hash.match(/p=([-\d.]+),([-\d.]+)/);
let place = hp ? { n: 'Your place', lat: +hp[1], lon: +hp[2], hdg: 0 } : store.get('r3dPlace', PLACES[0]);

/* ---------- renderer, scene, light ---------- */
const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0xbfd8ef); scene.fog = new THREE.Fog(0xbfd8ef, 900, 6000);
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, .3, 30000);
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8577, 1.9));
const sun = new THREE.DirectionalLight(0xfff2dd, 1.5); sun.position.set(-300, 500, 250); scene.add(sun);
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); if (tiles) tiles.setResolutionFromRenderer(camera, renderer); });

/* ---------- Google photorealistic 3D tiles ---------- */
let tiles = null, failed = false;
function startTiles(key) {
  if (tiles) { scene.remove(tiles.group); tiles.dispose(); }
  failed = false; ground.ok = false;
  tiles = new TilesRenderer();
  // a Google Maps key (starts with AIza) or a free Cesium ion token (long text starting eyJ), which streams the same Google 3D
  if (/^AIza/.test(key)) tiles.registerPlugin(new GoogleCloudAuthPlugin({ apiToken: key, autoRefreshToken: true }));
  else tiles.registerPlugin(new CesiumIonAuthPlugin({ apiToken: key, assetId: '2275207', autoRefreshToken: true }));
  const draco = new DRACOLoader().setDecoderPath('./vendor/draco/');
  tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader: draco }));
  tiles.registerPlugin(new ReorientationPlugin({ lat: place.lat * D2R, lon: place.lon * D2R, height: 0, recenter: true }));
  tiles.lruCache.maxBytesSize = 0.8 * 2 ** 30; tiles.lruCache.minBytesSize = 0.6 * 2 ** 30;
  tiles.setCamera(camera); tiles.setResolutionFromRenderer(camera, renderer);
  // the photo 3D has no light information: show it exactly as photographed (otherwise it turns dark and bluish)
  // the scans come without surface directions: work them out so walls and roofs catch the sun differently (real depth),
  // with soft light so the photo keeps its own colours
  tiles.addEventListener('load-model', ({ scene: sc }) => sc.traverse(o => { if (!o.material) return; const m = o.material; if (o.geometry && !o.geometry.attributes.normal) o.geometry.computeVertexNormals(); o.material = new THREE.MeshLambertMaterial({ map: m.map || null, color: m.map ? 0xffffff : (m.color || 0xcccccc) }); m.dispose(); }));
  // sharper 3D keeps arriving for a while: until the player moves, keep re-finding the ground on the newest detail
  tiles.addEventListener('tiles-load-end', () => { if (!ground.ok || ground.moved) return; if (performance.now() - ground.t0 < 30000) { spawn(); ground.settle = 2; } });
  tiles.addEventListener('load-error', e => {
    const msg = String((e && (e.error && e.error.message)) || '');
    console.warn('tiles error', e);
    if (!failed && /40[03]|key|denied|forbidden|PERMISSION|billing/i.test(msg + ' ' + (e.url || ''))) { failed = true; $('keybox').classList.remove('hidden'); $('kerr').textContent = (/^AIza/.test(key) ? 'Google refused the key. Check that the Map Tiles API is enabled, billing is on, and this website is allowed for the key. (' : 'Cesium ion refused the token. Check that it is copied fully and that Google Photorealistic 3D Tiles is in your ion account (Asset Depot). (') + msg.slice(0, 120) + ')'; }
  });
  scene.add(tiles.group);
  $('loading').classList.remove('hidden'); $('loading').textContent = 'Loading real 3D of ' + place.n + '…';
}

/* ---------- ground and walls: rays against the real 3D ---------- */
const ray = new THREE.Raycaster(); const DOWN = new THREE.Vector3(0, -1, 0);
const ground = { ok: false };
function hitDown(x, z, fromY) { if (!tiles) return null; ray.set(new THREE.Vector3(x, fromY, z), DOWN); ray.far = 6000; ray.firstHitOnly = true; const h = ray.intersectObject(tiles.group, true)[0]; return h ? h.point.y : null; }
function hitAhead(p, dir, dist) { if (!tiles) return false; ray.set(new THREE.Vector3(p.x, p.y + .9, p.z), dir); ray.far = dist; const h = ray.intersectObject(tiles.group, true)[0]; return !!h; }

// start on open ground next to the place (not on top of the temple): the lowest nearby spot, closest to the middle
function spawn() {
  let best = null; for (let i = -5; i <= 5; i++) for (let j = -5; j <= 5; j++) { const x = i * 7, z = j * 7, y = hitDown(x, z, 5000); if (y == null) continue; const sc = y + Math.hypot(x, z) * .02; if (!best || sc < best[3]) best = [x, y, z, sc]; }
  if (!best) return false; P.pos.set(best[0], 0, best[2]); P.y = best[1]; P.vy = 0;
  if (Math.hypot(P.pos.x, P.pos.z) > 1) { cam.yaw = Math.atan2(P.pos.x, P.pos.z); P.hdg = Math.atan2(-P.pos.x, -P.pos.z); } // look at the place
  return true;
}

/* ---------- realistic animated person (walk / run / idle) ---------- */
const P = { pos: new THREE.Vector3(0, 0, 0), y: 0, hdg: place.hdg || 0, speed: 0, model: null, mixer: null, act: {}, cur: null, vy: 0 };
const keys = {};
const gl = new GLTFLoader();
gl.load('./assets/people/Soldier.glb', g => {
  const m = cloneSkinned(g.scene); m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  P.model = m; scene.add(m); P.mixer = new THREE.AnimationMixer(m);
  for (const c of g.animations) P.act[c.name] = P.mixer.clipAction(c);
  play('Idle');
}, undefined, e => console.warn('person', e));
function play(n) { const a = P.act[n]; if (!a || P.cur === a) return; a.reset().fadeIn(.25).play(); if (P.cur) P.cur.fadeOut(.25); P.cur = a; }

/* ---------- camera: behind the person, or free flying ---------- */
const cam = { yaw: 0, pitch: .32, dist: 6, fly: false, fp: new THREE.Vector3(0, 300, 0) };
let drag = null;
renderer.domElement.addEventListener('pointerdown', e => { drag = [e.clientX, e.clientY]; renderer.domElement.setPointerCapture(e.pointerId); });
renderer.domElement.addEventListener('pointermove', e => { if (!drag) return; cam.yaw -= (e.clientX - drag[0]) * .005; cam.pitch = Math.max(-.2, Math.min(1.35, cam.pitch + (e.clientY - drag[1]) * .004)); drag = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('pointerup', () => drag = null);
renderer.domElement.addEventListener('wheel', e => { cam.dist = Math.max(2.5, Math.min(cam.fly ? 2000 : 60, cam.dist * (e.deltaY > 0 ? 1.12 : .89))); }, { passive: true });
const KM = { KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', ShiftLeft: 'run', ShiftRight: 'run', Space: 'jump', KeyQ: 'rise', KeyE: 'sink' };
addEventListener('keydown', e => { if (e.target.tagName === 'INPUT') return; if (KM[e.code]) { keys[KM[e.code]] = true; e.preventDefault(); } if (e.code === 'KeyV') toggleFly(); });
addEventListener('keyup', e => { if (KM[e.code]) keys[KM[e.code]] = false; });
function toggleFly() { cam.fly = !cam.fly; if (cam.fly) { cam.fp.set(P.pos.x, P.y + 60, P.pos.z); cam.pitch = .7; } else cam.pitch = .32; $('bFly').classList.toggle('on', cam.fly); tip(cam.fly ? 'Drone camera: W A S D to fly, Q up, E down, drag to look. Press V to walk again.' : 'Walking again.'); }

/* ---------- main loop ---------- */
const clock = new THREE.Clock(); let groundT = 0;
function frame() {
  requestAnimationFrame(frame); const dt = Math.min(.05, clock.getDelta());
  const fwd = new THREE.Vector3(-Math.sin(cam.yaw), 0, -Math.cos(cam.yaw)), right = new THREE.Vector3(-fwd.z, 0, fwd.x);
  if (!ground.ok && tiles && (groundT += dt) > .5) { groundT = 0; const g = hitDown(P.pos.x, P.pos.z, 5000); if (g != null) {
    // start on open ground next to the place (not on top of the temple): the lowest nearby spot, closest to the middle
    if (!spawn()) P.y = g;
    ground.ok = true; ground.settle = 6; ground.t0 = performance.now(); ground.moved = false; $('loading').classList.add('hidden'); tip('Welcome to ' + place.n + '. W A S D to walk, Shift to run, drag to look around, V for the drone camera.', 5000); } }
  if (cam.fly) {
    const sp = (keys.run ? 120 : 40) * dt, look = new THREE.Vector3(-Math.sin(cam.yaw) * Math.cos(cam.pitch), -Math.sin(cam.pitch), -Math.cos(cam.yaw) * Math.cos(cam.pitch));
    if (keys.up) cam.fp.addScaledVector(look, sp); if (keys.down) cam.fp.addScaledVector(look, -sp);
    if (keys.left) cam.fp.addScaledVector(right, -sp); if (keys.right) cam.fp.addScaledVector(right, sp);
    if (keys.rise) cam.fp.y += sp; if (keys.sink) cam.fp.y -= sp;
    camera.position.copy(cam.fp); camera.lookAt(cam.fp.clone().add(look));
    if (P.model) play('Idle');
  } else if (ground.ok) {
    const mv = new THREE.Vector3(); if (keys.up) mv.add(fwd); if (keys.down) mv.sub(fwd); if (keys.left) mv.sub(right); if (keys.right) mv.add(right);
    const moving = mv.lengthSq() > 0; if (moving) ground.moved = true; const want = moving ? (keys.run ? 5.5 : 1.7) : 0;
    P.speed += (want - P.speed) * Math.min(1, dt * 8);
    if (moving) { mv.normalize(); const th = Math.atan2(mv.x, mv.z); let d = th - P.hdg; d = Math.atan2(Math.sin(d), Math.cos(d)); P.hdg += d * Math.min(1, dt * 10); }
    if (P.speed > .05) {
      const dir = new THREE.Vector3(Math.sin(P.hdg), 0, Math.cos(P.hdg)), step = P.speed * dt;
      const nx = P.pos.x + dir.x * step, nz = P.pos.z + dir.z * step;
      const g = hitDown(nx, nz, P.y + 1.6); // ground ahead, at most a step up
      if (!hitAhead(new THREE.Vector3(P.pos.x, P.y, P.pos.z), dir, .6) && g != null && g < P.y + .7) { P.pos.x = nx; P.pos.z = nz; }
    }
    if (ground.settle > 0) { ground.settle -= dt; const gs = hitDown(P.pos.x, P.pos.z, P.y + 40); if (gs != null) P.y = gs; } // finer 3D arrives: settle on it
    const g = hitDown(P.pos.x, P.pos.z, P.y + 1.6); if (g != null) { if (g < P.y - .05) { P.vy -= 9.8 * dt; P.y = Math.max(g, P.y + P.vy * dt); } else { P.vy = 0; P.y = g; } }
    if (P.model) { P.model.position.set(P.pos.x, P.y, P.pos.z); P.model.rotation.y = P.hdg + Math.PI; play(P.speed > 3.2 ? 'Run' : P.speed > .3 ? 'Walk' : 'Idle'); }
    const tgt = new THREE.Vector3(P.pos.x, P.y + 1.5, P.pos.z), back = new THREE.Vector3(Math.sin(cam.yaw) * Math.cos(cam.pitch), Math.sin(cam.pitch), Math.cos(cam.yaw) * Math.cos(cam.pitch));
    camera.position.copy(tgt).addScaledVector(back, cam.dist); const cg = hitDown(camera.position.x, camera.position.z, camera.position.y + 50); if (cg != null && camera.position.y < cg + .8) camera.position.y = cg + .8;
    camera.lookAt(tgt);
  } else { camera.position.set(0, 3200, 1400); camera.lookAt(0, 1300, 0); }
  if (P.mixer) P.mixer.update(dt);
  if (tiles) { tiles.errorTarget = DETAIL; camera.updateMatrixWorld(); tiles.update(); const at = tiles.getAttributions(); $('attr').textContent = 'Google · ' + at.filter(a => a.type === 'string').map(a => a.value).join(' · ') + ' · Person: three.js / Mixamo'; }
  renderer.render(scene, camera);
}
frame();

/* ---------- UI: key, places, search ---------- */
$('places').innerHTML = PLACES.map((p, i) => `<button data-i="${i}">${p.n}</button>`).join('');
$('places').querySelectorAll('button').forEach(b => b.onclick = () => goPlace(PLACES[+b.dataset.i]));
function goPlace(p) { place = p; store.set('r3dPlace', p); P.pos.set(0, 0, 0); P.hdg = p.hdg || 0; cam.fly = false; const k = store.get('gkey', ''); if (k) startTiles(k); }
$('ksave').onclick = () => { const k = $('kin').value.trim(); if (k.length < 20 || !/^(AIza|eyJ)/.test(k)) { $('kerr').textContent = 'That does not look like a Google API key (AIza…) or a Cesium ion token (eyJ…).'; return; } store.set('gkey', k); $('keybox').classList.add('hidden'); $('kerr').textContent = ''; startTiles(k); };
$('bKey').onclick = () => { $('kin').value = store.get('gkey', ''); $('keybox').classList.remove('hidden'); };
$('bFly').onclick = toggleFly;
$('sform').onsubmit = async e => {
  e.preventDefault(); const q = $('sq').value.trim(); if (!q) return;
  try { const r = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=' + encodeURIComponent(q)); const j = await r.json(); if (!j.length) { tip('Place not found.'); return; } goPlace({ n: j[0].display_name.split(',')[0], lat: +j[0].lat, lon: +j[0].lon, hdg: 0 }); } catch (err) { tip('Search failed.'); }
};
const k0 = store.get('gkey', ''); if (k0) startTiles(k0); else $('keybox').classList.remove('hidden');
