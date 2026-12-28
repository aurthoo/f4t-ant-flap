import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useGameStore } from "../store/gameStore";
import { sfx } from "../utils/audio";
import {
  GROUND_H,
  GROUND_Y,
  H,
  PIPE_W,
  W,
  createFlapWorld,
  flapAnt,
  medalForScore,
  shareText,
  startFlapRun,
  updateFlap,
  type FlapPhase,
  type FlapWorld,
} from "../utils/flap";

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawCloud(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
): void {
  ctx.fillStyle = "rgba(255,255,255,.85)";
  ctx.beginPath();
  ctx.ellipse(x, y, 34 * s, 16 * s, 0, 0, Math.PI * 2);
  ctx.ellipse(x - 24 * s, y + 6 * s, 22 * s, 12 * s, 0, 0, Math.PI * 2);
  ctx.ellipse(x + 26 * s, y + 5 * s, 24 * s, 13 * s, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawPipe(
  ctx: CanvasRenderingContext2D,
  pipe: { x: number; gapY: number; gap: number },
): void {
  const trunkGrad = ctx.createLinearGradient(pipe.x, 0, pipe.x + PIPE_W, 0);
  trunkGrad.addColorStop(0, "#6d8f3a");
  trunkGrad.addColorStop(0.35, "#8fb84e");
  trunkGrad.addColorStop(1, "#55742c");

  const trunk = (x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = trunkGrad;
    roundRectPath(ctx, x, y, w, h, 8);
    ctx.fill();
    ctx.strokeStyle = "#3e5a1e";
    ctx.lineWidth = 3;
    ctx.stroke();
  };

  trunk(pipe.x, -10, PIPE_W, pipe.gapY + 10);
  trunk(pipe.x, pipe.gapY + pipe.gap, PIPE_W, GROUND_Y - pipe.gapY - pipe.gap + 10);

  // Cut ends (tree rings).
  ctx.fillStyle = "#c9a86a";
  roundRectPath(ctx, pipe.x + 6, pipe.gapY - 16, PIPE_W - 12, 16, 4);
  ctx.fill();
  roundRectPath(ctx, pipe.x + 6, pipe.gapY + pipe.gap, PIPE_W - 12, 16, 4);
  ctx.fill();
  ctx.strokeStyle = "#8a6d3b";
  ctx.lineWidth = 2;
  ctx.strokeRect(pipe.x + 6, pipe.gapY - 16, PIPE_W - 12, 16);
  ctx.strokeRect(pipe.x + 6, pipe.gapY + pipe.gap, PIPE_W - 12, 16);
}

function drawAnt(
  ctx: CanvasRenderingContext2D,
  ant: { x: number; y: number; rot: number; wing: number },
  frames: number,
  phase: FlapPhase,
): void {
  ctx.save();
  ctx.translate(ant.x, ant.y);
  ctx.rotate(ant.rot);

  // Wing (flapping).
  const wingAngle =
    -0.6 - ant.wing * 0.9 + (phase === "playing" ? Math.sin(frames / 2) * 0.25 : 0);
  ctx.save();
  ctx.translate(-4, -8);
  ctx.rotate(wingAngle);
  ctx.fillStyle = "rgba(200, 230, 255, .8)";
  ctx.beginPath();
  ctx.ellipse(0, -10, 6, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(120,160,200,.9)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  // Hand-drawn vector ant (consistent across platforms).
  ctx.fillStyle = "#3a2a1e";
  ctx.beginPath();
  ctx.arc(11, -2, 7, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#3a2a1e";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(13, -8);
  ctx.quadraticCurveTo(18, -16, 23, -14);
  ctx.moveTo(11, -9);
  ctx.quadraticCurveTo(13, -18, 18, -19);
  ctx.stroke();

  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(13, -4, 2.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#111";
  ctx.beginPath();
  ctx.arc(14, -4, 1.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#4a3524";
  ctx.beginPath();
  ctx.ellipse(0, 0, 8, 7, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#5c4228";
  ctx.beginPath();
  ctx.ellipse(-12, 2, 11, 9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#3a2a1e";
  ctx.lineWidth = 2.5;
  for (const s of [-1, 0, 1]) {
    ctx.beginPath();
    ctx.moveTo(-12 + s * 5, -6.5);
    ctx.lineTo(-12 + s * 5, 10.5);
    ctx.stroke();
  }

  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(3, 6);
  ctx.lineTo(8, 12);
  ctx.moveTo(-2, 7);
  ctx.lineTo(-3, 13);
  ctx.moveTo(-8, 7);
  ctx.lineTo(-12, 12);
  ctx.stroke();

  ctx.restore();
}

function drawFlap(
  ctx: CanvasRenderingContext2D,
  world: FlapWorld,
  phase: FlapPhase,
): void {
  ctx.save();
  if (world.shake > 0) {
    ctx.translate(
      (Math.random() - 0.5) * world.shake,
      (Math.random() - 0.5) * world.shake,
    );
  }

  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#7ec8e3");
  sky.addColorStop(0.6, "#bde4f4");
  sky.addColorStop(1, "#e8f7d4");
  ctx.fillStyle = sky;
  ctx.fillRect(-20, -20, W + 40, H + 40);

  // Distant hills.
  ctx.fillStyle = "rgba(130, 170, 120, .45)";
  ctx.beginPath();
  ctx.moveTo(0, GROUND_Y);
  ctx.quadraticCurveTo(80, GROUND_Y - 120, 170, GROUND_Y);
  ctx.quadraticCurveTo(260, GROUND_Y - 160, 360, GROUND_Y);
  ctx.lineTo(W, GROUND_Y);
  ctx.closePath();
  ctx.fill();

  for (const cloud of world.clouds) drawCloud(ctx, cloud.x, cloud.y, cloud.s);
  for (const pipe of world.pipes) drawPipe(ctx, pipe);

  // Ground.
  ctx.fillStyle = "#8a6d3b";
  ctx.fillRect(-20, GROUND_Y, W + 40, GROUND_H + 20);
  ctx.fillStyle = "#7cb342";
  ctx.fillRect(-20, GROUND_Y, W + 40, 12);
  ctx.fillStyle = "#689f38";
  for (let g = -40; g < W + 40; g += 40) {
    ctx.beginPath();
    ctx.moveTo(g + world.groundOffset, GROUND_Y + 12);
    ctx.lineTo(g + world.groundOffset + 20, GROUND_Y + 12);
    ctx.lineTo(g + world.groundOffset + 10, GROUND_Y + 2);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = "#755a30";
  for (let d = 0; d < W + 40; d += 26) {
    ctx.fillRect(d + world.groundOffset * 0.6, GROUND_Y + 30, 14, 4);
  }

  for (const particle of world.particles) {
    ctx.fillStyle = `rgba(255,255,255,${particle.life * 0.8})`;
    ctx.beginPath();
    ctx.arc(particle.x, particle.y, particle.size * particle.life, 0, Math.PI * 2);
    ctx.fill();
  }

  drawAnt(ctx, world.ant, world.frames, phase);
  ctx.restore();
}

export default function AntFlap() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const worldRef = useRef<FlapWorld>(createFlapWorld());
  const phaseRef = useRef<FlapPhase>("ready");
  const bestRef = useRef(0);

  const best = useGameStore((s) => s.best);
  const muted = useGameStore((s) => s.muted);
  const setBest = useGameStore((s) => s.setBest);
  const toggleMuted = useGameStore((s) => s.toggleMuted);

  const [score, setScore] = useState(0);
  const [phase, setPhase] = useState<FlapPhase>("ready");
  const [finalScore, setFinalScore] = useState(0);
  const [newRecord, setNewRecord] = useState(false);
  const [medal, setMedal] = useState("🐛");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    bestRef.current = best;
  }, [best]);

  useEffect(() => {
    sfx.setMuted(muted);
  }, [muted]);

  const beginRun = useCallback(() => {
    worldRef.current = startFlapRun();
    phaseRef.current = "playing";
    setPhase("playing");
    setScore(0);
    setFinalScore(0);
    setNewRecord(false);
    setMedal("🐛");
    setCopied(false);
    sfx.flap();
  }, []);

  const flap = useCallback(() => {
    const world = worldRef.current;
    if (phaseRef.current === "ready") {
      beginRun();
      return;
    }
    if (phaseRef.current !== "playing") return;
    flapAnt(world);
    sfx.flap();
  }, [beginRun]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button")) return;
    flap();
  };

  const handleShare = () => {
    const text = shareText(finalScore, window.location.href);
    const done = () => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    };
    const fallback = () => {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand("copy");
      } catch {
        // Clipboard unavailable — the score is still visible on screen.
      }
      document.body.removeChild(area);
      done();
    };

    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else {
      fallback();
    }
  };

  // Keyboard: SPACE / ArrowUp flaps, and retries from the game-over screen.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "Space" && event.code !== "ArrowUp") return;
      event.preventDefault();
      if (phaseRef.current === "over") {
        beginRun();
        return;
      }
      flap();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [flap, beginRun]);

  // Game loop: all mutable state lives in refs, React only renders HUD/overlays.
  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;

    const fitDpr = () => {
      const dpr = window.devicePixelRatio || 1;
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    fitDpr();
    window.addEventListener("resize", fitDpr);

    let last = performance.now();
    let raf = 0;

    const loop = (time: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min((time - last) / 16.666, 2.5);
      last = time;

      const world = worldRef.current;
      const result = updateFlap(world, dt, phaseRef.current);

      if (result.gained > 0) {
        setScore(world.score);
        sfx.score();
      }
      if (result.died) {
        phaseRef.current = "dying";
        setPhase("dying");
        sfx.hit();
      }
      if (result.gameOver) {
        const isRecord = world.score > bestRef.current;
        if (isRecord) {
          bestRef.current = world.score;
          setBest(world.score);
        }
        setFinalScore(world.score);
        setNewRecord(isRecord);
        setMedal(medalForScore(world.score));
        phaseRef.current = "over";
        setPhase("over");
      }

      drawFlap(ctx, world, phaseRef.current);
    };

    raf = requestAnimationFrame(loop);
    const onVisibility = () => {
      last = performance.now();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", fitDpr);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [setBest]);

  return (
    <div className="wrap" onPointerDown={handlePointerDown}>
      <canvas ref={canvasRef} width={W} height={H} />
      <div className="hud">
        <div className="score-display">{score}</div>
      </div>
      <button
        className="mute-btn"
        type="button"
        title="Toggle sound"
        onClick={(event) => {
          event.stopPropagation();
          toggleMuted();
        }}
      >
        {muted ? "🔇" : "🔊"}
      </button>

      <div className={`overlay${phase === "ready" ? "" : " hidden"}`} id="start-overlay">
        <div className="ant-big">🐜</div>
        <div className="title">
          <span>ANT FLAP</span>
          <span className="en">A TINY FLYING ANT ADVENTURE</span>
        </div>
        <div className="tip">
          Tap the screen or press <b>SPACE</b> to flap
          <br />
          Squeeze through the branches — don&apos;t crash!
        </div>
        <div className="best" id="start-best">{best > 0 ? `Best: ${best}` : "First time!"}</div>
        <div className="btn-row">
          <button className="btn-primary" type="button" id="btn-start" onClick={beginRun}>
            START
          </button>
        </div>
      </div>

      <div className={`overlay${phase === "over" ? "" : " hidden"}`} id="over-overlay">
        <div className="medal" id="medal">{medal}</div>
        <div className="score-final" id="final-score">{finalScore}</div>
        {newRecord && <div className="new-record" id="new-record">🏆 NEW RECORD!</div>}
        <div className="best" id="over-best">Best: {best}</div>
        <div className="btn-row">
          <button className="btn-primary" type="button" id="btn-retry" onClick={beginRun}>
            PLAY AGAIN
          </button>
          <button className="btn-ghost" type="button" onClick={handleShare}>
            {copied ? "Copied!" : "SHARE SCORE"}
          </button>
        </div>
      </div>
    </div>
  );
}