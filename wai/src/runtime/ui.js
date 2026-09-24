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
