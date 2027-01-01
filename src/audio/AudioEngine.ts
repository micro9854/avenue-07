/** Everything is synthesised with Web Audio: there are no sound files to load. */
export class AudioEngine {
  muted = false;
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private saw!: OscillatorNode;
  private saw2!: OscillatorNode;
  private sub!: OscillatorNode;
  private whine!: OscillatorNode;
  private engGain!: GainNode;
  private engLp!: BiquadFilterNode;
  private whineGain!: GainNode;
  private windGain!: GainNode;
  private windBp!: BiquadFilterNode;
  private tyreGain!: GainNode;
  private scrapeGain!: GainNode;
  private rainGain!: GainNode;
  private tick = 0;
  private gear = 0;

  constructor() {
    try { this.muted = localStorage.getItem('avenue07.muted') === '1'; } catch { /* ignore */ }
  }

  /** Must be called from a user gesture (browser autoplay rule). */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    if (typeof AudioContext === 'undefined') return;
    const c = new AudioContext({ latencyHint: 'interactive' });
    this.ctx = c;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 5;
    this.master = c.createGain();
    this.master.gain.value = this.muted ? 0 : 0.75;
    this.master.connect(comp).connect(c.destination);

    const n = c.sampleRate * 3;
    this.noise = c.createBuffer(1, n, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;

    // Engine: two detuned saws and a sub through soft clipping and a lowpass.
    this.engLp = c.createBiquadFilter();
    this.engLp.type = 'lowpass';
    this.engLp.Q.value = 1.6;
    const shape = c.createWaveShaper();
    const curve = new Float32Array(257);
    for (let i = 0; i < 257; i++) curve[i] = Math.tanh(((i - 128) / 128) * 2.4);
    shape.curve = curve;
    this.engGain = this.gain(0);
    this.saw = this.osc('sawtooth', 0.34, shape);
    this.saw2 = this.osc('sawtooth', 0.26, shape);
    this.sub = this.osc('triangle', 0.55, shape);
    shape.connect(this.engLp).connect(this.engGain).connect(this.master);
    this.whineGain = this.gain(0);
    this.whine = this.osc('sine', 1, this.whineGain);
    this.whineGain.connect(this.master);

    // Rain bed: a dull wash plus a bright patter.
    this.rainGain = this.gain(0);
    this.loop('bandpass', 900, 0.35, 0.55).connect(this.rainGain);
    this.loop('highpass', 5200, 0.5, 0.2).connect(this.rainGain);
    this.rainGain.connect(this.master);

    this.windGain = this.gain(0);
    this.windBp = this.loop('bandpass', 500, 0.7, 1) as BiquadFilterNode;
    this.windBp.connect(this.windGain).connect(this.master);
    this.tyreGain = this.gain(0);
    this.loop('bandpass', 2600, 0.8, 1).connect(this.tyreGain).connect(this.master);
    this.scrapeGain = this.gain(0);
    this.loop('bandpass', 3400, 5, 2.4).connect(this.scrapeGain).connect(this.master);
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    try { localStorage.setItem('avenue07.muted', this.muted ? '1' : '0'); } catch { /* ignore */ }
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.75, this.ctx.currentTime, 0.03);
    return this.muted;
  }

  /** Parameter updates run at ~30 Hz; the ramps in between are native. */
  update(dt: number, kmh: number, accel: number, steer: number, brake: number, scrape: number, active: boolean, crashed: boolean): void {
    if (!this.ctx) return;
    this.tick += dt;
    if (this.tick < 0.033) return;
    this.tick = 0;
    const t = this.ctx.currentTime, k = 0.06;

    // Six-speed box: pitch climbs in each gear then drops on the shift.
    const top = (this.gear + 1) * 42, low = this.gear * 42 - 9;
    if (kmh > top && this.gear < 5) this.gear++;
    else if (kmh < low && this.gear > 0) this.gear--;
    const lo = this.gear * 27, hi = (this.gear + 1) * 42;
    const rpm = Math.min(1.1, Math.max(0.22, (kmh - lo) / (hi - lo) * 0.72 + 0.28));
    const f = 42 + rpm * 78;
    const load = Math.min(1, Math.max(0, accel / 7));
    this.saw.frequency.setTargetAtTime(f, t, k);
    this.saw2.frequency.setTargetAtTime(f * 1.507, t, k);
    this.sub.frequency.setTargetAtTime(f * 0.5, t, k);
    this.engLp.frequency.setTargetAtTime(260 + rpm * 750 + load * 900, t, k);
    this.engGain.gain.setTargetAtTime(active && !crashed ? 0.13 + load * 0.08 : crashed && active ? 0.03 : 0.045, t, 0.09);
    this.whine.frequency.setTargetAtTime(380 + kmh * 7.5, t, 0.1);
    this.whineGain.gain.setTargetAtTime(active && !crashed ? 0.004 + load * 0.006 : 0, t, 0.1);
    this.rainGain.gain.setTargetAtTime(0.13, t, 0.4);
    this.windBp.frequency.setTargetAtTime(300 + kmh * 4, t, 0.1);
    this.windGain.gain.setTargetAtTime(active ? Math.min(0.2, kmh * kmh * 0.0000042) : 0, t, 0.1);
    this.tyreGain.gain.setTargetAtTime(active ? Math.min(1, kmh / 200) * (0.035 + Math.abs(steer) * 0.045 + brake * 0.09) : 0, t, 0.05);
    this.scrapeGain.gain.setTargetAtTime(active ? scrape * 0.2 : 0, t, 0.02);
  }

  whoosh(combo: number): void {
    this.burst('bandpass', 700, 2600, 0.28, 0.32, 1.2);
    const c = this.ctx;
    if (!c) return;
    const o = c.createOscillator(), g = c.createGain(), t = c.currentTime;
    o.type = 'sine';
    o.frequency.value = 520 * Math.pow(2, Math.min(8, combo - 1) / 6);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.07, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.32);
  }

  hit(): void {
    this.burst('bandpass', 2400, 900, 0.22, 0.6, 2);
  }

  crash(): void {
    this.burst('lowpass', 5000, 160, 1.1, 1.5, 0.7);
    this.burst('bandpass', 3800, 1500, 0.5, 0.7, 3);
    const c = this.ctx;
    if (!c) return;
    const o = c.createOscillator(), g = c.createGain(), t = c.currentTime;
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(28, t + 0.5);
    g.gain.setValueAtTime(0.9, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.62);
  }

  private burst(type: BiquadFilterType, f0: number, f1: number, dur: number, vol: number, q: number): void {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise;
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random() * 1.5, dur + 0.05);
  }

  private gain(v: number): GainNode {
    const g = this.ctx!.createGain();
    g.gain.value = v;
    return g;
  }

  private osc(type: OscillatorType, vol: number, to: AudioNode): OscillatorNode {
    const o = this.ctx!.createOscillator();
    o.type = type;
    o.frequency.value = 60;
    o.connect(this.gain(vol)).connect(to);
    o.start();
    return o;
  }

  private loop(type: BiquadFilterType, freq: number, q: number, vol: number): AudioNode {
    const s = this.ctx!.createBufferSource(), f = this.ctx!.createBiquadFilter(), g = this.gain(vol);
    s.buffer = this.noise;
    s.loop = true;
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    s.connect(g).connect(f);
    s.start(0, Math.random() * 2);
    return f;
  }
}
