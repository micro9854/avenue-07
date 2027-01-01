import { ACESFilmicToneMapping, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Scene, WebGLRenderTarget, WebGLRenderer } from 'three';
import { SCROLL_PERIOD, lerp } from '../game/config';
import type { Game } from '../game/Game';
import { CameraRig } from './CameraRig';
import { City } from './City';
import { streakStrength } from './Lights';
import { Particles } from './Particles';
import { PlayerCar } from './PlayerCar';
import { PostFX } from './PostFX';
import { QUALITY, detectHardware, type Hardware, type QualitySpec, type Tier } from './quality';
import { Road } from './Road';
import { sceneFog, shared } from './shaders';
import { asphaltTexture } from './textures';
import { TrafficMesh } from './TrafficMesh';
import { Weather } from './Weather';

/** Owns the renderer and turns sim state into a frame. */
export class View {
  readonly renderer: WebGLRenderer;
  readonly hardware: Hardware;
  readonly rig = new CameraRig();
  readonly particles = new Particles();
  readonly road: Road;
  quality: QualitySpec;
  /** Adaptive resolution multiplier, 0.7..1. */
  resScale = 1;
  calls = 0;
  triangles = 0;
  private readonly scene = new Scene();
  private readonly city: City;
  private readonly car: PlayerCar;
  private readonly traffic: TrafficMesh;
  private readonly weather: Weather;
  private readonly post = new PostFX();
  private readonly refl: WebGLRenderTarget;
  private w = 1;
  private h = 1;
  private sprayT = 0;

  constructor(canvas: HTMLCanvasElement) {
    // Probe the tier first: only Low draws straight to the canvas and so
    // needs the canvas itself to be multisampled.
    const probe = new WebGLRenderer({ canvas: document.createElement('canvas') });
    this.hardware = detectHardware(probe);
    probe.dispose();
    probe.forceContextLoss();

    const r = new WebGLRenderer({ canvas, antialias: this.hardware.tier === 'low', powerPreference: 'high-performance', alpha: false, stencil: false });
    this.renderer = r;
    r.toneMapping = ACESFilmicToneMapping;
    r.toneMappingExposure = 1.08;
    r.shadowMap.enabled = false;
    r.info.autoReset = false;

    const noise = asphaltTexture();
    this.scene.fog = sceneFog;
    this.road = new Road(noise);
    this.city = new City(noise);
    this.car = new PlayerCar(noise);
    this.traffic = new TrafficMesh(noise);
    this.weather = new Weather(noise);
    this.scene.add(this.road.group, this.city.group, this.car.group, this.car.lights.group, this.traffic.group, this.traffic.lights.group, this.weather.group, this.particles.mesh);

    this.refl = new WebGLRenderTarget(4, 4, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter });
    this.quality = QUALITY[this.hardware.tier];
    this.setQuality(this.hardware.tier);
  }

  setQuality(t: Tier): void {
    const q = QUALITY[t];
    this.quality = q;
    this.road.setQuality(q, q.reflScale > 0 ? this.refl.texture : null);
    this.weather.setQuality(q);
    streakStrength.value = q.streaks;
    shared.uEmit.value = q.bloom > 0 ? 1 : 0.5;
    if (q.bloom === 0) this.post.release();
    if (q.reflScale === 0) this.refl.dispose();
    this.resize(this.w, this.h, this.rig.vertical);
  }

  /** `w` and `h` are CSS pixels of the stage. */
  resize(w: number, h: number, vertical: boolean): void {
    this.w = w;
    this.h = h;
    const q = this.quality, r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.dpr) * this.resScale);
    r.setSize(w, h, false);
    const bw = r.domElement.width, bh = r.domElement.height;
    shared.uRes.value.set(bw, bh);
    if (q.bloom > 0) this.post.setSize(bw, bh, q);
    if (q.reflScale > 0) this.refl.setSize(Math.max(2, Math.round(bw * q.reflScale)), Math.max(2, Math.round(bh * q.reflScale)));
    this.rig.setAspect(w / h, vertical);
  }

  /** Compiles every shader up front so the first corner does not hitch. */
  warm(): void {
    this.renderer.compile(this.scene, this.rig.main);
  }

  update(game: Game, alpha: number, dt: number, time: number): void {
    const p = game.player;
    const s = lerp(p.prevS, p.s, alpha), x = lerp(p.prevX, p.x, alpha);
    const boost = Math.min(1, Math.max(0, (p.v * 3.6 - 120) / 110));
    shared.uTime.value = time;
    shared.uScroll.value = s % SCROLL_PERIOD;
    shared.uPlayer.value.set(x, p.brake, boost, p.yaw);

    this.city.update(s);
    this.car.update(dt, time, x, p.v, p.steer, p.brake, p.pitch, p.roll, p.yaw, boost);
    this.traffic.update(game.traffic.cars, s, alpha, time);
    this.rig.update(dt, time, x, p.v, p.crashed ? 0 : p.accel, p.vx);
    this.weather.update(dt, p.v, this.rig.pixelAngle(this.renderer.domElement.height));

    this.sprayT -= dt;
    if (this.sprayT <= 0 && dt > 0 && p.v > 15) {
      this.sprayT = 0.026;
      const g = Math.min(1, p.v / 55);
      this.particles.spray(x - 0.9, 2.1, p.v, g);
      this.particles.spray(x + 0.9, 2.1, p.v, g);
      const cars = game.traffic.cars;
      for (let i = 0; i < cars.length; i++) {
        const c = cars[i], z = s - c.s;
        if (c.active && z < -3 && z > -45) this.particles.spray(c.x + (Math.random() < 0.5 ? -c.halfW : c.halfW) * 0.85, z + c.halfL, c.v, 0.9);
      }
    }
    this.particles.update(dt);
  }

  render(): void {
    const r = this.renderer;
    r.info.reset();
    if (this.quality.reflScale > 0) {
      r.setRenderTarget(this.refl);
      r.render(this.scene, this.rig.mirror);
    }
    if (this.quality.bloom > 0) {
      r.setRenderTarget(this.post.target);
      r.render(this.scene, this.rig.main);
      this.post.render(r);
    } else {
      r.setRenderTarget(null);
      r.render(this.scene, this.rig.main);
    }
    this.calls = r.info.render.calls;
    this.triangles = r.info.render.triangles;
  }
}
