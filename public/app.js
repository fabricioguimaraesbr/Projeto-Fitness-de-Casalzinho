// Casalzinho Fit — front-end (JS puro, sem build)
const $app = document.getElementById('app');
const S = { tab: 'hoje', state: null, session: null };

// ---------- utilidades ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (v, d = 0) => (v == null ? '—' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }));
const pct = (v, t) => Math.max(0, Math.min(100, t ? (100 * v) / t : 0));
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const dBR = (ds) => ds.slice(8, 10) + '/' + ds.slice(5, 7);

async function api(path, opts = {}) {
  const r = await fetch(path, { method: opts.method || (opts.body ? 'POST' : 'GET'), headers: opts.body ? { 'content-type': 'application/json' } : {}, body: opts.body ? JSON.stringify(opts.body) : undefined, credentials: 'same-origin' });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Algo deu errado');
  return data;
}
let toastT;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2800);
}
const pclass = (id) => (S.state && S.state.game && Object.keys(S.state.game.person).map(Number).sort((a, b) => a - b).indexOf(id) === 1 ? 'p1' : 'p0');

function bindShare(el) {
  el.querySelectorAll('[data-share]').forEach((b) => (b.onclick = async () => {
    const code = b.dataset.share;
    const text = `Bora fazer o desafio fitness comigo? 💪 Crie sua conta em ${location.origin} com o código ${code}`;
    try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); toast('Copiado! 📋'); } } catch {}
  }));
}

// ---------- autenticação ----------
async function boot() {
  try {
    S.session = await api('/api/session');
    if (!S.session.user) return renderAuth(S.session.needsSetup ? 'register' : 'login');
    await loadState();
    render();
  } catch (e) { $app.innerHTML = `<div class="auth"><p>${esc(e.message)}</p></div>`; }
}

function renderAuth(mode) {
  $app.innerHTML = `
  <div class="auth">
    <div class="logo">💞</div>
    <h1>Casalzinho Fit</h1>
    <p class="muted" style="text-align:center;margin:0">Saúde em dupla: missões, níveis e torcida.</p>
    <div class="seg"><button data-m="login" class="${mode === 'login' ? 'on' : ''}">Entrar</button><button data-m="register" class="${mode === 'register' ? 'on' : ''}">Criar conta</button></div>
    <form id="f" class="card">
      ${mode === 'register' ? `
        <label class="f">Código de convite<input name="code" required autocomplete="off" autocapitalize="characters" placeholder="CSL-XXXX-XXXX ou PAR-XXXX-XXXX"></label>
        <div class="muted small">Recebeu um <b>convite de casal</b> (CSL-…)? Você cria o casal de vocês. Recebeu o <b>código do seu par</b> (PAR-…)? Você entra no casal dele(a).</div>
        <label class="f">Nome do casal <span class="muted">(só se for criar o casal)</span><input name="couple_name" placeholder="ex.: Casalzinho Sunshine" maxlength="40"></label>
        <label class="f">Seu nome<input name="name" required></label>
        <div class="grid2">
          <label class="f">Altura (cm)<input name="height_cm" inputmode="decimal" required></label>
          <label class="f">Sexo<select name="sex"><option value="M">Masculino</option><option value="F">Feminino</option></select></label>
        </div>
        <label class="f">Ano de nascimento<input name="birth_year" inputmode="numeric"></label>
        <label class="f">Sua média de passos por dia<input name="avg_steps" inputmode="numeric" placeholder="app Saúde → Passos → A (ano)"></label>
        <div class="muted small">A meta inicial vai ser 30% acima da sua média, e sobe aos poucos.</div>` : ''}
      <label class="f">E-mail<input name="email" type="email" autocomplete="username" required></label>
      <label class="f">Senha<input name="password" type="password" autocomplete="${mode === 'register' ? 'new-password' : 'current-password'}" minlength="8" required></label>
      <button class="btn">${mode === 'register' ? 'Criar conta' : 'Entrar'}</button>
    </form>
  </div>`;
  $app.querySelectorAll('.seg button').forEach((b) => (b.onclick = () => renderAuth(b.dataset.m)));
  document.getElementById('f').onsubmit = async (ev) => {
    ev.preventDefault();
    const body = Object.fromEntries(new FormData(ev.target));
    try {
      const r = await api(mode === 'register' ? '/api/register' : '/api/login', { body });
      if (r.created && r.created !== 'join') { S.tab = 'ajustes'; setTimeout(() => toast('Casal criado! 💞 Agora mande o código do par pra ela(e).'), 400); }
      boot();
    }
    catch (e) { toast(e.message); }
  };
}

