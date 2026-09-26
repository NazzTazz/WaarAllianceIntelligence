const module = Object.freeze({
  id: 'wai-admin', version: '0.6.1', hostContractVersion: 2,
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
    const toolbar=el('form','wai-admin-toolbar'),search=el('input');search.type='search';search.maxLength=80;search.placeholder='Nom ou ID…';
    const searchLabel=el('label','wai-admin-search','Rechercher');searchLabel.append(search);
    const filter=el('select');filter.setAttribute('aria-label','Filtrer par statut');for(const [value,label] of [['all','Tous les statuts'],['blocked','Bloqués'],['allowed','Autorisés']]){const option=el('option','',label);option.value=value;filter.append(option);}
    const submit=el('button','wai-admin-search-submit','Rechercher');submit.type='submit';toolbar.append(searchLabel,filter,submit);
    const feedback=el('p','wai-admin-feedback');feedback.setAttribute('role','status');const content=el('div','wai-admin-content'),pager=el('div','wai-admin-pager');
    view.append(heading,metrics,tabs,toolbar,feedback,content,pager);section.append(toggle);const style=el('style');
    style.textContent=`.wai-admin{display:grid;gap:.45rem}.wai-admin-poc-toggle{width:100%}.wai-admin-view{display:grid;gap:.55rem;padding:.5rem;border:1px solid var(--border-color);border-radius:var(--radius-sm);background:var(--surface)}.wai-admin-view[hidden]{display:none}.wai-admin-heading{display:flex;align-items:center;justify-content:space-between}.wai-admin-role,.wai-admin-feedback,.wai-admin-secondary{color:var(--text-muted);font-size:.68rem}.wai-admin-metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:.3rem}.wai-admin-metric{padding:.35rem;border-radius:var(--radius-sm);background:var(--surface-muted);text-align:center}.wai-admin-metric strong{display:block;font-size:.9rem}.wai-admin-metric span{color:var(--text-muted);font-size:.56rem}.wai-admin-tabs{display:flex;gap:.2rem;overflow:auto;border-bottom:1px solid var(--border-color)}.wai-admin-tabs button{padding:.3rem .38rem;border:0;border-bottom:2px solid transparent;background:transparent;color:var(--text-muted);font-size:.62rem}.wai-admin-tabs button[aria-current=true]{border-color:var(--principale);color:var(--principale)}.wai-admin-toolbar{display:flex;gap:.3rem}.wai-admin-toolbar input{min-width:0;flex:1}.wai-admin-toolbar input,.wai-admin-toolbar select,.wai-admin-toolbar button,.wai-admin-row button,.wai-admin-row select,.wai-admin-message button{padding:.3rem .4rem;font-size:.64rem}.wai-admin-feedback{min-height:1em;margin:0;white-space:pre-wrap}.wai-admin-feedback[data-kind=error]{color:var(--rouge)}.wai-admin-feedback[data-kind=success]{color:var(--vert)}.wai-admin-content{display:grid;gap:.3rem;max-height:45vh;overflow:auto}.wai-admin-row,.wai-admin-message,.wai-admin-history{display:grid;gap:.25rem;padding:.45rem;border:1px solid var(--border-color);border-radius:var(--radius-sm)}.wai-admin-row{grid-template-columns:minmax(0,1fr) auto;align-items:center}.wai-admin-row strong{overflow-wrap:anywhere}.wai-admin-badge{display:inline-block;margin-left:.3rem;padding:.08rem .25rem;border-radius:999px;background:var(--surface-muted);color:var(--text-muted);font-size:.55rem}.wai-admin-badge.blocked{color:var(--rouge)}.wai-admin-message textarea{min-height:78px;resize:vertical;white-space:pre-wrap}.wai-admin-history pre{margin:0;overflow:auto;color:var(--text-muted);font-size:.56rem;white-space:pre-wrap}.wai-admin-pager{display:flex;justify-content:flex-end;gap:.3rem}.wai-admin-empty{padding:1rem;color:var(--text-muted);text-align:center}@media(max-width:575px){.wai-admin-metrics{grid-template-columns:1fr}.wai-admin-toolbar{flex-wrap:wrap}.wai-admin-row{grid-template-columns:1fr}}`;
    style.textContent += `.wai-admin-toolbar[hidden]{display:none}.wai-admin-content:has(.wai-admin-dashboard){max-height:none}.wai-admin-view .wai-admin-metrics{grid-template-columns:repeat(auto-fit,minmax(110px,1fr))}.wai-admin-row>div:last-child{display:flex;gap:.25rem}.wai-admin-dashboard{display:grid;gap:.7rem}.wai-admin-chart{width:100%;height:auto;min-height:140px;background:var(--surface-muted);border-radius:var(--radius-sm)}.wai-admin-chart-key{display:flex;gap:.8rem;font-size:.65rem;color:var(--text-muted)}.wai-admin-chart-key span::before{content:'';display:inline-block;width:.65rem;height:.65rem;margin-right:.25rem;border-radius:2px;background:var(--principale)}.wai-admin-chart-key span+span::before{background:var(--vert)}.wai-admin-dashboard h3{font-size:.82rem;margin:0}.wai-admin-data-list{display:grid;gap:.25rem}.wai-admin-data-list article{padding:.4rem;border:1px solid var(--border-color);border-radius:var(--radius-sm);font-size:.68rem}.wai-admin-data-list small{display:block;color:var(--text-muted)}.wai-admin-daily-table{width:100%;font-size:.65rem}.wai-admin-daily-table td,.wai-admin-daily-table th{padding:.2rem;text-align:right}.wai-admin-daily-table td:first-child,.wai-admin-daily-table th:first-child{text-align:left}`;
    style.textContent += `.wai-admin-chart-line{fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;vector-effect:non-scaling-stroke}.wai-admin-chart-axis{stroke:var(--border-color);stroke-width:1}`;
    style.textContent += `.wai-admin-chart-open{display:block;width:100%;padding:.35rem;border:1px solid var(--border-color);border-radius:var(--radius-sm);background:var(--surface-muted);color:var(--text);text-align:left;cursor:pointer}.wai-admin-chart-open:hover,.wai-admin-chart-open:focus-visible{border-color:var(--principale);outline:none}.wai-admin-chart-open .wai-admin-chart{min-height:0;height:68px;background:transparent}.wai-admin-chart-detail{display:flex;align-items:center;gap:.65rem;flex-wrap:wrap;padding:.65rem .7rem;border:1px solid var(--border-color);border-radius:9px;background:var(--surface-muted)}.wai-admin-chart-detail-copy{display:grid;gap:.12rem;min-width:180px;flex:1}.wai-admin-chart-detail-copy h3,.wai-admin-chart-detail-copy p{margin:0}.wai-admin-chart-back{min-height:32px;padding:.35rem .55rem;border:1px solid var(--border-color);border-radius:7px;background:var(--surface);color:var(--text);font:inherit;font-size:.72rem;font-weight:600;cursor:pointer}.wai-admin-chart-back:hover{border-color:var(--principale);color:var(--principale)}.wai-admin-chart-periods{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:.2rem}.wai-admin-chart-periods button{padding:.2rem .48rem;border:1px solid var(--border-color);border-radius:999px;background:var(--surface);color:var(--text-muted);font:inherit;font-size:.68rem;font-weight:600;cursor:pointer}.wai-admin-chart-periods button[aria-current=true],.wai-admin-chart-periods button:hover{border-color:var(--principale);background:var(--principale);color:#fff}.wai-admin-chart-periods button:focus-visible,.wai-admin-chart-back:focus-visible{outline:2px solid var(--principale);outline-offset:2px}.wai-admin-chart-tick{fill:var(--text-muted);font-size:11px}.wai-admin-chart-panel{position:relative;padding:.55rem;border:1px solid var(--border-color);border-radius:9px;background:var(--surface)}.wai-admin-chart-marker{stroke:var(--text-muted);stroke-width:1;stroke-dasharray:3 3;pointer-events:none}.wai-admin-chart-tooltip[hidden]{display:none}.wai-admin-chart-tooltip{position:absolute;z-index:2;pointer-events:none;min-width:120px;max-width:220px;padding:.4rem .55rem;border:1px solid var(--border-color);border-radius:var(--radius-sm);background:var(--surface);box-shadow:var(--shadow-sm);color:var(--text);font-size:.7rem;line-height:1.4}.wai-admin-chart-tooltip strong,.wai-admin-chart-tooltip span{display:block;white-space:nowrap}.wai-admin-chart-tooltip span::before{content:'●';margin-right:.35rem;color:var(--series-color)}`;
    style.textContent += `
      .wai-admin-view{padding:1rem;gap:.9rem;border-radius:12px;box-shadow:0 12px 34px rgba(15,23,42,.08)}
      .wai-admin-heading{padding-bottom:.55rem;border-bottom:1px solid var(--border-color)}
      .wai-admin-heading strong{font-size:1.05rem;letter-spacing:-.02em}
      .wai-admin-role{font-size:.76rem;font-weight:600}
      .wai-admin-tabs{gap:.25rem;padding-bottom:.2rem}
      .wai-admin-tabs button{padding:.5rem .65rem;border-radius:7px 7px 0 0;font-size:.78rem;font-weight:600;white-space:nowrap;cursor:pointer}
      .wai-admin-tabs button[aria-current=true]{background:color-mix(in srgb,var(--principale) 10%,var(--surface));color:var(--text)}
      .wai-admin-view .wai-admin-metrics{gap:.55rem}
      .wai-admin-metric{padding:.7rem .55rem;text-align:left;border:1px solid var(--border-color)}
      .wai-admin-metric strong{font-size:1.2rem;font-variant-numeric:tabular-nums}
      .wai-admin-metric span{font-size:.7rem}
      .wai-admin-toolbar{display:flex;align-items:end;gap:.5rem;padding:.7rem;border:1px solid var(--border-color);border-radius:9px;background:var(--surface-muted)}
      .wai-admin-search{display:grid;gap:.25rem;flex:1;min-width:180px;color:var(--text-muted);font-size:.7rem;font-weight:700}
      .wai-admin-toolbar input,.wai-admin-toolbar select,.wai-admin-toolbar button,.wai-admin-row button,.wai-admin-row select,.wai-admin-message button,.wai-admin-message textarea{min-height:36px;padding:.45rem .65rem;border:1px solid var(--border-color);border-radius:7px;background:var(--surface);color:var(--text);font:inherit;font-size:.78rem}
      .wai-admin-toolbar input:focus-visible,.wai-admin-toolbar select:focus-visible,.wai-admin-row button:focus-visible,.wai-admin-row select:focus-visible,.wai-admin-chart-open:focus-visible{outline:2px solid var(--principale);outline-offset:2px}
      .wai-admin-search-submit{background:var(--principale)!important;border-color:var(--principale)!important;color:white!important;font-weight:700!important;cursor:pointer}
      .wai-admin-row{gap:.8rem;padding:.75rem;border-radius:9px;background:var(--surface)}
      .wai-admin-row>div:first-child{display:grid;gap:.2rem;min-width:0}
      .wai-admin-row strong{font-size:.82rem}
      .wai-admin-row .wai-admin-secondary{font-size:.69rem}
      .wai-admin-row button{cursor:pointer;font-weight:600}
      .wai-admin-row .wai-admin-danger{color:var(--rouge);border-color:color-mix(in srgb,var(--rouge) 40%,var(--border-color))}
      .wai-admin-row .wai-admin-restore{color:var(--vert);border-color:color-mix(in srgb,var(--vert) 45%,var(--border-color))}
      .wai-admin-badge{font-size:.63rem;padding:.17rem .42rem;vertical-align:middle}
      .wai-admin-overview-cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.7rem}
      .wai-admin-overview-card{min-width:0;padding:.65rem;border:1px solid var(--border-color);border-radius:9px;background:var(--surface);color:var(--text);transition:border-color .15s ease,box-shadow .15s ease,transform .15s ease}
      .wai-admin-overview-card:hover,.wai-admin-overview-card:focus-visible{border-color:var(--principale);box-shadow:0 5px 16px rgba(15,23,42,.08);transform:translateY(-1px)}
      .wai-admin-card-heading{display:flex;align-items:baseline;justify-content:space-between;gap:.4rem;padding:0;border:0;background:transparent}
      .wai-admin-card-heading h3{color:inherit;font-size:.82rem}
      .wai-admin-card-heading strong{font-size:1rem;font-variant-numeric:tabular-nums}
      .wai-admin-card-heading.wai-admin-recent-error strong{color:var(--rouge,#c03648)}
      .wai-admin-overview-card .wai-admin-chart-key{flex-wrap:wrap;gap:.18rem .55rem;min-height:1.55rem;padding:.22rem .55rem .05rem}
      .wai-admin-overview-card .wai-admin-chart-key span{color:var(--series-color)}
      .wai-admin-chart-key span::before{width:.8rem;height:2px;vertical-align:middle;background:var(--series-color)!important}
      .wai-admin-overview-card .wai-admin-chart{display:block;height:72px;border-radius:0}
      .wai-admin-chart-error-area{fill:#c33b4b;fill-opacity:.16;stroke:none;pointer-events:none}
      .wai-admin-content{max-height:none;overflow:visible}
      .wai-admin-dashboard{min-width:0}
      .wai-admin-chart-detail-copy h3{font-size:.9rem;text-align:left}
      .wai-admin-chart-detail-copy p{font-size:.69rem}
      .wai-admin-daily-table{width:100%;font-size:.73rem}
      .wai-admin-daily-table td,.wai-admin-daily-table th{padding:.35rem .45rem;border-bottom:1px solid var(--border-color)}
      .wai-admin-daily-table th{color:var(--text-muted)}
      @media(max-width:700px){.wai-admin-overview-cards{grid-template-columns:1fr}.wai-admin-toolbar{flex-wrap:wrap}.wai-admin-search{flex-basis:100%}.wai-admin-row{grid-template-columns:1fr}.wai-admin-chart-detail-copy{order:3;flex-basis:100%}.wai-admin-chart-periods{margin-left:auto}}
    `;
    host.root.replaceChildren(style,section);
    const state={section:'dashboard',q:'',status:'all',cursor:null,cursors:[],data:null,playerId:null,chartDetail:null,days:30,operationsCategory:'updates',operationsPeriod:'24h'};const labels={dashboard:'Vue d’ensemble',operations:'Operations',players:'Joueurs',alliances:'Alliances',messages:'Messages',roles:'Responsabilités',history:'Historique'};
    const message=(value='',kind='')=>{feedback.textContent=value;feedback.dataset.kind=kind;};
    const uuid=()=>crypto.randomUUID?crypto.randomUUID():`${Date.now().toString(16).padStart(8,'0')}-0000-4000-8000-${Math.random().toString(16).slice(2,14).padEnd(12,'0')}`;
    const mutate=async body=>{message('Enregistrement…');try{await host.request('mutate',{method:'POST',body:{request_id:uuid(),...body}});message('Modification enregistrée.','success');await load(true);}catch(error){message(error?.code==='version_conflict'?'Cette donnée a changé. Rechargez avant de réessayer.':error?.message??'Modification refusée.','error');}};
    const metric=(value,label)=>{const node=el('div','wai-admin-metric');node.append(el('strong','',String(value)),el('span','',label));return node;};
    const dateTime=value=>value?new Date(value).toLocaleString('fr-FR'):'Aucune activité connue';
    function chart(rows,series,label,compact=false){
      const box=el('div',compact?'wai-admin-dashboard':'wai-admin-dashboard wai-admin-chart-panel'),surface=compact?el('div'):box;
      const key=el('div','wai-admin-chart-key');
      for(const item of series){const legend=el('span','',item.label);legend.style.setProperty('--series-color',compact?(item.compactColor??item.color):item.color);key.append(legend);}
      surface.append(key);
      if(!rows.length){surface.append(el('p','wai-admin-secondary','Aucune donnée pour cette période.'));if(compact)box.append(surface);return box;}
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('class','wai-admin-chart');svg.setAttribute('viewBox',compact?'0 0 600 82':'0 0 600 180');
      svg.setAttribute('role','img');svg.setAttribute('aria-label',label);
      if(compact)svg.setAttribute('preserveAspectRatio','none');
      const peak=Math.max(1,...rows.flatMap(row=>series.map(item=>Number(row[item.key])||0)));
      const x=index=>(compact?8:40)+index*(compact?584:536)/Math.max(1,rows.length-1);
      const y=(value,maximum)=> (compact?80:138)-(Number(value)||0)/maximum*(compact?70:115);
      const lineElement=(x1,x2,y1,y2)=>{const line=document.createElementNS('http://www.w3.org/2000/svg','line');for(const [name,value] of Object.entries({x1,x2,y1,y2}))line.setAttribute(name,String(value));line.setAttribute('class','wai-admin-chart-axis');svg.append(line);};
      const compactPath=points=>{
        const path=[`M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`];
        for(let index=1;index<points.length-1;index++){
          const previous=points[index-1],current=points[index],next=points[index+1];
          const before=Math.min(4,Math.hypot(current[0]-previous[0],current[1]-previous[1])/4);
          const after=Math.min(4,Math.hypot(next[0]-current[0],next[1]-current[1])/4);
          const toward=(from,to,distance)=>{const length=Math.hypot(to[0]-from[0],to[1]-from[1])||1;return [(from[0]+(to[0]-from[0])*distance/length).toFixed(1),(from[1]+(to[1]-from[1])*distance/length).toFixed(1)];};
          const entry=toward(current,previous,before),exit=toward(current,next,after);
          path.push(`L ${entry.join(' ')} Q ${current[0].toFixed(1)} ${current[1].toFixed(1)} ${exit.join(' ')}`);
        }
        path.push(`L ${points.at(-1).map(value=>value.toFixed(1)).join(' ')}`);
        return path.join(' ');
      };
      if(compact){
        const errors=series.find(item=>item.key==='errors');
        if(errors&&rows.some(row=>Number(row.errors)>0)){
          const maximum=Math.max(1,...rows.map(row=>Number(row.errors)||0));
          const points=rows.map((row,index)=>[x(index),y(row.errors,maximum)]);
          const area=document.createElementNS('http://www.w3.org/2000/svg','path');
          area.setAttribute('class','wai-admin-chart-error-area');
          area.setAttribute('d',`${compactPath(points)} L ${x(rows.length-1).toFixed(1)} 80 L ${x(0).toFixed(1)} 80 Z`);
          svg.append(area);
        }
      }
      if(!compact){
        for(const value of [0,peak/2,peak]){
          const position=y(value,peak);lineElement(40,576,position,position);
          const tick=document.createElementNS('http://www.w3.org/2000/svg','text');tick.setAttribute('class','wai-admin-chart-tick');tick.setAttribute('x','35');tick.setAttribute('y',String(position+3));tick.setAttribute('text-anchor','end');tick.textContent=String(Number(value.toFixed(1)));svg.append(tick);
        }
      }
      const drawSeries=compact?[...series.filter(item=>item.key==='errors'),...series.filter(item=>item.key!=='errors')]:series;
      for(const item of drawSeries){
        const maximum=compact?Math.max(1,...rows.map(row=>Number(row[item.key])||0)):peak;
        const line=document.createElementNS('http://www.w3.org/2000/svg',compact?'path':'polyline');
        line.setAttribute('class','wai-admin-chart-line');line.setAttribute('stroke',item.color);
        const points=rows.map((row,index)=>[x(index),y(row[item.key],maximum)]);
        if(compact){
          line.setAttribute('stroke',item.compactColor??item.color);
          line.setAttribute('d',compactPath(points));
        }else line.setAttribute('points',points.map(point=>point.map(value=>value.toFixed(1)).join(',')).join(' '));
        svg.append(line);
      }
      if(!compact)for(const index of [...new Set([0,Math.floor((rows.length-1)/2),rows.length-1])]){
        const tick=document.createElementNS('http://www.w3.org/2000/svg','text');tick.setAttribute('class','wai-admin-chart-tick');tick.setAttribute('x',String(x(index)));tick.setAttribute('y','162');tick.setAttribute('text-anchor',index===0?'start':index===rows.length-1?'end':'middle');tick.textContent=String(rows[index].day).slice(5);svg.append(tick);
      }
      surface.append(svg);
      if(compact){box.append(surface);return box;}
      const marker=document.createElementNS('http://www.w3.org/2000/svg','line');
      marker.setAttribute('class','wai-admin-chart-marker');marker.setAttribute('y1','23');marker.setAttribute('y2','138');marker.style.display='none';svg.append(marker);
      const hitArea=document.createElementNS('http://www.w3.org/2000/svg','rect');
      for(const [name,value] of Object.entries({x:40,y:23,width:536,height:115,fill:'transparent','pointer-events':'all'}))hitArea.setAttribute(name,String(value));
      svg.append(hitArea);
      const tooltip=el('div','wai-admin-chart-tooltip');tooltip.hidden=true;tooltip.setAttribute('aria-hidden','true');box.append(tooltip);
      let shownIndex=-1;
      svg.addEventListener('pointermove',event=>{
        const bounds=svg.getBoundingClientRect();if(!bounds.width)return;
        const position=(event.clientX-bounds.left)/bounds.width*600;
        const index=Math.max(0,Math.min(rows.length-1,Math.round((position-40)/536*Math.max(1,rows.length-1))));
        if(index!==shownIndex){
          const heading=el('strong','',String(rows[index].day));
          const lines=series.map(item=>{const line=el('span','',`${item.label} : ${Number(rows[index][item.key])||0}`);line.style.setProperty('--series-color',item.color);return line;});
          tooltip.replaceChildren(heading,...lines);shownIndex=index;
        }
        marker.setAttribute('x1',String(x(index)));marker.setAttribute('x2',String(x(index)));marker.style.display='';tooltip.hidden=false;
        const parent=box.getBoundingClientRect(),nearX=event.clientX-parent.left+12,nearY=event.clientY-parent.top+12;
        tooltip.style.left=`${Math.max(4,Math.min(nearX,parent.width-tooltip.offsetWidth-4))}px`;
        tooltip.style.top=`${Math.max(4,Math.min(nearY,parent.height-tooltip.offsetHeight-4))}px`;
      });
      svg.addEventListener('pointerleave',()=>{tooltip.hidden=true;marker.style.display='none';shownIndex=-1;});
      return box;
    }
    function dailyTable(rows,columns){const details=el('details'),summary=el('summary','','Voir les chiffres jour par jour'),table=el('table','wai-admin-daily-table'),head=el('tr');for(const column of ['Jour',...columns.map(item=>item.label)])head.append(el('th','',column));table.append(head);for(const row of rows){const tr=el('tr');tr.append(el('td','',row.day));for(const column of columns)tr.append(el('td','',String(row[column.key]??0)));table.append(tr);}details.append(summary,table);return details;}
    function dashboard(data){
      metrics.replaceChildren(metric(data.totals.combat,'Combats enregistrés'),metric(data.totals.spy,'Espionnages enregistrés'),metric(data.users.installed,'Joueurs associés'),metric(data.users.active30,'Actifs sur 30 jours'));
      content.replaceChildren();pager.replaceChildren();const box=el('div','wai-admin-dashboard');
      const definitions=[
        {id:'traffic',title:'Hits API',rows:data.traffic,compactRows:data.activity.traffic,description:'Comptes par jour · les erreurs incluent les authentifications refusées.',series:[
          {key:'total',label:'Total',color:'#17212d',compactColor:'#17212d'},
          {key:'in',label:'In',color:'var(--vert)',compactColor:'#2e8b57'},
          {key:'out',label:'Out',color:'var(--bleu, #4b85d1)',compactColor:'#2e73c7'},
          {key:'errors',label:'Erreurs',color:'var(--rouge)',compactColor:'#c33b4b'}]},
        {id:'ingestions',title:'Ingestions',rows:data.daily,compactRows:data.activity.ingestions,description:'Comptes par jour · événements acceptés, snapshots d’armée et de mine réunis.',series:[
          {key:'spy',label:'Espio',color:'var(--bleu, #4b85d1)',compactColor:'#2e73c7'},
          {key:'combat',label:'Combat',color:'var(--rouge)',compactColor:'#c33b4b'},
          {key:'snapshots',label:'Snapshots',color:'var(--vert)',compactColor:'#2e8b57'}]},
        {id:'served',title:'Trames servies',rows:data.served,compactRows:data.activity.served,description:'Comptes par jour · estimations, anciennes simulations et ouvertures des Stats détaillées réussies.',series:[
          {key:'estimate',label:'Estimations',color:'var(--bleu, #4b85d1)',compactColor:'#2e73c7'},
          {key:'simulation',label:'Simulations (historique)',color:'#8794a4',compactColor:'#8794a4'},
          {key:'stats',label:'Stats',color:'var(--vert)',compactColor:'#2e8b57'}]}
      ];
      if(state.chartDetail){
        const selected=definitions.find(item=>item.id===state.chartDetail)??definitions[0];
        const header=el('div','wai-admin-chart-detail'),back=el('button','wai-admin-chart-back','← Vue d’ensemble'),copy=el('div','wai-admin-chart-detail-copy'),periods=el('div','wai-admin-chart-periods');
        back.type='button';back.onclick=()=>{state.chartDetail=null;state.days=30;void load();};
        copy.append(el('h3','',selected.title),el('p','wai-admin-secondary',selected.description));
        periods.setAttribute('role','group');periods.setAttribute('aria-label','Période des statistiques');
        for(const days of [7,30,90]){
          const button=el('button','',`${days} j`);button.type='button';button.dataset.days=String(days);
          button.setAttribute('aria-label',`${days} jours`);if(days===state.days)button.setAttribute('aria-current','true');
          button.onclick=()=>{if(state.days===days)return;state.days=days;void load();};periods.append(button);
        }
        header.append(back,copy,periods);
        box.append(header,chart(selected.rows,selected.series,`${selected.title} · ${state.days} jours`),dailyTable(selected.rows,selected.series));
      }else{
        const cards=el('div','wai-admin-overview-cards');
        for(const definition of definitions){
          const card=el('button','wai-admin-overview-card wai-admin-chart-open'),heading=el('div','wai-admin-card-heading');
          card.type='button';card.setAttribute('aria-label',`${definition.title} : ouvrir les statistiques détaillées`);
          card.onclick=()=>{state.chartDetail=definition.id;state.days=30;void load();};
          const count=definition.compactRows.reduce((sum,row)=>sum+(definition.id==='traffic'?Number(row.total||0):
            definition.series.reduce((daily,item)=>daily+Number(row[item.key]||0),0)),0);
          const value=el('strong','',String(count));
          if(definition.id==='traffic'&&data.recentErrors10m){
            heading.classList.add('wai-admin-recent-error');
            value.setAttribute('aria-label',`${count} hits API · une erreur a eu lieu dans les dix dernières minutes`);
            value.title='Erreur API dans les dix dernières minutes';
          }
          heading.append(el('h3','',definition.title),value);
          card.append(heading,chart(definition.compactRows,definition.series,`${definition.title} par minute`,true));
          cards.append(card);
        }
        box.append(cards,el('p','wai-admin-secondary','Activité des 60 dernières minutes · un point par minute, échelle indépendante par courbe. Cliquez sur une carte pour les périodes longues.'));
      }
      content.append(box);
    }
    function playerActivity(data){
      metrics.replaceChildren(metric(data.totals.combat,'Combats enregistrés'),metric(data.totals.spy,'Espionnages enregistrés'),metric(data.usage.reduce((total,row)=>total+row.status+row.ingest,0),'Requêtes suivies'));
      content.replaceChildren();pager.replaceChildren();const box=el('div','wai-admin-dashboard'),back=el('button','btn btn-sm btn-secondary','Retour aux joueurs');
      back.type='button';back.onclick=()=>{state.section='players';state.playerId=null;void load();};box.append(back);
      box.append(el('h3','',`${data.identity?.name||'Joueur'} #${data.playerId}`),el('p','wai-admin-secondary',`Alliance : ${data.identity?.alliance||'inconnue'} · Dernière version signalée : ${data.identity?.clientVersion||'inconnue'} · Dernier statut : ${dateTime(data.identity?.lastSeenAt)}`));
      const reportSeries=[{key:'combat',label:'Combats',color:'var(--rouge)'},{key:'spy',label:'Espionnages',color:'var(--bleu, #4b85d1)'}];
      box.append(el('h3','','Rapports reçus sur 30 jours'),chart(data.daily,reportSeries,'Rapports du joueur reçus par jour'),dailyTable(data.daily,reportSeries));
      const usage=[...data.usage].reverse().slice(-30),usageSeries=[{key:'status',label:'Statuts',color:'var(--bleu, #4b85d1)'},{key:'ingest',label:'Collectes',color:'var(--vert)'}];
      box.append(el('h3','','Utilisation quotidienne'),chart(usage,usageSeries,'Requêtes authentifiées du joueur par jour'),dailyTable(usage,usageSeries));
      const versions=el('div','wai-admin-data-list');for(const item of data.versions)versions.append(el('article','',`${item.version} · ${item.requests} requêtes · du ${dateTime(item.firstSeenAt)} au ${dateTime(item.lastSeenAt)}`));
      box.append(el('h3','','Versions du client'),versions.childElementCount?versions:el('p','wai-admin-secondary','Aucune version enregistrée.'));
      const ips=el('div','wai-admin-data-list');for(const item of data.ips){const row=el('article','',`${item.ip} · ${item.requests} requêtes`);row.append(el('small','',`Première vue : ${dateTime(item.firstSeenAt)} · Dernière vue : ${dateTime(item.lastSeenAt)}`));ips.append(row);}
      box.append(el('h3','','Adresses IP · 30 jours'));
      if(!data.ip_capture_enabled)box.append(el('p','wai-admin-secondary','Capture IP inactive : proxy de confiance non configuré.'));
      box.append(ips.childElementCount?ips:el('p','wai-admin-secondary','Aucune adresse enregistrée.'));
      content.append(box);
    }
    function identity(item,kind){const id=item.player_id??item.alliance_id,name=kind==='player'?item.player_name:item.alliance_name,box=el('div');box.append(el('strong','',name||`${kind==='player'?'Joueur':'Alliance'} #${id}`),el('span','wai-admin-secondary',`#${id}${item.alliance_name?` · ${item.alliance_name}`:''}`));return box;}
    function access(kind,items){
      for(const item of items){
        const id=item.player_id??item.alliance_id,blocked=Boolean(item.blocked);
        const row=el('div','wai-admin-row'),left=identity(item,kind);
        const badge=el('span',`wai-admin-badge ${blocked?'blocked':''}`,
          blocked?(kind==='player'?'Bloqué':'Interdite'):(kind==='player'?'Autorisé':'Autorisée'));
        left.querySelector('strong').append(badge);
        if(item.role)left.append(el('span','wai-admin-secondary',`${item.role==='maintainer'?'Mainteneur':'Administrateur'} WAI`));
        const actions=el('div'),button=el('button',blocked?'wai-admin-restore':'wai-admin-danger',blocked?'Réautoriser':'Bloquer');
        button.type='button';button.disabled=Boolean(kind==='player'&&item.role&&proof.role!=='maintainer');
        button.onclick=async()=>{
          const target=kind==='player'?'joueur':'alliance';
          if(!window.confirm(`${blocked?'Réautoriser':'Bloquer'} ${target} #${id} ?`))return;
          let override=null;
          if(!blocked){override=window.prompt('Message personnalisé facultatif (vide = défaut)',item.message_override??'');if(override===null)return;}
          await mutate({action:kind==='player'?'player_access':'alliance_access',target_id:Number(id),
            expected_version:item.version,blocked:!blocked,message:override});
        };
        actions.append(button);
        if(kind==='player'){
          const activity=el('button','wai-admin-secondary-action','Voir l’activité');activity.type='button';
          activity.onclick=()=>{state.playerId=Number(item.player_id);state.section='activity';void load();};
          actions.prepend(activity);
        }
        row.append(left,actions);content.append(row);
      }
    }
    function messages(data){for(const [key,label] of [['account_blocked','Compte bloqué'],['alliance_denied','Alliance interdite']]){const current=data.defaults[key],card=el('label','wai-admin-message',label),area=el('textarea');area.maxLength=2000;area.value=current.body;const save=el('button','','Enregistrer');save.type='button';save.onclick=()=>{if(window.confirm(`Confirmer la modification du message « ${label} » ?`))void mutate({action:'default_message',key,expected_version:current.version,body:area.value});};card.append(area,save);content.append(card);}}
    function roles(items){for(const item of items){const row=el('div','wai-admin-row'),left=identity(item,'player'),select=el('select');for(const [value,label] of [['','Joueur'],['administrator','Administrateur'],['maintainer','Mainteneur']]){const option=el('option','',label);option.value=value;option.selected=(item.role??'')===value;select.append(option);}select.disabled=proof.role!=='maintainer';select.onchange=async()=>{if(!window.confirm(`Confirmer le rôle ${select.options[select.selectedIndex].text} pour #${item.player_id} ?`)){select.value=item.role??'';return;}await mutate({action:'role',target_id:Number(item.player_id),expected_version:item.version,role:select.value||null});};row.append(left,select);content.append(row);}}
    function history(items){for(const item of items){const card=el('article','wai-admin-history');card.append(el('strong','',`${item.action} · ${item.target_kind} #${item.target_id}`),el('span','wai-admin-secondary',`Par #${item.actor_player_id} · ${new Date(item.created_at).toLocaleString('fr-FR')}`));const details=el('pre');details.textContent=JSON.stringify({avant:item.before_value,après:item.after_value},null,2);card.append(details);content.append(card);}}
    function operations(data){
      metrics.replaceChildren(metric(data.total??'—','Entrées'),metric((data.category==='updates'?data.confirmed_outdated:data.category==='ghosts'?data.ghost_count:data.total)??'—',data.category==='updates'?'Versions antérieures':data.category==='ghosts'?'Fantômes confirmés':'Comptes avec erreurs'));
      content.replaceChildren();pager.replaceChildren();
      const controls=el('form','wai-admin-toolbar');
      const category=el('select');for(const [value,label] of [['updates','Mises à jour'],['ghosts','Utilisateurs fantômes'],['errors','Erreurs']]){const option=el('option','',label);option.value=value;option.selected=state.operationsCategory===value;category.append(option);}
      const period=el('select');for(const value of ['24h','7d']){const option=el('option','',value);option.value=value;option.selected=state.operationsPeriod===value;period.append(option);}
      const search=el('input');search.type='search';search.placeholder='Pseudo ou identifiant';search.value=state.q;
      const submit=el('button','','Rechercher');submit.type='submit';controls.append(category,period,search,submit);
      controls.onsubmit=event=>{event.preventDefault();state.operationsCategory=category.value;state.operationsPeriod=period.value;state.q=search.value.trim();state.cursor=null;state.cursors=[];void load();};
      category.onchange=()=>controls.requestSubmit();period.onchange=()=>controls.requestSubmit();content.append(controls);
      const availability=data.availability?.[data.category];if(availability&&!availability.available)content.append(el('p','wai-admin-secondary',availability.reason==='target_unavailable'?'Version cible indisponible.':'Source Operations momentanément indisponible.'));
      content.append(el('p','wai-admin-secondary',data.target?`Version recommandée publiée : ${data.target.version}`:'Version cible indisponible : rappels désactivés.'));
      const heading=(title,detail)=>{content.append(el('h3','',title),el('p','wai-admin-secondary',detail));};
      if(data.category==='updates')heading('Clients à mettre à jour','Diagnostic par compte et dernière version observée ; plusieurs appareils ne sont pas distingués.');
      for(const item of data.category==='updates'?data.items:[]){
        const row=el('article','wai-admin-row');row.append(el('strong','',`${item.player_name||`Joueur #${item.player_id}`} · ${item.state==='outdated'?'Version antérieure':item.state==='verify'?'À vérifier':item.state==='target_unavailable'?'Cible indisponible':item.state==='current'?'Version au moins égale à la cible':'Version inconnue'}`),
          el('span','wai-admin-secondary',`#${item.player_id} · ${item.client_version||'Version non reçue'} · observation ${dateTime(item.version_at)} · activité ${dateTime(item.last_activity_at)}`));
        if(item.reminder_state)row.append(el('span','wai-admin-secondary',`Dernier rappel : ${item.reminder_state}${item.retry_after?` · reprise après ${dateTime(item.retry_after)}`:''}`));
        if(item.state==='outdated'){
          const action=el('button','','Envoyer un rappel MP');action.type='button';action.disabled=!item.reminder_available;
          action.onclick=async()=>{if(!window.confirm(`Envoyer par WaarTools un rappel de mise à jour à ${item.player_name||`#${item.player_id}`} ?`))return;
            message('Envoi en cours…');action.disabled=true;
            try{const result=await host.request('operations-reminder',{method:'POST',body:{request_id:uuid(),player_id:item.player_id,target_version:data.target.version}});
              message(`Rappel : ${result.state}${result.retry_after?` · prochain essai après ${dateTime(result.retry_after)}`:''}`,'success');await load(true);
            }catch(error){message(error?.message??'Rappel refusé.','error');await load(true);}};
          row.append(action);if(item.reason)row.append(el('span','wai-admin-secondary',`Action indisponible : ${item.reason}`));
        }
        content.append(row);
      }
      if(data.category==='ghosts')heading('Utilisateurs fantômes',`Envoi confirmé sans credential et premier snapshot ; couverture depuis ${dateTime(data.coverage?.started_at)}. Les challenges purgés avant cette date ne sont pas reconstitués.`);
      for(const item of data.category==='ghosts'?data.items:[]){const row=el('article','wai-admin-row');row.append(el('strong','',`${item.player_name||`Joueur #${item.player_id}`} · ${item.evidence==='confirmed'?(item.stage==='credential_missing'?'Credential non créé':'Premier snapshot non reçu'):'Envoi non confirmé'}`),el('span','wai-admin-secondary',`#${item.player_id} · premier envoi confirmé ${dateTime(item.first_sent_at)} · preuve ultérieure ${dateTime(item.delivery_confirmed_at)} · dernier envoi ${dateTime(item.last_sent_at)}`));content.append(row);}
      if(data.category==='errors')heading('Erreurs associées aux comptes',`Réponses 4xx/5xx depuis ${dateTime(data.coverage?.started_at)}. Une identité non prouvée reste non attribuée.${data.coverage?.last_error_gap?` Dernière interruption de collecte : ${dateTime(data.coverage.last_error_gap.started_at)} à ${dateTime(data.coverage.last_error_gap.closed_at)}.`:''}`);
      for(const item of data.category==='errors'?data.items:[]){const row=el('article','wai-admin-row');row.append(el('strong','',item.player_id===null?'Non attribuées':`Compte #${item.player_id}`),el('span','wai-admin-secondary',`${item.last_24h} sur 24 h · ${item.last_7d} sur 7 jours · ${item.errors_4xx} erreurs 4xx · ${item.errors_5xx} erreurs 5xx · de ${dateTime(item.first_at)} à ${dateTime(item.last_at)}`));for(const group of item.distribution?.top??[])row.append(el('small','wai-admin-secondary',`${group.hits} × ${group.status_code} ${group.application_code||''} · ${group.route}`));if(item.distribution?.other_count)row.append(el('small','wai-admin-secondary',`${item.distribution.other_count} autres erreurs`));for(const sample of item.samples??[])row.append(el('small','wai-admin-secondary',`${sample.status_code} ${sample.application_code||''} · ${sample.method} ${sample.route} · ${dateTime(sample.occurred_at)} · ${sample.request_id}`));content.append(row);}
      if(!data.items.length)content.append(el('p','wai-admin-empty','Aucun résultat.'));
      if(state.cursors.length){const back=el('button','','Précédent');back.type='button';back.onclick=()=>{state.cursor=state.cursors.pop()??null;void load();};pager.append(back);}
      if(data.next_cursor){const next=el('button','','Suivant');next.type='button';next.onclick=()=>{state.cursors.push(state.cursor);state.cursor=data.next_cursor;void load();};pager.append(next);}
    }
    function render(data){
      [...tabs.children].forEach(button=>button.setAttribute('aria-current',String(button.dataset.section===state.section)));
      toolbar.hidden=['messages','dashboard','activity','operations'].includes(state.section);
      filter.hidden=!['players','alliances'].includes(state.section);
      if(state.section==='dashboard')return dashboard(data);
      if(state.section==='activity')return playerActivity(data);
      if(state.section==='operations')return operations(data);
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
      const query=state.section==='operations'?{category:state.operationsCategory,period:state.operationsPeriod,q:state.q,...(state.cursor?{cursor:state.cursor}:{})}:analytics?(state.section==='activity'?{player_id:state.playerId}:{days:state.chartDetail?state.days:30}):{section:state.section,q:state.q,status:state.status,...(state.cursor?{cursor:state.cursor}:{})};
      const current=()=>!host.signal.aborted&&generation===loadGeneration;
      if(!silent){message('Chargement…');content.replaceChildren();pager.replaceChildren();}
      try {
        const data=await host.request(state.section==='operations'?'operations':analytics?'analytics':'state',{query});
        if(!current())return;
        if(state.section==='operations'?(data.category!==query.category||!Array.isArray(data.items)):analytics?data.scope!==(state.section==='dashboard'?'global':'player'):data.section!==query.section)throw new Error('Section de réponse incohérente');
        state.data=data;render(data);if(!silent)message();
      } catch(error) {
        if(current())message(error?.message??'Administration indisponible.','error');
      }
    }
    for(const key of Object.keys(labels)){const button=el('button','',labels[key]);button.type='button';button.dataset.section=key;button.onclick=()=>{state.section=key;state.playerId=null;state.chartDetail=null;state.days=30;state.cursor=null;state.cursors=[];void load();};tabs.append(button);}toolbar.onsubmit=event=>{event.preventDefault();state.q=search.value.trim();state.status=filter.value;state.cursor=null;state.cursors=[];void load();};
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
