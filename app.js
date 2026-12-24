const $=id=>document.getElementById(id), historyRows=[], panel=$('panel');
let page='Ask', health='Not checked', checking=false;
function add(parent,tag,text){
 const node=document.createElement(tag);
 node.dir='auto';node.textContent=text;parent.append(node);return node;
}
function row(key,value){
 const r=add(panel,'div','');r.className='metric';add(r,'span',key);add(r,'strong',value);
}
function render(){
 $('ask').hidden=page!=='Ask';panel.hidden=page==='Ask';
 for(const b of $('tabs').children)b.classList.toggle('active',b.textContent===page);
 if(panel.hidden)return;
 panel.replaceChildren();add(panel,'small','Browser session · FalconMed');add(panel,'h2',page);
 const last=historyRows[0], good=historyRows.filter(x=>!x.error);
 if(page==='Health'){
  row('Website','Loaded');row('Hosted API',health);
  row('Falcon GPU · Qdrant · reranker','Private · not connected');
  row('Completed searches',good.length+' / '+historyRows.length);
  const b=add(panel,'button','Run health check');b.disabled=checking;b.onclick=probe;
  add(panel,'p','Checks the hosted readiness endpoint.');
 }else if(page==='Tokens'){
  row('Last prompt tokens',last?.info?.prompt_tokens??'Unavailable');row('Last completion tokens',last?.info?.completion_tokens??'Unavailable');
 }else if(page==='Traces'){
  if(!last)add(panel,'p','Ask a question to record your first trace.');
  for(const x of historyRows){
   row(x.time+' · '+x.lang+' · '+x.id,x.error?'Failed':x.total+' ms');
   add(panel,'p',x.steps.join(' → '));
  }
 }else if(page==='Latency'){
  const times=good.map(x=>x.total).sort((a,b)=>a-b);
  for(const n of [50,95])row('Session P'+n,times.length?times[Math.ceil(times.length*n/100)-1]+' ms':'—');
  if(last)for(const s of last.steps)add(panel,'p',s);
  add(panel,'small','Historical T4 pilot · not live');row('Median retrieval','266 ms');row('Median answer / P95','13.8 s / 46.3 s');
 }else{
  row('Last search · documents returned',last?.count??'—');row('Passages shown',last?.shown??'—');
  row('Successful searches with matches',good.filter(x=>x.shown).length+' / '+good.length);
  if(last)for(const title of last.sources)add(panel,'p',title);
  add(panel,'small','Historical T4 pilot · not live');row('Expected first leaflet','269 / 275');row('Answer abstentions','13 / 18');
  add(panel,'p','A search match does not establish medical accuracy.');
 }
}
for(const name of ['Ask','Traces','Health','Tokens','Latency','Retrieval']){
 const b=add($('tabs'),'button',name);b.onclick=()=>{page=name;render();if(page==='Health'&&!checking)probe()};
}
async function fetchDocs(lang,term){
 const params=new URLSearchParams({origin:'*',action:'query',format:'json',formatversion:'2',generator:'search',gsrsearch:term,gsrlimit:5,prop:'extracts',explaintext:1,exlimit:5,exintro:1});
 const response=await fetch('https://'+lang+'.wikipedia.org/w/api.php?'+params,{signal:AbortSignal.timeout(12000)});
 if(!response.ok)throw Error();
 const data=await response.json();if(data.error)throw Error();
 return (data.query?.pages||[]).sort((a,b)=>a.index-b.index);
}

const endpoint='https://engaged-creature-award-supporting.trycloudflare.com';
async function probe(){
 checking=true;render();
 try{
  if(!endpoint)throw Error();
  const r=await fetch(endpoint+'/ready',{signal:AbortSignal.timeout(15000)});
  health=(await r.json()).status==='ready'?'Ready':'Unavailable';
 }catch{health=endpoint?'Unavailable':'Not configured'}
 checking=false;render();
}
$('go').disabled=!endpoint;
$('key').hidden=!endpoint;
$('search').onsubmit=async e=>{
 e.preventDefault();if(!endpoint)return;
 const start=performance.now(),out=$('result'),question=$('q').value.trim();
 const x={time:new Date().toLocaleTimeString(),lang:/[\u0600-\u06ff]/.test(question)?'ar':'en',chars:question.length,steps:[],sources:[],id:'No backend trace'};
 $('go').disabled=true;out.textContent='Searching PEACH and checking evidence?';
 try{
 const r=await fetch(endpoint+'/ask',{method:'POST',headers:{Authorization:'Bearer '+$('key').value.trim(),'Content-Type':'application/json'},body:JSON.stringify({question}),signal:AbortSignal.timeout(190000)});
 if(!r.ok)throw Error('Request failed: '+r.status);
 const d=await r.json();x.id=d.trace_id;x.info=d.inference||{};x.count=d.retrieval_count;x.shown=d.citations.length;
 out.replaceChildren();
 const reason=x.info.abstention_reason;
 if(reason)x.steps.push('Verification: '+reason.replaceAll('_',' '));
 add(out,'small',d.abstained?(x.count?'Sources found ? answer withheld':'No matching evidence'):x.info.mode==='source_excerpt'?'Leaflet excerpt':'FalconMed answer');
 const message=x.count?'The retrieved passages did not support a verified answer. Try the exact product name and one question at a time.':'No matching passage was found. Check the product spelling and strength.';
 const body=add(out,'p',d.abstained?message:d.answer);body.style.whiteSpace='pre-line';
 for(const ref of d.citations){x.sources.push(ref.title);add(out,'strong',ref.title);if(!d.answer.includes(ref.text))add(out,'p',ref.text)}
 x.steps.push('Retrieved: '+(x.count??'unknown'),'Inference ms: '+(x.info.latency_ms??'unavailable'),'Cached: '+Boolean(d.cached));add(out,'p','Trace: '+x.id);
 }catch(err){x.error=true;out.textContent=err.message}
 finally{x.total=Math.round(performance.now()-start);historyRows.unshift(x);historyRows.length=Math.min(100,historyRows.length);$('go').disabled=false;render()}
};
render();
