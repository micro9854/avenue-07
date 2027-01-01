import { AdditiveBlending, BufferAttribute, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, type Texture } from 'three';
import { ADD_END, shared } from './shaders';

/** Layer 0 is mirrored in the wet road, layer 1 is seen by the main camera only. */
export const MAIN_ONLY = 1;

export const streakStrength = { value: 1 };
const glowStrength = { value: 1 };

function quad(): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

let glowMat: ShaderMaterial | null = null;
let streakMat: ShaderMaterial | null = null;

function materials(noise: Texture): [ShaderMaterial, ShaderMaterial] {
  glowMat ??= new ShaderMaterial({
    uniforms: { ...shared, uGain: glowStrength },
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 aPos; attribute vec4 aCol;
      varying vec2 vUv; varying vec3 vCol; uniform float uFog, uGain;
      void main(){
        vec4 mv = viewMatrix * modelMatrix * vec4(aPos.xyz, 1.0);
        float d = length(mv.xyz);
        float f = d * uFog;
        mv.xyz *= 1.0 - min(0.35 / d, 0.3);           // pull in front of its fixture
        float grow = 1.0 + d * 0.006;                 // wet air widens distant halos
        mv.xy += position.xy * aPos.w * grow;
        vUv = position.xy; vCol = aCol.rgb * uGain * exp(-f * f * 1.25) * smoothstep(1.0, 4.0, d);
        gl_Position = aPos.w > 0.0 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vCol;
      void main(){
        float r = length(vUv); if (r > 1.0) discard;
        float e = 1.0 - r;
        float g = e * e * e * 0.30 + exp(-r * r * 42.0) * 0.8;
        gl_FragColor = vec4(vCol * g, 1.0);
        ${ADD_END}
      }`,
  });
  streakMat ??= new ShaderMaterial({
    uniforms: { ...shared, uGain: streakStrength, tNoise: { value: noise } },
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 aPos; attribute vec4 aCol;
      varying vec2 vUv; varying vec3 vCol; varying vec2 vRoad; uniform float uFog, uGain, uScroll;
      void main(){
        // Mirror point of the light on the road, stretched along the view ray.
        vec3 L = (modelMatrix * vec4(aPos.xyz, 1.0)).xyz;
        float c = cameraPosition.y;
        float near = c / (c + L.y * 2.4 + 0.7), far = c / (c + L.y * 0.25);
        float t = mix(near, far, position.y * 0.5 + 0.5);
        vec2 d = L.xz - cameraPosition.xz;
        float len = length(d); vec2 side = vec2(-d.y, d.x) / max(len, 0.1);
        vec2 g = cameraPosition.xz + d * t + side * position.x * (0.10 + aPos.w * 0.34) * (0.55 + 0.45 * t);
        float f = len * uFog;
        vUv = position.xy; vRoad = vec2(g.x, uScroll - g.y);
        vCol = aCol.rgb * aCol.a * uGain * exp(-f * f * 0.8);
        bool on = aPos.w > 0.0 && aCol.a > 0.0 && d.y < -1.0;
        gl_Position = on ? projectionMatrix * viewMatrix * vec4(g.x, 0.025, g.y, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D tNoise; varying vec2 vUv; varying vec3 vCol; varying vec2 vRoad;
      void main(){
        float n = texture2D(tNoise, vRoad / vec2(3.0, 8.0)).a;
        float p = texture2D(tNoise, vRoad / 40.0).b;
        float x = vUv.x + (n - 0.5) * 0.9;
        float a = exp(-x * x * 5.0) * smoothstep(1.0, 0.75, abs(vUv.x));
        a *= smoothstep(-1.0, -0.1, vUv.y) * smoothstep(1.0, 0.5, vUv.y);
        a *= smoothstep(0.28, 0.68, n + p * 0.25);
        a *= 1.0 - 0.65 * smoothstep(7.2, 7.8, abs(vRoad.x));
        gl_FragColor = vec4(vCol * a, 1.0);
        ${ADD_END}
      }`,
  });
  return [glowMat, streakMat];
}

/**
 * A pool of point glows. The same instance buffers feed two draws: the
 * camera-facing halo and its smeared reflection on the asphalt.
 */
export class LightPool {
  readonly group = new Group();
  private readonly pos: InstancedBufferAttribute;
  private readonly col: InstancedBufferAttribute;
  private readonly p: Float32Array;
  private readonly c: Float32Array;

  constructor(readonly capacity: number, noise: Texture) {
    this.p = new Float32Array(capacity * 4);
    this.c = new Float32Array(capacity * 4);
    this.pos = new InstancedBufferAttribute(this.p, 4).setUsage(DynamicDrawUsage);
    this.col = new InstancedBufferAttribute(this.c, 4).setUsage(DynamicDrawUsage);
    const [gm, sm] = materials(noise);
    for (const m of [sm, gm]) {
      const g = quad();
      g.setAttribute('aPos', this.pos);
      g.setAttribute('aCol', this.col);
      g.instanceCount = capacity;
      const mesh = new Mesh(g, m);
      mesh.frustumCulled = false;
      mesh.renderOrder = m === sm ? 5 : 20;
      if (m === sm) mesh.layers.set(MAIN_ONLY);
      this.group.add(mesh);
    }
  }

  set(i: number, x: number, y: number, z: number, size: number, r: number, g: number, b: number, streak: number): void {
    const p = this.p, c = this.c, k = i * 4;
    p[k] = x; p[k + 1] = y; p[k + 2] = z; p[k + 3] = size;
    c[k] = r; c[k + 1] = g; c[k + 2] = b; c[k + 3] = streak;
  }

  hide(i: number): void {
    this.p[i * 4 + 3] = 0;
  }

  shiftZ(dz: number): void {
    for (let i = 2; i < this.p.length; i += 4) this.p[i] += dz;
  }

  commit(): void {
    this.pos.needsUpdate = true;
    this.col.needsUpdate = true;
  }
}
