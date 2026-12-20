// One fighter on screen: the rigged body, their look (skin, hair, gloves, gear colours) and the
// animation driver that turns simulation state into poses. Strikes are timed so the fist or foot
// arrives on exactly the frame the simulation says the hit lands.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MOVES } from './sim.js';
import { decodeClips } from './clips.js';

const loader = new GLTFLoader();
const bodyCache = {};
export function loadBody(kind) {
  return bodyCache[kind] || (bodyCache[kind] = loader.loadAsync(`assets/${kind}.glb`));
}
const clipCache = {};
export function loadClipSet(file) {
  return clipCache[file] || (clipCache[file] = fetch(`assets/${file}.json`).then((r) => { if (!r.ok) throw new Error(file); return r.json(); }).then((j) => ({ clips: decodeClips(j), stance: j.stance || 'orthodox' })));
}

export const SKIN_TONES = ['#f6d3bd', '#eebb99', '#d9a07a', '#b97a55', '#8d5a3b', '#5e3a26'];
export const HAIR_COLORS = ['#f1d98a', '#d9b25e', '#a46a37', '#6b4226', '#2f1f17', '#121010', '#b8432c', '#e8e4dc', '#ff6fb1', '#4d7cff'];
export const GEAR_COLORS = ['#e8173c', '#1f6dff', '#111318', '#f4f4f4', '#ffb000', '#18b866', '#8b3dff', '#ff5aa5'];
export const HAIR_STYLES = { bald: 'Bald', buzz: 'Buzz cut', short: 'Short', swept: 'Swept', curly: 'Curly', bun: 'Bun', ponytail: 'Ponytail', long: 'Long' };

const shared = { skinRef: new THREE.Color('#b77a56').convertSRGBToLinear() };

