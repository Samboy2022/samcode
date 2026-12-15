# Write a Custom Agent

Custom agents let you tailor SamCode's system prompt, allowed tools, model, and permission rules for a team or workflow.

## Where Agents Live
- **Project agents** (shared with your repo): `.samcode/agents/<name>.md`
- **User agents** (available in every project): `~/.config/samcode/agents/<name>.md`

## Format
Each agent is a Markdown file with YAML front-matter:

```md
---
name: laravel-architect
description: Plans and builds Laravel features following our modular conventions
mode: primary
model: anthropic/claude-sonnet-5-5
temperature: 0.2
tools: { bash: true, web_fetch: false }
permission:
  edit: ask
  bash: { "php artisan test*": allow, "composer require *": ask, "*": ask }
color: "#E8C07D"
---
You are a senior Laravel engineer. Use modules under `app/Modules/...` and always write Pest tests.
```

## Security & Trust Rules
- Agent permissions can only be **stricter** than managed settings and hard-deny rules.
- In an **untrusted folder**, any relaxing permission rules (`allow`, `auto`, `acceptEdits`) in a project agent are ignored with a warning until the folder is trusted.
- Unknown tool names or front-matter keys emit a non-fatal warning.

## Generating an Agent
Use the CLI generator to draft a new agent with your current model:
```bash
samcode agent create
```
