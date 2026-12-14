// Casalzinho Fit — API (Cloudflare Worker + D1). Os arquivos de /public são servidos como assets.
import { computeGame, todayBR, addDays } from './game.js';
import { ensureSchema } from './schema.js';

const SESSION_DAYS = 60;
const INVITE_DAYS = 30;          // convite de casal vale 30 dias
const MAX_FAILS = 8;             // tentativas erradas por 15 min (login/código)

// ---------- códigos (sem letras/números que confundem: 0/O, 1/I/L) ----------
const ALPH = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function makeCode(prefix) {
  const r = crypto.getRandomValues(new Uint8Array(8));
  return prefix + [...r].map((b) => ALPH[b % ALPH.length]).join('');
}
export const normCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const showCode = (c) => (c ? `${c.slice(0, 3)}-${c.slice(3, 7)}-${c.slice(7)}` : null);

async function tooMany(env, key) {
  const r = await env.DB.prepare(`SELECT COUNT(*) AS c FROM auth_fails WHERE key = ? AND at > datetime('now', '-15 minutes')`).bind(key).first();
  return r.c >= MAX_FAILS;
}
const fail = (env, key) => env.DB.prepare('INSERT INTO auth_fails (key) VALUES (?)').bind(key).run();
const ipOf = (req) => req.headers.get('cf-connecting-ip') || 'local';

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

// Meta inicial de passos = média atual +30%, arredondada para 500 (entre 4.000 e 10.000)
export function startStepGoal(avg) {
  const a = num(avg);
  if (!a || a < 500) return 8000;
  return Math.min(10000, Math.max(4000, Math.round((a * 1.3) / 500) * 500));
}

// Soma o sono real a partir das amostras do app Saúde: ignora "Na cama" e "Acordado".
// Durações chegam como "1:06:52" (h:mm:ss), "28:09" (mm:ss) ou segundos.
const lines = (v) => (Array.isArray(v) ? v : String(v ?? '').split(/\r?\n/)).map((x) => String(x).trim()).filter(Boolean);
export function parseDuration(t) {
  const s = String(t).trim();
  if (/^\d+(:\d{1,2}){1,2}$/.test(s)) {
    const p = s.split(':').map(Number);
    return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
  }
  const h = s.match(/(\d+[.,]?\d*)\s*h/), m = s.match(/(\d+)\s*min/), sec = s.match(/(\d+)\s*s(?![a-z])/);
  if (h || m) return (h ? num(h[1]) * 3600 : 0) + (m ? +m[1] * 60 : 0) + (sec ? +sec[1] : 0);
  return num(s) ?? 0;
}
export function sleepSeconds(values, durations) {
  const vals = lines(values), durs = lines(durations);
  let total = 0;
  durs.forEach((d, i) => {
    const v = (vals[i] || '').toLowerCase();
    if (/cama|in bed|acordad|awake/.test(v)) return;
    total += parseDuration(d);
  });
  return total;
}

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
  step_goal: u.step_goal, strength_goal: u.strength_goal, cardio_goal: u.cardio_goal, sleep_goal: u.sleep_goal,
  waist_goal_cm: u.waist_goal_cm, compete: !!u.compete, has_token: !!u.api_token_hash, is_admin: !!u.is_admin,
});

// ---------- gravação de dados ----------
const DAILY_FIELDS = { steps: [0, 100000, true], exercise_min: [0, 1440, true], cardio_min: [0, 1440, true], active_kcal: [0, 10000, true], sleep_h: [0, 16, false], strength_sessions: [0, 5, true] };
const MEASURE_FIELDS = { weight_kg: [25, 300], waist_cm: [40, 200], body_fat_pct: [3, 70], vo2max: [10, 90] };

