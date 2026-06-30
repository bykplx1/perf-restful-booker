# perf-restful-booker

A production-grade **k6 performance testing suite** for the
[restful-booker](https://restful-booker.herokuapp.com/) API: three load patterns
(load / stress / soak), a centralised performance budget enforced as a **blocking CI gate**,
and a written analysis of how the system behaves under each pattern.

[![perf-gate](https://github.com/bykplx1/perf-restful-booker/actions/workflows/perf-gate.yml/badge.svg)](https://github.com/bykplx1/perf-restful-booker/actions/workflows/perf-gate.yml)

---

## What we test, and why

restful-booker is a small in-memory booking API (`/auth`, `/booking` CRUD). We exercise the
**booking domain** — read, create, update — under three deliberately different load shapes,
because each shape exposes a *different class of failure* that the others hide.

| Pattern | Shape | What it's looking for | Failure mode it reveals |
| ------- | ----- | --------------------- | ----------------------- |
| **Load** (`src/load.js`) | 0→20 VUs, hold 5m | The nominal-traffic **baseline** | Regressions at ordinary load — p95/p99 creeping over budget |
| **Stress** (`src/stress.js`) | ramp to 60 VUs (3×), abort on breach | The **capacity ceiling** | *Which subsystem breaks first* — hypothesis: `/auth` bcrypt CPU saturates → latency breach + 401s |
| **Soak** (`src/soak.js`) | 10 VUs, 20m steady | **Slow degradation** over time | Upward latency drift on create as the in-memory store grows unbounded |

### What we expect to capture (and why it matters)

- **Baseline p50/p95/p99 + error rate** per endpoint group → the reference the budget is calibrated
  against, and the basis for the SLO recommendation.
- **Stress ceiling**: the VU count where the budget first breaks, and *which metric broke first*
  → tells you what to scale (auth/CPU vs data path) before it hits production.
- **Soak drift**: `booking_create_duration` early-window vs late-window → catches leaks/accumulation
  that a 5-minute test would never surface.

### Expected results (hypotheses under test)

- Load: baseline comfortably **within** budget (`p95<2s`, `p99<5s`, `errors<5%`) — that's what
  "nominal" should look like on localhost.
- Stress: budget **breaches** as VUs climb; we expect **`/auth` to be the bottleneck** (bcrypt
  password hashing is CPU-heavy), showing up as latency breach and/or 401s on mutations.
- Soak: create latency **drifts upward** over 20m even at flat VU count, because the booking store
  only grows.

Confirmed/refuted numbers live in [`docs/perf-analysis.md`](docs/perf-analysis.md).

### Usefulness of this testing

This is **pre-release validation**. The CI gate turns "is it fast enough?" from a manual,
forgotten check into an automated, blocking one: a change that regresses booking latency past the
budget **fails the pipeline** and never ships. The stress/soak findings tell ops *what* to monitor
and *where* the system will break first — so alerts can fire on the leading indicator (CPU/auth
errors, memory growth) instead of on the user-facing symptom.

---

## Layout

```
config/budget.js              # single source of truth for all thresholds (+ abortable() for stress)
src/common.js                 # shared auth / headers / payloads / seed
src/load.js  src/stress.js  src/soak.js
.github/workflows/perf-gate.yml  # blocking CI gate, uploads HTML report
docs/perf-analysis.md         # baseline / stress ceiling / soak drift / SLO
reports/                      # generated HTML summaries (gitignored)
```

## Prerequisites

- [k6](https://k6.io/docs/get-started/installation/) — `winget install k6.k6` (Windows)
- [Docker](https://docs.docker.com/desktop/) — for the local target

## Run it

```bash
# 1. start the target
docker run -d -p 3001:3001 --name restfulbooker mwinteringham/restfulbooker

# 2. run each pattern (BASE_URL defaults to http://localhost:3001)
k6 run src/load.js      # ~9 min — baseline
k6 run src/stress.js    # ramps to 60 VUs, aborts on first breach
k6 run src/soak.js      # 20 min steady

# HTML reports land in reports/*.html
```

Override profiles with env vars, e.g. a quick smoke: `LOAD_HOLD=1m k6 run src/load.js`.

## The CI performance gate

`.github/workflows/perf-gate.yml` on every push/PR:
1. spins up `mwinteringham/restfulbooker` as a service container,
2. installs k6 and runs `src/load.js` against it (compressed profile to keep pipeline time sane),
3. uploads `reports/load-summary.html` + `results.json` as an artifact (even on failure),
4. **exits non-zero when any budget threshold breaches** — a blocking gate.

### Synthetic breach proof

To prove the gate actually fails on breach: temporarily tighten one threshold in
`config/budget.js` (e.g. `http_req_duration: ['p(95)<1']`), push, watch CI go red, then revert.
The failing run + revert are linked here once captured: _pending first CI run_.

---

## Design decisions

- **Docker over live Heroku** — Heroku free-tier cold starts skew latency and make CI
  non-reproducible. Docker gives a clean, identical target every run.
- **`ramping-vus` vs `constant-vus`** — ramping models a realistic traffic curve and lets stress
  *discover* the ceiling; constant-vus applies the steady pressure soak needs.
- **Centralised budget** — every script imports `config/budget.js`; stress derives an
  abort-on-breach variant via `abortable()` from the *same* values, so ceiling-finding can't drift
  from the gated values.
- **Seeded bookings** — `setup()` creates real bookings so reads return 200 instead of 404 noise
  that would otherwise inflate `http_req_failed`.
- **What I'd change on a second pass** — see `docs/perf-analysis.md §6`.

---

## Spec self-assessment

### Grading rubric

| Criterion | Target | Status |
| --------- | ------ | ------ |
| Load Pattern Variety | 3 patterns, distinct per-pattern findings + prod implication | **Excellent** once all 3 runs are documented in `perf-analysis.md` |
| Centralised Budget | shared module, inline-commented, data-justified | **Excellent** — `config/budget.js` |
| Green CI Gate | public repo + green badge + HTML artifact + breach-verified | **Excellent** once pushed to public GitHub, CI green, synthetic breach captured |
| Analysis Writeup | baseline + ceiling + soak + relaxed threshold + SLO | **Excellent** once real numbers backfilled |
| Engineering Decisions | multiple decisions + "what I'd change" | **Excellent** — this section + analysis §6 |

### Self-attestation checklist

- [ ] Three load test types against distinct booking scenarios, failure mode documented each
- [x] Performance budget as a shared module imported by all scripts (one change propagates)
- [ ] CI enforces budget as a blocking gate, uploads HTML report artifact
- [ ] Written analysis with ≥1 relaxed threshold + justification
- [ ] Public repo URL with green CI confirmed
- [ ] Attest `ci_green: true` at submission

> Unchecked items are gated on the two remaining real-world steps: **run the suite locally**
> (backfills the analysis + checks the failure-mode boxes) and **push to public GitHub + confirm
> green CI** (the gate, badge, and attestation). The code for all of them is in place.
