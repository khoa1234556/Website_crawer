import test from 'node:test';
import assert from 'node:assert/strict';
import {loadChatHistory,saveChatHistory,updateChatHistory,removeChatHistory} from '../lib/chat-history.mjs';

test('lịch sử được lưu, mở lại, cập nhật và xóa riêng theo phạm vi',()=>{
 const values=new Map();const storage={getItem:key=>values.get(key) ?? null,setItem:(key,value)=>values.set(key,value)};
 const messages=[{role:'user',text:'Tin SpaceX?'},{role:'assistant',text:'Thông tin [1]',sources:[{number:1,title:'Tin'}]}];
 let conversations=updateChatHistory([],'one',messages,1);
 saveChatHistory(storage,'general',conversations);
 assert.deepEqual(loadChatHistory(storage,'general')[0].messages,messages);
 assert.deepEqual(loadChatHistory(storage,'article:1'),[]);
 conversations=updateChatHistory(conversations,'one',[...messages,{role:'user',text:'Còn gì nữa?'}],2);
 assert.equal(conversations.length,1);assert.equal(conversations[0].updatedAt,2);
 saveChatHistory(storage,'general',removeChatHistory(conversations,'one'));
 assert.deepEqual(loadChatHistory(storage,'general'),[]);
});
test('lịch sử giới hạn 50 cuộc và bỏ dữ liệu lưu sai cấu trúc',()=>{
 const storage={getItem:()=>'{invalid'};
 assert.deepEqual(loadChatHistory(storage,'general'),[]);
 let conversations=[];
 for(let i=0;i<51;i++)conversations=updateChatHistory(conversations,String(i),[{role:'user',text:`Câu ${i}`}],i);
 assert.equal(conversations.length,50);assert.equal(conversations.some(item=>item.id==='0'),false);
});
