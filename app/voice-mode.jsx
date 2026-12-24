"use client";
import { useEffect, useRef, useState } from "react";
import { AudioLines, Keyboard, Mic, MicOff, PhoneOff, X } from "lucide-react";
import { createVoiceSession } from "./voice";
import "./voice.css";

const labels = {
  starting: "Connecting mic…",
  listening: "Listening…",
  thinking: "Thinking…",
  speaking: "Speaking…",
  paused: "Paused",
  unavailable: "Voice unavailable",
};
export default function VoiceMode({ send, close, busy, cart }) {
  const dialog = useRef(null),
    session = useRef(null),
    latest = useRef({ send, close });
  const [state, set] = useState({
    phase: "starting",
    heard: "",
    reply: "",
    error: "",
  });
  useEffect(() => {
    latest.current = { send, close };
  }, [send, close]);
  useEffect(() => {
    const shell = dialog.current;
    shell.showModal();
    window.speechSynthesis?.cancel();
    const controller = createVoiceSession(
      window,
      (patch) => set((old) => ({ ...old, ...patch })),
      (text, id) => latest.current.send(text, text, id),
      () => latest.current.close(),
    );
    session.current = controller;
    const hide = () => {
      if (document.hidden) {
        controller.finish();
        latest.current.close();
      }
    };
    document.addEventListener("visibilitychange", hide);
    const start = setTimeout(() => {
      if (!document.hidden) controller.listen();
      else hide();
    }, 0);
    return () => {
      clearTimeout(start);
      document.removeEventListener("visibilitychange", hide);
      controller.finish();
      shell.close();
    };
  }, []);
  function leave(type = false) {
    session.current?.finish();
    close(type);
  }
  const { phase, heard, reply, error } = state;
  const paused = phase === "paused";
  return (
    <dialog
      className="voiceDialog"
      ref={dialog}
      aria-labelledby="voiceHeading"
      data-phase={phase}
      onCancel={(e) => {
        e.preventDefault();
        leave();
      }}
    >
      <div className="voiceTop">
        <span>
          <AudioLines />
          Genie voice
        </span>
        <button aria-label="Close voice mode" onClick={() => leave()}>
          <X />
        </button>
      </div>
      <div className="voiceOrb" aria-hidden="true">
        <div>
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <span key={i} style={{ "--n": i }} />
          ))}
        </div>
      </div>
      <h2 id="voiceHeading" role="status">
        {labels[phase]}
      </h2>
      <div className="captions">
        {heard && <div className="heard">“{heard}”</div>}
        {reply && <div className="spoken">{reply}</div>}
        {error && <p role="alert">{error}</p>}
        {!heard && !reply && !error && (
          <p>
            Try “Find a dosa under 300 rupees”
            <br />
            or “What’s in my cart?”
          </p>
        )}
      </div>
      {cart?.items.length > 0 && (
        <div className="voiceTotal">
          {cart.restaurant_name} · ₹{cart.total}
        </div>
      )}
      <div className="voiceControls">
        <button onClick={() => leave(true)}>
          <Keyboard />
          Type
        </button>
        {phase !== "unavailable" && (
          <button
            className="pauseVoice"
            disabled={busy || phase === "thinking"}
            onClick={() =>
              paused || phase === "speaking"
                ? session.current.listen()
                : session.current.pause()
            }
          >
            {paused || phase === "speaking" ? <Mic /> : <MicOff />}
            {paused ? "Resume" : phase === "speaking" ? "Interrupt" : "Pause"}
          </button>
        )}
        <button className="hangup" onClick={() => leave()}>
          <PhoneOff />
          End
        </button>
      </div>
      <small>
        English (India) · Say “stop listening” to end.
        <br />
        Your browser may process speech online.
      </small>
    </dialog>
  );
}
