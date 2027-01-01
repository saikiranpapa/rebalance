"""The ReBalance page. Start it with: python -m streamlit run app.py"""

import uuid
from html import escape

import pandas as pd
import streamlit as st

from rebalance.agent import ATHLETES, SPORTS, TARGETS, run_agent
from rebalance.reply import DAY_NAMES, FATIGUE_WORDS, build_reply, format_time, join_words, plural
from rebalance.tools import DAYS, HARD_RPE, LEVELS

EXAMPLES = ["Why am I missing sessions?", "I have 3 hours and can't train Monday", "I'm exhausted", "My knee hurts"]
FOCUS = {"cardio": "Cardio", "lower": "Lower body", "upper": "Upper body", "core": "Core", "full": "Full body"}
COLORS = {"hard": "#ff3b30", "medium": "#ff9500", "easy": "#34c759"}
WORKOUT_COLUMNS = {"week": "Int64", "day": "object", "type": "object", "plannedMin": "Int64", "actualMin": "Int64", "targetRpe": "Int64", "actualRpe": "Int64", "reason": "object"}
NEW_WORKOUT = {"week": 1, "day": "Mon", "type": "Run", "plannedMin": 45, "actualMin": 45, "targetRpe": 5, "actualRpe": 5, "reason": ""}
STYLE = """<style>
.block-container {max-width: 72rem; padding-top: 3.5rem}
h1 {font-size: 2.4rem !important; letter-spacing: -0.02em}
[class*="st-key-card"] {background: #ffffff; border-color: transparent; border-radius: 1.25rem; padding: 1.25rem}
[class*="st-key-day-"] {flex-wrap: nowrap !important}
[class*="st-key-day-"] > * {min-width: 0}
.bar {height: 6px; border-radius: 3px; background: #e8e8ed; margin-top: 6px}
.bar div {height: 6px; border-radius: 3px}
.row {display: flex; justify-content: space-between; gap: 12px; align-items: baseline}
@media (max-width: 640px) {.row {display: block} .row b {display: block}}
.muted {color: #6a6a70}
.small {font-size: 0.875rem; white-space: nowrap}
</style>"""

state = st.session_state


# ---------------------------------------------------------------- What the page remembers


def start():
    """Runs once for each visitor. Nothing is saved after the page is closed or refreshed."""
    state.names = {athlete["id"]: f"{athlete['name'].split()[0]}, {athlete['sport'].lower()}" for athlete in ATHLETES}
    state.forms = {athlete["id"]: {**athlete["defaults"], "logs": athlete["logs"], "pins": {}, "done": {}} for athlete in ATHLETES}
    state.athlete = ATHLETES[0]["id"]
    state.request = ""  # what the current plan or answer is based on
    state.unsure = None  # the last request the agent could not read
    state.version = 0  # a new number gives the sliders fresh values
    state.draft = []  # the workouts being edited, until they are saved
    state.draft_version = 0


def current_form():
    """The saved details, with anything the request changed on top."""
    form = state.forms[state.athlete]
    return {**form, **run_agent({**form, "request": state.request})["overrides"]}


def update(**changes):
    """Saves a changed detail. A pain message stays until the athlete clears it."""
    in_pain = run_agent({**state.forms[state.athlete], "request": state.request})["status"] == "stop"
    state.forms[state.athlete] = {**current_form(), **changes}
    state.unsure = None
    if not in_pain:
        state.request = ""


def update_from(key, name):
    update(**{name: state[key]})


def ask(words):
    words = words.strip()
    state.version += 1
    result = run_agent({**state.forms[state.athlete], "request": words})
    if result["understood"]:
        state.request, state.unsure = words, None
    else:
        state.unsure = {"words": words, "reply": build_reply(result)}


def ask_typed():
    words, state.typed = state.typed, ""
    ask(words)


def select_athlete(athlete_id):
    state.athlete, state.request, state.unsure = athlete_id, "", None
    state.version += 1


def set_day(name, day, value):
    """Adds or removes one day in "done" or "pins"."""
    days = {key: old for key, old in current_form()[name].items() if key != day}
    update(**{name: days if value is None else {**days, day: value}})
    state.version += 1


def mark(row, minutes, effort):
    planned = {key: row[key] for key in ("name", "type", "duration", "intensity", "catch_up")}
    set_day("done", row["day"], {"minutes": minutes, "effort": effort, "planned": planned})


