# 17 — Open-Source Governance & Community

---

## 1. Licence strategy

| Component | Licence | Why |
|---|---|---|
| `packages/*` (cli, tui, core, sdk, plugin, models), docs, GitHub Action | **MIT** | Maximum adoption, the norm for coding-agent clients (Kilo's CLI, VS Code and JetBrains clients are MIT) |
| Future SamCode Cloud backend + gateway (separate repo) | Decide later: proprietary, or source-available (e.g. FSL/BUSL style) | Kilo published its gateway and cloud backend as source-available: readable and auditable, but not reusable to run a competing hosted service. Keep the option; never move already-MIT code to a stricter licence. |
| Brand (name, logo) | Trademark policy (`TRADEMARK.md`) | Forks may use the code, not the name/logo |

**Using other projects' code:** OpenCode, Kilo CLI and others are permissively licensed; copying code is allowed **with their copyright notice kept** (MIT requires attribution). Prefer writing our own and *studying* theirs; when code is copied, record it in `THIRD_PARTY_NOTICES.md`. Never copy from proprietary agents.

**CLA vs DCO:** use **DCO** (`Signed-off-by` on commits, enforced by a GitHub App). It keeps contributions simple. Because the project is MIT, a separately licensed cloud backend doesn't need contributor relicensing.

## 2. Repository files
`README.md` (pitch, GIF demo, install one-liners, quick start, providers table, privacy section) · `LICENSE` · `CONTRIBUTING.md` · `CODE_OF_CONDUCT.md` (Contributor Covenant 2.1) · `SECURITY.md` · `GOVERNANCE.md` · `TRADEMARK.md` · `THIRD_PARTY_NOTICES.md` · `CHANGELOG.md` (Changesets) · `.github/ISSUE_TEMPLATE/{bug,feature,provider-request}.yml` · `PULL_REQUEST_TEMPLATE.md` · `AGENTS.md`.

## 3. Contribution flow
1. Issue first for features (label `proposal`); bugs can go straight to PR.
2. Labels: `good first issue`, `help wanted`, `area:tui|core|provider|mcp|docs`, `priority:p0-p2`, `needs-eval`.
3. PR checklist: tests, changeset entry, docs updated, eval comparison for prompt/tool changes, screenshots for UI changes.
4. Review: 1 maintainer approval (2 for `core/permission` and `core/tool/bash` — security-sensitive paths via `CODEOWNERS`).
5. Squash-merge; Conventional Commit titles.

## 4. Governance
- v1: **BDFL** model (Samboy as lead maintainer) with a public roadmap (GitHub Projects).
- After 10 regular contributors: add maintainers by nomination; document decision process in `GOVERNANCE.md` (lazy consensus, lead tie-break).
- RFCs for big changes (`rfcs/NNNN-title.md`): config schema changes, plugin API, permission semantics.

## 5. Release policy
SemVer. Public APIs covered: CLI flags, config schema, plugin API, server API, session file format. Breaking changes only in majors with a migration guide and automatic config migration where possible. Release train: `nightly` (every main commit), `beta` (weekly), `stable` (every 2–4 weeks).

## 6. Community
- Discord (or GitHub Discussions first, to keep it simple), X/Twitter, Substack posts ("Building an open-source coding agent from Kano").
- Docs site with "Showcase" and community themes/agents/commands gallery.
- Monthly community call once there are users; contributor shout-outs in release notes.
- Localisation: community translations of UI strings (Hausa, Yoruba, Igbo, French, Arabic) via a translation platform.

## 7. Positioning (README one-liner)
**"The open-source coding agent that works with any model — from Claude and GPT to free and local models — with a terminal UI you'll love."** Differentiators: model freedom + cost control, best-in-class with cheap models (published evals), Laravel/PHP excellence, beautiful themes, privacy-first defaults.
