# AGENTS.md — canon-lock

## What this repo is

Canon-Lock: character-consistency QA for game and VN art. It checks
a candidate portrait, expression sheet, sprite, or turnaround
against a canonical reference and a written character bible (hair,
eyes, outfit, signature accessories, palette, proportions).

How it works, per `README.md`, in order:

1. Deterministic checks first, measured locally with no AI: image
   dimensions/aspect, alpha presence, and dominant-palette coverage
   against the bible palette.
2. On-device quick pass: reference and candidate are composed
   client-side into one labelled contact sheet and sent through
   Firebase AI Logic with `ONLY_ON_DEVICE` (Chrome's Gemini Nano),
   returning per-trait verdicts as structured JSON.
3. Cloud deep pass: both images separately through `ONLY_IN_CLOUD`
   (cloud Gemini) for severity-ranked findings and a correction
   checklist.

Bibles and verdict history persist per user in Firestore behind
default-deny rules; a local demo mode with localStorage runs the
product minus the cloud features until a Firebase project is
configured. Demo fixtures ship in `public/fixtures/`: an on-model
pair that must pass and a drifted pair planting three drifts that
must flag. Built for the Firebase #BuildHybridAI hackathon on the
estate's `firebase-hybrid-web` cell (see `WANNIER-CELL.md`).

## Layout

- `src/` — the TypeScript application source.
- `public/` — static assets, including `public/fixtures/`.
- `test/` and `scripts/` — control / check scripts wired into the
  npm scripts below.
- `index.html`, `gate1.html` — HTML entry points.
- `firebase.json`, `.firebaserc`, `firestore.rules`,
  `firestore.indexes.json`, `remoteconfig.template.json` —
  Firebase and Firestore configuration; rules are default-deny.
- `package.json`, `vite.config.ts`, `tsconfig.json`, `biome.json` —
  Node/TypeScript/Vite/Biome configuration.
- `flake.nix` / `flake.lock` — devShell only: `nix develop` gives
  the pinned toolchain; `nix flake check` evaluates the shell.
- `LINT-FOLLOWON-20261129.md` — a follow-on note in the root; read
  it before lint work.

## Build, test, and run (from `package.json` scripts)

- `npm run dev` — Vite dev server; `npm run preview` — preview.
- `npm run build` — `tsc --noEmit && vite build`.
- `npm run check` — the full gate: lint, positive control,
  canon-control, store-paths, rules-check, and build.
- `npm run lint` / `npm run format` — Biome check / Biome check
  with writes.
- `npm run control`, `npm run canon-control`,
  `npm run store-paths` — the individual hermetic controls.
- `npm run rules-check` / `npm run rules-test` — Firestore rules
  compile / behaviour checks against the emulator, via the sibling
  `../tooling/` firebase binary named in the scripts.

## Conventions

- Deterministic checks come before any AI pass; do not move a
  measurable check into a model call.
- Keep the demo-mode boundary honest: without a Firebase project,
  cloud features stay visibly not usable (per `README.md`).
- Fixtures are synthetic and self-made; the drifted pair's three
  planted drifts are a gate fixture, not examples to weaken.

## Agent notes

- Project memory, where present, lives under `.agents/memory/`;
  none was in evidence at authoring time, so check before assuming.
- Repo skills, where present, live in the standard skills slots
  (`.claude/skills/` for Claude Code); none were in evidence at
  authoring time.
