import assert from "node:assert/strict";
import { test } from "node:test";
import {
  backToLobby,
  claimSeat,
  createMatchSnapshot,
  createMatchState,
  flap,
  isMatchAction,
  isMatchState,
  MATCH_FLAP_MIN_INTERVAL_MS,
  endMatch,
  pauseMatch,
  rematch,
  resumeMatch,
  setReady,
  startMatch,
  updateMatch,
} from "../src/utils/match.ts";
import { FLAP_V } from "../src/utils/flap.ts";

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = mulberry32(0x5eed);

function started() {
  let state = createMatchState("owner");
  state = claimSeat(state, "guest", 2);
  state = setReady(state, "owner", true);
  state = setReady(state, "guest", true);
  state = startMatch(state, "owner", rng);
  assert.equal(state.phase, "countdown");

  const advanced = updateMatch(state, 180, rng);
  assert.equal(advanced.state.phase, "playing");
  return advanced.state;
}

function finished() {
  const base = started();
  return updateMatch(
    {
      ...base,
      seats: {
        ...base.seats,
        1: { ...base.seats["1"], score: 15 },
      },
    },
    1,
    rng,
  ).state;
}

test("creates a lobby with the owner in seat 1 and no guest", () => {
  const state = createMatchState("owner");

  assert.equal(state.v, 1);
  assert.equal(state.epoch, 0);
  assert.equal(state.revision, 0);
  assert.equal(state.phase, "lobby");
  assert.equal(state.ownerId, "owner");
  assert.equal(state.seats["1"].id, "owner");
  assert.equal(state.seats["2"], null);
  assert.equal(state.result, null);
  assert.equal(state.pipes.length, 0);
  assert.equal(state.targetScore, 15);
  assert.equal(state.timeLimitMs, 60_000);
});

test("claims seat 2 only in the lobby and only once", () => {
  let state = createMatchState("owner");

  state = claimSeat(state, "guest", 2);
  assert.equal(state.seats["2"].id, "guest");
  assert.equal(state.revision, 1);

  // Second claim is rejected with the same reference.
  assert.equal(claimSeat(state, "other", 2), state);
  // Seat 1 is the fixed owner seat.
  assert.equal(claimSeat(state, "guest", 1), state);
  // A seated player cannot claim again.
  assert.equal(claimSeat(state, "guest", 2), state);
});

test("rejects seat claims outside the lobby", () => {
  const playing = started();
  assert.equal(claimSeat(playing, "newcomer", 2), playing);
});

test("ready toggles only seated players and does not bump revision when unchanged", () => {
  let state = createMatchState("owner");
  state = claimSeat(state, "guest", 2);

  state = setReady(state, "owner", true);
  assert.equal(state.seats["1"].ready, true);
  assert.equal(state.revision, 2);

  assert.equal(setReady(state, "owner", true), state);
  assert.equal(setReady(state, "spectator", true), state);
  assert.equal(setReady(state, "guest", false), state);
  assert.equal(state.seats["2"].ready, false);
});

test("start requires both seats, both ready, and the owner", () => {
  let state = createMatchState("owner");
  state = claimSeat(state, "guest", 2);

  assert.equal(startMatch(state, "owner", rng), state);

  state = setReady(state, "owner", true);
  assert.equal(startMatch(state, "owner", rng), state);

  state = setReady(state, "guest", true);
  const started = startMatch(state, "owner", rng);
  assert.equal(started.phase, "countdown");
  assert.equal(started.epoch, 1);
  assert.equal(started.seats["1"].score, 0);
  assert.equal(started.seats["2"].score, 0);
  assert.equal(started.pipes.length, 1);
  assert.equal(started.countdownMs, 3_000);

  // A guest cannot start.
  assert.equal(startMatch(started, "guest", rng), started);
});

test("countdown ignores flaps and advances to playing", () => {
  let state = createMatchState("owner");
  state = claimSeat(state, "guest", 2);
  state = setReady(state, "owner", true);
  state = setReady(state, "guest", true);
  state = startMatch(state, "owner", rng);

  assert.equal(flap(state, "guest", 1_000), state);

  const advanced = updateMatch(state, 180, rng);
  assert.equal(advanced.state.phase, "playing");
  assert.equal(advanced.state.countdownMs, 0);
  assert.ok(advanced.events.some((event) => event.type === "countdown-over"));
});

