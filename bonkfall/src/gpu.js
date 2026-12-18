// GPU memory bookkeeping. three.js keeps geometries, materials and textures on the GPU until
// dispose() is called, so a renderer that just removes objects from the scene leaks video memory
// every match. Safari slows down (and eventually drops the WebGL context) as that piles up.
// Assets loaded once and reused (glTF models, kit props, cached sprite textures) are marked
// shared and never disposed; everything built per match is.
export const SHARED = new WeakSet();

export function markShared(root) {
  root.traverse((o) => {
    if (o.geometry) SHARED.add(o.geometry);
    for (const m of [].concat(o.material || [])) {
      SHARED.add(m);
      for (const v of Object.values(m)) if (v && v.isTexture) SHARED.add(v);
    }
  });
}

function disposeMaterial(m) {
  if (!m || SHARED.has(m)) return;
  for (const v of Object.values(m)) if (v && v.isTexture && !SHARED.has(v)) v.dispose();
  if (m.uniforms) for (const u of Object.values(m.uniforms)) if (u && u.value && u.value.isTexture && !SHARED.has(u.value)) u.value.dispose();
  m.dispose();
}

// materials: false keeps materials (and so their compiled shader programs) alive. Use it for
// short-lived objects such as projectiles, so the next one doesn't recompile a shader mid-fight.
export function disposeDeep(root, { materials = true } = {}) {
  if (!root) return;
  root.traverse((o) => {
    if (o.isLight && o.dispose) o.dispose(); // frees a shadow-casting light's shadow map
    if (o.isSkinnedMesh && o.skeleton) o.skeleton.dispose(); // each fighter's bone texture
    if (o.geometry && !o.isSprite && !SHARED.has(o.geometry)) o.geometry.dispose(); // sprites share one geometry
    if (materials) for (const m of [].concat(o.material || [])) disposeMaterial(m);
  });
}
