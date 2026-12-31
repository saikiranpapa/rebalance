// Five pure tools. Same input, same output. No I/O, no hidden state.

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export const HARD_RPE = 7
// Starting weekly load by experience, used only when there is no completed training to average.
export const LEVELS = {
  beginner: { label: 'Beginner', hint: 'little or no training', load: 400 },
  regular: { label: 'Regular', hint: 'about 2 hours a week', load: 600 },
  trained: { label: 'Trained', hint: '3 hours a week or more', load: 900 },
}
const MIN_SESSION = 10
// Weekly load limit as a share of recent average load, by fatigue score.
const FATIGUE_FACTOR = { 1: 1.1, 2: 1.05, 3: 1, 4: 0.75, 5: 0.6 }

const sum = (rows, fn) => rows.reduce((total, row) => total + fn(row), 0)
const pct = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0)
const isMissed = (log) => log.status === 'missed' || log.actualMin === 0

function mostCommon(rows, key) {
  const counts = {}
  for (const row of rows) if (row[key]) counts[row[key]] = (counts[row[key]] ?? 0) + 1
  const [top] = Object.entries(counts).sort((a, b) => b[1] - a[1])
  return top ? { value: top[0], count: top[1] } : null
}

/** 1. Finds skipped and underperforming sessions, completion % and the likely pattern. */
export function analyzeMissedTargets({ logs, target }) {
  const missed = logs.filter(isMissed)
  const underperformed = logs
    .filter((log) => !isMissed(log))
    .map((log) => {
      const issues = []
      if (log.actualMin < log.plannedMin * 0.8) issues.push(`${log.actualMin} of ${log.plannedMin} min done`)
      if (log.actualRpe <= log.targetRpe - 2) issues.push(`effort ${log.actualRpe}, target ${log.targetRpe}`)
      return { ...log, issues }
    })
    .filter((log) => log.issues.length)

  const latestWeek = logs.length ? Math.max(...logs.map((log) => log.week)) : null
  const latest = logs.filter((log) => log.week === latestWeek)
  const latestMissed = latest.filter(isMissed)
  const latestMinutes = sum(latest, (log) => (isMissed(log) ? 0 : log.actualMin))

  const setbacks = [...missed, ...underperformed]
  const day = mostCommon(missed, 'day')
  const type = mostCommon(missed, 'type')
  const reason = mostCommon(setbacks, 'reason')
  let pattern = 'No sessions logged, so there is no pattern to read yet.'
  if (logs.length && !setbacks.length) pattern = 'No misses. Training is on target.'
  else if (logs.length) {
    const parts = []
    if (day?.count > 1) parts.push(`${day.value} is the day skipped most (${day.count} times)`)
    if (type?.count > 1) parts.push(`${type.value} is the session type skipped most (${type.count} times)`)
    if (reason?.count > 1) parts.push(`the main reason is "${reason.value.toLowerCase()}" (${reason.count} of ${setbacks.length} setbacks)`)
    pattern = parts.length ? `${parts.join('; ')}.` : 'Misses are scattered, with no repeated day, type or reason.'
    pattern = pattern[0].toUpperCase() + pattern.slice(1)
  }

  return {
    totalSessions: logs.length,
    completionPct: pct(sum(logs, (log) => (isMissed(log) ? 0 : Math.min(log.actualMin, log.plannedMin))), sum(logs, (log) => log.plannedMin)),
    missed,
    underperformed,
    latestWeek: {
      week: latestWeek,
      minutes: latestMinutes,
      targetMinutes: target.minutes,
      shortfallMinutes: Math.max(0, target.minutes - latestMinutes),
      sessionsDone: latest.length - latestMissed.length,
      targetSessions: target.sessions,
      missed: latestMissed.length,
    },
    skippedDay: day?.count > 1 ? day.value : null,
    topReason: reason?.count > 1 ? reason.value : null,
    // The one session type worth bringing back this week.
    priorityType: mostCommon(latestMissed, 'type')?.value ?? null,
    pattern,
  }
}

