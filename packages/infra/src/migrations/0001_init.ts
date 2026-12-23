/**
 * SQLite schema v1. WAL mode, foreign_keys=ON, busy_timeout=5000, synchronous=NORMAL.
 * Times are integer epoch milliseconds. Ids: ULID text. Hashes: 32-byte BLOB.
 */
import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE users (
      id             TEXT PRIMARY KEY,
      username       TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name   TEXT NOT NULL,
      password_hash  TEXT,                         -- PHC argon2id string, NULL = SSO-only
      totp_secret    BLOB,                         -- AEAD-sealed with SECRET_KEY
      totp_enabled   INTEGER NOT NULL DEFAULT 0,
      totp_last_step INTEGER NOT NULL DEFAULT 0,   -- codes single-use: accept only step > last
      role           TEXT NOT NULL CHECK (role IN ('admin','user')),
      disabled       INTEGER NOT NULL DEFAULT 0,
      created_at     INTEGER NOT NULL
    ) STRICT`
  yield* sql`
    CREATE TABLE identities (
      provider   TEXT NOT NULL,                    -- issuer URL
      subject    TEXT NOT NULL,
      user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (provider, subject)
    ) STRICT`
  yield* sql`
    CREATE TABLE sessions (
      token_hash  BLOB PRIMARY KEY,                -- sha256(token); token only in the cookie
      user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      method      TEXT NOT NULL CHECK (method IN ('password','oidc')),
      created_at  INTEGER NOT NULL,
      expires_at  INTEGER NOT NULL
    ) STRICT`
  yield* sql`CREATE INDEX sessions_user ON sessions(user_id)`
  yield* sql`
    CREATE TABLE one_time_links (
      token_hash BLOB PRIMARY KEY,
      purpose    TEXT NOT NULL CHECK (purpose IN ('invite','reset','setup')),
      user_id    TEXT REFERENCES users(id) ON DELETE CASCADE,  -- reset target
      role       TEXT CHECK (role IN ('admin','user')),         -- invite role
      created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      used_at    INTEGER
    ) STRICT`
  // Progress: one row per (user, course, step). state_json is owned by the step kind.
  // No FK to content (content is not in the DB); rows for removed steps are kept, never read.
  yield* sql`
    CREATE TABLE step_progress (
      user_id            TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      course_id          TEXT NOT NULL,
      step_id            TEXT NOT NULL,
      kind               TEXT NOT NULL,
      state_json         TEXT NOT NULL CHECK (json_valid(state_json) AND length(state_json) <= 16384),
      first_completed_at INTEGER,
      updated_at         INTEGER NOT NULL,
      PRIMARY KEY (user_id, course_id, step_id)
    ) STRICT, WITHOUT ROWID`
  yield* sql`
    CREATE TABLE drafts (
      user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      course_id  TEXT NOT NULL,
      step_id    TEXT NOT NULL,
      -- The app caps sources at 256 KiB; JSON escapes can make a character six times as long.
      files_json TEXT NOT NULL CHECK (json_valid(files_json) AND length(files_json) <= 1600000),
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, course_id, step_id)
    ) STRICT, WITHOUT ROWID`
  // Settings that follow the learner across devices. One row per learner; absent = defaults.
  yield* sql`
    CREATE TABLE learner_settings (
      user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      vim_mode   INTEGER NOT NULL DEFAULT 0 CHECK (vim_mode IN (0, 1)),
      updated_at INTEGER NOT NULL
    ) STRICT`
  yield* sql`
    CREATE TABLE check_tickets (
      id            TEXT PRIMARY KEY,
      user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      course_id     TEXT NOT NULL,
      step_id       TEXT NOT NULL,
      fingerprint   TEXT NOT NULL,             -- exercise fingerprint the plan was made against
      issued_at     INTEGER NOT NULL           -- pruned after 24 h on insert (bounded)
    ) STRICT`
  yield* sql`CREATE INDEX check_tickets_issued ON check_tickets(issued_at)`
  yield* sql`
    CREATE TABLE check_attempts (
      id         INTEGER PRIMARY KEY,
      user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      course_id  TEXT NOT NULL,
      step_id    TEXT NOT NULL,
      ticket_id  TEXT NOT NULL UNIQUE,         -- evidence sent twice is one attempt
      passed     INTEGER NOT NULL,
      total      INTEGER NOT NULL,
      created_at INTEGER NOT NULL               -- keep last 20 per (user, course, step)
    ) STRICT`
  yield* sql`CREATE INDEX check_attempts_key ON check_attempts(user_id, course_id, step_id, created_at)`
  // Compile requests, hits and misses: the sandbox audit trail and artifact ownership.
  // No source text. Pruned after 90 days on insert.
  yield* sql`
    CREATE TABLE compile_jobs (
      id          INTEGER PRIMARY KEY,
      at          INTEGER NOT NULL,
      user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      cache_key   TEXT NOT NULL,
      artifact_id TEXT,
      purpose     TEXT NOT NULL CHECK (purpose IN ('run','check')),
      course_id   TEXT,
      step_id     TEXT,
      outcome     TEXT NOT NULL CHECK (outcome IN ('compiled','compile-failed','limit-exceeded','refused')),
      cached      INTEGER NOT NULL,
      ms          INTEGER NOT NULL
    ) STRICT`
  yield* sql`CREATE INDEX compile_jobs_owner ON compile_jobs(user_id, artifact_id)`
  yield* sql`CREATE INDEX compile_jobs_at ON compile_jobs(at)`
  // Audit: auth events and admin actions.
  yield* sql`
    CREATE TABLE audit_events (
      id          INTEGER PRIMARY KEY,
      at          INTEGER NOT NULL,
      action      TEXT NOT NULL,
      actor_id    TEXT,
      subject_id  TEXT,
      network     TEXT NOT NULL,              -- /24 or /64 prefix, never full IP
      detail_json TEXT NOT NULL               -- no tokens, codes, passwords, query strings
    ) STRICT`
  yield* sql`CREATE INDEX audit_at ON audit_events(at)`
})
