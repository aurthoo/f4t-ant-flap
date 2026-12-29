import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createEnvelope,
  createGuestSession,
  createOwnerSession,
} from "../src/utils/session.ts";
import {
  claimSeat,
  createMatchState,
  setReady,
  startMatch,
  updateMatch,
} from "../src/utils/match.ts";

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

function createNetwork() {
  const handlers = new Map();

  const deliver = (from, to, data) => {
    for (const handler of handlers.get(to) ?? []) handler({ from, data });
    return true;
  };

  const transport = (id) => ({
    send(to, data) {
      return deliver(id, to, data);
    },
    subscribe(handler) {
      if (!handlers.has(id)) handlers.set(id, new Set());
      handlers.get(id).add(handler);
      return () => {
        handlers.get(id)?.delete(handler);
      };
    },
  });

  return { transport, deliver };
}

function lobbyState() {
  let state = createMatchState("owner");
  state = claimSeat(state, "guest", 2);
  state = setReady(state, "owner", true);
  state = setReady(state, "guest", true);
  return startMatch(state, "owner", mulberry32(3));
}

function playingState() {
  return updateMatch(lobbyState(), 180, mulberry32(4)).state;
}

function setupPair(initialState) {
  const network = createNetwork();
  let clock = 1_000;
  const now = () => clock;

  const owner = createOwnerSession({
    localId: "owner",
    sessionId: "s1",
    transport: network.transport("owner"),
    getRecipientIds: () => ["guest"],
    isParticipant: (id) => id === "owner" || id === "guest",
    initialState,
    now,
    snapshotIntervalMs: 0,
    rng: mulberry32(9),
  });

  const seen = [];
  const guest = createGuestSession({
    localId: "guest",
    ownerId: "owner",
    sessionId: "s1",
    transport: network.transport("guest"),
    onSnapshot: (state) => seen.push(state),
    now,
    hostTimeoutMs: 5_000,
  });

  return {
    network,
    owner,
    guest,
    seen,
    advanceClock(ms) {
      clock += ms;
    },
    getClock: () => clock,
  };
}

test("guest joins, readies, and receives the started countdown", () => {
  const { owner, guest } = setupPair(createMatchState("owner"));

  assert.equal(guest.isSynced(), true);
  assert.equal(guest.getState().phase, "lobby");
  assert.equal(guest.getState().seats["2"], null);

  assert.equal(guest.sendAction({ type: "JOIN_SEAT", seat: 2 }), true);
  assert.equal(guest.getState().seats["2"].id, "guest");

  assert.equal(owner.applyLocal({ type: "SET_READY", ready: true }), true);
  assert.equal(guest.sendAction({ type: "SET_READY", ready: true }), true);

  assert.equal(owner.applyLocal({ type: "START" }), true);
  assert.equal(guest.getState().phase, "countdown");

  owner.tick(180);
  assert.equal(guest.getState().phase, "playing");
  assert.ok(guest.getState().epoch >= 1);
});

test("guest flap reaches the owner and the snapshot returns to the guest", () => {
  const { owner, guest } = setupPair(playingState());

  assert.equal(guest.sendAction({ type: "FLAP" }), true);
  assert.equal(owner.getState().seats["2"].ant.vy, -7.8);
  assert.equal(guest.getState().seats["2"].ant.vy, -7.8);
  assert.equal(guest.getState().revision, owner.getState().revision);
});

test("stale snapshot revisions are ignored", () => {
  const { network, owner, guest } = setupPair(playingState());
  const current = guest.getState();

  network.deliver(
    "owner",
    "guest",
    createEnvelope("s1", "SNAPSHOT", { ...current, revision: current.revision - 1 }, 999_999),
  );

  assert.equal(guest.getState().revision, current.revision);
  assert.equal(owner.getState().revision, current.revision);
});

test("a malformed snapshot triggers a resync and recovers with a newer revision", () => {
  const { network, owner, guest, advanceClock } = setupPair(playingState());
  const before = guest.getState();

  network.deliver(
    "owner",
    "guest",
    createEnvelope("s1", "SNAPSHOT", { ...before, revision: Number.NaN }, 999_998),
  );
  assert.equal(guest.getState().revision, before.revision);

  // The owner's immediate resync reply carries the same revision and is ignored.
  // Advance the authoritative state, then let the guest retry.
  owner.tick(1);
  const advancedRevision = owner.getState().revision;
  advanceClock(3_100);
  guest.tick();

  assert.equal(guest.getState().revision, advancedRevision);
  assert.equal(guest.isSynced(), true);
});

test("a silent owner is reported host-lost", () => {
  const { guest, advanceClock } = setupPair(playingState());
  assert.equal(guest.isSynced(), true);

  advanceClock(6_001);
  guest.tick();

  assert.equal(guest.getStatus(), "host-lost");
  assert.equal(guest.getState() !== null, true);
});

test("non-participant actions are ignored without a state change", () => {
  const network = createNetwork();
  let clock = 1_000;
  const now = () => clock;

  const owner = createOwnerSession({
    localId: "owner",
    sessionId: "s1",
    transport: network.transport("owner"),
    getRecipientIds: () => ["guest"],
    isParticipant: (id) => id === "owner" || id === "guest",
    initialState: playingState(),
    now,
    snapshotIntervalMs: 0,
    rng: mulberry32(11),
  });

  const seen = [];
  const guest = createGuestSession({
    localId: "guest",
    ownerId: "owner",
    sessionId: "s1",
    transport: network.transport("guest"),
    onSnapshot: (state) => seen.push(state),
    now,
  });

  const revisionBefore = owner.getState().revision;
  const seenBefore = seen.length;

  network.deliver("spectator", "owner", createEnvelope("s1", "ACTION", { type: "FLAP" }, 501));

  assert.equal(owner.getState().revision, revisionBefore);
  assert.equal(seen.length, seenBefore);
});

test("duplicate envelopes with the same sender sequence are dropped", () => {
  const network = createNetwork();
  let clock = 1_000;
  const now = () => clock;

  let initial = createMatchState("owner");
  initial = claimSeat(initial, "guest", 2);
  initial = setReady(initial, "owner", true);

  const owner = createOwnerSession({
    localId: "owner",
    sessionId: "s1",
    transport: network.transport("owner"),
    getRecipientIds: () => ["guest"],
    isParticipant: (id) => id === "owner" || id === "guest",
    initialState: initial,
    now,
    snapshotIntervalMs: 0,
    rng: mulberry32(12),
  });

  const envelope = createEnvelope("s1", "ACTION", { type: "SET_READY", ready: true }, 777);
  network.deliver("guest", "owner", envelope);
  network.deliver("guest", "owner", envelope);

  assert.equal(owner.getState().seats["2"].ready, true);
  assert.equal(owner.getState().revision, initial.revision + 1);
});