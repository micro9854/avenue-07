import { DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, type BufferGeometry, type Texture } from 'three';
import { MAX_TRAFFIC, lerp } from '../game/config';
import { Kind, type Vehicle } from '../game/Traffic';
import { GeoBuilder, Mat, type Rgb, type Section } from './GeoBuilder';
import { LightPool } from './Lights';
import { surfaceMaterial } from './SurfaceMaterial';

const W: Rgb = [1, 1, 1];
const D: Rgb = [0.014, 0.015, 0.017];
const RED: Rgb = [1.9, 0.07, 0.03];
const AMB: Rgb = [1.6, 0.62, 0.06];
const HEAD: Rgb = [2.6, 2.5, 2.2];
const PAINT: readonly Rgb[] = [[0.03, 0.033, 0.037], [0.2, 0.21, 0.22], [0.26, 0.025, 0.018], [0.05, 0.085, 0.11], [0.34, 0.33, 0.3], [0.11, 0.075, 0.05]];

function wheels(b: GeoBuilder, x: number, zs: readonly number[], r = 0.35): void {
  for (const z of zs) for (const sd of [-1, 1]) b.cyl(sd * x, r, z, r, 0.26, 'x', D, Mat.Dark, 12);
}

/** Opaque patch under the car: cheap contact shadow in the same draw call. */
function shadow(b: GeoBuilder, w: number, l: number): void {
  b.box(0, 0.045, 0, w, 0.02, l, [0.002, 0.002, 0.002], Mat.Dark);
}

function indicators(b: GeoBuilder, x: number, y: number, z: number, h: number, front: number): void {
  b.box(-x, y, z, 0.1, h, 0.05, AMB, Mat.BlinkL);
  b.box(x, y, z, 0.1, h, 0.05, AMB, Mat.BlinkR);
  b.box(-x, y, front, 0.1, 0.1, 0.05, AMB, Mat.BlinkL);
  b.box(x, y, front, 0.1, 0.1, 0.05, AMB, Mat.BlinkR);
  // Side repeaters keep a lane change readable from a diagonal view.
  b.box(-x - 0.09, y, z - 0.35, 0.03, 0.06, 0.34, AMB, Mat.BlinkL);
  b.box(x + 0.09, y, z - 0.35, 0.03, 0.06, 0.34, AMB, Mat.BlinkR);
}

function sedan(): BufferGeometry {
  const b = new GeoBuilder();
  const s = (z: number, yb: number, w: number, ym: number, t: number, yt: number): Section => ({ z, pts: [[0, yb], [w * 0.94, yb], [w, ym], [t, yt], [0, yt + 0.02]] });
  b.loft([s(-2.25, 0.3, 0.72, 0.48, 0.6, 0.58), s(-1.7, 0.22, 0.92, 0.58, 0.76, 0.8), s(-0.6, 0.2, 0.94, 0.64, 0.8, 0.9), s(1.2, 0.2, 0.95, 0.68, 0.8, 0.96), s(2.05, 0.26, 0.93, 0.68, 0.78, 0.98), s(2.25, 0.34, 0.88, 0.66, 0.74, 0.9)], W, Mat.Paint);
  const c = (z: number, w: number, y0: number, t: number, y1: number): Section => ({ z, pts: [[0, y0], [w, y0], [t, y1], [0, y1 + 0.02]] });
  b.loft([c(-1.0, 0.76, 0.84, 0.66, 0.88), c(-0.25, 0.78, 0.88, 0.6, 1.38), c(0.9, 0.78, 0.92, 0.6, 1.42), c(1.85, 0.74, 0.94, 0.6, 1.0)], D, Mat.Glass);
  b.box(0, 1.42, 0.35, 1.12, 0.035, 1.05, W, Mat.Paint);
  b.box(0, 0.72, 2.235, 1.66, 0.14, 0.05, D, Mat.Dark);
  b.box(0, 0.745, 2.265, 1.2, 0.03, 0.02, RED, Mat.Tail);
  for (const sd of [-1, 1]) {
    b.box(sd * 0.62, 0.72, 2.265, 0.3, 0.1, 0.03, RED, Mat.Tail);
    b.box(sd * 0.62, 0.6, -2.16, 0.34, 0.06, 0.08, HEAD, Mat.Emissive);
  }
  b.box(0, 0.4, 2.2, 1.5, 0.2, 0.1, D, Mat.Dark);
  b.box(0, 0.52, 2.262, 0.4, 0.1, 0.01, [0.3, 0.3, 0.28], Mat.Dark);
  indicators(b, 0.84, 0.72, 2.25, 0.12, -2.12);
  wheels(b, 0.82, [-1.38, 1.38]);
  shadow(b, 1.9, 4.5);
  return b.build();
}

