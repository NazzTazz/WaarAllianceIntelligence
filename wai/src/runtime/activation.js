  const ACTIVATION_API_URL = 'https://api.waar-tools.fr/v1/activation';
  const ACTIVATION_KEY_PREFIX = 'waar-alliance-intel:activation:v1';
  let activationRunning = false;

  function activationProof(doc, challenge, botId) {
    const nodes = [...doc.querySelectorAll('.dm-conversation')].slice(0, 20).flatMap(thread => [...thread.querySelectorAll('.message')].slice(-30));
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
          else reject(new Error(data.error?.message || 'Activation WAI refusée'));
        } catch (error) { reject(error); }
      },
      onerror: () => reject(new Error('Serveur WAI injoignable. L’accès précédent est conservé.')),
      ontimeout: () => reject(new Error('Délai dépassé. Vous pouvez reprendre l’activation.'))
    }));
  }

  async function activateWai() {
    if (activationRunning || configuringAccess) return;
    const player = accountFrom(document);
    if (!player) return window.alert('Connectez-vous à Waar avant d’activer WAI');
    if (!navigator.locks) return window.alert('Ce navigateur ne permet pas de coordonner l’activation entre onglets. Utilisez la configuration manuelle.');
    activationRunning = true;
    try {
      await navigator.locks.request(`wai-activation:${player.id}`, { ifAvailable: true }, async lock => {
        if (!lock) return window.alert('Une activation WAI est déjà en cours dans un autre onglet.');
        const storage = `${ACTIVATION_KEY_PREFIX}:${player.id}`;
        const alliance = await accessAlliance(player);
        const sameAccount = () => { if (accountFrom(document)?.id !== player.id) throw new Error('Compte Waar changé. Recommencez l’activation.'); };
        sameAccount();
        let pending = await GM.getValue(storage, null);
        if (!pending || !/^[0-9a-f]{64}$/.test(pending.candidate) || (pending.challenge && Date.parse(pending.challenge.expires_at) <= Date.now())) {
          const bytes = crypto.getRandomValues(new Uint8Array(32));
          pending = { candidate: [...bytes].map(v => v.toString(16).padStart(2, '0')).join('') };
          await GM.setValue(storage, pending);
        }
        if (!pending.challenge) {
          pending.challenge = await activationApi('request', pending.candidate, { schema_version: 1, source_player: player, source_alliance: alliance, client: { version: CLIENT_VERSION } });
          if (!/^[0-9a-f]{32}$/.test(pending.challenge.challenge_id) || !Number.isSafeInteger(pending.challenge.bot_player_id) || pending.challenge.bot_player_id <= 0 || !Number.isFinite(Date.parse(pending.challenge.expires_at))) throw new Error('Challenge WAI invalide');
          await GM.setValue(storage, pending);
        }
        if (['expired', 'failed'].includes(pending.challenge.state)) {
          await GM.deleteValue(storage);
          throw new Error('Ce challenge ne peut plus être utilisé. Relancez l’activation ou utilisez le fallback manuel.');
        }
        const dialog = document.createElement('dialog');
        const status = document.createElement('p'); status.textContent = 'Code envoyé par MP. WAI vérifie votre messagerie pendant 10 minutes maximum.';
        const input = document.createElement('input'); input.placeholder = 'Code du MP (facultatif)'; input.autocomplete = 'off'; input.maxLength = 32;
        const stop = document.createElement('button'); stop.textContent = 'Fermer et reprendre plus tard';
        let stopped = false; stop.onclick = () => { stopped = true; dialog.close(); };
        dialog.oncancel = () => { stopped = true; };
        dialog.append(status, input, stop); document.body.append(dialog); dialog.showModal();
        try {
          let readFailures = 0;
          while (!stopped && Date.now() < Date.parse(pending.challenge.expires_at)) {
            sameAccount();
            if (document.hidden) { await new Promise(resolve => window.setTimeout(resolve, 10000)); continue; }
            let code = /^[0-9a-f]{32}$/.test(input.value.trim()) ? input.value.trim() : null;
            if (!code && readFailures < 3) {
              try {
                const response = await fetch('/messages', { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(15000) });
                if (!response.ok || new URL(response.url).origin !== location.origin || new URL(response.url).pathname !== '/messages') throw new Error('Messagerie Waar indisponible. Vous pouvez saisir le code manuellement.');
                const html = await response.text(); if (html.length > 2000000) throw new Error('Messagerie trop volumineuse. Utilisez le code manuel.');
                const doc = new DOMParser().parseFromString(html, 'text/html');
                if (accountFrom(doc)?.id !== player.id) throw new Error('Session Waar changée');
                code = activationProof(doc, pending.challenge, pending.challenge.bot_player_id);
                readFailures = 0;
              } catch (error) {
                readFailures++;
                status.textContent = readFailures >= 3 ? 'Lecture automatique indisponible. Ouvrez votre messagerie et saisissez le code du MP ci-dessous.' : error.message;
              }
            }
            sameAccount();
            if (code) {
              status.textContent = 'Vérification du code et de l’alliance…';
              const confirmed = await activationApi('confirm', pending.candidate, { challenge_id: pending.challenge.challenge_id, code });
              input.value = ''; code = null;
              const currentAlliance = await accessAlliance(player);
              const scope = currentAlliance.id ? `id:${currentAlliance.id}` : `solo:${player.id}`;
              if (confirmed.source_player_id !== player.id || confirmed.alliance_key !== scope) throw new Error('Alliance changée. Contactez l’administrateur.');
              const verified = await registerInstallation(pending.candidate, player, currentAlliance);
              const latestAlliance = await accessAlliance(player);
              const latestScope = latestAlliance.id ? `id:${latestAlliance.id}` : `solo:${player.id}`;
              sameAccount();
              if (verified.source_player_id !== player.id || verified.alliance_key !== scope || latestScope !== scope) throw new Error('Identité WAI incohérente');
              configuringAccess = true;
              const wasPaused = accessPaused; accessPaused = true;
              try { await GM.setValue(CREDENTIAL_KEY, pending.candidate); } catch (error) { accessPaused = wasPaused; throw error; }
              try { await GM.deleteValue(storage); } catch (_) { /* Access is committed; cleanup must not prevent reload. */ }
              window.location.reload(); return;
            }
            await new Promise(resolve => window.setTimeout(resolve, 10000));
          }
          if (!stopped) { await GM.deleteValue(storage); throw new Error('Code expiré. Relancez l’activation ou configurez l’accès manuel.'); }
        } finally { input.value = ''; dialog.remove(); configuringAccess = false; }
      });
    } catch (error) { window.alert(error.message); }
    finally { activationRunning = false; }
  }
