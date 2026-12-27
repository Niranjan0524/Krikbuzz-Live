CREATE TABLE IF NOT EXISTS users (
  id serial PRIMARY KEY, email text UNIQUE NOT NULL, name text NOT NULL,
  password text NOT NULL, role text NOT NULL DEFAULT 'fan' CHECK(role IN ('fan','admin'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token text PRIMARY KEY, fan int REFERENCES users(id), expires timestamptz NOT NULL DEFAULT now()+interval '7 days'
);
CREATE TABLE IF NOT EXISTS matches (id text PRIMARY KEY, tick bigint DEFAULT 0);
INSERT INTO matches(id) VALUES('demo') ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS balls (seq int PRIMARY KEY, game int NOT NULL, delivery jsonb NOT NULL);
CREATE INDEX IF NOT EXISTS by_game ON balls(game,seq);
CREATE TABLE IF NOT EXISTS predictions (
 fan int REFERENCES users(id), game int, innings int, "over" int,
 bucket text NOT NULL CHECK(bucket IN ('0-5','6-10','11+')), points int,
 PRIMARY KEY(game,innings,"over",fan)
);
CREATE TABLE IF NOT EXISTS chat (
 id serial PRIMARY KEY, fan int REFERENCES users(id), text text NOT NULL, at bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS chat_limits ON chat(fan,at);
CREATE TABLE IF NOT EXISTS usage_daily (day date PRIMARY KEY, calls int NOT NULL);
ALTER TABLE usage_daily ADD COLUMN IF NOT EXISTS groq_calls int NOT NULL DEFAULT 0;
