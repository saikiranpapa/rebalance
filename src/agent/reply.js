// Turns a finished run into one plain answer. It only reports what the tools found.

export const DAY_NAMES = { Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday' }
export const FATIGUE_WORDS = ['Fresh', 'Good', 'Okay', 'Tired', 'Exhausted']
const REASONS = {
  'Schedule clash': 'schedule clashes',
  Fatigue: 'tiredness',
  Travel: 'travel',
  Weather: 'the weather',
  Illness: 'illness',
  'Low motivation': 'low motivation',
}

const join = (words) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : (words[0] ?? ''))
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

export function formatTime(minutes) {
  const h = Math.floor(minutes / 60)
  const m = Math.round(minutes % 60)
  return [h && `${h} h`, (m || !h) && `${m} min`].filter(Boolean).join(' ')
}

/** What the agent read in the request, in words. */
function heard({ hours, days, fatigue, pins }) {
  const parts = []
  if (pins) parts.push(Object.entries(pins).map(([day, minutes]) => `${formatTime(minutes)} on ${DAY_NAMES[day]}`).join(', '))
  else if (hours !== undefined) parts.push(`${formatTime(hours * 60)} to train`)
  if (days && !pins) parts.push(days.length === 7 ? 'free every day' : days.length ? `free on ${join(days.map((day) => DAY_NAMES[day]))}` : 'no free days')
  if (fatigue) parts.push(`feeling ${FATIGUE_WORDS[fatigue - 1].toLowerCase()}`)
  return parts.length ? `I understood: ${parts.join('; ')}.` : null
}

const LIMIT = {
  time: 'That uses the time you have.',
  load: 'More than this would be too big a jump from your recent training.',
  target: 'That is the full amount for your goal.',
  sessions: 'To use more of your time, add another free day.',
}

export function buildReply(result) {
  const { status, understood, analysis, used, plan, totals, changes, errors, overrides } = result

  if (status === 'stop')
    return {
      tone: 'stop',
      title: 'Stop training for now.',
      lines: [
        'You mentioned pain, an injury or feeling ill, so I have not made a plan. Rest, and see a doctor or physiotherapist before you train again.',
        'If you have chest pain, fainting or trouble breathing, get emergency help now.',
      ],
    }
  if (status === 'invalid') return { tone: 'stop', title: 'Something needs fixing first.', lines: errors }
  if (!understood)
    return {
      tone: 'unsure',
      title: "I didn't understand that, so nothing has changed.",
      lines: ['I can plan your week or explain missed sessions. Tell me your free hours, your free days or how tired you are.'],
    }
  if (status === 'no-time')
    return { title: 'Take this week off.', lines: ['You have no training time, and that is fine. There is nothing to make up later.'] }

  if (status === 'analysis') return explainMisses(analysis)

  if (!totals.sessions && !Object.keys(used.done ?? {}).length)
    return { title: 'Rest this week.', lines: ['No session fits inside your time and what is safe for you right now.'] }

  if (changes) {
    const marked = Object.keys(DAY_NAMES).filter((day) => used.done[day])
    return {
      title: `${join(marked.map((day) => DAY_NAMES[day]))} recorded.`,
      lines: changes.map(({ title, why }) => `${title}. ${why}`),
    }
  }

  const lines = [heard(overrides), LIMIT[result.limitedBy]]
  if (used.fatigue >= 4) lines.push(`You are ${FATIGUE_WORDS[used.fatigue - 1].toLowerCase()}, so the week is lighter and nothing is hard.`)
  const back = plan.find((row) => row.catchUp)
  if (back) lines.push(`${DAY_NAMES[back.day]} brings back one session you missed.`)
  if (!result.recovery.hasBaseline) lines.push('This is a starter plan. Add your past workouts and it will fit you better.')
  return { title: `Train ${plural(totals.sessions, 'day')} this week, ${formatTime(totals.minutes)} in total.`, lines: lines.filter(Boolean) }
}

function explainMisses({ totalSessions, missed, underperformed, skippedDay, completionPct, topReason }) {
  if (!totalSessions) return { title: 'I have no workouts from you yet.', lines: ['Add your recent workouts under "Change your details", then ask me again.'] }
  if (!missed.length && !underperformed.length) return { title: 'You are not missing sessions.', lines: ['Everything you logged was done as planned.'] }
  const reason = topReason && (REASONS[topReason] ?? topReason.toLowerCase())
  const title = skippedDay
    ? `You skip ${DAY_NAMES[skippedDay]} most${reason ? `, and your main reason is ${reason}` : ''}.`
    : reason ? `Your main reason is ${reason}.` : 'There is no clear pattern.'
  const short = underperformed.length ? ` and cut ${underperformed.length} short or took ${underperformed.length === 1 ? 'it' : 'them'} easier` : ''
  return { title, lines: [`You skipped ${plural(missed.length, 'session')}${short}. Overall you did ${completionPct}% of the minutes you planned.`] }
}
