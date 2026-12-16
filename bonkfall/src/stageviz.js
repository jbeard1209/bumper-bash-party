// Builds the 3D look of each stage: sky, lighting, platforms and scenery from the CC0 KayKit packs.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { loadKit } from './assets.js';
import { stoneTex, plankTex, grassTex, noiseTex, gridTex, glowTex } from './textures.js';

const THEMES = {
  castle: { kit: 'medieval', fog: ['#a9d4ff', 0.003], sun: ['#fff0d0', 3.6], hemi: ['#cfe6ff', '#5a6a3a', 0.7], exposure: 0.95, bloom: 0.12 },
  isles: { kit: 'medieval', fog: ['#b8e0ff', 0.003], sun: ['#fff4dc', 3.4], hemi: ['#d6ecff', '#6a7f4a', 0.75], exposure: 0.95, bloom: 0.12 },
  graves: { kit: 'halloween', fog: ['#2a1a4a', 0.022], sun: ['#9fb4ff', 1.5], hemi: ['#5a4a9a', '#1a1020', 0.75], exposure: 1.1, bloom: 0.8 },
  forge: { kit: 'dungeon', fog: ['#1e0c08', 0.012], sun: ['#ffd2a6', 1.6], hemi: ['#ffb27a', '#2a1208', 0.55], exposure: 1.0, bloom: 0.45 },
  mars: { kit: 'space', fog: ['#d08a6a', 0.009], sun: ['#ffd8b0', 2.8], hemi: ['#ffc8a8', '#5a2a1a', 0.9], exposure: 0.95, bloom: 0.18 },
  grid: { kit: 'proto', fog: ['#22385f', 0.009], sun: ['#fff6e8', 2.0], hemi: ['#bcd2ff', '#2a3550', 0.6], exposure: 0.95, bloom: 0.15 },
};

