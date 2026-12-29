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

/* ---------- car and cycle ---------- */
const V = { mode: 'walk', speed: 0, steer: 0, pitch: 0, roll: 0, car: null, bike: null };
const VEH = { car: { max: 22, acc: 5, brk: 10, rev: 5, turn: 1.25, len: 4.2, wid: 1.8, clear: .85 }, bike: { max: 9, acc: 2.4, brk: 6, rev: 1.2, turn: 1.9, len: 1.8, wid: .5, clear: .6 } };
function makeCar() {
  const g = new THREE.Group(), paint = new THREE.MeshStandardMaterial({ color: 0xc4161c, metalness: .5, roughness: .35 }), dark = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: .6 }), glass = new THREE.MeshStandardMaterial({ color: 0x1d2a36, metalness: .2, roughness: .1 });
  const box = (w, h, d, m, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); g.add(b); return b; };
  box(1.8, .55, 4.2, paint, 0, .62, 0); box(1.55, .5, 2.1, glass, 0, 1.12, -.2); box(1.5, .06, 2.0, paint, 0, 1.4, -.2);
  box(1.6, .18, .1, new THREE.MeshStandardMaterial({ color: 0xfff6d8, emissive: 0xfff2c0, emissiveIntensity: .6 }), 0, .7, 2.11); box(1.6, .14, .1, new THREE.MeshStandardMaterial({ color: 0x990000, emissive: 0xff1010, emissiveIntensity: .5 }), 0, .78, -2.11);
  const wg = new THREE.CylinderGeometry(.36, .36, .26, 18); wg.rotateZ(Math.PI / 2); g.userData.wheels = [];
  for (const [x, z] of [[-.86, 1.35], [.86, 1.35], [-.86, -1.35], [.86, -1.35]]) { const w = new THREE.Mesh(wg, dark); w.position.set(x, .36, z); g.add(w); g.userData.wheels.push(w); }
  return g;
}
function makeBike() {
  const g = new THREE.Group(), frame = new THREE.MeshStandardMaterial({ color: 0x1565c0, metalness: .6, roughness: .3 }), tyre = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: .8 });
  const tg = new THREE.TorusGeometry(.34, .04, 8, 24); tg.rotateY(Math.PI / 2); g.userData.wheels = [];
  for (const z of [.55, -.55]) { const w = new THREE.Mesh(tg, tyre); w.position.set(0, .36, z); g.add(w); g.userData.wheels.push(w); }
  const bar = (a, b) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), m = new THREE.Mesh(new THREE.CylinderGeometry(.025, .025, A.distanceTo(B), 6), frame); m.position.copy(A).add(B).multiplyScalar(.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()); g.add(m); };
  bar([0, .36, -.55], [0, .5, 0]); bar([0, .5, 0], [0, .95, -.15]); bar([0, .95, -.15], [0, .95, .42]); bar([0, .5, 0], [0, .95, .42]); bar([0, .95, .42], [0, .36, .55]); bar([0, .95, .42], [0, 1.1, .45]); bar([-.25, 1.1, .45], [.25, 1.1, .45]);
  return g;
}
/* ---------- plane and helicopter: fly over the real 3D city ---------- */
const FL = { plane: null, heli: null, pos: new THREE.Vector3(), hdg: 0, pitch: 0, roll: 0, speed: 0, vy: 0, rotor: null };
function makePlane() {
  const g = new THREE.Group(), white = new THREE.MeshStandardMaterial({ color: 0xf2f4f7, metalness: .3, roughness: .4 }), red = new THREE.MeshStandardMaterial({ color: 0xc4161c, roughness: .5 }), glass = new THREE.MeshStandardMaterial({ color: 0x1d2a36, metalness: .4, roughness: .1 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(.7, 7, 6, 14), white); body.rotation.x = Math.PI / 2; g.add(body);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(.55, 12, 8), glass); nose.scale.set(1, .7, 1.4); nose.position.set(0, .35, 3.3); g.add(nose);
  const wing = new THREE.Mesh(new THREE.BoxGeometry(11, .14, 1.8), white); wing.position.set(0, -.2, .4); g.add(wing);
  for (const s of [-1, 1]) { const tip = new THREE.Mesh(new THREE.BoxGeometry(.5, .16, 1.8), red); tip.position.set(s * 5.5, -.2, .4); g.add(tip); }
  const tail = new THREE.Mesh(new THREE.BoxGeometry(3.6, .1, 1), white); tail.position.set(0, .2, -3.9); g.add(tail);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(.12, 1.6, 1.2), red); fin.position.set(0, 1, -3.9); g.add(fin);
  const prop = new THREE.Mesh(new THREE.BoxGeometry(2.2, .14, .05), new THREE.MeshStandardMaterial({ color: 0x222222 })); prop.position.set(0, 0, 4.25); g.add(prop); g.userData.prop = prop;
  return g;
}
function makeHeli() {
  const g = new THREE.Group(), paint = new THREE.MeshStandardMaterial({ color: 0x1e5bc6, metalness: .4, roughness: .35 }), dark = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: .6 }), glass = new THREE.MeshStandardMaterial({ color: 0x9fc6e6, metalness: .3, roughness: .05, transparent: true, opacity: .7 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(1.3, 16, 12), paint); body.scale.set(1, .95, 1.6); body.position.y = 1.5; g.add(body);
  const win = new THREE.Mesh(new THREE.SphereGeometry(1.1, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2.2), glass); win.rotation.x = Math.PI / 2.2; win.position.set(0, 1.7, .9); g.add(win);
  const boom = new THREE.Mesh(new THREE.CylinderGeometry(.18, .3, 4.5, 8), paint); boom.rotation.x = Math.PI / 2; boom.position.set(0, 1.8, -3.6); g.add(boom);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(.1, 1.2, .8), paint); fin.position.set(0, 2.3, -5.7); g.add(fin);
  for (const s of [-1, 1]) { const sk = new THREE.Mesh(new THREE.CylinderGeometry(.06, .06, 3.2, 6), dark); sk.rotation.x = Math.PI / 2; sk.position.set(s * .9, .1, 0); g.add(sk); const st = new THREE.Mesh(new THREE.CylinderGeometry(.05, .05, .7, 6), dark); st.position.set(s * .8, .45, 0); g.add(st); }
  const rotor = new THREE.Group(); rotor.position.y = 3.05; g.add(rotor); for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(.25, .04, 9), dark); b.rotation.y = i * Math.PI / 4 * 2 / 2 + i * Math.PI / 4; rotor.add(b); }
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(.1, .1, .6, 6), dark); mast.position.y = 2.75; g.add(mast);
  const tr = new THREE.Mesh(new THREE.BoxGeometry(.04, 1.4, .15), dark); tr.position.set(.15, 2.4, -5.7); g.add(tr); g.userData.rotor = rotor; g.userData.tr = tr;
  return g;
}
function startFlight(m) {
  if (!FL.plane) { FL.plane = makePlane(); FL.heli = makeHeli(); scene.add(FL.plane, FL.heli); }
  FL.pos.set(P.pos.x, P.y + (m === 'plane' ? 150 : .2), P.pos.z); FL.hdg = P.hdg; FL.pitch = FL.roll = 0; FL.vy = 0; FL.speed = m === 'plane' ? 45 : 0;
  cam.yaw = FL.hdg + Math.PI; cam.pitch = m === 'plane' ? .25 : .35; cam.dist = m === 'plane' ? 28 : 16;
}
function flightStep(dt) {
  const k = keys, pl = V.mode === 'plane', obj = pl ? FL.plane : FL.heli;
  const g = hitDown(FL.pos.x, FL.pos.z, FL.pos.y + 400), gy = g == null ? -1e9 : g;
  if (pl) {
    FL.speed = Math.max(28, Math.min(k.run ? 140 : 90, FL.speed + ((k.up ? 18 : 0) - (k.down ? 18 : 0)) * dt));
    const turn = (k.left ? 1 : 0) - (k.right ? 1 : 0); FL.roll += (turn * .7 - FL.roll) * Math.min(1, dt * 2.5); FL.hdg += FL.roll * .9 * dt;
    const climb = (k.rise ? 1 : 0) - (k.sink ? 1 : 0); FL.pitch += (climb * .35 - FL.pitch) * Math.min(1, dt * 2);
    FL.pos.x += Math.sin(FL.hdg) * Math.cos(FL.pitch) * FL.speed * dt; FL.pos.z += Math.cos(FL.hdg) * Math.cos(FL.pitch) * FL.speed * dt; FL.pos.y += Math.sin(FL.pitch) * FL.speed * dt;
    if (FL.pos.y < gy + 8) { FL.pos.y = gy + 8; FL.pitch = .3; tip('Too low! Pull up with Q.', 1500); }
    obj.userData.prop.rotation.z += dt * 40;
  } else {
    const sp = k.run ? 40 : 18, want = ((k.up ? 1 : 0) - (k.down ? 1 : 0)) * sp; FL.speed += (want - FL.speed) * Math.min(1, dt * 1.5);
    FL.hdg += ((k.left ? 1 : 0) - (k.right ? 1 : 0)) * 1.1 * dt;
    const wantVy = ((k.rise ? 1 : 0) - (k.sink ? 1 : 0)) * 9; FL.vy += (wantVy - FL.vy) * Math.min(1, dt * 2);
    FL.pos.x += Math.sin(FL.hdg) * FL.speed * dt; FL.pos.z += Math.cos(FL.hdg) * FL.speed * dt; FL.pos.y += FL.vy * dt;
    if (FL.pos.y < gy + .2) { FL.pos.y = gy + .2; FL.vy = Math.max(0, FL.vy); }
    FL.pitch += (-FL.speed / 40 * .25 - FL.pitch) * Math.min(1, dt * 3); FL.roll += (((k.left ? 1 : 0) - (k.right ? 1 : 0)) * -.12 - FL.roll) * Math.min(1, dt * 3);
    const air = FL.pos.y > gy + .6 || k.rise; obj.userData.rotor.rotation.y += dt * (air ? 30 : 8); obj.userData.tr.rotation.x += dt * 40;
  }
  obj.position.copy(FL.pos); obj.rotation.set(0, 0, 0); obj.rotateY(FL.hdg); obj.rotateX(-FL.pitch); obj.rotateZ(pl ? -FL.roll : FL.roll);
  cam.yaw += ((FL.hdg + Math.PI) - cam.yaw) * Math.min(1, dt * 2.5);
  const tgt = FL.pos.clone().add(new THREE.Vector3(0, pl ? 2 : 2.5, 0)), back = new THREE.Vector3(Math.sin(cam.yaw) * Math.cos(cam.pitch), Math.sin(cam.pitch), Math.cos(cam.yaw) * Math.cos(cam.pitch));
  camera.position.copy(tgt).addScaledVector(back, cam.dist); if (camera.position.y < gy + 2) camera.position.y = gy + 2; camera.lookAt(tgt);
  $('alt').textContent = Math.round(FL.pos.y - (g == null ? FL.pos.y : g)) + ' m up · ' + Math.round(Math.abs(FL.speed) * 3.6) + ' km/h';
}
function setMode(m) {
  if (cam.fly) toggleFly();
  const was = V.mode; V.mode = m; V.speed = 0; ['walk', 'car', 'bike', 'plane', 'heli'].forEach(k => $('m_' + k).classList.toggle('on', k === m));
  const fly = m === 'plane' || m === 'heli'; if (fly) startFlight(m); else if (was === 'plane' || was === 'heli') { const g = hitDown(FL.pos.x, FL.pos.z, FL.pos.y + 50); P.pos.set(FL.pos.x, 0, FL.pos.z); if (g != null) P.y = g; P.hdg = FL.hdg; }
  if (FL.plane) { FL.plane.visible = m === 'plane'; FL.heli.visible = m === 'heli'; } $('alt').classList.toggle('hidden', !fly);
  if (!V.car) { V.car = makeCar(); V.bike = makeBike(); scene.add(V.car, V.bike); }
  V.car.visible = m === 'car'; V.bike.visible = m === 'bike'; if (P.model) P.model.visible = m === 'walk' || m === 'bike';
  if (fly) { tip(m === 'plane' ? 'Plane: W faster, S slower, A D turn, Q climb, E dive, Shift for top speed.' : 'Helicopter: Q lift off, E down, W forward, S back, A D turn, Shift faster.', 5000); return; }
  if (m !== 'walk') cam.yaw = P.hdg + Math.PI;
  cam.dist = m === 'car' ? 9 : 6;
  tip(m === 'car' ? 'Car: W go, S brake or reverse, A D steer. Buildings and walls stop you.' : m === 'bike' ? 'Cycle: W pedal, S brake, A D steer.' : 'Walking.', 2600);
}
const fwdOf = h => new THREE.Vector3(Math.sin(h), 0, Math.cos(h));
function vehicleStep(dt) {
  const c = VEH[V.mode], k = keys;
  if (k.up) V.speed += c.acc * dt * (V.speed < 0 ? 3 : Math.max(.15, 1 - V.speed / c.max));
  else if (k.down) V.speed = V.speed > .3 ? V.speed - c.brk * dt : Math.max(-c.rev, V.speed - c.acc * .6 * dt);
  else V.speed -= Math.sign(V.speed) * Math.min(Math.abs(V.speed), (.6 + Math.abs(V.speed) * .04) * dt);
  if (k.up || k.down) ground.moved = true;
  const target = (k.left ? 1 : 0) - (k.right ? 1 : 0); V.steer += (target - V.steer) * Math.min(1, dt * 6);
  P.hdg += V.steer * c.turn * dt * Math.min(1, Math.abs(V.speed) / 3) * Math.sign(V.speed) / (1 + Math.abs(V.speed) / 25);
  const f = fwdOf(P.hdg), sg = Math.sign(V.speed) || 1, step = V.speed * dt;
  if (Math.abs(V.speed) > .05) {
    const nx = P.pos.x + f.x * step, nz = P.pos.z + f.z * step;
    const blocked = hitAhead(new THREE.Vector3(P.pos.x, P.y + c.clear - .9, P.pos.z), f.clone().multiplyScalar(sg), c.len / 2 + Math.abs(step) + .2);
    const g = hitDown(nx + f.x * sg * c.len / 2, nz + f.z * sg * c.len / 2, P.y + 2);
    if (blocked || g == null || g > P.y + .7) { if (Math.abs(V.speed) > 6) tip('Bump!', 900); V.speed *= -.2; }
    else { P.pos.x = nx; P.pos.z = nz; }
  }
  // follow the ground under the wheels: height, and tilt from front/back and left/right
  const half = c.len / 2 - .3, side = new THREE.Vector3(f.z, 0, -f.x);
  const gF = hitDown(P.pos.x + f.x * half, P.pos.z + f.z * half, P.y + 2), gB = hitDown(P.pos.x - f.x * half, P.pos.z - f.z * half, P.y + 2);
  const gL = hitDown(P.pos.x + side.x * c.wid / 2, P.pos.z + side.z * c.wid / 2, P.y + 2), gR = hitDown(P.pos.x - side.x * c.wid / 2, P.pos.z - side.z * c.wid / 2, P.y + 2);
  const hs = [gF, gB].filter(v => v != null), gy = hs.length ? hs.reduce((a, b) => a + b) / hs.length : null;
  if (gy != null) { if (gy < P.y - .1) { P.vy -= 9.8 * dt; P.y = Math.max(gy, P.y + P.vy * dt); } else { P.vy = 0; P.y += (gy - P.y) * Math.min(1, dt * 12); } }
  const tp = gF != null && gB != null ? Math.atan2(gF - gB, half * 2) : 0, tr = gL != null && gR != null && V.mode === 'car' ? Math.atan2(gL - gR, c.wid) : 0;
  V.pitch += (Math.max(-.35, Math.min(.35, tp)) - V.pitch) * Math.min(1, dt * 8); V.roll += (Math.max(-.25, Math.min(.25, tr)) - V.roll) * Math.min(1, dt * 8);
  const lean = V.mode === 'bike' ? -V.steer * Math.min(.35, Math.abs(V.speed) * .04) : 0;
  const obj = V.mode === 'car' ? V.car : V.bike; obj.position.set(P.pos.x, P.y, P.pos.z); obj.rotation.set(0, 0, 0); obj.rotateY(P.hdg); obj.rotateX(-V.pitch); obj.rotateZ(V.roll + lean);
  obj.userData.wheels.forEach(w => w.rotation.x += V.speed * dt / .36);
  if (P.model) { if (V.mode === 'bike') { P.model.position.set(P.pos.x - f.x * .1, P.y + .45, P.pos.z - f.z * .1); P.model.rotation.set(0, P.hdg + Math.PI, 0); play(Math.abs(V.speed) > .5 ? 'Walk' : 'Idle'); if (P.cur) P.cur.timeScale = Math.min(2, Math.abs(V.speed) / 4); } }
  // camera follows behind (you can still drag to look around)
  if (!drag) { let d = P.hdg + Math.PI - cam.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); cam.yaw += d * Math.min(1, dt * 2.5); }
}

