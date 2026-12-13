// Casalzinho Fit — API (Cloudflare Worker + D1). Os arquivos de /public são servidos como assets.
import { computeGame, todayBR, addDays } from './game.js';

const SESSION_DAYS = 60;
const MAX_USERS = 2;

// ---------- utilidades ----------
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } });
const err = (msg, status = 400) => json({ error: msg }, status);

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const randomHex = (bytes = 32) => hex(crypto.getRandomValues(new Uint8Array(bytes)));
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

async function hashPassword(password, saltHex) {
  const salt = Uint8Array.from(saltHex.match(/../g).map((h) => parseInt(h, 16)));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256);
  return hex(bits);
}
function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

// Aceita número, "7,5", "8.123" (milhar pt-BR) e "8123 passos"
export function num(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v).trim().replace(/[^\d.,-]/g, '');
  if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  else if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(',', '.');
  const x = parseFloat(s);
  return Number.isFinite(x) ? x : null;
}
const isDate = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
function normDate(d, today) {
  if (!d) return today;
  if (isDate(d)) return d;
  const br = String(d).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); // 13/12/2026
  if (br) return `${br[3]}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}`;
  const t = new Date(d);
  return Number.isNaN(+t) ? null : todayBR(t);
}
function clamp(x, lo, hi) { return x == null ? null : Math.min(hi, Math.max(lo, x)); }

// ---------- sessão ----------
async function currentUser(req, env) {
  const cookie = req.headers.get('cookie') || '';
  const tok = cookie.match(/(?:^|;\s*)cf_sess=([a-f0-9]{64})/)?.[1];
  if (!tok) return null;
  const row = await env.DB.prepare(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > datetime('now')`
  ).bind(await sha256(tok)).first();
  return row || null;
}
async function newSession(env, userId, req) {
  const tok = randomHex(32);
  await env.DB.prepare(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, datetime('now', ?))`)
    .bind(await sha256(tok), userId, `+${SESSION_DAYS} days`).run();
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : '';
  return `cf_sess=${tok}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure}`;
}
const publicUser = (u) => u && ({
  id: u.id, name: u.name, email: u.email, height_cm: u.height_cm, sex: u.sex, birth_year: u.birth_year,
  step_goal: u.step_goal, strength_goal: u.strength_goal, sleep_goal: u.sleep_goal,
  waist_goal_cm: u.waist_goal_cm, compete: !!u.compete, has_token: !!u.api_token_hash,
});

// ---------- gravação de dados ----------
const DAILY_FIELDS = { steps: [0, 100000, true], exercise_min: [0, 1440, true], active_kcal: [0, 10000, true], sleep_h: [0, 16, false], strength_sessions: [0, 5, true] };
const MEASURE_FIELDS = { weight_kg: [25, 300], waist_cm: [40, 200], body_fat_pct: [3, 70], vo2max: [10, 90] };

async function upsertDay(env, userId, d, body, source) {
  const vals = {};
  for (const [k, [lo, hi, int]] of Object.entries(DAILY_FIELDS)) {
    let x = clamp(num(body[k]), lo, hi);
    if (x != null && int) x = Math.round(x);
    if (x != null) vals[k] = x;
  }
  // Atalho pode mandar sono em minutos ou segundos
  if (body.sleep_min != null && vals.sleep_h == null) vals.sleep_h = clamp(num(body.sleep_min) / 60, 0, 16);
  const smin = num(body.strength_min);
  if (smin != null && vals.strength_sessions == null) vals.strength_sessions = smin >= 10 ? 1 : 0;
  if (body.strength === true || body.strength === 'true' || body.strength === 1) vals.strength_sessions = 1;
  if (body.strength === false || body.strength === 'false' || body.strength === 0) vals.strength_sessions = 0;
  if (vals.sleep_h != null) vals.sleep_h = Math.round(vals.sleep_h * 10) / 10;

  const mvals = {};
  for (const [k, [lo, hi]] of Object.entries(MEASURE_FIELDS)) {
    const x = num(body[k]);
    if (x != null && x >= lo && x <= hi) mvals[k] = Math.round(x * 10) / 10;
  }

  const stmts = [];
  const dk = Object.keys(vals);
  if (dk.length) {
    stmts.push(env.DB.prepare(
      `INSERT INTO daily (user_id, date, ${dk.join(', ')}, source) VALUES (?, ?, ${dk.map(() => '?').join(', ')}, ?)
       ON CONFLICT (user_id, date) DO UPDATE SET ${dk.map((k) => `${k} = excluded.${k}`).join(', ')},
       source = excluded.source, updated_at = datetime('now')`
    ).bind(userId, d, ...dk.map((k) => vals[k]), source));
  }
  const mk = Object.keys(mvals);
  if (mk.length) {
    stmts.push(env.DB.prepare(
      `INSERT INTO measures (user_id, date, ${mk.join(', ')}) VALUES (?, ?, ${mk.map(() => '?').join(', ')})
       ON CONFLICT (user_id, date) DO UPDATE SET ${mk.map((k) => `${k} = excluded.${k}`).join(', ')}, updated_at = datetime('now')`
    ).bind(userId, d, ...mk.map((k) => mvals[k])));
  }
  if (stmts.length) await env.DB.batch(stmts);
  return { date: d, daily: vals, measures: mvals };
}

