# 06 — Development Setup, Build, Release & Public Distribution

"Deployment" for a CLI means: **publishing** so anyone can install it in one command, plus hosting the **website and
docs**. No servers are needed for v1 (SamCode Cloud is later, 18).

---

## 1. Requirements (contributors)
| Tool | Version |
|---|---|
| Bun | latest 1.x (pin in `package.json#packageManager` and `.bun-version`) |
| Node.js | 22 LTS or 24 LTS (to test the npm path) |
| Git | 2.40+ |
| ripgrep | any (tests use it; runtime downloads it if missing) |
| Optional | Docker (sandbox/evals), Ollama (local model tests) |

## 2. Bootstrap
```bash
git clone https://github.com/samcode-code/samcode.git && cd samcode
bun install
bun run dev              # runs packages/cli from source with hot reload: bun --watch packages/cli/src/index.ts
bun run test             # vitest (unit + integration)
bun run typecheck && bun run lint
bun run build            # JS bundles for npm + local binary for this OS
./dist/bin/samcode --version
```
Dev uses a separate data dir (`SAMCODE_DATA_DIR=.samcode-dev`) so it never touches the contributor's real sessions.

## 3. Root `package.json` (essentials)
```jsonc
{
  "name": "samcode-monorepo", "private": true, "packageManager": "bun@1.x",
  "workspaces": ["packages/*", "apps/*", "integrations/*"],
  "scripts": {
    "dev": "bun --watch packages/cli/src/index.ts",
    "build": "turbo run build && bun scripts/build-binaries.ts --current",
    "build:all": "bun scripts/build-binaries.ts --all",
    "test": "vitest run", "test:e2e": "vitest run -c vitest.e2e.config.ts",
    "typecheck": "turbo run typecheck", "lint": "biome check .",
    "gen:schema": "bun scripts/gen-schema.ts", "evals": "bun evals/run.ts",
    "changeset": "changeset", "release": "bun scripts/release.ts"
  }
}
```

## 4. Build outputs

| Artifact | How | Runs on |
|---|---|---|
| npm package `@samcode-code/cli` | `bun build packages/cli/src/index.ts --target=node --outdir dist/npm` (single ESM bundle + `bin/samcode.js` shebang `#!/usr/bin/env node`); native deps (keyring) as optional prebuilt deps | Node ≥ 22 |
| Standalone binaries | `bun build --compile --minify --bytecode --target=bun-<os>-<arch> packages/cli/src/index.ts --outfile dist/bin/samcode-<os>-<arch>` with `--define SAMCODE_VERSION='"x.y.z"'`; Bun cross-compiles from one CI host | darwin-arm64, darwin-x64, linux-x64, linux-arm64, linux-x64-musl, linux-arm64-musl, windows-x64, windows-arm64 |
| Docker image | `FROM alpine:3` + musl binary + git, ripgrep, bash | linux/amd64, linux/arm64 |
| Docs + website | Astro build → static | Cloudflare Pages / Vercel |

Binaries are ~50–90 MB because each one includes the Bun runtime. Archive them (`.tar.gz`/`.zip`) to cut download size.

## 5. Code signing & integrity
- **macOS:** sign with an Apple Developer ID certificate and **notarise** (`xcrun notarytool`), else Gatekeeper blocks downloads. Apple Developer Program costs ~$99/year — budget for it.
- **Windows:** Authenticode signing reduces SmartScreen warnings. Options: Azure Trusted Signing (low monthly cost) or SignPath's free plan for open-source projects (apply). Unsigned works but shows warnings.
- **Checksums:** `SHA256SUMS` file in every release, signed with **minisign** (or Sigstore `cosign sign-blob`); `samcode upgrade` and install scripts verify it.
- **npm provenance:** publish from GitHub Actions with `npm publish --provenance` (OIDC), so users can verify the package was built from this repo.

## 6. Release pipeline (`.github/workflows/release.yml`)

```mermaid
flowchart LR
  A["Merge to main with changesets"] --> B["Changesets bot opens 'Version Packages' PR"]
  B -->|merge| C["release.yml"]
  C --> D["Test matrix (3 OSes)"]
  D --> E["Build npm bundles + 8 binaries"]
  E --> F["Sign & notarise (mac), sign (win), checksums + minisign"]
  F --> G["GitHub Release (assets + notes)"]
  G --> H["npm publish --provenance (@samcode-code/cli, sdk, plugin, models)"]
  G --> I["Update Homebrew tap, Scoop bucket, winget PR, AUR"]
  G --> J["Docker build & push ghcr.io"]
  G --> K["Docs site deploy + version bump"]
```

Channels: `stable` (tags `vX.Y.Z`), `beta` (`vX.Y.Z-beta.N`, npm dist-tag `beta`), `nightly` (`0.0.0-nightly.<date>`, npm tag `nightly`, GitHub pre-release).

## 7. Distribution channels (how users install)

