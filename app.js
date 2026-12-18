// Drone Show Simulator: renderer, drones, cameras and controls.
// The show logic (formations, timing, safety checks) lives in engine.js and has no 3D code in it.
import * as THREE from 'three';
import { EffectComposer } from './lib/addons/postprocessing/EffectComposer.js';
import { RenderPass } from './lib/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from './lib/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from './lib/addons/postprocessing/OutputPass.js';
import { OrbitControls } from './lib/addons/controls/OrbitControls.js';
import * as E from './engine.js';
import { ENVS, buildEnvironment } from './envs.js';

{
const $ = (id) => document.getElementById(id);
const STARTERS = [
  { id: 'first-light', file: 'shows/first-light.json' },
  { id: 'night-garden', file: 'shows/night-garden.json' },
  { id: 'deep-space', file: 'shows/deep-space.json' },
  { id: 'kinetic-geometry', file: 'shows/kinetic-geometry.json' },
  { id: 'countdown-2027', file: 'shows/countdown-2027.json' },
];
const QUALITY = {
  low: { pr: 1, water: 256, sky: 512, msaa: 0 },
  medium: { pr: 1.5, water: 512, sky: 1024, msaa: 0 },
  high: { pr: 2, water: 1024, sky: 1024, msaa: 4 },
};
const store = {
  get(k, d) { try { const v = localStorage.getItem('droneShow.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('droneShow.' + k, JSON.stringify(v)); } catch { /* storage may be off */ } },
};
const hot = window.claude?.hot;

// ---------- state ----------
const S = {
  shows: new Map(), // id -> { id, title, src (object), custom }
  showId: null, c: null, issues: null,
  envId: 'harbor', envHandle: null,
  cam: 'cinematic', t: 0, playing: false, speed: 1,
  quality: store.get('quality', matchMedia('(pointer:coarse)').matches ? 'medium' : 'high'),
  bloom: store.get('bloom', 1), expo: store.get('expo', 1), bodies: store.get('bodies', true),
};

// ---------- renderer ----------
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 0.4, 9000);
camera.layers.enable(1);
const pmrem = new THREE.PMREMGenerator(renderer);
let composer, bloomPass, rt;
function buildComposer() {
  if (composer) { composer.dispose?.(); rt?.dispose(); }
  const q = QUALITY[S.quality];
  rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: q.msaa });
  composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  bloomPass = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.85 * S.bloom, 0.55, 0.82);
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());
  resize();
}
function pixelRatio() { return Math.min(window.devicePixelRatio || 1, QUALITY[S.quality].pr); }
function resize() {
  const w = window.innerWidth, h = window.innerHeight, pr = pixelRatio();
  renderer.setPixelRatio(pr); renderer.setSize(w, h, false);
  composer.setPixelRatio(pr); composer.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  S.envHandle?.setPixelRatio(pr);
}
addEventListener('resize', () => resize());

// ---------- drones: glowing lights plus small bodies for close-up views ----------
const MAXN = E.LIMITS.maxDrones;
const pos = new Float32Array(MAXN * 3), col = new Float32Array(MAXN * 3), prev = new Float32Array(MAXN * 3), vel = new Float32Array(MAXN * 3);
const lightGeo = new THREE.BufferGeometry();
const lightPos = new THREE.BufferAttribute(new Float32Array(MAXN * 3), 3).setUsage(THREE.DynamicDrawUsage);
const lightCol = new THREE.BufferAttribute(new Float32Array(MAXN * 3), 3).setUsage(THREE.DynamicDrawUsage);
lightGeo.setAttribute('position', lightPos); lightGeo.setAttribute('aColor', lightCol);
const lightMat = new THREE.ShaderMaterial({
  uniforms: { uScale: { value: 800 }, uPR: { value: 1 }, uGain: { value: 5 }, uFog: { value: 0.0005 }, uMirror: { value: 0 } },
  vertexShader: /* glsl */`
    attribute vec3 aColor; uniform float uScale, uPR, uGain, uFog, uMirror; varying vec3 vC; varying float vCore;
    void main(){
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      float dist = max(-mv.z, 0.5);
      float phys = uScale * 0.28 / dist;          // the LED's real size on screen, in pixels
      float size = max(phys * 5.0, 3.2 * uPR);    // the sprite holds a soft halo around it
      size *= 1.0 + uMirror * 1.6;                // reflections are smeared by ripples, so draw them larger
      gl_PointSize = min(size, 140.0 * uPR);
      vCore = clamp(phys * 5.0 / size, 0.08, 1.0);
      float haze = exp(-dist * uFog * 0.6);
      float nearDim = mix(0.3, 1.0, smoothstep(2.0, 25.0, dist)); // no glare wall when a drone passes the lens
      vC = aColor * uGain * haze * nearDim * (1.0 + uMirror * 0.8);
      if (dot(aColor, aColor) < 1e-6) gl_PointSize = 0.0;
    }`,
  fragmentShader: /* glsl */`
    varying vec3 vC; varying float vCore;
    void main(){
      vec2 p = gl_PointCoord - 0.5; float d2 = dot(p, p) * 4.0;
      float core = exp(-d2 * 26.0 / max(vCore, 0.08));
      float halo = exp(-d2 * 5.0) * 0.16;
      vec3 c = vC * (core * 1.6 + halo) + vec3(core * 0.35) * length(vC) * 0.4;
      gl_FragColor = vec4(c, 1.0);
    }`,
  blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
});
const lights = new THREE.Points(lightGeo, lightMat);
lights.frustumCulled = false;
scene.add(lights);

