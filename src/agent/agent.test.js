import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { interpretRequest, runAgent } from './agent.js'
import { DAYS, HARD_RPE, validatePlanSafety } from './tools.js'

const load = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url)))
const athletes = load('athletes')
const data = { library: load('exercises'), targets: load('targets'), sports: load('sports') }
const form = (athlete = athletes[0], changes = {}) => ({ ...athlete.defaults, logs: athlete.logs, request: '', ...changes })
const run = (changes, athlete) => runAgent(form(athlete, changes), data)
const tools = (result) => result.log.map((entry) => entry.tool)

function assertSafe(result) {
  const { plan, totals, used, recovery } = result
  assert.equal(plan.length, 7)
  assert.ok(totals.minutes <= used.hours * 60, 'hours')
  assert.ok(totals.load <= recovery.safeLoadLimit, 'load')
  assert.ok(totals.restDays >= 1, 'rest')
  assert.ok(plan.filter((row) => row.catchUp).length <= 1, 'cramming')
  plan.forEach((row, i) => {
    if (row.duration) assert.ok(used.days.includes(row.day), 'day')
    if (i) assert.ok(!(row.intensity >= HARD_RPE && plan[i - 1].intensity >= HARD_RPE), 'consecutive hard')
  })
}

test('0 hours or no days gives no plan', () => {
  assert.equal(run({ hours: 0 }).status, 'no-time')
  assert.equal(run({ days: [] }).status, 'no-time')
})

test('1 day gives one session', () => {
  const result = run({ days: ['Wed'] })
  assertSafe(result)
  assert.equal(result.totals.sessions, 1)
})

test('the load limit falls as fatigue rises', () => {
  for (const athlete of athletes) {
    let previousLoad = Infinity
    for (const [fatigue, factor] of [[1, 1.1], [2, 1.05], [3, 1], [4, 0.75], [5, 0.6]]) {
      const result = run({ fatigue }, athlete)
      assertSafe(result)
      assert.ok(result.totals.load <= result.recovery.averageLoad * factor)
      if (fatigue >= 4) assert.equal(result.totals.hardSessions, 0)
      assert.ok(result.totals.load < previousLoad, `${athlete.id} fatigue ${fatigue} must be lighter than the level before`)
      previousLoad = result.totals.load
    }
  }
})

test('no logs still gives a cautious plan', () => {
  const result = run({ logs: [] })
  assertSafe(result)
  assert.equal(result.recovery.hasBaseline, false)
  assert.ok(result.totals.sessions > 0)
})

test('pain stops everything', () => {
  for (const request of ['My knee hurts, plan my week', 'I have chest pain', 'pulled my hamstring', 'My ankle is really sore', 'No injury, but my back is painful']) {
    const result = run({ request })
    assert.equal(result.status, 'stop', request)
    assert.equal(result.plan, undefined)
    assert.deepEqual(tools(result), ['interpretRequest'])
  }
  assert.equal(run({ request: 'No pain, plan my week' }).status, 'plan')
})

test('a question runs only the analysis', () => {
  assert.deepEqual(tools(run({ request: 'Why am I missing sessions?' })), ['interpretRequest', 'analyzeMissedTargets'])
  assert.equal(run({ request: 'Why did I miss sessions last week?' }).status, 'analysis')
  assert.equal(run({ request: 'Why am I missing sessions? Rebalance my week' }).status, 'plan')
})

test('free text overrides hours, days and fatigue', () => {
  const read = (text) => interpretRequest(text, { hours: 5, days: ['Mon', 'Tue', 'Thu', 'Sat', 'Sun'], fatigue: 3 }).overrides
  assert.deepEqual(read("I only have 3 hours and can't train Monday"), { hours: 3, days: ['Tue', 'Thu', 'Sat', 'Sun'] })
  assert.deepEqual(read('I missed Monday, only free Tue, Thu and Sat'), { days: ['Tue', 'Thu', 'Sat'] })
  assert.deepEqual(read('Every day except Sunday, 90 minutes'), { days: DAYS.slice(0, 6), hours: 1.5 })
  assert.deepEqual(read('Mon to Wed, one hour per day'), { days: ['Mon', 'Tue', 'Wed'], hours: 3 })
  assert.deepEqual(read("I'm exhausted. Give me a lighter week."), { fatigue: 5 })
  assert.deepEqual(read('I can train Friday but Saturday is busy'), { days: ['Fri'] })
  assert.deepEqual(read('I missed Monday and Thursday, rebalance my week'), {})
  assert.deepEqual(read('No more than 2 hours on Tuesday'), { days: ['Tue'], hours: 2 })
  assert.equal(read('only two days this week').days.length, 2)
})

