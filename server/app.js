import express from "express";
import { createServer } from "node:http";
import { once } from "node:events";
import { auth, fail, field, throttle } from "./auth.js";
import { database, current, after, leaderboard } from "./db.js";
import { hub, cursor as parseCursor } from "./hub.js";
import { intelligence, instant } from "./ai.js";
import { voiceRoute } from "./voice.js";
import { deliver, points, buckets } from "../shared/cricket.js";

export async function createApp({
  env = process.env,
  dir = "data",
  interval = 2600,
  request = fetch,
} = {}) {
  const app = express();
  const server = createServer(app);
  const db = await database(env.DATABASE_URL, dir);
  const { query: q, tx } = db;
  const live = await hub(server, q, env.REDIS_URL);
  const ai = intelligence(q, env, request);
  if (env.RENDER) app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.set("X-Content-Type-Options", "nosniff");
    res.set(
      "Content-Security-Policy",
      "default-src 'self'; connect-src 'self' ws: wss:; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
    );
    next();
  });
  app.use(express.json({ limit: "8kb" }));
  app.get("/api/health", (_, res) => res.json({ status: "ok" }));
  const required = await auth(app, q, env);
  const lock = async (sql) =>
    (await sql("SELECT tick FROM matches WHERE id='demo' FOR UPDATE")).rows[0];
  const board = async () =>
    live.publish({ type: "leaderboard", leaderboard: await leaderboard(q) });

  async function enrich(b, balls) {
    const [commentary, highlights] = await Promise.all([
      ai.comment(b),
      b.end ? ai.summary(balls) : undefined,
    ]);
    if (!commentary && !highlights) return;
    const update = { commentary: commentary || b.commentary, highlights };
    await q("UPDATE balls SET delivery=delivery || $1::jsonb WHERE seq=$2", [
      JSON.stringify(update),
      b.seq,
    ]);
    live.publish({ type: "commentary", seq: b.seq, ...update });
  }
  async function tick(outcome, automatic = false) {
    const result = await tx(async (sql) => {
      const { tick } = await lock(sql);
      if (automatic && Date.now() - Number(tick) < interval - 150) return;
      const balls = await current(sql);
      const b = deliver(balls, outcome);
      b.commentary = instant(b);
      await sql("UPDATE matches SET tick=$1 WHERE id='demo'", [b.at]);
      await sql("INSERT INTO balls(seq,game,delivery) VALUES($1,$2,$3)", [
        b.seq,
        b.game,
        JSON.stringify(b),
      ]);
      if (b.overEnd || b.end) {
        await sql(
          `UPDATE predictions SET points=CASE bucket WHEN '0-5' THEN $4::int WHEN '6-10' THEN $5::int ELSE $6::int END WHERE game=$1 AND innings=$2 AND "over"=$3`,
          [
            b.game,
            b.innings,
            b.over,
            ...buckets.map((p) => points(b.overRuns, p)),
          ],
        );
        if (b.end)
          await sql(
            "DELETE FROM predictions WHERE game=$1 AND innings=$2 AND points IS NULL",
            [b.game, b.innings],
          );
      }
      return { b, balls: balls.at(-1)?.matchEnd ? [b] : [...balls, b] };
    });
    if (!result) return;
    const { b, balls } = result;
    live.publish(b);
    if (b.end || b.overEnd) void board().catch(console.error);
    void enrich(b, balls).catch(console.error);
    return b;
  }
  app.get("/api/matches", async (req, res) => {
    const last = (
      await q("SELECT delivery FROM balls ORDER BY seq DESC LIMIT 1")
    ).rows[0]?.delivery;
    res.json({
      matches: [
        {
          id: "demo",
          teams: ["India", "Australia"],
          status: "live",
          seq: last?.seq || 0,
          innings: last?.innings || 1,
          over: last?.over || 1,
          score: last?.score,
        },
      ],
    });
  });
  const match = express.Router();
  app.use(
    "/api/matches/:id",
    (req, res, next) =>
      req.params.id === "demo" ? next() : fail(404, "Match not found."),
    match,
  );
  match.get("/balls", async (req, res) => {
    const since = parseCursor(req.query.since);
    if (since === null) fail(400, "Invalid sequence number.");
    // Hold a fixed upper bound so a slow HTTP client cannot chase the live
    // stream forever. Respect backpressure and never materialize all games.
    const end = (await q("SELECT max(seq) AS seq FROM balls")).rows[0].seq ?? 0;
    res.type("json").write('{"balls":[');
    let cursor = since;
    while (cursor < end && !res.destroyed) {
      const batch = await after(q, cursor, Math.min(256, end - cursor));
      if (!batch.length || res.destroyed) break;
      const chunk =
        (cursor === since ? "" : ",") +
        batch.map((b) => JSON.stringify(b)).join(",");
      cursor = batch.at(-1).seq;
      if (!res.write(chunk)) {
        const controller = new AbortController();
        const abort = () => controller.abort();
        res.once("close", abort);
        try {
          await once(res, "drain", { signal: controller.signal });
        } catch (e) {
          if (res.destroyed) return;
          throw e;
        } finally {
          res.off("close", abort);
        }
      }
    }
    res.end("]}");
  });
  const messages = async () =>
    (
      await q(
        "SELECT c.id,u.name,c.text,c.at::float8 FROM chat c JOIN users u ON c.fan=u.id ORDER BY c.id DESC LIMIT 60",
      )
    ).rows.reverse();
  match.get("/state", async (req, res) => {
    const [balls, chat, leaders] = await Promise.all([
      current(q),
      messages(),
      leaderboard(q),
    ]);
    res.json({
      balls,
      chat,
      leaderboard: leaders,
      gemini: ai.enabled,
      providers: ai.configured,
    });
  });
  match.get("/leaderboard", async (req, res) =>
    res.json({ leaderboard: await leaderboard(q) }),
  );
  match.get("/predictions", required, async (req, res) => {
    res.json({
      predictions: (
        await q(
          'SELECT * FROM predictions WHERE fan=$1 ORDER BY game DESC,innings DESC,"over" DESC LIMIT 40',
          [req.user.id],
        )
      ).rows,
    });
  });
  match.post("/predictions", required, async (req, res) => {
    const { innings, over, bucket, game } = req.body || {};
    if (
      ![1, 2].includes(innings) ||
      !Number.isInteger(over) ||
      over < 1 ||
      over > 20 ||
      !buckets.includes(bucket)
    )
      fail(400, "Choose a valid innings, over and bucket.");
    const prediction = await tx(async (sql) => {
      await lock(sql);
      const last = (
        await sql("SELECT delivery FROM balls ORDER BY seq DESC LIMIT 1")
      ).rows[0]?.delivery;
      const round = last?.game || 1;
      if (
        (game != null && round !== game) ||
        last?.matchEnd ||
        innings < last?.innings ||
        (innings === last?.innings && (last.end || over <= last.over))
      )
        fail(409, "That over is locked.");
      const saved = (
        await sql(
          'INSERT INTO predictions(game,innings,"over",fan,bucket) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING *',
          [round, innings, over, req.user.id, bucket],
        )
      ).rows[0];
      if (!saved) fail(409, "You already picked this over.");
      return saved;
    });
    res.json({ prediction });
    void board().catch(console.error);
  });
  match.get("/chat", async (req, res) => res.json({ chat: await messages() }));
  match.post("/chat", required, async (req, res) => {
    const text = field(req.body?.text);
    const check = async (sql) => {
      const count = (
        await sql("SELECT count(*)::int n FROM chat WHERE fan=$1 AND at>$2", [
          req.user.id,
          Date.now() - 10000,
        ])
      ).rows[0].n;
      if (count >= 5)
        fail(429, "Five messages per 10 seconds. Give it a moment.");
    };
    await check(q);
    if (await ai.blocked(text)) fail(422, "Please keep chat respectful.");
    const message = await tx(async (sql) => {
      await sql("SELECT id FROM users WHERE id=$1 FOR UPDATE", [req.user.id]);
      await check(sql);
      const at = Date.now();
      const { id } = (
        await sql(
          "INSERT INTO chat(fan,text,at) VALUES($1,$2,$3) RETURNING id",
          [req.user.id, text, at],
        )
      ).rows[0];
      return { id, name: req.user.name, text, at };
    });
    live.publish({ type: "chat", message });
    res.json({ message });
  });
  voiceRoute(match, q, env, request, ai.configured.includes("Groq"));
  match.post("/ask", throttle(30, 60000), async (req, res) => {
    const question = field(req.body?.question);
    const balls = await current(q);
    res.json({
      ...(await ai.answer(question, balls)),
      seq: balls.at(-1)?.seq || 0,
    });
  });
  match.post("/simulate", required, throttle(30, 60000), async (req, res) => {
    if (req.user.role !== "admin")
      fail(403, "Only an admin can simulate a ball.");
    res.json({ ball: await tick() });
  });
  app.use("/api", (_, res) =>
    res.status(404).json({ error: "Unknown route." }),
  );
  app.use(express.static("dist"));
  app.use((e, req, res, next) => {
    if (res.headersSent) return next(e);
    if (!e.status) console.error(e);
    res.status(e.status || 500).json({
      error: e.public
        ? e.message
        : e.status
          ? "Invalid request."
          : "Could not complete request.",
    });
  });
  let timer;
  if (interval) {
    await tick(undefined, true);
    timer = setInterval(
      () => tick(undefined, true).catch(console.error),
      Math.min(250, interval),
    );
  }
  return {
    server,
    tick,
    query: q,
    async close() {
      clearInterval(timer);
      live.close();
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
      await db.close();
    },
  };
}
