import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTrustProxy, validateRuntimeEnvironment } from '../src/config/environment.js';

const productionEnv = {
  NODE_ENV: 'production', ADMIN_TOKEN: 'a'.repeat(48), ADMIN_USERNAME: 'private-user',
  ADMIN_PASSWORD_HASH: `${'a'.repeat(32)}:${'b'.repeat(128)}`,
  MONGODB_URI: 'mongodb+srv://db.example.test/devex', SITE_URL: 'https://devex.example.test',
  SMTP_HOST: 'smtp.example.test', SMTP_PORT: '587', SMTP_USER: 'mail@example.test',
  SMTP_PASS: 'app-secret', CONTACT_TO_EMAIL: 'mail@example.test',
};

test('development mode does not require production secrets', () => {
  assert.doesNotThrow(() => validateRuntimeEnvironment({ NODE_ENV: 'development' }));
});

test('trust proxy only accepts explicit trusted hop or proxy configuration', () => {
  assert.equal(parseTrustProxy('false'), false);
  assert.equal(parseTrustProxy('2'), 2);
  assert.deepEqual(parseTrustProxy('10.0.0.1, 10.0.0.2'), ['10.0.0.1', '10.0.0.2']);
  assert.throws(() => parseTrustProxy('true'), /unsafe/);
  assert.throws(() => validateRuntimeEnvironment({ NODE_ENV: 'development', TRUST_PROXY: 'true' }), /unsafe/);
});

test('rejects out-of-range resource settings', () => {
  assert.throws(() => validateRuntimeEnvironment({ API_RATE_LIMIT_MAX: '-1' }), /API_RATE_LIMIT_MAX/);
  assert.throws(() => validateRuntimeEnvironment({ MAX_MEDIA_SIZE_MB: '101' }), /MAX_MEDIA_SIZE_MB/);
  assert.throws(() => validateRuntimeEnvironment({ MAX_CONCURRENT_MEDIA_UPLOADS: '0' }), /MAX_CONCURRENT_MEDIA_UPLOADS/);
});

test('production mode rejects missing settings and weak secrets', () => {
  assert.throws(() => validateRuntimeEnvironment({ NODE_ENV: 'production' }), /Missing production settings/);
  assert.throws(() => validateRuntimeEnvironment({ ...productionEnv, ADMIN_TOKEN: 'change_me' }), /unique random secret/);
});

test('production accepts complete settings and rejects non-HTTPS site origins', () => {
  assert.doesNotThrow(() => validateRuntimeEnvironment(productionEnv));
  assert.throws(() => validateRuntimeEnvironment({ ...productionEnv, SITE_URL: 'http://devex.example.test' }), /HTTPS origin/);
});
