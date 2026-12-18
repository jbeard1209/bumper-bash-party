// GPU particle system: thousands of camera-facing sprites in a handful of draw calls.
import * as THREE from 'three';
import { glowTex, sparkTex, smokeTex, ringTex } from './textures.js';

const MAX = 1200;

class Layer {
  constructor(tex, blending) {
    const geo = new THREE.InstancedBufferGeometry();
    const q = new THREE.PlaneGeometry(1, 1);
    geo.index = q.index; geo.attributes.position = q.attributes.position; geo.attributes.uv = q.attributes.uv;
    this.off = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.col = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.sz = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3).setUsage(THREE.DynamicDrawUsage); // sx, sy, rot
    geo.setAttribute('off', this.off); geo.setAttribute('col', this.col); geo.setAttribute('sz', this.sz);
    geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: tex } }, transparent: true, depthWrite: false, blending,
      vertexShader: `attribute vec3 off; attribute vec4 col; attribute vec3 sz; varying vec2 vU; varying vec4 vC;
        void main(){ vU = uv; vC = col; vec3 r = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]); vec3 u = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          float c = cos(sz.z), s = sin(sz.z); vec2 p = vec2(position.x*c - position.y*s, position.x*s + position.y*c) * sz.xy;
          gl_Position = projectionMatrix * viewMatrix * vec4(off + r*p.x + u*p.y, 1.); }`,
      fragmentShader: `uniform sampler2D map; varying vec2 vU; varying vec4 vC; void main(){ vec4 t = texture2D(map, vU); gl_FragColor = vec4(vC.rgb * t.rgb, vC.a * t.a); }`,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.ps = [];
  }
}

export class FX {
  constructor(scene) {
    this.layers = {
      glow: new Layer(glowTex(), THREE.AdditiveBlending),
      spark: new Layer(sparkTex(), THREE.AdditiveBlending),
      ring: new Layer(ringTex(), THREE.AdditiveBlending),
      smoke: new Layer(smokeTex(), THREE.NormalBlending),
    };
    for (const l of Object.values(this.layers)) scene.add(l.mesh);
    this.tmp = new THREE.Color();
  }

  add(layer, o) {
    const L = this.layers[layer];
    if (L.ps.length >= MAX) L.ps.shift();
    const c = this.tmp.set(o.color || '#ffffff');
    L.ps.push({
      x: o.x, y: o.y, z: o.z || 0.6, vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0, life: o.life || 0.5, t: 0,
      s0: o.s0 ?? o.size ?? 1, s1: o.s1 ?? o.size ?? 1, a0: o.a0 ?? 1, a1: o.a1 ?? 0, r: c.r, g: c.g, b: c.b,
      grav: o.grav || 0, drag: o.drag ?? 0, rot: o.rot ?? Math.random() * 6.28, rv: o.rv || 0, stretch: o.stretch || 0, ax: o.ax || 1,
    });
  }

  update(dt) {
    for (const L of Object.values(this.layers)) {
      let n = 0;
      const ps = L.ps;
      for (let i = 0; i < ps.length; i++) {
        const p = ps[i];
        p.t += dt;
        if (p.t >= p.life) continue;
        ps[n] = p; // compact live particles in place
        p.vy -= p.grav * dt;
        const d = Math.pow(1 - p.drag, dt * 60);
        p.vx *= d; p.vy *= d; p.vz *= d;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.rv * dt;
        const k = p.t / p.life;
        const s = p.s0 + (p.s1 - p.s0) * k;
        const a = p.a0 + (p.a1 - p.a0) * k;
        L.off.array[n * 3] = p.x; L.off.array[n * 3 + 1] = p.y; L.off.array[n * 3 + 2] = p.z;
        L.col.array[n * 4] = p.r; L.col.array[n * 4 + 1] = p.g; L.col.array[n * 4 + 2] = p.b; L.col.array[n * 4 + 3] = a;
        let sx = s * p.ax, sy = s, rot = p.rot;
        if (p.stretch) { const sp = Math.hypot(p.vx, p.vy); sx = s + sp * p.stretch; rot = Math.atan2(p.vy, p.vx); }
        L.sz.array[n * 3] = sx; L.sz.array[n * 3 + 1] = sy; L.sz.array[n * 3 + 2] = rot;
        n++;
      }
      ps.length = n;
      L.mesh.geometry.instanceCount = n;
      L.off.needsUpdate = L.col.needsUpdate = L.sz.needsUpdate = true;
    }
  }

  clear() { for (const L of Object.values(this.layers)) L.ps.length = 0; }

