import WebSocket from "ws";
import assert from "node:assert/strict";
const base = process.argv[2] || "http://localhost:3000";
const { matches } = await (await fetch(base + "/api/matches")).json();
const since = matches[0].seq;
const timestamps = new Map();
function watch(cursor, count) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(
      base.replace(/^http/, "ws") + "/ws?matchId=demo&since=" + cursor,
    );
    const seen = [];
    const timeout = setTimeout(() => {
      ws.terminate();
      reject(Error("Feed timed out"));
    }, 20000);
    ws.on("error", reject);
    ws.on("message", (raw) => {
      const b = JSON.parse(raw);
      if (b.type !== "ball") return;
      assert.equal(b.seq, ++cursor);
      seen.push(cursor);
      const samples = timestamps.get(cursor) || [];
      samples.push(Date.now() - b.at);
      timestamps.set(cursor, samples);
      if (seen.length === count) {
        clearTimeout(timeout);
        ws.close();
        resolve(seen);
      }
    });
  });
}
const logs = await Promise.all(
  Array.from({ length: 50 }, () => watch(since, 5)),
);
for (const log of logs) assert.deepEqual(log, logs[0]);
const latencies = logs[0].slice(1).flatMap((n) => timestamps.get(n));
console.log(
  "50 clients × 5 ordered balls. Max latency excluding handshake (ms):",
  Math.max(...latencies),
);
assert.ok(Math.max(...latencies) < 1000);
assert.deepEqual(
  await watch(since + 1, 5),
  [2, 3, 4, 5, 6].map((n) => since + n),
);
console.log("Replay and uninterrupted transition to live passed.");
