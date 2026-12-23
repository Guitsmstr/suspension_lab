/**
 * PC screen flow (E4-S1 R12/R13). Pure state, no DOM: the single owner of
 * which screen is open and whether the simulation is stopped.
 */
export type ScreenId = 'home' | 'driving' | 'pause' | 'settings' | 'tune' | 'chapters';

export class ScreenFlow {
  private stack: ScreenId[] = ['home'];
  /** False until the first drive: the start screen has nothing to go back to. */
  private started = false;
  private readonly listeners = new Set<(now: ScreenId, before: ScreenId) => void>();

  get current(): ScreenId {
    return this.stack[this.stack.length - 1];
  }

  /** Menus stop the simulation; tuning keeps it running (R12, R20). */
  get stopped(): boolean {
    return this.current !== 'driving' && this.current !== 'tune';
  }

  /** The first run is under way, so the start screen can be left with Esc. */
  get canResume(): boolean {
    return this.started;
  }

  onChange(fn: (now: ScreenId, before: ScreenId) => void): void {
    this.listeners.add(fn);
  }

  /** Leaves every menu for the road. */
  drive(): void {
    this.started = true;
    this.go(['driving']);
  }

  pause(): void {
    if (this.current === 'driving' || this.current === 'tune') this.go(['driving', 'pause']);
  }

  home(): void {
    this.go(this.started ? ['driving', 'home'] : ['home']);
  }

  /** Settings return to the screen they were opened from. */
  settings(): void {
    if (this.current !== 'settings') this.go([...this.stack, 'settings']);
  }

  /** The chapter list opens over the pause menu. */
  chapters(): void {
    if (this.current === 'pause') this.go([...this.stack, 'chapters']);
  }

  /** Tuning is a view of the running car, wherever it was opened from. */
  tune(): void {
    if (this.started) this.go(['driving', 'tune']);
  }

  /** Esc: exactly one step back; from the road it opens the pause menu. */
  back(): void {
    if (this.current === 'driving') this.pause();
    else if (this.stack.length > 1) this.go(this.stack.slice(0, -1));
  }

  private go(next: ScreenId[]): void {
    const before = this.current;
    this.stack = next;
    if (this.current === before) return;
    for (const fn of this.listeners) fn(this.current, before);
  }
}