function van(): BufferGeometry {
  const b = new GeoBuilder();
  const s = (z: number, yb: number, w: number, ym: number, t: number, yt: number): Section => ({ z, pts: [[0, yb], [w * 0.95, yb], [w, ym], [t, yt], [0, yt + 0.03]] });
  b.loft([s(-2.6, 0.34, 0.86, 0.62, 0.78, 0.92), s(-2.2, 0.28, 0.99, 0.8, 0.88, 1.2), s(-1.3, 0.26, 1.01, 1.1, 0.88, 2.0), s(-0.8, 0.26, 1.02, 1.1, 0.9, 2.14), s(2.45, 0.26, 1.02, 1.1, 0.9, 2.14), s(2.6, 0.32, 0.98, 1.1, 0.86, 2.04)], W, Mat.Paint);
  b.box(0, 1.62, -1.72, 1.56, 0.06, 0.96, D, Mat.Glass, 0.75);
  b.box(0, 1.6, 2.6, 1.5, 0.56, 0.05, D, Mat.Glass);
  for (const sd of [-1, 1]) b.box(sd * 0.99, 1.6, 0.2, 0.06, 0.5, 3.6, D, Mat.Glass, 0, 0, sd * 0.13);
  b.box(0, 0.46, 2.6, 1.9, 0.26, 0.1, D, Mat.Dark);
  b.box(0, 0.94, 2.62, 1.3, 0.03, 0.03, RED, Mat.Tail);
  for (const sd of [-1, 1]) {
    b.box(sd * 0.82, 1.14, 2.62, 0.14, 0.62, 0.05, RED, Mat.Tail);
    b.box(sd * 0.72, 0.78, -2.52, 0.3, 0.09, 0.12, HEAD, Mat.Emissive);
  }
  indicators(b, 0.83, 0.72, 2.6, 0.16, -2.5);
  wheels(b, 0.88, [-1.7, 1.65], 0.37);
  shadow(b, 2.0, 5.2);
  return b.build();
}

function truck(): BufferGeometry {
  const b = new GeoBuilder();
  b.box(0, 2.15, 1.05, 2.48, 2.9, 7.2, W, Mat.Paint);
  for (const sd of [-1, 1]) {
    for (let i = 0; i < 8; i++) b.box(sd * 1.25, 2.15, -2.1 + i * 0.9, 0.05, 2.7, 0.08, [0.6, 0.6, 0.6], Mat.Paint);
    b.box(sd * 1.17, 2.15, 4.66, 0.09, 2.8, 0.06, [0.5, 0.5, 0.5], Mat.Paint);
    b.box(sd * 0.95, 0.72, 4.68, 0.4, 0.2, 0.06, RED, Mat.Tail);
    b.box(sd * 1.12, 2.1, 4.69, 0.05, 1.7, 0.03, [1.3, 0.05, 0.02], Mat.Tail);
    b.box(sd * 0.85, 0.85, -4.66, 0.34, 0.14, 0.08, HEAD, Mat.Emissive);
    b.box(sd * 1.0, 3.5, 4.68, 0.16, 0.06, 0.04, RED, Mat.Tail);
  }
  b.box(0, 2.15, 4.665, 0.05, 2.7, 0.04, D, Mat.Dark);
  b.box(0, 0.72, 1, 2.1, 0.22, 7.2, D, Mat.Dark);
  b.box(0, 0.5, 4.5, 2.3, 0.16, 0.14, [0.1, 0.1, 0.1], Mat.Dark);
  b.box(0, 1.65, -3.7, 2.36, 2.2, 1.9, W, Mat.Paint);
  b.box(0, 2.1, -4.66, 2.1, 0.85, 0.06, D, Mat.Glass);
  indicators(b, 1.16, 0.95, 4.68, 0.16, -4.66);
  wheels(b, 1.05, [-3.6, 2.4, 3.5], 0.48);
  shadow(b, 2.5, 9.4);
  return b.build();
}

