// SOAK test — sustained moderate load to expose slow degradation.
// Pattern: constant 10 VUs for 20 minutes.
//
// Hypothesis: restful-booker keeps bookings in an in-memory store that only grows.
// Over 20 minutes of continuous creates, that store accumulates, so POST /booking
// latency should DRIFT UPWARD even though VU count is flat. The custom Trend
// `booking_create_duration` isolates create latency so the drift is visible
// independent of read/update timings.
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend } from 'k6/metrics';
import { budget } from '../config/budget.js';
import { BASE_URL, authenticate, jsonHeaders, randomBooking, seedBookings } from './common.js';
import { htmlReport } from 'https://raw.githubusercontent.com/benc-uk/k6-reporter/main/dist/bundle.js';
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.0.1/index.js';

const bookingCreateDuration = new Trend('booking_create_duration', true);
const DURATION = __ENV.SOAK_DURATION || '20m';
const VUS = Number(__ENV.SOAK_VUS || 10);

export const options = {
  scenarios: {
    soak: {
      executor: 'constant-vus',
      vus: VUS,
      duration: DURATION,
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
  const id = data.ids[Math.floor(Math.random() * data.ids.length)];
  http.get(`${BASE_URL}/booking/${id}`, {
    headers: { Accept: 'application/json' },
    tags: { name: 'read' },
  });

  const create = http.post(`${BASE_URL}/booking`, JSON.stringify(randomBooking()), {
    headers: jsonHeaders(),
    tags: { name: 'create' },
  });
  bookingCreateDuration.add(create.timings.duration); // <-- the drift signal
  check(create, { 'create 200': (r) => r.status === 200 });

  sleep(1);
}

export function handleSummary(data) {
  return {
    'reports/soak-summary.html': htmlReport(data),
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
  };
}
