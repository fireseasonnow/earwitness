import { describe, expect, test } from "bun:test";
import { localize } from "../src/lib/localize";
import { follow, liveScript } from "../src/lib/live";
import { clock } from "../src/lib/time";

const ROW_H = 30;
const LOG_TOP = 400;
const CSS = "/_astro/index.aaa.css";

type Row = { dataset: { at: string }; getBoundingClientRect: () => { top: number } };
type Root = { rows: Row[]; contains: (n: unknown) => boolean; replaceWith: (r: Root) => void };

type Button = { textContent: string; click: () => void; addEventListener: (_: string, f: () => void) => void };

function fakeButton(): Button {
  const b: Button = {
    textContent: "Pause updates",
    click: () => {},
    addEventListener: (_, f) => {
      b.click = f;
    },
  };
  return b;
}

function fakeDoc(assets: string[], rowsAt: string[] | null, scrollY: () => number) {
  const doc = {
    root: null as Root | null,
    pause: { hidden: true },
    button: fakeButton(),
    body: { tag: "body" },
    activeElement: null as unknown,
    visibilityState: "visible",
    listener: null as null | (() => void),
    querySelectorAll(sel: string) {
      if (sel.startsWith("link")) {
        return assets.map((a) => ({ getAttribute: (k: string) => (k === "href" ? a : null) }));
      }
      if (sel === "[data-live]") return doc.root === null ? [] : [doc.root];
      if (sel.endsWith("[data-at]")) return doc.root?.rows ?? [];
      return [];
    },
    querySelector: (sel: string) =>
      sel === "[data-pause]" ? doc.pause : sel === "[data-pause] button" ? doc.button : null,
    adoptNode: (n: Root) => n,
    addEventListener: (_: string, f: () => void) => {
      doc.listener = f;
    },
  };
  doc.activeElement = doc.body;
  if (rowsAt !== null) {
    const root: Root = {
      rows: [],
      contains: (n) => n === root || root.rows.includes(n as Row),
      replaceWith: (r) => {
        doc.root = r;
      },
    };
    root.rows = rowsAt.map((at, i) => ({
      dataset: { at },
      getBoundingClientRect: () => ({ top: LOG_TOP + i * ROW_H - scrollY() }),
    }));
    doc.root = root;
  }
  return doc;
}

function setup(rowsAt = ["b", "a"]) {
  const responses: Array<{ ok: boolean; text: string } | Error> = [];
  const pages = new Map<string, { assets: string[]; rows: string[] | null }>();
  const state = { scrollY: 0, reloads: 0, fetches: 0, renders: 0, selection: null as unknown };
  let pending: (() => Promise<void>) | null = null;
  let delay = -1;
  const doc = fakeDoc([CSS], rowsAt, () => state.scrollY);
  const win = {
    document: doc,
    location: { pathname: "/", reload: () => state.reloads++ },
    get scrollY() {
      return state.scrollY;
    },
    scrollBy: (_: number, dy: number) => {
      state.scrollY += dy;
    },
    getSelection: () =>
      state.selection === null ? null : { isCollapsed: false, anchorNode: state.selection },
    fetch: async () => {
      state.fetches++;
      const r = responses.shift() ?? { ok: true, text: "same" };
      if (r instanceof Error) throw r;
      return { ok: r.ok, text: async () => r.text };
    },
    DOMParser: class {
      parseFromString(text: string) {
        const p = pages.get(text) ?? { assets: [CSS], rows: ["b", "a"] };
        return fakeDoc(p.assets, p.rows, () => state.scrollY);
      }
    },
    setTimeout: (f: () => Promise<void>, ms: number) => {
      pending = f;
      delay = ms;
      return 1;
    },
    clearTimeout: () => {
      pending = null;
    },
  };
  follow(win as unknown as Window & typeof globalThis,() => state.renders++, 30_000);
  const tick = async () => {
    const f = pending;
    pending = null;
    await f?.();
  };
  return {
    win,
    doc,
    state,
    responses,
    pages,
    tick,
    scheduled: () => pending !== null,
    delay: () => delay,
  };
}

