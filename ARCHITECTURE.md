# Krikbuzz Live architecture

[Live match](https://krikbuzz-live-2mw3.onrender.com) · [Setup and test logins](README.md#test-logins) · [HTTP and WebSocket contract](README.md#api-contract)

A single Node process hosts the React bundle, Express API, WebSocket hub and simulator. The match ID `demo` stays fixed. Each new India vs Australia game gets a higher `game` number. Every delivery gets a higher `seq`, even when the score resets.

## System diagram

```mermaid
flowchart TD
    Fan["React PWA · live feed and offline scorecard"]
    subgraph Web["Render web service · Singapore"]
        API["Express API · /api"]
        Clock["Simulator · every 2.5 s"]
        Writer["Match transaction"]
        Hub["WebSocket hub · /ws"]
        AI["AI adapters and guardrails"]
    end
    DB[("PostgreSQL")]
    Gemini["Gemini"]
    Groq["Groq + Whisper"]
    Fan <-->|HTTPS| API
    Fan <-->|WSS| Hub
    API -->|picks and simulation| Writer
    Clock --> Writer
    Writer -->|commit| DB
    Writer -->|publish after commit| Hub
    Hub <-->|ordered replay| DB
    API <-->|questions, chat, voice| AI
    Writer -->|async commentary| AI
    AI <--> Gemini
    AI <--> Groq
    Hub -.-> Redis[("Optional Redis")]
    Redis -.-> Peer["Second hub"]
```

The public deployment uses one free web instance and one free Postgres database. The dotted path is optional. Local development uses a file-backed PGlite database by default. Both database adapters run the same [schema](server/schema.sql).

## Data model

| Table | Key and relationships | Purpose |
| --- | --- | --- |
| `users` | `id`, unique email | Display name, salted scrypt password hash, server-assigned `fan` or `admin` role. |
| `sessions` | Token digest, `fan → users.id` | Login returns an opaque bearer token. The server stores its SHA-256 digest, checks the current role and enforces a seven-day expiry. Logout revokes the session. |
| `matches` | `id` | A row for `demo` tracks the last tick and serializes simulator and prediction writes. |
| `balls` | `seq`, index on `(game, seq)` | Delivery JSON includes game, innings, over, players, outcome, legal-ball flag, timestamp, score and commentary. A later patch can add highlights or replace commentary. |
| `predictions` | `(game, innings, over, fan)`, `fan → users.id` | One bucket per fan and over. Points stay null until settlement. The leaderboard sums points across demo games. |
| `chat` | `id`, `fan → users.id`, index on `(fan, at)` | Accepted messages and timestamps. The latest 60 bootstrap the room. |
| `usage_daily` | `day` | Atomic counters for Gemini and Groq. Groq voice requests share the Groq daily budget. |

The simulator supports one logical match. Its game number distinguishes repeated fixtures. Chat and ranks span those fixtures. Supporting separate match rooms would require match-scoped keys and queries for balls, picks and messages, plus separate WebSocket subscriptions.

## Score and prediction consistency

1. The simulator checks the last tick under `SELECT … FOR UPDATE` on the demo row. This lets multiple processes coordinate when using the same Postgres database.
2. [The scoring reducer](shared/cricket.js) rebuilds the current game's innings. Only legal deliveries advance the over. Run rate is `6 × runs / legal balls`, with zero before the first legal ball. A wide or no-ball adds one extra in this simulator. A chase ends as soon as the target is reached.
3. Both predictions and deliveries acquire the same lock. A prediction that runs after the first delivery of its over is rejected, including if that delivery was a wide. The composite primary key prevents concurrent duplicate submissions.
4. The delivery insert and settlement commit together. For totals of 0–5, 6–10 or 11+, the exact bucket earns 10 points, a neighboring bucket earns 3 and the opposite earns 0. A shortened final over counts. Unplayed future picks for that innings are removed.
5. The hub publishes the committed delivery immediately. Commentary enrichment runs separately. Prediction scores are already durable when the leaderboard update goes out.

## Replay during a disconnect

```mermaid
sequenceDiagram
    participant C as Fan
    participant H as Hub
    participant D as Postgres
    C->>H: Connect to demo with since=41
    H->>H: Register cursor 41 and mark replay active
    H->>D: Fetch seq greater than 41 in ascending order
    D-->>H: 42, 43, 44
    Note over H: Ball 45 arrives during replay
    H-->>C: 42, 43, 44
    H->>D: Fetch seq greater than 44
    D-->>H: 45
    H-->>C: 45
    H->>H: Cursor caught up, resume direct delivery
    H-->>C: 46
```

- The [hub](server/hub.js) reads up to 256 rows per page. A live event arriving during replay moves the target forward. Duplicates at or below the cursor are skipped. A gap re-enters replay. The [race test](test/replay.test.js) injects a duplicate notification during a paused read.
- The [React client](src/live.js) starts with the current game snapshot and subscribes from its last sequence. A same-game reconnect resumes from the previous cursor. On a new game it loads that game's snapshot. The HTTP history endpoint still exposes prior games. Slow sockets are disconnected when their send buffers grow too large.
- The ordered guarantee applies to **balls**. Chat, standings and AI patches are separate messages. On reconnect the app refreshes their latest state. HTTP history streams pages up to a fixed maximum sequence so new deliveries cannot extend the response forever.

## AI boundaries

[Match facts](server/ai.js) come from the stored game. For example, the top-scorer calculation sums batter runs, excludes extras and includes ties. The model can select `top` or another known field, or return `unknown`. Only the backend renders numbers. Incorrect intent classification is still possible. Out-of-scope questions and unsupported fields receive a refusal.

Each ball includes an immediate local line. The app requests reusable commentary variants per outcome, checks them against permitted phrases, and fills player placeholders from the delivery. Recaps use three computed highlights. Chat uses abuse rules and structured moderation. A per-user database lock and a second rate check after moderation prevent parallel requests from exceeding five accepted messages in ten seconds.

[Provider routing](server/providers.js) applies independent daily limits and cooldowns. Gemini is first, Groq is second, and local logic remains available. [Voice input](server/voice.js) sends an explicitly submitted short clip to Groq Whisper for transcription, then the transcript follows the same question path. The application does not save audio. API keys stay on the server.

## Trade-offs and scaling

| Decision | Benefit | Cost or failure mode |
| --- | --- | --- |
| One process and one database | Simple free deployment and one origin for HTTP and WebSocket traffic. | A sleeping service pauses simulation. A restart closes sockets. The free database expires. |
| Recompute the current game from deliveries | The scorecard and AI facts use a common source. | Each tick reads a game's history. More simultaneous matches would benefit from periodic snapshots. |
| Commit before broadcasting | Replays only contain durable deliveries. | A process can fail between commit and publish. A reconnect or later sequence gap repairs missed balls. An outbox would improve delivery after crashes. |
| Cache commentary by outcome | Model delays do not hold up fan-out. | Phrases can repeat. The cache is rebuilt after restart. Local moderation is less nuanced during provider outages. |
| Optional Redis channel `krikbuzz:demo` | Two instances can relay notifications from a shared database. | Pub/sub has no durable history. Both nodes need the same Postgres and Redis configuration. The free deployment has one node. |

**What breaks first at 100,000 fans?** A 500-byte delivery sent to 100,000 sockets requires about 50 MB per ball before protocol overhead. At 2.5 seconds per delivery that averages 20 MB/s, with a much larger burst to meet the one-second target. Socket memory, file descriptors, event-loop time and bandwidth would constrain one process. A simultaneous reconnect would also put replay pressure on Postgres.

The first changes would be to distribute sockets across hubs, cache recent ordered deliveries and game snapshots, move per-process limits to shared storage and use a durable outbox. Measure p95 and p99 delivery delay, queue depth, event-loop lag and replay time during a node failure. The 50-client check in the README is a small-scale measurement.
