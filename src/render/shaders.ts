import { Color, FogExp2, Vector2, Vector4 } from 'three';
import { CHUNK_LEN, SCROLL_PERIOD, WALL_X } from '../game/config';

/** Uniform objects shared by reference across every material: one write per frame. */
export const shared = {
  uTime: { value: 0 },
  /** Player distance wrapped to SCROLL_PERIOD. */
  uScroll: { value: 0 },
  uFog: { value: 0.0066 },
  /** x, brake 0..1, speed 0..1, yaw */
  uPlayer: { value: new Vector4() },
  /** Emissive gain: lower on Low, which has no bloom to absorb hot pixels. */
  uEmit: { value: 1 },
  uRes: { value: new Vector2(1, 1) },
};

/** The same density also goes on the scene so it is visible to tooling. */
export const sceneFog = new FogExp2(new Color(0.9, 0.66, 0.38), shared.uFog.value);

/**
 * Haze, fog and the analytic street environment. Everything in the world is
 * shaded from these few functions instead of real-time lights, which is what
 * keeps the scene cheap: no light loop, no shadow maps, no environment map.
 */
export const COMMON = /* glsl */ `
precision highp float;
uniform float uTime, uScroll, uFog;
uniform vec4 uPlayer;

const vec3 AMBER = vec3(1.0, 0.64, 0.30);

float hash1(float n){ return fract(sin(n * 127.1) * 43758.5453); }
float hash2(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }

// Sky / distance colour for a view direction: tungsten glow on the horizon
// straight down the avenue, falling off into cold teal overhead.
vec3 hazeColor(vec3 d){
  float e = max(d.y, 0.0);
  float ahead = smoothstep(0.25, -0.9, d.z);
  float sx = d.x * d.x;
  vec3 c = mix(vec3(0.004, 0.017, 0.025), vec3(0.020, 0.050, 0.060), exp(-e * 3.0));
  c += vec3(0.225, 0.128, 0.050) * exp(-e * 6.4 - sx * 3.0) * (0.25 + 0.75 * ahead);
  c += vec3(0.46, 0.30, 0.145) * exp(-e * 8.5 - sx * 9.0) * ahead;
  return c;
}

float fogAmount(float d){ float f = d * uFog; return 1.0 - exp(-f * f); }

vec3 applyFog(vec3 col, vec3 world){
  vec3 v = world - cameraPosition;
  float d = length(v);
  return mix(col, hazeColor(v / d), fogAmount(d));
}

// Warm pools under the streetlights (one lamp each side, staggered 20 m).
float lampPool(float x, float s){
  float a = mod(s + ${(CHUNK_LEN / 2).toFixed(1)}, ${CHUNK_LEN.toFixed(1)}) - ${(CHUNK_LEN / 2).toFixed(1)};
  float b = mod(s, ${CHUNK_LEN.toFixed(1)}) - ${(CHUNK_LEN / 2).toFixed(1)};
  float l = x + 5.4, r = x - 5.4;
  return exp(-(r * r / 20.0 + a * a / 42.0)) + exp(-(l * l / 20.0 + b * b / 42.0));
}

// Box-projected street: intersect the ray with the facade planes and shade a
// cheap procedural shopfront/window pattern there.
vec3 streetEnv(vec3 p, vec3 r){
  vec3 haze = hazeColor(vec3(r.x, abs(r.y), r.z));
  float ax = max(abs(r.x), 1e-3);
  float side = r.x > 0.0 ? 1.0 : -1.0;
  float t = (${WALL_X.toFixed(1)} - p.x * side) / ax;
  float y = p.y + t * r.y;
  float s = uScroll - (p.z + r.z * t);
  float cell = mod(floor(s / 5.0), ${(SCROLL_PERIOD / 5).toFixed(1)});
  float fz = abs(fract(s / 5.0) - 0.5);
  float n = hash1(cell + side * 31.0);
  float shop = step(0.5, n) * smoothstep(4.6, 3.4, y) * smoothstep(0.50, 0.22, fz);
  float win = step(0.74, hash2(vec2(cell + side * 9.0, floor(y / 5.0)))) * smoothstep(0.45, 0.2, fz) * exp(-max(y, 0.0) * 0.05);
  vec3 tint = mix(vec3(1.0, 0.66, 0.34), vec3(0.85, 0.95, 1.0), step(0.86, n));
  vec3 wall = vec3(0.010, 0.014, 0.017) + tint * (shop * 0.85 + win * 0.35);
  float up = smoothstep(-0.02, 0.10, r.y);
  wall = mix(vec3(0.05, 0.036, 0.022), wall, up);
  return mix(wall, haze, fogAmount(t * 1.35));
}

// Diffuse light arriving at a surface from haze, sky and lamps.
vec3 irradiance(vec3 n, vec3 p){
  vec3 c = mix(vec3(0.050, 0.038, 0.026), vec3(0.064, 0.108, 0.128), n.y * 0.5 + 0.5);
  c += vec3(0.62, 0.42, 0.22) * max(-n.z * 0.75 + 0.12, 0.0) * exp(-p.y * 0.035);
  c += vec3(0.10, 0.115, 0.125) * max(n.z, 0.0);
  c += AMBER * lampPool(p.x, uScroll - p.z) * (0.35 + 0.65 * max(n.y, 0.0)) * 1.15 * exp(-max(p.y - 6.0, 0.0) * 0.2);
  return c;
}
`;

/**
 * Ending for additive layers. On Low these blend straight into the encoded
 * canvas, so encoding them too would inflate every faint halo. On Medium/High
 * the scene target is linear and both endings are no-ops.
 */
export const ADD_END = /* glsl */ `
#include <tonemapping_fragment>
`;

export const FRAG_END = /* glsl */ `
#include <tonemapping_fragment>
#include <colorspace_fragment>
`;
