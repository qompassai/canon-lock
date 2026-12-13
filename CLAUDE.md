# CLAUDE.md — canon-lock

Read `AGENTS.md` first: it is the primary instruction file for
this repo. Do not assume another instruction file was auto-loaded.
If anything here conflicts with `AGENTS.md`, surface the conflict
instead of silently weakening the repo rules in `AGENTS.md`.

## Claude Code notes

- Skills discovery: `.claude/skills/` is the Claude Code skills
  slot; no skills directory was in evidence at authoring time, so
  check for one before relying on it.
- Memory: project memory, where present, lives under
  `.agents/memory/`; none was in evidence at authoring time.
- Preferred verification route: `npm run check` — the wrapper the
  README names as the gate (lint, positive control, Canon-Lock
  hermetic control, Firestore rules compile check against the
  emulator, and typecheck/build). Report which parts actually ran.
- Context files worth reading before app work: `README.md` for the
  product flow and `WANNIER-CELL.md` for the starter cell this
  submission was built on.
