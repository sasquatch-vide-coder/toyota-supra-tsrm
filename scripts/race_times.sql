-- Best times of the Supra racing game, one for each player on each course in each class.
-- Run once as the owner of the application database:
--   (echo 'SET ROLE tsrm_owner;'; cat scripts/race_times.sql) | psql -X -v ON_ERROR_STOP=1 -d tsrm
-- To take a time down: DELETE FROM race_times WHERE id = ...;

CREATE TABLE IF NOT EXISTS race_times (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  rules      SMALLINT NOT NULL,         -- which version of the cars' physics it was driven with
  course     TEXT NOT NULL CHECK (course IN ('quarter-mile', 'laguna-seca', 'laguna-seca-wet')),
  league     TEXT NOT NULL CHECK (char_length(league) <= 20),
  player     TEXT NOT NULL CHECK (char_length(player) = 64), -- SHA-256 of a random key in the player's browser
  name       TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 14),
  car        TEXT NOT NULL CHECK (char_length(car) <= 10),
  hp         INT NOT NULL,
  seconds    DOUBLE PRECISION NOT NULL CHECK (seconds > 0),
  setup      JSONB NOT NULL,
  path       JSONB,                     -- the lap as it was driven, for others to race
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (rules, course, league, player)
);
CREATE INDEX IF NOT EXISTS idx_race_times_board ON race_times (rules, course, league, seconds);
CREATE INDEX IF NOT EXISTS idx_race_times_player ON race_times (player);

ALTER TABLE race_times ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'race_times' AND policyname = 'race_times_app') THEN
    CREATE POLICY "race_times_app" ON race_times FOR ALL USING (true) WITH CHECK (true);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tsrm_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON race_times TO tsrm_app;
  END IF;
END $$;
