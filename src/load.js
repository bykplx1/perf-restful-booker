// LOAD test — nominal traffic baseline.
// Pattern: ramp 0->20 VUs over 3m, hold 20 VUs for 5m, ramp down 1m.
// Goal: establish the p50/p95/p99 + error-rate baseline the budget is calibrated against.
import http from 'k6/http';
import { check, sleep } from 'k6';
import { budget } from '../config/budget.js';
import { BASE_URL, authenticate, jsonHeaders, randomBooking, seedBookings } from './common.js';
import { htmlReport } from 'https://raw.githubusercontent.com/benc-uk/k6-reporter/main/dist/bundle.js';
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.0.1/index.js';

// Durations are env-overridable so CI can run a shorter smoke without editing the script.
// Defaults are the spec's full profile (3m / 5m / 1m).
const RAMP_UP = __ENV.LOAD_RAMP_UP || '3m';
const HOLD = __ENV.LOAD_HOLD || '5m';
const RAMP_DOWN = __ENV.LOAD_RAMP_DOWN || '1m';
const PEAK_VUS = Number(__ENV.LOAD_VUS || 20);

export const options = {
  scenarios: {
    load: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: RAMP_UP, target: PEAK_VUS },
        { duration: HOLD, target: PEAK_VUS },
        { duration: RAMP_DOWN, target: 0 },
      ],
    },
  },
  thresholds: budget,
};

export function setup() {
  const token = authenticate();
  const ids = seedBookings(10);
  return { token, ids };
}

export default function (data) {
  const ids = data.ids;

  // READ — GET /booking/:id against a seeded id (always 200).
  const id = ids[Math.floor(Math.random() * ids.length)];
  const read = http.get(`${BASE_URL}/booking/${id}`, {
    headers: { Accept: 'application/json' },
    tags: { name: 'read' },
  });
  check(read, { 'read 200': (r) => r.status === 200 });

  // CREATE — POST /booking.
  const create = http.post(`${BASE_URL}/booking`, JSON.stringify(randomBooking()), {
    headers: jsonHeaders(),
    tags: { name: 'create' },
  });
  check(create, { 'create 200': (r) => r.status === 200 });
  const newId = create.status === 200 ? create.json('bookingid') : null;

  // UPDATE — PUT /booking/:id on the booking we just created (needs token cookie).
  if (newId) {
    const upd = http.put(`${BASE_URL}/booking/${newId}`, JSON.stringify(randomBooking()), {
      headers: jsonHeaders(data.token),
      tags: { name: 'update' },
    });
    check(upd, { 'update 200': (r) => r.status === 200 });
  }

  sleep(1);
}

export function handleSummary(data) {
  return {
    'reports/load-summary.html': htmlReport(data),
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
  };
}
