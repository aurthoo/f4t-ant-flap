/**
 * Ant Flap — owner/guest session protocol over a message transport.
 *
 * The owner is the only writer. Guests send ACTION envelopes and accept SNAPSHOT
 * envelopes from the verified sender id. Epoch/revision, per-sender sequence
 * numbers, malformed-payload guards, resync, and a host timeout live here so the
 * UI and the Free4Talk adapter stay thin.
 */

import {
  backToLobby,
  claimSeat,
  createMatchSnapshot,
  endMatch,
  flap,
  isMatchAction,
  isMatchState,
  pauseMatch,
  rematch,
  resumeMatch,
  setReady,
  startMatch,
  updateMatch,
  type MatchAction,
  type MatchState,
} from "./match.ts";

export type SessionRole = "owner" | "guest";

export type SessionStatus = "connecting" | "syncing" | "ready" | "host-lost" | "error";

export interface SessionTransport {
  send(to: string, message: unknown): boolean;
  subscribe(handler: (event: { from: string; data: unknown }) => void): () => void;
}

export type SessionEnvelopeType = "ACTION" | "SNAPSHOT" | "SNAPSHOT_REQUEST";

export interface SessionEnvelope {
  v: 1;
  session: string;
  type: SessionEnvelopeType;
  seq: number;
  payload: unknown;
}

export interface ParsedEnvelope {
  envelope: SessionEnvelope;
  seq: number;
}

export function createEnvelope(
  sessionId: string,
  type: SessionEnvelopeType,
  payload: unknown,
  seq: number,
): SessionEnvelope {
  return { v: 1, session: sessionId, type, seq, payload };
}

export function parseEnvelope(
  value: unknown,
  sessionId: string,
): ParsedEnvelope | null {
  if (typeof value !== "object" || value === null) return null;
  const envelope = value as Partial<SessionEnvelope>;
  if (envelope.v !== 1) return null;
  if (envelope.session !== sessionId) return null;
  if (
    envelope.type !== "ACTION" &&
    envelope.type !== "SNAPSHOT" &&
    envelope.type !== "SNAPSHOT_REQUEST"
  ) {
    return null;
  }
  if (
    typeof envelope.seq !== "number" ||
    !Number.isSafeInteger(envelope.seq) ||
    envelope.seq < 0
  ) {
    return null;
  }
  if (!Object.hasOwn(envelope, "payload")) return null;

  return { envelope: envelope as SessionEnvelope, seq: envelope.seq };
}

function applyActionToState(
  state: MatchState,
  action: MatchAction,
  senderId: string,
  rng: () => number,
  nowMs: number,
): MatchState {
  switch (action.type) {
    case "JOIN_SEAT":
      return claimSeat(state, senderId, action.seat);
    case "SET_READY":
      return setReady(state, senderId, action.ready);
    case "FLAP":
      return flap(state, senderId, nowMs);
    case "START":
      return startMatch(state, senderId, rng);
    case "PAUSE":
      return pauseMatch(state, senderId);
    case "RESUME":
      return resumeMatch(state, senderId);
    case "END_MATCH":
      return endMatch(state, senderId);
    case "REMATCH":
      return rematch(state, senderId, rng);
    case "BACK_TO_LOBBY":
      return backToLobby(state, senderId);
  }
}

export interface OwnerSessionOptions {
  localId: string;
  sessionId: string;
  transport: SessionTransport;
  getRecipientIds: () => string[];
  isParticipant: (senderId: string) => boolean;
  initialState: MatchState;
  now?: () => number;
  rng?: () => number;
  snapshotIntervalMs?: number;
  onChange?: (state: MatchState) => void;
  onStatus?: (status: SessionStatus) => void;
}

export interface OwnerSession {
  getState(): MatchState;
  applyLocal(action: MatchAction): boolean;
  tick(dt: number): void;
  dispose(): void;
}

export interface GuestSessionOptions {
  localId: string;
  ownerId: string;
  sessionId: string;
  transport: SessionTransport;
  onSnapshot: (state: MatchState) => void;
  onStatus?: (status: SessionStatus) => void;
  now?: () => number;
  hostTimeoutMs?: number;
  resyncIntervalMs?: number;
  resyncMaxAttempts?: number;
}

export interface GuestSession {
  getState(): MatchState | null;
  getStatus(): SessionStatus;
  isSynced(): boolean;
  sendAction(action: MatchAction): boolean;
  resync(): void;
  tick(): void;
  dispose(): void;
}

function createSeq(): { next: () => number } {
  let seq = 0;
  return {
    next: () => {
      seq += 1;
      return seq;
    },
  };
}

