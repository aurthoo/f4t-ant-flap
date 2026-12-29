/**
 * Ant Flap — authoritative multiplayer match (pure, no DOM, no React, no audio).
 *
 * The owner runs this module. Guests never simulate; they render snapshots from
 * the owner. All state is plain JSON so it can travel over Free4Talk TCP and be
 * validated on receipt.
 */

import {
  ANT_R,
  ANT_SPAWN_X,
  ANT_SPAWN_Y,
  GRAVITY,
  GROUND_Y,
  FLAP_V,
  MAX_V,
  PIPE_W,
  W,
  clamp,
  circleRectHit,
} from "./flap.ts";

export const MATCH_TARGET_SCORE = 15;
export const MATCH_TIME_LIMIT_MS = 60_000;
export const MATCH_COUNTDOWN_MS = 3_000;
export const MATCH_FLAP_MIN_INTERVAL_MS = 60;

// Match pacing. A 15-pipe race at these values lasts about 20s. Solo keeps
// flap.ts's constants; this module is independent of them.
export const MATCH_SPEED = 3.2;
export const MATCH_PIPE_SPACING = 260;
export const MATCH_GAP_START = 170;
export const MATCH_GAP_MIN = 130;
export const MATCH_SPAWN_MARGIN = 60;
const MATCH_PIPE_SPAWN_X = W + 20;
const PIPE_CLEARANCE = 10;
const MS_PER_FRAME = 1000 / 60;

export type MatchPhase = "lobby" | "countdown" | "playing" | "paused" | "finished";

export type MatchWinner = 1 | 2 | "draw";

export type MatchResultReason =
  | "target"
  | "both-crashed"
  | "time"
  | "player-left"
  | "host-lost";

export interface AntState {
  x: number;
  y: number;
  vy: number;
  rot: number;
  wing: number;
  alive: boolean;
}

export interface SeatState {
  id: string;
  ready: boolean;
  score: number;
  ant: AntState;
}

export interface PipeState {
  x: number;
  gapY: number;
  gap: number;
  passedBy: [boolean, boolean];
}

export interface MatchResult {
  winner: MatchWinner;
  reason: MatchResultReason;
}

export interface MatchState {
  v: 1;
  epoch: number;
  revision: number;
  phase: MatchPhase;
  ownerId: string;
  seats: Record<1 | 2, SeatState | null>;
  pipes: PipeState[];
  result: MatchResult | null;
  elapsedMs: number;
  countdownMs: number;
  targetScore: number;
  timeLimitMs: number;
  /** Owner-internal flap timestamps, keyed by seat. Guests ignore it. */
  lastFlapAt: Record<1 | 2, number>;
}

export type MatchAction =
  | { type: "JOIN_SEAT"; seat: 1 | 2 }
  | { type: "SET_READY"; ready: boolean }
  | { type: "START" }
  | { type: "FLAP" }
  | { type: "PAUSE" }
  | { type: "RESUME" }
  | { type: "END_MATCH" }
  | { type: "REMATCH" }
  | { type: "BACK_TO_LOBBY" };

export interface MatchEvent {
  type: "crashed" | "scored" | "countdown-over" | "round-ended";
  seat?: 1 | 2;
  score?: number;
  result?: MatchResult;
}

function createAnt(): AntState {
  return {
    x: ANT_SPAWN_X,
    y: ANT_SPAWN_Y,
    vy: 0,
    rot: 0,
    wing: 0,
    alive: true,
  };
}

function freshSeat(id: string): SeatState {
  return { id, ready: false, score: 0, ant: createAnt() };
}

function gapForIndex(index: number): number {
  return Math.max(MATCH_GAP_MIN, MATCH_GAP_START - Math.floor(index / 2) * 4);
}

function findSeat(state: MatchState, senderId: string): 1 | 2 | null {
  if (state.seats[1]?.id === senderId) return 1;
  if (state.seats[2]?.id === senderId) return 2;
  return null;
}

function withSeat(
  state: MatchState,
  seat: 1 | 2,
  value: SeatState | null,
  lastFlapAt?: Record<1 | 2, number>,
): MatchState {
  const seats: Record<1 | 2, SeatState | null> = { ...state.seats };
  seats[seat] = value;
  return {
    ...state,
    seats,
    lastFlapAt: lastFlapAt ?? state.lastFlapAt,
    revision: state.revision + 1,
  };
}

function advancePipes(
  pipes: PipeState[],
  dt: number,
  rng: () => number,
): PipeState[] {
  const next = pipes.map((pipe) => ({ ...pipe, x: pipe.x - MATCH_SPEED * dt }));

  for (;;) {
    const last = next[next.length - 1];
    if (last && last.x > MATCH_PIPE_SPAWN_X - MATCH_PIPE_SPACING) break;

    const index = next.length;
    const gap = gapForIndex(index);
    const span = GROUND_Y - MATCH_SPAWN_MARGIN * 2 - gap;
    const gapY = MATCH_SPAWN_MARGIN + Math.max(0, rng()) * span;
    next.push({ x: MATCH_PIPE_SPAWN_X, gapY, gap, passedBy: [false, false] });
  }

  return next.filter((pipe) => pipe.x + PIPE_W > -PIPE_CLEARANCE);
}

