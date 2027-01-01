"""The Python agent must give exactly the same answers as the website.

Set WEEKS to compare more weeks and SEED to compare different ones, for example WEEKS=5000 SEED=7.
"""

import json
import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from rebalance.agent import run_agent
from rebalance.reply import build_reply

SCRIPT = Path(__file__).with_name("website_plans.mjs")


def snake(text):
    return re.sub(r"(?<=[a-z])([A-Z])", lambda match: f"_{match[1].lower()}", text)


def python_names(value, key=None):
    """JavaScript writes catchUp and Python writes catch_up, so names are made the same first."""
    if isinstance(value, dict):
        return {snake(name): python_names(item, snake(name)) for name, item in value.items()}
    if isinstance(value, list):
        return [python_names(item) for item in value]
    return snake(value) if key == "tool" else value


@pytest.mark.skipif(not shutil.which("node"), reason="Node.js is needed to run the website's agent")
def test_same_answers_as_the_website():
    weeks = os.environ.get("WEEKS", "1000")
    process = subprocess.Popen(["node", str(SCRIPT), weeks, os.environ.get("SEED", "2027")], stdout=subprocess.PIPE, text=True, encoding="utf-8")
    compared = 0
    for line in process.stdout:
        case = json.loads(line)
        form = case["form"]
        form["done"] = python_names(form["done"])
        result = run_agent(form)
        result["reply"] = {key: value for key, value in build_reply(result).items() if value is not None}
        result.pop("used", None)
        expected, actual = python_names(case["answer"]), python_names(result)
        for key in expected.keys() | actual.keys():
            assert actual.get(key) == expected.get(key), f"{key} differs for {json.dumps({**form, 'logs': len(form['logs'])})}"
        compared += 1
    assert process.wait() == 0
    assert compared >= int(weeks)
    print(f"{compared} answers compared")
