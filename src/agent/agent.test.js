import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { interpretRequest, runAgent } from './agent.js'
import { buildReply } from './reply.js'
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

test('experience sets the starting load only until workouts are added', () => {
  const start = { sport: 'cricket', goal: 'speed', focus: 'lower', hours: 4, days: ['Mon', 'Wed', 'Fri', 'Sat'], fatigue: 2, logs: [] }
  let previous = 0
  for (const [level, limit] of [['beginner', 400], ['regular', 600], ['trained', 900]]) {
    for (const [id, sport] of Object.entries(data.sports))
      for (const goal of Object.keys(data.targets))
        for (const fatigue of [1, 2, 3, 4, 5])
          for (const hours of [1, 4, 8]) {
            const result = run({ ...start, sport: id, focus: sport.focus, goal, fatigue, hours, level })
            assertSafe(result)
            assert.equal(result.safety.repaired, false)
            assert.ok(result.totals.sessions > 0)
          }
    const result = run({ ...start, level })
    assert.equal(result.recovery.safeLoadLimit, limit)
    assert.ok(result.totals.load > previous, level)
    previous = result.totals.load
  }
  assert.equal(run({ ...start }).recovery.safeLoadLimit, 600)
  assert.equal(run({ level: 'beginner' }).recovery.safeLoadLimit, 1218)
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

const mark = (result, day, minutes, effort) => {
  const { name, type, duration, intensity, catchUp } = result.plan.find((row) => row.day === day)
  return { [day]: { minutes, effort: effort ?? intensity, planned: { name, type, duration, intensity, catchUp } } }
}

test('marking a day as done changes only the days after it', () => {
  const base = run()
  const rowsBefore = (result, day) => result.plan.slice(0, DAYS.indexOf(day)).map((row) => [row.name, row.duration])

  const same = run({ done: mark(base, 'Tue', 40) })
  assert.deepEqual(same.plan.map((row) => row.duration), base.plan.map((row) => row.duration))

  const short = run({ done: mark(base, 'Tue', 25) })
  assertSafe(short)
  assert.deepEqual(rowsBefore(short, 'Tue'), rowsBefore(base, 'Tue'))
  assert.equal(short.plan[1].duration, 25)
  const added = short.totals.minutes - (base.totals.minutes - 15)
  assert.ok(added > 0 && added <= 15, `added ${added}`)
  short.plan.slice(2).forEach((row, i) => {
    const extra = row.duration - base.plan[i + 2].duration
    assert.ok(extra <= 10)
    if (extra > 0) assert.ok(row.intensity <= 5, 'extra minutes only on easy days')
  })

  const hard = run({ done: mark(base, 'Tue', 40, 8) })
  assert.ok(hard.totals.load <= hard.recovery.safeLoadLimit) // Tuesday itself really was hard, so only the later days must change
  hard.plan.slice(2).forEach((row, i) => row.duration && assert.ok(row.load < base.plan[i + 2].load))

  const more = run({ done: mark(base, 'Tue', 90) })
  assertSafe(more)
  assert.ok(more.totals.load <= more.recovery.safeLoadLimit)

  const skipped = run({ done: mark(base, 'Tue', 0) })
  assertSafe(skipped)
  assert.ok(skipped.totals.minutes <= base.totals.minutes - 40, 'a skipped day is not crammed in')

  const huge = run({ done: mark(base, 'Mon', 300, 9) })
  assert.ok(huge.plan.slice(1).every((row) => row.duration === 0))
  assert.match(huge.timeNote, /above your safe load/)
  assert.equal(run({ done: mark(base, 'Mon', -5) }).status, 'invalid')
})

test('random marked weeks keep every rule for the days that are left', () => {
  let seed = 7
  const pick = (list) => list[(seed = (seed * 48271) % 2147483647) % list.length]
  let movedSessions = 0
  for (let i = 0; i < 6000; i++) {
    const athlete = pick(athletes)
    const changes = { fatigue: pick([1, 2, 3, 4, 5]), hours: pick([1, 2, 4, 6, 9]), days: pick([DAYS, ['Mon', 'Wed', 'Fri', 'Sat'], ['Mon', 'Tue', 'Thu', 'Sat', 'Sun'], ['Tue', 'Wed', 'Thu']]), goal: pick(Object.keys(data.targets)), focus: pick(['cardio', 'lower', 'upper', 'core', 'full']) }
    let done = {}
    let result = run(changes, athlete)
    // Mark the week day by day, as an athlete would, sometimes changing fatigue on the way.
    for (const day of DAYS) {
      if (!result.plan.find((row) => row.day === day).duration || pick([1, 2, 3, 4]) === 1) continue
      const { duration, intensity } = result.plan.find((row) => row.day === day)
      done = { ...done, ...mark(result, day, pick([0, 5, Math.round(duration / 2), duration, duration + 30]), pick([intensity, intensity, Math.min(10, intensity + 2)])) }
      if (pick([1, 2, 3, 4, 5]) === 1) changes.fatigue = pick([1, 3, 5])
      result = run({ ...changes, done }, athlete)
      const { plan, used, recovery } = result
      const last = DAYS.indexOf(day)
      const total = (key, rows = plan) => rows.reduce((sum, row) => sum + row[key], 0)
      const left = plan.slice(last + 1).filter((row) => row.duration)
      const at = JSON.stringify({ i, day, changes })
      if (left.length) {
        assert.ok(total('load') <= recovery.safeLoadLimit, `load ${at}`)
        assert.ok(total('duration') <= used.hours * 60, `hours ${at}`)
      }
      for (const row of left) {
        assert.ok(used.days.includes(row.day), `day ${at}`)
        const before = plan[DAYS.indexOf(row.day) - 1]
        assert.ok(!(row.intensity >= HARD_RPE && before.intensity >= HARD_RPE), `hard ${at}`)
        assert.ok(row.duration >= 5 && row.load === row.duration * row.intensity, `row ${at}`)
      }
      assert.ok(left.filter((row) => row.catchUp).length + plan.slice(0, last + 1).filter((row) => row.catchUp).length <= 1 || !left.some((row) => row.catchUp), `cram ${at}`)
      assert.ok(plan.filter((row) => row.duration).length <= 6 || !left.length, `rest ${at}`)
      assert.equal(plan[last].duration, done[day].minutes, `locked ${at}`)
      if (left.some((row) => row.reason.startsWith('Moved here'))) movedSessions++
    }
  }
  assert.ok(movedSessions > 0, 'some skipped sessions should move')
})

test('every run gets a plain answer, and unknown requests say so', () => {
  const ask = (request, changes) => buildReply(run({ request, ...changes }))
  assert.equal(ask('').title, 'Train 5 days this week, 3 h 40 min in total.')
  assert.equal(ask('Why am I missing sessions?').title, 'You skip Thursday most, and your main reason is schedule clashes.')
  assert.match(ask("I have 3 hours and can't train Monday").lines[0], /3 h to train; free on Tuesday, Thursday, Saturday and Sunday/)
  assert.equal(ask('My knee hurts').tone, 'stop')
  assert.match(ask('', { hours: 0 }).title, /week off/)
  for (const text of ['What should I eat?', 'hello', 'Make it easier', 'Give me a diet plan', 'What is load?']) {
    assert.equal(ask(text).tone, 'unsure', text)
    assert.deepEqual(run({ request: text }).plan, run({}).plan, text)
  }
  for (const text of ['Plan my week', 'I missed 3 sessions', "I'm tired", 'Which day do I skip most?']) assert.notEqual(ask(text).tone, 'unsure', text)
  for (const athlete of athletes) for (const changes of [{}, { fatigue: 5 }, { logs: [] }, { hours: 0.25 }, { done: { Tue: { minutes: 0, effort: 5, planned: { name: 'Run', type: 'Run', duration: 40, intensity: 5 } } } }]) {
    const { title, lines } = buildReply(run(changes, athlete))
    assert.ok(title && lines.length && !/undefined|null|NaN/.test(title + lines.join(' ')))
  }
})
