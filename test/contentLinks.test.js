import test from 'node:test';
import assert from 'node:assert/strict';
import { validateContentLinks } from '../src/helpers/contentLinks.js';

test('accepts project image filenames and trusted public HTTPS image URLs', () => {
  assert.doesNotThrow(() => validateContentLinks({
    projects: [{ image: 'underpure-homepage.webp' }],
    members: [{ image: 'https://res.cloudinary.com/example/image/upload/portrait.jpg' }],
  }));
});

test('rejects traversal paths and unsafe image URLs', () => {
  assert.throws(() => validateContentLinks({ image: '../private/portrait.webp' }), /absolute HTTPS URL/);
  assert.throws(() => validateContentLinks({ image: 'javascript:alert(1)' }), /safe HTTPS URL/);
});
