const ARMY_COMPOSITION_UNITS = [
  { key: 'soldats', label: 'Soldat' }, { key: 'lanciers', label: 'Lancier' },
  { key: 'archers', label: 'Archer' }, { key: 'chevaliers', label: 'Chevalier' }
 ];
// Infer compatible weather contracts from the two native scores, never guess a label.
function armyLedgerWeather(army, barracks, model, declared = null) {
  const known = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  if (!known(army.attaque) || !known(army.defense) || !known(army.moral)
    || !known(barracks?.multiplier) || ARMY_COMPOSITION_UNITS.some(unit => !known(army[unit.key]))) return null;
  const morale = army.moral / 100;
  const boost = army.boosted ? 2 : 1; // Normalize native scores; the ledger itself ignores boost.
  const declaredRule = model.weather[declared?.current];
  const candidates = Object.entries(model.weather).filter(([id, rule]) => {
    if (declaredRule && id !== declared.current) return false;
    const power = stat => ARMY_COMPOSITION_UNITS.reduce((sum, unit) => sum
      + army[unit.key] * model.stats[unit.key][stat] * (rule.unit === unit.key ? rule.factor : 1), 0);
    return Math.trunc(power('attack') * morale * barracks.multiplier * boost) === army.attaque
      && Math.trunc(power('defense') * morale * boost) === army.defense;
  }).map(([id]) => id);
  if (candidates.length) return { candidates, source: 'native_scores' };
  const attackScale = morale * barracks.multiplier * boost;
  const defenseScale = morale * boost;
  if (attackScale <= 0 || defenseScale <= 0) return null;
  const base = stat => ARMY_COMPOSITION_UNITS.reduce((sum, unit) => sum + army[unit.key] * model.stats[unit.key][stat], 0);
  const totalAttack = base('attack'), totalDefense = base('defense');
  const rules = ARMY_COMPOSITION_UNITS.flatMap(unit => {
    if (declaredRule && declaredRule.unit !== unit.key) return [];
    const attack = army[unit.key] * model.stats[unit.key].attack;
    const defense = army[unit.key] * model.stats[unit.key].defense;
    if (attack <= 0 || defense <= 0) return [];
    const otherAttack = totalAttack - attack, otherDefense = totalDefense - defense;
    // Native integer scores bound the unrounded power to [score, score + 1).
    const lower = Math.max(0, (army.attaque / attackScale - otherAttack) / attack,
      (army.defense / defenseScale - otherDefense) / defense);
    const upper = Math.min(1, ((army.attaque + 1) / attackScale - otherAttack) / attack,
      ((army.defense + 1) / defenseScale - otherDefense) / defense);
    if (!(lower < upper)) return [];
    const factor = (lower + upper) / 2;
    if (Math.trunc((otherAttack + attack * factor) * attackScale) !== army.attaque
      || Math.trunc((otherDefense + defense * factor) * defenseScale) !== army.defense) return [];
    return [{ unit: unit.key, factor, lower, upper }];
  });
  return rules.length ? { rules, source: 'native_rate' } : null;
}
function armyLedgerRows(army, barracks, weather, model) {
  const known = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  const weatherRules = weather?.rules || (weather?.current ? [weather.current] : weather?.candidates || [])
    .map(id => model.weather[id]).filter(Boolean);
  return ARMY_COMPOSITION_UNITS.flatMap(unit => ['attack', 'defense'].map(stat => {
    const count = army[unit.key];
    const raw = known(count) ? count * model.stats[unit.key][stat] : null;
    const bonus = stat === 'defense' ? 1 : known(barracks?.multiplier) ? barracks.multiplier : null;
    const morale = known(army.moral) ? army.moral / 100 : null;
    const factors = weatherRules.map(rule => rule.unit === unit.key ? rule.factor : 1);
    // A zero contribution cannot lose points, even when weather is unidentified.
    const factor = raw === 0 || morale === 0 ? 1 : factors.length && factors.every(value => value === factors[0]) ? factors[0] : null;
    const afterBarracks = raw !== null && bonus !== null ? raw * bonus : null;
    const afterMorale = afterBarracks !== null && morale !== null ? afterBarracks * morale : null;
    const afterWeather = afterMorale !== null && factor !== null ? afterMorale * factor : null;
    const total = afterWeather;
    return { key: unit.key, label: unit.label, stat, count, raw,
      barracks: afterBarracks !== null ? afterBarracks - raw : null,
      morale: afterMorale !== null ? afterMorale - afterBarracks : null,
      weather: afterWeather !== null ? afterWeather - afterMorale : null,
      total };
  }));
}