/** Reset scores/ants and start a fresh countdown for the same seats. */
function resetRound(state: MatchState, rng: () => number): MatchState {
  const seats: Record<1 | 2, SeatState | null> = {
    1: state.seats[1]
      ? { ...state.seats[1], score: 0, ant: createAnt(), ready: state.seats[1].ready }
      : null,
    2: state.seats[2]
      ? { ...state.seats[2], score: 0, ant: createAnt(), ready: state.seats[2].ready }
      : null,
  };

  const next: MatchState = {
    ...state,
    epoch: state.epoch + 1,
    revision: state.revision + 1,
    phase: "countdown",
    seats,
    pipes: [],
    result: null,
    elapsedMs: 0,
    countdownMs: MATCH_COUNTDOWN_MS,
    lastFlapAt: { 1: 0, 2: 0 },
  };

  next.pipes = advancePipes([], 0, rng);
  return next;
}

function decideResult(state: MatchState, reason: MatchResultReason): MatchResult {
  const s1 = state.seats[1];
  const s2 = state.seats[2];

  if (!s1 || !s2) return { winner: "draw", reason: "player-left" };
  if (s1.score === s2.score) return { winner: "draw", reason };

  return { winner: s1.score > s2.score ? 1 : 2, reason };
}

export function createMatchState(ownerId: string): MatchState {
  return {
    v: 1,
    epoch: 0,
    revision: 0,
    phase: "lobby",
    ownerId,
    seats: { 1: freshSeat(ownerId), 2: null },
    pipes: [],
    result: null,
    elapsedMs: 0,
    countdownMs: 0,
    targetScore: MATCH_TARGET_SCORE,
    timeLimitMs: MATCH_TIME_LIMIT_MS,
    lastFlapAt: { 1: 0, 2: 0 },
  };
}

/** Seat 2 is the only open player seat. Claims are lobby-only. */
export function claimSeat(
  state: MatchState,
  senderId: string,
  seat: 1 | 2,
): MatchState {
  if (state.phase !== "lobby") return state;
  if (seat !== 2) return state;
  if (state.seats[2] !== null) return state;
  if (findSeat(state, senderId) !== null) return state;

  return withSeat(state, 2, freshSeat(senderId));
}

export function setReady(
  state: MatchState,
  senderId: string,
  ready: boolean,
): MatchState {
  const seat = findSeat(state, senderId);
  if (seat === null) return state;
  if (state.phase !== "lobby" && state.phase !== "countdown") return state;

  const current = state.seats[seat];
  if (!current || current.ready === ready) return state;

  return withSeat(state, seat, { ...current, ready });
}

export function startMatch(
  state: MatchState,
  senderId: string,
  rng: () => number = Math.random,
): MatchState {
  if (state.ownerId !== senderId) return state;
  if (state.phase !== "lobby") return state;

  const s1 = state.seats[1];
  const s2 = state.seats[2];
  if (!s1 || !s2) return state;
  if (!s1.ready || !s2.ready) return state;

  return resetRound(state, rng);
}

export function flap(state: MatchState, senderId: string, nowMs: number): MatchState {
  if (state.phase !== "playing") return state;

  const seat = findSeat(state, senderId);
  if (seat === null) return state;

  const current = state.seats[seat];
  if (!current || !current.ant.alive) return state;
  if (nowMs - state.lastFlapAt[seat] < MATCH_FLAP_MIN_INTERVAL_MS) return state;

  return withSeat(state, seat, {
    ...current,
    ant: { ...current.ant, vy: FLAP_V, wing: 1 },
  }, { ...state.lastFlapAt, [seat]: nowMs });
}

