import { useCallback, useEffect, useRef } from "react";
import "./App.css";
import AntFlap from "./components/AntFlap";
import Lobby from "./components/Lobby";
import Match from "./components/Match";
import { useAntFlapSession } from "./hooks/useAntFlapSession";
import {
  useFree4TalkStore,
  type Free4TalkDisplayMode,
  type Free4TalkParticipant,
} from "./store/free4talkStore";
import { useGameStore } from "./store/gameStore";

type Free4TalkEvent<T> = CustomEvent<{ from: string; data: T }>;

function App() {
  const free4TalkRef = useRef<ReturnType<typeof window.Free4Talk> | null>(null);
  const gameBest = useGameStore((s) => s.best);
  const session = useAntFlapSession();

  // Render participant profile helper (defined before useEffect)
  const renderParticipantProfile = (
    participant: Free4TalkParticipant,
    free4Talk: {
      renderName: (
        participantId: string,
        options: { fontSize: string; color: string },
      ) => HTMLIFrameElement;
      renderAvatar: (
        participantId: string,
        options: { width: string; height: string },
      ) => HTMLIFrameElement;
    },
  ) => {
    // Render name iframe
    const nameOptions = { fontSize: "14px", color: "#ffffff" };
    const nameIframe = free4Talk.renderName(participant.id, nameOptions);
    document.body.appendChild(nameIframe);

    // Render avatar iframe
    const avatarOptions = { width: "48px", height: "48px" };
    const avatarIframe = free4Talk.renderAvatar(participant.id, avatarOptions);
    document.body.appendChild(avatarIframe);
  };

  useEffect(() => {
    // Sync game best score to Free4Talk store
    useFree4TalkStore.getState().setMyBestScore(gameBest);
  }, [gameBest]);

  useEffect(() => {
    // Free4Talk integration
    const free4Talk =
      free4TalkRef.current ??
      (free4TalkRef.current = window.Free4Talk() as any); // eslint-disable-line @typescript-eslint/no-explicit-any

    const unregister = () => {
      window.removeEventListener("free4talk:me", onMe);
      window.removeEventListener(
        "free4talk:participant-list",
        onParticipantList,
      );
      window.removeEventListener("free4talk:display-mode", onDisplayMode);
      window.removeEventListener("free4talk:ready", onReady);
      window.removeEventListener("free4talk:message", onMessage);
    };

    const onMe = (event: Event) => {
      const { from, data: me } = (event as Free4TalkEvent<Free4TalkParticipant>)
        .detail;
      useFree4TalkStore.getState().setMe(me);
      console.info("FROM", from, "me", me);
      // Render participant profile after receiving me
      renderParticipantProfile(me!, free4Talk);
    };

    const onParticipantList = (event: Event) => {
      const { from, data: participantList } = (
        event as Free4TalkEvent<Free4TalkParticipant[]>
      ).detail;
      useFree4TalkStore.getState().setParticipantList(participantList);
      console.info("FROM", from, "participantList", participantList);
      // Render participant profiles for all participants
      participantList.forEach((participant) => {
        renderParticipantProfile(participant, free4Talk);
      });
    };

    const onDisplayMode = (event: Event) => {
      const { from, data: displayMode } = (
        event as Free4TalkEvent<Free4TalkDisplayMode>
      ).detail;
      useFree4TalkStore.getState().setDisplayMode(displayMode);
      console.info("FROM", from, "display-mode", displayMode);
    };

    const onReady = (event: Event) => {
      const detail = (event as Free4TalkEvent<unknown>).detail;
      useFree4TalkStore.getState().setReady(true);
      console.info("FREE4TALK READY", detail);
    };

    const onMessage = (event: Event) => {
      const { from, data: message } = (event as Free4TalkEvent<string>).detail;
      console.info("MESSAGE from", from, ":", message);
    };

    window.addEventListener("free4talk:me", onMe);
    window.addEventListener("free4talk:participant-list", onParticipantList);
    window.addEventListener("free4talk:display-mode", onDisplayMode);
    window.addEventListener("free4talk:ready", onReady);
    window.addEventListener("free4talk:message", onMessage);

    // Send ready after a short delay to allow Free4Talk to initialize
    const timeoutId = setTimeout(() => {
      free4Talk.sendReady();
    }, 1000);

    return () => {
      clearTimeout(timeoutId);
      unregister();
    };
  }, []);

  const flap = useCallback(() => session.dispatch({ type: "FLAP" }), [session]);
  const rematch = useCallback(
    () => session.dispatch({ type: "REMATCH" }),
    [session],
  );
  const backToLobby = useCallback(
    () => session.dispatch({ type: "BACK_TO_LOBBY" }),
    [session],
  );

  const multiplayer =
    Boolean(session.localId) && session.mode === "multiplayer";

  return (
    <>
      <main>
        {multiplayer ? (
          session.state ? (
            session.state.phase === "lobby" ? (
              <Lobby session={session} />
            ) : (
              <Match
                session={session}
                onFlap={flap}
                onRematch={rematch}
                onBackToLobby={backToLobby}
                onResync={session.resync}
              />
            )
          ) : (
            <div className="wrap">
              <div className="lobby">
                <div className="title">CONNECTING…</div>
                <div className="tip">
                  Waiting for the host to open the match.
                </div>
              </div>
            </div>
          )
        ) : (
          <div className="solo-shell">
            <AntFlap />
            {session.localId ? (
              <button
                className="solo-back"
                type="button"
                onClick={session.exitSolo}
              >
                BACK TO LOBBY
              </button>
            ) : (
              <p className="standalone-note">
                Multiplayer opens inside a Free4Talk room. You can play solo
                here.
              </p>
            )}
          </div>
        )}
      </main>
      <div className="footer">Made by Aurtho · v1.1.0</div>
    </>
  );
}

export default App;
