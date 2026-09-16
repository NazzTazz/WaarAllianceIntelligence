  let activeWaiModule = null;
  let moduleDiscoveryRequest = null;
  let moduleDiscoveryGeneration = 0;
  let moduleRefreshTimer = null;
  let pendingWaiModule = null;

  function moduleRegistry() {
    return new Map([[WAI_ADMIN_MODULE.id, WAI_ADMIN_MODULE]]);
  }

  function deactivateWaiModules() {
    moduleDiscoveryGeneration++;
    moduleDiscoveryRequest?.abort?.();
    moduleDiscoveryRequest = null;
    pendingWaiModule?.controller.abort();
    pendingWaiModule?.root.remove();
    pendingWaiModule = null;
    if (!activeWaiModule) return;
    activeWaiModule.controller.abort();
    try { activeWaiModule.cleanup?.(); } catch (error) { console.warn('[WAI modules] nettoyage incomplet', error); }
    activeWaiModule.root.remove();
    activeWaiModule = null;
  }

  function discoverAuthorizedModules(token) {
    return new Promise((resolve, reject) => {
      const expectedUrl = new URL(MODULE_DISCOVERY_API_URL);
      const request = GM.xmlHttpRequest({
        method: 'GET',
        url: expectedUrl.href,
        headers: { Authorization: `Bearer ${token}` },
        anonymous: true,
        redirect: 'error',
        timeout: 15000,
        onload: response => {
          if (response.finalUrl) {
            const finalUrl = new URL(response.finalUrl);
            if (finalUrl.origin !== expectedUrl.origin || finalUrl.pathname !== expectedUrl.pathname) {
              reject(new Error('Redirection de découverte WAI refusée'));
              return;
            }
          }
          if (response.status === 401 || response.status === 403) {
            resolve({ ok: true, schema_version: 1, host_contract_version: MODULE_HOST_CONTRACT_VERSION, modules: [] });
            return;
          }
          if (response.status !== 200) {
            reject(new Error(`Découverte des modules WAI : HTTP ${response.status}`));
            return;
          }
          try { resolve(JSON.parse(response.responseText)); }
          catch (_) { reject(new Error('Réponse de découverte des modules WAI invalide')); }
        },
        onerror: () => reject(new Error('Découverte des modules WAI indisponible')),
        ontimeout: () => reject(new Error('Délai de découverte des modules WAI dépassé')),
        onabort: () => reject(Object.assign(new Error('Découverte des modules WAI annulée'), { code: 'aborted' }))
      });
      moduleDiscoveryRequest = request;
    });
  }

  function authorizedModuleDescriptor(discovery) {
    if (!discovery?.ok || discovery.schema_version !== 1 || !Array.isArray(discovery.modules)) {
      throw new Error('Contrat de découverte des modules WAI invalide');
    }
    if (discovery.host_contract_version !== MODULE_HOST_CONTRACT_VERSION || discovery.modules.length > 1) {
      throw new Error('Version du gestionnaire de modules WAI incompatible');
    }
    if (!discovery.modules.length) return null;
    const descriptor = discovery.modules[0];
    const module = moduleRegistry().get(descriptor?.id);
    if (!module || descriptor.version !== module.version || descriptor.host_contract_version !== module.hostContractVersion) {
      throw new Error('Module WAI inconnu ou incompatible');
    }
    if (!['administrator', 'maintainer'].includes(descriptor.role)) {
      throw new Error('Rôle de module WAI invalide');
    }
    return { descriptor, module };
  }

  function requestModuleProof(token, signal) {
    return new Promise((resolve, reject) => {
      const expectedUrl = new URL(MODULE_PROOF_API_URL);
      let settled = false;
      let abort = () => {};
      const finish = operation => value => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', abort);
        operation(value);
      };
      const succeed = finish(resolve);
      const fail = finish(reject);
      const request = GM.xmlHttpRequest({
        method: 'GET',
        url: expectedUrl.href,
        headers: { Authorization: `Bearer ${token}` },
        anonymous: true,
        redirect: 'error',
        timeout: 15000,
        onload: response => {
          if (response.finalUrl) {
            const finalUrl = new URL(response.finalUrl);
            if (finalUrl.origin !== expectedUrl.origin || finalUrl.pathname !== expectedUrl.pathname) {
              fail(new Error('Redirection du module WAI refusée'));
              return;
            }
          }
          if (response.status === 401 || response.status === 403) {
            fail(Object.assign(new Error('Module WAI non autorisé'), { code: 'module_forbidden' }));
            return;
          }
          if (response.status !== 200) {
            fail(new Error(`Preuve du module WAI : HTTP ${response.status}`));
            return;
          }
          try {
            const body = JSON.parse(response.responseText);
            if (!body?.ok || body.module !== WAI_ADMIN_MODULE.id || body.module_version !== WAI_ADMIN_MODULE.version
              || body.host_contract_version !== MODULE_HOST_CONTRACT_VERSION
              || !Number.isSafeInteger(body.player_id) || !['administrator', 'maintainer'].includes(body.role)) {
              throw new Error('Contrat de preuve du module WAI invalide');
            }
            succeed(Object.freeze({ playerId: body.player_id, role: body.role }));
          } catch (error) { fail(error); }
        },
        onerror: () => fail(new Error('Preuve du module WAI indisponible')),
        ontimeout: () => fail(new Error('Délai de preuve du module WAI dépassé')),
        onabort: () => fail(Object.assign(new Error('Preuve du module WAI annulée'), { code: 'aborted' }))
      });
      abort = () => {
        request?.abort?.();
        fail(Object.assign(new Error('Preuve du module WAI annulée'), { code: 'aborted' }));
      };
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
    });
  }

  async function refreshAuthorizedModules() {
    const player = accountFrom(document);
    if (!player?.id || player.id !== sourcePlayer?.id) {
      deactivateWaiModules();
      return;
    }
    let generation = ++moduleDiscoveryGeneration;
    moduleDiscoveryRequest?.abort?.();
    moduleDiscoveryRequest = null;
    pendingWaiModule?.controller.abort();
    pendingWaiModule?.root.remove();
    pendingWaiModule = null;
    let pending = null;
    try {
      const token = await credentialToken();
      const discovery = await discoverAuthorizedModules(token);
      if (generation !== moduleDiscoveryGeneration || accountFrom(document)?.id !== player.id) return;
      moduleDiscoveryRequest = null;
      const authorized = authorizedModuleDescriptor(discovery);
      if (!authorized) {
        deactivateWaiModules();
        return;
      }
      const { descriptor, module } = authorized;
      if (activeWaiModule?.id === module.id && activeWaiModule.version === module.version
        && activeWaiModule.role === descriptor.role && activeWaiModule.playerId === player.id) return;
      deactivateWaiModules();
      generation = moduleDiscoveryGeneration;
      const panelBody = document.querySelector('#wai-panel .wai-panel-body');
      if (!panelBody) throw new Error('Surface WAI indisponible pour le module');
      const root = document.createElement('div');
      root.className = 'wai-module-root';
      root.dataset.waiModule = module.id;
      panelBody.append(root);
      const controller = new AbortController();
      pending = { root, controller };
      pendingWaiModule = pending;
      const cleanup = await module.mount(Object.freeze({
        contractVersion: MODULE_HOST_CONTRACT_VERSION,
        root,
        signal: controller.signal,
        playerId: player.id,
        role: descriptor.role,
        getProof: () => requestModuleProof(token, controller.signal)
      }));
      if (generation !== moduleDiscoveryGeneration || accountFrom(document)?.id !== player.id) {
        controller.abort();
        cleanup?.();
        root.remove();
        return;
      }
      activeWaiModule = { id: module.id, version: module.version, role: descriptor.role, playerId: player.id, root, controller, cleanup };
      if (pendingWaiModule === pending) pendingWaiModule = null;
    } catch (error) {
      pending?.controller.abort();
      pending?.root.remove();
      if (pendingWaiModule === pending) pendingWaiModule = null;
      if (generation !== moduleDiscoveryGeneration || error?.code === 'aborted') return;
      moduleDiscoveryRequest = null;
      deactivateWaiModules();
      if (error?.code !== 'auth') console.warn('[WAI modules]', error instanceof Error ? error.message : error);
    }
  }

  function startWaiModuleManager() {
    if (moduleRefreshTimer) return;
    void refreshAuthorizedModules();
    moduleRefreshTimer = window.setInterval(() => void refreshAuthorizedModules(), MODULE_DISCOVERY_REFRESH_MS);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) void refreshAuthorizedModules();
    });
    window.addEventListener('pagehide', () => deactivateWaiModules(), { once: true });
  }
