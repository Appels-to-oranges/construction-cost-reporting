// Recomputes key figures straight from the CSV files and compares them with assets/metrics.js.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const root = new URL('..', import.meta.url);
const read = (f) => {
  const lines = readFileSync(new URL(`data/${f}.csv`, root), 'utf8').trim().split('\n');
  const split = (l) => { const out = []; let cur = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch; } return [...out, cur]; };
  const [head, ...rows] = lines.map(split);
  return rows.map((r) => Object.fromEntries(head.map((k, i) => [k, r[i] !== '' && !isNaN(r[i]) ? +r[i] : r[i]])));
};
await import(new URL('data/data.js', root));
await import(new URL('assets/metrics.js', root));

const T = M.load(DATA), add = (a, k) => a.reduce((s, r) => s + r[k], 0);
let n = 0;
const near = (a, b, msg) => { assert.ok(Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`); n++; };
const labor = read('fact_labor'), disc = read('dim_discipline'), rent = read('fact_rental_weekly'), eq = read('dim_equipment'), rentEarned = read('fact_rental_earned'), maint = read('fact_maintenance');

for (const p of ['P1', 'P2']) for (const month of DATA.months.slice(2)) {
  for (const basis of ['3mo', 'jtd']) {
    const out = M.labor(T, p, month, basis);
    let gap = 0;
    for (const d of disc.filter((x) => x.project === p)) {
      const a = labor.filter((r) => r.project === p && r.discipline === d.discipline && r.month <= month), last3 = a.slice(-3), use = basis === 'jtd' ? a : last3;
      const row = out.rows.find((x) => x.name === d.discipline), f = add(use, 'earned_hours') / add(use, 'hours');
      if (add(use, 'hours') < 300 || !(f > 0.1)) { assert.equal(row.gapCost, null); n++; continue; }
      const rate = add(last3, 'hours') ? add(last3, 'cost') / add(last3, 'hours') : add(a, 'cost') / add(a, 'hours');
      const want = (a.at(-1).forecast_remaining_hours - (d.budget_hours - add(a, 'earned_hours')) / f) * rate;
      gap += want;
      near(row.gapCost, want, `${p} ${month} ${basis} ${d.discipline}`);
    }
    near(out.total.gapCost, gap, 'labor total');
    near(out.total.teamTotal - out.total.trendTotal, out.total.gapHours, 'hours gap reconciles');
  }
  const ids = new Set(eq.filter((e) => e.project === p).map((e) => e.equipment)), cats = [...new Set(eq.filter((e) => e.project === p).map((e) => e.category))];
  const net = add(rentEarned.filter((r) => r.project === p && r.month <= month), 'earned') - add(rent.filter((r) => ids.has(r.equipment) && r.week_ending.slice(0, 7) <= month), 'rent_cost');
  near(M.rentalGL(T, p, month).at(-1).jtd, net, 'rental to date');
  near(cats.reduce((s, c) => s + M.rentalGL(T, p, month, c).at(-1).jtd, 0), net, 'rental types add up');
  const m = maint.filter((r) => r.project === p && r.month <= month), g = add(m, 'earned') - add(m, 'spent');
  for (const k of ['category', 'cost_type']) near(M.sum(M.maintBy(T, { project: p, month }, k), (r) => r.gl), g, 'maintenance by ' + k);
  const e = M.maintTrend(T, { project: p, month }).at(-1);
  near(e.cumEarned - e.cumSpent, g, 'maintenance trend');
}
console.log(`${n} checks passed`);
