import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Radio,
  Trophy,
  Bell,
  BellRing,
  UserRound,
  Target,
  MessagesSquare,
  ChartNoAxesColumn,
  AudioLines,
  Sparkles,
  ChevronRight,
} from "lucide-react";
import { read, save, api, useMatch } from "./live";
import { Hero, Feed, Card, BallFilter } from "./Score";
import { Modal, Auth, Leaders, Chat, Predict, Ask } from "./Panels";
import "@fontsource-variable/manrope";
import "@fontsource/barlow-condensed/600.css";
import "./style.css";

function App() {
  const [account, setAccount] = useState(() => read("account"));
  const [dialog, open] = useState(null);
  const [ranking, rank] = useState(false);
  const [tab, select] = useState("Commentary");
  const [filter, filterBy] = useState("All balls");
  const [picks, setPicks] = useState([]);
  const [notice, notify] = useState("");
  const [enabled, enable] = useState(() => read("alerts") === true);
  const alerts = useRef(enabled);
  const { balls, status, chat, leaderboard, providers } = useMatch(alerts);
  const user = account?.user,
    last = balls.at(-1);
  const online = status === "Live";
  function accountTo(next) {
    save("account", next);
    setAccount(next);
    setPicks([]);
    open(null);
  }
  useEffect(() => {
    const expired = () => {
      accountTo(null);
      open("login");
    };
    window.addEventListener("expired", expired);
    return () => window.removeEventListener("expired", expired);
  }, []);
  useEffect(() => {
    let stopped = false;
    if (user && online)
      api("predictions")
        .then((r) => {
          if (!stopped) setPicks(r.predictions);
        })
        .catch((e) => notify(e.message));
    return () => {
      stopped = true;
    };
  }, [user, online, leaderboard]);
  useEffect(() => {
    if (notice) {
      const id = setTimeout(() => notify(""), 4500);
      return () => clearTimeout(id);
    }
  }, [notice]);
  async function toggle() {
    if (!enabled) {
      if (
        !window.Notification ||
        !navigator.serviceWorker ||
        !(await navigator.serviceWorker.getRegistration())
      )
        return notify(
          "Wicket alerts require the installed service worker and a supported browser.",
        );
      if ((await Notification.requestPermission()) !== "granted")
        return notify("Allow notifications in your browser to get alerts.");
    }
    alerts.current = !enabled;
    save("alerts", !enabled);
    enable(!enabled);
    notify(
      enabled ? "Wicket alerts off" : "Wicket alerts on while this app is open",
    );
  }
  function go(which) {
    rank(which);
    window.scrollTo(0, 0);
  }
  const common = { user, login: () => open("signup"), online };
  return (
    <>
      <header>
        <div className="wrap top">
          <button className="logo" onClick={() => go(false)}>
            <img src="/ball.svg" alt="" />
            Krikbuzz<span>LIVE</span>
          </button>
          <nav>
            <button
              className={!ranking ? "active" : ""}
              onClick={() => go(false)}
            >
              <Radio />
              Match centre
            </button>
            <button
              className={ranking ? "active" : ""}
              onClick={() => go(true)}
            >
              <Trophy />
              Leaderboard
            </button>
          </nav>
          <div className="actions">
            <button
              onClick={toggle}
              aria-pressed={enabled}
              aria-label="Wicket alerts"
              title="Wicket alerts"
            >
              {enabled ? <BellRing color="#235afa" /> : <Bell />}
            </button>
            {user ? (
              <button className="profile" onClick={() => open("profile")}>
                <UserRound />
                {user.name.split(" ")[0]}
              </button>
            ) : (
              <>
                <button className="login" onClick={() => open("login")}>
                  Log in
                </button>
                <button className="primary" onClick={() => open("signup")}>
                  Sign up
                </button>
              </>
            )}
          </div>
        </div>
      </header>
      <main className="wrap">
        <h1 className="sr">India vs Australia live match centre</h1>
        {!last ? (
          <div className="panel blank" role="status">
            {status === "Connecting"
              ? "Loading match…"
              : status === "Live"
                ? "Waiting for the first delivery…"
                : "Match unavailable. Reconnecting…"}
          </div>
        ) : (
          <>
            <Hero balls={balls} status={status} />
            {!online && (
              <div role="status" className="warning">
                {status} · Saved score as of{" "}
                {new Date(last.at).toLocaleTimeString()}
              </div>
            )}
            <div className="layout">
              <div className="mobileTools">
                <button onClick={() => open("predict")}>
                  <Target />
                  Predict
                </button>
                <button onClick={() => open("ask")}>
                  <Sparkles />
                  Ask the match
                </button>
                <button aria-label="Leaderboard" onClick={() => go(!ranking)}>
                  <Trophy />
                  {ranking ? "Live" : "Ranks"}
                </button>
              </div>
              <div className="panel stream">
                {ranking ? (
                  <>
                    <button className="link back" onClick={() => go(false)}>
                      Back to match <ChevronRight size={16} />
                    </button>
                    <Leaders leaders={leaderboard} user={user} />
                  </>
                ) : (
                  <>
                    <div className="tabs">
                      {[
                        ["Commentary", AudioLines],
                        ["Scorecard", ChartNoAxesColumn],
                        ["Fan chat", MessagesSquare],
                      ].map(([t, Icon]) => (
                        <button
                          key={t}
                          onClick={() => select(t)}
                          className={t === tab ? "active" : ""}
                          aria-pressed={t === tab}
                        >
                          <Icon />
                          {t}
                        </button>
                      ))}
                      {tab === "Commentary" && (
                        <BallFilter filter={filter} onChange={filterBy} />
                      )}
                    </div>
                    {tab === "Commentary" ? (
                      <Feed balls={balls} filter={filter} />
                    ) : tab === "Scorecard" ? (
                      <Card balls={balls} />
                    ) : (
                      <Chat chat={chat} {...common} />
                    )}
                  </>
                )}
              </div>
              <aside>
                <Predict
                  {...common}
                  last={last}
                  picks={picks}
                  setPicks={setPicks}
                  leaders={leaderboard}
                />
                <Ask online={online} providers={providers} />
                <button className="panel rankLink" onClick={() => go(!ranking)}>
                  <Trophy />
                  {ranking ? "Return to match" : "View leaderboard"}
                  <ChevronRight />
                </button>
              </aside>
            </div>
          </>
        )}
      </main>
      {notice && (
        <div role="status" className="toast">
          {notice}
        </div>
      )}
      {dialog && (
        <Modal close={() => open(null)}>
          {dialog === "profile" ? (
            <>
              <h2>{user.name}</h2>
              <p>{user.email}</p>
              <button
                className="primary full"
                onClick={() => {
                  api("/api/auth/logout", {}).catch(() => {});
                  accountTo(null);
                }}
              >
                Log out
              </button>
              <h3>Recent predictions</h3>
              {!picks.length
                ? "Your picks will appear here."
                : picks.slice(0, 10).map((p) => (
                    <p key={[p.game, p.innings, p.over].join("-")}>
                      {p.innings === 1 ? "IND" : "AUS"} · Over {p.over} ·{" "}
                      {p.bucket} runs ·{" "}
                      {p.points === null ? "Pending" : p.points + " pts"}
                    </p>
                  ))}
            </>
          ) : dialog === "predict" ? (
            <Predict
              {...common}
              last={last}
              picks={picks}
              setPicks={setPicks}
              leaders={leaderboard}
            />
          ) : dialog === "ask" ? (
            <Ask online={online} providers={providers} />
          ) : (
            <Auth initial={dialog} complete={accountTo} />
          )}
        </Modal>
      )}
    </>
  );
}
createRoot(document.querySelector("#root")).render(<App />);
if (import.meta.env.PROD && navigator.serviceWorker)
  navigator.serviceWorker.register("/sw.js");
