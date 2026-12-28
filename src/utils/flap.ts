/**
 * Ant Flap — pure game logic (no DOM, no rendering).
 *
 * Ported from the original ant-flap/index.html: a flappy-style game where the
 * ant flaps through gaps in tree branches. Everything here is deterministic
 * given the same input and Math.random() seam, so it can be unit tested.
 */

export const W = 420;
export const H = 640;
export const GROUND_H = 72;
export const GROUND_Y = H - GROUND_H;

export const PIPE_W = 68;
export const GAP_INIT = 165;
export const GAP_MIN = 122;
export const SPAWN_MARGIN = 70;

export const GRAVITY = 0.42;
export const FLAP_V = -7.8;
export const MAX_V = 11;
export const SPEED_START = 2.5;
export const SPEED_MAX = 4.6;
export const SPAWN_INTERVAL = 235;
export const ANT_R = 15;

export type FlapPhase = "ready" | "playing" | "dying" | "over";

export interface FlapAnt {
  x: number;
  y: number;
  vy: number;
  r: number;
  rot: number;
  wing: number;
}

export interface Pipe {
  x: number;
  gapY: number;
  gap: number;
  passed: boolean;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  size: number;
}

export interface Cloud {
  x: number;
  y: number;
  s: number;
}

export interface FlapWorld {
  ant: FlapAnt;
  pipes: Pipe[];
  particles: Particle[];
  clouds: Cloud[];
  score: number;
  groundOffset: number;
  frames: number;
  spawnTimer: number;
  speed: number;
  shake: number;
}

export interface FlapResult {
  /** Pipes passed this frame (usually 0 or 1). */
  gained: number;
  /** The ant hit a branch or the ground this frame. */
  died: boolean;
  /** The ant landed after falling — show the game-over overlay next frame. */
  gameOver: boolean;
}

export const ANT_SPAWN_X = W * 0.3;
export const ANT_SPAWN_Y = H * 0.42;

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function currentGap(score: number): number {
  return Math.max(GAP_MIN, GAP_INIT - score * 1.2);
}

export function medalForScore(score: number): string {
  if (score >= 30) return "👑";
  if (score >= 20) return "🥇";
  if (score >= 10) return "🥈";
  if (score >= 5) return "🥉";
  return "🐛";
}

export function shareText(score: number, url: string): string {
  return `Ant Flap — ${score} pts\n${url}`;
}

export function circleRectHit(
  cx: number,
  cy: number,
  r: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
): boolean {
  const nx = clamp(cx, rx, rx + rw);
  const ny = clamp(cy, ry, ry + rh);
  const dx = cx - nx;
  const dy = cy - ny;
  return dx * dx + dy * dy < r * r;
}

export function createFlapWorld(): FlapWorld {
  return {
    ant: {
      x: ANT_SPAWN_X,
      y: ANT_SPAWN_Y,
      vy: 0,
      r: ANT_R,
      rot: 0,
      wing: 0,
    },
    pipes: [],
    particles: [],
    clouds: [
      { x: 60, y: 90, s: 1.1 },
      { x: 250, y: 150, s: 0.8 },
      { x: 400, y: 60, s: 1.3 },
    ],
    score: 0,
    groundOffset: 0,
    frames: 0,
    spawnTimer: 0,
    speed: SPEED_START,
    shake: 0,
  };
}

/** Fresh world that is already in flight (used by START / PLAY AGAIN). */
export function startFlapRun(): FlapWorld {
  const world = createFlapWorld();
  world.ant.vy = FLAP_V;
  world.ant.wing = 1;
  return world;
}

function spawnPipe(world: FlapWorld): void {
  const gap = currentGap(world.score);
  const gapY =
    SPAWN_MARGIN + Math.random() * (GROUND_Y - gap - SPAWN_MARGIN * 2);
  world.pipes.push({ x: W + 20, gapY, gap, passed: false });
}

