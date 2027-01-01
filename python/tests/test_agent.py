"""Safety rules and typed requests, checked directly in Python."""

from itertools import product

import pytest

from rebalance.agent import ATHLETES, SPORTS, TARGETS, run_agent
from rebalance.reply import build_reply
from rebalance.tools import DAYS, HARD_RPE, validate_plan_safety

ASHA = ATHLETES[0]


def run(athlete=ASHA, **changes):
    return run_agent({**athlete["defaults"], "logs": athlete["logs"], **changes})


def assert_safe(result):
    plan, totals, used = result["plan"], result["totals"], result["used"]
    assert len(plan) == 7
    assert totals["minutes"] <= used["hours"] * 60
    assert totals["load"] <= result["recovery"]["safe_load_limit"]
    assert totals["rest_days"] >= 1
    assert sum(row["catch_up"] for row in plan) <= 1
    assert all(row["day"] in used["days"] for row in plan if row["duration"])
    assert not any(a["intensity"] >= HARD_RPE and b["intensity"] >= HARD_RPE for a, b in zip(plan, plan[1:]))


@pytest.mark.parametrize("athlete", ATHLETES, ids=lambda athlete: athlete["id"])
def test_every_combination_is_safe(athlete):
    day_sets = [["Sun"], ["Mon", "Tue"], ["Mon", "Wed", "Fri"], ["Mon", "Tue", "Wed", "Thu"], DAYS]
    for goal, focus, days, hours, fatigue in product(TARGETS, ["cardio", "lower", "full"], day_sets, [0.25, 1, 3, 20], [1, 3, 5]):
        result = run(athlete, goal=goal, focus=focus, days=days, hours=hours, fatigue=fatigue)
        assert_safe(result)
        assert not result["safety"]["repaired"]
        assert result["totals"]["sessions"] > 0
        if fatigue >= 4:
            assert result["totals"]["hard_sessions"] == 0


def test_ashas_week():
    result = run()
    assert [row["duration"] for row in result["plan"]] == [45, 40, 0, 35, 0, 40, 60]
    assert result["totals"]["load"] == 1210
    assert result["recovery"]["safe_load_limit"] == 1218
    assert build_reply(result)["title"] == "Train 5 days this week, 3 h 40 min in total."


def test_no_time_gives_no_plan():
    assert run(hours=0)["status"] == "no-time"
    assert run(days=[])["status"] == "no-time"


@pytest.mark.parametrize("request_text", ["My knee hurts, plan my week", "I have chest pain", "I have fever", "pulled my hamstring", "No injury, but my back is painful"])
def test_pain_stops_everything(request_text):
    result = run(request=request_text)
    assert result["status"] == "stop"
    assert "plan" not in result
    assert len(result["log"]) == 1


def test_a_question_runs_only_the_analysis():
    result = run(request="Why am I missing sessions?")
    assert [entry["tool"] for entry in result["log"]] == ["interpret_request", "analyze_missed_targets"]
    assert build_reply(result)["title"] == "You skip Thursday most, and your main reason is schedule clashes."


@pytest.mark.parametrize(
    "request_text, overrides",
    [
        ("I only have 3 hours and can't train Monday", {"hours": 3, "days": ["Tue", "Thu", "Sat", "Sun"]}),
        ("Every day except Sunday, 90 minutes", {"hours": 1.5, "days": DAYS[:6]}),
        ("Mon to Wed, one hour per day", {"hours": 3, "days": ["Mon", "Tue", "Wed"]}),
        ("I'm exhausted. Give me a lighter week.", {"fatigue": 5}),
        ("I missed Monday and Thursday, rebalance my week", {}),
    ],
)
def test_requests_are_read_correctly(request_text, overrides):
    assert run(request=request_text)["overrides"] == overrides


def test_an_unknown_request_says_so_and_keeps_the_plan():
    result = run(request="What should I eat?")
    assert build_reply(result)["tone"] == "unsure"
    assert result["plan"] == run()["plan"]


def test_a_shortened_day_changes_only_the_days_after_it():
    before = run()["plan"]
    tuesday = before[1]
    after = run(done={"Tue": {"minutes": 25, "effort": tuesday["intensity"], "planned": tuesday}})
    assert_safe(after)
    assert [row["duration"] for row in after["plan"]] == [45, 25, 0, 40, 0, 45, 60]


def test_experience_sets_the_starting_load():
    start = {"sport": "cricket", "goal": "speed", "focus": "lower", "hours": 4, "days": ["Mon", "Wed", "Fri", "Sat"], "fatigue": 2, "logs": []}
    limits = [run(**start, level=level)["recovery"]["safe_load_limit"] for level in ("beginner", "regular", "trained")]
    assert limits == [400, 600, 900]
    for sport in SPORTS:
        assert_safe(run(**{**start, "sport": sport, "level": "beginner"}))


def test_bad_inputs_are_rejected():
    for changes in [{"hours": None}, {"hours": -1}, {"hours": 99}, {"hours": float("nan")}, {"fatigue": 9}, {"pins": {"Sun": 5}}]:
        assert run(**changes)["status"] == "invalid"


def test_the_validator_repairs_an_unsafe_plan():
    unsafe = [{"day": day, "name": "Sprints", "type": "Speed", "duration": 90, "intensity": 9, "load": 810, "catch_up": i < 2, "reason": ""} for i, day in enumerate(DAYS)]
    result = validate_plan_safety(unsafe, hours=3, days=DAYS, load_limit=900)
    assert result["repaired"]
    assert_safe({**result, "used": {"hours": 3, "days": DAYS}, "recovery": {"safe_load_limit": 900}})