| Channel | User command | Maintainer setup |
|---|---|---|
| npm | `npm i -g @samcode-code/cli` · `pnpm add -g` · `bun add -g` · `npx @samcode-code/cli` | npm org `@samcode-code`, `NPM_TOKEN` / OIDC trusted publishing |
| Install script (macOS/Linux) | `curl -fsSL https://samcode.dev/install \| bash` | `apps/web/public/install` script: detects OS/arch/musl, downloads from GitHub Releases, verifies SHA256, installs to `~/.samcode/bin`, adds to PATH |
| Install script (Windows) | `irm https://samcode.dev/install.ps1 \| iex` | PowerShell equivalent → `%LOCALAPPDATA%\samcode\bin` |
| Homebrew | `brew install samcode-code/tap/samcode` | repo `samcode-code/homebrew-tap`; formula updated by release job (`brew bump` style script) |
| Scoop | `scoop bucket add samcode https://github.com/samcode-code/scoop-bucket && scoop install samcode` | bucket repo with JSON manifest updated by release job |
| winget | `winget install SamCode.SamCode` | PR to `microsoft/winget-pkgs` via `wingetcreate` in CI |
| AUR | `yay -S samcode-bin` | `samcode-bin` PKGBUILD (community maintainer welcome) |
| Docker | `docker run -it -v $PWD:/work ghcr.io/samcode-code/samcode` | GHCR via `GITHUB_TOKEN` |
| GitHub Releases | download archive | automatic |

`samcode upgrade` detects the install method (npm global path, brew prefix, scoop dir, script dir) and runs the matching upgrade, or self-replaces the binary (download → verify → atomic rename; Windows: rename running exe to `.old`, place new one).

## 8. Website & docs (public presence)

| Site | Stack | Hosting | Content |
|---|---|---|---|
| `samcode.dev` (landing) | Astro (or Next.js) | Cloudflare Pages / Vercel (free tier) | hero GIF/video, install one-liners, providers grid, features, eval results, GitHub stars, privacy promise |
| `samcode.dev/docs` | Astro **Starlight** | same | Getting started, providers setup (one page each), configuration reference (generated from schema), permissions, agents, commands, hooks, MCP, plugins, themes gallery, headless/CI, troubleshooting, FAQ |
| `samcode.dev/schema/*.json` | generated JSON Schemas | same | config + theme schemas |
| `samcode.dev/install`, `install.ps1` | static files | same | install scripts |

Domain: register a short domain (check `samcode.dev` availability; alternatives `samcode.dev`, `getsamcode.dev`). DNS on Cloudflare. Docs search via Pagefind (built into Starlight).

## 9. CI workflows

| Workflow | Trigger | Jobs |
|---|---|---|
| `ci.yml` | PR, push | lint, typecheck, unit+integration (ubuntu/macos/windows), build linux binary, E2E smoke, bundle size check |
| `release.yml` | version PR merged | §6 |
| `nightly.yml` | cron 02:00 UTC | nightly build + publish, provider smoke tests, evals quick subset, perf tests |
| `docs.yml` | changes in `apps/docs` | build + deploy |
| `evals.yml` | manual / label `needs-eval` | full eval suite for a PR with a chosen model |

Secrets: `NPM_TOKEN` (or OIDC), `APPLE_ID`, `APPLE_TEAM_ID`, `APPLE_APP_PASSWORD`, `MAC_CERT_P12` + password, Windows signing creds, `MINISIGN_KEY`, provider API keys for smoke tests/evals (low budgets, separate accounts), `HOMEBREW_TAP_TOKEN`, `SCOOP_BUCKET_TOKEN`, `WINGET_TOKEN`.

## 10. Launch checklist (v1.0 public)
- [ ] All P0 FRs pass; security checklist (16 §7) done
- [ ] Binaries signed/notarised; install scripts tested on fresh VMs (macOS, Ubuntu, Alpine, Windows 11)
- [ ] npm package works on Node 22 & 24; `npx` path works
- [ ] Homebrew, Scoop, winget, Docker published and tested
- [ ] Docs complete for every provider and feature; README GIF recorded (VHS)
- [ ] Eval results page published
- [ ] Launch posts: GitHub README, X, Reddit (r/LocalLLaMA, r/ChatGPTCoding), Hacker News "Show HN", Dev.to, Substack, Nigerian dev communities
- [ ] Issue templates + Discord/Discussions ready; maintainers on triage rota for launch week

## 11. Costs to budget (v1, approximate)
Apple Developer Program ~$99/yr · domain ~$15/yr · Windows signing $0–10/month (SignPath OSS free / Azure Trusted Signing) · hosting $0 (free tiers) · CI minutes $0 for public repos on GitHub-hosted runners · eval/smoke API spend (set a monthly cap, e.g. $30–100).

## 12. Troubleshooting (shipped in docs)
| Symptom | Fix |
|---|---|
| macOS "cannot be opened because the developer cannot be verified" | Binary not notarised → re-download official release; or `xattr -d com.apple.quarantine` |
| Windows SmartScreen warning | Expected until signing reputation builds; verify checksum |
| Garbled boxes/glyphs | Set `ui.asciiOnly: true` or install a Nerd/Unicode font |
| Colours wrong | Check `COLORTERM=truecolor`; try `--theme ansi` |
| Keychain errors on headless Linux | Install `gnome-keyring`/`libsecret` or accept encrypted-file fallback |
| Corporate proxy | Set `HTTPS_PROXY` and `NODE_EXTRA_CA_CERTS` |
