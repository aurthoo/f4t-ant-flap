import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useGameStore } from "../store/gameStore";
import { sfx } from "../utils/audio";
import { drawAnt, drawCloud, drawPipe } from "../utils/draw";
import {
  GROUND_H,
  GROUND_Y,
  H,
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