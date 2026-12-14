---
"@samcode-code/core": minor
"@samcode-code/cli": minor
---

Loop and spending guards (Task 3.11). The agent stops and asks "I seem to be stuck repeating …" when:
- the same tool call fails 3 times in a turn;
- it makes 4 identical calls in a row;
- or it is past 80 % of `maxSteps` with no file changes and nothing new for 3 steps.

`budget.session` and `budget.daily` (USD) add a note at 80 % and stop the turn at 100 %. The turn ends as `budget_exceeded` and `samcode run` exits with code 3.
