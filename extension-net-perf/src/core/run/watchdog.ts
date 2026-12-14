/**
 * Memory watchdog for a run: samples the host's heap every few seconds and, when it has grown by more
 * than the limit since the run started, calls `onTrip` once (the session drops its View Results Tree and
 * warns). The aggregates themselves are bounded; this guards against what is not (big recorded bodies).
 */
export class MemoryWatchdog {
  private timer?: ReturnType<typeof setInterval>;
  private base = 0;
  tripped = false;
  peakGrowth = 0;
  constructor(private limitBytes: number, private onTrip: (growth: number) => void, private heap = () => process.memoryUsage().heapUsed, private everyMs = 5000) {}
  start() {
    this.base = this.heap();
    this.timer = setInterval(() => this.check(), this.everyMs);
    this.timer.unref?.();
    return this;
  }
  check() {
    const g = this.heap() - this.base;
    if (g > this.peakGrowth) this.peakGrowth = g;
    if (!this.tripped && g > this.limitBytes) { this.tripped = true; this.onTrip(g); }
  }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = undefined; }
}
