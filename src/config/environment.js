const REQUIRED_PRODUCTION_VALUES = [
  'ADMIN_TOKEN', 'ADMIN_USERNAME', 'ADMIN_PASSWORD_HASH', 'MONGODB_URI', 'SITE_URL',
  'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'CONTACT_TO_EMAIL',
];

export function validateRuntimeEnvironment(env = process.env) {
  parseTrustProxy(env.TRUST_PROXY);
  validateIntegerSetting(env.PORT, 'PORT', 1, 65535);
  validateIntegerSetting(env.API_RATE_LIMIT_MAX, 'API_RATE_LIMIT_MAX', 1, 10000);
  validateIntegerSetting(env.MAX_MEDIA_SIZE_MB, 'MAX_MEDIA_SIZE_MB', 1, 100);
  validateIntegerSetting(env.MAX_CONCURRENT_MEDIA_UPLOADS, 'MAX_CONCURRENT_MEDIA_UPLOADS', 1, 4);
  if (env.NODE_ENV !== 'production') return;
  const missing = REQUIRED_PRODUCTION_VALUES.filter((key) => !String(env[key] || '').trim());
  if (missing.length) throw new Error(`Missing production settings: ${missing.join(', ')}`);

  const token = env.ADMIN_TOKEN;
  if (token.length < 32 || /change_me|devex-rate-limit|example/i.test(token)) {
    throw new Error('ADMIN_TOKEN must be a unique random secret of at least 32 characters.');
  }
  if (!/^[a-f\d]{32}:[a-f\d]{128}$/i.test(env.ADMIN_PASSWORD_HASH)) {
    throw new Error('ADMIN_PASSWORD_HASH must use the generated 32-hex salt and 128-hex digest format.');
  }
  let site;
  try { site = new URL(env.SITE_URL); } catch { throw new Error('SITE_URL must be a valid HTTPS origin.'); }
  if (site.protocol !== 'https:' || site.origin !== env.SITE_URL.replace(/\/$/, '')) {
    throw new Error('SITE_URL must be a valid HTTPS origin without a path.');
  }
  if (!/^mongodb(?:\+srv)?:\/\//.test(env.MONGODB_URI)) throw new Error('MONGODB_URI must use MongoDB protocol.');
  if (!Number.isInteger(Number(env.SMTP_PORT)) || Number(env.SMTP_PORT) < 1 || Number(env.SMTP_PORT) > 65535) {
    throw new Error('SMTP_PORT must be a valid port number.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.CONTACT_TO_EMAIL)) throw new Error('CONTACT_TO_EMAIL must be a valid email address.');
}

function validateIntegerSetting(value, name, min, max) {
  if (value === undefined || value === '') return;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${name} must be a whole number from ${min} to ${max}.`);
  }
}

export function parseTrustProxy(value) {
  const setting = String(value || '').trim();
  if (!setting || setting.toLowerCase() === 'false') return false;
  if (setting.toLowerCase() === 'true') {
    throw new Error('TRUST_PROXY=true is unsafe; configure a trusted proxy hop count or subnet.');
  }
  if (/^\d+$/.test(setting)) return Number(setting);
  const proxies = setting.split(',').map((entry) => entry.trim()).filter(Boolean);
  if (!proxies.length || proxies.some((entry) => /[;\s]/.test(entry))) {
    throw new Error('TRUST_PROXY must be false, a hop count, or a comma-separated trusted proxy list.');
  }
  return proxies;
}

export function isEmailConfigured(env = process.env) {
  return Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS && env.CONTACT_TO_EMAIL);
}

export function isCloudinaryConfigured(env = process.env) {
  return Boolean(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET);
}

