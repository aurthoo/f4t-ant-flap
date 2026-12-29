# Ant Flap — Multiplayer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an owner-authoritative lobby, a two-player shared-course match with spectators, and a solo fallback to Ant Flap, verified by unit tests and a two-client browser run.

**Architecture:** The owner runs a pure match engine and is the only writer. A small envelope/session layer carries actions and snapshots over Free4Talk TCP. Guests render snapshots; the lobby and match UI read one state source. The existing single-player component stays intact for the solo fallback.

**Tech Stack:** React 19, TypeScript, Vite, Zustand (existing), node:test (existing), a static mock-room harness in the browser (no new dependencies).

**Spec:** docs/superpowers/specs/2026-12-29-ant-flap-multiplayer-design.md

**Global Constraints:**

- Static app on GitHub Pages; no backend, database, account, or localStorage game state. Solo best score and mute may persist as today.
- One owner-authoritative writer. All authoritative game messages use TCP; UDP is not used.
- Keep the existing single-player game and its behavior intact; solo is a lobby fallback.
- Exact values: target 15 pipes, 60 s round cap, 3 s countdown, 60 ms minimum flap interval, 30 Hz snapshots while playing (60 Hz fallback), 6 s host timeout, 3 resync attempts at 3 s, 64 KB snapshot reject limit.
- No commits or pushes unless the owner asks. Work on branch `feat/multiplayer`.
- Brief, abbreviated English; one recommendation per decision.

**Status (2026-12-29):** Tasks 1–3 are implemented and verified — `pnpm test` 52/52, `pnpm lint`, and `pnpm build` green. Task 4 is in progress: roster and tests exist, the session hook exists, and Lobby/Match/App wiring remains.

**Review Focus:**

1. A spectator sends FLAP/START/REMATCH — the owner must reject it with no revision bump. Pinned by `tests/match.test.mjs` "rejects actions from non-players" and `tests/session.test.mjs` "spectator actions do not change state".
2. A guest acts on a stale epoch/revision or receives a malformed/oversized snapshot — ignore it, request one resync, never partially apply. Pinned by `tests/session.test.mjs` "ignores stale or malformed snapshots and requests resync".
3. The owner tab hides during play — phase `paused`, board and score frozen; resume only with both seats filled and one ant alive, otherwise end the round. Pinned by `tests/match.test.mjs` "pauses without mutating board or score" and the browser pause/resume check.
4. A new id claims seat 2 mid-match — rejected; a seated departure ends the round unless the same id returns with the other seat filled. Pinned by `tests/match.test.mjs` "seat claims only in the lobby" and the browser refresh/new-id check.
5. Guest flap bursts and duplicates — the owner rate-limits, snapshots converge, and the spectator view stays consistent. Pinned by `tests/match.test.mjs` "enforces the flap rate limit" and the two-client convergence check.

---

### Task 1: Pure match engine and unit tests

**Files:**
- Create: `src/utils/match.ts`
- Create: `tests/match.test.mjs`

**Interfaces:**
- Consumes: nothing (pure; no DOM, React, or audio).
- Produces: `MATCH_TARGET_SCORE` (15), `MATCH_TIME_LIMIT_MS` (60000), `MATCH_COUNTDOWN_MS` (3000), `MATCH_FLAP_MIN_INTERVAL_MS` (60); types `MatchPhase`, `MatchState`, `MatchAction`, `MatchResult`, `AntState`, `SeatState`, `PipeState`, `MatchEvent`; functions `createMatchState(ownerId)`, `claimSeat(state, senderId, seat)`, `setReady(state, senderId, ready)`, `startMatch(state, senderId, rng?)`, `flap(state, senderId, nowMs)`, `updateMatch(state, dt, rng?) → { state, events }`, `rematch(state, senderId, rng?)`, `backToLobby(state, senderId)`, `createMatchSnapshot(state)`, `isMatchAction(value)`, `isMatchState(value)`.
- Invariants: immutable returns (same reference when an action is invalid); epoch increments per round; revision increments only on a real owner state change; `seats['1' | '2']` is null or a seat; `pipes[].passedBy` is a two-boolean tuple; `lastFlapAt` travels with the snapshot and guests ignore it.

- [ ] **Step 1: Write the failing tests for lobby, seats, ready, and start**

