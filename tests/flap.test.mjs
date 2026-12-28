import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ANT_R,
  FLAP_V,
  GROUND_Y,
  GAP_INIT,
  GAP_MIN,
  H,
  PIPE_W,
  W,
  circleRectHit,
  createFlapWorld,
  currentGap,
  flapAnt,
  medalForScore,
  startFlapRun,
  updateFlap,
} from "../src/utils/flap.ts";

const STEP = 1; // one 60fps frame, matching the normalized dt in the loop

test("creates a ready world at the spawn position", () => {
  const world = createFlapWorld();

  assert.equal(world.score, 0);
  assert.equal(world.pipes.length, 0);
  assert.equal(world.particles.length, 0);
  assert.equal(world.ant.x, W * 0.3);
  assert.equal(world.ant.y, H * 0.42);
  assert.equal(world.ant.r, ANT_R);
  assert.equal(world.ant.vy, 0);
  assert.equal(world.speed, 2.5);
  assert.equal(world.clouds.length, 3);
});

test("flapAnt sets the flap velocity and puffs particles", () => {
  const world = createFlapWorld();

  flapAnt(world);

  assert.equal(world.ant.vy, FLAP_V);
  assert.equal(world.ant.wing, 1);
  assert.equal(world.particles.length, 4);
});

test("startFlapRun returns a fresh world already in flight", () => {
  const world = startFlapRun();

  assert.equal(world.ant.vy, FLAP_V);
  assert.equal(world.score, 0);
  assert.equal(world.pipes.length, 0);
});

test("ready state bobs the ant and spawns nothing", () => {
  const world = createFlapWorld();
  const before = world.ant.y;

  updateFlap(world, STEP, "ready");

  assert.equal(world.pipes.length, 0);
  assert.equal(world.score, 0);
  assert.notEqual(world.ant.y, before);
});

test("passing a pipe increases the score", () => {
  const world = createFlapWorld();
  world.ant.x = 200;
  world.ant.y = 300;
  world.pipes.push({ x: 0, gapY: 300, gap: 200, passed: false });

  const result = updateFlap(world, STEP, "playing");

  assert.equal(result.gained, 1);
  assert.equal(world.score, 1);
  assert.equal(world.pipes[0].passed, true);
});

test("hitting the top of a branch kills the run", () => {
  const world = createFlapWorld();
  world.ant.x = 100;
  world.ant.y = 300;
  world.pipes.push({ x: 90, gapY: 400, gap: 100, passed: false });

  const result = updateFlap(world, STEP, "playing");

  assert.equal(result.died, true);
  assert.equal(world.shake, 14);
});

test("hitting the bottom of a branch kills the run", () => {
  const world = createFlapWorld();
  world.ant.x = 100;
  world.ant.y = 300;
  world.pipes.push({ x: 90, gapY: 100, gap: 100, passed: false });

  const result = updateFlap(world, STEP, "playing");

  assert.equal(result.died, true);
});

test("touching the ground kills the run and stops on the ground", () => {
  const world = createFlapWorld();
  world.ant.y = GROUND_Y - ANT_R + 5;
  world.ant.vy = 0;

  const result = updateFlap(world, STEP, "playing");

  assert.equal(result.died, true);
  assert.equal(world.ant.y, GROUND_Y - ANT_R);
});

test("landing during the falling phase ends the run", () => {
  const world = createFlapWorld();
  world.ant.y = GROUND_Y - ANT_R - 1;
  world.ant.vy = 100;

  const result = updateFlap(world, STEP, "dying");

  assert.equal(result.gameOver, true);
  assert.equal(world.ant.y, GROUND_Y - ANT_R);
});

test("falling while still above the ground keeps going", () => {
  const world = createFlapWorld();
  world.ant.y = 100;
  world.ant.vy = 50;

  const result = updateFlap(world, STEP, "dying");

  assert.equal(result.gameOver, false);
  assert.equal(world.ant.y > 100, true);
});

test("gap narrows with score and floors at GAP_MIN", () => {
  assert.equal(currentGap(0), GAP_INIT);
  assert.equal(currentGap(30), 165 - 30 * 1.2);
  assert.equal(currentGap(1000), GAP_MIN);
});

test("medals follow the score thresholds", () => {
  assert.equal(medalForScore(4), "🐛");
  assert.equal(medalForScore(5), "🥉");
  assert.equal(medalForScore(10), "🥈");
  assert.equal(medalForScore(20), "🥇");
  assert.equal(medalForScore(30), "👑");
});

test("circleRectHit detects overlap but not proximity", () => {
  assert.equal(circleRectHit(0, 0, 10, -5, -5, 10, 10), true);
  assert.equal(circleRectHit(0, 0, 10, 100, 100, 10, 10), false);
  assert.equal(circleRectHit(0, 0, 10, 5, 5, 10, 10), true);
  assert.equal(circleRectHit(0, 0, 10, 20, 0, 10, 10), false);
});