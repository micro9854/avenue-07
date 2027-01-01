import type { Game } from '../game/Game';
import type { TierChoice } from '../render/quality';
import './styles.css';

export interface HudActions {
  start(): void;
  pause(): void;
  mute(): void;
  frame(): void;
  quality(t: TierChoice): void;
}

const svg = (d: string): string => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON = {
  restart: svg('<path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v4.5h4.5"/>'),
  sound: svg('<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>'),
  muted: svg('<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5"/>'),
  frame: svg('<rect x="7.5" y="3" width="9" height="18" rx="2"/>'),
  gear: svg('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
};

/** True when the main way to point is a finger, so keyboard hints are no use. */
const TOUCH = matchMedia('(pointer: coarse)').matches;
const KEYS = TOUCH
  ? '<dt>Hold left or right</dt><dd>Steer</dd><dt>Add a second finger</dt><dd>Brake</dd>'
  : '<dt>A D</dt><dd>Steer</dd><dt>W</dt><dd>Push past cruise speed</dd><dt>S</dt><dd>Brake</dd><dt>R</dt><dd>Restart</dd><dt>V</dt><dd>9:16 frame</dd>';

const TIERS: readonly TierChoice[] = ['auto', 'low', 'medium', 'high'];

/** DOM HUD. Text nodes are only written when the shown value changes. */
export class Hud {
  private readonly q: <T extends HTMLElement>(s: string) => T;
  private readonly speed: HTMLElement;
  private readonly score: HTMLElement;
  private readonly combo: HTMLElement;
  private readonly dist: HTMLElement;
  private readonly miss: HTMLElement;
  private readonly card: HTMLElement;
  private readonly top: HTMLElement;
  private readonly stats: HTMLElement;
  private readonly panel: HTMLElement;
  private shown = '';
  private t = 0;
  private vSpeed = -1;
  private vScore = -1;
  private vCombo = -1;
  private vDist = -1;

  constructor(root: HTMLElement, a: HudActions) {
    root.innerHTML = `
      <div class="top"><div class="score"><span id="score">0</span><span class="combo" id="combo"></span></div><div class="dist" id="dist">0.00 km</div><div class="miss" id="miss" aria-live="polite"></div></div>
      <div class="card" id="card"></div>
      <div class="speed"><b id="speed">0</b><span>km/h</span></div>
      <div class="stats" id="stats" hidden></div>
      <div class="panel" id="panel" hidden><h2>Quality</h2><div class="seg" role="group" aria-label="Quality">${TIERS.map((t) => `<button data-q="${t}" aria-pressed="false">${t[0].toUpperCase()}${t.slice(1)}</button>`).join('')}</div><p id="info"></p></div>
      <div class="tools">
        <button id="b-restart" aria-label="Restart (R)" title="Restart (R)">${ICON.restart}</button>
        <button id="b-frame" aria-label="Vertical 9:16 frame (V)" title="Vertical 9:16 frame (V)" aria-pressed="false">${ICON.frame}</button>
        <button id="b-gear" aria-label="Quality (Q)" title="Quality (Q)" aria-expanded="false">${ICON.gear}</button>
        <button id="b-mute" aria-label="Mute (M)" title="Mute (M)" aria-pressed="false">${ICON.sound}</button>
      </div>`;
    this.q = <T extends HTMLElement>(s: string): T => root.querySelector(s) as T;
    this.speed = this.q('#speed');
    this.score = this.q('#score');
    this.combo = this.q('#combo');
    this.dist = this.q('#dist');
    this.miss = this.q('#miss');
    this.card = this.q('#card');
    this.top = this.q('.top');
    this.stats = this.q('#stats');
    this.panel = this.q('#panel');

    const bind = (id: string, fn: () => void): void => {
      const b = this.q<HTMLButtonElement>(id);
      b.addEventListener('click', () => { fn(); b.blur(); });
    };
    bind('#b-restart', a.start);
    bind('#b-frame', a.frame);
    bind('#b-gear', () => this.togglePanel());
    bind('#b-mute', a.mute);
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-q]')) {
      b.addEventListener('click', () => { a.quality(b.dataset.q as TierChoice); b.blur(); });
    }
    this.card.addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest('button')?.dataset.act;
      if (act === 'start') a.start();
      else if (act === 'resume') a.pause();
    });
  }

  togglePanel(): void {
    this.panel.hidden = !this.panel.hidden;
    this.q('#b-gear').setAttribute('aria-expanded', String(!this.panel.hidden));
  }

  setMuted(m: boolean): void {
    const b = this.q('#b-mute');
    b.innerHTML = m ? ICON.muted : ICON.sound;
    b.setAttribute('aria-pressed', String(m));
  }

  setFrame(v: boolean): void {
    this.q('#b-frame').setAttribute('aria-pressed', String(v));
  }

  setQuality(choice: TierChoice, info: string): void {
    for (const t of TIERS) this.q(`[data-q="${t}"]`).setAttribute('aria-pressed', String(t === choice));
    this.q('#info').textContent = info;
  }

  nearMiss(points: number, combo: number): void {
    this.miss.textContent = combo > 1 ? `Near miss +${points}, ${combo} in a row` : `Near miss +${points}`;
    this.miss.classList.remove('show');
    void this.miss.offsetWidth;
    this.miss.classList.add('show');
  }

  toggleStats(): boolean {
    this.stats.hidden = !this.stats.hidden;
    return !this.stats.hidden;
  }

  setStats(s: string): void {
    this.stats.textContent = s;
  }

  update(g: Game, dt: number): void {
    const view = g.paused ? 'paused' : g.phase;
    if (view !== this.shown) this.show(view, g);
    this.t += dt;
    if (this.t < 0.066) return;
    this.t = 0;
    const kmh = Math.round(g.player.v * 3.6);
    if (kmh !== this.vSpeed) this.speed.textContent = String((this.vSpeed = kmh));
    const sc = Math.floor(g.score);
    if (sc !== this.vScore) this.score.textContent = (this.vScore = sc).toLocaleString('en-US');
    if (g.combo !== this.vCombo) this.combo.textContent = (this.vCombo = g.combo) > 1 ? `×${g.combo}` : '';
    const d = Math.floor(g.distance / 10);
    if (d !== this.vDist) this.dist.textContent = `${((this.vDist = d) / 100).toFixed(2)} km`;
  }

  private show(view: string, g: Game): void {
    this.shown = view;
    this.top.style.opacity = view === 'play' ? '1' : '0';
    this.card.hidden = view === 'play';
    const score = Math.floor(g.score).toLocaleString('en-US'), best = Math.floor(g.best).toLocaleString('en-US');
    if (view === 'menu') {
      this.card.innerHTML = `<h1>Avenue <em>07</em></h1><p>${g.best > 0 ? `Your best is ${best}` : 'Thread the traffic.<br>Close passes score more.'}</p>
        <button class="go" data-act="start">Drive</button>
        <dl class="keys">${KEYS}</dl>`;
    } else if (view === 'paused') {
      this.card.innerHTML = '<h1>Paused</h1><button class="go" data-act="resume">Keep driving</button>';
    } else if (view === 'crashed') {
      this.card.innerHTML = `<h1>${g.newBest ? 'New best' : 'Crashed'} <em>${score}</em></h1><p>${(g.distance / 1000).toFixed(2)} km driven${g.newBest ? '' : `<br>Your best is ${best}`}</p>
        <button class="go" data-act="start">${TOUCH ? 'Restart' : 'Restart (R)'}</button>`;
    }
  }
}
