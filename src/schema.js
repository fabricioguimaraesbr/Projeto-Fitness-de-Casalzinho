// Migrações do banco embutidas no Worker: o próprio app cria/atualiza as tabelas
// na primeira requisição. Assim o deploy pelo GitHub (Workers Builds) funciona
// só com "npx wrangler deploy", sem passo extra de migração.

const MIGRATIONS = [
  // 1 — esquema inicial
  `CREATE TABLE IF NOT EXISTS couples (
     id          INTEGER PRIMARY KEY AUTOINCREMENT,
     name        TEXT NOT NULL,
     join_code   TEXT UNIQUE,              -- código para o par entrar (apagado quando o casal fica completo)
     created_at  TEXT NOT NULL DEFAULT (datetime('now'))
   );
   CREATE TABLE IF NOT EXISTS users (
     id              INTEGER PRIMARY KEY AUTOINCREMENT,
     couple_id       INTEGER REFERENCES couples(id),
     is_admin        INTEGER NOT NULL DEFAULT 0,
     name            TEXT    NOT NULL,
     email           TEXT    NOT NULL UNIQUE,
     pass_hash       TEXT    NOT NULL,
     pass_salt       TEXT    NOT NULL,
     height_cm       REAL,
     sex             TEXT,
     birth_year      INTEGER,
     step_goal       INTEGER NOT NULL DEFAULT 8000,
     strength_goal   INTEGER NOT NULL DEFAULT 2,
     sleep_goal      REAL    NOT NULL DEFAULT 7,
     waist_goal_cm   REAL,
     compete         INTEGER NOT NULL DEFAULT 0,
     api_token_hash  TEXT,
     created_at      TEXT    NOT NULL DEFAULT (datetime('now'))
   );
   CREATE TABLE IF NOT EXISTS couple_invites (
     code_hash   TEXT PRIMARY KEY,
     hint        TEXT NOT NULL,              -- últimos 4 caracteres, para reconhecer na lista
     note        TEXT,
     created_by  INTEGER NOT NULL REFERENCES users(id),
     created_at  TEXT NOT NULL DEFAULT (datetime('now')),
     expires_at  TEXT NOT NULL,
     used_by_couple INTEGER REFERENCES couples(id),
     used_at     TEXT
   );
   CREATE TABLE IF NOT EXISTS sessions (
     token_hash  TEXT PRIMARY KEY,
     user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     expires_at  TEXT    NOT NULL
   );
   CREATE TABLE IF NOT EXISTS daily (
     user_id            INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     date               TEXT    NOT NULL,
     steps              INTEGER,
     exercise_min       INTEGER,
     active_kcal        INTEGER,
     sleep_h            REAL,
     strength_sessions  INTEGER,
     source             TEXT,
     updated_at         TEXT NOT NULL DEFAULT (datetime('now')),
     PRIMARY KEY (user_id, date)
   );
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
   CREATE TABLE IF NOT EXISTS cheers (
     id          INTEGER PRIMARY KEY AUTOINCREMENT,
     from_user   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     to_user     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     date        TEXT    NOT NULL,
     message     TEXT    NOT NULL,
     seen        INTEGER NOT NULL DEFAULT 0,
     created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
   );
   CREATE TABLE IF NOT EXISTS auth_fails (
     key  TEXT NOT NULL,
     at   TEXT NOT NULL DEFAULT (datetime('now'))
   );
   CREATE INDEX IF NOT EXISTS idx_users_couple  ON users(couple_id);
   CREATE INDEX IF NOT EXISTS idx_daily_date    ON daily(date);
   CREATE INDEX IF NOT EXISTS idx_cheers_to     ON cheers(to_user, seen);
   CREATE INDEX IF NOT EXISTS idx_auth_fails    ON auth_fails(key, at);`,
  // 2 — cardio e alimentação (foco em perda de gordura)
  `ALTER TABLE users ADD COLUMN cardio_goal INTEGER NOT NULL DEFAULT 3;
   ALTER TABLE daily ADD COLUMN cardio_min INTEGER;
   ALTER TABLE daily ADD COLUMN diet_ok INTEGER;
   ALTER TABLE daily ADD COLUMN protein_ok INTEGER;`,
];

let ready = null;
export function ensureSchema(env) {
  if (!ready) ready = migrate(env).catch((e) => { ready = null; throw e; });
  return ready;
}

async function migrate(env) {
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS schema_version (v INTEGER NOT NULL)').run();
  const row = await env.DB.prepare('SELECT MAX(v) AS v FROM schema_version').first();
  let v = row?.v || 0;
  while (v < MIGRATIONS.length) {
    const stmts = MIGRATIONS[v].split(';').map((s) => s.trim()).filter(Boolean).map((s) => env.DB.prepare(s));
    stmts.push(env.DB.prepare('INSERT INTO schema_version (v) VALUES (?)').bind(v + 1));
    await env.DB.batch(stmts);
    v++;
  }
}
