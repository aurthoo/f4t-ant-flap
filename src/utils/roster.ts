import type { Free4TalkParticipant } from "../store/free4talkStore.ts";

export interface RosterEntry extends Free4TalkParticipant {
  isSelf: boolean;
}

/**
 * Builds the display roster. Production PARTICIPANT_LIST is remote-only, so self
 * is synthesized from ME. Never treat a missing self entry as a disconnect.
 */
export function buildRoster(
  me: Free4TalkParticipant | null,
  remote: readonly Free4TalkParticipant[],
): RosterEntry[] {
  const byId = new Map<string, Free4TalkParticipant>();

  if (me) byId.set(me.id, me);
  for (const participant of remote) {
    if (!byId.has(participant.id)) byId.set(participant.id, participant);
  }

  return [...byId.values()].map((participant) => ({
    ...participant,
    isSelf: participant.id === me?.id,
  }));
}

export function findOwnerId(roster: readonly RosterEntry[]): string | null {
  return roster.find((participant) => participant.role === "OWNER")?.id ?? null;
}