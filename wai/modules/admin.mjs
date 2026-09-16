const module = Object.freeze({
    id: 'wai-admin',
    version: '0.1.0-poc.2',
    hostContractVersion: 1,
    async mount(host) {
      if (host.contractVersion !== 1 || !(host.root instanceof HTMLElement)
        || !(host.signal instanceof AbortSignal) || typeof host.getProof !== 'function') {
        throw new Error('Contrat hôte WAI incompatible');
      }
      const proof = await host.getProof();
      if (host.signal.aborted) throw new DOMException('Module annulé', 'AbortError');
      if (proof.playerId !== host.playerId || proof.role !== host.role) throw new Error('Preuve serveur WAI incohérente');
      const roleLabel = proof.role === 'maintainer' ? 'Mainteneur' : 'Administrateur';
      const section = document.createElement('section');
      section.className = 'wai-admin-poc';
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'btn btn-sm btn-primary wai-admin-poc-toggle';
      toggle.setAttribute('aria-expanded', 'false');
      toggle.textContent = 'Admin WAI';
      const view = document.createElement('div');
      view.className = 'wai-admin-poc-view';
      view.hidden = true;
      const title = document.createElement('strong');
      title.textContent = 'Module d’administration';
      const identity = document.createElement('span');
      identity.textContent = `${roleLabel} · joueur ${proof.playerId}`;
      const version = document.createElement('small');
      version.textContent = `POC ${module.version} · contrat hôte v${host.contractVersion}`;
      const heartbeat = document.createElement('small');
      heartbeat.className = 'wai-admin-poc-heartbeat';
      const updateHeartbeat = () => { heartbeat.textContent = `Cycle actif · ${new Date().toLocaleTimeString('fr-FR')}`; };
      updateHeartbeat();
      view.append(title, identity, version, heartbeat);
      section.append(toggle, view);
      const style = document.createElement('style');
      style.textContent = `
      .wai-admin-poc { display:grid; gap:.45rem; }
      .wai-admin-poc-toggle { width:100%; }
      .wai-admin-poc-view { display:grid; gap:.18rem; padding:.5rem; border:1px solid var(--border-color); border-radius:var(--radius-sm); background:var(--surface-muted); }
      .wai-admin-poc-view[hidden] { display:none; }
      .wai-admin-poc-view span,.wai-admin-poc-view small { color:var(--text-muted); overflow-wrap:anywhere; }
      `;
      host.root.replaceChildren(style, section);

      const onToggle = () => {
        view.hidden = !view.hidden;
        toggle.setAttribute('aria-expanded', String(!view.hidden));
      };
      toggle.addEventListener('click', onToggle);
      const timer = window.setInterval(updateHeartbeat, 1000);
      let cleaned = false;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        window.clearInterval(timer);
        toggle.removeEventListener('click', onToggle);
        host.root.replaceChildren();
      };
      host.signal.addEventListener('abort', cleanup, { once: true });
      return cleanup;
    }
  });

export default module;