export function createOwnerSession(options: OwnerSessionOptions): OwnerSession {
  const now = options.now ?? (() => Date.now());
  const rng = options.rng ?? Math.random;
  const snapshotIntervalMs = Math.max(0, options.snapshotIntervalMs ?? 33);
  const sendSeq = createSeq();

  let state = options.initialState;
  let lastBroadcastAt = -Infinity;
  const lastSeqBySender = new Map<string, number>();
  let status: SessionStatus = "ready";

  const setStatus = (next: SessionStatus) => {
    if (status === next) return;
    status = next;
    options.onStatus?.(next);
  };

  const sendTo = (to: string, type: SessionEnvelopeType, payload: unknown): boolean => {
    const envelope = createEnvelope(options.sessionId, type, payload, sendSeq.next());
    return options.transport.send(to, envelope);
  };

  const broadcast = (): void => {
    const snapshot = createMatchSnapshot(state);
    for (const recipient of options.getRecipientIds()) {
      if (recipient === options.localId) continue;
      sendTo(recipient, "SNAPSHOT", snapshot);
    }
    lastBroadcastAt = now();
  };

  const handleEvent = (event: { from: string; data: unknown }): void => {
    if (event.from === options.localId) return;

    const parsed = parseEnvelope(event.data, options.sessionId);
    if (!parsed) return;

    if (parsed.envelope.type === "ACTION") {
      if (!options.isParticipant(event.from)) return;
      if (!isMatchAction(parsed.envelope.payload)) return;

      const lastSeq = lastSeqBySender.get(event.from) ?? -1;
      if (parsed.seq <= lastSeq) return;
      lastSeqBySender.set(event.from, parsed.seq);

      const next = applyActionToState(state, parsed.envelope.payload, event.from, rng, now());
      if (next !== state) {
        state = next;
        setStatus("ready");
        broadcast();
        options.onChange?.(state);
      }
      return;
    }

    if (parsed.envelope.type === "SNAPSHOT_REQUEST") {
      const lastSeq = lastSeqBySender.get(event.from) ?? -1;
      if (parsed.seq <= lastSeq) return;
      lastSeqBySender.set(event.from, parsed.seq);

      if (!options.isParticipant(event.from)) return;
      sendTo(event.from, "SNAPSHOT", createMatchSnapshot(state));
    }
  };

  const unsubscribe = options.transport.subscribe(handleEvent);
  setStatus("ready");

  return {
    getState: () => state,
    applyLocal(action: MatchAction): boolean {
      if (!isMatchAction(action)) return false;
      const next = applyActionToState(state, action, options.localId, rng, now());
      if (next === state) return false;
      state = next;
      setStatus("ready");
      broadcast();
      options.onChange?.(state);
      return true;
    },
    tick(dt: number): void {
      if (state.phase !== "playing" && state.phase !== "countdown") return;

      const result = updateMatch(state, dt, rng);
      if (result.state === state) return;

      state = result.state;
      options.onChange?.(state);
      const shouldBroadcast =
        snapshotIntervalMs === 0 ||
        now() - lastBroadcastAt >= snapshotIntervalMs ||
        result.events.some(
          (event) => event.type === "round-ended" || event.type === "countdown-over",
        );

      if (shouldBroadcast) broadcast();
    },
    dispose(): void {
      unsubscribe();
    },
  };
}

export function createGuestSession(options: GuestSessionOptions): GuestSession {
  const now = options.now ?? (() => Date.now());
  const hostTimeoutMs = Math.max(1_000, options.hostTimeoutMs ?? 6_000);
  const resyncIntervalMs = Math.max(250, options.resyncIntervalMs ?? 3_000);
  const resyncMaxAttempts = Math.max(1, options.resyncMaxAttempts ?? 3);
  const sendSeq = createSeq();

  let state: MatchState | null = null;
  let synced = false;
  let lastSnapshotAt = 0;
  let resyncAttempts = 0;
  let nextResyncAt = 0;
  let status: SessionStatus = "connecting";
  const lastSeqBySender = new Map<string, number>();

  const setStatus = (next: SessionStatus) => {
    if (status === next) return;
    status = next;
    options.onStatus?.(next);
  };

  const sendToOwner = (type: SessionEnvelopeType, payload: unknown): boolean => {
    const envelope = createEnvelope(options.sessionId, type, payload, sendSeq.next());
    return options.transport.send(options.ownerId, envelope);
  };

  const requestResync = (): boolean => {
    if (resyncAttempts >= resyncMaxAttempts) {
      setStatus("error");
      return false;
    }

    const sent = sendToOwner("SNAPSHOT_REQUEST", {
      knownRevision: state?.revision ?? 0,
    });
    if (!sent) {
      setStatus("error");
      return false;
    }

    resyncAttempts += 1;
    nextResyncAt = now() + resyncIntervalMs;
    return true;
  };

  const handleEvent = (event: { from: string; data: unknown }): void => {
    if (event.from !== options.ownerId) return;

    const parsed = parseEnvelope(event.data, options.sessionId);
    if (!parsed) return;

    if (parsed.envelope.type !== "SNAPSHOT") {
      const lastSeq = lastSeqBySender.get(event.from) ?? -1;
      if (parsed.seq <= lastSeq) return;
      lastSeqBySender.set(event.from, parsed.seq);
      return;
    }

    // Never advance the sender watermark on an invalid snapshot: a malformed
    // message must not block the next valid snapshot from the same owner.
    if (!isMatchState(parsed.envelope.payload)) {
      requestResync();
      return;
    }

    const lastSeq = lastSeqBySender.get(event.from) ?? -1;
    if (parsed.seq <= lastSeq) return;
    lastSeqBySender.set(event.from, parsed.seq);

    const next = parsed.envelope.payload;
    if (
      state &&
      next.epoch === state.epoch &&
      next.revision <= state.revision
    ) {
      return;
    }

    state = next;
    synced = true;
    lastSnapshotAt = now();
    resyncAttempts = 0;
    setStatus("ready");
    options.onSnapshot(next);
  };

  const unsubscribe = options.transport.subscribe(handleEvent);
  requestResync();

  return {
    getState: () => state,
    getStatus: () => status,
    isSynced: () => synced,
    sendAction(action: MatchAction): boolean {
      if (!isMatchAction(action)) return false;
      return sendToOwner("ACTION", action);
    },
    tick(): void {
      if (!synced) {
        if (resyncAttempts > 0 && now() >= nextResyncAt) requestResync();
        return;
      }

      if (now() - lastSnapshotAt > hostTimeoutMs) {
        setStatus("host-lost");
        return;
      }

      if (resyncAttempts > 0 && now() >= nextResyncAt) requestResync();
    },
    resync(): void {
      if (synced) return;
      resyncAttempts = 0;
      nextResyncAt = 0;
      setStatus("connecting");
      requestResync();
    },
    dispose(): void {
      unsubscribe();
    },
  };
}