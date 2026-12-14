-- Keep the original warning and its first acknowledgement in management history.
CREATE TABLE account_warning_reads (
 warning_id TEXT PRIMARY KEY REFERENCES admin_audit(id) ON DELETE CASCADE,
 read_at INTEGER NOT NULL
);
