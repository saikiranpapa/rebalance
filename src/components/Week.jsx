import { useState } from 'react'
import { DAY_NAMES, formatTime } from '../agent/reply.js'
import { HARD_RPE } from '../agent/tools.js'

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const effort = (rpe) => (rpe >= HARD_RPE ? 'hard' : rpe >= 5 ? 'medium' : 'easy')
const fill = { hard: 'bg-hard', medium: 'bg-medium', easy: 'bg-easy' }
const planned = ({ name, type, duration, intensity, catchUp }) => ({ name, type, duration, intensity, catchUp })

function Ring({ done, total }) {
  const length = 2 * Math.PI * 26
  return (
    <svg viewBox="0 0 64 64" role="img" aria-label={`${done} of ${plural(total, 'session')} done`} className="h-16 w-16 shrink-0">
      <circle cx="32" cy="32" r="26" fill="none" stroke="#e8e8ed" strokeWidth="8" />
      <circle className="ring" cx="32" cy="32" r="26" fill="none" stroke="var(--color-accent)" strokeWidth="8" strokeLinecap="round" strokeDasharray={length} strokeDashoffset={length * (1 - (total ? done / total : 0))} opacity={done ? 1 : 0} transform="rotate(-90 32 32)" />
      <text x="32" y="37" textAnchor="middle" fontSize="15" fontWeight="600" fill="currentColor">{done}/{total}</text>
    </svg>
  )
}

/** One row per day, bar length = minutes. Tap the circle to finish a day, or the row to open it. */
export default function Week({ result, before, pins, onPins, done, onDone }) {
  const [open, setOpen] = useState(null)
  const { plan, totals } = result
  const longest = Math.max(60, ...plan.map((row) => row.duration))
  const finished = plan.filter((row) => row.done && row.duration > 0).length
  const was = (row, i) => {
    const old = before?.plan[i]
    if (!old || row.done || (old.name === row.name && old.duration === row.duration)) return null
    return old.duration ? (old.name === row.name ? `was ${old.duration} min` : `was ${old.name.toLowerCase()}, ${old.duration} min`) : 'was a rest day'
  }
  const toggle = (row) => {
    const { [row.day]: marked, ...rest } = done
    onDone(marked ? rest : { ...done, [row.day]: { minutes: row.duration, effort: row.intensity, planned: planned(row) } })
  }
  return (
    <section className="card overflow-hidden">
      <div className="flex items-center justify-between gap-4 px-5 pb-3 pt-5 sm:px-6">
        <div>
          <h2>Your week</h2>
          <p className="tabular-nums text-muted">{plural(totals.sessions, 'session')}, {formatTime(totals.minutes)}</p>
        </div>
        <Ring done={finished} total={totals.sessions} />
      </div>
      <ol>
        {plan.map((row, i) => {
          const active = row.duration > 0 || row.done
          const shown = open === row.day && active
          const note = was(row, i)
          const day = DAY_NAMES[row.day]
          if (!active)
            return (
              <li key={row.day} className="ml-16 flex min-h-13 items-center gap-3 border-t border-line pr-5 text-muted">
                <span className="w-10 shrink-0 font-semibold">{row.day}</span>
                <span>Rest{note && <span className="text-accent">, {note}</span>}</span>
              </li>
            )
          return (
            <li key={row.day} className="relative">
              <button type="button" aria-pressed={!!row.done} aria-label={row.done ? `Undo ${day}` : `Finish ${day} as planned`} onClick={() => toggle(row)} className="tap absolute left-2 top-1.5 z-10 grid h-13 w-13 place-items-center rounded-full sm:left-3">
                <span className={`grid h-7 w-7 place-items-center rounded-full border-2 ${row.done ? (row.duration ? 'border-accent bg-accent text-white' : 'border-edge bg-edge text-white') : 'border-edge hover:border-accent'}`}>
                  {row.done && <svg aria-hidden="true" viewBox="0 0 16 16" className="answer h-4 w-4"><path d={row.duration ? 'M3 8.5l3.2 3.2L13 5' : 'M4 8h8'} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>}
                </span>
              </button>
              <button type="button" aria-expanded={shown} onClick={() => setOpen(shown ? null : row.day)} className="block w-full pl-16 text-left hover:bg-[#fafafc]">
                <span className="flex min-h-16 items-center gap-3 border-t border-line py-2.5 pr-5">
                  <span className="w-10 shrink-0 font-semibold">{row.day}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="font-medium leading-tight">{row.name}</span>
                      <span className="shrink-0 text-sm tabular-nums text-muted">{row.duration ? `${row.duration} min, ${effort(row.intensity)}` : 'Skipped'}</span>
                    </span>
                    <span aria-hidden="true" className="mt-2 block h-1.5 rounded-full bg-[#e8e8ed]">
                      <span className={`lane-fill block h-full rounded-full ${fill[effort(row.intensity)]}`} style={{ width: `${(row.duration / longest) * 100}%` }} />
                    </span>
                    {note && <span className="answer mt-1 block text-sm text-accent">Changed, {note}</span>}
                  </span>
                </span>
              </button>
              <div className={`fold ${shown ? 'fold-open' : ''}`} inert={!shown}>
                <div className="overflow-hidden">
                  <div className="mb-3 ml-16 mr-5 rounded-2xl bg-paper p-4">
                    <p>{row.reason}</p>
                    <DoneEditor key={String(!!row.done)} row={row} done={done} onDone={onDone}>
                      <MinutesEditor row={row} pins={pins} onPins={onPins} />
                    </DoneEditor>
                  </div>
                </div>
              </div>
            </li>
          )
        })}
      </ol>
      <p className="border-t border-line px-5 py-4 text-sm text-muted sm:px-6">Tap a circle when you finish, or a day for details.</p>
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
    onDone({ ...done, [row.day]: { minutes, effort, planned: planned(row) } })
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
        <button type="button" className="chip chip-on" aria-label={`Log ${DAY_NAMES[row.day]}`} onClick={() => { setError(''); setDraft({ minutes: String(row.duration), effort: String(row.intensity) }) }}>Log what I did</button>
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
        <button type="button" className="chip bg-white" onClick={() => record(0, row.intensity)}>I skipped it</button>
        <button type="button" className="link" onClick={() => setDraft(null)}>Cancel</button>
      </div>
      {error && <p role="alert" className="mt-1 text-sm text-alert">{error}</p>}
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
      {error && <p role="alert" className="mt-1 text-sm text-alert">{error}</p>}
    </form>
  )
}
