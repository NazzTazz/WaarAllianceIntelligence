  // Discovery advertises first-party views; executable code stays lazy.
  let statsViewController = null;
  let statsViewCleanup = null;
  let statsViewDescriptor = null;
  let statsViewGeneration = 0;
  let statsHiddenSiblings = [];
  let remoteCatalogGeneration = 0;
  const contextualModules = new Map();

  function clearContextualModules() {
    for (const active of contextualModules.values()) {
      active.controller.abort();
      try { active.cleanup?.(); } catch (_) { console.warn('[WAI modules] Nettoyage incomplet'); }
      active.root.remove();
    }
    contextualModules.clear();
  }

  function closeStatsView() {
    statsViewGeneration++;
    statsViewController?.abort();
    statsViewController = null;
    try { statsViewCleanup?.(); } catch (_) { console.warn('[WAI modules] Nettoyage incomplet'); }
    statsViewCleanup = null;
    statsViewDescriptor = null;
    document.querySelector('#wai-stats-view')?.remove();
    statsHiddenSiblings.forEach(({ element, hidden }) => { element.hidden = hidden; });
    statsHiddenSiblings = [];
    document.querySelectorAll('.wai-stats-nav-link,.wai-dynamic-nav-link')
      .forEach(link => link.classList.remove('active'));
    const nativeActive = document.querySelector('.wai-native-nav-link');
    nativeActive?.classList.add('active');
    nativeActive?.classList.remove('wai-native-nav-link');
  }

  function showStatsFailure(root, message) {
    const moduleId = root.dataset.waiModule;
    root.replaceChildren();
    const notice = document.createElement('p');
    notice.className = 'wai-stats-failure';
    notice.setAttribute('role', 'alert');
    notice.textContent = message;
    const retry = document.createElement('button');
    retry.type = 'button'; retry.textContent = 'Réessayer';
    retry.addEventListener('click', () => { closeStatsView(); void openRemoteView(moduleId); });
    const back = document.createElement('button');
    back.type = 'button'; back.textContent = 'Retour'; back.addEventListener('click', closeStatsView);
    root.append(notice, retry, back);
  }

  function viewDescriptors(discovery) {
    if (!discovery?.ok || discovery.schema_version !== 3 || discovery.host_contract_version !== 3
      || !Array.isArray(discovery.modules) || discovery.modules.length > 8
      || new Set(discovery.modules.map(item => item?.id)).size !== discovery.modules.length) {
      throw new Error('Catalogue de modules incompatible');
    }
    const views = discovery.modules.filter(item => ['menu', 'contextual'].includes(item?.surface));
    for (const descriptor of views) {
      if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(descriptor.id ?? '')
        || !/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,63}$/.test(descriptor.version ?? '')
        || descriptor.host_contract_version !== 3
        || !/^[a-f0-9]{64}$/.test(descriptor.sha256 ?? '')
        || typeof descriptor.role !== 'string' || descriptor.role.length > 64
        || typeof descriptor.label !== 'string' || !descriptor.label.trim()
        || descriptor.label.length > 32) throw new Error('Descripteur de vue incompatible');
    }
    return views;
  }

  async function requestViewDescriptors(token, signal) {
    const response = await moduleRequest('?schema=3', token, signal);
    if (response.status !== 200) throw new Error(`Catalogue de modules : HTTP ${response.status}`);
    return viewDescriptors(JSON.parse(response.responseText));
  }

  async function syncContextualModules(descriptors, token, generation) {
    const offered = descriptors.filter(item => item.surface === 'contextual');
    for (const [id, active] of contextualModules) {
      const replacement = offered.find(item => item.id === id);
      if (replacement?.version === active.version && replacement.sha256 === active.sha256 && active.root.isConnected) continue;
      active.controller.abort();
      try { active.cleanup?.(); } catch (_) { console.warn('[WAI modules] Nettoyage incomplet'); }
      active.root.remove(); contextualModules.delete(id);
    }
    for (const descriptor of offered) {
      if (contextualModules.has(descriptor.id)) continue;
      const controller = new AbortController();
      const current = () => !controller.signal.aborted
        && accountFrom(document)?.id === sourcePlayer?.id;
      let root;
      try {
        const response = await moduleRequest(`/${descriptor.id}/${descriptor.version}/code`, token, controller.signal);
        if (generation !== remoteCatalogGeneration || !current()) return;
        if (response.status !== 200 || !/^content-type:\s*(?:text|application)\/javascript(?:\s*;[^\r\n]*)?\s*$/im.test(response.responseHeaders ?? '')) {
          throw new Error('Module contextuel indisponible');
        }
        const loaded = await importWaiModule(response.responseText, descriptor, controller.signal);
        if (generation !== remoteCatalogGeneration || !current()) return;
        const panelBody = document.querySelector('#wai-panel .wai-panel-body');
        if (!panelBody) throw new Error('Panneau WAI indisponible');
        root = document.createElement('section');
        root.className = 'wai-contextual-module'; root.hidden = true;
        root.dataset.waiModule = descriptor.id;
        const stats = panelBody.querySelector('.wai-stats');
        if (stats) stats.before(root); else panelBody.append(root);
        const cleanup = await loaded.mount(Object.freeze({
          contractVersion: 3, root, signal: controller.signal, playerId: sourcePlayer.id,
          request: async (operation, options = {}) => {
            if (!current() || !/^[a-z][a-z0-9-]{0,31}$/.test(operation)
              || !['GET', 'POST'].includes(options.method ?? 'GET')) throw new Error('Requête de module invalide');
            const authorized = await credentialToken();
            const reply = await moduleRequest(`/${descriptor.id}/api/${operation}`, authorized, controller.signal,
              { method: options.method ?? 'GET', body: options.body });
            if (!current()) throw new DOMException('Module annulé', 'AbortError');
            let payload;
            try { payload = JSON.parse(reply.responseText); } catch { throw new Error('Réponse de module invalide'); }
            if (reply.status < 200 || reply.status >= 300 || !payload?.ok) {
              throw new Error(payload?.error?.message || `Module indisponible : HTTP ${reply.status}`);
            }
            return payload;
          }
        }));
        if (generation !== remoteCatalogGeneration || !current()) { cleanup?.(); root.remove(); return; }
        if (typeof cleanup !== 'function') throw new Error('Nettoyage de module manquant');
        contextualModules.set(descriptor.id, { ...descriptor, root, controller, cleanup });
      } catch (_) {
        controller.abort(); root?.remove();
        if (generation === remoteCatalogGeneration) console.warn('[WAI modules] Chargement contextuel indisponible');
      }
    }
  }

  function showRemoteViewNavigation(descriptors) {
    const menu = document.querySelector('#menu_principal');
    if (!menu) return;
    menu.querySelectorAll('.wai-dynamic-nav-item').forEach(item => item.remove());
    for (const descriptor of descriptors.filter(item => item.surface === 'menu')) {
      if (descriptor.id === 'wai-stats') continue; // The original Stats entry also opens from panel charts.
      const item = document.createElement('li');
      item.className = 'nav-item dropdown wai-dynamic-nav-item';
      const link = document.createElement('a');
      link.className = 'nav-link wai-dynamic-nav-link';
      link.href = `#${descriptor.id}`;
      link.dataset.waiModuleId = descriptor.id;
      link.textContent = descriptor.label;
      if (document.querySelector('#wai-stats-view')?.dataset.waiModule === descriptor.id) link.classList.add('active');
      link.addEventListener('click', event => { event.preventDefault(); void openRemoteView(descriptor.id); });
      item.append(link); menu.append(item);
    }
  }

  async function refreshRemoteViewCatalog() {
    if (!sessionIdentityValid()) { clearContextualModules(); return; }
    const generation = ++remoteCatalogGeneration;
    const controller = new AbortController();
    try {
      const token = await credentialToken();
      const descriptors = await requestViewDescriptors(token, controller.signal);
      if (generation === remoteCatalogGeneration && accountFrom(document)?.id === sourcePlayer?.id) {
        showRemoteViewNavigation(descriptors);
        await syncContextualModules(descriptors, token, generation);
      }
    } catch (_) {
      // Optional navigation cannot interrupt collection or activation.
      if (generation === remoteCatalogGeneration) { showRemoteViewNavigation([]); clearContextualModules(); }
    }
  }

  async function revalidateStatsView() {
    if (!statsViewDescriptor || !statsViewController || statsViewController.signal.aborted) return;
    const controller = statsViewController;
    try {
      if (accountFrom(document)?.id !== sourcePlayer?.id) throw new Error('Compte changé');
      const token = await credentialToken();
      const descriptor = (await requestViewDescriptors(token, controller.signal))
        .find(item => item.id === statsViewDescriptor.id);
      if (controller !== statsViewController) return;
      if (!descriptor || descriptor.sha256 !== statsViewDescriptor.sha256 || descriptor.version !== statsViewDescriptor.version) {
        throw new Error('Ce module a changé ; rouvrez la vue pour charger sa nouvelle version.');
      }
    } catch (error) {
      if (controller !== statsViewController || error?.name === 'AbortError') return;
      controller.abort();
      try { statsViewCleanup?.(); } catch (_) { console.warn('[WAI modules] Nettoyage incomplet'); }
      statsViewCleanup = null; statsViewDescriptor = null;
      const root = document.querySelector('#wai-stats-view');
      if (root) showStatsFailure(root, error?.message || 'Statistiques momentanément indisponibles.');
    }
  }

  async function openRemoteView(moduleId) {
    const existing = document.querySelector('#wai-stats-view');
    if (existing?.dataset.waiModule === moduleId) {
      existing.scrollIntoView?.({ block: 'start', behavior: 'smooth' }); return;
    }
    if (existing) closeStatsView();
    const content = document.querySelector('#contenu_connecte');
    const menu = document.querySelector('#menu_principal');
    if (!menu || !content || !sessionIdentityValid()) return;
    document.dispatchEvent(new Event('wai:content-view-opening'));
    const nativeActive = menu.querySelector('.nav-link.active:not(.wai-stats-nav-link):not(.wai-dynamic-nav-link)');
    nativeActive?.classList.add('wai-native-nav-link'); nativeActive?.classList.remove('active');
    const link = moduleId === 'wai-stats' ? menu.querySelector('.wai-stats-nav-link')
      : [...menu.querySelectorAll('.wai-dynamic-nav-link')].find(item => item.dataset.waiModuleId === moduleId);
    link?.classList.add('active');
    const root = document.createElement('section');
    root.id = 'wai-stats-view';
    root.className = 'col-12 wai-stats-view';
    root.dataset.waiModule = moduleId;
    root.setAttribute('aria-label', link?.textContent || 'Module Waar Alliance Intelligence');
    root.textContent = 'Chargement du module WAI…';
    statsHiddenSiblings = [...content.children]
      .filter(element => element !== menu && element.id !== 'menu_joueur')
      .map(element => ({ element, hidden: element.hidden }));
    statsHiddenSiblings.forEach(({ element }) => { element.hidden = true; });
    menu.insertAdjacentElement('afterend', root);
    const generation = ++statsViewGeneration;
    const controller = new AbortController();
    statsViewController = controller;
    const { signal } = controller;
    const current = () => !signal.aborted && generation === statsViewGeneration
      && accountFrom(document)?.id === sourcePlayer?.id;
    try {
      const token = await credentialToken();
      if (!current()) return;
      const descriptor = (await requestViewDescriptors(token, signal)).find(item => item.id === moduleId);
      if (!descriptor || descriptor.surface !== 'menu') throw new Error('Module non autorisé ou indisponible');
      if (!current()) return;
      const response = await moduleRequest(`/${descriptor.id}/${descriptor.version}/code`, token, signal);
      if (response.status !== 200) throw new Error(`Module indisponible : HTTP ${response.status}`);
      if (!/^content-type:\s*(?:text|application)\/javascript(?:\s*;[^\r\n]*)?\s*$/im.test(response.responseHeaders ?? '')) {
        throw new Error('Type de module invalide');
      }
      const loaded = await importWaiModule(response.responseText, descriptor, signal);
      if (!current()) return;
      const host = {
        contractVersion: 3, root, signal, playerName: sourcePlayer?.name || '',
        playerId: sourcePlayer?.id,
        close: closeStatsView,
        request: async (operation, options = {}) => {
          if (!current() || !/^[a-z][a-z0-9-]{0,31}$/.test(operation)
            || !options || typeof options !== 'object'
            || !['GET', 'POST'].includes(options.method ?? 'GET')) throw new Error('Requête de module invalide');
          const query = new URLSearchParams();
          for (const [key, value] of Object.entries(options.query ?? {})) {
            if (!/^[a-z][a-z0-9_]{0,31}$/.test(key) || !['string', 'number', 'boolean'].includes(typeof value)) {
              throw new Error('Paramètre de module invalide');
            }
            query.set(key, String(value));
          }
          const response = await moduleRequest(`/${descriptor.id}/api/${operation}${query.size ? `?${query}` : ''}`,
            token, signal, { method: options.method ?? 'GET', body: options.body });
          if (!current()) throw new DOMException('Vue annulée', 'AbortError');
          let payload;
          try { payload = JSON.parse(response.responseText); } catch { throw new Error('Réponse de module invalide'); }
          if (response.status < 200 || response.status >= 300 || !payload?.ok) {
            throw new Error(payload?.error?.message || `Module indisponible : HTTP ${response.status}`);
          }
          return payload;
        },
        ...(moduleId === 'wai-stats' ? { requestDetail: async period => {
          if (!current()) throw new DOMException('Vue annulée', 'AbortError');
          if (!['24h', '48h', '7d', '14d', '28d', '56d'].includes(period)) throw new Error('Période invalide');
          const response = await requestWaiStatus({
            schema_version: 1, action: 'evolution_detail', period,
            time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
            client: { version: CLIENT_VERSION }, source_player: sourcePlayer, source_alliance: sourceAlliance,
          });
          if (!current()) throw new DOMException('Vue annulée', 'AbortError');
          if (!response?.ok || !response.detail) throw new Error(response?.error || 'Historique indisponible');
          return response.detail;
        } } : {}),
      };
      const cleanup = await loaded.mount(Object.freeze(host));
      if (typeof cleanup !== 'function') throw new Error('Nettoyage de module manquant');
      if (!current()) { cleanup(); return; }
      statsViewCleanup = cleanup;
      statsViewDescriptor = descriptor;
    } catch (error) {
      if (!current() || error?.name === 'AbortError') return;
      controller.abort();
      showStatsFailure(root, error instanceof Error ? error.message : 'Statistiques indisponibles');
    }
  }

  function openStatsView() { return openRemoteView('wai-stats'); }
