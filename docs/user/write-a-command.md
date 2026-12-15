# Write a Custom Slash Command

Custom slash commands turn recurring prompts into reusable `/name` shortcuts.

## Where Commands Live
- **Project commands**: `.samcode/commands/**/*.md`
- **User commands**: `~/.config/samcode/commands/**/*.md`

Subfolders become namespaces: `.samcode/commands/laravel/migration.md` is invoked as `/laravel:migration`.

## Format
```md
---
description: Create a Laravel migration and model for a new entity
agent: build
model: anthropic/claude-sonnet-5-5
argument-hint: <EntityName> [fields]
---
Create a migration, Eloquent model, factory and Pest test for $ARGUMENTS.
Current migrations: !`ls database/migrations | tail -5`
Follow conventions in @docs/CONVENTIONS.md.
```

## Expansion Rules
- `$ARGUMENTS` expands to all arguments passed after `/name`.
- `$1`..`$9` expand to positional arguments (quoted strings stay grouped).
- `` !`cmd` `` runs the shell command at expansion time through `PermissionEngine.check()` (in untrusted folders, project commands always require explicit confirmation).
- `@file` mentions are resolved by `MentionResolver` when the expanded prompt is submitted.
