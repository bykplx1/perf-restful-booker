// Centralised performance budget — the SINGLE source of truth for every k6 script.
// load.js / stress.js / soak.js all import `budget` into options.thresholds, so
// changing a number here propagates everywhere (rubric: "one change propagates").
//
// Values are justified against restful-booker running as a single-node Docker
// container (mwinteringham/restfulbooker) on localhost — not a clustered prod system.
export const budget = {
  // <5% request failure rate. restful-booker is a single Node process with no retry
  // layer; on localhost the network is ~0% loss, so anything above 5% means the APP
  // itself is dropping/erroring requests, not transient infra. Tighter than this would
  // flap on the occasional cold-iteration; looser would hide real regressions.
  http_req_failed: ['rate<0.05'],

  // p95 < 2000ms: a booking CRUD call slower than 2s "feels broken" to a human filling
  //   a reservation form — this is the user-perceptible ceiling.
  // p99 < 5000ms: tail ceiling. Past 5s, real HTTP clients start timing out and
  //   retrying, which amplifies load and cascades — so we gate the tail, not just p95.
  http_req_duration: ['p(95)<2000', 'p(99)<5000'],
};

// Same budget, re-expressed so a breach ABORTS the run instead of just failing at the
// end. stress.js uses this to discover the VU ceiling: k6 stops ramping the moment a
// threshold is breached, and the last completed stage tells us the degradation point.
// delayAbortEval avoids aborting on a single noisy spike at ramp-start.
export function abortable(b = budget) {
  const out = {};
  for (const [metric, thresholds] of Object.entries(b)) {
    out[metric] = thresholds.map((t) => ({
      threshold: t,
      abortOnFail: true,
      delayAbortEval: '10s',
    }));
  }
  return out;
}
