# ReBalance

A training agent for busy athletes. It finds which workouts you missed and why, then rebuilds your week so it fits your time and stays within a safe training load.

**Live site:** https://rebalance-sigma.vercel.app

Built for PS003, Personal Training Agent, at SPIRIT 2027 Vibe Coding (team InfiniteX).

## What it does

- Reads plain requests such as "I have 3 hours and can't train Monday" or "Why am I missing sessions?"
- Builds a 7-day plan from your free time, tiredness, sport, goal and past workouts
- Adjusts the remaining days when you finish, shorten or skip a session
- Says so when it does not understand a request
- Makes no plan if you mention pain, injury or illness, and advises seeing a professional
- Shows every step it took, with the reason and the data used

## How it works

It is a rule-based agent. It does not use machine learning or a language model, so the same input always gives the same plan.

| Step | Function | Job |
| --- | --- | --- |
| 1 | `interpretRequest` | Reads time, days, tiredness or pain from the request |
| 2 | `analyzeMissedTargets` | Finds missed sessions and the pattern behind them |
| 3 | `assessRecovery` | Sets the safe load for the week |
| 4 | `searchExerciseLibrary` | Finds sessions that suit the sport, goal and focus |
| 5 | `generateWeeklySchedule` | Builds the 7-day plan |
| 6 | `adjustRemainingWeek` | Runs only when a day is marked as done or skipped |
| 7 | `validatePlanSafety` | Checks the plan and repairs it if a rule is broken |

A question stops after step 2. Pain or illness stops after step 1.

### Safety rules

Load is minutes × effort (1 to 10). When you are fresh, the weekly limit is 10% above your recent average. It falls to 40% below average when you are exhausted.

1. Train only on available days
2. Stay within the available hours
3. Stay within the safe load
4. Bring back at most one missed session
5. No hard sessions (effort 7 or more) on consecutive days
6. At least one rest day

## Run it on your computer

You need [Node.js](https://nodejs.org) 22.12 or newer.

```sh
git clone https://github.com/saikiranpapa/rebalance.git
cd rebalance
npm install
npm run dev
```

Then open http://localhost:5173.

Run the tests with `npm test`, or make a production build with `npm run build`.

## Project structure

```text
src/
  agent/
    agent.js        reads the request and runs the tools in order
    tools.js        the six tools and the safety rules
    reply.js        turns the result into a plain answer
    agent.test.js   automated tests
  components/       the page: question box, week, sliders and details
  data/             athletes, exercises, sports and goals (JSON)
```

Built with React, Vite and Tailwind CSS, and hosted on Vercel. Everything runs in the browser, with no backend, database or login.

## Python version

The [python](python) folder has the same agent in Python, with a Streamlit page. Tests check that both versions give the same plans.

## Limits

- It has not been tested with real athletes, and the load limits are cautious values we chose, not medical standards.
- New profiles and edits are lost when the page is refreshed.
- It understands common phrases, not every sentence.

## How it was made

We set the requirements and safety rules, and [Claude Code](https://claude.com/claude-code) wrote the code. We tried the product, found problems and had them fixed.

All athletes and logs are fictional sample data. Not medical advice.
