-- İyilik Hamlesi — user accounts, auth and result history (D1 SQLite).
-- Schema only; no public API endpoints are enabled by this migration.
-- All timestamps: Unix milliseconds. EXP amounts: nonnegative decimal strings.

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY NOT NULL,
  username TEXT NOT NULL,
  username_key TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  email_key TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_algorithm TEXT NOT NULL,
  email_verified_at INTEGER,
  avatar_id INTEGER NOT NULL DEFAULT 1 CHECK (avatar_id BETWEEN 1 AND 8),
  total_exp TEXT NOT NULL DEFAULT '0' CHECK (length(total_exp)>0 AND total_exp NOT GLOB '*[^0-9]*'),
  exp_version INTEGER NOT NULL DEFAULT 0 CHECK (exp_version>=0),
  username_changed_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS account_sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS account_sessions_by_account ON account_sessions(account_id);
CREATE INDEX IF NOT EXISTS account_sessions_by_expiry ON account_sessions(expires_at);

CREATE TABLE IF NOT EXISTS account_links (
  token_hash TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('verify_email','reset_password')),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS account_links_by_account ON account_links(account_id,purpose);

CREATE TABLE IF NOT EXISTS completed_games (
  id TEXT PRIMARY KEY NOT NULL,
  room_code TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  finished_at INTEGER NOT NULL,
  started_with_bot INTEGER NOT NULL CHECK (started_with_bot IN (0,1)),
  player_count INTEGER NOT NULL CHECK (player_count BETWEEN 2 AND 8),
  CHECK (finished_at >= started_at)
);
CREATE INDEX IF NOT EXISTS completed_games_finished_at ON completed_games(finished_at DESC);

-- Only registered participants get durable personal results. Deleting an
-- account removes this personal history without deleting other players' data.
CREATE TABLE IF NOT EXISTS account_game_results (
  game_id TEXT NOT NULL REFERENCES completed_games(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  place INTEGER NOT NULL CHECK (place >= 1),
  net_dp INTEGER NOT NULL,
  earned_exp TEXT NOT NULL CHECK (length(earned_exp)>0 AND earned_exp NOT GLOB '*[^0-9]*'),
  finished_at INTEGER NOT NULL,
  PRIMARY KEY (game_id, account_id)
);
CREATE INDEX IF NOT EXISTS account_game_results_account_date
  ON account_game_results(account_id,finished_at DESC);

-- Winners are stored as references rather than copies of account usernames.
-- If the account is deleted the display becomes 'Silinen oyuncu'. Guest and
-- bot winners are displayed by role only, not with archived personal labels.
CREATE TABLE IF NOT EXISTS game_winners (
  game_id TEXT NOT NULL REFERENCES completed_games(id) ON DELETE CASCADE,
  seat_id TEXT NOT NULL,
  account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  role TEXT NOT NULL CHECK (role IN ('registered','guest','bot')),
  PRIMARY KEY (game_id, seat_id)
);

-- A single award or AFK penalty per account per game is enforced by UNIQUE.
-- The transaction applying an event must also atomically update total_exp,
-- with exp_version for optimistic concurrency and retriable conflicts.
CREATE TABLE IF NOT EXISTS exp_events (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  game_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('match_award','afk_penalty')),
  delta TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (account_id,game_id,kind)
);
CREATE INDEX IF NOT EXISTS exp_events_account ON exp_events(account_id,created_at DESC);
