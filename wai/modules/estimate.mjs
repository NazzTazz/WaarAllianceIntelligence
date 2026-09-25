const module = {
  id: 'wai-estimate', version: '0.2.0', hostContractVersion: 3,
  async mount(host) {
    if (host?.contractVersion !== 3 || !host.root || !host.signal
      || typeof host.request !== 'function' || !Number.isSafeInteger(host.playerId)) {
      throw new Error('Hôte estimation incompatible');
    }
    const { root, signal } = host;
    const document = root.ownerDocument;
    const el = (tag, className = '', value = '') => {
      const node = document.createElement(tag);
      node.className = className; node.textContent = value; return node;
    };
    const icon = classes => {
      const node = el('i', classes); node.setAttribute('aria-hidden', 'true'); return node;
    };
    const style = el('style');
    style.textContent = `
      .wai-army-estimate-action { display:inline-flex; align-items:center; justify-content:center; margin-left:.2rem; padding:.1rem .18rem; border:0; border-radius:3px; background:transparent; color:var(--principale); font:inherit; font-size:.78rem; line-height:1; cursor:pointer; vertical-align:middle; }
      .wai-army-estimate-action:hover,.wai-army-estimate-action:focus-visible { background:var(--surface-muted); color:var(--bleu); outline:1px solid var(--principale); }
      .wai-report-status .wai-army-estimate-action { margin-left:0; }
      .wai-report-status .wai-army-estimate-action i { cursor:pointer; opacity:1; }
      .wai-contextual-module[hidden] { display:none; }
      .wai-contextual-module:not([hidden]) { margin-top:.65rem; padding-top:.58rem; border-top:1px solid var(--border-color); }
      .wai-estimate { max-height:min(66vh,620px); overflow:auto; }
      .wai-estimate-header { display:flex; align-items:center; gap:.35rem; color:var(--text); font-size:.82rem; }
      .wai-estimate-header > i { color:var(--principale); }
      .wai-estimate-close { margin-left:auto; padding:.15rem .3rem; border:0; background:transparent; color:var(--text-muted); cursor:pointer; }
      .wai-estimate-target { margin:.5rem 0; font-weight:700; overflow-wrap:anywhere; }
      .wai-estimate-units { display:grid; gap:.2rem; }
      .wai-estimate-unit { display:grid; grid-template-columns:22px minmax(0,1fr) auto; gap:.35rem; align-items:center; padding:.3rem .35rem; border-radius:var(--radius-sm); background:var(--surface-muted); }
      .wai-estimate-unit-icon { display:flex; align-items:center; justify-content:center; color:var(--principale); }
      .wai-estimate-unit-icon img,.wai-estimate-unit-icon svg { max-width:20px; max-height:20px; }
      .wai-estimate-unit-detail { display:grid; min-width:0; line-height:1.2; }
      .wai-estimate-unit-name { font-weight:600; }
      .wai-estimate-range { color:var(--text-muted); font-size:.62rem; }
      .wai-estimate-quantity { font-variant-numeric:tabular-nums; }
      .wai-estimate-confidence { margin:.48rem 0; color:var(--text-muted); font-size:.67rem; }
      .wai-estimate-evidence { margin:.4rem 0; color:var(--text-muted); font-size:.68rem; }
      .wai-estimate-evidence summary { cursor:pointer; color:var(--text); font-weight:600; }
      .wai-estimate-evidence p { margin:.4rem 0; }
      .wai-estimate-evidence ul { margin:.25rem 0; padding-left:1.15rem; }
      .wai-estimate-footer { display:flex; align-items:center; gap:.4rem; margin-top:.5rem; }
      .wai-estimate-simulator { display:inline-flex; align-items:center; gap:.3rem; padding:.35rem .5rem; border-radius:var(--radius-sm); background:var(--principale); color:white!important; font-weight:700; text-decoration:none; }
      .wai-estimate-loading,.wai-estimate-empty { margin:.55rem 0; }
    `;
    document.head.append(style);
    // Waar owns these symbols: reuse them from the report header when available.
    const unitIcon = index => {
      for (const table of document.querySelectorAll('.carte-jdb[waar-type="rc"] table')) {
        for (const row of table.querySelectorAll('tr')) {
          const cell = row.querySelectorAll('th,td')[index + 1];
          const source = cell?.querySelector('img,svg,i');
          if (source) {
            const copy = source.cloneNode(true);
            copy.removeAttribute('id'); copy.removeAttribute('title');
            copy.setAttribute('aria-hidden', 'true');
            return copy;
          }
        }
      }
      return icon(['fas fa-user-shield', 'fas fa-shield-alt', 'fas fa-bullseye', 'fas fa-chess-knight'][index]);
    };
    const shell = el('div', 'wai-estimate');
    const header = el('div', 'wai-estimate-header');
    const close = el('button', 'wai-estimate-close');
    close.type = 'button'; close.title = 'Fermer le calcul d’armée';
    close.setAttribute('aria-label', close.title); close.append(icon('fas fa-times'));
    close.onclick = () => {
      generation++;
      if (Number.isSafeInteger(host.targetId) && typeof host.close === 'function') host.close();
      else root.hidden = true;
    };
    header.append(icon('fas fa-crosshairs'), el('strong', '', 'Calcul d’armée'), close);
    const output = el('div', 'wai-estimate-result'); output.setAttribute('aria-live', 'polite');
    shell.append(header, output); root.replaceChildren(shell);
    let generation = 0;
    const formatNumber = value => new Intl.NumberFormat('fr-FR').format(Number(value) || 0);
    const formatDate = value => {
      const date = value ? new Date(value) : null;
      return date && !Number.isNaN(date.getTime())
        ? new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(date)
        : 'date inconnue';
    };
    const simulatorLink = () => {
      const link = el('a', 'wai-estimate-simulator');
      link.href = 'https://sim.waar-tools.fr/'; link.target = '_blank'; link.rel = 'noopener noreferrer';
      link.title = 'Ouvrir le simulateur sans préremplissage';
      link.append(icon('fas fa-calculator'), document.createTextNode(' Simulateur'));
      return link;
    };
    const render = result => {
      output.replaceChildren();
      if (!result.estimate) {
        output.append(el('p', 'wai-estimate-empty', result.reason || 'Armée inconnue : preuves insuffisantes.'));
        return;
      }
      const target = el('div', 'wai-estimate-target', result.target?.name || `Joueur ${result.target_id}`);
      const units = el('div', 'wai-estimate-units');
      [['soldats', 'Soldats'], ['lanciers', 'Lanciers'], ['archers', 'Archers'], ['chevaliers', 'Chevaliers']]
        .forEach(([key, name], index) => {
          const row = el('div', 'wai-estimate-unit');
          const symbol = el('span', 'wai-estimate-unit-icon'); symbol.append(unitIcon(index));
          const detail = el('span', 'wai-estimate-unit-detail');
          detail.append(el('span', 'wai-estimate-unit-name', name));
          const range = result.estimate.confidence_interval?.bounds?.[key];
          detail.append(el('small', 'wai-estimate-range', range
            ? `95 % : ${formatNumber(range.minimum)} – ${formatNumber(range.maximum)}` : 'Intervalle inconnu'));
          row.append(symbol, detail, el('strong', 'wai-estimate-quantity', formatNumber(result.estimate.composition[key])));
          units.append(row);
        });
      const confidence = el('p', 'wai-estimate-confidence', `Confiance ${result.estimate.confidence || 'non déterminée'} · ${result.estimate.evidence?.combats || 0} combats exploités`);
      const evidence = el('details', 'wai-estimate-evidence');
      evidence.append(el('summary', '', 'Sources et observation'));
      evidence.append(el('p', '', `Population : espionnage n°${result.source_spy_report_id}, observé le ${formatDate(result.estimate.evidence?.spy_observed_at)}.`));
      const combats = result.estimate.evidence?.combats_detail || [];
      if (combats.length) {
        const list = el('ul');
        for (const combat of combats) list.append(el('li', '', `Rapport n°${combat.report_id} · observé le ${formatDate(combat.observed_at)}`));
        evidence.append(list);
      }
      evidence.append(el('p', '', 'L’intervalle indicatif à 95 % repose sur les pertes observées et suppose la population espionnée exacte. Il ne couvre pas les biais des combats.'));
      const footer = el('div', 'wai-estimate-footer');
      footer.append(simulatorLink());
      output.append(target, units, confidence, evidence, footer);
    };
    const calculate = async targetId => {
      const current = ++generation;
      output.replaceChildren(el('p', 'wai-estimate-loading', 'Calcul de l’armée…'));
      try {
        const result = await host.request('calculate', {
          method: 'POST', body: { source_player_id: host.playerId, target_id: targetId }
        });
        if (!signal.aborted && current === generation) render(result);
      } catch (error) {
        if (!signal.aborted && current === generation) {
          output.replaceChildren(el('p', 'wai-estimate-empty', error?.message || 'Estimation indisponible'));
        }
      }
    };
    // Keep an already installed host working while the generic contextual host rolls out.
    if (Number.isSafeInteger(host.targetId) && host.targetId > 0 && host.targetId !== host.playerId) {
      void calculate(host.targetId);
      return () => { generation++; root.replaceChildren(); style.remove(); };
    }
    const targetFromCard = card => {
      const type = card.getAttribute('waar-type');
      const links = type === 'rm'
        ? [...card.querySelectorAll('.toast-header strong a[href*="/profil/"]')]
        : [...card.querySelectorAll('.jdb-rc-table tbody tr a[href*="/profil/"]')];
      for (const link of links) {
        const match = new URL(link.href, document.location.href).pathname.match(/^\/profil\/(\d+)\/?$/);
        const id = Number(match?.[1]);
        if (Number.isSafeInteger(id) && id > 0 && id !== host.playerId) return id;
      }
      return null;
    };
    const decorate = () => {
      if (signal.aborted) return;
      for (const card of document.querySelectorAll('.carte-jdb[waar-type="rm"], .carte-jdb[waar-type="rc"]')) {
        if (card.classList.contains('wai-injected-report')) continue;
        const targetId = targetFromCard(card);
        if (!targetId) continue;
        let status = card.querySelector('.wai-report-status');
        if (!status) {
          status = el('span', 'wai-report-status');
          const anchor = card.querySelector('.toast-header strong, .report-header strong, h1, h2, h3')
            || card.querySelector('.toast-header, .report-header') || card;
          anchor.append(status);
        }
        if (status.querySelector('.wai-army-estimate-action')) continue;
        const button = el('button', `wai-army-estimate-action ${card.getAttribute('waar-type') === 'rm' ? 'wai-report-estimate-action' : 'wai-combat-estimate-action'}`);
        button.type = 'button'; button.title = 'Calculer l’armée adverse';
        button.setAttribute('data-wai-module-control', '');
        button.setAttribute('aria-label', button.title);
        button.append(icon('fas fa-crosshairs'));
        button.onclick = () => {
          const panel = root.closest('#wai-panel');
          panel?.classList.remove('wai-panel-collapsed');
          const toggle = panel?.querySelector('.wai-collapse');
          if (toggle) {
            toggle.title = 'Replier WAI'; toggle.setAttribute('aria-label', toggle.title);
            const symbol = toggle.querySelector('i'); if (symbol) symbol.className = 'far fa-chevron-right';
          }
          root.hidden = false;
          void calculate(targetId);
        };
        status.append(button);
      }
    };
    let decorationQueued = false;
    const observer = new document.defaultView.MutationObserver(() => {
      if (decorationQueued || signal.aborted) return;
      decorationQueued = true;
      queueMicrotask(() => { decorationQueued = false; decorate(); });
    });
    observer.observe(document.body, { childList: true, subtree: true });
    decorate();
    return () => {
      generation++; observer.disconnect();
      document.querySelectorAll('.wai-army-estimate-action').forEach(button => {
        const parent = button.parentElement;
        button.remove();
        if (parent?.classList.contains('wai-report-status') && !parent.children.length) parent.remove();
      });
      root.replaceChildren(); style.remove();
    };
  }
};
export default module;
