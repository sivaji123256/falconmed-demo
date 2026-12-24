const $=id=>document.getElementById(id), historyRows=[], panel=$('panel');
let page='Ask', health='Not checked', checking=false;
function add(parent,tag,text){
 const node=document.createElement(tag);
 node.dir='auto';node.textContent=text;parent.append(node);return node;
}
function row(key,value){
 const r=add(panel,'div','');r.className='metric';add(r,'span',key);add(r,'strong',value);
}
let data=null, selected='', notice='', requestNo=0;
const value=(v,suffix='')=>v==null?'—':v.toLocaleString()+suffix;
const state=v=>v==null?'Unknown':v?'Up':'Down';
function render(){
 const asking=page==='Ask';
 $('ask').hidden=!asking;panel.hidden=asking;
 for(const b of $('tabs').children)b.classList.toggle('active',b.textContent===page);
 if(asking)return;
 panel.replaceChildren();
 const bar=add(panel,'div','');bar.className='toolbar';
 add(bar,'small','Operations / '+page);
 const refresh=add(bar,'button',checking?'Updating…':'Refresh ↻');refresh.disabled=checking;refresh.onclick=probe;
 add(panel,'h2',page);
 if(notice)add(panel,'p',notice);
 if(!readerKey()){
  const login=add(panel,'button','Enter reader key →');login.onclick=()=>{switchTab('Ask');$('key').focus()};return
 }
 if(!data)return;
 const d=data,last=historyRows[0];
 add(panel,'p','Sampled '+new Date(d.at*1000).toLocaleString()+' · refreshes every 30 s');
 function cards(items){
  const grid=add(panel,'div','');grid.className='cards';
  for(const [title,v] of items){const c=add(grid,'div','');add(c,'span',title);add(c,'strong',v)}
 }
 if(page==='Health'){
  cards([['API readiness',health],['App metrics',state(d.rag_up)],['Qdrant metrics',state(d.vectors_up)]]);
  row('GPU exporter',state(d.gpu_up));row('Langfuse API',state(d.langfuse));row('Tempo · recent traces (up to 100)',value(d.tempo));row('Requests since app start',value(d.requests));
  add(panel,'p','Prometheus scrape status measures reachability, not answer quality.');
 }else if(page==='GPU'){
  cards([['Utilization',value(d.gpu,'%')],['Memory used',value(d.memory,' MiB')],['Temperature',value(d.temperature,' °C')]]);
  const meter=add(panel,'meter','');meter.max=100;meter.value=d.gpu||0;meter.hidden=d.gpu==null;meter.setAttribute('aria-label','GPU utilization');
  add(panel,'p','NVIDIA DCGM · latest Prometheus sample');
 }else if(page==='Traces'){
  add(panel,'p','Langfuse / OpenTelemetry · select a session request or paste a recent trace ID. Only the latest 10 server traces are sampled.');
  const form=add(panel,'form','');const field=add(form,'input','');field.placeholder='Trace UUID';field.value=selected;field.required=true;field.setAttribute('aria-label','Trace UUID');
  add(form,'button','Inspect');form.onsubmit=e=>{e.preventDefault();selected=field.value.trim();probe()};
  if(selected&&selected===d.selected){
   if(!d.spans.length)add(panel,'p','Not in the latest snapshot. New spans may take a minute to arrive.');
   for(const s of d.spans)row(s.stage,value(s.ms,' ms')+(s.tokens.input!=null?' · '+s.tokens.input+' in / '+value(s.tokens.output)+' out':''));
  }
  for(const x of historyRows.filter(x=>!x.error)){const b=add(panel,'button',x.time+' · '+x.id);b.onclick=()=>{selected=x.id;probe()}}
 }else if(page==='Tokens'){
  cards([['Prompt',value(d.input)],['Completion',value(d.output)],['Total',value(d.input!=null&&d.output!=null?d.input+d.output:null)]]);
  add(panel,'p','Prometheus · Falcon generation since app start. Excludes verification and cache hits.');
  row('Latest session request',last?.info?.mode||'—');row('Input / output',value(last?.info?.prompt_tokens)+' / '+value(last?.info?.completion_tokens));
 }else if(page==='Latency'){
  add(panel,'p','Prometheus · past hour, estimated P50 / P95. A dash means insufficient samples.');
  for(const k of ['total','retrieval','embed','rerank','generate','verify'])row(k,value(d[k+'50'],' s')+' / '+value(d[k+'95'],' s'));
  row('Last browser round trip',value(last?.total,' ms'));
 }else if(page==='Retrieval'){
  cards([['Mean passages',value(d.passages)],['Ask requests',value(d.answers)],['Abstentions',value(d.abstained)]]);
  add(panel,'p','Since app start · passage counts are not relevance scores.');
  row('Latest session · retrieved',value(last?.count));row('Citations',value(last?.shown));
  for(const source of last?.sources||[])add(panel,'p',source);
 }else if(page==='Evaluation'){
  if(d.evaluation&&Object.keys(d.evaluation).length){
   row('RAGAS cases',value(d.cases));for(const [k,v] of Object.entries(d.evaluation))row(k,v)
  }else add(panel,'p','No completed RAGAS report has been imported. Live request counts are not clinical evaluation scores.');
 }else if(page==='Alerts'){
  add(panel,'p',!d.alerts?'Alertmanager unavailable':d.alerts.length?'Active FalconMed alerts':'No active FalconMed alerts');
  for(const a of d.alerts||[])row(a,'Active');
  add(panel,'p','Local rules: unreachable targets, slow responses, frequent abstentions and GPU temperature.');
 }
}
function switchTab(name){page=name;render();if(name!=='Ask')probe()}
for(const name of ['Ask','Traces','Health','Tokens','Latency','Retrieval','GPU','Evaluation','Alerts']){
 const b=add($('tabs'),'button',name);b.onclick=()=>switchTab(name);
}

