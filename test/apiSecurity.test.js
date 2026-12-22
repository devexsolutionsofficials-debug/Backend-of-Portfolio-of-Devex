import test from 'node:test';
import assert from 'node:assert/strict';
import { createApiRateLimiter, securityHeaders } from '../src/middleware/apiSecurity.js';

function responseStub() {
  return {
    headers: {}, statusCode: 200, body: null,
    setHeader(name, value) { this.headers[name] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test('sets browser security headers and production HSTS', () => {
  const response = responseStub();
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try { securityHeaders({}, response, () => {}); }
  finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
  assert.equal(response.headers['X-Content-Type-Options'], 'nosniff');
  assert.match(response.headers['Content-Security-Policy'], /frame-ancestors 'none'/);
  assert.match(response.headers['Strict-Transport-Security'], /max-age=/);
});

test('applies a per-client API request ceiling', () => {
  const limit = createApiRateLimiter({ limit: 1, windowMs: 60_000 });
  const request = { ip: `test-${Math.random()}`, socket: {} };
  const first = responseStub();
  let proceeded = false;
  limit(request, first, () => { proceeded = true; });
  assert.equal(proceeded, true);
  const second = responseStub();
  limit(request, second, () => { proceeded = true; });
  assert.equal(second.statusCode, 429);
  assert.ok(second.headers['Retry-After']);
});
