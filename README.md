# Krikbuzz Live

**[Open the live match](https://krikbuzz-live-2mw3.onrender.com/)** · [Public repository](https://github.com/Niranjan0524/Krikbuzz-Live) · [API health](https://krikbuzz-live-2mw3.onrender.com/api/health) · [Architecture and diagrams](ARCHITECTURE.md)

Watch a simulated India vs Australia T20, predict the next over and ask questions about the match. The `demo` feed delivers a ball roughly every 2.5 seconds while the server is awake. India bat first at Wankhede. The player lineups, toss and deliveries are simulated.

**For judges** — Open the live link in an incognito window. The score, commentary, scorecard and Ask work without signing in. A free Render instance can take about a minute to wake. The free database is scheduled to expire on **26 January 2027**.

[Setup](#setup) · [Test logins](#test-logins) · [Feature status](#feature-status) · [API contract](#api-contract) · [Verification](#verification) · [AI usage log](#ai-usage-log)

![Krikbuzz Live desktop scoreboard, commentary, predictions and Ask panel](docs/desktop.webp)

## Test logins

Use **Log in** on the [live site](https://krikbuzz-live-2mw3.onrender.com/). The following accounts and passwords are intentionally public demo fixtures. Both have only the standard fan role and contain no personal account information.

| Live account | Email | Public demo password |
| --- | --- | --- |
| Demo Fan one | `fan-one@krikbuzz.example` | `demo-fan-one` |
| Demo Fan two | `fan-two@krikbuzz.example` | `demo-fan-two` |

Picks, scores and rate limits are shared by everyone using a given login. Use separate browser sessions for the two fans. If someone has already picked the current over, wait for the next one or register a new fan. Keep private information out of public chat.

**Admin testing** — Run `npm test` to exercise both roles in an isolated in-memory database. The [contract test](test/api.test.js) checks that an unauthenticated request receives 401, a fan receives 403 and an admin can simulate a ball. For manual testing, follow the local setup below and set your own admin login before starting. Live admin credentials are never published.

## Demo in two minutes

1. Open the match on two devices. Compare the current over and the last ball. A wide or no-ball adds a run without advancing the legal-ball count.
2. Use the two fan logins to submit different predictions. Check that a pick stays locked after refresh and that points update when the over ends. Open your profile to see recent picks.
3. Send a short message from one fan. Check that it appears for the other. The server rejects abuse with HTTP 422. Once it accepts five messages from a fan within ten seconds, it rejects the next attempt in that window with HTTP 429.
4. Ask “Who is the top scorer?” and compare the answer with the scorecard. Try “What is the weather?” to see a refusal. For voice, tap the mic, allow access, speak and press **Send**. The transcript appears above the answer.
5. Disconnect one device for 15 seconds, reconnect and compare the feeds. After the service worker has installed, try an offline reload and open **Scorecard**. The app shows the time of the saved score.

<img src="docs/mobile.webp" width="310" alt="Mobile scoreboard and ball feed"> <img src="docs/offline.webp" width="310" alt="Saved scorecard after offline reload">

## Setup

Use Node.js 24.15+ and npm. Tested with Node.js 26.15.1. No external database, credentials or paid subscription are required for local startup.

```sh
git clone https://github.com/Niranjan0524/Krikbuzz-Live.git
cd Krikbuzz-Live
npm ci
npm run build
npm start
```

Open [localhost:3000](http://localhost:3000). Express serves the React bundle, API and WebSocket on the same port. At startup the server creates tables from [server/schema.sql](server/schema.sql) and starts the simulator. The default database persists under `data/`. Run only one process per local data directory. For hot reload, keep the API on port 3000 and run `npm run dev` in another terminal. Test offline behavior with the production build.

### Environment

Copy [.env.example](.env.example) to `.env` before starting if you want to override defaults. In PowerShell, use `Copy-Item .env.example .env` on a fresh clone. Keep real values out of Git and client-side variables.

| Setting | Behavior |
| --- | --- |
| `PORT` | Defaults to 3000. Render supplies its own port. |
| `DATABASE_URL` | Optional PostgreSQL connection string. Blank uses PGlite. |
| `REDIS_URL` | Optional Redis pub/sub for two hubs sharing one external Postgres database. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Set both to provision a local admin. Use an unregistered email and a unique password of at least 12 characters. Log in via the same endpoint as a fan. |
| `GEMINI_ENABLED`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_DAILY_LIMIT` | Optional primary AI. Defaults to disabled, model `gemini-3.1-flash-lite` and 150 daily requests. |
| `GROQ_ENABLED`, `GROQ_API_KEY`, `GROQ_DAILY_LIMIT` | Optional model backup and Whisper transcription. Defaults to disabled and 100 daily requests shared by both uses. |

## Feature status

| Requirement | Status | How to check |
| --- | --- | --- |
| M1 · Auth and roles | Implemented | Signup creates fans. The server checks session and role on protected routes. |
| M2 · Live feed | Implemented | Watch the over strip and compare both innings with Scorecard. Every delivery has a durable sequence. |
| M3 · Realtime and replay | Verified on the public demo | 50 clients, five ordered balls each and a reconnect check. See [Verification](#verification). |
| M4 · Predictions | Implemented | One pick per fan per over, locked on the first delivery. Leaderboard updates after settlement. |
| M5 · Fan chat | Implemented | Live messages, rolling rate limit and moderation with local fallback. |
| M6 · AI | Implemented with fallbacks | Validated commentary variants, stored match facts and refusals. Cached variants can repeat. |
| M7 · Mobile UX | Implemented | Responsive views, keyboard controls, status announcements and loading, empty and error states. |
| G1 · Two hubs | Optional, not deployed | Redis relay is implemented. The public demo runs one node. Two-node operation has not been load-tested. |
| G2 · Innings recap | Implemented | Three computed highlights appear after an innings ends. AI can choose the lead highlight. |
| Bonus · Offline scorecard | Verified in Chrome | Production service worker caches the shell. The browser saves the last scorecard. |
| Bonus · Voice Ask | Verified with synthetic speech | Groq Whisper transcribes a short clip. The answer follows the same grounded question path. |
| Bonus · Wicket alerts | Partial | Bell notifications require permission and an open, connected app. Closed-app Web Push is not implemented. |

## API contract

The public origin is `https://krikbuzz-live-2mw3.onrender.com`. Replace `:id` with `demo`. Use JSON for request bodies and `Authorization: Bearer <token>` for protected routes.

| Method | Exact route | Request and result |
| --- | --- | --- |
| GET | `/api/health` | `{"status":"ok"}` |
| POST | `/api/auth/signup` | `{email,password,name}` → `{token,user}` |
| POST | `/api/auth/login` | `{email,password}` → `{token,user}` |
| GET | `/api/matches` | `{matches}` with ID, teams, status and current score |
| GET | `/api/matches/:id/balls?since=<seq>` | `{balls}` in ascending order, strictly after the cursor |
| WS | `/ws?matchId=<id>&since=<seq>` | Replays missed deliveries, then sends live JSON messages with `"type":"ball"` and increasing integer `seq` |
| POST | `/api/matches/:id/predictions` | Fan sends `{"innings":1,"over":4,"bucket":"6-10"}` before the over. Duplicate or locked picks return 409. |
| GET | `/api/matches/:id/leaderboard` | `{leaderboard}` with the top 100 fans by points, exact hits and user ID |
| POST | `/api/matches/:id/chat` | Fan sends `{text}` up to 300 characters |
| POST | `/api/matches/:id/ask` | `{question}` → `{answer,seq,provider}` |
| POST | `/api/matches/:id/simulate` | Admin only. Appends a random delivery and returns `{ball}`. |

Additional endpoints support the client. `POST /api/auth/logout` revokes a session. Under `/api/matches/:id`, `GET /state` returns the current snapshot, `GET /predictions` returns the signed-in fan's picks, `GET /chat` returns the last 60 messages and `POST /voice` accepts WebM, MP4 or Ogg audio up to 512 KiB. Other socket event types are `commentary`, `leaderboard` and `chat`.

Innings and overs start at 1. In commentary, 0.1 means the first delivery of over 1. The simulator models singles, doubles, fours, sixes, dots, wickets, wides and no-balls. Extras here add one run without consuming a legal ball. A prediction locks on the first delivery, including an extra. The fan may pick any unstarted over in the current game through the API. The UI offers the next one. Exact, adjacent and opposite buckets earn 10, 3 and 0 points. A partial final over is scored when the innings ends. Future unplayed overs are void.

## Verification

```sh
# From the project directory
npm test
npm run build
npm start

# In a second terminal
npm run check:browser
npm run check:voice
npm run check:live

# Read-only public fan-out and replay check
npm run check:live -- https://krikbuzz-live-2mw3.onrender.com
```

- `npm test` runs isolated API, cricket, replay, model routing and voice validation tests without requiring live provider keys.
- `check:browser` uses Chrome and creates a fan, a message and a pick. Run against a local test database. Screenshots go to ignored `artifacts/`. `check:voice` launches an isolated server, mock providers and a synthetic browser microphone.
- `check:live` opens 50 WebSockets on one client machine. It compares all five sequences, excludes the handshake ball from timing and reconnects for four missed balls followed by one live ball. Timestamps compare server creation with client receipt, so synchronize the clocks.

**Public check on 27 December 2026** — The deployed code at [15a0630](https://github.com/Niranjan0524/Krikbuzz-Live/commit/15a0630) passed the 50-client check. Maximum delay across 200 timed deliveries was **382 ms** in that run. Both demo logins worked in fresh, isolated Chrome contexts at 390 and 1366 pixels wide. Both received HTTP 403 on the admin route. These observations describe one test environment.

## AI usage log

### Development assistance

The following entries summarize AI-assisted work on 27 December 2026. The commit links show the resulting code. These entries describe development work separately from AI calls made by the running app.

| Work | Tool and use | Verification |
| --- | --- | --- |
| [T20 rules](https://github.com/Niranjan0524/Krikbuzz-Live/commit/6987d45) | OpenAI Codex implemented the simulator, legal-ball counting, innings transitions and prediction scoring from the brief. | Unit tests cover extras, a chase, a tie and bucket boundaries. |
| [API and storage](https://github.com/Niranjan0524/Krikbuzz-Live/commit/0b21db3) · [Replay](https://github.com/Niranjan0524/Krikbuzz-Live/commit/369e5b7) | Codex implemented Express, PostgreSQL, WebSocket replay and match-fact validation. | HTTP contracts, a duplicate-pick race and a replay race with 602 deliveries. |
| [Client](https://github.com/Niranjan0524/Krikbuzz-Live/commit/264ac40) | Codex implemented React and the PWA. OpenAI imagegen generated the stadium backdrop. | Chrome checks on desktop and mobile layouts, including offline reload. The image prompt is recorded below. |
| [Free deployment](https://github.com/Niranjan0524/Krikbuzz-Live/commit/41b06a5) · [Live checks](https://github.com/Niranjan0524/Krikbuzz-Live/commit/a85a07a) | Codex prepared the Blueprint and deployment checks. The owner selected Render and approved the free plan. | Render health, streamed deliveries and reconnect checks. |
| [AI backup](https://github.com/Niranjan0524/Krikbuzz-Live/commit/fb8a32b) · [Voice](https://github.com/Niranjan0524/Krikbuzz-Live/commit/15a0630) | Codex added Groq fallback, quota handling, microphone recording and transcript display. | Simulated rate-limit and invalid-output tests, plus a synthetic spoken question sent through the live app. |
| Submission review | Codex prepared the judging guide, diagrams and contract inventory. | Public GitHub metadata, Gitleaks history scan and isolated browser checks. |

### Runtime use

To enable Gemini, use a project with billing disabled and access to a free model. Set `GEMINI_API_KEY` and `GEMINI_ENABLED=true` on the server and restart. The default model is `gemini-3.1-flash-lite`. Override `GEMINI_MODEL` if necessary. Check [Google's provider limits](https://ai.google.dev/gemini-api/docs/rate-limits) for your account. The daily request cap defaults to 150 across the database and can be reduced. A request cap alone cannot prevent billing on a paid project. No provider calls are enabled by the Blueprint.

For an optional backup, create a [Groq key](https://console.groq.com/keys) on the Free plan and set `GROQ_API_KEY` and `GROQ_ENABLED=true` on the server. The app uses `openai/gpt-oss-20b` through Groq and caps it at 10 calls per minute per process and 100 daily across the database. Lower the latter with `GROQ_DAILY_LIMIT` as needed. Check [Groq limits](https://console.groq.com/docs/rate-limits) for your organization. The app's daily counters use UTC. Provider quotas may reset at different times.

Gemini gets the first attempt. For quota exhaustion, unavailable providers, timeouts or invalid output, the server tries Groq when enabled, then local logic. Provider errors trigger a cooldown. The first request during an outage can still wait for both timeouts.

- **Commentary** arrives with each ball as a local factual line. After commit, the model can generate variations for each outcome, using placeholders for the players. A validator rejects lines outside the outcome's allowed phrases. The server caches approved variations in memory and fills in names from subsequent deliveries. A later `commentary` event updates the existing sequence. No model call holds the match lock.
- **Ask** computes all supported facts from the current game. The model returns a field identifier or `unknown`. The server supplies the complete answer, including every number. Ties are included. A model can still choose the wrong intent. Unsupported fields are refused. Local matching handles common questions during provider outages.
- **Voice** uses the microphone over HTTPS or localhost. With Groq enabled, compatible browsers record up to 12 seconds and wait for Send before uploading to the server. The server forwards the clip to Groq Whisper for English transcription and does not persist it. Voice shares the Groq daily budget. The transcript follows the normal Ask path. The badge identifies the answer provider. Without recording support or Groq, supported browsers use their own speech recognition service, which may process audio remotely. Typing remains available.
- **Chat** uses local abuse checks and a model allow/block decision when enabled. Questions and chat message text can be sent to either enabled provider. The server excludes account credentials and profile details. Local rules can miss nuanced abuse.
- **Innings recap** uses three computed highlights on the scorecard. The model can select the lead. Timeouts leave the game running.

## Architecture and trade-offs

[ARCHITECTURE.md](ARCHITECTURE.md) includes system and replay diagrams, the data model, transaction boundaries, AI safeguards, limitations and the path to 100,000 fans.

## Free Render setup

[Open the Render Blueprint](https://render.com/deploy?repo=https://github.com/Niranjan0524/Krikbuzz-Live) in a workspace without a payment method. Review [render.yaml](render.yaml) before applying. The intended plan contains one **Free** Node web service and one **Free** Postgres database in Singapore, with no paid disk, Redis or worker. Check that both resources show zero cost. If a payment method, upgrade or other charge is required, stop. The database only allows internal connections. Automatic web service deployments are off to conserve build minutes.

Render can bill for excess bandwidth or build usage when a payment method is present. Its free web service sleeps after 15 minutes without inbound traffic and takes time to wake. The simulator runs while the process is awake. Open the link ahead of judging. Free Postgres expires after 30 days. Data will need to be exported before expiry if it must be retained. Check [Render's free limits](https://render.com/docs/free) before deploying.

After deploying, check `/api/health` and run the live test below against the HTTPS origin. A localhost measurement does not predict public latency.

## Artwork

The [stadium background](public/stadium.webp) was generated with the built-in imagegen tool and encoded as WebP. The final prompt follows.

> Photorealistic sports photography for a cricket scoreboard background. Ultra wide 3:1 panoramic view across a packed Indian cricket stadium during a thrilling night match, seen from the upper tier. Blue hour deep ink navy sky, one spectacular bright white stadium floodlight tower in the right third with delicate light rays through atmospheric haze, a second smaller one in the distance, curved terraces of blue cheering crowds dotted with lights, and a luminous emerald grass oval with tiny cricket players and a tan pitch in the lower right. All detail and interest on the right half. Left third falls into dark midnight blue shadow for overlay. Dramatic cinematic professional editorial photo, rich saturated blues, crisp detail. No typography, signage, brands, graphics, or watermark.
