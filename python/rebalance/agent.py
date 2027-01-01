"""The agent: reads a request, chooses the tools, runs them in order and logs each step."""

import json
import math
import re
from pathlib import Path

from .tools import (
    DAYS,
    adjust_remaining_week,
    analyze_missed_targets,
    assess_recovery,
    generate_weekly_schedule,
    round_half_up,
    search_exercise_library,
    show_number,
    validate_plan_safety,
)

# The website and this version read the same data files.
DATA_FOLDER = Path(__file__).resolve().parents[2] / "src" / "data"


def load_data(name):
    return json.loads((DATA_FOLDER / f"{name}.json").read_text(encoding="utf-8"))


ATHLETES = load_data("athletes")
LIBRARY = load_data("exercises")
SPORTS = load_data("sports")
TARGETS = load_data("targets")


# ---------------------------------------------------------------- Reading the request


def has(pattern, text):
    return re.search(pattern, text, re.ASCII) is not None


JOINT = "(knee|ankle|hip|back|shoulder|wrist|elbow|neck|foot|shin|hamstring|calf|groin)"
PAIN = (
    r"\b(pain(s|ful)?|hurt\w*|injur\w*|sprain\w*|strain(ed)?|torn|tore|fractur\w*|swollen|swelling|dizzy|faint\w*"
    r"|aching|aches?|cramp\w*|sick|ill|fever|flu|vomit\w*|unwell|not (feeling )?well|concussion|(broke|broken) my"
    r"|chest tightness|tight chest|pulled (a|my) \w+|(twisted|rolled) my"
    rf"|sore {JOINT}|{JOINT} (is|are|feels) (\w+ )?sore)\b"
)
NO_PAIN = r"\b(no|not|without|zero|never) (any |more )?(pain|injur|hurt)\w*( or (pain|injur)\w*)?|\b(pain|injury)[- ]free\b"
DAY = r"(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs?(?:day)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)s?"
LENGTH = r"(?:\d+(?:\.\d+)?[\s-]*(?:hours?|hrs?|h|minutes?|mins?)|half an hour|an hour)"
NUMBERS = {"one": "1", "two": "2", "three": "3", "four": "4", "five": "5", "six": "6", "seven": "7", "eight": "8", "nine": "9", "ten": "10"}


def to_day(word):
    return word[:3].capitalize()


def expand_day_range(match):
    """ "mon to wed" becomes "mon tue wed"."""
    start, end = DAYS.index(to_day(match[1])), DAYS.index(to_day(match[2]))
    return " ".join(DAYS[start : end + 1]).lower() if start <= end else f"{match[1]} {match[2]}"


