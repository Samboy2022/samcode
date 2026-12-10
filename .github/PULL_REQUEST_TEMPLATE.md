<!-- Read BUILD-PLAN.md §1 first. PRs without a spec read receipt are sent back without review. -->

## What and why

<!-- One or two sentences. Link the issue (`Closes #…`) and the Build Plan task. -->

## Spec read receipt

```text
Spec read receipt — Task X.Y (Sx.y Title)
Read: S00, SAG, S05 §3–§7, …
Prototype files checked: …
```

## Checklist

- [ ] **Tasks ticked in `BUILD-PLAN.md`** (`- [x] … — <date> · <you>`), tracker updated, Progress log line added
- [ ] Tests for every acceptance criterion (and for every bug fix)
- [ ] `bun run typecheck && bun run lint && bun run test` green locally
- [ ] Changeset added (`bun run changeset`), or not user-facing
- [ ] Docs updated (or a docs TODO issue linked)
- [ ] Prompt/tool-description change → eval comparison attached (`bun run evals -- --suite quick`), or N/A
- [ ] UI change → screenshots / recording attached, or N/A
- [ ] Commits signed off (`git commit -s`, DCO)
