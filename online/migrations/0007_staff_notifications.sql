CREATE TABLE staff_notification_reads (
 account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('reports','announcements')),
 item_id TEXT NOT NULL,
 revision INTEGER NOT NULL,
 PRIMARY KEY(account_id,kind,item_id)
);
