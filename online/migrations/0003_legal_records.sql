-- Legal notice receipt and Privacy Policy acceptance, versioned by the server.
-- Not "KVKK explicit consent": this table records receipt of mandatory notice,
-- and a separate contract/policy acceptance. Both are deleted with the account.
-- Apply to production and preview D1 before deploying the registration changes.

CREATE TABLE IF NOT EXISTS account_legal_records (
  account_id TEXT PRIMARY KEY NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kvkk_notice_version TEXT NOT NULL,
  kvkk_notice_acknowledged_at INTEGER NOT NULL,
  privacy_policy_version TEXT NOT NULL,
  privacy_policy_accepted_at INTEGER NOT NULL
);
