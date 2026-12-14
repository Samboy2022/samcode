# Session file format (v1)

Spec: [S13] §1. Code: `packages/core/src/session/records.ts` (Zod schemas, the contract),
`session.ts` (state + replay), `manager.ts` (files + index), `storage/jsonl.ts`.

## Location

`<data>/projects/<project-hash>/sessions/<ses_id>.jsonl`, plus `index.json` in the same folder.
Files are created with mode 0600.

## Records

One JSON object per line, append-only. Every record has `"v": 1` and a `kind`:

| kind | fields | effect on replay |
|---|---|---|
| `header` | `id`, `cwd`, `createdAt`, `samcodeVersion`, `parentId?` | first line only |
| `message` | `message` (full `Message`, [S05] §5) | appended to `messages` |
| `part.update` | `messageId`, `index`, `part` | sets `parts[index]` of that message (completed parts only) |
| `meta` | `at?`, `title?`, `model?`, `agent?`, `archived?` | updates session metadata |
| `usage` | `messageId`, `usage`, `finish?` | sets the message's usage/finish, adds to cost totals |
| `compaction` | `summaryMessageId`, `replaced[]` | history only; applied by the Compactor (Task 5.5) |
| `rewind` | `toMessageId` | drops every message after `toMessageId` |

Streaming deltas are never written: a part is written once it is complete (text at step end,
tool call when it finishes). The file is `fsync`ed once per step (`Session.sync()`).

## Ids

Prefixed ULIDs (`util/id.ts`): `ses_`, `msg_`, `call_`, `ckp_`, plus `turn_` and `req_` (D19).
They sort by creation time; ids made in the same millisecond still sort in order.

## Loading and crashes

Loading replays the records through the same code path that live changes use, so a loaded
session equals the live one. A cut last line (crash mid-write) is ignored with a warning; any
other unparsable or invalid line is skipped with a warning.

## index.json

`{ "v": 1, "sessions": { "<ses_id>": SessionInfo } }`: a cache for pickers, updated on every
`sync()` and written atomically. When missing or invalid, it is rebuilt by replaying every
`ses_*.jsonl` file in the folder.

## Changing the format

Add fields as optional. A breaking change bumps `v` and needs a migration on load.