async function loadState() { S.state = await api('/api/state'); }

// ---------- shell ----------
const TABS = [['hoje', '🏠', 'Hoje'], ['lancar', '➕', 'Lançar'], ['evolucao', '📈', 'Evolução'], ['conquistas', '🏆', 'Conquistas'], ['ajustes', '⚙️', 'Ajustes']];
function render() {
  const view = { hoje: viewHoje, lancar: viewLancar, evolucao: viewEvolucao, conquistas: viewConquistas, ajustes: viewAjustes }[S.tab];
  $app.innerHTML = `<main class="page" id="page"></main>
    <nav class="tabs">${TABS.map(([id, ic, l]) => `<button data-t="${id}" class="${S.tab === id ? 'on' : ''}"><span>${ic}</span>${l}</button>`).join('')}</nav>`;
  $app.querySelectorAll('nav.tabs button').forEach((b) => (b.onclick = async () => {
    S.tab = b.dataset.t;
    if (S.tab === 'hoje') await loadState().catch(() => {});
    render(); window.scrollTo(0, 0);
  }));
  view(document.getElementById('page'));
}

// ---------- HOJE ----------
function metric(label, value, target, unit, cls, digits = 0) {
  return `<div class="metric"><div class="top"><span>${label}</span><b>${fmt(value, digits)}${target != null ? ` / ${fmt(target, digits)}` : ''}${unit}</b></div>
    <div class="bar thin ${value >= target ? 'good' : cls}"><i style="width:${pct(value || 0, target)}%"></i></div></div>`;
}
function personCard(p, isMe) {
  const r = p.today.row || {};
  const cls = pclass(p.id);
  return `<section class="card person ${cls}">
    <div class="row between"><div><h2>${isMe ? 'Você' : esc(p.name)}</h2><div class="muted small">Nv ${p.level.level} · ${p.level.title}</div></div>
      <div class="chip">+${p.today.xp.total} XP</div></div>
    ${metric('👣 Passos', r.steps || 0, p.goals.step_goal, '', cls)}
    ${metric('⏱️ Exercício', r.exercise_min || 0, 30, ' min', cls)}
    ${metric('😴 Sono', r.sleep_h || 0, p.goals.sleep_goal, ' h', cls, 1)}
    <div class="row between small"><span>🏋️ Força hoje</span><b>${(r.strength_sessions || 0) >= 1 ? '✅ feito' : '—'}</b></div>
    <div class="row between small"><span>🫀 Cardio hoje</span><b>${(r.cardio_min || 0) >= 20 ? `✅ ${r.cardio_min} min` : (r.cardio_min ? `${r.cardio_min} min` : '—')}</b></div>
    <div class="row between small"><span>🥗 No plano alimentar</span><b>${r.diet_ok ? '✅' : '—'}</b></div>
    <div class="row between small muted"><span>Semana: força ${p.week.strength}/${p.goals.strength_goal} · cardio ${p.week.cardio}/${p.goals.cardio_goal}</span><span>🥗 ${p.week.dietDays}/5</span></div>
  </section>`;
}