Add tests: creates a lobby with empty seats, epoch 0, revision 0, target 15, 60 s cap; `claimSeat` fills seat 2 for a new id in the lobby and rejects a second claim, a seated id, and any claim outside the lobby; `setReady` toggles only seated players and rejects spectator ids; `startMatch` by the owner with both seats filled and ready starts countdown with epoch 1, zero scores, and a first pipe; owner-only start is enforced.

Run: `node --test tests/match.test.mjs`
Expected: FAIL with "Cannot find module .../match.ts" or missing exports.

- [ ] **Step 2: Implement lobby, seats, ready, and start**

Create `src/utils/match.ts` with the types/constants above and those four functions. Seat assignment is lobby-only; a new id never fills a seat during `countdown`/`playing`/`paused`/`finished`. `startMatch` requires `state.ownerId === senderId`, both seats non-null, both ready, phase `lobby`; it increments epoch, resets scores/ants/pipes, sets phase `countdown`, and fills `countdownMs`. Use a seeded `rng` seam (default `Math.random`) for pipe generation.

Run: `node --test tests/match.test.mjs`
Expected: the first group of tests passes.

- [ ] **Step 3: Write the failing tests for flaps, rate limits, and simulation**

Add tests: a player flap during `playing` sets that ant's vertical velocity negative and records the time; a flap from a spectator, dead ant, non-player, or outside `playing` is rejected; a second flap inside 60 ms is rejected; `updateMatch` advances countdown to `playing` after 3 s, moves pipes, awards per-ant score when a pipe passes that ant, and never transfers the other ant's score; a crash marks that ant dead and freezes its score while the other continues.

Run: `node --test tests/match.test.mjs`
Expected: FAIL with missing `flap`/`updateMatch` behavior.

- [ ] **Step 4: Implement flap and simulation**

Add `flap` (validates owner-less player seat, phase `playing`, ant alive, and the 60 ms interval) and `updateMatch` (countdown timer, pipe movement with 260 px spacing and 3.2 px/frame match pacing, per-ant collision, per-ant score, round-end checks). Match pacing: speed 3.2, spacing 260, gap 170 down to 130; solo constants stay in `flap.ts`. Emit `crashed`, `scored`, `countdown-over`, and `round-ended` events.

Run: `node --test tests/match.test.mjs`
Expected: flap/simulation tests pass.

- [ ] **Step 5: Write the failing tests for round endings, rematch, lobby reset, and schema validation**

Add tests: reaching 15 pipes ends the round with the correct winner; both ants dead ends with higher score (draw on equal); 60 s ends by score (draw on equal); `rematch` by the owner resets scores/ants and increments epoch, and is rejected for non-owners; `backToLobby` by the owner clears seats and ready flags and increments epoch, and is rejected for non-owners; `isMatchState` rejects wrong `v`, negative/non-integer revision, non-finite numbers, a malformed pipe, and a bad seat, and accepts a JSON round-trip; `isMatchAction` rejects unknown types and invalid seats/ready values.

Run: `node --test tests/match.test.mjs`
Expected: FAIL with missing round-end/rematch/validation behavior.

- [ ] **Step 6: Implement round endings, rematch, lobby reset, and schema guards**

Add `decideResult` logic inline in `updateMatch`/`rematch`/`backToLobby`, strict `isMatchState` (finite numbers, safe integers, expected keys, `passedBy` length 2), and strict `isMatchAction`. Add `createMatchSnapshot` as a JSON clone (including
`lastFlapAt`, which guests ignore).

Run: `node --test tests/match.test.mjs`
Expected: all match tests pass.

- [ ] **Step 7: Verify the existing suite is unaffected**

Run: `pnpm test`
Expected: solo/flap/store/layout tests still pass; the new match tests are included.

No commit unless the owner asks.

---

### Task 2: Session protocol and fake-transport tests

**Files:**
- Create: `src/utils/session.ts`
- Create: `tests/session.test.mjs`

**Interfaces:**
- Consumes: Task 1's `MatchState`, `MatchAction`, `createMatchSnapshot`, `isMatchAction`, `isMatchState`.
- Produces: `createOwnerSession(options)` / `createGuestSession(options)` with `getState()`, `applyLocal(action)` (owner), `sendAction(action)` (guest), `tick(dt)` (owner simulation), `resync()`, `getStatus()`, `isSynced()`, `dispose()`; envelope `{ v:1, session, type:'ACTION'|'SNAPSHOT'|'SNAPSHOT_REQUEST', seq, payload }`; per-sender seq dedupe, revision/epoch acceptance, 64 KB payload guard via `isMatchState`, 3x/3s resync, 6s host timeout.

