import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, createWriteStream, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { finished } from 'node:stream/promises';
import PDFDocument from 'pdfkit';

test('tải PDF → worker → vector → tìm kiếm → xóa trong môi trường riêng',async()=>{
 const root=resolve(tmpdir()),dir=mkdtempSync(join(root,'market-document-integration-'));if(dirname(resolve(dir))!==root)throw new Error('Thư mục tạm không hợp lệ.');
 process.env.MARKET_DATA_DIR=dir;
 const collections=new Map();
 const server=createServer(async(req,res)=>{
  const chunks=[];for await(const chunk of req)chunks.push(chunk);const body=chunks.length?JSON.parse(Buffer.concat(chunks).toString()):{};
  res.setHeader('content-type','application/json');
  if(req.url==='/api/embed')return res.end(JSON.stringify({embeddings:body.input.map(()=>[0.2,0.8])}));
  const match=req.url.match(/^\/collections\/([^/?]+)(.*)/);if(!match){res.statusCode=404;return res.end('{}');}
  const [,name,suffix]=match;const entry=collections.get(name);
  if(req.method==='GET'){if(!entry){res.statusCode=404;return res.end('{}');}return res.end(JSON.stringify({result:{config:{params:{vectors:entry.config}}}}));}
  if(req.method==='PUT' && !suffix){collections.set(name,{config:body.vectors,points:[]});return res.end('{}');}
  if(suffix.startsWith('/points/delete')){const id=body.filter.must[0].match.value;entry.points=entry.points.filter(point=>point.payload.documentId!==id);return res.end('{}');}
  if(req.method==='PUT' && suffix.startsWith('/points')){entry.points.push(...body.points);return res.end('{}');}
  if(suffix==='/points/query')return res.end(JSON.stringify({result:{points:entry.points.filter(point=>body.filter.must[0].match.any.includes(point.payload.documentId)).map(point=>({...point,score:0.9}))}}));
  res.statusCode=404;res.end('{}');
 });
 await new Promise(resolveListen=>server.listen(0,'127.0.0.1',resolveListen));
 const url=`http://127.0.0.1:${server.address().port}`;
 const {db}=await import('../lib/db.mjs'),{receiveUpload}=await import('../lib/upload.mjs'),{createVectorClient}=await import('../lib/vector.mjs'),{searchUnified}=await import('../lib/document-search.mjs'),{answerQuestion}=await import('../lib/chat.mjs');
 const worker=spawn(process.execPath,[resolve('worker.mjs')],{cwd:process.cwd(),windowsHide:true,stdio:'ignore',env:{...process.env,MARKET_DATA_DIR:dir,OLLAMA_URL:url,QDRANT_URL:url,OLLAMA_MODEL:'fixture'}});
 try{
  const file=join(dir,'fixture.pdf'),pdf=new PDFDocument(),out=createWriteStream(file);pdf.pipe(out);pdf.text('Coffee supply falls and market prices increase. '.repeat(5));pdf.end();await finished(out);
  const form=new FormData();form.append('file',new File([readFileSync(file)],'fixture.pdf'));
  const uploaded=await receiveUpload(new Request('http://localhost/api/documents',{method:'POST',body:form,duplex:'half'}),db);
  let doc;
  for(let i=0;i<300;i++){doc=db.prepare('SELECT status,error FROM documents WHERE id=?').get(uploaded.id);if(doc?.status==='indexed'||doc?.status==='error')break;await delay(100);}
  assert.equal(doc.status,'indexed',doc.error);
  const client=createVectorClient({ollamaUrl:url,qdrantUrl:url,model:'fixture'});
  const results=await searchUnified(db,client,{query:'coffee',kind:'documents'});assert.equal(results.results.length,1);assert.equal(results.results[0].location,'Trang 1');
  const answer=await answerQuestion({db,vectorClient:client,input:{question:'coffee',model:'local-test',kind:'documents'},fetchModels:async()=>['local-test'],request:async()=>({message:{content:'Thông tin [1].'}})});
  assert.equal(answer.sources[0].id,uploaded.id);assert.equal(answer.sources[0].location,'Trang 1');assert.equal(answer.sources[0].url,`/documents/${uploaded.id}`);
  const scoped=await answerQuestion({db,vectorClient:client,input:{question:'Tóm tắt',model:'local-test',documentId:uploaded.id},fetchModels:async()=>['local-test'],request:async()=>({message:{content:'Tóm tắt [1].'}})});
  assert.equal(scoped.sources[0].id,uploaded.id);
  db.prepare("UPDATE documents SET status='deleting',deleted_at=? WHERE id=?").run(new Date().toISOString(),uploaded.id);
  for(let i=0;i<300;i++){if(!db.prepare('SELECT id FROM documents WHERE id=?').get(uploaded.id))break;await delay(100);}
  assert.equal(db.prepare('SELECT id FROM documents WHERE id=?').get(uploaded.id),undefined);
  assert.equal((await client.searchDocuments('coffee',100,[uploaded.id])).length,0);
 }finally{
  worker.kill();await new Promise(resolveExit=>{if(worker.exitCode!==null)resolveExit();else worker.once('exit',resolveExit);});
  db.close();await new Promise(resolveClose=>server.close(resolveClose));delete process.env.MARKET_DATA_DIR;rmSync(dir,{recursive:true,force:true});
 }
});
