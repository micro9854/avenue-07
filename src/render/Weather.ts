import { AdditiveBlending, BackSide, BufferAttribute, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, SphereGeometry, Vector3, type Texture } from 'three';
import { MAIN_ONLY } from './Lights';
import type { QualitySpec } from './quality';
import { ADD_END, COMMON, FRAG_END, shared } from './shaders';

const RAIN_MAX = 2600, SPLASH_MAX = 420, MIST_MAX = 9;
const BOX = new Vector3(26, 15, 44);

function pool(count: number, corners: number[]): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(corners), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const s = new Float32Array(count * 4);
  for (let i = 0; i < s.length; i++) s[i] = Math.random();
  g.setAttribute('aSeed', new InstancedBufferAttribute(s, 4));
  return g;
}
const QUAD = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0];

/**
 * Sky, rain, splashes and road mist. Particle positions are pure functions of
 * a seed and the accumulated offset, so the CPU never touches a particle.
 */
export class Weather {
  readonly group = new Group();
  private readonly off = { value: new Vector3() };
  private readonly vel = { value: new Vector3(1.6, -17, 30) };
  private readonly px = { value: 0.002 };
  private readonly rain: InstancedBufferGeometry;
  private readonly splash: InstancedBufferGeometry;
  private readonly mist: InstancedBufferGeometry;
  private readonly splashMesh: Mesh;
  private readonly mistMesh: Mesh;

