import { useEffect, useRef, useState } from 'react'
import { runAgent } from './agent/agent.js'
import Inputs from './components/Inputs.jsx'
import Results from './components/Results.jsx'
import WorkoutEditor from './components/WorkoutEditor.jsx'
import samples from './data/athletes.json'
import library from './data/exercises.json'
import sports from './data/sports.json'
import targets from './data/targets.json'

const startForms = Object.fromEntries(
  samples.map(({ id, defaults, logs }) => [id, { ...defaults, hours: String(defaults.hours), logs, pins: {}, done: {} }]),
)

// A new player starts with no workouts and these editable settings.
const NEW_PLAYER = { hours: '4', days: ['Mon', 'Wed', 'Fri', 'Sat'], fatigue: 2, logs: [], pins: {}, done: {} }

export default function App() {
  const [profiles, setProfiles] = useState([])
  const [athleteId, setAthleteId] = useState(samples[0].id)
  const [forms, setForms] = useState(startForms)
  const [request, setRequest] = useState('')
  const [view, setView] = useState({ result: null, before: null })
  const lastPlan = useRef(null)
  const latestRequest = useRef('')
  const results = useRef(null)

  const form = forms[athleteId]
  const update = (changes) => setForms((all) => ({ ...all, [athleteId]: { ...all[athleteId], ...changes } }))
  const editRequest = (text) => {
    latestRequest.current = text
    setRequest(text)
  }

  const selectAthlete = (id) => {
    setAthleteId(id)
    editRequest('')
  }
  function addProfile({ name, sport, level }) {
    const id = crypto.randomUUID()
    setProfiles((all) => [...all, { id, name, sport: sports[sport].label, note: 'Your profile', own: true }])
    setForms((all) => ({ ...all, [id]: { ...NEW_PLAYER, sport, level, goal: sports[sport].goal, focus: sports[sport].focus } }))
    selectAthlete(id)
  }
  function removeProfile(id) {
    selectAthlete(samples[0].id)
    setProfiles((all) => all.filter((profile) => profile.id !== id))
  }

  function run() {
    const hours = form.hours.trim() === '' ? null : Number(form.hours)
    const result = { ...runAgent({ ...form, hours, request: latestRequest.current }, { library, targets, sports }), athleteId }
    const previous = lastPlan.current?.athleteId === athleteId ? lastPlan.current : null
    if (result.status !== 'plan') return setView({ result, before: null })
    const changed = !previous || JSON.stringify(previous.used) !== JSON.stringify({ ...result.used, request: previous.used.request })
    setView((view) => ({ result, before: changed ? previous : view.before }))
    lastPlan.current = result
  }

  // Any input change re-runs the agent after a short pause.
  useEffect(() => {
    const timer = setTimeout(run, 400)
    return () => clearTimeout(timer)
  }, [athleteId, form])

  function submit(text = latestRequest.current) {
    editRequest(text)
    run()
    if (window.innerWidth < 1024) {
      const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      requestAnimationFrame(() => results.current?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth' }))
    }
  }

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6">
      <header className="border-b-4 border-flare py-6">
        <h1 className="font-display text-5xl font-extrabold italic leading-none sm:text-6xl">ReBalance</h1>
        <p className="mt-2 text-muted">Missed sessions? Get a training week that is safe and fits your time.</p>
      </header>

      <main className="grid gap-10 py-8 lg:grid-cols-[minmax(0,25rem)_minmax(0,1fr)] lg:gap-14">
        <div className="space-y-10">
          <Inputs
            athletes={[...samples, ...profiles]}
            athleteId={athleteId}
            onAthlete={selectAthlete}
            sports={sports}
            onAddProfile={addProfile}
            onRemoveProfile={removeProfile}
            form={form}
            update={update}
            targets={targets}
            request={request}
            onRequest={editRequest}
            onSubmit={submit}
            overrides={view.result?.overrides ?? {}}
          />
          <WorkoutEditor key={athleteId} logs={form.logs} onChange={(logs) => update({ logs })} />
        </div>
        <div ref={results} className="scroll-mt-4">
          {view.result && <Results result={view.result} before={view.before} targets={targets} pins={form.pins} onPins={(pins) => update({ pins })} done={form.done} onDone={(done) => update({ done })} />}
        </div>
      </main>

      <footer className="border-t border-line py-6 text-sm text-muted">
        All athletes and logs are fictional sample data. Not medical advice.
      </footer>
    </div>
  )
}
