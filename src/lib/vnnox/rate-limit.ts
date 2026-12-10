/**
 * VNNOX allows 15 calls a second and 1,500 an hour per IP. This limiter keeps
 * one process under both. The publish worker is the only process that calls
 * VNNOX, and it also checks the hourly budget in vnnox_call_log before it
 * starts, so restarts don't reset the count.
 */
export interface RateLimiterOptions {
  perSecond: number;
  perHour: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export class RateLimitBudgetExceeded extends Error {
  constructor() {
    super("VNNOX hourly call budget used up; try again later.");
    this.name = "RateLimitBudgetExceeded";
  }
}

export class RateLimiter {
  private readonly stamps: number[] = [];
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly opts: RateLimiterOptions) {
    this.now = opts.now ?? Date.now;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /** Calls made in the last hour, as seen by this process. */
  get usedThisHour(): number {
    this.prune();
    return this.stamps.length;
  }

  /** Waits for a free slot in the current second; throws if the hour is spent. */
  async acquire(): Promise<void> {
    for (;;) {
      this.prune();
      if (this.stamps.length >= this.opts.perHour) throw new RateLimitBudgetExceeded();
      const t = this.now();
      const lastSecond = this.stamps.filter((s) => s > t - 1000);
      if (lastSecond.length < this.opts.perSecond) {
        this.stamps.push(t);
        return;
      }
      await this.sleep(lastSecond[0] + 1000 - t);
    }
  }

  private prune() {
    const cutoff = this.now() - 3_600_000;
    while (this.stamps.length && this.stamps[0] <= cutoff) this.stamps.shift();
  }
}

/** Defaults a little under VNNOX's published limits, to leave headroom. */
export const VNNOX_LIMITS = { perSecond: 12, perHour: 1400 } as const;
