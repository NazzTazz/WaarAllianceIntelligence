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

  function accountFrom(doc) {
    const link = [...doc.querySelectorAll('#menu_joueur a[href*="/profil/"]')]
      .find(a => /Accès à mon profil/i.test(a.title || '')) || doc.querySelector('#menu_joueur a[href*="/profil/"]');
    if (!link) return null;
    const id = profileId(link.href);
    if (!id) return null;
    const namedLink = doc.querySelector(`.jdb-rc-table a[href*="/profil/${id}"]`)
      || [...doc.querySelectorAll(`a[href*="/profil/${id}"]`)]
        .find(a => norm(a.textContent) && !a.classList.contains('btn') && !a.hash);
    return { id, name: norm(namedLink?.textContent) || `Joueur ${id}` };
  }

  function allianceFrom(doc, player) {
    const text = norm(doc.body?.textContent);
    if (/n['’]avez pas d['’]alliance|sans alliance|rejoindre une alliance/i.test(text)) {
      return { id: null, name: null, key: `solo:${player.id}` };
    }
    const idElement = doc.querySelector('[data-alliance-id]');
    const idLink = [...doc.querySelectorAll('a[href*="/alliance/"]')]
      .find(a => /\/alliance\/(?:voir\/)?\d+/.test(a.getAttribute('href') || ''));
    const id = number(idElement?.getAttribute('data-alliance-id'))
      ?? number((idLink?.getAttribute('href') || '').match(/\/alliance\/(?:voir\/)?(\d+)/)?.[1]);
    const headings = [...doc.querySelectorAll('#contenu_connecte h1,#alliance h1,#alliance h2,#alliance h3,.alliance h1,.alliance h2,.alliance h3,main h1,main h2,.cadre_waar h2,.cadre_waar h3,.cadre_waar h4,.cadre_waar h5')]
      .map(node => {
        const clone = node.cloneNode(true);
        clone.querySelectorAll('.btn-group,button').forEach(child => child.remove());
        return norm(clone.textContent);
      })
      .filter(name => name && !/^(alliance|membres?|classement|gestion|candidatures?|caserne)/i.test(name));
    const linkedName = norm(idLink?.textContent);
    const name = headings[0] || linkedName || null;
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
      .find(node => norm(node.textContent).toLocaleLowerCase('fr-FR') === wanted);
    const container = named?.closest('tr,li,.card,.row,.classement-ligne') || named;
    const candidates = [named, container, ...(container ? [...container.querySelectorAll('[data-alliance-id],a[href]')] : [])];
    const id = candidates.map(allianceIdFromElement).find(value => value && value > 0) || null;
    return { id, name: alliance.name, key: id ? `id:${id}` : null };
  }

  const BARRACKS_ATTACK_PER_LEVEL = 0.0075;

  function allianceBarracksFrom(doc) {
    const heading = [...doc.querySelectorAll('h1,h2,h3,h4,h5,h6,strong')]
      .find(node => /caserne/i.test(norm(node.textContent)));
    const scope = heading?.closest('.cadre_waar,.card,article,section,tr,li') || heading?.parentElement;
    const text = norm(scope?.textContent);
    if (!text) return null;
    const level = number(text.match(/niveau(?:\s+actuel)?\s*:?\s*(\d+)/i)?.[1]);
    const percentText = text.match(/bonus[^%]{0,40}attaque[^\d]{0,20}(\d+(?:[.,]\d+)?)\s*%/i)?.[1]
      || text.match(/attaque[^%]{0,40}bonus[^\d]{0,20}(\d+(?:[.,]\d+)?)\s*%/i)?.[1];
    const percent = percentText ? Number(percentText.replace(',', '.')) : null;
    if (percent !== null && Number.isFinite(percent)) {
      return { level, multiplier: 1 + percent / 100, percent, source: 'alliance' };
    }
    if (level !== null) {
      return {
        level,
        multiplier: 1 + level * BARRACKS_ATTACK_PER_LEVEL,
        percent: level * BARRACKS_ATTACK_PER_LEVEL * 100,
        source: 'alliance'
      };
    }
    return null;
  }

  function barracksFromArmy(army) {
    if (!army?.attaque) return null;
    const powers = { soldats: 6, lanciers: 20, archers: 60, chevaliers: 350 };
    const baseAttack = Object.entries(powers)
      .reduce((total, [unit, power]) => total + (army[unit] ?? 0) * power, 0);
    const moraleFactor = 1 + Math.max(0, army.moral ?? 0) / 1000;
    if (!baseAttack || !moraleFactor) return null;
    const measured = army.attaque / baseAttack / moraleFactor;
    const level = Math.max(0, Math.round((measured - 1) / BARRACKS_ATTACK_PER_LEVEL));
    const multiplier = 1 + level * BARRACKS_ATTACK_PER_LEVEL;
    if (Math.abs(measured - multiplier) > 0.001) return null;
    return { level, multiplier, percent: level * BARRACKS_ATTACK_PER_LEVEL * 100, source: 'army' };
  }

  function storageKey(prefix, playerId) {
    return `${prefix}:${playerId}`;
  }