/** 2. Load = minutes x RPE. Returns the most load that is safe this week. */
export function assessRecovery({ logs, fatigue, level = 'regular' }) {
  const weeks = logs.map((log) => log.week)
  const weeklyLoads = []
  // A gap week counts as zero, so time off lowers the limit.
  if (logs.length)
    for (let week = Math.min(...weeks); week <= Math.max(...weeks); week++)
      weeklyLoads.push({
        week,
        load: sum(logs.filter((log) => log.week === week && !isMissed(log)), (log) => log.actualMin * log.actualRpe),
      })

  const averageLoad = weeklyLoads.length ? Math.round(sum(weeklyLoads, (w) => w.load) / weeklyLoads.length) : 0
  const hasBaseline = averageLoad > 0
  const base = hasBaseline ? averageLoad : LEVELS[level].load
  const tired = fatigue >= 4
  const factor = hasBaseline ? FATIGUE_FACTOR[fatigue] : Math.min(1, FATIGUE_FACTOR[fatigue])
  const baseText = hasBaseline ? `recent average load of ${averageLoad}` : `${LEVELS[level].label.toLowerCase()} starter load of ${LEVELS[level].load} (no completed sessions to average)`
  return {
    weeklyLoads,
    averageLoad,
    hasBaseline,
    fatigue,
    safeLoadLimit: Math.floor(base * factor),
    changePct: Math.round((factor - 1) * 100),
    allowHardSessions: !tired,
    explanation: tired
      ? `Fatigue ${fatigue}/5 cuts the ${baseText} by ${Math.round((1 - factor) * 100)}%, with no hard sessions.`
      : hasBaseline
        ? factor > 1 ? `Fatigue ${fatigue}/5 allows up to ${Math.round((factor - 1) * 100)}% above the ${baseText}.` : `Fatigue ${fatigue}/5 holds you at the ${baseText}, with no increase.`
        : `Uses a ${baseText}.`,
  }
}

/** 3. Ranks sessions by sport, goal, focus and the type being brought back. */
export function searchExerciseLibrary({ library, sport = null, sportSessions = [], goal, focus, maxRpe = 10, priorityType = null }) {
  // Sport practice suits any goal. Football sessions are only for footballers.
  const all = [...sportSessions.map((item) => ({ ...item, goals: [goal], sport })), ...library]
  const matches = all
    .filter((item) => item.intensity <= maxRpe && (item.type !== 'Football' || sport === 'football'))
    .map((item) => {
      const goalMatch = item.goals.includes(goal)
      const focusMatch = item.focus.includes(focus)
      const priority = item.type === priorityType
      return { ...item, score: (item.sport ? 3 : 0) + goalMatch * 3 + focusMatch * 3 + priority * 2, priority, focusMatch, relevant: goalMatch || focusMatch }
    })
    .filter((item) => item.relevant || item.priority)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .map(({ relevant, ...item }) => item)
  return { searched: all.length, count: matches.length, matches }
}

// Best k days: spread out, avoiding the day the athlete usually skips.
function pickDays(available, k, skippedDay, pins) {
  const indexes = available.map((day) => DAYS.indexOf(day)).sort((a, b) => a - b)
  let best = { score: -Infinity, days: [] }
  for (let mask = 1; mask < 1 << indexes.length; mask++) {
    const days = indexes.filter((_, i) => mask & (1 << i))
    if (days.length !== k) continue
    let score = days.includes(DAYS.indexOf(skippedDay)) ? -4 : 0
    score += days.filter((day) => pins[DAYS[day]]).length * 50 // days with chosen minutes come first
    for (let i = 1; i < days.length; i++) score -= 7 / (days[i] - days[i - 1])
    if (score > best.score) best = { score, days }
  }
  return best.days
}

const isFocusWork = (session) => session.focusMatch && session.intensity > 3

function pickHardDays(days, count) {
  const hard = []
  for (const day of days) if (hard.length < count && !hard.some((h) => day - h < 2)) hard.push(day)
  return hard
}

