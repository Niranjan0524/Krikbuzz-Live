import pg from "pg";
import { readFileSync } from "node:fs";
export async function database(url, dir = "data") {
  let query, tx, close;
  if (url) {
    const pool = new pg.Pool({ connectionString: url, max: 10 });
    pool.on("error", (e) => console.error(e.message));
    query = (sql, args) => pool.query(sql, args);
    close = () => pool.end();
    tx = async (work) => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await work((sql, args) => client.query(sql, args));
        await client.query("COMMIT");
        return result;
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }
    };
  } else {
    const { PGlite } = await import("@electric-sql/pglite");
    const db = new PGlite(dir);
    query = (sql, args) => db.query(sql, args);
    tx = (work) =>
      db.transaction((t) => work((sql, args) => t.query(sql, args)));
    close = () => db.close();
  }
  await tx(async (q) => {
    for (const stmt of readFileSync(
      new URL("./schema.sql", import.meta.url),
      "utf8",
    ).split(";")) {
      if (stmt.trim()) await q(stmt);
    }
  });
  return { query, tx, close };
}
export async function current(q) {
  return (
    await q(
      "SELECT delivery FROM balls WHERE game=(SELECT game FROM balls ORDER BY seq DESC LIMIT 1) ORDER BY seq",
    )
  ).rows.map((r) => r.delivery);
}
export async function after(q, since, limit = null) {
  return (
    await q("SELECT delivery FROM balls WHERE seq>$1 ORDER BY seq LIMIT $2", [
      since,
      limit,
    ])
  ).rows.map((r) => r.delivery);
}
export async function leaderboard(q) {
  return (
    await q(`SELECT u.id,u.name,coalesce(sum(p.points),0)::int points,count(p.points)::int played,
    count(*) filter(where p.points=10)::int correct FROM predictions p JOIN users u ON p.fan=u.id
    GROUP BY u.id ORDER BY points DESC, correct DESC, u.id LIMIT 100`)
  ).rows;
}
