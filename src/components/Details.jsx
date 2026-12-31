import { useState } from 'react'
import Segmented from './Segmented.jsx'
import Sheet from './Sheet.jsx'

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

export default function Details({ result, before, targets, onClose }) {
  const { analysis, recovery, plan, totals, safety, adjustments } = result
  const tabs = [
    analysis && { id: 'why', title: 'Why', view: <Findings analysis={analysis} recovery={recovery} adjustments={adjustments} logs={result.used.logs} /> },
    plan && { id: 'safety', title: 'Safety', view: <Safety safety={safety} totals={totals} limit={recovery.safeLoadLimit} /> },
    plan && { id: 'changes', title: 'Changes', view: <Comparison before={before} after={result} targets={targets} /> },
    { id: 'log', title: 'Log', view: <ActionLog log={result.log} skipped={result.skipped} /> },
  ].filter(Boolean)
  const [tab, setTab] = useState(tabs[0].id)
  const shown = tabs.find(({ id }) => id === tab) ?? tabs[0]
  return (
    <Sheet title="How it decided" onClose={onClose} header={<div className="mt-2"><Segmented label="Details" options={tabs} value={shown.id} onChange={setTab} /></div>}>
      <div key={shown.id} className="answer">{shown.view}</div>
    </Sheet>
  )
}

export function WeeklyChart({ logs }) {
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
        <span className="font-display text-lg font-semibold">Planned and completed minutes</span>
        <span className="flex gap-4 text-sm text-muted">
          <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-accent" />Completed</span>
          <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-line" />Planned</span>
        </span>
      </figcaption>
      <ul className="mt-3 space-y-3">
        {weeks.map(({ week, planned, done }) => (
          <li key={week} className="grid grid-cols-[4rem_minmax(0,1fr)_6.5rem] items-center gap-3 text-sm">
            <span className="font-semibold">Week {week}</span>
            <span aria-hidden="true" className="relative h-4">
              <span className="absolute inset-y-0 left-0 rounded-full bg-[#e8e8ed]" style={width(planned)} />
              <span className="lane-fill absolute inset-y-0 left-0 rounded-full bg-accent" style={width(done)} />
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
      <div aria-hidden="true" className="mt-1 h-3 rounded-full bg-line">
        <div className="lane-fill h-full rounded-full bg-accent" style={{ width: `${Math.min(100, (load / limit) * 100)}%` }} />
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
          <h3 className="mt-6 font-display text-lg font-semibold">Why we adjusted</h3>
          <ul className="mt-2 divide-y divide-line border-y border-line">
            {adjustments.map(({ title, why }) => (
              <li key={title} className="grid gap-x-6 py-3 sm:grid-cols-[13rem_1fr]">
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

function Safety({ safety, totals, limit }) {
  return (
    <section>
      <h2>Is it safe?</h2>
      {totals.sessions > 0 && <LoadMeter load={totals.load} limit={limit} />}
      <p className="mt-2 text-sm text-muted">Load is minutes × effort (1 to 10). The limit comes from your recent average and how tired you are.</p>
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
      <td className={`${cell} ${from === to ? 'text-muted' : 'font-semibold text-accent'}`}>{to}</td>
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
            <span className="font-display text-lg font-semibold text-accent">{entry.step}</span>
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
      <pre tabIndex={0} className="mt-1 max-h-72 overflow-auto rounded-2xl bg-paper p-3 text-xs">{JSON.stringify(value, null, 2)}</pre>
    </div>
  )
}
