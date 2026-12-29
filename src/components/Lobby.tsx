import type { AntFlapSession } from "../hooks/useAntFlapSession";

export default function Lobby({ session }: { session: AntFlapSession }) {
  const state = session.state;
  const localId = session.localId;

  const seat = state
    ? state.seats["1"]?.id === localId
      ? 1
      : state.seats["2"]?.id === localId
        ? 2
        : null
    : null;

  const bothReady = Boolean(state?.seats["1"]?.ready && state?.seats["2"]?.ready);
  const canStart = Boolean(session.isOwner && state?.phase === "lobby" && bothReady);
  const canJoin = Boolean(
    state?.phase === "lobby" && state.seats["2"] === null && seat === null,
  );

  const startReason = !state
    ? "Waiting for the host…"
    : !state.seats["1"]
      ? "Waiting for the host."
      : !state.seats["2"]
        ? "Waiting for a player to join seat 2."
        : !state.seats["1"].ready
          ? "Player 1 is not ready."
          : !state.seats["2"].ready
            ? "Player 2 is not ready."
            : "Both players ready — the host can start.";

  const rows = state
    ? [...session.roster].sort((a, b) => {
        const seatOf = (p: (typeof session.roster)[number]) =>
          state.seats["1"]?.id === p.id
            ? 1
            : state.seats["2"]?.id === p.id
              ? 2
              : 3;
        return seatOf(a) - seatOf(b);
      })
    : session.roster;

  return (
    <div className="wrap lobby-wrap">
      <div className="lobby">
        <div className="ant-big">🐜</div>
        <div className="title">
          <span>ANT FLAP</span>
          <span className="en">MULTIPLAYER LOBBY</span>
        </div>

        {session.status === "host-lost" && (
          <div className="banner error-banner">
            Connection lost.{" "}
            <button type="button" onClick={session.resync}>
              RETRY
            </button>
          </div>
        )}

        {session.status === "connecting" || session.status === "syncing" ? (
          <div className="banner">
            {session.status === "syncing"
              ? "Waiting for the host…"
              : "Connecting to the room…"}
          </div>
        ) : null}

        <div className="roster">
          {rows.map((p) => {
            const rowSeat = state
              ? state.seats["1"]?.id === p.id
                ? 1
                : state.seats["2"]?.id === p.id
                  ? 2
                  : null
              : null;

            return (
              <div className={`roster-row${p.isSelf ? " self" : ""}`} key={p.id}>
                <span className="roster-name">
                  {p.id}
                  {p.isSelf ? " (you)" : ""}
                </span>
                <span className="roster-seat">
                  {rowSeat
                    ? `Seat ${rowSeat}`
                    : p.role === "OWNER"
                      ? "Host"
                      : "Spectator"}
                </span>
                <span className="roster-ready">
                  {rowSeat
                    ? state?.seats[rowSeat]?.ready
                      ? "Ready"
                      : "Not ready"
                    : "—"}
                </span>
              </div>
            );
          })}
        </div>

        <div className="btn-row">
          {seat !== null && state?.phase === "lobby" ? (
            <button
              className="btn-primary"
              type="button"
              onClick={() => session.dispatch({ type: "SET_READY", ready: !session.ready })}
            >
              {session.ready ? "NOT READY" : "READY"}
            </button>
          ) : canJoin ? (
            <button
              className="btn-primary"
              type="button"
              onClick={() => session.dispatch({ type: "JOIN_SEAT", seat: 2 })}
            >
              JOIN SEAT 2
            </button>
          ) : null}

          {session.isOwner && state?.phase === "lobby" ? (
            <button
              className="btn-primary"
              type="button"
              disabled={!canStart}
              onClick={() => session.dispatch({ type: "START" })}
              title={startReason}
            >
              START
            </button>
          ) : null}

          <button className="btn-ghost" type="button" onClick={session.startSolo}>
            PLAY SOLO
          </button>
        </div>

        <div className="tip">{startReason}</div>
        <div className="tip small">
          {session.isOwner
            ? "You own the match."
            : "You are playing on the host's board."}
        </div>
      </div>
    </div>
  );
}