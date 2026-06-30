# Performance Analysis — restful-booker

> Target: `mwinteringham/restfulbooker` Docker container on `http://localhost:3001`.
> All numbers below come from real k6 runs (see commands in the README). Cells marked
> `_pending_` are filled after the corresponding run completes.

## 1. Baseline (load.js — 0→20 VUs, 5m hold)

| Endpoint group | p50 | p95 | p99 | error rate |
| -------------- | --- | --- | --- | ---------- |
| All requests   | _pending_ | _pending_ | _pending_ | _pending_ |
| read (GET)     | _pending_ | _pending_ | _pending_ | _pending_ |
| create (POST)  | _pending_ | _pending_ | _pending_ | _pending_ |
| update (PUT)   | _pending_ | _pending_ | _pending_ | _pending_ |

**Budget verdict:** _pending_ (pass/fail vs `p(95)<2000`, `p(99)<5000`, `rate<0.05`).

**Failure mode this pattern reveals:** nominal-load regressions — if a code change pushes
p95 over budget at ordinary traffic, this catches it before release.
**Production monitoring that would catch it earlier:** an APM p95/p99 latency dashboard with
alerting on the booking endpoints (e.g. Grafana + Prometheus histogram, or Datadog APM).

## 2. Stress (stress.js — ramp to 60 VUs, abort on breach)

| Metric | Value |
| ------ | ----- |
| Degradation VU count (last completed stage) | _pending_ |
| First metric to breach | _pending_ (`http_req_duration p95` vs `http_req_failed`) |
| 401 auth_failures observed | _pending_ |
| Peak p95 / p99 before abort | _pending_ |

**Failure mode this pattern reveals:** the capacity ceiling and *which subsystem fails first*.
Hypothesis under test: per-iteration `POST /auth` saturates CPU (bcrypt password hashing) before
the data path does, so latency breaches and/or 401s appear as the auth bottleneck.
**Production monitoring that would catch it earlier:** per-endpoint CPU/latency breakdown +
auth-endpoint error-rate alert; saturation (CPU%, run-queue) dashboards that fire before p99 does.

_Confirm or refute the hypothesis here with the observed first-breach metric:_ _pending_

## 3. Soak (soak.js — 10 VUs, 20m)

| Metric | Value |
| ------ | ----- |
| `booking_create_duration` p95 — first 5 min | _pending_ |
| `booking_create_duration` p95 — last 5 min | _pending_ |
| Drift (last − first) | _pending_ |
| Error-rate trend over the window | _pending_ |

**Failure mode this pattern reveals:** slow degradation invisible to short tests — here,
upward latency drift on create as the in-memory booking store grows unbounded.
**Production monitoring that would catch it earlier:** memory/heap-growth dashboards + a
latency-trend (not just threshold) alert; restart-frequency tracking for leak-prone services.

## 4. Threshold relaxation (data-justified)

| Threshold | Original | Relaxed to | Justification (from data) |
| --------- | -------- | ---------- | ------------------------- |
| _pending_ | _pending_ | _pending_ | _pending — e.g. "p(99)<5000 held at baseline but the seed/auth cold-start iteration alone exceeds it; relax to p(99)<6000 OR exclude setup tag, because steady-state p99 was Xms"_ |

## 5. SLO recommendation — reservation creation

If restful-booker were production, the SLO for `POST /booking` (reservation creation):

- **Recommended SLO:** _pending_ — e.g. "99% of reservation creations succeed in < Xms over a
  rolling 28-day window," anchored on the observed baseline p99 of _pending_ with headroom.
- **Rationale:** _pending_ — tie the number to baseline data + the stress ceiling (where it breaks)
  + the soak drift (how fast it erodes), and state the error budget that follows.

## 6. Engineering decisions

- **Docker over live Heroku:** chosen for reproducible CI (no cold-start latency skewing numbers).
- **Executor choice:** `ramping-vus` for load/stress (model ramp + ceiling discovery), `constant-vus`
  for soak (steady pressure is the point).
- **Centralised budget + `abortable()`:** one budget module; stress derives an abort-on-breach
  variant from the same values so the ceiling-finding behaviour can't drift from the gate's values.
- **What I'd change on a second pass:** _pending — e.g. "split http_req_duration thresholds per
  endpoint tag so a slow create can't be masked by fast reads," or "add a per-iteration think-time
  distribution instead of fixed sleep to better model real users."_