// Gives a day the minutes the athlete asked for, or the most that fits safely.
function applyPin(slot, wanted, { matches, slots, fits, pins }) {
  const covers = (m) => wanted >= m.minMinutes && wanted <= m.maxMinutes
  // Trading with another easier day keeps the week's sessions and hard days as they are.
  const partners = slot.hard ? [] : slots.filter((s) => s !== slot && !s.hard && !pins[DAYS[s.index]])
  const trade = (partner) => {
    const { session, catchUp } = slot
    Object.assign(slot, { session: partner.session, catchUp: partner.catchUp })
    Object.assign(partner, { session, catchUp, duration: session.minMinutes })
  }
  const longest = (a, b) => b.maxMinutes - a.maxMinutes
  const original = { ...slot }
  if (!covers(slot.session)) {
    // Another session may suit that length better. Swaps are never hard sessions.
    const lastFocus = isFocusWork(slot.session) && !slots.some((s) => s !== slot && isFocusWork(s.session))
    const rank = (m) =>
      m.score + (lastFocus && isFocusWork(m) ? 10 : 0) - (m.intensity <= 3 ? 3 : 0) - Math.abs(m.intensity - slot.session.intensity) / 2
    const free = matches.filter((m) => m.intensity < HARD_RPE && !slots.some((s) => s.session === m))
    const use = (m) => Object.assign(slot, { session: m, hard: false, catchUp: slot.catchUp && m.type === slot.session.type })
    const swap = free.filter(covers).sort((a, b) => rank(b) - rank(a))[0]
    const partner = partners.filter((s) => covers(s.session)).sort((a, b) => rank(b.session) - rank(a.session))[0]
    if (swap) use(swap)
    else if (partner) trade(partner)
    else if (wanted > slot.session.maxMinutes) {
      // Nothing is that long, so take the longest session there is.
      const longer = (m) => m.maxMinutes > slot.session.maxMinutes && (!lastFocus || isFocusWork(m))
      const bestFree = free.filter(longer).sort(longest)[0]
      const bestPartner = partners.filter((s) => s.session.maxMinutes > slot.session.maxMinutes).sort((a, b) => longest(a.session, b.session))[0]
      if (bestPartner && bestPartner.session.maxMinutes >= (bestFree?.maxMinutes ?? 0)) trade(bestPartner)
      else if (bestFree) use(bestFree)
    }
  }
  const { minMinutes, maxMinutes } = slot.session
  slot.duration = Math.min(maxMinutes, Math.max(minMinutes, wanted))
  while (!fits(slots) && slot.duration > minMinutes) slot.duration = Math.max(minMinutes, slot.duration - 5)
  if (!fits(slots)) Object.assign(slot, original)
  slot.wanted = wanted
}

const restDay = (day, reason) => ({ day, name: 'Rest', type: 'Rest', duration: 0, intensity: 0, load: 0, catchUp: false, reason })

