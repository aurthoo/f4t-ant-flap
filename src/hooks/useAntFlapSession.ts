import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFree4TalkStore } from "../store/free4talkStore.ts";
import {
  createMatchState,
  type MatchAction,
  type MatchState,
} from "../utils/match.ts";
import {
  createGuestSession,
  createOwnerSession,
  type GuestSession,
  type OwnerSession,
  type SessionStatus,
} from "../utils/session.ts";
import {
  createBootstrapRequest,
  createBootstrapResponse,
  isBootstrapRequest,
  isBootstrapResponse,
  type BootstrapRequest,
  type BootstrapResponse,
} from "../net/bootstrap.ts";
import { createFree4TalkTransport } from "../net/free4talkTransport.ts";
import { buildRoster, findOwnerId, type RosterEntry } from "../utils/roster.ts";

interface Free4TalkApi {
  sendTcpMessage(to: string, data: unknown): void;
  sendUdpMessage(to: string, data: unknown): void;
}

export type AntFlapMode = "multiplayer" | "solo";

export interface AntFlapSession {
  mode: AntFlapMode;
  status: "idle" | SessionStatus;
  state: MatchState | null;
  stateRef: { current: MatchState | null };
  roster: RosterEntry[];
  localId: string | null;
  isOwner: boolean;
  isGuest: boolean;
  ready: boolean;
  isSpectator: boolean;
  dispatch: (action: MatchAction) => void;
  resync: () => void;
  startSolo: () => void;
  exitSolo: () => void;
  error: string | null;
}

interface BootstrapState {
  requestId: string;
  ownerId: string;
  attempts: number;
}

