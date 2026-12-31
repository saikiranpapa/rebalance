import { useState } from 'react'
import { HARD_RPE } from '../agent/tools.js'

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const effort = (rpe) => (rpe >= HARD_RPE ? 'Hard' : rpe >= 5 ? 'Moderate' : 'Easy')
const fill = (rpe) => (rpe >= HARD_RPE ? 'bg-flare' : rpe >= 5 ? 'bg-flare/60' : 'bg-flare/30')

export default function Results({ result, before, targets, pins, onPins, done, onDone }) {
  const { status, analysis, recovery, plan, adjustments, errors } = result
  return (
    <div className="space-y-12">
      {status === 'stop' && (
        <Notice title="Stop training for now">
          You mentioned pain, an injury or feeling ill, so no plan was made. Rest, and see a doctor or physiotherapist
          before you train again. If you have chest pain, fainting or trouble breathing, get emergency help now.
        </Notice>
      )}
      {status === 'invalid' && (
        <Notice title="Fix these inputs to get a plan">
          {errors.map((error) => <span key={error} className="block">{error}</span>)}
        </Notice>
      )}
      {status === 'no-time' && (
        <Notice title="No training time this week">
          Add at least a few minutes and one available day to get a plan. A full week off is fine, and there is nothing to make up later.
        </Notice>
      )}
      {analysis && <Findings analysis={analysis} recovery={recovery} adjustments={adjustments} logs={result.used.logs} />}
      {status === 'analysis' && (
        <p className="text-muted">You asked a question, so only the analysis ran. Clear the request to get a plan.</p>
      )}
      {plan && <Plan result={result} pins={pins} onPins={onPins} done={done} onDone={onDone} />}
      {plan && <Comparison before={before} after={result} targets={targets} />}
      <ActionLog log={result.log} skipped={result.skipped} />
    </div>
  )
}

function Notice({ title, children }) {
  return (
    <section role="alert" className="rounded-md border-2 border-flare p-5">
      <h2>{title}</h2>
      <div className="mt-2 max-w-prose">{children}</div>
    </section>
  )
}

function WeeklyChart({ logs }) {
  const weeks = [...new Set(logs.map((log) => log.week))].sort().map((week) => {
    const rows = logs.filter((log) => log.week === week)
    const total = (key) => rows.reduce((sum, log) => sum + log[key], 0)
    return { week, planned: total('plannedMin'), done: total('actualMin') }
  })
  const longest = Math.max(...weeks.flatMap((w) => [w.planned, w.done]))
  const width = (minutes) => ({ width: `${(minutes / longest) * 100}%` })
  return (
    <figure className="mt-6">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <span className="font-display text-xl font-semibold">Planned and completed minutes</span>
        <span className="flex gap-4 text-sm text-muted">
          <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-flare" />Completed</span>
          <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-line" />Planned</span>
        </span>
      </figcaption>
      <ul className="mt-3 space-y-3">
        {weeks.map(({ week, planned, done }) => (
          <li key={week} className="grid grid-cols-[4rem_minmax(0,1fr)_6.5rem] items-center gap-3 text-sm">
            <span className="font-semibold">Week {week}</span>
            <span aria-hidden="true" className="relative h-4">
              <span className="absolute inset-y-0 left-0 rounded-r bg-line" style={width(planned)} />
              <span className="lane-fill absolute inset-y-0 left-0 rounded-r bg-flare" style={width(done)} />
            </span>
            <span className="text-right tabular-nums">{done} of {planned}</span>
          </li>
        ))}
      </ul>
    </figure>
  )
}

function LoadMeter({ load, limit }) {
  return (
    <div className="mt-4">
      <p className="flex justify-between gap-4 text-sm">
        <span className="font-semibold">Safe load used</span>
        <span className="tabular-nums">{load} of {limit}</span>
      </p>
      <div aria-hidden="true" className="mt-1 h-3 rounded-r bg-line">
        <div className="lane-fill h-full rounded-r bg-flare" style={{ width: `${Math.min(100, (load / limit) * 100)}%` }} />
      </div>
    </div>
  )
}

