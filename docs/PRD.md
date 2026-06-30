# PRD — Perf Capstone: Load/Stress/Soak Suite on restful-booker

> Status: scaffold complete; runtime data + public-GitHub CI pending.
> Tracker: file as a GitHub issue with label `ready-for-agent` after the repo is pushed.

## Problem Statement

As the sole QA engineer, I have no automated way to know whether a change to a booking API
regresses performance before it ships. "Is it fast enough?" is a manual, easily-forgotten check,
and slow-burn failures (capacity ceilings, memory-growth drift) only surface in production where
they're expensive. I need a repeatable, gated way to validate booking-API performance pre-release
and to understand *how* and *where* the system breaks under load.

## Solution

A k6 performance suite targeting restful-booker that runs three distinct load patterns
(load / stress / soak) against the booking domain, enforces a single centralised performance
budget as a **blocking CI gate**, and produces a written analysis of the failure mode each pattern
reveals plus an SLO recommendation. A regression past budget fails the pipeline and never merges;
the analysis tells ops which leading indicators to monitor.

## User Stories

1. As a QA engineer, I want a load test that establishes a nominal-traffic baseline (p50/p95/p99 + error rate), so that I have a reference to calibrate budgets and detect regressions against.
2. As a QA engineer, I want a stress test that ramps to 3× baseline until budget breaches, so that I learn the system's capacity ceiling before customers do.
3. As a QA engineer, I want the stress test to identify *which* metric breaches first, so that I know whether to scale auth/CPU or the data path.
4. As a QA engineer, I want a soak test holding steady load for 20 minutes, so that I can see slow latency drift that short tests hide.
5. As a QA engineer, I want a custom `booking_create_duration` trend in the soak test, so that create latency drift is visible independent of read/update timings.
6. As a QA engineer, I want all three scripts to import one shared budget module, so that changing a threshold in one place updates every test and the gate at once.
7. As a QA engineer, I want each threshold value annotated with its justification, so that future-me understands why the number is what it is.
8. As a release manager, I want CI to fail when any performance budget is breached, so that a slow change is blocked from merging automatically.
9. As a release manager, I want CI green confirmed via a badge on a public repo, so that performance status is visible at a glance.
10. As a reviewer/grader, I want an HTML k6 report uploaded as a CI artifact, so that I can inspect run details without re-running anything.
11. As a QA engineer, I want a synthetic-breach proof (deliberately tighten a threshold → CI goes red), so that I can demonstrate the gate actually blocks, not just exists.
12. As an SRE, I want each pattern's failure mode documented with the production monitoring that would catch it earlier, so that I can set up leading-indicator alerts.
13. As an SRE, I want an SLO recommendation for reservation creation grounded in the baseline data, so that I have a defensible target and error budget.
14. As a QA engineer, I want the suite to run against a local Docker image of restful-booker, so that runs are reproducible and free of Heroku cold-start skew.
15. As a QA engineer, I want test profiles (durations/VUs) overridable via env vars, so that CI can run a compressed smoke while local runs use the full profile.
16. As a QA engineer, I want reads to hit seeded bookings (200), so that 404 noise doesn't inflate the failure-rate metric.
17. As a future maintainer, I want the README to explain what we test, the expected results, coverage, and design decisions, so that I can own and extend the suite alone.
18. As a future maintainer, I want one documented "what I'd change on a second pass" note, so that the suite's known limitations are explicit.
19. As a grader, I want the analysis to include at least one data-justified threshold relaxation, so that budget calibration is shown to be evidence-based, not arbitrary.
20. As a QA engineer, I want the stress test to re-authenticate per iteration, so that the `/auth` bcrypt CPU bottleneck (the hypothesised failure mode) is actually exercised.

## Implementation Decisions

- **Three scripts, one shared budget.** `src/load.js`, `src/stress.js`, `src/soak.js` each import
  `config/budget.js`. The budget is the single source of truth; one edit propagates to all scripts
  and the CI gate.
