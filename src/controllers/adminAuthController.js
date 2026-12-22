import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { getDatabase } from '../config/database.js';
import { HttpError } from '../helpers/http.js';
import { clientIpHash } from '../helpers/security.js';

const scrypt = promisify(scryptCallback);
const SESSION_MS = 8 * 60 * 60 * 1000;
const COOKIE = 'devex_admin_session';
const hash = (value) => createHash('sha256').update(value).digest('hex');

function cookieValue(req) {
  const raw = req.headers.cookie || '';
  const item = raw.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE}=`));
  return item ? decodeURIComponent(item.slice(COOKIE.length + 1)) : '';
}

function setSessionCookie(res, token) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=28800${secure}`);
}

function clearSessionCookie(res) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=0${secure}`);
}

async function verifyPassword(password) {
  const [salt, expectedHex] = (process.env.ADMIN_PASSWORD_HASH || '').split(':');
  if (!salt || !expectedHex) return false;
  const actual = await scrypt(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export async function login(req, res) {
  const username = typeof req.body?.username === 'string' ? req.body.username : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const ip = clientIpHash(req);
  const db = await getDatabase();
  const attemptCollection = db.collection('admin_login_attempts');
  const attempts = await attemptCollection.findOne({ ip_hash: ip });
  const now = new Date();
  if (attempts?.locked_until && attempts.locked_until > now) {
    throw new HttpError(429, 'Too many failed sign-in attempts. Try again later.');
  }
  const configuredUser = process.env.ADMIN_USERNAME || '';
  const submitted = Buffer.from(username);
  const expected = Buffer.from(configuredUser);
  const usernameMatches = expected.length > 0 && submitted.length === expected.length && timingSafeEqual(submitted, expected);
  if (!usernameMatches || !(await verifyPassword(password))) {
    const previousCount = attempts?.locked_until && attempts.locked_until <= now ? 0 : Number(attempts?.failed_count || 0);
    const count = previousCount + 1;
    const lockedUntil = count >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null;
    await attemptCollection.updateOne({ ip_hash: ip }, {
      $set: { failed_count: lockedUntil ? 5 : count, locked_until: lockedUntil, updated_at: now },
    }, { upsert: true });
    throw new HttpError(401, 'Username or password is incorrect.');
  }
  await attemptCollection.deleteOne({ ip_hash: ip });
  const sessionCollection = db.collection('admin_sessions');
  await sessionCollection.deleteMany({ expires_at: { $lte: now } });
  const token = randomBytes(32).toString('hex');
  const csrfToken = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_MS);
  await sessionCollection.insertOne({ token_hash: hash(token), csrf_token: csrfToken, expires_at: expiresAt, created_at: now });
  setSessionCookie(res, token);
  res.json({ ok: true, authenticated: true, csrfToken, expiresAt });
}

export async function findSession(req) {
  const token = cookieValue(req);
  if (!token) return null;
  const db = await getDatabase();
  return db.collection('admin_sessions').findOne({ token_hash: hash(token), expires_at: { $gt: new Date() } });
}

export async function sessionStatus(req, res) {
  const session = await findSession(req);
  if (!session) return res.json({ ok: true, authenticated: false });
  res.json({ ok: true, authenticated: true, csrfToken: session.csrf_token, expiresAt: session.expires_at });
}

export async function logout(req, res) {
  const token = cookieValue(req);
  if (token) {
    const db = await getDatabase();
    await db.collection('admin_sessions').deleteOne({ token_hash: hash(token) });
  }
  clearSessionCookie(res);
  res.json({ ok: true });
}

export function requireSession(req, _res, next) {
  findSession(req).then((session) => {
    if (!session) return next(new HttpError(401, 'Admin session expired. Sign in again.'));
    req.adminSession = session;
    next();
  }).catch(next);
}

export function requireCsrf(req, _res, next) {
  const actual = Buffer.from(req.get('x-csrf-token') || '');
  const expected = Buffer.from(req.adminSession?.csrf_token || '');
  if (!actual.length || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return next(new HttpError(403, 'Security token is invalid. Refresh the admin session.'));
  }
  next();
}
