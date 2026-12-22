import { HttpError } from './http.js';

const LINK_KEYS = /(?:url|linkedin|github|facebook)$/i;
const PHONE_KEYS = /phonehref$/i;
const IMAGE_KEYS = /^(image|src)$/i;
const EMAIL_KEYS = /^contactemail$/i;
const LOCAL_IMAGE_FILE = /^[a-z\d][a-z\d._-]*\.(?:webp|png|jpe?g|gif|avif)$/i;
const LOCAL_ASSET_PATH = /^\/assets\/[a-z\d][a-z\d._/-]*\.(?:webp|png|jpe?g|gif|avif)$/i;

function checkLink(key, value) {
  if (typeof value !== 'string' || !value.trim()) return;
  if (/contactemail/i.test(key) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) {
    throw new HttpError(422, 'contactEmail must be a valid email address.');
  }
  if (EMAIL_KEYS.test(key)) return;
  if (IMAGE_KEYS.test(key) && (LOCAL_IMAGE_FILE.test(value.trim())
    || (LOCAL_ASSET_PATH.test(value.trim()) && !value.includes('..')))) return;
  if (PHONE_KEYS.test(key)) {
    if (!/^tel:\+?[\d().\s-]{5,30}$/i.test(value.trim())) throw new HttpError(422, `${key} must be a valid telephone link.`);
    return;
  }
  let url;
  try { url = new URL(value); } catch { throw new HttpError(422, `${key} must be an absolute HTTPS URL.`); }
  if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) {
    throw new HttpError(422, `${key} must be a safe HTTPS URL.`);
  }
}

export function validateContentLinks(content) {
  const visit = (value) => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!value || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value)) {
      if (LINK_KEYS.test(key) || PHONE_KEYS.test(key) || IMAGE_KEYS.test(key) || EMAIL_KEYS.test(key)) checkLink(key, child);
      else visit(child);
    }
  };
  visit(content);
}
