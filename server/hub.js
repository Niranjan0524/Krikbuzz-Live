import { WebSocketServer, WebSocket } from "ws";
import { after } from "./db.js";
import { randomUUID } from "node:crypto";

export function cursor(value) {
  if (value == null) return 0;
  if (
    typeof value !== "string" ||
    !/^\d+$/.test(value) ||
    Number(value) > 2147483647
  )
    return null;
  return Number(value);
}
export async function hub(server, query, redisUrl) {
  const ws = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const origin = randomUUID();
  let pub, sub;
  function send(client, data) {
    if (client.readyState !== WebSocket.OPEN) return;
    if (client.bufferedAmount > 4 * 1024 * 1024) return client.terminate();
    client.send(data);
  }
  // Install a per-socket high-water mark BEFORE reading history. Never
  // interleave live deliveries with paged replay, even across Redis nodes.
  async function catchUp(c) {
    if (c.busy) return;
    c.busy = true;
    try {
      while (c.readyState === WebSocket.OPEN) {
        if (c.bufferedAmount > 512 * 1024) {
          await new Promise((r) => setTimeout(r, 10));
          continue;
        }
        const batch = await after(query, c.seq, 256);
        for (const b of batch) {
          send(c, JSON.stringify(b));
          c.seq = b.seq;
        }
        if (batch.length < 256 && c.seq >= c.target) break;
        if (!batch.length) throw Error("Missing committed ball");
      }
    } catch (e) {
      console.error(e.message);
      c.terminate();
    } finally {
      c.busy = false;
    }
  }
  function broadcast(msg) {
    const data = JSON.stringify(msg);
    for (const c of ws.clients) {
      if (msg.type === "ball") {
        if (msg.seq <= c.seq) continue;
        c.target = Math.max(c.target, msg.seq);
        if (c.busy || c.seq + 1 !== msg.seq) {
          void catchUp(c);
          continue;
        }
        c.seq = msg.seq;
      }
      send(c, data);
    }
  }
  if (redisUrl) {
    const { createClient } = await import("redis");
    pub = createClient({ url: redisUrl, disableOfflineQueue: true });
    sub = pub.duplicate();
    for (const r of [pub, sub])
      r.on("error", (e) => console.error("Redis:", e.message));
    await Promise.all([pub.connect(), sub.connect()]);
    await sub.subscribe("krikbuzz:demo", (raw) => {
      const event = JSON.parse(raw);
      if (event.origin !== origin) broadcast(event.msg);
    });
    sub.on("ready", () => {
      for (const c of ws.clients) void catchUp(c);
    });
  }
  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url, "http://localhost");
    const seq = cursor(url.searchParams.get("since"));
    if (
      url.pathname !== "/ws" ||
      url.searchParams.get("matchId") !== "demo" ||
      seq === null
    )
      return socket.destroy();
    ws.handleUpgrade(req, socket, head, (c) => {
      c.seq = c.target = seq;
      c.alive = true;
      c.on("error", () => c.terminate());
      c.on("pong", () => (c.alive = true));
      void catchUp(c);
    });
  });
  const timer = setInterval(() => {
    for (const c of ws.clients) {
      if (!c.alive) c.terminate();
      else {
        c.alive = false;
        c.ping();
      }
    }
  }, 15000);
  return {
    publish(msg) {
      broadcast(msg);
      if (pub)
        pub
          .publish("krikbuzz:demo", JSON.stringify({ origin, msg }))
          .catch((e) => console.error(e.message));
    },
    close() {
      clearInterval(timer);
      for (const c of ws.clients) c.terminate();
      ws.close();
      pub?.destroy();
      sub?.destroy();
    },
  };
}