/** 4. Builds seven days: the most sessions that fit, then fills minutes up to the caps. */
export function generateWeeklySchedule({ matches, hours, days, loadLimit, target, goalLabel, fatigue, priorityType, skippedDay, missedLastWeek, pins = {} }) {
  const minuteCap = Math.min(Math.floor(hours * 60), target.minutes * Math.min(1, FATIGUE_FACTOR[fatigue]))
  const maxSessions = Math.min(days.length, 6, fatigue >= 4 ? 4 : 6, target.sessions, Math.max(1, Math.floor(minuteCap / 30)))
  let chosen = null

  for (let k = maxSessions; k >= 1 && !chosen; k--) {
    const dayIndexes = pickDays(days, k, skippedDay, pins)
    const wantHard = fatigue >= 4 ? 0 : Math.min(target.hardSessions, Math.floor(k / 2))
    for (let h = wantHard; h >= 0 && !chosen; h--) {
      const hardDays = pickHardDays(dayIndexes, h)
      const used = []
      let catchUpPlaced = false
      const slots = dayIndexes.map((index) => {
        const hard = hardDays.includes(index)
        const pool = matches.filter((m) => (hard ? m.intensity >= HARD_RPE : m.intensity < HARD_RPE) && !used.includes(m))
        const typeCount = (m) => used.filter((u) => u.type === m.type).length
        // Repeats cost points for variety, the catch-up bonus counts once, and light work is favoured only when tired.
        // Easier slots first cover the focus area, then the athlete's sport, if neither is planned yet.
        const needsFocus = !hard && !used.some(isFocusWork)
        const needsSport = !hard && !used.some((u) => u.sport)
        const rank = (m) =>
          (needsFocus && isFocusWork(m) ? 10 : 0) +
          (needsSport && m.sport ? 8 : 0) +
          m.score - typeCount(m) * 1.5 - (m.priority && catchUpPlaced ? 2 : 0) + (m.intensity <= 3 ? (fatigue >= 4 ? 2 : -3) : 0)
        const session = [...pool].sort((a, b) => rank(b) - rank(a))[0]
        if (!session) return null
        used.push(session)
        const catchUp = !catchUpPlaced && session.type === priorityType
        catchUpPlaced ||= catchUp
        return { index, session, hard, catchUp, duration: session.minMinutes }
      })
      if (slots.some((slot) => !slot)) continue
      const fits = (list) => sum(list, (s) => s.duration) <= minuteCap && sum(list, (s) => s.duration * s.session.intensity) <= loadLimit
      if (fits(slots)) chosen = { slots, fits }
      else if (k === 1) {
        // Very little time or load: take the best single session that still fits.
        const session = matches.find((m) => m.intensity < HARD_RPE && fits([{ session: m, duration: m.minMinutes }]))
        if (session) chosen = { fits, slots: [{ index: dayIndexes[0], session, hard: false, catchUp: session.type === priorityType, duration: session.minMinutes }] }
      }
    }
  }

  if (chosen) {
    for (const slot of chosen.slots) {
      const wanted = pins[DAYS[slot.index]]
      if (wanted) applyPin(slot, wanted, { matches, pins, ...chosen })
    }
    // Add five minutes at a time, evenly, until a cap stops every session.
    let grew = true
    while (grew) {
      grew = false
      for (const slot of chosen.slots) {
        if (slot.wanted || slot.duration + 5 > slot.session.maxMinutes) continue
        slot.duration += 5
        if (chosen.fits(chosen.slots)) grew = true
        else slot.duration -= 5
      }
    }
  }

  const slots = chosen?.slots ?? []
  const plan = DAYS.map((day, index) => {
    const slot = slots.find((s) => s.index === index)
    if (!slot) {
      if (!days.includes(day)) return restDay(day, 'You are not available, so this is a rest day.')
      if (day === skippedDay) return restDay(day, `You skip ${day} most often, so nothing important sits here.`)
      return restDay(day, 'Kept free so your body can absorb the training.')
    }
    const { session, hard, catchUp, duration } = slot
    let reason = `Steady work towards your goal: ${goalLabel.toLowerCase()}.`
    if (session.intensity <= 5) reason = 'Easy effort that builds training without much strain.'
    if (session.intensity <= 3) reason = 'Light movement to help you recover.'
    if (session.sport) reason = 'Practice for your sport, so your skills stay sharp.'
    if (hard) reason = 'Key hard session, with no hard session the day before or after.'
    if (catchUp) reason = `Brings back ${session.type.toLowerCase()} work you missed last week.${hard ? ' No hard session on either side.' : ''}`
    else if (fatigue >= 4 && session.intensity > 3) reason = `Kept below hard effort because your fatigue is ${fatigue}/5.`
    if (slot.wanted)
      reason =
        slot.wanted === duration
          ? `You set this day to ${duration} min.`
          : `You asked for ${slot.wanted} min. ${duration} min is the closest that fits a suitable session and your weekly limits.`
    return { day, name: session.name, type: session.type, duration, intensity: session.intensity, load: duration * session.intensity, catchUp, reason, ...(slot.wanted && { wanted: slot.wanted }) }
  })

  const catchUps = plan.filter((row) => row.catchUp).length
  const totals = planTotals(plan)
  // Which limit stopped the plan from growing any further.
  let limitedBy = 'sessions'
  if (hours * 60 - totals.minutes < 5) limitedBy = 'time'
  else if (loadLimit - totals.load < 5 * Math.max(0, ...plan.map((row) => row.intensity))) limitedBy = 'load'
  else if (minuteCap - totals.minutes < 5) limitedBy = 'target'
  return { plan, totals, limitedBy, catchUpSessions: catchUps, letGo: Math.max(0, missedLastWeek - catchUps) }
}

