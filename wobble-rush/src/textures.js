// Procedural textures drawn on canvases: tiles, hazard stripes, checkers, arrows,
// doors, beach balls, soft dots and a ripple normal map for the goo.
import * as THREE from 'three';

const cache = new Map();
function canvasTex(key, size, draw, { repeat = true, srgb = true } = {}) {
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); draw(g, size);
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  cache.set(key, t); return t;
}
function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }

// soft rounded tiles, grayscale so vertex colors tint them
export const tileTex = () => canvasTex('tile', 256, (g, s) => {
  g.fillStyle = '#d9d9d9'; g.fillRect(0, 0, s, s);
  const grad = g.createLinearGradient(0, 0, 0, s); grad.addColorStop(0, '#ffffff'); grad.addColorStop(1, '#f1f1f1');
  g.fillStyle = grad; rr(g, 6, 6, s - 12, s - 12, 34); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.9)'; rr(g, 22, 18, s - 90, 16, 8); g.fill();
});
export const stripeTex = (a = '#ff3d6e', b = '#ffffff') => canvasTex('stripe' + a + b, 256, (g, s) => {
  g.fillStyle = b; g.fillRect(0, 0, s, s); g.fillStyle = a;
  for (let i = -2; i < 4; i++) { g.beginPath(); g.moveTo(i * 128, 0); g.lineTo(i * 128 + 64, 0); g.lineTo(i * 128 + 64 + s, s); g.lineTo(i * 128 + s, s); g.fill(); }
});
export const checkerTex = () => canvasTex('checker', 256, (g, s) => {
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { g.fillStyle = (x + y) % 2 ? '#2b2b3a' : '#ffffff'; g.fillRect(x * 64, y * 64, 64, 64); }
});
export const arrowTex = () => canvasTex('arrow', 256, (g, s) => {
  g.fillStyle = '#cfcfcf'; g.fillRect(0, 0, s, s);
  g.fillStyle = '#ffffff';
  for (let k = 0; k < 2; k++) { const y = k * 128 + 30; g.beginPath(); g.moveTo(40, y + 70); g.lineTo(128, y); g.lineTo(216, y + 70); g.lineTo(186, y + 92); g.lineTo(128, y + 46); g.lineTo(70, y + 92); g.fill(); }
});
export const pieTex = (n = 12) => canvasTex('pie' + n, 512, (g, s) => {
  const c = s / 2;
  for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? '#e6e6e6' : '#ffffff'; g.beginPath(); g.moveTo(c, c); g.arc(c, c, c, (i / n) * Math.PI * 2, ((i + 1) / n) * Math.PI * 2); g.fill(); }
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(c, c, c * 0.16, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.08)'; g.lineWidth = 10; g.beginPath(); g.arc(c, c, c * 0.97, 0, Math.PI * 2); g.stroke();
}, { repeat: false });
export const ringTex = () => canvasTex('rings', 512, (g, s) => {
  const c = s / 2;
  for (let i = 8; i > 0; i--) { g.fillStyle = i % 2 ? '#ffffff' : '#e8e8e8'; g.beginPath(); g.arc(c, c, (c * i) / 8, 0, Math.PI * 2); g.fill(); }
}, { repeat: false });
export const doorTex = () => canvasTex('door', 256, (g, s) => {
  g.fillStyle = '#e9e9e9'; g.fillRect(0, 0, s, s);
  g.fillStyle = '#ffffff'; rr(g, 26, 20, s - 52, s - 40, 22); g.fill();
  g.fillStyle = '#dcdcdc'; rr(g, 52, 44, s - 104, 70, 14); g.fill(); rr(g, 52, 136, s - 104, 82, 14); g.fill();
  g.fillStyle = '#9a9a9a'; g.beginPath(); g.arc(s - 64, 130, 10, 0, 7); g.fill();
}, { repeat: false });
export const doorXTex = () => canvasTex('doorX', 256, (g, s) => {
  g.drawImage(doorTex().image, 0, 0);
  g.strokeStyle = '#ff3355'; g.lineWidth = 30; g.lineCap = 'round';
  g.beginPath(); g.moveTo(70, 70); g.lineTo(s - 70, s - 70); g.moveTo(s - 70, 70); g.lineTo(70, s - 70); g.stroke();
}, { repeat: false });
export const ballTex = () => canvasTex('ball', 256, (g, s) => {
  const cols = ['#ff4d6d', '#ffffff', '#ffd23f', '#ffffff', '#3a86ff', '#ffffff'];
  cols.forEach((c, i) => { g.fillStyle = c; g.fillRect((i * s) / 6, 0, s / 6 + 1, s); });
}, { repeat: false });
export const dotTex = () => canvasTex('dot', 64, (g, s) => {
  const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, s, s);
}, { repeat: false, srgb: false });
export const shadowTex = () => canvasTex('blob', 128, (g, s) => {
  const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, s, s);
}, { repeat: false, srgb: false });
export const starTex = () => canvasTex('star', 128, (g, s) => {
  g.fillStyle = '#e8e8e8'; g.fillRect(0, 0, s, s);
  g.fillStyle = '#ffffff'; g.beginPath();
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 22 : 48; g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r); }
  g.fill();
});
// a tileable bumpy normal map for the goo sea
export const rippleNormal = () => canvasTex('ripple', 256, (g, s) => {
  const h = new Float32Array(s * s);
  const waves = []; for (let i = 0; i < 9; i++) waves.push([1 + Math.floor(Math.random() * 4), Math.floor(Math.random() * 5) - 2, Math.random() * 6.28, 0.6 + Math.random()]);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    let v = 0; for (const [kx, ky, ph, a] of waves) v += a * Math.sin(((kx * x + ky * y) / s) * Math.PI * 2 + ph);
    h[y * s + x] = v;
  }
  const img = g.createImageData(s, s);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const dx = h[y * s + ((x + 1) % s)] - h[y * s + ((x - 1 + s) % s)], dy = h[((y + 1) % s) * s + x] - h[((y - 1 + s) % s) * s + x];
    const nx = -dx * 0.6, ny = -dy * 0.6, nz = 1, l = Math.hypot(nx, ny, nz), i = (y * s + x) * 4;
    img.data[i] = (nx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (ny / l * 0.5 + 0.5) * 255; img.data[i + 2] = (nz / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
}, { srgb: false });
export function textLabel(text, { color = '#fff', stroke = '#2b1d4a', size = 64, w = 512, h = 128, font = '900' } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.font = `${font} ${size}px "Baloo 2", "Nunito", ui-rounded, "Arial Rounded MT Bold", system-ui, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineJoin = 'round'; g.lineWidth = size * 0.22; g.strokeStyle = stroke; g.strokeText(text, w / 2, h / 2 + 4);
  g.fillStyle = color; g.fillText(text, w / 2, h / 2 + 4);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
