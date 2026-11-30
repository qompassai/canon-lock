# Canon-Lock — character-consistency QA for game & VN art

<a href="./LICENSE"><img src="https://img.shields.io/badge/License-Apache%202.0-blue.svg" alt="License: Apache 2.0"></a>
<a href="https://doi.org/10.5281/zenodo.24697633"><img src="https://zenodo.org/badge/DOI/10.5281/zenodo.24697633.svg" alt="DOI"></a>

**Is this new art still the same character?** Canon-Lock checks a
candidate portrait, expression sheet, sprite, or turnaround against a
canonical reference and a written _character bible_ (hair, eyes,
outfit, signature accessories, palette, proportions) — the drift that
creeps into game art production and is usually caught late, by eye,
one sheet at a time.

How it works, in order:

1. **Deterministic checks first** (measured locally, no AI): image
   dimensions/aspect, alpha presence, and dominant-palette coverage
   against the bible palette.
2. **On-device quick pass** — the reference and candidate are composed
   client-side into ONE labelled contact sheet and sent through
   Firebase AI Logic with `ONLY_ON_DEVICE` (Chrome's Gemini Nano):
   per-trait verdicts (match / drift / cannot-tell) as structured
   JSON, each stamped with the SDK's `inferenceSource`. Private,
   offline, free.
3. **Cloud deep pass** — both images separately through
   `ONLY_IN_CLOUD` (cloud Gemini): severity-ranked findings and a
   correction checklist an artist can act on.

Bibles and verdict history persist per user (Firestore behind
default-deny rules; a local demo mode with localStorage runs the
whole product — minus the cloud features, which stay visibly NOT
USABLE — until a Firebase project is configured).

Demo fixtures ship in `public/fixtures/` (synthetic, self-made):
an on-model pair that must pass and a drifted pair planting three
drifts (eye colour, missing accessory, altered palette) that must
flag. Gates: `npm run check` (wrapper positive control + Canon-Lock
hermetic control + Firestore rules compile check against the
emulator + typecheck/build).

## Demo

Live demo: https://canon-lock.web.app

[![Canon-Lock demo video](https://i.ytimg.com/vi/CoQZs_r6_Rk/hqdefault.jpg)](https://youtu.be/CoQZs_r6_Rk)

Demo video (59 s) — recorded against the live app; two waiting stretches shortened, disclosed in the video notes.

Built for the Firebase #BuildHybridAI hackathon on the estate's
`firebase-hybrid-web` cell — the starter-tree documentation follows.

## Contact

Qompass AI — https://qompass.ai · GitHub: https://github.com/qompassai · <a href="https://orcid.org/0000-0002-0302-4812"><img src="https://img.shields.io/badge/ORCID-0000--0002--0302--4812-green?style=flat-square&logo=orcid" alt="ORCID"></a> · Zenodo community: https://zenodo.org/communities/qompassai

## License

This project is licensed under the [Apache License, Version 2.0](./LICENSE).

---

# firebase-hybrid-web — starter tree

A concept-agnostic starter for web apps built on **Firebase AI Logic
hybrid inference** (on-device Gemini Nano in Chrome, cloud Gemini
fallback), with Auth, Firestore, Remote Config, and App Check wired
as real, working pieces. This tree is the estate's wannier template
cell `firebase-hybrid-web` (see `WANNIER-CELL.md`); the
#BuildHybridAI entry repo is its exemplar.

## The pattern worth reusing

`src/lib/hybrid-core.ts` is the routing brain — pure TypeScript, no
Firebase imports. `src/lib/hybrid.ts` binds it to the SDK with two
pinned models (one `ONLY_ON_DEVICE`, one `ONLY_IN_CLOUD`) instead of
one `PREFER_*` model, so every call returns an **attempt trail** and
the SDK-reported **`inferenceSource`** of the leg that actually ran.
Structured output is validated per leg; a leg that returns prose
instead of the requested JSON counts as failed and escalates.
`test/positive-control.mjs` proves all of this hermetically — run it
before believing any of it.

## Quick start

```sh
cp .env.example .env        # fill from the Firebase console
npm install
npm run control             # hermetic positive control (no project needed)
npm run dev                 # needs the App Check debug token registered
                            # in the console — see ../tooling/RUNBOOK.md
npm run build               # typecheck + control + bundle
scripts/deploy.sh           # refuses on placeholder project / no login
```

## Layout

| Path                           | What                                                                                   |
| ------------------------------ | -------------------------------------------------------------------------------------- |
| `src/lib/hybrid-core.ts`       | Mode factory, fallback chain, structured-output validation, placeholder detection      |
| `src/lib/hybrid.ts`            | SDK binding, `initializeDeviceModel()` gesture pattern                                 |
| `src/lib/firebase-app.ts`      | One-time init: App Check (debug-token aware), Auth, Firestore, Remote Config, AI Logic |
| `src/lib/firebase-config.ts`   | Env config with loud placeholder failure                                               |
| `src/main.ts`                  | Boot/status page demonstrating the layer's contract                                    |
| `firebase.json`, `.firebaserc` | Hosting + Firestore + Remote Config wiring                                             |
| `firestore.rules`              | Default-deny + per-user tree pattern                                                   |
| `remoteconfig.template.json`   | `cloud_escalation_threshold_chars`, `hybrid_default_mode`                              |
| `scripts/`                     | dev / build / check / deploy (deploy refuses placeholder + logged-out states)          |

## Cost fence

Spark (no-cost) plan only. AI Logic runs on the **Gemini Developer
API** backend (free within limits). Nothing in this tree enables
Blaze or touches a billing-gated model.
