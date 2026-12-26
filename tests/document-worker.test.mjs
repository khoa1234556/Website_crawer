import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { processOneDocument, recoverDocuments } from '../lib/document-worker.mjs';

const ID='00000000-0000-4000-8000-000000000001';
function setup(){
 const db=new DatabaseSync(':memory:');db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE documents(id TEXT PRIMARY KEY,filename TEXT,storage_name TEXT,uploaded_at TEXT,status TEXT,error TEXT,warnings TEXT,content_hash TEXT,indexed_at TEXT,index_model TEXT,retry_at TEXT,deleted_at TEXT);
 CREATE TABLE document_segments(document_id TEXT REFERENCES documents(id) ON DELETE CASCADE,segment_index INTEGER,text TEXT,location TEXT,PRIMARY KEY(document_id,segment_index));
 CREATE TABLE document_collections(document_id TEXT REFERENCES documents(id) ON DELETE CASCADE,collection TEXT,PRIMARY KEY(document_id,collection));
 CREATE TABLE document_jobs(id INTEGER PRIMARY KEY,document_id TEXT REFERENCES documents(id) ON DELETE CASCADE,status TEXT,error TEXT,finished_at TEXT);
 INSERT INTO documents(id,filename,storage_name,uploaded_at,status) VALUES('${ID}','a.pdf','${ID}.pdf','2026-01-01','queued');
 INSERT INTO document_jobs(document_id,status) VALUES('${ID}','queued');`);return db;
}
test('worker giữ nội dung khi dịch vụ lỗi và thử lại lập chỉ mục',async()=>{
 const db=setup();let fail=true,received;
 const vector={model:'m',documentCollection:'documents_1234567890abcdef',indexDocument:async(doc,segments)=>{received={doc,segments};if(fail)throw Error('Ollama offline');},deleteDocument:async()=>{}};
 try {
  await processOneDocument(db,vector,{extract:async()=>({segments:[{location:'Trang 1',text:'Nội dung'}],warnings:[]})});
  assert.equal(db.prepare('SELECT status FROM documents').get().status,'pending_index');
  await processOneDocument(db,vector);const waiting=db.prepare('SELECT status,error FROM documents').get();assert.equal(waiting.status,'pending_index');assert.match(waiting.error,/offline/);
  assert.equal(db.prepare('SELECT text FROM document_segments').get().text,'Nội dung');
  db.prepare('UPDATE documents SET retry_at=NULL').run();fail=false;await processOneDocument(db,vector);
  assert.equal(db.prepare('SELECT status FROM documents').get().status,'indexed');assert.equal(received.segments[0].location,'Trang 1');
 }finally{db.close();}
});
test('phục hồi tác vụ và xóa vector trước khi xóa dữ liệu',async()=>{
 const db=setup();const deleted=[];let removed=false;
 try {
  db.prepare("UPDATE documents SET status='extracting'").run();recoverDocuments(db);assert.equal(db.prepare('SELECT status FROM documents').get().status,'queued');
  db.prepare("INSERT INTO document_collections VALUES (?,?)").run(ID,'documents_1234567890abcdef');
  db.prepare("UPDATE documents SET status='deleting',deleted_at='2026-01-01'").run();
  const vector={deleteDocument:async(id,collection)=>deleted.push([id,collection])};
  await processOneDocument(db,vector,{removeFile:async()=>{assert.equal(deleted.length,1);removed=true;}});
  assert.equal(removed,true);assert.equal(db.prepare('SELECT count(*) AS n FROM documents').get().n,0);
 }finally{db.close();}
});
