-- Isolated extension of the Gemini TMA schema; no destructive changes to existing tables.
BEGIN;
-- Serialize application of this migration on the dedicated beta database.
SELECT pg_advisory_xact_lock(674201003);
CREATE TABLE IF NOT EXISTS translator_beta_users (
  tg_user_id BIGINT PRIMARY KEY CHECK (tg_user_id > 0)
);
CREATE TABLE IF NOT EXISTS translator_beta_requests (
  tg_user_id BIGINT NOT NULL REFERENCES translator_beta_users(tg_user_id) ON DELETE CASCADE,
  request_id UUID NOT NULL,
  usage_date DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','succeeded','failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  PRIMARY KEY(tg_user_id, request_id)
);
CREATE INDEX IF NOT EXISTS translator_beta_requests_day ON translator_beta_requests(tg_user_id, usage_date, status);
COMMIT;
