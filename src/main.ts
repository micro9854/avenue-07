import '@fontsource-variable/space-grotesk';
import { AudioEngine } from './audio/AudioEngine';
import { KMH, STEP } from './game/config';
import { Game } from './game/Game';
import { Input } from './game/Input';
import type { Tier, TierChoice } from './render/quality';
import { WET } from './render/Road';
import { View } from './render/View';
import { Hud } from './ui/Hud';

const params = new URLSearchParams(location.search);
const stage = document.getElementById('stage')!;
const canvas = document.getElementById('view') as HTMLCanvasElement;

const load = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const save = (k: string, v: string): void => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };

async function boot(): Promise<void> {
  // Sign textures are drawn with the HUD font, so wait for it (bundled, not remote).
  await document.fonts.load('700 40px "Space Grotesk Variable"').catch(() => undefined);

  const view = new View(canvas);
  const audio = new AudioEngine();
  const input = new Input(stage);
  let hud: Hud;

  const game = new Game(input, {
    nearMiss: (p, c) => { hud.nearMiss(p, c); audio.whoosh(c); },
    sparks: (x, z, n, side) => view.particles.sparks(x, z, n, side),
    glance: () => { view.rig.kick(0.45); audio.hit(); },
    crash: () => { view.rig.kick(1); audio.crash(); },
  });

  // ---- framing -----------------------------------------------------------
  let vertical = params.get('frame') === '9x16';
  const layout = (): void => {
    stage.classList.toggle('vertical', vertical);
    const r = stage.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) view.resize(r.width, r.height, vertical || r.width < r.height * 0.8);
  };
  const toggleFrame = (): void => { vertical = !vertical; hud.setFrame(vertical); layout(); };

  // ---- quality -----------------------------------------------------------
  const asChoice = (v: string | null): TierChoice | null => (v === 'auto' || v === 'low' || v === 'medium' || v === 'high' ? v : null);
  let choice: TierChoice = asChoice(params.get('q')) ?? asChoice(load('avenue07.quality')) ?? 'auto';
  const describe = (): void => {
    const q = view.quality, hw = view.hardware;
    hud.setQuality(choice, `${choice === 'auto' ? `Auto picked ${q.tier}. ` : ''}Pixel ratio up to ${(q.dpr * view.resScale).toFixed(2)}. ${hw.gpu}. Rendering with WebGL2${hw.webgpu ? ' (WebGPU is also available)' : ''}.`);
  };
  const applyTier = (t: Tier): void => { view.setQuality(t); layout(); describe(); };
  const setQuality = (c: TierChoice): void => {
    choice = c;
    save('avenue07.quality', c);
    view.resScale = 1;
    slow = 0;
    undo = null;
    capped = false;
    applyTier(c === 'auto' ? view.hardware.tier : c);
  };

  const start = (): void => {
    audio.unlock();
    input.clear();
    game.start();
    view.rig.snap(game.player.x);
  };
  const pause = (): void => { if (game.phase === 'play') game.paused = !game.paused; };
  const mute = (): void => { audio.unlock(); hud.setMuted(audio.toggleMute()); };

  hud = new Hud(document.getElementById('hud')!, { start, pause, mute, frame: toggleFrame, quality: setQuality });
  hud.setMuted(audio.muted);
  hud.setFrame(vertical);

  let statsOn = false;
  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    switch (e.code) {
      case 'KeyR': start(); break;
      case 'Enter': case 'Space':
        if (e.target instanceof HTMLButtonElement) break;
        if (game.paused) pause(); else if (game.phase !== 'play') start();
        break;
      case 'KeyP': case 'Escape': pause(); break;
      case 'KeyM': mute(); break;
      case 'KeyV': toggleFrame(); break;
      case 'KeyQ': hud.togglePanel(); break;
      case 'KeyF': statsOn = hud.toggleStats(); break;
      default: return;
    }
  });
  window.addEventListener('resize', layout);
  document.addEventListener('visibilitychange', () => { if (document.hidden && game.phase === 'play') game.paused = true; });

  // ---- main loop ---------------------------------------------------------
  let last = performance.now(), acc = 0, clock = 0;
  let avg = 16.7, cpu = 0, slow = 0, settle = 2, statT = 0;

  /**
   * Auto mode only: shed resolution first, then a whole tier. If a cut does
   * not help, the browser or display is the limit, so undo it and stop.
   */
  let before = 0, undo: { tier: Tier; scale: number } | null = null, capped = false;
  const adapt = (dt: number): void => {
    if (choice !== 'auto' || document.hidden || capped) return;
    if (settle > 0) { settle -= dt; return; }
    if (undo) {
      if (avg > before * 0.92) {
        capped = true;
        view.resScale = undo.scale;
        applyTier(undo.tier);
        return;
      }
      undo = null;
    }
    slow = avg > 21 ? slow + dt : 0;
   
    if (slow > 2.5) {
      slow = 0;
      settle = 2.5;
      before = avg;
      undo = { tier: view.quality.tier, scale: view.resScale };
      if (view.resScale > 0.75) { view.resScale = Math.max(0.7, view.resScale - 0.15); layout(); describe(); }
      else if (view.quality.tier !== 'low') { view.resScale = 1; applyTier(view.quality.tier === 'high' ? 'medium' : 'low'); }
    }
  };

  const advance = (dt: number): void => {
    const t = game.scaleTime(dt);
    acc += t;
    while (acc >= STEP) { game.step(STEP); acc -= STEP; }
    clock += game.paused ? 0 : dt;
    view.update(game, acc / STEP, t, clock);
    const p = game.player;
    audio.update(dt, p.v * KMH, p.accel, p.steer, p.brake, p.scrape, game.phase !== 'menu' && !game.paused, p.crashed);
    hud.update(game, dt);
  };

  const frame = (now: number): void => {
    requestAnimationFrame(frame);
    const raw = now - last;
    last = now;
    if (raw > 0 && raw < 250) avg += (raw - avg) * 0.05;
    const dt = Math.min(0.05, Math.max(0, raw / 1000));
    const t0 = performance.now();
    advance(dt);
    view.render();
    cpu += (performance.now() - t0 - cpu) * 0.05;
    adapt(dt);
    if (statsOn && (statT += dt) > 0.25) {
      statT = 0;
      hud.setStats(`${(1000 / avg).toFixed(0)} fps  ${avg.toFixed(1)} ms\n${cpu.toFixed(2)} ms cpu\n${view.calls} draw calls\n${(view.triangles / 1000).toFixed(0)}k triangles\n${canvas.width} × ${canvas.height} ${view.quality.tier}`);
    }
  };

  applyTier(choice === 'auto' ? view.hardware.tier : choice);
  view.update(game, 0, 0, 0);
  view.warm();
  if (params.has('stats')) statsOn = hud.toggleStats();
  // Console handle for tuning: edit __avenue.wet then call __avenue.applyWet().
  Object.assign(window, { __avenue: { game, view, advance, wet: WET, applyWet: () => view.road.applyWet() } });
  requestAnimationFrame((t) => { last = t; frame(t); });
}

void boot();
