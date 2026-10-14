const ARMY_COMPOSITION_UNITS = [
  { key: 'soldats', label: 'Soldats' }, { key: 'lanciers', label: 'Lanciers' },
  { key: 'archers', label: 'Archers' }, { key: 'chevaliers', label: 'Chevaliers' }
 ];
function armyLedgerRows(army, barracks, weather, model) {
  const known = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  const weatherRule = model.weather[weather?.current];
  return ARMY_COMPOSITION_UNITS.flatMap(unit => ['attack', 'defense'].map(stat => {
    const count = army[unit.key];
    const raw = known(count) ? count * model.stats[unit.key][stat] : null;
    const bonus = stat === 'defense' ? 1 : known(barracks?.multiplier) ? barracks.multiplier : null;
    const morale = known(army.moral) ? army.moral / 100 : null;
    const factor = weatherRule ? weatherRule.unit === unit.key ? weatherRule.factor : 1 : null;
    const afterBarracks = raw !== null && bonus !== null ? raw * bonus : null;
    const afterMorale = afterBarracks !== null && morale !== null ? afterBarracks * morale : null;
    const afterWeather = afterMorale !== null && factor !== null ? afterMorale * factor : null;
    const total = afterWeather !== null ? afterWeather * (army.boosted ? 2 : 1) : null;
    return { key: unit.key, label: unit.label, stat, count, raw,
      barracks: afterBarracks !== null ? afterBarracks - raw : null,
      morale: afterMorale !== null ? afterMorale - afterBarracks : null,
      weather: afterWeather !== null ? afterWeather - afterMorale : null,
      boost: total !== null ? total - afterWeather : null, total };
  }));
}

