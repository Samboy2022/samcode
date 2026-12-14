---
"@samcode-code/core": minor
---

Permission asks (Task 3.6): `permission.asked` now carries what is being checked, a preview (the diff an edit would make, the command, the domain), the suggested pattern and, for risky actions, why. `CoreAPI.answerPermission` takes the five answers: once, for this session (with an editable pattern), always in this project (saved to `.samcode/config.local.jsonc`, which is added to `.gitignore`), deny, and deny with a message for the model. Several asks in one step are shown one at a time, and an answer covers later asks it matches. Interrupting a turn cancels its open ask.
