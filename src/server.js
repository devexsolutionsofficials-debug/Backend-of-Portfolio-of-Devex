import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import { adminListContacts, markContactRead, replyToContact, submitContact } from './controllers/contactController.js';
import { adminList, deleteReview, listApproved, submitReview, updateReviewStatus } from './controllers/reviewController.js';
import { HttpError } from './helpers/http.js';
import { requireCsrf, requireSession, login, logout, sessionStatus } from './controllers/adminAuthController.js';
import { getAdminContent, getPublicContent, publishContentDraft, restoreContentRevision, saveContentDraft } from './controllers/contentController.js';
import { asyncRoute } from './helpers/asyncRoute.js';
import { uploadMedia } from './controllers/mediaController.js';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDatabase, initializeDatabase } from './config/database.js';
import { isCloudinaryConfigured, isEmailConfigured, parseTrustProxy, validateRuntimeEnvironment } from './config/environment.js';
import { createApiRateLimiter, createUploadConcurrencyLimit, securityHeaders } from './middleware/apiSecurity.js';
import { getAdminMetrics, recordMetric } from './controllers/metricsController.js';

const app = express();
const port = Number(process.env.PORT || 8000);
const allowedOrigin = (process.env.SITE_URL || 'http://localhost:5173').replace(/\/+$/, '');
const vercelOriginPattern = /^https:\/\/[a-z0-9-]+(?:-[a-z0-9-]+)*\.vercel\.app$/i;
const uploadDirectory = join(dirname(fileURLToPath(import.meta.url)), '../uploads');
const apiRateLimit = createApiRateLimiter({ limit: Number(process.env.API_RATE_LIMIT_MAX) || 180 });
const uploadConcurrencyLimit = createUploadConcurrencyLimit(Number(process.env.MAX_CONCURRENT_MEDIA_UPLOADS) || 1);

app.set('trust proxy', parseTrustProxy(process.env.TRUST_PROXY));
app.disable('x-powered-by');
app.use(securityHeaders);
app.use(cors({
  origin(origin, callback) {
    const normalizedOrigin = origin?.replace(/\/+$/, '');
    if (!origin || normalizedOrigin === allowedOrigin || vercelOriginPattern.test(normalizedOrigin || '')) return callback(null, true);
    return callback(new HttpError(403, 'Origin not allowed.'));
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'X-Project-Slug'],
}));
app.use(express.json({ limit: '128kb', strict: true }));
app.use('/api', apiRateLimit);
app.use('/media', express.static(uploadDirectory, { dotfiles: 'deny', index: false }));

app.get('/api/health', asyncRoute(async (_req, res) => {
  const db = await getDatabase();
  await db.command({ ping: 1 });
  res.json({
    ok: true,
    service: 'devex-api',
    database: 'connected',
    email: isEmailConfigured() ? 'configured' : 'not_configured',
    media: isCloudinaryConfigured() ? 'configured' : 'not_configured',
  });
}));
app.get('/api/reviews', asyncRoute(listApproved));
app.post('/api/reviews', asyncRoute(submitReview));
app.get('/api/content', asyncRoute(getPublicContent));
app.post('/api/metrics', asyncRoute(recordMetric));
app.post('/api/admin/auth/login', asyncRoute(login));
app.get('/api/admin/auth/session', asyncRoute(sessionStatus));
app.post('/api/admin/auth/logout', requireSession, requireCsrf, asyncRoute(logout));
app.post('/api/admin/media', requireSession, requireCsrf,
  uploadConcurrencyLimit,
  express.raw({ type: ['image/*', 'video/*', 'application/octet-stream'], limit: `${process.env.MAX_MEDIA_SIZE_MB || process.env.MAX_VIDEO_SIZE_MB || 100}mb` }),
  asyncRoute(uploadMedia));
app.get('/api/admin/content', requireSession, asyncRoute(getAdminContent));
app.get('/api/admin/metrics', requireSession, asyncRoute(getAdminMetrics));
app.put('/api/admin/content/draft', requireSession, requireCsrf, asyncRoute(saveContentDraft));
app.post('/api/admin/content/publish', requireSession, requireCsrf, asyncRoute(publishContentDraft));
app.post('/api/admin/content/revisions/:id/restore', requireSession, requireCsrf, asyncRoute(restoreContentRevision));
app.get('/api/admin/reviews', requireSession, asyncRoute(adminList));
app.patch('/api/admin/reviews/:id', requireSession, requireCsrf, asyncRoute(updateReviewStatus));
app.delete('/api/admin/reviews/:id', requireSession, requireCsrf, asyncRoute(deleteReview));
app.get('/api/admin/contacts', requireSession, asyncRoute(adminListContacts));
app.patch('/api/admin/contacts/:id/read', requireSession, requireCsrf, asyncRoute(markContactRead));
app.post('/api/admin/contacts/:id/reply', requireSession, requireCsrf, asyncRoute(replyToContact));
app.post('/api/contact', asyncRoute(submitContact));

app.use('/api', (_req, res) => res.status(404).json({ ok: false, error: 'Not found' }));
app.use((error, _req, res, _next) => {
  if (error.name === 'MongoServerSelectionError' || ['ECONNREFUSED', 'ENOTFOUND'].includes(error.code)) {
    console.error('MongoDB unavailable:', error.message);
    return res.status(503).json({
      ok: false,
      error: 'Database unavailable. Start MongoDB and check MONGODB_URI.',
    });
  }
  if (error.status === 413 || error.type === 'entity.too.large') {
    return res.status(413).json({ ok: false, error: 'Request exceeds the allowed size.' });
  }
  if (error instanceof SyntaxError && 'body' in error) {
    return res.status(400).json({ ok: false, error: 'Invalid JSON payload.' });
  }
  if (error instanceof HttpError) {
    return res.status(error.status).json({ ok: false, error: error.message, ...(error.fields ? { fields: error.fields } : {}) });
  }
  console.error('API error:', error);
  res.status(500).json({ ok: false, error: 'Unable to process your request right now.' });
});

async function startServer() {
  validateRuntimeEnvironment();
  await initializeDatabase();
  app.listen(port, () => console.log(`Devex API listening on http://localhost:${port} (MongoDB connected)`));
}

export default app;

if (process.env.VERCEL) {
  await initializeDatabase();
} else {
  startServer().catch((error) => {
    console.error('API startup failed:', error.message);
    process.exitCode = 1;
  });
}