/** Mid-week step. Locks the days already done and changes only the days after them. */
export function adjustRemainingWeek({ plan, done, matches, hours, days, loadLimit, fatigue, skippedDay }) {
  const marked = DAYS.filter((day) => done[day])
  const latestDay = marked.at(-1)
  const last = DAYS.indexOf(latestDay)
  const changes = []
  const rows = plan.map((row) => {
    if (!done[row.day]) return { ...row }
    const { planned, minutes, effort } = done[row.day]
    const reason = minutes ? `Done: ${minutes} of ${planned.duration} min, effort ${effort} (planned ${planned.intensity}).` : `Skipped. ${planned.duration} min was planned.`
    return { day: row.day, name: planned.name, type: planned.type, duration: minutes, intensity: minutes ? effort : 0, load: minutes * effort, catchUp: planned.catchUp && minutes > 0, done: true, reason }
  })
  const open = () => rows.filter((row, i) => i > last && row.duration > 0)
  const resize = (row, duration, intensity = row.intensity) => Object.assign(row, { duration, intensity, load: duration * intensity })
  const overTime = () => sum(rows, (row) => row.duration) > hours * 60
  const overLoad = () => sum(rows, (row) => row.load) > loadLimit
  const over = () => overTime() || overLoad()
  const names = (list) => [...new Set(list.map((row) => row.day))].join(', ')

  const latest = done[latestDay]
  const strained = latest.minutes > 0 && latest.effort >= latest.planned.intensity + 2
  const canAdd = !strained && fatigue < 4

  if (strained && open().length) {
    for (const row of open()) {
      resize(row, Math.max(MIN_SESSION, Math.round((row.duration * 0.8) / 5) * 5), row.intensity >= HARD_RPE ? 5 : row.intensity)
      row.reason = `Made lighter because ${latestDay} felt harder than planned.`
    }
    changes.push({ title: 'Rest of the week made lighter', why: `${latestDay} was planned at effort ${latest.planned.intensity} and felt like ${latest.effort}, so your body needs more recovery.` })
  }

  // One skipped session may move to a free day. Any others are let go.
  const skippedDays = marked.filter((day) => !done[day].minutes)
  if (skippedDays.length) {
    const from = skippedDays.at(-1)
    const { planned } = done[from]
    const isHard = (row) => row?.intensity >= HARD_RPE
    const shortest = matches.find((m) => m.name === planned.name)?.minMinutes ?? planned.duration
    const free = !canAdd || over() || rows.some((row) => row.catchUp) || rows.filter((row) => row.duration).length >= 6
      ? null
      : rows.find((row, i) => i > last && !row.duration && days.includes(row.day) && row.day !== skippedDay && !(planned.intensity >= HARD_RPE && (isHard(rows[i - 1]) || isHard(rows[i + 1]))))
    let moved = false
    if (free) {
      const rest = { ...free }
      Object.assign(free, { name: planned.name, type: planned.type, catchUp: true, reason: `Moved here because you skipped it on ${from}.` })
      resize(free, planned.duration, planned.intensity)
      while (over() && free.duration - 5 >= shortest) resize(free, free.duration - 5)
      if (over()) Object.assign(free, rest)
      else moved = true
    }
    changes.push(moved
      ? { title: `${from} session moved to ${free.day}`, why: 'Only one skipped session comes back in a week, and only when it fits safely.' }
      : { title: `${from} session let go`, why: 'There is no free day where it fits safely, so it is not squeezed into another day.' })
  }

  // Too much done already: shorten the longest remaining session until the week fits.
  const cut = []
  const limits = [overTime() && 'available hours', overLoad() && 'safe load'].filter(Boolean).join(' and ')
  while (over() && open().length) {
    const row = open().sort((a, b) => b.duration - a.duration)[0]
    cut.push(row)
    if (row.duration - 5 < MIN_SESSION) Object.assign(row, restDay(row.day, `Now a rest day, to respect your ${limits}.`))
    else {
      resize(row, row.duration - 5)
      row.reason = `Shortened to keep the week within your ${limits}.`
    }
  }
  if (cut.length) changes.push({ title: `${names(cut)} reduced`, why: `What you have done so far leaves less room in your ${limits}.` })

  // Minutes lost from shortened sessions go to easy days only, at most 10 extra a day.
  const lost = Math.floor(sum(marked.filter((day) => done[day].minutes), (day) => done[day].planned.duration - done[day].minutes) / 5) * 5
  if (lost > 0) {
    const easy = open().filter((row) => row.intensity <= 5)
    const added = new Map()
    let left = canAdd && !cut.length ? lost : 0
    let grew = true
    while (left > 0 && grew) {
      grew = false
      for (const row of easy) {
        const extra = added.get(row) ?? 0
        const max = matches.find((m) => m.name === row.name)?.maxMinutes ?? row.duration
        if (left <= 0 || extra >= 10 || row.duration + 5 > max) continue
        resize(row, row.duration + 5)
        if (over()) resize(row, row.duration - 5)
        else {
          added.set(row, extra + 5)
          left -= 5
          grew = true
        }
      }
    }
    for (const [row, extra] of added) row.reason = `${extra} min added, to recover part of the time you lost.`
    const back = sum([...added.values()], (n) => n)
    changes.push(back
      ? { title: `${back} of the ${lost} minutes you missed are added back`, why: `Spread over easy days (${names([...added.keys()])}), inside your safe load.${back < lost ? ' The rest is let go.' : ''}` }
      : { title: `The ${lost} minutes you missed are let go`, why: strained || fatigue >= 4 ? 'You need recovery more than extra minutes.' : 'No easy day has safe room for more.' })
  }
  if (!changes.length) changes.push({ title: 'Rest of the week unchanged', why: 'What you did is close to the plan.' })

  const doneRows = rows.filter((row) => row.done)
  return { plan: rows, changes, doneMinutes: sum(doneRows, (row) => row.duration), doneLoad: sum(doneRows, (row) => row.load), overLimit: overLoad() }
}

