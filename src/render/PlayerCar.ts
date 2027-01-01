import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Raycaster, ShaderMaterial, Vector3, type Texture, type Vector4 } from 'three';
import { GeoBuilder, Mat, type Rgb, type Section } from './GeoBuilder';
import { LightPool, MAIN_ONLY } from './Lights';
import { COMMON, FRAG_END, shared } from './shaders';
import { surfaceMaterial } from './SurfaceMaterial';
import { liveryTexture } from './textures';

const YEL: Rgb = [1.0, 0.50, 0.008];
const BLK: Rgb = [0.016, 0.018, 0.02];
const MET: Rgb = [0.07, 0.075, 0.08];
const LED: Rgb = [3.0, 0.10, 0.035];
const BLU: Rgb = [0.18, 1.35, 3.4];

type P2 = [number, number];
const hull = (z: number, yb: number, sill: number, wide: P2, shoulder: P2, deck: P2, yc: number): Section =>
  ({ z, pts: [[0, yb], [sill * 0.7, yb], [sill, yb + 0.05], wide, shoulder, deck, [deck[0] * 0.45, (deck[1] + yc * 2) / 3], [0, yc]] });

/** The painted skin: one continuous curve from nose to tail. */
function hullInto(b: GeoBuilder): GeoBuilder {
  return b.smoothLoft([
    hull(-2.32, 0.25, 0.44, [0.58, 0.32], [0.48, 0.385], [0.28, 0.4], 0.405),
    hull(-2.2, 0.19, 0.66, [0.82, 0.33], [0.72, 0.45], [0.42, 0.47], 0.46),
    hull(-1.85, 0.15, 0.84, [1.01, 0.42], [0.94, 0.68], [0.58, 0.63], 0.54),
    hull(-1.38, 0.14, 0.88, [1.07, 0.5], [1.01, 0.82], [0.68, 0.79], 0.62),
    hull(-0.8, 0.13, 0.86, [0.98, 0.44], [0.9, 0.74], [0.64, 0.75], 0.7),
    hull(-0.1, 0.13, 0.84, [0.93, 0.44], [0.88, 0.75], [0.68, 0.83], 0.8),
    hull(0.6, 0.13, 0.88, [1.01, 0.48], [0.96, 0.87], [0.74, 0.95], 0.86),
    hull(1.25, 0.15, 0.92, [1.12, 0.56], [1.06, 0.98], [0.8, 1.05], 0.88),
    hull(1.8, 0.24, 0.94, [1.12, 0.6], [1.05, 0.91], [0.78, 0.965], 0.86),
    hull(2.1, 0.34, 0.9, [1.08, 0.61], [1.0, 0.81], [0.72, 0.865], 0.83),
    hull(2.2, 0.42, 0.84, [0.97, 0.61], [0.88, 0.755], [0.62, 0.8], 0.785),
  ], YEL, Mat.Paint);
}

