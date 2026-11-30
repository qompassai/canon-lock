# Canon-Lock — lint follow-on (2026-11-29)

Small lane, no deploy. Tree: primo ~/.local/share/pax/triage-desk-20261129/app (package "canon-lock", @biomejs/biome pinned exact 2.6.8).

## The fix (one line)

gate1.html line 8:

- Before: `    <button id="run" style="width: 220px; height: 60px">run gate 1</button>`
- After: `    <button type="button" id="run" style="width: 220px; height: 60px">run gate 1</button>`

This clears the sole lint error, lint/a11y/useButtonType. Nothing else was changed.

## Exit codes

| Command                      | Before                                | After                                  |
| ---------------------------- | ------------------------------------- | -------------------------------------- |
| npm run lint (biome check .) | EXIT=1 (1 error, 21 warnings, 1 info) | EXIT=0 (0 errors, 21 warnings, 1 info) |
| npm run check                | EXIT=0 (state of record)              | EXIT=0 (re-run after the fix)          |
| npm run rules-test           | EXIT=0 (state of record)              | EXIT=0 (re-run after the fix)          |

## Warning catalogue (all pre-existing; none introduced or fixed by this lane)

1. **lint/style/noNonNullAssertion — 19 warnings.** src/main.ts x17 (lines 35, 63, 73, 74, 86, 134, 153, 164, 220, 291, 359, 362, 365, 368, 375, 383, 384); src/gate1.ts x2 (lines 66, 188). Non-null assertions on DOM elements the pages themselves define.
   Recommendation: LEAVE for now. The pattern is uniform and the asserted elements are static page fixtures, so runtime risk is low. Converting 19 sites to guarded lookups is a behaviour-touching refactor that deserves its own lane and gate run, not a ride-along in a one-line lint fix. If warnings are ever made to gate (see below), this cluster is the one real decision: convert, or scope the rule off for these files with a written reason.

2. **lint/complexity/noUselessLoneBlockStatements — 1 warning.** test/store-paths-control.mjs:66. A standalone block in a test control script.
   Recommendation: LEAVE. Test-harness code, zero runtime impact; the block plausibly scopes a fixture deliberately. Fix opportunistically if the file is next edited.

3. **lint/correctness/noUnusedFunctionParameters — 1 warning.** test/rules-behaviour.mjs:262. Unused parameter in a test callback, most likely a fixed-signature harness callback.
   Recommendation: LEAVE. Biome's suggested fix (underscore-prefix) is safe but is churn inside a passing 22-case behaviour matrix for no behavioural gain.

4. **lint/complexity/useOptionalChain — 1 info.** test/rules-behaviour.mjs:291. Info-level style suggestion in test code.
   Recommendation: LEAVE. Purely cosmetic.

## Note for the pending lint-into-check ruling (Matt's decision, not made here)

Biome exits 0 with warnings present, so wiring `npm run lint` into `check` as-is gates on errors only while keeping the 21 warnings visible. That is safe today. Making warnings gate too (`--error-on-warnings`) is a separate, stronger step and should not be adopted until the noNonNullAssertion cluster (item 1) is dispositioned.

## Boundaries honoured

No deploy. Lint was NOT wired into check. Remote Config and .env untouched. The only source change is the gate1.html line above.

## Completion — lint wired into check (2026-11-29, post-outage verification)

The ruling was made and the wiring landed after the section above was written; this section closes the record.

**The wiring (one line, `package.json`):**

```diff
-    "check": "npm run control && npm run canon-control && npm run store-paths && npm run rules-check && npm run build",
+    "check": "npm run lint && npm run control && npm run canon-control && npm run store-paths && npm run rules-check && npm run build",
```

No `--error-on-warnings` — deferred, per the note above, until the 19x `noNonNullAssertion` cluster is dispositioned. Errors gate; the 21 warnings + 1 info stay visible in every check run.

**Landmine found and cured during wiring.** The first wired `npm run check` failed rc=1 — not on source lint, but because `biome check .` also format-checks this record file, whose markdown tables were not Biome-formatted (the record landed after the follow-on lane's final lint run, so it had never been linted; standalone `npm run lint` at that moment also returned rc=1 with the same single format error). Cure: Biome's formatter applied to this one file only. The resulting diff was verified formatting-only (one double-space collapsed; table column padding / separator dashes; a whitespace-stripped comparison confirmed no wording changed). After the cure, lint rc went 1 → 0.

**Positive control (pre-outage, verified before the tunnel died).** `type="button"` was removed from `gate1.html` line 8 → `npm run check` rc=1, failing at the lint step with `lint/a11y/useButtonType` (gate1.html:8:5), "Found 1 error / 21 warnings / 1 info". The control did not survive: `gate1.html` was restored from backup and `cmp`-verified byte-identical; line 8 again reads `<button type="button" id="run" style="width: 220px; height: 60px">run gate 1</button>`. Tree state re-confirmed 2026-11-29 post-reboot: `check` script has lint first; gate1.html line 8 carries `type="button"`.

**Final exit codes (fresh runs, 2026-11-29 post-reboot).** The pre-reboot `/tmp` logs (`/tmp/check-final.log`, `/tmp/rules-test.log`) did not survive primo's reboot, so the post-revert `check` rc and the `rules-test` rc were re-run fresh rather than read:

| Command                            | rc  | Source                                                                                                     |
| ---------------------------------- | --- | ---------------------------------------------------------------------------------------------------------- |
| `npm run check` (post-revert tree) | 0   | fresh run post-reboot; lint step inside reported 21 warnings + 1 info, 0 errors                            |
| `npm run rules-test`               | 0   | fresh run post-reboot; RULES-TEST PASS — matrix PASS, permissive control TRIPPED, deny-all control TRIPPED |

No deploy. No Remote Config, `.env`, or Firestore changes.
