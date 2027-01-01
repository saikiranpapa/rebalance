# ReBalance in Python

The same training agent as the website, written in Python with a [Streamlit](https://streamlit.io) page. It follows the same rules, reads the same data files and gives the same plans.

## Run it

You need [Python](https://www.python.org) 3.12 or newer (tested with 3.13). In this folder:

```sh
python -m pip install -r requirements.txt
python -m streamlit run app.py
```

The page opens at http://localhost:8501.

## Files

| File | Job |
| --- | --- |
| `rebalance/tools.py` | The six tools and the safety rules |
| `rebalance/agent.py` | Reads the request and runs the tools in order |
| `rebalance/reply.py` | Turns the result into a plain answer |
| `app.py` | The page |
| `tests/` | Automated tests |
| `../src/data/` | Athletes, exercises, sports and goals, shared with the website |

Start with `run_agent` in `agent.py`. It shows every step in order.

## Use the agent without the page

```python
from rebalance.agent import ATHLETES, run_agent

asha = ATHLETES[0]
result = run_agent({**asha["defaults"], "logs": asha["logs"], "request": "I have 3 hours and I'm tired"})
for day in result["plan"]:
    print(day["day"], day["name"], day["duration"], "min")
```

## Tests

```sh
python -m pip install -r requirements-dev.txt
python -m pytest
```

`test_same_as_website.py` runs the website's agent and this one on more than 1,000 random weeks and fails if any answer differs. It needs Node.js and is skipped without it.

All athletes and logs are fictional sample data. Not medical advice.
