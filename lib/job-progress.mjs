export function readSourceProgress(db,source){
 const job=db.prepare("SELECT * FROM jobs WHERE source_id=? ORDER BY CASE WHEN status IN ('queued','running') THEN 0 ELSE 1 END,id DESC LIMIT 1").get(source.id) ?? null;
 return {progressJob:job,rssProgress:job?readJobItems(db,{...job,source_kind:source.kind,source_url:source.url}):null};
}
export function readJobItems(db,job){
 if(job.source_kind==='article'){
  const article=db.prepare('SELECT id,title,index_status FROM articles WHERE url=?').get(job.source_url);
  const status=job.status==='completed' && job.skip_reason==='old'?'skipped_old':({queued:'pending',running:'running',completed:'done',error:'error'})[job.status] ?? 'pending';
  const attempted=['done','error','skipped_old'].includes(status) ? 1 : 0;
  const item={url:job.source_url,status,first_attempted:attempted,error:job.error ?? null,next_attempt_at:null,article_id:article?.id ?? null,title:article?.title ?? null,index_status:article?.index_status ?? null};
  return {legacy:false,total:1,attempted,done:Number(status==='done'),skipped:0,skippedOld:Number(status==='skipped_old'),retry:0,running:Number(status==='running'),failed:Number(status==='error'),pending:Number(status==='pending'),items:[item]};
 }
 if(!['rss','fixture-rss'].includes(job.source_kind))return null;
 const legacy=!job.has_url_snapshot;
 const items=legacy
  ?db.prepare(`SELECT q.url,CASE WHEN q.status='old' THEN 'skipped_old' ELSE q.status END AS status,CASE WHEN q.status IN ('done','old') OR (q.status='retry' AND q.attempts>0) THEN 1 ELSE 0 END AS first_attempted,q.error,q.next_attempt_at,a.id AS article_id,a.title,a.index_status FROM rss_article_queue q LEFT JOIN articles a ON a.url=q.url WHERE q.job_id=? ORDER BY q.id`).all(job.id)
  :db.prepare(`SELECT i.url,i.status,i.first_attempted,i.error,i.next_attempt_at,a.id AS article_id,a.title,a.index_status FROM rss_job_items i LEFT JOIN articles a ON a.url=i.url WHERE i.job_id=? ORDER BY i.id`).all(job.id);
 const total=items.length,attempted=items.filter(item=>item.first_attempted).length,done=items.filter(item=>item.status==='done').length,skipped=items.filter(item=>item.status==='skipped').length,skippedOld=items.filter(item=>item.status==='skipped_old').length,retry=items.filter(item=>item.status==='retry').length,running=items.filter(item=>item.status==='running').length,failed=items.filter(item=>item.status==='error').length;
 return {legacy,total,attempted,done,skipped,skippedOld,retry,running,failed,pending:total-done-skipped-skippedOld-retry-running-failed,items};
}
