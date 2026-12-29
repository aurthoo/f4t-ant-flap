/**
 * Free4Talk bootstrap for Ant Flap multiplayer.
 *
 * A guest does not know the owner's session id, so it asks the owner for a room
 * session over TCP. The owner replies with the same request id and the session
 * id; the guest then opens its guest session and requests a snapshot.
 */

export const BOOTSTRAP_KIND = "ANTFLAP_BOOTSTRAP_V1";

export interface BootstrapRequest {
  kind: typeof BOOTSTRAP_KIND;
  type: "REQUEST";
  requestId: string;
  ownerId: string;
  guestId: string;
}

export interface BootstrapResponse {
  kind: typeof BOOTSTRAP_KIND;
  type: "RESPONSE";
  requestId: string;
  ownerId: string;
  guestId: string;
  sessionId: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function createBootstrapRequest(
  ownerId: string,
  guestId: string,
  requestId: string,
): BootstrapRequest {
  return {
    kind: BOOTSTRAP_KIND,
    type: "REQUEST",
    ownerId,
    guestId,
    requestId,
  };
}

export function createBootstrapResponse(
  requestId: string,
  ownerId: string,
  guestId: string,
  sessionId: string,
): BootstrapResponse {
  return {
    kind: BOOTSTRAP_KIND,
    type: "RESPONSE",
    requestId,
    ownerId,
    guestId,
    sessionId,
  };
}

export function isBootstrapRequest(value: unknown): value is BootstrapRequest {
  if (!isRecord(value)) return false;
  return (
    value.kind === BOOTSTRAP_KIND &&
    value.type === "REQUEST" &&
    isNonEmptyString(value.requestId) &&
    isNonEmptyString(value.ownerId) &&
    isNonEmptyString(value.guestId)
  );
}

export function isBootstrapResponse(value: unknown): value is BootstrapResponse {
  if (!isRecord(value)) return false;
  return (
    value.kind === BOOTSTRAP_KIND &&
    value.type === "RESPONSE" &&
    isNonEmptyString(value.requestId) &&
    isNonEmptyString(value.ownerId) &&
    isNonEmptyString(value.guestId) &&
    isNonEmptyString(value.sessionId)
  );
}