// Use monotonic elapsed time. Rendering may be throttled independently of playback.
export class PlaybackClock {
  second = 0;
  playing = false;
  rate: number;
  readonly durationSec: number;
  private last = 0;

  constructor(durationSec: number, rate = 1) {
    this.durationSec = durationSec;
    this.rate = rate;
  }

  play() {
    if (this.second >= this.durationSec) this.second = 0;
    this.last = performance.now();
    this.playing = true;
  }

  pause() {
    this.playing = false;
  }

  seek(second: number) {
    if (!Number.isFinite(second)) return;
    this.second = Math.min(this.durationSec, Math.max(0, second));
    this.last = performance.now();
  }

  update(now = performance.now()) {
    if (this.playing) {
      this.second = Math.min(this.durationSec, this.second + Math.max(0, now - this.last) * this.rate / 1000);
      this.last = now;
      if (this.second >= this.durationSec) this.pause();
    }
    return this.second;
  }
}
