const module = Object.freeze({
  id: 'wai-admin', version: '0.4.0', hostContractVersion: 2,
  async mount(host) {
    if (host.contractVersion !== 2 || !(host.root instanceof HTMLElement)
      || !(host.signal instanceof AbortSignal) || typeof host.getProof !== 'function'
      || typeof host.request !== 'function') throw new Error('Contrat hôte WAI incompatible');
    const proof = await host.getProof();
    if (host.signal.aborted) throw new DOMException('Module annulé', 'AbortError');
    if (proof.playerId !== host.playerId || proof.role !== host.role) throw new Error('Preuve serveur WAI incohérente');
    const el = (tag, cls, value) => { const node=document.createElement(tag);if(cls)node.className=cls;if(value!==undefined)node.textContent=value;return node; };
    const section=el('section','wai-admin-poc wai-admin'),toggle=el('button','btn btn-sm btn-primary wai-admin-poc-toggle','Administrer WAI');
    toggle.type='button';toggle.setAttribute('aria-expanded','false');
    const view=el('div','wai-admin-poc-view wai-admin-view');view.hidden=true;
    const heading=el('div','wai-admin-heading');heading.append(el('strong','','Administration WAI'),el('span','wai-admin-role',proof.role==='maintainer'?'Mainteneur':'Administrateur'));
    const metrics=el('div','wai-admin-metrics'),tabs=el('nav','wai-admin-tabs');tabs.setAttribute('aria-label','Sections d’administration');
    const toolbar=el('form','wai-admin-toolbar'),search=el('input');search.type='search';search.maxLength=80;search.placeholder='Rechercher par nom ou ID…';
    const filter=el('select');for(const [value,label] of [['all','Tous'],['blocked','Bloqués'],['allowed','Autorisés']]){const option=el('option','',label);option.value=value;filter.append(option);}
    const submit=el('button','','Rechercher');submit.type='submit';toolbar.append(search,filter,submit);
    const feedback=el('p','wai-admin-feedback');feedback.setAttribute('role','status');const content=el('div','wai-admin-content'),pager=el('div','wai-admin-pager');
    view.append(heading,metrics,tabs,toolbar,feedback,content,pager);section.append(toggle);const style=el('style');
    style.textContent=`.wai-admin{display:grid;gap:.45rem}.wai-admin-poc-toggle{width:100%}.wai-admin-view{display:grid;gap:.55rem;padding:.5rem;border:1px solid var(--border-color);border-radius:var(--radius-sm);background:var(--surface)}.wai-admin-view[hidden]{display:none}.wai-admin-heading{display:flex;align-items:center;justify-content:space-between}.wai-admin-role,.wai-admin-feedback,.wai-admin-secondary{color:var(--text-muted);font-size:.68rem}.wai-admin-metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:.3rem}.wai-admin-metric{padding:.35rem;border-radius:var(--radius-sm);background:var(--surface-muted);text-align:center}.wai-admin-metric strong{display:block;font-size:.9rem}.wai-admin-metric span{color:var(--text-muted);font-size:.56rem}.wai-admin-tabs{display:flex;gap:.2rem;overflow:auto;border-bottom:1px solid var(--border-color)}.wai-admin-tabs button{padding:.3rem .38rem;border:0;border-bottom:2px solid transparent;background:transparent;color:var(--text-muted);font-size:.62rem}.wai-admin-tabs button[aria-current=true]{border-color:var(--principale);color:var(--principale)}.wai-admin-toolbar{display:flex;gap:.3rem}.wai-admin-toolbar input{min-width:0;flex:1}.wai-admin-toolbar input,.wai-admin-toolbar select,.wai-admin-toolbar button,.wai-admin-row button,.wai-admin-row select,.wai-admin-message button{padding:.3rem .4rem;font-size:.64rem}.wai-admin-feedback{min-height:1em;margin:0;white-space:pre-wrap}.wai-admin-feedback[data-kind=error]{color:var(--rouge)}.wai-admin-feedback[data-kind=success]{color:var(--vert)}.wai-admin-content{display:grid;gap:.3rem;max-height:45vh;overflow:auto}.wai-admin-row,.wai-admin-message,.wai-admin-history{display:grid;gap:.25rem;padding:.45rem;border:1px solid var(--border-color);border-radius:var(--radius-sm)}.wai-admin-row{grid-template-columns:minmax(0,1fr) auto;align-items:center}.wai-admin-row strong{overflow-wrap:anywhere}.wai-admin-badge{display:inline-block;margin-left:.3rem;padding:.08rem .25rem;border-radius:999px;background:var(--surface-muted);color:var(--text-muted);font-size:.55rem}.wai-admin-badge.blocked{color:var(--rouge)}.wai-admin-message textarea{min-height:78px;resize:vertical;white-space:pre-wrap}.wai-admin-history pre{margin:0;overflow:auto;color:var(--text-muted);font-size:.56rem;white-space:pre-wrap}.wai-admin-pager{display:flex;justify-content:flex-end;gap:.3rem}.wai-admin-empty{padding:1rem;color:var(--text-muted);text-align:center}@media(max-width:575px){.wai-admin-metrics{grid-template-columns:1fr}.wai-admin-toolbar{flex-wrap:wrap}.wai-admin-row{grid-template-columns:1fr}}`;
    style.textContent += `.wai-admin-toolbar[hidden]{display:none}.wai-admin-content:has(.wai-admin-dashboard){max-height:none}.wai-admin-view .wai-admin-metrics{grid-template-columns:repeat(auto-fit,minmax(110px,1fr))}.wai-admin-row>div:last-child{display:flex;gap:.25rem}.wai-admin-dashboard{display:grid;gap:.7rem}.wai-admin-chart{width:100%;height:auto;min-height:140px;background:var(--surface-muted);border-radius:var(--radius-sm)}.wai-admin-chart-key{display:flex;gap:.8rem;font-size:.65rem;color:var(--text-muted)}.wai-admin-chart-key span::before{content:'';display:inline-block;width:.65rem;height:.65rem;margin-right:.25rem;border-radius:2px;background:var(--principale)}.wai-admin-chart-key span+span::before{background:var(--vert)}.wai-admin-dashboard h3{font-size:.82rem;margin:0}.wai-admin-data-list{display:grid;gap:.25rem}.wai-admin-data-list article{padding:.4rem;border:1px solid var(--border-color);border-radius:var(--radius-sm);font-size:.68rem}.wai-admin-data-list small{display:block;color:var(--text-muted)}.wai-admin-daily-table{width:100%;font-size:.65rem}.wai-admin-daily-table td,.wai-admin-daily-table th{padding:.2rem;text-align:right}.wai-admin-daily-table td:first-child,.wai-admin-daily-table th:first-child{text-align:left}`;
    style.textContent += `.wai-admin-chart-line{fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;vector-effect:non-scaling-stroke}.wai-admin-chart-axis{stroke:var(--border-color);stroke-width:1}`;
    style.textContent += `.wai-admin-chart-open{display:block;width:100%;padding:.35rem;border:1px solid var(--border-color);border-radius:var(--radius-sm);background:var(--surface-muted);color:var(--text);text-align:left;cursor:pointer}.wai-admin-chart-open:hover,.wai-admin-chart-open:focus-visible{border-color:var(--principale);outline:none}.wai-admin-chart-open .wai-admin-chart{min-height:0;height:68px;background:transparent}.wai-admin-chart-detail{display:flex;align-items:center;justify-content:space-between;gap:.5rem}.wai-admin-chart-detail select{font:inherit;font-size:.72rem;padding:.25rem}.wai-admin-chart-tick{fill:var(--text-muted);font-size:11px}.wai-admin-chart-hit{fill:transparent;stroke:none;pointer-events:all}`;
    host.root.replaceChildren(style,section);
    const state={section:'dashboard',q:'',status:'all',cursor:null,cursors:[],data:null,playerId:null,chartDetail:false,days:30};const labels={dashboard:'Vue d’ensemble',players:'Joueurs',alliances:'Alliances',messages:'Messages',roles:'Responsabilités',history:'Historique'};
    const message=(value='',kind='')=>{feedback.textContent=value;feedback.dataset.kind=kind;};
    const uuid=()=>crypto.randomUUID?crypto.randomUUID():`${Date.now().toString(16).padStart(8,'0')}-0000-4000-8000-${Math.random().toString(16).slice(2,14).padEnd(12,'0')}`;
    const mutate=async body=>{message('Enregistrement…');try{await host.request('mutate',{method:'POST',body:{request_id:uuid(),...body}});message('Modification enregistrée.','success');await load(true);}catch(error){message(error?.code==='version_conflict'?'Cette donnée a changé. Rechargez avant de réessayer.':error?.message??'Modification refusée.','error');}};
    const metric=(value,label)=>{const node=el('div','wai-admin-metric');node.append(el('strong','',String(value)),el('span','',label));return node;};
    const dateTime=value=>value?new Date(value).toLocaleString('fr-FR'):'Aucune activité connue';
    function chart(rows,first,second,label,compact=false){
      const box=el('div','wai-admin-dashboard'),surface=compact?el('button','wai-admin-chart-open'):box;
      const key=el('div','wai-admin-chart-key');key.append(el('span','',first.label),el('span','',second.label));
      if(compact){surface.type='button';surface.setAttribute('aria-label',`${label} : ouvrir les statistiques détaillées`);surface.onclick=()=>{state.chartDetail=true;state.days=30;void load();};}
      surface.append(key);
      if(!rows.length){surface.append(el('p','wai-admin-secondary','Aucune donnée pour cette période.'));if(compact)box.append(surface);return box;}
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('class','wai-admin-chart');svg.setAttribute('viewBox',compact?'0 0 600 90':'0 0 600 180');
      svg.setAttribute('role','img');svg.setAttribute('aria-label',label);
      if(compact)svg.setAttribute('preserveAspectRatio','none');
      const peak=Math.max(1,...rows.flatMap(row=>[Number(row[first.key])||0,Number(row[second.key])||0]));
      const x=index=>(compact?8:40)+index*(compact?584:536)/Math.max(1,rows.length-1);
      const y=(value,maximum)=> (compact?80:138)-(Number(value)||0)/maximum*(compact?70:115);
      const lineElement=(x1,x2,y1,y2)=>{const line=document.createElementNS('http://www.w3.org/2000/svg','line');for(const [name,value] of Object.entries({x1,x2,y1,y2}))line.setAttribute(name,String(value));line.setAttribute('class','wai-admin-chart-axis');svg.append(line);};
      if(!compact){
        for(const value of [0,peak/2,peak]){
          const position=y(value,peak);lineElement(40,576,position,position);
          const tick=document.createElementNS('http://www.w3.org/2000/svg','text');tick.setAttribute('class','wai-admin-chart-tick');tick.setAttribute('x','35');tick.setAttribute('y',String(position+3));tick.setAttribute('text-anchor','end');tick.textContent=String(Number(value.toFixed(1)));svg.append(tick);
        }
      }
      for(const [series,color] of [[first,'var(--principale)'],[second,'var(--vert)']]){
        const maximum=compact?Math.max(1,...rows.map(row=>Number(row[series.key])||0)):peak;
        const line=document.createElementNS('http://www.w3.org/2000/svg','polyline');
        line.setAttribute('class','wai-admin-chart-line');line.setAttribute('stroke',color);
        line.setAttribute('points',rows.map((row,index)=>`${x(index).toFixed(1)},${y(row[series.key],maximum).toFixed(1)}`).join(' '));svg.append(line);
        if(!compact)for(const [index,row] of rows.entries()){
          const hit=document.createElementNS('http://www.w3.org/2000/svg','circle');
          hit.setAttribute('class','wai-admin-chart-hit');hit.setAttribute('cx',String(x(index)));
          hit.setAttribute('cy',String(y(row[series.key],maximum)));hit.setAttribute('r','6');
          const title=document.createElementNS('http://www.w3.org/2000/svg','title');title.textContent=`${row.day} · ${series.label} : ${Number(row[series.key])||0}`;
          hit.append(title);svg.append(hit);
        }
      }
      if(!compact)for(const index of [...new Set([0,Math.floor((rows.length-1)/2),rows.length-1])]){
        const tick=document.createElementNS('http://www.w3.org/2000/svg','text');tick.setAttribute('class','wai-admin-chart-tick');tick.setAttribute('x',String(x(index)));tick.setAttribute('y','162');tick.setAttribute('text-anchor',index===0?'start':index===rows.length-1?'end':'middle');tick.textContent=String(rows[index].day).slice(5);svg.append(tick);
      }
      surface.append(svg);if(compact)box.append(surface);return box;
    }
    function dailyTable(rows,columns){const details=el('details'),summary=el('summary','','Voir les chiffres jour par jour'),table=el('table','wai-admin-daily-table'),head=el('tr');for(const column of ['Jour',...columns.map(item=>item.label)])head.append(el('th','',column));table.append(head);for(const row of rows){const tr=el('tr');tr.append(el('td','',row.day));for(const column of columns)tr.append(el('td','',String(row[column.key]??0)));table.append(tr);}details.append(summary,table);return details;}
    function dashboard(data){
      metrics.replaceChildren(metric(data.totals.combat,'Combats enregistrés'),metric(data.totals.spy,'Espionnages enregistrés'),metric(data.users.installed,'Joueurs associés'),metric(data.users.active30,'Actifs sur 30 jours'));
      content.replaceChildren();pager.replaceChildren();const box=el('div','wai-admin-dashboard');
      const series=[{key:'combat',label:'Combats'},{key:'spy',label:'Espionnages'}];
      if(state.chartDetail){
        const header=el('div','wai-admin-chart-detail'),back=el('button','btn btn-sm btn-secondary','← Vue d’ensemble'),period=el('select');
        back.type='button';back.onclick=()=>{state.chartDetail=false;state.days=30;void load();};
        period.setAttribute('aria-label','Période des statistiques');
        for(const days of [7,30,90]){const option=el('option','',`${days} jours`);option.value=String(days);option.selected=days===state.days;period.append(option);}
        period.onchange=()=>{state.days=Number(period.value);void load();};header.append(back,period);
        box.append(header,el('h3','',`Rapports reçus sur ${state.days} jours`),chart(data.daily,...series,'Combats et espionnages reçus par jour'),dailyTable(data.daily,series),el('p','wai-admin-secondary','Les imports anciens sont comptés au jour de leur réception par WAI.'));
      }else{
        box.append(el('h3','','Rapports reçus · tendance sur 30 jours'),chart(data.daily,...series,'Tendance des combats et espionnages reçus par jour',true),el('p','wai-admin-secondary','Courbes de tendance à échelles indépendantes · cliquer pour voir les valeurs et choisir la période.'));
      }
      box.append(el('p','wai-admin-secondary',`${data.users.requests30} requêtes WAI authentifiées sur 30 jours · suivi d’usage disponible depuis l’activation de cette version.`));
      content.append(box);
    }
    function playerActivity(data){
      metrics.replaceChildren(metric(data.totals.combat,'Combats enregistrés'),metric(data.totals.spy,'Espionnages enregistrés'),metric(data.usage.reduce((total,row)=>total+row.status+row.ingest,0),'Requêtes suivies'));
      content.replaceChildren();pager.replaceChildren();const box=el('div','wai-admin-dashboard'),back=el('button','btn btn-sm btn-secondary','Retour aux joueurs');
      back.type='button';back.onclick=()=>{state.section='players';state.playerId=null;void load();};box.append(back);
      box.append(el('h3','',`${data.identity?.name||'Joueur'} #${data.playerId}`),el('p','wai-admin-secondary',`Alliance : ${data.identity?.alliance||'inconnue'} · Dernière version signalée : ${data.identity?.clientVersion||'inconnue'} · Dernier statut : ${dateTime(data.identity?.lastSeenAt)}`));
      const reportSeries=[{key:'combat',label:'Combats'},{key:'spy',label:'Espionnages'}];
      box.append(el('h3','','Rapports reçus sur 30 jours'),chart(data.daily,...reportSeries,'Rapports du joueur reçus par jour'),dailyTable(data.daily,reportSeries));
      const usage=[...data.usage].reverse().slice(-30),usageSeries=[{key:'status',label:'Statuts'},{key:'ingest',label:'Collectes'}];
      box.append(el('h3','','Utilisation quotidienne'),chart(usage,...usageSeries,'Requêtes authentifiées du joueur par jour'),dailyTable(usage,usageSeries));
      const versions=el('div','wai-admin-data-list');for(const item of data.versions)versions.append(el('article','',`${item.version} · ${item.requests} requêtes · du ${dateTime(item.firstSeenAt)} au ${dateTime(item.lastSeenAt)}`));
      box.append(el('h3','','Versions du client'),versions.childElementCount?versions:el('p','wai-admin-secondary','Aucune version enregistrée.'));
      const ips=el('div','wai-admin-data-list');for(const item of data.ips){const row=el('article','',`${item.ip} · ${item.requests} requêtes`);row.append(el('small','',`Première vue : ${dateTime(item.firstSeenAt)} · Dernière vue : ${dateTime(item.lastSeenAt)}`));ips.append(row);}
      box.append(el('h3','','Adresses IP · 30 jours'));
      if(!data.ip_capture_enabled)box.append(el('p','wai-admin-secondary','Capture IP inactive : proxy de confiance non configuré.'));
      box.append(ips.childElementCount?ips:el('p','wai-admin-secondary','Aucune adresse enregistrée.'));
      content.append(box);
    }
    function identity(item,kind){const id=item.player_id??item.alliance_id,name=kind==='player'?item.player_name:item.alliance_name,box=el('div');box.append(el('strong','',name||`${kind==='player'?'Joueur':'Alliance'} #${id}`),el('span','wai-admin-secondary',`#${id}${item.alliance_name?` · ${item.alliance_name}`:''}`));return box;}
    function access(kind,items){for(const item of items){const row=el('div','wai-admin-row'),left=identity(item,kind),blocked=Boolean(item.blocked),badge=el('span',`wai-admin-badge ${blocked?'blocked':''}`,blocked?(kind==='player'?'Bloqué':'Interdite'):'Autorisé');left.querySelector('strong').append(badge);if(item.role)left.append(el('span','wai-admin-secondary',item.role));const actions=el('div'),button=el('button','',blocked?'Rétablir':'Gérer');button.type='button';button.disabled=Boolean(kind==='player'&&item.role&&proof.role!=='maintainer');button.onclick=async()=>{const next=!blocked,id=item.player_id??item.alliance_id,action=next?(kind==='player'?'le blocage du joueur':'l’interdiction de l’alliance'):(kind==='player'?'le rétablissement du joueur':'le rétablissement de l’alliance');if(!window.confirm(`Confirmer ${action} #${id} ?`))return;let override=null;if(next){override=window.prompt('Message personnalisé facultatif (vide = défaut)',item.message_override??'');if(override===null)return;}await mutate({action:kind==='player'?'player_access':'alliance_access',target_id:Number(id),expected_version:item.version,blocked:next,message:override});};actions.append(button);if(kind==='player'){const activity=el('button','','Activité');activity.type='button';activity.onclick=()=>{state.playerId=Number(item.player_id);state.section='activity';void load();};actions.prepend(activity);}row.append(left,actions);content.append(row);}}
    function messages(data){for(const [key,label] of [['account_blocked','Compte bloqué'],['alliance_denied','Alliance interdite']]){const current=data.defaults[key],card=el('label','wai-admin-message',label),area=el('textarea');area.maxLength=2000;area.value=current.body;const save=el('button','','Enregistrer');save.type='button';save.onclick=()=>{if(window.confirm(`Confirmer la modification du message « ${label} » ?`))void mutate({action:'default_message',key,expected_version:current.version,body:area.value});};card.append(area,save);content.append(card);}}
    function roles(items){for(const item of items){const row=el('div','wai-admin-row'),left=identity(item,'player'),select=el('select');for(const [value,label] of [['','Joueur'],['administrator','Administrateur'],['maintainer','Mainteneur']]){const option=el('option','',label);option.value=value;option.selected=(item.role??'')===value;select.append(option);}select.disabled=proof.role!=='maintainer';select.onchange=async()=>{if(!window.confirm(`Confirmer le rôle ${select.options[select.selectedIndex].text} pour #${item.player_id} ?`)){select.value=item.role??'';return;}await mutate({action:'role',target_id:Number(item.player_id),expected_version:item.version,role:select.value||null});};row.append(left,select);content.append(row);}}
    function history(items){for(const item of items){const card=el('article','wai-admin-history');card.append(el('strong','',`${item.action} · ${item.target_kind} #${item.target_id}`),el('span','wai-admin-secondary',`Par #${item.actor_player_id} · ${new Date(item.created_at).toLocaleString('fr-FR')}`));const details=el('pre');details.textContent=JSON.stringify({avant:item.before_value,après:item.after_value},null,2);card.append(details);content.append(card);}}
    function render(data){
      [...tabs.children].forEach(button=>button.setAttribute('aria-current',String(button.dataset.section===state.section)));
      toolbar.hidden=['messages','dashboard','activity'].includes(state.section);
      filter.hidden=!['players','alliances'].includes(state.section);
      if(state.section==='dashboard')return dashboard(data);
      if(state.section==='activity')return playerActivity(data);
      metrics.replaceChildren(metric(data.counts.blocked_players,'Joueurs bloqués'),metric(data.counts.denied_alliances,'Alliances interdites'),metric(data.counts.responsibles,'Responsables'));
      content.replaceChildren();pager.replaceChildren();
      if(!data.items.length)content.append(el('p','wai-admin-empty','Aucun résultat.'));
      else if(state.section==='players')access('player',data.items);
      else if(state.section==='alliances')access('alliance',data.items);
      else if(state.section==='messages')messages(data);
      else if(state.section==='roles')roles(data.items);
      else history(data.items);
      if(state.cursors.length){const back=el('button','','Précédent');back.onclick=()=>{state.cursor=state.cursors.pop()??null;void load();};pager.append(back);}
      if(data.next_cursor){const next=el('button','','Suivant');next.onclick=()=>{state.cursors.push(state.cursor);state.cursor=data.next_cursor;void load();};pager.append(next);}
    }
    let loadGeneration=0;
    async function load(silent=false) {
      const generation=++loadGeneration;
      const analytics=['dashboard','activity'].includes(state.section);
      const query=analytics?(state.section==='activity'?{player_id:state.playerId}:{days:state.chartDetail?state.days:30}):{section:state.section,q:state.q,status:state.status,...(state.cursor?{cursor:state.cursor}:{})};
      const current=()=>!host.signal.aborted&&generation===loadGeneration;
      if(!silent){message('Chargement…');content.replaceChildren();pager.replaceChildren();}
      try {
        const data=await host.request(analytics?'analytics':'state',{query});
        if(!current())return;
        if(analytics?data.scope!==(state.section==='dashboard'?'global':'player'):data.section!==query.section)throw new Error('Section de réponse incohérente');
        state.data=data;render(data);if(!silent)message();
      } catch(error) {
        if(current())message(error?.message??'Administration indisponible.','error');
      }
    }
    for(const key of Object.keys(labels)){const button=el('button','',labels[key]);button.type='button';button.dataset.section=key;button.onclick=()=>{state.section=key;state.playerId=null;state.chartDetail=false;state.days=30;state.cursor=null;state.cursors=[];void load();};tabs.append(button);}toolbar.onsubmit=event=>{event.preventDefault();state.q=search.value.trim();state.status=filter.value;state.cursor=null;state.cursors=[];void load();};
    let hiddenSiblings=[],nativeActive=null;
    const closeView=()=>{
      view.hidden=true;view.remove();toggle.setAttribute('aria-expanded','false');
      hiddenSiblings.forEach(({element,hidden})=>{element.hidden=hidden;});hiddenSiblings=[];
      nativeActive?.classList.add('active');nativeActive=null;
    };
    const openView=()=>{
      const container=document.querySelector('#contenu_connecte'),menu=document.querySelector('#menu_principal');
      if(!container||!menu)return;
      document.dispatchEvent(new Event('wai:content-view-opening'));
      nativeActive=menu.querySelector('.nav-link.active');nativeActive?.classList.remove('active');
      hiddenSiblings=[...container.children].filter(element=>element!==menu&&element.id!=='menu_joueur'&&!element.contains(host.root))
        .map(element=>({element,hidden:element.hidden}));
      hiddenSiblings.forEach(({element})=>{element.hidden=true;});
      view.classList.add('col-12');menu.insertAdjacentElement('afterend',view);
      view.hidden=false;toggle.setAttribute('aria-expanded','true');view.scrollIntoView?.({block:'start'});
      void load();
    };
    const back=el('button','wai-admin-back','Retour');back.type='button';back.onclick=closeView;heading.append(back);
    const onToggle=()=>{if(view.hidden)openView();else closeView();};
    const onNavigation=event=>{if(event.target.closest?.('#menu_principal a, #menu_joueur a'))closeView();};
    toggle.addEventListener('click',onToggle);
    document.addEventListener('wai:content-view-opening',closeView);
    document.addEventListener('click',onNavigation,true);
    const refresh=()=>{if(!view.hidden&&!view.contains(document.activeElement))void load(true);};
    const timer=window.setInterval(refresh,30000);document.addEventListener('visibilitychange',refresh);
    let cleaned=false;
    const cleanup=()=>{
      if(cleaned)return;cleaned=true;closeView();window.clearInterval(timer);
      document.removeEventListener('visibilitychange',refresh);
      document.removeEventListener('wai:content-view-opening',closeView);
      document.removeEventListener('click',onNavigation,true);
      toggle.removeEventListener('click',onToggle);host.root.replaceChildren();
    };
    host.signal.addEventListener('abort',cleanup,{once:true});return cleanup;
  }
});
export default module;