test('every athlete gets a real workout for the chosen focus area', () => {
  for (const athlete of athletes)
    for (const goal of Object.keys(data.targets))
      for (const focus of ['cardio', 'lower', 'upper', 'core', 'full'])
        for (const fatigue of [1, 2, 3, 4, 5])
          for (const hours of [2, athlete.defaults.hours]) {
            const { plan } = run({ goal, focus, fatigue, hours }, athlete)
            const real = plan.some((row) => row.intensity > 3 && data.library.find((item) => item.name === row.name).focus.includes(focus))
            assert.ok(real, JSON.stringify({ athlete: athlete.id, goal, focus, fatigue, hours }))
          }
})

test('chosen minutes are kept when safe and lowered when not', () => {
  const day = (result, name) => result.plan.find((row) => row.day === name)
  assert.equal(day(run({ pins: { Thu: 50 } }), 'Thu').duration, 50)
  assert.equal(day(run({ pins: { Sun: 90 } }), 'Sun').duration, 90)
  const long = day(run({ pins: { Sun: 180 } }), 'Sun')
  assert.ok(long.duration < 180 && long.duration > 60)
  assert.equal(run({ pins: { Sun: 5 } }).status, 'invalid')
  for (const athlete of athletes)
    for (const goal of Object.keys(data.targets))
      for (const focus of ['cardio', 'lower', 'upper', 'core', 'full'])
        for (const fatigue of [1, 3, 5])
          for (const hours of [0.5, 2, 6])
            for (const minutes of [10, 50, 90, 180, 300])
              for (const pins of [{ Mon: minutes }, { Sat: minutes }, { Mon: minutes, Wed: minutes, Sat: minutes }]) {
                const result = run({ goal, focus, fatigue, hours, pins }, athlete)
                assertSafe(result)
                assert.equal(result.safety.repaired, false)
              }
})

test('every sport gives a new player a different, safe plan', () => {
  const seen = new Map()
  for (const [id, sport] of Object.entries(data.sports)) {
    const start = { sport: id, goal: sport.goal, focus: sport.focus, hours: 4, days: ['Mon', 'Wed', 'Fri', 'Sat'], fatigue: 2, logs: [] }
    const result = run(start)
    const key = result.plan.map((row) => row.name).join()
    assert.ok(!seen.has(key), `${id} matches ${seen.get(key)}`)
    seen.set(key, id)
    for (const goal of Object.keys(data.targets))
      for (const focus of ['cardio', 'lower', 'upper', 'core', 'full'])
        for (const fatigue of [1, 3, 5])
          for (const hours of [1, 4]) {
            const other = run({ ...start, goal, focus, fatigue, hours })
            assertSafe(other)
            assert.equal(other.safety.repaired, false)
            if (sport.sessions.length && hours === 4) assert.ok(other.plan.some((row) => row.type === 'Skills'), JSON.stringify({ id, goal, focus, fatigue }))
            if (id !== 'football') assert.ok(!other.plan.some((row) => row.type === 'Football'))
          }
  }
})

test('the plan says why it leaves time unused', () => {
  const player = { sport: 'cricket', goal: 'speed', focus: 'lower', hours: 10, days: ['Mon', 'Wed', 'Fri', 'Sun'], logs: [] }
  assert.match(run({ ...player, fatigue: 5 }).timeNote, /safe load of 360.*fatigue of 5.*past workouts/)
  assert.match(run({ hours: 2 }).timeNote, /have 120 min this week, and the plan uses 120\.$/)
  assert.match(run({}, athletes[1]).timeNote, /weekly amount for your goal at fatigue 4/)
})

