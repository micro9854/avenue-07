import { BoxGeometry, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, ShaderMaterial, type BufferGeometry, type Material, type Texture } from 'three';
import { CHUNKS, CHUNK_LEN, ROAD_HALF, WALL_X } from '../game/config';
import { GeoBuilder, Mat } from './GeoBuilder';
import { LightPool } from './Lights';
import { COMMON, FRAG_END, shared } from './shaders';
import { surfaceMaterial } from './SurfaceMaterial';
import { SIGN_CELLS, signAtlas } from './textures';

const BOXES = 84, SIGNS = 12, POSTS = 20, BOLLARDS = 8, LAMPS = 2, GLOWS = 26;
/** Local coordinates are rebased after this distance to keep float32 precise. */
const REBASE = CHUNK_LEN * 50;

function facadeMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: shared,
    vertexShader: /* glsl */ `
      attribute vec4 aInfo; varying vec3 vL, vN, vW; flat varying vec4 vI;
      void main(){
        vec3 sc = vec3(instanceMatrix[0][0], instanceMatrix[1][1], instanceMatrix[2][2]);
        vL = position * sc; vN = normal; vI = aInfo;
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: COMMON + /* glsl */ `
      varying vec3 vL, vN, vW; flat varying vec4 vI;
      float box(float f, float lo, float hi, float w){ return smoothstep(lo - w, lo + w, f) * smoothstep(hi + w, hi - w, f); }
      void main(){
        vec3 N = normalize(vN), V = normalize(cameraPosition - vW);
        float seed = vI.x; int kind = int(vI.y + 0.5);
        vec3 col;
        if (kind == 2) {
          col = mix(vec3(1.0, 0.62, 0.28), vec3(0.35, 0.9, 1.0), step(0.8, vI.w)) * 2.1;
          if (vI.w < 0.14) col = vec3(1.0, 0.12, 0.06) * 2.0;
        } else {
          float u = abs(N.z) > 0.5 ? vL.x : vL.z;
          vec3 base = mix(vec3(0.050, 0.052, 0.055), vec3(0.085, 0.072, 0.060), fract(seed * 7.3));
          vec3 glow = vec3(0.0); float glass = 0.0;
          if (kind == 0 && abs(N.y) < 0.5) {
            float cw = 1.5 + floor(fract(seed * 3.7) * 4.0) * 0.55, ch = 3.3;
            vec2 q = vec2(u / cw + 50.0, (vL.y - 4.4) / ch), id = floor(q), f = fract(q);
            vec2 w = clamp(fwidth(q), 0.002, 0.5);
            float up = step(4.4, vL.y);
            float m = box(f.x, 0.10, 0.90, w.x) * box(f.y, 0.22, 0.86, w.y) * up;
            vec2 key = id + floor(seed * 91.0) + (abs(N.z) > 0.5 ? 17.0 : 0.0);
            float h = hash2(key), row = hash1(id.y + seed * 57.0);
            float on = step(1.0 - vI.z * (0.45 + 1.1 * row * row), h);
            vec3 tint = mix(vec3(1.0, 0.60, 0.27), vec3(0.62, 0.86, 0.92), step(0.80, hash2(key + 5.0)));
            float blind = mix(1.0, 0.35, step(0.6, hash2(key + 2.0)) * step(f.y, 0.3 + 0.5 * hash2(key + 8.0)));
            glow = tint * on * m * blind * (0.16 + 0.85 * hash2(key + 11.0)) * (0.75 + 0.5 * f.y);
            glass = m * (1.0 - on * 0.7);
            base *= 1.0 - 0.5 * m;
            // Street level: shopfronts with mullions.
            float g = 1.0 - up;
            vec2 sq = vec2(u / 4.6 + 50.0, vL.y / 4.4); float sid = floor(sq.x), sf = fract(sq.x), sw = clamp(fwidth(sq.x), 0.002, 0.4);
            float sh = hash1(sid + seed * 33.0);
            float pane = box(sf, 0.06, 0.94, sw) * box(sq.y, 0.07, 0.74, 0.02);
            float mull = 1.0 - 0.75 * box(abs(fract(sf * 4.0) - 0.5), 0.46, 0.6, sw * 4.0);
            vec3 stint = mix(vec3(1.0, 0.62, 0.30), vec3(0.70, 0.92, 1.0), step(0.82, hash1(sid + seed * 71.0)));
            // Shelves and figures low down, ceiling light up high.
            float item = hash2(vec2(floor(u * 2.6), floor(vL.y * 1.9) + sid));
            float stuff = mix(0.22 + 0.6 * item, 1.0, smoothstep(1.5, 3.1, vL.y + item * 0.9));
            glow += stint * g * pane * mull * stuff * step(0.42, sh) * 1.0;
            float fascia = box(sf, 0.10, 0.90, sw) * box(sq.y, 0.80, 0.93, 0.015);
            glow += mix(stint, vec3(1.0, 0.16, 0.08), step(0.85, sh)) * g * fascia * step(0.6, sh) * 1.5;
            glass = max(glass, g * pane * 0.8);
          } else {
            base *= 0.75 + 0.25 * step(0.06, abs(fract(vL.y / 1.1) - 0.5) * 2.0);
          }
          vec3 R = reflect(-V, N);
          float fr = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 4.0);
          col = base * irradiance(N, vW) + glow;
          col += hazeColor(R) * (0.04 + 0.5 * fr) * (0.25 + 0.75 * glass);
          // Street glow climbing the lower floors.
          col += base * AMBER * 0.55 * exp(-vW.y * 0.16);
        }
        gl_FragColor = vec4(applyFog(col, vW), 1.0);
        ${FRAG_END}
      }`,
  });
}

function signMaterial(map: Texture): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { ...shared, map: { value: map } },
    vertexShader: /* glsl */ `
      attribute vec4 aInfo; varying vec2 vUv; varying vec3 vN, vW; flat varying vec4 vI;
      void main(){
        vUv = uv; vN = normal; vI = aInfo;
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: COMMON + /* glsl */ `
      uniform sampler2D map; varying vec2 vUv; varying vec3 vN, vW; flat varying vec4 vI;
      void main(){
        vec3 N = normalize(vN);
        float face = vI.w > 0.5 ? abs(N.x) : abs(N.z);
        vec3 col = vec3(0.03) * irradiance(N, vW);
        if (face > 0.5) {
          if (vI.x < -0.5) {
            vec2 e = abs(vUv - 0.5);
            col = vec3(1.0, 0.90, 0.74) * vI.y * (0.72 + 0.28 * smoothstep(0.5, 0.1, length(e)));
            col *= 1.0 - 0.45 * step(0.34, vUv.y) * step(vUv.y, 0.40) * step(e.x, 0.3);
          } else {
            float c = floor(vI.x + 0.5);
            vec2 uv = (vec2(mod(c, 8.0), 1.0 - floor(c / 8.0)) + clamp(vUv, 0.01, 0.99)) / vec2(8.0, 2.0);
            col = texture2D(map, uv).rgb * vI.y;
          }
          float fl = vI.z > 0.0 ? 0.55 + 0.45 * step(0.25, hash1(floor(uTime * 14.0) + vI.z * 50.0)) : 1.0;
          col *= fl;
        }
        gl_FragColor = vec4(applyFog(col, vW), 1.0);
        ${FRAG_END}
      }`,
  });
}