// ---------- estado do jogo ----------
async function gameState(env, me) {
  const users = (await env.DB.prepare('SELECT * FROM users ORDER BY id').all()).results;
  const ids = users.map((u) => u.id);
  const ph = ids.map(() => '?').join(',');
  const [daily, measures, cheers] = await Promise.all([
    env.DB.prepare(`SELECT * FROM daily WHERE user_id IN (${ph})`).bind(...ids).all(),
    env.DB.prepare(`SELECT * FROM measures WHERE user_id IN (${ph})`).bind(...ids).all(),
    env.DB.prepare(`SELECT from_user, date FROM cheers`).all(),
  ]);
  const today = todayBR();
  const game = computeGame(users, { daily: daily.results, measures: measures.results, cheers: cheers.results }, today);
  const partner = users.find((u) => u.id !== me.id) || null;
  const inbox = (await env.DB.prepare(
    `SELECT c.id, c.message, c.date, c.created_at, u.name AS from_name FROM cheers c JOIN users u ON u.id = c.from_user
     WHERE c.to_user = ? AND c.seen = 0 ORDER BY c.id DESC LIMIT 10`).bind(me.id).all()).results;
  // privacidade: medidas corporais do parceiro não são enviadas
  if (partner && game.person[partner.id]) delete game.person[partner.id].body;
  return { me: publicUser(me), partner: partner && { id: partner.id, name: partner.name }, game, inbox };
}

