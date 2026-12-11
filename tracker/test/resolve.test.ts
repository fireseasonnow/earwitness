import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { CONFIG } from "../src/config";
import type { RunResult } from "../src/proc";
import { StreamUrl } from "../src/resolve";

const ok = (url: string): RunResult => ({ code: 0, stdout: `${url}\naudio\n`, stderr: "" });
const botCheck: RunResult = { code: 1, stdout: "", stderr: "ERROR: [youtube] x: Sign in to confirm you're not a bot" };

function scripted(...results: RunResult[]) {
  const calls = { n: 0 };
  const resolver = async () => results[Math.min(calls.n++, results.length - 1)]!;
  return { resolver, calls };
}

const T0 = new Date("2026-12-11T02:44:14Z").getTime();
afterEach(() => setSystemTime());

describe("StreamUrl", () => {
  test("serves the cached URL until it is due a refresh", async () => {
    setSystemTime(T0);
    const { resolver, calls } = scripted(ok("a"), ok("b"));
    const s = new StreamUrl(resolver);
    expect(await s.get()).toEqual({ url: "a", resolved: true });
    setSystemTime(T0 + CONFIG.urlMaxAgeMs - 1);
    expect(await s.get()).toEqual({ url: "a", resolved: false });
    setSystemTime(T0 + CONFIG.urlMaxAgeMs);
    expect(await s.get()).toEqual({ url: "b", resolved: true });
    expect(calls.n).toBe(2);
  });

  test("a failed refresh keeps the cached URL and waits before asking again", async () => {
    setSystemTime(T0);
    const { resolver, calls } = scripted(ok("a"), botCheck, botCheck, ok("b"));
    const s = new StreamUrl(resolver);
    await s.get();

    setSystemTime(T0 + CONFIG.urlMaxAgeMs);
    const kept = await s.get();
    expect(kept.url).toBe("a");
    expect(kept.resolved).toBe(false);
    expect(kept.refreshError).toStartWith("kept URL resolved 30 min ago: Error: yt-dlp failed (exit 1)");

    setSystemTime(T0 + CONFIG.urlMaxAgeMs + CONFIG.urlRefreshRetryMs - 1);
    expect(await s.get()).toEqual({ url: "a", resolved: false });
    expect(calls.n).toBe(2);

    setSystemTime(T0 + CONFIG.urlMaxAgeMs + CONFIG.urlRefreshRetryMs);
    expect((await s.get()).refreshError).toStartWith("kept URL resolved 35 min ago");

    setSystemTime(T0 + CONFIG.urlMaxAgeMs + 2 * CONFIG.urlRefreshRetryMs);
    expect(await s.get()).toEqual({ url: "b", resolved: true });
    expect(calls.n).toBe(4);
  });

  test("a failed resolve throws once a capture has invalidated the URL", async () => {
    setSystemTime(T0);
    const s = new StreamUrl(scripted(ok("a"), botCheck).resolver);
    await s.get();
    s.invalidate();
    await expect(s.get()).rejects.toThrow("Sign in to confirm");
  });

  test("a failed first resolve throws", async () => {
    setSystemTime(T0);
    await expect(new StreamUrl(scripted(botCheck).resolver).get()).rejects.toThrow("yt-dlp failed (exit 1)");
  });

  test("an empty stdout is a failure", async () => {
    setSystemTime(T0);
    const empty: RunResult = { code: 0, stdout: "\n", stderr: "" };
    await expect(new StreamUrl(scripted(empty).resolver).get()).rejects.toThrow("yt-dlp failed (exit 0)");
  });
});
