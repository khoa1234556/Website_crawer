import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_CHAT_PROMPT, getChatPrompt, saveChatPrompt, resetChatPrompt } from '../lib/chat-prompt.mjs';
import { answerQuestion, defaultChatModel } from '../lib/chat.mjs';

test('lưu lời dặn, đọc lại và khôi phục mặc định',()=>{
 const db=new DatabaseSync(':memory:'); db.exec('CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)');
 try {
  assert.equal(getChatPrompt(db),DEFAULT_CHAT_PROMPT);
  assert.equal(saveChatPrompt(db,'  Trả lời ngắn bằng tiếng Việt.  '),'Trả lời ngắn bằng tiếng Việt.');
  assert.equal(getChatPrompt(db),'Trả lời ngắn bằng tiếng Việt.');
  assert.throws(()=>saveChatPrompt(db,'  '),/không được để trống/);
  assert.throws(()=>saveChatPrompt(db,'x'.repeat(4001)),/4000/);
  assert.equal(getChatPrompt(db),'Trả lời ngắn bằng tiếng Việt.');
  assert.equal(resetChatPrompt(db),DEFAULT_CHAT_PROMPT); assert.equal(getChatPrompt(db),DEFAULT_CHAT_PROMPT);
 } finally {db.close();}
});
test('model chat mặc định được lưu riêng trong SQLite',()=>{
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)');
 try{db.prepare("INSERT INTO settings VALUES('chat_default_model','model-local')").run();assert.equal(defaultChatModel(db),'model-local');}
 finally{db.close();}
});
test('model nhận lời dặn đã lưu cùng quy tắc về nguồn',async()=>{
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)');
 try {
  saveChatPrompt(db,'Chỉ trả lời bằng tiếng Việt trong hai câu.');
  let system='';
  await answerQuestion({db,vectorClient:{},input:{question:'Tóm tắt',model:'test'},fetchModels:async()=>['test'],search:async()=>({results:[{id:1,title:'Tin',url:'https://example.com',published_at:null,sources:'Nguồn',content_kind:'summary',text:'Tin mẫu'}]}),request:async(_url,options)=>{system=JSON.parse(options.body).messages[0].content;return {message:{content:'Tin mẫu [1].'}};}});
  assert.match(system,/Chỉ trả lời bằng tiếng Việt trong hai câu/);
  assert.match(system,/Không bịa số liệu hay nguồn/);
 } finally {db.close();}
});
