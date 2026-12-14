-- Mutual friendships and short-lived, in-app room invitations.
CREATE TABLE IF NOT EXISTS friendships (
  account_low TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  account_high TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  requested_by TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK(status IN ('pending','accepted')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(account_low,account_high),
  CHECK(account_low<account_high),
  CHECK(requested_by=account_low OR requested_by=account_high)
);
CREATE INDEX IF NOT EXISTS friendships_high ON friendships(account_high,status);
CREATE TABLE IF NOT EXISTS friend_invitations (
  id TEXT PRIMARY KEY NOT NULL,
  sender_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  room_code TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  UNIQUE(sender_id,recipient_id,room_code),
  CHECK(sender_id<>recipient_id),
  CHECK(expires_at>created_at)
);
CREATE INDEX IF NOT EXISTS friend_invitations_inbox ON friend_invitations(recipient_id,expires_at);
