import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeGame, dayXP, levelInfo, weekStart, addDays, coupleStreak, waistGoal, weightPace } from '../src/game.js';
import { num, startStepGoal, sleepSeconds, parseDuration } from '../src/worker.js';

const F = { id: 1, name: 'Fabricio', step_goal: 8000, strength_goal: 3, sleep_goal: 7, height_cm: 172, compete: 1 };
const R = { id: 2, name: 'Rafaela', step_goal: 8000, strength_goal: 2, sleep_goal: 7, height_cm: 162, compete: 0 };

test('datas', () => {
  assert.equal(weekStart('2026-12-13'), '2026-12-07'); // domingo -> segunda anterior
  assert.equal(weekStart('2026-12-14'), '2026-12-14');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('XP do dia', () => {
  const x = dayXP(F, { steps: 9000, exercise_min: 40, strength_sessions: 1, cardio_min: 25, diet_ok: 1, protein_ok: 1, sleep_h: 7.5 }, 2);
  assert.deepEqual(x.parts, { passos: 90 + 40, exercicio: 40 + 20, forca: 60, cardio: 50, alimentacao: 60, sono: 30, torcida: 10 });
  assert.equal(dayXP(F, { steps: 50000 }).parts.passos, 150 + 40); // teto
  assert.equal(dayXP(F, null).total, 0);
});

test('níveis', () => {
  assert.equal(levelInfo(0).level, 1);
  assert.equal(levelInfo(499).level, 1);
  assert.equal(levelInfo(500).level, 2);
  assert.equal(levelInfo(1500).level, 3);
});

test('números em formato brasileiro', () => {
  assert.equal(num('7,5'), 7.5);
  assert.equal(num('8.123'), 8123);
  assert.equal(num('1.234,5'), 1234.5);
  assert.equal(num('8123 passos'), 8123);
  assert.equal(num(''), null);
});

test('sequência do casal com escudo', () => {
  const daily = (ids, dates) => {
    const ctx = {};
    for (const id of ids) ctx[id] = { daily: new Map(dates.map((d) => [d, { steps: 9000 }])) };
    return ctx;
  };
  const days = Array.from({ length: 10 }, (_, i) => addDays('2026-12-01', i)).filter((d) => d !== '2026-12-08');
  const s = coupleStreak([F, R], daily([1, 2], days), '2026-12-01', '2026-12-10');
  assert.equal(s.shieldsUsed, 1);      // dia 8 falhou, mas tinha escudo ganho no dia 7
  assert.equal(s.streak, 9);
  const s2 = coupleStreak([F, R], daily([1, 2], ['2026-12-01', '2026-12-02', '2026-12-04']), '2026-12-01', '2026-12-04');
  assert.equal(s2.streak, 1);          // sem escudo, zera
});

test('estado completo com missão do casal', () => {
  const today = '2026-12-13';
  const dailyRows = [], measures = [];
  for (let i = 0; i < 7; i++) {
    const d = addDays('2026-12-07', i);
    dailyRows.push({ user_id: 1, date: d, steps: 9000, exercise_min: 35, sleep_h: 7, strength_sessions: i % 2, cardio_min: i % 2 ? 0 : 30, diet_ok: 1 });
    dailyRows.push({ user_id: 2, date: d, steps: 8500, exercise_min: 30, sleep_h: 7.5, strength_sessions: i < 2 ? 1 : 0, cardio_min: i >= 4 ? 40 : 0, diet_ok: i < 5 ? 1 : 0 });
  }
  measures.push({ user_id: 1, date: '2026-12-07', weight_kg: 82, waist_cm: 94.5 });
  measures.push({ user_id: 2, date: '2026-12-07', weight_kg: 59, waist_cm: 76 });
  const g = computeGame([F, R], { daily: dailyRows, measures, cheers: [{ from_user: 1, date: today }] }, today);
  assert.equal(g.couple.mission.done, 6);
  assert.ok(g.couple.mission.chest);
  assert.equal(g.couple.streak.streak, 7);
  assert.equal(g.couple.duel, null);   // Rafaela não topou duelo
  assert.ok(Math.abs(g.person[1].body.whtr - 94.5 / 172) < 1e-9);
  assert.ok(g.person[2].badges.find((b) => b.id === 'rce').got); // 76/162 < 0,5
  assert.ok(g.person[1].level.xp > 1500);
});

test('metas iniciais e de cintura', () => {
  assert.equal(startStepGoal(4200), 5500);   // Fabricio
  assert.equal(startStepGoal(6064), 8000);   // Rafaela
  assert.equal(startStepGoal(''), 8000);
  assert.equal(waistGoal(F, 94.5), 86);      // metade de 172
  assert.equal(waistGoal(R, 76), 72);        // já abaixo de 81: mira 4 cm a menos
  assert.equal(waistGoal({ ...R, waist_goal_cm: 70 }, 76), 70);
});

test('ritmo de perda de peso', () => {
  const w = [0, 7, 14, 21].map((i) => ({ date: addDays('2026-11-20', i), weight_kg: 82 - i * 0.1 })); // -0,7 kg/sem
  const p = weightPace(w, '2026-12-13');
  assert.equal(p.kgPerWeek, -0.7);
  assert.equal(p.zone, 'ideal');             // faixa de 0,4 a 0,8 kg para ~80 kg
  assert.equal(weightPace(w.slice(0, 2), '2026-12-13'), null);
});

test('sono vindo do Atalho', () => {
  assert.equal(parseDuration('1:06:52'), 4012);
  assert.equal(parseDuration('28:09'), 1689);
  assert.equal(parseDuration('3600'), 3600);
  const v = 'Na Cama\nCentral\nProfundo\nAcordado\nREM';
  const d = '8:00:00\n3:00:00\n1:30:00\n0:10:00\n1:45:00';
  assert.equal(sleepSeconds(v, d) / 3600, 6.25);
});
