import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { saveFixture } from '../lib/fixture.mjs';
import { enrichArticles } from '../lib/enrich.mjs';
import { readJobItems } from '../lib/job-progress.mjs';

function setup(){
 const db=new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE articles(id INTEGER PRIMARY KEY,url TEXT UNIQUE,title TEXT,content TEXT,content_hash TEXT,published_at TEXT,first_seen_at TEXT,indexed_at TEXT,index_status TEXT DEFAULT 'pending',content_kind TEXT,last_seen_at TEXT);
 CREATE TABLE article_sources(article_id INTEGER,source_id INTEGER,external_id TEXT,PRIMARY KEY(article_id,source_id));
 CREATE TABLE sources(id INTEGER PRIMARY KEY,retry_after_at TEXT,enrich_cursor INTEGER DEFAULT 0);
 CREATE TABLE jobs(id INTEGER PRIMARY KEY,discovered INTEGER DEFAULT 0,updated_count INTEGER DEFAULT 0,has_url_snapshot INTEGER DEFAULT 0);
 CREATE TABLE rss_job_items(id INTEGER PRIMARY KEY,job_id INTEGER,source_id INTEGER,url TEXT,status TEXT,first_attempted INTEGER DEFAULT 0,error TEXT,next_attempt_at TEXT,UNIQUE(job_id,url));
 INSERT INTO sources(id,retry_after_at) VALUES(1,NULL);INSERT INTO jobs(id) VALUES(1);`);
 return db;
}
test('lấy toàn văn bài RSS, giữ URL và ngày đăng, không ghi đè bằng tóm tắt khi đọc lại feed',async()=>{
 const db=setup();
 const summary={url:'https://example.com/news/1',title:'Tiêu đề',content:'Tóm tắt',publishedAt:'2026-01-01',externalId:'abc',contentKind:'summary'};
 try {
  saveFixture(db,1,[summary]);
  const job={id:1,source_id:1,kind:'rss',url:'https://example.com/rss',target_article_id:null};
  const result=await enrichArticles(db,job,{fetchPage:async url=>({url,body:'fixture'}),extract:()=>({title:'Toàn văn',content:'Nội dung đầy đủ của bài.',publishedAt:null})});
  assert.equal(result.updated,1);assert.equal(result.errors.length,0);
  const row=db.prepare('SELECT * FROM articles').get();assert.equal(row.url,summary.url);assert.equal(row.published_at,summary.publishedAt);assert.equal(row.content_kind,'full');assert.equal(row.index_status,'pending');
  assert.equal(saveFixture(db,1,[summary]).updated,0);assert.equal(db.prepare('SELECT content FROM articles').get().content,'Nội dung đầy đủ của bài.');
 } finally {db.close();}
});
test('giữ bài khi nguồn từ chối và ghi lỗi',async()=>{
 const db=setup();
 try {
  saveFixture(db,1,[{url:'https://example.com/a',title:'Bài',content:'Tóm tắt',publishedAt:null,externalId:'1',contentKind:'summary'}]);
  const result=await enrichArticles(db,{id:1,source_id:1,kind:'rss',url:'https://example.com/rss',target_article_id:1},{fetchPage:async()=>{throw new Error('robots.txt không cho phép');}});
  assert.match(result.errors[0],/robots/);assert.equal(db.prepare('SELECT content_kind FROM articles').get().content_kind,'summary');
 } finally {db.close();}
});
test('lượt toàn văn kế tiếp tiếp tục sau bài lỗi thay vì mắc ở cùng một URL',async()=>{
 const db=setup();
 try {
  const articles=[1,2,3].map(n=>({url:`https://example.com/${n}`,title:`Bài ${n}`,content:'Tóm tắt',publishedAt:null,externalId:String(n),contentKind:'summary'}));
  saveFixture(db,1,articles);
  const job={id:1,source_id:1,kind:'rss',url:'https://example.com/rss',target_article_id:null};
  const options={limit:1,fetchPage:async url=>{if(url.endsWith('/1'))throw new Error('Bị chặn');return {url,body:'ok'};},extract:()=>({title:'Bài',content:'Nội dung đầy đủ.',publishedAt:null})};
  assert.equal((await enrichArticles(db,job,options)).errors.length,1);
  assert.equal((await enrichArticles(db,job,options)).updated,1);
  assert.equal((await enrichArticles(db,job,options)).updated,1);
  assert.equal(db.prepare("SELECT count(*) AS n FROM articles WHERE content_kind='full'").get().n,2);
 } finally {db.close();}
});
test('từ chối URL khác host và tôn trọng Retry-After',async()=>{
 const db=setup();
 try {
  const make=(url,n)=>({url,title:`Bài ${n}`,content:'Tóm tắt',publishedAt:null,externalId:String(n),contentKind:'summary'});
  saveFixture(db,1,[make('https://other.example/a',1),make('https://example.com/b',2)]);
  const job={id:1,source_id:1,kind:'rss',url:'https://example.com/rss',target_article_id:null};
  const requested=[];
  const result=await enrichArticles(db,job,{fetchPage:async url=>{requested.push(url);const error=new Error('HTTP 429');error.retryAfterAt='2026-12-22T00:00:00.000Z';throw error;}});
  assert.deepEqual(requested,['https://example.com/b']);assert.equal(result.errors.length,2);
  const source=db.prepare('SELECT retry_after_at,enrich_cursor FROM sources WHERE id=1').get();
  assert.equal(source.retry_after_at,'2026-12-22T00:00:00.000Z');assert.equal(source.enrich_cursor,1);
 } finally {db.close();}
});
test('lượt lấy toàn văn ghi trạng thái từng URL và tiếp tục mục còn chờ sau gián đoạn',async()=>{
 const db=setup();try{
  const articles=[1,2].map(n=>({url:`https://example.com/${n}`,title:`Bài ${n}`,content:'Tóm tắt',publishedAt:null,externalId:String(n),contentKind:'summary'}));saveFixture(db,1,articles);
  const job={id:1,source_id:1,kind:'rss',url:'https://example.com/rss',target_article_id:null};
  const failed=await enrichArticles(db,job,{fetchPage:async()=>{const error=new Error('HTTP 429');error.retryAfterAt='2027-01-01T00:00:00Z';throw error;}});
  assert.equal(failed.errors.length,1);let progress=readJobItems(db,{id:1,source_kind:'rss',job_type:'enrich',has_url_snapshot:1});assert.equal(progress.total,2);assert.equal(progress.failed,1);assert.equal(progress.pending,1);assert.equal(progress.attempted,1);
  const resumed=await enrichArticles(db,{...job,has_url_snapshot:1},{fetchPage:async url=>({url,body:'ok'}),extract:()=>({title:'Bài',content:'Toàn văn',publishedAt:null})});
  assert.equal(resumed.errors.length,1);progress=readJobItems(db,{id:1,source_kind:'rss',job_type:'enrich',has_url_snapshot:1});assert.equal(progress.done,1);assert.equal(progress.failed,1);assert.equal(progress.attempted,2);
 }finally{db.close();}
});
