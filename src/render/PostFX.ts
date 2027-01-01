import { AdditiveBlending, BufferAttribute, BufferGeometry, Camera, HalfFloatType, LinearFilter, Mesh, NoBlending, Scene, ShaderMaterial, Vector2, WebGLRenderTarget, type Texture, type WebGLRenderer } from 'three';
import type { QualitySpec } from './quality';
import { shared } from './shaders';

const VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** Small-mip bloom and a single grading pass. Not used at all on Low. */
export class PostFX {
  readonly target: WebGLRenderTarget;
  private readonly mips: WebGLRenderTarget[] = [];
  private readonly scene = new Scene();
  private readonly cam = new Camera();
  private readonly tri: Mesh;
  private readonly down: ShaderMaterial;
  private readonly up: ShaderMaterial;
  private readonly final: ShaderMaterial;
  private levels = 3;

  constructor() {
    this.target = new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples: 4 });
    for (let i = 0; i < 4; i++) this.mips.push(new WebGLRenderTarget(4, 4, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter }));
    const base = { vertexShader: VERT, depthTest: false, depthWrite: false };
    this.down = new ShaderMaterial({
      ...base, blending: NoBlending,
      uniforms: { tSrc: { value: null }, uPx: { value: new Vector2() }, uFirst: { value: 0 } },
      fragmentShader: /* glsl */ `
        uniform sampler2D tSrc; uniform vec2 uPx; uniform float uFirst; varying vec2 vUv;
        void main(){
          vec3 c = texture2D(tSrc, vUv).rgb * 4.0;
          c += texture2D(tSrc, vUv + uPx).rgb + texture2D(tSrc, vUv - uPx).rgb;
          c += texture2D(tSrc, vUv + vec2(uPx.x, -uPx.y)).rgb + texture2D(tSrc, vUv + vec2(-uPx.x, uPx.y)).rgb;
          c *= 0.125;
          if (uFirst > 0.5) { float m = max(c.r, max(c.g, c.b)); c *= smoothstep(0.55, 1.5, m) / (1.0 + m * 0.12); }
          gl_FragColor = vec4(min(c, 24.0), 1.0);
        }`,
    });
    this.up = new ShaderMaterial({
      ...base, blending: AdditiveBlending, transparent: true,
      uniforms: { tSrc: { value: null }, uPx: { value: new Vector2() } },
      fragmentShader: /* glsl */ `
        uniform sampler2D tSrc; uniform vec2 uPx; varying vec2 vUv;
        void main(){
          vec2 o = uPx;
          vec3 c = texture2D(tSrc, vUv + vec2(o.x, 0.0)).rgb + texture2D(tSrc, vUv - vec2(o.x, 0.0)).rgb
                 + texture2D(tSrc, vUv + vec2(0.0, o.y)).rgb + texture2D(tSrc, vUv - vec2(0.0, o.y)).rgb;
          c = c * 2.0 + texture2D(tSrc, vUv + o).rgb + texture2D(tSrc, vUv - o).rgb + texture2D(tSrc, vUv + vec2(o.x, -o.y)).rgb + texture2D(tSrc, vUv + vec2(-o.x, o.y)).rgb;
          gl_FragColor = vec4(c / 12.0, 1.0);
        }`,
    });
    this.final = new ShaderMaterial({
      ...base, blending: NoBlending,
      uniforms: { tSrc: { value: null }, tBloom: { value: null }, uTime: shared.uTime, uRes: shared.uRes, uDrops: { value: 0 }, uBloom: { value: 0.30 } },
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform sampler2D tSrc, tBloom; uniform float uTime, uDrops, uBloom; uniform vec2 uRes; varying vec2 vUv;
        float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        // Lens rain: sparse beads that fade in and out, kept off the centre.
        vec3 drops(vec2 p, float cells){
          vec2 g = p * cells, id = floor(g), f = fract(g) - 0.5;
          float r0 = h(id), t = uTime * (0.10 + 0.12 * r0) + r0 * 9.0, k = floor(t), a = t - k;
          vec2 c = (vec2(h(id + k * 1.7), h(id + 31.0 + k)) - 0.5) * 0.6;
          float on = step(0.62, h(id + k * 3.1 + 5.0));
          vec2 d = f - c; d.y *= 0.82; d.y += a * a * 0.10;
          float rad = 0.07 + 0.13 * h(id + k + 13.0), l = length(d);
          float m = smoothstep(rad, rad * 0.55, l) * on * smoothstep(0.0, 0.06, a) * smoothstep(1.0, 0.6, a);
          return vec3(d / rad, m);
        }
        void main(){
          vec2 uv = vUv, q = vUv - 0.5; float asp = uRes.x / uRes.y;
          vec2 e = q;
          float rim = smoothstep(0.30, 0.62, length(e)); float shade = 0.0;
          if (uDrops > 0.0 && rim > 0.0) {
            vec3 d = drops(vec2(q.x * asp, q.y), 9.0);
            if (uDrops > 1.5) { vec3 d2 = drops(vec2(q.x * asp, q.y) + 3.3, 17.0); if (d2.z > d.z) d = d2; }
            uv -= d.xy * d.z * rim * 0.034 / vec2(asp, 1.0);
            shade = d.z * rim * (0.25 * d.y + 0.05);
          }
          vec3 c = texture2D(tSrc, uv).rgb;
          c += texture2D(tBloom, uv).rgb * uBloom;
          c *= 1.0 + shade * 2.0;
          // Grade: cyan shadows, warm highlights.
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = mix(c * vec3(0.82, 1.04, 1.12), c * vec3(1.06, 0.99, 0.90), smoothstep(0.02, 0.45, l));
          c *= 1.0 - 0.52 * smoothstep(0.32, 0.82, length(q));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor.rgb += (h(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) * 0.022;
        }`,
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.tri = new Mesh(g, this.final);
    this.tri.frustumCulled = false;
    this.scene.add(this.tri);
  }

  setSize(w: number, h: number, q: QualitySpec): void {
    this.levels = q.bloom;
    if (this.target.samples !== q.msaa) {
      this.target.samples = q.msaa;
      this.target.dispose();
    }
    this.target.setSize(w, h);
    let mw = w, mh = h;
    for (let i = 0; i < 4; i++) {
      // First step is a quarter on Medium (3 levels) and a half on High.
      const f = i === 0 && q.bloom < 4 ? 4 : 2;
      mw = Math.max(2, Math.round(mw / f));
      mh = Math.max(2, Math.round(mh / f));
      this.mips[i].setSize(mw, mh);
    }
    this.final.uniforms.uDrops.value = q.tier === 'high' ? 2 : 1;
  }

  /** Frees the targets while the Low preset is active. */
  release(): void {
    this.target.dispose();
    for (const m of this.mips) m.dispose();
  }

  render(r: WebGLRenderer): void {
    r.autoClear = false;
    let src: Texture = this.target.texture;
    let sw = this.target.width, sh = this.target.height;
    for (let i = 0; i < this.levels; i++) {
      const u = this.down.uniforms;
      u.tSrc.value = src;
      (u.uPx.value as Vector2).set(1 / sw, 1 / sh);
      u.uFirst.value = i === 0 ? 1 : 0;
      this.pass(r, this.down, this.mips[i]);
      src = this.mips[i].texture;
      sw = this.mips[i].width;
      sh = this.mips[i].height;
    }
    for (let i = this.levels - 1; i > 0; i--) {
      const u = this.up.uniforms;
      u.tSrc.value = this.mips[i].texture;
      (u.uPx.value as Vector2).set(1 / this.mips[i].width, 1 / this.mips[i].height);
      this.pass(r, this.up, this.mips[i - 1]);
    }
    this.final.uniforms.tSrc.value = this.target.texture;
    this.final.uniforms.tBloom.value = this.mips[0].texture;
    this.pass(r, this.final, null);
    r.autoClear = true;
  }

  private pass(r: WebGLRenderer, m: ShaderMaterial, t: WebGLRenderTarget | null): void {
    this.tri.material = m;
    r.setRenderTarget(t);
    r.render(this.scene, this.cam);
  }
}