/** Apply a flap: reset vertical velocity and puff particles behind the ant. */
export function flapAnt(world: FlapWorld): void {
  world.ant.vy = FLAP_V;
  world.ant.wing = 1;
  for (let i = 0; i < 4; i++) {
    world.particles.push({
      x: world.ant.x - 12,
      y: world.ant.y + 8,
      vx: -1.5 - Math.random() * 1.5,
      vy: 1 + Math.random() * 2,
      life: 1,
      size: 2 + Math.random() * 2,
    });
  }
}

export function updateFlap(
  world: FlapWorld,
  dt: number,
  phase: FlapPhase,
): FlapResult {
  const result: FlapResult = { gained: 0, died: false, gameOver: false };

  world.frames++;

  // Clouds drift in every phase so the ready screen feels alive.
  for (const cloud of world.clouds) {
    cloud.x -= 0.25 * dt * cloud.s;
    if (cloud.x < -80) {
      cloud.x = W + 80;
      cloud.y = 40 + Math.random() * 160;
    }
  }

  if (phase === "ready") {
    world.ant.y = ANT_SPAWN_Y + Math.sin(world.frames / 26) * 8;
    world.groundOffset = (world.groundOffset + world.speed * dt) % 40;
    return result;
  }

  if (phase === "playing" || phase === "dying") {
    world.ant.vy = Math.min(world.ant.vy + GRAVITY * dt, MAX_V);
    world.ant.y += world.ant.vy * dt;
    world.ant.rot = clamp(world.ant.vy * 0.06, -0.45, 0.9);
    world.ant.wing = Math.max(0, world.ant.wing - 0.12 * dt);
  }

  if (phase === "playing") {
    world.speed = Math.min(SPEED_MAX, SPEED_START + world.score * 0.03);

    // Ceiling: slide along it instead of dying.
    if (world.ant.y < world.ant.r) {
      world.ant.y = world.ant.r;
      world.ant.vy = Math.max(world.ant.vy, 0);
    }

    world.spawnTimer -= world.speed * dt;
    if (world.spawnTimer <= 0 || world.pipes.length === 0) {
      spawnPipe(world);
      world.spawnTimer = SPAWN_INTERVAL;
    }

    for (let i = world.pipes.length - 1; i >= 0; i--) {
      const pipe = world.pipes[i];
      pipe.x -= world.speed * dt;

      if (!pipe.passed && pipe.x + PIPE_W < world.ant.x - world.ant.r) {
        pipe.passed = true;
        world.score++;
        result.gained++;
      }

      if (pipe.x + PIPE_W < -10) world.pipes.splice(i, 1);

      const hitTop = circleRectHit(
        world.ant.x,
        world.ant.y,
        world.ant.r,
        pipe.x,
        0,
        PIPE_W,
        pipe.gapY,
      );
      const hitBottom = circleRectHit(
        world.ant.x,
        world.ant.y,
        world.ant.r,
        pipe.x,
        pipe.gapY + pipe.gap,
        PIPE_W,
        GROUND_Y - pipe.gapY - pipe.gap,
      );

      if (hitTop || hitBottom) {
        result.died = true;
        world.shake = 14;
        break;
      }
    }

    if (world.ant.y + world.ant.r >= GROUND_Y) {
      world.ant.y = GROUND_Y - world.ant.r;
      result.died = true;
      world.shake = 14;
    }

    world.groundOffset = (world.groundOffset + world.speed * dt) % 40;
  }

  if (phase === "dying") {
    if (world.ant.y + world.ant.r >= GROUND_Y) {
      world.ant.y = GROUND_Y - world.ant.r;
      result.gameOver = true;
    }
    world.shake = Math.max(0, world.shake - dt);
  }

  for (let j = world.particles.length - 1; j >= 0; j--) {
    const particle = world.particles[j];
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.life -= 0.05 * dt;
    if (particle.life <= 0) world.particles.splice(j, 1);
  }

  return result;
}