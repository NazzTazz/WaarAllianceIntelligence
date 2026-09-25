// Loaded only when the player opens the detailed history. The host owns the
// credential and the status request; this module receives only their result.
const module = {
  id: 'wai-stats',
  version: '0.1.3',
  hostContractVersion: 3,
  async mount(host) {
    if (host?.contractVersion !== 3 || !host.root || !host.signal || typeof host.requestDetail !== 'function') {
      throw new Error('Hôte statistiques incompatible');
    }
    const { root, signal } = host;
    const charts = [];
    let generation = 0;
    let lastDetail;
    let chartWidth = 0;
    let resizeObserver;
    const number = value => new Intl.NumberFormat('fr-FR').format(Number(value) || 0);
    const color = (variable, fallback) => getComputedStyle(document.documentElement).getPropertyValue(variable).trim() || fallback;
    const clearCharts = () => { charts.splice(0).forEach(chart => chart.destroy?.()); };
    const cleanup = () => { generation++; resizeObserver?.disconnect(); clearCharts(); root.replaceChildren(); };
    const shell = document.createElement('div');
    shell.className = 'wai-detail-shell';
    shell.innerHTML = `<div class="wai-detail-header">
      <span><i class="far fa-chart-bar"></i><strong class="wai-stats-title"></strong></span>
      <div class="wai-range-group" aria-label="Période">
        <button type="button" class="wai-range" data-period="24h">24 h</button>
        <button type="button" class="wai-range" data-period="48h">48 h</button>
        <button type="button" class="wai-range" data-period="7d">7 j</button>
        <button type="button" class="wai-range" data-period="14d">14 j</button>
        <button type="button" class="wai-range" data-period="28d">28 j</button>
        <button type="button" class="wai-range" data-period="56d">56 j</button>
      </div>
      <button type="button" class="wai-detail-close" aria-label="Revenir à la page Waar"><i class="far fa-arrow-left"></i><span> Retour</span></button>
    </div>
    <div class="wai-detail-body">
      <p class="wai-detail-loading" role="status"></p>
      <div class="wai-detail-content" hidden>
        <div class="wai-detail-summary" aria-label="Résumé de la période"></div>
        <div class="wai-detail-chart"><canvas class="wai-detail-army"></canvas></div>
        <div class="wai-detail-chart"><canvas class="wai-detail-mining"></canvas></div>
        <div class="wai-detail-chart wai-detail-chart-combats"><canvas class="wai-detail-combats"></canvas></div>
        <p class="wai-detail-count"></p>
      </div>
    </div>`;
    root.replaceChildren(shell);
    const style = document.createElement('style');
    style.textContent = "      .wai-detail-shell { width:100%; color:var(--text); background:var(--surface); border:1px solid var(--border-color);\r\n        border-radius:var(--radius-lg); box-shadow:var(--shadow-sm); overflow:hidden; }\r\n      .wai-detail-header { display:flex; flex-wrap:wrap; align-items:center; gap:.7rem; min-height:42px; padding:.42rem .7rem;\r\n        background:var(--surface-muted); border-bottom:1px solid var(--border-color); color:var(--text); }\r\n      .wai-detail-header > span:first-child { display:flex; align-items:center; color:var(--text); }\r\n      .wai-detail-header > span:first-child i { color:var(--principale); }\r\n      .wai-range-group { display:flex; flex-wrap:wrap; gap:.2rem; margin-left:auto; }\r\n      .wai-range,.wai-detail-close { border:1px solid var(--border-color); color:var(--text-muted); background:var(--surface); cursor:pointer; }\r\n      .wai-range { padding:.2rem .48rem; border-radius:999px; font-size:.68rem; font-weight:600; }\r\n      .wai-range.active,.wai-range:hover { color:#fff; border-color:var(--principale); background:var(--principale); }\r\n      .wai-detail-close { min-height:28px; padding:.2rem .5rem; border-radius:var(--radius-sm); font-size:.68rem; }\r\n      .wai-detail-body { padding:.8rem; }\r\n      .wai-detail-loading { display:flex; align-items:center; justify-content:center; gap:.5rem; min-height:220px; color:var(--text-muted); }\n      .wai-detail-loading[hidden],.wai-detail-content[hidden] { display:none; }\n      .wai-detail-content { display:grid; grid-template-columns:1fr 1fr; gap:.8rem; }\n      .wai-detail-summary { grid-column:1 / -1; display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:.5rem; }\n      .wai-detail-summary > div { display:flex; flex-direction:column; gap:.25rem; padding:.55rem .65rem;\n        border:1px solid var(--border-color); border-radius:var(--radius-md); background:var(--surface-muted); }\n      .wai-detail-summary span { color:var(--text-muted); font-size:.68rem; }\n      .wai-detail-summary strong { color:var(--text); font-size:.9rem; font-variant-numeric:tabular-nums; }\n      .wai-detail-chart { position:relative; min-height:230px; padding:.55rem; border:1px solid var(--border-color); border-radius:var(--radius-md); background:var(--surface); }\r\n      .wai-detail-chart-combats { grid-column:1 / -1; min-height:290px; }\r\n      .wai-detail-count { grid-column:1 / -1; color:var(--text-muted); font-size:.68rem; text-align:right; }\r\n      @media (max-width:767.98px) { .wai-detail-content { grid-template-columns:1fr; }\n        .wai-detail-summary { grid-template-columns:repeat(2,minmax(0,1fr)); }\n        .wai-detail-chart-combats { grid-column:auto; } }\n";
    style.textContent += `.wai-detail-svg-tooltip[hidden]{display:none}
      .wai-detail-svg-tooltip{position:absolute;z-index:2;pointer-events:none;min-width:120px;max-width:220px;
        padding:.4rem .55rem;border:1px solid var(--border-color);border-radius:var(--radius-sm);
        background:var(--surface);box-shadow:var(--shadow-sm);color:var(--text);font-size:.7rem;line-height:1.4}
      .wai-detail-svg-tooltip strong,.wai-detail-svg-tooltip span{display:block;white-space:nowrap}
      .wai-detail-svg-tooltip span::before{content:'●';margin-right:.35rem;color:var(--series-color)}`;
    root.prepend(style);
    root.querySelector('.wai-stats-title').textContent = ` Évolution de ${host.playerName || 'mon compte'}`;
    const loading = root.querySelector('.wai-detail-loading');
    const content = root.querySelector('.wai-detail-content');
    const summary = root.querySelector('.wai-detail-summary');
    const ranges = [...root.querySelectorAll('.wai-range')];
    const options = title => ({
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: true, position: 'top', align: 'end', labels: { boxWidth: 9, boxHeight: 9, usePointStyle: true } },
        title: { display: true, text: title, align: 'start', color: color('--text', '#222'), font: { size: 12, weight: '600' } },
      },
      scales: {
        x: { grid: { display: false }, ticks: { maxTicksLimit: 9, color: color('--text-muted', '#777') } },
        y: { beginAtZero: true, grid: { color: color('--border-color', '#ddd') }, ticks: { color: color('--text-muted', '#777') } },
      },
    });
    const bucketKey = (date, granularity) => {
      const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: granularity === 'hour' ? '2-digit' : undefined, hourCycle: 'h23',
      }).formatToParts(date).map(part => [part.type, part.value]));
      const day = `${parts.year}-${parts.month}-${parts.day}`;
      return granularity === 'hour' ? `${day}T${parts.hour}:00` : day;
    };
    const combatBuckets = (rows, period) => {
      const hourly = period.granularity === 'hour';
      const count = Math.max(1, Number(period.bucketCount) || (hourly ? 168 : 14));
      const indexed = new Map((rows || []).map(row => [String(row.bucket || row.day || ''), row]));
      const end = new Date();
      if (hourly) end.setMinutes(0, 0, 0); else end.setHours(0, 0, 0, 0);
      return Array.from({ length: count }, (_, index) => {
        const date = new Date(end.getTime() - (count - index - 1) * (hourly ? 3600000 : 86400000));
        const row = indexed.get(bucketKey(date, period.granularity)) || {};
        return { at: date.toISOString(), wins: Number(row.wins || 0), losses: Number(row.losses || 0) };
      });
    };
    const svgNode = (name, attributes = {}) => {
      const node = document.createElementNS('http://www.w3.org/2000/svg', name);
      for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
      return node;
    };
    const svgChart = (selector, title, rows, series, label, bars = false) => {
      const canvas = root.querySelector(selector);
      canvas.hidden = true;
      const container = canvas.parentElement;
      const width = Math.max(240, container.clientWidth ? container.clientWidth - 18 : 600);
      const height = bars ? 240 : 210, left = 42, right = 12, top = 28, bottom = 30;
      const plotWidth = width - left - right, plotHeight = height - top - bottom;
      const values = rows.flatMap(row => series.map(item => Number(row[item.key]) || 0));
      const min = bars ? -Math.max(1, ...values) : Math.min(0, ...values);
      const max = bars ? -min : Math.max(1, ...values);
      const x = index => left + (index / Math.max(1, rows.length - 1)) * plotWidth;
      const y = value => top + ((max - value) / (max - min)) * plotHeight;
      const svg = svgNode('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': title });
      svg.style.cssText = `display:block;width:100%;height:${height}px`;
      svg.append(svgNode('text', { x: left, y: 17, fill: color('--text', '#222'), 'font-size': 12, 'font-weight': 600 }));
      svg.lastChild.textContent = title;
      for (const value of [min, 0, max]) {
        const position = y(value);
        svg.append(svgNode('line', { x1: left, x2: width - right, y1: position, y2: position,
          stroke: color('--border-color', '#ddd'), 'stroke-width': 1 }));
        const tick = svgNode('text', { x: left - 5, y: position + 4, 'text-anchor': 'end',
          fill: color('--text-muted', '#777'), 'font-size': 10 });
        tick.textContent = number(value);
        svg.append(tick);
      }
      svg.append(svgNode('rect', { x: left, y: top, width: plotWidth, height: plotHeight,
        fill: 'transparent', 'pointer-events': 'all' }));
      if (rows.length) {
        for (const item of series) {
          const stroke = item.borderColor || item.backgroundColor;
          if (bars) {
            const barWidth = Math.min(14, plotWidth / Math.max(1, rows.length - 1) * .8);
            rows.forEach((row, index) => {
              const value = (item.key === 'losses' ? -1 : 1) * (Number(row[item.key]) || 0);
              if (!value) return;
              const barX = Math.max(left, Math.min(x(index) - barWidth / 2, width - right - barWidth));
              svg.append(svgNode('rect', { x: barX, y: Math.min(y(0), y(value)), width: barWidth,
                height: Math.abs(y(value) - y(0)), fill: stroke }));
            });
          } else {
            const points = rows.map((row, index) => `${x(index).toFixed(1)},${y(Number(row[item.key]) || 0).toFixed(1)}`).join(' ');
            svg.append(svgNode('polyline', { points, fill: 'none', stroke, 'stroke-width': 2 }));
            rows.forEach((row, index) => svg.append(svgNode('circle', { cx: x(index), cy: y(Number(row[item.key]) || 0),
              r: 3, fill: stroke })));
          }
        }
        for (const index of [...new Set([0, Math.floor((rows.length - 1) / 2), rows.length - 1])]) {
          const tick = svgNode('text', { x: x(index), y: height - 7, 'text-anchor': index === 0 ? 'start' : index === rows.length - 1 ? 'end' : 'middle',
            fill: color('--text-muted', '#777'), 'font-size': 10 });
          tick.textContent = label(rows[index]); svg.append(tick);
        }
      } else {
        const empty = svgNode('text', { x: width / 2, y: height / 2, 'text-anchor': 'middle', fill: color('--text-muted', '#777') });
        empty.textContent = 'Pas encore assez de données'; svg.append(empty);
      }
      container.append(svg);
      if (!rows.length) return;
      const tooltip = document.createElement('div');
      tooltip.className = 'wai-detail-svg-tooltip';
      tooltip.hidden = true;
      tooltip.setAttribute('aria-hidden', 'true');
      container.append(tooltip);
      const marker = svgNode('line', { y1: top, y2: height - bottom,
        stroke: color('--text-muted', '#777'), 'stroke-width': 1, 'stroke-dasharray': '3 3' });
      marker.style.cssText = 'display:none;pointer-events:none';
      svg.append(marker);
      let shownIndex = -1;
      svg.addEventListener('pointermove', event => {
        const bounds = svg.getBoundingClientRect();
        if (!bounds.width) return;
        const position = ((event.clientX - bounds.left) / bounds.width) * width;
        const index = Math.max(0, Math.min(rows.length - 1,
          Math.round((position - left) / plotWidth * Math.max(1, rows.length - 1))));
        if (index !== shownIndex) {
          const heading = document.createElement('strong');
          heading.textContent = label(rows[index]);
          const lines = series.map(item => {
            const line = document.createElement('span');
            line.textContent = `${item.label} : ${number(rows[index][item.key])}`;
            line.style.setProperty('--series-color', item.borderColor || item.backgroundColor);
            return line;
          });
          tooltip.replaceChildren(heading, ...lines);
          shownIndex = index;
        }
        marker.setAttribute('x1', String(x(index)));
        marker.setAttribute('x2', String(x(index)));
        marker.style.display = '';
        tooltip.hidden = false;
        const parent = container.getBoundingClientRect();
        const nearX = event.clientX - parent.left + 12;
        const nearY = event.clientY - parent.top + 12;
        tooltip.style.left = `${Math.max(4, Math.min(nearX, parent.width - tooltip.offsetWidth - 4))}px`;
        tooltip.style.top = `${Math.max(4, Math.min(nearY, parent.height - tooltip.offsetHeight - 4))}px`;
      });
      svg.addEventListener('pointerleave', () => { tooltip.hidden = true; marker.style.display = 'none'; shownIndex = -1; });
    };
    const render = detail => {
      lastDetail = detail;
      chartWidth = root.querySelector('.wai-detail-chart-combats').clientWidth;
      clearCharts();
      root.querySelectorAll('.wai-detail-chart svg').forEach(svg => svg.remove());
      root.querySelectorAll('.wai-detail-svg-tooltip').forEach(tooltip => tooltip.remove());
      root.querySelectorAll('.wai-detail-chart canvas').forEach(canvas => { canvas.hidden = false; });
      const period = detail.period || { key: '14d', bucketCount: 14, granularity: 'day' };
      const army = detail.army || [], mining = detail.mining || [];
      const combats = combatBuckets(detail.combats || [], period);
      const events = detail.combatEvents || [];
      const latestArmy = army.at(-1), latestMining = mining.at(-1);
      const wins = combats.reduce((sum, row) => sum + row.wins, 0);
      const losses = combats.reduce((sum, row) => sum + row.losses, 0);
      summary.replaceChildren();
      for (const [label, value] of [
        ['Armée offensive', latestArmy ? number(latestArmy.offense) : '—'],
        ['Armée défensive', latestArmy ? number(latestArmy.defense) : '—'],
        ['Production nette / h', latestMining ? number(latestMining.net) : '—'],
        ['Combats enregistrés', `${number(wins)} gagnés · ${number(losses)} perdus`],
      ]) {
        const item = document.createElement('div');
        const heading = document.createElement('span'), strong = document.createElement('strong');
        heading.textContent = label; strong.textContent = value;
        item.append(heading, strong); summary.append(item);
      }
      root.querySelector('.wai-detail-count').textContent = `${number(events.length)} combats détaillés sur la période · données observées par WAI`;
      loading.hidden = true; content.hidden = false;
      const label = row => new Date(row.at).toLocaleString('fr-FR', period.granularity === 'hour'
        ? { weekday: period.key === '7d' ? 'short' : undefined, hour: '2-digit', minute: '2-digit' }
        : { day: '2-digit', month: 'short' });
      if (typeof window.Chart !== 'function') {
        svgChart('.wai-detail-army', 'Armée brute', army, [
          { key: 'offense', label: 'Offensive', borderColor: color('--principale', '#4c8bc9') },
          { key: 'defense', label: 'Défensive', borderColor: color('--bleu', '#6688b8') },
        ], label);
        svgChart('.wai-detail-mining', 'Production minière nette / h', mining, [
          { key: 'net', label: 'Production nette', borderColor: color('--vert', '#85b27f') },
        ], label);
        svgChart('.wai-detail-combats', `Combats par ${period.granularity === 'hour' ? 'heure' : 'jour'}`, combats, [
          { key: 'wins', label: 'Gagnés', backgroundColor: color('--vert', '#85b27f') },
          { key: 'losses', label: 'Perdus', backgroundColor: color('--rouge', '#c66') },
        ], label, true);
        return;
      }
      const line = (selector, title, rows, datasets) => {
        charts.push(new window.Chart(root.querySelector(selector), {
          type: 'line',
          data: { labels: rows.map(label), datasets: datasets.map(dataset => ({ ...dataset, data: rows.map(row => row[dataset.key]), tension: .22, pointRadius: 1.7, borderWidth: 2 })) },
          options: options(title),
        }));
      };
      line('.wai-detail-army', 'Armée brute', army, [
        { key: 'offense', label: 'Offensive', borderColor: color('--principale', '#4c8bc9'), backgroundColor: color('--principale', '#4c8bc9') },
        { key: 'defense', label: 'Défensive', borderColor: color('--bleu', '#6688b8'), backgroundColor: color('--bleu', '#6688b8') },
      ]);
      line('.wai-detail-mining', 'Production minière nette / h', mining, [
        { key: 'net', label: 'Production nette', borderColor: color('--vert', '#85b27f'), backgroundColor: color('--vert', '#85b27f') },
      ]);
      const combatOptions = options(`Combats par ${period.granularity === 'hour' ? 'heure' : 'jour'}`);
      combatOptions.scales.y.suggestedMin = -1;
      combatOptions.plugins.tooltip = { callbacks: { label: context => `${context.dataset.label} : ${Math.abs(context.parsed.y)}` } };
      charts.push(new window.Chart(root.querySelector('.wai-detail-combats'), {
        type: 'bar',
        data: { labels: combats.map(label), datasets: [
          { label: 'Gagnés', data: combats.map(row => row.wins), backgroundColor: color('--vert', '#85b27f'), borderRadius: 2 },
          { label: 'Perdus', data: combats.map(row => -row.losses), backgroundColor: color('--rouge', '#c66'), borderRadius: 2 },
        ] }, options: combatOptions,
      }));
    };
    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver(() => {
        const width = root.querySelector('.wai-detail-chart-combats')?.clientWidth || 0;
        if (lastDetail && typeof window.Chart !== 'function' && width > 0 && Math.abs(width - chartWidth) > 2) render(lastDetail);
      });
      resizeObserver.observe(root.querySelector('.wai-detail-chart-combats'));
    }
    const load = async period => {
      const turn = ++generation;
      ranges.forEach(button => button.classList.toggle('active', button.dataset.period === period));
      loading.hidden = false; loading.textContent = 'Chargement de l’historique WAI…';
      content.hidden = true;
      try {
        const detail = await host.requestDetail(period);
        if (!signal.aborted && turn === generation) render(detail);
      } catch (error) {
        if (!signal.aborted && turn === generation) loading.textContent = error instanceof Error ? error.message : 'Historique WAI indisponible';
      }
    };
    root.querySelector('.wai-detail-close').addEventListener('click', host.close);
    ranges.forEach(button => button.addEventListener('click', () => void load(button.dataset.period)));
    signal.addEventListener('abort', cleanup, { once: true });
    void load('7d');
    return cleanup;
  },
};

export default module;
