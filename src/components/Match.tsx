import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { GROUND_H, GROUND_Y, H, W } from "../utils/flap";
import { drawAnt, drawCloud, drawPipe } from "../utils/draw";
import type { AntFlapSession } from "../hooks/useAntFlapSession";
import type { MatchState } from "../utils/match";

const CLOUDS = [
  { x: 80, y: 120, s: 1 },
  { x: 300, y: 90, s: 0.8 },
  { x: 380, y: 170, s: 0.65 },
];

const REASON_LABELS: Record<string, string> = {
  target: "First to 15 pipes!",
  "both-crashed": "Both ants crashed.",
  time: "Time's up!",
  "player-left": "A player left the match.",
  "host-lost": "The host lost the connection.",
};

function drawMatch(
  ctx: CanvasRenderingContext2D,
  state: MatchState,
  frames: number,
  localId: string | null,
): void {
  ctx.save();

  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#7ec8e3");
  sky.addColorStop(0.6, "#bde4f4");
  sky.addColorStop(1, "#e8f7d4");
  ctx.fillStyle = sky;
  ctx.fillRect(-20, -20, W + 40, H + 40);

  ctx.fillStyle = "rgba(130, 170, 120, .45)";
  ctx.beginPath();
  ctx.moveTo(0, GROUND_Y);
  ctx.quadraticCurveTo(80, GROUND_Y - 120, 170, GROUND_Y);
  ctx.quadraticCurveTo(260, GROUND_Y - 160, 360, GROUND_Y);
  ctx.lineTo(W, GROUND_Y);
  ctx.closePath();
  ctx.fill();

  for (const cloud of CLOUDS) drawCloud(ctx, cloud.x, cloud.y, cloud.s);

  for (const pipe of state.pipes) drawPipe(ctx, pipe);

  ctx.fillStyle = "#8a6d3b";
  ctx.fillRect(-20, GROUND_Y, W + 40, GROUND_H + 20);
  ctx.fillStyle = "#7cb342";
  ctx.fillRect(-20, GROUND_Y, W + 40, 12);
  ctx.fillStyle = "#689f38";
  for (let g = -40; g < W + 40; g += 40) {
    ctx.beginPath();
    ctx.moveTo(g, GROUND_Y + 12);
    ctx.lineTo(g + 20, GROUND_Y + 12);
    ctx.lineTo(g + 10, GROUND_Y + 2);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = "#755a30";
  for (let d = 0; d < W + 40; d += 26) {
    ctx.fillRect(d, GROUND_Y + 30, 14, 4);
  }

  for (const seat of [state.seats["1"], state.seats["2"]]) {
    if (!seat) continue;

    drawAnt(
      ctx,
      seat.ant,
      frames,
      state.phase === "playing" ? "playing" : "ready",
    );

    if (seat.id === localId) {
      ctx.strokeStyle = "rgba(255, 215, 110, .9)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(seat.ant.x, seat.ant.y, 24, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  ctx.restore();
}

export default function Match({
  session,
  onFlap,
  onRematch,
  onBackToLobby,
  onResync,
}: {
  session: AntFlapSession;
  onFlap: () => void;
  onRematch: () => void;
  onBackToLobby: () => void;
  onResync: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const state = session.state;
  const localId = session.localId;

  const seat = state
    ? state.seats["1"]?.id === localId
      ? 1
      : state.seats["2"]?.id === localId
        ? 2
        : null
    : null;

  const canFlap = state?.phase === "playing" && seat !== null && !session.isSpectator;
  const timeLeft = state
    ? Math.max(0, Math.ceil((state.timeLimitMs - state.elapsedMs) / 1000))
    : 0;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const fit = () => {
      const dpr = window.devicePixelRatio || 1;
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    fit();
    window.addEventListener("resize", fit);

    let raf = 0;
    const loop = () => {
      const current = session.stateRef.current;
      if (current) drawMatch(ctx, current, performance.now() / 1000, localId);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", fit);
    };
  }, [session.stateRef, localId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "Space" && event.code !== "ArrowUp") return;
      if (!canFlap) return;
      event.preventDefault();
      onFlap();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canFlap, onFlap]);

  const handlePointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button")) return;
    if (!canFlap) return;
    onFlap();
  };

  const phaseLabel =
    state?.phase === "countdown"
      ? "GET READY"
      : state?.phase === "paused"
        ? "PAUSED"
        : state?.phase === "finished"
          ? "FINISHED"
          : "PLAYING";

  const result = state?.result ?? null;
  const localWon = result?.winner !== undefined && result.winner === seat;
  const medal = result?.winner === "draw" ? "🤝" : localWon ? "🏆" : "🐜";

  return (
    <div className="wrap" onPointerDown={handlePointer}>
      <canvas ref={canvasRef} width={W} height={H} />

      <div className="match-hud">
        <div className={`match-score${seat === 1 ? " active" : ""}`}>
          P1 {state?.seats["1"]?.score ?? 0}
        </div>
        <div className="match-phase">
          {phaseLabel} · {timeLeft}s
        </div>
        <div className={`match-score${seat === 2 ? " active" : ""}`}>
          P2 {state?.seats["2"]?.score ?? 0}
        </div>
      </div>

      {session.isSpectator && (
        <div className="banner spectator-banner">Spectator — watching the match</div>
      )}

      {(session.status === "host-lost" || session.error) && (
        <div className="banner error-banner">
          {session.status === "host-lost" ? "Host lost." : session.error}{" "}
          <button type="button" onClick={onResync}>
            RETRY
          </button>
        </div>
      )}

      {state?.phase === "countdown" && (
        <div className="overlay">
          <div className="title">GET READY</div>
          <div className="tip">
            First to {state.targetScore} pipes wins. 60 s cap.
          </div>
        </div>
      )}

      {state?.phase === "paused" && (
        <div className="overlay">
          <div className="title">PAUSED</div>
          <div className="tip">
            {session.isOwner
              ? "Resuming when you return."
              : "Waiting for the host to resume."}
          </div>
        </div>
      )}

      {state?.phase === "finished" && result && (
        <div className="overlay">
          <div className="medal">{medal}</div>
          <div className="score-final">
            {state.seats["1"]?.score ?? 0} — {state.seats["2"]?.score ?? 0}
          </div>
          <div className="tip">{REASON_LABELS[result.reason] ?? "Match over."}</div>
          {session.isOwner ? (
            <div className="btn-row">
              <button className="btn-primary" type="button" onClick={onRematch}>
                REMATCH
              </button>
              <button className="btn-ghost" type="button" onClick={onBackToLobby}>
                BACK TO LOBBY
              </button>
            </div>
          ) : (
            <div className="tip">Waiting for the host…</div>
          )}
        </div>
      )}
    </div>
  );
}