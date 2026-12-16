# Troubleshooting

| Symptom | Fix |
|---|---|
| **macOS "cannot be opened because the developer cannot be verified"** | Re-download an official notarised release from GitHub Releases, or clear the quarantine attribute with `xattr -d com.apple.quarantine ~/.samcode/bin/samcode`. |
| **Windows SmartScreen warning** | Expected while signing reputation builds; verify the archive against `SHA256SUMS` before running. |
| **Garbled boxes or glyphs** | Set `"ui": { "asciiOnly": true }` in your config (`samcode config set ui.asciiOnly true`) or install a Unicode / Nerd Font. |
| **Wrong terminal colours** | Ensure `COLORTERM=truecolor` is set, or switch to the 16-colour palette with `samcode config set theme ansi`. |
| **Keychain errors on headless Linux** | Install `gnome-keyring` / `libsecret`, or let SamCode fall back to its encrypted credentials file. |
| **Corporate HTTPS proxy / custom CA** | Set `HTTPS_PROXY` and `NODE_EXTRA_CA_CERTS` in your shell environment. |

Run `samcode doctor` at any time to print a redacted diagnostic summary of your environment.
