// Runs the website's own agent on many random weeks and prints one JSON line for each.
// test_same_as_website.py checks that the Python agent gives the same answers.
// Usage: node website_plans.mjs <number of weeks> <seed>
import { readFileSync } from 'node:fs'
import { runAgent } from '../../src/agent/agent.js'
import { buildReply } from '../../src/agent/reply.js'

const load = (name) => JSON.parse(readFileSync(new URL(`../../src/data/${name}.json`, import.meta.url)))
const athletes = load('athletes')
const data = { library: load('exercises'), targets: load('targets'), sports: load('sports') }
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

let seed = Number(process.argv[3] ?? 2027)
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
const pick = (list) => list[Math.floor(random() * list.length)]
const chance = (share) => random() < share
const someDays = () => DAYS.filter(() => chance(0.6))

const SENTENCES = [
  '', 'Plan my week', 'Why am I missing sessions?', 'Which day do I skip most?', 'My knee hurts', 'I have fever', 'No pain, plan my week', 'What should I eat?', 'hello',
  'Make it easier', "I'm exhausted", 'I am tired', 'i am tried', 'not tired at all', 'I feel fresh', 'fatigue is 9', 'fatigue 3 out of 5', 'I have no time this week', "I can't train",
  'I have 3 hours and can’t train Monday', "I only have 3 hours and can't train Monday", 'I missed Monday, only free Tue, Thu and Sat', 'Every day except Sunday, 90 minutes',
  'Mon to Wed, one hour per day', 'Fri to Mon, 2 hours', 'I can train Friday but Saturday is busy', 'I missed Monday and Thursday, rebalance my week', 'No more than 2 hours on Tuesday',
  'only two days this week', 'I trained 3 days ago, plan 4 days', 'missed training for 2 days', 'weekends only, half an hour each', 'weekdays, 1.5 hours per day', "don't plan Monday",
  'Tomorrow is Monday, plan my week', 'Mon Wed Fri 45 mins each', 'I slept 4 hours and have 2 and a half hours', 'two and a half hours', 'an hour daily',
  'I want to train for 2 hours on Tuesday and 30 mins on Wednesday', 'Sunday for 3 hours', '3 hours of running on Sunday', 'half an hour on Friday', 'Saturday 20 minutes',
  'busy on Thursday and Friday', 'Monday is off, free on Tuesday', 'I am away Mon-Thu', 'Give me a diet plan', 'analyse my pattern', 'how am I doing', 'feeling great, 6 hours, any day',
  'My ankle is really sore', 'pulled my hamstring', 'pain-free, 4 hours', 'I have 20 hours', 'I have 50 hours', 'so tired, 2 days', 'I missed 3 sessions', '0 hours', 'no energy, rest on Sunday',
]
const sentence = () => {
  const day = () => pick(['Mon', 'tuesday', 'Wed', 'Thurs', 'friday', 'Sat', 'sundays'])
  const time = () => pick(['2 hours', '45 mins', '1.5 hrs', 'an hour', 'half an hour', 'three hours', '90-minute', '25 minutes', '100 min'])
  return pick([
    () => pick(SENTENCES),
    () => pick(SENTENCES),
    () => `${pick(SENTENCES)} ${pick(['and', 'but', 'so', ',', '.'])} ${pick(SENTENCES)}`,
    () => `${time()} on ${day()}`,
    () => `${day()} ${pick(['', 'for '])}${time()} ${pick(['and', ','])} ${time()} on ${day()}`,
    () => `I ${pick(['have', 'only have', "don't have"])} ${time()} ${pick(['', 'each day', 'per day', 'this week'])} ${pick(['on', 'except', 'not', 'without', 'busy'])} ${day()} ${pick(['and', 'to', ',', 'or'])} ${day()}`,
  ])()
}

function randomForm() {
  const athlete = pick(athletes)
  const form = { ...athlete.defaults, logs: athlete.logs, request: chance(0.5) ? sentence() : '', pins: {}, done: {}, level: null }
  if (chance(0.7)) form.hours = pick([0, 0.25, 0.5, 1, 1.5, 2.25, 3, 4, 5, 6, 8, 12, 20, 41])
  if (chance(0.7)) form.days = someDays()
  if (chance(0.7)) form.fatigue = pick([1, 2, 3, 4, 5])
  if (chance(0.6)) form.goal = pick(Object.keys(data.targets))
  if (chance(0.6)) form.focus = pick(['cardio', 'lower', 'upper', 'core', 'full'])
  if (chance(0.4)) form.sport = pick(Object.keys(data.sports))
  if (chance(0.25)) Object.assign(form, { logs: [], level: pick(['beginner', 'regular', 'trained']) })
  else if (chance(0.4)) {
    // Workouts that differ from the samples, including gaps and edits.
    form.logs = athlete.logs.filter(() => chance(0.7)).map((log) => (chance(0.3) ? { ...log, actualMin: pick([0, 15, 33, 60, 90]), actualRpe: pick([1, 3, 5, 7, 9]), reason: pick(['', 'Travel', 'Fatigue']) } : log))
  }
  if (chance(0.3)) for (const day of DAYS) if (chance(0.25)) form.pins[day] = pick([5, 10, 30, 50, 75, 90, 120, 180, 300])
  return form
}

const run = (form) => runAgent({ ...form, level: form.level ?? undefined }, data)
const print = (form) => {
  const { input, log, used, ...result } = run(form)
  const answer = { ...result, log: log.map(({ step, tool, why, summary }) => ({ step, tool, why, summary })), reply: buildReply({ ...result, used }) }
  process.stdout.write(`${JSON.stringify({ form, answer })}\n`)
  return result
}

const total = Number(process.argv[2] ?? 1000)
for (let i = 0; i < total; i++) {
  const form = randomForm()
  let { plan } = print(form)
  if (!plan || chance(0.6)) continue
  // Mark days one by one, as an athlete would.
  for (const day of DAYS) {
    const row = plan.find((entry) => entry.day === day)
    if (!row.duration || chance(0.4)) continue
    const { name, type, duration, intensity, catchUp } = row
    const minutes = pick([0, 5, Math.round(duration / 2), duration, duration + 30, 300])
    form.done = { ...form.done, [day]: { minutes, effort: pick([intensity, intensity, Math.min(10, intensity + 2)]), planned: { name, type, duration, intensity, catchUp } } }
    const next = print(form)
    if (!next.plan) break
    plan = next.plan
  }
}