const module = {
  id: 'wai-army-ledger', version: '0.1.7', hostContractVersion: 3,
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
    const preferenceKey = 'wai:army-sections:' + host.playerId;
    let expanded = { ledger: true, composition: true };
    try {
      const saved = JSON.parse(window.localStorage.getItem(preferenceKey) || 'null');
      for (const key of Object.keys(expanded)) if (typeof saved?.[key] === 'boolean') expanded[key] = saved[key];
    } catch (_) { /* Keep the current session usable if preference storage is unavailable. */ }
    const compositionEnhancements = new Map();
    const savePreferences = () => {
      try { window.localStorage.setItem(preferenceKey, JSON.stringify(expanded)); } catch (_) { /* Session state still persists. */ }
    };
    const style = document.createElement('style');
    style.textContent = ` 
      .wai-army-ledger { margin:1rem 0; }
      .wai-army-composition > .wai-army-ledger { padding-left:0; padding-right:0; }
      #wai-army-ledger-title,#wai-army-composition-title { text-align:left!important; }
      .wai-army-section-toggle { display:flex; align-items:center; justify-content:flex-start; gap:.45rem; width:100%; padding:.25rem 0; border:0; color:var(--text); background:transparent; font:inherit; font-weight:700; text-align:left; cursor:pointer; }
      .wai-army-section-toggle:focus-visible { outline:2px solid var(--principale); outline-offset:3px; }
      .wai-army-section-chevron { display:inline-block; width:.8rem; flex:none; transition:transform 150ms ease; }
      .wai-army-section-toggle[aria-expanded="true"] .wai-army-section-chevron { transform:rotate(90deg); }
      #wai-army-ledger-content[hidden],#wai-army-composition-content[hidden] { display:none!important; }
      .wai-army-investment { margin:.32rem 0 0 1.25rem; color:var(--text); font-size:.74rem; line-height:1.4; }
      .wai-army-investment-share { color:var(--text-muted); font-size:.7rem; }
      .wai-army-ledger h3,#wai-army-composition-title { margin:0 0 .8rem; font-size:1rem; font-weight:700; }
      .wai-army-ledger-scroll { overflow-x:auto; }
      .wai-army-ledger table { width:100%; border-collapse:collapse; font-size:.78rem; color:var(--text); font-variant-numeric:tabular-nums; }
      .wai-army-ledger caption { color:var(--text-muted); text-align:left; padding-bottom:.6rem; }
      .wai-army-ledger th,.wai-army-ledger td { padding:.45rem .55rem; border-bottom:1px solid var(--border-color); text-align:right; white-space:nowrap; }
      .wai-army-ledger th:first-child { text-align:left; }
      .wai-army-ledger tbody th,.wai-army-ledger tbody td,.wai-army-ledger tfoot th,.wai-army-ledger tfoot td { border-bottom:0; }
      .wai-army-ledger tr.wai-army-ledger-modifier { font-size:.68rem; }
      .wai-army-ledger-modifier th { font-weight:400; }
      .wai-army-ledger-positive { color:#166534; }
      .wai-army-ledger-negative { color:#ff1a1a; }
      .wai-army-ledger-value { display:inline-flex; align-items:baseline; }
      .wai-army-ledger-decimal { flex:none; width:1.5rem; text-align:left; }
      .wai-army-ledger thead,.wai-army-ledger tfoot { background:var(--surface-muted); }
      .wai-army-ledger .wai-army-ledger-group { text-align:center; border-left:2px solid var(--border-color); }
      .wai-army-ledger .wai-army-ledger-pair-start { border-left:2px solid var(--border-color); }
      .wai-army-ledger tfoot { font-weight:700; border-top:2px solid var(--border-color); }
      .wai-army-ledger thead small { display:block; color:var(--text-muted); font-size:.68rem; font-weight:400; margin-top:.2rem; }
      .wai-army-ledger-zero { color:var(--text-muted,#888); font-weight:400; }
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

    function installSectionToggle(heading, content, key, label) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'wai-army-section-toggle';
      button.dataset.waiArmyToggle = key;
      button.setAttribute('aria-controls', content.id);
      const chevron = document.createElement('span');
      chevron.className = 'wai-army-section-chevron'; chevron.textContent = '▸'; chevron.setAttribute('aria-hidden', 'true');
      const title = document.createElement('span'); title.textContent = label;
      button.append(chevron, title); heading.replaceChildren(button);
      const sync = () => { content.hidden = !expanded[key]; button.setAttribute('aria-expanded', String(expanded[key])); };
      button.addEventListener('click', () => {
        if (!current()) return;
        expanded[key] = !expanded[key]; savePreferences(); sync();
        if (key === 'composition' && expanded[key]) {
          const canvas = content.querySelector('canvas');
          window.requestAnimationFrame?.(() => { if (current()) window.Chart?.getChart?.(canvas)?.resize?.(); });
        }
      });
      sync();
    }
    function restoreComposition(card, saved) {
      saved.heading.replaceChildren(...saved.headingNodes);
      card.prepend(saved.heading); card.hidden = saved.hidden;
      if (saved.id) card.id = saved.id; else card.removeAttribute('id');
      card.querySelectorAll('.wai-army-investment').forEach(node => node.remove());
    }
    function enhanceComposition(army) {
      for (const [card, saved] of compositionEnhancements) {
        if (!card.isConnected) { restoreComposition(card, saved); compositionEnhancements.delete(card); }
      }
      const composition = document.querySelector('#wai-army-composition');
      const card = composition?.querySelector('.wai-army-composition-card');
      if (!card) return;
      let saved = compositionEnhancements.get(card);
      if (!saved) {
        const heading = card.querySelector('#wai-army-composition-title');
        if (!heading) return;
        saved = { heading, headingNodes: [...heading.childNodes], hidden: card.hidden, id: card.id };
        compositionEnhancements.set(card, saved);
        card.id = 'wai-army-composition-content';
        card.before(heading);
        installSectionToggle(heading, card, 'composition', 'Composition de l’armée');
      }
      const values = ARMY_COMPOSITION_UNITS.map(unit => ({ key: unit.key,
        investment: army[unit.key] === null ? null : army[unit.key] * ARMY_LEDGER_MODEL.stats[unit.key].cost }));
      const total = values.some(unit => unit.investment === null) ? null : values.reduce((sum, unit) => sum + unit.investment, 0);
      const nf = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
      const pf = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
      for (const unit of values) {
        const item = composition.querySelector('.wai-army-composition-legend li[data-unit="' + unit.key + '"]');
        if (!item) continue;
        const gold = unit.investment === null ? 'Investissement inconnu' : nf.format(unit.investment) + ' or';
        const share = total === null || unit.investment === null ? '(part inconnue)' : '(' + pf.format(total > 0 ? unit.investment / total * 100 : 0) + ' % de l’investissement)';
        let detail = item.querySelector('.wai-army-investment');
        const fingerprint = gold + '|' + share;
        if (detail?.dataset.investment === fingerprint) continue;
        if (!detail) {
          detail = document.createElement('p'); detail.className = 'wai-army-investment';
          item.querySelector('.wai-army-composition-legend-row')?.insertAdjacentElement('afterend', detail);
          if (!detail.isConnected) item.append(detail);
        }
        detail.dataset.investment = fingerprint;
        const amount = document.createElement('span'); amount.textContent = gold;
        const percentage = document.createElement('span'); percentage.className = 'wai-army-investment-share'; percentage.textContent = share;
        detail.replaceChildren(amount, document.createElement('br'), percentage);
      }
    }

    function renderArmyLedger() {

      if (!isArmyPage() || !contextLoaded) { section?.remove(); section = null; return; }
      const form = document.querySelector('form[action$="/armee/acheter"]');
      if (!form) { section?.remove(); return; }
      const army = armyLedgerPageData();
      const declared = pageWeather();
      sourceWeather = armyLedgerWeather(army, sourceBarracks, ARMY_LEDGER_MODEL, declared) || declared;
      const rows = armyLedgerRows(army, sourceBarracks, sourceWeather, ARMY_LEDGER_MODEL);
      const fingerprint = JSON.stringify([army, sourceBarracks, sourceWeather, ARMY_LEDGER_MODEL]);
      if (!section) {
        section = document.createElement('section');
        section.id = 'wai-army-ledger';
        section.className = 'col-12 wai-army-ledger';
        section.setAttribute('aria-labelledby', 'wai-army-ledger-title');
      }
      // The installed core keeps composition immediately after the form.
      // Nest the ledger before its card so both renderers keep a stable order.
      const composition = document.querySelector('#wai-army-composition');
      if (composition && composition.parentElement === form.parentElement) {
        if (composition.firstElementChild !== section) composition.prepend(section);
      } else if (section.previousElementSibling !== form) {
        form.insertAdjacentElement('afterend', section);
      }
      if (section.dataset.fingerprint === fingerprint) return;
      section.dataset.fingerprint = fingerprint;
      const nf = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const plainValue = value => value === null ? 'Inconnu' : value === 0 ? '<span class="wai-army-ledger-zero">-</span>' : new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(value);
      const points = (value, signed = false) => {
        if (value === null) return 'Inconnu';
        const normalized = Math.abs(value) < 1e-8 ? 0 : value;
        const color = normalized === 0 ? ' wai-army-ledger-zero' : signed ? normalized > 0 ? ' wai-army-ledger-positive' : ' wai-army-ledger-negative' : '';
        const [integer, fraction] = nf.format(normalized).split(',');
        const whole = normalized === 0 ? '-' : (signed && normalized > 0 ? '+' : '') + integer;
        const decimal = normalized === 0 ? '' : ',' + fraction;
        return '<span class="wai-army-ledger-value' + color + '"><span>' + whole + '</span><span class="wai-army-ledger-decimal"' + (normalized === 0 ? ' aria-hidden="true"' : '') + '>' + decimal + '</span></span>';
      };
      const steps = [
        { key: 'raw', label: 'Points bruts' },
        { key: 'barracks', label: 'Caserne' },
        { key: 'morale', label: 'Moral' },
        { key: 'weather', label: 'Météo' },
        { key: 'total', label: 'Totaux' }
      ];
      let weatherDetail = sourceWeather?.source === 'native_scores' ? ' Influences déduites des scores affichés sur la page.' : '';
      if (sourceWeather?.source === 'native_rate' && sourceWeather.rules.length === 1) {
        const rule = sourceWeather.rules[0];
        const label = ARMY_COMPOSITION_UNITS.find(unit => unit.key === rule.unit).label;
        const percentage = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format((1 - rule.factor) * 100);
        weatherDetail = ' Pénalité estimée à ' + percentage + ' % sur ' + label.toLocaleLowerCase('fr-FR') + ', déduite de l’attaque et de la défense affichées.';
      }
      const cells = step => rows.map(row => '<td data-unit="' + row.key + '" data-stat="' + row.stat + '" class="' + (row.stat === 'attack' ? 'wai-army-ledger-pair-start' : '') + '">' + points(row[step.key], !['raw','total'].includes(step.key)) + '</td>').join('');
      const stepRow = step => '<tr data-step="' + step.key + '"' + (!['raw','total'].includes(step.key) ? ' class="wai-army-ledger-modifier"' : '') + '><th scope="row">' + step.label + '</th>' + cells(step) + '</tr>';
      section.innerHTML = '<h3 id="wai-army-ledger-title">Bilan des points</h3><div id="wai-army-ledger-content">' +
        '<div class="wai-army-ledger-scroll"><table><caption>Points par type d’unité ; les bonus et malus sont exprimés en points.</caption>' +
        '<thead><tr><th scope="col" rowspan="2">Bilan</th>' + ARMY_COMPOSITION_UNITS.map(unit => '<th scope="colgroup" colspan="2" class="wai-army-ledger-group">' + unit.label + '<small>Effectif : ' + plainValue(army[unit.key]) + '</small></th>').join('') + '</tr>' +
        '<tr>' + ARMY_COMPOSITION_UNITS.map(() => '<th scope="col" class="wai-army-ledger-pair-start">Attaque</th><th scope="col">Défense</th>').join('') + '</tr></thead>' +
        '<tbody>' + steps.slice(0,-1).map(stepRow).join('') + '</tbody><tfoot>' + stepRow(steps.at(-1)) + '</tfoot></table></div>' +
        '<p class="wai-army-ledger-note">Météo estimée selon le modèle du simulateur.' + weatherDetail + ' Moral : ' + plainValue(army.moral) + ' %. Caserne : ' + (sourceBarracks?.multiplier == null ? 'inconnue' : '×' + new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 }).format(sourceBarracks.multiplier)) + '. Les influences s’appliquent au sous-total précédent.</p></div>';
      installSectionToggle(section.querySelector('#wai-army-ledger-title'), section.querySelector('#wai-army-ledger-content'), 'ledger', 'Bilan des points');
    }

    function render() {
      if (!current()) return;
      if (!isArmyPage()) { section?.remove(); section = null; return; }
      if (!contextLoaded) return;
      if (!style.isConnected) document.head.append(style);
      renderArmyLedger();
      enhanceComposition(armyLedgerPageData());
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
      section?.remove(); section = null;
      for (const [card, saved] of compositionEnhancements) restoreComposition(card, saved);
      compositionEnhancements.clear(); style.remove();
      root.replaceChildren(); signal.removeEventListener('abort', cleanup);
    };
    signal.addEventListener('abort', cleanup, { once: true });
    if (signal.aborted) cleanup();
    return cleanup;
  }
};
export default module;
