// Small helpers shared by the test and demonstration scripts.
import { io } from 'socket.io-client';
import { env } from '../src/config/env.js';

export const BASE = process.env.BASE_URL ?? `http://127.0.0.1:${env.port}`;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function api(method, path, { token, body, raw, headers = {} } = {}) {
  const started = Date.now();
  const res = await fetch(BASE + (path.startsWith('/health') ? path : `/api/v1${path}`), {
    method,
    headers: {
      ...(token && { authorization: `Bearer ${token}` }),
      ...((body !== undefined || raw !== undefined) && { 'content-type': 'application/json' }),
      ...headers,
    },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null, ms: Date.now() - started };
}

/** Logs in a seeded user; waits if the login rate limit is currently exhausted. */
export async function login(slug, who, password = env.seedPassword) {
  for (;;) {
    const res = await api('POST', '/auth/login', { body: { tenantSlug: slug, email: `${who}@${slug}.test`, password } });
    if (res.status === 429) {
      const wait = Number(res.headers.get('retry-after'));
      console.log(`  (login rate limit reached for ${who}@${slug}.test, waiting ${wait}s)`);
      await sleep(wait * 1000 + 500);
      continue;
    }
    if (res.status !== 200) throw new Error(`login failed for ${who}@${slug}.test: ${res.status} ${JSON.stringify(res.body)}`);
    const { user, tokens } = res.body.data;
    return { ...user, token: tokens.accessToken, refreshToken: tokens.refreshToken };
  }
}

/** Opens a socket and records every event it receives. */
export function connectSocket(token, options = {}) {
  return new Promise((resolve, reject) => {
    const socket = io(BASE, { auth: { token }, transports: ['websocket'], forceNew: true, ...options });
    socket.received = [];
    socket.onAny((event, data) => socket.received.push({ event, data, at: Date.now() }));
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', (err) => {
      socket.close();
      reject(err);
    });
  });
}

export const emit = (socket, event, data) => socket.timeout(5000).emitWithAck(event, data);

export async function waitFor(check, ms = 10000, step = 100) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value || Date.now() > end) return value;
    await sleep(step);
  }
}

export function createReporter(title) {
  let passed = 0;
  let failed = 0;
  console.log(`\n=== ${title} ===`);
  return {
    section: (name) => console.log(`\n--- ${name}`),
    check(name, ok, detail = '') {
      if (ok) passed += 1;
      else failed += 1;
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  [${detail}]` : ''}`);
    },
    finish() {
      console.log(`\n${passed} passed, ${failed} failed`);
      process.exitCode = failed ? 1 : 0;
    },
  };
}
