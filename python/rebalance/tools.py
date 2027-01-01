"""The agent's six tools. The same input always gives the same output.

Load = minutes x effort (RPE, 1 to 10). A session is hard at effort 7 or more.
"""

import math
from collections import Counter

DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
HARD_RPE = 7
MIN_SESSION = 10

# Starting weekly load by experience, used only when there is no completed training to average.
LEVELS = {
    "beginner": {"label": "Beginner", "hint": "little or no training", "load": 400},
    "regular": {"label": "Regular", "hint": "about 2 hours a week", "load": 600},
    "trained": {"label": "Trained", "hint": "3 hours a week or more", "load": 900},
}

# Weekly load limit as a share of recent average load, by fatigue score.
FATIGUE_FACTOR = {1: 1.1, 2: 1.05, 3: 1, 4: 0.75, 5: 0.6}


def round_half_up(number):
    """Rounds 2.5 to 3. Python's own round() gives 2."""
    return math.floor(number + 0.5)


def show_number(number):
    """5.0 becomes "5" and 2.25 stays "2.25"."""
    return f"{number:.10g}"


def is_missed(log):
    return log["status"] == "missed" or log["actualMin"] == 0


def most_common(rows, key):
    """The most frequent value and its count, or (None, 0)."""
    counts = Counter(row[key] for row in rows if row[key])
    return counts.most_common(1)[0] if counts else (None, 0)


def rest_day(day, reason):
    return {"day": day, "name": "Rest", "type": "Rest", "duration": 0, "intensity": 0, "load": 0, "catch_up": False, "reason": reason}


def plan_totals(plan):
    training = [row for row in plan if row["duration"] > 0]
    return {
        "sessions": len(training),
        "minutes": sum(row["duration"] for row in training),
        "load": sum(row["load"] for row in training),
        "hard_sessions": sum(row["intensity"] >= HARD_RPE for row in training),
        "rest_days": len(plan) - len(training),
    }


# ---------------------------------------------------------------- 1. Missed targets


def analyze_missed_targets(logs, target):
    """Finds skipped and shortened sessions, the % completed and the likely pattern."""
    missed = [log for log in logs if is_missed(log)]
    underperformed = []
    for log in logs:
        if is_missed(log):
            continue
        issues = []
        if log["actualMin"] < log["plannedMin"] * 0.8:
            issues.append(f"{show_number(log['actualMin'])} of {show_number(log['plannedMin'])} min done")
        if log["actualRpe"] <= log["targetRpe"] - 2:
            issues.append(f"effort {show_number(log['actualRpe'])}, target {show_number(log['targetRpe'])}")
        if issues:
            underperformed.append({**log, "issues": issues})

    latest_week = max((log["week"] for log in logs), default=None)
    latest = [log for log in logs if log["week"] == latest_week]
    latest_missed = [log for log in latest if is_missed(log)]
    latest_minutes = sum(log["actualMin"] for log in latest if not is_missed(log))

    setbacks = missed + underperformed
    day, day_count = most_common(missed, "day")
    kind, kind_count = most_common(missed, "type")
    reason, reason_count = most_common(setbacks, "reason")

    if not logs:
        pattern = "No sessions logged, so there is no pattern to read yet."
    elif not setbacks:
        pattern = "No misses. Training is on target."
    else:
        parts = []
        if day_count > 1:
            parts.append(f"{day} is the day skipped most ({day_count} times)")
        if kind_count > 1:
            parts.append(f"{kind} is the session type skipped most ({kind_count} times)")
        if reason_count > 1:
            parts.append(f'the main reason is "{reason.lower()}" ({reason_count} of {len(setbacks)} setbacks)')
        pattern = "; ".join(parts) + "." if parts else "Misses are scattered, with no repeated day, type or reason."
        pattern = pattern[0].upper() + pattern[1:]

    planned = sum(log["plannedMin"] for log in logs)
    completed = sum(min(log["actualMin"], log["plannedMin"]) for log in logs if not is_missed(log))
    return {
        "total_sessions": len(logs),
        "completion_pct": round_half_up(completed / planned * 100) if planned else 0,
        "missed": missed,
        "underperformed": underperformed,
        "latest_week": {
            "week": latest_week,
            "minutes": latest_minutes,
            "target_minutes": target["minutes"],
            "shortfall_minutes": max(0, target["minutes"] - latest_minutes),
            "sessions_done": len(latest) - len(latest_missed),
            "target_sessions": target["sessions"],
            "missed": len(latest_missed),
        },
        "skipped_day": day if day_count > 1 else None,
        "top_reason": reason if reason_count > 1 else None,
        # The one session type worth bringing back this week.
        "priority_type": most_common(latest_missed, "type")[0],
        "pattern": pattern,
    }


