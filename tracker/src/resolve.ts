import { CONFIG } from "./config";
import { run } from "./proc";

export class StreamUrl {
  private url: string | null = null;
  private resolvedAt = 0;

  invalidate(): void {
    this.url = null;
  }

  /** Returns the cached URL, resolving via yt-dlp when needed. */
  async get(): Promise<{ url: string; resolved: boolean }> {
    if (this.url && Date.now() - this.resolvedAt < CONFIG.urlMaxAgeMs) {
      return { url: this.url, resolved: false };
    }
    const r = await run(["yt-dlp", "-g", CONFIG.livePageUrl], CONFIG.resolveTimeoutMs);
    const url = r.stdout.trim().split("\n")[0] ?? "";
    if (r.code !== 0 || url.length === 0) {
      throw new Error(`yt-dlp failed (exit ${r.code}): ${r.stderr.trim().slice(0, 300)}`);
    }
    this.url = url;
    this.resolvedAt = Date.now();
    return { url, resolved: true };
  }
}
