# 18 — SamCode Cloud: Backend, Gateway & Billing (Roadmap)

**Not part of v1.0.** This file describes the future hosted backend so v1 code leaves the right doors open.
The open-source CLI must keep working fully without it (NFR-9).

---

## 1. What SamCode Cloud adds

| Feature | Value to users | Revenue |
|---|---|---|
| **One account, all models** (gateway) | No need for 5 API keys; pay once; switch models freely | Margin or fee on usage, or flat subscription with credits |
| **Local payments** | Pay in naira via Paystack/Flutterwave, bank transfer, USSD; no dollar card needed | Opens the Nigerian/African market others ignore |
| **Free tier** | Daily free credits on cheap models (e.g. student plan) | Acquisition |
| **Session sync & share links** | Continue on another machine; share a session URL with a teammate | Pro feature |
| **Teams** | Shared budgets, managed settings, usage dashboard, SSO later | Team plan |
| **Cloud agents** (later) | Run tasks in cloud sandboxes from web/Slack/GitHub | Usage-based |

## 2. Hooks already in v1
| Hook | Where |
|---|---|
| `samcode` provider id reserved; openai-compatible adapter + custom headers | 09 §2 |
| `DeviceFlowAuth` interface in `AuthStore` | 09 §4 |
| `cloud` config block ignored without token | 10 §2 |
| Versioned session export format | 13 §1, 13 §4 |
| Server API that a web client can reuse | 14 §2 |
| Telemetry schema (opt-in) | 16 §5 |

## 3. Proposed architecture (later)

```mermaid
flowchart LR
  CLI["samcode CLI (OSS)"] -->|"Bearer token\nOpenAI-compatible /v1/chat/completions\n+ Anthropic /v1/messages"| GW["SamCode Gateway"]
  WEB["app.samcode.dev (Next.js)"] --> API["Cloud API"]
  CLI -->|device-code login, sync| API
  GW --> RL["Rate limit & quota (Redis)"]
  GW --> METER["Usage metering → ledger"]
  GW --> UP[("Upstream providers / OpenRouter")]
  API --> DB[("Postgres")]
  API --> BILL["Billing: Paystack · Flutterwave · Stripe"]
  METER --> LEDGER["Credits ledger (double-entry)"]
  BILL --> LEDGER
```

| Component | Suggested stack | Notes |
|---|---|---|
| Gateway | TypeScript on Cloudflare Workers or Hono on Bun (Fly.io) — or Laravel Octane if preferred | Streaming proxy; translates to upstream; counts tokens from upstream usage; checks balance before and settles after each request |
| Cloud API + dashboard | **Laravel 12 API + Next.js** (Samboy's strongest stack) | Accounts, teams, keys, plans, invoices, usage charts |
| Database | Postgres; Redis for rate limits and balance cache | |
| Ledger | Double-entry credits ledger (top-ups, usage debits, refunds, promo credits) | Reuse the "Ledger & Wallet Core" idea |
| Payments | Paystack + Flutterwave (NGN, cards, transfer, USSD), Stripe (USD) | Webhooks verified + idempotent |
| Auth | OAuth device-code flow for CLI (`samcode auth login samcode` shows a code, user approves at `samcode.dev/device`); web: email + Google/GitHub | |

## 4. Billing model options
1. **Prepaid credits** (recommended first): user tops up ₦5,000 → credits; each request debits provider cost × (1 + margin). Simple, no debt risk.
2. **Subscription + included credits** (Pro ₦X/month includes Y credits, then pay-as-you-go).
3. **BYOK + Pro features**: users keep their own keys; pay for sync, sharing, team features.
Show exact per-request cost in the CLI from gateway response headers (`x-samcode-cost-usd`, `x-samcode-balance`).

## 5. Gateway request flow
1. Authenticate token → account/team.
2. Check plan allows the model; check balance ≥ estimated max cost (input tokens × price + max_output × price); else `402 insufficient_credits` with top-up URL (CLI shows a friendly dialog).
3. Reserve estimated amount (hold) in Redis; proxy and stream.
4. On completion read upstream usage → compute actual cost → ledger debit, release hold remainder.
5. Emit usage event (for dashboards). Failures mid-stream → charge only tokens actually billed upstream.

## 6. Phasing
| Phase | Scope | When |
|---|---|---|
| C1 | Accounts, device login, prepaid credits (Paystack), gateway for 10 popular models, usage page | ~2 months after CLI 1.0 |
| C2 | More payment methods, Stripe USD, student plan, session sync | +2 months |
| C3 | Teams, managed settings, share links | +3 months |
| C4 | Cloud agents (sandboxes), Slack/GitHub triggers, VS Code extension | later |

## 7. Legal & compliance notes
Terms of service and privacy policy; Nigeria Data Protection Act 2023 compliance for stored account and usage data; upstream providers' terms on reselling/proxying access (check each — some require specific agreements); tax/VAT on digital services; prompts/outputs not stored by default (log only usage metadata), opt-in retention for debugging.