/* ---------- people walking around the place ---------- */
const NPC = []; let npcSrc = null;
gl.load('./assets/people/Soldier.glb', g => { npcSrc = g; });
function spawnPeople() {
  if (!npcSrc || NPC.length) return;
  for (let i = 0; i < 14; i++) {
    const a = Math.random() * 6.28, r = 8 + Math.random() * 45, x = P.pos.x + Math.cos(a) * r, z = P.pos.z + Math.sin(a) * r, y = hitDown(x, z, P.y + 30);
    if (y == null || Math.abs(y - P.y) > 4) continue;
    const m = cloneSkinned(npcSrc.scene); m.scale.setScalar(.92 + Math.random() * .14); m.traverse(o => { if (o.isMesh) o.frustumCulled = false; });
    const mixer = new THREE.AnimationMixer(m), clip = npcSrc.animations.find(c => c.name === 'Walk'); const act = mixer.clipAction(clip); act.time = Math.random() * clip.duration; act.play();
    scene.add(m); NPC.push({ m, mixer, x, z, y, hdg: Math.random() * 6.28, sp: 1.1 + Math.random() * .5, t: Math.random() * .3, turnT: 3 + Math.random() * 6 });
  }
}
function updatePeople(dt) {
  for (const n of NPC) {
    n.turnT -= dt; n.t -= dt;
    if (n.turnT < 0) { n.hdg += (Math.random() - .5) * 2.4; n.turnT = 4 + Math.random() * 8; }
    const f = fwdOf(n.hdg), nx = n.x + f.x * n.sp * dt, nz = n.z + f.z * n.sp * dt;
    if (n.t < 0) { // look ahead now and then (rays are costly on the big city mesh)
      n.t = .35 + Math.random() * .2; const g = hitDown(nx + f.x * .8, nz + f.z * .8, n.y + 1.6);
      if (g == null || Math.abs(g - n.y) > .6 || hitAhead(new THREE.Vector3(n.x, n.y, n.z), f, 1.2) || Math.hypot(n.x - P.pos.x, n.z - P.pos.z) > 90) { n.hdg += Math.PI * (.6 + Math.random() * .8); continue; }
      n.ny = g;
    }
    n.x = nx; n.z = nz; if (n.ny != null) n.y += (n.ny - n.y) * Math.min(1, dt * 6);
    n.m.position.set(n.x, n.y, n.z); n.m.rotation.y = n.hdg + Math.PI; n.mixer.update(dt);
  }
}
function clearPeople() { for (const n of NPC) scene.remove(n.m); NPC.length = 0; }