const TAIL = [[0.62, 0.72, 2.35, 0.95], [0.82, 1.14, 2.7, 1.15], [0.95, 0.8, 4.8, 1.25]] as const;

/** All traffic in three instanced draws, one per body type. */
export class TrafficMesh {
  readonly group = new Group();
  readonly lights: LightPool;
  private readonly meshes: InstancedMesh[] = [];
  private readonly mats: Float32Array[] = [];
  private readonly state: InstancedBufferAttribute[] = [];
  private readonly tint: InstancedBufferAttribute[] = [];
  private readonly n = new Int32Array(3);

  constructor(noise: Texture) {
    const mat = surfaceMaterial(true);
    for (const g of [sedan(), van(), truck()]) {
      const st = new InstancedBufferAttribute(new Float32Array(MAX_TRAFFIC * 4), 4).setUsage(DynamicDrawUsage);
      const ti = new InstancedBufferAttribute(new Float32Array(MAX_TRAFFIC * 3), 3).setUsage(DynamicDrawUsage);
      g.setAttribute('aState', st);
      g.setAttribute('aTint', ti);
      const m = new InstancedMesh(g, mat, MAX_TRAFFIC);
      m.instanceMatrix.setUsage(DynamicDrawUsage);
      m.frustumCulled = false;
      this.meshes.push(m);
      this.mats.push(m.instanceMatrix.array as Float32Array);
      this.state.push(st);
      this.tint.push(ti);
      this.group.add(m);
    }
    this.lights = new LightPool(MAX_TRAFFIC * 3, noise);
  }

  update(cars: readonly Vehicle[], playerS: number, alpha: number, time: number): void {
    const n = this.n, L = this.lights;
    n.fill(0);
    const blinkOn = time * 2.6 % 1 < 0.55 ? 1 : 0;
    for (let i = 0; i < cars.length; i++) {
      const v = cars[i], li = i * 3;
      if (!v.active) {
        L.hide(li); L.hide(li + 1); L.hide(li + 2);
        continue;
      }
      const k: Kind = v.kind, j = n[k]++;
      const x = lerp(v.prevX, v.x, alpha), z = -(lerp(v.prevS, v.s, alpha) - playerS);
      const c = Math.cos(v.yaw), s = Math.sin(v.yaw);
      const m = this.mats[k], o = j * 16;
      m[o] = c; m[o + 1] = 0; m[o + 2] = -s; m[o + 3] = 0;
      m[o + 4] = 0; m[o + 5] = 1; m[o + 6] = 0; m[o + 7] = 0;
      m[o + 8] = s; m[o + 9] = 0; m[o + 10] = c; m[o + 11] = 0;
      m[o + 12] = x; m[o + 13] = 0; m[o + 14] = z; m[o + 15] = 1;
      const lb = v.hit ? blinkOn : v.signal < 0 ? blinkOn : 0, rb = v.hit ? blinkOn : v.signal > 0 ? blinkOn : 0;
      const st = this.state[k].array as Float32Array, q = j * 4;
      st[q] = v.brake; st[q + 1] = lb; st[q + 2] = rb; st[q + 3] = 1;
      const ti = this.tint[k].array as Float32Array, p = PAINT[v.paint], w = j * 3;
      ti[w] = p[0]; ti[w + 1] = p[1]; ti[w + 2] = p[2];

      const t = TAIL[k], r = 0.3 + v.brake * 0.75;
      for (let e = 0; e < 2; e++) {
        const lx = e ? t[0] : -t[0];
        L.set(li + e, x + lx * c + t[2] * s, t[1], z + t[2] * c - lx * s, t[3] + v.brake * 0.5, r * 1.6, r * 0.06, r * 0.025, 1.3);
      }
      if (lb || rb) {
        const lx = (rb ? 1 : -1) * (t[0] + 0.2);
        L.set(li + 2, x + lx * c + t[2] * s, t[1], z + t[2] * c - lx * s, 1.3, 1.1, 0.46, 0.05, 1);
      } else L.hide(li + 2);
    }
    for (let k = 0; k < 3; k++) {
      this.meshes[k].count = n[k];
      this.meshes[k].instanceMatrix.needsUpdate = true;
      this.state[k].needsUpdate = true;
      this.tint[k].needsUpdate = true;
    }
    L.commit();
  }
}
