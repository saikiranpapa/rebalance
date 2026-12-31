import { useState } from 'react'
import { DAY_NAMES, FATIGUE_WORDS, formatTime } from '../agent/reply.js'
import { DAYS } from '../agent/tools.js'
import Sheet from './Sheet.jsx'
import WorkoutEditor from './WorkoutEditor.jsx'

const FOCUS = { cardio: 'Cardio', lower: 'Lower body', upper: 'Upper body', core: 'Core', full: 'Full body' }

function Slider({ id, label, shown, value, min, max, step, onChange }) {
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="font-medium">{label}</label>
        <span className="font-semibold tabular-nums">{shown}</span>
      </div>
      <input id={id} type="range" className="slider" min={min} max={max} step={step} value={value} aria-valuetext={shown} onChange={(event) => onChange(event.target.value)} style={{ '--fill': `${((value - min) / (max - min)) * 100}%` }} />
    </div>
  )
}

export default function Settings({ form, update, targets }) {
  const [more, setMore] = useState(false)
  const hours = Number(form.hours)
  const toggleDay = (day) =>
    update({ days: DAYS.filter((d) => (d === day ? !form.days.includes(d) : form.days.includes(d))) })
  const select = (key, label, options) => (
    <label>
      <span className="label">{label}</span>
      <select className="field" value={form[key]} onChange={(event) => update({ [key]: event.target.value })}>
        {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
    </label>
  )

  return (
    <section aria-label="Your details" className="card p-5 sm:p-6">
      <Slider id="hours" label="Time to train" shown={formatTime(hours * 60)} value={hours} min={0} max={Math.max(12, Math.ceil(hours))} step={0.5} onChange={(value) => update({ hours: value })} />
      <Slider id="fatigue" label="How you feel" shown={FATIGUE_WORDS[form.fatigue - 1]} value={form.fatigue} min={1} max={5} step={1} onChange={(value) => update({ fatigue: Number(value) })} />
      <fieldset className="mt-1">
        <legend className="mb-2 font-medium">Free days</legend>
        <div className="grid grid-cols-7 justify-items-center gap-1">
          {DAYS.map((day) => {
            const on = form.days.includes(day)
            return (
              <button key={day} type="button" aria-pressed={on} aria-label={DAY_NAMES[day]} onClick={() => toggleDay(day)} className={`tap grid aspect-square w-full max-w-11 place-items-center rounded-full text-sm font-semibold ${on ? 'bg-accent text-white' : 'bg-[#e8e8ed] text-ink'}`}>
                {day}
              </button>
            )
          })}
        </div>
      </fieldset>
      <button type="button" className="link -mb-2 -ml-2 mt-3" onClick={() => setMore(true)}>Goal, focus and past workouts</button>
      {more && (
        <Sheet title="Your training" onClose={() => setMore(false)}>
          <div className="mb-8 grid gap-3 sm:grid-cols-2">
            {select('goal', 'Goal', Object.entries(targets).map(([id, { label }]) => [id, label]))}
            {select('focus', 'Focus area', Object.entries(FOCUS))}
          </div>
          <WorkoutEditor logs={form.logs} onChange={(logs) => update({ logs })} />
        </Sheet>
      )}
    </section>
  )
}