function droneGeometry() {
  const parts = [];
  const body = new THREE.BoxGeometry(0.3, 0.1, 0.22); parts.push(body);
  const top = new THREE.SphereGeometry(0.1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2); top.scale(1.1, 0.6, 0.9); top.translate(0, 0.05, 0); parts.push(top);
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * Math.PI / 2, ax = Math.cos(a), az = Math.sin(a);
    const arm = new THREE.BoxGeometry(0.3, 0.03, 0.035); arm.rotateY(-a); arm.translate(ax * 0.19, 0, az * 0.19); parts.push(arm);
    const motor = new THREE.CylinderGeometry(0.03, 0.03, 0.05, 8); motor.translate(ax * 0.33, 0.03, az * 0.33); parts.push(motor);
    const prop = new THREE.CylinderGeometry(0.12, 0.12, 0.006, 16); prop.translate(ax * 0.33, 0.06, az * 0.33); parts.push(prop);
  }
  const legs = new THREE.BoxGeometry(0.02, 0.09, 0.2); legs.translate(0.09, -0.08, 0); parts.push(legs);
  const legs2 = legs.clone(); legs2.translate(-0.18, 0, 0); parts.push(legs2);
  const pos2 = [], nor = [];
  for (const g0 of parts) { const g = g0.index ? g0.toNonIndexed() : g0; const p = g.attributes.position, n = g.attributes.normal; for (let i = 0; i < p.count; i++) { pos2.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); } }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos2, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}
const bodies = new THREE.InstancedMesh(droneGeometry(), new THREE.MeshStandardMaterial({ color: 0x2c3036, metalness: 0.65, roughness: 0.38, envMapIntensity: 1.4 }), MAXN);
bodies.frustumCulled = false; bodies.layers.set(1); bodies.count = 0;
scene.add(bodies);

// light thrown by the swarm onto the ground and water, plus a faint haze glow around it
const swarmLight = new THREE.PointLight(0xffffff, 0, 0, 2);
scene.add(swarmLight);
const hazeTex = (() => { const cv = document.createElement('canvas'); cv.width = cv.height = 128; const x = cv.getContext('2d'); const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(cv); })();
const haze = new THREE.Sprite(new THREE.SpriteMaterial({ map: hazeTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 1, fog: false }));
scene.add(haze);

// ---------- environment ----------
function setEnv(id, quiet) {
  const env = ENVS.find((e) => e.id === id) || ENVS[0];
  S.envHandle?.dispose();
  S.envId = env.id;
  S.envHandle = buildEnvironment(env, { renderer, scene, pmrem, quality: QUALITY[S.quality] });
  S.envHandle.setPixelRatio(pixelRatio());
  const w = S.envHandle.water;
  if (w) { const orig = w.onBeforeRender; w.onBeforeRender = function (...a) { lightMat.uniforms.uMirror.value = 1; try { orig.apply(this, a); } finally { lightMat.uniforms.uMirror.value = 0; } }; }
  renderer.toneMappingExposure = env.exposure * S.expo;
  lightMat.uniforms.uFog.value = env.fog.density;
  $('envSel').value = env.id;
  camState.reset = true;
  if (!quiet) toast(env.name);
  saveHot();
}

