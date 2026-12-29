/**
 * Adapts the app's Free4Talk TCP sender and the free4talk:message event to the
 * session transport. The sender id is the verified event `from`, never a field
 * inside the payload.
 */

import type { SessionTransport } from "../utils/session.ts";

export interface Free4TalkSender {
  sendTcpMessage(to: string, data: unknown): void;
}

export type TransportEventHandler = (event: { from: string; data: unknown }) => void;

export function createFree4TalkTransport(
  api: Free4TalkSender,
  subscribe: (handler: TransportEventHandler) => () => void,
): SessionTransport {
  return {
    send(to, message) {
      api.sendTcpMessage(to, message);
      // The public helper returns void; treat the handoff as sent and let the
      // session's resync/host-timeout detect a real failure.
      return true;
    },
    subscribe,
  };
}