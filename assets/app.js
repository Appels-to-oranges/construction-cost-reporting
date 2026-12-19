// Dashboard layout, filters and drill-down. The math lives in metrics.js.
(function () {
  const T = M.load(DATA), $ = (s) => document.querySelector(s);
  const INK = '#22211f', BLUE = '#2a6fc9', RED = '#b23a3f', ORANGE = '#c2571a', PURPLE = '#7a3fa0', YELLOW = '#d9a900', MUTED = '#a3a29c';

  /* ---------- Formatting ---------- */
  const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mon = (m) => `${MN[+m.slice(5, 7) - 1]} ’${m.slice(2, 4)}`, monLong = (m) => `${MN[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;
  const wk = (d) => `${+d.slice(5, 7)}/${+d.slice(8)}`;
  const neg = (v, f) => (v < 0 ? '−' : '') + f(Math.abs(v));
  const int = (v) => (v == null ? '–' : neg(Math.round(v), (x) => x.toLocaleString('en-US')));
  const usd = (v) => (v == null ? '–' : neg(Math.round(v), (x) => '$' + x.toLocaleString('en-US')));
  const usdK = (v) => (v == null ? '–' : Math.abs(v) < 0.5 ? '$0' : neg(v, (x) => (x >= 999500 ? `$${(x / 1e6).toFixed(2)}M` : x >= 1000 ? `$${Math.round(x / 1e3)}K` : `$${Math.round(x)}`)));
  const axisUsd = (v) => neg(v, (x) => (x >= 1e6 ? `$${+(x / 1e6).toFixed(2)}M` : x ? `$${+(x / 1e3).toFixed(1)}K` : '$0'));
  const pct = (v) => (v == null ? '–' : Math.round(v * 100) + '%');
  const pf = (v) => (v == null ? '–' : neg(v, (x) => x.toFixed(2)));
  const hrs = (v) => neg(v, (x) => (x >= 1000 ? +(x / 1000).toFixed(1) + 'K' : String(x)));
  const gl = (v) => (v < 0 ? RED : BLUE);

  /* ---------- Building blocks ---------- */
  function node(tag, props = {}, ...kids) {
    const n = document.createElement(tag);
    for (const k in props) {
      if (k === 'class') n.className = props[k] || '';
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), props[k]);
      else if (props[k] != null && props[k] !== false) n.setAttribute(k, props[k] === true ? '' : props[k]);
    }
    n.append(...kids.filter((x) => x != null));
    return n;
  }
  function table(cols, rows, o = {}) {
    const head = node('tr', {}, ...cols.map((c) => node('th', { scope: 'col', class: c.left ? 'l' : '' }, c.label)));
    const body = rows.map((r) => {
      const cls = [r._total && 'total', r._cls, o.selected && o.selected === r.name && 'on'].filter(Boolean).join(' ');
      return node('tr', { class: cls }, ...cols.map((c, i) => {
        const v = c.get(r), text = c.fmt ? c.fmt(v) : v;
        const cell = [c.left && 'l', c.sign && v < 0 && 'neg'].filter(Boolean).join(' ');
        return node(i ? 'td' : 'th', { scope: i ? null : 'row', class: cell }, i === 0 && r._btn ? r._btn : String(text));
      }));
    });
    return node('div', { class: 'scroll', tabindex: 0, role: 'region', 'aria-label': o.label },
      node('table', {}, node('thead', {}, o.group, head), node('tbody', {}, ...body)));
  }
  let draws = [];
  const tableOpen = new Set();
  // A titled panel holding a chart, with a button that swaps the chart for its data.
  function panel(id, title, sub, draw, data, legend) {
    const open = tableOpen.has(id);
    const btn = node('button', {
      type: 'button', class: 'tbtn', 'data-key': 'tbl-' + id, 'aria-label': `${open ? 'Show chart' : 'Show data table'}: ${title}`,
      onclick: () => { open ? tableOpen.delete(id) : tableOpen.add(id); render(); },
    }, open ? 'Chart' : 'Table');
    const p = node('div', { class: 'panel' }, node('div', { class: 'ptitle' }, node('h3', {}, title), btn), node('p', { class: 'psub' }, sub));
    if (open) { p.append(table(data.cols, data.rows, { label: title })); return p; }
    if (legend) {
      p.append(node('div', { class: 'legend' }, ...legend.map(([name, color, kind]) => {
        const i = node('i', { class: kind || '' });
        i.style.background = color;
        return node('span', {}, i, name);
      })));
    }
    const host = node('div', { class: 'plot' });
    p.append(host);
    draws.push(() => draw(host));
    return p;
  }
  const kpis = (items) => node('div', { class: 'kpis' }, ...items.map(([l, v, s, cls]) => node('div', { class: 'kpi' }, node('span', {}, l), node('b', { class: cls || '' }, v), node('small', {}, s))));
  const select = (label, value, options, on) => node('label', {}, node('span', {}, label),
    node('select', { 'data-key': label, onchange: (e) => on(e.target.value) }, ...options.map(([v, t]) => node('option', { value: v, selected: v === value }, t))));
  const projects = T.dim_project.map((p) => [p.id, p.name]);
  const monthOpts = (from) => T.months.slice(from).map((m) => [m, monLong(m)]).reverse();
  const chip = (text, clear) => (text ? node('button', { type: 'button', class: 'chip', onclick: clear, 'aria-label': `Clear filter: ${text}` }, text, node('span', { 'aria-hidden': 'true' }, '×')) : null);
  const pick = (S, k) => (v) => { S[k] = S[k] === v ? null : v; render(); };
  const rowBtn = (name, S, k) => node('button', { type: 'button', class: 'rowbtn', 'aria-pressed': String(S[k] === name), 'data-key': 'row-' + name, onclick: () => pick(S, k)(name) }, name);
  const month = { label: 'Month', left: 1, get: (r) => monLong(r.month) };

  /* ---------- Labor ---------- */
  const L = { project: 'P1', month: '2022-02', basis: '3mo', disc: null };
  function drawLabor(root) {
    const { rows, total } = M.labor(T, L.project, L.month, L.basis);
    const tr = M.laborTrend(T, L.project, L.month, L.basis, L.disc), x = tr.map((r) => r.month);
    const three = L.basis === '3mo', bn = three ? '3-month' : 'job-to-date', scope = L.disc || 'All work types';
    const sel = L.disc ? rows.find((r) => r.name === L.disc) : total;
    const sorted = [...rows].sort((a, b) => (a.gapCost ?? 1e12) - (b.gapCost ?? 1e12)), worst = sorted[0];
    const set = (k) => (v) => { L[k] = v; if (k === 'project') L.disc = null; render(); };
    const seg = node('fieldset', { class: 'seg' }, node('legend', {}, 'Productivity basis'), node('div', {},
      ...[['3mo', 'Last 3 months'], ['jtd', 'Job to date']].map(([v, t]) => node('button', { type: 'button', 'data-key': 'basis' + v, 'aria-pressed': String(L.basis === v), onclick: () => set('basis')(v) }, t))));
    const noGap = sel.gapCost == null;

    root.replaceChildren(
      node('div', { class: 'filters' }, select('Project', L.project, projects, set('project')), select('As of', L.month, monthOpts(3), set('month')), seg, ...[chip(L.disc, () => { L.disc = null; render(); })].filter(Boolean)),
      kpis([
        ['Team forecast', int(sel.teamTotal), 'labor hours at completion'],
        ['What the trend implies', noGap ? 'n/a' : int(sel.trendTotal), `hours at ${bn} productivity`],
        ['Forecast gap', noGap ? 'n/a' : usdK(sel.gapCost), noGap ? 'too few hours to project' : sel.gapCost < 0 ? 'risk not in the forecast' : 'possible opportunity', sel.gapCost < 0 ? 'neg' : ''],
        ['Productivity', pf(three ? sel.pf3 : sel.pfJtd), `${bn}; the team assumes ${pf(sel.teamPf)}`],
      ]),
      node('p', { class: 'insight' }, worst.gapCost < 0
        ? `${worst.name} is the largest exposure. The team’s forecast assumes ${pf(worst.teamPf)} productivity on the remaining work; the ${bn} figure is ${pf(three ? worst.pf3 : worst.pfJtd)}.`
        : 'No work type is trending worse than the team’s forecast.'),
      node('div', { class: 'grid two even' },
        panel('l-gap', 'Forecast gap by work type', 'Team forecast minus trend, in dollars. Click a bar to filter.', (h) => C.hbar(h, {
          label: 'Forecast gap', selected: L.disc, onClick: pick(L, 'disc'),
          rows: sorted.map((r) => ({
            name: r.name, value: r.gapCost, text: r.gapCost == null ? 'n/a' : usdK(r.gapCost), color: gl(r.gapCost),
            tip: [['Cost gap', r.gapCost == null ? `under ${M.MIN_HOURS} hours` : usd(r.gapCost)], ['Hours gap', int(r.gapHours)], ['Last 3 months', pf(r.pf3)], ['Job to date', pf(r.pfJtd)], ['Team assumes', pf(r.teamPf)]],
          })),
        }), { cols: [{ label: 'Work type', left: 1, get: (r) => r.name }, { label: 'Cost gap', get: (r) => r.gapCost, fmt: usd, sign: 1 }, { label: 'Hours gap', get: (r) => r.gapHours, fmt: int, sign: 1 }], rows: sorted }),
          panel('l-pf', 'Productivity factor', `${scope}. Earned hours ÷ actual hours. Above 1.0 beats the budget.`, (h) => C.time(h, {
            label: 'Productivity factor', height: 215, x, xfmt: mon, xlong: monLong, fmt: (v) => neg(v, (q) => q.toFixed(1)), tfmt: pf,
            min: Math.min(0.5, ...tr.map((r) => r.pfNow ?? 1)), ref: { value: 1, label: 'Budget' },
            series: [
              { name: 'Single month', color: MUTED, width: 1.5, values: tr.map((r) => r.pfNow) },
              { name: 'Job to date', color: BLUE, end: 'Job to date', values: tr.map((r) => r.pfJtd) },
              { name: 'Team assumes', color: PURPLE, end: 'Team assumes', values: tr.map((r) => r.teamPf) },
              { name: 'Last 3 months', color: INK, width: 3, end: 'Last 3 months', values: tr.map((r) => r.pf3) },
            ],
          }), { cols: [month, { label: 'Single month', get: (r) => r.pfNow, fmt: pf }, { label: 'Last 3', get: (r) => r.pf3, fmt: pf }, { label: 'Job to date', get: (r) => r.pfJtd, fmt: pf }, { label: 'Team assumes', get: (r) => r.teamPf, fmt: pf }], rows: tr },
          [['Single month', MUTED], ['Last 3 months', INK], ['Job to date', BLUE], ['Team assumes', PURPLE]])),
      panel('l-fc', 'Total hours at completion', `${scope}. Each month’s forecast against what the trend implied.`, (h) => C.time(h, {
            label: 'Total hours at completion', height: 195, x, xfmt: mon, xlong: monLong, fmt: hrs, tfmt: int,
            min: Math.min(...tr.flatMap((r) => [r.budget, r.teamTotal, r.trendTotal ?? r.teamTotal])) * 0.97, ref: { value: tr[0].budget, label: 'Budget' },
            series: [{ name: 'Team forecast', color: PURPLE, end: 'Team forecast', values: tr.map((r) => r.teamTotal) }, { name: 'Trend implies', color: ORANGE, end: 'Trend implies', values: tr.map((r) => r.trendTotal) }],
          }), { cols: [month, { label: 'Team forecast', get: (r) => r.teamTotal, fmt: int }, { label: 'Trend implies', get: (r) => r.trendTotal, fmt: int }, { label: 'Budget', get: (r) => r.budget, fmt: int }], rows: tr },
          [['Team forecast', PURPLE], ['Trend implies', ORANGE]]),
      node('div', { class: 'panel' }, node('div', { class: 'ptitle' }, node('h3', {}, 'Labor forecast detail')), node('p', { class: 'psub' }, 'PF is productivity factor. JTD is job to date.'),
        table([
          { label: 'Work type', left: 1, get: (r) => r.name || 'Total' }, { label: 'Budget hours', get: (r) => r.budget, fmt: int }, { label: 'Hours to date', get: (r) => r.jtdHours, fmt: int },
          { label: 'Earned hours', get: (r) => r.jtdEarned, fmt: int }, { label: '% earned', get: (r) => r.pct, fmt: pct }, { label: 'JTD PF', get: (r) => r.pfJtd, fmt: pf }, { label: '3-mo. PF', get: (r) => r.pf3, fmt: pf },
          { label: 'Team PF', get: (r) => r.teamPf, fmt: pf }, { label: 'Team hours left', get: (r) => r.teamRem, fmt: int }, { label: 'Hours gap', get: (r) => r.gapHours, fmt: int, sign: 1 }, { label: 'Cost gap', get: (r) => r.gapCost, fmt: usd, sign: 1 },
        ], [...sorted.map((r) => ({ ...r, _btn: rowBtn(r.name, L, 'disc') })), { ...total, _total: 1 }], { label: 'Labor forecast detail', selected: L.disc })));
  }

  /* ---------- Rental ---------- */
  const R = { project: 'P1', month: '2022-05', cat: null }, openRows = new Set(['Loaders', 'Loaders|Wheel loader']);
  function drawRental(root) {
    const set = (k) => (v) => { R[k] = v; if (k === 'project') R.cat = null; render(); };
    const cats = M.rentalByCategory(T, R.project, R.month).sort((a, b) => b.idle - a.idle);
    if (R.cat && !cats.some((c) => c.name === R.cat)) R.cat = null;
    const rows = M.rentalRows(T, R.project, R.month, R.cat), st = M.rentalStats(rows), all = M.rentalStats(M.rentalRows(T, R.project, R.month));
    const trend = M.rentalGL(T, R.project, R.month, R.cat), x = trend.map((r) => r.month), last = trend[trend.length - 1];
    const peak = trend.reduce((a, b) => (b.jtd > a.jtd ? b : a)), scope = R.cat || 'All equipment';
    const ut = x.map((m) => ({ month: m, util: M.rentalStats(M.rentalRows(T, R.project, m, R.cat)).util }));
    const catGL = M.uniq(T.dim_equipment.filter((e) => e.project === R.project).map((e) => e.category))
      .map((c) => ({ name: c, jtd: M.rentalGL(T, R.project, R.month, c).at(-1).jtd })).sort((a, b) => a.jtd - b.jtd);
    const low = trend.reduce((a, b) => (b.jtd < a.jtd ? b : a)), recovered = low.jtd < 0 && last.jtd - low.jtd > 0.15 * -low.jtd;
    const gaveBack = peak.jtd > 0 && peak.jtd - last.jtd > 0.15 * peak.jtd;

    root.replaceChildren(
      node('div', { class: 'filters' }, select('Project', R.project, projects, set('project')), select('Month', R.month, monthOpts(2), set('month')), ...[chip(R.cat, () => { R.cat = null; render(); })].filter(Boolean)),
      kpis([
        ['Utilization', pct(st.util), `${monLong(R.month)}, metered ÷ rented hours`],
        ['Rent paid', usdK(st.cost), `${st.machines} machine${st.machines === 1 ? '' : 's'} on rent this month`],
        ['Idle rent', usdK(st.idle), `${pct(st.idle / st.cost)} of this month’s rent`],
        ['Gain / loss to date', usdK(last.jtd), 'rent earned minus rent paid', last.jtd < 0 ? 'neg' : ''],
      ]),
      node('p', { class: 'insight' }, gaveBack
        ? `${scope} peaked ${usdK(peak.jtd)} ahead in ${monLong(peak.month)}. Since then, rent paid has outrun rent earned by ${usdK(peak.jtd - last.jtd)}.`
        : recovered ? `${scope} fell ${usdK(-low.jtd)} behind by ${monLong(low.month)}. Since then, rent earned has outrun rent paid by ${usdK(last.jtd - low.jtd)}.`
        : `${cats[0].name} had the most idle rent in ${monLong(R.month)}: ${usdK(cats[0].idle)} at ${pct(cats[0].util)} utilization.`),
      node('div', { class: 'grid two even' },
        panel('r-cat', 'Utilization by equipment type', `${monLong(R.month)}, most idle rent first. Dashed line is the project average. Click to filter.`, (h) => C.hbar(h, {
          label: 'Utilization', max: 1, ref: all.util, selected: R.cat, onClick: pick(R, 'cat'),
          rows: cats.map((r) => ({ name: r.name, value: r.util, text: pct(r.util), color: YELLOW, tip: [['Utilization', pct(r.util)], ['Machines', String(r.machines)], ['Rent paid', usd(r.cost)], ['Idle rent', usd(r.idle)]] })),
        }), { cols: [{ label: 'Type', left: 1, get: (r) => r.name }, { label: 'Machines', get: (r) => r.machines }, { label: 'Utilization', get: (r) => r.util, fmt: pct }, { label: 'Rent paid', get: (r) => r.cost, fmt: usd }, { label: 'Idle rent', get: (r) => r.idle, fmt: usd }], rows: cats }),
        panel('r-ut', 'Utilization over time', `${scope}. Metered hours ÷ rented hours.`, (h) => C.time(h, {
          label: 'Utilization over time', height: 260, x, xfmt: mon, xlong: monLong, fmt: pct, series: [{ name: 'Utilization', color: INK, width: 2.5, values: ut.map((r) => r.util) }],
        }), { cols: [month, { label: 'Utilization', get: (r) => r.util, fmt: pct }], rows: ut }),
        panel('r-gl', 'Rent earned vs. paid', `${scope}. Earned is the budgeted rent released as work is completed.`, (h) => C.time(h, {
          label: 'Rent earned and paid', height: 260, x, xfmt: mon, xlong: monLong, fmt: axisUsd, tfmt: usd,
          series: [{ name: 'Earned', type: 'bar', color: BLUE, values: trend.map((r) => r.earned) }, { name: 'Paid', type: 'bar', color: RED, values: trend.map((r) => r.spent) }, { name: 'Gain / loss to date', color: INK, width: 2.5, values: trend.map((r) => r.jtd) }],
        }), { cols: [month, { label: 'Earned', get: (r) => r.earned, fmt: usd }, { label: 'Paid', get: (r) => r.spent, fmt: usd }, { label: 'To date', get: (r) => r.jtd, fmt: usd, sign: 1 }], rows: trend },
        [['Earned', BLUE, 'sq'], ['Paid', RED, 'sq'], ['Gain / loss to date', INK]]),
        panel('r-cgl', 'Gain / loss to date by type', 'Includes equipment already returned.', (h) => C.hbar(h, {
          label: 'Gain or loss to date', selected: R.cat, rows: catGL.map((r) => ({ name: r.name, value: r.jtd, text: usdK(r.jtd), color: gl(r.jtd), tip: [['To date', usd(r.jtd)]] })),
        }), { cols: [{ label: 'Type', left: 1, get: (r) => r.name }, { label: 'To date', get: (r) => r.jtd, fmt: usd, sign: 1 }], rows: catGL })),
      matrix(rows));
  }
  function matrix(rows) {
    const weeks = M.uniq(rows.map((r) => r.week_ending)).sort(), out = [];
    const by = (rs, k) => M.uniq(rs.map((r) => r[k])).sort().map((v) => [v, rs.filter((r) => r[k] === v)]);
    const line = (label, key, level, rs) => {
      const open = openRows.has(key);
      const btn = level < 2 ? node('button', { type: 'button', class: 'rowbtn exp', 'aria-expanded': String(open), 'data-key': 'm-' + key, onclick: () => { open ? openRows.delete(key) : openRows.add(key); render(); } }, label) : null;
      out.push({ name: key, label, _btn: btn, _cls: 'lv' + level, rs });
      return open;
    };
    for (const [c, a] of by(rows, 'category')) {
      if (!line(c, c, 0, a)) continue;
      for (const [s, b] of by(a, 'size_class')) if (line(s, `${c}|${s}`, 1, b)) for (const [e, d] of by(b, 'equipment')) line(e, `${c}|${s}|${e}`, 2, d);
    }
    out.push({ name: 'Total', label: 'Total', _total: 1, rs: rows });
    const cols = [{ label: 'Equipment', left: 1, get: (r) => r.label }];
    for (const w of [...weeks, null]) {
      const f = (r) => M.rentalStats(w ? r.rs.filter((q) => q.week_ending === w) : r.rs);
      const blank = (r, k) => { const s = f(r); return s.rent ? s[k] : null; };
      cols.push({ label: 'Metered', get: (r) => blank(r, 'meter'), fmt: int }, { label: 'Rented', get: (r) => blank(r, 'rent'), fmt: int }, { label: 'Util.', get: (r) => blank(r, 'util'), fmt: pct });
    }
    const group = node('tr', { class: 'wk' }, node('td', {}), ...weeks.map((w) => node('th', { colspan: 3, scope: 'colgroup' }, 'Week ending ' + wk(w))), node('th', { colspan: 3, scope: 'colgroup' }, 'Month'));
    return node('div', { class: 'panel matrix' }, node('div', { class: 'ptitle' }, node('h3', {}, 'Weekly utilization, down to the machine')),
      node('p', { class: 'psub' }, 'Expand a type to see size classes, then individual machines. Figures are hours.'), table(cols, out, { group, label: 'Weekly utilization' }));
  }

  /* ---------- Maintenance ---------- */
  const K = { project: 'P1', month: '2022-09', cat: null, type: null };
  function drawMaint(root) {
    const set = (k) => (v) => { K[k] = v; if (k === 'project') K.cat = K.type = null; render(); };
    const f = { project: K.project, month: K.month, category: K.cat, type: K.type }, trend = M.maintTrend(T, f), x = trend.map((r) => r.month);
    const byCat = M.maintBy(T, { ...f, category: null }, 'category').sort((a, b) => a.gl - b.gl), byType = M.maintBy(T, { ...f, type: null }, 'cost_type').sort((a, b) => a.gl - b.gl);
    const total = (rs) => {
      const t = { name: 'Total', _total: 1 };
      for (const k of ['estimate', 'earned', 'spent', 'gl']) t[k] = M.sum(rs, (r) => r[k]);
      t.pct = t.estimate ? t.earned / t.estimate : null;
      return t;
    };
    const tot = total(K.cat ? byCat.filter((r) => r.name === K.cat) : byCat), scope = [K.cat, K.type].filter(Boolean).join(', ') || 'All maintenance';
    const worst = byType[0], unbudgeted = byCat.filter((r) => !r.estimate && r.spent).map((r) => r.name);

    root.replaceChildren(
      node('div', { class: 'filters' }, select('Project', K.project, projects, set('project')), select('As of', K.month, monthOpts(2), set('month')),
        ...[chip(K.cat, () => { K.cat = null; render(); }), chip(K.type, () => { K.type = null; render(); })].filter(Boolean)),
      kpis([
        ['Estimate', tot.estimate ? usdK(tot.estimate) : 'None', 'full maintenance budget'], ['Earned', usdK(tot.earned), tot.estimate ? `${pct(tot.pct)} of the estimate` : 'no budget to earn against'],
        ['Spent', usdK(tot.spent), 'actual cost to date'], ['Gain / loss', usdK(tot.gl), 'earned minus spent', tot.gl < 0 ? 'neg' : ''],
      ]),
      node('p', { class: 'insight' }, (worst.gl < 0 ? `${worst.name} is the largest overrun by cost type${K.cat ? ` for ${K.cat.toLowerCase()}` : ''}, ${usdK(-worst.gl)} past what has been earned.` : 'Every cost type is within what has been earned.')
        + (unbudgeted.length && !K.cat ? ` ${unbudgeted.join(' and ')} had spending with no budget behind it.` : '')),
      node('div', { class: 'grid maint' },
        node('div', { class: 'panel' }, node('div', { class: 'ptitle' }, node('h3', {}, 'Estimate vs. actual by equipment type')), node('p', { class: 'psub' }, 'Worst first. Click a type to filter the charts.'),
          table([
            { label: 'Type', left: 1, get: (r) => r.name }, { label: 'Estimate', get: (r) => r.estimate || null, fmt: usd }, { label: 'Earned', get: (r) => (r.estimate ? r.earned : null), fmt: usd },
            { label: 'Spent', get: (r) => r.spent, fmt: usd }, { label: '% earned', get: (r) => r.pct, fmt: pct }, { label: 'Gain / loss', get: (r) => r.gl, fmt: usd, sign: 1 },
          ], [...byCat.map((r) => ({ ...r, _btn: rowBtn(r.name, K, 'cat') })), total(byCat)], { label: 'Estimate vs. actual', selected: K.cat })),
        node('div', { class: 'stack' },
          panel('m-type', 'Gain / loss by cost type', `${K.cat || 'All equipment'}. Click a bar to filter.`, (h) => C.hbar(h, {
            label: 'Gain or loss', selected: K.type, onClick: pick(K, 'type'),
            rows: byType.map((r) => ({ name: r.name, value: r.gl, text: usdK(r.gl), color: gl(r.gl), tip: [['Earned', usd(r.earned)], ['Spent', usd(r.spent)], ['Gain / loss', usd(r.gl)]] })),
          }), { cols: [{ label: 'Cost type', left: 1, get: (r) => r.name }, { label: 'Earned', get: (r) => r.earned, fmt: usd }, { label: 'Spent', get: (r) => r.spent, fmt: usd }, { label: 'Gain / loss', get: (r) => r.gl, fmt: usd, sign: 1 }], rows: byType }),
          panel('m-cum', 'Cumulative earned vs. spent', `${scope}, through ${monLong(K.month)}.`, (h) => C.time(h, {
            label: 'Cumulative earned and spent', height: 220, x, xfmt: mon, xlong: monLong, fmt: axisUsd, tfmt: usd,
            series: [{ name: 'Earned', color: BLUE, width: 2.5, end: 'Earned', values: trend.map((r) => r.cumEarned) }, { name: 'Spent', color: RED, width: 2.5, end: 'Spent', values: trend.map((r) => r.cumSpent) }],
          }), { cols: [month, { label: 'Earned', get: (r) => r.cumEarned, fmt: usd }, { label: 'Spent', get: (r) => r.cumSpent, fmt: usd }], rows: trend }, [['Earned', BLUE], ['Spent', RED]]))));
  }

  /* ---------- Render ---------- */
  const boards = [['#labor-board', drawLabor], ['#rental-board', drawRental], ['#maint-board', drawMaint]];
  // Redrawing replaces the DOM, so keyboard focus and scroll positions are put back afterwards.
  function render() {
    const a = document.activeElement, key = a && a.getAttribute('data-key'), board = a && a.closest('.board');
    const scrolls = boards.map(([s]) => [...document.querySelectorAll(`${s} .scroll`)].map((n) => n.scrollLeft)), y = scrollY;
    draws = [];
    for (const [s, f] of boards) f($(s));
    draws.forEach((d) => d());
    boards.forEach(([s], i) => document.querySelectorAll(`${s} .scroll`).forEach((n, j) => { n.scrollLeft = scrolls[i][j] || 0; }));
    if (key && board) { const n = [...board.querySelectorAll('[data-key]')].find((q) => q.getAttribute('data-key') === key); if (n) n.focus({ preventScroll: true }); }
    if (scrollY !== y) scrollTo({ top: y, behavior: 'instant' });
  }
  let width = innerWidth, frame;
  addEventListener('resize', () => {
    if (innerWidth === width) return;
    width = innerWidth;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => draws.forEach((d) => d()));
  });
  render();
})();