// ---------- shows ----------
async function loadStarters() {
  const list = await Promise.all(STARTERS.map(async (s) => {
    try { const r = await fetch(s.file); const src = await r.json(); return { id: s.id, title: src.title || s.id, src, custom: false }; } catch (e) { console.warn('could not load', s.file, e); return null; }
  }));
  list.filter(Boolean).forEach((s) => S.shows.set(s.id, s));
  (store.get('custom', []) || []).forEach((s) => { if (s && s.id && s.src) S.shows.set(s.id, { ...s, custom: true }); });
  fillShowSelect();
}
function fillShowSelect() {
  const sel = $('showSel'), all = [...S.shows.values()];
  const esc = (t) => String(t).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
  const group = (label, arr) => arr.length ? `<optgroup label="${label}">${arr.map((s) => `<option value="${esc(s.id)}">${esc(s.title)}</option>`).join('')}</optgroup>` : '';
  sel.innerHTML = group('Starter shows', all.filter((s) => !s.custom)) + group('Your shows', all.filter((s) => s.custom));
  if (S.showId) sel.value = S.showId;
}
function setShow(id, opts = {}) {
  const entry = S.shows.get(id);
  if (!entry) return;
  const c = E.compile(entry.src);
  if (!c.ok) { toast('That show has errors: ' + c.errors[0].path + ' ' + c.errors[0].msg); return; }
  S.showId = id; S.c = c; S.issues = null;
  $('showSel').value = id;
  $('showTitle').textContent = c.show.title || 'Untitled show';
  $('seek').max = c.duration.toFixed(1);
  S.t = Math.min(opts.t ?? 0, c.duration);
  prev.fill(0); vel.fill(0);
  E.sample(c, S.t, pos, col, {}); prev.set(pos.subarray(0, c.N * 3));
  bodies.count = c.N;
  lightGeo.setDrawRange(0, c.N);
  drawTicks();
  const music = c.show.music || {};
  $('musicOffset').value = music.offset ?? 0;
  if (c.show.environment && !opts.keepEnv && c.show.environment !== S.envId) setEnv(c.show.environment, true);
  camState.droneIdx = -1; camState.reset = true;
  runSafety();
  syncAudio(true);
  saveHot();
}
function drawTicks() {
  const c = S.c, el = $('ticks');
  const parts = c.plan.map((e) => `<span style="left:${(e.t0 / c.duration * 100).toFixed(2)}%"></span>`);
  (c.show.music?.cues || []).forEach((q) => parts.push(`<b style="left:${(Math.min(q.t, c.duration) / c.duration * 100).toFixed(2)}%"></b>`));
  el.innerHTML = parts.join('');
}
let safetyRun = 0;
async function runSafety() {
  const run = ++safetyRun, c = S.c;
  setSafety('', 'Checking');
  await new Promise((r) => setTimeout(r, 600));
  if (run !== safetyRun) return;
  const issues = await E.checkAsync(c, { dt: 0.1 });
  if (run !== safetyRun) return;
  S.issues = issues;
  const real = issues.filter((i) => i.level !== 'note');
  if (!real.length) setSafety('ok', issues.length ? `Safe · ${issues.length} note${issues.length > 1 ? 's' : ''}` : 'Safe');
  else setSafety(real.some((i) => i.kind === 'spacing' || i.kind === 'bounds') ? 'bad' : 'warn', `${real.length} issue${real.length > 1 ? 's' : ''}`);
}
function setSafety(cls, text) { const b = $('safety'); b.className = cls; $('safetyText').textContent = text; }
function renderIssues(list, issues, warnings, errors) {
  const esc = (t) => String(t).replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch]);
  const items = [];
  (errors || []).forEach((e) => items.push(`<li class="err"><code>${esc(e.path)}</code> ${esc(e.msg)}</li>`));
  (warnings || []).forEach((w) => items.push(`<li class="warn"><code>${esc(w.path)}</code> ${esc(w.msg)}</li>`));
  (issues || []).forEach((i) => items.push(`<li class="${i.level === 'note' ? 'note' : i.kind === 'spacing' || i.kind === 'bounds' ? 'err' : 'warn'}">${esc(i.msg)}${i.t ? ` <button type="button" data-t="${i.t}">Go to ${E.formatTime(i.t)}</button>` : ''}</li>`));
  list.innerHTML = items.join('') || '<li class="good">No problems found: speeds, climbs, spacing and height are all inside the limits.</li>';
}

