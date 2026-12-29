# Ant Flap — Multiplayer Design

Date: 2026-12-29
Status: draft v2 — builder check folded in; pending owner approval
Repo: /Users/hasib/Documents/Projects/f4t-ant-flap

## 1. Intent

Free4Talk reviewed the published app and confirmed the game works, but rejected it
because it runs per user with no interaction between participants. They asked for:

1. A lobby where participants join before the game, take an open player position,
   see who joined, and let the owner start when players are ready.
2. Multiplayer gameplay with at least two participants in one session, their
   actions and game state synchronized so they interact, and other room
   participants able to follow.

This design specifies the smallest implementation that satisfies both points while
keeping the existing single-player game available as a fallback. It is a project
sized change: new pure match logic, a small owner-authoritative session layer, a
lobby/match UI, and tests at three levels (pure unit, two-client harness, real
dev mode).

Why this matters: the review is a specification, not a comment. A standalone game
will be rejected again. The app must demonstrably run two players in one room with
a third person watching.

## 2. Goals, non-goals, anti-goals

Goals:

- A lobby with a roster, seats, ready state, and owner-only start.
- Two players flying the same course simultaneously with synchronized scores and
  positions, plus spectators who see the same run read-only.
- One authoritative writer (the Free4Talk OWNER), all game state moved over TCP,
  no app server, database, account, or localStorage game state.
- Existing single-player play preserved from the lobby.

Non-goals:

- More than two players in one match, teams, free-for-all, or seating a third
  player into a running match.
- Chat, emoji, reactions, voice, accounts, persistent leaderboards, replays, or
  cross-room statistics.
- Host takeover or ownership election. If the owner leaves, the match ends.
- Mid-match seat changes for a new participant id.

Anti-goals (these would count as failure):

- Client-authoritative game state, peer-to-peer writes, or a guest changing the
  shared course or another player's score.
- A new participant id inheriting an old seat, board, or score.
- Treating a roster that omits self as a disconnect (production PARTICIPANT_LIST
  is remote-only; self comes from ME).
- Applying stale, duplicate, out-of-order, or malformed snapshots.
- Using UDP for authoritative game messages.
- Letting a NEW_GAME or snapshot re-enable input while paused, finished, or as a
  spectator.

## 3. Constraints (verified in this repo)

- Static Vite/React 19/TypeScript app on GitHub Pages; no backend. `public/free4talk.js`
  posts to `https://www.free4talk.com` in production and to `http://localhost:6969`
  when loaded from `http://localhost:3456/`.
- `window.Free4Talk()` exposes `sendTcpMessage(to, data)` and `sendUdpMessage(to, data)`;
  the chess app already sends JSON objects over TCP, so objects are valid payloads.
- `ME` is the only local identity. `PARTICIPANT_LIST` is remote-only in production.
  The app must synthesize the local entry from ME for every roster view and must
  never gate readiness, start, or "in room" on self appearing in the list.
- The platform documents only OWNER and GUEST; there is no spectator role. Non-player
  guests are app-level spectators.
- Exactly one Free4Talk OWNER per app session is assumed. No election, no claim, no
  takeover. If runtime discovery shows zero, multiple, or changing owners, stop
  before game authority and add an explicit new-session rule.
- Participant ids are temporary and room-scoped. Do not assume one survives a
  refresh. A same-id return can reclaim a seat in the lobby; a new id is a new
  participant.
- The iframe may restrict storage, workers, WASM, or external requests. Keep the app
  static and dependency-light. No game state in localStorage/IndexedDB (only the
  existing solo best score and mute pref may persist, as today).
- Dev origin note: `public/free4talk.js` treats only `http://localhost:3456/` as dev.
  The documented dev server is 5173. For two-profile local verification the app will
  be served on 3456 against a mock parent on 6969 so the real dev branch of the
  client is exercised. Changing the production origin logic is out of scope unless
  the check requires it.

### 3.1 Platform facts verified for this design

The builder check asked six questions about identity, TCP payloads, the ME shape,
spectator messaging, mock ordering, and payload size. They were checked against
this repo and the sibling Free4Talk chess app; none changes the design.

