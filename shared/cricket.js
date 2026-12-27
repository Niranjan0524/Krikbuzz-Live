export const teams = [
  [
    "Rohit Sharma",
    "Shubman Gill",
    "Virat Kohli",
    "Suryakumar Yadav",
    "Rishabh Pant",
    "Hardik Pandya",
    "Ravindra Jadeja",
    "Axar Patel",
    "Jasprit Bumrah",
    "Arshdeep Singh",
    "Kuldeep Yadav",
  ],
  [
    "Travis Head",
    "David Warner",
    "Mitchell Marsh",
    "Glenn Maxwell",
    "Marcus Stoinis",
    "Tim David",
    "Matthew Wade",
    "Pat Cummins",
    "Mitchell Starc",
    "Adam Zampa",
    "Josh Hazlewood",
  ],
];
export const names = ["India", "Australia"];
export const buckets = ["0-5", "6-10", "11+"];
export const bucketIndex = (runs) => (runs <= 5 ? 0 : runs <= 10 ? 1 : 2);
export const points = (runs, pick) =>
  [10, 3, 0][Math.abs(bucketIndex(runs) - buckets.indexOf(pick))];
export const overs = (n) => Math.floor(n / 6) + "." + (n % 6);
export const rate = (runs, balls) =>
  (balls ? (runs * 6) / balls : 0).toFixed(2);

export function emptyInnings() {
  return {
    runs: 0,
    wickets: 0,
    legal: 0,
    extras: 0,
    on: 0,
    off: 1,
    bat: {},
    bowl: {},
    overRuns: 0,
    done: false,
  };
}
export function record(s, b) {
  const batter = (s.bat[b.batter] ??= {
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
    out: false,
  });
  const bowler = (s.bowl[b.bowler] ??= { runs: 0, balls: 0, wickets: 0 });
  if (b.startsOver) s.overRuns = 0;
  s.runs += b.runs;
  s.overRuns += b.runs;
  bowler.runs += b.runs;
  if (!b.legal) {
    s.extras += b.runs;
    if (b.extra === "nb") batter.balls++;
    return;
  }
  s.legal++;
  bowler.balls++;
  batter.runs += b.runs;
  batter.balls++;
  if (b.runs === 4) batter.fours++;
  if (b.runs === 6) batter.sixes++;
  if (b.wicket) {
    s.wickets++;
    bowler.wickets++;
    batter.out = true;
    s.on = s.wickets + 1;
  }
  if (Boolean(b.runs % 2) !== (s.legal % 6 === 0))
    [s.on, s.off] = [s.off, s.on];
}
export function scorecard(balls) {
  const cards = [emptyInnings(), emptyInnings()];
  for (const b of balls) {
    const s = cards[b.innings - 1];
    record(s, b);
    s.done = b.end;
  }
  return cards;
}
export function next(last) {
  if (!last || last.matchEnd)
    return { game: (last?.game || 0) + 1, innings: 1, over: 1 };
  if (last.end) return { game: last.game, innings: 2, over: 1 };
  return {
    game: last.game,
    innings: last.innings,
    over: last.over + Number(last.overEnd),
  };
}
// Predictions remain open until the first delivery (even a wide) is committed.
export function windowFor(last) {
  const n = next(last);
  if (!last || last.overEnd || last.end) return n;
  if (n.over < 20) return { ...n, over: n.over + 1 };
  return n.innings === 1 ? { ...n, innings: 2, over: 1 } : null;
}
export function sample() {
  const x = Math.random();
  if (x < 0.028) return "wd";
  if (x < 0.042) return "nb";
  if (x < 0.096) return "W";
  if (x < 0.425) return 0;
  if (x < 0.762) return 1;
  if (x < 0.85) return 2;
  if (x < 0.955) return 4;
  return 6;
}
export function deliver(balls, outcome = sample()) {
  const last = balls.at(-1);
  const { game, innings, over } = next(last);
  const cards = scorecard(last?.matchEnd ? [] : balls);
  const s = cards[innings - 1];
  const extra = ["wd", "nb"].includes(outcome) ? outcome : null;
  const b = {
    type: "ball",
    matchId: "demo",
    seq: (last?.seq || 0) + 1,
    game,
    innings,
    over,
    ball: (s.legal % 6) + 1,
    startsOver: !last || last.overEnd || last.end,
    batter: teams[innings - 1][s.on],
    bowler: teams[2 - innings][10 - ((over - 1) % 5)],
    runs: extra ? 1 : outcome === "W" ? 0 : outcome,
    wicket: outcome === "W",
    legal: !extra,
    extra,
    at: Date.now(),
  };
  record(s, b);
  const overEnd = b.legal && s.legal % 6 === 0;
  const end =
    s.wickets === 10 ||
    s.legal === 120 ||
    (innings === 2 && s.runs > cards[0].runs);
  return {
    ...b,
    overEnd,
    end,
    matchEnd: end && innings === 2,
    overRuns: s.overRuns,
    score: {
      runs: s.runs,
      wickets: s.wickets,
      overs: overs(s.legal),
      runRate: rate(s.runs, s.legal),
      legalBalls: s.legal,
    },
  };
}