// ---------- cameras ----------
const controls = new OrbitControls(camera, canvas);
controls.enabled = false; controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.495; controls.minDistance = 3; controls.maxDistance = 1500;
const camState = {
  reset: true, blend: 1, fromPos: new THREE.Vector3(), fromTgt: new THREE.Vector3(), fromFov: 50,
  pos: new THREE.Vector3(0, 30, 250), tgt: new THREE.Vector3(0, 60, 0), fov: 50,
  focus: new THREE.Vector3(0, 40, 0), extent: 40, orbitA: 0, flyS: 0, droneIdx: -1, droneLook: new THREE.Vector3(),
  shot: 'crowd', shotT: 0, shotN: 0,
};
const SHOTS = ['crowd', 'orbit', 'fly', 'low', 'drone', 'orbit', 'crowd', 'high', 'fly'];
function setCam(mode, quiet) {
  if (mode === S.cam && !camState.reset) return;
  camState.fromPos.copy(camera.position); camState.fromTgt.copy(camState.tgt); camState.fromFov = camera.fov;
  camState.blend = camState.reset ? 1 : 0;
  S.cam = mode;
  $('camSel').value = mode;
  $('nextDrone').hidden = !(mode === 'drone');
  controls.enabled = mode === 'free';
  if (mode === 'free') { controls.target.copy(camState.tgt); controls.update(); }
  if (mode === 'orbit') { const d = camera.position.clone().sub(camState.focus); camState.orbitA = Math.atan2(d.x, d.z); }
  if (mode === 'drone' && camState.droneIdx < 0) pickDrone();
  if (mode === 'cinematic') { camState.shotT = 0; camState.shotN = 0; camState.shot = SHOTS[0]; }
  if (!quiet) toast($('camSel').selectedOptions[0].textContent);
  saveHot();
}
function pickDrone() {
  const c = S.c; if (!c) return;
  const litIdx = [];
  for (let i = 0; i < c.N; i++) if (col[i * 3] + col[i * 3 + 1] + col[i * 3 + 2] > 0.02) litIdx.push(i);
  const pool = litIdx.length ? litIdx : [...Array(c.N).keys()];
  let k = pool[Math.floor(Math.random() * pool.length)];
  if (k === camState.droneIdx && pool.length > 1) k = pool[(pool.indexOf(k) + 1) % pool.length];
  camState.droneIdx = k;
}
const tmpV = new THREE.Vector3(), tmpW = new THREE.Vector3();
function groundY(x, z) { return S.envHandle ? S.envHandle.ground(x, z) : 0; }
function shotPose(kind, dt, out) {
  // out: { pos, tgt, fov }
  const F = camState.focus, ext = Math.max(18, camState.extent), env = S.envHandle;
  switch (kind) {
    case 'crowd': {
      const a = env.audience, t = performance.now() / 1000;
      out.pos.set(a[0] + Math.sin(t * 0.31) * 0.12, a[1] + Math.sin(t * 0.47) * 0.06, a[2]);
      // frame it like a photographer would: the show in the upper part, with the ground or water below it
      const d = Math.max(1, Math.hypot(F.x - out.pos.x, F.z - out.pos.z));
      const top = Math.atan2(F.y + ext * 1.12 - out.pos.y, d);
      let bottom = Math.min(-0.075, Math.atan2(F.y - ext * 1.1 - out.pos.y, d));
      if (env.water) bottom = Math.min(bottom, -0.55 * Math.atan2(F.y - out.pos.y, d)); // leave room for the reflection
      let half = (top - bottom) / 2;
      const needH = Math.atan((ext * 1.2) / d);
      half = Math.max(half, Math.atan(Math.tan(needH) / Math.max(0.4, camera.aspect)));
      // on a tall screen the extra height goes to the sky, not the dark ground at the viewer's feet
      const mid = Math.max((top + bottom) / 2, bottom + half * 0.92);
      out.tgt.set(F.x, out.pos.y + Math.tan(mid) * d, F.z);
      out.fov = THREE.MathUtils.clamp(2 * half * 180 / Math.PI, 26, 80);
      break;
    }
    case 'orbit': case 'high': {
      camState.orbitA += dt * 0.055;
      const r = Math.max(150, ext * 3.2), a = camState.orbitA;
      const y = Math.max(kind === 'high' ? F.y + r * 0.55 : Math.max(F.y * 0.55, 12), env.env.minCamY || 0);
      out.pos.set(F.x + Math.sin(a) * r, y, F.z + Math.cos(a) * r);
      out.tgt.copy(F); out.fov = 45;
      break;
    }
    case 'fly': {
      camState.flyS += dt * 0.075;
      const s = camState.flyS, r = ext * (1.15 + 0.55 * (0.5 + 0.5 * Math.sin(s * 0.7))) + 22;
      out.pos.set(F.x + Math.cos(s) * r, F.y + ext * 0.55 * Math.sin(s * 1.3) + 4, F.z + Math.sin(s) * r * 0.85);
      tmpV.set(-Math.sin(s) * r, 0, Math.cos(s) * r * 0.85).normalize();
      out.tgt.copy(F).lerp(tmpW.copy(out.pos).addScaledVector(tmpV, 60), 0.18);
      out.fov = 62;
      break;
    }
    case 'low': {
      out.pos.set(F.x + ext * 1.1, 0, F.z + ext * 1.6 + 30);
      out.pos.y = groundY(out.pos.x, out.pos.z) + 2.2;
      out.tgt.copy(F).y += ext * 0.2; out.fov = 58;
      break;
    }
    case 'overhead': {
      out.pos.set(F.x, F.y + ext * 2.4 + 90, F.z + ext * 0.9 + 25);
      out.tgt.copy(F); out.fov = 50;
      break;
    }
    case 'drone': {
      const k = camState.droneIdx;
      if (k < 0 || !S.c || k >= S.c.N) { pickDrone(); }
      const i = Math.max(0, camState.droneIdx) * 3;
      out.pos.set(pos[i], pos[i + 1] + 0.35, pos[i + 2]);
      tmpV.set(vel[i], vel[i + 1], vel[i + 2]);
      const sp = tmpV.length();
      const look = tmpW.copy(F);
      if (sp > 1.5) look.lerp(tmpV.normalize().multiplyScalar(60).add(out.pos), Math.min(0.6, (sp - 1.5) / 6));
      if (out.pos.distanceTo(F) < 6) look.copy(out.pos).add(tmpV.set(0, 0.1, -1).multiplyScalar(40));
      camState.droneLook.lerp(look, 1 - Math.exp(-dt * 3));
      out.tgt.copy(camState.droneLook); out.fov = 74;
      break;
    }
  }
  const gy = groundY(out.pos.x, out.pos.z) + 1.6;
  if (out.pos.y < gy) out.pos.y = gy;
  return out;
}
const pose = { pos: new THREE.Vector3(), tgt: new THREE.Vector3(), fov: 50 };
function updateCamera(dt) {
  if (camState.reset) {
    camState.reset = false; camState.blend = 1;
    camState.focus.set(0, 50, 0); camState.droneLook.copy(camState.focus);
  }
  if (S.cam === 'free') { controls.update(); camState.tgt.copy(controls.target); return; }
  let kind = S.cam;
  if (S.cam === 'cinematic') {
    camState.shotT += dt;
    const len = camState.shot === 'drone' ? 8 : 11;
    if (camState.shotT > len) {
      camState.shotT = 0; camState.shotN = (camState.shotN + 1) % SHOTS.length; camState.shot = SHOTS[camState.shotN];
      if (camState.shot === 'drone') { pickDrone(); camState.droneLook.copy(camState.focus); }
      if (camState.shot === 'orbit' || camState.shot === 'high') camState.orbitA = Math.random() * Math.PI * 2;
      camState.blend = 1; // a hard cut
      shotPose(camState.shot, 0, pose); camera.position.copy(pose.pos); camState.tgt.copy(pose.tgt); camera.fov = pose.fov;
    }
    kind = camState.shot;
  }
  shotPose(kind, dt, pose);
  if (camState.blend < 1) {
    camState.blend = Math.min(1, camState.blend + dt / 1.8);
    const k = camState.blend * camState.blend * (3 - 2 * camState.blend);
    camera.position.lerpVectors(camState.fromPos, pose.pos, k);
    camState.tgt.lerpVectors(camState.fromTgt, pose.tgt, k);
    camera.fov = camState.fromFov + (pose.fov - camState.fromFov) * k;
  } else {
    camera.position.copy(pose.pos); camState.tgt.copy(pose.tgt);
    camera.fov += (pose.fov - camera.fov) * (1 - Math.exp(-dt * 1.5));
  }
  camera.lookAt(camState.tgt);
  camera.updateProjectionMatrix();
}

