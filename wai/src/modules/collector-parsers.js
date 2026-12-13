  // Every Waar page read by the collector declares WAI, so Waar can attribute
  // this background traffic instead of taking it for an undeclared script.
  const WAAR_CLIENT_HEADERS = { 'X-Waar-Client': WAAR_CLIENT };
  // `waar` tells the collection loop how to pace itself: 'session' when Waar
  // sent the login page, 'unavailable' for any other failed read.
  const waarFailure = (message, kind) => Object.assign(new Error(message), { waar: kind });

  async function fetchWaar(path, options = {}) {
    let response;
    try {
      response = await fetch(path, { credentials: 'include', cache: 'no-store', headers: WAAR_CLIENT_HEADERS, ...options });
    } catch (error) {
      throw waarFailure(`${path}: ${error?.message || 'réseau indisponible'}`, 'unavailable');
    }
    let finalPath = null;
    try {
      const url = new URL(response.url);
      if (url.origin === location.origin) finalPath = url.pathname;
    } catch (_) { /* The final URL is not exposed: only the status can be trusted. */ }
    if (finalPath === '/login') throw waarFailure(`Session Waar expirée (${path})`, 'session');
    return response;
  }

  let identityLookupAttempted = false;
  async function resolvePlayerName(player) {
    if (player.name) return;
    if (sourcePlayer?.id === player.id && sourcePlayer.name) { player.name = sourcePlayer.name; return; }
    if (identityLookupAttempted) return;
    identityLookupAttempted = true;
    try {
      const response = await fetchWaar(`/profil/${player.id}`, { signal: AbortSignal.timeout(10000) });
      const url = new URL(response.url);
      if (!response.ok || url.origin !== location.origin || url.pathname !== `/profil/${player.id}`) return;
      const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
      const observed = accountFrom(doc, response.url);
      if (observed?.id === player.id && accountFrom(document)?.id === player.id) player.name = observed.name;
    } catch (_) { /* Identity enrichment must not interrupt collection. */ }
  }

  async function fetchDocument(path, expectedPlayerId) {
    const response = await fetchWaar(path);
    if (!response.ok) throw waarFailure(`${path}: HTTP ${response.status}`, 'unavailable');
    const text = await response.text();
    const doc = new DOMParser().parseFromString(text, 'text/html');
    const detected = accountFrom(doc);
    if (!detected || detected.id !== expectedPlayerId) {
      throw waarFailure(`Le compte Waar a changé pendant la collecte (${path})`, 'unavailable');
    }
    return doc;
  }

  async function fetchJournalFragment(rmOffset, rcOffset) {
    const params = new URLSearchParams({
      number: String(JOURNAL_PAGE_SIZE),
      rmOffset: String(rmOffset),
      rcOffset: String(rcOffset)
    });
    const path = `/journal_de_bord/plus_rm?${params}`;
    const response = await fetchWaar(path);
    if (!response.ok) throw waarFailure(`${path}: HTTP ${response.status}`, 'unavailable');
    return new DOMParser().parseFromString(await response.text(), 'text/html');
  }

  function menuValues(doc) {
    const gold = number(doc.querySelector('#player-gold')?.textContent);
    const glwaareLink = doc.querySelector('#menu_joueur a[href*="/classement/glwaare/"]');
    return { or_disponible: gold, glwaare: number(glwaareLink?.textContent) };
  }

  const WEATHER_IDS = new Map([
    ['beau temps', 'clear'], ['froid mordant', 'cold'], ['blizzard', 'blizzard'],
    ['canicule', 'heat'], ['ensoleillé', 'sunny'], ['nuageux', 'cloudy'],
    ['tempête', 'storm'], ['vents violents', 'wind'],
    ['pluies éparses', 'rain'], ['pluies diluviennes', 'downpour'],
    ['orages', 'thunderstorm']
  ]);

  function weatherId(label) {
    return WEATHER_IDS.get(norm(label).toLocaleLowerCase('fr-FR')) || null;
  }

  function parseWeather(doc) {
    const candidates = [
      ...doc.querySelectorAll('.cadre_waar blockquote, [data-weather], [data-meteo], [title], [aria-label], img[alt]')
    ].flatMap(node => [
      node.getAttribute?.('data-weather'), node.getAttribute?.('data-meteo'),
      node.getAttribute?.('title'), node.getAttribute?.('aria-label'),
      node.getAttribute?.('alt'), node.textContent
    ]);
    const current = candidates.map(weatherId).find(Boolean) || null;
    return { current };
  }

  function reportId(card) {
    const dismiss = card.querySelector('[waar-dismiss]')?.getAttribute('waar-dismiss') || '';
    return number(dismiss.match(/\/(\d+)\s*$/)?.[1]);
  }

  function timestamp(card) {
    const date = card.querySelector('.jdb-date');
    return date?.getAttribute('data-original-title') || date?.getAttribute('title') || null;
  }

  function eventIdForCard(card) {
    const id = reportId(card);
    const type = card.getAttribute('waar-type');
    if (!id || !['rc', 'rm'].includes(type)) return null;
    return `${type === 'rc' ? 'combat' : 'spy'}:${id}`;
  }

  function rowIdentity(row) {
    const link = row.querySelector('a[href*="/profil/"]');
    const name = norm(link?.textContent || row.cells?.[0]?.textContent);
    return { name, id: profileId(link?.href) };
  }

  function losses(row) {
    const cells = [...row.querySelectorAll('td')].slice(1, 5);
    return Object.fromEntries(UNITS.map((unit, index) => [unit, Math.abs(number(cells[index]?.textContent) || 0)]));
  }

  function parseCombat(card, player) {
    const id = reportId(card);
    const rows = [...card.querySelectorAll('.jdb-rc-table tbody tr')];
    if (!id || rows.length < 2) return null;
    const first = rowIdentity(rows[0]);
    const second = rowIdentity(rows[1]);
    const header = norm(card.querySelector('.toast-header strong')?.textContent).toLowerCase();
    const offensive = header.includes('vous attaquez');
    const attacker = offensive ? first : (first.id === player.id ? second : first);
    const defender = offensive ? second : (first.id === player.id ? first : second);
    const attackerRow = rows.find(r => rowIdentity(r).id === attacker.id) || rows[0];
    const defenderRow = rows.find(r => rowIdentity(r).id === defender.id) || rows[1];
    const resultAlt = norm(card.querySelector('.toast-header img')?.alt).toLowerCase();
    const won = resultAlt.includes('victoire') || header.includes('vous gagnez');
    const center = [...card.querySelectorAll('.jdb-rc-row span')];
    const valueFor = cls => number(center.find(s => s.querySelector(`.${cls}`))?.textContent) || 0;
    const other = attacker.id === player.id ? defender : attacker;
    return {
      kind: 'combat',
      event_id: `combat:${id}`,
      observed_at: now(),
      data: {
        report_id: id,
        timestamp: timestamp(card),
        direction: offensive ? 'offensive' : 'défensive',
        attaquant: attacker.name,
        attaquant_id: attacker.id,
        defenseur: defender.name,
        defenseur_id: defender.id,
        resultat_source: won ? 'victoire' : 'défaite',
        vainqueur: won ? player.name : other.name,
        perdant: won ? other.name : player.name,
        butin_or: valueFor('fa-coins'),
        glwaare: valueFor('laurel-wreath'),
        cranes_affiches: valueFor('fa-skull'),
        pertes_attaquant: losses(attackerRow),
        pertes_defenseur: losses(defenderRow)
      }
    };
  }

  function parseSpy(card) {
    const id = reportId(card);
    const link = card.querySelector('.toast-header strong a[href*="/profil/"]');
    const body = norm(card.querySelector('.toast-body')?.textContent);
    const match = body.match(/([\d\s\u00a0\u202f]+)\s*or\s*,\s*([\d\s\u00a0\u202f]+)\s*pop\s*,\s*([\d\s\u00a0\u202f]+)\s*Glwaare\s*,\s*Le moral de ses troupes est\s+([^!,.]+)/i);
    if (!id || !link || !match) return null;
    return {
      kind: 'spy',
      event_id: `spy:${id}`,
      observed_at: now(),
      data: {
        report_id: id,
        timestamp: timestamp(card),
        cible: norm(link.textContent),
        cible_id: profileId(link.href),
        or: number(match[1]),
        population: number(match[2]),
        glwaare: number(match[3]),
        moral: norm(match[4]).toLowerCase()
      }
    };
  }

  function parseJournal(doc, player) {
    const events = [];
    for (const card of doc.querySelectorAll('.carte-jdb[waar-type="rc"]')) {
      const event = parseCombat(card, player);
      if (event) events.push(event);
    }
    for (const card of doc.querySelectorAll('.carte-jdb[waar-type="rm"]')) {
      const event = parseSpy(card);
      if (event) events.push(event);
    }
    return events;
  }

  async function collectJournal(knownIds, backfillComplete, player) {
    const firstPage = await fetchDocument('/journal_de_bord', player.id);
    const detected = accountFrom(firstPage);
    if (detected?.name) player.name = detected.name;
    const events = parseJournal(firstPage, player);
    let rmOffset = firstPage.querySelectorAll('.carte-jdb[waar-type="rm"]').length;
    let rcOffset = firstPage.querySelectorAll('.carte-jdb[waar-type="rc"]').length;
    let exhausted = false;

    // Une fois l'historique rattrapé, une première page entièrement connue
    // signifie que tous les rapports plus anciens le sont aussi.
    if (backfillComplete && events.length > 0 && events.every(event => knownIds.has(event.event_id))) {
      return { events: [], backfillComplete: true };
    }

    for (let page = 0; page < MAX_JOURNAL_PAGES; page += 1) {
      const fragment = await fetchJournalFragment(rmOffset, rcOffset);
      const cardCount = fragment.querySelectorAll('.carte-jdb').length;
      const pageEvents = parseJournal(fragment, player);
      events.push(...pageEvents);

      const knownReached = backfillComplete && pageEvents.some(event => knownIds.has(event.event_id));
      rmOffset += fragment.querySelectorAll('.carte-jdb[waar-type="rm"]').length;
      rcOffset += fragment.querySelectorAll('.carte-jdb[waar-type="rc"]').length;

      if (cardCount < JOURNAL_PAGE_SIZE) {
        exhausted = true;
        break;
      }
      if (knownReached) break;
    }

    const unique = new Map(events.map(event => [event.event_id, event]));
    return {
      events: [...unique.values()].filter(event => !knownIds.has(event.event_id)),
      backfillComplete: backfillComplete || exhausted
    };
  }

  function cardByHeading(doc, heading) {
    return [...doc.querySelectorAll('.cadre_waar')].find(card =>
      [...card.querySelectorAll('h2,h5')].some(h => norm(h.textContent).toLowerCase().startsWith(heading.toLowerCase()))
    );
  }

  function parseArmyData(doc) {
    const data = { ...menuValues(doc) };
    for (const unit of UNITS) {
      const input = doc.querySelector(`#nb_${unit}`);
      data[unit] = number(input?.parentElement?.querySelector('h6')?.textContent);
    }
    const statCards = [...doc.querySelectorAll('.cadre_waar')];
    const stat = label => {
      const card = statCards.find(c => norm(c.querySelector('h5')?.textContent).toLowerCase() === label);
      return number(card?.querySelector('p')?.textContent);
    };
    data.attaque = stat('attaque');
    data.defense = stat('défense');
    const moralBar = doc.querySelector('.progress-bar[role="progressbar"]');
    const moralProgress = number(moralBar?.getAttribute('aria-valuenow'));
    const moralMinimum = number(moralBar?.getAttribute('aria-valuemin'));
    const moralRange = number(moralBar?.getAttribute('aria-valuemax'));
    data.moral_progress = moralProgress;
    data.moral = moralProgress !== null && moralMinimum !== null && moralRange !== null
      ? moralMinimum + moralProgress * moralRange / 100
      : null;
    data.boosted = Boolean(doc.querySelector('.fond_boost'));
    if (UNITS.some(unit => data[unit] === null)) throw new Error('Structure de la page Armée non reconnue');
    return data;
  }

  function valuesAfterLabels(text, patterns) {
    const out = {};
    for (const [key, pattern] of Object.entries(patterns)) {
      out[key] = number(text.match(pattern)?.[1]);
    }
    return out;
  }

  function parseMineData(doc) {
    const data = { ...menuValues(doc) };
    const current = cardByHeading(doc, 'niveau actuel');
    const next = cardByHeading(doc, 'niveau suivant');
    const prisoners = cardByHeading(doc, 'nombre de prisonniers');
    const treatment = cardByHeading(doc, 'traitement des prisonniers');
    const vault = cardByHeading(doc, 'coffre de protection');
    const currentText = norm(current?.textContent);
    const nextText = norm(next?.textContent);
    const prisonerText = norm(prisoners?.textContent);
    const treatmentText = norm(treatment?.textContent);
    const vaultText = norm(vault?.textContent);
    Object.assign(data,
      valuesAfterLabels(currentText, {
        niveau: /Niveau actuel\s*:\s*([\d\s]+)/i,
        production_h: /Production\s*:\s*([\d\s]+).*?\/\s*h/i,
        taxes: /Taxes\s*:\s*([\d\s]+)/i
      }),
      valuesAfterLabels(nextText, {
        niveau_suivant: /Niveau suivant\s*:\s*([\d\s]+)/i,
        cout_suivant: /Co(?:u|û)t\s*:\s*([\d\s]+)/i,
        glwaare_requise: /Glwaare requise\s*:\s*([\d\s]+)/i,
        production_suivante_h: /Production\s*:\s*([\d\s]+).*?\/\s*h/i
      }),
      valuesAfterLabels(prisonerText, {
        prisonniers: /Nombre de prisonniers\s*:\s*([\d\s]+)/i,
        production_prisonniers_h: /Production\s*:\s*([\d\s]+).*?\/\s*h/i
      }),
      valuesAfterLabels(treatmentText, {
        pertes_prisonniers_h: /Perte de prisonniers\s*:\s*([\d\s]+).*?\/\s*h/i
      }),
      valuesAfterLabels(vaultText, {
        coffre_contenu: /Contenu du coffre\s*:\s*([\d\s]+)/i,
        coffre_protection_niveau: /Niveau de protection\s*:\s*([\d\s]+)/i,
        coffre_or_protege: /(\d[\d\s]*)\s*à\s+l['’]abri/i
      })
    );
    if (data.niveau === null) throw new Error('Structure de la page Mine non reconnue');
    return data;
  }
