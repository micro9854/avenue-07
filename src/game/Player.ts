import { KMH, PLAYER_LIMIT, clamp } from './config';

const TOP_BOOST = 242 / KMH;

/** Arcade car model: forward speed, lateral velocity and sprung body motion. */
export class Player {
  s = 0; prevS = 0;
  x = 0; prevX = 0;
  v = 0;
  vx = 0;
  steer = 0;
  accel = 0;
  brake = 0;
  pitch = 0; roll = 0; yaw = 0;
  /** 0..1 while rubbing the guard rail; the sign of `railSide` is the side. */
  scrape = 0;
  railSide = 0;
  crashed = false;
  private pitchV = 0;
  private rollV = 0;
  private spin = 0;

  reset(speed: number): void {
    this.x = this.prevX = 1.75;
    this.v = speed;
    this.vx = this.steer = this.accel = this.brake = 0;
    this.pitch = this.roll = this.yaw = this.pitchV = this.rollV = 0;
    this.scrape = 0;
    this.spin = 0;
    this.crashed = false;
  }

  crash(side: number): void {
    this.crashed = true;
    this.v *= 0.35;
    this.vx = side * 3.5;
    this.spin = -side * 2.6;
    this.pitchV = -2.2;
  }

  /** Light contact: keep driving, but lose speed and bounce away. */
  glance(side: number): void {
    this.v *= 0.8;
    this.vx = side * 5;
    this.rollV += side * 1.6;
  }

  step(h: number, steerIn: number, throttle: boolean, braking: boolean, cruise: number): void {
    this.prevS = this.s;
    this.prevX = this.x;
    const v0 = this.v;
    const vx0 = this.vx;

    if (this.crashed) {
      this.v = Math.max(0, this.v - (9 + this.v * 0.5) * h);
      this.vx -= this.vx * 1.8 * h;
      this.spin -= this.spin * 1.5 * h;
      this.yaw += this.spin * h;
      this.brake = 1;
    } else {
      this.steer += (steerIn - this.steer) * Math.min(1, 11 * h);
      const target = throttle ? TOP_BOOST : cruise;
      let a: number;
      if (braking) a = -19;
      else if (this.v < target) a = (throttle ? 10 : 7) * clamp((target - this.v) / 9, 0.12, 1);
      else a = -clamp((this.v - target) * 0.5, 0, 5);
      this.v = Math.max(14, this.v + a * h);
      this.brake += ((braking ? 1 : 0) - this.brake) * Math.min(1, 18 * h);

      const lat = this.steer * Math.min(10.5, 4.5 + this.v * 0.12);
      this.vx += (lat - this.vx) * Math.min(1, 7.5 * h);
      this.yaw += (-(this.vx / Math.max(this.v, 18)) * 0.9 - this.yaw) * Math.min(1, 9 * h);
    }

    this.s += this.v * h;
    this.x += this.vx * h;

    this.scrape = Math.max(0, this.scrape - 5 * h);
    if (Math.abs(this.x) > PLAYER_LIMIT) {
      this.railSide = Math.sign(this.x);
      this.x = this.railSide * PLAYER_LIMIT;
      if (this.vx * this.railSide > 0) this.vx *= -0.15;
      this.scrape = 1;
      if (!this.crashed) this.v = Math.max(22, this.v - 12 * h);
    }

    // Suspension: damped springs driven by longitudinal and lateral g.
    this.accel = (this.v - v0) / h;
    const latA = (this.vx - vx0) / h;
    this.pitchV += ((clamp(this.accel, -22, 12) * 0.0034 - this.pitch) * 95 - this.pitchV * 11) * h;
    this.rollV += ((clamp(latA, -45, 45) * 0.0022 - this.roll) * 90 - this.rollV * 10) * h;
    this.pitch += this.pitchV * h;
    this.roll += this.rollV * h;
  }
}
