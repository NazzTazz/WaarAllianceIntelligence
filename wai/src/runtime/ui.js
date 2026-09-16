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

  function localBucketKey(date, granularity) {
    const value = date instanceof Date ? date : new Date(date);
    if (Number.isNaN(value.getTime())) return '';
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: granularity === 'hour' ? '2-digit' : undefined,
      hourCycle: 'h23',
    }).formatToParts(value).map(part => [part.type, part.value]));
    const day = `${parts.year}-${parts.month}-${parts.day}`;
    return granularity === 'hour' ? `${day}T${parts.hour}:00` : day;
  }

  function recentCombatBuckets(rows, period = {}) {
    const granularity = period.granularity === 'hour' ? 'hour' : 'day';
    const count = Math.max(1, Number(period.bucketCount) || (granularity === 'hour' ? 168 : 14));
    const step = granularity === 'hour' ? 3600000 : 86400000;
    const indexed = new Map((Array.isArray(rows) ? rows : []).map(row => [String(row?.bucket || row?.day || ''), row]));
    const end = new Date();
    if (granularity === 'hour') end.setMinutes(0, 0, 0);
    else end.setHours(0, 0, 0, 0);
    return Array.from({ length: count }, (_, index) => {
      const date = new Date(end.getTime() - (count - index - 1) * step);
      const bucket = localBucketKey(date, granularity);
      const row = indexed.get(bucket) || {};
      return { bucket, at: date.toISOString(), wins: Number(row.wins || 0), losses: Number(row.losses || 0) };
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

  function destroyEvolutionCharts() {
    evolutionCharts.forEach(chart => chart?.destroy?.());
    evolutionCharts = [];
  }

  function closeStatsView() {
    destroyEvolutionCharts();
    document.querySelector('#wai-stats-view')?.remove();
    statsHiddenSiblings.forEach(({ element, hidden }) => { element.hidden = hidden; });
    statsHiddenSiblings = [];
    document.querySelector('.wai-stats-nav-link')?.classList.remove('active');
    const nativeActive = document.querySelector('.wai-native-nav-link');
    nativeActive?.classList.add('active');
    nativeActive?.classList.remove('wai-native-nav-link');
  }

  function chartOptions(title) {
    return {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: true, position: 'top', align: 'end', labels: { boxWidth: 9, boxHeight: 9, usePointStyle: true } },
        title: { display: true, text: title, align: 'start', color: chartColor('--text', '#222'), font: { size: 12, weight: '600' } },
      },
      scales: {
        x: { grid: { display: false }, ticks: { maxTicksLimit: 9, color: chartColor('--text-muted', '#777') } },
        y: { beginAtZero: true, grid: { color: chartColor('--border-color', '#ddd') }, ticks: { color: chartColor('--text-muted', '#777') } },
      },
    };
  }

  function renderEvolutionDetail(detail) {
    const view = document.querySelector('#wai-stats-view');
    if (!view) return;
    view.querySelector('.wai-detail-loading').hidden = true;
    view.querySelector('.wai-detail-content').hidden = false;
    view.querySelector('.wai-detail-count').textContent = `${compactNumber(detail.combatEvents?.length || 0)} combats détaillés`;
    destroyEvolutionCharts();
    if (typeof window.Chart !== 'function') throw new Error('Chart.js n’est pas disponible');
    const period = detail.period || { key: '14d', label: '14 jours', bucketCount: 14, granularity: 'day' };
    const labelFor = row => new Date(row.at).toLocaleString('fr-FR', period.granularity === 'hour'
      ? { weekday: period.key === '7d' ? 'short' : undefined, hour: '2-digit', minute: '2-digit' }
      : { day: '2-digit', month: 'short' });
    const line = (selector, title, rows, datasets) => {
      const labels = rows.map(labelFor);
      const options = chartOptions(title);
      evolutionCharts.push(new window.Chart(view.querySelector(selector), {
        type: 'line',
        data: { labels, datasets: datasets.map(dataset => ({ ...dataset, data: rows.map(row => row[dataset.key]), tension: .22, pointRadius: 1.7, borderWidth: 2 })) },
        options,
      }));
    };
    line('.wai-detail-army', 'Armée brute', detail.army || [], [
      { key: 'offense', label: 'Offensive', borderColor: chartColor('--principale', '#4c8bc9'), backgroundColor: chartColor('--principale', '#4c8bc9') },
      { key: 'defense', label: 'Défensive', borderColor: chartColor('--bleu', '#6688b8'), backgroundColor: chartColor('--bleu', '#6688b8') },
    ]);
    line('.wai-detail-mining', 'Production minière nette / h', detail.mining || [], [
      { key: 'net', label: 'Production nette', borderColor: chartColor('--vert', '#85b27f'), backgroundColor: chartColor('--vert', '#85b27f') },
    ]);
    const combatRows = recentCombatBuckets(detail.combats || [], period);
    const combatOptions = chartOptions(`Combats par ${period.granularity === 'hour' ? 'heure' : 'jour'}`);
    combatOptions.scales.y.suggestedMin = -1;
    combatOptions.plugins.tooltip = {
      callbacks: { label: context => `${context.dataset.label} : ${Math.abs(context.parsed.y)}` },
    };
    evolutionCharts.push(new window.Chart(view.querySelector('.wai-detail-combats'), {
      type: 'bar',
      data: {
        labels: combatRows.map(labelFor),
        datasets: [
          { label: 'Gagnés', data: combatRows.map(row => row.wins), backgroundColor: chartColor('--vert', '#85b27f'), borderRadius: 2 },
          { label: 'Perdus', data: combatRows.map(row => -row.losses), backgroundColor: chartColor('--rouge', '#c66'), borderRadius: 2 },
        ],
      },
      options: combatOptions,
    }));
  }

  async function loadEvolutionDetail(period = '7d') {
    const view = document.querySelector('#wai-stats-view');
    if (!view || evolutionDetailLoading) return;
    evolutionDetailLoading = true;
    view.querySelector('.wai-detail-loading').hidden = false;
    view.querySelector('.wai-detail-loading').innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Chargement de l’historique WAI…';
    view.querySelector('.wai-detail-content').hidden = true;
    view.querySelectorAll('.wai-range').forEach(button => button.classList.toggle('active', button.dataset.period === period));
    try {
      const response = await requestWaiStatus({
        schema_version: 1,
        action: 'evolution_detail',
        period,
        time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        client: { version: CLIENT_VERSION },
        source_player: sourcePlayer,
        source_alliance: sourceAlliance,
      });
      if (!response?.ok || !response.detail) throw new Error(response?.error || 'Historique indisponible');
      renderEvolutionDetail(response.detail);
    } catch (error) {
      view.querySelector('.wai-detail-loading').textContent = error instanceof Error ? error.message : 'Historique WAI indisponible';
    } finally {
      evolutionDetailLoading = false;
    }
  }

  function openStatsView() {
    const existing = document.querySelector('#wai-stats-view');
    if (existing) {
      existing.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
      return;
    }
    document.dispatchEvent(new Event('wai:content-view-opening'));
    const content = document.querySelector('#contenu_connecte');
    const menu = document.querySelector('#menu_principal');
    if (!content || !menu) return;
    const nativeActive = menu.querySelector('.nav-link.active:not(.wai-stats-nav-link)');
    nativeActive?.classList.add('wai-native-nav-link');
    nativeActive?.classList.remove('active');
    menu.querySelector('.wai-stats-nav-link')?.classList.add('active');

    const view = document.createElement('section');
    view.id = 'wai-stats-view';
    view.className = 'col-12 wai-stats-view';
    view.setAttribute('aria-label', 'Statistiques Waar Alliance Intelligence');
    view.innerHTML = `
      <div class="wai-detail-shell">
        <div class="wai-detail-header">
          <span><i class="far fa-chart-bar"></i><strong> Évolution de ${String(sourcePlayer?.name || 'mon compte').replace(/[<>&]/g, '')}</strong></span>
          <div class="wai-range-group" aria-label="Période">
            <button type="button" class="wai-range" data-period="24h">24 h</button>
            <button type="button" class="wai-range" data-period="48h">48 h</button>
            <button type="button" class="wai-range active" data-period="7d">7 j</button>
            <button type="button" class="wai-range" data-period="14d">14 j</button>
            <button type="button" class="wai-range" data-period="28d">28 j</button>
            <button type="button" class="wai-range" data-period="56d">56 j</button>
          </div>
          <button type="button" class="wai-detail-close" aria-label="Revenir à la page Waar"><i class="far fa-arrow-left"></i><span> Retour</span></button>
        </div>
        <div class="wai-detail-body">
          <div class="wai-detail-loading"><i class="fas fa-circle-notch fa-spin"></i> Chargement de l’historique WAI…</div>
          <div class="wai-detail-content" hidden>
            <div class="wai-detail-chart"><canvas class="wai-detail-army"></canvas></div>
            <div class="wai-detail-chart"><canvas class="wai-detail-mining"></canvas></div>
            <div class="wai-detail-chart wai-detail-chart-combats"><canvas class="wai-detail-combats"></canvas></div>
            <div class="wai-detail-count"></div>
          </div>
        </div>
      </div>`;
    statsHiddenSiblings = [...content.children]
      .filter(element => element !== menu && element.id !== 'menu_joueur')
      .map(element => ({ element, hidden: element.hidden }));
    statsHiddenSiblings.forEach(({ element }) => { element.hidden = true; });
    menu.insertAdjacentElement('afterend', view);
    view.querySelector('.wai-detail-close').addEventListener('click', closeStatsView);
    view.querySelectorAll('.wai-range').forEach(button => button.addEventListener('click', () => loadEvolutionDetail(button.dataset.period)));
    loadEvolutionDetail('7d');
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
      .wai-detail-shell { width:100%; color:var(--text); background:var(--surface); border:1px solid var(--border-color);
        border-radius:var(--radius-lg); box-shadow:var(--shadow-sm); overflow:hidden; }
      .wai-detail-header { display:flex; flex-wrap:wrap; align-items:center; gap:.7rem; min-height:42px; padding:.42rem .7rem;
        background:var(--surface-muted); border-bottom:1px solid var(--border-color); color:var(--text); }
      .wai-detail-header > span:first-child { display:flex; align-items:center; color:var(--text); }
      .wai-detail-header > span:first-child i { color:var(--principale); }
      .wai-range-group { display:flex; flex-wrap:wrap; gap:.2rem; margin-left:auto; }
      .wai-range,.wai-detail-close { border:1px solid var(--border-color); color:var(--text-muted); background:var(--surface); cursor:pointer; }
      .wai-range { padding:.2rem .48rem; border-radius:999px; font-size:.68rem; font-weight:600; }
      .wai-range.active,.wai-range:hover { color:#fff; border-color:var(--principale); background:var(--principale); }
      .wai-detail-close { min-height:28px; padding:.2rem .5rem; border-radius:var(--radius-sm); font-size:.68rem; }
      .wai-detail-body { padding:.8rem; }
      .wai-detail-loading { display:flex; align-items:center; justify-content:center; gap:.5rem; min-height:220px; color:var(--text-muted); }
      .wai-detail-content { display:grid; grid-template-columns:1fr 1fr; gap:.8rem; }
      .wai-detail-chart { position:relative; min-height:230px; padding:.55rem; border:1px solid var(--border-color); border-radius:var(--radius-md); background:var(--surface); }
      .wai-detail-chart-combats { grid-column:1 / -1; min-height:290px; }
      .wai-detail-count { grid-column:1 / -1; color:var(--text-muted); font-size:.68rem; text-align:right; }
      @media (max-width:767.98px) { .wai-detail-content { grid-template-columns:1fr; } .wai-detail-chart-combats { grid-column:auto; } }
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
