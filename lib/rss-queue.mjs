import { validateSourceUrl, fetchPublicSource } from './network.mjs';
import { parseArticle } from './article.mjs';
import { saveFixture } from './fixture.mjs';
import { isArticleTooOld } from './crawl-age.mjs';

export function parseArticleHosts(value) {
  if(value===undefined || value===null || value==='')return [];
  if(typeof value!=='string' || value.length>4000)throw new Error('Danh sách host không hợp lệ.');
  const hosts=value.split(/[\s,;]+/).filter(Boolean).map(host=>{
    if(!/^[a-z0-9.-]+$/i.test(host))throw new Error(`Host không hợp lệ: ${host}`);
    const url=new URL(validateSourceUrl(`https://${host}/`));
    return url.hostname;
  });
  if(hosts.length>50)throw new Error('Tối đa 50 host bổ sung.');
  return [...new Set(hosts)];
}
export function permittedArticleHost(source,url) {
  const host=new URL(validateSourceUrl(url)).hostname;
  let extra=[];
  try { extra=JSON.parse(source.article_hosts || '[]'); } catch { throw new Error('Cấu hình host bài viết không hợp lệ.'); }
  if(!Array.isArray(extra) || !extra.every(item=>typeof item==='string'))throw new Error('Cấu hình host bài viết không hợp lệ.');
  return host===new URL(validateSourceUrl(source.url)).hostname || extra.includes(host);
}
export function enqueueRss(db,job,entries,{maxAgeDays=0,now=Date.now()}={}){
  db.exec('BEGIN IMMEDIATE');
  try{
    const add=db.prepare(`INSERT INTO rss_article_queue(source_id,job_id,url,external_id,published_at,status) VALUES (?,?,?,?,?,'pending')
      ON CONFLICT(source_id,url) DO UPDATE SET external_id=COALESCE(excluded.external_id,rss_article_queue.external_id),published_at=COALESCE(excluded.published_at,rss_article_queue.published_at),job_id=CASE WHEN rss_article_queue.status IN ('done','old') THEN excluded.job_id ELSE rss_article_queue.job_id END,status=CASE WHEN rss_article_queue.status IN ('done','old') THEN 'pending' ELSE rss_article_queue.status END`);
    const source=db.prepare('SELECT url,article_hosts FROM sources WHERE id=?').get(job.source_id);
    const known=db.prepare("SELECT id FROM articles WHERE url=? AND content_kind='full' AND length(trim(content))>0");
    const markDone=db.prepare("UPDATE rss_article_queue SET job_id=?,status='done',attempts=0,next_attempt_at=NULL,error=NULL WHERE source_id=? AND url=?");
    const link=db.prepare('INSERT OR IGNORE INTO article_sources(article_id,source_id,external_id) VALUES (?,?,?)');
    const seen=db.prepare('UPDATE articles SET last_seen_at=? WHERE id=?');
    const skipped=db.prepare("INSERT OR IGNORE INTO rss_job_items(job_id,source_id,url,status,first_attempted) VALUES (?,?,?,'skipped',1)");
    const markOld=db.prepare("UPDATE rss_article_queue SET job_id=?,status='old',attempts=0,next_attempt_at=NULL,error=NULL WHERE source_id=? AND url=?");
    const skippedOld=db.prepare("INSERT OR REPLACE INTO rss_job_items(job_id,source_id,url,status,first_attempted) VALUES (?,?,?,'skipped_old',1)");
    const observedAt=new Date(now).toISOString();
    for(const entry of entries){
      add.run(job.source_id,job.id,entry.url,entry.externalId,entry.publishedAt);
      if(isArticleTooOld(entry.publishedAt,maxAgeDays,now)){
        markOld.run(job.id,job.source_id,entry.url);
        skippedOld.run(job.id,job.source_id,entry.url);
        continue;
      }
      const article=known.get(entry.url);
      let permitted=false;
      try{permitted=permittedArticleHost({url:job.kind==='fixture-rss'?'https://example.com/thi-truong/feed.xml':source.url,article_hosts:source.article_hosts},entry.url);}catch{}
      if(article && permitted){
        markDone.run(job.id,job.source_id,entry.url);
        link.run(article.id,job.source_id,entry.externalId);
        seen.run(observedAt,article.id);
        skipped.run(job.id,job.source_id,entry.url);
      }
    }
    db.prepare(`INSERT OR IGNORE INTO rss_article_queue(source_id,job_id,url,external_id,published_at,status)
      SELECT s.source_id,?,a.url,s.external_id,a.published_at,'pending' FROM article_sources s JOIN articles a ON a.id=s.article_id WHERE s.source_id=? AND a.content_kind!='full'`).run(job.id,job.source_id);
    const resume=db.prepare("UPDATE rss_article_queue SET status='pending',job_id=? WHERE id=? AND status='old'");
    for(const item of db.prepare("SELECT id,published_at FROM rss_article_queue WHERE source_id=? AND status='old'").all(job.source_id)){
      if(!isArticleTooOld(item.published_at,maxAgeDays,now))resume.run(job.id,item.id);
    }
    // A previous failed/interrupted run can leave pending URLs attached to a finished job.
    // The per-source active-job constraint ensures the new run owns these unfinished URLs.
    db.prepare("UPDATE rss_article_queue SET job_id=? WHERE source_id=? AND status='pending'").run(job.id,job.source_id);
    const snapshot=db.prepare(`INSERT OR IGNORE INTO rss_job_items(job_id,source_id,url,status,first_attempted,error,next_attempt_at)
      SELECT ?,source_id,url,status,CASE WHEN status='done' OR (status='retry' AND attempts>0) THEN 1 ELSE 0 END,error,next_attempt_at FROM rss_article_queue WHERE source_id=? AND url=?`);
    for(const entry of entries)snapshot.run(job.id,job.source_id,entry.url);
    db.prepare(`INSERT OR IGNORE INTO rss_job_items(job_id,source_id,url,status,first_attempted,error,next_attempt_at)
      SELECT ?,source_id,url,status,CASE WHEN status='done' OR (status='retry' AND attempts>0) THEN 1 ELSE 0 END,error,next_attempt_at FROM rss_article_queue WHERE job_id=?`).run(job.id,job.id);
    db.prepare('UPDATE jobs SET discovered=?,feed_loaded=1,has_url_snapshot=1 WHERE id=?').run(entries.length,job.id);
    db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
}
export function deferRssJob(db,jobId,retryAt){
  db.exec('BEGIN IMMEDIATE');
  try{
    db.prepare("UPDATE rss_article_queue SET status='retry',next_attempt_at=?,error='Đợi nguồn cho phép truy cập lại' WHERE job_id=? AND status='pending'").run(retryAt,jobId);
    db.prepare("UPDATE rss_job_items SET status='retry',next_attempt_at=?,error='Đợi nguồn cho phép truy cập lại' WHERE status='pending' AND job_id IN (SELECT id FROM jobs WHERE job_type='crawl') AND EXISTS (SELECT 1 FROM rss_article_queue q WHERE q.job_id=? AND q.status='retry' AND q.source_id=rss_job_items.source_id AND q.url=rss_job_items.url)").run(retryAt,jobId);
    db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
}
export async function processRssItem(db,item,{fetchPage=fetchPublicSource,extract=parseArticle,now=()=>Date.now(),maxAgeDays=0}={}){
  function skipOld(){
    db.exec('BEGIN IMMEDIATE');try{
      db.prepare("UPDATE rss_article_queue SET status='old',attempts=0,next_attempt_at=NULL,error=NULL WHERE id=?").run(item.id);
      db.prepare("UPDATE rss_job_items SET status='skipped_old',first_attempted=1,error=NULL,next_attempt_at=NULL WHERE job_id=? AND url=? AND status IN ('pending','retry','running')").run(item.job_id,item.url);
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
    return {skippedOld:true};
  }
  if(isArticleTooOld(item.published_at,maxAgeDays,now()))return skipOld();
  const existing=db.prepare("SELECT id FROM articles WHERE url=? AND content_kind='full' AND length(trim(content))>0").get(item.url);
  if(existing){
    let permitted=false;
    try{permitted=permittedArticleHost({url:item.source_url,article_hosts:item.article_hosts},item.url);}catch{}
    if(permitted){
      db.exec('BEGIN IMMEDIATE');try{
        db.prepare('INSERT OR IGNORE INTO article_sources(article_id,source_id,external_id) VALUES (?,?,?)').run(existing.id,item.source_id,item.external_id);
        db.prepare('UPDATE articles SET last_seen_at=? WHERE id=?').run(new Date(now()).toISOString(),existing.id);
        db.prepare("UPDATE rss_article_queue SET status='done',attempts=0,next_attempt_at=NULL,error=NULL WHERE id=?").run(item.id);
        db.prepare("UPDATE rss_job_items SET status='skipped',first_attempted=1,error=NULL,next_attempt_at=NULL WHERE job_id=? AND url=? AND status IN ('pending','retry','running')").run(item.job_id,item.url);
        db.exec('COMMIT');
      }catch(error){db.exec('ROLLBACK');throw error;}
      return {skipped:true};
    }
  }
  db.prepare("UPDATE rss_job_items SET status='running',error=NULL,next_attempt_at=NULL WHERE source_id=? AND url=? AND status IN ('pending','retry','running') AND job_id IN (SELECT id FROM jobs WHERE job_type='crawl')").run(item.source_id,item.url);
  try{
    if(!permittedArticleHost({url:item.source_url,article_hosts:item.article_hosts},item.url))throw new Error('Host bài viết chưa được cho phép trong cấu hình nguồn.');
    const page=await fetchPage(item.url);
    const article=extract(page.body,page.url);
    if(isArticleTooOld(article.publishedAt ?? item.published_at,maxAgeDays,now())){
      if(article.publishedAt)db.prepare('UPDATE rss_article_queue SET published_at=? WHERE id=?').run(article.publishedAt,item.id);
      return skipOld();
    }
    const result=saveFixture(db,item.source_id,[{...article,url:item.url,publishedAt:article.publishedAt ?? item.published_at,externalId:item.external_id,contentKind:'full'}]);
    db.exec('BEGIN IMMEDIATE');try{
      db.prepare('UPDATE articles SET last_seen_at=? WHERE url=?').run(new Date(now()).toISOString(),item.url);
      db.prepare("UPDATE rss_article_queue SET status='done',attempts=0,next_attempt_at=NULL,error=NULL WHERE id=?").run(item.id);
      db.prepare("UPDATE rss_job_items SET status='done',first_attempted=1,error=NULL,next_attempt_at=NULL WHERE source_id=? AND url=? AND status IN ('pending','retry','running') AND job_id IN (SELECT id FROM jobs WHERE job_type='crawl')").run(item.source_id,item.url);
      if(item.job_id)db.prepare('UPDATE jobs SET new_count=new_count+?,updated_count=updated_count+? WHERE id=?').run(result.created,result.updated,item.job_id);
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
    return result;
  }catch(error){
    const message=error instanceof Error?error.message:String(error);
    const attempts=item.attempts+1;
    const retryAt=error?.retryAfterAt || new Date(now()+Math.min(24*60*60*1000,60000*2**Math.min(attempts-1,10))).toISOString();
    db.exec('BEGIN IMMEDIATE');try{
      db.prepare("UPDATE rss_article_queue SET status='retry',attempts=?,next_attempt_at=?,error=? WHERE id=?").run(attempts,retryAt,message.slice(0,1500),item.id);
      db.prepare("UPDATE rss_job_items SET status='retry',first_attempted=1,error=?,next_attempt_at=? WHERE source_id=? AND url=? AND status IN ('pending','retry','running') AND job_id IN (SELECT id FROM jobs WHERE job_type='crawl')").run(message.slice(0,1500),retryAt,item.source_id,item.url);
      if(error?.retryAfterAt)db.prepare('UPDATE sources SET retry_after_at=? WHERE id=?').run(error.retryAfterAt,item.source_id);
      if(item.job_id)db.prepare("UPDATE jobs SET error=substr(COALESCE(error || char(10),'') || ?,1,10000) WHERE id=?").run(`${item.url}: ${message}`,item.job_id);
      db.exec('COMMIT');
    }catch(inner){db.exec('ROLLBACK');throw inner;}
    return {error:message,retryAfterAt:error?.retryAfterAt};
  }
}
