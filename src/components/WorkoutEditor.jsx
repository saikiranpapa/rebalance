import { useState } from 'react'
import { DAYS } from '../agent/tools.js'

const TYPES = ['Run', 'Speed', 'Football', 'Strength', 'Conditioning', 'Recovery', 'Skills']
const REASONS = ['Schedule clash', 'Fatigue', 'Travel', 'Weather', 'Illness', 'Low motivation']
const STATUS = { completed: 'Completed', partial: 'Partly done', missed: 'Missed' }

export default function WorkoutEditor({ logs, onChange }) {
  const [week, setWeek] = useState(4)
  const [editing, setEditing] = useState(null) // the workout being edited or added
  const rows = logs.filter((log) => log.week === week).sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day))
  const isNew = editing && !logs.some((log) => log.id === editing.id)

  const save = (workout) => {
    onChange(isNew ? [...logs, workout] : logs.map((log) => (log.id === workout.id ? workout : log)))
    setEditing(null)
  }
  const editor = editing && <WorkoutForm key={editing.id} workout={editing} onSave={save} onCancel={() => setEditing(null)} />

  return (
    <section>
      <h2>Recent workouts</h2>
      <div className="mt-3 grid grid-cols-4 gap-1">
        {[1, 2, 3, 4].map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={week === n}
            onClick={() => {
              setWeek(n)
              setEditing(null)
            }}
            className={`chip px-0 ${week === n ? 'chip-on' : ''}`}
          >
            Week {n}
          </button>
        ))}
      </div>
      {!rows.length && !editing && <p className="mt-4 text-muted">No workouts in week {week}. Add one so the agent can use it.</p>}
      <ul className="mt-2 divide-y divide-line">
        {rows.map((log) =>
          editing?.id === log.id ? (
            <li key={log.id}>{editor}</li>
          ) : (
            <li key={log.id} className="flex items-center gap-1 py-2">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{log.day}, {log.type}</p>
                <p className="text-sm text-muted">
                  {log.status === 'missed'
                    ? `Missed ${log.plannedMin} min`
                    : `${log.actualMin} of ${log.plannedMin} min, effort ${log.actualRpe} of ${log.targetRpe}`}
                  {log.reason && `. ${log.reason}`}
                </p>
              </div>
              <button type="button" className="link" aria-label={`Edit ${log.day} ${log.type}`} onClick={() => setEditing(log)}>Edit</button>
              <button type="button" className="link" aria-label={`Delete ${log.day} ${log.type}`} onClick={() => onChange(logs.filter((l) => l.id !== log.id))}>Delete</button>
            </li>
          ),
        )}
      </ul>
      {isNew ? editor : (
        <button
          type="button"
          className="chip mt-2 w-full"
          onClick={() =>
            setEditing({ id: crypto.randomUUID(), week, day: 'Mon', type: 'Run', plannedMin: 45, actualMin: 45, targetRpe: 5, actualRpe: 5, status: 'completed', reason: '' })
          }
        >
          Add workout to week {week}
        </button>
      )}
    </section>
  )
}

function WorkoutForm({ workout, onSave, onCancel }) {
  const [draft, setDraft] = useState(workout)
  const [error, setError] = useState('')
  const set = (key) => (event) => setDraft({ ...draft, [key]: event.target.value })
  const missed = draft.status === 'missed'

  function submit(event) {
    event.preventDefault()
    const clean = { ...draft }
    for (const key of ['plannedMin', 'actualMin', 'targetRpe', 'actualRpe']) clean[key] = draft[key] === '' ? NaN : Number(draft[key])
    if (missed) Object.assign(clean, { actualMin: 0, actualRpe: 0 })
    if (clean.status === 'completed') clean.reason = ''
    const between = (n, min, max) => n >= min && n <= max
    if (!between(clean.plannedMin, 1, 300)) return setError('Planned minutes must be from 1 to 300.')
    if (!missed && !between(clean.actualMin, 1, 300)) return setError('Actual minutes must be from 1 to 300. If you did none, choose Missed.')
    if (!between(clean.targetRpe, 1, 10) || (!missed && !between(clean.actualRpe, 1, 10))) return setError('Effort must be from 1 to 10.')
    onSave(clean)
  }

  const select = (key, label, options) => (
    <label>
      <span className="label">{label}</span>
      <select className="field" value={draft[key]} onChange={set(key)}>
        {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
    </label>
  )
  const number = (key, label, max) => (
    <label>
      <span className="label">{label}</span>
      <input className="field" type="number" inputMode="numeric" min="1" max={max} value={draft[key]} onChange={set(key)} />
    </label>
  )
  const same = (list) => list.map((item) => [item, item])

  return (
    <form noValidate onSubmit={submit} className="my-2 grid grid-cols-2 gap-3 rounded-2xl bg-paper p-4">
      {select('day', 'Day', same(DAYS))}
      {select('type', 'Type', same(TYPES))}
      {select('status', 'Status', Object.entries(STATUS))}
      {draft.status === 'completed' ? <span /> : select('reason', 'Reason', [['', 'Not given'], ...same(REASONS)])}
      {number('plannedMin', 'Planned minutes', 300)}
      {number('targetRpe', 'Planned effort, 1 to 10', 10)}
      {!missed && number('actualMin', 'Actual minutes', 300)}
      {!missed && number('actualRpe', 'Actual effort, 1 to 10', 10)}
      {error && <p role="alert" className="col-span-2 text-sm text-alert">{error}</p>}
      <div className="col-span-2 flex gap-2">
        <button type="submit" className="chip chip-on flex-1">Save workout</button>
        <button type="button" className="chip" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}
