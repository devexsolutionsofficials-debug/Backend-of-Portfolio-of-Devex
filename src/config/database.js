import { MongoClient } from 'mongodb';

let clientPromise;

export async function getDatabase() {
  if (!clientPromise) {
    const client = new MongoClient(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017', {
      serverSelectionTimeoutMS: 5000,
      maxPoolSize: 10,
    });
    clientPromise = client.connect();
  }
  const client = await clientPromise;
  return client.db(process.env.MONGODB_DB || 'devex_portfolio');
}

export async function initializeDatabase() {
  const db = await getDatabase();
  await Promise.all([
    db.collection('reviews').createIndex({ status: 1, created_at: -1 }),
    db.collection('reviews').createIndex({ ip_hash: 1, created_at: -1 }),
    db.collection('contacts').createIndex({ ip_hash: 1, created_at: -1 }),
    db.collection('contacts').createIndex({ created_at: -1 }),
    db.collection('site_content').createIndex({ content_key: 1 }, { unique: true }),
    db.collection('site_content_drafts').createIndex({ content_key: 1 }, { unique: true }),
    db.collection('site_content_revisions').createIndex({ content_key: 1, created_at: -1 }),
    db.collection('portfolio_metrics').createIndex({ name: 1, day: 1 }, { unique: true }),
    db.collection('portfolio_metrics').createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 }),
    db.collection('admin_sessions').createIndex({ token_hash: 1 }, { unique: true }),
    db.collection('admin_sessions').createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 }),
    db.collection('admin_login_attempts').createIndex({ ip_hash: 1 }, { unique: true }),
  ]);
  return db;
}
