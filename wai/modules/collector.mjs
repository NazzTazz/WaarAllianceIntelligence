// Generated from src/modules/collector-domain.js, collector-parsers.js and collector-runtime.js.
const module = { id: 'wai-collector', version: '0.2.0', hostContractVersion: 4, mount(host) {
  const JOURNAL_PAGE_SIZE = 10, MAX_JOURNAL_PAGES = 100, REPORT_ACK_VERSION = 1;
  const WAAR_CLIENT = 'wai-collector/0.2.0';
  const UNITS = ['soldats', 'lanciers', 'archers', 'chevaliers'];
  let sourcePlayer = { id: host.playerId, name: host.playerName || null };
  let sourceAlliance = null, sourceArmy = null, sourceWeather = null, sourceBarracks = null;
  const norm = value => String(value ?? '').replace(/\s+/g, ' ').trim();
  const number = value => {
    const match = String(value ?? '').replace(/[\s\u00a0\u202f]/g, '').match(/-?\d+/);
    return match ? Number(match[0]) : null;
  };
  const profileId = href => number(String(href ?? '').match(/\/profil\/(\d+)/)?.[1]);
  const now = () => new Date().toISOString();
  const simpleHash = value => {
    let hash = 2166136261;
    const text = JSON.stringify(value);
    for (let i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
  };

  function accountFrom(doc, pageUrl = doc.URL) {
    const link = [...doc.querySelectorAll('#menu_joueur a[href*="/profil/"]')]
      .find(a => /Accès à mon profil/i.test(a.title || '')) || doc.querySelector('#menu_joueur a[href*="/profil/"]');
    if (!link) return null;
    const id = profileId(link.href);
    if (!id) return null;
    const links = [...doc.querySelectorAll('a[href*="/profil/"]')].filter(a => profileId(a.getAttribute('href')) === id);
    const namedLink = links.find(a => a.closest('.jdb-rc-table') && norm(a.textContent))
      || links
        .find(a => norm(a.textContent) && !a.classList.contains('btn') && !a.hash);
    let name = norm(namedLink?.textContent);
    try {
      if (new URL(pageUrl).pathname.replace(/\/$/, '') === `/profil/${id}`) {
        const headings = [...doc.querySelectorAll('#contenu_connecte h1,#contenu_connecte h2,main h1,main h2')]
          .map(node => norm(node.textContent).match(/^Profil de (.+)$/)?.[1]).filter(Boolean);
        if (headings.length === 1) name = headings[0];
      }
    } catch (_) { /* A detached document needs its verified response URL. */ }
    return {
      id,
      name: name && !/^Joueur[\s\u00a0\u202f]+\d+$/i.test(name) ? name : null
    };
  }

  function allianceFrom(doc, player) {
    const text = norm(doc.body?.textContent);
    if (/n['’]avez pas d['’]alliance|sans alliance|rejoindre une alliance/i.test(text)) {
      return { id: null, name: null, key: `solo:${player.id}` };
    }
    const headings = [...doc.querySelectorAll('#contenu_connecte h1,#alliance h1,#alliance h2,#alliance h3,.alliance h1,.alliance h2,.alliance h3,main h1,main h2,.cadre_waar h2,.cadre_waar h3,.cadre_waar h4,.cadre_waar h5')]
      .map(node => {
        const clone = node.cloneNode(true);
        clone.querySelectorAll('.btn-group,button').forEach(child => child.remove());
        return norm(clone.textContent);
      })
      .filter(name => name && !/^(membres?|classement|gestion|candidatures?|caserne)\s*$/i.test(name));
    const headingName = headings[0] || null;
    const wanted = headingName?.toLocaleLowerCase('fr-FR');
    const idElement = doc.querySelector('[data-alliance-id]');
    const idLink = [...doc.querySelectorAll('a[href*="/alliance/"]')]
      .find(a => /\/alliance\/(?:voir\/)?\d+/.test(a.getAttribute('href') || '')
        && (!wanted || norm(a.textContent).toLocaleLowerCase('fr-FR') === wanted));
    const id = number(idElement?.getAttribute('data-alliance-id'))
      ?? number((idLink?.getAttribute('href') || '').match(/\/alliance\/(?:voir\/)?(\d+)/)?.[1]);
    const name = headingName || norm(idLink?.textContent) || null;
    if (!id && !name) return { id: null, name: null, key: `solo:${player.id}` };
    return { id: id || null, name, key: id ? `id:${id}` : null };
  }

  function allianceIdFromElement(element) {
    if (!element) return null;
    const dataId = number(element.getAttribute?.('data-alliance-id'));
    if (dataId && dataId > 0) return dataId;
    const href = element.getAttribute?.('href') || '';
    const pathId = number(href.match(/\/alliance(?:s)?\/(?:voir\/)?(\d+)(?:[/?#]|$)/i)?.[1]);
    if (pathId && pathId > 0) return pathId;
    if (/alliance/i.test(href)) {
      try {
        const url = new URL(href, location.origin);
        for (const key of ['alliance_id', 'alliance', 'id']) {
          const queryId = number(url.searchParams.get(key));
          if (queryId && queryId > 0) return queryId;
        }
      } catch (_) { /* URL relative ou mal formée : les autres formes ont déjà été testées. */ }
    }
    return null;
  }

  function allianceFromRanking(doc, alliance) {
    if (!alliance?.name) return alliance;
    const wanted = norm(alliance.name).toLocaleLowerCase('fr-FR');
    const named = [...doc.querySelectorAll('a[href], [data-alliance-id]')]
      .filter(node => norm(node.textContent).toLocaleLowerCase('fr-FR') === wanted);
    const directId = named.map(allianceIdFromElement).find(value => value && value > 0);
    const rankingRows = named
      .map(node => node.closest('tr,.classement-ligne,.ranking-row,[data-alliance-id]'))
      .filter(Boolean);
    const rowId = rankingRows
      .flatMap(row => [row, ...row.querySelectorAll('[data-alliance-id],a[href]')])
      .map(allianceIdFromElement)
      .find(value => value && value > 0);
    const id = directId || rowId || null;
    return { id, name: alliance.name, key: id ? `id:${id}` : null };
  }

  const BARRACKS_BASE_ATTACK = 1.03;
  const BARRACKS_ATTACK_PER_LEVEL = 0.005;

  function allianceBarracksFrom(doc) {
    const explicitLevel = [...doc.querySelectorAll('li,tr,dt,dd,p')]
      .find(node => /^caserne\s*:?\s*\d+\s*$/i.test(norm(node.textContent)));
    const heading = doc.querySelector('[data-barracks-level]') || explicitLevel
      || [...doc.querySelectorAll('h1,h2,h3,h4,h5,h6,strong')]
      .find(node => /caserne/i.test(norm(node.textContent)));
    const scope = heading?.closest('.cadre_waar,.card,article,section,tr,li,[data-barracks-level]') || heading?.parentElement;
    const text = norm(scope?.textContent || heading?.getAttribute?.('title') || heading?.getAttribute?.('aria-label'));
    if (!text) return null;
    const level = number(scope?.getAttribute?.('data-barracks-level'))
      ?? number(text.match(/niveau(?:\s+actuel)?\s*:?\s*(\d+)/i)?.[1])
      ?? number(text.match(/\bcaserne\s*:?\s*(\d+)/i)?.[1]);
    const percentText = text.match(/bonus[^%]{0,40}attaque[^\d]{0,20}(\d+(?:[.,]\d+)?)\s*%/i)?.[1]
      || text.match(/attaque[^%]{0,40}bonus[^\d]{0,20}(\d+(?:[.,]\d+)?)\s*%/i)?.[1];
    const percent = percentText ? Number(percentText.replace(',', '.')) : null;
    if (percent !== null && Number.isFinite(percent)) {
      return { level, multiplier: 1 + percent / 100, percent, source: 'alliance' };
    }
    if (level !== null) {
      const multiplier = BARRACKS_BASE_ATTACK + level * BARRACKS_ATTACK_PER_LEVEL;
      return {
        level,
        multiplier,
        percent: (multiplier - 1) * 100,
        source: 'alliance'
      };
    }
    return null;
  }

  function storageKey(prefix, playerId) {
    return `${prefix}:${playerId}`;
  }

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

  let collecting = false;
  let stopped = false;
  // Pacing of the reads on Waar. A hidden tab collects five times less often,
  // repeated Waar failures back off, and a page whose Waar session expired
  // stops reading until it is reloaded.
  const HIDDEN_INTERVAL_MS = 10 * 60 * 1000, RESUME_INTERVAL_MS = 2 * 60 * 1000;
  const BACKOFF_BASE_MS = 2 * 60 * 1000, BACKOFF_MAX_MS = 30 * 60 * 1000, TIMER_SLACK_MS = 5000;
  const mountedAt = Date.now();
  let lastCycleAt = 0; // 0 until this page has read Waar once
  let waarFailures = 0, waarRetryAt = 0, waarSessionLost = false;

  async function collect() {
    if (collecting || stopped || waarSessionLost || host.signal.aborted) return;
    const startedAt = Date.now();
    if (startedAt < waarRetryAt) return;
    if (document.hidden && startedAt - (lastCycleAt || mountedAt) < HIDDEN_INTERVAL_MS - TIMER_SLACK_MS) return;
    collecting = true;
    lastCycleAt = startedAt;
    try {
      const current = accountFrom(document);
      if (!current || current.id !== host.playerId || !host.current()) return;
      await host.ready();
      if (!host.current()) return;
      await resolvePlayerName(current);
      const state = await host.loadState();
      if (state.reportAckVersion !== REPORT_ACK_VERSION) {
        state.reportAckVersion = REPORT_ACK_VERSION;
        state.reportAcks = {};
        state.seenReports = [];
        state.journalBackfillComplete = false;
      }
      const allianceDoc = await fetchDocument('/alliance', current.id);
      const previousAllianceKey = sourceAlliance?.key;
      sourceAlliance = allianceFrom(allianceDoc, current);
      sourceBarracks = allianceBarracksFrom(allianceDoc);
      if (sourceAlliance.name) {
        try {
          sourceAlliance = allianceFromRanking(await fetchDocument('/classement/alliances', current.id), sourceAlliance);
        } catch (error) {
          const cached = state.lastAlliance;
          if (cached?.id && norm(cached.name).toLocaleLowerCase('fr-FR') === norm(sourceAlliance.name).toLocaleLowerCase('fr-FR')) {
            sourceAlliance = cached;
          } else throw error;
        }
        if (!sourceAlliance.id) throw new Error(`Alliance « ${sourceAlliance.name} » absente du classement`);
      }
      if (!sourceBarracks && state.lastAlliance?.key === sourceAlliance.key && state.lastBarracks?.source === 'alliance') {
        sourceBarracks = state.lastBarracks;
      }
      state.lastAlliance = sourceAlliance;
      if (previousAllianceKey && previousAllianceKey !== sourceAlliance.key) host.allianceChanged();
      sourcePlayer = current;
      host.publish({ player: current, alliance: sourceAlliance, barracks: sourceBarracks });
      await host.register(current, sourceAlliance);
      if (!host.current()) return;
      await host.retryActivationCleanup(current);
      const context = host.context();
      const generation = host.generation();
      if ((await host.loadQueue()).length >= host.maxQueue) {
        await host.flush(current, sourceAlliance);
        await host.refreshStatus();
        return;
      }
      if (!host.current()) return;
      sourceArmy = state.lastArmyData;
      host.publish({ army: sourceArmy });
      const [journalResult, army, mine, weather] = await Promise.all([
        collectJournal(new Set(state.seenReports), state.journalBackfillComplete, current),
        fetchDocument('/armee', current.id),
        fetchDocument('/mine', current.id),
        fetchDocument('/meteo', current.id).catch(() => null)
      ]);
      waarFailures = 0;
      if (!host.current() || generation !== host.generation()) return;
      const events = journalResult.events;
      state.journalBackfillComplete = journalResult.backfillComplete;
      const armyData = parseArmyData(army);
      sourceArmy = armyData;
      if (!sourceBarracks && !sourceAlliance.id) sourceBarracks = { level: null, multiplier: 1, percent: 0, source: 'solo' };
      if (sourceBarracks) state.lastBarracks = sourceBarracks;
      armyData.barracks_level = sourceBarracks?.level ?? null;
      armyData.barracks_multiplier = sourceBarracks?.multiplier ?? 1;
      const pageWeather = parseWeather(document);
      const observedWeather = pageWeather.current ? pageWeather : weather ? parseWeather(weather) : null;
      sourceWeather = observedWeather?.current ? observedWeather : state.lastWeather || null;
      if (sourceWeather?.current) state.lastWeather = sourceWeather;
      state.lastArmyData = armyData;
      const armyFingerprint = simpleHash(armyData);
      if (armyFingerprint !== state.lastArmy) {
        events.push({ kind: 'army', event_id: `army:${Date.now()}:${armyFingerprint}`, observed_at: now(), data: armyData });
        state.lastArmy = armyFingerprint;
      }
      const mineData = parseMineData(mine);
      const mineFingerprint = simpleHash(mineData);
      if (mineFingerprint !== state.lastMine) {
        events.push({ kind: 'mine', event_id: `mine:${Date.now()}:${mineFingerprint}`, observed_at: now(), data: mineData });
        state.lastMine = mineFingerprint;
      }
      if (!host.current() || generation !== host.generation()) return;
      host.publish({ player: current, alliance: sourceAlliance, army: sourceArmy, barracks: sourceBarracks, weather: sourceWeather });
      await host.enqueue(events, context);
      // A hot module replacement may abort between writes. Queue first so a
      // remembered fingerprint can never suppress an event not yet persisted.
      await host.saveState(state);
      await host.flush(current, sourceAlliance);
      await host.refreshStatus();
      host.decorate();
    } catch (error) {
      if (error?.waar === 'session') waarSessionLost = true;
      else if (error?.waar && ++waarFailures > 1) {
        // A first failure is retried on the next tick, as before; only a
        // repeated one spaces the reads out: 4, 8, 16, then 30 minutes.
        waarRetryAt = startedAt + Math.min(BACKOFF_BASE_MS * 2 ** (waarFailures - 1), BACKOFF_MAX_MS) - TIMER_SLACK_MS;
      }
      if (!stopped && !host.signal.aborted) await host.onError(error);
    } finally {
      collecting = false;
    }
  }

  function startCollector() {
    host.bind({ tick: collect, parseCombat, parseSpy,
      send: payload => host.request('ingest', { method: 'POST', body: payload }) });
    // Back in the foreground: catch up at once if the last cycle is old enough.
    const resume = () => {
      if (!document.hidden && (!lastCycleAt || Date.now() - lastCycleAt >= RESUME_INTERVAL_MS - TIMER_SLACK_MS)) void collect();
    };
    document.addEventListener('visibilitychange', resume);
    void collect();
    return () => { stopped = true; document.removeEventListener('visibilitychange', resume); host.unbind(); };
  }
  return startCollector();
} };
export default module;
