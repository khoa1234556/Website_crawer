import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { searchUnified } from '../lib/document-search.mjs';
const ID='00000000-0000-4000-8000-000000000001';
function setup(){
 const db=new DatabaseSync(':memory:');db.exec(`
 CREATE TABLE articles(id INTEGER PRIMARY KEY,title TEXT,url TEXT,published_at TEXT,first_seen_at TEXT,content TEXT,content_kind TEXT,index_status TEXT);
 CREATE TABLE sources(id INTEGER PRIMARY KEY,name TEXT);CREATE TABLE article_sources(article_id INTEGER,source_id INTEGER);CREATE TABLE settings(key TEXT,value TEXT);
 CREATE TABLE documents(id TEXT PRIMARY KEY,filename TEXT,file_type TEXT,uploaded_at TEXT,status TEXT,index_model TEXT,content_hash TEXT,deleted_at TEXT);
 CREATE TABLE document_segments(document_id TEXT,segment_index INTEGER,text TEXT,location TEXT);
 INSERT INTO sources VALUES(1,'Nguồn A');INSERT INTO articles VALUES(1,'Bài báo','https://example.com/a','2026-01-01','2026-01-02','Tin thị trường','full','indexed');INSERT INTO article_sources VALUES(1,1);INSERT INTO settings VALUES('embedding_model','model');
 INSERT INTO documents VALUES('${ID}','Bao cao.pdf','pdf','2026-02-01','indexed','model','hash',NULL);INSERT INTO document_segments VALUES('${ID}',0,'Nội dung tài liệu','Trang 2');`);return db;
}
test('tìm chung hai loại với một embedding, gộp và giữ vị trí trang',async()=>{
 const db=setup();let count=0;
 const client={model:'model',embedQuery:async()=>{count++;return [1,0];},search:async(_q,_l,_ids,vector)=>{assert.deepEqual(vector,[1,0]);return [{score:0.7,payload:{articleId:1,text:'Tin thị trường'}}];},searchDocuments:async(_q,_l,_ids,vector)=>{assert.deepEqual(vector,[1,0]);return [{score:0.9,payload:{documentId:ID,contentHash:'hash',location:'Trang 2',text:'Nội dung tài liệu'}}];}};
 try {
  const result=await searchUnified(db,client,{query:'thị trường'});assert.equal(count,1);assert.equal(result.results.length,2);assert.equal(result.results[0].entityType,'document');assert.equal(result.results[0].location,'Trang 2');
  const filtered=await searchUnified(db,client,{query:'thị trường',sourceId:1});assert.equal(filtered.results.length,1);assert.equal(filtered.results[0].entityType,'article');
  const docs=await searchUnified(db,client,{query:'',kind:'documents',documentFrom:'2026-02-01'});assert.equal(docs.total,1);
  db.prepare("UPDATE documents SET deleted_at='2026-02-02'").run();assert.equal((await searchUnified(db,client,{query:'',kind:'documents'})).total,0);
 }finally{db.close();}
});
test('lọc tài liệu theo chủ thể trong tên hoặc nội dung trước khi tìm vector',async()=>{
 const db=setup();try{
  db.prepare('UPDATE document_segments SET text=? WHERE document_id=?').run('SpaceX phóng tàu',ID);
  const client={model:'model',embedQuery:async()=>[1,0],search:async()=>[],searchDocuments:async(_q,_limit,ids)=>{assert.deepEqual(ids,[ID]);return [{score:0.8,payload:{documentId:ID,contentHash:'hash',text:'SpaceX phóng tàu',location:'Trang 2'}}];}};
  assert.equal((await searchUnified(db,client,{query:'thông tin SpaceX',kind:'documents',entityTerm:'spacex'})).results.length,1);
  assert.equal((await searchUnified(db,client,{query:'thông tin SpaceX',kind:'documents',entityTerm:'khongco'})).results.length,0);
 }finally{db.close();}
});

test('phan trang du lieu bai viet va tai lieu theo ngay moi nhat',async()=>{
 const db=setup(),client={model:'model'};
 try{
  const article=db.prepare('INSERT INTO articles VALUES(?,?,?,?,?,?,?,?)');
  const doc=db.prepare('INSERT INTO documents VALUES(?,?,?,?,?,?,?,?)');
  for(let i=0;i<45;i++){
   const date=new Date(Date.UTC(2026,2,1,0,i)).toISOString();
   if(i%2===0)article.run(i+2,`Article ${i}`,`https://example.com/${i}`,null,date,'text','full','pending');
   else doc.run(`00000000-0000-4000-8000-${String(i+100).padStart(12,'0')}`,`Doc ${i}`,'pdf',date,'queued',null,null,null);
  }
  const first=await searchUnified(db,client,{query:'',page:1});
  const second=await searchUnified(db,client,{query:'',page:2});
  const third=await searchUnified(db,client,{query:'',page:3});
  assert.equal(first.total,47);assert.deepEqual([first.results.length,second.results.length,third.results.length],[20,20,7]);
  const all=[...first.results,...second.results,...third.results];
  assert.equal(new Set(all.map(row=>`${row.entityType}:${row.id}`)).size,47);
  assert.deepEqual(all.map(row=>row.first_seen_at),all.map(row=>row.first_seen_at).sort().reverse());
  await assert.rejects(searchUnified(db,client,{page:0}),/Trang/);
 }finally{db.close();}
});

test('sắp xếp kết quả lọc trước khi phân trang',async()=>{
 const db=setup(),client={model:'model'};
 try{
  const insert=db.prepare('INSERT INTO articles VALUES(?,?,?,?,?,?,?,?)');
  for(let i=0;i<45;i++)insert.run(i+2,`Bài ${String(45-i).padStart(2,'0')}`,`https://example.com/${i}`,i===0?null:'2026-01-01',`2026-03-${String(1+Math.floor(i/24)).padStart(2,'0')}T${String(i%24).padStart(2,'0')}:00:00Z`,'text','full','pending');
  const input={query:'',kind:'articles',sort:{column:'title',direction:'asc'}};
  const first=await searchUnified(db,client,{...input,page:1});
  const second=await searchUnified(db,client,{...input,page:2});
  const third=await searchUnified(db,client,{...input,page:3});
  const titles=[...first.results,...second.results,...third.results].map(item=>item.title);
  assert.equal(titles.length,46);
  assert.deepEqual(titles,[...titles].sort(new Intl.Collator('vi',{sensitivity:'base',numeric:true}).compare));
  await assert.rejects(searchUnified(db,client,{...input,sort:{column:'unknown',direction:'asc'}}),/sắp xếp/);
 }finally{db.close();}
});

