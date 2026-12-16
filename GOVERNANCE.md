# SamCode Governance

## Model (v1)

SamCode v1 operates under a **Benevolent Dictator For Life (BDFL)** model with Samboy as lead maintainer and a public roadmap tracked in GitHub Projects.

## Growing the maintainer team

Once SamCode reaches 10 regular contributors, additional maintainers are added by nomination. Decisions among maintainers follow **lazy consensus** (72-hour comment window on GitHub), with the lead maintainer breaking ties when needed.

## RFC process

Substantial changes require an RFC in `rfcs/NNNN-title.md` before implementation:
- Configuration schema breaking changes
- Plugin API changes
- Permission engine semantics or hard-deny list changes
- Wire/session storage format changes

## Security-sensitive reviews

Changes under `packages/core/src/permission/` or `packages/core/src/tool/bash/` require **2 CODEOWNERS approvals** before merging.

## Release policy

SamCode follows [Semantic Versioning](https://semver.org/). Publicly covered surfaces: CLI flags, config schema, plugin API, server HTTP/SSE API, and session file format. Release channels: `nightly`, `beta`, and `stable`.
