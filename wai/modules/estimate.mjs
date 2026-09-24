const module = {
  id: 'wai-estimate', version: '0.1.0', hostContractVersion: 3,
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
    const shell = el('div', 'wai-detail-shell wai-estimate');
    const header = el('div', 'wai-detail-header');
    header.append(el('strong', '', 'Estimer l’armée adverse'));
    const close = el('button', 'wai-detail-close', 'Retour');
    close.type = 'button'; close.onclick = () => host.close(); header.append(close);
    const body = el('div', 'wai-detail-body');
    const explanation = el('p', '', 'Estimation issue des espionnages et des pertes de combat accessibles à votre compte. Aucun combat n’est simulé.');
    const form = el('form', 'wai-estimate-form');
    const label = el('label', '', 'Identifiant du joueur adverse');
    const input = el('input'); input.type = 'number'; input.min = '1'; input.step = '1'; input.required = true;
    input.value = Number.isSafeInteger(host.targetId) ? String(host.targetId) : '';
    label.append(input);
    const submit = el('button', 'btn btn-primary', 'Calculer l’armée'); submit.type = 'submit';
    form.append(label, submit);
    const output = el('div', 'wai-estimate-result'); output.setAttribute('aria-live', 'polite');
    const simulator = el('a', '', 'Ouvrir le simulateur externe');
    simulator.href = 'https://sim.waar-tools.fr/'; simulator.target = '_blank'; simulator.rel = 'noopener noreferrer';
    const manual = el('p', '', 'Pour simuler un combat, recopiez vous-même les quatre quantités dans le simulateur externe.');
    body.append(explanation, form, output, manual, simulator);
    shell.append(header, body); root.replaceChildren(shell);
    let generation = 0;
    const formatNumber = value => new Intl.NumberFormat('fr-FR').format(Number(value) || 0);
    const formatDate = value => {
      const date = value ? new Date(value) : null;
      return date && !Number.isNaN(date.getTime())
        ? new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(date)
        : 'date inconnue';
    };
    const render = result => {
      output.replaceChildren();
      if (!result.estimate) {
        output.append(el('p', '', result.reason || 'Armée inconnue : preuves insuffisantes.'));
        return;
      }
      output.append(el('h3', '', result.target?.name || `Joueur ${result.target_id}`));
      const table = el('table', 'wai-estimate-units');
      const head = el('thead');
      const headings = el('tr');
      for (const label of ['Unité', 'Estimation', 'Intervalle indicatif à 95 %']) headings.append(el('th', '', label));
      head.append(headings); table.append(head);
      const rows = el('tbody');
      for (const [key, name] of Object.entries({ soldats: 'Soldats', lanciers: 'Lanciers', archers: 'Archers', chevaliers: 'Chevaliers' })) {
        const range = result.estimate.confidence_interval?.bounds?.[key];
        const row = el('tr');
        row.append(el('th', '', name), el('td', '', formatNumber(result.estimate.composition[key])),
          el('td', '', range ? `${formatNumber(range.minimum)} – ${formatNumber(range.maximum)}` : 'inconnu'));
        rows.append(row);
      }
      table.append(rows); output.append(table);
      output.append(el('p', '', `Confiance : ${result.estimate.confidence || 'non déterminée'} · ${result.estimate.evidence?.combats || 0} combats exploités.`));
      output.append(el('p', '', `Population : espionnage n°${result.source_spy_report_id}, observé le ${formatDate(result.estimate.evidence?.spy_observed_at)}.`));
      const combats = result.estimate.evidence?.combats_detail || [];
      if (combats.length) {
        output.append(el('p', '', 'Combats utilisés (dates d’observation) :'));
        const list = el('ul', 'wai-estimate-evidence');
        for (const combat of combats) list.append(el('li', '', `Rapport n°${combat.report_id} · ${formatDate(combat.observed_at)}`));
        output.append(list);
      }
      output.append(el('p', '', 'L’intervalle à 95 % est calculé sur les pertes observées. Il suppose la population espionnée exacte et ne mesure pas les biais propres aux combats. Ces quantités restent une inférence.'));
    };
    const calculate = async targetId => {
      const current = ++generation;
      submit.disabled = true; output.replaceChildren(el('p', '', 'Calcul de l’armée…'));
      try {
        const result = await host.request('calculate', {
          method: 'POST', body: { source_player_id: host.playerId, target_id: targetId }
        });
        if (!signal.aborted && current === generation) render(result);
      } catch (error) {
        if (!signal.aborted && current === generation) output.replaceChildren(el('p', '', error?.message || 'Estimation indisponible'));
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
