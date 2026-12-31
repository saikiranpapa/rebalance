import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { interpretRequest, runAgent } from './agent.js'
import { DAYS, HARD_RPE, validatePlanSafety } from './tools.js'

const load = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url)))
const athletes = load('athletes')
const data = { library: load('exercises'), targets: load('targets') }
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