1. `from` is the sender participant id and matches the ids in ME /
   PARTICIPANT_LIST. public/free4talk.js forwards the parent's `from` unchanged
   into the `free4talk:message` detail; the monorepo bridge types it as
   Free4TalkHostEvent.from and the chess app compares it directly to the owner and
   guest ids from the roster (packages/free4talk-bridge/src/index.ts:13-18, 69;
   apps/chess/src/hooks/useFree4TalkChessSession.ts:114-124). Never trust an id
   inside a payload; use the event's verified `from`.
2. TCP carries JSON objects. The bridge signature is `sendTcpMessage(to, data: unknown)`
   and posts the object as-is (packages/free4talk-bridge/src/index.ts:80-93,
   115-117); the chess app and its integration test send object payloads over TCP
   (apps/chess/src/hooks/useFree4TalkChessSession.ts:114-124;
   apps/chess/src/multiplayer-session.integration.spec.ts:32-41). Envelope fields
   survive intact; the app still validates every envelope on receipt.
3. ME carries `{ id, role }` with role OWNER or GUEST. The bridge's parser requires
   exactly that shape (packages/free4talk-bridge/src/host-session.ts:36-44), and the
   app store already types it that way (src/store/free4talkStore.ts:3-6).
4. The platform does not restrict who may send TCP. The owner must filter by
   verified sender id and seat; a spectator's FLAP/START/REMATCH is rejected before
   any state change. That is already the authority model in 5.2/5.3.
5. Mock-parent echo and ordering are harness concerns, not platform guarantees. The
   guest correlates the bootstrap reply by requestId and the session drops
   stale/duplicate envelopes by per-sender seq (5.2); the harness implements the
   same relay the real parent is assumed to provide.
6. No documented TCP payload limit. Snapshots are a few hundred bytes (two ants,
   about five pipes, scores, phase). Add a 64 KB reject-and-resync guard so a
   pathological payload cannot wedge the session.

The chess app's exactly-two-participant assignment is not reused. It requires a
roster length of 2 (packages/free4talk-bridge/src/host-session.ts:108-125); this app
supports 3+ participants with spectators. It also latches owner departure so a
guest does not switch to a new OWNER (host-session.ts:183-199). Both behaviours are
adopted below where relevant.

## 4. Approaches considered

1. Shared-course race (recommended, chosen). One course per round; both ants fly
   the same pipes; each has its own score; first to 15 wins, crash takes that ant
   out, both-crashed or time-out decides by score. Lobby seats owner 1 and first
   guest 2; everyone else is a spectator. Owner starts/rematches only.
   Tradeoff: the course must be generated per round independent of either score,
   and the owner must validate every flap. Benefit: the players genuinely share a
   run, spectators see one clear thing, and one snapshot stream carries both ants.

2. Side-by-side lanes. Two independent courses, side by side (stacked on phones),
   each player plays alone, scores compared at the end.
   Tradeoff: reuses single-player logic untouched, but the players never interact,
   which is what the review asked for. Rejected.

3. Alternating turns. One flies while the other watches, then swap.
   Tradeoff: cheapest, but it is not playing together and the review explicitly
   asks for interaction. Rejected.

Chosen: option 1. It is the only option where both ants share a course and a
result, and it keeps the existing art and single-player path.

## 5. Chosen design

### 5.1 Roles, seats, roster

- Seat 1 is the OWNER, fixed for the session. Seat 2 is the first guest who joins
  while it is empty and the app is in the lobby. Everyone else is a spectator
  (seat null, read-only).
- Roster = ME (synthesized) + PARTICIPANT_LIST (remote), deduped by id, with role
  from the platform. Names come from the official profile iframe when available,
  with a text fallback ("Guest <short id>"). Names are display-only; identity is
  the id.
- A new participant never fills an empty seat mid-match. In the lobby, a new id
  takes seat 2 only if it is empty; otherwise it is a spectator.
