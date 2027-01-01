import { LANES, LANE_W, MAX_TRAFFIC, PLAYER_HALF_L, clamp, laneX } from './config';
import type { Player } from './Player';

export const enum Kind { Sedan, Van, Truck }
const HALF_W = [0.95, 1.02, 1.25];
const HALF_L = [2.25, 2.6, 4.7];
export const PAINTS = 6;

export class Vehicle {
  active = false;
  kind: Kind = Kind.Sedan;
  paint = 0;
  lane = 0; toLane = 0;
  x = 0; prevX = 0;
  s = 0; prevS = 0;
  v = 0; want = 0;
  brake = 0;
  /** -1 left, +1 right, 0 off. Indicators run before and during a lane change. */
  signal = 0;
  signalT = 0;
  moveT = 0;
  nextMove = 0;
  tapT = 0;
  halfW = 1; halfL = 2;
  passed = false;
  hit = false;
  yaw = 0; spin = 0; vx = 0;
}

const TELEGRAPH = 1.3;
const MOVE = 1.7;
const AHEAD = 340;

/** Fixed pool of AI cars: car following, indicated lane changes, brake taps. */
export class Traffic {
  readonly cars: Vehicle[] = [];

  constructor() {
    for (let i = 0; i < MAX_TRAFFIC; i++) this.cars.push(new Vehicle());
  }

  reset(playerS: number): void {
    for (const c of this.cars) c.active = false;
    for (let i = 0; i < 7; i++) this.spawn(playerS + 95 + i * 42 + Math.random() * 14);
  }

  private spawn(s: number): void {
    let slot: Vehicle | null = null;
    let near = 0;
    const lane = (Math.random() * LANES) | 0;
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      if (!c.active) { slot = c; continue; }
      const d = Math.abs(c.s - s);
      if (d < 32) near++;
      if (d < 30 && (c.lane === lane || c.toLane === lane)) return;
    }
    // Never fill a row: at least two lanes stay open around every spawn.
    if (!slot || near >= 2) return;
    const r = Math.random();
    const c = slot;
    c.active = true;
    c.kind = r < 0.58 ? Kind.Sedan : r < 0.83 ? Kind.Van : Kind.Truck;
    c.paint = (Math.random() * PAINTS) | 0;
    c.halfW = HALF_W[c.kind];
    c.halfL = HALF_L[c.kind];
    c.lane = c.toLane = lane;
    c.x = c.prevX = laneX(lane);
    c.s = c.prevS = s;
    c.want = (c.kind === Kind.Truck ? 17 : 20) + Math.random() * 8 + lane * 0.8;
    c.v = c.want;
    c.brake = c.signal = c.signalT = c.moveT = 0;
    c.nextMove = 2 + Math.random() * 9;
    c.tapT = 0;
    c.passed = c.hit = false;
    c.yaw = c.spin = c.vx = 0;
  }

  private laneClear(self: Vehicle, lane: number, player: Player): boolean {
    let row = 0;
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      if (!c.active || c === self) continue;
      const d = c.s - self.s;
      if (Math.abs(d) < 24) row++;
      if ((c.lane === lane || c.toLane === lane) && d > -18 && d < 24) return false;
    }
    if (row >= 2) return false;
    // Leave the player time to read the indicator before the gap closes.
    const pd = self.s - player.s;
    const closing = Math.max(0, player.v - self.v) * TELEGRAPH;
    return pd < -12 || pd > 16 + closing;
  }

  step(h: number, player: Player, density: number): void {
    let alive = 0;
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      if (!c.active) continue;
      alive++;
      c.prevS = c.s;
      c.prevX = c.x;

      if (c.hit) {
        c.v = Math.max(0, c.v - 11 * h);
        c.vx -= c.vx * 1.6 * h;
        c.spin -= c.spin * 1.4 * h;
        c.yaw += c.spin * h;
        c.x = clamp(c.x + c.vx * h, -6.2, 6.2);
        c.s += c.v * h;
        c.brake = 1;
        continue;
      }

      let gap = 1e9;
      let leadV = 0;
      let abreast = 0;
      let rank = 0;
      for (let j = 0; j < this.cars.length; j++) {
        const o = this.cars[j];
        if (o === c || !o.active) continue;
        const ds = o.s - c.s;
        if (ds < 20 && ds > -20 && !o.hit) { abreast++; rank += ds > 0 || (ds === 0 && j > i) ? -1 : 1; }
        if (ds <= 0) continue;
        if (o.lane !== c.lane && o.toLane !== c.lane && o.lane !== c.toLane) continue;
        const g = o.s - c.s - o.halfL - c.halfL;
        if (g < gap) { gap = g; leadV = o.v; }
      }
      if (player.s > c.s && Math.abs(player.x - c.x) < 1.9) {
        const g = player.s - c.s - PLAYER_HALF_L - c.halfL;
        if (g < gap) { gap = g; leadV = player.v; }
      }

      // Cars bunching up stretch out again, so a row never closes every lane.
      const spread = abreast >= 2 ? clamp(rank, -1, 1) * 5 : 0;
      let a = clamp((c.want + spread - c.v) * 0.7, -3, 1.8);
      if (c.tapT > 0) {
        c.tapT -= h;
        a = -4.5;
      } else if (Math.random() < 0.035 * h) c.tapT = 0.5 + Math.random() * 0.7;
      const safe = 6 + c.v;
      if (gap < safe) a = Math.min(a, clamp((leadV - c.v) * 1.3 - (safe - gap) * 0.45, -9, 1.5));
      c.v = Math.max(5, c.v + a * h);
      c.brake += ((a < -1.1 ? 1 : 0) - c.brake) * Math.min(1, 14 * h);
      c.s += c.v * h;

      if (c.signal === 0) {
        c.nextMove -= h * (gap < safe * 1.2 ? 2.5 : 1);
        if (c.nextMove <= 0) {
          c.nextMove = 4 + Math.random() * 9;
          const dir = c.lane === 0 ? 1 : c.lane === LANES - 1 ? -1 : Math.random() < 0.5 ? -1 : 1;
          if (this.laneClear(c, c.lane + dir, player)) {
            c.signal = dir;
            c.signalT = 0;
            c.moveT = 0;
          }
        }
      } else {
        c.signalT += h;
        if (c.signalT >= TELEGRAPH) {
          if (c.moveT === 0) {
            if (!this.laneClear(c, c.lane + c.signal, player)) { c.signal = 0; continue; }
            c.toLane = c.lane + c.signal;
          }
          c.moveT += h;
          const t = Math.min(1, c.moveT / MOVE);
          const e = t * t * (3 - 2 * t);
          c.x = laneX(c.lane) + c.signal * LANE_W * e;
          c.yaw = -c.signal * 6 * t * (1 - t) * 0.055;
          if (t >= 1) {
            c.lane = c.toLane;
            c.signal = 0;
            c.yaw = 0;
          }
        }
      }

      const rel = c.s - player.s;
      if (rel < -45 || rel > 520) c.active = false;
    }
    if (alive < density) this.spawn(player.s + AHEAD + Math.random() * 110);
  }
}
