// Shared k6 helpers: auth, headers, payloads, booking seed.
// Kept in one module so load/stress/soak don't duplicate the request plumbing.
import http from 'k6/http';
import { check } from 'k6';

export const BASE_URL = __ENV.BASE_URL || 'http://localhost:3001';

// POST /auth -> { token }. restful-booker bcrypt-hashes the password on every call,
// which is exactly why /auth becomes the CPU bottleneck under stress.
export function authenticate() {
  const res = http.post(
    `${BASE_URL}/auth`,
    JSON.stringify({
      username: __ENV.BOOKER_USER || 'admin',
      password: __ENV.BOOKER_PASS || 'password123',
    }),
    { headers: { 'Content-Type': 'application/json' }, tags: { name: 'auth' } },
  );
  check(res, {
    'auth 200': (r) => r.status === 200,
    'auth token present': (r) => !!(r.json && r.json('token')),
  });
  return res.status === 200 ? res.json('token') : null;
}

// Mutations (PUT/DELETE) need the token as a cookie; reads/creates don't.
export function jsonHeaders(token) {
  const h = { 'Content-Type': 'application/json', Accept: 'application/json' };
  if (token) h.Cookie = `token=${token}`;
  return h;
}

export function randomBooking() {
  return {
    firstname: `Perf${Math.floor(Math.random() * 1e6)}`,
    lastname: 'Tester',
    totalprice: Math.floor(Math.random() * 1000),
    depositpaid: true,
    bookingdates: { checkin: '2026-01-01', checkout: '2026-01-10' },
    additionalneeds: 'Breakfast',
  };
}

// Seed N real bookings so reads hit 200 (not 404 noise that would inflate http_req_failed).
// Returns the created booking ids.
export function seedBookings(n) {
  const ids = [];
  for (let i = 0; i < n; i++) {
    const res = http.post(`${BASE_URL}/booking`, JSON.stringify(randomBooking()), {
      headers: jsonHeaders(),
      tags: { name: 'seed' },
    });
    if (res.status === 200) ids.push(res.json('bookingid'));
  }
  return ids;
}
