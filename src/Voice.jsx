import { useEffect, useRef, useState } from "react";
import { Mic, Send, X } from "lucide-react";
import { route } from "./live";

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const blocked =
  "Microphone access is blocked. Allow it in site and device settings, then reload. In an in-app browser, open this page in Chrome or Safari.";
const missing =
  "No working microphone found. Connect a mic or choose another input.";
const errors = {
  NotAllowedError: blocked,
  SecurityError: blocked,
  "not-allowed": blocked,
  NotFoundError: missing,
  "audio-capture": missing,
  NotReadableError: "Microphone is busy. Close other apps using it and retry.",
  "no-speech": "No speech detected. Check your mute switch and try again.",
  "service-not-allowed":
    "This browser disabled speech recognition. Try keyboard dictation.",
  network: "Speech recognition could not connect. Try keyboard dictation.",
};
function release(session) {
  clearTimeout(session.timeout);
  session.controller.abort();
  session.stream?.getTracks().forEach((track) => track.stop());
  session.recognition?.abort();
}

export function Voice({ online, busy, providers, onText, onActive }) {
  const current = useRef(null);
  const [phase, setPhase] = useState("");
  const [error, report] = useState("");
  const supported =
    providers?.includes("Groq") &&
    navigator.mediaDevices?.getUserMedia &&
    window.MediaRecorder;
  const labels = {
    starting: "Allow microphone access…",
    recording: "Recording…",
    ready: "Clip ready",
    sending: "Transcribing…",
    listening: "Listening…",
  };

  function finish(s, message = "") {
    if (!s || current.current !== s) return;
    current.current = null;
    release(s);
    setPhase("");
    onActive(false);
    report(message);
  }
  useEffect(() => {
    function cancel() {
      if (current.current) finish(current.current);
    }
    window.addEventListener("pagehide", cancel);
    return () => {
      window.removeEventListener("pagehide", cancel);
      const s = current.current;
      current.current = null;
      if (s) release(s);
    };
  }, []);
  useEffect(() => {
    if (busy) report("");
  }, [busy]);
  useEffect(() => {
    if (!online && current.current)
      finish(current.current, "Connection lost. Please try again when online.");
  }, [online]);

  async function send(s) {
    if (s.sending || current.current !== s) return;
    s.sending = true;
    setPhase("sending");
    try {
      const clip = await s.clip;
      if (current.current !== s) return;
      if (clip.size < 512 || clip.size > 512 * 1024)
        return finish(s, "Try a short, clear question of a few seconds.");
      const res = await fetch(route + "voice", {
        method: "POST",
        body: clip,
        signal: AbortSignal.any([
          s.controller.signal,
          AbortSignal.timeout(12000),
        ]),
      });
      const data = await res.json();
      if (current.current !== s) return;
      if (!res.ok)
        return finish(
          s,
          data.error || "Unable to transcribe. Try typing instead.",
        );
      finish(s);
      onText(data.text);
    } catch {
      finish(
        s,
        "Could not send the recording. Check your connection and try again.",
      );
    }
  }

  async function start() {
    if (current.current) return;
    report("");
    const s = (current.current = { controller: new AbortController() });
    onActive(true);
    setPhase("starting");
    try {
      if (!supported) {
        if (!Recognition)
          return finish(
            s,
            "Voice input is unavailable here. Open in Chrome or use keyboard dictation.",
          );
        const v = (s.recognition = new Recognition());
        v.lang = "en-IN";
        v.onstart = () => {
          if (current.current === s) setPhase("listening");
        };
        v.onresult = (e) => {
          if (current.current !== s) return;
          const q = e.results[0]?.[0]?.transcript?.trim();
          if (!q) return finish(s, errors["no-speech"]);
          finish(s);
          onText(q);
        };
        v.onerror = (e) =>
          finish(
            s,
            errors[e.error] ||
              "Speech recognition failed. Try keyboard dictation.",
          );
        v.onend = () => finish(s, errors["no-speech"]);
        s.timeout = setTimeout(() => finish(s, errors["no-speech"]), 15000);
        v.start();
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (current.current !== s) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      s.stream = stream;
      const mimeType = [
        "audio/webm;codecs=opus",
        "audio/mp4",
        "audio/ogg;codecs=opus",
        "audio/webm",
      ].find((t) => MediaRecorder.isTypeSupported(t));
      if (!mimeType)
        return finish(s, "Unsupported audio format. Try keyboard dictation.");
      const recorder = (s.recorder = new MediaRecorder(stream, {
        mimeType,
        audioBitsPerSecond: 48000,
      }));
      const chunks = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      recorder.onerror = () => finish(s, missing);
      s.clip = new Promise((resolve) => {
        recorder.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          if (current.current === s && !s.sending) setPhase("ready");
          resolve(new Blob(chunks, { type: mimeType.split(";")[0] }));
        };
      });
      recorder.start();
      setPhase("recording");
      s.timeout = setTimeout(() => {
        if (recorder.state === "recording") recorder.stop();
      }, 12000);
    } catch (e) {
      finish(
        s,
        errors[e.name] ||
          "Unable to start recording. Try Chrome or keyboard dictation.",
      );
    }
  }

  if (!phase)
    return (
      <>
        <button
          type="button"
          className="mic"
          disabled={!online || busy}
          aria-label="Ask by voice"
          title="Ask by voice"
          onClick={start}
        >
          <Mic size={19} />
        </button>
        {error && (
          <span className="voice-error" role="alert">
            {error}
          </span>
        )}
      </>
    );
  const canSend = phase === "recording" || phase === "ready";
  return (
    <div className="voice-controls">
      <div className="voice-row">
        <button
          type="button"
          className="mic"
          aria-label="Cancel voice"
          onClick={() => finish(current.current)}
        >
          <X />
        </button>
        <strong role="status">{labels[phase]}</strong>
        {canSend && (
          <button
            type="button"
            className="send"
            aria-label="Send voice question"
            onClick={() => {
              const s = current.current;
              if (s.recorder.state === "recording") s.recorder.stop();
              void send(s);
            }}
          >
            Send <Send size={16} />
          </button>
        )}
      </div>
      {canSend && (
        <small>Up to 12 seconds. Send to Groq for transcription.</small>
      )}
    </div>
  );
}
