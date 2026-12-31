import {
  DAYS,
  adjustRemainingWeek,
  analyzeMissedTargets,
  assessRecovery,
  generateWeeklySchedule,
  searchExerciseLibrary,
  validatePlanSafety,
} from './tools.js'

const JOINT = '(knee|ankle|hip|back|shoulder|wrist|elbow|neck|foot|shin|hamstring|calf|groin)'
const PAIN = new RegExp(
  `\\b(pain(s|ful)?|hurt\\w*|injur\\w*|sprain\\w*|strain(ed)?|torn|tore|fractur\\w*|swollen|swelling|dizzy|faint\\w*|aching|aches?|cramp\\w*|sick|ill|fever|flu|vomit\\w*|unwell|not (feeling )?well|concussion|(broke|broken) my|chest tightness|tight chest|pulled (a|my) \\w+|(twisted|rolled) my|sore ${JOINT}|${JOINT} (is|are|feels) (\\w+ )?sore)\\b`,
)
const NO_PAIN = /\b(no|not|without|zero|never) (any |more )?(pain|injur|hurt)\w*( or (pain|injur)\w*)?|\b(pain|injury)[- ]free\b/g
const DAY = '(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs?(?:day)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)s?'
const NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }
const toDay = (word) => DAYS.find((day) => day.toLowerCase() === word.slice(0, 3))

