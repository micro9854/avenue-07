import { PerspectiveCamera } from 'three';
import { damp } from '../game/config';

/** Spring-damped chase camera plus its mirrored twin for the road reflection. */
export class CameraRig {
  readonly main = new PerspectiveCamera(54, 16 / 9, 0.3, 480);
  readonly mirror = new PerspectiveCamera(54, 16 / 9, 0.3, 480);
  vertical = false;
  private x = 0;
  private vx = 0;
  private dist = 7.4;
  private fov = 54;
  private trauma = 0;
  private shift = 0;
  private roll = 0;

  constructor() {
    this.main.layers.enable(1);
    this.mirror.matrixAutoUpdate = false;
    this.mirror.matrixWorldAutoUpdate = false;
  }

  kick(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** Jumps straight to the resting pose: used on restart so nothing swoops. */
  snap(x: number): void {
    this.x = x * 0.8;
    this.vx = this.trauma = this.roll = 0;
  }

  setAspect(aspect: number, vertical: boolean): void {
    this.main.aspect = aspect;
    this.vertical = vertical;
    this.shift = vertical ? 0.30 : 0;
  }

  update(dt: number, time: number, px: number, v: number, accel: number, pvx: number): void {
    const sp = Math.min(1.2, v / 53);
    // Critically damped spring on the lateral axis.
    const k = 62, c = 2 * Math.sqrt(k), h = Math.min(dt, 0.033);
    const tx = px * (this.vertical ? 0.9 : 0.8);
    this.vx += ((tx - this.x) * k - this.vx * c) * h;
    this.x += this.vx * h;
    this.dist += ((this.vertical ? 8.9 : 7.3) + sp * 0.55 + accel * 0.035 - this.dist) * damp(4, dt);
    this.fov += (52 + sp * sp * 8 + Math.max(0, accel) * 0.25 - this.fov) * damp(3, dt);
    this.roll += (-pvx * 0.0028 - this.roll) * damp(5, dt);
    this.trauma = Math.max(0, this.trauma - dt * 1.5);

    // Micro shake only above ~140 km/h; impacts add trauma on top.
    const buzz = Math.max(0, sp - 0.72) * 0.034 + this.trauma * this.trauma * 0.34;
    const sx = (Math.sin(time * 31.7) + Math.sin(time * 47.3 + 1.3)) * 0.5 * buzz;
    const sy = (Math.sin(time * 37.9 + 2.1) + Math.sin(time * 59.1)) * 0.5 * buzz;

    const m = this.main;
    m.position.set(this.x + sx, (this.vertical ? 2.75 : 2.42) + sy * 0.7, this.dist);
    m.rotation.set((this.vertical ? -0.105 : -0.062) + sy * 0.022, (px - this.x) * -0.018 + sx * 0.012, this.roll + sx * 0.012);
    m.fov = this.fov;
    m.updateProjectionMatrix();
    // Lens shift keeps the car in the lower-left third for the 9:16 framing
    // without turning the camera, so the avenue stays straight.
    m.projectionMatrix.elements[8] = this.shift;
    m.projectionMatrixInverse.copy(m.projectionMatrix).invert();
    m.updateMatrixWorld();

    // mirror = S * main * S with S = diag(1,-1,1): flipped through y = 0, then
    // flipped again in its own y axis so triangle winding is unchanged.
    const a = m.matrixWorld.elements, b = this.mirror.matrixWorld.elements;
    for (let i = 0; i < 16; i++) {
      const row = i % 4, col = (i / 4) | 0;
      b[i] = (row === 1) !== (col === 1) ? -a[i] : a[i];
    }
    this.mirror.matrixWorldInverse.copy(this.mirror.matrixWorld).invert();
    this.mirror.projectionMatrix.copy(m.projectionMatrix);
    this.mirror.projectionMatrixInverse.copy(m.projectionMatrixInverse);
  }

  /** World-space size of one pixel at 1 m, for anti-aliased rain widths. */
  pixelAngle(height: number): number {
    return (2 * Math.tan((this.fov * Math.PI) / 360)) / height;
  }
}
