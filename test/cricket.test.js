import test from "node:test";
import assert from "node:assert/strict";
import { deliver, windowFor, points, scorecard } from "../shared/cricket.js";
function play(...outcomes) {
  const balls = [];
  for (const x of outcomes) balls.push(deliver(balls, x));
  return balls;
}
test("extras lock the over, add to totals and do not consume a legal delivery", () => {
  const balls = play("wd", "nb", 4, 1, 0, 0, 0, 1);
  assert.equal(windowFor(balls[0]).over, 2);
  assert.equal(balls[6].overEnd, false);
  assert.equal(balls[7].overEnd, true);
  assert.deepEqual(balls[7].score, {
    runs: 8,
    wickets: 0,
    overs: "1.0",
    runRate: "8.00",
    legalBalls: 6,
  });
  assert.equal(scorecard(balls)[0].extras, 2);
  assert.equal(balls[4].batter, balls[7].batter);
  assert.equal(deliver(balls, 0).batter, balls[7].batter);
});
test("all out, successful chase on wide and next game keep one sequence", () => {
  const balls = play(...Array(10).fill("W"), "wd", 1);
  assert.equal(balls[9].end, true);
  assert.equal(balls[10].matchEnd, true);
  assert.equal(balls[11].game, 2);
  assert.equal(balls[11].seq, 12);
  assert.equal(balls[11].score.runs, 1);
});
test("twenty overs then tie", () => {
  const balls = play(...Array(240).fill(1));
  assert.equal(balls[119].end, true);
  assert.equal(balls[239].matchEnd, true);
  assert.equal(balls[239].score.overs, "20.0");
});
test("bucket boundaries and distance", () => {
  assert.deepEqual(
    [5, 6, 10, 11].map((r) => points(r, "0-5")),
    [10, 3, 3, 0],
  );
  assert.deepEqual(
    [5, 6, 10, 11].map((r) => points(r, "11+")),
    [0, 3, 3, 10],
  );
});
