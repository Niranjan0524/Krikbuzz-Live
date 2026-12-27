import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../server/app.js";

test("voice validates clips, ignores silence and shares the Groq budget", async (t) => {
  let calls = 0;
  const app = await createApp({
    env: { GROQ_ENABLED: "true", GROQ_API_KEY: "test", GROQ_DAILY_LIMIT: "2" },
    dir: "memory://",
    interval: 0,
    request: async (url, { body, headers }) => {
      calls++;
      assert.equal(url, "https://api.groq.com/openai/v1/audio/transcriptions");
      assert.equal(headers.Authorization, "Bearer test");
      assert.equal(body.get("file").type, "audio/webm");
      assert.equal(body.get("model"), "whisper-large-v3-turbo");
      return Response.json({
        text: "Who is the top scorer?",
        segments: [{ no_speech_prob: calls === 1 ? 0.98 : 0.02 }],
      });
    },
  });
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  t.after(() => app.close());
  const url =
    "http://127.0.0.1:" + app.server.address().port + "/api/matches/demo/voice";
  const post = (body, type = "audio/webm") =>
    fetch(url, { method: "POST", body, headers: { "Content-Type": type } });
  const clip = Buffer.concat([
    Buffer.from("1a45dfa3", "hex"),
    Buffer.alloc(1500),
  ]);
  assert.equal((await post(clip, "text/plain")).status, 415);
  assert.equal((await post(Buffer.alloc(1500))).status, 400);
  assert.equal((await post(Buffer.alloc(600000))).status, 413);
  assert.equal((await post(clip)).status, 422);
  assert.deepEqual(await (await post(clip)).json(), {
    text: "Who is the top scorer?",
  });
  assert.equal((await post(clip)).status, 429);
  assert.equal(calls, 2);
});
