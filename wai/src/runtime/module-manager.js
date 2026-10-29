  let activeWaiModule = null;
  let pendingWaiModule = null;
  let moduleDiscoveryGeneration = 0;
  let moduleRefreshTimer = null;
  let collectorModule = null;
  let collectorLoadGeneration = 0;

  function deactivateCollectorModule() {
    collectorLoadGeneration++;
    if (collectorModule) {
      collectorModule.controller.abort();
      try { collectorModule.cleanup?.(); } catch (_) { console.warn('[WAI collector] Nettoyage incomplet'); }
      collectorModule = null;
    }
    collectorRuntime = null;
  }

  async function refreshCollectorModule() {
    const player = accountFrom(document);
    if (!player || player.id !== sourcePlayer?.id || accessPaused) { deactivateCollectorModule(); return; }
    let generation = ++collectorLoadGeneration;
    const controller = new AbortController();
    const current = () => generation === collectorLoadGeneration && !controller.signal.aborted
      && accountFrom(document)?.id === player.id && !accessPaused;
    try {
      const token = await credentialToken();
      const catalog = await moduleRequest('?schema=3', token, controller.signal);
      if (!current()) return;
      if (catalog.status !== 200) {
        if ([401, 403, 426].includes(catalog.status)) throw responseAccessError(catalog);
        throw new Error('Catalogue indisponible');
      }
      const discovery = JSON.parse(catalog.responseText);
      if (!discovery?.ok || discovery.schema_version !== 3 || !Array.isArray(discovery.modules)) {
        throw new Error('Catalogue incompatible');
      }
      const descriptor = discovery.modules.find(item => item?.id === 'wai-collector');
      if (!descriptor) {
        deactivateCollectorModule();
        waiStatus = { connection: { status: 'configuration_error', message: 'Collecte non autorisée pour ce compte.' } };
        renderWaiPanel(waiStatus);
        return;
      }
      if (descriptor.surface !== 'background' || descriptor.host_contract_version !== 4
        || !/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,63}$/.test(descriptor.version ?? '')
        || !/^[a-f0-9]{64}$/.test(descriptor.sha256 ?? '') || descriptor.role !== 'collector') {
        throw new Error('Descripteur de collecte incompatible');
      }
      if (collectorModule?.version === descriptor.version && collectorModule.sha256 === descriptor.sha256
        && collectorModule.playerId === player.id) return;
      const code = await moduleRequest(`/${descriptor.id}/${descriptor.version}/code`, token, controller.signal);
      if (!current()) return;
      if (code.status !== 200 || !/^content-type:\s*(?:text|application)\/javascript(?:\s*;[^\r\n]*)?\s*$/im.test(code.responseHeaders ?? '')) {
        throw new Error('Code de collecte indisponible');
      }
      const loaded = await importWaiModule(code.responseText, descriptor, controller.signal);
      if (!current()) return;
      deactivateCollectorModule();
      generation = collectorLoadGeneration;
      const active = () => !controller.signal.aborted
        && accountFrom(document)?.id === player.id;
      const assertActive = () => { if (!active()) throw new DOMException('Collecte annulée', 'AbortError'); };
      const host = Object.freeze({
        playerId: player.id, playerName: player.name, signal: controller.signal, maxQueue: MAX_QUEUE,
        current: active,
        ready: async () => { if (accessPaused && !await resumeWaiAccess()) throw accessFailure || accessError(); await credentialToken(); },
        generation: () => accessGeneration,
        context: () => collectionContext ? { ...collectionContext } : null,
        loadState: () => { assertActive(); return loadState(player.id); },
        saveState: state => { assertActive(); return GM.setValue(storageKey(STATE_KEY_PREFIX, player.id), state); },
        loadQueue: () => { assertActive(); return loadQueue(player.id); },
        enqueue: (events, context) => { assertActive(); return enqueue(events, player.id, context); },
        flush: (currentPlayer, alliance) => { assertActive(); return flush(currentPlayer, alliance); },
        refreshStatus: () => { assertActive(); return refreshWaiStatus(); },
        register: (currentPlayer, alliance) => { assertActive(); return ensureRegistered(currentPlayer, alliance); },
        retryActivationCleanup: currentPlayer => { assertActive(); return retryActivationCleanup(currentPlayer); },
        publish: values => {
          if (!active()) return;
          if (values.player) sourcePlayer = values.player;
          if (values.alliance) sourceAlliance = values.alliance;
          if ('army' in values) sourceArmy = values.army;
          if ('weather' in values) sourceWeather = values.weather;
          if ('barracks' in values) sourceBarracks = values.barracks;
        },
        allianceChanged: () => {
          assertActive();
          accessGeneration++; registeredScopes.clear(); registrationExpires.clear();
          sourceArmy = null; closeStatsView(); clearContextualModules();
          document.querySelectorAll('.wai-injected-report, [data-wai-module-control], .wai-report-status, .wai-army-composition').forEach(node => node.remove());
        },
        decorate: () => { if (!active()) return; renderArmyComposition(); void decorateReportAcks(); },
        onError: async error => {
          if (await needsAutomaticActivation(error)) await startAutomaticActivation();
          else if (!['auth', 'configuration', 'update'].includes(error?.code)) console.warn('[WAI collector]', error);
        },
        bind: runtime => { if (active()) collectorRuntime = runtime; },
        unbind: () => { collectorRuntime = null; },
        request: async (operation, options) => {
          if (!active() || !/^[a-z][a-z0-9-]{0,31}$/.test(operation) || options?.method !== 'POST') throw accessError();
          const authorized = await authorizedToken();
          const response = await moduleRequest(`/${descriptor.id}/api/${operation}`, authorized, controller.signal, options);
          if (!active()) throw accessError();
          if ([401, 403, 409, 426].includes(response.status)) {
            const error = responseAccessError(response);
            if (error.serverCode === 'collection_context_stale') throw Object.assign(error, { code: 'stale_batch' });
            pauseForAccessError(error);
            throw error;
          }
          if (response.status < 200 || response.status >= 300) throw new Error(`API Waar : HTTP ${response.status}`);
          return JSON.parse(response.responseText);
        }
      });
      const cleanup = await loaded.mount(host);
      if (!active()) { cleanup?.(); return; }
      if (typeof cleanup !== 'function') throw new Error('Nettoyage de collecte manquant');
      collectorModule = { ...descriptor, playerId: player.id, controller, cleanup };
    } catch (error) {
      controller.abort();
      if (generation !== collectorLoadGeneration || error?.name === 'AbortError') return;
      if (await needsAutomaticActivation(error)) { await startAutomaticActivation(); return; }
      if (['auth', 'configuration', 'update'].includes(error?.code)) { pauseForAccessError(error); return; }
      if (collectorModule) {
        console.warn('[WAI collector] Revalidation indisponible ; module courant conservé');
        return;
      }
      deactivateCollectorModule();
      waiStatus = { connection: { status: 'configuration_error', message: 'Module de collecte indisponible. Contributions conservées.' } };
      renderWaiPanel(waiStatus);
      console.warn('[WAI collector] Chargement refusé ou indisponible');
    }
  }

  function deactivateWaiModules() {
    moduleDiscoveryGeneration++;
    pendingWaiModule?.controller.abort();
    pendingWaiModule?.root?.remove();
    pendingWaiModule = null;
    if (!activeWaiModule) return;
    activeWaiModule.controller.abort();
    try { activeWaiModule.cleanup?.(); } catch (_) { console.warn('[WAI modules] Nettoyage incomplet'); }
    activeWaiModule.root.remove();
    activeWaiModule = null;
  }

  // Only paths constructed here may carry a credential. Discovery never supplies a URL.
  function moduleRequest(path, token, signal, options = {}) {
    return new Promise((resolve, reject) => {
      const expected = new URL(MODULE_DISCOVERY_API_URL + path);
      let request;
      let settled = false;
      const finish = (operation, value) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', abort);
        operation(value);
      };
      const abort = () => {
        finish(reject, new DOMException('Module annulé', 'AbortError'));
        request?.abort?.();
      };
      if (signal.aborted) { abort(); return; }
      signal.addEventListener('abort', abort, { once: true });
      const method = options.method ?? 'GET';
      const headers = { Authorization: `Bearer ${token}` };
      if (options.body !== undefined) headers['Content-Type'] = 'application/json';
      request = GM.xmlHttpRequest({
        method, url: expected.href, headers,
        ...(options.body === undefined ? {} : { data: JSON.stringify(options.body) }),
        anonymous: true, redirect: 'error', timeout: 15000,
        onload: response => {
          // Userscripts Safari exposes responseURL; Tampermonkey uses finalUrl.
          // Require explicit matching evidence and reject conflicting URL fields.
          const finalUrls = [response.finalUrl, response.responseURL].filter(url => url !== undefined);
          if (!finalUrls.length || finalUrls.some(url => url !== expected.href)) {
            finish(reject, new Error('Redirection de module refusée'));
          } else if (typeof response.responseText !== 'string' || response.responseText.length > 262144) {
            finish(reject, new Error('Réponse de module trop volumineuse ou invalide'));
          } else {
            finish(resolve, response);
          }
        },
        onerror: () => finish(reject, new Error('Transport de module indisponible')),
        ontimeout: () => finish(reject, new Error('Délai de module dépassé')),
        onabort: () => finish(reject, new DOMException('Module annulé', 'AbortError'))
      });
    });
  }

  function authorizedModuleDescriptor(discovery) {
    if (!discovery?.ok || discovery.schema_version !== 2
      || discovery.host_contract_version !== MODULE_HOST_CONTRACT_VERSION
      || !Array.isArray(discovery.modules) || discovery.modules.length > 1) {
      throw new Error('Contrat de découverte incompatible');
    }
    if (!discovery.modules.length) return null;
    const descriptor = discovery.modules[0];
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(descriptor?.id ?? '')
      || !/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,63}$/.test(descriptor?.version ?? '')
      || descriptor.host_contract_version !== MODULE_HOST_CONTRACT_VERSION
      || !/^[a-f0-9]{64}$/.test(descriptor?.sha256 ?? '')
      || typeof descriptor.role !== 'string' || descriptor.role.length > 64) {
      throw new Error('Descripteur de module incompatible');
    }
    return descriptor;
  }

  async function importWaiModule(source, descriptor, signal) {
    const bytes = new TextEncoder().encode(source);
    if (bytes.byteLength > 262144) throw new Error('Module trop volumineux');
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    if (hash !== descriptor.sha256) throw new Error('Intégrité du module invalide');
    if (signal.aborted) throw new DOMException('Module annulé', 'AbortError');
    const url = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
    try {
      // Native ESM only. A CSP rejection is a failure, never a reason to inject a script.
      const namespace = await import(url);
      if (signal.aborted) throw new DOMException('Module annulé', 'AbortError');
      const module = namespace.default;
      if (module?.id !== descriptor.id || module.version !== descriptor.version
        || module.hostContractVersion !== descriptor.host_contract_version || typeof module.mount !== 'function') {
        throw new Error('Exports du module incompatibles');
      }
      return module;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function refreshAuthorizedModules() {
    const player = accountFrom(document);
    if (!player?.id || player.id !== sourcePlayer?.id) { deactivateWaiModules(); return; }
    const generation = ++moduleDiscoveryGeneration;
    pendingWaiModule?.controller.abort();
    pendingWaiModule?.root?.remove();
    const pending = { controller: new AbortController(), root: null };
    pendingWaiModule = pending;
    const { signal } = pending.controller;
    const current = () => !signal.aborted && generation === moduleDiscoveryGeneration
      && accountFrom(document)?.id === player.id;
    try {
      const token = await credentialToken();
      if (!current()) return;
      const response = await moduleRequest('', token, signal);
      if (response.status !== 200) throw new Error(`Module indisponible : HTTP ${response.status}`);
      if (!current()) return;
      const descriptor = authorizedModuleDescriptor(JSON.parse(response.responseText));
      if (!descriptor) { deactivateWaiModules(); return; }
      if (activeWaiModule?.id === descriptor.id && activeWaiModule.version === descriptor.version
        && activeWaiModule.sha256 === descriptor.sha256 && activeWaiModule.role === descriptor.role
        && activeWaiModule.playerId === player.id) return;
      if (activeWaiModule) {
        activeWaiModule.controller.abort();
        try { activeWaiModule.cleanup?.(); } finally { activeWaiModule.root.remove(); activeWaiModule = null; }
      }
      const code = await moduleRequest(`/${descriptor.id}/${descriptor.version}/code`, token, signal);
      if (code.status !== 200) throw new Error(`Module indisponible : HTTP ${code.status}`);
      if (!current()) return;
      if (!/^content-type:\s*(?:text|application)\/javascript(?:\s*;[^\r\n]*)?\s*$/im.test(code.responseHeaders ?? '')) {
        throw new Error('Type de module invalide');
      }
      const module = await importWaiModule(code.responseText, descriptor, signal);
      if (!current()) return;
      const panelBody = document.querySelector('#wai-panel .wai-panel-body');
      if (!panelBody) throw new Error('Surface WAI indisponible');
      const root = document.createElement('div');
      pending.root = root;
      root.className = 'wai-module-root';
      root.dataset.waiModule = descriptor.id;
      panelBody.append(root);
      const cleanup = await module.mount(Object.freeze({
        contractVersion: MODULE_HOST_CONTRACT_VERSION, root, signal,
        playerId: player.id, role: descriptor.role,
        getProof: async () => {
          const response = await moduleRequest(`/${descriptor.id}/proof`, token, signal);
          if (response.status !== 200) throw new Error(`Preuve indisponible : HTTP ${response.status}`);
          const proof = JSON.parse(response.responseText);
          if (!proof?.ok || proof.module !== descriptor.id || proof.module_version !== descriptor.version
            || proof.host_contract_version !== MODULE_HOST_CONTRACT_VERSION
            || proof.player_id !== player.id || proof.role !== descriptor.role) throw new Error('Preuve de module incompatible');
          return Object.freeze({ playerId: proof.player_id, role: proof.role });
        },
        request: async (operation, options = {}) => {
          if (!/^[a-z][a-z0-9-]{0,31}$/.test(operation)
            || !options || typeof options !== 'object' || !['GET', 'POST'].includes(options.method ?? 'GET')) {
            throw new Error('Requête de module invalide');
          }
          const query = new URLSearchParams();
          for (const [key, value] of Object.entries(options.query ?? {})) {
            if (!/^[a-z][a-z0-9_]{0,31}$/.test(key) || !['string', 'number', 'boolean'].includes(typeof value)) {
              throw new Error('Paramètre de module invalide');
            }
            query.set(key, String(value));
          }
          const suffix = query.size ? `?${query}` : '';
          const response = await moduleRequest(`/${descriptor.id}/api/${operation}${suffix}`, token, signal,
            { method: options.method ?? 'GET', body: options.body });
          let payload;
          try { payload = JSON.parse(response.responseText); } catch { throw new Error('Réponse de module invalide'); }
          if (response.status < 200 || response.status >= 300 || !payload?.ok) {
            const error = new Error(payload?.error?.message ?? `Module indisponible : HTTP ${response.status}`);
            error.code = payload?.error?.code ?? 'module_error'; error.status = response.status; error.payload = payload;
            throw error;
          }
          return payload;
        }
      }));
      if (!current()) { pending.controller.abort(); cleanup?.(); root.remove(); return; }
      activeWaiModule = { ...descriptor, playerId: player.id, root, controller: pending.controller, cleanup };
    } catch (error) {
      pending.controller.abort();
      pending.root?.remove();
      if (generation !== moduleDiscoveryGeneration || error?.name === 'AbortError') return;
      deactivateWaiModules();
      // Never log a downloaded source, credential, or raw transport response.
      console.warn('[WAI modules] Chargement refusé ou indisponible');
    } finally {
      if (pendingWaiModule === pending) pendingWaiModule = null;
    }
  }

  function startWaiModuleManager() {
    if (moduleRefreshTimer) return;
    void refreshAuthorizedModules();
    void refreshRemoteViewCatalog();
    void refreshCollectorModule();
    moduleRefreshTimer = window.setInterval(() => {
      void refreshAuthorizedModules();
      void refreshRemoteViewCatalog();
      void refreshCollectorModule();
      void revalidateStatsView();
    }, MODULE_DISCOVERY_REFRESH_MS);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        void refreshAuthorizedModules();
        void refreshRemoteViewCatalog();
        void refreshCollectorModule();
        void revalidateStatsView();
      }
    });
    window.addEventListener('pagehide', () => { deactivateWaiModules(); deactivateCollectorModule(); clearContextualModules(); closeStatsView(); }, { once: true });
  }
