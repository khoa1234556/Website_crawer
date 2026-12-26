import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createCleanup,previewCleanup,previewPeriods,processCleanup,scheduleCleanup } from '../lib/cleanup.mjs';
import { readSettings,setSetting,validCrawlTimeout,validCrawlMaxAge } from '../lib/settings.mjs';

function setup(){
 const db=new DatabaseSync(':memory:');db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT);
 CREATE TABLE articles(id INTEGER PRIMARY KEY,url TEXT UNIQUE,published_at TEXT,first_seen_at TEXT);
 CREATE TABLE sources(id INTEGER PRIMARY KEY);CREATE TABLE documents(id TEXT PRIMARY KEY);
 CREATE TABLE article_sources(article_id INTEGER,source_id INTEGER);
 CREATE TABLE rss_article_queue(id INTEGER PRIMARY KEY,url TEXT);
 CREATE TABLE jobs(id INTEGER PRIMARY KEY,target_article_id INTEGER);
 CREATE TABLE cleanup_jobs(id INTEGER PRIMARY KEY,kind TEXT,status TEXT DEFAULT 'queued',created_at TEXT,started_at TEXT,finished_at TEXT,cutoff TEXT,total INTEGER DEFAULT 0,deleted INTEGER DEFAULT 0,error TEXT,next_attempt_at TEXT,storage_message TEXT,snapshot_ready INTEGER DEFAULT 0);
 CREATE TABLE cleanup_targets(job_id INTEGER,article_id INTEGER,url TEXT,PRIMARY KEY(job_id,article_id));
 CREATE UNIQUE INDEX active_cleanup ON cleanup_jobs((1)) WHERE status IN ('queued','running','retry');
 INSERT INTO articles VALUES(1,'https://example.com/1','2026-01-01T00:00:00Z','2026-01-19T00:00:00Z'),(2,'https://example.com/2',NULL,'2026-01-10T00:00:00Z'),(3,'https://example.com/3','2026-01-19T00:00:00Z','2026-01-01T00:00:00Z');
 INSERT INTO sources VALUES(1),(2);INSERT INTO documents VALUES('doc');INSERT INTO article_sources VALUES(1,1),(1,2),(2,1),(3,1);INSERT INTO rss_article_queue VALUES(1,'https://example.com/1'),(2,'https://example.com/3');INSERT INTO jobs VALUES(1,1);`);return db;
}
test('xem trước dùng ngày đăng, dự phòng ngày phát hiện và không bật tự xóa mặc định',()=>{
 const db=setup();try{
  assert.equal(readSettings(db).retentionDays,0);assert.equal(scheduleCleanup(db,Date.parse('2026-01-20T00:00:00Z')),null);
  assert.equal(previewCleanup(db,7,Date.parse('2026-01-20T00:00:00Z')).count,2);
  const periods=previewPeriods(db,Date.parse('2026-01-20T00:00:00Z'));assert.equal(periods.total,3);assert.equal(periods.counts[7].count,2);
  assert.throws(()=>previewCleanup(db,8),/không hợp lệ/);
 }finally{db.close();}
});
test('cài đặt thời gian chờ có mặc định, giới hạn và đọc lại thay đổi',()=>{
 const db=setup();try{
  assert.equal(readSettings(db).crawlTimeoutSeconds,60);
  setSetting(db,'crawl_timeout_seconds',120);
  assert.equal(readSettings(db).crawlTimeoutSeconds,120);
  assert.equal(validCrawlTimeout(5),true);assert.equal(validCrawlTimeout(300),true);
  for(const value of [0,4,301,1.5,'60',null])assert.equal(validCrawlTimeout(value),false);
  setSetting(db,'crawl_timeout_seconds','invalid');assert.equal(readSettings(db).crawlTimeoutSeconds,60);
 }finally{db.close();}
});
test('giới hạn tuổi bài mặc định 30 ngày, có thể tắt hoặc thay đổi',()=>{
 const db=setup();try{
  assert.equal(readSettings(db).crawlMaxAgeDays,30);
  setSetting(db,'crawl_max_age_days',0);assert.equal(readSettings(db).crawlMaxAgeDays,0);
  setSetting(db,'crawl_max_age_days',90);assert.equal(readSettings(db).crawlMaxAgeDays,90);
  for(const value of [-1,3651,1.5,'30',null])assert.equal(validCrawlMaxAge(value),false);
  setSetting(db,'crawl_max_age_days','invalid');assert.equal(readSettings(db).crawlMaxAgeDays,30);
 }finally{db.close();}
});
test('Qdrant lỗi giữ bài, sau phục hồi xóa bài và vector nhưng giữ nguồn, lịch sử, tài liệu',async()=>{
 const db=setup(),now=Date.parse('2026-01-20T00:00:00Z');let fail=true,calls=[];
 const vector={deleteArticles:async ids=>{calls.push(ids);if(fail)throw new Error('Qdrant offline');}};
 try{
  const id=createCleanup(db,{kind:'retention',days:7,now});assert.throws(()=>createCleanup(db,{kind:'all',now}),/UNIQUE/);
  await processCleanup(db,vector,{now});assert.equal(db.prepare('SELECT status FROM cleanup_jobs WHERE id=?').get(id).status,'retry');assert.equal(db.prepare('SELECT COUNT(*) AS n FROM articles').get().n,3);
  fail=false;await processCleanup(db,vector,{now:now+30001});const job=db.prepare('SELECT * FROM cleanup_jobs WHERE id=?').get(id);
  assert.equal(job.status,'completed');assert.equal(job.deleted,2);assert.deepEqual(calls,[[1,2],[1,2]]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM articles').get().n,1);assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sources').get().n,2);assert.equal(db.prepare('SELECT COUNT(*) AS n FROM documents').get().n,1);assert.equal(db.prepare('SELECT COUNT(*) AS n FROM jobs').get().n,1);assert.equal(db.prepare('SELECT target_article_id FROM jobs').get().target_article_id,null);assert.equal(db.prepare('SELECT count(*) AS n FROM cleanup_targets').get().n,0);
 }finally{db.close();}
});
test('lập lịch hằng ngày và xóa toàn bộ tính cả bài đến trước lúc worker bắt đầu',async()=>{
 const db=setup(),now=Date.parse('2026-01-20T00:00:00Z');try{
  const id=createCleanup(db,{kind:'all',now});db.prepare("INSERT INTO articles VALUES(4,'https://example.com/4',NULL,'2026-01-20T00:00:00Z')").run();db.prepare("INSERT INTO rss_article_queue VALUES(3,'https://example.com/unprocessed')").run();
  let ids;await processCleanup(db,{deleteArticles:async value=>{ids=value;}},{now});assert.deepEqual(ids,[1,2,3,4]);assert.equal(db.prepare('SELECT deleted FROM cleanup_jobs WHERE id=?').get(id).deleted,4);assert.equal(db.prepare('SELECT count(*) AS n FROM rss_article_queue').get().n,0);
  setSetting(db,'retention_days',7);const scheduled=scheduleCleanup(db,now);assert.ok(scheduled);await processCleanup(db,{deleteArticles:async()=>{}},{now});assert.equal(scheduleCleanup(db,now+1000),null);assert.ok(scheduleCleanup(db,now+86400000));
 }finally{db.close();}
});
