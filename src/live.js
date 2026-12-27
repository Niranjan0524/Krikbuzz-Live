import { useEffect, useState } from "react";
export const route = "/api/matches/demo/";
export function read(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}
export function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Private storage unavailable */
  }
}
export async function api(path, body) {
  const token = read("account")?.token;
  const r = await fetch(path.startsWith("/") ? path : route + path, {
    method: body ? "POST" : "GET",
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });
  if (r.status === 204) return;
  const data = await r.json();
  if (!r.ok) {
    if (r.status === 401 && token && !path.startsWith("/api/auth"))
      window.dispatchEvent(new Event("expired"));
    throw Error(data.error || "Please try again.");
  }
  return data;
}
export function useMatch(alerts) {
  const [state, set] = useState(() => ({
    balls: read("score") || [],
    chat: [],
    leaderboard: [],
  }));
  const [status, statusTo] = useState("Connecting");
  useEffect(() => {
    let stopped = false,
      socket,
      timer,
      attempt = 0;
    let balls = read("score") || [];
    function update(newBalls) {
      balls = newBalls;
      save("score", balls);
      set((s) => ({ ...s, balls: newBalls }));
    }
    function retry() {
      if (stopped) return;
      statusTo(navigator.onLine ? "Reconnecting" : "Offline");
      clearTimeout(timer);
      timer = setTimeout(connect, Math.min(8000, 700 * 2 ** attempt++));
    }
    async function connect() {
      if (stopped) return;
      try {
        const data = await api("state");
        if (stopped) return;
        const latest = data.balls.at(-1);
        if (
          !balls.length ||
          !latest ||
          latest.seq < balls.at(-1).seq ||
          latest.game !== balls.at(-1).game ||
          attempt === 0
        ) {
          balls = data.balls;
          save("score", balls);
        } else {
          const cursor = balls.at(-1).seq;
          balls = data.balls.filter((b) => b.seq <= cursor);
        }
        set({ ...data, balls });
        const ws = (socket = new WebSocket(
          (location.protocol === "https:" ? "wss://" : "ws://") +
            location.host +
            "/ws?matchId=demo&since=" +
            (balls.at(-1)?.seq || 0),
        ));
        ws.onopen = () => {
          statusTo("Live");
          attempt = 0;
        };
        ws.onclose = retry;
        ws.onmessage = (e) => {
          if (stopped || ws !== socket) return;
          const msg = JSON.parse(e.data);
          if (msg.type === "ball") {
            const last = balls.at(-1);
            if (last && msg.seq <= last.seq) return;
            if (last && msg.seq !== last.seq + 1) {
              ws.close();
              return;
            }
            update(last?.game === msg.game ? [...balls, msg] : [msg]);
            if (
              msg.wicket &&
              alerts.current &&
              Date.now() - msg.at < 5000 &&
              Notification.permission === "granted"
            )
              navigator.serviceWorker
                ?.getRegistration()
                .then((reg) =>
                  reg?.showNotification("Wicket! " + msg.batter + " is out", {
                    body: msg.commentary,
                    icon: "/icon-192.png",
                    tag: "ball-" + msg.seq,
                  }),
                );
          }
          if (msg.type === "commentary")
            update(
              balls.map((b) =>
                b.seq === msg.seq
                  ? {
                      ...b,
                      commentary: msg.commentary,
                      highlights: msg.highlights,
                    }
                  : b,
              ),
            );
          if (msg.type === "chat")
            set((s) => ({
              ...s,
              chat: [
                ...s.chat.filter((m) => m.id !== msg.message.id),
                msg.message,
              ].slice(-60),
            }));
          if (msg.type === "leaderboard")
            set((s) => ({ ...s, leaderboard: msg.leaderboard }));
        };
      } catch {
        retry();
      }
    }
    const offline = () => {
      statusTo("Offline");
      socket?.close();
    };
    const online = () => {
      if (!socket || socket.readyState > 1) {
        clearTimeout(timer);
        connect();
      }
    };
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      socket?.close();
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
    };
  }, []);
  return { ...state, status };
}
