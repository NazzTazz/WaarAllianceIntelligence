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