// ---------------------------------------------------------------- materials
// Bind-pose landmarks of each body (metres, mesh space: +Y up, +Z forward, arms straight out along X)
const FIT = {
  male: { shorts: [0.56, 1.03], top: [9, 9], hem: 0.975, waist: 1.005, neck: 1.475, armY: 1.455, shoulder: 0.17, tee: 0.35, long: 0.69, ankle: 0.1 },
  female: { shorts: [0.6, 1.0], top: [1.11, 1.37], hem: 1.06, waist: 1.075, neck: 1.43, armY: 1.418, shoulder: 0.14, tee: 0.29, long: 0.615, ankle: 0.09 },
};
// Outfits: 'fight' = MMA shorts (+ sports top on the female body) in the gear colour; 'tee' and
// 'longsleeve' = street clothes (a top, long trousers, trainers), for fighters who should wear what
// they recorded in.
export const OUTFITS = { fight: 'Fight gear', tee: 'T-shirt + trousers', longsleeve: 'Long sleeves + trousers' };
function bodyMaterial(src, look) {
  const m = src.clone();
  m.metalness = 0; m.metalnessMap = null; m.roughness = 1;
  m.userData.look = { skin: new THREE.Color(look.skin).convertSRGBToLinear(), gear: new THREE.Color(look.gear).convertSRGBToLinear() };
  const F = FIT[look.body] || FIT.male, mode = look.outfit === 'tee' ? 1 : look.outfit === 'longsleeve' ? 2 : 0;
  const lin = (c, d) => new THREE.Color(c || d).convertSRGBToLinear();
  const u = { uSkin: { value: new THREE.Vector3() }, uGear: { value: new THREE.Color() },
    uShorts: { value: new THREE.Vector2(...F.shorts) }, uTop: { value: mode ? new THREE.Vector2(9, 9) : new THREE.Vector2(...F.top) },
    uMode: { value: mode }, uTopC: { value: lin(look.top, '#8e9196') }, uPantsC: { value: lin(look.pants, '#ebe5d6') }, uShoeC: { value: lin(look.shoes, '#f3f3f1') },
    // hem, waist, neck, arm height
    uFit: { value: new THREE.Vector4(F.hem, F.waist, F.neck, F.armY) },
    // shoulder, sleeve end, ankle, female (v-neck)
    uFit2: { value: new THREE.Vector4(F.shoulder, mode === 2 ? F.long : F.tee, F.ankle, look.body === 'female' ? 1 : 0) },
    // how loose: trouser flare at the ankle, top off the chest (metres)
    uLoose: { value: new THREE.Vector2(look.body === 'female' ? 0.055 : 0.032, 0.012) } };
  const sk = m.userData.look.skin; u.uSkin.value.set(sk.r, sk.g, sk.b);
  u.uGear.value.copy(m.userData.look.gear);
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest; uniform float uMode; uniform vec4 uFit; uniform vec4 uFit2; uniform vec2 uLoose;')
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        if (uMode > 0.5) {
          // trousers drape over the seat instead of following every curve: smooth the lighting there too
          float sy = position.y;
          float seatN = smoothstep(uFit.x - 0.32, uFit.x - 0.2, sy) * (1.0 - smoothstep(uFit.y - 0.02, uFit.y + 0.04, sy)) * smoothstep(-0.05, -0.09, position.z) * (1.0 - smoothstep(0.14, 0.2, abs(position.x)));
          objectNormal = normalize(mix(objectNormal, normalize(vec3(objectNormal.x * 0.3, objectNormal.y * 0.4, -1.0)), seatN * 0.85));
        }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRest = position;
        if (uFit2.w > 0.5) {
          // the female base mesh is a stylised hourglass (hips 1.8x the waist, glutes 9 cm behind it): bring it to a realistic build
          float ax0 = abs(transformed.x), y0 = transformed.y;
          float hip = smoothstep(0.62, 0.8, y0) * (1.0 - smoothstep(0.92, 1.1, y0));
          if (ax0 > 0.11) transformed.x = sign(transformed.x) * (0.11 + (ax0 - 0.11) * mix(1.0, 0.8, hip));
          float waist = smoothstep(1.0, 1.12, y0) * (1.0 - smoothstep(1.16, 1.28, y0));
          transformed.xz *= vec2(mix(1.0, 1.12, waist), mix(1.0, 1.08, waist));
          float glute = smoothstep(0.76, 0.88, y0) * (1.0 - smoothstep(0.98, 1.1, y0));
          if (transformed.z < -0.095) transformed.z = -0.095 + (transformed.z + 0.095) * mix(1.0, 0.45, glute);
          float bust = smoothstep(1.18, 1.24, y0) * (1.0 - smoothstep(1.34, 1.38, y0)) * (1.0 - smoothstep(0.17, 0.2, ax0));
          if (transformed.z > 0.095) transformed.z = 0.095 + (transformed.z - 0.095) * mix(1.0, 0.55, bust);
        }
        if (uMode > 0.5) {
          // street clothes hang off the body: trousers widen toward the ankle, the top stands off the chest
          float ax = abs(position.x), y = position.y;
          float legs = smoothstep(uFit2.z, uFit2.z + 0.05, y) * (1.0 - smoothstep(uFit.y - 0.02, uFit.y + 0.02, y)) * (1.0 - smoothstep(0.28, 0.31, ax));
          float flare = 1.0 - smoothstep(uFit2.z + 0.05, uFit.y - 0.25, y);
          float top = smoothstep(uFit.x - 0.03, uFit.x, y) * (1.0 - smoothstep(uFit.z - 0.09, uFit.z - 0.04, y)) * (1.0 - smoothstep(uFit2.x + 0.02, uFit2.x + 0.06, ax));
          transformed += objectNormal * (legs * mix(0.016, uLoose.x, flare) + top * uLoose.y);
          // fabric doesn't follow every curve: soften the seat of the trousers
          float seat = smoothstep(uFit.x - 0.3, uFit.x - 0.18, y) * (1.0 - smoothstep(uFit.y - 0.02, uFit.y + 0.04, y)) * step(position.z, -0.075);
          transformed.z = mix(transformed.z, max(transformed.z, -0.075 + (transformed.z + 0.075) * 0.35), seat);
        }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uSkin; uniform vec3 uGear; uniform vec2 uShorts; uniform vec2 uTop; uniform float uMode; uniform vec3 uTopC; uniform vec3 uPantsC; uniform vec3 uShoeC; uniform vec4 uFit; uniform vec4 uFit2; varying vec3 vRest; float clothAmt = 0.0;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        { float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          float cloth = 1.0 - smoothstep(0.085, 0.115, lum);
          // keep the texture's shading detail (muscle tone, lips) but take the colour from the chosen skin tone
          vec3 skin = uSkin * clamp(lum / 0.215, 0.4, 1.4);
          vec3 col = skin;
          float ax = abs(vRest.x), y = vRest.y;
          float body = 1.0 - smoothstep(0.3, 0.33, ax);
          // soft fabric light: the body's big shapes show through, the fine muscle detail doesn't
          float fl = 0.6 + 0.5 * clamp(lum / 0.3, 0.0, 1.0);
          if (uMode < 0.5) {
            vec3 gear = uGear * clamp(lum / 0.035, 0.5, 1.5);
            float shorts = smoothstep(uShorts.x - 0.006, uShorts.x + 0.006, y) * (1.0 - smoothstep(uShorts.y - 0.006, uShorts.y + 0.006, y)) * body;
            float top = smoothstep(uTop.x - 0.005, uTop.x + 0.005, y) * (1.0 - smoothstep(uTop.y - 0.005, uTop.y + 0.005, y)) * (1.0 - smoothstep(0.17, 0.19, ax));
            // racerback straps up to the shoulders
            top = max(top, step(uTop.y - 0.01, y) * step(y, uTop.y + 0.09) * smoothstep(0.045, 0.055, ax) * (1.0 - smoothstep(0.085, 0.095, ax)));
            float gearMask = max(cloth, max(shorts, top));
            vec3 paint = mix(gear, uGear * fl, max(shorts, top) * (1.0 - cloth));
            float band = shorts * (step(uShorts.y - 0.035, y) + step(vRest.y, uShorts.x + 0.018));
            paint = mix(paint, mix(paint, vec3(0.92), 0.65), clamp(band, 0.0, 1.0));
            col = mix(skin, paint, gearMask);
          } else {
            // trousers: ankle to waist
            float legs = smoothstep(uFit2.z - 0.008, uFit2.z + 0.004, y) * (1.0 - smoothstep(uFit.y - 0.006, uFit.y + 0.006, y)) * body;
            // top: torso from the hem to the neck, plus sleeves along the arms
            float torso = smoothstep(uFit.x - 0.006, uFit.x + 0.006, y) * (1.0 - smoothstep(uFit.z - 0.008, uFit.z + 0.004, y)) * (1.0 - smoothstep(uFit2.x + 0.04, uFit2.x + 0.06, ax));
            float arm = (1.0 - smoothstep(0.085, 0.1, abs(y - uFit.w))) * step(uFit2.x - 0.02, ax) * (1.0 - smoothstep(uFit2.y - 0.006, uFit2.y + 0.006, ax));
            float shirt = max(torso, arm);
            // crew neck: a little lower at the front than the back
            shirt *= 1.0 - step(0.0, vRest.z) * smoothstep(uFit.z - 0.035 + ax * 0.5 - 0.004, uFit.z - 0.035 + ax * 0.5 + 0.004, y) * (1.0 - smoothstep(0.08, 0.1, ax));
            float shoe = 1.0 - smoothstep(uFit2.z - 0.008, uFit2.z + 0.004, y);
            // cuffs and the hem get a slightly darker seam
            float seam = shirt * (1.0 - smoothstep(0.0, 0.012, abs(y - uFit.x))) + arm * (1.0 - smoothstep(0.0, 0.012, abs(ax - uFit2.y)));
            // a loose top: flat, soft light with gentle folds instead of the body's muscle detail
            float folds = 0.94 + 0.06 * sin(vRest.y * 70.0 + sin(vRest.x * 23.0) * 2.0);
            vec3 top = uTopC * 0.95 * folds * (1.0 - 0.2 * clamp(seam, 0.0, 1.0));
            // jeans: heavy cotton hides the body's fine shading; soft knee creases, a waistband and a faint twill
            float crease = 0.95 + 0.05 * sin(vRest.y * 48.0 + sin(vRest.x * 31.0) * 1.6);
            float twill = 0.985 + 0.015 * sin((vRest.y + vRest.x * 0.6 + vRest.z * 0.6) * 900.0);
            float wband = 1.0 - smoothstep(0.03, 0.036, uFit.y - y);
            vec3 pants = uPantsC * 0.95 * crease * twill * (1.0 - 0.12 * wband);
            vec3 shoes = uShoeC * (0.75 + 0.3 * clamp(lum / 0.3, 0.0, 1.0));
            shoes = mix(shoes, vec3(0.32, 0.33, 0.35), 1.0 - smoothstep(0.018, 0.026, y)); // rubber sole
            col = mix(skin, pants, max(legs, cloth * (1.0 - shirt)));
            col = mix(col, top, shirt);
            col = mix(col, shoes, shoe);
            clothAmt = max(max(shirt, legs), shoe);
          }
          diffuseColor.rgb = col; }`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, clothAmt * 0.85));');
  };
  m.customProgramCacheKey = () => 'td-body5';
  m.userData.uniforms = u;
  return m;
}

// ---------------------------------------------------------------- hair (built from simple shapes, coloured per player)
// skull of each body, measured from the meshes (relative to the head bone, model axes: +Y up, +Z forward)
const SKULL = { male: { c: [0, 0.103, 0.006], r: [0.097, 0.113, 0.118] }, female: { c: [0, 0.106, 0.0], r: [0.094, 0.113, 0.118] } };
function hairGeometry(style, body = 'male') {
  if (style === 'bald') return null;
  const S = SKULL[body] || SKULL.male, [rx, ry, rz] = S.r, [cx, cy, cz] = S.c;
  const parts = [];
  // a shell over the scalp: hairline high at the forehead, low at the nape
  const cap = (k, thetaLen, tilt = 0.45) => {
    const g = new THREE.SphereGeometry(1, 32, 20, 0, Math.PI * 2, 0, thetaLen);
    g.rotateX(-tilt); g.scale(rx * k, ry * k, rz * k); g.translate(cx, cy, cz); return g;
  };
  const blob = (r, sx, sy, sz, x, y, z, rot = 0) => { const g = new THREE.SphereGeometry(r, 16, 12); g.scale(sx, sy, sz); if (rot) g.rotateX(rot); g.translate(cx + x, cy + y, cz + z); return g; };
  if (style === 'buzz') parts.push(cap(1.025, 1.62, 0.5));
  if (style === 'short') parts.push(cap(1.07, 1.62, 0.48), blob(0.07, 1.25, 0.45, 1.0, 0, 0.1, 0.02));
  if (style === 'swept') parts.push(cap(1.07, 1.6, 0.5), blob(0.075, 1.25, 0.5, 0.95, 0, 0.098, 0.035, -0.35), blob(0.05, 1.3, 0.55, 0.9, 0.02, 0.075, 0.085, -0.6));
  if (style === 'curly') { parts.push(cap(1.08, 1.68, 0.45)); for (let i = 0; i < 34; i++) { const a = i * 2.39996, t = Math.acos(1 - (i + 0.5) / 34 * 1.1); const x = Math.sin(t) * Math.cos(a), y = Math.cos(t), z = Math.sin(t) * Math.sin(a); if (z > 0.55 && y < 0.6) continue; parts.push(blob(0.032, 1, 1, 1, x * rx * 1.1, y * ry * 1.08, z * rz * 1.05 - 0.01)); } }
  if (style === 'bun' || style === 'ponytail' || style === 'long') parts.push(cap(1.06, 1.68, 0.42));
  if (style === 'bun') parts.push(blob(0.048, 1, 0.95, 1, 0, 0.1, -0.1));
  if (style === 'ponytail') {
    parts.push(blob(0.03, 1, 1, 1, 0, 0.045, -0.118));
    const t = new THREE.CapsuleGeometry(0.03, 0.2, 6, 12); t.scale(1, 1, 0.8); t.rotateX(0.32); t.translate(cx, cy - 0.08, cz - 0.16); parts.push(t);
  }
  if (style === 'long') {
    // one smooth sheet of hair from the crown down past the shoulders: it flares a little toward the ends,
    // has faint vertical strands in its surface and an uneven hem, the way straight long hair hangs
    const len = 0.3, g = new THREE.CylinderGeometry(rx * 1.06, rx * 1.18, len, 48, 10, true, Math.PI * 0.52, Math.PI * 0.96);
    const P = g.attributes.position, v = new THREE.Vector3();
    for (let k = 0; k < P.count; k++) {
      v.fromBufferAttribute(P, k);
      const t = (len / 2 - v.y) / len, th = Math.atan2(v.x, v.z);
      const hem = t > 0.99 ? 0.014 * Math.sin(th * 23.0) + 0.008 * Math.sin(th * 41.0 + 1.3) + 0.03 * Math.abs(Math.cos(th)) : 0;
      const r = Math.hypot(v.x, v.z) * (1 + 0.16 * t * t) + 0.0035 * Math.sin(th * 64.0) * t;
      P.setXYZ(k, Math.sin(th) * r, v.y - hem * t, Math.cos(th) * r);
    }
    g.computeVertexNormals(); g.translate(cx, cy - 0.1, cz - 0.012); parts.push(g);
  }
  return mergeGeoms(parts);
}
function mergeGeoms(list) {
  // tiny merge: positions + normals only
  let n = 0; const ok = list.map((g) => (g.index ? g.toNonIndexed() : g)); ok.forEach((g) => { n += g.attributes.position.count; });
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3); let o = 0;
  for (const g of ok) { if (!g.attributes.normal) g.computeVertexNormals(); pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}

// ---------------------------------------------------------------- fighter
const WORLD_UP = new THREE.Vector3(0, 1, 0), _v = new THREE.Vector3();
export class FighterView {
  constructor(scene, i) { this.scene = scene; this.i = i; this.root = new THREE.Group(); scene.add(this.root); this.ready = false; }

  async build(look, clipFile) {
    this.look = look;
    // every fighter shares the two-body ground clips (submissions, back control): tools/author-grapple.mjs
    const [gltf, own, grapple] = await Promise.all([loadBody(look.body), loadClipSet(clipFile), loadClipSet('clips-grapple')]);
    const set = { stance: own.stance, clips: { ...own.clips, ...grapple.clips } };
    if (this.model) { this.root.remove(this.model); this.dispose(); }
    const model = SkeletonUtils.clone(gltf.scene);
    this.model = model; this.root.add(model);
    this.clips = set.clips; this.stance = set.stance;
    this.bones = {}; model.traverse((o) => { if (o.isBone) this.bones[o.name] = o; });
    this.mats = [];
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false;
      const nm = o.material.name || '';
      if (/Hair/i.test(nm)) { o.material = o.material.clone(); o.material.color = new THREE.Color(look.hair).multiplyScalar(0.9); }
      else if (/Eye/i.test(nm)) { /* keep */ }
      else { o.material = bodyMaterial(o.material, look); }
      this.mats.push(o.material);
    });
    model.updateMatrixWorld(true);
    this.addHair(look); this.addGloves(look); this.curlFingers();
    // animation
    this.mixer = new THREE.AnimationMixer(model);
    this.actions = {};
    for (const [name, clip] of Object.entries(this.clips)) {
      const a = this.mixer.clipAction(clip); a.enabled = true; a.setEffectiveWeight(0); a.play();
      if (!clip.userData.meta.loop) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      this.actions[name] = a;
    }
    this.cur = null; this.curKey = ''; this.fade = []; this.ready = true;
    this.setAction('idle', 0);
    return this;
  }

  // attach an object to a bone so that, in the bind pose, its axes line up with the world's
  attach(boneName, obj, worldOffset = new THREE.Vector3()) {
    const b = this.bones[boneName]; if (!b) return;
    const g = new THREE.Group();
    // bone orientation relative to the model (the model may already be turned to face someone)
    const mq = this.model.getWorldQuaternion(new THREE.Quaternion());
    const bq = mq.invert().multiply(b.getWorldQuaternion(new THREE.Quaternion()));
    g.quaternion.copy(bq.invert());
    g.position.copy(worldOffset.clone().applyQuaternion(g.quaternion));
    g.add(obj); b.add(g); return g;
  }
  addHair(look) {
    const geo = hairGeometry(look.hairStyle, look.body);
    if (!geo) return;
    const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(look.hair), roughness: 0.5, metalness: 0.0, side: THREE.DoubleSide });
    const m = new THREE.Mesh(geo, mat); m.castShadow = true;
    this.attach('Head', m); this.mats.push(mat); this.hairMesh = m;
  }
  addGloves(look) {
    const gc = new THREE.Color(look.gloves);
    const mat = new THREE.MeshStandardMaterial({ color: gc, roughness: 0.38, metalness: 0.05 });
    const pad = new THREE.MeshStandardMaterial({ color: new THREE.Color('#1b1b1f'), roughness: 0.6 });
    this.mats.push(mat, pad);
    this.gloves = {};
    for (const s of ['l', 'r']) {
      const hand = this.bones['hand_' + s], knuck = this.bones['middle_01_' + s];
      if (!hand || !knuck) continue;
      const hp = this.model.worldToLocal(hand.getWorldPosition(new THREE.Vector3())), kp = this.model.worldToLocal(knuck.getWorldPosition(new THREE.Vector3()));
      const along = kp.clone().sub(hp); const len = along.length(); along.normalize();
      const sign = s === 'l' ? 1 : -1;
      const g = new THREE.Group();
      // small MMA gloves: a padded knuckle part, an open palm and a wrist strap
      const fist = new THREE.Mesh(new RoundedBoxGeometry(0.112, 0.064, 0.09, 3, 0.024), mat);
      fist.position.set(sign * (len * 0.55 + 0.03), -0.004, 0.003);
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.038, 0.062, 14), mat);
      cuff.rotation.z = Math.PI / 2; cuff.position.set(sign * -0.01, 0, 0);
      const strap = new THREE.Mesh(new THREE.CylinderGeometry(0.0385, 0.0395, 0.022, 14), pad);
      strap.rotation.z = Math.PI / 2; strap.position.set(sign * -0.012, 0, 0);
      fist.castShadow = cuff.castShadow = true;
      g.add(fist, cuff, strap);
      this.attach('hand_' + s, g);
      this.gloves[s] = fist;
    }
  }
  curlFingers() {
    // fists inside the gloves: shrink the fingers so they don't poke through
    for (const [n, b] of Object.entries(this.bones)) if (/^(index|middle|ring|pinky|thumb)_0[123]_[lr]$/.test(n)) b.scale.setScalar(0.55);
  }

  setLook(look) {
    for (const m of this.mats) {
      if (m.userData.uniforms) {
        const sk = new THREE.Color(look.skin).convertSRGBToLinear();
        m.userData.uniforms.uSkin.value.set(sk.r, sk.g, sk.b);
        m.userData.uniforms.uGear.value.set(look.gear).convertSRGBToLinear();
        if (look.top) m.userData.uniforms.uTopC.value.set(look.top).convertSRGBToLinear();
        if (look.pants) m.userData.uniforms.uPantsC.value.set(look.pants).convertSRGBToLinear();
      }
    }
  }

  setAction(name, fade = 0.12) {
    if (!this.actions[name]) name = { groundGuard: 'groundBottom', groundHalf: 'groundBottom', groundFlat: 'groundBottom', groundSide: 'groundTop', groundMount: 'groundTop', gPass: 'groundTop', gSub: 'groundTop', gEscape: 'groundBottom', gSweep: 'groundBottom', gArmbar: 'groundBottom' }[name] || 'idle';
    if (!this.actions[name]) name = 'idle';
    const a = this.actions[name];
    if (this.cur === a) return a;
    const prev = this.cur;
    a.reset(); a.paused = false; a.setEffectiveTimeScale(1); a.setEffectiveWeight(1);
    if (prev && fade > 0) { a.crossFadeFrom(prev, fade, false); }
    else if (prev) prev.setEffectiveWeight(0);
    this.cur = a; this.curName = name;
    return a;
  }

  // drive the pose from the simulation state
  update(f, dt, fightPhase, g = null) {
    if (!this.ready) return;
    // on top, kneel a hand's width further back so the bottom fighter's raised knee doesn't pass through the hips (view only)
    // and slide up the body as the position improves: guard (between the legs), half guard, side control, mount (astride the chest)
    const GO = [-0.15, -0.06, 0.12, 0.36, 0.04];
    const GP = g ? g.pos : (f.gpos | 0); // the position right now (the fighter's copy lags a tick behind a reversal)
    let gWant = f.st === 'top' && f.sf >= 27 ? GO[GP] : 0, gY = 0;
    // a ground move on its way shows in the bodies (view only): a pass slides the top fighter toward the
    // next position, an escape is a hip-scoot away, a sweep rocks them both
    const A = g && g.act, mine = A && A.who === f.i;
    let p = A ? Math.min(1, A.t / A.len) : 0;
    const wob = Math.sin(performance.now() / 70) * 0.012 * p;
    // a submission: both bodies play its two-body clip (set up -> locked in -> squeeze -> tap), by progress
    const onMat = (f.st === 'top' || f.st === 'bottom') && f.sf >= 27;
    let subClip = null, subU = 0;
    if (A && A.kind === 'sub' && onMat) {
      const pair = `${A.sub}_${A.who === g.top ? 't' : 'b'}${g.pos}`, nm = `S_${pair}_${mine ? 'a' : 'd'}`;
      if (this.actions[nm]) {
        subClip = nm;
        const now = performance.now() / 1000;
        subU = A.phase === 'tap' ? 0.9 + 0.1 * ((now * 2.6) % 1)
          : A.phase === 'lock' ? 0.75 + 0.15 * Math.min(1, (A.danger || 0) / 100) + 0.012 * Math.sin(now * 9)
          : 0.75 * p;
        const meta = this.clips[nm].userData.meta, k = Math.min(1, subU / 0.75);
        if (f.st === 'top') gWant = 0.4 - (meta.d0 + (meta.d1 - meta.d0) * k);
      }
    }
    // two-body transitions (back take, turning in from the back, sweeps): both bodies play their half by
    // progress, the roots follow the clip's own spacing (meta dk / off) and the one underneath turns round
    // (meta turn) only while sitting up tucked, so nobody's legs sweep through the other fighter
    let tClip = null;
    if (A && onMat && !subClip) {
      const pos = g.pos, top = f.st === 'top';
      const nm = A.kind === 'back' ? (top ? 'gBackT' : 'gBackB')
        : A.kind === 'escape' && A.to === 'turn' ? (top ? 'gTurnT' : 'gTurnB')
        : A.kind === 'sweep' ? (mine ? 'gSweepA' : 'gSweepD') + pos : null;
      if (nm && this.actions[nm]) tClip = nm;
    }
    // a transition that was stopped part-way (DEFEND in the green) plays back to where it started,
    // instead of blending a half-risen body straight into the lying pose
    if (tClip) this.rw = { name: tClip, u: p, st: f.st, pos: g.pos };
    else if (this.rw) {
      const R = this.rw;
      if (!onMat || f.st !== R.st || !g || g.pos !== R.pos || A) this.rw = null;
      else if ((R.u -= dt * 1.7) <= 0) this.rw = null;
      else { tClip = R.name; p = R.u; }
    }
    const ss = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a || 1))); return u * u * (3 - 2 * u); };
    let tMeta = null;
    if (tClip) {
      tMeta = this.clips[tClip].userData.meta;
      if (tMeta.dk) { const K = tMeta.dk; let i = 0; while (i < K.length - 2 && K[i + 1][0] <= p) i++; gWant = 0.4 - (K[i][1] + (K[i + 1][1] - K[i][1]) * ss(K[i][0], K[i + 1][0], p)); }
      else if (tMeta.off) { const o = tMeta.off; gWant = o[2] + (o[3] - o[2]) * ss(o[0], o[1], p); }
    } else if (A && onMat && !subClip) {
      if (A.kind === 'pass' && mine) gWant = GO[GP] + (GO[Math.min(3, GP + 1)] - GO[GP]) * p + wob;
      else if (A.kind === 'escape' && mine) gWant = -0.16 * p + wob;
      else if (A.kind === 'escape') gWant += -0.06 * p;
      else if (A.kind === 'sweep') gWant += (mine ? 0.05 : -0.05) * p + wob * 2;
    }
    if (tMeta && tMeta.turn) { const t = tMeta.turn; this.flipT = t[2] + (t[3] - t[2]) * ss(t[0], t[1], p); }
    else this.flipT = (this.flipT || 0) + (((f.st === 'bottom' && f.sf >= 27 && GP === 4) ? 1 : 0) - (this.flipT || 0)) * Math.min(1, dt * 8);
    this.gOff = this.gOff || 0; this.gY = this.gY || 0;
    // during a two-body transition the spacing is exact (it starts where the position left it)
    if (tMeta && (tMeta.dk || tMeta.off)) this.gOff += (gWant - this.gOff) * Math.min(1, dt * 30); else this.gOff += (gWant - this.gOff) * Math.min(1, dt * 6);
    this.gY += (gY - this.gY) * Math.min(1, dt * 6);
    // circling off the ropes: an arc out toward the camera and back (the sim only moves along x)
    const cz = f.st === 'circle' ? Math.sin(Math.min(1, f.sf / 24) * Math.PI) * 0.6 : 0;
    this.cz = (this.cz || 0) + (cz - (this.cz || 0)) * Math.min(1, dt * 18);
    // side control: the one on top kneels beside the chest and lies across (clips are keyed that way, see
    // SIDE_AT in tools/author-grapple.mjs); getting there and leaving swings them round over a moment
    const across = f.st === 'top' && onMat && GP === 2 ? 1 : 0;
    this.sideT = (this.sideT || 0) + (across - (this.sideT || 0)) * Math.min(1, dt * 5);
    const sT = this.sideT, sK = sT * sT * (3 - 2 * sT);
    this.root.position.set(f.x + f.face * (this.gOff * (1 - sK) + 0.7 * sK), this.gY, this.cz - 0.46 * sK);
    // always on the far side, facing the camera, so the fighter underneath stays in view: when the pair
    // faces the other way both bodies are mirrored left-to-right for as long as side control lasts
    // (the one on top stays mirrored until they have swung back off the side)
    if (g && GP === 2 && onMat) this.mir = f.st === 'top' ? f.face < 0 : f.face > 0;
    else if (!(f.st !== 'bottom' && sK > 0.03)) this.mir = false;
    this.root.scale.x = this.mir ? -1 : 1;
    // turn to face the opponent (+X world when face = 1); models face +Z
    // in back control the fighter underneath sits facing away from the one behind them
    const want = (f.face > 0 ? Math.PI / 2 : -Math.PI / 2) + Math.PI * this.flipT - f.face * Math.PI / 2 * sK;
    let d = want - this.root.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
    this.root.rotation.y += d * (tMeta && tMeta.turn ? 1 : Math.min(1, dt * 14));
    const st = f.st;
    // on the ground: the clip follows the position, and a move on its way plays its own clip by progress
    const gAct = subClip || tClip || (A && A.who === f.i && f.sf >= 27 && { pass: 'gPass', escape: 'gEscape', sweep: 'gSweep' }[A.kind]);
    const gIdle = st === 'top' ? ['groundTop', 'groundTop', 'groundSide', 'groundMount', 'groundBackT'][GP] : ['groundGuard', 'groundHalf', 'groundFlat', 'groundFlat', 'groundBackB'][GP];
    const gsub = st === 'top' ? (f.sf < 27 ? 'in' : f.gp >= 0 ? 'gp' + f.gpN : gAct || gIdle) : st === 'bottom' ? (f.sf < 27 ? 'in' : f.gh > 0 && !gAct ? 'hit' : gAct || gIdle) : '';
    const key = st + ':' + (f.move || '') + ':' + (st === 'walk' ? f.walk : '') + gsub;
    // winning by submission from the mat: get up first, then celebrate (no kneeling body blending into a standing pose)
    if (st === 'win' && (/^bottom/.test(this.curKey || '') || (/^top/.test(this.curKey || '') && (f.gpos | 0) === 4))) this.riseWin = 55 / 60; // lying or sitting
    else if (st !== 'win') this.riseWin = 0;
    else if (this.riseWin > 0) this.riseWin = Math.max(0, this.riseWin - dt);
    const key2 = key + (st === 'win' && this.riseWin > 0 ? 'rise' : '');
    let name = 'idle', driven = null;
    switch (st) {
      case 'walk': name = f.walk > 0 ? 'walkF' : 'walkB'; break;
      case 'circle': name = 'walkF'; break;
      case 'attack': name = f.move; driven = 'attack'; break;
      case 'block': name = 'block'; break;
      case 'duck': name = 'duck'; break;
      case 'blockstun': name = 'blockHit'; break;
      case 'hitstun': name = f.hitHeight === 'high' ? 'hitHead' : 'hitBody'; break;
      case 'dizzy': name = 'hitBody'; driven = 'dizzy'; break;
      case 'knockdown': name = 'knockdown'; break;
      case 'getup': name = 'getup'; break;
      case 'ko': name = 'ko'; break;
      case 'win': name = this.riseWin > 0 ? 'getup' : fightPhase === 'over' ? 'victory' : 'taunt'; break;
      case 'surgeStart': name = 'taunt'; driven = 'surge'; break;
      case 'sprawl': name = 'sprawl'; break;
      case 'stuffed': name = 'hitBody'; break;
      case 'top': name = f.sf < 27 ? 'takedownTop' : f.gp >= 0 ? ([0, 0, 'gpSide', 'gpMount', 'gpBack'][GP] || 'groundPunch') : gAct || gIdle; driven = f.gp >= 0 && f.sf >= 27 ? 'gp' : gAct ? 'gact' : null; break;
      case 'bottom': name = f.sf < 27 ? 'takenDown' : gAct || (f.gh > 0 ? (GP === 4 ? 'gBackHit' : 'groundHit') : gIdle); driven = gAct ? 'gact' : null; break;
      default: name = fightPhase === 'intro' && f.sf < 70 ? 'intro' : 'idle';
    }
    const fresh = key2 !== this.curKey, wasDown = /^(knockdown|getup|bottom|top)/.test(this.curKey || ''); this.prevKey = this.curKey; this.curKey = key2;
    // rising from a kneel on top: blend up slowly instead of popping to standing
    const fromTop = fresh && /^(top|getup)/.test(this.prevKey || '') && st !== 'top' && st !== 'bottom';
    // on the mat, changes of position blend over a longer moment (a body moving, not a pose popping)
    const onGround = (st === 'top' || st === 'bottom') && f.sf >= 27 && !gsub.startsWith('gp') && !gsub.startsWith('hit');
    // (a step or a guard straight after rising keeps blending up, rather than cutting the rise short)
    this.clock = (this.clock || 0) + dt; if (fromTop) this.riseAt = this.clock;
    const rising = this.clock - (this.riseAt ?? -9) < 0.4 && st !== 'attack' && st !== 'hitstun';
    const a = fresh || this.curName !== name ? this.setAction(name, st === 'attack' ? 0.06 : st === 'hitstun' || st === 'blockstun' ? 0.05 : fromTop ? 0.4 : onGround ? 0.28 : rising ? 0.3 : 0.14) : this.cur;
    // knocked out while already down (or getting up): don't stand back up just to fall again
    if (fresh && st === 'ko' && wasDown) a.time = a.getClip().duration * 0.55;
    if (fresh && (st === 'hitstun' || st === 'blockstun' || st === 'attack' || gsub.startsWith('gp') || gsub.startsWith('hit'))) { a.reset(); a.setEffectiveWeight(1); }
    if (driven === 'attack') {
      const m = (f.mv || MOVES)[f.move], clip = a.getClip(), meta = clip.userData.meta || {};
      const sc = (f.surge > 0 ? 0.8 : 1) * (f.gk || 1); // Surge is quicker, a tired fighter slower
      const su = Math.round(m.startup * sc), rec = Math.round(m.recovery * sc), tot = su + m.active + rec;
      const imp = meta.impact ?? clip.duration * 0.35, dur = clip.duration;
      // impact lands at the end of startup; the rest of the clip plays over active+recovery
      const t = f.sf <= su ? (f.sf / su) * imp : imp + ((f.sf - su) / (tot - su)) * (dur - imp);
      a.paused = true; a.time = Math.min(dur - 1e-3, Math.max(0, t));
    } else if (driven === 'gact') {
      // a ground move: the clip runs as far as the move has got (a submission: see subU above)
      const clip = a.getClip(); a.paused = true; a.time = Math.min(clip.duration - 1e-3, (subClip ? subU : p) * clip.duration);
    } else if (driven === 'gp') {
      // the punch lands on the sim's impact tick (12 of 24)
      const clip = a.getClip(), imp = (clip.userData.meta || {}).impact ?? 0.2, dur = clip.duration;
      const t = f.gp <= 12 ? (f.gp / 12) * imp : imp + ((f.gp - 12) / 12) * (dur - imp);
      a.paused = true; a.time = Math.min(dur - 1e-3, Math.max(0, t));
    } else if (st === 'knockdown') { a.paused = false; a.setEffectiveTimeScale(1); }
    else if (st === 'getup' || (st === 'win' && this.riseWin > 0)) { a.paused = false; a.setEffectiveTimeScale(a.getClip().duration / (55 / 60)); }
    else if (st === 'hitstun' || st === 'blockstun') { a.paused = false; a.setEffectiveTimeScale(Math.max(0.6, a.getClip().duration / ((f.stun || 15) / 60))); }
    else if (driven === 'dizzy') { a.paused = true; a.time = Math.min(a.getClip().duration * 0.5, 0.2 + 0.05 * Math.sin(f.sf * 0.2)); }
    else { a.paused = false; a.setEffectiveTimeScale(st === 'walk' ? 1.1 : 1); }
    this.mixer.update(dt);
    // getting up: the recorded and stand-in get-ups dip a foot under the mat part-way; keep the motion as it
    // is and lift the whole body by however much the lowest foot is under (eased back down afterwards)
    let lift = 0;
    if (st === 'getup' || (st === 'win' && this.riseWin > 0)) {
      this.root.position.y = this.gY; this.root.updateMatrixWorld(true);
      let low = 1; for (const n of ['foot_l', 'foot_r', 'ball_l', 'ball_r']) { const b = this.bones[n]; if (b) low = Math.min(low, b.getWorldPosition(_v).y); }
      lift = Math.max(0, 0.02 - low);
    }
    this.lift = lift > (this.lift || 0) ? lift : (this.lift || 0) + (lift - (this.lift || 0)) * Math.min(1, dt * 10);
    if (this.lift > 1e-4) this.root.position.y = this.gY + this.lift;
  }

  // world position of a hand or foot (for hit sparks)
  // the hand or foot this fighter's own clip for a move strikes with (recorded moves may use the other side)
  strikeLimb(move, fallback) { const c = this.clips && this.clips[move]; return (c && c.userData.meta && c.userData.meta.limb) || fallback; }
  limbPos(limb, out = new THREE.Vector3()) {
    const map = { hand_l: 'hand_l', hand_r: 'hand_r', foot_l: 'ball_l', foot_r: 'ball_r' };
    const b = this.bones[map[limb] || 'Head']; return b ? b.getWorldPosition(out) : out.set(0, 1.4, 0);
  }
  headPos(out = new THREE.Vector3()) { return this.bones.Head ? this.bones.Head.getWorldPosition(out) : out.set(0, 1.6, 0); }

  setGlow(c, k) { for (const m of this.mats) if (m.emissive) { m.emissive.set(c); m.emissiveIntensity = k; } }

  dispose() {
    if (!this.model) return;
    this.model.traverse((o) => { if (o.isMesh) { if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); } });
    for (const m of this.mats || []) m.dispose();
    if (this.mixer) this.mixer.stopAllAction();
  }
}
