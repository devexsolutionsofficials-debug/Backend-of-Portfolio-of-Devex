import { getDatabase } from '../config/database.js';
import { HttpError } from '../helpers/http.js';

const INTERACTION_EVENTS = new Set([
  'page_view', 'work_filter', 'work_search', 'project_open', 'project_contact',
  'contact_start', 'contact_submit', 'review_submit',
]);
const VITAL_EVENTS = new Set(['LCP', 'INP', 'CLS']);
const RETENTION_DAYS = 30;

export function parseMetric(input) {
  const allowedKeys = new Set(['name', 'value']);
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).some((key) => !allowedKeys.has(key))) {
    throw new HttpError(422, 'Only aggregate metric values are accepted.');
  }
  const name = typeof input?.name === 'string' ? input.name.trim() : '';
  if (INTERACTION_EVENTS.has(name)) {
    if ('value' in input) throw new HttpError(422, 'Interaction metrics do not accept a value.');
    return { name, value: null };
  }
  if (!VITAL_EVENTS.has(name)) throw new HttpError(422, 'Unsupported measurement.');
  if (typeof input.value !== 'number') throw new HttpError(422, 'Measurement value must be a number.');
  const value = input.value;
  if (!Number.isFinite(value) || value < 0 || value > 120_000) throw new HttpError(422, 'Measurement value is out of range.');
  return { name, value };
}

export async function recordMetric(req, res) {
  const metric = parseMetric(req.body);
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const expiresAt = new Date(now.getTime() + RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const increments = metric.value === null
    ? { count: 1 }
    : { count: 1, value_sum: metric.value, value_max: metric.value };
  const collection = (await getDatabase()).collection('portfolio_metrics');
  try {
    await collection.updateOne(
    { name: metric.name, day },
    { $inc: increments, $set: { updated_at: now }, $setOnInsert: { name: metric.name, day, expires_at: expiresAt } },
    { upsert: true },
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
    await collection.updateOne({ name: metric.name, day }, { $inc: increments, $set: { updated_at: now } });
  }
  res.status(202).json({ ok: true });
}

export async function getAdminMetrics(_req, res) {
  const since = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const rows = await (await getDatabase()).collection('portfolio_metrics').find({ day: { $gte: since } })
    .sort({ day: -1, name: 1 }).toArray();
  const totals = new Map();
  rows.forEach((row) => {
    const current = totals.get(row.name) || { name: row.name, count: 0, valueSum: 0, valueMax: 0 };
    current.count += row.count || 0;
    current.valueSum += row.value_sum || 0;
    current.valueMax = Math.max(current.valueMax, row.value_max || 0);
    totals.set(row.name, current);
  });
  res.setHeader('Cache-Control', 'private, no-store');
  res.json({ ok: true, days: RETENTION_DAYS, metrics: [...totals.values()].map((item) => ({
    name: item.name, count: item.count,
    ...(VITAL_EVENTS.has(item.name) ? { average: item.count ? item.valueSum / item.count : 0, max: item.valueMax } : {}),
  })) });
}
