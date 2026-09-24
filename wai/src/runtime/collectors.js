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