# ---------------------------------------------------------------- The parts of the page


@st.dialog("Add yourself")
def add_yourself():
    with st.form("profile", border=False):
        name = st.text_input("Name or nickname", max_chars=30)
        sport = st.selectbox("Sport", SPORTS, index=None, format_func=lambda key: SPORTS[key]["label"], placeholder="Choose a sport")
        level = st.selectbox("How much do you train now?", LEVELS, index=1, format_func=lambda key: f"{LEVELS[key]['label']}: {LEVELS[key]['hint']}")
        st.caption("Your details are cleared when you refresh.")
        if not st.form_submit_button("Create my plan", type="primary"):
            return
    if not name.strip() or not sport:
        st.error("Enter a name and choose a sport.")
        return
    athlete_id = uuid.uuid4().hex
    state.names[athlete_id] = f"{name.strip()}, {SPORTS[sport]['label'].lower()}"
    state.forms[athlete_id] = {
        "sport": sport, "level": level, "goal": SPORTS[sport]["goal"], "focus": SPORTS[sport]["focus"],
        "hours": 4, "days": ["Mon", "Wed", "Fri", "Sat"], "fatigue": 2, "logs": [], "pins": {}, "done": {},
    }
    select_athlete(athlete_id)
    st.rerun()


@st.dialog("Your training", width="large")
def edit_training():
    form = current_form()
    left, right = st.columns(2)
    goals, focuses = list(TARGETS), list(FOCUS)
    goal = left.selectbox("Goal", goals, index=goals.index(form["goal"]), format_func=lambda key: TARGETS[key]["label"])
    focus = right.selectbox("Focus area", focuses, index=focuses.index(form["focus"]), format_func=FOCUS.get)
    st.write("**Past workouts.** Effort is 1 (very easy) to 10 (as hard as you can). Enter 0 minutes done for a session you skipped.")
    columns = {
        "week": st.column_config.NumberColumn("Week", min_value=1, max_value=52, step=1, required=True, default=1),
        "day": st.column_config.SelectboxColumn("Day", options=DAYS, required=True, default="Mon"),
        "type": st.column_config.SelectboxColumn("Type", options=["Run", "Speed", "Football", "Strength", "Conditioning", "Recovery", "Skills"], required=True, default="Run"),
        "plannedMin": st.column_config.NumberColumn("Planned min", min_value=1, max_value=300, step=1, required=True, default=45),
        "actualMin": st.column_config.NumberColumn("Done min", min_value=0, max_value=300, step=1, required=True, default=45),
        "targetRpe": st.column_config.NumberColumn("Planned effort", min_value=1, max_value=10, step=1, required=True, default=5),
        "actualRpe": st.column_config.NumberColumn("Real effort", min_value=0, max_value=10, step=1, required=True, default=5),
        "reason": st.column_config.SelectboxColumn("Reason", options=["", "Schedule clash", "Fatigue", "Travel", "Weather", "Illness", "Low motivation"], default=""),
    }
    table = pd.DataFrame(state.draft, columns=list(WORKOUT_COLUMNS)).astype(WORKOUT_COLUMNS)
    edited = st.data_editor(table, column_config=columns, num_rows="dynamic", hide_index=True, height=300, key=f"workouts-{state.draft_version}")
    with st.container(horizontal=True):
        save = st.button("Save", type="primary")
        add = st.button("Add a workout")
    if add:
        state.draft = [*read_workouts(edited), NEW_WORKOUT]
        state.draft_version += 1
        st.rerun(scope="fragment")
    if save:
        logs = read_workouts(edited)
        no_effort = [f"week {log['week']} {log['day']}" for log in logs if log["actualMin"] and not log["actualRpe"]]
        if no_effort:
            st.error(f"Enter the real effort, from 1 to 10, for {join_words(no_effort)}.")
            return
        update(goal=goal, focus=focus, logs=logs)
        state.version += 1
        st.rerun()


def read_workouts(table):
    """The edited table as the log entries the agent reads. Unfinished rows are left out."""
    logs = []
    for i, row in enumerate(table.dropna(subset=[key for key in WORKOUT_COLUMNS if key != "reason"]).to_dict("records")):
        row = {key: int(value) if WORKOUT_COLUMNS[key] == "Int64" else value for key, value in row.items()}
        row["reason"] = row["reason"] if isinstance(row["reason"], str) else ""
        status = "missed" if row["actualMin"] == 0 else "partial" if row["actualMin"] < row["plannedMin"] else "completed"
        logs.append({**row, "id": f"log-{i}", "status": status})
    return logs


