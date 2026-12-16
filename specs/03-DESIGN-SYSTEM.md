# 03 — Design System (Terminal UI)

SamCode's UI lives in a terminal, so its design system is built from **colour tokens, text styles, glyphs, box
components and keybindings**, not CSS. Everything here is implemented in `packages/tui/src/theme/` and
`packages/tui/src/components/`.

---

## 1. Brand

| Element | Spec |
|---|---|
| Name in UI | `SamCode` (wordmark `✦ samcode`) |
| Personality | Calm, precise, quietly confident. Shows work, never hides what it changed. |
| Brand colours | **SamCode Granite** `#2B2F36` (base), **Harmattan Sand** `#E8C07D` (accent warm), **Naija Green** `#1FAF6B` (primary/success), **Kano Indigo** `#4C5FD5` (info/links), **Clay Red** `#E5484D` (danger) |
| Logo glyph | `✦` (fallback `*` when the font lacks it) |

## 2. Colour tokens (semantic)

Every theme defines these tokens. Components use **only** tokens, never raw colours.

| Token | Used for |
|---|---|
| `bg` | App background (only painted in full-screen mode; default leaves terminal bg) |
| `bgPanel` | Dialogs, input box, tool cards |
| `bgSelected` | Selected list row |
| `border` / `borderFocus` | Box borders / focused box |
| `text` / `textMuted` / `textSubtle` | Primary, secondary, tertiary text |
| `primary` | Brand actions, active agent badge, cursor |
| `accent` | Highlights, user message marker |
| `success` / `warning` / `danger` / `info` | Status |
| `diffAdd` / `diffAddBg` / `diffDel` / `diffDelBg` / `diffContext` / `diffLineNo` | Diffs |
| `md.heading` / `md.link` / `md.code` / `md.codeBg` / `md.quote` / `md.listMarker` / `md.emphasis` | Markdown |
| `syntax.*` (keyword, string, number, comment, function, type, variable, operator, punctuation) | Code highlighting (mapped to shiki theme) |
| `agent.build` / `agent.plan` / `agent.ask` / `agent.debug` / `agent.review` | Agent badge colours |
| `tool.read` / `tool.edit` / `tool.bash` / `tool.web` / `tool.mcp` | Tool card accent stripe |

### 2.1 Default theme values

| Token | `samcode-dark` | `samcode-light` |
|---|---|---|
| bg | `#16181D` | `#FBFAF7` |
| bgPanel | `#1E2128` | `#F2F0EA` |
| bgSelected | `#2A2F3A` | `#E6E2D6` |
| border / borderFocus | `#343A46` / `#1FAF6B` | `#D6D1C4` / `#13804D` |
| text / textMuted / textSubtle | `#E6E8EE` / `#9AA3B2` / `#646C7A` | `#1F2328` / `#57606A` / `#8C959F` |
| primary | `#1FAF6B` | `#13804D` |
| accent | `#E8C07D` | `#A86A12` |
| success / warning / danger / info | `#3DD68C` / `#F5B83D` / `#E5484D` / `#7C8CFF` | `#13804D` / `#9A6700` / `#C62A2F` / `#3A4BC2` |
| diffAdd / diffAddBg | `#3DD68C` / `#12301F` | `#116329` / `#DAFBE1` |
| diffDel / diffDelBg | `#FF6B6B` / `#3A1618` | `#B91C1C` / `#FFE5E5` |
| agent.build / plan / ask / debug / review | `#1FAF6B` / `#7C8CFF` / `#E8C07D` / `#F5B83D` / `#C084FC` | `#13804D` / `#3A4BC2` / `#A86A12` / `#9A6700` / `#7E22CE` |

All text/background pairs meet WCAG AA contrast (≥ 4.5:1) where the theme paints backgrounds.

## 3. Built-in themes

| Theme | Type | Notes |
|---|---|---|
| `samcode-dark` (default) | dark | Brand |
| `samcode-light` | light | Brand |
| `system` | auto | Picks samcode-dark/light from terminal background (OSC 11 query; fallback `COLORFGBG`, then dark) |
| `high-contrast-dark` / `high-contrast-light` | a11y | Pure black/white, yellow focus `#FFD400` |
| `tokyo-night`, `catppuccin-mocha`, `catppuccin-latte`, `dracula`, `gruvbox-dark`, `nord`, `one-dark`, `solarized-light` | popular | Palettes reproduced from their MIT-licensed definitions; credit in `THEMES-CREDITS.md` |
| `ansi` | 16-colour | Uses the terminal's own 16 ANSI colours — always matches the user's terminal scheme |

### 3.1 Custom theme file (`~/.config/samcode/themes/<name>.json`)
```json
{
  "$schema": "https://samcode.dev/schema/theme.json",
  "name": "kano-night",
  "type": "dark",
  "extends": "samcode-dark",
  "defs": { "sand": "#E8C07D", "green": "#1FAF6B" },
  "tokens": { "primary": "green", "accent": "sand", "border": "#30343C" },
  "syntax": { "shiki": "github-dark" }
}
```
`defs` are named colours; tokens may reference defs or hex. Missing tokens inherit from `extends`. Validation errors are shown in `/settings` and `samcode doctor`; invalid themes fall back to `samcode-dark`.

