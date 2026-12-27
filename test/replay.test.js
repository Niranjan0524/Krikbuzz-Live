import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { WebSocket } from "ws";
import { hub } from "../server/hub.js";

test(
  "deliveries committed during a paged replay arrive exactly once, ahead of live messages",
  { timeout: 8000 },
  async (t) => {
    const server = createServer();
    const rows = Array.from({ length: 600 }, (_, i) => ({
      delivery: { type: "ball", seq: i + 1 },
    }));
    const reading = Promise.withResolvers(),
      resume = Promise.withResolvers();
    const live = await hub(server, async (sql, [since, limit]) => {
      const snapshot = rows.slice(since, since + limit);
      if (!since) {
        reading.resolve();
        await resume.promise;
      }
      return { rows: snapshot };
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const ws = new WebSocket(
      "ws://127.0.0.1:" + server.address().port + "/ws?matchId=demo&since=0",
    );
    t.after(() => {
      ws.terminate();
      live.close();
      server.close();
    });
    const seen = [];
    const done = Promise.withResolvers();
    ws.on("message", (raw) => {
      seen.push(JSON.parse(raw).seq);
      if (seen.length === 601) live.publish({ type: "ball", seq: 602 });
      if (seen.length === 602) done.resolve();
    });
    await reading.promise;
    const delivery = { type: "ball", seq: 601 };
    rows.push({ delivery });
    live.publish(delivery);
    live.publish(delivery);
    resume.resolve();
    await done.promise;
    assert.deepEqual(
      seen,
      Array.from({ length: 602 }, (_, i) => i + 1),
    );
  },
);