function viewHoje(el) {
  const { me, partner, game, inbox } = S.state;
  const P = game.person, mine = P[me.id], other = partner && P[partner.id];
  const c = game.couple;
  const first = me.name.split(' ')[0];
  let html = `<div class="hello"><div><div class="muted small">${new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</div><h1>Oi, ${esc(first)}!</h1></div><div class="level-badge" title="Seu nível">${mine.level.level}</div></div>`;

  if (inbox.length) {
    html += `<section class="card inbox pop"><h2>📣 Torcida pra você</h2>${inbox.map((m) => `<div><b>${esc(m.from_name)}:</b> ${esc(m.message)}</div>`).join('')}
      <button class="btn ghost small" id="seen">Valeu! ❤️</button></section>`;
  }

  if (c) {
    const s = c.streak;
    html += `<section class="card couple-head">
      <div class="row between"><div><div class="muted small">Nível do casal</div><h2>${c.level.level} · ${c.level.title}</h2></div>
        <div style="text-align:right"><div class="streak">🔥 ${s.streak}</div><div class="muted small">dias juntos</div></div></div>
      <div class="bar"><i style="width:${c.level.progress * 100}%"></i></div>
      <div class="chips"><span class="chip">🛡️ Escudos: ${s.shields}/2</span><span class="chip">🏅 Recorde: ${s.best} dias</span>
        <span class="chip">${s.todayDone ? '✅ Hoje os dois já estão ativos' : '⏳ Falta alguém se mexer hoje'}</span></div>
    </section>`;
    const m = c.mission;
    html += `<section class="card"><div class="row between"><h2>🎯 Missão da semana</h2><span class="chip">${m.done}/${m.objectives.length}</span></div>
      ${m.objectives.map((o) => `<div class="obj ${o.done ? 'done' : ''}"><span class="ic">${o.done ? '✅' : o.icon}</span><span class="lbl">${o.label}</span><b class="small">${o.value}/${o.target}</b>
        <div class="bar thin ${o.done ? 'good' : ''}"><i style="width:${pct(o.value, o.target)}%"></i></div></div>`).join('')}
      <div class="muted small">Cada missão vale +50 XP pra cada um. Completar todas abre o 🎁 baú (+100 XP cada).</div></section>`;
  } else {
    html += `<section class="card"><h2>💌 Falta seu par!</h2><div class="muted small">Mande este código pra ela(e) criar a conta. As missões do casal começam quando os dois estiverem aqui.</div>
      ${S.state.couple.join_code ? `<div class="token" style="font-size:1.2rem;text-align:center">${esc(S.state.couple.join_code)}</div><button class="btn" data-share="${esc(S.state.couple.join_code)}">Compartilhar código</button>` : ''}</section>`;
  }

  if (mine.suggestion) {
    html += `<section class="card"><h2>📶 Sugestão de meta</h2><div class="small">${esc(mine.suggestion.why)}</div>
      <button class="btn small" id="acc">Ajustar passos para ${fmt(mine.suggestion.step_goal)}</button></section>`;
  }

  html += `<div class="persons">${personCard(mine, true)}${other ? personCard(other, false) : ''}</div>`;

  if (other) {
    const pn = esc(other.name.split(' ')[0]);
    const msgs = ['Bora que hoje é dia! 💪', 'Tô orgulhoso(a) de você ❤️', 'Vamos caminhar juntos? 🚶', 'Você consegue, falta pouco! 🔥'];
    html += `<section class="card"><h2>📣 Mandar força pra ${pn}</h2>
      ${!other.today.active ? `<div class="small muted">${pn} ainda não fechou o dia ativo. Que tal um empurrãozinho, ou fazer algo juntos?</div>` : `<div class="small muted">${pn} já está ativo(a) hoje. Comemora com ela(e)!</div>`}
      <div class="cheers">${msgs.map((t) => `<button class="btn ghost small" data-cheer="${esc(t)}">${esc(t)}</button>`).join('')}</div>
      <div class="row"><input id="cheerTxt" placeholder="Escreva sua mensagem…" maxlength="140"><button class="btn small" id="cheerGo">Enviar</button></div></section>`;
  }

  if (c && c.duel) {
    html += `<section class="card"><h2>⚔️ Duelo da semana</h2><div class="muted small">% das metas pessoais cumpridas. Cada um compete contra a própria meta.</div>
      ${c.duel.map((d) => `<div class="metric"><div class="top"><span><i class="dot ${pclass(d.id)}"></i> ${esc(d.name)}</span><b>${d.score}%</b></div><div class="bar thin ${pclass(d.id)}"><i style="width:${d.score}%"></i></div></div>`).join('')}</section>`;
  }

  const w = mine.week;
  html += `<section class="card"><h2>📅 Sua semana</h2>
    ${metric('❤️ Exercício (OMS: 150 min)', w.exercise_min, 150, ' min', pclass(me.id))}
    ${metric('🏋️ Treinos de força', w.strength, mine.goals.strength_goal, '', pclass(me.id))}
    ${metric('🫀 Dias de cardio (20+ min)', w.cardio, mine.goals.cardio_goal, '', pclass(me.id))}
    ${metric('🥗 Dias no plano alimentar', w.dietDays, 5, '', pclass(me.id))}
    ${metric('👣 Dias na meta de passos', w.stepGoalDays, 5, '', pclass(me.id))}
    <div class="muted small">XP da semana: <b>${fmt(w.xp)}</b> · Faltam ${fmt(mine.level.next - mine.level.xp)} XP para o nível ${mine.level.level + 1}</div></section>`;

  el.innerHTML = html;
  bindShare(el);
  el.querySelector('#seen')?.addEventListener('click', async () => { await api('/api/cheers/seen', { body: {} }); S.state.inbox = []; render(); });
  el.querySelector('#acc')?.addEventListener('click', async () => { await api('/api/me', { method: 'PUT', body: { step_goal: mine.suggestion.step_goal } }); await loadState(); render(); toast('Meta atualizada! 🚀'); });
  const send = async (message) => { try { await api('/api/cheer', { body: { message } }); toast('Força enviada! 📣'); await loadState(); render(); } catch (e) { toast(e.message); } };
  el.querySelectorAll('[data-cheer]').forEach((b) => (b.onclick = () => send(b.dataset.cheer)));
  el.querySelector('#cheerGo')?.addEventListener('click', () => { const v = el.querySelector('#cheerTxt').value.trim(); if (v) send(v); });
}