def show_header():
    title, people = st.columns([1, 3], vertical_alignment="center")
    title.markdown("### ReBalance")
    with people.container(horizontal=True, horizontal_alignment="right", vertical_alignment="center"):
        for athlete_id, name in state.names.items():
            chosen = "primary" if athlete_id == state.athlete else "secondary"
            st.button(name, key=f"athlete-{athlete_id}", type=chosen, on_click=select_athlete, args=(athlete_id,))
        if st.button("Add yourself", type="tertiary"):
            add_yourself()


def show_question(reply, asked):
    st.title("How is your week looking?")
    with st.form("question", border=False):
        with st.container(horizontal=True, vertical_alignment="center"):
            st.text_input("Your request", key="typed", placeholder="I have 3 hours and I'm tired", label_visibility="collapsed")
            st.form_submit_button("Ask", type="primary", on_click=ask_typed)
    with st.container(key="answer"):
        if asked:
            st.caption(f"You asked: {asked}".replace("$", r"\$"))
        if reply["tone"] == "stop":
            st.error("\n\n".join([f"**{reply['title']}**", *reply["lines"]]))
        else:
            st.subheader(reply["title"], anchor=False)
            for line in reply["lines"]:
                st.write(line)
    st.caption("Try one of these")
    with st.container(horizontal=True):
        for example in EXAMPLES:
            st.button(example, on_click=ask, args=(example,))


def show_settings(form):
    with st.container(border=True, key="card-settings"):
        key = f"{state.athlete}-{state.version}"
        hours = float(form["hours"])
        st.slider("Time to train", 0.0, max(12.0, hours), hours, 0.5, format="%g h", key=f"hours-{key}", on_change=update_from, args=(f"hours-{key}", "hours"))
        feeling = FATIGUE_WORDS[form["fatigue"] - 1]
        st.select_slider("How you feel", FATIGUE_WORDS, feeling, key=f"feel-{key}", on_change=lambda: update(fatigue=FATIGUE_WORDS.index(state[f"feel-{key}"]) + 1))
        st.pills("Free days", DAYS, selection_mode="multi", default=form["days"], key=f"days-{key}", on_change=lambda: update(days=[day for day in DAYS if day in state[f"days-{key}"]]))
        if st.button("Goal, focus and past workouts", type="tertiary"):
            state.draft = form["logs"]
            state.draft_version += 1
            edit_training()


def show_week(result):
    plan, totals = result["plan"], result["totals"]
    finished = sum(bool(row.get("done")) and row["duration"] > 0 for row in plan)
    longest = max([60] + [row["duration"] for row in plan])
    with st.container(border=True, key="card-week"):
        st.subheader("Your week", anchor=False)
        st.caption(f"{plural(totals['sessions'], 'session')}, {format_time(totals['minutes'])}. {finished} of {totals['sessions']} done.")
        for row in plan:
            show_day(row, longest)
        st.caption("Tick a day when you finish it, or open it for details.")


def show_day(row, longest):
    day, done = row["day"], bool(row.get("done"))
    key = f"{state.athlete}-{day}-{state.version}"
    with st.container(horizontal=True, vertical_alignment="center", gap="small", key=f"day-{day}"):
        if not row["duration"] and not done:
            st.checkbox(day, disabled=True, key=f"tick-{key}", width=75)
            st.html(f"<span class='muted'>Rest</span>")
            return
        if done:
            st.checkbox(day, True, key=f"tick-{key}", width=75, on_change=set_day, args=("done", day, None), help="Untick to undo")
        else:
            st.checkbox(day, False, key=f"tick-{key}", width=75, on_change=mark, args=(row, row["duration"], row["intensity"]))
        effort = "hard" if row["intensity"] >= HARD_RPE else "medium" if row["intensity"] >= 5 else "easy"
        minutes = f"{row['duration']} min, {effort}" if row["duration"] else "Skipped"
        st.html(
            f"<div class='row'><b>{escape(row['name'])}</b><span class='muted small'>{minutes}</span></div>"
            f"<div class='bar'><div style='width:{row['duration'] / longest * 100:.0f}%;background:{COLORS[effort]}'></div></div>"
        )
        with st.popover("Open", help=f"Details for {DAY_NAMES[day]}"):
            st.write(row["reason"])
            if not done:
                show_day_editor(row, key)


