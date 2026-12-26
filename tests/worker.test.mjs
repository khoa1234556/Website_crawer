import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer } from 'node:http';

test('worker hoàn tất tác vụ mẫu', async () => {
 const dir = mkdtempSync(join(tmpdir(),'market-crawler-'));
 mkdirSync(join(dir,'data'));
 const db = new DatabaseSync(join(dir,'data','market-news.sqlite'));
 db.exec('PRAGMA busy_timeout=10000');
 // Let the worker initialize its schema before inserting the test job.
 const worker = spawn(process.execPath,[resolve('worker.mjs')],{cwd:dir,stdio:'ignore',env:{...process.env,OLLAMA_URL:'http://127.0.0.1:1',QDRANT_URL:'http://127.0.0.1:1',OLLAMA_MODEL:'test'}});
 try {
   for(let i=0;i<300;i++){ try { db.prepare('SELECT count(*) FROM jobs').get(); break; } catch { await delay(100); } }
   db.prepare("INSERT INTO sources (name,url,kind) VALUES ('Mẫu','fixture://local','fixture-rss')").run();
   db.prepare("INSERT INTO jobs (source_id,status,created_at) VALUES (1,'queued',?)").run(new Date().toISOString());
   let job;
   for(let i=0;i<300;i++){job=db.prepare('SELECT * FROM jobs WHERE id=1').get(); if(job.status==='completed'||job.status==='error') break; await delay(100);}
   assert.equal(job.status,'completed'); assert.equal(job.new_count,2);
   assert.equal(db.prepare('SELECT count(*) AS n FROM articles').get().n,2);
   assert.deepEqual({...db.prepare("SELECT COUNT(*) AS total,SUM(first_attempted) AS attempted,SUM(status='done') AS done FROM rss_job_items WHERE job_id=1").get()},{total:2,attempted:2,done:2});
   assert.equal(db.prepare("SELECT content_kind FROM articles WHERE title='Thị trường lúa gạo'").get().content_kind,'full');
 } finally { worker.kill(); db.close(); await new Promise(resolveExit => { if (worker.exitCode !== null) resolveExit(); else worker.once('exit',resolveExit); }); rmSync(dir,{recursive:true,force:true}); }
});

test('worker lập chỉ mục RSS vào dịch vụ giả lập', async () => {
 const dir=mkdtempSync(join(tmpdir(),'market-index-')); mkdirSync(join(dir,'data'));
 let collection=null; const points=[];
 const server=createServer(async(req,res)=>{
   const buffers=[]; for await(const b of req) buffers.push(b);
   const body=buffers.length?JSON.parse(Buffer.concat(buffers).toString()):{};
   res.setHeader('content-type','application/json');
   if(req.url==='/api/embed') return res.end(JSON.stringify({embeddings:body.input.map(()=>[0.1,0.9])}));
   if(req.method==='GET') { if(!collection){res.statusCode=404;return res.end('{}');} return res.end(JSON.stringify({result:{config:{params:{vectors:collection}}}})); }
   if(req.method==='PUT'&&!req.url.includes('/points')) {collection=body.vectors;return res.end('{}');}
   if(req.method==='PUT'&&req.url.includes('/points')) {points.push(...body.points);return res.end('{}');}
   if(req.url.includes('/points/delete')) return res.end('{}');
   res.statusCode=404;res.end('{}');
 });
 await new Promise(resolveListen=>server.listen(0,'127.0.0.1',resolveListen));
 const url=`http://127.0.0.1:${server.address().port}`;
 const db=new DatabaseSync(join(dir,'data','market-news.sqlite'));
 db.exec('PRAGMA busy_timeout=10000');
 const worker=spawn(process.execPath,[resolve('worker.mjs')],{cwd:dir,stdio:'ignore',env:{...process.env,OLLAMA_URL:url,QDRANT_URL:url,OLLAMA_MODEL:'test'}});
 try {
   for(let i=0;i<300;i++){try{db.prepare('SELECT count(*) FROM jobs').get();break;}catch{await delay(100);}}
   db.prepare("INSERT INTO sources (name,url,kind) VALUES ('Mẫu','fixture://rss','fixture-rss')").run();
   db.prepare("INSERT INTO jobs (source_id,created_at) VALUES (1,?)").run(new Date().toISOString());
   let count=0;
   for(let i=0;i<300;i++){count=db.prepare("SELECT count(*) AS n FROM articles WHERE index_status='indexed'").get().n;if(count===2)break;await delay(100);}
   assert.equal(count,2); assert.equal(points.length,2);
   assert.ok(points.every(point=>point.payload.articleId && point.payload.text));
 } finally {
   worker.kill(); db.close(); await new Promise(resolveExit=>{if(worker.exitCode!==null) resolveExit();else worker.once('exit',resolveExit);});
   await new Promise(resolveClose=>server.close(resolveClose)); rmSync(dir,{recursive:true,force:true});
 }
});

