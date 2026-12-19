// All calculations, kept apart from the charts so they can be tested on their own.
(function (g) {
  const unpack = (t) => t.rows.map((r) => Object.fromEntries(t.cols.map((c, i) => [c, r[i]])));
  const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
  const uniq = (a) => [...new Set(a)];
  const MIN_HOURS = 300; // below this, three months of productivity is too thin to project from

  function load(D) {
    const t = {};
    for (const k of Object.keys(D)) t[k] = D[k].cols ? unpack(D[k]) : D[k];
    const eq = new Map(t.dim_equipment.map((e) => [e.equipment, e]));
    t.rental = t.fact_rental_weekly.map((r) => ({ ...r, ...eq.get(r.equipment), month: r.week_ending.slice(0, 7) }));
    return t;
  }

  /* Labor: is the team's remaining forecast believable, given recent productivity? */
  function laborRow(T, project, name, month, basis) {
    const budget = T.dim_discipline.find((d) => d.project === project && d.discipline === name).budget_hours;
    const rows = T.fact_labor.filter((r) => r.project === project && r.discipline === name && r.month <= month);
    const last3 = rows.slice(-3), now = rows[rows.length - 1];
    const jtdHours = sum(rows, (r) => r.hours), jtdEarned = sum(rows, (r) => r.earned_hours);
    const h3 = sum(last3, (r) => r.hours), e3 = sum(last3, (r) => r.earned_hours);
    const pfJtd = jtdHours ? jtdEarned / jtdHours : null, pf3 = h3 ? e3 / h3 : null;
    const pf = basis === 'jtd' ? pfJtd : pf3;
    const enough = (basis === 'jtd' ? jtdHours : h3) >= MIN_HOURS && pf > 0.1;
    const remBudget = budget - jtdEarned, teamRem = now.forecast_remaining_hours;
    const trendRem = enough ? remBudget / pf : null;
    const rate = h3 ? sum(last3, (r) => r.cost) / h3 : jtdHours ? sum(rows, (r) => r.cost) / jtdHours : 0;
    const gapHours = enough ? teamRem - trendRem : null;
    return { name, budget, hours: now.hours, earned: now.earned_hours, jtdHours, jtdEarned, h3, e3, pfNow: now.hours ? now.earned_hours / now.hours : null, pfJtd, pf3,
      pct: jtdEarned / budget, remBudget, teamRem, teamPf: teamRem ? remBudget / teamRem : null, trendRem, rate, gapHours, gapCost: enough ? gapHours * rate : null,
      teamTotal: jtdHours + teamRem, trendTotal: jtdHours + (enough ? trendRem : teamRem) };
  }
  function labor(T, project, month, basis) {
    const rows = T.dim_discipline.filter((d) => d.project === project).map((d) => laborRow(T, project, d.discipline, month, basis));
    return { rows, total: laborTotal(rows) };
  }
  function laborTotal(rows) {
    const s = (k) => sum(rows, (r) => r[k] || 0);
    const div = (a, b) => (b ? a / b : null);
    return { budget: s('budget'), jtdHours: s('jtdHours'), jtdEarned: s('jtdEarned'), pfNow: div(s('earned'), s('hours')), pfJtd: div(s('jtdEarned'), s('jtdHours')), pf3: div(s('e3'), s('h3')), pct: s('jtdEarned') / s('budget'),
      teamRem: s('teamRem'), teamPf: div(s('remBudget'), s('teamRem')), gapHours: s('gapHours'), gapCost: s('gapCost'), teamTotal: s('teamTotal'), trendTotal: s('trendTotal') };
  }
  function laborTrend(T, project, month, basis, discipline) {
    return T.months.filter((m) => m <= month).map((m) => {
      const rows = labor(T, project, m, basis).rows.filter((r) => !discipline || r.name === discipline);
      const t = laborTotal(rows);
      // One work type with too few hours has no trend yet, so leave a gap in the line.
      if (discipline && rows[0].gapCost == null) t.trendTotal = null;
      return { month: m, ...t };
    });
  }

  /* Rental */
  const util = (rows) => { const r = sum(rows, (x) => x.rent_hours); return r ? sum(rows, (x) => x.meter_hours) / r : null; };
  // Idle rent is worked out per machine, so one machine running overtime cannot hide another that sat still.
  function idle(rows) {
    const by = new Map();
    for (const r of rows) { const e = by.get(r.equipment) || { m: 0, h: 0, c: 0 }; e.m += r.meter_hours; e.h += r.rent_hours; e.c += r.rent_cost; by.set(r.equipment, e); }
    return sum([...by.values()], (e) => e.c * Math.max(0, 1 - e.m / e.h));
  }
  const rentalStats = (rows) => ({ machines: uniq(rows.map((r) => r.equipment)).length, meter: sum(rows, (r) => r.meter_hours), rent: sum(rows, (r) => r.rent_hours), util: util(rows), cost: sum(rows, (r) => r.rent_cost), idle: idle(rows) });
  const rentalRows = (T, project, month, cat) => T.rental.filter((r) => r.project === project && (!month || r.month === month) && (!cat || r.category === cat));
  function rentalByCategory(T, project, month) {
    const rows = rentalRows(T, project, month);
    return uniq(T.dim_equipment.filter((e) => e.project === project).map((e) => e.category)).map((c) => ({ name: c, ...rentalStats(rows.filter((r) => r.category === c)) })).filter((r) => r.machines);
  }
  function rentalGL(T, project, upTo, cat) {
    let jtd = 0;
    return T.months.filter((m) => m <= upTo).map((m) => {
      const spent = sum(rentalRows(T, project, m, cat), (r) => r.rent_cost);
      const earned = sum(T.fact_rental_earned.filter((r) => r.project === project && r.month === m && (!cat || r.category === cat)), (r) => r.earned);
      jtd += earned - spent;
      return { month: m, earned, spent, gl: earned - spent, jtd };
    });
  }

  /* Maintenance */
  const maintRows = (T, f) => T.fact_maintenance.filter((r) => r.project === f.project && r.month <= f.month && (!f.category || r.category === f.category) && (!f.type || r.cost_type === f.type));
  function maintBy(T, f, key) {
    const est = T.dim_maintenance_estimate.filter((r) => r.project === f.project && (!f.category || r.category === f.category) && (!f.type || r.cost_type === f.type));
    const rows = maintRows(T, f);
    return uniq(est.map((r) => r[key])).map((name) => {
      const estimate = sum(est.filter((r) => r[key] === name), (r) => r.estimate), x = rows.filter((r) => r[key] === name);
      const earned = sum(x, (r) => r.earned), spent = sum(x, (r) => r.spent);
      return { name, estimate, earned, spent, gl: earned - spent, pct: estimate ? earned / estimate : null, remaining: estimate - earned };
    });
  }
  function maintTrend(T, f) {
    const rows = maintRows(T, f); let ce = 0, cs = 0;
    return T.months.filter((m) => m <= f.month).map((m) => {
      const x = rows.filter((r) => r.month === m), earned = sum(x, (r) => r.earned), spent = sum(x, (r) => r.spent);
      ce += earned; cs += spent; return { month: m, earned, spent, cumEarned: ce, cumSpent: cs };
    });
  }
  g.M = { load, labor, laborRow, laborTrend, rentalStats, rentalRows, rentalByCategory, rentalGL, maintBy, maintTrend, sum, uniq, MIN_HOURS };
})(globalThis);
