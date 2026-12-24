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
 panel.replaceChildren();add(panel,'small','Browser session · public search');add(panel,'h2',page);
 const last=historyRows[0], good=historyRows.filter(x=>!x.error);
 if(page==='Health'){
  row('Website','Loaded');row('English / Arabic search',health);
  row('Falcon GPU · Qdrant · reranker','Private · not connected');
  row('Completed searches',good.length+' / '+historyRows.length);
  const b=add(panel,'button','Run health check');b.disabled=checking;b.onclick=probe;
  add(panel,'p','Checks both public search endpoints. No private service health data is available here.');
 }else if(page==='Tokens'){
  row('LLM calls','0');row('Prompt tokens','0');row('Generated tokens','0');
  row('Last question length',last?last.chars+' characters':'—');
  add(panel,'p','The public site extracts source text without an LLM. Private Falcon token usage is unavailable, not zero.');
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
async function probe(){
 checking=true;health='Checking…';render();
 health=(await Promise.all([['en','Diabetes'],['ar','السكري']].map(async ([l,q])=>{
 const start=performance.now();try{const docs=await fetchDocs(l,q);if(!docs.length)throw Error();return l+' OK '+Math.round(performance.now()-start)+' ms'}catch{return l+' unavailable'}
 }))).join(' / ');checking=false;render();
}
const words=s=>s.toLowerCase().replace(/[ً-ْ]/g,'').match(/[\p{L}\p{N}]+/gu)||[];
$('search').onsubmit=async e=>{
 e.preventDefault();const q=$('q').value.trim();if(!q)return;
 const ar=/[ء-ي]/.test(q),lang=ar?'ar':'en',out=$('result'),start=performance.now();
 const trace={lang,id:crypto.randomUUID().slice(0,12),chars:[...q].length,time:new Date().toLocaleTimeString(),steps:[],sources:[],shown:0};
 let mark=start;
 function stage(s){const now=performance.now();trace.steps.push(s+' · '+Math.round(now-mark)+' ms');mark=now}
 $('go').disabled=true;out.textContent=ar?'جارٍ البحث…':'Searching sources…';
 try{
 const terms=[...new Set(words(q).filter(w=>!('what which who why where when how can could is are do does did i you please tell me explain about a an the for to of with in my should have it and ما هي هو عن من في كيف هل على و ماذا لي التي'.split(' ').includes(w))))];
 stage('Prepare query');
 const docs=await fetchDocs(lang,terms.join(' ')||q);trace.count=docs.length;stage('Retrieve '+docs.length+' documents');
 const ranked=[];
 for(const doc of docs){
 const sentences=(doc.extract||'').split(/\n+|(?<=[.!?؟])\s+/).filter(s=>s.length>35&&s.length<650&&!s.startsWith('==')&&!s.endsWith('...'));
 const norm=w=>w.replace(/^ال/,"");const matches=s=>terms.filter(w=>words(s).map(norm).includes(norm(w))).length;
 const best=sentences.map((s,i)=>({s,score:matches(s)+2*terms.filter(w=>!words(doc.title).includes(w)&&words(s).includes(w)).length+1/(i+2)})).sort((a,b)=>b.score-a.score)[0];
 if(best&&(matches(doc.title)||matches(best.s)>=Math.min(2,terms.length)&&terms.length>1))ranked.push({doc,...best,rank:best.score+matches(doc.title)*2+1/doc.index});
 }
 ranked.sort((a,b)=>b.rank-a.rank);stage('Rank passages');out.replaceChildren();
 add(out,'small',ar?'مقتطفات من ويكيبيديا':'Wikipedia · source excerpts');
 for(const {doc,s} of ranked.slice(0,3)){
 add(out,'h2',doc.title);add(out,'p',s);
 const a=add(out,'a',ar?'اقرأ المصدر ↗':'Read full source ↗');a.href='https://'+lang+'.wikipedia.org/?curid='+Number(doc.pageid);a.target='_blank';a.rel='noopener noreferrer';
 add(out,'hr','');trace.sources.push(doc.title);trace.shown++;
 }
 if(!trace.shown)add(out,'p',ar?'لم نجد نصاً مطابقاً. جرّب صياغة أخرى.':'No matching passage found. Try a more specific question.');
 stage('Display sources');
 }catch{trace.error=true;stage('Search failed');out.textContent=ar?'تعذر البحث. حاول مجدداً.':'Search unavailable. Please retry or check Health.'}
 finally{trace.total=Math.round(performance.now()-start);historyRows.unshift(trace);historyRows.length=Math.min(100,historyRows.length);$('go').disabled=false;
 add(out,'small','Trace '+trace.id+' · '+trace.total+' ms · '+trace.shown+' sources');render()}
};
render();

