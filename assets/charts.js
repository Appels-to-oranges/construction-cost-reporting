// Small SVG chart helpers. No libraries.
(function (g) {
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs = {}, text) => {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) if (attrs[k] != null) n.setAttribute(k, attrs[k]);
    if (text != null) n.textContent = text;
    return n;
  };

  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.hidden = true;
  document.body.append(tip);
  function showTip(x, y, title, rows) {
    tip.replaceChildren();
    const h = document.createElement('strong');
    h.textContent = title;
    tip.append(h);
    for (const [label, value, color] of rows) {
      const r = document.createElement('div'), s = document.createElement('span'), b = document.createElement('b');
      if (color) { const i = document.createElement('i'); i.style.background = color; s.append(i); }
      s.append(label);
      b.textContent = value;
      r.append(s, b);
      tip.append(r);
    }
    tip.hidden = false;
    const w = tip.offsetWidth, ht = tip.offsetHeight;
    tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, x + 14 + w > innerWidth ? x - w - 14 : x + 14)) + 'px';
    tip.style.top = Math.max(8, Math.min(innerHeight - ht - 8, y - ht / 2)) + 'px';
  }
  const hideTip = () => { tip.hidden = true; };
  addEventListener('scroll', hideTip, { passive: true });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') hideTip(); });

  function ticks(lo, hi, n = 4) {
    if (lo === hi) hi = lo + 1;
    const raw = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
    const out = [];
    for (let v = Math.floor(lo / step) * step; v < hi + step * 0.999; v += step) out.push(+v.toPrecision(10));
    return out;
  }
  const svg = (host, h, label) => {
    const w = Math.max(260, host.clientWidth - 20);
    const s = el('svg', { viewBox: `0 0 ${w} ${h}`, width: w, height: h, role: 'group', 'aria-label': label });
    host.replaceChildren(s);
    return [s, w];
  };
  // Bar with rounding only on the end away from zero.
  function bar(x0, x1, y, h, vertical) {
    const len = Math.abs(x1 - x0), r = Math.min(3, len, h / 2), d = x1 >= x0 ? 1 : -1;
    return vertical
      ? `M${y},${x0}V${x1 - d * r}Q${y},${x1} ${y + r},${x1}H${y + h - r}Q${y + h},${x1} ${y + h},${x1 - d * r}V${x0}Z`
      : `M${x0},${y}H${x1 - d * r}Q${x1},${y} ${x1},${y + r}V${y + h - r}Q${x1},${y + h} ${x1 - d * r},${y + h}H${x0}Z`;
  }

  /* Horizontal bars. Rows can be clicked to filter. */
  function hbar(host, o) {
    const rh = 27, top = 6, H = top + o.rows.length * rh + 8, [s, W] = svg(host, H, o.label);
    const left = 148, vals = o.rows.map((r) => r.value ?? 0);
    const neg = Math.min(0, ...vals), pos = Math.max(0, ...vals, o.max || 0);
    const padL = neg < 0 ? 62 : 0, padR = 62;
    const X = (v) => left + padL + ((v - neg) / (pos - neg || 1)) * (W - left - padL - padR);
    if (o.ref != null) s.append(el('line', { x1: X(o.ref), x2: X(o.ref), y1: 0, y2: H - 4, class: 'ref' }));
    s.append(el('line', { x1: X(0), x2: X(0), y1: 0, y2: H - 4, class: 'axis' }));
    o.rows.forEach((r, i) => {
      const y = top + i * rh, on = o.selected === r.name, dim = o.selected && !on, n = (r.value ?? 0) < 0;
      const G = el('g', {
        class: 'row' + (dim ? ' dim' : '') + (o.onClick ? ' click' : ''), tabindex: 0, role: o.onClick ? 'button' : 'img',
        'aria-pressed': o.onClick ? String(on) : null, 'aria-label': `${r.name}: ${r.text}`, 'data-key': o.label + r.name,
      });
      G.append(el('rect', { x: 0, y: y - 2, width: W, height: rh, class: 'hit' }));
      G.append(el('text', { x: left - 8, y: y + 16, 'text-anchor': 'end' }, r.name));
      if (r.value) G.append(el('path', { d: bar(X(0), X(r.value), y + 4, 15), fill: r.color, class: 'mark' }));
      G.append(el('text', { x: X(r.value ?? 0) + (n ? -6 : 6), y: y + 16, 'text-anchor': n ? 'end' : 'start', class: 'val' }, r.text));
      const show = (e) => {
        const b = G.getBoundingClientRect();
        showTip(e.clientX ?? b.left + b.width / 2, e.clientY ?? b.top, r.name, r.tip || [[o.label, r.text]]);
      };
      G.addEventListener('pointermove', show);
      G.addEventListener('focus', () => { if (G.matches(':focus-visible')) show({}); });
      G.addEventListener('pointerleave', hideTip);
      G.addEventListener('blur', hideTip);
      if (o.onClick) {
        G.addEventListener('click', () => { hideTip(); o.onClick(r.name); });
        G.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); o.onClick(r.name); } });
      }
      s.append(G);
    });
  }

  /* Time chart: columns and/or lines on ONE scale. */
  function time(host, o) {
    const H = o.height || 230, [s, W] = svg(host, H, o.label), ends = o.series.filter((d) => d.end);
    const L = 52, R = ends.length ? 100 : 12, T = 12, B = 26, n = o.x.length;
    const all = o.series.flatMap((d) => d.values).filter((v) => v != null);
    const tk = ticks(o.min ?? Math.min(0, ...all), Math.max(...all, o.ref ? o.ref.value : -Infinity)), lo = tk[0], hi = tk[tk.length - 1];
    const Y = (v) => T + ((hi - v) / (hi - lo)) * (H - T - B), band = (W - L - R) / n, X = (i) => L + band * (i + 0.5);
    for (const t of tk) {
      s.append(el('line', { x1: L, x2: W - R, y1: Y(t), y2: Y(t), class: t === 0 ? 'axis' : 'gline' }));
      s.append(el('text', { x: L - 7, y: Y(t) + 4, 'text-anchor': 'end', class: 'tick' }, o.fmt(t)));
    }
    const every = Math.ceil(n / Math.max(2, Math.floor((W - L - R) / 58)));
    o.x.forEach((m, i) => { if (i % every === 0) s.append(el('text', { x: X(i), y: H - 8, 'text-anchor': 'middle', class: 'tick' }, o.xfmt(m))); });
    const hover = el('rect', { y: T, height: H - T - B, width: band, class: 'band', visibility: 'hidden' });
    s.append(hover);
    const cols = o.series.filter((d) => d.type === 'bar'), cw = Math.min(16, (band - 4) / Math.max(1, cols.length));
    cols.forEach((d, k) => d.values.forEach((v, i) => {
      if (v) s.append(el('path', { d: bar(Y(0), Y(v), X(i) - (cols.length * cw) / 2 + k * cw + 1, Math.max(1, cw - 2), true).replace(/NaN/g, 0), fill: d.color }));
    }));
    if (o.ref) {
      s.append(el('line', { x1: L, x2: W - R, y1: Y(o.ref.value), y2: Y(o.ref.value), class: 'ref' }));
      s.append(el('text', { x: W - R + 10, y: Y(o.ref.value) + 4, class: 'reflabel' }, ''));
    }
    const dots = [];
    for (const d of o.series.filter((q) => q.type !== 'bar')) {
      let p = '', pen = false;
      d.values.forEach((v, i) => {
        if (v == null) { pen = false; return; }
        p += `${pen ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`;
        pen = true;
      });
      s.append(el('path', { d: p, fill: 'none', stroke: d.color, 'stroke-width': d.width || 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
      const dot = el('circle', { r: 4.5, fill: d.color, class: 'dot', visibility: 'hidden' });
      s.append(dot);
      dots.push([dot, d]);
    }
    // End labels, nudged apart when the lines finish close together.
    const labs = ends.map((d) => {
      let i = d.values.length - 1;
      while (i > 0 && d.values[i] == null) i--;
      return { text: d.end, color: d.color, x: X(i), y: Y(d.values[i] ?? 0) };
    });
    if (o.ref) labs.push({ text: o.ref.label, x: W - R - 8, y: Y(o.ref.value), ref: true });
    labs.sort((a, b) => a.y - b.y);
    labs.forEach((l, i) => { l.ty = i ? Math.max(l.y, labs[i - 1].ty + 15) : Math.max(T + 2, l.y); });
    const over = labs.length ? labs[labs.length - 1].ty - (H - B) : 0;
    if (over > 0) labs.forEach((l) => { l.ty -= over; });
    for (const l of labs) {
      if (!l.ref) s.append(el('circle', { cx: l.x, cy: l.y, r: 4, fill: l.color, class: 'dot' }));
      s.append(el('text', { x: W - R + 6, y: l.ty + 4, class: l.ref ? 'reflabel' : 'end' }, l.text));
    }
    let at = n - 1;
    const show = (i, cx, cy) => {
      at = Math.max(0, Math.min(n - 1, i));
      hover.setAttribute('x', X(at) - band / 2);
      hover.setAttribute('visibility', 'visible');
      for (const [dot, d] of dots) {
        const v = d.values[at];
        dot.setAttribute('visibility', v == null ? 'hidden' : 'visible');
        if (v != null) { dot.setAttribute('cx', X(at)); dot.setAttribute('cy', Y(v)); }
      }
      const b = s.getBoundingClientRect();
      showTip(cx ?? b.left + X(at), cy ?? b.top + H / 2, o.xlong(o.x[at]),
        o.series.map((d) => [d.name, d.values[at] == null ? 'no work' : (o.tfmt || o.fmt)(d.values[at]), d.color]));
    };
    const off = () => { hideTip(); hover.setAttribute('visibility', 'hidden'); dots.forEach(([d]) => d.setAttribute('visibility', 'hidden')); };
    const hit = el('rect', { x: L, y: 0, width: W - L - R, height: H, class: 'hit', tabindex: 0, role: 'img', 'aria-label': `${o.label}. Use the left and right arrow keys to read values.` });
    hit.addEventListener('pointermove', (e) => show(Math.floor((e.clientX - s.getBoundingClientRect().left - L) / band), e.clientX, e.clientY));
    hit.addEventListener('pointerleave', off);
    hit.addEventListener('blur', off);
    hit.addEventListener('focus', () => { if (hit.matches(':focus-visible')) show(at); });
    hit.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); show(at + (e.key === 'ArrowRight' ? 1 : -1)); }
    });
    s.append(hit);
  }
  g.C = { hbar, time };
})(globalThis);
