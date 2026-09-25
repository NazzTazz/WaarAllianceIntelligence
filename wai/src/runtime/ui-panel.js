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
    panel.querySelector('.wai-resume-activation').hidden = typeof AUTO_ACTIVATION_ENABLED !== 'undefined' && !AUTO_ACTIVATION_ENABLED;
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
