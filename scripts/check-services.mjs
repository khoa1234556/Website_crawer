// A disposable collection lets this check avoid touching application articles.
import { randomUUID } from 'node:crypto';
const ollama=(process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/,'');
const qdrant=(process.env.QDRANT_URL || 'http://127.0.0.1:6333').replace(/\/$/,'');
const model=process.env.OLLAMA_MODEL || 'qwen3-embedding:0.6b';
const collection=`market_test_${randomUUID().replaceAll('-','')}`;
async function request(url,method='GET',body) {
 const response=await fetch(url,{method,headers:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(120000)});
 if(!response.ok) throw new Error(`${url}: HTTP ${response.status} ${await response.text()}`);
 return response.json();
}
let created=false;
try {
 const result=await request(`${ollama}/api/embed`,'POST',{model,input:['Giá cà phê tăng do nguồn cung giảm.'],truncate:false});
 const vector=result.embeddings?.[0];
 if(!Array.isArray(vector)||!vector.length||!vector.every(Number.isFinite)) throw new Error('Embedding không hợp lệ.');
 await request(`${qdrant}/collections/${collection}`,'PUT',{vectors:{size:vector.length,distance:'Cosine'}});created=true;
 await request(`${qdrant}/collections/${collection}/points?wait=true`,'PUT',{points:[{id:randomUUID(),vector,payload:{articleId:1,text:'Bài kiểm thử'}}]});
 const search=await request(`${qdrant}/collections/${collection}/points/query`,'POST',{query:vector,limit:1,with_payload:true,filter:{must:[{key:'articleId',match:{any:[1]}}]}});
 if(search.result?.points?.[0]?.payload?.text!=='Bài kiểm thử') throw new Error('Qdrant không trả về điểm kiểm thử.');
 const excluded=await request(`${qdrant}/collections/${collection}/points/query`,'POST',{query:vector,limit:1,with_payload:true,filter:{must:[{key:'articleId',match:{any:[2]}}]}});
 if(excluded.result?.points?.length!==0) throw new Error('Bộ lọc Qdrant không loại bài ngoài bộ lọc.');
 console.log(`Ollama ${model}: ${vector.length} chiều; Qdrant tạo, lưu và tìm điểm thành công.`);
} finally {
 if(created) {await request(`${qdrant}/collections/${collection}`,'DELETE');console.log('Đã xóa collection kiểm thử.');}
}
