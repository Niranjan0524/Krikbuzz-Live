import { randomBytes, createHash, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
const derive = promisify(scrypt);
const random = () => randomBytes(32).toString("hex");
const digest = (token) => createHash("sha256").update(token).digest("hex");
const hash = async (password, salt = random()) =>
  salt + ":" + (await derive(password, salt, 64)).toString("hex");
export function fail(status, message) {
  throw Object.assign(new Error(message), { status, public: true });
}
export function field(x, max = 300) {
  if (typeof x !== "string" || !x.trim() || x.length > max)
    fail(400, "Enter a valid value (up to " + max + " characters).");
  return x.trim();
}
export function throttle(max, ms) {
  const requests = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip;
    if (requests.size > 10000)
      for (const [k, v] of requests) if (v.end < now) requests.delete(k);
    if (!requests.has(key) || requests.get(key).end <= now)
      requests.set(key, { count: 0, end: now + ms });
    if (++requests.get(key).count > max)
      fail(429, "Too many attempts. Please try again shortly.");
    next();
  };
}
export async function auth(app, q, env) {
  const admin = env.ADMIN_EMAIL?.trim().toLowerCase();
  if (admin && env.ADMIN_PASSWORD) {
    if (env.ADMIN_PASSWORD.length < 12)
      throw Error("Use at least 12 characters for ADMIN_PASSWORD");
    await q(
      `INSERT INTO users(email,name,password,role) VALUES($1,'Match admin',$2,'admin')
   ON CONFLICT(email) DO UPDATE SET password=excluded.password WHERE users.role='admin'`,
      [admin, await hash(env.ADMIN_PASSWORD)],
    );
  }
  app.post(
    ["/api/auth/signup", "/api/auth/login"],
    throttle(100, 60000),
    async (req, res) => {
      const { email: raw, password, name } = req.body || {};
      const email = field(raw, 254).toLowerCase();
      if (
        !/^\S+@[^@\s]+\.\S+$/.test(email) ||
        typeof password !== "string" ||
        password.length < 8 ||
        password.length > 128
      )
        fail(400, "Use a valid email and an 8–128 character password.");
      let user;
      if (req.path.endsWith("signup")) {
        if (email === admin) fail(409, "Email already registered.");
        user = (
          await q(
            "INSERT INTO users(email,password,name) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id,email,name,role",
            [email, await hash(password), field(name, 32)],
          )
        ).rows[0];
        if (!user) fail(409, "Email already registered.");
      } else {
        user = (await q("SELECT * FROM users WHERE email=$1", [email])).rows[0];
        const actual = await hash(password, user?.password.split(":")[0]);
        if (
          !user ||
          !timingSafeEqual(Buffer.from(user.password), Buffer.from(actual))
        )
          fail(401, "Incorrect email or password.");
        delete user.password;
      }
      const token = random();
      await q("INSERT INTO sessions(token,fan) VALUES($1,$2)", [
        digest(token),
        user.id,
      ]);
      res.json({ token, user });
    },
  );
  async function required(req, res, next) {
    const token = req
      .get("authorization")
      ?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1];
    const user =
      token &&
      (
        await q(
          "SELECT u.id,name,email,role FROM sessions s JOIN users u ON s.fan=u.id WHERE token=$1 AND expires>now()",
          [digest(token)],
        )
      ).rows[0];
    if (!user) fail(401, "Sign in to continue.");
    req.user = user;
    req.token = digest(token);
    next();
  }
  app.post("/api/auth/logout", required, async (req, res) => {
    await q("DELETE FROM sessions WHERE token=$1", [req.token]);
    res.sendStatus(204);
  });
  return required;
}
