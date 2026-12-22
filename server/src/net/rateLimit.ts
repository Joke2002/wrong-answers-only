/** Token buckets: `size` at once, refilled over `seconds`. */
export class RateLimiter {
  private buckets = new Map<string, { tokens: number; at: number }>();
  constructor(private size: number, private seconds: number) {
    setInterval(() => {
      const old = Date.now() - this.seconds * 1000;
      for (const [k, b] of this.buckets) if (b.at < old) this.buckets.delete(k);
    }, 60_000).unref();
  }
  private bucket(key: string) {
    const now = Date.now();
    const b = this.buckets.get(key) ?? { tokens: this.size, at: now };
    b.tokens = Math.min(this.size, b.tokens + ((now - b.at) / 1000) * (this.size / this.seconds));
    b.at = now;
    this.buckets.set(key, b);
    return b;
  }
  /** Is there anything left, without spending it. */
  has(key: string) { return this.bucket(key).tokens >= 1; }
  take(key: string) {
    const b = this.bucket(key);
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  }
}