- A seated player leaving pauses the round and keeps the seat logically empty. The
  owner may end the round and return to the lobby to reseat. A same-id return can
  reclaim that seat if the roster includes them and the other seat is filled; a
  new id cannot. (If the app was refreshed, the session is gone and the client
  returns to the lobby; refresh never inherits a seat or score.)
- Owner identity and departure: the OWNER is the app instance whose ME has role
  OWNER. If the roster reports the OWNER gone, guests latch owner-departure and
  show host-lost/ended; they never switch to a new OWNER. If a second OWNER
  appears or the local ME identity changes, the current session ends and a new
  lobby/session starts with no carried-over state.
- Spectators have no controls, no flap input, and no authoritative input. Their
  HUD shows "Spectator" and they see the result.

### 5.2 Session lifecycle and transport

- One owner-authoritative session per room load. The owner creates the session on
  load (lobby, epoch 0, revision 0) and is the only writer.
- Guest bootstrap: the guest sends a TCP request to the owner with a kind,
  requestId, ownerId, and guestId. The owner replies with the same requestId and
  the sessionId, then accepts the guest as a participant. The guest opens its
  session against that id and requests a snapshot. This is the same handshake the
  chess app uses.
- Envelope (all messages TCP unless noted):
  `{ v:1, session:string, type:'ACTION'|'SNAPSHOT'|'SNAPSHOT_REQUEST', seq:number, payload:unknown }`
  `seq` is per-sender and monotonic; the receiver keeps a last-seen seq per sender
  and drops stale/duplicate envelopes. The sender id is the verified event `from`,
  never a field inside the payload.
- Snapshot (owner to all):
  `{ v:1, epoch, revision, phase, ownerId, seats, pipes, result, elapsedMs, targetScore, timeLimitMs }`
  where `phase` is `'lobby' | 'countdown' | 'playing' | 'paused' | 'finished'`,
  `seats['1'|'2']` is null or `{ id, ready, alive, score, ant:{x,y,vy,rot,wing} }`,
  `pipes` is `{ x, gapY, gap, passedBy:[bool,bool] }[]`, and `result` is
  `{ winner:'1'|'2'|'draw', reason:'target'|'both-crashed'|'time'|'player-left'|'host-lost' }`
  or null. `lastFlapAt` may travel with the snapshot for debugging; guests ignore it.
- Epoch increments per round (0 = lobby, 1 = first round, ...). Revision is
  monotonic within an epoch and increments on every owner state change. A client
  accepts a higher epoch (reset world, re-read seats/scores) or the same epoch
  with a higher revision; it ignores older epochs and older/equal revisions. A
  new round never inherits an old revision, seat, or board.
- Send policy: immediate snapshot on every discrete transition (ready, start,
  countdown start, crash, round end, pause/resume, rematch/lobby) and a coalesced
  periodic snapshot while playing at 30 Hz (one per animation frame, coalescing
  multiple flap intents per frame). The rate is a constant; 60 Hz is the documented
  fallback if playtesting shows visible lag. Payload is a few hundred bytes.
- Resync: a guest that receives an invalid snapshot (schema, finite numbers, expected
  counts, safe integers, or larger than 64 KB) ignores it and sends SNAPSHOT_REQUEST
  with its known revision. The owner replies with the current snapshot. Retry up to
  3 times at 3 s; if still nothing, show "Connection lost — Retry" and stop input.
  A guest that receives no snapshot from the owner for 6 s while a match was running
  shows host-lost/ended; there is no takeover.
- Action validation happens only on the owner. Guests send intents and never apply
  them to the authoritative board or score. A guest may show a local flap cue, but
  the rendered positions come from snapshots.

### 5.3 Actions

All actions are validated by the owner against phase, seats, epoch, and local
preconditions; invalid actions are dropped silently (no state change, no snapshot).

- `JOIN_SEAT` (guest, lobby only): claims seat 2 if empty and the sender is a
  participant not already seated; otherwise the sender remains a spectator.
- `READY` (players, lobby/countdown): toggles the sender's ready flag. Spectators
  cannot ready. Owner start requires both seats filled and both ready.
- `START` (owner only, lobby): requires both seats filled and both ready. Increments
  epoch, resets scores/ants/course, phase countdown 3s, then playing.
