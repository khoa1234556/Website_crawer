import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createVectorClient } from '../lib/vector.mjs';

test('vector tài liệu giữ vị trí, thay bản cũ và xóa theo documentId',async()=>{
 const collections=new Map();
 const server=createServer(async(req,res)=>{
  const buffers=[];for await(const chunk of req)buffers.push(chunk);const body=buffers.length?JSON.parse(Buffer.concat(buffers).toString()):{};
  res.setHeader('content-type','application/json');
  if(req.url==='/api/embed')return res.end(JSON.stringify({embeddings:body.input.map(()=>[0.2,0.8])}));
  const match=req.url.match(/^\/collections\/([^/?]+)(.*)/);if(!match){res.statusCode=404;return res.end('{}');}
  const [,name,suffix]=match;let entry=collections.get(name);
  if(req.method==='GET'){if(!entry){res.statusCode=404;return res.end('{}');}return res.end(JSON.stringify({result:{config:{params:{vectors:entry.config}}}}));}
  if(req.method==='PUT' && !suffix){collections.set(name,{config:body.vectors,points:[]});return res.end('{}');}
  if(suffix.startsWith('/points/delete')){const id=body.filter.must[0].match.value;entry.points=entry.points.filter(point=>point.payload.documentId!==id);return res.end('{}');}
  if(req.method==='PUT' && suffix.startsWith('/points')){entry.points.push(...body.points);return res.end('{}');}
  if(suffix==='/points/query')return res.end(JSON.stringify({result:{points:entry.points.filter(point=>body.filter.must[0].match.any.includes(point.payload.documentId)).map(point=>({...point,score:0.9}))}}));
  res.statusCode=404;res.end('{}');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const url=`http://127.0.0.1:${server.address().port}`,client=createVectorClient({ollamaUrl:url,qdrantUrl:url,model:'fixture'});
  const doc={id:'00000000-0000-4000-8000-000000000001',filename:'test.pdf',content_hash:'one'};
  await client.indexDocument(doc,[{text:'Trang đầu',location:'Trang 1'},{text:'Trang hai',location:'Trang 2'}]);
  assert.notEqual(client.documentCollection,client.collection);
  let points=await client.searchDocuments('trang',100,[doc.id]);assert.equal(points.length,2);assert.equal(points[1].payload.location,'Trang 2');
  await client.indexDocument({...doc,content_hash:'two'},[{text:'Bản mới',location:'Trang 1'}]);
  points=await client.searchDocuments('trang',100,[doc.id]);assert.equal(points.length,1);assert.equal(points[0].payload.contentHash,'two');
  await client.deleteDocument(doc.id);assert.equal((await client.searchDocuments('trang',100,[doc.id])).length,0);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