async function upsertDay(env, userId, d, body, source) {
  const vals = {};
  for (const [k, [lo, hi, int]] of Object.entries(DAILY_FIELDS)) {
    let x = clamp(num(body[k]), lo, hi);
    if (x != null && int) x = Math.round(x);
    if (x != null) vals[k] = x;
  }
  // Atalho pode mandar sono em minutos, ou as amostras cruas do app Saúde (fases + durações)
  if (body.sleep_min != null && vals.sleep_h == null) vals.sleep_h = clamp(num(body.sleep_min) / 60, 0, 16);
  if (body.sleep_durations != null && vals.sleep_h == null) {
    const secs = sleepSeconds(body.sleep_values, body.sleep_durations);
    if (secs > 0) vals.sleep_h = clamp(secs / 3600, 0, 16);
  }
  const smin = num(body.strength_min);
  if (smin != null && vals.strength_sessions == null) vals.strength_sessions = smin >= 10 ? 1 : 0;
  if (body.strength === true || body.strength === 'true' || body.strength === 1) vals.strength_sessions = 1;
  if (body.strength === false || body.strength === 'false' || body.strength === 0) vals.strength_sessions = 0;
  if (vals.sleep_h != null) vals.sleep_h = Math.round(vals.sleep_h * 10) / 10;
  const bool = (v) => (v === true || v === 'true' || v === 1 || v === '1' ? 1 : v === false || v === 'false' || v === 0 || v === '0' ? 0 : null);
  for (const k of ['diet_ok', 'protein_ok']) { const b = bool(body[k]); if (b != null) vals[k] = b; }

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
  // isolamento: só os dados do próprio casal saem do banco
  const users = (await env.DB.prepare('SELECT * FROM users WHERE couple_id = ? ORDER BY id').bind(me.couple_id).all()).results;
  const ids = users.map((u) => u.id);
  const ph = ids.map(() => '?').join(',');
  const [daily, measures, cheers] = await Promise.all([
    env.DB.prepare(`SELECT * FROM daily WHERE user_id IN (${ph})`).bind(...ids).all(),
    env.DB.prepare(`SELECT * FROM measures WHERE user_id IN (${ph})`).bind(...ids).all(),
    env.DB.prepare(`SELECT from_user, date FROM cheers WHERE from_user IN (${ph})`).bind(...ids).all(),
  ]);
  const today = todayBR();
  const game = computeGame(users, { daily: daily.results, measures: measures.results, cheers: cheers.results }, today);
  const partner = users.find((u) => u.id !== me.id) || null;
  const inbox = (await env.DB.prepare(
    `SELECT c.id, c.message, c.date, c.created_at, u.name AS from_name FROM cheers c JOIN users u ON u.id = c.from_user
     WHERE c.to_user = ? AND c.seen = 0 ORDER BY c.id DESC LIMIT 10`).bind(me.id).all()).results;
  // privacidade: medidas corporais do parceiro não são enviadas
  if (partner && game.person[partner.id]) delete game.person[partner.id].body;
  const c = await env.DB.prepare('SELECT name, join_code FROM couples WHERE id = ?').bind(me.couple_id).first();
  const couple = { name: c?.name, join_code: users.length < 2 ? showCode(c?.join_code) : null };
  return { me: publicUser(me), partner: partner && { id: partner.id, name: partner.name }, couple, game, inbox };
}

