import { KMH, LANES, LANE_W, PLAYER_HALF_L, PLAYER_HALF_W, clamp, laneX } from './config';
import type { Input } from './Input';
import { Player } from './Player';
import { Traffic } from './Traffic';

export type Phase = 'menu' | 'play' | 'crashed';

/** Side effects the sim asks for. Arguments are plain numbers: no event objects. */
export interface GameEvents {
  nearMiss(points: number, combo: number): void;
  sparks(x: number, z: number, count: number, side: number): void;
  glance(): void;
  crash(): void;
}

const CRUISE_MIN = 125 / KMH;
const CRUISE_MAX = 198 / KMH;

export class Game {
  phase: Phase = 'menu';
  paused = false;
  readonly player = new Player();
  readonly traffic = new Traffic();
  time = 0;
  score = 0;
  distance = 0;
  combo = 0;
  comboT = 0;
  best = 0;
  newBest = false;
  /** Real seconds of frozen time left after an impact. */
  hitstop = 0;
  /** Test hook: lets the built-in driver play a scored run. */
  bot = false;
  private glanceT = 0;
  private sparkT = 0;

  constructor(private readonly input: Input, private readonly ev: GameEvents) {
    try {
      this.best = Number(localStorage.getItem('avenue07.best')) || 0;
    } catch { /* storage blocked: scores just do not persist */ }
    this.player.reset(CRUISE_MIN);
    this.traffic.reset(this.player.s);
  }

  /** Resets numbers in place. Nothing is rebuilt, so restart is instant. */
  start(): void {
    this.phase = 'play';
    this.paused = false;
    this.time = this.score = this.distance = this.combo = this.comboT = 0;
    this.hitstop = this.glanceT = 0;
    this.newBest = false;
    this.player.reset(CRUISE_MIN);
    this.traffic.reset(this.player.s);
  }

  /** Returns the time step the sim should advance for this rendered frame. */
  scaleTime(dt: number): number {
    if (this.paused) return 0;
    if (this.hitstop > 0) {
      this.hitstop -= dt;
      return 0;
    }
    return dt;
  }

  step(h: number): void {
    const p = this.player;
    const playing = this.phase === 'play';
    const auto = this.phase === 'menu' || (playing && this.bot);
    this.time += h;

    const ramp = 1 - Math.exp(-this.time / 26);
    const cruise = this.phase === 'menu' ? 165 / KMH : CRUISE_MIN + (CRUISE_MAX - CRUISE_MIN) * ramp;
    const i = this.input;
    if (auto) p.step(h, this.autoSteer(), false, false, cruise);
    else p.step(h, i.steer, i.throttle, i.brake, cruise);

    this.traffic.step(h, p, this.phase === 'menu' ? 8 : 8 + 5 * ramp);

    if (p.scrape > 0.9 && p.v > 8) {
      this.sparkT -= h;
      if (this.sparkT <= 0) {
        this.sparkT = 0.03;
        this.ev.sparks(p.x + p.railSide * PLAYER_HALF_W, 0.6, 2, -p.railSide);
      }
    }
    if (!playing) return;

    this.distance += p.v * h;
    this.score += p.v * h * (1 + Math.max(0, p.v * KMH - 150) / 100);
    this.comboT -= h;
    if (this.comboT <= 0) this.combo = 0;
    this.glanceT -= h;
    this.contacts();
  }

  private contacts(): void {
    const p = this.player;
    const cars = this.traffic.cars;
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      if (!c.active) continue;
      const ds = c.s - p.s;
      const dx = c.x - p.x;
      const overL = PLAYER_HALF_L + c.halfL - Math.abs(ds);
      const overW = PLAYER_HALF_W + c.halfW - Math.abs(dx);

      if (overL > 0 && overW > 0) {
        c.passed = true;
        const side = dx > 0 ? -1 : 1;
        if (overW < 0.42 || overL > 1.6) {
          // Side contact: push out of the overlap and keep going.
          p.x += side * overW;
          c.x -= side * 0.05;
          if (this.glanceT <= 0) {
            this.glanceT = 0.35;
            this.combo = 0;
            p.glance(side);
            this.ev.sparks(p.x - side * PLAYER_HALF_W, clamp(-ds, -2, 2), 22, side);
            this.ev.glance();
          }
        } else {
          p.crash(side);
          c.hit = true;
          c.v = Math.max(c.v, p.v) + 9;
          c.vx = -side * 3;
          c.spin = side * 1.9;
          this.hitstop = 0.11;
          this.phase = 'crashed';
          this.ev.sparks(p.x - side * 0.4, -2.2, 70, side);
          this.finish();
          this.ev.crash();
          return;
        }
      } else if (!c.passed && ds < -(c.halfL * 0.5)) {
        c.passed = true;
        if (overW > -1.15 && p.v > c.v + 5) {
          this.combo = Math.min(9, this.combo + 1);
          this.comboT = 4;
          const pts = 100 * this.combo;
          this.score += pts;
          this.ev.nearMiss(pts, this.combo);
        }
      }
    }
  }

  private finish(): void {
    if (this.bot || this.score <= this.best) return;
    this.best = this.score;
    this.newBest = true;
    try {
      localStorage.setItem('avenue07.best', String(Math.floor(this.best)));
    } catch { /* ignore */ }
  }

  /** Simple lane picker used behind the title screen. */
  private autoSteer(): number {
    const p = this.player;
    const cur = clamp(Math.round(p.x / LANE_W + (LANES - 1) / 2), 0, LANES - 1);
    let bestLane = cur;
    let bestScore = -1e9;
    for (let l = Math.max(0, cur - 1); l <= Math.min(LANES - 1, cur + 1); l++) {
      let free = 130;
      const cars = this.traffic.cars;
      for (let i = 0; i < cars.length; i++) {
        const c = cars[i];
        if (!c.active) continue;
        if (c.lane !== l && c.toLane !== l && !(c.signal !== 0 && c.lane + c.signal === l)) continue;
        const d = c.s - p.s;
        if (d > -9 && d < 9 + (l === cur ? -9 : 0)) free = -60;
        else if (d > 0) free = Math.min(free, d);
      }
      const sc = free - Math.abs(l - cur) * 25 - Math.abs(l - 1.5) * 4;
      if (sc > bestScore) { bestScore = sc; bestLane = l; }
    }
    return clamp((laneX(bestLane) - p.x) * 0.55 - p.vx * 0.06, -1, 1);
  }
}

