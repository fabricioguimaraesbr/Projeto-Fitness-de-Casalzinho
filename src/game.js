// Casalzinho Fit — regras do jogo (funções puras, sem banco).
// Tudo é recalculado a partir dos dados brutos, então dá pra ajustar pontuação
// a qualquer momento sem "migrar" XP. A base científica está em docs/CIENCIA.md.

export const RULES = {
  stepsXpPer100: 1,          // 1 XP a cada 100 passos
  stepsCap: 15000,           // acima disso não pontua mais (evita "farmar")
  stepGoalBonus: 40,
  exerciseCapMin: 90,        // 1 XP por minuto de exercício, até 90
  exerciseDailyBonusMin: 30, // 30 min/dia ≈ 150 min/semana em 5 dias (OMS)
  exerciseDailyBonus: 20,
  strengthXp: 60,            // por dia com treino de força
  cardioMinSession: 20,      // dia de cardio = 20 min ou mais de treino aeróbico
  cardioXp: 50,
  dietXp: 40,                // dia dentro do plano alimentar (déficit leve)
  proteinXp: 20,             // bateu a meta de proteína
  sleepXp: 30,               // noite dentro da meta
  sleepNearXp: 10,           // até 1h abaixo da meta
  cheerXp: 5, cheerMaxPerDay: 3,
  weekly: { who150: 100, strengthGoal: 100, cardioGoal: 100, stepDays5: 80, diet5: 100, weight: 15, waist: 25 },
  mission: { perObjective: 50, chest: 100 },
  stepGoalMax: 10000,        // benefício de mortalidade estabiliza ~8–10 mil (<60 anos)
  stepGoalStep: 500,
  shieldEvery: 7, shieldMax: 2,
};

