  let collecting = false;
  let stopped = false;
  // Pacing of the reads on Waar. A hidden tab collects five times less often,
  // repeated Waar failures back off, and a page whose Waar session expired
  // stops reading until it is reloaded.
  const HIDDEN_INTERVAL_MS = 10 * 60 * 1000, RESUME_INTERVAL_MS = 2 * 60 * 1000;
  const BACKOFF_BASE_MS = 2 * 60 * 1000, BACKOFF_MAX_MS = 30 * 60 * 1000, TIMER_SLACK_MS = 5000;
  const mountedAt = Date.now();
  let lastCycleAt = 0; // 0 until this page has read Waar once
  let waarFailures = 0, waarRetryAt = 0, waarSessionLost = false;

  async function collect() {
    if (collecting || stopped || waarSessionLost || host.signal.aborted) return;
    const startedAt = Date.now();
    if (startedAt < waarRetryAt) return;
    if (document.hidden && startedAt - (lastCycleAt || mountedAt) < HIDDEN_INTERVAL_MS - TIMER_SLACK_MS) return;
    collecting = true;
    lastCycleAt = startedAt;
    try {
      const current = accountFrom(document);
      if (!current || current.id !== host.playerId || !host.current()) return;
      await host.ready();
      if (!host.current()) return;
      await resolvePlayerName(current);
      const state = await host.loadState();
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
          sourceAlliance = allianceFromRanking(await fetchDocument('/classement/alliances', current.id), sourceAlliance);
        } catch (error) {
          const cached = state.lastAlliance;
          if (cached?.id && norm(cached.name).toLocaleLowerCase('fr-FR') === norm(sourceAlliance.name).toLocaleLowerCase('fr-FR')) {
            sourceAlliance = cached;
          } else throw error;
        }
        if (!sourceAlliance.id) throw new Error(`Alliance « ${sourceAlliance.name} » absente du classement`);
      }
      if (!sourceBarracks && state.lastAlliance?.key === sourceAlliance.key && state.lastBarracks?.source === 'alliance') {
        sourceBarracks = state.lastBarracks;
      }
      state.lastAlliance = sourceAlliance;
      if (previousAllianceKey && previousAllianceKey !== sourceAlliance.key) host.allianceChanged();
      sourcePlayer = current;
      host.publish({ player: current, alliance: sourceAlliance, barracks: sourceBarracks });
      await host.register(current, sourceAlliance);
      if (!host.current()) return;
      await host.retryActivationCleanup(current);
      const context = host.context();
      const generation = host.generation();
      if ((await host.loadQueue()).length >= host.maxQueue) {
        await host.flush(current, sourceAlliance);
        await host.refreshStatus();
        return;
      }
      if (!host.current()) return;
      sourceArmy = state.lastArmyData;
      host.publish({ army: sourceArmy });
      const [journalResult, army, mine, weather] = await Promise.all([
        collectJournal(new Set(state.seenReports), state.journalBackfillComplete, current),
        fetchDocument('/armee', current.id),
        fetchDocument('/mine', current.id),
        fetchDocument('/meteo', current.id).catch(() => null)
      ]);
      waarFailures = 0;
      if (!host.current() || generation !== host.generation()) return;
      const events = journalResult.events;
      state.journalBackfillComplete = journalResult.backfillComplete;
      const armyData = parseArmyData(army);
      sourceArmy = armyData;
      if (!sourceBarracks && !sourceAlliance.id) sourceBarracks = { level: null, multiplier: 1, percent: 0, source: 'solo' };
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
      if (!host.current() || generation !== host.generation()) return;
      host.publish({ player: current, alliance: sourceAlliance, army: sourceArmy, barracks: sourceBarracks, weather: sourceWeather });
      await host.enqueue(events, context);
      // A hot module replacement may abort between writes. Queue first so a
      // remembered fingerprint can never suppress an event not yet persisted.
      await host.saveState(state);
      await host.flush(current, sourceAlliance);
      await host.refreshStatus();
      host.decorate();
    } catch (error) {
      if (error?.waar === 'session') waarSessionLost = true;
      else if (error?.waar && ++waarFailures > 1) {
        // A first failure is retried on the next tick, as before; only a
        // repeated one spaces the reads out: 4, 8, 16, then 30 minutes.
        waarRetryAt = startedAt + Math.min(BACKOFF_BASE_MS * 2 ** (waarFailures - 1), BACKOFF_MAX_MS) - TIMER_SLACK_MS;
      }
      if (!stopped && !host.signal.aborted) await host.onError(error);
    } finally {
      collecting = false;
    }
  }

  function startCollector() {
    host.bind({ tick: collect, parseCombat, parseSpy,
      send: payload => host.request('ingest', { method: 'POST', body: payload }) });
    // Back in the foreground: catch up at once if the last cycle is old enough.
    const resume = () => {
      if (!document.hidden && (!lastCycleAt || Date.now() - lastCycleAt >= RESUME_INTERVAL_MS - TIMER_SLACK_MS)) void collect();
    };
    document.addEventListener('visibilitychange', resume);
    void collect();
    return () => { stopped = true; document.removeEventListener('visibilitychange', resume); host.unbind(); };
  }
