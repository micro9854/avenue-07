import { AdditiveBlending, BufferAttribute, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial } from 'three';
import { MAIN_ONLY } from './Lights';
import { ADD_END } from './shaders';

const N = 220;

/** Ring-buffer pool shared by impact sparks and tyre spray. One draw call. */
export class Particles {
  readonly mesh: Mesh;
  private readonly p = new Float32Array(N * 4); // xyz, size
  private readonly v = new Float32Array(N * 4); // velocity, type (0 spark, 1 spray)
  private readonly c = new Float32Array(N * 4); // rgb, life 0..1
  private readonly rate = new Float32Array(N);
  private readonly attrs: InstancedBufferAttribute[];
  private head = 0;

  constructor() {
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.attrs = [this.p, this.v, this.c].map((a) => new InstancedBufferAttribute(a, 4).setUsage(DynamicDrawUsage));
    g.setAttribute('aP', this.attrs[0]);
    g.setAttribute('aV', this.attrs[1]);
    g.setAttribute('aC', this.attrs[2]);
    g.instanceCount = N;
    this.mesh = new Mesh(g, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec4 aP, aV, aC; varying vec2 vUv; varying vec4 vC; varying float vK;
        void main(){
          vec4 mv = viewMatrix * vec4(aP.xyz, 1.0);
          vec3 vv = (viewMatrix * vec4(aV.xyz, 0.0)).xyz;
          if (aV.w < 0.5) {
            vec2 d = length(vv.xy) > 0.01 ? normalize(vv.xy) : vec2(0.0, 1.0);
            mv.xy += d * position.y * aP.w * (1.0 + length(vv) * 0.35) + vec2(-d.y, d.x) * position.x * aP.w * 0.28;
          } else mv.xy += position.xy * aP.w;
          vUv = position.xy; vC = aC; vK = aV.w;
          gl_Position = aC.a > 0.0 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv; varying vec4 vC; varying float vK;
        void main(){
          float r = dot(vUv, vUv); if (r > 1.0) discard;
          float a = (1.0 - r); a *= a * vC.a;
          gl_FragColor = vec4(vC.rgb * a, 1.0);
          ${ADD_END}
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 25;
    this.mesh.layers.set(MAIN_ONLY);
  }

  private emit(type: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, r: number, g: number, b: number, life: number): void {
    const i = this.head, k = i * 4;
    this.head = (i + 1) % N;
    this.p[k] = x; this.p[k + 1] = y; this.p[k + 2] = z; this.p[k + 3] = size;
    this.v[k] = vx; this.v[k + 1] = vy; this.v[k + 2] = vz; this.v[k + 3] = type;
    this.c[k] = r; this.c[k + 1] = g; this.c[k + 2] = b; this.c[k + 3] = 1;
    this.rate[i] = 1 / life;
  }

  sparks(x: number, z: number, count: number, side: number): void {
    for (let i = 0; i < count; i++) {
      const hot = 0.5 + Math.random() * 0.5;
      this.emit(0, x, 0.45 + Math.random() * 0.4, z + (Math.random() - 0.5) * 1.4,
        side * Math.random() * 7 + (Math.random() - 0.5) * 5, 1 + Math.random() * 6.5, 3 + Math.random() * 11,
        0.035 + Math.random() * 0.035, 6 * hot, 3 * hot * hot, 0.7 * hot, 0.35 + Math.random() * 0.6);
    }
  }

  spray(x: number, z: number, speed: number, gain: number): void {
    const q = gain * (0.026 + 0.02 * Math.random());
    this.emit(1, x + (Math.random() - 0.5) * 0.3, 0.18, z, (Math.random() - 0.5) * 1.6, 0.9 + Math.random() * 1.1, speed * (0.3 + Math.random() * 0.2),
      0.22 + Math.random() * 0.2, q * 1.15, q, q * 0.9, 0.38 + Math.random() * 0.25);
  }

  update(dt: number): void {
    const p = this.p, v = this.v, c = this.c;
    for (let i = 0; i < N; i++) {
      const k = i * 4;
      if (c[k + 3] <= 0) continue;
      c[k + 3] -= this.rate[i] * dt;
      p[k] += v[k] * dt; p[k + 1] += v[k + 1] * dt; p[k + 2] += v[k + 2] * dt;
      if (v[k + 3] === 0) {
        v[k + 1] -= 15 * dt;
        if (p[k + 1] < 0.03) { p[k + 1] = 0.03; v[k + 1] *= -0.4; }
      } else p[k + 3] += dt * 2.1;
    }
    for (let i = 0; i < 3; i++) this.attrs[i].needsUpdate = true;
  }
}
