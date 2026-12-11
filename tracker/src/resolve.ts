import { CONFIG } from "./config";
import { run, type RunResult } from "./proc";

export type Resolver = () => Promise<RunResult>;

const ytDlp: Resolver = () => run(["yt-dlp", "-g", CONFIG.livePageUrl], CONFIG.resolveTimeoutMs);

export class StreamUrl {
  private url: string | null = null;
  private resolvedAt = 0;
  private refreshAt = 0;

  constructor(private readonly resolver: Resolver = ytDlp) {}

  invalidate(): void {
    this.url = null;
  }

  /** Returns the cached URL, resolving via yt-dlp when needed. */
  async get(): Promise<{ url: string; resolved: boolean; refreshError?: string }> {
    const now = Date.now();
    if (this.url && now < this.refreshAt) return { url: this.url, resolved: false };
    try {
      const url = await this.resolve();
      this.url = url;
      this.resolvedAt = now;
      this.refreshAt = now + CONFIG.urlMaxAgeMs;
      return { url, resolved: true };
    } catch (e) {
      if (!this.url) throw e;
      this.refreshAt = now + CONFIG.urlRefreshRetryMs;
      const ageMin = Math.round((now - this.resolvedAt) / 60_000);
      return { url: this.url, resolved: false, refreshError: `kept URL resolved ${ageMin} min ago: ${String(e)}` };
    }
  }

  private async resolve(): Promise<string> {
    const r = await this.resolver();
    const url = r.stdout.trim().split("\n")[0] ?? "";
    if (r.code !== 0 || url.length === 0) {
      throw new Error(`yt-dlp failed (exit ${r.code}): ${r.stderr.trim().slice(0, 300)}`);
    }
    return url;
  }
}
