import { localize } from "./localize";
import type { Clock } from "./time";

/**
 * Keeps an open page current by fetching it again and swapping in its
 * `[data-live]` elements, instead of a timed reload. The `[data-pause]` control
 * sits outside them, so a swap never takes focus away from it.
 *
 * Self-contained: it is serialised into the page with `toString`.
 */
export function follow(win: Window & typeof globalThis, render: (doc: Document) => void, everyMs: number): void {
  const doc = win.document;
  const ROOT = "[data-live]";

  // The build's assets are hashed, so a different list means a new deploy.
  const build = (d: Document): string =>
    [...d.querySelectorAll('link[href^="/_astro/"], script[src^="/_astro/"]')]
      .map((el) => el.getAttribute("href") ?? el.getAttribute("src"))
      .join(" ");

  const control = doc.querySelector<HTMLElement>("[data-pause]");
  const button = doc.querySelector<HTMLButtonElement>("[data-pause] button");

  const holding = (root: Element): boolean => {
    const sel = win.getSelection();
    if (sel !== null && !sel.isCollapsed && root.contains(sel.anchorNode)) return true;
    const active = doc.activeElement;
    return active !== null && active !== doc.body && root.contains(active);
  };

  const anchor = (): { at: string; top: number } | null => {
    if (win.scrollY <= 0) return null;
    for (const row of doc.querySelectorAll<HTMLElement>(`${ROOT} [data-at]`)) {
      const top = row.getBoundingClientRect().top;
      if (top >= 0) return { at: row.dataset.at ?? "", top };
    }
    return null;
  };

  const ours = build(doc);
  let last = "";
  let lastTick = Date.now();
  let timer = 0;
  let busy = false;
  let paused = false;

  const tick = async (): Promise<void> => {
    const res = await win.fetch(win.location.pathname, { headers: { accept: "text/html" } });
    if (!res.ok) return;
    const text = await res.text();
    if (paused || text === last) return;
    const next = new win.DOMParser().parseFromString(text, "text/html");
    const theirs = build(next);
    if (theirs !== "" && theirs !== ours) {
      // New markup may use classes only the new stylesheet has.
      win.location.reload();
      return;
    }
    const fresh = [...next.querySelectorAll(ROOT)];
    const current = [...doc.querySelectorAll(ROOT)];
    if (fresh.length === 0 || fresh.length !== current.length || current.some(holding)) return;

    render(next);
    const pin = anchor();
    current.forEach((root, i) => root.replaceWith(doc.adoptNode(fresh[i]!)));
    last = text;
    if (pin !== null) {
      const row = [...doc.querySelectorAll<HTMLElement>(`${ROOT} [data-at]`)].find(
        (r) => r.dataset.at === pin.at,
      );
      if (row !== undefined) win.scrollBy(0, row.getBoundingClientRect().top - pin.top);
    }
  };

  const schedule = (): void => {
    win.clearTimeout(timer);
    if (paused || doc.visibilityState === "hidden") return;
    timer = win.setTimeout(run, Math.max(0, everyMs - (Date.now() - lastTick)));
  };

  const run = async (): Promise<void> => {
    if (busy) return;
    busy = true;
    lastTick = Date.now();
    try {
      await tick();
    } catch {
      // Keep the page as it is and try again next tick.
    }
    busy = false;
    schedule();
  };

  if (control !== null && button !== null) {
    control.hidden = false;
    button.addEventListener("click", () => {
      paused = !paused;
      button.textContent = paused ? "Resume updates" : "Pause updates";
      // Resuming fetches at once: one page holds everything missed while paused.
      if (!paused) lastTick = 0;
      schedule();
    });
  }

  doc.addEventListener("visibilitychange", schedule);
  schedule();
}

/** The page's inline script: localize before first paint, then follow. */
export function liveScript(clockFn: (timeZone?: string) => Clock, everyMs: number): string {
  return [
    `(() => {`,
    `const localize = (${localize.toString()});`,
    `const clock = (${clockFn.toString()});`,
    `const render = (d) => localize(d, clock(), new Date());`,
    `render(document);`,
    `(${follow.toString()})(window, render, ${everyMs});`,
    `})();`,
  ].join("\n");
}