describe("follow", () => {
  test("swaps in a fresh copy, rendered first, without reloading", async () => {
    const t = setup();
    t.pages.set("v2", { assets: [CSS], rows: ["c", "b", "a"] });
    t.responses.push({ ok: true, text: "v2" });
    await t.tick();
    expect(t.state.renders).toBe(1);
    expect(t.doc.root!.rows.map((r) => r.dataset.at)).toEqual(["c", "b", "a"]);
    expect(t.state.reloads).toBe(0);
    expect(t.scheduled()).toBe(true);
  });

  test("leaves the page alone when the bytes have not changed", async () => {
    const t = setup();
    t.responses.push({ ok: true, text: "v1" }, { ok: true, text: "v1" });
    await t.tick();
    const root = t.doc.root;
    await t.tick();
    expect(t.state.renders).toBe(1);
    expect(t.doc.root).toBe(root);
  });

  test("reloads when the build changed", async () => {
    const t = setup();
    t.pages.set("v2", { assets: ["/_astro/index.bbb.css"], rows: ["b", "a"] });
    t.responses.push({ ok: true, text: "v2" });
    await t.tick();
    expect(t.state.reloads).toBe(1);
    expect(t.state.renders).toBe(0);
  });

  test("waits while the reader has text selected in the page", async () => {
    const t = setup();
    t.state.selection = t.doc.root!.rows[0];
    t.responses.push({ ok: true, text: "v2" });
    await t.tick();
    expect(t.state.renders).toBe(0);
    t.state.selection = null;
    t.responses.push({ ok: true, text: "v2" });
    await t.tick();
    expect(t.state.renders).toBe(1);
  });

  test("waits while focus is inside the page", async () => {
    const t = setup();
    t.doc.activeElement = t.doc.root!.rows[1];
    t.responses.push({ ok: true, text: "v2" });
    await t.tick();
    expect(t.state.renders).toBe(0);
  });

  test("a new row above the reader's place does not move it", async () => {
    const t = setup(["c", "b", "a"]);
    t.state.scrollY = LOG_TOP + ROW_H; // "b" is the first row in view
    t.pages.set("v2", { assets: [CSS], rows: ["d", "c", "b", "a"] });
    t.responses.push({ ok: true, text: "v2" });
    await t.tick();
    const b = t.doc.root!.rows.find((r) => r.dataset.at === "b")!;
    expect(b.getBoundingClientRect().top).toBe(0);
  });

  test("at the top of the page, new rows simply appear", async () => {
    const t = setup();
    t.pages.set("v2", { assets: [CSS], rows: ["c", "b", "a"] });
    t.responses.push({ ok: true, text: "v2" });
    await t.tick();
    expect(t.state.scrollY).toBe(0);
  });

  test("a failed or broken response keeps the page and keeps trying", async () => {
    const t = setup();
    const root = t.doc.root;
    t.pages.set("error page", { assets: [], rows: null });
    t.responses.push(new Error("offline"), { ok: false, text: "" }, { ok: true, text: "error page" });
    for (let i = 0; i < 3; i++) {
      await t.tick();
      expect(t.scheduled()).toBe(true);
    }
    expect(t.doc.root).toBe(root);
    expect(t.state.reloads).toBe(0);
  });

  test("a hidden tab makes no requests and catches up when shown", async () => {
    const t = setup();
    t.doc.visibilityState = "hidden";
    t.doc.listener!();
    expect(t.scheduled()).toBe(false);
    t.doc.visibilityState = "visible";
    t.doc.listener!();
    expect(t.scheduled()).toBe(true);
    await t.tick();
    expect(t.state.fetches).toBe(1);
  });
});

describe("pausing", () => {
  test("the control appears only once the script is running", () => {
    const t = setup();
    expect(t.doc.pause.hidden).toBe(false);
    expect(t.doc.button.textContent).toBe("Pause updates");
  });

  test("a paused page makes no requests and says how to resume", async () => {
    const t = setup();
    t.doc.button.click();
    expect(t.doc.button.textContent).toBe("Resume updates");
    expect(t.scheduled()).toBe(false);
    await t.tick();
    expect(t.state.fetches).toBe(0);
  });

  test("a response landing after the pause is not applied", async () => {
    const t = setup();
    const root = t.doc.root;
    t.pages.set("v2", { assets: ["/_astro/index.bbb.css"], rows: ["c", "b", "a"] });
    t.responses.push({ ok: true, text: "v2" });
    const inFlight = t.tick();
    t.doc.button.click();
    await inFlight;
    expect(t.doc.root).toBe(root);
    expect(t.state.reloads).toBe(0);
    expect(t.scheduled()).toBe(false);
  });

  test("resuming fetches at once and brings in everything missed", async () => {
    const t = setup();
    t.doc.button.click();
    t.pages.set("v2", { assets: [CSS], rows: ["e", "d", "c", "b", "a"] });
    t.responses.push({ ok: true, text: "v2" });
    t.doc.button.click();
    expect(t.doc.button.textContent).toBe("Pause updates");
    expect(t.delay()).toBe(0);
    await t.tick();
    expect(t.doc.root!.rows.map((r) => r.dataset.at)).toEqual(["e", "d", "c", "b", "a"]);
    expect(t.scheduled()).toBe(true);
    expect(t.delay()).toBeGreaterThan(29_000);
  });

  test("showing a hidden tab does not undo a pause", () => {
    const t = setup();
    t.doc.button.click();
    t.doc.visibilityState = "hidden";
    t.doc.listener!();
    t.doc.visibilityState = "visible";
    t.doc.listener!();
    expect(t.scheduled()).toBe(false);
  });
});

describe("liveScript", () => {
  test("is the tested source, and parses", () => {
    const src = liveScript(clock, 30_000);
    expect(src).toContain(localize.toString());
    expect(src).toContain(clock.toString());
    expect(src).toContain(follow.toString());
    expect(() => new Function(src)).not.toThrow();
  });
});