// ---------- per-frame drone update ----------
const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), e3 = new THREE.Euler(), sc3 = new THREE.Vector3(), p3 = new THREE.Vector3();
const info = {};
let lastSceneName = '';
function updateDrones(dt) {
  const c = S.c; if (!c) return;
  E.sample(c, S.t, pos, col, info);
  const N = c.N, lp = lightPos.array, lc = lightCol.array;
  let lit = 0, cr = 0, cg = 0, cb = 0, minX = 1e9, minY = 1e9, minZ = 1e9, maxX = -1e9, maxY = -1e9, maxZ = -1e9;
  const k = dt > 0 ? 1 / dt : 0, sm = 1 - Math.exp(-dt * 6);
  const showBodies = S.bodies && (S.cam === 'drone' || S.cam === 'fly' || S.cam === 'free' || (S.cam === 'cinematic' && (camState.shot === 'drone' || camState.shot === 'fly' || camState.shot === 'low')));
  const hideIdx = (S.cam === 'drone' || (S.cam === 'cinematic' && camState.shot === 'drone')) ? camState.droneIdx : -1;
  for (let i = 0; i < N; i++) {
    const j = i * 3;
    if (dt > 0) for (let a = 0; a < 3; a++) vel[j + a] += ((pos[j + a] - prev[j + a]) * k - vel[j + a]) * sm;
    prev[j] = pos[j]; prev[j + 1] = pos[j + 1]; prev[j + 2] = pos[j + 2];
    lp[j] = pos[j]; lp[j + 1] = pos[j + 1] - 0.1; lp[j + 2] = pos[j + 2];
    const r = col[j], g = col[j + 1], b = col[j + 2], s = r + g + b;
    if (i === hideIdx) { lc[j] = lc[j + 1] = lc[j + 2] = 0; } else { lc[j] = r; lc[j + 1] = g; lc[j + 2] = b; }
    if (s > 0.02 && pos[j + 1] > 1) {
      lit++; cr += r; cg += g; cb += b;
      if (pos[j] < minX) minX = pos[j]; if (pos[j] > maxX) maxX = pos[j];
      if (pos[j + 1] < minY) minY = pos[j + 1]; if (pos[j + 1] > maxY) maxY = pos[j + 1];
      if (pos[j + 2] < minZ) minZ = pos[j + 2]; if (pos[j + 2] > maxZ) maxZ = pos[j + 2];
    }
    if (showBodies) {
      // tilt into the direction of travel, like a real quadcopter
      const vx = vel[j], vz = vel[j + 2];
      e3.set(THREE.MathUtils.clamp(vz * 0.035, -0.45, 0.45), 0, THREE.MathUtils.clamp(-vx * 0.035, -0.45, 0.45));
      q4.setFromEuler(e3); sc3.setScalar(i === hideIdx ? 0 : 1);
      m4.compose(p3.set(pos[j], pos[j + 1] + 0.02, pos[j + 2]), q4, sc3);
      bodies.setMatrixAt(i, m4);
    }
  }
  bodies.visible = showBodies;
  if (showBodies) bodies.instanceMatrix.needsUpdate = true;
  lightPos.needsUpdate = true; lightCol.needsUpdate = true;
  // focus point and size of the lit part of the swarm, eased so cameras move calmly
  const f = 1 - Math.exp(-dt * 1.2);
  if (lit) {
    tmpV.set((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2);
    camState.focus.lerp(tmpV, f || 1);
    const ext = Math.max(maxX - minX, maxY - minY, maxZ - minZ) / 2;
    camState.extent += (ext - camState.extent) * (f || 1);
    const avg = 1 / lit, bright = (cr + cg + cb) * avg / 3;
    swarmLight.color.setRGB(cr * avg, cg * avg, cb * avg).multiplyScalar(1 / Math.max(0.05, bright));
    swarmLight.intensity = Math.min(1, lit / 120) * 1100 * bright;
    swarmLight.position.copy(camState.focus);
    haze.position.copy(camState.focus);
    haze.scale.setScalar(Math.max(60, camState.extent * 4.2));
    haze.material.color.setRGB(cr * avg, cg * avg, cb * avg).multiplyScalar(0.045 * Math.min(1, lit / 150));
  } else { swarmLight.intensity = 0; haze.material.color.setRGB(0, 0, 0); }
  // drones lift off from the pad's deck
  const name = info.name || '';
  if (name !== lastSceneName) { lastSceneName = name; $('sceneName').textContent = name ? `${name}` : ''; }
}

// ---------- music ----------
const audio = new Audio();
audio.preload = 'auto';
let audioUrl = null, audioName = '';
function syncAudio(force) {
  if (!audioUrl || !S.c) return;
  const off = parseFloat($('musicOffset').value) || 0;
  const want = S.t - off;
  if (want < 0 || want > (audio.duration || 1e9)) { if (!audio.paused) audio.pause(); return; }
  if (force || Math.abs(audio.currentTime - want) > 0.2) { try { audio.currentTime = want; } catch { /* not ready */ } }
  audio.playbackRate = S.speed;
  if (S.playing && audio.paused) audio.play().catch(() => {});
  if (!S.playing && !audio.paused) audio.pause();
}
function setMusic(file) {
  if (audioUrl) URL.revokeObjectURL(audioUrl);
  audioUrl = file ? URL.createObjectURL(file) : null; audioName = file ? file.name : '';
  audio.src = audioUrl || '';
  $('musicHint').textContent = file ? `Playing along: ${file.name}` : 'No music loaded. Pick an audio file from your device and it plays in time with the show.';
  $('musicBtn').style.color = file ? 'var(--accent)' : '';
  if (file) toast('Music ready: ' + file.name);
  syncAudio(true);
}

// ---------- playback ----------
function setPlaying(p) {
  S.playing = p;
  $('playIcon').innerHTML = p ? '<path d="M6 4h4v16H6zM14 4h4v16h-4z"/>' : '<path d="M7 4.5v15l13-7.5z"/>';
  $('play').setAttribute('aria-label', p ? 'Pause' : 'Play');
  if (p && S.c && S.t >= S.c.duration - 0.05) S.t = 0;
  syncAudio(true);
  poke();
}
function seek(t) { if (!S.c) return; S.t = Math.max(0, Math.min(S.c.duration, t)); syncAudio(true); }
function updateTimeUI() {
  if (!S.c) return;
  const sk = $('seek');
  if (!seeking) sk.value = S.t.toFixed(1);
  sk.style.setProperty('--p', (S.t / S.c.duration * 100).toFixed(2) + '%');
  $('time').textContent = `${E.formatTime(S.t)} / ${E.formatTime(S.c.duration)}`;
}

// ---------- quality watchdog: step down once if frames are slow ----------
let fpsAcc = 0, fpsN = 0, fpsWin = 0, steppedDown = false;
function watchFrames(dt) {
  if (steppedDown || dt > 0.5) return;
  fpsAcc += dt; fpsN++; fpsWin += dt;
  if (fpsWin < 4) return;
  const avg = fpsAcc / fpsN; fpsAcc = fpsN = fpsWin = 0;
  if (avg > 0.045 && S.quality !== 'low') {
    steppedDown = true;
    setQuality(S.quality === 'high' ? 'medium' : 'low');
    toast('Lowered the picture quality to keep things smooth. You can change it in Settings.');
  }
}
function setQuality(q) {
  S.quality = q; store.set('quality', q);
  buildComposer();
  bloomPass.strength = 0.85 * S.bloom;
  setEnv(S.envId, true);
}

// ---------- the loop ----------
let last = performance.now(), simClock = 0, frames = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now; simClock += dt; frames++;
  if (S.playing && S.c) {
    S.t += dt * S.speed;
    if (S.t >= S.c.duration) { S.t = S.c.duration; setPlaying(false); }
    if (frames % 30 === 0) syncAudio(false);
  }
  updateDrones(S.playing ? dt * S.speed : 0.0001);
  updateCamera(dt);
  const sh = renderer.domElement.height;
  lightMat.uniforms.uScale.value = sh / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  lightMat.uniforms.uPR.value = pixelRatio();
  S.envHandle?.update(simClock, dt, camera);
  composer.render(dt);
  updateTimeUI();
  watchFrames(dt);
  requestAnimationFrame(frame);
}

