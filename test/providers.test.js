import test from "node:test";
import assert from "node:assert/strict";
import { database } from "../server/db.js";
import { deliver } from "../shared/cricket.js";
import { facts, intelligence } from "../server/ai.js";

const env = {
  GEMINI_ENABLED: "true",
  GEMINI_API_KEY: "primary",
  GROQ_ENABLED: "true",
  GROQ_API_KEY: "backup",
};
const balls = [deliver([], 6)];
const groq = (value) =>
  Response.json({
    choices: [{ message: { content: JSON.stringify({ value }) } }],
  });
const allow = async () => ({ rows: [{}] });

test("daily caps are independent, persistent and safe under concurrency", async (t) => {
  const db = await database(null, "memory://");
  t.after(() => db.close());
  const send = async (url) =>
    url.includes("groq.com")
      ? groq("top")
      : Response.json({
          candidates: [{ content: { parts: [{ text: '"top"' }] } }],
        });
  const create = () =>
    intelligence(
      db.query,
      { ...env, GEMINI_DAILY_LIMIT: "1", GROQ_DAILY_LIMIT: "2" },
      send,
    );
  const ai = create();
  const responses = await Promise.all(
    Array.from({ length: 6 }, () => ai.answer("Top scorer?", balls)),
  );
  assert.deepEqual(responses.map((r) => r.provider).sort(), [
    "Gemini",
    "Groq",
    "Groq",
    "Local",
    "Local",
    "Local",
  ]);
  assert.ok(responses.every((r) => r.answer === facts(balls).top));
  assert.equal((await create().answer("Top scorer?", balls)).provider, "Local");
  assert.deepEqual(
    (await db.query("SELECT calls,groq_calls FROM usage_daily")).rows,
    [{ calls: 1, groq_calls: 2 }],
  );
});
test("429 moves requests to Groq without leaking Gemini credentials or retrying during cooldown", async () => {
  let primary = 0,
    backup = 0;
  const ai = intelligence(allow, env, async (url, init) => {
    if (url.includes("googleapis.com")) {
      primary++;
      assert.equal(init.headers.authorization, undefined);
      return new Response(null, {
        status: 429,
        headers: { "retry-after": "30" },
      });
    }
    assert.equal(url, "https://api.groq.com/openai/v1/chat/completions");
    assert.equal(init.headers["x-goog-api-key"], undefined);
    assert.equal(init.headers.authorization, "Bearer backup");
    const body = JSON.parse(init.body);
    assert.equal(body.response_format.json_schema.strict, true);
    return groq(["top", "block", ["{bowler} to {batter} — SIX!"]][backup++]);
  });
  assert.deepEqual(await ai.answer("Top scorer?", balls), {
    provider: "Groq",
    answer: facts(balls).top,
  });
  assert.ok(await ai.blocked("subtle insult"));
  assert.equal(
    await ai.comment(balls[0]),
    "Josh Hazlewood to Rohit Sharma — SIX!",
  );
  assert.equal(primary, 1);
  assert.equal(backup, 3);
});
test("invalid responses fall back to computed stats and disabled keys are never used", async () => {
  const ai = intelligence(
    allow,
    { ...env, GEMINI_ENABLED: "false" },
    async () => groq("made up 500 runs"),
  );
  assert.deepEqual(ai.configured, ["Groq"]);
  assert.deepEqual(await ai.answer("Top scorer?", balls), {
    provider: "Local",
    answer: facts(balls).top,
  });
});