### 3.2 Colour depth
Detect via `COLORTERM`, `TERM`, and `supports-color`. truecolor → hex; 256 → nearest xterm-256 index (precomputed per theme at load); 16 → `ansi` theme mapping; `NO_COLOR` or `--no-color` → monochrome with bold/underline/inverse used for meaning.

## 4. Typography in the terminal

| Style | Rendering |
|---|---|
| Heading 1/2 (markdown) | bold + `md.heading`; H1 preceded by a blank line |
| Body | `text` |
| Muted metadata (timestamps, token counts) | `textMuted` |
| Code inline | `md.code` on `md.codeBg` with one space padding |
| Code block | bordered box, language label top-right, line numbers optional (`ui.codeLineNumbers`), shiki-highlighted |
| Emphasis | italic when the terminal supports it, else `md.emphasis` colour |
| Links | `md.link` underlined; OSC 8 hyperlinks when supported |

Wide characters measured with `string-width`; never break inside a grapheme cluster.

## 5. Glyphs (with ASCII fallback, `ui.asciiOnly`)

| Meaning | Unicode | ASCII |
|---|---|---|
| Brand | `✦` | `*` |
| User message | `›` | `>` |
| Tool running / done / failed | `⏺` spinner / `✓` / `✗` | `o` / `+` / `x` |
| Permission | `⚠` | `!` |
| Todo pending / in progress / done | `☐` / `◐` / `☑` | `[ ]` / `[~]` / `[x]` |
| Collapsed / expanded | `▸` / `▾` | `>` / `v` |
| Separator | `─` | `-` |

Spinner frames: `⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏` (ASCII: `|/-\`). Reduced motion (`ui.reducedMotion`) → static `…`.

## 6. Components (Ink)

| Component | Description | Key props |
|---|---|---|
| `Header` | `✦ samcode · <project> · <branch>` + agent badge right-aligned | project, branch, agent |
| `MessageUser` | `›` + text in `accent`, attachments as chips `[@src/app.ts]` `[image 1]` | |
| `MessageAssistant` | streaming Markdown; collapses reasoning into `▸ Thinking (2.1k tokens)` | streaming, reasoning |
| `ToolCard` | one line: status glyph + tool name + key arg (`edit src/App.tsx (+12 −3)`); expandable body (output, diff) | call, expanded |
| `DiffView` | unified (default) or split (≥ 140 cols); line numbers in `diffLineNo`; word-level highlights inside changed lines | patch, mode |
| `BashOutput` | live tail of last 10 lines while running; full output on expand; exit code badge | |
| `TodoPanel` | checklist; right side ≥ 120 cols, else inline above input | todos |
| `PermissionDialog` | title (`⚠ Allow bash?`), command/diff preview, options list (Allow once / This session / Always for project / Deny / Deny with feedback), shortcut keys `1–5` | request |
| `InputBox` | rounded border `borderFocus`; placeholder; multi-line; `@` triggers file picker, `/` command palette, `!` bash mode, `#` memory | |
| `StatusBar` | left: agent · model; middle: context % meter `▰▰▰▱▱ 61%`; right: tokens ↑↓, cost `$0.42`, mode badges (YOLO red, PLAN blue) | |
| `Picker` | fuzzy list dialog (models, sessions, themes, agents, files); shows secondary column (price/context/date) | items |
| `Toast` | transient message top-right, 3 s | kind |
| `SettingsScreen` | grouped form (11 §6) | |

Spacing: one blank line between messages; tool cards are not separated by blank lines (they read as a group).
Borders: `round` for dialogs and input, `single` for code, none for messages.

## 7. Keybindings (defaults; customisable in `keybinds` config)

| Key | Action |
|---|---|
| Enter | Send |
| Shift+Enter / Alt+Enter / `\`+Enter | New line |
| Esc | Interrupt agent (when busy) / close dialog / clear input (double) |
| Tab / Shift+Tab | Next / previous primary agent |
| Ctrl+P | Command palette |
| Ctrl+M (alt: Ctrl+O) | Model picker |
| Ctrl+T | Toggle todo panel |
| Ctrl+R | Search input history |
| Ctrl+G | Open input in `$EDITOR` |
| Ctrl+L | Clear screen (keeps session) |
| Ctrl+E | Expand/collapse last tool card |
| Ctrl+Z (Unix) | Suspend |
| Ctrl+C | Interrupt; twice within 1 s → quit |
| Ctrl+D | Quit on empty input |
| PgUp/PgDn, Ctrl+U/Ctrl+D (scroll mode) | Scroll history |
| ↑ / ↓ (empty input) | Input history |
| `?` (empty input) | Shortcuts help |

Conflicts are detected at load; `/keys` shows the active map and any overridden or conflicting bindings.

## 8. Copy and tone

- Status lines short and factual: `Edited src/App.tsx (+12 −3)`, `Ran npm test · exit 0 · 4.2s`.
- Errors: what happened + what to do: `OpenAI rejected the key (401). Run /login openai or check OPENAI_API_KEY.`
- Never claim success the tool result doesn't show.
- Costs always labelled as estimates.

## 9. Accessibility

- `--plain` mode: no spinners, no box drawing, linear output friendly to screen readers; announcements prefixed (`Tool:`, `Assistant:`).
- No colour-only meaning: diffs keep `+`/`-` markers; status uses glyph + word.
- High-contrast themes; respect terminal font size (we never assume cell width beyond `string-width`).
