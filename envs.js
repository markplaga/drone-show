// The five places a show can fly in. Each one builds its own sky, ground, lights and details.
// Everything is generated in code: no image files, so the page works offline and inside the sandbox.
import * as THREE from 'three';
import { Water } from './lib/addons/objects/NightWater.js';

// ---------- small helpers ----------
const lin = (hex) => new THREE.Color(hex); // hex strings are sRGB; Color keeps them linear for lighting
function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function hash2(x, y) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, oct = 5) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, y * f); f *= 2.03; a *= 0.5; } return s; }
function ridged(x, y, oct = 5) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < oct; i++) { const n = 1 - Math.abs(vnoise(x * f, y * f) * 2 - 1); s += a * n * n; f *= 2.1; a *= 0.5; } return s; }
const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

// ---------- the sky, baked into a cube map once per place ----------
const SKY_VERT = /* glsl */`
varying vec3 vDir;
void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const SKY_FRAG = /* glsl */`
precision highp float;
varying vec3 vDir;
uniform vec3 uZenith, uHorizon, uGlow, uMoonDir, uMoonColor, uMilkyN, uMilkyA, uMilkyB;
uniform vec2 uGlowDir; uniform float uGlowAll, uGlowSide, uMoonSize, uMoonOn, uStars, uMilky;
float h31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 h33(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float n3(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm3(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * n3(p); p *= 2.07; a *= 0.5; } return s; }
vec3 starLayer(vec3 d, float scale, float keep, float bright) {
  vec3 p = d * scale, c = floor(p), f = fract(p);
  float h = h31(c);
  if (h < keep) return vec3(0.0);
  vec3 r = h33(c) * 0.6 + 0.2;
  float dist = length(f - r);
  float m = smoothstep(0.32, 0.0, dist);
  float temp = h33(c + 7.0).x;
  vec3 col = mix(vec3(1.0, 0.78, 0.6), vec3(0.75, 0.85, 1.0), temp);
  return col * m * bright * pow((h - keep) / (1.0 - keep), 2.0);
}
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  float up = clamp(h, 0.0, 1.0);
  vec3 col = mix(uHorizon, uZenith, pow(up, 0.42));
  if (h < 0.0) col = uHorizon * mix(1.0, 0.55, clamp(-h * 6.0, 0.0, 1.0));
  // light pollution or twilight glow near the horizon
  vec2 dxz = normalize(d.xz + 1e-5);
  float side = max(dot(dxz, uGlowDir), 0.0);
  col += uGlow * exp(-max(h, 0.0) * 7.0) * (uGlowAll + uGlowSide * pow(side, 3.0));
  float vis = smoothstep(-0.02, 0.22, h);
  // milky way: a soft band with dust lanes and a dense star field
  float b = dot(d, uMilkyN);
  float band = exp(-b * b * 24.0) * uMilky;
  if (band > 0.002) {
    float cloud = fbm3(d * 5.0 + 3.0);
    float dust = smoothstep(0.45, 0.75, fbm3(d * 11.0 + 9.0)) * exp(-b * b * 120.0);
    float core = pow(max(dot(d, uMilkyA), 0.0), 6.0);
    vec3 mw = mix(vec3(0.55, 0.6, 0.8), vec3(1.0, 0.82, 0.62), core) * (0.018 + 0.05 * core);
    col += mw * band * (0.4 + cloud) * (1.0 - 0.85 * dust) * vis;
    col += starLayer(d, 420.0, 0.82, 0.9) * band * vis;
  }
  // stars, fainter towards the horizon where the air is thicker
  col += (starLayer(d, 160.0, 0.968, 1.2 * uStars) + starLayer(d, 300.0, 0.958, 0.5 * uStars)) * vis;
  // the moon and its halo
  if (uMoonOn > 0.5) {
    float m = dot(d, uMoonDir);
    float cs = cos(uMoonSize);
    float disc = smoothstep(cs, cs + 0.00004, m);
    float mare = fbm3(d * 90.0);
    col = mix(col, uMoonColor * (1.7 + 0.9 * mare), disc);
    col += uMoonColor * (pow(max(m, 0.0), 2000.0) * 0.5 + pow(max(m, 0.0), 60.0) * 0.05 + pow(max(m, 0.0), 6.0) * 0.012) * (1.0 - disc);
  }
  gl_FragColor = vec4(col, 1.0);
}`;

function bakeSky(renderer, s, size) {
  const mat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false,
    uniforms: {
      uZenith: { value: lin(s.zenith) }, uHorizon: { value: lin(s.horizon) }, uGlow: { value: lin(s.glow || '#000000') },
      uGlowDir: { value: new THREE.Vector2(...(s.glowDir || [0, -1])).normalize() }, uGlowAll: { value: s.glowAll ?? 0.3 }, uGlowSide: { value: s.glowSide ?? 1 },
      uMoonDir: { value: new THREE.Vector3(...(s.moonDir || [0, 1, 0])).normalize() }, uMoonColor: { value: lin(s.moonColor || '#ffffff') },
      uMoonSize: { value: s.moonSize ?? 0.016 }, uMoonOn: { value: s.moon ? 1 : 0 },
      uStars: { value: s.stars ?? 1 }, uMilky: { value: s.milky ?? 0 },
      uMilkyN: { value: new THREE.Vector3(...(s.milkyNormal || [0.6, 0.2, 0.77])).normalize() },
      uMilkyA: { value: new THREE.Vector3(...(s.milkyCore || [-0.6, 0.35, -0.7])).normalize() },
    },
  });
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 64, 32), mat));
  const rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const cam = new THREE.CubeCamera(0.1, 100, rt);
  cam.update(renderer, scene);
  mat.dispose(); scene.children[0].geometry.dispose();
  return rt;
}

// ---------- bright stars that twinkle (drawn as points far away, following the camera) ----------
function makeStars(count, seed, bright = 1) {
  const R = mulberry(seed), pos = [], col = [], size = [], phase = [];
  for (let i = 0; i < count; i++) {
    const y = Math.pow(R(), 0.8) * 0.98 + 0.02, a = R() * Math.PI * 2, r = Math.sqrt(1 - y * y);
    pos.push(Math.cos(a) * r * 4000, y * 4000, Math.sin(a) * r * 4000);
    const m = (Math.pow(R(), 6) * 2.6 + 0.12) * bright, t = R();
    const c = t < 0.2 ? [1, 0.75, 0.55] : t < 0.75 ? [1, 0.97, 0.92] : [0.75, 0.85, 1];
    col.push(c[0] * m, c[1] * m, c[2] * m);
    size.push(1 + Math.pow(R(), 4) * 2.2); phase.push(R() * 10);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 1));
  g.setAttribute('aPhase', new THREE.Float32BufferAttribute(phase, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPR: { value: 1 } },
    vertexShader: `attribute float aSize; attribute float aPhase; attribute vec3 color; uniform float uTime, uPR; varying vec3 vC;
      void main(){ float hz = smoothstep(0.0, 900.0, position.y);
        float tw = 0.65 + 0.35 * sin(uTime * (1.7 + aPhase * 0.4) + aPhase * 6.3) * (1.2 - hz * 0.6);
        vC = color * tw * mix(0.25, 1.0, hz); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = aSize * uPR; }`,
    fragmentShader: `varying vec3 vC; void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(vC * a, 1.0); }`,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  });
  const p = new THREE.Points(g, m);
  p.frustumCulled = false; p.renderOrder = -1;
  return p;
}

// ---------- generic glowing points (shore lights, windows far away, phone lights, bridge cables) ----------
function makeLights(list, opts = {}) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(list.pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(list.col, 3));
  g.setAttribute('aSize', new THREE.Float32BufferAttribute(list.size, 1));
  g.setAttribute('aPhase', new THREE.Float32BufferAttribute(list.phase || list.size.map((_, i) => (i * 0.618) % 1), 1));
  const m = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uPR: { value: 1 }, uBlink: { value: opts.blink || 0 }, uTwinkle: { value: opts.twinkle || 0 } }]),
    vertexShader: `attribute float aSize; attribute float aPhase; attribute vec3 color; uniform float uTime, uPR, uBlink, uTwinkle; varying vec3 vC;
      #include <fog_pars_vertex>
      void main(){ vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float k = 1.0;
        if (uBlink > 0.0) k = step(0.82, fract(uTime * uBlink + aPhase));
        if (uTwinkle > 0.0) { float s = fract(sin(floor(uTime * 1.3 + aPhase * 50.0) * 12.9898 + aPhase * 78.2) * 43758.5); k = mix(1.0, smoothstep(0.25, 0.6, s), uTwinkle); }
        vC = color * k;
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = max(1.0, aSize * uPR * 300.0 / -mvPosition.z);
        #include <fog_vertex>
      }`,
    fragmentShader: `varying vec3 vC;
      #include <fog_pars_fragment>
      void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.05, d); gl_FragColor = vec4(vC * a, 1.0);
        #include <fog_fragment>
      }`,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: true,
  });
  const p = new THREE.Points(g, m);
  p.frustumCulled = false;
  return p;
}
function lightList() { return { pos: [], col: [], size: [], phase: [] }; }
function addLight(L, x, y, z, c, size, phase) { L.pos.push(x, y, z); L.col.push(c[0], c[1], c[2]); L.size.push(size); L.phase.push(phase ?? Math.random()); }

// ---------- water ----------
let waterNormalsTex = null;
function waterNormals() {
  if (waterNormalsTex) return waterNormalsTex;
  const S = 256, data = new Uint8Array(S * S * 4), hgt = new Float32Array(S * S);
  // periodic noise so the texture tiles without seams
  const per = (x, y, p) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const H = (a, b) => hash2(((a % p) + p) % p, ((b % p) + p) % p);
    const a = H(xi, yi), b = H(xi + 1, yi), c = H(xi, yi + 1), d = H(xi + 1, yi + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
  // a sum of many small waves running in different directions; whole-number wave counts keep it seamless
  const W = [], RW = mulberry(77);
  for (let i = 0; i < 64; i++) {
    let kx = 0, ky = 0; while (kx === 0 && ky === 0) { const r = 2 + Math.pow(RW(), 1.6) * 22, a = RW() * Math.PI * 2; kx = Math.round(Math.cos(a) * r); ky = Math.round(Math.sin(a) * r); }
    W.push([kx, ky, 1 / Math.pow(Math.hypot(kx, ky), 1.15), RW() * Math.PI * 2]);
  }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let s = 0; const u = (x / S) * Math.PI * 2, v = (y / S) * Math.PI * 2;
    for (const [kx, ky, amp, ph] of W) s += amp * Math.sin(kx * u + ky * v + ph);
    s += 0.12 * per(x / S * 32, y / S * 32, 32);
    hgt[y * S + x] = s * 1.6;
  }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const hL = hgt[y * S + ((x - 1 + S) % S)], hR = hgt[y * S + ((x + 1) % S)], hD = hgt[((y - 1 + S) % S) * S + x], hU = hgt[((y + 1) % S) * S + x];
    const nx = (hL - hR) * 2.2, nz = (hD - hU) * 2.2, ny = 1, l = Math.hypot(nx, ny, nz), i = (y * S + x) * 4;
    data[i] = (nx / l * 0.5 + 0.5) * 255; data[i + 1] = (nz / l * 0.5 + 0.5) * 255; data[i + 2] = (ny / l * 0.5 + 0.5) * 255; data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  waterNormalsTex = t;
  return t;
}
function makeWater(ctx, o) {
  const res = ctx.quality.water;
  const w = new Water(new THREE.PlaneGeometry(o.size || 8000, o.size || 8000), {
    textureWidth: res, textureHeight: res, waterNormals: waterNormals(),
    sunDirection: new THREE.Vector3(...o.moonDir).normalize(), sunColor: lin(o.moonColor || '#9fb3d9'),
    waterColor: lin(o.color || '#03121f'), distortionScale: o.distortion ?? 2.2, fog: true,
  });
  w.rotation.x = -Math.PI / 2;
  w.material.uniforms.size.value = o.ripple ?? 1.6;
  return w;
}

// ---------- terrain ----------
function makeTerrain({ size, seg, height, color, center = [0, 0], roughness = 0.95 }) {
  const g = new THREE.PlaneGeometry(size, size, seg, seg);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position, cols = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + center[0], z = p.getZ(i) + center[1];
    const y = height(x, z);
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  const n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) { color(p.getX(i), p.getY(i), p.getZ(i), n.getY(i), c); cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness: 0 }));
  return m;
}

// ---------- trees, cabins, launch barge ----------
function pineGeometry() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.18, 0.28, 2.4, 5); trunk.translate(0, 1.2, 0); parts.push([trunk, [0.09, 0.06, 0.04]]);
  [[2.4, 4.2, 1.8], [1.9, 3.6, 4.2], [1.3, 3.0, 6.4], [0.7, 2.4, 8.4]].forEach(([r, h, y]) => { const cg = new THREE.ConeGeometry(r, h, 7); cg.translate(0, y + h / 2 - 0.4, 0); parts.push([cg, [0.035, 0.07, 0.045]]); });
  return mergeColored(parts);
}
function mergeColored(parts) {
  const pos = [], nor = [], col = [];
  for (const [geo, c] of parts) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); col.push(c[0], c[1], c[2]); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}
function scatterPines(count, seed, place, scaleRange = [0.8, 1.6], snow = 0) {
  const R = mulberry(seed), geo = pineGeometry();
  if (snow) { const c = geo.attributes.color, p = geo.attributes.position, n = geo.attributes.normal; for (let i = 0; i < c.count; i++) if (p.getY(i) > 2.5 && n.getY(i) > 0.25) c.setXYZ(i, 0.35 * snow + 0.05, 0.38 * snow + 0.07, 0.42 * snow + 0.06); }
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3();
  let k = 0;
  for (let tries = 0; k < count && tries < count * 20; tries++) {
    const spot = place(R);
    if (!spot) continue;
    const sc = scaleRange[0] + R() * (scaleRange[1] - scaleRange[0]);
    q.setFromAxisAngle(v.set(0, 1, 0), R() * 6.28); s.set(sc * (0.85 + R() * 0.3), sc, sc * (0.85 + R() * 0.3));
    m.compose(v.set(spot[0], spot[1] - 0.3, spot[2]), q, s);
    mesh.setMatrixAt(k++, m);
  }
  mesh.count = k;
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}
function makeBarge(group, y, lights) {
  const deck = new THREE.Mesh(new THREE.BoxGeometry(60, 2.4, 60), new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.8, metalness: 0.3 }));
  deck.position.y = y - 1.2;
  group.add(deck);
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2, r = 30, x = Math.max(-30, Math.min(30, Math.cos(a) * r * 1.42)), z = Math.max(-30, Math.min(30, Math.sin(a) * r * 1.42));
    addLight(lights, x, y + 0.4, z, i % 2 ? [3, 0.25, 0.15] : [2.4, 2.4, 2.2], 0.45);
  }
}
function makePad(group, groundY, lights) {
  const pad = new THREE.Mesh(new THREE.BoxGeometry(56, 0.3, 56), new THREE.MeshStandardMaterial({ color: 0x45484d, roughness: 0.85 }));
  pad.position.y = groundY + 0.15;
  group.add(pad);
  for (let i = 0; i < 32; i++) {
    const t = i / 8, side = Math.floor(t), f = t - side, e = 28;
    const [x, z] = [[-e + f * 2 * e, -e], [e, -e + f * 2 * e], [e - f * 2 * e, e], [-e, e - f * 2 * e]][side];
    addLight(lights, x, groundY + 0.5, z, side % 2 ? [2.6, 0.3, 0.2] : [0.4, 2.6, 0.6], 0.4);
  }
}

// ---------- building facades with lit windows ----------
function buildingMaterial() {
  return new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 } }]),
    vertexShader: `attribute float aSeed; varying vec3 vW; varying vec3 vN; varying float vSeed; varying vec3 vLocal;
      #include <fog_pars_vertex>
      void main(){ vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0); vW = w.xyz; vSeed = aSeed; vLocal = position;
        vN = normalize(mat3(modelMatrix * instanceMatrix) * normal);
        vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `varying vec3 vW; varying vec3 vN; varying float vSeed; varying vec3 vLocal; uniform float uTime;
      #include <fog_pars_fragment>
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main(){
        vec3 base = vec3(0.006, 0.007, 0.010) + vec3(0.004, 0.005, 0.009) * max(vN.y, 0.0);
        vec3 col = base;
        if (abs(vN.y) < 0.5) {
          float u = abs(vN.x) > 0.5 ? vW.z : vW.x;
          vec2 cell = vec2(u / 2.4, vW.y / 3.4);
          vec2 id = floor(cell), f = fract(cell);
          float win = step(0.18, f.x) * step(f.x, 0.82) * step(0.28, f.y) * step(f.y, 0.82);
          float r = h(id + vSeed * 17.0);
          float rowOn = step(0.35, h(vec2(id.y, vSeed * 3.0)));
          float lit = step(0.74 - 0.22 * fract(vSeed * 7.3), r) * rowOn;
          float kind = h(id * 1.7 + vSeed);
          vec3 lc = kind < 0.55 ? vec3(1.0, 0.62, 0.3) : kind < 0.85 ? vec3(0.95, 0.9, 0.8) : vec3(0.55, 0.7, 1.0);
          float k = 0.22 + 1.1 * pow(h(id + 3.1 + vSeed), 3.0);
          float ground = step(vW.y, 4.0);
          col += win * (lit * lc * k + (1.0 - lit) * vec3(0.012, 0.014, 0.02)) * (1.0 - ground);
          col += ground * vec3(0.9, 0.7, 0.45) * 0.35 * step(0.3, f.x);
        }
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }`,
  });
}

