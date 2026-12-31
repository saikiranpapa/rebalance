import { useState } from 'react'
import { DAY_NAMES, formatTime } from '../agent/reply.js'
import { HARD_RPE } from '../agent/tools.js'

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const effort = (rpe) => (rpe >= HARD_RPE ? 'hard' : rpe >= 5 ? 'medium' : 'easy')
const fill = (rpe) => (rpe >= HARD_RPE ? 'bg-white' : rpe >= 5 ? 'bg-white/70' : 'bg-white/45')

/** The week as a running track: one lane per day, bar length = minutes. Press a lane to open it. */
export default function Week({ result, before, pins, onPins, done, onDone }) {
  const [open, setOpen] = useState(null)
  const { plan, totals } = result
  const longest = Math.max(60, ...plan.map((row) => row.duration))
  const was = (row, i) => {
    const old = before?.plan[i]
    if (!old || row.done || (old.name === row.name && old.duration === row.duration)) return null
    return old.duration ? (old.name === row.name ? `was ${old.duration} min` : `was ${old.name.toLowerCase()}, ${old.duration} min`) : 'was a rest day'
  }
  return (
    <section>
      <div className="flex flex-wrap items-baseline justify-between gap-x-6">
        <h2 className="text-3xl">Your week</h2>
        <p className="tabular-nums text-muted">{plural(totals.sessions, 'session')}, {formatTime(totals.minutes)}</p>
      </div>
      <ol className="mt-3 divide-y-2 divide-white/80 overflow-hidden rounded-md bg-track text-white">
        {plan.map((row, i) => {
          const active = row.duration > 0 || row.done
          const shown = open === row.day && active
          const note = was(row, i)
          const lane = (
            <>
              <span className={`w-13 shrink-0 font-display text-3xl font-extrabold italic leading-none ${row.duration ? '' : 'opacity-75'}`}>{row.day}</span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-3">
                  <span className={row.duration ? 'font-semibold leading-tight' : ''}>{row.done && !row.duration ? `Skipped: ${row.name}` : row.name}</span>
                  {row.duration > 0 && <span className="shrink-0 text-sm tabular-nums">{row.done && 'Done, '}{row.duration} min, {effort(row.intensity)}</span>}
                </span>
                {row.duration > 0 && (
                  <span aria-hidden="true" className="mt-2 block h-2 rounded-full bg-track-deep">
                    <span className={`lane-fill block h-full rounded-full ${fill(row.intensity)}`} style={{ width: `${(row.duration / longest) * 100}%` }} />
                  </span>
                )}
                {note && <span className="mt-1 block text-sm">Changed, {note}</span>}
              </span>
            </>
          )
          const layout = 'flex min-h-16 w-full items-center gap-4 px-4 py-3 text-left'
          return (
            <li key={row.day}>
              {active ? (
                <button type="button" aria-expanded={shown} onClick={() => setOpen(shown ? null : row.day)} className={`lane ${layout} hover:bg-track-deep`}>
                  {lane}
                  <svg aria-hidden="true" viewBox="0 0 12 12" className={`h-3 w-3 shrink-0 ${shown ? 'rotate-180' : ''}`}><path d="M1 3.5l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" /></svg>
                </button>
              ) : <div className={layout}>{lane}</div>}
              {shown && (
                <div className="mx-2 mb-2 rounded bg-white p-4 text-ink">
                  <p>{row.reason}</p>
                  <DoneEditor row={row} done={done} onDone={onDone}>
                    <MinutesEditor row={row} pins={pins} onPins={onPins} />
                  </DoneEditor>
                </div>
              )}
            </li>
          )
        })}
      </ol>
      <p className="mt-2 text-sm text-muted">Press a day to see why it is there, or to mark it as done.</p>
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
    return <button type="button" className="link -ml-2" aria-label={`Undo done for ${DAY_NAMES[row.day]}`} onClick={undo}>Undo</button>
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
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className="chip chip-on" aria-label={`Mark ${DAY_NAMES[row.day]} as done`} onClick={() => { setError(''); setDraft({ minutes: String(row.duration), effort: String(row.intensity) }) }}>Mark as done</button>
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
      {error && <p role="alert" className="mt-1 text-sm text-track">{error}</p>}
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
        <button type="button" className="link" aria-label={`Change minutes for ${DAY_NAMES[row.day]}`} onClick={() => setDraft(String(row.duration))}>Change minutes</button>
        {pinned && <button type="button" className="link" aria-label={`Undo your change for ${DAY_NAMES[row.day]}`} onClick={reset}>Undo my change</button>}
      </div>
    )
  return (
    <form noValidate onSubmit={save} className="mt-2">
      <div className="flex items-center gap-2">
        <input autoFocus className="field max-w-24" type="number" inputMode="numeric" min="10" max="300" step="5" aria-label={`Minutes for ${DAY_NAMES[row.day]}`} value={draft} onChange={(event) => setDraft(event.target.value)} />
        <button type="submit" className="chip chip-on">Set minutes</button>
        <button type="button" className="link" onClick={() => { setDraft(null); setError('') }}>Cancel</button>
      </div>
      {error && <p role="alert" className="mt-1 text-sm text-track">{error}</p>}
    </form>
  )
}
