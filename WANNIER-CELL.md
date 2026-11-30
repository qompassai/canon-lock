# Wannier cell mapping — `firebase-hybrid-web`

How this starter tree becomes the templates programme's
`firebase-hybrid-web` cell when wannier lands. (Wannier format of
record: `wannier.yml` manifest + `.wannier-answers.yml` answers +
`.jinja` templates; the build programme is specified but not yet
built, so this file is the mapping the cell author will transcribe —
nothing here pretends to be a working wannier cell yet.)

## Answers (`.wannier-answers.yml` keys)

| Answer key            | Lands in                                                                        | Notes                                     |
| --------------------- | ------------------------------------------------------------------------------- | ----------------------------------------- |
| `project_id`          | `.firebaserc`, `.env` (`VITE_FIREBASE_PROJECT_ID`, auth domain, storage bucket) | Owner-created in the console              |
| `firebase_api_key`    | `.env`                                                                          | From console web-app config; not a secret |
| `firebase_app_id`     | `.env`                                                                          | From console web-app config               |
| `messaging_sender_id` | `.env`                                                                          | From console web-app config               |
| `recaptcha_site_key`  | `.env`                                                                          | App Check production provider             |

## Template files (`.jinja` at cell-build time)

- `.firebaserc` — `project_id`
- `.env.example` → rendered to `.env` — all five answers
- Everything else copies verbatim.

## Exemplar

The #BuildHybridAI entry repo (public, Apache-2.0) is this cell's
exemplar: a real project generated from the tree, with its
concept-specific code layered under `src/` below the `lib/` line and
its concept rules appended below the marker in `firestore.rules`.
