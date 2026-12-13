-- Casalzinho Fit — esquema inicial (Cloudflare D1 / SQLite)

CREATE TABLE IF NOT EXISTS users (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  name            TEXT    NOT NULL,
  email           TEXT    NOT NULL UNIQUE,
  pass_hash       TEXT    NOT NULL,
  pass_salt       TEXT    NOT NULL,
  height_cm       REAL,
  sex             TEXT    CHECK (sex IN ('M','F')),
  birth_year      INTEGER,
  -- metas pessoais (editáveis em Ajustes)
  step_goal       INTEGER NOT NULL DEFAULT 8000,
  strength_goal   INTEGER NOT NULL DEFAULT 2,     -- sessões de força por semana
  sleep_goal      REAL    NOT NULL DEFAULT 7,     -- horas por noite
  waist_goal_cm   REAL,                            -- meta de cintura (padrão: metade da altura)
  compete         INTEGER NOT NULL DEFAULT 0,     -- 1 = topa duelo (só aparece se os dois toparem)
  api_token_hash  TEXT,                            -- token do Atalho do iPhone (hash SHA-256)
  created_at      TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  TEXT    NOT NULL
);

-- Um registro por pessoa por dia (manual + Atalho se mesclam)
CREATE TABLE IF NOT EXISTS daily (
  user_id            INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date               TEXT    NOT NULL,   -- YYYY-MM-DD (America/Sao_Paulo)
  steps              INTEGER,
  exercise_min       INTEGER,
  active_kcal        INTEGER,
  sleep_h            REAL,
  strength_sessions  INTEGER,
  source             TEXT,               -- manual | atalho | import
  updated_at         TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, date)
);

-- Medidas corporais (uma por dia, opcional)
CREATE TABLE IF NOT EXISTS measures (
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date         TEXT    NOT NULL,
  weight_kg    REAL,
  waist_cm     REAL,
  body_fat_pct REAL,
  vo2max       REAL,
  updated_at   TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, date)
);

-- Torcida: mensagens de apoio entre o casal
CREATE TABLE IF NOT EXISTS cheers (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  from_user   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date        TEXT    NOT NULL,
  message     TEXT    NOT NULL,
  seen        INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_daily_date    ON daily(date);
CREATE INDEX IF NOT EXISTS idx_measures_user ON measures(user_id, date);
CREATE INDEX IF NOT EXISTS idx_cheers_to     ON cheers(to_user, seen);
