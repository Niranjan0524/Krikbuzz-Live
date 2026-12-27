import { useState, useEffect, useRef } from "react";
import {
  Target,
  Sparkles,
  ArrowRight,
  Send,
  LockKeyhole,
  Trophy,
  Check,
  X,
  MessagesSquare,
} from "lucide-react";
import { buckets, windowFor, names } from "../shared/cricket";
import { api } from "./live";
import { Voice } from "./Voice";

export function Predict({
  last,
  user,
  login,
  picks,
  setPicks,
  leaders,
  online,
}) {
  const target = windowFor(last);
  const [selection, pick] = useState("");
  const [error, report] = useState("");
  const [busy, wait] = useState(false);
  useEffect(() => {
    pick("");
    report("");
  }, [target?.game, target?.over, target?.innings]);
  const saved = picks.find(
    (p) =>
      p.game === target?.game &&
      p.innings === target?.innings &&
      p.over === target?.over,
  );
  const mine = leaders.find((p) => p.id === user?.id);
  async function submit() {
    if (!user) return login();
    if (!selection) return report("Choose a runs range first.");
    wait(true);
    report("");
    try {
      const { prediction } = await api("predictions", {
        ...target,
        bucket: selection,
      });
      setPicks((old) => [
        prediction,
        ...old.filter(
          (p) =>
            p.game !== prediction.game ||
            p.innings !== prediction.innings ||
            p.over !== prediction.over,
        ),
      ]);
    } catch (e) {
      report(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <section className="panel predict">
      <h2>
        <Target />
        Predict the over{" "}
        <small>
          <Trophy size={14} />
          {mine?.points || 0} pts
        </small>
      </h2>
      {!target || last.matchEnd ? (
        <p>Next game opens shortly.</p>
      ) : (
        <>
          <p>
            How many runs in <b>over {target.over}</b>
            {target.innings !== last.innings
              ? " for " + names[target.innings - 1]
              : ""}
            ?
          </p>
          <div className="ranges">
            {buckets.map((x) => (
              <button
                disabled={!!saved || busy}
                key={x}
                aria-pressed={(saved?.bucket || selection) === x}
                onClick={() => {
                  pick(x);
                  report("");
                }}
              >
                {x.replace("-", "–")}
              </button>
            ))}
          </div>
          <button
            className="primary full"
            disabled={!!saved || busy || !online}
            onClick={submit}
          >
            {saved ? (
              <>
                <Check />
                Prediction locked
              </>
            ) : busy ? (
              "Saving…"
            ) : (
              <>
                <LockKeyhole size={16} />
                Lock prediction
              </>
            )}
          </button>
          {error && <div role="alert">{error}</div>}
          <div className="rules">
            Exact <b>+10 pts</b> <span>•</span> Adjacent <b>+3 pts</b>
          </div>
        </>
      )}
    </section>
  );
}
export function Ask({ online, providers }) {
  const [question, edit] = useState("");
  const [answer, show] = useState();
  const [busy, wait] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);
  const [submitted, setSubmitted] = useState("");
  async function ask(q, typed = false) {
    if (!q.trim() || busy || !online) return;
    if (typed) edit("");
    setSubmitted(q.trim());
    wait(true);
    show(null);
    try {
      show(await api("ask", { question: q.trim() }));
    } catch (e) {
      if (typed) edit((next) => next || q);
      show({ answer: e.message });
    } finally {
      wait(false);
    }
  }
  return (
    <section className="panel ask">
      <h2>
        <Sparkles />
        Ask the match{" "}
        <small>{answer?.provider || providers?.[0] || "Local"}</small>
      </h2>
      <p>Get answers from this game’s scorecard.</p>
      <div className="samples">
        {["Top scorer?", "Run rate?", "Last ball?"].map((q) => (
          <button
            disabled={busy || !online || voiceActive}
            key={q}
            onClick={() => ask(q)}
          >
            {q}
          </button>
        ))}
      </div>
      <div role="status">
        {submitted && <strong className="asked">{submitted}</strong>}
        {busy
          ? "Checking the scorecard…"
          : answer && (
              <div className="answer">
                {answer.answer}
                {answer.seq && <small>Through delivery #{answer.seq}</small>}
              </div>
            )}
      </div>
      <form
        className="entry voice-entry"
        onSubmit={(e) => {
          e.preventDefault();
          if (!voiceActive) ask(question, true);
        }}
      >
        {!voiceActive && (
          <input
            aria-label="Question"
            maxLength={300}
            placeholder="Ask a question…"
            value={question}
            onChange={(e) => edit(e.target.value)}
          />
        )}
        <Voice
          online={online}
          busy={busy}
          providers={providers}
          onActive={setVoiceActive}
          onText={ask}
        />
        {!voiceActive && (
          <button className="send" aria-label="Ask" disabled={busy || !online}>
            <ArrowRight size={19} />
          </button>
        )}
      </form>
    </section>
  );
}
export function Chat({ chat, user, login, online }) {
  const [text, edit] = useState(""),
    [error, report] = useState(""),
    [busy, wait] = useState(false);
  const box = useRef();
  useEffect(() => {
    box.current.scrollTop = box.current.scrollHeight;
  }, [chat]);
  async function send(e) {
    e.preventDefault();
    if (!user) return login();
    if (!text.trim()) return;
    wait(true);
    report("");
    try {
      await api("chat", { text });
      edit("");
    } catch (e) {
      report(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <section className="chat">
      <div role="log" ref={box}>
        {chat.length ? (
          chat.map((m) => (
            <article key={m.id}>
              <b>{m.name}</b>
              <time>
                {new Date(m.at).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </time>
              <p>{m.text}</p>
            </article>
          ))
        ) : (
          <div className="blank">
            <MessagesSquare />
            <h3>Start the conversation</h3>Cheer for your team or call the next
            ball.
          </div>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      <form className="entry" onSubmit={send}>
        <input
          aria-label="Chat message"
          placeholder="Message the fans…"
          value={text}
          maxLength={300}
          onChange={(e) => edit(e.target.value)}
        />
        <button
          className="send"
          aria-label="Send message"
          disabled={busy || !online}
        >
          <Send size={17} />
        </button>
      </form>
    </section>
  );
}
export function Leaders({ leaders, user }) {
  return (
    <section className="ranks">
      <h2>
        <Trophy />
        Leaderboard
      </h2>
      <p>All demo games · Top 100 fans</p>
      {leaders.length ? (
        <table>
          <thead>
            <tr>
              <th>Fan</th>
              <th>Played</th>
              <th>Exact</th>
              <th>Points</th>
            </tr>
          </thead>
          <tbody>
            {leaders.map((p, i) => (
              <tr className={p.id === user?.id ? "me" : ""} key={p.id}>
                <td>
                  {i + 1}. {p.name} {p.id === user?.id ? "(you)" : ""}
                </td>
                <td>{p.played}</td>
                <td>{p.correct}</td>
                <td>{p.points}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="blank">Make a prediction to claim the first spot.</p>
      )}
    </section>
  );
}
export function Modal({ close, children }) {
  const ref = useRef();
  useEffect(() => {
    ref.current.showModal();
  }, []);
  return (
    <dialog
      aria-label="Krikbuzz account"
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <section>
        <button className="close" onClick={close} aria-label="Close">
          <X />
        </button>
        {children}
      </section>
    </dialog>
  );
}
export function Auth({ initial, complete }) {
  const [mode, change] = useState(initial),
    [error, report] = useState(""),
    [busy, wait] = useState(false);
  const signup = mode === "signup";
  async function submit(e) {
    e.preventDefault();
    wait(true);
    report("");
    try {
      complete(
        await api(
          "/api/auth/" + mode,
          Object.fromEntries(new FormData(e.target)),
        ),
      );
    } catch (err) {
      report(err.message);
    } finally {
      wait(false);
    }
  }
  return (
    <form className="auth" onSubmit={submit}>
      <h2>{signup ? "Join Krikbuzz" : "Welcome back"}</h2>
      <p>Predict overs, earn points and chat with fans.</p>
      {signup && (
        <label>
          Name
          <input name="name" required maxLength={32} autoComplete="name" />
        </label>
      )}
      <label>
        Email
        <input type="email" name="email" required autoComplete="email" />
      </label>
      <label>
        Password
        <input
          type="password"
          name="password"
          minLength={8}
          maxLength={128}
          placeholder="At least 8 characters"
          autoComplete={signup ? "new-password" : "current-password"}
          required
        />
      </label>
      {error && <div role="alert">{error}</div>}
      <button className="full primary" disabled={busy}>
        {busy ? "Please wait…" : signup ? "Create account" : "Log in"}
      </button>
      <button
        type="button"
        className="link"
        onClick={() => {
          change(signup ? "login" : "signup");
          report("");
        }}
      >
        {signup ? "Already a fan? Log in" : "New here? Create an account"}
      </button>
    </form>
  );
}
