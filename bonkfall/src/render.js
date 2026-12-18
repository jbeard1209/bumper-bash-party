// Draws a match: fighters (skinned KayKit models), stage, projectiles, items, effects, camera.
import * as THREE from 'three';
import { guardContext } from '../../shared/glguard.js';
import { shakeScale } from '../../shared/feel.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { loadGLB, loadClips, loadKit, Rig } from './assets.js';
import { buildStage } from './stageviz.js';
import { FX } from './fx.js';
import { glowTex } from './textures.js';
import { disposeDeep } from './gpu.js';
import { GRAB, ITEM_MOVES } from './sim.js';

// when the strike lands inside each animation (0..1), measured from the clips
const IMPACT = {
  '1H_Melee_Attack_Chop': 0.5, '1H_Melee_Attack_Jump_Chop': 0.55, '1H_Melee_Attack_Slice_Diagonal': 0.4, '1H_Melee_Attack_Slice_Horizontal': 0.3,
  '1H_Melee_Attack_Stab': 0.25, '1H_Ranged_Shoot': 0.12, '2H_Melee_Attack_Chop': 0.45, '2H_Melee_Attack_Slice': 0.35, '2H_Melee_Attack_Spin': 0.3,
  '2H_Melee_Attack_Spinning': 0.3, '2H_Melee_Attack_Stab': 0.25, '2H_Ranged_Shoot': 0.13, Block_Attack: 0.33, Dualwield_Melee_Attack_Chop: 0.45,
  Dualwield_Melee_Attack_Slice: 0.45, Dualwield_Melee_Attack_Stab: 0.25, Spellcast_Long: 0.3, Spellcast_Raise: 0.3, Spellcast_Shoot: 0.3, Spellcast_Summon: 0.6,
  Throw: 0.5, Unarmed_Melee_Attack_Kick: 0.35, Unarmed_Melee_Attack_Punch_A: 0.3, Unarmed_Melee_Attack_Punch_B: 0.3, PickUp: 0.35, Use_Item: 0.4,
  Dodge_Forward: 0.4, Jump_Full_Short: 0.3, Spawn_Air: 0.4, Block: 0.3, Blocking: 0.3,
};
const IDLE = { grimtusk: '2H_Melee_Idle', lumen: '2H_Melee_Idle', mortis: '2H_Melee_Idle', knuckles: 'Unarmed_Idle', wren: 'Idle', vex: 'Idle' };
const TAUNT = { rowan: 'Cheer', grimtusk: 'Taunt', lumen: 'Spellcast_Raise', vex: 'Taunt', wren: 'Cheer', rattle: 'Taunt_Longer', mortis: 'Spellcast_Summon', grin: 'Taunt', knuckles: 'Taunt_Longer' };
export const PLAYER_COLORS = ['#ff4d5e', '#3d8bff', '#ffd23f', '#3ddc84', '#c77dff', '#ff8c42', '#2ee6d6', '#ff6fb5', '#a3e635', '#f8f9fa'];
export const TEAM_COLORS = ['#ff4d5e', '#3d8bff', '#3ddc84', '#ffd23f'];

const lerpAngle = (a, b, k) => { let d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; return a + d * k; };