def read_days(text, form_days):
    """The days the athlete can train, or None if the text does not say."""
    include, exclude = [], []
    every_day = False
    count = None
    for clause in re.split(rf"[.;!?\n]|\bbut\b|\bso\b|\band (?=i\b|can|only)|,(?!\s*(?:and |or )?{DAY}\b)", text, flags=re.ASCII):
        if has(r"\b(missed|skipped|missing|skipping|last|yesterday|(today|tomorrow) is)\b", clause):
            continue  # not about availability
        clause = re.sub(rf"\b({DAY})\s*(?:-|to|through)\s*({DAY})\b", expand_day_range, clause, flags=re.ASCII)
        clause = re.sub(r"\bweekends?\b", "sat sun", clause, flags=re.ASCII)
        clause = re.sub(r"\bweekdays?\b", "mon tue wed thu fri", clause, flags=re.ASCII)
        if has(r"\b(every ?day|all (week|days)|daily|any day)\b", clause):
            every_day = True
        number = re.search(r"(?<!\bin )(?<!\bfor )(?<!\bpast )\b([0-7]) days?\b(?! ago)", clause, re.ASCII)
        if number:
            count = int(number[1])

        # Days before the negative word are available, days after it are not.
        negative = re.search(r"\b(can't|cannot|cant|can not|don't|dont|won't|wont|not|no|except|busy|unavailable|off|without|rest|away|avoid)\b", clause, re.ASCII)
        both_sides = (
            negative is not None
            and has(r"busy|unavailable|off|away|can't|cannot|cant|can not", negative[0])
            and not has(r"\b(train|only|available|free)\b", clause[: negative.start()])
        )
        for match in re.finditer(rf"\b{DAY}\b", clause, re.ASCII):
            blocked = negative is not None and (match.start() > negative.start() or both_sides)
            (exclude if blocked else include).append(to_day(match[0]))

    if not include and not exclude and not every_day and count is None:
        return None
    allowed = include or (DAYS if every_day else form_days)
    days = [day for day in DAYS if day in allowed and day not in exclude]
    if count is not None and count < len(days):
        days = [days[i * len(days) // count] for i in range(count)]  # spread evenly
    return days


def read_hours(text, day_count):
    """The hours available this week, or None if the text does not say."""
    if has(r"\bno time\b|\b(can't|cannot|cant) train (this week|at all)\b|^i (can't|cannot|cant) train\W*$", text):
        return 0
    text = re.sub(r"\b(slept|sleep|sleeping|missed|lost|skipped)\b[^.,;!?]*", " ", text, flags=re.ASCII)
    text = re.sub(r"\bhalf an hour\b", "30 min", text, flags=re.ASCII)
    text = re.sub(r"\ban hour\b", "1 hour", text, flags=re.ASCII)
    text = re.sub(r"(\d+) and a half hours?", r"\1.5 hours", text, flags=re.ASCII)
    hours = re.search(r"(\d+(?:\.\d+)?)[\s-]*(?:hours?|hrs?|h)\b", text, re.ASCII)
    minutes = re.search(r"(\d+)[\s-]*(?:minutes?|mins?)\b", text, re.ASCII)
    if not hours and not minutes:
        return None
    total = (float(hours[1]) if hours else 0) + (int(minutes[1]) if minutes else 0) / 60
    per_day = has(r"\b(hours?|hrs?|h|minutes?|mins?) (per|a|each|every) ?day\b|\b(hours?|hrs?|minutes?|mins?) each\b|\bdaily\b", text)
    return round_half_up(total * (day_count if per_day else 1) * 100) / 100


def read_fatigue(text):
    """A score from 1 (fresh) to 5 (exhausted), or None if the text does not say."""
    score = re.search(r"\bfatigue\D{0,12}(\d+)", text, re.ASCII)
    if score:
        return min(5, max(1, int(score[1])))
    if has(r"\b(not|isn't|never) (\w+ )?(tired|exhausted|fatigued)\b|\bfeeling (great|good)\b", text):
        return 2
    if has(r"\b(fresh|well rested|energi[sz]ed)\b", text):
        return 1
    if has(r"\b(exhausted|burn(t|ed) out|wrecked|drained|shattered|(very|so|really|extremely) (tired|fatigued)|no energy)\b", text):
        return 5
    if has(r"\b(tired|fatigued|worn out|sleepy|(am|i'm|im|feeling|very) tried)\b", text):
        return 4
    return None


def to_minutes(words):
    if words == "half an hour":
        return 30
    if words == "an hour":
        return 60
    number = float(re.match(r"\d+(?:\.\d+)?", words, re.ASCII)[0])
    return round_half_up(number * (1 if "m" in words else 60))


def read_day_minutes(text):
    """Finds "2 hours on Tuesday" or "Sunday for 3 hours". Returns those days and the text without them.

    "I only have 2 hours on Tuesday" is about free time, so it is left alone.
    """
    pins = {}
    if has(r"\b(only|have|max|free|available|missed|skipped|slept|each|every|per|daily)\b", text):
        return pins, text

    def length_first(match):
        pins[to_day(match[2])] = to_minutes(match[1])
        return " "

    def day_first(match):
        pins[to_day(match[1])] = to_minutes(match[2])
        return " "

    text = re.sub(rf"\b({LENGTH}) (?:on |of \w+ on )({DAY})\b", length_first, text, flags=re.ASCII)
    text = re.sub(rf"\b({DAY}) (?:for )?({LENGTH})\b", day_first, text, flags=re.ASCII)
    return pins, text


def interpret_request(request, form):
    """Turns free text into an intent, plus any changes to hours, days and fatigue."""
    text = re.sub("[’‘]", "'", (request or "").lower())
    text = re.sub(r"\b(no|not) more than\b", "max", text, flags=re.ASCII)
    words = "|".join(NUMBERS)
    text = re.sub(rf"\b({words})\b(?= (?:hours?|hrs?|days?|minutes?|mins?|and a half))", lambda match: NUMBERS[match[1]], text, flags=re.ASCII)

    if has(PAIN, re.sub(NO_PAIN, " ", text, flags=re.ASCII)):
        return {"intent": "stop", "overrides": {}, "understood": True}

    overrides = {}
    pins, rest = read_day_minutes(text)
    days = read_days(rest, form["days"])
    if pins:
        overrides["pins"] = {**pins, **(form.get("pins") or {})}  # a value set with the button wins
        kept = form["days"] if days is None else days
        days = [day for day in DAYS if day in kept or day in pins]
    if days is not None:
        overrides["days"] = days
    hours = read_hours(rest, len(form["days"] if days is None else days))
    if hours is not None:
        overrides["hours"] = hours
    pinned_hours = sum(pins.values()) / 60
    if pins and pinned_hours > ((form["hours"] or 0) if hours is None else hours):
        overrides["hours"] = round_half_up(pinned_hours * 100) / 100
    fatigue = read_fatigue(text)
    if fatigue is not None:
        overrides["fatigue"] = fatigue

    wants_plan = has(r"\b(plan|schedule|rebalance|build|adjust|fix|give me|make|create)\b", text)
    asks_why = has(
        r"\bwhy\b|\banaly[sz]e\b|\bpattern\b|\bwhat (did|have) i (miss|skip)|\b(which|what) day\b.*\b(miss|skip)|\bhow (am|did|have) i\b",
        text,
    )
    intent = "analysis" if asks_why and not wants_plan else "plan"
    # Anything that sets no value and asks for no known task gets an honest reply instead of a silent plan.
    understood = (
        not text.strip()
        or intent == "analysis"
        or bool(overrides)
        or (wants_plan and not has(r"\b(diet|meal|food|eat|easier|harder)\b", text))
        or has(r"\b(miss|missed|skipped)\b", text)
    )
    return {"intent": intent, "overrides": overrides, "understood": understood}


# ---------------------------------------------------------------- Checking the inputs


def is_number(value, low, high):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and low <= value <= high


def is_whole(value, low, high):
    return is_number(value, low, high) and value == int(value)


def validate_input(form):
    """A list of problems with the details, empty when they are fine."""
    errors = []
    if not all(is_whole(day["minutes"], 0, 300) and is_whole(day["effort"], 1, 10) for day in form["done"].values()):
        errors.append("A finished day needs 0 to 300 minutes and an effort from 1 to 10.")
    if not all(is_whole(minutes, 10, 300) for minutes in form["pins"].values()):
        errors.append("Minutes for a day must be a whole number from 10 to 300.")
    if not is_number(form["hours"], 0, 40):
        errors.append("Hours this week must be a number from 0 to 40.")
    if not all(day in DAYS for day in form["days"]):
        errors.append("Available days are not valid.")
    if not is_whole(form["fatigue"], 1, 5):
        errors.append("Fatigue must be a whole number from 1 to 5.")
    for log in form["logs"]:
        fine = is_number(log["plannedMin"], 1, 300) and is_number(log["actualMin"], 0, 300) and is_number(log["targetRpe"], 1, 10)
        if fine and log["status"] != "missed" and log["actualMin"] > 0:
            fine = is_number(log["actualRpe"], 1, 10)
        if not fine:
            errors.append(f"Week {log['week']} {log['day']} {log['type']}: minutes must be up to 300 and RPE 1 to 10.")
    return errors


# ---------------------------------------------------------------- Running the agent


def run_agent(form):
    """Runs the tools the request needs and returns the plan, the reasons and a log of every step."""
    form = {"pins": {}, "done": {}, "level": None, "request": "", **form}
    log, skipped = [], []

    def step(tool, why, output, summary):
        log.append({"step": len(log) + 1, "tool": tool, "why": why, "summary": summary})
        return output

    def skip(why, *tools):
        skipped.extend({"tool": tool, "why": why} for tool in tools)

    # Step 1: what does the athlete want?
    request = interpret_request(form["request"], form)
    overrides, understood = request["overrides"], request["understood"]
    step(
        "interpret_request",
        "Every run starts by working out what you want and checking for pain, injury or illness.",
        request,
        summarize_request(request),
    )

    def finish(status, **extra):
        return {"status": status, "log": log, "skipped": skipped, "understood": understood, "overrides": overrides, **extra}

    planning = ["assess_recovery", "search_exercise_library", "generate_weekly_schedule", "validate_plan_safety"]
    if request["intent"] == "stop":
        skip("No planning when pain, injury or illness is mentioned.", "analyze_missed_targets", *planning)
        return finish("stop")

    used = {**form, **overrides}  # the request wins over the saved details
    errors = validate_input(used)
    if errors:
        skip("Inputs need fixing first.", "analyze_missed_targets", *planning)
        return finish("invalid", errors=errors)

    logs, hours, days, fatigue = used["logs"], used["hours"], used["days"], used["fatigue"]
    target = TARGETS[used["goal"]]

    # Step 2: what was missed, and why?
    analysis = analyze_missed_targets(logs, target)
    summary = analysis["pattern"]
    if analysis["total_sessions"]:
        summary = f"{analysis['completion_pct']}% completed, {len(analysis['missed'])} skipped, {len(analysis['underperformed'])} underperforming. {summary}"
    asked_why = request["intent"] == "analysis"
    why = "You asked about missed sessions, and this tool answers that." if asked_why else "The plan must respond to what was missed and why."
    step("analyze_missed_targets", why, analysis, summary)
    if asked_why:
        skip("A question about missed sessions needs analysis only.", *planning)
        return finish("analysis", used=used, analysis=analysis)

    # Step 3: how much is safe?
    recovery = assess_recovery(logs, fatigue, used["level"])
    limit = recovery["safe_load_limit"]
    step("assess_recovery", "A safe load limit is needed before adding any training.", recovery, f"Safe load limit {limit}. {recovery['explanation']}")
    if hours == 0 or not days:
        skip("There is no training time to plan.", *planning[1:])
        return finish("no-time", used=used, analysis=analysis, recovery=recovery)

    # Step 4: which sessions suit this athlete?
    sport = SPORTS.get(used.get("sport"))
    search = search_exercise_library(
        LIBRARY,
        goal=used["goal"],
        focus=used["focus"],
        sport=used.get("sport"),
        sport_sessions=sport["sessions"] if sport else [],
        max_rpe=10 if recovery["allow_hard_sessions"] else 6,
        priority_type=analysis["priority_type"],
    )
    matches = search["matches"]
    step(
        "search_exercise_library",
        "Finds sessions that match your sport, goal and focus within the allowed effort.",
        search,
        f"{search['count']} of {search['searched']} sessions match. Best match: {matches[0]['name'] if matches else 'none'}.",
    )

    # Step 5: what goes on which day?
    draft = generate_weekly_schedule(
        matches,
        hours=hours,
        days=days,
        load_limit=limit,
        target=target,
        fatigue=fatigue,
        priority_type=analysis["priority_type"],
        skipped_day=analysis["skipped_day"],
        missed_last_week=analysis["latest_week"]["missed"],
        pins=used["pins"],
    )
    totals = draft["totals"]
    step(
        "generate_weekly_schedule",
        "Turns the findings, load limit and matching sessions into seven days.",
        draft,
        f"{totals['sessions']} sessions, {totals['minutes']} min, load {totals['load']}, {totals['rest_days']} rest days.",
    )

    # Step 6, only when a day is marked: what do the days after it need?
    week = None
    if used["done"]:
        week = adjust_remaining_week(draft["plan"], used["done"], matches, hours, days, limit, fatigue, analysis["skipped_day"])
        step(
            "adjust_remaining_week",
            "You marked days as done, so the days after them must fit what really happened.",
            week,
            f"{week['done_minutes']} min done, load {week['done_load']}. {'; '.join(change['title'] for change in week['changes'])}.",
        )

    # Step 7: is it safe?
    safety = validate_plan_safety(week["plan"] if week else draft["plan"], hours, days, limit)
    if safety["repaired"]:
        summary = f"Repaired: {'; '.join(repair for check in safety['checks'] for repair in check['repairs'])}."
    else:
        summary = f"All {len(safety['checks'])} rules passed. No repairs needed."
    step("validate_plan_safety", "No plan is shown until every safety rule has been checked.", safety, summary)

    plan, totals = safety["plan"], safety["totals"]
    changes = week["changes"] if week else None
    return finish(
        "plan",
        used=used,
        analysis=analysis,
        recovery=recovery,
        safety=safety,
        plan=plan,
        totals=totals,
        limited_by=draft["limited_by"],
        changes=changes,
        time_note=explain_week(week, totals, limit) if week else explain_time(draft, totals, used, recovery),
        adjustments=(changes or []) + explain_adjustments(analysis, recovery, draft, plan, totals, used, target, sport),
    )


# ---------------------------------------------------------------- Explaining the result


def summarize_request(request):
    if request["intent"] == "stop":
        return "Pain, injury or illness mentioned. Planning stopped."
    if not request["understood"]:
        return "The request was not understood, so the plan uses your saved details."
    changes = []
    for key, value in request["overrides"].items():
        if key == "pins":
            changes.append("minutes = " + ", ".join(f"{day} {minutes}" for day, minutes in value.items()))
        elif key == "days":
            changes.append("days = " + (", ".join(value) or "none"))
        else:
            changes.append(f"{key} = {show_number(value)}")
    task = "explain missed sessions" if request["intent"] == "analysis" else "build a weekly plan"
    return f"Task: {task}. " + (f"Your text sets {'; '.join(changes)}." if changes else "Using the form values.")


def explain_week(week, totals, limit):
    start = f"So far you have done {week['done_minutes']} min with a load of {week['done_load']}."
    if week["over_limit"]:
        return f"{start} That is above your safe load of {limit}, so the rest of the week is for recovery."
    return f"{start} The whole week now comes to {totals['minutes']} min, within your safe load of {limit}."


def explain_time(draft, totals, used, recovery):
    start = f"You have {math.floor(used['hours'] * 60)} min this week, and the plan uses {totals['minutes']}."
    tired = used["fatigue"] >= 4
    if draft["limited_by"] == "time":
        return start
    if draft["limited_by"] == "target":
        fatigue = f" at fatigue {used['fatigue']}" if tired else ""
        return f"{start} That is the full weekly amount for your goal{fatigue}."
    if draft["limited_by"] == "sessions":
        return f"{start} More days or longer sessions would be needed to use the rest."
    parts = [start, f"It stops there because it reaches your safe load of {recovery['safe_load_limit']}, so extra hours will not add training."]
    if tired:
        parts.append(f"Your fatigue of {used['fatigue']} lowers that limit.")
    if not recovery["has_baseline"]:
        parts.append("Add your past workouts so the limit matches what you are used to.")
    return " ".join(parts)


def explain_adjustments(analysis, recovery, draft, plan, totals, used, target, sport):
    notes = []

    def note(title, why):
        notes.append({"title": title, "why": why})

    missed = analysis["latest_week"]["missed"]
    skipped_day = analysis["skipped_day"]
    note(f"Weekly load capped at {recovery['safe_load_limit']}", recovery["explanation"])

    practice = sum(row["type"] == "Skills" for row in plan)
    if practice:
        note(f"{practice} {sport['label'].lower()} practice {'session' if practice == 1 else 'sessions'}", "Chosen because of your sport.")

    if draft["catch_up_sessions"] and any(row["catch_up"] for row in plan):
        rest = ""
        if draft["let_go"]:
            others = "one is" if draft["let_go"] == 1 else f"{draft['let_go']} are"
            rest = f" The other {others} let go, because cramming missed work into one week raises injury risk."
        note(f"One {analysis['priority_type'].lower()} session brought back", f"You missed {missed} last week.{rest}")
    elif missed and not draft["catch_up_sessions"]:
        note("Missed work let go", f"You missed {missed} last week, and catching up did not fit safely this week.")

    if skipped_day and skipped_day in used["days"] and not plan[DAYS.index(skipped_day)]["duration"]:
        note(f"{skipped_day} kept free", f"You skip {skipped_day} most often, so sessions moved to days you usually keep.")

    for row in plan:
        if not row.get("wanted"):
            continue
        if row["duration"] == row["wanted"]:
            note(f"{row['day']} set to {row['duration']} min", "This is your choice. The other days were adjusted to keep the week within your limits.")
        else:
            note(f"{row['day']} set to {row['duration']} min, not {row['wanted']}", "That is the closest fit for a suitable session, your available time and your safe load.")

    if totals["minutes"] < target["minutes"]:
        free_minutes = used["hours"] * 60
        if free_minutes < target["minutes"] and totals["minutes"] > free_minutes - 10:
            why = f"You have {show_number(used['hours'])} h this week, and the plan uses what is available."
        elif used["fatigue"] >= 4:
            why = "You are tired, so the week is shorter as well as easier."
        else:
            why = "The safe load limit and your free days come before hitting the full target."
        note(f"{totals['minutes']} min planned, against a {target['minutes']} min target", why)
    return notes