  // ----- effect recipes -----
  hit(x, y, power, color = '#fff4c2', angle = 0) {
    const n = Math.min(26, 6 + Math.floor(power * 0.5));
    this.add('glow', { x, y, z: 0.8, size: 0, s0: 1.2 + power * 0.06, s1: 2.4 + power * 0.12, life: 0.18, color, a0: 1, a1: 0 });
    this.add('ring', { x, y, z: 0.8, s0: 0.4, s1: 2.2 + power * 0.08, life: 0.25, color, a0: 0.9 });
    this.add('spark', { x, y, z: 0.85, s0: 2 + power * 0.08, s1: 0.5, life: 0.16, color: '#ffffff', rv: 2 });
    for (let i = 0; i < n; i++) {
      const a = angle + (Math.random() - 0.5) * 2.4, sp = 6 + Math.random() * (8 + power * 0.4);
      this.add('glow', { x, y, z: 0.7 + Math.random() * 0.3, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, s0: 0.22, s1: 0.05, life: 0.25 + Math.random() * 0.25, color, drag: 0.08, stretch: 0.035, grav: 8 });
    }
  }

  shieldHit(x, y, color) {
    this.add('ring', { x, y, z: 0.9, s0: 0.5, s1: 1.8, life: 0.2, color, a0: 0.9 });
    for (let i = 0; i < 8; i++) { const a = Math.random() * 6.28; this.add('glow', { x, y, z: 0.9, vx: Math.cos(a) * 6, vy: Math.sin(a) * 6, s0: 0.2, s1: 0, life: 0.25, color, drag: 0.1, stretch: 0.03 }); }
  }

  parry(x, y) {
    this.add('ring', { x, y, z: 1, s0: 0.5, s1: 5, life: 0.4, color: '#7df9ff', a0: 1 });
    this.add('glow', { x, y, z: 1, s0: 3, s1: 6, life: 0.3, color: '#bffcff', a0: 0.9 });
    for (let i = 0; i < 20; i++) { const a = (i / 20) * 6.28; this.add('spark', { x, y, z: 1, vx: Math.cos(a) * 12, vy: Math.sin(a) * 12, s0: 0.6, s1: 0.1, life: 0.35, color: '#9ff', drag: 0.1 }); }
  }

  dust(x, y, n = 6, dir = 0, color = '#d9cbb5') {
    for (let i = 0; i < n; i++) this.add('smoke', { x: x + (Math.random() - 0.5) * 0.6, y: y + 0.15, z: 0.4 + Math.random() * 0.4, vx: (dir || (Math.random() - 0.5) * 2) * (1.5 + Math.random() * 2), vy: 0.6 + Math.random() * 1.2, s0: 0.4, s1: 1.3, life: 0.5 + Math.random() * 0.3, color, a0: 0.55, a1: 0, drag: 0.06 });
  }

  trail(x, y, color) {
    this.add('smoke', { x, y, z: 0.2, s0: 0.7, s1: 1.6, life: 0.7, color: '#e8e8e8', a0: 0.45, a1: 0, vy: 0.3 });
    this.add('glow', { x, y, z: 0.3, s0: 0.6, s1: 0.2, life: 0.35, color, a0: 0.7 });
  }

  explode(x, y, r, color = '#ff922b') {
    this.add('glow', { x, y, z: 1, s0: r * 2, s1: r * 4, life: 0.35, color: '#fff1c1' });
    this.add('ring', { x, y, z: 1, s0: r, s1: r * 4.2, life: 0.35, color });
    for (let i = 0; i < 26; i++) { const a = Math.random() * 6.28, sp = 4 + Math.random() * 10; this.add('glow', { x, y, z: 0.9, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, s0: 0.5, s1: 0.1, life: 0.4 + Math.random() * 0.3, color, drag: 0.05, grav: 6 }); }
    for (let i = 0; i < 12; i++) { const a = Math.random() * 6.28, sp = 2 + Math.random() * 4; this.add('smoke', { x, y, z: 0.5, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp + 1, s0: 1, s1: 3, life: 0.9, color: '#5a5048', a0: 0.6, drag: 0.04 }); }
  }

  ko(x, y, side, color) {
    // a giant beam shooting back toward the stage + fireworks
    const ang = side === 'l' ? 0 : side === 'r' ? Math.PI : side === 'b' ? Math.PI / 2 : -Math.PI / 2;
    for (let i = 0; i < 6; i++) this.add('glow', { x: x + Math.cos(ang) * i * 2.2, y: y + Math.sin(ang) * i * 2.2, z: 0, s0: 6 - i * 0.6, s1: 9 - i, life: 0.8, color, a0: 0.9 - i * 0.1 });
    this.add('spark', { x, y, z: 0, s0: 16, s1: 4, life: 0.5, color: '#ffffff', rot: ang });
    this.add('ring', { x, y, z: 0, s0: 2, s1: 16, life: 0.6, color });
    for (let i = 0; i < 50; i++) { const a = ang + (Math.random() - 0.5) * 1.8, sp = 10 + Math.random() * 30; this.add('glow', { x, y, z: Math.random() * 2, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, s0: 0.7, s1: 0.1, life: 0.6 + Math.random() * 0.6, color: i % 3 ? color : '#ffffff', drag: 0.04, stretch: 0.03, grav: 4 }); }
  }

  sparkle(x, y, color, n = 3) {
    for (let i = 0; i < n; i++) this.add('spark', { x: x + (Math.random() - 0.5) * 0.9, y: y + Math.random() * 1.8, z: 0.6, vy: 1, s0: 0.35, s1: 0, life: 0.5, color, rv: 3 });
  }
}
