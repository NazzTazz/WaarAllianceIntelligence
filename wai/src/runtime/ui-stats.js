  const KNOWLEDGE_LABELS = {
    identity: 'Identité',
    alliance: 'Alliance',
    army: 'Armée'
  };
  const KNOWLEDGE_ICONS = {
    fresh: 'fas fa-check-circle wai-knowledge-fresh',
    aging: 'fas fa-clock wai-knowledge-aging',
    stale: 'fas fa-exclamation-circle wai-knowledge-stale',
    unknown: 'far fa-circle wai-knowledge-unknown'
  };

  function compactNumber(value) {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? new Intl.NumberFormat('fr-FR').format(numeric) : '—';
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';

  function chartElement(name, attributes = {}) {
    const element = document.createElementNS(SVG_NS, name);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
    return element;
  }

  function renderMiniChart(container, definition) {
    container.replaceChildren();
    const rows = Array.isArray(definition.rows) ? definition.rows.filter(row => Number.isFinite(new Date(row?.at).getTime())) : [];
    const heading = document.createElement('div');
    heading.className = 'wai-chart-heading';
    const title = document.createElement('strong');
    title.textContent = definition.title;
    const legend = document.createElement('span');
    legend.className = 'wai-chart-legend';
    const latest = rows.at(-1);
    for (const series of definition.series) {
      const item = document.createElement('span');
      item.className = `wai-chart-legend-${series.className}`;
      item.textContent = `${series.label} ${latest ? compactNumber(latest[series.key]) : '—'}`;
      legend.append(item);
    }
    heading.append(title, legend);
    container.append(heading);
    if (!rows.length) {
      const empty = document.createElement('div');
      empty.className = 'wai-chart-empty';
      empty.textContent = 'Pas encore assez de données';
      container.append(empty);
      return;
    }

    const width = 242;
    const height = 66;
    const pad = 4;
    const times = rows.map(row => new Date(row.at).getTime());
    const values = rows.flatMap(row => definition.series.map(series => Number(row[series.key])).filter(Number.isFinite));
    const minTime = Math.min(...times);
    const maxTime = Math.max(...times);
    const minValue = Math.min(0, ...values);
    const maxValue = Math.max(1, ...values);
    const x = value => pad + ((value - minTime) / Math.max(1, maxTime - minTime)) * (width - pad * 2);
    const y = value => height - pad - ((value - minValue) / Math.max(1, maxValue - minValue)) * (height - pad * 2);
    const svg = chartElement('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': definition.title });
    svg.classList.add('wai-chart-svg');
    svg.append(chartElement('line', { x1: pad, x2: width - pad, y1: height - pad, y2: height - pad, class: 'wai-chart-axis' }));
    for (const series of definition.series) {
      const points = rows
        .map((row, index) => ({ at: times[index], value: Number(row[series.key]) }))
        .filter(point => Number.isFinite(point.value));
      if (!points.length) continue;
      const polyline = chartElement('polyline', {
        points: points.map(point => `${x(point.at).toFixed(1)},${y(point.value).toFixed(1)}`).join(' '),
        class: `wai-chart-line wai-chart-line-${series.className}`,
      });
      const tooltip = chartElement('title');
      tooltip.textContent = `${series.label} : ${compactNumber(points.at(-1).value)}`;
      polyline.append(tooltip);
      svg.append(polyline);
    }
    container.append(svg);
  }

  function recentCombatDays(rows, numberOfDays = 14) {
    const indexed = new Map((Array.isArray(rows) ? rows : []).map(row => [String(row?.day || '').slice(0, 10), row]));
    const end = new Date();
    end.setUTCHours(0, 0, 0, 0);
    return Array.from({ length: numberOfDays }, (_, index) => {
      const date = new Date(end.getTime() - (numberOfDays - index - 1) * 86400000);
      const day = date.toISOString().slice(0, 10);
      const row = indexed.get(day) || {};
      return { day, wins: Number(row.wins || 0), losses: Number(row.losses || 0) };
    });
  }

  function renderCombatColumns(container, rows) {
    container.replaceChildren();
    const days = recentCombatDays(rows);
    const heading = document.createElement('div');
    heading.className = 'wai-chart-heading';
    const title = document.createElement('strong');
    title.textContent = 'Combats par jour';
    const legend = document.createElement('span');
    legend.className = 'wai-chart-legend';
    for (const [label, className] of [['Gagnés', 'wins'], ['Perdus', 'losses']]) {
      const item = document.createElement('span');
      item.className = `wai-chart-legend-${className}`;
      item.textContent = label;
      legend.append(item);
    }
    heading.append(title, legend);
    container.append(heading);

    const width = 242;
    const height = 70;
    const pad = 4;
    const zeroY = height / 2;
    const maxValue = Math.max(1, ...days.flatMap(day => [day.wins, day.losses]));
    const slot = (width - pad * 2) / days.length;
    const barWidth = Math.max(2, slot * .56);
    const scale = (zeroY - pad) / maxValue;
    const svg = chartElement('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': 'Combats gagnés et perdus par jour' });
    svg.classList.add('wai-chart-svg', 'wai-combat-columns');
    svg.append(chartElement('line', { x1: pad, x2: width - pad, y1: zeroY, y2: zeroY, class: 'wai-chart-axis wai-chart-zero' }));
    days.forEach((day, index) => {
      const x = pad + index * slot + (slot - barWidth) / 2;
      const winHeight = day.wins * scale;
      const lossHeight = day.losses * scale;
      if (winHeight > 0) svg.append(chartElement('rect', { x, y: zeroY - winHeight, width: barWidth, height: winHeight, rx: 1, class: 'wai-combat-win' }));
      if (lossHeight > 0) svg.append(chartElement('rect', { x, y: zeroY, width: barWidth, height: lossHeight, rx: 1, class: 'wai-combat-loss' }));
      const hit = chartElement('rect', { x: pad + index * slot, y: 0, width: slot, height, class: 'wai-chart-hit' });
      const tooltip = chartElement('title');
      tooltip.textContent = `${new Date(`${day.day}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} : ${day.wins} victoire${day.wins > 1 ? 's' : ''}, ${day.losses} défaite${day.losses > 1 ? 's' : ''}`;
      hit.append(tooltip);
      svg.append(hit);
    });
    container.append(svg);
  }

  function renderEvolution(panel, evolution = {}) {
    renderMiniChart(panel.querySelector('.wai-chart-army'), {
      title: 'Armée brute', rows: evolution.army,
      series: [
        { key: 'offense', label: 'Off.', className: 'offense' },
        { key: 'defense', label: 'Déf.', className: 'defense' },
      ],
    });
    renderMiniChart(panel.querySelector('.wai-chart-mining'), {
      title: 'Production nette / h', rows: evolution.mining,
      series: [{ key: 'net', label: 'Net', className: 'mining' }],
    });
    renderCombatColumns(panel.querySelector('.wai-chart-combats'), evolution.combats);
  }

  function chartColor(variable, fallback) {
    return getComputedStyle(document.documentElement).getPropertyValue(variable).trim() || fallback;
  }

  const ARMY_COMPOSITION_UNITS = [
    { key: 'soldats', label: 'Soldats', colorVariable: '--text-muted', fallbackColor: '#7c8795' },
    { key: 'lanciers', label: 'Lanciers', colorVariable: '--principale', fallbackColor: '#d98032' },
    { key: 'archers', label: 'Archers', colorVariable: '--vert', fallbackColor: '#4f9d69' },
    { key: 'chevaliers', label: 'Chevaliers', colorVariable: '--bleu', fallbackColor: '#4c78a8' },
  ];

  const ARMY_COMPOSITION_ADVICE = {
    lanciers: 'Plus la proportion de lanciers est élevée, plus vous pouvez subir d’attaques chaque heure.',
    chevaliers: 'Plus la proportion de chevaliers est élevée, plus vous pouvez lancer d’attaques chaque heure.',
  };

  function armyCompositionPercentage(amount, total) {
    const percentage = total > 0 ? amount / total * 100 : 0;
    return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(percentage)} %`;
  }

  function destroyArmyCompositionChart() {
    armyCompositionChart?.destroy?.();
    armyCompositionChart = null;
  }

  function renderArmyComposition() {
    const existing = document.querySelector('#wai-army-composition');
    if (location.pathname.replace(/\/+$/, '') !== '/armee' || !sourceArmy) {
      destroyArmyCompositionChart();
      existing?.remove();
      return;
    }

    const form = document.querySelector('form[action$="/armee/acheter"]');
    if (!form) return;
    const units = ARMY_COMPOSITION_UNITS.map(unit => ({
      ...unit,
      amount: Math.max(0, Math.trunc(Number(sourceArmy[unit.key]) || 0)),
      color: chartColor(unit.colorVariable, unit.fallbackColor),
    }));
    const total = units.reduce((sum, unit) => sum + unit.amount, 0);
    const fingerprint = units.map(unit => `${unit.key}:${unit.amount}`).join('|');

    let section = existing;
    if (!section) {
      section = document.createElement('section');
      section.id = 'wai-army-composition';
      section.className = 'col-12 wai-army-composition';
      section.setAttribute('aria-labelledby', 'wai-army-composition-title');
      section.innerHTML = `
        <div class="wai-army-composition-card">
          <h3 id="wai-army-composition-title">Composition de l’armée</h3>
          <div class="wai-army-composition-body">
            <div class="wai-army-composition-chart">
              <canvas role="img"></canvas>
              <div class="wai-army-composition-total"><strong></strong><span></span></div>
            </div>
            <ul class="wai-army-composition-legend" aria-label="Répartition des unités"></ul>
          </div>
        </div>`;
      form.insertAdjacentElement('afterend', section);
    } else if (section.previousElementSibling !== form) {
      form.insertAdjacentElement('afterend', section);
    }

    if (section.dataset.armyFingerprint === fingerprint && armyCompositionChart) return;
    section.dataset.armyFingerprint = fingerprint;
    const totalContainer = section.querySelector('.wai-army-composition-total');
    totalContainer.querySelector('strong').textContent = compactNumber(total);
    totalContainer.querySelector('span').textContent = total === 1 ? 'unité' : 'unités';

    const legend = section.querySelector('.wai-army-composition-legend');
    legend.replaceChildren();
    for (const unit of units) {
      const item = document.createElement('li');
      item.dataset.unit = unit.key;
      const row = document.createElement('div');
      row.className = 'wai-army-composition-legend-row';
      const swatch = document.createElement('i');
      swatch.className = 'wai-army-composition-swatch';
      swatch.style.backgroundColor = unit.color;
      const label = document.createElement('span');
      label.textContent = unit.label;
      const amount = document.createElement('strong');
      amount.textContent = compactNumber(unit.amount);
      const percentage = document.createElement('small');
      percentage.textContent = armyCompositionPercentage(unit.amount, total);
      row.append(swatch, label, amount, percentage);
      item.append(row);
      if (ARMY_COMPOSITION_ADVICE[unit.key]) {
        const advice = document.createElement('p');
        advice.className = 'wai-army-composition-advice';
        advice.textContent = ARMY_COMPOSITION_ADVICE[unit.key];
        item.append(advice);
      }
      legend.append(item);
    }

    const canvas = section.querySelector('canvas');
    canvas.setAttribute('aria-label', `Composition de l’armée : ${units.map(unit => `${unit.label}, ${unit.amount}`).join(' ; ')}. Total : ${total} unités.`);
    destroyArmyCompositionChart();
    if (typeof window.Chart !== 'function') {
      canvas.hidden = true;
      return;
    }
    canvas.hidden = false;
    const displayedUnits = units.filter(unit => unit.amount > 0);
    armyCompositionChart = new window.Chart(canvas, {
      type: 'doughnut',
      data: {
        labels: displayedUnits.map(unit => unit.label),
        datasets: [{
          data: displayedUnits.map(unit => unit.amount),
          backgroundColor: displayedUnits.map(unit => unit.color),
          borderColor: chartColor('--surface', '#fff'),
          borderWidth: 2,
          hoverOffset: 5,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '68%',
        animation: { duration: 250 },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              title: () => [],
              label: context => {
                const unit = displayedUnits[context.dataIndex];
                const noun = unit.amount === 1 ? 'unité' : 'unités';
                return `${unit.label} : ${compactNumber(unit.amount)} ${noun} (${armyCompositionPercentage(unit.amount, total)})`;
              },
            },
          },
        },
      },
    });
  }

  function installStatsNavigation() {
    const menu = document.querySelector('#menu_principal');
    if (!menu || menu.querySelector('.wai-stats-nav-item')) return;
    const item = document.createElement('li');
    item.className = 'nav-item dropdown wai-stats-nav-item';
    item.innerHTML = `
      <a class="nav-link wai-stats-nav-link" href="#wai-stats" role="button" aria-controls="wai-stats-view">
        <i class="far fa-chart-bar"></i>
        <span>Stats</span>
      </a>`;
    menu.append(item);
    item.querySelector('a').addEventListener('click', event => {
      event.preventDefault();
      openStatsView();
    });
    menu.querySelectorAll('.nav-link:not(.wai-stats-nav-link)').forEach(link => {
      link.addEventListener('click', closeStatsView);
    });
  }