// ---------- UI ----------
let toastTimer;
function toast(msg) { const el = $('toast'); el.textContent = msg; el.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), 2600); }
let idleTimer;
function poke() { $('app').classList.remove('idle'); clearTimeout(idleTimer); idleTimer = setTimeout(() => { if (S.playing && !document.querySelector('dialog[open]')) $('app').classList.add('idle'); }, 3500); }
['pointermove', 'pointerdown', 'keydown', 'touchstart'].forEach((ev) => addEventListener(ev, poke, { passive: true }));
let seeking = false;
$('seek').addEventListener('input', (e) => { seeking = true; seek(parseFloat(e.target.value)); });
$('seek').addEventListener('change', () => { seeking = false; });
$('play').addEventListener('click', () => setPlaying(!S.playing));
$('showSel').addEventListener('change', (e) => { setShow(e.target.value); setPlaying(true); });
$('envSel').innerHTML = ENVS.map((e) => `<option value="${e.id}">${e.name}</option>`).join('');
$('envSel').addEventListener('change', (e) => setEnv(e.target.value));
$('camSel').addEventListener('change', (e) => setCam(e.target.value));
$('nextDrone').addEventListener('click', () => { pickDrone(); toast('Riding drone ' + (camState.droneIdx + 1)); });
$('speedSel').addEventListener('change', (e) => { S.speed = parseFloat(e.target.value); syncAudio(true); });
$('fsBtn').addEventListener('click', toggleFullscreen);
function toggleFullscreen() {
  const d = document, el = d.documentElement;
  const fs = d.fullscreenElement || d.webkitFullscreenElement;
  try {
    if (fs) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
    else if (el.requestFullscreen) el.requestFullscreen().catch(() => cinemaMode());
    else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
    else cinemaMode();
  } catch { cinemaMode(); }
}
function cinemaMode() { setPlaying(true); $('app').classList.add('idle'); toast('Tap anywhere to bring the controls back'); }
addEventListener('keydown', (e) => {
  if (e.target.closest('textarea,input,select') || document.querySelector('dialog[open]')) return;
  if (e.key === ' ') { e.preventDefault(); setPlaying(!S.playing); }
  else if (e.key === 'ArrowRight') seek(S.t + 5);
  else if (e.key === 'ArrowLeft') seek(S.t - 5);
  else if (e.key === 'f' || e.key === 'F') toggleFullscreen();
  else if (e.key === 'c' || e.key === 'C') { const o = [...$('camSel').options].map((x) => x.value); setCam(o[(o.indexOf(S.cam) + 1) % o.length]); }
  else if (e.key === 'n' || e.key === 'N') { if (S.cam === 'drone') { pickDrone(); toast('Riding drone ' + (camState.droneIdx + 1)); } }
  else if (/^[1-5]$/.test(e.key)) setEnv(ENVS[+e.key - 1].id);
});
// dragging the view while a moving camera runs switches to free look
canvas.addEventListener('pointerdown', () => { if (S.cam !== 'free') { setCam('free', true); toast('Free look: drag to orbit, pinch or scroll to zoom'); } });

