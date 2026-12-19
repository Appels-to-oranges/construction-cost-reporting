// Generates the entire fictional dataset from a fixed random seed.
// No value is copied, scaled or fitted from real project data. Which work types, machines
// and cost types run over or under is drawn at random below, not chosen.
// Run: node scripts/generate-data.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let seed = 86028;
const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const between = (a, b) => a + (b - a) * rnd();
const noise = (s) => 1 + (rnd() + rnd() + rnd() - 1.5) * s;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

const N = 18;
const months = Array.from({ length: N }, (_, i) => { const d = new Date(Date.UTC(2021, 3 + i, 1)); return d.toISOString().slice(0, 7); });
const weeks = [];
for (let d = new Date(Date.UTC(2021, 3, 3)); d < new Date(Date.UTC(2022, 9, 1)); d = new Date(+d + 7 * 864e5)) weeks.push(d.toISOString().slice(0, 10));

// Performance profile: every over/under factor comes from here.
const draw = (a, b) => +between(a, b).toFixed(2);
const projects = [
  { id: 'P1', name: 'Ridgeline Interchange', peak: 7.2, width: 4.2 },
  { id: 'P2', name: 'Cedar Slough Pump Station', peak: 10.2, width: 4.6 },
];
const bell = (t, peak, width) => Math.exp(-0.5 * ((t - peak) / width) ** 2);
const winter = (m) => ({ '12': 0.72, '01': 0.66, '02': 0.82 }[m.slice(5)] ?? 1);

/* ---------- Labor ---------- */
// name, budget hours, start, length in months, $/hour
const labor = {
  P1: [
    ['Excavation', 31000, 0, 15, 86], ['Underground utilities', 38500, 1, 21, 92],
    ['Structural concrete', 52000, 3, 22, 95], ['Drilled shafts', 17500, 1, 10, 101],
    ['Retaining walls', 24000, 4, 20, 90], ['Drainage', 14500, 2, 19, 84],
    ['Asphalt paving', 16500, 9, 15, 88], ['Electrical & signals', 12800, 8, 17, 104],
    ['Site support', 21000, 0, 25, 79],
  ],
  P2: [
    ['Excavation', 22500, 0, 13, 85], ['Dewatering', 13800, 1, 19, 89],
    ['Structural concrete', 61000, 3, 22, 96], ['Piling', 19500, 1, 9, 103],
    ['Process piping', 33000, 8, 18, 99], ['Mechanical equipment', 18500, 10, 16, 102],
    ['Electrical & controls', 24500, 9, 17, 106], ['Site support', 17000, 0, 25, 80],
  ],
};
const dimDiscipline = [], factLabor = [];
for (const p of projects) for (const [name, budget, start, len, rate] of labor[p.id]) {
  const pf0 = draw(0.85, 1.15), pf1 = draw(0.65, 1.2);
  dimDiscipline.push({ project: p.id, discipline: name, budget_hours: budget });
  const mid = start + len / 2;
  const w = Array.from({ length: 30 }, (_, t) => (t >= start && t < start + len ? bell(t + 0.5, mid, len / 3.4) : 0));
  const tot = w.reduce((a, b) => a + b, 0);
  let jtdE = 0, jtdH = 0, belief = 1;
  for (let t = 0; t < N; t++) {
    if (!w[t]) { factLabor.push({ project: p.id, discipline: name, month: months[t], hours: 0, earned_hours: 0, cost: 0, forecast_remaining_hours: Math.round(Math.max(0, budget - jtdE) / clamp(belief, .75, 1.15)) }); continue; }
    let earned = Math.min(budget - jtdE, (budget * w[t] / tot) * winter(months[t]) * noise(0.45));
    const pf = clamp((pf0 + (pf1 - pf0) * clamp((t - start) / (N - start), 0, 1)) * noise(0.36), 0.35, 1.6);
    const hours = earned / pf;
    if (p.id === 'P2' && name === 'Process piping' && t === 13) earned *= 0.25;            // a month lost to rework
    jtdE += earned; jtdH += hours;
    // The project team updates its outlook slowly, and leans toward the budget.
    belief += 0.16 * ((0.55 + 0.45 * (jtdE / jtdH)) - belief);
    factLabor.push({ project: p.id, discipline: name, month: months[t], hours: Math.round(hours), earned_hours: Math.round(earned), cost: Math.round(hours * rate * noise(0.06)), forecast_remaining_hours: Math.round(Math.max(0, budget - jtdE) / belief) });
  }
}