- [ ] **Step 1: Write the failing two-client tests with an in-memory transport**

Add a fake transport pair (owner bridge and guest bridge that deliver to each other) and tests: the owner applies JOIN_SEAT/START/FLAP and the guest receives the same state; guest FLAP reaches the owner and changes the authoritative score; duplicate and stale per-sender sequences are dropped; a snapshot with an older revision or older epoch is ignored; a malformed snapshot triggers exactly one SNAPSHOT_REQUEST and then recovers on the next valid snapshot; a 64 KB+ snapshot is rejected and triggers resync; a guest that receives no owner snapshot for 6 s reports host-lost; a spectator action is rejected by the owner with no state change.

Run: `node --test tests/session.test.mjs`
Expected: FAIL with missing module/exports.

- [ ] **Step 2: Implement the session protocol**

Create `src/utils/session.ts`: per-sender sequence tracking, epoch/revision acceptance (higher epoch resets; same epoch requires higher revision), envelope size/shape guards, snapshot request/retry, host timeout, owner-only action validation through Task 1, and snapshot broadcast to all recipients except the local owner. Guests send actions to the owner and never apply snapshots from anyone else.

Run: `node --test tests/session.test.mjs`
Expected: session tests pass.

- [ ] **Step 3: Verify the existing suite**

Run: `pnpm test`
Expected: all prior tests still pass.

No commit unless the owner asks.

---

### Task 3: Free4Talk transport, bootstrap, and session hook

**Files:**
- Create: `src/net/free4talkTransport.ts`
- Create: `src/net/bootstrap.ts`
- Create: `src/hooks/useAntFlapSession.ts`
- Create: `tests/net.test.mjs` (bootstrap + transport adapter) and `tests/roster.test.mjs`

**Interfaces:**
- Consumes: Task 2's sessions; `window.Free4Talk()`'s `sendTcpMessage` and the `free4talk:message` event.
- Produces: a transport adapter (`send(to, envelope)`, `subscribe(handler)` with `{ from, data }`) and bootstrap helpers (`buildBootstrapRequest`, `parseBootstrapResponse`) with kind `ANTFLAP_BOOTSTRAP_V1`; a hook that owns the Free4Talk instance, creates the owner session or runs guest bootstrap, and exposes `{ status, snapshot, localId, isOwner, roster, dispatch, syncing, error }`.

- [ ] **Step 1: Write failing tests for the adapter and bootstrap**

Add tests: the adapter forwards `sendTcpMessage(to, envelope)` and maps `free4talk:message` `{ from, data }` to the transport handler; a guest bootstrap REQUEST/REQUEST-id correlation works, and a mismatched requestId is ignored; a malformed bootstrap response is rejected.

Run: `node --test tests/transport.test.mjs`
Expected: FAIL with missing module/exports.

- [ ] **Step 2: Implement the adapter and bootstrap**

Create the adapter around the app's `window.Free4Talk()` instance and the `free4talk:message` event, taking the sender from the event `from`. Create the bootstrap kind/request/response helpers with requestId correlation and sessionId return. Add `useAntFlapSession` to create the owner session on ME OWNER, or send bootstrap REQUEST to the roster OWNER on ME GUEST, apply the RESPONSE, open the guest session, and request a snapshot. Handle roster changes by re-synthesizing self and latching owner departure.

Run: `node --test tests/transport.test.mjs`
Expected: transport/bootstrap tests pass.

- [ ] **Step 3: Verify the existing suite**

Run: `pnpm test`
Expected: all prior tests still pass.

No commit unless the owner asks.

---

### Task 4: Roster, lobby/match UI, and App routing

**Files:**
- Create: `src/utils/roster.ts`
- Create: `tests/roster.test.mjs`
- Create: `src/components/Lobby.tsx`
- Create: `src/components/Match.tsx`
- Modify: `src/App.tsx`
- Modify: `src/App.css`
- Modify: `src/components/AntFlap.tsx` only to add a back-to-lobby/solo entry point if needed

**Interfaces:**
- Consumes: Task 3's hook; Task 1's `MatchState`/`MatchPhase`.
- Produces: `buildRoster(me, remote)` (synthesizes self, dedupes, classifies seat 1/2/spectator), `Lobby` (roster, ready/start/rematch/back-to-lobby/solo, disabled reasons), `Match` (canvas loop, HUD, countdown/paused/finished overlays, flap input), and App routing between `lobby`, `match`, and `solo`.

