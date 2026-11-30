// Renderer + terrain/water/sky/overlay/markers/character. Owns three.js; core/ never imports this.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { SIZE, CORNERS, CELL, WORLD, HALF } from '../core/world.js';
import * as SH from './shaders.js';

export const ALGO_TINT = { bfs: 0x39c7d6, dfs: 0xd45ce0, astar: 0xff8a2b };

function terrainGeometry(heights) {
  const g = new THREE.BufferGeometry();
  const n = CORNERS * CORNERS;
  const pos = new Float32Array(n * 3);
  for (let y = 0; y < CORNERS; y++) {
    for (let x = 0; x < CORNERS; x++) {
      const i = y * CORNERS + x, o = i * 3;
      pos[o] = (x - SIZE / 2) * CELL;
      pos[o + 1] = heights[i];
      pos[o + 2] = (y - SIZE / 2) * CELL;
    }
  }
  const idx = new Uint32Array(SIZE * SIZE * 6);
  let k = 0;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const a = y * CORNERS + x, b = a + 1, c = a + CORNERS, d = c + 1;
      idx[k++] = a; idx[k++] = c; idx[k++] = b;
      idx[k++] = b; idx[k++] = c; idx[k++] = d;
    }
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

function dataTexture(data, format) {
  const t = new THREE.DataTexture(data, SIZE, SIZE, format, THREE.UnsignedByteType);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

export class View {
  constructor(canvas) {
    // MSAA costs ~4x fill rate on integrated GPUs; the per-cell shaders already look crisp.
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.setClearColor(0x8fbde8);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.5, 4000);
    this.camera.position.set(0, 560, 720);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0, 0, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.minDistance = 12;
    this.controls.maxDistance = 2000;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.screenSpacePanning = false;

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();

    this.globals = {
      uSunDir: { value: new THREE.Vector3(0.45, 0.9, 0.35).normalize() },
      uSunColor: { value: new THREE.Color(0xfff3dc) },
      uSkyColor: { value: new THREE.Color(0x8fbde8) },
      uHorizonColor: { value: new THREE.Color(0xd3e6f3) },
      uFogColor: { value: new THREE.Color(0xd3e6f3) },
      uAmbient: { value: 0.38 },
      uNight: { value: 0 },
      uTime: { value: 0 },
      uFogNear: { value: 520 },
      uFogFar: { value: 1500 },
    };

    this.sun = new THREE.DirectionalLight(0xfff3dc, 1.1);
    this.sun.position.set(200, 400, 150);
    this.scene.add(this.sun);
    this.scene.add(new THREE.HemisphereLight(0xbcd8f5, 0x2a3626, 0.9));

    this.overlays = {};
    this.world = null;
    this._geometry = null;
    this._typeTex = null;
    this._buildSky();
    this._buildCharacter();
    this._buildMarkers();
    this.mode = 'lab';
    this.explore = false;
    this._char = new THREE.Vector3();
  }

  // ---------------------------------------------------------------- assets
  _buildSky() {
    const geo = new THREE.SphereGeometry(2600, 24, 16);
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SH.skyVert,
      fragmentShader: SH.skyFrag,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uSkyColor: this.globals.uSkyColor,
        uHorizonColor: this.globals.uHorizonColor,
        uSunDir: this.globals.uSunDir,
        uSunColor: this.globals.uSunColor,
        uNight: this.globals.uNight,
      },
    });
    this.sky = new THREE.Mesh(geo, this.skyMat);
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
  }

  _buildCharacter() {
    const g = new THREE.CapsuleGeometry(0.7, 1.6, 6, 12);
    const m = new THREE.MeshStandardMaterial({ color: 0xf0f4ff, roughness: 0.55, metalness: 0.05 });
    this.character = new THREE.Mesh(g, m);
    this.character.visible = false;
    this.scene.add(this.character);
    this.walkPath = null;
    this.walkSeg = 0;
    this.walkT = 0;
  }

  _buildMarkers() {
    const make = (color) => {
      const group = new THREE.Group();
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(7, 7, 170, 12, 1, true),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false })
      );
      beam.position.y = 45;
      const disc = new THREE.Mesh(
        new THREE.RingGeometry(12, 20, 24),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false })
      );
      disc.rotation.x = -Math.PI / 2;
      group.add(beam, disc);
      group.visible = false;
      this.scene.add(group);
      return group;
    };
    this.startMarker = make(0x37e07a);
    this.goalMarker = make(0xff4d4d);
  }

  // ---------------------------------------------------------------- world
  setWorld(world) {
    this.world = world;
    if (this._geometry) this._geometry.dispose();
    if (this._typeTex) this._typeTex.dispose();
    if (this._costTex) this._costTex.dispose();
    if (this.terrain) this.scene.remove(this.terrain);

    this._geometry = terrainGeometry(world.heights);
    this._typeTex = dataTexture(world.types, THREE.RedFormat);
    this._costData = new Uint8Array(SIZE * SIZE);
    this._costTex = dataTexture(this._costData, THREE.RedFormat);

    const uniforms = {
      ...this.globals,
      uTypes: { value: this._typeTex },
      uCost: { value: this._costTex },
      uLens: { value: 0 },
      uSize: { value: SIZE },
      uCell: { value: CELL },
      uHalf: { value: HALF },
    };
    this._uniforms = uniforms;
    this.terrainMat = new THREE.ShaderMaterial({
      vertexShader: SH.terrainVert,
      fragmentShader: SH.terrainFrag,
      uniforms,
    });
    this.terrain = new THREE.Mesh(this._geometry, this.terrainMat);
    this.terrain.name = 'terrain';
    this.scene.add(this.terrain);

    // one overlay mesh per algorithm, reading its own 256x256 RGBA data texture
    for (const algo of Object.keys(ALGO_TINT)) {
      const old = this.overlays[algo];
      if (old) {
        if (old.texture) old.texture.dispose();
        this.scene.remove(old.mesh);
      }
      const data = new Uint8Array(SIZE * SIZE * 4);
      const texture = dataTexture(data, THREE.RGBAFormat);
      const mat = new THREE.ShaderMaterial({
        vertexShader: SH.overlayVert,
        fragmentShader: SH.overlayFrag,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -8,
        uniforms: {
          ...this.globals,
          uOverlay: { value: texture },
          uSize: { value: SIZE },
          uCell: { value: CELL },
          uHalf: { value: HALF },
          uTint: { value: new THREE.Color(ALGO_TINT[algo]) },
          uCompare: { value: 0 },
          uAlpha: { value: 1 },
        },
      });
      const mesh = new THREE.Mesh(this._geometry, mat);
      mesh.renderOrder = 2;
      mesh.frustumCulled = false;
      mesh.visible = false; // only the layers with data are drawn
      this.scene.add(mesh);
      this.overlays[algo] = { mesh, mat, texture, data };
    }

    if (this.water) { this.scene.remove(this.water); this.water.geometry.dispose(); this.water.material.dispose(); }
    const wgeo = new THREE.PlaneGeometry(WORLD * 1.6, WORLD * 1.6, 48, 48);
    wgeo.rotateX(-Math.PI / 2);
    this.water = new THREE.Mesh(wgeo, new THREE.ShaderMaterial({
      vertexShader: SH.waterVert,
      fragmentShader: SH.waterFrag,
      transparent: true,
      depthWrite: false,
      uniforms: {
        ...this.globals,
        uTypes: { value: this._typeTex },
        uSize: { value: SIZE },
        uCell: { value: CELL },
        uHalf: { value: HALF },
      },
    }));
    this.water.position.y = 0;
    this.water.renderOrder = 3;
    this.scene.add(this.water);

    this.refreshCost();
    this.resetOverlays();
    this.setMarkers(world.start, world.goal);
    this.character.position.set(0, 0, 0);
    this.character.visible = false;
    this.walkPath = null;
  }

  refreshTypes() {
    if (this._typeTex) this._typeTex.needsUpdate = true;
    this.refreshCost();
  }

  // Cost lens: cost/500 -> 0..255, blocked cells 0 (dark) in the heatmap.
  refreshCost() {
    if (!this._costTex || !this.world) return;
    const c = this.world.cost, d = this._costData;
    for (let i = 0; i < d.length; i++) d[i] = Math.min(255, Math.round((c[i] / 500) * 255));
    this._costTex.needsUpdate = true;
  }

  // 0 = single algorithm, 1 = stacked fills, 2 = paths only
  setCompare(mode) {
    const v = typeof mode === 'number' ? mode : mode ? 1 : 0;
    for (const algo of Object.keys(this.overlays)) {
      this.overlays[algo].mat.uniforms.uCompare.value = v;
    }
  }

  setLens(on) {
    if (this._uniforms) this._uniforms.uLens.value = on ? 1 : 0;
  }

  // ---------------------------------------------------------------- overlays
  resetOverlays(algos = Object.keys(ALGO_TINT)) {
    for (const algo of algos) {
      const o = this.overlays[algo];
      if (!o) continue;
      o.data.fill(0);
      o.texture.needsUpdate = true;
    }
  }

  commitOverlay(algo) {
    const o = this.overlays[algo];
    if (o) o.texture.needsUpdate = true;
  }

  hideOverlays() {
    for (const algo of Object.keys(this.overlays)) this.overlays[algo].mesh.visible = false;
  }

  setOverlayVisible(algo, on) {
    const o = this.overlays[algo];
    if (o) o.mesh.visible = on;
  }

  // ---------------------------------------------------------------- markers
  cellCenter(i) {
    const x = i % SIZE, y = (i / SIZE) | 0;
    return new THREE.Vector3((x + 0.5 - SIZE / 2) * CELL, 0, (y + 0.5 - SIZE / 2) * CELL);
  }

  heightAt(wx, wz) {
    const h = this.world.heights;
    const fx = wx / CELL + SIZE / 2, fy = wz / CELL + SIZE / 2;
    const x0 = Math.max(0, Math.min(SIZE - 1, Math.floor(fx)));
    const y0 = Math.max(0, Math.min(SIZE - 1, Math.floor(fy)));
    const tx = Math.min(1, Math.max(0, fx - x0)), ty = Math.min(1, Math.max(0, fy - y0));
    const a = h[y0 * CORNERS + x0], b = h[y0 * CORNERS + x0 + 1];
    const c = h[(y0 + 1) * CORNERS + x0], d = h[(y0 + 1) * CORNERS + x0 + 1];
    return (a + (b - a) * tx) + ((c + (d - c) * tx) - (a + (b - a) * tx)) * ty;
  }

  setMarkers(start, goal) {
    if (!this.world) return;
    for (const [mesh, i, hide] of [[this.startMarker, start, this.explore], [this.goalMarker, goal, false]]) {
      if (i === undefined || i === null || i < 0 || hide) { mesh.visible = false; continue; }
      const p = this.cellCenter(i);
      mesh.position.set(p.x, this.heightAt(p.x, p.z) + 0.6, p.z);
      mesh.visible = true;
    }
  }

  // Screen position of a cell, for screen-space drag hit tests.
  screenOf(cell) {
    if (!this.world || cell < 0) return null;
    const p = this.cellCenter(cell);
    p.y = this.heightAt(p.x, p.z);
    p.project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + (p.x * 0.5 + 0.5) * r.width, y: r.top + (-p.y * 0.5 + 0.5) * r.height };
  }

  // ---------------------------------------------------------------- picking
  pick(clientX, clientY) {
    if (!this.terrain) return -1;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObject(this.terrain, false)[0];
    if (!hit) return -1;
    const x = Math.floor((hit.point.x + HALF) / CELL);
    const y = Math.floor((hit.point.z + HALF) / CELL);
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return -1;
    return y * SIZE + x;
  }

  // ---------------------------------------------------------------- camera
  setExplore(on) {
    this.explore = on;
    this.character.visible = on || !!this.walkPath;
    if (this.world) this.setMarkers(this.world.start, this.world.goal); // start beam would sit on the camera
    if (on && this.world) {
      const p = this.character.position;
      this.controls.target.set(p.x, p.y + 2, p.z);
      this.camera.position.set(p.x + 26, p.y + 20, p.z + 30);
      this.character.visible = true;
    }
  }

  topDown() {
    const t = this.controls.target;
    this.camera.position.set(t.x, t.y + 820, t.z + 1);
    this.controls.update();
  }

  resetCamera() {
    this.controls.target.set(0, 0, 0);
    this.camera.position.set(0, 560, 720);
    this.controls.update();
  }

  // ---------------------------------------------------------------- walking
  startWalk(cells, world) {
    if (!cells || cells.length < 2) { this.walkPath = null; return; }
    // cells arrives as an Int32Array: Array.from keeps the mapped objects (typed .map would coerce to numbers)
    this.walkPath = Array.from(cells, (i) => {
      const p = this.cellCenter(i);
      return { pos: new THREE.Vector3(p.x, this.heightAt(p.x, p.z), p.z), slow: world.cost[i] > 260 };
    });
    this.character.position.copy(this.walkPath[0].pos);
    this.character.visible = true;
    this.walkSeg = 0;
    this.walkT = 0;
  }

  get walking() {
    return !!this.walkPath;
  }

  // walkT is metres travelled inside the current segment, so the loop always terminates.
  updateWalk(dt) {
    if (!this.walkPath) return;
    let move = dt * 5.5;
    while (move > 0 && this.walkSeg < this.walkPath.length - 1) {
      const a = this.walkPath[this.walkSeg], b = this.walkPath[this.walkSeg + 1];
      const segLen = Math.max(0.001, a.pos.distanceTo(b.pos));
      const slow = a.slow ? 0.45 : 1;
      const avail = segLen - this.walkT;
      const step = Math.min(avail, move * slow);
      this.walkT += step;
      move -= step / slow;
      const t = Math.min(1, this.walkT / segLen);
      this.character.position.lerpVectors(a.pos, b.pos, t);
      if (t >= 1) { this.walkSeg++; this.walkT = 0; } else break;
    }
    this.character.position.y = this.heightAt(this.character.position.x, this.character.position.z) + 1.4;
    if (this.walkSeg >= this.walkPath.length - 1) this.walkPath = null;
  }

  // ---------------------------------------------------------------- quality / light
  setQuality(q) {
    const pr = q === 'low' ? 0.75 : q === 'high' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    this.renderer.setPixelRatio(pr);
    this.fogBase = {
      near: q === 'low' ? 320 : q === 'high' ? 780 : 520,
      far: q === 'low' ? 820 : q === 'high' ? 2200 : 1500,
    };
    this.applyFog();
    if (this.water) this.water.visible = true;
    this.resize();
  }

  setDay(hour) {
    const elev = Math.sin(((hour - 6) / 12) * Math.PI);
    const day = THREE.MathUtils.clamp(elev, 0, 1);
    const dusk = THREE.MathUtils.clamp(1 - Math.abs(elev) * 4, 0, 1);
    const night = THREE.MathUtils.clamp(-elev * 2.5, 0, 1);
    const az = (hour / 24) * Math.PI * 2;
    const dir = new THREE.Vector3(Math.cos(az) * 0.55, Math.max(elev, -0.35), Math.sin(az) * 0.55).normalize();
    this.globals.uSunDir.value.copy(night > 0.5 ? dir.clone().negate() : dir);

    const dayCol = new THREE.Color(0xfff3dc), duskCol = new THREE.Color(0xff9a4d), moonCol = new THREE.Color(0x93a6d8);
    const sunC = new THREE.Color().copy(dayCol).lerp(duskCol, dusk * 0.85);
    if (night > 0) sunC.lerp(moonCol, night);
    this.globals.uSunColor.value.copy(sunC).multiplyScalar(0.35 + 0.75 * Math.max(day, night * 0.45));

    const skyDay = new THREE.Color(0x86b6e8), skyDusk = new THREE.Color(0xe39a63), skyNight = new THREE.Color(0x0a1024);
    const sky = new THREE.Color().copy(skyNight).lerp(skyDay, day);
    sky.lerp(skyDusk, dusk * 0.6);
    this.globals.uSkyColor.value.copy(sky);
    this.globals.uHorizonColor.value.copy(sky).lerp(new THREE.Color(0xdfe9f2), day * 0.55);
    this.globals.uFogColor.value.copy(this.globals.uHorizonColor.value);
    this.globals.uAmbient.value = 0.22 + 0.26 * day;
    this.globals.uNight.value = Math.max(night, dusk * 0.5);
    this._night = night;
    this.applyFog();
    this.sun.color.copy(sunC);
    this.sun.intensity = 0.15 + 1.1 * day;
    this.sun.position.copy(this.globals.uSunDir.value).multiplyScalar(600);
  }

  // Night air is clearer than day haze: push the fog out so relief survives.
  applyFog() {
    const n = this._night || 0;
    const k = 1 + n * 1.6;
    this.globals.uFogNear.value = (this.fogBase?.near ?? 520) * k;
    this.globals.uFogFar.value = (this.fogBase?.far ?? 1500) * k;
  }

  // Explore camera: keep the character centred without fighting OrbitControls.
  followCharacter(dt) {
    const p = this.character.position;
    const t = this.controls.target;
    const k = 1 - Math.pow(0.0002, dt);
    const dx = p.x - t.x, dy = p.y - t.y, dz = p.z - t.z;
    t.x += dx * k; t.y += dy * k; t.z += dz * k;
    this.camera.position.x += dx * k;
    this.camera.position.y += dy * k;
    this.camera.position.z += dz * k;
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  render(elapsed) {
    this.globals.uTime.value = elapsed;
    this.controls.update();
    this.sky.position.copy(this.camera.position);
    this.renderer.render(this.scene, this.camera);
  }
}