function bodyGeometry(): BufferGeometry {
  const b = hullInto(new GeoBuilder());

  // Domed glass canopy running back into the dark engine deck.
  const can = (z: number, w: number, y0: number, t: number, y1: number): Section =>
    ({ z, pts: [[0, y0], [w * 0.8, y0], [w, y0 + 0.02], [(w + t) / 2 + 0.05, y0 + (y1 - y0) * 0.58], [t, y1 - 0.03], [t * 0.5, y1], [0, y1 + 0.012]] });
  b.smoothLoft([
    can(-1.15, 0.42, 0.58, 0.3, 0.64), can(-0.7, 0.6, 0.66, 0.42, 0.87), can(-0.2, 0.67, 0.72, 0.46, 1.08), can(0.35, 0.68, 0.78, 0.47, 1.16),
    can(0.95, 0.63, 0.82, 0.44, 1.12), can(1.55, 0.56, 0.82, 0.4, 1.0), can(2.1, 0.55, 0.78, 0.45, 0.875),
  ], BLK, Mat.Glass);

  for (const sd of [-1, 1]) {
    // Flying buttress from windscreen pillar to tail.
    b.tube([[-0.45, sd * 0.56, 0.93, 0.03, 0.03], [-0.1, sd * 0.56, 1.06, 0.055, 0.045], [0.4, sd * 0.57, 1.11, 0.08, 0.055], [1.0, sd * 0.6, 1.06, 0.1, 0.07], [1.6, sd * 0.63, 0.96, 0.1, 0.07], [2.08, sd * 0.62, 0.84, 0.07, 0.04]], YEL, Mat.Paint);
    b.rbox(sd * 0.27, 1.17, 0.45, 0.24, 0.075, 0.62, 0.035, YEL, Mat.Paint, 0.02);
    b.rbox(sd * 0.27, 1.17, 0.755, 0.17, 0.035, 0.03, 0.012, BLK, Mat.Dark);

    // Wheel wells with painted lips, intake, skirt, mirror pod.
    b.cyl(sd * 0.96, 0.37, -1.38, 0.395, 0.24, 'x', BLK, Mat.Dark, 32);
    b.cyl(sd * 1.0, 0.37, 1.35, 0.41, 0.25, 'x', BLK, Mat.Dark, 32);
    b.arch(sd * 1.04, 0.37, -1.38, 0.405, 0.045, YEL, Mat.Paint);
    b.arch(sd * 1.08, 0.37, 1.35, 0.43, 0.052, YEL, Mat.Paint);
    b.rbox(sd * 0.97, 0.63, 0.5, 0.1, 0.2, 0.52, 0.05, BLK, Mat.Dark, 0, sd * 0.11);
    b.rbox(sd * 0.92, 0.17, 0, 0.17, 0.1, 2.0, 0.045, BLK, Mat.Dark);
    b.rbox(sd * 0.94, 0.9, -0.5, 0.23, 0.095, 0.14, 0.046, YEL, Mat.Paint, 0, sd * -0.2);
    b.rbox(sd * 0.83, 0.85, -0.5, 0.14, 0.03, 0.06, 0.014, BLK, Mat.Dark, 0, 0, sd * 0.5);

    // Bumper corners wrapping round under the lights.
    b.tube([[1.72, sd * 1.05, 0.42, 0.04, 0.05], [1.95, sd * 1.04, 0.44, 0.07, 0.085], [2.14, sd * 0.97, 0.45, 0.1, 0.085], [2.25, sd * 0.87, 0.45, 0.1, 0.06]], YEL, Mat.Paint);
    b.rbox(sd * 0.96, 0.31, 2.06, 0.2, 0.1, 0.34, 0.045, BLK, Mat.Dark, 0, sd * 0.25);
  }
  // Engine deck louvres following the glass down to the tail.
  for (let i = 0; i < 7; i++) b.rbox(0, 1.135 - i * 0.021 - i * i * 0.0028, 0.92 + i * 0.165, 0.74 - i * 0.022, 0.03, 0.09, 0.014, MET, Mat.Dark, 0.16 + i * 0.03);
  b.rbox(0, 1.1, 1.3, 0.042, 0.03, 0.62, 0.014, [2.2, 0.08, 0.03], Mat.Tail, 0.155);

  // Soft ducktail lip over a recessed, pill-shaped light panel.
  b.rbox(0, 0.825, 2.15, 1.5, 0.05, 0.2, 0.025, YEL, Mat.Paint, 0.1);
  b.rbox(0, 0.675, 2.18, 1.88, 0.2, 0.1, 0.05, BLK, Mat.Dark);
  b.rbox(0, 0.42, 2.14, 1.56, 0.34, 0.2, 0.09, BLK, Mat.Dark);
  const led = (x: number, y: number, w: number, h: number, c: Rgb): void => {
    // The bar sweeps forward at its ends, so each segment sits on a curve.
    const k = Math.max(0, Math.abs(x) - 0.55);
    b.rbox(x, y, 2.24 - k * k * 0.34, w, h, 0.03, 0.012, c, Mat.Tail, 0, Math.sign(x) * k * 0.68);
  };
  for (const sd of [-1, 1]) {
    for (let i = 0; i < 9; i++) {
      const x = sd * (0.29 + i * 0.072), edge = i === 8 ? 0.86 : 1;
      led(x, 0.705, 0.058, 0.075 * edge, LED);
      if (i > 2) led(x, 0.622, 0.058, 0.042 * edge, [1.7, 0.05, 0.02]);
    }
  }
  for (let i = -3; i <= 3; i++) led(i * 0.072, 0.715, 0.058, 0.022, [1.9, 0.06, 0.02]);

  b.rbox(0, 0.24, 2.06, 1.56, 0.06, 0.46, 0.03, BLK, Mat.Dark, -0.2);
  for (let i = -3; i <= 3; i++) b.rbox(i * 0.11, 0.235, 2.14, 0.026, 0.14, 0.4, 0.012, MET, Mat.Dark, -0.15);

  // Twin thrusters: round nacelle, glowing ring, dim core.
  for (const sd of [-1, 1]) {
    const x = sd * 0.5;
    b.cyl(x, 0.4, 2.17, 0.19, 0.22, 'z', MET, Mat.Dark, 36, 0.21);
    b.cyl(x, 0.4, 2.215, 0.16, 0.14, 'z', [0.004, 0.03, 0.075], Mat.Thruster, 36);
    b.ring(x, 0.4, 2.288, 0.148, 0.018, BLU, Mat.Thruster);
    b.ring(x, 0.4, 2.29, 0.086, 0.009, [0.07, 0.6, 1.6], Mat.Thruster);
    for (let k = 0; k < 3; k++) b.rbox(sd * (0.79 + k * 0.088), 0.345 + k * 0.014, 2.262 - k * 0.045, 0.066, 0.03, 0.03, 0.013, BLU, Mat.Thruster, 0, sd * 0.4, sd * 0.14);
  }
  // Nose lights, seen in the road ahead and when the car spins.
  for (const sd of [-1, 1]) b.rbox(sd * 0.68, 0.47, -2.1, 0.34, 0.035, 0.1, 0.016, [2.6, 2.9, 3.2], Mat.Emissive, 0, sd * -0.5);
  return b.build();
}

