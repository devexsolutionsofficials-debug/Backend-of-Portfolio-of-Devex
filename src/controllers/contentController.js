import { getDatabase } from '../config/database.js';
import { HttpError } from '../helpers/http.js';
import { validateContentLinks } from '../helpers/contentLinks.js';
import { ObjectId } from 'mongodb';

const CONTENT_KEY = 'portfolio';
const MAX_BYTES = 100_000;
const MAX_REVISIONS = 10;

function validateContent(content) {
  if (!content || typeof content !== 'object' || Array.isArray(content)) {
    throw new HttpError(422, 'Content must be a JSON object.');
  }
  validateContentLinks(content);
  if (Buffer.byteLength(JSON.stringify(content), 'utf8') > MAX_BYTES) throw new HttpError(413, 'Content is too large.');
}

export async function getPublicContent(_req, res) {
  const db = await getDatabase();
  const document = await db.collection('site_content').findOne({ content_key: CONTENT_KEY });
  res.json({ ok: true, content: document?.content_json || {} });
}

export async function getAdminContent(_req, res) {
  const db = await getDatabase();
  const [published, draft, revisions] = await Promise.all([
    db.collection('site_content').findOne({ content_key: CONTENT_KEY }),
    db.collection('site_content_drafts').findOne({ content_key: CONTENT_KEY }),
    db.collection('site_content_revisions').find({ content_key: CONTENT_KEY })
      .sort({ created_at: -1, _id: -1 }).limit(MAX_REVISIONS).project({ content_json: 0 }).toArray(),
  ]);
  res.setHeader('Cache-Control', 'private, no-store');
  res.json({ ok: true, content: published?.content_json || {}, draftContent: draft?.content_json || published?.content_json || {},
    publishedAt: published?.updated_at || null, draftSavedAt: draft?.updated_at || null,
    revisions: revisions.map(({ _id, created_at }) => ({ id: _id.toString(), createdAt: created_at })) });
}

export async function saveContentDraft(req, res) {
  const content = req.body?.content;
  validateContent(content);
  const now = new Date();
  const db = await getDatabase();
  await db.collection('site_content_drafts').updateOne({ content_key: CONTENT_KEY }, {
    $set: { content_key: CONTENT_KEY, content_json: content, updated_at: now },
    $setOnInsert: { created_at: now },
  }, { upsert: true });
  res.json({ ok: true, draftContent: content, draftSavedAt: now, message: 'Draft saved.' });
}

export async function publishContentDraft(_req, res) {
  const db = await getDatabase();
  const draft = await db.collection('site_content_drafts').findOne({ content_key: CONTENT_KEY });
  if (!draft) throw new HttpError(409, 'Save a draft before publishing.');
  validateContent(draft.content_json);
  const publishedCollection = db.collection('site_content');
  const previous = await publishedCollection.findOne({ content_key: CONTENT_KEY });
  if (previous && JSON.stringify(previous.content_json) !== JSON.stringify(draft.content_json)) {
    await db.collection('site_content_revisions').insertOne({
      content_key: CONTENT_KEY, content_json: previous.content_json, created_at: new Date(),
    });
  }
  const now = new Date();
  await publishedCollection.updateOne({ content_key: CONTENT_KEY }, {
    $set: { content_key: CONTENT_KEY, content_json: draft.content_json, updated_at: now },
  }, { upsert: true });
  await pruneRevisions(db);
  res.json({ ok: true, content: draft.content_json, publishedAt: now, message: 'Draft published.' });
}

async function pruneRevisions(db) {
  const revisions = await db.collection('site_content_revisions').find({ content_key: CONTENT_KEY })
    .sort({ created_at: -1, _id: -1 }).skip(MAX_REVISIONS).project({ _id: 1 }).toArray();
  if (revisions.length) await db.collection('site_content_revisions').deleteMany({ _id: { $in: revisions.map((item) => item._id) } });
}

export async function restoreContentRevision(req, res) {
  if (!/^[a-f\d]{24}$/i.test(req.params.id)) throw new HttpError(404, 'Revision not found.');
  const db = await getDatabase();
  const revision = await db.collection('site_content_revisions').findOne({ _id: new ObjectId(req.params.id), content_key: CONTENT_KEY });
  if (!revision) throw new HttpError(404, 'Revision not found.');
  validateContent(revision.content_json);
  const now = new Date();
  await db.collection('site_content_drafts').updateOne({ content_key: CONTENT_KEY }, {
    $set: { content_key: CONTENT_KEY, content_json: revision.content_json, updated_at: now },
    $setOnInsert: { created_at: now },
  }, { upsert: true });
  res.json({ ok: true, draftContent: revision.content_json, draftSavedAt: now, message: 'Revision restored to draft. Publish it to make it live.' });
}
