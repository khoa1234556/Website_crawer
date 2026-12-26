import { contentHash } from './fixture.mjs';
import { fetchPublicSource, validateSourceUrl } from './network.mjs';
import { parseArticle } from './article.mjs';
import { permittedArticleHost } from './rss-queue.mjs';

export async function enrichArticles(db,job,{fetchPage=fetchPublicSource,extract=parseArticle,limit=50}={}) {
  if(job.kind!=='rss') throw new Error('Chỉ hỗ trợ lấy toàn văn cho nguồn RSS / Atom.');
  validateSourceUrl(job.url);
  let selected;
  if(job.has_url_snapshot) {
    selected=db.prepare("SELECT a.*,i.url AS snapshot_url FROM rss_job_items i LEFT JOIN articles a ON a.url=i.url WHERE i.job_id=? AND i.status IN ('pending','running') ORDER BY i.id").all(job.id);
  } else if(job.target_article_id) {
    selected=db.prepare('SELECT a.* FROM articles a JOIN article_sources s ON s.article_id=a.id WHERE s.source_id=? AND a.id=?').all(job.source_id,job.target_article_id);
  } else {
    const find=db.prepare("SELECT a.* FROM articles a JOIN article_sources s ON s.article_id=a.id WHERE s.source_id=? AND a.content_kind!='full' AND a.id>? ORDER BY a.id LIMIT ?");
    const cursor=db.prepare('SELECT enrich_cursor FROM sources WHERE id=?').get(job.source_id)?.enrich_cursor ?? 0;
    selected=find.all(job.source_id,cursor,limit);
    if(!selected.length && cursor>0) {db.prepare('UPDATE sources SET enrich_cursor=0 WHERE id=?').run(job.source_id);selected=find.all(job.source_id,0,limit);}
  }
  if(job.target_article_id && !selected.length && !job.has_url_snapshot) throw new Error('Bài viết không thuộc nguồn RSS này.');
  if(!job.has_url_snapshot){
    db.exec('BEGIN IMMEDIATE');try{
      const add=db.prepare("INSERT OR IGNORE INTO rss_job_items(job_id,source_id,url,status,first_attempted) VALUES (?,?,?,'pending',0)");
      for(const article of selected)add.run(job.id,job.source_id,article.url);
      db.prepare('UPDATE jobs SET discovered=?,has_url_snapshot=1 WHERE id=?').run(selected.length,job.id);
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
  }
  let updated=job.has_url_snapshot?(db.prepare('SELECT updated_count FROM jobs WHERE id=?').get(job.id)?.updated_count ?? 0):0,processed=0;
  const errors=job.has_url_snapshot?db.prepare("SELECT url,error FROM rss_job_items WHERE job_id=? AND status='error'").all(job.id).map(item=>`${item.url}: ${item.error}`):[];
  const discovered=job.has_url_snapshot?db.prepare('SELECT COUNT(*) AS n FROM rss_job_items WHERE job_id=?').get(job.id).n:selected.length;
  for(const article of selected) {
    const url=article.snapshot_url ?? article.url;
    db.prepare("UPDATE rss_job_items SET status='running',error=NULL,next_attempt_at=NULL WHERE job_id=? AND url=?").run(job.id,url);
    try {
      if(!article.id)throw new Error('Bài viết đã bị xóa.');
      if(!permittedArticleHost(job,article.url)) throw new Error('URL bài viết không thuộc host nguồn RSS hoặc danh sách host cho phép.');
      const page=await fetchPage(article.url);
      const extracted=extract(page.body,page.url);
      db.prepare('UPDATE articles SET last_seen_at=? WHERE id=?').run(new Date().toISOString(),article.id);
      const hash=contentHash(extracted.content);
      if(hash!==article.content_hash || article.content_kind!=='full') {
        const result=db.prepare("UPDATE articles SET title=?,content=?,content_hash=?,published_at=COALESCE(?,published_at),content_kind='full',index_status='pending',indexed_at=NULL WHERE id=? AND content_hash=?").run(extracted.title,extracted.content,hash,extracted.publishedAt,article.id,article.content_hash);
        updated+=Number(result.changes);
      }
      db.prepare("UPDATE rss_job_items SET status='done',first_attempted=1,error=NULL,next_attempt_at=NULL WHERE job_id=? AND url=?").run(job.id,url);
    } catch(error) {
      errors.push(`${url}: ${error.message}`);
      db.prepare("UPDATE rss_job_items SET status='error',first_attempted=1,error=?,next_attempt_at=? WHERE job_id=? AND url=?").run(String(error.message).slice(0,1500),error.retryAfterAt ?? null,job.id,url);
      if(error.retryAfterAt) {
        db.prepare('UPDATE sources SET retry_after_at=? WHERE id=?').run(error.retryAfterAt,job.source_id);
        processed++;db.prepare('UPDATE jobs SET updated_count=? WHERE id=?').run(updated,job.id);
        break;
      }
    }
    if(!job.target_article_id && article.id) db.prepare('UPDATE sources SET enrich_cursor=? WHERE id=?').run(article.id,job.source_id);
    processed++;db.prepare('UPDATE jobs SET updated_count=? WHERE id=?').run(updated,job.id);
  }
  return {discovered,created:0,updated,errors,processed};
}
