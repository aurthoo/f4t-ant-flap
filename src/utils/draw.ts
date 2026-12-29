import { GROUND_Y, PIPE_W, type FlapPhase } from "./flap";

export function roundRectPath(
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

export function drawCloud(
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

export function drawPipe(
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

export function drawAnt(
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