/* ---------- camera: behind the person, or free flying ---------- */
const cam = { yaw: 0, pitch: .32, dist: 6, fly: false, fp: new THREE.Vector3(0, 300, 0) };
let drag = null;
renderer.domElement.addEventListener('pointerdown', e => { drag = [e.clientX, e.clientY]; renderer.domElement.setPointerCapture(e.pointerId); });
renderer.domElement.addEventListener('pointermove', e => { if (!drag) return; cam.yaw -= (e.clientX - drag[0]) * .005; cam.pitch = Math.max(-.2, Math.min(1.35, cam.pitch + (e.clientY - drag[1]) * .004)); drag = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('pointerup', () => drag = null);
renderer.domElement.addEventListener('wheel', e => { cam.dist = Math.max(2.5, Math.min(cam.fly ? 2000 : 60, cam.dist * (e.deltaY > 0 ? 1.12 : .89))); }, { passive: true });
const KM = { KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', ShiftLeft: 'run', ShiftRight: 'run', Space: 'jump', KeyQ: 'rise', KeyE: 'sink' };
addEventListener('keydown', e => { if (e.target.tagName === 'INPUT') return; if (KM[e.code]) { keys[KM[e.code]] = true; e.preventDefault(); } if (e.code === 'KeyV') toggleFly(); if (e.code === 'Digit1') setMode('walk'); if (e.code === 'Digit2') setMode('car'); if (e.code === 'Digit3') setMode('bike'); if (e.code === 'Digit4') setMode('plane'); if (e.code === 'Digit5') setMode('heli'); });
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
  } else if (ground.ok && (V.mode === 'plane' || V.mode === 'heli')) {
    flightStep(dt);
  } else if (ground.ok && V.mode !== 'walk') {
    vehicleStep(dt);
    const tgt = new THREE.Vector3(P.pos.x, P.y + (V.mode === 'car' ? 1.6 : 1.5), P.pos.z), back = new THREE.Vector3(Math.sin(cam.yaw) * Math.cos(cam.pitch), Math.sin(cam.pitch), Math.cos(cam.yaw) * Math.cos(cam.pitch));
    camera.position.copy(tgt).addScaledVector(back, cam.dist); const cg = hitDown(camera.position.x, camera.position.z, camera.position.y + 50); if (cg != null && camera.position.y < cg + .8) camera.position.y = cg + .8;
    camera.lookAt(tgt);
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
    if (P.model) { P.model.position.set(P.pos.x, P.y, P.pos.z); P.model.rotation.y = P.hdg + Math.PI; play(P.speed > 3.2 ? 'Run' : P.speed > .3 ? 'Walk' : 'Idle'); if (P.cur) P.cur.timeScale = 1; }
    const tgt = new THREE.Vector3(P.pos.x, P.y + 1.5, P.pos.z), back = new THREE.Vector3(Math.sin(cam.yaw) * Math.cos(cam.pitch), Math.sin(cam.pitch), Math.cos(cam.yaw) * Math.cos(cam.pitch));
    camera.position.copy(tgt).addScaledVector(back, cam.dist); const cg = hitDown(camera.position.x, camera.position.z, camera.position.y + 50); if (cg != null && camera.position.y < cg + .8) camera.position.y = cg + .8;
    camera.lookAt(tgt);
  } else { camera.position.set(0, 3200, 1400); camera.lookAt(0, 1300, 0); }
  if (P.mixer) P.mixer.update(dt);
  if (ground.ok) { if (!NPC.length && !ground.moved && performance.now() - ground.t0 > 4000) spawnPeople(); updatePeople(dt); }
  if (tiles) { tiles.errorTarget = V.mode === 'plane' ? 12 : V.mode === 'heli' && FL.pos.y - P.y > 60 ? 8 : DETAIL; camera.updateMatrixWorld(); tiles.update(); const at = tiles.getAttributions(); $('attr').textContent = 'Google · ' + at.filter(a => a.type === 'string').map(a => a.value).join(' · ') + ' · Person: three.js / Mixamo'; }
  renderer.render(scene, camera);
}
frame();

/* ---------- UI: key, places, search ---------- */
$('places').innerHTML = PLACES.map((p, i) => `<button data-i="${i}">${p.n}</button>`).join('');
$('places').querySelectorAll('button').forEach(b => b.onclick = () => goPlace(PLACES[+b.dataset.i]));
function goPlace(p) { clearPeople(); if (V.mode !== 'walk') setMode('walk'); place = p; store.set('r3dPlace', p); P.pos.set(0, 0, 0); P.hdg = p.hdg || 0; cam.fly = false; const k = store.get('gkey', ''); if (k) startTiles(k); }
$('ksave').onclick = () => { const k = $('kin').value.trim(); if (k.length < 20 || !/^(AIza|eyJ)/.test(k)) { $('kerr').textContent = 'That does not look like a Google API key (AIza…) or a Cesium ion token (eyJ…).'; return; } store.set('gkey', k); $('keybox').classList.add('hidden'); $('kerr').textContent = ''; startTiles(k); };
$('bKey').onclick = () => { $('kin').value = store.get('gkey', ''); $('keybox').classList.remove('hidden'); };
$('bFly').onclick = toggleFly; ['walk', 'car', 'bike', 'plane', 'heli'].forEach(m => $('m_' + m).onclick = () => setMode(m));
$('sform').onsubmit = async e => {
  e.preventDefault(); const q = $('sq').value.trim(); if (!q) return;
  try { const r = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=' + encodeURIComponent(q)); const j = await r.json(); if (!j.length) { tip('Place not found.'); return; } goPlace({ n: j[0].display_name.split(',')[0], lat: +j[0].lat, lon: +j[0].lon, hdg: 0 }); } catch (err) { tip('Search failed.'); }
};
const k0 = store.get('gkey', ''); if (k0) startTiles(k0); else $('keybox').classList.remove('hidden');
