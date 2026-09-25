  const ACTIVATION_API_URL = 'https://api.waar-tools.fr/v1/activation';
  const AUTO_ACTIVATION_ENABLED = true;
  const ACTIVATION_KEY_PREFIX = 'waar-alliance-intel:activation:v1';
  let activationRunning = false;
  let automaticActivationAttempted = false;
  let activationCleanupAttempted = false;

  async function activationMailbox(player) {
    const response = await fetch('/messages', { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(10000) });
    if (!response.ok || new URL(response.url).origin !== location.origin || new URL(response.url).pathname !== '/messages') throw new Error('Messagerie indisponible');
    const html = await response.text();
    if (html.length > 2000000) throw new Error('Messagerie trop volumineuse');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    if (accountFrom(doc)?.id !== player.id || accountFrom(document)?.id !== player.id) throw new Error('Compte changé');
    return doc;
  }

  function activationCleanupTarget(doc, challenge) {
    const matches = [...doc.querySelectorAll('.dm-conversation')].filter(thread => activationProof(thread, challenge, challenge.bot_player_id));
    if (matches.length !== 1) return null;
    const thread = matches[0];
    if (thread.querySelectorAll('.message').length !== 1 || norm(thread.querySelector('.dm-count')?.textContent) !== '1') return null;
    const id = thread.id.match(/^discussion-(\d+)$/)?.[1];
    const links = [...thread.querySelectorAll('a.dm-action[title="Quitter cette discussion"]')];
    const path = `/messages/leave_discussion/${id}`;
    return id && links.length === 1 && links[0].getAttribute('href') === path ? path : null;
  }

  async function retryActivationCleanup(player) {
    if (activationCleanupAttempted) return;
    const key = `${ACTIVATION_KEY_PREFIX}:${player.id}:cleanup`;
    const pending = await GM.getValue(key, null);
    if (!pending?.challenge || pending.challenge.bot_player_id === player.id) return;
    activationCleanupAttempted = true;
    try {
      if (await GM.getValue(`${CREDENTIAL_KEY}:${player.id}`, null) !== pending.candidate) return;
      const doc = await activationMailbox(player);
      const path = activationCleanupTarget(doc, pending.challenge);
      if (!path) { await GM.deleteValue(key); return; }
      // This is Waar's recipient-side leave action. Never use the bot session.
      if (accountFrom(document)?.id !== player.id) return;
      const response = await fetch(path, { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(10000) });
      if (!response.ok || new URL(response.url).origin !== location.origin) return;
      const after = await activationMailbox(player);
      if (!after.getElementById(`discussion-${path.split('/').at(-1)}`)) await GM.deleteValue(key);
    } catch (_) { /* Saved access remains valid; retry after the next navigation. */ }
  }

  function activationPanel(status, message = '') {
    waiStatus = { connection: { status, message } };
    renderWaiPanel(waiStatus);
  }

  async function startAutomaticActivation() {
    if (!AUTO_ACTIVATION_ENABLED) return;
    if (automaticActivationAttempted || activationRunning) return;
    automaticActivationAttempted = true;
    const player = accountFrom(document);
    if (!player) return;
    const expectedCredential = await GM.getValue(`${CREDENTIAL_KEY}:${player.id}`, null) ?? await GM.getValue(CREDENTIAL_KEY, null);
    blockWaiAccess('');
    await activateWai({ automatic: true, expectedCredential });
  }

  async function resumePendingActivation() {
    const player = accountFrom(document);
    if (!player) return false;
    const pending = await GM.getValue(`${ACTIVATION_KEY_PREFIX}:${player.id}`, null);
    if (!pending || !/^[0-9a-f]{64}$/.test(pending.candidate)) return false;
    if (accountFrom(document)?.id !== player.id) return false;
    await startAutomaticActivation();
    return true;
  }

  async function needsAutomaticActivation(error) {
    if (!AUTO_ACTIVATION_ENABLED) return false;
    if (error?.code !== 'auth') return false;
    if (!await credentialPromise) return true;
    // Only migrate the old shared storage slot automatically. An individually
    // provisioned, revoked credential remains refused until explicit recovery.
    return (error.status === 401 || error.serverCode === 'forbidden_scope')
      && !await GM.getValue(`${CREDENTIAL_KEY}:${accountFrom(document)?.id}`, null);
  }

  function activationProof(doc, challenge, botId) {
    const threads = doc.matches?.('.dm-conversation') ? [doc] : [...doc.querySelectorAll('.dm-conversation')].slice(0, 20);
    const nodes = threads.flatMap(thread => [...thread.querySelectorAll('.message')].slice(-30));
    const proofs = new Set();
    for (const node of nodes) {
      const authors = node.querySelectorAll('.username a[href]');
      if (authors.length !== 1 || authors[0].getAttribute('href') !== `/profil/${botId}`) continue;
      const bubble = node.querySelector('.bubble');
      if (!bubble || bubble.querySelector('a, blockquote, script, iframe, img, .quote, .forwarded') || [...bubble.querySelectorAll('*')].some(n => !['P', 'BR'].includes(n.tagName))) continue;
      const clone = bubble.cloneNode(true);
      clone.querySelectorAll('br').forEach(n => n.replaceWith('\n'));
      clone.querySelectorAll('p').forEach(n => n.append('\n'));
      const text = clone.textContent.trim().replace(/\r\n/g, '\n');
      const match = text.match(/^\[WAI-ACTIVATION-V1\]\s*\nChallenge: ([0-9a-f]{32})\s*\nCode: ([0-9a-f]{32})\s*\nExpiration: ([^\n]+)\s*\nIgnorez ce message si vous n'avez pas demandé l'activation de WAI\.$/);
      if (match && match[1] === challenge.challenge_id && Date.parse(match[3]) === Date.parse(challenge.expires_at)) proofs.add(match[2]);
    }
    return proofs.size === 1 ? [...proofs][0] : null;
  }

  function activationApi(path, candidate, body) {
    return new Promise((resolve, reject) => GM.xmlHttpRequest({
      method: 'POST', url: `${ACTIVATION_API_URL}/${path}`,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${candidate}` },
      data: JSON.stringify(body), timeout: 15000,
      onload: response => {
        try {
          const data = JSON.parse(response.responseText);
          if (response.status >= 200 && response.status < 300 && data.ok) resolve(data);
          else reject(Object.assign(new Error(data.error?.message || 'Activation WAI refusée'), { code: data.error?.code || 'activation_error', status: response.status }));
        } catch (error) { reject(error); }
      },
      onerror: () => reject(Object.assign(new Error('Serveur WAI injoignable.'), { code: 'network' })),
      ontimeout: () => reject(Object.assign(new Error('Délai dépassé. Vous pouvez reprendre l’activation.'), { code: 'network' }))
    }));
  }

  async function activationChallenge(player, alliance, storage, automatic, sameAccount) {
    let pending = await GM.getValue(storage, null);
    for (let renewal = 0; ; renewal++) {
      sameAccount();
      if (!pending || !/^[0-9a-f]{64}$/.test(pending.candidate) || (!pending.confirmed && pending.challenge && Date.parse(pending.challenge.expires_at) <= Date.now())) {
        const bytes = crypto.getRandomValues(new Uint8Array(32));
        pending = { candidate: [...bytes].map(v => v.toString(16).padStart(2, '0')).join('') };
        await GM.setValue(storage, pending);
      }
      if (!pending.challenge) {
        pending.challenge = await activationApi('request', pending.candidate, { schema_version: 1, source_player: player, source_alliance: alliance, client: { version: CLIENT_VERSION } });
        if (!/^[0-9a-f]{32}$/.test(pending.challenge.challenge_id) || !Number.isSafeInteger(pending.challenge.bot_player_id) || pending.challenge.bot_player_id <= 0 || !Number.isFinite(Date.parse(pending.challenge.expires_at))) throw new Error('Challenge WAI invalide');
        await GM.setValue(storage, pending);
      }
      if (!['expired', 'failed'].includes(pending.challenge.state)) return pending;
      await GM.deleteValue(storage);
      if (!automatic || renewal >= 1) throw new Error('Ce challenge ne peut plus être utilisé. Relancez l’activation ou utilisez le fallback manuel.');
      pending = null;
    }
  }

  async function activationMessageCode(player, challenge) {
    const response = await fetch('/messages', { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(15000) });
    if (!response.ok || new URL(response.url).origin !== location.origin || new URL(response.url).pathname !== '/messages') throw new Error('Messagerie Waar indisponible. Vous pouvez saisir le code manuellement.');
    const html = await response.text(); if (html.length > 2000000) throw new Error('Messagerie trop volumineuse. Utilisez le code manuel.');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    if (accountFrom(doc)?.id !== player.id) throw new Error('Session Waar changée');
    return activationProof(doc, challenge, challenge.bot_player_id);
  }

  async function saveActivationAccess(player, pending, playerCredentialKey, storage, outcomeKey) {
    configuringAccess = true;
    const wasPaused = accessPaused; accessPaused = true;
    try { await GM.setValue(playerCredentialKey, pending.candidate); } catch (error) { accessPaused = wasPaused; throw error; }
    try {
      await GM.setValue(`${storage}:cleanup`, { candidate: pending.candidate, challenge: pending.challenge });
      await retryActivationCleanup(player);
    } catch (_) { /* Cleanup must never invalidate the saved credential. */ }
    try { await GM.deleteValue(storage); } catch (_) { /* Access is committed; cleanup must not prevent reload. */ }
    try { await GM.deleteValue(outcomeKey); } catch (_) { /* The credential is already saved. */ }
    window.location.reload();
  }

  async function activateWai({ automatic = false, expectedCredential } = {}) {
    if (activationRunning || configuringAccess) return;
    const player = accountFrom(document);
    if (!player) {
      if (automatic) activationPanel('configuration_error', 'Connectez-vous à Waar pour configurer WAI.');
      else window.alert('Connectez-vous à Waar avant d’activer WAI');
      return;
    }
    activationRunning = true;
    const outcomeKey = `${ACTIVATION_KEY_PREFIX}:${player.id}:outcome`;
    const playerCredentialKey = `${CREDENTIAL_KEY}:${player.id}`;
    const readPlayerCredential = async () => await GM.getValue(playerCredentialKey, null) ?? await GM.getValue(CREDENTIAL_KEY, null);
    try {
      if (automatic) activationPanel('configuring');
      if (!navigator.locks) throw new Error('Configuration automatique indisponible dans ce navigateur. Utilisez la configuration manuelle.');
      const initialCredential = automatic ? expectedCredential === undefined ? await readPlayerCredential() : expectedCredential : null;
      const resumeWhenVisible = () => {
        const resume = () => {
          if (document.hidden) return;
          document.removeEventListener('visibilitychange', resume);
          void activateWai({ automatic: true, expectedCredential: initialCredential });
        };
        document.addEventListener('visibilitychange', resume);
      };
      await navigator.locks.request(`wai-activation:${player.id}`, automatic ? {} : { ifAvailable: true }, async lock => {
        if (!lock) return window.alert('Une activation WAI est déjà en cours dans un autre onglet.');
        if (accountFrom(document)?.id !== player.id) throw new Error('Compte Waar changé. Rechargez la page.');
        const latestCredential = automatic ? await readPlayerCredential() : null;
        if (automatic && typeof latestCredential === 'string' && /^[0-9a-f]{64}$/.test(latestCredential) && latestCredential !== initialCredential) { window.location.reload(); return; }
        if (automatic && document.hidden) { resumeWhenVisible(); return; }
        const previous = automatic ? await GM.getValue(outcomeKey, null) : null;
        if (previous?.retryAt > Date.now()) {
          activationPanel(previous.status, previous.message);
          return;
        }
        const storage = `${ACTIVATION_KEY_PREFIX}:${player.id}`;
        const alliance = await accessAlliance(player);
        const sameAccount = () => { if (accountFrom(document)?.id !== player.id) throw new Error('Compte Waar changé. Recommencez l’activation.'); };
        sameAccount();
        const pending = await activationChallenge(player, alliance, storage, automatic, sameAccount);
        const dialog = document.createElement('dialog');
        const status = document.createElement('p'); status.textContent = pending.confirmed ? 'Configuration' : 'WAI vérifie votre messagerie pendant 10 minutes maximum.';
        const input = document.createElement('input'); input.placeholder = 'Code du MP (facultatif)'; input.autocomplete = 'off'; input.maxLength = 32;
        const stop = document.createElement('button'); stop.textContent = 'Fermer et reprendre plus tard';
        let stopped = false; stop.onclick = () => { stopped = true; dialog.close(); };
        dialog.oncancel = () => { stopped = true; };
        if (!automatic) { dialog.append(status, input, stop); document.body.append(dialog); dialog.showModal(); }
        try {
          let readFailures = 0;
          let configurationRetries = 0;
          const waitForConfiguration = async error => {
            if (error.status !== 503 || ![error.code, error.serverCode].includes('membership_pending')) throw error;
            if (configurationRetries++ >= 5) {
              error.message = 'Configuration temporairement indisponible. Utilisez le bouton de reprise dans WAI.';
              throw error;
            }
            status.textContent = 'Configuration';
            activationPanel('configuring');
            await new Promise(resolve => window.setTimeout(resolve, 30000));
            sameAccount();
          };
          while (!stopped && (pending.confirmed || Date.now() < Date.parse(pending.challenge.expires_at))) {
            sameAccount();
            if (document.hidden) {
              if (automatic) { resumeWhenVisible(); return; }
              await new Promise(resolve => window.setTimeout(resolve, 10000)); continue;
            }
            input.hidden = Boolean(pending.confirmed);
            let code = !pending.confirmed && /^[0-9a-f]{32}$/.test(input.value.trim()) ? input.value.trim() : null;
            if (!pending.confirmed && !code && readFailures < 3) {
              try {
                code = await activationMessageCode(player, pending.challenge);
                readFailures = 0;
              } catch (error) {
                readFailures++;
                if (automatic && readFailures >= 3) throw Object.assign(new Error('Lecture de la messagerie Waar indisponible. Utilisez le bouton de reprise dans WAI.'), { code: 'waar_unavailable' });
                status.textContent = readFailures >= 3 ? 'Lecture automatique indisponible. Ouvrez votre messagerie et saisissez le code du MP ci-dessous.' : error.message;
              }
            }
            sameAccount();
            if (code || pending.confirmed) {
              status.textContent = 'Vérification du code et de l’alliance…';
              if (!pending.confirmed) {
                try {
                  pending.confirmed = await activationApi('confirm', pending.candidate, { challenge_id: pending.challenge.challenge_id, code });
                } catch (error) {
                  input.value = ''; code = null;
                  await waitForConfiguration(error); continue;
                }
                input.value = ''; code = null;
                sameAccount();
                // A resume marker is not an authorization: register below still
                // verifies this candidate server-side before committing it.
                await GM.setValue(storage, pending);
              }
              const confirmed = pending.confirmed;
              input.hidden = true;
              const currentAlliance = await accessAlliance(player);
              const scope = currentAlliance.id ? `id:${currentAlliance.id}` : `solo:${player.id}`;
              if (confirmed.source_player_id !== player.id || confirmed.alliance_key !== scope) throw new Error('Alliance changée. Contactez l’administrateur.');
              let verified;
              try { verified = await registerInstallation(pending.candidate, player, currentAlliance); }
              catch (error) { await waitForConfiguration(error); continue; }
              const latestAlliance = await accessAlliance(player);
              const latestScope = latestAlliance.id ? `id:${latestAlliance.id}` : `solo:${player.id}`;
              sameAccount();
              if (verified.source_player_id !== player.id || verified.alliance_key !== scope || latestScope !== scope) throw new Error('Identité WAI incohérente');
              await saveActivationAccess(player, pending, playerCredentialKey, storage, outcomeKey);
              return;
            }
            await new Promise(resolve => window.setTimeout(resolve, 10000));
          }
          if (!stopped) { await GM.deleteValue(storage); throw new Error('Code expiré. Relancez l’activation ou configurez l’accès manuel.'); }
        } finally { input.value = ''; dialog.remove(); configuringAccess = false; }
      });
    } catch (error) {
      if (automatic || error.code === 'membership_pending' || error.serverCode === 'membership_pending') {
        const status = error.status === 403 || error.status === 401 ? 'auth_required' : 'configuration_error';
        activationPanel(status, error.message);
        try { await GM.setValue(outcomeKey, { status, message: error.message, retryAt: Date.now() + (status === 'auth_required' ? 300000 : 60000) }); } catch (_) { /* Keep the visible error if storage is unavailable. */ }
      } else window.alert(error.message);
    }
    finally { activationRunning = false; }
  }