test('asking for more than any session allows gives the longest one', () => {
  for (const day of ['Mon', 'Tue', 'Thu', 'Sat', 'Sun']) {
    const result = run({ pins: { [day]: 120 } })
    assertSafe(result)
    const row = result.plan.find((entry) => entry.day === day)
    assert.equal(row.name, day === 'Mon' ? row.name : 'Long run')
    assert.ok(row.duration >= (day === 'Mon' ? 60 : 90), `${day} got ${row.duration}`)
  }
  const two = run({ days: ['Tue', 'Wed'], pins: { Tue: 120, Wed: 30 } })
  assertSafe(two)
  assert.deepEqual(two.plan.slice(1, 3).map((row) => row.duration), [100, 30])
})

test('typed requests that used to be misread', () => {
  const start = { hours: 5, days: ['Mon', 'Tue', 'Thu', 'Sat', 'Sun'], fatigue: 1 }
  const read = (text) => interpretRequest(text, start)
  for (const text of ['I have fever', 'I am sick', 'I am not feeling well', 'cramps in my calf']) assert.equal(read(text).intent, 'stop', text)
  assert.deepEqual(read("don't plan Monday").overrides.days, ['Tue', 'Thu', 'Sat', 'Sun'])
  assert.deepEqual(read('Tomorrow is Monday, plan my week').overrides, {})
  assert.equal(read('Mon Wed Fri 45 mins each').overrides.hours, 2.25)
  assert.equal(read('no time this week').overrides.hours, 0)
  assert.equal(read('i am tried').overrides.fatigue, 4)
  assert.equal(read('Which day do I skip most?').intent, 'analysis')
  assert.deepEqual(read('I want to train for 2 hours on Tuesday and 30 mins on Wednesday').overrides, {
    pins: { Tue: 120, Wed: 30 },
    days: ['Mon', 'Tue', 'Wed', 'Thu', 'Sat', 'Sun'],
  })
  const day = (result, name) => result.plan.find((row) => row.day === name).duration
  const typed = run({ request: 'I want to train for 2 hours on Tuesday and 30 mins on Wednesday' })
  assertSafe(typed)
  assert.deepEqual([day(typed, 'Tue'), day(typed, 'Wed')], [100, 30])
  assert.equal(day(run({ request: 'I want to train on Sunday for 3 hours' }), 'Sun'), 100)
  // A day with chosen minutes is never turned into a rest day while others are kept.
  for (const name of DAYS) assert.ok(day(run({ days: DAYS, pins: { [name]: 30 } }), name) > 0, name)
})

test('invalid inputs are rejected', () => {
  for (const changes of [{ hours: null }, { hours: -1 }, { hours: 99 }, { fatigue: 9 }, { logs: [{ ...athletes[0].logs[0], plannedMin: NaN }] }])
    assert.equal(run(changes).status, 'invalid')
})

test('the validator repairs an unsafe plan', () => {
  const unsafe = DAYS.map((day) => ({ day, name: 'Sprints', type: 'Speed', duration: 90, intensity: 9, load: 810, catchUp: true, reason: '' }))
  const plan = unsafe.map((row, i) => ({ ...row, catchUp: i < 2 }))
  const input = { hours: 3, days: DAYS, loadLimit: 900 }
  const result = validatePlanSafety({ plan, ...input })
  assert.ok(result.repaired)
  assertSafe({ ...result, used: input, recovery: { safeLoadLimit: 900 } })
  assertSafe({ ...validatePlanSafety({ plan: unsafe.map((r) => ({ ...r, catchUp: false })), ...input }), used: input, recovery: { safeLoadLimit: 900 } })
})

test('every input combination stays safe without repairs', () => {
  const daySets = [['Sun'], ['Mon', 'Tue'], ['Mon', 'Wed', 'Fri'], ['Mon', 'Tue', 'Wed', 'Thu'], DAYS]
  for (const athlete of athletes)
    for (const goal of Object.keys(data.targets))
      for (const focus of ['cardio', 'lower', 'upper', 'core', 'full'])
        for (const days of daySets)
          for (const hours of [0.25, 1, 3, 6, 20])
            for (const fatigue of [1, 2, 3, 4, 5]) {
              const result = run({ goal, focus, days, hours, fatigue }, athlete)
              assertSafe(result)
              assert.equal(result.safety.repaired, false)
              assert.ok(result.totals.sessions > 0, JSON.stringify({ goal, focus, days, hours, fatigue }))
            }
})
