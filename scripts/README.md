# Build and verification

Run these commands from the repository root.

| Command | What it checks |
|---|---|
| `npm run lint` | JavaScript syntax, JSON and extension safety checks |
| `npm run eval:hide-ai` | Detection against the [labelled cases](../test/eval/README.md) |
| `npm run check:size` | Code and ZIP size limits |
| `npm run test:e2e` | The popup and a local YouTube page in Chromium |
| `npm run verify:package` | Every archive entry against the working copy |

[package-release.py](package-release.py) uses Git to list tracked files and reads their contents from disk. Stage new assets before checking. Only the root README ships.

`npm run package` writes to [releases](../releases/README.md) and refuses to replace a different ZIP with the same name.
