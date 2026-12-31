import { FATIGUE_WORDS } from '../agent/reply.js'
import { DAYS } from '../agent/tools.js'
import WorkoutEditor from './WorkoutEditor.jsx'

const FOCUS = { cardio: 'Cardio', lower: 'Lower body', upper: 'Upper body', core: 'Core', full: 'Full body' }

export default function Settings({ form, update, targets }) {
  const hours = Number(form.hours)
  const hoursError = form.hours.trim() === '' || !(hours >= 0 && hours <= 40)
  const toggleDay = (day) =>
    update({ days: DAYS.filter((d) => (d === day ? !form.days.includes(d) : form.days.includes(d))) })
  const days = form.days.length === 7 ? 'every day' : form.days.join(', ') || 'no free days'

  return (
    <details className="border-y border-line">
      <summary className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 py-2">
        <span className="font-semibold underline underline-offset-4">Change your details</span>
        <span className="text-sm text-muted">{hoursError ? 'Check your hours' : `${hours} h, ${days}, ${FATIGUE_WORDS[form.fatigue - 1].toLowerCase()}`}</span>
      </summary>
      <div className="space-y-8 pb-6">
        <div className="mt-3 space-y-5">
          <div>
            <label className="label" htmlFor="hours">Hours you have</label>
            <input
              id="hours"
              type="number"
              inputMode="decimal"
              min="0"
              max="40"
              step="0.5"
              value={form.hours}
              onChange={(event) => update({ hours: event.target.value })}
              aria-invalid={hoursError}
              aria-describedby="hours-note"
              className="field"
            />
            <div id="hours-note">
              {hoursError && <p className="mt-1 text-sm text-track">Enter a number from 0 to 40.</p>}
            </div>
          </div>
          <fieldset>
            <legend className="label">Days you are free</legend>
            <div className="grid grid-cols-7 gap-1">
              {DAYS.map((day) => (
                <button
                  key={day}
                  type="button"
                  aria-pressed={form.days.includes(day)}
                  onClick={() => toggleDay(day)}
                  className={`chip px-0 ${form.days.includes(day) ? 'chip-on' : ''}`}
                >
                  {day}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="label">How tired are you? {FATIGUE_WORDS[form.fatigue - 1]}</legend>
            <div className="grid grid-cols-5 gap-1">
              {FATIGUE_WORDS.map((label, i) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={form.fatigue === i + 1}
                  aria-label={`Fatigue ${i + 1}, ${label}`}
                  onClick={() => update({ fatigue: i + 1 })}
                  className={`chip px-0 ${form.fatigue === i + 1 ? 'chip-on' : ''}`}
                >
                  {i + 1}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="focus">Focus area</label>
              <select id="focus" className="field" value={form.focus} onChange={(event) => update({ focus: event.target.value })}>
                {Object.entries(FOCUS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="goal">Goal</label>
              <select id="goal" className="field" value={form.goal} onChange={(event) => update({ goal: event.target.value })}>
                {Object.entries(targets).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
          </div>
        </div>
        <WorkoutEditor logs={form.logs} onChange={(logs) => update({ logs })} />
      </div>
    </details>
  )
}
