/** Keyboard + touch state. Holds only numbers so the sim can poll it freely. */
export class Input {
  private left = false;
  private right = false;
  private up = false;
  private down = false;
  private touchSteer = 0;
  private touchBrake = false;
  private steerPointer = -1;

  constructor(surface: HTMLElement) {
    window.addEventListener('keydown', (e) => this.key(e, true));
    window.addEventListener('keyup', (e) => this.key(e, false));
    window.addEventListener('blur', () => this.clear());

    surface.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      if (this.steerPointer !== -1) {
        this.touchBrake = true; // second finger brakes
        return;
      }
      this.steerPointer = e.pointerId;
      this.setTouch(e, surface);
    });
    surface.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.steerPointer) this.setTouch(e, surface);
    });
    const end = (e: PointerEvent): void => {
      if (e.pointerId === this.steerPointer) {
        this.steerPointer = -1;
        this.touchSteer = 0;
      }
      this.touchBrake = false;
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }

  get steer(): number {
    const k = (this.right ? 1 : 0) - (this.left ? 1 : 0);
    return k !== 0 ? k : this.touchSteer;
  }
  get throttle(): boolean {
    return this.up;
  }
  get brake(): boolean {
    return this.down || this.touchBrake;
  }

  clear(): void {
    this.left = this.right = this.up = this.down = this.touchBrake = false;
    this.touchSteer = 0;
    this.steerPointer = -1;
  }

  private setTouch(e: PointerEvent, el: HTMLElement): void {
    const r = el.getBoundingClientRect();
    const t = ((e.clientX - r.left) / r.width - 0.5) * 3;
    this.touchSteer = t < -1 ? -1 : t > 1 ? 1 : t;
  }

  private key(e: KeyboardEvent, on: boolean): void {
    switch (e.code) {
      case 'ArrowLeft': case 'KeyA': this.left = on; break;
      case 'ArrowRight': case 'KeyD': this.right = on; break;
      case 'ArrowUp': case 'KeyW': this.up = on; break;
      case 'ArrowDown': case 'KeyS': this.down = on; break;
      default: return;
    }
    if (e.code.startsWith('Arrow')) e.preventDefault();
  }
}
