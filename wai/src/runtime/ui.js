  document.addEventListener('wai:content-view-opening', () => closeStatsView());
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

  function profileEstimateTarget() {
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


  function estimateAction(container, className, targetId) {
    if (!container || !Number.isSafeInteger(targetId) || targetId <= 0) return;
    let button = container.querySelector('.' + className);
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'wai-army-estimate-action ' + className;
      container.append(button);
    }
    button.textContent = 'Calculer l’armée';
    button.title = 'Estimer la composition adverse à partir des rapports WAI';
    button.onclick = () => { void openRemoteView('wai-estimate', targetId); };
  }

  async function decorateSpyCards(force = false) {
    if (decorating || !sourcePlayer) return;
    const entries = [...document.querySelectorAll('.carte-jdb[waar-type="rm"]')]
      .filter(card => force || !card.dataset.waiEstimateDone)
      .map(card => ({ card, spy: parseSpy(card) }))
      .filter(({ spy }) => Number.isSafeInteger(spy?.data?.cible_id) && spy.data.cible_id > 0);
    if (!entries.length) return;
    decorating = true;
    const playerId = sourcePlayer.id;
    try {
      await Promise.all(entries.map(async ({ card, spy }) => {
        estimateAction(card.querySelector('.toast-header') || card, 'wai-report-estimate-action', spy.data.cible_id);
        card.dataset.waiEstimateDone = '1';
        try {
          const result = await requestArmyEstimate(spy.data.cible_id, spy.data.report_id);
          if (sourcePlayer?.id !== playerId || !card.isConnected) return;
          renderNewerSpyCard(card, result);
          renderSpyIntelligence(card, result.intelligence);
        } catch (error) {
          if (error?.code !== 'auth') console.warn('[WAI estimation]', error);
        }
      }));
    } finally { decorating = false; }
  }

  async function decorateAttackPage() {
    for (const row of document.querySelectorAll('tr')) {
      const { attackLink, targetId } = attackRowTarget(row);
      if (attackLink && targetId && targetId !== sourcePlayer?.id) {
        estimateAction(attackLink.parentElement || row, 'wai-attack-estimate-action', targetId);
      }
    }
  }

  async function decorateCombatCards() {
    for (const card of document.querySelectorAll('.carte-jdb[waar-type="rc"]')) {
      const target = combatCardTarget(card);
      if (target) estimateAction(card.querySelector('.toast-header') || card, 'wai-combat-estimate-action', target.targetId);
    }
  }

  async function decorateProfilePage() {
    const target = profileEstimateTarget();
    if (target) estimateAction(target.container, 'wai-profile-estimate-action', target.targetId);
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
      await decorateAttackPage();
      await decorateCombatCards();
      await decorateProfilePage();
      renderArmyComposition();
    }, 120);
  }
