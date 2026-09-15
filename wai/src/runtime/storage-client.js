  let credentialPromise = null;
  const registrationPromises = new Map();
  const registeredScopes = new Set();
  const refusedScopes = new Map();
  let accessPaused = false;
  let configuringAccess = false;

  function accessError() {
    return Object.assign(new Error('Accès WAI à activer auprès de l’administrateur'), { code: 'auth' });
  }

  function blockWaiAccess(message) {
    accessPaused = true;
    lastSimulation = null;
    sourceArmy = null;
    waiLastSuccessAt = null;
    closeStatsView();
    registeredScopes.clear();
    document.querySelectorAll('.wai-injected-report, .waar-sim-link, .wai-report-status, .wai-army-composition').forEach(node => node.remove());
    waiStatus = { connection: { status: 'auth_required', message } };
    renderWaiPanel(waiStatus);
  }

  function reloadWaiAccess(message) {
    if (accessPaused) return;
    sourcePlayer = accountFrom(document);
    sourceAlliance = null;
    blockWaiAccess(message);
    window.location.reload();
  }

  function sessionIdentityValid() {
    if (typeof document === 'undefined') return false;
    if (accountFrom(document)?.id === sourcePlayer?.id) return !accessPaused;
    reloadWaiAccess('Compte changé : rechargement de WAI');
    return false;
  }

  async function credentialToken() {
    if (!credentialPromise) {
      credentialPromise = (async () => {
        const stored = await GM.getValue(`${CREDENTIAL_KEY}:${sourcePlayer?.id}`, null) ?? await GM.getValue(CREDENTIAL_KEY, null);
        if (typeof stored === 'string' && /^[0-9a-f]{64}$/.test(stored)) return stored;
        return null;
      })();
    }
    const token = await credentialPromise;
    if (!token || accessPaused) throw accessError();
    return token;
  }

  async function configureWaiAccess() {
    if (configuringAccess || activationRunning) return;
    configuringAccess = true;
    try {
      const entered = window.prompt('Collez le token individuel fourni par l’administrateur WAI :');
      if (entered === null) return;
      const candidate = entered.trim();
      if (!/^[0-9a-f]{64}$/.test(candidate)) throw new Error('Token attendu : 64 caractères hexadécimaux minuscules');
      const player = accountFrom(document);
      if (!player) throw new Error('Connectez-vous à Waar avant de configurer WAI');
      const alliance = await accessAlliance(player);
      const response = await registerInstallation(candidate, player, alliance);
      const key = alliance.id ? `id:${alliance.id}` : `solo:${player.id}`;
      if (response.alliance_key !== key || response.source_player_id !== player.id) throw new Error('Identité WAI incohérente');
      if (accountFrom(document)?.id !== player.id) throw new Error('Compte changé : recommencez la configuration');
      const latestAlliance = await accessAlliance(player);
      const latestKey = latestAlliance.id ? `id:${latestAlliance.id}` : `solo:${player.id}`;
      if (latestKey !== key || accountFrom(document)?.id !== player.id) throw new Error('Identité changée : recommencez la configuration');
      const wasPaused = accessPaused;
      accessPaused = true;
      try { await GM.setValue(`${CREDENTIAL_KEY}:${player.id}`, candidate); }
      catch (error) { accessPaused = wasPaused; throw error; }
      credentialPromise = null;
      registeredScopes.clear();
      registrationPromises.clear();
      refusedScopes.clear();
      window.alert('Accès WAI sauvegardé. La page va être rechargée.');
      window.location.reload();
    } catch (error) {
      window.alert(error?.code === 'auth' ? 'Token refusé pour ce joueur et cette alliance. L’accès précédent est conservé.' : error.message);
    } finally {
      configuringAccess = false;
    }
  }

  async function accessAlliance(player) {
    let alliance = allianceFrom(await fetchDocument('/alliance', player.id), player);
    if (alliance.name) {
      alliance = allianceFromRanking(await fetchDocument('/classement/alliances', player.id), alliance);
      if (!alliance.id) throw new Error('Alliance courante non identifiée');
    }
    return alliance;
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
            try {
              const body = JSON.parse(response.responseText);
              if (body?.ok) resolve(body);
              else reject(new Error('Enregistrement WAI refusé'));
            } catch (_) { reject(new Error('Réponse de vérification WAI invalide')); }
          } else if (response.status === 401 || response.status === 403) {
            const message = response.status === 401 ? 'Accès WAI à activer auprès de l’administrateur' : 'Accès refusé pour ce joueur ou cette alliance. Contactez l’administrateur.';
            reject(Object.assign(new Error(message), { code: 'auth' }));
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
    if (accessPaused) throw accessError();
    if (refusedScopes.has(scopeKey)) throw Object.assign(new Error(refusedScopes.get(scopeKey)), { code: 'auth' });
    if (registeredScopes.has(scopeKey)) return allianceKey;
    let pending = registrationPromises.get(scopeKey);
    if (!pending) {
      pending = (async () => {
        const token = await credentialToken();
        const response = await registerInstallation(token, player, alliance);
        if (accessPaused) throw accessError();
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
    } catch (error) {
      if (error?.code === 'auth') {
        refusedScopes.set(scopeKey, error.message);
        blockWaiAccess(error.message);
      }
      throw error;
    } finally {
      registrationPromises.delete(scopeKey);
    }
  }

  async function authorizedToken() {
    const current = accountFrom(document);
    if (!sessionIdentityValid() || !current || !sourceAlliance) throw accessError();
    await ensureRegistered(current, sourceAlliance);
    return credentialToken();
  }

  function accessRequest(options, reject) {
    const playerId = sourcePlayer?.id;
    const onload = options.onload;
    GM.xmlHttpRequest({ ...options, onload: response => {
      if (!sessionIdentityValid() || sourcePlayer?.id !== playerId) return reject(accessError());
      if (response.status === 401 || response.status === 403) {
        const key = sourceAlliance?.id ? `id:${sourceAlliance.id}` : `solo:${playerId}`;
        refusedScopes.set(`${playerId}:${key}`, 'Accès refusé pour ce joueur ou cette alliance. Contactez l’administrateur.');
        blockWaiAccess('Accès refusé pour ce joueur ou cette alliance. Contactez l’administrateur.');
        return reject(accessError());
      }
      try { onload(response); } catch (_) { reject(new Error('Réponse WAI invalide')); }
    } });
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
    const token = await authorizedToken();
    return new Promise((resolve, reject) => {
      accessRequest({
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
      }, reject);
    });
  }

  async function requestSimulationBatch(requests, options = {}) {
    const token = await authorizedToken();
    return new Promise((resolve, reject) => {
      accessRequest({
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
      }, reject);
    });
  }

  async function requestWaiStatus(observation) {
    const token = await authorizedToken();
    return new Promise((resolve, reject) => {
      accessRequest({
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
      }, reject);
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