- `FLAP` (player only, playing, ant alive): owner applies one flap to that ant,
  enforces a minimum 60 ms between accepted flaps per seat and at most one flap
  per update frame, then increments revision and broadcasts. A flap from a
  spectator, a dead ant, a non-player, or during lobby/countdown/paused/finished
  is rejected.
- `REMATCH` (owner only, finished): starts a new round with the same seats and
  scores reset, epoch + 1, both ready.
- `LOBBY` (owner only, finished): returns to lobby, epoch + 1, clears seats and
  ready flags so new guests can take seat 2.
- `SNAPSHOT_REQUEST` (guest, any): asks the owner for the current snapshot.

### 5.4 Match rules

- One course per round, generated by the owner at round start with a seeded RNG seam
  for tests. The match uses its own pacing so a 15-pipe race lasts about 20s:
  speed 3.2 px/frame, 260 px pipe spacing, gap 170 narrowing to 130. Solo keeps
  flap.ts's constants. Gap size is fixed per round and independent of either score,
  so both ants see the same course. Each ant tracks its own score as pipes it passes.
- Both ants start at the existing spawn position. Input: tap/space flaps the local
  player's ant. Both ants are simulated by the owner at 60 Hz; guests render the
  latest snapshot.
- Countdown 3 s (input ignored), then playing.
- A crash (pipe or ground) marks that ant dead and frozen; its score stops. The
  other ant continues. Round ends when: one ant reaches 15 pipes (winner), both
  ants are dead (higher score wins, equal = draw), or 60 s elapse (higher score
  wins, equal = draw). Result is broadcast once, phase finished.
- Pause: when the owner tab is hidden/minimized, the owner pauses the authoritative
  round and broadcasts paused; simulation and input freeze, board and score do not
  change. On return to NORMAL, if both seats are still filled and at least one ant
  is alive, resume; otherwise end the round with reason player-left and return to
  lobby. A guest minimizing does not pause.
- Host leaves: no takeover. Guests show host-lost after the 6 s silence timeout and
  the match ends. A new owner is a new session/lobby.
- Round end: owner shows Rematch (new round) and Back to lobby (clear seats). Guests
  see the result and "Waiting for the owner to rematch" (rematch is owner-only per
  the authority model).

### 5.5 UI/UX

- Lobby (DOM overlay over the canvas, which sits idle with both ants on the left):
  title, roster rows with name, seat badge (1 YOU/OWNER, 2 OPPONENT, SPECTATOR),
  ready check, "You" badge, phase, and the next action. Owner sees START (disabled
  with a reason: waiting for seat 2 / waiting for both to ready) and, after a
  match, Rematch / Back to lobby. Guest in seat 2 sees READY/READY UP and START is
  hidden with "Waiting for owner". Spectator sees "Spectator — watching" and no
  action buttons. Solo fallback: a "Play solo" button opens the existing
  single-player screen with a Back to lobby control.
- Countdown: "3 / 2 / 1 / GO" overlay, no input.
- Playing: HUD with "You <score> — <opponent> <score>", your seat/name, and a
  paused note when applicable. Tap/space flaps your ant. Spectator sees the same
  HUD without input and with "Spectator" shown.
- Paused: "Paused — host is away" (guests) / "Paused" (owner), no input, board frozen.
- Finished: medal/result card with both scores, winner or draw, and the owner's
  Rematch / Back to lobby; guest sees the result and the waiting message.
- Layout: the canvas is 420x640 and scales as today; the lobby and HUD are DOM
  overlays and must work on a small phone and desktop. Keep the existing responsive
  contract and update the responsive test if the lobby adds height constraints.
- Audio: existing synth sounds, muted in MINIMIZED; owner pause does not mute.

### 5.6 Rendering changes

- Extend the canvas renderer to draw the shared pipes once and both ants, with the
  local player's ant given a subtle highlight ring and the opponent/spectator view
  showing both plainly. Existing pipe/ground/cloud/particle drawing is reused.
- Cosmetic particles and clouds stay local to each client; only pipes, ant positions,
  scores, phase, and result are authoritative.
