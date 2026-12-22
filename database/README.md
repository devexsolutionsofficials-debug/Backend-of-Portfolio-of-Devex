# MongoDB collections

The API connects to the database configured by `MONGODB_URI` and `MONGODB_DB`.
It creates these collections and indexes automatically when the server starts:

- `site_content`: editable portfolio content, unique `content_key` index.
- `reviews`: public reviews and moderation state, indexed by status and creation time; rate limit lookups use `ip_hash` and creation time.
- `contacts`: contact form submissions, indexed by `ip_hash` and creation time.
- `admin_sessions`: hashed login tokens, unique `token_hash`; expired sessions are removed by a TTL index on `expires_at`.
- `admin_login_attempts`: failed login counters, unique `ip_hash`.

No SQL schema import is needed. MongoDB creates collections as records are first written; indexes are initialized by `src/config/database.js`.