export function planTotals(plan) {
  const training = plan.filter((row) => row.duration > 0)
  return {
    sessions: training.length,
    minutes: sum(training, (row) => row.duration),
    load: sum(training, (row) => row.load),
    hardSessions: training.filter((row) => row.intensity >= HARD_RPE).length,
    restDays: plan.length - training.length,
  }
}

/** 5. Checks every safety rule and repairs any violation. */
export function validatePlanSafety({ plan, hours, days, loadLimit }) {
  const fixed = plan.map((row) => ({ ...row }))
  const checks = []
  const training = () => fixed.filter((row) => row.duration > 0)
  const open = () => training().filter((row) => !row.done) // days already done cannot be changed
  const toRest = (row, reason) => Object.assign(row, restDay(row.day, reason))
  const check = (rule, limit, repair) => {
    const repairs = repair()
    checks.push({ rule, limit, status: repairs.length ? 'repaired' : 'passed', repairs })
  }
  // Shortens the longest session until the total fits.
  const trim = (over, why) => {
    const touched = new Set()
    while (over()) {
      const row = open().sort((a, b) => b.duration - a.duration)[0]
      if (!row) return [`Already above ${why} from training done, so nothing more is planned`]
      touched.add(row.day)
      if (row.duration - 5 < MIN_SESSION) toRest(row, `Removed to stay within ${why}.`)
      else {
        row.duration -= 5
        row.load = row.duration * row.intensity
      }
    }
    return touched.size ? [`Shortened ${[...touched].join(', ')} to stay within ${why}`] : []
  }

  check('Available days only', days.join(', ') || 'none', () =>
    open().filter((row) => !days.includes(row.day)).map((row) => {
      toRest(row, 'You are not available, so this is a rest day.')
      return `Cleared ${row.day}`
    }))

  check('Missed work is not crammed in', 'one catch-up session at most', () =>
    open().filter((row) => row.catchUp).slice(training().some((row) => row.done && row.catchUp) ? 0 : 1).map((row) => {
      toRest(row, 'Extra catch-up work removed.')
      return `Removed the extra catch-up on ${row.day}`
    }))

  check('At least one rest day', '1 or more', () => {
    if (training().length < 7) return []
    const row = open().sort((a, b) => a.load - b.load)[0]
    if (!row) return ['You trained all seven days, so rest as soon as you can']
    toRest(row, 'Turned into the weekly rest day.')
    return [`Made ${row.day} a rest day`]
  })

  check('No hard sessions on consecutive days', `hard = RPE ${HARD_RPE}+`, () => {
    const repairs = []
    for (let i = 1; i < fixed.length; i++)
      if (!fixed[i].done && fixed[i].intensity >= HARD_RPE && fixed[i - 1].intensity >= HARD_RPE) {
        const row = fixed[i]
        Object.assign(row, { intensity: 5, load: row.duration * 5, reason: `Eased to RPE 5 because ${fixed[i - 1].day} is hard.` })
        repairs.push(`Eased ${row.day} to RPE 5`)
      }
    return repairs
  })

  check('Within available hours', `${hours} h`, () => trim(() => sum(training(), (r) => r.duration) > hours * 60, 'your available hours'))
  check('Within safe load', `${loadLimit}`, () => trim(() => sum(training(), (r) => r.load) > loadLimit, 'the safe load limit'))

  return { safe: true, repaired: checks.some((c) => c.status === 'repaired'), checks, plan: fixed, totals: planTotals(fixed) }
}