// ---------- rotas ----------
async function api(req, env, path) {
  const method = req.method;
  const body = method === 'POST' || method === 'PUT' ? await req.json().catch(() => ({})) : {};

  if (path === '/api/register' && method === 'POST') {
    const ipKey = 'reg:' + ipOf(req);
    if (await tooMany(env, ipKey)) return err('Muitas tentativas. Espere 15 minutos.', 429);
    const code = normCode(body.code ?? body.invite);
    // 1) primeira conta de todas: código mestre (secret INVITE_CODE) cria o casal do administrador
    // 2) convite de casal gerado pelo administrador: cria um casal novo
    // 3) código do par: entra no casal que já existe (máx. 2 pessoas)
    let plan = null;
    const hasAdmin = await env.DB.prepare('SELECT 1 FROM users WHERE is_admin = 1 LIMIT 1').first();
    if (code && !hasAdmin && env.INVITE_CODE && code === normCode(env.INVITE_CODE)) plan = { kind: 'admin' };
    if (!plan && code) {
      const inv = await env.DB.prepare(`SELECT code_hash FROM couple_invites WHERE code_hash = ? AND used_at IS NULL AND expires_at > datetime('now')`).bind(await sha256(code)).first();
      if (inv) plan = { kind: 'invite', hash: inv.code_hash };
    }
    if (!plan && code) {
      const c = await env.DB.prepare('SELECT c.id, (SELECT COUNT(*) FROM users u WHERE u.couple_id = c.id) AS n FROM couples c WHERE c.join_code = ?').bind(code).first();
      if (c && c.n < 2) plan = { kind: 'join', couple_id: c.id };
    }
    if (!plan) { await fail(env, ipKey); return err('Código inválido, vencido ou já usado', 403); }

    const name = String(body.name || '').trim().slice(0, 40), email = String(body.email || '').trim().toLowerCase();
    if (!name || !/^\S+@\S+\.\S+$/.test(email)) return err('Preencha nome e e-mail');
    if (String(body.password || '').length < 8) return err('A senha precisa de pelo menos 8 caracteres');
    if (await env.DB.prepare('SELECT 1 FROM users WHERE email = ?').bind(email).first()) return err('E-mail já cadastrado');

    if (plan.kind === 'invite') { // reserva o convite de forma atômica (uso único)
      const r = await env.DB.prepare(`UPDATE couple_invites SET used_at = datetime('now') WHERE code_hash = ? AND used_at IS NULL`).bind(plan.hash).run();
      if (!r.meta.changes) return err('Convite já usado', 403);
    }
    let coupleId = plan.couple_id;
    if (plan.kind !== 'join') {
      const cname = String(body.couple_name || '').trim().slice(0, 40) || `Casal de ${name.split(' ')[0]}`;
      coupleId = (await env.DB.prepare('INSERT INTO couples (name, join_code) VALUES (?, ?) RETURNING id').bind(cname, makeCode('PAR')).first()).id;
      if (plan.kind === 'invite') await env.DB.prepare('UPDATE couple_invites SET used_by_couple = ? WHERE code_hash = ?').bind(coupleId, plan.hash).run();
    }
    const salt = randomHex(16);
    const h = await hashPassword(body.password, salt);
    const sex = body.sex === 'M' || body.sex === 'F' ? body.sex : null;
    const r = await env.DB.prepare(
      `INSERT INTO users (couple_id, is_admin, name, email, pass_hash, pass_salt, height_cm, sex, birth_year, strength_goal, step_goal)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`
    ).bind(coupleId, plan.kind === 'admin' ? 1 : 0, name, email, h, salt, clamp(num(body.height_cm), 100, 230), sex, num(body.birth_year), sex === 'M' ? 3 : 2, startStepGoal(body.avg_steps)).first().catch(() => null);
    if (!r) return err('E-mail já cadastrado');
    const n = (await env.DB.prepare('SELECT COUNT(*) AS c FROM users WHERE couple_id = ?').bind(coupleId).first()).c;
    if (n > 2) { await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(r.id).run(); return err('Esse casal já está completo 💑', 403); }
    if (n === 2) await env.DB.prepare('UPDATE couples SET join_code = NULL WHERE id = ?').bind(coupleId).run();
    return json({ ok: true, created: plan.kind }, 200, { 'set-cookie': await newSession(env, r.id, req) });
  }

  if (path === '/api/login' && method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    const k1 = 'login:' + email, k2 = 'loginip:' + ipOf(req);
    if (await tooMany(env, k1) || await tooMany(env, k2)) return err('Muitas tentativas. Espere 15 minutos.', 429);
    const u = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
    if (!u || !safeEqual(await hashPassword(String(body.password || ''), u.pass_salt), u.pass_hash)) {
      await fail(env, k1); await fail(env, k2);
      return err('E-mail ou senha incorretos', 401);
    }
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM sessions WHERE expires_at < datetime('now')`),
      env.DB.prepare(`DELETE FROM auth_fails WHERE at < datetime('now', '-1 day')`),
    ]);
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
  if (path === '/api/session') return json({ user: publicUser(me), needsSetup: !me && !(await env.DB.prepare('SELECT 1 FROM users WHERE is_admin = 1 LIMIT 1').first()) });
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
    if (body.cardio_goal !== undefined) put('cardio_goal', Math.round(clamp(num(body.cardio_goal), 0, 7) ?? 3));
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
      env.DB.prepare('SELECT date, steps, exercise_min, cardio_min, sleep_h, strength_sessions, diet_ok FROM daily WHERE user_id = ? AND date >= ? ORDER BY date').bind(me.id, from).all(),
      env.DB.prepare('SELECT date, weight_kg, waist_cm, body_fat_pct, vo2max FROM measures WHERE user_id = ? AND date >= ? ORDER BY date').bind(me.id, from).all(),
    ]);
    return json({ from, height_cm: me.height_cm, daily: daily.results, measures: measures.results });
  }

  if (path === '/api/cheer' && method === 'POST') {
    const partner = await env.DB.prepare('SELECT id FROM users WHERE couple_id = ? AND id != ? LIMIT 1').bind(me.couple_id, me.id).first();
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

  // ---------- casal ----------
  if (path === '/api/couple' && method === 'GET') {
    const c = await env.DB.prepare('SELECT id, name, join_code, created_at FROM couples WHERE id = ?').bind(me.couple_id).first();
    const members = (await env.DB.prepare('SELECT name FROM users WHERE couple_id = ? ORDER BY id').bind(me.couple_id).all()).results.map((m) => m.name);
    return json({ name: c.name, created_at: c.created_at, members, join_code: members.length < 2 ? showCode(c.join_code) : null });
  }
  if (path === '/api/couple' && method === 'PUT') {
    const name = String(body.name || '').trim().slice(0, 40);
    if (!name) return err('Dê um nome ao casal');
    await env.DB.prepare('UPDATE couples SET name = ? WHERE id = ?').bind(name, me.couple_id).run();
    return json({ ok: true });
  }
  if (path === '/api/couple/code' && method === 'POST') { // gera outro código do par (invalida o anterior)
    const n = (await env.DB.prepare('SELECT COUNT(*) AS c FROM users WHERE couple_id = ?').bind(me.couple_id).first()).c;
    if (n >= 2) return err('O casal já está completo 💑');
    const code = makeCode('PAR');
    await env.DB.prepare('UPDATE couples SET join_code = ? WHERE id = ?').bind(code, me.couple_id).run();
    return json({ join_code: showCode(code) });
  }

  // ---------- administração: só o administrador convida novos casais ----------
  // O administrador NÃO vê dados de outros casais: só nome do casal e se o convite foi usado.
  if (path.startsWith('/api/admin/')) {
    if (!me.is_admin) return err('Acesso restrito', 403);
    if (path === '/api/admin/invites' && method === 'GET') {
      const rows = (await env.DB.prepare(
        `SELECT i.hint, i.note, i.created_at, i.expires_at, i.used_at, c.name AS couple_name,
           (SELECT COUNT(*) FROM users u WHERE u.couple_id = c.id) AS members
         FROM couple_invites i LEFT JOIN couples c ON c.id = i.used_by_couple ORDER BY i.created_at DESC LIMIT 50`).all()).results;
      const couples = (await env.DB.prepare('SELECT COUNT(*) AS c FROM couples').first()).c;
      return json({ invites: rows, couples });
    }
    if (path === '/api/admin/invites' && method === 'POST') {
      const code = makeCode('CSL');
      await env.DB.prepare(`INSERT INTO couple_invites (code_hash, hint, note, created_by, expires_at) VALUES (?, ?, ?, ?, datetime('now', ?))`)
        .bind(await sha256(code), code.slice(-4), String(body.note || '').trim().slice(0, 60) || null, me.id, `+${INVITE_DAYS} days`).run();
      return json({ code: showCode(code), expires_days: INVITE_DAYS });
    }
    if (path === '/api/admin/invites/revoke' && method === 'POST') {
      await env.DB.prepare(`UPDATE couple_invites SET expires_at = datetime('now') WHERE hint = ? AND used_at IS NULL`).bind(String(body.hint || '')).run();
      return json({ ok: true });
    }
  }

  return err('Rota não encontrada', 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      try { await ensureSchema(env); return await api(req, env, url.pathname); }
      catch (e) { console.error(e); return err('Erro interno', 500); }
    }
    return env.ASSETS.fetch(req);
  },
};