- [x] **Step 1: Write failing roster tests**

Created `src/utils/roster.ts` and `tests/roster.test.mjs` (4 passing tests): self is synthesized from ME when absent from PARTICIPANT_LIST, duplicates collapse by id, a roster missing self never renders "not in room", and `findOwnerId` returns the owner or null. Run `node --test tests/roster.test.mjs` — PASS.

Add tests: self is synthesized from ME when absent from PARTICIPANT_LIST; duplicates collapse by id; the OWNER is seat 1, the first seated guest seat 2, and everyone else a spectator; a roster missing self never renders "not in room". Run `node --test tests/roster.test.mjs`; expected FAIL.

- [ ] **Step 2: Implement roster and wire the hook into App**

Create `src/utils/roster.ts` and its tests. Modify `App.tsx` to own the session hook, render the lobby or match, and fall back to the existing `AntFlap` solo screen with a back control. Keep the existing Free4Talk event wiring, ready sending, display-mode mute, and best-score sync. Run the roster tests and `pnpm test`.

- [ ] **Step 3: Build the lobby and match UI**

Create `Lobby.tsx` and `Match.tsx` and styles in `App.css`: roster rows with seat/ready/you badges, owner-only start/rematch/back-to-lobby with disabled reasons, guest ready, spectator read-only, countdown, HUD scores, paused, and result cards. Match draws shared pipes and both ants, reuses the existing pipe/ground/cloud/particle drawing, and gives the local ant a highlight ring. Ensure paused/finished/spectator states cannot enable input. Run `pnpm lint` and `pnpm build`.

- [ ] **Step 4: Verify the existing suite and build**

Run: `pnpm test`, `pnpm lint`, `pnpm build`
Expected: all pass; the responsive test still passes or is updated in the same change if the lobby adds a real layout constraint.

No commit unless the owner asks.

---

### Task 5: Mock-room harness and browser verification

**Files:**
- Create: `e2e/mock-room.html` (harness page)
- Create: `e2e/serve-room.cjs` (static server mapping `/owner`, `/guest`, `/spectator` to the built app and `/harness` to the page)
- Modify: `public/free4talk.js` only to treat `localhost:6969` as dev (production origin unchanged)

- [ ] **Step 1: Build and serve the app on 6969 with a mock room**

Run `pnpm build`, then the static server so `/owner`, `/guest`, and `/spectator` load the built app and `/harness` loads the mock room. The harness assigns owner/guest/spectator ids, sends ME/PARTICIPANT_LIST/READY, and relays TCP MESSAGE between iframe windows with the verified `from`. Same-origin iframes so the harness can drive and read them.

- [ ] **Step 2: Drive the reviewer's scenario**

In the harness: owner lobby shows seat 1 and the waiting reason; guest joins seat 2 and readies; start enables only when both are ready; both flap and scores converge; a third participant is a spectator with no controls; pause/resume works; rematch and back-to-lobby work; a refresh/new id cannot take a seat mid-match; host hide pauses and resume returns. Capture DOM/console evidence and screenshots; use the real app code, not mocked game state.

- [ ] **Step 3: Negative checks**

Confirm a spectator FLAP/START changes no score; a stale/oversized snapshot triggers resync; a new id mid-match cannot join; host absence shows host-lost after 6 s. Include at least one negative control that fails before the fix (e.g., spectator input before the owner guard).

- [ ] **Step 4: Record the result**

Report the exact scenario, the two client ids, the observed scores/phases, and any failure. If the mock cannot reproduce a platform behaviour, say so and fall back to a real Free4Talk dev-room two-profile run.

No commit unless the owner asks.

---

### Task 6: Docs, gates, and resubmission prep

- [ ] **Step 1: Update docs** — mark the design implemented, refresh `README.md`/`docs/Publish.md` if the flow or metadata changes, and note the solo fallback and multiplayer controls.
- [ ] **Step 2: Run gates** — `pnpm test`, `pnpm lint`, `pnpm build`, then the browser scenario from Task 5. Fix failures at the root cause and rerun.
- [ ] **Step 3: Prepare the resubmission note** — draft the Free4Talk email with the same subject/required fields plus a short verification note. Do not send it without the owner's go-ahead.
- [ ] **Step 4: Final report** — files changed, tests run and results, browser evidence, remaining risks, and the exact next action (send email or fix).

No commit or push unless the owner asks.