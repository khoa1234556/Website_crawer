import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { enqueueRss, processRssItem, parseArticleHosts, deferRssJob } from '../lib/rss-queue.mjs';
import { readJobItems, readSourceProgress } from '../lib/job-progress.mjs';

function setup(){
 const db=new DatabaseSync(':memory:');db.exec(`
 CREATE TABLE sources(id INTEGER PRIMARY KEY,url TEXT,article_hosts TEXT DEFAULT '[]',retry_after_at TEXT);
 CREATE TABLE jobs(id INTEGER PRIMARY KEY,discovered INTEGER DEFAULT 0,feed_loaded INTEGER DEFAULT 0,has_url_snapshot INTEGER DEFAULT 0,job_type TEXT DEFAULT 'crawl',new_count INTEGER DEFAULT 0,updated_count INTEGER DEFAULT 0,error TEXT);
 CREATE TABLE articles(id INTEGER PRIMARY KEY,url TEXT UNIQUE,title TEXT,content TEXT,content_hash TEXT,published_at TEXT,first_seen_at TEXT,indexed_at TEXT,index_status TEXT DEFAULT 'pending',content_kind TEXT,last_seen_at TEXT);
 CREATE TABLE article_sources(article_id INTEGER,source_id INTEGER,external_id TEXT,PRIMARY KEY(article_id,source_id));
 CREATE TABLE rss_article_queue(id INTEGER PRIMARY KEY,source_id INTEGER,job_id INTEGER,url TEXT,external_id TEXT,published_at TEXT,status TEXT DEFAULT 'pending',attempts INTEGER DEFAULT 0,next_attempt_at TEXT,error TEXT,UNIQUE(source_id,url));
 CREATE TABLE rss_job_items(id INTEGER PRIMARY KEY,job_id INTEGER,source_id INTEGER,url TEXT,status TEXT,first_attempted INTEGER DEFAULT 0,error TEXT,next_attempt_at TEXT,UNIQUE(job_id,url));
 INSERT INTO sources(id,url) VALUES(1,'https://example.com/feed'),(2,'https://example.com/feed2'); INSERT INTO jobs(id) VALUES(1),(2);`);return db;
}
function item(db,id){return db.prepare('SELECT q.*,s.url AS source_url,s.article_hosts FROM rss_article_queue q JOIN sources s ON q.source_id=s.id WHERE q.id=?').get(id);}
const entries=[1,2].map(n=>({url:`https://example.com/${n}`,externalId:`guid-${n}`,publishedAt:'2026-01-01',content:'rss summary'}));
test('bỏ qua bài quá cũ trong RSS nhưng vẫn thu thập bài đúng hạn hoặc thiếu ngày',async()=>{
 const db=setup(),now=Date.parse('2026-12-25T12:00:00Z');
 const list=[
  {url:'https://example.com/old',publishedAt:'2026-11-25T11:59:59Z'},
  {url:'https://example.com/boundary',publishedAt:'2026-11-25T12:00:00Z'},
  {url:'https://example.com/no-date',publishedAt:null},
  {url:'https://example.com/invalid-date',publishedAt:'invalid'},
 ].map(entry=>({...entry,externalId:null}));
 try{
  enqueueRss(db,{id:1,source_id:1},list,{maxAgeDays:30,now});
  const progress=readJobItems(db,{id:1,source_kind:'rss',has_url_snapshot:1});
  assert.equal(progress.skippedOld,1);assert.equal(progress.pending,3);assert.equal(progress.items.find(item=>item.url===list[0].url).status,'skipped_old');
  const old=db.prepare('SELECT * FROM rss_article_queue WHERE url=?').get(list[0].url);
  assert.equal(old.status,'old');
  let calls=0;const fetchPage=async url=>{calls++;return {url,body:'ok'};};
  const result=await processRssItem(db,{...old,source_url:'https://example.com/feed',article_hosts:'[]'},{fetchPage,maxAgeDays:30,now:()=>now});
  assert.equal(result.skippedOld,true);assert.equal(calls,0);
  enqueueRss(db,{id:2,source_id:1},list,{maxAgeDays:0,now});
  assert.equal(db.prepare('SELECT status FROM rss_article_queue WHERE url=?').get(list[0].url).status,'pending');
  assert.equal(readJobItems(db,{id:1,source_kind:'rss',has_url_snapshot:1}).skippedOld,1);
 }finally{db.close();}
});
test('bỏ qua khi chỉ biết bài cũ sau lúc tải trang và không lưu bài',async()=>{
 const db=setup(),now=Date.parse('2026-12-25T12:00:00Z');try{
  enqueueRss(db,{id:1,source_id:1},[{url:'https://example.com/a',publishedAt:null,externalId:null}],{maxAgeDays:30,now});
  const outcome=await processRssItem(db,item(db,1),{maxAgeDays:30,now:()=>now,fetchPage:async url=>({url,body:'ok'}),extract:()=>({title:'Bài cũ',content:'Nội dung',publishedAt:'2026-01-01T00:00:00Z'})});
  assert.equal(outcome.skippedOld,true);assert.equal(db.prepare('SELECT count(*) AS n FROM articles').get().n,0);
  assert.equal(readJobItems(db,{id:1,source_kind:'rss',has_url_snapshot:1}).skippedOld,1);
 }finally{db.close();}
});
test('chi tiết nguồn dùng URL của tác vụ đang chạy và giữ lịch sử từng lượt',()=>{
 const db=setup();try{
  db.exec("ALTER TABLE jobs ADD COLUMN source_id INTEGER; ALTER TABLE jobs ADD COLUMN status TEXT; UPDATE jobs SET source_id=1,status='running' WHERE id=1; UPDATE jobs SET source_id=1,status='completed' WHERE id=2;");
  enqueueRss(db,{id:1,source_id:1},entries);
  const active=readSourceProgress(db,{id:1,kind:'rss',url:'https://example.com/feed'});
  assert.equal(active.progressJob.id,1);assert.equal(active.rssProgress.total,2);assert.equal(active.rssProgress.pending,2);
  db.prepare("UPDATE jobs SET status='completed' WHERE id=1").run();
  const latest=readSourceProgress(db,{id:1,kind:'rss',url:'https://example.com/feed'});
  assert.equal(latest.progressJob.id,2);
  assert.equal(readSourceProgress(db,{id:99,kind:'rss',url:'https://example.com/feed'}).progressJob,null);
 }finally{db.close();}
});
test('nguồn một bài hiển thị trạng thái URL và lỗi thực tế của tác vụ',()=>{
 const db=setup();try{
  const source_url=entries[0].url;
  const pending=readJobItems(db,{source_kind:'article',source_url,status:'queued'});
  assert.equal(pending.total,1);assert.equal(pending.pending,1);assert.equal(pending.items[0].url,source_url);
  const failed=readJobItems(db,{source_kind:'article',source_url,status:'error',error:'Kết nối thất bại'});
  assert.equal(failed.failed,1);assert.equal(failed.attempted,1);assert.equal(failed.items[0].error,'Kết nối thất bại');
  assert.equal(readJobItems(db,{source_kind:'article',source_url,status:'completed'}).done,1);
  const old=readJobItems(db,{source_kind:'article',source_url,status:'completed',skip_reason:'old'});
  assert.equal(old.skippedOld,1);assert.equal(old.items[0].status,'skipped_old');
 }finally{db.close();}
});
test('RSS bỏ qua bài đã có toàn văn, ghi nhận thời gian và liên kết nguồn khác',async()=>{
 const db=setup();let version=1;
 const options={fetchPage:async url=>({url,body:'ok'}),extract:(_body,url)=>({url,title:'Bài gốc',content:`Toàn văn ${version}`,publishedAt:null})};
 try{
  enqueueRss(db,{id:1,source_id:1},entries);
  assert.equal(db.prepare('SELECT count(*) AS n FROM articles').get().n,0);
  await processRssItem(db,item(db,1),options);await processRssItem(db,item(db,2),options);
  assert.deepEqual({...db.prepare('SELECT discovered,new_count,updated_count FROM jobs WHERE id=1').get()},{discovered:2,new_count:2,updated_count:0});
  assert.equal(db.prepare('SELECT content FROM articles LIMIT 1').get().content,'Toàn văn 1');
  enqueueRss(db,{id:2,source_id:1},entries);
  assert.equal(db.prepare('SELECT count(*) AS n FROM articles').get().n,2);
  assert.equal(db.prepare("SELECT count(*) AS n FROM rss_article_queue WHERE job_id=2 AND status='pending'").get().n,0);
  assert.equal(readJobItems(db,{id:2,source_kind:'rss',has_url_snapshot:1}).skipped,2);
  version=2;assert.equal(db.prepare('SELECT content FROM articles LIMIT 1').get().content,'Toàn văn 1');
  assert.ok(db.prepare('SELECT last_seen_at FROM articles LIMIT 1').get().last_seen_at);
  assert.equal(db.prepare('SELECT published_at FROM articles WHERE url=?').get(entries[0].url).published_at,'2026-01-01');
  enqueueRss(db,{id:2,source_id:2},[entries[0]]);
  assert.equal(db.prepare('SELECT count(*) AS n FROM article_sources WHERE article_id=1').get().n,2);
 }finally{db.close();}
});
test('lỗi được giữ để thử lại, host chưa cho phép không được truy cập và tôn trọng 429',async()=>{
 const db=setup();try{
  enqueueRss(db,{id:1,source_id:1},[{...entries[0],url:'https://other.example/a'},entries[1]]);
  let calls=0;const fetchPage=async()=>{calls++;const error=new Error('HTTP 429');error.retryAfterAt='2027-01-01T00:00:00.000Z';throw error;};
  assert.match((await processRssItem(db,item(db,1),{fetchPage,now:()=>0})).error,/Host/);assert.equal(calls,0);
  await processRssItem(db,item(db,2),{fetchPage});
  assert.equal(db.prepare('SELECT retry_after_at FROM sources WHERE id=1').get().retry_after_at,'2027-01-01T00:00:00.000Z');
  assert.equal(db.prepare('SELECT count(*) AS n FROM articles').get().n,0);
  assert.match(db.prepare('SELECT error FROM jobs WHERE id=1').get().error,/other.example/);
  assert.deepEqual(parseArticleHosts('Other.Example, news.example'),['other.example','news.example']);
  assert.throws(()=>parseArticleHosts('127.0.0.1'),/công khai/);
 }finally{db.close();}
});
test('hàng đợi cũ bỏ qua bài đã được nguồn khác tải, không gọi mạng',async()=>{
 const db=setup();try{
  enqueueRss(db,{id:1,source_id:1},[entries[0]]);
  db.prepare("INSERT INTO articles(url,title,content,content_hash,first_seen_at,content_kind) VALUES(?,?,?,?,?,?)").run(entries[0].url,'Bài','Toàn văn','hash','2026-01-01','full');
  const result=await processRssItem(db,item(db,1),{fetchPage:async()=>{throw new Error('Không được gọi mạng');},now:()=>Date.parse('2026-12-23T00:00:00Z')});
  assert.equal(result.skipped,true);
  assert.equal(db.prepare('SELECT last_seen_at FROM articles').get().last_seen_at,'2026-12-23T00:00:00.000Z');
  assert.equal(db.prepare('SELECT status FROM rss_job_items').get().status,'skipped');
  assert.equal(db.prepare('SELECT count(*) AS n FROM article_sources').get().n,1);
 }finally{db.close();}
});
test('đưa bài tóm tắt cũ vào hàng đợi, giữ nguyên khi lỗi và cập nhật khi thử lại thành công',async()=>{
 const db=setup();
 try{
  db.prepare("INSERT INTO articles VALUES(1,'https://news.example/old','Cũ','Tóm tắt cũ','old','2026-01-01','2026-01-02',NULL,'indexed','summary',NULL)").run();
  db.prepare("INSERT INTO article_sources VALUES(1,1,'old-guid')").run();
  enqueueRss(db,{id:1,source_id:1},[]);
  assert.match((await processRssItem(db,item(db,1))).error,/Host/);
  assert.equal(db.prepare('SELECT content FROM articles WHERE id=1').get().content,'Tóm tắt cũ');
  db.prepare('UPDATE sources SET article_hosts=? WHERE id=1').run(JSON.stringify(['news.example']));
  await processRssItem(db,item(db,1),{fetchPage:async url=>({url,body:'ok'}),extract:()=>({title:'Mới',content:'Nội dung bài gốc',publishedAt:null})});
  const article=db.prepare('SELECT content,content_kind,index_status,published_at FROM articles WHERE id=1').get();
  assert.deepEqual({...article},{content:'Nội dung bài gốc',content_kind:'full',index_status:'pending',published_at:'2026-01-01'});
 }finally{db.close();}
});
test('lưu riêng URL theo lượt, cập nhật đang chạy và giữ lịch sử khi thu thập lại',async()=>{
 const db=setup();try{
  enqueueRss(db,{id:1,source_id:1},[...entries,entries[0]]);
  let progress=readJobItems(db,{id:1,source_kind:'rss',job_type:'crawl',has_url_snapshot:1});assert.equal(progress.total,2);assert.equal(progress.attempted,0);
  let finish;const waiting=new Promise(resolve=>{finish=resolve;});
  const task=processRssItem(db,item(db,1),{fetchPage:async url=>{await waiting;return {url,body:'ok'};},extract:()=>({title:'Bài',content:'Nội dung',publishedAt:null})});
  assert.equal(db.prepare('SELECT status FROM rss_job_items WHERE job_id=1 AND url=?').get(entries[0].url).status,'running');
  finish();await task;
  const result=await processRssItem(db,item(db,2),{fetchPage:async()=>{throw new Error('Bị chặn');}});assert.match(result.error,/Bị chặn/);
  progress=readJobItems(db,{id:1,source_kind:'rss',job_type:'crawl',has_url_snapshot:1});assert.equal(progress.attempted,2);assert.equal(progress.done,1);assert.equal(progress.retry,1);
  enqueueRss(db,{id:2,source_id:1},entries);
  assert.equal(readJobItems(db,{id:1,source_kind:'rss',job_type:'crawl',has_url_snapshot:1}).total,2);
  progress=readJobItems(db,{id:2,source_kind:'rss',job_type:'crawl',has_url_snapshot:1});assert.equal(progress.total,2);assert.equal(progress.skipped,1);assert.equal(progress.retry,1);
  deferRssJob(db,2,'2027-01-01T00:00:00.000Z');progress=readJobItems(db,{id:2,source_kind:'rss',job_type:'crawl',has_url_snapshot:1});assert.equal(progress.retry,1);assert.equal(progress.attempted,2);
  const legacy=readJobItems(db,{id:2,source_kind:'rss',job_type:'crawl',has_url_snapshot:0});assert.equal(legacy.legacy,true);assert.equal(legacy.total,1);
  await processRssItem(db,item(db,2),{fetchPage:async url=>({url,body:'ok'}),extract:()=>({title:'Bài',content:'Nội dung',publishedAt:null})});
  assert.equal(readJobItems(db,{id:1,source_kind:'rss',job_type:'crawl',has_url_snapshot:1}).done,2);
  progress=readJobItems(db,{id:2,source_kind:'rss',job_type:'crawl',has_url_snapshot:1});assert.equal(progress.done,1);assert.equal(progress.skipped,1);
 }finally{db.close();}
});
test('chuyển URL còn chờ của lượt lỗi sang lượt tiếp theo để không bị bỏ quên',()=>{
 const db=setup();try{
  enqueueRss(db,{id:1,source_id:1},entries);
  enqueueRss(db,{id:2,source_id:1},[]);
  assert.equal(db.prepare("SELECT count(*) AS n FROM rss_article_queue WHERE job_id=2 AND status='pending'").get().n,2);
  assert.equal(readJobItems(db,{id:2,source_kind:'rss',job_type:'crawl',has_url_snapshot:1}).total,2);
  deferRssJob(db,2,'2027-01-01T00:00:00.000Z');
  assert.equal(readJobItems(db,{id:1,source_kind:'rss',job_type:'crawl',has_url_snapshot:1}).retry,2);
 }finally{db.close();}
});
