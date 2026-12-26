import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { searchArticles, SearchInputError } from '../lib/search.mjs';

function setup() {
 const db=new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE sources(id INTEGER PRIMARY KEY,name TEXT);
 CREATE TABLE articles(id INTEGER PRIMARY KEY,title TEXT,url TEXT,published_at TEXT,first_seen_at TEXT,content TEXT,content_kind TEXT,index_status TEXT);
 CREATE TABLE article_sources(article_id INTEGER,source_id INTEGER);
 CREATE TABLE settings(key TEXT,value TEXT);
 INSERT INTO sources VALUES(1,'Nguồn A'),(2,'Nguồn B');
 INSERT INTO articles VALUES(1,'Cà phê','https://example.com/1','2026-01-15T00:00:00.000Z','2026-02-01','Cà phê tăng','full','indexed'),(2,'Gạo','https://example.com/2','2026-02-15T00:00:00.000Z','2026-02-02','Gạo tăng','summary','indexed'),(3,'Chờ','https://example.com/3',NULL,'2026-02-03','Bài chờ','full','pending');
 INSERT INTO article_sources VALUES(1,1),(2,2),(3,1);
 INSERT INTO settings VALUES('embedding_model','test');`);
 return db;
}
test('lọc bài trong SQLite theo nguồn, ngày đăng, trạng thái',async()=>{
 const db=setup();
 try {
  const client={model:'test',search:()=>{throw Error('Không gọi dịch vụ khi chỉ lọc');}};
  const byDate=await searchArticles(db,client,{sourceId:1,from:'2026-01-01',to:'2026-01-31'});
  assert.equal(byDate.total,1);assert.equal(byDate.results[0].id,1);assert.equal(byDate.results[0].sources,'Nguồn A');
  const pending=await searchArticles(db,client,{indexStatus:'pending'});
  assert.equal(pending.total,1);assert.equal(pending.results[0].id,3);
  db.prepare("UPDATE articles SET published_at='2026-01-14T18:00:00.000Z' WHERE id=1").run();
  const local=await searchArticles(db,client,{sourceId:1,from:'2026-01-15',to:'2026-01-15',dateOffsetMinutes:420});
  assert.equal(local.total,1);assert.equal(local.results[0].id,1);
  assert.equal((await searchArticles(db,client,{from:'2026-02-30'}).catch(e=>e)) instanceof SearchInputError,true);
  await assert.rejects(searchArticles(db,client,{from:'2026-02-01',to:'2026-01-01'}),SearchInputError);
 } finally { db.close(); }
});
test('tìm AI lọc trước trong Qdrant, gộp đoạn và loại kết quả không thuộc bộ lọc',async()=>{
 const db=setup();
 try {
  let ids;
  const client={model:'test',search:async(_query,_limit,articleIds)=>{ids=articleIds;return [
   {payload:{articleId:1,text:'Đoạn phù hợp nhất'},score:0.9},
   {payload:{articleId:1,text:'Đoạn khác'},score:0.8},
   {payload:{articleId:2,text:'Sai nguồn'},score:0.7},
   {payload:{articleId:3,text:'Chưa lập chỉ mục'},score:0.6},
  ];}};
  const result=await searchArticles(db,client,{query:'nguồn cung giảm',sourceId:1});
  assert.deepEqual(ids,[1]);assert.equal(result.results.length,1);assert.equal(result.results[0].text,'Đoạn phù hợp nhất');
  assert.equal(result.results[0].content,'Cà phê tăng');assert.equal(result.results[0].url,'https://example.com/1');
  await assert.rejects(searchArticles(db,client,{query:'cà phê',indexStatus:'pending'}),SearchInputError);
  assert.deepEqual((await searchArticles(db,client,{query:'cà phê',sourceId:99})).results,[]);
 } finally { db.close(); }
});
test('tên riêng trong câu hỏi giới hạn bài được tìm và vẫn tôn trọng nguồn',async()=>{
 const db=setup();try{
  db.prepare("UPDATE articles SET title='SpaceX phóng tàu',content='Tin về SpaceX' WHERE id=2").run();
  let ids;const client={model:'test',search:async(_q,_limit,eligible)=>{ids=eligible;return [{payload:{articleId:2,text:'SpaceX phóng tàu'},score:0.8}];}};
  const result=await searchArticles(db,client,{query:'thông tin spaceX',entityTerm:'spacex'});
  assert.deepEqual(ids,[2]);assert.equal(result.results[0].id,2);
  assert.equal((await searchArticles(db,client,{query:'spacex',entityTerm:'spacex',sourceId:1})).results.length,0);
  await assert.rejects(searchArticles(db,client,{query:'x',entityTerm:'%'}),SearchInputError);
 }finally{db.close();}
});
