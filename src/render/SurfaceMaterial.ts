import { ShaderMaterial, Vector4 } from 'three';
import { COMMON, FRAG_END, shared } from './shaders';

/**
 * One shader for the player car, traffic, streetlights, gantries and rails.
 * `instanced` adds per-instance tint and light state (tail, left, right, glow).
 */
export function surfaceMaterial(instancedState: boolean): ShaderMaterial {
  return new ShaderMaterial({
    defines: instancedState ? { INST_STATE: 1 } : {},
    uniforms: { ...shared, uState: { value: new Vector4(0, 0, 0, 1) } },
    vertexShader: /* glsl */ `
      attribute vec3 aCol; attribute float aKind;
      #ifdef INST_STATE
        attribute vec4 aState; attribute vec3 aTint;
      #else
        uniform vec4 uState;
      #endif
      varying vec3 vN, vW, vCol; varying float vKind; varying vec4 vState;
      void main(){
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
          m = modelMatrix * instanceMatrix;
        #endif
        vec4 w = m * vec4(position, 1.0);
        vW = w.xyz; vN = mat3(m) * normal; vKind = aKind; vCol = aCol;
        #ifdef INST_STATE
          vState = aState; if (aKind < 0.5) vCol *= aTint;
        #else
          vState = uState;
        #endif
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: COMMON + /* glsl */ `
      varying vec3 vN, vW, vCol; varying float vKind; varying vec4 vState;
      uniform float uEmit;
      void main(){
        float em = uEmit; vec3 N = normalize(vN), V = normalize(cameraPosition - vW);
        vec3 col; int k = int(vKind + 0.5);
        if (k == 2) col = vCol;
        else if (k == 3) col = vCol * (0.95 + vState.x * 2.4);
        else if (k == 4) col = vCol * (0.10 + vState.y * 3.2);
        else if (k == 5) col = vCol * (0.10 + vState.z * 3.2);
        else if (k == 6) col = vCol * vState.w;
        else {
          vec3 R = reflect(-V, N);
          float fr = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
          float f0 = k == 0 ? 0.07 : k == 7 ? 0.10 : 0.035;
          float gloss = k == 1 ? 0.55 : 1.0;
          vec3 irr = irradiance(N, vW);
          #ifndef INST_STATE
            // Hero fill from the chase camera side keeps the yellow readable.
            if (k == 0) irr += vec3(0.20, 0.19, 0.17) * (0.35 + 0.65 * max(dot(N, V), 0.0));
          #endif
          col = vCol * irr + streetEnv(vW, R) * (f0 + (1.0 - f0) * fr) * gloss;
        }
        if (k >= 2 && k <= 6) col *= em;
        col = applyFog(col, vW);
        gl_FragColor = vec4(col, 1.0);
        ${FRAG_END}
      }`,
  });
}
