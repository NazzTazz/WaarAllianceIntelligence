// ==UserScript==
// @name         Waar Alliance Intelligence RC0
// @namespace    community.waar.intelligence
// @version      3.0.0-rc.30
// @description  Mutualise les rapports de l'alliance et enrichit le Journal avec les statuts WAI et le simulateur.
// @updateURL    https://static.waar-tools.fr/wai/waar-wai-collector.meta.js
// @downloadURL  https://static.waar-tools.fr/wai/waar-wai-collector.user.js
// @match        https://waar.me/*
// @grant        GM.xmlHttpRequest
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.deleteValue
// @grant        GM.notification
// @connect      api.waar-tools.fr
// @require      https://cdn.jsdelivr.net/npm/chart.js@4.5.1/dist/chart.umd.min.js#sha384-jb8JQMbMoBUzgWatfe6COACi2ljcDdZQ2OxczGA3bGNeWe+6DChMTBJemed7ZnvJ
// @run-at       document-idle
// ==/UserScript==

(async function () {
  'use strict';

  const REGISTER_API_URL = 'https://api.waar-tools.fr/v1/register';
  const API_URL = 'https://api.waar-tools.fr/v1/ingest';
  const SIMULATE_API_URL = 'https://api.waar-tools.fr/v1/simulate';
  const STATUS_API_URL = 'https://api.waar-tools.fr/v1/status';
  const MODULE_DISCOVERY_API_URL = 'https://api.waar-tools.fr/v1/modules';
  const SIMULATOR_URL = 'https://sim.waar-tools.fr/';
  const CLIENT_VERSION = '3.0.0-rc.30';
  const MODULE_HOST_CONTRACT_VERSION = 2;
  const MODULE_DISCOVERY_REFRESH_MS = 30000;
  const CREDENTIAL_KEY = 'waar-alliance-intel:credential:v1';
  const POLL_MS = 120000;
  const QUEUE_KEY_PREFIX = 'waar-alliance-intel:queue:v3';
  const STATE_KEY_PREFIX = 'waar-alliance-intel:state:v3';
  const MAX_QUEUE = 4000;
  const JOURNAL_PAGE_SIZE = 10;
  const MAX_JOURNAL_PAGES = 100;
  const REPORT_ACK_VERSION = 1;
  const PANEL_COLLAPSED_KEY = 'waar-alliance-intel:panel-collapsed:v1';
  const EVOLUTION_EXPANDED_KEY = 'waar-alliance-intel:evolution-expanded:v1';
  const UNITS = ['soldats', 'lanciers', 'archers', 'chevaliers'];
  let collecting = false;
  let decorating = false;
  let decoratingAttackRows = false;
  let decoratingCombatCards = false;
  let decoratingProfile = false;
  let decorateTimer = null;
  let sourcePlayer = null;
  let sourceAlliance = null;
  let sourceArmy = null;
  let sourceWeather = null;
  let sourceBarracks = null;
  let lastSimulation = null;
  let waiStatus = null;
  let waiLastSuccessAt = null;
  let armyCompositionChart = null;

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

  let identityLookupAttempted = false;
  async function resolvePlayerName(player) {
    if (player.name) return;
    if (sourcePlayer?.id === player.id && sourcePlayer.name) { player.name = sourcePlayer.name; return; }
    if (identityLookupAttempted) return;
    identityLookupAttempted = true;
    try {
      const response = await fetch(`/profil/${player.id}`, { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(10000) });
      const url = new URL(response.url);
      if (!response.ok || url.origin !== location.origin || url.pathname !== `/profil/${player.id}`) return;
      const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
      const observed = accountFrom(doc, response.url);
      if (observed?.id === player.id && accountFrom(document)?.id === player.id) player.name = observed.name;
    } catch (_) { /* Identity enrichment must not interrupt collection. */ }
  }

  async function fetchDocument(path, expectedPlayerId) {
    const response = await fetch(path, { credentials: 'include', cache: 'no-store' });
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
    const text = await response.text();
    const doc = new DOMParser().parseFromString(text, 'text/html');
    const detected = accountFrom(doc);
    if (!detected || detected.id !== expectedPlayerId) throw new Error(`Le compte Waar a changé pendant la collecte (${path})`);
    return doc;
  }

  async function fetchJournalFragment(rmOffset, rcOffset) {
    const params = new URLSearchParams({
      number: String(JOURNAL_PAGE_SIZE),
      rmOffset: String(rmOffset),
      rcOffset: String(rcOffset)
    });
    const path = `/journal_de_bord/plus_rm?${params}`;
    const response = await fetch(path, { credentials: 'include', cache: 'no-store' });
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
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

  let credentialPromise = null;
  const registrationPromises = new Map();
  const registeredScopes = new Set();
  const refusedScopes = new Map();
  let accessPaused = false;
  let configuringAccess = false;
  let accessGeneration = 0;
  let accessRetryAt = 0;
  let accessFailure = null;
  let collectionContext = null;
  let heldQueueCount = 0;
  let legacyQueueCount = 0;
  const registrationExpires = new Map();

  function accessError() {
    return Object.assign(new Error('Accès WAI à activer auprès de l’administrateur'), { code: 'auth' });
  }

  function blockWaiAccess(message, status = 'auth_required', retrySeconds = 0) {
    if (typeof deactivateWaiModules === 'function') deactivateWaiModules();
    accessGeneration++;
    accessPaused = true;
    accessFailure = Object.assign(new Error(message), { code: status === 'configuring' ? 'configuration' : status === 'update_required' ? 'update' : 'auth' });
    accessRetryAt = retrySeconds ? Date.now() + retrySeconds * 1000 : 0;
    lastSimulation = null;
    sourceArmy = null;
    waiLastSuccessAt = null;
    closeStatsView();
    registeredScopes.clear();
    document.querySelectorAll('.wai-injected-report, .waar-sim-link, .wai-report-status, .wai-army-composition').forEach(node => node.remove());
    waiStatus = { connection: { status, message } };
    renderWaiPanel(waiStatus);
  }

  function reloadWaiAccess(message) {
    if (accessPaused && accountFrom(document)?.id === sourcePlayer?.id) return;
    sourcePlayer = accountFrom(document);
    sourceAlliance = null;
    collectionContext = null;
    heldQueueCount = 0;
    legacyQueueCount = 0;
    blockWaiAccess(message);
    window.location.reload();
  }

  function sessionIdentityValid() {
    if (typeof document === 'undefined') return false;
    if (accountFrom(document)?.id === sourcePlayer?.id) return !accessPaused;
    reloadWaiAccess('Compte changé : rechargement de WAI');
    return false;
  }

  function responseAccessError(response) {
    let error;
    try { error = JSON.parse(response.responseText)?.error; } catch (_) { /* Never insert raw server responses. */ }
    const configuration = ['membership_pending', 'membership_context_changed'].includes(error?.code);
    const update = response.status === 426;
    return Object.assign(new Error(configuration ? 'Configuration' : error?.message || 'Accès refusé pour ce joueur ou cette alliance. Contactez l’administrateur.'), {
      code: configuration ? 'configuration' : update ? 'update' : 'auth',
      serverCode: error?.code, status: response.status,
      retrySeconds: configuration ? 30 : response.status === 403 && error?.code?.startsWith('activation_') ? 60 : 0
    });
  }

  function pauseForAccessError(error) {
    blockWaiAccess(error.message, error.code === 'configuration' ? 'configuring' : error.code === 'update' ? 'update_required' : 'auth_required', error.retrySeconds);
  }

  async function resumeWaiAccess() {
    if (!accessPaused) return true;
    if (!accessRetryAt || Date.now() < accessRetryAt || document.hidden) return false;
    const player = accountFrom(document);
    if (!player || player.id !== sourcePlayer?.id) return false;
    accessRetryAt = Date.now() + 60000;
    try {
      const token = await credentialPromise;
      if (!token) return false;
      const alliance = await accessAlliance(player);
      const result = await registerInstallation(token, player, alliance);
      const key = alliance.id ? `id:${alliance.id}` : `solo:${player.id}`;
      if (accountFrom(document)?.id !== player.id || result.source_player_id !== player.id || result.alliance_key !== key) return false;
      accessPaused = false; accessFailure = null; accessRetryAt = 0;
      refusedScopes.clear(); registeredScopes.clear(); registrationExpires.clear();
      credentialPromise = null;
      return true;
    } catch (error) {
      if (['auth', 'configuration', 'update'].includes(error?.code)) pauseForAccessError(error);
      return false;
    }
  }

  async function credentialToken() {
    if (!credentialPromise) {
      credentialPromise = (async () => {
        const stored = await GM.getValue(`${CREDENTIAL_KEY}:${sourcePlayer?.id}`, null) ?? await GM.getValue(CREDENTIAL_KEY, null);
        if (typeof stored === 'string' && /^[0-9a-f]{64}$/.test(stored)) return stored;
        return null;
      })();
    }
    const token = await credentialPromise;
    if (!token || accessPaused) throw accessError();
    return token;
  }

  async function configureWaiAccess() {
    if (configuringAccess || activationRunning) return;
    configuringAccess = true;
    try {
      const entered = window.prompt('Collez le token individuel fourni par l’administrateur WAI :');
      if (entered === null) return;
      const candidate = entered.trim();
      if (!/^[0-9a-f]{64}$/.test(candidate)) throw new Error('Token attendu : 64 caractères hexadécimaux minuscules');
      const player = accountFrom(document);
      if (!player) throw new Error('Connectez-vous à Waar avant de configurer WAI');
      const alliance = await accessAlliance(player);
      const response = await registerInstallation(candidate, player, alliance);
      const key = alliance.id ? `id:${alliance.id}` : `solo:${player.id}`;
      if (response.alliance_key !== key || response.source_player_id !== player.id) throw new Error('Identité WAI incohérente');
      if (accountFrom(document)?.id !== player.id) throw new Error('Compte changé : recommencez la configuration');
      const latestAlliance = await accessAlliance(player);
      const latestKey = latestAlliance.id ? `id:${latestAlliance.id}` : `solo:${player.id}`;
      if (latestKey !== key || accountFrom(document)?.id !== player.id) throw new Error('Identité changée : recommencez la configuration');
      const wasPaused = accessPaused;
      accessPaused = true;
      try { await GM.setValue(`${CREDENTIAL_KEY}:${player.id}`, candidate); }
      catch (error) { accessPaused = wasPaused; throw error; }
      credentialPromise = null;
      registeredScopes.clear();
      registrationPromises.clear();
      refusedScopes.clear();
      window.alert('Accès WAI sauvegardé. La page va être rechargée.');
      window.location.reload();
    } catch (error) {
      window.alert(error?.code === 'auth' ? 'Token refusé pour ce joueur et cette alliance. L’accès précédent est conservé.' : error.message);
    } finally {
      configuringAccess = false;
    }
  }

  async function accessAlliance(player) {
    let alliance = allianceFrom(await fetchDocument('/alliance', player.id), player);
    if (alliance.name) {
      alliance = allianceFromRanking(await fetchDocument('/classement/alliances', player.id), alliance);
      if (!alliance.id) throw new Error('Alliance courante non identifiée');
    }
    return alliance;
  }

  function registerInstallation(token, player, alliance) {
    return new Promise((resolve, reject) => {
      GM.xmlHttpRequest({
        method: 'POST',
        url: REGISTER_API_URL,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        data: JSON.stringify({
          schema_version: 1,
          source_player: { id: player.id, name: player.name ?? null },
          source_alliance: { id: alliance.id ?? null, name: alliance.name ?? null },
          client: { version: CLIENT_VERSION }
        }),
        timeout: 15000,
        onload: response => {
          if (response.status >= 200 && response.status < 300) {
            try {
              const body = JSON.parse(response.responseText);
              if (body?.ok) resolve(body);
              else reject(new Error('Enregistrement WAI refusé'));
            } catch (_) { reject(new Error('Réponse de vérification WAI invalide')); }
          } else if ([401, 403, 409, 426].includes(response.status) || response.status === 503 && responseAccessError(response).code === 'configuration') {
            const message = response.status === 401 ? 'Accès WAI à activer auprès de l’administrateur' : 'Accès refusé pour ce joueur ou cette alliance. Contactez l’administrateur.';
            reject(response.status === 401 ? Object.assign(new Error(message), { code: 'auth', status: 401 }) : responseAccessError(response));
          } else {
            reject(new Error(`Enregistrement WAI : HTTP ${response.status}`));
          }
        },
        onerror: () => reject(new Error('Serveur WAI injoignable pendant l’enregistrement')),
        ontimeout: () => reject(new Error('Délai dépassé pendant l’enregistrement WAI'))
      });
    });
  }

  async function ensureRegistered(player, alliance) {
    const allianceKey = alliance.id ? `id:${alliance.id}` : `solo:${player.id}`;
    const scopeKey = `${player.id}:${allianceKey}`;
    if (accessPaused) throw accessFailure || accessError();
    if (refusedScopes.has(scopeKey)) throw Object.assign(new Error(refusedScopes.get(scopeKey)), { code: 'auth' });
    if (registeredScopes.has(scopeKey) && Date.now() < (registrationExpires.get(scopeKey) || 0)) return allianceKey;
    let pending = registrationPromises.get(scopeKey);
    if (!pending) {
      pending = (async () => {
        const generation = accessGeneration;
        const token = await credentialToken();
        const response = await registerInstallation(token, player, alliance);
        if (accessPaused || generation !== accessGeneration || accountFrom(document)?.id !== player.id) throw accessFailure || accessError();
        if (response.source_player_id !== player.id) throw new Error('Identité WAI incohérente');
        if (response.alliance_key !== allianceKey) throw Object.assign(new Error('Configuration'), { code: 'configuration', retrySeconds: 30 });
        const nextContext = { source_player_id: player.id, alliance_key: allianceKey, membership_revision: response.membership_revision ?? null };
        if (collectionContext && JSON.stringify(collectionContext) !== JSON.stringify(nextContext)) {
          accessGeneration++;
          lastSimulation = null;
          closeStatsView();
          document.querySelectorAll('.wai-injected-report, .waar-sim-link, .wai-report-status, .wai-army-composition').forEach(node => node.remove());
        }
        collectionContext = nextContext;
        const playerScopePrefix = `${player.id}:`;
        for (const registeredScope of registeredScopes) {
          if (registeredScope.startsWith(playerScopePrefix) && registeredScope !== scopeKey) {
            registeredScopes.delete(registeredScope);
          }
        }
        registeredScopes.add(scopeKey);
        registrationExpires.set(scopeKey, Date.now() + 30000);
        return allianceKey;
      })();
      registrationPromises.set(scopeKey, pending);
    }
    try {
      return await pending;
    } catch (error) {
      if (['auth', 'configuration', 'update'].includes(error?.code)) {
        if (!error.retrySeconds) refusedScopes.set(scopeKey, error.message);
        pauseForAccessError(error);
      }
      throw error;
    } finally {
      registrationPromises.delete(scopeKey);
    }
  }

  async function authorizedToken() {
    const current = accountFrom(document);
    if (!sessionIdentityValid() || !current || !sourceAlliance) throw accessError();
    await ensureRegistered(current, sourceAlliance);
    return credentialToken();
  }

  function accessRequest(options, reject) {
    const playerId = sourcePlayer?.id;
    const generation = accessGeneration;
    const onload = options.onload;
    GM.xmlHttpRequest({ ...options, onload: response => {
      if (!sessionIdentityValid() || sourcePlayer?.id !== playerId || generation !== accessGeneration) return reject(accessFailure || accessError());
      if ([401, 403, 409, 426].includes(response.status) || response.status === 503 && responseAccessError(response).code === 'configuration') {
        const error = responseAccessError(response);
        if (error.serverCode === 'collection_context_stale') return reject(Object.assign(error, { code: 'stale_batch' }));
        const key = sourceAlliance?.id ? `id:${sourceAlliance.id}` : `solo:${playerId}`;
        if (!error.retrySeconds) refusedScopes.set(`${playerId}:${key}`, error.message);
        pauseForAccessError(error);
        return reject(error);
      }
      try { onload(response); } catch (_) { reject(new Error('Réponse WAI invalide')); }
    } });
  }

  async function loadState(playerId) {
    const state = await GM.getValue(storageKey(STATE_KEY_PREFIX, playerId), {});
    return {
      lastArmy: state.lastArmy ?? null,
      lastArmyData: state.lastArmyData ?? null,
      lastMine: state.lastMine ?? null,
      lastBarracks: state.lastBarracks ?? null,
      lastWeather: state.lastWeather ?? null,
      firstSuccess: state.firstSuccess ?? false,
      seenReports: Array.isArray(state.seenReports) ? state.seenReports : [],
      reportAcks: state.reportAcks && typeof state.reportAcks === 'object' && !Array.isArray(state.reportAcks)
        ? state.reportAcks
        : {},
      reportAckVersion: state.reportAckVersion ?? 0,
      journalBackfillComplete: state.journalBackfillComplete ?? false,
      lastAlliance: state.lastAlliance ?? null
    };
  }

  async function loadQueue(playerId) {
    const queue = await GM.getValue(storageKey(QUEUE_KEY_PREFIX, playerId), []);
    // Pre-sync queues have no reliable alliance context: keep them quarantined.
    return Array.isArray(queue) ? queue.map(item => item.event ? item : { event: item, collection_context: null }) : [];
  }

  function sameCollectionContext(first, second) {
    return first && second && first.source_player_id === second.source_player_id
      && first.alliance_key === second.alliance_key && first.membership_revision === second.membership_revision;
  }

  function legacyQueueItem(item, context) {
    if (item.quarantined || !context?.membership_revision) return false;
    const previous = item.collection_context;
    return !previous || (previous.membership_revision == null
      && previous.source_player_id === context.source_player_id
      && previous.alliance_key === context.alliance_key);
  }

  async function recoverLegacyQueue(player, alliance) {
    return queueLock(player.id, async () => {
      await ensureRegistered(player, alliance);
      if (!sessionIdentityValid() || collectionContext?.source_player_id !== player.id) throw accessError();
      const context = { ...collectionContext };
      const generation = accessGeneration;
      const queue = await loadQueue(player.id);
      const legacy = queue.filter(item => legacyQueueItem(item, context));
      if (!legacy.length) return false;
      const destination = alliance.name || (alliance.id ? `alliance #${alliance.id}` : 'compte sans alliance');
      if (!window.confirm(`${legacy.length} ancienne(s) contribution(s) seront envoyées pour ${destination}. Confirmez-vous ne pas avoir changé d’alliance depuis leur collecte ? En cas de doute, annulez.`)) return false;
      // Preserve the original lots locally before attaching the explicitly confirmed context.
      await GM.setValue(`${storageKey(QUEUE_KEY_PREFIX, player.id)}:legacy-backup:${Date.now()}`, { saved_at: now(), items: legacy });
      if (!sessionIdentityValid() || generation !== accessGeneration || !sameCollectionContext(context, collectionContext)) throw accessError();
      await GM.setValue(storageKey(QUEUE_KEY_PREFIX, player.id), queue.map(item => legacyQueueItem(item, context)
        ? { ...item, collection_context: { ...context } } : item));
      legacyQueueCount = 0;
      heldQueueCount = queue.filter(item => !legacyQueueItem(item, context)
        && (item.quarantined || !sameCollectionContext(item.collection_context, context))).length;
      return true;
    });
  }

  async function queueLock(playerId, operation) {
    return typeof navigator !== 'undefined' && navigator.locks
      ? navigator.locks.request(`wai-queue:${playerId}`, operation) : operation();
  }

  async function enqueue(events, playerId, context = collectionContext) {
    if (!events.length) return;
    await queueLock(playerId, async () => {
      const queue = await loadQueue(playerId);
      const ids = new Set(queue.map(item => item.event.event_id));
      for (const event of events) if (!ids.has(event.event_id)) {
        queue.push({ event, collection_context: context ? { ...context } : null });
        ids.add(event.event_id);
      }
      // Never silently discard old lots to make room for new ones.
      await GM.setValue(storageKey(QUEUE_KEY_PREFIX, playerId), queue);
      if (queue.length > MAX_QUEUE) throw new Error('File WAI pleine : lots conservés, revue nécessaire.');
    });
  }

  async function send(payload) {
    const token = await authorizedToken();
    return new Promise((resolve, reject) => {
      accessRequest({
        method: 'POST',
        url: API_URL,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        data: JSON.stringify(payload),
        timeout: 15000,
        onload: response => {
          if (response.status >= 200 && response.status < 300) resolve(JSON.parse(response.responseText));
          else reject(new Error(`API Waar: HTTP ${response.status}`));
        },
        onerror: () => reject(new Error('API Waar injoignable')),
        ontimeout: () => reject(new Error('Délai dépassé pour l’API Waar'))
      }, reject);
    });
  }

  async function requestSimulationBatch(requests, options = {}) {
    const token = await authorizedToken();
    return new Promise((resolve, reject) => {
      accessRequest({
        method: 'POST',
        url: SIMULATE_API_URL,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        data: JSON.stringify({
          mode: options.mode || 'summary',
          weather: options.weather || sourceWeather?.current || 'clear',
          requests
        }),
        timeout: 15000,
        onload: response => {
          if (response.status >= 200 && response.status < 300) resolve(JSON.parse(response.responseText));
          else reject(new Error(`API de simulation: HTTP ${response.status}`));
        },
        onerror: () => reject(new Error('API de simulation injoignable')),
        ontimeout: () => reject(new Error('Délai dépassé pour l’API de simulation'))
      }, reject);
    });
  }

  async function requestWaiStatus(observation) {
    const token = await authorizedToken();
    return new Promise((resolve, reject) => {
      accessRequest({
        method: 'POST',
        url: STATUS_API_URL,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        data: JSON.stringify(observation),
        timeout: 15000,
        onload: response => {
          if (response.status >= 200 && response.status < 300) resolve(JSON.parse(response.responseText));
          else if (response.status === 401 || response.status === 403) reject(Object.assign(new Error('Authentification WAI refusée'), { code: 'auth' }));
          else reject(new Error(`API de statut WAI : HTTP ${response.status}`));
        },
        onerror: () => reject(new Error('Serveur WAI injoignable')),
        ontimeout: () => reject(new Error('Délai dépassé pour le statut WAI'))
      }, reject);
    });
  }

  async function requestSimulations(requests, options = {}) {
    const unique = [...new Map(requests.map(request => [
      simulationRequestKey(request), request
    ])).values()];
    const results = {};
    for (let offset = 0; offset < unique.length; offset += 100) {
      const response = await requestSimulationBatch(unique.slice(offset, offset + 100), options);
      Object.assign(results, response.results || {});
    }
    return { ok: true, results, mode: options.mode || 'summary' };
  }

  function simulationRequestKey(request) {
    const base = `${request.attacker_id}:${request.target_id}`;
    const report = request.viewed_report_id ? `:${request.viewed_report_id}` : '';
    const npc = request.defender_mode === 'npc'
      ? `:npc:${request.defender_population ?? 'stored'}`
      : '';
    return `${base}${report}${npc}`;
  }

  const ACTIVATION_API_URL = 'https://api.waar-tools.fr/v1/activation';
  const ACTIVATION_KEY_PREFIX = 'waar-alliance-intel:activation:v1';
  let activationRunning = false;
  let automaticActivationAttempted = false;
  let activationCleanupAttempted = false;

  async function activationMailbox(player) {
    const response = await fetch('/messages', { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(10000) });
    if (!response.ok || new URL(response.url).origin !== location.origin || new URL(response.url).pathname !== '/messages') throw new Error('Messagerie indisponible');
    const html = await response.text();
    if (html.length > 2000000) throw new Error('Messagerie trop volumineuse');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    if (accountFrom(doc)?.id !== player.id || accountFrom(document)?.id !== player.id) throw new Error('Compte changé');
    return doc;
  }

  function activationCleanupTarget(doc, challenge) {
    const matches = [...doc.querySelectorAll('.dm-conversation')].filter(thread => activationProof(thread, challenge, challenge.bot_player_id));
    if (matches.length !== 1) return null;
    const thread = matches[0];
    if (thread.querySelectorAll('.message').length !== 1 || norm(thread.querySelector('.dm-count')?.textContent) !== '1') return null;
    const id = thread.id.match(/^discussion-(\d+)$/)?.[1];
    const links = [...thread.querySelectorAll('a.dm-action[title="Quitter cette discussion"]')];
    const path = `/messages/leave_discussion/${id}`;
    return id && links.length === 1 && links[0].getAttribute('href') === path ? path : null;
  }

  async function retryActivationCleanup(player) {
    if (activationCleanupAttempted) return;
    const key = `${ACTIVATION_KEY_PREFIX}:${player.id}:cleanup`;
    const pending = await GM.getValue(key, null);
    if (!pending?.challenge || pending.challenge.bot_player_id === player.id) return;
    activationCleanupAttempted = true;
    try {
      if (await GM.getValue(`${CREDENTIAL_KEY}:${player.id}`, null) !== pending.candidate) return;
      const doc = await activationMailbox(player);
      const path = activationCleanupTarget(doc, pending.challenge);
      if (!path) { await GM.deleteValue(key); return; }
      // This is Waar's recipient-side leave action. Never use the bot session.
      if (accountFrom(document)?.id !== player.id) return;
      const response = await fetch(path, { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(10000) });
      if (!response.ok || new URL(response.url).origin !== location.origin) return;
      const after = await activationMailbox(player);
      if (!after.getElementById(`discussion-${path.split('/').at(-1)}`)) await GM.deleteValue(key);
    } catch (_) { /* Saved access remains valid; retry after the next navigation. */ }
  }

  function activationPanel(status, message = '') {
    waiStatus = { connection: { status, message } };
    renderWaiPanel(waiStatus);
  }

  async function startAutomaticActivation() {
    if (automaticActivationAttempted || activationRunning) return;
    automaticActivationAttempted = true;
    const player = accountFrom(document);
    if (!player) return;
    const expectedCredential = await GM.getValue(`${CREDENTIAL_KEY}:${player.id}`, null) ?? await GM.getValue(CREDENTIAL_KEY, null);
    blockWaiAccess('');
    await activateWai({ automatic: true, expectedCredential });
  }

  async function resumePendingActivation() {
    const player = accountFrom(document);
    if (!player) return false;
    const pending = await GM.getValue(`${ACTIVATION_KEY_PREFIX}:${player.id}`, null);
    if (!pending || !/^[0-9a-f]{64}$/.test(pending.candidate)) return false;
    if (accountFrom(document)?.id !== player.id) return false;
    await startAutomaticActivation();
    return true;
  }

  async function needsAutomaticActivation(error) {
    if (error?.code !== 'auth') return false;
    if (!await credentialPromise) return true;
    // Only migrate the old shared storage slot automatically. An individually
    // provisioned, revoked credential remains refused until explicit recovery.
    return (error.status === 401 || error.serverCode === 'forbidden_scope')
      && !await GM.getValue(`${CREDENTIAL_KEY}:${accountFrom(document)?.id}`, null);
  }

  function activationProof(doc, challenge, botId) {
    const threads = doc.matches?.('.dm-conversation') ? [doc] : [...doc.querySelectorAll('.dm-conversation')].slice(0, 20);
    const nodes = threads.flatMap(thread => [...thread.querySelectorAll('.message')].slice(-30));
    const proofs = new Set();
    for (const node of nodes) {
      const authors = node.querySelectorAll('.username a[href]');
      if (authors.length !== 1 || authors[0].getAttribute('href') !== `/profil/${botId}`) continue;
      const bubble = node.querySelector('.bubble');
      if (!bubble || bubble.querySelector('a, blockquote, script, iframe, img, .quote, .forwarded') || [...bubble.querySelectorAll('*')].some(n => !['P', 'BR'].includes(n.tagName))) continue;
      const clone = bubble.cloneNode(true);
      clone.querySelectorAll('br').forEach(n => n.replaceWith('\n'));
      clone.querySelectorAll('p').forEach(n => n.append('\n'));
      const text = clone.textContent.trim().replace(/\r\n/g, '\n');
      const match = text.match(/^\[WAI-ACTIVATION-V1\]\s*\nChallenge: ([0-9a-f]{32})\s*\nCode: ([0-9a-f]{32})\s*\nExpiration: ([^\n]+)\s*\nIgnorez ce message si vous n'avez pas demandé l'activation de WAI\.$/);
      if (match && match[1] === challenge.challenge_id && Date.parse(match[3]) === Date.parse(challenge.expires_at)) proofs.add(match[2]);
    }
    return proofs.size === 1 ? [...proofs][0] : null;
  }

  function activationApi(path, candidate, body) {
    return new Promise((resolve, reject) => GM.xmlHttpRequest({
      method: 'POST', url: `${ACTIVATION_API_URL}/${path}`,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${candidate}` },
      data: JSON.stringify(body), timeout: 15000,
      onload: response => {
        try {
          const data = JSON.parse(response.responseText);
          if (response.status >= 200 && response.status < 300 && data.ok) resolve(data);
          else reject(Object.assign(new Error(data.error?.message || 'Activation WAI refusée'), { code: data.error?.code || 'activation_error', status: response.status }));
        } catch (error) { reject(error); }
      },
      onerror: () => reject(Object.assign(new Error('Serveur WAI injoignable.'), { code: 'network' })),
      ontimeout: () => reject(Object.assign(new Error('Délai dépassé. Vous pouvez reprendre l’activation.'), { code: 'network' }))
    }));
  }

  async function activationChallenge(player, alliance, storage, automatic, sameAccount) {
    let pending = await GM.getValue(storage, null);
    for (let renewal = 0; ; renewal++) {
      sameAccount();
      if (!pending || !/^[0-9a-f]{64}$/.test(pending.candidate) || (!pending.confirmed && pending.challenge && Date.parse(pending.challenge.expires_at) <= Date.now())) {
        const bytes = crypto.getRandomValues(new Uint8Array(32));
        pending = { candidate: [...bytes].map(v => v.toString(16).padStart(2, '0')).join('') };
        await GM.setValue(storage, pending);
      }
      if (!pending.challenge) {
        pending.challenge = await activationApi('request', pending.candidate, { schema_version: 1, source_player: player, source_alliance: alliance, client: { version: CLIENT_VERSION } });
        if (!/^[0-9a-f]{32}$/.test(pending.challenge.challenge_id) || !Number.isSafeInteger(pending.challenge.bot_player_id) || pending.challenge.bot_player_id <= 0 || !Number.isFinite(Date.parse(pending.challenge.expires_at))) throw new Error('Challenge WAI invalide');
        await GM.setValue(storage, pending);
      }
      if (!['expired', 'failed'].includes(pending.challenge.state)) return pending;
      await GM.deleteValue(storage);
      if (!automatic || renewal >= 1) throw new Error('Ce challenge ne peut plus être utilisé. Relancez l’activation ou utilisez le fallback manuel.');
      pending = null;
    }
  }

  async function activationMessageCode(player, challenge) {
    const response = await fetch('/messages', { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(15000) });
    if (!response.ok || new URL(response.url).origin !== location.origin || new URL(response.url).pathname !== '/messages') throw new Error('Messagerie Waar indisponible. Vous pouvez saisir le code manuellement.');
    const html = await response.text(); if (html.length > 2000000) throw new Error('Messagerie trop volumineuse. Utilisez le code manuel.');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    if (accountFrom(doc)?.id !== player.id) throw new Error('Session Waar changée');
    return activationProof(doc, challenge, challenge.bot_player_id);
  }

  async function saveActivationAccess(player, pending, playerCredentialKey, storage, outcomeKey) {
    configuringAccess = true;
    const wasPaused = accessPaused; accessPaused = true;
    try { await GM.setValue(playerCredentialKey, pending.candidate); } catch (error) { accessPaused = wasPaused; throw error; }
    try {
      await GM.setValue(`${storage}:cleanup`, { candidate: pending.candidate, challenge: pending.challenge });
      await retryActivationCleanup(player);
    } catch (_) { /* Cleanup must never invalidate the saved credential. */ }
    try { await GM.deleteValue(storage); } catch (_) { /* Access is committed; cleanup must not prevent reload. */ }
    try { await GM.deleteValue(outcomeKey); } catch (_) { /* The credential is already saved. */ }
    window.location.reload();
  }

  async function activateWai({ automatic = false, expectedCredential } = {}) {
    if (activationRunning || configuringAccess) return;
    const player = accountFrom(document);
    if (!player) {
      if (automatic) activationPanel('configuration_error', 'Connectez-vous à Waar pour configurer WAI.');
      else window.alert('Connectez-vous à Waar avant d’activer WAI');
      return;
    }
    activationRunning = true;
    const outcomeKey = `${ACTIVATION_KEY_PREFIX}:${player.id}:outcome`;
    const playerCredentialKey = `${CREDENTIAL_KEY}:${player.id}`;
    const readPlayerCredential = async () => await GM.getValue(playerCredentialKey, null) ?? await GM.getValue(CREDENTIAL_KEY, null);
    try {
      if (automatic) activationPanel('configuring');
      if (!navigator.locks) throw new Error('Configuration automatique indisponible dans ce navigateur. Utilisez la configuration manuelle.');
      const initialCredential = automatic ? expectedCredential === undefined ? await readPlayerCredential() : expectedCredential : null;
      const resumeWhenVisible = () => {
        const resume = () => {
          if (document.hidden) return;
          document.removeEventListener('visibilitychange', resume);
          void activateWai({ automatic: true, expectedCredential: initialCredential });
        };
        document.addEventListener('visibilitychange', resume);
      };
      await navigator.locks.request(`wai-activation:${player.id}`, automatic ? {} : { ifAvailable: true }, async lock => {
        if (!lock) return window.alert('Une activation WAI est déjà en cours dans un autre onglet.');
        if (accountFrom(document)?.id !== player.id) throw new Error('Compte Waar changé. Rechargez la page.');
        const latestCredential = automatic ? await readPlayerCredential() : null;
        if (automatic && typeof latestCredential === 'string' && /^[0-9a-f]{64}$/.test(latestCredential) && latestCredential !== initialCredential) { window.location.reload(); return; }
        if (automatic && document.hidden) { resumeWhenVisible(); return; }
        const previous = automatic ? await GM.getValue(outcomeKey, null) : null;
        if (previous?.retryAt > Date.now()) {
          activationPanel(previous.status, previous.message);
          return;
        }
        const storage = `${ACTIVATION_KEY_PREFIX}:${player.id}`;
        const alliance = await accessAlliance(player);
        const sameAccount = () => { if (accountFrom(document)?.id !== player.id) throw new Error('Compte Waar changé. Recommencez l’activation.'); };
        sameAccount();
        const pending = await activationChallenge(player, alliance, storage, automatic, sameAccount);
        const dialog = document.createElement('dialog');
        const status = document.createElement('p'); status.textContent = pending.confirmed ? 'Configuration' : 'WAI vérifie votre messagerie pendant 10 minutes maximum.';
        const input = document.createElement('input'); input.placeholder = 'Code du MP (facultatif)'; input.autocomplete = 'off'; input.maxLength = 32;
        const stop = document.createElement('button'); stop.textContent = 'Fermer et reprendre plus tard';
        let stopped = false; stop.onclick = () => { stopped = true; dialog.close(); };
        dialog.oncancel = () => { stopped = true; };
        if (!automatic) { dialog.append(status, input, stop); document.body.append(dialog); dialog.showModal(); }
        try {
          let readFailures = 0;
          let configurationRetries = 0;
          const waitForConfiguration = async error => {
            if (error.status !== 503 || ![error.code, error.serverCode].includes('membership_pending')) throw error;
            if (configurationRetries++ >= 5) {
              error.message = 'Configuration temporairement indisponible. Utilisez le bouton de reprise dans WAI.';
              throw error;
            }
            status.textContent = 'Configuration';
            activationPanel('configuring');
            await new Promise(resolve => window.setTimeout(resolve, 30000));
            sameAccount();
          };
          while (!stopped && (pending.confirmed || Date.now() < Date.parse(pending.challenge.expires_at))) {
            sameAccount();
            if (document.hidden) {
              if (automatic) { resumeWhenVisible(); return; }
              await new Promise(resolve => window.setTimeout(resolve, 10000)); continue;
            }
            input.hidden = Boolean(pending.confirmed);
            let code = !pending.confirmed && /^[0-9a-f]{32}$/.test(input.value.trim()) ? input.value.trim() : null;
            if (!pending.confirmed && !code && readFailures < 3) {
              try {
                code = await activationMessageCode(player, pending.challenge);
                readFailures = 0;
              } catch (error) {
                readFailures++;
                if (automatic && readFailures >= 3) throw Object.assign(new Error('Lecture de la messagerie Waar indisponible. Utilisez le bouton de reprise dans WAI.'), { code: 'waar_unavailable' });
                status.textContent = readFailures >= 3 ? 'Lecture automatique indisponible. Ouvrez votre messagerie et saisissez le code du MP ci-dessous.' : error.message;
              }
            }
            sameAccount();
            if (code || pending.confirmed) {
              status.textContent = 'Vérification du code et de l’alliance…';
              if (!pending.confirmed) {
                try {
                  pending.confirmed = await activationApi('confirm', pending.candidate, { challenge_id: pending.challenge.challenge_id, code });
                } catch (error) {
                  input.value = ''; code = null;
                  await waitForConfiguration(error); continue;
                }
                input.value = ''; code = null;
                sameAccount();
                // A resume marker is not an authorization: register below still
                // verifies this candidate server-side before committing it.
                await GM.setValue(storage, pending);
              }
              const confirmed = pending.confirmed;
              input.hidden = true;
              const currentAlliance = await accessAlliance(player);
              const scope = currentAlliance.id ? `id:${currentAlliance.id}` : `solo:${player.id}`;
              if (confirmed.source_player_id !== player.id || confirmed.alliance_key !== scope) throw new Error('Alliance changée. Contactez l’administrateur.');
              let verified;
              try { verified = await registerInstallation(pending.candidate, player, currentAlliance); }
              catch (error) { await waitForConfiguration(error); continue; }
              const latestAlliance = await accessAlliance(player);
              const latestScope = latestAlliance.id ? `id:${latestAlliance.id}` : `solo:${player.id}`;
              sameAccount();
              if (verified.source_player_id !== player.id || verified.alliance_key !== scope || latestScope !== scope) throw new Error('Identité WAI incohérente');
              await saveActivationAccess(player, pending, playerCredentialKey, storage, outcomeKey);
              return;
            }
            await new Promise(resolve => window.setTimeout(resolve, 10000));
          }
          if (!stopped) { await GM.deleteValue(storage); throw new Error('Code expiré. Relancez l’activation ou configurez l’accès manuel.'); }
        } finally { input.value = ''; dialog.remove(); configuringAccess = false; }
      });
    } catch (error) {
      if (automatic || error.code === 'membership_pending' || error.serverCode === 'membership_pending') {
        const status = error.status === 403 || error.status === 401 ? 'auth_required' : 'configuration_error';
        activationPanel(status, error.message);
        try { await GM.setValue(outcomeKey, { status, message: error.message, retryAt: Date.now() + (status === 'auth_required' ? 300000 : 60000) }); } catch (_) { /* Keep the visible error if storage is unavailable. */ }
      } else window.alert(error.message);
    }
    finally { activationRunning = false; }
  }

  document.addEventListener('wai:content-view-opening', () => closeStatsView());
  function simulationLink(result, targetName = '') {
    const params = new URLSearchParams({ auto: '1', target: result.target?.name || targetName });
    if (result.report_id !== null && result.report_id !== undefined) params.set('report', String(result.report_id));
    const keyMap = { soldats: 'soldier', lanciers: 'lancer', archers: 'archer', chevaliers: 'knight' };
    for (const [unit, key] of Object.entries(keyMap)) {
      params.set(`a-${key}`, String(sourceArmy?.[unit] ?? 0));
      params.set(`b-${key}`, String(result.inference?.composition?.[unit] ?? 0));
    }
    if (result.simulation?.defender_defense !== null && result.simulation?.defender_defense !== undefined) {
      params.set('b-defense', String(result.simulation.defender_defense));
    }
    params.set('a-morale', String(Math.max(0, Number(sourceArmy?.moral) || 100) / 100));
    params.set('a-bonus', String(sourceBarracks?.multiplier ?? 1));
    params.set('a-boost', sourceArmy?.boosted ? '1' : '0');
    if (sourceBarracks?.level !== null && sourceBarracks?.level !== undefined) {
      params.set('a-barracks-level', String(sourceBarracks.level));
    }
    params.set('b-morale', String(result.inference?.moral_factor ?? 1));
    params.set('b-bonus', '1');
    // Seul le climat actuel décrit le combat immédiat. Les prévisions restent à
    // investiguer par le joueur ; le simulateur sait comparer les climats seul.
    params.set('weather', sourceWeather?.current || 'clear');
    return `${SIMULATOR_URL}?${params}`;
  }

  function simulationActionIcon(link, classes, fallbackTitle) {
    if (!link) return link;
    const title = link.title || fallbackTitle;
    const accessibleTitle = /simul/i.test(title) ? title : `${fallbackTitle} — ${title}`;
    const icon = document.createElement('i');
    icon.className = classes;
    icon.setAttribute('aria-hidden', 'true');
    link.replaceChildren(icon);
    link.title = accessibleTitle;
    link.setAttribute('aria-label', accessibleTitle);
    return link;
  }

  function simulationTitle(result) {
    if (!result.simulation) return `${result.label}. ${result.reason || ''}`.trim();
    const sim = result.simulation;
    const ratio = Number.isFinite(sim.ratio) ? sim.ratio.toFixed(3) : '∞';
    const next = sim.archers_to_win > 0
      ? ` Il manque environ ${sim.archers_to_win} archers (${sim.ticks_to_win ?? '?'} ticks).`
      : '';
    return `${result.label} — ratio ${ratio}, soins ~${sim.heal_cost} or, butin moyen ~${sim.expected_loot} or.${next}`;
  }

  function parseWaiDate(value) {
    if (!value) return null;
    const french = String(value).match(/(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?/);
    const date = french
      ? new Date(Number(french[3]), Number(french[2]) - 1, Number(french[1]), Number(french[4]), Number(french[5]), Number(french[6] || 0))
      : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  function intelligenceDateParts(value) {
    const date = parseWaiDate(value);
    if (!date) {
      const fallback = value ? String(value) : 'date inconnue';
      return { absolute: fallback, relative: fallback };
    }
    const absolute = new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit'
    }).format(date);
    const elapsed = Math.max(0, Date.now() - date.getTime());
    const minutes = Math.floor(elapsed / 60000);
    const age = minutes < 1
      ? 'à l’instant'
      : minutes < 60
        ? `il y a ${minutes} min`
        : minutes < 1440
          ? `il y a ${Math.floor(minutes / 60)} h`
          : `il y a ${Math.floor(minutes / 1440)} j`;
    return { absolute, relative: age };
  }

  function intelligenceDate(value) {
    const { absolute, relative } = intelligenceDateParts(value);
    return `${absolute} (${relative})`;
  }

  function reportStatusContainer(card) {
    let container = card.querySelector('.wai-report-status');
    if (!container) {
      container = document.createElement('span');
      container.className = 'wai-report-status';
      const anchor = card.querySelector('.toast-header strong, .report-header strong, h1, h2, h3')
        || card.querySelector('.toast-header, .report-header')
        || card;
      anchor.append(container);
    }
    return container;
  }

  function statusIcon(container, key, classes, title) {
    let icon = container.querySelector(`[data-wai-indicator="${key}"]`);
    if (!icon) {
      icon = document.createElement('i');
      icon.dataset.waiIndicator = key;
      container.append(icon);
    }
    icon.className = classes;
    icon.title = title;
    icon.setAttribute('aria-label', title);
    return icon;
  }

  function removeStatusIcon(container, key) {
    container?.querySelector(`[data-wai-indicator="${key}"]`)?.remove();
  }

  function renderAck(card, ack) {
    const existing = card.querySelector('.wai-report-status');
    if (!['ingested', 'already_known'].includes(ack?.status)) {
      removeStatusIcon(existing, 'ingested');
      if (existing && !existing.children.length) existing.remove();
      return;
    }
    const detail = ack.status === 'already_known' ? 'déjà connu du serveur' : 'archivé par le serveur';
    statusIcon(
      reportStatusContainer(card),
      'ingested',
      'fas fa-check-circle wai-ingested',
      `Rapport pris en compte par WAI — ${detail}`
    );
  }

  function renderSpyIntelligence(card, intelligence) {
    const container = card.querySelector('.wai-report-status');
    const newer = intelligence?.newer;
    if (newer) {
      const community = newer.origin === 'community';
      const origin = community ? 'renseignement communautaire plus récent' : 'renseignement personnel plus récent';
      statusIcon(
        reportStatusContainer(card),
        'newer',
        `fas fa-history ${community ? 'wai-newer-community' : 'wai-newer-personal'}`,
        `WAI possède un ${origin} — ${intelligenceDate(newer.occurred_at || newer.observed_at)}`
      );
    } else {
      removeStatusIcon(container, 'newer');
    }

    const composition = intelligence?.composition;
    if (composition?.kind === 'known') {
      statusIcon(
        reportStatusContainer(card),
        'composition',
        'fas fa-helmet-battle wai-army-known',
        `Composition militaire connue directement — validité ${intelligenceDate(composition.valid_at)}`
      );
    } else if (composition?.kind === 'inferred') {
      const confidence = composition.confidence ? ` — confiance ${composition.confidence}` : '';
      statusIcon(
        reportStatusContainer(card),
        'composition',
        'fal fa-helmet-battle wai-army-inferred',
        `Composition militaire inférée par WAI à partir des combats — validité ${intelligenceDate(composition.valid_at)}${confidence}`
      );
    } else {
      removeStatusIcon(container, 'composition');
    }
  }

  async function decorateReportAcks() {
    if (!sourcePlayer) return;
    const state = await loadState(sourcePlayer.id);
    for (const card of document.querySelectorAll('.carte-jdb[waar-type="rc"], .carte-jdb[waar-type="rm"]')) {
      renderAck(card, state.reportAcks[eventIdForCard(card)]);
    }
  }


  function simulationSummary(result) {
    if (!result?.simulation) return result?.label || 'Simulation indisponible';
    const sim = result.simulation;
    const ratio = Number.isFinite(Number(sim.ratio)) ? Number(sim.ratio).toFixed(3) : '∞';
    const weather = sim.weather || result.weather || sourceWeather?.current || 'clear';
    return 'Ratio ' + ratio + ' · soins ~' + nonNegativeCompactNumber(sim.heal_cost) + ' or · météo ' + weather;
  }

  function renderPanelSimulation(result = lastSimulation) {
    const panel = waiPanel();
    const section = panel?.querySelector('.wai-simulation');
    if (!section) return;
    const summary = section.querySelector('.wai-simulation-summary');
    const details = section.querySelector('.wai-simulation-details');
    if (!result) {
      section.hidden = true;
      return;
    }
    section.hidden = false;
    summary.textContent = result.loading
      ? 'Calcul de la simulation complète…'
      : result.error
        ? result.error
        : simulationSummary(result);
    details.disabled = Boolean(result.loading || result.error || !result.simulation);
    details.onclick = () => openSimulationView(result);
  }

  function showPanelSimulation(result) {
    lastSimulation = result;
    renderPanelSimulation(result);
  }

  async function runInlineSimulation(card, result) {
    if (!sourcePlayer || !result?.target_id) return;
    showPanelSimulation({ loading: true, target: result.target, target_id: result.target_id });
    try {
      const request = {
        attacker_id: sourcePlayer.id,
        target_id: result.target_id,
        viewed_report_id: result.source_spy_report_id || result.report_id || null
      };
      const response = await requestSimulations([request], {
        mode: 'full',
        weather: sourceWeather?.current || 'clear'
      });
      const full = response.results?.[simulationRequestKey({
        ...request,
        viewed_report_id: request.viewed_report_id
      })] || response.results?.[sourcePlayer.id + ':' + result.target_id];
      if (!full) throw new Error('Simulation complète indisponible');
      showPanelSimulation(full);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Simulation indisponible';
      showPanelSimulation({ error: message, target: result.target });
      console.warn('[Waar Simulator — intégré]', error);
    }
  }

  function renderSimulationDetailValue(value) {
    return value === null || value === undefined || value === '' ? '—' : String(value);
  }

  const WAI_SIM_UNITS = [
    { key: 'soldats', label: 'Soldats', icon: 'fas fa-user-shield' },
    { key: 'lanciers', label: 'Lanciers', icon: 'fas fa-spear' },
    { key: 'archers', label: 'Archers', icon: 'fas fa-bow-arrow' },
    { key: 'chevaliers', label: 'Chevaliers', icon: 'fas fa-horse-head' }
  ];

  function htmlEscape(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
    }[character]));
  }

  function simulationLossRate(ratio) {
    const raw = ratio <= 1
      ? ratio * 0.022
      : -1 / (ratio + 7) + 0.022 + 1 / 8;
    return Math.min(raw, 0.07) / 1.7;
  }

  function simulationLosses(army, rate, defender = false) {
    return Object.fromEntries(WAI_SIM_UNITS.map(({ key }) => {
      const amount = Number(army?.[key]) || 0;
      const raw = amount * rate;
      const rounded = Math.floor(raw) + (raw % 1 > 0.5 ? 1 : 0);
      return [key, Math.min(amount, defender ? rounded * 3 : rounded)];
    }));
  }

  function simulationScenarios(result) {
    const sim = result?.simulation || {};
    const attack = Number(sim.attacker_attack) || Number(result?.attacker?.attack) || 0;
    const baseDefense = Number(sim.defender_defense) || 0;
    const attacker = normalizedSimulationArmy(result?.attacker, sourceArmy);
    const defender = result?.inference?.composition || {};

    const make = (kind, defense, composition, label = null) => {
      const safeDefense = Math.max(0, Math.round(defense));
      const ratio = safeDefense > 0 ? attack / safeDefense : Infinity;
      const attackerRate = safeDefense > 0 ? simulationLossRate(safeDefense / Math.max(attack, 1e-9)) : 0;
      const defenderRate = safeDefense > 0 ? simulationLossRate(attack / Math.max(safeDefense, 1e-9)) : 0;
      return {
        kind, label, attack, defense: safeDefense, ratio, defender: composition,
        attackerRate, defenderRate,
        attackerLosses: simulationLosses(attacker, attackerRate),
        defenderLosses: simulationLosses(composition, defenderRate, true)
      };
    };

    return {
      unfavorable: make('worst_case', Number(sim.worst_case?.defender_defense) || baseDefense, defender, 'Moral défenseur 1,1'),
      favorable: make('best_case', Number(sim.best_case?.defender_defense) || baseDefense, defender, 'Moral défenseur 0,9'),
    };
  }

  function normalizedSimulationArmy(army, fallback = null) {
    const sources = [army, army?.units, army?.army, fallback, fallback?.units, fallback?.army]
      .filter(candidate => candidate && typeof candidate === 'object');
    const read = (...keys) => {
      for (const source of sources) {
        for (const key of keys) {
          if (Object.prototype.hasOwnProperty.call(source, key) && source[key] !== null && source[key] !== undefined) {
            const numeric = Number(source[key]);
            if (Number.isFinite(numeric)) return numeric;
          }
        }
      }
      return 0;
    };
    return {
      soldats: read('soldats', 'soldiers', 'soldier'),
      lanciers: read('lanciers', 'lancers', 'lancer'),
      archers: read('archers', 'archer'),
      chevaliers: read('chevaliers', 'knights', 'knight'),
      attack: read('attack', 'attaque'),
      defense: read('defense', 'défense'),
    };
  }

  function nonNegativeCompactNumber(value) {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? compactNumber(Math.max(0, numeric)) : '—';
  }

  function unitRows(army, losses = null, inferred = false) {
    return WAI_SIM_UNITS.map(({ key, label, icon }) => {
      const value = Number(army?.[key]) || 0;
      const loss = losses ? Number(losses[key]) || 0 : null;
      return '<div class="wai-unit-row"><i class="' + icon + '" title="' + label + '"></i>' +
        '<span class="wai-unit-label">' + label + (inferred ? ' <small>estimés</small>' : '') + '</span>' +
        '<strong>' + compactNumber(value) + '</strong>' +
        (losses ? '<em>−' + compactNumber(loss) + '</em>' : '') + '</div>';
    }).join('');
  }

  function simulationVerdict(ratio) {
    if (!Number.isFinite(ratio)) return 'Victoire assurée';
    if (ratio >= 1.25) return 'Victoire confortable';
    if (ratio > 1) return 'Victoire serrée';
    if (ratio >= 0.9) return 'Défaite évitable';
    return 'Défaite probable';
  }

  function renderSimulationCard(result, scenario, title, tone) {
    const weather = result?.simulation?.weather || sourceWeather?.current || 'clear';
    const targetName = result?.target?.name || 'Cible inconnue';
    const ratio = Number.isFinite(scenario.ratio) ? scenario.ratio.toFixed(3) : '∞';
    const attackerLosses = Object.values(scenario.attackerLosses).reduce((sum, value) => sum + value, 0);
    const defenderLosses = Object.values(scenario.defenderLosses).reduce((sum, value) => sum + value, 0);
    const prisoners = result?.simulation?.prisoners_won || {};
    const prisonerLabel = prisoners.minimum == null ? '—' : compactNumber(prisoners.minimum) + '–' + compactNumber(prisoners.maximum);
    return '<article class="wai-combat-card wai-combat-card-' + tone + '">' +
      '<header class="wai-combat-card-header"><strong>' + title + '</strong><span>' + simulationVerdict(scenario.ratio) + '</span></header>' +
      '<div class="wai-combat-card-meta">' + htmlEscape(targetName) + ' · météo ' + htmlEscape(weather) + '</div>' +
      '<div class="wai-combat-sides">' +
        '<section class="wai-combat-side wai-combat-side-a"><h4><i class="fas fa-flag"></i> ' + htmlEscape(sourcePlayer?.name || 'Camp A') + '</h4>' +
          '<div class="wai-combat-score"><span>Attaque</span><strong>' + compactNumber(scenario.attack) + '</strong></div>' +
          '<div class="wai-unit-list">' + unitRows(normalizedSimulationArmy(result?.attacker, sourceArmy)) + '</div></section>' +
        '<div class="wai-combat-ratio"><strong>' + ratio + '</strong><span>ratio</span></div>' +
        '<section class="wai-combat-side wai-combat-side-b"><h4><i class="fas fa-crosshairs"></i> ' + htmlEscape(targetName) + '</h4>' +
          '<div class="wai-combat-score"><span>Défense estimée</span><strong>' + compactNumber(scenario.defense) + '</strong></div>' +
          '<div class="wai-unit-list">' + unitRows(scenario.defender || result.inference?.composition, null, true) + '</div></section>' +
      '</div>' +
      '<div class="wai-combat-losses"><span>Pertes A <strong>' + compactNumber(attackerLosses) + '</strong></span><span>Pertes B <strong>' + compactNumber(defenderLosses) + '</strong></span>' +
        '<span>Prisonniers <strong>' + prisonerLabel + '</strong></span>' +
        '<span>Soins ~<strong>' + nonNegativeCompactNumber(result.simulation?.heal_cost) + ' or</strong></span></div>' +
    '</article>';
  }

  function renderNewerSpyCard(card, result) {
    const newer = result?.intelligence?.newer;
    const viewedReportId = parseSpy(card)?.data?.report_id;
    if (!newer?.report_id || newer.origin !== 'community' || Number(newer.report_id) === Number(viewedReportId)) return;
    const parent = card.parentElement;
    if (!parent || parent.querySelector('[data-wai-newer-for="' + newer.report_id + '"]')) return;
    const target = newer.target || result.target || {};
    const reportDate = intelligenceDateParts(newer.occurred_at || newer.observed_at);
    const side = card.classList.contains('jdb-left') ? 'jdb-left' : 'jdb-right';
    const moral = String(target.moral || 'inconnu').trim().replace(/[.!]+$/, '');
    const article = document.createElement('article');
    article.className = `carte-jdb ${side} wai-injected-report`;
    article.dataset.waiNewerFor = String(newer.report_id);
    article.setAttribute('waar-type', 'rm');

    const toast = document.createElement('div');
    toast.className = 'toast fade show';
    toast.setAttribute('role', 'alert');
    toast.setAttribute('aria-live', 'assertive');
    toast.setAttribute('aria-atomic', 'true');
    toast.dataset.autohide = 'false';

    const header = document.createElement('div');
    header.className = 'toast-header';
    const image = document.createElement('img');
    image.alt = "Rapport d'espionnage";
    image.className = 'rounded mr-2 height-50 violet';
    image.src = '/img/journal/espionnage.png';
    const title = document.createElement('strong');
    title.className = 'mr-auto';
    title.append("Rapport d'espionnage de ");
    if (target.id !== null && target.id !== undefined) {
      const profile = document.createElement('a');
      profile.href = `/profil/${target.id}`;
      profile.textContent = target.name || 'Cible inconnue';
      title.append(profile);
    } else {
      title.append(target.name || 'Cible inconnue');
    }
    const status = document.createElement('span');
    status.className = 'wai-report-status';
    const waiIcon = document.createElement('i');
    waiIcon.className = 'fas fa-project-diagram wai-collaborative-report-icon';
    waiIcon.title = 'Rapport collaboratif WAI';
    waiIcon.setAttribute('aria-label', 'Rapport collaboratif WAI');
    status.append(waiIcon);
    title.append(status);
    const date = document.createElement('small');
    date.className = 'jdb-date';
    date.dataset.toggle = 'tooltip';
    date.dataset.placement = 'bottom';
    date.dataset.originalTitle = reportDate.absolute;
    date.textContent = reportDate.relative;
    header.append(image, title, date);

    const body = document.createElement('div');
    body.className = 'toast-body text-center';
    body.append(`${compactNumber(target.gold)} or, ${compactNumber(target.population)} pop, ${compactNumber(target.glwaare)} Glwaare, Le moral de ses troupes est ${moral} !`);
    const note = document.createElement('div');
    note.className = 'wai-collaborative-report-note text-muted';
    note.textContent = 'Rapport collaboratif';
    body.append(note);
    toast.append(header, body);
    article.append(toast);
    const keepVisible = () => {
      if (!article.isConnected) return;
      if (!toast.classList.contains('show')) toast.classList.add('show');
      if (toast.style.display === 'none') toast.style.removeProperty('display');
    };
    const visibilityObserver = new MutationObserver(() => {
      if (!article.isConnected) {
        visibilityObserver.disconnect();
        return;
      }
      keepVisible();
    });
    visibilityObserver.observe(toast, { attributes: true, attributeFilter: ['class', 'style'] });
    card.insertAdjacentElement('beforebegin', article);
    keepVisible();
    collapseObsoleteReport(card);
  }

  function collapseObsoleteReport(card) {
    if (card.dataset.waiObsolete === '1') return;
    const body = card.querySelector('.toast-body');
    const title = card.querySelector('.toast-header strong');
    if (!body || !title) return;
    body.hidden = true;
    card.dataset.waiObsolete = '1';
    title.textContent = '(Rapport obsolète)';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'wai-obsolete-toggle';
    toggle.textContent = 'afficher';
    toggle.addEventListener('click', () => {
      body.hidden = !body.hidden;
      toggle.textContent = body.hidden ? 'afficher' : 'masquer';
    });
    title.append(' · ', toggle);
  }

  function openSimulationView(result = lastSimulation) {
    if (!result || result.loading || result.error) return;
    document.dispatchEvent(new Event('wai:content-view-opening'));
    if (document.querySelector('#wai-stats-view')) closeStatsView();
    const content = document.querySelector('#contenu_connecte');
    const menu = document.querySelector('#menu_principal');
    if (!content || !menu) return;
    const nativeActive = menu.querySelector('.nav-link.active:not(.wai-stats-nav-link)');
    nativeActive?.classList.add('wai-native-nav-link');
    nativeActive?.classList.remove('active');
    const scenarios = simulationScenarios(result);
    const targetName = result.target?.name || 'cible inconnue';
    const view = document.createElement('section');
    view.id = 'wai-stats-view';
    view.className = 'col-12 wai-stats-view';
    view.setAttribute('aria-label', 'Simulation du combat');
    view.innerHTML =
      '<div class="wai-detail-shell wai-simulation-detail"><div class="wai-detail-header">' +
      '<span><i class="far fa-crosshairs"></i><strong> Simulation du combat · ' + htmlEscape(targetName) + '</strong></span>' +
      '<button type="button" class="wai-detail-close" aria-label="Revenir à la page Waar"><i class="far fa-arrow-left"></i><span> Retour</span></button></div>' +
      '<div class="wai-detail-body"><div class="wai-simulation-cards">' +
      renderSimulationCard(result, scenarios.unfavorable, 'Pire cas — moral 1,1', 'unfavorable') +
      renderSimulationCard(result, scenarios.favorable, 'Meilleur cas — moral 0,9', 'favorable') +
      '</div><p class="wai-simulation-note">Composition estimée uniquement depuis les pertes des combats partagés. Les deux cartes appliquent à cette même composition un moral défenseur de 1,1 puis 0,9.</p></div></div>';
    statsHiddenSiblings = [...content.children].filter(element => element !== menu && element.id !== 'menu_joueur')
      .map(element => ({ element, hidden: element.hidden }));
    statsHiddenSiblings.forEach(({ element }) => { element.hidden = true; });
    menu.insertAdjacentElement('afterend', view);
    view.querySelector('.wai-detail-close').addEventListener('click', closeStatsView);
  }

  function renderSimulation(card, result) {
    let link = card.querySelector('.waar-report-sim-link');
    if (!link) {
      link = document.createElement('a');
      link.className = 'waar-sim-link waar-report-sim-link';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      (card.querySelector('.toast-header') || card).append(link);
    }
    link.title = simulationTitle(result) + ' · Cliquer pour afficher dans WAI';
    simulationActionIcon(link, 'fas fa-crosshairs', 'Simuler');
    link.dataset.status = result.status || 'unknown';
    link.href = '#wai-simulation';
    link.target = '';
    link.rel = '';
    link.onclick = event => {
      event.preventDefault();
      runInlineSimulation(card, result);
    };
    renderNewerSpyCard(card, result);
    renderSpyIntelligence(card, result.intelligence);
    card.dataset.waarSimDone = '1';
    delete card.dataset.waarSimLoading;
  }

  function attackRowTarget(row) {
    const attackLink = row.querySelector('a[href*="/attaquer/"]');
    const targetId = number((attackLink?.getAttribute('href') || '').match(/\/attaquer\/(\d+)(?:[/?#]|$)/)?.[1]);
    const profileLink = targetId ? row.querySelector(`a[href*="/profil/${targetId}"]`) : null;
    return {
      attackLink,
      targetId,
      targetName: norm(profileLink?.textContent)
    };
  }

  function renderAttackSimulation(row, result, targetName) {
    let link = row.querySelector('.waar-attack-sim-link');
    if (!link) {
      link = document.createElement('a');
      link.className = 'waar-sim-link waar-attack-sim-link';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      const { attackLink } = attackRowTarget(row);
      (attackLink?.parentElement || row.querySelector('td') || row).append(link);
    }
    link.title = simulationTitle(result);
    simulationActionIcon(link, 'fas fa-crosshairs', 'Simuler');
    link.dataset.status = result.status || 'unknown';
    const canSimulate = Boolean(result.simulation && result.inference?.composition);
    if (canSimulate) {
      link.href = simulationLink(result, targetName);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.removeAttribute('aria-disabled');
      link.onclick = null;
    } else {
      link.removeAttribute('href');
      link.removeAttribute('target');
      link.removeAttribute('rel');
      link.setAttribute('aria-disabled', 'true');
      link.onclick = event => event.preventDefault();
    }
    row.dataset.waarAttackSimDone = '1';
    delete row.dataset.waarAttackSimLoading;
  }

  async function decorateSpyCards(force = false) {
    if (decorating) return;
    const cards = [...document.querySelectorAll('.carte-jdb[waar-type="rm"]')]
      .filter(card => force || (!card.dataset.waarSimDone && !card.dataset.waarSimLoading));
    const entries = cards.map(card => {
      const spy = parseSpy(card);
      return { card, reportId: spy?.data?.report_id, targetId: spy?.data?.cible_id };
    }).filter(entry => entry.reportId && entry.targetId);
    if (!entries.length) return;
    decorating = true;
    entries.forEach(({ card }) => { card.dataset.waarSimLoading = '1'; });
    try {
      if (!sourcePlayer) return;
      const requests = entries.map(({ targetId, reportId }) => ({
        attacker_id: sourcePlayer.id,
        target_id: targetId,
        viewed_report_id: reportId,
        weather: sourceWeather?.current || 'clear'
      }));
      const response = await requestSimulations(requests);
      for (const { card, reportId, targetId } of entries) renderSimulation(card, response.results?.[`${sourcePlayer.id}:${targetId}:${reportId}`] || {
        report_id: reportId, attacker_id: sourcePlayer.id, target_id: targetId,
        status: 'unknown', icon: '⚪', label: 'Simulation indisponible'
      });
    } catch (error) {
      console.warn('[Waar Simulator]', error);
      entries.forEach(({ card }) => { delete card.dataset.waarSimLoading; });
    } finally {
      decorating = false;
    }
  }

  async function decorateAttackPage(force = false) {
    if (decoratingAttackRows) return;
    const entries = [...document.querySelectorAll('tr')].map(row => ({ row, ...attackRowTarget(row) }))
      .filter(entry => entry.targetId && entry.attackLink)
      .filter(({ row }) => force || (!row.dataset.waarAttackSimDone && !row.dataset.waarAttackSimLoading));
    if (!entries.length || !sourcePlayer) return;
    decoratingAttackRows = true;
    entries.forEach(({ row }) => { row.dataset.waarAttackSimLoading = '1'; });
    try {
      const requests = entries.map(({ targetId }) => ({ attacker_id: sourcePlayer.id, target_id: targetId, weather: sourceWeather?.current || 'clear' }));
      const response = await requestSimulations(requests);
      for (const { row, targetId, targetName } of entries) renderAttackSimulation(
        row,
        response.results?.[`${sourcePlayer.id}:${targetId}`] || {
          attacker_id: sourcePlayer.id, target_id: targetId, target: { name: targetName },
          status: 'unknown', icon: '⚪', label: 'Simulation indisponible'
        },
        targetName
      );
    } catch (error) {
      console.warn('[Waar Simulator — Attaquer]', error);
      entries.forEach(({ row }) => { delete row.dataset.waarAttackSimLoading; });
    } finally {
      decoratingAttackRows = false;
    }
  }

  function renderContextSimulation(container, result, className) {
    let link = container.querySelector(`.${className}`);
    if (!link) {
      link = document.createElement('a');
      link.className = `waar-sim-link ${className}`;
      container.append(link);
    }
    link.dataset.status = result.status || 'unknown';
    link.href = '#wai-simulation';
    link.target = '';
    link.rel = '';
    link.title = simulationTitle(result) + ' · Cliquer pour afficher dans WAI';
    link.onclick = event => {
      event.preventDefault();
      runInlineSimulation(container, result);
    };
    return simulationActionIcon(link, 'fas fa-crosshairs', 'Simuler');
  }

  function combatCardTarget(card) {
    if (!sourcePlayer) return null;
    const data = parseCombat(card, sourcePlayer)?.data;
    if (!data) return null;
    const sourceId = Number(sourcePlayer.id);
    const attackerId = Number(data.attaquant_id);
    const defenderId = Number(data.defenseur_id);
    const targetId = attackerId === sourceId ? defenderId : attackerId;
    if (!Number.isSafeInteger(targetId) || targetId <= 0 || targetId === sourceId) return null;
    return {
      targetId,
      targetName: attackerId === sourceId ? data.defenseur : data.attaquant
    };
  }

  function renderCombatSimulation(card, result) {
    renderContextSimulation(card.querySelector('.toast-header') || card, result, 'waar-combat-sim-link');
    card.dataset.waarCombatSimDone = '1';
    delete card.dataset.waarCombatSimLoading;
  }

  async function decorateCombatCards(force = false) {
    if (decoratingCombatCards || !sourcePlayer) return;
    const entries = [...document.querySelectorAll('.carte-jdb[waar-type="rc"]')]
      .filter(card => force || (!card.dataset.waarCombatSimDone && !card.dataset.waarCombatSimLoading))
      .map(card => ({ card, ...combatCardTarget(card) }))
      .filter(entry => entry.targetId);
    if (!entries.length) return;
    decoratingCombatCards = true;
    entries.forEach(({ card }) => { card.dataset.waarCombatSimLoading = '1'; });
    try {
      const requests = entries.map(({ targetId }) => ({
        attacker_id: sourcePlayer.id,
        target_id: targetId,
        weather: sourceWeather?.current || 'clear'
      }));
      const response = await requestSimulations(requests);
      for (const { card, targetId, targetName } of entries) {
        renderCombatSimulation(card, response.results?.[`${sourcePlayer.id}:${targetId}`] || {
          attacker_id: sourcePlayer.id,
          target_id: targetId,
          target: { id: targetId, name: targetName },
          status: 'unknown',
          icon: '⚪',
          label: 'Simulation indisponible'
        });
      }
    } catch (error) {
      console.warn('[Waar Simulator — Rapports de combat]', error);
      entries.forEach(({ card }) => { delete card.dataset.waarCombatSimLoading; });
    } finally {
      decoratingCombatCards = false;
    }
  }

  function profileSimulationTarget() {
    const targetId = profileId(location.pathname);
    if (!targetId || !sourcePlayer || Number(targetId) === Number(sourcePlayer.id)) return null;
    const profileLink = document.querySelector(`a[href*="/profil/${targetId}"]`);
    const heading = document.querySelector('#contenu_connecte h1, #contenu_connecte h2, main h1, main h2, .cadre_waar h1, .cadre_waar h2');
    const headingName = norm(heading?.textContent).replace(/^profil(?:\s+de)?\s*/i, '');
    const targetName = norm(profileLink?.textContent) || headingName || `Joueur ${targetId}`;
    const attackLink = document.querySelector(`a[href*="/attaquer/${targetId}"]`);
    const container = attackLink?.parentElement || heading;
    return container ? { targetId, targetName, container } : null;
  }

  async function decorateProfilePage(force = false) {
    if (decoratingProfile || !sourcePlayer) return;
    const target = profileSimulationTarget();
    if (!target) return;
    const { targetId, targetName, container } = target;
    if (!force && (container.dataset.waarProfileSimDone || container.dataset.waarProfileSimLoading)) return;
    decoratingProfile = true;
    container.dataset.waarProfileSimLoading = '1';
    try {
      const response = await requestSimulations([{
        attacker_id: sourcePlayer.id,
        target_id: targetId,
        weather: sourceWeather?.current || 'clear'
      }]);
      const result = response.results?.[`${sourcePlayer.id}:${targetId}`] || {
        attacker_id: sourcePlayer.id,
        target_id: targetId,
        target: { id: targetId, name: targetName },
        status: 'unknown',
        icon: '⚪',
        label: 'Simulation indisponible'
      };
      renderContextSimulation(container, result, 'waar-profile-sim-link');
      container.dataset.waarProfileSimDone = '1';
      delete container.dataset.waarProfileSimLoading;
    } catch (error) {
      console.warn('[Waar Simulator — Profil]', error);
      delete container.dataset.waarProfileSimLoading;
    } finally {
      decoratingProfile = false;
    }
  }

  function scheduleDecoration() {
    if (!sessionIdentityValid()) return;
    window.clearTimeout(decorateTimer);
    decorateTimer = window.setTimeout(async () => {
      if (!sessionIdentityValid()) return;
      installStatsNavigation();
      await installWaiPanel();
      await decorateReportAcks();
      await decorateSpyCards(false);
      await decorateAttackPage(false);
      await decorateCombatCards(false);
      await decorateProfilePage(false);
      renderArmyComposition();
    }, 120);
  }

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

  function waiPanel() {
    return document.querySelector('#wai-panel');
  }

  function renderWaiPanel(model = waiStatus || {}) {
    const panel = waiPanel();
    if (!panel) return;
    const connection = model.connection?.status || 'connecting';
    const connectionLabels = {
      connecting: 'Connexion…', syncing: 'Synchronisation…', ok: 'Connecté', configuring: 'Configuration', configuration_error: 'Configuration interrompue',
      unavailable: 'Indisponible', auth_required: 'Accès refusé', update_required: 'Mise à jour requise'
    };
    const badge = panel.querySelector('.wai-connection');
    badge.className = `wai-connection wai-connection-${connection}`;
    badge.replaceChildren();
    const dot = document.createElement('i');
    dot.className = ['syncing', 'configuring'].includes(connection) ? 'fas fa-circle-notch fa-spin' : 'fas fa-circle';
    badge.append(dot, document.createTextNode(connectionLabels[connection] || connection));

    const player = model.currentPlayer || {};
    const apiUnavailable = connection === 'unavailable';
    const onboarding = ['configuring', 'configuration_error', 'auth_required', 'update_required'].includes(connection);
    panel.querySelector('.wai-onboarding-actions').hidden = !['configuration_error', 'auth_required'].includes(connection);
    panel.classList.toggle('wai-onboarding', onboarding);
    panel.classList.toggle('wai-configuring', connection === 'configuring');
    const notice = panel.querySelector('.wai-onboarding-message');
    notice.textContent = connection === 'configuring' ? '' : model.connection?.message || '';
    notice.hidden = !onboarding || connection === 'configuring';
    const heldNotice = panel.querySelector('.wai-held-queue');
    heldNotice.hidden = !heldQueueCount;
    heldNotice.textContent = heldQueueCount ? `${heldQueueCount} contribution(s) conservée(s). ${legacyQueueCount ? `${legacyQueueCount} ancienne(s) contribution(s) attendent une confirmation après mise à jour.` : 'Le contexte de collecte doit être vérifié par l’administrateur.'}` : '';
    panel.querySelector('.wai-recover-queue').hidden = !legacyQueueCount || accessPaused;
    panel.querySelector('.wai-player-name').textContent = !sourcePlayer?.id && !player.id
      ? 'Joueur non connecté'
      : apiUnavailable
        ? 'API indisponible'
        : player.name || sourcePlayer?.name || 'Identification…';
    panel.querySelector('.wai-player-alliance').textContent = player.alliance?.name || sourceAlliance?.name || 'Sans alliance';

    const knowledge = player.knowledge || {};
    const list = panel.querySelector('.wai-knowledge-list');
    list.replaceChildren();
    const knowledgeKeys = ['identity', 'alliance', 'army'];
    const knowledgeComplete = knowledgeKeys.every(key => knowledge[key]?.status === 'fresh');
    const renderedKnowledgeKeys = knowledgeComplete ? [] : knowledgeKeys;
    if (knowledgeComplete) {
      const summary = document.createElement('div');
      summary.className = 'wai-knowledge-summary';
      const icon = document.createElement('i');
      icon.className = KNOWLEDGE_ICONS.fresh;
      summary.append(icon, document.createTextNode('Compte à jour'));
      list.append(summary);
    }
    for (const key of renderedKnowledgeKeys) {
      const item = knowledge[key] || { status: 'unknown', detail: 'Non confirmé' };
      const row = document.createElement('div');
      row.className = 'wai-knowledge-row';
      const icon = document.createElement('i');
      icon.className = KNOWLEDGE_ICONS[item.status] || KNOWLEDGE_ICONS.unknown;
      const label = document.createElement('span');
      label.className = 'wai-knowledge-label';
      label.textContent = KNOWLEDGE_LABELS[key];
      const detail = document.createElement('span');
      detail.className = 'wai-knowledge-detail';
      detail.textContent = item.detail || ({ fresh: 'À jour', aging: 'Ancienne', stale: 'À actualiser', unknown: 'Inconnue' }[item.status] || item.status);
      if (item.reasonLabel) row.title = item.reasonLabel;
      row.append(icon, label, detail);
      list.append(row);
    }

    const actionSlot = panel.querySelector('.wai-action-slot');
    actionSlot.replaceChildren();
    const action = player.action || Object.values(knowledge).find(item => item?.action)?.action;
    if (action?.path) {
      try {
        const href = new URL(action.path, location.origin);
        if (href.origin === location.origin) {
          const link = document.createElement('a');
          link.className = 'btn btn-sm btn-primary wai-action';
          link.href = href.href;
          const icon = document.createElement('i');
          icon.className = action.icon || 'far fa-arrow-right';
          link.append(icon, document.createTextNode(action.label || 'Compléter WAI'));
          actionSlot.append(link);
        }
      } catch (_) { /* Une action serveur mal formée ne doit jamais casser Waar. */ }
    }

    const stats = model.stats || {};
    const playerStats = stats.player || stats;
    const allianceStats = stats.alliance || {};
    const globalStats = stats.global || {};
    panel.querySelector('.wai-spy-count').textContent = compactNumber(playerStats.spyReports);
    panel.querySelector('.wai-combat-count').textContent = compactNumber(playerStats.combatReports);
    panel.querySelector('.wai-alliance-spy-count').textContent = compactNumber(allianceStats.spyReports);
    panel.querySelector('.wai-alliance-combat-count').textContent = compactNumber(allianceStats.combatReports);
    const globalTotal = Number.isFinite(Number(stats.totalReports))
      ? Number(stats.totalReports)
      : Number(globalStats.spyReports || 0) + Number(globalStats.combatReports || 0);
    panel.querySelector('.wai-global-report-count').textContent = compactNumber(globalTotal);
    panel.querySelector('.wai-global-stats').title = `Base WAI : ${compactNumber(globalStats.spyReports)} espionnages · ${compactNumber(globalStats.combatReports)} combats`;
    renderPanelSimulation(model.simulation || lastSimulation);
    renderEvolution(panel, model.evolution || {});
    panel.querySelector('.wai-client-version').textContent = model.client?.currentVersion || CLIENT_VERSION;
    panel.querySelector('.wai-api-version').textContent = model.connection?.serverVersion ? `API v${model.connection.serverVersion}` : 'API —';
    const last = panel.querySelector('.wai-last-sync');
    last.textContent = connection === 'ok' && waiLastSuccessAt
      ? `Synchronisé ${intelligenceDate(waiLastSuccessAt)}`
      : connection === 'configuring' ? '' : model.connection?.message || (connection === 'connecting' ? 'Premier contact avec WAI' : 'Données conservées localement');
  }

  async function installWaiPanel() {
    if (waiPanel()) return;
    const panel = document.createElement('aside');
    panel.id = 'wai-panel';
    panel.className = 'wai-panel';
    panel.setAttribute('aria-label', 'État de Waar Alliance Intelligence');
    panel.innerHTML = `
      <div class="toast-header wai-panel-header">
        <span class="wai-brand"><i class="fas fa-project-diagram"></i><strong>WAI</strong></span>
        <span class="wai-connection wai-connection-connecting"></span>
        <button class="wai-collapse" type="button" title="Replier WAI" aria-label="Replier WAI"><i class="far fa-chevron-right"></i></button>
      </div>
      <div class="toast-body wai-panel-body">
        <div class="wai-onboarding-message" role="status" hidden></div>
        <div class="wai-onboarding-actions" hidden>
          <button type="button" class="btn btn-sm btn-primary wai-resume-activation">Reprendre l’activation par MP</button>
          <button type="button" class="btn btn-sm btn-link wai-import-credential">Importer un accès fourni par l’administrateur</button>
        </div>
        <div class="wai-held-queue" role="status" hidden></div>
        <button type="button" class="btn btn-sm btn-outline-primary wai-recover-queue" hidden>Reprendre les anciennes contributions</button>
        <section class="wai-player"><strong class="wai-player-name">Compte Waar</strong><span class="wai-player-alliance">—</span></section>
        <div class="wai-section-title">Connaissance du compte</div>
        <div class="wai-knowledge-list"></div>
        <div class="wai-action-slot"></div>
        <section class="wai-simulation" hidden>
          <div class="wai-section-title">Simulation du combat</div>
          <div class="wai-simulation-summary">—</div>
          <button type="button" class="btn btn-sm btn-primary wai-action wai-simulation-details">Voir les détails</button>
        </section>
        <div class="wai-stats" title="Rapports stockés par WAI">
          <span><i class="far fa-user-secret"></i><strong class="wai-spy-count">—</strong> espionnages</span>
          <span><i class="far fa-swords"></i><strong class="wai-combat-count">—</strong> combats</span>
        </div>
        <div class="wai-scope-stat wai-alliance-stats">Alliance · <strong class="wai-alliance-spy-count">—</strong> espio · <strong class="wai-alliance-combat-count">—</strong> combats</div>
        <div class="wai-scope-stat wai-global-stats"><strong class="wai-global-report-count">—</strong> rapports au total dans WAI</div>
        <details class="wai-evolution">
          <summary><i class="far fa-chart-line"></i> Évolution du compte</summary>
          <div class="wai-chart wai-chart-army" role="button" tabindex="0" data-focus="army" title="Ouvrir l’historique détaillé"></div>
          <div class="wai-chart wai-chart-mining" role="button" tabindex="0" data-focus="mining" title="Ouvrir l’historique détaillé"></div>
          <div class="wai-chart wai-chart-combats" role="button" tabindex="0" data-focus="combats" title="Ouvrir les combats détaillés"></div>
        </details>
      </div>
      <div class="wai-panel-footer">
        <span class="wai-last-sync">Premier contact avec WAI</span>
        <span><span class="wai-client-version">${CLIENT_VERSION}</span> · <span class="wai-api-version">API —</span></span>
      </div>`;
    document.body.append(panel);
    panel.querySelector('.wai-resume-activation').addEventListener('click', () => activateWai());
    panel.querySelector('.wai-import-credential').addEventListener('click', configureWaiAccess);
    const collapsed = Boolean(await GM.getValue(PANEL_COLLAPSED_KEY, false));
    const evolutionExpanded = Boolean(await GM.getValue(EVOLUTION_EXPANDED_KEY, false));
    panel.classList.toggle('wai-panel-collapsed', collapsed);
    const evolution = panel.querySelector('.wai-evolution');
    evolution.open = evolutionExpanded;
    evolution.addEventListener('toggle', async () => {
      await GM.setValue(EVOLUTION_EXPANDED_KEY, evolution.open);
    });
    const toggle = panel.querySelector('.wai-collapse');
    const syncToggle = () => {
      const isCollapsed = panel.classList.contains('wai-panel-collapsed');
      toggle.title = isCollapsed ? 'Déplier WAI' : 'Replier WAI';
      toggle.setAttribute('aria-label', toggle.title);
      toggle.querySelector('i').className = `far ${isCollapsed ? 'fa-chevron-left' : 'fa-chevron-right'}`;
    };
    syncToggle();
    toggle.addEventListener('click', async () => {
      panel.classList.toggle('wai-panel-collapsed');
      syncToggle();
      await GM.setValue(PANEL_COLLAPSED_KEY, panel.classList.contains('wai-panel-collapsed'));
    });
    panel.querySelectorAll('.wai-chart').forEach(chart => {
      const open = () => openStatsView();
      chart.addEventListener('click', open);
      chart.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          open();
        }
      });
    });
    const recover = panel.querySelector('.wai-recover-queue');
    recover.addEventListener('click', async () => {
      recover.disabled = true;
      try {
        const player = accountFrom(document), alliance = sourceAlliance;
        if (!player || !alliance) throw new Error('Attendez la reconnexion WAI.');
        if (await recoverLegacyQueue(player, alliance)) {
          await flush(player, alliance);
          await refreshWaiStatus();
        }
      } catch (error) {
        window.alert(`${error?.message || 'Envoi indisponible.'} Les contributions restent conservées localement ; WAI réessaiera l’envoi.`);
      } finally {
        recover.disabled = false;
        renderWaiPanel();
      }
    });
    renderWaiPanel(waiStatus || { connection: { status: 'connecting' } });
  }

  async function refreshWaiStatus() {
    if (!waiPanel()) return;
    if (accessPaused) return;
    waiStatus = { ...(waiStatus || {}), connection: { ...(waiStatus?.connection || {}), status: 'syncing' } };
    renderWaiPanel(waiStatus);
    const observedAt = now();
    try {
      const response = await requestWaiStatus({
        schema_version: 1,
        action: 'status',
        client: { version: CLIENT_VERSION },
        source_player: sourcePlayer,
        source_alliance: sourceAlliance,
        observations: {
          identity: sourcePlayer ? { observed_at: observedAt } : null,
          alliance: sourcePlayer && sourceAlliance ? { observed_at: observedAt } : null,
          army: sourcePlayer && sourceArmy ? { observed_at: observedAt, fingerprint: simpleHash(sourceArmy) } : null
        }
      });
      if (!response?.ok) throw new Error(response?.error || 'Réponse de statut WAI invalide');
      if (accessPaused || accountFrom(document)?.id !== sourcePlayer?.id) return;
      waiLastSuccessAt = now();
      waiStatus = response;
      renderWaiPanel(waiStatus);
    } catch (error) {
      const status = error?.code === 'auth' ? 'auth_required' : 'unavailable';
      if (accessPaused) return;
      if (status === 'auth_required') lastSimulation = null;
      waiStatus = { connection: { status, message: error instanceof Error ? error.message : 'Serveur WAI indisponible' } };
      renderWaiPanel(waiStatus);
    }
  }

  function installSimulationStyles() {
    const style = document.createElement('style');
    style.textContent = `
      .waar-sim-link {
        display:inline-flex!important; align-items:center; justify-content:center;
        width:auto!important; min-width:0!important; margin-left:.35rem!important; padding:0!important;
        border:0!important; border-radius:0!important; background:transparent!important;
        color:var(--principale)!important; font-size:inherit!important; font-weight:400!important;
        line-height:1!important; text-decoration:none!important; opacity:.72;
        cursor:pointer; transition:opacity var(--ease,150ms ease);
      }
      .waar-sim-link:hover { background:transparent!important; opacity:1; }
      .waar-sim-link[data-status="unknown"] { opacity:.52; }
      .waar-sim-link > i { font-size:.75rem; line-height:1; }
      .waar-attack-sim-link { vertical-align:middle; }
      .waar-profile-sim-link { margin-left:.4rem!important; }
      .wai-report-status { display:inline-flex; align-items:center; gap:.3rem; margin-left:.35rem; white-space:nowrap; }
      .wai-report-status i { font-size:.75rem; line-height:1; cursor:help; opacity:.72; transition:opacity var(--ease, 150ms ease); }
      .wai-report-status i:hover { opacity:1; }
      .wai-ingested { color:var(--vert); }
      .wai-newer-personal { color:var(--principale); }
      .wai-newer-community { color:var(--bleu); }
      .wai-army-known { color:var(--text); }
      .wai-army-inferred { color:var(--text-muted); }
      .wai-army-composition { margin-top:1rem; margin-bottom:1rem; }
      .wai-army-composition-card { padding:1rem; color:var(--text); background:var(--surface); border:1px solid var(--border-color);
        border-radius:var(--radius-lg); box-shadow:var(--shadow-sm); }
      .wai-army-composition-card h3 { margin:0 0 .8rem; color:var(--text); font-size:1rem; font-weight:700; }
      .wai-army-composition-body { display:grid; grid-template-columns:minmax(0,2fr) minmax(180px,1fr); align-items:center; gap:1rem; }
      .wai-army-composition-chart { position:relative; width:100%; height:260px; min-width:0; }
      .wai-army-composition-chart canvas { display:block; width:100%!important; height:100%!important; }
      .wai-army-composition-total { position:absolute; inset:50% auto auto 50%; display:flex; flex-direction:column; align-items:center;
        transform:translate(-50%,-50%); color:var(--text); line-height:1; pointer-events:none; }
      .wai-army-composition-total strong { font-size:1.35rem; font-weight:700; }
      .wai-army-composition-total span { margin-top:.25rem; color:var(--text-muted); font-size:.72rem; }
      .wai-army-composition-legend { display:grid; gap:.42rem; margin:0; padding:0; list-style:none; }
      .wai-army-composition-legend li { min-height:30px; padding:.38rem .45rem; border-radius:var(--radius-sm); background:var(--surface-muted); font-size:.78rem; }
      .wai-army-composition-legend-row { display:grid; grid-template-columns:12px minmax(0,1fr) auto 52px; align-items:center; gap:.5rem; }
      .wai-army-composition-swatch { width:10px; height:10px; border-radius:50%; }
      .wai-army-composition-legend strong { color:var(--text); font-size:.82rem; text-align:right; }
      .wai-army-composition-legend small { color:var(--text-muted); font-size:.7rem; text-align:right; }
      .wai-army-composition-advice { margin:.32rem 0 0 1.25rem; color:var(--text-muted); font-size:.66rem; line-height:1.35; }
      @media (max-width:575.98px) {
        .wai-army-composition-body { grid-template-columns:1fr; }
        .wai-army-composition-chart { height:240px; }
      }
      .wai-panel { position:fixed; top:7.5rem; right:1rem; z-index:1040; width:278px; max-width:none; margin:0; color:var(--text);
        background:var(--surface); border:1px solid var(--border-color); border-radius:var(--radius-lg);
        box-shadow:var(--shadow-sm); overflow:hidden; opacity:1; transition:width var(--ease), transform var(--ease); }
      .wai-panel-header { min-height:34px; padding:.3rem .6rem; display:flex; align-items:center; gap:.4rem;
        color:var(--text); border:0; border-bottom:1px solid var(--border-color); background:var(--surface-muted); font-size:.8rem; }
      .wai-brand { display:inline-flex; align-items:center; gap:.38rem; font-size:.82rem; letter-spacing:0; }
      .wai-brand i { color:var(--principale); }
      .wai-connection { margin-left:auto; display:inline-flex; align-items:center; gap:.3rem; padding:.2rem .48rem;
        border-radius:999px; color:var(--text-muted); background:var(--surface); border:1px solid var(--border-color);
        font-size:.67rem; font-weight:600; white-space:nowrap; }
      .wai-connection i { font-size:.45rem; }
      .wai-connection-ok i { color:var(--vert); }
      .wai-connection-syncing i,.wai-connection-connecting i { color:var(--principale); }
      .wai-connection-unavailable i,.wai-connection-auth_required i,.wai-connection-update_required i { color:var(--rouge); }
      .wai-collapse { display:inline-flex; align-items:center; justify-content:center; width:25px; height:25px; padding:0;
        color:var(--text-muted); background:transparent; border:0; border-radius:var(--radius-sm); cursor:pointer; opacity:.55; }
      .wai-collapse:hover { color:var(--text); background:var(--surface); opacity:1; }
      .wai-panel-body { padding:.55rem .6rem; font-size:.8rem; line-height:1.4; }
      .wai-onboarding .wai-panel-body > :not(.wai-onboarding-message):not(.wai-onboarding-actions) { display:none; }
      .wai-onboarding .wai-last-sync { display:none; }
      .wai-configuring .wai-panel-body,.wai-configuring .wai-panel-footer { display:none; }
      .wai-onboarding-message { white-space:pre-wrap; overflow-wrap:anywhere; }
      .wai-onboarding-actions button { width:100%; margin-top:.5rem; white-space:normal; font-size:.75rem; }
      .wai-held-queue { font-size:.72rem; color:var(--text-muted); overflow-wrap:anywhere; }
      .wai-module-root { margin-top:.62rem; padding-top:.62rem; border-top:1px solid var(--border-color); }
      .wai-player { display:flex; flex-direction:column; padding:0 0 .62rem; border-bottom:1px solid var(--border-color); }
      .wai-player-name { color:var(--principale); font-size:.93rem; line-height:1.25; }
      .wai-player-alliance { margin-top:.1rem; color:var(--text-muted); font-size:.72rem; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .wai-section-title { margin:.62rem 0 .36rem; color:var(--text-muted); font-size:.64rem; font-weight:700;
        letter-spacing:.055em; text-transform:uppercase; }
      .wai-knowledge-list { display:flex; flex-direction:column; gap:.12rem; }
      .wai-knowledge-summary { display:flex; align-items:center; gap:.42rem; min-height:24px; color:var(--text); font-size:.78rem; font-weight:600; }
      .wai-knowledge-summary > i { color:var(--vert); font-size:.76rem; }
      .wai-knowledge-row { display:grid; grid-template-columns:16px 1fr auto; align-items:center; min-height:24px; gap:.38rem; font-size:.78rem; }
      .wai-knowledge-row > i { text-align:center; font-size:.76rem; }
      .wai-knowledge-label { font-weight:600; }
      .wai-knowledge-detail { color:var(--text-muted); font-size:.7rem; text-align:right; }
      .wai-knowledge-fresh { color:var(--vert); }
      .wai-knowledge-aging { color:var(--jaune); }
      .wai-knowledge-stale { color:var(--rouge); }
      .wai-knowledge-unknown { color:var(--text-muted); opacity:.65; }
      .wai-action-slot:not(:empty) { padding-top:.62rem; }
      .wai-action { display:flex; align-items:center; justify-content:center; gap:.38rem; width:100%; font-size:.74rem; }
      .wai-simulation { margin-top:.68rem; padding-top:.58rem; border-top:1px solid var(--border-color); }
      .wai-simulation-summary { margin:.1rem 0 .45rem; color:var(--text); font-size:.72rem; line-height:1.35; }
      .wai-simulation-details { min-height:26px; }
      .wai-simulation-cards { display:grid; grid-template-columns:1fr 1fr; gap:.8rem; }
      .wai-combat-card { min-width:0; overflow:hidden; border:1px solid var(--border-color); border-radius:var(--radius-md); background:var(--surface); }
      .wai-combat-card-unfavorable { border-top:3px solid var(--rouge); }
      .wai-combat-card-favorable { border-top:3px solid var(--vert); }
      .wai-combat-card-header { display:flex; align-items:center; justify-content:space-between; gap:.45rem; padding:.55rem .65rem .25rem; font-size:.78rem; }
      .wai-combat-card-unfavorable .wai-combat-card-header strong { color:var(--rouge); }
      .wai-combat-card-favorable .wai-combat-card-header strong { color:var(--vert); }
      .wai-combat-card-header span { color:var(--text-muted); font-size:.66rem; text-align:right; }
      .wai-combat-card-meta { padding:0 .65rem .5rem; color:var(--text-muted); font-size:.65rem; }
      .wai-combat-sides { display:grid; grid-template-columns:minmax(0,1fr) auto minmax(0,1fr); gap:.35rem; align-items:start; padding:.55rem .65rem; border-top:1px solid var(--border-color); border-bottom:1px solid var(--border-color); }
      .wai-combat-side h4 { margin:0 0 .4rem; overflow:hidden; color:var(--text); font-size:.72rem; text-overflow:ellipsis; white-space:nowrap; }
      .wai-combat-side h4 i { color:var(--principale); }
      .wai-combat-score { display:flex; flex-direction:column; margin-bottom:.42rem; }
      .wai-combat-score span { color:var(--text-muted); font-size:.6rem; }
      .wai-combat-score strong { color:var(--text); font-size:.85rem; }
      .wai-unit-list { display:grid; gap:.18rem; }
      .wai-unit-row { display:grid; grid-template-columns:15px minmax(0,1fr) auto auto; align-items:center; gap:.22rem; font-size:.64rem; }
      .wai-unit-row > i { color:var(--text-muted); text-align:center; }
      .wai-unit-label { overflow:hidden; color:var(--text-muted); text-overflow:ellipsis; white-space:nowrap; }
      .wai-unit-label small { color:var(--jaune); font-size:.55rem; }
      .wai-unit-row strong { color:var(--text); font-size:.68rem; }
      .wai-unit-row em { color:var(--rouge); font-size:.6rem; font-style:normal; }
      .wai-combat-ratio { display:flex; flex-direction:column; align-items:center; justify-content:center; min-width:36px; padding-top:2.2rem; }
      .wai-combat-ratio strong { color:var(--principale); font-size:.78rem; }
      .wai-combat-ratio span { color:var(--text-muted); font-size:.56rem; }
      .wai-combat-losses { display:flex; flex-wrap:wrap; gap:.35rem .7rem; padding:.5rem .65rem; color:var(--text-muted); font-size:.62rem; }
      .wai-combat-losses strong { color:var(--text); }
      .wai-collaborative-report-icon { margin-left:.35rem; color:var(--principale); }
      .wai-collaborative-report-note { margin-top:.35rem; font-size:.68rem; }
      .wai-obsolete-toggle { padding:0; border:0; color:var(--text-muted); background:transparent; font:inherit; font-size:.65rem; cursor:pointer; }
      .wai-obsolete-toggle:hover { color:var(--text); text-decoration:underline; }
      .wai-simulation-note { margin:.9rem 0 0; color:var(--text-muted); font-size:.72rem; }
      @media (max-width:767.98px) { .wai-simulation-cards { grid-template-columns:1fr; } }
      .wai-stats { display:grid; grid-template-columns:1fr 1fr; gap:.38rem; margin-top:.68rem; padding-top:.62rem; border-top:1px solid var(--border-color); }
      .wai-stats span { display:grid; grid-template-columns:15px auto; align-items:center; column-gap:.28rem; color:var(--text-muted); font-size:.63rem; line-height:1.15; }
      .wai-stats i { grid-row:1 / 3; color:var(--principale); font-size:.76rem; text-align:center; }
      .wai-stats strong { color:var(--text); font-size:.79rem; }
      .wai-scope-stat { margin-top:.18rem; color:var(--text-muted); font-size:.64rem; line-height:1.35; }
      .wai-scope-stat strong { color:inherit; font-weight:700; }
      .wai-alliance-stats { opacity:.82; }
      .wai-global-stats { opacity:.64; }
      .wai-evolution { margin-top:.58rem; padding-top:.5rem; border-top:1px solid var(--border-color); }
      .wai-evolution > summary { display:flex; align-items:center; gap:.36rem; color:var(--text-muted); font-size:.68rem; font-weight:700; cursor:pointer; list-style:none; }
      .wai-evolution > summary::-webkit-details-marker { display:none; }
      .wai-evolution > summary::after { content:'+'; margin-left:auto; color:var(--text-muted); font-size:.8rem; }
      .wai-evolution[open] > summary::after { content:'−'; }
      .wai-chart { margin-top:.5rem; }
      .wai-chart[role="button"] { border-radius:var(--radius-sm); cursor:pointer; transition:background var(--ease); }
      .wai-chart[role="button"]:hover,.wai-chart[role="button"]:focus-visible { background:color-mix(in srgb,var(--principale) 6%,transparent); outline:none; }
      .wai-chart + .wai-chart { padding-top:.42rem; border-top:1px solid color-mix(in srgb,var(--border-color) 70%,transparent); }
      .wai-chart-heading { display:flex; align-items:baseline; justify-content:space-between; gap:.4rem; margin-bottom:.18rem; font-size:.62rem; }
      .wai-chart-heading > strong { color:var(--text); font-size:.64rem; }
      .wai-chart-legend { display:flex; gap:.42rem; color:var(--text-muted); font-size:.58rem; }
      .wai-chart-legend > span::before { content:'●'; margin-right:.18rem; }
      .wai-chart-legend-offense::before { color:var(--principale); }
      .wai-chart-legend-defense::before { color:var(--bleu); }
      .wai-chart-legend-mining::before,.wai-chart-legend-wins::before { color:var(--vert); }
      .wai-chart-legend-losses::before { color:var(--rouge); }
      .wai-chart-svg { display:block; width:100%; height:66px; overflow:visible; }
      .wai-chart-axis { stroke:var(--border-color); stroke-width:1; }
      .wai-chart-line { fill:none; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; vector-effect:non-scaling-stroke; }
      .wai-chart-line-offense { stroke:var(--principale); }
      .wai-chart-line-defense { stroke:var(--bleu); }
      .wai-chart-line-mining,.wai-chart-line-wins { stroke:var(--vert); }
      .wai-chart-line-losses { stroke:var(--rouge); }
      .wai-combat-win { fill:var(--vert); }
      .wai-combat-loss { fill:var(--rouge); }
      .wai-chart-hit { fill:transparent; pointer-events:all; }
      .wai-chart-zero { stroke:color-mix(in srgb,var(--text-muted) 60%,transparent); }
      .wai-chart-empty { padding:.45rem 0; color:var(--text-muted); font-size:.6rem; font-style:italic; }
      .wai-stats-view { padding:0 .75rem .9rem; }
      .wai-stats-failure { color:var(--text); padding:.8rem; border:1px solid var(--border-color);
        border-radius:var(--radius-md); background:var(--surface); }
      .wai-stats-view > button { margin:.3rem .5rem .3rem 0; min-height:32px; padding:.25rem .65rem;
        border:1px solid var(--border-color); border-radius:var(--radius-sm); background:var(--surface); color:var(--text); cursor:pointer; }
      .wai-panel-footer { display:flex; flex-direction:column; gap:.12rem; padding:.42rem .78rem; color:var(--text-muted);
        background:var(--surface-muted); border-top:1px solid var(--border-color); font-size:.59rem; line-height:1.25; }
      .wai-panel-footer > span:last-child { opacity:.82; }
      .wai-panel-collapsed { width:46px; }
      .wai-panel-collapsed .wai-panel-body,.wai-panel-collapsed .wai-panel-footer,
      .wai-panel-collapsed .wai-brand strong,.wai-panel-collapsed .wai-connection { display:none; }
      .wai-panel-collapsed .wai-panel-header { justify-content:center; padding:.55rem .35rem; gap:.15rem; }
      .wai-panel-collapsed .wai-brand { font-size:.92rem; }
      .wai-panel-collapsed .wai-collapse { width:18px; }
      @media (max-width:1599.98px) { .wai-panel { top:auto; bottom:1rem; } }
      @media (max-width:767.98px) {
        .wai-panel { right:.5rem; bottom:.5rem; width:min(278px,calc(100vw - 1rem)); }
        .wai-panel.wai-panel-collapsed { width:46px; }
      }
    `;
    document.head.append(style);
  }

  let activeWaiModule = null;
  let pendingWaiModule = null;
  let moduleDiscoveryGeneration = 0;
  let moduleRefreshTimer = null;

  function deactivateWaiModules() {
    moduleDiscoveryGeneration++;
    pendingWaiModule?.controller.abort();
    pendingWaiModule?.root?.remove();
    pendingWaiModule = null;
    if (!activeWaiModule) return;
    activeWaiModule.controller.abort();
    try { activeWaiModule.cleanup?.(); } catch (_) { console.warn('[WAI modules] Nettoyage incomplet'); }
    activeWaiModule.root.remove();
    activeWaiModule = null;
  }

  // Only paths constructed here may carry a credential. Discovery never supplies a URL.
  function moduleRequest(path, token, signal, options = {}) {
    return new Promise((resolve, reject) => {
      const expected = new URL(MODULE_DISCOVERY_API_URL + path);
      let request;
      let settled = false;
      const finish = (operation, value) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', abort);
        operation(value);
      };
      const abort = () => {
        finish(reject, new DOMException('Module annulé', 'AbortError'));
        request?.abort?.();
      };
      if (signal.aborted) { abort(); return; }
      signal.addEventListener('abort', abort, { once: true });
      const method = options.method ?? 'GET';
      const headers = { Authorization: `Bearer ${token}` };
      if (options.body !== undefined) headers['Content-Type'] = 'application/json';
      request = GM.xmlHttpRequest({
        method, url: expected.href, headers,
        ...(options.body === undefined ? {} : { data: JSON.stringify(options.body) }),
        anonymous: true, redirect: 'error', timeout: 15000,
        onload: response => {
          if (response.finalUrl !== expected.href) {
            finish(reject, new Error('Redirection de module refusée'));
          } else if (typeof response.responseText !== 'string' || response.responseText.length > 262144) {
            finish(reject, new Error('Réponse de module trop volumineuse ou invalide'));
          } else {
            finish(resolve, response);
          }
        },
        onerror: () => finish(reject, new Error('Transport de module indisponible')),
        ontimeout: () => finish(reject, new Error('Délai de module dépassé')),
        onabort: () => finish(reject, new DOMException('Module annulé', 'AbortError'))
      });
    });
  }

  function authorizedModuleDescriptor(discovery) {
    if (!discovery?.ok || discovery.schema_version !== 2
      || discovery.host_contract_version !== MODULE_HOST_CONTRACT_VERSION
      || !Array.isArray(discovery.modules) || discovery.modules.length > 1) {
      throw new Error('Contrat de découverte incompatible');
    }
    if (!discovery.modules.length) return null;
    const descriptor = discovery.modules[0];
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(descriptor?.id ?? '')
      || !/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,63}$/.test(descriptor?.version ?? '')
      || descriptor.host_contract_version !== MODULE_HOST_CONTRACT_VERSION
      || !/^[a-f0-9]{64}$/.test(descriptor?.sha256 ?? '')
      || typeof descriptor.role !== 'string' || descriptor.role.length > 64) {
      throw new Error('Descripteur de module incompatible');
    }
    return descriptor;
  }

  async function importWaiModule(source, descriptor, signal) {
    const bytes = new TextEncoder().encode(source);
    if (bytes.byteLength > 262144) throw new Error('Module trop volumineux');
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    if (hash !== descriptor.sha256) throw new Error('Intégrité du module invalide');
    if (signal.aborted) throw new DOMException('Module annulé', 'AbortError');
    const url = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
    try {
      // Native ESM only. A CSP rejection is a failure, never a reason to inject a script.
      const namespace = await import(url);
      if (signal.aborted) throw new DOMException('Module annulé', 'AbortError');
      const module = namespace.default;
      if (module?.id !== descriptor.id || module.version !== descriptor.version
        || module.hostContractVersion !== descriptor.host_contract_version || typeof module.mount !== 'function') {
        throw new Error('Exports du module incompatibles');
      }
      return module;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function refreshAuthorizedModules() {
    const player = accountFrom(document);
    if (!player?.id || player.id !== sourcePlayer?.id) { deactivateWaiModules(); return; }
    const generation = ++moduleDiscoveryGeneration;
    pendingWaiModule?.controller.abort();
    pendingWaiModule?.root?.remove();
    const pending = { controller: new AbortController(), root: null };
    pendingWaiModule = pending;
    const { signal } = pending.controller;
    const current = () => !signal.aborted && generation === moduleDiscoveryGeneration
      && accountFrom(document)?.id === player.id;
    try {
      const token = await credentialToken();
      if (!current()) return;
      const response = await moduleRequest('', token, signal);
      if (response.status !== 200) throw new Error(`Module indisponible : HTTP ${response.status}`);
      if (!current()) return;
      const descriptor = authorizedModuleDescriptor(JSON.parse(response.responseText));
      if (!descriptor) { deactivateWaiModules(); return; }
      if (activeWaiModule?.id === descriptor.id && activeWaiModule.version === descriptor.version
        && activeWaiModule.sha256 === descriptor.sha256 && activeWaiModule.role === descriptor.role
        && activeWaiModule.playerId === player.id) return;
      if (activeWaiModule) {
        activeWaiModule.controller.abort();
        try { activeWaiModule.cleanup?.(); } finally { activeWaiModule.root.remove(); activeWaiModule = null; }
      }
      const code = await moduleRequest(`/${descriptor.id}/${descriptor.version}/code`, token, signal);
      if (code.status !== 200) throw new Error(`Module indisponible : HTTP ${code.status}`);
      if (!current()) return;
      if (!/^content-type:\s*(?:text|application)\/javascript(?:\s*;[^\r\n]*)?\s*$/im.test(code.responseHeaders ?? '')) {
        throw new Error('Type de module invalide');
      }
      const module = await importWaiModule(code.responseText, descriptor, signal);
      if (!current()) return;
      const panelBody = document.querySelector('#wai-panel .wai-panel-body');
      if (!panelBody) throw new Error('Surface WAI indisponible');
      const root = document.createElement('div');
      pending.root = root;
      root.className = 'wai-module-root';
      root.dataset.waiModule = descriptor.id;
      panelBody.append(root);
      const cleanup = await module.mount(Object.freeze({
        contractVersion: MODULE_HOST_CONTRACT_VERSION, root, signal,
        playerId: player.id, role: descriptor.role,
        getProof: async () => {
          const response = await moduleRequest(`/${descriptor.id}/proof`, token, signal);
          if (response.status !== 200) throw new Error(`Preuve indisponible : HTTP ${response.status}`);
          const proof = JSON.parse(response.responseText);
          if (!proof?.ok || proof.module !== descriptor.id || proof.module_version !== descriptor.version
            || proof.host_contract_version !== MODULE_HOST_CONTRACT_VERSION
            || proof.player_id !== player.id || proof.role !== descriptor.role) throw new Error('Preuve de module incompatible');
          return Object.freeze({ playerId: proof.player_id, role: proof.role });
        },
        request: async (operation, options = {}) => {
          if (!/^[a-z][a-z0-9-]{0,31}$/.test(operation)
            || !options || typeof options !== 'object' || !['GET', 'POST'].includes(options.method ?? 'GET')) {
            throw new Error('Requête de module invalide');
          }
          const query = new URLSearchParams();
          for (const [key, value] of Object.entries(options.query ?? {})) {
            if (!/^[a-z][a-z0-9_]{0,31}$/.test(key) || !['string', 'number', 'boolean'].includes(typeof value)) {
              throw new Error('Paramètre de module invalide');
            }
            query.set(key, String(value));
          }
          const suffix = query.size ? `?${query}` : '';
          const response = await moduleRequest(`/${descriptor.id}/api/${operation}${suffix}`, token, signal,
            { method: options.method ?? 'GET', body: options.body });
          let payload;
          try { payload = JSON.parse(response.responseText); } catch { throw new Error('Réponse de module invalide'); }
          if (response.status < 200 || response.status >= 300 || !payload?.ok) {
            const error = new Error(payload?.error?.message ?? `Module indisponible : HTTP ${response.status}`);
            error.code = payload?.error?.code ?? 'module_error'; error.status = response.status; error.payload = payload;
            throw error;
          }
          return payload;
        }
      }));
      if (!current()) { pending.controller.abort(); cleanup?.(); root.remove(); return; }
      activeWaiModule = { ...descriptor, playerId: player.id, root, controller: pending.controller, cleanup };
    } catch (error) {
      pending.controller.abort();
      pending.root?.remove();
      if (generation !== moduleDiscoveryGeneration || error?.name === 'AbortError') return;
      deactivateWaiModules();
      // Never log a downloaded source, credential, or raw transport response.
      console.warn('[WAI modules] Chargement refusé ou indisponible');
    } finally {
      if (pendingWaiModule === pending) pendingWaiModule = null;
    }
  }

  function startWaiModuleManager() {
    if (moduleRefreshTimer) return;
    void refreshAuthorizedModules();
    void refreshRemoteViewCatalog();
    moduleRefreshTimer = window.setInterval(() => {
      void refreshAuthorizedModules();
      void refreshRemoteViewCatalog();
      void revalidateStatsView();
    }, MODULE_DISCOVERY_REFRESH_MS);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        void refreshAuthorizedModules();
        void refreshRemoteViewCatalog();
        void revalidateStatsView();
      }
    });
    window.addEventListener('pagehide', () => { deactivateWaiModules(); closeStatsView(); }, { once: true });
  }

  // Discovery advertises first-party menu modules; executable code stays lazy.
  let statsViewController = null;
  let statsViewCleanup = null;
  let statsViewDescriptor = null;
  let statsViewGeneration = 0;
  let statsHiddenSiblings = [];
  let remoteCatalogGeneration = 0;

  function closeStatsView() {
    statsViewGeneration++;
    statsViewController?.abort();
    statsViewController = null;
    try { statsViewCleanup?.(); } catch (_) { console.warn('[WAI modules] Nettoyage incomplet'); }
    statsViewCleanup = null;
    statsViewDescriptor = null;
    document.querySelector('#wai-stats-view')?.remove();
    statsHiddenSiblings.forEach(({ element, hidden }) => { element.hidden = hidden; });
    statsHiddenSiblings = [];
    document.querySelectorAll('.wai-stats-nav-link,.wai-dynamic-nav-link')
      .forEach(link => link.classList.remove('active'));
    const nativeActive = document.querySelector('.wai-native-nav-link');
    nativeActive?.classList.add('active');
    nativeActive?.classList.remove('wai-native-nav-link');
  }

  function showStatsFailure(root, message) {
    const moduleId = root.dataset.waiModule;
    root.replaceChildren();
    const notice = document.createElement('p');
    notice.className = 'wai-stats-failure';
    notice.setAttribute('role', 'alert');
    notice.textContent = message;
    const retry = document.createElement('button');
    retry.type = 'button'; retry.textContent = 'Réessayer';
    retry.addEventListener('click', () => { closeStatsView(); void openRemoteView(moduleId); });
    const back = document.createElement('button');
    back.type = 'button'; back.textContent = 'Retour'; back.addEventListener('click', closeStatsView);
    root.append(notice, retry, back);
  }

  function viewDescriptors(discovery) {
    if (!discovery?.ok || discovery.schema_version !== 3 || discovery.host_contract_version !== 3
      || !Array.isArray(discovery.modules) || discovery.modules.length > 8
      || new Set(discovery.modules.map(item => item?.id)).size !== discovery.modules.length) {
      throw new Error('Catalogue de modules incompatible');
    }
    const views = discovery.modules.filter(item => item?.surface === 'menu');
    for (const descriptor of views) {
      if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(descriptor.id ?? '')
        || !/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,63}$/.test(descriptor.version ?? '')
        || descriptor.host_contract_version !== 3
        || !/^[a-f0-9]{64}$/.test(descriptor.sha256 ?? '')
        || typeof descriptor.role !== 'string' || descriptor.role.length > 64
        || typeof descriptor.label !== 'string' || !descriptor.label.trim()
        || descriptor.label.length > 32) throw new Error('Descripteur de vue incompatible');
    }
    return views;
  }

  async function requestViewDescriptors(token, signal) {
    const response = await moduleRequest('?schema=3', token, signal);
    if (response.status !== 200) throw new Error(`Catalogue de modules : HTTP ${response.status}`);
    return viewDescriptors(JSON.parse(response.responseText));
  }

  function showRemoteViewNavigation(descriptors) {
    const menu = document.querySelector('#menu_principal');
    if (!menu) return;
    menu.querySelectorAll('.wai-dynamic-nav-item').forEach(item => item.remove());
    for (const descriptor of descriptors) {
      if (descriptor.id === 'wai-stats') continue; // The original Stats entry also opens from panel charts.
      const item = document.createElement('li');
      item.className = 'nav-item dropdown wai-dynamic-nav-item';
      const link = document.createElement('a');
      link.className = 'nav-link wai-dynamic-nav-link';
      link.href = `#${descriptor.id}`;
      link.dataset.waiModuleId = descriptor.id;
      link.textContent = descriptor.label;
      if (document.querySelector('#wai-stats-view')?.dataset.waiModule === descriptor.id) link.classList.add('active');
      link.addEventListener('click', event => { event.preventDefault(); void openRemoteView(descriptor.id); });
      item.append(link); menu.append(item);
    }
  }

  async function refreshRemoteViewCatalog() {
    if (!sessionIdentityValid()) return;
    const generation = ++remoteCatalogGeneration;
    const controller = new AbortController();
    try {
      const token = await credentialToken();
      const descriptors = await requestViewDescriptors(token, controller.signal);
      if (generation === remoteCatalogGeneration && accountFrom(document)?.id === sourcePlayer?.id) {
        showRemoteViewNavigation(descriptors);
      }
    } catch (_) {
      // Optional navigation cannot interrupt collection or activation.
      if (generation === remoteCatalogGeneration) showRemoteViewNavigation([]);
    }
  }

  async function revalidateStatsView() {
    if (!statsViewDescriptor || !statsViewController || statsViewController.signal.aborted) return;
    const controller = statsViewController;
    try {
      if (accountFrom(document)?.id !== sourcePlayer?.id) throw new Error('Compte changé');
      const token = await credentialToken();
      const descriptor = (await requestViewDescriptors(token, controller.signal))
        .find(item => item.id === statsViewDescriptor.id);
      if (controller !== statsViewController) return;
      if (!descriptor || descriptor.sha256 !== statsViewDescriptor.sha256 || descriptor.version !== statsViewDescriptor.version) {
        throw new Error('Ce module a changé ; rouvrez la vue pour charger sa nouvelle version.');
      }
    } catch (error) {
      if (controller !== statsViewController || error?.name === 'AbortError') return;
      controller.abort();
      try { statsViewCleanup?.(); } catch (_) { console.warn('[WAI modules] Nettoyage incomplet'); }
      statsViewCleanup = null; statsViewDescriptor = null;
      const root = document.querySelector('#wai-stats-view');
      if (root) showStatsFailure(root, error?.message || 'Statistiques momentanément indisponibles.');
    }
  }

  async function openRemoteView(moduleId) {
    const existing = document.querySelector('#wai-stats-view');
    if (existing?.dataset.waiModule === moduleId) {
      existing.scrollIntoView?.({ block: 'start', behavior: 'smooth' }); return;
    }
    if (existing) closeStatsView();
    const content = document.querySelector('#contenu_connecte');
    const menu = document.querySelector('#menu_principal');
    if (!content || !menu || !sessionIdentityValid()) return;
    document.dispatchEvent(new Event('wai:content-view-opening'));
    const nativeActive = menu.querySelector('.nav-link.active:not(.wai-stats-nav-link):not(.wai-dynamic-nav-link)');
    nativeActive?.classList.add('wai-native-nav-link'); nativeActive?.classList.remove('active');
    const link = moduleId === 'wai-stats' ? menu.querySelector('.wai-stats-nav-link')
      : [...menu.querySelectorAll('.wai-dynamic-nav-link')].find(item => item.dataset.waiModuleId === moduleId);
    link?.classList.add('active');
    const root = document.createElement('section');
    root.id = 'wai-stats-view'; root.className = 'col-12 wai-stats-view';
    root.dataset.waiModule = moduleId;
    root.setAttribute('aria-label', link?.textContent || 'Module Waar Alliance Intelligence');
    root.textContent = 'Chargement du module WAI…';
    statsHiddenSiblings = [...content.children]
      .filter(element => element !== menu && element.id !== 'menu_joueur')
      .map(element => ({ element, hidden: element.hidden }));
    statsHiddenSiblings.forEach(({ element }) => { element.hidden = true; });
    menu.insertAdjacentElement('afterend', root);
    const generation = ++statsViewGeneration;
    const controller = new AbortController();
    statsViewController = controller;
    const { signal } = controller;
    const current = () => !signal.aborted && generation === statsViewGeneration
      && accountFrom(document)?.id === sourcePlayer?.id;
    try {
      const token = await credentialToken();
      if (!current()) return;
      const descriptor = (await requestViewDescriptors(token, signal)).find(item => item.id === moduleId);
      if (!descriptor) throw new Error('Module non autorisé ou indisponible');
      if (!current()) return;
      const response = await moduleRequest(`/${descriptor.id}/${descriptor.version}/code`, token, signal);
      if (response.status !== 200) throw new Error(`Module indisponible : HTTP ${response.status}`);
      if (!/^content-type:\s*(?:text|application)\/javascript(?:\s*;[^\r\n]*)?\s*$/im.test(response.responseHeaders ?? '')) {
        throw new Error('Type de module invalide');
      }
      const loaded = await importWaiModule(response.responseText, descriptor, signal);
      if (!current()) return;
      const host = {
        contractVersion: 3, root, signal, playerName: sourcePlayer?.name || '',
        close: closeStatsView,
        request: async (operation, options = {}) => {
          if (!current() || !/^[a-z][a-z0-9-]{0,31}$/.test(operation)
            || !options || typeof options !== 'object'
            || !['GET', 'POST'].includes(options.method ?? 'GET')) throw new Error('Requête de module invalide');
          const query = new URLSearchParams();
          for (const [key, value] of Object.entries(options.query ?? {})) {
            if (!/^[a-z][a-z0-9_]{0,31}$/.test(key) || !['string', 'number', 'boolean'].includes(typeof value)) {
              throw new Error('Paramètre de module invalide');
            }
            query.set(key, String(value));
          }
          const response = await moduleRequest(`/${descriptor.id}/api/${operation}${query.size ? `?${query}` : ''}`,
            token, signal, { method: options.method ?? 'GET', body: options.body });
          if (!current()) throw new DOMException('Vue annulée', 'AbortError');
          let payload;
          try { payload = JSON.parse(response.responseText); } catch { throw new Error('Réponse de module invalide'); }
          if (response.status < 200 || response.status >= 300 || !payload?.ok) {
            throw new Error(payload?.error?.message || `Module indisponible : HTTP ${response.status}`);
          }
          return payload;
        },
        ...(moduleId === 'wai-stats' ? { requestDetail: async period => {
          if (!current()) throw new DOMException('Vue annulée', 'AbortError');
          if (!['24h', '48h', '7d', '14d', '28d', '56d'].includes(period)) throw new Error('Période invalide');
          const response = await requestWaiStatus({
            schema_version: 1, action: 'evolution_detail', period,
            time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
            client: { version: CLIENT_VERSION }, source_player: sourcePlayer, source_alliance: sourceAlliance,
          });
          if (!current()) throw new DOMException('Vue annulée', 'AbortError');
          if (!response?.ok || !response.detail) throw new Error(response?.error || 'Historique indisponible');
          return response.detail;
        } } : {}),
      };
      const cleanup = await loaded.mount(Object.freeze(host));
      if (typeof cleanup !== 'function') throw new Error('Nettoyage de module manquant');
      if (!current()) { cleanup(); return; }
      statsViewCleanup = cleanup;
      statsViewDescriptor = descriptor;
    } catch (error) {
      if (!current() || error?.name === 'AbortError') return;
      controller.abort();
      showStatsFailure(root, error instanceof Error ? error.message : 'Statistiques indisponibles');
    }
  }

  function openStatsView() { return openRemoteView('wai-stats'); }

  async function flush(player, alliance) {
    await queueLock(player.id, async () => {
      await ensureRegistered(player, alliance);
      const queue = await loadQueue(player.id);
      if (!queue.length) { heldQueueCount = 0; legacyQueueCount = 0; return; }
      const selected = queue.filter(item => !item.quarantined && sameCollectionContext(item.collection_context, collectionContext)).slice(0, 500);
      heldQueueCount = queue.filter(item => item.quarantined || !sameCollectionContext(item.collection_context, collectionContext)).length;
      legacyQueueCount = queue.filter(item => legacyQueueItem(item, collectionContext)).length;
      if (!selected.length) return;
      const batch = selected.map(item => item.event);
      let response;
      try {
        response = await send({
          schema_version: 2, source_player: player, source_alliance: alliance, events: batch,
          ...(collectionContext?.membership_revision ? { collection_context: collectionContext } : {})
        });
      } catch (error) {
        if (error?.code === 'stale_batch') {
          for (const item of selected) item.quarantined = true;
          heldQueueCount += selected.length;
          await GM.setValue(storageKey(QUEUE_KEY_PREFIX, player.id), queue);
          renderWaiPanel();
        }
        throw error;
      }
      if (!response?.ok || !Array.isArray(response.results) || response.results.length !== batch.length) {
        throw new Error('ACK incomplet de l’API Waar : le lot reste en attente');
      }
      const resultById = new Map(response.results.map(result => [result.event_id, result]));
      if (batch.some(event => !resultById.has(event.event_id))) {
        throw new Error('ACK sans correspondance de l’API Waar : le lot reste en attente');
      }
      const acknowledged = new Set(batch.map(event => event.event_id));
      const latestQueue = await loadQueue(player.id);
      await GM.setValue(storageKey(QUEUE_KEY_PREFIX, player.id), latestQueue.filter(item =>
        !(acknowledged.has(item.event.event_id) && sameCollectionContext(item.collection_context, collectionContext))));
      const state = await loadState(player.id);
      const seen = new Set(state.seenReports);
      for (const event of batch) {
        if (event.kind !== 'combat' && event.kind !== 'spy') continue;
        seen.add(event.event_id);
        const status = resultById.get(event.event_id)?.status;
        if (status === 'ingested' || status === 'already_known') {
          state.reportAcks[event.event_id] = { status, acknowledged_at: now() };
        }
      }
      state.seenReports = [...seen].slice(-MAX_QUEUE);
      const ackEntries = Object.entries(state.reportAcks).slice(-MAX_QUEUE);
      state.reportAcks = Object.fromEntries(ackEntries);
      if (!state.firstSuccess) {
        state.firstSuccess = true;
        GM.notification({ title: 'Waar Alliance Intelligence', text: 'RC0 active : première contribution à l’alliance envoyée.' });
      }
      await GM.setValue(storageKey(STATE_KEY_PREFIX, player.id), state);
      await decorateReportAcks();
    });
  }

  async function collect() {
    if (collecting) return;
    collecting = true;
    try {
      const current = accountFrom(document);
      if (!current) return;
      if (current.id !== sourcePlayer?.id) {
        reloadWaiAccess('Compte changé : rechargement de WAI');
        return;
      }
      if (accessPaused && !await resumeWaiAccess()) return;
      if (!sessionIdentityValid()) return;
      await credentialToken();
      await resolvePlayerName(current);
      const state = await loadState(current.id);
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
          const rankingDoc = await fetchDocument('/classement/alliances', current.id);
          sourceAlliance = allianceFromRanking(rankingDoc, sourceAlliance);
        } catch (error) {
          const cached = state.lastAlliance;
          if (cached?.id && norm(cached.name).toLocaleLowerCase('fr-FR') === norm(sourceAlliance.name).toLocaleLowerCase('fr-FR')) {
            sourceAlliance = cached;
          } else {
            throw error;
          }
        }
        if (!sourceAlliance.id) throw new Error(`Alliance « ${sourceAlliance.name} » absente du classement`);
      }
      if (!sourceBarracks && state.lastAlliance?.key === sourceAlliance.key && state.lastBarracks?.source === 'alliance') {
        sourceBarracks = state.lastBarracks;
      }
      state.lastAlliance = sourceAlliance;
      if (previousAllianceKey && previousAllianceKey !== sourceAlliance.key) {
        accessGeneration++;
        registeredScopes.clear();
        registrationExpires.clear();
        lastSimulation = null;
        sourceArmy = null;
        closeStatsView();
        document.querySelectorAll('.wai-injected-report, .waar-sim-link, .wai-report-status, .wai-army-composition').forEach(node => node.remove());
      }
      await ensureRegistered(current, sourceAlliance);
      startWaiModuleManager();
      await retryActivationCleanup(current);
      const context = { ...collectionContext };
      const generation = accessGeneration;
      if ((await loadQueue(current.id)).length >= MAX_QUEUE) {
        await flush(current, sourceAlliance);
        await refreshWaiStatus();
        return;
      }
      if (!sessionIdentityValid()) return;
      sourcePlayer = current;
      sourceArmy = state.lastArmyData;
      const [journalResult, army, mine, weather] = await Promise.all([
        collectJournal(new Set(state.seenReports), state.journalBackfillComplete, current),
        fetchDocument('/armee', current.id),
        fetchDocument('/mine', current.id),
        fetchDocument('/meteo', current.id).catch(() => null)
      ]);
      if (!sessionIdentityValid()) return;
      sourcePlayer = current;
      const events = journalResult.events;
      if (generation !== accessGeneration) return;
      state.journalBackfillComplete = journalResult.backfillComplete;
      const armyData = parseArmyData(army);
      sourceArmy = armyData;
      if (!sourceBarracks && !sourceAlliance.id) {
        sourceBarracks = { level: null, multiplier: 1, percent: 0, source: 'solo' };
      }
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
      await GM.setValue(storageKey(STATE_KEY_PREFIX, current.id), state);
      await enqueue(events, current.id, context);
      await flush(current, sourceAlliance);
      await refreshWaiStatus();
    } catch (error) {
      if (await needsAutomaticActivation(error)) {
        await startAutomaticActivation();
      } else if (!['auth', 'configuration', 'update'].includes(error?.code)) console.warn('[Waar Alliance Intelligence]', error);
    } finally {
      collecting = false;
    }
  }

  sourcePlayer = accountFrom(document);
  installSimulationStyles();
  installStatsNavigation();
  await installWaiPanel();
  if (!await resumePendingActivation()) await collect();
  if (sessionIdentityValid()) {
    renderArmyComposition();
    await decorateReportAcks();
    await decorateSpyCards(true);
    await decorateAttackPage(true);
    await decorateCombatCards(true);
    await decorateProfilePage(true);
  }
  new MutationObserver(scheduleDecoration).observe(document.body, { childList: true, subtree: true });
  window.setInterval(async () => {
    await collect();
    if (!sessionIdentityValid()) return;
    renderArmyComposition();
    await decorateReportAcks();
    await decorateSpyCards(true);
    await decorateAttackPage(true);
    await decorateCombatCards(true);
    await decorateProfilePage(true);
  }, POLL_MS);
})();
