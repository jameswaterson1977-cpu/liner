"use client";

import { useEffect, useMemo, useState } from "react";
import { Artwork } from "@/components/ui/Artwork";
import { formatDate, formatNumber } from "@/lib/format";
import { db, fmtDate, KINDS, NOUN, view, type Kind } from "@/lib/games/data";
import * as G from "@/lib/games/generators";
import * as H from "@/lib/games/generators2";
import { scoreClues, scoreMatch, scoreOrder, scoreWhen, whenTolerance } from "@/lib/games/scoring";
import { Feedback, EntityPicker, ItemCard, SortableList, type CardState } from "./GameUi";
import type { RoundImpl, RoundProps } from "./GameShell";

const day = (ts: number) => new Date(ts * 1000).toISOString().slice(0, 10);
const localDate = (v: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() / 1000 : null;
};

/* ------------------------------------------------------------ 2. connection */

function ConnectionRound({ q, data, resolve }: RoundProps<G.ConnectionQ>) {
  const [picked, setPicked] = useState<number | null>(null);
  const [hint, setHint] = useState(false);
  const done = picked !== null;
  const choose = (i: number) => {
    if (done) return;
    setPicked(i);
    const ok = i === q.answer;
    resolve({ points: ok ? (hint ? 70 : 100) : 0, correct: ok });
  };
  return (
    <div>
      <p className="mb-3 font-display text-lg font-bold">What connects these four?</p>
      <div className="grid gap-2 sm:grid-cols-2">{q.items.map((id) => <ItemCard key={id} data={data} kind={q.kind} id={id} />)}</div>
      <div className="mt-4">
        {hint ? <p className="rounded border border-line bg-wash px-3 py-2 text-sm">Hint: {q.hint}</p> : !done && <button type="button" className="btn" onClick={() => setHint(true)}>Show a hint (costs 30 points)</button>}
      </div>
      <div className="mt-4 grid gap-2">
        {q.options.map((text, i) => {
          const state = !done ? "idle" : i === q.answer ? "correct" : i === picked ? "wrong" : "dim";
          return <button key={i} type="button" disabled={done} onClick={() => choose(i)} className={`rounded border p-3 text-left ${state === "correct" ? "border-cobalt bg-cobalt-soft game-pop" : state === "wrong" ? "border-rose bg-rose/5 game-shake" : state === "dim" ? "border-line opacity-50" : "border-line bg-surface hover:border-ink"}`}>{text}</button>;
        })}
      </div>
      {done && (
        <Feedback correct={picked === q.answer} title={picked === q.answer ? "Correct!" : "Not quite."}>
          <p>{q.correctText}.</p>
          <ul className="list-disc pl-5">{q.evidence.map((e) => <li key={e}>{e}</li>)}</ul>
        </Feedback>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ 3. odd one out */

function OddRound({ q, data, resolve }: RoundProps<G.OddQ>) {
  const [picked, setPicked] = useState<number | null>(null);
  const choose = (i: number) => {
    if (picked !== null) return;
    setPicked(i);
    resolve({ points: i === q.odd ? 100 : 0, correct: i === q.odd });
  };
  return (
    <div>
      <p className="mb-3 font-display text-lg font-bold">{q.statement}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {q.items.map((id, i) => {
          const state: CardState = picked === null ? "idle" : i === q.odd ? "correct" : i === picked ? "wrong" : "dim";
          return <ItemCard key={id} data={data} kind={q.kind} id={id} onClick={() => choose(i)} disabled={picked !== null} state={state} />;
        })}
      </div>
      {picked !== null && (
        <Feedback correct={picked === q.odd} title={picked === q.odd ? "You spotted it!" : "That one fits. The odd one out is highlighted."}>
          <ul className="list-disc pl-5">{q.explain.map((e) => <li key={e}>{e}</li>)}</ul>
        </Feedback>
      )}
    </div>
  );
}

/* ------------------------------------------------- 4 & 6. ordering questions */

function OrderRound({ q, data, resolve }: RoundProps<G.OrderQ>) {
  const [order, setOrder] = useState(() => q.items.map((_, i) => i));
  const [result, setResult] = useState<{ points: number; exact: number } | null>(null);
  const submit = () => {
    const r = scoreOrder(order.map(String), q.correct.map(String));
    setResult(r);
    resolve({ points: r.points, correct: r.points >= 60 });
  };
  return (
    <div>
      <p className="mb-1 font-display text-lg font-bold">{q.prompt}</p>
      <p className="mb-3 text-sm text-muted">Drag items, or use the arrows. Put your first pick at the top.</p>
      <SortableList
        order={order}
        setOrder={setOrder}
        disabled={result !== null}
        render={(idx) => <ItemCard data={data} kind={q.kind} id={q.items[idx].id} extra={result ? q.items[idx].valueLabel : undefined} />}
        markers={(pos) => (result ? <span className={`text-lg ${order[pos] === q.correct[pos] ? "text-cobalt" : "text-rose"}`} aria-label={order[pos] === q.correct[pos] ? "Correct position" : "Wrong position"}>{order[pos] === q.correct[pos] ? "✓" : "✗"}</span> : null)}
      />
      {!result ? (
        <button type="button" className="btn btn-primary mt-4" onClick={submit}>Lock in my order</button>
      ) : (
        <Feedback correct={result.points >= 60} title={`${result.exact} of ${q.items.length} in the right place: ${result.points} points`}>
          <p>The correct order:</p>
          <ol className="list-decimal pl-5">{q.correct.map((i) => <li key={i}>{view(data, q.kind, q.items[i].id).title}: {q.items[i].valueLabel}</li>)}</ol>
        </Feedback>
      )}
    </div>
  );
}

/* ---------------------------------------------------------- 5. blind + 11 detective */

function ClueRound({ title, kind, id, clues, data, resolve, perClue, perWrong, renderClue }: { title: string; kind: Kind; id: number; clues: number; data: RoundProps<G.BlindQ>["data"]; resolve: RoundProps<G.BlindQ>["resolve"]; perClue: number; perWrong: number; renderClue: (i: number) => React.ReactNode }) {
  const [shown, setShown] = useState(1);
  const [wrong, setWrong] = useState(0);
  const [state, setState] = useState<"playing" | "solved" | "gaveUp">("playing");
  const [message, setMessage] = useState<string | null>(null);
  const guess = (gKind: Kind, gId: number) => {
    if (state !== "playing") return;
    if (gKind === kind && gId === id) {
      setState("solved");
      resolve({ points: scoreClues(shown, wrong, perClue, perWrong), correct: true });
    } else {
      setWrong((w) => w + 1);
      setMessage(`Not “${view(data, gKind, gId).title}”. That costs ${perWrong} points.`);
    }
  };
  const giveUp = () => {
    setState("gaveUp");
    resolve({ points: 0, correct: false });
  };
  return (
    <div>
      <p className="mb-3 font-display text-lg font-bold">{title}</p>
      <ol className="space-y-2">
        {Array.from({ length: shown }, (_, i) => <li key={i} className="rounded border border-line bg-surface p-3 text-sm game-pop">{renderClue(i)}</li>)}
      </ol>
      {state === "playing" ? (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {shown < clues && <button type="button" className="btn" onClick={() => setShown(shown + 1)}>Reveal another clue (−{perClue})</button>}
            <button type="button" className="btn btn-quiet" onClick={giveUp}>Give up</button>
            <span className="text-sm text-muted">Worth {scoreClues(shown, wrong, perClue, perWrong)} points now</span>
          </div>
          <div className="mt-4 max-w-md"><EntityPicker data={data} kinds={[kind]} onPick={guess} placeholder={`Guess the ${NOUN[kind].one}…`} /></div>
          {message && <p className="mt-2 text-sm text-rose game-shake">{message}</p>}
        </>
      ) : (
        <Feedback correct={state === "solved"} title={state === "solved" ? `Got it with ${shown} ${shown === 1 ? "clue" : "clues"}!` : "The answer was:"}>
          <ItemCard data={data} kind={kind} id={id} />
        </Feedback>
      )}
    </div>
  );
}

function BlindRound({ q, data, resolve }: RoundProps<G.BlindQ>) {
  return (
    <ClueRound
      title={`Which ${NOUN[q.kind].one} from your history is this?`}
      kind={q.kind}
      id={q.id}
      clues={q.clues.length}
      data={data}
      resolve={resolve}
      perClue={12}
      perWrong={8}
      renderClue={(i) => {
        const c = q.clues[i];
        return (
          <div className="flex items-center gap-3">
            {c.art ? <Artwork art={c.art} name="?" size={96} imageSize="300x300" /> : null}
            <span><span className="block text-xs text-muted">Clue {i + 1}: {c.title}</span>{c.text && <span className="text-base font-medium">{c.text}</span>}</span>
          </div>
        );
      }}
    />
  );
}

function DetectiveRound({ q, data, resolve }: RoundProps<G.DetectiveQ>) {
  return (
    <ClueRound
      title={`Case file: one ${NOUN[q.kind].one} in your library matches every clue. Name it.`}
      kind={q.kind}
      id={q.id}
      clues={q.clues.length}
      data={data}
      resolve={resolve as RoundProps<G.BlindQ>["resolve"]}
      perClue={15}
      perWrong={10}
      renderClue={(i) => <span><span className="block text-xs text-muted">Clue {i + 1}</span><span className="text-base">{q.clues[i]}</span></span>}
    />
  );
}

/* ------------------------------------------------------------ 7. when did it happen */

function WhenRound({ q, data, resolve }: RoundProps<G.WhenQ>) {
  const [value, setValue] = useState("");
  const [result, setResult] = useState<{ points: number; daysOff: number } | null>(null);
  const submit = () => {
    const ts = localDate(value);
    if (ts === null) return;
    const r = scoreWhen(ts, q.startTs, q.endTs, whenTolerance(data.spanDays));
    setResult(r);
    resolve({ points: r.points, correct: r.points >= 60 });
  };
  return (
    <div>
      <p className="mb-3 font-display text-lg font-bold">{q.prompt}</p>
      <div className="max-w-md"><ItemCard data={data} kind={q.kind} id={q.id} /></div>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="block"><span className="label mb-1 block">Your guess{q.resolution === "week" ? " (any day in the week counts)" : ""}</span>
          <input type="date" className="input !w-auto" min={day(q.minTs)} max={day(q.maxTs)} value={value} disabled={result !== null} onChange={(e) => setValue(e.target.value)} />
        </label>
        {!result && <button type="button" className="btn btn-primary" disabled={!value} onClick={submit}>Submit guess</button>}
      </div>
      <p className="mt-1 text-xs text-muted">Full points inside the correct {q.resolution}; points fade to zero about {Math.round(whenTolerance(data.spanDays))} days away.</p>
      {result && (
        <Feedback correct={result.points >= 60} title={result.daysOff === 0 ? "Spot on!" : `${formatNumber(result.daysOff)} ${result.daysOff === 1 ? "day" : "days"} off: ${result.points} points`}>
          <p>{q.detail}</p>
          {q.resolution === "week" && <p>The week ran from {fmtDate(q.startTs)} to {fmtDate(q.endTs)}.</p>}
        </Feedback>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ 8. statistician */

function StatementRound({ q, resolve }: RoundProps<G.StatementQ>) {
  const [picked, setPicked] = useState<boolean | null>(null);
  const choose = (v: boolean) => {
    if (picked !== null) return;
    setPicked(v);
    resolve({ points: v === q.truth ? 100 : 0, correct: v === q.truth });
  };
  return (
    <div>
      <p className="rounded border border-line bg-surface p-5 font-display text-xl font-bold">{q.statement}</p>
      <div className="mt-4 grid grid-cols-2 gap-3">
        {[true, false].map((v) => (
          <button key={String(v)} type="button" disabled={picked !== null} onClick={() => choose(v)} className={`rounded border p-4 text-lg font-semibold ${picked === null ? "border-line bg-surface hover:border-ink" : v === q.truth ? "border-cobalt bg-cobalt-soft game-pop" : v === picked ? "border-rose bg-rose/5 game-shake" : "border-line opacity-50"}`}>{v ? "True" : "False"}</button>
        ))}
      </div>
      {picked !== null && <Feedback correct={picked === q.truth} title={`It's ${q.truth ? "true" : "false"}.`}><p>{q.explanation}</p></Feedback>}
    </div>
  );
}

/* ------------------------------------------------------------ 9. match the numbers */

function MatchRound({ q, data, resolve }: RoundProps<G.MatchQ>) {
  const [assign, setAssign] = useState<Record<number, number>>({});
  const [selected, setSelected] = useState<number | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [result, setResult] = useState<{ right: number; points: number } | null>(null);
  useEffect(() => {
    if (result) return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [result]);
  const taken = new Set(Object.values(assign));
  const pickItem = (i: number) => {
    if (result) return;
    if (assign[i] !== undefined) {
      setAssign(({ [i]: _drop, ...rest }) => (void _drop, rest));
      setSelected(i);
    } else setSelected(i);
  };
  const pickChip = (c: number) => {
    if (result || selected === null || taken.has(c)) return;
    setAssign((a) => ({ ...a, [selected]: c }));
    setSelected(null);
  };
  const submit = () => {
    const right = q.ids.filter((_, i) => assign[i] === i).length;
    const points = scoreMatch(right, q.ids.length, seconds);
    setResult({ right, points });
    resolve({ points, correct: right >= q.ids.length - 1 });
  };
  return (
    <div>
      <div className="mb-3 flex items-baseline justify-between">
        <p className="font-display text-lg font-bold">Match each {NOUN[q.kind].one} to its {q.statLabel}.</p>
        <span className="font-mono text-sm tabular-nums text-muted" aria-label="Time">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span>
      </div>
      <p className="mb-3 text-sm text-muted">Tap an item, then tap its value. Tap a matched item to undo.</p>
      <div className="grid gap-4 md:grid-cols-2">
        <ul className="space-y-2">
          {q.ids.map((id, i) => {
            const state: CardState = result ? (assign[i] === i ? "correct" : "wrong") : selected === i ? "correct" : "idle";
            return <li key={id}><ItemCard data={data} kind={q.kind} id={id} state={state} onClick={() => pickItem(i)} disabled={result !== null} extra={assign[i] !== undefined ? q.values[assign[i]] : result ? undefined : "…"} /></li>;
          })}
        </ul>
        <ul className="grid grid-cols-2 content-start gap-2">
          {q.valueOrder.map((c) => (
            <li key={c}><button type="button" disabled={result !== null || taken.has(c) || selected === null} onClick={() => pickChip(c)} className={`w-full rounded border p-3 font-semibold ${taken.has(c) ? "border-line bg-wash text-faint" : selected !== null ? "border-ink bg-surface hover:bg-cobalt-soft" : "border-line bg-surface"}`}>{q.values[c]}</button></li>
          ))}
        </ul>
      </div>
      {!result ? <button type="button" className="btn btn-primary mt-4" disabled={Object.keys(assign).length < q.ids.length} onClick={submit}>Check my matches</button> : (
        <Feedback correct={result.right >= q.ids.length - 1} title={`${result.right} of ${q.ids.length} matched correctly in ${seconds}s: ${result.points} points`}>
          <ul className="list-disc pl-5">{q.ids.map((id, i) => <li key={id}>{view(data, q.kind, id).title}: {q.values[i]}</li>)}</ul>
        </Feedback>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ 10. chart predictor */

function PredictRound({ q, data, resolve }: RoundProps<H.PredQ>) {
  const [choice, setChoice] = useState<number | null>(null);
  const [order, setOrder] = useState(() => q.options.map((_, i) => i));
  const [rank, setRank] = useState(10);
  const [reenter, setReenter] = useState<boolean | null>(null);
  const [result, setResult] = useState<{ points: number; correct: boolean } | null>(null);
  const finish = (answer: Parameters<typeof H.scorePrediction>[1]) => {
    const r = H.scorePrediction(q, answer);
    setResult(r);
    resolve(r);
  };
  const title = (id: number) => view(data, "tracks", id).title;
  return (
    <div>
      <p className="mb-1 text-sm text-muted">The chart for the week of {q.weekLabel}</p>
      <ol className="panel mb-4 divide-y divide-line text-sm">
        {q.chart.map((e) => (
          <li key={e.id} className="flex items-center gap-3 px-3 py-1.5"><span className="w-6 text-right font-display font-bold">{e.rank}</span><span className="min-w-0 flex-1 truncate">{title(e.id)} <span className="text-muted">{view(data, "tracks", e.id).subtitle}</span></span><span className="text-muted">{e.count} plays</span></li>
        ))}
      </ol>
      <p className="mb-3 font-display text-lg font-bold">{q.prompt}</p>
      {["no1", "riser", "faller", "enter", "leave"].includes(q.type) && (
        <div className="grid gap-2 sm:grid-cols-2">
          {q.options.map((id, i) => {
            const state: CardState = !result ? "idle" : id === q.answerId ? "correct" : i === choice ? "wrong" : "dim";
            return <ItemCard key={id} data={data} kind="tracks" id={id} state={state} disabled={result !== null} onClick={() => { setChoice(i); finish({ choice: i }); }} />;
          })}
        </div>
      )}
      {q.type === "order5" && (
        <>
          <SortableList order={order} setOrder={setOrder} disabled={result !== null} render={(idx) => <ItemCard data={data} kind="tracks" id={q.options[idx]} extra={result ? `next week: #${q.nextRanks[q.options[idx]]}` : undefined} />} />
          {!result && <button type="button" className="btn btn-primary mt-4" onClick={() => finish({ order })}>Lock in my prediction</button>}
        </>
      )}
      {q.type === "position" && (
        <div className="max-w-md">
          <ItemCard data={data} kind="tracks" id={q.options[0]} />
          <label className="mt-3 block"><span className="label mb-1 block">Predicted position next week: <strong>#{rank}</strong></span>
            <input type="range" min={1} max={q.maxRank} value={rank} disabled={result !== null} onChange={(e) => setRank(Number(e.target.value))} className="w-full" />
          </label>
          {!result && <button type="button" className="btn btn-primary mt-3" onClick={() => finish({ rank })}>Submit prediction</button>}
        </div>
      )}
      {q.type === "reentry" && (
        <div>
          <div className="max-w-md"><ItemCard data={data} kind="tracks" id={q.options[0]} /></div>
          <div className="mt-3 grid max-w-md grid-cols-2 gap-3">
            {[true, false].map((v) => <button key={String(v)} type="button" disabled={result !== null} onClick={() => { setReenter(v); finish({ reenter: v }); }} className={`rounded border p-3 font-semibold ${!result ? "border-line bg-surface hover:border-ink" : v === q.willReenter ? "border-cobalt bg-cobalt-soft" : v === reenter ? "border-rose bg-rose/5" : "border-line opacity-50"}`}>{v ? "Yes, it re-enters" : "No"}</button>)}
          </div>
        </div>
      )}
      {result && (
        <Feedback correct={result.correct} title={`${result.points} points`}>
          <p>The following week ({q.nextLabel}):</p>
          <ol className="mt-1 list-decimal pl-5">{q.next.map((e) => <li key={e.id}>#{e.rank} {title(e.id)} ({e.count} plays)</li>)}</ol>
          {q.type === "position" && <p>It finished at #{q.answerRank}.</p>}
          {q.type === "reentry" && <p>It {q.willReenter ? "did" : "did not"} re-enter.</p>}
        </Feedback>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ 14. artist bridge */

function BridgeRound({ q, data, cfg, resolve }: RoundProps<H.BridgeQ>) {
  const [path, setPath] = useState<number[]>([q.start]);
  const [steps, setSteps] = useState(0);
  const [end, setEnd] = useState<null | "won" | "lost">(null);
  const current = path[path.length - 1];
  const options = useMemo(() => H.bridgeOptions(data, q, current, cfg.seed), [data, q, current, cfg.seed]);
  const name = (id: number) => view(data, "artists", id).title;
  const finishWith = (outcome: "won" | "lost", n: number, reached: boolean) => {
    setEnd(outcome);
    const points = H.scoreBridge(q, n, reached);
    resolve({ points, correct: reached && points >= 60 });
  };
  const go = (id: number) => {
    const n = steps + 1;
    setPath([...path, id]);
    setSteps(n);
    if (id === q.target) finishWith("won", n, true);
    else if (n >= q.maxSteps) finishWith("lost", n, false);
  };
  const back = () => {
    if (path.length < 2) return;
    const n = steps + 1;
    setPath(path.slice(0, -1));
    setSteps(n);
    if (n >= q.maxSteps) finishWith("lost", n, false);
  };
  return (
    <div>
      <p className="mb-1 font-display text-lg font-bold">Get from {name(q.start)} to {name(q.target)}.</p>
      <p className="mb-3 text-sm text-muted">Each step must be an artist you actually played straight after (or before) the current one, within a single listening session. The shortest route takes {q.shortest} steps; you have {q.maxSteps}. Steps used: {steps}.</p>
      <ol className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        {path.map((id, i) => <li key={`${id}-${i}`} className="flex items-center gap-2"><span className={`rounded border px-2 py-1 ${i === path.length - 1 ? "border-ink font-semibold" : "border-line"}`}>{name(id)}</span>{i < path.length - 1 && <span className="text-muted">→</span>}</li>)}
        <li className="text-muted">→ ?</li>
      </ol>
      {end === null ? (
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            {options.map((o) => <ItemCard key={o.id} data={data} kind="artists" id={o.id} extra={`played back to back ${o.w} times`} onClick={() => go(o.id)} />)}
          </div>
          {options.length === 0 && <p className="text-sm text-muted">Dead end: no artists link from here.</p>}
          <div className="mt-4 flex gap-3">
            <button type="button" className="btn" disabled={path.length < 2} onClick={back}>Step back (counts as a step)</button>
            <button type="button" className="btn btn-quiet" onClick={() => finishWith("lost", steps, false)}>Give up</button>
          </div>
        </>
      ) : (
        <Feedback correct={end === "won"} title={end === "won" ? `Connected in ${steps} ${steps === 1 ? "step" : "steps"} (shortest: ${q.shortest}).` : "You didn't make it this time."}>
          <p>Score {H.scoreBridge(q, steps, end === "won")}. A shortest route has {q.shortest} steps.</p>
        </Feedback>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ 15. name that curve */

function Spark({ values, height = 120, label }: { values: number[]; height?: number; label: string }) {
  const max = Math.max(1, ...values);
  const w = 400;
  const pts = values.map((v, i) => `${(i / Math.max(1, values.length - 1)) * w},${height - 6 - (v / max) * (height - 14)}`);
  return (
    <svg viewBox={`0 0 ${w} ${height}`} className="w-full" role="img" aria-label={label} preserveAspectRatio="none">
      <polyline points={`0,${height - 6} ${pts.join(" ")} ${w},${height - 6}`} fill="#E8EAFE" stroke="none" />
      <polyline points={pts.join(" ")} fill="none" stroke="#3342F0" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      <line x1="0" x2={w} y1={height - 6} y2={height - 6} stroke="#E2E4E9" />
    </svg>
  );
}

function CurveRound({ q, data, resolve }: RoundProps<H.CurveQ>) {
  const [picked, setPicked] = useState<number | null>(null);
  const choose = (i: number) => {
    if (picked !== null) return;
    setPicked(i);
    resolve({ points: i === q.answer ? 100 : 0, correct: i === q.answer });
  };
  return (
    <div>
      <p className="mb-1 font-display text-lg font-bold">Whose listening history looks like this?</p>
      <p className="mb-3 text-sm text-muted">Scrobbles per {q.granularity}, from {q.startLabel} to {q.endLabel}. The height is scaled to each {NOUN[q.kind].one}&apos;s own peak.</p>
      <div className="panel p-4"><Spark values={q.series[q.answer]} height={160} label="Mystery listening curve" /></div>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        {q.options.map((id, i) => {
          const state: CardState = picked === null ? "idle" : i === q.answer ? "correct" : i === picked ? "wrong" : "dim";
          return <ItemCard key={id} data={data} kind={q.kind} id={id} state={state} disabled={picked !== null} onClick={() => choose(i)} />;
        })}
      </div>
      {picked !== null && (
        <Feedback correct={picked === q.answer} title={picked === q.answer ? "You know your own listening!" : `That was ${view(data, q.kind, q.options[q.answer]).title}.`}>
          <div className="grid grid-cols-2 gap-3">
            {q.options.map((id, i) => (
              <div key={id} className={`rounded border p-2 ${i === q.answer ? "border-cobalt" : "border-line"}`}>
                <Spark values={q.series[i]} height={60} label={`Curve for ${view(data, q.kind, id).title}`} />
                <p className="truncate text-xs">{view(data, q.kind, id).title}{i === q.answer ? " (the answer)" : ""}</p>
              </div>
            ))}
          </div>
        </Feedback>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------- registry */

export const ROUND_IMPLS = {
  connection: { make: (d, r, diff, kind) => G.makeConnection(d, r, diff, kind), Round: ConnectionRound } as RoundImpl<G.ConnectionQ>,
  "odd-one-out": { make: (d, r, diff, kind) => G.makeOdd(d, r, diff, kind), Round: OddRound } as RoundImpl<G.OddQ>,
  chronological: { make: (d, r, diff) => G.makeChronological(d, r, diff, "any"), Round: OrderRound } as RoundImpl<G.OrderQ>,
  blind: { make: (d, r, diff) => G.makeBlind(d, r, diff), Round: BlindRound } as RoundImpl<G.BlindQ>,
  "rank-them": { make: (d, r, diff, kind) => G.makeRankThem(d, r, diff, kind), Round: OrderRound } as RoundImpl<G.OrderQ>,
  when: { make: (d, r, diff) => G.makeWhen(d, r, diff), Round: WhenRound } as RoundImpl<G.WhenQ>,
  statistician: { make: (d, r, diff) => G.makeStatement(d, r, diff), Round: StatementRound } as RoundImpl<G.StatementQ>,
  match: { make: (d, r, diff, kind) => G.makeMatch(d, r, diff, kind), Round: MatchRound } as RoundImpl<G.MatchQ>,
  "chart-predictor": { make: (d, r, diff) => H.makePrediction(d, r, diff), Round: PredictRound } as RoundImpl<H.PredQ>,
  detective: { make: (d, r, diff, kind) => G.makeDetective(d, r, diff, kind), Round: DetectiveRound } as RoundImpl<G.DetectiveQ>,
  bridge: { make: (d, r, diff) => H.makeBridge(d, r, diff), Round: BridgeRound } as RoundImpl<H.BridgeQ>,
  curve: { make: (d, r, diff) => H.makeCurve(d, r, diff, r() < 0.8 ? "artists" : "tracks"), Round: CurveRound } as RoundImpl<H.CurveQ>,
};
void KINDS; void db; void formatDate;