# ---------------------------------------------------------------- 2. Safe load


def assess_recovery(logs, fatigue, level=None):
    """Returns the most load that is safe this week."""
    level = LEVELS[level or "regular"]
    weekly_loads = []
    if logs:
        weeks = [log["week"] for log in logs]
        # A gap week counts as zero, so time off lowers the limit.
        for week in range(min(weeks), max(weeks) + 1):
            load = sum(log["actualMin"] * log["actualRpe"] for log in logs if log["week"] == week and not is_missed(log))
            weekly_loads.append({"week": week, "load": load})

    average = round_half_up(sum(week["load"] for week in weekly_loads) / len(weekly_loads)) if weekly_loads else 0
    has_baseline = average > 0
    factor = FATIGUE_FACTOR[fatigue]
    if has_baseline:
        base = average
        base_text = f"recent average load of {average}"
    else:
        base = level["load"]
        factor = min(1, factor)  # no increase on top of a guess
        base_text = f"{level['label'].lower()} starter load of {base} (no completed sessions to average)"

    tired = fatigue >= 4
    if tired:
        explanation = f"Fatigue {fatigue}/5 cuts the {base_text} by {round_half_up((1 - factor) * 100)}%, with no hard sessions."
    elif not has_baseline:
        explanation = f"Uses a {base_text}."
    elif factor > 1:
        explanation = f"Fatigue {fatigue}/5 allows up to {round_half_up((factor - 1) * 100)}% above the {base_text}."
    else:
        explanation = f"Fatigue {fatigue}/5 holds you at the {base_text}, with no increase."

    return {
        "weekly_loads": weekly_loads,
        "average_load": average,
        "has_baseline": has_baseline,
        "fatigue": fatigue,
        "safe_load_limit": math.floor(base * factor),
        "change_pct": round_half_up((factor - 1) * 100),
        "allow_hard_sessions": not tired,
        "explanation": explanation,
    }


# ---------------------------------------------------------------- 3. Exercise search


def search_exercise_library(library, goal, focus, sport=None, sport_sessions=(), max_rpe=10, priority_type=None):
    """Scores sessions by sport, goal, focus and the type being brought back, best first."""
    # Sport practice suits any goal. Football sessions are only for footballers.
    everything = [{**item, "goals": [goal], "sport": sport} for item in sport_sessions] + library
    matches = []
    for item in everything:
        if item["intensity"] > max_rpe or (item["type"] == "Football" and sport != "football"):
            continue
        goal_match = goal in item["goals"]
        focus_match = focus in item["focus"]
        priority = item["type"] == priority_type
        if not (goal_match or focus_match or priority):
            continue
        score = (3 if item.get("sport") else 0) + goal_match * 3 + focus_match * 3 + priority * 2
        matches.append({**item, "score": score, "priority": priority, "focus_match": focus_match})
    matches.sort(key=lambda item: (-item["score"], item["id"]))
    return {"searched": len(everything), "count": len(matches), "matches": matches}


# ---------------------------------------------------------------- 4. Weekly schedule


