import { ObjectId } from 'mongodb';
import { getDatabase } from '../config/database.js';
import { escapeHtml, sendEmail } from '../helpers/mailer.js';
import { enforceRateLimit, clientIpHash, honeypotFilled } from '../helpers/security.js';
import { HttpError } from '../helpers/http.js';
import { validateReview } from '../helpers/validation.js';

function parseId(value) {
  if (!/^[a-f\d]{24}$/i.test(value)) throw new HttpError(404, 'Review not found.');
  return new ObjectId(value);
}

function publicReview(document) {
  const { _id, ...fields } = document;
  return { ...fields, id: _id.toString() };
}

export async function listApproved(_req, res) {
  const db = await getDatabase();
  const rows = await db.collection('reviews').find({ status: 'approved' }, {
    projection: { email: 0, ip_hash: 0 },
  }).sort({ created_at: -1, _id: -1 }).toArray();
  res.json({ ok: true, reviews: rows.map(publicReview) });
}

export async function submitReview(req, res) {
  if (honeypotFilled(req)) throw new HttpError(422, 'Unable to submit this review. Please review the form and try again.');
  const data = validateReview(req.body);
  const ipHash = clientIpHash(req);
  await enforceRateLimit('reviews', ipHash, 3);
  const db = await getDatabase();
  const result = await db.collection('reviews').insertOne({
    ...data, status: 'pending', ip_hash: ipHash, created_at: new Date(),
  });

  const esc = escapeHtml;
  const notified = await sendEmail({
    to: process.env.CONTACT_TO_EMAIL || 'devexsolutionsofficials@gmail.com',
    subject: `New pending client review from ${data.name}`,
    replyTo: data.email,
    text: `A new client review is awaiting moderation.\n\nName: ${data.name}\nEmail: ${data.email}\nProject: ${data.project || 'Not specified'}\nRating: ${data.rating} / 5\n\n${data.message}`,
    html: `<p>A new client review is awaiting moderation.</p><p><strong>Name:</strong> ${esc(data.name)}<br><strong>Email:</strong> ${esc(data.email)}<br><strong>Rating:</strong> ${data.rating} / 5</p><p>${esc(data.message).replace(/\n/g, '<br>')}</p>`,
  });
  if (!notified) throw new HttpError(502, 'Your review was saved for approval, but the admin email notification could not be sent.');
  res.status(201).json({ ok: true, message: 'Thanks. Your review will appear after approval.', id: result.insertedId.toString() });
}

export async function adminList(req, res) {
  const status = String(req.query.status || 'pending').trim().toLowerCase();
  if (!['pending', 'approved', 'rejected', 'all'].includes(status)) throw new HttpError(422, 'Invalid status filter.');
  const db = await getDatabase();
  const filter = status === 'all' ? {} : { status };
  const reviews = await db.collection('reviews').find(filter).sort({ created_at: -1, _id: -1 }).toArray();
  if (status === 'all') {
    const order = { pending: 0, approved: 1, rejected: 2 };
    reviews.sort((a, b) => order[a.status] - order[b.status] || b.created_at - a.created_at);
  }
  res.json({ ok: true, reviews: reviews.map(publicReview) });
}

export async function updateReviewStatus(req, res) {
  const status = typeof req.body?.status === 'string' ? req.body.status.trim().toLowerCase() : '';
  if (!['approved', 'rejected', 'pending'].includes(status)) throw new HttpError(422, 'Invalid review status.');
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (status === 'rejected' && (reason.length < 3 || reason.length > 1000)) {
    throw new HttpError(422, 'Add a rejection reason between 3 and 1000 characters.', { reason: 'Rejection reason is required.' });
  }
  const db = await getDatabase();
  const id = parseId(req.params.id);
  const review = await db.collection('reviews').findOne({ _id: id });
  if (!review) throw new HttpError(404, 'Review not found.');

  if (status === 'approved' || status === 'rejected') {
    const approved = status === 'approved';
    const subject = approved ? 'Thank you — your review is now live' : 'An update about your Devex Solutions review';
    const text = approved
      ? `Hi ${review.name},\n\nThank you for sharing your experience with Devex Solutions. Your review has been approved and is now visible on our website. We appreciate your feedback.\n\nDevex Solutions`
      : `Hi ${review.name},\n\nThank you for sending us your review. We are unable to publish it at this time for the following reason:\n\n${reason}\n\nYou are welcome to submit an updated review.\n\nDevex Solutions`;
    const html = approved
      ? `<p>Hi ${escapeHtml(review.name)},</p><p>Thank you for sharing your experience with Devex Solutions. Your review has been approved and is now visible on our website. We appreciate your feedback.</p><p>Devex Solutions</p>`
      : `<p>Hi ${escapeHtml(review.name)},</p><p>Thank you for sending us your review. We are unable to publish it at this time for the following reason:</p><p>${escapeHtml(reason).replace(/\n/g, '<br>')}</p><p>You are welcome to submit an updated review.</p><p>Devex Solutions</p>`;
    const sent = await sendEmail({ to: review.email, replyTo: process.env.CONTACT_TO_EMAIL || process.env.SMTP_USER, subject, text, html });
    if (!sent) throw new HttpError(502, 'Status was not changed because the customer email could not be sent. Check SMTP settings and try again.');
  }

  const changes = { status, moderated_at: new Date() };
  if (status === 'rejected') changes.rejection_reason = reason;
  const update = { $set: changes };
  if (status !== 'rejected') update.$unset = { rejection_reason: '' };
  await db.collection('reviews').updateOne({ _id: id }, update);
  res.json({ ok: true, id: id.toString(), status });
}

export async function deleteReview(req, res) {
  const id = parseId(req.params.id);
  const db = await getDatabase();
  const result = await db.collection('reviews').deleteOne({ _id: id });
  if (!result.deletedCount) throw new HttpError(404, 'Review not found.');
  res.json({ ok: true, id: id.toString() });
}
