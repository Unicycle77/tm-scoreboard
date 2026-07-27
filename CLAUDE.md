# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```
npm start          # serve the site at http://localhost:8420 (python3 serve.py — no build step)
npm test           # unit + e2e
npm run test:unit  # node --test test/unit — pure logic only, no browser/network
npm run test:e2e   # playwright test — drives real pages against your Firebase project
```

Running a single test:
```
node --test test/unit/scoring.test.js
npx playwright test test/e2e/tasks.spec.js
npx playwright test -g "some test name substring"
```

The e2e suite requires `js/firebase-config.js` to exist (copy `js/firebase-config.example.js` and fill in a real Firebase project's config — see README for the full walkthrough) and hits that project for real; there's no mocked/local backend. It runs serially (`fullyParallel: false, workers: 1` in `playwright.config.js`) since many parallel tests against one shared Firebase project caused flaky timeouts.

Node 18+ is only needed to run the test suite — the app itself has no build step or Node dependency; `npm start` just shells out to `python3 serve.py`. A `.nvmrc` pins Node 20; run `nvm use` if your default `node` is older (test/e2e requires 18+ and will fail confusingly on an old system Node otherwise).

## Architecture

Three independent static HTML entry points, no bundler, no framework, plain ES5-style JS (`var`, IIFEs) loaded via `<script>` tags in dependency order:

- **`index.html`** — the display/host page (meant for a TV or shared screen). Loads `js/index.js`, which owns the canonical game state (contestants, tasks, locked/revealed) and is the single source of truth broadcast to any connected control(s).
- **`control.html`** — the remote-control page (meant for a phone). Loads `js/control.js`, a thin remote input surface: it renders UI from the last state broadcast it received and sends action messages (`addContestant`, `saveTask`, `play`, etc.) rather than mutating state locally. `index.js` is always authoritative and echoes the recomputed state back down after every action.
- **`history.html`** — a searchable/sortable list of past games (code, start date, player names), linked from `index.html`'s pairing overlay. Loads `js/history.js`, which reads `localStorage`'s `tm-scoreboard-game-history` — a **device-local** record only, never synced to Firebase (there's no way to list `/sessions` server-side; see Security model below). `js/index.js` is the sole writer: it touches an entry (updating the player-name snapshot) on every `broadcastState()`, and prunes an entry whenever that code is confirmed gone (discarded via New Game, or a manual Resume that came back session-not-found). Clicking a code links to `index.html?code=...`, which `index.js` reads once on load (taking priority over the last-active-game `localStorage` key) and immediately strips from the URL via `history.replaceState` so a later refresh doesn't re-resume it from a stale link.

Shared modules, loaded by both pages:
- **`js/scoring.js`** — pure, DOM-free and Firebase-free task/scoring logic (`totalFor`, `computeScores`, `applySaveTask`, `applyRemoveTask`). Exports as `window.TMScoring` in the browser or a CommonJS module under Node, via the same `typeof module !== "undefined" ? module.exports : root.X` pattern — follow it for any new shared pure-logic module, since it's what makes `test/unit/scoring.test.js` possible without a bundler.
- **`js/sync.js`** — the only thing that talks to Firebase. Exposes `TMSync.host()` (display side) and `TMSync.join()` (control side), each returning an `on()`/dispatch-style pub-sub object so `index.js`/`control.js` never touch the Realtime Database directly.
- **`js/vendor/`** — third-party libraries (Firebase compat SDK, qrcode) checked in as plain scripts rather than npm+bundler, consistent with the no-build-step approach.

Sync model (`js/sync.js`):
- Each game session lives at `/sessions/{code}` in the Realtime Database. `code` is a string of `CODE_LENGTH` (currently 6) characters from a fixed charset (`23456789abcdefghjkmnpqrstuvwxyz` — no `0`/`o`/`1`/`i`/`l`), always normalized to lowercase before use as a DB key, but displayed uppercase (via CSS `text-transform`, not by altering the stored value).
- `host()` owns the session: it broadcasts full state to `sessions/{code}/broadcast` and consumes control actions pushed to `sessions/{code}/actions` (each action is deleted from the DB immediately after being dispatched). It supports `resume(code, ...)` to switch to a previously-used session and `startNew()` for a fresh one, and can boot by silently resuming a `localStorage`-remembered code — falling back to `startNew()` if that session no longer exists — so refreshing the display page reconnects to the same game instead of starting a new one.
- `join()` is the control-side counterpart: reads the session once, subscribes to its `broadcast` node, and pushes actions onto `actions`. Presence is tracked via pushed keys under `sessions/{code}/presence` with `onDisconnect().remove()`.
- Security model: Realtime Database rules scope all read/write access to `sessions/$code` (see README) — knowing a session's code is equivalent to having access to it, the same trust model as the pairing code/QR itself. Nothing else in the database is exposed. This trust model is weaker than "someone reads the code off your screen" implies, though: rules impose no auth and no rate limiting, so a script can brute-force codes directly against Firebase's REST/SDK API without ever seeing a real one. `CODE_LENGTH` was raised from 4 to 6 specifically to push back on this (~924k → ~888M possible codes) — that raises the bar against casual/opportunistic guessing but doesn't defeat a determined, well-resourced attacker; going further (Firebase App Check, or an even longer code) is a deliberate tradeoff not yet made, given the app's scope (casual/short-lived game sessions, nothing sensitive at stake). See README's Security notes for the options considered.
- **Collision handling**: `startNew()` claims a code via a Firebase *transaction* (atomic read-then-write), not a plain `set()` — the update function aborts if the target path is already occupied, and `startNew()` retries with a new random code (up to `MAX_START_ATTEMPTS`, currently 5) rather than silently overwriting whatever was already at that code. With ~888M possible codes (31 chars ⁶), a retry is already vanishingly rare; exhausting all 5 reports an `{ type: "code-collision" }` error instead of looping forever.
- **Session cleanup**: there is no background job, TTL, or scheduled sweep — Realtime Database rules only grant access to a *known* code (`sessions/$code`), so a client can never list and prune sessions it doesn't already know about. The only *automatic* cleanup is reactive: clicking "New Game" in `index.js` calls `isDefaultState()` (unlocked, no tasks, no contestant has a name or score) on the game being left, and only `sync.discard()`s it — an outright `remove()` — if it was never actually used. Any customized game is left in the database permanently, resumable by its code, unless manually deleted (see below). A session that's created and simply abandoned (tab closed, "New Game" never clicked again) is **not** cleaned up by anything; that gap is accepted as a tradeoff of the no-backend, free-tier design rather than solved (the alternative — deleting on `onDisconnect()` — was tried and reverted, since a page *reload* looks identical to a real disconnect and would race with the resume-on-refresh flow, deleting sessions out from under it). `history.html` gives the user a manual way to delete a game outright — see below.
- **Manual deletion**: `history.html`'s Delete button calls `TMSync.deleteSession(code)` (a standalone export on `js/sync.js`, independent of any `host()`/`join()` connection) to `remove()` the session from Firebase entirely — unlike the reactive discard-on-New-Game above, this works on any game regardless of whether it was ever customized, and it's genuinely destructive: the code stops working immediately, including for anyone still connected to it. `js/history.js` requires the user to type the game's code back (case-insensitively, via `window.prompt`) before calling it, mirroring the weight of the action; on success it also prunes the local history entry.

`serve.py` is a plain Python static file server with cache-disabling response headers (mobile Safari was observed caching HTML aggressively) — it is not a dev server with hot reload or a build step, because there isn't one. Editing any file takes effect on the next request with no restart needed.

## Conventions

- Do not add a `Co-Authored-By: Claude ...` trailer to commit messages in this repo.
- `index.html` and `control.html` load local `js/*.js` and `css/*.css` with a `?v=YYYYMMDDx` cache-busting query param (e.g. `?v=20260724f`). **Bump the letter suffix (or date) on every file you change**, or browsers — mobile Safari in particular — will keep serving the stale cached version despite `serve.py`'s no-cache response headers, since the query param is what actually changes the URL. Each `<script>`/`<link>` has its own independent version — only bump the ones for files you actually touched.