function Findings({ analysis, recovery, adjustments, logs }) {
  const { missed, underperformed, latestWeek } = analysis
  const stats = [
    [`${analysis.completionPct}%`, 'of planned minutes done'],
    [missed.length, 'sessions skipped'],
    [underperformed.length, 'sessions under target'],
    ...(recovery ? [[recovery.safeLoadLimit, 'safe load this week']] : []),
  ]
  const setbacks = [...missed, ...underperformed].sort((a, b) => b.week - a.week)
  return (
    <section>
      <h2>What the agent found</h2>
      {analysis.totalSessions > 0 && (
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
          {stats.map(([value, label]) => (
            <div key={label} className="flex flex-col-reverse">
              <dt className="text-sm text-muted">{label}</dt>
              <dd className="font-display text-4xl font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {logs.length > 0 && <WeeklyChart logs={logs} />}
      <p className="mt-4 max-w-prose">{analysis.pattern}</p>
      {latestWeek.week && (
        <p className="mt-2 max-w-prose text-muted">
          Week {latestWeek.week}: {latestWeek.minutes} of {latestWeek.targetMinutes} target minutes, {latestWeek.sessionsDone} of {latestWeek.targetSessions} target sessions.
        </p>
      )}
      {setbacks.length > 0 && (
        <details className="mt-3">
          <summary className="flex min-h-11 items-center font-semibold underline underline-offset-4">See {plural(setbacks.length, 'missed target')}</summary>
          <ul className="divide-y divide-line text-sm">
            {setbacks.map((log) => (
              <li key={log.id} className="flex flex-wrap justify-between gap-x-4 py-2">
                <span className="font-semibold">Week {log.week} {log.day}, {log.type}</span>
                <span className="text-muted">{log.issues ? log.issues.join(', ') : `Skipped ${log.plannedMin} min`}{log.reason && `. ${log.reason}`}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {adjustments && (
        <>
          <h3 className="mt-6 font-display text-xl font-semibold">Why we adjusted</h3>
          <ul className="mt-2 divide-y divide-line border-y border-line">
            {adjustments.map(({ title, why }) => (
              <li key={title} className="grid gap-x-6 py-3 sm:grid-cols-[15rem_1fr]">
                <span className="font-semibold">{title}</span>
                <span className="text-muted">{why}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

// Records what really happened on a day, so the days after it can adjust.
function DoneEditor({ row, done, onDone, children }) {
  const [draft, setDraft] = useState(null) // null when closed
  const [error, setError] = useState('')

  if (row.done) {
    const undo = () => {
      const { [row.day]: _, ...rest } = done
      onDone(rest)
    }
    return <button type="button" className="link -ml-2" aria-label={`Undo done for ${row.day}`} onClick={undo}>Undo</button>
  }
  const record = (minutes, effort) => {
    const { name, type, duration, intensity, catchUp } = row
    onDone({ ...done, [row.day]: { minutes, effort, planned: { name, type, duration, intensity, catchUp } } })
    setDraft(null)
  }
  function save(event) {
    event.preventDefault()
    const minutes = Number(draft.minutes)
    const effort = Number(draft.effort)
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 300) return setError('Enter whole minutes from 1 to 300.')
    if (!Number.isInteger(effort) || effort < 1 || effort > 10) return setError('Enter effort from 1 to 10.')
    record(minutes, effort)
  }
  if (!draft)
    return (
      <div className="-ml-2 flex flex-wrap">
        <button type="button" className="link" aria-label={`Mark ${row.day} as done`} onClick={() => { setError(''); setDraft({ minutes: String(row.duration), effort: String(row.intensity) }) }}>Mark as done</button>
        {children}
      </div>
    )
  const field = (key, label, max) => (
    <label className="grid gap-1 text-sm text-muted">
      {label}
      <input className="field max-w-28" type="number" inputMode="numeric" min="1" max={max} value={draft[key]} onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} />
    </label>
  )
  return (
    <form noValidate onSubmit={save} className="mt-2">
      <div className="flex flex-wrap items-end gap-2">
        {field('minutes', 'Minutes done', 300)}
        {field('effort', 'Effort, 1 to 10', 10)}
        <button type="submit" className="chip chip-on">Save</button>
        <button type="button" className="chip" onClick={() => record(0, row.intensity)}>I skipped it</button>
        <button type="button" className="link" onClick={() => setDraft(null)}>Cancel</button>
      </div>
      {error && <p role="alert" className="mt-1 text-sm text-flare">{error}</p>}
    </form>
  )
}

function MinutesEditor({ row, pins, onPins }) {
  const [draft, setDraft] = useState(null) // null when closed
  const [error, setError] = useState('')
  const pinned = pins[row.day] !== undefined

  function save(event) {
    event.preventDefault()
    const minutes = Number(draft)
    if (!Number.isInteger(minutes) || minutes < 10 || minutes > 300) return setError('Enter whole minutes from 10 to 300.')
    onPins({ ...pins, [row.day]: minutes })
    setDraft(null)
    setError('')
  }
  function reset() {
    const { [row.day]: _, ...rest } = pins
    onPins(rest)
  }

  if (draft === null)
    return (
      <div>
        <button type="button" className="link" aria-label={`Change minutes for ${row.day}`} onClick={() => setDraft(String(row.duration))}>Change minutes</button>
        {pinned && <button type="button" className="link" aria-label={`Undo your change for ${row.day}`} onClick={reset}>Undo my change</button>}
      </div>
    )
  return (
    <form noValidate onSubmit={save} className="mt-2">
      <div className="flex items-center gap-2">
        <input autoFocus className="field max-w-24" type="number" inputMode="numeric" min="10" max="300" step="5" aria-label={`Minutes for ${row.day}`} value={draft} onChange={(event) => setDraft(event.target.value)} />
        <button type="submit" className="chip chip-on">Set minutes</button>
        <button type="button" className="link" onClick={() => { setDraft(null); setError('') }}>Cancel</button>
      </div>
      {error && <p role="alert" className="mt-1 text-sm text-flare">{error}</p>}
    </form>
  )
}

function Plan({ result, pins, onPins, done, onDone }) {
  const { plan, totals, safety, timeNote } = result
  const longest = Math.max(60, ...plan.map((row) => row.duration))
  return (
    <section>
      <div className="flex flex-wrap items-baseline justify-between gap-x-6">
        <h2>Your 7-day plan</h2>
        <p className="tabular-nums text-muted">{plural(totals.sessions, 'session')}, {totals.minutes} min, load {totals.load}</p>
      </div>
      {totals.sessions === 0 && !plan.some((row) => row.done) && <p className="mt-3">Nothing fits inside your time and safe load limit, so this is a full rest week.</p>}
      {totals.sessions > 0 && <LoadMeter load={totals.load} limit={result.recovery.safeLoadLimit} />}
      {totals.sessions > 0 && <p className="mt-3 max-w-prose">{timeNote}</p>}
      <ol className="mt-4 border-t-2 border-edge">
        {plan.map((row) => (
          <li key={row.day} className="grid grid-cols-[3.25rem_minmax(0,1fr)] border-b-2 border-edge py-3">
            <span className={`font-display text-2xl font-extrabold italic leading-tight ${row.duration ? '' : 'text-muted'}`}>{row.day}</span>
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                <span className={row.duration ? 'text-lg font-semibold' : 'text-muted'}>{row.name}{row.done && <span className="ml-2 text-sm font-semibold text-flare">{row.duration ? 'Done' : 'Skipped'}</span>}</span>
                {row.duration > 0 && (
                  <span className="text-sm tabular-nums">{row.type}, {row.duration} min, {effort(row.intensity).toLowerCase()} (RPE {row.intensity})</span>
                )}
              </div>
              {row.duration > 0 && (
                <div aria-hidden="true" className="my-2 h-3 bg-turf">
                  <div className={`lane-fill h-full ${fill(row.intensity)}`} style={{ width: `${(row.duration / longest) * 100}%` }} />
                </div>
              )}
              <p className="text-sm text-muted">{row.reason}</p>
              {(row.duration > 0 || row.done) && (
                <DoneEditor row={row} done={done} onDone={onDone}>
                  <MinutesEditor row={row} pins={pins} onPins={onPins} />
                </DoneEditor>
              )}
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-sm text-muted">
        Longer bar means more minutes, brighter means harder. RPE is effort from 1 to 10. Load is minutes × RPE.
      </p>
      <details className="mt-2">
        <summary className="flex min-h-11 items-center font-semibold underline underline-offset-4">
          {safety.repaired ? 'Safety check repaired this plan' : `Passed all ${safety.checks.length} safety checks`}
        </summary>
        <ul className="divide-y divide-line text-sm">
          {safety.checks.map((check) => (
            <li key={check.rule} className="flex flex-wrap justify-between gap-x-4 py-2">
              <span>{check.rule} <span className="text-muted">({check.limit})</span></span>
              <span className="font-semibold">{check.status === 'passed' ? 'Passed' : check.repairs.join('; ')}</span>
            </li>
          ))}
        </ul>
      </details>
    </section>
  )
}

function changedInputs(a, b, targets) {
  const show = {
    hours: (v) => `${v} h`,
    days: (v) => v.join(', '),
    fatigue: (v) => v,
    focus: (v) => v,
    goal: (v) => targets[v].label,
    pins: (v) => Object.entries(v).map(([day, minutes]) => `${day} ${minutes} min`).join(', ') || 'none',
    done: (v) => Object.entries(v).map(([day, { minutes }]) => (minutes ? `${day} ${minutes} min` : `${day} skipped`)).join(', ') || 'none',
  }
  const label = { pins: 'Your minutes', done: 'Days done' }
  const list = Object.keys(show)
    .filter((key) => JSON.stringify(a[key]) !== JSON.stringify(b[key]))
    .map((key) => `${label[key] ?? key[0].toUpperCase() + key.slice(1)}: ${show[key](a[key])} → ${show[key](b[key])}`)
  if (JSON.stringify(a.logs) !== JSON.stringify(b.logs)) list.push('Recent workouts edited')
  return list
}

function Comparison({ before, after, targets }) {
  if (!before)
    return (
      <section>
        <h2>Before and after</h2>
        <p className="mt-2 text-muted">Change any input and the old and new plans will appear side by side here.</p>
      </section>
    )
  const metrics = [['Sessions', 'sessions'], ['Minutes', 'minutes'], ['Load', 'load'], ['Hard sessions', 'hardSessions'], ['Rest days', 'restDays']]
  const text = (row) => (row.duration ? `${row.name}, ${row.duration} min` : row.done ? 'Skipped' : 'Rest')
  const days = after.plan.map((row, i) => ({ day: row.day, from: text(before.plan[i]), to: text(row) }))
  const samePlan = days.every((d) => d.from === d.to)
  const cell = 'py-2 pr-3 text-left align-top'
  const row = (label, from, to) => (
    <tr key={label} className="border-t border-line">
      <th scope="row" className={`${cell} font-semibold`}>{label}</th>
      <td className={`${cell} text-muted`}>{from}</td>
      <td className={`${cell} ${from === to ? 'text-muted' : 'font-semibold text-flare'}`}>{to}</td>
    </tr>
  )
  return (
    <section>
      <h2>Before and after</h2>
      <ul className="mt-2">{changedInputs(before.used, after.used, targets).map((change) => <li key={change}>{change}</li>)}</ul>
      {samePlan && <p className="mt-2 text-muted">The plan stays the same with this change.</p>}
      <table className="mt-3 w-full table-fixed text-sm tabular-nums">
        <thead>
          <tr>
            <th className={`${cell} w-20 sm:w-36`}><span className="sr-only">Item</span></th>
            <th scope="col" className={cell}>Before</th>
            <th scope="col" className={cell}>After</th>
          </tr>
        </thead>
        <tbody>
          {metrics.map(([label, key]) => row(label, before.totals[key], after.totals[key]))}
          {days.map((d) => row(d.day, d.from, d.to))}
        </tbody>
      </table>
    </section>
  )
}

function ActionLog({ log, skipped }) {
  const time = (ms) => (ms < 0.1 ? 'under 0.1 ms' : `${ms.toFixed(1)} ms`)
  return (
    <section>
      <h2>Action log</h2>
      <ol className="mt-3 divide-y divide-line border-y border-line">
        {log.map((entry) => (
          <li key={entry.step} className="grid grid-cols-[2rem_minmax(0,1fr)] py-4">
            <span className="font-display text-xl font-semibold text-flare">{entry.step}</span>
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                <code className="font-semibold">{entry.tool}</code>
                <span className="text-sm tabular-nums text-muted">{time(entry.durationMs)}</span>
              </div>
              <p className="mt-1 text-sm text-muted">{entry.why}</p>
              <p className="mt-1">{entry.summary}</p>
              <details>
                <summary className="flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">Input and result data</summary>
                <Json label="Input" value={entry.input} />
                <Json label="Result" value={entry.output} />
              </details>
            </div>
          </li>
        ))}
      </ol>
      {skipped.length > 0 && (
        <p className="mt-3 text-sm text-muted">
          Not run: {skipped.map((s) => s.tool).join(', ')}. {skipped[0].why}
        </p>
      )}
    </section>
  )
}

function Json({ label, value }) {
  return (
    <div className="mb-3">
      <p className="text-sm text-muted">{label}</p>
      <pre tabIndex={0} className="mt-1 max-h-72 overflow-auto rounded-md bg-turf p-3 text-xs">{JSON.stringify(value, null, 2)}</pre>
    </div>
  )
}
