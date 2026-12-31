import { useState } from 'react'
import { LEVELS } from '../agent/tools.js'
import Segmented from './Segmented.jsx'
import Sheet from './Sheet.jsx'

function ProfileForm({ sports, onAdd, onClose }) {
  const [error, setError] = useState('')
  function save(event) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const name = data.get('name').trim()
    const sport = data.get('sport')
    if (!name || !sport) return setError('Enter a name and choose a sport.')
    onAdd({ name, sport, level: data.get('level') })
    onClose()
  }
  return (
    <form noValidate onSubmit={save} className="max-w-md">
      <div className="grid gap-4">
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
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-alert">{error}</p>}
      <div className="mt-6 flex flex-wrap items-center gap-2">
        <button type="submit" className="chip chip-on">Create my plan</button>
        <button type="button" className="chip" onClick={onClose}>Cancel</button>
        <p className="text-sm text-muted">Your details stay on this page and are cleared when you refresh.</p>
      </div>
    </form>
  )
}

export default function Athletes({ athletes, athleteId, onAthlete, sports, onAdd, onRemove }) {
  const [adding, setAdding] = useState(false)
  const own = athletes.find((athlete) => athlete.id === athleteId).own
  return (
    <div className="flex w-full flex-wrap items-center gap-x-2 sm:w-auto">
      <div className="w-full sm:w-auto sm:min-w-[26rem]">
        <Segmented label="Athlete" value={athleteId} onChange={onAthlete} options={athletes.map(({ id, name, sport }) => ({ id, title: name.split(' ')[0], note: sport }))} />
      </div>
      <button type="button" className="link" onClick={() => setAdding(true)}>Add yourself</button>
      {own && <button type="button" className="link" onClick={() => onRemove(athleteId)}>Remove</button>}
      {adding && (
        <Sheet title="Add yourself" onClose={() => setAdding(false)}>
          <ProfileForm sports={sports} onAdd={onAdd} onClose={() => setAdding(false)} />
        </Sheet>
      )}
    </div>
  )
}