// ---------- LANÇAR ----------
async function viewLancar(el) {
  const d0 = S.lancarDate || today();
  el.innerHTML = `<h1>Lançar</h1>
  <form id="lf" class="card">
    <label class="f">Dia<input type="date" name="date" value="${d0}" max="${today()}"></label>
    <h2>Atividade</h2>
    <div class="grid2">
      <label class="f">👣 Passos<input name="steps" inputmode="numeric" placeholder="ex.: 8500"></label>
      <label class="f">⏱️ Exercício (min)<input name="exercise_min" inputmode="numeric" placeholder="anel verde"></label>
      <label class="f">🫀 Cardio (min)<input name="cardio_min" inputmode="numeric" placeholder="caminhada, bike…"></label>
      <label class="f">😴 Sono (h)<input name="sleep_h" inputmode="decimal" placeholder="ex.: 7,5"></label>
      <label class="f">🔥 Calorias ativas<input name="active_kcal" inputmode="numeric"></label>
    </div>
    <label class="toggle"><span>🏋️ Fiz treino de força hoje</span><input type="checkbox" name="strength"></label>
    <h2>Alimentação</h2>
    <label class="toggle"><span>🥗 Fiquei no plano alimentar<br><span class="muted small">sem exageros, porções do plano</span></span><input type="checkbox" name="diet_ok"></label>
    <label class="toggle"><span>🍗 Bati a meta de proteína</span><input type="checkbox" name="protein_ok"></label>
    <h2>Medidas <span class="muted small">(1x por semana é o ideal)</span></h2>
    <div class="grid2">
      <label class="f">⚖️ Peso (kg)<input name="weight_kg" inputmode="decimal"></label>
      <label class="f">📏 Cintura (cm)<input name="waist_cm" inputmode="decimal" placeholder="na altura do umbigo"></label>
      <label class="f">🫀 VO₂máx<input name="vo2max" inputmode="decimal" placeholder="Apple Watch"></label>
      <label class="f">% Gordura<input name="body_fat_pct" inputmode="decimal"></label>
    </div>
    <button class="btn">Salvar</button>
    <div class="muted small">Dica: configure o Atalho do iPhone (Ajustes → Atalho) para os dados do Saúde chegarem sozinhos. Aqui você completa o que faltar.</div>
  </form>`;
  const f = el.querySelector('#lf');
  const fill = async (d) => {
    const r = await api('/api/day?date=' + d);
    const v = { ...(r.daily || {}), ...(r.measures || {}) };
    for (const k of ['steps', 'exercise_min', 'cardio_min', 'sleep_h', 'active_kcal', 'weight_kg', 'waist_cm', 'vo2max', 'body_fat_pct'])
      f.elements[k].value = v[k] != null ? String(v[k]).replace('.', ',') : '';
    f.elements.strength.checked = (v.strength_sessions || 0) >= 1;
    f.elements.diet_ok.checked = !!v.diet_ok; f.elements.protein_ok.checked = !!v.protein_ok;
  };
  f.elements.date.onchange = (e) => { S.lancarDate = e.target.value; fill(e.target.value); };
  fill(d0).catch(() => {});
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const body = {};
    for (const [k, v] of new FormData(f)) if (v !== '' && !['strength', 'diet_ok', 'protein_ok'].includes(k)) body[k] = v;
    body.strength = f.elements.strength.checked;
    body.diet_ok = f.elements.diet_ok.checked; body.protein_ok = f.elements.protein_ok.checked;
    try {
      const before = S.state.game.person[S.state.me.id].level;
      await api('/api/log', { body });
      await loadState();
      const after = S.state.game.person[S.state.me.id].level;
      toast(after.level > before.level ? `🎉 Subiu para o nível ${after.level}!` : `Salvo! +${after.xp - before.xp} XP`);
    } catch (e) { toast(e.message); }
  };
}

