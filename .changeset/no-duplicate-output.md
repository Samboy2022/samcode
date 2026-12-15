---
"@samcode-code/tui": patch
---

Long replies no longer print several times in the scrollback: finished paragraphs are committed as the reply streams, and the part still being written never grows taller than the window. Narrowing the terminal no longer leaves copies of the input box behind: the screen is cleared and the conversation reprinted at the new width.
