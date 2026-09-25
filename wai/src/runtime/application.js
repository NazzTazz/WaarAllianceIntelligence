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

  sourcePlayer = accountFrom(document);
  installSimulationStyles();
  installStatsNavigation();
  await installWaiPanel();
  if (!await resumePendingActivation()) {
    try { await credentialToken(); startWaiModuleManager(); }
    catch (error) {
      if (await needsAutomaticActivation(error)) await startAutomaticActivation();
      else if (!AUTO_ACTIVATION_ENABLED && error?.code === 'auth') pauseForAccessError(error);
    }
  }
  new MutationObserver(scheduleDecoration).observe(document.body, { childList: true, subtree: true });
  window.setInterval(async () => {
    if (accessPaused) {
      if (await resumeWaiAccess()) void refreshCollectorModule();
      return;
    }
    await collectorRuntime?.tick();
    if (!sessionIdentityValid()) return;
    renderArmyComposition();
    await decorateReportAcks();
    await decorateSpyCards(true);
    await decorateAttackPage(true);
    await decorateCombatCards(true);
    await decorateProfilePage(true);
  }, POLL_MS);