function wheelGeometry(): BufferGeometry {
  const b = new GeoBuilder().cyl(0, 0, 0, 0.36, 0.36, 'x', [0.014, 0.014, 0.015], Mat.Dark, 36);
  b.cyl(0, 0, 0, 0.25, 0.372, 'x', [0.07, 0.074, 0.078], Mat.Dark, 28);
  for (let i = 0; i < 5; i++) b.box(0, 0, 0, 0.385, 0.49, 0.055, [0.5, 0.52, 0.54], Mat.Dark, (i * Math.PI) / 5);
  return b.build();
}

/** "07" livery. Each panel is a small grid draped over the curved skin by raycast. */
function decals(): Mesh {
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
  const skin = new Mesh(hullInto(new GeoBuilder()).build(), new MeshBasicMaterial());
  const ray = new Raycaster(), from = new Vector3(), N = 8;
  const drape = (at: (u: number, v: number, o: Vector3) => void, dir: Vector3, u0: number, v0: number, u1: number, v1: number): void => {
    const base = pos.length / 3;
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      at(i / N, j / N, from);
      ray.set(from, dir);
      const h = ray.intersectObject(skin)[0], n = h?.face?.normal ?? dir, p = h?.point ?? from;
      pos.push(p.x + n.x * 0.006, p.y + n.y * 0.006, p.z + n.z * 0.006);
      nor.push(n.x, n.y, n.z);
      uv.push(u0 + (u1 - u0) * (i / N), v0 + (v1 - v0) * (j / N));
      if (i < N && j < N) {
        const k = base + j * (N + 1) + i;
        idx.push(k, k + 1, k + N + 2, k, k + N + 2, k + N + 1);
      }
    }
  };
  // Right haunch, read from behind.
  drape((u, v, o) => o.set(0.735 + u * 0.27, 3, 2.0 - v * 0.62), new Vector3(0, -1, 0), 0.02, 0.06, 0.46, 1);
  // Doors.
  drape((u, v, o) => o.set(3, 0.42 + v * 0.34, 0.26 - u * 0.56), new Vector3(-1, 0, 0), 0.51, 0.3, 0.84, 1);
  drape((u, v, o) => o.set(-3, 0.42 + v * 0.34, -0.3 + u * 0.56), new Vector3(1, 0, 0), 0.51, 0.3, 0.84, 1);
  skin.geometry.dispose();
  // Plate.
  const k = pos.length / 3;
  pos.push(-0.17, 0.46, 2.246, 0.17, 0.46, 2.246, 0.17, 0.56, 2.246, -0.17, 0.56, 2.246);
  for (let i = 0; i < 4; i++) nor.push(0, 0, 1);
  uv.push(0.52, 0.03, 0.87, 0.03, 0.87, 0.25, 0.52, 0.25);
  idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  const m = new ShaderMaterial({
    uniforms: { ...shared, map: { value: liveryTexture() } },
    transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vN, vW;
      void main(){ vUv = uv; vN = mat3(modelMatrix) * normal; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: COMMON + /* glsl */ `
      uniform sampler2D map; varying vec2 vUv; varying vec3 vN, vW;
      void main(){
        vec4 t = texture2D(map, vUv); if (t.a < 0.03) discard;
        gl_FragColor = vec4(t.rgb * irradiance(normalize(vN), vW), t.a);
        ${FRAG_END}
      }`,
  });
  return new Mesh(g, m);
}

