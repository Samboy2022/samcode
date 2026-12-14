# Themes

Set a theme with `"theme": "<name>"` in your config, `SAMCODE_THEME=<name>`, or
`samcode config set theme <name>`. The theme picker (`/theme`, with a live preview) comes with the new TUI.

| Theme | Type |
|---|---|
| `system` (default) | Picks `samcode-dark` or `samcode-light` from your terminal's background |
| `samcode-dark`, `samcode-light` | SamCode brand |
| `high-contrast-dark`, `high-contrast-light` | Accessibility: pure black/white, yellow focus |
| `tokyo-night`, `catppuccin-mocha`, `catppuccin-latte`, `dracula`, `gruvbox-dark`, `nord`, `one-dark`, `solarized-light` | Popular palettes ([credits](../../THEMES-CREDITS.md)) |
| `ansi` | Your terminal's own 16 colours |

## Colours your terminal supports

SamCode detects colour support from `COLORTERM` and `TERM`:

- **truecolor**: exact theme colours;
- **256 colours**: the nearest colour of the xterm palette;
- **16 colours**: the `ansi` theme, whatever theme you picked;
- **no colour** (`NO_COLOR`, `--no-color`, or output that is not a terminal): bold, underline and
  inverse carry the meaning.

`FORCE_COLOR=0|1|2|3` overrides detection.

## Accessibility

- `"ui": { "asciiOnly": true }` replaces Unicode glyphs (`✦ › ✓ ✗ ⚠`) with ASCII.
- `"ui": { "reducedMotion": true }` shows a static `…` instead of a spinner.
- Every built-in theme meets WCAG AA (4.5:1) for the text and background pairs it paints.

## Gallery

<!-- Screenshots of each theme arrive with the new TUI (Task 4.2). -->

Custom themes (`~/.config/samcode/themes/*.json`, with `extends` and `defs`) arrive in Task 4.12.
