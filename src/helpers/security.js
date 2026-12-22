import { createHmac, randomBytes } from 'node:crypto';
import { getDatabase } from '../config/database.js';
import { HttpError } from './http.js';

const localHashSecret = randomBytes(32).toString('hex');

export function clientIpHash(req) {
  const ip = req.ip || req.socket.remoteAddress || '0.0.0.0';
  return createHmac('sha256', process.env.ADMIN_TOKEN || localHashSecret).update(ip).digest('hex');
}

export async function enforceRateLimit(collectionName, ipHash, limit) {
  const db = await getDatabase();
  const since = new Date(Date.now() - 60 * 60 * 1000);
  const count = await db.collection(collectionName).countDocuments({ ip_hash: ipHash, created_at: { $gte: since } });
  if (count >= limit) {
    const message = collectionName === 'contacts'
      ? 'Too many messages sent recently. Please try again later or message us on WhatsApp.'
      : 'Too many review submissions. Please try again later.';
    throw new HttpError(429, message);
  }
}

export function honeypotFilled(req) {
  return ['company_website_confirm', 'website'].some((field) =>
    typeof req.body?.[field] === 'string' && req.body[field].trim() !== ''
  );
}
