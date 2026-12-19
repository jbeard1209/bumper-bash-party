// "Record yourself": a short voice taunt (microphone) and a victory dance (webcam pose tracking).
// Everything stays on this computer: recordings are kept in the browser's local storage only.
import * as THREE from 'three';

const MP_VER = '1.4.0';
const MP_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VER}`;
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

// the joints we keep from MediaPipe's 33 landmarks
export const JOINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
const J = Object.fromEntries(JOINTS.map((id, i) => [id, i]));
const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];

const taunts = [];
const poses = [];
const load = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const save = (k, v) => { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } };
for (let i = 0; i < 4; i++) {
  const t = load(`bbp-taunt-${i}`);
  if (t) taunts[i] = t;
  const p = load(`bbp-pose-${i}`);
  if (p) { try { poses[i] = JSON.parse(p); } catch (e) { /* ignore broken data */ } }
}

export const hasTaunt = (i) => !!taunts[i];
export const hasPose = (i) => !!(poses[i] && poses[i].length);
export const getPose = (i) => poses[i];

let tauntAudio = null;
let lastTaunt = 0;
export function playTaunt(i) {
  if (!taunts[i] || performance.now() - lastTaunt < 2500) return;
  lastTaunt = performance.now();
  try {
    if (tauntAudio) tauntAudio.pause();
    tauntAudio = new Audio(taunts[i]);
    tauntAudio.volume = 0.9;
    tauntAudio.play().catch(() => {});
  } catch (e) { /* audio blocked */ }
}

// ---------------------------------------------------------------- voice taunt
export async function recordTaunt(i, onStatus, seconds = 2.5) {
  if (!navigator.mediaDevices || !window.MediaRecorder) throw new Error('This browser can\'t record audio.');
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const rec = new MediaRecorder(stream);
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const done = new Promise((res) => { rec.onstop = res; });
  rec.start();
  const t0 = performance.now();
  const timer = setInterval(() => onStatus && onStatus(`🔴 Recording… ${Math.max(0, seconds - (performance.now() - t0) / 1000).toFixed(1)}s`), 100);
  await new Promise((r) => setTimeout(r, seconds * 1000));
  rec.stop();
  await done;
  clearInterval(timer);
  stream.getTracks().forEach((t) => t.stop());
  const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
  const url = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
  taunts[i] = url;
  save(`bbp-taunt-${i}`, url);
  return url;
}
export function clearTaunt(i) { taunts[i] = null; try { localStorage.removeItem(`bbp-taunt-${i}`); } catch (e) { /* ignore */ } }

// ---------------------------------------------------------------- webcam dance
let landmarker = null;
async function getLandmarker() {
  if (landmarker) return landmarker;
  if (navigator.onLine === false) throw new Error('recording a dance needs internet (it downloads the pose tracker). Voice taunts and everything else work offline');
  const vision = await import(/* @vite-ignore */ `${MP_URL}/vision_bundle.mjs`);
  const fileset = await vision.FilesetResolver.forVisionTasks(`${MP_URL}/wasm`);
  landmarker = await vision.PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' },
    runningMode: 'VIDEO', numPoses: 1,
  });
  return landmarker;
}

// shows the webcam in `video`, counts down, then records `seconds` of movement
export async function recordPose(i, video, onStatus, seconds = 3) {
  onStatus('Loading the body tracker… (first time takes a few seconds)');
  const lm = await getLandmarker();
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false });
  video.srcObject = stream;
  video.muted = true; video.playsInline = true;
  await video.play();
  const frames = [];
  try {
    for (let n = 3; n > 0; n--) { onStatus(`Step back so your whole body fits… ${n}`); await new Promise((r) => setTimeout(r, 1000)); }
    onStatus('💃 DANCE!');
    const t0 = performance.now();
    let lastT = -1;
    while (performance.now() - t0 < seconds * 1000) {
      await new Promise((r) => requestAnimationFrame(r));
      const now = performance.now();
      if (now - lastT < 66) continue; // ~15 frames a second
      lastT = now;
      const res = lm.detectForVideo(video, now);
      const w = res.worldLandmarks && res.worldLandmarks[0];
      if (w) frames.push(JOINTS.map((id) => [+(-w[id].x).toFixed(3), +(-w[id].y).toFixed(3), +(-w[id].z).toFixed(3)]));
      onStatus(`💃 DANCE! ${((seconds * 1000 - (now - t0)) / 1000).toFixed(1)}s ${w ? '' : '(can\'t see you!)'}`);
    }
  } finally {
    stream.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  }
  if (frames.length < 8) throw new Error('Couldn\'t see your body well enough. Try more light and step back.');
  poses[i] = frames;
  save(`bbp-pose-${i}`, JSON.stringify(frames));
  return frames;
}
export function clearPose(i) { poses[i] = null; try { localStorage.removeItem(`bbp-pose-${i}`); } catch (e) { /* ignore */ } }

// ---------------------------------------------------------------- the puppet that replays a dance
const unitBone = new THREE.CylinderGeometry(1, 1, 1, 10).translate(0, 0.5, 0);
const ball = new THREE.SphereGeometry(1, 16, 12);
const UP = new THREE.Vector3(0, 1, 0);
export class Puppet {
  constructor(frames, color, { glow = false } = {}) {
    this.frames = frames;
    this.group = new THREE.Group();
    const mat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, clearcoat: 1, emissive: glow ? color : 0x000000, emissiveIntensity: glow ? 0.8 : 0, transparent: glow, opacity: glow ? 0.9 : 1 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xffd6b0, roughness: 0.5, emissive: glow ? 0x664422 : 0x000000 });
    this.bones = BONES.map(([a, b]) => { const m = new THREE.Mesh(unitBone, mat); m.castShadow = true; this.group.add(m); return { a: J[a], b: J[b], m, r: a === 23 && b === 24 ? 0.13 : 0.075 }; });
    this.joints = [11, 12, 13, 14, 23, 24, 25, 26, 15, 16, 27, 28].map((id) => { const m = new THREE.Mesh(ball, id === 15 || id === 16 ? skin : mat); this.group.add(m); return { j: J[id], m, r: id === 15 || id === 16 ? 0.07 : 0.08 }; });
    this.head = new THREE.Mesh(ball, skin); this.head.scale.setScalar(0.13); this.group.add(this.head);
    this.helmet = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), mat); this.head.add(this.helmet); this.helmet.scale.setScalar(1.1); this.helmet.rotation.x = -0.3;
    this.t = 0;
    this.tmp = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  }
  update(dt) {
    this.t += Math.max(0, dt || 0);
    const f = this.frames;
    const u = Math.max(0, (this.t * 15) % f.length);
    const i0 = Math.floor(u), i1 = (i0 + 1) % f.length, a = u - i0;
    const P = (j) => { const p = f[i0][j], q = f[i1][j]; return [p[0] + (q[0] - p[0]) * a, p[1] + (q[1] - p[1]) * a, p[2] + (q[2] - p[2]) * a]; };
    // stand the puppet on the floor
    let minY = 1e9; for (const j of [J[27], J[28]]) minY = Math.min(minY, P(j)[1]);
    const lift = -minY;
    const pt = (j, v) => { const p = P(j); return v.set(p[0], p[1] + lift, p[2]); };
    for (const b of this.bones) {
      const A = pt(b.a, this.tmp[0]), B = pt(b.b, this.tmp[1]);
      const d = this.tmp[2].subVectors(B, A);
      const len = d.length() || 0.001;
      b.m.position.copy(A);
      b.m.quaternion.setFromUnitVectors(UP, d.divideScalar(len));
      b.m.scale.set(b.r, len, b.r);
    }
    for (const jt of this.joints) { pt(jt.j, jt.m.position); jt.m.scale.setScalar(jt.r); }
    const nose = pt(J[0], this.tmp[0]);
    const sh = pt(J[11], this.tmp[1]).add(pt(J[12], this.tmp[2])).multiplyScalar(0.5);
    this.head.position.copy(sh).lerp(nose, 0.75).add(new THREE.Vector3(0, 0.06, 0));
  }
  dispose() { this.group.traverse((o) => { if (o.material && o.material.dispose) o.material.dispose(); }); }
}

// a little 3D podium view for menus and result screens
let podium = null;
export function showPodium(container, frames, color) {
  if (!podium) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x6650a0, 1.6));
    const d = new THREE.DirectionalLight(0xffffff, 2.2); d.position.set(1, 3, 2); scene.add(d);
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.8, 0.3, 32), new THREE.MeshPhysicalMaterial({ color: 0xffd43b, metalness: 0.8, roughness: 0.2, clearcoat: 1 }));
    ped.position.y = -0.15; scene.add(ped);
    const cam = new THREE.PerspectiveCamera(35, 1, 0.1, 20);
    cam.position.set(0, 1.1, 4.2); cam.lookAt(0, 0.85, 0);
    podium = { renderer, scene, cam, puppet: null, raf: 0 };
  }
  const p = podium;
  if (p.puppet) { p.scene.remove(p.puppet.group); p.puppet.dispose(); }
  p.puppet = new Puppet(frames, color);
  p.scene.add(p.puppet.group);
  const size = 220;
  p.renderer.setSize(size, size);
  container.innerHTML = '';
  container.appendChild(p.renderer.domElement);
  cancelAnimationFrame(p.raf);
  let last = performance.now();
  const loop = (now) => {
    if (!p.renderer.domElement.isConnected) return;
    p.raf = requestAnimationFrame(loop);
    p.puppet.update(Math.min(0.05, (now - last) / 1000)); last = now;
    p.puppet.group.rotation.y = Math.sin(now / 1500) * 0.5;
    p.renderer.render(p.scene, p.cam);
  };
  p.raf = requestAnimationFrame(loop);
}