function skyDome(colors, sunDir, night) {
  const geo = new THREE.SphereGeometry(400, 48, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color(colors[0]) }, mid: { value: new THREE.Color(colors[1]) }, bot: { value: new THREE.Color(colors[2]) },
      sun: { value: new THREE.Vector3(...sunDir).normalize() }, night: { value: night ? 1 : 0 }, time: { value: 0 },
    },
    vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
    fragmentShader: `uniform vec3 top, mid, bot, sun; uniform float night, time; varying vec3 vP;
      float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.164)))*43758.5453); }
      void main(){
        float y = vP.y;
        vec3 c = y > 0.05 ? mix(mid, top, smoothstep(0.05, 0.6, y)) : mix(bot, mid, smoothstep(-0.25, 0.05, y));
        float s = max(dot(vP, sun), 0.);
        c += vec3(1.,0.9,0.7) * (pow(s, 600.) * 6. + pow(s, 12.) * 0.25) * (1. - night * 0.6);
        if (night > 0.5) { vec3 q = floor(vP * 220.); float st = step(0.997, h(q)); c += st * vec3(0.9,0.9,1.) * smoothstep(0.0, 0.3, y) * (0.6 + 0.4*sin(time*2. + h(q)*40.)); }
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = -10;
  return m;
}

const box = (w, h, d, r = 0.12, seg = 3) => new RoundedBoxGeometry(w, h, d, seg, r);
function texMat(tex, rx, ry, opts = {}) {
  const t = tex.clone(); t.needsUpdate = true; t.repeat.set(rx, ry);
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.85, metalness: 0, ...opts });
}

export async function buildStage(stage, scene) {
  const th = THEMES[stage.theme];
  const g = new THREE.Group();
  const kit = await loadKit(th.kit);
  const kitMed = stage.theme === 'castle' || stage.theme === 'isles' ? kit : null;
  const place = (k, name, x, y, z, s = 1, ry = 0, parent = g) => { const o = k(name); o.position.set(x, y, z); o.scale.setScalar(s); o.rotation.y = ry; parent.add(o); return o; };
  const updaters = [];
  const lights = [];
  // alternate layouts reuse a theme's scenery; on-stage props only go where there is a platform under them
  const onPlat = (x, y) => stage.plats.some((p) => !p.move && Math.abs(p.y - y) < 0.35 && x > p.x0 + 0.3 && x < p.x1 - 0.3);
  const prop = (k, name, x, y, z, s = 1, ry = 0) => (!stage.alt || onPlat(x, y) ? place(k, name, x, y, z, s, ry) : null);

  // sky, fog, lights
  const sky = skyDome(stage.sky, stage.sun, stage.night);
  g.add(sky);
  updaters.push((t) => { sky.material.uniforms.time.value = t; });
  scene.fog = new THREE.FogExp2(th.fog[0], th.fog[1]);
  const hemi = new THREE.HemisphereLight(th.hemi[0], th.hemi[1], th.hemi[2]);
  g.add(hemi);
  const sun = new THREE.DirectionalLight(th.sun[0], th.sun[1]);
  sun.position.set(stage.sun[0] * 30, Math.abs(stage.sun[1]) * 30 + 8, Math.abs(stage.sun[2]) * 30 + 12);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = -16; sc.right = 16; sc.top = 14; sc.bottom = -10; sc.near = 1; sc.far = 90;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.shadow.radius = 3;
  g.add(sun); g.add(sun.target);
  const rim = new THREE.DirectionalLight(stage.night ? '#8f7bff' : '#bfe3ff', stage.night ? 1.4 : 0.9);
  rim.position.set(-8, 6, -14); g.add(rim);

  // ----- platform visuals -----
  const platObjs = [];
  const T = stage.theme;
  const stone = T === 'graves' ? stoneTex('#6c6680', '#2f2a3d') : T === 'forge' ? stoneTex('#6e5a50', '#2a1e1a', 5, 3) : T === 'mars' ? noiseTex('#b0573c', 0.14) : stoneTex('#9aa0aa', '#555a66');
  const topTex = T === 'graves' ? grassTex('#4e5a3a', '#2c3322') : T === 'forge' ? stoneTex('#8c7a6c', '#3a2c24', 2, 2) : T === 'mars' ? gridTex('#6d717a', '#ffd23f') : grassTex();
  for (const p of stage.plats) {
    const w = p.x1 - p.x0, cx = (p.x0 + p.x1) / 2;
    const grp = new THREE.Group();
    grp.position.set(cx, p.y, 0);
    if (T === 'grid') {
      if (p.solid) {
        const n = Math.round(w / 4);
        for (let i = 0; i < n; i++) place(kit, i % 2 ? 'Cube_Prototype_Large_B' : 'Cube_Prototype_Large_A', -w / 2 + 2 + i * 4, -4, 0, 1, 0, grp);
        const rim = new THREE.Mesh(box(w + 0.2, 0.25, 4.2, 0.08), new THREE.MeshStandardMaterial({ color: '#ffb547', roughness: 0.5 }));
        rim.position.y = -0.1; rim.receiveShadow = true; grp.add(rim);
      }
    } else if (p.solid) {
      const h = Math.min(p.h, 4.5);
      const body = new THREE.Mesh(box(w, h, 4, 0.25), texMat(stone, w / 3.2, h / 3.2));
      body.position.y = -h / 2; body.receiveShadow = true; body.castShadow = true; grp.add(body);
      const top = new THREE.Mesh(box(w + 0.3, 0.42, 4.3, 0.18), texMat(topTex, w / 4, 1, T === 'mars' ? { roughness: 0.5, metalness: 0.5 } : {}));
      top.position.y = -0.18; top.receiveShadow = true; grp.add(top);
      if (p.crypt) { // stone pillars holding the tomb lid
        for (const sx of [-1.4, 1.4]) { const c = place(kit, 'pillar', sx, -4.6, -1.3, 0.72, 0, grp); c.scale.y = 0.95; }
      } else if (T !== 'forge' && h >= 3) {
        // rocky underside so it reads as a floating island / cliff
        const under = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w * 0.42, 1.6), Math.max(4, w * 0.45), 7, 3), texMat(noiseTex(T === 'mars' ? '#7a3424' : T === 'graves' ? '#3a3046' : '#6b5d4f', 0.2), 3, 2));
        under.rotation.x = Math.PI; under.scale.z = 0.55; under.position.y = -h - Math.max(4, w * 0.45) / 2 + 0.3; grp.add(under);
        const v = under.geometry.attributes.position;
        for (let i = 0; i < v.count; i++) { const s = 1 + (Math.random() - 0.5) * 0.25; v.setX(i, v.getX(i) * s); v.setZ(i, v.getZ(i) * s); }
        under.geometry.computeVertexNormals();
      }
      if (T === 'forge') { // dungeon floor tiles on top
        for (let x = -w / 2 + 1.44; x < w / 2; x += 2.88) place(kit, 'floor_tile_large', x, 0.0, 0, 0.72, 0, grp);
        top.visible = false;
      }
    } else {
      // soft platforms
      let mesh;
      if (T === 'isles') {
        mesh = place(kitMed, 'cloud_big', 0, -0.95, 0, 1, 0, grp);
        mesh.scale.set(w / 3.4, 0.6, 0.9);
      } else if (T === 'mars') {
        if (p.move) { mesh = place(kit, 'landingpad_small', 0, -0.62, 0, w / 2, 0, grp); mesh.scale.y = 1.2; }
        else { mesh = new THREE.Mesh(box(w, 0.3, 2.2, 0.06), texMat(gridTex('#4a4f5a', '#ffb347'), w / 2, 1, { metalness: 0.6, roughness: 0.4 })); mesh.position.y = -0.15; grp.add(mesh); }
      } else if (T === 'grid') {
        mesh = place(kit, 'Primitive_Beam', 0, -1, 0, 1, 0, grp); mesh.scale.x = w / 4;
      } else {
        mesh = new THREE.Mesh(box(w, 0.32, 2.4, 0.08), texMat(plankTex(T === 'graves' ? '#5c4636' : '#a8743f'), w / 3, 1));
        mesh.position.y = -0.16; mesh.castShadow = true; mesh.receiveShadow = true; grp.add(mesh);
        // little support beams
        for (const sx of [-w / 2 + 0.4, w / 2 - 0.4]) {
          const b = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.5, 2.2), new THREE.MeshStandardMaterial({ color: T === 'graves' ? '#3a2a20' : '#6b4524', roughness: 0.9 }));
          b.position.set(sx, -0.5, 0); grp.add(b);
        }
        if (T === 'forge') for (const sx of [-w / 2 + 0.3, w / 2 - 0.3]) { const ch = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 14, 5), new THREE.MeshStandardMaterial({ color: '#444', metalness: 0.8, roughness: 0.4 })); ch.position.set(sx, 7, -0.6); grp.add(ch); }
      }
    }
    g.add(grp);
    platObjs.push(grp);
  }

  // ----- scenery per theme -----
  if (T === 'castle' || T === 'isles') {
    const K = kit;
    // distant diorama on hex tiles
    const far = new THREE.Group(); far.position.set(0, T === 'isles' ? -14 : -7, -55); g.add(far);
    const S = 6;
    const tiles = [];
    for (let q = -6; q <= 6; q++) for (let r = 0; r < 4; r++) { const x = (q * 1.73 + (r % 2) * 0.865) * S * 1.0, z = -r * 1.5 * S; tiles.push([x, z]); }
    for (const [x, z] of tiles) place(K, 'hex_grass', x, 0, z, S, Math.PI / 6, far);
    const bld = T === 'castle'
      ? [['building_castle_blue', 0, -6, 1.3], ['building_tower_A_blue', -14, -4, 1], ['building_tower_B_red', 14, -4, 1], ['building_church_green', -26, -12, 1], ['building_windmill_yellow', 30, -10, 1], ['building_home_A_red', -8, 6, 1], ['building_home_B_blue', 9, 6, 1], ['building_tavern_red', 20, 3, 1], ['building_market_yellow', -20, 2, 1], ['building_well_blue', 3, 8, 1], ['trees_A_large', -34, 4, 1], ['trees_B_large', 36, 6, 1], ['trees_A_medium', -4, 14, 1], ['trees_B_medium', 26, 14, 1], ['mountain_A_grass_trees', -40, -24, 1.4], ['mountain_C_grass_trees', 42, -22, 1.5], ['mountain_B_grass', 0, -28, 1.6], ['hills_A_trees', -24, -20, 1], ['hills_C_trees', 22, -22, 1]]
      : [['building_windmill_yellow', -10, -4, 1.2], ['building_watermill_green', 12, -2, 1], ['building_home_A_red', 2, 2, 1], ['trees_A_large', -24, 0, 1], ['trees_B_large', 26, 2, 1], ['hills_B_trees', -30, -14, 1.2], ['mountain_A_grass_trees', 34, -18, 1.4]];
    for (const [n, x, z, s] of bld) place(K, n, x, 0, z, S * s, Math.random() * 0.6 - 0.3, far);
    // clouds
    for (let i = 0; i < 12; i++) {
      const c = place(K, i % 2 ? 'cloud_big' : 'cloud_small', -70 + i * 13 + Math.random() * 6, 10 + Math.random() * 14, -30 - Math.random() * 40, 2.2 + Math.random() * 1.5);
      c.traverse((o) => { if (o.isMesh) o.castShadow = false; });
      const sp = 0.3 + Math.random() * 0.4;
      updaters.push((t, dt) => { c.position.x += sp * dt; if (c.position.x > 90) c.position.x = -90; });
    }
    if (T === 'castle') {
      // castle wall details on the main platform
      const P = stage.plats[0];
      for (let x = P.x0 + 1; x <= P.x1 - 0.9; x += 2.0) place(K, 'wall_straight', x, 0, -1.75, 1.0).scale.set(1, 0.55, 1);
      place(K, 'building_tower_A_blue', P.x0 + 0.6, 0, -1.8, 1.8);
      place(K, 'building_tower_B_red', P.x1 - 0.6, 0, -1.8, 1.6);
      if (stage.alt) {
        // second keep across the pit, plus props on both towers
        const Q = stage.plats[1];
        for (let x = Q.x0 + 1; x <= Q.x1 - 0.9; x += 2.0) place(K, 'wall_straight', x, 0, -1.75, 1.0).scale.set(1, 0.55, 1);
        place(K, 'building_tower_A_blue', Q.x1 - 0.6, 0, -1.8, 1.8);
        place(K, 'flag_red', P.x1 - 1.2, 0.55, -1.6, 4); place(K, 'flag_blue', Q.x0 + 1.2, 0.55, -1.6, 4);
        place(K, 'barrel', -10.2, 0, 1.3, 3.5); place(K, 'crate_A_big', 10.2, 0, 1.2, 3.5); place(K, 'sack', -6.0, 0, 1.5, 3.5); place(K, 'weaponrack', 7.0, 0, -1.2, 4);
        // drawbridge chains from each tower to the bridge
        const chainMat = new THREE.MeshStandardMaterial({ color: '#3b3b44', metalness: 0.8, roughness: 0.4 });
        const B = stage.plats[2], links = [];
        for (const sx of [-1, 1]) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1, 6), chainMat); g.add(c); links.push([c, sx]); }
        updaters.push(() => {
          const o = platObjs[2]; if (!o) return;
          for (const [c, sx] of links) {
            const ax = sx * (B.x1 - B.x0) / 2 + o.position.x, ay = o.position.y, tx = sx * 5.4, ty = 5.2;
            const dx = tx - ax, dy = ty - ay, len = Math.hypot(dx, dy);
            c.position.set((ax + tx) / 2, (ay + ty) / 2, -0.9); c.scale.y = len; c.rotation.z = Math.atan2(dx, dy) * -1;
          }
        });
      } else {
        place(K, 'flag_red', -4.3, 0.55, -1.6, 4); place(K, 'flag_blue', 4.3, 0.55, -1.6, 4);
        place(K, 'barrel', -7.4, 0, 1.3, 3.5); place(K, 'crate_A_big', 7.3, 0, 1.2, 3.5); place(K, 'weaponrack', 6.3, 0, -1.2, 4);
        place(K, 'sack', -6.6, 0, 1.5, 3.5);
      }
      place(K, 'tree_single_A', P.x0 - 1.5, -1.2, -3, 3.5); place(K, 'tree_single_B', stage.plats[stage.alt ? 1 : 0].x1 + 1.5, -1.4, -3, 3.8);
    } else {
      const P = stage.plats[0];
      place(K, 'building_windmill_yellow', -4.5, 0, -1.4, 2.6, 0.3);
      place(K, 'tree_single_A', 4.8, 0, -1.4, 2.8); place(K, 'tree_single_B', 6, 0, -1.2, 2.2);
      place(K, 'tent', 2.3, 0, -1.4, 2.6, 0.8);
      place(K, 'tree_single_B', -10, 2.2, -1, 2.2); place(K, 'barrel', 10.6, 2.2, -0.6, 3.5); place(K, 'crate_B_small', 9.6, 2.2, -0.8, 3.5);
      place(K, 'rock_single_E', P.x1 - 1, 0, 1.2, 3); place(K, 'rock_single_C', P.x0 + 1.2, 0, 1.4, 3);
      // far floating islands
      for (const [x, y, z, s] of [[-40, -2, -60, 1], [35, 4, -70, 1.3], [-10, 12, -90, 1.1], [60, -6, -50, 0.9]]) {
        const isl = new THREE.Group(); isl.position.set(x, y, z); isl.scale.setScalar(s); g.add(isl);
        const top = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 1, 8), new THREE.MeshStandardMaterial({ color: '#6cc04a', roughness: 0.9 })); isl.add(top);
        const under = new THREE.Mesh(new THREE.ConeGeometry(6, 9, 8), new THREE.MeshStandardMaterial({ color: '#7a6450', roughness: 1 })); under.rotation.x = Math.PI; under.position.y = -5; isl.add(under);
        place(K, ['trees_A_medium', 'building_church_green', 'hills_A_trees', 'building_tower_A_blue'][Math.abs(x) % 4], 0, 0.5, 0, 4, 0, isl);
        updaters.push((t) => { isl.position.y = y + Math.sin(t * 0.4 + x) * 0.6; });
      }
      for (let i = 0; i < 10; i++) { const c = place(K, 'cloud_big', -80 + i * 17, -16 - Math.random() * 6, -20 - Math.random() * 30, 3 + Math.random() * 2); updaters.push((t, dt) => { c.position.x += 0.5 * dt; if (c.position.x > 90) c.position.x = -90; }); }
    }
  }

  if (T === 'graves') {
    const K = kit, S = 0.72, P = stage.plats[0];
    // back row
    prop(K, 'fence', -6.5, 0, -1.7, S); prop(K, 'fence_broken', -3.4, 0, -1.7, S); prop(K, 'fence', 3.4, 0, -1.7, S); prop(K, 'fence', 6.5, 0, -1.7, S);
    prop(K, 'fence_pillar', -8.4, 0, -1.7, S); prop(K, 'fence_pillar', 8.4, 0, -1.7, S);
    prop(K, 'gravestone', -5.2, 0, -1.1, S); prop(K, 'grave_A', 6.2, 0, -1.0, S); prop(K, 'gravemarker_A', -7.6, 0, -0.9, S); prop(K, 'gravemarker_B', 2.6, 0, -1.2, S);
    prop(K, 'grave_B', -1.6, 0, -1.2, S * 0.9);
    const pumpkins = [prop(K, 'pumpkin_orange_jackolantern', stage.alt ? -5.4 : -8.6, 0, 1.2, S, 0.4), prop(K, 'pumpkin_yellow_jackolantern', stage.alt ? 5.4 : 8.7, 0, 1.1, S, -0.5), prop(K, 'pumpkin_orange_small', -7.7, 0, 1.5, S), prop(K, 'pumpkin_orange', 7.7, 0, 1.6, S)];
    void pumpkins;
    prop(K, 'lantern_standing', -4.6, 3.0, -0.6, S); prop(K, 'lantern_standing', 4.6, 3.0, -0.6, S);
    if (stage.alt) { prop(K, 'candle_triple', -1.8, 3.6, -0.6, S); prop(K, 'skull_candle', 1.8, 3.6, -0.8, S * 0.8); }
    prop(K, 'skull_candle', 1.0, 4.6, -0.8, S * 0.8); prop(K, 'candle_triple', -1.2, 4.6, -0.6, S);
    place(K, 'tree_dead_large_decorated', -11.5, -1.5, -3.5, 1.1); place(K, 'tree_dead_large', 12, -1.6, -4, 1.0, 2.5);
    place(K, 'crypt', 0, -4, -26, 1.8); place(K, 'arch_gate', -16, -4, -18, 1.5); place(K, 'arch_gate', 18, -4, -20, 1.4);
    for (let i = 0; i < 16; i++) place(K, i % 2 ? 'tree_pine_orange_large' : 'tree_pine_yellow_medium', -60 + i * 8 + Math.random() * 3, -6, -36 - Math.random() * 20, 1.4 + Math.random() * 0.8);
    for (let i = 0; i < 10; i++) place(K, ['gravestone', 'gravemarker_A', 'grave_A', 'post_lantern'][i % 4], -30 + i * 6 + Math.random() * 2, -4, -12 - Math.random() * 6, 1.1, Math.random() - 0.5);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 200), new THREE.MeshStandardMaterial({ color: '#241c30', roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.position.set(0, -4, -60); ground.receiveShadow = true; g.add(ground);
    // moon
    const moon = new THREE.Mesh(new THREE.SphereGeometry(9, 32, 16), new THREE.MeshBasicMaterial({ color: '#fff2cc', fog: false }));
    moon.position.set(45, 55, -220); g.add(moon);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: '#ffd9a0', transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    halo.scale.set(70, 70, 1); halo.position.copy(moon.position); g.add(halo);
    // warm pumpkin lights
    for (const [x, y, z] of stage.alt ? [[-5.4, 0.8, 1.6], [5.4, 0.8, 1.5], [0, 4.6, 0.4]] : [[-8.6, 0.8, 1.6], [8.7, 0.8, 1.5], [0, 5.5, 0.4]]) { const l = new THREE.PointLight('#ff8a3d', 6, 7, 2); l.position.set(x, y, z); g.add(l); lights.push(l); }
    // glowing jack-o-lantern faces: boost emissive
    g.traverse((o) => { if (o.isMesh && /pumpkin|lantern|candle/.test(o.parent?.name || o.name)) { o.material = o.material.clone(); o.material.emissive = new THREE.Color('#ff7a1a'); o.material.emissiveIntensity = 0.12; } });
    void P;
  }

  if (T === 'forge') {
    const K = kit, S = 0.72;
    // tall back wall of the hall (two rows) with pillars in front
    for (let row = 0; row < 2; row++) for (let i = -4; i <= 4; i++) {
      const name = row === 0 ? (i % 2 ? 'wall_arched' : 'wall') : (i % 3 === 0 ? 'wall_archedwindow_open' : i % 2 ? 'wall' : 'wall_broken');
      place(K, name, i * 7.2, -7 + row * 7.2, -8, 1.8);
    }
    for (let i = -3; i <= 3; i++) place(K, 'pillar_decorated', i * 7.2 + 3.6, -7, -6.6, 1.8);
    place(K, 'banner_triple_red', 0, 0.5, -8.4, 1.3); place(K, 'banner_shield_red', -10.8, 0.5, -8.4, 1.3); place(K, 'banner_shield_red', 10.8, 0.5, -8.4, 1.3);
    prop(K, 'barrel_small_stack', -7.2, 0, -1.4, S); prop(K, 'chest_gold', stage.alt ? 0 : 7.2, stage.alt ? 1.6 : 0, -1.2, S, -0.3); prop(K, 'crates_stacked', 6.0, 0, -1.6, S * 0.7);
    prop(K, 'keg_decorated', -5.0, 0, -1.6, S * 0.7);
    for (const gx of stage.geysers.xs) place(K, 'floor_tile_big_grate', gx, 0.03, 0, S * 0.55);
    // torches with flicker
    for (const x of [-7.2, 7.2, -14.4, 14.4, 0]) {
      place(K, 'torch_mounted', x, 3.2, -7.5, 1.2);
      const l = new THREE.PointLight('#ff9a3d', 22, 14, 2); l.position.set(x, 4.2, -6.2); g.add(l); lights.push(l);
      const fl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: '#ffb35c', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })); fl.scale.set(2, 2.6, 1); fl.position.set(x, 4.25, -7.0); g.add(fl);
      const ph = Math.random() * 10;
      updaters.push((t) => { const k = 0.85 + Math.sin(t * 13 + ph) * 0.08 + Math.sin(t * 7.3 + ph) * 0.07; l.intensity = 22 * k; fl.scale.set(2 * k, 2.6 * k, 1); });
    }
    // lava sea below the stage
    const lavaMat = new THREE.ShaderMaterial({
      uniforms: { t: { value: 0 } }, fog: false,
      vertexShader: `varying vec2 vU; void main(){ vU = position.xy * 0.18; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
      fragmentShader: `uniform float t; varying vec2 vU;
        float n(vec2 p){ return sin(p.x*1.7+t*0.6)*sin(p.y*1.3-t*0.4) + sin(p.x*3.1-t*0.9+p.y*2.3)*0.5; }
        void main(){ float v = n(vU) + n(vU*2.3+3.)*0.5; vec3 c = mix(vec3(0.35,0.03,0.0), vec3(1.6,0.45,0.05), smoothstep(-0.4, 1.3, v)); c += vec3(1.4,0.8,0.2)*smoothstep(1.15,1.5,v); gl_FragColor = vec4(c,1.);
        #include <colorspace_fragment>
        }`,
    });
    const lava = new THREE.Mesh(new THREE.PlaneGeometry(160, 36), lavaMat);
    lava.rotation.x = -Math.PI / 2; lava.position.set(0, -10.5, 8); g.add(lava);
    updaters.push((t) => { lavaMat.uniforms.t.value = t; });
    const lavaLight = new THREE.PointLight('#ff5a1f', 40, 26, 1.6); lavaLight.position.set(0, -7, 4); g.add(lavaLight);
    updaters.push((t) => { lavaLight.intensity = 36 + Math.sin(t * 2) * 6; });
  }

  if (T === 'mars') {
    const K = kit;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(500, 260), new THREE.MeshStandardMaterial({ map: (() => { const t = noiseTex('#b3553a', 0.16); t.repeat.set(60, 30); return t; })(), roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.position.set(0, -3.5, -130); ground.receiveShadow = true; g.add(ground);
    const bg = [['basemodule_A', -16, -14, 2.2, 0.3], ['basemodule_B', -10, -16, 2.2, 0], ['basemodule_garage', 12, -15, 2.2, -0.2], ['basemodule_C', 18, -18, 2.2, 0.4], ['structure_tall', -24, -20, 2.4, 0], ['drill_structure', 26, -22, 2.4, 0], ['windturbine_tall', -32, -26, 2.6, 0.5], ['windturbine_tall', 34, -30, 2.6, -0.4], ['lander_A', 0, -24, 2.6, 0], ['cargodepot_A', -4, -14, 2, 0], ['solarpanel', 6, -11, 2.2, 0.2], ['solarpanel', 8, -11, 2.2, 0.2], ['rocks_B', -40, -12, 3, 0], ['rocks_B', 44, -16, 3.4, 1], ['rocks_A', 22, -9, 2.5, 0], ['spacetruck', 3, -9, 2.4, 1.2], ['cargo_A_stacked', -7, -9, 2, 0]];
    for (const [n, x, z, s, ry] of bg) place(K, n, x, -3.5, z, s, ry);
    const mesaMat = new THREE.MeshStandardMaterial({ color: '#9c4a32', roughness: 1, flatShading: true });
    for (let i = 0; i < 12; i++) { const h = 8 + Math.random() * 16, r = 8 + Math.random() * 10; const m = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.7, r, h, 7, 1), mesaMat); m.position.set(-130 + i * 24 + Math.random() * 10, -3.5 + h / 2, -90 - Math.random() * 60); m.rotation.y = Math.random() * 3; g.add(m); }
    // on-stage props
    place(K, 'lights', -9.3, 0, -1.4, 1.4); place(K, 'lights', 9.3, 0, -1.4, 1.4);
    place(K, 'containers_A', -6.5, 0, -1.3, 2.4); place(K, 'cargo_B', 6.6, 0, -1.4, 1.8); place(K, 'containers_C', 5.4, 0, -1.4, 2.4);
    // moons
    for (const [x, y, s, c] of [[-60, 70, 6, '#ffe2c8'], [30, 90, 3, '#d8c0b0']]) { const m = new THREE.Mesh(new THREE.SphereGeometry(s, 24, 12), new THREE.MeshBasicMaterial({ color: c, fog: false })); m.position.set(x, y, -250); g.add(m); }
  }

  if (T === 'grid') {
    const K = kit;
    for (let i = -5; i <= 5; i++) place(K, i % 2 ? 'Wall_Target' : 'Wall_Decorated', i * 6.4, -16, -22, 1.6);
    place(K, 'target_stand_A_Decorated', -6, 0, -1.4, 0.9); place(K, 'Dummy_Base', 6.5, 0, -1.3, 0.9);
    place(K, 'Box_A', -8.6, 0, 1.2, 1.6); place(K, 'Box_C', 8.4, 0, 1.3, 1.6);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), new THREE.MeshStandardMaterial({ map: (() => { const t = gridTex('#1b2a4c', '#6fa8ff'); t.repeat.set(75, 75); return t; })(), roughness: 0.7 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -16; floor.receiveShadow = true; g.add(floor);
    const dark = new THREE.MeshStandardMaterial({ color: '#33507f', roughness: 0.8 });
    for (let i = 0; i < 14; i++) { const h = 6 + Math.random() * 22; const c = new THREE.Mesh(new THREE.BoxGeometry(5 + Math.random() * 4, h, 5 + Math.random() * 4), dark); c.position.set(-90 + i * 14 + Math.random() * 4, -16 + h / 2, -50 - Math.random() * 40); g.add(c); }
    g.traverse((o) => { if (o.isMesh && o.material && o.material.map && /proto/i.test(o.material.name || '')) { o.material = o.material.clone(); o.material.color.setScalar(0.82); } });
  }

  scene.add(g);
  return {
    group: g, platObjs, sun, lights, theme: th,
    update(t, dt, plats) {
      for (const u of updaters) u(t, dt);
      if (plats) plats.forEach((p, i) => { const o = platObjs[i]; if (o) { o.position.x = (p[0] !== undefined ? p[0] : p.x0) + (stage.plats[i].x1 - stage.plats[i].x0) / 2; o.position.y = p[1] !== undefined ? p[1] : p.y; } });
    },
    dispose() { scene.remove(g); g.traverse((o) => { if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); }); },
  };
}
