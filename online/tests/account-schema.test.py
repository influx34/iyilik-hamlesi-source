"""SQLite/D1 migration regression checks; no external services required."""
import sqlite3
import unittest
from pathlib import Path

MIGRATIONS = Path(__file__).resolve().parents[1] / "migrations"
SCHEMA = "\n".join((MIGRATIONS / name).read_text() for name in (
    "0001_accounts.sql", "0002_auth_rate_limits.sql", "0003_legal_records.sql"
))

def database():
    db = sqlite3.connect(":memory:")
    db.execute("PRAGMA foreign_keys=ON")
    db.executescript(SCHEMA)
    return db

def add_account(db, id, username, email, avatar=1, exp="0"):
    db.execute(
        """INSERT INTO accounts (
             id,username,username_key,email,email_key,password_hash,
             password_algorithm,avatar_id,total_exp,created_at,updated_at
           ) VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
        (id,username,username.lower(),email,email.lower(),
         "test-non-secret-encoded-hash","test-only",avatar,exp,1,1)
    )

class AccountSchemaTests(unittest.TestCase):
    def setUp(self):
        self.db = database()

    def tearDown(self):
        self.db.close()

    def test_uniqueness_is_enforced_by_database(self):
        add_account(self.db,"u1","Ada","ada@example.invalid")
        with self.assertRaises(sqlite3.IntegrityError):
            add_account(self.db,"u2","Ada","bora@example.invalid")
        with self.assertRaises(sqlite3.IntegrityError):
            add_account(self.db,"u3","Bora","ada@example.invalid")

    def test_avatar_range_and_unsigned_experience(self):
        with self.assertRaises(sqlite3.IntegrityError):
            add_account(self.db,"u1","Ada","ada@example.invalid",avatar=9)
        with self.assertRaises(sqlite3.IntegrityError):
            add_account(self.db,"u2","Bora","bora@example.invalid",exp="-1")
        add_account(self.db,"u3","Cem","cem@example.invalid",exp="9007199254740993")
        self.assertEqual(self.db.execute("SELECT total_exp FROM accounts").fetchone()[0],
                         "9007199254740993")

    def test_unique_match_exp_event_blocks_duplicate_awards_and_penalties(self):
        add_account(self.db,"u1","Ada","ada@example.invalid")
        self.db.execute(
            "INSERT INTO exp_events(id,account_id,game_id,kind,delta,created_at)"
            " VALUES ('e1','u1','g1','match_award','26',1)"
        )
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(
                "INSERT INTO exp_events(id,account_id,game_id,kind,delta,created_at)"
                " VALUES ('e2','u1','g1','match_award','26',2)"
            )
        self.db.execute(
            "INSERT INTO exp_events(id,account_id,game_id,kind,delta,created_at)"
            " VALUES ('e3','u1','g1','afk_penalty','-1',3)"
        )
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(
                "INSERT INTO exp_events(id,account_id,game_id,kind,delta,created_at)"
                " VALUES ('e4','u1','g1','afk_penalty','-1',4)"
            )

    def test_legal_records_versioned_and_cascade_on_delete(self):
        add_account(self.db,"u0","Ada","ada@example.invalid")
        self.db.execute(
            "INSERT INTO account_legal_records (account_id,kvkk_notice_version,"
            "kvkk_notice_acknowledged_at,privacy_policy_version,privacy_policy_accepted_at)"
            " VALUES ('u0','2026-10-24-v1',10,'2026-10-24-v1',10)"
        )
        self.assertEqual(self.db.execute(
            "SELECT count(*) FROM account_legal_records").fetchone()[0],1)
        self.db.execute("DELETE FROM accounts WHERE id='u0'")
        self.assertEqual(self.db.execute(
            "SELECT count(*) FROM account_legal_records").fetchone()[0],0)

    def test_auth_rate_limit_uses_atomic_upsert(self):
        stmt = (
            "INSERT INTO auth_rate_limits(bucket,window_start,hits) "
            "VALUES (?,?,1) "
            "ON CONFLICT(bucket) DO UPDATE SET hits=hits+1 RETURNING hits"
        )
        self.assertEqual(self.db.execute(stmt, ("bucket-sha-1", 0)).fetchone()[0], 1)
        self.assertEqual(self.db.execute(stmt, ("bucket-sha-1", 0)).fetchone()[0], 2)
        self.assertEqual(self.db.execute(stmt, ("bucket-sha-2", 900000)).fetchone()[0], 1)

    def test_account_deletion_preserves_other_players_game_and_scrubs_winner_reference(self):
        add_account(self.db,"u1","Ada","ada@example.invalid")
        add_account(self.db,"u2","Bora","bora@example.invalid")
        self.db.execute(
            "INSERT INTO completed_games(id,room_code,started_at,finished_at,"
            "started_with_bot,player_count) VALUES ('g1','QWERTY',1,2,0,2)"
        )
        self.db.execute(
            "INSERT INTO account_game_results(game_id,account_id,place,net_dp,earned_exp,finished_at)"
            " VALUES ('g1','u1',1,20,'26',2)"
        )
        self.db.execute(
            "INSERT INTO account_game_results(game_id,account_id,place,net_dp,earned_exp,finished_at)"
            " VALUES ('g1','u2',2,10,'12',2)"
        )
        self.db.execute(
            "INSERT INTO game_winners(game_id,seat_id,account_id,role)"
            " VALUES ('g1','p0','u1','registered')"
        )
        self.db.execute(
            "INSERT INTO account_sessions(token_hash,account_id,created_at,expires_at)"
            " VALUES ('session1','u1',1,100)"
        )
        self.db.execute(
            "INSERT INTO account_links(token_hash,account_id,purpose,created_at,expires_at)"
            " VALUES ('email1','u1','verify_email',1,100)"
        )
        self.db.execute(
            "INSERT INTO exp_events(id,account_id,game_id,kind,delta,created_at)"
            " VALUES ('event1','u1','g1','match_award','26',2)"
        )
        self.db.execute("DELETE FROM accounts WHERE id='u1'")
        self.assertEqual(self.db.execute("SELECT count(*) FROM completed_games").fetchone()[0],1)
        self.assertEqual(self.db.execute("SELECT account_id FROM account_game_results").fetchall(),
                         [("u2",)])
        self.assertIsNone(self.db.execute("SELECT account_id FROM game_winners").fetchone()[0])
        for table in ("account_sessions","account_links","exp_events"):
            self.assertEqual(self.db.execute("SELECT count(*) FROM " + table).fetchone()[0],0)

if __name__ == "__main__":
    unittest.main()
