-- Roles are assigned only by a trusted database operator, never by public APIs.
CREATE TABLE account_admins (
 account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
 role TEXT NOT NULL CHECK(role IN ('founder','admin'))
);
CREATE TABLE admin_audit (
 id TEXT PRIMARY KEY, actor_id TEXT NOT NULL, action TEXT NOT NULL,
 target TEXT NOT NULL, reason TEXT NOT NULL, details TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE account_moderation (
 account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
 suspended_until INTEGER NOT NULL DEFAULT 0, muted_until INTEGER NOT NULL DEFAULT 0,
 reason TEXT NOT NULL DEFAULT ''
);
CREATE TABLE player_reports (
 id TEXT PRIMARY KEY, reporter_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
 target_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
 room_code TEXT, message_id TEXT, message_text TEXT,
 reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved','dismissed')),
 resolution TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX reports_status_date ON player_reports(status,created_at);
CREATE INDEX audit_date ON admin_audit(created_at);
CREATE TABLE announcements (
 id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL,
 starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL CHECK(ends_at>starts_at),
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