// ---------- the aurora: animated curtains in the northern sky ----------
function makeAurora() {
  const g = new THREE.PlaneGeometry(1, 1, 160, 1), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5, v = p.getY(i) + 0.5;
    const a = -2.3 + u * 1.6, r = 2600 + 300 * Math.sin(u * 7.0);
    p.setXYZ(i, Math.sin(a) * r * 1.2, 260 + v * 900, -Math.cos(a) * r * 0.9 - 400);
  }
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } }, side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec2 vUv; uniform float uTime;
      float h(float x){ return fract(sin(x * 91.7) * 43758.5); }
      float n(float x){ float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h(i), h(i + 1.0), f); }
      void main(){
        float x = vUv.x, y = vUv.y;
        float fold = n(x * 9.0 + uTime * 0.05) * 0.7 + n(x * 23.0 - uTime * 0.11) * 0.3;
        float rays = 0.55 + 0.45 * n(x * 160.0 + uTime * 0.6) * n(x * 47.0 - uTime * 0.3);
        float base = 0.08 + 0.12 * fold;
        float body = smoothstep(base - 0.06, base + 0.02, y) * exp(-(y - base) * 3.2);
        float edge = smoothstep(0.0, 0.08, x) * smoothstep(1.0, 0.9, x);
        vec3 green = vec3(0.1, 1.0, 0.45), violet = vec3(0.55, 0.2, 0.9);
        vec3 col = mix(green, violet, smoothstep(0.25, 0.75, y));
        float k = body * rays * edge * (0.45 + 0.55 * fold);
        gl_FragColor = vec4(col * k * 0.22, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false; mesh.renderOrder = -1;
  return mesh;
}

// ---------- the five places ----------
export const ENVS = [
  {
    id: 'harbor', name: 'Harbor City',
    exposure: 1.05, fog: { color: '#141922', density: 0.00055 },
    sky: { zenith: '#02040b', horizon: '#141922', glow: '#3b2c2c', glowDir: [0, -1], glowAll: 0.25, glowSide: 1.0, stars: 0.22, milky: 0, moon: true, moonDir: [-0.55, 0.22, -0.8], moonColor: '#ffe9c8', moonSize: 0.012 },
    moonLight: { color: '#aab8d8', intensity: 0.22 }, hemi: { sky: '#23304a', ground: '#0a0806', intensity: 0.35 },
    audience: [0, 3.1, 262], look: [0, 55, 0],
    build(ctx) {
      const g = new THREE.Group(), L = lightList(), R = mulberry(11);
      const water = makeWater(ctx, { moonDir: this.sky.moonDir, moonColor: '#ffd9a8', color: '#020a14', distortion: 1.1, ripple: 2.4 });
      g.add(water);
      // promenade where the crowd stands, and the far shore under the city
      const concrete = new THREE.MeshStandardMaterial({ color: 0x2a2b2e, roughness: 0.92 });
      const prom = new THREE.Mesh(new THREE.BoxGeometry(5000, 3, 600), concrete); prom.position.set(0, -0.3, 235 + 300); g.add(prom);
      const land = new THREE.Mesh(new THREE.BoxGeometry(6000, 3, 3000), new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 1 })); land.position.set(0, -1.0, -540 - 1500); g.add(land);
      for (let x = -1200; x <= 1200; x += 14) addLight(L, x, 6.5, 238, [2.2, 1.25, 0.5], 0.9);
      for (let x = -2000; x <= 2000; x += 18) addLight(L, x + R() * 6, 3 + R() * 2, -544 - R() * 4, R() < 0.7 ? [2.6, 1.3, 0.45] : [1.8, 2, 2.4], 1.3);
      // skyline
      const B = [], seeds = [];
      for (let i = 0; i < 340; i++) {
        const x = -1700 + R() * 3400, z = -580 - Math.pow(R(), 0.7) * 1500;
        const core = Math.exp(-Math.pow((x - 120) / 380, 2)) * Math.exp(-Math.pow((z + 850) / 440, 2));
        const hgt = 14 + R() * 30 + core * (80 + R() * 200) + (R() < 0.05 ? 60 : 0);
        const w = 16 + R() * 26, d = 16 + R() * 26;
        B.push([x, hgt, z, w, d]); seeds.push(R());
      }
      const bGeo = new THREE.BoxGeometry(1, 1, 1); bGeo.translate(0, 0.5, 0);
      bGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(seeds), 1));
      const bMat = buildingMaterial();
      const city = new THREE.InstancedMesh(bGeo, bMat, B.length), m4 = new THREE.Matrix4();
      B.forEach(([x, h, z, w, d], i) => { m4.makeScale(w, h, d); m4.setPosition(x, 0.5, z); city.setMatrixAt(i, m4); if (h > 120) addLight(L, x, h + 2, z, [4, 0.2, 0.1], 2.4, R()); });
      g.add(city);
      // a suspension bridge with lit cables, off to the right
      const steel = new THREE.MeshStandardMaterial({ color: 0x1d2226, roughness: 0.6, metalness: 0.5 });
      const x0 = 420, x1 = 1900, zb = -230, deckY = 42, towers = [800, 1520], topY = 165;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 4, 26), steel); deck.position.set((x0 + x1) / 2, deckY, zb); g.add(deck);
      towers.forEach((tx) => { for (const dz of [-11, 11]) { const t = new THREE.Mesh(new THREE.BoxGeometry(7, topY, 7), steel); t.position.set(tx, topY / 2, zb + dz); g.add(t); } addLight(L, tx, topY + 3, zb, [4, 0.2, 0.1], 2.6, 0.3); });
      const cable = (xa, xb, ya, yb, sag) => { for (let k = 0; k <= 60; k++) { const f = k / 60, x = xa + (xb - xa) * f, y = ya + (yb - ya) * f - sag * 4 * f * (1 - f); for (const dz of [-11, 11]) addLight(L, x, y, zb + dz, [2.4, 2.1, 1.5], 1.1); } };
      cable(x0, towers[0], deckY + 6, topY, 20); cable(towers[0], towers[1], topY, topY, 110); cable(towers[1], x1, topY, deckY + 6, 20);
      for (let x = x0; x < x1; x += 20) addLight(L, x, deckY + 3, zb + 13, [2.6, 1.5, 0.6], 1.0);
      makeBarge(g, 1.2, L);
      const lights = makeLights(L, { blink: 0 });
      g.add(lights);
      return {
        group: g, water, padY: 1.2,
        ground: (x, z) => (z > 235 ? 1.2 : z < -540 ? 0.5 : 0),
        update(t) { lights.material.uniforms.uTime.value = t; bMat.uniforms.uTime.value = t; },
        lightMats: [lights.material],
      };
    },
  },
  {
    id: 'lake', name: 'Mirror Lake',
    exposure: 1.1, fog: { color: '#0d1626', density: 0.00042 },
    sky: { zenith: '#030a1c', horizon: '#1a2840', glow: '#1c2a44', glowDir: [0.25, -1], glowAll: 0.2, glowSide: 0.6, stars: 1.0, milky: 0.45, milkyNormal: [0.8, 0.35, 0.5], moon: true, moonDir: [0.28, 0.3, -0.91], moonColor: '#f2f0ff', moonSize: 0.0132 },
    moonLight: { color: '#b4c4e6', intensity: 0.55 }, hemi: { sky: '#2a3a5c', ground: '#080a0c', intensity: 0.3 },
    audience: [0, 2.3, 236], look: [0, 55, 0],
    build(ctx) {
      const g = new THREE.Group(), L = lightList(), R = mulberry(23);
      const water = makeWater(ctx, { moonDir: this.sky.moonDir, moonColor: '#c8d4ff', color: '#020d18', distortion: 0.45, ripple: 3.0 });
      g.add(water);
      const H = (x, z) => {
        const r = Math.hypot(x, (z - 60) * 1.25);
        let h = smooth(520, 1500, r) * (120 + 520 * ridged(x * 0.0016 + 5, z * 0.0016 + 1)) + smooth(420, 700, r) * 30 * fbm(x * 0.01, z * 0.01, 3);
        const shore = smooth(250, 290, z) * smooth(900, 500, Math.abs(x));
        h = Math.max(h, shore * (1.2 + (z - 250) * 0.03 + 2 * fbm(x * 0.03, z * 0.03, 2)));
        return h - 2.5;
      };
      const terr = makeTerrain({ size: 4400, seg: 260, height: H, center: [0, -300], color: (x, y, z, ny, c) => {
        const rock = [0.06, 0.065, 0.07], forest = [0.02, 0.035, 0.025], snow = [0.6, 0.64, 0.7];
        const sn = smooth(300, 420, y + 60 * fbm(x * 0.01, z * 0.01, 2)) * smooth(0.55, 0.8, ny);
        const fo = smooth(260, 120, y) * smooth(0.6, 0.85, ny);
        const a = rock.map((v, i) => v * (1 - fo) + forest[i] * fo).map((v, i) => v * (1 - sn) + snow[i] * sn);
        c.setRGB(a[0], a[1], a[2]);
      } });
      g.add(terr);
      g.add(scatterPines(2600, 5, (r) => {
        const a = r() * Math.PI * 2, d = 380 + Math.pow(r(), 0.8) * 900, x = Math.cos(a) * d, z = Math.sin(a) * d * 0.8 + 60;
        const y = H(x, z); if (y < 1 || y > 260) return null; return [x, y, z];
      }, [1.2, 2.6]));
      g.add(scatterPines(260, 6, (r) => { const x = (r() - 0.5) * 1400, z = 292 + r() * 220; if (Math.abs(x) < 70 && z < 330) return null; return [x, H(x, z), z]; }, [1.0, 1.8]));
      // cabins on the far shore
      for (let i = 0; i < 14; i++) { const a = -2.6 + R() * 2.0, d = 560 + R() * 120, x = Math.cos(a) * d, z = Math.sin(a) * d * 0.8 + 60; addLight(L, x, H(x, z) + 3, z, [3, 1.6, 0.6], 2.4); }
      // a small wooden dock the audience stands on, out over the water
      const wood = new THREE.MeshStandardMaterial({ color: 0x2a2018, roughness: 0.85 });
      const dock = new THREE.Mesh(new THREE.BoxGeometry(4, 0.25, 34), wood); dock.position.set(0, 0.55, 247); g.add(dock);
      for (let k = 0; k < 6; k++) for (const dx of [-1.8, 1.8]) { const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 2.4, 6), wood); post.position.set(dx, -0.3, 232 + k * 6); g.add(post); }
      addLight(L, -1.9, 1.2, 230.5, [0.9, 0.5, 0.2], 0.12); addLight(L, 1.9, 1.2, 230.5, [0.9, 0.5, 0.2], 0.12);
      makeBarge(g, 1.2, L);
      const lights = makeLights(L);
      g.add(lights);
      return { group: g, water, padY: 1.2, ground: (x, z) => (Math.abs(x) < 2 && z > 230 && z < 264 ? 0.7 : Math.max(0, H(x, z))), update(t) { lights.material.uniforms.uTime.value = t; }, lightMats: [lights.material] };
    },
  },
  {
    id: 'desert', name: 'Desert Mesa',
    exposure: 1.25, fog: { color: '#0b0d14', density: 0.00028 },
    sky: { zenith: '#01020a', horizon: '#0f121c', glow: '#2a1d16', glowDir: [-0.8, -0.6], glowAll: 0.1, glowSide: 0.8, stars: 1.5, milky: 1.2, milkyNormal: [0.55, 0.3, 0.78], milkyCore: [-0.45, 0.32, -0.83], moon: false },
    moonLight: { color: '#8ea2cc', intensity: 0.2 }, hemi: { sky: '#1d2a48', ground: '#120c08', intensity: 0.45 },
    audience: [0, 0, 240], look: [0, 60, 0],
    build(ctx) {
      const g = new THREE.Group(), L = lightList(), R = mulberry(37);
      const H = (x, z) => {
        const r = Math.hypot(x, z);
        const dunes = 4 * Math.sin(x * 0.012 + z * 0.006 + 2 * fbm(x * 0.002, z * 0.002, 3)) + 6 * fbm(x * 0.004, z * 0.004, 4) + 2.2 * Math.sin(x * 0.045 + z * 0.02) * fbm(x * 0.01, z * 0.01, 2);
        return dunes * smooth(45, 140, r) + smooth(1400, 2600, r) * 40 * fbm(x * 0.001, z * 0.001, 3);
      };
      const terr = makeTerrain({ size: 5600, seg: 280, height: H, color: (x, y, z, ny, c) => { const k = 0.75 + 0.5 * fbm(x * 0.02, z * 0.02, 2); c.setRGB(0.22 * k, 0.15 * k, 0.1 * k); } });
      g.add(terr);
      // mesas and buttes on the horizon
      const rock = new THREE.MeshStandardMaterial({ color: 0x3a2216, roughness: 1, flatShading: true });
      for (let i = 0; i < 22; i++) {
        const a = -Math.PI / 2 + (R() - 0.5) * 3.6, d = 700 + R() * 1500, x = Math.cos(a) * d, z = Math.sin(a) * d;
        if (z > 150) continue;
        const top = 40 + R() * 90, h = 50 + R() * 160, geo = new THREE.CylinderGeometry(top, top * (1.4 + R() * 0.6), h, 10, 5);
        const p = geo.attributes.position;
        for (let k = 0; k < p.count; k++) { const yy = p.getY(k), f = yy > h / 2 - 0.1 ? 0.06 : 0.22; p.setXYZ(k, p.getX(k) * (1 + (R() - 0.5) * f), yy + (yy < h / 2 - 0.1 ? (R() - 0.5) * 6 : 0), p.getZ(k) * (1 + (R() - 0.5) * f)); }
        geo.computeVertexNormals();
        const m = new THREE.Mesh(geo, rock); m.position.set(x, H(x, z) + h / 2 - 4, z); m.rotation.y = R() * 6; g.add(m);
        const skirt = new THREE.Mesh(new THREE.ConeGeometry(top * 2.4, h * 0.45, 12), rock); skirt.position.set(x, H(x, z) + h * 0.2 - 4, z); g.add(skirt);
      }
      // a far-off highway and a ranch
      for (let k = 0; k < 120; k++) { const x = -2600 + k * 45, z = -1700 + 120 * Math.sin(k * 0.08); addLight(L, x, H(x, z) + 2, z, [1.6, 1.0, 0.5], 1.4); }
      for (let k = 0; k < 6; k++) addLight(L, 900 + k * 9, H(900, -900) + 3, -900 + R() * 10, [3, 1.7, 0.7], 2.2);
      makePad(g, 0, L);
      const lights = makeLights(L);
      g.add(lights);
      return { group: g, padY: 0.3, ground: (x, z) => H(x, z), update(t) { lights.material.uniforms.uTime.value = t; }, lightMats: [lights.material] };
    },
  },
  {
    id: 'stadium', name: 'Stadium',
    exposure: 1.0, fog: { color: '#151821', density: 0.00045 },
    sky: { zenith: '#03050c', horizon: '#1c1f2a', glow: '#3d3428', glowDir: [0, -1], glowAll: 0.9, glowSide: 0.4, stars: 0.3, milky: 0, moon: true, moonDir: [0.7, 0.4, -0.6], moonColor: '#fff2dc', moonSize: 0.0108 },
    moonLight: { color: '#b6c0da', intensity: 0.2 }, hemi: { sky: '#2a3040', ground: '#0e0d0c', intensity: 0.4 },
    audience: null, look: [0, 62, 0], minCamY: 58,
    build(ctx) {
      const g = new THREE.Group(), L = lightList(), R = mulberry(53);
      // field
      const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 640;
      const x2 = cv.getContext('2d');
      for (let i = 0; i < 14; i++) { x2.fillStyle = i % 2 ? '#2f5a26' : '#346428'; x2.fillRect(i * 1024 / 14, 0, 1024 / 14 + 1, 640); }
      x2.strokeStyle = 'rgba(240,240,230,0.85)'; x2.lineWidth = 5; x2.strokeRect(30, 30, 964, 580); x2.beginPath(); x2.moveTo(512, 30); x2.lineTo(512, 610); x2.stroke();
      x2.beginPath(); x2.arc(512, 320, 80, 0, Math.PI * 2); x2.stroke(); x2.strokeRect(30, 190, 110, 260); x2.strokeRect(884, 190, 110, 260);
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
      const field = new THREE.Mesh(new THREE.PlaneGeometry(130, 82), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.06 }));
      field.rotation.x = -Math.PI / 2; field.position.y = 0.05; g.add(field);
      const apron = new THREE.Mesh(new THREE.CircleGeometry(400, 64), new THREE.MeshStandardMaterial({ color: 0x1a1b1d, roughness: 1 }));
      apron.rotation.x = -Math.PI / 2; g.add(apron);
      // stands: a sloped elliptical bowl
      const A0 = 92, B0 = 66, A1 = 158, B1 = 132, Y0 = 3, Y1 = 40, segs = 128, rows = 24;
      const bowl = new THREE.BufferGeometry(), pos = [], idx = [], col = [];
      for (let j = 0; j <= rows; j++) for (let i = 0; i <= segs; i++) {
        const s = j / rows, a = (i / segs) * Math.PI * 2, ra = A0 + (A1 - A0) * s, rb = B0 + (B1 - B0) * s;
        const step = (j % 2) * 0.8;
        pos.push(Math.cos(a) * ra, Y0 + (Y1 - Y0) * s + step, Math.sin(a) * rb);
        const k = 0.05 + 0.03 * (j % 2) + 0.02 * ((Math.floor(i / 8) % 2)); col.push(k, k, k * 1.1);
      }
      for (let j = 0; j < rows; j++) for (let i = 0; i < segs; i++) { const a = j * (segs + 1) + i, b = a + segs + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
      bowl.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); bowl.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); bowl.setIndex(idx); bowl.computeVertexNormals();
      g.add(new THREE.Mesh(bowl, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide })));
      const wall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, Y0 + 1, 96, 1, true), new THREE.MeshStandardMaterial({ color: 0x0d1a33, roughness: 0.6, side: THREE.DoubleSide }));
      wall.scale.set(A0, 1, B0); wall.position.y = (Y0 + 1) / 2; g.add(wall);
      const outer = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, Y1 + 12, 96, 1, true), new THREE.MeshStandardMaterial({ color: 0x24262b, roughness: 0.8, side: THREE.DoubleSide }));
      outer.scale.set(A1 + 2, 1, B1 + 2); outer.position.y = (Y1 + 12) / 2; g.add(outer);
      // roof ring with dimmed floodlights under it
      const roofG = new THREE.RingGeometry(0.93, 1.02, 96, 1); roofG.rotateX(-Math.PI / 2);
      const roof = new THREE.Mesh(roofG, new THREE.MeshStandardMaterial({ color: 0x2b2d31, roughness: 0.7, metalness: 0.3, side: THREE.DoubleSide }));
      roof.scale.set(A1 + 4, 1, B1 + 4); roof.position.y = Y1 + 12; g.add(roof);
      for (let i = 0; i < 64; i++) { const a = (i / 64) * Math.PI * 2; addLight(L, Math.cos(a) * (A1 - 26), Y1 + 11, Math.sin(a) * (B1 - 26), [1.1, 1.05, 0.95], 2.2); }
      // crowd phone lights
      const P = lightList();
      for (let i = 0; i < 7000; i++) {
        const s = 0.05 + R() * 0.9, a = R() * Math.PI * 2, ra = A0 + (A1 - A0) * s, rb = B0 + (B1 - B0) * s;
        const tone = R(), c = tone < 0.7 ? [1.2, 1.25, 1.35] : tone < 0.85 ? [1.3, 1.05, 0.7] : [0.6, 0.9, 1.5];
        addLight(P, Math.cos(a) * ra, Y0 + (Y1 - Y0) * s + 1.5, Math.sin(a) * rb, c.map((v) => v * (0.5 + R())), 0.28 + R() * 0.2, R());
      }
      const phones = makeLights(P, { twinkle: 0.6 }); g.add(phones);
      // the city beyond the stadium
      for (let i = 0; i < 900; i++) { const a = R() * Math.PI * 2, d = 500 + R() * 2400; addLight(L, Math.cos(a) * d, 2 + R() * (R() < 0.1 ? 120 : 25), Math.sin(a) * d, R() < 0.6 ? [2.4, 1.4, 0.6] : [1.8, 1.9, 2.2], 2 + R() * 2); }
      // a few dimmed floodlights from the roof keep the field and stands readable
      for (let i = 0; i < 4; i++) {
        const a = Math.PI / 4 + (i * Math.PI) / 2, sp = new THREE.SpotLight(0xdfe6ff, 5200, 0, 0.62, 0.7, 2);
        sp.position.set(Math.cos(a) * (A1 - 20), Y1 + 11, Math.sin(a) * (B1 - 20)); sp.target.position.set(0, 0, 0);
        g.add(sp, sp.target);
      }
      makePad(g, 0, L);
      const lights = makeLights(L); g.add(lights);
      // seat in the south stands
      const s = 0.86, aud = [0, Y0 + (Y1 - Y0) * s + 1.3, B0 + (B1 - B0) * s];
      return {
        group: g, padY: 0.3, audience: aud,
        ground: (x, z) => { const e = (x * x) / (A0 * A0) + (z * z) / (B0 * B0); if (e <= 1) return 0; const s2 = Math.min(1, (Math.sqrt(e) - 1) / ((A1 / A0) - 1)); return Y0 + (Y1 - Y0) * s2; },
        update(t) { lights.material.uniforms.uTime.value = t; phones.material.uniforms.uTime.value = t; },
        lightMats: [lights.material, phones.material],
      };
    },
  },
  {
    id: 'alpine', name: 'Alpine Valley',
    exposure: 0.95, fog: { color: '#101a2c', density: 0.00034 },
    sky: { zenith: '#020717', horizon: '#14223a', glow: '#0c2a24', glowDir: [0, -1], glowAll: 0.1, glowSide: 1.2, stars: 1.1, milky: 0.5, milkyNormal: [0.3, 0.5, 0.81], moon: true, moonDir: [0.85, 0.32, 0.4], moonColor: '#eef0ff', moonSize: 0.0108 },
    moonLight: { color: '#b8c8ee', intensity: 0.42 }, hemi: { sky: '#2c3e64', ground: '#151a22', intensity: 0.35 },
    audience: [0, 0, 245], look: [0, 60, 0], aurora: true,
    build(ctx) {
      const g = new THREE.Group(), L = lightList(), R = mulberry(71);
      const H = (x, z) => {
        const ax = Math.abs(x);
        const walls = smooth(220, 1100, ax) * (160 + 700 * ridged(x * 0.0013 + 3, z * 0.0013 + 7));
        const back = smooth(-700, -1800, z) * (300 + 700 * ridged(x * 0.0011 + 11, z * 0.0011));
        const floor = 3 * fbm(x * 0.006, z * 0.006, 3) * smooth(60, 180, Math.hypot(x, z));
        return Math.max(walls, back) + floor;
      };
      const terr = makeTerrain({ size: 6000, seg: 300, height: H, center: [0, -600], roughness: 0.85, color: (x, y, z, ny, c) => {
        const snowy = smooth(0.42, 0.72, ny), k = 0.85 + 0.15 * fbm(x * 0.01, z * 0.01, 2);
        c.setRGB((0.1 + 0.62 * snowy) * k, (0.105 + 0.64 * snowy) * k, (0.12 + 0.7 * snowy) * k);
      } });
      g.add(terr);
      g.add(scatterPines(3600, 9, (r) => { const x = (r() - 0.5) * 2400, z = 400 - r() * 1700, y = H(x, z); if (y < 6 || y > 520 || Math.hypot(x, z) < 160) return null; return [x, y, z]; }, [1.2, 2.4], 0.7));
      g.add(scatterPines(220, 10, (r) => { const x = (r() - 0.5) * 900, z = 270 + r() * 260; if (Math.abs(x) < 60) return null; return [x, H(x, z), z]; }, [0.9, 1.7], 0.7));
      // cabins with warm windows
      const wood = new THREE.MeshStandardMaterial({ color: 0x3a2618, roughness: 0.9 }), roofM = new THREE.MeshStandardMaterial({ color: 0xc8d0dc, roughness: 0.7 });
      const winM = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.6, 0.55) });
      for (let i = 0; i < 16; i++) {
        const side = R() < 0.5 ? -1 : 1, x = side * (150 + R() * 450), z = 320 - R() * 900, y = H(x, z);
        if (y > 260) continue;
        const c = new THREE.Group(), w = 8 + R() * 4, d = 7 + R() * 3, h = 4.5;
        const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wood); body.position.y = h / 2; c.add(body);
        const rg = new THREE.CylinderGeometry(0.01, d * 0.72, 3.2, 4, 1); rg.rotateY(Math.PI / 4); rg.scale(w / d * 0.98, 1, 1);
        const rf = new THREE.Mesh(rg, roofM); rf.position.y = h + 1.6; c.add(rf);
        for (const wx of [-w / 4, w / 4]) { const win = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.2), winM); win.position.set(wx, h * 0.55, d / 2 + 0.02); c.add(win); }
        c.position.set(x, y - 0.5, z); c.lookAt(0, y, 0); c.rotation.x = 0; c.rotation.z = 0;
        g.add(c);
        addLight(L, x, y + 2.5, z, [2.2, 1.1, 0.4], 3.2);
      }
      makePad(g, 0, L);
      const aurora = makeAurora(); g.add(aurora);
      const lights = makeLights(L); g.add(lights);
      return { group: g, padY: 0.3, aurora, ground: (x, z) => H(x, z), update(t, cam) { lights.material.uniforms.uTime.value = t; aurora.material.uniforms.uTime.value = t; aurora.position.set(cam.position.x, 0, cam.position.z); }, lightMats: [lights.material] };
    },
  },
];

