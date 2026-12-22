export class HttpError extends Error {
  constructor(status, message, fields) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export function sendError(res, status, error, fields) {
  res.status(status).json({ ok: false, error, ...(fields ? { fields } : {}) });
}

export function requireJsonObject(req, _res, next) {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return next(new HttpError(400, 'Invalid JSON payload.'));
  }
  next();
}
