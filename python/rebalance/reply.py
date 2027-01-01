"""Turns a finished run into one plain answer. It only reports what the tools found."""

import math

from .tools import round_half_up

DAY_NAMES = {"Mon": "Monday", "Tue": "Tuesday", "Wed": "Wednesday", "Thu": "Thursday", "Fri": "Friday", "Sat": "Saturday", "Sun": "Sunday"}
FATIGUE_WORDS = ["Fresh", "Good", "Okay", "Tired", "Exhausted"]
REASONS = {
    "Schedule clash": "schedule clashes",
    "Fatigue": "tiredness",
    "Travel": "travel",
    "Weather": "the weather",
    "Illness": "illness",
    "Low motivation": "low motivation",
}
LIMIT = {
    "time": "That uses the time you have.",
    "load": "More than this would be too big a jump from your recent training.",
    "target": "That is the full amount for your goal.",
    "sessions": "To use more of your time, add another free day.",
}


def join_words(words):
    """["a", "b", "c"] becomes "a, b and c"."""
    words = list(words)
    return f"{', '.join(words[:-1])} and {words[-1]}" if len(words) > 1 else "".join(words)


def plural(count, word):
    return f"{count} {word}{'' if count == 1 else 's'}"


def format_time(minutes):
    """220 becomes "3 h 40 min"."""
    hours = math.floor(minutes / 60)
    rest = round_half_up(minutes % 60)
    parts = [f"{hours} h"] if hours else []
    if rest or not hours:
        parts.append(f"{rest} min")
    return " ".join(parts)


def heard(overrides):
    """What the agent read in the request, in words."""
    parts = []
    pins, days = overrides.get("pins"), overrides.get("days")
    if pins:
        parts.append(", ".join(f"{format_time(minutes)} on {DAY_NAMES[day]}" for day, minutes in pins.items()))
    else:
        if "hours" in overrides:
            parts.append(f"{format_time(overrides['hours'] * 60)} to train")
        if days is not None:
            if len(days) == 7:
                parts.append("free every day")
            else:
                parts.append(f"free on {join_words(DAY_NAMES[day] for day in days)}" if days else "no free days")
    if "fatigue" in overrides:
        parts.append(f"feeling {FATIGUE_WORDS[overrides['fatigue'] - 1].lower()}")
    return [f"I understood: {'; '.join(parts)}."] if parts else []


def build_reply(result):
    """Returns {"tone", "title", "lines"}. Tone is "stop", "unsure" or None."""

    def reply(title, lines, tone=None):
        return {"tone": tone, "title": title, "lines": lines}

    status = result["status"]
    if status == "stop":
        return reply(
            "Stop training for now.",
            [
                "You mentioned pain, an injury or feeling ill, so I have not made a plan. Rest, and see a doctor or physiotherapist before you train again.",
                "If you have chest pain, fainting or trouble breathing, get emergency help now.",
            ],
            "stop",
        )
    if status == "invalid":
        return reply("Something needs fixing first.", result["errors"], "stop")
    if not result["understood"]:
        return reply(
            "I didn't understand that, so nothing has changed.",
            ["I can plan your week or explain missed sessions. Tell me your free hours, your free days or how tired you are."],
            "unsure",
        )
    if status == "no-time":
        return reply("Take this week off.", ["You have no training time, and that is fine. There is nothing to make up later."])
    if status == "analysis":
        return reply(*explain_misses(result["analysis"]))

    used, totals = result["used"], result["totals"]
    if not totals["sessions"] and not used["done"]:
        return reply("Rest this week.", ["No session fits inside your time and what is safe for you right now."])
    if result["changes"]:
        marked = [name for day, name in DAY_NAMES.items() if day in used["done"]]
        return reply(f"{join_words(marked)} recorded.", [f"{change['title']}. {change['why']}" for change in result["changes"]])

    lines = heard(result["overrides"]) + [LIMIT[result["limited_by"]]]
    if used["fatigue"] >= 4:
        lines.append(f"You are {FATIGUE_WORDS[used['fatigue'] - 1].lower()}, so the week is lighter and nothing is hard.")
    back = next((row for row in result["plan"] if row["catch_up"]), None)
    if back:
        lines.append(f"{DAY_NAMES[back['day']]} brings back one session you missed.")
    if not result["recovery"]["has_baseline"]:
        lines.append("This is a starter plan. Add your past workouts and it will fit you better.")
    return reply(f"Train {plural(totals['sessions'], 'day')} this week, {format_time(totals['minutes'])} in total.", lines)


def explain_misses(analysis):
    missed, shortened = analysis["missed"], analysis["underperformed"]
    if not analysis["total_sessions"]:
        return "I have no workouts from you yet.", ['Add your recent workouts under "Change your details", then ask me again.']
    if not missed and not shortened:
        return "You are not missing sessions.", ["Everything you logged was done as planned."]

    reason = analysis["top_reason"] and REASONS.get(analysis["top_reason"], analysis["top_reason"].lower())
    if analysis["skipped_day"]:
        title = f"You skip {DAY_NAMES[analysis['skipped_day']]} most" + (f", and your main reason is {reason}." if reason else ".")
    else:
        title = f"Your main reason is {reason}." if reason else "There is no clear pattern."
    short = f" and cut {len(shortened)} short or took {'it' if len(shortened) == 1 else 'them'} easier" if shortened else ""
    return title, [f"You skipped {plural(len(missed), 'session')}{short}. Overall you did {analysis['completion_pct']}% of the minutes you planned."]
