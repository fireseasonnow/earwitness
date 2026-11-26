# Earwitness

[![CI](https://github.com/fireseasonnow/earwitness/actions/workflows/ci.yml/badge.svg)](https://github.com/fireseasonnow/earwitness/actions/workflows/ci.yml)

[Claude FM](https://www.youtube.com/@claude/live), Anthropic's 24/7 stream, names
the song it is playing in exactly one place: a credit ticker scrolling through a
corner of the video. Nothing publishes it as text, and each name is gone as soon
as it scrolls off.

Earwitness reads it anyway. Every 30 s it OCRs one cropped frame; on a song change
it captures a 30 s burst at 2 fps and stitches the ~60 fragments — each a partial,
half-misread slice of the marquee — back into one canonical `Artist — Title`. An
independent project, unofficial and not affiliated with Anthropic.

**On air at [earwitness.fyi](https://earwitness.fyi)** — what the stream has played
**today**, and nothing older.

![The page on air — hero, health line, and the day's log](docs/screenshot-1440.png)

Two supervised processes on one host, no AI calls.

- `tracker/` — Bun + TypeScript: the loop above, and what it does when the loop
  is not sure. A stitch it cannot vouch for goes to the journal with its
  fragments, not onto the row. It also stamps a heartbeat every tick, records
  that the marquee still reads as the song already logged, and prunes plays
  older than 25 hours.
- `web/` — Astro + Tailwind, server-rendered on every request: `/` is the only
  page. Rendered in Europe/Amsterdam, then re-rendered in the reader's browser
  time zone by one inline script, 12-hour with AM/PM (stored in UTC). It also
  logs one anonymous line per arrival to the journal, which is all the traffic
  telemetry there is.
- `shared/` — the three things both processes must agree on and nothing else:
  how a credit splits into artist and title, where the state directory is, and
  how long a play is kept. Pure
  functions and constants, no I/O.

**Today only — the reader's today.** The page shows each reader the plays since
their own midnight, in their browser's time zone. To cover every zone the
tracker keeps a rolling 25 hours, the longest a current day can be anywhere, and
drops anything older on every tick; a play references nothing outside its own
array, so there is nothing else to drop. There is no archive and no dated route
— by design, not omission. Without JavaScript the page falls back to the
Amsterdam day.

## Running it locally

`bun`, `yt-dlp`, `ffmpeg` and `tesseract` on PATH, plus `deno` for `yt-dlp`.

```bash
bun install                                  # once, at the ROOT: it is a workspace
cd tracker && bun run tracker.ts             # terminal 1
cd web     && bun run dev                    # terminal 2 → localhost:4321
```

Tests, from the root, for all three packages (CI runs the same on every push):

```bash
bun test
```

To run them before every push, once per clone:

```bash
git config core.hooksPath .githooks
```

Install at the workspace root: inside one package instead, Vite resolves
`server.fs.allow` to `web/` alone and refuses to read `@earwitness/shared`.

`EARWITNESS_STATE` is the **directory** holding the state files, default
`~/.local/share/earwitness/` — outside the checkout, so a redeploy cannot discard
the current day. Both processes must run on the **same host** and resolve the
**same** directory: the atomic rename the state layer needs is unreliable across
a network filesystem, and a divergent path is a silent split-brain.

`EARWITNESS_OPERATOR_SHA256` lets the operator's own visits log as `op=1`, so
`bun run arrivals` can leave them out. Make a key, keep it somewhere private,
and give the web process only its SHA-256:

```bash
key=$(openssl rand -base64 33 | tr '+/' '-_')
printf %s "$key" | shasum -a 256   # → EARWITNESS_OPERATOR_SHA256
```

Then open `https://earwitness.fyi/operator?key=<key>` once in each browser. It
sets an HttpOnly cookie for a year and redirects to `/`. Readers never get a
cookie, and the line records only `op=0` or `op=1`. Unset, `/operator` is a 404.

Field commands and the measurements behind the capture constants:
[docs/field-notes.md](docs/field-notes.md).

## Licence

MIT — see [LICENSE](LICENSE).

Earwitness is an independent project and is not affiliated with, endorsed by, or
connected to Anthropic. It reads the public credit ticker on a public stream and
records what it sees; it redistributes no audio or video. Track and artist names
belong to their respective owners, and the MIT grant above covers this code
only, not the material it names. The page carries the same disclaimer in its
footer, where a reader will actually see it.

Roboto Mono is Apache-2.0. It comes from the `@fontsource-variable/roboto-mono`
package and is bundled at build time, so the page serves it from its own origin
and no font files are committed to this repository.
