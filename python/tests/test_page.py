"""Clicks through the Streamlit page without a browser."""

from pathlib import Path

import pandas as pd
import pytest
from streamlit.testing.v1 import AppTest

APP = str(Path(__file__).resolve().parents[1] / "app.py")


@pytest.fixture
def page():
    app = AppTest.from_file(APP, default_timeout=30).run()
    assert not app.exception
    return app


def button(page, label):
    return next(item for item in page.button if item.label == label)


def check(page, title):
    assert not page.exception
    assert title in [item.value for item in page.subheader] + [item.value.split("**")[1] for item in page.error]


def test_opens_with_a_plan(page):
    check(page, "Train 5 days this week, 3 h 40 min in total.")
    assert page.caption[-1].value == "All athletes and logs are fictional sample data. Not medical advice."


def test_typed_request_and_unknown_request(page):
    page.text_input(key="typed").input("I have 3 hours and I'm tired")
    button(page, "Ask").click().run()
    check(page, "Train 4 days this week, 3 h in total.")
    assert page.slider[0].value == 3
    page.text_input(key="typed").input("What should I eat?")
    button(page, "Ask").click().run()
    check(page, "I didn't understand that, so nothing has changed.")
    check(page, "Your week")


def test_pain_stays_until_it_is_cleared(page):
    button(page, "My knee hurts").click().run()
    check(page, "Stop training for now.")
    page.slider[0].set_value(2.0).run()
    check(page, "Stop training for now.")
    button(page, "Clear this message").click().run()
    check(page, "Your week")


def test_sliders_change_the_plan(page):
    page.select_slider[0].set_value("Exhausted").run()
    check(page, "Train 4 days this week, 2 h 30 min in total.")
    page.slider[0].set_value(0.0).run()
    check(page, "Take this week off.")


def test_finish_a_day_and_undo(page):
    page.checkbox[1].check().run()
    check(page, "Tuesday recorded.")
    page.checkbox[1].uncheck().run()
    check(page, "Train 5 days this week, 3 h 40 min in total.")


def test_log_a_shorter_day(page):
    next(item for item in page.number_input if "-Tue-" in item.key).set_value(25).run()
    next(item for item in page.button if item.key and item.key.startswith("log-") and "-Tue-" in item.key).click().run()
    check(page, "Tuesday recorded.")
    assert any("10 of the 15 minutes" in item.value for item in page.markdown)


def test_switching_athletes(page):
    button(page, "Kabir, footballer").click().run()
    check(page, "Train 4 days this week, 3 h 15 min in total.")
    button(page, "Meera, strength athlete").click().run()
    check(page, "Train 4 days this week, 3 h 10 min in total.")


def test_the_workout_table_is_read_back(page):
    import app

    asha = app.ATHLETES[0]["logs"]
    columns = list(app.WORKOUT_COLUMNS)
    table = pd.DataFrame(asha, columns=columns).astype(app.WORKOUT_COLUMNS)
    saved = app.read_workouts(table)
    assert [[log[key] for key in columns + ["status"]] for log in saved] == [[log[key] for key in columns + ["status"]] for log in asha]
    empty = pd.DataFrame([], columns=columns).astype(app.WORKOUT_COLUMNS)
    assert app.read_workouts(empty) == []
    empty.loc[0] = [1, "Mon", "Run", 45, 30, 5, 5, None]
    empty.loc[1] = [1, "Tue", None, None, None, 5, 5, None]  # not finished yet
    assert app.read_workouts(empty) == [{"week": 1, "day": "Mon", "type": "Run", "plannedMin": 45, "actualMin": 30, "targetRpe": 5, "actualRpe": 5, "reason": "", "id": "log-0", "status": "partial"}]