export function updateMatch(
  state: MatchState,
  dt: number,
  rng: () => number = Math.random,
): { state: MatchState; events: MatchEvent[] } {
  const events: MatchEvent[] = [];

  if (state.phase === "lobby" || state.phase === "finished" || state.phase === "paused") {
    return { state, events };
  }

  if (state.phase === "countdown") {
    const countdownMs = state.countdownMs - dt * MS_PER_FRAME;
    if (countdownMs > 0) return { state: { ...state, countdownMs }, events };

    const playing: MatchState = {
      ...state,
      phase: "playing",
      countdownMs: 0,
      elapsedMs: 0,
      revision: state.revision + 1,
    };
    events.push({ type: "countdown-over" });
    return { state: playing, events };
  }

  let pipes = advancePipes(state.pipes, dt, rng);
  const seats: Record<1 | 2, SeatState | null> = { ...state.seats };

  for (const seat of [1, 2] as const) {
    const current = seats[seat];
    if (!current || !current.ant.alive) continue;

    // Work on a per-seat pipe copy so passedBy never leaks between players.
    const seatPipes = pipes.map((pipe) => ({
      ...pipe,
      passedBy: [pipe.passedBy[0], pipe.passedBy[1]] as [boolean, boolean],
    }));

    const ant = { ...current.ant };
    let score = current.score;

    ant.vy = Math.min(ant.vy + GRAVITY * dt, MAX_V);
    ant.y += ant.vy * dt;
    ant.rot = clamp(ant.vy * 0.06, -0.45, 0.9);
    ant.wing = Math.max(0, ant.wing - 0.12 * dt);

    if (ant.y < ANT_R) {
      ant.y = ANT_R;
      ant.vy = Math.max(ant.vy, 0);
    }

    if (ant.y + ANT_R >= GROUND_Y) {
      ant.y = GROUND_Y - ANT_R;
      ant.alive = false;
      events.push({ type: "crashed", seat, score });
    } else {
      for (const pipe of seatPipes) {
        if (!pipe.passedBy[seat - 1] && pipe.x + PIPE_W < ant.x - ANT_R) {
          pipe.passedBy[seat - 1] = true;
          score += 1;
          events.push({ type: "scored", seat, score });
        }

        const hit =
          circleRectHit(ant.x, ant.y, ANT_R, pipe.x, 0, PIPE_W, pipe.gapY) ||
          circleRectHit(
            ant.x,
            ant.y,
            ANT_R,
            pipe.x,
            pipe.gapY + pipe.gap,
            PIPE_W,
            GROUND_Y - pipe.gapY - pipe.gap,
          );

        if (hit) {
          ant.alive = false;
          events.push({ type: "crashed", seat, score });
          break;
        }
      }
    }

    pipes = seatPipes;
    seats[seat] = { ...current, score, ant };
  }

  let next: MatchState = {
    ...state,
    elapsedMs: state.elapsedMs + dt * MS_PER_FRAME,
    revision: state.revision + 1,
    pipes,
    seats,
  };

  const s1 = next.seats[1];
  const s2 = next.seats[2];
  const targetHit = [s1, s2].some(
    (seat) => seat !== null && seat.ant.alive && seat.score >= next.targetScore,
  );
  const bothDead = s1 !== null && s2 !== null && !s1.ant.alive && !s2.ant.alive;
  const missingSeat = s1 === null || s2 === null;
  const timeUp = next.elapsedMs >= next.timeLimitMs;

  if (targetHit || bothDead || missingSeat || timeUp) {
    const reason: MatchResultReason = missingSeat
      ? "player-left"
      : targetHit
        ? "target"
        : bothDead
          ? "both-crashed"
          : "time";
    const result = decideResult(next, reason);
    next = { ...next, phase: "finished", result, revision: next.revision + 1 };
    events.push({ type: "round-ended", result });
  }

  return { state: next, events };
}

export function rematch(
  state: MatchState,
  senderId: string,
  rng: () => number = Math.random,
): MatchState {
  if (state.ownerId !== senderId) return state;
  if (state.phase !== "finished") return state;
  if (!state.seats[1] || !state.seats[2]) return state;

  return resetRound(state, rng);
}

export function pauseMatch(state: MatchState, senderId: string): MatchState {
  if (state.ownerId !== senderId) return state;
  if (state.phase !== "playing") return state;
  return { ...state, phase: "paused", revision: state.revision + 1 };
}

export function resumeMatch(state: MatchState, senderId: string): MatchState {
  if (state.ownerId !== senderId) return state;
  if (state.phase !== "paused") return state;

  const s1 = state.seats[1];
  const s2 = state.seats[2];

  if (!s1 || !s2) {
    return {
      ...state,
      phase: "finished",
      result: decideResult(state, "player-left"),
      revision: state.revision + 1,
    };
  }

  if (!s1.ant.alive && !s2.ant.alive) {
    return {
      ...state,
      phase: "finished",
      result: decideResult(state, "both-crashed"),
      revision: state.revision + 1,
    };
  }

  return { ...state, phase: "playing", revision: state.revision + 1 };
}

export function endMatch(state: MatchState, senderId: string): MatchState {
  if (state.ownerId !== senderId) return state;
  if (state.phase !== "playing" && state.phase !== "countdown") return state;
  if (!state.seats[1] || !state.seats[2]) return state;

  return {
    ...state,
    phase: "finished",
    result: decideResult(state, "player-left"),
    revision: state.revision + 1,
  };
}