/* ---------- Equipment ---------- */
// category: [prefix, [[size class, weekly rent, count P1, count P2]]]
const cats = {
  'Haul trucks': ['HT', [['30-ton articulated', 5200, 4, 2], ['40-ton articulated', 6900, 3, 1]]],
  'Dozers': ['DZ', [['Mid-size', 4300, 2, 1], ['Large', 8100, 1, 1]]],
  'Excavators': ['EX', [['Compact', 1500, 2, 2], ['Mid-size', 3900, 2, 2], ['Large', 7400, 1, 1]]],
  'Loaders': ['LD', [['Wheel loader', 3100, 2, 1], ['Skid steer', 1050, 2, 2]]],
  'Motor graders': ['MG', [['14-ft blade', 4600, 2, 0]]],
  'Rollers': ['RL', [['Smooth drum', 1900, 2, 1], ['Padfoot', 2100, 1, 1]]],
  'Water trucks': ['WT', [['4,000 gal', 1700, 2, 1]]],
  'Generators': ['GN', [['Under 100 kW', 520, 3, 4], ['100 kW and up', 1250, 1, 2]]],
  'Pumps': ['PM', [['4-inch', 380, 2, 4], ['8-inch', 1150, 1, 3]]],
  'Telehandlers': ['TH', [['10,000 lb', 1600, 1, 2]]],
};
const dimEquipment = [], factRental = [], factRentalEarned = [], factMaint = [], dimMaint = [];
for (const p of projects) {
  const share = months.map((m, t) => bell(t, p.peak + 1.3, p.width - 0.5) * winter(m) * noise(0.1));
  const shareTot = share.reduce((a, b) => a + b, 0);
  // Maintenance cost types: [share of budget, spend factor]
  const types = Object.fromEntries(['Shop labor', 'Vendor repairs', 'Scheduled service', 'Replacement parts', 'Undercarriage', 'Hydraulics'].map((k) => [k, [draw(0.06, 0.26), draw(0.75, 1.4)]]));
  for (const [cat, [pre, classes]] of Object.entries(cats)) {
    const util = draw(0.4, 0.88), earnF = draw(0.8, 1.2), catF = draw(0.65, 1.35), done = draw(0.55, 0.92);
    let spent = 0, n = p.id === 'P1' ? 101 : 201;
    for (const [cls, rate, c1, c2] of classes) for (let k = 0; k < (p.id === 'P1' ? c1 : c2); k++) {
      const id = `${pre}-${n++}`;
      const on = Math.floor(between(0, p.id === 'P1' ? 15 : 22)), off = Math.floor(between(p.id === 'P1' ? 58 : 66, 80));
      const u = util * noise(0.3);
      dimEquipment.push({ equipment: id, project: p.id, category: cat, size_class: cls, weekly_rent: rate });
      for (let wk = on; wk < Math.min(off, weeks.length); wk++) {
        const m = weeks[wk].slice(0, 7), act = bell(wk / 4.33, p.peak, p.width) * winter(m);
        let meter = 40 * u * (0.22 + 0.92 * act) * noise(0.4);
        if (rnd() < 0.035) meter = 0;                                                      // down for repair
        const rentHours = wk === on ? 24 : 40;
        const cost = Math.round(rate * rentHours / 40); spent += cost;
        factRental.push({ equipment: id, week_ending: weeks[wk], meter_hours: +clamp(meter, 0, 47).toFixed(1), rent_hours: rentHours, rent_cost: cost });
      }
    }
    if (!spent) continue;
    months.forEach((m, t) => factRentalEarned.push({ project: p.id, category: cat, month: m, earned: Math.round(spent * earnF * noise(0.06) * share[t] / shareTot) }));

    /* ---------- Maintenance ---------- */
    const unbudgeted = (p.id === 'P1' && cat === 'Water trucks') || (p.id === 'P2' && cat === 'Generators');
    for (const [type, [w, tf]] of Object.entries(types)) {
      const est = unbudgeted ? 0 : Math.round(spent * 0.42 * w * noise(0.3));
      dimMaint.push({ project: p.id, category: cat, cost_type: type, estimate: est });
      const basis = unbudgeted ? spent * 0.06 * w : est * done;
      months.forEach((m, t) => {
        const late = bell(t, p.peak + 2.4, p.width + 0.7) / (2.5 * (p.width + 0.7));        // repair bills trail the work
        factMaint.push({ project: p.id, category: cat, cost_type: type, month: m, earned: Math.round(est * done * share[t] / shareTot), spent: rnd() < 0.12 ? 0 : Math.round(basis * tf * catF * late * noise(0.9) * 1.24) });
      });
    }
  }
}

/* ---------- Write ---------- */
mkdirSync(join(root, 'data'), { recursive: true });
const csv = (rows) => { const k = Object.keys(rows[0]); return [k.join(','), ...rows.map((r) => k.map((c) => (/[",]/.test(r[c]) ? `"${r[c]}"` : r[c])).join(','))].join('\n') + '\n'; };
const tables = { dim_project: projects.map(({ id, name }) => ({ id, name })), dim_discipline: dimDiscipline, dim_equipment: dimEquipment, dim_maintenance_estimate: dimMaint, fact_labor: factLabor, fact_rental_weekly: factRental, fact_rental_earned: factRentalEarned, fact_maintenance: factMaint };
for (const [n, rows] of Object.entries(tables)) writeFileSync(join(root, 'data', n + '.csv'), csv(rows));
const packed = Object.fromEntries(Object.entries(tables).map(([n, rows]) => { const k = Object.keys(rows[0]); return [n, { cols: k, rows: rows.map((r) => k.map((c) => r[c])) }]; }));
writeFileSync(join(root, 'data', 'data.js'), '// Generated by scripts/generate-data.mjs. Fictional data.\nglobalThis.DATA=' + JSON.stringify({ months, weeks, ...packed }) + ';\n');
console.log(Object.entries(tables).map(([n, r]) => `${n}: ${r.length}`).join('\n'));