export function useAntFlapSession(): AntFlapSession {
  const me = useFree4TalkStore((state) => state.me);
  const participantList = useFree4TalkStore((state) => state.participantList);

  const apiRef = useRef<Free4TalkApi | null>(null);
  const ownerSessionRef = useRef<OwnerSession | null>(null);
  const guestSessionRef = useRef<GuestSession | null>(null);
  const stateRef = useRef<MatchState | null>(null);
  const lastOwnerRenderRef = useRef(0);
  const sessionIdRef = useRef<string | null>(null);
  const bootstrapRef = useRef<BootstrapState | null>(null);
  const handlersRef = useRef(new Set<(event: { from: string; data: unknown }) => void>());

  const [mode, setMode] = useState<AntFlapMode>("solo");
  const [status, setStatus] = useState<"idle" | SessionStatus>("idle");
  const [snapshot, setSnapshot] = useState<MatchState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const roster = useMemo(() => buildRoster(me, participantList), [me, participantList]);
  const rosterRef = useRef<RosterEntry[]>(roster);

  const localId = me?.id ?? null;
  const isOwner = me?.role === "OWNER";
  const isGuest = me?.role === "GUEST";
  const isOwnerRef = useRef(isOwner);

  useEffect(() => {
    isOwnerRef.current = isOwner;
  }, [isOwner]);
  const displayMode = useFree4TalkStore((state) => state.displayMode);
  const sawLocalRef = useRef(false);

  useEffect(() => {
    rosterRef.current = roster;
  }, [roster]);

  const subscribe = useCallback((handler: (event: { from: string; data: unknown }) => void) => {
    handlersRef.current.add(handler);
    return () => {
      handlersRef.current.delete(handler);
    };
  }, []);

  const getApi = useCallback((): Free4TalkApi | null => {
    if (apiRef.current) return apiRef.current;
    if (typeof window === "undefined" || typeof window.Free4Talk !== "function") return null;
    apiRef.current = window.Free4Talk();
    return apiRef.current;
  }, []);

  const dispatch = useCallback((action: MatchAction) => {
    const owner = ownerSessionRef.current;
    if (owner && isOwner) {
      owner.applyLocal(action);
      stateRef.current = owner.getState();
      setSnapshot(owner.getState());
      return;
    }

    const guest = guestSessionRef.current;
    if (guest) guest.sendAction(action);
  }, [isOwner]);

  const resync = useCallback(() => {
    guestSessionRef.current?.resync();
  }, []);

  const handleOwnerChange = useCallback((next: MatchState) => {
    stateRef.current = next;
    const now = performance.now();
    if (now - lastOwnerRenderRef.current >= 33) {
      lastOwnerRenderRef.current = now;
      setSnapshot(next);
    }
  }, []);

  const startSolo = useCallback(() => {
    setError(null);
    setMode("solo");
  }, []);

  const exitSolo = useCallback(() => {
    setMode("multiplayer");
  }, []);

  useEffect(() => {
    if (localId && !sawLocalRef.current) {
      sawLocalRef.current = true;
      setMode("multiplayer");
    } else if (!localId) {
      sawLocalRef.current = false;
    }
  }, [localId]);

  // The owner pauses when the tab/room is minimized, and resumes when it comes
  // back. Guests never pause; they render the paused snapshot.
  const syncPause = useCallback(() => {
    if (!isOwner) return;
    const owner = ownerSessionRef.current;
    const state = owner?.getState();
    if (!state) return;

    const hidden = document.visibilityState === "hidden" || displayMode === "MINIMIZED";
    if (hidden && state.phase === "playing") dispatch({ type: "PAUSE" });
    else if (!hidden && state.phase === "paused") dispatch({ type: "RESUME" });
  }, [isOwner, displayMode, dispatch]);

  useEffect(() => {
    syncPause();
    document.addEventListener("visibilitychange", syncPause);
    return () => document.removeEventListener("visibilitychange", syncPause);
  }, [syncPause]);

  // A seated participant who leaves the room ends the round (owner only).
  useEffect(() => {
    if (!isOwner || !snapshot) return;
    if (snapshot.phase !== "playing" && snapshot.phase !== "countdown") return;

    const seated = [snapshot.seats["1"]?.id, snapshot.seats["2"]?.id].filter(
      (id): id is string => Boolean(id),
    );
    if (seated.some((id) => !roster.some((p) => p.id === id))) {
      dispatch({ type: "END_MATCH" });
    }
  }, [isOwner, snapshot, roster, dispatch]);

  // Owner: create the authoritative session once, and simulate at 60Hz while a
  // round is live, throttling React snapshots to about 30Hz.
  useEffect(() => {
    if (!isOwner || !localId) return;
    if (ownerSessionRef.current) return;

    const api = getApi();
    if (!api) return;

    const sessionId = `antflap:${localId}:${crypto.randomUUID()}`;
    sessionIdRef.current = sessionId;

    const owner = createOwnerSession({
      localId,
      sessionId,
      transport: createFree4TalkTransport(api, subscribe),
      getRecipientIds: () => rosterRef.current.filter((p) => p.id !== localId).map((p) => p.id),
      isParticipant: (id) => id === localId || rosterRef.current.some((p) => p.id === id),
      initialState: createMatchState(localId),
      now: () => Date.now(),
      snapshotIntervalMs: 33,
      onChange: handleOwnerChange,
      onStatus: (next) => setStatus(next),
    });

    ownerSessionRef.current = owner;
    stateRef.current = owner.getState();
    setSnapshot(owner.getState());
    setStatus("ready");
  }, [isOwner, localId, getApi, subscribe, handleOwnerChange]);

  // Guest: bootstrap from the roster owner, then open a guest session with the
  // returned session id and request the current snapshot.
  useEffect(() => {
    if (isOwner || !localId) return;

    let stopped = false;

    const attempt = () => {
      if (stopped || guestSessionRef.current) return;

      if (!bootstrapRef.current) {
        const ownerId = findOwnerId(roster);
        if (!ownerId || ownerId === localId) return;
        const requestId = crypto.randomUUID();
        bootstrapRef.current = { requestId, ownerId, attempts: 0 };
        getApi()?.sendTcpMessage(ownerId, createBootstrapRequest(ownerId, localId, requestId));
        return;
      }

      const bootstrap = bootstrapRef.current;
      if (bootstrap.attempts >= 5) {
        bootstrapRef.current = null;
        setError("Could not join the room");
        return;
      }

      bootstrap.attempts += 1;
      getApi()?.sendTcpMessage(
        bootstrap.ownerId,
        createBootstrapRequest(bootstrap.ownerId, localId, bootstrap.requestId),
      );
    };

    attempt();
    const timer = setInterval(attempt, 1_500);

    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [isOwner, localId, getApi, roster]);

  useEffect(() => {
    if (!localId) return;

    const onMessage = (event: Event) => {
      const detail = (event as CustomEvent<{ from: string; data: unknown }>).detail;
      if (!detail || typeof detail.from !== "string" || detail.data === undefined) return;

      const { from, data } = detail;

      if (isBootstrapRequest(data)) {
        const request = data as BootstrapRequest;
        if (
          isOwner &&
          request.ownerId === localId &&
          roster.some((participant) => participant.id === from)
        ) {
          const sessionId = sessionIdRef.current;
          if (sessionId) {
            getApi()?.sendTcpMessage(
              from,
              createBootstrapResponse(request.requestId, localId, from, sessionId),
            );
          }
        }
        return;
      }

      if (isBootstrapResponse(data)) {
        const response = data as BootstrapResponse;
        const bootstrap = bootstrapRef.current;
        if (!bootstrap || response.requestId !== bootstrap.requestId) return;
        if (response.ownerId !== bootstrap.ownerId || response.guestId !== localId) return;
        if (guestSessionRef.current) return; // a duplicate bootstrap must not reset seq

        const api = getApi();
        if (!api) return;

        const guest = createGuestSession({
          localId,
          ownerId: response.ownerId,
          sessionId: response.sessionId,
          transport: createFree4TalkTransport(api, subscribe),
          onSnapshot: (state) => {
            stateRef.current = state;
            setSnapshot(state);
          },
          onStatus: (next) => {
            setStatus(next);
            if (next === "error") setError("Connection lost — Retry");
          },
          now: () => Date.now(),
        });

        guestSessionRef.current = guest;
        bootstrapRef.current = null;
        setStatus("syncing");
        return;
      }

      handlersRef.current.forEach((handler) => handler({ from, data }));
    };

    window.addEventListener("free4talk:message", onMessage);
    return () => window.removeEventListener("free4talk:message", onMessage);
  }, [isOwner, localId, roster, getApi, subscribe]);

  // Owner simulation loop: started once, survives re-renders, and ticks only
  // while this client owns the match. onChange publishes snapshots on every
  // authoritative state change, including guest actions in the lobby.
  useEffect(() => {
    let last = performance.now();
    let lastRender = 0;

    const loop = () => {
      const now = performance.now();
      const dt = Math.min((now - last) / (1000 / 60), 3);
      last = now;

      if (isOwnerRef.current) {
        const owner = ownerSessionRef.current;
        const current = owner?.getState() ?? null;
        if (owner && current && (current.phase === "playing" || current.phase === "countdown")) {
          owner.tick(dt);
        }

        // Republish the authoritative snapshot at ~30 Hz even when onChange was
        // throttled, so lobby/ready/start states never lag.
        if (owner && current) {
          if (now - lastRender >= 33) {
            lastRender = now;
            setSnapshot(owner.getState());
          }
        }
      }
    };

    const timer = setInterval(loop, 16);
    return () => clearInterval(timer);
  }, []);

  const seat = useMemo(() => {
    if (!snapshot) return null;
    if (snapshot.seats["1"]?.id === localId) return 1;
    if (snapshot.seats["2"]?.id === localId) return 2;
    return null;
  }, [snapshot, localId]);

  const ready = Boolean(snapshot && seat !== null && snapshot.seats[seat]?.ready);

  const isSpectator = Boolean(
    snapshot &&
      seat === null &&
      (snapshot.phase === "lobby" ||
        snapshot.phase === "countdown" ||
        snapshot.phase === "playing" ||
        snapshot.phase === "paused" ||
        snapshot.phase === "finished"),
  );

  return {
    mode,
    status: localId ? status : "idle",
    state: snapshot,
    stateRef,
    roster,
    localId,
    isOwner,
    isGuest,
    ready,
    isSpectator,
    dispatch,
    resync,
    startSolo,
    exitSolo,
    error,
  };
}