// ---------- EVOLUÇÃO ----------
function lineChart(points, { color = 'var(--couple)', unit = '', digits = 1, ref = null, height = 170 } = {}) {
  if (points.length < 2) return `<div class="muted small">Precisa de pelo menos 2 registros para desenhar a linha.</div>`;
  const W = 340, H = height, L = 36, R = 8, T = 10, B = 22;
  const ys = points.map((p) => p.y).concat(ref ? [ref.y] : []);
  let lo = Math.min(...ys), hi = Math.max(...ys);
  const pad = (hi - lo) * 0.15 || 1; lo -= pad; hi += pad;
  const t0 = new Date(points[0].x).getTime(), t1 = new Date(points.at(-1).x).getTime() || t0 + 1;
  const X = (x) => L + ((new Date(x).getTime() - t0) / Math.max(1, t1 - t0)) * (W - L - R);
  const Y = (y) => T + (1 - (y - lo) / (hi - lo)) * (H - T - B);
  const step = (hi - lo) / 3, mag = step > 500 ? 100 : step > 5 ? 1 : 0.1;
  const ticks = [0, 1, 2, 3].map((i) => Math.round((lo + step * i) / mag) * mag);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join('');
  const id = 'c' + Math.random().toString(36).slice(2, 8);
  const svg = `<svg viewBox="0 0 ${W} ${H}" role="img">
    <g class="grid">${ticks.map((t) => `<line x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}"/>`).join('')}</g>
    <g class="axis">${ticks.map((t) => `<text x="${L - 6}" y="${Y(t) + 4}" text-anchor="end">${fmt(t, digits > 0 && hi - lo < 10 ? 1 : 0)}</text>`).join('')}
      <text x="${L}" y="${H - 4}">${dBR(points[0].x)}</text><text x="${W - R}" y="${H - 4}" text-anchor="end">${dBR(points.at(-1).x)}</text></g>
    ${ref ? `<line class="ref" x1="${L}" x2="${W - R}" y1="${Y(ref.y)}" y2="${Y(ref.y)}"/><text class="ref-l" x="${L + 4}" y="${Y(ref.y) - 5}">${esc(ref.label)}</text>` : ''}
    <path d="${path}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    ${points.length <= 40 ? points.map((p) => `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="4" fill="${color}" stroke="var(--surface-1)" stroke-width="2"/>`).join('') : ''}
    <line class="cross" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="var(--text-secondary)" stroke-width="1" style="display:none"/>
    <circle class="hdot" r="5" fill="${color}" stroke="var(--surface-1)" stroke-width="2" style="display:none"/>
    <rect x="${L}" y="0" width="${W - L - R}" height="${H}" fill="transparent"/>
  </svg><div class="tip"></div>`;
  setTimeout(() => {
    const box = document.getElementById(id); if (!box) return;
    const sv = box.querySelector('svg'), tip = box.querySelector('.tip'), cr = sv.querySelector('.cross'), hd = sv.querySelector('.hdot');
    const move = (ev) => {
      const r = sv.getBoundingClientRect(), sx = ((ev.clientX - r.left) / r.width) * W;
      let best = points[0]; for (const p of points) if (Math.abs(X(p.x) - sx) < Math.abs(X(best.x) - sx)) best = p;
      const px = X(best.x), py = Y(best.y);
      cr.setAttribute('x1', px); cr.setAttribute('x2', px); cr.style.display = ''; hd.setAttribute('cx', px); hd.setAttribute('cy', py); hd.style.display = '';
      tip.style.display = 'block'; tip.style.left = (px / W) * r.width + 'px'; tip.style.top = (py / H) * r.height + 'px';
      tip.innerHTML = `<b>${fmt(best.y, digits)}${unit}</b> <span class="muted">${dBR(best.x)}</span>`;
    };
    const hide = () => { tip.style.display = 'none'; cr.style.display = 'none'; hd.style.display = 'none'; };
    sv.addEventListener('pointermove', move); sv.addEventListener('pointerdown', move); sv.addEventListener('pointerleave', hide);
  });
  return `<div class="chart" id="${id}">${svg}</div>`;
}
function movingAvg(rows, key, win = 7) {
  const m = new Map(rows.map((r) => [r.date, r[key]]));
  if (!rows.length) return [];
  const out = []; const start = rows[0].date, end = rows.at(-1).date;
  const add = (ds, n) => { const d = new Date(ds + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  for (let d = add(start, win - 1); d <= end; d = add(d, 1)) {
    let s = 0, c = 0; for (let i = 0; i < win; i++) { const v = m.get(add(d, -i)); if (v != null) { s += v; c++; } }
    if (c >= Math.ceil(win / 2)) out.push({ x: d, y: s / c });
  }
  return out;
}

async function viewEvolucao(el) {
  const days = S.evoDays || 90;
  el.innerHTML = `<div class="row between"><h1>Evolução</h1>
    <select id="per" style="width:auto">${[30, 90, 180, 365].map((d) => `<option value="${d}" ${d === days ? 'selected' : ''}>${d} dias</option>`).join('')}</select></div><div id="evo" class="muted">Carregando…</div>`;
  el.querySelector('#per').onchange = (e) => { S.evoDays = +e.target.value; viewEvolucao(el); };
  const h = await api('/api/history?days=' + days);
  const me = S.state.game.person[S.state.me.id];
  const color = `var(--${pclass(S.state.me.id)})`;
  const W = h.measures.filter((m) => m.weight_kg).map((m) => ({ x: m.date, y: m.weight_kg }));
  const C = h.measures.filter((m) => m.waist_cm).map((m) => ({ x: m.date, y: m.waist_cm }));
  const V = h.measures.filter((m) => m.vo2max).map((m) => ({ x: m.date, y: m.vo2max }));
  const b = me.body || {};
  const dw = b.weight && b.firstWeight && b.weight.date !== b.firstWeight.date ? b.weight.weight_kg - b.firstWeight.weight_kg : null;
  const dc = b.waist && b.firstWaist && b.waist.date !== b.firstWaist.date ? b.waist.waist_cm - b.firstWaist.waist_cm : null;
  const sign = (v, d) => (v == null ? '' : (v > 0 ? '+' : '') + fmt(v, d));
  el.querySelector('#evo').outerHTML = `
  <div class="grid2">
    <div class="tile"><span class="muted small">Peso atual</span><span class="v">${fmt(b.weight?.weight_kg, 1)} kg</span><span class="small muted">${dw == null ? 'primeira medida' : sign(dw, 1) + ' kg desde o início'}</span></div>
    <div class="tile"><span class="muted small">Cintura / altura</span><span class="v">${b.whtr ? fmt(b.whtr, 2) : '—'}</span><span class="small muted">${b.whtr ? (b.whtr < 0.5 ? `✅ zona saudável · meta: ${fmt(me.goals.waist_goal_cm, 1)} cm` : `meta: &lt; 0,50 (${fmt(me.goals.waist_goal_cm, 1)} cm)`) : 'registre a cintura'}</span></div>
  </div>
  ${(() => { const pc = b.pace; if (!pc) return '<div class="tile"><span class="muted small">Ritmo de perda de peso</span><span class="small muted">Pese-se pelo menos 3 vezes em 2 semanas para calcular.</span></div>';
    const lab = { ideal: '✅ no ritmo ideal', rapido: '⚠️ rápido demais: risco de perder músculo', lento: '🐢 devagar: revise o plano alimentar', subindo: '📈 subindo: revise o plano alimentar' }[pc.zone];
    return `<div class="tile"><span class="muted small">Ritmo de perda de peso (últimas 4 semanas)</span><span class="v">${sign(pc.kgPerWeek, 2)} kg/sem</span><span class="small">${lab}</span><span class="small muted">Faixa ideal: ${fmt(pc.ideal[0], 1)} a ${fmt(pc.ideal[1], 1)} kg/semana (0,5% a 1% do peso)</span></div>`; })()}
  <section class="card"><h2>📏 Cintura (cm) <span class="muted small">${dc == null ? '' : sign(dc, 1) + ' cm'}</span></h2>${lineChart(C, { color, unit: ' cm', ref: me.goals.waist_goal_cm ? { y: me.goals.waist_goal_cm, label: 'meta ' + fmt(me.goals.waist_goal_cm, 1) } : null })}</section>
  <section class="card"><h2>⚖️ Peso (kg)</h2>${lineChart(W, { color, unit: ' kg' })}
    <div class="muted small">Ganhando massa e perdendo gordura, o peso pode até parar. Por isso a cintura é o melhor termômetro.</div></section>
  <section class="card"><h2>👣 Passos (média de 7 dias)</h2>${lineChart(movingAvg(h.daily, 'steps'), { color, digits: 0, ref: { y: me.goals.step_goal, label: 'meta ' + fmt(me.goals.step_goal) } })}</section>
  <section class="card"><h2>😴 Sono (média de 7 dias, h)</h2>${lineChart(movingAvg(h.daily, 'sleep_h'), { color, unit: ' h', ref: { y: me.goals.sleep_goal, label: 'meta' } })}</section>
  ${V.length ? `<section class="card"><h2>🫀 VO₂máx</h2>${lineChart(V, { color })}<div class="muted small">Condicionamento cardiorrespiratório: um dos marcadores mais fortes de longevidade.</div></section>` : ''}`;
}

// ---------- CONQUISTAS ----------
function viewConquistas(el) {
  const me = S.state.game.person[S.state.me.id];
  const got = me.badges.filter((b) => b.got).length;
  const r = me.records;
  el.innerHTML = `<h1>Conquistas</h1>
  <section class="card"><div class="row between"><h2>Nível ${me.level.level} · ${me.level.title}</h2><span class="chip">${fmt(me.level.xp)} XP</span></div>
    <div class="bar ${pclass(S.state.me.id)}"><i style="width:${me.level.progress * 100}%"></i></div>
    <div class="muted small">${fmt(me.level.next - me.level.xp)} XP para o próximo nível</div></section>
  <section class="card"><div class="row between"><h2>Medalhas</h2><span class="chip">${got}/${me.badges.length}</span></div>
    <div class="badges">${me.badges.map((b) => `<div class="badge ${b.got ? '' : 'off'}"><span class="i">${b.icon}</span><b>${esc(b.name)}</b><small>${esc(b.desc)}</small></div>`).join('')}</div></section>
  <section class="card"><h2>🏅 Seus recordes</h2>
    <div class="grid2">
      <div class="tile"><span class="muted small">Mais passos num dia</span><span class="v">${fmt(r.bestSteps)}</span></div>
      <div class="tile"><span class="muted small">Melhor semana</span><span class="v">${fmt(r.bestWeekXp)} XP</span></div>
      <div class="tile"><span class="muted small">Passos acumulados</span><span class="v">${fmt(r.totalSteps)}</span></div>
      <div class="tile"><span class="muted small">Dias de força</span><span class="v">${fmt(r.totalStrength)}</span></div>
    </div></section>`;
}

// ---------- AJUSTES ----------
function viewAjustes(el) {
  const u = S.state.me;
  const ingest = location.origin + '/api/ingest';
  el.innerHTML = `<h1>Ajustes</h1>
  <form id="pf" class="card"><h2>Perfil e metas</h2>
    <div class="grid2">
      <label class="f">Nome<input name="name" value="${esc(u.name)}"></label>
      <label class="f">Altura (cm)<input name="height_cm" inputmode="decimal" value="${u.height_cm ?? ''}"></label>
      <label class="f">👣 Meta de passos/dia<input name="step_goal" inputmode="numeric" value="${u.step_goal}"></label>
      <label class="f">🏋️ Treinos de força/semana<input name="strength_goal" inputmode="numeric" value="${u.strength_goal}"></label>
      <label class="f">🫀 Dias de cardio/semana<input name="cardio_goal" inputmode="numeric" value="${u.cardio_goal ?? 3}"></label>
      <label class="f">😴 Meta de sono (h)<input name="sleep_goal" inputmode="decimal" value="${String(u.sleep_goal).replace('.', ',')}"></label>
      <label class="f">📏 Meta de cintura (cm)<input name="waist_goal_cm" inputmode="decimal" placeholder="automática" value="${u.waist_goal_cm ?? ''}"></label>
    </div>
    <label class="toggle"><span>⚔️ Topo duelo semanal<br><span class="muted small">Só aparece se os dois ligarem. Sem pressão 😉</span></span><input type="checkbox" name="compete" ${u.compete ? 'checked' : ''}></label>
    <button class="btn">Salvar</button></form>

  <section class="card" id="coupleBox"><h2>💞 Seu casal</h2><div class="muted small">Carregando…</div></section>
  ${u.is_admin ? `<section class="card" id="adminBox"><h2>🗝️ Convidar outro casal</h2>
    <div class="muted small">Cada convite cria um casal novo e independente: um casal não vê nada do outro, nem você vê os dados deles. O convite vale 30 dias e só pode ser usado uma vez.</div>
    <div class="row"><input id="invNote" placeholder="Pra quem? (ex.: Ana e Pedro)" maxlength="60"><button class="btn small" id="invGo">Gerar</button></div>
    <div id="invNew"></div><div id="invList" class="small"></div></section>` : ''}

  <section class="card"><h2>📲 Atalho do iPhone (Saúde)</h2>
    <div class="small muted">Gere seu token pessoal e cole no Atalho. O guia completo está em docs/ATALHO-IPHONE.md no repositório.</div>
    <div class="small">Endereço: <span class="token">${esc(ingest)}</span></div>
    <div id="tok"></div>
    <button class="btn ghost" id="gen">${u.has_token ? 'Gerar novo token (invalida o anterior)' : 'Gerar token'}</button></section>

  <form id="pw" class="card"><h2>Trocar senha</h2>
    <label class="f">Nova senha<input type="password" name="new_password" minlength="8" autocomplete="new-password"></label>
    <button class="btn ghost">Trocar</button></form>
  <button class="btn ghost" id="out">Sair</button>`;
  el.querySelector('#pf').onsubmit = async (ev) => {
    ev.preventDefault();
    const body = Object.fromEntries(new FormData(ev.target));
    body.compete = ev.target.elements.compete.checked;
    if (body.waist_goal_cm === '') body.waist_goal_cm = null;
    try { await api('/api/me', { method: 'PUT', body }); await refreshMe(); toast('Salvo ✅'); } catch (e) { toast(e.message); }
  };
  el.querySelector('#gen').onclick = async () => {
    const { token } = await api('/api/token', { body: {} });
    el.querySelector('#tok').innerHTML = `<div class="small">Seu token (copie agora, ele não aparece de novo):</div><div class="token">${token}</div>`;
    S.state.me.has_token = true;
  };
  el.querySelector('#pw').onsubmit = async (ev) => {
    ev.preventDefault();
    try { await api('/api/me', { method: 'PUT', body: Object.fromEntries(new FormData(ev.target)) }); ev.target.reset(); toast('Senha trocada 🔒'); } catch (e) { toast(e.message); }
  };
  el.querySelector('#out').onclick = async () => { await api('/api/logout', { body: {} }); S.state = null; S.tab = 'hoje'; boot(); };
  loadCouple(el);
  if (u.is_admin) loadInvites(el);
}

async function loadCouple(el) {
  const box = el.querySelector('#coupleBox');
  const c = await api('/api/couple');
  box.innerHTML = `<h2>💞 Seu casal</h2>
    <div class="row"><input id="cName" value="${esc(c.name)}" maxlength="40"><button class="btn small ghost" id="cSave">Salvar</button></div>
    <div class="small">Membros: <b>${c.members.map(esc).join(' e ')}</b></div>
    ${c.join_code ? `<div class="small muted">Código para seu par entrar (só funciona até o casal ficar completo):</div>
      <div class="token" style="font-size:1.2rem;text-align:center">${esc(c.join_code)}</div>
      <div class="row"><button class="btn small" data-share="${esc(c.join_code)}">Compartilhar</button><button class="btn small ghost" id="cNew">Gerar outro código</button></div>`
      : '<div class="small muted">🔒 Casal completo: ninguém mais consegue entrar.</div>'}`;
  bindShare(box);
  box.querySelector('#cSave').onclick = async () => { await api('/api/couple', { method: 'PUT', body: { name: box.querySelector('#cName').value } }); toast('Nome salvo ✅'); };
  box.querySelector('#cNew')?.addEventListener('click', async () => { await api('/api/couple/code', { body: {} }); loadCouple(el); });
}

async function loadInvites(el) {
  const box = el.querySelector('#adminBox');
  const render = async () => {
    const r = await api('/api/admin/invites');
    box.querySelector('#invList').innerHTML = `<div class="muted">${r.couples} casal(is) no app</div>` + r.invites.map((i) => {
      const used = i.used_at, expired = !used && i.expires_at < new Date().toISOString().replace('T', ' ');
      const st = used ? `✅ usado por <b>${esc(i.couple_name || '—')}</b> (${i.members}/2)` : expired ? '⌛ vencido' : `⏳ aguardando · <a href="#" data-rev="${esc(i.hint)}" style="color:var(--text-secondary)">revogar</a>`;
      return `<div class="row between" style="padding:6px 0;border-top:1px solid var(--line)"><span>…${esc(i.hint)} ${i.note ? '· ' + esc(i.note) : ''}</span><span>${st}</span></div>`;
    }).join('');
    box.querySelectorAll('[data-rev]').forEach((a) => (a.onclick = async (e) => { e.preventDefault(); await api('/api/admin/invites/revoke', { body: { hint: a.dataset.rev } }); render(); }));
  };
  box.querySelector('#invGo').onclick = async () => {
    const r = await api('/api/admin/invites', { body: { note: box.querySelector('#invNote').value } });
    box.querySelector('#invNew').innerHTML = `<div class="small">Convite criado (copie agora, ele não aparece de novo):</div>
      <div class="token" style="font-size:1.2rem;text-align:center">${esc(r.code)}</div><button class="btn small" data-share="${esc(r.code)}">Compartilhar convite</button>`;
    bindShare(box); box.querySelector('#invNote').value = ''; render();
  };
  render();
}
async function refreshMe() { await loadState(); }

boot();
