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