def show_day_editor(row, key):
    minutes = st.number_input("Minutes", 1, 300, row["duration"], 5, key=f"minutes-{key}")
    effort = st.slider("Effort, 1 to 10", 1, 10, row["intensity"], key=f"effort-{key}")
    with st.container(horizontal=True):
        st.button("Log what I did", key=f"log-{key}", type="primary", on_click=mark, args=(row, minutes, effort))
        st.button("I skipped it", key=f"skip-{key}", on_click=mark, args=(row, 0, row["intensity"]))
        st.button("Plan these minutes", key=f"pin-{key}", on_click=set_day, args=("pins", row["day"], max(10, minutes)))
        if row.get("wanted"):
            st.button("Undo my change", key=f"unpin-{key}", type="tertiary", on_click=set_day, args=("pins", row["day"], None))


def show_progress(logs):
    """Planned and completed minutes for each week."""
    st.write("**Planned and completed minutes**")
    for week in sorted({log["week"] for log in logs}):
        planned = sum(log["plannedMin"] for log in logs if log["week"] == week)
        completed = sum(log["actualMin"] for log in logs if log["week"] == week)
        st.progress(min(1.0, completed / planned), text=f"Week {week}: {completed} of {planned} min")


def show_details(result):
    with st.expander("See how it decided"):
        views = {"Why": show_why if "analysis" in result else None, "Safety": show_safety if "safety" in result else None, "Log": show_log}
        views = {name: view for name, view in views.items() if view}
        for tab, view in zip(st.tabs(list(views)), views.values()):
            with tab:
                view(result)


def show_why(result):
    analysis = result["analysis"]
    if analysis["total_sessions"]:
        with st.container(horizontal=True):
            st.metric("Planned minutes done", f"{analysis['completion_pct']}%", width="content")
            st.metric("Skipped", len(analysis["missed"]), width="content")
            st.metric("Under target", len(analysis["underperformed"]), width="content")
        if result["status"] != "analysis":  # the chart is already on the page for a question
            show_progress(result["used"]["logs"])
    st.write(analysis["pattern"])
    for note in result.get("adjustments", []):
        st.markdown(f"**{note['title']}.** {note['why']}")
    if "time_note" in result:
        st.caption(result["time_note"])


def show_safety(result):
    load, limit = result["totals"]["load"], result["recovery"]["safe_load_limit"]
    st.progress(min(1.0, load / limit) if limit else 0.0, text=f"Safe load used: {load} of {limit}")
    st.caption("Load is minutes × effort (1 to 10). The limit comes from your recent average and how tired you are.")
    for check in result["safety"]["checks"]:
        outcome = "Passed" if check["status"] == "passed" else "; ".join(check["repairs"])
        st.markdown(f"**{outcome}:** {check['rule']} ({check['limit']})")


def show_log(result):
    for entry in result["log"]:
        st.markdown(f"**{entry['step']}. `{entry['tool']}`** {entry['summary']}")
        st.caption(entry["why"])
    if result["skipped"]:
        names = ", ".join(f"`{entry['tool']}`" for entry in result["skipped"])
        st.markdown(f"**Not run:** {names}")
        st.caption(result["skipped"][0]["why"])


# ---------------------------------------------------------------- The page


def main():
    st.set_page_config(page_title="ReBalance", page_icon=":material/directions_run:", layout="wide")
    st.html(STYLE)
    if "forms" not in state:
        start()

    result = run_agent({**state.forms[state.athlete], "request": state.request})
    unsure = state.unsure
    show_header()
    left, right = st.columns(2, gap="large")
    with left:
        show_question(unsure["reply"] if unsure else build_reply(result), unsure["words"] if unsure else state.request)
    with right:
        if "plan" in result:
            show_week(result)
        elif result["status"] == "analysis" and result["used"]["logs"]:
            with st.container(border=True, key="card-progress"):
                show_progress(result["used"]["logs"])
        if "plan" not in result and state.request:
            st.button("Clear this message" if result["status"] == "stop" else "Show my week", type="primary", on_click=ask, args=("",))
        show_details(result)
    with left:
        show_settings(current_form())
    st.caption("All athletes and logs are fictional sample data. Not medical advice.")


if __name__ == "__main__":
    main()