function readerKey(){return $('key').value.trim().replace(/^Bearer(?:\s+|$)/i,'').trim()}
function authError(){
 $('access').textContent=' Key rejected (401). Paste the current web reader key, not a monitoring token.';
 $('key').focus();$('key').select();
 return 'Authentication failed before search. Replace the reader key and press Ask again.';
}
$('key').oninput=()=>{$('access').textContent='';requestNo++;data=null;selected='';notice='';checking=false;historyRows.length=0;$('result').replaceChildren()};
async function probe(){
 const key=readerKey(),id=++requestNo;
 if(!key){notice='Connect with your reader key to view telemetry.';render();return}
 checking=true;notice='';render();
 const trace=page==='Traces'?selected:'';
 try{
 const [r,h]=await Promise.all([fetch(endpoint+'/monitor'+(trace?'?trace='+encodeURIComponent(trace):''),{headers:{Authorization:'Bearer '+key},cache:'no-store',signal:AbortSignal.timeout(12000)}),fetch(endpoint+'/ready',{signal:AbortSignal.timeout(10000)}).catch(()=>null)]);
 if(!r.ok)throw Error(r.status===401?id===requestNo?authError():'Invalid reader key.':r.status===422?'Enter a valid trace UUID.':'Monitoring unavailable.');
 const sample=await r.json();
 if(id===requestNo){data={...sample,selected:trace};health=h?.ok?'Ready':'Unavailable'}
 }catch(err){if(id===requestNo){data=null;notice=err.message}}
 finally{if(id===requestNo){checking=false;render()}}
}
setInterval(()=>{if(!document.hidden&&page!=='Ask'&&!checking&&readerKey()&&document.activeElement.tagName!=='INPUT')probe()},30000);

const endpoint='https://engaged-creature-award-supporting.trycloudflare.com';
$('go').disabled=!endpoint;
$('key').hidden=!endpoint;
$('search').onsubmit=async e=>{
 e.preventDefault();if(!endpoint)return;
 const reader=$('key').value;const start=performance.now(),out=$('result'),question=$('q').value.trim();
 if(!readerKey()){
  $('access').textContent=' Enter your web reader key before asking.';
  $('key').focus();return;
 }
 if(!question){$('q').focus();return}
 const x={time:new Date().toLocaleTimeString(),lang:/[\u0600-\u06ff]/.test(question)?'ar':'en',chars:question.length,steps:[],sources:[],id:'No backend trace'};
 $('go').disabled=true;out.textContent='Searching PEACH and checking evidence…';
 try{
 const r=await fetch(endpoint+'/ask',{method:'POST',headers:{Authorization:'Bearer '+readerKey(),'Content-Type':'application/json'},body:JSON.stringify({question}),signal:AbortSignal.timeout(190000)});
 if(reader!==$('key').value)return;
 if(r.status===401)throw Error(authError());
 if(r.status===429)throw Error('Too many requests. Wait a minute and try again.');
 if(!r.ok)throw Error('Search unavailable (HTTP '+r.status+'). Please retry.');
 $('access').textContent=' Reader authenticated';
 const d=await r.json();if(reader!==$('key').value)return;x.id=d.trace_id;selected=x.id;x.info=d.inference||{};x.count=d.retrieval_count;x.shown=d.citations.length;
 out.replaceChildren();
 const reason=x.info.abstention_reason;
 if(reason)x.steps.push('Verification: '+reason.replaceAll('_',' '));
 add(out,'small',d.abstained?(x.count?'Sources found · answer withheld':'No matching evidence'):x.info.mode==='source_excerpt'?'Leaflet excerpt':'FalconMed answer');
 const message=x.count?'The retrieved passages did not support a verified answer. Try the exact product name and one question at a time.':'No matching passage was found. Check the product spelling and strength.';
 const body=add(out,'p',d.abstained?message:d.answer);body.style.whiteSpace='pre-line';
 for(const ref of d.citations){x.sources.push(ref.title);add(out,'strong',ref.title);if(!d.answer.includes(ref.text))add(out,'p',ref.text)}
 x.steps.push('Retrieved: '+(x.count??'unknown'),'Inference ms: '+(x.info.latency_ms??'unavailable'),'Cached: '+Boolean(d.cached));add(out,'p','Trace: '+x.id);
 }catch(err){x.error=true;if(reader===$('key').value)out.textContent=err.name==='TimeoutError'?'Search timed out. Please retry.':err.message}
 finally{x.total=Math.round(performance.now()-start);if(reader===$('key').value)historyRows.unshift(x);historyRows.length=Math.min(100,historyRows.length);$('go').disabled=false;render()}
};
render();