// load dialog
let pending = null;
$('loadBtn').addEventListener('click', () => { $('loadDlg').showModal(); });
$('fileBtn').addEventListener('click', () => $('fileIn').click());
$('fileIn').addEventListener('change', async (e) => { const f = e.target.files[0]; if (!f) return; $('showText').value = await f.text(); e.target.value = ''; checkPasted(); });
$('showText').addEventListener('input', () => { pending = null; $('playNewBtn').disabled = true; });
$('checkBtn').addEventListener('click', checkPasted);
async function checkPasted() {
  const list = $('loadMsgs'), txt = $('showText').value.trim();
  pending = null; $('playNewBtn').disabled = true;
  if (!txt) { list.innerHTML = '<li class="warn">Paste a show first.</li>'; return; }
  let src;
  try { src = JSON.parse(stripFences(txt)); }
  catch (err) {
    const m = /position (\d+)/.exec(err.message); let where = '';
    if (m) { const p = +m[1], before = stripFences(txt).slice(0, p); where = ` (line ${before.split('\n').length}, column ${p - before.lastIndexOf('\n')})`; }
    list.innerHTML = `<li class="err">This isn't valid JSON${where}. Check for a missing comma, a trailing comma or an unclosed bracket.</li>`; return;
  }
  const v = E.validate(src);
  if (v.errors.length) { renderIssues(list, null, v.warnings, v.errors); return; }
  const c = E.compile(src);
  if (!c.ok) { renderIssues(list, null, c.warnings, c.errors); return; }
  list.innerHTML = '<li class="note">Valid. Running the safety check…</li>';
  const issues = await E.checkAsync(c, { dt: 0.1 });
  renderIssues(list, issues, c.warnings, null);
  list.insertAdjacentHTML('afterbegin', `<li class="good">“${(src.title || 'Untitled').replace(/[<&>]/g, '')}”: ${c.N} drones, ${E.formatTime(c.duration)} long, ${c.plan.length} scenes.</li>`);
  pending = src; $('playNewBtn').disabled = false;
}
function stripFences(t) { const m = /```(?:json)?\s*([\s\S]*?)```/.exec(t); return m ? m[1] : t; }
$('playNewBtn').addEventListener('click', () => {
  if (!pending) return;
  const base = (pending.title || 'my-show').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'my-show';
  let id = 'custom-' + base, n = 2; while (S.shows.has(id) && S.shows.get(id).custom && JSON.stringify(S.shows.get(id).src) !== JSON.stringify(pending)) id = `custom-${base}-${n++}`;
  S.shows.set(id, { id, title: pending.title || 'Untitled show', src: pending, custom: true });
  store.set('custom', [...S.shows.values()].filter((s) => s.custom).map(({ id: i, title, src }) => ({ id: i, title, src })));
  fillShowSelect(); setShow(id); setPlaying(true);
  $('loadDlg').close();
});
$('loadMsgs').addEventListener('click', (e) => { const t = e.target.closest('button[data-t]'); if (t) { $('loadDlg').close(); } });
$('copyShowBtn').addEventListener('click', () => copy(JSON.stringify(S.shows.get(S.showId)?.src ?? {}, null, 2), 'Show JSON copied'));
async function copy(text, msg) { try { await navigator.clipboard.writeText(text); toast(msg); } catch { toast('Copying was blocked here. Select the text and copy it by hand.'); } }

// safety report
$('safety').addEventListener('click', () => {
  const c = S.c; if (!c) return;
  $('reportHint').textContent = S.issues ? `“${c.show.title}”: ${c.N} drones, ${E.formatTime(c.duration)}. Limits: ${E.LIMITS.maxSpeed} m/s, climbing ${E.LIMITS.maxVertical} m/s, ${E.LIMITS.minSpacing} m apart, ${E.LIMITS.ceiling} m ceiling.` : 'Still checking. Open this again in a moment.';
  renderIssues($('reportList'), S.issues || [], c.warnings, null);
  $('reportDlg').showModal();
});
$('reportList').addEventListener('click', (e) => { const b = e.target.closest('button[data-t]'); if (b) { seek(parseFloat(b.dataset.t) - 2); setPlaying(false); $('reportDlg').close(); } });