// ---------- datas (strings YYYY-MM-DD, sem fuso) ----------
export function addDays(ds, n) {
  const d = new Date(ds + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function weekStart(ds) { // segunda-feira
  const dow = new Date(ds + 'T12:00:00Z').getUTCDay(); // 0=dom
  return addDays(ds, -((dow + 6) % 7));
}
export function daysBetween(a, b) {
  return Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 86400000);
}
export function todayBR(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(now);
}

// ---------- níveis ----------
const TITLES = ['Primeiro Passo', 'Em Movimento', 'Ritmo Firme', 'Constante', 'Determinado',
  'Forte', 'Resistente', 'Atleta de Casa', 'Inabalável', 'Lenda da Longevidade'];

export function levelInfo(xp, k = 250) { // limiar do nível L = k·L·(L−1)
  let L = 1;
  while (k * (L + 1) * L <= xp) L++;
  const floor = k * L * (L - 1), next = k * (L + 1) * L;
  return { level: L, xp, floor, next, progress: (xp - floor) / (next - floor),
    title: TITLES[Math.min(TITLES.length - 1, Math.floor((L - 1) / 2))] };
}

// ---------- dia ----------
const n = (v) => (v == null || Number.isNaN(+v) ? 0 : +v);

export function isActiveDay(u, r) {
  if (!r) return false;
  return n(r.steps) >= u.step_goal || n(r.exercise_min) >= RULES.exerciseDailyBonusMin
    || n(r.strength_sessions) >= 1 || n(r.cardio_min) >= RULES.cardioMinSession;
}

export function dayXP(u, r, cheersSent = 0) {
  const p = { passos: 0, exercicio: 0, forca: 0, cardio: 0, alimentacao: 0, sono: 0, torcida: 0 };
  if (r) {
    p.passos = Math.floor(Math.min(n(r.steps), RULES.stepsCap) / 100) * RULES.stepsXpPer100
      + (n(r.steps) >= u.step_goal ? RULES.stepGoalBonus : 0);
    p.exercicio = Math.min(n(r.exercise_min), RULES.exerciseCapMin)
      + (n(r.exercise_min) >= RULES.exerciseDailyBonusMin ? RULES.exerciseDailyBonus : 0);
    p.forca = n(r.strength_sessions) >= 1 ? RULES.strengthXp : 0;
    p.cardio = n(r.cardio_min) >= RULES.cardioMinSession ? RULES.cardioXp : 0;
    p.alimentacao = (n(r.diet_ok) ? RULES.dietXp : 0) + (n(r.protein_ok) ? RULES.proteinXp : 0);
    const s = n(r.sleep_h);
    p.sono = s >= u.sleep_goal && s <= 10 ? RULES.sleepXp : (s >= u.sleep_goal - 1 && s > 0 ? RULES.sleepNearXp : 0);
  }
  p.torcida = Math.min(cheersSent, RULES.cheerMaxPerDay) * RULES.cheerXp;
  return { total: Object.values(p).reduce((a, b) => a + b, 0), parts: p };
}

// ---------- semana ----------
export function weekStats(u, daily, measures, ws, upTo) {
  const s = { exercise_min: 0, strength: 0, cardio: 0, cardio_min: 0, dietDays: 0, proteinDays: 0, stepGoalDays: 0, sleepGoalNights: 0, steps: 0,
    activeDays: 0, weight: false, waist: false, days: 0 };
  for (let i = 0; i < 7; i++) {
    const d = addDays(ws, i);
    if (d > upTo) break;
    s.days++;
    const r = daily.get(d);
    if (r) {
      s.exercise_min += n(r.exercise_min);
      s.strength += n(r.strength_sessions) >= 1 ? 1 : 0;
      s.cardio_min += n(r.cardio_min);
      if (n(r.cardio_min) >= RULES.cardioMinSession) s.cardio++;
      if (n(r.diet_ok)) s.dietDays++;
      if (n(r.protein_ok)) s.proteinDays++;
      s.steps += n(r.steps);
      if (n(r.steps) >= u.step_goal) s.stepGoalDays++;
      if (n(r.sleep_h) >= u.sleep_goal) s.sleepGoalNights++;
      if (isActiveDay(u, r)) s.activeDays++;
    }
    const m = measures.get(d);
    if (m?.weight_kg) s.weight = true;
    if (m?.waist_cm) s.waist = true;
  }
  const W = RULES.weekly;
  s.bonus = {
    oms150: s.exercise_min >= 150 ? W.who150 : 0,
    forca: s.strength >= u.strength_goal ? W.strengthGoal : 0,
    cardio: s.cardio >= (u.cardio_goal ?? 3) ? W.cardioGoal : 0,
    alimentacao: s.dietDays >= 5 ? W.diet5 : 0,
    passos5: s.stepGoalDays >= 5 ? W.stepDays5 : 0,
    peso: s.weight ? W.weight : 0,
    cintura: s.waist ? W.waist : 0,
  };
  s.bonusTotal = Object.values(s.bonus).reduce((a, b) => a + b, 0);
  // "nota" da semana em % das metas pessoais (usada só no duelo opcional)
  const sd = Math.max(1, Math.min(7, s.days));
  s.score = Math.round(100 * (
    Math.min(1, s.stepGoalDays / Math.min(5, sd)) +
    Math.min(1, s.exercise_min / 150) +
    Math.min(1, s.strength / Math.max(1, u.strength_goal)) +
    Math.min(1, s.cardio / Math.max(1, u.cardio_goal ?? 3)) +
    Math.min(1, s.dietDays / Math.min(5, sd)) +
    Math.min(1, s.sleepGoalNights / Math.min(5, sd))) / 6);
  return s;
}

// ---------- missão semanal do casal ----------
export function coupleMission(users, ctx, ws, upTo) {
  const [a, b] = users;
  const sa = weekStats(a, ctx[a.id].daily, ctx[a.id].measures, ws, upTo);
  const sb = weekStats(b, ctx[b.id].daily, ctx[b.id].measures, ws, upTo);
  let together = 0;
  for (let i = 0; i < 7; i++) {
    const d = addDays(ws, i);
    if (d > upTo) break;
    if (isActiveDay(a, ctx[a.id].daily.get(d)) && isActiveDay(b, ctx[b.id].daily.get(d))) together++;
  }
  const objectives = [
    { id: 'forca', icon: '🏋️', label: 'Os dois batem a meta de força', value: Math.min(sa.strength, a.strength_goal) + Math.min(sb.strength, b.strength_goal), target: a.strength_goal + b.strength_goal },
    { id: 'cardio', icon: '🫀', label: 'Os dois batem a meta de cardio', value: Math.min(sa.cardio, a.cardio_goal ?? 3) + Math.min(sb.cardio, b.cardio_goal ?? 3), target: (a.cardio_goal ?? 3) + (b.cardio_goal ?? 3) },
    { id: 'dieta', icon: '🥗', label: 'Dias no plano alimentar (somados)', value: sa.dietDays + sb.dietDays, target: 10 },
    { id: 'juntos', icon: '🤝', label: 'Dias ativos juntos', value: together, target: 5 },
    { id: 'sono', icon: '😴', label: 'Noites de sono na meta (somadas)', value: sa.sleepGoalNights + sb.sleepGoalNights, target: 8 },
    { id: 'medidas', icon: '📏', label: 'Os dois se pesam na semana', value: (sa.weight ? 1 : 0) + (sb.weight ? 1 : 0), target: 2 },
  ];
  objectives.forEach((o) => { o.done = o.value >= o.target; });
  const done = objectives.filter((o) => o.done).length;
  const chest = done === objectives.length;
  return { weekStart: ws, objectives, done, chest,
    rewardEach: done * RULES.mission.perObjective + (chest ? RULES.mission.chest : 0),
    stats: { [a.id]: sa, [b.id]: sb } };
}

// ---------- sequência do casal com escudos ----------
export function coupleStreak(users, ctx, start, today) {
  let streak = 0, best = 0, shields = 0, used = 0;
  for (let d = start; d <= today; d = addDays(d, 1)) {
    const ok = users.every((u) => isActiveDay(u, ctx[u.id].daily.get(d)));
    if (ok) {
      streak++; best = Math.max(best, streak);
      if (streak % RULES.shieldEvery === 0) shields = Math.min(RULES.shieldMax, shields + 1);
    } else if (d === today) {
      // hoje ainda está valendo
    } else if (shields > 0 && streak > 0) {
      shields--; used++;
    } else {
      streak = 0;
    }
  }
  const todayDone = users.every((u) => isActiveDay(u, ctx[u.id].daily.get(today)));
  return { streak, best, shields, shieldsUsed: used, todayDone };
}

// Meta de cintura: a escolhida pela pessoa; senão metade da altura;
// quem já está abaixo disso (foco em perder gordura) mira 4 cm a menos que a primeira medida.
export function waistGoal(u, firstWaist) {
  if (u.waist_goal_cm) return u.waist_goal_cm;
  if (!u.height_cm) return null;
  const half = Math.round(u.height_cm * 5) / 10;
  if (firstWaist && firstWaist < half) return Math.round((firstWaist - 4) * 10) / 10;
  return half;
}

// Ritmo de perda de peso: inclinação (kg/semana) das pesagens dos últimos 28 dias.
// Faixa saudável usada no app: perder 0,5% a 1% do peso por semana.
export function weightPace(weights, today) {
  const from = addDays(today, -28);
  const pts = weights.filter((w) => w.date >= from).map((w) => ({ x: daysBetween(from, w.date), y: w.weight_kg }));
  if (pts.length < 3 || pts.at(-1).x - pts[0].x < 10) return null;
  const mx = pts.reduce((a, p) => a + p.x, 0) / pts.length, my = pts.reduce((a, p) => a + p.y, 0) / pts.length;
  const sxy = pts.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0), sxx = pts.reduce((a, p) => a + (p.x - mx) ** 2, 0);
  const perWeek = (sxy / sxx) * 7, w = pts.at(-1).y;
  const lo = -0.01 * w, hi = -0.005 * w; // -1% a -0,5% por semana
  const zone = perWeek < lo ? 'rapido' : perWeek <= hi ? 'ideal' : perWeek < 0 ? 'lento' : 'subindo';
  return { kgPerWeek: Math.round(perWeek * 100) / 100, ideal: [Math.round(hi * 10) / 10, Math.round(lo * 10) / 10], zone };
}

