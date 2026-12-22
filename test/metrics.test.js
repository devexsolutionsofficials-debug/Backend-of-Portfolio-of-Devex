import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMetric } from '../src/controllers/metricsController.js';

test('accepts only aggregate interaction names and bounded vital values', () => {
  assert.deepEqual(parseMetric({ name: 'page_view' }), { name: 'page_view', value: null });
  assert.deepEqual(parseMetric({ name: 'CLS', value: 0.08 }), { name: 'CLS', value: 0.08 });
  assert.throws(() => parseMetric({ name: 'page_view', value: 1 }), /do not accept a value/);
  assert.throws(() => parseMetric({ name: 'contact_submit', email: 'person@example.test' }), /Only aggregate/);
  assert.throws(() => parseMetric({ name: 'LCP', value: null }), /must be a number/);
  assert.throws(() => parseMetric({ name: 'INP', value: -1 }), /out of range/);
});
