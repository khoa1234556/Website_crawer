import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join,resolve,dirname } from 'node:path';
import { spawn,spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';

test('worker phục hồi tác vụ xóa sau Qdrant lỗi và giữ tài liệu, nguồn',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'market-cleanup-'));let fail=true;const deleted=[];
 const server=createServer(async(req,res)=>{
  res.setHeader('content-type','application/json');
  if(req.url==='/collections' && req.method==='GET')return res.end(JSON.stringify({result:{collections:[{name:'articles_0123456789abcdef'},{name:'articles_abcdef0123456789'},{name:'documents_0123456789abcdef'}]}}));
  if(req.url.includes('/points/delete')){if(fail && req.url.includes('articles_abcdef')){res.statusCode=503;return res.end('{}');}deleted.push(req.url);return res.end('{}');}
  res.statusCode=404;res.end('{}');
 });
 await new Promise(done=>server.listen(0,'127.0.0.1',done));const endpoint=`http://127.0.0.1:${server.address().port}`;
 const env={...process.env,MARKET_DATA_DIR:dir,OLLAMA_URL:'http://127.0.0.1:1',QDRANT_URL:endpoint,OLLAMA_MODEL:'test'};
 const init=spawnSync(process.execPath,['--input-type=module','-e',`await import(${JSON.stringify(new URL('../lib/db.mjs',import.meta.url).href)})`],{env,encoding:'utf8'});assert.equal(init.status,0,init.stderr);
 const db=new DatabaseSync(join(dir,'market-news.sqlite'));db.exec(`PRAGMA busy_timeout=10000;
 INSERT INTO sources(id,name,url,kind,paused) VALUES(1,'A','https://example.com/feed','rss',1);
 INSERT INTO articles(id,url,title,content,content_hash,first_seen_at) VALUES(1,'https://example.com/a','Bài','Nội dung','hash','2026-01-01');
 INSERT INTO article_sources VALUES(1,1,NULL);
 INSERT INTO documents(id,filename,storage_name,file_hash,file_type,file_size,uploaded_at,status) VALUES('doc','a.pdf','a.pdf','file','pdf',1,'2026-01-01','indexed');
 INSERT INTO cleanup_jobs(id,kind,created_at) VALUES(1,'all','2026-01-01');`);
 let worker;
 function start(){return spawn(process.execPath,[resolve('worker.mjs')],{env,stdio:'ignore'});}
 async function stop(){if(!worker)return;worker.kill();await new Promise(done=>worker.exitCode!==null?done():worker.once('exit',done));worker=null;}
 try{
  worker=start();let job;
  for(let i=0;i<300;i++){job=db.prepare('SELECT * FROM cleanup_jobs WHERE id=1').get();if(job.status==='retry')break;await delay(100);}
  assert.equal(job.status,'retry');assert.equal(db.prepare('SELECT count(*) AS n FROM articles').get().n,1);
  await stop();fail=false;db.prepare("UPDATE cleanup_jobs SET next_attempt_at='2000-01-01' WHERE id=1").run();worker=start();
  for(let i=0;i<300;i++){job=db.prepare('SELECT * FROM cleanup_jobs WHERE id=1').get();if(job.status==='completed')break;await delay(100);}
  assert.equal(job.status,'completed');assert.equal(job.deleted,1);assert.equal(db.prepare('SELECT count(*) AS n FROM articles').get().n,0);assert.equal(db.prepare('SELECT count(*) AS n FROM sources').get().n,1);assert.equal(db.prepare('SELECT count(*) AS n FROM documents').get().n,1);assert.deepEqual(deleted,['/collections/articles_0123456789abcdef/points/delete?wait=true','/collections/articles_0123456789abcdef/points/delete?wait=true','/collections/articles_abcdef0123456789/points/delete?wait=true']);
 }finally{await stop();db.close();await new Promise(done=>server.close(done));if(dirname(resolve(dir))!==resolve(tmpdir()))throw new Error('Đường dẫn test không an toàn');rmSync(dir,{recursive:true,force:true});}
});