- **`abortable()` derivation.** Stress needs abort-on-breach behaviour to find the ceiling, but
  must use the *same* threshold values as the gate. `config/budget.js` exports `abortable(budget)`
  that wraps each threshold as `{ threshold, abortOnFail: true, delayAbortEval: '10s' }` — so
  ceiling-finding can never drift from the gated values.
- **Shared plumbing in `src/common.js`** — `authenticate()`, `jsonHeaders()`, `randomBooking()`,
  `seedBookings()`. Avoids duplicating request/auth logic across the three scripts.
- **Executors:** `ramping-vus` for load (0→20→0) and stress (ramp to 60, abort on breach);
  `constant-vus` for soak (10 VUs / 20m steady).
- **Target:** local Docker `mwinteringham/restfulbooker` on `http://localhost:3001`, overridable
  via `BASE_URL`. Chosen over live Heroku for reproducibility.
- **Auth model:** `setup()` calls `POST /auth` once for load/soak; stress re-auths per iteration on
  purpose to stress token issuance. PUT mutations carry the token as a `Cookie: token=…`.
- **Custom metric:** `new Trend('booking_create_duration', true)` in soak, fed `create.timings.duration`.
- **Reporting:** `handleSummary` writes `reports/<pattern>-summary.html` via the k6-reporter remote
  module + a `textSummary` to stdout.
- **CI:** `.github/workflows/perf-gate.yml` on GitHub Actions — restful-booker as a service
  container, k6 installed in-runner, runs `src/load.js` (compressed profile via env), uploads
  HTML report + `results.json` on `always()`, exits non-zero on breach.
- **Platform deviation (decision):** public GitHub + GitHub Actions used for this capstone instead
  of the usual GitLab-native flow — acceptable because restful-booker is a public demo API with no
  bank/client data, and the grading rubric hard-requires GitHub. Recorded as a one-off.

## Testing Decisions

- **What makes a good test here:** assert *external behaviour at the HTTP boundary and the gate's
  exit code*, never k6 internals. A test is good if it would fail when the system actually
  regresses (latency over budget, error rate up, gate not blocking) and pass otherwise.
- **Modules verified:** `config/budget.js` (propagation), the three scripts (each produces its
  documented metrics against the Docker target), and `perf-gate.yml` (exit code).
- **Primary seam — `k6 run` threshold exit code.** The synthetic-breach test: tighten one budget
  value so the run breaches → expect non-zero exit / red CI → revert. This is the single highest
  seam and proves the gate blocks.
- **Secondary seam — `config/budget.js`.** Change one value, confirm all three scripts + the gate
  reflect it (propagation check).
- **Prior art:** none in-repo (greenfield). The HTML-report + service-container CI pattern is the
  conventional k6-in-GitHub-Actions approach; follow it as the reference.

## Out of Scope

- Testing restful-booker's correctness (functional/contract testing) — this is performance only.
- DELETE endpoint coverage and partial-update (PATCH) flows.
- Distributed/cloud k6 execution (k6 Cloud, multiple load generators) — single local generator only.
- GitLab CI pipeline — explicitly deferred; GitHub Actions is the graded surface for this capstone.
- Alerting/monitoring implementation — the analysis *recommends* monitoring; it does not build it.
- Auth security testing (token expiry, brute force) beyond observing 401s under stress.

## Further Notes

- Two real-world steps remain before all rubric criteria reach "Excellent" and all 6 self-attest
  checklist items pass: (1) run the full suite locally to backfill real numbers into
  `docs/perf-analysis.md` and check the per-pattern failure-mode boxes; (2) push to public GitHub,
  confirm the green CI badge, and capture the synthetic-breach proof. Both require k6 + Docker
  installed locally (install pending).
- The analysis writeup currently carries `_pending_` markers for every data-derived figure; these
  are honest placeholders, not fabricated numbers, and must be filled from real runs.
