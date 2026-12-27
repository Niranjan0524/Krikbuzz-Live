# Krikbuzz Live

**[Open the live demo](https://krikbuzz-live-2mw3.onrender.com)** · [API health](https://krikbuzz-live-2mw3.onrender.com/api/health)

The free Render service can take about a minute to wake. The free database is scheduled to expire on 26 January 2027.

A phone-first T20 simulator with a shared, replayable live feed. India bat first at Wankhede, Australia chase, and the next game starts automatically. The player lineups, toss and deliveries are simulated. No live sports data subscription is needed.

![Desktop match centre with live commentary and predictions](docs/desktop.webp)

## Try it locally

Use Node 24.15+ and npm. The local checks ran on Node 26.15.1.

```sh
npm ci
npm run build
npm start
```

Open [localhost:3000](http://localhost:3000). The server hosts the production React bundle, API and WebSocket on one port. The default local database is PGlite in `data/`. Run one process per local data directory. For hot reload, keep the server on 3000 and run `npm run dev` in a second terminal.

- Watch without an account. Register a fan account with an eight-character or longer password for chat and predictions.
- Set `ADMIN_EMAIL` and a unique `ADMIN_PASSWORD` of at least 12 characters before starting the server to provision an admin. Use an address that has never been registered. Admins log in normally. Public signup ignores role input.
- Use a local `.env` or the hosting dashboard for configuration. See [.env.example](.env.example). Secrets never belong in the client bundle or Git.
- The default mode works without credentials. The Ask panel labels each answer with the provider used or **Local**.

## Demo in two minutes

1. Open the match on two devices. Compare the over strip and the latest ball. Filter commentary by wickets or boundaries.
2. Sign up and pick the next over. Try posting the same pick again via the API. The database rejects a duplicate. Watch the leaderboard after six legal deliveries. Your recent picks are under your name.
3. Open fan chat and send a message. An abusive message receives HTTP 422. A sixth accepted message within ten seconds is rate limited.
4. Ask “Who is the top scorer?” and “What is the weather?” Each answer references its delivery number. Tap the microphone, allow access, speak a short question, then tap Send. Cancel with X to discard the recording.
5. After loading the production build, turn off the network and reload. Open Scorecard and check the saved time. Restore the network and watch the score catch up. The bell enables wicket notifications while the app remains connected. Closed-app Web Push is not implemented.

<img src="docs/mobile.webp" width="310" alt="Mobile scoreboard and ball feed"> <img src="docs/offline.webp" width="310" alt="Saved scorecard after offline reload">

## Free Render setup

[Open the Render Blueprint](https://render.com/deploy?repo=https://github.com/Niranjan0524/Krikbuzz-Live) in a workspace without a payment method. Review [render.yaml](render.yaml) before applying. The intended plan contains one **Free** Node web service and one **Free** Postgres database in Singapore, with no paid disk, Redis or worker. Check that both resources show zero cost. If a payment method, upgrade or other charge is required, stop. The database only allows internal connections. Automatic web service deployments are off to conserve build minutes.

Render can bill for excess bandwidth or build usage when a payment method is present. Its free web service sleeps after 15 minutes without inbound traffic and takes time to wake. The simulator runs while the process is awake. Open the link ahead of judging. Free Postgres expires after 30 days. Data will need to be exported before expiry if it must be retained. Check [Render's free limits](https://render.com/docs/free) before deploying.

After deploying, check `/api/health` and run the live test below against the HTTPS origin. A localhost measurement does not predict public latency.

## Gemini, Groq and grounding

To enable Gemini, use a project with billing disabled and access to a free model. Set `GEMINI_API_KEY` and `GEMINI_ENABLED=true` on the server and restart. The default model is `gemini-3.1-flash-lite`. Override `GEMINI_MODEL` if necessary. Check [Google's provider limits](https://ai.google.dev/gemini-api/docs/rate-limits) for your account. The daily request cap defaults to 150 across the database and can be reduced. A request cap alone cannot prevent billing on a paid project. No provider calls are enabled by the Blueprint.

For an optional backup, create a [Groq key](https://console.groq.com/keys) on the Free plan and set `GROQ_API_KEY` and `GROQ_ENABLED=true` on the server. The app uses `openai/gpt-oss-20b` through Groq and caps it at 10 calls per minute per process and 100 daily across the database. Lower the latter with `GROQ_DAILY_LIMIT` as needed. Check [Groq limits](https://console.groq.com/docs/rate-limits) for your organization. The app's daily counters use UTC. Provider quotas may reset at different times.

Gemini gets the first attempt. For quota exhaustion, unavailable providers, timeouts or invalid output, the server tries Groq when enabled, then local logic. Provider errors trigger a cooldown. The first request during an outage can still wait for both timeouts.

- **Commentary** arrives with each ball as a local factual line. After commit, the model can generate variations for each outcome, using placeholders for the players. A validator rejects lines outside the outcome's allowed phrases. The server caches approved variations in memory and fills in names from subsequent deliveries. A later `commentary` event updates the existing sequence. No model call holds the match lock.
- **Ask** computes all supported facts from the current game. The model returns a field identifier or `unknown`. The server supplies the complete answer, including every number. Ties are included. A model can still choose the wrong intent. Unsupported fields are refused. Local matching handles common questions during provider outages.
- **Voice** uses the microphone over HTTPS or localhost. With Groq enabled, compatible browsers record up to 12 seconds and wait for Send before uploading to the server. The server forwards the clip to Groq Whisper for English transcription and does not persist it. Voice shares the Groq daily budget. The transcript follows the normal Ask path. The badge identifies the answer provider. Without recording support or Groq, supported browsers use their own speech recognition service, which may process audio remotely. Typing remains available.
- **Chat** uses local abuse checks and a model allow/block decision when enabled. Questions and chat message text can be sent to either enabled provider. The server excludes account credentials and profile details. Local rules can miss nuanced abuse.
- **Innings recap** uses three computed highlights on the scorecard. The model can select the lead. Timeouts leave the game running.

## Contract

The only match is `demo`. Let `M` be `/api/matches/demo`. Authenticated requests send `Authorization: Bearer <token>`.

| Route | Behavior |
| --- | --- |
| GET /api/health | Returns `{"status":"ok"}` |
| POST /api/auth/signup or /api/auth/login | JSON email and password, plus name on signup. Returns token and user |
| POST /api/auth/logout | Revokes the current session |
| GET /api/matches | Matches array with current score and sequence |
| GET M/state | Current game deliveries, recent chat and leaderboard for fast bootstrap |
| GET M/balls?since=42 | All balls with seq above 42, ordered, through a fixed snapshot |
| WS /ws?matchId=demo&since=42 | JSON ball replay and live events. Other types include chat, commentary and leaderboard |
| POST M/predictions | Fan sends `{"innings":1,"over":4,"bucket":"6-10"}`. Optional game prevents stale submissions |
| GET M/predictions | Signed-in fan's recent picks |
| GET M/leaderboard | Top 100 by points, exact hits and user ID across games |
| POST M/chat | Authenticated JSON text, up to 300 characters |
| POST M/ask | JSON question, returns answer and snapshot seq |
| POST M/voice | Short WebM, MP4 or Ogg audio body up to 512 KiB, returns transcript text when Groq is enabled |
| POST M/simulate | Admin only. Immediately appends a random delivery |

Innings and overs start at 1. In commentary, 0.1 means the first delivery of over 1. The simulator models singles, doubles, fours, sixes, dots, wickets, wides and no-balls. Extras here add one run without consuming a legal ball. A prediction locks on the first delivery, including an extra. The fan may pick any unstarted over in the current game through the API. The UI offers the next one. Exact, adjacent and opposite buckets earn 10, 3 and 0 points. A partial final over is scored when the innings ends. Future unplayed overs are void.

## Tests

```sh
npm test
npm run build
npm start
# In a second terminal with Chrome installed
npm run check:browser
npm run check:voice
npm run check:live
# Public demo
npm run check:live -- https://krikbuzz-live-2mw3.onrender.com
```

The browser test creates a fan, a chat message and a prediction. Use a test database. It writes screenshots under ignored `artifacts/`. The 50-client script is read-only. It checks five ordered balls per client, excludes the handshake ball from timing, and reconnects for four missed balls and one live ball. Remote runs require reasonably synchronized host clocks.

On 27 December 2026, commit `41b06a5` passed the public check. All 50 WebSocket clients received the same five consecutive balls. The maximum observed delay across the 200 timed deliveries was 464 ms. The reconnect test recovered all four missed balls before receiving the next live one. This was a single run from one network.

## Walkthrough for judges

**How does a reconnect catch up?** PostgreSQL is the delivery log. Each committed sequence is unique across games. The simulator and prediction writers serialize on the same match row. A socket registers its cursor before reading 256-row pages. While the replay is active, live deliveries advance the target cursor. Once the replay covers that target, the socket resumes direct sends. Duplicates are ignored, gaps trigger catch-up and slow sockets have bounded buffers. HTTP catch-up also streams in pages. See [hub.js](server/hub.js) and [the race test](test/replay.test.js).

**Why can't the AI invent the top score?** The only answer it can select for that statistic is the field `top`. Player names and runs come from reducing stored deliveries in [ai.js](server/ai.js). The API test injects a fabricated model statistic to check that it cannot reach the response.

**What breaks first at 100,000 fans?** One Node process will hit connection memory, file descriptor, event-loop and egress limits. A 500-byte event sent to 100,000 sockets is about 50 MB before framing. Reconnect storms also multiply database reads. Use multiple hubs behind a WebSocket-aware load balancer and a shared PostgreSQL database. Set the same `DATABASE_URL` and dedicated `REDIS_URL` on both nodes to enable the included pub/sub path. The transaction checks the last tick under lock so nodes share one stream. Redis carries notifications and PostgreSQL retains history. Before scaling further, add cached snapshots and recent replay pages, a durable event outbox, distributed request limits and connection/load telemetry. Test failover and tail latency under representative mobile networks. The free Blueprint runs one node.

## Artwork

The [stadium background](public/stadium.webp) was generated with the built-in imagegen tool and encoded as WebP. The final prompt follows.

> Photorealistic sports photography for a cricket scoreboard background. Ultra wide 3:1 panoramic view across a packed Indian cricket stadium during a thrilling night match, seen from the upper tier. Blue hour deep ink navy sky, one spectacular bright white stadium floodlight tower in the right third with delicate light rays through atmospheric haze, a second smaller one in the distance, curved terraces of blue cheering crowds dotted with lights, and a luminous emerald grass oval with tiny cricket players and a tan pitch in the lower right. All detail and interest on the right half. Left third falls into dark midnight blue shadow for overlay. Dramatic cinematic professional editorial photo, rich saturated blues, crisp detail. No typography, signage, brands, graphics, or watermark.
