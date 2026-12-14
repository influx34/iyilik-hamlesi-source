-- Short-lived hashed rate-limit buckets for account endpoints.
-- No raw IP addresses, email addresses or credentials are stored.
-- Buckets are keyed by SHA-256(action | ip | fifteen-minute-window).
-- Old rows may be purged by a scheduled maintenance task.
CREATE TABLE IF NOT EXISTS auth_rate_limits (
  bucket TEXT PRIMARY KEY NOT NULL,
  window_start INTEGER NOT NULL,
  hits INTEGER NOT NULL DEFAULT 1 CHECK (hits >= 1)
);
CREATE INDEX IF NOT EXISTS auth_rate_limits_window ON auth_rate_limits(window_start);
