import { MapPin, ChevronDown, SlidersHorizontal } from "lucide-react";
import { names, overs, rate, scorecard, teams } from "../shared/cricket";
export function Chip({ b }) {
  let value = !b ? "" : b.extra || (b.wicket ? "W" : b.runs);
  return (
    <span
      className={"chip c" + value}
      aria-label={
        b ? b.extra || (b.wicket ? "wicket" : b.runs + " runs") : "pending"
      }
    >
      {value}
    </span>
  );
}
function Flag({ i }) {
  return (
    <img alt={names[i]} className="flag" src={i ? "/au.svg" : "/in.svg"} />
  );
}
export function Hero({ balls, status }) {
  const b = balls.at(-1);
  const cards = scorecard(balls);
  const i = b.innings - 1,
    s = cards[i];
  const bowler = s.bowl[b.bowler];
  const current = balls.filter(
    (x) => x.innings === b.innings && x.over === b.over,
  );
  const need = cards[0].runs + 1 - s.runs;
  const result =
    need === 1
      ? "Match tied"
      : need < 1
        ? "Australia won by " + (10 - s.wickets) + " wickets"
        : "India won by " + (need - 1) + " runs";
  const note = b.matchEnd
    ? result
    : i
      ? "Australia need " + need + " runs from " + (120 - s.legal) + " balls"
      : s.done
        ? "Australia need " + (s.runs + 1) + " to win"
        : "India won the toss and chose to bat";
  return (
    <section className="hero" aria-label="Live score">
      <div className="scenery">
        <div className="meta">
          <span className={"live " + (status === "Live" ? "" : "off")}>
            <i />
            {status}
          </span>
          <b>T20</b>
          <span className="separator">•</span>
          <span>Demo match</span>
          <span className="venue">
            <MapPin size={14} /> Wankhede Stadium, Mumbai
          </span>
        </div>
        <div className="versus" aria-live="polite">
          {[0, 1].map((j) => (
            <div key={j} className={"team " + (j === i ? "batting" : "")}>
              <div className="country">
                <Flag i={j} />
                {j ? "AUS" : "IND"}
              </div>
              {j <= i ? (
                <div className="total">
                  {cards[j].runs}/{cards[j].wickets}{" "}
                  <small>({overs(cards[j].legal)})</small>
                </div>
              ) : (
                <div className="yet">Yet to bat</div>
              )}
            </div>
          ))}
          <span className="vs">vs</span>
        </div>
        <div className="note">
          <span>{note}</span>
          <span>
            CRR <b>{rate(s.runs, s.legal)}</b>
          </span>
        </div>
      </div>
      <div className="strip">
        <div className="bats">
          {(s.done
            ? Object.keys(s.bat).slice(-2)
            : [teams[i][s.on], teams[i][s.off]]
          ).map((p, k) => (
            <div key={p}>
              {p}
              {!k && !s.done && <em>*</em>}{" "}
              <strong>
                {s.bat[p]?.runs || 0} <span>({s.bat[p]?.balls || 0})</span>
              </strong>
            </div>
          ))}
        </div>
        <div className="bowler">
          {b.bowler}
          <strong>
            {bowler.wickets}/{bowler.runs} <span>({overs(bowler.balls)})</span>
          </strong>
        </div>
        <div className="thisOver">
          <span>This over</span>
          <div>
            {current.map((x) => (
              <Chip b={x} key={x.seq} />
            ))}
            {Array.from(
              { length: 6 - current.filter((x) => x.legal).length },
              (_, j) => (
                <Chip key={"p" + j} />
              ),
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
export function Card({ balls }) {
  return scorecard(balls)
    .map((s, i) =>
      !Object.keys(s.bat).length ? null : (
        <section className="scorecard" key={i}>
          <h3>
            <Flag i={i} /> {names[i]}{" "}
            <span>
              {s.runs}/{s.wickets} ({overs(s.legal)})
            </span>
          </h3>
          <table>
            <thead>
              <tr>
                {["Batter", "R", "B", "4s", "6s", "SR"].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Object.entries(s.bat).map(([p, r]) => (
                <tr key={p}>
                  <td>
                    {p}
                    {r.out ? "" : " *"}
                  </td>
                  <td>{r.runs}</td>
                  <td>{r.balls}</td>
                  <td>{r.fours}</td>
                  <td>{r.sixes}</td>
                  <td>{((r.runs * 100) / (r.balls || 1)).toFixed(1)}</td>
                </tr>
              ))}
              <tr>
                <td>Extras</td>
                <td>{s.extras}</td>
              </tr>
            </tbody>
          </table>
          <table>
            <thead>
              <tr>
                {["Bowler", "O", "R", "W", "Econ"].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Object.entries(s.bowl).map(([p, r]) => (
                <tr key={p}>
                  <td>{p}</td>
                  <td>{overs(r.balls)}</td>
                  <td>{r.runs}</td>
                  <td>{r.wickets}</td>
                  <td>{rate(r.runs, r.balls)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {balls
            .find((b) => b.innings === i + 1 && b.highlights)
            ?.highlights.map((h) => (
              <p key={h}>{h}</p>
            ))}
        </section>
      ),
    )
    .reverse();
}
export function BallFilter({ filter, onChange }) {
  return (
    <label className="filters">
      <SlidersHorizontal size={15} />
      <select
        aria-label="Filter deliveries"
        value={filter}
        onChange={(e) => onChange(e.target.value)}
      >
        {["All balls", "Boundaries", "Wickets"].map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
      <ChevronDown size={13} />
    </label>
  );
}
export function Feed({ balls, filter }) {
  const list = balls
    .toReversed()
    .filter(
      (b) =>
        filter === "All balls" ||
        (filter === "Wickets" ? b.wicket : b.runs >= 4),
    );
  if (!list.length)
    return <p className="blank">No {filter.toLowerCase()} yet.</p>;
  return (
    <div className="feed">
      {list.map((b) => (
        <div key={b.seq}>
          {(b.overEnd || b.end) && filter === "All balls" && (
            <div className="overBar">
              <b>
                {b.end
                  ? "End of innings " + b.innings
                  : "End of over " + b.over}
              </b>
              <span>{b.overRuns} runs</span>
              <strong>
                {b.innings === 1 ? "IND" : "AUS"} {b.score.runs}/
                {b.score.wickets}
              </strong>
            </div>
          )}
          <article className="ball">
            <time>
              {b.over - 1}.{b.ball}
            </time>
            <Chip b={b} />
            <div>
              <b>
                {b.bowler} <span>to</span> {b.batter}
              </b>
              <p>{b.commentary}</p>
            </div>
          </article>
        </div>
      ))}
    </div>
  );
}
