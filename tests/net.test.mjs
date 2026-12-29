import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createBootstrapRequest,
  createBootstrapResponse,
  isBootstrapRequest,
  isBootstrapResponse,
} from "../src/net/bootstrap.ts";
import { createFree4TalkTransport } from "../src/net/free4talkTransport.ts";

test("bootstrap request and response round-trip through the validators", () => {
  const request = createBootstrapRequest("owner-1", "guest-1", "req-1");
  assert.equal(isBootstrapRequest(request), true);
  assert.equal(isBootstrapResponse(request), false);

  const response = createBootstrapResponse("req-1", "owner-1", "guest-1", "session-1");
  assert.equal(isBootstrapResponse(response), true);
  assert.equal(isBootstrapRequest(response), false);
});

test("bootstrap validators reject malformed or mismatched messages", () => {
  assert.equal(isBootstrapRequest({ kind: "ANTFLAP_BOOTSTRAP_V1", type: "REQUEST" }), false);
  assert.equal(
    isBootstrapRequest({ kind: "OTHER", type: "REQUEST", requestId: "r", ownerId: "o", guestId: "g" }),
    false,
  );
  assert.equal(
    isBootstrapRequest({ kind: "ANTFLAP_BOOTSTRAP_V1", type: "REQUEST", requestId: "", ownerId: "o", guestId: "g" }),
    false,
  );
  assert.equal(isBootstrapResponse(null), false);
  assert.equal(
    isBootstrapResponse({ kind: "ANTFLAP_BOOTSTRAP_V1", type: "RESPONSE", requestId: "r", ownerId: "o", guestId: "g" }),
    false,
  );
});

test("the Free4Talk transport forwards TCP sends and registers session handlers", () => {
  const sent = [];
  const api = {
    sendTcpMessage(to, data) {
      sent.push({ to, data });
      return true;
    },
  };

  const registered = [];
  const transport = createFree4TalkTransport(api, (handler) => {
    registered.push(handler);
    return () => {
      registered.splice(registered.indexOf(handler), 1);
    };
  });

  const seen = [];
  const unsubscribe = transport.subscribe((event) => seen.push(event));

  assert.equal(registered.length, 1);
  assert.equal(typeof unsubscribe, "function");

  registered[0]({ from: "guest", data: { type: "ACTION" } });
  assert.deepEqual(seen, [{ from: "guest", data: { type: "ACTION" } }]);

  assert.equal(transport.send("guest", { a: 1 }), true);
  assert.deepEqual(sent, [{ to: "guest", data: { a: 1 } }]);

  unsubscribe();
  assert.equal(registered.length, 0);
});