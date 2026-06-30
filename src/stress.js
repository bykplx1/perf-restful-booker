// STRESS test — push past nominal to find the breaking point.
// Pattern: ramp 0 -> 3x baseline (60 VUs), holding briefly at each step, until a
// budget threshold breaches. `abortable(budget)` aborts the run on first breach, so
// the last completed stage = the degradation VU count.
//
// Hypothesis: /auth is the bottleneck. restful-booker bcrypt-hashes the password on
// every POST /auth, so re-authenticating each iteration saturates CPU first — surfacing
// as p95/p99 latency breach and/or 401s on mutations. We count 401s explicitly.
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';
import { budget, abortable } from '../config/budget.js';
import { BASE_URL, authenticate, jsonHeaders, randomBooking, seedBookings } from './common.js';
import { htmlReport } from 'https://raw.githubusercontent.com/benc-uk/k6-reporter/main/dist/bundle.js';
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.0.1/index.js';

const authFailures = new Counter('auth_failures'); // 401s observed on mutations
const PEAK_VUS = Number(__ENV.STRESS_VUS || 60); // 3x the 20-VU baseline

export const options = {
  scenarios: {
    stress: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '2m', target: 20 },
        { duration: '2m', target: 40 },
        { duration: '2m', target: PEAK_VUS },
        { duration: '3m', target: PEAK_VUS },
        { duration: '1m', target: 0 },
      ],
    },
  },
  thresholds: abortable(budget), // breach -> abort -> last stage reveals the ceiling
};

export function setup() {
  const ids = seedBookings(10);
  return { ids };
}

export default function (data) {
  // Re-authenticate every iteration ON PURPOSE — this is what stresses token issuance.
  const token = authenticate();

  const id = data.ids[Math.floor(Math.random() * data.ids.length)];
  http.get(`${BASE_URL}/booking/${id}`, {
    headers: { Accept: 'application/json' },
    tags: { name: 'read' },
  });

  const create = http.post(`${BASE_URL}/booking`, JSON.stringify(randomBooking()), {
    headers: jsonHeaders(),
    tags: { name: 'create' },
  });
  const newId = create.status === 200 ? create.json('bookingid') : null;

  if (newId) {
    const upd = http.put(`${BASE_URL}/booking/${newId}`, JSON.stringify(randomBooking()), {
      headers: jsonHeaders(token),
      tags: { name: 'update' },
    });
    if (upd.status === 401) authFailures.add(1);
    check(upd, { 'update not 401': (r) => r.status !== 401 });
  }

  sleep(0.5);
}

export function handleSummary(data) {
  return {
    'reports/stress-summary.html': htmlReport(data),
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
  };
}
