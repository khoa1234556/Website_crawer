import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createVectorClient, chunks, collectionName } from '../lib/vector.mjs';

test('chia văn bản và tách collection theo model', () => {
  assert.deepEqual(chunks('một hai ba bốn', 7), ['một hai','ba bốn']);
  assert.ok(chunks('a'.repeat(20),7).every(x=>x.length<=7));
  assert.notEqual(collectionName('a'),collectionName('b'));
});
test('lập chỉ mục, thay phiên bản và tìm với dịch vụ giả lập', async () => {
  let collection = null, stored = [], embedFailure = false, lastFilter;
  const server=createServer(async (req,res)=>{
    const buffers=[]; for await (const buffer of req) buffers.push(buffer);
    const data=buffers.length?JSON.parse(Buffer.concat(buffers).toString()):{};
    res.setHeader('content-type','application/json');
    if(req.url==='/api/embed') {
      if(embedFailure){res.statusCode=503;res.end('{}');return;}
      res.end(JSON.stringify({embeddings:data.input.map(()=>[0.2,0.8])}));return;
    }
    if(req.method==='GET' && req.url.startsWith('/collections/')) {
      if(!collection){res.statusCode=404;res.end('{}');return;}
      res.end(JSON.stringify({result:{config:{params:{vectors:collection}}}}));return;
    }
    if(req.method==='PUT' && !req.url.includes('/points')) {collection=data.vectors;res.end('{}');return;}
    if(req.url.includes('/points/delete')) {stored=stored.filter(p=>p.payload.articleId!==data.filter.must[0].match.value);res.end('{}');return;}
    if(req.method==='PUT' && req.url.includes('/points')) {stored.push(...data.points);res.end('{}');return;}
    if(req.url.endsWith('/points/query')) {lastFilter=data.filter;res.end(JSON.stringify({result:{points:stored.map(p=>({...p,score:0.9}))}}));return;}
    res.statusCode=404;res.end('{}');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const url=`http://127.0.0.1:${server.address().port}`;
    const client=createVectorClient({ollamaUrl:url,qdrantUrl:url,model:'test'});
    const article={id:1,title:'Tin mới',url:'https://example.com/a',published_at:null,content:'Nội dung đầu tiên',content_hash:'one'};
    assert.equal(await client.index(article),1);
    assert.deepEqual(collection,{size:2,distance:'Cosine'});
    assert.equal((await client.search('truy vấn'))[0].payload.text,article.content);
    await client.search('truy vấn',100,[1]);
    assert.deepEqual(lastFilter,{must:[{key:'articleId',match:{any:[1]}}]});
    await client.index({...article,content:'Nội dung đã đổi',content_hash:'two'});
    assert.equal(stored.length,1); assert.equal(stored[0].payload.text,'Nội dung đã đổi');
    embedFailure=true;
    await assert.rejects(client.index(article),/HTTP 503/);
    assert.equal(stored[0].payload.text,'Nội dung đã đổi');
  } finally { await new Promise(resolve=>server.close(resolve)); }
});

test('lỗi kết nối cho biết dịch vụ nào không hoạt động', async()=>{
  const server=createServer(async(req,res)=>{
    const buffers=[];for await(const buffer of req)buffers.push(buffer);
    const data=JSON.parse(Buffer.concat(buffers).toString());
    res.setHeader('content-type','application/json');
    res.end(JSON.stringify({embeddings:data.input.map(()=>[0.2,0.8])}));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const live=`http://127.0.0.1:${server.address().port}`;
  const offline=createServer();await new Promise(resolve=>offline.listen(0,'127.0.0.1',resolve));
  const dead=`http://127.0.0.1:${offline.address().port}`;
  await new Promise(resolve=>offline.close(resolve));
  const article={id:1,title:'Test',url:'https://example.com',published_at:null,content:'text',content_hash:'hash'};
  try{
    await assert.rejects(createVectorClient({ollamaUrl:dead,qdrantUrl:live}).index(article),/Không kết nối được Ollama.*ECONNREFUSED/);
    await assert.rejects(createVectorClient({ollamaUrl:live,qdrantUrl:dead}).index(article),/Không kết nối được Qdrant.*docker compose up -d/);
  }finally{await new Promise(resolve=>server.close(resolve));}
});

test('lấy vector đoạn đầu của tất cả bài qua nhiều trang Qdrant',async()=>{
 const requests=[];
 const server=createServer(async(req,res)=>{
  res.setHeader('content-type','application/json');
  if(req.method==='GET')return res.end('{}');
  const chunks=[];for await(const chunk of req)chunks.push(chunk);const body=JSON.parse(Buffer.concat(chunks).toString());requests.push(body);
  const first=body.offset===undefined;
  res.end(JSON.stringify({result:{points:[{payload:{articleId:first?1:2,chunkIndex:0},vector:[1,0]}],next_page_offset:first?'next':null}}));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const url=`http://127.0.0.1:${server.address().port}`;
  const points=await createVectorClient({qdrantUrl:url}).articleVectors([1,2]);
  assert.deepEqual(points.map(point=>point.payload.articleId),[1,2]);assert.equal(requests[1].offset,'next');
  assert.deepEqual(requests[0].filter.must,[{key:'articleId',match:{any:[1,2]}},{key:'chunkIndex',match:{value:0}}]);
 }finally{await new Promise(resolve=>server.close(resolve));}
});

test('dọn vector bài trên các collection bài, không đụng tài liệu',async()=>{
 const deleted=[];const server=createServer(async(req,res)=>{
  res.setHeader('content-type','application/json');
  if(req.method==='GET')return res.end(JSON.stringify({result:{collections:[{name:'articles_0123456789abcdef'},{name:'articles_abcdef0123456789'},{name:'documents_0123456789abcdef'},{name:'other'}]}}));
  const parts=[];for await(const part of req)parts.push(part);deleted.push({url:req.url,body:JSON.parse(Buffer.concat(parts).toString())});res.end('{}');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{const client=createVectorClient({qdrantUrl:`http://127.0.0.1:${server.address().port}`});await client.deleteArticles([10,20]);assert.equal(deleted.length,2);assert.ok(deleted.every(item=>item.url.includes('/collections/articles_')));assert.deepEqual(deleted[0].body.filter.must[0].match.any,[10,20]);}
 finally{await new Promise(resolve=>server.close(resolve));}
});
