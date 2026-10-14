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

  async function decorateReportAcks() {
    if (!sourcePlayer) return;
    const state = await loadState(sourcePlayer.id);
    for (const card of document.querySelectorAll('.carte-jdb[waar-type="rc"], .carte-jdb[waar-type="rm"]')) {
      renderAck(card, state.reportAcks[eventIdForCard(card)]);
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
      renderArmyComposition(); renderArmyLedger();
    }, 120);
  }
