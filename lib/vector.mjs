import { createHash } from 'node:crypto';

export function chunks(text, limit = 1200) {
  const result = [];
  let current = '';
  for (const token of text.trim().split(/\s+/u)) {
    if (!token) continue;
    let rest = token;
    while (rest.length > limit) {
      if (current) { result.push(current); current = ''; }
      result.push(rest.slice(0, limit)); rest = rest.slice(limit);
    }
    if (current && current.length + 1 + rest.length > limit) { result.push(current); current = ''; }
    current += (current ? ' ' : '') + rest;
  }
  if (current) result.push(current);
  return result;
}
export function collectionName(model) { return `articles_${createHash('sha256').update(model).digest('hex').slice(0,16)}`; }
export function documentCollectionName(model) { return `documents_${createHash('sha256').update(model).digest('hex').slice(0,16)}`; }
function pointId(articleId, hash, index) {
  const hex = createHash('sha256').update(`${articleId}:${hash}:${index}`).digest('hex').slice(0,32).split('');
  hex[12] = '5'; hex[16] = '8';
  const value = hex.join('');
  return `${value.slice(0,8)}-${value.slice(8,12)}-${value.slice(12,16)}-${value.slice(16,20)}-${value.slice(20)}`;
}
async function serviceFetch(url, options, service) {
  try { return await fetch(url,options); }
  catch (error) {
    const endpoint=new URL(url).origin;
    const detail=error?.cause?.code ?? (error?.name==='TimeoutError'?'hết thời gian chờ':error?.message ?? 'lỗi kết nối');
    const guidance=service==='Qdrant'?'Kiểm tra Docker Desktop và chạy docker compose up -d.':'Kiểm tra Ollama đang chạy và OLLAMA_URL.';
    throw new Error(`Không kết nối được ${service} (${endpoint}, ${detail}). ${guidance}`,{cause:error});
  }
}
async function jsonRequest(url, options = {}, service='Qdrant') {
  const response = await serviceFetch(url, { ...options, signal: AbortSignal.timeout(90000), headers: { 'content-type': 'application/json', ...options.headers } },service);
  if (!response.ok) throw new Error(`${service}: HTTP ${response.status}: ${(await response.text()).slice(0,500)}`);
  return response.json();
}
export function createVectorClient({ ollamaUrl = process.env.OLLAMA_URL || 'http://127.0.0.1:11434', qdrantUrl = process.env.QDRANT_URL || 'http://127.0.0.1:6333', model = process.env.OLLAMA_MODEL || 'qwen3-embedding:0.6b' } = {}) {
  const collection = collectionName(model);
  const documentCollection=documentCollectionName(model);
  const base = `${qdrantUrl.replace(/\/$/, '')}/collections/${collection}`;
  const docBase = `${qdrantUrl.replace(/\/$/, '')}/collections/${documentCollection}`;
  async function embed(input) {
    const data = await jsonRequest(`${ollamaUrl.replace(/\/$/, '')}/api/embed`, { method:'POST', body:JSON.stringify({model, input, truncate:false}) },'Ollama');
    if (!Array.isArray(data.embeddings) || data.embeddings.length !== input.length || !data.embeddings.every(v => Array.isArray(v) && v.length && v.every(Number.isFinite)) || data.embeddings.some(v => v.length !== data.embeddings[0].length)) throw new Error('Ollama trả về embedding không hợp lệ.');
    return data.embeddings;
  }
  async function ensureCollection(size,target=base) {
    const response = await serviceFetch(target, { signal:AbortSignal.timeout(30000) },'Qdrant');
    if (response.status === 404) {
      await jsonRequest(target, { method:'PUT', body:JSON.stringify({vectors:{size,distance:'Cosine'}}) });
      return;
    }
    if (!response.ok) throw new Error(`Qdrant: HTTP ${response.status}`);
    const data = await response.json();
    const vectors = data.result?.config?.params?.vectors;
    if (vectors?.size !== size || String(vectors?.distance).toLowerCase() !== 'cosine') throw new Error('Collection Qdrant không khớp số chiều hoặc khoảng cách Cosine.');
  }
  async function index(article) {
    const parts = chunks(article.content);
    if (!parts.length) throw new Error('Bài viết không có nội dung để lập chỉ mục.');
    const vectors = [];
    for (let i = 0; i < parts.length; i += 16) vectors.push(...await embed(parts.slice(i, i + 16)));
    await ensureCollection(vectors[0].length);
    // Remove the previous version first; until the new write succeeds SQLite remains pending.
    await jsonRequest(`${base}/points/delete?wait=true`, {method:'POST', body:JSON.stringify({filter:{must:[{key:'articleId',match:{value:article.id}}]}})});
    const points = parts.map((text, index) => ({id:pointId(article.id, article.content_hash, index),vector:vectors[index],payload:{articleId:article.id,title:article.title,url:article.url,publishedAt:article.published_at,chunkIndex:index,text}}));
    await jsonRequest(`${base}/points?wait=true`, {method:'PUT',body:JSON.stringify({points})});
    return parts.length;
  }
  async function search(query, limit = 50, articleIds, suppliedVector) {
    if (articleIds && !articleIds.length) return [];
    const vector=suppliedVector ?? (await embed([query]))[0];
    await ensureCollection(vector.length);
    const filter=articleIds ? {must:[{key:'articleId',match:{any:articleIds}}]} : undefined;
    const result = await jsonRequest(`${base}/points/query`, {method:'POST',body:JSON.stringify({query:vector,limit,with_payload:true,filter})});
    return result.result?.points ?? [];
  }
  async function deleteDocument(id,name=documentCollection) {
    if(!/^documents_[0-9a-f]{16}$/.test(name))throw new Error('Tên collection tài liệu không hợp lệ.');
    const target=`${qdrantUrl.replace(/\/$/,'')}/collections/${name}`;
    const response=await serviceFetch(target,{signal:AbortSignal.timeout(30000)},'Qdrant');
    if(response.status===404)return;
    if(!response.ok)throw new Error(`Qdrant: HTTP ${response.status}`);
    await jsonRequest(`${target}/points/delete?wait=true`,{method:'POST',body:JSON.stringify({filter:{must:[{key:'documentId',match:{value:id}}]}})});
  }
  async function indexDocument(document,segments) {
    const parts=segments.flatMap(segment=>chunks(segment.text).map(text=>({text,location:segment.location})));
    if(!parts.length)throw new Error('Tài liệu không có nội dung để lập chỉ mục.');
    const vectors=[];for(let i=0;i<parts.length;i+=16)vectors.push(...await embed(parts.slice(i,i+16).map(part=>part.text)));
    await ensureCollection(vectors[0].length,docBase);
    await deleteDocument(document.id);
    const points=parts.map((part,index)=>({id:pointId(`doc:${document.id}`,document.content_hash,index),vector:vectors[index],payload:{documentId:document.id,filename:document.filename,contentHash:document.content_hash,chunkIndex:index,location:part.location,text:part.text}}));
    for(let i=0;i<points.length;i+=100)await jsonRequest(`${docBase}/points?wait=true`,{method:'PUT',body:JSON.stringify({points:points.slice(i,i+100)})});
  }
  async function searchDocuments(query,limit=100,ids,suppliedVector){
    if(ids && !ids.length)return [];
    const vector=suppliedVector ?? (await embed([query]))[0];
    await ensureCollection(vector.length,docBase);
    const filter=ids?{must:[{key:'documentId',match:{any:ids}}]}:undefined;
    const result=await jsonRequest(`${docBase}/points/query`,{method:'POST',body:JSON.stringify({query:vector,limit,with_payload:true,filter})});
    return result.result?.points ?? [];
  }
  async function embedQuery(query){return (await embed([query]))[0];}
  async function articleVectors(articleIds){
    if(!articleIds.length)return [];
    const check=await serviceFetch(base,{signal:AbortSignal.timeout(30000)},'Qdrant');
    if(check.status===404)return [];
    if(!check.ok)throw new Error(`Qdrant: HTTP ${check.status}`);
    const points=[];
    for(let start=0;start<articleIds.length;start+=200){
      const ids=articleIds.slice(start,start+200);let offset;
      do{
        const body={limit:100,with_payload:['articleId','chunkIndex'],with_vector:true,filter:{must:[{key:'articleId',match:{any:ids}},{key:'chunkIndex',match:{value:0}}]},...(offset==null?{}:{offset})};
        const data=await jsonRequest(`${base}/points/scroll`,{method:'POST',body:JSON.stringify(body)});
        if(!Array.isArray(data.result?.points))throw new Error('Qdrant trả dữ liệu vector không hợp lệ.');
        points.push(...data.result.points);offset=data.result.next_page_offset;
      }while(offset!=null);
    }
    return points;
  }
  async function deleteArticles(articleIds){
    if(!articleIds.length)return;
    const listing=await jsonRequest(`${qdrantUrl.replace(/\/$/,'')}/collections`);
    if(!Array.isArray(listing.result?.collections))throw new Error('Không đọc được danh sách collection Qdrant.');
    const names=listing.result.collections.map(item=>item.name).filter(name=>typeof name==='string' && /^articles_[0-9a-f]{16}$/.test(name));
    for(const name of names)for(let i=0;i<articleIds.length;i+=200){
      await jsonRequest(`${qdrantUrl.replace(/\/$/,'')}/collections/${name}/points/delete?wait=true`,{method:'POST',body:JSON.stringify({filter:{must:[{key:'articleId',match:{any:articleIds.slice(i,i+200)}}]}})});
    }
  }
  return { model, collection, documentCollection, index, search, indexDocument, deleteDocument, searchDocuments, embedQuery, articleVectors, deleteArticles };
}