/** An InstancedMesh split into fixed slots per road chunk. */
class SlotMesh {
  readonly mesh: InstancedMesh;
  readonly info: Float32Array | null = null;
  private readonly infoAttr: InstancedBufferAttribute | null = null;
  private readonly m: Float32Array;
  private cursor = 0;
  private end = 0;

  constructor(geo: BufferGeometry, mat: Material, readonly per: number, info = false) {
    const n = per * CHUNKS;
    this.mesh = new InstancedMesh(geo, mat, n);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.m = this.mesh.instanceMatrix.array as Float32Array;
    if (info) {
      this.info = new Float32Array(n * 4);
      this.infoAttr = new InstancedBufferAttribute(this.info, 4).setUsage(DynamicDrawUsage);
      geo.setAttribute('aInfo', this.infoAttr);
    }
  }

  begin(slot: number): void {
    this.cursor = slot * this.per;
    this.end = this.cursor + this.per;
  }

  put(x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, a = 0, b = 0, c = 0, d = 0): void {
    if (this.cursor >= this.end) return;
    const k = this.cursor++ * 16, m = this.m;
    m.fill(0, k, k + 16);
    m[k] = sx; m[k + 5] = sy; m[k + 10] = sz;
    m[k + 12] = x; m[k + 13] = y; m[k + 14] = z; m[k + 15] = 1;
    if (this.info) {
      const i = k / 4;
      this.info[i] = a; this.info[i + 1] = b; this.info[i + 2] = c; this.info[i + 3] = d;
    }
  }