test("flap applies only to a live player and respects the rate limit", () => {
  const playing = started();

  const flapped = flap(playing, "guest", 1_000);
  assert.equal(flapped.seats["2"].ant.vy, FLAP_V);
  assert.equal(flapped.lastFlapAt["2"], 1_000);
  assert.equal(flapped.revision, playing.revision + 1);

  // Inside the 60 ms window: same reference, no change.
  assert.equal(flap(flapped, "guest", 1_000 + MATCH_FLAP_MIN_INTERVAL_MS - 1), flapped);

  // Just past the window: accepted.
  const after = flap(flapped, "guest", 1_000 + MATCH_FLAP_MIN_INTERVAL_MS);
  assert.equal(after.seats["2"].ant.vy, FLAP_V);
  assert.equal(after.lastFlapAt["2"], 1_000 + MATCH_FLAP_MIN_INTERVAL_MS);

  // Spectator and dead ants are rejected.
  assert.equal(flap(flapped, "nobody", 2_000), flapped);
  const dead = {
    ...flapped,
    seats: {
      ...flapped.seats,
      2: { ...flapped.seats["2"], ant: { ...flapped.seats["2"].ant, alive: false } },
    },
  };
  assert.equal(flap(dead, "guest", 3_000), dead);
});

test("simulation scores each ant separately through the same pipe", () => {
  const base = started();
  const withPipe = {
    ...base,
    pipes: [{ x: 150, gapY: 200, gap: 368, passedBy: [false, false] }],
  };

  let state = withPipe;
  const scored = [];
  for (let frame = 0; frame < 40; frame += 1) {
    const result = updateMatch(state, 1, rng);
    state = result.state;
    scored.push(...result.events.filter((event) => event.type === "scored"));
  }

  assert.equal(state.seats["1"].score, 1);
  assert.equal(state.seats["2"].score, 1);
  assert.equal(scored.length, 2);
});

test("a crash kills the ant, freezes its score, and ends when both are dead", () => {
  const base = started();
  const blocked = {
    ...base,
    seats: {
      ...base.seats,
      1: { ...base.seats["1"], score: 5 },
      2: { ...base.seats["2"], score: 2 },
    },
    pipes: [{ x: 150, gapY: 100, gap: 60, passedBy: [false, false] }],
  };

  let state = blocked;
  let crashed = 0;
  for (let frame = 0; frame < 40; frame += 1) {
    const result = updateMatch(state, 1, rng);
    state = result.state;
    crashed += result.events.filter((event) => event.type === "crashed").length;
  }

  assert.equal(state.seats["1"].ant.alive, false);
  assert.equal(state.seats["2"].ant.alive, false);
  assert.equal(state.seats["1"].score, 5);
  assert.equal(state.seats["2"].score, 2);
  assert.equal(crashed, 2);
  assert.equal(state.phase, "finished");
  assert.deepEqual(state.result, { winner: 1, reason: "both-crashed" });
});

test("reaching the target score ends the round with that winner", () => {
  const base = started();
  const near = {
    ...base,
    seats: {
      ...base.seats,
      1: { ...base.seats["1"], score: 15 },
    },
  };

  const result = updateMatch(near, 1, rng);
  assert.equal(result.state.phase, "finished");
  assert.deepEqual(result.state.result, { winner: 1, reason: "target" });
});

test("the time cap ends by score and draws on a tie", () => {
  const base = started();
  const timed = {
    ...base,
    elapsedMs: 59_999,
    seats: {
      ...base.seats,
      1: { ...base.seats["1"], score: 8 },
      2: { ...base.seats["2"], score: 3 },
    },
  };

  const won = updateMatch(timed, 2, rng);
  assert.equal(won.state.phase, "finished");
  assert.deepEqual(won.state.result, { winner: 1, reason: "time" });

  const tied = {
    ...timed,
    seats: {
      ...timed.seats,
      1: { ...timed.seats["1"], score: 8 },
      2: { ...timed.seats["2"], score: 8 },
    },
  };
  const draw = updateMatch(tied, 2, rng);
  assert.equal(draw.state.phase, "finished");
  assert.deepEqual(draw.state.result, { winner: "draw", reason: "time" });
});

test("rematch resets the round and only the owner can rematch", () => {
  const done = finished();

  const again = rematch(done, "owner", rng);
  assert.equal(again.phase, "countdown");
  assert.equal(again.epoch, done.epoch + 1);
  assert.equal(again.seats["1"].score, 0);
  assert.equal(again.seats["2"].score, 0);
  assert.equal(again.seats["1"].ready, true);
  assert.equal(again.seats["2"].ready, true);
  assert.equal(again.pipes.length, 1);

  assert.equal(rematch(done, "guest", rng), done);
});

