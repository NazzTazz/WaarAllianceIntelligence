  let credentialPromise = null;
  const registrationPromises = new Map();
  const registeredScopes = new Set();
  const refusedScopes = new Map();
  let accessPaused = false;
  let configuringAccess = false;
  let accessGeneration = 0;
  let accessRetryAt = 0;
  let accessFailure = null;
  let collectionContext = null;
  let heldQueueCount = 0;
  let legacyQueueCount = 0;
  const registrationExpires = new Map();

  function accessError() {
    return Object.assign(new Error('Accès WAI à activer auprès de l’administrateur'), { code: 'auth' });
  }

  function blockWaiAccess(message, status = 'auth_required', retrySeconds = 0) {
    if (typeof deactivateWaiModules === 'function') deactivateWaiModules();
    accessGeneration++;
    accessPaused = true;
    accessFailure = Object.assign(new Error(message), { code: status === 'configuring' ? 'configuration' : status === 'update_required' ? 'update' : 'auth' });
    accessRetryAt = retrySeconds ? Date.now() + retrySeconds * 1000 : 0;
    lastSimulation = null;
    sourceArmy = null;
    waiLastSuccessAt = null;
    closeStatsView();
    registeredScopes.clear();
    document.querySelectorAll('.wai-injected-report, .waar-sim-link, .wai-report-status, .wai-army-composition').forEach(node => node.remove());
    waiStatus = { connection: { status, message } };
    renderWaiPanel(waiStatus);
  }

  function reloadWaiAccess(message) {
    if (accessPaused && accountFrom(document)?.id === sourcePlayer?.id) return;
    sourcePlayer = accountFrom(document);
    sourceAlliance = null;
    collectionContext = null;
    heldQueueCount = 0;
    legacyQueueCount = 0;
    blockWaiAccess(message);
    window.location.reload();
  }

  function sessionIdentityValid() {
    if (typeof document === 'undefined') return false;
    if (accountFrom(document)?.id === sourcePlayer?.id) return !accessPaused;
    reloadWaiAccess('Compte changé : rechargement de WAI');
    return false;
  }

  function responseAccessError(response) {
    let error;
    try { error = JSON.parse(response.responseText)?.error; } catch (_) { /* Never insert raw server responses. */ }
    const configuration = ['membership_pending', 'membership_context_changed'].includes(error?.code);
    const update = response.status === 426;
    return Object.assign(new Error(configuration ? 'Configuration' : error?.message || 'Accès refusé pour ce joueur ou cette alliance. Contactez l’administrateur.'), {
      code: configuration ? 'configuration' : update ? 'update' : 'auth',
      serverCode: error?.code, status: response.status,
      retrySeconds: configuration ? 30 : response.status === 403 && error?.code?.startsWith('activation_') ? 60 : 0
    });
  }

  function pauseForAccessError(error) {
    blockWaiAccess(error.message, error.code === 'configuration' ? 'configuring' : error.code === 'update' ? 'update_required' : 'auth_required', error.retrySeconds);
  }

  async function resumeWaiAccess() {
    if (!accessPaused) return true;
    if (!accessRetryAt || Date.now() < accessRetryAt || document.hidden) return false;
    const player = accountFrom(document);
    if (!player || player.id !== sourcePlayer?.id) return false;
    accessRetryAt = Date.now() + 60000;
    try {
      const token = await credentialPromise;
      if (!token) return false;
      const alliance = await accessAlliance(player);
      const result = await registerInstallation(token, player, alliance);
      const key = alliance.id ? `id:${alliance.id}` : `solo:${player.id}`;
      if (accountFrom(document)?.id !== player.id || result.source_player_id !== player.id || result.alliance_key !== key) return false;
      accessPaused = false; accessFailure = null; accessRetryAt = 0;
      refusedScopes.clear(); registeredScopes.clear(); registrationExpires.clear();
      credentialPromise = null;
      return true;
    } catch (error) {
      if (['auth', 'configuration', 'update'].includes(error?.code)) pauseForAccessError(error);
      return false;
    }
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
          } else if ([401, 403, 409, 426].includes(response.status) || response.status === 503 && responseAccessError(response).code === 'configuration') {
            const message = response.status === 401 ? 'Accès WAI à activer auprès de l’administrateur' : 'Accès refusé pour ce joueur ou cette alliance. Contactez l’administrateur.';
            reject(response.status === 401 ? Object.assign(new Error(message), { code: 'auth', status: 401 }) : responseAccessError(response));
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
    if (accessPaused) throw accessFailure || accessError();
    if (refusedScopes.has(scopeKey)) throw Object.assign(new Error(refusedScopes.get(scopeKey)), { code: 'auth' });
    if (registeredScopes.has(scopeKey) && Date.now() < (registrationExpires.get(scopeKey) || 0)) return allianceKey;
    let pending = registrationPromises.get(scopeKey);
    if (!pending) {
      pending = (async () => {
        const generation = accessGeneration;
        const token = await credentialToken();
        const response = await registerInstallation(token, player, alliance);
        if (accessPaused || generation !== accessGeneration || accountFrom(document)?.id !== player.id) throw accessFailure || accessError();
        if (response.source_player_id !== player.id) throw new Error('Identité WAI incohérente');
        if (response.alliance_key !== allianceKey) throw Object.assign(new Error('Configuration'), { code: 'configuration', retrySeconds: 30 });
        const nextContext = { source_player_id: player.id, alliance_key: allianceKey, membership_revision: response.membership_revision ?? null };
        if (collectionContext && JSON.stringify(collectionContext) !== JSON.stringify(nextContext)) {
          accessGeneration++;
          lastSimulation = null;
          closeStatsView();
          document.querySelectorAll('.wai-injected-report, .waar-sim-link, .wai-report-status, .wai-army-composition').forEach(node => node.remove());
        }
        collectionContext = nextContext;
        const playerScopePrefix = `${player.id}:`;
        for (const registeredScope of registeredScopes) {
          if (registeredScope.startsWith(playerScopePrefix) && registeredScope !== scopeKey) {
            registeredScopes.delete(registeredScope);
          }
        }
        registeredScopes.add(scopeKey);
        registrationExpires.set(scopeKey, Date.now() + 30000);
        return allianceKey;
      })();
      registrationPromises.set(scopeKey, pending);
    }
    try {
      return await pending;
    } catch (error) {
      if (['auth', 'configuration', 'update'].includes(error?.code)) {
        if (!error.retrySeconds) refusedScopes.set(scopeKey, error.message);
        pauseForAccessError(error);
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
    const generation = accessGeneration;
    const onload = options.onload;
    GM.xmlHttpRequest({ ...options, onload: response => {
      if (!sessionIdentityValid() || sourcePlayer?.id !== playerId || generation !== accessGeneration) return reject(accessFailure || accessError());
      if ([401, 403, 409, 426].includes(response.status) || response.status === 503 && responseAccessError(response).code === 'configuration') {
        const error = responseAccessError(response);
        if (error.serverCode === 'collection_context_stale') return reject(Object.assign(error, { code: 'stale_batch' }));
        const key = sourceAlliance?.id ? `id:${sourceAlliance.id}` : `solo:${playerId}`;
        if (!error.retrySeconds) refusedScopes.set(`${playerId}:${key}`, error.message);
        pauseForAccessError(error);
        return reject(error);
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
      journalBackfillComplete: state.journalBackfillComplete ?? false,
      lastAlliance: state.lastAlliance ?? null
    };
  }

  async function loadQueue(playerId) {
    const queue = await GM.getValue(storageKey(QUEUE_KEY_PREFIX, playerId), []);
    // Pre-sync queues have no reliable alliance context: keep them quarantined.
    return Array.isArray(queue) ? queue.map(item => item.event ? item : { event: item, collection_context: null }) : [];
  }

  function sameCollectionContext(first, second) {
    return first && second && first.source_player_id === second.source_player_id
      && first.alliance_key === second.alliance_key && first.membership_revision === second.membership_revision;
  }

  function legacyQueueItem(item, context) {
    if (item.quarantined || !context?.membership_revision) return false;
    const previous = item.collection_context;
    return !previous || (previous.membership_revision == null
      && previous.source_player_id === context.source_player_id
      && previous.alliance_key === context.alliance_key);
  }

  async function recoverLegacyQueue(player, alliance) {
    return queueLock(player.id, async () => {
      await ensureRegistered(player, alliance);
      if (!sessionIdentityValid() || collectionContext?.source_player_id !== player.id) throw accessError();
      const context = { ...collectionContext };
      const generation = accessGeneration;
      const queue = await loadQueue(player.id);
      const legacy = queue.filter(item => legacyQueueItem(item, context));
      if (!legacy.length) return false;
      const destination = alliance.name || (alliance.id ? `alliance #${alliance.id}` : 'compte sans alliance');
      if (!window.confirm(`${legacy.length} ancienne(s) contribution(s) seront envoyées pour ${destination}. Confirmez-vous ne pas avoir changé d’alliance depuis leur collecte ? En cas de doute, annulez.`)) return false;
      // Preserve the original lots locally before attaching the explicitly confirmed context.
      await GM.setValue(`${storageKey(QUEUE_KEY_PREFIX, player.id)}:legacy-backup:${Date.now()}`, { saved_at: now(), items: legacy });
      if (!sessionIdentityValid() || generation !== accessGeneration || !sameCollectionContext(context, collectionContext)) throw accessError();
      await GM.setValue(storageKey(QUEUE_KEY_PREFIX, player.id), queue.map(item => legacyQueueItem(item, context)
        ? { ...item, collection_context: { ...context } } : item));
      legacyQueueCount = 0;
      heldQueueCount = queue.filter(item => !legacyQueueItem(item, context)
        && (item.quarantined || !sameCollectionContext(item.collection_context, context))).length;
      return true;
    });
  }

  async function queueLock(playerId, operation) {
    return typeof navigator !== 'undefined' && navigator.locks
      ? navigator.locks.request(`wai-queue:${playerId}`, operation) : operation();
  }

  async function enqueue(events, playerId, context = collectionContext) {
    if (!events.length) return;
    await queueLock(playerId, async () => {
      const queue = await loadQueue(playerId);
      const ids = new Set(queue.map(item => item.event.event_id));
      for (const event of events) if (!ids.has(event.event_id)) {
        queue.push({ event, collection_context: context ? { ...context } : null });
        ids.add(event.event_id);
      }
      // Never silently discard old lots to make room for new ones.
      await GM.setValue(storageKey(QUEUE_KEY_PREFIX, playerId), queue);
      if (queue.length > MAX_QUEUE) throw new Error('File WAI pleine : lots conservés, revue nécessaire.');
    });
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
