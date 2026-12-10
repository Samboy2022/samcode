# Security policy

SamCode runs code and shell commands on your machine and handles API keys, so we take security reports seriously ([S16] §6).

## Reporting a vulnerability

**Please do not open a public issue.** Report privately through GitHub's **[private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)** ("Report a vulnerability" on the repository's **Security** tab).

> A dedicated security email will be listed here once the project domain is registered (see Build Plan decision D8).

Please include:

- affected version (`samcode --version`) and OS,
- steps to reproduce or a proof of concept,
- the impact you expect (e.g. permission bypass, secret leak, command execution).

## What to expect

| Step | Target |
|---|---|
| Acknowledgement | within **72 hours** |
| Initial assessment | within 7 days |
| Fix for critical issues | within **14 days** |
| Credit | reporters are credited in the release notes (unless you prefer not to be) |

There is no bug bounty in v1.

## Scope

In scope: the `samcode` CLI/TUI, `@samcode-code/*` packages, the local server API, install scripts and release artifacts. Especially:

- permission engine bypasses (a tool runs without the required approval),
- hard-deny bypasses, sandbox or folder-trust escapes,
- API keys or secrets leaking into logs, exports, telemetry or model prompts,
- local server abuse (auth token, DNS rebinding, CORS),
- tampering with update or install channels.

Out of scope: vulnerabilities in third-party model providers or MCP servers you choose to connect (report those to their maintainers), and actions you explicitly approved.

## Supported versions

Until v1.0 only the latest release (and `main`) gets security fixes.
