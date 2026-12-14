-- Expand assignable roles without exposing founder assignment to the API.
CREATE TABLE account_admins_next (
 account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
 role TEXT NOT NULL CHECK(role IN ('founder','admin','moderator'))
);
INSERT INTO account_admins_next SELECT * FROM account_admins;
DROP TABLE account_admins;
ALTER TABLE account_admins_next RENAME TO account_admins;
CREATE UNIQUE INDEX one_founder ON account_admins(role) WHERE role='founder';
CREATE TRIGGER protect_founder_update BEFORE UPDATE ON account_admins
 WHEN OLD.role='founder' BEGIN SELECT RAISE(ABORT,'founder_protected'); END;
CREATE TRIGGER protect_founder_delete BEFORE DELETE ON account_admins
 WHEN OLD.role='founder' BEGIN SELECT RAISE(ABORT,'founder_protected'); END;
CREATE TABLE blocked_emails (
 id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL UNIQUE,
 reason TEXT NOT NULL, created_at INTEGER NOT NULL
);
-- Durable tombstones revoke old room credentials even after an account disappears.
CREATE TABLE deleted_accounts (account_id TEXT PRIMARY KEY,created_at INTEGER NOT NULL);
CREATE TRIGGER account_deleted AFTER DELETE ON accounts BEGIN
 INSERT OR IGNORE INTO deleted_accounts VALUES(OLD.id,unixepoch()*1000);
END;
