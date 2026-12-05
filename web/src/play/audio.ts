// Sound out: each game (and the menus' title screen) is a channel. A channel's samples are
// queued as short buffers just ahead of the playhead; if it falls behind or runs too far
// ahead, it resyncs, so sound never drifts from the picture by more than a few frames.

interface Channel {
  next: number; // context time the next buffer starts at
}

export class AudioOut {
  private ctx: AudioContext | null = null;
  private channels = new Map<number, Channel>();
  private master: GainNode | null = null;
  volume = 0.8;

  /** Browsers start sound only after a click or key; call this from one. */
  resume(): void {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext({ latencyHint: "interactive" });
        this.master = this.ctx.createGain();
        this.master.connect(this.ctx.destination);
      } catch {
        return;
      }
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  /** Queues one frame's interleaved stereo samples on a channel. */
  push(id: number, samples: Int16Array, rate: number, gain = 1): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || ctx.state !== "running" || samples.length < 2) return;
    this.master.gain.value = this.volume;
    const n = samples.length >> 1;
    const buf = ctx.createBuffer(2, n, rate);
    const l = buf.getChannelData(0), r = buf.getChannelData(1);
    const k = gain / 32768;
    for (let i = 0; i < n; i++) {
      l[i] = samples[i * 2] * k;
      r[i] = samples[i * 2 + 1] * k;
    }
    let ch = this.channels.get(id);
    if (!ch) {
      ch = { next: 0 };
      this.channels.set(id, ch);
    }
    const now = ctx.currentTime;
    const lead = 0.05;
    if (ch.next < now + 0.01 || ch.next > now + 0.25) ch.next = now + lead;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.master);
    src.start(ch.next);
    ch.next += buf.duration;
  }

  /** Forgets a channel's timing (a game paused or stopped). */
  reset(id: number): void {
    this.channels.delete(id);
  }
}
