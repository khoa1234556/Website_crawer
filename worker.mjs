import { db } from './lib/db.mjs';
import { saveFixture } from './lib/fixture.mjs';
import { createVectorClient } from './lib/vector.mjs';
import { parseFeed } from './lib/rss.mjs';
import { readFile } from 'node:fs/promises';
import { fetchPublicSource, validateSourceUrl } from './lib/network.mjs';
import { parseArticle } from './lib/article.mjs';
import { enrichArticles } from './lib/enrich.mjs';
import { processOneDocument, recoverDocuments } from './lib/document-worker.mjs';
import { cleanupOrphanUploads } from './lib/documents.mjs';
import { enqueueRss, processRssItem, deferRssJob } from './lib/rss-queue.mjs';
import { scheduleCleanup, processCleanup } from './lib/cleanup.mjs';
import { readSettings } from './lib/settings.mjs';
import { isArticleTooOld } from './lib/crawl-age.mjs';

// Only one worker is supported. An interrupted job is retried on restart.
db.prepare("UPDATE jobs SET status='queued', started_at=NULL WHERE status='running'").run();
db.prepare("UPDATE rss_job_items SET status=CASE WHEN first_attempted=1 THEN 'retry' ELSE 'pending' END WHERE status='running'").run();
recoverDocuments(db);
cleanupOrphanUploads(db).catch(error=>console.error(`Không dọn được tệp tạm: ${error.message}`));
const vector = createVectorClient();
const previous = db.prepare("SELECT value FROM settings WHERE key='embedding_model'").get();
if (previous?.value !== vector.model) {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare("UPDATE articles SET indexed_at=NULL,index_status='pending'").run();
    db.prepare("UPDATE documents SET status='pending_index',indexed_at=NULL,retry_at=NULL WHERE status='indexed' AND deleted_at IS NULL").run();
    db.prepare("INSERT INTO settings(key,value) VALUES ('embedding_model',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(vector.model);
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}
console.log(`Worker đang chạy; model: ${vector.model}. Nhấn Ctrl+C để dừng.`);
let nextIndexAttempt = 0;
let lastIndexError = null;
let documentTask=null;
const fetchConfiguredSource=url=>fetchPublicSource(url,{timeoutMs:readSettings(db).crawlTimeoutSeconds*1000});
async function fetchFixtureArticle(url){
  const paths={'https://example.com/thi-truong/1':'article-1.html','https://example.com/thi-truong/2':'article-2.html'};
  const name=paths[url];if(!name)throw new Error('Không có bài fixture tương ứng.');
  return {url,body:await readFile(new URL(`./fixtures/${name}`,import.meta.url),'utf8')};
}
async function indexPending() {
  const articles = db.prepare("SELECT * FROM articles WHERE index_status='pending' ORDER BY id LIMIT 10").all();
  for (const article of articles) {
    try {
      await vector.index(article);
      db.prepare("UPDATE articles SET indexed_at=?,index_status='indexed' WHERE id=? AND content_hash=?").run(new Date().toISOString(), article.id, article.content_hash);
      if(lastIndexError){console.log('Kết nối lập chỉ mục đã hoạt động trở lại; tiếp tục xử lý các bài đang chờ.');lastIndexError=null;}
    } catch (error) {
      const message=error instanceof Error?error.message:String(error);
      if(message!==lastIndexError)console.error(`Không lập chỉ mục bài #${article.id}: ${message} Worker sẽ thử lại sau 30 giây; bài vẫn được lưu trong SQLite.`);
      lastIndexError=message;nextIndexAttempt=Date.now()+30000;break;
    }
  }
}
async function tick() {
  if(!documentTask) documentTask=processOneDocument(db,vector).catch(error=>console.error(`Lỗi tác vụ tài liệu: ${error.message}`)).finally(()=>{documentTask=null;});
  scheduleCleanup(db);
  if(await processCleanup(db,vector))return;
  const now = new Date().toISOString();
  const due = db.prepare("SELECT id FROM sources WHERE paused=0 AND (next_run_at IS NULL OR next_run_at<=?) AND (retry_after_at IS NULL OR retry_after_at<=?) AND kind IN ('rss','article') AND NOT EXISTS (SELECT 1 FROM jobs WHERE jobs.source_id=sources.id AND jobs.status IN ('queued','running')) ORDER BY next_run_at LIMIT 1").get(now,now);
  if (due) {
    db.prepare("INSERT INTO jobs(source_id,created_at) VALUES (?,?)").run(due.id,new Date().toISOString());
    db.prepare('UPDATE sources SET next_run_at=? WHERE id=?').run(new Date(Date.now() + (db.prepare('SELECT interval_minutes FROM sources WHERE id=?').get(due.id).interval_minutes || 60)*60000).toISOString(),due.id);
  }
  const job = db.prepare("SELECT jobs.id, jobs.status,jobs.feed_loaded,jobs.has_url_snapshot,jobs.job_type, jobs.target_article_id, sources.id AS source_id, sources.kind, sources.url,sources.article_hosts,sources.retry_after_at,sources.article_date_url,sources.article_published_at FROM jobs JOIN sources ON sources.id=jobs.source_id WHERE jobs.status IN ('queued','running') ORDER BY CASE jobs.status WHEN 'running' THEN 0 ELSE 1 END,jobs.id LIMIT 1").get();
  if (job) {
    db.prepare("UPDATE jobs SET status='running', started_at=COALESCE(started_at,?) WHERE id=? AND status='queued'").run(new Date().toISOString(), job.id);
    db.prepare('UPDATE sources SET next_run_at=? WHERE id=? AND next_run_at IS NULL').run(new Date(Date.now()+(db.prepare('SELECT interval_minutes FROM sources WHERE id=?').get(job.source_id).interval_minutes || 60)*60000).toISOString(),job.source_id);
    try {
      let result;
      if (job.job_type === 'enrich') {
        if(job.retry_after_at && Date.parse(job.retry_after_at)>Date.now()){
          db.prepare("UPDATE jobs SET status='error',finished_at=?,error=? WHERE id=?").run(new Date().toISOString(),`Nguồn yêu cầu chờ đến ${job.retry_after_at}; các bài chưa xử lý được giữ lại.`,job.id);
          result=null;
        }else result=await enrichArticles(db,job,{fetchPage:fetchConfiguredSource});
      }
      else if (job.kind === 'fixture') result = saveFixture(db,job.source_id);
      else if (job.kind === 'rss' || job.kind === 'fixture-rss') {
        if(!job.feed_loaded){
          const page=job.kind==='fixture-rss'?{body:await readFile(new URL('./fixtures/feed.xml',import.meta.url),'utf8'),url:'https://example.com/thi-truong/feed.xml'}:await fetchConfiguredSource(job.url);
          const invalid=[];
          const entries=parseFeed(page.body,page.url,{onInvalid:error=>invalid.push(error)});
          enqueueRss(db,job,entries,{maxAgeDays:job.kind==='fixture-rss'?0:readSettings(db).crawlMaxAgeDays});
          if(invalid.length)db.prepare('UPDATE jobs SET error=? WHERE id=?').run(invalid.join('\n').slice(0,10000),job.id);
        }
        const item=db.prepare("SELECT q.*,CASE WHEN s.kind='fixture-rss' THEN 'https://example.com/thi-truong/feed.xml' ELSE s.url END AS source_url,s.kind AS source_kind,s.article_hosts,s.retry_after_at FROM rss_article_queue q JOIN sources s ON s.id=q.source_id WHERE q.job_id=? AND q.status='pending' ORDER BY q.id LIMIT 1").get(job.id);
        if(item && (!item.retry_after_at || Date.parse(item.retry_after_at)<=Date.now())){
          const outcome=await processRssItem(db,item,{fetchPage:item.source_kind==='fixture-rss'?fetchFixtureArticle:fetchConfiguredSource,maxAgeDays:item.source_kind==='fixture-rss'?0:readSettings(db).crawlMaxAgeDays});
          if(outcome.retryAfterAt)deferRssJob(db,job.id,outcome.retryAfterAt);
        }
        const left=db.prepare("SELECT count(*) AS n FROM rss_article_queue WHERE job_id=? AND status='pending'").get(job.id).n;
        if(!left){
          const waiting=db.prepare("SELECT count(*) AS n FROM rss_job_items WHERE job_id=? AND status='retry'").get(job.id).n;
          db.prepare("UPDATE jobs SET error=CASE WHEN ? > 0 AND error IS NULL THEN ? ELSE error END,status=CASE WHEN error IS NULL AND ?=0 THEN 'completed' ELSE 'error' END,finished_at=? WHERE id=?").run(waiting,`Có ${waiting} liên kết đang chờ thử lại.`,waiting,new Date().toISOString(),job.id);
        }
        result=null;
      }
      else if (job.kind === 'article') {
        const existing=db.prepare("SELECT id FROM articles WHERE url=? AND content_kind!='summary' AND length(trim(content))>0").get(validateSourceUrl(job.url));
        if(job.article_date_url===job.url && isArticleTooOld(job.article_published_at,readSettings(db).crawlMaxAgeDays)){
          result={discovered:1,created:0,updated:0,skipReason:'old'};
        }else if(existing){
          db.exec('BEGIN IMMEDIATE');try{
            db.prepare('INSERT OR IGNORE INTO article_sources(article_id,source_id) VALUES (?,?)').run(existing.id,job.source_id);
            db.prepare('UPDATE articles SET last_seen_at=? WHERE id=?').run(new Date().toISOString(),existing.id);
            db.exec('COMMIT');
          }catch(error){db.exec('ROLLBACK');throw error;}
          result={discovered:1,created:0,updated:0};
        }else{
          const page=await fetchConfiguredSource(job.url);
          const article=parseArticle(page.body,page.url);
          if(!article.content.trim() || new URL(validateSourceUrl(article.url)).hostname!==new URL(job.url).hostname)throw new Error('Không có bài hợp lệ trên cùng host nguồn.');
          db.prepare('UPDATE sources SET article_date_url=?,article_published_at=? WHERE id=?').run(job.url,article.publishedAt,job.source_id);
          if(isArticleTooOld(article.publishedAt,readSettings(db).crawlMaxAgeDays))result={discovered:1,created:0,updated:0,skipReason:'old'};
          else{
            result=saveFixture(db,job.source_id,[article]);
            db.prepare('UPDATE articles SET last_seen_at=? WHERE url=?').run(new Date().toISOString(),article.url);
          }
        }
      }
      else throw new Error('Thu thập website chưa được triển khai; chỉ có fixture nội bộ.');
      if(result)db.prepare("UPDATE jobs SET status=?, finished_at=?, discovered=?, new_count=?, updated_count=?,error=?,skip_reason=? WHERE id=?").run(result.errors?.length?'error':'completed',new Date().toISOString(), result.discovered, result.created, result.updated,result.errors?.length?result.errors.join('\n').slice(0,10000):null,result.skipReason ?? null,job.id);
    } catch (error) {
      if(error.retryAfterAt) db.prepare('UPDATE sources SET retry_after_at=? WHERE id=?').run(error.retryAfterAt,job.source_id);
      db.prepare("UPDATE jobs SET status='error', finished_at=?, error=? WHERE id=?").run(new Date().toISOString(), String(error), job.id);
    }
  }
  if(!job){
    const item=db.prepare("SELECT q.*,CASE WHEN s.kind='fixture-rss' THEN 'https://example.com/thi-truong/feed.xml' ELSE s.url END AS source_url,s.kind AS source_kind,s.article_hosts FROM rss_article_queue q JOIN sources s ON s.id=q.source_id WHERE q.status='retry' AND q.next_attempt_at<=? AND s.paused=0 AND (s.retry_after_at IS NULL OR s.retry_after_at<=?) ORDER BY q.next_attempt_at,q.id LIMIT 1").get(now,now);
    if(item)await processRssItem(db,item,{fetchPage:item.source_kind==='fixture-rss'?fetchFixtureArticle:fetchConfiguredSource,maxAgeDays:item.source_kind==='fixture-rss'?0:readSettings(db).crawlMaxAgeDays});
  }
  if (Date.now() >= nextIndexAttempt) await indexPending();
}
async function loop() { try { await tick(); } catch (error) { console.error(error); } setTimeout(loop, 1000); }
loop();