test('worker tiếp tục hàng đợi RSS của tác vụ đang chạy sau khi khởi động lại',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'market-resume-'));mkdirSync(join(dir,'data'));
 const init=spawnSync(process.execPath,['--input-type=module','-e',`await import(${JSON.stringify(new URL('../lib/db.mjs',import.meta.url).href)})`],{cwd:dir,encoding:'utf8'});
 assert.equal(init.status,0,init.stderr);
 const db=new DatabaseSync(join(dir,'data','market-news.sqlite'));
 db.exec(`INSERT INTO sources(id,name,url,kind) VALUES(1,'Mẫu','fixture://local/rss','fixture-rss');
 INSERT INTO jobs(id,source_id,status,created_at,feed_loaded,has_url_snapshot,discovered) VALUES(1,1,'running','2026-01-01',1,1,1);
 INSERT INTO rss_article_queue(source_id,job_id,url,status) VALUES(1,1,'https://example.com/thi-truong/1','pending');
 INSERT INTO rss_job_items(job_id,source_id,url,status,first_attempted) VALUES(1,1,'https://example.com/thi-truong/1','running',0);`);
 const worker=spawn(process.execPath,[resolve('worker.mjs')],{cwd:dir,stdio:'ignore',env:{...process.env,OLLAMA_URL:'http://127.0.0.1:1',QDRANT_URL:'http://127.0.0.1:1',OLLAMA_MODEL:'test'}});
 try{
  let job;for(let i=0;i<300;i++){job=db.prepare('SELECT * FROM jobs WHERE id=1').get();if(job.status==='completed'||job.status==='error')break;await delay(100);}
  assert.equal(job.status,'completed');assert.equal(job.new_count,1);assert.equal(db.prepare('SELECT status FROM rss_article_queue').get().status,'done');
  assert.deepEqual({...db.prepare('SELECT status,first_attempted FROM rss_job_items').get()},{status:'done',first_attempted:1});
  assert.equal(db.prepare('SELECT content_kind FROM articles').get().content_kind,'full');
 }finally{worker.kill();db.close();await new Promise(done=>{if(worker.exitCode!==null)done();else worker.once('exit',done);});rmSync(dir,{recursive:true,force:true});}
});

test('worker bỏ qua URL cũ đang chờ mà không cần tải trang',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'market-old-'));mkdirSync(join(dir,'data'));
 const init=spawnSync(process.execPath,['--input-type=module','-e',`await import(${JSON.stringify(new URL('../lib/db.mjs',import.meta.url).href)})`],{cwd:dir,encoding:'utf8'});
 assert.equal(init.status,0,init.stderr);
 const db=new DatabaseSync(join(dir,'data','market-news.sqlite'));
 db.exec(`INSERT INTO sources(id,name,url,kind) VALUES(1,'Nguồn','https://example.com/feed','rss');
 INSERT INTO jobs(id,source_id,status,created_at,feed_loaded,has_url_snapshot,discovered) VALUES(1,1,'queued','2026-01-01',1,1,1);
 INSERT INTO rss_article_queue(source_id,job_id,url,published_at,status) VALUES(1,1,'https://example.com/old','2000-01-01T00:00:00.000Z','pending');
 INSERT INTO rss_job_items(job_id,source_id,url,status,first_attempted) VALUES(1,1,'https://example.com/old','pending',0);`);
 const worker=spawn(process.execPath,[resolve('worker.mjs')],{cwd:dir,stdio:'ignore',env:{...process.env,OLLAMA_URL:'http://127.0.0.1:1',QDRANT_URL:'http://127.0.0.1:1',OLLAMA_MODEL:'test'}});
 try{
  let job;for(let i=0;i<300;i++){job=db.prepare('SELECT * FROM jobs WHERE id=1').get();if(job.status==='completed'||job.status==='error')break;await delay(100);}
  assert.equal(job.status,'completed');assert.equal(job.new_count,0);
  assert.equal(db.prepare('SELECT status FROM rss_article_queue').get().status,'old');
  assert.equal(db.prepare('SELECT status FROM rss_job_items').get().status,'skipped_old');
  assert.equal(db.prepare('SELECT count(*) AS n FROM articles').get().n,0);
 }finally{worker.kill();db.close();await new Promise(done=>{if(worker.exitCode!==null)done();else worker.once('exit',done);});rmSync(dir,{recursive:true,force:true});}
});
test('nguồn một bài đã biết ngày đăng cũ được bỏ qua mà không tải lại',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'market-old-article-'));mkdirSync(join(dir,'data'));
 const init=spawnSync(process.execPath,['--input-type=module','-e',`await import(${JSON.stringify(new URL('../lib/db.mjs',import.meta.url).href)})`],{cwd:dir,encoding:'utf8'});
 assert.equal(init.status,0,init.stderr);
 const db=new DatabaseSync(join(dir,'data','market-news.sqlite'));
 db.exec(`INSERT INTO sources(id,name,url,kind,article_date_url,article_published_at) VALUES(1,'Nguồn','https://example.com/old','article','https://example.com/old','2000-01-01T00:00:00.000Z');
 INSERT INTO jobs(id,source_id,status,created_at) VALUES(1,1,'queued','2026-01-01');`);
 const worker=spawn(process.execPath,[resolve('worker.mjs')],{cwd:dir,stdio:'ignore',env:{...process.env,OLLAMA_URL:'http://127.0.0.1:1',QDRANT_URL:'http://127.0.0.1:1',OLLAMA_MODEL:'test'}});
 try{
  let job;for(let i=0;i<300;i++){job=db.prepare('SELECT * FROM jobs WHERE id=1').get();if(job.status==='completed'||job.status==='error')break;await delay(100);}
  assert.equal(job.status,'completed');assert.equal(job.skip_reason,'old');assert.equal(job.new_count,0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM articles').get().n,0);
 }finally{worker.kill();db.close();await new Promise(done=>{if(worker.exitCode!==null)done();else worker.once('exit',done);});rmSync(dir,{recursive:true,force:true});}
});