// guide
let guideText = '';
$('guideBtn').addEventListener('click', async () => {
  $('guideDlg').showModal();
  if (guideText) return;
  try { guideText = await (await fetch('PROTOCOL.md')).text(); $('guideBody').innerHTML = md(guideText); }
  catch { $('guideBody').innerHTML = '<p>The guide could not be loaded.</p>'; }
});
$('guideBody').addEventListener('click', (e) => { const b = e.target.closest('button[data-copy]'); if (b) copy(b.parentElement.querySelector('code').textContent, 'Copied'); });
$('copyPromptBtn').addEventListener('click', async () => {
  if (!guideText) guideText = await (await fetch('PROTOCOL.md')).text().catch(() => '');
  const m = /```prompt\n([\s\S]*?)```/.exec(guideText);
  copy(m ? m[1] : guideText, 'AI prompt copied. Paste it into any AI and describe your show.');
});
$('copyGuideBtn').addEventListener('click', () => copy(guideText, 'Guide copied'));
function md(src) {
  const esc = (t) => t.replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch]);
  const inline = (t) => esc(t).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  const out = [], lines = src.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^```/.test(l)) { const buf = []; i++; while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]); out.push(`<pre><button type="button" data-copy>Copy</button><code>${esc(buf.join('\n'))}</code></pre>`); continue; }
    if (/^<!--/.test(l)) continue;
    let m;
    if ((m = /^(#{1,3})\s+(.*)/.exec(l))) { out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); continue; }
    if (/^\|/.test(l)) {
      const rows = []; while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]); i--;
      const cells = (r) => r.replace(/^\||\|$/g, '').split('|').map((x) => x.trim());
      const body = rows.filter((r) => !/^\|[\s:-|]+\|$/.test(r));
      out.push(`<table><thead><tr>${cells(body[0]).map((x) => `<th>${inline(x)}</th>`).join('')}</tr></thead><tbody>${body.slice(1).map((r) => `<tr>${cells(r).map((x) => `<td>${inline(x)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      continue;
    }
    if (/^\s*[-*]\s+/.test(l)) { const items = []; while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*]\s+/, '')); i--; out.push(`<ul>${items.map((x) => `<li>${inline(x)}</li>`).join('')}</ul>`); continue; }
    if (/^\s*\d+\.\s+/.test(l)) { const items = []; while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*\d+\.\s+/, '')); i--; out.push(`<ol>${items.map((x) => `<li>${inline(x)}</li>`).join('')}</ol>`); continue; }
    if (!l.trim()) continue;
    const para = [l]; while (i + 1 < lines.length && lines[i + 1].trim() && !/^(#|```|\||\s*[-*]\s|\s*\d+\.\s|<!--)/.test(lines[i + 1])) para.push(lines[++i]);
    out.push(`<p>${inline(para.join(' '))}</p>`);
  }
  return out.join('\n');
}

// settings and music
$('settingsBtn').addEventListener('click', () => { document.querySelectorAll('input[name=q]').forEach((r) => { r.checked = r.value === S.quality; }); $('settingsDlg').showModal(); });
document.querySelectorAll('input[name=q]').forEach((r) => r.addEventListener('change', () => { steppedDown = true; setQuality(r.value); toast('Quality: ' + r.value); }));
$('bloomIn').value = S.bloom; $('expoIn').value = S.expo; $('bodiesIn').checked = S.bodies;
$('bloomIn').addEventListener('input', (e) => { S.bloom = +e.target.value; bloomPass.strength = 0.85 * S.bloom; store.set('bloom', S.bloom); });
$('expoIn').addEventListener('input', (e) => { S.expo = +e.target.value; renderer.toneMappingExposure = (ENVS.find((x) => x.id === S.envId)?.exposure || 1) * S.expo; store.set('expo', S.expo); });
$('bodiesIn').addEventListener('change', (e) => { S.bodies = e.target.checked; store.set('bodies', S.bodies); });
$('musicBtn').addEventListener('click', () => $('musicIn').click());
$('musicPick').addEventListener('click', () => $('musicIn').click());
$('musicIn').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) setMusic(f); e.target.value = ''; });
$('musicClear').addEventListener('click', () => { setMusic(null); audio.pause(); });
$('musicOffset').addEventListener('change', () => syncAudio(true));

// keep the view where it was if the page reloads with a new version
function saveHot() { hot?.snapshot?.(() => ({ showId: S.showId, envId: S.envId, cam: S.cam, t: S.t })); }

// ---------- start ----------
async function start(saved = {}) {
  try {
    buildComposer();
    $('loadMsg').textContent = 'Loading the shows…';
    await loadStarters();
    const firstShow = S.shows.has(saved.showId) ? saved.showId : 'first-light';
    const envFromShow = S.shows.get(firstShow)?.src.environment;
    setEnv(saved.envId || envFromShow || 'harbor', true);
    setShow(firstShow, { t: saved.t || 0, keepEnv: !!saved.envId });
    setCam(saved.cam || 'cinematic', true);
    $('loading').classList.add('gone');
    poke();
    requestAnimationFrame((t) => { last = t; frame(t); });
    if (!saved.showId) setTimeout(() => toast('Press play. Drag to look around, or pick a camera below.'), 900);
    saveHot();
  } catch (err) {
    console.error(err);
    $('loadMsg').textContent = 'Something went wrong while starting: ' + err.message;
  }
}
addEventListener('error', (e) => { if (!$('loading').classList.contains('gone')) $('loadMsg').textContent = 'Error: ' + e.message; });
hot?.ready ? hot.ready(start) : start(hot?.data ?? {});
window.__droneShow = { S, E, setShow, setEnv, setCam, seek, setPlaying, camState, renderer, lights, scene, camera, THREE, get composer() { return composer; }, get bloom() { return bloomPass; } };
}