def pick_days(available, count, skipped_day, pins):
    """The best days: spread out, avoiding the day the athlete usually skips."""
    indexes = sorted(DAYS.index(day) for day in available)
    best_score, best_days = -math.inf, []
    # Each mask is one way of choosing days: bit i says whether day i is in.
    for mask in range(1, 1 << len(indexes)):
        days = [index for i, index in enumerate(indexes) if mask & (1 << i)]
        if len(days) != count:
            continue
        score = -4 if skipped_day and DAYS.index(skipped_day) in days else 0
        score += 50 * sum(bool(pins.get(DAYS[day])) for day in days)  # days with chosen minutes come first
        for before, after in zip(days, days[1:]):
            score -= 7 / (after - before)
        if score > best_score:
            best_score, best_days = score, days
    return best_days


def pick_hard_days(days, count):
    hard = []
    for day in days:
        if len(hard) < count and all(day - other >= 2 for other in hard):
            hard.append(day)
    return hard


def is_focus_work(session):
    return session["focus_match"] and session["intensity"] > 3


def fits(slots, minute_cap, load_limit):
    minutes = sum(slot["duration"] for slot in slots)
    load = sum(slot["duration"] * slot["session"]["intensity"] for slot in slots)
    return minutes <= minute_cap and load <= load_limit


def fill_slots(day_indexes, hard_days, matches, fatigue, priority_type):
    """Chooses one session for each day, or returns None if a day has no suitable session."""
    slots, used = [], []
    catch_up_placed = False
    for index in day_indexes:
        hard = index in hard_days
        pool = [m for m in matches if (m["intensity"] >= HARD_RPE) == hard and m not in used]
        # Easier days first cover the focus area, then the athlete's sport, if neither is planned yet.
        needs_focus = not hard and not any(is_focus_work(u) for u in used)
        needs_sport = not hard and not any(u.get("sport") for u in used)

        def rank(m):
            points = m["score"]
            if needs_focus and is_focus_work(m):
                points += 10
            if needs_sport and m.get("sport"):
                points += 8
            points -= 1.5 * sum(u["type"] == m["type"] for u in used)  # variety
            if m["priority"] and catch_up_placed:
                points -= 2  # the catch-up bonus counts once
            if m["intensity"] <= 3:
                points += 2 if fatigue >= 4 else -3  # light work is favoured only when tired
            return points

        session = max(pool, key=rank, default=None)
        if session is None:
            return None
        used.append(session)
        catch_up = not catch_up_placed and session["type"] == priority_type
        catch_up_placed = catch_up_placed or catch_up
        slots.append({"index": index, "session": session, "hard": hard, "catch_up": catch_up, "duration": session["minMinutes"]})
    return slots