function readDays(text, formDays) {
  let include = []
  let exclude = []
  let everyDay = false
  let count = null
  const clauses = text.split(new RegExp(`[.;!?\\n]|\\bbut\\b|\\bso\\b|\\band (?=i\\b|can|only)|,(?!\\s*(?:and |or )?${DAY}\\b)`))
  for (const raw of clauses) {
    if (/\b(missed|skipped|missing|skipping|last|yesterday|(today|tomorrow) is)\b/.test(raw)) continue // not about availability
    const clause = raw
      .replace(new RegExp(`\\b(${DAY})\\s*(?:-|to|through)\\s*(${DAY})\\b`, 'g'), (_, a, b) => {
        const [from, to] = [DAYS.indexOf(toDay(a)), DAYS.indexOf(toDay(b))]
        return from <= to ? DAYS.slice(from, to + 1).join(' ').toLowerCase() : `${a} ${b}`
      })
      .replace(/\bweekends?\b/g, 'sat sun')
      .replace(/\bweekdays?\b/g, 'mon tue wed thu fri')
    if (/\b(every ?day|all (week|days)|daily|any day)\b/.test(clause)) everyDay = true
    const number = clause.match(/(?<!\b(?:in|for|past) )\b([0-7]) days?\b(?! ago)/)
    if (number) count = Number(number[1])
    // Days before the negative word are available, days after it are not.
    const found = [...clause.matchAll(new RegExp(`\\b${DAY}\\b`, 'g'))]
    const negative = clause.match(/\b(can't|cannot|cant|can not|don't|dont|won't|wont|not|no|except|busy|unavailable|off|without|rest|away|avoid)\b/)
    for (const match of found) {
      const day = toDay(match[0])
      const bothSides = negative && /busy|unavailable|off|away|can't|cannot|cant|can not/.test(negative[0])
      const after = negative && (match.index > negative.index || (bothSides && !/\b(train|only|available|free)\b/.test(clause.slice(0, negative.index))))
      ;(after ? exclude : include).push(day)
    }
  }
  if (!include.length && !exclude.length && !everyDay && count === null) return null
  let days = DAYS.filter((day) => (include.length ? include : everyDay ? DAYS : formDays).includes(day) && !exclude.includes(day))
  if (count !== null && count < days.length)
    days = Array.from({ length: count }, (_, i) => days[Math.floor((i * days.length) / count)])
  return days
}

function readHours(text, dayCount) {
  if (/\bno time\b|\b(can't|cannot|cant) train (this week|at all)\b|^i (can't|cannot|cant) train\W*$/.test(text)) return 0
  const usable = text.replace(/\b(slept|sleep|sleeping|missed|lost|skipped)\b[^.,;!?]*/g, ' ')
  const half = /\bhalf an hour\b/.test(usable)
  const clean = usable.replace(/\bhalf an hour\b/g, '30 min').replace(/\ban hour\b/g, '1 hour').replace(/(\d+) and a half hours?/g, '$1.5 hours')
  const hours = clean.match(/(\d+(?:\.\d+)?)[\s-]*(?:hours?|hrs?|h)\b/)
  const minutes = clean.match(/(\d+)[\s-]*(?:minutes?|mins?)\b/)
  if (!hours && !minutes && !half) return null
  const total = Number(hours?.[1] ?? 0) + Number(minutes?.[1] ?? 0) / 60
  const perDay = /\b(hours?|hrs?|h|minutes?|mins?) (per|a|each|every) ?day\b|\b(hours?|hrs?|minutes?|mins?) each\b|\bdaily\b/.test(clean)
  return Math.round(total * (perDay ? dayCount : 1) * 100) / 100
}

function readFatigue(text) {
  const score = text.match(/\bfatigue\D{0,12}(\d+)/)
  if (score) return Math.min(5, Math.max(1, Number(score[1])))
  if (/\b(not|isn't|never) (\w+ )?(tired|exhausted|fatigued)\b|\bfeeling (great|good)\b/.test(text)) return 2
  if (/\b(fresh|well rested|energi[sz]ed)\b/.test(text)) return 1
  if (/\b(exhausted|burn(t|ed) out|wrecked|drained|shattered|(very|so|really|extremely) (tired|fatigued)|no energy)\b/.test(text)) return 5
  if (/\b(tired|fatigued|worn out|sleepy|(am|i'm|im|feeling|very) tried)\b/.test(text)) return 4
  return null
}

const LENGTH = '(?:\\d+(?:\\.\\d+)?[\\s-]*(?:hours?|hrs?|h|minutes?|mins?)|half an hour|an hour)'
const toMinutes = (words) => {
  if (words === 'half an hour') return 30
  if (words === 'an hour') return 60
  return Math.round(parseFloat(words) * (/m/.test(words) ? 1 : 60))
}

// "2 hours on Tuesday" or "Sunday for 3 hours" sets that day. "I only have 2 hours on Tuesday" is about free time.
function readDayMinutes(text) {
  const pins = {}
  if (/\b(only|have|max|free|available|missed|skipped|slept|each|every|per|daily)\b/.test(text)) return { pins, rest: text }
  const rest = text
    .replace(new RegExp(`\\b(${LENGTH}) (?:on |of \\w+ on )(${DAY})\\b`, 'g'), (_, length, day) => {
      pins[toDay(day)] = toMinutes(length)
      return ' '
    })
    .replace(new RegExp(`\\b(${DAY}) (?:for )?(${LENGTH})\\b`, 'g'), (_, day, length) => {
      pins[toDay(day)] = toMinutes(length)
      return ' '
    })
  return { pins, rest }
}

/** Turns free text into an intent plus any overrides for hours, days and fatigue. */
export function interpretRequest(request, form) {
  const text = (request ?? '')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\b(no|not) more than\b/g, 'max')
    .replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b(?= (?:hours?|hrs?|days?|minutes?|mins?|and a half))/g, (word) => NUMBERS[word])

  if (PAIN.test(text.replace(NO_PAIN, ' '))) return { intent: 'stop', overrides: {}, understood: true }

  const overrides = {}
  const { pins, rest } = readDayMinutes(text)
  const pinnedDays = Object.keys(pins)
  let days = readDays(rest, form.days)
  if (pinnedDays.length) {
    overrides.pins = { ...pins, ...form.pins } // a value set with the button wins
    days = DAYS.filter((day) => (days ?? form.days).includes(day) || pinnedDays.includes(day))
  }
  if (days) overrides.days = days
  const hours = readHours(rest, (days ?? form.days).length)
  if (hours !== null) overrides.hours = hours
  const pinnedHours = Object.values(pins).reduce((sum, n) => sum + n, 0) / 60
  if (pinnedDays.length && pinnedHours > (hours ?? form.hours)) overrides.hours = Math.round(pinnedHours * 100) / 100
  const fatigue = readFatigue(text)
  if (fatigue !== null) overrides.fatigue = fatigue

  const wantsPlan = /\b(plan|schedule|rebalance|build|adjust|fix|give me|make|create)\b/.test(text)
  let intent = 'plan'
  if (!wantsPlan && /\bwhy\b|\banaly[sz]e\b|\bpattern\b|\bwhat (did|have) i (miss|skip)|\b(which|what) day\b.*\b(miss|skip)|\bhow (am|did|have) i\b/.test(text)) intent = 'analysis'
  // Anything that sets no value and asks for no known task gets an honest reply instead of a silent plan.
  const known = intent === 'analysis' || Object.keys(overrides).length > 0 || (wantsPlan && !/\b(diet|meal|food|eat|easier|harder)\b/.test(text)) || /\b(miss|missed|skipped)\b/.test(text)
  return { intent, overrides, understood: !text.trim() || known }
}

export function validateInput({ logs, hours, days, fatigue, pins = {}, done = {} }) {
  const errors = []
  if (Object.values(done).some(({ minutes, effort }) => !Number.isInteger(minutes) || minutes < 0 || minutes > 300 || !Number.isInteger(effort) || effort < 1 || effort > 10))
    errors.push('A finished day needs 0 to 300 minutes and an effort from 1 to 10.')
  if (Object.values(pins).some((n) => !Number.isInteger(n) || n < 10 || n > 300)) errors.push('Minutes for a day must be a whole number from 10 to 300.')
  if (typeof hours !== 'number' || !Number.isFinite(hours) || hours < 0 || hours > 40) errors.push('Hours this week must be a number from 0 to 40.')
  if (!Array.isArray(days) || days.some((day) => !DAYS.includes(day))) errors.push('Available days are not valid.')
  if (!Number.isInteger(fatigue) || fatigue < 1 || fatigue > 5) errors.push('Fatigue must be a whole number from 1 to 5.')
  const between = (n, min, max) => Number.isFinite(n) && n >= min && n <= max
  for (const log of logs) {
    const done = log.status !== 'missed' && log.actualMin > 0
    if (!between(log.plannedMin, 1, 300) || !between(log.actualMin, 0, 300) || !between(log.targetRpe, 1, 10) || (done && !between(log.actualRpe, 1, 10)))
      errors.push(`Week ${log.week} ${log.day} ${log.type}: minutes must be up to 300 and RPE 1 to 10.`)
  }
  return errors
}

/** Runs the agent: interpret, choose tools, run them in order, log each step. */
export function runAgent(form, { library, targets, sports }) {
  const log = []
  const skipped = []
  const step = (tool, why, input, run, summarize) => {
    const start = performance.now()
    const output = run()
    log.push({ step: log.length + 1, tool, why, input, summary: summarize(output), output, durationMs: performance.now() - start })
    return output
  }
  const skip = (why, ...tools) => tools.forEach((tool) => skipped.push({ tool, why }))
  const finish = (status, extra) => ({ status, input: form, log, skipped, understood, ...extra })

  const { intent, overrides, understood } = step(
    'interpretRequest',
    'Every run starts by working out what you want and checking for pain, injury or illness.',
    { request: form.request || '(empty)', hours: form.hours, days: form.days, fatigue: form.fatigue },
    () => interpretRequest(form.request, form),
    (r) => {
      if (r.intent === 'stop') return 'Pain, injury or illness mentioned. Planning stopped.'
      if (!r.understood) return 'The request was not understood, so the plan uses your saved details.'
      const changes = Object.entries(r.overrides).map(([key, value]) => `${key === 'pins' ? 'minutes' : key} = ${Array.isArray(value) ? value.join(', ') || 'none' : key === 'pins' ? Object.entries(value).map(([day, n]) => `${day} ${n}`).join(', ') : value}`)
      return `Task: ${r.intent === 'analysis' ? 'explain missed sessions' : 'build a weekly plan'}. ${changes.length ? `Your text sets ${changes.join('; ')}.` : 'Using the form values.'}`
    },
  )

  if (intent === 'stop') {
    skip('No planning when pain, injury or illness is mentioned.', 'analyzeMissedTargets', 'assessRecovery', 'searchExerciseLibrary', 'generateWeeklySchedule', 'validatePlanSafety')
    return finish('stop', { overrides })
  }

  const used = { ...form, ...overrides }
  const errors = validateInput(used)
  if (errors.length) {
    skip('Inputs need fixing first.', 'analyzeMissedTargets', 'assessRecovery', 'searchExerciseLibrary', 'generateWeeklySchedule', 'validatePlanSafety')
    return finish('invalid', { overrides, errors })
  }

  const { logs, hours, days, fatigue, focus, goal, pins = {}, done = {}, level } = used
  const target = targets[goal]
  const analysis = step(
    'analyzeMissedTargets',
    intent === 'analysis' ? 'You asked about missed sessions, and this tool answers that.' : 'The plan must respond to what was missed and why.',
    { sessionsLogged: logs.length, goal, target },
    () => analyzeMissedTargets({ logs, target }),
    (r) => (r.totalSessions ? `${r.completionPct}% completed, ${r.missed.length} skipped, ${r.underperformed.length} underperforming. ${r.pattern}` : r.pattern),
  )
  if (intent === 'analysis') {
    skip('A question about missed sessions needs analysis only.', 'assessRecovery', 'searchExerciseLibrary', 'generateWeeklySchedule', 'validatePlanSafety')
    return finish('analysis', { overrides, used, analysis })
  }

  const recovery = step(
    'assessRecovery',
    'A safe load limit is needed before adding any training.',
    { sessionsLogged: logs.length, fatigue, level },
    () => assessRecovery({ logs, fatigue, level }),
    (r) => `Safe load limit ${r.safeLoadLimit}. ${r.explanation}`,
  )
  if (hours === 0 || !days.length) {
    skip('There is no training time to plan.', 'searchExerciseLibrary', 'generateWeeklySchedule', 'validatePlanSafety')
    return finish('no-time', { overrides, used, analysis, recovery })
  }

  const priorityType = analysis.priorityType
  const sport = sports[used.sport]
  const sportSessions = sport?.sessions ?? []
  const search = step(
    'searchExerciseLibrary',
    'Finds sessions that match your sport, goal and focus within the allowed effort.',
    { sport: sport?.label ?? 'not given', goal, focus, maxRpe: recovery.allowHardSessions ? 10 : 6, priorityType },
    () => searchExerciseLibrary({ library, sport: used.sport, sportSessions, goal, focus, maxRpe: recovery.allowHardSessions ? 10 : 6, priorityType }),
    (r) => `${r.count} of ${r.searched} sessions match. Best match: ${r.matches[0]?.name ?? 'none'}.`,
  )

  const scheduleInput = { hours, days, loadLimit: recovery.safeLoadLimit, target, goalLabel: target.label, fatigue, priorityType, skippedDay: analysis.skippedDay, missedLastWeek: analysis.latestWeek.missed, pins }
  const draft = step(
    'generateWeeklySchedule',
    'Turns the findings, load limit and matching sessions into seven days.',
    { ...scheduleInput, matches: `${search.count} sessions from searchExerciseLibrary` },
    () => generateWeeklySchedule({ ...scheduleInput, matches: search.matches }),
    (r) => `${r.totals.sessions} sessions, ${r.totals.minutes} min, load ${r.totals.load}, ${r.totals.restDays} rest days.`,
  )

  const week = Object.keys(done).length
    ? step(
        'adjustRemainingWeek',
        'You marked days as done, so the days after them must fit what really happened.',
        { done, hours, days, loadLimit: recovery.safeLoadLimit, fatigue },
        () => adjustRemainingWeek({ plan: draft.plan, done, matches: search.matches, hours, days, loadLimit: recovery.safeLoadLimit, fatigue, skippedDay: analysis.skippedDay }),
        (r) => `${r.doneMinutes} min done, load ${r.doneLoad}. ${r.changes.map((c) => c.title).join('; ')}.`,
      )
    : null

  const safety = step(
    'validatePlanSafety',
    'No plan is shown until every safety rule has been checked.',
    { plan: week ? 'adjusted plan from adjustRemainingWeek' : 'draft from generateWeeklySchedule', hours, days, loadLimit: recovery.safeLoadLimit },
    () => validatePlanSafety({ plan: week?.plan ?? draft.plan, hours, days, loadLimit: recovery.safeLoadLimit }),
    (r) => (r.repaired ? `Repaired: ${r.checks.flatMap((c) => c.repairs).join('; ')}.` : `All ${r.checks.length} rules passed. No repairs needed.`),
  )

  return finish('plan', {
    overrides, used, analysis, recovery, safety,
    plan: safety.plan,
    totals: safety.totals,
    limitedBy: draft.limitedBy,
    changes: week?.changes ?? null,
    timeNote: week ? explainWeek({ week, totals: safety.totals, recovery }) : explainTime({ draft, totals: safety.totals, used, recovery }),
    adjustments: [...(week?.changes ?? []), ...explainAdjustments({ analysis, recovery, draft: { ...draft, plan: safety.plan }, totals: safety.totals, used, target, sport })],
  })
}

function explainWeek({ week, totals, recovery }) {
  const start = `So far you have done ${week.doneMinutes} min with a load of ${week.doneLoad}.`
  if (week.overLimit) return `${start} That is above your safe load of ${recovery.safeLoadLimit}, so the rest of the week is for recovery.`
  return `${start} The whole week now comes to ${totals.minutes} min, within your safe load of ${recovery.safeLoadLimit}.`
}

function explainTime({ draft, totals, used, recovery }) {
  const start = `You have ${Math.floor(used.hours * 60)} min this week, and the plan uses ${totals.minutes}.`
  if (draft.limitedBy === 'time') return start
  if (draft.limitedBy === 'target')
    return `${start} That is the full weekly amount for your goal${used.fatigue >= 4 ? ` at fatigue ${used.fatigue}` : ''}.`
  if (draft.limitedBy === 'sessions') return `${start} More days or longer sessions would be needed to use the rest.`
  const tips = []
  if (used.fatigue >= 4) tips.push(`Your fatigue of ${used.fatigue} lowers that limit.`)
  if (!recovery.hasBaseline) tips.push('Add your past workouts so the limit matches what you are used to.')
  return [start, `It stops there because it reaches your safe load of ${recovery.safeLoadLimit}, so extra hours will not add training.`, ...tips].join(' ')
}

function explainAdjustments({ analysis, recovery, draft, totals, used, target, sport }) {
  const list = []
  const { latestWeek, priorityType, skippedDay } = analysis
  list.push({ title: `Weekly load capped at ${recovery.safeLoadLimit}`, why: recovery.explanation })
  const practice = draft.plan.filter((row) => row.type === 'Skills').length
  if (practice) list.push({ title: `${practice} ${sport.label.toLowerCase()} practice ${practice === 1 ? 'session' : 'sessions'}`, why: 'Chosen because of your sport.' })
  const broughtBack = draft.plan.some((row) => row.catchUp)
  if (broughtBack && draft.catchUpSessions) {
    const rest = draft.letGo ? ` The other ${draft.letGo === 1 ? 'one is' : `${draft.letGo} are`} let go, because cramming missed work into one week raises injury risk.` : ''
    list.push({ title: `One ${priorityType.toLowerCase()} session brought back`, why: `You missed ${latestWeek.missed} last week.${rest}` })
  } else if (latestWeek.missed && !draft.catchUpSessions) {
    list.push({ title: 'Missed work let go', why: `You missed ${latestWeek.missed} last week, and catching up did not fit safely this week.` })
  }
  if (skippedDay && used.days.includes(skippedDay)) {
    const planned = draft.plan.find((row) => row.day === skippedDay).duration > 0
    if (!planned) list.push({ title: `${skippedDay} kept free`, why: `You skip ${skippedDay} most often, so sessions moved to days you usually keep.` })
  }
  for (const row of draft.plan.filter((day) => day.wanted))
    list.push(
      row.duration === row.wanted
        ? { title: `${row.day} set to ${row.duration} min`, why: 'This is your choice. The other days were adjusted to keep the week within your limits.' }
        : { title: `${row.day} set to ${row.duration} min, not ${row.wanted}`, why: 'That is the closest fit for a suitable session, your available time and your safe load.' },
    )
  if (totals.minutes < target.minutes)
    list.push({
      title: `${totals.minutes} min planned, against a ${target.minutes} min target`,
      why: used.hours * 60 < target.minutes && totals.minutes > used.hours * 60 - 10
        ? `You have ${used.hours} h this week, and the plan uses what is available.`
        : used.fatigue >= 4
          ? 'You are tired, so the week is shorter as well as easier.'
          : 'The safe load limit and your free days come before hitting the full target.',
    })
  return list
}
