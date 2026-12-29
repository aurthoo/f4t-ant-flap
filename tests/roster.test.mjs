import assert from "node:assert/strict";
import { test } from "node:test";
import { buildRoster, findOwnerId } from "../src/utils/roster.ts";

test("buildRoster synthesizes self when the host roster is remote-only", () => {
  const roster = buildRoster({ id: "me", role: "OWNER" }, [{ id: "p2", role: "GUEST" }]);

  assert.equal(roster.length, 2);
  assert.equal(roster.find((participant) => participant.isSelf)?.id, "me");
  assert.equal(findOwnerId(roster), "me");
});

test("buildRoster does not duplicate self when the roster already includes it", () => {
  const roster = buildRoster(
    { id: "me", role: "OWNER" },
    [
      { id: "me", role: "OWNER" },
      { id: "p2", role: "GUEST" },
    ],
  );

  assert.equal(roster.length, 2);
  assert.equal(roster.filter((participant) => participant.isSelf).length, 1);
});

test("buildRoster works with no ME and still returns the remote roster", () => {
  const roster = buildRoster(null, [
    { id: "owner", role: "OWNER" },
    { id: "guest", role: "GUEST" },
  ]);

  assert.equal(roster.length, 2);
  assert.equal(roster.some((participant) => participant.isSelf), false);
  assert.equal(findOwnerId(roster), "owner");
});

test("findOwnerId returns null when the roster has no owner", () => {
  assert.equal(findOwnerId(buildRoster(null, [{ id: "guest", role: "GUEST" }])), null);
});