export function backToLobby(state: MatchState, senderId: string): MatchState {
  if (state.ownerId !== senderId) return state;
  if (state.phase !== "finished") return state;

  const owner = state.seats[1];
  if (!owner) return state;

  return {
    ...state,
    epoch: state.epoch + 1,
    revision: state.revision + 1,
    phase: "lobby",
    seats: {
      1: { ...owner, ready: false, score: 0, ant: createAnt() },
      2: null,
    },
    pipes: [],
    result: null,
    elapsedMs: 0,
    countdownMs: 0,
    lastFlapAt: { 1: 0, 2: 0 },
  };
}

export function createMatchSnapshot(state: MatchState): MatchState {
  return JSON.parse(JSON.stringify(state)) as MatchState;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function isAnt(value: unknown): value is AntState {
  if (typeof value !== "object" || value === null) return false;
  const ant = value as Record<string, unknown>;
  return (
    isFiniteNumber(ant.x) &&
    isFiniteNumber(ant.y) &&
    isFiniteNumber(ant.vy) &&
    isFiniteNumber(ant.rot) &&
    isFiniteNumber(ant.wing) &&
    typeof ant.alive === "boolean"
  );
}

function isSeat(value: unknown): value is SeatState {
  if (typeof value !== "object" || value === null) return false;
  const seat = value as Record<string, unknown>;
  return (
    typeof seat.id === "string" &&
    seat.id.trim().length > 0 &&
    typeof seat.ready === "boolean" &&
    isSafeInteger(seat.score) &&
    (seat.score as number) >= 0 &&
    isAnt(seat.ant)
  );
}

function isPipe(value: unknown): value is PipeState {
  if (typeof value !== "object" || value === null) return false;
  const pipe = value as Record<string, unknown>;
  return (
    isFiniteNumber(pipe.x) &&
    isFiniteNumber(pipe.gapY) &&
    isFiniteNumber(pipe.gap) &&
    (pipe.gap as number) > 0 &&
    Array.isArray(pipe.passedBy) &&
    pipe.passedBy.length === 2 &&
    typeof pipe.passedBy[0] === "boolean" &&
    typeof pipe.passedBy[1] === "boolean"
  );
}

export function isMatchAction(value: unknown): value is MatchAction {
  if (typeof value !== "object" || value === null) return false;
  const action = value as Record<string, unknown>;

  switch (action.type) {
    case "JOIN_SEAT":
      return action.seat === 1 || action.seat === 2;
    case "SET_READY":
      return typeof action.ready === "boolean";
    case "START":
    case "FLAP":
    case "PAUSE":
    case "RESUME":
    case "END_MATCH":
    case "REMATCH":
    case "BACK_TO_LOBBY":
      return true;
    default:
      return false;
  }
}

export function isMatchState(value: unknown): value is MatchState {
  if (typeof value !== "object" || value === null) return false;
  const state = value as Record<string, unknown>;

  if (state.v !== 1) return false;
  if (typeof state.ownerId !== "string" || state.ownerId.trim().length === 0) return false;
  if (!isSafeInteger(state.epoch) || (state.epoch as number) < 0) return false;
  if (!isSafeInteger(state.revision) || (state.revision as number) < 0) return false;

  const phase = state.phase;
  if (
    phase !== "lobby" &&
    phase !== "countdown" &&
    phase !== "playing" &&
    phase !== "paused" &&
    phase !== "finished"
  ) {
    return false;
  }

  if (!isFiniteNumber(state.elapsedMs) || (state.elapsedMs as number) < 0) return false;
  if (!isFiniteNumber(state.countdownMs) || (state.countdownMs as number) < 0) return false;
  if (!isSafeInteger(state.targetScore) || (state.targetScore as number) <= 0) return false;
  if (!isSafeInteger(state.timeLimitMs) || (state.timeLimitMs as number) <= 0) return false;

  const lastFlapAt = state.lastFlapAt;
  if (typeof lastFlapAt !== "object" || lastFlapAt === null) return false;
  const flap = lastFlapAt as Record<string, unknown>;
  if (!isFiniteNumber(flap["1"]) || !isFiniteNumber(flap["2"])) return false;

  if (typeof state.seats !== "object" || state.seats === null) return false;
  const seats = state.seats as Record<string, unknown>;
  if (seats["1"] !== null && !isSeat(seats["1"])) return false;
  if (seats["2"] !== null && !isSeat(seats["2"])) return false;

  if (!Array.isArray(state.pipes) || !state.pipes.every(isPipe)) return false;

  if (state.result !== null) {
    if (typeof state.result !== "object" || state.result === null) return false;
    const result = state.result as Record<string, unknown>;
    if (result.winner !== 1 && result.winner !== 2 && result.winner !== "draw") return false;
    if (
      typeof result.reason !== "string" ||
      !["target", "both-crashed", "time", "player-left", "host-lost"].includes(result.reason)
    ) {
      return false;
    }
  }

  return true;
}