// Builds one place into the scene. Returns what the app needs to drive it and a dispose() to tear it down.
export function buildEnvironment(env, ctx) {
  const { renderer, scene, pmrem } = ctx;
  const skyRT = bakeSky(renderer, env.sky, ctx.quality.sky);
  const envRT = pmrem.fromCubemap(skyRT.texture);
  scene.background = skyRT.texture;
  scene.environment = envRT.texture;
  scene.fog = new THREE.FogExp2(lin(env.fog.color), env.fog.density);
  const root = new THREE.Group();
  const moon = new THREE.DirectionalLight(lin(env.moonLight.color), env.moonLight.intensity);
  const md = new THREE.Vector3(...(env.sky.moonDir || [0.3, 0.6, -0.5])).normalize();
  moon.position.copy(md).multiplyScalar(1000);
  root.add(moon, moon.target);
  root.add(new THREE.HemisphereLight(lin(env.hemi.sky), lin(env.hemi.ground), env.hemi.intensity));
  const stars = makeStars(env.sky.stars > 0.8 ? 1400 : 600, 99, env.sky.stars);
  root.add(stars);
  const built = env.build(ctx);
  root.add(built.group);
  scene.add(root);
  const audience = built.audience || env.audience;
  const groundAt = (x, z) => built.ground(x, z);
  const aud = audience.slice();
  if (!built.audience) aud[1] = Math.max(aud[1], groundAt(aud[0], aud[2]) + 1.7);
  return {
    env, root, water: built.water, padY: built.padY ?? 0, audience: aud, look: env.look, ground: groundAt,
    setPixelRatio(pr) { stars.material.uniforms.uPR.value = pr; (built.lightMats || []).forEach((m) => { m.uniforms.uPR.value = pr; }); },
    update(t, dt, cam) {
      stars.position.copy(cam.position);
      stars.material.uniforms.uTime.value = t;
      if (built.water) built.water.material.uniforms.time.value += dt * 0.55;
      built.update && built.update(t, cam);
    },
    dispose() {
      scene.remove(root);
      root.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); });
      });
      if (built.water && built.water.renderTarget) built.water.renderTarget.dispose();
      skyRT.dispose(); envRT.dispose();
    },
  };
}