const WHEELS = [[-0.925, -1.38], [0.925, -1.38], [-0.965, 1.35], [0.965, 1.35]] as const;

export class PlayerCar {
  readonly group = new Group();
  readonly lights: LightPool;
  private readonly body = new Group();
  private readonly wheels: InstancedMesh;
  private readonly state: Vector4;
  private readonly m = new Matrix4();
  private readonly t = new Matrix4();
  private roll = 0;

  constructor(noise: Texture) {
    const mat = surfaceMaterial(false);
    this.state = mat.uniforms.uState.value as Vector4;
    const shell = new Mesh(bodyGeometry(), mat);
    const livery = decals();
    livery.layers.set(MAIN_ONLY);
    livery.renderOrder = 3;
    this.body.add(shell, livery);
    this.wheels = new InstancedMesh(wheelGeometry(), mat, 4);
    this.wheels.instanceMatrix.setUsage(DynamicDrawUsage);
    this.group.add(this.body, this.wheels);
    this.group.traverse((o) => { o.frustumCulled = false; });
    this.lights = new LightPool(7, noise);
  }

  update(dt: number, time: number, x: number, v: number, steer: number, brake: number, pitch: number, roll: number, yaw: number, boost: number): void {
    this.group.position.x = x;
    this.group.rotation.y = yaw;
    const buzz = Math.sin(time * 71) * 0.0022 * Math.min(1, v / 50);
    this.body.position.y = buzz;
    this.body.rotation.set(pitch, 0, roll);

    this.roll = (this.roll - (v / 0.36) * dt) % (Math.PI * 2);
    for (let i = 0; i < 4; i++) {
      this.m.makeRotationY(i < 2 ? -steer * 0.22 : 0);
      this.t.makeRotationX(this.roll);
      this.m.multiply(this.t);
      this.m.setPosition(WHEELS[i][0], 0.36, WHEELS[i][1]);
      this.wheels.setMatrixAt(i, this.m);
    }
    this.wheels.instanceMatrix.needsUpdate = true;

    const flick = 0.94 + 0.06 * Math.sin(time * 53) * Math.sin(time * 31);
    const th = (0.75 + boost * 0.9) * flick;
    this.state.set(brake, 0, 0, th);

    // Glow sprites follow the yawed body.
    const L = this.lights, c = Math.cos(yaw), s = Math.sin(yaw);
    const r = 0.17 + brake * 0.62;
    for (let i = 0; i < 2; i++) {
      const sd = i ? 1 : -1;
      const lx = sd * 0.5, tx = sd * 0.6, z = 2.3;
      L.set(i, x + lx * c + z * s, 0.4 + buzz, z * c - lx * s, 0.52, 0.01 * th, 0.10 * th, 0.30 * th, 0.9);
      L.set(2 + i, x + tx * c + z * s, 0.7 + pitch * 2, z * c - tx * s, 0.85, r * 1.5, r * 0.05, r * 0.02, 0.55);
      L.set(4 + i, x + sd * 0.95 * c + z * s, 0.36, z * c - sd * 0.95 * s, 0.26, 0.01, 0.1 * th, 0.3 * th, 0);
    }
    L.set(6, x + 2.3 * s, 0.72, 2.3 * c, 1.9, r * 0.5, r * 0.012, 0, 0);
    L.commit();
  }
}
