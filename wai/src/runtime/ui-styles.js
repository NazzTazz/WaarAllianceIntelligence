  function installSimulationStyles() {
    const style = document.createElement('style');
    style.textContent = `
      .waar-sim-link {
        display:inline-flex!important; align-items:center; justify-content:center;
        width:auto!important; min-width:0!important; margin-left:.35rem!important; padding:0!important;
        border:0!important; border-radius:0!important; background:transparent!important;
        color:var(--principale)!important; font-size:inherit!important; font-weight:400!important;
        line-height:1!important; text-decoration:none!important; opacity:.72;
        cursor:pointer; transition:opacity var(--ease,150ms ease);
      }
      .waar-sim-link:hover { background:transparent!important; opacity:1; }
      .waar-sim-link[data-status="unknown"] { opacity:.52; }
      .waar-sim-link > i { font-size:.75rem; line-height:1; }
      .waar-attack-sim-link { vertical-align:middle; }
      .waar-profile-sim-link { margin-left:.4rem!important; }
      .wai-report-status { display:inline-flex; align-items:center; gap:.3rem; margin-left:.35rem; white-space:nowrap; }
      .wai-report-status i { font-size:.75rem; line-height:1; cursor:help; opacity:.72; transition:opacity var(--ease, 150ms ease); }
      .wai-report-status i:hover { opacity:1; }
      .wai-ingested { color:var(--vert); }
      .wai-newer-personal { color:var(--principale); }
      .wai-newer-community { color:var(--bleu); }
      .wai-army-known { color:var(--text); }
      .wai-army-inferred { color:var(--text-muted); }
      .wai-army-composition { margin-top:1rem; margin-bottom:1rem; }
      .wai-army-composition-card { padding:1rem; color:var(--text); background:var(--surface); border:1px solid var(--border-color);
        border-radius:var(--radius-lg); box-shadow:var(--shadow-sm); }
      .wai-army-composition-card h3 { margin:0 0 .8rem; color:var(--text); font-size:1rem; font-weight:700; }
      .wai-army-composition-body { display:grid; grid-template-columns:minmax(0,2fr) minmax(180px,1fr); align-items:center; gap:1rem; }
      .wai-army-composition-chart { position:relative; width:100%; height:260px; min-width:0; }
      .wai-army-composition-chart canvas { display:block; width:100%!important; height:100%!important; }
      .wai-army-composition-total { position:absolute; inset:50% auto auto 50%; display:flex; flex-direction:column; align-items:center;
        transform:translate(-50%,-50%); color:var(--text); line-height:1; pointer-events:none; }
      .wai-army-composition-total strong { font-size:1.35rem; font-weight:700; }
      .wai-army-composition-total span { margin-top:.25rem; color:var(--text-muted); font-size:.72rem; }
      .wai-army-composition-legend { display:grid; gap:.42rem; margin:0; padding:0; list-style:none; }
      .wai-army-composition-legend li { min-height:30px; padding:.38rem .45rem; border-radius:var(--radius-sm); background:var(--surface-muted); font-size:.78rem; }
      .wai-army-composition-legend-row { display:grid; grid-template-columns:12px minmax(0,1fr) auto 52px; align-items:center; gap:.5rem; }
      .wai-army-composition-swatch { width:10px; height:10px; border-radius:50%; }
      .wai-army-composition-legend strong { color:var(--text); font-size:.82rem; text-align:right; }
      .wai-army-composition-legend small { color:var(--text-muted); font-size:.7rem; text-align:right; }
      .wai-army-composition-advice { margin:.32rem 0 0 1.25rem; color:var(--text-muted); font-size:.66rem; line-height:1.35; }
      @media (max-width:575.98px) {
        .wai-army-composition-body { grid-template-columns:1fr; }
        .wai-army-composition-chart { height:240px; }
      }
      .wai-panel { position:fixed; top:7.5rem; right:1rem; z-index:1040; width:278px; max-width:none; margin:0; color:var(--text);
        background:var(--surface); border:1px solid var(--border-color); border-radius:var(--radius-lg);
        box-shadow:var(--shadow-sm); overflow:hidden; opacity:1; transition:width var(--ease), transform var(--ease); }
      .wai-panel-header { min-height:34px; padding:.3rem .6rem; display:flex; align-items:center; gap:.4rem;
        color:var(--text); border:0; border-bottom:1px solid var(--border-color); background:var(--surface-muted); font-size:.8rem; }
      .wai-brand { display:inline-flex; align-items:center; gap:.38rem; font-size:.82rem; letter-spacing:0; }
      .wai-brand i { color:var(--principale); }
      .wai-connection { margin-left:auto; display:inline-flex; align-items:center; gap:.3rem; padding:.2rem .48rem;
        border-radius:999px; color:var(--text-muted); background:var(--surface); border:1px solid var(--border-color);
        font-size:.67rem; font-weight:600; white-space:nowrap; }
      .wai-connection i { font-size:.45rem; }
      .wai-connection-ok i { color:var(--vert); }
      .wai-connection-syncing i,.wai-connection-connecting i { color:var(--principale); }
      .wai-connection-unavailable i,.wai-connection-auth_required i,.wai-connection-update_required i { color:var(--rouge); }
      .wai-collapse { display:inline-flex; align-items:center; justify-content:center; width:25px; height:25px; padding:0;
        color:var(--text-muted); background:transparent; border:0; border-radius:var(--radius-sm); cursor:pointer; opacity:.55; }
      .wai-collapse:hover { color:var(--text); background:var(--surface); opacity:1; }
      .wai-panel-body { padding:.55rem .6rem; font-size:.8rem; line-height:1.4; }
      .wai-onboarding .wai-panel-body > :not(.wai-onboarding-message):not(.wai-onboarding-actions) { display:none; }
      .wai-onboarding .wai-last-sync { display:none; }
      .wai-configuring .wai-panel-body,.wai-configuring .wai-panel-footer { display:none; }
      .wai-onboarding-message { white-space:pre-wrap; overflow-wrap:anywhere; }
      .wai-onboarding-actions button { width:100%; margin-top:.5rem; white-space:normal; font-size:.75rem; }
      .wai-held-queue { font-size:.72rem; color:var(--text-muted); overflow-wrap:anywhere; }
      .wai-module-root { margin-top:.62rem; padding-top:.62rem; border-top:1px solid var(--border-color); }
      .wai-player { display:flex; flex-direction:column; padding:0 0 .62rem; border-bottom:1px solid var(--border-color); }
      .wai-player-name { color:var(--principale); font-size:.93rem; line-height:1.25; }
      .wai-player-alliance { margin-top:.1rem; color:var(--text-muted); font-size:.72rem; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .wai-section-title { margin:.62rem 0 .36rem; color:var(--text-muted); font-size:.64rem; font-weight:700;
        letter-spacing:.055em; text-transform:uppercase; }
      .wai-knowledge-list { display:flex; flex-direction:column; gap:.12rem; }
      .wai-knowledge-summary { display:flex; align-items:center; gap:.42rem; min-height:24px; color:var(--text); font-size:.78rem; font-weight:600; }
      .wai-knowledge-summary > i { color:var(--vert); font-size:.76rem; }
      .wai-knowledge-row { display:grid; grid-template-columns:16px 1fr auto; align-items:center; min-height:24px; gap:.38rem; font-size:.78rem; }
      .wai-knowledge-row > i { text-align:center; font-size:.76rem; }
      .wai-knowledge-label { font-weight:600; }
      .wai-knowledge-detail { color:var(--text-muted); font-size:.7rem; text-align:right; }
      .wai-knowledge-fresh { color:var(--vert); }
      .wai-knowledge-aging { color:var(--jaune); }
      .wai-knowledge-stale { color:var(--rouge); }
      .wai-knowledge-unknown { color:var(--text-muted); opacity:.65; }
      .wai-action-slot:not(:empty) { padding-top:.62rem; }
      .wai-action { display:flex; align-items:center; justify-content:center; gap:.38rem; width:100%; font-size:.74rem; }
      .wai-simulation { margin-top:.68rem; padding-top:.58rem; border-top:1px solid var(--border-color); }
      .wai-simulation-summary { margin:.1rem 0 .45rem; color:var(--text); font-size:.72rem; line-height:1.35; }
      .wai-simulation-details { min-height:26px; }
      .wai-simulation-cards { display:grid; grid-template-columns:1fr 1fr; gap:.8rem; }
      .wai-combat-card { min-width:0; overflow:hidden; border:1px solid var(--border-color); border-radius:var(--radius-md); background:var(--surface); }
      .wai-combat-card-unfavorable { border-top:3px solid var(--rouge); }
      .wai-combat-card-favorable { border-top:3px solid var(--vert); }
      .wai-combat-card-header { display:flex; align-items:center; justify-content:space-between; gap:.45rem; padding:.55rem .65rem .25rem; font-size:.78rem; }
      .wai-combat-card-unfavorable .wai-combat-card-header strong { color:var(--rouge); }
      .wai-combat-card-favorable .wai-combat-card-header strong { color:var(--vert); }
      .wai-combat-card-header span { color:var(--text-muted); font-size:.66rem; text-align:right; }
      .wai-combat-card-meta { padding:0 .65rem .5rem; color:var(--text-muted); font-size:.65rem; }
      .wai-combat-sides { display:grid; grid-template-columns:minmax(0,1fr) auto minmax(0,1fr); gap:.35rem; align-items:start; padding:.55rem .65rem; border-top:1px solid var(--border-color); border-bottom:1px solid var(--border-color); }
      .wai-combat-side h4 { margin:0 0 .4rem; overflow:hidden; color:var(--text); font-size:.72rem; text-overflow:ellipsis; white-space:nowrap; }
      .wai-combat-side h4 i { color:var(--principale); }
      .wai-combat-score { display:flex; flex-direction:column; margin-bottom:.42rem; }
      .wai-combat-score span { color:var(--text-muted); font-size:.6rem; }
      .wai-combat-score strong { color:var(--text); font-size:.85rem; }
      .wai-unit-list { display:grid; gap:.18rem; }
      .wai-unit-row { display:grid; grid-template-columns:15px minmax(0,1fr) auto auto; align-items:center; gap:.22rem; font-size:.64rem; }
      .wai-unit-row > i { color:var(--text-muted); text-align:center; }
      .wai-unit-label { overflow:hidden; color:var(--text-muted); text-overflow:ellipsis; white-space:nowrap; }
      .wai-unit-label small { color:var(--jaune); font-size:.55rem; }
      .wai-unit-row strong { color:var(--text); font-size:.68rem; }
      .wai-unit-row em { color:var(--rouge); font-size:.6rem; font-style:normal; }
      .wai-combat-ratio { display:flex; flex-direction:column; align-items:center; justify-content:center; min-width:36px; padding-top:2.2rem; }
      .wai-combat-ratio strong { color:var(--principale); font-size:.78rem; }
      .wai-combat-ratio span { color:var(--text-muted); font-size:.56rem; }
      .wai-combat-losses { display:flex; flex-wrap:wrap; gap:.35rem .7rem; padding:.5rem .65rem; color:var(--text-muted); font-size:.62rem; }
      .wai-combat-losses strong { color:var(--text); }
      .wai-collaborative-report-icon { margin-left:.35rem; color:var(--principale); }
      .wai-collaborative-report-note { margin-top:.35rem; font-size:.68rem; }
      .wai-obsolete-toggle { padding:0; border:0; color:var(--text-muted); background:transparent; font:inherit; font-size:.65rem; cursor:pointer; }
      .wai-obsolete-toggle:hover { color:var(--text); text-decoration:underline; }
      .wai-simulation-note { margin:.9rem 0 0; color:var(--text-muted); font-size:.72rem; }
      @media (max-width:767.98px) { .wai-simulation-cards { grid-template-columns:1fr; } }
      .wai-stats { display:grid; grid-template-columns:1fr 1fr; gap:.38rem; margin-top:.68rem; padding-top:.62rem; border-top:1px solid var(--border-color); }
      .wai-stats span { display:grid; grid-template-columns:15px auto; align-items:center; column-gap:.28rem; color:var(--text-muted); font-size:.63rem; line-height:1.15; }
      .wai-stats i { grid-row:1 / 3; color:var(--principale); font-size:.76rem; text-align:center; }
      .wai-stats strong { color:var(--text); font-size:.79rem; }
      .wai-scope-stat { margin-top:.18rem; color:var(--text-muted); font-size:.64rem; line-height:1.35; }
      .wai-scope-stat strong { color:inherit; font-weight:700; }
      .wai-alliance-stats { opacity:.82; }
      .wai-global-stats { opacity:.64; }
      .wai-evolution { margin-top:.58rem; padding-top:.5rem; border-top:1px solid var(--border-color); }
      .wai-evolution > summary { display:flex; align-items:center; gap:.36rem; color:var(--text-muted); font-size:.68rem; font-weight:700; cursor:pointer; list-style:none; }
      .wai-evolution > summary::-webkit-details-marker { display:none; }
      .wai-evolution > summary::after { content:'+'; margin-left:auto; color:var(--text-muted); font-size:.8rem; }
      .wai-evolution[open] > summary::after { content:'−'; }
      .wai-chart { margin-top:.5rem; }
      .wai-chart[role="button"] { border-radius:var(--radius-sm); cursor:pointer; transition:background var(--ease); }
      .wai-chart[role="button"]:hover,.wai-chart[role="button"]:focus-visible { background:color-mix(in srgb,var(--principale) 6%,transparent); outline:none; }
      .wai-chart + .wai-chart { padding-top:.42rem; border-top:1px solid color-mix(in srgb,var(--border-color) 70%,transparent); }
      .wai-chart-heading { display:flex; align-items:baseline; justify-content:space-between; gap:.4rem; margin-bottom:.18rem; font-size:.62rem; }
      .wai-chart-heading > strong { color:var(--text); font-size:.64rem; }
      .wai-chart-legend { display:flex; gap:.42rem; color:var(--text-muted); font-size:.58rem; }
      .wai-chart-legend > span::before { content:'●'; margin-right:.18rem; }
      .wai-chart-legend-offense::before { color:var(--principale); }
      .wai-chart-legend-defense::before { color:var(--bleu); }
      .wai-chart-legend-mining::before,.wai-chart-legend-wins::before { color:var(--vert); }
      .wai-chart-legend-losses::before { color:var(--rouge); }
      .wai-chart-svg { display:block; width:100%; height:66px; overflow:visible; }
      .wai-chart-axis { stroke:var(--border-color); stroke-width:1; }
      .wai-chart-line { fill:none; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; vector-effect:non-scaling-stroke; }
      .wai-chart-line-offense { stroke:var(--principale); }
      .wai-chart-line-defense { stroke:var(--bleu); }
      .wai-chart-line-mining,.wai-chart-line-wins { stroke:var(--vert); }
      .wai-chart-line-losses { stroke:var(--rouge); }
      .wai-combat-win { fill:var(--vert); }
      .wai-combat-loss { fill:var(--rouge); }
      .wai-chart-hit { fill:transparent; pointer-events:all; }
      .wai-chart-zero { stroke:color-mix(in srgb,var(--text-muted) 60%,transparent); }
      .wai-chart-empty { padding:.45rem 0; color:var(--text-muted); font-size:.6rem; font-style:italic; }
      .wai-stats-view { padding:0 .75rem .9rem; }
      .wai-detail-shell { width:100%; color:var(--text); background:var(--surface); border:1px solid var(--border-color);
        border-radius:var(--radius-lg); box-shadow:var(--shadow-sm); overflow:hidden; }
      .wai-detail-header { display:flex; flex-wrap:wrap; align-items:center; gap:.7rem; min-height:42px; padding:.42rem .7rem;
        background:var(--surface-muted); border-bottom:1px solid var(--border-color); color:var(--text); }
      .wai-detail-header > span:first-child { display:flex; align-items:center; color:var(--text); }
      .wai-detail-header > span:first-child i { color:var(--principale); }
      .wai-range-group { display:flex; flex-wrap:wrap; gap:.2rem; margin-left:auto; }
      .wai-range,.wai-detail-close { border:1px solid var(--border-color); color:var(--text-muted); background:var(--surface); cursor:pointer; }
      .wai-range { padding:.2rem .48rem; border-radius:999px; font-size:.68rem; font-weight:600; }
      .wai-range.active,.wai-range:hover { color:#fff; border-color:var(--principale); background:var(--principale); }
      .wai-detail-close { min-height:28px; padding:.2rem .5rem; border-radius:var(--radius-sm); font-size:.68rem; }
      .wai-detail-body { padding:.8rem; }
      .wai-detail-loading { display:flex; align-items:center; justify-content:center; gap:.5rem; min-height:220px; color:var(--text-muted); }
      .wai-detail-content { display:grid; grid-template-columns:1fr 1fr; gap:.8rem; }
      .wai-detail-chart { position:relative; min-height:230px; padding:.55rem; border:1px solid var(--border-color); border-radius:var(--radius-md); background:var(--surface); }
      .wai-detail-chart-combats { grid-column:1 / -1; min-height:290px; }
      .wai-detail-count { grid-column:1 / -1; color:var(--text-muted); font-size:.68rem; text-align:right; }
      @media (max-width:767.98px) { .wai-detail-content { grid-template-columns:1fr; } .wai-detail-chart-combats { grid-column:auto; } }
      .wai-panel-footer { display:flex; flex-direction:column; gap:.12rem; padding:.42rem .78rem; color:var(--text-muted);
        background:var(--surface-muted); border-top:1px solid var(--border-color); font-size:.59rem; line-height:1.25; }
      .wai-panel-footer > span:last-child { opacity:.82; }
      .wai-panel-collapsed { width:46px; }
      .wai-panel-collapsed .wai-panel-body,.wai-panel-collapsed .wai-panel-footer,
      .wai-panel-collapsed .wai-brand strong,.wai-panel-collapsed .wai-connection { display:none; }
      .wai-panel-collapsed .wai-panel-header { justify-content:center; padding:.55rem .35rem; gap:.15rem; }
      .wai-panel-collapsed .wai-brand { font-size:.92rem; }
      .wai-panel-collapsed .wai-collapse { width:18px; }
      @media (max-width:1599.98px) { .wai-panel { top:auto; bottom:1rem; } }
      @media (max-width:767.98px) {
        .wai-panel { right:.5rem; bottom:.5rem; width:min(278px,calc(100vw - 1rem)); }
        .wai-panel.wai-panel-collapsed { width:46px; }
      }
    `;
    document.head.append(style);
  }