  /** Collapses unused instances in the slot, then flags the upload. */
  finish(): void {
    while (this.cursor < this.end) this.put(0, -50, 0, 0, 0, 0);
    this.flag();
  }

  shiftZ(dz: number): void {
    for (let i = 14; i < this.m.length; i += 16) this.m[i] += dz;
    this.flag();
  }

  private flag(): void {
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.infoAttr) this.infoAttr.needsUpdate = true;
  }
}

/**
 * The avenue: 12 pooled 40 m chunks. A chunk that falls behind the camera is
 * re-rolled in place at the far end, inside the fog, with no allocation.
 */
export class City {
  readonly group = new Group();
  private readonly boxes: SlotMesh;
  private readonly signs: SlotMesh;
  private readonly lamps: SlotMesh;
  private readonly posts: SlotMesh;
  private readonly bollards: SlotMesh;
  private readonly gantries: SlotMesh;
  private readonly all: SlotMesh[];
  private readonly lights: LightPool;
  private origin = 0;
  private first = 0;
  private seed = 1;
  private glow = 0;
  private glowEnd = 0;

  constructor(noise: Texture) {
    const unit = (): BoxGeometry => new BoxGeometry(1, 1, 1).translate(0, 0.5, 0) as BoxGeometry;
    this.boxes = new SlotMesh(unit(), facadeMaterial(), BOXES, true);
    this.signs = new SlotMesh(unit(), signMaterial(signAtlas()), SIGNS, true);
    const prop = surfaceMaterial(false);
    this.lamps = new SlotMesh(lampGeometry(), prop, LAMPS);
    this.posts = new SlotMesh(new GeoBuilder().box(0, 0.45, 0, 0.1, 0.9, 0.12, [0.1, 0.105, 0.11], Mat.Dark).build(), prop, POSTS);
    this.bollards = new SlotMesh(
      new GeoBuilder().cyl(0, 0.42, 0, 0.09, 0.84, 'y', [0.05, 0.05, 0.05], Mat.Dark, 8)
        .cyl(0, 0.9, 0, 0.1, 0.16, 'y', [2.4, 1.5, 0.66], Mat.Emissive, 8).build(), prop, BOLLARDS);
    this.gantries = new SlotMesh(gantryGeometry(), prop, 1);
    this.all = [this.boxes, this.signs, this.lamps, this.posts, this.bollards, this.gantries];
    this.lights = new LightPool(GLOWS * CHUNKS, noise);
    for (const s of this.all) this.group.add(s.mesh);
    this.group.add(this.lights.group);
    for (let i = 0; i < CHUNKS; i++) this.build(i);
    this.lights.commit();
  }

  update(playerS: number): void {
    let dirty = false;
    while ((this.first + 1) * CHUNK_LEN < playerS - 26) {
      this.build(this.first + CHUNKS);
      this.first++;
      dirty = true;
    }
    if (playerS - this.origin > REBASE) {
      for (const s of this.all) s.shiftZ(REBASE);
      this.lights.shiftZ(REBASE);
      this.origin += REBASE;
      dirty = true;
    }
    if (dirty) this.lights.commit();
    this.group.position.z = playerS - this.origin;
  }

