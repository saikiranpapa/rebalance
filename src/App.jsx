import { useEffect, useRef, useState } from 'react'
import { runAgent } from './agent/agent.js'
import { buildReply } from './agent/reply.js'
import Ask from './components/Ask.jsx'
import Athletes from './components/Athletes.jsx'
import Details, { WeeklyChart } from './components/Details.jsx'
import Settings from './components/Settings.jsx'
import Week from './components/Week.jsx'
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
  const [text, setText] = useState('') // what is typed
  const [request, setRequest] = useState('') // what the current plan or answer is based on
  const [unsure, setUnsure] = useState(null) // the last request the agent could not read
  const [view, setView] = useState({ result: null, before: null })
  const [showDetails, setShowDetails] = useState(false)
  const lastPlan = useRef(null)
  const lastRun = useRef(0)

  const form = forms[athleteId]
  const result = view.result
  // Values set by the request are shown as the current details, and kept when one of them is edited.
  const fromRequest = result?.athleteId === athleteId && request ? { ...result.overrides } : {}
  if (fromRequest.hours !== undefined) fromRequest.hours = String(fromRequest.hours)
  const current = { ...form, ...fromRequest }

  const update = (changes) => {
    setForms((all) => ({ ...all, [athleteId]: { ...current, ...changes } }))
    setUnsure(null)
    if (result?.status !== 'stop') setRequest('') // a pain message stays until it is cleared
  }

  const selectAthlete = (id) => {
    setAthleteId(id)
    setText('')
    setRequest('')
    setUnsure(null)
  }
  function addProfile({ name, sport, level }) {
    const id = crypto.randomUUID()
    setProfiles((all) => [...all, { id, name, sport: sports[sport].label, own: true }])
    setForms((all) => ({ ...all, [id]: { ...NEW_PLAYER, sport, level, goal: sports[sport].goal, focus: sports[sport].focus } }))
    selectAthlete(id)
  }
  function removeProfile(id) {
    selectAthlete(samples[0].id)
    setProfiles((all) => all.filter((profile) => profile.id !== id))
  }

  const runWith = (words) => {
    const hours = form.hours.trim() === '' ? null : Number(form.hours)
    return { ...runAgent({ ...form, hours, request: words }, { library, targets, sports }), athleteId }
  }

  // Any new request, athlete or detail re-runs the agent. Edits wait a moment so sliders stay smooth.
  useEffect(() => {
    const show = () => {
      const next = runWith(request)
      const previous = lastPlan.current?.athleteId === athleteId ? lastPlan.current : null
      if (next.status !== 'plan') return setView({ result: next, before: null })
      const changed = !previous || JSON.stringify(previous.used) !== JSON.stringify({ ...next.used, request: previous.used.request })
      // While a slider moves, keep comparing with the plan from before the move started.
      const moving = Date.now() - lastRun.current < 800
      lastRun.current = Date.now()
      setView((old) => ({ result: next, before: changed ? (previous && moving && old.before) || previous : old.before }))
      lastPlan.current = next
    }
    if (result?.athleteId !== athleteId || request) return show()
    const timer = setTimeout(show, 60)
    return () => clearTimeout(timer)
  }, [athleteId, form, request])

  function ask(words) {
    setText('')
    document.activeElement?.blur?.() // closes the phone keyboard so the answer is visible
    const next = words && runWith(words)
    if (next && !next.understood) return setUnsure({ words, reply: buildReply(next) })
    setUnsure(null)
    setRequest(words)
  }

  return (
    <>
      <header className="sticky top-0 z-20 bg-paper/80 backdrop-blur-xl max-sm:static">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-8 gap-y-3 px-4 py-3 sm:px-6">
          <h1 className="font-display text-xl font-semibold tracking-tight">ReBalance</h1>
          <Athletes athletes={[...samples, ...profiles]} athleteId={athleteId} onAthlete={selectAthlete} sports={sports} onAdd={addProfile} onRemove={removeProfile} />
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-12 pt-4 sm:px-6 lg:pt-8">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:grid-rows-[auto_1fr] lg:gap-x-12">
          <Ask text={text} onText={setText} onAsk={ask} asked={unsure?.words ?? request} reply={unsure?.reply ?? (result && buildReply(result))} />
          <div className="lg:col-start-2 lg:row-span-2 lg:row-start-1">
            {result?.plan && <Week key={result.athleteId} result={result} before={view.before} pins={current.pins} onPins={(pins) => update({ pins })} done={form.done} onDone={(done) => update({ done })} />}
            {result?.status === 'analysis' && result.used.logs.length > 0 && <div className="card answer p-6 [&_figure]:mt-0"><WeeklyChart logs={result.used.logs} /></div>}
            <div className="mt-4 flex flex-wrap gap-2">
              {result && !result.plan && request && <button type="button" className="chip chip-on" onClick={() => ask('')}>{result.status === 'stop' ? 'Clear this message' : 'Show my week'}</button>}
              <button type="button" className="chip" onClick={() => setShowDetails(true)}>See how it decided</button>
            </div>
          </div>
          <Settings key={athleteId} form={current} update={update} targets={targets} />
        </div>
        {result && showDetails && <Details result={result} before={view.before} targets={targets} onClose={() => setShowDetails(false)} />}
      </main>

      <footer className="mx-auto max-w-6xl px-4 py-6 text-sm text-muted sm:px-6">
        All athletes and logs are fictional sample data. Not medical advice.
      </footer>
    </>
  )
}