const module = {
  id: 'wai-army-ledger', version: '0.1.0', hostContractVersion: 3,
  mount(host) {
    const { root, signal } = host;
    const document = root.ownerDocument;
    const window = document.defaultView;
    const norm = value => String(value ?? '').replace(/\s+/g, ' ').trim();
    const number = value => {
      const match = String(value ?? '').replace(/[\s\u00a0\u202f]/g, '').match(/-?\d+/);
      return match ? Number(match[0]) : null;
    };
    let ARMY_LEDGER_MODEL = { stats: {}, weather: {} };
    let contextLoaded = false;
    let sourceBarracks = null, sourceWeather = null;
    let disposed = false, pending = false, queued = false;
    let generation = 0;
    let section = null;
    const style = document.createElement('style');
    style.textContent = ` 
      .wai-army-ledger { margin:1rem 0; }
      .wai-army-ledger-card { padding:1rem; color:var(--text); background:var(--surface); border:1px solid var(--border-color); border-radius:var(--radius-lg); box-shadow:var(--shadow-sm); }
      .wai-army-ledger h3 { margin:0 0 .8rem; font-size:1rem; font-weight:700; }
      .wai-army-ledger-scroll { overflow-x:auto; }
      .wai-army-ledger table { width:100%; border-collapse:collapse; font-size:.78rem; color:var(--text); font-variant-numeric:tabular-nums; }
      .wai-army-ledger caption { color:var(--text-muted); text-align:left; padding-bottom:.6rem; }
      .wai-army-ledger th,.wai-army-ledger td { padding:.45rem .55rem; border-bottom:1px solid var(--border-color); text-align:right; white-space:nowrap; }
      .wai-army-ledger th:first-child { text-align:left; }
      .wai-army-ledger thead,.wai-army-ledger tfoot { background:var(--surface-muted); }
      .wai-army-ledger tr[data-stat="defense"] { border-bottom:2px solid var(--border-color); }
      .wai-army-ledger-reconciliation td { text-align:left; white-space:normal; color:var(--text-muted); }
      .wai-army-ledger-note { margin:.7rem 0 0; color:var(--text-muted); font-size:.72rem; line-height:1.5; }
    `;
    const current = () => !disposed && !signal.aborted;
    const isArmyPage = () => window.location.pathname.replace(/\/+$/, '') === '/armee'
      && Boolean(document.querySelector('form[action$="/armee/acheter"]'));
    const WEATHER_LABELS = {
      'beau temps': 'clear', 'froid mordant': 'cold', 'blizzard': 'blizzard',
      'canicule': 'heat', 'ensoleillé': 'sunny', 'nuageux': 'cloudy',
      'tempête': 'storm', 'vents violents': 'wind', 'pluies éparses': 'rain',
      'pluies diluviennes': 'downpour', 'orages': 'thunderstorm'
    };
    function pageWeather() {
      for (const node of document.querySelectorAll('.cadre_waar blockquote,[data-weather],[data-meteo],[title],[aria-label],img[alt]')) {
        for (const value of [node.getAttribute('data-weather'), node.getAttribute('data-meteo'), node.getAttribute('title'), node.getAttribute('aria-label'), node.getAttribute('alt'), node.textContent]) {
          const label = norm(value).toLocaleLowerCase('fr-FR');
          const id = WEATHER_LABELS[label] || (Object.hasOwn(ARMY_LEDGER_MODEL.weather, label) ? label : null);
          if (id) return { current: id };
        }
      }
      return null;
    }
    function armyLedgerPageData() {
      const army = {};
      for (const unit of ARMY_COMPOSITION_UNITS) {
        army[unit.key] = number(document.querySelector('#nb_' + unit.key)?.parentElement?.querySelector('h6')?.textContent);
      }
      const bar = document.querySelector('.progress-bar[role="progressbar"]');
      const progress = number(bar?.getAttribute('aria-valuenow'));
      const minimum = number(bar?.getAttribute('aria-valuemin'));
      const range = number(bar?.getAttribute('aria-valuemax'));
      army.moral = progress !== null && minimum !== null && range !== null ? minimum + progress * range / 100 : null;
      army.boosted = Boolean(document.querySelector('.fond_boost'));
      for (const [key, label] of [['attaque', 'attaque'], ['defense', 'défense']]) {
        const card = [...document.querySelectorAll('.cadre_waar')].find(node => norm(node.querySelector('h5')?.textContent).toLowerCase() === label);
        army[key] = number(card?.querySelector('p')?.textContent);
      }
      return army;
    }

    function renderArmyLedger() {

      if (!isArmyPage() || !contextLoaded) { section?.remove(); section = null; return; }
      const form = document.querySelector('form[action$="/armee/acheter"]');
      if (!form) { section?.remove(); return; }
      const army = armyLedgerPageData();
      sourceWeather = pageWeather();
      const rows = armyLedgerRows(army, sourceBarracks, sourceWeather, ARMY_LEDGER_MODEL);
      const fingerprint = JSON.stringify([army, sourceBarracks, sourceWeather, ARMY_LEDGER_MODEL]);
      if (!section) {
        section = document.createElement('section');
        section.id = 'wai-army-ledger';
        section.className = 'col-12 wai-army-ledger';
        section.setAttribute('aria-labelledby', 'wai-army-ledger-title');
      }
      if (section.nextElementSibling !== form) form.insertAdjacentElement('beforebegin', section);
      if (section.dataset.fingerprint === fingerprint) return;
      section.dataset.fingerprint = fingerprint;
      const nf = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
      const points = (value, signed = false) => {
        if (value === null) return 'Inconnu';
        const normalized = Math.abs(value) < 1e-8 ? 0 : value;
        return (signed && normalized > 0 ? '+' : '') + nf.format(normalized);
      };
      const columns = ['raw', 'barracks', 'morale', 'weather', 'boost', 'total'];
      const cells = row => columns.map((key, index) => '<td>' + points(row[key], index > 0 && index < 5) + '</td>').join('');
      const totals = ['attack', 'defense'].map(stat => {
        const selected = rows.filter(row => row.stat === stat);
        const sums = Object.fromEntries(columns.map(key => [key, selected.some(row => row[key] === null) ? null : selected.reduce((sum, row) => sum + row[key], 0)]));
        const observed = army[stat === 'attack' ? 'attaque' : 'defense'];
        // Match the canonical engine's global summation and multiplication order.
        const weatherRule = ARMY_LEDGER_MODEL.weather[sourceWeather?.current];
        const base = sums.total === null ? null : selected.reduce((sum, row) => sum + row.raw * (weatherRule.unit === row.key ? weatherRule.factor : 1), 0);
        const calculated = base === null ? null : Math.trunc(base * (army.moral / 100) * (stat === 'attack' ? sourceBarracks.multiplier : 1) * (army.boosted ? 2 : 1));
        const rounding = calculated === null ? null : calculated - sums.total;
        const difference = calculated === null || observed === null ? null : observed - calculated;
        const label = stat === 'attack' ? 'Attaque' : 'Défense';
        return '<tr><th scope="row">Total ' + label.toLowerCase() + '</th><td></td><td></td>' + cells(sums) + '</tr>' +
          '<tr class="wai-army-ledger-reconciliation"><th scope="row">' + label + ' : rapprochement</th><td colspan="8">Arrondi final : ' + points(rounding, true) + ' · Calcul WAI : ' + points(calculated) + ' · Waar : ' + points(observed) + ' · Écart (Waar − WAI) : ' + points(difference, true) + '</td></tr>';
      }).join('');
      section.innerHTML = '<div class="wai-army-ledger-card"><h3 id="wai-army-ledger-title">Bilan des points d’attaque et de défense</h3>' +
        '<div class="wai-army-ledger-scroll"><table><caption>Points par type d’unité ; les bonus et malus sont exprimés en points.</caption>' +
        '<thead><tr><th scope="col">Type</th><th scope="col">Effectif</th><th scope="col">Score</th><th scope="col">Brut</th><th scope="col">Caserne</th><th scope="col">Moral</th><th scope="col">Météo estimée</th><th scope="col">Boost</th><th scope="col">Total WAI</th></tr></thead>' +
        '<tbody>' + rows.map(row => '<tr data-unit="' + row.key + '" data-stat="' + row.stat + '"><th scope="row">' + row.label + '</th><td>' + points(row.count) + '</td><td>' + (row.stat === 'attack' ? 'Attaque' : 'Défense') + '</td>' + cells(row) + '</tr>').join('') +
        '</tbody><tfoot>' + totals + '</tfoot></table></div>' +
        '<p class="wai-army-ledger-note">Lecture : brut → caserne (attaque uniquement) → moral → météo → boost. Les variations s’appliquent au sous-total précédent ; seul le total global est tronqué. Moral : ' + points(army.moral) + ' %. Caserne : ' + (sourceBarracks?.multiplier == null ? 'inconnue' : '×' + new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 }).format(sourceBarracks.multiplier)) + '. Boost : ' + (army.boosted ? '×2' : 'inactif') +
        '. Caserne issue de la dernière collecte dans votre alliance actuelle. Modèle WAI documenté le 14/08/2026 ; coefficients météo estimés. Un écart avec Waar peut refléter cette estimation ou une évolution du jeu. Une donnée manquante reste inconnue.</p></div>';
    }

    function render() {
      if (!current()) return;
      if (!isArmyPage()) { section?.remove(); section = null; return; }
      if (!contextLoaded) return;
      if (!style.isConnected) document.head.append(style);
      renderArmyLedger();
    }
    async function refresh() {
      if (!current() || pending || !isArmyPage()) return;
      pending = true;
      const requestGeneration = ++generation;
      try {
        const context = await host.request('context', { method: 'POST', body: { source_player_id: host.playerId } });
        if (!current() || requestGeneration !== generation) return;
        ARMY_LEDGER_MODEL = context.model;
        sourceBarracks = context.barracks;
        contextLoaded = true;
        render();
      } catch (_) {
        if (current() && requestGeneration === generation) {
          sourceBarracks = null;
          if (contextLoaded) render();
        }
      } finally { pending = false; }
    }
    const observer = new window.MutationObserver(() => {
      if (!current() || queued) return;
      queued = true;
      queueMicrotask(() => { queued = false; render(); if (!contextLoaded) void refresh(); });
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true,
      attributeFilter: ['aria-valuenow','aria-valuemin','aria-valuemax','data-weather','data-meteo','title','class'] });
    const timer = window.setInterval(() => { render(); void refresh(); }, 30000);
    void refresh();
    const cleanup = () => {
      if (disposed) return;
      disposed = true; generation++;
      observer.disconnect(); window.clearInterval(timer);
      section?.remove(); section = null; style.remove();
      root.replaceChildren(); signal.removeEventListener('abort', cleanup);
    };
    signal.addEventListener('abort', cleanup, { once: true });
    if (signal.aborted) cleanup();
    return cleanup;
  }
};
export default module;