function stepDataDays(daily, ws) {
  let k = 0;
  for (let i = 0; i < 7; i++) if (n(daily.get(addDays(ws, i))?.steps) > 0) k++;
  return k;
}

// ---------- estado completo ----------
// users: [{id,name,step_goal,strength_goal,sleep_goal,height_cm,waist_goal_cm,compete}]
// rows: { daily: [...], measures: [...], cheers: [{from_user,date}] }
export function computeGame(users, rows, today) {
  const ctx = {};
  for (const u of users) ctx[u.id] = { daily: new Map(), measures: new Map(), cheers: new Map(), measureList: [] };
  for (const r of rows.daily) ctx[r.user_id]?.daily.set(r.date, r);
  for (const m of rows.measures) { ctx[m.user_id]?.measures.set(m.date, m); ctx[m.user_id]?.measureList.push(m); }
  for (const c of rows.cheers) { const m = ctx[c.from_user]?.cheers; if (m) m.set(c.date, (m.get(c.date) || 0) + 1); }
  for (const u of users) ctx[u.id].measureList.sort((x, y) => x.date.localeCompare(y.date));

  const allDates = [...rows.daily.map((r) => r.date), ...rows.measures.map((m) => m.date)].sort();
  const start = allDates[0] && allDates[0] < today ? allDates[0] : today;
  const couple = users.length === 2;
  const curWeek = weekStart(today);

  const person = {};
  for (const u of users) {
    const c = ctx[u.id];
    let xp = 0, totalSteps = 0, totalStrength = 0, totalCardio = 0, bestSteps = 0, bestWeekXp = 0, sleepRun = 0, bestSleepRun = 0;
    let weekXp = 0, curWeekXp = 0;
    for (let d = start; d <= today; d = addDays(d, 1)) {
      if (d === weekStart(d)) weekXp = 0;
      const r = c.daily.get(d);
      const x = dayXP(u, r, c.cheers.get(d) || 0).total;
      xp += x; weekXp += x;
      if (r) {
        totalSteps += n(r.steps); bestSteps = Math.max(bestSteps, n(r.steps));
        if (n(r.strength_sessions) >= 1) totalStrength++;
        if (n(r.cardio_min) >= RULES.cardioMinSession) totalCardio++;
        sleepRun = n(r.sleep_h) >= u.sleep_goal ? sleepRun + 1 : 0;
        bestSleepRun = Math.max(bestSleepRun, sleepRun);
      } else sleepRun = 0;
      const lastOfWeek = addDays(weekStart(d), 6) === d || d === today;
      if (lastOfWeek) {
        const ws = weekStats(u, c.daily, c.measures, weekStart(d), d);
        xp += ws.bonusTotal; weekXp += ws.bonusTotal;
        if (couple) { const m = coupleMission(users, ctx, weekStart(d), d); xp += m.rewardEach; weekXp += m.rewardEach; }
        bestWeekXp = Math.max(bestWeekXp, weekXp);
        if (weekStart(d) === curWeek) curWeekXp = weekXp;
      }
    }
    const today_r = c.daily.get(today) || null;
    const lastWeek = weekStats(u, c.daily, c.measures, addDays(curWeek, -7), addDays(curWeek, -1));
    let suggestion = null;
    if (start <= addDays(curWeek, -7)) {
      if (lastWeek.stepGoalDays >= 5 && u.step_goal < RULES.stepGoalMax)
        suggestion = { step_goal: Math.min(RULES.stepGoalMax, u.step_goal + RULES.stepGoalStep), why: `Você bateu a meta de passos em ${lastWeek.stepGoalDays} dias semana passada. Hora de subir um degrau!` };
      else if (lastWeek.stepGoalDays <= 1 && u.step_goal > 5000 && stepDataDays(c.daily, addDays(curWeek, -7)) >= 4)
        suggestion = { step_goal: u.step_goal - RULES.stepGoalStep, why: 'Semana difícil? Baixar um pouco a meta ajuda a manter o ritmo — consistência vale mais que intensidade.' };
    }
    const ml = c.measureList;
    const weights = ml.filter((m) => m.weight_kg), waists = ml.filter((m) => m.waist_cm);
    const lastWaist = waists.at(-1)?.waist_cm, firstWaist = waists[0]?.waist_cm;
    const whtr = lastWaist && u.height_cm ? lastWaist / u.height_cm : null;
    const cheersSentTotal = [...c.cheers.values()].reduce((a, b) => a + b, 0);

    const badges = [
      { id: 'inicio', icon: '🌱', name: 'Primeiro passo', desc: 'Fez o primeiro registro', got: c.daily.size > 0 },
      { id: 'oms', icon: '❤️', name: 'Semana OMS', desc: '150 min de exercício numa semana', got: false },
      { id: 'forca10', icon: '💪', name: 'Dez de força', desc: '10 dias de treino de força', got: totalStrength >= 10 },
      { id: 'forca50', icon: '🦾', name: 'Reserva muscular', desc: '50 dias de treino de força', got: totalStrength >= 50 },
      { id: 'forca100', icon: '🏛️', name: 'Pilar da longevidade', desc: '100 dias de treino de força', got: totalStrength >= 100 },
      { id: 'cardio10', icon: '🫀', name: 'Coração em forma', desc: '10 dias de cardio', got: totalCardio >= 10 },
      { id: 'cardio50', icon: '🏃', name: 'Motor potente', desc: '50 dias de cardio', got: totalCardio >= 50 },
      { id: 'milhao', icon: '👣', name: 'Um milhão de passos', desc: '1.000.000 de passos acumulados', got: totalSteps >= 1e6 },
      { id: 'sono7', icon: '🌙', name: 'Sono em dia', desc: '7 noites seguidas na meta de sono', got: bestSleepRun >= 7 },
      { id: 'cintura2', icon: '📉', name: 'Menos 2 cm', desc: 'Cintura 2 cm abaixo da primeira medida', got: !!(lastWaist && firstWaist && lastWaist <= firstWaist - 2) },
      { id: 'rce', icon: '🎯', name: 'Cintura na zona saudável', desc: 'Cintura menor que metade da altura', got: whtr != null && whtr < 0.5 },
      { id: 'torcida', icon: '📣', name: 'Torcida organizada', desc: 'Mandou 20 mensagens de força', got: cheersSentTotal >= 20 },
    ];
    for (let ws = weekStart(start); ws <= curWeek; ws = addDays(ws, 7)) {
      if (weekStats(u, c.daily, c.measures, ws, today).exercise_min >= 150) { badges[1].got = true; break; }
    }

    person[u.id] = {
      id: u.id, name: u.name,
      level: levelInfo(xp),
      today: { row: today_r, xp: dayXP(u, today_r, c.cheers.get(today) || 0), active: isActiveDay(u, today_r) },
      week: { ...weekStats(u, c.daily, c.measures, curWeek, today), xp: curWeekXp },
      goals: { step_goal: u.step_goal, strength_goal: u.strength_goal, cardio_goal: u.cardio_goal ?? 3, sleep_goal: u.sleep_goal,
        waist_goal_cm: waistGoal(u, firstWaist) },
      suggestion,
      records: { bestSteps, bestWeekXp, totalSteps, totalStrength, totalCardio, bestSleepRun },
      body: { weight: weights.at(-1) || null, firstWeight: weights[0] || null, waist: waists.at(-1) || null, firstWaist: waists[0] || null, whtr,
        pace: weightPace(weights, today) },
      badges,
    };
  }

  const out = { today, person, couple: null };
  if (couple) {
    const coupleXp = users.reduce((s, u) => s + person[u.id].level.xp, 0);
    out.couple = {
      level: levelInfo(coupleXp, 500),
      streak: coupleStreak(users, ctx, start, today),
      mission: coupleMission(users, ctx, curWeek, today),
      duel: users.every((u) => u.compete) ? users.map((u) => ({ id: u.id, name: u.name, score: person[u.id].week.score })) : null,
    };
    for (const u of users) {
      const b = person[u.id].badges;
      b.push({ id: 'streak7', icon: '🔥', name: 'Uma semana juntos', desc: '7 dias seguidos os dois ativos', got: out.couple.streak.best >= 7 });
      b.push({ id: 'streak30', icon: '☄️', name: 'Um mês de parceria', desc: '30 dias seguidos os dois ativos', got: out.couple.streak.best >= 30 });
      b.push({ id: 'streak100', icon: '💞', name: 'Cem dias lado a lado', desc: '100 dias seguidos os dois ativos', got: out.couple.streak.best >= 100 });
      b.push({ id: 'bau', icon: '🎁', name: 'Baú do casal', desc: 'Completou todas as missões de uma semana', got: false });
    }
    for (let ws = weekStart(start); ws <= curWeek; ws = addDays(ws, 7)) {
      if (coupleMission(users, ctx, ws, ws === curWeek ? today : addDays(ws, 6)).chest) {
        for (const u of users) person[u.id].badges.find((x) => x.id === 'bau').got = true;
        break;
      }
    }
  }
  return out;
}
