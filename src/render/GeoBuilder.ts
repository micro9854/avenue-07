import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, Euler, Matrix4, Quaternion, TorusGeometry, Vector3 } from 'three';

/** Per-vertex surface type understood by the vehicle/prop shader. */
export const enum Mat { Paint, Dark, Emissive, Tail, BlinkL, BlinkR, Thruster, Glass }

export type Rgb = readonly [number, number, number];
export interface Section { z: number; pts: readonly (readonly [number, number])[] }

/** Collects flat-shaded parts into one geometry so a whole car is one draw. */
export class GeoBuilder {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private kind: number[] = [];

  add(g: BufferGeometry, m: Matrix4, col: Rgb, kind: Mat): this {
    const src = g.index ? g.toNonIndexed() : g;
    src.applyMatrix4(m);
    const p = src.getAttribute('position');
    const n = src.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      this.nor.push(n.getX(i), n.getY(i), n.getZ(i));
      this.col.push(col[0], col[1], col[2]);
      this.kind.push(kind);
    }
    return this;
  }

  box(x: number, y: number, z: number, sx: number, sy: number, sz: number, col: Rgb, kind: Mat, rx = 0, ry = 0, rz = 0): this {
    return this.add(new BoxGeometry(sx, sy, sz), xf(x, y, z, rx, ry, rz), col, kind);
  }

  /** Box with rounded edges, for bodywork details. */
  rbox(x: number, y: number, z: number, sx: number, sy: number, sz: number, r: number, col: Rgb, kind: Mat, rx = 0, ry = 0, rz = 0): this {
    return this.add(new RoundedBoxGeometry(sx, sy, sz, r < 0.02 ? 1 : 2, Math.min(r, sx / 2, sy / 2, sz / 2)), xf(x, y, z, rx, ry, rz), col, kind);
  }

  /** Part of a torus standing in the yz plane: a wheel-arch lip. */
  arch(x: number, y: number, z: number, r: number, tube: number, col: Rgb, kind: Mat): this {
    return this.add(new TorusGeometry(r, tube, 8, 24, Math.PI * 1.16), xf(x, y, z, 0, Math.PI / 2, 0).multiply(xf(0, 0, 0, 0, 0, -Math.PI * 0.08)), col, kind);
  }

  /** Rounded bar following a path of [z, x, y, halfWidth, halfHeight]. */
  tube(path: readonly (readonly [number, number, number, number, number])[], col: Rgb, kind: Mat): this {
    return this.skin(path.map(([z, x, y, w, h]) => Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      return new Vector3(x + Math.cos(a) * w, y + Math.sin(a) * h, z);
    })), 2, 5, col, kind);
  }

  /** Like loft(), but the outline and the sections are splined into a curved skin. */
  smoothLoft(sections: readonly Section[], col: Rgb, kind: Mat, subP = 4, subZ = 5): this {
    return this.skin(sections.map((s) => {
      const r = s.pts.map(([x, y]) => new Vector3(x, y, s.z));
      for (let i = s.pts.length - 2; i > 0; i--) r.push(new Vector3(-s.pts[i][0], s.pts[i][1], s.z));
      return r;
    }), subP, subZ, col, kind);
  }

  private skin(ctrl: Vector3[][], subP: number, subZ: number, col: Rgb, kind: Mat): this {
    const m = ctrl[0].length, n = m * subP;
    const around = ctrl.map((r) => Array.from({ length: n }, (_, i) => {
      const k = Math.floor(i / subP);
      return spline(r[(k + m - 1) % m], r[k], r[(k + 1) % m], r[(k + 2) % m], (i % subP) / subP);
    }));
    const last = around.length - 1, rows: Vector3[][] = [];
    for (let k = 0; k < last; k++) {
      for (let s = 0; s < subZ; s++) {
        rows.push(around[k].map((p, j) => spline(around[Math.max(0, k - 1)][j], p, around[k + 1][j], around[Math.min(last, k + 2)][j], s / subZ)));
      }
    }
    rows.push(around[last]);
    const R = rows.length, du = new Vector3(), dv = new Vector3();
    const nor = rows.map((r, k) => r.map((_, j) => {
      du.subVectors(r[(j + 1) % n], r[(j + n - 1) % n]);
      dv.subVectors(rows[Math.min(R - 1, k + 1)][j], rows[Math.max(0, k - 1)][j]);
      return new Vector3().crossVectors(du, dv).normalize();
    }));
    const put = (k: number, j: number): void => {
      const p = rows[k][j], q = nor[k][j];
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(q.x, q.y, q.z);
      this.col.push(col[0], col[1], col[2]);
      this.kind.push(kind);
    };
    for (let k = 0; k + 1 < R; k++) for (let j = 0; j < n; j++) {
      const i = (j + 1) % n;
      put(k, j); put(k, i); put(k + 1, i);
      put(k, j); put(k + 1, i); put(k + 1, j);
    }
    for (const [r, flip] of [[rows[R - 1], false], [rows[0], true]] as const) {
      const c = r.reduce((a, p) => a.add(p), new Vector3()).divideScalar(n);
      for (let j = 0; j < n; j++) {
        const a = r[j], b = r[(j + 1) % n];
        if (flip) this.tri(c, b, a, col, kind);
        else this.tri(c, a, b, col, kind);
      }
    }
    return this;
  }

  /** Cylinder whose axis points along `axis`. */
  cyl(x: number, y: number, z: number, r: number, len: number, axis: 'x' | 'y' | 'z', col: Rgb, kind: Mat, seg = 16, r2 = r): this {
    return this.add(new CylinderGeometry(r, r2, len, seg),
      xf(x, y, z, axis === 'z' ? Math.PI / 2 : 0, 0, axis === 'x' ? Math.PI / 2 : 0), col, kind);
  }

  ring(x: number, y: number, z: number, r: number, tube: number, col: Rgb, kind: Mat): this {
    return this.add(new TorusGeometry(r, tube, 8, 28), xf(x, y, z, 0, 0, 0), col, kind);
  }

  /** Skins mirrored half outlines (bottom centre, round the right side, top centre). */
  loft(sections: readonly Section[], col: Rgb, kind: Mat, mirrorX = true, dx = 0): this {
    const rings = sections.map((s) => {
      const r = s.pts.map(([x, y]) => new Vector3(x + dx, y, s.z));
      if (mirrorX) for (let i = s.pts.length - 2; i > 0; i--) r.push(new Vector3(dx - s.pts[i][0], s.pts[i][1], s.z));
      return r;
    });
    const n = rings[0].length;
    for (let k = 0; k + 1 < rings.length; k++) {
      for (let j = 0; j < n; j++) {
        const j2 = (j + 1) % n;
        const a = rings[k][j], b = rings[k][j2], c = rings[k + 1][j2], d = rings[k + 1][j];
        this.tri(a, b, c, col, kind);
        this.tri(a, c, d, col, kind);
      }
    }
    const nose = rings[0], tail = rings[rings.length - 1];
    for (let j = 1; j + 1 < n; j++) {
      this.tri(tail[0], tail[j], tail[j + 1], col, kind);
      this.tri(nose[0], nose[j + 1], nose[j], col, kind);
    }
    return this;
  }

  private tri(a: Vector3, b: Vector3, c: Vector3, col: Rgb, kind: Mat): void {
    const n = b.clone().sub(a).cross(c.clone().sub(a));
    if (n.lengthSq() < 1e-10) return;
    n.normalize();
    for (const v of [a, b, c]) {
      this.pos.push(v.x, v.y, v.z);
      this.nor.push(n.x, n.y, n.z);
      this.col.push(col[0], col[1], col[2]);
      this.kind.push(kind);
    }
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('aCol', new BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('aKind', new BufferAttribute(new Float32Array(this.kind), 1));
    return g;
  }
}

/** Uniform Catmull-Rom. */
function spline(a: Vector3, b: Vector3, c: Vector3, d: Vector3, t: number): Vector3 {
  const t2 = t * t, t3 = t2 * t;
  const w0 = (-t3 + 2 * t2 - t) / 2, w1 = (3 * t3 - 5 * t2 + 2) / 2, w2 = (-3 * t3 + 4 * t2 + t) / 2, w3 = (t3 - t2) / 2;
  return new Vector3(
    a.x * w0 + b.x * w1 + c.x * w2 + d.x * w3,
    a.y * w0 + b.y * w1 + c.y * w2 + d.y * w3,
    a.z * w0 + b.z * w1 + c.z * w2 + d.z * w3,
  );
}

function xf(x: number, y: number, z: number, rx: number, ry: number, rz: number): Matrix4 {
  return new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz)), new Vector3(1, 1, 1));
}
