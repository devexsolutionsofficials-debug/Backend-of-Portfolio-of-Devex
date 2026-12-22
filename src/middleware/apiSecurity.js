import { createHmac, randomBytes } from 'node:crypto';

const rateSecret = process.env.ADMIN_TOKEN || randomBytes(32).toString('hex');
function clientKey(req) {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  return createHmac('sha256', rateSecret).update(ip).digest('hex');
}

export function securityHeaders(_req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  if (process.env.NODE_ENV === 'production') res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  next();
}

export function createApiRateLimiter({ limit = 180, windowMs = 60_000 } = {}) {
  const buckets = new Map();
  let lastCleanup = 0;
  return (req, res, next) => {
    const now = Date.now();
    const key = clientKey(req);
    const bucket = buckets.get(key);
    const current = !bucket || bucket.resetAt <= now ? { count: 0, resetAt: now + windowMs } : bucket;
    current.count += 1;
    if (!bucket && buckets.size >= 10_000) {
      if (now - lastCleanup > 30_000) {
        lastCleanup = now;
        for (const [entry, value] of buckets) if (value.resetAt <= now) buckets.delete(entry);
      }
      if (buckets.size >= 10_000) return res.status(503).json({ ok: false, error: 'Request capacity is temporarily full. Try again shortly.' });
    }
    buckets.set(key, current);
    res.setHeader('RateLimit-Limit', String(limit));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, limit - current.count)));
    if (current.count > limit) {
      res.setHeader('Retry-After', String(Math.ceil((current.resetAt - now) / 1000)));
      return res.status(429).json({ ok: false, error: 'Too many requests. Please try again shortly.' });
    }
    next();
  };
}

export function createUploadConcurrencyLimit(maxConcurrent = 1) {
  let active = 0;
  return (_req, res, next) => {
    if (active >= maxConcurrent) return res.status(429).json({ ok: false, error: 'Another media upload is in progress. Try again shortly.' });
    active += 1;
    let released = false;
    const release = () => { if (!released) { released = true; active -= 1; } };
    res.once('finish', release);
    res.once('close', release);
    next();
  };
}
