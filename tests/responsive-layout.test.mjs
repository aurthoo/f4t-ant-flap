import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(new URL("../src/App.css", import.meta.url), "utf8");
const gameComponent = readFileSync(
  new URL("../src/components/AntFlap.tsx", import.meta.url),
  "utf8",
);

const rule = (selector) => {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(`${escapedSelector}\\s*\\{([^}]*)\\}`));
  assert.ok(match, `Expected a CSS rule for ${selector}`);
  return match[1];
};

test("scales overlay layout with the rendered game canvas", () => {
  assert.match(rule(".wrap"), /container-type:\s*inline-size/);
  assert.match(rule("#root"), /width:\s*100%/);
  assert.match(rule("main"), /width:\s*100%/);
  assert.match(rule(".overlay"), /gap:\s*clamp\([^;]*cqi/);
  assert.match(rule(".overlay"), /padding:\s*clamp\([^;]*cqi/);
  assert.match(rule(".ant-big"), /font-size:\s*clamp\([^;]*cqi/);
  assert.match(rule(".title"), /font-size:\s*clamp\([^;]*cqi/);
  assert.match(rule(".tip"), /font-size:\s*clamp\([^;]*cqi/);
});

test("sizes the wrap to the 420x640 canvas with the source height budget", () => {
  assert.match(
    rule(".wrap"),
    /width:\s*min\(420px, 100%, max\(200px, calc\(\(100svh - 130px\) \* 0\.656\)\)\)/,
  );
});

test("renders the Ant Flap HUD and overlays", () => {
  assert.match(gameComponent, /className="score-display"/);
  assert.match(gameComponent, /ANT FLAP/);
  assert.match(gameComponent, /PLAY AGAIN/);
  assert.match(gameComponent, /SHARE SCORE/);
  assert.doesNotMatch(gameComponent, /ANT JUMP/);
  assert.doesNotMatch(gameComponent, /getElementById/);
  assert.match(gameComponent, /startFlapRun/);
  assert.match(gameComponent, /updateFlap/);
});