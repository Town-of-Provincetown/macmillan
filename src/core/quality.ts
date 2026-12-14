// Frame intervals include GPU stalls. Require sustained pressure and use a longer
// recovery interval so a brief pause between zoom gestures won't reverse a step.
export class QualityGovernor {
  private previous = 0;
  private windowStart = 0;
  private count = 0;
  private elapsed = 0;
  private slowFrames = 0;
  private stableSince = 0;
  private lastMoving = false;
  level = 0;

  reset() {
    this.previous = 0;
    this.windowStart = 0;
    this.count = 0;
    this.elapsed = this.slowFrames = 0;
    this.stableSince = 0;
    this.lastMoving = false;
    this.level = 0;
  }

  getMoving(): boolean {
    return this.lastMoving;
  }

  sample(now: number, moving: boolean) {
    this.lastMoving = moving;
    if (this.previous === 0) {
      this.previous = now;
      this.windowStart = now;
      this.stableSince = now;
      return false;
    }
    const ms = now - this.previous;
    this.previous = now;
    if (moving || ms > 48) this.stableSince = now;
    if (!this.windowStart || ms > 1000) {
      this.windowStart = now;
      this.count = this.elapsed = this.slowFrames = 0;
      return false;
    }
    if (ms >= 50) this.slowFrames++;
    this.elapsed += ms;
    this.count++;
    if (now - this.windowStart < 1200 || this.count < 5) return false;
    // A fast mean can hide repeated long frames. Ignore isolated stalls.
    const missedTarget = this.slowFrames >= 3 && this.slowFrames > this.count * .05;
    const mean = this.elapsed / this.count;
    this.count = this.elapsed = this.slowFrames = 0;
    this.windowStart = now;
    const old = this.level;
    if (missedTarget || mean > (moving ? 30 : 42)) {
      this.level = Math.min(3, old + 1);
      this.stableSince = now;
    } else if (!moving && mean < 36 && now - this.stableSince > 6000) {
      this.level = Math.max(0, old - 1);
      this.stableSince = now;
    }
    return this.level !== old;
  }
}