function rimify(mat, uni) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.rimColor = uni.rimColor; sh.uniforms.flash = uni.flash; sh.uniforms.rimStr = uni.rimStr; sh.uniforms.dark = uni.dark;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 rimColor; uniform float flash; uniform float rimStr; uniform float dark;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float rimF = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 2.6);
        totalEmissiveRadiance += rimColor * rimF * rimStr + vec3(flash);
        diffuseColor.rgb *= (1.0 - dark);`);
  };
  mat.customProgramCacheKey = () => 'bonkrim';
}

class FighterViz {
  constructor(R, f, gltf, weaponsKit, color) {
    this.R = R; this.def = f.def; this.color = new THREE.Color(color);
    this.root = new THREE.Group();
    this.tilt = new THREE.Group(); this.tilt.position.y = 0.9;
    this.yaw = new THREE.Group(); this.yaw.position.y = -0.9;
    this.root.add(this.tilt); this.tilt.add(this.yaw);
    this.rig = new Rig(gltf, { show: f.def.show, scale: 0.72 });
    this.yaw.add(this.rig.root);
    this.uni = { rimColor: { value: this.color.clone() }, flash: { value: 0 }, rimStr: { value: 0.55 }, dark: { value: 0 } };
    for (const m of this.rig.mats) rimify(m, this.uni);
    this.weapons = [];
    if (f.def.weapons && weaponsKit) {
      for (const [side, name] of Object.entries(f.def.weapons)) {
        const w = weaponsKit(name);
        w.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.material = o.material.clone(); rimify(o.material, this.uni); } });
        this.rig.attach(side === 'r' ? 'handslotr' : 'handslotl', w);
        this.weapons.push(w);
      }
    }
    this.rig.model.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh && o.visible && /handslot/.test(o.parent?.name || '')) this.weapons.push(o); });
    // floor ring + shield bubble + aura
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.62, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false }));
    this.ring.renderOrder = 2;
    R.scene.add(this.ring);
    this.shield = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { c: { value: this.color.clone() }, a: { value: 1 } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }',
      fragmentShader: 'uniform vec3 c; uniform float a; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.-abs(dot(vN,vV)), 2.); gl_FragColor = vec4(c*(0.35+f*2.2), (0.18+f*0.8)*a); }',
    }));
    this.shield.visible = false;
    this.root.add(this.shield);
    this.aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 }));
    this.aura.scale.set(3, 3.4, 1); this.aura.position.y = 1; this.root.add(this.aura);
    this.bubble = new THREE.Mesh(new THREE.SphereGeometry(1.15, 24, 12), new THREE.MeshPhysicalMaterial({ color: '#bfefff', transparent: true, opacity: 0.25, roughness: 0, transmission: 0, depthWrite: false }));
    this.bubble.position.y = 0.95; this.bubble.visible = false; this.root.add(this.bubble);
    R.scene.add(this.root);
    this.yawAngle = 0; this.tiltZ = 0; this.prevState = ''; this.spin = 0; this.time = 0;
    this.sq = 0; this.sqv = 0; this.lean = 0; this.idleT = 0; this.celebT = 0;
  }

  dispose() { this.R.scene.remove(this.root); this.R.scene.remove(this.ring); disposeDeep(this.root); disposeDeep(this.ring); }

  clipFor(f) {
    // returns [clip, timeSeconds, blend]
    const key = f.def.key;
    const C = (n) => this.R.clipLen(n);
    const st = f.state;
    // waiting around for a while: drop into a relaxed stance
    const idle = this.idleT > 5 && st === 'idle' ? 'Idle' : (IDLE[key] || 'Idle_Combat');
    // match over: the winner celebrates, everyone else flops over
    const cel = this.R.celebrate;
    if (cel && !['air', 'helpless', 'tumble', 'hitstun'].includes(st)) {
      if (cel.has(f.id)) { const n = TAUNT[key] === 'Spellcast_Summon' ? 'Cheer' : (this.celebT % 6 < 3 ? 'Cheer' : (TAUNT[key] || 'Cheer')); return [n, (this.celebT * 1.1) % C(n), 0.2]; }
      return ['Death_A', Math.min(C('Death_A') - 0.02, this.celebT * 1.2), 0.15];
    }
    if (st === 'attack' && f.mdef) {
      const m = f.mdef;
      let clip = m.clip;
      if (m.type === 'counter' && f.counterHit) clip = m.hitClip;
      const D = C(clip);
      if (m.loopClip) return [clip, ((f.mt / 60) * 1.4) % D, 0.06];
      const imp = IMPACT[clip] ?? 0.4;
      const c0 = (m.c0 ?? 0) * D, c1 = (m.c1 ?? 1) * D, ci = Math.max(c0, Math.min(c1, imp * D));
      let first = m.hits && m.hits.length ? m.hits[0].f[0] : (m.fire ?? m.from ?? Math.floor(m.len * 0.3));
      if (m.type === 'counter') first = f.counterHit ? f.counterHit.at + 4 : 999;
      if (m.type === 'charge') first = m.hit.f[0];
      if (m.type === 'slam') first = 8;
      let t;
      const T = f.mt;
      if (m.type === 'counter' && f.counterHit) { const k = (T - f.counterHit.at) / 26; t = Math.min(1, k) * D * 0.8; return [clip, t, 0.04]; }
      if (m.type === 'counter' || m.type === 'reflect') return [clip, Math.min(D * 0.5, (T / 60)), 0.08];
      if (T <= first) t = c0 + (ci - c0) * (first ? T / first : 1);
      else t = ci + (c1 - ci) * Math.min(1, (T - first) / Math.max(1, m.len - first));
      return [clip, t, 0.05];
    }
    switch (st) {
      case 'run': return Math.abs(f.vx) < f.st.run * 0.6 ? ['Walking_A', (this.time * 1.2) % C('Walking_A'), 0.12] : ['Running_A', (this.time * 1.15 * Math.max(0.6, Math.abs(f.vx) / f.st.run)) % C('Running_A'), 0.12];
      case 'jumpsquat': return ['Jump_Start', 0.15, 0.05];
      case 'respawn': return ['Spawn_Air', Math.min(C('Spawn_Air') * 0.45, this.time % 3 * 0.6), 0.15];
      case 'air': case 'helpless': return ['Jump_Idle', (this.time) % C('Jump_Idle'), 0.15];
      case 'tumble': return ['Hit_B', 0.25, 0.1];
      case 'land': return ['Jump_Land', Math.min(0.5, f.t / 30), 0.05];
      case 'hitstun': return [f.tumble ? 'Hit_B' : 'Hit_A', Math.min(C('Hit_A') * 0.7, f.t / 40 + 0.05), 0.03];
      case 'stunned': return ['Hit_B', 0.3 + Math.sin(this.time * 6) * 0.1, 0.1];
      case 'down': return ['Lie_Idle', this.time % C('Lie_Idle'), 0.12];
      case 'getup': return ['Lie_StandUp', Math.min(C('Lie_StandUp') - 0.01, (f.t / 28) * C('Lie_StandUp')), 0.05];
      case 'tech': return [f.getupDir ? 'Dodge_Forward' : 'Jump_Land', Math.min(0.39, f.t / 50), 0.04];
      case 'shield': return ['Blocking', this.time % C('Blocking'), 0.06];
      case 'dodge': {
        const k = f.t / (f.dodgeLen || 26);
        if (f.dodge === 'roll') return ['Dodge_Backward', k * C('Dodge_Backward'), 0.04];
        if (f.dodge === 'spot') return ['Dodge_Left', k * C('Dodge_Left'), 0.04];
        return ['Dodge_Forward', k * 0.4, 0.04];
      }
      case 'ledge': return ['Jump_Idle', 0.3, 0.08];
      case 'climb': return ['Jump_Full_Short', 0.3 + f.t / 60, 0.05];
      case 'crouch': return ['Block', 0.4, 0.08];
      case 'grabbing': return ['Interact', 0.35, 0.08];
      case 'grabbed': return ['Hit_B', 0.15, 0.08];
      case 'taunt': { const n = TAUNT[key] || 'Cheer'; return [n, (f.t / 60) % C(n), 0.1]; }
      default: return [idle, this.time % C(idle), 0.15];
    }
  }

  update(f, dt, frame) {
    this.time += dt;
    this.idleT = f.state === 'idle' ? this.idleT + dt : 0;
    this.celebT = this.R.celebrate ? this.celebT + dt : 0;
    const R = this.R;
    const vis = !f.out && !f.vanished;
    this.root.visible = vis; this.ring.visible = vis && f.state !== 'respawn';
    if (!vis) return;
    this.root.position.set(f.x, f.y, 0);
    // facing
    let face = f.face;
    if (f.state === 'attack' && f.mdef && f.mdef.turn) face = -face;
    if (f.state === 'dodge' && f.dodge === 'roll') face = f.face;
    const target = face > 0 ? Math.PI / 2 - 0.42 : -(Math.PI / 2 - 0.42);
    this.yawAngle = lerpAngle(this.yawAngle, target, f.state === 'attack' ? 0.6 : 0.3);
    // pitch / spins
    let tz = 0, extraYaw = 0;
    const m = f.mdef;
    if (f.state === 'attack' && m) {
      if (m.pitch) {
        const P = m.pitch; let a = P[P.length - 1][1];
        for (let i = 0; i < P.length - 1; i++) if (f.mt >= P[i][0] && f.mt <= P[i + 1][0]) { const k = (f.mt - P[i][0]) / (P[i + 1][0] - P[i][0]); a = P[i][1] + (P[i + 1][1] - P[i][1]) * (k * k * (3 - 2 * k)); break; }
        tz = a * Math.PI / 180;
      }
      if (m.roll) tz = -(f.mt / m.len) * Math.PI * 2;
      if (m.pitchSpin) tz = -Math.min(1, f.mt / (m.len * 0.7)) * Math.PI * 2;
      if (m.spinY) extraYaw = (f.mt / m.len) * Math.PI * 2;
      if (m.type === 'slam' && f.mt > 6 && !f.slamLanded) tz = -0.5;
      if (m.type === 'lunge' && m.fx === 'shadow') this.uni.dark.value = 0.6;
    }
    if (f.state === 'air' && f.djumpT !== undefined) { /* handled by spin below */ }
    if (this.prevState !== f.state || f.state !== 'air') { if (f.state === 'air' && this._djump) { this.spin = Math.PI * 2; this._djump = false; } }
    if (this.spin > 0) { this.spin = Math.max(0, this.spin - dt * 16); tz = -(Math.PI * 2 - this.spin); }
    if (f.state === 'tumble' || (f.state === 'hitstun' && f.tumble)) { this.tumbleRot = (this.tumbleRot || 0) + dt * (6 + Math.hypot(f.lx || 0, f.ly || 0) * 0.15); tz = this.tumbleRot; }
    else this.tumbleRot = 0;
    if (f.state === 'helpless') tz = Math.sin(this.time * 3) * 0.1;
    if (f.state === 'ledge') { this.root.position.y = f.y - 0.15; }
    // lean into a run, lean back when skidding to turn around
    const runK = f.state === 'run' ? Math.min(1, Math.abs(f.vx) / (f.st.run || 1)) : 0;
    const skid = f.state === 'run' && f.vx * face < -0.5 ? 1 : 0;
    this.lean += ((skid ? 0.25 : -0.16 * runK) - this.lean) * Math.min(1, dt * 10);
    if (skid && frame % 4 === 0) R.fx.dust(f.x, f.y, 2, face);
    tz += this.lean;
    const sgn = face > 0 ? 1 : -1;
    this.tiltZ = tz * sgn;
    this.tilt.rotation.z = this.tiltZ;
    this.yaw.rotation.y = this.yawAngle + extraYaw;
    // squash on crouch & jumpsquat
    // squash & stretch: a spring kicked by jumps, landings and launches
    if (this.prevState !== f.state) {
      if (f.state === 'land' || (f.state === 'idle' && ['air', 'helpless'].includes(this.prevState))) this.sqv -= 3.2;
      if (f.state === 'air' && this.prevState === 'jumpsquat') this.sqv += 3.5;
      if (f.state === 'hitstun' || f.state === 'tumble') this.sqv += 2.5;
    }
    if (this._djump && !this._djK) this.sqv += 2;
    this._djK = this._djump;
    this.sqv += (-this.sq * 260 - this.sqv * 14) * dt; this.sq += this.sqv * dt;
    const fallStretch = f.state === 'air' && f.vy < -14 ? 0.08 : 0;
    const sq = (f.state === 'crouch' ? 0.82 : f.state === 'jumpsquat' ? 0.88 : 1) * (1 + Math.max(-0.3, Math.min(0.3, this.sq)) + fallStretch)
      * (this.R.celebrate && this.R.celebrate.has(f.id) ? 1 + Math.abs(Math.sin(this.celebT * 6)) * 0.05 : 1);
    this.rig.root.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
    // animation
    const [clip, t, blend] = this.clipFor(f);
    if (f.hitlag > 0 && this._lastClip) this.rig.pose(this._lastClip, this._lastT, 0, blend); // freeze during hit-stop
    else { this.rig.pose(clip, t, dt, blend); this._lastClip = clip; this._lastT = t; }
    // ledge: raise arms
    if (f.state === 'ledge') { const b = this.rig.bones; if (b.upperarmr) b.upperarmr.rotation.x -= 2.3; if (b.upperarml) b.upperarml.rotation.x -= 2.3; }
    // shake while in hit-stop
    if (f.hitlag > 0 && f.state === 'hitstun') { this.root.position.x += (Math.random() - 0.5) * 0.18; this.root.position.y += (Math.random() - 0.5) * 0.1; }
    // weapons hidden (thrown)
    for (const w of this.weapons) w.visible = !f.hideWeapon;
    // flashes & tints
    let flash = 0;
    if (f.hitlag > 0 && f.state === 'hitstun') flash = 0.55;
    else if (f.flash > 0) flash = 0.5;
    else if (f.invuln > 0 || f.state === 'respawn' || f.intang > 0) flash = (Math.sin(this.time * 30) > 0 ? 0.16 : 0.03);
    if (f.state === 'attack' && f.charge > 0) flash = Math.max(flash, 0.15 + 0.2 * Math.abs(Math.sin(this.time * 18)));
    this.uni.flash.value = flash;
    if (!(f.state === 'attack' && m && m.fx === 'shadow')) this.uni.dark.value = f.state === 'helpless' ? 0.35 : 0;
    this.uni.rimStr.value = f.power || f.surge ? 1.6 : 0.6;
    // shield bubble
    const sh = f.state === 'shield';
    this.shield.visible = sh;
    if (sh) { const s = 0.55 + 0.6 * (f.shield / 50); this.shield.scale.setScalar(s); this.shield.position.y = 0.95; this.shield.material.uniforms.a.value = 0.6 + 0.4 * Math.min(1, f.shield / 25); }
    this.bubble.visible = !!f.bubble;
    // auras: power pepper, comeback surge, combo heat
    let aura = 0;
    if (f.power) aura = 0.55; if (f.surge) aura = Math.max(aura, 0.45 + Math.sin(this.time * 8) * 0.15);
    if (f.heat > 1) aura = Math.max(aura, f.heat * 0.07);
    this.aura.material.opacity = aura;
    this.aura.material.color.set(f.power ? '#ff5a1f' : f.surge ? '#ffd23f' : this.color);
    if ((f.power || f.surge) && Math.random() < 0.5) R.fx.add('glow', { x: f.x + (Math.random() - 0.5) * 0.8, y: f.y + Math.random() * 1.8, z: 0.4, vy: 2.5, s0: 0.35, s1: 0, life: 0.5, color: f.power ? '#ff7a2a' : '#ffe066' });
    if (f.feather && Math.random() < 0.15) R.fx.add('spark', { x: f.x, y: f.y + 0.5, z: 0.4, vy: -1, s0: 0.25, s1: 0, life: 0.6, color: '#ffffff' });
    if (f.state === 'stunned' && Math.random() < 0.3) R.fx.add('spark', { x: f.x + Math.cos(this.time * 8) * 0.5, y: f.y + 2.05, z: Math.sin(this.time * 8) * 0.5, s0: 0.35, s1: 0.1, life: 0.2, color: '#ffe066' });
    // launch smoke trail
    const lsp = Math.hypot(f.lx || 0, f.ly || 0);
    if (lsp > 28 && frame % 2 === 0) R.fx.trail(f.x, f.y + 0.9, '#' + this.color.getHexString());
    // floor ring sits on the ground below
    const gy = R.groundBelow(f.x, f.y + 0.3);
    if (gy !== null && f.y - gy < 8) { this.ring.position.set(f.x, gy + 0.04, 0); const k = Math.max(0.35, 1 - (f.y - gy) / 8); this.ring.scale.setScalar(k); this.ring.material.opacity = 0.85 * k; }
    else this.ring.visible = false;
    if (this.prevState !== f.state) {
      if (f.state === 'land' || (f.state === 'idle' && ['air', 'helpless'].includes(this.prevState))) R.fx.dust(f.x, f.y, 5);
      if (f.state === 'run' && this.prevState === 'idle') R.fx.dust(f.x, f.y, 3, -f.face);
    }
    this.prevState = f.state;
  }
}

// ---------- projectile / item / trap visuals ----------
function glowSprite(color, s) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })); sp.scale.set(s, s, 1); return sp; }

export class Renderer {
  constructor(container) {
    this.container = container;
    // antialias off: the composer renders the scene into its own target and only a full-screen
    // quad reaches the canvas, so a multisampled canvas just costs memory and a resolve per frame
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(r.domElement);
    guardContext(r.domElement);
    this.scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(r);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.35;
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.5, 900);
    this.camera.position.set(0, 4, 30);
    this.composer = new EffectComposer(r);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.2, 0.4, 0.92);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.fx = new FX(this.scene);
    this.fighters = []; this.projMeshes = new Map(); this.itemMeshes = new Map(); this.trapMeshes = new Map();
    this.camPos = new THREE.Vector3(0, 4, 30); this.camLook = new THREE.Vector3(0, 2, 0);
    this.shake = 0; this.quality = 2;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  setQuality(q) {
    this.quality = q;
    // High caps at 1.5x: on a Retina Mac 2x is 1.8x the pixels for every pass (scene, bloom,
    // output), which Safari can't hold at 60 fps; the difference in sharpness is hard to see
    this.renderer.setPixelRatio(q >= 2 ? Math.min(window.devicePixelRatio || 1, 1.5) : q === 1 ? Math.min(window.devicePixelRatio || 1, 1.1) : 0.75);
    this.renderer.shadowMap.enabled = q > 0;
    if (this.stage) this.fitShadow();
    this.resize();
  }

  resize() {
    const w = this.container.clientWidth || window.innerWidth, h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h); this.composer.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  clipLen(n) { return this.clips[n] ? this.clips[n].duration : 1; }

  async preload(onProgress) {
    this.clips = await loadClips();
    onProgress && onProgress(0.4);
    this.weaponsKit = await loadKit('weapons');
    onProgress && onProgress(0.5);
  }

  async setupMatch(stageDef, fighters, colors) {
    const token = this.setupToken = (this.setupToken || 0) + 1;
    this.clear();
    this.celebrate = null; this.celebT = 0;
    this.stageDef = stageDef;
    const stage = await buildStage(stageDef, this.scene);
    if (token !== this.setupToken) { stage.dispose(); return false; }
    this.stage = stage;
    const th = this.stage.theme;
    this.renderer.toneMappingExposure = th.exposure;
    this.bloom.strength = th.bloom;
    this.plats = stageDef.plats.map((p) => ({ ...p }));
    const models = await Promise.all(fighters.map((f) => loadGLB(`assets/chars/${f.def.model}.glb`)));
    if (token !== this.setupToken) return false;
    this.fighters = fighters.map((f, i) => new FighterViz(this, f, models[i], this.weaponsKit, colors[i]));
    // projectile prototypes
    this.halloween = await loadKit('halloween').catch(() => null);
    if (token !== this.setupToken) return false;
    this.camPos.set(0, 6, 34);
    this.fx.clear();
    this.zoneMesh = null;
    this.fitShadow();
    await this.warmUp();
    if (token !== this.setupToken) return false;
    return true;
  }

  fitShadow() {
    const sun = this.stage.sun, size = this.quality >= 2 ? 2048 : 1024;
    if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  }

  // Compile every shader this match can need while the loading screen is up. Otherwise the first
  // bomb, item, trap or shield of a match compiles its shader mid-fight, and Safari stalls for
  // a long moment on each one. Objects that start hidden are shown for the compile only.
  async warmUp() {
    const temp = [];
    ['beam', 'laser', 'bomb', 'bone', 'axe', 'wave', 'orb'].forEach((k, i) => temp.push(this.makeProjMesh([-1 - i, k, 0, 0, 0, 0, 0.4, '#ffffff', 0])));
    ['melon', 'pepper', 'feather', 'bubble', 'bomb', 'blaster', 'mallet'].forEach((k) => temp.push(this.makeItemMesh(k)));
    this.updateTraps(['hands', 'snare', 'curse', 'smoke'].map((k, i) => [-100 - i, k, 0, -60, 0, 0, true, 1]), 0);
    this.updateZone([0, -60, 4, null, false], 0);
    this.buildGeysers();
    const hidden = [];
    this.scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    const r = this.renderer, prev = r.getRenderTarget();
    try {
      // compile against the composer's target: programs for a render target differ from the canvas ones
      r.setRenderTarget(this.composer.renderTarget1);
      if (r.compileAsync) await r.compileAsync(this.scene, this.camera); else r.compile(this.scene, this.camera);
    } catch (e) { console.warn('shader warm-up failed', e); }
    r.setRenderTarget(prev);
    for (const o of hidden) o.visible = false;
    for (const m of temp) { this.scene.remove(m); disposeDeep(m, { materials: false }); }
    this.updateTraps([], 0);
    this.updateZone(null, 0);
  }

  clear() {
    for (const f of this.fighters) f.dispose();
    this.fighters = [];
    for (const m of [...this.projMeshes.values(), ...this.itemMeshes.values(), ...this.trapMeshes.values()]) { this.scene.remove(m); disposeDeep(m); }
    this.projMeshes.clear(); this.itemMeshes.clear(); this.trapMeshes.clear();
    if (this.stage) { this.stage.dispose(); this.stage = null; }
    if (this.zoneMesh) { this.scene.remove(this.zoneMesh); disposeDeep(this.zoneMesh); this.zoneMesh = null; }
    for (const g of this.geyserMeshes || []) { this.scene.remove(g); disposeDeep(g); }
    this.geyserMeshes = [];
    this.scene.fog = null;
  }

  groundBelow(x, y) {
    let best = null;
    for (const p of this.plats || []) if (x >= p.x0 - 0.2 && x <= p.x1 + 0.2 && p.y <= y && (best === null || p.y > best)) best = p.y;
    return best;
  }

  // ----- per-frame -----
  frame(view, dt, time) {
    if (!this.stage) { this.composer.render(dt); return; }
    // moving platform positions
    if (view.plats) view.plats.forEach((p, i) => { const d = this.plats[i]; const w = d.x1 - d.x0; d.x0 = p[0]; d.x1 = p[0] + w; d.y = p[1]; });
    this.stage.update(time, dt, view.plats);
    view.fighters.forEach((f, i) => this.fighters[i] && this.fighters[i].update(f, dt, view.frame));
    this.updateProjs(view.projs || [], dt, time);
    this.updateItems(view.items || [], time);
    this.updateTraps(view.traps || [], time);
    this.updateHazards(view, time);
    this.updateZone(view.zone, time);
    this.fx.update(dt);
    this.updateCamera(view, dt);
    this.composer.render(dt);
  }

  updateCamera(view, dt) {
    const B = this.stageDef.blast;
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, n = 0;
    const cel = this.celebrate && this.celebT > 0.6;
    this.celebT = this.celebrate ? (this.celebT || 0) + dt : 0;
    for (const f of view.fighters) {
      if (f.out) continue;
      if (cel && !this.celebrate.has(f.id)) continue;
      const fx = Math.max(B.l * 0.75, Math.min(B.r * 0.75, f.x)), fy = Math.max(B.b * 0.6, Math.min(B.t * 0.6, f.y));
      x0 = Math.min(x0, fx); x1 = Math.max(x1, fx); y0 = Math.min(y0, fy); y1 = Math.max(y1, fy + 1.8); n++;
    }
    if (!n) { x0 = -8; x1 = 8; y0 = 0; y1 = 4; }
    // always keep the main stage partly in view
    if (!cel) { x0 = Math.min(x0, -5); x1 = Math.max(x1, 5); y0 = Math.min(y0, -0.5); y1 = Math.max(y1, 3); }
    if (view.zone) { x0 = Math.min(x0, view.zone[0] - 2); x1 = Math.max(x1, view.zone[0] + 2); }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const w = x1 - x0 + 7, h = y1 - y0 + 6;
    const tf = Math.tan((this.camera.fov / 2) * Math.PI / 180);
    let dist = Math.max(h / 2 / tf, w / 2 / (tf * this.camera.aspect));
    dist = Math.max(cel ? 10 : 17, Math.min(dist, 33));
    if (this.zoomPunch) { dist *= 1 - this.zoomPunch * 0.25; this.zoomPunch = Math.max(0, this.zoomPunch - dt * 2); }
    const tx = cx, ty = cy + 0.8;
    const k = 1 - Math.pow(0.0015, dt);
    this.camPos.x += (tx - this.camPos.x) * k; this.camPos.y += (ty + dist * 0.14 - this.camPos.y) * k; this.camPos.z += (dist - this.camPos.z) * k;
    this.camLook.x += (tx - this.camLook.x) * k; this.camLook.y += (ty - this.camLook.y) * k;
    this.camera.position.copy(this.camPos);
    if (this.shake > 0) {
      const s = this.shake * shakeScale();
      this.camera.position.x += (Math.random() - 0.5) * s; this.camera.position.y += (Math.random() - 0.5) * s;
      this.shake = Math.max(0, this.shake - dt * 3.2);
    }
    this.camera.lookAt(this.camLook.x, this.camLook.y, 0);
    // shadow camera follows the action
    const sun = this.stage.sun;
    sun.target.position.set(this.camLook.x, 0, 0);
    sun.position.set(this.camLook.x + this.stageDef.sun[0] * 30, Math.abs(this.stageDef.sun[1]) * 30 + 8, Math.abs(this.stageDef.sun[2]) * 30 + 12);
  }

  makeProjMesh(p) {
    const [_, kind, , , , , r, color, charged] = p; void _;
    const g = new THREE.Group();
    const c = new THREE.Color(color || '#ffffff');
    if (kind === 'beam') {
      const m = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.09, 8, 24, Math.PI * 0.9), new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(2.2) }));
      m.rotation.z = -Math.PI * 0.45; g.add(m); g.add(glowSprite(color, 1.8));
    } else if (kind === 'knife' || kind === 'bolt' || kind === 'laser') {
      const len = kind === 'laser' ? 1.1 : 0.7;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, len, 6).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: kind === 'laser' ? c.clone().multiplyScalar(3) : '#d8d8d8', metalness: 0.8, roughness: 0.3, emissive: kind === 'laser' ? c : new THREE.Color(0) }));
      g.add(m);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.25, 6).rotateZ(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#eee', metalness: 0.9, roughness: 0.2 }));
      tip.position.x = len / 2; g.add(tip);
      g.add(glowSprite(color, kind === 'laser' ? 1.4 : 0.7));
      g.userData.orient = true;
    } else if (kind === 'bomb') {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 12), new THREE.MeshStandardMaterial({ color: '#2b2b33', roughness: 0.4, metalness: 0.3 }));
      g.add(m); const fuse = glowSprite('#ffb347', 0.7); fuse.position.set(0.1, 0.38, 0); g.add(fuse); g.userData.spin = 6;
    } else if (kind === 'bone' && this.halloween) {
      const b = this.halloween('bone_A'); b.scale.setScalar(1.2); g.add(b); g.userData.spin = 14;
    } else if (kind === 'axe' && this.weaponsKit) {
      const a = this.weaponsKit('Skeleton_Axe'); a.scale.setScalar(0.85); a.position.y = -0.3; const piv = new THREE.Group(); piv.add(a); g.add(piv); g.userData.spin = 16; g.userData.spinChild = piv;
    } else if (kind === 'wave') {
      const m = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.0, 8), new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(1.5), transparent: true, opacity: 0.85 }));
      g.add(m); g.add(glowSprite(color, 1.6));
    } else {
      // orbs: orb, wisp, soul, thrown etc.
      const rr = r || 0.4;
      const core = new THREE.Mesh(new THREE.SphereGeometry(rr * 0.7, 16, 12), new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(2.5) }));
      g.add(core); g.add(glowSprite(color, rr * 2.6 * (1 + (charged || 0) * 0.6)));
    }
    g.position.z = 0.3;
    this.scene.add(g);
    return g;
  }

  updateProjs(list, dt, time) {
    const seen = new Set();
    for (const p of list) {
      const [id, kind, x, y, vx, vy] = p;
      seen.add(id);
      let m = this.projMeshes.get(id);
      if (!m) { m = this.makeProjMesh(p); this.projMeshes.set(id, m); }
      m.position.x = x; m.position.y = y;
      if (m.userData.orient) m.rotation.z = Math.atan2(vy, vx);
      if (m.userData.spin) (m.userData.spinChild || m).rotation.z -= m.userData.spin * dt * Math.sign(vx || 1);
      if (kind === 'wisp' || kind === 'soul' || kind === 'orb') { m.scale.setScalar(1 + Math.sin(time * 20 + id) * 0.1); if (Math.random() < 0.6) this.fx.add('glow', { x, y, z: 0.3, s0: 0.4, s1: 0, life: 0.35, color: p[7] }); }
      if (kind === 'beam' || kind === 'bolt' || kind === 'laser' || kind === 'knife') { if (Math.random() < 0.7) this.fx.add('glow', { x, y, z: 0.3, s0: 0.25, s1: 0, life: 0.2, color: p[7] }); }
      if (kind === 'bomb' && Math.random() < 0.5) this.fx.add('spark', { x: x + 0.1, y: y + 0.4, z: 0.4, vy: 1, s0: 0.3, s1: 0, life: 0.25, color: '#ffcc66' });
    }
    for (const [id, m] of this.projMeshes) if (!seen.has(id)) { this.scene.remove(m); disposeDeep(m, { materials: false }); this.projMeshes.delete(id); }
  }

  makeItemMesh(kind) {
    const g = new THREE.Group();
    const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, ...o });
    if (kind === 'melon') { const m = new THREE.Mesh(new THREE.SphereGeometry(0.34, 20, 14), std('#3fa34d')); m.scale.set(1, 0.9, 1); g.add(m); for (let i = 0; i < 6; i++) { const s = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.025, 6, 24, Math.PI), std('#1f5f2a')); s.rotation.y = i / 6 * Math.PI; s.scale.y = 0.9; g.add(s); } }
    else if (kind === 'pepper') { const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.4, 6, 12), std('#e8282b', { roughness: 0.2 })); m.rotation.z = 0.5; g.add(m); const st = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.15), std('#2f8a2f')); st.position.set(-0.15, 0.3, 0); g.add(st); }
    else if (kind === 'feather') { const m = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 8), std('#ffffff', { emissive: '#99ccff', emissiveIntensity: 0.3 })); m.scale.set(0.35, 1.2, 0.08); m.rotation.z = 0.4; g.add(m); }
    else if (kind === 'bubble') { const m = new THREE.Mesh(new THREE.SphereGeometry(0.34, 20, 14), new THREE.MeshPhysicalMaterial({ color: '#9fe8ff', transparent: true, opacity: 0.55, roughness: 0, clearcoat: 1, emissive: '#2a8fff', emissiveIntensity: 0.4 })); g.add(m); }
    else if (kind === 'bomb') { const m = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), std('#2b2b33', { metalness: 0.4 })); g.add(m); const f = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.2), std('#c8a26a')); f.position.y = 0.36; g.add(f); g.add(glowSprite('#ff6b6b', 0.6)).position.y = 0.48; }
    else if (kind === 'blaster') { const b = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.2, 0.14), std('#d9e2ec', { metalness: 0.7, roughness: 0.25 })); g.add(b); const h = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.3, 0.12), std('#ff4d6d')); h.position.set(-0.18, -0.2, 0); h.rotation.z = -0.3; g.add(h); }
    else if (kind === 'mallet') { const h = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.9), std('#a0703a')); h.position.y = 0.1; g.add(h); const hd = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.55, 16).rotateZ(Math.PI / 2), std('#ff922b', { roughness: 0.3 })); hd.position.y = 0.55; g.add(hd); }
    g.add(glowSprite('#ffffff', 1.1));
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.scene.add(g);
    return g;
  }

  updateItems(list, time) {
    const seen = new Set();
    for (const [id, kind, x, y, holder] of list) {
      seen.add(id);
      let m = this.itemMeshes.get(id);
      if (!m) { m = this.makeItemMesh(kind); this.itemMeshes.set(id, m); }
      if (holder >= 0) {
        const fv = this.fighters[holder];
        const hand = fv && fv.rig.bones.handslotl;
        if (hand) { hand.getWorldPosition(m.position); m.rotation.set(0, 0, 0); m.scale.setScalar(0.8); }
      } else {
        m.position.set(x, y + 0.42 + Math.sin(time * 3 + id) * 0.08, 0.2); m.rotation.y = time * 1.6; m.scale.setScalar(1);
      }
    }
    for (const [id, m] of this.itemMeshes) if (!seen.has(id)) { this.scene.remove(m); disposeDeep(m, { materials: false }); this.itemMeshes.delete(id); }
  }

  updateTraps(list, time) {
    const seen = new Set();
    for (const [id, kind, x, y, t, delay, armed, r] of list) {
      seen.add(id);
      let m = this.trapMeshes.get(id);
      if (!m) {
        m = new THREE.Group();
        if (kind === 'hands') {
          const warn = new THREE.Mesh(new THREE.CircleGeometry(0.9, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#b46bff', transparent: true, opacity: 0.6, depthWrite: false }));
          warn.position.y = 0.05; m.add(warn); m.userData.warn = warn;
          const hands = new THREE.Group();
          for (let i = 0; i < 5; i++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.12, 1.4, 5), new THREE.MeshStandardMaterial({ color: '#d9c8ff', emissive: '#8a4dff', emissiveIntensity: 0.9, roughness: 0.6 })); c.position.set((i - 2) * 0.22, 0.7, (i % 2) * 0.2 - 0.1); c.rotation.z = (i - 2) * 0.15; hands.add(c); }
          m.add(hands); m.userData.hands = hands;
        } else if (kind === 'snare') {
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.06, 6, 20).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#8d99ae', metalness: 0.9, roughness: 0.3 }));
          ring.position.y = 0.06; m.add(ring);
          for (let i = 0; i < 8; i++) { const tth = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.18, 4), new THREE.MeshStandardMaterial({ color: '#dee2e6', metalness: 1, roughness: 0.2 })); const a = i / 8 * Math.PI * 2; tth.position.set(Math.cos(a) * 0.42, 0.15, Math.sin(a) * 0.42); m.add(tth); }
        } else if (kind === 'curse') {
          const d = new THREE.Mesh(new THREE.CircleGeometry(r * 0.9, 6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#d36bff', transparent: true, opacity: 0.7, depthWrite: false }));
          d.position.y = 0.06; m.add(d); m.userData.rune = d; m.add(glowSprite('#c34bff', 1.6)).position.y = 0.3;
        } else if (kind === 'smoke') {
          const b = new THREE.Mesh(new THREE.SphereGeometry(0.26, 14, 10), new THREE.MeshStandardMaterial({ color: '#495057', roughness: 0.6 })); b.position.y = 0.26; m.add(b);
        }
        this.scene.add(m); this.trapMeshes.set(id, m);
      }
      m.position.set(x, y, 0);
      if (kind === 'hands') {
        const up = t >= delay;
        const k = up ? Math.min(1, (t - delay) / 4) : 0;
        m.userData.hands.scale.set(1, Math.max(0.01, k), 1);
        m.userData.hands.position.y = up ? 0 : -1;
        m.userData.warn.material.opacity = up ? 0 : 0.3 + 0.3 * Math.sin(time * 20);
        if (!up && Math.random() < 0.3) this.fx.add('smoke', { x: x + (Math.random() - 0.5) * 1.2, y: y + 0.1, z: 0.4, vy: 1, s0: 0.3, s1: 0.8, life: 0.4, color: '#9a7bd0', a0: 0.6 });
      }
      if (kind === 'curse' && m.userData.rune) { m.userData.rune.rotation.y = time * 2; m.userData.rune.material.opacity = armed ? 0.5 + 0.3 * Math.sin(time * 6) : 0.2; }
      if (kind === 'smoke' && Math.random() < 0.35) this.fx.add('smoke', { x: x + (Math.random() - 0.5) * 1.2, y: y + 0.3, z: 0.5, vy: 0.6, s0: 0.6, s1: 1.4, life: 0.8, color: '#868e96', a0: 0.5 });
    }
    for (const [id, m] of this.trapMeshes) if (!seen.has(id)) { this.scene.remove(m); disposeDeep(m, { materials: false }); this.trapMeshes.delete(id); }
  }

  // fire columns for stages with geysers; built with the stage so warmUp() compiles their shader
  buildGeysers() {
    const G = this.stageDef && this.stageDef.geysers; if (!this.geyserMeshes) this.geyserMeshes = [];
    if (!G || this.geyserMeshes.length) return;
    for (const x of G.xs) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 12, 20, 1, true), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        uniforms: { t: { value: 0 }, a: { value: 0 } },
        vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader: 'uniform float t, a; varying vec2 vU; void main(){ float n = sin(vU.y*20. - t*18. + vU.x*30.)*0.5+0.5; float e = smoothstep(0.,0.15,vU.x)*smoothstep(1.,0.85,vU.x); vec3 c = mix(vec3(3.,0.9,0.1), vec3(3.,2.4,0.8), n); gl_FragColor = vec4(c, a*(0.5+0.5*n)*(1.-vU.y*0.6)); }',
      }));
      col.position.set(x, 5.8, 0); col.userData.x = x; this.scene.add(col); this.geyserMeshes.push(col);
      const warn = glowSprite('#ff6a00', 2.4); warn.position.set(x, 0.3, 0.4); this.scene.add(warn); col.userData.warn = warn; this.geyserMeshes.push(warn);
    }
  }

  updateHazards(view, time) {
    const S = this.stageDef;
    const hz = view.hz; if (!hz) return;
    const [wind, windDir, windWarn, gey] = hz;
    if (S.wind && (wind > 0 || windWarn > 0)) {
      const n = wind > 0 ? 3 : 1;
      for (let i = 0; i < n; i++) { const x = this.camLook.x - windDir * 22, y = this.camLook.y + (Math.random() - 0.4) * 14; this.fx.add('glow', { x, y, z: Math.random() * 3 - 1, vx: windDir * (wind > 0 ? 32 : 14), s0: 0.12, s1: 0.12, life: 1.4, color: '#ffffff', a0: wind > 0 ? 0.6 : 0.25, a1: 0, stretch: 0.06 }); }
    }
    if (S.geysers) {
      const G = S.geysers;
      if (!this.geyserMeshes.length) this.buildGeysers();
      for (const m of this.geyserMeshes) {
        if (!m.isMesh) continue;
        const g = gey.find((q) => q[0] === m.userData.x);
        const t = g ? g[1] : -1;
        const active = t > G.warn && t < G.warn + G.dur;
        m.material.uniforms.t.value = time; m.material.uniforms.a.value = active ? 1 : 0;
        m.userData.warn.material.opacity = t >= 0 && t <= G.warn ? 0.4 + 0.5 * Math.abs(Math.sin(time * 10)) : active ? 1 : 0;
        if (t >= 0 && t <= G.warn && Math.random() < 0.4) this.fx.add('glow', { x: m.userData.x + (Math.random() - 0.5), y: 0.2, z: 0.4, vy: 3 + Math.random() * 3, s0: 0.25, s1: 0, life: 0.6, color: '#ff8c2a', grav: 2 });
        if (active && Math.random() < 0.8) this.fx.add('glow', { x: m.userData.x + (Math.random() - 0.5) * 1.4, y: Math.random() * 6, z: 0.5, vy: 10, s0: 0.6, s1: 0, life: 0.4, color: '#ffb347' });
      }
    }
    if (S.theme === 'forge' && Math.random() < 0.3) this.fx.add('glow', { x: this.camLook.x + (Math.random() - 0.5) * 40, y: -8, z: (Math.random() - 0.5) * 10, vy: 2 + Math.random() * 3, vx: (Math.random() - 0.5), s0: 0.15, s1: 0, life: 4, color: '#ff7a1a' });
    if (S.theme === 'mars' && Math.random() < 0.25) this.fx.add('smoke', { x: this.camLook.x - 25, y: this.camLook.y + (Math.random() - 0.5) * 16, z: -3 + Math.random() * 6, vx: 6 + Math.random() * 4, s0: 1.5, s1: 3, life: 6, color: '#d08060', a0: 0.15, a1: 0 });
    if (S.theme === 'graves' && Math.random() < 0.1) this.fx.add('smoke', { x: this.camLook.x + (Math.random() - 0.5) * 40, y: -0.5 + Math.random(), z: 2 + Math.random() * 2, vx: 0.4, s0: 2, s1: 4, life: 6, color: '#8a7ab8', a0: 0.15, a1: 0 });
    if ((S.theme === 'castle' || S.theme === 'isles') && Math.random() < 0.05) this.fx.add('spark', { x: this.camLook.x + (Math.random() - 0.5) * 30, y: this.camLook.y + 8, z: -2 + Math.random() * 4, vx: 1, vy: -1, s0: 0.15, s1: 0.15, life: 6, color: '#fff7c2', rv: 2, a0: 0.8 });
  }

  updateZone(z, time) {
    if (!z) { if (this.zoneMesh) this.zoneMesh.visible = false; return; }
    if (!this.zoneMesh) {
      const g = new THREE.Group();
      const wall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 2.6, 48, 1, true), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        uniforms: { c: { value: new THREE.Color('#ffffff') }, t: { value: 0 } },
        vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader: 'uniform vec3 c; uniform float t; varying vec2 vU; void main(){ float a = (1.-vU.y)*0.55 + 0.25*smoothstep(0.92,1.,fract(vU.y*3.-t*0.8)); gl_FragColor = vec4(c*1.6, a*(1.-vU.y)); }',
      }));
      wall.position.y = 1.3; g.add(wall); g.userData.wall = wall;
      const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.25, depthWrite: false, blending: THREE.AdditiveBlending }));
      disc.position.y = 0.05; g.add(disc); g.userData.disc = disc;
      this.scene.add(g); this.zoneMesh = g;
    }
    const g = this.zoneMesh; g.visible = true;
    const [x, y, w, owner, contested] = z;
    g.position.set(x, y, 0); g.scale.set(w / 2, 1, 1.6);
    const col = contested ? '#ffffff' : owner === null || owner === undefined ? '#ffe066' : (this.teamColor ? this.teamColor(owner) : '#ffe066');
    g.userData.wall.material.uniforms.c.value.set(col); g.userData.wall.material.uniforms.t.value = time;
    g.userData.disc.material.color.set(col);
  }

  // events from the simulation → effects
  onEvent(e, view) {
    const fx = this.fx;
    const fv = e.id !== undefined ? this.fighters[e.id] : null;
    const col = fv ? '#' + fv.color.getHexString() : '#ffffff';
    switch (e.e) {
      case 'hit': {
        const p = e.kb || 0;
        const c = e.fx === 'fire' ? '#ff8a2a' : e.fx === 'magic' ? '#d0a8ff' : e.armor ? '#9aa4b2' : p > 80 ? '#ffe066' : '#fff4c2';
        fx.hit(e.x, e.y, Math.max(e.d * 2, p * 0.5), c, ((e.ang || 0) * Math.PI) / 180);
        if (p > 70) { this.shake = Math.min(1.4, 0.4 + p / 150); }
        else this.shake = Math.max(this.shake, 0.12 + e.d * 0.015);
        if (p > 95) this.zoomPunch = 0.6;
        break;
      }
      case 'shieldhit': fx.shieldHit(e.x, e.y, col); break;
      case 'parry': fx.parry(e.x, e.y); this.shake = 0.3; break;
      case 'counterflash': fx.parry(e.x, e.y); break;
      case 'break': fx.explode(e.x, e.y, 1.2, col); this.shake = 0.8; break;
      case 'ko': fx.ko(e.x, e.y, e.side, e.color || col); this.shake = 1.6; break;
      case 'djump': if (fv) { fv._djump = true; fx.add('ring', { x: e.x, y: e.y + 0.1, z: 0.3, s0: 0.4, s1: 1.8, life: 0.3, color: '#ffffff', a0: 0.6, ax: 1 }); } break;
      case 'jump': fx.dust(e.x, e.y, 4); break;
      case 'land': if (e.hard) fx.dust(e.x, e.y, 8); break;
      case 'tech': fx.add('ring', { x: e.x, y: e.y + 0.8, z: 0.6, s0: 0.5, s1: 2, life: 0.25, color: '#7df9ff' }); break;
      case 'bounce': case 'knockdown': fx.dust(e.x, e.y, 10); break;
      case 'wallbounce': fx.dust(e.x, e.y, 8); this.shake = 0.5; break;
      case 'explode': fx.explode(e.x, e.y, e.r || 1.5, e.color || '#ff922b'); this.shake = Math.max(this.shake, 0.7); break;
      case 'blink': fx.add('glow', { x: e.x, y: e.y + 1, z: 0.6, s0: 2.5, s1: 0, life: 0.35, color: '#d0bfff' }); for (let i = 0; i < 10; i++) fx.add('spark', { x: e.x, y: e.y + 1, z: 0.6, vx: (Math.random() - 0.5) * 8, vy: (Math.random() - 0.5) * 8, s0: 0.4, s1: 0, life: 0.4, color: '#e5dbff' }); break;
      case 'reflect': fx.add('ring', { x: e.x, y: e.y, z: 0.8, s0: 0.5, s1: 2.5, life: 0.25, color: '#9be7ff' }); break;
      case 'clank': fx.add('spark', { x: e.x, y: e.y, z: 0.8, s0: 1.5, s1: 0.2, life: 0.2, color: '#ffffff' }); break;
      case 'consume': fx.sparkle(e.x, e.y, '#ffffff', 10); break;
      case 'pop': fx.add('ring', { x: e.x, y: e.y, z: 0.8, s0: 0.8, s1: 2.5, life: 0.3, color: '#9fe8ff' }); break;
      case 'slam': fx.dust(e.x, e.y, 14); fx.add('ring', { x: e.x, y: e.y + 0.2, z: 0.4, s0: 0.5, s1: 4, life: 0.35, color: '#ffd8a8' }); this.shake = 0.6; break;
      case 'hands': fx.dust(e.x, e.y, 10, 0, '#8a6aa8'); this.shake = Math.max(this.shake, 0.3); break;
      case 'geyser': this.shake = Math.max(this.shake, 0.4); break;
      case 'snare': fx.add('spark', { x: e.x, y: e.y + 0.3, z: 0.8, s0: 1.5, s1: 0.2, life: 0.25, color: '#dee2e6' }); break;
      case 'surge': if (fv) fx.sparkle(0, 9, '#ffd23f', 12); break;
      case 'rise': if (fv && view) { const f = view.fighters[e.id]; fx.dust(f.x, f.y, 4); } break;
      case 'grab': fx.add('glow', { x: e.x, y: e.y, z: 0.7, s0: 1, s1: 0.2, life: 0.15, color: '#ffffff' }); break;
      case 'charge': break;
      case 'itemspawn': fx.sparkle(e.x, e.y + 0.4, '#ffffff', 8); break;
      case 'gameover': {
        const F = view ? view.fighters : [];
        const ids = F.filter((f) => (e.team !== undefined && f.team === e.team) || f.id === e.winner).map((f) => f.id);
        this.celebrate = new Set(ids.length ? ids : [e.winner]);
        const w = this.fighters[e.winner];
        if (w) for (let i = 0; i < 3; i++) setTimeout(() => this.fx.sparkle(w.root.position.x, w.root.position.y + 2.2, '#ffd23f', 18), 500 + i * 450);
        break;
      }
    }
  }
}