// ---------- rotas ----------
async function api(req, env, path) {
  const method = req.method;
  const body = method === 'POST' || method === 'PUT' ? await req.json().catch(() => ({})) : {};

  if (path === '/api/register' && method === 'POST') {
    const count = (await env.DB.prepare('SELECT COUNT(*) AS c FROM users').first()).c;
    if (count >= MAX_USERS) return err('O casal já está completo 💑', 403);
    if (!env.INVITE_CODE || body.invite !== env.INVITE_CODE) return err('Código de convite inválido', 403);
    const name = String(body.name || '').trim(), email = String(body.email || '').trim().toLowerCase();
    if (!name || !/^\S+@\S+\.\S+$/.test(email)) return err('Preencha nome e e-mail');
    if (String(body.password || '').length < 8) return err('A senha precisa de pelo menos 8 caracteres');
    const salt = randomHex(16);
    const h = await hashPassword(body.password, salt);
    const sex = body.sex === 'M' || body.sex === 'F' ? body.sex : null;
    const height = clamp(num(body.height_cm), 100, 230);
    const r = await env.DB.prepare(
      `INSERT INTO users (name, email, pass_hash, pass_salt, height_cm, sex, birth_year, strength_goal)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`
    ).bind(name, email, h, salt, height, sex, num(body.birth_year), sex === 'M' ? 3 : 2).first().catch(() => null);
    if (!r) return err('E-mail já cadastrado');
    return json({ ok: true }, 200, { 'set-cookie': await newSession(env, r.id, req) });
  }

  if (path === '/api/login' && method === 'POST') {
    const u = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(String(body.email || '').trim().toLowerCase()).first();
    if (!u || !safeEqual(await hashPassword(String(body.password || ''), u.pass_salt), u.pass_hash)) return err('E-mail ou senha incorretos', 401);
    await env.DB.prepare(`DELETE FROM sessions WHERE expires_at < datetime('now')`).run();
    return json({ ok: true }, 200, { 'set-cookie': await newSession(env, u.id, req) });
  }

  // Atalho do iPhone: token pessoal no header Authorization
  if (path === '/api/ingest' && method === 'POST') {
    const tok = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (!/^[a-f0-9]{64}$/.test(tok)) return err('Token ausente', 401);
    const u = await env.DB.prepare('SELECT id FROM users WHERE api_token_hash = ?').bind(await sha256(tok)).first();
    if (!u) return err('Token inválido', 401);
    const today = todayBR();
    const list = Array.isArray(body.days) ? body.days.slice(0, 400) : [body];
    const saved = [];
    for (const item of list) {
      const d = normDate(item.date, today);
      if (!d || d > today) continue;
      saved.push(await upsertDay(env, u.id, d, item, item.source === 'import' ? 'import' : 'atalho'));
    }
    return json({ ok: true, saved });
  }

  const me = await currentUser(req, env);
  if (path === '/api/session') return json({ user: publicUser(me), needsSetup: !me && (await env.DB.prepare('SELECT COUNT(*) AS c FROM users').first()).c < MAX_USERS });
  if (!me) return err('Faça login', 401);

  if (path === '/api/logout' && method === 'POST') {
    const tok = (req.headers.get('cookie') || '').match(/cf_sess=([a-f0-9]{64})/)?.[1];
    if (tok) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(tok)).run();
    return json({ ok: true }, 200, { 'set-cookie': 'cf_sess=; Path=/; Max-Age=0' });
  }

  if (path === '/api/state' && method === 'GET') return json(await gameState(env, me));

  if (path === '/api/me' && method === 'PUT') {
    const sets = [], vals = [];
    const put = (col, v) => { if (v !== undefined) { sets.push(`${col} = ?`); vals.push(v); } };
    if (body.name) put('name', String(body.name).trim().slice(0, 40));
    if (body.height_cm !== undefined) put('height_cm', clamp(num(body.height_cm), 100, 230));
    if (body.step_goal !== undefined) put('step_goal', Math.round(clamp(num(body.step_goal), 2000, 30000) ?? 8000));
    if (body.strength_goal !== undefined) put('strength_goal', Math.round(clamp(num(body.strength_goal), 0, 7) ?? 2));
    if (body.sleep_goal !== undefined) put('sleep_goal', clamp(num(body.sleep_goal), 5, 10) ?? 7);
    if (body.waist_goal_cm !== undefined) put('waist_goal_cm', clamp(num(body.waist_goal_cm), 40, 200));
    if (body.compete !== undefined) put('compete', body.compete ? 1 : 0);
    if (body.new_password) {
      if (String(body.new_password).length < 8) return err('A senha precisa de pelo menos 8 caracteres');
      const salt = randomHex(16);
      put('pass_salt', salt); put('pass_hash', await hashPassword(body.new_password, salt));
    }
    if (sets.length) await env.DB.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, me.id).run();
    return json({ ok: true });
  }

  if (path === '/api/token' && method === 'POST') {
    const tok = randomHex(32);
    await env.DB.prepare('UPDATE users SET api_token_hash = ? WHERE id = ?').bind(await sha256(tok), me.id).run();
    return json({ token: tok });
  }

  if (path === '/api/log' && method === 'POST') {
    const today = todayBR();
    const d = normDate(body.date, today);
    if (!d || d > today) return err('Data inválida');
    return json({ ok: true, ...(await upsertDay(env, me.id, d, body, 'manual')) });
  }

  if (path === '/api/day' && method === 'GET') {
    const d = new URL(req.url).searchParams.get('date') || todayBR();
    if (!isDate(d)) return err('Data inválida');
    const [daily, m] = await Promise.all([
      env.DB.prepare('SELECT * FROM daily WHERE user_id = ? AND date = ?').bind(me.id, d).first(),
      env.DB.prepare('SELECT * FROM measures WHERE user_id = ? AND date = ?').bind(me.id, d).first(),
    ]);
    return json({ date: d, daily, measures: m });
  }

  if (path === '/api/history' && method === 'GET') {
    const days = Math.min(730, Math.max(7, +new URL(req.url).searchParams.get('days') || 180));
    const from = addDays(todayBR(), -days);
    const [daily, measures] = await Promise.all([
      env.DB.prepare('SELECT date, steps, exercise_min, sleep_h, strength_sessions FROM daily WHERE user_id = ? AND date >= ? ORDER BY date').bind(me.id, from).all(),
      env.DB.prepare('SELECT date, weight_kg, waist_cm, body_fat_pct, vo2max FROM measures WHERE user_id = ? AND date >= ? ORDER BY date').bind(me.id, from).all(),
    ]);
    return json({ from, height_cm: me.height_cm, daily: daily.results, measures: measures.results });
  }

  if (path === '/api/cheer' && method === 'POST') {
    const partner = await env.DB.prepare('SELECT id FROM users WHERE id != ? LIMIT 1').bind(me.id).first();
    if (!partner) return err('Convide seu par primeiro 💌');
    const msg = String(body.message || '').trim().slice(0, 140);
    if (!msg) return err('Mensagem vazia');
    await env.DB.prepare('INSERT INTO cheers (from_user, to_user, date, message) VALUES (?, ?, ?, ?)').bind(me.id, partner.id, todayBR(), msg).run();
    return json({ ok: true });
  }

  if (path === '/api/cheers/seen' && method === 'POST') {
    await env.DB.prepare('UPDATE cheers SET seen = 1 WHERE to_user = ?').bind(me.id).run();
    return json({ ok: true });
  }

  return err('Rota não encontrada', 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      try { return await api(req, env, url.pathname); }
      catch (e) { console.error(e); return err('Erro interno', 500); }
    }
    return env.ASSETS.fetch(req);
  },
};
