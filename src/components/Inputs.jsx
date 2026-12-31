import { useState } from 'react'
import { DAYS, LEVELS } from '../agent/tools.js'

const EXAMPLES = [
  "Rebalance my week. I only have 3 hours and can't train Monday.",
  'Why am I missing sessions?',
  "I'm exhausted. Give me a lighter week.",
  "I have 4 hours, can't train Monday and I'm tired.",
  'I can only train Tuesday, Thursday and Saturday.',
  'I feel fresh. Plan my week.',
  'My knee hurts.',
]
const FOCUS = { cardio: 'Cardio', lower: 'Lower body', upper: 'Upper body', core: 'Core', full: 'Full body' }
const FATIGUE = ['Fresh', 'Good', 'Okay', 'Tired', 'Exhausted']

function ProfileForm({ sports, onAdd }) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')

  if (!open) return <button type="button" className="chip mt-2 w-full" onClick={() => setOpen(true)}>Add your own profile</button>

  const close = () => {
    setOpen(false)
    setError('')
  }
  function save(event) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const name = data.get('name').trim()
    const sport = data.get('sport')
    if (!name || !sport) return setError('Enter a name and choose a sport.')
    onAdd({ name, sport, level: data.get('level') })
    close()
  }
  return (
    <form noValidate onSubmit={save} className="mt-2 grid gap-3 rounded-md bg-turf p-4">
      <label>
        <span className="label">Name or nickname</span>
        <input autoFocus className="field" name="name" maxLength={30} autoComplete="off" />
      </label>
      <label>
        <span className="label">Sport</span>
        <select className="field" name="sport" defaultValue="">
          <option value="" disabled>Choose a sport</option>
          {Object.entries(sports).map(([id, { label }]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      <label>
        <span className="label">How much do you train now?</span>
        <select className="field" name="level" defaultValue="regular">
          {Object.entries(LEVELS).map(([id, { label, hint }]) => <option key={id} value={id}>{label}: {hint}</option>)}
        </select>
      </label>
      {error && <p role="alert" className="text-sm text-flare">{error}</p>}
      <p className="text-sm text-muted">Your details stay on this page and are cleared when you refresh.</p>
      <div className="flex gap-2">
        <button type="submit" className="chip chip-on flex-1">Create profile</button>
        <button type="button" className="chip" onClick={close}>Cancel</button>
      </div>
    </form>
  )
}

export default function Inputs({ athletes, athleteId, onAthlete, sports, onAddProfile, onRemoveProfile, form, update, targets, request, onRequest, onSubmit, overrides }) {
  const own = athletes.find((athlete) => athlete.id === athleteId).own
  const hours = Number(form.hours)
  const hoursError = form.hours.trim() === '' || !(hours >= 0 && hours <= 40)
  const toggleDay = (day) =>
    update({ days: DAYS.filter((d) => (d === day ? !form.days.includes(d) : form.days.includes(d))) })
  const note = (key, text) =>
    overrides[key] !== undefined && <p className="mt-1 text-sm text-flare">Your request sets this to {text}.</p>

  return (
    <>
      <section>
        <h2>Athlete</h2>
        <div className="mt-3 grid gap-2">
          {athletes.map((athlete) => {
            const on = athlete.id === athleteId
            return (
              <button
                key={athlete.id}
                type="button"
                aria-pressed={on}
                onClick={() => onAthlete(athlete.id)}
                className={`rounded-md border px-4 py-3 text-left ${on ? 'border-flare bg-turf' : 'border-line hover:border-edge'}`}
              >
                <span className="flex items-baseline justify-between gap-3">
                  <span className="font-semibold">{athlete.name}</span>
                  <span className={`text-sm ${on ? 'text-flare' : 'text-muted'}`}>{athlete.sport}</span>
                </span>
                <span className="block text-sm text-muted">{athlete.note}</span>
              </button>
            )
          })}
        </div>
        <ProfileForm sports={sports} onAdd={onAddProfile} />
        {own && (
          <div className="mt-2 text-sm">
            {!form.logs.length && <p>Next, set your week below and add your workouts under Recent workouts. Until then you get a light starter plan.</p>}
            <button type="button" className="link -ml-2" onClick={() => onRemoveProfile(athleteId)}>Remove this profile</button>
          </div>
        )}
      </section>

      <form
        onSubmit={(event) => {
          event.preventDefault()
          onSubmit()
        }}
      >
        <h2>
          <label htmlFor="request">Ask the agent</label>
        </h2>
        <textarea
          id="request"
          rows={3}
          maxLength={400}
          value={request}
          onChange={(event) => onRequest(event.target.value)}
          placeholder="Optional. Hours, days or tiredness written here replace the values below."
          className="field mt-3 h-auto py-2 placeholder:text-muted"
        />
        <div className="mt-2 flex flex-wrap gap-2">
          {EXAMPLES.map((example) => (
            <button key={example} type="button" onClick={() => onSubmit(example)} className="chip py-2 text-left font-normal">
              {example}
            </button>
          ))}
        </div>
        <div className="mt-3 flex gap-2">
          <button type="submit" className="min-h-12 flex-1 rounded-md bg-flare px-4 font-display text-xl font-semibold text-pitch hover:bg-chalk">
            Run agent
          </button>
          {request && (
            <button type="button" onClick={() => onSubmit('')} className="link">
              Clear request
            </button>
          )}
        </div>
      </form>

      <section>
        <h2>This week</h2>
        <div className="mt-3 space-y-5">
          <div>
            <label className="label" htmlFor="hours">Hours available</label>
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
              {hoursError && overrides.hours === undefined && <p className="mt-1 text-sm text-flare">Enter a number from 0 to 40.</p>}
              {note('hours', `${overrides.hours} h`)}
            </div>
          </div>
          <fieldset>
            <legend className="label">Days available</legend>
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
            {note('days', overrides.days?.join(', ') || 'no days')}
          </fieldset>
          <fieldset>
            <legend className="label">Fatigue: {form.fatigue}, {FATIGUE[form.fatigue - 1].toLowerCase()}</legend>
            <div className="grid grid-cols-5 gap-1">
              {FATIGUE.map((label, i) => (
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
            {note('fatigue', `${overrides.fatigue}`)}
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
      </section>
    </>
  )
}
