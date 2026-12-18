// Procedural canvas textures (stone, planks, grass, glow sprites) so stages need no image files.
import * as THREE from 'three';
import { SHARED } from './gpu.js';

function canvas(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const rnd = (a, b) => a + Math.random() * (b - a);
function shade(hex, k) { const c = new THREE.Color(hex); c.offsetHSL(rnd(-0.01, 0.01), 0, k); return '#' + c.getHexString(); }

export function stoneTex(base = '#8a8f9c', mortar = '#4b4f5a', rows = 4, cols = 3) {
  return canvas(512, 512, (g, w, h) => {
    g.fillStyle = mortar; g.fillRect(0, 0, w, h);
    const rh = h / rows;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * (w / cols / 2);
      for (let c = -1; c <= cols; c++) {
        const x = c * (w / cols) + off, y = r * rh;
        const bw = w / cols - 8, bh = rh - 8;
        const grd = g.createLinearGradient(x, y, x, y + bh);
        const b = shade(base, rnd(-0.06, 0.05));
        grd.addColorStop(0, shade(b, 0.06)); grd.addColorStop(1, shade(b, -0.06));
        g.fillStyle = grd;
        roundRect(g, x + 4, y + 4, bw, bh, 10); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(x + 8, y + 6, bw - 8, 4);
        // speckles
        for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(0,0,0,${rnd(0.03, 0.1)})`; g.fillRect(x + rnd(6, bw), y + rnd(6, bh), rnd(2, 6), rnd(2, 5)); }
      }
    }
  });
}

export function plankTex(base = '#9a6a3f') {
  return canvas(512, 128, (g, w, h) => {
    g.fillStyle = shade(base, -0.15); g.fillRect(0, 0, w, h);
    const n = 4;
    for (let i = 0; i < n; i++) {
      const y = (i * h) / n;
      const grd = g.createLinearGradient(0, y, 0, y + h / n);
      const b = shade(base, rnd(-0.05, 0.05));
      grd.addColorStop(0, shade(b, 0.08)); grd.addColorStop(1, shade(b, -0.06));
      g.fillStyle = grd; g.fillRect(0, y + 2, w, h / n - 4);
      for (let k = 0; k < 14; k++) { g.strokeStyle = `rgba(60,30,10,${rnd(0.05, 0.18)})`; g.lineWidth = 1.5; g.beginPath(); const yy = y + rnd(4, h / n - 4); g.moveTo(0, yy); g.bezierCurveTo(w * 0.3, yy + rnd(-3, 3), w * 0.6, yy + rnd(-3, 3), w, yy + rnd(-2, 2)); g.stroke(); }
      for (const x of [rnd(30, 80), rnd(w - 80, w - 30)]) { g.fillStyle = '#4a3020'; g.beginPath(); g.arc(x, y + h / n / 2, 4, 0, 7); g.fill(); }
    }
  });
}

export function grassTex(a = '#6cc04a', b = '#3f8f2f') {
  return canvas(256, 256, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, 0, h); grd.addColorStop(0, a); grd.addColorStop(1, b);
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,200' : '20,60,10'},${rnd(0.04, 0.12)})`; g.fillRect(rnd(0, w), rnd(0, h), rnd(1, 3), rnd(3, 8)); }
  });
}

export function noiseTex(base, amount = 0.12, size = 256) {
  return canvas(size, size, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < size * 6; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${rnd(0.02, amount)})`; const s = rnd(2, 10); g.fillRect(rnd(0, w), rnd(0, h), s, s); }
  });
}

export function gridTex(bg = '#2b3d66', line = '#7fb2ff') {
  return canvas(256, 256, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.strokeStyle = line; g.globalAlpha = 0.5; g.lineWidth = 4; g.strokeRect(0, 0, w, h);
    g.globalAlpha = 0.18; g.lineWidth = 2;
    for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(i * w / 4, 0); g.lineTo(i * w / 4, h); g.moveTo(0, i * h / 4); g.lineTo(w, i * h / 4); g.stroke(); }
  });
}

let glow = null;
export function glowTex() {
  if (glow) return glow;
  glow = canvas(128, 128, (g, w) => {
    const grd = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.25, 'rgba(255,255,255,0.6)'); grd.addColorStop(0.6, 'rgba(255,255,255,0.12)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, w, w);
  });
  glow.colorSpace = THREE.NoColorSpace;
  SHARED.add(glow);
  return glow;
}

let spark = null;
export function sparkTex() {
  if (spark) return spark;
  spark = canvas(128, 128, (g, w) => {
    g.translate(w / 2, w / 2);
    const grd = g.createRadialGradient(0, 0, 0, 0, 0, w / 2);
    grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.15, 'rgba(255,255,255,0.8)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    for (let i = 0; i < 4; i++) { g.rotate(Math.PI / 4); g.beginPath(); g.ellipse(0, 0, w / 2, w / 14, 0, 0, Math.PI * 2); g.fill(); }
  });
  spark.colorSpace = THREE.NoColorSpace;
  SHARED.add(spark);
  return spark;
}

let ring = null;
export function ringTex() {
  if (ring) return ring;
  ring = canvas(256, 256, (g, w) => {
    const grd = g.createRadialGradient(w / 2, w / 2, w * 0.3, w / 2, w / 2, w / 2);
    grd.addColorStop(0, 'rgba(255,255,255,0)'); grd.addColorStop(0.7, 'rgba(255,255,255,0.9)'); grd.addColorStop(0.85, 'rgba(255,255,255,0.4)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, w, w);
  });
  ring.colorSpace = THREE.NoColorSpace;
  SHARED.add(ring);
  return ring;
}

let smoke = null;
export function smokeTex() {
  if (smoke) return smoke;
  smoke = canvas(128, 128, (g, w) => {
    for (let i = 0; i < 7; i++) {
      const x = w / 2 + rnd(-18, 18), y = w / 2 + rnd(-18, 18), r = rnd(22, 40);
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, 'rgba(255,255,255,0.5)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd; g.fillRect(0, 0, w, w);
    }
  });
  smoke.colorSpace = THREE.NoColorSpace;
  SHARED.add(smoke);
  return smoke;
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
