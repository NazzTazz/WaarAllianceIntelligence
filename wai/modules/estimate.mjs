const module = {
  id: 'wai-estimate', version: '0.1.1', hostContractVersion: 3,
  async mount(host) {
    if (host?.contractVersion !== 3 || !host.root || !host.signal
      || typeof host.request !== 'function' || !Number.isSafeInteger(host.playerId)) {
      throw new Error('Hôte estimation incompatible');
    }
    const { root, signal } = host;
    const el = (tag, className = '', value = '') => {
      const node = document.createElement(tag);
      node.className = className; node.textContent = value; return node;
    };
    const icon = classes => {
      const node = el('i', classes); node.setAttribute('aria-hidden', 'true'); return node;
    };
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
    close.onclick = () => host.close();
    header.append(icon('fas fa-crosshairs'), el('strong', '', 'Calcul d’armée'), close);
    const form = el('form', 'wai-estimate-form');
    const label = el('label', '', 'Joueur adverse');
    const input = el('input'); input.type = 'number'; input.min = '1'; input.step = '1'; input.required = true;
    input.value = Number.isSafeInteger(host.targetId) ? String(host.targetId) : '';
    label.append(input);
    const submit = el('button', 'btn btn-sm btn-primary', 'Calculer'); submit.type = 'submit';
    form.append(label, submit);
    form.hidden = Number.isSafeInteger(host.targetId) && host.targetId > 0;
    const output = el('div', 'wai-estimate-result'); output.setAttribute('aria-live', 'polite');
    shell.append(header, form, output); root.replaceChildren(shell);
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
        form.hidden = false;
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
      evidence.open = true;
      evidence.append(el('summary', '', 'Sources et limites'));
      evidence.append(el('p', '', `Population : espionnage n°${result.source_spy_report_id}, observé le ${formatDate(result.estimate.evidence?.spy_observed_at)}.`));
      const combats = result.estimate.evidence?.combats_detail || [];
      if (combats.length) {
        const list = el('ul');
        for (const combat of combats) list.append(el('li', '', `Rapport n°${combat.report_id} · observé le ${formatDate(combat.observed_at)}`));
        evidence.append(list);
      }
      evidence.append(el('p', '', 'L’intervalle indicatif à 95 % repose sur les pertes observées et suppose la population espionnée exacte. Il ne couvre pas les biais des combats.'));
      const footer = el('div', 'wai-estimate-footer');
      const change = el('button', 'wai-estimate-change', 'Autre cible');
      change.type = 'button'; change.onclick = () => { form.hidden = false; input.focus(); };
      footer.append(change, simulatorLink());
      output.append(target, units, confidence, evidence, footer);
    };
    const calculate = async targetId => {
      const current = ++generation;
      submit.disabled = true; output.replaceChildren(el('p', 'wai-estimate-loading', 'Calcul de l’armée…'));
      try {
        const result = await host.request('calculate', {
          method: 'POST', body: { source_player_id: host.playerId, target_id: targetId }
        });
        if (!signal.aborted && current === generation) { form.hidden = true; render(result); }
      } catch (error) {
        if (!signal.aborted && current === generation) {
          form.hidden = false;
          output.replaceChildren(el('p', 'wai-estimate-empty', error?.message || 'Estimation indisponible'));
        }
      } finally {
        if (!signal.aborted && current === generation) submit.disabled = false;
      }
    };
    form.onsubmit = event => {
      event.preventDefault();
      const targetId = Number(input.value);
      if (!Number.isSafeInteger(targetId) || targetId <= 0 || targetId === host.playerId) return;
      void calculate(targetId);
    };
    if (Number.isSafeInteger(host.targetId) && host.targetId > 0) void calculate(host.targetId);
    return () => { generation++; root.replaceChildren(); };
  }
};
export default module;
