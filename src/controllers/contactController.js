import { getDatabase } from '../config/database.js';
import { escapeHtml, sendEmail } from '../helpers/mailer.js';
import { enforceRateLimit, clientIpHash, honeypotFilled } from '../helpers/security.js';
import { validateContact } from '../helpers/validation.js';
import { ObjectId } from 'mongodb';
import { HttpError } from '../helpers/http.js';

const successMessage = 'Thanks for reaching out. We have received your message and will reply soon.';

export async function submitContact(req, res) {
  if (honeypotFilled(req)) throw new HttpError(422, 'Unable to submit this message. Please review the form and try again.');
  const db = await getDatabase();
  const contentDoc = await db.collection('site_content').findOne({ content_key: 'portfolio' }, { projection: { 'content_json.contactServices': 1 } });
  const configuredServices = contentDoc?.content_json?.contactServices;
  const data = validateContact(req.body, Array.isArray(configuredServices) ? configuredServices : undefined);
  const ipHash = clientIpHash(req);
  await enforceRateLimit('contacts', ipHash, 5);
  const createdAt = new Date();
  await db.collection('contacts').insertOne({
    ...data, status: 'unread', replies: [], ip_hash: ipHash, created_at: createdAt,
  });

  const esc = escapeHtml;
  const sent = await sendEmail({
    to: process.env.CONTACT_TO_EMAIL || 'devexsolutionsofficials@gmail.com',
    subject: `New project inquiry (${data.service}) from ${data.name}`,
    replyTo: data.email,
    text: `New project inquiry submitted on Devex Solutions:\n\nName: ${data.name}\nEmail: ${data.email}\nService: ${data.service}\n\nMessage:\n${data.message}`,
    html: `<p>New project inquiry submitted on Devex Solutions:</p><p><strong>Name:</strong> ${esc(data.name)}<br><strong>Email:</strong> ${esc(data.email)}<br><strong>Service:</strong> ${esc(data.service)}</p><p><strong>Message:</strong><br>${esc(data.message).replace(/\n/g, '<br>')}</p>`,
  });
  if (!sent) throw new HttpError(502, 'Your message is saved in our inbox, but the email notification could not be sent. Please contact us by email/WhatsApp if you need an immediate reply.');
  res.status(201).json({ ok: true, message: successMessage });
}

function parseContactId(value) {
  if (!/^[a-f\d]{24}$/i.test(value)) throw new HttpError(404, 'Message not found.');
  return new ObjectId(value);
}

export async function adminListContacts(req, res) {
  const status = String(req.query.status || 'unread').trim().toLowerCase();
  if (!['unread', 'read', 'all'].includes(status)) throw new HttpError(422, 'Invalid message filter.');
  const db = await getDatabase();
  const filter = status === 'all' ? {} : status === 'unread'
    ? { $or: [{ status: 'unread' }, { status: { $exists: false } }] }
    : { status };
  const documents = await db.collection('contacts').find(filter, { projection: { ip_hash: 0 } })
    .sort({ created_at: -1, _id: -1 }).toArray();
  res.json({ ok: true, messages: documents.map(({ _id, ...message }) => ({ ...message, id: _id.toString() })) });
}

export async function markContactRead(req, res) {
  const db = await getDatabase();
  const id = parseContactId(req.params.id);
  const result = await db.collection('contacts').updateOne({ _id: id }, { $set: { status: 'read', read_at: new Date() } });
  if (!result.matchedCount) throw new HttpError(404, 'Message not found.');
  res.json({ ok: true, id: id.toString(), status: 'read' });
}

export async function replyToContact(req, res) {
  const id = parseContactId(req.params.id);
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (message.length < 1 || message.length > 5000) throw new HttpError(422, 'Reply must be between 1 and 5000 characters.');
  const db = await getDatabase();
  const contact = await db.collection('contacts').findOne({ _id: id });
  if (!contact) throw new HttpError(404, 'Message not found.');
  const escaped = escapeHtml(message);
  const sent = await sendEmail({
    to: contact.email,
    replyTo: process.env.CONTACT_TO_EMAIL || process.env.SMTP_USER,
    subject: `Re: ${contact.service} inquiry — Devex Solutions`,
    text: `Hi ${contact.name},\n\n${message}\n\nDevex Solutions`,
    html: `<p>Hi ${escapeHtml(contact.name)},</p><p>${escaped.replace(/\n/g, '<br>')}</p><p>Devex Solutions</p>`,
  });
  if (!sent) throw new HttpError(502, 'Reply could not be sent. Check the SMTP settings and try again.');
  const reply = { message, created_at: new Date() };
  await db.collection('contacts').updateOne({ _id: id }, { $push: { replies: reply }, $set: { status: 'read', read_at: new Date() } });
  res.json({ ok: true, id: id.toString(), reply });
}