def choose_slots(matches, days, max_sessions, target, fatigue, priority_type, skipped_day, pins, minute_cap, load_limit):
    """The most sessions, with the most hard ones, whose shortest versions fit the limits."""
    for count in range(max_sessions, 0, -1):
        day_indexes = pick_days(days, count, skipped_day, pins)
        want_hard = 0 if fatigue >= 4 else min(target["hardSessions"], count // 2)
        for hard_count in range(want_hard, -1, -1):
            slots = fill_slots(day_indexes, pick_hard_days(day_indexes, hard_count), matches, fatigue, priority_type)
            if slots is None:
                continue
            if fits(slots, minute_cap, load_limit):
                return slots
            if count == 1:
                # Very little time or load: take the best single session that still fits.
                for m in matches:
                    slot = {"index": day_indexes[0], "session": m, "hard": False, "catch_up": m["type"] == priority_type, "duration": m["minMinutes"]}
                    if m["intensity"] < HARD_RPE and fits([slot], minute_cap, load_limit):
                        return [slot]
    return []


def apply_pin(slot, wanted, matches, slots, pins, minute_cap, load_limit):
    """Gives a day the minutes the athlete asked for, or the most that fits safely."""

    def covers(m):
        return m["minMinutes"] <= wanted <= m["maxMinutes"]

    def use(m):
        slot.update(catch_up=slot["catch_up"] and m["type"] == slot["session"]["type"], session=m, hard=False)

    def trade(partner):
        session, catch_up = slot["session"], slot["catch_up"]
        slot.update(session=partner["session"], catch_up=partner["catch_up"])
        partner.update(session=session, catch_up=catch_up, duration=session["minMinutes"])

    def longest(m):
        return m["maxMinutes"]

    others = [s for s in slots if s is not slot]
    # Trading with another easier day keeps the week's sessions and hard days as they are.
    partners = [] if slot["hard"] else [s for s in others if not s["hard"] and not pins.get(DAYS[s["index"]])]
    original = dict(slot)
    current = slot["session"]

    if not covers(current):
        # Another session may suit that length better. Swaps are never hard sessions.
        last_focus = is_focus_work(current) and not any(is_focus_work(s["session"]) for s in others)

        def rank(m):
            points = m["score"] - abs(m["intensity"] - current["intensity"]) / 2
            if last_focus and is_focus_work(m):
                points += 10
            if m["intensity"] <= 3:
                points -= 3
            return points

        planned = [s["session"] for s in slots]
        free = [m for m in matches if m["intensity"] < HARD_RPE and m not in planned]
        swap = max((m for m in free if covers(m)), key=rank, default=None)
        partner = max((s for s in partners if covers(s["session"])), key=lambda s: rank(s["session"]), default=None)
        if swap:
            use(swap)
        elif partner:
            trade(partner)
        elif wanted > current["maxMinutes"]:
            # Nothing is that long, so take the longest session there is.
            longer = [m for m in free if m["maxMinutes"] > current["maxMinutes"] and (not last_focus or is_focus_work(m))]
            best_free = max(longer, key=longest, default=None)
            best_partner = max(
                (s for s in partners if s["session"]["maxMinutes"] > current["maxMinutes"]),
                key=lambda s: longest(s["session"]),
                default=None,
            )
            if best_partner and longest(best_partner["session"]) >= (longest(best_free) if best_free else 0):
                trade(best_partner)
            elif best_free:
                use(best_free)

    shortest = slot["session"]["minMinutes"]
    slot["duration"] = min(slot["session"]["maxMinutes"], max(shortest, wanted))
    while not fits(slots, minute_cap, load_limit) and slot["duration"] > shortest:
        slot["duration"] = max(shortest, slot["duration"] - 5)
    if not fits(slots, minute_cap, load_limit):
        slot.update(original)
    slot["wanted"] = wanted


def explain_slot(slot, goal_label, fatigue):
    """The one reason shown for a training day. Later rules replace earlier ones."""
    session, duration, wanted = slot["session"], slot["duration"], slot.get("wanted")
    if wanted:
        if wanted == duration:
            return f"You set this day to {duration} min."
        return f"You asked for {wanted} min. {duration} min is the closest that fits a suitable session and your weekly limits."
    if slot["catch_up"]:
        extra = " No hard session on either side." if slot["hard"] else ""
        return f"Brings back {session['type'].lower()} work you missed last week.{extra}"
    if fatigue >= 4 and session["intensity"] > 3:
        return f"Kept below hard effort because your fatigue is {fatigue}/5."
    if slot["hard"]:
        return "Key hard session, with no hard session the day before or after."
    if session.get("sport"):
        return "Practice for your sport, so your skills stay sharp."
    if session["intensity"] <= 3:
        return "Light movement to help you recover."
    if session["intensity"] <= 5:
        return "Easy effort that builds training without much strain."
    return f"Steady work towards your goal: {goal_label.lower()}."


def generate_weekly_schedule(matches, hours, days, load_limit, target, fatigue, priority_type=None, skipped_day=None, missed_last_week=0, pins=None):
    """Builds seven days: the most sessions that fit, then fills minutes up to the limits."""
    pins = pins or {}
    minute_cap = min(math.floor(hours * 60), target["minutes"] * min(1, FATIGUE_FACTOR[fatigue]))
    max_sessions = min(len(days), 4 if fatigue >= 4 else 6, target["sessions"], max(1, math.floor(minute_cap / 30)))
    slots = choose_slots(matches, days, max_sessions, target, fatigue, priority_type, skipped_day, pins, minute_cap, load_limit)

    for slot in slots:
        wanted = pins.get(DAYS[slot["index"]])
        if wanted:
            apply_pin(slot, wanted, matches, slots, pins, minute_cap, load_limit)

    # Add five minutes at a time, evenly, until a limit stops every session.
    grew = True
    while grew:
        grew = False
        for slot in slots:
            if slot.get("wanted") or slot["duration"] + 5 > slot["session"]["maxMinutes"]:
                continue
            slot["duration"] += 5
            if fits(slots, minute_cap, load_limit):
                grew = True
            else:
                slot["duration"] -= 5

    slot_by_day = {DAYS[slot["index"]]: slot for slot in slots}
    plan = []
    for day in DAYS:
        slot = slot_by_day.get(day)
        if slot:
            session, duration = slot["session"], slot["duration"]
            row = {
                "day": day,
                "name": session["name"],
                "type": session["type"],
                "duration": duration,
                "intensity": session["intensity"],
                "load": duration * session["intensity"],
                "catch_up": slot["catch_up"],
                "reason": explain_slot(slot, target["label"], fatigue),
            }
            if slot.get("wanted"):
                row["wanted"] = slot["wanted"]
            plan.append(row)
        elif day not in days:
            plan.append(rest_day(day, "You are not available, so this is a rest day."))
        elif day == skipped_day:
            plan.append(rest_day(day, f"You skip {day} most often, so nothing important sits here."))
        else:
            plan.append(rest_day(day, "Kept free so your body can absorb the training."))

    totals = plan_totals(plan)
    catch_ups = sum(row["catch_up"] for row in plan)
    # Which limit stopped the plan from growing any further.
    if hours * 60 - totals["minutes"] < 5:
        limited_by = "time"
    elif load_limit - totals["load"] < 5 * max(row["intensity"] for row in plan):
        limited_by = "load"
    elif minute_cap - totals["minutes"] < 5:
        limited_by = "target"
    else:
        limited_by = "sessions"
    return {"plan": plan, "totals": totals, "limited_by": limited_by, "catch_up_sessions": catch_ups, "let_go": max(0, missed_last_week - catch_ups)}


# ---------------------------------------------------------------- 5. Adjust the rest of the week


def adjust_remaining_week(plan, done, matches, hours, days, load_limit, fatigue, skipped_day=None):
    """Locks the days already done and changes only the days after them."""
    marked = [day for day in DAYS if day in done]
    latest_day = marked[-1]
    last = DAYS.index(latest_day)
    changes = []
    rows = [finished_row(row["day"], done[row["day"]]) if row["day"] in done else dict(row) for row in plan]

    def note(title, why):
        changes.append({"title": title, "why": why})

    def open_rows():
        return [row for row in rows[last + 1 :] if row["duration"] > 0]

    def resize(row, duration, intensity=None):
        intensity = row["intensity"] if intensity is None else intensity
        row.update(duration=duration, intensity=intensity, load=duration * intensity)

    def over_time():
        return sum(row["duration"] for row in rows) > hours * 60

    def over_load():
        return sum(row["load"] for row in rows) > load_limit

    def over():
        return over_time() or over_load()

    latest = done[latest_day]
    strained = latest["minutes"] > 0 and latest["effort"] >= latest["planned"]["intensity"] + 2
    can_add = not strained and fatigue < 4

    # The last day felt much harder than planned, so everything after it gets lighter.
    if strained and open_rows():
        for row in open_rows():
            shorter = max(MIN_SESSION, round_half_up(row["duration"] * 0.8 / 5) * 5)
            resize(row, shorter, 5 if row["intensity"] >= HARD_RPE else row["intensity"])
            row["reason"] = f"Made lighter because {latest_day} felt harder than planned."
        note("Rest of the week made lighter", f"{latest_day} was planned at effort {latest['planned']['intensity']} and felt like {latest['effort']}, so your body needs more recovery.")

    # One skipped session may move to a free day. Any others are let go.
    skipped_days = [day for day in marked if not done[day]["minutes"]]
    if skipped_days:
        skipped = skipped_days[-1]
        planned = done[skipped]["planned"]
        target_row = None
        if can_add and not over() and not any(row["catch_up"] for row in rows) and sum(row["duration"] > 0 for row in rows) < 6:
            target_row = find_free_day(rows, last, days, skipped_day, planned)
        moved = False
        if target_row:
            before = dict(target_row)
            shortest = next((m["minMinutes"] for m in matches if m["name"] == planned["name"]), planned["duration"])
            target_row.update(name=planned["name"], type=planned["type"], catch_up=True, reason=f"Moved here because you skipped it on {skipped}.")
            resize(target_row, planned["duration"], planned["intensity"])
            while over() and target_row["duration"] - 5 >= shortest:
                resize(target_row, target_row["duration"] - 5)
            if over():
                target_row.update(before)
            else:
                moved = True
        if moved:
            note(f"{skipped} session moved to {target_row['day']}", "Only one skipped session comes back in a week, and only when it fits safely.")
        else:
            note(f"{skipped} session let go", "There is no free day where it fits safely, so it is not squeezed into another day.")

    # Too much done already: shorten the longest remaining session until the week fits.
    limits = " and ".join(name for name, is_over in [("available hours", over_time()), ("safe load", over_load())] if is_over)
    cut = []
    while over() and open_rows():
        row = max(open_rows(), key=lambda r: r["duration"])
        if row["day"] not in cut:
            cut.append(row["day"])
        if row["duration"] - 5 < MIN_SESSION:
            row.update(rest_day(row["day"], f"Now a rest day, to respect your {limits}."))
        else:
            resize(row, row["duration"] - 5)
            row["reason"] = f"Shortened to keep the week within your {limits}."
    if cut:
        note(f"{', '.join(cut)} reduced", f"What you have done so far leaves less room in your {limits}.")

    # Minutes lost from shortened sessions go to easy days only, at most 10 extra a day.
    lost = sum(done[day]["planned"]["duration"] - done[day]["minutes"] for day in marked if done[day]["minutes"])
    lost = math.floor(lost / 5) * 5
    if lost > 0:
        added = {}
        left = lost if can_add and not cut else 0
        easy = [row for row in open_rows() if row["intensity"] <= 5]
        grew = True
        while left > 0 and grew:
            grew = False
            for row in easy:
                extra = added.get(row["day"], 0)
                longest = next((m["maxMinutes"] for m in matches if m["name"] == row["name"]), row["duration"])
                if left <= 0 or extra >= 10 or row["duration"] + 5 > longest:
                    continue
                resize(row, row["duration"] + 5)
                if over():
                    resize(row, row["duration"] - 5)
                else:
                    added[row["day"]] = extra + 5
                    left -= 5
                    grew = True
        for row in easy:
            if row["day"] in added:
                row["reason"] = f"{added[row['day']]} min added, to recover part of the time you lost."
        back = sum(added.values())
        if back:
            rest = " The rest is let go." if back < lost else ""
            note(f"{back} of the {lost} minutes you missed are added back", f"Spread over easy days ({', '.join(added)}), inside your safe load.{rest}")
        else:
            why = "You need recovery more than extra minutes." if strained or fatigue >= 4 else "No easy day has safe room for more."
            note(f"The {lost} minutes you missed are let go", why)

    if not changes:
        note("Rest of the week unchanged", "What you did is close to the plan.")

    finished = [row for row in rows if row.get("done")]
    return {
        "plan": rows,
        "changes": changes,
        "done_minutes": sum(row["duration"] for row in finished),
        "done_load": sum(row["load"] for row in finished),
        "over_limit": over_load(),
    }


def finished_row(day, record):
    """What really happened on a day the athlete marked."""
    planned, minutes, effort = record["planned"], record["minutes"], record["effort"]
    if minutes:
        reason = f"Done: {minutes} of {planned['duration']} min, effort {effort} (planned {planned['intensity']})."
    else:
        reason = f"Skipped. {planned['duration']} min was planned."
    return {
        "day": day,
        "name": planned["name"],
        "type": planned["type"],
        "duration": minutes,
        "intensity": effort if minutes else 0,
        "load": minutes * effort,
        "catch_up": planned["catch_up"] and minutes > 0,
        "done": True,
        "reason": reason,
    }


def find_free_day(rows, last, days, skipped_day, planned):
    """The first free day after the last finished one. A hard session never goes next to another."""
    for i in range(last + 1, len(rows)):
        row = rows[i]
        if row["duration"] or row["day"] not in days or row["day"] == skipped_day:
            continue
        neighbours = [rows[i - 1]] + rows[i + 1 : i + 2]
        if planned["intensity"] >= HARD_RPE and any(other["intensity"] >= HARD_RPE for other in neighbours):
            continue
        return row
    return None


# ---------------------------------------------------------------- 6. Safety check


def validate_plan_safety(plan, hours, days, load_limit):
    """Checks every safety rule and repairs anything that breaks one. Finished days cannot be changed."""
    fixed = [dict(row) for row in plan]
    checks = []

    def training():
        return [row for row in fixed if row["duration"] > 0]

    def open_rows():
        return [row for row in training() if not row.get("done")]

    def check(rule, limit, repairs):
        checks.append({"rule": rule, "limit": limit, "status": "repaired" if repairs else "passed", "repairs": repairs})

    def trim(key, limit, why):
        """Shortens the longest session until the total fits."""
        touched = []
        while sum(row[key] for row in training()) > limit:
            row = max(open_rows(), key=lambda r: r["duration"], default=None)
            if row is None:
                return [f"Already above {why} from training done, so nothing more is planned"]
            if row["day"] not in touched:
                touched.append(row["day"])
            if row["duration"] - 5 < MIN_SESSION:
                row.update(rest_day(row["day"], f"Removed to stay within {why}."))
            else:
                row["duration"] -= 5
                row["load"] = row["duration"] * row["intensity"]
        return [f"Shortened {', '.join(touched)} to stay within {why}"] if touched else []

    repairs = []
    for row in open_rows():
        if row["day"] not in days:
            row.update(rest_day(row["day"], "You are not available, so this is a rest day."))
            repairs.append(f"Cleared {row['day']}")
    check("Available days only", ", ".join(days) or "none", repairs)

    repairs = []
    already_caught_up = any(row.get("done") and row["catch_up"] for row in training())
    catch_ups = [row for row in open_rows() if row["catch_up"]]
    for row in catch_ups[0 if already_caught_up else 1 :]:
        row.update(rest_day(row["day"], "Extra catch-up work removed."))
        repairs.append(f"Removed the extra catch-up on {row['day']}")
    check("Missed work is not crammed in", "one catch-up session at most", repairs)

    repairs = []
    if len(training()) == 7:
        row = min(open_rows(), key=lambda r: r["load"], default=None)
        if row is None:
            repairs.append("You trained all seven days, so rest as soon as you can")
        else:
            row.update(rest_day(row["day"], "Turned into the weekly rest day."))
            repairs.append(f"Made {row['day']} a rest day")
    check("At least one rest day", "1 or more", repairs)

    repairs = []
    for before, row in zip(fixed, fixed[1:]):
        if not row.get("done") and row["intensity"] >= HARD_RPE and before["intensity"] >= HARD_RPE:
            row.update(intensity=5, load=row["duration"] * 5, reason=f"Eased to RPE 5 because {before['day']} is hard.")
            repairs.append(f"Eased {row['day']} to RPE 5")
    check("No hard sessions on consecutive days", f"hard = RPE {HARD_RPE}+", repairs)

    check("Within available hours", f"{show_number(hours)} h", trim("duration", hours * 60, "your available hours"))
    check("Within safe load", str(load_limit), trim("load", load_limit, "the safe load limit"))

    return {
        "safe": True,
        "repaired": any(item["status"] == "repaired" for item in checks),
        "checks": checks,
        "plan": fixed,
        "totals": plan_totals(fixed),
    }
