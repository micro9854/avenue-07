import { Group, Mesh, PlaneGeometry, ShaderMaterial, type Texture } from 'three';
import { LANE_W, ROAD_HALF } from '../game/config';
import { GeoBuilder, Mat } from './GeoBuilder';
import { MAIN_ONLY } from './Lights';
import type { QualitySpec } from './quality';
import { COMMON, FRAG_END, shared } from './shaders';
import { surfaceMaterial } from './SurfaceMaterial';

/**
 * WET ROAD TUNING. These four numbers are the whole look:
 *  reflect  overall mirror brightness (too flat -> raise, too shiny -> lower)
 *  smear    vertical length of the light streaks on rough asphalt
 *  bump     how strongly the normal map breaks reflections up
 *  puddles  0 = evenly damp, 1 = most of the road is standing water
 * The cost is controlled by `taps` and `reflScale` in quality.ts.
 */
export const WET = { reflect: 1.0, smear: 0.24, bump: 0.42, puddles: 0.5 };

export class Road {
  readonly group = new Group();
  readonly material: ShaderMaterial;

  constructor(noise: Texture) {
    this.material = new ShaderMaterial({
      defines: { TAPS: 0 },
      uniforms: {
        ...shared,
        tNoise: { value: noise },
        tRefl: { value: null },
        uWet: { value: [WET.reflect, WET.smear, WET.bump, WET.puddles] },
      },
      vertexShader: /* glsl */ `
        varying vec3 vW;
        void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: COMMON + /* glsl */ `
        uniform sampler2D tNoise, tRefl; uniform vec2 uRes; uniform float uWet[4];
        varying vec3 vW;

        #ifdef RIPPLES
        vec2 ripple(vec2 p, float cellSize, float seed){
          p /= cellSize; vec2 id = floor(p), f = fract(p) - 0.5;
          float h = hash2(mod(id, 97.0) + seed);
          float t = fract(uTime * 1.5 + h);
          vec2 o = f - (vec2(hash2(id + 3.7 + seed), hash2(id + 9.1 + seed)) - 0.5) * 0.5;
          float r = length(o), w = r - t * 0.36;
          float a = sin(w * 70.0) * exp(-w * w * 900.0) * (1.0 - t);
          return o / max(r, 1e-3) * a;
        }
        #endif

        void main(){
          float s = uScroll - vW.z;
          vec2 p = vec2(vW.x, s);
          vec3 toCam = cameraPosition - vW;
          float dist = length(toCam); vec3 V = toCam / dist;
          float walk = smoothstep(${(ROAD_HALF + 0.55).toFixed(2)}, ${(ROAD_HALF + 0.65).toFixed(2)}, abs(vW.x));

          // Two scrolling asphalt layers at unrelated scales hide the tiling.
          vec4 a = texture2D(tNoise, p / 1.6);
          vec4 b = texture2D(tNoise, p.yx / 8.0 + vec2(0.0, uTime * 0.006));
          float pf = texture2D(tNoise, p / 40.0).b * 0.7 + texture2D(tNoise, p / vec2(10.0, 24.0)).b * 0.3;
          float puddle = smoothstep(0.66 - uWet[3] * 0.3, 0.80 - uWet[3] * 0.3, pf) * (1.0 - walk * 0.6);
          float rough = mix(1.0, 0.14, puddle);

          vec2 n = ((a.xy - 0.5) * 0.85 + (b.yx - 0.5) * 0.55) * uWet[2] * rough * (1.0 - 0.7 * walk);
          #ifdef RIPPLES
            float rf = smoothstep(22.0, 6.0, dist);
            if (rf > 0.0) n += (ripple(p, 0.42, 0.0) + ripple(p + 4.3, 0.66, 5.0)) * 0.34 * rf * (0.35 + 0.65 * puddle);
          #endif
          vec3 N = normalize(vec3(n.x * 0.34, 1.0, n.y * 0.34));
          float nv = clamp(dot(N, V), 0.0, 1.0);
          float fres = 0.05 + 0.95 * pow(1.0 - nv, 3.4);

          // Base: dark asphalt, paint and lamp light.
          float grain = a.a;
          vec3 alb = mix(vec3(0.026, 0.028, 0.030) * (0.55 + grain), vec3(0.050), walk);
          vec2 slab = abs(fract(vec2(vW.x / 1.25, s / 1.25)) - 0.5);
          alb *= 1.0 - walk * 0.5 * smoothstep(0.47, 0.49, max(slab.x, slab.y));
          float fw = fwidth(vW.x) * 0.75;
          float ln = abs(fract(vW.x / ${LANE_W.toFixed(1)}) - 0.5); ln = (0.5 - ln) * ${LANE_W.toFixed(1)};
          float dash = smoothstep(0.065 + fw, 0.065 - fw * 0.3, ln) * step(mod(s, 12.0), 4.2) * step(abs(vW.x), ${(ROAD_HALF - 1).toFixed(1)});
          float edge = smoothstep(0.07 + fw, 0.07 - fw * 0.3, abs(abs(vW.x) - ${(ROAD_HALF - 0.08).toFixed(2)}));
          float paint = max(dash, edge) * smoothstep(0.25, 0.6, grain + b.a * 0.3) * (1.0 - puddle * 0.55);
          alb = mix(alb, vec3(0.34, 0.33, 0.30), paint * 0.8);

          float pool = lampPool(vW.x, s);
          vec3 light = vec3(0.10, 0.125, 0.135) + AMBER * pool * 1.5;
          float hx = vW.x - uPlayer.x, hz = -vW.z;
          float beam = exp(-hx * hx / (1.5 + hz * 0.16)) * smoothstep(1.5, 7.0, hz) * exp(-hz * 0.045);
          light += vec3(0.85, 0.92, 1.0) * beam * 1.7;

          // The player's own lamps soak into the road behind the car.
          float bx = vW.x - uPlayer.x, bz = vW.z - 2.35;
          float back = smoothstep(-0.4, 1.1, bz), bp = max(bz, 0.0);
          vec3 own = vec3(1.0, 0.03, 0.012) * exp(-bx * bx / (0.75 + bp * 0.30) - bp * bp * 0.10) * back * (0.30 + uPlayer.y * 0.85);
          own += vec3(0.05, 0.42, 1.0) * (exp(-pow(bx - 0.6, 2.0) * 7.0) + exp(-pow(bx + 0.6, 2.0) * 7.0)) * exp(-bp * bp * 0.7) * back * (0.30 + 0.35 * uPlayer.z);
          #if TAPS == 0
            own *= 0.4;
          #endif
          vec3 col = alb * light + own * (0.35 + grain * 0.9) * (0.5 + 0.5 * rough);

          // Mirror light.
          vec3 R = reflect(-V, N); R.y = abs(R.y);
          vec3 env;
          #if TAPS > 0
            // The mirror camera is the main camera flipped through the road, so
            // the lookup is just this pixel with y inverted.
            vec2 uv = gl_FragCoord.xy / uRes; uv.y = 1.0 - uv.y;
            float amp = 1.0 / (1.0 + dist * 0.045);
            uv += n * vec2(0.055, 0.075) * amp;
            float smear = uWet[1] * mix(1.0, 0.16, puddle) * mix(1.0, 0.6, walk);
            float j = (a.a * 0.6 + b.a * 0.4 - 0.5) * float(TAPS) / 11.0;
            vec3 acc = vec3(0.0); float ws = 0.0, seen = 0.0;
            for (int i = 0; i < TAPS; i++){
              float t = (float(i) + 0.5 + j) / float(TAPS);
              float w = 1.0 - 0.75 * t;
              vec2 q = vec2(uv.x + (fract(float(i) * 0.618) - 0.5) * 0.012 * rough * amp, uv.y + (t - 0.18) * smear);
              acc += textureLod(tRefl, clamp(q, 0.002, 0.998), 0.4 + rough * 1.8).rgb * w * smoothstep(1.0, 0.9, q.y);
              ws += w; seen += w * smoothstep(1.0, 0.9, q.y);
            }
            env = acc / ws;
            // Above the top of the mirror image, fall back to the analytic street.
            float miss = 1.0 - seen / ws;
            if (miss > 0.01) env += streetEnv(vW, R) * miss * 0.7;
          #else
            env = streetEnv(vW, R) * 0.9;
          #endif
          float k = mix(0.62, 1.0, puddle) * mix(1.0, 0.34, walk) * uWet[0];
          col += env * fres * k * (0.74 + 0.52 * mix(0.5, grain, smoothstep(60.0, 8.0, dist)) * rough);

          // Car contact shadow.
          vec2 cs = vec2(abs(vW.x - uPlayer.x) - 0.75, abs(vW.z) - 1.9);
          float sh = smoothstep(0.55, -0.1, length(max(cs, 0.0)));
          col *= 1.0 - 0.82 * sh;

          col = applyFog(col, vW);
          gl_FragColor = vec4(col, 1.0);
          ${FRAG_END}
        }`,
    });
    const plane = new PlaneGeometry(34, 470, 1, 24).rotateX(-Math.PI / 2).translate(0, 0, -215);
    const road = new Mesh(plane, this.material);
    road.layers.set(MAIN_ONLY);
    road.frustumCulled = false;
    this.group.add(road);

    // Kerbs and rails never change along z, so static boxes can stand in for
    // an endless run: only the instanced posts need to scroll.
    const b = new GeoBuilder();
    for (const sd of [-1, 1]) {
      b.box(sd * (ROAD_HALF + 0.45), 0.09, -215, 0.28, 0.18, 470, [0.09, 0.09, 0.09], Mat.Dark);
      b.box(sd * (ROAD_HALF + 0.62), 0.78, -215, 0.09, 0.26, 470, [0.11, 0.12, 0.13], Mat.Dark);
      b.box(sd * (ROAD_HALF + 0.62), 0.48, -215, 0.06, 0.07, 470, [0.09, 0.1, 0.1], Mat.Dark);
    }
    const rails = new Mesh(b.build(), surfaceMaterial(false));
    rails.frustumCulled = false;
    this.group.add(rails);
  }

  setQuality(q: QualitySpec, reflection: Texture | null): void {
    const d = this.material.defines as Record<string, number>;
    d.TAPS = reflection ? q.taps : 0;
    if (q.ripples) d.RIPPLES = 1;
    else delete d.RIPPLES;
    this.material.uniforms.tRefl.value = reflection;
    this.material.needsUpdate = true;
  }

  /** Call after editing WET at runtime (also exposed as __avenue.wet). */
  applyWet(): void {
    this.material.uniforms.uWet.value = [WET.reflect, WET.smear, WET.bump, WET.puddles];
  }
}