- The single-player component is untouched for the solo fallback.

### 5.7 Files (additive unless noted)

- src/utils/match.ts (new): pure match world, round rules, action validation and
  reduction, snapshot schema validation, seeded RNG seam. No DOM, no React, no
  audio. Extends rather than rewrites flap.ts; solo keeps using it as today.
- src/utils/session.ts (new): owner/guest session with envelope handling, per-sender
  seq, epoch/revision acceptance, snapshot requests/retries, host timeout, dispose.
  Pure and testable with a fake transport.
- src/net/free4talkTransport.ts (new): maps the app's Free4Talk instance to the
  session transport (sendTcpMessage, subscribe to free4talk:message, sender from
  the event `from`), plus bootstrap send/receive.
- src/components/Lobby.tsx (new): roster, seats, ready/start/rematch/lobby/solo UI.
- src/components/Match.tsx (new): canvas loop for the shared world, HUD/overlays,
  input dispatch, pause handling. AntFlap.tsx stays for solo.
- src/App.tsx (modify): own the Free4Talk instance and session, route lobby/match/
  solo, wire ME/PARTICIPANT_LIST/DISPLAY_MODE/MESSAGE, send ready, handle display
  mode mute. Keep existing behavior when not in a multiplayer session.
- src/App.css (modify): lobby/roster/HUD/overlay styles, responsive.
- tests/match.test.mjs (new), tests/session.test.mjs (new), update
  tests/responsive-layout.test.mjs only if the layout contract changes.
- public/free4talk.js: no change unless the dev-origin check is proven necessary.

### 5.8 Test plan

Unit (node --test, pure):
- Match: course generation, per-ant scoring, crash behavior, round end at 15,
  both-crashed, time-out, tie draw, countdown input gating, pause freeze, rematch
  epoch reset, invalid actions rejected (spectator, dead ant, wrong phase, rate
  limit, duplicate flap), snapshot validation rejects malformed/out-of-range
  payloads.
- Session: owner applies actions and broadcasts; guest sends actions to owner;
  stale/equal revision and older epoch rejected; malformed snapshot ignored and
  triggers a request; snapshot request/reply works; host timeout ends the match;
  duplicate envelopes dropped; two in-memory sessions (owner + guest) converge on
  the same final state; spectator action rejected.

Two-client harness (mock parent on 6969, two app instances on 3456, or an in-page
mock-room harness with the real app code): owner starts, guest joins/ready, both
flap, scores converge, spectator blocked, pause/resume, refresh/new id, rematch,
host leave, stale/duplicate messages. Read real DOM/state, not frozen text. Include
a negative control: the harness must fail before the fix for the seat/spectator
cases.

Real dev mode: two browser profiles in one Free4Talk dev room if the mock harness
cannot reproduce the platform; verify the reviewer's exact scenario (lobby, join,
ready, owner start, both play, third watches, result, rematch). Manual checklist
from AGENTS.md plus: best score/mute still persist, no console errors, minimized
mutes audio, phone layout.

Gates: pnpm test, pnpm lint, pnpm build, then the browser run. Green unit tests do
not prove the canvas runs or the handshake; the browser run is required.

### 5.9 Open decisions / builder calls

- Solo play is kept as a lobby fallback (owner's call from the design discussion).
- Round target 15 pipes, 60 s cap, 3 s countdown, 60 ms flap limit, 30 Hz snapshots,
  6 s host timeout: my calls, adjustable in one place.
- Names via the profile iframe with a text fallback; avatars are out of scope for v1.
- No mid-match seat changes for new ids; a departure ends the round and returns to
  lobby unless it is the same id returning with the other seat filled.

Out of scope: chat, >2 players, teams, accounts, persistent stats, host takeover,
local prediction (only if playtesting shows unacceptable input lag).

## 6. Resubmission

After implementation and verification, the design/PROJECT docs are updated and the
publishing email is resent with the same subject and required fields, plus a short
note that the lobby and two-player synchronized gameplay were implemented and how
they were verified (two profiles/dev mode, unit and build/lint gates). Publication
is not guaranteed; a second review is possible.