  constructor(noise: Texture) {
    const sky = new Mesh(new SphereGeometry(300, 24, 16), new ShaderMaterial({
      uniforms: { ...shared, tNoise: { value: noise } }, side: BackSide, depthWrite: false, depthTest: false,
      vertexShader: /* glsl */ `varying vec3 vD; void main(){ vD = position; vec4 p = viewMatrix * vec4(cameraPosition + position, 1.0); gl_Position = projectionMatrix * p; }`,
      fragmentShader: COMMON + /* glsl */ `varying vec3 vD; uniform sampler2D tNoise;
        void main(){
          vec3 d = normalize(vD); vec3 c = hazeColor(d);
          float n = texture2D(tNoise, d.xy / max(0.35, abs(d.z)) * 0.35 + uTime * 0.0006).b;
          c *= 0.82 + 0.36 * n * smoothstep(0.02, 0.3, d.y) + 0.08;
          gl_FragColor = vec4(c, 1.0); ${FRAG_END} }`,
    }));
    sky.renderOrder = -10;

    this.rain = pool(RAIN_MAX, QUAD);
    const rain = new Mesh(this.rain, new ShaderMaterial({
      uniforms: { ...shared, uOff: this.off, uVel: this.vel, uPx: this.px },
      transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec4 aSeed; uniform vec3 uOff, uVel; uniform float uPx; varying vec2 vUv; varying vec3 vDir; varying float vA;
        void main(){
          vec3 b = vec3(${BOX.x.toFixed(1)}, ${BOX.y.toFixed(1)}, ${BOX.z.toFixed(1)});
          vec3 c = cameraPosition + vec3(0.0, 1.5, -b.z * 0.5 + 1.0);
          vec3 w = mod(aSeed.xyz * b + uOff - c, b) - b * 0.5 + c;
          vec3 dir = normalize(uVel);
          vec3 toCam = cameraPosition - w; float d = length(toCam);
          vec3 side = normalize(cross(dir, toCam));
          float len = length(uVel) * 0.0105 * (0.6 + 0.8 * aSeed.w);
          float wd = max(0.0035, d * uPx * 0.62);
          w += dir * position.y * len + side * position.x * wd;
          vUv = position.xy; vDir = -toCam;
          vA = (0.10 + 0.22 * aSeed.w) * smoothstep(1.2, 4.0, d) * (0.0035 / wd * 0.55 + 0.45) * smoothstep(0.0, 0.4, w.y);
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: COMMON + /* glsl */ `
        varying vec2 vUv; varying vec3 vDir; varying float vA;
        void main(){
          vec3 h = hazeColor(normalize(vDir));
          float a = (1.0 - vUv.y * vUv.y) * (1.0 - vUv.x * vUv.x) * vA;
          gl_FragColor = vec4((h * 1.3 + vec3(0.11, 0.14, 0.155)) * a, 1.0);
          ${ADD_END}
        }`,
    }));
    rain.renderOrder = 30;

    this.splash = pool(SPLASH_MAX, [-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]);
    this.splashMesh = new Mesh(this.splash, new ShaderMaterial({
      uniforms: shared, transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: COMMON + /* glsl */ `
        attribute vec4 aSeed; varying vec2 vUv; varying vec3 vC; varying float vT;
        void main(){
          float t = uTime * (2.2 + aSeed.w) + aSeed.x * 9.0, id = floor(t); vT = t - id;
          vec2 r = vec2(hash2(vec2(id, aSeed.y * 311.0)), hash2(vec2(id + 7.0, aSeed.z * 173.0)));
          vec3 w = vec3((r.x - 0.5) * 21.0, 0.01, mod(r.y * 40.0 + uScroll, 40.0) - 36.0);
          vec4 mv = viewMatrix * vec4(w, 1.0);
          float s = (0.022 + 0.03 * aSeed.w) * (0.5 + vT);
          mv.xy += vec2(position.x * s, position.y * s * 1.1);
          vUv = position.xy; vC = (hazeColor(normalize(w - cameraPosition)) * 0.7 + AMBER * lampPool(w.x, uScroll - w.z) * 0.35 + 0.05) * (1.0 - vT);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv; varying vec3 vC; varying float vT;
        void main(){
          // Crown: a few thrown beads over a soft base, not an outline.
          float fan = abs(fract(atan(vUv.x, vUv.y + 0.05) * 1.6) - 0.5);
          float r = length(vUv), a = smoothstep(0.30, 0.05, abs(r - 0.25 - vT * 0.5)) * smoothstep(0.45, 0.15, fan) + smoothstep(0.5, 0.0, r) * 0.35;
          gl_FragColor = vec4(vC * a * 0.55, 1.0);
          ${ADD_END}
        }`,
    }));
    this.splashMesh.renderOrder = 12;

    this.mist = pool(MIST_MAX, [-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]);
    this.mistMesh = new Mesh(this.mist, new ShaderMaterial({
      uniforms: { ...shared, tNoise: { value: noise } }, transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: COMMON + /* glsl */ `
        attribute vec4 aSeed; varying vec2 vUv, vP; varying vec3 vC;
        void main(){
          float z = mod((float(gl_InstanceID) + aSeed.x * 0.6) * ${(120 / MIST_MAX).toFixed(3)} + uScroll, 120.0) - 112.0;
          vec3 w = vec3((aSeed.y - 0.5) * 12.0 + position.x * 13.0, position.y * (2.2 + aSeed.w * 2.2), z);
          vUv = position.xy; vP = position.xy * vec2(1.1, 0.35) + aSeed.zw * 7.0 + vec2(uTime * 0.012, 0.0);
          vec3 v = w - cameraPosition; float d = length(v);
          vC = hazeColor(vec3(v.x / d, 0.02, v.z / d)) * smoothstep(7.0, 24.0, d) * (1.0 - fogAmount(d)) * 0.34;
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        precision highp float; uniform sampler2D tNoise; varying vec2 vUv, vP; varying vec3 vC;
        void main(){
          float n = texture2D(tNoise, vP * 0.6).b * 0.6 + texture2D(tNoise, vP * 1.7).b * 0.4;
          float a = smoothstep(0.34, 0.75, n) * smoothstep(1.0, 0.45, abs(vUv.x)) * smoothstep(1.0, 0.05, vUv.y) * smoothstep(0.0, 0.12, vUv.y);
          gl_FragColor = vec4(vC * a, 1.0);
          ${ADD_END}
        }`,
    }));
    this.mistMesh.renderOrder = 14;

    this.group.add(sky, rain, this.splashMesh, this.mistMesh);
    for (const o of this.group.children) o.frustumCulled = false;
    for (const o of [rain, this.splashMesh, this.mistMesh]) o.layers.set(MAIN_ONLY);
  }

  setQuality(q: QualitySpec): void {
    this.rain.instanceCount = q.rain;
    this.splash.instanceCount = q.splashes;
    this.splashMesh.visible = q.splashes > 0;
    this.mist.instanceCount = q.mist;
    this.mistMesh.visible = q.mist > 0;
  }

  update(dt: number, speed: number, pixelAngle: number): void {
    const v = this.vel.value, o = this.off.value;
    v.set(1.9, -17, speed * 0.62);
    // Wrap each axis on its own box length so the offset never grows.
    o.x = (o.x + v.x * dt) % BOX.x;
    o.y = (o.y + v.y * dt) % BOX.y;
    o.z = (o.z + speed * dt) % BOX.z;
    this.px.value = pixelAngle;
  }
}