  private rnd(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private addGlow(x: number, y: number, z: number, size: number, r: number, g: number, b: number, streak: number): void {
    if (this.glow < this.glowEnd) this.lights.set(this.glow++, x, y, z, size, r, g, b, streak);
  }

  private build(chunk: number): void {
    const slot = chunk % CHUNKS;
    this.seed = (chunk * 2654435761 + 12345) >>> 0;
    this.rnd();
    for (const s of this.all) s.begin(slot);
    this.glow = slot * GLOWS;
    this.glowEnd = this.glow + GLOWS;
    const z0 = -(chunk * CHUNK_LEN - this.origin); // near edge, chunk extends to -z

    for (let sd = -1; sd <= 1; sd += 2) this.side(sd, z0);

    // Streetlights sit where lampPool() in the shader expects them.
    this.lamps.put(ROAD_HALF + 1.15, 0, z0, -1, 1, 1);
    this.addGlow(5.5, 7.35, z0, 3.0, 1.5, 0.98, 0.5, 1);
    this.lamps.put(-ROAD_HALF - 1.15, 0, z0 - CHUNK_LEN / 2, 1, 1, 1);
    this.addGlow(-5.5, 7.35, z0 - CHUNK_LEN / 2, 3.0, 1.5, 0.98, 0.5, 1);

    for (let i = 0; i < POSTS / 2; i++) {
      const z = z0 - i * 4 - 2;
      this.posts.put(ROAD_HALF + 0.62, 0, z);
      this.posts.put(-ROAD_HALF - 0.62, 0, z);
    }
    for (let i = 0; i < BOLLARDS / 2; i++) {
      const z = z0 - i * 10 - 6;
      this.bollards.put(ROAD_HALF + 1.5, 0, z);
      this.bollards.put(-ROAD_HALF - 1.5, 0, z);
      this.addGlow(ROAD_HALF + 1.5, 0.95, z, 0.6, 0.9, 0.55, 0.24, 0.25);
      this.addGlow(-ROAD_HALF - 1.5, 0.95, z, 0.6, 0.9, 0.55, 0.24, 0.25);
    }

    // Overhead silhouettes: sky bridges and motorway gantries.
    const k = chunk % 5;
    if (k === 2) {
      const y = 13 + this.rnd() * 9, h = 2.2 + this.rnd() * 2, d = 4 + this.rnd() * 4, z = z0 - 20;
      this.boxes.put(0, y, z, WALL_X * 2 + 6, h, d, this.rnd(), 1, 0, 0);
      this.boxes.put(0, y + h, z, WALL_X * 2 + 6, 0.25, d + 0.7, this.rnd(), 1, 0, 0);
      this.boxes.put(0, y - 0.35, z, WALL_X * 2 + 6, 0.35, 0.8, this.rnd(), 1, 0, 0);
      this.boxes.put(0, y + 0.25, z + d / 2 + 0.03, WALL_X * 2, 0.07, 0.06, 0, 2, 0, 0.5);
    } else if (k === 4 || k === 0) {
      this.gantries.put(0, 0, z0 - 30);
      this.signs.put(-3.6, 6.35, z0 - 29.55, 4.4, 1.5, 0.1, -1, 0.55, 0, 0);
    }
    for (const s of this.all) s.finish();
    while (this.glow < this.glowEnd) this.lights.hide(this.glow++);
  }

  private side(sd: number, z0: number): void {
    const b = this.boxes;
    const lots = this.rnd() < 0.5 ? 2 : 3;
    const len = CHUNK_LEN / lots;
    for (let i = 0; i < lots; i++) {
      const zc = z0 - len * (i + 0.5), seed = this.rnd();
      const inset = this.rnd() * 2.2;
      const face = WALL_X + inset; // distance of the facade from the road axis
      const pod = 9 + this.rnd() * 12;
      b.put(sd * (face + 8), 0, zc, 16, pod, len - 0.5, seed, 0, 0.2 + this.rnd() * 0.3, 0);
      const back = 1 + this.rnd() * 5, hi = 34 + this.rnd() * 80, tl = len * (0.62 + this.rnd() * 0.3);
      b.put(sd * (face + back + 7), pod, zc, 14, hi, tl, this.rnd(), 0, 0.10 + this.rnd() * 0.25, 0);
      b.put(sd * (face + back + 7), pod + hi, zc, 7, 3 + this.rnd() * 6, tl * 0.5, this.rnd(), 1, 0, 0);

      // Modular dressing: parapet, canopy, fins, ledges, service boxes.
      b.put(sd * (face + 7.8), pod, zc, 16.5, 0.5, len - 0.2, seed, 1, 0, 0);
      const cd = 1 + this.rnd() * 1.1;
      b.put(sd * (face - cd / 2), 3.75, zc, cd, 0.22, len * 0.82, seed, 1, 0, 0);
      if (this.rnd() < 0.6) b.put(sd * (face - cd - 0.02), 3.8, zc, 0.05, 0.09, len * 0.8, 0, 2, 0, this.rnd());
      const fins = 2 + ((this.rnd() * 3) | 0);
      for (let f = 0; f < fins; f++) {
        const fz = zc - len * 0.42 + (len * 0.84 * (f + 0.5)) / fins;
        b.put(sd * (face - 0.25), 4.2, fz, 0.6, pod - 3.6, 0.35, seed, 1, 0, 0);
      }
      for (let f = 0; f < 3; f++) {
        const w = 0.5 + this.rnd() * 0.9, y = 6 + this.rnd() * (pod - 7);
        b.put(sd * (face - w / 2), y, zc + (this.rnd() - 0.5) * len * 0.8, w, 0.6 + this.rnd(), 1 + this.rnd() * 1.6, this.rnd(), 1, 0, 0);
      }
      b.put(sd * (face + back - 0.15), pod + hi * (0.3 + this.rnd() * 0.5), zc, 0.6, 0.5, tl + 0.4, seed, 1, 0, 0);
      if (this.rnd() < 0.3) b.put(sd * (face + back - 0.1), pod + 1, zc + tl * 0.48, 0.14, hi * 0.8, 0.14, 0, 2, 0, this.rnd());

      // Blade sign hung off the facade.
      if (this.rnd() < 0.78) {
        const sh = 4 + this.rnd() * 5, sw = sh * (0.2 + this.rnd() * 0.07), y = 5.2 + this.rnd() * 7;
        const x = sd * (face - sw / 2 - 0.35), z = zc + (this.rnd() - 0.5) * len * 0.6;
        const plain = this.rnd() < 0.3, cell = plain ? -1 : (this.rnd() * SIGN_CELLS) | 0;
        const red = cell === 3 || cell === 10, cool = cell === 4 || cell === 7 || cell === 11, dark = cell === 4 || cell === 6 || cell === 10 || cell === 13;
        const gain = plain ? 1.15 : 1.35;
        this.signs.put(x, y, z, sw, sh, 0.28, cell, gain, this.rnd() < 0.1 ? 0.1 + this.rnd() : 0, 0);
        b.put(sd * (face - 0.2), y + sh * 0.5, z, 0.9, 0.12, 0.12, 0, 1, 0, 0);
        const e = dark ? 0.16 : 0.42;
        this.addGlow(x, y + sh / 2, z + 0.3, sh * 0.85, e, e * (red ? 0.16 : cool ? 1.1 : 0.72), e * (red ? 0.08 : cool ? 1.3 : 0.4), 1.5);
      }
    }
    // Pavement lightbox and, sometimes, a big wall screen.
    const z = z0 - 6 - this.rnd() * 28;
    const ls = 1.1 + this.rnd() * 0.6;
    this.signs.put(sd * 10.4, 0.7, z, ls, ls * 1.25, 0.35, -1, 1.5, 0, 0);
    this.addGlow(sd * 10.4, 0.7 + ls * 0.6, z + 0.3, 2.2, 0.55, 0.44, 0.3, 1);
    if (this.rnd() < 0.35) {
      const cell = (this.rnd() * SIGN_CELLS) | 0, zz = z0 - 20;
      this.signs.put(sd * (WALL_X - 0.5), 8, zz, 0.3, 9, 4, cell, 1.2, 0, 1);
      this.addGlow(sd * (WALL_X - 0.9), 12, zz, 6, 0.3, 0.22, 0.13, 1);
    }
  }
}

function lampGeometry(): BufferGeometry {
  const pole = [0.045, 0.05, 0.055] as const;
  return new GeoBuilder()
    .cyl(0, 3.8, 0, 0.07, 7.6, 'y', pole, Mat.Dark, 8, 0.11)
    .box(0, 0.3, 0, 0.34, 0.6, 0.34, pole, Mat.Dark)
    .box(1.35, 7.55, 0, 2.8, 0.09, 0.12, pole, Mat.Dark)
    .box(2.5, 7.5, 0, 1.0, 0.12, 0.34, pole, Mat.Dark)
    .box(2.5, 7.42, 0, 0.9, 0.04, 0.26, [5, 3.3, 1.7], Mat.Emissive)
    .build();
}

function gantryGeometry(): BufferGeometry {
  const c = [0.05, 0.054, 0.058] as const, b = new GeoBuilder();
  for (const sd of [-1, 1]) {
    b.box(sd * 8.9, 3.9, 0, 0.3, 7.8, 0.3, c, Mat.Dark);
    b.box(sd * 8.9, 3.9, -0.9, 0.2, 7.8, 0.2, c, Mat.Dark);
  }
  for (const y of [6.9, 7.9]) for (const z of [0, -0.9]) b.box(0, y, z, 18, 0.14, 0.14, c, Mat.Dark);
  for (let i = -8; i < 8; i++) b.box(i * 1.1 + 0.55, 7.4, 0, 0.07, 1.45, 0.07, c, Mat.Dark, 0, 0, i % 2 ? 0.8 : -0.8);
  for (const x of [1.75, 5.25]) {
    b.box(x, 6.5, 0.1, 1.5, 0.9, 0.2, [0.02, 0.02, 0.02], Mat.Dark);
    b.box(x, 6.5, 0.22, 0.12, 0.5, 0.03, [0.5, 2.0, 1.7], Mat.Emissive);
    b.box(x, 6.3, 0.22, 0.42, 0.12, 0.03, [0.5, 2.0, 1.7], Mat.Emissive);
  }
  return b.build();
}