test("backToLobby clears seats and only the owner can reset", () => {
  const done = finished();

  const lobby = backToLobby(done, "owner");
  assert.equal(lobby.phase, "lobby");
  assert.equal(lobby.seats["2"], null);
  assert.equal(lobby.seats["1"].ready, false);
  assert.equal(lobby.seats["1"].score, 0);
  assert.equal(lobby.epoch, done.epoch + 1);

  assert.equal(backToLobby(done, "guest"), done);
});

test("paused states never simulate and return the same reference", () => {
  const playing = started();
  const paused = { ...playing, phase: "paused" };
  const before = JSON.stringify(paused);

  const result = updateMatch(paused, 60, rng);
  assert.equal(result.state, paused);
  assert.equal(JSON.stringify(result.state), before);
  assert.equal(result.events.length, 0);
});

test("snapshot validation accepts valid states and rejects malformed ones", () => {
  const state = started();
  assert.equal(isMatchState(state), true);
  assert.equal(isMatchState(JSON.parse(JSON.stringify(state))), true);

  assert.equal(
    isMatchState({ ...state, revision: -1 }),
    false,
  );
  assert.equal(
    isMatchState({ ...state, elapsedMs: Number.NaN }),
    false,
  );
  assert.equal(
    isMatchState({
      ...state,
      pipes: [{ x: 0, gapY: 0, gap: 100, passedBy: [false] }],
    }),
    false,
  );
  assert.equal(
    isMatchState({
      ...state,
      seats: { ...state.seats, 2: { ...state.seats["2"], id: "" } },
    }),
    false,
  );
  assert.equal(isMatchState({ ...state, phase: "over" }), false);
});

test("action validation accepts known actions and rejects malformed ones", () => {
  assert.equal(isMatchAction({ type: "FLAP" }), true);
  assert.equal(isMatchAction({ type: "START" }), true);
  assert.equal(isMatchAction({ type: "JOIN_SEAT", seat: 2 }), true);
  assert.equal(isMatchAction({ type: "SET_READY", ready: true }), true);
  assert.equal(isMatchAction({ type: "PAUSE" }), true);
  assert.equal(isMatchAction({ type: "RESUME" }), true);
  assert.equal(isMatchAction({ type: "END_MATCH" }), true);
  assert.equal(isMatchAction({ type: "JOIN_SEAT", seat: 3 }), false);
  assert.equal(isMatchAction({ type: "SET_READY", ready: "yes" }), false);
  assert.equal(isMatchAction({ type: "NOPE" }), false);
  assert.equal(isMatchAction(null), false);
});

test("snapshots are clones, not live references", () => {
  const state = started();
  const snapshot = createMatchSnapshot(state);

  assert.notEqual(snapshot, state);
  assert.deepEqual(snapshot, state);

  snapshot.seats["1"].score = 999;
  assert.equal(state.seats["1"].score, 0);
});
test("pause freezes the board and score, and resume restores playing", () => {
  const state = started();
  const paused = pauseMatch(state, "owner");

  assert.equal(paused.phase, "paused");
  assert.equal(paused.seats["1"].score, state.seats["1"].score);
  assert.equal(paused.seats["2"].score, state.seats["2"].score);
  assert.deepEqual(paused.pipes, state.pipes);
  assert.equal(paused.elapsedMs, state.elapsedMs);

  // Only the owner can pause, and only while playing.
  assert.equal(pauseMatch(state, "guest"), state);
  assert.equal(pauseMatch({ ...state, phase: "lobby" }, "owner").phase, "lobby");

  const resumed = resumeMatch(paused, "owner");
  assert.equal(resumed.phase, "playing");
  assert.equal(resumeMatch(paused, "guest"), paused);
});

test("resume with both ants dead ends the round", () => {
  const base = started();
  const dead = {
    ...base,
    seats: {
      1: { ...base.seats["1"], ant: { ...base.seats["1"].ant, alive: false } },
      2: { ...base.seats["2"], ant: { ...base.seats["2"].ant, alive: false } },
    },
  };
  const finished = resumeMatch(pauseMatch(dead, "owner"), "owner");

  assert.equal(finished.phase, "finished");
  assert.equal(finished.result?.reason, "both-crashed");
});

test("endMatch finishes with player-left and is owner-only", () => {
  const state = started();
  const ended = endMatch(state, "owner");

  assert.equal(ended.phase, "finished");
  assert.equal(ended.result?.reason, "player-left");
  assert.equal(endMatch(state, "guest"), state);
});
