const windows={hour:3600000,day:86400000,'3days':3*86400000,week:7*86400000,month:30*86400000};
function normalized(text){return String(text ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d');}
const stopWords=new Set('a ai bao bi bo cac cai can cho co con cua cuu cung dang day de den duoc gi han hay hon khi khong lai lam lan len mot nay neu nhieu nhu nhung o qua ra rang rat roi sau se tai theo thi toi trong tren truoc tu va vi vua voi sao vay'.split(' '));
const exactStopWords=new Set(['đã','là']);
const genericPhrases=new Set(['lanh dao']);
export function topicForArticles(articles){
 const candidates=new Map();let order=0;
 const tokenized=articles.map(article=>String(article.title ?? '').match(/[\p{L}\p{M}\p{N}]+/gu) ?? []);
 const spellings=new Map();
 for(const tokens of tokenized)for(const token of tokens){
  const original=token.toLowerCase().normalize('NFC'),plain=normalized(original);
  if(original!==plain){if(!spellings.has(plain))spellings.set(plain,new Set());spellings.get(plain).add(original);}
 }
 for(const tokens of tokenized){
  const seen=new Set();
  for(let start=0;start<tokens.length;start++)for(let length=1;length<=3 && start+length<=tokens.length;length++){
   const words=tokens.slice(start,start+length),plain=words.map(normalized);
   if(plain.some((word,index)=>stopWords.has(word) || exactStopWords.has(words[index].toLowerCase().normalize('NFC')) || /^\d+$/u.test(word)))break;
   const keys=words.map((word,index)=>spellings.get(plain[index])?.size>1 ? word.toLowerCase().normalize('NFC') : plain[index]);
   const key=keys.join(' ');if(genericPhrases.has(plain.join(' ')) || seen.has(key))continue;seen.add(key);
   const name=words.join(' ');
   const proper=words.some((word,index)=>/\p{Lu}/u.test(word.slice(1)) || (start+index>0 && /^\p{Lu}/u.test(word)));
   const distinctive=words.some(word=>/\p{Ll}/u.test(word) && /\p{Lu}/u.test(word.slice(1)));
   const candidate=candidates.get(key);
   if(candidate){candidate.count++;candidate.proper ||= proper;candidate.distinctive ||= distinctive;}
   else candidates.set(key,{name,count:1,proper,distinctive,length,order:order++});
  }
 }
 return [...candidates.values()].filter(item=>item.count>=2).sort((a,b)=>b.count-a.count || Number(b.distinctive)-Number(a.distinctive) || b.length-a.length || Number(b.proper)-Number(a.proper) || a.order-b.order)[0]?.name ?? 'Chưa xác định';
}
function unit(vector){
 if(!Array.isArray(vector) || !vector.length || !vector.every(Number.isFinite))return null;
 const length=Math.sqrt(vector.reduce((sum,n)=>sum+n*n,0));
 return length>0?vector.map(n=>n/length):null;
}
function dot(a,b){if(a.length!==b.length)return -1;let sum=0;for(let i=0;i<a.length;i++)sum+=a[i]*b[i];return sum;}
export function groupTrending(articles,points,{threshold=0.75}={}){
 const vectors=new Map();
 for(const point of points){const id=point.payload?.articleId,vector=unit(point.vector);if(Number.isSafeInteger(id) && vector && !vectors.has(id))vectors.set(id,vector);}
 const groups=[];let missingVectors=0;
 for(const article of articles){
  const vector=vectors.get(article.id);if(!vector){missingVectors++;continue;}
  let best=null,bestScore=threshold;
  for(const group of groups){const score=dot(vector,group.center);if(score>=bestScore){best=group;bestScore=score;}}
  if(!best){best={articles:[],center:vector.slice(),sum:vector.slice()};groups.push(best);}
  else {for(let i=0;i<vector.length;i++)best.sum[i]+=vector[i];best.center=unit(best.sum) ?? best.center;}
  best.articles.push(article);
 }
 return {missingVectors,groups:groups.map(group=>{
  const sources=new Set();
  for(const article of group.articles)for(const id of (article.source_ids ?? '').split(',').filter(Boolean))sources.add(id);
  return {title:group.articles[0].title,topic:topicForArticles(group.articles),count:group.articles.length,sourceCount:sources.size,latest:group.articles[0].eventAt,articles:group.articles.map(({id,title,url,eventAt,sources,dateFallback})=>({id,title,url,eventAt,sources,dateFallback}))};
 }).sort((a,b)=>b.count-a.count || b.sourceCount-a.sourceCount || b.latest.localeCompare(a.latest))};
}
export async function readTrending(db,vector,{window='week',now=Date.now()}={}){
 if(!Object.hasOwn(windows,window))throw new Error('Khoảng thời gian không hợp lệ.');
 const start=now-windows[window];
 const all=db.prepare(`SELECT a.id,a.title,a.url,substr(a.content,1,500) AS content,a.published_at,a.first_seen_at,a.index_status,
  COALESCE((SELECT group_concat(s.name, ', ') FROM article_sources x JOIN sources s ON s.id=x.source_id WHERE x.article_id=a.id),'Nguồn đã xóa') AS sources,
  COALESCE((SELECT group_concat(x.source_id) FROM article_sources x WHERE x.article_id=a.id),'') AS source_ids FROM articles a
  WHERE COALESCE(julianday(a.published_at),julianday(a.first_seen_at)) BETWEEN julianday(?) AND julianday(?)`).all(new Date(start).toISOString(),new Date(now).toISOString());
 const articles=all.flatMap(article=>{
  const published=Date.parse(article.published_at),seen=Date.parse(article.first_seen_at);
  const fallback=!Number.isFinite(published),time=fallback?seen:published;
  if(!Number.isFinite(time)||time<start||time>now)return [];
  return [{...article,eventAt:new Date(time).toISOString(),dateFallback:fallback}];
 }).sort((a,b)=>b.eventAt.localeCompare(a.eventAt)||b.id-a.id);
 const current=db.prepare("SELECT value FROM settings WHERE key='embedding_model'").get();
 const eligible=current?.value===vector.model?articles.filter(article=>article.index_status==='indexed'):[];
 const points=eligible.length?await vector.articleVectors(eligible.map(article=>article.id)):[];
 const grouped=groupTrending(eligible,points);
 return {window,from:new Date(start).toISOString(),to:new Date(now).toISOString(),total:articles.length,grouped:eligible.length-grouped.missingVectors,unavailable:articles.length-eligible.length+grouped.missingVectors,groups:grouped.groups};
}
