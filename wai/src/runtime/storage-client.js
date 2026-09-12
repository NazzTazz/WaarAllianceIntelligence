  let credentialPromise = null;
  const registrationPromises = new Map();
  const registeredScopes = new Set();

  function generateCredential() {
    const bytes = new Uint8Array(32);
    if (!globalThis.crypto?.getRandomValues) throw new Error('Générateur aléatoire indisponible');
    globalThis.crypto.getRandomValues(bytes);
    return [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
  }

  async function credentialToken() {
    if (!credentialPromise) {
      credentialPromise = (async () => {
        const stored = await GM.getValue(CREDENTIAL_KEY, null);
        if (typeof stored === 'string' && /^[0-9a-f]{64}$/.test(stored)) return stored;
        const generated = generateCredential();
        await GM.setValue(CREDENTIAL_KEY, generated);
        return generated;
      })();
    }
    return credentialPromise;
  }

  function registerInstallation(token, player, alliance) {
    return new Promise((resolve, reject) => {
      GM.xmlHttpRequest({
        method: 'POST',
        url: REGISTER_API_URL,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        data: JSON.stringify({
          schema_version: 1,
          source_player: { id: player.id, name: player.name ?? null },
          source_alliance: { id: alliance.id ?? null, name: alliance.name ?? null },
          client: { version: CLIENT_VERSION }
        }),
        timeout: 15000,
        onload: response => {
          if (response.status >= 200 && response.status < 300) {
            const body = JSON.parse(response.responseText);
            if (body?.ok) resolve(body);
            else reject(new Error('Enregistrement WAI refusé'));
          } else if (response.status === 401 || response.status === 403) {
            reject(Object.assign(new Error('Enregistrement WAI refusé'), { code: 'auth' }));
          } else {
            reject(new Error(`Enregistrement WAI : HTTP ${response.status}`));
          }
        },
        onerror: () => reject(new Error('Serveur WAI injoignable pendant l’enregistrement')),
        ontimeout: () => reject(new Error('Délai dépassé pendant l’enregistrement WAI'))
      });
    });
  }

  async function ensureRegistered(player, alliance) {
    const allianceKey = alliance.id ? `id:${alliance.id}` : `solo:${player.id}`;
    const scopeKey = `${player.id}:${allianceKey}`;
    if (registeredScopes.has(scopeKey)) return allianceKey;
    let pending = registrationPromises.get(scopeKey);
    if (!pending) {
      pending = (async () => {
        const token = await credentialToken();
        const response = await registerInstallation(token, player, alliance);
        if (response.alliance_key !== allianceKey) throw new Error('Scope WAI incohérent');
        const playerScopePrefix = `${player.id}:`;
        for (const registeredScope of registeredScopes) {
          if (registeredScope.startsWith(playerScopePrefix) && registeredScope !== scopeKey) {
            registeredScopes.delete(registeredScope);
          }
        }
        registeredScopes.add(scopeKey);
        return allianceKey;
      })();
      registrationPromises.set(scopeKey, pending);
    }
    try {
      return await pending;
    } finally {
      registrationPromises.delete(scopeKey);
    }
  }

  async function loadState(playerId) {
    const state = await GM.getValue(storageKey(STATE_KEY_PREFIX, playerId), {});
    return {
      lastArmy: state.lastArmy ?? null,
      lastArmyData: state.lastArmyData ?? null,
      lastMine: state.lastMine ?? null,
      lastBarracks: state.lastBarracks ?? null,
      lastWeather: state.lastWeather ?? null,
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

  async function send(payload) {
    const token = await credentialToken();
    return new Promise((resolve, reject) => {
      GM.xmlHttpRequest({
        method: 'POST',
        url: API_URL,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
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

  async function requestSimulationBatch(requests, options = {}) {
    const token = await credentialToken();
    return new Promise((resolve, reject) => {
      GM.xmlHttpRequest({
        method: 'POST',
        url: SIMULATE_API_URL,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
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

  async function requestWaiStatus(observation) {
    const token = await credentialToken();
    return new Promise((resolve, reject) => {
      GM.xmlHttpRequest({
        method: 'POST',
        url: STATUS_API_URL,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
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
