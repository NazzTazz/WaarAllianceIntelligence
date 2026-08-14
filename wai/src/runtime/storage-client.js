  async function loadState(playerId) {
    const state = await GM.getValue(storageKey(STATE_KEY_PREFIX, playerId), {});
    return {
      lastArmy: state.lastArmy ?? null,
      lastArmyData: state.lastArmyData ?? null,
      lastMine: state.lastMine ?? null,
      lastBarracks: state.lastBarracks ?? null,
      firstSuccess: state.firstSuccess ?? false,
      seenReports: Array.isArray(state.seenReports) ? state.seenReports : [],
      reportAcks: state.reportAcks && typeof state.reportAcks === 'object' && !Array.isArray(state.reportAcks)
        ? state.reportAcks
        : {},
      reportAckVersion: state.reportAckVersion ?? 0,
      journalBackfillComplete: state.journalBackfillComplete ?? false
    };
  }

  async function loadQueue(playerId) {
    const queue = await GM.getValue(storageKey(QUEUE_KEY_PREFIX, playerId), []);
    return Array.isArray(queue) ? queue : [];
  }

  async function enqueue(events, playerId) {
    if (!events.length) return;
    const queue = await loadQueue(playerId);
    const ids = new Set(queue.map(item => item.event_id));
    for (const event of events) if (!ids.has(event.event_id)) queue.push(event);
    await GM.setValue(storageKey(QUEUE_KEY_PREFIX, playerId), queue.slice(-MAX_QUEUE));
  }

  function send(payload) {
    return new Promise((resolve, reject) => {
      GM.xmlHttpRequest({
        method: 'POST',
        url: API_URL,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
        data: JSON.stringify(payload),
        timeout: 15000,
        onload: response => {
          if (response.status >= 200 && response.status < 300) resolve(JSON.parse(response.responseText));
          else reject(new Error(`API Waar: HTTP ${response.status}`));
        },
        onerror: () => reject(new Error('API Waar injoignable')),
        ontimeout: () => reject(new Error('Délai dépassé pour l’API Waar'))
      });
    });
  }

  function requestSimulationBatch(requests, options = {}) {
    return new Promise((resolve, reject) => {
      GM.xmlHttpRequest({
        method: 'POST',
        url: SIMULATE_API_URL,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
        data: JSON.stringify({
          mode: options.mode || 'summary',
          weather: options.weather || sourceWeather?.current || 'clear',
          requests
        }),
        timeout: 15000,
        onload: response => {
          if (response.status >= 200 && response.status < 300) resolve(JSON.parse(response.responseText));
          else reject(new Error(`API de simulation: HTTP ${response.status}`));
        },
        onerror: () => reject(new Error('API de simulation injoignable')),
        ontimeout: () => reject(new Error('Délai dépassé pour l’API de simulation'))
      });
    });
  }

  function requestWaiStatus(observation) {
    return new Promise((resolve, reject) => {
      GM.xmlHttpRequest({
        method: 'POST',
        url: STATUS_API_URL,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
        data: JSON.stringify(observation),
        timeout: 15000,
        onload: response => {
          if (response.status >= 200 && response.status < 300) resolve(JSON.parse(response.responseText));
          else if (response.status === 401 || response.status === 403) reject(Object.assign(new Error('Authentification WAI refusée'), { code: 'auth' }));
          else reject(new Error(`API de statut WAI : HTTP ${response.status}`));
        },
        onerror: () => reject(new Error('Serveur WAI injoignable')),
        ontimeout: () => reject(new Error('Délai dépassé pour le statut WAI'))
      });
    });
  }

  async function requestSimulations(requests, options = {}) {
    const unique = [...new Map(requests.map(request => [
      simulationRequestKey(request), request
    ])).values()];
    const results = {};
    for (let offset = 0; offset < unique.length; offset += 100) {
      const response = await requestSimulationBatch(unique.slice(offset, offset + 100), options);
      Object.assign(results, response.results || {});
    }
    return { ok: true, results, mode: options.mode || 'summary' };
  }

  function simulationRequestKey(request) {
    const base = `${request.attacker_id}:${request.target_id}`;
    const report = request.viewed_report_id ? `:${request.viewed_report_id}` : '';
    const npc = request.defender_mode === 'npc'
      ? `:npc:${request.defender_population ?? 'stored'}`
      : '';
    return `${base}${report}${npc}`;
  }
