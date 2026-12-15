---
"@samcode-code/core": patch
"@samcode-code/cli": patch
---

Skills discovery and `skill` tool (Task 6.6 / S11.4): `SkillRegistry` + `loadSkills` discovering `SKILL.md` folders from `skills.paths` (compatible with standard `SKILL.md` layouts), injecting only `name` + `description` into `ContextBuilder` and loading full `SKILL.md` content on demand via the `skill` tool; plus untrusted-folder E2E security test for the Phase 6 exit gate. Eval pending.
